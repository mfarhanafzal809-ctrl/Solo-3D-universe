import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, Globe2, Orbit, Sparkles, Radio, Telescope } from 'lucide-react';
import { STAR_SYSTEMS, type StarSystemId } from '../data/starSystems';
import {
  EXOTIC_ANOMALIES,
  LAGRANGE_POINTS,
  OTHER_STAR_SYSTEMS_SHOWCASE,
} from '../data/universeCatalog';
import { MASTER_INVENTORY_V2 } from '../data/masterInventoryV2';
import type {
  CompactObjectRecord,
  ConfirmedExoplanetRecord,
  CosmicScaleRegime,
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
  SpacecraftVectorRecord,
} from '../types/universe';
import type { UniverseSelection } from './UniverseViewport';

interface UniversalSearchModalProps {
  open: boolean;
  onClose: () => void;
  satellites: SatelliteTleRecord[];
  probes: SpacecraftVectorRecord[];
  stars: RealStarRecord[];
  compactObjects: CompactObjectRecord[];
  exoplanets: ConfirmedExoplanetRecord[];
  galaxies: RealGalaxyRecord[];
  onFlyTo: (target: {
    regime: CosmicScaleRegime;
    scaleExponent: number;
    selection: UniverseSelection;
    systemId?: StarSystemId;
  }) => void;
}

interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
  kindLabel: string;
  regime: CosmicScaleRegime;
  scaleExponent: number;
  selection: UniverseSelection;
  systemId?: StarSystemId;
}

interface LiveLookupState {
  loading: boolean;
  simbad: Array<{ mainId: string; otype: string; ra: number; dec: number }>;
  sbdb: { fullname?: string; spkid?: string; orbitClass?: string } | null;
  exoplanets: Array<{ name: string; host: string; distPc?: number }>;
}

export function UniversalSearchModal({
  open,
  onClose,
  satellites,
  probes,
  stars,
  compactObjects,
  exoplanets,
  galaxies,
  onFlyTo,
}: UniversalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [live, setLive] = useState<LiveLookupState>({
    loading: false,
    simbad: [],
    sbdb: null,
    exoplanets: [],
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const localIndex = useMemo<SearchHit[]>(() => {
    const out: SearchHit[] = [];

    for (const s of satellites) {
      out.push({
        id: `sat:${s.noradId}`,
        title: s.name,
        subtitle: `NORAD ${s.noradId} · ${s.objectType || s.group}`,
        kindLabel: 'Satellite',
        regime: 'earth-orbit',
        scaleExponent: 7.45,
        selection: { kind: 'sat', id: `sat:${s.noradId}`, satNoradId: s.noradId },
      });
    }

    for (const pr of probes) {
      out.push({
        id: `probe:${pr.id}`,
        title: pr.name,
        subtitle: `${pr.distanceAu.toFixed(1)} AU · ${pr.speedKms.toFixed(1)} km/s`,
        kindLabel: 'Probe',
        regime: 'solar-system',
        scaleExponent: pr.distanceAu > 10 ? 13.5 : 12.1,
        selection: { kind: 'probe', id: pr.id },
        systemId: 'sol',
      });
    }

    (Object.keys(STAR_SYSTEMS) as StarSystemId[]).forEach((sysId) => {
      const sys = STAR_SYSTEMS[sysId];
      for (const b of sys.bodies) {
        out.push({
          id: `sol:${sysId}:${b.id}`,
          title: b.name,
          subtitle: `${sys.name} · ${b.classification}`,
          kindLabel: b.kind === 'star' ? 'Star' : b.kind === 'comet' ? 'Comet' : b.kind === 'dwarf' ? 'Dwarf' : 'Planet',
          regime: 'solar-system',
          scaleExponent: sysId === 'sol' ? 12.4 : 11.4,
          selection: { kind: 'sol', id: b.id },
          systemId: sysId,
        });
      }
    });

    for (const st of stars) {
      out.push({
        id: `star:${st.id}`,
        title: st.name,
        subtitle: `${st.spectralType} · ${st.distanceLy.toLocaleString()} ly · ${st.constellation}`,
        kindLabel: st.spectralType === 'SMBH' ? 'Black Hole' : 'Star',
        regime: st.id === 'sgr-a-star' ? 'galactic' : 'interstellar',
        scaleExponent: st.id === 'sgr-a-star' ? 20.9 : 17.5,
        selection: { kind: 'star', id: st.id },
      });
    }

    for (const g of galaxies) {
      out.push({
        id: `gal:${g.id}`,
        title: g.name,
        subtitle: `${g.designation} · ${g.morphType} · ${g.distanceMly < 1000 ? `${g.distanceMly.toFixed(1)} Mly` : `${(g.distanceMly / 1000).toFixed(1)} Gly`}`,
        kindLabel: g.morphType.includes('Cluster') ? 'Cluster' : 'Galaxy',
        regime: g.distanceMly > 150 ? 'galaxy-clusters' : 'local-group-galaxies',
        scaleExponent: g.distanceMly > 150 ? 23.85 : 22.65,
        selection: { kind: 'galaxy', id: g.id },
      });
    }

    for (const sys of OTHER_STAR_SYSTEMS_SHOWCASE) {
      out.push({
        id: `asys:${sys.id}`,
        title: sys.name,
        subtitle: `${sys.spectralType} · ${sys.distanceLy} ly · ${sys.planets.length} planets`,
        kindLabel: 'System',
        regime: 'other-star-systems',
        scaleExponent: 16.45,
        selection: { kind: 'alien-system', id: sys.id },
      });
    }

    for (const a of EXOTIC_ANOMALIES) {
      out.push({
        id: `anom:${a.id}`,
        title: a.name,
        subtitle: `${a.status} · ${a.metricLabel}`,
        kindLabel: a.status,
        regime: 'unexplained-anomalies',
        scaleExponent: 20.5,
        selection: { kind: 'anomaly', id: a.id },
      });
    }

    for (const obj of compactObjects) {
      out.push({
        id: `compact:${obj.id}`,
        title: obj.name,
        subtitle: `${obj.designation} · ${obj.massLabel} · ${obj.distanceLy.toLocaleString()} ly`,
        kindLabel: obj.kind === 'black-hole' ? 'Black Hole' : obj.kind === 'pulsar' ? 'Pulsar' : 'Nebula',
        regime: 'compact-objects',
        scaleExponent: 19.7,
        selection: { kind: 'compact', id: obj.id },
      });
    }

    for (const lp of LAGRANGE_POINTS) {
      out.push({
        id: `lagrange:${lp.id}`,
        title: lp.label,
        subtitle: `Sun-Earth ${lp.id} · ${lp.note}`,
        kindLabel: 'Lagrange',
        regime: 'cislunar',
        scaleExponent: 8.45,
        selection: { kind: 'lagrange', id: lp.id },
      });
    }

    out.push({
      id: 'cmb:horizon',
      title: 'Cosmic Microwave Background (CMB)',
      subtitle: 'z = 1100 · Surface of Last Scattering · 46.5 Gly',
      kindLabel: 'Horizon',
      regime: 'observable-horizon',
      scaleExponent: 26.1,
      selection: { kind: 'cmb', id: 'cmb-horizon' },
    });

    for (const rec of MASTER_INVENTORY_V2) {
      out.push({
        id: `v2:${rec.entity_id}`,
        title: rec.canonical_name,
        subtitle: `${rec.object_type} · ${rec.provenance.catalogue} · ${rec.meta.summary.slice(0, 72)}`,
        kindLabel: rec.discovery_status.toUpperCase(),
        regime: rec.meta.targetRegime,
        scaleExponent: rec.meta.scaleExponent,
        selection: { kind: 'v2', id: rec.entity_id },
      });
    }

    return out;
  }, [satellites, probes, stars, compactObjects, galaxies]);

  const filteredLocal = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return localIndex.slice(0, 14);
    const localHits = localIndex
      .filter((it) => `${it.title} ${it.subtitle} ${it.kindLabel}`.toLowerCase().includes(q))
      .slice(0, 14);
    const exoHits: SearchHit[] = exoplanets
      .filter((ex) => `${ex.name} ${ex.host} ${ex.method || ''}`.toLowerCase().includes(q))
      .slice(0, 8)
      .map((ex) => ({
        id: `exo:${ex.name}`,
        title: ex.name,
        subtitle: `Host: ${ex.host} · ${ex.distanceLy.toFixed(1)} ly${ex.method ? ` · ${ex.method}` : ''}`,
        kindLabel: 'Exoplanet',
        regime: 'interstellar',
        scaleExponent: 17.5,
        selection: { kind: 'exoplanet', id: ex.name },
      }));
    return [...localHits, ...exoHits].slice(0, 18);
  }, [localIndex, exoplanets, query]);

  // Debounced live internet queries to SIMBAD, JPL SBDB, and NASA Exoplanet Archive
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 3) {
      setLive({ loading: false, simbad: [], sbdb: null, exoplanets: [] });
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setLive((prev) => ({ ...prev, loading: true }));
      const [simRes, sbdbRes, exoRes] = await Promise.allSettled([
        fetch(`/api/astro/simbad?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/astro/sbdb?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/astro/exoplanets?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (ctrl.signal.aborted) return;

      const simItems =
        simRes.status === 'fulfilled' && Array.isArray(simRes.value?.results)
          ? simRes.value.results.slice(0, 4).map((r: Record<string, unknown>) => ({
              mainId: String(r.main_id || r.mainId || r.name || ''),
              otype: String(r.otype || 'Object'),
              ra: Number(r.ra || 0),
              dec: Number(r.dec || 0),
            }))
          : [];

      const sbdbSource =
        sbdbRes.status === 'fulfilled' ? sbdbRes.value?.data?.object : null;
      const sbdbObj =
        sbdbSource && sbdbSource.fullname
          ? {
              fullname: String(sbdbSource.fullname),
              spkid: String(sbdbSource.spkid || ''),
              orbitClass: String(sbdbSource.orbit_class?.name || ''),
            }
          : null;

      const exoItems =
        exoRes.status === 'fulfilled' && Array.isArray(exoRes.value?.results)
          ? exoRes.value.results.slice(0, 3).map((p: Record<string, unknown>) => ({
              name: String(p.pl_name || ''),
              host: String(p.hostname || ''),
              distPc: Number.isFinite(Number(p.sy_dist)) ? Number(p.sy_dist) : undefined,
            }))
          : [];

      setLive({ loading: false, simbad: simItems, sbdb: sbdbObj, exoplanets: exoItems });
    }, 380);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, query]);

  if (!open) return null;

  const iconForKind = (kind: string) => {
    if (kind === 'Satellite') return Radio;
    if (kind === 'Probe') return Telescope;
    if (kind === 'Galaxy' || kind === 'Cluster') return Sparkles;
    if (kind === 'Planet' || kind === 'Dwarf' || kind === 'Comet') return Orbit;
    return Globe2;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-10 px-2.5 sm:pt-20 sm:px-4"
      onClick={onClose}
      data-testid="universal-search-modal"
    >
      <div
        className="w-full max-w-[620px] overflow-hidden rounded-xl border border-slate-600/50 bg-[rgba(10,14,24,0.97)] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-sky-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search satellites (ISS), planets, stars (Vega), galaxies (M87), or live catalogs…"
            className="w-full bg-transparent text-[13.5px] text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div className="orrery-scroll max-h-[60vh] overflow-y-auto p-2">
          <div className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            {query.trim() ? 'Catalog Matches' : 'Quick Jump Across All Cosmic Scales'}
          </div>
          {filteredLocal.length === 0 ? (
            <div className="px-3 py-4 text-[12px] text-slate-400">
              No local catalog match for “{query}”.
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredLocal.map((hit) => {
                const Icon = iconForKind(hit.kindLabel);
                return (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      onFlyTo({
                        regime: hit.regime,
                        scaleExponent: hit.scaleExponent,
                        selection: hit.selection,
                        systemId: hit.systemId,
                      });
                      onClose();
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-sky-500/12 cursor-pointer"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-sky-400/80" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-slate-100">{hit.title}</div>
                      <div className="truncate text-[11px] font-mono text-slate-400">{hit.subtitle}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.06em] text-slate-500">
                      {hit.kindLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Archive Results */}
          {query.trim().length >= 3 && (
            <div className="mt-2 border-t border-slate-800/90 pt-2">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-amber-400/80">
                {live.loading ? 'Querying Live Astronomy Archives…' : 'Live Internet Archives (SIMBAD · SBDB · Exoplanets)'}
              </div>

              {live.sbdb && (
                <button
                  type="button"
                  onClick={() => {
                    onFlyTo({
                      regime: 'solar-system',
                      scaleExponent: 12.6,
                      selection: { kind: 'sol', id: 'ceres' },
                      systemId: 'sol',
                    });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-amber-500/10 cursor-pointer"
                >
                  <div>
                    <div className="text-[12px] font-medium text-amber-100">{live.sbdb.fullname}</div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      JPL SBDB · {live.sbdb.orbitClass || 'Small Body'} {live.sbdb.spkid ? `· SPKID ${live.sbdb.spkid}` : ''}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-amber-300">SBDB</span>
                </button>
              )}

              {live.exoplanets.map((ex) => (
                <button
                  key={ex.name}
                  type="button"
                  onClick={() => {
                    onFlyTo({
                      regime: 'interstellar',
                      scaleExponent: 17.5,
                      selection: { kind: 'star', id: 'trappist-1-star' },
                    });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-emerald-500/10 cursor-pointer"
                >
                  <div>
                    <div className="text-[12px] font-medium text-emerald-100">{ex.name}</div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      Host: {ex.host} {ex.distPc ? `· ${(ex.distPc * 3.26156).toFixed(1)} ly` : ''}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-emerald-300">Exoplanet</span>
                </button>
              ))}

              {live.simbad.map((sm) => (
                <button
                  key={sm.mainId}
                  type="button"
                  onClick={() => {
                    onFlyTo({
                      regime: 'local-group-galaxies',
                      scaleExponent: 22.65,
                      selection: { kind: 'galaxy', id: 'andromeda' },
                    });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-indigo-500/10 cursor-pointer"
                >
                  <div>
                    <div className="text-[12px] font-medium text-indigo-100">{sm.mainId}</div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      SIMBAD · {sm.otype} · RA {sm.ra.toFixed(2)}° Dec {sm.dec.toFixed(2)}°
                    </div>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-indigo-300">SIMBAD</span>
                </button>
              ))}

              {!live.loading && !live.sbdb && live.exoplanets.length === 0 && live.simbad.length === 0 && (
                <div className="px-3 py-2 text-[11px] text-slate-500">
                  No additional matches returned from remote archives.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-slate-800/80 px-4 py-2 text-[10.5px] font-mono text-slate-500">
          <span>Enter or click to fly across cosmic scales</span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
}
