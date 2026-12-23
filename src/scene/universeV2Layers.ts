import * as THREE from 'three';
import type {
  CompactObjectRecord,
  ConfirmedExoplanetRecord,
  GaiaStarRecord,
  SpaceWeatherState,
} from '../types/universe';
import {
  bpRpToHex,
  raDecDistToCartesian,
  tempToBlackbodyHex,
} from '../simulation/astrophysics';
import { LAGRANGE_POINTS } from '../data/universeCatalog';
import { createEarthDayNightMaterial, getPlanetTextureSet } from './proceduralAssets';
import { EARTH_SCENE_RADIUS } from './universeSceneBuilders';
import { createDetailedSwarmSatelliteGeometry } from './spacecraftBuilder';

// ─── Shared Soft Particle Texture ───────────────────────────────────────────

let cachedDotTex: THREE.CanvasTexture | null = null;
function getSoftDotTexture(): THREE.CanvasTexture {
  if (cachedDotTex) return cachedDotTex;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.18)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cachedDotTex = t;
  return t;
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.Points ||
      obj instanceof THREE.InstancedMesh
    ) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

// ─── 1. Earth Magnetosphere & Live Kp-Driven Aurora Ovals ───────────────────

export interface BuiltMagnetosphere {
  group: THREE.Group;
  auroraNorthMat: THREE.MeshBasicMaterial;
  auroraSouthMat: THREE.MeshBasicMaterial;
  fieldLines: THREE.Line[];
  vanAllenInnerPoints: THREE.Points;
  vanAllenOuterPoints: THREE.Points;
  bowShockMesh: THREE.Mesh;
  magnetopauseMesh: THREE.Mesh;
  plasmasphereMesh: THREE.Mesh;
  handles: Map<string, { mesh: THREE.Mesh; v2Id: string; name: string }>;
  updateFromWeather: (weather: SpaceWeatherState, elapsed: number) => void;
  dispose: () => void;
}

export function buildEarthMagnetosphereOverlay(): BuiltMagnetosphere {
  const group = new THREE.Group();
  group.name = 'earth_magnetosphere';

  const handles = new Map<string, { mesh: THREE.Mesh; v2Id: string; name: string }>();

  // 1. Geomagnetic Dipole Field Lines
  const fieldLines: THREE.Line[] = [];
  const lShells = [1.8, 2.55, 3.8];
  const azimuthCount = 12;

  for (const L of lShells) {
    for (let k = 0; k < azimuthCount; k++) {
      const phi = (k / azimuthCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const lat = (-72 + (i / 40) * 144) * (Math.PI / 180);
        const r = EARTH_SCENE_RADIUS * L * Math.cos(lat) * Math.cos(lat);
        const x = r * Math.cos(lat) * Math.cos(phi);
        const y = r * Math.sin(lat);
        const z = r * Math.cos(lat) * Math.sin(phi);
        pts.push(new THREE.Vector3(x, y, z));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({
          color: L < 2.2 ? '#38bdf8' : L < 3.0 ? '#818cf8' : '#6366f1',
          transparent: true,
          opacity: L < 2.2 ? 0.18 : 0.12,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(line);
      fieldLines.push(line);
    }
  }

  // 2. Polar Auroral Ovals (~68° geomagnetic latitude)
  const auroraGeo = new THREE.TorusGeometry(EARTH_SCENE_RADIUS * 0.34, 0.13, 12, 64);
  const auroraNorthMat = new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const auroraSouthMat = auroraNorthMat.clone();

  const north = new THREE.Mesh(auroraGeo, auroraNorthMat);
  north.rotation.x = Math.PI / 2;
  north.position.y = EARTH_SCENE_RADIUS * 0.945;

  const south = new THREE.Mesh(auroraGeo.clone(), auroraSouthMat);
  south.rotation.x = Math.PI / 2;
  south.position.y = -EARTH_SCENE_RADIUS * 0.945;

  group.add(north, south);

  // 3. Plasmasphere: Cold Ionospheric Plasma Torus (L ~ 2.2 - 3.2 R_E)
  const plasmaGeo = new THREE.TorusGeometry(EARTH_SCENE_RADIUS * 2.4, EARTH_SCENE_RADIUS * 0.55, 16, 48);
  const plasmaMat = new THREE.MeshBasicMaterial({
    color: '#06b6d4',
    transparent: true,
    opacity: 0.042,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plasmasphereMesh = new THREE.Mesh(plasmaGeo, plasmaMat);
  plasmasphereMesh.rotation.x = Math.PI / 2;
  group.add(plasmasphereMesh);

  // 4. Van Allen Radiation Belts (Inner Protons + Outer Relativistic Electrons)
  // PDF §2.4: "Radiation belts are populations of charged particles trapped by the geomagnetic field, not solid rings."
  const buildBeltParticles = (count: number, minL: number, maxL: number, tintHex: string, ptSize: number) => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const L = minL + Math.random() * (maxL - minL);
      const lat = (Math.random() - 0.5) * 1.6; // ~-45° to +45°
      const phi = Math.random() * Math.PI * 2;
      const r = EARTH_SCENE_RADIUS * L * Math.cos(lat) * Math.cos(lat);
      positions[i * 3 + 0] = r * Math.cos(lat) * Math.cos(phi);
      positions[i * 3 + 1] = r * Math.sin(lat);
      positions[i * 3 + 2] = r * Math.cos(lat) * Math.sin(phi);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(tintHex),
      size: ptSize,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: getSoftDotTexture(),
    });
    return new THREE.Points(geo, mat);
  };

  const vanAllenInnerPoints = buildBeltParticles(380, 1.45, 2.35, '#fbbf24', 1.8);
  const vanAllenOuterPoints = buildBeltParticles(620, 3.2, 5.2, '#818cf8', 1.6);
  group.add(vanAllenInnerPoints);
  group.add(vanAllenOuterPoints);

  // 5. Dayside Magnetopause Surface (Standoff ~10 R_E sunward along +X) — sleek translucent shell + 4 contour arcs
  const mpCurvePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = (1.0 - t * 2.8) * EARTH_SCENE_RADIUS * 10.0;
    const r = Math.sqrt(Math.max(0, 1.0 - x / (EARTH_SCENE_RADIUS * 10.0))) * EARTH_SCENE_RADIUS * 14.5;
    mpCurvePts.push(new THREE.Vector2(r, x));
  }
  const mpGeo = new THREE.LatheGeometry(mpCurvePts, 40);
  mpGeo.rotateZ(Math.PI / 2);
  const mpMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.045,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const magnetopauseMesh = new THREE.Mesh(mpGeo, mpMat);
  const mpArcMat = new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.28, depthWrite: false });
  for (let a = 0; a < 4; a++) {
    const angle = (a / 4) * Math.PI * 2;
    const pts = mpCurvePts.map((p) => new THREE.Vector3(p.y, Math.sin(angle) * p.x, Math.cos(angle) * p.x));
    magnetopauseMesh.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mpArcMat));
  }
  group.add(magnetopauseMesh);

  // 6. Terrestrial Bow Shock (Standoff ~14 R_E sunward along +X) — clean translucent envelope + 4 contour arcs
  const bsCurvePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = (1.0 - t * 2.5) * EARTH_SCENE_RADIUS * 13.8;
    const r = Math.sqrt(Math.max(0, 1.0 - x / (EARTH_SCENE_RADIUS * 13.8))) * EARTH_SCENE_RADIUS * 18.2;
    bsCurvePts.push(new THREE.Vector2(r, x));
  }
  const bsGeo = new THREE.LatheGeometry(bsCurvePts, 40);
  bsGeo.rotateZ(Math.PI / 2);
  const bsMat = new THREE.MeshBasicMaterial({
    color: '#fbbf24',
    transparent: true,
    opacity: 0.038,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bowShockMesh = new THREE.Mesh(bsGeo, bsMat);
  const bsArcMat = new THREE.LineBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.24, depthWrite: false });
  for (let a = 0; a < 4; a++) {
    const angle = (a / 4) * Math.PI * 2;
    const pts = bsCurvePts.map((p) => new THREE.Vector3(p.y, Math.sin(angle) * p.x, Math.cos(angle) * p.x));
    bowShockMesh.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), bsArcMat));
  }
  group.add(bowShockMesh);

  // 7. Nightside Magnetotail Lines & Current Sheet (-X direction)
  const tailPts: THREE.Vector3[] = [];
  for (let k = 0; k < 14; k++) {
    const rad = 8 + (k % 4) * 6;
    const phi = (k / 14) * Math.PI * 2;
    const y0 = Math.sin(phi) * rad;
    const z0 = Math.cos(phi) * rad;
    tailPts.push(new THREE.Vector3(-18, y0 * 0.8, z0 * 0.8));
    tailPts.push(new THREE.Vector3(-160, y0 * 1.6, z0 * 1.6));
  }
  const tailGeo = new THREE.BufferGeometry().setFromPoints(tailPts);
  const tailMat = new THREE.LineBasicMaterial({
    color: '#6366f1',
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const magnetotailLines = new THREE.LineSegments(tailGeo, tailMat);
  group.add(magnetotailLines);

  // 8. Hitboxes for interactive picking of magnetospheric layers
  const makeHit = (v2Id: string, name: string, pos: THREE.Vector3, r: number) => {
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(r, 10, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.copy(pos);
    hit.userData = { v2Id, name };
    group.add(hit);
    handles.set(v2Id, { mesh: hit, v2Id, name });
  };

  makeHit('urn:cosmos:earth:geospace:van-allen-belts', 'Van Allen Radiation Belts', new THREE.Vector3(0, 0, EARTH_SCENE_RADIUS * 2.8), EARTH_SCENE_RADIUS * 1.8);
  makeHit('urn:cosmos:earth:geospace:plasmasphere', 'Earth Plasmasphere', new THREE.Vector3(0, 0, EARTH_SCENE_RADIUS * 1.9), EARTH_SCENE_RADIUS * 1.2);
  makeHit('urn:cosmos:earth:geospace:magnetopause', 'Dayside Magnetopause', new THREE.Vector3(EARTH_SCENE_RADIUS * 9.5, 0, 0), EARTH_SCENE_RADIUS * 3.5);
  makeHit('urn:cosmos:earth:geospace:bow-shock', 'Terrestrial Bow Shock', new THREE.Vector3(EARTH_SCENE_RADIUS * 13.2, 0, 0), EARTH_SCENE_RADIUS * 4.2);
  makeHit('urn:cosmos:earth:geospace:magnetotail-aurora', 'Magnetotail & Auroral Ovals', new THREE.Vector3(-EARTH_SCENE_RADIUS * 8.0, 0, 0), EARTH_SCENE_RADIUS * 4.0);

  return {
    group,
    auroraNorthMat,
    auroraSouthMat,
    fieldLines,
    vanAllenInnerPoints,
    vanAllenOuterPoints,
    bowShockMesh,
    magnetopauseMesh,
    plasmasphereMesh,
    handles,
    updateFromWeather: (weather, elapsed) => {
      const kpNorm = Math.min(1, Math.max(0.1, weather.kpIndex / 7));
      const shimmer = 0.86 + Math.sin(elapsed * 2.2) * 0.14;
      const op = (0.18 + kpNorm * 0.58) * shimmer;
      auroraNorthMat.opacity = op;
      auroraSouthMat.opacity = op;
      if (weather.kpIndex >= 5) {
        auroraNorthMat.color.set('#f472b6');
        auroraSouthMat.color.set('#f472b6');
      } else if (weather.kpIndex >= 3.5) {
        auroraNorthMat.color.set('#4ade80');
        auroraSouthMat.color.set('#4ade80');
      } else {
        auroraNorthMat.color.set('#22d3ee');
        auroraSouthMat.color.set('#22d3ee');
      }

      // Dynamic standoff compression driven by live NOAA solar wind dynamic pressure
      const windKms = Math.max(300, Math.min(900, weather.solarWindKms));
      const comp = Math.max(0.72, Math.min(1.08, 1 - (windKms - 400) / 1600));
      bowShockMesh.scale.set(comp, 1, 1);
      magnetopauseMesh.scale.set(comp, 1, 1);

      // Trapped particle drift animation around dipole axis
      vanAllenInnerPoints.rotation.y = elapsed * 0.08;
      vanAllenOuterPoints.rotation.y = -elapsed * 0.05;
    },
    dispose: () => disposeGroup(group),
  };
}

// ─── 2. High-Density GPU Instanced Satellite Swarm (up to 500 live SGP4) ────

export interface BuiltInstancedSwarm {
  mesh: THREE.InstancedMesh;
  maxCount: number;
  setSatelliteCount: (count: number) => void;
  updateInstance: (index: number, x: number, y: number, z: number, tintHex?: string) => void;
  finalizeFrame: () => void;
  dispose: () => void;
}

export function buildInstancedSatelliteSwarm(maxCount = 1200): BuiltInstancedSwarm {
  const geo = createDetailedSwarmSatelliteGeometry();
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    metalness: 0.78,
    roughness: 0.28,
    emissive: '#0f2342',
    emissiveIntensity: 0.08,
    transparent: true,
    opacity: 0.94,
    fog: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.name = 'instanced_satellite_swarm';

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  return {
    mesh,
    maxCount,
    setSatelliteCount: (count) => {
      mesh.count = Math.min(maxCount, Math.max(0, count));
    },
    updateInstance: (index, x, y, z, tintHex) => {
      if (index < 0 || index >= maxCount) return;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(0.42);
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      if (tintHex) {
        color.set(tintHex);
        mesh.setColorAt(index, color);
      }
    },
    finalizeFrame: () => {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ─── 3. Layer 2: Cislunar, GEO Ring & Lagrange Points (L1–L5) ───────────────

export interface BuiltCislunarRegime {
  group: THREE.Group;
  earthMesh: THREE.Mesh;
  earthShaderMat: THREE.ShaderMaterial;
  moonMesh: THREE.Mesh;
  moonGroup: THREE.Group;
  lagrangeHandles: Map<string, THREE.Object3D>;
  dispose: () => void;
}

export function buildCislunarLagrangeRegime(): BuiltCislunarRegime {
  const group = new THREE.Group();
  group.name = 'regime_cislunar';

  // Scaled Earth anchor (radius = 5.6 matches ~4.05 at exp=9.1 right beside builtSystem Earth ~4.08)
  const earthTex = getPlanetTextureSet('earth');
  const earthShaderMat = createEarthDayNightMaterial(earthTex);
  earthShaderMat.uniforms.uStarPos.value.set(-220, 40, 80);
  earthShaderMat.uniforms.uNightFill.value = 0.25;
  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(5.6, 48, 36), earthShaderMat);
  group.add(earthMesh);

  // 35,786 km Geostationary Satellite Belt ring + instanced beacons
  const geoRadius = 16.8;
  const geoPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    geoPts.push(new THREE.Vector3(Math.cos(a) * geoRadius, 0, Math.sin(a) * geoRadius));
  }
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(geoPts),
      new THREE.LineBasicMaterial({ color: '#e2b24e', transparent: true, opacity: 0.52 }),
    ),
  );
  const geoSatPositions = new Float32Array(120 * 3);
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    geoSatPositions[i * 3] = Math.cos(a) * geoRadius;
    geoSatPositions[i * 3 + 1] = ((i % 7) - 3) * 0.14;
    geoSatPositions[i * 3 + 2] = Math.sin(a) * geoRadius;
  }
  const geoPtsGeo = new THREE.BufferGeometry();
  geoPtsGeo.setAttribute('position', new THREE.BufferAttribute(geoSatPositions, 3));
  group.add(
    new THREE.Points(
      geoPtsGeo,
      new THREE.PointsMaterial({
        color: '#fde68a',
        size: 1.05,
        map: getSoftDotTexture(),
        transparent: true,
        depthWrite: false,
      }),
    ),
  );

  // Moon orbit (384,400 km represented at r = 52 scene units, inclined 5.14°)
  const moonR = 52;
  const moonInc = 5.14 * (Math.PI / 180);
  const mPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    mPts.push(new THREE.Vector3(Math.cos(a) * moonR, Math.sin(a) * Math.sin(moonInc) * moonR, Math.sin(a) * Math.cos(moonInc) * moonR));
  }
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(mPts),
      new THREE.LineBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.42 }),
    ),
  );

  const moonGroup = new THREE.Group();
  const moonTex = getPlanetTextureSet('mercury');
  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 32, 24),
    new THREE.MeshStandardMaterial({
      map: moonTex.map,
      normalMap: moonTex.normalMap,
      roughness: 0.94,
      metalness: 0.02,
      color: '#d4d8df',
    }),
  );
  moonGroup.add(moonMesh);
  moonGroup.position.set(moonR, 0, 0);
  group.add(moonGroup);

  // Sun-Earth Lagrange Points L1–L5 schematic frame
  const lagrangeHandles = new Map<string, THREE.Object3D>();
  const sunVec = new THREE.DirectionalLight('#fff3d6', 2.2);
  sunVec.position.set(-180, 40, 60);
  group.add(sunVec);

  for (const lp of LAGRANGE_POINTS) {
    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 0),
      new THREE.MeshBasicMaterial({
        color: lp.id === 'L2' ? '#38bdf8' : '#e2b24e',
        wireframe: lp.id !== 'L2',
      }),
    );
    const scale = lp.id === 'L1' ? 32 : lp.id === 'L2' ? 36 : 74;
    if (lp.id === 'L1') marker.position.set(-scale, 0, 0);
    else if (lp.id === 'L2') marker.position.set(scale, 0, 0);
    else marker.position.set(lp.offsetNorm[0] * scale, 0, lp.offsetNorm[2] * scale);
    group.add(marker);
    lagrangeHandles.set(lp.id, marker);
  }

  return {
    group,
    earthMesh,
    earthShaderMat,
    moonMesh,
    moonGroup,
    lagrangeHandles,
    dispose: () => disposeGroup(group),
  };
}

// ─── 4. Live NOAA Solar Wind Particle Stream ────────────────────────────────

export interface BuiltSolarWind {
  points: THREE.Points;
  update: (dt: number, weather: SpaceWeatherState) => void;
  dispose: () => void;
}

export function buildSolarWindStream(count = 720): BuiltSolarWind {
  const pos = new Float32Array(count * 3);
  const dirs = new Float32Array(count * 3);
  const radii = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.5) * 0.42;
    dirs[i * 3] = Math.cos(theta) * Math.cos(elev);
    dirs[i * 3 + 1] = Math.sin(elev);
    dirs[i * 3 + 2] = Math.sin(theta) * Math.cos(elev);
    radii[i] = 6 + Math.random() * 82;
    pos[i * 3] = dirs[i * 3] * radii[i];
    pos[i * 3 + 1] = dirs[i * 3 + 1] * radii[i];
    pos[i * 3 + 2] = dirs[i * 3 + 2] * radii[i];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: '#ffe0a3',
    size: 0.72,
    map: getSoftDotTexture(),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'solar_wind_stream';
  points.frustumCulled = false;

  return {
    points,
    update: (dt, weather) => {
      const speedFactor = Math.max(0.5, Math.min(3.5, weather.solarWindKms / 380));
      const pAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        radii[i] += dt * (11.5 * speedFactor);
        if (radii[i] > 88) radii[i] = 5.5 + Math.random() * 4;
        pAttr.setXYZ(i, dirs[i * 3] * radii[i], dirs[i * 3 + 1] * radii[i], dirs[i * 3 + 2] * radii[i]);
      }
      pAttr.needsUpdate = true;
      mat.opacity = 0.22 + Math.min(0.45, (weather.solarWindKms - 300) / 1100);
      if (weather.xrayClass.startsWith('X')) mat.color.set('#ff7b54');
      else if (weather.xrayClass.startsWith('M')) mat.color.set('#ffb866');
      else mat.color.set('#ffe4ad');
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ─── 5. Layer 4: Kuiper Belt, Dwarf Planets & Teardrop Heliopause ───────────

export interface BuiltKuiperRegime {
  group: THREE.Group;
  dispose: () => void;
}

export function buildKuiperHeliopauseRegime(): BuiltKuiperRegime {
  const group = new THREE.Group();
  group.name = 'regime_kuiper_heliopause';

  // Inner reference orbits: Saturn (10 AU), Uranus (19 AU), Neptune (30 AU)
  for (const r of [14, 24, 34]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: r === 34 ? '#3b82f6' : '#64748b', transparent: true, opacity: r === 34 ? 0.55 : 0.28 }),
      ),
    );
  }

  // Dense Kuiper Belt ring (30–50 AU -> 35–58 scene units, 3,400 icy bodies)
  const kCount = 3400;
  const kPos = new Float32Array(kCount * 3);
  const kCol = new Float32Array(kCount * 3);
  for (let i = 0; i < kCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 35 + Math.pow(Math.random(), 0.85) * 23;
    const inc = (Math.random() - 0.5) * 9.5;
    kPos[i * 3] = Math.cos(a) * r;
    kPos[i * 3 + 1] = inc;
    kPos[i * 3 + 2] = Math.sin(a) * r;
    const shade = 0.65 + Math.random() * 0.35;
    kCol[i * 3] = 0.58 * shade;
    kCol[i * 3 + 1] = 0.74 * shade;
    kCol[i * 3 + 2] = 0.96 * shade;
  }
  const kGeo = new THREE.BufferGeometry();
  kGeo.setAttribute('position', new THREE.BufferAttribute(kPos, 3));
  kGeo.setAttribute('color', new THREE.BufferAttribute(kCol, 3));
  group.add(
    new THREE.Points(
      kGeo,
      new THREE.PointsMaterial({
        size: 0.78,
        map: getSoftDotTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    ),
  );

  // Teardrop Heliopause Bow-Shock Shell (~122 AU nose -> 84 scene units)
  const hpGeo = new THREE.SphereGeometry(78, 40, 28);
  const posAttr = hpGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    // Elongate downwind tail along +Z, compress nose slightly along -Z
    const tailFactor = z > 0 ? 1 + (z / 78) * 0.55 : 1 + (z / 78) * 0.14;
    posAttr.setXYZ(i, x * 0.92, y * 0.88, z * tailFactor);
  }
  hpGeo.computeVertexNormals();
  const hpMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.10,
    wireframe: true,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(hpGeo, hpMat));

  // Termination Shock inner boundary (~90 AU -> 62 scene units): crisp wireframe + equatorial ring
  const tsGeo = new THREE.SphereGeometry(62, 28, 18);
  const tsMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.085,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(tsGeo, tsMat));
  const tsRingPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    tsRingPts.push(new THREE.Vector3(Math.cos(a) * 62, 0, Math.sin(a) * 62));
  }
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(tsRingPts),
      new THREE.LineBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.45 }),
    ),
  );

  // Extended downwind Heliotail volumetric plume (+Z downstream beyond heliopause nose)
  const tailGeo = new THREE.ConeGeometry(54, 118, 24, 1, true);
  tailGeo.rotateX(-Math.PI / 2);
  const tailMesh = new THREE.Mesh(
    tailGeo,
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  tailMesh.position.set(0, 0, 126);
  group.add(tailMesh);

  // Outer irregular Local Bubble / Local Interstellar Cloud hint wireframe
  const bubbleGeo = new THREE.SphereGeometry(142, 18, 12);
  const bubbleMesh = new THREE.Mesh(
    bubbleGeo,
    new THREE.MeshBasicMaterial({
      color: '#a78bfa',
      transparent: true,
      opacity: 0.035,
      wireframe: true,
      depthWrite: false,
    }),
  );
  group.add(bubbleMesh);

  // Central Sun glow marker
  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftDotTexture(),
      color: '#ffe5a3',
      blending: THREE.AdditiveBlending,
      transparent: true,
    }),
  );
  sunGlow.scale.set(11, 11, 1);
  group.add(sunGlow);

  return {
    group,
    dispose: () => disposeGroup(group),
  };
}

// ─── 6. Layer 5: Oort Cloud Spherical Cometary Reservoir ────────────────────

export interface BuiltOortRegime {
  group: THREE.Group;
  points: THREE.Points;
  dispose: () => void;
}

export function buildOortCloudRegime(): BuiltOortRegime {
  const group = new THREE.Group();
  group.name = 'regime_oort_cloud';

  const count = 4800;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    // Concentrate shell between inner Hills cloud (r=28) and outer Oort (~92)
    const r = 28 + Math.pow(Math.random(), 0.55) * 64;
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const t = Math.random();
    col[i * 3] = 0.52 + t * 0.35;
    col[i * 3 + 1] = 0.72 + t * 0.2;
    col[i * 3 + 2] = 0.96;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.9,
      map: getSoftDotTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(points);

  // Inner reference dot representing entire Solar System + Heliopause
  const innerSol = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftDotTexture(),
      color: '#fde68a',
      blending: THREE.AdditiveBlending,
    }),
  );
  innerSol.scale.set(5.5, 5.5, 1);
  group.add(innerSol);

  // Distance rings (10,000 AU, 50,000 AU, 100,000 AU)
  for (const r of [34, 64, 92]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.16 }),
      ),
    );
  }

  return { group, points, dispose: () => disposeGroup(group) };
}

// ─── 7. Live Gaia DR3 Real Stars + All ~6,000+ Confirmed NASA Exoplanets ────

export interface BuiltGaiaExoplanetClouds {
  group: THREE.Group;
  gaiaPoints: THREE.Points | null;
  exoPoints: THREE.Points | null;
  exoPositionsWorld: Float32Array;
  setGaiaStars: (stars: GaiaStarRecord[]) => void;
  setExoplanets: (planets: ConfirmedExoplanetRecord[]) => void;
  dispose: () => void;
}

export function buildGaiaExoplanetClouds(): BuiltGaiaExoplanetClouds {
  const group = new THREE.Group();
  group.name = 'gaia_and_exoplanets_cloud';

  let gaiaPoints: THREE.Points | null = null;
  let exoPoints: THREE.Points | null = null;
  let exoPositionsWorld = new Float32Array(0);

  const mapDistLyToScene = (ly: number) => Math.min(115, 6 + Math.log10(Math.max(1, ly)) * 27);

  const setGaiaStars = (stars: GaiaStarRecord[]) => {
    if (gaiaPoints) {
      group.remove(gaiaPoints);
      gaiaPoints.geometry.dispose();
      (gaiaPoints.material as THREE.Material).dispose();
      gaiaPoints = null;
    }
    if (!stars.length) return;

    const pos = new Float32Array(stars.length * 3);
    const col = new Float32Array(stars.length * 3);
    const c = new THREE.Color();

    stars.forEach((s, i) => {
      const p = raDecDistToCartesian(s.raDeg, s.decDeg, mapDistLyToScene(s.distanceLy));
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      c.set(bpRpToHex(s.bpRp));
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    gaiaPoints = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 1.55,
        map: getSoftDotTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    group.add(gaiaPoints);
  };

  const setExoplanets = (planets: ConfirmedExoplanetRecord[]) => {
    if (exoPoints) {
      group.remove(exoPoints);
      exoPoints.geometry.dispose();
      (exoPoints.material as THREE.Material).dispose();
      exoPoints = null;
    }
    if (!planets.length) return;

    const pos = new Float32Array(planets.length * 3);
    const col = new Float32Array(planets.length * 3);
    const c = new THREE.Color();

    planets.forEach((pl, i) => {
      const p = raDecDistToCartesian(pl.raDeg, pl.decDeg, mapDistLyToScene(pl.distanceLy));
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      if (pl.starTempK) c.set(tempToBlackbodyHex(pl.starTempK)).lerp(new THREE.Color('#2dd4bf'), 0.45);
      else c.set('#34d399');
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    });

    exoPositionsWorld = pos;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    exoPoints = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 1.35,
        map: getSoftDotTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    group.add(exoPoints);
  };

  return {
    group,
    get gaiaPoints() {
      return gaiaPoints;
    },
    get exoPoints() {
      return exoPoints;
    },
    get exoPositionsWorld() {
      return exoPositionsWorld;
    },
    setGaiaStars,
    setExoplanets,
    dispose: () => disposeGroup(group),
  };
}

// ─── 8. Layer 7: Relativistic Black Hole Lensing Shader, Pulsars & Nebulae ──

export function createBlackHoleLensingGroup(
  colorHex = '#ffbe6b',
  accentHex = '#ff6b2b',
  hasJets = false,
): { group: THREE.Group; update: (elapsed: number, camera: THREE.Camera) => void } {
  const group = new THREE.Group();

  // Event horizon absolute black shadow sphere (immune to scene fog)
  const horizon = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 48, 36),
    new THREE.MeshBasicMaterial({ color: '#000000', fog: false, depthWrite: true }),
  );
  horizon.renderOrder = 1;
  group.add(horizon);

  // Relativistic photon ring + bent Einstein arc billboard facing camera
  const lensMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uInnerColor: { value: new THREE.Color(colorHex) },
      uOuterColor: { value: new THREE.Color(accentHex) },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      uniform float uLayerAlpha;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        // Zero emission cleanly inside the event horizon shadow
        if (r < 0.332) discard;
        // Razor-crisp asymmetric photon ring just outside shadow
        float arcAngle = atan(vUv.y, vUv.x);
        float photonRing = exp(-pow((r - 0.342) * 34.0, 2.0)) * 1.35;
        // Subtle gravitationally bent upper & lower rear accretion arcs
        float doppler = clamp(0.55 + 0.55 * (-vUv.x / max(0.25, r)), 0.25, 1.25);
        float vertMask = pow(abs(sin(arcAngle)), 1.3);
        float bend = exp(-pow((r - 0.41) * 11.0, 2.0)) * vertMask * doppler * 0.85;
        float halo = exp(-pow(max(0.0, r - 0.34) * 5.2, 1.6)) * 0.24 * doppler;
        float swirl = 0.88 + 0.12 * sin(arcAngle * 5.0 - uTime * 2.0 + r * 12.0);
        float alpha = clamp(photonRing + bend * swirl + halo, 0.0, 1.0);
        vec3 col = mix(uOuterColor, uInnerColor, clamp(photonRing * 0.85 + 0.25, 0.0, 1.0));
        col = mix(col, vec3(1.0, 0.96, 0.88), clamp(photonRing * 0.55, 0.0, 0.65));
        gl_FragColor = vec4(col, alpha * smoothstep(0.95, 0.62, r) * uLayerAlpha);
      }
    `,
  });
  const lensBillboard = new THREE.Mesh(new THREE.PlaneGeometry(24.5, 24.5), lensMat);
  lensBillboard.renderOrder = 2;
  group.add(lensBillboard);

  // Tilted Doppler-beamed relativistic accretion disk
  const diskMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uInnerColor: { value: new THREE.Color('#fff5db') },
      uMidColor: { value: new THREE.Color(colorHex) },
      uOuterColor: { value: new THREE.Color(accentHex) },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uInnerColor;
      uniform vec3 uMidColor;
      uniform vec3 uOuterColor;
      uniform float uLayerAlpha;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        if (r < 0.28 || r > 1.0) discard;
        float ang = atan(vUv.y, vUv.x);
        // Keplerian differential shear spiral streaks
        float shear = sin(ang * 4.0 + (1.2 / max(0.28, r)) * 2.8 - uTime * 2.6) * 0.5 + 0.5;
        float fine = sin(ang * 9.0 + r * 32.0 - uTime * 4.0) * 0.5 + 0.5;
        // Relativistic Doppler beaming (left side approaches -> brighter)
        float doppler = clamp(0.45 + 0.65 * (-vUv.x / max(0.25, r)), 0.2, 1.35);
        float radialFade = smoothstep(0.28, 0.34, r) * smoothstep(1.0, 0.44, r);
        float alpha = radialFade * (0.48 + 0.38 * shear + 0.14 * fine) * doppler;
        vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.95, 0.45, r));
        col = mix(col, uInnerColor, smoothstep(0.50, 0.30, r) * doppler * 0.85);
        gl_FragColor = vec4(col * 1.15, clamp(alpha, 0.0, 0.96) * uLayerAlpha);
      }
    `,
  });
  const disk = new THREE.Mesh(new THREE.RingGeometry(4.4, 15.5, 96), diskMat);
  disk.rotation.x = Math.PI * 0.43;
  group.add(disk);

  // Twin relativistic jets for M87* and TON 618 (smooth axial & edge fade)
  if (hasJets) {
    const jetGeo = new THREE.ConeGeometry(1.6, 28, 24, 1, true);
    const makeBhJetMat = () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#7dd3fc') },
          uLayerAlpha: { value: 1.0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uLayerAlpha;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float rim = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.1);
            float axial = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.1, vUv.y);
            float alpha = axial * rim * 0.34 * uLayerAlpha;
            gl_FragColor = vec4(uColor * (1.1 + axial * 0.5), alpha);
          }
        `,
      });
    const j1 = new THREE.Mesh(jetGeo, makeBhJetMat());
    j1.position.y = 14.5;
    j1.rotation.z = Math.PI;
    const j2 = new THREE.Mesh(jetGeo.clone(), makeBhJetMat());
    j2.position.y = -14.5;
    group.add(j1, j2);
  }

  return {
    group,
    update: (elapsed, camera) => {
      lensBillboard.quaternion.copy(camera.quaternion);
      lensMat.uniforms.uTime.value = elapsed;
      diskMat.uniforms.uTime.value = elapsed;
    },
  };
}

export function createPulsarGroup(colorHex = '#67e8f9', accentHex = '#818cf8'): {
  group: THREE.Group;
  update: (elapsed: number) => void;
} {
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1.3, 24, 18),
    new THREE.MeshBasicMaterial({ color: '#e0f2fe' }),
  );
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftDotTexture(),
      color: colorHex,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.scale.set(9.5, 9.5, 1);

  const rotor = new THREE.Group();
  rotor.rotation.z = 0.55;
  const jetGeo = new THREE.ConeGeometry(1.85, 14, 24, 1, true);
  const makeJetMat = () =>
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(accentHex) },
        uLayerAlpha: { value: 1.0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uLayerAlpha;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          // Smooth radial edge softness and smooth fade away from the polar nozzle
          float rim = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.85);
          float axial = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
          float alpha = axial * rim * 0.42 * uLayerAlpha;
          gl_FragColor = vec4(uColor * (1.2 + axial * 0.6), alpha);
        }
      `,
    });
  const topJet = new THREE.Mesh(jetGeo, makeJetMat());
  topJet.position.y = 7.6;
  topJet.rotation.x = Math.PI;
  const botJet = new THREE.Mesh(jetGeo.clone(), makeJetMat());
  botJet.position.y = -7.6;
  rotor.add(topJet, botJet);

  group.add(core, glow, rotor);
  return {
    group,
    update: (elapsed) => {
      rotor.rotation.y = elapsed * 2.8;
    },
  };
}

export function createNebulaGroup(colorHex: string, accentHex: string): THREE.Group {
  const group = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftDotTexture(),
        color: i % 2 === 0 ? colorHex : accentHex,
        transparent: true,
        opacity: 0.09 + Math.random() * 0.07,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const r = 7 + Math.random() * 9;
    sp.scale.set(r * 1.25, r * (0.65 + Math.random() * 0.4), 1);
    sp.position.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 6);
    group.add(sp);
  }
  return group;
}

export interface BuiltCompactObjectsRegime {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; data: CompactObjectRecord; hitMesh: THREE.Mesh }>;
  gwHandles: Map<string, { root: THREE.Object3D; hitMesh: THREE.Mesh; v2Id: string; name: string }>;
  updaters: Array<(elapsed: number, camera: THREE.Camera) => void>;
  dispose: () => void;
}

export function buildCompactObjectsRegime(objects: CompactObjectRecord[]): BuiltCompactObjectsRegime {
  const group = new THREE.Group();
  group.name = 'regime_compact_objects';

  const handles = new Map<string, { root: THREE.Group; data: CompactObjectRecord; hitMesh: THREE.Mesh }>();
  const gwHandles = new Map<string, { root: THREE.Object3D; hitMesh: THREE.Mesh; v2Id: string; name: string }>();
  const updaters: Array<(elapsed: number, camera: THREE.Camera) => void> = [];

  // Place objects on a spacious observatory amphitheater ring around the hero Sgr A* black hole at center
  objects.forEach((obj, idx) => {
    let root: THREE.Group;
    if (obj.kind === 'black-hole') {
      const bh = createBlackHoleLensingGroup(obj.color, obj.accentColor, Boolean(obj.jetAngleDeg));
      root = bh.group;
      root.scale.setScalar(
        obj.id === 'sgr-a' ? 1.35 : obj.id === 'phoenix-a' ? 1.25 : obj.id === 'ton-618' ? 1.12 : obj.id === 'oj-287' ? 0.92 : 0.74,
      );
      updaters.push(bh.update);
    } else if (obj.kind === 'pulsar') {
      const ps = createPulsarGroup(obj.color, obj.accentColor);
      root = ps.group;
      root.scale.setScalar(obj.id === 'sgr-1806' ? 0.95 : 0.8);
      updaters.push((t) => ps.update(t));
    } else {
      root = createNebulaGroup(obj.color, obj.accentColor);
    }

    if (obj.id === 'sgr-a') {
      root.position.set(0, 0, 0);
    } else {
      const angle = ((idx - 1) / Math.max(1, objects.length - 1)) * Math.PI * 2;
      const dist = obj.kind === 'nebula' ? 88 : 60 + (idx % 2) * 14;
      root.position.set(Math.cos(angle) * dist, Math.sin(angle * 2.5) * 18, Math.sin(angle) * dist);
    }

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(obj.id === 'sgr-a' ? 14 : 9, 10, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { compactId: obj.id, objectKind: obj.kind };
    root.add(hitMesh);

    group.add(root);
    handles.set(obj.id, { root, data: obj, hitMesh });
  });

  // ─── Gravitational Wave & High-Energy Neutrino Localization Regions (PDF §8.5 & §17.4) ───
  // Non-negotiable rule: "Never turn a large sky-error region into a precise 3D point. Store event sky map probability...
  // display a probability localization rather than an arbitrary point."

  // 1. GW150914: First Binary Black Hole Merger (230 deg² southern celestial banana arc)
  const gw150914Group = new THREE.Group();
  gw150914Group.name = 'gw150914_localization';
  gw150914Group.position.set(-68, -32, 54);

  // Concentric probability contour arcs (50% and 90% credible intervals)
  const arcMats: THREE.LineBasicMaterial[] = [];
  [-2.2, 0, 2.2].forEach((offsetY, arcIdx) => {
    const arcPts: THREE.Vector3[] = [];
    const segments = 48;
    for (let i = 0; i <= segments; i++) {
      const frac = i / segments;
      const theta = -0.55 + frac * 1.1; // ~63° curved banana arc
      const rad = 28 + Math.sin(frac * Math.PI) * 4.5 + arcIdx * 1.8;
      arcPts.push(
        new THREE.Vector3(
          Math.cos(theta) * rad,
          offsetY + Math.sin(frac * Math.PI * 2) * 1.2,
          Math.sin(theta) * rad,
        ),
      );
    }
    const mat = new THREE.LineBasicMaterial({
      color: arcIdx === 1 ? '#38bdf8' : '#0284c7',
      transparent: true,
      opacity: arcIdx === 1 ? 0.75 : 0.45,
      blending: THREE.AdditiveBlending,
    });
    arcMats.push(mat);
    gw150914Group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPts), mat));
  });

  // Translucent probability credible ribbon
  const ribbonGeo = new THREE.CylinderGeometry(30, 28, 4.4, 32, 1, true, -0.55, 1.1);
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: '#0284c7',
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.rotation.x = 0.22;
  gw150914Group.add(ribbonMesh);

  const hit150914 = new THREE.Mesh(
    new THREE.SphereGeometry(15, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit150914.position.set(24, 0, 0);
  hit150914.userData = {
    v2Id: 'urn:cosmos:gw:gw150914',
    name: 'GW150914 (LIGO BBH Merger)',
    objectKind: 'gravitational-wave',
  };
  gw150914Group.add(hit150914);
  group.add(gw150914Group);
  gwHandles.set('gw150914', {
    root: gw150914Group,
    hitMesh: hit150914,
    v2Id: 'urn:cosmos:gw:gw150914',
    name: 'GW150914 (BBH Merger 90% Arc)',
  });

  // 2. GW170817: Binary Neutron Star Merger in NGC 4993 (~28 deg² focused probability ellipse)
  const gw170817Group = new THREE.Group();
  gw170817Group.name = 'gw170817_localization';
  gw170817Group.position.set(58, 28, -64);

  const bnsEllipsePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    bnsEllipsePts.push(new THREE.Vector3(Math.cos(a) * 14, Math.sin(a) * 7.5, 0));
  }
  const bnsMat = new THREE.LineBasicMaterial({
    color: '#fbbf24',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
  });
  const bnsLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(bnsEllipsePts), bnsMat);
  bnsLine.rotation.y = 0.45;
  gw170817Group.add(bnsLine);

  const bnsShellGeo = new THREE.SphereGeometry(11, 16, 12);
  const bnsShellMat = new THREE.MeshBasicMaterial({
    color: '#d97706',
    transparent: true,
    opacity: 0.10,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bnsShell = new THREE.Mesh(bnsShellGeo, bnsShellMat);
  gw170817Group.add(bnsShell);

  const hit170817 = new THREE.Mesh(
    new THREE.SphereGeometry(12, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit170817.userData = {
    v2Id: 'urn:cosmos:gw:gw170817',
    name: 'GW170817 (BNS Merger)',
    objectKind: 'gravitational-wave',
  };
  gw170817Group.add(hit170817);
  group.add(gw170817Group);
  gwHandles.set('gw170817', {
    root: gw170817Group,
    hitMesh: hit170817,
    v2Id: 'urn:cosmos:gw:gw170817',
    name: 'GW170817 (BNS Merger Region)',
  });

  // 3. IceCube-170922A: 290 TeV Neutrino Arrival Cone (pointing toward blazar TXS 0506+056)
  const neutrinoGroup = new THREE.Group();
  neutrinoGroup.name = 'icecube_170922a_cone';
  neutrinoGroup.position.set(42, -38, -48);

  const coneGeo = new THREE.ConeGeometry(8.2, 34, 32, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#67e8f9') },
      uPulse: { value: 1.0 },
      uLayerAlpha: { value: 1.0 },
    },
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPulse;
      uniform float uLayerAlpha;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1.4);
        float along = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float alpha = (0.04 + edge * 0.16) * along * uPulse * uLayerAlpha;
        gl_FragColor = vec4(uColor * 1.15, alpha);
      }
    `,
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  neutrinoGroup.add(coneMesh);

  // Probability localization rings along the arrival cone
  const ringMat = new THREE.LineBasicMaterial({
    color: '#67e8f9',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  for (const frac of [0.35, 0.65, 0.92]) {
    const r = 8.2 * frac;
    const z = -17 + frac * 34;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z));
    }
    neutrinoGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
  }

  // Central trajectory line ray
  const rayPts = [new THREE.Vector3(0, 0, -22), new THREE.Vector3(0, 0, 18)];
  const rayLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(rayPts),
    new THREE.LineBasicMaterial({
      color: '#a5f3fc',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    }),
  );
  neutrinoGroup.add(rayLine);

  const hitNeutrino = new THREE.Mesh(
    new THREE.SphereGeometry(11, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitNeutrino.userData = {
    v2Id: 'urn:cosmos:neutrino:icecube-170922a',
    name: 'IceCube-170922A Neutrino',
    objectKind: 'neutrino-event',
  };
  neutrinoGroup.add(hitNeutrino);
  group.add(neutrinoGroup);
  gwHandles.set('icecube-170922a', {
    root: neutrinoGroup,
    hitMesh: hitNeutrino,
    v2Id: 'urn:cosmos:neutrino:icecube-170922a',
    name: 'IceCube-170922A (290 TeV Cone)',
  });

  // Subtle animated waveform oscillation for GW events
  updaters.push((elapsed) => {
    const pulse = 0.5 + 0.3 * Math.sin(elapsed * 2.5);
    arcMats.forEach((m) => {
      m.opacity = 0.35 + pulse * 0.4;
    });
    bnsMat.opacity = 0.45 + 0.3 * Math.sin(elapsed * 3.2);
    coneMat.uniforms.uPulse.value = 0.78 + 0.28 * Math.sin(elapsed * 2.0);
  });

  return { group, handles, gwHandles, updaters, dispose: () => disposeGroup(group) };
}

// ─── 9. Dense SDSS-Style 3D Cosmic Web Filaments ────────────────────────────

export function buildCosmicWebFilamentCloud(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sdss_cosmic_web';

  // Generate 28 supercluster nodes + filament bridges + scattered wall galaxies
  const nodeCount = 28;
  const nodes: THREE.Vector3[] = [];
  for (let i = 0; i < nodeCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = 34 + Math.random() * 88;
    nodes.push(new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * 0.65, r * Math.sin(phi) * Math.sin(theta)));
  }

  const lineVerts: number[] = [];
  const galVerts: number[] = [];
  const galCols: number[] = [];

  for (let i = 0; i < nodeCount; i++) {
    for (let j = i + 1; j < nodeCount; j++) {
      const d = nodes[i].distanceTo(nodes[j]);
      if (d < 56) {
        lineVerts.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
        // Scatter galaxy particles along each filament bridge
        const segPts = 28;
        for (let k = 0; k < segPts; k++) {
          const t = Math.random();
          const spread = 2.8 + Math.random() * 3.8;
          galVerts.push(
            nodes[i].x + (nodes[j].x - nodes[i].x) * t + (Math.random() - 0.5) * spread,
            nodes[i].y + (nodes[j].y - nodes[i].y) * t + (Math.random() - 0.5) * spread,
            nodes[i].z + (nodes[j].z - nodes[i].z) * t + (Math.random() - 0.5) * spread,
          );
          const warm = t < 0.2 || t > 0.8 ? 0.9 : 0.55;
          galCols.push(0.55 + warm * 0.4, 0.62 + warm * 0.2, 0.95);
        }
      }
    }
  }

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
  group.add(
    new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({
        color: '#6366f1',
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.Float32BufferAttribute(galVerts, 3));
  pGeo.setAttribute('color', new THREE.Float32BufferAttribute(galCols, 3));
  group.add(
    new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 0.92,
        map: getSoftDotTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );

  // Named cosmic-web density/flow showcase anchors (PDF §11.2 — illustrative density/flow guides, not solid shells)
  const webAnchors: Array<{ pos: [number, number, number]; color: string; size: number; isVoid?: boolean }> = [
    { pos: [0, 12, 0], color: '#93c5fd', size: 18 },       // Sloan Great Wall / SDSS filaments
    { pos: [-18, 4, 14], color: '#38bdf8', size: 14 },     // Laniakea Velocity-Flow Basin
    { pos: [14, -8, 22], color: '#a5b4fc', size: 11 },     // Virgo Supercluster region
    { pos: [-38, 10, -22], color: '#f0abfc', size: 15 },   // Perseus-Pisces Supercluster filament
    { pos: [42, 8, -28], color: '#fde68a', size: 16 },     // Shapley Concentration
    { pos: [-48, -6, 32], color: '#64748b', size: 22, isVoid: true }, // Boötes Underdense Void
  ];
  for (const wa of webAnchors) {
    if (wa.isVoid) {
      const voidSphere = new THREE.Mesh(
        new THREE.SphereGeometry(wa.size * 0.72, 16, 12),
        new THREE.MeshBasicMaterial({
          color: wa.color,
          transparent: true,
          opacity: 0.06,
          wireframe: true,
          depthWrite: false,
        }),
      );
      voidSphere.position.set(...wa.pos);
      group.add(voidSphere);
    } else {
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getSoftDotTexture(),
          color: wa.color,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.position.set(...wa.pos);
      glow.scale.setScalar(wa.size);
      group.add(glow);
    }
  }

  return group;
}

export function buildCelestialEquatorialGrid(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'celestial_eq_grid';
  const gridMat = new THREE.LineBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const R = 145.0;
  const decs = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
  for (const dec of decs) {
    const lat = dec * (Math.PI / 180);
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const ra = (i / 64) * Math.PI * 2;
      const x = R * cosLat * Math.cos(ra);
      const y = R * sinLat;
      const z = R * cosLat * Math.sin(ra);
      pts.push(new THREE.Vector3(x, y, z));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
  }

  for (let h = 0; h < 12; h++) {
    const ra = (h / 12) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const dec = (-90 + (i / 64) * 180) * (Math.PI / 180);
      const cosDec = Math.cos(dec);
      const sinDec = Math.sin(dec);
      const x = R * cosDec * Math.cos(ra);
      const y = R * sinDec;
      const z = R * cosDec * Math.sin(ra);
      pts.push(new THREE.Vector3(x, y, z));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
  }
  return group;
}

