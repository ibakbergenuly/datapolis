// Cards, decks and seeded shuffling. A card is an integer 0..51: rank = card >> 2 (0 = two … 12 = ace), suit = card & 3.
export type Card = number;

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];

export const rankOf = (c: Card) => c >> 2;
export const suitOf = (c: Card) => c & 3;
export const card = (rank: number, suit: number): Card => (rank << 2) | suit;

/** 'As' → ace of spades, 'Td' → ten of diamonds. */
export function parseCard(s: string): Card {
  const r = RANKS.indexOf(s[0].toUpperCase()), u = SUITS.indexOf(s[1].toLowerCase());
  if (r < 0 || u < 0 || s.length !== 2) throw new Error(`bad card "${s}"`);
  return card(r, u);
}
/** 'As Kd 7h' or 'AsKd7h' → cards. */
export function parseCards(s: string): Card[] {
  const t = s.replace(/[\s,]+/g, '');
  if (t.length % 2) throw new Error(`bad cards "${s}"`);
  const out: Card[] = [];
  for (let i = 0; i < t.length; i += 2) out.push(parseCard(t.slice(i, i + 2)));
  return out;
}
export const cardName = (c: Card) => RANKS[rankOf(c)] + SUITS[suitOf(c)];
export const cardsName = (cs: Card[]) => cs.map(cardName).join(' ');

/** A seeded pseudo-random generator (mulberry32): the same seed always gives the same sequence. Returns [0, 1). */
export type Rng = () => number;
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A fresh seed from the browser's or Node's cryptographic generator, for real play. */
export function randomSeed(): number {
  const u = new Uint32Array(1);
  globalThis.crypto.getRandomValues(u);
  return u[0];
}

export const fullDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);

/** Unbiased Fisher–Yates shuffle, in place. */
export function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A shuffled deck dealt from the top. Dealing never repeats a card. */
export class Deck {
  private cards: Card[];
  private next = 0;
  constructor(rng: Rng, exclude: Card[] = []) {
    const ex = new Set(exclude);
    this.cards = shuffle(fullDeck().filter((c) => !ex.has(c)), rng);
  }
  deal(n = 1): Card[] {
    if (this.next + n > this.cards.length) throw new Error('deck exhausted');
    const out = this.cards.slice(this.next, this.next + n);
    this.next += n;
    return out;
  }
  get remaining() { return this.cards.length - this.next; }
}
