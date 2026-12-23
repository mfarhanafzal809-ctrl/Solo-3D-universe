import { useEffect, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Trash2,
  X,
  Copy,
  Check,
  Terminal,
} from 'lucide-react';
import type { RendererPerfStats } from '../scene/lodEngine';
import type { TextureQualityTier } from '../scene/proceduralAssets';
import type { OrreryLayerVisibility } from './UniverseViewport';

interface DevToolbarProps {
  open: boolean;
  onClose: () => void;
  stats: RendererPerfStats | null;
  scaleExponent: number;
  textureQuality: TextureQualityTier;
  onChangeTextureQuality: (tier: TextureQualityTier) => void;
  onClearTextureCache: () => void;
  zoomToCursor: boolean;
  onToggleZoomToCursor: () => void;
  frustumLodEnabled: boolean;
  onToggleFrustumLod: () => void;
  wireframeMode: boolean;
  onToggleWireframe: () => void;
  layers: OrreryLayerVisibility;
  onToggleLayer: (key: keyof OrreryLayerVisibility) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStepFrame: () => void;
  onResetView: () => void;
}

export function DevToolbar({
  open,
  onClose,
  stats,
  scaleExponent,
  textureQuality,
  onChangeTextureQuality,
  onClearTextureCache,
  zoomToCursor,
  onToggleZoomToCursor,
  frustumLodEnabled,
  onToggleFrustumLod,
  wireframeMode,
  onToggleWireframe,
  layers,
  onToggleLayer,
  isPlaying,
  onTogglePlay,
  onStepFrame,
  onResetView,
}: DevToolbarProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cacheNotice, setCacheNotice] = useState('');

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  if (!open) return null;

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setCacheNotice('Fullscreen blocked by browser');
      setTimeout(() => setCacheNotice(''), 2000);
    }
  };

  const handleCopyView = async () => {
    const summary = `Solo 3D Universe · Scale 10^${scaleExponent.toFixed(2)} m · Regime ${stats?.regime ?? 'solar-system'} · CamDist ${stats?.cameraDistance ?? 0} · Tier ${stats?.activeTextureTier ?? textureQuality}`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore clipboard denial */
    }
  };

  const handleClearCache = () => {
    onClearTextureCache();
    setCacheNotice('High-res cache cleared');
    setTimeout(() => setCacheNotice(''), 1800);
  };

  return (
    <aside
      data-testid="dev-toolbar"
      className="pointer-events-auto fixed inset-x-2 top-[5.25rem] z-40 w-auto max-h-[58dvh] overflow-y-auto rounded-lg border border-slate-600/50 bg-[rgba(8,12,22,0.96)] p-3 text-slate-200 shadow-2xl md:inset-x-auto md:left-3 md:top-14 md:z-30 md:w-[290px] md:max-h-[calc(100dvh-120px)]"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-slate-700/60 pb-2">
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3.5 w-3.5 text-sky-400" />
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-100">
            Dev Toolbar
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleFullscreen}
            data-testid="dev-btn-fullscreen"
            className="flex items-center gap-1 rounded border border-slate-700 bg-[#0d1424] px-1.5 py-0.5 text-[10px] text-slate-200 hover:border-sky-400/50 hover:text-white cursor-pointer"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            <span>{isFullscreen ? 'Exit' : 'Full'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Close developer toolbar"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Live Renderer Telemetry */}
      <div className="mb-2.5 grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-[#060a14] p-2 font-mono text-[10px] tabular-nums">
        <div>
          <div className="text-[9px] uppercase text-slate-500">FPS / DPR</div>
          <div className="text-emerald-300 font-semibold">
            {stats?.fps ?? '—'} fps · {stats?.pixelRatio?.toFixed(1) ?? '1.0'}×
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-slate-500">Draw Calls</div>
          <div className="text-slate-100">{stats?.drawCalls ?? '—'}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-slate-500">Triangles</div>
          <div className="text-slate-100">
            {stats ? stats.triangles.toLocaleString() : '—'}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-slate-500">Frustum Vis/Cull</div>
          <div className="text-sky-300">
            {stats ? `${stats.visibleBodies} / ${stats.culledBodies}` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-slate-500">Scale / CamDist</div>
          <div className="text-amber-300">
            10^{scaleExponent.toFixed(2)} · {stats?.cameraDistance ?? 0}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-slate-500">Active Texture</div>
          <div className="truncate text-sky-200 uppercase">
            {stats?.activeTextureTier ?? '1k'}
            {stats?.activeHighResBody ? ` · ${stats.activeHighResBody}` : ''}
          </div>
        </div>
      </div>

      {/* Texture Quality / 4K LOD Selector */}
      <div className="mb-2.5">
        <div className="mb-1 flex items-center justify-between text-[9.5px] font-mono uppercase tracking-[0.08em] text-slate-400">
          <span>Max Texture Tier</span>
          <button
            type="button"
            onClick={handleClearCache}
            className="flex items-center gap-0.5 text-[9.5px] text-slate-400 hover:text-amber-300 cursor-pointer"
            title="Dispose cached 2K/4K GPU textures"
          >
            <Trash2 className="h-2.5 w-2.5" />
            <span>Purge</span>
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(['1k', '2k', '4k'] as TextureQualityTier[]).map((tier) => {
            const active = textureQuality === tier;
            return (
              <button
                key={tier}
                type="button"
                data-testid={`dev-tex-${tier}`}
                onClick={() => onChangeTextureQuality(tier)}
                className={`rounded border py-1 font-mono text-[10px] font-semibold uppercase transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700/80 bg-[#0d1424] text-slate-400 hover:text-slate-200'
                }`}
              >
                {tier === '4k' ? '4K Ultra' : tier === '2k' ? '2K High' : '1K Base'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Viewport & Engine Toggles */}
      <div className="mb-2.5 space-y-1 text-[11px]">
        <div className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-slate-400">
          Camera &amp; Rendering
        </div>
        <div className="grid grid-cols-2 gap-1">
          <ToggleBtn active={zoomToCursor} label="Cursor Zoom" onClick={onToggleZoomToCursor} />
          <ToggleBtn active={frustumLodEnabled} label="Frustum LOD" onClick={onToggleFrustumLod} />
          <ToggleBtn active={wireframeMode} label="Wireframe" onClick={onToggleWireframe} />
          <ToggleBtn active={layers.eclipticGrid} label="Polar Grid" onClick={() => onToggleLayer('eclipticGrid')} />
          <ToggleBtn active={layers.frame} label="Ecliptic Ring" onClick={() => onToggleLayer('frame')} />
          <ToggleBtn active={layers.labels} label="3D Labels" onClick={() => onToggleLayer('labels')} />
        </div>
      </div>

      {/* Playback & Utilities */}
      <div className="flex items-center gap-1 border-t border-slate-800 pt-2">
        <button
          type="button"
          onClick={onTogglePlay}
          className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-700 bg-[#0d1424] py-1 text-[10.5px] text-slate-200 hover:border-sky-400/50 cursor-pointer"
        >
          {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={onStepFrame}
          title="Step Simulation Forward"
          className="rounded border border-slate-700 bg-[#0d1424] px-2 py-1 text-slate-200 hover:border-sky-400/50 cursor-pointer"
        >
          <StepForward className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onResetView}
          title="Reset Camera"
          className="rounded border border-slate-700 bg-[#0d1424] px-2 py-1 text-slate-200 hover:border-sky-400/50 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={handleCopyView}
          title="Copy Telemetry Snapshot"
          className="rounded border border-slate-700 bg-[#0d1424] px-2 py-1 text-slate-200 hover:border-sky-400/50 cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        </button>
      </div>

      {cacheNotice && (
        <div className="mt-1.5 text-center font-mono text-[9.5px] text-amber-300">
          {cacheNotice}
        </div>
      )}
    </aside>
  );
}

function ToggleBtn({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded border px-2 py-1 text-left text-[10px] font-medium transition-colors cursor-pointer ${
        active
          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
          : 'border-slate-700/70 bg-[#0d1424] text-slate-400 hover:text-slate-200'
      }`}
    >
      {label}
    </button>
  );
}
