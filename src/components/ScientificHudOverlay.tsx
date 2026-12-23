/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Compass, Gauge, Layers, Info, ChevronDown, ChevronUp } from 'lucide-react';
import type { CosmicScaleRegime } from '../types/universe';
import type { OrbitScaleMode } from '../data/starSystems';
import { COSMIC_REGIMES } from '../simulation/astrophysics';

interface ScientificHudOverlayProps {
  scaleExponent: number;
  regime: CosmicScaleRegime;
  scaleMode: OrbitScaleMode;
  epochJd: number;
  isPlaying: boolean;
  hudOpacity: number;
  onHudOpacityChange: (val: number) => void;
  layerBarCollapsed?: boolean;
}

interface FrameSpec {
  frame: string;
  epoch: string;
  timeMode: string;
  origin: string;
  scaleBarLabel: string;
  scaleBarWidthPx: number;
  subtext: string;
}

function getRegimeFrameSpec(regime: CosmicScaleRegime, exponent: number, scaleMode: OrbitScaleMode): FrameSpec {
  switch (regime) {
    case 'surface-probe':
      return {
        frame: 'Spacecraft Body-Fixed Frame',
        epoch: 'Mission Ephemeris',
        timeMode: 'UTC Ground / Spacecraft Clock',
        origin: 'Spacecraft Center of Mass',
        scaleBarLabel: '10 meters',
        scaleBarWidthPx: 64,
        subtext: 'High-Fidelity Space Hardware Gallery',
      };
    case 'karman-atmosphere':
      return {
        frame: 'ITRF2020 / WGS84 Ellipsoid',
        epoch: 'Realtime Earth-Fixed',
        timeMode: 'UTC Civil Time',
        origin: 'Earth Geocentre (0, 0, 0)',
        scaleBarLabel: '1,000 km',
        scaleBarWidthPx: 72,
        subtext: 'Solid Earth Interior & Atmospheric Strata',
      };
    case 'earth-orbit':
      return {
        frame: 'GCRS (Geocentric Relativistic)',
        epoch: 'J2000.0 / Live SGP4',
        timeMode: 'UTC / Ephemeris Now',
        origin: 'Earth Center of Mass',
        scaleBarLabel: '10,000 km',
        scaleBarWidthPx: 80,
        subtext: 'LEO Satellites & Van Allen Magnetosphere',
      };
    case 'cislunar':
      return {
        frame: 'Earth-Moon Barycentric (GCRS/ICRF)',
        epoch: 'Instantaneous Ephemeris',
        timeMode: 'TDB Ephemeris Time',
        origin: 'Earth-Moon Barycentre',
        scaleBarLabel: '100,000 km (~0.26 LD)',
        scaleBarWidthPx: 88,
        subtext: 'Cislunar Orbit & Earth-Moon L1/L2',
      };
    case 'inner-sol':
    case 'solar-system': {
      const isCompressed = scaleMode === 'orrery';
      return {
        frame: 'Heliocentric Ecliptic (BCRS)',
        epoch: 'JPL DE440 / Current TDB',
        timeMode: 'TDB Ephemeris Time',
        origin: 'Solar System Barycentre / Sun',
        scaleBarLabel: isCompressed ? '1.0 AU (Orrery Vis)' : '1.0 AU (149.6M km)',
        scaleBarWidthPx: isCompressed ? 64 : 96,
        subtext: isCompressed ? 'Compressed Orrery View · Orbits Visible' : 'Physical 1:1 Astronomical Metric',
      };
    }
    case 'kuiper-heliopause':
      return {
        frame: 'Heliocentric Ecliptic · BCRS',
        epoch: 'IAU MPC / JPL SBDB',
        timeMode: 'TDB Ephemeris Time',
        origin: 'Sun',
        scaleBarLabel: '10 AU (1.5 Billion km)',
        scaleBarWidthPx: 78,
        subtext: 'Trans-Neptunian Belt & Heliopause',
      };
    case 'oort-cloud':
      return {
        frame: 'ICRS Heliocentric',
        epoch: 'Dynamical Inferred',
        timeMode: 'TDB / Statistical Model',
        origin: 'Sun',
        scaleBarLabel: '10,000 AU (~0.16 ly)',
        scaleBarWidthPx: 84,
        subtext: 'Inferred Cometary Reservoir (Modelled)',
      };
    case 'other-star-systems':
      return {
        frame: 'Host Star Barycentric (ICRS)',
        epoch: 'Exoplanet Archive Discovery Epoch',
        timeMode: 'Keplerian / N-Body Solution',
        origin: 'Exoplanet Host Star',
        scaleBarLabel: '1.0 AU Equivalent',
        scaleBarWidthPx: 80,
        subtext: 'Confirmed Multi-Planet Exoplanetary Systems',
      };
    case 'interstellar':
      return {
        frame: 'ICRS / Gaia DR4 Astrometry',
        epoch: 'J2017.5 Barycentric',
        timeMode: 'Propagated Proper Motion',
        origin: 'Solar System Barycentre',
        scaleBarLabel: '5.0 Light-Years (1.53 pc)',
        scaleBarWidthPx: 92,
        subtext: 'Nearest Stellar Neighborhood & Exoplanets',
      };
    case 'stellar-nurseries':
      return {
        frame: 'Galactic Frame / Multiwavelength',
        epoch: 'Current Epoch',
        timeMode: 'Observed Emission Volumes',
        origin: 'Local Standard of Rest',
        scaleBarLabel: '50 Light-Years (15.3 pc)',
        scaleBarWidthPx: 82,
        subtext: 'Sculpted 3D Nebulae & H II Star-Forming Regions',
      };
    case 'compact-objects':
      return {
        frame: 'ICRS Galactic Equatorial',
        epoch: 'Time-Domain Event Epoch',
        timeMode: 'Observer Event Time (LIGO/IceCube)',
        origin: 'Galactic Center (Sgr A*)',
        scaleBarLabel: '1,000 Light-Years (306 pc)',
        scaleBarWidthPx: 86,
        subtext: 'Relativistic Compact Objects & GW Localizations',
      };
    case 'unexplained-anomalies':
      return {
        frame: 'Hypothetical / Metric Reference',
        epoch: 'Theoretical Model Reference',
        timeMode: 'Coordinate Time',
        origin: 'Metric Singularity / Throat',
        scaleBarLabel: '100 Astronomical Units',
        scaleBarWidthPx: 76,
        subtext: 'Theoretical & Candidate Astrophysical Physics',
      };
    case 'galactic':
      return {
        frame: 'Galactic Coordinates (l, b, R_gc)',
        epoch: 'J2000.0 IAU Convention',
        timeMode: 'Mean Galactic Rotation (~230 Myr)',
        origin: 'Sagittarius A* (R_0 = 8.2 kpc)',
        scaleBarLabel: '20,000 Light-Years (6.1 kpc)',
        scaleBarWidthPx: 90,
        subtext: 'Barred Spiral Disk, Bulge & Halo',
      };
    case 'local-group-galaxies':
      return {
        frame: 'Local Group Barycentric',
        epoch: 'Cosmic Lookback Epoch',
        timeMode: 'Past Light Cone (Lookback)',
        origin: 'Milky Way - M31 Barycentre',
        scaleBarLabel: '1.0 Megaparsec (3.26 Mly)',
        scaleBarWidthPx: 84,
        subtext: 'Gravitationally Bound Local Galaxy Group',
      };
    case 'galaxy-clusters':
    case 'cosmic-web':
      return {
        frame: 'Comoving ΛCDM (h = 0.674)',
        epoch: 'z ~ 0.01 - 0.1 Redshift Survey',
        timeMode: 'Observed Past Light Cone',
        origin: 'Local Sheet / CMB Frame',
        scaleBarLabel: '50 Megaparsecs (163 Mly)',
        scaleBarWidthPx: 92,
        subtext: 'SDSS/DESI Density Filaments & Voids',
      };
    case 'observable-horizon':
    default:
      return {
        frame: 'Cosmological Comoving (z ~ 1100 to 0)',
        epoch: 'Planck 2018 Base ΛCDM',
        timeMode: 'T = 13.8 Gyr Cosmic Time',
        origin: 'Observer Past Light Cone',
        scaleBarLabel: '10 Gly Comoving Radius',
        scaleBarWidthPx: 96,
        subtext: 'Observable Horizon (~46 Gly Radius)',
      };
  }
}

export function ScientificHudOverlay({
  scaleExponent,
  regime,
  scaleMode,
  hudOpacity,
  onHudOpacityChange,
  layerBarCollapsed = false,
}: ScientificHudOverlayProps) {
  const [expanded, setExpanded] = useState<boolean>(false);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(false);
  const spec = getRegimeFrameSpec(regime, scaleExponent, scaleMode);
  const regimeInfo = COSMIC_REGIMES.find((r) => r.id === regime);
  const clampedOpacity = Math.max(0.15, Math.min(1, hudOpacity));

  const topClass = layerBarCollapsed ? 'top-[3.4rem] md:top-[3.5rem]' : 'top-[5.35rem] md:top-[3.5rem]';

  if (hudCollapsed) {
    return (
      <div
        className={`absolute right-2.5 sm:right-3 ${topClass} z-20 pointer-events-auto select-none`}
        role="region"
        aria-label="Scientific Scale & Coordinate HUD (collapsed)"
      >
        <button
          type="button"
          onClick={() => setHudCollapsed(false)}
          data-testid="btn-toggle-scale-hud"
          aria-label="Show scale calibration HUD"
          title="Show Scale Calibration HUD"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-[#080d1a]/95 text-slate-300 shadow-lg hover:border-cyan-400/60 hover:text-cyan-200 transition-colors cursor-pointer"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`absolute right-2.5 sm:right-3 ${topClass} z-20 pointer-events-auto w-[264px] sm:w-[296px] select-none`}
      role="region"
      aria-label="Scientific Scale & Coordinate HUD"
      data-testid="scale-calibration-hud"
      style={{ opacity: clampedOpacity }}
    >
      {/* HUD Container: solid slate-950 to avoid any software-GL backdrop filter perf degradation */}
      <div className="rounded-lg border border-slate-800 bg-[#080d1a]/95 text-slate-200 shadow-xl overflow-hidden">
        {/* Top Line: HUD Opacity Slider + Disclosure Toggle + Collapse Button */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-800/80 bg-slate-900/60">
          <div className="flex items-center gap-1.5 min-w-0 flex-1" title="Scale Calibration HUD Opacity">
            <Compass className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <input
              type="range"
              min="0.15"
              max="1.0"
              step="0.05"
              value={clampedOpacity}
              onChange={(e) => onHudOpacityChange(parseFloat(e.target.value))}
              aria-label="Scale Calibration HUD opacity"
              data-testid="scale-hud-opacity-slider"
              className="orrery-slider flex-1 min-w-[60px] max-w-[110px]"
            />
            <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0 w-[26px] text-right">
              {Math.round(clampedOpacity * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-cyan-300 transition-colors px-1 py-0.5 rounded cursor-pointer"
              aria-label={expanded ? 'Collapse HUD details' : 'Expand scientific disclosures'}
              title="PDF §18/19 coordinate & frame disclosures"
            >
              <span className="font-mono text-[9px]">§18/19</span>
              {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => setHudCollapsed(true)}
              data-testid="btn-toggle-scale-hud"
              aria-label="Collapse scale calibration HUD"
              title="Collapse Scale Calibration HUD"
              className="flex h-5 w-5 items-center justify-center rounded border border-slate-700/70 bg-slate-900/70 text-slate-400 hover:border-cyan-400/50 hover:text-cyan-200 transition-colors cursor-pointer"
            >
              <ChevronUp className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Active Regime Subtitle Line */}
        <div className="px-2.5 pt-1.5 flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-semibold text-slate-100 truncate">
            {regimeInfo?.label || 'Scientific Calibration'}
          </span>
        </div>

        {/* Dynamic Calibrated Scale Bar */}
        <div className="px-2.5 pt-2 pb-1.5">
          <div className="flex items-baseline justify-between gap-2 mb-1">
            <span className="text-[9.5px] uppercase tracking-wider text-slate-400 font-mono shrink-0">
              Scale Calibration
            </span>
            <span className="text-[10.5px] font-mono font-medium text-cyan-300 truncate text-right">
              {spec.scaleBarLabel}
            </span>
          </div>

          {/* Physical Metric Scale Ruler */}
          <div className="relative h-2.5 flex items-center">
            {/* Horizontal Bar */}
            <div
              className="h-1 bg-gradient-to-r from-cyan-500 via-sky-400 to-indigo-400 rounded-sm relative"
              style={{ width: `${spec.scaleBarWidthPx}px` }}
            >
              {/* Left & Right End Ticks */}
              <div className="absolute left-0 -top-1 w-[2px] h-3 bg-cyan-300 rounded-full" />
              <div className="absolute right-0 -top-1 w-[2px] h-3 bg-indigo-300 rounded-full" />
              {/* Center Sub-Tick */}
              <div className="absolute left-1/2 -top-0.5 w-[1px] h-2 bg-sky-200/60 -translate-x-1/2" />
            </div>
            {/* Trailing Dashed Reference Guide */}
            <div className="flex-1 ml-2 border-b border-dashed border-slate-700/60 h-0" />
          </div>

          <div className="text-[9.5px] text-slate-400 truncate mt-0.5 font-mono">
            {spec.subtext}
          </div>
        </div>

        {/* Collapsible Deep Disclosures Strip (PDF §16, §18.3, §19.4) */}
        {expanded && (
          <div className="px-2.5 py-2 border-t border-slate-800/80 bg-slate-950/80 space-y-1.5 text-[10px] font-mono">
            {/* Coordinate Frame */}
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500 shrink-0">Frame:</span>
              <span className="text-right text-slate-300 truncate font-semibold">
                {spec.frame}
              </span>
            </div>

            {/* Reference Origin */}
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500 shrink-0">Origin:</span>
              <span className="text-right text-slate-300 truncate">
                {spec.origin}
              </span>
            </div>

            {/* Time Mode & Epoch */}
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500 shrink-0">Time Mode:</span>
              <span className="text-right text-amber-300/90 truncate">
                {spec.timeMode}
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500 shrink-0">Epoch Standard:</span>
              <span className="text-right text-slate-400 truncate">
                {spec.epoch}
              </span>
            </div>

            {/* Scale Management Mode Disclosure */}
            <div className="pt-1 border-t border-slate-800/60 flex items-center justify-between text-[9px]">
              <span className="text-slate-500">Geometry:</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                  scaleMode === 'true'
                    ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                    : scaleMode === 'log'
                    ? 'bg-purple-950 text-purple-300 border border-purple-800'
                    : 'bg-amber-950 text-amber-300 border border-amber-800'
                }`}
              >
                {scaleMode === 'true'
                  ? 'Physical 1:1 Metric'
                  : scaleMode === 'log'
                  ? 'Logarithmic Transform'
                  : 'Orrery Compressed · Not to Scale'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
