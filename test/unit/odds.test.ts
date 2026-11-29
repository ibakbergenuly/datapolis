import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, seededRng } from '../../src/poker/cards.ts';
import { FLUSH, STRAIGHT } from '../../src/poker/evaluate.ts';
import { choose, classProbability, hitProbability, outs, potOdds, callEV, equity, equityVsRandom, handClass } from '../../src/poker/odds.ts';

const H = (s: string) => parseCards(s);
const near = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('counting: C(52,2) = 1,326 starting hands, C(52,5) = 2,598,960 hands', () => {
  assert.equal(choose(52, 2), 1326);
  assert.equal(choose(52, 5), 2598960);
  assert.equal(choose(48, 5), 1712304);
  assert.equal(choose(5, 7), 0);
});

test('starting-hand probabilities: a given pair 1/221, any pair 1/17, suited 4/17', () => {
  near(classProbability('AA'), 1 / 221, 1e-12);
  near(classProbability('AKs'), 4 / 1326, 1e-12);
  near(classProbability('AKo'), 12 / 1326, 1e-12);
  const R = '23456789TJQKA';
  let pairs = 0, suited = 0, all = 0;
  for (let i = 0; i < 13; i++) for (let j = 0; j <= i; j++) {
    if (i === j) { pairs += classProbability(R[i] + R[j]); all += classProbability(R[i] + R[j]); continue; }
    suited += classProbability(R[i] + R[j] + 's');
    all += classProbability(R[i] + R[j] + 's') + classProbability(R[i] + R[j] + 'o');
  }
  near(pairs, 1 / 17, 1e-12); near(suited, 4 / 17, 1e-12); near(all, 1, 1e-12);
  assert.equal(handClass(H('Kd As')), 'AKo');
  assert.equal(handClass(H('9h Th')), 'T9s');
});

test('a flush draw on the flop: 9 outs, about 35% by the river and 19.6% on the turn alone', () => {
  const hole = H('Ah Kh'), board = H('7h 2h 9c');
  assert.equal(outs(hole, board, FLUSH).length, 9);
  near(hitProbability(9, 47, 2), 1 - (38 * 37) / (47 * 46), 1e-12);
  near(hitProbability(9, 47, 2), 0.3497, 1e-4);
  near(hitProbability(9, 47, 1), 9 / 47, 1e-12);
  // open-ended straight draw: 8 outs
  assert.equal(outs(H('8c 9d'), H('Ts Jh 2c'), STRAIGHT).length, 8);
});

test('pot odds and expected value', () => {
  near(potOdds(50, 150), 0.25, 1e-12); // call 50 into 150: need 25%
  near(callEV(0.25, 50, 150), 0, 1e-12);
  near(callEV(0.35, 50, 150), 20, 1e-9);
  assert.ok(callEV(0.2, 50, 150) < 0);
});

test('exact equity: AA against KK preflop over all 1,712,304 boards', () => {
  const e = equity([H('Ah As'), H('Kd Kc')]);
  assert.ok(e.exact);
  assert.equal(e.samples, 1712304);
  // about 82% / 18% is the figure usually quoted (it shifts by about a point with the suits); exactly 81.06% / 18.55% / 0.38% here
  near(e.win[0], 0.8106, 0.0001, 'AA wins'); near(e.win[1], 0.1855, 0.0001, 'KK wins'); near(e.tie[0], 0.0038, 0.0001, 'split');
  near(e.equity[0] + e.equity[1], 1, 1e-9);
  near(e.tie[0], e.tie[1], 1e-12);
});

test('exact equity on the turn matches counting outs', () => {
  // flush draw against a set on the turn: of the 9 hearts, 9h gives the set quads and 7h, 2h, 3h pair the board
  // for a full house, so only 7 of the 44 unseen cards win
  const e = equity([H('Ah Kh'), H('9s 9d')], H('7h 2h 9c 3s'));
  near(e.win[0], 7 / 44, 1e-12);
});

test('Monte Carlo converges to the exact equity (law of large numbers)', () => {
  const hands = [H('Jc Td'), H('8s 8h')], exact = equity(hands).equity[0];
  const mc = equity(hands, [], { exactLimit: 0, trials: 40_000, rng: seededRng(11) });
  assert.ok(!mc.exact);
  const se = Math.sqrt((exact * (1 - exact)) / 40_000);
  near(mc.equity[0], exact, 4 * se, 'within four standard errors');
  const small = Math.abs(equity(hands, [], { exactLimit: 0, trials: 200, rng: seededRng(11) }).equity[0] - exact);
  assert.ok(small < 0.15);
});

test('equity against random hands: AA against one random hand is about 85%', () => {
  const r = equityVsRandom(H('Ac Ad'), [], 1, 30_000, seededRng(3), 10_000);
  near(r.equity, 0.852, 0.012);
  assert.equal(r.curve.length, 3);
  const r3 = equityVsRandom(H('Ac Ad'), [], 3, 20_000, seededRng(4));
  assert.ok(r3.equity < r.equity, 'more opponents, less equity');
});
