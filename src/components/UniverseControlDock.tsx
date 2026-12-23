import { useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Camera,
  Wind,
  Lock,
  Unlock,
} from 'lucide-react';
import type { OrbitScaleMode, StarSystemId } from '../data/starSystems';
import type { CatalogStatsSummary, SpaceWeatherState } from '../types/universe';
import {
  COSMIC_REGIMES,
  COSMIC_SCALE_MAX,
  COSMIC_SCALE_MIN,
  formatScaleDistance,
  scaleExponentToRegime,
} from '../simulation/astrophysics';
import { formatTimeScale } from '../simulation/orbitalMechanics';
import type { CameraPreset, OrreryLayerVisibility } from './UniverseViewport';
import type { OverlayMode } from './AstrophysicsOverlays';

type DockTab = 'playback' | 'layers' | 'camera';
export type DockCollapseLevel = 'expanded' | 'compact' | 'hidden';

interface UniverseControlDockProps {
  collapseLevel: DockCollapseLevel;
  onChangeCollapseLevel: (level: DockCollapseLevel) => void;
  scaleExponent: number;
  onScaleExponentChange: (val: number) => void;
  systemId: StarSystemId;
  onSelectSystem: (id: StarSystemId) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  daysPerSecond: number;
  onChangeDaysPerSecond: (val: number) => void;
  onJumpNow: () => void;
  scaleMode: OrbitScaleMode;
  onChangeScaleMode: (mode: OrbitScaleMode) => void;
  planetSizeScale: number;
  onChangePlanetSizeScale: (val: number) => void;
  exposure: number;
  onChangeExposure: (val: number) => void;
  ambientFill: number;
  onChangeAmbientFill: (val: number) => void;
  fov: number;
  onChangeFov: (val: number) => void;
  autoOrbit: boolean;
  onToggleAutoOrbit: () => void;
  layers: OrreryLayerVisibility;
  onToggleLayer: (key: keyof OrreryLayerVisibility) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onResetView: () => void;
  overlayMode: OverlayMode;
  onSetOverlayMode: (mode: OverlayMode) => void;
  satGroup: string;
  onChangeSatGroup: (group: string) => void;
  spaceWeather: SpaceWeatherState;
  catalogStats: CatalogStatsSummary;
  scaleLock: boolean;
  onToggleScaleLock: () => void;
  freeFlightSpeed: number;
  onChangeFreeFlightSpeed: (val: number) => void;
}

const SPEED_PRESETS = [
  { label: 'Real', value: 1 / 86400 },
  { label: '1h/s', value: 1 / 24 },
  { label: '1d/s', value: 1 },
  { label: '10d/s', value: 10 },
  { label: '1m/s', value: 30.4 },
  { label: '1y/s', value: 365.25 },
];

const LAYER_ITEMS: Array<{ key: keyof OrreryLayerVisibility; label: string }> = [
  { key: 'orbits', label: 'Orbits' },
  { key: 'labels', label: 'Labels' },
  { key: 'magnetosphere', label: 'Magnetosphere' },
  { key: 'solarWind', label: 'Solar Wind' },
  { key: 'gaia', label: 'Gaia DR3' },
  { key: 'exoplanets', label: 'Exoplanets' },
  { key: 'cosmicWeb', label: 'Cosmic Web' },
  { key: 'probes', label: 'Space Probes' },
  { key: 'moons', label: 'Moons' },
  { key: 'asteroidBelt', label: 'Asteroids' },
  { key: 'cometTail', label: 'Comet Tails' },
  { key: 'habitableZone', label: 'Habitable Zone' },
  { key: 'eclipticGrid', label: 'Ecliptic Grid' },
  { key: 'eqGrid', label: 'RA/Dec Grid' },
  { key: 'frame', label: 'Brass Frame' },
  { key: 'nightLights', label: 'City Lights' },
  { key: 'axisRods', label: 'Axis Rods' },
];

const SAT_GROUPS = ['stations', 'starlink', 'geo', 'science', 'weather', 'active'] as const;

export function UniverseControlDock({
  collapseLevel,
  onChangeCollapseLevel,
  scaleExponent,
  onScaleExponentChange,
  systemId,
  onSelectSystem,
  isPlaying,
  onTogglePlay,
  daysPerSecond,
  onChangeDaysPerSecond,
  onJumpNow,
  scaleMode,
  onChangeScaleMode,
  planetSizeScale,
  onChangePlanetSizeScale,
  exposure,
  onChangeExposure,
  ambientFill,
  onChangeAmbientFill,
  fov,
  onChangeFov,
  autoOrbit,
  onToggleAutoOrbit,
  layers,
  onToggleLayer,
  onCameraPreset,
  onResetView,
  overlayMode,
  onSetOverlayMode,
  satGroup,
  onChangeSatGroup,
  spaceWeather,
  catalogStats,
  scaleLock,
  onToggleScaleLock,
  freeFlightSpeed,
  onChangeFreeFlightSpeed,
}: UniverseControlDockProps) {
  const [tab, setTab] = useState<DockTab>('playback');
  const activeRegime = scaleExponentToRegime(scaleExponent);
  const activeIdx = Math.max(0, COSMIC_REGIMES.findIndex((r) => r.id === activeRegime));
  const activeMeta = COSMIC_REGIMES[activeIdx] ?? COSMIC_REGIMES[5];
  const prevRegime = activeIdx > 0 ? COSMIC_REGIMES[activeIdx - 1] : null;
  const nextRegime = activeIdx < COSMIC_REGIMES.length - 1 ? COSMIC_REGIMES[activeIdx + 1] : null;

  const kpTone =
    spaceWeather.kpIndex >= 5
      ? 'text-rose-300'
      : spaceWeather.kpIndex >= 3.5
        ? 'text-emerald-300'
        : 'text-sky-300';

  if (collapseLevel === 'hidden') {
    return (
      <div className="pointer-events-auto fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2">
        <button
          type="button"
          onClick={() => onChangeCollapseLevel('compact')}
          aria-label="Show bottom bar"
          title="Show bottom bar"
          data-testid="btn-restore-dock"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-600/60 bg-[rgba(9,13,22,0.95)] text-slate-200 shadow-xl hover:border-sky-400/60 hover:text-white transition-colors cursor-pointer"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const collapsed = collapseLevel === 'compact';

  return (
    <section
      className="pointer-events-auto fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-30 w-[920px] max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1.5rem)] -translate-x-1/2 overflow-hidden rounded-xl border border-slate-600/40 bg-[rgba(9,13,22,0.95)] text-slate-100 shadow-[0_24px_64px_-18px_rgba(0,0,0,0.92)]"
      data-testid="universe-dock"
    >
      {/* Always-visible Powers-of-Ten Cosmic Scale Ribbon + Live Space Weather Ticker */}
      <div className="flex items-center gap-2 px-2.5 py-2 sm:gap-2.5 sm:px-3.5">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-[#0d1424] text-sky-300 hover:border-sky-400/50 cursor-pointer"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center justify-between gap-1.5 text-[10.5px]">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                disabled={!prevRegime}
                onClick={() => prevRegime && onScaleExponentChange(prevRegime.anchorExp)}
                aria-label="Previous cosmic layer"
                data-testid="btn-prev-layer"
                className="flex h-6 w-6 sm:h-5 sm:w-5 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-sky-400/50 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="font-mono text-[9.5px] text-amber-300/90 shrink-0">
                {activeIdx + 1}/{COSMIC_REGIMES.length}
              </span>
              <span className="font-medium text-slate-100 truncate">
                <span className="hidden sm:inline">{activeMeta.label}</span>
                <span className="sm:hidden">{activeMeta.shortLabel}</span>
                <span className="hidden sm:inline ml-1.5 font-mono text-[9.5px] text-slate-400">
                  10^{scaleExponent.toFixed(1)} m
                </span>
              </span>
              <button
                type="button"
                disabled={!nextRegime}
                onClick={() => nextRegime && onScaleExponentChange(nextRegime.anchorExp)}
                aria-label="Next cosmic layer"
                data-testid="btn-next-layer"
                className="flex h-6 w-6 sm:h-5 sm:w-5 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-sky-400/50 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onToggleScaleLock}
                data-testid="btn-scale-lock"
                title="Scale Lock (L): normal scroll zooms the current object; Alt/Shift+Scroll warps across layers"
                className={`ml-0.5 flex h-6 sm:h-5 shrink-0 items-center gap-1 rounded border px-1.5 font-mono text-[9.5px] transition-colors cursor-pointer ${
                  scaleLock
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                {scaleLock ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                <span className="hidden sm:inline">{scaleLock ? 'Lock' : 'Auto-Warp'}</span>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-3 font-mono text-[9.5px] tabular-nums">
              <span
                className={`hidden items-center gap-1 md:inline-flex ${kpTone}`}
                data-testid="space-weather-ticker"
                title={`NOAA SWPC Space Weather (${spaceWeather.source === 'noaa-live' ? 'Live' : 'Fallback'}) · IMF Bz ${spaceWeather.imfBzNt.toFixed(1)} nT`}
              >
                <Wind className="h-3 w-3" />
                SW {Math.round(spaceWeather.solarWindKms)} km/s · Kp {spaceWeather.kpIndex.toFixed(1)} · {spaceWeather.xrayClass}
              </span>
              <span className="text-sky-300">
                {formatScaleDistance(scaleExponent)}
              </span>
            </div>
          </div>

          <p
            className="hidden sm:block mb-1 truncate text-[10px] leading-tight text-slate-300/90"
            data-testid="layer-explainer"
            title={activeMeta.description}
          >
            {activeMeta.description}
          </p>

          <input
            type="range"
            min={COSMIC_SCALE_MIN}
            max={COSMIC_SCALE_MAX}
            step={0.05}
            value={scaleExponent}
            onChange={(e) => onScaleExponentChange(Number(e.target.value))}
            aria-label="Cosmic powers-of-ten scale"
            data-testid="scale-slider"
            className="orrery-slider w-full"
          />

          <div className="hidden sm:flex mt-0.5 items-center justify-between gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {COSMIC_REGIMES.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onScaleExponentChange(r.anchorExp)}
                title={`Layer ${i + 1}: ${r.label} — ${r.description}`}
                className={`shrink-0 whitespace-nowrap text-[8.5px] font-mono transition-colors cursor-pointer ${
                  r.id === activeRegime ? 'text-sky-300 font-semibold' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {r.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onResetView}
          aria-label="Reset camera"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500 hover:text-white cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {collapsed ? (
            <>
              <button
                type="button"
                onClick={() => onChangeCollapseLevel('expanded')}
                aria-label="Expand controls"
                title="Expand controls"
                data-testid="btn-toggle-dock"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500 hover:text-white cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChangeCollapseLevel('hidden')}
                aria-label="Hide bottom bar"
                title="Collapse bottom bar completely"
                data-testid="btn-hide-dock"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500 hover:text-white cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onChangeCollapseLevel('compact')}
              aria-label="Collapse controls"
              title="Collapse to compact bar"
              data-testid="btn-toggle-dock"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500 hover:text-white cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Control Drawer */}
      {!collapsed && (
        <div className="orrery-scroll max-h-[48dvh] overflow-y-auto border-t border-slate-800/90 px-3 pb-2.5 pt-2 sm:px-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex items-center gap-1 shrink-0">
              {(
                [
                  { id: 'playback', label: 'Playback & Live Feeds', icon: Clock },
                  { id: 'layers', label: 'Layers & Physics', icon: Layers },
                  { id: 'camera', label: 'Camera & Optics', icon: Camera },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      tab === t.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden font-mono text-[10.5px] tabular-nums text-amber-300/90 sm:inline">
              {formatTimeScale(daysPerSecond)}
            </span>
          </div>

          {tab === 'playback' && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Time Speed Presets */}
              <div className="flex flex-wrap items-center gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() => onChangeDaysPerSecond(sp.value)}
                    className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                      Math.abs(daysPerSecond - sp.value) < sp.value * 0.1
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700/80 bg-[#0b101d] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onJumpNow}
                  className="ml-1 rounded border border-amber-500/40 bg-amber-500/12 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  Live Now
                </button>
              </div>

              {/* Satellite Constellation Feed Switcher OR Star System Switcher */}
              {activeRegime === 'earth-orbit' ? (
                <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                  <span className="text-slate-400 mr-0.5">Live Shell:</span>
                  {SAT_GROUPS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => onChangeSatGroup(g)}
                      data-testid={`sat-group-${g}`}
                      className={`rounded border px-2 py-0.5 capitalize cursor-pointer ${
                        satGroup === g
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[10.5px]">
                  <span className="text-slate-400">System:</span>
                  {(['sol', 'trappist-1', 'kepler-186'] as StarSystemId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectSystem(id)}
                      className={`rounded border px-2 py-0.5 uppercase font-mono text-[9.5px] cursor-pointer ${
                        systemId === id
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'layers' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {LAYER_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onToggleLayer(item.key)}
                    className={`rounded border px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
                      layers[item.key]
                        ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-[#080d18] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.08em] text-slate-500 mr-1">Overlays:</span>
                  {(
                    [
                      { id: 'hr-diagram', label: 'H-R Diagram' },
                      { id: 'light-cone', label: 'Light-Cone' },
                      { id: 'spectrum', label: 'Blackbody' },
                      { id: 'ground-track', label: 'Ground Track' },
                      { id: 'gravity', label: 'Gravity Wells' },
                    ] as const
                  ).map((ov) => (
                    <button
                      key={ov.id}
                      type="button"
                      onClick={() => onSetOverlayMode(overlayMode === ov.id ? null : ov.id)}
                      className={`rounded border px-2 py-0.5 text-[10px] cursor-pointer ${
                        overlayMode === ov.id
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700/80 bg-[#0b101d] text-slate-300 hover:border-amber-400/40'
                      }`}
                    >
                      {ov.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 text-[10px]">
                  <span className="text-slate-400">Orbits:</span>
                  {(['orrery', 'log', 'true'] as OrbitScaleMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeScaleMode(m)}
                      className={`rounded border px-1.5 py-0.5 capitalize font-mono cursor-pointer ${
                        scaleMode === m
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'camera' && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['overview', 'top', 'edge', 'inner', 'outer'] as CameraPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onCameraPreset(p)}
                      className="rounded border border-slate-700/80 bg-[#0b101d] px-2.5 py-1 text-[10px] capitalize text-slate-200 hover:border-sky-400/50 cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={onToggleAutoOrbit}
                    className={`rounded border px-2.5 py-1 text-[10px] cursor-pointer ${
                      autoOrbit
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700/80 bg-[#0b101d] text-slate-400'
                    }`}
                  >
                    Auto-Orbit
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10px]">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Size</span>
                    <input type="range" min={0.6} max={1.8} step={0.05} value={planetSizeScale} onChange={(e) => onChangePlanetSizeScale(Number(e.target.value))} className="orrery-slider w-24" />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Exposure</span>
                    <input type="range" min={0.7} max={1.6} step={0.02} value={exposure} onChange={(e) => onChangeExposure(Number(e.target.value))} className="orrery-slider w-24" />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Fill</span>
                    <input type="range" min={0.05} max={0.45} step={0.01} value={ambientFill} onChange={(e) => onChangeAmbientFill(Number(e.target.value))} className="orrery-slider w-24" />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">FOV {fov}°</span>
                    <input type="range" min={28} max={70} step={1} value={fov} onChange={(e) => onChangeFov(Number(e.target.value))} className="orrery-slider w-24" />
                  </label>
                  <label className="col-span-2 flex items-center justify-between gap-2">
                    <span className="text-slate-400">Flight Speed {freeFlightSpeed.toFixed(2)}×</span>
                    <input
                      type="range"
                      min={0.25}
                      max={4.0}
                      step={0.25}
                      value={freeFlightSpeed}
                      onChange={(e) => onChangeFreeFlightSpeed(Number(e.target.value))}
                      className="orrery-slider w-48"
                    />
                  </label>
                </div>
              </div>
              <div className="border-t border-slate-800/70 pt-1.5 font-mono text-[9.5px] text-slate-400">
                Drag: Orbit · Right/Shift-Drag: Pan · Wheel: Zoom Object · Alt/Shift+Wheel: Warp Layers · Dbl-Click: Dive In · [ / ]: Layer · L: Lock
              </div>
            </div>
          )}

          {/* Honest Real Data Coverage Strip: Live Rendered vs Real Known Catalogs */}
          <div
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-slate-800/80 pt-1.5 font-mono text-[9.5px] tabular-nums text-slate-400"
            data-testid="coverage-strip"
          >
            <span>
              Sats: <strong className="text-slate-200">{catalogStats.satellitesRendered}</strong> live / ~10k active
            </span>
            <span>
              Gaia DR3: <strong className="text-slate-200">{catalogStats.gaiaStarsRendered.toLocaleString()}</strong> / {catalogStats.gaiaTotalCataloged}
            </span>
            <span>
              Exoplanets: <strong className="text-slate-200">{catalogStats.exoplanetsConfirmedLive.toLocaleString()}</strong> confirmed
            </span>
            <span>
              Milky Way: <strong className="text-slate-200">{catalogStats.milkyWayStarsEstimate}</strong>
            </span>
            <span>
              Galaxies: <strong className="text-slate-200">{catalogStats.galaxiesCatalog}</strong> curated / {catalogStats.observableGalaxiesEstimate}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
