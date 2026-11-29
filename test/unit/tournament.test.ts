import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seededRng } from '../../src/poker/cards.ts';
import { Tournament } from '../../src/poker/tournament.ts';

test('a six-player tournament runs to one winner: chips conserved, eliminations ordered, button moves', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const rng = seededRng(seed);
    const players = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, stack: 500 }));
    const t = new Tournament({ players, levels: [{ sb: 5, bb: 10, hands: 10 }, { sb: 10, bb: 20, hands: 10 }, { sb: 25, bb: 50, hands: 1 }], rng });
    let hands = 0, lastButton = -1;
    while (!t.over) {
      assert.ok(++hands < 2000, 'tournament ends');
      const h = t.next();
      assert.equal(h.bb, t.level.bb);
      assert.notEqual(t.button, lastButton, 'button moved');
      lastButton = t.button;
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
