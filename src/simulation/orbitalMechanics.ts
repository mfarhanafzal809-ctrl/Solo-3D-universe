import type { CelestialBodyData, OrbitScaleMode, StarSystemData } from '../data/starSystems';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;
const AU_TO_KM = 149597870.7;
const SPEED_OF_LIGHT_KMS = 299792.458;
const GM_SUN_AU3_DAY2 = 2.9591220828559115e-4;
const GM_SUN_KM3_S2 = 1.32712440018e11;
const EARTH_ORBIT_VEL_KMS = 29.7846918;
const SOLAR_CONSTANT_WM2 = 1361.0; // Total Solar Irradiance at 1 AU
export const J2000_JD = 2451545.0; // 2000-01-01 12:00:00 UTC

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface OrbitalState {
  /** Heliocentric ecliptic position in Three.js scene units (Y up, XZ ecliptic plane) */
  position: Vec3;
  /** True heliocentric ecliptic position in Astronomical Units (AU) */
  heliocentricAu: Vec3;
  /** True anomaly in radians [0, 2π) */
  trueAnomalyRad: number;
  /** Eccentric anomaly in radians [0, 2π) */
  eccentricAnomalyRad: number;
  /** Mean anomaly in radians [0, 2π) */
  meanAnomalyRad: number;
  /** Instantaneous distance from host star in AU */
  distanceAu: number;
  /** Instantaneous distance from host star in million km */
  distanceMillionKm: number;
  /** Instantaneous orbital speed in km/s via vis-viva */
  velocityKms: number;
  /** One-way light travel time from star in minutes */
  lightTimeMinutes: number;
  /** Incident stellar flux in W/m² */
  irradianceWm2: number;
  /** Orbit completion fraction [0, 1) */
  orbitPhase: number;
}

export interface TelemetrySnapshot {
  bodyId: string;
  julianDate: number;
  heliocentricAu: Vec3;
  distanceAu: number;
  distanceMillionKm: number;
  earthDistanceAu: number | null;
  earthDistanceMillionKm: number | null;
  earthLightTimeMinutes: number | null;
  apparentMagnitude: number | null;
  angularDiameterArcsec: number | null;
  raLabel: string | null;
  decLabel: string | null;
  perihelionAu: number;
  aphelionAu: number;
  velocityKms: number;
  irradianceWm2: number;
  lightTimeMinutes: number;
  trueAnomalyDeg: number;
  orbitPhase: number;
}

export interface HohmannTransferResult {
  fromName: string;
  toName: string;
  transferSemiMajorAu: number;
  deltaVDepartKms: number;
  deltaVArriveKms: number;
  totalDeltaVKms: number;
  transitDays: number;
  synodicDays: number | null;
}

/**
 * Convert a JavaScript UTC Date (or ms timestamp) to Astronomical Julian Date (JD).
 * Verified: J2000.0 (2000-01-01T12:00:00Z) => 2451545.0
 */
export function dateToJulianDate(utcMs: number): number {
  return utcMs / 86400000 + 2440587.5;
}

/**
 * Convert Astronomical Julian Date (JD) back to JavaScript UTC ms timestamp.
 */
export function julianDateToUtcMs(jd: number): number {
  return (jd - 2440587.5) * 86400000;
}

/**
 * Normalize angle in degrees to [0, 360).
 */
export function normalizeAngleDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * Normalize angle in radians to [0, 2π).
 */
export function normalizeAngleRad(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Solve Kepler's equation M = E - e * sin(E) using Newton-Raphson (supports high-e comets like Halley e=0.967).
 */
export function solveKeplerEquation(meanAnomalyRad: number, eccentricity: number): number {
  const M = normalizeAngleRad(meanAnomalyRad);
  const e = Math.max(0, Math.min(0.99, eccentricity));
  if (e < 1e-9) return M;

  // For extreme eccentricities (comets), start near M + sign(sin M) * 0.85 * e or PI
  let E = e > 0.85 ? (M < Math.PI ? M + 0.85 * e : M - 0.85 * e) : M + e * Math.sin(M) + 0.5 * e * e * Math.sin(2 * M);
  for (let i = 0; i < 16; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const delta = f / Math.max(1e-7, fp);
    E -= delta;
    if (Math.abs(delta) < 1e-11) break;
  }
  return normalizeAngleRad(E);
}

/**
 * Rotate orbital-plane coords into Three.js ecliptic coordinates (XZ plane, +Y north ecliptic pole).
 */
function rotateOrbitalToEcliptic(
  xOrb: number,
  zOrb: number,
  inclinationRad: number,
  ascendingNodeRad: number,
  argPeriapsisRad: number,
): Vec3 {
  const cosW = Math.cos(argPeriapsisRad);
  const sinW = Math.sin(argPeriapsisRad);
  const cosO = Math.cos(ascendingNodeRad);
  const sinO = Math.sin(ascendingNodeRad);
  const cosI = Math.cos(inclinationRad);
  const sinI = Math.sin(inclinationRad);

  const x1 = xOrb * cosW - zOrb * sinW;
  const z1 = xOrb * sinW + zOrb * cosW;

  const y2 = z1 * sinI;
  const z2 = z1 * cosI;

  return {
    x: x1 * cosO - z2 * sinO,
    y: y2,
    z: x1 * sinO + z2 * cosO,
  };
}

/**
 * Map a real physical distance (in AU) to Three.js scene radius under the chosen OrbitScaleMode.
 */
export function mapOrbitRadiusToScene(
  body: CelestialBodyData,
  rAu: number,
  mode: OrbitScaleMode,
): number {
  if (body.kind === 'star' || body.semiMajorAxisAu <= 0) return 0;
  const ratio = rAu / body.semiMajorAxisAu;
  if (mode === 'orrery') {
    if (body.kind === 'comet') {
      // Compress comet swings into [7.2, ~105] scene units while preserving Halley exact scale <= 38 AU
      if (rAu <= 38) {
        return 6.0 + Math.pow(Math.max(0, rAu), 0.72) * 5.2;
      }
      const base38 = 6.0 + Math.pow(38, 0.72) * 5.2;
      return Math.min(108, base38 + Math.log10(1 + (rAu - 38)) * 12);
    }
    return body.orreryOrbitRadius * ratio;
  }
  if (mode === 'log') {
    return 8.5 + Math.log10(1 + rAu * 12) * 28.5;
  }
  // 'true': strictly proportional AU scale (1 AU = 12 scene units for Sol; scaled for compact exoplanets)
  const scaleAu = body.id.startsWith('trappist') ? 950 : body.id.startsWith('kepler') ? 130 : 12;
  return rAu * scaleAu;
}

/**
 * Compute full heliocentric orbital state at exact Astronomical Julian Date (JD).
 * Uses real NASA/JPL J2000 secular elements + outer-planet perturbation terms where present.
 */
export function computeOrbitalStateAtJD(
  body: CelestialBodyData,
  julianDate: number,
  system: StarSystemData,
  scaleMode: OrbitScaleMode = 'orrery',
): OrbitalState {
  if (body.kind === 'star' || body.semiMajorAxisAu <= 0) {
    return {
      position: { x: 0, y: 0, z: 0 },
      heliocentricAu: { x: 0, y: 0, z: 0 },
      trueAnomalyRad: 0,
      eccentricAnomalyRad: 0,
      meanAnomalyRad: 0,
      distanceAu: 0,
      distanceMillionKm: 0,
      velocityKms: 0,
      lightTimeMinutes: 0,
      irradianceWm2: 0,
      orbitPhase: 0,
    };
  }

  let a = body.semiMajorAxisAu;
  let e = body.eccentricity;
  let iDeg = body.inclinationDeg;
  let omegaDeg = body.ascendingNodeDeg;
  let wDeg = body.argPeriapsisDeg;
  let Mdeg: number;

  if (body.jpl) {
    const T = (julianDate - J2000_JD) / 36525.0; // Julian centuries since J2000.0
    const j = body.jpl;
    a = j.a0 + j.aDot * T;
    e = Math.max(0, Math.min(0.99, j.e0 + j.eDot * T));
    iDeg = j.i0 + j.iDot * T;
    const L = j.L0 + j.LDot * T;
    const wBar = j.wBar0 + j.wBarDot * T;
    omegaDeg = j.omega0 + j.omegaDot * T;
    wDeg = wBar - omegaDeg;

    Mdeg = L - wBar;
    // Outer-planet perturbation correction terms (Standish Table 2a)
    if (j.b !== undefined && j.c !== undefined && j.s !== undefined && j.f !== undefined) {
      const fRad = j.f * T * DEG_TO_RAD;
      Mdeg += j.b * T * T + j.c * Math.cos(fRad) + j.s * Math.sin(fRad);
    }
  } else {
    // Exoplanet systems referenced to J2000 epoch
    const daysSinceJ2000 = julianDate - J2000_JD;
    Mdeg = body.initialMeanAnomalyDeg + (daysSinceJ2000 / body.orbitalPeriodDays) * 360;
  }

  const meanAnomalyRad = normalizeAngleRad(Mdeg * DEG_TO_RAD);
  const eccentricAnomalyRad = solveKeplerEquation(meanAnomalyRad, e);

  const sinE = Math.sin(eccentricAnomalyRad);
  const cosE = Math.cos(eccentricAnomalyRad);
  const sqrtFactor = Math.sqrt(Math.max(0, 1 - e * e));
  const trueAnomalyRad = normalizeAngleRad(Math.atan2(sqrtFactor * sinE, cosE - e));

  const distanceAu = a * (1 - e * cosE);
  const distanceMillionKm = (distanceAu * AU_TO_KM) / 1e6;

  // True heliocentric AU vector in orbital plane -> ecliptic
  const xAuOrb = a * (cosE - e);
  const zAuOrb = -a * sqrtFactor * sinE;
  const incRad = iDeg * DEG_TO_RAD;
  const nodeRad = omegaDeg * DEG_TO_RAD;
  const argPRad = wDeg * DEG_TO_RAD;

  const heliocentricAu = rotateOrbitalToEcliptic(xAuOrb, zAuOrb, incRad, nodeRad, argPRad);

  // Visual Three.js scene position obeying selected scale mode
  const sceneR = mapOrbitRadiusToScene(body, distanceAu, scaleMode);
  const scaleFactor = distanceAu > 0 ? sceneR / distanceAu : 0;
  const position: Vec3 = {
    x: heliocentricAu.x * scaleFactor,
    y: heliocentricAu.y * scaleFactor,
    z: heliocentricAu.z * scaleFactor,
  };

  // Vis-viva velocity (km/s)
  const visViva = Math.max(0, system.starMassSolar * (2 / distanceAu - 1 / a));
  const velocityKms = EARTH_ORBIT_VEL_KMS * Math.sqrt(visViva);
  const lightTimeMinutes = (distanceAu * AU_TO_KM) / SPEED_OF_LIGHT_KMS / 60;
  const irradianceWm2 = (SOLAR_CONSTANT_WM2 * system.starLuminositySolar) / (distanceAu * distanceAu);

  return {
    position,
    heliocentricAu,
    trueAnomalyRad,
    eccentricAnomalyRad,
    meanAnomalyRad,
    distanceAu,
    distanceMillionKm,
    velocityKms,
    lightTimeMinutes,
    irradianceWm2,
    orbitPhase: meanAnomalyRad / TWO_PI,
  };
}

/**
 * Sample closed 3D orbit curve under the active scale mode and Julian Date epoch.
 */
export function sampleOrbitPath(
  body: CelestialBodyData,
  julianDate: number,
  scaleMode: OrbitScaleMode = 'orrery',
  segments = 160,
): Vec3[] {
  if (body.kind === 'star' || body.semiMajorAxisAu <= 0) return [];
  const T = (julianDate - J2000_JD) / 36525.0;
  const a = body.jpl ? body.jpl.a0 + body.jpl.aDot * T : body.semiMajorAxisAu;
  const e = body.jpl ? Math.max(0, Math.min(0.99, body.jpl.e0 + body.jpl.eDot * T)) : body.eccentricity;
  const incRad = (body.jpl ? body.jpl.i0 + body.jpl.iDot * T : body.inclinationDeg) * DEG_TO_RAD;
  const nodeRad = (body.jpl ? body.jpl.omega0 + body.jpl.omegaDot * T : body.ascendingNodeDeg) * DEG_TO_RAD;
  const argPRad = (body.jpl ? body.jpl.wBar0 + body.jpl.wBarDot * T - (body.jpl.omega0 + body.jpl.omegaDot * T) : body.argPeriapsisDeg) * DEG_TO_RAD;
  const sqrtFactor = Math.sqrt(Math.max(0, 1 - e * e));

  const pts: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const E = (i / segments) * TWO_PI;
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const rAu = a * (1 - e * cosE);
    const sceneR = mapOrbitRadiusToScene(body, rAu, scaleMode);
    const sf = rAu > 0 ? sceneR / rAu : 0;
    const xAu = a * (cosE - e);
    const zAu = -a * sqrtFactor * sinE;
    const p = rotateOrbitalToEcliptic(xAu, zAu, incRad, nodeRad, argPRad);
    pts.push({ x: p.x * sf, y: p.y * sf, z: p.z * sf });
  }
  return pts;
}

/**
 * Convert geocentric ecliptic vector (AU) to approximate equatorial Right Ascension & Declination.
 */
function eclipticToRaDec(dx: number, dyEcl: number, dzEcl: number): { raLabel: string; decLabel: string } {
  // Note: Three.js ecliptic uses Y-up north, Z-south-ish; standard obliquity of ecliptic ε = 23.4393°
  const eps = 23.4393 * DEG_TO_RAD;
  const x = dx;
  const y = -dzEcl; // standard ecliptic Y
  const z = dyEcl;  // standard ecliptic Z (north)

  const xEq = x;
  const yEq = y * Math.cos(eps) - z * Math.sin(eps);
  const zEq = y * Math.sin(eps) + z * Math.cos(eps);
  const r = Math.hypot(xEq, yEq, zEq) || 1;

  let raDeg = Math.atan2(yEq, xEq) * RAD_TO_DEG;
  raDeg = normalizeAngleDeg(raDeg);
  const raHoursTotal = raDeg / 15;
  const rh = Math.floor(raHoursTotal);
  const rm = Math.floor((raHoursTotal - rh) * 60);

  const decDeg = Math.asin(Math.max(-1, Math.min(1, zEq / r))) * RAD_TO_DEG;
  const dSign = decDeg >= 0 ? '+' : '−';
  const dAbs = Math.abs(decDeg);
  const dd = Math.floor(dAbs);
  const dm = Math.floor((dAbs - dd) * 60);

  return {
    raLabel: `${String(rh).padStart(2, '0')}h ${String(rm).padStart(2, '0')}m`,
    decLabel: `${dSign}${String(dd).padStart(2, '0')}° ${String(dm).padStart(2, '0')}′`,
  };
}

/**
 * Build complete real-time telemetry snapshot at Julian Date JD.
 */
export function buildTelemetrySnapshot(
  body: CelestialBodyData,
  julianDate: number,
  system: StarSystemData,
): TelemetrySnapshot {
  const state = computeOrbitalStateAtJD(body, julianDate, system, 'orrery');
  const earth = system.id === 'sol' ? system.bodies.find((b) => b.id === 'earth') : undefined;

  let earthDistanceAu: number | null = null;
  let earthDistanceMillionKm: number | null = null;
  let earthLightTimeMinutes: number | null = null;
  let apparentMagnitude: number | null = null;
  let angularDiameterArcsec: number | null = null;
  let raLabel: string | null = null;
  let decLabel: string | null = null;

  if (earth && body.id !== 'earth') {
    const eState = computeOrbitalStateAtJD(earth, julianDate, system, 'orrery');
    const dx = state.heliocentricAu.x - eState.heliocentricAu.x;
    const dy = state.heliocentricAu.y - eState.heliocentricAu.y;
    const dz = state.heliocentricAu.z - eState.heliocentricAu.z;
    const delta = Math.hypot(dx, dy, dz);
    earthDistanceAu = delta;
    earthDistanceMillionKm = (delta * AU_TO_KM) / 1e6;
    earthLightTimeMinutes = (delta * AU_TO_KM) / SPEED_OF_LIGHT_KMS / 60;

    if (delta > 0) {
      const angRad = 2 * Math.atan(body.radiusKm / (delta * AU_TO_KM));
      angularDiameterArcsec = angRad * RAD_TO_DEG * 3600;
      const raDec = eclipticToRaDec(dx, dy, dz);
      raLabel = raDec.raLabel;
      decLabel = raDec.decLabel;
    }

    if (body.kind === 'star') {
      apparentMagnitude = -26.74;
    } else if (body.absoluteMagnitudeH !== undefined && state.distanceAu > 0 && delta > 0) {
      // Phase angle alpha between Sun and Earth as seen from body
      const dot =
        (state.heliocentricAu.x * dx +
          state.heliocentricAu.y * dy +
          state.heliocentricAu.z * dz) /
        (state.distanceAu * delta);
      const cosAlpha = Math.max(-1, Math.min(1, dot));
      const phaseFrac = (1 + cosAlpha) * 0.5;
      const phaseTerm = phaseFrac > 0.01 ? -2.5 * Math.log10(phaseFrac) : 4.5;
      apparentMagnitude = body.absoluteMagnitudeH + 5 * Math.log10(state.distanceAu * delta) + phaseTerm;
    }
  }

  return {
    bodyId: body.id,
    julianDate,
    heliocentricAu: state.heliocentricAu,
    distanceAu: state.distanceAu,
    distanceMillionKm: state.distanceMillionKm,
    earthDistanceAu,
    earthDistanceMillionKm,
    earthLightTimeMinutes,
    apparentMagnitude,
    angularDiameterArcsec,
    raLabel,
    decLabel,
    perihelionAu: body.semiMajorAxisAu * (1 - body.eccentricity),
    aphelionAu: body.semiMajorAxisAu * (1 + body.eccentricity),
    velocityKms: state.velocityKms,
    irradianceWm2: state.irradianceWm2,
    lightTimeMinutes: state.lightTimeMinutes,
    trueAnomalyDeg: state.trueAnomalyRad * RAD_TO_DEG,
    orbitPhase: state.orbitPhase,
  };
}

/**
 * Compute Hohmann coplanar elliptical transfer delta-v and transit time between two orbiting bodies.
 */
export function computeHohmannTransfer(
  fromBody: CelestialBodyData,
  toBody: CelestialBodyData,
  starMassSolar: number,
): HohmannTransferResult | null {
  if (fromBody.semiMajorAxisAu <= 0 || toBody.semiMajorAxisAu <= 0 || fromBody.id === toBody.id) {
    return null;
  }
  const mu = GM_SUN_KM3_S2 * starMassSolar;
  const r1 = fromBody.semiMajorAxisAu * AU_TO_KM;
  const r2 = toBody.semiMajorAxisAu * AU_TO_KM;
  const aTransfer = (r1 + r2) * 0.5;

  const v1Circ = Math.sqrt(mu / r1);
  const v2Circ = Math.sqrt(mu / r2);
  const v1Trans = Math.sqrt(mu * (2 / r1 - 1 / aTransfer));
  const v2Trans = Math.sqrt(mu * (2 / r2 - 1 / aTransfer));

  const dv1 = Math.abs(v1Trans - v1Circ);
  const dv2 = Math.abs(v2Circ - v2Trans);
  const transitSec = Math.PI * Math.sqrt((aTransfer ** 3) / mu);
  const transitDays = transitSec / 86400;

  let synodicDays: number | null = null;
  const diff = Math.abs(1 / fromBody.orbitalPeriodDays - 1 / toBody.orbitalPeriodDays);
  if (diff > 1e-6) synodicDays = 1 / diff;

  return {
    fromName: fromBody.name,
    toName: toBody.name,
    transferSemiMajorAu: (fromBody.semiMajorAxisAu + toBody.semiMajorAxisAu) * 0.5,
    deltaVDepartKms: dv1,
    deltaVArriveKms: dv2,
    totalDeltaVKms: dv1 + dv2,
    transitDays,
    synodicDays,
  };
}

/**
 * Compute live instantaneous 3D separation between any two bodies in a star system.
 */
export function computeBodySeparation(
  a: CelestialBodyData,
  b: CelestialBodyData,
  julianDate: number,
  system: StarSystemData,
): { distanceAu: number; distanceMillionKm: number; lightTimeMinutes: number } {
  const sa = computeOrbitalStateAtJD(a, julianDate, system, 'orrery').heliocentricAu;
  const sb = computeOrbitalStateAtJD(b, julianDate, system, 'orrery').heliocentricAu;
  const dAu = Math.hypot(sa.x - sb.x, sa.y - sb.y, sa.z - sb.z);
  return {
    distanceAu: dAu,
    distanceMillionKm: (dAu * AU_TO_KM) / 1e6,
    lightTimeMinutes: (dAu * AU_TO_KM) / SPEED_OF_LIGHT_KMS / 60,
  };
}

/**
 * Format Julian Date as crisp UTC calendar string ("20 Dec 2026 · 23:10 UTC").
 */
export function formatJulianDateUtc(jd: number, includeTime = true): string {
  const d = new Date(julianDateToUtcMs(jd));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  const yr = d.getUTCFullYear();
  if (!includeTime) return `${day} ${mon} ${yr}`;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day} ${mon} ${yr} · ${hh}:${mm} UTC`;
}

/**
 * Format time scale speed cleanly.
 */
export function formatTimeScale(daysPerSec: number): string {
  const abs = Math.abs(daysPerSec);
  const sign = daysPerSec < 0 ? '−' : '';
  if (abs === 0) return 'Paused';
  if (abs <= 0.000015) return `${sign}1× real`;
  if (abs < 0.04) return `${sign}${(abs * 24).toFixed(1)} hr/s`;
  if (abs < 1) return `${sign}${(abs * 24).toFixed(0)} hr/s`;
  if (abs < 30) return `${sign}${abs.toFixed(1)} d/s`;
  if (abs < 365) return `${sign}${(abs / 30.4375).toFixed(1)} mo/s`;
  return `${sign}${(abs / 365.25).toFixed(2)} yr/s`;
}

/**
 * Advance Julian Date safely clamping delta spikes.
 */
export function stepJulianDate(
  currentJd: number,
  deltaSeconds: number,
  daysPerSecond: number,
  isPlaying: boolean,
): number {
  if (!isPlaying) return currentJd;
  const safeDt = Math.max(0, Math.min(0.1, deltaSeconds));
  return currentJd + safeDt * daysPerSecond;
}

export function keplerThirdLawPeriodDays(semiMajorAxisAu: number, starMassSolar: number): number {
  if (semiMajorAxisAu <= 0 || starMassSolar <= 0) return 0;
  return TWO_PI * Math.sqrt((semiMajorAxisAu ** 3) / (GM_SUN_AU3_DAY2 * starMassSolar));
}
