// Case content. Unchanged from v1 apart from the import/export lines.
import { DS } from './engine.js';
import { h, F, COL, Plot, histogram, slider, note, stat, choiceBlock } from './uikit.js';
import {
  CAMERA_BEST_MIN_RECALL,
  CAMERA_OUTCOME_MIN_RECALL,
  RENT_DESCENT_CONVERGED_RATIO,
  RENT_VALIDATE_MAX_RATIO,
  cameraThresholdPrediction,
  rentDescentPrediction,
  rentValidationPrediction,
} from './predict.js';
/* ===================== Content: cases as data + their workbench widgets ===================== */
const CASES = [];
const teachNote = (teach, result, happened) => result && h('div', { class: `note ${result.correct ? 'ok' : 'warn'}` }, teach.reconcile(result, happened));

/* ---------- 1. The Bank Alert (Chance Market · probabilistic reasoning) ---------- */
CASES.push({
  id: 'bank', district: 'chance', no: 'DB-0101', title: 'The Bank Alert', citizen: 'Marta Vell', role: 'Branch manager, Harbour Savings', coat: 0xd27e6c, skin: 0xb98563, difficulty: 1, minutes: 6, tier: 'free', topic: 'Probabilistic reasoning', spot: [-5, -2],
  objectives: ['Turn rates into counts with a natural-frequency tree', 'Use Bayes’ rule to get the chance a flagged payment is fraud', 'See how the base rate moves the answer'],
  gen(r) {
    const N = 10000, fraudN = r.pick([20, 25, 40, 50]), sens = r.pick([0.9, 0.92, 0.95, 0.96]), fpr = r.pick([0.02, 0.03, 0.04, 0.05]);
    const legitN = N - fraudN, tp = fraudN * sens, fp = legitN * fpr;
    return { N, fraudN, legitN, sens, fpr, tp, fp, post: tp / (tp + fp), base: fraudN / N, amount: r.int(180, 940), mine: {} };
  },
  story: (s) => `Our fraud model just flagged a ${F.gbp(s.amount)} payment from Mr Ade Dorran, a customer for 22 years. The model catches ${F.pct(s.sens, 0)} of real fraud and wrongly flags only ${F.pct(s.fpr, 0)} of normal payments. About ${s.fraudN} in every 10,000 payments are fraudulent. Head office wants his card frozen right now.`,
  stakes: 'Freeze an innocent customer’s card and he may leave the bank. Miss real fraud and the bank pays. How worried should we be?',
  concept: {
    id: 'bayes', title: 'Bayes’ rule and base rates',
    text: 'A test result updates your belief; it does not replace it. Bayes’ rule: P(fraud | flag) = P(flag | fraud) × P(fraud) ÷ P(flag). When the thing you are hunting is rare, most flags come from the huge pool of innocent cases, even when the false-alarm rate is small. The easiest way to see it is to imagine 10,000 cases and count. Base rate × hit rate gives the true alarms. The rest × false-alarm rate gives the false ones. The chance a flag is real is true alarms divided by all alarms.',
    demo: 'baseRate',
    check: { q: 'A condition affects 1 in 1,000 people. A test catches 99% of cases and false-alarms on 1%. You test positive. Roughly how likely is it you have it?', options: [{ t: 'About 99%', ok: false, fb: '99% is the hit rate, P(positive | condition). The question asks the reverse.' }, { t: 'About 9%', ok: true, fb: 'Per 100,000 people: 99 true positives and about 999 false ones. 99 ÷ 1,098 ≈ 9%.' }, { t: 'About 50%', ok: false, fb: 'Count it out: false positives outnumber true ones about ten to one.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What question are we answering?', prompt: 'Which quantity should decide whether to freeze the card?', key: 'frame', weight: 1,
      options: [
        { t: 'P(flag | fraud): how often the model catches fraud', s: 0, fb: 'That is the model’s hit rate. It is given, and it answers a different question.', trap: ['conditional', 'Confused P(flag | fraud) with P(fraud | flag).'] },
        { t: 'P(fraud | flag): the chance this payment is fraud, given that it was flagged', s: 1, fb: 'Right. We know it was flagged; we want the chance it is really fraud.' },
        { t: 'P(fraud): the share of all payments that are fraud', s: 0.25, fb: 'That is the base rate. It is an ingredient, not the answer.' },
        { t: 'The model’s overall accuracy', s: 0, fb: 'Accuracy mixes both kinds of error and ignores that this payment was flagged.' }],
      hints: ['We already know one thing about this payment. Condition on it.', 'P(A | B) reads “the probability of A given that B happened.” What happened here?', 'We observed the flag. We want P(fraud | flag).'] },
    { label: 'Explore', type: 'widget', title: 'Count it out', intro: 'Picture 10,000 payments like this one. Fill in how many land in each box, then check.',
      hints: ['Start at the top: how many of the 10,000 are fraud?', 'Fraud count = 10,000 × base rate. Flagged fraud = fraud count × hit rate. Flagged legitimate = legitimate count × false-alarm rate.', 'Fraud = 10,000 × (fraud per 10,000 ÷ 10,000). Then multiply each branch by its flag rate. Rounding to the nearest whole payment is fine.'],
      render(el, ctx) {
        const s = ctx.st, inputs = {};
        const node = (label, key, given) => h('div', { class: 'node', id: 'node-' + key }, label, given != null ? h('b', {}, F.int(given)) : (inputs[key] = h('input', { type: 'number', inputmode: 'numeric', id: 'tree-' + key, 'aria-label': label })));
        el.append(h('div', { class: 'tree' },
          h('div', { class: 'lvl' }, node('All payments', 'all', 10000)),
          h('div', { class: 'lvl' },
            h('div', { class: 'group' }, node('Fraud', 'fraud'), h('div', { class: 'lvl' }, node(`Flagged (${F.pct(s.sens, 0)} of fraud)`, 'tp'))),
            h('div', { class: 'group' }, node('Legitimate', 'legit'), h('div', { class: 'lvl' }, node(`Flagged (${F.pct(s.fpr, 0)} of legit)`, 'fp'))))));
        const fb = h('div'); let tries = 0;
        const btn = h('button', { class: 'btn primary', id: 'treeCheck', type: 'button' }, 'Check counts');
        btn.onclick = () => {
          const truth = { fraud: s.fraudN, legit: s.legitN, tp: s.tp, fp: s.fp };
          let ok = 0; Object.entries(inputs).forEach(([k, inp]) => { const v = parseFloat(inp.value); const good = Math.abs(v - truth[k]) <= 1; inp.parentElement.classList.toggle('good', good); inp.parentElement.classList.toggle('wrong', !good); if (good) ok++; });
          if (tries === 0) ctx.process('tree', 'Frequency tree, first attempt', ok / 4, 1); tries++;
          fb.replaceChildren(ok === 4 ? note('ok', `Every 10,000 payments produce about <b>${F.int(s.tp + s.fp)}</b> flags, and only <b>${F.int(s.tp)}</b> of them are fraud. Hold that thought.`) : note('bad', `${ok} of 4 boxes are right. Fix the red ones and check again.`));
          if (ok === 4) { Object.values(inputs).forEach((i) => (i.disabled = true)); btn.disabled = true; ctx.done(); }
        };
        el.append(h('div', { class: 'controls' }, btn), fb);
      } },
    { label: 'Fit', type: 'widget', title: 'Estimate P(fraud | flag)', intro: 'Use your tree. Of all the flagged payments, what share are fraud?',
      hints: ['Only flagged payments matter now. The tree’s bottom row has them all.', 'P(fraud | flag) = flagged fraud ÷ (flagged fraud + flagged legitimate).', 'Divide the flagged-fraud count by the total number of flags, then turn it into a percentage.'],
      render(el, ctx) {
        const s = ctx.st; const inp = h('input', { type: 'number', step: '0.1', min: 0, max: 100, id: 'postEst', 'aria-label': 'Your estimate in percent' });
        const btn = h('button', { class: 'btn primary', type: 'button', id: 'postSubmit' }, 'Submit estimate');
        const out = h('div', { class: 'card', hidden: true });
        el.append(h('div', { class: 'controls' }, h('label', {}, 'P(fraud | flag) =', inp, '%'), btn), out);
        btn.onclick = () => {
          const est = parseFloat(inp.value) / 100; if (!isFinite(est)) { inp.focus(); return; }
          s.mine.post = est; btn.disabled = true; inp.disabled = true;
          const frac = DS.clamp(1 - Math.abs(est - s.post) / Math.max(0.6 * s.post, 0.04), 0, 1);
          ctx.outcome('post', 'P(fraud | flag)', frac, 1);
          if (est > 0.5 && s.post < 0.3) ctx.trap('baserate', 'Base-rate neglect: the estimate followed the hit rate and ignored how rare fraud is.');
          out.hidden = false;
          out.append(note(frac > 0.7 ? 'ok' : 'warn', `Exact answer: ${F.int(s.tp)} ÷ (${F.int(s.tp)} + ${F.int(s.fp)}) = <b>${F.pct(s.post)}</b>. You said ${F.pct(est)}. ${est > 0.5 ? 'A high hit rate feels convincing, but rare events make most alarms false.' : ''}`));
          out.append(h('div', { class: 'lede' }, 'Now move the base rate and watch the answer change. Hit rate and false-alarm rate stay fixed.'));
          const lbl = h('p', { class: 'lede', 'aria-live': 'polite' });
          const plot = Plot(out, { height: 220, x: [0.0005, 0.5], xlog: true, y: [0, 1], xlabel: 'Share of payments that are fraud (log scale)', ylabel: 'P(fraud | flag)', xfmt: (v) => (v >= 0.01 ? F.pct(v, 0) : F.pct(v, 2)), yfmt: (v) => F.pct(v, 0) });
          const xs = []; for (let e = -3.3; e <= Math.log10(0.5); e += 0.02) xs.push(10 ** e);
          let cur = s.base;
          const draw = () => plot.draw((p) => { p.line(xs, xs.map((b) => DS.posterior(b, s.sens, s.fpr)), COL.c1, 2.5); p.vline(s.base, COL.muted, 'this bank'); p.dots([[cur, DS.posterior(cur, s.sens, s.fpr)]], COL.signal, 6); });
          const sl = slider('Base rate', { min: -3.3, max: Math.log10(0.5), step: 0.01, value: Math.log10(s.base), id: 'baseSlider', fmt: (v) => '1 in ' + F.int(1 / 10 ** v), oninput: (v) => { cur = 10 ** v; lbl.textContent = `If 1 in ${F.int(1 / cur)} payments were fraud, a flag would mean a ${F.pct(DS.posterior(cur, s.sens, s.fpr))} chance of fraud.`; draw(); } });
          out.append(h('div', { class: 'controls' }, sl), lbl); draw(); lbl.textContent = `At this bank, a flag means a ${F.pct(s.post)} chance of fraud.`;
          ctx.done();
        };
      } },
    { label: 'Decide', type: 'decide', title: 'Make the call', prompt: 'Head office wants the card frozen. What do you recommend to Marta?',
      options: [
        { t: 'Freeze the card now and review the account next week', s: (s) => (s.post > 0.5 ? 1 : 0), fb: 'With most flags being false alarms, freezing punishes many loyal customers.' },
        { t: 'Keep the card active and send Mr Dorran a one-tap verification text', s: (s) => (s.post <= 0.5 ? 1 : 0.4), fb: 'A cheap second signal. If he confirms, the flag was a false alarm; if not, freeze then.' },
        { t: 'Ignore the flag: he has been a customer for 22 years', s: 0.1, fb: 'A flag still raises the chance of fraud far above the base rate. Ignoring it wastes real evidence.' }],
      keywords: ['base rate', 'rare', 'false', 'posterior', 'bayes', '1 in', 'prior', 'alarm', '%'],
      hints: ['Compare your P(fraud | flag) with 50%.', 'If fraud is unlikely but not negligible, look for a cheap action that gathers more evidence.', 'Most flags here are false alarms, so a verification text balances customer trust with risk.'] },
  ],
  rows: (s) => [['P(fraud | flag)', s.mine.post != null ? F.pct(s.mine.post) : '–', F.pct(s.post)], ['Flags per 10,000 payments', '', F.int(s.tp + s.fp)], ['Of which fraud', '', F.int(s.tp)]],
  stronger: ['Draw the frequency tree before reaching for the formula. Counts make base-rate neglect hard to commit.', 'Ask whether the base rate differs for this merchant or payment size; a better prior changes the answer.', 'Combine independent signals. A failed verification text multiplies the odds of fraud; a confirmed one nearly clears it.'],
});

/* ---------- 2. The Claw Machine (Bayes Bay · Bayesian inference) ---------- */
CASES.push({
  id: 'claw', district: 'bayes', no: 'DB-0102', title: 'The Claw Machine', citizen: 'Joss Ferreira', role: 'Parent and regular at the quay arcade', coat: 0x4b9ba7, skin: 0xe0b48f, difficulty: 2, minutes: 8, tier: 'free', topic: 'Bayesian inference', spot: [9, 7],
  objectives: ['Choose a defensible prior', 'Update a posterior as data arrives', 'Report a credible interval and a prediction'],
  gen(r) { const p = r.uniform(0.07, 0.15); const plays = Array.from({ length: 50 }, () => r.bern(p)); return { p, plays, claim: 0.25, prior: [1, 1], seen: 0, mine: {} }; },
  story: () => 'The arcade sign says the claw machine pays out 1 in 4 goes. My kids have spent a fortune and won almost nothing. The owner says I’m just unlucky. I’ve agreed with the Bureau to record 50 test plays, ten at a time.',
  stakes: 'If the machine pays far less than advertised, the arcade is misleading families and Trading Standards should know. If it is fair, we should say so.',
  concept: {
    id: 'beta', title: 'Updating a belief with data',
    text: 'Start with a prior: the win rates you find plausible before any plays. Each win multiplies it by p, each loss by 1 − p. Normalise and you have the posterior. With a Beta(a, b) prior and w wins in n plays, the posterior is Beta(a + w, b + n − w), so the prior acts like a + b imaginary plays. A 90% credible interval holds 90% of the posterior: given the data and prior, a 90% chance the rate lies inside. Maximum likelihood ignores the prior and reports w ÷ n.',
    demo: 'beta',
    check: { q: 'Prior Beta(2, 8), then 3 wins in 10 plays. What is the posterior?', options: [{ t: 'Beta(5, 15)', ok: true, fb: 'a + wins = 2 + 3, b + losses = 8 + 7.' }, { t: 'Beta(3, 7)', ok: false, fb: 'That forgets the prior.' }, { t: 'Beta(5, 7)', ok: false, fb: 'Losses add to b: 8 + 7 = 15.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What are we estimating?', prompt: 'What does Joss really need from 50 test plays?', key: 'frame',
      options: [
        { t: 'One probability, the win rate, plus how sure we are about it', s: 1, fb: 'Yes: a proportion with uncertainty.' },
        { t: 'A regression of wins on time of day', s: 0, fb: 'Nothing suggests time matters, and we have no time data.' },
        { t: 'The number of wins so far', s: 0.25, fb: 'A count is a start, but it says nothing about how confident we can be.' },
        { t: 'Clusters of lucky and unlucky players', s: 0, fb: 'There is one machine and one rate to learn.' }],
      hints: ['Each play is win or lose with some fixed chance.', 'Unknown chance of success → estimate a proportion.', 'We need p and an interval around it.'] },
    { label: 'Prior', type: 'choice', title: 'Pick a prior', prompt: 'Before any plays, which prior for the win rate is defensible?', key: 'prior',
      options: [
        { t: 'Flat: every rate from 0% to 100% equally plausible, Beta(1, 1)', s: 1, fb: 'Honest and neutral. 50 plays will dominate it.', apply: (s) => (s.prior = [1, 1]) },
        { t: 'Weakly informative: claw machines usually pay 5–30%, Beta(2, 8)', s: 1, fb: 'Reasonable background knowledge, worth only 10 imaginary plays.', apply: (s) => (s.prior = [2, 8]) },
        { t: 'The owner’s claim, held firmly: Beta(50, 150), centred on 25%', s: 0, fb: 'That is 200 imaginary plays supplied by the person under investigation. It will drown the 50 real plays.', trap: ['prior', 'Used a strong prior from an interested party.'], apply: (s) => (s.prior = [50, 150]) }],
      hints: ['Whose beliefs should the prior represent in an investigation?', 'A Beta(a, b) prior counts as a + b imaginary plays. Compare that with 50 real ones.', 'Pick a prior that does not come from the owner and is weak relative to the data.'] },
    { label: 'Record', type: 'field', task: 'claw', title: 'Record 50 test plays', intro: 'Your prior is written down before you see a single play, so the data cannot sway it. Now go to the quay arcade and play the machine yourself: 50 goes, ten at a time, every result recorded.',
      where: 'The claw machine at the quay arcade, Bayes Bay. Joss is waiting beside it.', go: 'Go to the arcade', objective: 'Play the claw machine at the quay arcade.', doneTitle: '50 plays recorded. Back to the case file', doneText: 'All 50 plays are recorded. Next, feed them into your prior ten at a time.' },
    { label: 'Update', type: 'widget', title: 'Update, ten plays at a time', intro: 'Feed in the plays you recorded, ten at a time, and watch the posterior sharpen. When all 50 are in, drag the two markers to cover 90% of the posterior as tightly as you can.',
      hints: ['After each batch of ten, a + wins and b + losses.', 'A 90% interval leaves 5% in each tail, or (tighter) cuts where the curve is lowest.', 'Drag the markers until the counter reads 90% and the gap is as narrow as possible; the peak should sit inside.'],
      render(el, ctx) {
        const s = ctx.st; let lo = 0.02, hi = 0.45, locked = false;
        const chips = h('div', { class: 'chips', 'aria-live': 'polite' }), info = h('div', { class: 'stats' });
        const btn = h('button', { class: 'btn primary', type: 'button', id: 'playBatch' }, 'Add the next 10 recorded plays');
        const lock = h('button', { class: 'btn', type: 'button', id: 'lockCI', disabled: true }, 'Lock 90% interval');
        const mass = h('span', { class: 'val' });
        const plot = Plot(el, { height: 250, x: [0, 0.6], y: [0, 12], xlabel: 'Win rate p', ylabel: 'Density', xfmt: (v) => F.pct(v, 0) });
        el.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c5}` }), 'prior'), h('span', {}, h('i', { style: `background:${COL.c1}` }), 'posterior'), h('span', {}, h('i', { style: `background:${COL.c2}` }), 'max likelihood w ÷ n'), h('span', {}, h('i', { style: `background:${COL.muted}` }), 'owner’s 25% claim')));
        el.append(h('div', { class: 'controls' }, btn, lock, mass), chips, info);
        const res = h('div'); el.append(res);
        const post = () => { const seen = s.plays.slice(0, s.seen), w = seen.filter(Boolean).length; return { a: s.prior[0] + w, b: s.prior[1] + s.seen - w, w, n: s.seen }; };
        const draw = () => {
          const P = post(), G = DS.betaGrid(P.a, P.b), G0 = DS.betaGrid(s.prior[0], s.prior[1]);
          plot.y = [0, Math.max(6, Math.max(...G.dens) * 1.1)];
          plot.draw((p) => {
            p.line(G0.xs, G0.dens, COL.c5, 1.6, [5, 4]); p.area(G.xs, G.dens, COL.c1, 0.25); p.line(G.xs, G.dens, COL.c1, 2.4);
            p.vline(0.25, COL.muted, 'claim 25%'); if (P.n) p.vline(P.w / P.n, COL.c2, 'MLE ' + F.pct(P.w / P.n, 0), [2, 0]);
            if (s.seen === 50) { p.band(lo, hi, COL.signal, 0.12); p.handle(lo, COL.signal); p.handle(hi, COL.signal); }
          });
          info.replaceChildren(stat('Plays', P.n), stat('Wins', P.w), stat('Posterior', `Beta(${P.a}, ${P.b})`), stat('Mean', F.pct(P.a / (P.a + P.b))));
          if (s.seen === 50) mass.textContent = 'Inside: ' + F.pct(DS.gridMass(G, lo, hi)) + ' · width ' + F.pct(hi - lo);
        };
        btn.onclick = () => { if (s.seen >= 50) return; const b = s.plays.slice(s.seen, s.seen + 10); chips.append(...b.map((x) => h('span', { class: 'chip ' + (x ? 'w' : 'l') }, x ? 'WIN' : 'lose'))); s.seen += 10; if (s.seen >= 50) { btn.disabled = true; lock.disabled = false; const P = post(), G = DS.betaGrid(P.a, P.b); const m = P.a / (P.a + P.b); lo = Math.max(0.005, m - 0.12); hi = Math.min(0.59, m + 0.2); } draw(); };
        plot.drag({ down: (x) => { if (s.seen < 50 || locked) return false; plot._which = Math.abs(x - lo) < Math.abs(x - hi) ? 'lo' : 'hi'; }, move: (x) => { x = DS.clamp(x, 0.002, 0.598); if (plot._which === 'lo') lo = Math.min(x, hi - 0.005); else hi = Math.max(x, lo + 0.005); draw(); } });
        lock.onclick = () => {
          locked = true; lock.disabled = true; const P = post(), G = DS.betaGrid(P.a, P.b); const m = DS.gridMass(G, lo, hi); const [hl, hh] = DS.hpd(G, 0.9);
          const massF = DS.clamp(1 - Math.abs(m - 0.9) / 0.12, 0, 1), widthF = DS.clamp((hh - hl) / (hi - lo), 0, 1);
          ctx.outcome('ci', '90% credible interval', 0.6 * massF + 0.4 * widthF * (m >= 0.85 ? 1 : 0.5), 1);
          s.mine.ci = [lo, hi]; s.post = P; s.pBelow = DS.gridMass(G, 0, 0.25); s.hpd = [hl, hh];
          const ref = DS.betaGrid(1 + P.w, 1 + 50 - P.w); s.pBelowRef = DS.gridMass(ref, 0, 0.25);
          res.replaceChildren(note(massF > 0.6 ? 'ok' : 'warn', `Your interval ${F.pct(lo)}–${F.pct(hi)} holds ${F.pct(m)} of the posterior. The tightest 90% interval is ${F.pct(hl)}–${F.pct(hh)}. Given this prior and data, P(win rate < 25%) = <b>${F.pct(s.pBelow)}</b>.`));
          ctx.done();
        };
        draw();
      } },
    { label: 'Predict', type: 'widget', title: 'Predict the next ten goes', intro: 'Joss’s daughter wants ten more goes. How many wins should she expect?',
      hints: ['Use the posterior, not the advertised rate.', 'Expected wins = number of goes × posterior mean.', 'Posterior mean = a ÷ (a + b) for the Beta(a, b) shown in the last step.'],
      render(el, ctx) {
        const s = ctx.st, P = s.post; const pm = P.a / (P.a + P.b), truth = 10 * pm;
        const inp = h('input', { type: 'number', step: '0.1', min: 0, max: 10, id: 'predWins', 'aria-label': 'Expected wins' });
        const btn = h('button', { class: 'btn primary', type: 'button', id: 'predSubmit' }, 'Submit');
        const out = h('div', { hidden: true, class: 'card' });
        el.append(h('div', { class: 'controls' }, h('label', {}, 'Expected wins in 10 goes:', inp), btn), out);
        btn.onclick = () => {
          const v = parseFloat(inp.value); if (!isFinite(v)) return; btn.disabled = true; inp.disabled = true; s.mine.pred = v;
          ctx.outcome('pred', 'Posterior prediction', DS.clamp(1 - Math.abs(v - truth) / 1.5, 0, 1), 0.7);
          out.hidden = false;
          out.append(note('', `Posterior mean ${F.pct(pm)} × 10 = <b>${F.n(truth, 1)}</b> expected wins. The advertised rate would promise 2.5. Below: the full posterior predictive distribution, which also carries our uncertainty about p.`));
          const pmf = DS.betaBinomPmf(10, P.a, P.b); const plot = Plot(out, { height: 180, x: [-0.5, 10.5], y: [0, Math.max(...pmf) * 1.15], xlabel: 'Wins in the next 10 goes', ylabel: 'Probability', xfmt: (v) => (Number.isInteger(v) ? v : ''), yfmt: (v) => F.pct(v, 0) });
          plot.draw((p) => { p.bars(pmf.map((_, k) => k - 0.4).concat([10.4]), pmf, COL.c1, 0.85); });
          out.append(choiceBlock(ctx, { key: 'mle', label: 'MLE vs posterior', weight: 0.5, prompt: `Maximum likelihood says ${F.pct(P.w / 50)}; the posterior mean says ${F.pct(pm)}. Why do they differ?`, options: [
            { t: 'The prior adds imaginary plays that pull the estimate towards the prior’s centre', s: 1, fb: 'With a flat prior the pull is tiny; with a strong prior it dominates.' },
            { t: 'Maximum likelihood is a biased mistake', s: 0, fb: 'It is a valid estimate; it just ignores prior knowledge and uncertainty.' },
            { t: 'Rounding error', s: 0, fb: 'The difference is systematic, not rounding.' }], onPick: () => ctx.done() }));
        };
      } },
    { label: 'Decide', type: 'decide', title: 'Report to the Bureau', prompt: 'What should the Bureau tell Joss and the arcade?',
      options: [
        { t: 'The 25% claim stands: no action needed', s: (s) => (s.pBelowRef < 0.5 ? 1 : 0), fb: 'Only right if the posterior puts most of its weight at or above 25%.' },
        { t: 'Refer the arcade to Trading Standards: the machine pays well under 25%', s: (s) => (s.pBelowRef > 0.95 ? 1 : s.pBelowRef > 0.8 ? 0.5 : 0), fb: 'Justified when nearly all of the posterior sits below the claim.' },
        { t: 'Unclear: run 50 more test plays before deciding', s: (s) => (s.pBelowRef >= 0.5 && s.pBelowRef <= 0.95 ? 1 : 0.35), fb: 'Sensible only when the evidence is genuinely mixed.' }],
      keywords: ['posterior', 'credible', 'interval', 'prior', 'likelihood', 'plays', 'probability', '%', 'beta'],
      hints: ['Look at P(win rate < 25%) from the Update step.', 'Above 95%: strong evidence against the claim. Below 50%: the claim survives.', 'If you used a strong prior from the owner, reconsider what the 50 plays alone say.'] },
  ],
  rows: (s) => [['Win rate (posterior mean)', s.post ? F.pct(s.post.a / (s.post.a + s.post.b)) : '–', F.pct(s.p) + ' (hidden true rate)'], ['Your 90% interval', s.mine.ci ? `${F.pct(s.mine.ci[0])}–${F.pct(s.mine.ci[1])}` : '–', s.hpd ? `${F.pct(s.hpd[0])}–${F.pct(s.hpd[1])} (tightest)` : ''], ['P(rate < 25%), flat prior', '', s.pBelowRef != null ? F.pct(s.pBelowRef) : ''], ['Expected wins in 10', s.mine.pred != null ? F.n(s.mine.pred, 1) : '–', s.post ? F.n(10 * s.post.a / (s.post.a + s.post.b), 1) : '']],
  stronger: ['Write down the prior and why before seeing data, and check the answer is robust to a second reasonable prior.', 'Report the probability of the claim being true, not just an interval: it answers the question people asked.', 'Plan the number of plays in advance (here 50) so nobody can stop when the result looks convenient.'],
});

/* ---------- 3. The Ten-Shopper Survey (Bootstrap Bazaar · computational statistics) ---------- */
CASES.push({
  id: 'boot', district: 'boot', no: 'DB-0103', title: 'The Ten-Shopper Survey', citizen: 'Priya Okonkwo', role: 'Chair, Bazaar traders’ council', coat: 0xd6a043, skin: 0x8d5b3c, difficulty: 2, minutes: 8, tier: 'free', topic: 'Computational statistics', spot: [4, 6],
  objectives: ['Build a bootstrap confidence interval by resampling', 'See how sample size changes uncertainty', 'Spot a statistic the bootstrap cannot handle'],
  gen(r) {
    const mu = Math.log(r.uniform(16, 26)), sg = r.uniform(0.6, 0.8), draw = () => Math.round(Math.exp(r.normal(mu, sg)) * 100) / 100;
    return { mu, sg, truth: Math.exp(mu + sg * sg / 2), s10: Array.from({ length: 10 }, draw), s100: Array.from({ length: 100 }, draw), boot: [], mine: {} };
  },
  story: () => 'The council is bidding for six new stalls, and the bid needs a figure for what shoppers spend here. We only have time to ask ten people today. The council wants to print “shoppers spend £X on average” from those ten answers. Can ten answers really carry that?',
  stakes: 'Overstate demand and new traders go bust. Understate it and the Bazaar loses its bid.',
  concept: {
    id: 'bootstrap', title: 'The bootstrap',
    text: 'You cannot rerun the survey a thousand times, but you can pretend your sample is the population. Draw 10 answers from your 10, with replacement, so some repeat and some drop out. Compute the mean. Repeat 1,000 times. The spread of those means approximates how much the mean would vary across real surveys, and their middle 95% is a percentile confidence interval. It works for medians and ratios too. It struggles at the extremes: a resample can never beat the largest value you already saw.',
    demo: 'resample',
    check: { q: 'Why resample with replacement?', options: [{ t: 'So each resample differs; without replacement you always get the same 10 values', ok: true, fb: 'Exactly. Replacement creates the variation that mimics new surveys.' }, { t: 'To make the sample bigger', ok: false, fb: 'Each resample has the same size as the original.' }, { t: 'To remove outliers', ok: false, fb: 'Outliers stay; they just appear more or less often.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What does the council need?', prompt: 'Pick the real question behind Priya’s request.', key: 'frame',
      options: [
        { t: 'A range for the average spend of all shoppers, from only ten answers', s: 1, fb: 'Yes: an estimate plus its uncertainty.' },
        { t: 'The exact average spend of all shoppers', s: 0, fb: 'Ten answers cannot give an exact population value.' },
        { t: 'A model predicting spend from age', s: 0, fb: 'We have no age data, and that is not the question.' },
        { t: 'The single biggest spender', s: 0, fb: 'One shopper does not tell you about the crowd.' }],
      hints: ['Ten people stand in for thousands.', 'Any estimate from a sample comes with uncertainty.', 'We need the average and a range around it.'] },
    { label: 'Survey', type: 'field', task: 'survey', title: 'Ask ten shoppers', intro: 'Walk the Bazaar and ask ten shoppers how much they spent today. Write down each answer exactly as given; you will analyse only what you collect.',
      where: 'Bootstrap Bazaar, between the market stalls. Shoppers who have not been asked yet wear a yellow “?”.', go: 'Go to the Bazaar', objective: 'Ask the shoppers marked “?” at Bootstrap Bazaar.', doneTitle: 'Ten answers in your notebook. Back to the case file', doneText: 'Ten answers collected. Next, look at what they show.' },
    { label: 'Explore', type: 'widget', title: 'Look at your ten answers', intro: 'Each dot is one shopper’s spend, as they told you. The lines mark the mean and the median.',
      hints: ['Compare the mean with the median.', 'When the mean sits well above the median, a few large values are pulling it up.', 'Right-skewed: a long tail of big spenders.'],
      render(el, ctx) {
        const d = ctx.st.s10, mx = Math.max(...d); const srt = [...d].sort((a, b) => a - b);
        const plot = Plot(el, { height: 150, x: [0, mx * 1.1], y: [0, 1], xlabel: 'Spend today (£)', ylabel: '', yfmt: () => '', grid: false, m: { l: 20, r: 14, t: 12, b: 38 } });
        plot.draw((p) => { p.dots(d.map((v, i) => [v, 0.3 + (i % 3) * 0.18]), COL.c2, 5); p.vline(DS.mean(d), COL.c1, 'mean ' + F.gbp(DS.mean(d))); p.vline(DS.quantile(srt, 0.5), COL.c3, 'median ' + F.gbp(DS.quantile(srt, 0.5))); });
        el.append(h('div', { class: 'chips' }, d.map((v) => h('span', { class: 'chip' }, '£' + v.toFixed(2)))));
        el.append(choiceBlock(ctx, { key: 'shape', label: 'Shape of the data', weight: 0.6, prompt: 'What stands out?', options: [
          { t: 'Right-skewed: one or two big spenders pull the mean above the median', s: 1, fb: 'So a formula that assumes a symmetric bell curve may mislead with n = 10.' },
          { t: 'Perfectly symmetric around the mean', s: 0, fb: 'Look at the gap between mean and median.' },
          { t: 'Nothing: the data are fine for any method', s: 0.2, fb: 'Shape matters when the sample is this small.' }], onPick: () => ctx.done() }));
      } },
    { label: 'Choose', type: 'choice', title: 'Choose a method', prompt: 'How will you put a range around the average?', key: 'method',
      options: [
        { t: 'Bootstrap: resample the ten answers with replacement many times and look at the spread of the means', s: 1, fb: 'Few assumptions, and it copes with skew better than the textbook formula.' },
        { t: 'Normal formula: mean ± 1.96 × s ÷ √n', s: 0.5, fb: 'Standard, but with ten skewed values its symmetric interval can mislead.' },
        { t: 'Resample the ten answers without replacement', s: 0, fb: 'Every such “resample” is the same ten numbers reshuffled, so the mean never changes.', trap: ['noreplace', 'Chose resampling without replacement, which produces no variation.'] },
        { t: 'Report the sample mean alone', s: 0, fb: 'No range, no idea how far off it might be.' }],
      hints: ['Which method makes the fewest assumptions about shape?', 'Simulating new surveys from the one you have is the bootstrap idea.', 'Bootstrap, with replacement.'] },
    { label: 'Resample', type: 'widget', title: 'Build the bootstrap distribution', intro: 'Resample at least 1,000 times. Then drag the two markers so they cut off 2.5% of resamples in each tail.',
      hints: ['One click shows what a single resample looks like: some answers repeat.', 'The 95% percentile interval runs from the 2.5th to the 97.5th percentile of the bootstrap means.', 'Drag until the counter shows about 95% inside, with roughly equal tails.'],
      render(el, ctx) {
        const s = ctx.st, r = DS.rng(s.seed ^ 0x5eed); let replace = true, lo = null, hi = null, locked = false;
        const chips = h('div', { class: 'chips', 'aria-live': 'polite' }); const cnt = h('span', { class: 'val' }, '0 resamples');
        const repl = h('input', { type: 'checkbox', checked: true, id: 'withRepl' });
        const plot = Plot(el, { height: 230, x: [0, 1], y: [0, 10], xlabel: 'Mean spend in one resample (£)', ylabel: 'Resamples', xfmt: (v) => '£' + v.toFixed(0) });
        const one = h('button', { class: 'btn', type: 'button', id: 'rs1' }, 'Resample once'), hund = h('button', { class: 'btn', type: 'button', id: 'rs100' }, '+100'), thou = h('button', { class: 'btn primary', type: 'button', id: 'rs1000' }, '+1,000');
        const lock = h('button', { class: 'btn', type: 'button', id: 'lockBoot', disabled: true }, 'Lock 95% interval'); const inside = h('span', { class: 'val' });
        el.append(h('div', { class: 'controls' }, one, hund, thou, h('label', {}, repl, 'with replacement'), cnt), chips, h('div', { class: 'controls' }, lock, inside));
        const res = h('div'); el.append(res);
        const range = () => { const b = s.boot; if (b.length < 30) { const m = DS.mean(s.s10); return [m * 0.4, m * 1.8]; } const srt = [...b].sort((x, y) => x - y); const a = DS.quantile(srt, 0.001), c = DS.quantile(srt, 0.999), pad = (c - a) * 0.15 || 1; return [a - pad, c + pad]; };
        const draw = () => {
          const [a, c] = range(); plot.x = [a, c]; const H = histogram(s.boot, a, c, 44); plot.y = [0, Math.max(5, Math.max(...H.cnt) * 1.12)];
          plot.draw((p) => { p.bars(H.e, H.cnt, COL.c2, 0.85); p.vline(DS.mean(s.s10), COL.c1, 'sample mean'); if (lo != null) { p.band(lo, hi, COL.signal, 0.1); p.handle(lo, COL.signal); p.handle(hi, COL.signal); } });
          cnt.textContent = F.int(s.boot.length) + ' resamples';
          if (lo != null) { const k = s.boot.filter((v) => v >= lo && v <= hi).length; inside.textContent = 'Inside: ' + F.pct(k / s.boot.length) + ` · ${F.gbp(lo)} to ${F.gbp(hi)}`; }
        };
        const add = (B) => {
          if (!replace) { s.boot.push(...Array(B).fill(DS.mean(s.s10))); res.replaceChildren(note('bad', 'Without replacement every resample contains the same ten answers, so every mean is identical. No spread, no interval. Tick “with replacement”.')); }
          else s.boot.push(...DS.bootMeans(s.s10, B, r, true));
          if (s.boot.length >= 1000 && replace && lo == null) { const [a, c] = range(); lo = a + (c - a) * 0.3; hi = a + (c - a) * 0.7; lock.disabled = false; }
          draw();
        };
        one.onclick = () => { if (!replace) return add(1); const idx = Array.from({ length: 10 }, () => Math.floor(r.u() * 10)); const seen = {}; idx.forEach((i) => (seen[i] = (seen[i] || 0) + 1)); chips.replaceChildren(h('span', { class: 'sub' }, 'This resample: '), ...idx.map((i) => h('span', { class: 'chip' + (seen[i] > 1 ? ' rep' : '') }, '£' + s.s10[i].toFixed(2))), h('span', { class: 'sub' }, ` → mean ${F.gbp(DS.mean(idx.map((i) => s.s10[i])))}. Orange answers were drawn more than once.`)); s.boot.push(DS.mean(idx.map((i) => s.s10[i]))); draw(); };
        hund.onclick = () => add(100); thou.onclick = () => add(1000);
        repl.onchange = () => { replace = repl.checked; if (replace) { s.boot = s.boot.filter((v) => v !== DS.mean(s.s10)); res.replaceChildren(); } draw(); };
        plot.drag({ down: (x) => { if (lo == null || locked) return false; plot._w = Math.abs(x - lo) < Math.abs(x - hi) ? 'lo' : 'hi'; }, move: (x) => { if (plot._w === 'lo') lo = Math.min(x, hi - 0.01); else hi = Math.max(x, lo + 0.01); draw(); } });
        lock.onclick = () => {
          locked = true; lock.disabled = true; [one, hund, thou].forEach((b) => (b.disabled = true)); repl.disabled = true;
          const srt = s.boot.filter(() => true).sort((a, b) => a - b); const qlo = DS.quantile(srt, 0.025), qhi = DS.quantile(srt, 0.975);
          s.q = [qlo, qhi]; s.mine.ci = [lo, hi];
          ctx.outcome('ci', 'Bootstrap 95% interval', DS.clamp(1 - (Math.abs(lo - qlo) + Math.abs(hi - qhi)) / (qhi - qlo), 0, 1), 1);
          ctx.outcome('cover', 'Interval covers the true average', lo <= s.truth && s.truth <= hi ? 1 : 0, 0.3);
          res.replaceChildren(note('ok', `The 2.5th and 97.5th percentiles are ${F.gbp(qlo)} and ${F.gbp(qhi)}. You marked ${F.gbp(lo)} to ${F.gbp(hi)}. Notice the interval is lopsided: it stretches further above the mean than below, which the ± formula cannot do.`));
          ctx.done();
        };
        draw();
      } },
    { label: 'Validate', type: 'widget', title: 'Ten shoppers versus a hundred', intro: 'The council can afford a bigger survey. See what 100 answers would do, then test the method’s limits.',
      hints: ['Compare the widths of the two histograms.', 'Standard errors shrink with √n.', '√(100 ÷ 10) ≈ 3.2, so roughly a third of the width.'],
      render(el, ctx) {
        const s = ctx.st, r = DS.rng(s.seed ^ 0xb00); const b10 = DS.bootMeans(s.s10, 2000, r), b100 = DS.bootMeans(s.s100, 2000, r);
        const srt = (a) => [...a].sort((x, y) => x - y); const w = (a) => { const q = srt(a); return DS.quantile(q, 0.975) - DS.quantile(q, 0.025); };
        const all = srt(b10.concat(b100)); const a = DS.quantile(all, 0.001), c = DS.quantile(all, 0.999);
        const H1 = histogram(b10, a, c, 50), H2 = histogram(b100, a, c, 50);
        const plot = Plot(el, { height: 210, x: [a, c], y: [0, Math.max(...H2.cnt) * 1.1], xlabel: 'Bootstrap mean (£)', ylabel: 'Resamples', xfmt: (v) => '£' + v.toFixed(0) });
        plot.draw((p) => { p.bars(H1.e, H1.cnt, COL.c2, 0.6); p.bars(H2.e, H2.cnt, COL.c1, 0.7); });
        el.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c2}` }), `n = 10 · 95% width ${F.gbp(w(b10))}`), h('span', {}, h('i', { style: `background:${COL.c1}` }), `n = 100 · 95% width ${F.gbp(w(b100))}`)));
        s.w10 = w(b10); s.w100 = w(b100); let n = 0; const fin = () => { if (++n === 2) ctx.done(); };
        el.append(choiceBlock(ctx, { key: 'width', label: 'Effect of sample size', weight: 0.7, prompt: 'Ten times the data. How did the interval width change?', options: [
          { t: 'About three times narrower: width shrinks with √n, and √10 ≈ 3.2', s: 1, fb: `Here the ratio is ${F.n(s.w10 / s.w100, 1)}.` },
          { t: 'Ten times narrower', s: 0, fb: 'Uncertainty shrinks with the square root of n, not n.' },
          { t: 'No real change', s: 0, fb: 'Look at the two histograms again.' }], onPick: fin }));
        el.append(choiceBlock(ctx, { key: 'max', label: 'Limits of the bootstrap', weight: 0.7, prompt: 'The council also wants a 95% interval for the <b>largest</b> spend at the Bazaar. Can the bootstrap provide one from these ten answers?', options: [
          { t: `No. A resample can never exceed the largest answer we saw (${F.gbp(Math.max(...s.s10))}), so the interval is stuck below the true maximum`, s: 1, fb: 'Extremes are where the bootstrap breaks down.' },
          { t: 'Yes, the bootstrap works for any statistic', s: 0, fb: 'It fails for extremes such as the maximum.', trap: ['bootmax', 'Assumed the bootstrap works for the maximum.'] }], onPick: fin }));
      } },
    { label: 'Decide', type: 'decide', title: 'Write the bid line', prompt: 'What should go in the council’s bid?',
      options: [
        { t: (s) => `“Average spend ${F.gbp(DS.mean(s.s10))} (95% interval ${s.q ? F.gbp(s.q[0]) + '–' + F.gbp(s.q[1]) : 'from the bootstrap'}, ten shoppers)”, and fund a 100-shopper survey before committing to six stalls`, s: 1, fb: 'Honest about uncertainty, with a cheap plan to reduce it.' },
        { t: (s) => `“Shoppers spend ${F.gbp(DS.mean(s.s10))} on average”, stated as fact`, s: 0, fb: 'Ten answers cannot support a precise claim.' },
        { t: (s) => `Use the biggest spend, ${F.gbp(Math.max(...s.s10))}, to forecast stall income`, s: 0, fb: 'One big spender is not typical.' }],
      keywords: ['interval', 'bootstrap', 'uncertain', 'sample', 'resampl', 'small', 'ten', '10', '95', 'survey'],
      hints: ['Report the estimate with its interval.', 'Say how many people the estimate rests on.', 'A larger survey shrinks the interval about threefold.'] },
  ],
  rows: (s) => [['Your 95% interval', s.mine.ci ? `${F.gbp(s.mine.ci[0])} – ${F.gbp(s.mine.ci[1])}` : '–', s.q ? `${F.gbp(s.q[0])} – ${F.gbp(s.q[1])} (percentiles)` : ''], ['True average spend (hidden)', '', F.gbp(s.truth)], ['Width with 100 shoppers', '', s.w100 ? F.gbp(s.w100) : '']],
  stronger: ['Plot the data first: skew warns you that symmetric formulas may mislead.', 'Use at least a few thousand resamples for stable percentile tails.', 'Name the bootstrap’s limits in the report: small samples and extremes such as the maximum.'],
});

/* ---------- 4. Rent by the River (Linear Lane · linear algorithms) ---------- */
CASES.push({
  id: 'rent', district: 'linear', no: 'DB-0201', title: 'Rent by the River', citizen: 'Tomasz Hale', role: 'Secretary, Linear Lane Tenants’ Union', coat: 0x8c82ad, skin: 0xe8c3a0, difficulty: 2, minutes: 10, tier: 'free', topic: 'Linear regression and gradient descent', spot: [5, -4],
  objectives: ['Find and remove a data-entry error', 'Fit a line by gradient descent and tune the learning rate', 'Choose model complexity on a validation set'],
  gen(r) {
    const a = r.uniform(1750, 2250), b = -r.uniform(140, 260), sd = 120;
    const mk = (n) => Array.from({ length: n }, () => { const x = r.uniform(0.1, 3); return [x, Math.round(a + b * x + r.normal(0, sd))]; });
    const train = mk(34), val = mk(30), test = mk(300); const oi = r.int(0, 33); train[oi] = [train[oi][0], train[oi][1] + 2400];
    return { a, b, sd, train, val, test, oi, mine: {} };
  },
  story: () => 'Landlords say river views add a premium and keep putting rents up. We collected 34 listings with their distance to the river. Before we negotiate, I need a number: how much does each kilometre from the river really change rent?',
  stakes: 'A solid number helps the union negotiate. A wrong one gets torn apart in the meeting.',
  concept: {
    id: 'gd', title: 'Fitting a line by gradient descent',
    text: 'To fit y = a + bx, choose a and b to minimise the mean squared error. For a straight line there is an exact formula, ordinary least squares, but most models have none, so we use gradient descent: find which way the error rises fastest (the gradient) and step the other way, by an amount set by the learning rate. Too small and you crawl; too large and you leap past the minimum and diverge. Adding x², x³ and so on still counts as linear regression, but high degrees chase noise. Ridge regression adds a penalty that keeps coefficients small.',
    demo: 'gd',
    check: { q: 'Your error gets bigger at every gradient-descent step. What is the best fix?', options: [{ t: 'Lower the learning rate', ok: true, fb: 'Growing error means each step overshoots the minimum.' }, { t: 'Run more steps', ok: false, fb: 'More overshooting steps make it worse.' }, { t: 'Add more features', ok: false, fb: 'The optimiser is the problem, not the model.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What kind of problem is this?', prompt: 'Rent in pounds, predicted from distance in kilometres. Which framing fits?', key: 'frame',
      options: [
        { t: 'Regression: the target is a continuous number', s: 1, fb: 'Rent is continuous, so regression.' },
        { t: 'Classification: expensive versus cheap', s: 0.2, fb: 'Binning rent throws away information we need for a £-per-km answer.' },
        { t: 'Clustering of listings', s: 0, fb: 'We have a target to predict, so this is supervised.' }],
      hints: ['Is the thing we predict a category or a number?', 'Continuous targets mean regression.', 'Regression of rent on distance.'] },
    { label: 'Explore', type: 'widget', title: 'Find the typo', intro: 'One listing was typed in wrong. Click it to remove it from the data.',
      hints: ['Look for a point far from the rest.', 'A mistyped leading digit adds thousands of pounds.', 'It is the point sitting far above the cloud.'],
      render(el, ctx) {
        const s = ctx.st; let wrong = 0, removed = false;
        const ys = s.train.map((p) => p[1]); const plot = Plot(el, { height: 250, x: [0, 3.1], y: [Math.min(...ys) - 200, Math.max(...ys) + 300], xlabel: 'Distance to river (km)', ylabel: 'Rent (£ per month)', yfmt: (v) => '£' + F.int(v) });
        const fb = h('div'); el.append(fb);
        const draw = () => plot.draw((p) => { p.dots(s.train.filter((_, i) => !removed || i !== s.oi), COL.c1, 4.5); });
        plot.drag({ down: (x, y, px, py) => {
          if (removed) return false;
          let bi = -1, bd = 16; s.train.forEach((pt, i) => { const d = Math.hypot(plot.sx(pt[0]) - px, plot.sy(pt[1]) - py); if (d < bd) { bd = d; bi = i; } });
          if (bi < 0) return false;
          if (bi === s.oi) { removed = true; s.clean = s.train.filter((_, i) => i !== s.oi); ctx.process('typo', 'Found the data-entry error', DS.clamp(1 - 0.25 * wrong, 0, 1), 1); fb.replaceChildren(note('ok', `Removed: ${F.gbp(s.train[bi][1])} at ${F.n(s.train[bi][0], 1)} km. That listing would have dragged the fitted line upwards.`)); draw(); ctx.done(); }
          else { wrong++; fb.replaceChildren(note('warn', `${F.gbp(s.train[bi][1])} at ${F.n(s.train[bi][0], 1)} km looks plausible. Keep looking.`)); }
          return false;
        } });
        draw();
      } },
    { label: 'By eye', type: 'widget', title: 'Fit a line by eye', intro: 'Drag the two yellow handles to place a line through the data. The error updates as you go.',
      hints: ['Aim for about as many points above the line as below.', 'Squared error punishes big misses, so stay close to the bulk.', 'Rent falls as distance grows, so the line slopes down.'],
      render(el, ctx) {
        const s = ctx.st, d = s.clean, xs = d.map((p) => p[0]), ys = d.map((p) => p[1]); const best = DS.ols(xs, ys); const bestR = Math.sqrt(DS.mse(best.a, best.b, xs, ys));
        let y0 = DS.mean(ys), y3 = DS.mean(ys); const read = h('div', { class: 'stats' });
        const plot = Plot(el, { height: 250, x: [0, 3.1], y: [Math.min(...ys) - 200, Math.max(...ys) + 200], xlabel: 'Distance to river (km)', ylabel: 'Rent (£ per month)', yfmt: (v) => '£' + F.int(v) });
        const lock = h('button', { class: 'btn primary', type: 'button', id: 'lockEye' }, 'Lock my line');
        el.append(read, h('div', { class: 'controls' }, lock));
        const ab = () => ({ a: y0, b: (y3 - y0) / 3 });
        const draw = () => { const { a, b } = ab(); plot.draw((p, g) => { p.dots(d, COL.c1, 4); p.line([0, 3.1], [a, a + b * 3.1], COL.signal, 2.4); [[0, y0], [3, y3]].forEach(([x, y]) => { g.fillStyle = COL.signal; g.beginPath(); g.arc(p.sx(x), p.sy(y), 8, 0, 7); g.fill(); }); }); read.replaceChildren(stat('Your slope', F.gbp(b) + '/km'), stat('Your RMSE', F.gbp(Math.sqrt(DS.mse(a, b, xs, ys))))); };
        plot.drag({ down: (x) => { plot._h = x < 1.55 ? 0 : 3; }, move: (x, y) => { if (plot._h === 0) y0 = y; else y3 = y; draw(); } });
        lock.onclick = () => { const { a, b } = ab(); const r = Math.sqrt(DS.mse(a, b, xs, ys)); s.mine.eye = { a, b }; ctx.outcome('eye', 'Line fitted by eye', DS.clamp((bestR / r) ** 2, 0, 1), 0.5); lock.disabled = true; el.append(note(r < bestR * 1.15 ? 'ok' : 'warn', `Your RMSE is ${F.gbp(r)}. The best possible straight line gets ${F.gbp(bestR)}. Next, let an algorithm find it.`)); ctx.done(); };
        draw();
      } },
    { label: 'Descent', type: 'widget', title: 'Let gradient descent fit it', intro: 'Start from a = 0, b = 0 and take 200 gradient steps. Pick a learning rate, run, and watch the error. Then compare with the exact least-squares answer.',
      hints: ['If the error curve shoots upwards, the steps are too big.', 'Each step moves the parameters by learning rate × gradient. For these data, rates above about 0.25 overshoot.', 'Try a learning rate around 0.1 to 0.2. Run again if it has not settled.'],
      render(el, ctx) {
        const s = ctx.st, d = s.clean, xs = d.map((p) => p[0]), ys = d.map((p) => p[1]); const best = DS.ols(xs, ys); const bestR = Math.sqrt(DS.mse(best.a, best.b, xs, ys));
        let lr = 0.3, a = 0, b = 0, hist = [], anim = null, everDiverged = false, busy = false;
        const sp = h('div', { class: 'split' }); const L = h('div', { class: 'card' }), Rr = h('div', { class: 'card' }); sp.append(L, Rr); el.append(sp);
        const scat = Plot(L, { height: 200, x: [0, 3.1], y: [Math.min(...ys) - 200, Math.max(...ys) + 200], xlabel: 'Distance (km)', ylabel: 'Rent', yfmt: (v) => '£' + (v / 1000).toFixed(1) + 'k' });
        const cost = Plot(Rr, { height: 200, x: [0, 200], y: [50, 1e5], ylog: true, xlabel: 'Step', ylabel: 'RMSE (£, log)', yfmt: (v) => (v >= 1000 ? v / 1000 + 'k' : v) });
        const sl = slider('Learning rate', { min: -2.5, max: Math.log10(0.5), step: 0.01, value: Math.log10(lr), id: 'lrSlider', fmt: (v) => (10 ** v).toFixed(3), oninput: (v) => { if (!busy) lr = +(10 ** v).toFixed(3); } });
        const run = h('button', { class: 'btn primary', type: 'button', id: 'gdRun' }, 'Run 200 steps'), reset = h('button', { class: 'btn', type: 'button', id: 'gdReset' }, 'Reset to a = 0, b = 0');
        const fb = h('div'); el.append(h('div', { class: 'controls' }, sl, run, reset), fb);
        const draw = () => { scat.draw((p) => { p.dots(d, COL.c1, 3.5); if (isFinite(a) && isFinite(b)) p.line([0, 3.1], [a, a + b * 3.1], COL.signal, 2.2); }); cost.x = [0, Math.max(200, hist.length)]; cost.draw((p) => { p.line(hist.map((_, i) => i), hist.map((v) => DS.clamp(v, 50, 1e5)), COL.c6, 2); p.line([0, cost.x[1]], [bestR, bestR], COL.go, 1.4, [5, 4]); }); };
        run.onclick = async () => {
          if (busy) return;
          busy = true; run.disabled = true; reset.disabled = true; sl.input.disabled = true; fb.replaceChildren();
          const startA = a, startB = b;
          const prediction = rentDescentPrediction({ xs, ys, lr, startA, startB });
          const result = prediction.result;
          const call = await ctx.ask('rent-descent', prediction);
          if (!ctx.active()) return;
          let i = 0, diverged = false;
          const tick = () => {
            if (!ctx.active()) { anim = null; busy = false; return; }
            const end = Math.min(i + 4, result.history.length);
            for (; i < end; i++) {
              const point = result.history[i]; a = point.a; b = point.b; hist.push(point.rmse);
              if (result.divergedAt === i + 1) diverged = true;
            }
            draw();
            if (i < result.history.length) { anim = requestAnimationFrame(tick); return; }
            anim = null; busy = false; run.disabled = false; reset.disabled = false; sl.input.disabled = false;
            if (diverged) { everDiverged = true; ctx.trap('overshoot', 'Learning rate too large: gradient descent diverged.'); a = 0; b = 0; hist = []; }
            const reconciliation = teachNote(ctx.teach, call, diverged ? 'The updates crossed the divergence limit.' : `The final fit has a = ${F.gbp(a)} and b = ${F.gbp(b)} per km.`);
            if (diverged) fb.replaceChildren(note('bad', `Overshoot. At learning rate ${lr.toFixed(3)} each step jumps past the minimum and lands somewhere worse, so the error explodes. Lower the rate, reset and run again.`), ...(reconciliation ? [reconciliation] : []));
            else {
              const r = result.rmse;
              if (r < bestR * RENT_DESCENT_CONVERGED_RATIO) { s.fit = best; s.mine.gd = { a, b, lr }; ctx.process('lr', 'Learning rate', everDiverged ? 0.6 : 1, 1); fb.replaceChildren(note('ok', `Converged. Gradient descent: a = ${F.gbp(a)}, b = ${F.gbp(b)} per km. Exact least squares: a = ${F.gbp(best.a)}, b = ${F.gbp(best.b)} per km. Same answer; the formula exists only because this model is so simple.`), ...(reconciliation ? [reconciliation] : [])); ctx.done(); }
              else fb.replaceChildren(note('warn', `Still descending (RMSE ${F.gbp(r)}, best possible ${F.gbp(bestR)}). Raise the learning rate a little, or press Run again to continue from here.`), ...(reconciliation ? [reconciliation] : []));
            }
          };
          if (result.history.length) {
            anim = requestAnimationFrame(tick);
          } else {
            busy = false; run.disabled = false; reset.disabled = false; sl.input.disabled = false;
          }
        };
        reset.onclick = () => { if (busy) return; a = 0; b = 0; hist = []; draw(); };
        draw();
      } },
    { label: 'Validate', type: 'widget', title: 'How complex should the model be?', intro: 'Try polynomial curves. Training points are blue; a separate validation set (hollow orange) was held back. Pick the degree and ridge penalty that predict the validation set best, then lock it.',
      hints: ['Training error always falls as the degree rises. Watch validation error instead.', 'When validation error rises while training error keeps falling, you are overfitting.', 'The simplest model with the lowest validation error wins. Ridge can tame a wiggly curve.'],
      render(el, ctx) {
        const s = ctx.st, d = s.clean, xs = d.map((p) => p[0]), ys = d.map((p) => p[1]), vx = s.val.map((p) => p[0]), vy = s.val.map((p) => p[1]);
        const lams = [0, 1e-4, 1e-3, 1e-2, 0.1, 1]; let deg = 6, li = 0, locked = false;
        const sp = h('div', { class: 'split' }); const L = h('div', { class: 'card' }), Rr = h('div', { class: 'card' }); sp.append(L, Rr); el.append(sp);
        const all = ys.concat(vy); const scat = Plot(L, { height: 220, x: [0, 3.1], y: [Math.min(...all) - 250, Math.max(...all) + 250], xlabel: 'Distance (km)', ylabel: 'Rent', yfmt: (v) => '£' + (v / 1000).toFixed(1) + 'k' });
        const err = Plot(Rr, { height: 220, x: [0.5, 10.5], y: [0, 400], xlabel: 'Polynomial degree', ylabel: 'RMSE (£)', xfmt: (v) => (Number.isInteger(v) ? v : '') });
        const read = h('div', { class: 'stats' });
        const dS = slider('Degree', { min: 1, max: 10, step: 1, value: deg, id: 'degSlider', oninput: (v) => { if (locked) return; deg = v; draw(); } });
        const lS = slider('Ridge λ', { min: 0, max: 5, step: 1, value: 0, id: 'lamSlider', fmt: (v) => (lams[v] === 0 ? 'none' : lams[v]), oninput: (v) => { if (locked) return; li = v; draw(); } });
        const lock = h('button', { class: 'btn primary', type: 'button', id: 'lockPoly' }, 'Lock this model'); const fb = h('div');
        el.append(h('div', { class: 'controls' }, dS, lS, lock), read, h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c1}` }), 'training RMSE'), h('span', {}, h('i', { style: `background:${COL.c2}` }), 'validation RMSE')), fb);
        const draw = () => {
          const m = DS.polyRidge(xs, ys, deg, lams[li]); const gx = []; for (let x = 0; x <= 3.1; x += 0.02) gx.push(x);
          scat.draw((p) => { p.dots(d, COL.c1, 3.4); p.dots(s.val, COL.c2, 3.6, true); p.line(gx, gx.map(m.f), COL.signal, 2.2); });
          const tr = [], va = []; for (let k = 1; k <= 10; k++) { const mk = DS.polyRidge(xs, ys, k, lams[li]); tr.push(DS.rmse(mk.f, xs, ys)); va.push(DS.rmse(mk.f, vx, vy)); }
          err.y = [0, Math.min(800, Math.max(...va) * 1.1)];
          err.draw((p) => { const ks = tr.map((_, i) => i + 1); p.line(ks, tr, COL.c1, 2); p.dots(ks.map((k, i) => [k, tr[i]]), COL.c1, 3); p.line(ks, va.map((v) => Math.min(v, 800)), COL.c2, 2); p.dots(ks.map((k, i) => [k, Math.min(va[i], 800)]), COL.c2, 3); p.vline(deg, COL.signal, 'yours'); });
          read.replaceChildren(stat('Training RMSE', F.gbp(tr[deg - 1])), stat('Validation RMSE', F.gbp(va[deg - 1])));
        };
        lock.onclick = async () => {
          if (locked) return;
          lock.disabled = true; dS.input.disabled = true; lS.input.disabled = true;
          locked = true;
          const selectedDeg = deg, selectedLam = lams[li];
          const tx = s.test.map((p) => p[0]), ty = s.test.map((p) => p[1]);
          const prediction = rentValidationPrediction({ xs, ys, vx, vy, tx, ty, degree: selectedDeg, lambda: selectedLam, lambdas: lams });
          const call = await ctx.ask('rent-validate', prediction);
          if (!ctx.active()) return;
          const mine = prediction.testRmse, best = prediction.bestTestRmse;
          s.mine.poly = { deg: selectedDeg, lam: selectedLam, test: mine }; s.bestTest = best;
          ctx.outcome('poly', 'Model complexity (hidden test set)', DS.clamp((best / mine) ** 2, 0, 1), 1);
          if (selectedDeg >= 7 && selectedLam === 0) ctx.trap('overfit', 'Picked a high-degree polynomial with no regularisation.');
          const reconciliation = teachNote(ctx.teach, call, `The held-out RMSE was ${F.gbp(mine)}; the best choice scored ${F.gbp(best)}.`);
          fb.replaceChildren(note(mine < best * RENT_VALIDATE_MAX_RATIO ? 'ok' : 'warn', `On 300 listings the model never saw, your model’s RMSE is ${F.gbp(mine)}; the best choice scores ${F.gbp(best)}. The true relationship here is a straight line, so extra wiggles only fit noise.`),
            ...(reconciliation ? [reconciliation] : []));
          ctx.done();
        };
        draw();
      } },
    { label: 'Decide', type: 'decide', title: 'Brief the union', prompt: 'What does Tomasz take into the negotiation?',
      numeric: { label: 'Rent change per extra km from the river (£ per month)', truth: (s) => s.b, tol: 70, fmt: (v) => F.gbp(v) + '/km' },
      options: [
        { t: (s) => `“Each km further from the river is linked to about ${F.gbp(Math.abs(s.fit ? s.fit.b : 200))} lower rent a month”, with the caveat that distance is one factor among many`, s: 1, fb: 'A clear number with honest limits. Regression shows association, not proof that the river causes it.' },
        { t: 'Present the degree-10 curve as the official rent formula', s: 0, fb: 'It wiggles to fit noise and fails on new listings.' },
        { t: 'Say distance has no effect: the scatter is noisy', s: 0, fb: 'Noise around a clear downward trend is still a trend.' }],
      keywords: ['slope', 'km', 'outlier', 'typo', 'validation', 'overfit', 'error', 'noise', 'caus', 'factor', 'line'],
      hints: ['Use the slope b from the converged gradient-descent fit.', 'Rent falls with distance, so the number is negative.', 'Round to the nearest £10 and mention its limits.'] },
  ],
  rows: (s) => [['Slope (£/km)', s.mine.numeric != null ? F.gbp(s.mine.numeric) : '–', F.gbp(s.b) + ' (hidden truth)'], ['Least-squares slope on cleaned data', '', s.fit ? F.gbp(s.fit.b) : ''], ['Model test RMSE', s.mine.poly ? F.gbp(s.mine.poly.test) + ` (degree ${s.mine.poly.deg})` : '–', s.bestTest ? F.gbp(s.bestTest) : '']],
  stronger: ['Plot before fitting: a single typo can bend a least-squares line, because squared error rewards chasing big misses.', 'Scale features before gradient descent so one learning rate suits every parameter.', 'Choose complexity on validation data, and keep a test set you never touch until the end.'],
});

/* ---------- 5. The 99% Camera (Courthouse · model validation) ---------- */
CASES.push({
  id: 'camera', district: 'court', no: 'DB-0202', title: 'The 99% Camera', citizen: 'Judge Amara Osei', role: 'Chair, Road Safety Panel', coat: 0x2b3446, skin: 0x7a4e33, difficulty: 3, minutes: 10, tier: 'pass', topic: 'Model validation', spot: [-6, -5],
  objectives: ['See why accuracy misleads on rare events', 'Trade precision against recall with a threshold', 'Tune on validation, report on test'],
  gen(r) {
    const prev = r.uniform(0.009, 0.014), a1 = r.uniform(5, 6.5), b1 = r.uniform(2.2, 3.2);
    const mk = (n) => { const sc = [], lb = []; for (let i = 0; i < n; i++) { const y = r.bern(prev); lb.push(y); sc.push(y ? r.beta(a1, b1) : r.beta(1.3, 7.5)); } return { sc, lb }; };
    return { prev, val: mk(5000), test: mk(5000), vendorT: 0.93, mine: {} };
  },
  story: (s) => { const c = DS.confusion(s.val.sc, s.val.lb, s.vendorT); return `The city paid for a camera that spots cyclists jumping the red light at Court Junction. The vendor promises “${F.pct(c.acc, 1)} accuracy”. In its trial month it caught ${c.tp} of ${c.tp + c.fn} offences. Residents are furious and the vendor says the numbers prove it works.`; },
  stakes: 'The panel must decide whether to keep paying for the camera, retune it, or scrap it, and every fine it issues must be defensible in court.',
  concept: {
    id: 'pr', title: 'Precision, recall and thresholds',
    text: 'Accuracy hides rare events. If 1% of cases are positive, a model that always says “no” scores 99%. Instead count the four outcomes in a confusion matrix. Recall = TP ÷ (TP + FN): of real offences, how many we catch. Precision = TP ÷ (TP + FP): of our flags, how many are right. Moving the score threshold trades one for the other, and the ROC curve shows every trade-off at once. Tune the threshold on a validation set, then report on a test set you never touched.',
    demo: 'threshold',
    check: { q: 'Lowering the decision threshold usually…', options: [{ t: 'raises recall and lowers precision', ok: true, fb: 'More flags: more real offences caught, but more false alarms too.' }, { t: 'raises both', ok: false, fb: 'Rarely possible: you buy recall with false positives.' }, { t: 'changes nothing', ok: false, fb: 'The threshold decides which scores count as a flag.' }] },
  },
  steps: [
    { label: 'Explore', type: 'widget', title: 'What is really going on?', intro: 'Trial month, vendor settings. Each event is a cyclist passing the junction on red or green.',
      hints: ['Compare the number of offences with the number of events.', 'If almost nothing is positive, “always negative” scores almost perfectly.', 'Class imbalance makes accuracy meaningless here.'],
      render(el, ctx) {
        const s = ctx.st, c = DS.confusion(s.val.sc, s.val.lb, s.vendorT);
        el.append(h('div', { class: 'stats' }, stat('Events', F.int(s.val.sc.length)), stat('Offences', F.int(c.tp + c.fn)), stat('Accuracy', F.pct(c.acc)), stat('Offences caught', `${c.tp} of ${c.tp + c.fn}`), stat('Vendor threshold', s.vendorT)));
        el.append(choiceBlock(ctx, { key: 'why', label: 'Why accuracy misleads', prompt: 'How can a camera be 99% accurate and catch almost nobody?', options: [
          { t: `Only about ${F.pct(s.prev, 1)} of events are offences, so predicting “no offence” every time already scores about 99%`, s: 1, fb: 'Class imbalance. Accuracy rewards the lazy answer.' },
          { t: 'The camera hardware is broken', s: 0, fb: 'Its scores are fine; the problem is how we judge them.' },
          { t: 'The vendor lied about accuracy', s: 0.2, fb: 'The accuracy figure is true. It is just the wrong measure.' }], onPick: () => ctx.done() }));
      } },
    { label: 'Metric', type: 'choice', title: 'Judge it properly', prompt: 'Which measures should the panel use?', key: 'metric',
      options: [
        { t: 'Recall (share of offences caught) and precision (share of flags that are real offences)', s: 1, fb: 'They answer the panel’s two worries: missed offences and wrongful fines.' },
        { t: 'Accuracy, as the vendor reports', s: 0, fb: 'Accuracy is dominated by the 99% of innocent events.', trap: ['accuracy', 'Judged an imbalanced problem by accuracy.'] },
        { t: 'R², as for regression', s: 0, fb: 'This is classification, not regression.' }],
      hints: ['Name the two ways the camera can fail.', 'Missed offences and wrongful fines each need their own measure.', 'Recall for misses, precision for wrongful fines.'] },
    { label: 'Threshold', type: 'widget', title: 'Set the threshold', intro: 'The panel wants the camera to catch at least 80% of offences, with precision as high as possible. Tune on the validation month, then lock it to run once on the untouched test month.',
      hints: ['The vendor’s threshold is very high, so almost no scores cross it.', 'Slide the threshold down until recall reaches 80%; going lower only buys false alarms.', 'Stop at the highest threshold that still gives recall ≥ 80% on validation, maybe a touch lower for safety.'],
      render(el, ctx) {
        const s = ctx.st, V = s.val; let t = s.vendorT, locked = false;
        const sp = h('div', { class: 'split' }); const L = h('div', { class: 'card' }), Rr = h('div', { class: 'card' }); sp.append(L, Rr); el.append(sp);
        const pos = V.sc.filter((_, i) => V.lb[i]), neg = V.sc.filter((_, i) => !V.lb[i]);
        const Hp = histogram(pos, 0, 1, 40), Hn = histogram(neg, 0, 1, 40); const np = Hp.cnt.map((c) => c / pos.length), nn = Hn.cnt.map((c) => c / neg.length);
        const dist = Plot(L, { height: 200, x: [0, 1], y: [0, Math.max(...np, ...nn) * 1.1], xlabel: 'Camera score', ylabel: 'Share of class', yfmt: (v) => F.pct(v, 0) });
        const R = DS.roc(V.sc, V.lb); const rocP = Plot(Rr, { height: 200, x: [0, 1], y: [0, 1], xlabel: 'False positive rate', ylabel: 'Recall', xfmt: (v) => F.pct(v, 0), yfmt: (v) => F.pct(v, 0) });
        L.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c2}` }), 'offences'), h('span', {}, h('i', { style: `background:${COL.c1}` }), 'innocent events')));
        Rr.append(h('div', { class: 'legend' }, h('span', {}, `ROC curve · AUC ${F.n(R.auc, 3)}`)));
        const cm = h('div', { style: 'overflow-x:auto' }), read = h('div', { class: 'stats' });
        const sl = slider('Threshold', { min: 0.02, max: 0.98, step: 0.005, value: t, id: 'thrSlider', fmt: (v) => v.toFixed(3), oninput: (v) => { if (locked) return; t = v; draw(); } });
        const lock = h('button', { class: 'btn primary', type: 'button', id: 'lockThr' }, 'Lock & run on test month'); const fb = h('div');
        el.append(h('div', { class: 'controls' }, sl, lock), read, cm, fb);
        const draw = () => {
          const c = DS.confusion(V.sc, V.lb, t);
          dist.draw((p) => { p.bars(Hn.e, nn, COL.c1, 0.6); p.bars(Hp.e, np, COL.c2, 0.7); p.band(t, 1, COL.signal, 0.08); p.vline(t, COL.signal, 'flag above ' + t.toFixed(2), [0, 0], 2); });
          rocP.draw((p) => { p.line([0, 1], [0, 1], COL.muted, 1, [4, 4]); p.line(R.pts.map((q) => q[0]), R.pts.map((q) => q[1]), COL.c1, 2.2); p.dots([[c.fpr, c.rec]], COL.signal, 6); p.line([0, 1], [0.8, 0.8], COL.go, 1.2, [3, 3]); });
          read.replaceChildren(stat('Recall', F.pct(c.rec)), stat('Precision', F.pct(c.prec)), stat('F1', c.prec + c.rec ? F.n(2 * c.prec * c.rec / (c.prec + c.rec), 2) : '0'), stat('Accuracy', F.pct(c.acc)));
          cm.replaceChildren(h('table', { class: 'cm' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Flagged'), h('th', {}, 'Not flagged')), h('tr', {}, h('th', {}, 'Offence'), h('td', {}, c.tp), h('td', {}, c.fn)), h('tr', {}, h('th', {}, 'Innocent'), h('td', {}, c.fp), h('td', {}, F.int(c.tn)))));
        };
        lock.onclick = async () => {
          if (locked) return;
          locked = true; lock.disabled = true; sl.input.disabled = true;
          const selectedThreshold = t;
          const prediction = cameraThresholdPrediction({
            threshold: selectedThreshold,
            validationScores: V.sc, validationLabels: V.lb,
            testScores: s.test.sc, testLabels: s.test.lb,
          });
          const call = await ctx.ask('camera-threshold', prediction);
          if (!ctx.active()) return;
          const c = prediction.test, bestP = prediction.bestPrecision;
          s.mine.t = selectedThreshold; s.testRes = c; s.bestP = bestP;
          ctx.outcome('thr', 'Threshold on the test month', c.rec >= CAMERA_OUTCOME_MIN_RECALL ? DS.clamp(c.prec / bestP, 0, 1) : 0.5 * c.rec / CAMERA_BEST_MIN_RECALL, 1);
          if (selectedThreshold >= 0.9) ctx.trap('vendor', 'Kept a threshold so high the camera misses most offences.');
          const reconciliation = teachNote(ctx.teach, call, `It caught ${c.tp} offences, missed ${c.fn}, and flagged ${c.fp} innocent events.`);
          fb.replaceChildren(note(c.rec >= CAMERA_OUTCOME_MIN_RECALL ? 'ok' : 'warn', `Test month at threshold ${selectedThreshold.toFixed(3)}: recall <b>${F.pct(c.rec)}</b>, precision <b>${F.pct(c.prec)}</b> (${c.tp} caught, ${c.fn} missed, ${c.fp} false alarms). The best any threshold could do with recall ≥ 80% was precision ${F.pct(bestP)}.`),
            ...(reconciliation ? [reconciliation] : []));
          ctx.done();
        };
        draw();
      } },
    { label: 'Validate', type: 'widget', title: 'Read the learning curves', intro: 'The vendor also trained a heavier model. Here is its error as training data grows.',
      hints: ['Look at the gap between the two curves.', 'Low training error with much higher validation error means the model memorises the training data.', 'Overfitting: more data or a simpler, regularised model.'],
      render(el, ctx) {
        const ns = [200, 400, 700, 1000, 1500, 2000, 3000, 4000, 5000]; const tr = ns.map((n) => 0.02 + 0.03 * Math.exp(-n / 900)), va = ns.map((n) => 0.11 + 0.9 / Math.sqrt(n / 30));
        const plot = Plot(el, { height: 200, x: [0, 5200], y: [0, 0.9], xlabel: 'Training examples', ylabel: 'Error rate', xfmt: (v) => F.int(v), yfmt: (v) => F.pct(v, 0) });
        plot.draw((p) => { p.line(ns, tr, COL.c1, 2.2); p.dots(ns.map((n, i) => [n, tr[i]]), COL.c1, 3); p.line(ns, va, COL.c2, 2.2); p.dots(ns.map((n, i) => [n, va[i]]), COL.c2, 3); });
        el.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c1}` }), 'training error'), h('span', {}, h('i', { style: `background:${COL.c2}` }), 'validation error')));
        let n = 0; const fin = () => { if (++n === 2) ctx.done(); };
        el.append(choiceBlock(ctx, { key: 'curves', label: 'Learning curves', weight: 0.8, prompt: 'What do these curves say about the heavy model?', options: [
          { t: 'Overfitting (high variance): a big gap that narrows with data. More data or a simpler, regularised model will help', s: 1, fb: 'Training error is near zero while validation error stays high.' },
          { t: 'Underfitting (high bias): both errors are high and close together', s: 0, fb: 'That would show two high curves converging. Here they are far apart.' },
          { t: 'The model is ready to deploy', s: 0, fb: 'Validation error is many times the training error.' }], onPick: fin }));
        el.append(choiceBlock(ctx, { key: 'leak', label: 'Protecting the test set', weight: 0.8, prompt: 'Before go-live, the vendor wants to retune the threshold on the test month too, “to use all the data”. Should the panel agree?', options: [
          { t: 'No. Once you tune on the test set, its score is no longer an honest estimate of future performance', s: 1, fb: 'Keep the test set untouched; if you need more tuning data, collect a new validation month.' },
          { t: 'Yes. More data always helps', s: 0, fb: 'More data for training, yes. But then you have no unbiased test left.', trap: ['leak', 'Allowed tuning on the test set.'] }], onPick: fin }));
      } },
    { label: 'Decide', type: 'decide', title: 'Advise the panel', prompt: 'What should the Road Safety Panel do?',
      options: [
        { t: 'Keep the vendor’s 0.93 threshold; accuracy is excellent', s: 0, fb: 'It misses most offences.' },
        { t: (s) => `Retune to threshold ${s.mine.t != null ? s.mine.t.toFixed(2) : 'from validation'} and send every flag to a human reviewer before any fine`, s: (s) => (s.testRes && s.testRes.rec >= 0.75 ? 1 : 0.6), fb: 'High recall from the camera; humans remove the false alarms so fines stay defensible.' },
        { t: (s) => `Retune to threshold ${s.mine.t != null ? s.mine.t.toFixed(2) : 'from validation'} and issue fines automatically`, s: 0.3, fb: (s) => (s.testRes ? `At ${F.pct(s.testRes.prec, 0)} precision, most automatic fines would land on innocent cyclists.` : 'Low precision means many wrongful fines.') },
        { t: 'Scrap the camera', s: 0.2, fb: 'Its scores separate offences well (high AUC). The threshold was the problem.' }],
      keywords: ['recall', 'precision', 'imbalance', 'threshold', 'false positive', 'false alarm', 'review', 'accuracy', 'test'],
      hints: ['Look at the precision you achieved on the test month.', 'At low precision, many flags are innocent cyclists.', 'Catch most offences, then check each flag before fining.'] },
  ],
  rows: (s) => [['Threshold', s.mine.t != null ? s.mine.t.toFixed(3) : '–', `vendor ${s.vendorT}`], ['Test recall', s.testRes ? F.pct(s.testRes.rec) : '–', '≥ 80% required'], ['Test precision', s.testRes ? F.pct(s.testRes.prec) : '–', s.bestP ? F.pct(s.bestP) + ' (best at recall ≥ 80%)' : '']],
  stronger: ['Report a confusion matrix, never accuracy alone, when classes are imbalanced.', 'Choose the threshold from the costs: a missed offence versus a wrongful fine.', 'Keep three sets: train, validation for tuning, and an untouched test set for the final number.'],
});

/* ---------- 6. Where should the bike docks go? (Cluster Cove · unsupervised learning) ---------- */
CASES.push({
  id: 'docks', district: 'cove', no: 'DB-0203', title: 'Where Should the Bike Docks Go?', citizen: 'Rafi Lindqvist', role: 'Cycle scheme manager', coat: 0x3fa877, skin: 0xf0d0b0, difficulty: 3, minutes: 10, tier: 'pass', topic: 'Clustering', spot: [-14, 8],
  objectives: ['Clean GPS noise with DBSCAN', 'Choose K with an elbow plot', 'Run k-means and avoid a poor local minimum'],
  gen(r) {
    const K = r.int(3, 5), C = [];
    while (C.length < K) { const c = [r.uniform(0.15, 0.85), r.uniform(0.18, 0.82)]; if (C.every((q) => DS.d2(q, c) > 0.28 ** 2)) C.push(c); }
    const pts = [], glitch = [];
    C.forEach((c) => { const n = r.int(45, 75), sx = r.uniform(0.04, 0.065), sy = r.uniform(0.04, 0.065); for (let i = 0; i < n; i++) { pts.push([DS.clamp(r.normal(c[0], sx), 0.01, 0.99), DS.clamp(r.normal(c[1], sy), 0.01, 0.99)]); glitch.push(false); } });
    let g = 0; while (g < 9) { const q = [r.uniform(0.02, 0.98), r.uniform(0.02, 0.98)]; if (C.every((c) => DS.d2(c, q) > 0.24 ** 2) && pts.every((p) => DS.d2(p, q) > 0.08 ** 2)) { pts.push(q); glitch.push(true); g++; } }
    return { K, C, pts, glitch, mine: {} };
  },
  story: (s) => `We logged ${s.pts.length} trip starts around the Cove last month from the app’s GPS. The council will fund a handful of new docks. I want them where people actually start trips. Some of these GPS points look odd to me.`,
  stakes: 'Docks in the wrong place sit empty and the scheme loses its funding.',
  concept: {
    id: 'kmeans', title: 'K-means and DBSCAN',
    text: 'K-means splits points into K groups. Start with K centres, assign every point to its nearest centre, move each centre to the mean of its points, and repeat until nothing changes. It minimises inertia: total squared distance from points to their centre. Bad starting centres can trap it in a poor solution, so run it several times; k-means++ picks spread-out starts. To choose K, plot inertia against K and look for the elbow. K-means puts every point somewhere, so outliers drag centres. DBSCAN finds dense regions and labels isolated points as noise.',
    demo: 'centroid',
    check: { q: 'Inertia always falls as K grows. Why not set K to the number of points?', options: [{ t: 'Every trip would be its own cluster: zero inertia and no insight', ok: true, fb: 'We want few groups that each explain many points.' }, { t: 'K-means cannot run with large K', ok: false, fb: 'It can; it is just pointless.' }, { t: 'Inertia would go up', ok: false, fb: 'It would reach zero.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What kind of problem is this?', prompt: 'We have trip start locations and no labels. What are we doing?', key: 'frame',
      options: [
        { t: 'Unsupervised clustering: find groups of nearby trip starts', s: 1, fb: 'No target column, so we look for structure.' },
        { t: 'Classification of trips into dock locations', s: 0, fb: 'Classification needs labelled examples; we have none.' },
        { t: 'Regression of latitude on longitude', s: 0, fb: 'That fits a line through the map, which says nothing about hotspots.' }],
      hints: ['Is there a target column?', 'No labels means unsupervised learning.', 'Group the points: clustering.'] },
    { label: 'Clean', type: 'widget', title: 'Remove GPS noise with DBSCAN', intro: 'DBSCAN marks a point as noise when fewer than 5 points lie within ε of it. Choose ε so the isolated glitches are flagged but the real hotspots are kept, then drop the noise.',
      hints: ['Too small an ε flags the edges of real clusters as noise.', 'Too large an ε swallows the glitches into clusters.', 'Look for an ε where only the scattered, isolated points turn grey.'],
      render(el, ctx) {
        const s = ctx.st; let eps = 0.03, lab = [];
        const plot = Plot(el, { height: 300, x: [0, 1], y: [0, 1], xlabel: 'West → East', ylabel: 'South → North', xfmt: () => '', yfmt: () => '', m: { l: 30, r: 10, t: 10, b: 30 } });
        const cnt = h('span', { class: 'val' }); const drop = h('button', { class: 'btn primary', type: 'button', id: 'dropNoise' }, 'Drop noise points'); const fb = h('div');
        const sl = slider('ε (neighbourhood radius)', { min: 0.015, max: 0.2, step: 0.005, value: eps, id: 'epsSlider', fmt: (v) => v.toFixed(3), oninput: (v) => { eps = v; draw(); } });
        el.append(h('div', { class: 'controls' }, sl, drop, cnt), fb);
        const pal = [COL.c1, COL.c2, COL.c3, COL.c5, COL.c6, COL.c4];
        const draw = () => { lab = DS.dbscan(s.pts, eps, 5); const noise = s.pts.filter((_, i) => lab[i] === -1); plot.draw((p) => { s.pts.forEach((q, i) => { if (lab[i] >= 0) p.dots([q], pal[lab[i] % pal.length], 3); }); p.cross(noise, COL.muted, 4); }); cnt.textContent = `${noise.length} noise · ${new Set(lab.filter((l) => l >= 0)).size} dense regions`; };
        drop.onclick = () => {
          drop.disabled = true; sl.input.disabled = true; let tp = 0, fp = 0, fn = 0; s.pts.forEach((_, i) => { const n = lab[i] === -1; if (n && s.glitch[i]) tp++; else if (n) fp++; else if (s.glitch[i]) fn++; });
          const f1 = tp ? 2 * tp / (2 * tp + fp + fn) : 0; s.clean = s.pts.filter((_, i) => lab[i] !== -1); s.mine.noise = { tp, fp, fn };
          ctx.outcome('noise', 'GPS glitches removed', f1, 0.8);
          fb.replaceChildren(note(f1 > 0.7 ? 'ok' : 'warn', `You dropped ${tp + fp} points: ${tp} of the 9 real glitches, plus ${fp} genuine trips. ${fn ? fn + ' glitches remain and will pull centres off-target.' : 'No glitches remain.'}`));
          ctx.done();
        };
        draw();
      } },
    { label: 'Elbow', type: 'widget', title: 'How many docks?', intro: 'K-means was run for K = 1 to 9 on the cleaned points. Click the K where adding another cluster stops paying off.',
      hints: ['Inertia always falls as K grows. Look for where the fall slows sharply.', 'The elbow is where the curve bends from steep to flat.', 'Pick the K at the bend, not after it.'],
      render(el, ctx) {
        const s = ctx.st, r = DS.rng(s.seed ^ 0xe1b0); const ks = [1, 2, 3, 4, 5, 6, 7, 8, 9]; const inert = ks.map((k) => DS.kmeansBest(s.clean, k, r, 6).inertia); let pick = null;
        const plot = Plot(el, { height: 220, x: [0.5, 9.5], y: [0, inert[0] * 1.05], xlabel: 'Number of clusters K', ylabel: 'Inertia', xfmt: (v) => (Number.isInteger(v) ? v : ''), yfmt: (v) => F.n(v, 1) });
        const fb = h('div'); el.append(h('p', { class: 'sub' }, 'Click a point on the chart to choose K.'), fb);
        const draw = () => plot.draw((p) => { p.line(ks, inert, COL.c1, 2.2); p.dots(ks.map((k, i) => [k, inert[i]]), COL.c1, 5); if (pick) { p.dots([[pick, inert[pick - 1]]], COL.signal, 8); p.vline(pick, COL.signal, 'K = ' + pick); } });
        plot.drag({ down: (x) => { const k = DS.clamp(Math.round(x), 1, 9); pick = k; s.Kp = k; draw(); const diff = Math.abs(k - s.K); s.mine.K = k; ctx.outcome('k', 'Number of docks (K)', diff === 0 ? 1 : diff === 1 ? 0.4 : 0, 1); fb.replaceChildren(note(diff === 0 ? 'ok' : 'warn', diff === 0 ? `K = ${k}: the curve flattens right after this point.` : `K = ${k}. Check the bend again: is the drop after ${k} still steep, or did it already flatten before ${k}?`)); ctx.done(); return false; } });
        draw();
      } },
    { label: 'K-means', type: 'widget', title: 'Run k-means yourself', intro: 'Click the map to place your starting centres, then step through assign and update until nothing moves.',
      hints: ['Spread the starting centres out: one per visible group.', 'Assign colours points by nearest centre; Update moves each centre to its points’ mean. Repeat.', 'If one centre ends up between two groups, restart with k-means++ starts.'],
      render(el, ctx) {
        const s = ctx.st, K = s.Kp, r = DS.rng(s.seed ^ 0x6b6d); let C = [], lab = null, phase = 'place', iters = 0, conv = false;
        const best = DS.kmeansBest(s.clean, K, r, 12);
        const plot = Plot(el, { height: 300, x: [0, 1], y: [0, 1], xlabel: 'West → East', ylabel: 'South → North', xfmt: () => '', yfmt: () => '', m: { l: 30, r: 10, t: 10, b: 30 } });
        const stepB = h('button', { class: 'btn', type: 'button', id: 'kmStep', disabled: true }, 'Assign + update'), runB = h('button', { class: 'btn', type: 'button', id: 'kmRun', disabled: true }, 'Run to convergence'), ppB = h('button', { class: 'btn', type: 'button', id: 'kmPP' }, 'Use k-means++ starts'), clr = h('button', { class: 'btn ghost', type: 'button', id: 'kmClear' }, 'Clear');
        const lock = h('button', { class: 'btn primary', type: 'button', id: 'kmLock', disabled: true }, 'Install docks here'); const read = h('div', { class: 'stats' }); const fb = h('div');
        el.append(h('div', { class: 'controls' }, stepB, runB, ppB, clr, lock), read, fb);
        const pal = [COL.c1, COL.c2, COL.c3, COL.c5, COL.c6, COL.c4, COL.info, COL.go, COL.stop];
        const draw = () => {
          plot.draw((p, g) => { s.clean.forEach((q, i) => p.dots([q], lab ? pal[lab[i] % pal.length] : COL.muted, 3)); C.forEach((c, k) => { const X = p.sx(c[0]), Y = p.sy(c[1]); g.fillStyle = COL.paper; g.strokeStyle = pal[k % pal.length]; g.lineWidth = 3; g.beginPath(); g.moveTo(X, Y - 9); g.lineTo(X + 9, Y); g.lineTo(X, Y + 9); g.lineTo(X - 9, Y); g.closePath(); g.fill(); g.stroke(); }); });
          read.replaceChildren(stat('Centres', `${C.length} / ${K}`), stat('Iterations', iters), stat('Inertia', lab ? F.n(DS.inertia(s.clean, lab, C), 3) : '–'), stat('Status', phase === 'place' ? 'placing' : conv ? 'converged' : 'running'));
        };
        const ready = () => { phase = 'run'; stepB.disabled = false; runB.disabled = false; lab = DS.assign(s.clean, C); iters = 0; conv = false; draw(); };
        const once = () => { const C2 = DS.update(s.clean, lab, C); const moved = C2.some((c, k) => DS.d2(c, C[k]) > 1e-10); C = C2; lab = DS.assign(s.clean, C); iters++; if (!moved) { conv = true; stepB.disabled = true; runB.disabled = true; lock.disabled = false; const mine = DS.inertia(s.clean, lab, C); fb.replaceChildren(note(mine < best.inertia * 1.05 ? 'ok' : 'warn', mine < best.inertia * 1.05 ? `Converged with inertia ${F.n(mine, 3)}, as good as the best of 12 random restarts (${F.n(best.inertia, 3)}).` : `Converged, but to a local minimum: inertia ${F.n(mine, 3)} versus ${F.n(best.inertia, 3)} from the best restart. Clear and try better-spread starts, or use k-means++.`)); } };
        plot.drag({ down: (x, y) => { if (phase !== 'place' || C.length >= K) return false; C.push([DS.clamp(x, 0, 1), DS.clamp(y, 0, 1)]); if (C.length === K) ready(); else draw(); return false; } });
        stepB.onclick = () => { once(); draw(); }; runB.onclick = () => { let n = 0; while (!conv && n++ < 100) once(); draw(); };
        ppB.onclick = () => { C = DS.kppInit(s.clean, K, r); ready(); fb.replaceChildren(); lock.disabled = true; };
        clr.onclick = () => { C = []; lab = null; phase = 'place'; iters = 0; conv = false; stepB.disabled = true; runB.disabled = true; lock.disabled = true; fb.replaceChildren(); draw(); };
        lock.onclick = () => { lock.disabled = true; [ppB, clr].forEach((b) => (b.disabled = true)); const mine = DS.inertia(s.clean, lab, C); s.centres = C; s.points = s.clean; s.mine.inertia = mine; s.bestInertia = best.inertia; ctx.outcome('km', 'K-means solution quality', DS.clamp(best.inertia / mine, 0, 1) ** 2, 1); ctx.done(); };
        draw();
      } },
    { label: 'Decide', type: 'decide', title: 'Brief Rafi', prompt: 'What should the cycle scheme do?',
      options: [
        { t: (s) => `Install a dock at each of the ${s.Kp || 'K'} cluster centres`, s: (s) => (s.Kp === s.K ? 1 : 0.7), fb: 'Each dock sits where a dense group of trips starts.' },
        { t: 'Build one large dock at the average of all trip starts', s: 0, fb: 'The overall mean can fall in empty space between hotspots.', trap: ['onemean', 'Put a single dock at the global mean.'] },
        { t: 'Put docks where the isolated GPS points are', s: 0, fb: 'Those were glitches, not demand.' }],
      keywords: ['cluster', 'centre', 'center', 'k-means', 'kmeans', 'elbow', 'noise', 'outlier', 'demand', 'dense', 'dbscan'],
      hints: ['Docks should sit where trips start in numbers.', 'Cluster centres are the mean location of each group.', 'One dock per cluster centre.'] },
  ],
  rows: (s) => [['Number of docks (K)', s.mine.K != null ? s.mine.K : '–', s.K + ' (hidden true hotspots)'], ['Glitches removed', s.mine.noise ? `${s.mine.noise.tp} of 9 (+${s.mine.noise.fp} real trips)` : '–', '9 of 9'], ['Inertia', s.mine.inertia != null ? F.n(s.mine.inertia, 3) : '–', s.bestInertia != null ? F.n(s.bestInertia, 3) + ' (best of 12)' : '']],
  stronger: ['Clean obvious noise before k-means, because every point pulls a centre.', 'Check the elbow against a second measure such as the silhouette score.', 'Run k-means from several starts and keep the lowest inertia.'],
});

/* ---------- Concept-card demos (60-second interactive) ---------- */
/* ---------- 7. The Lost Asteroid (Observatory Hill · least squares) ---------- */
/** Least squares for a polynomial in t (centred and scaled), with the standard error of the fitted curve at any t. */
function lsq(ts, ys, deg, c = 10.5, k = 10.5) {
  const p = deg + 1, X = ts.map((t) => Array.from({ length: p }, (_, j) => ((t - c) / k) ** j));
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((q, r) => q + r[i] * r[j], 0)));
  // invert XᵀX by Gauss–Jordan elimination
  const M = A.map((row, i) => row.concat(Array.from({ length: p }, (_, j) => (i === j ? 1 : 0))));
  for (let i = 0; i < p; i++) {
    let piv = i; for (let r = i + 1; r < p; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r; [M[i], M[piv]] = [M[piv], M[i]];
    const d = M[i][i] || 1e-12; for (let j = 0; j < 2 * p; j++) M[i][j] /= d;
    for (let r = 0; r < p; r++) if (r !== i) { const f = M[r][i]; for (let j = 0; j < 2 * p; j++) M[r][j] -= f * M[i][j]; }
  }
  const inv = M.map((row) => row.slice(p)), Xty = Array.from({ length: p }, (_, j) => X.reduce((q, r, n) => q + r[j] * ys[n], 0));
  const b = inv.map((row) => row.reduce((q, v, j) => q + v * Xty[j], 0));
  const f = (t) => { const tt = (t - c) / k; let v = 0; for (let j = 0; j < p; j++) v += b[j] * tt ** j; return v; };
  const res = ys.map((y, i) => y - f(ts[i])), s2 = res.reduce((a, r) => a + r * r, 0) / Math.max(1, ys.length - p);
  const se = (t) => { const tt = (t - c) / k, x = Array.from({ length: p }, (_, j) => tt ** j); let q = 0; for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) q += x[i] * inv[i][j] * x[j]; return Math.sqrt(s2 * Math.max(0, q)); };
  return { b, f, res, s: Math.sqrt(s2), se, sse: res.reduce((a, r) => a + r * r, 0) };
}
const deg = (v) => v.toFixed(2) + '°';
CASES.push({
  id: 'gauss', district: 'obs', no: 'DB-0204', title: 'The Lost Asteroid', citizen: 'Dr Leah Brandt', role: 'Director, Gauss Observatory', coat: 0x4a5a8a, skin: 0xd9b08c, difficulty: 2, minutes: 12, tier: 'free', topic: 'Least squares and extrapolation', spot: [5, 13],
  objectives: ['Record the asteroid on ten clear nights with the telescope', 'Fit its track by least squares and read the residuals', 'Choose a model by forecasting, then say where to point the telescope'],
  gen(r) {
    const l0 = r.uniform(38, 58), v = r.uniform(0.2, 0.3), a = -r.uniform(0.003, 0.006), j = r.uniform(0.00001, 0.00002) * (r.uniform() < 0.5 ? 1 : -1), sd = 0.015, b0 = r.uniform(2.2, 3.8), w = -r.uniform(0.01, 0.03), T = 50;
    const lam = (t) => l0 + v * t + 0.5 * a * t * t + (j * t ** 3) / 6, bet = (t) => b0 + w * t;
    const days = [0, 21], pool = Array.from({ length: 20 }, (_, i) => i + 1); while (days.length < 10) days.push(pool.splice(r.int(0, pool.length - 1), 1)[0]); days.sort((x, y) => x - y);
    const nights = days.map((t) => ({ t, lam: +(lam(t) + r.normal(0, sd)).toFixed(3), beta: +(bet(t) + r.normal(0, sd)).toFixed(3) }));
    return { nights, T, truthT: lam(T), betaT: bet(T), lamRef: nights[0].lam, fov: 0.75, sd, mine: {} };
  },
  story: () => 'Three weeks ago we found a new asteroid. We call it Datapolis-1. We caught it on ten clear nights, and now it is slipping into the Sun’s glare. On day 50 it comes out on the other side. Our telescope sees a patch of sky 1.5° across. Point it in the wrong place and we lose the asteroid for years, as astronomers lost Ceres in 1801, until Gauss worked out where to look.',
  stakes: 'Point the telescope right and Datapolis-1 is ours to name. Point it wrong and it disappears for years.',
  concept: {
    id: 'ls', title: 'Least squares',
    text: 'To fit a curve through noisy points, choose the parameters that make the sum of squared residuals as small as possible. A residual is the vertical gap between a point and the curve. If the model is linear in its parameters, as y = a + bt + ct² is, the best fit solves the normal equations XᵀX β = Xᵀy exactly, with no iteration. Gauss invented the method to find Ceres. The residuals tell you whether to trust the fit: if they curve or drift in a pattern, the model is missing something; if they look like random noise, it is not. Predicting far beyond your data magnifies every error, and flexible models magnify it most.',
    demo: 'ls',
    check: { q: 'You fit a straight line and the residuals form a smooth U shape. What does that tell you?', options: [{ t: 'The model is missing curvature', ok: true, fb: 'A pattern in the residuals is structure the model failed to capture.' }, { t: 'The measurements are too noisy', ok: false, fb: 'Noise scatters at random; it does not line up in a smooth U.' }, { t: 'You need more data points', ok: false, fb: 'More points would show the same U more clearly.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What is the job?', prompt: 'Dr Brandt needs one number: where Datapolis-1 will be on day 50. Which framing fits?', key: 'frame',
      options: [
        { t: 'Fit a trend to its positions over time, then extrapolate it to day 50', s: 1, fb: 'Regression on time, then a prediction outside the data. The hard part is the extrapolation.' },
        { t: 'Average the ten positions and point there', s: 0, fb: 'The asteroid is moving; the average is where it was in the middle of the three weeks.' },
        { t: 'Use the last position: it is the most recent', s: 0.1, fb: 'It has moved on for 29 days since then.' }],
      hints: ['The asteroid moves steadily across the sky.', 'You need a model of position against time.', 'Fit, then extrapolate.'] },
    { label: 'Record', type: 'field', task: 'sky', title: 'Record ten nights', intro: 'Go to the Gauss Observatory and use the telescope. Each go replays one of the ten clear nights: the dome swings round, and the asteroid’s position goes into the log. Watch its track draw itself across the sky.',
      where: 'The telescope at the door of the Gauss Observatory, Observatory Hill (far west). Dr Brandt is on the lawn.', go: 'Go to the telescope', objective: 'Use the telescope at the observatory door.', doneTitle: 'Ten nights recorded. Back to the case file', doneText: 'All ten sightings are in the log. Next, fit a line to them.' },
    { label: 'Line', type: 'widget', title: 'Fit a straight line', intro: 'Each dot is a night’s position (ecliptic longitude, in degrees). Fit a straight line by least squares, then read its residuals underneath.',
      hints: ['Press the button to fit the line.', 'Look at the lower chart: are the residuals scattered at random, or do they follow a shape?', 'A smooth arch means the line misses curvature.'],
      render(el, ctx) {
        const s = ctx.st, ts = s.nights.map((n) => n.t), ys = s.nights.map((n) => n.lam), L = lsq(ts, ys, 1);
        const lo = Math.min(...ys) - 0.4, hi = Math.max(...ys) + 0.4;
        const top = Plot(el, { height: 210, x: [-1, 22], y: [lo, hi], xlabel: 'Day', ylabel: 'Longitude (°)', yfmt: (v) => v.toFixed(1) });
        const rb = h('div', {}); el.append(rb); const rmax = Math.max(0.06, ...L.res.map(Math.abs)) * 1.35; const res = Plot(rb, { height: 140, x: [-1, 22], y: [-rmax, rmax], xlabel: 'Day', ylabel: 'Residual (°)', yfmt: (v) => v.toFixed(2) });
        let shown = false; const btn = h('button', { class: 'btn primary', type: 'button', id: 'fitLine' }, 'Fit a straight line'), read = h('div', { class: 'stats' });
        const draw = () => {
          top.draw((p) => { p.dots(ts.map((t, i) => [t, ys[i]]), COL.c1, 4); if (shown) p.line([-1, 22], [L.f(-1), L.f(22)], COL.signal, 2); });
          res.draw((p, g) => { p.line([-1, 22], [0, 0], COL.muted, 1); if (!shown) return; ts.forEach((t, i) => { g.strokeStyle = COL.c2; g.lineWidth = 2; g.beginPath(); g.moveTo(p.sx(t), p.sy(0)); g.lineTo(p.sx(t), p.sy(L.res[i])); g.stroke(); }); p.dots(ts.map((t, i) => [t, L.res[i]]), COL.c2, 4); });
        };
        btn.onclick = () => { shown = true; btn.disabled = true; s.lin = { b: L.b, s: L.s }; draw(); read.replaceChildren(stat('Speed', (L.b[1] / 10.5).toFixed(3) + '°/day'), stat('Typical residual', deg(L.s)), stat('Sum of squares', L.sse.toFixed(3))); ctx.done(); };
        el.prepend(h('div', { class: 'controls' }, btn), read); draw();
      } },
    { label: 'Residuals', type: 'choice', title: 'Read the residuals', prompt: 'The straight line’s residuals rise and fall in a smooth arch. What does that mean?', key: 'pattern',
      options: [
        { t: 'The asteroid is slowing down: a straight line misses the curvature', s: 1, fb: 'Right. The track curves, and a quadratic term can capture it.' },
        { t: 'The telescope is noisy on some nights', s: 0, fb: 'Noise would scatter at random, not form a smooth arch.' },
        { t: 'One bad night is pulling the line', s: 0.2, fb: 'All the residuals follow the same shape, not just one.' }],
      hints: ['Random noise has no shape.', 'An arch is structure.', 'The model needs a curve.'] },
    { label: 'Validate', type: 'widget', title: 'Choose a model by forecasting', intro: 'Fit each model to the first seven nights only, then see how well it forecasts the last three. That is the job it has to do on day 50, only much further out.',
      hints: ['In-sample error always falls as the degree rises.', 'Forecast error is what matters for extrapolation.', 'The simplest model with a small forecast error wins.'],
      render(el, ctx) {
        const s = ctx.st, ts = s.nights.map((n) => n.t), ys = s.nights.map((n) => n.lam), tr = 7, degs = [1, 2, 3, 5];
        const fits = degs.map((d) => { const m = lsq(ts.slice(0, tr), ys.slice(0, tr), d), all = lsq(ts, ys, d); return { d, m, inS: all.s, fc: Math.sqrt(ts.slice(tr).reduce((a, t, i) => a + (ys[tr + i] - m.f(t)) ** 2, 0) / (ts.length - tr)) }; });
        let pick = 2; const lo = Math.min(...ys) - 0.6, hi = Math.max(...ys) + 0.6;
        const sp = h('div', { class: 'split' }), A = h('div', { class: 'card' }), B = h('div', { class: 'card' }); sp.append(A, B);
        const pl = Plot(A, { height: 220, x: [-1, 22], y: [lo, hi], xlabel: 'Day', ylabel: 'Longitude (°)', yfmt: (v) => v.toFixed(1) });
        const er = Plot(B, { height: 220, x: [0.5, 5.5], y: [0, 0.4], xlabel: 'Polynomial degree', ylabel: 'Error (°)', xfmt: (v) => (degs.includes(v) ? v : ''), yfmt: (v) => v.toFixed(2) });
        const read = h('div', { class: 'stats' }), fb = h('div'), lock = h('button', { class: 'btn primary', type: 'button', id: 'lockDeg' }, 'Use this model');
        const btns = degs.map((d) => { const b = h('button', { class: 'btn', type: 'button', id: 'deg-' + d }, 'Degree ' + d); b.onclick = () => { pick = d; draw(); }; return b; });
        el.append(h('div', { class: 'controls' }, ...btns, lock), sp, read, h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c1}` }), 'error on all ten nights (in sample)'), h('span', {}, h('i', { style: `background:${COL.c2}` }), 'forecast error on the last three')), fb);
        const draw = () => {
          const f = fits.find((x) => x.d === pick), gx = []; for (let t = -1; t <= 22; t += 0.25) gx.push(t);
          btns.forEach((b, i) => b.classList.toggle('primary', degs[i] === pick));
          pl.draw((p) => { p.band((ts[tr - 1] + ts[tr]) / 2, 22, COL.c2, 0.08); p.dots(ts.slice(0, tr).map((t, i) => [t, ys[i]]), COL.c1, 4); p.dots(ts.slice(tr).map((t, i) => [t, ys[tr + i]]), COL.c2, 4.5, true); p.line(gx, gx.map((t) => DS.clamp(f.m.f(t), lo - 5, hi + 5)), COL.signal, 2); });
          er.y = [0, Math.max(0.1, Math.min(1.5, Math.max(...fits.map((x) => x.fc)) * 1.15))];
          er.draw((p) => { p.line(degs, fits.map((x) => x.inS), COL.c1, 2); p.dots(degs.map((d, i) => [d, fits[i].inS]), COL.c1, 3.5); p.line(degs, fits.map((x) => Math.min(x.fc, er.y[1])), COL.c2, 2); p.dots(degs.map((d, i) => [d, Math.min(fits[i].fc, er.y[1])]), COL.c2, 3.5); p.vline(pick, COL.signal, ''); });
          read.replaceChildren(stat('In-sample error', deg(f.inS)), stat('Forecast error', deg(f.fc)));
        };
        lock.onclick = () => {
          lock.disabled = true; btns.forEach((b) => (b.disabled = true)); s.mine.deg = pick;
          const best = fits.reduce((a, b) => (b.fc < a.fc ? b : a));
          ctx.outcome('deg', 'Model choice', pick === 2 ? 1 : pick === 3 ? 0.5 : pick === best.d ? 0.6 : 0.1, 1);
          if (pick === 5) ctx.trap('wiggle', 'Chose the most flexible model to extrapolate.');
          fb.replaceChildren(note(pick === 2 ? 'ok' : 'warn', pick === 2 ? 'Degree 2: a quadratic. Its forecast error is small and it has no wiggles to amplify. Gauss would approve.' : pick === 1 ? 'A straight line cannot bend, and the asteroid is slowing. Its error will grow the further out you predict.' : 'Extra terms fit the first nights a little better, but they swing wildly once you leave the data. Over 29 days that swing becomes degrees.'));
          ctx.done();
        };
        draw();
      } },
    { label: 'Predict', type: 'widget', title: 'Extrapolate to day 50', intro: 'Fit your model to all ten nights, then follow it through the Sun’s glare to day 50. The shaded band is ±2 standard errors of the fitted curve: it widens the further you go.',
      hints: ['Read the predicted longitude off the curve at day 50.', 'The yellow bar is the telescope’s field of view (±0.75°).', 'If the band is wider than the field of view, plan to sweep.'],
      render(el, ctx) {
        const s = ctx.st, ts = s.nights.map((n) => n.t), ys = s.nights.map((n) => n.lam), d = s.mine.deg || 2, M = lsq(ts, ys, d), Lin = lsq(ts, ys, 1);
        const pred = M.f(s.T), se = M.se(s.T); s.pred = pred; s.predSe = se;
        const gx = []; for (let t = 0; t <= 55; t += 0.5) gx.push(t);
        const lo = Math.min(...ys, pred - 2) - 0.5, hi = Math.max(...ys, pred + 2, Lin.f(s.T)) + 0.5;
        const pl = Plot(el, { height: 260, x: [-1, 55], y: [lo, hi], xlabel: 'Day', ylabel: 'Longitude (°)', yfmt: (v) => v.toFixed(0) });
        pl.draw((p, g) => {
          p.band(22.5, 48, '#ffc531', 0.08); p.text('Sun’s glare: no sightings', p.sx(35), p.sy(hi) + 12, COL.muted, 'center');
          p.clip(() => { g.fillStyle = 'rgba(86,180,233,.18)'; g.beginPath(); gx.forEach((t, i) => { const X = p.sx(t), Y = p.sy(DS.clamp(M.f(t) + 2 * M.se(t), lo, hi)); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); [...gx].reverse().forEach((t) => g.lineTo(p.sx(t), p.sy(DS.clamp(M.f(t) - 2 * M.se(t), lo, hi)))); g.closePath(); g.fill(); });
          p.line(gx, gx.map(Lin.f), COL.muted, 1.4, [5, 4]); p.line(gx, gx.map((t) => DS.clamp(M.f(t), lo - 9, hi + 9)), COL.c1, 2.4);
          p.dots(ts.map((t, i) => [t, ys[i]]), COL.c1, 4);
          g.fillStyle = 'rgba(255,197,49,.85)'; g.fillRect(p.sx(s.T) - 4, p.sy(pred + s.fov), 8, p.sy(pred - s.fov) - p.sy(pred + s.fov)); p.vline(s.T, COL.signal, '');
        });
        el.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.c1}` }), `degree ${d} fit`), h('span', {}, h('i', { style: 'background:rgba(86,180,233,.5)' }), '±2 standard errors'), h('span', {}, h('i', { style: `background:${COL.muted}` }), 'straight line, for comparison'), h('span', {}, h('i', { style: 'background:#ffc531' }), 'telescope field of view')),
          h('div', { class: 'stats' }, stat('Prediction for day 50', deg(pred)), stat('± 2 standard errors', '± ' + (2 * se).toFixed(2) + '°'), stat('Straight line says', deg(Lin.f(s.T)))),
          note(2 * se <= s.fov ? 'ok' : 'warn', 2 * se <= s.fov ? 'The ±2 SE band fits inside the telescope’s field of view: one pointing should catch it.' : 'The band is wider than the field of view: point at the prediction first, then sweep outwards.'));
        ctx.done();
      } },
    { label: 'Decide', type: 'decide', title: 'Point the telescope', prompt: 'What do you tell Dr Brandt for the night of day 50?',
      numeric: { label: 'Where to point on day 50 (ecliptic longitude, °)', truth: (s) => s.truthT, tol: 1.5, fmt: (v) => deg(v) },
      options: [
        { t: 'Point at the quadratic prediction; if it is not there, sweep outwards within the ±2 SE band', s: 1, fb: 'A point prediction with an honest search plan.' },
        { t: 'Point where the straight line says: the simplest model is safest', s: 0, fb: 'Simple is good, but this one misses the curvature, and the miss grows every day.' },
        { t: 'Use the most flexible curve: it fits the ten nights best', s: 0, fb: 'Best in sample, worst out of sample. Over 29 days its wiggles become degrees.' }],
      keywords: ['residual', 'quadratic', 'curv', 'extrapolat', 'least squares', 'square', 'forecast', 'error', 'field', 'band', 'uncertain'],
      hints: ['Use the prediction from the Predict step.', 'Round to two decimals.', 'Mention the uncertainty band.'] },
  ],
  rows: (s) => [['Where you pointed (day 50)', s.mine.numeric != null ? deg(s.mine.numeric) : '–', deg(s.truthT) + ' (where it really was)'], ['Miss', s.mine.numeric != null ? deg(Math.abs(s.mine.numeric - s.truthT)) : '–', 'the telescope sees ±0.75°'], ['Your model', s.mine.deg ? 'degree ' + s.mine.deg : '–', 'degree 2 (the track is close to a parabola)']],
  stronger: ['Plot the residuals after every fit: a pattern means the model is missing something.', 'Choose a model by how well it forecasts, not how well it fits: extrapolation is a forecast.', 'Report the uncertainty with the prediction, and plan the search to cover it.'],
});

/* ---------- 8. Is It a Random Walk? (Stock Exchange · time series) ---------- */
const acf = (x, k) => { const n = x.length, m = x.reduce((a, b) => a + b, 0) / n; let num = 0, den = 0; for (let i = 0; i < n; i++) den += (x[i] - m) ** 2; for (let i = k; i < n; i++) num += (x[i] - m) * (x[i - k] - m); return num / den; };
/** Variance ratio: the variance of q-day returns over q times the variance of 1-day returns (1 for a random walk). */
const vratio = (x, q) => { const n = x.length, m = x.reduce((a, b) => a + b, 0) / n, v1 = x.reduce((a, r) => a + (r - m) ** 2, 0) / n; let vq = 0, c = 0; for (let i = 0; i + q <= n; i++) { let s = 0; for (let j = 0; j < q; j++) s += x[i + j]; vq += (s - q * m) ** 2; c++; } return vq / c / (q * v1); };
const vrBand = (q, n) => 2 * Math.sqrt((2 * (2 * q - 1) * (q - 1)) / (3 * q * n));
const MKT_LAGS = 10, BONF = 3.02; // |z| beyond 3.02 is 5% overall across 8 stocks × 10 lags
CASES.push({
  id: 'market', district: 'exchange', no: 'DB-0205', title: 'Is It a Random Walk?', citizen: 'Hana Sato', role: 'Head of Market Surveillance, Datapolis Stock Exchange', coat: 0x2a3a5a, skin: 0xe8c7a8, difficulty: 3, minutes: 12, tier: 'free', topic: 'Time series: autocorrelation and multiple testing', spot: [6, 3],
  objectives: ['Test returns, not prices, for predictability', 'Read autocorrelation and lag plots', 'Correct for multiple testing before you accuse anyone'],
  gen(r) {
    const names = ['BAYES', 'CLAW', 'BAZR', 'LANE', 'COVE', 'HRBR', 'WHEEL', 'NGATE'], n = 250, m = r.int(0, 7), phi = -r.uniform(0.28, 0.36);
    const stocks = names.map((name, i) => {
      const sd = r.uniform(0.011, 0.022), mu = r.uniform(-0.0003, 0.0008); let prev = mu; const ret = [];
      for (let t = 0; t < n; t++) { const x = i === m ? mu + phi * (prev - mu) + r.normal(0, sd) : mu + r.normal(0, sd); ret.push(+x.toFixed(5)); prev = x; }
      let p = r.uniform(20, 400); const px = [+p.toFixed(2)]; for (const x of ret) { p *= Math.exp(x); px.push(+p.toFixed(2)); }
      return { name, ret, px, rho: Array.from({ length: MKT_LAGS }, (_, k) => acf(ret, k + 1)) };
    });
    return { stocks, m, phi, n, rhoM: stocks[m].rho[0], mine: {} };
  },
  story: () => 'A trader came to us saying she can tell from yesterday’s move what one of our stocks will do today. If prices follow a random walk, that should be impossible, and she would just be lucky. But if one stock really is predictable, someone may be pushing its price around. Here is a year of daily data for eight stocks. Find out whether any of them is not a random walk, and be sure before we accuse anyone.',
  stakes: 'Suspend the right stock and a manipulation scheme stops. Suspend the wrong one and an innocent company is punished in public.',
  concept: {
    id: 'rw', title: 'Random walks and autocorrelation',
    text: 'In a random walk, each day’s price is yesterday’s plus an unpredictable step. Prices drift and seem to trend, but the returns (the daily changes) are independent of one another. The test, then, is on returns: autocorrelation at lag k is the correlation between today’s return and the return k days earlier. For pure noise, each one lands within ±1.96/√n about 95% of the time. Test 80 of them and about 4 will cross that line by chance; that is the multiple-testing trap. Bonferroni’s fix is to demand 5% across all the tests together (here |z| > 3.02). A variance ratio below 1 means moves tend to reverse; above 1, they tend to continue.',
    demo: 'walk',
    check: { q: 'You test 8 stocks at 10 lags each, at the 5% level per test. About how many false alarms should you expect if every stock is a random walk?', options: [{ t: 'About 4', ok: true, fb: '80 tests × 5% = 4 false alarms on average.' }, { t: 'None: 5% is strict', ok: false, fb: '5% per test adds up across 80 tests.' }, { t: 'About 40', ok: false, fb: 'That would be a 50% error rate per test.' }] },
  },
  steps: [
    { label: 'Frame', type: 'choice', title: 'What should we test?', prompt: 'Hana needs to know if any stock is predictable. What do you test?', key: 'frame',
      options: [
        { t: 'Whether each stock’s daily returns are correlated with its past returns', s: 1, fb: 'Right. Predictability lives in the returns, so that is where to test.' },
        { t: 'Whether the price chart shows a trend', s: 0.1, fb: 'Random walks trend all the time by chance. Price charts fool the eye.' },
        { t: 'Whether the price ended the year higher than it started', s: 0, fb: 'That says nothing about whether tomorrow can be predicted.' }],
      hints: ['A random walk’s prices wander, so that is not the evidence.', 'Look at the changes, not the levels.', 'Correlation of returns with past returns.'] },
    { label: 'Explore', type: 'widget', title: 'Look at the stocks', intro: 'Pick a stock. Top: its price over the year. Left: a lag plot of each day’s return against the previous day’s. Right: its autocorrelation at lags 1 to 10, with the ±1.96/√n band for pure noise. Look at at least three stocks.',
      hints: ['A random walk’s lag plot is a round cloud with no tilt.', 'A tilted cloud means today’s move depends on yesterday’s.', 'Bars that only just poke outside the band can happen by chance.'],
      render(el, ctx) {
        const s = ctx.st, seen = new Set(); let cur = 0;
        const btns = s.stocks.map((q, i) => { const b = h('button', { class: 'btn', type: 'button', id: 'tk-' + i }, q.name); b.onclick = () => { cur = i; draw(); }; return b; });
        const top = h('div', { class: 'card' }), sp = h('div', { class: 'split' }), L = h('div', { class: 'card' }), R = h('div', { class: 'card' }); sp.append(L, R);
        const fb = h('div'); el.append(h('div', { class: 'controls' }, ...btns), top, sp, fb);
        const pp = Plot(top, { height: 150, x: [0, s.n], y: [0, 1], xlabel: 'Trading day', ylabel: 'Price', yfmt: (v) => v.toFixed(0) });
        const lp = Plot(L, { height: 220, x: [-0.07, 0.07], y: [-0.07, 0.07], xlabel: 'Yesterday’s return', ylabel: 'Today’s return', xfmt: (v) => F.pct(v, 0), yfmt: (v) => F.pct(v, 0) });
        const ap = Plot(R, { height: 220, x: [0.4, MKT_LAGS + 0.6], y: [-0.4, 0.4], xlabel: 'Lag (days)', ylabel: 'Autocorrelation', xfmt: (v) => (Number.isInteger(v) ? v : ''), yfmt: (v) => v.toFixed(1) });
        const draw = () => {
          const q = s.stocks[cur], band = 1.96 / Math.sqrt(s.n); seen.add(cur); btns.forEach((b, i) => b.classList.toggle('primary', i === cur));
          pp.y = [Math.min(...q.px) * 0.95, Math.max(...q.px) * 1.05]; pp.draw((p) => p.line(q.px.map((_, i) => i), q.px, COL.c1, 1.8));
          const pts = q.ret.slice(1).map((x, i) => [q.ret[i], x]), sl = q.rho[0];
          lp.draw((p) => { p.dots(pts, COL.c1, 2.2); p.line([-0.07, 0.07], [-0.07 * sl, 0.07 * sl], COL.signal, 2); });
          ap.draw((p, g) => { p.line([0.4, MKT_LAGS + 0.6], [0, 0], COL.muted, 1); p.line([0.4, MKT_LAGS + 0.6], [band, band], COL.c2, 1.2, [5, 4]); p.line([0.4, MKT_LAGS + 0.6], [-band, -band], COL.c2, 1.2, [5, 4]); q.rho.forEach((v, k) => { const X = p.sx(k + 1), Y0 = p.sy(0), Y = p.sy(DS.clamp(v, -0.4, 0.4)); g.fillStyle = Math.abs(v) > band ? COL.signal : COL.c1; g.fillRect(X - 7, Math.min(Y, Y0), 14, Math.abs(Y - Y0)); }); });
          if (seen.size >= 3) { fb.replaceChildren(note('', `${seen.size} of 8 stocks looked at. Lag-1 autocorrelation of ${q.name}: ${q.rho[0].toFixed(3)}.`)); ctx.done(); }
        };
        draw();
      } },
    { label: 'Many tests', type: 'choice', title: 'So many bars', prompt: 'Across the eight stocks, a few bars poke just outside the dashed band, at random lags. What do you make of them?', key: 'mult',
      options: [
        { t: 'Mostly chance: 80 tests at 5% gives about 4 false alarms, so use a stricter threshold', s: 1, fb: 'Right. With many tests, some crossings are guaranteed. Bonferroni sets the bar at |z| > 3.02 for 5% across all 80.' },
        { t: 'Each one is evidence of manipulation', s: 0, fb: 'That would accuse several innocent stocks: the multiple-testing trap.' },
        { t: 'Ignore autocorrelation entirely: it is too noisy to use', s: 0.2, fb: 'One correction is better than throwing the tool away.' }],
      hints: ['How many tests did we run?', '8 stocks × 10 lags = 80 tests.', 'Expect about 4 crossings by chance.'] },
    { label: 'Test', type: 'widget', title: 'Flag what survives', intro: 'Every dot is one stock at one lag, plotted as z = ρ√n. The dashed lines mark 5% per test; the solid lines mark 5% across all 80 tests (Bonferroni). Tick the stocks you would refer to surveillance, then lock your flags.',
      hints: ['Only trust dots beyond the solid lines.', 'A real effect should be large, and at lag 1 for day-to-day manipulation.', 'Usually one stock stands far out; the rest are noise.'],
      render(el, ctx) {
        const s = ctx.st, n = s.n, z = s.stocks.map((q) => q.rho.map((v) => v * Math.sqrt(n))), pal = [COL.c1, COL.c2, COL.c3, COL.signal, '#b48cff', '#7fe3d8', '#ff9fc0', '#c9d3e0'];
        const box = h('div', { class: 'card' }); el.append(box);
        const zp = Plot(box, { height: 240, x: [0.4, MKT_LAGS + 0.6], y: [-7, 7], xlabel: 'Lag (days)', ylabel: 'z = ρ√n', xfmt: (v) => (Number.isInteger(v) ? v : ''), yfmt: (v) => v.toFixed(0) });
        zp.draw((p) => { for (const v of [1.96, -1.96]) p.line([0.4, MKT_LAGS + 0.6], [v, v], COL.muted, 1.2, [5, 4]); for (const v of [BONF, -BONF]) p.line([0.4, MKT_LAGS + 0.6], [v, v], COL.signal, 1.6); z.forEach((row, i) => p.dots(row.map((v, k) => [k + 1 + (i - 3.5) * 0.06, DS.clamp(v, -6.8, 6.8)]), pal[i], 3.6)); });
        const flags = new Set(), lock = h('button', { class: 'btn primary', type: 'button', id: 'lockFlags' }, 'Lock my flags'), fb = h('div');
        const rows = s.stocks.map((q, i) => { const cb = h('input', { type: 'checkbox', id: 'flag-' + i }); cb.onchange = () => (cb.checked ? flags.add(i) : flags.delete(i)); const worst = z[i].reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a), 0); return h('tr', {}, h('td', {}, h('span', { style: `color:${pal[i]}` }, '● '), q.name), h('td', {}, q.rho[0].toFixed(3)), h('td', {}, (q.rho[0] * Math.sqrt(n)).toFixed(2)), h('td', {}, worst.toFixed(2)), h('td', {}, h('label', {}, cb, ' refer'))); });
        el.append(h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Stock'), h('th', {}, 'Lag-1 ρ'), h('th', {}, 'Lag-1 z'), h('th', {}, 'Largest |z|, any lag'), h('th', {}, ''))), h('tbody', {}, rows)), h('div', { class: 'controls' }, lock), fb);
        lock.onclick = () => {
          lock.disabled = true; el.querySelectorAll('input[type=checkbox]').forEach((c) => (c.disabled = true));
          const tp = flags.has(s.m), fp = [...flags].filter((i) => i !== s.m).length; s.mine.flags = [...flags];
          // the stock to suspend: the flagged one with the largest lag-1 |z|
          const pick = [...flags].sort((a, b) => Math.abs(z[b][0]) - Math.abs(z[a][0]))[0]; s.mine.suspend = pick != null ? s.stocks[pick].name : null;
          ctx.outcome('flags', 'Stocks referred', tp ? Math.max(0, 1 - 0.35 * fp) : 0, 1.5);
          if (fp >= 2) ctx.trap('multiple', 'Referred several stocks on crossings that multiple testing explains.');
          fb.replaceChildren(note(tp && !fp ? 'ok' : 'warn', tp && !fp ? 'Clean: one stock referred, the one that clears the Bonferroni line.' : !tp ? 'The stock that clears the Bonferroni line by a long way is not on your list.' : `You referred ${fp} stock${fp > 1 ? 's' : ''} whose crossings are what chance produces across 80 tests.`));
          ctx.done();
        };
      } },
    { label: 'Confirm', type: 'widget', title: 'Confirm with variance ratios', intro: 'A second test on the same idea. If moves reverse, a 10-day move is smaller than ten 1-day moves would suggest, so the variance ratio falls below 1. The shaded band is where a random walk lands 95% of the time.',
      hints: ['Below the band: moves reverse (mean reversion).', 'Above the band: moves continue (momentum).', 'Inside the band: consistent with a random walk.'],
      render(el, ctx) {
        const s = ctx.st, qs = Array.from({ length: 19 }, (_, i) => i + 2), sel = (s.mine.flags && s.mine.flags.length ? s.mine.flags[0] : 0); let cur = sel;
        const vrs = s.stocks.map((q) => qs.map((k) => vratio(q.ret, k)));
        const btns = s.stocks.map((q, i) => { const b = h('button', { class: 'btn', type: 'button', id: 'vr-' + i }, q.name); b.onclick = () => { cur = i; draw(); }; return b; });
        const box = h('div', { class: 'card' }), read = h('div', { class: 'stats' }); el.append(h('div', { class: 'controls' }, ...btns), box, read);
        const vp = Plot(box, { height: 230, x: [1.5, 20.5], y: [0.2, 1.8], xlabel: 'Horizon q (days)', ylabel: 'Variance ratio', xfmt: (v) => (Number.isInteger(v) ? v : ''), yfmt: (v) => v.toFixed(1) });
        const draw = () => {
          btns.forEach((b, i) => b.classList.toggle('primary', i === cur));
          vp.draw((p, g) => { p.clip(() => { g.fillStyle = 'rgba(86,180,233,.14)'; g.beginPath(); qs.forEach((q, i) => { const X = p.sx(q), Y = p.sy(1 + vrBand(q, s.n)); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); [...qs].reverse().forEach((q) => g.lineTo(p.sx(q), p.sy(1 - vrBand(q, s.n)))); g.closePath(); g.fill(); }); p.line([1.5, 20.5], [1, 1], COL.muted, 1); vrs.forEach((v, i) => { if (i !== cur) p.line(qs, v, 'rgba(160,170,190,.35)', 1.2); }); p.line(qs, vrs[cur], COL.signal, 2.6); });
          read.replaceChildren(stat(s.stocks[cur].name + ' · VR(10)', vrs[cur][8].toFixed(2)), stat('Random-walk band at 10 days', `${(1 - vrBand(10, s.n)).toFixed(2)} – ${(1 + vrBand(10, s.n)).toFixed(2)}`));
        };
        s.vr10 = vrs.map((v) => v[8]); draw(); ctx.done();
      } },
    { label: 'Decide', type: 'decide', title: 'Report to Hana', prompt: 'What does market surveillance do?',
      numeric: { label: 'Lag-1 autocorrelation of the stock you refer (for example −0.25)', truth: (s) => s.rhoM, tol: 0.12, fmt: (v) => v.toFixed(2) },
      options: [
        { t: 'Refer the one stock that clears the Bonferroni line, citing its lag-1 autocorrelation and variance ratio; the rest look like random walks', s: (s) => (s.mine.flags && s.mine.flags.length === 1 && s.mine.flags[0] === s.m ? 1 : s.mine.flags && s.mine.flags.includes(s.m) ? 0.6 : 0.2), fb: 'One strong, confirmed finding, with the multiple testing accounted for.' },
        { t: 'Refer every stock with a bar outside the 95% band', s: 0, fb: 'Across 80 tests, a few crossings are guaranteed by chance. This accuses innocent companies.' },
        { t: 'Close the inquiry: markets are efficient, so nothing is predictable', s: 0, fb: 'Theory is not evidence. One stock clearly reverses day to day.' }],
      keywords: ['autocorrel', 'return', 'lag', 'bonferroni', 'multiple', 'variance ratio', 'revers', 'random walk', 'chance', 'z'],
      hints: ['Use the lag-1 ρ from the Test table for the stock you flagged.', 'It is negative: moves reverse.', 'Round to two decimals.'] },
  ],
  rows: (s) => [['Stocks you referred', s.mine.flags ? (s.mine.flags.map((i) => s.stocks[i].name).join(', ') || 'none') : '–', s.stocks[s.m].name + ' (the manipulated one)'], ['Its lag-1 autocorrelation', s.mine.numeric != null ? s.mine.numeric.toFixed(2) : '–', s.rhoM.toFixed(3) + ' (true φ ' + s.phi.toFixed(2) + ')'], ['Its variance ratio at 10 days', '', s.vr10 ? s.vr10[s.m].toFixed(2) : '']],
  stronger: ['Test returns, not prices: a random walk’s prices trend by chance.', 'Count your tests, and correct for them before you call anything significant.', 'Confirm a finding with a second, different test (here the variance ratio) before acting on it.'],
});

const DEMOS = {
  walk(el) {
    let seed = 7; const plot = Plot(el, { height: 190, x: [0, 250], y: [60, 140], xlabel: 'Day', ylabel: 'Price', yfmt: (v) => v.toFixed(0) });
    const draw = () => { const r = DS.rng(seed), pal = [COL.c1, COL.c2, COL.c3, COL.signal, '#b48cff']; const paths = pal.map(() => { let p = 100; return Array.from({ length: 251 }, (_, i) => (i ? (p *= Math.exp(r.normal(0, 0.012))) : p)); }); plot.y = [Math.min(...paths.flat()) - 2, Math.max(...paths.flat()) + 2]; plot.draw((p) => paths.forEach((ys, i) => p.line(ys.map((_, j) => j), ys, pal[i], 1.8))); };
    const again = h('button', { class: 'btn', type: 'button', id: 'demoWalk' }, 'Five new random walks'); again.onclick = () => { seed++; draw(); };
    el.append(h('p', { class: 'sub' }, 'Every line here is pure coin flips: independent daily returns. See how many look like trends.'), h('div', { class: 'controls' }, again)); draw();
  },
  ls(el) {
    const pts = [[1, 2.1], [2, 2.9], [3, 3.2], [4, 4.6], [5, 4.9], [6, 6.1]]; let a = 1, b = 0.6;
    const plot = Plot(el, { height: 190, x: [0, 7], y: [0, 8], xlabel: 'x', ylabel: 'y' }), read = h('div', { class: 'stats' });
    const draw = () => { const sse = pts.reduce((q, [x, y]) => q + (y - a - b * x) ** 2, 0); plot.draw((p, g) => { pts.forEach(([x, y]) => { const f = a + b * x, X = p.sx(x), Y0 = p.sy(f), Y1 = p.sy(y), side = Math.abs(Y1 - Y0); g.fillStyle = 'rgba(255,111,97,.18)'; g.strokeStyle = 'rgba(255,111,97,.7)'; g.lineWidth = 1; g.fillRect(X, Math.min(Y0, Y1), side, side); g.strokeRect(X, Math.min(Y0, Y1), side, side); }); p.line([0, 7], [a, a + 7 * b], COL.signal, 2); p.dots(pts, COL.c1, 4); }); read.replaceChildren(stat('Sum of squared residuals', sse.toFixed(2))); };
    const sa = slider('Intercept', { min: -1, max: 3, step: 0.05, value: a, id: 'demoA', fmt: (v) => v.toFixed(2), oninput: (v) => { a = v; draw(); } }), sb = slider('Slope', { min: 0, max: 1.6, step: 0.02, value: b, id: 'demoB', fmt: (v) => v.toFixed(2), oninput: (v) => { b = v; draw(); } });
    const best = h('button', { class: 'btn', type: 'button', id: 'demoLs' }, 'Solve the normal equations');
    best.onclick = () => { const n = pts.length, mx = pts.reduce((q, p) => q + p[0], 0) / n, my = pts.reduce((q, p) => q + p[1], 0) / n; b = pts.reduce((q, [x, y]) => q + (x - mx) * (y - my), 0) / pts.reduce((q, [x]) => q + (x - mx) ** 2, 0); a = my - b * mx; sa.input.value = a; sb.input.value = b; sa.input.dispatchEvent(new Event('input')); sb.input.dispatchEvent(new Event('input')); };
    el.append(h('p', { class: 'sub' }, 'Each red square is a residual squared. Move the line to make their total area as small as you can.'), h('div', { class: 'controls' }, sa, sb, best), read); draw();
  },
  baseRate(el) {
    const read = h('div', { class: 'stats' }); const plot = Plot(el, { height: 150, x: [0, 2], y: [0, 600], xfmt: () => '', xlabel: 'Per 10,000 cases (hit rate 95%, false alarms 5%)', ylabel: 'Alarms', m: { l: 54, r: 14, t: 12, b: 30 } });
    let b = 0.01; const draw = () => { const tp = 10000 * b * 0.95, fp = 10000 * (1 - b) * 0.05; plot.y = [0, Math.max(600, tp, fp) * 1.1]; plot.draw((p) => { p.bars([0.2, 0.8], [tp], COL.c2, 0.9); p.bars([1.2, 1.8], [fp], COL.c1, 0.9); p.text('true alarms', p.sx(0.5), p.sy(tp) - 10, COL.c2, 'center'); p.text('false alarms', p.sx(1.5), p.sy(fp) - 10, COL.c1, 'center'); }); read.replaceChildren(stat('True alarms', F.int(tp)), stat('False alarms', F.int(fp)), stat('P(real | alarm)', F.pct(tp / (tp + fp)))); };
    el.append(h('div', { class: 'controls' }, slider('Base rate', { min: 0.001, max: 0.3, step: 0.001, value: b, id: 'demoBase', fmt: (v) => F.pct(v, 1), oninput: (v) => { b = v; draw(); } })), read); draw();
  },
  beta(el) {
    let w = 3, l = 12; const plot = Plot(el, { height: 160, x: [0, 1], y: [0, 6], xlabel: 'Win rate', ylabel: 'Density', xfmt: (v) => F.pct(v, 0) });
    const draw = () => { const G = DS.betaGrid(1 + w, 1 + l); plot.y = [0, Math.max(...G.dens) * 1.1]; plot.draw((p) => { p.area(G.xs, G.dens, COL.c1, 0.3); p.line(G.xs, G.dens, COL.c1, 2); }); };
    el.append(h('div', { class: 'controls' }, slider('Wins', { min: 0, max: 30, step: 1, value: w, id: 'demoW', oninput: (v) => { w = v; draw(); } }), slider('Losses', { min: 0, max: 30, step: 1, value: l, id: 'demoL', oninput: (v) => { l = v; draw(); } }))); draw();
  },
  resample(el) {
    const data = [12, 18, 9, 41, 15, 22, 11, 27, 14, 63], r = DS.rng(7); const row = h('div', { class: 'chips' }, data.map((v) => h('span', { class: 'chip' }, '£' + v))); const out = h('div', { class: 'chips' });
    const go = h('button', { class: 'btn', type: 'button', id: 'demoRs' }, 'Draw one resample');
    go.onclick = () => { const idx = data.map(() => Math.floor(r.u() * 10)); const c = {}; idx.forEach((i) => (c[i] = (c[i] || 0) + 1)); out.replaceChildren(...idx.map((i) => h('span', { class: 'chip' + (c[i] > 1 ? ' rep' : '') }, '£' + data[i])), h('span', { class: 'sub' }, ' mean £' + DS.mean(idx.map((i) => data[i])).toFixed(1))); };
    el.append(h('div', { class: 'sub' }, 'Original sample, mean £' + DS.mean(data).toFixed(1)), row, go, out);
  },
  gd(el) {
    let lr = 0.3, x = -2.6, path = [x]; const f = (v) => v * v; const plot = Plot(el, { height: 170, x: [-3, 3], y: [0, 9], xlabel: 'Parameter', ylabel: 'Error' });
    const xs = []; for (let v = -3; v <= 3; v += 0.05) xs.push(v);
    const draw = () => plot.draw((p) => { p.line(xs, xs.map(f), COL.c1, 2); p.line(path.map((v) => DS.clamp(v, -3, 3)), path.map((v) => Math.min(9, f(v))), COL.signal, 1.4, [3, 3]); p.dots(path.slice(-1).map((v) => [DS.clamp(v, -3, 3), Math.min(9, f(v))]), COL.signal, 6); });
    const st = h('button', { class: 'btn', type: 'button', id: 'demoStep' }, 'Take a step'), rs = h('button', { class: 'btn ghost', type: 'button' }, 'Reset');
    st.onclick = () => { x = x - lr * 2 * x; path.push(x); draw(); }; rs.onclick = () => { x = -2.6; path = [x]; draw(); };
    el.append(h('div', { class: 'controls' }, slider('Learning rate', { min: 0.05, max: 1.1, step: 0.05, value: lr, id: 'demoLr', fmt: (v) => v.toFixed(2), oninput: (v) => { lr = v; x = -2.6; path = [x]; draw(); } }), st, rs), h('p', { class: 'sub' }, 'Try 0.3, then 0.95, then 1.05.')); draw();
  },
  threshold(el) {
    let t = 0.5; const r = DS.rng(3); const neg = Array.from({ length: 900 }, () => r.beta(2, 6)), pos = Array.from({ length: 100 }, () => r.beta(6, 2.5));
    const read = h('div', { class: 'stats' }); const plot = Plot(el, { height: 150, x: [0, 1], y: [0, 0.2], xlabel: 'Score', ylabel: 'Share', yfmt: (v) => F.pct(v, 0) });
    const Hn = histogram(neg, 0, 1, 30), Hp = histogram(pos, 0, 1, 30);
    const draw = () => { const sc = neg.concat(pos), lb = neg.map(() => 0).concat(pos.map(() => 1)); const c = DS.confusion(sc, lb, t); plot.draw((p) => { p.bars(Hn.e, Hn.cnt.map((v) => v / 900), COL.c1, 0.6); p.bars(Hp.e, Hp.cnt.map((v) => v / 100), COL.c2, 0.7); p.vline(t, COL.signal, '', [0, 0], 2); }); read.replaceChildren(stat('Recall', F.pct(c.rec)), stat('Precision', F.pct(c.prec))); };
    el.append(h('div', { class: 'controls' }, slider('Threshold', { min: 0.05, max: 0.95, step: 0.01, value: t, id: 'demoThr', fmt: (v) => v.toFixed(2), oninput: (v) => { t = v; draw(); } })), read); draw();
  },
  centroid(el) {
    const r = DS.rng(11); const cs = [[0.25, 0.3], [0.7, 0.35], [0.5, 0.78]]; const pts = []; cs.forEach((c) => { for (let i = 0; i < 40; i++) pts.push([r.normal(c[0], 0.07), r.normal(c[1], 0.07)]); });
    const C = [[0.2, 0.8], [0.5, 0.5], [0.8, 0.8]]; const pal = [COL.c1, COL.c2, COL.c3]; let drag = -1;
    const plot = Plot(el, { height: 200, x: [0, 1], y: [0, 1], xfmt: () => '', yfmt: () => '', m: { l: 14, r: 10, t: 10, b: 14 } });
    const draw = () => { const lab = DS.assign(pts, C); plot.draw((p, g) => { pts.forEach((q, i) => p.dots([q], pal[lab[i]], 3)); C.forEach((c, k) => { g.fillStyle = COL.paper; g.strokeStyle = pal[k]; g.lineWidth = 3; g.beginPath(); g.arc(p.sx(c[0]), p.sy(c[1]), 8, 0, 7); g.fill(); g.stroke(); }); }); };
    plot.drag({ down: (x, y) => { let b = -1, bd = 0.08; C.forEach((c, k) => { const d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; b = k; } }); drag = b; if (b < 0) return false; }, move: (x, y) => { C[drag] = [x, y]; draw(); } });
    const upd = h('button', { class: 'btn', type: 'button', id: 'demoUpd' }, 'Move centres to their points’ mean'); upd.onclick = () => { const lab = DS.assign(pts, C); DS.update(pts, lab, C).forEach((c, k) => (C[k] = c)); draw(); };
    el.append(h('p', { class: 'sub' }, 'Drag a centre. Points recolour to their nearest centre.'), upd); draw();
  },
};

export { CASES, DEMOS };
