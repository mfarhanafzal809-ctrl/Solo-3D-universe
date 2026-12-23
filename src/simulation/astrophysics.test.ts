import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bpRpToHex,
  bpRpToTempK,
  computeCosmologyFromRedshift,
  formatFlightVelocity,
  planckSpectralCurve,
  propagateSatelliteAtTime,
  raDecDistToCartesian,
  regimeOpacity,
  scaleExponentToRegime,
  wienPeakNm,
} from './astrophysics';
import {
  COMPACT_OBJECTS,
  FALLBACK_SATELLITES,
  REAL_GALAXIES,
  REAL_STARS,
} from '../data/universeCatalog';

test('scaleExponentToRegime maps 10^0m through 10^26.6m across all 18 regimes', () => {
  assert.equal(scaleExponentToRegime(2.0), 'surface-probe');
  assert.equal(scaleExponentToRegime(5.5), 'karman-atmosphere');
  assert.equal(scaleExponentToRegime(7.3), 'earth-orbit');
  assert.equal(scaleExponentToRegime(8.5), 'cislunar');
  assert.equal(scaleExponentToRegime(10.6), 'inner-sol');
  assert.equal(scaleExponentToRegime(11.95), 'solar-system');
  assert.equal(scaleExponentToRegime(13.45), 'kuiper-heliopause');
  assert.equal(scaleExponentToRegime(15.0), 'oort-cloud');
  assert.equal(scaleExponentToRegime(16.45), 'other-star-systems');
  assert.equal(scaleExponentToRegime(17.8), 'interstellar');
  assert.equal(scaleExponentToRegime(18.9), 'stellar-nurseries');
  assert.equal(scaleExponentToRegime(19.7), 'compact-objects');
  assert.equal(scaleExponentToRegime(20.5), 'unexplained-anomalies');
  assert.equal(scaleExponentToRegime(21.45), 'galactic');
  assert.equal(scaleExponentToRegime(22.65), 'local-group-galaxies');
  assert.equal(scaleExponentToRegime(23.85), 'galaxy-clusters');
  assert.equal(scaleExponentToRegime(24.95), 'cosmic-web');
  assert.equal(scaleExponentToRegime(26.2), 'observable-horizon');
});

test('regimeOpacity provides smooth non-zero cross-fade overlap between neighboring layers', () => {
  assert.equal(regimeOpacity(12.0, 'solar-system'), 1);
  const overlapWeight = regimeOpacity(13.05, 'solar-system');
  assert.ok(overlapWeight > 0 && overlapWeight < 1);
  assert.equal(regimeOpacity(26.0, 'earth-orbit'), 0);
});

test('Gaia BP-RP photometric index maps blue stars hot and red stars cool', () => {
  assert.ok(bpRpToTempK(-0.2) > 10000);
  assert.ok(bpRpToTempK(2.2) < 3800);
  assert.match(bpRpToHex(0.8), /^#[0-9a-f]{6}$/i);
  assert.match(formatFlightVelocity(12.0, 1.0), /km\/s|AU\/s/);
});

test('Wien peak wavelength matches Solar photosphere (~502 nm) and Planck curve peaks at 1.0', () => {
  const peak = wienPeakNm(5778);
  assert.ok(peak > 498 && peak < 505, `Expected ~502nm, got ${peak}`);
  const curve = planckSpectralCurve(5778, 100, 2000, 80);
  const maxVal = Math.max(...curve.map((p) => p.value));
  assert.ok(maxVal > 0.95 && maxVal <= 1.001);
});

test('Flat LCDM cosmology matches canonical benchmarks for z=0, z=1, and CMB z=1100', () => {
  const z0 = computeCosmologyFromRedshift(0);
  assert.equal(z0.lookbackGyr, 0);
  assert.equal(z0.comovingMly, 0);

  const z1 = computeCosmologyFromRedshift(1);
  assert.ok(z1.lookbackGyr > 7.5 && z1.lookbackGyr < 8.3);
  assert.ok(z1.comovingMly > 10000 && z1.comovingMly < 12000);

  const zCmb = computeCosmologyFromRedshift(1100);
  assert.ok(zCmb.lookbackGyr > 13.7 && zCmb.lookbackGyr < 13.8);
  assert.ok(zCmb.comovingMly > 44000 && zCmb.comovingMly < 48000);
});

test('raDecDistToCartesian preserves Euclidean distance exactly', () => {
  const p = raDecDistToCartesian(217.43, -62.68, 4.246);
  const mag = Math.hypot(p.x, p.y, p.z);
  assert.ok(Math.abs(mag - 4.246) < 1e-6);
});

test('SGP4 propagation yields physically valid ISS altitude and velocity and succeeds across entire fallback fleet', () => {
  const epoch = new Date('2026-12-21T00:00:00Z');
  const iss = FALLBACK_SATELLITES[0];
  const res = propagateSatelliteAtTime(iss, epoch);
  assert.ok(res !== null);
  assert.ok(res.altKm > 320 && res.altKm < 500, `Unexpected ISS alt: ${res.altKm}`);
  assert.ok(res.speedKms > 7.3 && res.speedKms < 7.9, `Unexpected ISS speed: ${res.speedKms}`);

  assert.ok(FALLBACK_SATELLITES.length >= 48);
  const seenNorad = new Set<number>();
  for (const sat of FALLBACK_SATELLITES) {
    assert.ok(!seenNorad.has(sat.noradId), `Duplicate NORAD ID: ${sat.noradId}`);
    seenNorad.add(sat.noradId);
    const prop = propagateSatelliteAtTime(sat, epoch);
    assert.ok(prop !== null, `Failed to propagate ${sat.name} (${sat.noradId})`);
    assert.ok(Number.isFinite(prop.altKm) && prop.altKm > 150, `Invalid altKm for ${sat.name}: ${prop.altKm}`);
    assert.ok(Number.isFinite(prop.speedKms) && prop.speedKms > 1.0, `Invalid speedKms for ${sat.name}: ${prop.speedKms}`);
    assert.ok(Number.isFinite(prop.positionKm.x) && Number.isFinite(prop.positionKm.y) && Number.isFinite(prop.positionKm.z));
  }
});

test('All real star, compact object, and galaxy catalogs have valid unique IDs', () => {
  const starIds = new Set(REAL_STARS.map((s) => s.id));
  const compactIds = new Set(COMPACT_OBJECTS.map((c) => c.id));
  const galIds = new Set(REAL_GALAXIES.map((g) => g.id));
  assert.equal(starIds.size, REAL_STARS.length);
  assert.equal(compactIds.size, COMPACT_OBJECTS.length);
  assert.equal(galIds.size, REAL_GALAXIES.length);
  assert.ok(COMPACT_OBJECTS.some((c) => c.kind === 'black-hole'));
  assert.ok(COMPACT_OBJECTS.some((c) => c.kind === 'pulsar'));
  assert.ok(COMPACT_OBJECTS.some((c) => c.kind === 'nebula'));
});
