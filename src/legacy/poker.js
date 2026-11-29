// The Chance Club table HUD: drives a poker Session, shows it on the 3D table, and saves your chips (virtual only).
import { Session, OPPONENTS, YOU, cardName, bestHand } from '../poker/index';

const NAMES = { [YOU]: 'You', ...Object.fromEntries(OPPONENTS.map((o) => [o.id, o.name])) };
const TITLES = Object.fromEntries(OPPONENTS.map((o) => [o.id, o.title]));
const pct = (x) => (x * 100).toFixed(0) + '%';
const GLYPH = { c: '♣', d: '♦', h: '♥', s: '♠' };
const cardsText = (cs) => cs.map((c) => cardName(c).replace('T', '10').replace(/[cdhs]$/, (m) => GLYPH[m])).join(' ');

export function initPoker({ World, getSave, persist, toast, $, h }) {
  const hud = $('#pokerHud');
  let s = null, timer = null, log = [], amount = 0, scored = { good: 0, total: 0, rebuys: 0 };
  const active = () => !!s;
  const save = () => (getSave().poker ||= { chips: 1000, hands: 0, won: 0, good: 0, total: 0, rebuys: 0 });

  function start() {
    if (s || !World.sitAtTable()) return false;
    const p = save(); s = new Session({ seed: (Date.now() ^ getSave().seed) >>> 0, you: p.chips });
    log = []; scored = { good: 0, total: 0, rebuys: 0 }; hud.hidden = false; deal(); return true;
  }
  function leave() {
    if (!s) return; clearTimeout(timer); timer = null;
    // a hand still running is folded: its chips stay in the pot
    if (s.hand && !s.hand.over) { const mine = s.hand.players.find((p) => p.id === YOU); save().chips = mine.stack; } else save().chips = s.stacks[YOU];
    persist(); s = null; hud.hidden = true; World.pokerTable?.render(null); World.standUp();
  }
  function deal() { s.deal(); log = []; amount = 0; draw(); pump(); }
  function pump() {
    clearTimeout(timer); timer = null;
    if (!s || !s.hand) return;
    if (s.hand.over) { handOver(); return; }
    if (s.yourTurn) { draw(); return; }
    timer = setTimeout(() => { if (!s) return; const r = s.botStep(); if (r) say(r.id, r.action); draw(); pump(); }, World.S.reduceMotion ? 150 : 650);
  }
  function say(id, a) {
    const t = a.type === 'bet' || a.type === 'raise' ? `${a.type}s to ${a.to}` : a.type === 'call' ? 'calls' : a.type === 'check' ? 'checks' : 'folds';
    log.unshift(`${NAMES[id]} ${t}`); log.length = Math.min(log.length, 5);
  }
  function you(a) { if (!s || !s.yourTurn) return; s.act(a); say(YOU, a); draw(); pump(); }
  function handOver() {
    const hd = s.hand, p = save(), net = s.lastNet[YOU] || 0;
    for (const e of hd.events) if (e.type === 'win') log.unshift(`${NAMES[e.id]} wins ${e.amount}${e.name ? ' with ' + e.name.toLowerCase() : ''}`);
    log.length = Math.min(log.length, 6);
    p.chips = s.stacks[YOU]; p.hands++; if (net > 0) p.won++;
    p.good += s.quality.good - scored.good; p.total += s.quality.total - scored.total; p.rebuys += s.rebuys - scored.rebuys;
    scored = { good: s.quality.good, total: s.quality.total, rebuys: s.rebuys };
    persist(); draw(net);
  }

  function view() {
    const v = s.hand.view(YOU), idx = (id) => s.order.indexOf(id);
    return {
      board: v.board, pot: v.pot, button: v.button, toAct: v.toAct ? idx(v.toAct) : -1,
      seats: s.order.map((id) => { const q = v.players.find((p) => p.id === id); return { hole: q.hole, dealt: true, folded: q.folded, bet: q.bet }; }),
    };
  }
  function draw(net) {
    const hd = s.hand, v = hd.view(YOU), me = v.players.find((p) => p.id === YOU);
    World.pokerTable?.render(view());
    const rows = s.order.map((id) => {
      const q = v.players.find((p) => p.id === id), cls = 'ps' + (q.folded ? ' out' : '') + (v.toAct === id ? ' turn' : '');
      return h('div', { class: cls }, h('span', { class: 'pn' }, NAMES[id], id !== YOU ? h('small', {}, TITLES[id]) : ''), h('span', { class: 'pc' }, q.hole && id !== YOU ? cardsText(q.hole) : ''), h('span', { class: 'pst' }, String(q.stack)), h('span', { class: 'pb' }, q.bet ? String(q.bet) : q.folded ? 'fold' : q.allIn ? 'all-in' : ''));
    });
    const made = me.hole && v.board.length >= 3 ? bestHand([...me.hole, ...v.board]).name : '';
    const top = h('div', { class: 'pk' }, `Chance Club · hand ${s.handNo + (hd.over ? 0 : 1)} · blinds ${s.sb}/${s.bb} · virtual chips`);
    const board = h('div', { class: 'pboard' }, h('span', {}, 'Board ', h('b', {}, v.board.length ? cardsText(v.board) : '—')), h('span', {}, 'Pot ', h('b', {}, String(v.pot))));
    const mine = h('div', { class: 'pmine' }, 'Your cards ', h('b', {}, cardsText(me.hole)), made ? h('span', { class: 'd' }, ' · ' + made) : '');
    const kids = [top, h('div', { class: 'pseats' }, ...rows), board, mine];
    const foot = h('div', { class: 'pact' });
    if (hd.over) {
      kids.push(h('div', { class: 'pres ' + (net > 0 ? 'win' : net < 0 ? 'loss' : '') }, net > 0 ? `You won ${net}` : net < 0 ? `You lost ${-net}` : 'You broke even', ` · stack ${s.stacks[YOU]}`));
      foot.append(h('button', { class: 'btn primary', type: 'button', onclick: deal }, 'Next hand'));
    } else if (s.yourTurn) {
      const L = hd.legal(), a = s.advice();
      kids.push(h('div', { class: 'pcoach' }, a.verdict === 'free' ? `Checking is free. Your equity against ${hd.inHand.length - 1} random hands: ${pct(a.equity)}.` : `To call ${a.call}: you need ${pct(a.potOdds)} equity (pot odds). Your equity against ${hd.inHand.length - 1} random hands: ${pct(a.equity)}. ${a.verdict === 'call' ? 'Calling pays in the long run.' : 'Folding is the sound play.'}`));
      foot.append(h('button', { class: 'btn ghost', type: 'button', onclick: () => you({ type: 'fold' }) }, 'Fold'));
      foot.append(L.check ? h('button', { class: 'btn', type: 'button', onclick: () => you({ type: 'check' }) }, 'Check') : h('button', { class: 'btn', type: 'button', onclick: () => you({ type: 'call' }) }, `Call ${L.call}`));
      if (L.raise) {
        amount = Math.min(L.maxTo, Math.max(L.minTo, amount || L.minTo));
        const kind = v.betLevel > 0 ? 'raise' : 'bet', out = h('b', {}, String(amount));
        const sl = h('input', { type: 'range', min: String(L.minTo), max: String(L.maxTo), step: String(s.bb / 2), value: String(amount), 'aria-label': 'Bet size' });
        sl.oninput = () => { amount = Math.min(L.maxTo, +sl.value); out.textContent = String(amount); };
        foot.append(h('label', { class: 'pslide' }, sl, out));
        foot.append(h('button', { class: 'btn primary', type: 'button', onclick: () => you({ type: kind, to: amount >= L.maxTo || amount < L.minTo ? L.maxTo : amount }) }, kind === 'bet' ? 'Bet' : 'Raise to'));
        foot.append(h('button', { class: 'btn', type: 'button', onclick: () => you({ type: kind, to: L.maxTo }) }, `All-in ${L.maxTo}`));
      }
    } else kids.push(h('div', { class: 'pcoach' }, `${NAMES[v.toAct] ?? ''} is thinking…`));
    if (log.length) kids.push(h('div', { class: 'plog' }, ...log.map((l) => h('div', {}, l))));
    const q = save(); kids.push(h('div', { class: 'pq' }, `Decision quality ${q.total ? Math.round((100 * q.good) / q.total) + '%' : '—'} (${q.good}/${q.total}) · hands ${q.hands}`));
    foot.append(h('button', { class: 'btn ghost', type: 'button', onclick: leave }, 'Leave table'));
    kids.push(foot); hud.replaceChildren(...kids);
  }
  addEventListener('keydown', (e) => { if (s && e.code === 'Escape') leave(); });
  // fast travel (or anything else) that gets you out of the seat also closes the table
  World.onStandUp(() => { if (s) leave(); });
  return { start, leave, active };
}
