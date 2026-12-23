import test from 'node:test';
import assert from 'node:assert/strict';
import { STAR_SYSTEMS, STAR_SYSTEM_ORDER } from '../data/starSystems';
import {
  J2000_JD,
  dateToJulianDate,
  julianDateToUtcMs,
  solveKeplerEquation,
  computeOrbitalStateAtJD,
  computeHohmannTransfer,
  buildTelemetrySnapshot,
  sampleOrbitPath,
  formatJulianDateUtc,
  formatTimeScale,
  stepJulianDate,
  keplerThirdLawPeriodDays,
} from './orbitalMechanics';

test('dateToJulianDate matches J2000.0 standard epoch exactly', () => {
  const j2000Ms = Date.UTC(2000, 0, 1, 12, 0, 0);
  const jd = dateToJulianDate(j2000Ms);
  assert.equal(jd, J2000_JD);
  assert.equal(julianDateToUtcMs(jd), j2000Ms);
});

test('solveKeplerEquation satisfies M = E - e*sin(E) including Halley comet e=0.967', () => {
  const cases: Array<[number, number]> = [
    [0, 0],
    [1.23, 0],
    [0.7, 0.2056],
    [2.5, 0.2488],
    [0.05, 0.9671429], // 1P/Halley near perihelion!
    [3.14, 0.9671429], // 1P/Halley near aphelion
  ];

  for (const [M, e] of cases) {
    const E = solveKeplerEquation(M, e);
    const reconstructed = (E - e * Math.sin(E) + Math.PI * 2) % (Math.PI * 2);
    const expected = (M + Math.PI * 2) % (Math.PI * 2);
    assert.ok(
      Math.abs(reconstructed - expected) < 1e-7,
      `Residual too large for M=${M}, e=${e}: ${Math.abs(reconstructed - expected)}`,
    );
  }
});

test('Real JPL Earth ephemeris at J2000.0 matches ~0.9833 AU (near perihelion) and ~1361 W/m² flux', () => {
  const sol = STAR_SYSTEMS.sol;
  const earth = sol.bodies.find((b) => b.id === 'earth')!;
  const state = computeOrbitalStateAtJD(earth, J2000_JD, sol, 'orrery');

  // On Jan 1, Earth is near perihelion (~0.9833 AU), moving slightly faster than 29.78 km/s
  assert.ok(state.distanceAu > 0.98 && state.distanceAu < 0.99, `Earth Jan 1 AU: ${state.distanceAu}`);
  assert.ok(state.velocityKms > 30.0 && state.velocityKms < 30.5, `Earth speed: ${state.velocityKms}`);
  assert.ok(state.irradianceWm2 > 1380 && state.irradianceWm2 < 1420, `Earth irradiance: ${state.irradianceWm2}`);
});

test('Earth-to-Mars Hohmann transfer matches canonical ~259 day flight and ~5.59 km/s total delta-v', () => {
  const sol = STAR_SYSTEMS.sol;
  const earth = sol.bodies.find((b) => b.id === 'earth')!;
  const mars = sol.bodies.find((b) => b.id === 'mars')!;
  const tx = computeHohmannTransfer(earth, mars, sol.starMassSolar)!;

  assert.ok(tx.transitDays > 255 && tx.transitDays < 263, `Expected ~259d, got ${tx.transitDays}`);
  assert.ok(tx.totalDeltaVKms > 5.3 && tx.totalDeltaVKms < 5.9, `Expected ~5.59 km/s, got ${tx.totalDeltaVKms}`);
  assert.ok(tx.synodicDays && tx.synodicDays > 770 && tx.synodicDays < 790);
});

test('buildTelemetrySnapshot yields realistic apparent magnitude and angular size for Jupiter', () => {
  const sol = STAR_SYSTEMS.sol;
  const jupiter = sol.bodies.find((b) => b.id === 'jupiter')!;
  const snap = buildTelemetrySnapshot(jupiter, dateToJulianDate(Date.UTC(2026, 11, 20)), sol);

  assert.ok(snap.earthDistanceAu !== null && snap.earthDistanceAu > 3.9 && snap.earthDistanceAu < 6.4);
  assert.ok(snap.angularDiameterArcsec !== null && snap.angularDiameterArcsec > 28 && snap.angularDiameterArcsec < 52);
  assert.ok(snap.apparentMagnitude !== null && snap.apparentMagnitude < -1.2 && snap.apparentMagnitude > -3.1);
  assert.ok(snap.raLabel && snap.decLabel);
});

test('sampleOrbitPath returns closed loop matching segment count + 1 across scale modes', () => {
  const sol = STAR_SYSTEMS.sol;
  const saturn = sol.bodies.find((b) => b.id === 'saturn')!;
  for (const mode of ['orrery', 'log', 'true'] as const) {
    const pts = sampleOrbitPath(saturn, J2000_JD, mode, 64);
    assert.equal(pts.length, 65);
    const d = Math.hypot(pts[0].x - pts[64].x, pts[0].y - pts[64].y, pts[0].z - pts[64].z);
    assert.ok(d < 1e-5, `Orbit not closed in mode=${mode}, gap=${d}`);
  }
});

test('stepJulianDate and formatters behave cleanly', () => {
  assert.equal(stepJulianDate(J2000_JD, 0.5, 10, false), J2000_JD);
  assert.ok(Math.abs(stepJulianDate(J2000_JD, 5.0, 10, true) - (J2000_JD + 1.0)) < 1e-9);
  assert.equal(formatJulianDateUtc(J2000_JD, false), '01 Jan 2000');
  assert.equal(formatTimeScale(1 / 86400), '1× real');
  assert.equal(formatTimeScale(365.25), '1.00 yr/s');
});

test('Kepler 3rd law agrees with TRAPPIST-1 e and all star systems have valid real data', () => {
  const trappist = STAR_SYSTEMS['trappist-1'];
  const planetE = trappist.bodies.find((b) => b.id === 'trappist-e')!;
  const predicted = keplerThirdLawPeriodDays(planetE.semiMajorAxisAu, trappist.starMassSolar);
  assert.ok(Math.abs(predicted - planetE.orbitalPeriodDays) < 0.25);

  for (const sysId of STAR_SYSTEM_ORDER) {
    const sys = STAR_SYSTEMS[sysId];
    const seen = new Set<string>();
    for (const body of sys.bodies) {
      assert.ok(!seen.has(body.id));
      seen.add(body.id);
      assert.ok(body.radiusKm > 0);
      assert.ok(body.densityGcm3 > 0);
      assert.ok(body.escapeVelocityKms > 0);
    }
  }
});
