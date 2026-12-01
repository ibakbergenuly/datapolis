// The street network as a graph, for the GPS and the jobs (jobs.ts): intersections and road ends are nodes, the road
// between two neighbouring nodes is an edge. Points off the network snap to the nearest road. Shortest paths by
// Dijkstra (1959); the courier's best drop order by trying every order (fine up to 7 stops: 5,040 orders), and the
// nearest-neighbour heuristic it is compared with.

export type Pt = [number, number];
type Road = { h: boolean; c: number; a: number; b: number }; // h: runs along x at z = c, from a to b; else along z at x = c
type Snap = { road: number; t: number; x: number; z: number; d: number };

export class RoadGraph {
  roads: Road[] = []; nodes: Pt[] = []; adj: [number, number][][] = []; // adj[i] = [j, length]
  /** Per road, its nodes sorted along it: [position along the road, node index]. */
  private along: [number, number][][] = [];
  constructor(ROADS_H: { z: number; x0: number; x1: number }[], ROADS_V: { x: number; z0: number; z1: number }[], blocked: (a: Pt, b: Pt) => boolean = () => false) {
    this.roads = [...ROADS_H.map((r) => ({ h: true, c: r.z, a: r.x0, b: r.x1 })), ...ROADS_V.map((r) => ({ h: false, c: r.x, a: r.z0, b: r.z1 }))];
    const key = new Map<string, number>(), node = (x: number, z: number) => { const k = `${Math.round(x * 10)},${Math.round(z * 10)}`; let i = key.get(k); if (i == null) { i = this.nodes.length; this.nodes.push([x, z]); this.adj.push([]); key.set(k, i); } return i; };
    this.along = this.roads.map(() => []);
    this.roads.forEach((r, i) => { this.along[i].push([r.a, r.h ? node(r.a, r.c) : node(r.c, r.a)], [r.b, r.h ? node(r.b, r.c) : node(r.c, r.b)]); });
    this.roads.forEach((h, i) => { if (!h.h) return; this.roads.forEach((v, j) => {
      if (v.h || v.c < h.a || v.c > h.b || h.c < v.a || h.c > v.b) return;
      const n = node(v.c, h.c); this.along[i].push([v.c, n]); this.along[j].push([h.c, n]);
    }); });
    this.along.forEach((l) => { l.sort((p, q) => p[0] - q[0]); for (let k = l.length - 1; k > 0; k--) if (l[k][1] === l[k - 1][1]) l.splice(k, 1); });
    this.along.forEach((l) => { for (let k = 1; k < l.length; k++) {
      const [ia, ib] = [l[k - 1][1], l[k][1]], A = this.nodes[ia], B = this.nodes[ib]; if (blocked(A, B)) continue;
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]); this.adj[ia].push([ib, len]); this.adj[ib].push([ia, len]);
    } });
  }
  /** The nearest point on any road's centre line. */
  snap(x: number, z: number): Snap {
    let best: Snap = { road: 0, t: 0, x, z, d: 1e9 };
    this.roads.forEach((r, i) => {
      const t = Math.min(r.b, Math.max(r.a, r.h ? x : z)), px = r.h ? t : r.c, pz = r.h ? r.c : t, d = Math.hypot(px - x, pz - z);
      if (d < best.d) best = { road: i, t, x: px, z: pz, d };
    });
    return best;
  }
  /** Shortest route by road from a to b: the points to drive through (centre line) and its length in metres. */
  route(a: Pt, b: Pt): { pts: Pt[]; len: number } {
    const sa = this.snap(a[0], a[1]), sb = this.snap(b[0], b[1]);
    const N = this.nodes.length, S = N, T = N + 1, extra: [number, number][][] = [[], []];
    // the two snapped points join the graph through the nodes either side of them on their road (both ways)
    const seg: number[] = [];
    const hook = (s: Snap, id: number) => {
      const l = this.along[s.road]; let k = 0; while (k < l.length - 1 && l[k + 1][0] < s.t) k++; seg[id - N] = k;
      const out: [number, number][] = [[l[k][1], Math.abs(s.t - l[k][0])]]; if (k + 1 < l.length) out.push([l[k + 1][1], Math.abs(l[k + 1][0] - s.t)]);
      // on a blocked stretch, the way out is only back to its nearer end
      if (out.length === 2 && !this.adj[l[k][1]].some(([j]) => j === l[k + 1][1])) out.splice(out[0][1] <= out[1][1] ? 1 : 0, 1);
      extra[id - N] = out; return out;
    };
    const hs = hook(sa, S), ht = hook(sb, T);
    // straight there along the same stretch of road, unless that stretch is blocked
    const l = this.along[sa.road], k = seg[0];
    const direct = sa.road === sb.road && seg[0] === seg[1] && (k + 1 >= l.length || this.adj[l[k][1]].some(([j]) => j === l[k + 1][1]));
    const nb = (i: number): [number, number][] => {
      if (i === S) return direct ? [...hs, [T, Math.abs(sa.t - sb.t)]] : hs;
      if (i === T) return [];
      const base = this.adj[i], to = ht.filter(([j]) => j === i).map(([, w]) => [T, w] as [number, number]);
      return to.length ? [...base, ...to] : base;
    };
    const dist = new Float64Array(N + 2).fill(Infinity), prev = new Int32Array(N + 2).fill(-1), done = new Uint8Array(N + 2);
    dist[S] = 0;
    for (;;) {
      let u = -1, du = Infinity; for (let i = 0; i < N + 2; i++) if (!done[i] && dist[i] < du) { du = dist[i]; u = i; }
      if (u < 0 || u === T) break; done[u] = 1;
      for (const [v, w] of nb(u)) if (du + w < dist[v]) { dist[v] = du + w; prev[v] = u; }
    }
    if (!isFinite(dist[T])) return { pts: [a, b], len: Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.4 };
    const ids: number[] = []; for (let i = T; i >= 0; i = prev[i]) ids.unshift(i);
    const pts = ids.map((i) => (i === S ? [sa.x, sa.z] : i === T ? [sb.x, sb.z] : this.nodes[i]) as Pt);
    return { pts, len: dist[T] + sa.d + sb.d };
  }
}

/** Length of a tour that starts at `start` and visits `stops` in `order`, using the distance function. */
export function tourLen(start: number, order: number[], d: (i: number, j: number) => number) { let s = 0, at = start; for (const i of order) { s += d(at, i); at = i; } return s; }

/** The best order to visit every stop, trying them all (stops are 1..n, the start is 0). */
export function bestOrder(n: number, d: (i: number, j: number) => number): { order: number[]; len: number } {
  const items = Array.from({ length: n }, (_, i) => i + 1); let best = { order: items.slice(), len: Infinity };
  const go = (path: number[], rest: number[], len: number) => {
    if (len >= best.len) return; // no point going on: already longer than the best tour found
    if (!rest.length) { best = { order: path.slice(), len }; return; }
    const at = path.length ? path[path.length - 1] : 0;
    for (let k = 0; k < rest.length; k++) { const i = rest[k]; path.push(i); go(path, [...rest.slice(0, k), ...rest.slice(k + 1)], len + d(at, i)); path.pop(); }
  };
  go([], items, 0); return best;
}

/** Nearest neighbour: always drive to the closest stop not yet visited. */
export function nearestOrder(n: number, d: (i: number, j: number) => number): { order: number[]; len: number } {
  const left = new Set(Array.from({ length: n }, (_, i) => i + 1)), order: number[] = []; let at = 0, len = 0;
  while (left.size) { let b = -1, bd = Infinity; for (const i of left) if (d(at, i) < bd) { bd = d(at, i); b = i; } order.push(b); left.delete(b); len += bd; at = b; }
  return { order, len };
}
