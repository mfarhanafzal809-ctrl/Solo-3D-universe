import { Search, Activity, BookMarked, Navigation, Compass, Terminal, ChevronUp, ChevronDown } from 'lucide-react';
import type { CosmicScaleRegime } from '../types/universe';
import { COSMIC_REGIMES } from '../simulation/astrophysics';
import { formatJulianDateUtc } from '../simulation/orbitalMechanics';
import type { OverlayMode } from './AstrophysicsOverlays';
import type { FlightMode } from './UniverseViewport';
import { PWAInstallButton } from './PWAInstallButton';

interface UniverseTopBarProps {
  activeRegime: CosmicScaleRegime;
  epochJd: number;
  overlayMode: OverlayMode;
  flightMode: FlightMode;
  devToolbarOpen: boolean;
  inventoryOpen: boolean;
  liveFeedStatus: 'loading' | 'live' | 'fallback';
  bookmarkCount: number;
  layerBarCollapsed: boolean;
  onToggleLayerBar: () => void;
  onSelectRegime: (regime: CosmicScaleRegime, anchorExp: number) => void;
  onToggleFlightMode: () => void;
  onOpenSearch: () => void;
  onToggleInventory: () => void;
  onToggleDevToolbar: () => void;
  onToggleOverlay: () => void;
  onOpenLogbook: () => void;
}

function RegimeTabStrip({
  activeRegime,
  onSelectRegime,
  testIdPrefix,
}: {
  activeRegime: CosmicScaleRegime;
  onSelectRegime: (regime: CosmicScaleRegime, anchorExp: number) => void;
  testIdPrefix: string;
}) {
  return (
    <>
      {COSMIC_REGIMES.map((r) => {
        const active = r.id === activeRegime;
        return (
          <button
            key={r.id}
            type="button"
            onClick={() => onSelectRegime(r.id, r.anchorExp)}
            data-testid={`${testIdPrefix}-${r.id}`}
            className={`shrink-0 whitespace-nowrap rounded px-2 py-1 text-[10px] md:px-1.5 md:text-[9.5px] font-medium tracking-[0.01em] transition-colors cursor-pointer ${
              active
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent'
            }`}
          >
            {r.shortLabel}
          </button>
        );
      })}
    </>
  );
}

export function UniverseTopBar({
  activeRegime,
  epochJd,
  overlayMode,
  flightMode,
  devToolbarOpen,
  inventoryOpen,
  liveFeedStatus,
  bookmarkCount,
  layerBarCollapsed,
  onToggleLayerBar,
  onSelectRegime,
  onToggleFlightMode,
  onOpenSearch,
  onToggleInventory,
  onToggleDevToolbar,
  onToggleOverlay,
  onOpenLogbook,
}: UniverseTopBarProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-30">
      <header
        className="pointer-events-auto flex h-12 items-center justify-between gap-2 border-b border-slate-700/40 bg-[rgba(8,12,21,0.95)] px-2.5 sm:px-3"
        data-testid="universe-topbar"
      >
        {/* Left: Brand Wordmark */}
        <div className="flex shrink-0 items-baseline gap-1">
          <span className="font-[family-name:var(--font-display)] text-[13px] sm:text-[14px] font-semibold tracking-[0.04em] text-[#38bdf8]">
            SOLO 3D
          </span>
          <span className="font-[family-name:var(--font-display)] text-[13px] sm:text-[14px] font-semibold tracking-[0.04em] text-[#f5f8fc]">
            UNIVERSE
          </span>
        </div>

        {/* Center: 18 Discrete Cosmic Scale Tabs (Desktop inline, collapsible) */}
        <div className="hidden md:flex min-w-0 flex-1 items-center justify-center gap-1">
          {!layerBarCollapsed && (
            <nav
              className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              aria-label="Cosmic scale views"
              data-testid="desktop-layer-bar"
            >
              <RegimeTabStrip
                activeRegime={activeRegime}
                onSelectRegime={onSelectRegime}
                testIdPrefix="regime-tab"
              />
            </nav>
          )}
          <button
            type="button"
            onClick={onToggleLayerBar}
            data-testid="btn-toggle-layer-bar"
            aria-label={layerBarCollapsed ? 'Show layer chip bar' : 'Collapse layer chip bar'}
            title={layerBarCollapsed ? 'Show layer chips' : 'Collapse layer chips'}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-sky-400/50 hover:text-white transition-colors cursor-pointer"
          >
            {layerBarCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Right: Flight Mode + Universal Tools + Compact Epoch Readout */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <span className="hidden font-mono text-[9.5px] tabular-nums text-slate-400 2xl:inline mr-1">
            {formatJulianDateUtc(epochJd)}
            {liveFeedStatus === 'live' ? ' · LIVE' : ''}
          </span>

          <button
            type="button"
            onClick={onToggleFlightMode}
            data-testid="btn-toggle-flight"
            title="Toggle 6-DOF Free-Flight Mode (F)"
            className={`flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded border sm:px-2 sm:py-1 text-[10.5px] transition-colors cursor-pointer ${
              flightMode === 'free'
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-emerald-400/40 hover:text-white'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{flightMode === 'free' ? 'Free-Fly' : 'Fly'}</span>
            <span className="hidden font-mono text-[9px] text-slate-500 2xl:inline">F</span>
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onOpenSearch}
            data-testid="btn-open-search"
            aria-label="Search universe"
            className="flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded border border-slate-700/80 bg-[#0d1424] sm:px-2 sm:py-1 text-[10.5px] text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden xl:inline">Search</span>
            <span className="hidden font-mono text-[9px] text-slate-500 2xl:inline">⌘K</span>
          </button>

          <button
            type="button"
            onClick={onToggleInventory}
            data-testid="btn-open-inventory"
            aria-label="Object catalog"
            className={`flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded border sm:px-2 sm:py-1 text-[10.5px] transition-colors cursor-pointer ${
              inventoryOpen
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                : 'border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-sky-400/50 hover:text-white'
            }`}
            title="Milky Way & Universe Object Inventory"
          >
            <Compass className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Catalog</span>
          </button>

          <button
            type="button"
            onClick={onToggleOverlay}
            data-testid="btn-open-overlays"
            aria-label="Astrophysics overlays"
            className={`flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded border sm:px-2 sm:py-1 text-[10.5px] transition-colors cursor-pointer ${
              overlayMode
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                : 'border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-amber-400/40 hover:text-white'
            }`}
            title="Astrophysics Overlays"
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Physics</span>
          </button>

          <button
            type="button"
            onClick={onOpenLogbook}
            data-testid="btn-open-logbook"
            aria-label="Logbook and tours"
            className="flex h-8 min-w-8 sm:h-auto sm:min-w-0 items-center justify-center gap-1 rounded border border-slate-700/80 bg-[#0d1424] px-1.5 sm:px-2 sm:py-1 text-[10.5px] text-slate-300 transition-colors hover:border-sky-400/50 hover:text-white cursor-pointer"
            title="Logbook & Guided Tours"
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Tours</span>
            {bookmarkCount > 0 && (
              <span className="font-mono text-[9.5px] text-amber-300">{bookmarkCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDevToolbar}
            data-testid="btn-open-devtoolbar"
            aria-label="Developer toolbar"
            className={`flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded border sm:px-2 sm:py-1 text-[10.5px] transition-colors cursor-pointer ${
              devToolbarOpen
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700/80 bg-[#0d1424] text-slate-300 hover:border-emerald-400/40 hover:text-white'
            }`}
            title="Observatory Developer Toolbar & Fullscreen (D)"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Dev</span>
          </button>
        </div>
      </header>

      {/* Mobile Dedicated Horizontally-Scrollable 18-Layer Strip (Collapsible) */}
      {!layerBarCollapsed ? (
        <div className="pointer-events-auto flex md:hidden h-8 items-center border-b border-slate-700/35 bg-[rgba(7,10,19,0.92)]">
          <nav
            className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="Mobile cosmic scale views"
            data-testid="mobile-layer-bar"
          >
            <RegimeTabStrip
              activeRegime={activeRegime}
              onSelectRegime={onSelectRegime}
              testIdPrefix="mobile-regime-tab"
            />
          </nav>
          <button
            type="button"
            onClick={onToggleLayerBar}
            data-testid="btn-toggle-layer-bar-mobile"
            aria-label="Collapse layer chip bar"
            title="Collapse layer chips"
            className="flex h-full w-7 shrink-0 items-center justify-center border-l border-slate-700/40 bg-[#0b1120] text-slate-300 hover:text-white cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex md:hidden px-2.5 pt-1 pointer-events-none">
          <button
            type="button"
            onClick={onToggleLayerBar}
            data-testid="btn-toggle-layer-bar-mobile"
            aria-label="Show layer chip bar"
            title="Show layer chips"
            className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-md border border-slate-700/80 bg-[rgba(8,12,21,0.95)] text-slate-300 shadow-lg hover:border-sky-400/50 hover:text-white cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
