// Hand evaluation: the best five-card hand from five to seven cards.
// A hand's value is one number, so hands compare with < and >: value = category × 16^5 + tie-break ranks (base 16, high first).
import { type Card, rankOf, suitOf } from './cards.ts';

export const HIGH_CARD = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4, FLUSH = 5, FULL_HOUSE = 6, QUADS = 7, STRAIGHT_FLUSH = 8;
export const CATEGORY_NAMES = ['High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
const BASE = 16 ** 5;

/** Highest straight in a 13-bit rank mask (bit r = rank r present), as its top rank; -1 if none. The wheel A-2-3-4-5 tops at 5 (rank 3). */
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) {
    const run = 0b11111 << (top - 4);
    if ((mask & run) === run) return top;
  }
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
}
const pack = (cat: number, ranks: number[]) => {
  let v = 0;
  for (let i = 0; i < 5; i++) v = v * 16 + (ranks[i] ?? 0);
  return cat * BASE + v;
};
/** The top n ranks set in a mask, high first. */
function topRanks(mask: number, n: number, out: number[] = []): number[] {
  for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
  return out;
}

/** Value of the best five-card hand in `cards` (5 to 7 cards). Higher is better; equal values tie. */
export function handValue(cards: Card[]): number {
  const counts = new Array(13).fill(0), suitMask = [0, 0, 0, 0], suitCount = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const r = rankOf(c), s = suitOf(c);
    counts[r]++; mask |= 1 << r; suitMask[s] |= 1 << r; suitCount[s]++;
  }
  const fs = suitCount.findIndex((n) => n >= 5);
  if (fs >= 0) {
    const sf = straightTop(suitMask[fs]);
    if (sf >= 0) return pack(STRAIGHT_FLUSH, [sf]);
  }
  let quad = -1, trips: number[] = [], pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quad = r;
    else if (counts[r] === 3) trips.push(r);
    else if (counts[r] === 2) pairs.push(r);
  }
  if (quad >= 0) return pack(QUADS, [quad, ...topRanks(mask & ~(1 << quad), 1)]);
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const pairRank = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return pack(FULL_HOUSE, [trips[0], pairRank]);
  }
  if (fs >= 0) return pack(FLUSH, topRanks(suitMask[fs], 5));
  const st = straightTop(mask);
  if (st >= 0) return pack(STRAIGHT, [st]);
  if (trips.length) return pack(TRIPS, [trips[0], ...topRanks(mask & ~(1 << trips[0]), 2)]);
  if (pairs.length >= 2) return pack(TWO_PAIR, [pairs[0], pairs[1], ...topRanks(mask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1)]);
  if (pairs.length) return pack(PAIR, [pairs[0], ...topRanks(mask & ~(1 << pairs[0]), 3)]);
  return pack(HIGH_CARD, topRanks(mask, 5));
}

export const categoryOf = (value: number) => Math.floor(value / BASE);

/** Every k-element subset of `items`. */
export function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [], cur: T[] = [];
  const rec = (start: number) => {
    if (cur.length === k) { out.push(cur.slice()); return; }
    for (let i = start; i <= items.length - (k - cur.length); i++) { cur.push(items[i]); rec(i + 1); cur.pop(); }
  };
  rec(0);
  return out;
}

/** Name of a hand value, e.g. 'Full house'; a straight flush to the ace is 'Royal flush'. */
export function handName(value: number): string {
  const cat = categoryOf(value);
  return cat === STRAIGHT_FLUSH && Math.floor(value / 16 ** 4) % 16 === 12 ? 'Royal flush' : CATEGORY_NAMES[cat];
}

/** The best five cards (for display and explanations), with the hand's category, name and value. */
export function bestHand(cards: Card[]): { value: number; category: number; name: string; five: Card[] } {
  let value = -1, five: Card[] = [];
  for (const hand of combinations(cards, 5)) {
    const v = handValue(hand);
    if (v > value) { value = v; five = hand; }
  }
  return { value, category: categoryOf(value), name: handName(value), five };
}
