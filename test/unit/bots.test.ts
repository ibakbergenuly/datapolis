import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, seededRng } from '../../src/poker/cards.ts';
import { Hand } from '../../src/poker/game.ts';
import { Bot, type Personality } from '../../src/poker/bots.ts';

const KINDS: Personality[] = ['mathematician', 'bluffer', 'conservative', 'adaptive', 'beginner'];
const H = (s: string) => parseCards(s);

/** Play a hand to the end with bots; act() throws on any illegal move. */
function play(h: Hand, bots: Record<string, Bot>) {
  const log: string[] = [];
  while (!h.over) { const d = bots[h.current!.id].decide(h); log.push(h.current!.id + ':' + JSON.stringify(d.action)); h.act(d.action); }
  for (const b of Object.values(bots)) b.observe(h.events);
  return log;
}

test('every personality only makes legal moves over 600 mixed hands', () => {
  const rng = seededRng(77);
  for (let t = 0; t < 600; t++) {
    const n = 2 + (t % 8);
    const players = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, stack: 20 + Math.floor(rng() * 500) }));
    const bots = Object.fromEntries(players.map((p, i) => [p.id, new Bot(p.id, KINDS[(i + t) % 5], rng, 60)]));
    const h = new Hand({ players, button: t % n, sb: 5, bb: 10, rng });
    play(h, bots);
    assert.ok(h.over);
  }
});

test('the same seed gives the same decisions', () => {
  const run = () => {
    const rng = seededRng(5);
    const players = KINDS.map((k, i) => ({ id: k, stack: 300 + i }));
    const bots = Object.fromEntries(KINDS.map((k) => [k, new Bot(k, k, rng, 100)]));
    return play(new Hand({ players, button: 0, sb: 5, bb: 10, rng }), bots);
  };
  assert.deepEqual(run(), run());
});

test('a bot never reads opponents’ hole cards: changing them does not change its decision', () => {
  const decide = (opp: string) => {
    const h = new Hand({ players: [{ id: 'm', stack: 500 }, { id: 'o', stack: 500 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('Ah Kd'), H(opp)] } });
    return new Bot('m', 'mathematician', seededRng(1), 200).decide(h);
  };
  assert.deepEqual(decide('2c 7d'), decide('As Ac'));
});

test('the mathematician folds a weak hand to a big bet and calls a flush draw with the right price', () => {
  // facing a pot-sized river-less bet with nothing: fold
  const weak = new Hand({ players: [{ id: 'o', stack: 1000 }, { id: 'm', stack: 1000 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('Qs Qd'), H('3c 8d')], board: H('Kh Ts 2h 9c Jd') } });
  weak.act({ type: 'call' }); weak.act({ type: 'check' }); // flop: m first
  weak.act({ type: 'check' }); weak.act({ type: 'bet', to: 200 });
  const m = new Bot('m', 'mathematician', seededRng(2), 2000);
  assert.equal(m.decide(weak).action.type, 'fold');
  // flush draw on the flop facing a small bet: about 35% to hit, plus the ace, against a 25% price
  const draw = new Hand({ players: [{ id: 'o', stack: 1000 }, { id: 'm', stack: 1000 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('Qs Qd'), H('Ah 5h')], board: H('Kh 9h 2c') } });
  draw.act({ type: 'call' }); draw.act({ type: 'check' });
  draw.act({ type: 'check' }); draw.act({ type: 'bet', to: 10 });
  const d = new Bot('m', 'mathematician', seededRng(3), 2000).decide(draw);
  assert.ok(['call', 'raise'].includes(d.action.type), d.reason);
  assert.ok(d.potOdds <= 0.25);
});

test('a short stack prices an all-in call against only the chips it can win', () => {
  const h = new Hand({ players: [{ id: 'o', stack: 1000 }, { id: 'm', stack: 60 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('Qs Qd'), H('7d 5c')], board: H('Kh 9s 2c 3d 4h') } });
  h.act({ type: 'call' }); h.act({ type: 'check' });
  h.act({ type: 'check' }); h.act({ type: 'bet', to: 500 });
  const d = new Bot('m', 'mathematician', seededRng(4), 2000).decide(h);
  // calling 50 can win 20 + 50: about 42% needed, not the 9% the full 500 bet would suggest
  assert.ok(Math.abs(d.potOdds - 50 / 120) < 1e-9, String(d.potOdds));
  assert.equal(d.action.type, 'fold', d.reason);
});

test('the conservative folds 7-2 offsuit preflop; everyone raises aces', () => {
  const h = () => new Hand({ players: [{ id: 'x', stack: 500 }, { id: 'y', stack: 500 }, { id: 'z', stack: 500 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('7c 2d'), H('9c 9d'), H('Tc Js')] } });
  assert.equal(new Bot('x', 'conservative', seededRng(1), 400).decide(h()).action.type, 'fold');
  for (const k of KINDS.filter((k) => k !== 'beginner')) {
    const a = new Hand({ players: [{ id: 'x', stack: 500 }, { id: 'y', stack: 500 }, { id: 'z', stack: 500 }], button: 0, sb: 5, bb: 10, stack: { holes: [H('Ac Ad'), H('9c 9d'), H('Tc Js')] } });
    assert.equal(new Bot('x', k, seededRng(1), 400).decide(a).action.type, 'raise', k);
  }
});

test('personalities differ: the bluffer is the most aggressive, the conservative plays the fewest hands', () => {
  const stats: Record<string, { agg: number; acts: number; vpip: number; hands: number }> = {};
  const rng = seededRng(9);
  for (let t = 0; t < 400; t++) {
    const players = KINDS.map((k) => ({ id: k, stack: 400 }));
    const bots = Object.fromEntries(KINDS.map((k) => [k, new Bot(k, k, rng, 60)]));
    const h = new Hand({ players, button: t % 5, sb: 5, bb: 10, rng });
    play(h, bots);
    for (const k of KINDS) {
      const s = (stats[k] ??= { agg: 0, acts: 0, vpip: 0, hands: 0 });
      const mine = h.events.filter((e) => e.type === 'action' && e.id === k);
      s.hands++;
      s.acts += mine.length;
      s.agg += mine.filter((e) => e.type === 'action' && (e.action === 'bet' || e.action === 'raise')).length;
      if (mine.some((e) => e.type === 'action' && e.street === 'preflop' && (e.action === 'call' || e.action === 'raise'))) s.vpip++;
    }
  }
  const agg = (k: string) => stats[k].agg / stats[k].acts, vpip = (k: string) => stats[k].vpip / stats[k].hands;
  for (const k of KINDS) if (k !== 'bluffer') assert.ok(agg('bluffer') > agg(k), `bluffer ${agg('bluffer')} vs ${k} ${agg(k)}`);
  for (const k of KINDS) if (k !== 'conservative') assert.ok(vpip('conservative') < vpip(k), `conservative ${vpip('conservative')} vs ${k} ${vpip(k)}`);
});

test('the adaptive bot calls wider against an aggressive opponent once it has seen enough', () => {
  const a = new Bot('a', 'adaptive', seededRng(1));
  const base = (a as any).adjusted(['x']).margin;
  a.observe(Array.from({ length: 20 }, (_, i) => ({ type: 'action', id: 'x', action: i % 2 ? 'raise' : 'bet', amount: 10, to: 10, allIn: false, street: 'flop' }) as const));
  assert.ok((a as any).adjusted(['x']).margin < base);
});
