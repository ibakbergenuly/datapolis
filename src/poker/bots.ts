// Bot opponents. A bot sees only what a player at the table sees (its own cards, the board, bets and past actions)
// and always picks from Hand.legal(). Its hand strength is a Monte Carlo equity estimate against the players still in.
import { type Card, type Rng } from './cards.ts';
import { type Action, type Hand, type HandEvent, type Legal } from './game.ts';
import { equityVsRandom, potOdds } from './odds.ts';

export type Personality = 'mathematician' | 'bluffer' | 'conservative' | 'adaptive' | 'beginner';

export interface Style {
  /** Minimum preflop equity (relative to a fair share 1/players) to enter the pot. */
  entry: number;
  /** Extra equity over pot odds needed to call. */
  margin: number;
  /** Equity (relative to a fair share) above which it bets or raises for value. */
  value: number;
  /** Chance of betting or raising with a weak hand. */
  bluff: number;
  /** Bet size as a fraction of the pot. */
  size: number;
  /** Standard deviation of the error in its equity estimate. */
  noise: number;
}

export const STYLES: Record<Personality, Style> = {
  mathematician: { entry: 1.0, margin: 0.02, value: 1.45, bluff: 0.0, size: 0.66, noise: 0 },
  bluffer: { entry: 0.8, margin: -0.02, value: 1.25, bluff: 0.3, size: 1.0, noise: 0.03 },
  conservative: { entry: 1.35, margin: 0.08, value: 1.7, bluff: 0.0, size: 0.5, noise: 0 },
  adaptive: { entry: 1.0, margin: 0.02, value: 1.45, bluff: 0.08, size: 0.75, noise: 0 },
  beginner: { entry: 0.6, margin: -0.1, value: 1.9, bluff: 0.05, size: 0.5, noise: 0.15 },
};

/** Counted behaviour of one player, from the actions everyone at the table saw. */
export interface Tendencies { actions: number; aggressive: number; folds: number; calls: number }

/** Opponent tendencies from a hand's public events (no hole cards are read). */
export function tally(events: HandEvent[], into: Record<string, Tendencies> = {}) {
  for (const e of events) {
    if (e.type !== 'action') continue;
    const t = (into[e.id] ??= { actions: 0, aggressive: 0, folds: 0, calls: 0 });
    t.actions++;
    if (e.action === 'bet' || e.action === 'raise') t.aggressive++;
    else if (e.action === 'fold') t.folds++;
    else if (e.action === 'call') t.calls++;
  }
  return into;
}

export interface Decision { action: Action; equity: number; potOdds: number; reason: string }

export class Bot {
  readonly id: string;
  readonly personality: Personality;
  style: Style;
  private rng: Rng;
  /** What it has seen of other players over past hands (the adaptive bot uses it). */
  seen: Record<string, Tendencies> = {};
  trials: number;

  constructor(id: string, personality: Personality, rng: Rng, trials = 300) {
    this.id = id; this.personality = personality; this.style = { ...STYLES[personality] }; this.rng = rng; this.trials = trials;
  }

  /** Learn from a finished hand's public events. */
  observe(events: HandEvent[]) { tally(events.filter((e) => e.type !== 'action' || e.id !== this.id), this.seen); }

  /** Choose an action for the hand's current player, which must be this bot. */
  decide(hand: Hand): Decision {
    const v = hand.view(this.id), L = v.legal;
    if (!L || v.toAct !== this.id) throw new Error(`${this.id} is not to act`);
    const me = v.players.find((p) => p.id === this.id)!, hole = me.hole as Card[];
    const opponents = v.players.filter((p) => p.id !== this.id && !p.folded);
    const s = this.adjusted(opponents.map((p) => p.id));
    const raw = equityVsRandom(hole, v.board, opponents.length, this.trials, this.rng).equity;
    const eq = Math.min(1, Math.max(0, raw + s.noise * gauss(this.rng)));
    const fair = 1 / (opponents.length + 1), rel = eq / fair;
    // only chips the bot can win count: each player's stake up to what the bot will have in after calling
    const cap = me.committed + L.call;
    const pot = v.players.reduce((t, p) => t + (p.id === this.id ? p.committed : Math.min(p.committed, cap)), 0);
    const need = potOdds(L.call, pot);
    const raiseTo = (frac: number) => clampTo(L, v.betLevel + Math.round(frac * (pot + L.call)));
    const out = (action: Action, reason: string): Decision => ({ action, equity: eq, potOdds: L.check ? 0 : need, reason });

    if (L.raise && rel >= s.value) return out(raise(v.betLevel, raiseTo(s.size)), 'strong hand: bet for value');
    if (L.raise && this.rng() < s.bluff && (v.street !== 'preflop' || rel > 0.5)) return out(raise(v.betLevel, raiseTo(s.size * 1.2)), 'bluff');
    if (L.check) return out({ type: 'check' }, 'free card');
    if (v.street === 'preflop' && rel < s.entry && L.call > hand.bb / 2) return out({ type: 'fold' }, 'hand below entry standard');
    if (eq >= need + s.margin) return out({ type: 'call' }, `equity ${pct(eq)} beats pot odds ${pct(need)}`);
    return out({ type: 'fold' }, `equity ${pct(eq)} below pot odds ${pct(need)}`);
  }

  /** The adaptive bot calls wider against aggressive players and bluffs more against players who fold a lot. */
  private adjusted(opponents: string[]): Style {
    if (this.personality !== 'adaptive') return this.style;
    let n = 0, agg = 0, fold = 0;
    for (const id of opponents) {
      const t = this.seen[id];
      if (!t) continue;
      n += t.actions; agg += t.aggressive; fold += t.folds;
    }
    if (n < 10) return this.style;
    const a = agg / n, f = fold / n;
    return { ...this.style, margin: this.style.margin - 0.15 * Math.max(0, a - 0.25), bluff: Math.min(0.4, this.style.bluff + 0.5 * Math.max(0, f - 0.35)) };
  }
}

const pct = (x: number) => (x * 100).toFixed(0) + '%';
function clampTo(L: Legal, to: number) { return Math.max(L.minTo, Math.min(L.maxTo, to)); }
const raise = (level: number, to: number): Action => ({ type: level ? 'raise' : 'bet', to });
/** Standard normal sample (Box–Muller). */
function gauss(rng: Rng) { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()); }
