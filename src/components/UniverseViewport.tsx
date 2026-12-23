import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { STAR_SYSTEMS, type OrbitScaleMode, type StarSystemId } from '../data/starSystems';
import {
  EXOTIC_ANOMALIES,
  LAGRANGE_POINTS,
  MILKY_WAY_INVENTORY,
  OTHER_STAR_SYSTEMS_SHOWCASE,
} from '../data/universeCatalog';
import type {
  CompactObjectRecord,
  ConfirmedExoplanetRecord,
  CosmicScaleRegime,
  GaiaStarRecord,
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
  SpaceWeatherState,
  SpacecraftVectorRecord,
} from '../types/universe';
import {
  buildTelemetrySnapshot,
  computeOrbitalStateAtJD,
  dateToJulianDate,
  julianDateToUtcMs,
  mapOrbitRadiusToScene,
  sampleOrbitPath,
  stepJulianDate,
  type TelemetrySnapshot,
} from '../simulation/orbitalMechanics';
import {
  COSMIC_SCALE_MAX,
  COSMIC_SCALE_MIN,
  formatFlightVelocity,
  propagateSatelliteAtTime,
  propagateSatellitePositionKm,
  sampleSatelliteGroundTrack,
  scaleExponentToRegime,
  type PropagatedSatellite,
} from '../simulation/astrophysics';
import {
  clampOutsideSphere,
  computeContinuousCameraDistanceForExp,
  computeContinuousWheelTargetExp,
  computeGmstRad,
  computeLowerLayerVerticalTransitions,
  computeMoonPhaseRad,
  computeSolSystemRebaseOffset,
  getRegimeScrollBounds,
  mapProbeRadiusToScene,
  normalizeDirection3,
  resolveInnerSolWheelAction,
  resolveSelectionMinDistance,
  shouldAutoEngageEarthFromCameraProximity,
} from '../simulation/navigationMath';
import { buildOrrerySystem, type BuiltBody, type BuiltOrrerySystem } from '../scene/orreryBuilders';
import {
  buildCmbHorizonRegime,
  buildEarthOrbitRegime,
  buildInterstellarRegime,
  buildMilkyWayRegime,
  buildProbesLayer,
  KM_TO_EARTH_SCENE,
} from '../scene/universeSceneBuilders';
import {
  buildExoticAnomaliesRegime,
  buildKarmanAtmosphereRegime,
  buildNebulaeClustersRegime,
  buildOtherStarSystemsRegime,
  buildRichGalaxiesRegime,
  buildSpacecraftCloseUpRegime,
} from '../scene/deepUniverseLayers';
import {
  buildCislunarLagrangeRegime,
  buildCompactObjectsRegime,
  buildCosmicWebFilamentCloud,
  buildEarthMagnetosphereOverlay,
  buildGaiaExoplanetClouds,
  buildInstancedSatelliteSwarm,
  buildKuiperHeliopauseRegime,
  buildOortCloudRegime,
  buildSolarWindStream,
  buildCelestialEquatorialGrid,
} from '../scene/universeV2Layers';
import {
  createSkyDome,
  createStarfield,
  getPlanetTextureSet,
  isConstrainedDevice,
  type TextureQualityTier,
} from '../scene/proceduralAssets';
import {
  applyGroupOpacitySmooth,
  CameraFrustumLod,
  computeContinuousLayerScale,
  computeNestedUniverseLayerState,
  type RendererPerfStats,
} from '../scene/lodEngine';

export type CameraPreset = 'overview' | 'top' | 'edge' | 'inner' | 'outer';
export type FlightMode = 'orbit' | 'free';

export interface OrreryLayerVisibility {
  orbits: boolean;
  frame: boolean;
  labels: boolean;
  habitableZone: boolean;
  moons: boolean;
  asteroidBelt: boolean;
  eclipticGrid: boolean;
  nightLights: boolean;
  axisRods: boolean;
  cometTail: boolean;
  probes: boolean;
  magnetosphere: boolean;
  solarWind: boolean;
  gaia: boolean;
  exoplanets: boolean;
  cosmicWeb: boolean;
  eqGrid: boolean;
}

export interface UniverseSelection {
  kind:
    | 'sol'
    | 'sat'
    | 'probe'
    | 'star'
    | 'galaxy'
    | 'compact'
    | 'exoplanet'
    | 'lagrange'
    | 'cmb'
    | 'anomaly'
    | 'alien-system'
    | 'nebula'
    | 'surface-craft'
    | 'v2';
  id: string;
  satNoradId?: number;
}

export interface HoverObjectInfo {
  name: string;
  kindLabel: string;
  hint?: string;
  x: number;
  y: number;
}

export interface UniverseViewportProps {
  systemId: StarSystemId;
  scaleExponent: number;
  flightMode: FlightMode;
  scaleLock: boolean;
  freeFlightSpeed: number;
  selection: UniverseSelection | null;
  satellites: SatelliteTleRecord[];
  probes: SpacecraftVectorRecord[];
  stars: RealStarRecord[];
  gaiaStars: GaiaStarRecord[];
  exoplanets: ConfirmedExoplanetRecord[];
  compactObjects: CompactObjectRecord[];
  galaxies: RealGalaxyRecord[];
  spaceWeather: SpaceWeatherState;
  isPlaying: boolean;
  daysPerSecond: number;
  scaleMode: OrbitScaleMode;
  planetSizeScale: number;
  exposure: number;
  ambientFill: number;
  fov: number;
  autoOrbit: boolean;
  layers: OrreryLayerVisibility;
  comparePair: [string, string] | null;
  resetSignal: number;
  zoomCloseSignal?: number;
  jumpJdSignal: { jd: number; seq: number } | null;
  cameraPresetSignal: { preset: CameraPreset; seq: number } | null;
  stepOnceSignal?: number;
  textureQuality: TextureQualityTier;
  zoomToCursor: boolean;
  frustumLodEnabled: boolean;
  wireframeMode: boolean;
  onSelect: (sel: UniverseSelection | null) => void;
  onHoverObject?: (info: HoverObjectInfo | null) => void;
  onOpenInventorySystem?: (sysId: StarSystemId) => void;
  onScaleExponentStep: (nextExp: number) => void;
  onFlightTelemetry?: (speedLabel: string) => void;
  onPerfStats?: (stats: RendererPerfStats) => void;
  onTelemetryTick: (
    jd: number,
    solSnap: TelemetrySnapshot | null,
    satState: PropagatedSatellite | null,
  ) => void;
}

const MAX_DETAILED_SATS = 28;

function getSystemRadiusBound(systemId: StarSystemId, scaleMode: OrbitScaleMode): number {
  const sys = STAR_SYSTEMS[systemId];
  if (scaleMode === 'orrery') return sys.maxOrbitSceneRadius;
  const maxBody = sys.bodies.reduce(
    (best, b) => (b.semiMajorAxisAu > best.semiMajorAxisAu ? b : best),
    sys.bodies[0],
  );
  return Math.max(
    sys.maxOrbitSceneRadius * 0.8,
    mapOrbitRadiusToScene(maxBody, maxBody.semiMajorAxisAu, scaleMode),
  );
}

export function UniverseViewport(props: UniverseViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelContainerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const jdRef = useRef<number>(dateToJulianDate(Date.now()));
  const transitionRef = useRef<{
    active: boolean;
    goalPos: THREE.Vector3;
    goalTarget: THREE.Vector3;
    preserveDuringWheel?: boolean;
  }>({
    active: false,
    goalPos: new THREE.Vector3(0, 84, 164),
    goalTarget: new THREE.Vector3(0, -10, 0),
    preserveDuringWheel: false,
  });

  const loadSystemRef = useRef<((id: StarSystemId, mode: OrbitScaleMode) => void) | null>(null);
  const rebuildScaleRef = useRef<((mode: OrbitScaleMode) => void) | null>(null);
  const computePresetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const zoomCloseRef = useRef<(() => void) | null>(null);
  const rebuildSatellitesRef = useRef<((sats: SatelliteTleRecord[]) => void) | null>(null);
  const updateGaiaRef = useRef<((stars: GaiaStarRecord[]) => void) | null>(null);
  const updateExoRef = useRef<((planets: ConfirmedExoplanetRecord[]) => void) | null>(null);
  const prevRegimeRef = useRef<CosmicScaleRegime>(scaleExponentToRegime(props.scaleExponent));
  const prevExpRef = useRef<number>(props.scaleExponent);
  const smoothExpRef = useRef<number>(props.scaleExponent);
  const targetExpRef = useRef<number>(props.scaleExponent);
  const lastPropsExpRef = useRef<number>(props.scaleExponent);
  const wheelDrivingRef = useRef<boolean>(false);
  const wheelLastAtRef = useRef<number>(0);
  const lastReactSyncRef = useRef<number>(0);
  const lastEmittedExpRef = useRef<number | null>(null);
  const pinchDistRef = useRef<number | null>(null);
  const prevSelKeyRef = useRef<string>('');
  const prevScaleModeRef = useRef<OrbitScaleMode>(props.scaleMode);
  const prevFlightModeRef = useRef<FlightMode>(props.flightMode);
  const prevStepSignalRef = useRef<number>(props.stepOnceSignal ?? 0);
  const pendingStepRef = useRef<boolean>(false);

  useEffect(() => {
    const container = mountRef.current;
    const labelHost = labelContainerRef.current;
    if (!container || !labelHost) return;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const constrained = isConstrainedDevice();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !constrained,
        powerPreference: constrained ? 'default' : 'high-performance',
        alpha: false,
        failIfMajorPerformanceCaveat: false,
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL is unavailable on this device.');
      return;
    }

    const glCtx = renderer.getContext();
    const dbg = glCtx?.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg && glCtx ? String(glCtx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software|angle.*warp/i.test(rendererStr);

    const maxDpr = isSoftwareGl ? 1 : constrained ? 1.5 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = propsRef.current.exposure;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'orrery-canvas');
    container.appendChild(renderer.domElement);
    setWebglError(null);
    setContextLost(false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#04060c');
    scene.fog = null;

    const camera = new THREE.PerspectiveCamera(propsRef.current.fov, width / height, 0.1, 16000);
    const initSys = STAR_SYSTEMS[propsRef.current.systemId];
    camera.position.set(...initSys.overviewCamera.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.068;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 0.9;
    controls.rotateSpeed = 0.85;
    controls.zoomToCursor = propsRef.current.zoomToCursor;
    controls.zoomSpeed = 1.15;
    controls.minDistance = 0.28;
    controls.maxDistance = 1200;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.autoRotateSpeed = 0.4;
    controls.target.set(...initSys.overviewCamera.target);
    controls.update();

    const onControlStart = () => {
      if (!transitionRef.current.preserveDuringWheel) {
        transitionRef.current.active = false;
      }
    };
    controls.addEventListener('start', onControlStart);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;

    const hemiLight = new THREE.HemisphereLight('#8fb4e8', '#141926', 0.28);
    scene.add(hemiLight);
    const rimKeyLight = new THREE.DirectionalLight('#bfd4ff', 0.24);
    rimKeyLight.position.set(-70, 52, -80);
    scene.add(rimKeyLight);
    const brassBounceLight = new THREE.DirectionalLight('#e8bd7a', 0.22);
    brassBounceLight.position.set(25, -60, 45);
    scene.add(brassBounceLight);

    scene.add(createSkyDome());
    scene.add(createStarfield(constrained ? 2400 : 4200));

    // ─── Build ALL 18 Cosmic Scale Regimes + GPU Swarms ────────────────────
    // 1. Spacecraft & Probes Hero Close-Up Gallery
    const spacecraftGallery = buildSpacecraftCloseUpRegime();
    scene.add(spacecraftGallery.group);

    // 2. Atmosphere & Kármán Line (100 km)
    const karmanRegime = buildKarmanAtmosphereRegime();
    scene.add(karmanRegime.group);

    // 3. Earth Orbit + Magnetosphere + GPU Instanced Swarm (up to 1,200 live SGP4)
    let featuredSats = propsRef.current.satellites.slice(0, MAX_DETAILED_SATS);
    let earthRegime = buildEarthOrbitRegime(featuredSats);
    const magnetosphere = buildEarthMagnetosphereOverlay();
    earthRegime.group.add(magnetosphere.group);
    const instancedSwarm = buildInstancedSatelliteSwarm(1200);
    instancedSwarm.setSatelliteCount(propsRef.current.satellites.length);
    earthRegime.group.add(instancedSwarm.mesh);
    scene.add(earthRegime.group);

    // 4. Cislunar, GEO Ring & Lagrange Points (L1–L5)
    const cislunarRegime = buildCislunarLagrangeRegime();
    cislunarRegime.lagrangeHandles.forEach((mesh, id) => {
      mesh.userData = { lagrangeId: id, objectKind: 'lagrange' };
    });
    cislunarRegime.moonMesh.userData = { bodyId: 'moon-cislunar', objectKind: 'moon' };
    scene.add(cislunarRegime.group);

    // 5–6. Inner Sol + Full Solar System + Live NOAA Solar Wind + Deep-Space Probes
    let builtSystem: BuiltOrrerySystem | null = null;
    const solarWind = buildSolarWindStream(720);
    const probesLayer = buildProbesLayer(propsRef.current.probes);
    const celestialEqGrid = buildCelestialEquatorialGrid();
    scene.add(solarWind.points);
    scene.add(probesLayer.group);
    scene.add(celestialEqGrid);

    // 7. Kuiper Belt & Teardrop Heliopause
    const kuiperRegime = buildKuiperHeliopauseRegime();
    scene.add(kuiperRegime.group);

    // 8. Oort Cloud Spherical Reservoir
    const oortRegime = buildOortCloudRegime();
    scene.add(oortRegime.group);

    // 9. Other Alien Solar Systems Showcase (8 animated orbiting systems)
    const otherSystemsRegime = buildOtherStarSystemsRegime(OTHER_STAR_SYSTEMS_SHOWCASE);
    scene.add(otherSystemsRegime.group);

    // 10. Interstellar + Live ESA Gaia DR3 Stars + ~6,000+ NASA Exoplanets
    const interstellarRegime = buildInterstellarRegime(propsRef.current.stars);
    const gaiaExoClouds = buildGaiaExoplanetClouds();
    gaiaExoClouds.setGaiaStars(propsRef.current.gaiaStars);
    gaiaExoClouds.setExoplanets(propsRef.current.exoplanets);
    interstellarRegime.group.add(gaiaExoClouds.group);
    scene.add(interstellarRegime.group);

    // 11. Sculpted 3D Nebulae & Star Clusters
    const nebulaeRegime = buildNebulaeClustersRegime();
    scene.add(nebulaeRegime.group);

    // 12. Relativistic Black Holes (GLSL lensing shader), Pulsars & Magnetars
    const compactRegime = buildCompactObjectsRegime(propsRef.current.compactObjects);
    scene.add(compactRegime.group);

    // 13. Exotic, Candidate & Hypothetical Cosmic Shapes
    const exoticRegime = buildExoticAnomaliesRegime(EXOTIC_ANOMALIES);
    scene.add(exoticRegime.group);

    // 14. Milky Way Galaxy (with clickable real systems, clusters & nebulae)
    const milkyWayRegime = buildMilkyWayRegime(MILKY_WAY_INVENTORY);
    scene.add(milkyWayRegime.group);

    // 15–16. Sculptural 3D Other Galaxies, Mergers, Rings & Galaxy Clusters
    const richGalaxiesRegime = buildRichGalaxiesRegime(propsRef.current.galaxies);
    scene.add(richGalaxiesRegime.group);

    // 17. Laniakea & SDSS-Style 3D Cosmic Web Filaments
    const cosmicWebRegime = new THREE.Group();
    cosmicWebRegime.name = 'regime_cosmic_web';
    const cosmicWebCloud = buildCosmicWebFilamentCloud();
    cosmicWebRegime.add(cosmicWebCloud);
    scene.add(cosmicWebRegime);

    // 18. Observable Horizon (CMB)
    const cmbRegime = buildCmbHorizonRegime();
    scene.add(cmbRegime.group);

    // ─── Free-Flight 6-DOF State ────────────────────────────────────────────
    const freeKeys = new Set<string>();
    const freeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    let freeDragging = false;
    let freeLastX = 0;
    let freeLastY = 0;
    let lastScrollStepAt = 0;

    const onFreeKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      freeKeys.add(e.key.toLowerCase());
    };
    const onFreeKeyUp = (e: KeyboardEvent) => {
      freeKeys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onFreeKeyDown);
    window.addEventListener('keyup', onFreeKeyUp);

    const earthWorldPosRef = new THREE.Vector3(24, 0, 0);
    const prevEarthWorldPos = new THREE.Vector3(24, 0, 0);
    let hasPrevEarthWorldPos = false;
    let prevGeoBlend = computeSolSystemRebaseOffset(smoothExpRef.current, { x: 0, y: 0, z: 0 }, 1).geocentricBlend;

    // Unified continuous logarithmic zoom (mouse wheel, trackpad, AND two-finger touch pinch)
    // across ALL 18 nested cosmic regimes: zero hard layer walls, zero OrbitControls clash.
    const driveContinuousZoom = (deltaY: number, explicitWarp: boolean): boolean => {
      const p = propsRef.current;
      const now = performance.now();
      const curExp = smoothExpRef.current;
      const regime = scaleExponentToRegime(curExp);
      const { maxDist } = getRegimeScrollBounds(regime);
      const dist = camera.position.distanceTo(controls.target);
      const camToEarth = earthWorldPosRef.clone().sub(camera.position);
      const camToEarthDist = camToEarth.length();
      const targetToEarthDist = controls.target.distanceTo(earthWorldPosRef);
      const camDir = camera.getWorldDirection(new THREE.Vector3());
      const aimDot = camToEarthDist > 1e-4 ? camToEarth.clone().normalize().dot(camDir) : 1;
      const aimedAtEarth =
        (aimDot > 0.42 && camToEarthDist < 45) ||
        targetToEarthDist <= 18 ||
        (p.selection?.kind === 'sol' && p.selection.id === 'earth');

      if (p.systemId === 'sol') {
        const innerAction = resolveInnerSolWheelAction({
          activeExp: curExp,
          deltaY,
          orbitDist: dist,
          camToEarthDist,
          targetToEarthDist,
          selectedId: p.selection?.id ?? null,
          selectedKind: p.selection?.kind ?? null,
          scaleLock: p.scaleLock,
          explicitWarp,
          aimedAtEarth,
        });
        if (innerAction === 'free-orbit-zoom') {
          return false;
        }
        if (innerAction === 'enter-earth-layers') {
          if (p.selection?.kind === 'sol' && p.selection.id === 'earth') {
            p.onSelect(null);
          }
          transitionRef.current.active = false;
          transitionRef.current.preserveDuringWheel = false;
          const sensitivity = explicitWarp ? 0.0048 : 0.0034;
          const maxStep = explicitWarp ? 0.95 : 0.65;
          const step = Math.sign(deltaY) * Math.min(maxStep, Math.abs(deltaY) * sensitivity);
          const nextExp = Math.max(COSMIC_SCALE_MIN, Math.min(COSMIC_SCALE_MAX, targetExpRef.current + step));
          targetExpRef.current = nextExp;
          if (nextExp <= 10.25) {
            controls.target.lerp(earthWorldPosRef, 0.15);
          }
          wheelDrivingRef.current = true;
          wheelLastAtRef.current = now;
          lastScrollStepAt = now;
          return true;
        }
      }

      // Protect active object inspection on zoom-in (unless inspecting Earth and zooming into its nested layers)
      if (p.selection && !explicitWarp && !(p.selection.kind === 'sol' && p.selection.id === 'earth')) {
        if (deltaY < 0 || dist < maxDist * 0.56) {
          return false;
        }
      }

      let nextTarget = computeContinuousWheelTargetExp({
        deltaY,
        currentTargetExp: targetExpRef.current,
        scaleLock: p.scaleLock,
        hasSelection: Boolean(p.selection && !(p.selection.kind === 'sol' && p.selection.id === 'earth')),
        dist,
        minDist: controls.minDistance,
        explicitWarp,
      });

      // Prevent fast inward wheel momentum from Sol/Kuiper from forcefully dragging camera into Earth
      // unless camera itself is already approaching/aimed at Earth or explicitWarp is active.
      if (
        nextTarget !== null &&
        deltaY < 0 &&
        !explicitWarp &&
        p.systemId === 'sol' &&
        targetExpRef.current >= 10.25 &&
        nextTarget < 10.28
      ) {
        const nearEarthNow = aimedAtEarth || camToEarthDist <= 22 || targetToEarthDist <= 16;
        if (!nearEarthNow) {
          nextTarget = 10.28;
          if (Math.abs(nextTarget - targetExpRef.current) < 1e-4) {
            return false;
          }
        }
      }

      if (nextTarget !== null) {
        // Release Earth selection smoothly once entering the Earth layer band so nested layers take over naturally
        if (p.selection?.kind === 'sol' && p.selection.id === 'earth' && nextTarget <= 10.25) {
          p.onSelect(null);
        } else if (p.selection && deltaY > 0 && !p.scaleLock && dist >= maxDist * 0.56) {
          // Release focus smoothly once zooming out past the current body/regime boundary
          p.onSelect(null);
        }
        // Cancel preset glides so user wheel/pinch zoom always takes immediate smooth control
        transitionRef.current.active = false;
        transitionRef.current.preserveDuringWheel = false;
        targetExpRef.current = nextTarget;
        wheelDrivingRef.current = true;
        wheelLastAtRef.current = now;
        lastScrollStepAt = now;
        return true;
      }
      return false;
    };

    const onWheel = (e: WheelEvent) => {
      const p = propsRef.current;
      if (p.flightMode === 'free') {
        camera.getWorldDirection(tmpForward).normalize();
        const boost = (e.shiftKey ? 3.2 : 1.0) * Math.max(0.2, p.freeFlightSpeed);
        const thrust = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 160) * 0.14 * boost;
        camera.position.addScaledVector(tmpForward, -thrust);
        return;
      }

      const explicitWarp = e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;
      const handled = driveContinuousZoom(e.deltaY, explicitWarp);
      if (handled && !p.scaleLock) {
        e.preventDefault();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDistRef.current = Math.hypot(dx, dy);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      const p = propsRef.current;
      if (e.touches.length !== 2 || p.flightMode !== 'orbit' || p.scaleLock || p.selection) {
        return;
      }
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const nextDist = Math.hypot(dx, dy);
      if (pinchDistRef.current !== null && nextDist > 0) {
        // Pinch apart (nextDist > prev) -> zoom IN (negative deltaY); pinch together -> zoom OUT
        const pinchDelta = (pinchDistRef.current - nextDist) * 2.8;
        if (Math.abs(pinchDelta) > 0.5) {
          const handled = driveContinuousZoom(pinchDelta, false);
          if (handled) e.preventDefault();
        }
      }
      pinchDistRef.current = nextDist;
    };
    const onTouchEnd = () => {
      pinchDistRef.current = null;
    };

    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: true });
    renderer.domElement.addEventListener('touchmove', onTouchMove, { passive: false });
    renderer.domElement.addEventListener('touchend', onTouchEnd, { passive: true });
    renderer.domElement.addEventListener('touchcancel', onTouchEnd, { passive: true });

    // ─── Projected Label Registry ───────────────────────────────────────────
    const labelMap = new Map<string, HTMLButtonElement>();
    const makeLabel = (key: string, text: string, color: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = text;
      btn.className =
        'pointer-events-auto absolute top-0 left-0 whitespace-nowrap select-none text-[10.5px] font-medium tracking-[0.06em] uppercase transition-opacity duration-150 cursor-pointer border-0 bg-transparent px-1 py-0.5 rounded focus:outline-none';
      btn.style.color = color;
      btn.style.textShadow = '0 1px 4px rgba(0,0,0,0.96), 0 0 10px rgba(5,7,14,0.9)';
      btn.style.willChange = 'transform';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      labelHost.appendChild(btn);
      labelMap.set(key, btn);
    };

    const rebuildLabelsForRegime = (regime: CosmicScaleRegime, sysId: StarSystemId) => {
      while (labelHost.firstChild) labelHost.removeChild(labelHost.firstChild);
      labelMap.clear();

      if (regime === 'surface-probe') {
        spacecraftGallery.handles.forEach((h, id) => {
          makeLabel(`craft:${id}`, h.label, '#7dd3fc', () =>
            propsRef.current.onSelect({ kind: 'surface-craft', id }),
          );
        });
      } else if (regime === 'karman-atmosphere') {
        // Earth Interior Cutaway Layer Handles (PDF §2.1)
        karmanRegime.layerHandles.forEach((h, key) => {
          const col = h.v2Id.includes('inner-core')
            ? '#fef08a'
            : h.v2Id.includes('outer-core')
            ? '#fb923c'
            : h.v2Id.includes('mantle')
            ? '#f87171'
            : '#38bdf8';
          makeLabel(
            `earth-int-${key}`,
            h.name,
            col,
            () => propsRef.current.onSelect({ kind: 'v2', id: h.v2Id }),
          );
        });
        makeLabel('atm-tropo', 'Troposphere (0–12 km)', '#93c5fd', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:troposphere' }),
        );
        makeLabel('atm-strato', 'Stratosphere & Ozone (12–50 km)', '#7dd3fc', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:stratosphere' }),
        );
        makeLabel('atm-meso', 'Mesosphere (50–85 km)', '#a5b4fc', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:mesosphere' }),
        );
        makeLabel('atm-karman', 'Kármán Line · Space Boundary (100 km)', '#fde68a', () =>
          propsRef.current.onScaleExponentStep(7.35),
        );
        makeLabel('atm-aurora', 'Thermosphere & Auroral Oval (100–600 km)', '#6ee7b7', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:thermosphere' }),
        );
        makeLabel('atm-iono', 'Ionosphere D/E/F Overlap (~60–1,000+ km)', '#e879f9', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:ionosphere' }),
        );
        makeLabel('atm-exo', 'Exosphere (600+ km Diffuse Escape)', '#cbd5e1', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:atm:exosphere' }),
        );
      } else if (regime === 'earth-orbit') {
        // Near-Earth Geospace & Magnetosphere Boundaries (PDF §2.4)
        magnetosphere.handles.forEach((h, key) => {
          makeLabel(
            `geospace-${key}`,
            h.name,
            key === 'bow-shock' ? '#f59e0b' : key === 'van-allen-belts' ? '#fbbf24' : '#38bdf8',
            () => propsRef.current.onSelect({ kind: 'v2', id: h.v2Id }),
          );
        });
        for (const s of propsRef.current.satellites.slice(0, MAX_DETAILED_SATS)) {
          makeLabel(
            `sat:${s.noradId}`,
            s.name,
            s.group === 'stations' ? '#7dd3fc' : s.group === 'starlink' ? '#bae6fd' : '#e2e8f0',
            () => propsRef.current.onSelect({ kind: 'sat', id: `sat:${s.noradId}`, satNoradId: s.noradId }),
          );
        }
      } else if (regime === 'cislunar') {
        makeLabel('cislunar-earth', 'Earth', '#93c5fd', () =>
          propsRef.current.onSelect({ kind: 'sol', id: 'earth' }),
        );
        makeLabel('cislunar-moon', 'Moon (384,400 km)', '#e2e8f0', () =>
          propsRef.current.onSelect({ kind: 'sol', id: 'moon' }),
        );
        makeLabel('cislunar-geo', 'GEO Ring (35,786 km)', '#fde68a', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:earth:geospace:van-allen-belts' }),
        );
        for (const lp of LAGRANGE_POINTS) {
          makeLabel(
            `lp:${lp.id}`,
            lp.id === 'L2' ? 'L2 · JWST / Gaia' : lp.id === 'L1' ? 'L1 · SOHO' : lp.id,
            lp.id === 'L2' ? '#38bdf8' : '#e2b24e',
            () => propsRef.current.onSelect({ kind: 'lagrange', id: lp.id }),
          );
        }
      } else if (regime === 'inner-sol' || regime === 'solar-system') {
        const sys = STAR_SYSTEMS[sysId];
        for (const b of sys.bodies) {
          makeLabel(
            `sol:${b.id}`,
            b.name,
            b.kind === 'star' ? '#ffe29c' : b.kind === 'comet' ? '#7dd3fc' : b.habitable ? '#86efac' : 'rgba(226,232,240,0.88)',
            () => propsRef.current.onSelect({ kind: 'sol', id: b.id }),
          );
        }
        if (sysId === 'sol' && propsRef.current.layers.probes) {
          for (const pr of propsRef.current.probes) {
            const shortName =
              pr.id === 'jwst' ? 'JWST' : pr.id === 'parker' ? 'Parker' : pr.name;
            makeLabel(
              `probe:${pr.id}`,
              shortName,
              '#54c5f8',
              () => propsRef.current.onSelect({ kind: 'probe', id: pr.id }),
            );
          }
        }
      } else if (regime === 'kuiper-heliopause') {
        makeLabel('kuiper-neptune', 'Neptune (30 AU)', '#60a5fa', () =>
          propsRef.current.onSelect({ kind: 'sol', id: 'neptune' }),
        );
        makeLabel('kuiper-pluto', 'Kuiper Belt (30–50 AU)', '#bae6fd', () =>
          propsRef.current.onSelect({ kind: 'sol', id: 'pluto' }),
        );
        makeLabel('kuiper-ts', 'Termination Shock (~90 AU)', '#fbbf24', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:heliosphere:termination-shock' }),
        );
        makeLabel('kuiper-hp', 'Heliopause (~122 AU)', '#38bdf8', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:heliosphere:heliopause' }),
        );
        makeLabel('kuiper-tail', 'Heliotail Downwind Plume', '#7dd3fc', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:heliosphere:heliotail' }),
        );
        makeLabel('kuiper-lic', 'Local Interstellar Cloud (~30 ly)', '#c4b5fd', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:ism:local-interstellar-cloud' }),
        );
        for (const pr of propsRef.current.probes) {
          if (pr.distanceAu < 5) continue;
          makeLabel(
            `kprobe:${pr.id}`,
            `${pr.name} (${pr.distanceAu.toFixed(0)} AU)`,
            '#7dd3fc',
            () => propsRef.current.onSelect({ kind: 'probe', id: pr.id }),
          );
        }
      } else if (regime === 'oort-cloud') {
        makeLabel('oort-sol', 'Solar System & Heliopause', '#fde68a', () =>
          propsRef.current.onScaleExponentStep(11.95),
        );
        makeLabel('oort-10k', 'Inner Hills Cloud (~10,000 AU)', '#bae6fd', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:sol:reservoir:hills-cloud' }),
        );
        makeLabel('oort-100k', 'Outer Oort Limit (~100,000 AU · 1.6 ly)', '#93c5fd', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:sol:reservoir:oort-cloud' }),
        );
      } else if (regime === 'other-star-systems') {
        otherSystemsRegime.handles.forEach((h, id) => {
          makeLabel(
            `asys:${id}`,
            `${h.data.name} · ${h.data.planets.length}p`,
            h.data.coronaColor,
            () => propsRef.current.onSelect({ kind: 'alien-system', id }),
          );
        });
      } else if (regime === 'interstellar') {
        for (const s of propsRef.current.stars) {
          makeLabel(
            `star:${s.id}`,
            s.name,
            s.id === 'sgr-a-star' ? '#fbbf24' : '#dbeafe',
            () => propsRef.current.onSelect({ kind: 'star', id: s.id }),
          );
        }
      } else if (regime === 'stellar-nurseries') {
        nebulaeRegime.handles.forEach((h, id) => {
          makeLabel(`neb:${id}`, h.label, h.color, () =>
            propsRef.current.onSelect({ kind: 'nebula', id }),
          );
        });
      } else if (regime === 'compact-objects') {
        for (const obj of propsRef.current.compactObjects) {
          makeLabel(
            `compact:${obj.id}`,
            obj.name,
            obj.kind === 'black-hole' ? '#fde68a' : obj.kind === 'pulsar' ? '#67e8f9' : '#f9a8d4',
            () => propsRef.current.onSelect({ kind: 'compact', id: obj.id }),
          );
        }
        // Gravitational Wave & Neutrino Event Localization Regions (PDF §8.5 & §17.4)
        compactRegime.gwHandles.forEach((gw, key) => {
          makeLabel(
            `gw:${key}`,
            gw.name,
            key.startsWith('gw') ? '#38bdf8' : '#67e8f9',
            () => propsRef.current.onSelect({ kind: 'v2', id: gw.v2Id }),
          );
        });
      } else if (regime === 'unexplained-anomalies') {
        exoticRegime.handles.forEach((h, id) => {
          const tag = h.data.status === 'Theoretical' ? ' [Theory]' : h.data.status === 'Candidate' ? ' [Candidate]' : '';
          makeLabel(`anom:${id}`, `${h.data.name}${tag}`, h.data.accent, () =>
            propsRef.current.onSelect({ kind: 'anomaly', id }),
          );
        });
      } else if (regime === 'galactic') {
        milkyWayRegime.landmarkHandles.forEach((h) => {
          const lm = h.data;
          const color =
            lm.id === 'mw-sgr-a'
               ? '#fde68a'
              : lm.starSystemId
                ? '#7dd3fc'
                : lm.kind === 'nebula'
                  ? '#f9a8d4'
                  : lm.kind === 'globular-cluster'
                    ? '#fed7aa'
                    : '#e2e8f0';
          makeLabel(
            `mw:${lm.id}`,
            lm.planetCount ? `${lm.name} (${lm.planetCount}p)` : lm.name,
            color,
            () => {
              if (lm.starSystemId && propsRef.current.onOpenInventorySystem) {
                propsRef.current.onOpenInventorySystem(lm.starSystemId);
              } else if (lm.alienSysId) {
                propsRef.current.onSelect({ kind: 'alien-system', id: lm.alienSysId });
              } else if (lm.compactId) {
                propsRef.current.onSelect({ kind: 'compact', id: lm.compactId });
              } else if (lm.starId) {
                propsRef.current.onSelect({ kind: 'star', id: lm.starId });
              } else if (lm.nebulaId) {
                propsRef.current.onSelect({ kind: 'nebula', id: lm.nebulaId });
              } else if (lm.id === 'mw-omega-cen') {
                propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:omega-centauri' });
              } else if (lm.id === 'mw-m13') {
                propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:hercules-m13' });
              } else if (lm.id === 'mw-pleiades') {
                propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:pleiades-m45' });
              }
            },
          );
        });
      } else if (regime === 'local-group-galaxies' || regime === 'galaxy-clusters') {
        for (const g of propsRef.current.galaxies) {
          makeLabel(
            `gal:${g.id}`,
            g.name,
            g.morphType.includes('Cluster') || g.morphType.includes('Supercluster') ? '#fcd34d' : g.color,
            () => propsRef.current.onSelect({ kind: 'galaxy', id: g.id }),
          );
        }
      } else if (regime === 'cosmic-web') {
        makeLabel('web-sloan', 'Sloan Great Wall & SDSS Filaments', '#93c5fd', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:web:sloan-great-wall' }),
        );
        makeLabel('web-laniakea', 'Laniakea Flow Basin (~520 Mly)', '#38bdf8', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:web:laniakea' }),
        );
        makeLabel('web-virgo', 'Virgo Supercluster Region', '#a5b4fc', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:web:virgo-supercluster' }),
        );
        makeLabel('web-perseus', 'Perseus–Pisces Filament', '#f0abfc', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:web:perseus-pisces' }),
        );
        makeLabel('web-shapley', 'Shapley Supercluster Core', '#fde68a', () =>
          propsRef.current.onSelect({ kind: 'galaxy', id: 'shapley-core' }),
        );
        makeLabel('web-void', 'Boötes Underdense Void (~330 Mly)', '#cbd5e1', () =>
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:web:bootes-void' }),
        );
      } else if (regime === 'observable-horizon') {
        makeLabel('cmb-ring', 'CMB Surface of Last Scattering (z = 1100)', '#fde68a', () =>
          propsRef.current.onSelect({ kind: 'cmb', id: 'cmb-horizon' }),
        );
      }
    };

    const rebuildSatelliteTracks = (sats: SatelliteTleRecord[]) => {
      const now = new Date(julianDateToUtcMs(jdRef.current));
      sats.slice(0, MAX_DETAILED_SATS).forEach((sat) => {
        const handle = earthRegime.satHandles.get(sat.noradId);
        if (!handle) return;
        const pts = sampleSatelliteGroundTrack(sat, now, 102, 72).map(
          (pt) =>
            new THREE.Vector3(
              pt.xKm * KM_TO_EARTH_SCENE,
              pt.yKm * KM_TO_EARTH_SCENE,
              pt.zKm * KM_TO_EARTH_SCENE,
            ),
        );
        handle.orbitLine.geometry.dispose();
        handle.orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      });
    };

    const applyScaleModeToBuilt = (mode: OrbitScaleMode) => {
      if (!builtSystem) return;
      const sysId = propsRef.current.systemId;
      const sys = STAR_SYSTEMS[sysId];
      const newBound = getSystemRadiusBound(sysId, mode);
      const scaleRatio = newBound / sys.maxOrbitSceneRadius;

      builtSystem.bodies.forEach((b) => {
        if (b.orbitLine && b.data.kind !== 'star') {
          const pts = sampleOrbitPath(b.data, jdRef.current, mode, 180).map(
            (p) => new THREE.Vector3(p.x, p.y, p.z),
          );
          b.orbitLine.geometry.dispose();
          b.orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        }
      });
      builtSystem.frameGroup.scale.set(scaleRatio, 1, scaleRatio);
      builtSystem.eclipticGrid.scale.set(scaleRatio, 1, scaleRatio);
      if (mode === 'orrery') {
        builtSystem.habitableZoneGroup.scale.set(1, 1, 1);
        if (builtSystem.asteroidBelt) builtSystem.asteroidBelt.scale.set(1, 1, 1);
      } else {
        const refBody = sys.bodies.find((b) => b.kind !== 'star') || sys.bodies[0];
        const mIn = mapOrbitRadiusToScene(refBody, sys.habitableZoneAu.inner, mode);
        const mOut = mapOrbitRadiusToScene(refBody, sys.habitableZoneAu.outer, mode);
        const midOrig = (sys.habitableZoneScene.inner + sys.habitableZoneScene.outer) * 0.5;
        const r = midOrig > 0 ? ((mIn + mOut) * 0.5) / midOrig : 1;
        builtSystem.habitableZoneGroup.scale.set(r, 1, r);
        if (builtSystem.asteroidBelt && sys.asteroidBelt) {
          const bOrig = (sys.asteroidBelt.inner + sys.asteroidBelt.outer) * 0.5;
          const bNew = mapOrbitRadiusToScene(refBody, 2.75, mode);
          builtSystem.asteroidBelt.scale.set(bNew / bOrig, 1, bNew / bOrig);
        }
      }
    };

    const loadSystem = (sysId: StarSystemId, mode: OrbitScaleMode) => {
      if (builtSystem) {
        scene.remove(builtSystem.group);
        builtSystem.dispose();
        builtSystem = null;
      }
      const sys = STAR_SYSTEMS[sysId];
      builtSystem = buildOrrerySystem(sys, jdRef.current, mode);
      scene.add(builtSystem.group);
      applyScaleModeToBuilt(mode);
      rebuildLabelsForRegime(scaleExponentToRegime(propsRef.current.scaleExponent), sysId);
    };

    const computePreset = (preset: CameraPreset) => {
      const regime = scaleExponentToRegime(propsRef.current.scaleExponent);
      const sysId = propsRef.current.systemId;
      const mode = propsRef.current.scaleMode;
      const sys = STAR_SYSTEMS[sysId];

      if (regime === 'surface-probe') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 62, 16) : new THREE.Vector3(24, 18, 46),
          goalTarget: new THREE.Vector3(0, -1, -2),
        };
        return;
      }
      if (regime === 'karman-atmosphere') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 68, 22) : new THREE.Vector3(34, 20, 56),
          goalTarget: new THREE.Vector3(0, -2, 0),
        };
        return;
      }
      if (regime === 'earth-orbit') {
        const goal =
          preset === 'top'
            ? new THREE.Vector3(0, 72, 0.01)
            : preset === 'edge'
              ? new THREE.Vector3(0, 4, 68)
              : new THREE.Vector3(36, 24, 58);
        transitionRef.current = { active: true, goalPos: goal, goalTarget: new THREE.Vector3(0, -1, 0) };
        return;
      }
      if (regime === 'cislunar') {
        const goal =
          preset === 'top'
            ? new THREE.Vector3(0, 124, 0.01)
            : preset === 'edge'
              ? new THREE.Vector3(0, 10, 114)
              : new THREE.Vector3(48, 46, 92);
        transitionRef.current = { active: true, goalPos: goal, goalTarget: new THREE.Vector3(0, -4, 0) };
        return;
      }
      if (regime === 'inner-sol') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 120, 0.01) : new THREE.Vector3(48, 44, 98),
          goalTarget: new THREE.Vector3(0, 0, 0),
        };
        return;
      }
      if (regime === 'kuiper-heliopause') {
        const goal =
          preset === 'top'
            ? new THREE.Vector3(0, 225, 0.01)
            : preset === 'edge'
              ? new THREE.Vector3(16, 22, 194)
              : new THREE.Vector3(100, 80, 148);
        transitionRef.current = { active: true, goalPos: goal, goalTarget: new THREE.Vector3(0, -6, 12) };
        return;
      }
      if (regime === 'oort-cloud') {
        const goal =
          preset === 'top'
            ? new THREE.Vector3(0, 210, 0.01)
            : new THREE.Vector3(78, 56, 152);
        transitionRef.current = { active: true, goalPos: goal, goalTarget: new THREE.Vector3(0, 0, 0) };
        return;
      }
      if (regime === 'other-star-systems') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 132, 10) : new THREE.Vector3(48, 52, 104),
          goalTarget: new THREE.Vector3(0, 0, 4),
        };
        return;
      }
      if (regime === 'interstellar') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 165, 0.01) : new THREE.Vector3(52, 64, 124),
          goalTarget: new THREE.Vector3(0, -5, 0),
        };
        return;
      }
      if (regime === 'stellar-nurseries') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 134, 18) : new THREE.Vector3(48, 46, 114),
          goalTarget: new THREE.Vector3(0, 0, 0),
        };
        return;
      }
      if (regime === 'compact-objects') {
        transitionRef.current = {
          active: true,
          goalPos:
            preset === 'top'
              ? new THREE.Vector3(0, 126, 16)
              : preset === 'outer'
                ? new THREE.Vector3(76, 48, 116)
                : new THREE.Vector3(26, 32, 118),
          goalTarget: new THREE.Vector3(0, -1, 0),
        };
        return;
      }
      if (regime === 'unexplained-anomalies') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 130, 16) : new THREE.Vector3(46, 38, 112),
          goalTarget: new THREE.Vector3(0, 2, 0),
        };
        return;
      }
      if (regime === 'galactic') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 155, 0.01) : preset === 'edge' ? new THREE.Vector3(0, 8, 148) : new THREE.Vector3(48, 70, 126),
          goalTarget: new THREE.Vector3(0, -4, 0),
        };
        return;
      }
      if (regime === 'local-group-galaxies') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 165, 0.01) : new THREE.Vector3(56, 66, 134),
          goalTarget: new THREE.Vector3(0, -4, 0),
        };
        return;
      }
      if (regime === 'galaxy-clusters') {
        transitionRef.current = {
          active: true,
          goalPos: preset === 'top' ? new THREE.Vector3(0, 205, 0.01) : new THREE.Vector3(74, 88, 168),
          goalTarget: new THREE.Vector3(0, -6, 0),
        };
        return;
      }
      if (regime === 'cosmic-web') {
        transitionRef.current = {
          active: true,
          goalPos: new THREE.Vector3(68, 72, 184),
          goalTarget: new THREE.Vector3(0, 0, 0),
        };
        return;
      }
      if (regime === 'observable-horizon') {
        transitionRef.current = {
          active: true,
          goalPos: new THREE.Vector3(0, 48, 214),
          goalTarget: new THREE.Vector3(0, 0, 0),
        };
        return;
      }

      const bound = getSystemRadiusBound(sysId, mode);
      const distMult = mode === 'orrery' ? 1 : Math.max(1, bound / sys.maxOrbitSceneRadius);
      if (preset === 'overview') {
        transitionRef.current = {
          active: true,
          goalPos: new THREE.Vector3(
            sys.overviewCamera.position[0] * distMult,
            sys.overviewCamera.position[1] * distMult,
            sys.overviewCamera.position[2] * distMult,
          ),
          goalTarget: new THREE.Vector3(...sys.overviewCamera.target),
        };
      } else if (preset === 'top') {
        transitionRef.current = { active: true, goalPos: new THREE.Vector3(0, bound * 2.25, 0.01), goalTarget: new THREE.Vector3(0, 0, 0) };
      } else if (preset === 'edge') {
        transitionRef.current = { active: true, goalPos: new THREE.Vector3(0, 5.5, bound * 1.9), goalTarget: new THREE.Vector3(0, 0, 0) };
      } else if (preset === 'inner') {
        transitionRef.current = { active: true, goalPos: new THREE.Vector3(0, 22, 46), goalTarget: new THREE.Vector3(0, 0, 0) };
      } else if (preset === 'outer') {
        transitionRef.current = { active: true, goalPos: new THREE.Vector3(bound * 0.85, bound * 0.65, bound * 1.35), goalTarget: new THREE.Vector3(0, -1, 0) };
      }
    };

    loadSystemRef.current = loadSystem;
    rebuildScaleRef.current = (mode: OrbitScaleMode) => {
      applyScaleModeToBuilt(mode);
      computePreset('overview');
    };
    computePresetRef.current = computePreset;
    zoomCloseRef.current = () => {
      const p = propsRef.current;
      const sel = p.selection;
      if (!sel) {
        computePreset('inner');
        return;
      }
      if (sel.kind === 'sol' && sel.id === 'moon') {
        const pos = cislunarRegime.moonGroup.getWorldPosition(new THREE.Vector3());
        const dir = camera.position.clone().sub(pos);
        if (dir.lengthSq() < 0.01) dir.set(0.4, 0.3, 0.85);
        dir.normalize();
        const closeD = Math.max(6.4, 7.5 * cislunarRegime.group.scale.x);
        transitionRef.current = {
          active: true,
          goalTarget: pos,
          goalPos: pos.clone().addScaledVector(dir, closeD),
        };
        return;
      }
      if (sel.kind === 'sol' && sel.id === 'earth') {
        targetExpRef.current = 8.5;
        const pos = earthWorldPosRef.clone();
        const dir = camera.position.clone().sub(pos);
        if (dir.lengthSq() < 0.01) dir.set(0.4, 0.3, 0.85);
        dir.normalize();
        const closeD = 18.0 * cislunarRegime.group.scale.x;
        transitionRef.current = {
          active: true,
          goalTarget: pos,
          goalPos: pos.clone().addScaledVector(dir, closeD),
        };
        p.onScaleExponentStep(8.5);
        return;
      }
      if (sel.kind === 'sol' && builtSystem) {
        const fb = builtSystem.bodies.get(sel.id);
        if (fb) {
          const gScale = builtSystem.group.scale.x;
          const minD = resolveSelectionMinDistance(sel, {
            solBody: {
              kind: fb.data.kind,
              sceneRadius: fb.data.sceneRadius * gScale,
              hasRings: Boolean(fb.data.rings),
            },
            planetSizeScale: p.planetSizeScale,
          });
          const effR =
            (fb.data.kind === 'star' ? fb.data.sceneRadius : fb.data.sceneRadius * p.planetSizeScale) * gScale;
          const pos = fb.rootGroup.getWorldPosition(new THREE.Vector3());
          const dir = camera.position.clone().sub(pos);
          if (dir.lengthSq() < 0.01) dir.set(0.4, 0.3, 0.85);
          dir.normalize();
          const closeD = Math.max(minD * 1.28, effR * (fb.data.rings ? 3.1 : 2.35));
          transitionRef.current = {
            active: true,
            goalTarget: pos,
            goalPos: pos.clone().addScaledVector(dir, closeD),
          };
          return;
        }
      }
      const minD = resolveSelectionMinDistance(sel);
      const pos = controls.target.clone();
      const dir = camera.position.clone().sub(pos);
      if (dir.lengthSq() < 0.01) dir.set(0.3, 0.25, 0.9);
      dir.normalize();
      transitionRef.current = {
        active: true,
        goalTarget: pos,
        goalPos: pos.clone().addScaledVector(dir, Math.max(minD * 1.45, 8.2)),
      };
    };
    rebuildSatellitesRef.current = (newSats: SatelliteTleRecord[]) => {
      scene.remove(earthRegime.group);
      earthRegime.group.remove(magnetosphere.group);
      earthRegime.group.remove(instancedSwarm.mesh);
      earthRegime.dispose();

      featuredSats = newSats.slice(0, MAX_DETAILED_SATS);
      earthRegime = buildEarthOrbitRegime(featuredSats);
      earthRegime.group.add(magnetosphere.group);
      earthRegime.group.add(instancedSwarm.mesh);
      instancedSwarm.setSatelliteCount(newSats.length);
      scene.add(earthRegime.group);
      rebuildSatelliteTracks(newSats);
      if (scaleExponentToRegime(propsRef.current.scaleExponent) === 'earth-orbit') {
        rebuildLabelsForRegime('earth-orbit', propsRef.current.systemId);
      }
    };
    updateGaiaRef.current = (nextGaia) => gaiaExoClouds.setGaiaStars(nextGaia);
    updateExoRef.current = (nextExo) => gaiaExoClouds.setExoplanets(nextExo);

    loadSystem(propsRef.current.systemId, propsRef.current.scaleMode);
    rebuildSatelliteTracks(propsRef.current.satellites);
    rebuildLabelsForRegime(scaleExponentToRegime(propsRef.current.scaleExponent), propsRef.current.systemId);

    // ─── Pointer Handling (Click Pick + Free-Flight Mouse Look) ─────────────
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      transitionRef.current.preserveDuringWheel = false;
      transitionRef.current.active = false;
      if (propsRef.current.flightMode === 'free') {
        freeDragging = true;
        freeLastX = e.clientX;
        freeLastY = e.clientY;
        freeEuler.setFromQuaternion(camera.quaternion, 'YXZ');
      }
    };
    let lastHoverRayAt = 0;
    let lastHoverActive = false;

    const describeHitForHover = (hit: THREE.Intersection): { name: string; kindLabel: string; hint?: string } | null => {
      const ud = hit.object.userData;
      const p = propsRef.current;
      if (ud?.bodyId && ud.bodyId !== 'moon-cislunar') {
        const b = STAR_SYSTEMS[p.systemId].bodies.find((x) => x.id === ud.bodyId);
        if (b) return { name: b.name, kindLabel: b.classification, hint: b.semiMajorAxisAu > 0 ? `${b.semiMajorAxisAu.toFixed(2)} AU` : 'Host Star' };
      }
      if (ud?.satNoradId) {
        const s = p.satellites.find((x) => x.noradId === Number(ud.satNoradId));
        if (s) return { name: s.name, kindLabel: `Satellite · ${s.group}`, hint: `NORAD ${s.noradId}` };
      }
      if (ud?.probeId) {
        const pr = p.probes.find((x) => x.id === ud.probeId);
        if (pr) return { name: pr.name, kindLabel: 'Space Probe', hint: `${pr.distanceAu.toFixed(1)} AU` };
      }
      if (ud?.alienSysId) {
        const a = OTHER_STAR_SYSTEMS_SHOWCASE.find((x) => x.id === ud.alienSysId);
        if (a) return { name: a.name, kindLabel: a.spectralType, hint: `${a.distanceLy.toLocaleString()} ly · ${a.planets.length} planets` };
      }
      if (ud?.starId) {
        const st = p.stars.find((x) => x.id === ud.starId);
        if (st) return { name: st.name, kindLabel: `Star · ${st.spectralType}`, hint: `${st.distanceLy.toLocaleString()} ly` };
      }
      if (ud?.compactId) {
        const c = p.compactObjects.find((x) => x.id === ud.compactId);
        if (c) return { name: c.name, kindLabel: c.kind === 'black-hole' ? 'Black Hole' : c.kind === 'pulsar' ? 'Pulsar' : 'Nebula', hint: c.massLabel };
      }
      if (ud?.galaxyId) {
        const g = p.galaxies.find((x) => x.id === ud.galaxyId);
        if (g) return { name: g.name, kindLabel: g.morphType, hint: g.distanceMly < 1000 ? `${g.distanceMly.toFixed(1)} Mly` : `${(g.distanceMly / 1000).toFixed(2)} Gly` };
      }
      if (ud?.anomalyId) {
        const an = EXOTIC_ANOMALIES.find((x) => x.id === ud.anomalyId);
        if (an) return { name: an.name, kindLabel: an.status, hint: an.metricLabel };
      }
      if (ud?.nebulaId) {
        const n = nebulaeRegime.handles.get(String(ud.nebulaId));
        if (n) return { name: n.label, kindLabel: 'Nebula / Cluster', hint: n.note.split('·')[0].trim() };
      }
      if (ud?.craftId) {
        const c = spacecraftGallery.handles.get(String(ud.craftId));
        if (c) return { name: c.label, kindLabel: 'Spacecraft Hardware' };
      }
      if (ud?.lagrangeId) {
        return { name: String(ud.lagrangeId), kindLabel: 'Lagrange Point' };
      }
      if (ud?.v2Id) {
        return { name: ud.name ? String(ud.name) : String(ud.v2Id), kindLabel: ud.objectKind ? String(ud.objectKind) : 'Scientific Structure' };
      }
      if (ud?.bodyId === 'moon-cislunar') {
        return { name: 'Moon', kindLabel: 'Natural Satellite', hint: '384,400 km' };
      }
      if (ud?.mwLandmarkId) {
        const lm = milkyWayRegime.landmarkHandles.get(String(ud.mwLandmarkId))?.data;
        if (lm) return { name: lm.name, kindLabel: lm.designation, hint: lm.distanceLy > 0 ? `${lm.distanceLy.toLocaleString()} ly` : 'Home System' };
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (freeDragging && propsRef.current.flightMode === 'free') {
        const dx = e.clientX - freeLastX;
        const dy = e.clientY - freeLastY;
        freeLastX = e.clientX;
        freeLastY = e.clientY;
        freeEuler.y -= dx * 0.0042;
        freeEuler.x = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, freeEuler.x - dy * 0.0042));
        camera.quaternion.setFromEuler(freeEuler);
        return;
      }

      if (!propsRef.current.onHoverObject) return;
      const now = performance.now();
      if (now - lastHoverRayAt < 80) return;
      lastHoverRayAt = now;

      const rect = renderer.domElement.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        if (lastHoverActive) {
          lastHoverActive = false;
          renderer.domElement.style.cursor = 'grab';
          propsRef.current.onHoverObject(null);
        }
        return;
      }

      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const regime = scaleExponentToRegime(propsRef.current.scaleExponent);
      const hits = raycaster.intersectObjects(pickTargetsForRegime(regime), false);
      const info = hits.length > 0 ? describeHitForHover(hits[0]) : null;
      if (info) {
        lastHoverActive = true;
        renderer.domElement.style.cursor = 'pointer';
        propsRef.current.onHoverObject({ ...info, x: e.clientX, y: e.clientY });
      } else if (lastHoverActive) {
        lastHoverActive = false;
        renderer.domElement.style.cursor = 'grab';
        propsRef.current.onHoverObject(null);
      }
    };
    const pickTargetsForRegime = (regime: CosmicScaleRegime): THREE.Object3D[] => {
      const targets: THREE.Object3D[] = [];
      if (regime === 'surface-probe') {
        spacecraftGallery.handles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'karman-atmosphere') {
        karmanRegime.layerHandles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'earth-orbit') {
        earthRegime.satHandles.forEach((h) => targets.push(h.hitMesh));
        magnetosphere.handles.forEach((h) => targets.push(h.mesh));
      } else if (regime === 'cislunar') {
        cislunarRegime.lagrangeHandles.forEach((m) => targets.push(m));
        targets.push(cislunarRegime.moonMesh);
      } else if ((regime === 'inner-sol' || regime === 'solar-system') && builtSystem) {
        builtSystem.bodies.forEach((b) => targets.push(b.spinMesh));
        if (propsRef.current.layers.probes && propsRef.current.systemId === 'sol') {
          probesLayer.handles.forEach((h) => targets.push(h.hitMesh));
        }
      } else if (regime === 'other-star-systems') {
        otherSystemsRegime.handles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'interstellar') {
        interstellarRegime.starHandles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'stellar-nurseries') {
        nebulaeRegime.handles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'compact-objects') {
        compactRegime.handles.forEach((h) => targets.push(h.hitMesh));
        compactRegime.gwHandles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'unexplained-anomalies') {
        exoticRegime.handles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'galactic') {
        milkyWayRegime.landmarkHandles.forEach((h) => targets.push(h.hitMesh));
      } else if (regime === 'local-group-galaxies' || regime === 'galaxy-clusters') {
        richGalaxiesRegime.galaxyHandles.forEach((h) => targets.push(h.hitMesh));
      }
      return targets;
    };

    const dispatchHitSelection = (hit: THREE.Intersection, closeZoom = false) => {
      const ud = hit.object.userData;
      if (ud?.craftId) propsRef.current.onSelect({ kind: 'surface-craft', id: String(ud.craftId) });
      else if (ud?.v2Id) propsRef.current.onSelect({ kind: 'v2', id: String(ud.v2Id) });
      else if (ud?.bodyId && ud.bodyId === 'moon-cislunar') propsRef.current.onSelect({ kind: 'sol', id: 'moon' });
      else if (ud?.bodyId) propsRef.current.onSelect({ kind: 'sol', id: String(ud.bodyId) });
      else if (ud?.satNoradId) propsRef.current.onSelect({ kind: 'sat', id: `sat:${ud.satNoradId}`, satNoradId: Number(ud.satNoradId) });
      else if (ud?.probeId) propsRef.current.onSelect({ kind: 'probe', id: String(ud.probeId) });
      else if (ud?.alienSysId) propsRef.current.onSelect({ kind: 'alien-system', id: String(ud.alienSysId) });
      else if (ud?.starId) propsRef.current.onSelect({ kind: 'star', id: String(ud.starId) });
      else if (ud?.nebulaId) propsRef.current.onSelect({ kind: 'nebula', id: String(ud.nebulaId) });
      else if (ud?.compactId) propsRef.current.onSelect({ kind: 'compact', id: String(ud.compactId) });
      else if (ud?.anomalyId) propsRef.current.onSelect({ kind: 'anomaly', id: String(ud.anomalyId) });
      else if (ud?.lagrangeId) propsRef.current.onSelect({ kind: 'lagrange', id: String(ud.lagrangeId) });
      else if (ud?.galaxyId) propsRef.current.onSelect({ kind: 'galaxy', id: String(ud.galaxyId) });
      else if (ud?.mwLandmarkId) {
        const lm = milkyWayRegime.landmarkHandles.get(String(ud.mwLandmarkId))?.data;
        if (lm?.starSystemId && propsRef.current.onOpenInventorySystem) {
          propsRef.current.onOpenInventorySystem(lm.starSystemId);
        } else if (lm?.alienSysId) {
          propsRef.current.onSelect({ kind: 'alien-system', id: lm.alienSysId });
        } else if (lm?.nebulaId) {
          propsRef.current.onSelect({ kind: 'nebula', id: lm.nebulaId });
        } else if (lm?.compactId) {
          propsRef.current.onSelect({ kind: 'compact', id: lm.compactId });
        } else if (lm?.starId) {
          propsRef.current.onSelect({ kind: 'star', id: lm.starId });
        } else if (lm?.id === 'mw-omega-cen') {
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:omega-centauri' });
        } else if (lm?.id === 'mw-m13') {
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:hercules-m13' });
        } else if (lm?.id === 'mw-pleiades') {
          propsRef.current.onSelect({ kind: 'v2', id: 'urn:cosmos:mw:pleiades-m45' });
        }
      }

      if (closeZoom) {
        const p = propsRef.current;
        const objPos = new THREE.Vector3();
        hit.object.getWorldPosition(objPos);
        const dir = camera.position.clone().sub(objPos);
        if (dir.lengthSq() < 0.01) dir.set(0, 0.35, 1);
        dir.normalize();
        let minSafe = 5.0;
        if (ud?.bodyId && builtSystem) {
          const fb = builtSystem.bodies.get(String(ud.bodyId));
          minSafe = resolveSelectionMinDistance(
            { kind: 'sol', id: String(ud.bodyId) },
            {
              solBody: fb
                ? { kind: fb.data.kind, sceneRadius: fb.data.sceneRadius, hasRings: Boolean(fb.data.rings) }
                : undefined,
              planetSizeScale: p.planetSizeScale,
            },
          );
        } else if (ud?.compactId) {
          minSafe = resolveSelectionMinDistance({ kind: 'compact', id: String(ud.compactId) });
        } else if (ud?.craftId) {
          minSafe = resolveSelectionMinDistance({ kind: 'surface-craft', id: String(ud.craftId) });
        } else if (ud?.galaxyId) {
          minSafe = resolveSelectionMinDistance({ kind: 'galaxy', id: String(ud.galaxyId) });
        }
        const dist = Math.max(minSafe * 1.45, Math.min(hit.distance * 0.34, 24));
        transitionRef.current = {
          active: true,
          goalTarget: objPos,
          goalPos: objPos.clone().addScaledVector(dir, dist),
          preserveDuringWheel: false,
        };
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      freeDragging = false;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const regime = scaleExponentToRegime(propsRef.current.scaleExponent);
      const hits = raycaster.intersectObjects(pickTargetsForRegime(regime), false);
      if (hits.length > 0) {
        dispatchHitSelection(hits[0], false);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const regime = scaleExponentToRegime(propsRef.current.scaleExponent);
      const hits = raycaster.intersectObjects(pickTargetsForRegime(regime), false);
      if (hits.length > 0) {
        dispatchHitSelection(hits[0], true);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const nw = Math.max(1, container.clientWidth);
      const nh = Math.max(1, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const tmpWorld = new THREE.Vector3();
    const tmpWorld2 = new THREE.Vector3();
    const tmpProj = new THREE.Vector3();
    const tmpNdc = new THREE.Vector3();
    const tmpPrevPos = new THREE.Vector3();
    const tmpPrevMoonPos = new THREE.Vector3();
    const tmpPrevSatPos = new THREE.Vector3();
    const tmpAntiSun = new THREE.Vector3();
    const tmpDelta = new THREE.Vector3();
    const tmpForward = new THREE.Vector3();
    const tmpRight = new THREE.Vector3();
    const tmpMove = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const earthReferenceBody = STAR_SYSTEMS.sol.bodies.find((b) => b.id === 'earth');

    const frustumLod = new CameraFrustumLod();
    const prevOpacityByRegime = new Map<CosmicScaleRegime, number>();
    let highResTimer: number | null = null;
    let lastUpgradedBody: BuiltBody | null = null;
    let lastUpgradedKey = '';
    let activeHighResBody: string | null = null;
    let activeTexTier: TextureQualityTier = '1k';
    let lastPerfEmit = 0;
    let fpsAccum = 0;
    let fpsFrames = 0;
    let lastFps = 60;
    let prevWireframe = false;

    const applyBodyTextureTier = (
      body: BuiltBody,
      tier: TextureQualityTier,
    ) => {
      const arch = body.data.texture;
      if (!arch) return;
      try {
        const set = getPlanetTextureSet(arch, tier);
        if (body.earthShaderMat) {
          body.earthShaderMat.uniforms.uDayMap.value = set.map;
          if (set.nightLightsMap && body.earthShaderMat.uniforms.uNightMap) {
            body.earthShaderMat.uniforms.uNightMap.value = set.nightLightsMap;
          }
        } else if (body.spinMesh.material instanceof THREE.MeshStandardMaterial) {
          body.spinMesh.material.map = set.map;
          if (set.normalMap) body.spinMesh.material.normalMap = set.normalMap;
          if (set.roughnessMap) body.spinMesh.material.roughnessMap = set.roughnessMap;
          if (set.emissiveMap) body.spinMesh.material.emissiveMap = set.emissiveMap;
          body.spinMesh.material.needsUpdate = true;
        }
        if (body.cloudMesh && set.cloudsMap && body.cloudMesh.material instanceof THREE.MeshStandardMaterial) {
          body.cloudMesh.material.map = set.cloudsMap;
          body.cloudMesh.material.needsUpdate = true;
        }
      } catch (err) {
        console.warn('Skipped texture tier upgrade:', err);
      }
    };

    let rafId = 0;
    let disposed = false;
    let isContextLost = false;
    let lastTime = performance.now();
    let elapsed = 0;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(rafId);
      setContextLost(true);
    };
    const onContextRestored = () => {
      isContextLost = false;
      setContextLost(false);
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);
    let lastHudEmit = 0;
    let glTimer: number | null = null;
    let lastSpeedEmit = '';

    const afterDraw = (cb: FrameRequestCallback) => {
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(cb);
        return;
      }
      const glCtx = renderer.getContext() as WebGL2RenderingContext;
      const sync = glCtx.fenceSync?.(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
      glCtx.flush();
      const poll = () => {
        if (disposed) return;
        if (sync && glCtx.clientWaitSync(sync, 0, 0) === glCtx.TIMEOUT_EXPIRED) {
          glTimer = window.setTimeout(poll, 16);
        } else {
          if (sync) glCtx.deleteSync(sync);
          glTimer = window.setTimeout(() => {
            if (!disposed) rafId = requestAnimationFrame(cb);
          }, 80);
        }
      };
      glTimer = window.setTimeout(poll, 16);
    };

    const placedLabelBoxes: Array<{ l: number; r: number; t: number; b: number }> = [];
    const primaryMwIds = new Set([
      'mw-sgr-a',
      'mw-sol',
      'mw-trappist-1',
      'mw-kepler-90',
      'mw-gaia-bh1',
      'mw-cygnus-x1',
      'mw-carina',
      'mw-pleiades',
      'mw-omega-cen',
      'mw-m13',
      'mw-crab',
      'mw-orion-m42',
      'mw-stephenson2',
      'mw-uy-scuti',
      'mw-betelgeuse',
      'mw-rigel',
      'mw-sirius',
      'mw-vega',
      'mw-arches',
      'mw-quintuplet',
      'mw-pistol-star',
      'mw-eagle-m16',
      'mw-lagoon-m8',
      'mw-ring-m57',
      'mw-helix',
      'mw-double-cluster',
      'mw-heart-soul',
      'mw-47-tuc',
      'mw-rosette',
      'mw-veil',
      'mw-w43',
      'mw-w49',
      'mw-sgr-b2',
      'mw-m4',
    ]);
    const sortedMwHandles = [...milkyWayRegime.landmarkHandles.values()].sort(
      (a, b) => Number(primaryMwIds.has(b.data.id)) - Number(primaryMwIds.has(a.data.id)),
    );
    const sortedGalHandles = [...richGalaxiesRegime.galaxyHandles.values()].sort(
      (a, b) => b.data.diameterKly - a.data.diameterKly,
    );

    const hideLabelEl = (el: HTMLButtonElement | undefined) => {
      if (el && el.style.opacity !== '0') {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
    };

    const projectLabel = (key: string, pos: THREE.Vector3, yOffset: number, cw: number, ch: number, active: boolean) => {
      const el = labelMap.get(key);
      if (!el) return;
      if (!propsRef.current.layers.labels) {
        hideLabelEl(el);
        return;
      }
      tmpProj.copy(pos);
      tmpProj.y += yOffset;
      tmpNdc.copy(tmpProj).project(camera);
      if (tmpNdc.z <= -1 || tmpNdc.z >= 1 || tmpNdc.x < -1.04 || tmpNdc.x > 1.04 || tmpNdc.y < -1.04 || tmpNdc.y > 1.04) {
        hideLabelEl(el);
      } else {
        const sx = (tmpNdc.x * 0.5 + 0.5) * cw;
        const sy = (-tmpNdc.y * 0.5 + 0.5) * ch;
        const halfW = Math.min(110, Math.max(24, ((el.textContent?.length ?? 6) * 5.8 + 8) * 0.5));
        const top = sy - 16;
        const bottom = sy + 2;
        const left = sx - halfW;
        const right = sx + halfW;

        const isMobileChrome = cw < 768;
        const padX = isMobileChrome ? 6 : 0;
        const padY = isMobileChrome ? 4 : 0;
        const blockedByChrome = sy < (isMobileChrome ? 92 : 56) || sy > ch - (isMobileChrome ? 128 : 102);
        const collides =
          !active &&
          (blockedByChrome ||
            placedLabelBoxes.some(
              (box) => left - padX < box.r && right + padX > box.l && top - padY < box.b && bottom + padY > box.t,
            ));

        if (collides) {
          hideLabelEl(el);
        } else {
          placedLabelBoxes.push({ l: left, r: right, t: top, b: bottom });
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          const nextOp = active ? '1' : '0.86';
          if (el.style.opacity !== nextOp) el.style.opacity = nextOp;
          if (el.style.pointerEvents !== 'auto') el.style.pointerEvents = 'auto';
        }
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const p = propsRef.current;
      const sys = STAR_SYSTEMS[p.systemId];

      // Reconcile external scale changes (slider / regime buttons) without rubber-banding stale wheel echoes
      if (Math.abs(p.scaleExponent - lastPropsExpRef.current) > 1e-4) {
        const isWheelEcho =
          wheelDrivingRef.current &&
          lastEmittedExpRef.current !== null &&
          Math.abs(p.scaleExponent - lastEmittedExpRef.current) < 0.09;
        lastPropsExpRef.current = p.scaleExponent;
        if (!isWheelEcho) {
          const externalJump = Math.abs(p.scaleExponent - smoothExpRef.current);
          targetExpRef.current = p.scaleExponent;
          if (externalJump > 2.8) {
            wheelDrivingRef.current = false;
            smoothExpRef.current = p.scaleExponent;
          }
        }
      }

      // Smooth frame-by-frame exponent damping so wheel/pinch/slider glides across ALL 18 layers continuously
      const expLerp = isSoftwareGl ? 0.65 : 1 - Math.exp(-8.0 * dt);
      const expDiff = targetExpRef.current - smoothExpRef.current;
      if (Math.abs(expDiff) > 0.0005) {
        smoothExpRef.current += expDiff * expLerp;
      } else {
        smoothExpRef.current = targetExpRef.current;
        if (wheelDrivingRef.current && now - wheelLastAtRef.current > 280) {
          wheelDrivingRef.current = false;
        }
      }
      const activeExp = smoothExpRef.current;
      const regime = scaleExponentToRegime(activeExp);

      // Update renderer lighting & camera controls
      renderer.toneMappingExposure = p.exposure;
      // Enable free OrbitControls zoom inside inner-sol when inspecting non-Earth bodies or free-orbiting Sun/Mars,
      // while preserving continuous scale zoom when zooming towards Earth or in continuous flight.
      const continuousZoomActive = p.flightMode === 'orbit' && !p.scaleLock && !p.selection;
      const camToEarthNow = earthWorldPosRef.clone().sub(camera.position);
      const camDistEarthNow = camToEarthNow.length();
      const camDirNow = camera.getWorldDirection(new THREE.Vector3());
      const aimDotNow = camDistEarthNow > 1e-4 ? camToEarthNow.normalize().dot(camDirNow) : 1;
      const isAimedAtEarthNow =
        (aimDotNow > 0.42 && camDistEarthNow < 45) ||
        controls.target.distanceTo(earthWorldPosRef) <= 18 ||
        (p.selection?.kind === 'sol' && p.selection.id === 'earth');

      const inInnerSolBand =
        p.systemId === 'sol' &&
        activeExp >= 9.12 &&
        activeExp <= 11.25 &&
        !wheelDrivingRef.current &&
        !isAimedAtEarthNow;
      controls.enableZoom =
        p.flightMode === 'orbit' && (!continuousZoomActive || inInnerSolBand);
      controls.zoomToCursor = p.selection ? false : p.zoomToCursor;
      hemiLight.intensity = 0.06 + p.ambientFill * 0.92;
      rimKeyLight.intensity = 0.06 + p.ambientFill * 0.72;
      brassBounceLight.intensity = 0.05 + p.ambientFill * 0.62;
      if (Math.abs(camera.fov - p.fov) > 0.05) {
        camera.fov = p.fov;
        camera.updateProjectionMatrix();
      }

      // Dynamic minDistance/maxDistance: wide & wall-free during continuous flight, tight around focused bodies
      const regimeBounds = getRegimeScrollBounds(regime);
      if (p.selection) {
        if (p.selection.kind === 'sol' && p.selection.id === 'moon') {
          controls.minDistance = 2.6 * cislunarRegime.group.scale.x;
        } else if (
          p.selection.kind === 'sol' &&
          p.selection.id === 'earth' &&
          (activeExp <= 9.1 || !builtSystem?.group.visible)
        ) {
          controls.minDistance =
            regime === 'cislunar'
              ? 7.8 * cislunarRegime.group.scale.x
              : regime === 'karman-atmosphere'
                ? 22.0 * karmanRegime.group.scale.x
                : 14.5 * earthRegime.group.scale.x;
        } else {
          const fb = p.selection.kind === 'sol' && builtSystem ? builtSystem.bodies.get(p.selection.id) : undefined;
          const gScale = builtSystem ? builtSystem.group.scale.x : 1;
          controls.minDistance = resolveSelectionMinDistance(p.selection, {
            solBody: fb
              ? { kind: fb.data.kind, sceneRadius: fb.data.sceneRadius * gScale, hasRings: Boolean(fb.data.rings) }
              : undefined,
            planetSizeScale: p.planetSizeScale,
          });
        }
        controls.maxDistance = Math.max(regimeBounds.maxDist * 1.45, 260);
      } else if (inInnerSolBand) {
        controls.minDistance = 2.0;
        controls.maxDistance = 175;
      } else if (continuousZoomActive) {
        controls.minDistance = 4.5;
        controls.maxDistance = 600;
      } else {
        controls.minDistance = regimeBounds.minDist;
        controls.maxDistance = Math.max(regimeBounds.maxDist * 1.45, 260);
      }

      // Handle flight mode transition (orbit ↔ 6-DOF free-flight)
      if (p.flightMode !== prevFlightModeRef.current) {
        prevFlightModeRef.current = p.flightMode;
        controls.enabled = p.flightMode === 'orbit';
        if (p.flightMode === 'free') {
          transitionRef.current.active = false;
          freeEuler.setFromQuaternion(camera.quaternion, 'YXZ');
        } else {
          camera.getWorldDirection(tmpForward);
          controls.target.copy(camera.position).addScaledVector(tmpForward, 36);
          controls.update();
        }
      }
      controls.autoRotate = p.flightMode === 'orbit' && p.autoOrbit;

      // Advance simulation Julian Date (supports single-frame step from Dev Toolbar)
      const stepActive = pendingStepRef.current;
      pendingStepRef.current = false;
      jdRef.current = stepJulianDate(
        jdRef.current,
        stepActive ? 0.25 : dt,
        p.daysPerSecond,
        p.isPlaying || stepActive,
      );
      const jd = jdRef.current;
      const simDate = new Date(julianDateToUtcMs(jd));

      // Detect regime transition -> swap labels, throttle React HUD sync ONLY during active wheel scrolling
      const expDelta = Math.abs(activeExp - prevExpRef.current);
      prevExpRef.current = activeExp;
      const regimeChanged = regime !== prevRegimeRef.current;
      if (
        wheelDrivingRef.current &&
        Math.abs(activeExp - lastPropsExpRef.current) > 0.04 &&
        (now - lastReactSyncRef.current > 85 || regimeChanged)
      ) {
        lastReactSyncRef.current = now;
        const roundedExp = Number(activeExp.toFixed(2));
        lastPropsExpRef.current = roundedExp;
        lastEmittedExpRef.current = roundedExp;
        p.onScaleExponentStep(roundedExp);
      }

      if (regimeChanged) {
        prevRegimeRef.current = regime;
        rebuildLabelsForRegime(regime, p.systemId);
        // Only run preset framing for large explicit jumps (e.g. clicking a distant regime tab);
        // continuous wheel/pinch/slider/adjacent-tab motion preserves smooth viewing framing.
        if (!wheelDrivingRef.current && !p.selection && p.flightMode === 'orbit' && expDelta > 2.8) {
          computePreset('overview');
        }
      }

      // ─── Simultaneous Nested Concentric Universe (ALL 18 layers without hard walls) ──
      const applyLayerState = (
        key: CosmicScaleRegime,
        group: THREE.Object3D,
        opacity: number,
        scale: number,
        visible: boolean,
        renderOrder = 0,
      ) => {
        group.visible = visible;
        group.renderOrder = renderOrder;
        if (!visible) {
          group.scale.setScalar(1);
          prevOpacityByRegime.set(key, 0);
          return;
        }
        group.scale.setScalar(scale);
        const prevOp = prevOpacityByRegime.get(key) ?? -1;
        if (Math.abs(prevOp - opacity) > 0.014 || (opacity >= 0.99 && prevOp < 0.99)) {
          prevOpacityByRegime.set(key, opacity);
          applyGroupOpacitySmooth(group, opacity);
        }
      };

      const syncLayer = (id: CosmicScaleRegime, group: THREE.Object3D, forceVisible?: boolean) => {
        const st = computeNestedUniverseLayerState(activeExp, id);
        let vis = st.visible;
        if (['surface-probe', 'karman-atmosphere', 'earth-orbit', 'cislunar'].includes(id)) {
          if (activeExp > 11.2) {
            vis = false;
          }
        }
        applyLayerState(
          id,
          group,
          st.opacity,
          st.scale,
          forceVisible !== undefined ? forceVisible && vis : vis,
          st.renderOrder,
        );
      };

      // Capture world position of currently tracked Solar System body / Moon / Satellite before updating scales & transforms
      const focusedSolIdEarly = p.selection?.kind === 'sol' ? p.selection.id : null;
      const focusedBodyEarly = focusedSolIdEarly && builtSystem ? builtSystem.bodies.get(focusedSolIdEarly) : undefined;
      if (focusedBodyEarly) focusedBodyEarly.rootGroup.getWorldPosition(tmpPrevPos);
      if (focusedSolIdEarly === 'moon') cislunarRegime.moonGroup.getWorldPosition(tmpPrevMoonPos);
      const focusedSatNoradEarly = p.selection?.kind === 'sat' ? p.selection.satNoradId : undefined;
      const focusedSatHandleEarly = focusedSatNoradEarly ? earthRegime.satHandles.get(focusedSatNoradEarly) : undefined;
      if (focusedSatHandleEarly) focusedSatHandleEarly.mesh.getWorldPosition(tmpPrevSatPos);

      const earthRefState = earthReferenceBody
        ? computeOrbitalStateAtJD(earthReferenceBody, jd, STAR_SYSTEMS.sol, p.scaleMode)
        : { position: { x: 19.6, y: 0, z: 0 }, heliocentricAu: { x: 1, y: 0, z: 0 } };
      const earthHelio = earthRefState.heliocentricAu;
      const toSunDir = normalizeDirection3({
        x: -earthHelio.x,
        y: -earthHelio.y,
        z: -earthHelio.z,
      });

      // Shared Solar System group across inner-sol & solar-system (C¹-smooth unified scale + Earth-to-Sun rebase)
      const stInner = computeNestedUniverseLayerState(activeExp, 'inner-sol');
      const stSol = computeNestedUniverseLayerState(activeExp, 'solar-system');
      const solOp = Math.max(stInner.opacity, stSol.opacity);
      const solVis = stInner.visible || stSol.visible;
      const solScale = computeContinuousLayerScale(activeExp, 11.95);
      const solOrder = Math.max(stInner.renderOrder, stSol.renderOrder);
      const rebase = computeSolSystemRebaseOffset(
        activeExp,
        p.systemId === 'sol' ? earthRefState.position : { x: 0, y: 0, z: 0 },
        solScale,
      );
      earthWorldPosRef.set(rebase.earthWorldPos.x, rebase.earthWorldPos.y, rebase.earthWorldPos.z);

      // Keep camera & orbit target anchored relative to Earth smoothly whenever Earth rebases
      // between heliocentric & geocentric coordinates while camera is genuinely near Earth.
      if (hasPrevEarthWorldPos && !transitionRef.current.active && p.systemId === 'sol') {
        const blendChanged = Math.abs(rebase.geocentricBlend - prevGeoBlend) > 1e-5;
        const camNearPrevEarth = camera.position.distanceTo(prevEarthWorldPos) < 16.5;
        if (blendChanged && camNearPrevEarth && (rebase.geocentricBlend > 0.001 || prevGeoBlend > 0.001)) {
          tmpDelta.subVectors(earthWorldPosRef, prevEarthWorldPos);
          camera.position.add(tmpDelta);
          controls.target.add(tmpDelta);
        }
      }
      prevEarthWorldPos.copy(earthWorldPosRef);
      prevGeoBlend = rebase.geocentricBlend;
      hasPrevEarthWorldPos = true;

      // Auto-engage Earth layers when the camera itself physically moves/dollies right up to Earth
      if (
        p.systemId === 'sol' &&
        !transitionRef.current.active &&
        !wheelDrivingRef.current &&
        shouldAutoEngageEarthFromCameraProximity({
          activeExp,
          camToEarthDist: camera.position.distanceTo(earthWorldPosRef),
          targetToEarthDist: controls.target.distanceTo(earthWorldPosRef),
          selectedKind: p.selection?.kind ?? null,
          selectedId: p.selection?.id ?? null,
          scaleLock: p.scaleLock,
          flightMode: p.flightMode,
        })
      ) {
        if (p.selection?.kind === 'sol' && p.selection.id === 'earth') {
          p.onSelect(null);
        }
        targetExpRef.current = 8.95;
        wheelDrivingRef.current = true;
        wheelLastAtRef.current = now;
      }

      const vertTrans = computeLowerLayerVerticalTransitions(activeExp);

      syncLayer('surface-probe', spacecraftGallery.group);
      spacecraftGallery.group.position.set(
        rebase.earthWorldPos.x,
        rebase.earthWorldPos.y + vertTrans.spacecraftLiftY,
        rebase.earthWorldPos.z,
      );

      syncLayer('karman-atmosphere', karmanRegime.group);
      karmanRegime.group.position.set(
        rebase.earthWorldPos.x,
        rebase.earthWorldPos.y + vertTrans.karmanRiseY,
        rebase.earthWorldPos.z,
      );

      syncLayer('earth-orbit', earthRegime.group);
      earthRegime.group.position.set(rebase.earthWorldPos.x, rebase.earthWorldPos.y, rebase.earthWorldPos.z);

      syncLayer('cislunar', cislunarRegime.group);
      cislunarRegime.group.position.set(rebase.earthWorldPos.x, rebase.earthWorldPos.y, rebase.earthWorldPos.z);

      if (builtSystem) {
        builtSystem.group.position.set(rebase.offset.x, rebase.offset.y, rebase.offset.z);
        applyLayerState('solar-system', builtSystem.group, solOp, solScale, solVis, solOrder);
      }
      solarWind.points.visible = solVis && p.systemId === 'sol' && p.layers.solarWind && solOp > 0.22;
      solarWind.points.scale.setScalar(solScale);
      solarWind.points.position.set(rebase.offset.x, rebase.offset.y, rebase.offset.z);
      probesLayer.group.visible = solVis && p.systemId === 'sol' && p.layers.probes && solOp > 0.18;
      probesLayer.group.scale.setScalar(solScale);
      probesLayer.group.position.set(rebase.offset.x, rebase.offset.y, rebase.offset.z);
      celestialEqGrid.visible = p.systemId === 'sol' && p.layers.eqGrid && activeExp >= 7.0 && activeExp <= 14.5;
      celestialEqGrid.position.set(rebase.earthWorldPos.x, rebase.earthWorldPos.y, rebase.earthWorldPos.z);

      syncLayer('kuiper-heliopause', kuiperRegime.group);
      syncLayer('oort-cloud', oortRegime.group);
      syncLayer('other-star-systems', otherSystemsRegime.group);
      syncLayer('interstellar', interstellarRegime.group);
      interstellarRegime.starHandles.forEach((h, id) => {
        if (id === 'sol-star') {
          h.root.visible = activeExp >= 15.6;
        }
        h.bodyMesh.visible = activeExp >= 16.5;
      });
      syncLayer('stellar-nurseries', nebulaeRegime.group);
      syncLayer('compact-objects', compactRegime.group);
      syncLayer('unexplained-anomalies', exoticRegime.group);
      syncLayer('galactic', milkyWayRegime.group);
      for (const cs of milkyWayRegime.coreSprites) {
        cs.visible = activeExp >= 17.5;
      }

      // Real ecliptic-to-galactic inclination (~60.2° = 1.05 rad) when viewed from Earth/Sol sky,
      // smoothly flattening to face-on galactic disk when zoomed out to Milky Way scale
      const galTiltT = Math.max(0, Math.min(1, (18.4 - activeExp) / 3.2));
      milkyWayRegime.group.rotation.x = galTiltT * galTiltT * (3 - 2 * galTiltT) * 1.05;

      // Shared sculptural 3D galaxies across local-group-galaxies & galaxy-clusters (C¹-smooth unified scale!)
      const stLG = computeNestedUniverseLayerState(activeExp, 'local-group-galaxies');
      const stCl = computeNestedUniverseLayerState(activeExp, 'galaxy-clusters');
      const galOp = Math.max(stLG.opacity, stCl.opacity);
      const galVis = stLG.visible || stCl.visible;
      const galScale = computeContinuousLayerScale(activeExp, 23.15);
      const galOrder = Math.max(stLG.renderOrder, stCl.renderOrder);
      applyLayerState('local-group-galaxies', richGalaxiesRegime.group, galOp, galScale, galVis, galOrder);

      syncLayer('cosmic-web', cosmicWebRegime, p.layers.cosmicWeb);
      syncLayer('observable-horizon', cmbRegime.group);

      const solVisible = builtSystem ? builtSystem.group.visible : false;

      // Sub-layer toggles inside interstellar / cosmic-web / earth-orbit
      magnetosphere.group.visible = p.layers.magnetosphere;
      if (gaiaExoClouds.gaiaPoints) gaiaExoClouds.gaiaPoints.visible = p.layers.gaia;
      if (gaiaExoClouds.exoPoints) gaiaExoClouds.exoPoints.visible = p.layers.exoplanets;
      cosmicWebCloud.visible = p.layers.cosmicWeb;

      // Wireframe toggle for geometry inspection (from Dev Toolbar)
      if (p.wireframeMode !== prevWireframe) {
        prevWireframe = p.wireframeMode;
        builtSystem?.bodies.forEach((b) => {
          if (b.spinMesh.material instanceof THREE.MeshStandardMaterial) {
            b.spinMesh.material.wireframe = p.wireframeMode;
          }
        });
        if (earthRegime.earthMesh.material instanceof THREE.ShaderMaterial) {
          earthRegime.earthMesh.material.wireframe = p.wireframeMode;
        }
      }

      frustumLod.update(camera);
      let visibleBodiesCount = 0;
      let culledBodiesCount = 0;

      const cw = renderer.domElement.clientWidth;
      const ch = renderer.domElement.clientHeight;
      placedLabelBoxes.length = 0;
      let activeSatState: PropagatedSatellite | null = null;

      // ── Update Regime 1: Earth Orbit + Live SGP4 Swarm + Magnetosphere ──
      if (earthRegime.group.visible) {
        const gmst = computeGmstRad(jd);
        earthRegime.earthMesh.rotation.y = gmst;
        if (earthRegime.cloudMesh) earthRegime.cloudMesh.rotation.y = gmst * 1.025 + elapsed * 0.008;
        earthRegime.earthShaderMat.uniforms.uStarPos.value.set(
          rebase.earthWorldPos.x + toSunDir.x * 240,
          rebase.earthWorldPos.y + toSunDir.y * 240,
          rebase.earthWorldPos.z + toSunDir.z * 240,
        );
        earthRegime.earthShaderMat.uniforms.uNightLightsEnabled.value = p.layers.nightLights ? 1.0 : 0.0;
        earthRegime.earthShaderMat.uniforms.uNightFill.value = Math.max(0.18, p.ambientFill);

        if (p.layers.magnetosphere) {
          magnetosphere.updateFromWeather(p.spaceWeather, elapsed);
          if (regime === 'earth-orbit') {
            magnetosphere.handles.forEach((h, key) => {
              h.mesh.getWorldPosition(tmpWorld);
              projectLabel(
                `geospace-${key}`,
                tmpWorld,
                2.5 * earthRegime.group.scale.x,
                cw,
                ch,
                p.selection?.kind === 'v2' && p.selection.id === h.v2Id,
              );
            });
          }
        }

        // Detailed featured satellite models + ground track lines
        for (const s of featuredSats) {
          const handle = earthRegime.satHandles.get(s.noradId);
          if (!handle) continue;
          const prop = propagateSatelliteAtTime(s, simDate);
          if (prop) {
            handle.mesh.position.set(
              prop.positionKm.x * KM_TO_EARTH_SCENE,
              prop.positionKm.y * KM_TO_EARTH_SCENE,
              prop.positionKm.z * KM_TO_EARTH_SCENE,
            );
            handle.mesh.lookAt(earthRegime.group.position);
            handle.orbitLine.visible = p.layers.orbits;
            if (regime === 'earth-orbit') {
              handle.mesh.getWorldPosition(tmpWorld);
              projectLabel(
                `sat:${s.noradId}`,
                tmpWorld,
                1.1 * earthRegime.group.scale.x,
                cw,
                ch,
                p.selection?.kind === 'sat' && p.selection.satNoradId === s.noradId,
              );
            }
            if (p.selection?.kind === 'sat' && p.selection.satNoradId === s.noradId) {
              activeSatState = prop;
            }
          }
        }

        // Smoothly co-move camera with the tracked orbiting satellite (ISS, Hubble, CSS, etc.)
        if (
          p.flightMode === 'orbit' &&
          focusedSatHandleEarly &&
          focusedSatNoradEarly &&
          prevSelKeyRef.current === `${p.selection?.kind}:${p.selection?.id}`
        ) {
          focusedSatHandleEarly.mesh.getWorldPosition(tmpWorld2);
          tmpDelta.subVectors(tmpWorld2, tmpPrevSatPos);
          if (tmpDelta.lengthSq() > 0 && tmpDelta.lengthSq() < 100) {
            camera.position.add(tmpDelta);
            controls.target.add(tmpDelta);
            if (transitionRef.current.active) {
              transitionRef.current.goalTarget.copy(tmpWorld2);
              transitionRef.current.goalPos.add(tmpDelta);
            }
          }
        }

        // GPU-instanced swarm for remaining satellites (skipping featuredSats already rendered with full PBR models)
        const swarmTotal = Math.min(instancedSwarm.maxCount + featuredSats.length, p.satellites.length);
        const swarmCount = Math.max(0, swarmTotal - featuredSats.length);
        instancedSwarm.setSatelliteCount(swarmCount);
        for (let i = featuredSats.length; i < swarmTotal; i++) {
          const rec = p.satellites[i];
          const posKm = propagateSatellitePositionKm(rec, simDate);
          if (posKm) {
            const tint =
              rec.group === 'starlink'
                ? '#60a5fa'
                : rec.group === 'geo'
                  ? '#fbbf24'
                  : rec.group === 'weather'
                    ? '#34d399'
                    : '#94a3b8';
            instancedSwarm.updateInstance(
              i - featuredSats.length,
              posKm.x * KM_TO_EARTH_SCENE,
              posKm.y * KM_TO_EARTH_SCENE,
              posKm.z * KM_TO_EARTH_SCENE,
              tint,
            );
            if (p.selection?.kind === 'sat' && p.selection.satNoradId === rec.noradId && !activeSatState) {
              activeSatState = propagateSatelliteAtTime(rec, simDate);
            }
          }
        }
        instancedSwarm.finalizeFrame();
      }

      // ── Update Regime 2: Cislunar, GEO Ring & Lagrange Points (L1–L5) ──
      if (regime === 'cislunar' || cislunarRegime.group.visible) {
        const gmstC = computeGmstRad(jd);
        cislunarRegime.earthMesh.rotation.y = gmstC;
        cislunarRegime.earthShaderMat.uniforms.uStarPos.value.set(
          rebase.earthWorldPos.x + toSunDir.x * 240,
          rebase.earthWorldPos.y + toSunDir.y * 240,
          rebase.earthWorldPos.z + toSunDir.z * 240,
        );
        cislunarRegime.earthShaderMat.uniforms.uNightLightsEnabled.value = p.layers.nightLights ? 1.0 : 0.0;
        cislunarRegime.earthShaderMat.uniforms.uNightFill.value = Math.max(0.22, p.ambientFill);

        const moonAngle = computeMoonPhaseRad(jd);
        const moonR = 52;
        const moonInc = 5.14 * (Math.PI / 180);
        cislunarRegime.moonGroup.position.set(
          Math.cos(moonAngle) * moonR,
          Math.sin(moonAngle) * Math.sin(moonInc) * moonR,
          -Math.sin(moonAngle) * Math.cos(moonInc) * moonR,
        );
        cislunarRegime.moonMesh.rotation.y = moonAngle;

        // Align Sun-Earth L1-L5 along true heliocentric Sun-Earth line at Julian Date JD
        const sunXZLen = Math.hypot(toSunDir.x, toSunDir.z) || 1;
        const sx = toSunDir.x / sunXZLen;
        const sz = toSunDir.z / sunXZLen;
        const px = -sz;
        const pz = sx;
        const cScale = cislunarRegime.group.scale.x;
        cislunarRegime.lagrangeHandles.forEach((m, id) => {
          if (id === 'L1') m.position.set(sx * 32, 0, sz * 32);
          else if (id === 'L2') m.position.set(-sx * 36, 0, -sz * 36);
          else if (id === 'L3') m.position.set(sx * 74, 0, sz * 74);
          else if (id === 'L4') m.position.set((sx * 0.5 + px * 0.866) * 74, 0, (sz * 0.5 + pz * 0.866) * 74);
          else if (id === 'L5') m.position.set((sx * 0.5 - px * 0.866) * 74, 0, (sz * 0.5 - pz * 0.866) * 74);
          m.rotation.y += dt * 0.45;
          if (regime === 'cislunar') {
            m.getWorldPosition(tmpWorld);
            projectLabel(`lp:${id}`, tmpWorld, 2.0 * cScale, cw, ch, p.selection?.kind === 'lagrange' && p.selection.id === id);
          }
        });

        if (regime === 'cislunar') {
          cislunarRegime.group.getWorldPosition(tmpWorld);
          projectLabel('cislunar-earth', tmpWorld, 6.4 * cScale, cw, ch, p.selection?.id === 'earth');
          cislunarRegime.moonGroup.getWorldPosition(tmpWorld);
          projectLabel('cislunar-moon', tmpWorld, 2.4 * cScale, cw, ch, p.selection?.id === 'moon');
          tmpWorld.set(16.8 * cScale, 1.8 * cScale, 0).add(cislunarRegime.group.position);
          projectLabel('cislunar-geo', tmpWorld, 0, cw, ch, false);
        }

        if (p.flightMode === 'orbit' && focusedSolIdEarly === 'moon' && prevSelKeyRef.current === 'sol:moon') {
          cislunarRegime.moonGroup.getWorldPosition(tmpWorld2);
          tmpDelta.subVectors(tmpWorld2, tmpPrevMoonPos);
          camera.position.add(tmpDelta);
          controls.target.add(tmpDelta);
          if (transitionRef.current.active) {
            transitionRef.current.goalTarget.copy(tmpWorld2);
            transitionRef.current.goalPos.add(tmpDelta);
          }
        }
      }

      // ── Update Regime 3: Solar System, Solar Wind & Deep-Space Probes ──
      if (solVisible && builtSystem) {
        builtSystem.frameGroup.visible = p.layers.frame;
        builtSystem.habitableZoneGroup.visible = p.layers.habitableZone;
        builtSystem.eclipticGrid.visible = p.layers.eclipticGrid;
        if (builtSystem.asteroidBelt) {
          builtSystem.asteroidBelt.visible = p.layers.asteroidBelt;
          if (p.isPlaying) {
            builtSystem.asteroidBelt.rotation.y += dt * Math.min(0.06, Math.abs(p.daysPerSecond) * 0.0012);
          }
        }
        if (builtSystem.trojanGroup) {
          builtSystem.trojanGroup.visible = p.layers.asteroidBelt && p.systemId === 'sol';
          const jupBody = builtSystem.bodies.get('jupiter');
          if (jupBody) {
            const jAngle = Math.atan2(jupBody.rootGroup.position.z, jupBody.rootGroup.position.x);
            builtSystem.trojanGroup.rotation.y = -jAngle;
          }
        }
        if (solarWind.points.visible) {
          solarWind.update(dt, p.spaceWeather);
        }

        const focusedSolId = p.selection?.kind === 'sol' ? p.selection.id : null;
        const focusedBody = focusedSolId ? builtSystem.bodies.get(focusedSolId) : undefined;

        let nearestCandidate: { body: BuiltBody; tier: TextureQualityTier; dist: number } | null = null;

        for (const b of builtSystem.bodies.values()) {
          const st = computeOrbitalStateAtJD(b.data, jd, sys, p.scaleMode);
          b.rootGroup.position.set(st.position.x, st.position.y, st.position.z);
          if (b.data.kind !== 'star') b.visualGroup.scale.setScalar(p.planetSizeScale);
          if (p.isPlaying && b.data.rotationPeriodHours !== 0) {
            const rotDir = b.data.rotationPeriodHours > 0 ? 1 : -1;
            const rate = (2 * Math.PI) / Math.max(4, Math.abs(b.data.rotationPeriodHours) * 0.45);
            b.spinMesh.rotation.y += rotDir * rate * dt * (p.daysPerSecond < 0 ? -1 : 1);
            if (b.cloudMesh) b.cloudMesh.rotation.y += rotDir * rate * 1.18 * dt;
          }
          if (b.starMat) b.starMat.uniforms.uTime.value = elapsed;

          // Frustum culling & distance-adaptive LOD for visual subgroups (orbits stay visible!)
          const effR = (b.data.kind === 'star' ? b.data.sceneRadius : b.data.sceneRadius * p.planetSizeScale) * solScale;
          b.rootGroup.getWorldPosition(tmpWorld);
          const inFrustum = !p.frustumLodEnabled || frustumLod.isSphereVisible(tmpWorld, effR * 4.5 + 3.0);
          b.visualGroup.visible = inFrustum;
          if (inFrustum) visibleBodiesCount += 1;
          else culledBodiesCount += 1;

          if (inFrustum) {
            if (b.earthShaderMat) {
              b.earthShaderMat.uniforms.uStarPos.value.copy(builtSystem.group.position);
              b.earthShaderMat.uniforms.uNightFill.value = p.ambientFill;
              b.earthShaderMat.uniforms.uNightLightsEnabled.value = p.layers.nightLights ? 1.0 : 0.0;
              b.earthShaderMat.uniforms.uExposure.value = p.exposure;
            }
            if (b.atmosphereMat) {
              b.atmosphereMat.uniforms.uStarPos.value.copy(builtSystem.group.position);
            }
            if (b.ringShadowMat) {
              b.ringShadowMat.uniforms.uStarPos.value.copy(builtSystem.group.position);
              b.ringShadowMat.uniforms.uPlanetPos.value.copy(tmpWorld);
              b.ringShadowMat.uniforms.uPlanetRadius.value = b.data.sceneRadius * p.planetSizeScale * solScale;
              b.ringShadowMat.uniforms.uExposure.value = p.exposure;
            }
            if (b.axisHardware) b.axisHardware.visible = p.layers.axisRods;
            if (b.cometTail) {
              b.cometTail.group.visible = p.layers.cometTail;
              b.cometTail.ionMat.uniforms.uTime.value = elapsed;
              b.cometTail.dustMat.uniforms.uTime.value = elapsed;
              tmpAntiSun.copy(tmpWorld).sub(builtSystem.group.position);
              if (tmpAntiSun.length() > 0.001) {
                tmpAntiSun.add(tmpWorld);
                b.cometTail.group.lookAt(tmpAntiSun);
              }
              const act = Math.max(0.28, Math.min(1.65, 2.2 / Math.sqrt(Math.max(0.55, st.distanceAu))));
              b.cometTail.group.scale.set(0.75 + act * 0.25, 0.75 + act * 0.25, act);
            }
            if (b.moonsGroup) b.moonsGroup.visible = p.layers.moons;
            for (const m of b.moons) {
              const ph = ((m.spec.phaseDeg + (jd / m.spec.periodDays) * 360) * Math.PI) / 180;
              m.mesh.position.set(Math.cos(ph) * m.spec.orbitRadius, 0, Math.sin(ph) * m.spec.orbitRadius);
            }

            if (b.data.texture && b.data.kind !== 'star' && p.textureQuality !== '1k') {
              const dCam = camera.position.distanceTo(tmpWorld);
              const rec = frustumLod.recommendedTier(dCam, effR, p.textureQuality);
              if (rec !== '1k' && (!nearestCandidate || dCam < nearestCandidate.dist)) {
                nearestCandidate = { body: b, tier: rec, dist: dCam };
              }
            }
          }

          if (b.orbitLine && b.orbitMat) {
            b.orbitLine.visible = p.layers.orbits;
            b.orbitMat.opacity = b.data.id === focusedSolId ? 0.92 : b.data.habitable ? 0.52 : 0.28;
          }
          if (b.focusRing) b.focusRing.visible = b.data.id === focusedSolId;
          if (regime === 'solar-system') {
            const camDistSol = camera.position.distanceTo(controls.target);
            const isMajorOrFlagship =
              b.data.kind === 'star' ||
              b.data.kind === 'terrestrial' ||
              b.data.kind === 'gas-giant' ||
              b.data.kind === 'ice-giant' ||
              b.data.id === 'pluto' ||
              b.data.id === 'ceres' ||
              b.data.id === 'eris' ||
              b.data.id === 'halley';
            const showBodyLabel = b.data.id === focusedSolId || camDistSol < 75 || isMajorOrFlagship;
            if (showBodyLabel) {
              projectLabel(`sol:${b.data.id}`, tmpWorld, effR + 1.0, cw, ch, b.data.id === focusedSolId);
            } else {
              hideLabelEl(labelMap.get(`sol:${b.data.id}`));
            }
          }
        }

        // Lazy non-blocking 2K/4K texture upgrade for the single nearest close-up visible body
        // Always revert previously upgraded body to safe 1K before LRU eviction disposes the old set!
        if (nearestCandidate && !isSoftwareGl && !constrained) {
          const key = `${nearestCandidate.body.data.id}:${nearestCandidate.tier}`;
          if (key !== lastUpgradedKey && highResTimer === null) {
            const targetBody = nearestCandidate.body;
            const targetTier = nearestCandidate.tier;
            highResTimer = window.setTimeout(() => {
              highResTimer = null;
              if (disposed || isContextLost) return;
              if (lastUpgradedBody && lastUpgradedBody !== targetBody) {
                applyBodyTextureTier(lastUpgradedBody, '1k');
              }
              applyBodyTextureTier(targetBody, targetTier);
              lastUpgradedBody = targetBody;
              lastUpgradedKey = key;
              activeHighResBody = targetBody.data.name;
              activeTexTier = targetTier;
            }, 80);
          }
        } else if (p.textureQuality === '1k' && activeTexTier !== '1k') {
          if (lastUpgradedBody) {
            applyBodyTextureTier(lastUpgradedBody, '1k');
            lastUpgradedBody = null;
          }
          activeTexTier = '1k';
          activeHighResBody = null;
          lastUpgradedKey = '';
        }

        if (p.systemId === 'sol' && p.layers.probes) {
          for (const pr of p.probes) {
            const h = probesLayer.handles.get(pr.id);
            if (!h) continue;
            // Anchor analytical JWST strictly to Sun-Earth L2 anti-solar direction at current JD
            const px = pr.id === 'jwst' && pr.source === 'analytical-fallback' ? earthHelio.x * 1.010 : pr.xAu;
            const py = pr.id === 'jwst' && pr.source === 'analytical-fallback' ? earthHelio.y * 1.010 : pr.yAu;
            const pz = pr.id === 'jwst' && pr.source === 'analytical-fallback' ? earthHelio.z * 1.010 : pr.zAu;
            const rAu = Math.hypot(px, py, pz) || 1;
            const sceneR = mapProbeRadiusToScene(rAu, sys.bodies, p.scaleMode);
            const sf = sceneR / rAu;
            h.root.position.set(px * sf, py * sf, pz * sf);
            h.root.scale.setScalar(1 / Math.max(1, solScale * 0.72));
            if (regime === 'solar-system' || regime === 'inner-sol') {
              h.root.getWorldPosition(tmpWorld);
              projectLabel(
                `probe:${pr.id}`,
                tmpWorld,
                1.9 * solScale,
                cw,
                ch,
                p.selection?.kind === 'probe' && p.selection.id === pr.id,
              );
            }
          }
        }

        if (p.comparePair && p.comparePair[0] !== p.comparePair[1]) {
          const ba = builtSystem.bodies.get(p.comparePair[0]);
          const bb = builtSystem.bodies.get(p.comparePair[1]);
          if (ba && bb) {
            builtSystem.compareLine.visible = true;
            const pa = builtSystem.compareLine.geometry.getAttribute('position') as THREE.BufferAttribute;
            pa.setXYZ(0, ba.rootGroup.position.x, ba.rootGroup.position.y, ba.rootGroup.position.z);
            pa.setXYZ(1, bb.rootGroup.position.x, bb.rootGroup.position.y, bb.rootGroup.position.z);
            pa.needsUpdate = true;
            builtSystem.compareLine.computeLineDistances();
          } else {
            builtSystem.compareLine.visible = false;
          }
        } else {
          builtSystem.compareLine.visible = false;
        }

        if (p.flightMode === 'orbit' && focusedBody && prevSelKeyRef.current === `sol:${focusedBody.data.id}`) {
          focusedBody.rootGroup.getWorldPosition(tmpWorld2);
          tmpDelta.subVectors(tmpWorld2, tmpPrevPos);
          camera.position.add(tmpDelta);
          controls.target.add(tmpDelta);
          if (transitionRef.current.active) {
            transitionRef.current.goalTarget.copy(tmpWorld2);
            transitionRef.current.goalPos.add(tmpDelta);
          }
        }
      }

      // ── Update Regimes 1–2, 7–18 ──
      if (spacecraftGallery.group.visible) {
        spacecraftGallery.update(elapsed);
        if (regime === 'surface-probe') {
          const scScale = spacecraftGallery.group.scale.x;
          spacecraftGallery.handles.forEach((h, id) => {
            h.root.getWorldPosition(tmpWorld);
            projectLabel(`craft:${id}`, tmpWorld, 8.2 * scScale, cw, ch, p.selection?.kind === 'surface-craft' && p.selection.id === id);
          });
        }
      }
      if (karmanRegime.group.visible) {
        karmanRegime.update(elapsed);
        if (regime === 'karman-atmosphere') {
          const kScale = karmanRegime.group.scale.x;
          const kFactor = (20 / 24) * kScale;
          karmanRegime.layerHandles.forEach((h, key) => {
            h.hitMesh.getWorldPosition(tmpWorld);
            projectLabel(
              `earth-int-${key}`,
              tmpWorld,
              1.2 * kScale,
              cw,
              ch,
              p.selection?.kind === 'v2' && p.selection.id === h.v2Id,
            );
          });
          projectLabel('atm-tropo', tmpWorld.set(-22 * kFactor, -13 * kFactor, 14 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
          projectLabel('atm-strato', tmpWorld.set(-26 * kFactor, -3 * kFactor, 10 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
          projectLabel('atm-meso', tmpWorld.set(-25 * kFactor, 8 * kFactor, 8 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
          projectLabel('atm-karman', tmpWorld.set(27 * kFactor, 2 * kFactor, 12 * kFactor).add(karmanRegime.group.position), 0, cw, ch, true);
          projectLabel('atm-aurora', tmpWorld.set(-18 * kFactor, 22 * kFactor, 6 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
          projectLabel('atm-iono', tmpWorld.set(16 * kFactor, 25 * kFactor, 4 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
          projectLabel('atm-exo', tmpWorld.set(0, 34 * kFactor, -8 * kFactor).add(karmanRegime.group.position), 0, cw, ch, false);
        }
      }
      if (regime === 'inner-sol' && builtSystem) {
        const camDistInner = camera.position.distanceTo(controls.target);
        const focusedInnerId = p.selection?.kind === 'sol' ? p.selection.id : null;
        for (const b of builtSystem.bodies.values()) {
          b.rootGroup.getWorldPosition(tmpWorld);
          const effR = (b.data.kind === 'star' ? b.data.sceneRadius : b.data.sceneRadius * p.planetSizeScale) * solScale;
          const isMajorInner =
            b.data.kind === 'star' ||
            b.data.kind === 'terrestrial' ||
            b.data.kind === 'gas-giant' ||
            b.data.kind === 'ice-giant' ||
            b.data.id === 'pluto' ||
            b.data.id === 'ceres' ||
            b.data.id === 'eris' ||
            b.data.id === 'halley';
          if (b.data.id === focusedInnerId || camDistInner < 75 || isMajorInner) {
            projectLabel(`sol:${b.data.id}`, tmpWorld, effR + 1.0, cw, ch, b.data.id === focusedInnerId);
          } else {
            hideLabelEl(labelMap.get(`sol:${b.data.id}`));
          }
        }
      }

      if (regime === 'kuiper-heliopause') {
        projectLabel('kuiper-neptune', tmpWorld.set(34, 2, 0), 0, cw, ch, false);
        projectLabel('kuiper-pluto', tmpWorld.set(-46, 4, 24), 0, cw, ch, false);
        projectLabel('kuiper-ts', tmpWorld.set(0, 62, 0), 0, cw, ch, false);
        projectLabel('kuiper-hp', tmpWorld.set(0, -10, -76), 0, cw, ch, false);
        projectLabel('kuiper-tail', tmpWorld.set(0, 6, 118), 0, cw, ch, false);
        projectLabel('kuiper-lic', tmpWorld.set(-64, 24, 52), 0, cw, ch, false);
        for (const pr of p.probes) {
          const rAu = Math.hypot(pr.xAu, pr.yAu, pr.zAu) || 1;
          const sr = Math.min(92, Math.max(18, 22 + Math.log10(Math.max(1, rAu / 5)) * 42));
          tmpWorld.set((pr.xAu / rAu) * sr, (pr.yAu / rAu) * sr, (pr.zAu / rAu) * sr);
          projectLabel(`kprobe:${pr.id}`, tmpWorld, 2.2, cw, ch, p.selection?.id === pr.id);
        }
      } else if (regime === 'oort-cloud') {
        oortRegime.points.rotation.y += dt * (p.isPlaying ? 0.008 : 0);
        projectLabel('oort-sol', tmpWorld.set(0, 4.5, 0), 0, cw, ch, false);
        projectLabel('oort-10k', tmpWorld.set(34, 3, 0), 0, cw, ch, false);
        projectLabel('oort-100k', tmpWorld.set(0, 2, 92), 0, cw, ch, false);
      }

      if (otherSystemsRegime.group.visible) {
        otherSystemsRegime.update(elapsed);
        if (regime === 'other-star-systems') {
          otherSystemsRegime.handles.forEach((h, id) => {
            projectLabel(`asys:${id}`, h.root.position, 6.2, cw, ch, p.selection?.kind === 'alien-system' && p.selection.id === id);
          });
        }
      }

      if (regime === 'interstellar') {
        interstellarRegime.starHandles.forEach((h) => {
          projectLabel(
            `star:${h.data.id}`,
            h.root.position,
            2.6,
            cw,
            ch,
            p.selection?.kind === 'star' && p.selection.id === h.data.id,
          );
        });
      }

      if (nebulaeRegime.group.visible) {
        nebulaeRegime.update(elapsed);
        if (regime === 'stellar-nurseries') {
          nebulaeRegime.handles.forEach((h, id) => {
            projectLabel(`neb:${id}`, h.root.position, 9.2, cw, ch, p.selection?.kind === 'nebula' && p.selection.id === id);
          });
        }
      }

      if (compactRegime.group.visible) {
        for (const u of compactRegime.updaters) u(elapsed, camera);
        if (regime === 'compact-objects') {
          compactRegime.handles.forEach((h) => {
            projectLabel(
              `compact:${h.data.id}`,
              h.root.position,
              h.data.id === 'sgr-a' || h.data.id === 'phoenix-a' ? 12.5 : 8.5,
              cw,
              ch,
              p.selection?.kind === 'compact' && p.selection.id === h.data.id,
            );
          });
          compactRegime.gwHandles.forEach((gw, key) => {
            projectLabel(
              `gw:${key}`,
              gw.root.position,
              12.0,
              cw,
              ch,
              p.selection?.kind === 'v2' && p.selection.id === gw.v2Id,
            );
          });
        }
      }

      if (exoticRegime.group.visible) {
        exoticRegime.update(elapsed);
        if (regime === 'unexplained-anomalies') {
          exoticRegime.handles.forEach((h, id) => {
            projectLabel(`anom:${id}`, h.root.position, 8.2, cw, ch, p.selection?.kind === 'anomaly' && p.selection.id === id);
          });
        }
      }

      if (regime === 'galactic') {
        if (p.isPlaying) {
          milkyWayRegime.diskGroup.rotation.y += dt * 0.014;
        }
        const camDistMw = camera.position.distanceTo(controls.target);
        for (let i = 0; i < sortedMwHandles.length; i++) {
          const h = sortedMwHandles[i];
          const isPrimary = primaryMwIds.has(h.data.id);
          const el = labelMap.get(`mw:${h.data.id}`);
          if (!isPrimary && camDistMw > 118) {
            hideLabelEl(el);
            continue;
          }
          h.root.getWorldPosition(tmpWorld);
          projectLabel(
            `mw:${h.data.id}`,
            tmpWorld,
            h.data.kind === 'nebula' ? 3.8 : 2.6,
            cw,
            ch,
            h.data.starSystemId === p.systemId || p.selection?.id === h.data.compactId || p.selection?.id === h.data.starId,
          );
        }
      }

      if (richGalaxiesRegime.group.visible) {
        richGalaxiesRegime.update(elapsed);
        if (regime === 'local-group-galaxies' || regime === 'galaxy-clusters') {
          const selGalId = p.selection?.kind === 'galaxy' ? p.selection.id : '';
          if (selGalId) {
            const sh = richGalaxiesRegime.galaxyHandles.get(selGalId);
            if (sh) projectLabel(`gal:${sh.data.id}`, sh.root.position, 4.8, cw, ch, true);
          }
          for (let i = 0; i < sortedGalHandles.length; i++) {
            const h = sortedGalHandles[i];
            if (h.data.id === selGalId) continue;
            projectLabel(`gal:${h.data.id}`, h.root.position, 4.8, cw, ch, false);
          }
        }
      }

      if (regime === 'cosmic-web') {
        cosmicWebRegime.rotation.y += dt * (p.isPlaying ? 0.008 : 0);
        projectLabel('web-sloan', tmpWorld.set(0, 12, 0), 0, cw, ch, true);
        projectLabel('web-laniakea', tmpWorld.set(-18, 4, 14), 0, cw, ch, false);
        projectLabel('web-virgo', tmpWorld.set(14, -8, 22), 0, cw, ch, false);
        projectLabel('web-perseus', tmpWorld.set(-38, 10, -22), 0, cw, ch, false);
        projectLabel('web-shapley', tmpWorld.set(42, 8, -28), 0, cw, ch, false);
        projectLabel('web-void', tmpWorld.set(-48, -6, 32), 0, cw, ch, false);
      } else if (regime === 'observable-horizon') {
        cmbRegime.group.rotation.y += dt * 0.008;
        projectLabel('cmb-ring', tmpWorld.set(0, 12, 86), 0, cw, ch, true);
      }

      // ── Damped Focus Flight in Orbit Mode ──
      const curSelKey = p.selection ? `${p.selection.kind}:${p.selection.id}` : '';
      if (p.flightMode === 'orbit' && curSelKey && curSelKey !== prevSelKeyRef.current) {
        if (p.selection?.kind === 'sol' && p.selection.id === 'moon') {
          const curPos = cislunarRegime.moonGroup.getWorldPosition(new THREE.Vector3());
          const dist = Math.max(7.2, 8.8 * cislunarRegime.group.scale.x);
          transitionRef.current = {
            active: true,
            goalTarget: curPos.clone(),
            goalPos: curPos.clone().add(new THREE.Vector3(dist * 0.52, dist * 0.36, dist * 0.77)),
          };
        } else if (
          p.selection?.kind === 'sol' &&
          p.selection.id === 'earth' &&
          (activeExp <= 9.1 || !builtSystem?.group.visible)
        ) {
          const curPos = cislunarRegime.group.getWorldPosition(new THREE.Vector3());
          const dist =
            regime === 'cislunar'
              ? 20.0 * cislunarRegime.group.scale.x
              : regime === 'karman-atmosphere'
                ? 44.0 * karmanRegime.group.scale.x
                : 34.0 * earthRegime.group.scale.x;
          transitionRef.current = {
            active: true,
            goalTarget: curPos.clone(),
            goalPos: curPos.clone().add(new THREE.Vector3(dist * 0.52, dist * 0.36, dist * 0.77)),
          };
        } else if (p.selection?.kind === 'sol' && builtSystem) {
          const fb = builtSystem.bodies.get(p.selection.id);
          if (fb) {
            const curPos = fb.rootGroup.getWorldPosition(new THREE.Vector3());
            const gScale = builtSystem.group.scale.x;
            const effR =
              (fb.data.kind === 'star' ? fb.data.sceneRadius : fb.data.sceneRadius * p.planetSizeScale) * gScale;
            const dist = Math.max(2.9 * gScale, effR * (fb.data.rings ? 5.1 : 4.2));
            const sunDir =
              fb.data.kind === 'star'
                ? new THREE.Vector3(0.55, 0.36, 0.76).normalize()
                : builtSystem.group.position.clone().sub(curPos).normalize();
            const side = new THREE.Vector3(-sunDir.z, 0, sunDir.x).normalize();
            const elev = fb.data.rings ? 0.78 : 0.34;
            const offset = sunDir.multiplyScalar(fb.data.rings ? 0.56 : 0.64).add(side.multiplyScalar(0.74)).add(new THREE.Vector3(0, elev, 0)).normalize().multiplyScalar(dist);
            transitionRef.current = { active: true, goalTarget: curPos.clone(), goalPos: curPos.clone().add(offset) };
          }
        } else if (p.selection?.kind === 'sat' && p.selection.satNoradId) {
          const h = earthRegime.satHandles.get(p.selection.satNoradId);
          if (h) {
            const pos = h.mesh.getWorldPosition(new THREE.Vector3());
            const outDir = pos.clone().sub(earthRegime.group.position).normalize();
            transitionRef.current = {
              active: true,
              goalTarget: pos.clone(),
              goalPos: pos.clone().add(outDir.multiplyScalar(2.4)).add(new THREE.Vector3(1.35, 1.2, 1.35)),
            };
          }
        } else if (p.selection?.kind === 'lagrange') {
          const m = cislunarRegime.lagrangeHandles.get(p.selection.id);
          if (m) {
            const pos = m.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(16, 12, 22)) };
          }
        } else if (p.selection?.kind === 'probe') {
          const h = probesLayer.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(5.5, 3.2, 5.5)) };
          }
        } else if (p.selection?.kind === 'star') {
          const h = interstellarRegime.starHandles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(12, 8, 16)) };
          }
        } else if (p.selection?.kind === 'compact') {
          const h = compactRegime.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            const d = h.data.id === 'sgr-a' ? 32 : 24;
            transitionRef.current = {
              active: true,
              goalTarget: pos.clone(),
              goalPos: pos.clone().add(new THREE.Vector3(d * 0.15, d * 0.34, d)),
            };
          }
        } else if (p.selection?.kind === 'surface-craft') {
          const h = spacecraftGallery.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(10, 6.5, 16)) };
          }
        } else if (p.selection?.kind === 'alien-system') {
          const h = otherSystemsRegime.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(12, 10, 20)) };
          }
        } else if (p.selection?.kind === 'nebula') {
          const h = nebulaeRegime.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(11, 7, 19)) };
          }
        } else if (p.selection?.kind === 'anomaly') {
          const h = exoticRegime.handles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(10, 7, 18)) };
          }
        } else if (p.selection?.kind === 'galaxy') {
          const h = richGalaxiesRegime.galaxyHandles.get(p.selection.id);
          if (h) {
            const pos = h.root.getWorldPosition(new THREE.Vector3());
            transitionRef.current = { active: true, goalTarget: pos.clone(), goalPos: pos.clone().add(new THREE.Vector3(12, 9, 18)) };
          }
        } else if (p.selection?.kind === 'v2') {
          const v2Id = p.selection.id;
          let targetPos: THREE.Vector3 | null = null;
          let dist = 24.0;

          // 1. Earth Interior Cutaway Layer handles
          for (const h of karmanRegime.layerHandles.values()) {
            if (h.v2Id === v2Id) {
              targetPos = new THREE.Vector3();
              h.hitMesh.getWorldPosition(targetPos);
              dist = v2Id.includes('inner-core') ? 14.0 : 28.0;
              break;
            }
          }

          // 2. Geospace & Magnetosphere handles
          if (!targetPos) {
            for (const h of magnetosphere.handles.values()) {
              if (h.v2Id === v2Id) {
                targetPos = new THREE.Vector3();
                h.mesh.getWorldPosition(targetPos);
                dist = 36.0;
                break;
              }
            }
          }

          // 3. Gravitational Wave & Neutrino Event localization handles
          if (!targetPos) {
            for (const gw of compactRegime.gwHandles.values()) {
              if (gw.v2Id === v2Id) {
                targetPos = new THREE.Vector3();
                gw.root.getWorldPosition(targetPos);
                dist = 42.0;
                break;
              }
            }
          }

          // 4. Milky Way clusters / landmarks
          if (!targetPos) {
            const mwMap: Record<string, string> = {
              'urn:cosmos:mw:omega-centauri': 'mw-omega-cen',
              'urn:cosmos:mw:hercules-m13': 'mw-m13',
              'urn:cosmos:mw:pleiades-m45': 'mw-pleiades',
            };
            const lmId = mwMap[v2Id];
            if (lmId) {
              const lmHandle = milkyWayRegime.landmarkHandles.get(lmId);
              if (lmHandle) {
                targetPos = new THREE.Vector3();
                lmHandle.root.getWorldPosition(targetPos);
                dist = 18.0;
              }
            }
          }

          // 5. Cosmic Web named anchors
          if (!targetPos) {
            const webCoords: Record<string, [number, number, number]> = {
              'urn:cosmos:web:sloan-great-wall': [0, 12, 0],
              'urn:cosmos:web:laniakea': [-18, 4, 14],
              'urn:cosmos:web:virgo-supercluster': [14, -8, 22],
              'urn:cosmos:web:perseus-pisces': [-38, 10, -22],
              'urn:cosmos:web:bootes-void': [-48, -6, 32],
            };
            if (webCoords[v2Id]) {
              targetPos = new THREE.Vector3(...webCoords[v2Id]);
              dist = 32.0;
            }
          }

          if (targetPos) {
            const dir = camera.position.clone().sub(targetPos);
            if (dir.lengthSq() < 0.01) dir.set(0.35, 0.45, 0.82);
            dir.normalize();
            transitionRef.current = {
              active: true,
              goalTarget: targetPos.clone(),
              goalPos: targetPos.clone().addScaledVector(dir, dist),
            };
          }
        }
      }
      prevSelKeyRef.current = curSelKey;

      // ── Update Camera (Orbit Controls OR 6-DOF Free-Flight) ──
      if (p.flightMode === 'free') {
        const boost = (freeKeys.has('shift') ? 3.5 : 1.0) * Math.max(0.2, p.freeFlightSpeed);
        const speed = 38 * boost;
        camera.getWorldDirection(tmpForward).normalize();
        tmpRight.crossVectors(tmpForward, worldUp).normalize();
        tmpMove.set(0, 0, 0);
        if (freeKeys.has('w') || freeKeys.has('arrowup')) tmpMove.add(tmpForward);
        if (freeKeys.has('s') || freeKeys.has('arrowdown')) tmpMove.sub(tmpForward);
        if (freeKeys.has('d') || freeKeys.has('arrowright')) tmpMove.add(tmpRight);
        if (freeKeys.has('a') || freeKeys.has('arrowleft')) tmpMove.sub(tmpRight);
        if (freeKeys.has('e')) tmpMove.add(worldUp);
        if (freeKeys.has('q')) tmpMove.sub(worldUp);

        const moving = tmpMove.lengthSq() > 0;
        if (moving) {
          tmpMove.normalize().multiplyScalar(speed * dt);
          camera.position.add(tmpMove);
        }

        const speedLabel = formatFlightVelocity(p.scaleExponent, moving ? (freeKeys.has('shift') ? 1.0 : 0.28) : 0.01);
        if (speedLabel !== lastSpeedEmit) {
          lastSpeedEmit = speedLabel;
          p.onFlightTelemetry?.(speedLabel);
        }

        // True unconstrained free-flight: no forced teleport clamp so user can fly anywhere!
      } else {
        if (transitionRef.current.active) {
          const k = isSoftwareGl ? 0.55 : 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(transitionRef.current.goalPos, k);
          controls.target.lerp(transitionRef.current.goalTarget, k);
          if (
            camera.position.distanceTo(transitionRef.current.goalPos) < 0.08 &&
            controls.target.distanceTo(transitionRef.current.goalTarget) < 0.08
          ) {
            camera.position.copy(transitionRef.current.goalPos);
            controls.target.copy(transitionRef.current.goalTarget);
            transitionRef.current.active = false;
            transitionRef.current.preserveDuringWheel = false;
          }
        } else if (continuousZoomActive && (wheelDrivingRef.current || Math.abs(expDiff) > 0.002)) {
          // Smooth radial camera glide preserving the user's exact viewing direction across every layer
          const desiredDist = computeContinuousCameraDistanceForExp(activeExp);
          const distK = isSoftwareGl ? 0.45 : 1 - Math.exp(-6.2 * dt);
          tmpDelta.subVectors(camera.position, controls.target);
          const curDist = tmpDelta.length();
          if (curDist < 1e-4) tmpDelta.set(0.35, 0.3, 0.88);
          else tmpDelta.divideScalar(curDist);
          const nextDist = curDist + (desiredDist - curDist) * distK;
          // Inside inner-sol, never forcibly pull controls.target back to origin so user can inspect any planet freely
          if (activeExp < 9.15 || activeExp > 11.25) {
            controls.target.lerp(tmpWorld.set(0, 0, 0), distK * 0.45);
          }
          camera.position.copy(controls.target).addScaledVector(tmpDelta, nextDist);
        }
        controls.update();

        // Strict anti-cross-through clamp: camera can never enter target center or pierce planetary/stellar spheres
        tmpDelta.subVectors(camera.position, controls.target);
        const camDist = tmpDelta.length();
        if (camDist < controls.minDistance) {
          if (camDist < 1e-5) tmpDelta.set(0, 0.35, 0.9367);
          else tmpDelta.divideScalar(camDist);
          camera.position.copy(controls.target).addScaledVector(tmpDelta, controls.minDistance);
        }

        if ((regime === 'solar-system' || regime === 'inner-sol') && builtSystem) {
          const gScale = builtSystem.group.scale.x;
          for (const b of builtSystem.bodies.values()) {
            const effR = b.data.kind === 'star' ? b.data.sceneRadius : b.data.sceneRadius * p.planetSizeScale;
            const clearance = (b.data.kind === 'star'
              ? Math.max(6.4, effR * 1.42)
              : effR * (b.data.rings ? 1.85 : 1.38) + 0.25) * gScale;
            b.rootGroup.getWorldPosition(tmpWorld);
            const pushed = clampOutsideSphere(camera.position, tmpWorld, clearance);
            if (pushed.clamped) {
              camera.position.set(pushed.x, pushed.y, pushed.z);
            }
          }
        } else if (regime === 'earth-orbit') {
          const eScale = earthRegime.group.scale.x;
          const pushed = clampOutsideSphere(camera.position, earthRegime.group.position, (KM_TO_EARTH_SCENE * 6371 + 1.8) * eScale);
          if (pushed.clamped) camera.position.set(pushed.x, pushed.y, pushed.z);
        } else if (regime === 'cislunar') {
          const cScale = cislunarRegime.group.scale.x;
          const pushed = clampOutsideSphere(camera.position, cislunarRegime.group.position, 7.4 * cScale);
          if (pushed.clamped) camera.position.set(pushed.x, pushed.y, pushed.z);
        }
      }

      if (isContextLost) return;
      try {
        renderer.render(scene, camera);
      } catch (err) {
        console.warn('WebGL render recovered from error:', err);
      }

      fpsAccum += dt;
      fpsFrames += 1;
      if (fpsAccum >= 0.45) {
        lastFps = Math.round(fpsFrames / fpsAccum);
        fpsAccum = 0;
        fpsFrames = 0;
      }

      if (now - lastHudEmit > 150) {
        lastHudEmit = now;
        const focusSol = p.selection?.kind === 'sol' ? sys.bodies.find((b) => b.id === p.selection?.id) : undefined;
        const solSnap = focusSol ? buildTelemetrySnapshot(focusSol, jd, sys) : null;
        p.onTelemetryTick(jd, solSnap, activeSatState);
      }

      if (p.onPerfStats && now - lastPerfEmit > 480) {
        lastPerfEmit = now;
        p.onPerfStats({
          fps: lastFps,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          visibleBodies: visibleBodiesCount,
          culledBodies: culledBodiesCount,
          activeTextureTier: activeTexTier,
          activeHighResBody,
          pixelRatio: renderer.getPixelRatio(),
          cameraDistance: Number(camera.position.distanceTo(controls.target).toFixed(1)),
          regime,
        });
      }

      afterDraw(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (glTimer !== null) clearTimeout(glTimer);
      if (highResTimer !== null) clearTimeout(highResTimer);
      ro.disconnect();
      window.removeEventListener('keydown', onFreeKeyDown);
      window.removeEventListener('keyup', onFreeKeyUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('touchstart', onTouchStart);
      renderer.domElement.removeEventListener('touchmove', onTouchMove);
      renderer.domElement.removeEventListener('touchend', onTouchEnd);
      renderer.domElement.removeEventListener('touchcancel', onTouchEnd);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      builtSystem?.dispose();
      spacecraftGallery.dispose();
      karmanRegime.dispose();
      earthRegime.dispose();
      magnetosphere.dispose();
      instancedSwarm.dispose();
      cislunarRegime.dispose();
      solarWind.dispose();
      probesLayer.dispose();
      kuiperRegime.dispose();
      oortRegime.dispose();
      otherSystemsRegime.dispose();
      interstellarRegime.dispose();
      gaiaExoClouds.dispose();
      nebulaeRegime.dispose();
      compactRegime.dispose();
      exoticRegime.dispose();
      milkyWayRegime.dispose();
      richGalaxiesRegime.dispose();
      cmbRegime.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    loadSystemRef.current?.(props.systemId, props.scaleMode);
  }, [props.systemId]);

  useEffect(() => {
    if (prevScaleModeRef.current !== props.scaleMode) {
      prevScaleModeRef.current = props.scaleMode;
      rebuildScaleRef.current?.(props.scaleMode);
    }
  }, [props.scaleMode]);

  useEffect(() => {
    rebuildSatellitesRef.current?.(props.satellites);
  }, [props.satellites]);

  useEffect(() => {
    updateGaiaRef.current?.(props.gaiaStars);
  }, [props.gaiaStars]);

  useEffect(() => {
    updateExoRef.current?.(props.exoplanets);
  }, [props.exoplanets]);

  useEffect(() => {
    if (props.jumpJdSignal) jdRef.current = props.jumpJdSignal.jd;
  }, [props.jumpJdSignal]);

  useEffect(() => {
    if (props.resetSignal > 0) computePresetRef.current?.('overview');
  }, [props.resetSignal]);

  useEffect(() => {
    if (props.cameraPresetSignal) computePresetRef.current?.(props.cameraPresetSignal.preset);
  }, [props.cameraPresetSignal]);

  useEffect(() => {
    if (props.zoomCloseSignal && props.zoomCloseSignal > 0) zoomCloseRef.current?.();
  }, [props.zoomCloseSignal]);

  useEffect(() => {
    const next = props.stepOnceSignal ?? 0;
    if (next !== prevStepSignalRef.current) {
      prevStepSignalRef.current = next;
      pendingStepRef.current = true;
    }
  }, [props.stepOnceSignal]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#05070e]">
      <div ref={mountRef} className="h-full w-full" />
      <div
        ref={labelContainerRef}
        className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
        aria-hidden={!props.layers.labels}
      />
      {(webglError || contextLost) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070e]/92 p-6 text-slate-100"
          data-testid="webgl-recovery-overlay"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-700/60 bg-[rgba(10,14,24,0.96)] p-5 text-center shadow-2xl">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-300">
              {contextLost ? 'WebGL Context Paused' : '3D Graphics Unavailable'}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-slate-300">
              {contextLost
                ? 'Your browser temporarily released GPU memory. Tap below to restore the live 3D universe.'
                : webglError || 'Could not start the WebGL renderer on this device.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg border border-sky-400/50 bg-sky-500/20 px-4 py-2 text-[12px] font-medium text-sky-100 hover:bg-sky-500/30 cursor-pointer"
            >
              Restore 3D View
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
