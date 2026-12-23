import * as THREE from 'three';
import type {
  AlienSystemShowcaseSpec,
  ExoticAnomalyRecord,
} from '../data/universeCatalog';
import type { RealGalaxyRecord } from '../types/universe';
import { raDecDistToCartesian } from '../simulation/astrophysics';
import { buildCompositeSatelliteMesh } from './universeSceneBuilders';
import { createAerospacePalette } from './spacecraftBuilder';
import { getPlanetTextureSet } from './proceduralAssets';

function createSoftGlowTex(innerHex: string, outerHex = 'rgba(0,0,0,0)'): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.24, innerHex);
  g.addColorStop(0.62, outerHex);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function disposeDeepGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m.dispose());
    } else if (obj instanceof THREE.Sprite) {
      obj.material.map?.dispose();
      obj.material.dispose();
    }
  });
}

function hashDet(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// ─── 1. Layer 1: Spacecraft & Probes Close-Up Gallery (10^0–10^4.2 m) ────────

export interface BuiltSpacecraftGallery {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; hitMesh: THREE.Mesh; radius: number; label: string; note: string }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildSpacecraftCloseUpRegime(): BuiltSpacecraftGallery {
  const group = new THREE.Group();
  group.name = 'regime_surface_probe';

  const keyLight = new THREE.DirectionalLight('#fff4dc', 2.6);
  keyLight.position.set(40, 26, 35);
  const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.9);
  rimLight.position.set(-36, -12, -30);
  group.add(keyLight, rimLight);

  const palette = createAerospacePalette();

  const specs = [
    { id: 'hw-iss', name: 'ISS (Zarya)', pos: [0, 0, 0] as [number, number, number], scale: 9.2, note: '109 m pressurized orbital laboratory with Integrated Truss, 8 solar wings, iROSA roll-outs, Cupola & docked Crew Dragon.' },
    { id: 'hw-css', name: 'CSS (Tianhe)', pos: [-22, 13, 10] as [number, number, number], scale: 8.2, note: 'Tiangong T-shaped modular orbital station (Tianhe, Wentian, Mengtian) with docked Shenzhou & Tianzhou craft.' },
    { id: 'hw-jwst', name: 'James Webb (JWST)', pos: [-26, -3, -10] as [number, number, number], scale: 8.8, note: '6.5 m gold-coated beryllium 18-segment hexagonal mirror & 5-layer Kapton sunshield.' },
    { id: 'hw-voyager', name: 'Voyager 1 Probe', pos: [26, -4, -5] as [number, number, number], scale: 9.2, note: '3.7 m parabolic HGA dish, plutonium RTG boom & magnetometer boom in interstellar space.' },
    { id: 'hw-hubble', name: 'Hubble (HST)', pos: [-10, -13, 18] as [number, number, number], scale: 8.4, note: '2.4 m optical/UV space telescope with aperture door, solar wings & S-band dish booms.' },
  ];

  const handles = new Map<string, { root: THREE.Group; hitMesh: THREE.Mesh; radius: number; label: string; note: string }>();
  const models: THREE.Group[] = [];

  for (const sp of specs) {
    const root = new THREE.Group();
    root.position.set(...sp.pos);
    const model = buildCompositeSatelliteMesh(sp.name, palette);
    model.scale.setScalar(sp.scale);
    root.add(model);
    models.push(model);

    // Subtle reference scale ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(6.8, 0.05, 6, 48),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.25 }),
    );
    ring.rotation.x = Math.PI / 2;
    root.add(ring);

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(7.2, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { craftId: sp.id, objectKind: 'surface-craft' };
    root.add(hitMesh);

    group.add(root);
    handles.set(sp.id, { root, hitMesh, radius: 7.2, label: sp.name, note: sp.note });
  }

  return {
    group,
    handles,
    update: (elapsed) => {
      models.forEach((m, idx) => {
        m.rotation.y = elapsed * (0.14 + idx * 0.03);
        m.rotation.x = Math.sin(elapsed * 0.35 + idx) * 0.08;
      });
    },
    dispose: () => disposeDeepGroup(group),
  };
}

// ─── 2. Layer 2: Atmosphere & Kármán Line (10^4.2–10^6.9 m) ──────────────────

export interface BuiltKarmanRegime {
  group: THREE.Group;
  layerHandles: Map<string, { root: THREE.Object3D; hitMesh: THREE.Mesh; v2Id: string; name: string; position: THREE.Vector3 }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildKarmanAtmosphereRegime(): BuiltKarmanRegime {
  const group = new THREE.Group();
  group.name = 'regime_karman_atmosphere';

  const layerHandles = new Map<string, { root: THREE.Object3D; hitMesh: THREE.Mesh; v2Id: string; name: string; position: THREE.Vector3 }>();

  // Center Earth at [0, 0, 0] with radius 20 so the complete globe + interior cutaway stays clear of the camera
  const earthR = 20.0;
  const texSet = getPlanetTextureSet('earth');

  // Cutaway angular range: open a ~85° wedge facing the camera (+X, +Z)
  const cutPhiStart = Math.PI * 0.45;
  const cutPhiLength = Math.PI * 1.55;

  // Wrap all cutaway geometry in a unified group so the crust never rotates over the open wedge
  const cutawayGroup = new THREE.Group();
  cutawayGroup.name = 'earth_cutaway_assembly';
  group.add(cutawayGroup);

  // 1. Earth Crust & Lithosphere outer partial sphere
  const crustGeo = new THREE.SphereGeometry(earthR, 64, 48, cutPhiStart, cutPhiLength, 0, Math.PI);
  const crustMesh = new THREE.Mesh(
    crustGeo,
    new THREE.MeshStandardMaterial({
      map: texSet.map,
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  crustMesh.userData = { v2Id: 'urn:cosmos:earth:layer:crust' };
  cutawayGroup.add(crustMesh);

  let cloudMesh: THREE.Mesh | undefined;
  if (texSet.cloudsMap) {
    const cloudGeo = new THREE.SphereGeometry(earthR + 0.32, 56, 40, cutPhiStart, cutPhiLength, 0, Math.PI);
    cloudMesh = new THREE.Mesh(
      cloudGeo,
      new THREE.MeshStandardMaterial({
        map: texSet.cloudsMap,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    cutawayGroup.add(cloudMesh);
  }

  // 2. Mantle (Upper & Lower Silicate: 410-2,890 km depth -> ~0.54 to 0.94 r)
  const rMantle = earthR * 0.94;
  const mantleGeo = new THREE.SphereGeometry(rMantle, 56, 40, cutPhiStart, cutPhiLength, 0, Math.PI);
  const mantleMesh = new THREE.Mesh(
    mantleGeo,
    new THREE.MeshStandardMaterial({
      color: '#8c1d18', // Deep crimson silicate rock
      roughness: 0.88,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  mantleMesh.userData = { v2Id: 'urn:cosmos:earth:layer:mantle' };
  cutawayGroup.add(mantleMesh);

  // 3. Outer Core (Liquid Geodynamo: 2,890-5,150 km depth -> ~0.19 to 0.54 r)
  const rOuterCore = earthR * 0.54;
  const outerCoreGeo = new THREE.SphereGeometry(rOuterCore, 48, 36, cutPhiStart, cutPhiLength, 0, Math.PI);
  const outerCoreMesh = new THREE.Mesh(
    outerCoreGeo,
    new THREE.MeshStandardMaterial({
      color: '#d9480f', // Molten convective orange-amber iron-nickel
      emissive: '#7c2d12',
      emissiveIntensity: 0.38,
      roughness: 0.48,
      metalness: 0.45,
      side: THREE.DoubleSide,
    }),
  );
  outerCoreMesh.userData = { v2Id: 'urn:cosmos:earth:layer:outer-core' };
  cutawayGroup.add(outerCoreMesh);

  // 4. Inner Core (Solid crystalline Fe-Ni alloy: 5,150-6,371 km depth -> 0 to 0.19 r)
  const rInnerCore = earthR * 0.19;
  const innerCoreGeo = new THREE.SphereGeometry(rInnerCore, 40, 30);
  const innerCoreMesh = new THREE.Mesh(
    innerCoreGeo,
    new THREE.MeshStandardMaterial({
      color: '#fde047', // Solid glowing golden crystalline alloy
      emissive: '#ca8a04',
      emissiveIntensity: 0.52,
      roughness: 0.28,
      metalness: 0.72,
    }),
  );
  innerCoreMesh.userData = { v2Id: 'urn:cosmos:earth:layer:inner-core' };
  cutawayGroup.add(innerCoreMesh);

  // 5. Cross-sectional cutaway planar radial faces locked to the two slice edges
  const createCrossSectionFace = (angleRad: number) => {
    const faceGroup = new THREE.Group();
    faceGroup.rotation.y = -angleRad + Math.PI / 2;

    const segs = 32;
    const dCore = new THREE.Mesh(
      new THREE.CircleGeometry(rInnerCore, segs, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#a16207', emissiveIntensity: 0.36, side: THREE.DoubleSide }),
    );
    const dOuter = new THREE.Mesh(
      new THREE.RingGeometry(rInnerCore, rOuterCore, segs, 1, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#ea580c', emissive: '#7c2d12', emissiveIntensity: 0.28, side: THREE.DoubleSide }),
    );
    const dMantle = new THREE.Mesh(
      new THREE.RingGeometry(rOuterCore, rMantle, segs, 1, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.9, side: THREE.DoubleSide }),
    );
    const dCrust = new THREE.Mesh(
      new THREE.RingGeometry(rMantle, earthR, segs, 1, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.8, side: THREE.DoubleSide }),
    );

    faceGroup.add(dCore, dOuter, dMantle, dCrust);
    return faceGroup;
  };

  cutawayGroup.add(createCrossSectionFace(cutPhiStart));
  cutawayGroup.add(createCrossSectionFace(cutPhiStart + cutPhiLength));

  // Balanced soft key light (prevents white blowout while illuminating cutaway strata)
  const sunLight = new THREE.DirectionalLight('#fff3d9', 1.05);
  sunLight.position.set(42, 26, 38);
  group.add(sunLight);

  // Subtle concentric translucent atmosphere shells (NormalBlending prevents additive whiteout)
  const shells = [
    { offset: 0.75, color: '#60a5fa', opacity: 0.085, name: 'Troposphere (0–12 km)' },
    { offset: 1.75, color: '#38bdf8', opacity: 0.068, name: 'Stratosphere & Ozone (12–50 km)' },
    { offset: 2.83, color: '#818cf8', opacity: 0.055, name: 'Mesosphere (50–85 km)' },
    { offset: 3.83, color: '#fbbf24', opacity: 0.05, name: 'Kármán Line 100 km' },
    { offset: 6.0, color: '#34d399', opacity: 0.048, name: 'Thermosphere & Aurora (85–600 km)' },
    { offset: 8.0, color: '#c084fc', opacity: 0.038, name: 'Ionosphere D/E/F Overlap' },
    { offset: 11.25, color: '#94a3b8', opacity: 0.028, name: 'Exosphere (600+ km)' },
  ];
  const auroraMeshes: THREE.Mesh[] = [];
  for (const s of shells) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(earthR + s.offset, 48, 32, cutPhiStart, cutPhiLength, 0, Math.PI * 0.56),
      new THREE.MeshBasicMaterial({
        color: s.color,
        transparent: true,
        opacity: s.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cutawayGroup.add(m);
    if (s.color === '#34d399') auroraMeshes.push(m);
  }

  // Kármán Line 100 km crisp golden reference ring
  const karmanRing = new THREE.Mesh(
    new THREE.TorusGeometry(earthR + 3.83, 0.14, 10, 96),
    new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.78 }),
  );
  karmanRing.rotation.x = Math.PI / 2;
  group.add(karmanRing);

  // Invisible raycast hitboxes + spread-out anchor positions for geological layers
  const makeLayerHit = (v2Id: string, name: string, pos: THREE.Vector3, hitR: number) => {
    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(hitR, 12, 10),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.copy(pos);
    hitMesh.userData = { v2Id, name };
    cutawayGroup.add(hitMesh);
    layerHandles.set(v2Id, { root: hitMesh, hitMesh, v2Id, name, position: pos });
  };

  makeLayerHit('urn:cosmos:earth:layer:inner-core', 'Inner Core', new THREE.Vector3(1.25, -1.25, 1.83), rInnerCore * 1.15);
  makeLayerHit('urn:cosmos:earth:layer:outer-core', 'Outer Core', new THREE.Vector3(5.67, -4.17, 7.67), rOuterCore * 0.45);
  makeLayerHit('urn:cosmos:earth:layer:mantle', 'Earth Mantle', new THREE.Vector3(11.25, -1.0, 13.17), (rMantle - rOuterCore) * 0.55);
  makeLayerHit('urn:cosmos:earth:layer:crust', 'Earth Crust & Lithosphere', new THREE.Vector3(15.42, 5.67, 16.0), 3.0);

  return {
    group,
    layerHandles,
    update: (elapsed) => {
      // Base angle turns the open 85° cutaway wedge squarely toward the (+X, +Z) overview camera
      cutawayGroup.rotation.y = Math.PI * 0.62 + Math.sin(elapsed * 0.22) * 0.08;
      auroraMeshes.forEach((m) => {
        (m.material as THREE.MeshBasicMaterial).opacity = 0.042 + Math.sin(elapsed * 1.4) * 0.018;
      });
    },
    dispose: () => disposeDeepGroup(group),
  };
}

// ─── 3. Layer 9: Other Alien Solar Systems Showcase (8 Orbiting Systems) ────

export interface BuiltOtherSystemsRegime {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; data: AlienSystemShowcaseSpec; hitMesh: THREE.Mesh; radius: number }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildOtherStarSystemsRegime(systems: AlienSystemShowcaseSpec[]): BuiltOtherSystemsRegime {
  const group = new THREE.Group();
  group.name = 'regime_other_star_systems';
  const handles = new Map<string, { root: THREE.Group; data: AlienSystemShowcaseSpec; hitMesh: THREE.Mesh; radius: number }>();
  const orbiters: Array<{ mesh: THREE.Object3D; orbitR: number; speed: number; phase: number }> = [];

  for (const sys of systems) {
    const root = new THREE.Group();
    root.position.set(...sys.pos);

    // Host star + corona sprite
    const star = new THREE.Mesh(
      new THREE.SphereGeometry(sys.starRadius, 24, 18),
      new THREE.MeshBasicMaterial({ color: sys.starColor }),
    );
    root.add(star);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createSoftGlowTex(sys.coronaColor),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.9,
      }),
    );
    glow.scale.setScalar(sys.starRadius * 4.8);
    root.add(glow);

    if (sys.hasProtoDisk) {
      const disk = new THREE.Mesh(
        new THREE.RingGeometry(sys.starRadius * 1.5, 10.5, 64),
        new THREE.MeshBasicMaterial({
          color: '#f59e0b',
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      disk.rotation.x = Math.PI / 2;
      root.add(disk);

      const dCnt = 160;
      const dPos = new Float32Array(dCnt * 3);
      for (let i = 0; i < dCnt; i++) {
        const rr = sys.starRadius * 1.65 + hashDet(i * 3.1 + sys.pos[0]) * 8.4;
        const th = hashDet(i * 7.3 + sys.pos[2]) * Math.PI * 2;
        dPos[i * 3] = Math.cos(th) * rr;
        dPos[i * 3 + 1] = (hashDet(i * 5.9) - 0.5) * 0.45;
        dPos[i * 3 + 2] = Math.sin(th) * rr;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      root.add(
        new THREE.Points(
          dGeo,
          new THREE.PointsMaterial({ color: '#fde68a', size: 0.24, transparent: true, opacity: 0.7, depthWrite: false }),
        ),
      );
    }

    // Subtle green habitable-zone band for every showcase system
    const hzIn = Math.max(sys.starRadius * 1.6, 4.6);
    const hzOut = hzIn + 2.2;
    const hzRing = new THREE.Mesh(
      new THREE.RingGeometry(hzIn, hzOut, 48),
      new THREE.MeshBasicMaterial({
        color: '#22c55e',
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    hzRing.rotation.x = -Math.PI / 2;
    hzRing.position.y = -0.05;
    root.add(hzRing);

    // Orbit lines + animated planets
    sys.planets.forEach((pl, idx) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * pl.orbitR, 0, Math.sin(a) * pl.orbitR));
      }
      root.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: pl.color, transparent: true, opacity: 0.35 }),
        ),
      );

      const pGroup = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(pl.radius, 18, 14),
        new THREE.MeshStandardMaterial({
          color: pl.color,
          roughness: 0.55,
          metalness: 0.08,
          emissive: pl.color,
          emissiveIntensity: 0.28,
        }),
      );
      pGroup.add(sphere);

      if (pl.hasRing) {
        const rMesh = new THREE.Mesh(
          new THREE.RingGeometry(pl.radius * 1.4, pl.radius * 2.25, 32),
          new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
        );
        rMesh.rotation.x = Math.PI / 2.3;
        pGroup.add(rMesh);
      }

      root.add(pGroup);
      orbiters.push({ mesh: pGroup, orbitR: pl.orbitR, speed: pl.speed * 0.55, phase: idx * 1.37 });
    });

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(9.5, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { alienSysId: sys.id, objectKind: 'alien-system' };
    root.add(hitMesh);

    group.add(root);
    handles.set(sys.id, { root, data: sys, hitMesh, radius: 9.5 });
  }

  return {
    group,
    handles,
    update: (elapsed) => {
      for (const o of orbiters) {
        const a = o.phase + elapsed * o.speed;
        o.mesh.position.set(Math.cos(a) * o.orbitR, 0, Math.sin(a) * o.orbitR);
      }
    },
    dispose: () => disposeDeepGroup(group),
  };
}

// ─── 4. Layer 11: Sculpted 3D Nebulae & Star Clusters ────────────────────────

export interface BuiltNebulaeClustersRegime {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; hitMesh: THREE.Mesh; label: string; color: string; radius: number; note: string }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildNebulaeClustersRegime(): BuiltNebulaeClustersRegime {
  const group = new THREE.Group();
  group.name = 'regime_stellar_nurseries';
  const handles = new Map<string, { root: THREE.Group; hitMesh: THREE.Mesh; label: string; color: string; radius: number; note: string }>();

  const specs = [
    { id: 'neb-orion', name: 'Orion Nebula (M42)', pos: [-34, 8, 12] as [number, number, number], kind: 'cloud', color: '#f472b6', accent: '#60a5fa', note: '1,344 ly · Closest massive OB star nursery.' },
    { id: 'neb-ring', name: 'Ring Nebula (M57)', pos: [34, 10, 14] as [number, number, number], kind: 'ring', color: '#2dd4bf', accent: '#fb923c', note: '2,570 ly · Bipolar ionized gas torus around a white dwarf.' },
    { id: 'neb-helix', name: 'Helix Nebula (NGC 7293)', pos: [-12, -16, 30] as [number, number, number], kind: 'ring', color: '#38bdf8', accent: '#fb7185', note: '655 ly · Iconic “Eye” planetary nebula.' },
    { id: 'neb-carina', name: 'Carina Cliffs (NGC 3372)', pos: [0, 6, -34] as [number, number, number], kind: 'cloud', color: '#fb923c', accent: '#f472b6', note: '8,500 ly · Giant 150 ly canyon powered by Eta Carinae.' },
    { id: 'neb-crab', name: 'Crab Remnant (M1)', pos: [26, -16, -24] as [number, number, number], kind: 'filament', color: '#67e8f9', accent: '#a78bfa', note: '6,500 ly · Expanding SN 1054 shockwave filaments.' },
    { id: 'neb-eagle', name: 'Eagle Pillars (M16)', pos: [-36, -6, -24] as [number, number, number], kind: 'pillars', color: '#f59e0b', accent: '#38bdf8', note: '5,700 ly · Towering molecular gas & dust spires.' },
    { id: 'neb-lagoon', name: 'Lagoon Nebula (M8)', pos: [44, -2, -2] as [number, number, number], kind: 'cloud', color: '#fb7185', accent: '#fbbf24', note: '4,100 ly · Giant H II emission region in Sagittarius.' },
    { id: 'neb-trifid', name: 'Trifid Nebula (M20)', pos: [-46, -10, 4] as [number, number, number], kind: 'cloud', color: '#f43f5e', accent: '#38bdf8', note: '4,100 ly · Tri-lobed H II + blue reflection + dark dust lanes.' },
    { id: 'neb-rosette', name: 'Rosette Nebula (NGC 2237)', pos: [16, -22, 34] as [number, number, number], kind: 'ring', color: '#fb7185', accent: '#f59e0b', note: '5,200 ly · Hollowed circular H II wreath around open cluster NGC 2244.' },
    { id: 'neb-veil', name: 'Veil Nebula (Cygnus Loop)', pos: [-26, 20, -32] as [number, number, number], kind: 'filament', color: '#22d3ee', accent: '#f472b6', note: '2,400 ly · Supernova remnant shell (~10–20 kyr old) with shocked filaments.' },
    { id: 'neb-north-america', name: 'North America Nebula (NGC 7000)', pos: [38, 22, -16] as [number, number, number], kind: 'cloud', color: '#f87171', accent: '#c084fc', note: '2,590 ly · Large Cygnus H II ionized complex silhouetted by dark dust.' },
    { id: 'neb-tarantula', name: 'Tarantula Nebula (30 Doradus)', pos: [4, -12, -52] as [number, number, number], kind: 'cloud', color: '#fb923c', accent: '#38bdf8', note: '160,000 ly (LMC) · Most luminous starburst H II region in the Local Group.' },
    { id: 'clu-omega', name: 'Omega Centauri Cluster', pos: [14, 22, 22] as [number, number, number], kind: 'cluster', color: '#fde68a', accent: '#ffffff', note: '17,090 ly · ~10 million ancient halo stars.' },
    { id: 'clu-pleiades', name: 'Pleiades (M45)', pos: [-14, 22, -8] as [number, number, number], kind: 'cluster', color: '#7dd3fc', accent: '#e0f2fe', note: '444 ly · Young blue reflection cluster.' },
  ];

  const spinners: THREE.Group[] = [];

  for (const sp of specs) {
    const root = new THREE.Group();
    root.position.set(...sp.pos);

    if (sp.kind === 'ring') {
      const rCnt = 320;
      const outerPos = new Float32Array(rCnt * 3);
      const innerPos = new Float32Array(rCnt * 3);
      for (let i = 0; i < rCnt; i++) {
        const th = (i / rCnt) * Math.PI * 2;
        const r1 = 6.2 + (hashDet(i * 3.3 + sp.pos[0]) - 0.5) * 2.2;
        const r2 = 4.2 + (hashDet(i * 5.7 + sp.pos[1]) - 0.5) * 1.4;
        outerPos[i * 3] = Math.cos(th) * r1;
        outerPos[i * 3 + 1] = Math.sin(th) * r1;
        outerPos[i * 3 + 2] = (hashDet(i * 2.9) - 0.5) * 1.8;
        innerPos[i * 3] = Math.cos(th) * r2;
        innerPos[i * 3 + 1] = Math.sin(th) * r2;
        innerPos[i * 3 + 2] = (hashDet(i * 7.1) - 0.5) * 1.4;
      }
      const outerGeo = new THREE.BufferGeometry();
      outerGeo.setAttribute('position', new THREE.BufferAttribute(outerPos, 3));
      const innerGeo = new THREE.BufferGeometry();
      innerGeo.setAttribute('position', new THREE.BufferAttribute(innerPos, 3));
      const outerPts = new THREE.Points(
        outerGeo,
        new THREE.PointsMaterial({ color: sp.color, size: 1.55, map: createSoftGlowTex(sp.color), transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      const innerPts = new THREE.Points(
        innerGeo,
        new THREE.PointsMaterial({ color: sp.accent, size: 1.25, map: createSoftGlowTex(sp.accent), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      const wd = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 12), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      const coreGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(sp.color), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      coreGlow.scale.setScalar(13.5);
      root.add(outerPts, innerPts, coreGlow, wd);
      root.rotation.set(0.35, -0.25, 0.2);
    } else if (sp.kind === 'pillars') {
      for (let i = 0; i < 3; i++) {
        const h = 11 - i * 2.2;
        const cone = new THREE.Mesh(
          new THREE.CylinderGeometry(0.8, 2.2, h, 14),
          new THREE.MeshBasicMaterial({
            color: i === 0 ? sp.color : sp.accent,
            transparent: true,
            opacity: 0.52,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        cone.position.set((i - 1) * 3.4, (i - 1) * -0.8, i * 0.6);
        cone.rotation.z = (i - 1) * 0.14;
        root.add(cone);
      }
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: createSoftGlowTex(sp.accent),
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.scale.setScalar(19);
      root.add(glow);
    } else if (sp.kind === 'cluster') {
      const cnt = 240;
      const pos = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) {
        const rr = Math.pow(hashDet(i * 3.1 + sp.pos[0]), 1.35) * 7.8;
        const th = hashDet(i * 7.3 + sp.pos[1]) * Math.PI * 2;
        const ph = Math.acos(2 * hashDet(i * 5.9 + sp.pos[2]) - 1);
        pos[i * 3] = rr * Math.sin(ph) * Math.cos(th);
        pos[i * 3 + 1] = rr * Math.cos(ph);
        pos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      root.add(
        new THREE.Points(
          geo,
          new THREE.PointsMaterial({
            color: sp.color,
            size: 0.58,
            map: createSoftGlowTex(sp.accent),
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        ),
      );
    } else {
      // Multi-puff sculptural nebula cloud or supernova filament shell
      const puffs = sp.kind === 'filament' ? 14 : 10;
      for (let k = 0; k < puffs; k++) {
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: createSoftGlowTex(k % 2 === 0 ? sp.color : sp.accent),
            transparent: true,
            opacity: 0.36,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        const rad = 1.5 + hashDet(k + sp.pos[0]) * 5.5;
        const th = hashDet(k * 2.3 + sp.pos[1]) * Math.PI * 2;
        spr.position.set(Math.cos(th) * rad, (hashDet(k * 4.1) - 0.5) * 5.2, Math.sin(th) * rad);
        const sc = 8 + hashDet(k * 5.7) * 9;
        spr.scale.setScalar(sc);
        root.add(spr);
      }
    }

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { nebulaId: sp.id, objectKind: 'nebula' };
    root.add(hitMesh);

    spinners.push(root);
    group.add(root);
    handles.set(sp.id, { root, hitMesh, label: sp.name, color: sp.color, radius: 8.5, note: sp.note });
  }

  return {
    group,
    handles,
    update: (elapsed) => {
      spinners.forEach((s, idx) => {
        s.rotation.y = elapsed * (0.04 + (idx % 3) * 0.015);
      });
    },
    dispose: () => disposeDeepGroup(group),
  };
}

// ─── 5. Layer 13: Exotic, Candidate & Hypothetical Cosmic Shapes ─────────────

export interface BuiltExoticAnomaliesRegime {
  group: THREE.Group;
  handles: Map<string, { root: THREE.Group; data: ExoticAnomalyRecord; hitMesh: THREE.Mesh; radius: number }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildExoticAnomaliesRegime(anomalies: ExoticAnomalyRecord[]): BuiltExoticAnomaliesRegime {
  const group = new THREE.Group();
  group.name = 'regime_unexplained_anomalies';
  const handles = new Map<string, { root: THREE.Group; data: ExoticAnomalyRecord; hitMesh: THREE.Mesh; radius: number }>();
  const anims: Array<(elapsed: number) => void> = [];

  for (const a of anomalies) {
    const root = new THREE.Group();
    root.position.set(...a.pos);

    if (a.shapeType === 'wormhole') {
      // Warped spacetime mirror sphere + luminous accretion cloud + concentric throat rings
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(4.2, 32, 24),
        new THREE.MeshBasicMaterial({ color: '#050b1a', transparent: true, opacity: 0.96 }),
      );
      const lens = new THREE.Mesh(
        new THREE.TorusGeometry(4.65, 0.28, 16, 64),
        new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending }),
      );
      const lensHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(a.color), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      lensHalo.scale.setScalar(16);
      const throatTop = new THREE.Mesh(
        new THREE.CylinderGeometry(9.2, 4.3, 6.2, 32, 6, true),
        new THREE.MeshBasicMaterial({ color: a.accent, wireframe: true, transparent: true, opacity: 0.32 }),
      );
      throatTop.position.y = 3.2;
      const throatBot = throatTop.clone();
      throatBot.rotation.z = Math.PI;
      throatBot.position.y = -3.2;
      const wCnt = 240;
      const wPos = new Float32Array(wCnt * 3);
      for (let i = 0; i < wCnt; i++) {
        const th = hashDet(i * 4.3) * Math.PI * 2;
        const rr = 4.6 + hashDet(i * 7.1) * 4.8;
        wPos[i * 3] = Math.cos(th) * rr;
        wPos[i * 3 + 1] = (hashDet(i * 2.9) - 0.5) * 7.5;
        wPos[i * 3 + 2] = Math.sin(th) * rr;
      }
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
      const wCloud = new THREE.Points(
        wGeo,
        new THREE.PointsMaterial({ color: '#bae6fd', size: 0.42, map: createSoftGlowTex(a.color), transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      root.add(core, lens, lensHalo, throatTop, throatBot, wCloud);
      anims.push((t) => {
        lens.rotation.x = t * 0.4;
        lens.rotation.y = t * 0.55;
        throatTop.rotation.y = t * 0.22;
        throatBot.rotation.y = -t * 0.22;
        wCloud.rotation.y = -t * 0.32;
      });
    } else if (a.shapeType === 'white-hole') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(3.6, 28, 20), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      const shell = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(a.accent), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      shell.scale.setScalar(24);
      const outRing = new THREE.Mesh(
        new THREE.TorusGeometry(5.6, 0.18, 12, 64),
        new THREE.MeshBasicMaterial({ color: a.accent, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }),
      );
      outRing.rotation.x = Math.PI / 2;
      const eCnt = 200;
      const ePos = new Float32Array(eCnt * 3);
      for (let i = 0; i < eCnt; i++) {
        const rr = 3.8 + hashDet(i * 3.9) * 7.2;
        const th = hashDet(i * 8.1) * Math.PI * 2;
        const ph = Math.acos(2 * hashDet(i * 2.7) - 1);
        ePos[i * 3] = rr * Math.sin(ph) * Math.cos(th);
        ePos[i * 3 + 1] = rr * Math.cos(ph);
        ePos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      }
      const eGeo = new THREE.BufferGeometry();
      eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
      const ejecta = new THREE.Points(
        eGeo,
        new THREE.PointsMaterial({ color: '#e0f2fe', size: 0.45, map: createSoftGlowTex(a.accent), transparent: true, opacity: 0.82, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      root.add(core, shell, outRing, ejecta);
      anims.push((t) => {
        const s = 1 + ((t * 0.6) % 1) * 1.4;
        outRing.scale.setScalar(s);
        (outRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.78 - ((t * 0.6) % 1) * 0.78);
        ejecta.rotation.y = t * 0.35;
      });
    } else if (a.shapeType === 'dyson-swarm') {
      const star = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 18), new THREE.MeshBasicMaterial({ color: '#ffe57f' }));
      const starGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(a.color), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      starGlow.scale.setScalar(13);
      const swarm = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(5.2 + i * 0.85, 0.08, 6, 48),
          new THREE.MeshBasicMaterial({ color: a.accent, transparent: true, opacity: 0.45 }),
        );
        r.rotation.set(i * 0.72, i * 0.55, 0.25);
        swarm.add(r);
      }
      // Dense instanced reflective collector panels orbiting the star
      const panelGeo = new THREE.BoxGeometry(0.62, 0.32, 0.06);
      const panelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.25, emissive: a.accent, emissiveIntensity: 0.35 });
      const panels = new THREE.InstancedMesh(panelGeo, panelMat, 84);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 84; i++) {
        const rr = 4.9 + (i % 4) * 0.85;
        const th = hashDet(i * 6.3) * Math.PI * 2;
        const ph = Math.acos(2 * hashDet(i * 9.1) - 1);
        dummy.position.set(rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph), rr * Math.sin(ph) * Math.sin(th));
        dummy.lookAt(0, 0, 0);
        dummy.updateMatrix();
        panels.setMatrixAt(i, dummy.matrix);
      }
      panels.instanceMatrix.needsUpdate = true;
      swarm.add(panels);
      root.add(star, starGlow, swarm);
      anims.push((t) => {
        swarm.rotation.y = t * 0.42;
        swarm.rotation.x = Math.sin(t * 0.3) * 0.22;
      });
    } else if (a.shapeType === 'kerr-ring') {
      const ergo = new THREE.Mesh(
        new THREE.SphereGeometry(5.5, 24, 16),
        new THREE.MeshBasicMaterial({ color: a.color, wireframe: true, transparent: true, opacity: 0.22 }),
      );
      ergo.scale.set(1.2, 0.86, 1.2);
      const singRing = new THREE.Mesh(
        new THREE.TorusGeometry(3.2, 0.32, 14, 56),
        new THREE.MeshBasicMaterial({ color: a.accent, blending: THREE.AdditiveBlending }),
      );
      singRing.rotation.x = Math.PI / 2;
      const kCnt = 200;
      const kPos = new Float32Array(kCnt * 3);
      for (let i = 0; i < kCnt; i++) {
        const rr = 3.0 + hashDet(i * 4.7) * 4.2;
        const th = hashDet(i * 6.1) * Math.PI * 2;
        kPos[i * 3] = Math.cos(th) * rr * 1.15;
        kPos[i * 3 + 1] = (hashDet(i * 2.3) - 0.5) * 2.2;
        kPos[i * 3 + 2] = Math.sin(th) * rr * 1.15;
      }
      const kGeo = new THREE.BufferGeometry();
      kGeo.setAttribute('position', new THREE.BufferAttribute(kPos, 3));
      const frameDrag = new THREE.Points(
        kGeo,
        new THREE.PointsMaterial({ color: a.color, size: 0.46, map: createSoftGlowTex(a.accent), transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      root.add(ergo, singRing, frameDrag);
      anims.push((t) => {
        ergo.rotation.y = t * 0.8;
        singRing.rotation.z = t * 1.4;
        frameDrag.rotation.y = t * 1.1;
      });
    } else if (a.shapeType === 'rogue-planet') {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 28, 20),
        new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: a.accent,
          emissiveIntensity: 0.42,
          roughness: 0.72,
        }),
      );
      const rim = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(a.color), transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      rim.scale.setScalar(13.0);
      root.add(body, rim);
      anims.push((t) => { body.rotation.y = t * 0.3; });
    } else if (a.shapeType === 'cosmic-string') {
      const stringGrp = new THREE.Group();
      const seam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 34, 10),
        new THREE.MeshBasicMaterial({ color: a.accent }),
      );
      const halo = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 0.95, 34, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      stringGrp.add(seam, halo);
      stringGrp.rotation.z = 0.22;
      root.add(stringGrp);
      anims.push((t) => { stringGrp.rotation.y = t * 0.45; });
    } else if (a.shapeType === 'kugelblitz') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(2.8, 24, 18), new THREE.MeshBasicMaterial({ color: '#020208' }));
      const shell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(4.4, 2),
        new THREE.MeshBasicMaterial({ color: a.accent, wireframe: true, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending }),
      );
      const pCnt = 180;
      const pPos = new Float32Array(pCnt * 3);
      for (let i = 0; i < pCnt; i++) {
        const rr = 3.2 + hashDet(i * 5.1) * 3.0;
        const th = hashDet(i * 3.3) * Math.PI * 2;
        const ph = Math.acos(2 * hashDet(i * 7.9) - 1);
        pPos[i * 3] = rr * Math.sin(ph) * Math.cos(th);
        pPos[i * 3 + 1] = rr * Math.cos(ph);
        pPos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      const photons = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({ color: '#f472b6', size: 0.46, map: createSoftGlowTex(a.accent), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      root.add(core, shell, photons);
      anims.push((t) => {
        shell.rotation.y = -t * 0.65;
        shell.rotation.x = t * 0.45;
        photons.rotation.y = t * 0.9;
      });
    } else if (a.shapeType === 'fermi-bubbles') {
      const lobeMat = new THREE.MeshBasicMaterial({
        color: a.color,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const top = new THREE.Mesh(new THREE.SphereGeometry(5.8, 24, 18), lobeMat);
      top.scale.set(0.75, 1.35, 0.75);
      top.position.y = 6.2;
      const bot = top.clone();
      bot.position.y = -6.2;
      const plane = new THREE.Mesh(
        new THREE.RingGeometry(1.5, 6.2, 48),
        new THREE.MeshBasicMaterial({ color: a.accent, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
      );
      plane.rotation.x = Math.PI / 2;
      const gCnt = 180;
      const gPos = new Float32Array(gCnt * 3);
      for (let i = 0; i < gCnt; i++) {
        const up = i % 2 === 0 ? 1 : -1;
        const rr = hashDet(i * 3.1) * 4.4;
        const th = hashDet(i * 6.7) * Math.PI * 2;
        gPos[i * 3] = Math.cos(th) * rr * 0.72;
        gPos[i * 3 + 1] = up * (2.2 + hashDet(i * 9.3) * 10.2);
        gPos[i * 3 + 2] = Math.sin(th) * rr * 0.72;
      }
      const gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
      const gammaPts = new THREE.Points(
        gGeo,
        new THREE.PointsMaterial({ color: '#fbcfe8', size: 0.55, map: createSoftGlowTex(a.color), transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      root.add(top, bot, plane, gammaPts);
      anims.push((t) => { root.rotation.y = t * 0.14; });
    } else if (a.shapeType === 'dark-matter-halo') {
      for (let i = 0; i < 3; i++) {
        const s = new THREE.Mesh(
          new THREE.SphereGeometry(3.2 + i * 2.1, 18, 14),
          new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? a.color : a.accent,
            wireframe: true,
            transparent: true,
            opacity: 0.24 - i * 0.06,
          }),
        );
        root.add(s);
      }
      const dCnt = 240;
      const dPos = new Float32Array(dCnt * 3);
      for (let i = 0; i < dCnt; i++) {
        const rr = Math.pow(hashDet(i * 2.7), 0.75) * 8.2;
        const th = hashDet(i * 6.9) * Math.PI * 2;
        const ph = Math.acos(2 * hashDet(i * 4.1) - 1);
        dPos[i * 3] = rr * Math.sin(ph) * Math.cos(th);
        dPos[i * 3 + 1] = rr * Math.cos(ph);
        dPos[i * 3 + 2] = rr * Math.sin(ph) * Math.sin(th);
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      root.add(
        new THREE.Points(
          dGeo,
          new THREE.PointsMaterial({ color: '#818cf8', size: 0.52, map: createSoftGlowTex(a.accent), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }),
        ),
      );
      anims.push((t) => { root.rotation.y = t * 0.12; });
    } else {
      // Tabby's Star asymmetric megastructure occluder arcs + warm glow
      const star = new THREE.Mesh(new THREE.SphereGeometry(2.7, 24, 18), new THREE.MeshBasicMaterial({ color: a.color }));
      const starGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex(a.color), transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      starGlow.scale.setScalar(12);
      const arcs = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(4.4 + i * 0.45, 0.28, 6, 20, Math.PI * 0.55),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#1e293b' : a.accent }),
        );
        arc.rotation.set(i * 0.5, i * 1.1, i * 0.4);
        arcs.add(arc);
      }
      root.add(star, starGlow, arcs);
      anims.push((t) => { arcs.rotation.y = t * 0.52; });
    }

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(7.2, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { anomalyId: a.id, objectKind: 'anomaly' };
    root.add(hitMesh);

    group.add(root);
    handles.set(a.id, { root, data: a, hitMesh, radius: 7.2 });
  }

  return {
    group,
    handles,
    update: (elapsed) => {
      for (const fn of anims) fn(elapsed);
    },
    dispose: () => disposeDeepGroup(group),
  };
}

// ─── 6. Layer 15: Sculptural 3D Other Galaxies (Distinct Morphologies) ────────

export interface BuiltRichGalaxiesRegime {
  group: THREE.Group;
  galaxyHandles: Map<string, { root: THREE.Group; data: RealGalaxyRecord; hitMesh: THREE.Mesh; radius: number }>;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildRichGalaxiesRegime(galaxies: RealGalaxyRecord[]): BuiltRichGalaxiesRegime {
  const group = new THREE.Group();
  group.name = 'regime_local_group_galaxies';
  const galaxyHandles = new Map<string, { root: THREE.Group; data: RealGalaxyRecord; hitMesh: THREE.Mesh; radius: number }>();
  const spinners: THREE.Object3D[] = [];

  const mapMlyToScene = (mly: number) => (mly < 0.05 ? 0 : 12 + Math.log10(1 + mly * 0.85) * 21.5);
  const posMap = new Map<string, THREE.Vector3>();

  for (const g of galaxies) {
    const r = mapMlyToScene(g.distanceMly);
    const p = raDecDistToCartesian(g.raDeg, g.decDeg, r);
    const pos = new THREE.Vector3(p.x, p.y, p.z);
    posMap.set(g.id, pos);

    const root = new THREE.Group();
    root.position.copy(pos);

    const sculpt = new THREE.Group();
    sculpt.rotation.set((g.tiltDeg * Math.PI) / 180, (g.posAngleDeg * Math.PI) / 180, 0);

    if (g.id === 'hoags-object') {
      // Textbook Ring Galaxy: golden core + luminous detached blue star-ring cloud
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#ffe082'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.setScalar(5.8);
      const rCnt = 200;
      const rPos = new Float32Array(rCnt * 3);
      for (let i = 0; i < rCnt; i++) {
        const th = (i / rCnt) * Math.PI * 2;
        const rr = 4.6 + (hashDet(i * 3.1) - 0.5) * 1.1;
        rPos[i * 3] = Math.cos(th) * rr;
        rPos[i * 3 + 1] = (hashDet(i * 7.7) - 0.5) * 0.35;
        rPos[i * 3 + 2] = Math.sin(th) * rr;
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      const starRing = new THREE.Points(
        rGeo,
        new THREE.PointsMaterial({ color: '#60a5fa', size: 0.72, map: createSoftGlowTex('#60a5fa'), transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      sculpt.add(core, starRing);
    } else if (g.id === 'cartwheel') {
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#fde68a'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.setScalar(4.4);
      const cCnt = 240;
      const cPos = new Float32Array(cCnt * 3);
      for (let i = 0; i < cCnt; i++) {
        const th = (i / cCnt) * Math.PI * 2;
        const rr = i % 3 === 0 ? 2.2 + (hashDet(i * 2.1) - 0.5) * 0.5 : 5.0 + (hashDet(i * 5.3) - 0.5) * 0.85;
        cPos[i * 3] = Math.cos(th) * rr;
        cPos[i * 3 + 1] = (hashDet(i * 4.7) - 0.5) * 0.32;
        cPos[i * 3 + 2] = Math.sin(th) * rr;
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      const starRings = new THREE.Points(
        cGeo,
        new THREE.PointsMaterial({ color: '#38bdf8', size: 0.7, map: createSoftGlowTex('#38bdf8'), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      const spokes = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-4.8, 0, 0), new THREE.Vector3(4.8, 0, 0),
          new THREE.Vector3(0, 0, -4.8), new THREE.Vector3(0, 0, 4.8),
          new THREE.Vector3(-3.4, 0, -3.4), new THREE.Vector3(3.4, 0, 3.4),
          new THREE.Vector3(-3.4, 0, 3.4), new THREE.Vector3(3.4, 0, -3.4),
        ]),
        new THREE.LineBasicMaterial({ color: '#93c5fd', transparent: true, opacity: 0.28, depthWrite: false }),
      );
      sculpt.add(core, starRings, spokes);
    } else if (g.id === 'm87') {
      // Giant golden elliptical + 5,000 ly relativistic blue jet!
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#ffdfa8'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.setScalar(11.5);
      const jet = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 12.5, 10),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      jet.position.set(3.4, 4.6, 0);
      jet.rotation.z = -0.62;
      sculpt.add(core, jet);
    } else if (g.id === 'm104') {
      // Sombrero: razor-crisp dark dust lane encircling bright bulge
      const bulge = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#fff3c4'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      bulge.scale.setScalar(8.4);
      const dust = new THREE.Mesh(
        new THREE.TorusGeometry(4.0, 0.34, 10, 48),
        new THREE.MeshBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.88 }),
      );
      dust.rotation.x = Math.PI / 2;
      sculpt.add(bulge, dust);
    } else if (g.id === 'm82') {
      // Starburst Cigar Galaxy: glowing golden core + red H-alpha bipolar superwind sprites
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#fde68a'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.set(9.2, 3.2, 1);
      const plumeTop = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#fb7185'), transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      plumeTop.scale.set(4.5, 7.6, 1);
      plumeTop.position.y = 2.6;
      const plumeBot = plumeTop.clone();
      plumeBot.position.y = -2.6;
      sculpt.add(core, plumeTop, plumeBot);
    } else if (g.id === 'antennae') {
      // Twin colliding cores + sweeping tidal tails
      const c1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: createSoftGlowTex('#fb7185'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      c1.scale.setScalar(5.8);
      c1.position.set(-1.3, 0, 0);
      const c2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: createSoftGlowTex('#60a5fa'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      c2.scale.setScalar(5.8);
      c2.position.set(1.3, 0, 0);
      const tail1 = new THREE.Mesh(
        new THREE.TorusGeometry(5.2, 0.25, 6, 24, Math.PI * 0.85),
        new THREE.MeshBasicMaterial({ color: '#93c5fd', transparent: true, opacity: 0.6 }),
      );
      const tail2 = tail1.clone();
      tail2.rotation.z = Math.PI;
      sculpt.add(c1, c2, tail1, tail2);
    } else if (g.id === 'ton-618-gal') {
      // Blazing ultramassive quasar beacon + twin relativistic jets
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#ffffff'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.setScalar(11.5);
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#38bdf8'), transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      halo.scale.setScalar(18.0);
      const jetUp = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 14, 10),
        new THREE.MeshBasicMaterial({ color: '#c084fc', transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      jetUp.position.y = 7.0;
      const jetDn = jetUp.clone();
      jetDn.rotation.z = Math.PI;
      jetDn.position.y = -7.0;
      sculpt.add(halo, core, jetUp, jetDn);
    } else if (g.id === 'tadpole-gal') {
      // Spiral head + sweeping 280,000 ly blue tidal star tail
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: createSoftGlowTex('#fde68a'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      core.scale.setScalar(5.4);
      const tCnt = 240;
      const tPos = new Float32Array(tCnt * 3);
      for (let i = 0; i < tCnt; i++) {
        if (i < 120) {
          const rad = Math.pow(hashDet(i * 2.1), 0.75) * 3.8;
          const th = (i % 2) * Math.PI + rad * 0.95;
          tPos[i * 3] = Math.cos(th) * rad;
          tPos[i * 3 + 1] = (hashDet(i * 3.3) - 0.5) * 0.4;
          tPos[i * 3 + 2] = Math.sin(th) * rad;
        } else {
          const u = (i - 120) / 120;
          tPos[i * 3] = 2.6 + u * 9.5;
          tPos[i * 3 + 1] = Math.sin(u * 2.8) * 1.1 + (hashDet(i * 5.7) - 0.5) * 0.6;
          tPos[i * 3 + 2] = (hashDet(i * 4.3) - 0.5) * (1.2 - u * 0.6);
        }
      }
      const tGeo = new THREE.BufferGeometry();
      tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      sculpt.add(
        core,
        new THREE.Points(
          tGeo,
          new THREE.PointsMaterial({ color: '#60a5fa', size: 0.58, map: createSoftGlowTex('#60a5fa'), transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending }),
        ),
      );
    } else if (g.id === 'stephans-quintet') {
      // Compact interacting cluster of 5 glowing galaxy cores
      const offsets: Array<[number, number, number, string]> = [
        [0, 0, 0, '#fde68a'],
        [-2.8, 0.8, 1.4, '#c4b5fd'],
        [2.6, -0.6, -1.5, '#7dd3fc'],
        [-1.2, -1.4, -2.8, '#f9a8d4'],
        [1.8, 1.5, 2.2, '#fb923c'],
      ];
      for (const [ox, oy, oz, col] of offsets) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: createSoftGlowTex(col), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        sp.scale.setScalar(4.4);
        sp.position.set(ox, oy, oz);
        sculpt.add(sp);
      }
    } else {
      // Dense multi-color 3D star-spiral point cloud for every spiral/elliptical/cluster
      const isCluster = g.morphType.includes('Cluster') || g.morphType.includes('Supercluster');
      const isMajor = g.id === 'andromeda' || g.id === 'milky-way' || g.id === 'm51' || g.id === 'm101' || g.id === 'm81' || g.id === 'm83' || g.id === 'ngc-1300' || g.id === 'm33';
      const cnt = isCluster ? 220 : isMajor ? 380 : 240;
      const pArr = new Float32Array(cnt * 3);
      const cArr = new Float32Array(cnt * 3);
      const baseCol = new THREE.Color(g.color);
      const warmCore = new THREE.Color('#ffdfa0');
      const knotPink = new THREE.Color('#f472b6');
      const tmpC = new THREE.Color();
      const maxR = isCluster ? 7.6 : isMajor ? 6.4 : 4.8;
      for (let i = 0; i < cnt; i++) {
        const h1 = hashDet(i * 1.9 + g.raDeg);
        const h2 = hashDet(i * 3.7 + g.decDeg);
        const h3 = hashDet(i * 4.3 + g.distanceMly);
        const isBulge = i < cnt * 0.28;
        const rad = isBulge ? Math.pow(h1, 1.65) * maxR * 0.36 : Math.pow(h1, 0.72) * maxR;
        const arm = i % (isMajor ? 4 : 2);
        const th = isCluster || isBulge
          ? h2 * Math.PI * 2
          : (arm * (Math.PI * 2)) / (isMajor ? 4 : 2) + rad * 0.92 + (h2 - 0.5) * 0.52;
        pArr[i * 3] = Math.cos(th) * rad;
        pArr[i * 3 + 1] = isCluster ? (h3 - 0.5) * 4.8 : (h3 - 0.5) * (isBulge ? 1.25 : 0.44);
        pArr[i * 3 + 2] = Math.sin(th) * rad;

        if (isBulge) tmpC.copy(warmCore);
        else if (!isCluster && h3 > 0.88 && rad > maxR * 0.28) tmpC.copy(knotPink);
        else tmpC.copy(baseCol).lerp(warmCore, Math.max(0, 0.45 - (rad / maxR) * 0.5));
        cArr[i * 3] = tmpC.r;
        cArr[i * 3 + 1] = tmpC.g;
        cArr[i * 3 + 2] = tmpC.b;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
      const pts = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({
          size: isCluster ? 0.72 : 0.56,
          map: createSoftGlowTex('#ffffff'),
          vertexColors: true,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: createSoftGlowTex(g.color),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.84,
        }),
      );
      core.scale.setScalar(isCluster ? 10.5 : isMajor ? 7.2 : 5.2);
      sculpt.add(pts, core);
    }

    root.add(sculpt);
    spinners.push(sculpt);

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(5.8, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.userData = { galaxyId: g.id, objectKind: 'galaxy' };
    root.add(hitMesh);

    group.add(root);
    galaxyHandles.set(g.id, { root, data: g, hitMesh, radius: 5.8 });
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
    ['m87', 'antennae'],
    ['m87', 'great-attractor'],
    ['centaurus-a', 'great-attractor'],
    ['great-attractor', 'shapley-core'],
    ['great-attractor', 'coma-cluster'],
    ['m87', 'coma-cluster'],
    ['coma-cluster', 'perseus-cluster'],
    ['hoags-object', 'coma-cluster'],
    ['cartwheel', 'ngc-1300'],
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
  group.add(
    new THREE.LineSegments(
      filGeo,
      new THREE.LineBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.24, depthWrite: false }),
    ),
  );

  return {
    group,
    galaxyHandles,
    update: (elapsed) => {
      spinners.forEach((s, idx) => {
        s.rotation.y = elapsed * (0.04 + (idx % 4) * 0.01);
      });
    },
    dispose: () => disposeDeepGroup(group),
  };
}
