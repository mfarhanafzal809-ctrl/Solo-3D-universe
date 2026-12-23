import * as THREE from 'three';

// ─── High-Resolution Procedural Aerospace PBR Texture Library ─────────────────

interface AerospaceTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

interface AerospaceTextureLibrary {
  solarArray: AerospaceTextureSet;
  goldMli: AerospaceTextureSet;
  hullModules: AerospaceTextureSet;
  radiatorLouver: AerospaceTextureSet;
  trussLattice: AerospaceTextureSet;
  goldHexMirror: AerospaceTextureSet;
  dishReflector: AerospaceTextureSet;
}

let cachedLibrary: AerospaceTextureLibrary | null = null;

function hash2D(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildNormalAndRoughnessFromHeight(
  height: Float32Array,
  roughBase: Float32Array,
  w: number,
  h: number,
  strength: number,
): { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } {
  const normBytes = new Uint8Array(w * h * 4);
  const roughBytes = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const dX =
        height[ym * w + xp] +
        2 * height[y * w + xp] +
        height[yp * w + xp] -
        (height[ym * w + xm] + 2 * height[y * w + xm] + height[yp * w + xm]);
      const dY =
        height[yp * w + xm] +
        2 * height[yp * w + x] +
        height[yp * w + xp] -
        (height[ym * w + xm] + 2 * height[ym * w + x] + height[ym * w + xp]);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      normBytes[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normBytes[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normBytes[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normBytes[idx + 3] = 255;

      const rv = Math.max(0, Math.min(255, Math.round(roughBase[y * w + x] * 255)));
      roughBytes[idx] = rv;
      roughBytes[idx + 1] = rv;
      roughBytes[idx + 2] = rv;
      roughBytes[idx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normBytes, w, h, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughBytes, w, h, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

function finalizeColorTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeSolarArrayTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  // Dark Kapton copper-amber flex substrate under solar wafer cells
  ctx.fillStyle = '#2a1d11';
  ctx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 16;
  const cellW = size / cols;
  const cellH = size / rows;
  const pad = 2.6;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW + pad;
      const y0 = r * cellH + pad;
      const cw = cellW - pad * 2;
      const ch = cellH - pad * 2;
      const tint = (hash2D(c, r, 11) - 0.5) * 14;

      const grad = ctx.createLinearGradient(x0, y0, x0 + cw, y0 + ch);
      grad.addColorStop(0, `rgb(${Math.round(14 + tint * 0.4)}, ${Math.round(38 + tint * 0.6)}, ${Math.round(88 + tint)})`);
      grad.addColorStop(0.5, `rgb(${Math.round(24 + tint * 0.5)}, ${Math.round(64 + tint * 0.8)}, ${Math.round(138 + tint)})`);
      grad.addColorStop(1, `rgb(${Math.round(12 + tint * 0.4)}, ${Math.round(34 + tint * 0.6)}, ${Math.round(80 + tint)})`);

      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, cw, ch);

      // Silver collector busbar + micro-fingers
      ctx.fillStyle = 'rgba(204, 224, 248, 0.52)';
      ctx.fillRect(x0 + cw * 0.48, y0, 1.4, ch);
      ctx.fillStyle = 'rgba(182, 208, 242, 0.22)';
      for (let f = 1; f < 5; f++) {
        ctx.fillRect(x0 + 1, y0 + (ch * f) / 5, cw - 2, 0.8);
      }

      // Copper-gold corner interconnect tabs
      ctx.fillStyle = '#c88d32';
      ctx.fillRect(x0, y0, 3, 3);
      ctx.fillRect(x0 + cw - 3, y0 + ch - 3, 3, 3);
    }
  }

  // Amber Kapton spine border strips every 4 columns
  ctx.fillStyle = 'rgba(196, 138, 42, 0.65)';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);

  for (let y = 0; y < size; y++) {
    const ry = y % cellH;
    const isRowGap = ry < pad || ry > cellH - pad;
    for (let x = 0; x < size; x++) {
      const cx = x % cellW;
      const isColGap = cx < pad || cx > cellW - pad;
      const idx = y * size + x;
      if (isRowGap || isColGap) {
        height[idx] = 0.22;
        rough[idx] = 0.68;
      } else {
        const finger = Math.abs(cx - cellW * 0.49) < 1.2 ? 0.08 : 0;
        height[idx] = 0.82 + finger;
        rough[idx] = 0.16;
      }
    }
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 2.2);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeGoldMliTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  // Crinkled diamond-quilted Kapton thermal blanket
  const tile = 64;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const crinkle =
        Math.abs(Math.sin(u * Math.PI * 14 + Math.cos(v * Math.PI * 10) * 1.4)) * 0.42 +
        Math.abs(Math.cos(v * Math.PI * 18 - Math.sin(u * Math.PI * 12) * 1.3)) * 0.36 +
        hash2D(Math.floor(x / 3), Math.floor(y / 3), 27) * 0.22;

      const d1 = Math.abs(((x + y) % tile) - tile * 0.5) / (tile * 0.5);
      const d2 = Math.abs(((x - y + size) % tile) - tile * 0.5) / (tile * 0.5);
      const seam = Math.min(d1, d2) < 0.09 ? 0.35 : 1.0;

      const hVal = Math.min(1, crinkle * seam);
      const idx = y * size + x;
      height[idx] = hVal;
      rough[idx] = 0.16 + (1 - hVal) * 0.28;

      const bright = (0.72 + hVal * 0.42) * (seam < 1 ? 0.78 : 1.0);
      const p = idx * 4;
      img.data[p] = Math.min(255, Math.round(218 * bright));
      img.data[p + 1] = Math.min(255, Math.round(162 * bright));
      img.data[p + 2] = Math.min(255, Math.round(52 * bright));
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 2.8);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeHullModuleTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  ctx.fillStyle = '#cfd7e2';
  ctx.fillRect(0, 0, size, size);

  const panelW = 64;
  const panelH = 64;
  for (let py = 0; py < size / panelH; py++) {
    for (let px = 0; px < size / panelW; px++) {
      const x = px * panelW;
      const y = py * panelH;
      const shade = 204 + Math.round((hash2D(px, py, 51) - 0.5) * 26);
      ctx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 12})`;
      ctx.fillRect(x + 2, y + 2, panelW - 4, panelH - 4);

      // Waffle Whipple shield diagonal grid accent on alternate modules
      if ((px + py) % 2 === 0) {
        ctx.strokeStyle = 'rgba(138, 152, 170, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 8, y + 8, panelW - 16, panelH - 16);
      }

      // Rivet corners
      ctx.fillStyle = '#7e8b9d';
      ctx.fillRect(x + 5, y + 5, 2, 2);
      ctx.fillRect(x + panelW - 7, y + 5, 2, 2);
      ctx.fillRect(x + 5, y + panelH - 7, 2, 2);
      ctx.fillRect(x + panelW - 7, y + panelH - 7, 2, 2);
    }
  }

  // Aerospace thermal warning stripe & docking alignment bands
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, size * 0.48, size, 6);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, size * 0.48 + 7, size, 3);

  for (let y = 0; y < size; y++) {
    const ry = y % panelH;
    const isSeamY = ry < 2 || ry >= panelH - 2;
    for (let x = 0; x < size; x++) {
      const rx = x % panelW;
      const isSeamX = rx < 2 || rx >= panelW - 2;
      const idx = y * size + x;
      const ridge = isSeamX || isSeamY ? 0.25 : 0.78;
      height[idx] = ridge + (hash2D(x, y, 63) - 0.5) * 0.04;
      rough[idx] = isSeamX || isSeamY ? 0.62 : 0.34;
    }
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 1.9);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeRadiatorLouverTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  ctx.fillStyle = '#eaedf2';
  ctx.fillRect(0, 0, size, size);

  const slats = 16;
  const slatH = size / slats;
  for (let s = 0; s < slats; s++) {
    const y0 = s * slatH;
    const grad = ctx.createLinearGradient(0, y0, 0, y0 + slatH);
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(0.75, '#e2e8f0');
    grad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = grad;
    ctx.fillRect(6, y0 + 1, size - 12, slatH - 2);
  }
  // Vertical ammonia coolant manifold rails
  ctx.fillStyle = '#b4c0cf';
  ctx.fillRect(0, 0, 8, size);
  ctx.fillRect(size - 8, 0, 8, size);
  ctx.fillRect(size * 0.49, 0, 6, size);

  for (let y = 0; y < size; y++) {
    const ly = (y % slatH) / slatH;
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const isRail = x < 8 || x > size - 8 || Math.abs(x - size * 0.5) < 4;
      height[idx] = isRail ? 0.9 : 0.4 + Math.sin(ly * Math.PI) * 0.38;
      rough[idx] = isRail ? 0.3 : 0.52;
    }
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 2.0);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeTrussLatticeTextures(): AerospaceTextureSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  ctx.fillStyle = '#263042';
  ctx.fillRect(0, 0, size, size);

  const cell = 64;
  ctx.strokeStyle = '#9aa8bc';
  ctx.lineWidth = 7;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4);
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 4);
      ctx.lineTo(x + cell - 4, y + cell - 4);
      ctx.moveTo(x + cell - 4, y + 4);
      ctx.lineTo(x + 4, y + cell - 4);
      ctx.stroke();
    }
  }

  const px = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const lum = px[i * 4] / 255;
    height[i] = lum;
    rough[i] = lum > 0.4 ? 0.32 : 0.72;
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 2.6);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeGoldHexMirrorTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  ctx.fillStyle = '#181410';
  ctx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const hexR = 46;
  const dx = hexR * 1.75;
  const dy = hexR * 1.52;

  const drawHex = (hx: number, hy: number, r: number, hueOffset: number) => {
    const g = ctx.createRadialGradient(hx - r * 0.2, hy - r * 0.2, r * 0.1, hx, hy, r);
    g.addColorStop(0, `rgb(${255}, ${222 + hueOffset}, ${104})`);
    g.addColorStop(0.75, `rgb(${224}, ${172 + hueOffset}, ${42})`);
    g.addColorStop(1, '#9c6c14');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const vx = hx + Math.cos(a) * (r - 2.2);
      const vy = hy + Math.sin(a) * (r - 2.2);
      if (k === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#120e08';
    ctx.lineWidth = 3;
    ctx.stroke();
  };

  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      if (Math.abs(row + col) > 2) continue;
      if (row === 0 && col === 0) continue; // Center optical baffle opening
      const hx = cx + (col + row * 0.5) * dx;
      const hy = cy + row * dy;
      drawHex(hx, hy, hexR, Math.round((hash2D(col + 3, row + 3, 91) - 0.5) * 14));
    }
  }

  const px = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const isMirror = px[i * 4] > 90;
    height[i] = isMirror ? 0.88 : 0.15;
    rough[i] = isMirror ? 0.1 : 0.72;
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 2.4);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function makeDishReflectorTextures(): AerospaceTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  ctx.fillStyle = '#dde4ec';
  ctx.fillRect(0, 0, size, size);

  // Horizontal radial thermal ribs & concentric structural rings in cylindrical/lathe UV
  for (let r = 0; r < 16; r++) {
    const x = (r / 16) * size;
    ctx.fillStyle = r % 2 === 0 ? 'rgba(148, 163, 184, 0.42)' : 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(x, 0, 3, size);
  }
  for (let c = 1; c < 6; c++) {
    const y = (c / 6) * size;
    ctx.fillStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.fillRect(0, y, size, 2.5);
  }

  for (let y = 0; y < size; y++) {
    const ring = Math.abs((y % (size / 6)) - 2) < 3 ? 0.35 : 0.75;
    for (let x = 0; x < size; x++) {
      const rib = Math.sin((x / size) * Math.PI * 32) * 0.12;
      const idx = y * size + x;
      height[idx] = ring + rib;
      rough[idx] = 0.36;
    }
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, rough, size, size, 1.8);
  return { map: finalizeColorTex(canvas), normalMap, roughnessMap };
}

function getAerospaceTextures(): AerospaceTextureLibrary {
  if (!cachedLibrary) {
    cachedLibrary = {
      solarArray: makeSolarArrayTextures(),
      goldMli: makeGoldMliTextures(),
      hullModules: makeHullModuleTextures(),
      radiatorLouver: makeRadiatorLouverTextures(),
      trussLattice: makeTrussLatticeTextures(),
      goldHexMirror: makeGoldHexMirrorTextures(),
      dishReflector: makeDishReflectorTextures(),
    };
  }
  return cachedLibrary;
}

export interface AerospacePalette {
  titanium: THREE.MeshStandardMaterial;
  hull: THREE.MeshStandardMaterial;
  darkCarbon: THREE.MeshStandardMaterial;
  goldFoil: THREE.MeshStandardMaterial;
  solarPanel: THREE.MeshStandardMaterial;
  radiator: THREE.MeshStandardMaterial;
  truss: THREE.MeshStandardMaterial;
  dish: THREE.MeshStandardMaterial;
  hexMirror: THREE.MeshStandardMaterial;
  sunshieldPink: THREE.MeshStandardMaterial;
  cupolaGlow: THREE.MeshStandardMaterial;
  thrusterGlow: THREE.MeshStandardMaterial;
  rtgHot: THREE.MeshStandardMaterial;
}

/**
 * Instantiates fresh per-regime MeshStandardMaterials sharing cached high-res GPU textures,
 * allowing independent smooth alpha fading across cosmic layers via applyGroupOpacitySmooth.
 */
export function createAerospacePalette(): AerospacePalette {
  const tex = getAerospaceTextures();
  return {
    titanium: new THREE.MeshStandardMaterial({
      color: '#cfd7e3',
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 1.15,
    }),
    hull: new THREE.MeshStandardMaterial({
      map: tex.hullModules.map,
      normalMap: tex.hullModules.normalMap,
      roughnessMap: tex.hullModules.roughnessMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      metalness: 0.42,
      roughness: 0.48,
      envMapIntensity: 0.95,
    }),
    darkCarbon: new THREE.MeshStandardMaterial({
      color: '#1b2230',
      metalness: 0.55,
      roughness: 0.48,
      envMapIntensity: 0.7,
    }),
    goldFoil: new THREE.MeshStandardMaterial({
      map: tex.goldMli.map,
      normalMap: tex.goldMli.normalMap,
      roughnessMap: tex.goldMli.roughnessMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      metalness: 0.92,
      roughness: 0.36,
      envMapIntensity: 1.25,
    }),
    solarPanel: new THREE.MeshStandardMaterial({
      map: tex.solarArray.map,
      normalMap: tex.solarArray.normalMap,
      roughnessMap: tex.solarArray.roughnessMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      metalness: 0.68,
      roughness: 0.28,
      emissive: '#0c2347',
      emissiveIntensity: 0.36,
      envMapIntensity: 1.2,
    }),
    radiator: new THREE.MeshStandardMaterial({
      map: tex.radiatorLouver.map,
      normalMap: tex.radiatorLouver.normalMap,
      roughnessMap: tex.radiatorLouver.roughnessMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      metalness: 0.16,
      roughness: 0.48,
      envMapIntensity: 0.6,
    }),
    truss: new THREE.MeshStandardMaterial({
      map: tex.trussLattice.map,
      normalMap: tex.trussLattice.normalMap,
      roughnessMap: tex.trussLattice.roughnessMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      metalness: 0.78,
      roughness: 0.38,
      envMapIntensity: 0.95,
    }),
    dish: new THREE.MeshStandardMaterial({
      map: tex.dishReflector.map,
      normalMap: tex.dishReflector.normalMap,
      roughnessMap: tex.dishReflector.roughnessMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      metalness: 0.28,
      roughness: 0.44,
      side: THREE.DoubleSide,
      envMapIntensity: 0.8,
    }),
    hexMirror: new THREE.MeshStandardMaterial({
      map: tex.goldHexMirror.map,
      normalMap: tex.goldHexMirror.normalMap,
      roughnessMap: tex.goldHexMirror.roughnessMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      metalness: 0.95,
      roughness: 0.16,
      envMapIntensity: 1.35,
    }),
    sunshieldPink: new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      emissive: '#3b1c4a',
      emissiveIntensity: 0.18,
      metalness: 0.88,
      roughness: 0.22,
      envMapIntensity: 1.25,
    }),
    cupolaGlow: new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 0.85,
      metalness: 0.15,
      roughness: 0.12,
    }),
    thrusterGlow: new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.1,
      roughness: 0.2,
    }),
    rtgHot: new THREE.MeshStandardMaterial({
      color: '#2a2220',
      emissive: '#ea580c',
      emissiveIntensity: 0.42,
      metalness: 0.72,
      roughness: 0.45,
    }),
  };
}

// ─── Full Realistic Modular Space Stations (ISS & Tiangong CSS) ───────────────

function createSolarWingAssembly(
  lengthZ: number,
  widthX: number,
  signZ: 1 | -1,
  p: AerospacePalette,
  withIrosa = false,
): THREE.Group {
  const wing = new THREE.Group();

  // Golden Beta Gimbal Assembly (BGA) rotary canister at truss attachment
  const bga = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.052, 12), p.goldFoil);
  bga.rotation.x = Math.PI / 2;
  bga.position.z = signZ * 0.028;
  wing.add(bga);

  // Central deployable Kapton mast boom
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, lengthZ, 8), p.titanium);
  mast.rotation.x = Math.PI / 2;
  mast.position.z = signZ * (lengthZ * 0.5 + 0.045);
  wing.add(mast);

  // Twin side-by-side photovoltaic array blankets with tiny mast gap
  const blanketW = widthX * 0.44;
  for (const side of [-1, 1]) {
    const blanket = new THREE.Mesh(new THREE.BoxGeometry(blanketW, 0.006, lengthZ * 0.92), p.solarPanel);
    blanket.position.set(side * (blanketW * 0.58), 0, signZ * (lengthZ * 0.5 + 0.055));
    wing.add(blanket);
  }

  // Outer spreader bar
  const bar = new THREE.Mesh(new THREE.BoxGeometry(widthX * 1.04, 0.012, 0.014), p.goldFoil);
  bar.position.z = signZ * (lengthZ + 0.048);
  wing.add(bar);

  // iROSA (ISS Roll-Out Solar Array) compact overlay wing
  if (withIrosa) {
    const irosa = new THREE.Mesh(new THREE.BoxGeometry(widthX * 0.72, 0.008, lengthZ * 0.52), p.solarPanel);
    irosa.position.set(0, 0.026, signZ * (lengthZ * 0.34 + 0.055));
    wing.add(irosa);
  }

  return wing;
}

export function buildFullSpaceStationMesh(variant: 'iss' | 'css', p = createAerospacePalette()): THREE.Group {
  const station = new THREE.Group();

  if (variant === 'css') {
    // ── Tiangong Chinese Space Station (T-Configuration: Tianhe + Wentian + Mengtian) ──
    const tianhe = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.62, 18), p.hull);
    tianhe.rotation.x = Math.PI / 2;
    station.add(tianhe);

    // Forward 5-port docking node sphere
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.14, 16), p.titanium);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.36;
    station.add(hub);

    // Wentian & Mengtian lab modules branching Port/Starboard along X
    for (const sx of [-1, 1]) {
      const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.54, 16), p.hull);
      lab.rotation.z = Math.PI / 2;
      lab.position.set(sx * 0.34, 0, 0.34);
      station.add(lab);

      // Giant flexible solar wing pairs on the tips of Wentian & Mengtian
      for (const sz of [-1, 1] as const) {
        const wing = createSolarWingAssembly(0.46, 0.14, sz, p, false);
        wing.position.set(sx * 0.56, 0, 0.34);
        station.add(wing);
      }
    }

    // Tianhe aft solar wings
    for (const sx of [-1, 1]) {
      const aftWing = createSolarWingAssembly(0.26, 0.09, sx > 0 ? 1 : -1, p, false);
      aftWing.rotation.y = sx * (Math.PI / 2);
      aftWing.position.set(sx * 0.08, 0, -0.18);
      station.add(aftWing);
    }

    // Docked Shenzhou crew ship (forward) & Tianzhou cargo ship (aft)
    const shenzhou = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.046, 0.24, 12), p.radiator);
    shenzhou.rotation.x = Math.PI / 2;
    shenzhou.position.z = 0.56;
    const tianzhou = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.28, 14), p.goldFoil);
    tianzhou.rotation.x = Math.PI / 2;
    tianzhou.position.z = -0.45;
    station.add(shenzhou, tianzhou);
    return station;
  }

  // ── Full International Space Station (ISS) ──
  // 1. Integrated Truss Structure (ITS S6 -> P6) spanning X
  const trussLen = 1.48;
  const truss = new THREE.Mesh(new THREE.BoxGeometry(trussLen, 0.072, 0.072), p.truss);
  station.add(truss);

  // Truss segment collars (S0, P1/S1, P3/S3, P4/S4, P6/S6)
  for (const bx of [-0.62, -0.36, -0.16, 0, 0.16, 0.36, 0.62]) {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.088, 0.088), p.titanium);
    collar.position.x = bx;
    station.add(collar);
  }

  // 8 Main Solar Array Wings (4 Port, 4 Starboard) + iROSA overlays
  const sawConfigs: Array<{ x: number; sz: 1 | -1; irosa: boolean }> = [
    { x: -0.66, sz: 1, irosa: true },
    { x: -0.66, sz: -1, irosa: false },
    { x: -0.48, sz: 1, irosa: true },
    { x: -0.48, sz: -1, irosa: false },
    { x: 0.48, sz: 1, irosa: true },
    { x: 0.48, sz: -1, irosa: false },
    { x: 0.66, sz: 1, irosa: true },
    { x: 0.66, sz: -1, irosa: false },
  ];
  for (const cfg of sawConfigs) {
    const w = createSolarWingAssembly(0.46, 0.13, cfg.sz, p, cfg.irosa);
    w.position.set(cfg.x, 0, 0);
    station.add(w);
  }

  // 6 White Ammonia Thermal Radiator Wings (vertical/aft-angled along P1/S1 & P4/S4)
  for (const rx of [-0.34, -0.22, 0.22, 0.34]) {
    const rad = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.008, 0.28), p.radiator);
    rad.position.set(rx, 0.04, -0.16);
    rad.rotation.x = 0.22;
    station.add(rad);
  }
  for (const rx of [-0.56, 0.56]) {
    const rad = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.22, 0.008), p.radiator);
    rad.position.set(rx, 0.14, 0.02);
    station.add(rad);
  }

  // 2. Pressurized Habitat & Laboratory Spine along Z-axis
  // Zvezda Service Module (aft)
  const zvezda = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 0.28, 16), p.hull);
  zvezda.rotation.x = Math.PI / 2;
  zvezda.position.set(0, 0, -0.44);
  station.add(zvezda);

  // Zvezda aft twin solar wings
  for (const sx of [-1, 1]) {
    const zw = createSolarWingAssembly(0.18, 0.06, sx > 0 ? 1 : -1, p, false);
    zw.rotation.y = sx * (Math.PI / 2);
    zw.position.set(sx * 0.06, 0.02, -0.44);
    station.add(zw);
  }

  // Zarya FGB (with gold foil & external fuel pods)
  const zarya = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.24, 16), p.hull);
  zarya.rotation.x = Math.PI / 2;
  zarya.position.set(0, 0, -0.2);
  const zaryaBand = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.08, 16), p.goldFoil);
  zaryaBand.rotation.x = Math.PI / 2;
  zaryaBand.position.set(0, 0, -0.18);
  station.add(zarya, zaryaBand);

  // Unity (Node 1) + Tranquility (Node 3) + Quest Airlock
  const unity = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.14, 16), p.hull);
  unity.rotation.x = Math.PI / 2;
  unity.position.set(0, 0, -0.02);
  station.add(unity);

  const quest = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.14, 12), p.titanium);
  quest.rotation.z = Math.PI / 2;
  quest.position.set(0.11, -0.02, -0.02);
  const airTank = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), p.goldFoil);
  airTank.position.set(0.12, 0.028, -0.02);
  station.add(quest, airTank);

  // Tranquility Node 3 + glowing 7-window Cupola Observation Dome
  const node3 = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 14), p.hull);
  node3.rotation.z = Math.PI / 2;
  node3.position.set(-0.11, -0.03, -0.02);
  const cupolaFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.038, 0.032, 7), p.titanium);
  cupolaFrame.position.set(-0.12, -0.092, -0.02);
  const cupolaGlass = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), p.cupolaGlow);
  cupolaGlass.position.set(-0.12, -0.098, -0.02);
  station.add(node3, cupolaFrame, cupolaGlass);

  // US Destiny Laboratory
  const destiny = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.22, 16), p.hull);
  destiny.rotation.x = Math.PI / 2;
  destiny.position.set(0, 0, 0.16);
  station.add(destiny);

  // Harmony (Node 2) forward hub
  const harmony = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.15, 16), p.hull);
  harmony.rotation.x = Math.PI / 2;
  harmony.position.set(0, 0, 0.34);
  station.add(harmony);

  // ESA Columbus Lab (Starboard) & JAXA Kibo Lab + Exposed Porch (Port)
  const columbus = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.18, 16), p.hull);
  columbus.rotation.z = Math.PI / 2;
  columbus.position.set(0.14, 0, 0.34);

  const kibo = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.24, 16), p.hull);
  kibo.rotation.z = Math.PI / 2;
  kibo.position.set(-0.17, 0, 0.34);
  const kiboElm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.09, 12), p.radiator);
  kiboElm.position.set(-0.15, 0.082, 0.34);
  const kiboPorch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.024, 0.1), p.goldFoil);
  kiboPorch.position.set(-0.33, -0.01, 0.34);
  station.add(columbus, kibo, kiboElm, kiboPorch);

  // Canadarm2 articulated robotic arm spanning S0 truss
  const armBase = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.04, 0.036), p.goldFoil);
  armBase.position.set(0.05, 0.055, 0.06);
  const armBoom1 = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 8), p.radiator);
  armBoom1.position.set(0.09, 0.11, 0.12);
  armBoom1.rotation.set(0.55, 0, -0.5);
  station.add(armBase, armBoom1);

  // Docked Visiting Crew Dragon (forward Harmony PMA-2) & Soyuz MS (aft Zvezda)
  const pma2 = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.06, 12), p.darkCarbon);
  pma2.rotation.x = Math.PI / 2;
  pma2.position.set(0, 0, 0.44);
  const dragonTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.044, 0.09, 14), p.radiator);
  dragonTrunk.rotation.x = Math.PI / 2;
  dragonTrunk.position.set(0, 0, 0.51);
  const dragonCap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 0.06, 14), p.radiator);
  dragonCap.rotation.x = Math.PI / 2;
  dragonCap.position.set(0, 0, 0.585);
  station.add(pma2, dragonTrunk, dragonCap);

  const soyuz = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.16, 12), p.darkCarbon);
  soyuz.rotation.x = Math.PI / 2;
  soyuz.position.set(0, 0, -0.66);
  const soyuzWing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.005, 0.045), p.solarPanel);
  soyuzWing.position.set(0, 0, -0.68);
  station.add(soyuz, soyuzWing);

  return station;
}

// ─── Composite Multi-Part Textured Satellite & Probe Builder ─────────────────

export function buildCompositeSpacecraft(name: string, p = createAerospacePalette()): THREE.Group {
  const upper = name.toUpperCase();
  const group = new THREE.Group();

  if (upper.includes('ISS') || upper.includes('ZARYA')) {
    return buildFullSpaceStationMesh('iss', p);
  }
  if (upper.includes('CSS') || upper.includes('TIANHE') || upper.includes('TIANGONG')) {
    return buildFullSpaceStationMesh('css', p);
  }

  if (upper.includes('HST') || upper.includes('HUBBLE')) {
    // Stepped optical barrel + aperture door + aft equipment bay + twin rotary solar wings
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.44, 20), p.hull);
    tube.rotation.z = Math.PI / 2;
    const aftBay = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.22, 20), p.titanium);
    aftBay.rotation.z = Math.PI / 2;
    aftBay.position.x = -0.26;
    const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.146, 0.04, 20), p.goldFoil);
    trim.rotation.z = Math.PI / 2;
    trim.position.x = -0.15;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.015, 0.21), p.titanium);
    door.position.set(0.26, 0.13, 0);
    door.rotation.z = -0.55;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 18), p.darkCarbon);
    lens.rotation.z = Math.PI / 2;
    lens.position.x = 0.215;

    for (const sz of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 8), p.titanium);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(-0.04, 0, sz * 0.34);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.012, 0.52), p.solarPanel);
      wing.position.set(-0.04, 0, sz * 0.41);
      group.add(boom, wing);

      // Twin S-band high-gain dish booms
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 6), p.titanium);
      ant.position.set(-0.18, sz * 0.22, 0);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), p.dish);
      tip.position.set(-0.18, sz * 0.33, 0);
      group.add(ant, tip);
    }
    group.add(tube, aftBay, trim, door, lens);
    return group;
  }

  if (upper.includes('JWST') || upper.includes('WEBB')) {
    // 5-layer stepped diamond Kapton sunshield kite
    for (let i = 0; i < 5; i++) {
      const scale = 1.0 - i * 0.065;
      const layer = new THREE.Mesh(new THREE.CylinderGeometry(0.56 * scale, 0.56 * scale, 0.008, 4), p.sunshieldPink);
      layer.scale.set(1.52, 1, 0.78);
      layer.position.y = -0.06 + i * 0.026;
      group.add(layer);
    }

    // Spacecraft bus + solar flap beneath sunshield
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.22), p.goldFoil);
    bus.position.set(0, -0.13, 0);
    const solarFlap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.008, 0.14), p.solarPanel);
    solarFlap.position.set(-0.34, -0.11, 0);
    solarFlap.rotation.z = 0.28;

    // Optical telescope tower + 18-segment hexagonal gold mirror
    const backplane = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 6), p.darkCarbon);
    backplane.position.set(0.04, 0.28, 0);
    backplane.rotation.z = Math.PI / 2;
    const mirrorFace = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.242, 0.015, 6), p.hexMirror);
    mirrorFace.position.set(0.066, 0.28, 0);
    mirrorFace.rotation.z = Math.PI / 2;
    const aftRadiator = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), p.radiator);
    aftRadiator.position.set(-0.08, 0.22, 0);

    // Secondary mirror tripod struts
    const secMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.03, 12), p.goldFoil);
    secMirror.rotation.z = Math.PI / 2;
    secMirror.position.set(0.42, 0.28, 0);
    const strutOffsets: Array<[number, number]> = [
      [0.22, 0],
      [-0.14, 0.19],
      [-0.14, -0.19],
    ];
    for (const [sy, sz] of strutOffsets) {
      const start = new THREE.Vector3(0.07, 0.28 + sy, sz);
      const end = new THREE.Vector3(0.42, 0.28, 0);
      const dir = end.clone().sub(start);
      const len = dir.length();
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 6), p.darkCarbon);
      strut.position.copy(start).addScaledVector(dir, 0.5);
      strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      group.add(strut);
    }

    group.add(bus, solarFlap, backplane, mirrorFace, aftRadiator, secMirror);
    return group;
  }

  if (upper.includes('VOYAGER') || upper.includes('HORIZONS')) {
    // 3.7 m parabolic HGA dish (LatheGeometry bowl) + feed horn tripod + 10-sided gold MLI bus + RTG & MAG booms
    const lathePts = [
      new THREE.Vector2(0.01, -0.02),
      new THREE.Vector2(0.12, -0.005),
      new THREE.Vector2(0.24, 0.045),
      new THREE.Vector2(0.34, 0.125),
    ];
    const dish = new THREE.Mesh(new THREE.LatheGeometry(lathePts, 24), p.dish);
    dish.position.y = 0.05;
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.13, 10), p.goldFoil);
    bus.position.y = -0.04;
    const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.06, 10), p.goldFoil);
    feedHorn.position.y = 0.26;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const start = new THREE.Vector3(Math.cos(a) * 0.22, 0.09, Math.sin(a) * 0.22);
      const end = new THREE.Vector3(0, 0.26, 0);
      const dir = end.clone().sub(start);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, dir.length(), 6), p.titanium);
      strut.position.copy(start).addScaledVector(dir, 0.5);
      strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      group.add(strut);
    }

    // RTG power boom with 3 glowing finned plutonium canisters
    const rtgBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 6), p.titanium);
    rtgBoom.rotation.z = Math.PI / 2;
    rtgBoom.position.set(-0.24, -0.06, 0);
    const rtgCan = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8), p.rtgHot);
    rtgCan.rotation.z = Math.PI / 2;
    rtgCan.position.set(-0.38, -0.06, 0);

    // Long magnetometer boom + orthogonal whip antennas
    const magBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.006, 0.92, 6), p.truss);
    magBoom.rotation.z = Math.PI / 2;
    magBoom.position.set(0.52, -0.04, 0);

    for (const sz of [-1, 1]) {
      const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.58, 4), p.titanium);
      whip.rotation.x = Math.PI / 2 + sz * 0.35;
      whip.position.set(-0.04, -0.05, sz * 0.28);
      group.add(whip);
    }
    group.add(dish, bus, feedHorn, rtgBoom, rtgCan, magBoom);
    return group;
  }

  if (upper.includes('CHANDRA') || upper.includes('CXO')) {
    // Chandra X-Ray Observatory: Conical HRMA mirror barrel, open sunshade door, aspect camera, SIM module, dual solar wings
    const hrma = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.28, 16), p.titanium);
    hrma.rotation.z = -Math.PI / 2;
    hrma.position.x = 0.22;
    const sunshadeDoor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.012), p.goldFoil);
    sunshadeDoor.position.set(0.36, 0.09, 0);
    sunshadeDoor.rotation.z = -0.65;
    const obaTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.52, 16), p.darkCarbon);
    obaTube.rotation.z = Math.PI / 2;
    obaTube.position.x = -0.08;
    const simModule = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.22), p.goldFoil);
    simModule.position.set(-0.38, 0, 0);
    const simRad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.018), p.radiator);
    simRad.position.set(-0.38, 0.12, 0);
    const aspectCamera = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.08, 10), p.titanium);
    aspectCamera.position.set(0.18, 0.14, 0.05);
    aspectCamera.rotation.z = -0.3;
    for (const sz of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6), p.titanium);
      boom.position.set(-0.12, 0, sz * 0.18);
      boom.rotation.x = Math.PI / 2;
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.01, 0.44), p.solarPanel);
      wing.position.set(-0.12, 0, sz * 0.44);
      group.add(boom, wing);
    }
    const dish = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.04, 14, 1, true), p.dish);
    dish.position.set(-0.25, -0.14, 0);
    dish.rotation.x = Math.PI * 0.8;
    group.add(hrma, sunshadeDoor, obaTube, simModule, simRad, aspectCamera, dish);
    return group;
  }

  if (upper.includes('FERMI') || upper.includes('GLAST')) {
    // Fermi Gamma-Ray Space Telescope: 4x4 LAT detector grid, 12 GBM scintillation pods, Ku-band dish, twin wings
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), p.goldFoil);
    bus.position.y = -0.08;
    const latGrid = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.28), p.hull);
    latGrid.position.y = 0.08;
    const latCover = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.02, 0.285), p.goldFoil);
    latCover.position.y = 0.17;
    // 12 GBM sodium iodide detectors around the perimeter
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const gbm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), p.titanium);
      gbm.position.set(Math.cos(a) * 0.16, 0.06, Math.sin(a) * 0.16);
      gbm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), 0.5, Math.sin(a)).normalize());
      group.add(gbm);
    }
    const kuDish = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.035, 14, 1, true), p.dish);
    kuDish.position.set(0.12, -0.17, 0.12);
    kuDish.rotation.x = Math.PI * 0.6;
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.01, 0.24), p.solarPanel);
      wing.position.set(sx * 0.44, -0.04, 0);
      group.add(wing);
    }
    group.add(bus, latGrid, latCover, kuDish);
    return group;
  }

  if (upper.includes('SWIFT')) {
    // Neil Gehrels Swift Observatory: BAT honeycomb coded aperture mask, co-aligned XRT and UVOT barrels
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.24, 8), p.goldFoil);
    bus.position.y = -0.1;
    // BAT coded aperture mask: forward hexagonal/rectangular lead mask plate
    const batPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.28), p.radiator);
    batPlate.position.set(0, 0.22, 0);
    const batFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.012, 0.3), p.darkCarbon);
    batFrame.position.set(0, 0.23, 0);
    // Co-aligned XRT and UVOT cylindrical telescope tubes
    const xrt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.34, 12), p.titanium);
    xrt.position.set(-0.07, 0.08, 0.02);
    const uvot = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.32, 12), p.darkCarbon);
    uvot.position.set(0.07, 0.08, 0.02);
    // Struts holding the BAT aperture mask
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.32, 6), p.truss);
        strut.position.set(sx * 0.14, 0.06, sz * 0.11);
        group.add(strut);
      }
    }
    for (const sx of [-1, 1]) {
      const sol = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.01, 0.22), p.solarPanel);
      sol.position.set(sx * 0.4, -0.1, 0);
      sol.rotation.z = sx * 0.15;
      group.add(sol);
    }
    group.add(bus, batPlate, batFrame, xrt, uvot);
    return group;
  }

  if (upper.includes('NUSTAR')) {
    // NuSTAR: 10m deployable lattice truss mast between optics bench and focal plane detectors
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.2), p.goldFoil);
    bus.position.set(0, 0, -0.42);
    const detBench = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.12), p.radiator);
    detBench.position.set(0, 0, -0.32);
    // 10-meter deployable lattice mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.88, 8), p.truss);
    mast.rotation.x = Math.PI / 2;
    mast.position.set(0, 0, 0.14);
    // Optics bench at forward end with twin grazing incidence mirror modules
    const opticsBench = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.08), p.darkCarbon);
    opticsBench.position.set(0, 0, 0.6);
    for (const sx of [-0.045, 0.045]) {
      const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.1, 12), p.titanium);
      optic.rotation.x = Math.PI / 2;
      optic.position.set(sx, 0, 0.66);
      group.add(optic);
    }
    // Single deployable solar panel wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.01, 0.2), p.solarPanel);
    wing.position.set(0.36, 0, -0.42);
    group.add(bus, detBench, mast, opticsBench, wing);
    return group;
  }

  if (upper.includes('IXPE')) {
    // IXPE: 4m coilable boom, 3 grazing-incidence mirror modules at tip, circular/canted solar array
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.18, 8), p.goldFoil);
    bus.position.set(0, 0, -0.22);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.58, 6), p.truss);
    mast.rotation.x = Math.PI / 2;
    mast.position.set(0, 0, 0.08);
    const tipPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 12), p.darkCarbon);
    tipPlate.rotation.x = Math.PI / 2;
    tipPlate.position.set(0, 0, 0.38);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const mma = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.07, 10), p.titanium);
      mma.rotation.x = Math.PI / 2;
      mma.position.set(Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.42);
      group.add(mma);
    }
    for (const sx of [-1, 1]) {
      const sol = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.01, 0.22), p.solarPanel);
      sol.position.set(sx * 0.32, 0, -0.22);
      group.add(sol);
    }
    group.add(bus, mast, tipPlate);
    return group;
  }

  if (upper.includes('AQUA') || upper.includes('AURA')) {
    // Aqua/Aura: Hexagonal bus, large spinning AMSR-E 1.6m microwave parabolic dish tilted at 55°, single 7-panel solar wing
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.38, 6), p.goldFoil);
    bus.position.y = -0.06;
    // AMSR-E scanning microwave dish tilted at 55°
    const amsrDish = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.055, 18, 1, true), p.dish);
    amsrDish.position.set(0.04, 0.22, 0.04);
    amsrDish.rotation.set(0.96, 0.4, 0);
    const dishPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.1, 10), p.titanium);
    dishPedestal.position.set(0.02, 0.15, 0.02);
    // MODIS Earth scan drum pointing nadir
    const modis = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.14, 14), p.darkCarbon);
    modis.position.set(-0.06, -0.26, 0.04);
    // Single 7-panel starboard solar array wing
    const solWing = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.012, 0.22), p.solarPanel);
    solWing.position.set(0.55, -0.06, 0);
    // Counterweight / balance boom on opposite side
    const balBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.35, 6), p.titanium);
    balBoom.rotation.z = Math.PI / 2;
    balBoom.position.set(-0.28, -0.06, 0);
    group.add(bus, amsrDish, dishPedestal, modis, solWing, balBoom);
    return group;
  }

  if (upper.includes('TERRA')) {
    // Terra: Flagship Earth Observatory with MODIS, ASTER (3 barrels), MISR (9 cameras), CERES, and TDRS antenna mast
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.26), p.goldFoil);
    // MODIS scan housing
    const modis = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.14), p.hull);
    modis.position.set(-0.1, -0.16, 0.05);
    // ASTER 3 telescope barrels (VNIR, SWIR, TIR)
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.08, 10), p.darkCarbon);
      b.position.set(0.08 + k * 0.05, -0.15, 0.04);
      group.add(b);
    }
    // MISR 9-camera stepped housing
    const misr = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.12), p.titanium);
    misr.position.set(0.08, -0.14, -0.06);
    // High-gain TDRS relay antenna mast on top
    const tdrsMast = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 6), p.truss);
    tdrsMast.position.set(-0.12, 0.2, 0);
    const tdrsDish = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.045, 16, 1, true), p.dish);
    tdrsDish.position.set(-0.12, 0.32, 0);
    tdrsDish.rotation.x = Math.PI * 0.75;
    // Single 8-panel solar array wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.012, 0.24), p.solarPanel);
    wing.position.set(0.62, 0, 0);
    group.add(bus, modis, misr, tdrsMast, tdrsDish, wing);
    return group;
  }

  if (upper.includes('LANDSAT')) {
    // Landsat 8/9: LEOStar-3 octagonal bus, OLI-2 cylinder hood, TIRS-2 cryogenic radiator box, single 4-panel solar wing
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.32, 8), p.goldFoil);
    const oliHood = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 14), p.darkCarbon);
    oliHood.position.set(0, -0.22, 0.05);
    const tirsRad = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.1), p.radiator);
    tirsRad.position.set(0, -0.2, -0.07);
    const solarWing = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.01, 0.22), p.solarPanel);
    solarWing.position.set(0.48, 0.04, 0);
    group.add(bus, oliHood, tirsRad, solarWing);
    return group;
  }

  if (upper.includes('SENTINEL-1')) {
    // Sentinel-1: 12.3m flat C-SAR planar radar plank + gold bus + twin solar paddles
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.28), p.goldFoil);
    const sarPlank = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.02, 0.16), p.radiator);
    sarPlank.position.set(0, -0.15, 0);
    for (const sx of [-1, 1]) {
      const sol = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.01, 0.18), p.solarPanel);
      sol.position.set(sx * 0.36, 0.15, 0);
      group.add(sol);
    }
    group.add(bus, sarPlank);
    return group;
  }

  if (upper.includes('SENTINEL-2')) {
    // Sentinel-2: AstroBus-L box, MultiSpectral Instrument (MSI) slanted hood, single 3-panel solar wing, EDRS laser terminal
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.28), p.goldFoil);
    const msiHood = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 14), p.darkCarbon);
    msiHood.position.set(0, -0.17, 0.05);
    msiHood.rotation.x = 0.25;
    const edrsTerminal = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), p.titanium);
    edrsTerminal.position.set(0, 0.15, 0);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.01, 0.22), p.solarPanel);
    wing.position.set(0.42, 0.02, -0.04);
    wing.rotation.z = -0.12;
    group.add(bus, msiHood, edrsTerminal, wing);
    return group;
  }

  if (upper.includes('SENTINEL-3') || upper.includes('SENTINEL-6') || upper.includes('JASON')) {
    // Sentinel-3/6 / Jason: "Doghouse" wedge chassis with sloping pitched solar roof & Poseidon altimeter dish
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.32), p.hull);
    const roof1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.01, 0.22), p.solarPanel);
    roof1.position.set(0, 0.13, 0.08);
    roof1.rotation.x = 0.35;
    const roof2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.01, 0.22), p.solarPanel);
    roof2.position.set(0, 0.13, -0.08);
    roof2.rotation.x = -0.35;
    const altimeterDish = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.038, 16, 1, true), p.dish);
    altimeterDish.position.set(0, -0.11, 0);
    altimeterDish.rotation.x = Math.PI;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.05, 10), p.titanium);
    horn.position.set(0.07, -0.11, 0.06);
    horn.rotation.x = Math.PI;
    group.add(chassis, roof1, roof2, altimeterDish, horn);
    return group;
  }

  if (upper.includes('ICESAT')) {
    // ICESat-2: ATLAS laser receiver tube, green transmitter optic, twin solar wings
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.24), p.goldFoil);
    const atlasBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.14, 14), p.darkCarbon);
    atlasBarrel.position.set(0, -0.16, 0.04);
    const laserAperture = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.06, 10), p.cupolaGlow);
    laserAperture.position.set(0.06, -0.15, -0.04);
    for (const sx of [-1, 1]) {
      const sol = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.01, 0.18), p.solarPanel);
      sol.position.set(sx * 0.34, 0, 0);
      group.add(sol);
    }
    group.add(bus, atlasBarrel, laserAperture);
    return group;
  }

  if (upper.includes('SWOT')) {
    // SWOT: Dual KaRIn 10m cross-track catamaran booms with 5m planar radar antenna panels on port & starboard
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.28), p.goldFoil);
    const nadirAlt = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.035, 14, 1, true), p.dish);
    nadirAlt.position.set(0, -0.15, 0);
    nadirAlt.rotation.x = Math.PI;
    // Catamaran booms & KaRIn radar antennas
    for (const sx of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.52, 6), p.truss);
      boom.rotation.z = Math.PI / 2;
      boom.position.set(sx * 0.36, -0.06, 0);
      const karinPanel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.34), p.radiator);
      karinPanel.position.set(sx * 0.62, -0.06, 0);
      const sol = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.01, 0.18), p.solarPanel);
      sol.position.set(sx * 0.32, 0.16, 0);
      group.add(boom, karinPanel, sol);
    }
    group.add(bus, nadirAlt);
    return group;
  }

  if (upper.includes('GRACE')) {
    // GRACE-FO: Wedge/sports-car chassis, K-band nose horn, laser interferometer aperture, top solar cells
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.44), p.hull);
    const solarDeck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.01, 0.42), p.solarPanel);
    solarDeck.position.y = 0.075;
    const noseHorn = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.06, 12), p.titanium);
    noseHorn.rotation.x = -Math.PI / 2;
    noseHorn.position.set(0, 0, 0.24);
    const laserLens = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 10), p.cupolaGlow);
    laserLens.rotation.x = -Math.PI / 2;
    laserLens.position.set(0.05, 0.02, 0.23);
    group.add(chassis, solarDeck, noseHorn, laserLens);
    return group;
  }

  if (upper.includes('CRYOSAT')) {
    // CryoSat-2: Tent-shaped chassis, pitched roof solar array, twin side-by-side SIRAL radar antennas
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.34), p.hull);
    const tentRoof1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.01, 0.2), p.solarPanel);
    tentRoof1.position.set(0, 0.11, 0.07);
    tentRoof1.rotation.x = 0.4;
    const tentRoof2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.01, 0.2), p.solarPanel);
    tentRoof2.position.set(0, 0.11, -0.07);
    tentRoof2.rotation.x = -0.4;
    for (const sx of [-0.05, 0.05]) {
      const siral = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.045, 12, 1, true), p.dish);
      siral.position.set(sx, -0.1, 0.05);
      siral.rotation.x = Math.PI;
      group.add(siral);
    }
    group.add(chassis, tentRoof1, tentRoof2);
    return group;
  }

  if (upper.includes('NOAA') || upper.includes('SUOMI')) {
    // NOAA / Suomi NPP: JPSS bus, VIIRS optical drum, ATMS rotating dish, single 4-panel solar wing
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), p.goldFoil);
    const viirsDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.14, 14), p.darkCarbon);
    viirsDrum.position.set(0.04, -0.16, 0.04);
    const atmsDish = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.035, 14, 1, true), p.dish);
    atmsDish.position.set(-0.06, -0.16, -0.04);
    atmsDish.rotation.x = Math.PI * 0.85;
    const solarWing = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.012, 0.22), p.solarPanel);
    solarWing.position.set(0.5, 0.02, 0);
    group.add(bus, viirsDrum, atmsDish, solarWing);
    return group;
  }

  if (upper.includes('METOP')) {
    // MetOp: 6.3m weather platform with 3 ASCAT scatterometer beams forming fan & IASI cube
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.52), p.goldFoil);
    // 3 ASCAT deployable scatterometer beams (fore, mid, aft)
    const ascatAngles = [-0.45, 0, 0.45];
    for (const ang of ascatAngles) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.04, 0.42), p.radiator);
      beam.position.set(-0.14, -0.08, 0);
      beam.rotation.y = ang;
      group.add(beam);
    }
    const iasiCube = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), p.titanium);
    iasiCube.position.set(0.06, -0.15, 0.16);
    const solarWing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.012, 0.24), p.solarPanel);
    solarWing.position.set(0.52, 0.04, 0);
    group.add(bus, iasiCube, solarWing);
    return group;
  }

  if (upper.includes('TDRS')) {
    // TDRS 13: Dual giant 4.5m graphite-mesh parabolic reflector dishes on long articulated booms
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), p.goldFoil);
    for (const sx of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), p.truss);
      boom.position.set(sx * 0.24, 0.14, 0);
      boom.rotation.z = sx * 0.55;
      const meshDish = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.085, 20, 1, true), p.dish);
      meshDish.position.set(sx * 0.42, 0.28, 0);
      meshDish.rotation.set(0.4, sx * 0.3, sx * -0.5);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.01, 0.22), p.solarPanel);
      wing.position.set(sx * 0.44, -0.16, 0);
      group.add(boom, meshDish, wing);
    }
    const sgDish = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.045, 14, 1, true), p.dish);
    sgDish.position.set(0, -0.18, 0.1);
    sgDish.rotation.x = Math.PI * 0.65;
    group.add(bus, sgDish);
    return group;
  }

  if (upper.includes('BLUEWALKER')) {
    // BlueWalker 3: Giant 64 m² flat phased-array antenna tile matrix
    const tileMatrix = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.012, 0.92), p.solarPanel);
    const backplane = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.008, 0.93), p.radiator);
    backplane.position.y = -0.01;
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.18), p.goldFoil);
    bus.position.y = 0.06;
    const starTracker = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.06, 8), p.titanium);
    starTracker.position.set(0.06, 0.12, 0.06);
    group.add(tileMatrix, backplane, bus, starTracker);
    return group;
  }

  if (upper.includes('IRIDIUM')) {
    // Iridium NEXT: 3-panel trapezoidal Main Mission Antenna (MMA) pyramid apron, Ka cross-links, twin wings
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.26, 6), p.titanium);
    // 3-panel trapezoidal Main Mission Antenna pyramid apron facing Earth
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const mma = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.01), p.radiator);
      mma.position.set(Math.cos(a) * 0.14, -0.12, Math.sin(a) * 0.14);
      mma.rotation.y = a;
      mma.rotation.x = 0.35;
      group.add(mma);
    }
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.01, 0.18), p.solarPanel);
      wing.position.set(sx * 0.4, 0.08, 0);
      group.add(wing);
    }
    group.add(bus);
    return group;
  }

  if (upper.includes('ONEWEB')) {
    // OneWeb: Compact bus, dual steerable Ku/Ka dishes pointing nadir, Hall thruster, dual solar wings
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.22), p.goldFoil);
    for (const sx of [-0.06, 0.06]) {
      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.028, 14, 1, true), p.dish);
      dish.position.set(sx, -0.12, 0.04);
      dish.rotation.x = Math.PI;
      group.add(dish);
    }
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.03, 10), p.thrusterGlow);
    thruster.position.set(0, 0, -0.12);
    thruster.rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.01, 0.16), p.solarPanel);
      wing.position.set(sx * 0.32, 0, 0);
      group.add(wing);
    }
    group.add(bus, thruster);
    return group;
  }

  if (upper.includes('GPS') || upper.includes('GALILEO') || upper.includes('GLONASS') || upper.includes('BEIDOU')) {
    // MEO navigation bus + Earth-facing L-band helical antenna array + twin multi-panel solar wings
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 6), p.goldFoil);
    const arrayPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.022, 16), p.radiator);
    arrayPlate.position.y = 0.13;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const helix = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.075, 8), p.titanium);
      helix.position.set(Math.cos(a) * 0.075, 0.17, Math.sin(a) * 0.075);
      group.add(helix);
    }
    for (const sx of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 6), p.titanium);
      mast.rotation.z = Math.PI / 2;
      mast.position.x = sx * 0.22;
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.01, 0.18), p.solarPanel);
      wing.position.x = sx * 0.48;
      group.add(mast, wing);
    }
    group.add(bus, arrayPlate);
    return group;
  }

  if (upper.includes('STARLINK')) {
    // Sleek flat-pack chassis + single tall shark-fin solar wing + phased-array belly tiles + Hall thruster
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 0.22), p.hull);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.01, 0.16), p.darkCarbon);
    belly.position.y = -0.02;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.01), p.solarPanel);
    wing.position.set(0, 0.33, -0.04);
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 10), p.thrusterGlow);
    thruster.rotation.z = Math.PI / 2;
    thruster.position.x = -0.17;
    group.add(chassis, belly, wing, thruster);
    return group;
  }

  if (upper.includes('GOES') || upper.includes('HIMAWARI') || upper.includes('METEOSAT')) {
    // GEO meteorological bus + Earth-facing multi-aperture optical imager + single counter-balanced solar sail wing
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), p.goldFoil);
    const radiator = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.016), p.radiator);
    radiator.position.z = 0.14;
    const imager = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 14), p.darkCarbon);
    imager.position.set(0.04, 0.16, 0.03);
    const kaDish = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.045, 16, 1, true), p.dish);
    kaDish.position.set(-0.08, 0.16, -0.05);
    const solar = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.012, 0.22), p.solarPanel);
    solar.position.set(0.46, 0, 0);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), p.titanium);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(-0.22, 0, 0);
    const trimCone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 12), p.radiator);
    trimCone.rotation.z = Math.PI / 2;
    trimCone.position.set(-0.34, 0, 0);
    group.add(bus, radiator, imager, kaDish, solar, boom, trimCone);
    return group;
  }

  if (upper.includes('INTELSAT') || upper.includes('SES')) {
    // Commercial GEO communications platform: Dual large deployed reflectors + Earth feed tower + twin ultra-long wings
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.24), p.goldFoil);
    for (const sx of [-1, 1]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 6), p.truss);
      boom.position.set(sx * 0.2, 0.08, 0);
      boom.rotation.z = sx * 0.6;
      const reflector = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.06, 18, 1, true), p.dish);
      reflector.position.set(sx * 0.34, 0.16, 0);
      reflector.rotation.set(0.3, sx * 0.25, sx * -0.6);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.01, 0.2), p.solarPanel);
      wing.position.set(sx * 0.52, -0.16, 0);
      group.add(boom, reflector, wing);
    }
    group.add(bus);
    return group;
  }

  // Scientific / Earth Observation fallback (gold cylinder bus, nadir sensor aperture, dish, twin wings)
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.28, 8), p.goldFoil);
  bus.rotation.z = Math.PI / 2;
  const payload = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.16), p.hull);
  payload.position.set(0.14, 0.06, 0);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.06, 12), p.darkCarbon);
  lens.position.set(0.15, 0.15, 0);
  const dish = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.04, 16, 1, true), p.dish);
  dish.rotation.x = Math.PI;
  dish.position.set(-0.1, 0.15, 0);
  const radFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.16), p.radiator);
  radFin.position.set(-0.08, -0.14, 0);
  for (const sz of [-1, 1]) {
    const sol = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.38), p.solarPanel);
    sol.position.set(0, 0, sz * 0.28);
    group.add(sol);
  }
  group.add(bus, payload, lens, dish, radFin);
  return group;
}

/**
 * Builds a single merged solar-winged satellite BufferGeometry (bus + twin wide wings)
 * so 1,000+ GPU-instanced swarm satellites render with authentic satellite silhouettes.
 */
export function createDetailedSwarmSatelliteGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bus = new THREE.BoxGeometry(0.16, 0.16, 0.18);
  const wings = new THREE.BoxGeometry(0.76, 0.024, 0.14);
  const dish = new THREE.CylinderGeometry(0.08, 0.02, 0.07, 8);
  dish.translate(0, 0.11, 0);
  parts.push(bus, wings, dish);

  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of parts) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of parts) {
    const gp = g.attributes.position;
    const gn = g.attributes.normal;
    pos.set(gp.array as Float32Array, vOffset * 3);
    norm.set(gn.array as Float32Array, vOffset * 3);
    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) {
        indices[iOffset + k] = gi[k] + vOffset;
      }
      iOffset += gi.length;
    } else {
      for (let k = 0; k < gp.count; k++) {
        indices[iOffset + k] = vOffset + k;
      }
      iOffset += gp.count;
    }
    vOffset += gp.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}
