import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seededRng } from '../../src/poker/cards.ts';
import { Tournament } from '../../src/poker/tournament.ts';

test('a six-player tournament runs to one winner: chips conserved, eliminations ordered, blinds move', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const rng = seededRng(seed);
    const players = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, stack: 500 }));
    const t = new Tournament({ players, levels: [{ sb: 5, bb: 10, hands: 10 }, { sb: 10, bb: 20, hands: 10 }, { sb: 25, bb: 50, hands: 1 }], rng });
    let hands = 0, lastBB = '';
    while (!t.over) {
      assert.ok(++hands < 2000, 'tournament ends');
      const h = t.next();
      assert.equal(h.bb, t.level.bb);
      assert.notEqual(h.players[h.bbIndex].id, lastBB, 'big blind moved on');
      lastBB = h.players[h.bbIndex].id;
      assert.ok(t.seats[t.button].stack > 0, 'button on a live player');
      while (!h.over) {
        const L = h.legal(), r = rng();
        if (L.raise && r < 0.25) h.act({ type: h.betLevel ? 'raise' : 'bet', to: r < 0.08 ? L.maxTo : L.minTo });
        else if (L.check) h.act({ type: 'check' });
        else h.act(r < 0.8 ? { type: 'call' } : { type: 'fold' });
      }
      t.settle();
      assert.equal(t.seats.reduce((s, p) => s + p.stack, 0), 3000);
    }
    assert.equal(t.out.length, 5);
    assert.equal(t.standings.length, 6);
    assert.equal(t.standings[0], t.winner);
    assert.equal(new Set(t.standings).size, 6);
    assert.throws(() => t.next());
  }
});

test('blind levels rise on schedule and the last level holds', () => {
  const t = new Tournament({ players: [{ id: 'a', stack: 1e6 }, { id: 'b', stack: 1e6 }], levels: [{ sb: 1, bb: 2, hands: 2 }, { sb: 2, bb: 4, hands: 1 }], rng: seededRng(1) });
  const seen: number[] = [];
  for (let i = 0; i < 5; i++) {
    const h = t.next(); seen.push(h.bb);
    h.act({ type: 'fold' }); t.settle();
  }
  assert.deepEqual(seen, [2, 2, 4, 4, 4]);
});

test('nobody posts the big blind twice running when the button busts and play goes heads-up', () => {
  let checked = false;
  for (let seed = 1; seed < 60 && !checked; seed++) {
    const t = new Tournament({ players: [{ id: 'a', stack: 10 }, { id: 'b', stack: 500 }, { id: 'c', stack: 500 }], levels: [{ sb: 5, bb: 10, hands: 99 }], rng: seededRng(seed) });
    const h = t.next(); // button a, small blind b, big blind c
    assert.equal(h.players[h.bbIndex].id, 'c');
    while (!h.over) h.act(h.legal().check ? { type: 'check' } : { type: 'call' }); // a calls all-in
    t.settle();
    if (t.alive.length === 3) continue;
    const next = t.next();
    assert.equal(next.players[next.bbIndex].id, 'b', 'big blind moves on from c to b');
    assert.equal(next.players[next.button].id, 'c', 'c takes the button and small blind');
    checked = true;
  }
  assert.ok(checked, 'some seed busts the button');
});

test('a starting button on an empty seat moves to the next player with chips', () => {
  for (const n of [3, 4]) {
    const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, stack: i === 0 ? 0 : 100 }));
    const t = new Tournament({ players, levels: [{ sb: 5, bb: 10, hands: 9 }], rng: seededRng(1) });
    const h = t.next();
    assert.equal(h.players[h.button].id, 'p1');
    assert.equal(h.players.length, n - 1);
  }
});
