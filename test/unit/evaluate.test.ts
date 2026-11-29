import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../../src/poker/cards.ts';
import { handValue, bestHand, categoryOf, combinations } from '../../src/poker/evaluate.ts';
import { fiveCardCategoryCounts } from '../../src/poker/odds.ts';

const v = (s: string) => handValue(parseCards(s));
const name = (s: string) => bestHand(parseCards(s)).name;

test('category counts over all 2,598,960 five-card hands match the known totals', () => {
  // high card … straight flush (royals included), then royal flushes alone
  const known = [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40, 4];
  assert.deepEqual(fiveCardCategoryCounts(), known);
});

test('seven-card category frequencies match the known totals (all 133,784,560 hands, sampled)', () => {
  // exact seven-card counts; checked here by sampling 200k random seven-card hands against them
  const known = [23294460, 58627800, 31433400, 6461620, 6180020, 4047644, 3473184, 224848, 41584];
  const total = 133784560, N = 200_000, counts = new Array(9).fill(0);
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let t = 0; t < N; t++) {
    for (let j = 0; j < 7; j++) { const i = j + Math.floor(rnd() * (52 - j)); [deck[j], deck[i]] = [deck[i], deck[j]]; }
    counts[categoryOf(handValue(deck.slice(0, 7)))]++;
  }
  known.forEach((k, cat) => {
    const p = k / total, se = Math.sqrt((p * (1 - p)) / N);
    assert.ok(Math.abs(counts[cat] / N - p) < 4 * se + 1e-4, `category ${cat}: ${counts[cat] / N} vs ${p}`);
  });
});

test('names every ranking, including the royal flush', () => {
  assert.equal(name('As Ks Qs Js Ts 2d 3c'), 'Royal flush');
  assert.equal(name('9h 8h 7h 6h 5h Ad Ac'), 'Straight flush');
  assert.equal(name('7c 7d 7h 7s Kd 2c 3c'), 'Four of a kind');
  assert.equal(name('Qc Qd Qh 4s 4d 2c 9c'), 'Full house');
  assert.equal(name('Ad 9d 7d 4d 2d Kc Qh'), 'Flush');
  assert.equal(name('9c Td Jh Qs Kd 2c 2h'), 'Straight');
  assert.equal(name('8c 8d 8h As Kd 3c 4h'), 'Three of a kind');
  assert.equal(name('Jc Jd 4h 4s Kd 2c 9h'), 'Two pair');
  assert.equal(name('Tc Td 4h 7s Kd 2c 9h'), 'One pair');
  assert.equal(name('Ac Jd 4h 7s Kd 2c 9h'), 'High card');
});

test('compares by category, then kickers', () => {
  assert.ok(v('As Ks Qs Js Ts') > v('Ks Qs Js Ts 9s'));
  assert.ok(v('Ac Ad Kc Qd 9h') > v('Ac Ad Kc Qd 8h'), 'pair: last kicker decides');
  assert.ok(v('Jc Jd 4h 4s Ad') > v('Jc Jd 4h 4s Kd'), 'two pair: kicker decides');
  assert.ok(v('Jc Jd 5h 5s 2d') > v('Jc Jd 4h 4s Ad'), 'two pair: second pair before kicker');
  assert.ok(v('2c 2d 2h 3s 3d') > v('Ac Ad Kh Ks Qd'), 'full house beats two pair');
  assert.ok(v('3c 3d 3h 2s 2d') > v('2c 2d 2h As Ad'), 'full house: trips rank first');
  assert.ok(v('Ah 9h 7h 4h 3h') > v('Kh Qh Jh 9h 8h'), 'flush: high card first');
  assert.ok(v('6c 5d 4h 3s 2d') > v('Ac 2d 3h 4s 5d'), 'six-high straight beats the wheel');
  assert.equal(name('Ac 2d 3h 4s 5d'), 'Straight');
  assert.ok(v('2c 2d 2h 2s Ad') > v('2c 2d 2h 2s Kd'), 'quads kicker');
  assert.ok(v('Ac Kd Qh Js 9d') > v('Ac Kd Qh Js 8d'));
});

test('seven cards: best five chosen, extra cards ignored', () => {
  assert.equal(v('Qc Qd Qh 4s 4d 4c 9c'), v('Qc Qd Qh 4s 4d'), 'two trips make queens full of fours');
  assert.equal(v('7c 7d 7h 7s Kd Qc Qh'), v('7c 7d 7h 7s Kd'), 'quads keep the best kicker only');
  assert.equal(v('2c 2d 5h 5s 9d 9c Ah'), v('9d 9c 5h 5s Ah'), 'three pairs: top two plus best kicker');
  assert.equal(v('9h 8h 7h 6h 5h 4h Ad'), v('9h 8h 7h 6h 5h'), 'longest run: highest straight flush');
  assert.equal(v('As Ks Qs Js 9s 8s 2d'), v('As Ks Qs Js 9s'), 'six suited: the top five');
  // board plays: both players hold low cards under a broadway board
  assert.equal(v('2c 3d Ah Kd Qs Jc Th'), v('4c 5d Ah Kd Qs Jc Th'));
  const b = bestHand(parseCards('Ac 2d 3h 4s 5d Kc Kh'));
  assert.equal(b.name, 'Straight');
  assert.equal(b.five.length, 5);
});

test('combinations enumerates C(n, k) subsets', () => {
  assert.equal(combinations([1, 2, 3, 4, 5, 6, 7], 5).length, 21);
});
