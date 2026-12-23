import type { CelestialBodyData, OrbitScaleMode } from '../data/starSystems';
import type { CosmicScaleRegime } from '../types/universe';
import type { UniverseSelection } from '../components/UniverseViewport';
import { COSMIC_REGIMES, COSMIC_SCALE_MAX, COSMIC_SCALE_MIN } from './astrophysics';
import { J2000_JD } from './orbitalMechanics';

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

export interface RegimeScrollBounds {
  minDist: number;
  maxDist: number;
  overviewDist: number;
}

export function getRegimeScrollBounds(regime: CosmicScaleRegime): RegimeScrollBounds {
  switch (regime) {
    case 'surface-probe':
      return { minDist: 5.5, maxDist: 92, overviewDist: 54 };
    case 'karman-atmosphere':
      return { minDist: 28, maxDist: 108, overviewDist: 68 };
    case 'earth-orbit':
      return { minDist: 14.2, maxDist: 92, overviewDist: 72 };
    case 'cislunar':
      return { minDist: 7.5, maxDist: 148, overviewDist: 114 };
    case 'inner-sol':
      return { minDist: 7.4, maxDist: 145, overviewDist: 118 };
    case 'solar-system':
      return { minDist: 7.4, maxDist: 235, overviewDist: 184 };
    case 'kuiper-heliopause':
      return { minDist: 14, maxDist: 215, overviewDist: 196 };
    case 'oort-cloud':
      return { minDist: 16, maxDist: 225, overviewDist: 172 };
    case 'other-star-systems':
      return { minDist: 7.0, maxDist: 185, overviewDist: 126 };
    case 'interstellar':
      return { minDist: 10, maxDist: 225, overviewDist: 148 };
    case 'stellar-nurseries':
      return { minDist: 7.0, maxDist: 185, overviewDist: 132 };
    case 'compact-objects':
      return { minDist: 8.5, maxDist: 175, overviewDist: 126 };
    case 'unexplained-anomalies':
      return { minDist: 7.0, maxDist: 185, overviewDist: 128 };
    case 'galactic':
      return { minDist: 12, maxDist: 235, overviewDist: 152 };
    case 'local-group-galaxies':
      return { minDist: 7.5, maxDist: 235, overviewDist: 160 };
    case 'galaxy-clusters':
      return { minDist: 12, maxDist: 255, overviewDist: 202 };
    case 'cosmic-web':
      return { minDist: 16, maxDist: 265, overviewDist: 210 };
    case 'observable-horizon':
      return { minDist: 22, maxDist: 280, overviewDist: 220 };
  }
}

export interface SelectionDistanceParams {
  solBody?: {
    kind: CelestialBodyData['kind'];
    sceneRadius: number;
    hasRings: boolean;
  };
  planetSizeScale?: number;
}

/**
 * Guarantees minimum orbit camera distance always stays safely outside the object's
 * physical crust, ring plane, corona, or black-hole event horizon.
 */
export function resolveSelectionMinDistance(
  selection: UniverseSelection | null,
  params: SelectionDistanceParams = {},
): number {
  if (!selection) return 6.0;

  switch (selection.kind) {
    case 'sol': {
      const b = params.solBody;
      if (!b) return 2.8;
      const pScale = params.planetSizeScale ?? 1.0;
      const effR = b.kind === 'star' ? b.sceneRadius : b.sceneRadius * pScale;
      if (b.kind === 'star') return Math.max(6.8, effR * 1.52);
      return Math.max(1.25, effR * (b.hasRings ? 2.15 : 1.55));
    }
    case 'compact':
      return selection.id === 'sgr-a' || selection.id === 'phoenix-a' ? 9.5 : 6.4;
    case 'surface-craft':
      return 6.2;
    case 'alien-system':
      return 5.4;
    case 'nebula':
      return 6.0;
    case 'anomaly':
      return 5.2;
    case 'galaxy':
      return 5.0;
    case 'sat':
      return 1.4;
    case 'probe':
      return 2.8;
    case 'star':
      return 3.4;
    case 'lagrange':
      return 4.2;
    case 'exoplanet':
      return 3.4;
    case 'cmb':
      return 24.0;
    case 'v2':
      return 6.0;
  }
}

export interface WheelScaleInput {
  deltaY: number;
  currentExp: number;
  dist: number;
  minDist: number;
  maxDist: number;
  hasSelection: boolean;
  scaleLock: boolean;
  explicitWarp: boolean;
}

/**
 * Pure scale-exponent transition step for mouse wheel / trackpad scroll.
 * - While inspecting an object (`hasSelection && !explicitWarp`), zooming IN never warps
 *   down into another layer, and zooming OUT respects focus stability.
 * - When unlocked & unselected (`!hasSelection && !scaleLock`), scrolling smoothly traverses
 *   all 18 cosmic regimes from 10^0 m up to 10^26.6 m.
 */
export function computeWheelScaleStep(input: WheelScaleInput): number | null {
  const { deltaY, currentExp, dist, minDist, maxDist, hasSelection, scaleLock, explicitWarp } = input;
  if (Math.abs(deltaY) < 0.01) return null;

  if (explicitWarp) {
    const step = 0.34;
    const next =
      deltaY > 0
        ? Math.min(COSMIC_SCALE_MAX, currentExp + step)
        : Math.max(COSMIC_SCALE_MIN, currentExp - step);
    const rounded = Number(next.toFixed(2));
    return rounded !== currentExp ? rounded : null;
  }

  // Never warp layers while actively inspecting a selected object
  if (hasSelection || scaleLock) {
    return null;
  }

  if (deltaY > 0 && dist >= maxDist * 0.72 && currentExp < COSMIC_SCALE_MAX) {
    const next = Math.min(COSMIC_SCALE_MAX, currentExp + 0.22);
    const rounded = Number(next.toFixed(2));
    return rounded !== currentExp ? rounded : null;
  }

  if (deltaY < 0 && dist <= minDist * 1.24 && currentExp > COSMIC_SCALE_MIN) {
    const next = Math.max(COSMIC_SCALE_MIN, currentExp - 0.22);
    const rounded = Number(next.toFixed(2));
    return rounded !== currentExp ? rounded : null;
  }

  return null;
}

export interface ContinuousWheelTargetInput {
  deltaY: number;
  currentTargetExp: number;
  scaleLock: boolean;
  hasSelection: boolean;
  dist: number;
  minDist: number;
  explicitWarp: boolean;
}

/**
 * Smooth continuous logarithmic zoom driver across ALL 18 cosmic regimes.
 * Steps target scale exponent proportionally to wheel delta without hitting hard layer walls.
 */
export function computeContinuousWheelTargetExp(input: ContinuousWheelTargetInput): number | null {
  const { deltaY, currentTargetExp, scaleLock, hasSelection, dist, minDist, explicitWarp } = input;
  if (Math.abs(deltaY) < 0.01) return null;

  if (scaleLock && !explicitWarp) {
    return null;
  }

  // Protect focused object when zooming IN so camera never warps through a solid body
  if (hasSelection && !explicitWarp && deltaY < 0 && dist <= minDist * 1.15) {
    return null;
  }

  const sensitivity = explicitWarp ? 0.0048 : 0.0034;
  const maxStep = explicitWarp ? 0.95 : 0.65;
  const step = Math.sign(deltaY) * Math.min(maxStep, Math.abs(deltaY) * sensitivity);
  const next = Math.max(COSMIC_SCALE_MIN, Math.min(COSMIC_SCALE_MAX, currentTargetExp + step));
  if (Math.abs(next - currentTargetExp) < 1e-4) return null;
  return next;
}

/**
 * Returns a smooth, wall-free camera orbit radius interpolated across all 18 cosmic regime
 * anchor points so continuous wheel/pinch zoom moves fluidly toward and away from the scene
 * without ever snapping or hitting a regime distance wall.
 */
export function computeContinuousCameraDistanceForExp(exp: number): number {
  const clamped = Math.max(COSMIC_SCALE_MIN, Math.min(COSMIC_SCALE_MAX, exp));
  if (clamped <= COSMIC_REGIMES[0].anchorExp) {
    return getRegimeScrollBounds(COSMIC_REGIMES[0].id).overviewDist;
  }
  const last = COSMIC_REGIMES[COSMIC_REGIMES.length - 1];
  if (clamped >= last.anchorExp) {
    return getRegimeScrollBounds(last.id).overviewDist;
  }
  for (let i = 0; i < COSMIC_REGIMES.length - 1; i++) {
    const a = COSMIC_REGIMES[i];
    const b = COSMIC_REGIMES[i + 1];
    if (clamped >= a.anchorExp && clamped <= b.anchorExp) {
      const span = Math.max(1e-4, b.anchorExp - a.anchorExp);
      const t = (clamped - a.anchorExp) / span;
      const smooth = t * t * (3 - 2 * t);
      const dA = getRegimeScrollBounds(a.id).overviewDist;
      const dB = getRegimeScrollBounds(b.id).overviewDist;
      return dA + (dB - dA) * smooth;
    }
  }
  return getRegimeScrollBounds('solar-system').overviewDist;
}

/**
 * Smoothly adjusts radial camera distance when crossing from one regime into an adjacent one
 * via continuous wheel scroll so each incoming scale fills the viewport cleanly without snapping.
 */
export function rescaleCameraDistanceForRegimeChange(
  prevRegime: CosmicScaleRegime,
  nextRegime: CosmicScaleRegime,
  currentDist: number,
): number {
  const prevIdx = COSMIC_REGIMES.findIndex((r) => r.id === prevRegime);
  const nextIdx = COSMIC_REGIMES.findIndex((r) => r.id === nextRegime);
  const nextBounds = getRegimeScrollBounds(nextRegime);

  if (prevIdx < 0 || nextIdx < 0) {
    return nextBounds.overviewDist;
  }

  // Zoomed OUT into a larger scale regime -> enter near its comfortable inner-mid framing
  if (nextIdx > prevIdx) {
    return Math.min(nextBounds.maxDist * 0.86, Math.max(nextBounds.minDist * 1.65, nextBounds.overviewDist * 0.76));
  }

  // Zoomed IN into a smaller scale regime -> enter near its outer boundary so camera never spawns inside bodies
  return Math.min(nextBounds.maxDist * 0.88, Math.max(nextBounds.minDist * 1.85, nextBounds.maxDist * 0.78));
}

export interface SphereObstacle {
  x: number;
  y: number;
  z: number;
  clearanceRadius: number;
}

/**
 * Pushes a camera position radially outside a spherical clearance boundary if inside it.
 * Deterministic and handles degenerate camera-at-center safely.
 */
export function clampOutsideSphere(
  cam: { x: number; y: number; z: number },
  center: { x: number; y: number; z: number },
  clearanceRadius: number,
): { x: number; y: number; z: number; clamped: boolean } {
  const dx = cam.x - center.x;
  const dy = cam.y - center.y;
  const dz = cam.z - center.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= clearanceRadius * clearanceRadius) {
    return { x: cam.x, y: cam.y, z: cam.z, clamped: false };
  }
  const dist = Math.sqrt(distSq);
  if (dist < 1e-6) {
    return {
      x: center.x,
      y: center.y + clearanceRadius * 0.35,
      z: center.z + clearanceRadius * 0.9367,
      clamped: true,
    };
  }
  const scale = clearanceRadius / dist;
  return {
    x: center.x + dx * scale,
    y: center.y + dy * scale,
    z: center.z + dz * scale,
    clamped: true,
  };
}

/**
 * Maps any spacecraft/probe heliocentric distance (AU) continuously into Solar System scene
 * coordinates so JWST (1.006 AU) sits cleanly outside Earth (1.000 AU) and distant probes
 * like New Horizons (63 AU) and Voyager 1 (170+ AU) follow a smooth monotonic radial progression.
 */
export function mapProbeRadiusToScene(
  rAu: number,
  bodies: ReadonlyArray<Pick<CelestialBodyData, 'kind' | 'semiMajorAxisAu' | 'orreryOrbitRadius'>>,
  mode: OrbitScaleMode,
): number {
  const r = Math.max(0.05, rAu);
  if (mode === 'log') {
    return 8.5 + Math.log10(1 + r * 12) * 28.5;
  }
  if (mode === 'true') {
    return r * 12;
  }

  // Piecewise linear across planetary anchors in 'orrery' mode, then smooth log past Pluto (~39.5 AU)
  const anchors: Array<{ au: number; sceneR: number }> = [{ au: 0, sceneR: 4.8 }];
  for (const b of bodies) {
    if (b.kind !== 'star' && b.kind !== 'comet' && b.semiMajorAxisAu > 0 && b.orreryOrbitRadius > 0) {
      anchors.push({ au: b.semiMajorAxisAu, sceneR: b.orreryOrbitRadius });
    }
  }
  anchors.sort((a, b) => a.au - b.au);

  if (anchors.length === 1) return Math.min(96, 6 + r * 14);

  for (let i = 0; i < anchors.length - 1; i++) {
    const a0 = anchors[i];
    const a1 = anchors[i + 1];
    if (r <= a1.au) {
      const span = Math.max(1e-6, a1.au - a0.au);
      const t = Math.max(0, Math.min(1, (r - a0.au) / span));
      return a0.sceneR + t * (a1.sceneR - a0.sceneR);
    }
  }

  const last = anchors[anchors.length - 1];
  return Math.min(96, last.sceneR + Math.log10(1 + (r - last.au) / Math.max(1, last.au)) * 18.5);
}

/**
 * Mean geocentric ecliptic longitude of the Moon (radians) at Julian Date JD
 * using IAU J2000 reference epoch (L0 = 218.316 deg, rate = 13.1763965 deg/day).
 */
export function computeMoonPhaseRad(jd: number): number {
  const days = jd - J2000_JD;
  const deg = (218.3164477 + 13.17639648 * days) % 360;
  const norm = deg < 0 ? deg + 360 : deg;
  return norm * DEG_TO_RAD;
}

/**
 * Greenwich Mean Sidereal Time (GMST) in radians for real-time Earth axial rotation at Julian Date JD.
 */
export function computeGmstRad(jd: number): number {
  const d = jd - J2000_JD;
  const deg = (280.46061837 + 360.98564736629 * d) % 360;
  const norm = deg < 0 ? deg + 360 : deg;
  return norm * DEG_TO_RAD;
}

/**
 * Normalizes a heliocentric vector into a unit Sun->Earth or Earth->Sun direction vector.
 */
export function normalizeDirection3(v: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-9) return { x: 1, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Returns 1.0 when the coordinate frame is Earth-centered (Probes -> Sky -> LEO -> Cislunar
 * up to exp = 9.10), and smoothly glides to 0.0 (Sun-centered heliocentric) over exp = 9.10 -> 10.25.
 * Guarantees Earth remains Earth at (0,0,0) while the Sun enters from its true sky direction
 * instead of morphing Earth into the Sun at (0,0,0).
 */
export function computeSolGeocentricBlend(exp: number): number {
  if (exp <= 9.1) return 1.0;
  if (exp >= 10.25) return 0.0;
  return 1.0 - smoothstep01(9.1, 10.25, exp);
}

export interface SolRebaseResult {
  geocentricBlend: number;
  offset: { x: number; y: number; z: number };
  earthWorldPos: { x: number; y: number; z: number };
  sunWorldPos: { x: number; y: number; z: number };
}

export function computeSolSystemRebaseOffset(
  exp: number,
  earthLocalPos: { x: number; y: number; z: number },
  solScale: number,
): SolRebaseResult {
  const geocentricBlend = computeSolGeocentricBlend(exp);
  const ox = -earthLocalPos.x * solScale * geocentricBlend;
  const oy = -earthLocalPos.y * solScale * geocentricBlend;
  const oz = -earthLocalPos.z * solScale * geocentricBlend;
  return {
    geocentricBlend,
    offset: { x: ox, y: oy, z: oz },
    earthWorldPos: {
      x: earthLocalPos.x * solScale + ox,
      y: earthLocalPos.y * solScale + oy,
      z: earthLocalPos.z * solScale + oz,
    },
    sunWorldPos: { x: ox, y: oy, z: oz },
  };
}

/**
 * Smooth vertical lift/rise separating the Spacecraft Gallery (ISS at origin)
 * from Earth's glowing interior cutaway core across the 3.75 -> 4.45 boundary.
 */
export function computeLowerLayerVerticalTransitions(exp: number): {
  spacecraftLiftY: number;
  karmanRiseY: number;
} {
  const liftT = smoothstep01(3.88, 4.38, exp);
  const riseT = smoothstep01(4.02, 4.44, exp);
  return {
    spacecraftLiftY: liftT * 42,
    karmanRiseY: riseT >= 1 ? 0 : (1 - riseT) * -36,
  };
}

export interface InnerSolWheelRoutingInput {
  activeExp: number;
  deltaY: number;
  orbitDist: number;
  camToEarthDist: number;
  targetToEarthDist: number;
  selectedId: string | null;
  selectedKind: string | null;
  scaleLock: boolean;
  explicitWarp: boolean;
  aimedAtEarth?: boolean;
}

export type InnerSolWheelAction =
  | 'free-orbit-zoom'
  | 'enter-earth-layers'
  | 'continuous-scale';

/**
 * Routes wheel zoom inside the Inner Solar System (exp 9.12..11.25) so zooming IN
 * toward the Sun, Venus, Mars, Mercury, or open space moves freely via OrbitControls
 * without dragging Earth to the origin, while moving/zooming close to Earth itself
 * seamlessly activates the Moon -> LEO -> Sky -> Probes layers.
 */
export function resolveInnerSolWheelAction(input: InnerSolWheelRoutingInput): InnerSolWheelAction {
  const {
    activeExp,
    deltaY,
    orbitDist,
    camToEarthDist,
    targetToEarthDist,
    selectedId,
    selectedKind,
    scaleLock,
    explicitWarp,
    aimedAtEarth,
  } = input;

  if (explicitWarp || scaleLock) return 'continuous-scale';
  if (activeExp < 9.12 || activeExp > 11.25) return 'continuous-scale';

  if (deltaY < 0) {
    // If user has actively selected Earth, any inward zoom moves toward Earth layers
    if (selectedKind === 'sol' && selectedId === 'earth') {
      return 'enter-earth-layers';
    }
    // If another body is selected (Mars, Sun, Venus), keep free orbit zoom around it
    if (selectedKind !== null) {
      return 'free-orbit-zoom';
    }
    // Camera is aiming/looking toward Earth, or target/camera is already in Earth's orbital neighborhood
    const nearEarth = Boolean(aimedAtEarth) || camToEarthDist <= 48 || targetToEarthDist <= 38;
    return nearEarth ? 'enter-earth-layers' : 'free-orbit-zoom';
  }

  // Zooming OUT: first let OrbitControls pull back smoothly if close inside inner-sol,
  // then seamlessly hand off to continuous outer-universe scale zoom once at overview distance.
  if (!selectedKind && orbitDist < 72) {
    return 'free-orbit-zoom';
  }
  if (selectedKind && orbitDist < 35) {
    return 'free-orbit-zoom';
  }
  return 'continuous-scale';
}

export function shouldAutoEngageEarthFromCameraProximity(params: {
  activeExp: number;
  camToEarthDist: number;
  targetToEarthDist: number;
  selectedKind: string | null;
  selectedId: string | null;
  scaleLock: boolean;
  flightMode: 'orbit' | 'free';
}): boolean {
  const { activeExp, camToEarthDist, targetToEarthDist, selectedKind, selectedId, scaleLock, flightMode } = params;
  if (scaleLock) return false;
  if (activeExp < 9.12 || activeExp > 11.25) return false;
  if (selectedKind && !(selectedKind === 'sol' && selectedId === 'earth')) return false;
  if (selectedKind === 'sol' && selectedId === 'earth') {
    return camToEarthDist <= 6.0;
  }
  if (flightMode === 'free') {
    return camToEarthDist <= 12.0;
  }
  return camToEarthDist <= 12.0 && targetToEarthDist <= 14.5;
}

export { TWO_PI };
