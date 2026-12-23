import * as THREE from 'three';
import type { RingSpec, TextureArchetype } from '../data/starSystems';

export interface PlanetTextureSet {
  map: THREE.DataTexture;
  normalMap?: THREE.DataTexture;
  roughnessMap?: THREE.DataTexture;
  cloudsMap?: THREE.DataTexture;
  emissiveMap?: THREE.DataTexture;
  nightLightsMap?: THREE.DataTexture;
}

export type TextureQualityTier = '1k' | '2k' | '4k';

const textureCache = new Map<string, PlanetTextureSet>();
const highResOrder: string[] = [];
const MAX_HIGHRES_CACHED = 1;

export function isConstrainedDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4;
  const mobileUa = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
  const narrow = window.innerWidth > 0 && window.innerWidth < 768;
  return lowMem || mobileUa || narrow;
}

function disposeTextureSet(set: PlanetTextureSet): void {
  set.map.dispose();
  set.normalMap?.dispose();
  set.roughnessMap?.dispose();
  set.cloudsMap?.dispose();
  set.emissiveMap?.dispose();
  set.nightLightsMap?.dispose();
}

export function clearHighResTextureCache(): void {
  for (const key of highResOrder) {
    const entry = textureCache.get(key);
    if (entry) {
      disposeTextureSet(entry);
      textureCache.delete(key);
    }
  }
  highResOrder.length = 0;
}

// ─── Clamped math & fast deterministic 3D spherical noise ──────────────────

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smooth(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(iz, 2147483647) +
    Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3(x: number, y: number, z: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(x * freq, y * freq, z * freq, seed + i * 19) * amp;
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / norm;
}

function ridged3(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3(x * freq, y * freq, z * freq, seed + i * 31) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum / norm;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '');
  const n = parseInt(c, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ─── Simplified real Earth continent polygons (lon [-180,180], lat [-90,90]) ─

type LonLatPoly = Array<[number, number]>;

const EARTH_CONTINENTS: LonLatPoly[] = [
  // North America
  [
    [-168, 65], [-162, 55], [-145, 60], [-130, 54], [-124, 48], [-124, 38],
    [-117, 32], [-109, 23], [-97, 22], [-96, 29], [-83, 29], [-80, 25],
    [-81, 31], [-75, 36], [-70, 42], [-64, 45], [-60, 47], [-66, 54],
    [-77, 54], [-79, 62], [-92, 58], [-96, 65], [-115, 69], [-140, 70],
    [-162, 70],
  ],
  // Central America bridge
  [[-105, 22], [-94, 15], [-84, 9], [-78, 8], [-82, 13], [-87, 21], [-97, 22]],
  // South America
  [
    [-78, 9], [-72, 12], [-60, 8], [-50, 1], [-35, -6], [-39, -18],
    [-46, -24], [-53, -34], [-65, -43], [-68, -55], [-74, -50], [-73, -36],
    [-71, -18], [-81, -5], [-78, 4],
  ],
  // Greenland
  [[-55, 60], [-42, 60], [-20, 72], [-22, 81], [-52, 82], [-68, 76], [-56, 68]],
  // UK & Ireland
  [[-10, 51], [-5, 50], [2, 52], [-1, 58], [-7, 58], [-10, 54]],
  // Europe + Scandinavia
  [
    [-9, 37], [-9, 43], [-2, 48], [6, 53], [10, 57], [5, 62], [18, 70],
    [32, 69], [40, 66], [42, 52], [38, 45], [28, 41], [23, 37], [18, 40],
    [13, 45], [8, 44], [3, 42], [-5, 36],
  ],
  // Africa
  [
    [-17, 15], [-16, 22], [-9, 32], [-5, 36], [10, 37], [16, 32], [25, 32],
    [33, 31], [43, 12], [51, 11], [41, -3], [40, -15], [35, -24], [28, -33],
    [18, -35], [15, -22], [12, -6], [9, 4], [-3, 5], [-12, 8],
  ],
  // Madagascar
  [[44, -25], [47, -25], [50, -13], [47, -14], [44, -20]],
  // Asia + India + SE Asia
  [
    [27, 41], [35, 36], [43, 13], [59, 22], [56, 27], [48, 30], [60, 25],
    [68, 24], [73, 15], [77, 8], [81, 14], [89, 22], [97, 16], [100, 13],
    [104, 2], [109, 12], [108, 20], [116, 22], [122, 31], [121, 39], [128, 35],
    [135, 44], [142, 54], [156, 51], [162, 60], [176, 66], [170, 70], [142, 72],
    [110, 74], [82, 72], [60, 70], [42, 67], [38, 46],
  ],
  // Japan
  [[130, 31], [136, 34], [141, 38], [145, 44], [140, 42], [134, 36]],
  // Indonesia / Borneo / Sumatra
  [[95, 5], [105, -6], [118, -8], [120, -4], [110, 0], [102, 2]],
  [[110, 2], [118, 6], [118, -3], [112, -3]],
  // Australia
  [
    [114, -22], [122, -17], [131, -12], [136, -12], [142, -11], [148, -19],
    [153, -27], [150, -37], [140, -38], [131, -32], [122, -34], [115, -34],
    [113, -26],
  ],
  // New Zealand
  [[167, -46], [174, -41], [178, -37], [173, -35], [169, -42]],
  // Antarctica
  [
    [-180, -72], [-150, -74], [-110, -72], [-65, -64], [-55, -70], [-20, -72],
    [25, -70], [70, -68], [120, -67], [160, -71], [180, -72], [180, -90], [-180, -90],
  ],
];

// City light hubs [lon, lat, radiusDeg, intensity]
const EARTH_CITY_HUBS: Array<[number, number, number, number]> = [
  [-74, 40.7, 7, 1.0], [-77, 38.9, 6, 0.9], [-87.6, 41.8, 7, 0.85], [-81, 27, 5, 0.7],
  [-95, 29.7, 6, 0.78], [-118, 34, 6, 0.92], [-122, 37.7, 4.5, 0.8], [-122, 47.6, 4, 0.6],
  [-99, 19.4, 5, 0.78], [-46.6, -23.5, 6, 0.85], [-43, -22.9, 4, 0.7], [-58.4, -34.6, 5, 0.72],
  [0, 51.5, 6, 1.0], [2.3, 48.8, 7, 0.96], [8.5, 50.5, 7, 0.94], [12.5, 41.9, 5.5, 0.88],
  [-3.7, 40.4, 5, 0.76], [19, 52, 6, 0.72], [37.6, 55.7, 7, 0.86], [29, 41, 5, 0.76],
  [31.2, 30.0, 5.5, 1.0], [32.6, 25.7, 3.5, 0.68], [3.4, 6.5, 4.5, 0.62], [28, -26, 4.5, 0.65],
  [55.3, 25.2, 4.5, 0.82], [46.7, 24.7, 4, 0.66], [72.8, 19.0, 7, 0.92], [77.2, 28.6, 8, 1.0],
  [80.2, 13.1, 6, 0.82], [88.4, 22.6, 6, 0.85], [100.5, 13.7, 5, 0.72], [103.8, 1.3, 4, 0.76],
  [106.8, -6.2, 5, 0.74], [114.2, 22.3, 7, 0.96], [121.5, 31.2, 7.5, 1.0], [116.4, 39.9, 7.5, 0.95],
  [127, 37.5, 5, 0.95], [139.7, 35.7, 6.5, 1.0], [135.5, 34.7, 4.5, 0.86], [151.2, -33.8, 4, 0.7],
  [144.9, -37.8, 3.5, 0.6],
];

function pointInPoly(lon: number, lat: number, poly: LonLatPoly): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function earthContinentMask(lonDeg: number, latDeg: number): number {
  for (const poly of EARTH_CONTINENTS) {
    if (pointInPoly(lonDeg, latDeg, poly)) return 1;
  }
  return 0;
}

// ─── Sobel normal map builder with horizontal wraparound ───────────────────

function buildNormalMapFromHeight(
  height: Float32Array,
  w: number,
  h: number,
  strength: number,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dX =
        height[ym * w + xp] +
        2 * height[y * w + xp] +
        height[yp * w + xp] -
        (height[ym * w + xm] + 2 * height[y * w + xm] + height[yp * w + xm]);
      const dY =
        height[yp * w + xm] +
        2 * height[yp * w + x] +
        height[yp * w + xp] -
        (height[ym * w + xm] + 2 * height[ym * w + x] + height[ym * w + xp]);
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * w + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ─── Procedural 3D Crater Field ────────────────────────────────────────────

interface Crater {
  x: number;
  y: number;
  z: number;
  r: number;
  depth: number;
}

function generateCraterField(count: number, seed: number, minR = 0.04, maxR = 0.24): Crater[] {
  const craters: Crater[] = [];
  for (let i = 0; i < count; i++) {
    const u = hash3(i, 1, 7, seed);
    const v = hash3(i, 2, 13, seed);
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = lerp(minR, maxR, Math.pow(hash3(i, 3, 29, seed), 2.1));
    craters.push({
      x: Math.sin(phi) * Math.cos(theta),
      y: Math.cos(phi),
      z: Math.sin(phi) * Math.sin(theta),
      r,
      depth: lerp(0.28, 0.72, hash3(i, 4, 41, seed)),
    });
  }
  return craters;
}

function sampleCraters(sx: number, sy: number, sz: number, craters: Crater[]): number {
  let acc = 0;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const dot = sx * c.x + sy * c.y + sz * c.z;
    if (dot < 0.85) continue;
    const d = Math.acos(Math.min(1, dot));
    if (d < c.r * 1.45) {
      const q = d / c.r;
      if (q < 0.82) {
        acc -= (1 - (q / 0.82) ** 2) * c.depth * 0.45;
      } else {
        const rim = 1 - Math.abs(q - 1.0) / 0.45;
        acc += Math.max(0, rim) * c.depth * 0.26;
      }
    }
  }
  return acc;
}

function makeDataTexture(
  data: Uint8Array,
  w: number,
  h: number,
  srgb: boolean,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ─── Main Planetary Texture Factory (1K base / 2K high / 4K ultra on-demand) ─

export function getPlanetTextureSet(
  archetype: TextureArchetype,
  tier: TextureQualityTier = '1k',
): PlanetTextureSet {
  const cacheKey = `${archetype}:${tier}`;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const isHero =
    archetype === 'earth' ||
    archetype === 'jupiter' ||
    archetype === 'saturn' ||
    archetype === 'mars';
  const isSmall = archetype === 'halley';

  const isFastBoot = tier === '1k';
  const constrained = isConstrainedDevice();
  let w: number;
  if (tier === '4k') {
    // Cap synchronous procedural generation to 2048px (1024px on mobile/low-mem) to prevent tab freezes & OOM crashes
    w = isSmall ? 512 : constrained ? 1024 : 2048;
  } else if (tier === '2k') {
    w = isSmall ? 512 : constrained ? 1024 : 1536;
  } else {
    // Fast initial boot tier (auto-upgrades to 2k/4k on close-up zoom via CameraFrustumLod)
    w = isHero ? (constrained ? 256 : 384) : isSmall ? 128 : 192;
  }
  const h = w >> 1;

  const albedo = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const height = new Float32Array(w * h);

  const needsClouds =
    archetype === 'earth' ||
    archetype === 'venus' ||
    archetype === 'trappist-ocean' ||
    archetype === 'trappist-twilight' ||
    archetype === 'kepler-biosphere';
  const clouds = needsClouds ? new Uint8Array(w * h * 4) : undefined;

  const needsEmissive = archetype === 'trappist-lava' || archetype === 'kepler-ember';
  const emissive = needsEmissive ? new Uint8Array(w * h * 4) : undefined;

  const needsNightLights = archetype === 'earth';
  const nightLights = needsNightLights ? new Uint8Array(w * h * 4) : undefined;

  const needsNormal =
    archetype === 'earth' ||
    archetype === 'mercury' ||
    archetype === 'mars' ||
    archetype === 'ceres' ||
    archetype === 'pluto' ||
    archetype === 'halley' ||
    archetype === 'trappist-lava' ||
    archetype === 'trappist-rock' ||
    archetype === 'trappist-ice' ||
    archetype === 'trappist-frost' ||
    archetype === 'kepler-ember' ||
    archetype === 'kepler-desert';

  const craterField =
    archetype === 'mercury'
      ? generateCraterField(115, 701, 0.04, 0.24)
      : archetype === 'mars'
        ? generateCraterField(60, 409, 0.035, 0.16)
        : archetype === 'ceres'
          ? generateCraterField(85, 811, 0.045, 0.22)
          : archetype === 'halley'
            ? generateCraterField(36, 991, 0.08, 0.26)
            : archetype === 'trappist-rock'
              ? generateCraterField(55, 503, 0.045, 0.19)
              : [];

  for (let y = 0; y < h; y++) {
    // v = 1 at north pole, 0 at south pole (matching DataTexture flipY = false default? Wait: SphereGeometry v=1 top, DataTexture flipY=false puts row 0 at bottom! Let's compute lat directly assuming row 0 = south pole!)
    const v = y / (h - 1);
    const latRad = (v - 0.5) * Math.PI; // -pi/2 south .. +pi/2 north
    const latDeg = latRad * (180 / Math.PI);
    const absLat = Math.abs(v * 2 - 1);
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const lonRad = u * Math.PI * 2 - Math.PI; // -pi .. +pi
      const lonDeg = lonRad * (180 / Math.PI);
      const sx = cosLat * Math.cos(lonRad);
      const sy = sinLat;
      const sz = cosLat * Math.sin(lonRad);

      const idx = (y * w + x) * 4;
      let rgb: [number, number, number] = [140, 140, 140];
      let rVal = 205;
      let hVal = 0.5;

      switch (archetype) {
        case 'earth': {
          // Real polygon coastlines perturbed with organic 3D fBM
          const coastNoise = isFastBoot
            ? (noise3(sx * 6.5, sy * 6.5, sz * 6.5, 42) - 0.5) * 8.5
            : (fbm3(sx * 6.5, sy * 6.5, sz * 6.5, 42, 4) - 0.5) * 8.5;
          const coastLat = isFastBoot
            ? (noise3(sx * 6.5, sy * 6.5, sz * 6.5, 99) - 0.5) * 5.2
            : (fbm3(sx * 6.5, sy * 6.5, sz * 6.5, 99, 4) - 0.5) * 5.2;
          const polyMask = earthContinentMask(lonDeg + coastNoise, latDeg + coastLat);
          const elev = isFastBoot
            ? fbm3(sx * 3.8, sy * 3.8, sz * 3.8, 17, 2)
            : fbm3(sx * 3.8, sy * 3.8, sz * 3.8, 17, 5);
          const ridge = isFastBoot
            ? Math.abs(noise3(sx * 7.2, sy * 7.2, sz * 7.2, 63) * 2 - 1)
            : ridged3(sx * 7.2, sy * 7.2, sz * 7.2, 63, 4);
          const fine = isFastBoot ? elev : fbm3(sx * 18, sy * 18, sz * 18, 121, 3);
          const polarIce = smooth((absLat - 0.80 + (elev - 0.5) * 0.1) / 0.12);

          if (polyMask > 0.5) {
            // Land biomes by latitude + altitude
            const humidity = isFastBoot
              ? noise3(sx * 2.8 + 4, sy * 2.8, sz * 2.8, 88)
              : fbm3(sx * 2.8 + 4, sy * 2.8, sz * 2.8, 88, 4);
            const aridity =
              smooth(1 - Math.abs(Math.abs(latDeg) - 24) / 16) * smooth((0.62 - humidity) / 0.25);
            const highland = smooth((elev * 0.55 + ridge * 0.45 - 0.58) / 0.26);

            let land = mixRgb([36, 84, 42], [68, 118, 52], smooth((elev - 0.25) / 0.45));
            // Tropical lushness near equator
            if (Math.abs(latDeg) < 22 && humidity > 0.42) {
              land = mixRgb(land, [26, 74, 34], 0.55);
            }
            // Deserts (Sahara, Arabia, Outback, SW US)
            const saharaBoost =
              lonDeg > -18 && lonDeg < 60 && latDeg > 14 && latDeg < 34 ? 0.65 : 0;
            const outbackBoost =
              lonDeg > 116 && lonDeg < 146 && latDeg > -32 && latDeg < -18 ? 0.45 : 0;
            const desert = clamp01(aridity + saharaBoost + outbackBoost);
            land = mixRgb(land, [196, 168, 122], desert * 0.88);
            // Boreal / tundra
            land = mixRgb(land, [92, 96, 68], smooth((absLat - 0.64) / 0.16) * 0.65);
            // Mountain rock & snow peaks
            land = mixRgb(land, [108, 98, 88], highland * 0.82);
            land = mixRgb(land, [232, 238, 244], smooth((ridge * elev - 0.44) / 0.16) * 0.85);
            // Micro texture
            land = [
              land[0] + (fine - 0.5) * 18,
              land[1] + (fine - 0.5) * 16,
              land[2] + (fine - 0.5) * 12,
            ];

            rgb = mixRgb(land, [234, 240, 246], polarIce);
            rVal = Math.round(lerp(218, 178, polarIce));
            hVal = 0.52 + elev * 0.24 + ridge * 0.24;

            if (nightLights) {
              let city = 0;
              for (let c = 0; c < EARTH_CITY_HUBS.length; c++) {
                const [clon, clat, cr, ci] = EARTH_CITY_HUBS[c];
                const dLat = latDeg - clat;
                if (dLat > cr || dLat < -cr) continue;
                let dLon = lonDeg - clon;
                if (dLon > 180) dLon -= 360;
                if (dLon < -180) dLon += 360;
                const dLonScaled = dLon * cosLat;
                const d2 = dLonScaled * dLonScaled + dLat * dLat;
                if (d2 < cr * cr) {
                  city += Math.pow(1 - Math.sqrt(d2) / cr, 2.2) * ci;
                }
              }
              const spark = isFastBoot
                ? smooth((noise3(sx * 42, sy * 42, sz * 42, 333) - 0.38) / 0.32)
                : smooth((fbm3(sx * 48, sy * 48, sz * 48, 333, 3) - 0.42) / 0.28);
              const glow = clamp01(city * (0.35 + spark * 1.15)) * (1 - polarIce * 0.9);
              nightLights[idx] = Math.round(glow * 255);
              nightLights[idx + 1] = Math.round(glow * 188);
              nightLights[idx + 2] = Math.round(glow * 96);
              nightLights[idx + 3] = 255;
            }
          } else {
            // Deep ocean + continental shelf turquoise
            const shelf = isFastBoot
              ? noise3(sx * 5.2, sy * 5.2, sz * 5.2, 23)
              : fbm3(sx * 5.2, sy * 5.2, sz * 5.2, 23, 3);
            const isNearLand =
              !isFastBoot &&
              (earthContinentMask(lonDeg + coastNoise + 2.5, latDeg + coastLat) ||
                earthContinentMask(lonDeg + coastNoise - 2.5, latDeg + coastLat) ||
                earthContinentMask(lonDeg + coastNoise, latDeg + coastLat + 2.0) ||
                earthContinentMask(lonDeg + coastNoise, latDeg + coastLat - 2.0));
            let ocean = mixRgb([8, 22, 56], [16, 48, 102], smooth((shelf - 0.28) / 0.55));
            if (isNearLand) ocean = mixRgb(ocean, [28, 106, 148], 0.55);
            rgb = mixRgb(ocean, [224, 235, 244], polarIce * 0.96);
            rVal = Math.round(lerp(116, 180, polarIce));
            hVal = 0.42 + shelf * 0.04;
            if (nightLights) {
              nightLights[idx] = 0;
              nightLights[idx + 1] = 0;
              nightLights[idx + 2] = 0;
              nightLights[idx + 3] = 255;
            }
          }

          if (clouds) {
            const swirl = isFastBoot
              ? noise3(sx * 2.4, sy * 2.4, sz * 2.4, 203) * 0.65
              : fbm3(sx * 2.4, sy * 2.4, sz * 2.4, 203, 3) * 0.65;
            const cNoise = fbm3(
              sx * 4.4 + swirl,
              sy * 5.4,
              sz * 4.4 - swirl,
              211,
              isFastBoot ? 2 : 5,
            );
            const alpha = smooth((cNoise - 0.51) / 0.24) * 212;
            clouds[idx] = 248;
            clouds[idx + 1] = 250;
            clouds[idx + 2] = 255;
            clouds[idx + 3] = Math.round(alpha);
          }
          break;
        }

        case 'mars': {
          const base = fbm3(sx * 3.2, sy * 3.2, sz * 3.2, 31, isFastBoot ? 2 : 5);
          const fine = isFastBoot
            ? Math.abs(noise3(sx * 9.5, sy * 9.5, sz * 9.5, 53) * 2 - 1)
            : ridged3(sx * 9.5, sy * 9.5, sz * 9.5, 53, 4);
          const craters = sampleCraters(sx, sy, sz, craterField);
          // Valles Marineris scar (-7°S to -17°S, -95° to -35° lon)
          const vmMask =
            smooth(1 - Math.abs(latDeg + 12) / 5.5) *
            smooth(1 - Math.abs(lonDeg + 65) / 30) *
            smooth(((isFastBoot ? noise3(sx * 16, sy * 16, sz * 16, 77) : fbm3(sx * 16, sy * 16, sz * 16, 77, 3)) - 0.28) / 0.4);
          // Syrtis Major & Acidalia Planitia dark basalt regions
          const syrtis = smooth(1 - Math.hypot((lonDeg - 68) * 0.9, latDeg - 10) / 26);
          const acidalia = smooth(1 - Math.hypot((lonDeg + 25) * 0.7, latDeg - 45) / 28);
          const hellas = smooth(1 - Math.hypot((lonDeg - 70) * 0.85, latDeg + 42) / 20);
          const polar = smooth((absLat - 0.87 + (base - 0.5) * 0.08) / 0.07);

          let c = mixRgb([124, 58, 36], [198, 108, 66], smooth((base - 0.22) / 0.55));
          c = mixRgb(c, [224, 152, 104], hellas * 0.45 + smooth((fine - 0.62) / 0.3) * 0.3);
          c = mixRgb(c, [84, 44, 34], clamp01(syrtis * 0.65 + acidalia * 0.55));
          c = mixRgb(c, [58, 28, 20], vmMask * 0.88);
          c = mixRgb(c, [238, 234, 228], polar);
          const shade = clamp01(0.85 + craters * 0.65);
          rgb = [c[0] * shade, c[1] * shade, c[2] * shade];
          hVal = 0.5 + base * 0.28 + fine * 0.14 + craters * 0.35 - vmMask * 0.42;
          rVal = 232;
          break;
        }

        case 'mercury': {
          const n = fbm3(sx * 4.5, sy * 4.5, sz * 4.5, 11, isFastBoot ? 2 : 5);
          const maria = isFastBoot
            ? noise3(sx * 2.1, sy * 2.1, sz * 2.1, 29)
            : fbm3(sx * 2.1, sy * 2.1, sz * 2.1, 29, 3);
          const cr = sampleCraters(sx, sy, sz, craterField);
          const tone = clamp01(0.45 + (n - 0.5) * 0.42 + (maria - 0.5) * 0.22 + cr * 0.65);
          rgb = mixRgb([84, 78, 72], [182, 174, 162], tone);
          hVal = 0.5 + n * 0.25 + cr * 0.48;
          rVal = 236;
          break;
        }

        case 'ceres': {
          const n = fbm3(sx * 5, sy * 5, sz * 5, 131, isFastBoot ? 2 : 4);
          const cr = sampleCraters(sx, sy, sz, craterField);
          let c = mixRgb([76, 74, 72], [148, 144, 138], clamp01(0.45 + (n - 0.5) * 0.45 + cr * 0.5));
          // Occator Crater bright sodium-carbonate faculae spots (~20°N, 121°W)
          const occator = smooth(1 - Math.hypot(lonDeg + 121, latDeg - 20) / 5.5);
          c = mixRgb(c, [242, 244, 248], occator * 0.92);
          rgb = c;
          hVal = 0.5 + n * 0.2 + cr * 0.45;
          rVal = 238;
          break;
        }

        case 'halley': {
          const n = ridged3(sx * 5.2, sy * 5.2, sz * 5.2, 223, isFastBoot ? 2 : 4);
          const cr = sampleCraters(sx, sy, sz, craterField);
          // Ultra-dark porous nucleus (albedo ~0.04) with subtle icy vents
          let c = mixRgb([26, 25, 28], [62, 64, 70], clamp01(n * 0.7 + cr * 0.4));
          const vent = smooth(((isFastBoot ? noise3(sx * 10, sy * 10, sz * 10, 444) : fbm3(sx * 10, sy * 10, sz * 10, 444, 3)) - 0.74) / 0.14);
          c = mixRgb(c, [145, 178, 200], vent * 0.55);
          rgb = c;
          hVal = 0.5 + n * 0.4 + cr * 0.5;
          rVal = 248;
          break;
        }

        case 'venus': {
          // Super-rotating V-shaped chevron clouds
          const chev = Math.sin(lonRad * 2 - absLat * 3.8);
          const warp = fbm3(sx * 2.5, sy * 4.5, sz * 2.5, 41, isFastBoot ? 2 : 4);
          const band = Math.sin(latRad * 10 + warp * 2.8 + chev * 0.45) * 0.5 + 0.5;
          rgb = mixRgb([186, 134, 74], [240, 214, 158], clamp01(band * 0.65 + warp * 0.35));
          rVal = 198;
          if (clouds) {
            const cn = fbm3(sx * 3.5 + chev * 0.25, sy * 6.5, sz * 3.5, 81, isFastBoot ? 2 : 4);
            clouds[idx] = 246;
            clouds[idx + 1] = 228;
            clouds[idx + 2] = 186;
            clouds[idx + 3] = Math.round(smooth((cn - 0.32) / 0.4) * 145);
          }
          break;
        }

        case 'jupiter': {
          const w1 = (fbm3(sx * 3.0, sy * 8.0, sz * 3.0, 51, isFastBoot ? 2 : 5) - 0.5) * 0.18;
          const w2 = ((isFastBoot ? noise3(sx * 7.0, sy * 16.0, sz * 7.0, 73) : fbm3(sx * 7.0, sy * 16.0, sz * 7.0, 73, 4)) - 0.5) * 0.065;
          const yl = sy + w1 + w2;
          const zone1 = Math.sin(yl * 22.0);
          const zone2 = Math.cos(yl * 46.0 + 0.8);
          const fine = isFastBoot ? 0.5 : fbm3(sx * 12.0, sy * 28.0, sz * 12.0, 97, 3);

          const cream: [number, number, number] = [232, 220, 198];
          const ochre: [number, number, number] = [196, 146, 98];
          const rust: [number, number, number] = [156, 92, 58];
          const slate: [number, number, number] = [118, 122, 132];

          let c = mixRgb(ochre, cream, smooth(zone1 * 0.55 + 0.45));
          c = mixRgb(c, rust, smooth(-zone1 * 0.65 - zone2 * 0.35 + 0.15) * 0.72);
          // Blue-gray festoons along equatorial belt
          const festoon =
            smooth(1 - Math.abs(yl - 0.14) / 0.06) *
            smooth(((isFastBoot ? noise3(sx * 9, sy * 12, sz * 9, 141) : fbm3(sx * 9, sy * 12, sz * 9, 141, 3)) - 0.55) / 0.2);
          c = mixRgb(c, slate, festoon * 0.55);
          // Great Red Spot (22°S, ~110° lon)
          let dLon = lonDeg - 110;
          if (dLon > 180) dLon -= 360;
          if (dLon < -180) dLon += 360;
          const gx = dLon / 16.5;
          const gy = (latDeg + 22) / 8.5;
          const gr = Math.hypot(gx, gy);
          if (gr < 1.25) {
            const swirl = Math.sin(gr * 9.0 + Math.atan2(gy, gx) * 2.0) * 0.5 + 0.5;
            const grsCol = mixRgb([196, 78, 48], [228, 132, 86], swirl);
            c = mixRgb(c, grsCol, smooth(1 - gr / 1.25) * 0.94);
          }
          // Darkened polar hoods
          c = mixRgb(c, [104, 102, 98], smooth((absLat - 0.76) / 0.22) * 0.68);
          c = [c[0] + (fine - 0.5) * 14, c[1] + (fine - 0.5) * 12, c[2] + (fine - 0.5) * 10];
          rgb = c;
          rVal = 204;
          break;
        }

        case 'saturn': {
          const w = ((isFastBoot ? fbm3(sx * 2.5, sy * 8.0, sz * 2.5, 61, 2) : fbm3(sx * 2.5, sy * 8.0, sz * 2.5, 61, 4)) - 0.5) * 0.06;
          const yl = sy + w;
          const b1 = Math.sin(yl * 26.0) * 0.5 + 0.5;
          const b2 = Math.cos(yl * 52.0) * 0.5 + 0.5;
          let c = mixRgb([164, 134, 88], [218, 198, 152], b1 * 0.72 + b2 * 0.28);
          // Soft amber equatorial band
          c = mixRgb(c, [196, 162, 108], smooth(1 - Math.abs(yl) / 0.16) * 0.55);
          // North Polar Hexagon blue-gray storm
          const hexAngle = Math.atan2(sz, sx);
          const hexRadius = 0.22 + Math.cos(hexAngle * 6) * 0.024;
          if (sy > 0.85) {
            const distFromPole = Math.acos(clamp01(sy));
            c = mixRgb(c, [106, 128, 138], smooth(1 - distFromPole / (hexRadius * 1.45)) * 0.72);
          }
          c = mixRgb(c, [148, 140, 124], smooth((absLat - 0.78) / 0.2) * 0.5);
          rgb = c;
          rVal = 208;
          break;
        }

        case 'uranus': {
          const w = (isFastBoot ? noise3(sx * 2.0, sy * 6.0, sz * 2.0, 91) : fbm3(sx * 2.0, sy * 6.0, sz * 2.0, 91, 3)) * 0.05;
          const b = Math.sin((sy + w) * 14.0) * 0.5 + 0.5;
          let c = mixRgb([112, 194, 206], [174, 228, 234], b * 0.38 + 0.36);
          // Faint north polar bright hood
          c = mixRgb(c, [202, 240, 244], smooth((sy - 0.65) / 0.32) * 0.48);
          rgb = c;
          rVal = 192;
          break;
        }

        case 'neptune': {
          const w = ((isFastBoot ? noise3(sx * 3.0, sy * 7.0, sz * 3.0, 107) : fbm3(sx * 3.0, sy * 7.0, sz * 3.0, 107, 4)) - 0.5) * 0.08;
          const b = Math.sin((sy + w) * 20.0) * 0.5 + 0.5;
          let c = mixRgb([34, 72, 178], [76, 126, 228], b * 0.55 + 0.25);
          // White methane cirrus streaks
          const cirrus = smooth(((isFastBoot ? noise3(sx * 6, sy * 18, sz * 6, 163) : fbm3(sx * 6, sy * 18, sz * 6, 163, 3)) - 0.69) / 0.14);
          c = mixRgb(c, [204, 228, 255], cirrus * 0.62);
          // Great Dark Spot (-20°S, -40° lon)
          let dLon = lonDeg + 40;
          if (dLon > 180) dLon -= 360;
          if (dLon < -180) dLon += 360;
          const gds = Math.hypot(dLon / 16, (latDeg + 20) / 8);
          if (gds < 1) c = mixRgb(c, [20, 42, 122], smooth(1 - gds) * 0.78);
          rgb = c;
          rVal = 186;
          break;
        }

        case 'pluto': {
          const n = fbm3(sx * 4.2, sy * 4.2, sz * 4.2, 149, isFastBoot ? 2 : 4);
          // Tombaugh Regio bright nitrogen heart (~15°N, 175°E)
          let dLon = lonDeg - 165;
          if (dLon > 180) dLon -= 360;
          if (dLon < -180) dLon += 360;
          const heart = smooth(1 - Math.hypot(dLon / 26, (latDeg - 14) / 22));
          // Dark tholin Cthulhu Macula along equator
          const tholin =
            smooth(1 - Math.abs(latDeg + 6) / 18) *
            smooth(1 - Math.abs(lonDeg - 70) / 55);
          let c = mixRgb([144, 114, 92], [202, 178, 152], n);
          c = mixRgb(c, [92, 46, 36], tholin * 0.72);
          c = mixRgb(c, [238, 232, 220], heart * 0.92);
          rgb = c;
          hVal = 0.5 + n * 0.35 - heart * 0.1;
          rVal = 224;
          break;
        }

        case 'trappist-lava':
        case 'kepler-ember': {
          const n = ridged3(sx * 5.2, sy * 5.2, sz * 5.2, 313, 4);
          const hot = smooth((n - 0.66) / 0.24);
          rgb = mixRgb([52, 40, 38], [168, 86, 48], n * 0.72);
          if (emissive) {
            emissive[idx] = Math.round(hot * 255);
            emissive[idx + 1] = Math.round(hot * 110);
            emissive[idx + 2] = Math.round(hot * 28);
            emissive[idx + 3] = 255;
          }
          hVal = n;
          rVal = Math.round(lerp(236, 152, hot));
          break;
        }

        case 'trappist-rock': {
          const n = fbm3(sx * 4.6, sy * 4.6, sz * 4.6, 331, 4);
          const cr = sampleCraters(sx, sy, sz, craterField);
          rgb = mixRgb([118, 88, 70], [186, 148, 116], clamp01(n + cr * 0.5));
          hVal = 0.5 + n * 0.28 + cr * 0.45;
          rVal = 232;
          break;
        }

        case 'trappist-twilight':
        case 'trappist-ocean':
        case 'kepler-biosphere': {
          const n = fbm3(sx * 3.6, sy * 3.6, sz * 3.6, 353, 5);
          const landMask = archetype === 'trappist-ocean' ? 0.54 : 0.48;
          if (n > landMask) {
            const landCol: [number, number, number] =
              archetype === 'kepler-biosphere'
                ? [148, 62, 48] // crimson M-dwarf photosynthetic flora
                : archetype === 'trappist-twilight'
                  ? [110, 122, 114]
                  : [64, 124, 92];
            rgb = mixRgb(landCol, [202, 184, 156], smooth((n - landMask) / 0.28) * 0.5);
            rVal = 216;
          } else {
            rgb = mixRgb([10, 32, 72], [28, 92, 138], smooth((n - 0.2) / (landMask - 0.2)));
            rVal = 118;
          }
          const ice = smooth((absLat - 0.78) / 0.14);
          rgb = mixRgb(rgb, [232, 240, 246], ice);
          if (clouds) {
            const cn = fbm3(sx * 4.5, sy * 5.2, sz * 4.5, 421, 4);
            clouds[idx] = 248;
            clouds[idx + 1] = 248;
            clouds[idx + 2] = 252;
            clouds[idx + 3] = Math.round(smooth((cn - 0.48) / 0.26) * 195);
          }
          break;
        }

        case 'trappist-ice':
        case 'trappist-frost': {
          const n = ridged3(sx * 5.0, sy * 5.0, sz * 5.0, 389, 4);
          rgb = mixRgb([118, 156, 186], [228, 240, 248], n);
          hVal = n;
          rVal = Math.round(lerp(150, 224, n));
          break;
        }

        case 'kepler-desert': {
          const n = fbm3(sx * 4.0, sy * 4.0, sz * 4.0, 419, 5);
          const ridge = ridged3(sx * 8.0, sy * 8.0, sz * 8.0, 439, 3);
          rgb = mixRgb([138, 86, 48], [218, 168, 108], n * 0.72 + ridge * 0.28);
          hVal = n * 0.7 + ridge * 0.3;
          rVal = 236;
          break;
        }
      }

      albedo[idx] = Math.max(0, Math.min(255, Math.round(rgb[0])));
      albedo[idx + 1] = Math.max(0, Math.min(255, Math.round(rgb[1])));
      albedo[idx + 2] = Math.max(0, Math.min(255, Math.round(rgb[2])));
      albedo[idx + 3] = 255;

      rough[idx] = rVal;
      rough[idx + 1] = rVal;
      rough[idx + 2] = rVal;
      rough[idx + 3] = 255;

      height[y * w + x] = hVal;
    }
  }

  const set: PlanetTextureSet = {
    map: makeDataTexture(albedo, w, h, true),
    roughnessMap: makeDataTexture(rough, w, h, false),
    normalMap: needsNormal ? buildNormalMapFromHeight(height, w, h, archetype === 'mercury' || archetype === 'halley' ? 2.4 : 1.7) : undefined,
    cloudsMap: clouds ? makeDataTexture(clouds, w, h, true) : undefined,
    emissiveMap: emissive ? makeDataTexture(emissive, w, h, true) : undefined,
    nightLightsMap: nightLights ? makeDataTexture(nightLights, w, h, true) : undefined,
  };

  // Enforce bounded LRU eviction for 2K/4K texture sets to protect browser memory
  if (tier !== '1k') {
    highResOrder.push(cacheKey);
    while (highResOrder.length > MAX_HIGHRES_CACHED) {
      const oldest = highResOrder.shift();
      if (oldest) {
        const oldSet = textureCache.get(oldest);
        if (oldSet) disposeTextureSet(oldSet);
        textureCache.delete(oldest);
      }
    }
  }
  textureCache.set(cacheKey, set);
  return set;
}

// ─── Earth Day/Night Terminator + City Lights Shader ───────────────────────

export function createEarthDayNightMaterial(texSet: PlanetTextureSet): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: texSet.map },
      uNightMap: { value: texSet.nightLightsMap },
      uRoughnessMap: { value: texSet.roughnessMap },
      uStarPos: { value: new THREE.Vector3(0, 0, 0) },
      uNightFill: { value: 0.14 },
      uNightLightsEnabled: { value: 1.0 },
      uExposure: { value: 1.0 },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uRoughnessMap;
      uniform vec3 uStarPos;
      uniform float uNightFill;
      uniform float uNightLightsEnabled;
      uniform float uExposure;
      uniform float uLayerAlpha;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uStarPos - vWorldPos);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndl = dot(N, L);

        vec3 dayTex = texture2D(uDayMap, vUv).rgb;
        vec3 nightTex = texture2D(uNightMap, vUv).rgb;
        float rough = texture2D(uRoughnessMap, vUv).r;

        // Smooth terminator blending
        float dayFactor = smoothstep(-0.12, 0.22, ndl);
        float twilightBand = exp(-pow(ndl * 6.5, 2.0)) * 0.22;
        vec3 twilightTint = vec3(0.95, 0.48, 0.22) * twilightBand;

        // Diffuse sunlight + controllable ambient night-side fill
        float diffuse = max(ndl, 0.0);
        vec3 dayColor = dayTex * (uNightFill * 0.42 + diffuse * 1.42 * uExposure) + dayTex * twilightTint;

        // Ocean sun glint specular
        float isOcean = 1.0 - smoothstep(0.42, 0.65, rough);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 38.0) * isOcean * max(ndl, 0.0) * 0.55;

        // Golden night-side city lights strictly on dark hemisphere
        float cityMask = smoothstep(0.16, -0.18, ndl) * uNightLightsEnabled;
        vec3 cityGlow = nightTex * cityMask * 2.15;

        // Subtle atmospheric limb scatter
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        vec3 limb = vec3(0.24, 0.58, 1.0) * fresnel * (0.12 + 0.62 * dayFactor);

        vec3 color = dayColor + vec3(spec) + cityGlow + limb;
        gl_FragColor = vec4(color, uLayerAlpha);
      }
    `,
  });
}

// ─── Saturn High-Res Ring Texture + Analytical Sphere Shadow Shader ────────

export function createSaturnRingMaterial(
  spec: RingSpec,
  planetRadius: number,
  innerRadius: number,
  outerRadius: number,
): THREE.ShaderMaterial {
  const width = 1024;
  const data = new Uint8Array(width * 4);
  const cIn = hexToRgb(spec.colorInner);
  const cMid = hexToRgb(spec.colorMid);
  const cOut = hexToRgb(spec.colorOuter);

  for (let i = 0; i < width; i++) {
    const t = i / (width - 1);
    const fine =
      Math.sin(t * 210) * 0.08 + Math.sin(t * 540) * 0.05 + Math.cos(t * 95) * 0.06;
    let rgb = t < 0.5 ? mixRgb(cIn, cMid, t * 2) : mixRgb(cMid, cOut, (t - 0.5) * 2);
    let alpha = spec.opacity;

    if (spec.hasCassiniGap) {
      // C ring (translucent inner), B ring (bright dense), Cassini Division, A ring, Encke Gap, F ring
      if (t < 0.14) {
        alpha *= lerp(0.12, 0.42, t / 0.14);
        rgb = mixRgb([120, 108, 92], rgb, 0.4);
      } else if (t >= 0.14 && t < 0.58) {
        alpha *= clamp01(0.88 + fine);
      } else if (t >= 0.58 && t < 0.65) {
        // Cassini Division
        alpha *= 0.05;
      } else if (t >= 0.65 && t < 0.87) {
        alpha *= clamp01(0.76 + fine * 0.8);
      } else if (t >= 0.87 && t < 0.895) {
        // Encke Gap
        alpha *= 0.06;
      } else if (t >= 0.895 && t < 0.96) {
        alpha *= clamp01(0.55 + fine);
      } else if (t >= 0.975 && t < 0.99) {
        // Thin F Ring
        alpha *= 0.48;
      } else {
        alpha = 0;
      }
    } else {
      // Uranus / Neptune tenuous dust rings
      const env = Math.sin(t * Math.PI);
      alpha *= clamp01(env * (0.4 + Math.max(0, fine * 3.5)));
    }

    const idx = i * 4;
    data[idx] = Math.max(0, Math.min(255, Math.round(rgb[0] * (0.94 + fine * 0.6))));
    data[idx + 1] = Math.max(0, Math.min(255, Math.round(rgb[1] * (0.94 + fine * 0.6))));
    data[idx + 2] = Math.max(0, Math.min(255, Math.round(rgb[2] * (0.94 + fine * 0.6))));
    data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
  }

  const ringTex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  ringTex.wrapS = THREE.ClampToEdgeWrapping;
  ringTex.wrapT = THREE.ClampToEdgeWrapping;
  ringTex.needsUpdate = true;

  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: {
      uRingTex: { value: ringTex },
      uStarPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetRadius: { value: planetRadius },
      uInnerRadius: { value: innerRadius },
      uOuterRadius: { value: outerRadius },
      uExposure: { value: 1.0 },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vRadial;
      uniform float uInnerRadius;
      uniform float uOuterRadius;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        float r = length(position.xy);
        vRadial = (r - uInnerRadius) / max(0.001, uOuterRadius - uInnerRadius);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRingTex;
      uniform vec3 uStarPos;
      uniform vec3 uPlanetPos;
      uniform float uPlanetRadius;
      uniform float uExposure;
      uniform float uLayerAlpha;
      varying vec3 vWorldPos;
      varying float vRadial;

      void main() {
        vec4 tex = texture2D(uRingTex, vec2(clamp(vRadial, 0.0, 1.0), 0.5));
        if (tex.a < 0.015) discard;

        // Analytical sphere-ray shadow from planet onto rings
        vec3 toStar = normalize(uStarPos - vWorldPos);
        vec3 rel = vWorldPos - uPlanetPos;
        float proj = dot(rel, toStar);
        float shadow = 1.0;
        if (proj < 0.0) {
          float perpDist = length(rel - toStar * proj);
          shadow = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.08, perpDist);
        }
        float lit = 0.09 + 0.91 * shadow;
        gl_FragColor = vec4(tex.rgb * lit * 0.92 * uExposure, tex.a * uLayerAlpha);
      }
    `,
  });
}

// ─── Comet Twin Tail Shader & Coma Sprite ──────────────────────────────────

export function createCometTailMaterial(colorHex: string, opacity = 0.52): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uLayerAlpha;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // CylinderGeometry(top=0.14 at nucleus, bottom=1.4 at far tail): vUv.y=1 at nucleus, 0 at far end
        float along = clamp(vUv.y, 0.0, 1.0);
        float lengthFade = pow(along, 2.2) * smoothstep(1.0, 0.88, along);
        float edgeFade = pow(clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0), 1.9);
        float streak = 0.78 + 0.22 * sin(vUv.x * 20.0 + uTime * 1.8 - vUv.y * 6.0);
        float alpha = lengthFade * edgeFade * streak * uOpacity * uLayerAlpha;
        gl_FragColor = vec4(uColor * alpha * 1.4, alpha);
      }
    `,
  });
}

export function createComaSprite(colorHex = '#9ae6ff', scale = 2.6): THREE.Sprite {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.22, colorHex);
  g.addColorStop(0.55, 'rgba(84,197,248,0.22)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(scale, scale, 1);
  return s;
}

// ─── Procedural Brass / Obsidian / Titanium PBR Hardware ───────────────────

export function createBrassMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#a4834c';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    const shade = 0.88 + Math.sin(y * 0.45) * 0.05 + (hash3(1, y, 7, 19) - 0.5) * 0.09;
    ctx.fillStyle = `rgb(${Math.round(176 * shade)}, ${Math.round(140 * shade)}, ${Math.round(78 * shade)})`;
    ctx.fillRect(0, y, w, 1);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  return new THREE.MeshStandardMaterial({
    map,
    metalness: 0.9,
    roughness: 0.34,
    envMapIntensity: 1.15,
  });
}

export function createObsidianMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#131926'),
    metalness: 0.65,
    roughness: 0.42,
    envMapIntensity: 0.95,
  });
}

export function createTitaniumMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6f7e94'),
    metalness: 0.88,
    roughness: 0.28,
    envMapIntensity: 1.1,
  });
}

// ─── Star Photosphere Shader & Corona Sprite ───────────────────────────────

export function createStarMaterial(
  coreHex: string,
  midHex: string,
  rimHex: string,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uMidColor: { value: new THREE.Color(midHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;
      void main() {
        vPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uRimColor;
      uniform float uLayerAlpha;
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float vnoise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 5; i++) {
          v += a * vnoise(p);
          p *= 2.08;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 nPos = normalize(vPos);
        vec3 p = nPos * 4.8 + vec3(uTime * 0.06, -uTime * 0.032, uTime * 0.044);
        float macro = fbm(p + fbm(p * 1.65 - uTime * 0.07));
        // Fine boiling granulation convection cells visible up close
        float gran = fbm(nPos * 28.0 + vec3(uTime * 0.14, uTime * 0.08, -uTime * 0.1));
        float fine = vnoise(nPos * 64.0 - uTime * 0.2);
        // Active sunspot umbra / penumbra near equatorial solar belts
        float beltMask = exp(-pow(nPos.y * 2.6, 2.0));
        float spotField = fbm(nPos * 7.5 + vec3(uTime * 0.015, 0.0, 0.0));
        float sunspot = smoothstep(0.24, 0.14, spotField) * beltMask;
        float plage = smoothstep(0.68, 0.84, spotField) * beltMask;

        float mu = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float limb = pow(mu, 0.56);
        float intensity = macro * 0.52 + gran * 0.34 + fine * 0.14 + plage * 0.22;

        vec3 col = mix(uRimColor, uMidColor, smoothstep(0.06, 0.54, limb));
        col = mix(col, uCoreColor, smoothstep(0.42, 0.92, intensity * 0.68 + limb * 0.5));
        // Darken magnetic sunspot umbra cleanly
        col = mix(col, uRimColor * 0.18, sunspot * 0.85);
        float rimGlow = pow(1.0 - mu, 3.2) * 0.78;
        gl_FragColor = vec4(col * (1.06 + rimGlow), uLayerAlpha);
      }
    `,
  });
}

export function createCoronaSprite(colorHex: string, scale: number): THREE.Sprite {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0.0, 'rgba(255, 250, 234, 0.85)');
  g.addColorStop(0.18, `${colorHex}bb`);
  g.addColorStop(0.46, `${colorHex}33`);
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

export function createAtmosphereMaterial(
  colorHex: string,
  intensity = 0.65,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uStarPos: { value: new THREE.Vector3(0, 0, 0) },
      uLayerAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform vec3 uStarPos;
      uniform float uLayerAlpha;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uStarPos - vWorldPos);
        // BackSide normal faces away from camera across the rear hemisphere (mu = 0 at outer rim, 1 behind center)
        float mu = clamp(-dot(vWorldNormal, V), 0.0, 1.0);
        float limbBand = smoothstep(0.0, 0.30, mu) * smoothstep(0.60, 0.34, mu);
        float rim = pow(limbBand, 1.45);
        float sunSide = 0.22 + 0.78 * smoothstep(-0.35, 0.45, dot(-vWorldNormal, L));
        gl_FragColor = vec4(uColor * uIntensity * rim * sunSide * 1.35, rim * uIntensity * uLayerAlpha);
      }
    `,
  });
}

// ─── Deep-Space Sky Dome & Multi-Spectral Starfield ────────────────────────

export function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(6800, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      float hash(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
      }
      float noise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 base = mix(vec3(0.012, 0.016, 0.032), vec3(0.004, 0.006, 0.014), abs(d.y));
        // Subtle tilted Milky Way galactic band
        float gal = d.y * 0.62 + d.x * 0.56 - d.z * 0.55;
        float band = exp(-pow(gal * 4.4, 2.0));
        float dust = noise(d * 8.5) * 0.6 + noise(d * 19.0) * 0.4;
        float darkRift = 1.0 - smoothstep(0.42, 0.72, noise(d * 13.0 + 3.0)) * 0.68;
        vec3 milky = vec3(0.052, 0.068, 0.118) * band * dust * darkRift;
        vec3 warmCore = vec3(0.088, 0.064, 0.044) * band * pow(max(0.0, dot(d, normalize(vec3(0.7, -0.1, 0.7)))), 3.0) * dust;
        gl_FragColor = vec4(base + milky + warmCore, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky_dome';
  return mesh;
}

export function createStarfield(count = 4200): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const spectral: Array<[number, number, number]> = [
    [0.74, 0.85, 1.0],
    [0.95, 0.97, 1.0],
    [1.0, 0.95, 0.86],
    [1.0, 0.83, 0.62],
  ];

  for (let i = 0; i < count; i++) {
    const r = lerp(3200, 5800, hash3(i, 1, 3, 777));
    const u = hash3(i, 2, 5, 777);
    const v = hash3(i, 3, 7, 777);
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const spec = spectral[Math.floor(hash3(i, 4, 11, 777) * spectral.length)];
    const b = lerp(0.32, 1.0, Math.pow(hash3(i, 5, 13, 777), 1.6));
    colors[i * 3] = spec[0] * b;
    colors[i * 3 + 1] = spec[1] * b;
    colors[i * 3 + 2] = spec[2] * b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 1.35,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'starfield_points';
  return pts;
}

export function createAsteroidMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8e857a'),
    roughness: 0.92,
    metalness: 0.08,
    envMapIntensity: 0.14,
  });
}
