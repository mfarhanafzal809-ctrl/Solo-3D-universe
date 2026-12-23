export type CosmicScaleRegime =
  | 'surface-probe'
  | 'karman-atmosphere'
  | 'earth-orbit'
  | 'cislunar'
  | 'inner-sol'
  | 'solar-system'
  | 'kuiper-heliopause'
  | 'oort-cloud'
  | 'other-star-systems'
  | 'interstellar'
  | 'stellar-nurseries'
  | 'compact-objects'
  | 'unexplained-anomalies'
  | 'galactic'
  | 'local-group-galaxies'
  | 'galaxy-clusters'
  | 'cosmic-web'
  | 'observable-horizon';

export type CosmicObjectKind =
  | 'satellite'
  | 'probe'
  | 'star'
  | 'planet'
  | 'moon'
  | 'dwarf'
  | 'asteroid'
  | 'comet'
  | 'exoplanet'
  | 'nebula'
  | 'pulsar'
  | 'black-hole'
  | 'quasar'
  | 'galaxy'
  | 'cluster'
  | 'lagrange'
  | 'anomaly'
  | 'cmb';

export interface CitationRef {
  label: string;
  archive: string;
  url: string;
}

export interface NasaMediaItem {
  title: string;
  description: string;
  dateCreated: string;
  imageUrl: string;
  center?: string;
  nasaId: string;
}

export interface SatelliteTleRecord {
  name: string;
  noradId: number;
  line1: string;
  line2: string;
  group: string;
  epochUtc?: string;
  inclinationDeg?: number;
  periodMinutes?: number;
  apogeeKm?: number;
  perigeeKm?: number;
  objectType?: string;
  source: 'celestrak-live' | 'bundled-fallback';
}

export interface SpacecraftVectorRecord {
  id: string;
  name: string;
  horizonsCommand: string;
  xAu: number;
  yAu: number;
  zAu: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  distanceAu: number;
  speedKms: number;
  epochUtc: string;
  source: 'horizons-live' | 'analytical-fallback';
}

export interface SpaceWeatherState {
  solarWindKms: number;
  imfBzNt: number;
  kpIndex: number;
  xrayFluxWm2: number | null;
  xrayClass: string;
  stormLevelG: number;
  radioBlackoutR: number;
  radiationS: number;
  updatedUtc: string;
  source: 'noaa-live' | 'bundled-fallback';
}

/** Compact live Gaia DR3 star tuple for high-density GPU buffer rendering */
export interface GaiaStarRecord {
  sourceId: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  gMag: number;
  bpRp: number;
}

/** Compact NASA Exoplanet Archive pscomppars record (~6,000+ confirmed worlds) */
export interface ConfirmedExoplanetRecord {
  name: string;
  host: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  periodDays?: number;
  radiusEarth?: number;
  massEarth?: number;
  starTempK?: number;
  method?: string;
  discYear?: number;
}

export interface RealStarRecord {
  id: string;
  name: string;
  designation: string;
  constellation: string;
  spectralType: string;
  tempK: number;
  luminositySolar: number;
  radiusSolar: number;
  massSolar: number;
  absMag: number;
  appMag: number;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  description: string;
  hasPlanets?: boolean;
}

export interface CompactObjectRecord {
  id: string;
  name: string;
  designation: string;
  kind: 'black-hole' | 'pulsar' | 'nebula';
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  massLabel: string;
  radiusLabel: string;
  spinOrPeriod: string;
  color: string;
  accentColor: string;
  jetAngleDeg?: number;
  description: string;
  sourceArchive: string;
}

export interface RealGalaxyRecord {
  id: string;
  name: string;
  designation: string;
  morphType: string;
  groupName: string;
  raDeg: number;
  decDeg: number;
  distanceMly: number;
  redshift: number;
  diameterKly: number;
  massSolarLabel: string;
  appMag: number;
  starsEstimate: string;
  color: string;
  tiltDeg: number;
  posAngleDeg: number;
  description: string;
  citations?: CitationRef[];
}

export interface CatalogStatsSummary {
  gaiaTotalCataloged: string;
  milkyWayStarsEstimate: string;
  observableGalaxiesEstimate: string;
  exoplanetsConfirmedLive: number;
  satellitesRendered: number;
  gaiaStarsRendered: number;
  compactObjectsCatalog: number;
  galaxiesCatalog: number;
  source: 'live' | 'mixed' | 'fallback';
}

export interface ObservationLogEntry {
  id: string;
  objectId: string;
  objectName: string;
  kind: CosmicObjectKind;
  regime: CosmicScaleRegime;
  epochJd: number;
  note: string;
  createdAtIso: string;
}

export interface GuidedTourStop {
  objectId: string;
  title: string;
  caption: string;
  regime: CosmicScaleRegime;
  scaleExponent: number;
  dwellSeconds: number;
  solBodyId?: string;
  satNoradId?: number;
  probeId?: string;
  starId?: string;
  compactId?: string;
  galaxyId?: string;
  exoplanetName?: string;
  v2EntityId?: string;
}

export interface GuidedTour {
  id: string;
  title: string;
  description: string;
  isBuiltIn?: boolean;
  stops: GuidedTourStop[];
  createdAtIso: string;
}
