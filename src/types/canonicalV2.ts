import type { CosmicScaleRegime } from './universe';

// ─── Universe 3D Object Data Schema V2.0.0 (urn:universe-3d:schemas:object-record:2.0.0) ──

export const CANONICAL_SCHEMA_VERSION = '2.0.0' as const;

export type DiscoveryStatus =
  | 'confirmed'
  | 'observed'
  | 'candidate'
  | 'inferred'
  | 'hypothetical'
  | 'synthetic'
  | 'unknown';

export type MeasurementStatus =
  | 'observed'
  | 'derived'
  | 'modelled'
  | 'inferred'
  | 'candidate'
  | 'hypothetical'
  | 'unknown'
  | 'not_applicable';

export type RelationType =
  | 'orbits'
  | 'satellite_of'
  | 'member_of'
  | 'located_within'
  | 'physical_layer_of'
  | 'embedded_in'
  | 'gravitationally_bound_to'
  | 'connected_by'
  | 'observed_in'
  | 'host_of';

export type UserTimeModeId =
  | 'ephemeris_now'
  | 'catalogue_epoch'
  | 'propagated_local_stars'
  | 'observed_universe'
  | 'cosmic_simulation';

export interface ExternalIdV2 {
  catalogue: string;
  release?: string | null;
  id: string;
  url?: string | null;
}

export interface EntityRelationV2 {
  type: RelationType | string;
  target_id: string;
  confidence?: number | string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  source_ref?: string | null;
  notes?: string | null;
}

export interface MeasurementV2 {
  value: number | string | null;
  unit: string;
  status: MeasurementStatus;
  uncertainty?: number | string | Record<string, unknown> | null;
  lower_error?: number | null;
  upper_error?: number | null;
  source_ref?: string | null;
  epoch?: string | null;
  notes?: string | null;
}

export interface Vector3V2 {
  value: [number, number, number];
  unit: string;
  status: string;
  covariance_ref?: string | null;
}

export interface StateV2 {
  representation?: string;
  frame?: string;
  origin?: string;
  epoch?: string;
  time_scale?: string;
  distance_method?: string;
  position?: Vector3V2;
  velocity?: Vector3V2;
  orbital_elements?: Record<string, unknown>;
  covariance_ref?: string | null;
}

export interface ShapeV2 {
  geometry_type?: string;
  axes?: number[];
  orientation?: Record<string, unknown>;
  shape_model_ref?: string | null;
  is_render_approximation?: boolean;
}

export interface ProvenanceV2 {
  catalogue: string;
  release?: string | null;
  source_record_id?: string | null;
  retrieved_at: string;
  source_url?: string | null;
  doi?: string | null;
  license?: string | null;
  query?: string | null;
  content_hash?: string | null;
  pipeline_version?: string | null;
}

export interface UncertaintyV2 {
  quality_flags?: string[];
  covariance_ref?: string | null;
  confidence_level?: number | null;
  selection_function_ref?: string | null;
  position_uncertainty?: string | null;
  synthetic?: boolean;
  simulation_model?: string;
}

export interface VisualV2 {
  render_class?: string;
  lod_profile?: string;
  texture_refs?: string[];
  stylized?: boolean;
  synthetic?: boolean;
  accent_color?: string;
}

export interface CanonicalObjectRecordV2 {
  schema_version: '2.0.0';
  entity_id: string;
  canonical_name: string;
  object_type: string;
  taxonomy_path: string[];
  discovery_status: DiscoveryStatus;
  aliases?: string[];
  external_ids?: ExternalIdV2[];
  relations?: EntityRelationV2[];
  physical_parameters?: Record<string, MeasurementV2>;
  state?: StateV2;
  shape?: ShapeV2;
  observations?: Array<Record<string, unknown>>;
  provenance: ProvenanceV2;
  uncertainty?: UncertaintyV2;
  quality?: Record<string, unknown>;
  visual?: VisualV2;
  /** UI navigation metadata (separated cleanly from physical truth) */
  summary?: string;
  scientific_caveat?: string;
  regime?: CosmicScaleRegime;
  scaleExponent?: number;
  domain?:
    | 'earth-geospace'
    | 'solar-system'
    | 'ism-nebulae'
    | 'stars-exoplanets'
    | 'remnants-transients'
    | 'milky-way-galaxies'
    | 'cosmic-web-cosmology';
}

export interface SourceRegistryEntry {
  id: string;
  domain: string;
  publisher: string;
  releaseVersion: string;
  url: string;
  accessProtocol: string;
  license: string;
  attributionLine: string;
  refreshPolicy: string;
  notes: string;
}

export interface CosmologyModelSet {
  id: string;
  name: string;
  year: string;
  citation: string;
  h0KmSMpc: string;
  omegaM: string;
  omegaBaryonH2: string;
  omegaColdDarkMatterH2: string;
  scalarSpectralIndexNs: string;
  spatialCurvatureOmegaK: string;
  darkEnergyModel: string;
  ageGyr: string;
  observableComovingRadiusGly: string;
  baryonicFractionPct: string;
  darkMatterFractionPct: string;
  darkEnergyFractionPct: string;
  caveat: string;
}

export interface CosmicTimelineEpoch {
  id: string;
  name: string;
  timeContext: string;
  redshiftRange: string;
  physicalEvent: string;
  confidence: MeasurementStatus;
}

export interface UserTimeModeSpec {
  id: UserTimeModeId;
  label: string;
  meaning: string;
  uiDisclosure: string;
}

export interface ValidationIssue {
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  ok: boolean;
  errors: string[];
  issues: ValidationIssue[];
}

const VALID_DISCOVERY = new Set<DiscoveryStatus>([
  'confirmed',
  'observed',
  'candidate',
  'inferred',
  'hypothetical',
  'synthetic',
  'unknown',
]);

const VALID_MEASUREMENT = new Set<MeasurementStatus>([
  'observed',
  'derived',
  'modelled',
  'inferred',
  'candidate',
  'hypothetical',
  'unknown',
  'not_applicable',
]);

/**
 * Section 15.1 Validation Gate before a record enters the 3D Universe scene.
 * Verifies identity, schema version, explicit null/unknown semantics,
 * frame/epoch/time_scale completeness, and physical plausibility.
 */
export function validateCanonicalRecord(record: CanonicalObjectRecordV2): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (record.schema_version !== CANONICAL_SCHEMA_VERSION) {
    issues.push({ field: 'schema_version', severity: 'error', message: 'Must equal "2.0.0".' });
  }
  if (!record.entity_id || record.entity_id.length < 3) {
    issues.push({ field: 'entity_id', severity: 'error', message: 'entity_id must be >= 3 chars.' });
  }
  if (!record.canonical_name || record.canonical_name.trim().length === 0) {
    issues.push({ field: 'canonical_name', severity: 'error', message: 'canonical_name is required.' });
  }
  if (!record.object_type) {
    issues.push({ field: 'object_type', severity: 'error', message: 'object_type is required.' });
  }
  if (!Array.isArray(record.taxonomy_path) || record.taxonomy_path.length < 1) {
    issues.push({ field: 'taxonomy_path', severity: 'error', message: 'taxonomy_path requires >= 1 entry.' });
  }
  if (!VALID_DISCOVERY.has(record.discovery_status)) {
    issues.push({ field: 'discovery_status', severity: 'error', message: `Invalid discovery_status: ${record.discovery_status}` });
  }
  if (!record.provenance?.catalogue || !record.provenance?.retrieved_at) {
    issues.push({ field: 'provenance', severity: 'error', message: 'provenance.catalogue and retrieved_at are required.' });
  } else if (Number.isNaN(Date.parse(record.provenance.retrieved_at))) {
    issues.push({ field: 'provenance.retrieved_at', severity: 'error', message: 'retrieved_at must be valid ISO date-time.' });
  }

  if (record.physical_parameters) {
    for (const [key, m] of Object.entries(record.physical_parameters)) {
      if (!VALID_MEASUREMENT.has(m.status)) {
        issues.push({ field: `physical_parameters.${key}.status`, severity: 'error', message: `Invalid status ${m.status}` });
      }
      if ((m.status === 'unknown' || m.status === 'not_applicable') && m.value !== null) {
        issues.push({
          field: `physical_parameters.${key}.value`,
          severity: 'error',
          message: `Unknown/not_applicable parameter "${key}" must use null, never 0 or fabricated values.`,
        });
      }
      if (typeof m.unit !== 'string' || m.unit.length === 0) {
        issues.push({ field: `physical_parameters.${key}.unit`, severity: 'error', message: 'Unit string is required.' });
      }
      if (
        m.uncertainty !== undefined &&
        m.uncertainty !== null &&
        typeof m.uncertainty !== 'number' &&
        typeof m.uncertainty !== 'object'
      ) {
        issues.push({
          field: `physical_parameters.${key}.uncertainty`,
          severity: 'error',
          message: 'Measurement uncertainty must be a number, object, or null per Schema V2.0.0.',
        });
      }
    }

    // Physical plausibility sanity check: mass, radius, density when all numeric > 0
    const mass = record.physical_parameters.mass;
    const rad = record.physical_parameters.mean_radius;
    const rho = record.physical_parameters.mean_density;
    if (
      mass &&
      rad &&
      rho &&
      mass.unit === 'kg' &&
      rad.unit === 'km' &&
      rho.unit === 'kg/m^3' &&
      typeof mass.value === 'number' &&
      typeof rad.value === 'number' &&
      typeof rho.value === 'number' &&
      mass.value > 0 &&
      rad.value > 0 &&
      rho.value > 0
    ) {
      const rM = rad.value * 1000;
      const expectedRho = mass.value / ((4 / 3) * Math.PI * rM * rM * rM);
      const relDiff = Math.abs(expectedRho - rho.value) / expectedRho;
      if (relDiff > 0.45) {
        issues.push({
          field: 'physical_parameters.mean_density',
          severity: 'warning',
          message: `Density (${rho.value} kg/m^3) diverges from spherical mass/radius estimate (${expectedRho.toFixed(0)} kg/m^3).`,
        });
      }
    }
  }

  if (record.state) {
    if (!record.state.frame || !record.state.origin || !record.state.epoch) {
      issues.push({
        field: 'state',
        severity: 'error',
        message: 'Spatial state requires explicit frame, origin, and epoch.',
      });
    }
    for (const vecKey of ['position', 'velocity'] as const) {
      const vec = record.state[vecKey];
      if (vec) {
        if (
          !Array.isArray(vec.value) ||
          vec.value.length !== 3 ||
          vec.value.some((n) => typeof n !== 'number' || !Number.isFinite(n))
        ) {
          issues.push({
            field: `state.${vecKey}.value`,
            severity: 'error',
            message: 'Schema V2.0.0 vector3.value must be a 3-element numeric tuple (omit vector3 when position is unknown).',
          });
        }
        if (typeof vec.unit !== 'string' || vec.unit.length === 0) {
          issues.push({
            field: `state.${vecKey}.unit`,
            severity: 'error',
            message: 'Schema V2.0.0 vector3.unit must be a non-empty string.',
          });
        }
      }
    }
  }

  // Ensure hypothetical populations never claim "confirmed"
  if (record.visual?.synthetic && record.discovery_status === 'confirmed') {
    issues.push({
      field: 'discovery_status',
      severity: 'error',
      message: 'Synthetic population cannot be marked confirmed.',
    });
  }

  const valid = issues.every((i) => i.severity !== 'error');
  const errors = issues.filter((i) => i.severity === 'error').map((i) => i.message);
  return {
    valid,
    ok: valid,
    errors,
    issues,
  };
}

/** Explicit human-readable formatting honoring rule: never replace unknown with 0 */
export function formatMeasurementV2(m: MeasurementV2 | undefined): string {
  if (!m) return 'Unknown / Not measured';
  if (m.status === 'unknown') return 'Unknown / Not measured';
  if (m.status === 'not_applicable') return 'Not applicable';
  if (m.value === null) return `Unknown (${m.status})`;
  const valStr =
    typeof m.value === 'number'
      ? Math.abs(m.value) >= 1e6 || (Math.abs(m.value) > 0 && Math.abs(m.value) < 1e-3)
        ? m.value.toExponential(3)
        : Number(m.value.toPrecision(5)).toLocaleString()
      : String(m.value);
  const errStr =
    typeof m.uncertainty === 'number'
      ? ` ± ${m.uncertainty}`
      : typeof m.uncertainty === 'string' && m.uncertainty.length > 0
        ? ` (${m.uncertainty})`
        : m.lower_error !== undefined && m.lower_error !== null && m.upper_error !== undefined && m.upper_error !== null
          ? ` (+${m.upper_error}/−${Math.abs(m.lower_error)})`
          : '';
  const unitStr = m.unit && m.unit !== 'dimensionless' && m.unit !== 'none' ? ` ${m.unit}` : '';
  return `${valStr}${errStr}${unitStr}`;
}
