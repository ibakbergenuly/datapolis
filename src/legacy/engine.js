// Datapolis maths engine. Unchanged from v1 apart from this export.
/* ===================== ds-engine: pure maths, no UI ===================== */
const DS = (() => {
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rng(seed) {
    const u = mulberry32(seed >>> 0);
    const r = {
      u,
      uniform: (a = 0, b = 1) => a + (b - a) * u(),
      int: (a, b) => Math.floor(a + (b - a + 1) * u()),
      pick: (arr) => arr[Math.floor(u() * arr.length)],
      normal: (m = 0, s = 1) => { let x = 0; while (x === 0) x = u(); const y = u(); return m + s * Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * y); },
      gamma: (k) => {
        if (k < 1) return r.gamma(k + 1) * Math.pow(u(), 1 / k);
        const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
        for (;;) {
          const x = r.normal(); let v = 1 + c * x; if (v <= 0) continue; v = v * v * v;
          const U = u();
          if (U < 1 - 0.0331 * x ** 4) return d * v;
          if (Math.log(U) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
        }
      },
      beta: (a, b) => { const x = r.gamma(a), y = r.gamma(b); return x / (x + y); },
      bern: (p) => u() < p,
    };
    return r;
  }
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const mean = (a) => sum(a) / a.length;
  const sd = (a) => { const m = mean(a); return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1)); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function quantile(sorted, q) {
    const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
  }

  /* ---- Bayes ---- */
  const posterior = (base, sens, fpr) => (sens * base) / (sens * base + fpr * (1 - base));

  /* ---- Beta posterior on a grid ---- */
  function betaGrid(a, b, n = 400) {
    const xs = [], ld = [];
    for (let i = 0; i < n; i++) { const x = (i + 0.5) / n; xs.push(x); ld.push((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x)); }
    const m = Math.max(...ld); const d = ld.map((v) => Math.exp(v - m)); const z = sum(d) / n;
    return { xs, dens: d.map((v) => v / z), dx: 1 / n };
  }
  function gridMass(g, lo, hi) { let s = 0; g.xs.forEach((x, i) => { if (x >= lo && x <= hi) s += g.dens[i] * g.dx; }); return s; }
  function hpd(g, mass) {
    const idx = g.xs.map((_, i) => i).sort((i, j) => g.dens[j] - g.dens[i]);
    let s = 0, lo = 1, hi = 0;
    for (const i of idx) { s += g.dens[i] * g.dx; lo = Math.min(lo, g.xs[i]); hi = Math.max(hi, g.xs[i]); if (s >= mass) break; }
    return [lo - g.dx / 2, hi + g.dx / 2];
  }
  function lbeta(a, b) { return lgamma(a) + lgamma(b) - lgamma(a + b); }
  function lgamma(z) { // Lanczos
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
    z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
    const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  function lchoose(n, k) { return lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1); }
  function betaBinomPmf(n, a, b) { const out = []; for (let k = 0; k <= n; k++) out.push(Math.exp(lchoose(n, k) + lbeta(k + a, n - k + b) - lbeta(a, b))); return out; }

  /* ---- bootstrap ---- */
  function bootMeans(data, B, r, replace = true) {
    const n = data.length, out = [];
    for (let b = 0; b < B; b++) {
      let s = 0;
      if (replace) for (let i = 0; i < n; i++) s += data[Math.floor(r.u() * n)];
      else s = sum(data);
      out.push(s / n);
    }
    return out;
  }

  /* ---- linear models ---- */
  function ols(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
    const b = sxy / sxx; return { a: my - b * mx, b };
  }
  const mse = (a, b, xs, ys) => mean(xs.map((x, i) => (ys[i] - (a + b * x)) ** 2));
  function gdStep(a, b, xs, ys, lr) {
    let ga = 0, gb = 0; const n = xs.length;
    xs.forEach((x, i) => { const e = ys[i] - (a + b * x); ga += -2 * e / n; gb += -2 * x * e / n; });
    return [a - lr * ga, b - lr * gb];
  }
  function solve(A, y) { // Gaussian elimination, partial pivot
    const n = y.length, M = A.map((r, i) => [...r, y[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const d = M[c][c] || 1e-12;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / (r[i] || 1e-12));
  }
  function polyRidge(xs, ys, deg, lambda, center = 1.5, scale = 1.5) {
    const t = xs.map((x) => (x - center) / scale), my = mean(ys);
    const p = deg + 1, A = Array.from({ length: p }, () => Array(p).fill(0)), v = Array(p).fill(0);
    t.forEach((ti, i) => { const row = []; for (let j = 0; j < p; j++) row.push(ti ** j); for (let j = 0; j < p; j++) { v[j] += row[j] * (ys[i] - my); for (let k = 0; k < p; k++) A[j][k] += row[j] * row[k]; } });
    for (let j = 1; j < p; j++) A[j][j] += lambda * xs.length; A[0][0] += 1e-9;
    const w = solve(A, v);
    const f = (x) => { const tt = (x - center) / scale; let s = my; for (let j = 0; j < p; j++) s += w[j] * tt ** j; return s; };
    return { w, f };
  }
  const rmse = (f, xs, ys) => Math.sqrt(mean(xs.map((x, i) => (ys[i] - f(x)) ** 2)));

  /* ---- classification metrics ---- */
  function confusion(scores, labels, t) {
    let tp = 0, fp = 0, tn = 0, fn = 0;
    scores.forEach((s, i) => { const p = s >= t; if (p && labels[i]) tp++; else if (p) fp++; else if (labels[i]) fn++; else tn++; });
    const n = tp + fp + tn + fn;
    return { tp, fp, tn, fn, acc: (tp + tn) / n, prec: tp + fp ? tp / (tp + fp) : 0, rec: tp + fn ? tp / (tp + fn) : 0, fpr: fp + tn ? fp / (fp + tn) : 0 };
  }
  function roc(scores, labels) {
    const idx = scores.map((_, i) => i).sort((i, j) => scores[j] - scores[i]);
    const P = labels.filter(Boolean).length, N = labels.length - P; let tp = 0, fp = 0; const pts = [[0, 0]]; let auc = 0, px = 0, py = 0;
    for (const i of idx) { if (labels[i]) tp++; else fp++; const x = fp / N, y = tp / P; auc += (x - px) * (y + py) / 2; px = x; py = y; pts.push([x, y]); }
    return { pts, auc };
  }

  /* ---- clustering ---- */
  const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
  function assign(pts, C) { return pts.map((p) => { let b = 0, bd = Infinity; C.forEach((c, k) => { const d = d2(p, c); if (d < bd) { bd = d; b = k; } }); return b; }); }
  function update(pts, lab, C) { return C.map((c, k) => { let sx = 0, sy = 0, n = 0; pts.forEach((p, i) => { if (lab[i] === k) { sx += p[0]; sy += p[1]; n++; } }); return n ? [sx / n, sy / n] : c.slice(); }); }
  function inertia(pts, lab, C) { let s = 0; pts.forEach((p, i) => { s += d2(p, C[lab[i]]); }); return s; }
  function kppInit(pts, K, r) {
    const C = [pts[Math.floor(r.u() * pts.length)].slice()];
    while (C.length < K) {
      const ds = pts.map((p) => Math.min(...C.map((c) => d2(p, c)))); const tot = sum(ds); let x = r.u() * tot, i = 0;
      while (x > ds[i] && i < ds.length - 1) { x -= ds[i]; i++; } C.push(pts[i].slice());
    }
    return C;
  }
  function kmeans(pts, K, r, C0) {
    let C = C0 ? C0.map((c) => c.slice()) : kppInit(pts, K, r), lab = assign(pts, C);
    for (let it = 0; it < 100; it++) { const C2 = update(pts, lab, C); const lab2 = assign(pts, C2); const moved = C2.some((c, k) => d2(c, C[k]) > 1e-12); C = C2; lab = lab2; if (!moved) break; }
    return { C, lab, inertia: inertia(pts, lab, C) };
  }
  function kmeansBest(pts, K, r, restarts = 8) { let best = null; for (let i = 0; i < restarts; i++) { const m = kmeans(pts, K, r); if (!best || m.inertia < best.inertia) best = m; } return best; }
  function dbscan(pts, eps, minPts) {
    const n = pts.length, lab = Array(n).fill(undefined), e2 = eps * eps; let c = 0;
    const nb = (i) => { const o = []; for (let j = 0; j < n; j++) if (d2(pts[i], pts[j]) <= e2) o.push(j); return o; };
    for (let i = 0; i < n; i++) {
      if (lab[i] !== undefined) continue; const N = nb(i);
      if (N.length < minPts) { lab[i] = -1; continue; }
      lab[i] = c; const q = N.filter((j) => j !== i);
      while (q.length) { const j = q.shift(); if (lab[j] === -1) lab[j] = c; if (lab[j] !== undefined) continue; lab[j] = c; const Nj = nb(j); if (Nj.length >= minPts) q.push(...Nj); }
      c++;
    }
    return lab;
  }

  return { rng, sum, mean, sd, clamp, quantile, posterior, betaGrid, gridMass, hpd, betaBinomPmf, bootMeans, ols, mse, gdStep, polyRidge, rmse, confusion, roc, assign, update, inertia, kppInit, kmeans, kmeansBest, dbscan, d2 };
})();

export { DS };
