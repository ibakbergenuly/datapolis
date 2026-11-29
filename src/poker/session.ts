// A cash game at the Chance Club table: you against five bot personalities, virtual chips only.
// Pure logic (no DOM, no three.js): the table view and the HUD read it and call act()/botStep().
import { seededRng, type Card, type Rng } from './cards.ts';
import { Hand, type Action } from './game.ts';
import { equityVsRandom, potOdds } from './odds.ts';
import { Bot, type Personality } from './bots.ts';

export interface Opponent { id: string; name: string; title: string; personality: Personality }
export const OPPONENTS: Opponent[] = [
  { id: 'ada', name: 'Ada', title: 'The Mathematician', personality: 'mathematician' },
  { id: 'rex', name: 'Rex', title: 'The Bluffer', personality: 'bluffer' },
  { id: 'cora', name: 'Cora', title: 'The Conservative', personality: 'conservative' },
  { id: 'kai', name: 'Kai', title: 'The Adaptive', personality: 'adaptive' },
  { id: 'ben', name: 'Ben', title: 'The Beginner', personality: 'beginner' },
];
export const YOU = 'you';

export interface Advice { equity: number; potOdds: number; call: number; verdict: 'call' | 'fold' | 'free' }

/** Pot odds of calling, counting only chips the caller can win (each stake up to the caller's total after calling). */
export function callOdds(hand: Hand, id: string): number {
  const L = hand.legal(), me = hand.players.find((p) => p.id === id)!, cap = me.committed + L.call;
  const pot = hand.players.reduce((t, p) => t + (p.id === id ? p.committed : Math.min(p.committed, cap)), 0);
  return potOdds(L.call, pot);
}

export class Session {
  readonly stacks: Record<string, number> = {};
  readonly bots: Record<string, Bot> = {};
  readonly order: string[];
  readonly sb: number; readonly bb: number; readonly buyIn: number;
  button = 0; handNo = 0; rebuys = 0;
  hand: Hand | null = null;
  /** Chips each player won or lost in the last finished hand. */
  lastNet: Record<string, number> = {};
  private before: Record<string, number> = {};
  /** Your decisions that faced a bet, and how many agreed with the equity-versus-price check. */
  quality = { good: 0, total: 0 };
  private rng: Rng; private coachRng: Rng; private advised: Advice | null = null;

  constructor(o: { seed: number; you: number; sb?: number; bb?: number; buyIn?: number; trials?: number }) {
    this.sb = o.sb ?? 5; this.bb = o.bb ?? 10; this.buyIn = o.buyIn ?? 1000;
    this.rng = seededRng(o.seed); this.coachRng = seededRng(o.seed ^ 0x9e3779b9);
    this.order = [YOU, ...OPPONENTS.map((p) => p.id)];
    this.stacks[YOU] = o.you > 0 ? o.you : this.buyIn;
    for (const p of OPPONENTS) { this.stacks[p.id] = this.buyIn; this.bots[p.id] = new Bot(p.id, p.personality, seededRng(o.seed + p.id.length * 7919 + p.id.charCodeAt(0)), o.trials ?? 300); }
  }

  /** Start the next hand. Bots that went broke buy in again; so do you, counted in `rebuys`. */
  deal(): Hand {
    if (this.hand && !this.hand.over) throw new Error('the hand is still running');
    for (const id of this.order) if (this.stacks[id] <= 0) { this.stacks[id] = this.buyIn; if (id === YOU) this.rebuys++; }
    this.before = { ...this.stacks };
    this.hand = new Hand({ players: this.order.map((id) => ({ id, stack: this.stacks[id] })), button: this.button, sb: this.sb, bb: this.bb, rng: this.rng });
    this.advised = null;
    return this.hand;
  }
  get yourTurn() { return !!this.hand && this.hand.current?.id === YOU; }

  /** The coach's read for your decision: your equity against the players still in, and the price of calling. */
  advice(trials = 800): Advice | null {
    const h = this.hand; if (!h || !this.yourTurn) return null;
    if (this.advised) return this.advised;
    const me = h.players.find((p) => p.id === YOU)!, L = h.legal(), opp = h.inHand.length - 1;
    const equity = equityVsRandom(me.hole as Card[], h.board, opp, trials, this.coachRng).equity;
    const po = L.call > 0 ? callOdds(h, YOU) : 0;
    return (this.advised = { equity, potOdds: po, call: L.call, verdict: L.call === 0 ? 'free' : equity >= po ? 'call' : 'fold' });
  }

  /** Your action. Decisions facing a bet are scored against the coach's equity check (folding is right when equity is short of the price). */
  act(a: Action) {
    const h = this.hand; if (!h || !this.yourTurn) throw new Error('not your turn');
    const adv = this.advice();
    if (adv && adv.verdict !== 'free') { this.quality.total++; if ((a.type === 'fold') === (adv.verdict === 'fold')) this.quality.good++; }
    h.act(a); this.advised = null;
    if (h.over) this.finish();
  }

  /** Let the bot to act decide and act; returns who acted and why, or null if it is your turn or the hand is over. */
  botStep(): { id: string; action: Action; reason: string } | null {
    const h = this.hand; if (!h || h.over || this.yourTurn || !h.current) return null;
    const id = h.current.id, d = this.bots[id].decide(h);
    h.act(d.action);
    if (h.over) this.finish();
    return { id, action: d.action, reason: d.reason };
  }

  private finish() {
    const h = this.hand!;
    for (const p of h.players) { this.stacks[p.id] = p.stack; this.lastNet[p.id] = p.stack - this.before[p.id]; }
    for (const b of Object.values(this.bots)) b.observe(h.events);
    this.button = (this.button + 1) % this.order.length; this.handNo++;
  }
}
