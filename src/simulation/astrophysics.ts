import * as satellite from 'satellite.js';
import type { CosmicScaleRegime, SatelliteTleRecord } from '../types/universe';

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371.0;

// ─── 10-Layer Cosmic Powers-of-Ten Scale Regime Definitions ────────────────

export interface ScaleRegimeMeta {
  id: CosmicScaleRegime;
  label: string;
  shortLabel: string;
  minExp: number;
  maxExp: number;
  anchorExp: number;
  description: string;
}

export const COSMIC_SCALE_MIN = 0.0;   // ~1 m (Spacecraft & Surface Hardware)
export const COSMIC_SCALE_MAX = 26.6;  // ~4×10²⁶ m (~46.5 Gly / CMB Horizon)

export const COSMIC_REGIMES: ScaleRegimeMeta[] = [
  {
    id: 'surface-probe',
    label: 'Spacecraft & Probes',
    shortLabel: 'Probes',
    minExp: 0.0,
    maxExp: 4.2,
    anchorExp: 2.1,
    description: 'Close-up 3D hardware: ISS truss & solar wings, JWST gold mirror, and Voyager antenna dish.',
  },
  {
    id: 'karman-atmosphere',
    label: 'Atmosphere & Kármán Line',
    shortLabel: 'Sky',
    minExp: 4.2,
    maxExp: 6.9,
    anchorExp: 5.55,
    description: 'Troposphere, ozone stratosphere, 100 km Kármán space boundary, and polar auroral ovals.',
  },
  {
    id: 'earth-orbit',
    label: 'Earth & LEO Shells',
    shortLabel: 'LEO',
    minExp: 6.9,
    maxExp: 7.8,
    anchorExp: 7.35,
    description: 'Hundreds of live CelesTrak satellites (ISS, Starlink, Hubble, NOAA) inside Earth’s magnetosphere.',
  },
  {
    id: 'cislunar',
    label: 'Moon, GEO & Lagrange',
    shortLabel: 'Moon',
    minExp: 7.8,
    maxExp: 9.1,
    anchorExp: 8.45,
    description: '35,786 km Geostationary belt, real Moon orbit, and Sun–Earth Lagrange points L1–L5.',
  },
  {
    id: 'inner-sol',
    label: 'Inner Terrestrial Worlds',
    shortLabel: 'Inner',
    minExp: 9.1,
    maxExp: 11.2,
    anchorExp: 10.6,
    description: 'Mercury, Venus, Earth, Mars, Goldilocks habitable zone, and Parker Solar Probe.',
  },
  {
    id: 'solar-system',
    label: 'Full Solar System',
    shortLabel: 'Sol',
    minExp: 11.2,
    maxExp: 12.8,
    anchorExp: 11.95,
    description: 'Exact JPL Horizons planets from Sun to Neptune, asteroid belt, Pluto, 1P/Halley & solar wind.',
  },
  {
    id: 'kuiper-heliopause',
    label: 'Kuiper & Heliopause',
    shortLabel: 'Kuiper',
    minExp: 12.8,
    maxExp: 14.1,
    anchorExp: 13.45,
    description: 'Frozen trans-Neptunian dwarf worlds, Termination Shock, Heliopause bow shock & Voyager 1/2.',
  },
  {
    id: 'oort-cloud',
    label: 'Oort Cloud Halo',
    shortLabel: 'Oort',
    minExp: 14.1,
    maxExp: 15.8,
    anchorExp: 15.0,
    description: 'Spherical halo of trillions of icy long-period comets extending to 100,000 AU (1.6 ly).',
  },
  {
    id: 'other-star-systems',
    label: 'Other Star Systems',
    shortLabel: 'Systems',
    minExp: 15.8,
    maxExp: 17.1,
    anchorExp: 16.45,
    description: '12 alien solar systems side by side: TRAPPIST-1, Kepler-90, Kepler-186, Tau Ceti, 55 Cancri & more.',
  },
  {
    id: 'interstellar',
    label: 'Gaia Stars & Exoplanets',
    shortLabel: 'Gaia',
    minExp: 17.1,
    maxExp: 18.5,
    anchorExp: 17.8,
    description: 'Live ESA Gaia DR3 bright stars and 6,000+ confirmed NASA exoplanets mapped in 3D coordinates.',
  },
  {
    id: 'stellar-nurseries',
    label: 'Nebulae & Star Clusters',
    shortLabel: 'Nebulae',
    minExp: 18.5,
    maxExp: 19.3,
    anchorExp: 18.9,
    description: 'Sculpted 3D emission nurseries & clusters: Orion M42, Ring M57, Helix, Crab, Carina & Omega Cen.',
  },
  {
    id: 'compact-objects',
    label: 'Black Holes & Pulsars',
    shortLabel: 'Black Holes',
    minExp: 19.3,
    maxExp: 20.1,
    anchorExp: 19.7,
    description: 'Sgr A*, M87*, Phoenix A*, Cygnus X-1, OJ 287 binary SMBH, Crab/Vela pulsars & magnetars.',
  },
  {
    id: 'unexplained-anomalies',
    label: 'Exotic & Theoretical Shapes',
    shortLabel: 'Exotic',
    minExp: 20.1,
    maxExp: 20.9,
    anchorExp: 20.5,
    description: 'Candidate & hypothetical shapes: Wormhole, White Hole, Dyson Swarm, Rogue Planet & Cosmic String.',
  },
  {
    id: 'galactic',
    label: 'Milky Way Galaxy',
    shortLabel: 'Milky Way',
    minExp: 20.9,
    maxExp: 22.0,
    anchorExp: 21.45,
    description: '105,700 ly barred-spiral disk holding 100–400 billion stars, systems, clusters & Sgr A*.',
  },
  {
    id: 'local-group-galaxies',
    label: 'Other Galaxies (3D Shapes)',
    shortLabel: 'Galaxies',
    minExp: 22.0,
    maxExp: 23.3,
    anchorExp: 22.65,
    description: 'Andromeda M31, Hoag’s Ring, Cartwheel, Sombrero M104, Antennae merger, Centaurus A & M87 jet.',
  },
  {
    id: 'galaxy-clusters',
    label: 'Clusters & Quasars',
    shortLabel: 'Clusters',
    minExp: 23.3,
    maxExp: 24.4,
    anchorExp: 23.85,
    description: 'Virgo, Coma, Perseus, Great Attractor, Shapley Supercluster & quasars like 3C 273 & TON 618.',
  },
  {
    id: 'cosmic-web',
    label: 'Laniakea & Cosmic Web',
    shortLabel: 'Web',
    minExp: 24.4,
    maxExp: 25.5,
    anchorExp: 24.95,
    description: 'SDSS-style dark-matter filaments, Sloan Great Wall & vast cosmic voids spanning hundreds of Mly.',
  },
  {
    id: 'observable-horizon',
    label: 'CMB & Observable Horizon',
    shortLabel: 'CMB',
    minExp: 25.5,
    maxExp: 26.6,
    anchorExp: 26.1,
    description: 'Cosmological redshift shells (z = 1, 3, 14.3) and Planck Cosmic Microwave Background (z = 1100).',
  },
];

export function scaleExponentToRegime(exp: number): CosmicScaleRegime {
  for (const r of COSMIC_REGIMES) {
    if (exp < r.maxExp) return r.id;
  }
  return 'observable-horizon';
}

/** Smooth cross-fade weight [0, 1] enabling silky fly-through blending across adjacent cosmic layers */
export function regimeOpacity(exp: number, target: CosmicScaleRegime): number {
  const meta = COSMIC_REGIMES.find((r) => r.id === target);
  if (!meta) return 0;
  const fade = 0.85;
  if (exp >= meta.minExp && exp <= meta.maxExp) return 1;
  const dist = exp < meta.minExp ? meta.minExp - exp : exp - meta.maxExp;
  if (dist >= fade) return 0;
  const t = 1 - dist / fade;
  return t * t * (3 - 2 * t);
}

/** Scale-matched free-flight readout speed label (m/s, km/s, AU/s, ly/s, Mly/s) */
export function formatFlightVelocity(exp: number, throttleRatio: number): string {
  const baseMetersPerSec = Math.pow(10, Math.max(0.5, exp - 1.35)) * Math.max(0.01, throttleRatio);
  if (baseMetersPerSec < 1e3) return `${baseMetersPerSec.toFixed(0)} m/s`;
  if (baseMetersPerSec < 1.496e10) return `${(baseMetersPerSec / 1e3).toFixed(baseMetersPerSec < 1e6 ? 1 : 0)} km/s`;
  const auS = baseMetersPerSec / 1.495978707e11;
  if (auS < 1e4) return `${auS < 10 ? auS.toFixed(2) : Math.round(auS).toLocaleString()} AU/s`;
  const lyS = baseMetersPerSec / 9.4607304725808e15;
  if (lyS < 1e6) return `${lyS < 100 ? lyS.toFixed(1) : Math.round(lyS).toLocaleString()} ly/s`;
  return `${(lyS / 1e6).toFixed(2)} Mly/s`;
}

export function formatScaleDistance(exp: number): string {
  const meters = Math.pow(10, exp);
  if (meters < 1000) return `${meters < 10 ? meters.toFixed(1) : Math.round(meters)} m`;
  if (meters < 1e9) return `${Math.round(meters / 1000).toLocaleString()} km`;
  const au = meters / 1.495978707e11;
  if (au < 2000) return `${au < 10 ? au.toFixed(2) : Math.round(au).toLocaleString()} AU`;
  const ly = meters / 9.4607304725808e15;
  if (ly < 1e6) return `${ly < 100 ? ly.toFixed(1) : Math.round(ly).toLocaleString()} ly`;
  if (ly < 1e9) return `${(ly / 1e6).toFixed(ly < 1e7 ? 2 : 1)} Mly`;
  return `${(ly / 1e9).toFixed(1)} Gly`;
}

// ─── Equatorial RA/Dec + Distance -> Three.js Y-Up Cartesian ───────────────

export function raDecDistToCartesian(
  raDeg: number,
  decDeg: number,
  dist: number,
): { x: number; y: number; z: number } {
  const ra = raDeg * DEG_TO_RAD;
  const dec = decDeg * DEG_TO_RAD;
  const cosD = Math.cos(dec);
  return {
    x: dist * cosD * Math.cos(ra),
    y: dist * Math.sin(dec),
    z: -dist * cosD * Math.sin(ra),
  };
}

// ─── Gaia BP−RP Photometric Color Index -> Effective Temperature / RGB ─────

export function bpRpToTempK(bpRp: number): number {
  // Empirical Gaia DR3 main-sequence approximation (Ballesteros / Mucciarelli fit)
  const x = Math.max(-0.5, Math.min(4.0, bpRp));
  const t = 4600 * (1 / (0.92 * x + 1.7) + 1 / (0.92 * x + 0.62));
  return Math.max(2200, Math.min(35000, t));
}

export function bpRpToHex(bpRp: number): string {
  return tempToBlackbodyHex(bpRpToTempK(bpRp));
}

// ─── Blackbody Color & Wien's Displacement Law ─────────────────────────────

export function wienPeakNm(tempK: number): number {
  const t = Math.max(200, tempK);
  return 2.897771955e6 / t;
}

export function tempToBlackbodyHex(tempK: number): string {
  const t = Math.max(1000, Math.min(40000, tempK)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function planckSpectralCurve(
  tempK: number,
  minNm = 100,
  maxNm = 2000,
  samples = 64,
): Array<{ nm: number; value: number }> {
  const h = 6.62607015e-34;
  const c = 2.99792458e8;
  const k = 1.380649e-23;
  const T = Math.max(300, tempK);
  const raw = (nm: number) => {
    const lam = nm * 1e-9;
    const x = (h * c) / (lam * k * T);
    if (x > 700) return 0;
    return (1 / Math.pow(lam, 5)) / (Math.exp(x) - 1);
  };
  const peak = raw(wienPeakNm(T)) || 1;
  const out: Array<{ nm: number; value: number }> = [];
  for (let i = 0; i < samples; i++) {
    const nm = minNm + ((maxNm - minNm) * i) / (samples - 1);
    out.push({ nm, value: Math.min(1, raw(nm) / peak) });
  }
  return out;
}

// ─── Flat ΛCDM Cosmology (Planck 2018: H0=67.4, Ωm=0.315, ΩΛ=0.685) ────────

export interface CosmologyResult {
  redshift: number;
  comovingMly: number;
  lookbackGyr: number;
  ageAtEmissionGyr: number;
  recessionKms: number;
  scaleFactor: number;
}

const H0 = 67.4;
const OM_M = 0.315;
const OM_R = 9.0e-5;
const OM_L = 1 - OM_M - OM_R;
const C_KMS = 299792.458;
const HUBBLE_TIME_GYR = 977.8 / H0;
const UNIVERSE_AGE_GYR = 13.787;
const MPC_TO_MLY = 3.261563777;

function E_z(z: number): number {
  return Math.sqrt(OM_R * Math.pow(1 + z, 4) + OM_M * Math.pow(1 + z, 3) + OM_L);
}

export function computeCosmologyFromRedshift(zRaw: number): CosmologyResult {
  const z = Math.max(0, Math.min(1150, zRaw));
  if (z === 0) {
    return {
      redshift: 0,
      comovingMly: 0,
      lookbackGyr: 0,
      ageAtEmissionGyr: UNIVERSE_AGE_GYR,
      recessionKms: 0,
      scaleFactor: 1,
    };
  }

  const steps = 160;
  const maxU = Math.log(1 + z);
  let dcInt = 0;
  let tInt = 0;
  for (let i = 0; i < steps; i++) {
    const u0 = (i / steps) * maxU;
    const u1 = ((i + 1) / steps) * maxU;
    const um = 0.5 * (u0 + u1);
    const du = u1 - u0;
    const zm = Math.exp(um) - 1;
    const ez = E_z(zm);
    const dz = Math.exp(um) * du;
    dcInt += dz / ez;
    tInt += dz / ((1 + zm) * ez);
  }

  const comovingMpc = (C_KMS / H0) * dcInt;
  const comovingMly = comovingMpc * MPC_TO_MLY;
  const lookbackGyr = Math.min(UNIVERSE_AGE_GYR, HUBBLE_TIME_GYR * tInt);
  const ageAtEmissionGyr = Math.max(0.00038, UNIVERSE_AGE_GYR - lookbackGyr);

  const beta = ((1 + z) ** 2 - 1) / ((1 + z) ** 2 + 1);
  const recessionKms = z < 0.25 ? C_KMS * beta : C_KMS * z;

  return {
    redshift: z,
    comovingMly,
    lookbackGyr,
    ageAtEmissionGyr,
    recessionKms,
    scaleFactor: 1 / (1 + z),
  };
}

// ─── Real SGP4 Satellite Propagation via satellite.js ──────────────────────

export interface PropagatedSatellite {
  noradId: number;
  name: string;
  positionKm: { x: number; y: number; z: number };
  latDeg: number;
  lonDeg: number;
  altKm: number;
  speedKms: number;
  inSunlight: boolean;
}

const satrecCache = new Map<string, satellite.SatRec>();

function getSatRec(rec: SatelliteTleRecord): satellite.SatRec {
  const key = `${rec.noradId}:${rec.line1}`;
  let sr = satrecCache.get(key);
  if (!sr) {
    sr = satellite.twoline2satrec(rec.line1, rec.line2);
    if (satrecCache.size > 1500) satrecCache.clear();
    satrecCache.set(key, sr);
  }
  return sr;
}

/** Fast SGP4 ECI-only position for instanced swarms (no geodetic overhead) */
export function propagateSatellitePositionKm(
  rec: SatelliteTleRecord,
  dateUtc: Date,
): { x: number; y: number; z: number } | null {
  try {
    const sr = getSatRec(rec);
    const pv = satellite.propagate(sr, dateUtc);
    if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
    return { x: pv.position.x, y: pv.position.z, z: -pv.position.y };
  } catch {
    return null;
  }
}

export function propagateSatelliteAtTime(
  rec: SatelliteTleRecord,
  dateUtc: Date,
): PropagatedSatellite | null {
  try {
    const sr = getSatRec(rec);
    const pv = satellite.propagate(sr, dateUtc);
    if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
    if (!pv.velocity || typeof pv.velocity === 'boolean') return null;

    const posEci = pv.position;
    const velEci = pv.velocity;
    const gmst = satellite.gstime(dateUtc);
    const geo = satellite.eciToGeodetic(posEci, gmst);

    const latDeg = satellite.degreesLat(geo.latitude);
    const lonDeg = satellite.degreesLong(geo.longitude);
    const altKm = geo.height;
    const speedKms = Math.hypot(velEci.x, velEci.y, velEci.z);

    const dayOfYear = (Date.UTC(dateUtc.getUTCFullYear(), dateUtc.getUTCMonth(), dateUtc.getUTCDate()) - Date.UTC(dateUtc.getUTCFullYear(), 0, 0)) / 86400000;
    const sunRa = ((dayOfYear - 80) / 365.25) * Math.PI * 2;
    const sx = Math.cos(sunRa);
    const sy = Math.sin(sunRa);
    const proj = posEci.x * sx + posEci.y * sy;
    const perpSq = posEci.x * posEci.x + posEci.y * posEci.y + posEci.z * posEci.z - proj * proj;
    const inSunlight = proj > 0 || perpSq > EARTH_RADIUS_KM * EARTH_RADIUS_KM;

    return {
      noradId: rec.noradId,
      name: rec.name,
      positionKm: { x: posEci.x, y: posEci.z, z: -posEci.y },
      latDeg,
      lonDeg,
      altKm,
      speedKms,
      inSunlight,
    };
  } catch {
    return null;
  }
}

export function sampleSatelliteGroundTrack(
  rec: SatelliteTleRecord,
  startUtc: Date,
  minutesSpan = 95,
  steps = 72,
): Array<{ latDeg: number; lonDeg: number; altKm: number; xKm: number; yKm: number; zKm: number }> {
  const pts: Array<{ latDeg: number; lonDeg: number; altKm: number; xKm: number; yKm: number; zKm: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = new Date(startUtc.getTime() + (i / steps) * minutesSpan * 60_000);
    const p = propagateSatelliteAtTime(rec, t);
    if (p) {
      pts.push({
        latDeg: p.latDeg,
        lonDeg: p.lonDeg,
        altKm: p.altKm,
        xKm: p.positionKm.x,
        yKm: p.positionKm.y,
        zKm: p.positionKm.z,
      });
    }
  }
  return pts;
}

export function formatRaDec(raDeg: number, decDeg: number): string {
  const hTotal = (((raDeg % 360) + 360) % 360) / 15;
  const rh = Math.floor(hTotal);
  const rm = Math.floor((hTotal - rh) * 60);
  const dSign = decDeg >= 0 ? '+' : '−';
  const dAbs = Math.abs(decDeg);
  const dd = Math.floor(dAbs);
  const dm = Math.floor((dAbs - dd) * 60);
  return `${String(rh).padStart(2, '0')}h ${String(rm).padStart(2, '0')}m · ${dSign}${String(dd).padStart(2, '0')}° ${String(dm).padStart(2, '0')}′`;
}
