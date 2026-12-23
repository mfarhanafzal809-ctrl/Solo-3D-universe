import * as THREE from 'three';
import type {
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
  SpacecraftVectorRecord,
} from '../types/universe';
import type { MilkyWayLandmarkRecord } from '../data/universeCatalog';
import {
  raDecDistToCartesian,
  tempToBlackbodyHex,
} from '../simulation/astrophysics';
import {
  createAtmosphereMaterial,
  createComaSprite,
  createEarthDayNightMaterial,
  getPlanetTextureSet,
} from './proceduralAssets';

export const EARTH_SCENE_RADIUS = 12.0; // 12 scene units = 6371 km in earth-orbit regime
export const KM_TO_EARTH_SCENE = EARTH_SCENE_RADIUS / 6371.0;

// ─── Procedural Soft Glow Sprite Helper ────────────────────────────────────

function createRadialGlowTexture(innerHex: string, outerHex = 'rgba(0,0,0,0)'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, innerHex);
  g.addColorStop(0.6, outerHex);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGalaxySpiralTexture(tintHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const base = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.48);
  base.addColorStop(0.0, '#ffffff');
  base.addColorStop(0.18, tintHex);
  base.addColorStop(0.55, `${tintHex}44`);
  base.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = `${tintHex}88`;
  ctx.lineWidth = 3.2;
  for (let arm = 0; arm < 2; arm++) {
    ctx.beginPath();
    for (let i = 0; i < 36; i++) {
      const t = i / 35;
      const angle = arm * Math.PI + t * Math.PI * 2.1;
      const r = 4 + t * 48;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

import {
  buildCompositeSpacecraft,
  createAerospacePalette,
  type AerospacePalette,
} from './spacecraftBuilder';

// ─── Composite Multi-Part 3D Satellite & Probe Models ──────────────────────

export function buildCompositeSatelliteMesh(
  name: string,
  palette?: AerospacePalette,
): THREE.Group {
  return buildCompositeSpacecraft(name, palette);
}

// ─── Regime 1: Earth Orbit & Live SGP4 Satellites ──────────────────────────

export interface BuiltEarthOrbitRegime {
  group: THREE.Group;
  earthMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  earthShaderMat: THREE.ShaderMaterial;
  satGroup: THREE.Group;
  satHandles: Map<number, { mesh: THREE.Group; orbitLine: THREE.Line; hitMesh: THREE.Mesh }>;
  dispose: () => void;
}

export function buildEarthOrbitRegime(satellites: SatelliteTleRecord[]): BuiltEarthOrbitRegime {
  const group = new THREE.Group();
  group.name = 'regime_earth_orbit';

  const texSet = getPlanetTextureSet('earth');
  const earthShaderMat = createEarthDayNightMaterial(texSet);
  earthShaderMat.uniforms.uStarPos.value.set(160, 40, 120);
  earthShaderMat.uniforms.uNightFill.value = 0.22;
  earthShaderMat.uniforms.uNightLightsEnabled.value = 1.0;

  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_SCENE_RADIUS, 64, 48), earthShaderMat);
  earthMesh.name = 'earth_orbit_hero';
  group.add(earthMesh);

  let cloudMesh: THREE.Mesh | undefined;
  if (texSet.cloudsMap) {
    cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_SCENE_RADIUS * 1.016, 56, 40),
      new THREE.MeshStandardMaterial({
        map: texSet.cloudsMap,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        roughness: 0.9,
        envMapIntensity: 0.16,
      }),
    );
    group.add(cloudMesh);
  }

  const atmoMat = createAtmosphereMaterial('#4fa4ff', 0.85);
  atmoMat.uniforms.uStarPos.value.set(160, 40, 120);
  group.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_SCENE_RADIUS * 1.08, 48, 32), atmoMat));

  // Subtle equatorial graticule reference ring
  const eqPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    eqPts.push(new THREE.Vector3(Math.cos(a) * (EARTH_SCENE_RADIUS * 1.03), 0, Math.sin(a) * (EARTH_SCENE_RADIUS * 1.03)));
  }
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(eqPts),
      new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.22 }),
    ),
  );

  // Subtle directional sunlight for composite satellites
  const sunDir = new THREE.DirectionalLight('#fff4dc', 2.4);
  sunDir.position.set(160, 40, 120);
  group.add(sunDir);

  const satGroup = new THREE.Group();
  group.add(satGroup);
  const satHandles = new Map<number, { mesh: THREE.Group; orbitLine: THREE.Line; hitMesh: THREE.Mesh }>();
  const satPalette = createAerospacePalette();

  for (const s of satellites) {
    const upperName = s.name.toUpperCase();
    const isStation = upperName.includes('ISS') || upperName.includes('ZARYA') || upperName.includes('CSS') || upperName.includes('TIANHE');
    const model = buildCompositeSatelliteMesh(s.name, satPalette);
    model.scale.setScalar(isStation ? 1.55 : 0.95);
    model.userData = { satNoradId: s.noradId };

    // Invisible larger hit sphere for smooth pointer picking
    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(isStation ? 1.15 : 0.95, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { satNoradId: s.noradId, objectKind: 'satellite' };
    model.add(hitMesh);

    const orbitMat = new THREE.LineBasicMaterial({
      color: s.group === 'stations' ? '#54c5f8' : s.group === 'science' ? '#e2b24e' : '#94a3b8',
      transparent: true,
      opacity: s.group === 'stations' ? 0.65 : 0.34,
      depthWrite: false,
    });
    const orbitLine = new THREE.Line(new THREE.BufferGeometry(), orbitMat);
    satGroup.add(orbitLine);
    satGroup.add(model);

    satHandles.set(s.noradId, { mesh: model, orbitLine, hitMesh });
  }

  return {
    group,
    earthMesh,
    cloudMesh,
    earthShaderMat,
    satGroup,
    satHandles,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
    },
  };
}

// ─── Deep-Space Probes Layer (attached inside Solar System) ────────────────

export interface BuiltProbesLayer {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; data: SpacecraftVectorRecord; hitMesh: THREE.Mesh }>;
  dispose: () => void;
}

export function buildProbesLayer(probes: SpacecraftVectorRecord[]): BuiltProbesLayer {
  const group = new THREE.Group();
  group.name = 'deep_space_probes';
  const handles = new Map<string, { root: THREE.Group; data: SpacecraftVectorRecord; hitMesh: THREE.Mesh }>();
  const probePalette = createAerospacePalette();

  for (const p of probes) {
    const root = new THREE.Group();
    root.name = `probe_${p.id}`;
    const model = buildCompositeSatelliteMesh(p.name, probePalette);
    model.scale.setScalar(1.45);
    root.add(model);

    const beacon = createComaSprite('#54c5f8', 1.15);
    beacon.material.opacity = 0.52;
    root.add(beacon);

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.0, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { probeId: p.id, objectKind: 'probe' };
    root.add(hitMesh);

    group.add(root);
    handles.set(p.id, { root, data: p, hitMesh });
  }

  return {
    group,
    handles,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });
    },
  };
}

// ─── Regime 3: Real Interstellar Stars (Hipparcos / Gaia coords) ───────────

export interface BuiltInterstellarRegime {
  group: THREE.Group;
  starHandles: Map<string, { root: THREE.Group; data: RealStarRecord; hitMesh: THREE.Mesh; bodyMesh: THREE.Mesh }>;
  dispose: () => void;
}

export function buildInterstellarRegime(stars: RealStarRecord[]): BuiltInterstellarRegime {
  const group = new THREE.Group();
  group.name = 'regime_interstellar';
  const starHandles = new Map<string, { root: THREE.Group; data: RealStarRecord; hitMesh: THREE.Mesh; bodyMesh: THREE.Mesh }>();

  // Concentric light-year reference rings (10, 50, 500, 5000 ly)
  const ringMat = new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.25 });
  for (const r of [18, 36, 56, 78]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
  }

  // Logarithmic radial mapping so 4 ly (Alpha Cen) and 26,670 ly (Sgr A*) are both cleanly navigable
  const mapLyToScene = (ly: number) => (ly < 0.01 ? 0 : 10 + Math.log10(1 + ly * 1.4) * 18.5);

  for (const s of stars) {
    const r = mapLyToScene(s.distanceLy);
    const pos = raDecDistToCartesian(s.raDeg, s.decDeg, r);
    const hex = s.id === 'sgr-a-star' ? '#ff9d3b' : tempToBlackbodyHex(s.tempK);

    const root = new THREE.Group();
    root.position.set(pos.x, pos.y, pos.z);

    const size = s.id === 'sgr-a-star' ? 2.4 : Math.max(0.55, Math.min(2.1, 0.72 + Math.log10(Math.max(1, s.luminositySolar)) * 0.26));
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size, 20, 14),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(hex) }),
    );
    root.add(mesh);

    const glowTex = createRadialGlowTexture(hex);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.9,
      }),
    );
    sprite.scale.set(size * 5.2, size * 5.2, 1);
    root.add(sprite);

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(2.2, size * 1.8), 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { starId: s.id, objectKind: 'star' };
    root.add(hitMesh);

    group.add(root);
    starHandles.set(s.id, { root, data: s, hitMesh, bodyMesh: mesh });
  }

  return {
    group,
    starHandles,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
        } else if (obj instanceof THREE.Sprite) {
          obj.material.map?.dispose();
          obj.material.dispose();
        }
      });
    },
  };
}

// ─── Regime 4: 14,000-Star Barred-Spiral Milky Way ─────────────────────────

export interface BuiltMilkyWayRegime {
  group: THREE.Group;
  diskGroup: THREE.Group;
  points: THREE.Points;
  coreSprites: THREE.Sprite[];
  landmarkHandles: Map<string, { root: THREE.Group; data: MilkyWayLandmarkRecord; hitMesh: THREE.Mesh }>;
  dispose: () => void;
}

export function buildMilkyWayRegime(landmarks: MilkyWayLandmarkRecord[] = []): BuiltMilkyWayRegime {
  const group = new THREE.Group();
  group.name = 'regime_galactic';

  const diskGroup = new THREE.Group();
  diskGroup.name = 'galactic_disk';
  group.add(diskGroup);

  const count = 72000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const coreCol = new THREE.Color('#ffdfa0');
  const bulgeWarm = new THREE.Color('#f7b267');
  const armBlue = new THREE.Color('#7eb6ff');
  const obWhite = new THREE.Color('#e0f2fe');
  const h2Pink = new THREE.Color('#f472b6');
  const dustAmber = new THREE.Color('#c8945a');
  const tmpCol = new THREE.Color();

  const arms = 4;
  const maxR = 72;
  const hash = (i: number, salt: number) => {
    const s = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };

  for (let i = 0; i < count; i++) {
    const h1 = hash(i, 1);
    const h2 = hash(i, 2);
    const h3 = hash(i, 3);
    const h4 = hash(i, 4);
    const h5 = hash(i, 5);

    if (i < count * 0.22) {
      // Dense glowing galactic bar & nuclear bulge rotated along ~28° bar angle
      const r = Math.pow(h1, 1.9) * 18.5;
      const theta = h2 * Math.PI * 2;
      const bx = Math.cos(theta) * r * 1.56;
      const bz = Math.sin(theta) * r * 0.7;
      const barAng = 0.48;
      positions[i * 3] = bx * Math.cos(barAng) - bz * Math.sin(barAng);
      positions[i * 3 + 1] = (h3 - 0.5) * 7.8 * Math.exp(-r / 8.5);
      positions[i * 3 + 2] = bx * Math.sin(barAng) + bz * Math.cos(barAng);
      tmpCol.copy(coreCol).lerp(bulgeWarm, h4 * 0.65);
    } else if (i < count * 0.78) {
      // 4 grand-design logarithmic spiral arms with clumpy OB associations & H-II knots
      const armIdx = i % arms;
      const radius = 5.0 + Math.pow(h1, 0.78) * (maxR - 5.0);
      const spinAngle = radius * 0.104;
      const baseAngle = (armIdx / arms) * Math.PI * 2;
      const clump = Math.sin(radius * 0.75 + armIdx * 1.7) * 0.08;
      const scatter = (h2 - 0.5) * (0.28 + (radius / maxR) * 0.46) + clump;
      const yThickness = (h3 - 0.5) * 3.4 * Math.exp(-radius / 40);

      positions[i * 3] = Math.cos(baseAngle + spinAngle + scatter) * radius;
      positions[i * 3 + 1] = yThickness;
      positions[i * 3 + 2] = Math.sin(baseAngle + spinAngle + scatter) * radius;

      const t = radius / maxR;
      tmpCol.copy(coreCol).lerp(armBlue, Math.min(1, t * 1.42));
      if (h4 > 0.91 && t > 0.14) tmpCol.lerp(h2Pink, 0.85);
      else if (h5 > 0.84) tmpCol.lerp(obWhite, 0.75);
    } else if (i < count * 0.85) {
      // Orion–Cygnus Local Spur bridging Sagittarius & Perseus arms near Sol [16.2, 0.4, 14.0]
      const u = h1;
      const sx = 9.0 + u * 22.0;
      const sz = 19.5 - u * 18.0;
      const spread = (h2 - 0.5) * 4.4;
      positions[i * 3] = sx + spread * 0.7;
      positions[i * 3 + 1] = (h3 - 0.5) * 1.8;
      positions[i * 3 + 2] = sz + spread * 0.7;
      tmpCol.copy(armBlue).lerp(h4 > 0.82 ? h2Pink : obWhite, 0.55);
    } else {
      // Diffuse disk + faint spherical Galactic Halo population
      const isHalo = h5 > 0.76;
      const radius = Math.pow(h1, isHalo ? 0.68 : 0.54) * maxR * (isHalo ? 0.92 : 0.98);
      const th = h2 * Math.PI * 2;
      if (isHalo) {
        const ph = Math.acos(2 * h3 - 1);
        positions[i * 3] = radius * Math.sin(ph) * Math.cos(th);
        positions[i * 3 + 1] = radius * Math.cos(ph) * 0.52;
        positions[i * 3 + 2] = radius * Math.sin(ph) * Math.sin(th);
        tmpCol.copy(bulgeWarm).lerp(coreCol, 0.5);
      } else {
        positions[i * 3] = Math.cos(th) * radius;
        positions[i * 3 + 1] = (h3 - 0.5) * 5.8 * Math.exp(-radius / 44);
        positions[i * 3 + 2] = Math.sin(th) * radius;
        tmpCol.copy(dustAmber).lerp(armBlue, (radius / maxR) * 0.7);
      }
    }

    const bright = 0.42 + h4 * 0.58;
    colors[i * 3] = tmpCol.r * bright;
    colors[i * 3 + 1] = tmpCol.g * bright;
    colors[i * 3 + 2] = tmpCol.b * bright;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const glowTex = createRadialGlowTexture('#ffffff');
  const mat = new THREE.PointsMaterial({
    size: 1.25,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  diskGroup.add(points);

  // Inner-arm dark molecular dust lanes for authentic deep-sky spiral contrast
  const dustCount = 4200;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const armIdx = i % arms;
    const radius = 8.0 + Math.pow(hash(i + 70000, 1), 0.78) * 54.0;
    const spinAngle = radius * 0.104 - 0.18;
    const baseAngle = (armIdx / arms) * Math.PI * 2;
    const scatter = (hash(i + 70000, 2) - 0.5) * 0.16;
    dustPos[i * 3] = Math.cos(baseAngle + spinAngle + scatter) * radius;
    dustPos[i * 3 + 1] = (hash(i + 70000, 3) - 0.5) * 1.1;
    dustPos[i * 3 + 2] = Math.sin(baseAngle + spinAngle + scatter) * radius;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  diskGroup.add(
    new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        size: 3.6,
        map: glowTex,
        color: '#1b110d',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    ),
  );

  // Subtle concentric galactocentric distance rings (10k, 25k, 50k ly)
  const mwRingMat = new THREE.LineBasicMaterial({ color: '#64748b', transparent: true, opacity: 0.2 });
  for (const rad of [21.5, 42, 62]) {
    const rPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      rPts.push(new THREE.Vector3(Math.cos(a) * rad, 0, Math.sin(a) * rad));
    }
    diskGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rPts), mwRingMat));
  }

  // Sagittarius A* central glow sprite + wider golden bar haze
  const coreSprite = createComaSprite('#ffcf7d', 24);
  const barGlow = createComaSprite('#c8945a', 38);
  barGlow.material.opacity = 0.3;
  diskGroup.add(barGlow, coreSprite);

  // Real Milky Way Multi-System, Cluster, Nebula & Compact Object Landmarks
  const landmarkHandles = new Map<string, { root: THREE.Group; data: MilkyWayLandmarkRecord; hitMesh: THREE.Mesh }>();
  const ringGeo = new THREE.TorusGeometry(1.45, 0.08, 8, 32);

  for (const lm of landmarks) {
    const root = new THREE.Group();
    root.name = `mw_${lm.id}`;
    root.position.set(lm.scenePos[0], lm.scenePos[1], lm.scenePos[2]);

    const beaconSize =
      lm.id === 'mw-sgr-a'
        ? 3.4
        : lm.kind === 'nebula'
          ? 5.0
          : lm.kind === 'globular-cluster'
            ? 4.4
            : lm.kind === 'open-cluster'
              ? 3.6
              : 2.5;
    const beacon = createComaSprite(lm.color, beaconSize);
    root.add(beacon);

    if (lm.kind === 'system') {
      const markerRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: lm.color,
          transparent: true,
          opacity: lm.starSystemId ? 0.92 : 0.62,
        }),
      );
      markerRing.rotation.x = Math.PI / 2;
      if (lm.id === 'mw-sol') markerRing.scale.setScalar(1.45);
      root.add(markerRing);
    } else if (lm.kind === 'globular-cluster' || lm.kind === 'open-cluster' || lm.kind === 'nebula') {
      // Multi-star / ionized knot swarm around every cluster & nebula landmark
      const cCount = lm.kind === 'globular-cluster' ? 68 : lm.kind === 'open-cluster' ? 36 : 28;
      const cPos = new Float32Array(cCount * 3);
      for (let k = 0; k < cCount; k++) {
        const spread = lm.kind === 'globular-cluster' ? 2.2 : lm.kind === 'nebula' ? 2.4 : 1.7;
        const rr = Math.pow(hash(k + lm.distanceLy + lm.scenePos[0] * 13, 11), 0.72) * spread;
        const th = hash(k + lm.distanceLy + lm.scenePos[2] * 7, 12) * Math.PI * 2;
        const ph = Math.acos(2 * hash(k + lm.distanceLy, 13) - 1);
        cPos[k * 3] = rr * Math.sin(ph) * Math.cos(th);
        cPos[k * 3 + 1] = rr * Math.cos(ph) * (lm.kind === 'nebula' ? 0.55 : 1.0);
        cPos[k * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      root.add(
        new THREE.Points(
          cGeo,
          new THREE.PointsMaterial({
            color: lm.color,
            map: glowTex,
            size: lm.kind === 'nebula' ? 0.95 : 0.5,
            transparent: true,
            opacity: lm.kind === 'nebula' ? 0.68 : 0.92,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        ),
      );
    }

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { mwLandmarkId: lm.id, objectKind: 'mw-landmark' };
    root.add(hitMesh);

    diskGroup.add(root);
    landmarkHandles.set(lm.id, { root, data: lm, hitMesh });
  }

  return {
    group,
    diskGroup,
    points,
    coreSprites: [barGlow, coreSprite],
    landmarkHandles,
    dispose: () => {
      ringGeo.dispose();
      glowTex.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });
    },
  };
}

// ─── Regime 5: Real Messier/NGC Galaxies & Laniakea Filaments ──────────────

export interface BuiltExtragalacticRegime {
  group: THREE.Group;
  galaxyHandles: Map<string, { root: THREE.Group; data: RealGalaxyRecord; hitMesh: THREE.Mesh }>;
  dispose: () => void;
}

export function buildExtragalacticRegime(galaxies: RealGalaxyRecord[]): BuiltExtragalacticRegime {
  const group = new THREE.Group();
  group.name = 'regime_extragalactic';
  const galaxyHandles = new Map<string, { root: THREE.Group; data: RealGalaxyRecord; hitMesh: THREE.Mesh }>();

  // Log-radial mapping so Milky Way -> Andromeda (2.5 Mly) -> Virgo (53 Mly) -> Laniakea (221 Mly) -> GN-z11 (32 Gly) fit harmoniously
  const mapMlyToScene = (mly: number) => (mly < 0.05 ? 0 : 8 + Math.log10(1 + mly * 0.85) * 20.5);

  const posMap = new Map<string, THREE.Vector3>();

  for (const g of galaxies) {
    const r = mapMlyToScene(g.distanceMly);
    const p = raDecDistToCartesian(g.raDeg, g.decDeg, r);
    const pos = new THREE.Vector3(p.x, p.y, p.z);
    posMap.set(g.id, pos);

    const root = new THREE.Group();
    root.position.copy(pos);

    const isCluster = g.morphType.includes('Cluster') || g.morphType.includes('Supercluster');
    const spriteScale = isCluster ? 10.5 : g.id === 'milky-way' || g.id === 'andromeda' ? 8.2 : 5.4;
    const tex = isCluster ? createRadialGlowTexture(g.color) : createGalaxySpiralTexture(g.color);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.94,
      }),
    );
    sprite.scale.set(spriteScale, spriteScale, 1);
    root.add(sprite);

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(spriteScale * 0.45, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { galaxyId: g.id, objectKind: 'galaxy' };
    root.add(hitMesh);

    group.add(root);
    galaxyHandles.set(g.id, { root, data: g, hitMesh });
  }

  // Laniakea Cosmic Web glowing filament connections
  const filamentEdges: Array<[string, string]> = [
    ['milky-way', 'andromeda'],
    ['milky-way', 'm33'],
    ['milky-way', 'lmc'],
    ['milky-way', 'centaurus-a'],
    ['milky-way', 'm81'],
    ['m81', 'm82'],
    ['andromeda', 'm87'],
    ['m87', 'm49'],
    ['m87', 'm104'],
    ['m87', 'm51'],
    ['m51', 'm101'],
    ['m87', 'great-attractor'],
    ['centaurus-a', 'great-attractor'],
    ['great-attractor', 'shapley-core'],
    ['great-attractor', 'coma-cluster'],
    ['m87', 'coma-cluster'],
    ['coma-cluster', 'perseus-cluster'],
    ['ngc-1300', 'perseus-cluster'],
    ['coma-cluster', '3c-273'],
  ];

  const linePts: THREE.Vector3[] = [];
  for (const [a, b] of filamentEdges) {
    const pa = posMap.get(a);
    const pb = posMap.get(b);
    if (pa && pb) linePts.push(pa, pb);
  }
  const filGeo = new THREE.BufferGeometry().setFromPoints(linePts);
  const filMat = new THREE.LineBasicMaterial({
    color: '#60a5fa',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  group.add(new THREE.LineSegments(filGeo, filMat));

  return {
    group,
    galaxyHandles,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
        } else if (obj instanceof THREE.Sprite) {
          obj.material.map?.dispose();
          obj.material.dispose();
        }
      });
    },
  };
}

// ─── Regime 6: Observable Universe & Procedural Planck CMB Horizon ─────────

export interface BuiltCmbHorizonRegime {
  group: THREE.Group;
  dispose: () => void;
}

export function buildCmbHorizonRegime(): BuiltCmbHorizonRegime {
  const group = new THREE.Group();
  group.name = 'regime_cosmic_web';

  // Procedural Planck-style Mollweide CMB anisotropy sphere (fast 192x96 for instant startup)
  const w = 192;
  const h = 96;
  const data = new Uint8Array(w * h * 4);
  const hash = (x: number, y: number, z: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const vnoise = (x: number, y: number, z: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    return lerp(
      lerp(lerp(hash(ix, iy, iz), hash(ix + 1, iy, iz), ux), lerp(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), ux), uy),
      lerp(lerp(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), ux), lerp(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), ux), uy),
      uz,
    );
  };
  const fbm = (x: number, y: number, z: number) =>
    vnoise(x, y, z) * 0.5 + vnoise(x * 2.1, y * 2.1, z * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3, z * 4.3) * 0.14 + vnoise(x * 8.5, y * 8.5, z * 8.5) * 0.08;

  for (let y = 0; y < h; y++) {
    const lat = (y / (h - 1) - 0.5) * Math.PI;
    for (let x = 0; x < w; x++) {
      const lon = (x / w) * Math.PI * 2;
      const sx = Math.cos(lat) * Math.cos(lon) * 6.5;
      const sy = Math.sin(lat) * 6.5;
      const sz = Math.cos(lat) * Math.sin(lon) * 6.5;
      const val = fbm(sx, sy, sz);
      // Planck color ramp: deep blue -> cyan -> warm yellow -> orange-red
      let r = 0, g = 0, b = 0;
      if (val < 0.45) {
        const t = val / 0.45;
        r = 18 + t * 44; g = 46 + t * 124; b = 140 + t * 88;
      } else if (val < 0.62) {
        const t = (val - 0.45) / 0.17;
        r = 62 + t * 180; g = 170 + t * 50; b = 228 - t * 140;
      } else {
        const t = (val - 0.62) / 0.38;
        r = 242 - t * 35; g = 220 - t * 145; b = 88 - t * 65;
      }
      const idx = (y * w + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }
  const cmbTex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  cmbTex.magFilter = THREE.LinearFilter;
  cmbTex.minFilter = THREE.LinearFilter;
  cmbTex.wrapS = THREE.RepeatWrapping;
  cmbTex.colorSpace = THREE.SRGBColorSpace;
  cmbTex.needsUpdate = true;

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(98, 64, 48),
    new THREE.MeshBasicMaterial({
      map: cmbTex,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  group.add(sphere);

  // Cosmological redshift concentric rings (z = 1, z = 3, z = 10.6, z = 1100 CMB)
  const ringDefs = [
    { r: 30, col: '#38bdf8' },
    { r: 52, col: '#818cf8' },
    { r: 74, col: '#f472b6' },
    { r: 94, col: '#fbbf24' },
  ];
  for (const def of ringDefs) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * def.r, 0, Math.sin(a) * def.r));
    }
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: def.col, transparent: true, opacity: 0.35 }),
      ),
    );
  }

  return {
    group,
    dispose: () => {
      cmbTex.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}
