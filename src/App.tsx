/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Lock, Maximize2, Pause, Play, Unlock, X } from 'lucide-react';
import { STAR_SYSTEMS, type OrbitScaleMode, type StarSystemId } from './data/starSystems';
import {
  BUILT_IN_TOURS,
  COMPACT_OBJECTS,
  DEFAULT_SPACE_WEATHER,
  EXOTIC_ANOMALIES,
  FALLBACK_PROBES,
  FALLBACK_SATELLITES,
  LAGRANGE_POINTS,
  MILKY_WAY_INVENTORY,
  OTHER_STAR_SYSTEMS_SHOWCASE,
  REAL_GALAXIES,
  REAL_STARS,
} from './data/universeCatalog';
import { getMasterV2ById } from './data/masterInventoryV2';
import {
  COSMIC_REGIMES,
  scaleExponentToRegime,
  type PropagatedSatellite,
} from './simulation/astrophysics';
import { dateToJulianDate, type TelemetrySnapshot } from './simulation/orbitalMechanics';
import type {
  CatalogStatsSummary,
  ConfirmedExoplanetRecord,
  CosmicObjectKind,
  CosmicScaleRegime,
  GaiaStarRecord,
  GuidedTour,
  GuidedTourStop,
  ObservationLogEntry,
  SatelliteTleRecord,
  SpaceWeatherState,
  SpacecraftVectorRecord,
} from './types/universe';
import {
  UniverseViewport,
  type CameraPreset,
  type FlightMode,
  type HoverObjectInfo,
  type OrreryLayerVisibility,
  type UniverseSelection,
} from './components/UniverseViewport';
import { UniverseTopBar } from './components/UniverseTopBar';
import { UniverseControlDock, type DockCollapseLevel } from './components/UniverseControlDock';
import type { OverlayMode } from './components/AstrophysicsOverlays';
import { ScientificHudOverlay } from './components/ScientificHudOverlay';

const EncyclopediaDrawer = lazy(() =>
  import('./components/EncyclopediaDrawer').then((m) => ({ default: m.EncyclopediaDrawer })),
);
const AstrophysicsOverlays = lazy(() =>
  import('./components/AstrophysicsOverlays').then((m) => ({ default: m.AstrophysicsOverlays })),
);
const UniversalSearchModal = lazy(() =>
  import('./components/UniversalSearchModal').then((m) => ({ default: m.UniversalSearchModal })),
);
const LogbookToursModal = lazy(() =>
  import('./components/LogbookToursModal').then((m) => ({ default: m.LogbookToursModal })),
);
const DevToolbar = lazy(() =>
  import('./components/DevToolbar').then((m) => ({ default: m.DevToolbar })),
);
const InventoryDrawer = lazy(() =>
  import('./components/InventoryDrawer').then((m) => ({ default: m.InventoryDrawer })),
);
import { clearHighResTextureCache, isConstrainedDevice, type TextureQualityTier } from './scene/proceduralAssets';
import type { RendererPerfStats } from './scene/lodEngine';

const LS_BOOKMARKS = 'helios_universe_bookmarks';
const LS_LOGS = 'helios_universe_logs';
const LS_TOURS = 'helios_universe_tours';

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isSharedScenePair(a: CosmicScaleRegime, b: CosmicScaleRegime): boolean {
  return (
    (a === 'inner-sol' && b === 'solar-system') ||
    (a === 'solar-system' && b === 'inner-sol') ||
    (a === 'local-group-galaxies' && b === 'galaxy-clusters') ||
    (a === 'galaxy-clusters' && b === 'local-group-galaxies')
  );
}

export default function App() {
  useEffect(() => {
    (window as unknown as { __SOLO_APP_MOUNTED__?: boolean }).__SOLO_APP_MOUNTED__ = true;
    const splash = document.getElementById('app-splash');
    if (splash) {
      splash.style.pointerEvents = 'none';
      const raf = window.requestAnimationFrame(() => {
        splash.style.opacity = '0';
        window.setTimeout(() => splash.remove(), 190);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, []);

  // Core 3D navigation & simulation state
  const [scaleExponent, setScaleExponent] = useState<number>(11.9);
  const [flightMode, setFlightMode] = useState<FlightMode>('orbit');
  const [scaleLock, setScaleLock] = useState<boolean>(false);
  const [freeFlightSpeed, setFreeFlightSpeed] = useState<number>(1.0);
  const [flightSpeedLabel, setFlightSpeedLabel] = useState<string>('12 km/s');
  const [systemId, setSystemId] = useState<StarSystemId>('sol');
  const [selection, setSelection] = useState<UniverseSelection | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverObjectInfo | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [daysPerSecond, setDaysPerSecond] = useState<number>(2.0);
  const [scaleMode, setScaleMode] = useState<OrbitScaleMode>('orrery');
  const [planetSizeScale, setPlanetSizeScale] = useState<number>(1.0);
  const [exposure, setExposure] = useState<number>(1.12);
  const [ambientFill, setAmbientFill] = useState<number>(0.18);
  const [fov, setFov] = useState<number>(46);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(false);
  const [dockCollapseLevel, setDockCollapseLevel] = useState<DockCollapseLevel>('compact');
  const [layerBarCollapsed, setLayerBarCollapsed] = useState<boolean>(false);
  const [comparePair, setComparePair] = useState<[string, string] | null>(null);

  const [layers, setLayers] = useState<OrreryLayerVisibility>({
    orbits: true,
    frame: false,
    labels: true,
    habitableZone: true,
    moons: true,
    asteroidBelt: true,
    eclipticGrid: false,
    nightLights: true,
    axisRods: true,
    cometTail: true,
    probes: true,
    magnetosphere: true,
    solarWind: true,
    gaia: true,
    exoplanets: true,
    cosmicWeb: true,
    eqGrid: false,
  });

  // Rendering, adaptive LOD & Developer Toolbar state
  const [textureQuality, setTextureQuality] = useState<TextureQualityTier>(() =>
    isConstrainedDevice() ? '1k' : '2k',
  );
  const [zoomToCursor, setZoomToCursor] = useState<boolean>(true);
  const [frustumLodEnabled, setFrustumLodEnabled] = useState<boolean>(true);
  const [wireframeMode, setWireframeMode] = useState<boolean>(false);
  const [hudOpacity, setHudOpacity] = useState<number>(0.95);
  const [devToolbarOpen, setDevToolbarOpen] = useState<boolean>(false);
  const [inventoryOpen, setInventoryOpen] = useState<boolean>(false);
  const [perfStats, setPerfStats] = useState<RendererPerfStats | null>(null);
  const [stepOnceSignal, setStepOnceSignal] = useState<number>(0);

  // Live signals to viewport
  const [resetSignal, setResetSignal] = useState(0);
  const [zoomCloseSignal, setZoomCloseSignal] = useState(0);
  const [jumpJdSignal, setJumpJdSignal] = useState<{ jd: number; seq: number } | null>(null);
  const [cameraPresetSignal, setCameraPresetSignal] = useState<{ preset: CameraPreset; seq: number } | null>(null);
  const seqRef = useRef(1);

  // Live telemetry emitted at ~6.6 Hz from UniverseViewport
  const [epochJd, setEpochJd] = useState<number>(() => dateToJulianDate(Date.now()));
  const [solSnapshot, setSolSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [activeSatState, setActiveSatState] = useState<PropagatedSatellite | null>(null);

  // Live catalogs (hydrated from Express HTTPS-allowlisted proxy with graceful fallback)
  const [satGroup, setSatGroup] = useState<string>('active');
  const [satellites, setSatellites] = useState<SatelliteTleRecord[]>(FALLBACK_SATELLITES);
  const [probes, setProbes] = useState<SpacecraftVectorRecord[]>(FALLBACK_PROBES);
  const [spaceWeather, setSpaceWeather] = useState<SpaceWeatherState>(DEFAULT_SPACE_WEATHER);
  const [gaiaStars, setGaiaStars] = useState<GaiaStarRecord[]>([]);
  const [gaiaTotalCataloged, setGaiaTotalCataloged] = useState<string>('1,811,709,771');
  const [exoplanets, setExoplanets] = useState<ConfirmedExoplanetRecord[]>([]);
  const [exoplanetsConfirmedTotal, setExoplanetsConfirmedTotal] = useState<number>(0);
  const [liveFeedStatus, setLiveFeedStatus] = useState<'loading' | 'live' | 'fallback'>('loading');

  // Overlays & Modals
  const [overlayMode, setOverlayMode] = useState<OverlayMode>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [logbookOpen, setLogbookOpen] = useState(false);

  // Local persistence (zero cloud required)
  const [bookmarks, setBookmarks] = useState<string[]>(() =>
    readJsonStorage<string[]>(LS_BOOKMARKS, ['sat:25544', 'sol:saturn', 'probe:voyager-1', 'compact:sgr-a', 'gal:andromeda']),
  );
  const [logs, setLogs] = useState<ObservationLogEntry[]>(() =>
    readJsonStorage<ObservationLogEntry[]>(LS_LOGS, []),
  );
  const [customTours, setCustomTours] = useState<GuidedTour[]>(() =>
    readJsonStorage<GuidedTour[]>(LS_TOURS, []),
  );

  // Active Guided Tour player
  const [activeTour, setActiveTour] = useState<GuidedTour | null>(null);
  const [tourStopIdx, setTourStopIdx] = useState(0);
  const [tourPlaying, setTourPlaying] = useState(true);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS_BOOKMARKS, JSON.stringify(bookmarks));
    } catch { /* ignore storage quota */ }
  }, [bookmarks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS_LOGS, JSON.stringify(logs));
    } catch { /* ignore storage quota */ }
  }, [logs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS_TOURS, JSON.stringify(customTours));
    } catch { /* ignore storage quota */ }
  }, [customTours]);

  // Defer heavy background catalog fetches on initial mount so the 3D scene paints unobstructed
  const satInitialMountRef = useRef(true);
  const canQueryLiveApi =
    typeof window !== 'undefined' &&
    navigator.onLine !== false &&
    !window.location.hostname.endsWith('.github.io');

  // Fetch live satellites from proxy whenever constellation shell changes (up to 420 for swarm groups)
  useEffect(() => {
    if (!canQueryLiveApi) {
      setLiveFeedStatus('fallback');
      return;
    }
    const ctrl = new AbortController();
    const limit = satGroup === 'stations' ? 80 : satGroup === 'starlink' ? 600 : satGroup === 'active' ? 1200 : 320;
    const runFetch = () => {
      fetch(`/api/astro/satellites?group=${encodeURIComponent(satGroup)}&limit=${limit}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => {
          const list = Array.isArray(data?.records) ? (data.records as SatelliteTleRecord[]) : [];
          if (list.length > 0) {
            if (satGroup === 'active') {
              // Ensure iconic stations & hero science observatories appear first for detailed 3D meshes
              const seen = new Set<number>();
              const merged: SatelliteTleRecord[] = [];
              const liveById = new Map(list.map((r) => [r.noradId, r]));
              for (const fb of FALLBACK_SATELLITES.slice(0, 14)) {
                const rec = liveById.get(fb.noradId) ?? fb;
                if (!seen.has(rec.noradId)) {
                  seen.add(rec.noradId);
                  merged.push(rec);
                }
              }
              for (const r of list) {
                if (!seen.has(r.noradId)) {
                  seen.add(r.noradId);
                  merged.push(r);
                }
              }
              setSatellites(merged.slice(0, 1200));
            } else {
              setSatellites(list);
            }
            if (data.source === 'celestrak-live') setLiveFeedStatus('live');
            else setLiveFeedStatus((prev) => (prev === 'live' ? 'live' : 'fallback'));
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) {
            setLiveFeedStatus((prev) => (prev === 'live' ? 'live' : 'fallback'));
          }
        });
    };
    let timer: number | undefined;
    if (satInitialMountRef.current) {
      satInitialMountRef.current = false;
      timer = window.setTimeout(runFetch, 800);
    } else {
      runFetch();
    }
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [satGroup, canQueryLiveApi]);

  // Hydrate JPL Horizons batch vectors, NOAA live Space Weather, ESA Gaia DR3, and ~6,000+ NASA Exoplanets
  useEffect(() => {
    if (!canQueryLiveApi) return;
    const ctrl = new AbortController();

    fetch('/api/astro/horizons-batch', { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.vectors || ctrl.signal.aborted) return;
        let anyLive = false;
        const merged = FALLBACK_PROBES.map((base) => {
          const liveVec = data.vectors[base.horizonsCommand];
          if (liveVec && Number.isFinite(liveVec.distanceAu)) {
            anyLive = true;
            return { ...base, ...liveVec, id: base.id, name: base.name };
          }
          return base;
        });
        setProbes(merged);
        if (anyLive) setLiveFeedStatus('live');
      })
      .catch(() => { /* silent fallback */ });

    fetch('/api/astro/space-weather', { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || ctrl.signal.aborted) return;
        if (Number.isFinite(data.solarWindKms)) {
          setSpaceWeather(data as SpaceWeatherState);
          if (data.source === 'noaa-live') setLiveFeedStatus('live');
        }
      })
      .catch(() => { /* silent fallback */ });

    const deferredTimer = window.setTimeout(() => {
      fetch('/api/astro/gaia?limit=1800', { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || ctrl.signal.aborted) return;
          if (Array.isArray(data.stars) && data.stars.length > 0) {
            setGaiaStars(data.stars as GaiaStarRecord[]);
            if (typeof data.totalCataloged === 'string') setGaiaTotalCataloged(data.totalCataloged);
            setLiveFeedStatus('live');
          }
        })
        .catch(() => { /* silent fallback */ });

      fetch('/api/astro/exoplanets-bulk', { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || ctrl.signal.aborted) return;
          if (Array.isArray(data.planets) && data.planets.length > 0) {
            setExoplanets(data.planets as ConfirmedExoplanetRecord[]);
            setExoplanetsConfirmedTotal(Number(data.totalConfirmed) || data.planets.length);
            setLiveFeedStatus('live');
          }
        })
        .catch(() => { /* silent fallback */ });
    }, 800);

    return () => {
      window.clearTimeout(deferredTimer);
      ctrl.abort();
    };
  }, []);

  const activeRegime = scaleExponentToRegime(scaleExponent);
  const currentSystem = STAR_SYSTEMS[systemId];

  useEffect(() => {
    setHoverInfo(null);
  }, [activeRegime, flightMode, searchOpen, logbookOpen, inventoryOpen]);

  const catalogStats = useMemo<CatalogStatsSummary>(
    () => ({
      gaiaTotalCataloged,
      milkyWayStarsEstimate: '~100–400B stars',
      observableGalaxiesEstimate: '~2T galaxies',
      exoplanetsConfirmedLive: exoplanetsConfirmedTotal || exoplanets.length,
      satellitesRendered: satellites.length,
      gaiaStarsRendered: gaiaStars.length,
      compactObjectsCatalog: COMPACT_OBJECTS.length,
      galaxiesCatalog: REAL_GALAXIES.length,
      source: liveFeedStatus === 'live' ? 'live' : 'fallback',
    }),
    [gaiaTotalCataloged, exoplanetsConfirmedTotal, exoplanets.length, satellites.length, gaiaStars.length, liveFeedStatus],
  );

  // Derived active object lookups for EncyclopediaDrawer & overlays
  const selectedSolBody = useMemo(
    () => (selection?.kind === 'sol' ? currentSystem.bodies.find((b) => b.id === selection.id) ?? null : null),
    [selection, currentSystem],
  );
  const selectedSat = useMemo(
    () =>
      selection?.kind === 'sat'
        ? satellites.find((s) => s.noradId === selection.satNoradId) ?? null
        : null,
    [selection, satellites],
  );
  const selectedProbe = useMemo(
    () => (selection?.kind === 'probe' ? probes.find((p) => p.id === selection.id) ?? null : null),
    [selection, probes],
  );
  const selectedStar = useMemo(
    () => (selection?.kind === 'star' ? REAL_STARS.find((s) => s.id === selection.id) ?? null : null),
    [selection],
  );
  const selectedCompact = useMemo(
    () => (selection?.kind === 'compact' ? COMPACT_OBJECTS.find((c) => c.id === selection.id) ?? null : null),
    [selection],
  );
  const selectedExoplanet = useMemo(
    () => (selection?.kind === 'exoplanet' ? exoplanets.find((e) => e.name === selection.id) ?? null : null),
    [selection, exoplanets],
  );
  const selectedGalaxy = useMemo(
    () => (selection?.kind === 'galaxy' ? REAL_GALAXIES.find((g) => g.id === selection.id) ?? null : null),
    [selection],
  );

  const selectedObjectId = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'sol') return `sol:${selection.id}`;
    if (selection.kind === 'sat') return selection.id;
    if (selection.kind === 'probe') return `probe:${selection.id}`;
    if (selection.kind === 'star') return `star:${selection.id}`;
    if (selection.kind === 'compact') return `compact:${selection.id}`;
    if (selection.kind === 'exoplanet') return `exo:${selection.id}`;
    if (selection.kind === 'lagrange') return `lagrange:${selection.id}`;
    if (selection.kind === 'galaxy') return `gal:${selection.id}`;
    if (selection.kind === 'anomaly') return `anomaly:${selection.id}`;
    if (selection.kind === 'alien-system') return `asys:${selection.id}`;
    if (selection.kind === 'nebula') return `neb:${selection.id}`;
    if (selection.kind === 'surface-craft') return `craft:${selection.id}`;
    if (selection.kind === 'v2') return selection.id;
    return 'cmb:horizon';
  }, [selection]);

  const focusedObjectLabel = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'sol') return selectedSolBody?.name ?? selection.id;
    if (selection.kind === 'sat') return selectedSat?.name ?? `NORAD ${selection.satNoradId ?? ''}`;
    if (selection.kind === 'probe') return selectedProbe?.name ?? selection.id;
    if (selection.kind === 'star') return selectedStar?.name ?? selection.id;
    if (selection.kind === 'compact') return selectedCompact?.name ?? selection.id;
    if (selection.kind === 'exoplanet') return selectedExoplanet?.name ?? selection.id;
    if (selection.kind === 'galaxy') return selectedGalaxy?.name ?? selection.id;
    if (selection.kind === 'lagrange') return LAGRANGE_POINTS.find((l) => l.id === selection.id)?.label ?? selection.id;
    if (selection.kind === 'anomaly') return EXOTIC_ANOMALIES.find((a) => a.id === selection.id)?.name ?? selection.id;
    if (selection.kind === 'alien-system') return OTHER_STAR_SYSTEMS_SHOWCASE.find((s) => s.id === selection.id)?.name ?? selection.id;
    if (selection.kind === 'nebula') {
      return selection.id.replace(/^(neb|clu)-/, '').replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    }
    if (selection.kind === 'surface-craft') {
      if (selection.id === 'hw-jwst') return 'JWST';
      if (selection.id === 'hw-voyager') return 'Voyager 1';
      if (selection.id === 'hw-hubble') return 'Hubble';
      if (selection.id === 'hw-css') return 'Tiangong (CSS)';
      return 'ISS (Zarya)';
    }
    if (selection.kind === 'v2') {
      return getMasterV2ById(selection.id)?.canonical_name ?? selection.id;
    }
    return 'CMB Horizon';
  }, [selection, selectedSolBody, selectedSat, selectedProbe, selectedStar, selectedCompact, selectedExoplanet, selectedGalaxy]);

  const handleFlyTo = useCallback(
    (target: {
      regime: CosmicScaleRegime;
      scaleExponent: number;
      selection: UniverseSelection;
      systemId?: StarSystemId;
    }) => {
      if (target.systemId) setSystemId(target.systemId);
      setFlightMode('orbit');
      setScaleExponent(target.scaleExponent);
      setSelection(target.selection);
    },
    [],
  );

  const handleFlyToStop = useCallback((stop: GuidedTourStop) => {
    setFlightMode('orbit');
    setScaleExponent(stop.scaleExponent);
    if (stop.satNoradId) {
      setSelection({ kind: 'sat', id: `sat:${stop.satNoradId}`, satNoradId: stop.satNoradId });
    } else if (stop.solBodyId) {
      setSystemId('sol');
      setSelection({ kind: 'sol', id: stop.solBodyId });
    } else if (stop.probeId) {
      setSystemId('sol');
      setSelection({ kind: 'probe', id: stop.probeId });
    } else if (stop.compactId) {
      setSelection({ kind: 'compact', id: stop.compactId });
    } else if (stop.starId) {
      setSelection({ kind: 'star', id: stop.starId });
    } else if (stop.exoplanetName) {
      setSelection({ kind: 'exoplanet', id: stop.exoplanetName });
    } else if (stop.galaxyId) {
      setSelection({ kind: 'galaxy', id: stop.galaxyId });
    } else if (stop.v2EntityId) {
      setSelection({ kind: 'v2', id: stop.v2EntityId });
    } else {
      setSelection({ kind: 'cmb', id: 'cmb-horizon' });
    }
  }, []);

  // Auto-advance guided tour stops
  useEffect(() => {
    if (!activeTour || !tourPlaying) return;
    const stop = activeTour.stops[tourStopIdx];
    if (!stop) return;
    handleFlyToStop(stop);
    const timer = window.setTimeout(() => {
      setTourStopIdx((prev) => {
        if (prev + 1 >= activeTour.stops.length) {
          setTourPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, Math.max(3, stop.dwellSeconds) * 1000);
    return () => clearTimeout(timer);
  }, [activeTour, tourStopIdx, tourPlaying, handleFlyToStop]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        else if (logbookOpen) setLogbookOpen(false);
        else if (selection) setSelection(null);
        else if (overlayMode) setOverlayMode(null);
        else if (flightMode === 'free') setFlightMode('orbit');
        return;
      }
      if (typing) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'f') {
        setFlightMode((m) => (m === 'orbit' ? 'free' : 'orbit'));
      } else if (e.key.toLowerCase() === 'd') {
        setDevToolbarOpen((o) => !o);
      } else if (e.key.toLowerCase() === 'h') {
        setDockCollapseLevel((prev) =>
          prev === 'expanded' ? 'compact' : prev === 'compact' ? 'hidden' : 'expanded',
        );
      } else if (e.key.toLowerCase() === 'r') {
        setResetSignal((n) => n + 1);
      } else if (e.key.toLowerCase() === 'l') {
        setScaleLock((prev) => !prev);
      } else if (e.key === '[' || e.key === ']') {
        const curReg = scaleExponentToRegime(scaleExponent);
        const curIdx = Math.max(0, COSMIC_REGIMES.findIndex((r) => r.id === curReg));
        const nextIdx = e.key === '[' ? Math.max(0, curIdx - 1) : Math.min(COSMIC_REGIMES.length - 1, curIdx + 1);
        const nextReg = COSMIC_REGIMES[nextIdx];
        if (nextReg && nextIdx !== curIdx) {
          setScaleExponent(nextReg.anchorExp);
          if (!isSharedScenePair(curReg, nextReg.id)) setSelection(null);
        }
      } else if (e.key.toLowerCase() === 'n') {
        seqRef.current += 1;
        setJumpJdSignal({ jd: dateToJulianDate(Date.now()), seq: seqRef.current });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, logbookOpen, selection, overlayMode, flightMode, scaleExponent]);

  const handleTelemetryTick = useCallback(
    (jd: number, solSnap: TelemetrySnapshot | null, satState: PropagatedSatellite | null) => {
      setEpochJd(jd);
      setSolSnapshot(solSnap);
      setActiveSatState(satState);
    },
    [],
  );

  const handleToggleLayer = useCallback((key: keyof OrreryLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleToggleBookmark = useCallback((objectId: string) => {
    setBookmarks((prev) =>
      prev.includes(objectId) ? prev.filter((id) => id !== objectId) : [objectId, ...prev],
    );
  }, []);

  const handleAddNote = useCallback(
    (payload: {
      objectId: string;
      objectName: string;
      kind: CosmicObjectKind;
      regime: CosmicScaleRegime;
      note: string;
    }) => {
      const entry: ObservationLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        objectId: payload.objectId,
        objectName: payload.objectName,
        kind: payload.kind,
        regime: payload.regime,
        epochJd,
        note: payload.note,
        createdAtIso: new Date().toISOString(),
      };
      setLogs((prev) => [entry, ...prev]);
    },
    [epochJd],
  );

  const resolveObjectLabel = useCallback(
    (objectId: string): { name: string; subtitle: string; stop: GuidedTourStop } | null => {
      if (objectId.startsWith('sat:')) {
        const norad = Number(objectId.slice(4));
        const s = satellites.find((x) => x.noradId === norad) ?? FALLBACK_SATELLITES.find((x) => x.noradId === norad);
        if (!s) return null;
        return {
          name: s.name,
          subtitle: `Earth Orbit · NORAD ${s.noradId}`,
          stop: { objectId, title: s.name, caption: 'Live SGP4 Earth-orbit satellite.', regime: 'earth-orbit', scaleExponent: 7.35, dwellSeconds: 6, satNoradId: s.noradId },
        };
      }
      if (objectId.startsWith('sol:')) {
        const id = objectId.slice(4);
        const b = STAR_SYSTEMS.sol.bodies.find((x) => x.id === id);
        if (!b) return null;
        return {
          name: b.name,
          subtitle: `Solar System · ${b.classification}`,
          stop: { objectId, title: b.name, caption: b.description.slice(0, 120), regime: 'solar-system', scaleExponent: 11.9, dwellSeconds: 6, solBodyId: b.id },
        };
      }
      if (objectId.startsWith('probe:')) {
        const id = objectId.slice(6);
        const pr = probes.find((x) => x.id === id);
        if (!pr) return null;
        return {
          name: pr.name,
          subtitle: `Spacecraft · ${pr.distanceAu.toFixed(1)} AU`,
          stop: { objectId, title: pr.name, caption: 'Deep-space probe tracked via JPL Horizons.', regime: 'kuiper-heliopause', scaleExponent: 13.6, dwellSeconds: 6, probeId: pr.id },
        };
      }
      if (objectId.startsWith('compact:')) {
        const id = objectId.slice(8);
        const co = COMPACT_OBJECTS.find((x) => x.id === id);
        if (!co) return null;
        return {
          name: co.name,
          subtitle: `${co.massLabel} · ${co.distanceLy.toLocaleString()} ly`,
          stop: { objectId, title: co.name, caption: co.description.slice(0, 120), regime: 'compact-objects', scaleExponent: 19.45, dwellSeconds: 7, compactId: co.id },
        };
      }
      if (objectId.startsWith('star:')) {
        const id = objectId.slice(5);
        const st = REAL_STARS.find((x) => x.id === id);
        if (!st) return null;
        return {
          name: st.name,
          subtitle: `${st.spectralType} · ${st.distanceLy.toLocaleString()} ly`,
          stop: { objectId, title: st.name, caption: st.description.slice(0, 120), regime: st.id === 'sgr-a-star' ? 'galactic' : 'interstellar', scaleExponent: st.id === 'sgr-a-star' ? 21.0 : 17.5, dwellSeconds: 6, starId: st.id },
        };
      }
      if (objectId.startsWith('gal:')) {
        const id = objectId.slice(4);
        const g = REAL_GALAXIES.find((x) => x.id === id);
        if (!g) return null;
        return {
          name: g.name,
          subtitle: `${g.morphType} · ${g.distanceMly.toFixed(1)} Mly`,
          stop: { objectId, title: g.name, caption: g.description.slice(0, 120), regime: g.distanceMly > 150 ? 'galaxy-clusters' : 'local-group-galaxies', scaleExponent: g.distanceMly > 150 ? 23.85 : 22.65, dwellSeconds: 6, galaxyId: g.id },
        };
      }
      if (objectId === 'cmb:horizon') {
        return {
          name: 'CMB Observable Horizon',
          subtitle: 'z = 1100 · 46.5 Gly',
          stop: { objectId, title: 'CMB Horizon', caption: 'Relic radiation emitted 380,000 years after the Big Bang.', regime: 'observable-horizon', scaleExponent: 26.1, dwellSeconds: 7 },
        };
      }
      if (objectId.startsWith('urn:')) {
        const rec = getMasterV2ById(objectId);
        if (!rec) return null;
        return {
          name: rec.canonical_name,
          subtitle: `${rec.object_type} · ${rec.discovery_status}`,
          stop: {
            objectId,
            title: rec.canonical_name,
            caption: rec.meta.summary.slice(0, 120),
            regime: rec.meta.targetRegime,
            scaleExponent: rec.meta.scaleExponent,
            dwellSeconds: 7,
            v2EntityId: rec.entity_id,
          },
        };
      }
      return null;
    },
    [satellites, probes],
  );

  const handleCreateTourFromBookmarks = useCallback(
    (title: string) => {
      const stops = bookmarks
        .map((id) => resolveObjectLabel(id)?.stop)
        .filter((s): s is GuidedTourStop => Boolean(s));
      if (stops.length === 0) return;
      const tour: GuidedTour = {
        id: `tour-${Date.now()}`,
        title,
        description: `Custom local tour built from ${stops.length} bookmarked targets.`,
        stops,
        createdAtIso: new Date().toISOString(),
      };
      setCustomTours((prev) => [tour, ...prev]);
    },
    [bookmarks, resolveObjectLabel],
  );

  const handleExportBackup = useCallback(() => {
    const payload = JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), bookmarks, logs, customTours }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `3d-universe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [bookmarks, logs, customTours]);

  const handleImportBackup = useCallback((rawJson: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJson) as {
        bookmarks?: unknown;
        logs?: unknown;
        customTours?: unknown;
      };
      if (!parsed || typeof parsed !== 'object') return { ok: false, message: 'Invalid backup format.' };
      if (Array.isArray(parsed.bookmarks)) setBookmarks(parsed.bookmarks.filter((x): x is string => typeof x === 'string'));
      if (Array.isArray(parsed.logs)) setLogs(parsed.logs as ObservationLogEntry[]);
      if (Array.isArray(parsed.customTours)) setCustomTours(parsed.customTours as GuidedTour[]);
      return { ok: true, message: 'Backup imported into local browser storage.' };
    } catch {
      return { ok: false, message: 'Could not parse JSON backup file.' };
    }
  }, []);

  const allTours = useMemo(() => [...BUILT_IN_TOURS, ...customTours], [customTours]);

  return (
    <main
      className="relative h-dvh w-screen overflow-hidden bg-[#05070e] select-none"
      data-regime={activeRegime}
      data-scale-exp={scaleExponent.toFixed(2)}
      data-selected-object={selectedObjectId ?? ''}
    >
      {/* Full-Viewport 3D 10-Layer Live Universe */}
      <UniverseViewport
        systemId={systemId}
        scaleExponent={scaleExponent}
        flightMode={flightMode}
        scaleLock={scaleLock}
        freeFlightSpeed={freeFlightSpeed}
        selection={selection}
        satellites={satellites}
        probes={probes}
        stars={REAL_STARS}
        gaiaStars={gaiaStars}
        exoplanets={exoplanets}
        compactObjects={COMPACT_OBJECTS}
        galaxies={REAL_GALAXIES}
        spaceWeather={spaceWeather}
        isPlaying={isPlaying}
        daysPerSecond={daysPerSecond}
        scaleMode={scaleMode}
        planetSizeScale={planetSizeScale}
        exposure={exposure}
        ambientFill={ambientFill}
        fov={fov}
        autoOrbit={autoOrbit}
        layers={layers}
        comparePair={comparePair}
        resetSignal={resetSignal}
        zoomCloseSignal={zoomCloseSignal}
        jumpJdSignal={jumpJdSignal}
        cameraPresetSignal={cameraPresetSignal}
        stepOnceSignal={stepOnceSignal}
        textureQuality={textureQuality}
        zoomToCursor={zoomToCursor}
        frustumLodEnabled={frustumLodEnabled}
        wireframeMode={wireframeMode}
        onSelect={(sel) => {
          if (sel) setInventoryOpen(false);
          setSelection(sel);
        }}
        onHoverObject={setHoverInfo}
        onOpenInventorySystem={(sysId) => {
          setSystemId(sysId);
          setSelection(null);
          setInventoryOpen(false);
          setScaleExponent(11.9);
        }}
        onScaleExponentStep={setScaleExponent}
        onFlightTelemetry={setFlightSpeedLabel}
        onPerfStats={setPerfStats}
        onTelemetryTick={handleTelemetryTick}
      />

      {/* Floating Canvas Hover Preview Tooltip */}
      {hoverInfo && flightMode === 'orbit' && (
        <div
          className="pointer-events-none fixed z-40 max-w-[240px] rounded-md border border-sky-400/35 bg-[rgba(8,12,22,0.94)] px-2.5 py-1.5 shadow-xl"
          style={{
            left: `${Math.min(typeof window !== 'undefined' ? window.innerWidth - 252 : hoverInfo.x + 14, Math.max(12, hoverInfo.x + 14))}px`,
            top: `${Math.min(typeof window !== 'undefined' ? window.innerHeight - 92 : hoverInfo.y + 14, Math.max(56, hoverInfo.y + 14))}px`,
          }}
          data-testid="canvas-hover-tooltip"
        >
          <div className="truncate text-[11.5px] font-semibold text-slate-100">{hoverInfo.name}</div>
          <div className="truncate font-mono text-[9.5px] uppercase tracking-[0.06em] text-sky-300/90">
            {hoverInfo.kindLabel}
          </div>
          {hoverInfo.hint && (
            <div className="mt-0.5 truncate text-[10px] text-slate-400">{hoverInfo.hint}</div>
          )}
        </div>
      )}

      {/* Minimal Crosshair Reticle + Velocity Readout (only in 6-DOF Free-Flight Mode) */}
      {flightMode === 'free' && (
        <div className="pointer-events-none fixed inset-0 z-20" data-testid="freeflight-hud">
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-7 w-7 opacity-70">
            <span className="absolute left-1/2 top-0 h-2 w-[1px] -translate-x-1/2 bg-emerald-300" />
            <span className="absolute bottom-0 left-1/2 h-2 w-[1px] -translate-x-1/2 bg-emerald-300" />
            <span className="absolute left-0 top-1/2 h-[1px] w-2 -translate-y-1/2 bg-emerald-300" />
            <span className="absolute right-0 top-1/2 h-[1px] w-2 -translate-y-1/2 bg-emerald-300" />
            <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-300" />
          </div>
          <div className="pointer-events-auto absolute bottom-[92px] sm:bottom-[122px] left-1/2 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 sm:gap-3 rounded border border-emerald-400/40 bg-[rgba(8,14,22,0.94)] px-3 py-1.5 font-mono text-[10px] tabular-nums text-emerald-200">
            <span className="whitespace-nowrap">FREE-FLIGHT · {flightSpeedLabel}</span>
            <label className="flex items-center gap-1.5 text-emerald-300/90">
              <span>Speed {freeFlightSpeed.toFixed(2)}×</span>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.25}
                value={freeFlightSpeed}
                onChange={(e) => setFreeFlightSpeed(Number(e.target.value))}
                aria-label="Free-flight speed"
                className="orrery-slider w-20"
              />
            </label>
            <span className="hidden text-emerald-200/70 md:inline">Wheel Thrust · WASD/Q/E · Shift Boost · F Exit</span>
          </div>
        </div>
      )}

      {/* Top Navigation Ribbon */}
      <UniverseTopBar
        activeRegime={activeRegime}
        epochJd={epochJd}
        overlayMode={overlayMode}
        flightMode={flightMode}
        devToolbarOpen={devToolbarOpen}
        inventoryOpen={inventoryOpen}
        liveFeedStatus={liveFeedStatus}
        bookmarkCount={bookmarks.length}
        layerBarCollapsed={layerBarCollapsed}
        onToggleLayerBar={() => setLayerBarCollapsed((c) => !c)}
        onSelectRegime={(nextReg, anchorExp) => {
          const prevReg = scaleExponentToRegime(scaleExponent);
          setScaleExponent(anchorExp);
          if (!isSharedScenePair(prevReg, nextReg)) setSelection(null);
        }}
        onToggleFlightMode={() => setFlightMode((m) => (m === 'orbit' ? 'free' : 'orbit'))}
        onOpenSearch={() => setSearchOpen(true)}
        onToggleInventory={() => {
          setInventoryOpen((o) => {
            if (!o) setSelection(null);
            return !o;
          });
        }}
        onToggleDevToolbar={() => setDevToolbarOpen((o) => !o)}
        onToggleOverlay={() =>
          setOverlayMode((prev) =>
            prev
              ? null
              : activeRegime === 'earth-orbit'
                ? 'ground-track'
                : activeRegime === 'cosmic-web' || activeRegime === 'local-group-galaxies' || activeRegime === 'galaxy-clusters' || activeRegime === 'observable-horizon'
                  ? 'light-cone'
                  : 'hr-diagram',
          )
        }
        onOpenLogbook={() => setLogbookOpen(true)}
      />

      {/* Collapsible Observatory Developer Toolbar (D hotkey) */}
      {devToolbarOpen && (
        <Suspense fallback={null}>
          <DevToolbar
            open={devToolbarOpen}
            onClose={() => setDevToolbarOpen(false)}
            stats={perfStats}
            scaleExponent={scaleExponent}
            textureQuality={textureQuality}
            onChangeTextureQuality={setTextureQuality}
            onClearTextureCache={clearHighResTextureCache}
            zoomToCursor={zoomToCursor}
            onToggleZoomToCursor={() => setZoomToCursor((z) => !z)}
            frustumLodEnabled={frustumLodEnabled}
            onToggleFrustumLod={() => setFrustumLodEnabled((l) => !l)}
            wireframeMode={wireframeMode}
            onToggleWireframe={() => setWireframeMode((w) => !w)}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onStepFrame={() => {
              setIsPlaying(false);
              setStepOnceSignal((n) => n + 1);
            }}
            onResetView={() => setResetSignal((n) => n + 1)}
          />
        </Suspense>
      )}

      {/* Milky Way & Universe Object Inventory Drawer */}
      {inventoryOpen && !selection && (
        <Suspense fallback={null}>
          <InventoryDrawer
            open={inventoryOpen && !selection}
            onClose={() => setInventoryOpen(false)}
            landmarks={MILKY_WAY_INVENTORY}
            stars={REAL_STARS}
            satellites={satellites}
            probes={probes}
            exoplanets={exoplanets}
            exoplanetsConfirmedTotal={exoplanetsConfirmedTotal}
            galaxies={REAL_GALAXIES}
            onFlyTo={(target) => {
              setInventoryOpen(false);
              handleFlyTo(target);
            }}
            onOpenSystem={(sysId) => {
              setSystemId(sysId);
              setSelection(null);
              setInventoryOpen(false);
              setScaleExponent(11.9);
            }}
          />
        </Suspense>
      )}

      {/* Active Focus Lock Pill (beneath top bar / mobile tab strip when an object is focused) */}
      {selection && focusedObjectLabel && !activeTour && (
        <div
          className={`pointer-events-auto fixed left-1/2 ${layerBarCollapsed ? 'top-[3.4rem] md:top-14' : 'top-[5.25rem] md:top-14'} z-30 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1.5 sm:gap-2 overflow-x-auto whitespace-nowrap rounded-full border border-sky-400/40 bg-[rgba(8,12,22,0.94)] px-2.5 sm:px-3 py-1 text-[11px] text-slate-100 shadow-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
          data-testid="focus-lock-pill"
        >
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-sky-400" />
          <span className="max-w-[120px] sm:max-w-[180px] truncate font-semibold text-slate-100">{focusedObjectLabel}</span>
          <button
            type="button"
            onClick={() => setScaleLock((prev) => !prev)}
            title="Toggle Scale Lock (L)"
            className={`flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] cursor-pointer ${
              scaleLock
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                : 'border-amber-400/45 bg-amber-500/15 text-amber-200'
            }`}
          >
            {scaleLock ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
            <span className="hidden sm:inline">{scaleLock ? 'Locked' : 'Auto-Warp'}</span>
          </button>
          <button
            type="button"
            onClick={() => setZoomCloseSignal((n) => n + 1)}
            aria-label="Zoom close"
            className="flex shrink-0 items-center gap-1 rounded border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
          >
            <Crosshair className="h-2.5 w-2.5" />
            <span className="hidden sm:inline">Zoom Close</span>
            <span className="sm:hidden">Zoom</span>
          </button>
          <button
            type="button"
            onClick={() => {
              seqRef.current += 1;
              setCameraPresetSignal({ preset: 'overview', seq: seqRef.current });
            }}
            aria-label="Overview"
            className="flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-[#0d1424] px-2 py-0.5 text-[10px] text-slate-200 hover:border-slate-500 cursor-pointer"
          >
            <Maximize2 className="h-2.5 w-2.5" />
            <span className="hidden sm:inline">Overview</span>
          </button>
          <button
            type="button"
            onClick={() => setSelection(null)}
            aria-label="Release focus"
            className="flex shrink-0 items-center gap-0.5 rounded border border-slate-700/80 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-rose-400/50 hover:text-rose-200 cursor-pointer"
          >
            <X className="h-2.5 w-2.5" />
            <span className="hidden sm:inline">Release</span>
          </button>
        </div>
      )}

      {/* Compact Active Tour Bar */}
      {activeTour && activeTour.stops[tourStopIdx] && (
        <div
          className={`pointer-events-auto fixed left-1/2 ${layerBarCollapsed ? 'top-[3.4rem] md:top-14' : 'top-[5.25rem] md:top-14'} z-30 flex max-w-[min(560px,calc(100vw-1rem))] -translate-x-1/2 items-center gap-2 sm:gap-3 rounded-lg border border-sky-400/40 bg-[rgba(9,14,26,0.95)] px-3 py-2 shadow-xl`}
          data-testid="tour-player"
        >
          <button
            type="button"
            disabled={tourStopIdx === 0}
            onClick={() => setTourStopIdx((i) => Math.max(0, i - 1))}
            className="rounded p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            aria-label="Previous stop"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setTourPlaying((p) => !p)}
            className="rounded border border-sky-400/40 bg-sky-500/15 p-1 text-sky-200 cursor-pointer"
            aria-label={tourPlaying ? 'Pause tour' : 'Resume tour'}
          >
            {tourPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="truncate text-[12px] font-semibold text-slate-100">
                {activeTour.stops[tourStopIdx].title}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-sky-300">
                {tourStopIdx + 1}/{activeTour.stops.length}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-slate-400">
              {activeTour.stops[tourStopIdx].caption}
            </div>
          </div>
          <button
            type="button"
            disabled={tourStopIdx + 1 >= activeTour.stops.length}
            onClick={() => setTourStopIdx((i) => Math.min(activeTour.stops.length - 1, i + 1))}
            className="rounded p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            aria-label="Next stop"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTour(null)}
            className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Exit tour"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Scientific Scale Bar & Coordinate Frame Disclosures HUD (PDF §16, §18.3, §19.4) */}
      <ScientificHudOverlay
        scaleExponent={scaleExponent}
        regime={activeRegime}
        scaleMode={scaleMode}
        epochJd={epochJd}
        isPlaying={isPlaying}
        hudOpacity={hudOpacity}
        onHudOpacityChange={setHudOpacity}
        layerBarCollapsed={layerBarCollapsed}
      />

      {/* Interactive Astrophysics Overlays */}
      {overlayMode && (
        <Suspense fallback={null}>
          <AstrophysicsOverlays
            mode={overlayMode}
            onChangeMode={setOverlayMode}
            stars={REAL_STARS}
            galaxies={REAL_GALAXIES}
            satellites={satellites}
            selectedStar={selectedStar}
            selectedSatellite={selectedSat}
            selectedSatState={activeSatState}
            epochJd={epochJd}
            onFlyToStar={(starId) => {
              setScaleExponent(17.5);
              setSelection({ kind: 'star', id: starId });
            }}
            onFlyToSatellite={(noradId) => {
              setScaleExponent(7.35);
              setSelection({ kind: 'sat', id: `sat:${noradId}`, satNoradId: noradId });
            }}
          />
        </Suspense>
      )}

      {/* Deep Object Encyclopedia Drawer */}
      {selection && (
        <Suspense fallback={null}>
          <EncyclopediaDrawer
            selection={selection}
            system={currentSystem}
            solBody={selectedSolBody}
            solSnapshot={solSnapshot}
            sat={selectedSat}
            satState={activeSatState}
            probe={selectedProbe}
            star={selectedStar}
            compactObject={selectedCompact}
            exoplanet={selectedExoplanet}
            galaxy={selectedGalaxy}
            epochJd={epochJd}
            isBookmarked={Boolean(selectedObjectId && bookmarks.includes(selectedObjectId))}
            onToggleBookmark={handleToggleBookmark}
            onAddNote={handleAddNote}
            onOpenOverlay={setOverlayMode}
            onComparePair={setComparePair}
            onJumpLegacy={(bridge) => {
              if (bridge.kind === 'sol') {
                setSystemId('sol');
                setScaleExponent(11.9);
              } else if (bridge.kind === 'star') {
                setScaleExponent(17.5);
              } else if (bridge.kind === 'compact') {
                setScaleExponent(19.45);
              } else if (bridge.kind === 'galaxy') {
                setScaleExponent(22.65);
              } else if (bridge.kind === 'anomaly') {
                setScaleExponent(20.5);
              } else if (bridge.kind === 'alien-system') {
                setScaleExponent(16.45);
              }
              setSelection(bridge);
            }}
            onZoomClose={() => setZoomCloseSignal((n) => n + 1)}
            onLayerOverview={() => {
              seqRef.current += 1;
              setCameraPresetSignal({ preset: 'overview', seq: seqRef.current });
            }}
            onClose={() => setSelection(null)}
          />
        </Suspense>
      )}

      {/* Powers-of-Ten Scale Slider & Live Weather / Coverage Dock */}
      <div className={selection || inventoryOpen ? 'hidden sm:block' : 'block'}>
      <UniverseControlDock
        collapseLevel={dockCollapseLevel}
        onChangeCollapseLevel={setDockCollapseLevel}
        scaleExponent={scaleExponent}
        onScaleExponentChange={(val) => {
          const prevReg = scaleExponentToRegime(scaleExponent);
          const nextReg = scaleExponentToRegime(val);
          setScaleExponent(val);
          if (prevReg !== nextReg && !isSharedScenePair(prevReg, nextReg)) setSelection(null);
        }}
        scaleLock={scaleLock}
        onToggleScaleLock={() => setScaleLock((prev) => !prev)}
        freeFlightSpeed={freeFlightSpeed}
        onChangeFreeFlightSpeed={setFreeFlightSpeed}
        systemId={systemId}
        onSelectSystem={(id) => {
          setSystemId(id);
          setComparePair(null);
          setSelection(null);
          if (scaleExponentToRegime(scaleExponent) !== 'solar-system') {
            setScaleExponent(11.9);
          }
        }}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        daysPerSecond={daysPerSecond}
        onChangeDaysPerSecond={setDaysPerSecond}
        onJumpNow={() => {
          seqRef.current += 1;
          setJumpJdSignal({ jd: dateToJulianDate(Date.now()), seq: seqRef.current });
        }}
        scaleMode={scaleMode}
        onChangeScaleMode={setScaleMode}
        planetSizeScale={planetSizeScale}
        onChangePlanetSizeScale={setPlanetSizeScale}
        exposure={exposure}
        onChangeExposure={setExposure}
        ambientFill={ambientFill}
        onChangeAmbientFill={setAmbientFill}
        fov={fov}
        onChangeFov={setFov}
        autoOrbit={autoOrbit}
        onToggleAutoOrbit={() => setAutoOrbit((a) => !a)}
        layers={layers}
        onToggleLayer={handleToggleLayer}
        onCameraPreset={(preset) => {
          seqRef.current += 1;
          setCameraPresetSignal({ preset, seq: seqRef.current });
        }}
        onResetView={() => setResetSignal((n) => n + 1)}
        overlayMode={overlayMode}
        onSetOverlayMode={setOverlayMode}
        satGroup={satGroup}
        onChangeSatGroup={setSatGroup}
        spaceWeather={spaceWeather}
        catalogStats={catalogStats}
      />
      </div>

      {/* Universal Search Modal (Cmd/Ctrl + K) */}
      {searchOpen && (
        <Suspense fallback={null}>
          <UniversalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            satellites={satellites}
            probes={probes}
            stars={REAL_STARS}
            compactObjects={COMPACT_OBJECTS}
            exoplanets={exoplanets}
            galaxies={REAL_GALAXIES}
            onFlyTo={handleFlyTo}
          />
        </Suspense>
      )}

      {/* Saved Logbook & Guided Tours Modal */}
      {logbookOpen && (
        <Suspense fallback={null}>
          <LogbookToursModal
            open={logbookOpen}
            onClose={() => setLogbookOpen(false)}
            bookmarks={bookmarks}
            resolveObjectLabel={resolveObjectLabel}
            logs={logs}
            tours={allTours}
            onFlyToStop={handleFlyToStop}
            onRemoveBookmark={(id) => setBookmarks((prev) => prev.filter((x) => x !== id))}
            onDeleteLog={(id) => setLogs((prev) => prev.filter((x) => x.id !== id))}
            onCreateTourFromBookmarks={handleCreateTourFromBookmarks}
            onDeleteTour={(id) => setCustomTours((prev) => prev.filter((x) => x.id !== id))}
            onStartTour={(tour) => {
              setActiveTour(tour);
              setTourStopIdx(0);
              setTourPlaying(true);
            }}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        </Suspense>
      )}
    </main>
  );
}
