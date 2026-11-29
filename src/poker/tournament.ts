// A sit-and-go tournament: hands in sequence, button rotation, rising blinds and elimination until one player has every chip.
import { type Rng } from './cards.ts';
import { Hand } from './game.ts';

export interface BlindLevel { sb: number; bb: number; hands: number }

export class Tournament {
  /** Seats in table order; a seat with no chips is out. */
  readonly seats: { id: string; stack: number }[];
  /** Index into `seats` of the button. */
  button: number;
  handNo = 0;
  /** Ids in order of elimination: the first out finishes last. */
  readonly out: string[] = [];
  hand: Hand | null = null;
  /** Seat index of the last hand's big blind; the big blind moves forward one live player each hand. */
  private lastBB = -1;
  private levels: BlindLevel[];
  private rng: Rng;

  constructor(o: { players: { id: string; stack: number }[]; levels: BlindLevel[]; rng: Rng; button?: number }) {
    this.seats = o.players.map((p) => ({ ...p }));
    this.levels = o.levels; this.rng = o.rng;
    this.button = o.button ?? 0;
  }

  get alive() { return this.seats.filter((s) => s.stack > 0); }
  get over() { return this.alive.length <= 1; }
  get winner() { return this.over ? this.alive[0]?.id ?? null : null; }
  /** Blind level for the current hand: each lasts `hands` hands; the last one stays. */
  get level(): BlindLevel {
    let n = this.handNo;
    for (const L of this.levels) { if (n < L.hands) return L; n -= L.hands; }
    return this.levels[this.levels.length - 1];
  }
  /** Finishing order, winner first (players still in are ranked by stack). */
  get standings() {
    const inPlay = this.alive.slice().sort((a, b) => b.stack - a.stack).map((s) => s.id);
    return [...inPlay, ...this.out.slice().reverse()];
  }

  /** Deal the next hand among players with chips. */
  next(): Hand {
    if (this.over) throw new Error('the tournament is over');
    if (this.hand && !this.hand.over) throw new Error('the current hand is not finished');
    const alive = this.alive;
    if (this.lastBB < 0 && this.seats[this.button].stack <= 0) this.button = this.nextLive(this.button);
    if (this.lastBB >= 0) {
      // place the button so the big blind is the next live player after the last one: nobody posts it twice
      // running, also when a bust turns the table heads-up (where the button posts the small blind)
      const bb = alive.indexOf(this.seats[this.nextLive(this.lastBB)]), back = alive.length === 2 ? 1 : 2;
      this.button = this.seats.indexOf(alive[(bb - back + alive.length) % alive.length]);
    }
    const L = this.level;
    this.hand = new Hand({ players: alive, button: alive.indexOf(this.seats[this.button]), sb: L.sb, bb: L.bb, rng: this.rng });
    return this.hand;
  }

  /** Settle the finished hand: copy stacks back, record eliminations, move the button. Returns ids knocked out. */
  settle(): string[] {
    const h = this.hand;
    if (!h || !h.over) throw new Error('no finished hand to settle');
    const before = new Map(this.seats.map((s) => [s.id, s.stack]));
    for (const p of h.players) this.seats.find((s) => s.id === p.id)!.stack = p.stack;
    // several out in one hand: the one who started the hand with fewer chips finishes lower
    const busted = h.players.filter((p) => p.stack === 0).map((p) => p.id).sort((a, b) => before.get(a)! - before.get(b)!);
    this.out.push(...busted);
    this.lastBB = this.seats.findIndex((s) => s.id === h.players[h.bbIndex].id);
    this.handNo++;
    this.hand = null;
    return busted;
  }

  /** The first seat after `i` with chips. */
  private nextLive(i: number) {
    const n = this.seats.length;
    for (let k = 1; k <= n; k++) if (this.seats[(i + k) % n].stack > 0) return (i + k) % n;
    return i;
  }
}
