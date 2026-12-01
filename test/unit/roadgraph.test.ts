// Street graph and courier orders (src/world/roadgraph.ts): routes follow the roads, and the exhaustive search for the
// best drop order really is the best (checked against every permutation) and never loses to nearest-neighbour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoadGraph, bestOrder, nearestOrder, tourLen, type Pt } from '../../src/world/roadgraph.ts';

// the city's streets (a copy of layout.ts's ROADS_H / ROADS_V, which imports three.js)
const H = [{ z: -50, x0: -344, x1: 82 }, { z: 0, x0: -344, x1: 236 }, { z: 50, x0: -344, x1: 236 }, { z: -116, x0: -344, x1: 236 }, { z: 172, x0: -150, x1: 48 }, { z: -176, x0: -344, x1: 236 }];
const V = [{ x: -60, z0: -236, z1: 72 }, { x: 0, z0: -236, z1: 214 }, { x: 60, z0: -236, z1: 72 }, { x: -120, z0: -236, z1: 214 }, { x: -180, z0: -236, z1: 72 }, { x: 150, z0: -236, z1: -88 }, { x: 200, z0: -236, z1: 72 }, { x: -240, z0: -236, z1: 72 }, { x: -300, z0: -236, z1: 72 }];
const G = new RoadGraph(H, V);
const manhattan = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

test('every node is connected to every other', () => {
  const seen = new Set([0]), stack = [0];
  while (stack.length) for (const [j] of G.adj[stack.pop()!]) if (!seen.has(j)) { seen.add(j); stack.push(j); }
  assert.equal(seen.size, G.nodes.length);
});
test('a route on one straight road is that stretch of road', () => {
  const r = G.route([10, 0], [150, 0]); assert.ok(Math.abs(r.len - 140) < 1e-6, String(r.len));
});
test('routes run along roads: consecutive points share x or z, and never beat the grid distance', () => {
  let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let k = 0; k < 200; k++) {
    const a: Pt = [-340 + rnd() * 570, -230 + rnd() * 290], b: Pt = [-340 + rnd() * 570, -230 + rnd() * 290], r = G.route(a, b);
    for (let i = 2; i < r.pts.length - 1; i++) { const [p, q] = [r.pts[i - 1], r.pts[i]]; assert.ok(p[0] === q[0] || p[1] === q[1], JSON.stringify(r.pts)); }
    const sa = G.snap(...a), sb = G.snap(...b); assert.ok(r.len + 1e-6 >= manhattan([sa.x, sa.z], [sb.x, sb.z]) + sa.d + sb.d - 1e-6);
  }
});
test('a blocked edge forces a detour', () => {
  const B = new RoadGraph(H, V, ([ax, az], [bx, bz]) => ax === 0 && bx === 0 && Math.min(az, bz) === -50 && Math.max(az, bz) === 0);
  assert.ok(B.route([0, -45], [0, -5]).len > 40 + 50, 'should go round');
});
test('bestOrder is the true optimum and nearest-neighbour is never better', () => {
  let s = 11; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let k = 0; k < 40; k++) {
    const pts: Pt[] = Array.from({ length: 6 }, () => [rnd() * 400, rnd() * 300]), d = (i: number, j: number) => manhattan(pts[i], pts[j]);
    const best = bestOrder(5, d), nn = nearestOrder(5, d);
    let brute = Infinity; const perm = (a: number[], r: number[]) => { if (!r.length) { brute = Math.min(brute, tourLen(0, a, d)); return; } r.forEach((x, i) => perm([...a, x], [...r.slice(0, i), ...r.slice(i + 1)])); };
    perm([], [1, 2, 3, 4, 5]);
    assert.ok(Math.abs(best.len - brute) < 1e-9); assert.ok(Math.abs(tourLen(0, best.order, d) - best.len) < 1e-9); assert.ok(nn.len >= best.len - 1e-9);
  }
});
