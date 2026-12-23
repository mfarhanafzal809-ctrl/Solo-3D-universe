import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Image as ImageIcon,
  NotebookPen,
  Sparkles,
  ArrowRightLeft,
  Crosshair,
  Maximize2,
  Download,
} from 'lucide-react';
import type { CelestialBodyData, StarSystemData } from '../data/starSystems';
import type {
  CitationRef,
  CompactObjectRecord,
  ConfirmedExoplanetRecord,
  CosmicObjectKind,
  CosmicScaleRegime,
  NasaMediaItem,
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
  SpacecraftVectorRecord,
} from '../types/universe';
import type { TelemetrySnapshot } from '../simulation/orbitalMechanics';
import {
  computeBodySeparation,
  computeHohmannTransfer,
} from '../simulation/orbitalMechanics';
import {
  computeCosmologyFromRedshift,
  formatRaDec,
  tempToBlackbodyHex,
  wienPeakNm,
  type PropagatedSatellite,
} from '../simulation/astrophysics';
import {
  EXOTIC_ANOMALIES,
  LAGRANGE_POINTS,
  OTHER_STAR_SYSTEMS_SHOWCASE,
} from '../data/universeCatalog';
import {
  EXOPLANET_DETECTION_BIASES,
  getMasterV2ById,
  USER_TIME_MODES,
  type MasterV2EntryMeta,
} from '../data/masterInventoryV2';
import { formatMeasurementV2 } from '../types/canonicalV2';
import type { UniverseSelection } from './UniverseViewport';
import type { OverlayMode } from './AstrophysicsOverlays';

type DrawerTab = 'telemetry' | 'physics' | 'media' | 'citations';

interface EncyclopediaDrawerProps {
  selection: UniverseSelection;
  system: StarSystemData;
  solBody: CelestialBodyData | null;
  solSnapshot: TelemetrySnapshot | null;
  sat: SatelliteTleRecord | null;
  satState: PropagatedSatellite | null;
  probe: SpacecraftVectorRecord | null;
  star: RealStarRecord | null;
  compactObject: CompactObjectRecord | null;
  exoplanet: ConfirmedExoplanetRecord | null;
  galaxy: RealGalaxyRecord | null;
  epochJd: number;
  isBookmarked: boolean;
  onToggleBookmark: (objectId: string) => void;
  onAddNote: (payload: {
    objectId: string;
    objectName: string;
    kind: CosmicObjectKind;
    regime: CosmicScaleRegime;
    note: string;
  }) => void;
  onOpenOverlay: (mode: OverlayMode) => void;
  onComparePair: (pair: [string, string] | null) => void;
  onJumpLegacy?: (bridge: NonNullable<MasterV2EntryMeta['legacyBridge']>) => void;
  onZoomClose?: () => void;
  onLayerOverview?: () => void;
  onClose: () => void;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-700/25 py-1.5 last:border-b-0">
      <span className="shrink-0 text-[10.5px] uppercase tracking-[0.06em] text-[#8592a8]">{label}</span>
      <span className="text-right font-mono text-[11.5px] tabular-nums text-[#eef2f8]">{value}</span>
    </div>
  );
}

function safeHttpsUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function EncyclopediaDrawer({
  selection,
  system,
  solBody,
  solSnapshot,
  sat,
  satState,
  probe,
  star,
  compactObject,
  exoplanet,
  galaxy,
  epochJd,
  isBookmarked,
  onToggleBookmark,
  onAddNote,
  onOpenOverlay,
  onComparePair,
  onJumpLegacy,
  onZoomClose,
  onLayerOverview,
  onClose,
}: EncyclopediaDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('telemetry');
  const [noteText, setNoteText] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);

  const [mediaState, setMediaState] = useState<{
    query: string;
    loading: boolean;
    items: NasaMediaItem[];
    error: string | null;
  }>({ query: '', loading: false, items: [], error: null });

  const meta = useMemo(() => {
    if (selection.kind === 'sol' && solBody) {
      return {
        objectId: `sol:${solBody.id}`,
        title: solBody.name,
        subtitle: solBody.classification,
        designation: solBody.designation || system.name,
        description: solBody.description,
        kind: (solBody.kind === 'star' ? 'star' : solBody.kind === 'comet' ? 'comet' : solBody.kind === 'dwarf' ? 'dwarf' : 'planet') as CosmicObjectKind,
        regime: 'solar-system' as CosmicScaleRegime,
        mediaQuery: `${solBody.name} ${solBody.kind === 'comet' ? 'comet' : 'NASA space'}`,
        citations: [
          { label: 'NASA JPL Solar System Dynamics', archive: 'JPL', url: 'https://ssd.jpl.nasa.gov/planets/' },
          { label: 'NASA Planetary Fact Sheet', archive: 'NSSDC', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'sat' && sat) {
      return {
        objectId: `sat:${sat.noradId}`,
        title: sat.name,
        subtitle: sat.objectType || 'Earth Satellite',
        designation: `NORAD ${sat.noradId}`,
        description: `Propagated via live SGP4 orbital elements (${sat.source === 'celestrak-live' ? 'CelesTrak live GP feed' : 'verified bundled TLE fallback'}). Inclination ${sat.inclinationDeg?.toFixed(2) ?? '—'}° · Group: ${sat.group}.`,
        kind: 'satellite' as CosmicObjectKind,
        regime: 'earth-orbit' as CosmicScaleRegime,
        mediaQuery: sat.name.replace(/\(.*\)/, '').trim(),
        citations: [
          { label: 'CelesTrak GP Orbital Elements', archive: 'CelesTrak', url: 'https://celestrak.org/NORAD/elements/' },
          { label: 'N2YO Satellite Tracking', archive: 'N2YO', url: `https://www.n2yo.com/satellite/?s=${sat.noradId}` },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'probe' && probe) {
      return {
        objectId: `probe:${probe.id}`,
        title: probe.name,
        subtitle: 'Deep-Space Mission',
        designation: `NAIF ${probe.horizonsCommand}`,
        description: `Heliocentric state vector sourced from ${probe.source === 'horizons-live' ? 'NASA JPL Horizons live ephemeris' : 'analytical J2000 extrapolation'}.`,
        kind: 'probe' as CosmicObjectKind,
        regime: 'solar-system' as CosmicScaleRegime,
        mediaQuery: `${probe.name} spacecraft NASA`,
        citations: [
          { label: 'NASA JPL Horizons Ephemeris', archive: 'Horizons', url: 'https://ssd.jpl.nasa.gov/horizons/' },
          { label: 'NASA Eyes on the Solar System', archive: 'NASA', url: 'https://eyes.nasa.gov/apps/solar-system/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'star' && star) {
      return {
        objectId: `star:${star.id}`,
        title: star.name,
        subtitle: `${star.spectralType} · ${star.constellation}`,
        designation: star.designation,
        description: star.description,
        kind: (star.spectralType === 'SMBH' ? 'black-hole' : 'star') as CosmicObjectKind,
        regime: 'interstellar' as CosmicScaleRegime,
        mediaQuery: `${star.name.replace(/\(.*\)/, '').trim()} star nebula NASA`,
        citations: [
          { label: 'CDS SIMBAD Astronomical Database', archive: 'SIMBAD', url: `https://simbad.cds.unistra.fr/simbad/sim-id?Ident=${encodeURIComponent(star.name.replace(/\s*\(.*\)/, ''))}` },
          { label: 'ESA Gaia Archive', archive: 'Gaia', url: 'https://gea.esac.esa.int/archive/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'galaxy' && galaxy) {
      return {
        objectId: `gal:${galaxy.id}`,
        title: galaxy.name,
        subtitle: galaxy.morphType,
        designation: galaxy.designation,
        description: galaxy.description,
        kind: (galaxy.morphType.includes('Cluster') ? 'cluster' : 'galaxy') as CosmicObjectKind,
        regime: (galaxy.distanceMly > 150 ? 'galaxy-clusters' : 'local-group-galaxies') as CosmicScaleRegime,
        mediaQuery: `${galaxy.name.replace(/\(.*\)/, '').trim()} galaxy NASA`,
        citations: [
          { label: 'NASA/IPAC Extragalactic Database', archive: 'NED', url: `https://ned.ipac.caltech.edu/byname?objname=${encodeURIComponent(galaxy.designation)}` },
          { label: 'CDS SIMBAD Object Page', archive: 'SIMBAD', url: `https://simbad.cds.unistra.fr/simbad/sim-id?Ident=${encodeURIComponent(galaxy.designation)}` },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'compact' && compactObject) {
      return {
        objectId: `compact:${compactObject.id}`,
        title: compactObject.name,
        subtitle: compactObject.kind === 'black-hole' ? 'Black Hole / Relativistic Core' : compactObject.kind === 'pulsar' ? 'Neutron Star / Pulsar' : 'Emission / Planetary Nebula',
        designation: compactObject.designation,
        description: compactObject.description,
        kind: compactObject.kind as CosmicObjectKind,
        regime: 'compact-objects' as CosmicScaleRegime,
        mediaQuery: `${compactObject.name.replace(/\(.*\)/, '').trim()} NASA`,
        citations: [
          { label: compactObject.sourceArchive, archive: 'Archive', url: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=' + encodeURIComponent(compactObject.designation.replace(/ Core$/, '')) },
          { label: 'Event Horizon Telescope Collaboration', archive: 'EHT', url: 'https://eventhorizontelescope.org/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'exoplanet' && exoplanet) {
      return {
        objectId: `exo:${exoplanet.name}`,
        title: exoplanet.name,
        subtitle: `Confirmed Exoplanet · ${exoplanet.host}`,
        designation: exoplanet.discYear ? `Disc. ${exoplanet.discYear}` : 'NASA Archive',
        description: `Confirmed extrasolar planet orbiting ${exoplanet.host} at ${exoplanet.distanceLy.toFixed(1)} light-years, sourced live from the NASA Exoplanet Archive (pscomppars).`,
        kind: 'exoplanet' as CosmicObjectKind,
        regime: 'interstellar' as CosmicScaleRegime,
        mediaQuery: `${exoplanet.host} exoplanet NASA`,
        citations: [
          { label: 'NASA Exoplanet Archive', archive: 'NASA', url: 'https://exoplanetarchive.ipac.caltech.edu/' },
          { label: 'NASA Eyes on Exoplanets', archive: 'NASA', url: 'https://eyes.nasa.gov/apps/exo/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'lagrange') {
      const lp = LAGRANGE_POINTS.find((x) => x.id === selection.id) ?? LAGRANGE_POINTS[0];
      return {
        objectId: `lagrange:${lp.id}`,
        title: lp.label,
        subtitle: 'Sun-Earth Gravitational Equilibrium',
        designation: lp.id,
        description: `${lp.note}. Lagrange points are special positions in a two-body gravitational system where combined gravity and orbital centripetal force balance.`,
        kind: 'lagrange' as CosmicObjectKind,
        regime: 'cislunar' as CosmicScaleRegime,
        mediaQuery: lp.id === 'L2' ? 'James Webb Space Telescope L2 NASA' : 'SOHO spacecraft L1 NASA',
        citations: [
          { label: 'NASA Solar System Exploration — Lagrange Points', archive: 'NASA', url: 'https://solarsystem.nasa.gov/resources/754/what-is-a-lagrange-point/' },
          { label: 'ESA Science — L2 Observatory Hub', archive: 'ESA', url: 'https://www.esa.int/Enabling_Support/Space_Engineering_Technology/L2' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'anomaly') {
      const a = EXOTIC_ANOMALIES.find((x) => x.id === selection.id) ?? EXOTIC_ANOMALIES[0];
      return {
        objectId: `anomaly:${a.id}`,
        title: a.name,
        subtitle: `${a.status} · ${a.metricLabel}`,
        designation: a.shapeType.toUpperCase(),
        description: a.description,
        kind: 'anomaly' as CosmicObjectKind,
        regime: 'unexplained-anomalies' as CosmicScaleRegime,
        mediaQuery: a.status === 'Observed Structure' ? `${a.name} NASA` : 'black hole gravitational lensing NASA',
        citations: [
          { label: 'NASA Universe Exploration', archive: 'NASA', url: 'https://science.nasa.gov/universe/' },
          { label: 'arXiv General Relativity & Cosmology', archive: 'arXiv', url: 'https://arxiv.org/list/gr-qc/recent' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'alien-system') {
      const s = OTHER_STAR_SYSTEMS_SHOWCASE.find((x) => x.id === selection.id) ?? OTHER_STAR_SYSTEMS_SHOWCASE[0];
      return {
        objectId: `asys:${s.id}`,
        title: s.name,
        subtitle: `${s.spectralType} · ${s.planets.length} Orbiting Worlds`,
        designation: `${s.distanceLy.toLocaleString()} ly`,
        description: s.note,
        kind: 'exoplanet' as CosmicObjectKind,
        regime: 'other-star-systems' as CosmicScaleRegime,
        mediaQuery: `${s.name.split('(')[0].trim()} exoplanet system NASA`,
        citations: [
          { label: 'NASA Exoplanet Archive', archive: 'NASA', url: 'https://exoplanetarchive.ipac.caltech.edu/' },
          { label: 'ESA Exoplanet Missions', archive: 'ESA', url: 'https://www.esa.int/Science_Exploration/Space_Science/Exoplanets' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'nebula') {
      return {
        objectId: `neb:${selection.id}`,
        title: selection.id.replace(/^(neb|clu)-/, '').replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        subtitle: 'Sculpted Nebula / Star Cluster',
        designation: 'Milky Way',
        description: 'Three-dimensional emission nebula, supernova remnant, or star cluster rendered in the Stellar Nurseries layer. Double-click or scroll closer to inspect its volumetric shells.',
        kind: 'nebula' as CosmicObjectKind,
        regime: 'stellar-nurseries' as CosmicScaleRegime,
        mediaQuery: `${selection.id.replace(/^(neb|clu)-/, '')} nebula NASA JWST`,
        citations: [
          { label: 'NASA James Webb Space Telescope Archive', archive: 'JWST', url: 'https://webbtelescope.org/images' },
          { label: 'Hubble Space Telescope Gallery', archive: 'HST', url: 'https://hubblesite.org/images' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'surface-craft') {
      const label =
        selection.id === 'hw-jwst'
          ? 'James Webb Space Telescope'
          : selection.id === 'hw-voyager'
            ? 'Voyager 1 Interstellar Probe'
            : selection.id === 'hw-hubble'
              ? 'Hubble Space Telescope'
              : selection.id === 'hw-css'
                ? 'Tiangong Chinese Space Station (CSS)'
                : 'International Space Station (ISS)';
      return {
        objectId: `craft:${selection.id}`,
        title: label,
        subtitle: 'Close-Up Spacecraft Hardware',
        designation: 'Scale 10^0 – 10^4 m',
        description: 'Interactive 3D spacecraft model inside the closest cosmic zoom layer. Drag freely to inspect structural dishes, sunshields, mirrors, and solar wings.',
        kind: 'probe' as CosmicObjectKind,
        regime: 'surface-probe' as CosmicScaleRegime,
        mediaQuery: `${label} NASA`,
        citations: [
          { label: 'NASA Missions Catalog', archive: 'NASA', url: 'https://www.nasa.gov/missions/' },
        ] as CitationRef[],
      };
    }
    if (selection.kind === 'v2') {
      const rec = getMasterV2ById(selection.id);
      if (rec) {
        return {
          objectId: rec.entity_id,
          title: rec.canonical_name,
          subtitle: `${rec.object_type} · ${rec.discovery_status.toUpperCase()}`,
          designation: rec.aliases?.[0] ?? rec.state?.frame ?? 'Schema 2.0.0',
          description: rec.meta.summary,
          kind: 'nebula' as CosmicObjectKind,
          regime: rec.meta.targetRegime,
          mediaQuery: `${rec.canonical_name.replace(/\(.*\)/, '').trim()} NASA`,
          citations: [
            {
              label: `${rec.provenance.catalogue} (${rec.provenance.release ?? '2026'})`,
              archive: 'Primary',
              url: rec.provenance.source_url ?? 'https://science.nasa.gov/',
            },
          ] as CitationRef[],
        };
      }
    }
    return {
      objectId: 'cmb:horizon',
      title: 'Cosmic Microwave Background',
      subtitle: 'Surface of Last Scattering',
      designation: 'z ≈ 1100',
      description: 'Thermal blackbody relic radiation (2.725 K today) emitted 380,000 years after the Big Bang, forming the edge of our electromagnetic observable universe.',
      kind: 'cmb' as CosmicObjectKind,
      regime: 'observable-horizon' as CosmicScaleRegime,
      mediaQuery: 'Planck Cosmic Microwave Background CMB',
      citations: [
        { label: 'ESA Planck Legacy Archive', archive: 'Planck', url: 'https://pla.esac.esa.int/' },
        { label: 'NASA LAMBDA CMB Archive', archive: 'NASA', url: 'https://lambda.gsfc.nasa.gov/' },
      ] as CitationRef[],
    };
  }, [selection, solBody, sat, probe, star, compactObject, exoplanet, galaxy, system.name]);

  // Lazily fetch verified NASA Images when opening the Media tab
  useEffect(() => {
    if (tab !== 'media') return;
    if (mediaState.query === meta.mediaQuery && !mediaState.loading) return;
    const ctrl = new AbortController();
    setMediaState({ query: meta.mediaQuery, loading: true, items: [], error: null });

    fetch(`/api/astro/media?q=${encodeURIComponent(meta.mediaQuery)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        const items = Array.isArray(data?.items)
          ? (data.items as NasaMediaItem[]).filter((it) => safeHttpsUrl(it.imageUrl) !== null)
          : [];
        setMediaState({ query: meta.mediaQuery, loading: false, items, error: null });
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setMediaState({
          query: meta.mediaQuery,
          loading: false,
          items: [],
          error: err instanceof Error ? err.message : 'Unable to reach NASA media archive.',
        });
      });
    return () => ctrl.abort();
  }, [tab, meta.mediaQuery]);

  // Reset tab if object changes from e.g. citations to telemetry
  useEffect(() => {
    setNoteSaved(false);
    setNoteText('');
  }, [meta.objectId]);

  const transferFromEarth = useMemo(() => {
    if (selection.kind !== 'sol' || !solBody || solBody.kind === 'star' || solBody.id === 'earth') return null;
    const earth = system.bodies.find((b) => b.id === 'earth');
    if (!earth) return null;
    return {
      transfer: computeHohmannTransfer(earth, solBody, system.starMassSolar),
      sep: computeBodySeparation(earth, solBody, epochJd, system),
    };
  }, [selection.kind, solBody, system, epochJd]);

  const galCosmo = useMemo(() => {
    if (!galaxy) return null;
    return computeCosmologyFromRedshift(Math.max(0, galaxy.redshift));
  }, [galaxy]);

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) return;
    onAddNote({
      objectId: meta.objectId,
      objectName: meta.title,
      kind: meta.kind,
      regime: meta.regime,
      note: trimmed,
    });
    setNoteText('');
    setNoteSaved(true);
    window.setTimeout(() => setNoteSaved(false), 2200);
  };

  return (
    <aside
      data-testid="encyclopedia-drawer"
      className="pointer-events-auto fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] top-auto z-40 flex max-h-[54dvh] w-auto flex-col overflow-hidden rounded-xl border border-slate-600/45 bg-[rgba(9,13,22,0.985)] text-slate-100 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.92)] sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-16 sm:z-30 sm:max-h-[calc(100dvh-11.5rem)] sm:w-[356px] sm:rounded-lg"
      aria-label={`${meta.title} encyclopedia`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-800/90 px-4 pb-3 pt-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-[0.09em] text-[#98a6bd]">
            <span className="truncate">{meta.subtitle}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0 font-mono text-[#c5d0e2]">{meta.designation}</span>
          </div>
          <h2 className="mt-0.5 truncate font-[family-name:var(--font-display)] text-[21px] font-semibold leading-tight tracking-[-0.015em] text-[#f5f8fc]">
            {meta.title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleBookmark(meta.objectId)}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark object'}
            className={`flex h-7 w-7 items-center justify-center rounded border transition-colors cursor-pointer ${
              isBookmarked
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-700/80 text-slate-400 hover:border-amber-400/40 hover:text-amber-200'
            }`}
          >
            {isBookmarked ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close encyclopedia"
            className="flex h-7 w-7 items-center justify-center rounded border border-slate-700/80 text-slate-400 hover:border-slate-500 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Camera Action Strip */}
      {(onZoomClose || onLayerOverview) && (
        <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-[#080d18] px-4 py-1.5">
          {onZoomClose && (
            <button
              type="button"
              onClick={onZoomClose}
              className="flex flex-1 items-center justify-center gap-1 rounded border border-sky-400/35 bg-sky-500/12 py-1 text-[10.5px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
            >
              <Crosshair className="h-3 w-3" />
              Zoom Close
            </button>
          )}
          {onLayerOverview && (
            <button
              type="button"
              onClick={onLayerOverview}
              className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700/80 bg-[#0d1424] py-1 text-[10.5px] font-medium text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
              Overview
            </button>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-800/90 px-2 pt-1" role="tablist">
        {(
          [
            { id: 'telemetry', label: 'Telemetry' },
            { id: 'physics', label: 'Physics' },
            { id: 'media', label: 'NASA Media' },
            { id: 'citations', label: 'Sources' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 border-b-2 py-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] transition-colors cursor-pointer ${
              tab === t.id
                ? 'border-sky-400 text-[#f5f8fc]'
                : 'border-transparent text-[#8592a8] hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="orrery-scroll overflow-y-auto px-4 py-3 text-[12px]">
        {tab === 'telemetry' && (
          <div className="space-y-2.5">
            <p className="text-[11.5px] leading-[1.5] text-[#b4c0d4]">{meta.description}</p>

            {/* Sol / Exoplanet Body */}
            {selection.kind === 'sol' && solBody && (
              <div>
                {solSnapshot && solBody.kind !== 'star' && (
                  <>
                    <MetricRow label="Heliocentric" value={`${solSnapshot.distanceAu.toFixed(4)} AU`} />
                    <MetricRow label="Distance (km)" value={`${solSnapshot.distanceMillionKm.toFixed(2)} M km`} />
                    <MetricRow label="Orbital Speed" value={`${solSnapshot.velocityKms.toFixed(2)} km/s`} />
                    <MetricRow label="Irradiance" value={`${solSnapshot.irradianceWm2 >= 10 ? solSnapshot.irradianceWm2.toFixed(1) : solSnapshot.irradianceWm2.toFixed(2)} W/m²`} />
                    <MetricRow label="Light-Time" value={`${solSnapshot.lightTimeMinutes.toFixed(2)} min`} />
                    <MetricRow label="True Anomaly" value={`${solSnapshot.trueAnomalyDeg.toFixed(1)}°`} />
                    {solSnapshot.earthDistanceAu !== null && (
                      <MetricRow label="From Earth" value={`${solSnapshot.earthDistanceAu.toFixed(4)} AU`} />
                    )}
                    {solSnapshot.apparentMagnitude !== null && (
                      <MetricRow label="App. Mag (V)" value={solSnapshot.apparentMagnitude.toFixed(2)} />
                    )}
                  </>
                )}
                <MetricRow label="Mean Radius" value={`${solBody.radiusKm.toLocaleString()} km`} />
                <MetricRow label="Mass" value={solBody.massKg} />
                <MetricRow label="Surface Gravity" value={`${solBody.surfaceGravityMs2.toFixed(2)} m/s²`} />
                <MetricRow label="Escape Speed" value={`${solBody.escapeVelocityKms.toFixed(2)} km/s`} />
                <MetricRow label="Mean Temp" value={`${solBody.meanTempC} °C (${solBody.meanTempC + 273} K)`} />
                <MetricRow label="Known Moons" value={String(solBody.moonCount)} />
                {solBody.pressureReferenceLevel && (
                  <MetricRow label="Reference Level" value={solBody.pressureReferenceLevel} />
                )}
                {solBody.discoveryInfo && (
                  <MetricRow label="Discovery" value={solBody.discoveryInfo} />
                )}
                <div className="mt-1.5 rounded border border-slate-800/90 bg-[#070b15] px-2 py-1 font-mono text-[9.5px] text-slate-400">
                  Time Mode: <span className="text-sky-300">{USER_TIME_MODES[0].label}</span> · {USER_TIME_MODES[0].uiDisclosure}
                </div>
                {solBody.kind !== 'star' && (() => {
                  const rRatio = solBody.radiusKm / 6371;
                  const gRatio = solBody.surfaceGravityMs2 / 9.81;
                  const vRatio = solBody.escapeVelocityKms / 11.186;
                  const toPct = (val: number) => Math.min(100, Math.max(4, ((Math.log10(Math.max(val, 0.005)) + 2.3) / 3.5) * 100));
                  return (
                    <div className="mt-2.5 space-y-1.5 rounded border border-slate-800 bg-[#070b15] p-2.5">
                      <div className="text-[9.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                        Compared to Earth (log scale)
                      </div>
                      {[
                        { label: 'Radius', ratio: rRatio, color: 'bg-sky-400' },
                        { label: 'Gravity', ratio: gRatio, color: 'bg-amber-400' },
                        { label: 'Escape V', ratio: vRatio, color: 'bg-emerald-400' },
                      ].map((row) => (
                        <div key={row.label} className="space-y-0.5">
                          <div className="flex justify-between font-mono text-[10px] tabular-nums text-slate-300">
                            <span>{row.label}</span>
                            <span>{row.ratio >= 10 ? row.ratio.toFixed(1) : row.ratio.toFixed(2)}× Earth</span>
                          </div>
                          <div className="relative h-1.5 w-full overflow-hidden rounded-sm bg-slate-800">
                            <div className={`h-full ${row.color}`} style={{ width: `${toPct(row.ratio)}%` }} />
                            <div className="absolute top-0 bottom-0 w-[1px] bg-white/60" style={{ left: `${toPct(1)}%` }} title="1.0× Earth" />
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
                {transferFromEarth?.transfer && (
                  <div className="mt-2.5 space-y-1.5 rounded border border-sky-500/25 bg-[#091220] p-2.5">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.08em] text-sky-300">
                      <span>Earth Hohmann Transfer</span>
                      <span className="font-mono">{transferFromEarth.transfer.totalDeltaVKms.toFixed(2)} km/s</span>
                    </div>
                    <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-300">
                      <span>Transit: {transferFromEarth.transfer.transitDays > 730 ? `${(transferFromEarth.transfer.transitDays / 365.25).toFixed(2)} yr` : `${transferFromEarth.transfer.transitDays.toFixed(0)} d`}</span>
                      <span>Sep: {transferFromEarth.sep.distanceAu.toFixed(3)} AU</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onComparePair(['earth', solBody.id])}
                      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3 w-3" />
                      Toggle 3D Separation Line
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Satellite */}
            {selection.kind === 'sat' && sat && (
              <div>
                <MetricRow label="NORAD Catalog" value={String(sat.noradId)} />
                <MetricRow label="Orbit Group" value={sat.group} />
                <MetricRow label="Feed Source" value={sat.source === 'celestrak-live' ? 'CelesTrak Live' : 'Bundled TLE'} />
                <MetricRow label="Inclination" value={sat.inclinationDeg ? `${sat.inclinationDeg.toFixed(2)}°` : '—'} />
                {satState && (
                  <>
                    <MetricRow label="Latitude" value={`${satState.latDeg.toFixed(3)}°`} />
                    <MetricRow label="Longitude" value={`${satState.lonDeg.toFixed(3)}°`} />
                    <MetricRow label="Altitude" value={`${satState.altKm.toFixed(1)} km`} />
                    <MetricRow label="Velocity" value={`${satState.speedKms.toFixed(3)} km/s`} />
                    <MetricRow label="Lighting" value={satState.inSunlight ? 'Sunlit' : 'Earth Shadow'} />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onOpenOverlay('ground-track')}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                >
                  Open Live Ground-Track Map
                </button>
              </div>
            )}

            {/* Probe */}
            {selection.kind === 'probe' && probe && (
              <div>
                <MetricRow label="Heliocentric Dist" value={`${probe.distanceAu.toFixed(3)} AU`} />
                <MetricRow label="Distance (km)" value={`${Math.round(probe.distanceAu * 149.598).toLocaleString()} M km`} />
                <MetricRow label="One-Way Signal" value={`${((probe.distanceAu * 149597870.7) / 299792.458 / 60).toFixed(1)} min`} />
                <MetricRow label="Speed" value={`${probe.speedKms.toFixed(2)} km/s`} />
                <MetricRow label="XYZ (AU)" value={`${probe.xAu.toFixed(2)}, ${probe.yAu.toFixed(2)}, ${probe.zAu.toFixed(2)}`} />
                <MetricRow label="Epoch" value={probe.epochUtc.slice(0, 16).replace('T', ' ') + 'Z'} />
                <MetricRow label="Source" value={probe.source === 'horizons-live' ? 'JPL Horizons Live' : 'Analytical Fallback'} />
              </div>
            )}

            {/* Star */}
            {selection.kind === 'star' && star && (
              <div>
                <MetricRow label="Distance" value={`${star.distanceLy.toLocaleString()} ly`} />
                <MetricRow label="RA / Dec" value={formatRaDec(star.raDeg, star.decDeg)} />
                <MetricRow label="Spectral Type" value={star.spectralType} />
                <MetricRow label="Temperature" value={`${star.tempK.toLocaleString()} K`} />
                <MetricRow label="Luminosity" value={`${star.luminositySolar.toLocaleString()} L☉`} />
                <MetricRow label="Radius" value={`${star.radiusSolar.toLocaleString()} R☉`} />
                <MetricRow label="Mass" value={`${star.massSolar.toLocaleString()} M☉`} />
                <MetricRow label="App / Abs Mag" value={`${star.appMag.toFixed(2)} / ${star.absMag.toFixed(2)}`} />
              </div>
            )}

            {/* Galaxy */}
            {selection.kind === 'galaxy' && galaxy && (
              <div>
                <MetricRow label="Group / Cluster" value={galaxy.groupName} />
                <MetricRow label="Distance" value={galaxy.distanceMly < 1000 ? `${galaxy.distanceMly.toFixed(2)} Mly` : `${(galaxy.distanceMly / 1000).toFixed(2)} Gly`} />
                <MetricRow label="Redshift (z)" value={galaxy.redshift.toFixed(5)} />
                <MetricRow label="RA / Dec" value={formatRaDec(galaxy.raDeg, galaxy.decDeg)} />
                <MetricRow label="Diameter" value={`${galaxy.diameterKly.toLocaleString()} kly`} />
                <MetricRow label="Est. Stars" value={galaxy.starsEstimate} />
                <MetricRow label="Total Mass" value={galaxy.massSolarLabel} />
                <MetricRow label="App. Mag" value={galaxy.appMag.toFixed(2)} />
              </div>
            )}

            {/* Compact Object (Black Hole / Pulsar / Nebula) */}
            {selection.kind === 'compact' && compactObject && (
              <div>
                <MetricRow label="Distance" value={`${compactObject.distanceLy.toLocaleString()} ly`} />
                <MetricRow label="RA / Dec" value={formatRaDec(compactObject.raDeg, compactObject.decDeg)} />
                <MetricRow label="Mass" value={compactObject.massLabel} />
                <MetricRow label="Radius / Scale" value={compactObject.radiusLabel} />
                <MetricRow label="Spin / Nature" value={compactObject.spinOrPeriod} />
                <MetricRow label="Source Archive" value={compactObject.sourceArchive} />
                <div className="mt-2 rounded border border-amber-500/25 bg-[#120e09] p-2 text-[10.5px] leading-relaxed text-amber-100/85">
                  {compactObject.kind === 'black-hole'
                    ? 'Event horizon marks the causal boundary beyond which escape speed exceeds c. Relativistic jets and accretion glow originate outside the horizon.'
                    : compactObject.kind === 'pulsar'
                      ? 'Rapidly rotating magnetized neutron star sweeping twin synchrotron radiation beams across space with atomic-clock regularity.'
                      : 'Ionized gas and dust shell sculpted by stellar winds or supernova shockwaves, seeding future star-forming clouds.'}
                </div>
              </div>
            )}

            {/* Confirmed NASA Exoplanet */}
            {selection.kind === 'exoplanet' && exoplanet && (() => {
              const methodLower = (exoplanet.method ?? '').toLowerCase();
              const biasEntry = EXOPLANET_DETECTION_BIASES.find((b) =>
                methodLower.includes(b.method.toLowerCase()),
              );
              return (
                <div className="space-y-2">
                  <div>
                    <MetricRow label="Host Star" value={exoplanet.host} />
                    <MetricRow label="Distance" value={`${exoplanet.distanceLy.toFixed(1)} ly`} />
                    <MetricRow label="RA / Dec" value={formatRaDec(exoplanet.raDeg, exoplanet.decDeg)} />
                    {exoplanet.periodDays !== undefined && (
                      <MetricRow label="Orbital Period" value={`${exoplanet.periodDays < 10 ? exoplanet.periodDays.toFixed(3) : exoplanet.periodDays.toFixed(1)} d`} />
                    )}
                    {exoplanet.radiusEarth !== undefined && (
                      <MetricRow label="Radius" value={`${exoplanet.radiusEarth.toFixed(2)} R⊕`} />
                    )}
                    {exoplanet.massEarth !== undefined && (
                      <MetricRow label="Mass" value={`${exoplanet.massEarth.toFixed(1)} M⊕`} />
                    )}
                    {exoplanet.starTempK !== undefined && (
                      <MetricRow label="Host Temp" value={`${Math.round(exoplanet.starTempK).toLocaleString()} K`} />
                    )}
                    {exoplanet.method && <MetricRow label="Detection" value={exoplanet.method} />}
                  </div>
                  {biasEntry && (
                    <div className="rounded border border-sky-500/25 bg-[#081224] p-2 text-[10px] leading-relaxed text-sky-100/90">
                      <span className="font-mono text-[9px] uppercase tracking-[0.06em] text-sky-300">
                        Detection Bias ({biasEntry.method}):{' '}
                      </span>
                      {biasEntry.bias}
                    </div>
                  )}
                  <div className="rounded border border-amber-500/30 bg-[#141008] p-2 text-[10px] leading-relaxed text-amber-100/85">
                    <span className="font-mono text-[9px] uppercase tracking-[0.06em] text-amber-300">
                      Habitability Guardrail (§6.4):{' '}
                    </span>
                    Do not infer habitability from orbital distance alone; radial-velocity M sin(i) ambiguity, stellar flares, atmosphere, and evolution remain critical.
                  </div>
                </div>
              );
            })()}

            {/* Lagrange Point */}
            {selection.kind === 'lagrange' && (
              <div>
                <MetricRow label="Point" value={selection.id} />
                <MetricRow label="System" value="Sun – Earth" />
                <MetricRow label="Approx. Distance" value={selection.id === 'L1' || selection.id === 'L2' ? '1.50 million km' : '1.00 AU'} />
                <MetricRow label="Stability" value={selection.id === 'L4' || selection.id === 'L5' ? 'Stable (Trojan wells)' : 'Meta-stable (Halo orbit)'} />
              </div>
            )}

            {/* Exotic / Theoretical Cosmic Shape */}
            {selection.kind === 'anomaly' && (() => {
              const a = EXOTIC_ANOMALIES.find((x) => x.id === selection.id);
              if (!a) return null;
              const basisNote =
                a.status === 'Observed Structure'
                  ? 'Directly observed or gravitationally inferred in sky-survey data across gamma-ray, X-ray, or lensing catalogs.'
                  : a.status === 'Candidate'
                    ? 'Supported by observational anomalies or microlensing statistics, with multiple competing astrophysical explanations still active.'
                    : 'Mathematically consistent solution or speculative concept in general relativity / cosmology without confirmed direct observation.';
              const tone =
                a.status === 'Observed Structure'
                  ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200'
                  : a.status === 'Candidate'
                    ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                    : 'border-violet-500/35 bg-violet-950/25 text-violet-200';
              return (
                <div className="space-y-2">
                  <div>
                    <MetricRow label="Classification" value={a.status} />
                    <MetricRow label="Feature" value={a.metricLabel} />
                    <MetricRow label="3D Form" value={a.shapeType} />
                  </div>
                  <div className={`rounded border p-2.5 text-[10.5px] leading-relaxed ${tone}`}>
                    <div className="mb-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em]">
                      Scientific Basis · {a.status}
                    </div>
                    {basisNote}
                  </div>
                </div>
              );
            })()}

            {/* Other Star System */}
            {selection.kind === 'alien-system' && (() => {
              const s = OTHER_STAR_SYSTEMS_SHOWCASE.find((x) => x.id === selection.id);
              if (!s) return null;
              return (
                <div className="space-y-2.5">
                  <div>
                    <MetricRow label="Spectral Class" value={s.spectralType} />
                    <MetricRow label="Distance" value={`${s.distanceLy.toLocaleString()} ly`} />
                    <MetricRow label="Worlds Shown" value={`${s.planets.length} orbiting planets`} />
                    <MetricRow label="Debris Disk" value={s.hasProtoDisk ? 'Present' : 'Cleared'} />
                  </div>
                  <div className="overflow-hidden rounded border border-slate-800 bg-[#070b15]">
                    <div className="border-b border-slate-800 px-2.5 py-1 text-[9.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                      System Architecture
                    </div>
                    <table className="w-full text-left font-mono text-[10.5px] tabular-nums">
                      <thead className="border-b border-slate-800/70 text-[9px] uppercase text-slate-500">
                        <tr>
                          <th className="px-2.5 py-1 font-normal">World</th>
                          <th className="px-2 py-1 font-normal">Rel. Orbit</th>
                          <th className="px-2 py-1 font-normal">Class</th>
                          <th className="px-2.5 py-1 text-right font-normal">Rings</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50 text-slate-200">
                        {s.planets.map((p) => {
                          const sizeClass = p.radius >= 0.72 ? 'Giant' : p.radius >= 0.45 ? 'Sub-Nep.' : 'Rocky';
                          return (
                            <tr key={p.name}>
                              <td className="flex items-center gap-1.5 px-2.5 py-1">
                                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                                <span className="truncate max-w-[92px]">{p.name}</span>
                              </td>
                              <td className="px-2 py-1 text-slate-300">{p.orbitR.toFixed(1)} u</td>
                              <td className="px-2 py-1 text-slate-400">{sizeClass}</td>
                              <td className="px-2.5 py-1 text-right text-slate-300">{p.hasRing ? 'Yes' : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* CMB */}
            {selection.kind === 'cmb' && (
              <div>
                <MetricRow label="Redshift" value="z ≈ 1089.8" />
                <MetricRow label="Temperature Today" value="2.7255 K" />
                <MetricRow label="Emission Temp" value="~3,000 K" />
                <MetricRow label="Emission Age" value="379,000 yr" />
                <MetricRow label="Comoving Horizon" value="46.5 Gly" />
                <MetricRow label="Anisotropy ΔT/T" value="~1 × 10⁻⁵" />
              </div>
            )}

            {/* Schema V2.0.0 Canonical Inventory Inspector */}
            {selection.kind === 'v2' && (() => {
              const rec = getMasterV2ById(selection.id);
              if (!rec) return null;
              const paramEntries = Object.entries(rec.physical_parameters ?? {});
              const handleExportV2 = () => {
                const { meta: _uiMeta, ...canonicalPayload } = rec;
                const blob = new Blob([JSON.stringify(canonicalPayload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${rec.entity_id.replace(/[^a-z0-9_-]/gi, '_')}-v2.json`;
                a.click();
                URL.revokeObjectURL(url);
              };
              return (
                <div className="space-y-2.5" data-testid="v2-inspector-panel">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-sky-200">
                      {rec.discovery_status}
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-400">
                      {rec.taxonomy_path.join(' → ')}
                    </span>
                  </div>

                  {rec.uncertainty?.synthetic && (
                    <div className="rounded border border-fuchsia-500/35 bg-fuchsia-950/25 p-2 text-[10px] leading-relaxed text-fuchsia-200">
                      Synthetic / Theoretical Model Layer ({rec.uncertainty.simulation_model ?? 'Theoretical model'}) — do not treat as confirmed catalogued point detections.
                    </div>
                  )}

                  {paramEntries.length > 0 && (
                    <div className="rounded border border-slate-800 bg-[#070b15] px-2.5 py-1.5">
                      <div className="mb-1 text-[9.5px] uppercase tracking-[0.07em] text-[#8ea0ba]">
                        Physical &amp; Observational Parameters
                      </div>
                      {paramEntries.map(([key, m]) => (
                        <MetricRow
                          key={key}
                          label={`${key.replace(/_/g, ' ')} (${m.status})`}
                          value={formatMeasurementV2(m)}
                        />
                      ))}
                    </div>
                  )}

                  {rec.state && (
                    <div className="rounded border border-slate-800 bg-[#070b15] px-2.5 py-1.5">
                      <div className="mb-1 text-[9.5px] uppercase tracking-[0.07em] text-[#8ea0ba]">
                        Coordinate &amp; Time Frame
                      </div>
                      <MetricRow label="Frame" value={rec.state.frame ?? 'Unknown / Not measured'} />
                      <MetricRow label="Origin" value={rec.state.origin ?? 'Unknown / Not measured'} />
                      <MetricRow label="Epoch / Scale" value={`${rec.state.epoch ?? 'Unknown'} (${rec.state.time_scale ?? 'unknown'})`} />
                      {rec.state.distance_method && (
                        <MetricRow label="Distance Method" value={rec.state.distance_method} />
                      )}
                    </div>
                  )}

                  {rec.relations && rec.relations.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[9.5px] uppercase tracking-[0.07em] text-[#8ea0ba]">
                        Typed Hierarchy Relations (§1.2)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {rec.relations.map((rel, idx) => (
                          <span
                            key={`${rel.type}-${rel.target_id}-${idx}`}
                            className="rounded border border-slate-700/80 bg-[#0b1220] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300"
                          >
                            <span className="text-sky-300">{rel.type}</span> → {rel.target_id.replace(/^urn:cosmos:/, '')}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {rec.meta.caveats.length > 0 && (
                    <div className="rounded border border-amber-500/30 bg-[#141008] p-2 text-[10px] leading-relaxed text-amber-100/85">
                      <div className="mb-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-amber-300">
                        Scientific Caveats
                      </div>
                      <ul className="list-disc space-y-0.5 pl-3.5">
                        {rec.meta.caveats.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rec.meta.legacyBridge && onJumpLegacy && (
                      <button
                        type="button"
                        onClick={() => onJumpLegacy(rec.meta.legacyBridge!)}
                        className="flex flex-1 items-center justify-center gap-1 rounded border border-sky-400/40 bg-sky-500/15 py-1.5 text-[10.5px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3" />
                        Focus Linked 3D Object
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="export-v2-record-json"
                      onClick={handleExportV2}
                      className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700 bg-[#0a101d] py-1.5 text-[10.5px] font-medium text-slate-200 hover:border-sky-400/50 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      Export JSON (2.0.0)
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {tab === 'physics' && (
          <div className="space-y-3">
            {selection.kind === 'sol' && solBody && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                  Orbital Elements &amp; Bulk Properties
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px] tabular-nums">
                  {[
                    { label: 'Semi-Major Axis', value: solBody.kind === 'star' ? '0.000 AU' : `${solBody.semiMajorAxisAu.toFixed(3)} AU` },
                    { label: 'Eccentricity', value: solBody.eccentricity.toFixed(4) },
                    { label: 'Inclination', value: `${solBody.inclinationDeg.toFixed(2)}°` },
                    { label: 'Orbital Period', value: solBody.kind === 'star' ? '~230 Myr (Gal.)' : solBody.orbitalPeriodDays > 730 ? `${(solBody.orbitalPeriodDays / 365.25).toFixed(2)} yr` : `${solBody.orbitalPeriodDays.toFixed(1)} d` },
                    { label: 'Rotation Period', value: `${Math.abs(solBody.rotationPeriodHours).toFixed(1)} h${solBody.rotationPeriodHours < 0 ? ' (R)' : ''}` },
                    { label: 'Axial Tilt', value: `${solBody.axialTiltDeg.toFixed(1)}°` },
                    { label: 'Bulk Density', value: `${solBody.densityGcm3.toFixed(2)} g/cm³` },
                    { label: 'Geom. Albedo', value: solBody.geometricAlbedo.toFixed(2) },
                    { label: 'Surface Pressure', value: solBody.surfacePressureLabel },
                  ].map((item) => (
                    <div key={item.label} className="rounded border border-slate-800 bg-[#070b15] px-2 py-1">
                      <div className="text-[9px] uppercase tracking-[0.05em] text-[#8592a8]">{item.label}</div>
                      <div className="truncate text-[#eef2f8]">{item.value}</div>
                    </div>
                  ))}
                </div>
                {solBody.pressureReferenceLevel && (
                  <div className="rounded border border-amber-500/30 bg-[#141008] px-2.5 py-1.5 text-[10px] text-amber-100/85">
                    Gas/Ice Giant Surface Convention: <strong className="text-amber-300">{solBody.pressureReferenceLevel}</strong>
                  </div>
                )}
              </div>
            )}

            {selection.kind === 'sol' && solBody?.atmosphereComposition && (
              <div>
                <div className="mb-1.5 text-[10.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                  Atmospheric Composition
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-sm bg-slate-800">
                  {solBody.atmosphereComposition.map((g) => (
                    <div
                      key={g.formula}
                      style={{ width: `${Math.max(1.5, g.percent)}%`, backgroundColor: g.color }}
                      title={`${g.name}: ${g.percent}%`}
                    />
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  {solBody.atmosphereComposition.map((g) => (
                    <div key={g.formula} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="inline-block h-2 w-2 rounded-[2px]" style={{ backgroundColor: g.color }} />
                        {g.formula}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">{g.percent}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {star && (
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded border border-slate-800 bg-[#060912] p-2.5">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.08em] text-slate-400">Blackbody Peak (Wien)</div>
                    <div className="font-mono text-[14px] text-slate-100">{Math.round(wienPeakNm(star.tempK))} nm</div>
                  </div>
                  <div
                    className="h-8 w-8 rounded border border-slate-600/60"
                    style={{ backgroundColor: tempToBlackbodyHex(star.tempK) }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenOverlay('hr-diagram')}
                    className="rounded border border-sky-500/35 bg-sky-500/10 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                  >
                    Plot on H-R Diagram
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenOverlay('spectrum')}
                    className="rounded border border-amber-500/35 bg-amber-500/10 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                  >
                    Planck Spectrum
                  </button>
                </div>
              </div>
            )}

            {galaxy && galCosmo && (
              <div className="space-y-2">
                <MetricRow label="Comoving Distance" value={galCosmo.comovingMly < 1000 ? `${galCosmo.comovingMly.toFixed(1)} Mly` : `${(galCosmo.comovingMly / 1000).toFixed(2)} Gly`} />
                <MetricRow label="Lookback Time" value={galCosmo.lookbackGyr < 0.01 ? `${(galCosmo.lookbackGyr * 1000).toFixed(2)} Myr` : `${galCosmo.lookbackGyr.toFixed(3)} Gyr`} />
                <MetricRow label="Age at Emission" value={`${galCosmo.ageAtEmissionGyr.toFixed(3)} Gyr`} />
                <MetricRow label="Recession Speed" value={`${Math.round(galCosmo.recessionKms).toLocaleString()} km/s`} />
                <button
                  type="button"
                  onClick={() => onOpenOverlay('light-cone')}
                  className="mt-1 flex w-full items-center justify-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                >
                  Open ΛCDM Light-Cone
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenOverlay('gravity')}
              className="flex w-full items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900/70 py-1.5 text-[11px] text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              Compare Gravity Wells & Escape Speed
            </button>
          </div>
        )}

        {tab === 'media' && (
          <div className="space-y-2.5">
            {mediaState.loading && (
              <div className="py-8 text-center text-[11.5px] text-slate-400">
                Querying NASA Image Archive…
              </div>
            )}
            {!mediaState.loading && mediaState.error && (
              <div className="rounded border border-amber-500/30 bg-amber-950/25 p-3 text-[11px] text-amber-200">
                NASA Image Archive unavailable right now ({mediaState.error}). Try again when online.
              </div>
            )}
            {!mediaState.loading && !mediaState.error && mediaState.items.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-[11.5px] text-slate-400">
                <ImageIcon className="h-5 w-5 text-slate-500" />
                No archival NASA photographs matched “{meta.mediaQuery}”.
              </div>
            )}
            {!mediaState.loading &&
              mediaState.items.slice(0, 4).map((it) => {
                const safeImg = safeHttpsUrl(it.imageUrl);
                if (!safeImg) return null;
                return (
                  <figure
                    key={it.nasaId}
                    className="overflow-hidden rounded border border-slate-800 bg-[#060912]"
                  >
                    <img
                      src={safeImg}
                      alt={it.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-36 w-full object-cover"
                    />
                    <figcaption className="p-2">
                      <div className="text-[11px] font-medium text-slate-200">{it.title}</div>
                      <div className="mt-0.5 text-[10px] font-mono text-slate-400">
                        {it.center ? `${it.center} · ` : ''}
                        {it.dateCreated ? it.dateCreated.slice(0, 10) : 'NASA Archive'}
                      </div>
                    </figcaption>
                  </figure>
                );
              })}
          </div>
        )}

        {tab === 'citations' && (
          <div className="space-y-3">
            {selection.kind === 'v2' && (() => {
              const rec = getMasterV2ById(selection.id);
              if (!rec) return null;
              return (
                <div className="rounded border border-slate-800 bg-[#070b15] px-2.5 py-2">
                  <div className="mb-1 text-[10px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                    Schema V2 Provenance &amp; Licence
                  </div>
                  <MetricRow label="Catalogue" value={rec.provenance.catalogue} />
                  <MetricRow label="Release" value={rec.provenance.release ?? 'Snapshot baseline'} />
                  <MetricRow label="Retrieved" value={rec.provenance.retrieved_at} />
                  <MetricRow label="License" value={rec.provenance.license ?? 'Verify source terms'} />
                  {rec.provenance.source_record_id && (
                    <MetricRow label="Record ID" value={rec.provenance.source_record_id} />
                  )}
                </div>
              );
            })()}
            <div>
              <div className="mb-1.5 text-[10.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                Primary Catalogs & Archives
              </div>
              <div className="space-y-1.5">
                {meta.citations.map((c) => {
                  const href = safeHttpsUrl(c.url);
                  if (!href) return null;
                  return (
                    <a
                      key={c.label}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between rounded border border-slate-800 bg-[#080d18] px-2.5 py-2 text-[11px] text-slate-200 transition-colors hover:border-sky-500/40 hover:text-sky-200"
                    >
                      <span>{c.label}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </a>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleSaveNote} className="space-y-2 border-t border-slate-800 pt-3">
              <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-[0.08em] text-[#8ea0ba]">
                <NotebookPen className="h-3.5 w-3.5" />
                Save Observation Note (Local)
              </div>
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={`Record an observation for ${meta.title}…`}
                className="w-full resize-none rounded border border-slate-700/80 bg-[#060912] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded border border-sky-500/40 bg-sky-500/15 py-1.5 text-[11.5px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
              >
                {noteSaved ? 'Saved to Logbook' : 'Add to Observation Logbook'}
              </button>
            </form>
          </div>
        )}
      </div>
    </aside>
  );
}
