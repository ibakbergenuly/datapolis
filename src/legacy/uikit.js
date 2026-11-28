// UI kit. Unchanged from v1 apart from the export line.
/* ===================== UI kit: DOM, charts, choice blocks ===================== */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(Infinity).forEach((k) => { if (k == null || k === false) return; e.append(k.nodeType ? k : document.createTextNode(String(k))); });
  return e;
}
const F = {
  pct: (x, d = 1) => (x * 100).toFixed(d) + '%',
  gbp: (x) => (x < 0 ? '−£' : '£') + Math.abs(Math.round(x)).toLocaleString('en-GB'),
  n: (x, d = 2) => Number(x).toFixed(d),
  int: (x) => Math.round(x).toLocaleString('en-GB'),
};
const COL = {};
function readTokens() { const cs = getComputedStyle(document.documentElement); ['paper', 'muted', 'line', 'signal', 'go', 'stop', 'info', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'ink', 'ink-2', 'ink-3'].forEach((k) => (COL[k] = cs.getPropertyValue('--' + k).trim())); }
function alpha(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

function niceStep(range, n) { const raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }

/* Canvas chart with linear/log axes, theme colours, drag hooks, auto-resize */
function Plot(parent, o) {
  const p = Object.assign({ height: 240, x: [0, 1], y: [0, 1], xlog: false, ylog: false, m: { l: 54, r: 14, t: 12, b: 38 }, xfmt: (v) => +v.toPrecision(3), yfmt: (v) => +v.toPrecision(3), xlabel: '', ylabel: '', grid: true }, o);
  const c = h('canvas', { class: 'plot', role: 'img', 'aria-label': o.aria || 'chart' }); parent.append(c);
  const g = c.getContext('2d'); p.c = c; p.g = g; let lastFn = null;
  const T = (v, log) => (log ? Math.log10(Math.max(v, 1e-12)) : v);
  p.sx = (v) => p.m.l + (T(v, p.xlog) - T(p.x[0], p.xlog)) / (T(p.x[1], p.xlog) - T(p.x[0], p.xlog)) * (p.w - p.m.l - p.m.r);
  p.sy = (v) => p.h - p.m.b - (T(v, p.ylog) - T(p.y[0], p.ylog)) / (T(p.y[1], p.ylog) - T(p.y[0], p.ylog)) * (p.h - p.m.t - p.m.b);
  p.ix = (px) => { const f = (px - p.m.l) / (p.w - p.m.l - p.m.r); const v = T(p.x[0], p.xlog) + f * (T(p.x[1], p.xlog) - T(p.x[0], p.xlog)); return p.xlog ? 10 ** v : v; };
  p.iy = (py) => { const f = (p.h - p.m.b - py) / (p.h - p.m.t - p.m.b); const v = T(p.y[0], p.ylog) + f * (T(p.y[1], p.ylog) - T(p.y[0], p.ylog)); return p.ylog ? 10 ** v : v; };
  function size() { const w = c.clientWidth || parent.clientWidth || 600; const dpr = Math.min(devicePixelRatio || 1, 2); c.width = Math.round(w * dpr); c.height = Math.round(p.height * dpr); c.style.height = p.height + 'px'; p.w = w; p.h = p.height; g.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function ticks(r, log, n) {
    if (log) { const out = []; for (let e = Math.ceil(Math.log10(r[0])); e <= Math.floor(Math.log10(r[1])); e++) out.push(10 ** e); return out; }
    const st = niceStep(r[1] - r[0], n), out = []; for (let v = Math.ceil(r[0] / st) * st; v <= r[1] + st * 1e-6; v += st) out.push(+v.toPrecision(10)); return out;
  }
  function axes() {
    g.clearRect(0, 0, p.w, p.h); g.font = '11px "JetBrains Mono", monospace'; g.lineWidth = 1;
    const x0 = p.m.l, x1 = p.w - p.m.r, y0 = p.m.t, y1 = p.h - p.m.b;
    g.fillStyle = COL.muted; g.strokeStyle = alpha(COL.line.length === 7 ? COL.line : '#2c3f5e', 0.7);
    g.textAlign = 'center'; g.textBaseline = 'top';
    ticks(p.x, p.xlog, p.w < 420 ? 4 : 6).forEach((v) => { const X = p.sx(v); if (X < x0 - 1 || X > x1 + 1) return; if (p.grid) { g.beginPath(); g.moveTo(X, y0); g.lineTo(X, y1); g.stroke(); } g.fillText(p.xfmt(v), X, y1 + 5); });
    g.textAlign = 'right'; g.textBaseline = 'middle';
    ticks(p.y, p.ylog, 4).forEach((v) => { const Y = p.sy(v); if (Y < y0 - 1 || Y > y1 + 1) return; if (p.grid) { g.beginPath(); g.moveTo(x0, Y); g.lineTo(x1, Y); g.stroke(); } g.fillText(p.yfmt(v), x0 - 6, Y); });
    g.strokeStyle = COL.muted; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y1); g.lineTo(x1, y1); g.stroke();
    g.font = '12px "Public Sans", sans-serif'; g.fillStyle = COL.muted; g.textAlign = 'center'; g.textBaseline = 'bottom';
    if (p.xlabel) g.fillText(p.xlabel, (x0 + x1) / 2, p.h - 2);
    if (p.ylabel) { g.save(); g.translate(10, (y0 + y1) / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle'; g.fillText(p.ylabel, 0, 0); g.restore(); }
  }
  p.clip = (fn) => { g.save(); g.beginPath(); g.rect(p.m.l, p.m.t, p.w - p.m.l - p.m.r, p.h - p.m.t - p.m.b); g.clip(); fn(); g.restore(); };
  p.line = (xs, ys, col, w = 2, dash) => { p.clip(() => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); xs.forEach((x, i) => { const X = p.sx(x), Y = p.sy(ys[i]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.stroke(); g.setLineDash([]); }); };
  p.area = (xs, ys, col, a = 0.3) => { p.clip(() => { g.fillStyle = alpha(col, a); g.beginPath(); g.moveTo(p.sx(xs[0]), p.sy(p.ylog ? p.y[0] : 0)); xs.forEach((x, i) => g.lineTo(p.sx(x), p.sy(ys[i]))); g.lineTo(p.sx(xs[xs.length - 1]), p.sy(p.ylog ? p.y[0] : 0)); g.closePath(); g.fill(); }); };
  p.dots = (pts, col, r = 3.2, hollow = false) => { p.clip(() => { g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 1.5; pts.forEach(([x, y]) => { g.beginPath(); g.arc(p.sx(x), p.sy(y), r, 0, Math.PI * 2); hollow ? g.stroke() : g.fill(); }); }); };
  p.cross = (pts, col, r = 3.5) => { p.clip(() => { g.strokeStyle = col; g.lineWidth = 1.6; pts.forEach(([x, y]) => { const X = p.sx(x), Y = p.sy(y); g.beginPath(); g.moveTo(X - r, Y - r); g.lineTo(X + r, Y + r); g.moveTo(X + r, Y - r); g.lineTo(X - r, Y + r); g.stroke(); }); }); };
  p.vline = (x, col, label, dash = [5, 4], w = 1.6) => { const X = p.sx(x); if (X < p.m.l - 1 || X > p.w - p.m.r + 1) return; g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); g.moveTo(X, p.m.t); g.lineTo(X, p.h - p.m.b); g.stroke(); g.setLineDash([]); if (label) { g.font = '600 11px "Public Sans", sans-serif'; g.fillStyle = col; const right = X > p.w * 0.7; g.textAlign = right ? 'right' : 'left'; g.textBaseline = 'top'; g.fillText(label, X + (right ? -5 : 5), p.m.t + 2); } };
  p.bars = (edges, counts, col, a = 0.8) => { p.clip(() => { g.fillStyle = alpha(col, a); counts.forEach((cnt, i) => { if (!cnt) return; const X0 = p.sx(edges[i]), X1 = p.sx(edges[i + 1]), Y = p.sy(cnt), Y0 = p.sy(p.y[0]); g.fillRect(X0 + 0.5, Y, Math.max(1, X1 - X0 - 1), Y0 - Y); }); }); };
  p.band = (a, b, col, al = 0.16) => { p.clip(() => { g.fillStyle = alpha(col, al); g.fillRect(p.sx(a), p.m.t, p.sx(b) - p.sx(a), p.h - p.m.t - p.m.b); }); };
  p.text = (s, x, y, col, align = 'left', font = '600 12px "Public Sans", sans-serif') => { g.font = font; g.fillStyle = col; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); };
  p.handle = (x, col) => { const X = p.sx(x), Y = p.h - p.m.b; g.fillStyle = col; g.beginPath(); g.moveTo(X, Y - 2); g.lineTo(X - 7, Y + 10); g.lineTo(X + 7, Y + 10); g.closePath(); g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(X, p.m.t); g.lineTo(X, Y); g.stroke(); };
  p.draw = (fn) => { lastFn = fn; size(); axes(); fn && fn(p, g); };
  p.redraw = () => p.draw(lastFn);
  p.drag = (hooks) => {
    let on = false;
    const loc = (e) => { const r = c.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top; return [p.ix(px), p.iy(py), px, py]; };
    c.addEventListener('pointerdown', (e) => { const l = loc(e); if (hooks.down && hooks.down(...l) === false) return; on = true; c.setPointerCapture(e.pointerId); e.preventDefault(); });
    c.addEventListener('pointermove', (e) => { if (on && hooks.move) hooks.move(...loc(e)); });
    const end = () => { if (on && hooks.up) hooks.up(); on = false; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  };
  size();
  if (window.ResizeObserver) { let lw = 0; new ResizeObserver(() => { if (c.clientWidth && Math.abs(c.clientWidth - lw) > 2) { lw = c.clientWidth; p.redraw(); } }).observe(c); }
  return p;
}

function histogram(vals, lo, hi, bins) { const e = [], cnt = Array(bins).fill(0); for (let i = 0; i <= bins; i++) e.push(lo + (hi - lo) * i / bins); vals.forEach((v) => { const k = Math.floor((v - lo) / (hi - lo) * bins); if (k >= 0 && k < bins) cnt[k]++; else if (v === hi) cnt[bins - 1]++; }); return { e, cnt }; }

function slider(label, { min, max, step, value, fmt = (v) => v, id, oninput }) {
  const out = h('output', {}, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value, id, 'aria-label': label });
  inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); oninput && oninput(+inp.value); });
  const wrap = h('label', {}, label, inp, out); wrap.input = inp; wrap.out = out; return wrap;
}
function note(kind, html) { return h('div', { class: 'note ' + (kind || ''), html }); }
function stat(l, v, id) { return h('div', { class: 'stat' }, h('span', { class: 'l' }, l), h('span', { class: 'v', id }, v)); }

/* A multiple-option block used for framing, method and metric choices.
   Options: {t, s (0..1), fb, trap?:[key,text], apply?(st)} */
function choiceBlock(ctx, { key, label, prompt, options, weight = 1, onPick }) {
  const wrap = h('div', { class: 'card' }); if (prompt) wrap.append(h('div', { class: 'lede', html: prompt }));
  const list = h('div', { class: 'opts', role: 'group', 'aria-label': label || prompt });
  const btns = options.map((o, i) => {
    const fb = h('span', { class: 'fb' });
    const b = h('button', { class: 'opt', type: 'button', id: `opt-${key}-${i}` }, h('span', {}, o.t), fb); b._fb = fb;
    b.addEventListener('click', () => {
      btns.forEach((x) => (x.disabled = true));
      const s = typeof o.s === 'function' ? o.s(ctx.st) : o.s;
      b.classList.add(s >= 1 ? 'ok' : s > 0 ? 'part' : 'bad'); fb.textContent = o.fb || '';
      if (s < 1) { const best = options.findIndex((q) => (typeof q.s === 'function' ? q.s(ctx.st) : q.s) >= 1); if (best >= 0) { btns[best].classList.add('ok'); btns[best]._fb.textContent = 'Best answer. ' + (options[best].fb || ''); } }
      ctx.process(key, label || 'Choice', s, weight);
      if (o.trap) ctx.trap(o.trap[0], o.trap[1]);
      if (o.apply) o.apply(ctx.st);
      onPick && onPick(o, s);
    });
    return b;
  });
  list.append(...btns); wrap.append(list); return wrap;
}

export { $, h, F, COL, readTokens, alpha, niceStep, Plot, histogram, slider, note, stat, choiceBlock };
