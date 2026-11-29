import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, YOU, OPPONENTS, callOdds } from '../../src/poker/index.ts';

function play(s: Session, hands: number, pick: (s: Session) => any) {
  for (let i = 0; i < hands; i++) {
    const h = s.deal();
    while (!h.over) { if (s.yourTurn) s.act(pick(s)); else assert.ok(s.botStep()); }
  }
}

test('a session plays on with rebuys, conserves chips and moves the button', () => {
  const s = new Session({ seed: 7, you: 1000, trials: 60 });
  let total = 0;
  for (let i = 0; i < 120; i++) {
    const h = s.deal(), start = Object.values(s.stacks).reduce((a, b) => a + b, 0);
    assert.equal(h.players[h.button].id, s.order[i % 6]);
    while (!h.over) { if (s.yourTurn) { const L = h.legal(); s.act(L.check ? { type: 'check' } : { type: 'call' }); } else s.botStep(); }
    assert.equal(Object.values(s.stacks).reduce((a, b) => a + b, 0), start);
    assert.equal(Object.values(s.lastNet).reduce((a, b) => a + b, 0), 0);
    total++;
  }
  assert.equal(total, 120);
  assert.equal(s.handNo, 120);
});

test('the same seed replays the same session', () => {
  const run = () => { const s = new Session({ seed: 11, you: 1000, trials: 60 }); play(s, 30, (x) => (x.hand!.legal().check ? { type: 'check' } : { type: 'fold' })); return JSON.stringify(s.stacks); };
  assert.equal(run(), run());
});

test('coach advice: free checks are not scored; calls and folds are scored against equity versus price', () => {
  const s = new Session({ seed: 3, you: 1000, trials: 60 });
  let seen = 0;
  for (let i = 0; i < 40; i++) {
    const h = s.deal();
    while (!h.over) {
      if (!s.yourTurn) { s.botStep(); continue; }
      const a = s.advice()!, L = h.legal();
      assert.ok(a.equity >= 0 && a.equity <= 1);
      if (L.call === 0) assert.equal(a.verdict, 'free');
      else { assert.equal(a.potOdds, callOdds(h, YOU)); assert.equal(a.verdict, a.equity >= a.potOdds ? 'call' : 'fold'); seen++; }
      const before = s.quality.total;
      s.act(a.verdict === 'fold' ? { type: 'fold' } : L.check ? { type: 'check' } : { type: 'call' });
      assert.equal(s.quality.total, before + (L.call === 0 ? 0 : 1));
    }
  }
  assert.ok(seen > 5);
  assert.equal(s.quality.good, s.quality.total, 'following the coach is always scored good');
  assert.equal(OPPONENTS.length, 5);
});
