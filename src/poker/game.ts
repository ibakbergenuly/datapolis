// One hand of no-limit Texas Hold'em: blinds, dealing, betting rounds, all-ins, side pots and showdown.
// Pure rules: no rendering, no timers. The table (3D or tests) drives it with act() and reads state and events.
import { type Card, type Rng, Deck, seededRng, randomSeed } from './cards.ts';
import { handValue, handName } from './evaluate.ts';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
/** `bet` and `raise` both take `to`: the player's total bet on this street afterwards. Going all-in is a call, bet or raise of the whole stack. */
export type Action = { type: 'fold' } | { type: 'check' } | { type: 'call' } | { type: 'bet' | 'raise'; to: number };

export interface Player {
  id: string;
  seat: number;
  stack: number;
  /** Chips put in on the current street. */
  bet: number;
  /** Chips put in over the whole hand. */
  committed: number;
  folded: boolean;
  allIn: boolean;
  hole: Card[];
  /** Full-raise count when the player last acted this street; -1 if not yet. A player may raise only if a full raise came after. */
  acted: number;
}

export interface Legal {
  fold: boolean;
  check: boolean;
  /** Chips needed to call (0 when checking is possible). Capped at the stack: calling for less is all-in. */
  call: number;
  /** Raising is allowed: bet/raise `to` must lie in [minTo, maxTo]; below minTo is allowed only as all-in (to = maxTo). */
  raise: boolean;
  minTo: number;
  maxTo: number;
}

export interface Pot { amount: number; eligible: string[]; winners: string[] }

export type HandEvent =
  | { type: 'blind'; id: string; amount: number; kind: 'small' | 'big' }
  | { type: 'hole'; id: string }
  | { type: 'action'; id: string; action: Action['type']; amount: number; to: number; allIn: boolean; street: Street }
  | { type: 'street'; street: Street; board: Card[] }
  | { type: 'show'; id: string; hole: Card[]; value: number; name: string }
  | { type: 'win'; id: string; amount: number; pot: number; name?: string }
  | { type: 'end' };

export interface HandOptions {
  players: { id: string; stack: number }[];
  /** Index into `players` of the dealer button. */
  button: number;
  sb: number;
  bb: number;
  rng?: Rng;
  /** Fixed cards for tests and scripted lessons: hole cards per player and the board in deal order; the rest come from the shuffled deck. */
  stack?: { holes?: Card[][]; board?: Card[] };
}

export class Hand {
  readonly players: Player[];
  readonly button: number;
  readonly sb: number;
  readonly bb: number;
  /** Indexes of the small and big blinds. */
  readonly sbIndex: number;
  readonly bbIndex: number;
  board: Card[] = [];
  street: Street = 'preflop';
  /** Index of the player to act, or -1 when the hand is over. */
  toAct = -1;
  /** Highest bet on this street. */
  betLevel = 0;
  /** Size of the last full raise on this street (at least the big blind). */
  minRaise: number;
  private fullRaises = 0;
  readonly events: HandEvent[] = [];
  pots: Pot[] = [];
  /** Chips won by each player this hand (keyed by id), once the hand is over. */
  payouts: Record<string, number> = {};
  private deck: Deck;
  private fixedBoard: Card[];

  constructor(o: HandOptions) {
    if (o.players.length < 2 || o.players.length > 9) throw new Error('Hold’em needs two to nine players');
    if (o.players.some((p) => p.stack <= 0)) throw new Error('every seated player needs chips');
    this.players = o.players.map((p, seat) => ({ id: p.id, seat, stack: p.stack, bet: 0, committed: 0, folded: false, allIn: false, hole: [], acted: -1 }));
    this.button = o.button; this.sb = o.sb; this.bb = o.bb; this.minRaise = o.bb;
    const fixed = [...(o.stack?.holes ?? []).flat(), ...(o.stack?.board ?? [])];
    if (new Set(fixed).size !== fixed.length) throw new Error('duplicate fixed card');
    this.deck = new Deck(o.rng ?? seededRng(randomSeed()), fixed);
    this.fixedBoard = (o.stack?.board ?? []).slice();
    const n = this.players.length, heads = n === 2;
    const sbi = heads ? this.button : (this.button + 1) % n, bbi = (sbi + 1) % n;
    this.sbIndex = sbi; this.bbIndex = bbi;
    this.post(sbi, o.sb, 'small'); this.post(bbi, o.bb, 'big');
    this.betLevel = o.bb;
    for (let k = 1; k <= n; k++) {
      const p = this.players[(this.button + k) % n];
      p.hole = o.stack?.holes?.[p.seat] ?? this.deck.deal(2);
      this.events.push({ type: 'hole', id: p.id });
    }
    this.toAct = this.nextToAct(bbi);
    if (this.toAct < 0) this.endStreet();
  }

  get current(): Player | null { return this.toAct >= 0 ? this.players[this.toAct] : null; }
  get over() { return this.toAct < 0 && this.street === 'showdown'; }
  get pot() { return this.players.reduce((s, p) => s + p.committed, 0); }
  get inHand() { return this.players.filter((p) => !p.folded); }

  private post(i: number, amount: number, kind: 'small' | 'big') {
    const p = this.players[i], a = Math.min(amount, p.stack);
    this.put(p, a);
    this.events.push({ type: 'blind', id: p.id, amount: a, kind });
  }
  private put(p: Player, a: number) {
    p.stack -= a; p.bet += a; p.committed += a;
    if (p.stack === 0) p.allIn = true;
  }
  /** Can act this street: still in, with chips. */
  private live = (p: Player) => !p.folded && !p.allIn;
  /**
   * The street bet `p` has to match. With another live player it is the bet level (a short all-in big blind still
   * leaves the full blind to call); with none, only the most any opponent still in has put in.
   */
  private facing(p: Player) {
    if (this.players.some((q) => q !== p && this.live(q))) return this.betLevel;
    return Math.max(0, ...this.players.filter((q) => q !== p && !q.folded).map((q) => q.bet));
  }
  private needsAction(p: Player) {
    if (!this.live(p)) return false;
    if (p.bet < this.facing(p)) return true;
    if (p.acted >= 0) return false;
    // nobody left to bet against: a lone live player who has matched the bet need not act
    return this.players.some((q) => q !== p && this.live(q));
  }
  /** The next player after index `from` who must act, or -1 if the betting round is complete. */
  private nextToAct(from: number): number {
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      if (this.needsAction(this.players[i])) return i;
    }
    return -1;
  }

  /** What the player to act may do. */
  legal(): Legal {
    const p = this.current;
    if (!p) return { fold: false, check: false, call: 0, raise: false, minTo: 0, maxTo: 0 };
    const toCall = Math.max(0, this.facing(p) - p.bet), maxTo = p.bet + p.stack;
    const others = this.players.some((q) => q !== p && this.live(q));
    const reopened = p.acted < 0 || p.acted < this.fullRaises;
    const raise = others && reopened && maxTo > this.betLevel;
    return {
      fold: true,
      check: toCall === 0,
      call: Math.min(toCall, p.stack),
      raise,
      minTo: raise ? Math.min(this.betLevel + this.minRaise, maxTo) : 0,
      maxTo: raise ? maxTo : 0,
    };
  }

  /** Apply the current player's action. Throws on an illegal action and leaves the hand unchanged. */
  act(a: Action) {
    const p = this.current;
    if (!p) throw new Error('the hand is over');
    const L = this.legal();
    const before = p.committed;
    switch (a.type) {
      case 'fold': p.folded = true; break;
      case 'check': if (!L.check) throw new Error('cannot check facing a bet'); break;
      case 'call': if (L.check) throw new Error('nothing to call'); this.put(p, L.call); break;
      case 'bet': case 'raise': {
        if (!L.raise) throw new Error('raising is not allowed here');
        const to = a.to;
        if (!Number.isInteger(to) || to > L.maxTo || (to < L.minTo && to !== L.maxTo) || to <= this.betLevel) throw new Error(`raise to ${to} outside ${L.minTo}–${L.maxTo}`);
        if ((a.type === 'bet') !== (this.betLevel === 0)) throw new Error(this.betLevel ? 'there is a bet: raise' : 'no bet yet: bet');
        const inc = to - this.betLevel;
        this.put(p, to - p.bet);
        if (inc >= this.minRaise) { this.minRaise = inc; this.fullRaises++; }
        this.betLevel = to;
        break;
      }
    }
    p.acted = this.fullRaises;
    this.events.push({ type: 'action', id: p.id, action: a.type, amount: p.committed - before, to: p.bet, allIn: p.allIn && p.committed > before, street: this.street });
    if (this.inHand.length === 1) return this.finish();
    this.toAct = this.nextToAct(this.toAct);
    if (this.toAct < 0) this.endStreet();
  }

  private endStreet() {
    for (const p of this.players) { p.bet = 0; p.acted = -1; }
    this.betLevel = 0; this.minRaise = this.bb; this.fullRaises = 0;
    const order: Street[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];
    this.street = order[order.indexOf(this.street) + 1];
    if (this.street === 'showdown') return this.finish();
    const n = this.street === 'flop' ? 3 : 1;
    for (let i = 0; i < n; i++) this.board.push(this.fixedBoard.length ? this.fixedBoard.shift()! : this.deck.deal(1)[0]);
    this.events.push({ type: 'street', street: this.street, board: this.board.slice() });
    this.toAct = this.nextToAct(this.button);
    if (this.toAct < 0) this.endStreet(); // everyone left is all-in: run the board out
  }

  /** Award the pots: to the last player standing, or by showdown with side pots and split pots. */
  private finish() {
    this.toAct = -1;
    const alive = this.inHand;
    for (const p of this.players) this.payouts[p.id] = 0;
    if (alive.length === 1) {
      const w = alive[0], amount = this.pot;
      this.pots = [{ amount, eligible: [w.id], winners: [w.id] }];
      this.street = 'showdown';
      this.pay(w, amount, amount);
    } else {
      this.street = 'showdown';
      const values = new Map<string, number>();
      for (const p of alive) {
        const v = handValue([...p.hole, ...this.board]);
        values.set(p.id, v);
        this.events.push({ type: 'show', id: p.id, hole: p.hole.slice(), value: v, name: handName(v) });
      }
      this.pots = sidePots(this.players);
      const n = this.players.length;
      // odd chips go to winners in seat order starting left of the button
      const leftOfButton = (id: string) => (this.players.find((p) => p.id === id)!.seat - this.button - 1 + n) % n;
      for (const pot of this.pots) {
        const best = Math.max(...pot.eligible.map((id) => values.get(id)!));
        pot.winners = pot.eligible.filter((id) => values.get(id) === best).sort((a, b) => leftOfButton(a) - leftOfButton(b));
        const share = Math.floor(pot.amount / pot.winners.length);
        let odd = pot.amount - share * pot.winners.length;
        for (const id of pot.winners) {
          const p = this.players.find((q) => q.id === id)!;
          this.pay(p, share + (odd-- > 0 ? 1 : 0), pot.amount, handName(best));
        }
      }
    }
    this.events.push({ type: 'end' });
  }
  private pay(p: Player, amount: number, pot: number, name?: string) {
    p.stack += amount;
    this.payouts[p.id] += amount;
    this.events.push({ type: 'win', id: p.id, amount, pot, name });
  }

  /**
   * What one player is allowed to see: their own hole cards, the board, stacks and bets, and other players'
   * cards only once shown at showdown. The UI must read hands through this, never through `players`.
   */
  view(id: string) {
    const shown = new Set(this.events.flatMap((e) => (e.type === 'show' ? [e.id] : [])));
    return {
      street: this.street, board: this.board.slice(), pot: this.pot, betLevel: this.betLevel, button: this.button,
      toAct: this.current?.id ?? null,
      legal: this.current?.id === id ? this.legal() : null,
      players: this.players.map((p) => ({
        id: p.id, seat: p.seat, stack: p.stack, bet: p.bet, committed: p.committed, folded: p.folded, allIn: p.allIn,
        hole: p.id === id || shown.has(p.id) ? p.hole.slice() : null,
      })),
    };
  }
}

/**
 * Split the chips put in into a main pot and side pots. Each layer between successive commitment levels goes to the
 * players still in who reached that level; a layer only one player can win is that player's uncalled bet, returned.
 */
export function sidePots(players: Pick<Player, 'id' | 'committed' | 'folded'>[]): Pot[] {
  const levels = [...new Set(players.map((p) => p.committed).filter((c) => c > 0))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const L of levels) {
    const amount = players.reduce((s, p) => s + Math.min(p.committed, L) - Math.min(p.committed, prev), 0);
    const eligible = players.filter((p) => !p.folded && p.committed >= L).map((p) => p.id);
    const last = pots[pots.length - 1];
    if (last && (eligible.length === 0 || last.eligible.join() === eligible.join())) last.amount += amount;
    else pots.push({ amount, eligible, winners: [] });
    prev = L;
  }
  return pots;
}
