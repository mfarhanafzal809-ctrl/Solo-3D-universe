import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedCanonicalCatalogV2,
  COMPLETENESS_CHECKLIST_V2,
  COSMIC_TIMELINE_EPOCHS,
  COSMOLOGY_MODEL_SETS,
  EXOPLANET_CLASSES_V2,
  EXOPLANET_DETECTION_BIASES,
  getMasterV2ById,
  MASTER_INVENTORY_V2,
  SOURCE_REGISTRY_V2,
  USER_TIME_MODES,
} from './masterInventoryV2';
import { STAR_SYSTEMS } from './starSystems';
import {
  COMPACT_OBJECTS,
  OTHER_STAR_SYSTEMS_SHOWCASE,
  REAL_GALAXIES,
  REAL_STARS,
} from './universeCatalog';
import {
  CANONICAL_SCHEMA_VERSION,
  formatMeasurementV2,
  validateCanonicalRecord,
} from '../types/canonicalV2';

test('buildUnifiedCanonicalCatalogV2 produces unique valid Schema 2.0.0 records', () => {
  const catalog = buildUnifiedCanonicalCatalogV2();
  assert.ok(catalog.length >= 120, `Expected >= 120 canonical records, got ${catalog.length}`);

  const seenIds = new Set<string>();
  for (const rec of catalog) {
    assert.equal(rec.schema_version, CANONICAL_SCHEMA_VERSION);
    assert.ok(!seenIds.has(rec.entity_id), `Duplicate entity_id: ${rec.entity_id}`);
    seenIds.add(rec.entity_id);

    const res = validateCanonicalRecord(rec);
    assert.equal(res.valid, true, `Record ${rec.entity_id} failed validation: ${res.errors.join('; ')}`);
  }
});

test('non-negotiable null/unknown semantics never coerce missing measurements to 0', () => {
  assert.equal(
    formatMeasurementV2({
      value: null,
      unit: 'none',
      status: 'unknown',
      uncertainty: null,
      source_ref: 'test',
    }),
    'Unknown / Not measured',
  );
  assert.equal(
    formatMeasurementV2({
      value: null,
      unit: 'none',
      status: 'not_applicable',
      uncertainty: null,
      source_ref: 'test',
    }),
    'Not applicable',
  );

  // Hypothetical / synthetic entries must not claim confirmed status or fabricate exact positions
  const pop3 = getMasterV2ById('urn:cosmos:stellar:population-iii');
  assert.ok(pop3);
  assert.equal(pop3.discovery_status, 'hypothetical');
  assert.equal(pop3.state?.position, undefined);

  const pbh = getMasterV2ById('urn:cosmos:bh:primordial-hypothetical');
  assert.ok(pbh);
  assert.equal(pbh.discovery_status, 'hypothetical');
  assert.equal(pbh.state?.position, undefined);

  const hills = getMasterV2ById('urn:cosmos:sol:reservoir:hills-cloud');
  assert.ok(hills);
  assert.equal(hills.discovery_status, 'hypothetical');
  assert.equal(hills.state?.position, undefined);
});

test('Solar System planetary moons, dwarfs, small-body classes, and 1-bar disclosures match PDF §§3-4', () => {
  const sol = STAR_SYSTEMS.sol.bodies;
  const byId = new Map(sol.map((b) => [b.id, b]));

  // Giant planets must declare 1 bar atmospheric reference level (§4.2/§4.3)
  for (const id of ['jupiter', 'saturn', 'uranus', 'neptune']) {
    const giant = byId.get(id);
    assert.ok(giant, `Missing giant planet ${id}`);
    assert.ok(
      giant.pressureReferenceLevel && giant.pressureReferenceLevel.includes('1 bar'),
      `Missing 1 bar pressureReferenceLevel on ${id}`,
    );
  }

  // §3.2 minimum satellites
  assert.equal(byId.get('saturn')?.moons?.length, 7);
  assert.equal(byId.get('uranus')?.moons?.length, 5);
  assert.equal(byId.get('pluto')?.moons?.length, 5);

  // §4.5 IAU dwarfs (5) + candidates (6 including sedna)
  for (const id of [
    'ceres',
    'pluto',
    'haumea',
    'makemake',
    'eris',
    'gonggong',
    'quaoar',
    'orcus',
    'sedna',
    'salacia',
    '2002-ms4',
  ]) {
    assert.ok(byId.has(id), `Missing dwarf / candidate ${id}`);
  }

  // §4.6 Small bodies + NEAs + Trojans/Hildas/Centaurs + Comets + Interstellar
  for (const id of [
    'atira',
    'apophis',
    'apollo',
    'hektor',
    'patroclus',
    'hilda',
    'chiron',
    'chariklo',
    'halley',
    'comet-67p',
    'hale-bopp',
    'lovejoy',
    'oumuamua',
    'borisov',
  ]) {
    assert.ok(byId.has(id), `Missing small body ${id}`);
  }
});

test('Stars, galaxies, nebulae, transients, and exoplanet classes match PDF §§5-12', () => {
  const starIds = new Set(REAL_STARS.map((s) => s.id));
  for (const req of ['proxima-cen', 'alpha-cen-a', 'alpha-cen-b', 'barnards-star', 'sirius-a', 'sirius-b', 'wolf-359', 'epsilon-eri', 'vega', 'betelgeuse', 'rigel']) {
    assert.ok(starIds.has(req), `Missing PDF §7.3 star ${req}`);
  }

  // §6.1 circumbinary showcase
  assert.ok(OTHER_STAR_SYSTEMS_SHOWCASE.some((s) => s.id === 'sys-kepler-16'));

  // §5.2 nebulae inside compact catalog
  const compactIds = new Set(COMPACT_OBJECTS.map((c) => c.id));
  for (const req of ['trifid-nebula', 'rosette-nebula', 'veil-nebula']) {
    assert.ok(compactIds.has(req), `Missing compact nebula ${req}`);
  }

  // §10.3-10.4 Local Group & clusters
  const galIds = new Set(REAL_GALAXIES.map((g) => g.id));
  for (const req of [
    'andromeda',
    'm33',
    'lmc',
    'smc',
    'sgr-dsph',
    'fornax-dsph',
    'sculptor-dsph',
    'draco-dsph',
    'umi-dsph',
    'leo-i',
    'leo-ii',
    'barnards-galaxy',
    'ic-10',
    'wlm',
    'ic-1613',
    'm32',
    'm110',
    'm81',
    'centaurus-a',
    'fornax-cluster',
    'perseus-cluster',
    'coma-cluster',
    'abell-2744',
    'bullet-cluster',
  ]) {
    assert.ok(galIds.has(req), `Missing PDF galaxy/cluster ${req}`);
  }

  // §8.4-8.5 high-energy transients & GW probability posteriors
  for (const id of [
    'urn:cosmos:gw:gw150914',
    'urn:cosmos:gw:gw170817',
    'urn:cosmos:neutrino:icecube-170922a',
    'urn:cosmos:transient:frb20200428',
    'urn:cosmos:mw:omega-centauri',
    'urn:cosmos:mw:hercules-m13',
    'urn:cosmos:mw:pleiades-m45',
    'urn:cosmos:group:sculptor-group',
    'urn:cosmos:group:maffei-group',
  ]) {
    const rec = getMasterV2ById(id);
    assert.ok(rec, `Missing V2 record ${id}`);
  }

  // Jupiter faint ring system verification (PDF §4.4)
  const jup = STAR_SYSTEMS.sol.bodies.find((b) => b.id === 'jupiter');
  assert.ok(jup?.rings, 'Jupiter must have faint ring system per PDF §4.4');
  assert.equal(jup?.rings?.hasCassiniGap, false);
  assert.equal(jup?.rings?.opacity, 0.14);

  // Sun nominal radius (PDF §4.1)
  const sun = STAR_SYSTEMS.sol.bodies.find((b) => b.id === 'sun');
  assert.equal(sun?.radiusKm, 695700);

  // 4 NEA dynamical groups (PDF §2.5 & §4.6)
  const eros = STAR_SYSTEMS.sol.bodies.find((b) => b.id === 'eros');
  assert.equal(eros?.classification, 'Amor-Group S-Type NEA');

  assert.equal(SOURCE_REGISTRY_V2.length, 16);
  assert.equal(COSMOLOGY_MODEL_SETS.length, 2);
  assert.equal(COSMIC_TIMELINE_EPOCHS.length, 10);
  assert.equal(USER_TIME_MODES.length, 5);
  assert.equal(EXOPLANET_CLASSES_V2.length, 9);
  assert.equal(EXOPLANET_DETECTION_BIASES.length, 6);
  assert.equal(COMPLETENESS_CHECKLIST_V2.length, 5);
  assert.ok(MASTER_INVENTORY_V2.length >= 50);
});
