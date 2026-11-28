// Procedural textures: everything is drawn on canvases at start-up, so the game ships no image files.
import * as THREE from 'three';

type Ctx = CanvasRenderingContext2D;
let seed = 1337;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

function canvas(w: number, h: number, draw: (g: Ctx, w: number, h: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!, w, h); return c;
}
function tex(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function speckle(g: Ctx, w: number, h: number, n: number, colors: string[], size = 2, alpha = 0.25) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) { g.fillStyle = colors[Math.floor(rnd() * colors.length)]; const s = size * (0.5 + rnd()); g.fillRect(rnd() * w, rnd() * h, s, s); }
  g.globalAlpha = 1;
}

/* ---------- Facades: one tile = 4 bays x 4 floors (12.8 m x 13.6 m) ---------- */
export type FacadeStyle = 'brick' | 'stucco' | 'office' | 'glass' | 'stone';
export const BAY = 3.2, FLOOR = 3.4, TILE_W = BAY * 4, TILE_H = FLOOR * 4;

export function facade(style: FacadeStyle): { map: THREE.Texture; emissiveMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const S = 512, bw = S / 4, fh = S / 4;
  const lit: boolean[] = Array.from({ length: 16 }, () => rnd() < 0.55);
  const warm = ['#ffd58a', '#ffe3a8', '#ffc976', '#fff0c8'];
  const drawWindows = (g: Ctx, mode: 'albedo' | 'emit' | 'rough') => {
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x0 = bx * bw, y0 = fy * fh, k = fy * 4 + bx;
      if (style === 'office') {
        const wy = y0 + fh * 0.34, wh = fh * 0.46;
        if (mode === 'albedo') { g.fillStyle = '#2b3a4c'; g.fillRect(x0, wy, bw, wh); const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, '#8fb2cc'); gr.addColorStop(1, '#2e4458'); g.fillStyle = gr; g.fillRect(x0 + 3, wy + 3, bw - 6, wh - 6); g.fillStyle = '#c9d1d8'; g.fillRect(x0 + bw / 2 - 2, wy, 4, wh); }
        else if (mode === 'emit') { g.fillStyle = lit[k] && k % 3 !== 1 ? '#d9c7a4' : '#000'; g.fillRect(x0 + 3, wy + 3, bw - 6, wh - 6); }
        else { g.fillStyle = '#202020'; g.fillRect(x0 + 3, wy + 3, bw - 6, wh - 6); }
        continue;
      }
      if (style === 'glass') {
        if (mode === 'albedo') { const gr = g.createLinearGradient(0, y0, 0, y0 + fh); gr.addColorStop(0, '#9ec1da'); gr.addColorStop(0.6, '#4f7391'); gr.addColorStop(1, '#3a566e'); g.fillStyle = gr; g.fillRect(x0 + 2, y0 + 2, bw - 4, fh - 4); g.fillStyle = '#6f7f8e'; g.fillRect(x0, y0 + fh - 10, bw, 10); }
        else if (mode === 'emit') { g.fillStyle = lit[k] && k % 2 === 0 ? '#9fb4d4' : '#000'; g.fillRect(x0 + 2, y0 + 2, bw - 4, fh - 14); }
        else { g.fillStyle = '#141414'; g.fillRect(x0 + 2, y0 + 2, bw - 4, fh - 14); }
        continue;
      }
      const tall = style === 'stone';
      const ww = bw * (tall ? 0.46 : 0.5), wh = fh * (tall ? 0.62 : 0.5), wx = x0 + (bw - ww) / 2, wy = y0 + fh * (tall ? 0.18 : 0.26);
      if (mode === 'albedo') {
        g.fillStyle = style === 'brick' ? '#efe9dc' : style === 'stone' ? '#d8d0bf' : '#3d4652';
        g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
        const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, '#a9c4d8'); gr.addColorStop(0.5, '#56718a'); gr.addColorStop(1, '#2b3c4d');
        g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = style === 'brick' ? '#efe9dc' : '#cfd5da'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh); g.fillRect(wx, wy + wh * 0.45, ww, 3);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(wx - 7, wy + wh + 5, ww + 14, 6);
        if (style === 'stucco' && (k % 3 === 0)) { g.fillStyle = '#5f7f5a'; g.fillRect(wx - 16, wy - 4, 10, wh + 8); g.fillRect(wx + ww + 6, wy - 4, 10, wh + 8); }
        if (tall) { g.fillStyle = '#c4b9a3'; g.fillRect(wx - 10, wy - 14, ww + 20, 8); }
      } else if (mode === 'emit') { g.fillStyle = lit[k] ? warm[k % 4] : '#000'; g.fillRect(wx, wy, ww, wh); }
      else { g.fillStyle = '#262626'; g.fillRect(wx, wy, ww, wh); }
    }
  };
  const map = canvas(S, S, (g) => {
    if (style === 'brick') {
      g.fillStyle = '#a8624a'; g.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 8) { const off = (y / 8) % 2 ? 0 : 9; for (let x = -18; x < S; x += 18) { const v = 140 + Math.floor(rnd() * 40); g.fillStyle = `rgb(${v + 30},${v * 0.55 | 0},${v * 0.42 | 0})`; g.fillRect(x + off, y, 16, 6); } }
      g.fillStyle = 'rgba(230,220,205,0.5)'; for (let y = 6; y < S; y += 8) g.fillRect(0, y, S, 2);
    } else if (style === 'stone') {
      g.fillStyle = '#e2d9c6'; g.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 32) { g.fillStyle = 'rgba(120,105,80,0.25)'; g.fillRect(0, y, S, 2); for (let x = (y / 32) % 2 ? 0 : 32; x < S; x += 64) g.fillRect(x, y, 2, 32); }
      speckle(g, S, S, 3000, ['#bfb39b', '#f4ecdb'], 2, 0.3);
    } else if (style === 'office') {
      g.fillStyle = '#c9c6bf'; g.fillRect(0, 0, S, S); speckle(g, S, S, 2500, ['#b4b0a8', '#dedad2'], 2, 0.35);
      for (let y = 0; y < S; y += fh) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y + fh - 4, S, 4); }
    } else if (style === 'glass') {
      g.fillStyle = '#596b7c'; g.fillRect(0, 0, S, S);
    } else {
      g.fillStyle = '#efe7d8'; g.fillRect(0, 0, S, S); speckle(g, S, S, 4000, ['#ddd3c0', '#fbf6ec'], 3, 0.35);
      for (let y = 0; y < S; y += fh) { g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, y + fh - 6, S, 3); }
    }
    drawWindows(g, 'albedo');
  });
  const emit = canvas(S, S, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); drawWindows(g, 'emit'); });
  const rough = canvas(S, S, (g) => { g.fillStyle = style === 'glass' ? '#606060' : '#e6e6e6'; g.fillRect(0, 0, S, S); drawWindows(g, 'rough'); });
  return { map: tex(map), emissiveMap: tex(emit), roughnessMap: tex(rough, false) };
}

/* ---------- Shopfronts: one tile = one 6.4 m shop, 4.2 m tall ---------- */
export function shopfront(): { map: THREE.Texture; emissiveMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const W = 512, H = 336;
  const draw = (g: Ctx, mode: 'albedo' | 'emit' | 'rough') => {
    if (mode === 'albedo') { g.fillStyle = '#3a3f48'; g.fillRect(0, 0, W, H); g.fillStyle = '#2a2e35'; g.fillRect(0, 0, W, 64); }
    else { g.fillStyle = mode === 'emit' ? '#000' : '#d0d0d0'; g.fillRect(0, 0, W, H); }
    const gx = 24, gy = 84, gw = 300, gh = 226, dx = 352, dw = 130;
    if (mode === 'albedo') {
      let gr = g.createLinearGradient(0, gy, 0, gy + gh); gr.addColorStop(0, '#c9dcea'); gr.addColorStop(0.35, '#6f8aa0'); gr.addColorStop(1, '#3a4b5b');
      g.fillStyle = gr; g.fillRect(gx, gy, gw, gh); g.fillRect(dx, gy, dw, gh);
      g.fillStyle = '#d7d2c6'; g.fillRect(gx - 6, gy - 6, gw + 12, 6); g.fillRect(gx + gw / 2 - 3, gy, 6, gh); g.fillRect(dx + dw / 2 - 2, gy + 10, 4, gh - 10);
      g.fillStyle = '#c8a24a'; g.fillRect(dx + dw - 20, gy + gh * 0.55, 6, 22);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(gx + 20, gy); g.lineTo(gx + 90, gy); g.lineTo(gx + 20, gy + 120); g.fill();
      g.fillStyle = '#585e66'; g.fillRect(0, H - 16, W, 16);
    } else if (mode === 'emit') { g.fillStyle = '#ffdca0'; g.fillRect(gx, gy, gw, gh); g.fillStyle = '#ffe9c4'; g.fillRect(dx, gy, dw, gh); }
    else { g.fillStyle = '#1e1e1e'; g.fillRect(gx, gy, gw, gh); g.fillRect(dx, gy, dw, gh); }
  };
  return { map: tex(canvas(W, H, (g) => draw(g, 'albedo'))), emissiveMap: tex(canvas(W, H, (g) => draw(g, 'emit'))), roughnessMap: tex(canvas(W, H, (g) => draw(g, 'rough')), false) };
}

/* ---------- Shop sign atlas: 4 x 8 cells, one invented shop name each ---------- */
export const SHOP_NAMES = ['Median Bakery', 'Outlier Books', 'The Long Tail', 'Prior & Co', 'Sigma Coffee', 'Residual Records', 'Mode Tailors', 'Kernel Café', 'Variance Hardware', 'Null Hypothesis Bar', 'Gradient Florist', 'Lasso Barbers', 'Ridge Pharmacy', 'Epoch Bikes', 'Bayes & Sons', 'Quartile Deli', 'Tensor Toys', 'Markov Laundry', 'Random Forest Plants', 'Cluster Noodles', 'P-Value Pawn', 'Entropy Vintage', 'Softmax Shoes', 'Logit Opticians', 'Matrix Framing', 'Sampler Sweets', 'Odds & Ends', 'Bin Width Grocers', 'Delta Dry Cleaning', 'Lambda Launderette', 'Seed & Grain', 'Confidence Interiors'];
export function signAtlas(): THREE.Texture {
  const cw = 256, ch = 64;
  const bgs = ['#1f3b5c', '#5c1f2e', '#1f5c45', '#3d2a5c', '#2b2b2b', '#7a4a12', '#0f4d57', '#5c3d1f'];
  return tex(canvas(cw * 4, ch * 8, (g) => {
    SHOP_NAMES.forEach((n, i) => {
      const x = (i % 4) * cw, y = Math.floor(i / 4) * ch; g.fillStyle = bgs[i % bgs.length]; g.fillRect(x, y, cw, ch);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.strokeRect(x + 4, y + 4, cw - 8, ch - 8);
      g.fillStyle = '#f6efe0'; g.font = `600 ${n.length > 16 ? 22 : 28}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(n.toUpperCase(), x + cw / 2, y + ch / 2 + 1);
    });
  }), true, false);
}

/* ---------- Ground materials ---------- */
export function asphalt(): THREE.Texture {
  return tex(canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#34363c'; g.fillRect(0, 0, w, h); speckle(g, w, h, 16000, ['#2a2c31', '#43454b', '#4b4d52', '#303236'], 2, 0.6);
    g.strokeStyle = 'rgba(20,20,24,0.5)'; g.lineWidth = 1.5; for (let i = 0; i < 7; i++) { g.beginPath(); let x = rnd() * w, y = rnd() * h; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 50; y += (rnd() - 0.5) * 50; g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 40, 10 + rnd() * 20, rnd() * 3, 0, 7); g.fill(); }
  }));
}
export function paving(base = '#a8a397', joint = 'rgba(70,65,58,0.45)', slab = 64): THREE.Texture {
  return tex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += slab) for (let x = 0; x < w; x += slab) { const v = (rnd() - 0.5) * 18; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 120})`; g.fillRect(x, y, slab, slab); }
    speckle(g, w, h, 3000, ['#8f8a80', '#d8d3c8'], 2, 0.35);
    g.fillStyle = joint; for (let y = 0; y < h; y += slab) g.fillRect(0, y, w, 2); for (let x = 0; x < w; x += slab) g.fillRect(x, 0, 2, h);
  }));
}
export function grass(): THREE.Texture {
  return tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#6d8f4e'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, ['#5b7d40', '#7fa35c', '#86a865', '#4e6e37'], 2, 0.55); }));
}
export function roofGravel(): THREE.Texture {
  return tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#7b7f86'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, ['#6a6e75', '#8e9299', '#5a5d63'], 2, 0.6); }));
}
export function roofTiles(): THREE.Texture {
  return tex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#9c4f3a'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -12 : 0; x < w; x += 24) { const v = rnd() * 30 - 15; g.fillStyle = `rgb(${160 + v},${80 + v / 2},${60 + v / 2})`; g.beginPath(); g.ellipse(x + 12, y + 10, 12, 9, 0, 0, Math.PI); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let y = 15; y < h; y += 16) g.fillRect(0, y, w, 1);
  }));
}
/** Tangent-space normal map from a smooth noise height field, for water. */
export function waterNormals(): THREE.Texture {
  const S = 256, hgt = new Float32Array(S * S);
  const waves = Array.from({ length: 9 }, () => ({ kx: Math.round((rnd() - 0.5) * 16), ky: Math.round((rnd() - 0.5) * 16), p: rnd() * 6.28, a: 0.4 + rnd() }));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let v = 0; for (const w of waves) v += w.a * Math.sin(((w.kx * x + w.ky * y) / S) * 6.283 + w.p); hgt[y * S + x] = v; }
  const c = canvas(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x - 1 + S) % S)], dy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
      const n = new THREE.Vector3(-dx * 0.5, -dy * 0.5, 1).normalize(); const i = (y * S + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  return tex(c, false);
}
/** Soft radial gradient used for lamp light pools, contact shadows and glows. */
export function radial(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.Texture {
  return tex(canvas(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }), true, false);
}
/** District sign or poster panel. */
export function panel(lines: string[], opts: { w?: number; h?: number; bg?: string; fg?: string; accent?: string; small?: boolean } = {}): THREE.Texture {
  const w = opts.w || 512, h = opts.h || 160;
  return tex(canvas(w, h, (g) => {
    g.fillStyle = opts.bg || '#0e1726'; g.fillRect(0, 0, w, h); g.fillStyle = opts.accent || '#ffc531'; g.fillRect(0, 0, w, 10);
    g.textBaseline = 'top'; g.fillStyle = opts.accent || '#ffc531'; g.font = `600 ${opts.small ? 22 : 26}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.fillText(lines[0].toUpperCase(), 22, 26);
    g.fillStyle = opts.fg || '#e8edf4'; g.font = `700 ${opts.small ? 40 : 62}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    lines.slice(1).forEach((l, i) => g.fillText(l, 20, 58 + i * (opts.small ? 44 : 64)));
  }), true, false);
}
/** Striped market awning canvas. */
export function stripes(a: string, b: string): THREE.Texture {
  return tex(canvas(64, 64, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 8, 0, 8, 64); } }));
}
