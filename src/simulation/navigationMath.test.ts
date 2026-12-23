import test from 'node:test';
import assert from 'node:assert/strict';
import { STAR_SYSTEMS } from '../data/starSystems';
import { COSMIC_REGIMES, COSMIC_SCALE_MAX, COSMIC_SCALE_MIN } from './astrophysics';
import { J2000_JD } from './orbitalMechanics';
import {
  clampOutsideSphere,
  computeContinuousCameraDistanceForExp,
  computeContinuousWheelTargetExp,
  computeGmstRad,
  computeLowerLayerVerticalTransitions,
  computeMoonPhaseRad,
  computeSolGeocentricBlend,
  computeSolSystemRebaseOffset,
  computeWheelScaleStep,
  getRegimeScrollBounds,
  mapProbeRadiusToScene,
  rescaleCameraDistanceForRegimeChange,
  resolveInnerSolWheelAction,
  resolveSelectionMinDistance,
  shouldAutoEngageEarthFromCameraProximity,
} from './navigationMath';
import { computeContinuousLayerScale, computeNestedUniverseLayerState } from '../scene/lodEngine';

test('resolveSelectionMinDistance keeps camera outside Sun, Saturn rings, Earth, and Sgr A*', () => {
  const sol = STAR_SYSTEMS.sol;
  const sun = sol.bodies.find((b) => b.id === 'sun')!;
  const saturn = sol.bodies.find((b) => b.id === 'saturn')!;
  const earth = sol.bodies.find((b) => b.id === 'earth')!;

  const sunMin = resolveSelectionMinDistance(
    { kind: 'sol', id: 'sun' },
    { solBody: { kind: sun.kind, sceneRadius: sun.sceneRadius, hasRings: Boolean(sun.rings) }, planetSizeScale: 1 },
  );
  assert.ok(sunMin > sun.sceneRadius * 1.4, `expected Sun minDist (${sunMin}) > ${sun.sceneRadius * 1.4}`);

  const saturnMin = resolveSelectionMinDistance(
    { kind: 'sol', id: 'saturn' },
    { solBody: { kind: saturn.kind, sceneRadius: saturn.sceneRadius, hasRings: Boolean(saturn.rings) }, planetSizeScale: 1 },
  );
  assert.ok(saturnMin > saturn.sceneRadius * 2.0, `expected Saturn minDist (${saturnMin}) > ${saturn.sceneRadius * 2.0}`);

  const earthMin = resolveSelectionMinDistance(
    { kind: 'sol', id: 'earth' },
    { solBody: { kind: earth.kind, sceneRadius: earth.sceneRadius, hasRings: false }, planetSizeScale: 1 },
  );
  assert.ok(earthMin > earth.sceneRadius * 1.4);

  const sgrAMin = resolveSelectionMinDistance({ kind: 'compact', id: 'sgr-a' });
  assert.ok(sgrAMin >= 8.5);
});

test('computeWheelScaleStep never jumps layers when inspecting an object unless explicitWarp is held', () => {
  const zoomInOnSaturn = computeWheelScaleStep({
    deltaY: -120,
    currentExp: 11.9,
    dist: 5.2,
    minDist: 5.27,
    maxDist: 235,
    hasSelection: true,
    scaleLock: false,
    explicitWarp: false,
  });
  assert.equal(zoomInOnSaturn, null);

  const explicitWarpJump = computeWheelScaleStep({
    deltaY: 120,
    currentExp: 11.9,
    dist: 50,
    minDist: 5.27,
    maxDist: 235,
    hasSelection: true,
    scaleLock: true,
    explicitWarp: true,
  });
  assert.ok(explicitWarpJump !== null && explicitWarpJump > 11.9);
});

test('computeWheelScaleStep allows seamless outer zoom across the entire universe when unlocked and unselected', () => {
  const outFromSol = computeWheelScaleStep({
    deltaY: 120,
    currentExp: 12.7,
    dist: 190,
    minDist: 7.4,
    maxDist: 235,
    hasSelection: false,
    scaleLock: false,
    explicitWarp: false,
  });
  assert.ok(outFromSol !== null && outFromSol > 12.7);

  const blockedWhenLocked = computeWheelScaleStep({
    deltaY: 120,
    currentExp: 12.7,
    dist: 190,
    minDist: 7.4,
    maxDist: 235,
    hasSelection: false,
    scaleLock: true,
    explicitWarp: false,
  });
  assert.equal(blockedWhenLocked, null);

  const inFromKuiper = computeWheelScaleStep({
    deltaY: -120,
    currentExp: 13.0,
    dist: 15.0,
    minDist: 14.0,
    maxDist: 210,
    hasSelection: false,
    scaleLock: false,
    explicitWarp: false,
  });
  assert.ok(inFromKuiper !== null && inFromKuiper < 13.0);

  // Clamped at min/max cosmic scale limits
  assert.equal(
    computeWheelScaleStep({
      deltaY: 120,
      currentExp: COSMIC_SCALE_MAX,
      dist: 280,
      minDist: 22,
      maxDist: 280,
      hasSelection: false,
      scaleLock: false,
      explicitWarp: false,
    }),
    null,
  );
  assert.equal(
    computeWheelScaleStep({
      deltaY: -120,
      currentExp: COSMIC_SCALE_MIN,
      dist: 5.5,
      minDist: 5.5,
      maxDist: 92,
      hasSelection: false,
      scaleLock: false,
      explicitWarp: false,
    }),
    null,
  );
});

test('clampOutsideSphere enforces surface clearance even at center singularity', () => {
  const pushed = clampOutsideSphere({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 6.5);
  assert.equal(pushed.clamped, true);
  assert.ok(Math.abs(Math.hypot(pushed.x, pushed.y, pushed.z) - 6.5) < 1e-6);

  const center = clampOutsideSphere({ x: 10, y: 2, z: -4 }, { x: 10, y: 2, z: -4 }, 5.0);
  assert.equal(center.clamped, true);
  assert.ok(Math.abs(Math.hypot(center.x - 10, center.y - 2, center.z + 4) - 5.0) < 1e-2);

  const untouched = clampOutsideSphere({ x: 12, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 6.5);
  assert.equal(untouched.clamped, false);
});

test('mapProbeRadiusToScene keeps JWST strictly outside Earth and Voyager strictly outward monotonically', () => {
  const bodies = STAR_SYSTEMS.sol.bodies;
  const earth = bodies.find((b) => b.id === 'earth')!;

  const parkerR = mapProbeRadiusToScene(0.39, bodies, 'orrery');
  const earthR = mapProbeRadiusToScene(earth.semiMajorAxisAu, bodies, 'orrery');
  const jwstR = mapProbeRadiusToScene(1.006, bodies, 'orrery');
  const nhR = mapProbeRadiusToScene(63.3, bodies, 'orrery');
  const v2R = mapProbeRadiusToScene(140.2, bodies, 'orrery');
  const v1R = mapProbeRadiusToScene(170.7, bodies, 'orrery');

  assert.ok(parkerR < earthR, 'Parker should orbit inside Earth');
  assert.ok(jwstR > earthR, `JWST (${jwstR}) must sit outside Earth (${earthR})`);
  assert.ok(nhR > jwstR && v2R > nhR && v1R > v2R, 'Outer probes must increase monotonically');

  // Log & true modes also preserve monotonic order
  assert.ok(mapProbeRadiusToScene(1.006, bodies, 'log') > mapProbeRadiusToScene(1.0, bodies, 'log'));
  assert.ok(mapProbeRadiusToScene(1.006, bodies, 'true') > mapProbeRadiusToScene(1.0, bodies, 'true'));
});

test('computeMoonPhaseRad and computeGmstRad follow J2000 astronomical rates', () => {
  const moon0 = computeMoonPhaseRad(J2000_JD);
  assert.ok(Math.abs(moon0 - (218.3164477 * Math.PI) / 180) < 1e-6);

  const moon1 = computeMoonPhaseRad(J2000_JD + 27.321661 / 2);
  const diffDeg = (((moon1 - moon0) * 180) / Math.PI + 360) % 360;
  assert.ok(Math.abs(diffDeg - 180) < 0.25, `half sidereal month should rotate ~180°, got ${diffDeg}`);

  const gmst0 = computeGmstRad(J2000_JD);
  const gmst1 = computeGmstRad(J2000_JD + 1);
  assert.ok(gmst0 >= 0 && gmst0 < Math.PI * 2);
  assert.ok(gmst1 >= 0 && gmst1 < Math.PI * 2);
  assert.notEqual(gmst0, gmst1);
});

test('all 18 cosmic regimes have valid bounds and smooth cross-regime rescale distances', () => {
  for (let i = 0; i < COSMIC_REGIMES.length; i++) {
    const r = COSMIC_REGIMES[i].id;
    const b = getRegimeScrollBounds(r);
    assert.ok(b.minDist < b.overviewDist && b.overviewDist <= b.maxDist, `${r} bounds invalid`);
    if (i + 1 < COSMIC_REGIMES.length) {
      const nextR = COSMIC_REGIMES[i + 1].id;
      const nb = getRegimeScrollBounds(nextR);
      const outD = rescaleCameraDistanceForRegimeChange(r, nextR, b.maxDist);
      const inD = rescaleCameraDistanceForRegimeChange(nextR, r, nb.minDist);
      assert.ok(outD >= nb.minDist && outD <= nb.maxDist, `outD ${outD} outside ${nextR}`);
      assert.ok(inD >= b.minDist && inD <= b.maxDist, `inD ${inD} outside ${r}`);
    }
  }
});

test('computeNestedUniverseLayerState keeps outer cosmic layers visible and strictly concentric from Earth and Sol', () => {
  for (const exp of [7.35, 11.95]) {
    const sol = computeNestedUniverseLayerState(exp, 'solar-system');
    const kuiper = computeNestedUniverseLayerState(exp, 'kuiper-heliopause');
    const oort = computeNestedUniverseLayerState(exp, 'oort-cloud');
    const interstellar = computeNestedUniverseLayerState(exp, 'interstellar');
    const mw = computeNestedUniverseLayerState(exp, 'galactic');
    const lg = computeNestedUniverseLayerState(exp, 'local-group-galaxies');
    const web = computeNestedUniverseLayerState(exp, 'cosmic-web');
    const cmb = computeNestedUniverseLayerState(exp, 'observable-horizon');

    assert.ok(kuiper.scale > sol.scale, `kuiper (${kuiper.scale}) > sol (${sol.scale}) at exp=${exp}`);
    assert.ok(oort.scale > kuiper.scale, `oort (${oort.scale}) > kuiper (${kuiper.scale}) at exp=${exp}`);
    assert.ok(mw.scale > interstellar.scale, `mw (${mw.scale}) > interstellar (${interstellar.scale}) at exp=${exp}`);
    assert.ok(cmb.scale > web.scale, `cmb (${cmb.scale}) > web (${web.scale}) at exp=${exp}`);

    assert.equal(interstellar.visible, true);
    assert.equal(mw.visible, true);
    assert.equal(lg.visible, true);
    assert.ok(mw.opacity >= 0.08 && mw.opacity <= 0.30, `mw opacity ${mw.opacity}`);
    assert.ok(lg.opacity >= 0.10 && lg.opacity <= 0.30, `lg opacity ${lg.opacity}`);
    assert.ok(cmb.scale < 25, `cmb scale bounded inside skyDome: ${cmb.scale}`);
  }

  // CMB horizon reveals subtly as you approach cosmological scale
  const cmbFromClusters = computeNestedUniverseLayerState(24.0, 'observable-horizon');
  assert.equal(cmbFromClusters.visible, true);
  assert.ok(cmbFromClusters.opacity > 0.05 && cmbFromClusters.opacity <= 1.0);

  // Earth cutaway fades cleanly by the time we view the Solar System
  const karmanAtSol = computeNestedUniverseLayerState(11.95, 'karman-atmosphere');
  assert.equal(karmanAtSol.visible, false);
  assert.equal(karmanAtSol.opacity, 0);
});

test('computeContinuousWheelTargetExp steps smoothly both directions and respects scaleLock and object clearance', () => {
  const stepOut = computeContinuousWheelTargetExp({
    deltaY: 100,
    currentTargetExp: 11.95,
    scaleLock: false,
    hasSelection: false,
    dist: 120,
    minDist: 7.4,
    explicitWarp: false,
  });
  assert.ok(stepOut !== null && stepOut > 11.95 && stepOut < 12.45);

  const stepIn = computeContinuousWheelTargetExp({
    deltaY: -100,
    currentTargetExp: 11.95,
    scaleLock: false,
    hasSelection: false,
    dist: 120,
    minDist: 7.4,
    explicitWarp: false,
  });
  assert.ok(stepIn !== null && stepIn < 11.95 && stepIn > 11.45);

  const blockedLock = computeContinuousWheelTargetExp({
    deltaY: 120,
    currentTargetExp: 11.95,
    scaleLock: true,
    hasSelection: false,
    dist: 120,
    minDist: 7.4,
    explicitWarp: false,
  });
  assert.equal(blockedLock, null);

  const blockedInsideTarget = computeContinuousWheelTargetExp({
    deltaY: -120,
    currentTargetExp: 11.95,
    scaleLock: false,
    hasSelection: true,
    dist: 7.5,
    minDist: 7.4,
    explicitWarp: false,
  });
  assert.equal(blockedInsideTarget, null);
});

test('computeContinuousLayerScale and computeContinuousCameraDistanceForExp are smooth across all 18 boundaries', () => {
  // C1-smooth value & derivative matching at anchorExp
  const anchor = 11.95;
  const sAt = computeContinuousLayerScale(anchor, anchor);
  assert.ok(Math.abs(sAt - 1.0) < 1e-6);
  const eps = 1e-4;
  const slopeLeft = (computeContinuousLayerScale(anchor, anchor) - computeContinuousLayerScale(anchor - eps, anchor)) / eps;
  const slopeRight = (computeContinuousLayerScale(anchor + eps, anchor) - computeContinuousLayerScale(anchor, anchor)) / eps;
  assert.ok(Math.abs(slopeLeft - slopeRight) < 0.01, `slope mismatch at anchor: ${slopeLeft} vs ${slopeRight}`);

  // Monotonically shrinking as exp moves outward across the entire cosmos
  let prev = computeContinuousLayerScale(0, 11.45);
  for (let exp = 0.25; exp <= COSMIC_SCALE_MAX; exp += 0.25) {
    const cur = computeContinuousLayerScale(exp, 11.45);
    assert.ok(cur <= prev + 1e-9, `scale increased from ${prev} to ${cur} at exp=${exp}`);
    prev = cur;
  }

  // Camera distance curve stays finite, positive, and smooth with zero sudden cliffs across all 18 regimes
  let prevD = computeContinuousCameraDistanceForExp(COSMIC_SCALE_MIN);
  for (let exp = 0.1; exp <= COSMIC_SCALE_MAX; exp += 0.1) {
    const d = computeContinuousCameraDistanceForExp(exp);
    assert.ok(Number.isFinite(d) && d > 10 && d < 300, `invalid distance ${d} at exp=${exp}`);
    assert.ok(Math.abs(d - prevD) < 18, `distance jump ${prevD} -> ${d} at exp=${exp}`);
    prevD = d;
  }

  // Earth/Cislunar stay completely clear of the giant unscaled Solar System Sun
  const solAtCislunar = computeNestedUniverseLayerState(8.45, 'solar-system');
  const innerAtCislunar = computeNestedUniverseLayerState(8.45, 'inner-sol');
  assert.equal(solAtCislunar.visible, false);
  assert.equal(innerAtCislunar.visible, false);

  // Neighboring alien star systems, nebulae, and black holes reveal gently as you approach their scale
  const systemsApproaching = computeNestedUniverseLayerState(15.2, 'other-star-systems');
  assert.equal(systemsApproaching.visible, true);
  assert.ok(systemsApproaching.opacity > 0.01 && systemsApproaching.opacity < 0.25);
  const nebulaeApproaching = computeNestedUniverseLayerState(18.0, 'stellar-nurseries');
  assert.equal(nebulaeApproaching.visible, true);
  const bhApproaching = computeNestedUniverseLayerState(18.81, 'compact-objects');
  assert.ok(bhApproaching.opacity < 0.06, `Sgr A* should not block Orion nebulae at 18.81, got ${bhApproaching.opacity}`);
});

test('Earth-to-Sun rebasing keeps Earth and Sun separated across Cislunar <-> Inner Sol transitions', () => {
  const earthLocal = { x: 19.6, y: 0, z: 0 };

  assert.equal(computeSolGeocentricBlend(8.45), 1.0);
  assert.equal(computeSolGeocentricBlend(9.1), 1.0);
  assert.equal(computeSolGeocentricBlend(10.25), 0.0);
  assert.equal(computeSolGeocentricBlend(11.95), 0.0);

  // Across every point from Cislunar through Inner Sol, Earth and Sun never occupy the same origin
  for (let exp = 8.45; exp <= 11.95; exp += 0.05) {
    const solScale = computeContinuousLayerScale(exp, 11.95);
    const rebase = computeSolSystemRebaseOffset(exp, earthLocal, solScale);
    const sep = Math.hypot(
      rebase.earthWorldPos.x - rebase.sunWorldPos.x,
      rebase.earthWorldPos.y - rebase.sunWorldPos.y,
      rebase.earthWorldPos.z - rebase.sunWorldPos.z,
    );
    assert.ok(sep > 19.0, `Earth-Sun separation collapsed (${sep}) at exp=${exp}`);
    if (exp <= 9.1) {
      assert.ok(Math.hypot(rebase.earthWorldPos.x, rebase.earthWorldPos.y, rebase.earthWorldPos.z) < 1e-6);
    }
    if (exp >= 10.25) {
      assert.ok(Math.hypot(rebase.sunWorldPos.x, rebase.sunWorldPos.y, rebase.sunWorldPos.z) < 1e-6);
    }
  }
});

test('Lower-layer camera distances increase monotonically and probes separate vertically from Earth core', () => {
  const lowerOrder = [
    'surface-probe',
    'karman-atmosphere',
    'earth-orbit',
    'cislunar',
    'inner-sol',
    'solar-system',
    'kuiper-heliopause',
  ] as const;
  for (let i = 0; i < lowerOrder.length - 1; i++) {
    const d0 = getRegimeScrollBounds(lowerOrder[i]).overviewDist;
    const d1 = getRegimeScrollBounds(lowerOrder[i + 1]).overviewDist;
    assert.ok(d1 > d0, `expected ${lowerOrder[i + 1]} (${d1}) > ${lowerOrder[i]} (${d0})`);
  }

  const atProbes = computeLowerLayerVerticalTransitions(2.1);
  assert.equal(atProbes.spacecraftLiftY, 0);
  const atMid = computeLowerLayerVerticalTransitions(4.2);
  assert.ok(atMid.spacecraftLiftY - (atMid.karmanRiseY + 20) > 20);
  const atSky = computeLowerLayerVerticalTransitions(5.55);
  assert.equal(atSky.spacecraftLiftY, 42);
  assert.equal(atSky.karmanRiseY, 0);

  // Lower layers stay free of premature outer-layer ghosting
  assert.equal(computeNestedUniverseLayerState(2.1, 'karman-atmosphere').visible, false);
  assert.equal(computeNestedUniverseLayerState(5.55, 'earth-orbit').visible, false);
  assert.equal(computeNestedUniverseLayerState(7.0, 'cislunar').visible, false);
  assert.equal(computeNestedUniverseLayerState(4.6, 'surface-probe').visible, false);
  assert.equal(computeNestedUniverseLayerState(7.35, 'karman-atmosphere').visible, false);
});

test('Inner-sol camera zooms freely around Sun/Mars/space without forcing Earth layers unless camera approaches Earth', () => {
  // Zooming IN toward Sun/Mars/open space in inner-sol stays free-orbit-zoom
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.45,
      deltaY: -120,
      orbitDist: 42,
      camToEarthDist: 38,
      targetToEarthDist: 26,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
    }),
    'free-orbit-zoom',
  );

  // Zooming IN while inspecting Mars never pulls into Earth
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.45,
      deltaY: -120,
      orbitDist: 5.5,
      camToEarthDist: 45,
      targetToEarthDist: 44,
      selectedId: 'mars',
      selectedKind: 'sol',
      scaleLock: false,
      explicitWarp: false,
    }),
    'free-orbit-zoom',
  );

  // Zooming OUT when close to a planet first pulls back inside inner-sol, then scales outward at overview dist
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.45,
      deltaY: 120,
      orbitDist: 18,
      camToEarthDist: 34,
      targetToEarthDist: 20,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
    }),
    'free-orbit-zoom',
  );
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.45,
      deltaY: 120,
      orbitDist: 86,
      camToEarthDist: 82,
      targetToEarthDist: 20,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
    }),
    'continuous-scale',
  );

  // When camera itself approaches Earth's neighborhood and zooms in, Earth layers engage smoothly
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.35,
      deltaY: -120,
      orbitDist: 10,
      camToEarthDist: 9.2,
      targetToEarthDist: 4.5,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
    }),
    'enter-earth-layers',
  );

  // When camera is aimed at Earth and zooms in from inner-sol distance, Earth layers engage
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.55,
      deltaY: -120,
      orbitDist: 40,
      camToEarthDist: 32,
      targetToEarthDist: 22,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
      aimedAtEarth: true,
    }),
    'enter-earth-layers',
  );

  // When Earth is selected and zooming in, Earth layers always engage
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.55,
      deltaY: -120,
      orbitDist: 40,
      camToEarthDist: 25,
      targetToEarthDist: 25,
      selectedId: 'earth',
      selectedKind: 'sol',
      scaleLock: false,
      explicitWarp: false,
    }),
    'enter-earth-layers',
  );

  // When camera is aimed at Earth and zooms in from inner-sol distance, Earth layers engage
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.55,
      deltaY: -120,
      orbitDist: 40,
      camToEarthDist: 32,
      targetToEarthDist: 22,
      selectedId: null,
      selectedKind: null,
      scaleLock: false,
      explicitWarp: false,
      aimedAtEarth: true,
    }),
    'enter-earth-layers',
  );

  // When Earth is selected and zooming in, Earth layers always engage
  assert.equal(
    resolveInnerSolWheelAction({
      activeExp: 10.55,
      deltaY: -120,
      orbitDist: 40,
      camToEarthDist: 25,
      targetToEarthDist: 25,
      selectedId: 'earth',
      selectedKind: 'sol',
      scaleLock: false,
      explicitWarp: false,
    }),
    'enter-earth-layers',
  );

  // Auto-proximity engage triggers only near Earth, never near Sun/Mars
  assert.equal(
    shouldAutoEngageEarthFromCameraProximity({
      activeExp: 10.5,
      camToEarthDist: 28,
      targetToEarthDist: 24,
      selectedKind: null,
      selectedId: null,
      scaleLock: false,
      flightMode: 'orbit',
    }),
    false,
  );
  assert.equal(
    shouldAutoEngageEarthFromCameraProximity({
      activeExp: 10.5,
      camToEarthDist: 8.4,
      targetToEarthDist: 5.0,
      selectedKind: null,
      selectedId: null,
      scaleLock: false,
      flightMode: 'orbit',
    }),
    true,
  );
});
