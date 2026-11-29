# Poker Intelligence

A Texas Hold'em world inside Datapolis that teaches probability, statistics and machine learning through play. Virtual chips only: no real money, deposits or withdrawals.

## Architecture

| Layer | Where | Depends on |
| --- | --- | --- |
| Rules, evaluation, probability | `src/poker/` (pure TypeScript, no DOM or three.js) | nothing |
| Bots and opponent models | `src/poker/` (Milestones 4, 7) | rules, probability |
| Lessons, scoring, Decision Quality | `src/poker/` + legacy UI kit (Milestones 5–9) | rules, probability |
| Casino and table presentation | `src/world/` (Milestones 2–3) | the engine's events and `Hand.view()` |

The presentation reads a hand only through `Hand.view(playerId)`, which hides other players' hole cards until they are shown at showdown. The table drives the engine with `Hand.act()` and animates `Hand.events`.

## Engine (Milestone 1)

- `cards.ts`: cards are integers 0–51; seeded `mulberry32` generator for reproducible tests and lessons; `randomSeed()` from `crypto.getRandomValues` for real play; unbiased Fisher–Yates `shuffle`; `Deck` never deals a card twice.
- `evaluate.ts`: `handValue(cards)` gives the best five-of-five-to-seven as one comparable number (category, then kickers); `bestHand` gives the five cards and name, including royal flush.
- `game.ts`: `Hand` for two to nine players: blinds (heads-up button posts the small blind), betting rounds, check/call/bet/raise/fold/all-in, the minimum raise as the last full raise, short all-ins that do not reopen raising, uncalled bets returned, side pots, split pots with odd chips left of the button, run-outs when everyone is all-in. Illegal actions throw and leave the hand unchanged.
- `tournament.ts`: rising blind levels; the big blind moves forward one live player each hand and the button follows it (so nobody posts the big blind twice running, also when a bust makes the table heads-up); elimination order and standings.
- `odds.ts`: `choose`, starting-hand classes and probabilities, `outs`, `hitProbability`, `potOdds`, `callEV`, exact or Monte Carlo `equity` of known hands, `equityVsRandom` with a convergence curve.

Simplification: two short all-ins that together make a full raise do not reopen raising (some house rules say they do).

## Tests

`npm run test:unit` (Node's built-in runner, no extra dependencies). Checks include:

- all 2,598,960 five-card hands give the known category counts (40 straight flushes, 624 quads … 1,302,540 high cards);
- 200,000 sampled seven-card hands match the known seven-card frequencies within four standard errors;
- uniform shuffles (chi-square), no duplicate cards, seeds reproduce;
- blinds and action order, minimum raises, short all-ins, side pots, split pots and odd chips, view privacy;
- 3,000 random hands of legal play: chips conserved, pots add up, no duplicates, every hand ends;
- flush draw on the flop: 9 outs, 34.97% by the river; tainted outs on the turn counted exactly;
- exact equity over all 1,712,304 boards for AA against KK; Monte Carlo within four standard errors of exact.

## Chance Club and the table (Milestones 2–3)

- **Building:** `src/world/club.ts`. The facade stands on Chance Market (door at (-74, -40.1), facing the street); the room is built away from the city at (420, 60) like the Bureau office, and the street door teleports you in and out (`World.useDoor`, `World.doorId`, `World.room`).
- **Room:** the main table with six seats (five bots and your empty seat), two side tables with players for atmosphere, a bar with two spectators, a lounge corner, pendant lights and the club board.
- **Table view:** `PokerTable.render(view)` lays out board cards, hole cards (yours face up, others face down until shown), bets, the pot, the dealer button and a ring at the player to act. It only reads a `TableView` built from `Hand.view('you')`, so it never sees hidden cards.
- **Session:** `src/poker/session.ts` runs a cash game (blinds 5/10, buy-in 1,000 virtual chips; anyone who goes broke buys in again). It is pure logic with unit tests: chip conservation over 120 hands with rebuys, button rotation, seeded replay, and coach scoring.
- **Coach and Decision Quality:** on your turn the HUD shows the price of calling (pot odds, counting only chips you can win) and your equity against the players still in, as random hands. A decision facing a bet counts as good when folding matches "equity below the price". This is a first, simple measure: it ignores ranges, position and implied odds, which later levels add.
- **HUD and save:** `src/legacy/poker.js` drives the session, bot pacing and the betting controls (fold, check/call, a bet/raise slider, leave with Esc). Your chips, hands, hands won, Decision Quality counts and rebuys are saved in an optional `poker` field of the existing save, so older saves still load.

## Milestones

1. Engine and evaluator (this).
2. Playable table: betting controls, cards and chips on a 3D table, a pot-odds coach and a first Decision Quality tally (see below).
3. Chance Club: a walk-in building on Chance Market reusing the Bureau office's door, interior, furniture, characters and camera shots (see below).
4. Bot personalities (Mathematician, Bluffer, Conservative, Adaptive, Beginner), always choosing from `legal()`, with seeded test scenarios.
5. Levels 1–4: card probability, hand probabilities, outs and pot odds, expected value; Decision Quality score separate from chips won.
6. Levels 5–6: Bayesian hand ranges with a live posterior view; Monte Carlo with an adjustable sample count and convergence chart.
7. Levels 7–8: opponent statistics and clustering; exploitability and mixed strategies (simplified, not called a Nash equilibrium unless solved).
8. Level 9: configure and train a simple agent against baselines.
9. Level 10 championship; XP, stars, achievements, unlocks, stored as optional save fields so existing saves still load.
10. Performance, end-to-end tests and polish.
