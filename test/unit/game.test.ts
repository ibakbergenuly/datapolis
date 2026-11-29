import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, seededRng } from '../../src/poker/cards.ts';
import { Hand, sidePots, type Action } from '../../src/poker/game.ts';

const P = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'p' + i, stack }));
const H = (s: string) => parseCards(s);
const ids = (h: Hand) => h.current?.id;

test('heads-up: the button posts the small blind, acts first preflop and last after', () => {
  const h = new Hand({ players: P(100, 100), button: 0, sb: 1, bb: 2, rng: seededRng(1) });
  assert.equal(h.players[0].bet, 1);
  assert.equal(h.players[1].bet, 2);
  assert.equal(ids(h), 'p0');
  h.act({ type: 'call' });
  assert.equal(ids(h), 'p1', 'big blind has the option');
  assert.ok(h.legal().check && h.legal().raise);
  h.act({ type: 'check' });
  assert.equal(h.street, 'flop');
  assert.equal(h.board.length, 3);
  assert.equal(ids(h), 'p1', 'non-button acts first after the flop');
});

test('three-handed: blinds left of the button, under-the-gun acts first', () => {
  const h = new Hand({ players: P(100, 100, 100), button: 0, sb: 5, bb: 10, rng: seededRng(1) });
  assert.deepEqual(h.players.map((p) => p.bet), [0, 5, 10]);
  assert.equal(ids(h), 'p0');
  h.act({ type: 'call' }); h.act({ type: 'call' }); h.act({ type: 'check' });
  assert.equal(h.street, 'flop');
  assert.equal(ids(h), 'p1', 'small blind first after the flop');
});

test('minimum raise is the last full raise; illegal actions throw and change nothing', () => {
  const h = new Hand({ players: P(1000, 1000, 1000), button: 0, sb: 5, bb: 10, rng: seededRng(1) });
  assert.equal(h.legal().minTo, 20);
  assert.throws(() => h.act({ type: 'raise', to: 15 }));
  assert.throws(() => h.act({ type: 'check' }));
  assert.throws(() => h.act({ type: 'bet', to: 40 }), /raise/);
  h.act({ type: 'raise', to: 40 }); // a raise of 30
  assert.equal(h.legal().minTo, 70);
  assert.throws(() => h.act({ type: 'raise', to: 69 }));
  h.act({ type: 'raise', to: 100 }); // a raise of 60
  assert.equal(h.legal().minTo, 160);
  assert.equal(h.legal().call, 90);
});

test('a short all-in raise does not reopen raising for players who already acted', () => {
  const h = new Hand({ players: P(1000, 130, 1000), button: 0, sb: 5, bb: 10, rng: seededRng(1) });
  h.act({ type: 'raise', to: 100 }); // p0 raises 90
  h.act({ type: 'raise', to: 130 }); // p1 all-in, a raise of only 30
  assert.ok(h.players[1].allIn);
  assert.equal(ids(h), 'p2');
  assert.ok(h.legal().raise, 'p2 has not acted: may raise');
  h.act({ type: 'call' });
  assert.equal(ids(h), 'p0');
  assert.equal(h.legal().raise, false, 'p0 faced only a short raise');
  assert.equal(h.legal().call, 30);
  h.act({ type: 'call' });
  assert.equal(h.street, 'flop');
});

test('a full raise after a short all-in reopens raising', () => {
  const h = new Hand({ players: P(1000, 130, 1000), button: 0, sb: 5, bb: 10, rng: seededRng(1) });
  h.act({ type: 'raise', to: 100 }); h.act({ type: 'raise', to: 130 }); h.act({ type: 'raise', to: 300 });
  assert.equal(ids(h), 'p0');
  assert.ok(h.legal().raise);
});

test('calling for less than the bet is all-in; a lone player with matched chips does not act', () => {
  const h = new Hand({ players: P(1000, 50), button: 0, sb: 5, bb: 10, rng: seededRng(3) });
  h.act({ type: 'raise', to: 200 });
  assert.equal(h.legal().call, 40);
  h.act({ type: 'call' });
  assert.ok(h.over, 'board runs out with no more betting');
  assert.equal(h.board.length, 5);
  const back = h.events.filter((e) => e.type === 'win' && e.id === 'p0').reduce((s, e) => s + (e.type === 'win' ? e.amount : 0), 0);
  assert.ok(back >= 150, 'the uncalled 150 comes back to p0');
  assert.equal(h.players[0].stack + h.players[1].stack, 1050);
});

test('everyone folds to one player: they take the pot without showing', () => {
  const h = new Hand({ players: P(100, 100, 100), button: 0, sb: 5, bb: 10, rng: seededRng(1) });
  h.act({ type: 'raise', to: 30 }); h.act({ type: 'fold' }); h.act({ type: 'fold' });
  assert.ok(h.over);
  assert.equal(h.players[0].stack, 115);
  assert.ok(!h.events.some((e) => e.type === 'show'));
});

test('side pots: three all-ins of different sizes, each pot to the best eligible hand', () => {
  // p0 short with the best hand, p1 middle with the second best, p2 deep with the worst
  const h = new Hand({
    players: P(50, 150, 400), button: 2, sb: 5, bb: 10,
    stack: { holes: [H('Ac Ad'), H('Kc Kd'), H('Qc Qd')], board: H('2h 7s 9h Js 3c') },
  });
  // button p2, sb p0, bb p1; p2 first
  assert.equal(ids(h), 'p2');
  h.act({ type: 'raise', to: 400 }); h.act({ type: 'call' }); h.act({ type: 'call' });
  assert.ok(h.over);
  assert.deepEqual(h.pots.map((p) => [p.amount, p.eligible.join(), p.winners.join()]), [
    [150, 'p0,p1,p2', 'p0'],
    [200, 'p1,p2', 'p1'],
    [250, 'p2', 'p2'],
  ]);
  assert.deepEqual(h.players.map((p) => p.stack), [150, 200, 250]);
});

test('split pot with an odd chip: the odd chip goes to the first winner left of the button', () => {
  const h = new Hand({
    players: P(100, 100, 100), button: 0, sb: 5, bb: 10,
    stack: { holes: [H('2c 3d'), H('4c 5d'), H('4h 5s')], board: H('As Kd Qh Jc Ts') },
  });
  // everyone plays the broadway board: three-way tie
  h.act({ type: 'call' }); h.act({ type: 'raise', to: 21 }); h.act({ type: 'call' }); h.act({ type: 'call' });
  for (let i = 0; i < 20 && !h.over; i++) h.act({ type: 'check' });
  assert.ok(h.over);
  assert.equal(h.pot, 63);
  assert.deepEqual(h.players.map((p) => p.stack), [100, 100, 100]);
  // two-way split of an odd pot: the folded small blind leaves 25 chips for p0 and p2
  const o = new Hand({
    players: P(100, 100, 100, 100), button: 0, sb: 5, bb: 10,
    stack: { holes: [H('2c 3d'), H('4c 5d'), H('4h 5s'), H('6h 7s')], board: H('As Kd Qh Jc Ts') },
  });
  o.act({ type: 'fold' }); o.act({ type: 'call' }); o.act({ type: 'fold' }); o.act({ type: 'check' });
  for (let i = 0; i < 20 && !o.over; i++) o.act({ type: 'check' });
  assert.equal(o.pot, 25);
  assert.deepEqual(o.pots[0].winners, ['p2', 'p0'], 'p2 is first left of the button');
  assert.equal(o.players[2].stack, 103);
  assert.equal(o.players[0].stack, 102);
});

test('a short big blind is all-in; the others still owe the full big blind', () => {
  const h = new Hand({ players: P(100, 100, 4), button: 0, sb: 5, bb: 10, rng: seededRng(5) });
  assert.ok(h.players[2].allIn);
  assert.equal(h.legal().call, 10);
});

test('heads-up against a short all-in big blind there is only the blind actually posted to match', () => {
  const h = new Hand({ players: P(100, 7), button: 0, sb: 5, bb: 10, rng: seededRng(5) });
  assert.ok(h.players[1].allIn);
  assert.equal(h.legal().call, 2, 'call 2 to match the 7 posted, not 5 to match a full blind');
  assert.equal(h.legal().raise, false);
  h.act({ type: 'call' });
  assert.ok(h.over);
  assert.equal(h.pot, 14);
  const g = new Hand({ players: P(100, 4), button: 0, sb: 5, bb: 10, rng: seededRng(6) });
  assert.ok(g.over, 'small blind already covers a 4-chip big blind: no action, the board runs out');
  assert.equal(g.players[0].stack + g.players[1].stack, 104);
});

test('sidePots merges layers with the same players and skips layers only folded players reached', () => {
  const pots = sidePots([
    { id: 'a', committed: 100, folded: true },
    { id: 'b', committed: 50, folded: false },
    { id: 'c', committed: 300, folded: false },
  ]);
  assert.deepEqual(pots.map((p) => [p.amount, p.eligible.join()]), [[150, 'b,c'], [300, 'c']]);
});

test('view() never shows another player’s cards before showdown', () => {
  const h = new Hand({ players: P(100, 100), button: 0, sb: 1, bb: 2, rng: seededRng(9) });
  const v = h.view('p0');
  assert.ok(v.players[0].hole);
  assert.equal(v.players[1].hole, null);
  assert.ok(v.legal);
  assert.equal(h.view('p1').legal, null);
  h.act({ type: 'call' });
  for (let i = 0; i < 8 && !h.over; i++) h.act({ type: 'check' });
  assert.ok(h.view('p0').players[1].hole, 'shown at showdown');
});

test('fuzz: 3,000 random hands of legal play keep every invariant', () => {
  const rng = seededRng(2024);
  for (let t = 0; t < 3000; t++) {
    const n = 2 + Math.floor(rng() * 8);
    const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, stack: 1 + Math.floor(rng() * 400) }));
    const chips = players.reduce((s, p) => s + p.stack, 0);
    const h = new Hand({ players, button: Math.floor(rng() * n), sb: 5, bb: 10, rng });
    let steps = 0;
    while (!h.over) {
      assert.ok(++steps < 500, 'hand terminates');
      const L = h.legal(), r = rng(), opts: Action[] = [];
      if (L.check) opts.push({ type: 'check' }); else opts.push({ type: 'call' }, { type: 'fold' });
      if (L.raise) {
        const to = r < 0.3 ? L.maxTo : L.minTo + Math.floor(rng() * (L.maxTo - L.minTo + 1));
        opts.push({ type: h.betLevel ? 'raise' : 'bet', to });
      }
      h.act(opts[Math.floor(rng() * opts.length)]);
      for (const p of h.players) assert.ok(p.stack >= 0);
    }
    const all = [...h.players.flatMap((p) => p.hole), ...h.board];
    assert.equal(new Set(all).size, all.length, 'no duplicate cards');
    assert.equal(h.players.reduce((s, p) => s + p.stack, 0), chips, 'chips conserved');
    assert.equal(h.pots.reduce((s, p) => s + p.amount, 0), h.pot, 'pots add up');
    if (h.inHand.length > 1) assert.equal(h.board.length, 5);
  }
});
