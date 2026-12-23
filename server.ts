import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// ─── Strict Outbound Host Allowlist (HTTPS only) ────────────────────────────

const ALLOWED_HOSTS = new Set([
  'celestrak.org',
  'ssd.jpl.nasa.gov',
  'ssd-api.jpl.nasa.gov',
  'exoplanetarchive.ipac.caltech.edu',
  'gea.esac.esa.int',
  'services.swpc.noaa.gov',
  'simbad.cds.unistra.fr',
  'simbad.cfa.harvard.edu',
  'images-api.nasa.gov',
]);

async function safeExternalFetch(rawUrl: string, timeoutMs = 10000): Promise<Response> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked disallowed upstream host');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(parsed.toString(), {
      signal: ctrl.signal,
      headers: {
        'User-Agent': '3DUniverseObservatory/2.0',
        Accept: 'application/json, text/plain, */*',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

// ─── Bounded TTL Memory Cache ───────────────────────────────────────────────

interface CacheEntry {
  expiresAt: number;
  payload: unknown;
}

const MAX_CACHE_ENTRIES = 160;
const cache = new Map<string, CacheEntry>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.payload as T;
}

function setCached(key: string, payload: unknown, ttlMs: number): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

// ─── Lightweight Per-IP Rate Limiter ────────────────────────────────────────

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const ip = req.ip || 'local';
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 60_000 };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > 180) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment.' });
    return;
  }
  next();
}

function sanitizeQuery(raw: unknown, maxLen = 48): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^\w\s.+\-*/()]/g, '').trim().slice(0, maxLen);
}

// Parse CelesTrak 3LE text cleanly into structured records
function parseTleText(text: string, group: string, limit = 120) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i + 2 < lines.length && out.length < limit; i++) {
    const nameLine = lines[i];
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (l1.startsWith('1 ') && l2.startsWith('2 ')) {
      const noradId = parseInt(l1.slice(2, 7).trim(), 10);
      if (Number.isFinite(noradId)) {
        const meanMotion = parseFloat(l2.slice(52, 63).trim());
        out.push({
          name: nameLine.trim(),
          noradId,
          line1: l1,
          line2: l2,
          group,
          inclinationDeg: parseFloat(l2.slice(8, 16).trim()) || undefined,
          periodMinutes: Number.isFinite(meanMotion) && meanMotion > 0 ? 1440 / meanMotion : undefined,
          source: 'celestrak-live',
        });
      }
      i += 2;
    }
  }
  return out;
}

// Parse JPL Horizons VECTORS text block ($$SOE ... $$EOE)
function parseHorizonsVectors(text: string) {
  const soeIdx = text.indexOf('$$SOE');
  const eoeIdx = text.indexOf('$$EOE');
  if (soeIdx === -1 || eoeIdx === -1 || eoeIdx <= soeIdx) return null;
  const block = text.slice(soeIdx + 5, eoeIdx);
  const matchVal = (label: string) => {
    const re = new RegExp(`${label}\\s*=\\s*([+\\-]?\\d+(?:\\.\\d+)?(?:E[+\\-]?\\d+)?)`, 'i');
    const m = block.match(re);
    return m ? parseFloat(m[1]) : NaN;
  };
  const xKm = matchVal('X');
  const yKm = matchVal('Y');
  const zKm = matchVal('Z');
  const vxKmS = matchVal('VX');
  const vyKmS = matchVal('VY');
  const vzKmS = matchVal('VZ');
  if ([xKm, yKm, zKm, vxKmS, vyKmS, vzKmS].some((n) => !Number.isFinite(n))) return null;

  const AU_KM = 149597870.7;
  // Standard ecliptic (X, Y, Z) -> Three.js Y-up (X, Z, -Y)
  const xAu = xKm / AU_KM;
  const yAu = zKm / AU_KM;
  const zAu = -yKm / AU_KM;
  const distanceAu = Math.hypot(xAu, yAu, zAu);
  const speedKms = Math.hypot(vxKmS, vyKmS, vzKmS);
  const secToDay = 86400 / AU_KM;
  return {
    xAu,
    yAu,
    zAu,
    vxAuDay: vxKmS * secToDay,
    vyAuDay: vzKmS * secToDay,
    vzAuDay: -vyKmS * secToDay,
    distanceAu,
    speedKms,
  };
}

function xrayFluxToClass(flux: number | null): string {
  if (!flux || !Number.isFinite(flux) || flux <= 0) return 'Quiet';
  if (flux >= 1e-4) return `X${(flux / 1e-4).toFixed(1)}`;
  if (flux >= 1e-5) return `M${(flux / 1e-5).toFixed(1)}`;
  if (flux >= 1e-6) return `C${(flux / 1e-6).toFixed(1)}`;
  if (flux >= 1e-7) return `B${(flux / 1e-7).toFixed(1)}`;
  return `A${(flux / 1e-8).toFixed(1)}`;
}

// ─── Express App ────────────────────────────────────────────────────────────

const app = express();
app.disable('x-powered-by');
app.use('/api/astro', rateLimit);

app.get('/api/astro/health', (_req, res) => {
  res.json({ ok: true, version: '2.0', cacheEntries: cache.size });
});

// 1. Live CelesTrak Satellites (up to 450 per group; supports stations, starlink, geo, science, weather, gps-ops, visual, active)
const ALLOWED_SAT_GROUPS = new Set([
  'stations',
  'starlink',
  'geo',
  'visual',
  'weather',
  'science',
  'gps-ops',
  'active',
]);

app.get('/api/astro/satellites', async (req, res) => {
  const rawGroup = typeof req.query.group === 'string' ? req.query.group : 'stations';
  const group = ALLOWED_SAT_GROUPS.has(rawGroup) ? rawGroup : 'stations';
  const defaultLimit = group === 'starlink' ? 600 : group === 'active' ? 900 : group === 'geo' ? 240 : 120;
  const limit = Math.max(1, Math.min(1200, Number(req.query.limit) || defaultLimit));
  const rawCacheKey = `sat-raw:${group}`;

  const cached = getCached<{
    source: string;
    group: string;
    records: unknown[];
    fetchedAt: string;
  }>(rawCacheKey);
  if (cached) {
    const sliced = cached.records.slice(0, limit);
    res.json({
      source: cached.source,
      group,
      count: sliced.length,
      records: sliced,
      fetchedAt: cached.fetchedAt,
      cached: true,
    });
    return;
  }

  try {
    const upstream = await safeExternalFetch(
      `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=tle`,
      12000,
    );
    if (!upstream.ok) throw new Error(`CelesTrak HTTP ${upstream.status}`);
    const text = await upstream.text();
    const allRecords = parseTleText(text, group, 1200);
    const fetchedAt = new Date().toISOString();
    if (allRecords.length > 0) {
      setCached(rawCacheKey, { source: 'celestrak-live', group, records: allRecords, fetchedAt }, 4 * 60 * 60 * 1000);
    }
    const sliced = allRecords.slice(0, limit);
    res.json({
      source: 'celestrak-live',
      group,
      count: sliced.length,
      records: sliced,
      fetchedAt,
      cached: false,
    });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      group,
      count: 0,
      records: [],
      error: err instanceof Error ? err.message : 'Unable to reach CelesTrak',
    });
  }
});

// 2. Live NASA JPL Horizons State Vectors (Planets, Moon, Pluto, Deep-Space Probes)
const ALLOWED_HORIZONS_TARGETS = new Map<string, { name: string; center?: string }>([
  ['199', { name: 'Mercury' }],
  ['299', { name: 'Venus' }],
  ['399', { name: 'Earth' }],
  ['301', { name: 'Moon', center: '500@399' }],
  ['499', { name: 'Mars' }],
  ['599', { name: 'Jupiter' }],
  ['699', { name: 'Saturn' }],
  ['799', { name: 'Uranus' }],
  ['899', { name: 'Neptune' }],
  ['999', { name: 'Pluto' }],
  ['-31', { name: 'Voyager 1' }],
  ['-32', { name: 'Voyager 2' }],
  ['-170', { name: 'James Webb Space Telescope' }],
  ['-98', { name: 'New Horizons' }],
  ['-96', { name: 'Parker Solar Probe' }],
  ['-125544', { name: 'International Space Station', center: '500@399' }],
]);

async function fetchSingleHorizons(target: string) {
  const meta = ALLOWED_HORIZONS_TARGETS.get(target);
  if (!meta) return null;
  const now = new Date();
  const stop = new Date(now.getTime() + 60 * 60 * 1000);
  const startIso = now.toISOString().slice(0, 16);
  const stopIso = stop.toISOString().slice(0, 16);
  const cacheKey = `horizons:${target}:${startIso.slice(0, 13)}`;

  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) return { ...cached, cached: true };

  const qs = new URLSearchParams({
    format: 'json',
    COMMAND: `'${target}'`,
    OBJ_DATA: 'NO',
    MAKE_EPHEM: 'YES',
    EPHEM_TYPE: 'VECTORS',
    CENTER: `'${meta.center || '500@10'}'`,
    START_TIME: `'${startIso}'`,
    STOP_TIME: `'${stopIso}'`,
    STEP_SIZE: "'1h'",
    OUT_UNITS: "'KM-S'",
    REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'J2000',
  });
  const upstream = await safeExternalFetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`, 9500);
  if (!upstream.ok) throw new Error(`Horizons HTTP ${upstream.status}`);
  const data = (await upstream.json()) as { result?: string };
  const parsed = data.result ? parseHorizonsVectors(data.result) : null;
  if (!parsed) throw new Error('Horizons vector parse returned empty');
  const payload = {
    id: target,
    name: meta.name,
    horizonsCommand: target,
    ...parsed,
    epochUtc: now.toISOString(),
    source: 'horizons-live',
  };
  setCached(cacheKey, payload, 6 * 60 * 60 * 1000);
  return { ...payload, cached: false };
}

app.get('/api/astro/horizons', async (req, res) => {
  const target = typeof req.query.target === 'string' ? req.query.target.trim() : '';
  if (!ALLOWED_HORIZONS_TARGETS.has(target)) {
    res.status(400).json({ error: 'Unsupported Horizons identifier' });
    return;
  }
  try {
    const result = await fetchSingleHorizons(target);
    res.json(result);
  } catch (err) {
    const meta = ALLOWED_HORIZONS_TARGETS.get(target);
    res.status(200).json({
      id: target,
      name: meta?.name || target,
      source: 'fallback',
      error: err instanceof Error ? err.message : 'Unable to reach JPL Horizons',
    });
  }
});

// Batch Horizons endpoint for planets + Moon + deep-space probes
app.get('/api/astro/horizons-batch', async (_req, res) => {
  const cacheKey = `horizons-batch:${new Date().toISOString().slice(0, 13)}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }
  const targets = ['-31', '-32', '-170', '-98', '-96', '301', '199', '299', '399', '499', '599', '699', '799', '899', '999'];
  const vectors: Record<string, unknown> = {};
  let liveCount = 0;

  for (let i = 0; i < targets.length; i += 2) {
    const chunk = targets.slice(i, i + 2);
    const settled = await Promise.allSettled(chunk.map((t) => fetchSingleHorizons(t)));
    settled.forEach((s, idx) => {
      if (s.status === 'fulfilled' && s.value) {
        vectors[chunk[idx]] = s.value;
        liveCount += 1;
      }
    });
    if (i + 2 < targets.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  const payload = {
    source: liveCount > 0 ? 'horizons-live' : 'fallback',
    liveCount,
    totalRequested: targets.length,
    vectors,
    fetchedAt: new Date().toISOString(),
  };
  if (liveCount >= 8) setCached(cacheKey, payload, 4 * 60 * 60 * 1000);
  res.json({ ...payload, cached: false });
});

// 3. Live NOAA SWPC Space Weather (solar wind, IMF Bz, Kp index, X-ray flares, storm scales — keyless!)
app.get('/api/astro/space-weather', async (_req, res) => {
  const cacheKey = 'noaa-space-weather';
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }
  try {
    const [windR, magR, kpR, scalesR, xrayR] = await Promise.allSettled([
      safeExternalFetch('https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json', 6500).then((r) => r.json()),
      safeExternalFetch('https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json', 6500).then((r) => r.json()),
      safeExternalFetch('https://services.swpc.noaa.gov/products/summary/planetary-k-index.json', 6500).then((r) => r.json()),
      safeExternalFetch('https://services.swpc.noaa.gov/products/noaa-scales.json', 6500).then((r) => r.json()),
      safeExternalFetch('https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json', 7000).then((r) => r.json()),
    ]);

    const windData = windR.status === 'fulfilled' ? (windR.value as { WindSpeed?: string | number }) : null;
    const magData = magR.status === 'fulfilled' ? (magR.value as { Bz?: string | number }) : null;
    const kpRaw = kpR.status === 'fulfilled' ? kpR.value : null;
    const scales = scalesR.status === 'fulfilled' ? (scalesR.value as Record<string, { G?: { Scale?: string }; R?: { Scale?: string }; S?: { Scale?: string } }>) : null;
    const xrayList = xrayR.status === 'fulfilled' && Array.isArray(xrayR.value) ? (xrayR.value as Array<{ energy?: string; flux?: number }>) : [];

    const solarWindKms = Number(windData?.WindSpeed) || 412;
    const imfBzNt = Number.isFinite(Number(magData?.Bz)) ? Number(magData?.Bz) : -1.2;

    let kpIndex = 2.0;
    if (kpRaw && typeof kpRaw === 'object') {
      const kObj = kpRaw as Record<string, unknown>;
      const parsedKp = Number(kObj.kp_index ?? kObj.Kp ?? kObj.estimated_kp);
      if (Number.isFinite(parsedKp)) kpIndex = parsedKp;
    }

    const longXrays = xrayList.filter((x) => x.energy === '0.1-0.8nm' && Number.isFinite(x.flux));
    const latestFlux = longXrays.length > 0 ? Number(longXrays[longXrays.length - 1].flux) : null;

    const currentScale = scales?.['0'];
    const payload = {
      source: windData || magData || kpRaw ? 'noaa-live' : 'bundled-fallback',
      solarWindKms,
      imfBzNt,
      kpIndex,
      xrayFluxWm2: latestFlux,
      xrayClass: xrayFluxToClass(latestFlux),
      stormLevelG: Number(currentScale?.G?.Scale) || 0,
      radioBlackoutR: Number(currentScale?.R?.Scale) || 0,
      radiationS: Number(currentScale?.S?.Scale) || 0,
      updatedUtc: new Date().toISOString(),
    };
    setCached(cacheKey, payload, 5 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'bundled-fallback',
      solarWindKms: 418,
      imfBzNt: -1.4,
      kpIndex: 2.3,
      xrayFluxWm2: 2.4e-7,
      xrayClass: 'B2.4',
      stormLevelG: 0,
      radioBlackoutR: 0,
      radiationS: 0,
      updatedUtc: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'NOAA SWPC unreachable',
    });
  }
});

// 4. ESA Gaia DR3 Live Bright Star Catalog (real 3D RA, Dec, parallax -> light-years, G mag, BP-RP color)
app.get('/api/astro/gaia', async (req, res) => {
  const limit = Math.max(100, Math.min(2500, Number(req.query.limit) || 1800));
  const cacheKey = `gaia-dr3:${limit}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }

  try {
    const adql = `SELECT TOP ${limit} source_id, ra, dec, parallax, phot_g_mean_mag, bp_rp FROM gaiadr3.gaia_source WHERE phot_g_mean_mag < 6.8 AND parallax > 0.1 AND phot_g_mean_mag IS NOT NULL ORDER BY phot_g_mean_mag ASC`;
    const qs = new URLSearchParams({
      REQUEST: 'doQuery',
      LANG: 'ADQL',
      FORMAT: 'json',
      QUERY: adql,
    });
    const upstream = await safeExternalFetch(`https://gea.esac.esa.int/tap-server/tap/sync?${qs.toString()}`, 14000);
    if (!upstream.ok) throw new Error(`Gaia DR3 TAP HTTP ${upstream.status}`);
    const json = (await upstream.json()) as { data?: unknown[][] };
    const stars = (json.data || [])
      .map((row) => {
        const sourceId = String(row[0] ?? '');
        const raDeg = Number(row[1]);
        const decDeg = Number(row[2]);
        const parallaxMas = Number(row[3]);
        const gMag = Number(row[4]);
        const bpRp = row[5] !== null && Number.isFinite(Number(row[5])) ? Number(row[5]) : 0.7;
        if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg) || !Number.isFinite(parallaxMas) || parallaxMas <= 0) {
          return null;
        }
        // d (pc) = 1000 / parallax_mas, 1 pc = 3.26156 ly
        const distanceLy = Math.min(50000, (1000 / parallaxMas) * 3.26156);
        return { sourceId, raDeg, decDeg, distanceLy, gMag, bpRp };
      })
      .filter(Boolean);

    const payload = {
      source: 'gaia-dr3-live',
      totalCataloged: '1,811,709,771',
      count: stars.length,
      stars,
      fetchedAt: new Date().toISOString(),
    };
    if (stars.length > 0) setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      totalCataloged: '1,811,709,771',
      count: 0,
      stars: [],
      error: err instanceof Error ? err.message : 'Unable to reach ESA Gaia DR3',
    });
  }
});

// 5. NASA Exoplanet Archive Bulk Confirmed Exoplanets (~6,000+ pscomppars)
app.get('/api/astro/exoplanets-bulk', async (_req, res) => {
  const cacheKey = 'exoplanets-bulk-pscomppars';
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }

  try {
    const adql =
      'SELECT pl_name, hostname, ra, dec, sy_dist, pl_orbper, pl_rade, pl_bmasse, st_teff, discoverymethod, disc_year FROM pscomppars WHERE ra IS NOT NULL AND dec IS NOT NULL';
    const qs = new URLSearchParams({ query: adql, format: 'json' });
    const upstream = await safeExternalFetch(
      `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?${qs.toString()}`,
      15000,
    );
    if (!upstream.ok) throw new Error(`Exoplanet Archive HTTP ${upstream.status}`);
    const rows = (await upstream.json()) as Array<Record<string, unknown>>;

    const planets = rows.map((r) => {
      const distPc = Number(r.sy_dist);
      return {
        name: String(r.pl_name || ''),
        host: String(r.hostname || ''),
        raDeg: Number(r.ra) || 0,
        decDeg: Number(r.dec) || 0,
        distanceLy: Number.isFinite(distPc) && distPc > 0 ? distPc * 3.26156 : 1200,
        periodDays: Number.isFinite(Number(r.pl_orbper)) ? Number(r.pl_orbper) : undefined,
        radiusEarth: Number.isFinite(Number(r.pl_rade)) ? Number(r.pl_rade) : undefined,
        massEarth: Number.isFinite(Number(r.pl_bmasse)) ? Number(r.pl_bmasse) : undefined,
        starTempK: Number.isFinite(Number(r.st_teff)) ? Number(r.st_teff) : undefined,
        method: r.discoverymethod ? String(r.discoverymethod) : undefined,
        discYear: Number.isFinite(Number(r.disc_year)) ? Number(r.disc_year) : undefined,
      };
    });

    const payload = {
      source: 'nasa-exoplanet-archive-live',
      totalConfirmed: planets.length,
      planets,
      fetchedAt: new Date().toISOString(),
    };
    if (planets.length > 100) setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      totalConfirmed: 0,
      planets: [],
      error: err instanceof Error ? err.message : 'Unable to reach NASA Exoplanet Archive',
    });
  }
});

// 6. NASA JPL Small-Body Database Lookup (cached 24 hours)
app.get('/api/astro/sbdb', async (req, res) => {
  const q = sanitizeQuery(req.query.q, 32);
  if (!q || q.length < 2) {
    res.status(400).json({ error: 'Query must be at least 2 characters' });
    return;
  }
  const cacheKey = `sbdb:${q.toLowerCase()}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }
  try {
    const qs = new URLSearchParams({ sstr: q, 'phys-par': '1' });
    const upstream = await safeExternalFetch(`https://ssd-api.jpl.nasa.gov/sbdb.api?${qs.toString()}`, 7500);
    if (!upstream.ok) throw new Error(`SBDB HTTP ${upstream.status}`);
    const data = (await upstream.json()) as Record<string, unknown>;
    const payload = { source: 'jpl-sbdb-live', data };
    setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      data: null,
      error: err instanceof Error ? err.message : 'Unable to reach JPL SBDB',
    });
  }
});

// 7. NASA Exoplanet Archive Quick Search
app.get('/api/astro/exoplanets', async (req, res) => {
  const q = sanitizeQuery(req.query.q, 28);
  const safeFilter = q.replace(/'/g, '');
  const adql = safeFilter
    ? `SELECT TOP 15 pl_name, hostname, sy_dist, pl_orbper, pl_rade, pl_bmasse, pl_eqt, discoverymethod, disc_year, st_teff FROM pscomppars WHERE (UPPER(pl_name) LIKE UPPER('%${safeFilter}%') OR UPPER(hostname) LIKE UPPER('%${safeFilter}%')) ORDER BY disc_year DESC`
    : `SELECT TOP 20 pl_name, hostname, sy_dist, pl_orbper, pl_rade, pl_bmasse, pl_eqt, discoverymethod, disc_year, st_teff FROM pscomppars WHERE sy_dist IS NOT NULL AND sy_dist < 15 ORDER BY sy_dist ASC`;
  const cacheKey = `exo:${adql}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }
  try {
    const qs = new URLSearchParams({ query: adql, format: 'json' });
    const upstream = await safeExternalFetch(
      `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?${qs.toString()}`,
      8500,
    );
    if (!upstream.ok) throw new Error(`Exoplanet Archive HTTP ${upstream.status}`);
    const rows = (await upstream.json()) as unknown[];
    const payload = { source: 'nasa-exoplanet-archive', results: rows };
    setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      results: [],
      error: err instanceof Error ? err.message : 'Unable to reach NASA Exoplanet Archive',
    });
  }
});

// 8. CDS SIMBAD TAP Search (real stars, pulsars, black holes, nebulae, Messier, NGC)
app.get('/api/astro/simbad', async (req, res) => {
  const q = sanitizeQuery(req.query.q, 28);
  if (!q || q.length < 2) {
    res.status(400).json({ error: 'Query must be at least 2 characters' });
    return;
  }
  const safeLike = q.replace(/'/g, '');
  const simpleAdql = `SELECT TOP 14 main_id, otype, ra, dec, sp_type, rvz_redshift, plx_value FROM basic WHERE UPPER(main_id) LIKE UPPER('%${safeLike}%')`;
  const cacheKey = `simbad:${safeLike.toLowerCase()}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }

  const endpoints = [
    'https://simbad.cds.unistra.fr/simbad/sim-tap/sync',
    'https://simbad.cfa.harvard.edu/simbad/sim-tap/sync',
  ];
  for (const base of endpoints) {
    try {
      const qs = new URLSearchParams({
        request: 'doQuery',
        lang: 'adql',
        format: 'json',
        query: simpleAdql,
      });
      const upstream = await safeExternalFetch(`${base}?${qs.toString()}`, 8500);
      if (!upstream.ok) continue;
      const json = (await upstream.json()) as {
        metadata?: Array<{ name: string }>;
        data?: unknown[][];
      };
      const cols = (json.metadata || []).map((m) => m.name);
      const rows = (json.data || []).map((row) => {
        const obj: Record<string, unknown> = {};
        cols.forEach((c, idx) => {
          obj[c] = row[idx];
        });
        return obj;
      });
      const payload = { source: 'simbad-live', results: rows };
      setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
      res.json({ ...payload, cached: false });
      return;
    } catch {
      continue;
    }
  }
  res.status(200).json({ source: 'fallback', results: [], error: 'SIMBAD mirrors unreachable' });
});

// 9. NASA Image & Video Library Search (HTTPS image URLs only)
app.get('/api/astro/media', async (req, res) => {
  const q = sanitizeQuery(req.query.q, 60);
  if (!q || q.length < 2) {
    res.status(400).json({ error: 'Query required' });
    return;
  }
  const cacheKey = `media:${q.toLowerCase()}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }
  try {
    const qs = new URLSearchParams({ q, media_type: 'image', page_size: '6' });
    const upstream = await safeExternalFetch(`https://images-api.nasa.gov/search?${qs.toString()}`, 8000);
    if (!upstream.ok) throw new Error(`NASA Images HTTP ${upstream.status}`);
    const data = (await upstream.json()) as {
      collection?: {
        items?: Array<{
          data?: Array<{
            nasa_id?: string;
            title?: string;
            description?: string;
            date_created?: string;
            center?: string;
          }>;
          links?: Array<{ href?: string; render?: string }>;
        }>;
      };
    };
    const items = (data.collection?.items || [])
      .map((item) => {
        const meta = item.data?.[0];
        const link = item.links?.find((l) => l.render === 'image' && l.href?.startsWith('https://'));
        if (!meta || !link?.href) return null;
        return {
          nasaId: meta.nasa_id || '',
          title: meta.title || q,
          description: (meta.description || '').slice(0, 320),
          dateCreated: (meta.date_created || '').slice(0, 10),
          center: meta.center || 'NASA',
          imageUrl: link.href,
        };
      })
      .filter(Boolean)
      .slice(0, 6);

    const payload = { source: 'nasa-images-live', items };
    setCached(cacheKey, payload, 24 * 60 * 60 * 1000);
    res.json({ ...payload, cached: false });
  } catch (err) {
    res.status(200).json({
      source: 'fallback',
      items: [],
      error: err instanceof Error ? err.message : 'Unable to reach NASA Image Library',
    });
  }
});

// ─── Vite Dev Middleware / Production Static Serve ──────────────────────────

async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const fallbackDist = fs.existsSync(path.join(distDir, 'index.html'))
      ? distDir
      : path.resolve(__dirname, 'dist');
    app.use(express.static(fallbackDist));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(fallbackDist, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`3D Universe v2 server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
