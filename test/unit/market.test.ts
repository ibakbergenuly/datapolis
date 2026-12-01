// The market (src/world/market.ts): prices stay positive, the index fund is less volatile than its companies
// (diversification), trades charge the fee and keep holdings consistent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMarket, step, trade, value, stats, TICKERS, INDEX } from '../../src/world/market.ts';

test('a long run: positive prices, index less volatile than the average company', () => {
  const st = newMarket(42); const vols: Record<string, number[]> = {};
  for (let w = 0; w < 30; w++) { for (let i = 0; i < 168; i++) step(st); for (const k of Object.keys(st.hist)) (vols[k] ??= []).push(stats(st.hist[k]).sd); }
  for (const k of Object.keys(st.px)) assert.ok(st.px[k] > 0);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const idx = avg(vols[INDEX.sym]), cos = avg(TICKERS.map((t) => avg(vols[t.sym])));
  assert.ok(idx < cos * 0.8, `index ${idx} vs companies ${cos}`);
});
test('the same seed gives the same prices', () => {
  const a = newMarket(7), b = newMarket(7); for (let i = 0; i < 50; i++) { step(a); step(b); } assert.deepEqual(a.px, b.px);
});
test('trades: fee charged, cannot overspend or oversell, holdings and value consistent', () => {
  const st = newMarket(3), p = st.px.HBRF;
  const buy = trade(st, 'HBRF', 10, 1000); assert.ok(buy.ok); assert.ok(Math.abs(-buy.cash - (10 * p + Math.max(1, 10 * p * 0.005))) < 1e-9);
  assert.equal(st.hold.HBRF, 10); assert.ok(Math.abs(value(st) - 10 * p) < 1e-9);
  assert.equal(trade(st, 'HBRF', -11, 0).ok, false); assert.equal(trade(st, 'TPAI', 1000, 50).ok, false);
  const sell = trade(st, 'HBRF', -10, 0); assert.ok(sell.ok); assert.ok(sell.cash < 10 * p); assert.equal(st.hold.HBRF, undefined);
});
