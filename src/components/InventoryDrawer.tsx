import { useMemo, useState } from 'react';
import { X, Compass, ArrowUpRight, Search, Download } from 'lucide-react';
import type { StarSystemId } from '../data/starSystems';
import {
  COMPACT_OBJECTS,
  EXOTIC_ANOMALIES,
  OTHER_STAR_SYSTEMS_SHOWCASE,
  type MilkyWayLandmarkRecord,
} from '../data/universeCatalog';
import {
  COMPLETENESS_CHECKLIST_V2,
  MASTER_INVENTORY_V2,
  SOURCE_REGISTRY_V2,
  type MasterInventoryRecordV2,
  type V2DomainGroup,
} from '../data/masterInventoryV2';
import type { DiscoveryStatus } from '../types/canonicalV2';
import type {
  ConfirmedExoplanetRecord,
  CosmicScaleRegime,
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
  SpacecraftVectorRecord,
} from '../types/universe';
import type { UniverseSelection } from './UniverseViewport';

type InventoryTab =
  | 'v2-earth'
  | 'v2-sun-ism'
  | 'v2-exo-stars'
  | 'v2-transients'
  | 'v2-mw'
  | 'v2-web'
  | 'v2-sources'
  | 'alien-systems'
  | 'exotic'
  | 'black-holes'
  | 'systems'
  | 'milky-way'
  | 'exoplanets'
  | 'satellites'
  | 'probes'
  | 'galaxies';

const STATUS_BADGE: Record<DiscoveryStatus, string> = {
  confirmed: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  observed: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  inferred: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  candidate: 'border-orange-400/40 bg-orange-500/15 text-orange-200',
  hypothetical: 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200',
  synthetic: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  unknown: 'border-slate-500/40 bg-slate-700/30 text-slate-300',
};

const TAB_TO_DOMAIN: Partial<Record<InventoryTab, V2DomainGroup>> = {
  'v2-earth': 'earth-geospace',
  'v2-sun-ism': 'sun-ism-heliosphere',
  'v2-exo-stars': 'exoplanets-stars',
  'v2-transients': 'transients-gw',
  'v2-mw': 'milky-way-components',
  'v2-web': 'cosmic-web-cosmology',
};

interface InventoryDrawerProps {
  open: boolean;
  onClose: () => void;
  landmarks: MilkyWayLandmarkRecord[];
  stars: RealStarRecord[];
  satellites: SatelliteTleRecord[];
  probes: SpacecraftVectorRecord[];
  exoplanets: ConfirmedExoplanetRecord[];
  exoplanetsConfirmedTotal: number;
  galaxies: RealGalaxyRecord[];
  onFlyTo: (target: {
    regime: CosmicScaleRegime;
    scaleExponent: number;
    selection: UniverseSelection;
    systemId?: StarSystemId;
  }) => void;
  onOpenSystem: (sysId: StarSystemId) => void;
}

export function InventoryDrawer({
  open,
  onClose,
  landmarks,
  stars,
  satellites,
  probes,
  exoplanets,
  exoplanetsConfirmedTotal,
  galaxies,
  onFlyTo,
  onOpenSystem,
}: InventoryDrawerProps) {
  const [tab, setTab] = useState<InventoryTab>('systems');
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const filteredSystems = useMemo(
    () =>
      landmarks
        .filter((l) => l.kind === 'system')
        .filter((l) => !q || l.name.toLowerCase().includes(q) || l.designation.toLowerCase().includes(q)),
    [landmarks, q],
  );

  const filteredMw = useMemo(
    () =>
      landmarks
        .filter((l) => l.kind !== 'system')
        .filter((l) => !q || l.name.toLowerCase().includes(q) || l.designation.toLowerCase().includes(q)),
    [landmarks, q],
  );

  const filteredExo = useMemo(
    () =>
      exoplanets
        .filter((e) => !q || e.name.toLowerCase().includes(q) || e.host.toLowerCase().includes(q))
        .slice(0, 80),
    [exoplanets, q],
  );

  const filteredSats = useMemo(
    () =>
      satellites
        .filter((s) => !q || s.name.toLowerCase().includes(q) || String(s.noradId).includes(q))
        .slice(0, 80),
    [satellites, q],
  );

  const filteredProbes = useMemo(
    () => probes.filter((p) => !q || p.name.toLowerCase().includes(q)),
    [probes, q],
  );

  const filteredGalaxies = useMemo(
    () =>
      galaxies.filter((g) => !q || g.name.toLowerCase().includes(q) || g.morphType.toLowerCase().includes(q)),
    [galaxies, q],
  );

  const filteredAlienSystems = useMemo(
    () =>
      OTHER_STAR_SYSTEMS_SHOWCASE.filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.spectralType.toLowerCase().includes(q),
      ),
    [q],
  );

  const filteredExotic = useMemo(
    () =>
      EXOTIC_ANOMALIES.filter(
        (a) => !q || a.name.toLowerCase().includes(q) || a.status.toLowerCase().includes(q) || a.metricLabel.toLowerCase().includes(q),
      ),
    [q],
  );

  const filteredCompact = useMemo(
    () =>
      COMPACT_OBJECTS.filter(
        (c) => !q || c.name.toLowerCase().includes(q) || c.kind.toLowerCase().includes(q) || c.designation.toLowerCase().includes(q),
      ),
    [q],
  );

  const v2Counts = useMemo(() => {
    const counts: Record<V2DomainGroup, number> = {
      'earth-geospace': 0,
      'sun-ism-heliosphere': 0,
      'exoplanets-stars': 0,
      'transients-gw': 0,
      'milky-way-components': 0,
      'cosmic-web-cosmology': 0,
    };
    for (const r of MASTER_INVENTORY_V2) {
      counts[r.meta.domainGroup] += 1;
    }
    return counts;
  }, []);

  const activeV2Domain = TAB_TO_DOMAIN[tab];
  const filteredV2 = useMemo<MasterInventoryRecordV2[]>(() => {
    if (!activeV2Domain) return [];
    return MASTER_INVENTORY_V2.filter(
      (r) =>
        r.meta.domainGroup === activeV2Domain &&
        (!q ||
          r.canonical_name.toLowerCase().includes(q) ||
          r.object_type.toLowerCase().includes(q) ||
          r.taxonomy_path.join(' ').toLowerCase().includes(q) ||
          r.meta.summary.toLowerCase().includes(q)),
    );
  }, [activeV2Domain, q]);

  const filteredSources = useMemo(
    () =>
      SOURCE_REGISTRY_V2.filter(
        (s) =>
          !q ||
          s.domain.toLowerCase().includes(q) ||
          s.publisher.toLowerCase().includes(q) ||
          s.releaseVersion.toLowerCase().includes(q),
      ),
    [q],
  );

  const handleDownloadSourcesCredits = () => {
    const payload = {
      application: 'Solo 3D Universe',
      schema_version: '2.0.0',
      reference_snapshot: '2026-12-21T00:00:00Z',
      sources: SOURCE_REGISTRY_V2,
      completeness_checklist: COMPLETENESS_CHECKLIST_V2,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '3d-universe-credits-and-sources-v2.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const tabs: Array<{ id: InventoryTab; label: string; count: number }> = [
    { id: 'systems', label: 'MW Sys', count: landmarks.filter((l) => l.kind === 'system').length },
    { id: 'alien-systems', label: 'Other Sys', count: OTHER_STAR_SYSTEMS_SHOWCASE.length },
    { id: 'black-holes', label: 'Black Holes', count: COMPACT_OBJECTS.length },
    { id: 'galaxies', label: 'Galaxies', count: galaxies.length },
    { id: 'v2-earth', label: 'Earth & Geo', count: v2Counts['earth-geospace'] },
    { id: 'v2-sun-ism', label: 'Sun & ISM', count: v2Counts['sun-ism-heliosphere'] },
    { id: 'v2-exo-stars', label: 'Stars & Exo', count: v2Counts['exoplanets-stars'] },
    { id: 'v2-transients', label: 'Transients', count: v2Counts['transients-gw'] },
    { id: 'v2-mw', label: 'MW Struct', count: v2Counts['milky-way-components'] },
    { id: 'v2-web', label: 'Cosmic Web', count: v2Counts['cosmic-web-cosmology'] },
    { id: 'v2-sources', label: 'Sources', count: SOURCE_REGISTRY_V2.length },
    { id: 'exotic', label: 'Exotic', count: EXOTIC_ANOMALIES.length },
    { id: 'milky-way', label: 'Clusters', count: landmarks.filter((l) => l.kind !== 'system').length },
    { id: 'exoplanets', label: 'Exoplanets', count: exoplanetsConfirmedTotal || exoplanets.length },
    { id: 'satellites', label: 'Sats', count: satellites.length },
    { id: 'probes', label: 'Probes', count: probes.length },
  ];

  return (
    <aside
      data-testid="inventory-drawer"
      className="pointer-events-auto fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] top-auto z-40 flex h-[56dvh] w-auto flex-col rounded-xl border border-slate-600/50 bg-[rgba(9,13,22,0.985)] text-slate-200 shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-14 sm:z-30 sm:h-[calc(100dvh-164px)] sm:w-[376px] sm:rounded-lg"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-700/60 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-sky-400" />
          <div>
            <div className="text-[12.5px] font-semibold text-slate-100">Universe Inventory · Schema V2</div>
            <div className="font-mono text-[9.5px] text-slate-400">
              {stars.length} hero stars · {MASTER_INVENTORY_V2.length} V2 classes · {(exoplanetsConfirmedTotal || exoplanets.length).toLocaleString()} exoplanets
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
          aria-label="Close inventory"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter */}
      <div className="border-b border-slate-800 px-3 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter catalog, V2 taxonomy, or source..."
            className="w-full rounded border border-slate-700 bg-[#060a14] py-1.5 pl-8 pr-2.5 text-[11.5px] text-slate-100 placeholder-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-0.5 overflow-x-auto border-b border-slate-800 px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`inv-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded px-2 py-1 text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.label} <span className="font-mono text-[9px] text-slate-400">{t.count}</span>
            </button>
          );
        })}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {activeV2Domain &&
          filteredV2.map((rec) => {
            const badgeStyle = STATUS_BADGE[rec.discovery_status] ?? STATUS_BADGE.unknown;
            return (
              <button
                key={rec.entity_id}
                type="button"
                onClick={() =>
                  onFlyTo({
                    regime: rec.meta.targetRegime,
                    scaleExponent: rec.meta.scaleExponent,
                    selection: { kind: 'v2', id: rec.entity_id },
                  })
                }
                className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-sky-400/50 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[12px] font-semibold text-slate-100">{rec.canonical_name}</span>
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[8.5px] uppercase ${badgeStyle}`}>
                      {rec.discovery_status}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                    {rec.object_type} · {rec.provenance.catalogue}
                  </div>
                  <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{rec.meta.summary}</div>
                </div>
                <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-sky-300" />
              </button>
            );
          })}

        {tab === 'v2-sources' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 rounded border border-sky-500/30 bg-[#081224] p-2.5">
              <div>
                <div className="text-[11px] font-semibold text-sky-200">Authoritative Source Registry &amp; §22 Audit</div>
                <div className="text-[10px] text-slate-400">
                  {SOURCE_REGISTRY_V2.length} primary archives · Attribution &amp; licences separated
                </div>
              </div>
              <button
                type="button"
                data-testid="download-credits-btn"
                onClick={handleDownloadSourcesCredits}
                className="flex shrink-0 items-center gap-1 rounded border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[10px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
              >
                <Download className="h-3 w-3" />
                Credits JSON
              </button>
            </div>

            {filteredSources.map((src) => (
              <div key={src.id} className="rounded border border-slate-800 bg-[#0b1120] p-2.5 text-[10.5px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-slate-100">{src.domain}</span>
                  <span className="font-mono text-[9px] text-sky-300">{src.accessProtocol}</span>
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-300">
                  {src.publisher} · {src.releaseVersion}
                </div>
                <div className="mt-1 text-slate-400">{src.notes}</div>
                <div className="mt-1 flex flex-wrap justify-between gap-1 font-mono text-[9px] text-slate-500">
                  <span>License: {src.license}</span>
                  <span>Refresh: {src.refreshPolicy}</span>
                </div>
              </div>
            ))}

            <div className="rounded border border-slate-800 bg-[#070b15] p-2.5">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-300">
                §22 Object-Completeness Checklist
              </div>
              <div className="space-y-1.5">
                {COMPLETENESS_CHECKLIST_V2.map((entry) => (
                  <div key={entry.section} className="border-b border-slate-800/70 pb-1 last:border-b-0 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">✓ {entry.section}</span>
                      <span className="shrink-0 font-mono text-[9px] text-emerald-300">{entry.coverage}</span>
                    </div>
                    <div className="mt-0.5 text-[9.5px] leading-snug text-slate-400">{entry.items}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'alien-systems' &&
          filteredAlienSystems.map((sys) => (
            <button
              key={sys.id}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: 'other-star-systems',
                  scaleExponent: 16.45,
                  selection: { kind: 'alien-system', id: sys.id },
                })
              }
              className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-amber-400/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: sys.starColor }} />
                  <span className="truncate text-[12px] font-semibold text-slate-100">{sys.name}</span>
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[8.5px] text-amber-200">
                    {sys.planets.length}p
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                  {sys.spectralType} · {sys.distanceLy.toLocaleString()} ly
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{sys.note}</div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-amber-300" />
            </button>
          ))}

        {tab === 'exotic' &&
          filteredExotic.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: 'unexplained-anomalies',
                  scaleExponent: 20.5,
                  selection: { kind: 'anomaly', id: a.id },
                })
              }
              className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-fuchsia-400/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.accent }} />
                  <span className="truncate text-[12px] font-semibold text-slate-100">{a.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                  {a.status} · {a.metricLabel}
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{a.description}</div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-fuchsia-300" />
            </button>
          ))}

        {tab === 'black-holes' &&
          filteredCompact.map((co) => (
            <button
              key={co.id}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: 'compact-objects',
                  scaleExponent: 19.7,
                  selection: { kind: 'compact', id: co.id },
                })
              }
              className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-amber-400/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: co.color }} />
                  <span className="truncate text-[12px] font-semibold text-slate-100">{co.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                  {co.massLabel} · {co.distanceLy.toLocaleString()} ly
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{co.description}</div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-amber-300" />
            </button>
          ))}

        {tab === 'systems' &&
          filteredSystems.map((lm) => (
            <button
              key={lm.id}
              type="button"
              onClick={() => {
                if (lm.starSystemId) {
                  onOpenSystem(lm.starSystemId);
                } else if (lm.starId) {
                  onFlyTo({ regime: 'interstellar', scaleExponent: 17.5, selection: { kind: 'star', id: lm.starId } });
                } else {
                  onFlyTo({ regime: 'galactic', scaleExponent: 21.0, selection: { kind: 'star', id: 'sol-star' } });
                }
              }}
              className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-sky-400/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lm.color }} />
                  <span className="truncate text-[12px] font-semibold text-slate-100">{lm.name}</span>
                  {lm.starSystemId && (
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[8.5px] uppercase text-sky-300">
                      3D Orrery
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                  {lm.designation} · {lm.distanceLy === 0 ? '0 ly (Home)' : `${lm.distanceLy.toLocaleString()} ly`}
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{lm.note}</div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-sky-300" />
            </button>
          ))}

        {tab === 'milky-way' &&
          filteredMw.map((lm) => (
            <button
              key={lm.id}
              type="button"
              onClick={() => {
                if (lm.compactId) {
                  onFlyTo({ regime: 'compact-objects', scaleExponent: 19.45, selection: { kind: 'compact', id: lm.compactId } });
                } else if (lm.starId) {
                  onFlyTo({ regime: 'interstellar', scaleExponent: 17.5, selection: { kind: 'star', id: lm.starId } });
                } else {
                  onFlyTo({ regime: 'galactic', scaleExponent: 21.0, selection: { kind: 'compact', id: 'sgr-a' } });
                }
              }}
              className="group flex w-full items-start justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] p-2.5 text-left hover:border-amber-400/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lm.color }} />
                  <span className="truncate text-[12px] font-semibold text-slate-100">{lm.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-slate-400">
                  {lm.designation} · {lm.distanceLy.toLocaleString()} ly
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-slate-400 line-clamp-2">{lm.note}</div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-amber-300" />
            </button>
          ))}

        {tab === 'exoplanets' &&
          filteredExo.map((e) => (
            <button
              key={e.name}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: 'interstellar',
                  scaleExponent: 17.5,
                  selection: { kind: 'exoplanet', id: e.name },
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] px-2.5 py-2 text-left hover:border-emerald-400/40 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-medium text-slate-100">{e.name}</div>
                <div className="font-mono text-[9.5px] text-slate-400">
                  {e.host} · {e.distanceLy.toFixed(0)} ly
                  {e.periodDays ? ` · ${e.periodDays.toFixed(1)}d` : ''}
                </div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </button>
          ))}

        {tab === 'satellites' &&
          filteredSats.map((s) => (
            <button
              key={s.noradId}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: 'earth-orbit',
                  scaleExponent: 7.35,
                  selection: { kind: 'sat', id: `sat:${s.noradId}`, satNoradId: s.noradId },
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] px-2.5 py-2 text-left hover:border-sky-400/40 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-medium text-slate-100">{s.name}</div>
                <div className="font-mono text-[9.5px] text-slate-400">
                  NORAD {s.noradId} · {s.group}
                </div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </button>
          ))}

        {tab === 'probes' &&
          filteredProbes.map((pr) => (
            <button
              key={pr.id}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: pr.distanceAu > 30 ? 'kuiper-heliopause' : 'solar-system',
                  scaleExponent: pr.distanceAu > 30 ? 13.6 : 11.9,
                  selection: { kind: 'probe', id: pr.id },
                  systemId: 'sol',
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] px-2.5 py-2 text-left hover:border-sky-400/40 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-medium text-slate-100">{pr.name}</div>
                <div className="font-mono text-[9.5px] text-slate-400">
                  {pr.distanceAu.toFixed(2)} AU · {pr.speedKms.toFixed(2)} km/s
                </div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </button>
          ))}

        {tab === 'galaxies' &&
          filteredGalaxies.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() =>
                onFlyTo({
                  regime: g.distanceMly > 150 ? 'galaxy-clusters' : 'local-group-galaxies',
                  scaleExponent: g.distanceMly > 150 ? 23.85 : 22.65,
                  selection: { kind: 'galaxy', id: g.id },
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded border border-slate-800 bg-[#0b1120] px-2.5 py-2 text-left hover:border-amber-400/40 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-medium text-slate-100">{g.name}</div>
                <div className="font-mono text-[9.5px] text-slate-400">
                  {g.morphType} · {g.distanceMly.toFixed(1)} Mly
                </div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </button>
          ))}
      </div>
    </aside>
  );
}

