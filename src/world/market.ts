// The Datapolis market: four fictional companies and an index fund, priced by a one-factor model of random walks
// (geometric Brownian motion with a common market factor, after Sharpe's single-index model, 1963). One tick is one
// game hour. Pure: no three.js, so it can be unit-tested and saved as plain numbers.
//   return_i = mu_i + beta_i * m + sigma_i * e_i,   m ~ N(0, MKT^2), e_i ~ N(0, 1)
// The index fund holds all four equally, so the companies' own noise partly cancels and the fund moves mostly with
// the market factor: lower volatility for a similar average return (diversification).

export type Ticker = { sym: string; name: string; mu: number; beta: number; sigma: number; blurb: string };
export const TICKERS: Ticker[] = [
  { sym: 'TPAI', name: 'Tech Park AI', mu: 0.0016, beta: 1.6, sigma: 0.03, blurb: 'Fast-growing, very volatile.' },
  { sym: 'HBRF', name: 'Harbour Freight', mu: 0.0007, beta: 1.0, sigma: 0.012, blurb: 'Steady shipping business.' },
  { sym: 'RVEN', name: 'Riverside Energy', mu: 0.0005, beta: 0.5, sigma: 0.009, blurb: 'Dull and dependable.' },
  { sym: 'BZRB', name: 'Bazaar Brands', mu: 0.0009, beta: 1.2, sigma: 0.02, blurb: 'Shops and stalls; swings with the city.' },
];
export const INDEX = { sym: 'CITY', name: 'City Index Fund', blurb: 'All four companies, equal weights.' };
const MKT = 0.008, FEE = 0.005, HIST = 168; // market factor's sd per tick; 0.5% a trade; a week of hourly prices kept

export type MarketState = { tick: number; seed: number; px: Record<string, number>; hist: Record<string, number[]>; hold: Record<string, number>; cost: Record<string, number> };

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function gauss(r: () => number) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

export function newMarket(seed = 20261201): MarketState {
  const st: MarketState = { tick: 0, seed, px: {}, hist: {}, hold: {}, cost: {} };
  const start: Record<string, number> = { TPAI: 42, HBRF: 18, RVEN: 25, BZRB: 12 };
  for (const t of TICKERS) { st.px[t.sym] = start[t.sym]; st.hist[t.sym] = []; }
  st.px[INDEX.sym] = 100; st.hist[INDEX.sym] = [];
  // a week of history so the charts and estimates have something to show
  for (let i = 0; i < HIST; i++) step(st);
  return st;
}
/** One game hour. The index fund rebalances to equal weights each hour, so its return is the average return. */
export function step(st: MarketState) {
  const r = rng(st.seed + st.tick * 7919), m = gauss(r) * MKT; let avg = 0;
  for (const t of TICKERS) {
    const ret = t.mu + t.beta * m + t.sigma * gauss(r);
    st.px[t.sym] = Math.max(0.5, st.px[t.sym] * Math.exp(ret - 0.5 * (t.sigma ** 2 + (t.beta * MKT) ** 2)) ); avg += ret / TICKERS.length;
  }
  st.px[INDEX.sym] *= Math.exp(avg - 0.5 * MKT ** 2);
  for (const k of Object.keys(st.px)) { const h = st.hist[k]; h.push(+st.px[k].toFixed(4)); if (h.length > HIST) h.shift(); }
  st.tick++;
}
export const SYMS = () => [INDEX.sym, ...TICKERS.map((t) => t.sym)];
export const nameOf = (sym: string) => (sym === INDEX.sym ? INDEX.name : TICKERS.find((t) => t.sym === sym)?.name ?? sym);
export const blurbOf = (sym: string) => (sym === INDEX.sym ? INDEX.blurb : TICKERS.find((t) => t.sym === sym)?.blurb ?? '');

/** Buy (n > 0) or sell (n < 0) whole shares at the current price, paying the fee. Returns the cash change. */
export function trade(st: MarketState, sym: string, n: number, cash: number): { cash: number; ok: boolean; fee: number } {
  const p = st.px[sym], have = st.hold[sym] ?? 0; n = Math.trunc(n);
  if (!n || (n < 0 && -n > have)) return { cash: 0, ok: false, fee: 0 };
  const gross = Math.abs(n) * p, fee = Math.max(1, gross * FEE);
  if (n > 0 && gross + fee > cash) return { cash: 0, ok: false, fee };
  if (n > 0) st.cost[sym] = (st.cost[sym] ?? 0) + gross + fee; else st.cost[sym] = (st.cost[sym] ?? 0) * (1 + n / have);
  st.hold[sym] = have + n; if (!st.hold[sym]) { delete st.hold[sym]; delete st.cost[sym]; }
  return { cash: n > 0 ? -(gross + fee) : gross - fee, ok: true, fee };
}
export function value(st: MarketState) { return Object.entries(st.hold).reduce((s, [k, n]) => s + n * st.px[k], 0); }

/** What the price history says: mean and volatility of hourly log returns, with the mean's standard error. */
export function stats(h: number[]) {
  const r: number[] = []; for (let i = 1; i < h.length; i++) r.push(Math.log(h[i] / h[i - 1]));
  const n = r.length; if (n < 2) return { n, mean: 0, sd: 0, se: 0 };
  const mean = r.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, mean, sd, se: sd / Math.sqrt(n) };
}
