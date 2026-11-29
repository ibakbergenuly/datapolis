// Probability tools shared by the poker lessons and bots: counting, outs, pot odds, expected value and equity.
// Every figure is computed from the cards; nothing here is a lookup table of quoted values.
import { type Card, type Rng, fullDeck, rankOf, suitOf } from './cards.ts';
import { handValue, categoryOf } from './evaluate.ts';

/** Binomial coefficient C(n, k), exact for the sizes poker needs. */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** The cards not in `known`. */
export const unseen = (known: Card[]) => { const k = new Set(known); return fullDeck().filter((c) => !k.has(c)); };

/** Starting-hand classes: 'AA', 'AKs', 'AKo'. 169 classes covering all 1,326 two-card hands. */
export function handClass(hole: Card[]): string {
  const R = '23456789TJQKA';
  const [a, b] = rankOf(hole[0]) >= rankOf(hole[1]) ? hole : [hole[1], hole[0]];
  if (rankOf(a) === rankOf(b)) return R[rankOf(a)] + R[rankOf(b)];
  return R[rankOf(a)] + R[rankOf(b)] + (suitOf(a) === suitOf(b) ? 's' : 'o');
}
/** Number of two-card combinations in a class: 6 for a pair, 4 suited, 12 offsuit. */
export const classCombos = (cls: string) => (cls.length === 2 ? 6 : cls[2] === 's' ? 4 : 12);
/** Probability of being dealt a hand of this class: combinations / C(52, 2). */
export const classProbability = (cls: string) => classCombos(cls) / choose(52, 2);

/** Probability that at least one of `outs` cards arrives among the next `draws` cards from `unseenCount` unseen. */
export function hitProbability(outs: number, unseenCount: number, draws: number): number {
  return 1 - choose(unseenCount - outs, draws) / choose(unseenCount, draws);
}

/** Unseen cards that would lift the hand to at least `category` (default: any category above its current one). */
export function outs(hole: Card[], board: Card[], category?: number): Card[] {
  const now = categoryOf(handValue([...hole, ...board]));
  const target = category ?? now + 1;
  return unseen([...hole, ...board]).filter((c) => categoryOf(handValue([...hole, ...board, c])) >= target);
}

/** Share of the final pot a call must win to break even: call / (pot + call). `pot` includes the bet being called. */
export const potOdds = (call: number, pot: number) => call / (pot + call);
/** Expected chips from calling, relative to folding: win the pot plus the call with probability `equity`, lose the call otherwise. */
export const callEV = (equity: number, call: number, pot: number) => equity * (pot + call) - call;

export interface Equity {
  /** Per hand: probability of winning outright, of tying, and equity (wins plus split shares). */
  win: number[]; tie: number[]; equity: number[];
  samples: number;
  exact: boolean;
}

/**
 * Equity of known hands on a partial board. Enumerates every run-out when there are at most `exactLimit` of them,
 * otherwise samples `trials` random run-outs with `rng`.
 */
export function equity(hands: Card[][], board: Card[] = [], o: { trials?: number; rng?: Rng; exactLimit?: number } = {}): Equity {
  const rest = unseen([...hands.flat(), ...board]), k = 5 - board.length;
  const total = choose(rest.length, k), exact = total <= (o.exactLimit ?? 2_000_000);
  const win = hands.map(() => 0), tie = hands.map(() => 0), eq = hands.map(() => 0);
  const cards = hands.map((h) => [...h, ...board, ...new Array(k).fill(0)]);
  const vals = new Array(hands.length).fill(0);
  let samples = 0;
  const score = (run: Card[]) => {
    let best = -1, nBest = 0;
    for (let h = 0; h < hands.length; h++) {
      const cs = cards[h];
      for (let j = 0; j < k; j++) cs[cs.length - k + j] = run[j];
      const v = (vals[h] = handValue(cs));
      if (v > best) { best = v; nBest = 1; } else if (v === best) nBest++;
    }
    for (let h = 0; h < hands.length; h++) if (vals[h] === best) {
      if (nBest === 1) win[h]++; else tie[h]++;
      eq[h] += 1 / nBest;
    }
    samples++;
  };
  if (exact) {
    const run = new Array(k).fill(0);
    const rec = (start: number, d: number) => {
      if (d === k) return score(run);
      for (let i = start; i <= rest.length - (k - d); i++) { run[d] = rest[i]; rec(i + 1, d + 1); }
    };
    rec(0, 0);
  } else {
    if (!o.rng) throw new Error('sampling needs an rng');
    const trials = o.trials ?? 10_000;
    for (let t = 0; t < trials; t++) {
      // partial Fisher–Yates: draw k distinct cards
      for (let j = 0; j < k; j++) {
        const i = j + Math.floor(o.rng() * (rest.length - j));
        [rest[j], rest[i]] = [rest[i], rest[j]];
      }
      score(rest);
    }
  }
  return { win: win.map((x) => x / samples), tie: tie.map((x) => x / samples), equity: eq.map((x) => x / samples), samples, exact };
}

/** Monte Carlo equity of `hole` against `opponents` random hands (unknown cards), with the running estimate every `every` trials. */
export function equityVsRandom(hole: Card[], board: Card[], opponents: number, trials: number, rng: Rng, every = 0) {
  const rest = unseen([...hole, ...board]), need = 5 - board.length;
  let eq = 0;
  const curve: { n: number; equity: number }[] = [];
  const mine = [...hole, ...board, ...new Array(need).fill(0)];
  for (let t = 1; t <= trials; t++) {
    const draw = 2 * opponents + need;
    for (let j = 0; j < draw; j++) {
      const i = j + Math.floor(rng() * (rest.length - j));
      [rest[j], rest[i]] = [rest[i], rest[j]];
    }
    for (let j = 0; j < need; j++) mine[mine.length - need + j] = rest[2 * opponents + j];
    const run = rest.slice(2 * opponents, draw), me = handValue(mine);
    let best = me, ties = 1, lost = false;
    for (let o = 0; o < opponents && !lost; o++) {
      const v = handValue([rest[2 * o], rest[2 * o + 1], ...board, ...run]);
      if (v > best) lost = true; else if (v === best) ties++;
    }
    if (!lost) eq += 1 / ties;
    if (every && t % every === 0) curve.push({ n: t, equity: eq / t });
  }
  return { equity: eq / trials, curve };
}

/** Counts of each hand category over all C(52,5) = 2,598,960 five-card hands. */
export function fiveCardCategoryCounts(): number[] {
  const counts = new Array(9).fill(0), d = fullDeck(), h = [0, 0, 0, 0, 0];
  let royal = 0;
  for (let a = 0; a < 48; a++) for (let b = a + 1; b < 49; b++) for (let c = b + 1; c < 50; c++) for (let e = c + 1; e < 51; e++) for (let f = e + 1; f < 52; f++) {
    h[0] = d[a]; h[1] = d[b]; h[2] = d[c]; h[3] = d[e]; h[4] = d[f];
    const v = handValue(h), cat = categoryOf(v);
    counts[cat]++;
    if (cat === 8 && Math.floor(v / 16 ** 4) % 16 === 12) royal++;
  }
  return [...counts, royal];
}

