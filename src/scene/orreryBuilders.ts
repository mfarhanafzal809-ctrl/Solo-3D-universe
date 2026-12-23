import * as THREE from 'three';
import type { CelestialBodyData, OrbitScaleMode, StarSystemData } from '../data/starSystems';
import { sampleOrbitPath } from '../simulation/orbitalMechanics';
import {
  createAsteroidMaterial,
  createAtmosphereMaterial,
  createBrassMaterial,
  createComaSprite,
  createCometTailMaterial,
  createCoronaSprite,
  createEarthDayNightMaterial,
  createSaturnRingMaterial,
  createStarMaterial,
  createTitaniumMaterial,
  getPlanetTextureSet,
} from './proceduralAssets';

export interface BuiltMoon {
  spec: NonNullable<CelestialBodyData['moons']>[number];
  pivot: THREE.Group;
  mesh: THREE.Mesh;
}

export interface BuiltCometTail {
  group: THREE.Group;
  ionMat: THREE.ShaderMaterial;
  dustMat: THREE.ShaderMaterial;
  coma: THREE.Sprite;
}

export interface BuiltBody {
  data: CelestialBodyData;
  rootGroup: THREE.Group;
  visualGroup: THREE.Group;
  tiltGroup: THREE.Group;
  spinMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  atmosphereMat?: THREE.ShaderMaterial;
  earthShaderMat?: THREE.ShaderMaterial;
  ringShadowMat?: THREE.ShaderMaterial;
  axisHardware?: THREE.Group;
  cometTail?: BuiltCometTail;
  moonsGroup?: THREE.Group;
  starMat?: THREE.ShaderMaterial;
  orbitLine?: THREE.Line;
  orbitMat?: THREE.LineBasicMaterial;
  moons: BuiltMoon[];
  focusRing?: THREE.Mesh;
}

export interface BuiltOrrerySystem {
  group: THREE.Group;
  frameGroup: THREE.Group;
  habitableZoneGroup: THREE.Group;
  asteroidBelt?: THREE.InstancedMesh;
  trojanGroup?: THREE.Group;
  eclipticGrid: THREE.Group;
  compareLine: THREE.Line;
  compareLineMat: THREE.LineDashedMaterial;
  bodies: Map<string, BuiltBody>;
  starLight: THREE.PointLight;
  dispose: () => void;
}

// ─── Grounded Armillary Pedestal & Meridian Frame ──────────────────────────

export function buildOrreryFrame(maxOrbitR: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'orrery_frame';
  const brass = createBrassMaterial();
  const titanium = createTitaniumMaterial();

  const outerR = maxOrbitR + 7.5;
  const bezelY = -0.18;

  // Minimal floating astronomical ecliptic azimuth bezel (zero pedestal, zero pole touching the Sun)
  const bezelGeo = new THREE.TorusGeometry(outerR, 0.16, 12, 160);
  const bezel = new THREE.Mesh(bezelGeo, brass);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.y = bezelY;
  group.add(bezel);

  // 72 ecliptic longitude degree ticks along the compass ring
  const tickGeo = new THREE.BoxGeometry(0.11, 0.08, 0.72);
  const majorTickGeo = new THREE.BoxGeometry(0.2, 0.12, 1.5);
  const ticks = new THREE.InstancedMesh(tickGeo, titanium, 72);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const rad = outerR - (isMajor ? 0.5 : 0.22);
    dummy.position.set(Math.cos(angle) * rad, bezelY + 0.08, Math.sin(angle) * rad);
    dummy.rotation.set(0, -angle + Math.PI / 2, 0);
    dummy.scale.set(isMajor ? 1.4 : 1, isMajor ? 1.2 : 1, isMajor ? 1.4 : 1);
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  group.add(ticks);

  // Cardinal equinox / solstice pointers
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ptr = new THREE.Mesh(majorTickGeo, brass);
    ptr.position.set(Math.cos(a) * (outerR + 0.35), bezelY + 0.08, Math.sin(a) * (outerR + 0.35));
    ptr.rotation.y = -a + Math.PI / 2;
    group.add(ptr);
  }

  return group;
}

// ─── Polar AU Ecliptic Coordinate Grid ─────────────────────────────────────

export function buildEclipticGrid(maxRadius: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ecliptic_grid';

  const lineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#64748b'),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });

  // 5 concentric reference circles
  const ringCount = 5;
  for (let i = 1; i <= ringCount; i++) {
    const r = (i / ringCount) * (maxRadius + 2);
    const pts: THREE.Vector3[] = [];
    const segs = 128;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, -0.08, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    group.add(new THREE.Line(geo, lineMat));
  }

  // 12 radial 30° azimuth lines (vernier / RA ecliptic longitudes)
  const radialPts: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rIn = 6.2;
    const rOut = maxRadius + 2;
    radialPts.push(new THREE.Vector3(Math.cos(a) * rIn, -0.08, Math.sin(a) * rIn));
    radialPts.push(new THREE.Vector3(Math.cos(a) * rOut, -0.08, Math.sin(a) * rOut));
  }
  const radGeo = new THREE.BufferGeometry().setFromPoints(radialPts);
  group.add(new THREE.LineSegments(radGeo, lineMat));

  return group;
}

// ─── Habitable Goldilocks Zone Band ────────────────────────────────────────

function buildHabitableZone(innerR: number, outerR: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'habitable_zone';

  const bandGeo = new THREE.RingGeometry(innerR, outerR, 128);
  const bandMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#22c55e'),
    transparent: true,
    opacity: 0.085,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.rotation.x = -Math.PI / 2;
  band.position.y = -0.14;
  group.add(band);

  for (const r of [innerR, outerR]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, -0.11, Math.sin(a) * r));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const m = new THREE.LineBasicMaterial({
      color: new THREE.Color('#4ade80'),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    group.add(new THREE.Line(g, m));
  }

  return group;
}

// ─── Instanced Asteroid Belt ───────────────────────────────────────────────

function buildAsteroidBelt(innerR: number, outerR: number, count: number, tiltDeg: number): THREE.InstancedMesh {
  const geo = new THREE.DodecahedronGeometry(0.16, 0);
  // Subtle vertex perturbation so every boulder reads as natural jagged space rock
  const posAttr = geo.getAttribute('position');
  for (let vi = 0; vi < posAttr.count; vi++) {
    const x = posAttr.getX(vi);
    const y = posAttr.getY(vi);
    const z = posAttr.getZ(vi);
    const h = Math.sin(x * 19.3 + y * 31.7 + z * 43.1) * 43758.5453;
    const f = 0.8 + (h - Math.floor(h)) * 0.44;
    posAttr.setXYZ(vi, x * f, y * f, z * f);
  }
  geo.computeVertexNormals();

  const mat = createAsteroidMaterial();
  const belt = new THREE.InstancedMesh(geo, mat, count);
  belt.name = 'asteroid_belt';
  belt.rotation.z = THREE.MathUtils.degToRad(tiltDeg);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  // Realistic asteroid taxonomy: C-type dark charcoal, S-type rocky ochre, M-type metallic grey
  const tintPalette = [
    '#5c5652',
    '#6e665f',
    '#8f867b',
    '#a89b89',
    '#7a736b',
    '#b5a694',
    '#9ca3af',
    '#69635d',
  ];

  for (let i = 0; i < count; i++) {
    const h1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
    const h2 = Math.sin(i * 78.233 + 3.45) * 43758.5453;
    const h3 = Math.sin(i * 45.164 + 7.89) * 43758.5453;
    const h4 = Math.sin(i * 93.989 + 2.11) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const r2 = h2 - Math.floor(h2);
    const r3 = h3 - Math.floor(h3);
    const r4 = h4 - Math.floor(h4);

    // Gaussian-like concentration near core belt (Kirkwood-inspired density)
    const radialBlend = (r1 + r4) * 0.5;
    const radius = innerR + (outerR - innerR) * radialBlend;
    const theta = r2 * Math.PI * 2;
    const yOff = (r3 - 0.5) * 2.8 * (0.4 + 0.6 * Math.abs(radialBlend - 0.5) * 2);
    const sc = 0.42 + Math.pow(r3, 2.3) * 1.65;

    dummy.position.set(Math.cos(theta) * radius, yOff, Math.sin(theta) * radius);
    dummy.rotation.set(r1 * Math.PI * 2, r2 * Math.PI * 2, r3 * Math.PI * 2);
    dummy.scale.set(sc * (0.9 + r4 * 0.55), sc * (0.65 + r1 * 0.45), sc * (0.8 + r2 * 0.5));
    dummy.updateMatrix();
    belt.setMatrixAt(i, dummy.matrix);

    color.set(tintPalette[i % tintPalette.length]);
    belt.setColorAt(i, color);
  }
  belt.instanceMatrix.needsUpdate = true;
  if (belt.instanceColor) belt.instanceColor.needsUpdate = true;
  return belt;
}

function buildJupiterTrojans(jupiterOrbitR: number, perSwarm = 220): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'jupiter_trojans';
  const geo = new THREE.DodecahedronGeometry(0.15, 0);
  const mat = createAsteroidMaterial();
  const total = perSwarm * 2;
  const mesh = new THREE.InstancedMesh(geo, mat, total);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const palette = ['#645c55', '#87786a', '#57524c', '#a39586'];

  for (let s = 0; s < 2; s++) {
    const centerAngle = s === 0 ? Math.PI / 3 : -Math.PI / 3; // L4 Greek (+60°) & L5 Trojan (-60°)
    for (let i = 0; i < perSwarm; i++) {
      const idx = s * perSwarm + i;
      const h1 = Math.sin(idx * 17.31 + 0.7) * 43758.5453;
      const h2 = Math.sin(idx * 61.17 + 4.1) * 43758.5453;
      const h3 = Math.sin(idx * 37.91 + 9.2) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const r2 = h2 - Math.floor(h2);
      const r3 = h3 - Math.floor(h3);

      const angleSpread = (r1 + r2 - 1.0) * 0.42;
      const radSpread = (r2 - 0.5) * 4.8;
      const ySpread = (r3 - 0.5) * 3.4;
      const r = jupiterOrbitR + radSpread;
      const a = centerAngle + angleSpread;
      const sc = 0.48 + Math.pow(r3, 2.0) * 1.1;

      dummy.position.set(Math.cos(a) * r, ySpread, Math.sin(a) * r);
      dummy.rotation.set(r1 * Math.PI, r2 * Math.PI, r3 * Math.PI);
      dummy.scale.set(sc * 1.2, sc * 0.85, sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      col.set(palette[idx % palette.length]);
      mesh.setColorAt(idx, col);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  grp.add(mesh);
  return grp;
}

// ─── Comet Twin Tail (Ion + Dust + Coma) ───────────────────────────────────

function buildCometTail(): BuiltCometTail {
  const group = new THREE.Group();
  group.name = 'comet_tail_group';

  // Straight cyan ion tail fanning gently from nucleus (z=0) outward along +Z anti-solar vector
  const ionGeo = new THREE.CylinderGeometry(0.22, 0.95, 13.0, 32, 1, true);
  ionGeo.rotateX(-Math.PI / 2);
  ionGeo.translate(0, 0, 6.5);
  const ionMat = createCometTailMaterial('#56ccf2', 0.65);
  const ionMesh = new THREE.Mesh(ionGeo, ionMat);
  group.add(ionMesh);

  // Wider slightly angled pale-amber dust tail
  const dustGeo = new THREE.CylinderGeometry(0.32, 1.85, 9.6, 32, 1, true);
  dustGeo.rotateX(-Math.PI / 2);
  dustGeo.translate(0, 0, 4.8);
  const dustMat = createCometTailMaterial('#f3dcb0', 0.36);
  const dustMesh = new THREE.Mesh(dustGeo, dustMat);
  dustMesh.rotation.y = 0.14;
  group.add(dustMesh);

  const coma = createComaSprite('#88e5ff', 2.25);
  group.add(coma);

  return { group, ionMat, dustMat, coma };
}

// ─── Single Celestial Body Builder ─────────────────────────────────────────

function buildBody(
  body: CelestialBodyData,
  system: StarSystemData,
  initialJd: number,
  scaleMode: OrbitScaleMode,
): BuiltBody {
  const rootGroup = new THREE.Group();
  rootGroup.name = `body_${body.id}`;
  rootGroup.userData = { bodyId: body.id };

  const visualGroup = new THREE.Group();
  rootGroup.add(visualGroup);

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = THREE.MathUtils.degToRad(body.axialTiltDeg);
  visualGroup.add(tiltGroup);

  let spinMesh: THREE.Mesh;
  let cloudMesh: THREE.Mesh | undefined;
  let atmosphereMat: THREE.ShaderMaterial | undefined;
  let earthShaderMat: THREE.ShaderMaterial | undefined;
  let ringShadowMat: THREE.ShaderMaterial | undefined;
  let axisHardware: THREE.Group | undefined;
  let cometTail: BuiltCometTail | undefined;
  let moonsGroup: THREE.Group | undefined;
  let starMat: THREE.ShaderMaterial | undefined;
  const moons: BuiltMoon[] = [];

  if (body.kind === 'star') {
    starMat = createStarMaterial(system.starColorCore, system.starColorMid, system.starColorRim);
    const geo = new THREE.SphereGeometry(body.sceneRadius, 64, 48);
    spinMesh = new THREE.Mesh(geo, starMat);
    spinMesh.userData = { bodyId: body.id };
    tiltGroup.add(spinMesh);

    const corona1 = createCoronaSprite(system.coronaColor, body.sceneRadius * 4.4);
    const corona2 = createCoronaSprite(system.starColorMid, body.sceneRadius * 2.55);
    visualGroup.add(corona1);
    visualGroup.add(corona2);
  } else {
    const texSet = body.texture ? getPlanetTextureSet(body.texture) : undefined;
    const geo = new THREE.SphereGeometry(
      body.sceneRadius,
      body.kind === 'comet' ? 32 : 64,
      body.kind === 'comet' ? 24 : 48,
    );

    if (body.id === 'earth' && texSet && texSet.nightLightsMap) {
      earthShaderMat = createEarthDayNightMaterial(texSet);
      spinMesh = new THREE.Mesh(geo, earthShaderMat);
    } else if (texSet) {
      const matParams: THREE.MeshStandardMaterialParameters = {
        map: texSet.map,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: body.kind === 'comet' ? 0.12 : 0.2,
      };
      if (texSet.roughnessMap) matParams.roughnessMap = texSet.roughnessMap;
      if (texSet.normalMap) {
        matParams.normalMap = texSet.normalMap;
        matParams.normalScale = new THREE.Vector2(0.85, 0.85);
      }
      if (texSet.emissiveMap) {
        matParams.emissive = new THREE.Color('#ff6e24');
        matParams.emissiveMap = texSet.emissiveMap;
        matParams.emissiveIntensity = 1.45;
      }
      spinMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matParams));
    } else {
      spinMesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(body.color),
          roughness: 0.86,
          metalness: 0.06,
          envMapIntensity: 0.2,
        }),
      );
    }

    // Irregular elongated shape for comet nucleus
    if (body.kind === 'comet') {
      spinMesh.scale.set(1.32, 0.78, 0.86);
    }
    spinMesh.userData = { bodyId: body.id };
    tiltGroup.add(spinMesh);

    // Optional cloud layer
    if (body.hasClouds && texSet?.cloudsMap) {
      const cGeo = new THREE.SphereGeometry(body.sceneRadius * 1.018, 56, 40);
      const cMat = new THREE.MeshStandardMaterial({
        map: texSet.cloudsMap,
        transparent: true,
        opacity: body.id === 'earth' ? 0.92 : 0.82,
        depthWrite: false,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.14,
      });
      cloudMesh = new THREE.Mesh(cGeo, cMat);
      tiltGroup.add(cloudMesh);
    }

    // Sun-weighted Rayleigh atmospheric limb halo
    if (body.atmosphereColor) {
      const aGeo = new THREE.SphereGeometry(body.sceneRadius * 1.095, 48, 32);
      atmosphereMat = createAtmosphereMaterial(
        body.atmosphereColor,
        body.atmosphereIntensity ?? 0.6,
      );
      tiltGroup.add(new THREE.Mesh(aGeo, atmosphereMat));
    }

    // Axial pole brass pin
    if (body.kind !== 'comet') {
      axisHardware = new THREE.Group();
      const pinLen = body.sceneRadius * 2.52;
      const pinGeo = new THREE.CylinderGeometry(0.018, 0.018, pinLen, 8);
      const pinMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#e2b24e'),
        transparent: true,
        opacity: 0.58,
      });
      axisHardware.add(new THREE.Mesh(pinGeo, pinMat));
      tiltGroup.add(axisHardware);
    }

    // Planetary rings with analytical planet-sphere shadow shader
    if (body.rings) {
      const rIn = body.sceneRadius * body.rings.innerScale;
      const rOut = body.sceneRadius * body.rings.outerScale;
      const rGeo = new THREE.RingGeometry(rIn, rOut, 128);
      ringShadowMat = createSaturnRingMaterial(body.rings, body.sceneRadius, rIn, rOut);
      const ringMesh = new THREE.Mesh(rGeo, ringShadowMat);
      ringMesh.rotation.x = Math.PI / 2;
      tiltGroup.add(ringMesh);
    }

    // Comet twin tail + glowing coma
    if (body.kind === 'comet') {
      cometTail = buildCometTail();
      rootGroup.add(cometTail.group);
    }

    // Orbiting moons
    if (body.moons && body.moons.length > 0) {
      moonsGroup = new THREE.Group();
      visualGroup.add(moonsGroup);
      for (const mSpec of body.moons) {
        const pivot = new THREE.Group();
        pivot.rotation.z = THREE.MathUtils.degToRad(mSpec.inclinationDeg);

        const mPts: THREE.Vector3[] = [];
        for (let s = 0; s <= 64; s++) {
          const a = (s / 64) * Math.PI * 2;
          mPts.push(new THREE.Vector3(Math.cos(a) * mSpec.orbitRadius, 0, Math.sin(a) * mSpec.orbitRadius));
        }
        const mOrbitGeo = new THREE.BufferGeometry().setFromPoints(mPts);
        const mOrbitMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(mSpec.color),
          transparent: true,
          opacity: 0.25,
          depthWrite: false,
        });
        pivot.add(new THREE.Line(mOrbitGeo, mOrbitMat));

        const mGeo = new THREE.SphereGeometry(mSpec.radius, 24, 18);
        const mMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(mSpec.color),
          roughness: 0.9,
          metalness: 0.04,
          envMapIntensity: 0.16,
        });
        const mMesh = new THREE.Mesh(mGeo, mMat);
        pivot.add(mMesh);
        moonsGroup.add(pivot);
        moons.push({ spec: mSpec, pivot, mesh: mMesh });
      }
    }
  }

  // Subtle highlight halo around focused body
  const fGeo = new THREE.RingGeometry(body.sceneRadius * 1.42, body.sceneRadius * 1.45, 72);
  const fMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(body.accentColor),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const focusRing = new THREE.Mesh(fGeo, fMat);
  focusRing.rotation.x = Math.PI / 2;
  focusRing.visible = false;
  visualGroup.add(focusRing);

  // Heliocentric orbit path line
  let orbitLine: THREE.Line | undefined;
  let orbitMat: THREE.LineBasicMaterial | undefined;
  if (body.kind !== 'star') {
    const rawPts = sampleOrbitPath(body, initialJd, scaleMode, 180);
    const pts = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const oGeo = new THREE.BufferGeometry().setFromPoints(pts);
    orbitMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(body.kind === 'comet' ? '#38bdf8' : body.accentColor),
      transparent: true,
      opacity: body.habitable ? 0.56 : body.kind === 'comet' ? 0.42 : 0.34,
      depthWrite: false,
    });
    orbitLine = new THREE.Line(oGeo, orbitMat);
    orbitLine.name = `orbit_${body.id}`;
  }

  return {
    data: body,
    rootGroup,
    visualGroup,
    tiltGroup,
    spinMesh,
    cloudMesh,
    atmosphereMat,
    earthShaderMat,
    ringShadowMat,
    axisHardware,
    cometTail,
    moonsGroup,
    starMat,
    orbitLine,
    orbitMat,
    moons,
    focusRing,
  };
}

// ─── Complete Star System Builder ──────────────────────────────────────────

export function buildOrrerySystem(
  system: StarSystemData,
  initialJd: number,
  scaleMode: OrbitScaleMode = 'orrery',
): BuiltOrrerySystem {
  const group = new THREE.Group();
  group.name = `system_${system.id}`;

  const frameGroup = buildOrreryFrame(system.maxOrbitSceneRadius);
  group.add(frameGroup);

  const eclipticGrid = buildEclipticGrid(system.maxOrbitSceneRadius);
  group.add(eclipticGrid);

  const habitableZoneGroup = buildHabitableZone(
    system.habitableZoneScene.inner,
    system.habitableZoneScene.outer,
  );
  group.add(habitableZoneGroup);

  let asteroidBelt: THREE.InstancedMesh | undefined;
  let trojanGroup: THREE.Group | undefined;
  if (system.asteroidBelt) {
    asteroidBelt = buildAsteroidBelt(
      system.asteroidBelt.inner,
      system.asteroidBelt.outer,
      system.asteroidBelt.count,
      system.asteroidBelt.tiltDeg,
    );
    group.add(asteroidBelt);
    const jup = system.bodies.find((b) => b.id === 'jupiter');
    if (jup) {
      trojanGroup = buildJupiterTrojans(jup.orreryOrbitRadius, 220);
      group.add(trojanGroup);
    }
  }

  // Primary heliocentric light source (zero physical decay so outer giants stay cleanly lit without blowing out pale albedo)
  const starLight = new THREE.PointLight(
    new THREE.Color(system.starColorCore).lerp(new THREE.Color(system.starColorMid), 0.25),
    1.48,
    0,
    0,
  );
  starLight.position.set(0, 0, 0);
  group.add(starLight);

  // Dashed comparison chord line between any two selected bodies
  const compareGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, 0),
  ]);
  const compareLineMat = new THREE.LineDashedMaterial({
    color: new THREE.Color('#54c5f8'),
    dashSize: 1.2,
    gapSize: 0.7,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const compareLine = new THREE.Line(compareGeo, compareLineMat);
  compareLine.visible = false;
  compareLine.name = 'compare_chord_line';
  group.add(compareLine);

  const bodies = new Map<string, BuiltBody>();
  for (const bData of system.bodies) {
    const built = buildBody(bData, system, initialJd, scaleMode);
    if (built.orbitLine) group.add(built.orbitLine);
    group.add(built.rootGroup);
    bodies.set(bData.id, built);
  }

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          // Keep cached planetary DataTextures alive across system switches, dispose material wrappers
          m.dispose();
        });
      } else if (obj instanceof THREE.Sprite) {
        obj.material.dispose();
      }
    });
  };

  return {
    group,
    frameGroup,
    habitableZoneGroup,
    asteroidBelt,
    trojanGroup,
    eclipticGrid,
    compareLine,
    compareLineMat,
    bodies,
    starLight,
    dispose,
  };
}
