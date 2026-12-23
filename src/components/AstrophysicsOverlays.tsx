import { useMemo, useState } from 'react';
import { X, Compass, Sun, Activity, Globe2, Orbit } from 'lucide-react';
import type {
  RealGalaxyRecord,
  RealStarRecord,
  SatelliteTleRecord,
} from '../types/universe';
import {
  computeCosmologyFromRedshift,
  planckSpectralCurve,
  sampleSatelliteGroundTrack,
  tempToBlackbodyHex,
  wienPeakNm,
  type PropagatedSatellite,
} from '../simulation/astrophysics';
import { julianDateToUtcMs } from '../simulation/orbitalMechanics';
import {
  COSMIC_TIMELINE_EPOCHS,
  COSMOLOGY_MODEL_SETS,
  USER_TIME_MODES,
} from '../data/masterInventoryV2';

export type OverlayMode =
  | 'hr-diagram'
  | 'light-cone'
  | 'spectrum'
  | 'ground-track'
  | 'gravity'
  | null;

interface AstrophysicsOverlaysProps {
  mode: OverlayMode;
  onChangeMode: (mode: OverlayMode) => void;
  stars: RealStarRecord[];
  galaxies: RealGalaxyRecord[];
  satellites: SatelliteTleRecord[];
  selectedStar: RealStarRecord | null;
  selectedSatellite: SatelliteTleRecord | null;
  selectedSatState: PropagatedSatellite | null;
  epochJd: number;
  onFlyToStar: (starId: string) => void;
  onFlyToSatellite: (noradId: number) => void;
}

const OVERLAY_TABS: Array<{ id: Exclude<OverlayMode, null>; label: string; icon: typeof Sun }> = [
  { id: 'hr-diagram', label: 'H-R Diagram', icon: Sun },
  { id: 'light-cone', label: 'Light-Cone', icon: Compass },
  { id: 'spectrum', label: 'Blackbody', icon: Activity },
  { id: 'ground-track', label: 'Ground Track', icon: Globe2 },
  { id: 'gravity', label: 'Gravity Wells', icon: Orbit },
];

const REDSHIFT_LANDMARKS = [
  { label: 'Andromeda', z: 0.0005, note: 'Local Group' },
  { label: 'M87', z: 0.0043, note: 'Virgo Cluster' },
  { label: 'Coma', z: 0.0231, note: 'Supercluster' },
  { label: '3C 273', z: 0.1583, note: 'First Quasar' },
  { label: 'GN-z11', z: 10.6, note: 'Early Galaxy' },
  { label: 'CMB', z: 1100, note: 'Last Scattering' },
];

const GRAVITY_BODIES = [
  { id: 'moon', name: 'Moon', massKg: 7.342e22, radiusKm: 1737.4, escapeKms: 2.38, gSurface: 1.62, color: '#cbd5e1' },
  { id: 'mars', name: 'Mars', massKg: 6.417e23, radiusKm: 3389.5, escapeKms: 5.03, gSurface: 3.72, color: '#e27b58' },
  { id: 'earth', name: 'Earth', massKg: 5.972e24, radiusKm: 6371.0, escapeKms: 11.19, gSurface: 9.81, color: '#60a5fa' },
  { id: 'jupiter', name: 'Jupiter', massKg: 1.898e27, radiusKm: 69911, escapeKms: 59.5, gSurface: 24.79, color: '#f5c28c' },
  { id: 'sol', name: 'Sol', massKg: 1.9885e30, radiusKm: 696340, escapeKms: 617.7, gSurface: 274.0, color: '#fde047' },
  { id: 'sgr-a', name: 'Sgr A* (10 AU)', massKg: 8.25e36, radiusKm: 1.23e7, escapeKms: 299792, gSurface: 1.24e6, color: '#c084fc' },
];

// Simplified recognizable world coastlines (lon, lat polygons) for equirectangular ground-track map
const CONTINENT_POLYGONS: Array<Array<[number, number]>> = [
  [[-168, 66], [-140, 70], [-125, 70], [-110, 68], [-95, 70], [-82, 62], [-64, 60], [-55, 50], [-67, 45], [-75, 35], [-81, 25], [-83, 30], [-97, 26], [-96, 19], [-88, 21], [-83, 10], [-78, 8], [-85, 11], [-92, 14], [-105, 20], [-114, 31], [-124, 42], [-125, 50], [-136, 58], [-152, 60], [-164, 55]],
  [[-78, 9], [-62, 10], [-50, 1], [-35, -6], [-39, -15], [-43, -23], [-53, -34], [-65, -42], [-68, -55], [-73, -52], [-73, -36], [-71, -18], [-81, -5]],
  [[-10, 36], [-9, 43], [-2, 43], [3, 47], [-4, 48], [2, 51], [8, 54], [10, 58], [5, 62], [18, 70], [32, 70], [42, 66], [30, 60], [20, 55], [26, 46], [36, 46], [42, 42], [28, 41], [23, 37], [15, 38], [13, 44], [5, 43], [-5, 36]],
  [[-17, 15], [-16, 21], [-6, 35], [10, 37], [22, 32], [33, 31], [43, 12], [51, 11], [41, -3], [40, -15], [35, -25], [28, -33], [18, -34], [14, -22], [12, -6], [8, 4], [-5, 5], [-15, 10]],
  [[28, 41], [42, 42], [52, 38], [60, 46], [42, 66], [62, 70], [95, 73], [135, 71], [175, 66], [162, 55], [140, 53], [132, 42], [121, 40], [122, 31], [116, 22], [108, 20], [104, 10], [100, 14], [97, 16], [89, 22], [80, 10], [72, 20], [66, 25], [56, 27], [48, 29], [36, 31]],
  [[114, -22], [122, -17], [131, -12], [136, -15], [142, -11], [149, -20], [153, -28], [150, -37], [140, -38], [131, -32], [115, -34]],
  [[-46, 60], [-36, 65], [-20, 72], [-22, 81], [-45, 83], [-68, 76], [-54, 68]],
];

function lonLatToSvg(lon: number, lat: number, w: number, h: number): [number, number] {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

export function AstrophysicsOverlays({
  mode,
  onChangeMode,
  stars,
  galaxies,
  satellites,
  selectedStar,
  selectedSatellite,
  selectedSatState,
  epochJd,
  onFlyToStar,
  onFlyToSatellite,
}: AstrophysicsOverlaysProps) {
  // Light-cone logarithmic slider state: u in [0, 1] -> z = 10^(u * 3.04178) - 1 (0 to 1100)
  const [zSliderU, setZSliderU] = useState(0.35);
  const [cosmoModelId, setCosmoModelId] = useState<string>('planck-2018-lcdm');
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [customTempK, setCustomTempK] = useState<number | null>(null);
  const [trackSatId, setTrackSatId] = useState<number | null>(null);

  const activeCosmoModel = COSMOLOGY_MODEL_SETS.find((m) => m.id === cosmoModelId) ?? COSMOLOGY_MODEL_SETS[0];

  const redshift = Math.max(0, Math.pow(10, zSliderU * 3.04178) - 1);
  const cosmo = useMemo(() => computeCosmologyFromRedshift(redshift), [redshift]);

  const activeTempK = customTempK ?? selectedStar?.tempK ?? 5778;
  const spectrumCurve = useMemo(() => planckSpectralCurve(activeTempK, 100, 1800, 80), [activeTempK]);
  const peakNm = wienPeakNm(activeTempK);
  const bbHex = tempToBlackbodyHex(activeTempK);

  const activeSat = useMemo(() => {
    if (trackSatId !== null) {
      const hit = satellites.find((s) => s.noradId === trackSatId);
      if (hit) return hit;
    }
    return selectedSatellite ?? satellites[0] ?? null;
  }, [trackSatId, selectedSatellite, satellites]);

  const groundTrackSegments = useMemo(() => {
    if (mode !== 'ground-track' || !activeSat) return [];
    const now = new Date(julianDateToUtcMs(epochJd));
    const pts = sampleSatelliteGroundTrack(activeSat, now, 102, 120);
    const segments: Array<Array<[number, number]>> = [];
    let current: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (current.length > 0) {
        const prev = pts[i - 1];
        if (Math.abs(p.lonDeg - prev.lonDeg) > 180) {
          segments.push(current);
          current = [];
        }
      }
      current.push([p.lonDeg, p.latDeg]);
    }
    if (current.length > 0) segments.push(current);
    return segments;
  }, [mode, activeSat, epochJd]);

  const activeSatPoint = useMemo(() => {
    if (mode !== 'ground-track' || !activeSat) return null;
    if (selectedSatState && selectedSatState.noradId === activeSat.noradId) return selectedSatState;
    const now = new Date(julianDateToUtcMs(epochJd));
    const pts = sampleSatelliteGroundTrack(activeSat, now, 1, 1);
    return pts[0]
      ? {
          noradId: activeSat.noradId,
          name: activeSat.name,
          latDeg: pts[0].latDeg,
          lonDeg: pts[0].lonDeg,
          altKm: pts[0].altKm,
          speedKms: Math.sqrt(398600.4418 / (6371 + pts[0].altKm)),
          inSunlight: true,
        }
      : null;
  }, [mode, activeSat, selectedSatState, epochJd]);

  if (!mode) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-x-2 top-[5.25rem] z-40 flex max-h-[60dvh] w-auto flex-col overflow-y-auto rounded-lg border border-slate-700/60 bg-[rgba(10,14,24,0.96)] text-slate-100 shadow-2xl md:inset-x-auto md:left-4 md:top-16 md:z-30 md:max-h-[calc(100dvh-11rem)] md:w-[516px]"
      data-testid={`overlay-${mode}`}
    >
      {/* Header & Mode Switcher */}
      <div className="flex items-center justify-between border-b border-slate-800/90 px-3 py-2.5">
        <div className="flex items-center gap-1">
          {OVERLAY_TABS.map((t) => {
            const Icon = t.icon;
            const active = t.id === mode;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeMode(t.id)}
                className={`flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-[10.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onChangeMode(null)}
          className="ml-2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
          aria-label="Close overlay"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-3.5">
        {/* ─── H-R DIAGRAM ─── */}
        {mode === 'hr-diagram' && (
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                Hertzsprung–Russell Diagram
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {stars.length} catalog stars · click to fly
              </span>
            </div>
            <div className="rounded border border-slate-800 bg-[#060912] p-1.5">
              <svg viewBox="0 0 420 260" className="h-[250px] w-full">
                {/* Spectral bands */}
                {[
                  { label: 'O', t1: 32000, t2: 24000, color: '#60a5fa' },
                  { label: 'B', t1: 24000, t2: 10000, color: '#93c5fd' },
                  { label: 'A', t1: 10000, t2: 7500, color: '#dbeafe' },
                  { label: 'F', t1: 7500, t2: 6000, color: '#fef9c3' },
                  { label: 'G', t1: 6000, t2: 5200, color: '#fde047' },
                  { label: 'K', t1: 5200, t2: 3700, color: '#fdba74' },
                  { label: 'M', t1: 3700, t2: 2400, color: '#fb7185' },
                ].map((band) => {
                  const x = (t: number) => 42 + ((Math.log10(32000) - Math.log10(t)) / (Math.log10(32000) - Math.log10(2400))) * 364;
                  const x1 = x(band.t1);
                  const x2 = x(band.t2);
                  return (
                    <g key={band.label}>
                      <rect x={x1} y={14} width={Math.max(1, x2 - x1)} height={212} fill={band.color} opacity={0.045} />
                      <line x1={x1} y1={14} x2={x1} y2={226} stroke="#1e293b" strokeWidth={0.6} />
                      <text x={(x1 + x2) / 2} y={240} fill={band.color} fontSize="9.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" opacity={0.8}>
                        {band.label}
                      </text>
                    </g>
                  );
                })}

                {/* Luminosity grid */}
                {[-4, -2, 0, 2, 4, 6].map((logL) => {
                  const y = 226 - ((logL - -4) / 11) * 212;
                  return (
                    <g key={logL}>
                      <line x1={42} y1={y} x2={406} y2={y} stroke="#1e293b" strokeWidth={0.6} strokeDasharray={logL === 0 ? '3,3' : undefined} />
                      <text x={36} y={y + 3} fill="#64748b" fontSize="8.5" textAnchor="end" fontFamily="IBM Plex Mono, monospace">
                        10^{logL}
                      </text>
                    </g>
                  );
                })}

                {/* Main sequence diagonal guide */}
                <path
                  d="M 78 36 C 140 85, 220 142, 378 212"
                  fill="none"
                  stroke="#334155"
                  strokeWidth={10}
                  strokeLinecap="round"
                  opacity={0.3}
                />
                <text x={245} y={160} fill="#475569" fontSize="8" transform="rotate(26, 245, 160)" fontFamily="IBM Plex Mono, monospace">
                  MAIN SEQUENCE
                </text>
                <text x={320} y={48} fill="#475569" fontSize="8" fontFamily="IBM Plex Mono, monospace">
                  SUPERGIANTS
                </text>
                <text x={96} y={204} fill="#475569" fontSize="8" fontFamily="IBM Plex Mono, monospace">
                  WHITE DWARFS
                </text>

                {/* Real catalog stars */}
                {stars
                  .filter((s) => s.spectralType !== 'SMBH')
                  .map((s) => {
                    const logT = Math.log10(Math.max(2400, Math.min(32000, s.tempK)));
                    const logL = Math.max(-4, Math.min(6.9, Math.log10(Math.max(1e-4, s.luminositySolar))));
                    const cx = 42 + ((Math.log10(32000) - logT) / (Math.log10(32000) - Math.log10(2400))) * 364;
                    const cy = 226 - ((logL - -4) / 11) * 212;
                    const isSel = selectedStar?.id === s.id;
                    const col = tempToBlackbodyHex(s.tempK);
                    const r = isSel ? 5.2 : s.luminositySolar > 1000 ? 4.0 : 3.0;
                    return (
                      <g
                        key={s.id}
                        className="cursor-pointer"
                        onClick={() => onFlyToStar(s.id)}
                      >
                        <title>{`${s.name} (${s.spectralType}) · ${s.tempK.toLocaleString()} K · ${s.luminositySolar.toLocaleString()} L☉`}</title>
                        {isSel && <circle cx={cx} cy={cy} r={8.5} fill="none" stroke="#38bdf8" strokeWidth={1.3} />}
                        <circle cx={cx} cy={cy} r={r} fill={col} stroke="#05070e" strokeWidth={0.7} />
                        {(isSel || s.id === 'sol-star' || s.id === 'betelgeuse' || s.id === 'sirius-b' || s.id === 'eta-carinae' || s.id === 'proxima-cen') && (
                          <text
                            x={cx + (cx > 340 ? -6 : 6)}
                            y={cy + 3}
                            textAnchor={cx > 340 ? 'end' : 'start'}
                            fill={isSel ? '#7dd3fc' : '#cbd5e1'}
                            fontSize="8.2"
                            fontFamily="DM Sans, sans-serif"
                          >
                            {s.name.replace(' (The Sun)', '')}
                          </text>
                        )}
                      </g>
                    );
                  })}
                <text x={224} y={255} fill="#64748b" fontSize="8.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                  Effective Temperature T_eff (30,000 K → 2,500 K)
                </text>
                <text x={11} y={120} fill="#64748b" fontSize="8.5" textAnchor="middle" transform="rotate(-90, 11, 120)" fontFamily="IBM Plex Mono, monospace">
                  Luminosity (L / L☉)
                </text>
              </svg>
            </div>
            {selectedStar && (
              <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px] font-mono tabular-nums text-slate-300">
                <span className="truncate font-sans font-medium text-slate-100">{selectedStar.name}</span>
                <span>{selectedStar.spectralType} · {selectedStar.tempK.toLocaleString()} K · {selectedStar.luminositySolar >= 10 ? Math.round(selectedStar.luminositySolar).toLocaleString() : selectedStar.luminositySolar} L☉</span>
              </div>
            )}
          </div>
        )}

        {/* ─── COSMIC LIGHT-CONE & LOOKBACK ─── */}
        {mode === 'light-cone' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                Past Light-Cone &amp; Cosmology
              </span>
              <div className="flex items-center gap-1" role="group" aria-label="Cosmology model selector">
                {COSMOLOGY_MODEL_SETS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`cosmo-model-${m.id}`}
                    onClick={() => setCosmoModelId(m.id)}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] cursor-pointer ${
                      cosmoModelId === m.id
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.id.startsWith('planck') ? 'Planck 2018 ΛCDM' : 'DESI DR2 (2025/26)'}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#070b15] px-2.5 py-1.5 text-[10px] text-slate-300">
              <div className="flex flex-wrap justify-between gap-x-3 font-mono text-[9.5px] text-sky-300">
                <span>H₀ = {activeCosmoModel.h0KmSMpc}</span>
                <span>Ω_m = {activeCosmoModel.omegaM}</span>
                <span>DE = {activeCosmoModel.darkEnergyFractionPct}</span>
                <span>{activeCosmoModel.darkEnergyModel}</span>
              </div>
              <div className="mt-0.5 text-[9.5px] text-slate-400">{activeCosmoModel.caveat}</div>
            </div>

            <div className="rounded border border-slate-800 bg-[#060912] p-2">
              <svg viewBox="0 0 400 175" className="h-[168px] w-full">
                {/* Past light cone polygon */}
                <defs>
                  <linearGradient id="coneGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.24" />
                    <stop offset="70%" stopColor="#818cf8" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.32" />
                  </linearGradient>
                </defs>
                {/* Universe expansion horn silhouette */}
                <path d="M 200 14 L 55 152 L 345 152 Z" fill="url(#coneGrad)" stroke="#334155" strokeWidth={1} />
                {/* Time grid */}
                {[
                  { label: 'Today (t = 13.8 Gyr)', y: 14 },
                  { label: 't = 7 Gyr', y: 80 },
                  { label: 'CMB (t = 380 kyr)', y: 152 },
                ].map((row) => (
                  <g key={row.label}>
                    <line x1={38} y1={row.y} x2={362} y2={row.y} stroke="#1e293b" strokeWidth={0.8} strokeDasharray="2,3" />
                    <text x={34} y={row.y + 3} fill="#64748b" fontSize="8" textAnchor="end" fontFamily="IBM Plex Mono, monospace">
                      {row.y === 14 ? 'z=0' : row.y === 80 ? 'z~0.8' : 'z=1100'}
                    </text>
                  </g>
                ))}
                {/* Active redshift slice */}
                {(() => {
                  const frac = Math.min(1, cosmo.lookbackGyr / 13.787);
                  const ySlice = 14 + frac * 138;
                  const halfW = frac * 145;
                  return (
                    <g>
                      <line x1={200 - halfW} y1={ySlice} x2={200 + halfW} y2={ySlice} stroke="#38bdf8" strokeWidth={2} />
                      <circle cx={200 - halfW} cy={ySlice} r={3.5} fill="#38bdf8" />
                      <circle cx={200 + halfW} cy={ySlice} r={3.5} fill="#38bdf8" />
                      <text x={200} y={Math.max(28, ySlice - 6)} fill="#e0f2fe" fontSize="9.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                        z = {redshift < 1 ? redshift.toFixed(4) : redshift < 20 ? redshift.toFixed(2) : Math.round(redshift)}
                      </text>
                    </g>
                  );
                })()}
                <circle cx={200} cy={14} r={3.8} fill="#fde047" />
                <text x={200} y={10} fill="#fde68a" fontSize="8.5" textAnchor="middle" fontFamily="DM Sans, sans-serif">
                  Observer (Sol · Now)
                </text>
                <text x={200} y={168} fill="#f59e0b" fontSize="8.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                  Surface of Last Scattering · Cosmic Horizon (~46.5 Gly)
                </text>
              </svg>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Cosmological Redshift (z)</span>
                <span className="font-mono tabular-nums text-sky-300">
                  z = {redshift < 0.1 ? redshift.toFixed(4) : redshift < 10 ? redshift.toFixed(3) : Math.round(redshift).toLocaleString()}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.002}
                value={zSliderU}
                onChange={(e) => setZSliderU(Number(e.target.value))}
                className="orrery-slider w-full"
              />
              <div className="mt-2 flex flex-wrap gap-1">
                {REDSHIFT_LANDMARKS.map((lm) => {
                  const targetU = Math.log10(lm.z + 1) / 3.04178;
                  return (
                    <button
                      key={lm.label}
                      type="button"
                      onClick={() => setZSliderU(Math.max(0, Math.min(1, targetU)))}
                      className="rounded border border-slate-700/70 bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-mono text-slate-300 hover:border-sky-500/50 hover:text-sky-200 cursor-pointer"
                    >
                      {lm.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-800 pt-2.5 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-400">Comoving Dist</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {cosmo.comovingMly < 1000 ? `${cosmo.comovingMly.toFixed(1)} Mly` : `${(cosmo.comovingMly / 1000).toFixed(2)} Gly`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Lookback Time</span>
                <span className="font-mono tabular-nums text-slate-100">{cosmo.lookbackGyr.toFixed(3)} Gyr</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Age at Emission</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {cosmo.ageAtEmissionGyr < 0.01 ? `${Math.round(cosmo.ageAtEmissionGyr * 1e6).toLocaleString()} yr` : `${cosmo.ageAtEmissionGyr.toFixed(3)} Gyr`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Scale Factor (a)</span>
                <span className="font-mono tabular-nums text-slate-100">{cosmo.scaleFactor.toExponential(2)}</span>
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#060912] p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[9.5px] uppercase tracking-[0.06em] text-slate-400">
                <span>Present Cosmic Energy Budget (§12.2 Model Inferred)</span>
                <span className="font-mono text-slate-500">z=0</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-sm bg-slate-900">
                <div className="bg-sky-400" style={{ width: '5%' }} title="Ordinary Baryonic Matter ~5%" />
                <div className="bg-violet-400" style={{ width: '26.5%' }} title="Dark Matter ~26.5% (inferred gravitationally)" />
                <div className="bg-amber-400" style={{ width: '68.5%' }} title="Dark Energy ~68.5% (macroscopic expansion model)" />
              </div>
              <div className="flex flex-wrap justify-between gap-2 font-mono text-[9px] text-slate-300">
                <span>Baryonic ~5%</span>
                <span>Dark Matter ~26–27% (inferred)</span>
                <span>Dark Energy ~68–69% (modelled)</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>
                {galaxies.length} catalog galaxies · Time mode: <strong className="text-sky-300">Observed Light-Cone</strong>
              </span>
              <button
                type="button"
                data-testid="toggle-cosmic-timeline"
                onClick={() => setTimelineOpen((v) => !v)}
                className="rounded border border-slate-700 bg-slate-900/80 px-2 py-0.5 font-mono text-[9.5px] text-sky-300 hover:border-sky-400/50 cursor-pointer"
              >
                {timelineOpen ? 'Hide Timeline (10)' : '10-Epoch Timeline'}
              </button>
            </div>

            {timelineOpen && (
              <div className="space-y-1.5 rounded border border-slate-800 bg-[#060912] p-2">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
                  Cosmic Timeline (10 Epochs · §12.4)
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                  {COSMIC_TIMELINE_EPOCHS.map((ep) => (
                    <div key={ep.id} className="border-b border-slate-800/70 pb-1 last:border-b-0">
                      <div className="flex justify-between gap-2 text-[10px]">
                        <span className="font-medium text-slate-200">{ep.name}</span>
                        <span className="font-mono text-[9px] text-amber-300">
                          {ep.timeContext} · {ep.redshiftRange}
                        </span>
                      </div>
                      <div className="text-[9.5px] text-slate-400">{ep.physicalEvent}</div>
                    </div>
                  ))}
                </div>
                <div className="border-t border-slate-800 pt-1 text-[9px] text-slate-500">
                  User Time Modes (§19.4): {USER_TIME_MODES.map((m) => m.label).join(' · ')}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── BLACKBODY SPECTRUM / WIEN'S LAW ─── */}
        {mode === 'spectrum' && (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                Planck Blackbody & Wien’s Law
              </span>
              <span className="flex items-center gap-1.5 font-mono text-[11px] text-slate-200">
                <span className="inline-block h-2.5 w-2.5 rounded-sm border border-slate-600" style={{ backgroundColor: bbHex }} />
                {Math.round(activeTempK).toLocaleString()} K
              </span>
            </div>

            <div className="rounded border border-slate-800 bg-[#060912] p-2">
              <svg viewBox="0 0 400 185" className="h-[175px] w-full">
                <defs>
                  <linearGradient id="visSpectrum" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#6d28d9" />
                    <stop offset="18%" stopColor="#2563eb" />
                    <stop offset="38%" stopColor="#06b6d4" />
                    <stop offset="56%" stopColor="#22c55e" />
                    <stop offset="72%" stopColor="#eab308" />
                    <stop offset="86%" stopColor="#f97316" />
                    <stop offset="100%" stopColor="#dc2626" />
                  </linearGradient>
                </defs>
                {/* Visible 380-750 nm band */}
                {(() => {
                  const x = (nm: number) => 32 + ((nm - 100) / 1700) * 356;
                  const x1 = x(380);
                  const x2 = x(750);
                  const peakX = x(Math.max(100, Math.min(1800, peakNm)));
                  const pathD = spectrumCurve
                    .map((pt, i) => {
                      const px = x(pt.nm);
                      const py = 152 - pt.value * 126;
                      return `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <>
                      <rect x={x1} y={20} width={x2 - x1} height={132} fill="url(#visSpectrum)" opacity={0.18} />
                      <line x1={32} y1={152} x2={388} y2={152} stroke="#334155" strokeWidth={1} />
                      <path d={`${pathD} L 388 152 L 32 152 Z`} fill={bbHex} opacity={0.14} />
                      <path d={pathD} fill="none" stroke={bbHex} strokeWidth={2} />
                      <line x1={peakX} y1={22} x2={peakX} y2={152} stroke="#e2e8f0" strokeWidth={1} strokeDasharray="3,3" opacity={0.7} />
                      <text x={Math.min(350, Math.max(66, peakX))} y={16} fill="#f8fafc" fontSize="8.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                        λ_max = {peakNm < 10000 ? `${Math.round(peakNm)} nm` : `${(peakNm / 1000).toFixed(1)} µm`}
                      </text>
                      {[200, 500, 800, 1100, 1400, 1700].map((nm) => (
                        <text key={nm} x={x(nm)} y={166} fill="#64748b" fontSize="8" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                          {nm} nm
                        </text>
                      ))}
                      <text x={(x1 + x2) / 2} y={146} fill="#cbd5e1" fontSize="7.5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" opacity={0.7}>
                        VISIBLE
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-slate-400">Surface Temperature (K)</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedStar && customTempK === null ? `${selectedStar.name} (${selectedStar.tempK} K)` : `${Math.round(activeTempK)} K`}
                </span>
              </div>
              <input
                type="range"
                min={2000}
                max={30000}
                step={100}
                value={activeTempK}
                onChange={(e) => setCustomTempK(Number(e.target.value))}
                className="orrery-slider w-full"
              />
              <div className="mt-2 flex flex-wrap gap-1">
                {[
                  { label: 'Betelgeuse 3600K', t: 3600 },
                  { label: 'Sol 5778K', t: 5778 },
                  { label: 'Vega 9602K', t: 9602 },
                  { label: 'Sirius B 25200K', t: 25200 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setCustomTempK(preset.t)}
                    className="rounded border border-slate-700/70 bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-mono text-slate-300 hover:border-sky-500/50 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-between border-t border-slate-800 pt-2 text-[11px] font-mono text-slate-300">
              <span>Wien peak: {peakNm.toFixed(0)} nm ({peakNm < 380 ? 'UV' : peakNm <= 750 ? 'Visible' : 'Infrared'})</span>
              <span>λ_max · T = 2.898×10⁶ nm·K</span>
            </div>
          </div>
        )}

        {/* ─── SATELLITE GROUND TRACK ─── */}
        {mode === 'ground-track' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                Live SGP4 Ground Track
              </span>
              <select
                value={activeSat?.noradId ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setTrackSatId(id);
                  onFlyToSatellite(id);
                }}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                {satellites.slice(0, 16).map((s) => (
                  <option key={s.noradId} value={s.noradId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded border border-slate-800 bg-[#050a14] p-1.5">
              <svg viewBox="0 0 420 210" className="h-[202px] w-full">
                {/* Graticule */}
                {[-120, -60, 0, 60, 120].map((lon) => {
                  const [x] = lonLatToSvg(lon, 0, 420, 210);
                  return <line key={lon} x1={x} y1={0} x2={x} y2={210} stroke="#162238" strokeWidth={0.7} />;
                })}
                {[-60, -30, 0, 30, 60].map((lat) => {
                  const [, y] = lonLatToSvg(0, lat, 420, 210);
                  return <line key={lat} x1={0} y1={y} x2={420} y2={y} stroke={lat === 0 ? '#294066' : '#162238'} strokeWidth={lat === 0 ? 1 : 0.7} />;
                })}
                {/* Continents */}
                {CONTINENT_POLYGONS.map((poly, idx) => (
                  <polygon
                    key={idx}
                    points={poly.map(([lo, la]) => lonLatToSvg(lo, la, 420, 210).join(',')).join(' ')}
                    fill="#142336"
                    stroke="#284161"
                    strokeWidth={0.8}
                  />
                ))}
                {/* Orbit track segments */}
                {groundTrackSegments.map((seg, i) => (
                  <polyline
                    key={i}
                    points={seg.map(([lo, la]) => lonLatToSvg(lo, la, 420, 210).join(',')).join(' ')}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                    strokeOpacity={0.88}
                  />
                ))}
                {/* Active sub-satellite point */}
                {activeSatPoint && (() => {
                  const [sx, sy] = lonLatToSvg(activeSatPoint.lonDeg, activeSatPoint.latDeg, 420, 210);
                  return (
                    <g>
                      <circle cx={sx} cy={sy} r={14} fill="none" stroke="#38bdf8" strokeWidth={0.8} strokeDasharray="3,2" opacity={0.6} />
                      <circle cx={sx} cy={sy} r={4} fill="#fde047" stroke="#05070e" strokeWidth={1.1} />
                    </g>
                  );
                })()}
              </svg>
            </div>

            {activeSat && activeSatPoint && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-slate-800 pt-2 text-[11px] font-mono tabular-nums text-slate-200">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-400">Lat / Lon</span>
                  <span>{activeSatPoint.latDeg.toFixed(2)}°, {activeSatPoint.lonDeg.toFixed(2)}°</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-400">Altitude</span>
                  <span>{Math.round(activeSatPoint.altKm)} km</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-400">Speed</span>
                  <span>{activeSatPoint.speedKms.toFixed(2)} km/s</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-400">Illumination</span>
                  <span className={activeSatPoint.inSunlight ? 'text-amber-300' : 'text-indigo-300'}>
                    {activeSatPoint.inSunlight ? 'Sunlit' : 'Earth Shadow'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── GRAVITY WELLS & ESCAPE VELOCITY ─── */}
        {mode === 'gravity' && (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                Gravitational Wells & Escape Speed
              </span>
              <span className="font-mono text-[10px] text-slate-400">v_esc = √(2GM / r)</span>
            </div>

            <div className="rounded border border-slate-800 bg-[#060912] p-2">
              <svg viewBox="0 0 400 175" className="h-[168px] w-full">
                {GRAVITY_BODIES.slice(0, 5).map((b, idx) => {
                  const yBase = 26;
                  const depth = Math.min(130, 14 + Math.pow(b.escapeKms / 617.7, 0.36) * 116);
                  const wHalf = 34 + idx * 24;
                  const pathD = `M ${200 - wHalf * 1.4} ${yBase} Q ${200 - wHalf * 0.4} ${yBase + depth * 0.2}, ${200} ${yBase + depth} Q ${200 + wHalf * 0.4} ${yBase + depth * 0.2}, ${200 + wHalf * 1.4} ${yBase}`;
                  return (
                    <path key={b.id} d={pathD} fill="none" stroke={b.color} strokeWidth={1.6} opacity={0.85} />
                  );
                })}
                <line x1={20} y1={26} x2={380} y2={26} stroke="#334155" strokeWidth={0.8} strokeDasharray="3,3" />
                <text x={200} y={18} fill="#64748b" fontSize="8" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                  Flat Spacetime Reference (Φ = 0)
                </text>
                <text x={200} y={165} fill="#94a3b8" fontSize="8" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                  Relative Potential Depth (Normalized Escape Energy)
                </text>
              </svg>
            </div>

            <div className="divide-y divide-slate-800/80 text-[11px]">
              {GRAVITY_BODIES.map((b) => (
                <div key={b.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 py-1.5 font-mono tabular-nums">
                  <span className="flex items-center gap-2 font-sans text-slate-200">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} />
                    {b.name}
                  </span>
                  <span className="text-slate-400">
                    {b.gSurface >= 1000 ? `${b.gSurface.toExponential(1)}` : b.gSurface.toFixed(2)} m/s²
                  </span>
                  <span className="w-24 text-right text-sky-300">
                    {b.escapeKms >= 299000 ? '≈ c (Horizon)' : `${b.escapeKms.toLocaleString()} km/s`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
