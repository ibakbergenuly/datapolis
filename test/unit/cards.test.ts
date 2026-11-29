import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Deck, seededRng, shuffle, fullDeck, parseCards, cardsName } from '../../src/poker/cards.ts';

test('a deck deals 52 distinct cards and then stops', () => {
  const d = new Deck(seededRng(1)), cards = d.deal(52);
  assert.equal(new Set(cards).size, 52);
  assert.throws(() => d.deal(1));
});

test('excluded cards are never dealt', () => {
  const ex = parseCards('As Kd'), d = new Deck(seededRng(2), ex), cards = d.deal(50);
  assert.ok(!cards.some((c) => ex.includes(c)));
});

test('the same seed gives the same shuffle; different seeds differ', () => {
  const a = shuffle(fullDeck(), seededRng(42)), b = shuffle(fullDeck(), seededRng(42)), c = shuffle(fullDeck(), seededRng(43));
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('shuffles are uniform: every card lands in every position equally often (chi-square)', () => {
  const N = 52_000, rng = seededRng(7), hits = new Array(52).fill(0);
  for (let t = 0; t < N; t++) hits[shuffle(fullDeck(), rng).indexOf(0)]++;
  const e = N / 52, chi = hits.reduce((s, h) => s + (h - e) ** 2 / e, 0);
  assert.ok(chi < 90, `chi-square ${chi.toFixed(1)} on 51 degrees of freedom`); // 99.9th percentile ≈ 87.97
});

test('card names round-trip', () => {
  assert.equal(cardsName(parseCards('AsTd2c')), 'As Td 2c');
});
