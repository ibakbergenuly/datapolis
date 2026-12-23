// Mission flow, HUD, journal, map. v1 logic; import/export lines added, boot() exported.
import * as THREE from 'three';
import { DS } from './engine.js';
import { $, h, F, COL, readTokens, slider, note, stat, choiceBlock, Plot } from './uikit.js';
import { CASES, DEMOS } from './cases.js';
import { FINDS } from './finds.js';
import { Teach } from './teach.js';
import { newMarket, step, trade, value, stats, SYMS, nameOf } from '../world/market';
import { World, DISTRICTS, ROADS_H, ROADS_V, ROAD_W, BOUNDS, BAY, HOODS } from '../world/index';
/* ===================== App: progress, HUD, case flow, journal, map ===================== */
const ORDER = ['bank', 'claw', 'boot', 'rent', 'camera', 'docks', 'gauss', 'market'];
const RANKS = [[0, 'Intern'], [3, 'Junior Analyst'], [7, 'Analyst'], [11, 'Senior Analyst'], [15, 'Chief Data Officer']];
const UPCOMING = [
  ['Foundations', 'Workshop Alley', 'Git & best practice', 'The Broken Update'], ['Foundations', 'Records Office', 'SQL', 'The Double-Paid Suppliers'],
  ['Learning', 'Tree Park', 'KNN, trees, SVM', 'Apartment Twins'], ['Learning', 'Neuron Heights', 'Neural networks', 'The Signal Reader'], ['Learning', 'Text Tower', 'NLP', 'The Complaint Desk'], ['Learning', 'Dispatch Depot', 'Reinforcement learning', 'Lunch-Truck Lottery'],
  ['Scale & Ship', 'Warehouse Docks', 'NoSQL & graphs', 'The Fraud Ring'], ['Scale & Ship', 'Distribution Depot', 'MapReduce, Spark, Dask', 'Count a Million Receipts'], ['Scale & Ship', 'Control Tower', 'Deployment & APIs', 'Ship the Fraud Model'], ['Capstone', 'Bureau Plaza', 'Full pipeline', 'The Great Gridlock']];

/* ---- ProgressRepository (local adapter; a cloud adapter can replace it) ---- */
const Progress = {
  key: 'datapolis.save.v1',
  blank() { const id = () => Math.random().toString(36).slice(2, 10); return { v: 1, userId: 'guest-' + id(), deviceId: 'dev-' + id(), seed: Math.floor(Math.random() * 1e9), cases: {}, codex: [], visited: [], streak: { last: null, count: 0 }, intro: false, passAck: false, settings: { reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, quality: matchMedia('(pointer: coarse)').matches ? 'low' : 'high', analytics: false } }; },
  load() { try { const s = JSON.parse(localStorage.getItem(this.key)); if (s && s.v === 1) return Object.assign(this.blank(), s); } catch (e) {} return this.blank(); },
  save(s) { try { localStorage.setItem(this.key, JSON.stringify(s)); } catch (e) {} },
};
const Analytics = { events: [], track(name, props = {}) { if (!SAVE.settings.analytics) return; this.events.push({ name, props, t: Date.now() }); } };
const Entitlements = { canAccess: (tier) => true /* TODO(stub): prototype opens Analyst Pass content as a preview */ };
let SAVE = Progress.load();
const persist = () => Progress.save(SAVE);
const caseById = (id) => CASES.find((c) => c.id === id);
const distById = (id) => DISTRICTS.find((d) => d.id === id);
const totalStars = () => Object.values(SAVE.cases).reduce((s, c) => s + (c.stars || 0), 0);
const todayKey = () => new Date().toISOString().slice(0, 10);
const dailyCase = () => { const k = todayKey(); let x = 0; for (const ch of k) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return { id: ORDER[x % ORDER.length], seed: x }; };
const hashStr = (s) => { let x = 2166136261; for (const ch of s) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x; };

/* ---- HUD ---- */
let toastT = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800); }
function updateHUD() {
  const st = totalStars(); let rank = RANKS[0][1]; RANKS.forEach(([n, r]) => { if (st >= n) rank = r; });
  $('#rankName').textContent = rank; $('#starCount').textContent = st; $('#starMax').textContent = CASES.length * 3; $('#caseMax').textContent = CASES.length;
  $('#solvedCount').textContent = Object.keys(SAVE.cases).length; $('#streak').textContent = SAVE.streak.count;
  const nextR = RANKS.find(([n]) => n > st), prevR = [...RANKS].reverse().find(([n]) => n <= st);
  $('#rankFill').style.width = (nextR ? ((st - prevR[0]) / (nextR[0] - prevR[0])) * 100 : 100) + '%';
  $('#findCount').textContent = (SAVE.finds || []).length; updateCash();
  World.setHealth?.(Object.fromEntries(DISTRICTS.map((d) => [d.id, districtHealth(d.id)])));
}
function nextCase() { return ORDER.map(caseById).find((c) => !SAVE.cases[c.id]); }
function updateObjective() {
  const el = $('#objText');
  if (RUN && RUN.field && RUN.field.started && !RUN.field.done && RUN.fieldStep) {
    const t = World.fieldTarget?.(), p = World.player, dist = t && p ? Math.round(Math.hypot(p.position.x - t[0], p.position.z - t[1])) : 0;
    World.setObjective?.(null); $('#objTag').textContent = `Field work · Case ${RUN.c.no}`;
    el.replaceChildren(h('b', {}, RUN.fieldStep.title), h('br'), RUN.fieldStep.objective + ' ', t ? h('span', { class: 'd' }, `${dist} m`) : ''); return;
  }
  const c = nextCase();
  if (!c) { World.setObjective?.(null); $('#objTag').textContent = 'All cases closed'; el.textContent = 'Replay for three stars, hunt Data Cards, or try the Daily Case in your journal.'; return; }
  World.setObjective?.(c.id);
  const d = distById(c.district), p = World.player, cz = World.citizens[c.id]; const dist = p && cz ? Math.round(Math.hypot(p.position.x - cz.pos[0], p.position.z - cz.pos[1])) : 0;
  $('#objTag').textContent = `Case ${c.no} · ${c.topic}`;
  el.replaceChildren(h('b', {}, c.title), h('br'), `Find ${c.citizen} at ${d.name} `, h('span', { class: 'd' }, `${dist} m`));
}

/* ---- Map drawing (minimap + big map) ---- */
function drawMap(cv, opts = {}) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; const X0 = BOUNDS.x0 - 8, X1 = BOUNDS.x1 + 10, Z0 = BOUNDS.z0 - 8, Z1 = 222; const s = Math.min(W / (X1 - X0), H / (Z1 - Z0)); const ox = (W - (X1 - X0) * s) / 2, oz = (H - (Z1 - Z0) * s) / 2;
  const mx = (x) => ox + (x - X0) * s, mz = (z) => oz + (z - Z0) * s;
  g.fillStyle = '#16233a'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#9aa58f'; g.globalAlpha = 0.25; g.fillRect(mx(BOUNDS.x0), mz(BOUNDS.z0), (BOUNDS.x1 - BOUNDS.x0) * s, (BOUNDS.z1 - BOUNDS.z0) * s); g.globalAlpha = 1;
  g.fillStyle = '#2f6d96'; g.fillRect(mx(X0), mz(74), (X1 - X0) * s, 60 * s); g.fillRect(mx(BAY.x0), mz(BAY.z0), 88 * s, (BAY.z1 - BAY.z0) * s);
  HOODS.forEach((hd) => { if (hd.kind !== 'park' && hd.kind !== 'hospital') return; g.fillStyle = hd.color; g.globalAlpha = 0.8; g.fillRect(mx(hd.x0), mz(hd.z0), (hd.x1 - hd.x0) * s, (hd.z1 - hd.z0) * s); g.globalAlpha = 1; if (hd.kind === 'hospital') { g.fillStyle = '#d8312a'; const cx = mx((hd.x0 + hd.x1) / 2), cy = mz((hd.z0 + hd.z1) / 2), k = Math.max(3, 4 * s); g.fillRect(cx - 3 * k, cy - k, 6 * k, 2 * k); g.fillRect(cx - k, cy - 3 * k, 2 * k, 6 * k); } });
  g.fillStyle = '#56627a'; ROADS_H.forEach((r) => g.fillRect(mx(r.x0), mz(r.z - ROAD_W / 2), (r.x1 - r.x0) * s, ROAD_W * s)); ROADS_V.forEach((r) => g.fillRect(mx(r.x - ROAD_W / 2), mz(r.z0), ROAD_W * s, (r.z1 - r.z0) * s));
  g.fillStyle = '#d9d2c2'; g.beginPath(); g.arc(mx(0), mz(0), 21 * s, 0, 7); g.fill();

  DISTRICTS.forEach((d) => {
    const c = caseById(d.caseId), solved = SAVE.cases[d.caseId]; g.fillStyle = '#' + new THREE.Color(d.pal[0]).getHexString(); g.globalAlpha = 0.9;
    g.fillRect(mx(d.x - d.rx), mz(d.z - d.rz), d.rx * 2 * s, d.rz * 2 * s); g.globalAlpha = 1;
    const cz = World.citizens[c.id]; if (cz) { g.fillStyle = solved ? '#ffc531' : ({ 1: '#3fd69a', 2: '#ffc531', 3: '#ff6f61' })[c.difficulty]; g.beginPath(); g.arc(mx(cz.pos[0]), mz(cz.pos[1]), opts.big ? 7 : 5.5, 0, 7); g.fill(); g.strokeStyle = '#0e1726'; g.lineWidth = 2; g.stroke(); }
    if (opts.big) { g.font = '700 ' + Math.round(W / 34) + 'px "Barlow Condensed", sans-serif'; g.fillStyle = '#e8edf4'; g.textAlign = 'center'; g.fillText(d.name, mx(d.x), mz(d.z + d.rz) + W / 30); g.font = '500 ' + Math.round(W / 52) + 'px "Public Sans", sans-serif'; g.fillStyle = World.visited.has(d.id) ? '#3fd69a' : '#94a3ba'; g.fillText(World.visited.has(d.id) ? 'Fast travel: click' : 'Visit to unlock fast travel', mx(d.x), mz(d.z + d.rz) + W / 30 + W / 40); }
  });
  if (opts.big) { g.font = '600 ' + Math.round(W / 46) + 'px "Public Sans", sans-serif'; g.fillStyle = '#ffb27a'; g.textAlign = 'center'; HOODS.forEach((hd) => { const lx = { park: -150, hospital: -150, uni: -30, north: -160, west: -190, harbour: 186, riverside: -60, tech: -150, oldtown: -320, observatory: -320 }[hd.id], lz = { park: -83, hospital: -45, uni: -134, north: -140, west: 28, harbour: -140, riverside: 196, tech: -214, oldtown: -200, observatory: 62 }[hd.id]; g.fillStyle = hd.kind === 'park' ? '#bfe3b0' : '#c9d3e0'; g.fillText(hd.name, mx(lx), mz(lz)); });  g.textAlign = 'center'; g.fillStyle = '#e8edf4'; g.fillText('Bureau Plaza', mx(0), mz(0) + 4); g.fillStyle = '#7fe3d8'; g.fillText('Surf Park', mx(175), mz(-206)); g.fillStyle = '#ffd1a0'; g.fillText('Library', mx(-270), mz(-150)); g.fillText('Clock Tower', mx(-270), mz(-90)); g.fillText('Observatory', mx(-270), mz(22)); g.fillStyle = '#ffd1a0'; g.fillText('Arena', mx(101), mz(178)); g.fillText('Stock Exchange', mx(-90), mz(-146)); g.fillText('AI Lab', mx(-30), mz(-208)); }
  // shops and your home
  VENUES.forEach((v) => { if (v.id === 'home' && !SAVE.shop?.home && !opts.big) return; const r = opts.big ? 10 : 6; g.fillStyle = '#' + v.color.toString(16).padStart(6, '0'); g.beginPath(); g.arc(mx(v.x), mz(v.z), r, 0, 7); g.fill(); g.fillStyle = '#10151f'; g.font = `800 ${r * 1.2}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(v.label, mx(v.x), mz(v.z) + 1); g.textBaseline = 'alphabetic'; });
  // side jobs: the depot, the courier's stops, the taxi's next stop and its GPS route
  { const J = World.jobs, D = World.depot, r = opts.big ? 11 : 7;
    if (D) { g.fillStyle = '#ff9f43'; g.fillRect(mx(D.x) - r * 0.8, mz(D.z) - r * 0.8, r * 1.6, r * 1.6); g.fillStyle = '#10151f'; g.font = `800 ${r}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', mx(D.x), mz(D.z) + 1); }
    if (J && J.gps.length > 1) { g.strokeStyle = '#c77dff'; g.lineWidth = opts.big ? 4 : 2.5; g.beginPath(); J.gps.forEach((q, i) => (i ? g.lineTo(mx(q[0]), mz(q[1])) : g.moveTo(mx(q[0]), mz(q[1])))); g.stroke(); }
    if (J && J.mode === 'courier') J.stops.forEach((st) => { if (st.done) return; g.fillStyle = '#62b2f5'; g.beginPath(); g.arc(mx(st.at[0]), mz(st.at[1]), r, 0, 7); g.fill(); g.fillStyle = '#10151f'; g.font = `800 ${r * 1.2}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(st.id, mx(st.at[0]), mz(st.at[1]) + 1); });
    const tg = J?.target(); if (tg) { g.fillStyle = J.phase === 'pickup' ? '#ffc531' : '#3fd69a'; g.beginPath(); g.arc(mx(tg[0]), mz(tg[1]), r, 0, 7); g.fill(); }
    g.textBaseline = 'alphabetic'; }
  const p = World.player; if (p) { const X = mx(p.position.x), Y = mz(p.position.z), a = -World.S.yaw; g.save(); g.translate(X, Y); g.rotate(a); g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore(); }
  return { ix: (px) => X0 + (px - ox) / s, iz: (py) => Z0 + (py - oz) / s };
}

/* ---- Overlay plumbing ---- */
const OV = $('#overlay');
function predictionModalOpen() { return !!OV.querySelector('[data-teach]'); }
function openOverlay(node, center = false) { if (predictionModalOpen()) return; OV.replaceChildren(node); OV.className = center ? 'center' : ''; OV.hidden = false; World.S.paused = true; World.S.keys = {}; }
function closeOverlay() { if (predictionModalOpen()) return; OV.hidden = true; OV.replaceChildren(); World.S.paused = false; if (World.S.talking) World.endTalk?.(); $('#scene').focus(); }
function presentPrediction(prediction) {
  const current = OV.firstChild;
  const choices = prediction.options.map((text, i) => h('button', { class: 'opt', type: 'button', id: `teach-answer-${i}` }, h('span', {}, text)));
  const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'case-no' }, 'MAKE A CALL'), h('h1', {}, 'Predict this run'), h('p', { class: 'lede' }, prediction.question),
    h('div', { class: 'opts', role: 'group', 'aria-label': 'Prediction' }, choices),
    h('p', { class: 'sub' }, 'Commit before you see the result. Wrong calls never cost stars.'));
  modal.dataset.teach = 'prediction';
  return new Promise((resolve) => {
    choices.forEach((button, i) => {
      button.onclick = () => {
        choices.forEach((choice) => { choice.disabled = true; });
        OV.replaceChildren(current); OV.className = ''; OV.hidden = false;
        World.S.paused = true; World.S.keys = {};
        resolve(i);
      };
    });
    openOverlay(modal, true);
  });
}

/* ---- Intro ---- */
function showIntro() {
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'introT' },
    h('div', { class: 'case-no' }, 'CITY DATA BUREAU · INDUCTION'), h('h1', { id: 'introT' }, 'Welcome to Datapolis'),
    h('p', { class: 'lede' }, 'You are the Bureau’s newest analyst. Citizens across the city have problems that only data can settle: a fraud alert, a suspicious claw machine, a camera that catches nobody. Walk to them, open their case file, and solve it with real analysis. Every case you close changes the city.'),
    h('div', { class: 'keysgrid' }, h('kbd', {}, 'W A S D'), h('span', {}, 'Walk (hold Shift to run). On a phone, use the joystick.'), h('kbd', {}, 'Drag'), h('span', {}, 'Look around; scroll to zoom'), h('kbd', {}, 'E'), h('span', {}, 'Talk to a citizen under a beacon'), h('kbd', {}, 'M'), h('span', {}, 'City map and fast travel'), h('kbd', {}, 'J'), h('span', {}, 'Journal: skill tree, codex, Data Cards, daily case, settings'), h('kbd', {}, 'Space'), h('span', {}, 'Jump'), h('kbd', {}, 'F3'), h('span', {}, 'Performance overlay')),
    h('p', { class: 'sub' }, 'Beacon colours show difficulty: green easy, yellow medium, red hard. Gold means solved. Twelve glowing Data Cards are hidden around the city. Cases have no timer; hints cost points, never progress.'),
    h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', id: 'startShift', onclick: () => { World.audio?.unlock(); if (SAVE.intro) { closeOverlay(); return; } showCharacterPicker(true); } }, SAVE.intro ? 'Back to the city' : 'Choose your character')));
  openOverlay(m, true);
}

/* ---- Character picker ---- */
function showCharacterPicker(first = false) {
  const choices = World.playerChoices || []; let pick = SAVE.character || World.playerCharacter || 'analyst';
  const go = h('button', { class: 'btn primary', type: 'button', id: 'pickGo' });
  const label = () => { const c = choices.find((x) => x.id === pick); go.textContent = first ? `Start as ${c?.name ?? 'Alex'}` : `Play as ${c?.name ?? 'Alex'}`; };
  const cards = choices.map((c) => {
    const b = h('button', { class: 'pick-card', type: 'button', 'aria-pressed': String(c.id === pick), 'data-id': c.id },
      h('img', { src: new URL(`portraits/${c.id}.webp`, document.baseURI).href, alt: '', width: 120, height: 150, loading: 'lazy' }),
      h('span', { class: 'pick-name' }, c.name), h('span', { class: 'pick-job' }, c.job));
    b.onclick = () => { pick = c.id; press(); label(); };
    return b;
  });
  const press = () => cards.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.id === pick)));
  choices.forEach((c, i) => World.characterAvailable?.(c.id).then((ok) => { if (ok) return; cards[i].style.display = 'none'; if (pick === c.id) { pick = 'analyst'; press(); label(); } }));
  label();
  const note = h('p', { class: 'sub', id: 'pickNote' }, 'Your character is how you look in the city. Professions will shape your story in a later update.');
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Loading…';
    const ok = await World.setPlayerCharacter(pick);
    if (!ok) { go.disabled = false; label(); note.textContent = 'That character could not be loaded. Try another, or try again.'; return; }
    SAVE.character = pick; if (first) SAVE.intro = true; persist(); closeOverlay();
    if (first) notify({ kicker: 'First shift', title: 'Follow the yellow beam to your first citizen', icon: '!' });
  };
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pickT' },
    h('div', { class: 'case-no' }, 'CITY DATA BUREAU · WHO ARE YOU?'), h('h1', { id: 'pickT' }, 'Choose your character'),
    h('div', { class: 'pick-grid', role: 'group', 'aria-label': 'Characters' }, ...cards), note,
    h('div', { class: 'controls' }, go, first ? null : h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Cancel')));
  openOverlay(m, true);
}

/* ---- Concept card ---- */
function showConcept(c, { required, onDone } = {}) {
  const cc = c.concept; let answered = !required;
  const go = h('button', { class: 'btn primary', type: 'button', id: 'conceptDone', disabled: required }, required ? 'Answer the check to continue' : 'Close');
  const fb = h('div');
  const opts = cc.check.options.map((o, i) => { const b = h('button', { class: 'opt', type: 'button', id: 'chk-' + i }, h('span', {}, o.t)); b.onclick = () => { opts.forEach((x) => (x.disabled = true)); b.classList.add(o.ok ? 'ok' : 'bad'); if (!o.ok) opts[cc.check.options.findIndex((q) => q.ok)].classList.add('ok'); fb.replaceChildren(note(o.ok ? 'ok' : 'warn', o.fb)); answered = true; go.disabled = false; go.textContent = required ? 'Start the case' : 'Close'; }; return b; });
  const demo = h('div', { class: 'card' });
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'case-no' }, 'CONCEPT CARD · ' + c.topic.toUpperCase()), h('h1', {}, cc.title), h('p', { class: 'lede' }, cc.text), demo,
    h('div', { class: 'eyebrow' }, 'Quick check'), h('p', { class: 'lede' }, cc.check.q), h('div', { class: 'opts' }, opts), fb, h('div', { class: 'controls' }, go));
  go.onclick = () => { if (!answered) return; if (!SAVE.codex.includes(cc.id)) { SAVE.codex.push(cc.id); persist(); } onDone ? onDone() : closeOverlay(); };
  openOverlay(m, true); DEMOS[cc.demo](demo);
}

/* ---- Analyst Pass seam ---- */
function showPass(c, onContinue) {
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
    h('div', {}, h('span', { class: 'pill pass' }, 'Analyst Pass')), h('h1', {}, `${distById(c.district).name} is Analyst Pass content`),
    h('p', { class: 'lede' }, 'Foundations, Uncertainty and Linear Lane stay free. The rest of the Learning borough, Scale & Ship and the capstone will be part of the Analyst Pass.'),
    h('p', { class: 'sub' }, 'This prototype opens Pass districts as a free preview. Purchases are not switched on yet.'),
    h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', disabled: true }, 'Get the Analyst Pass · coming soon'), h('button', { class: 'btn primary', type: 'button', id: 'passContinue', onclick: () => { SAVE.passAck = true; persist(); Analytics.track('pack_previewed', { district: c.district }); onContinue(); } }, 'Continue the preview')));
  Analytics.track('paywall_viewed', { district: c.district }); openOverlay(m, true);
}

/* ---- Case flow ---- */
let RUN = null;
function openCase(id, { daily } = {}) {
  const c = caseById(id); if (!c) return;
  if (c.tier === 'pass' && !SAVE.passAck) return showPass(c, () => openCase(id, { daily }));
  const plays = (SAVE.cases[id] && SAVE.cases[id].plays) || 0;
  const seed = daily ? dailyCase().seed : (SAVE.seed + hashStr(id) + plays * 7919) >>> 0;
  const st = c.gen(DS.rng(seed)); st.seed = seed;
  endFieldWork();
  RUN = { c, st, daily: !!daily, idx: -1, process: {}, outcome: {}, traps: {}, rec: null, hints: 0, hintsByStep: {}, ready: false, teach: new Teach() };
  Analytics.track('case_started', { case: id, daily: !!daily });
  renderCase();
}
function renderCase() {
  const { c } = RUN, d = distById(c.district);
  const close = h('button', { class: 'btn ghost close', type: 'button', 'aria-label': 'Leave case', id: 'caseClose' }, 'Leave ✕');
  const head = h('header', {}, h('div', { class: 'case-no' }, `CASE ${c.no} · ${d.name.toUpperCase()} · ${c.topic.toUpperCase()}${RUN.daily ? ' · DAILY CASE' : ''}`), h('h1', {}, c.title),
    h('div', { class: 'meta' }, h('span', {}, `${c.citizen}, ${c.role}`), h('span', {}, `about ${c.minutes} min`), h('span', {}, '★'.repeat(c.difficulty) + ' difficulty'), h('span', { class: 'pill ' + (c.tier === 'pass' ? 'pass' : 'free') }, c.tier === 'pass' ? 'Analyst Pass · preview' : 'Free')), close);
  const labels = ['Brief', ...c.steps.map((s) => s.label), 'Debrief'];
  const stepper = h('div', { class: 'stepper', 'aria-label': 'Case progress' }, labels.map((l, i) => h('span', { class: i - 1 < RUN.idx ? 'done' : i - 1 === RUN.idx ? 'now' : '' }, l)));
  const main = h('main', { id: 'caseMain' }); const foot = h('footer');
  const dos = h('section', { class: 'dossier', role: 'dialog', 'aria-modal': 'true', 'aria-label': c.title }, head, stepper, main, foot);
  close.onclick = () => confirmLeave(foot);
  if (RUN.idx === -1) renderBrief(main, foot);
  else if (RUN.idx < c.steps.length) renderStep(main, foot);
  else renderDebrief(main, foot);
  openOverlay(dos); main.scrollTop = 0;
}
function confirmLeave(foot) {
  if (RUN.idx >= RUN.c.steps.length) { finishToCity(); return; }
  foot.replaceChildren(h('span', { class: 'grow' }, 'Leave this case? Progress inside it will be lost.'), h('button', { class: 'btn', type: 'button', onclick: () => renderCase() }, 'Stay'), h('button', { class: 'btn primary', type: 'button', id: 'confirmLeave', onclick: () => { RUN = null; endFieldWork(); closeOverlay(); } }, 'Leave case'));
}
function renderBrief(main, foot) {
  const { c, st } = RUN; const seen = SAVE.codex.includes(c.concept.id);
  main.append(h('div', { class: 'story' }, h('div', { class: 'who' }, c.citizen, ' ', h('span', {}, c.role)), h('p', {}, '“' + c.story(st) + '”')), h('div', { class: 'stakes' }, c.stakes),
    h('div', { class: 'eyebrow' }, 'You will'), h('ul', { class: 'obj' }, c.objectives.map((o) => h('li', {}, o))),
    note('', `Concept card: <b>${c.concept.title}</b>. ${seen ? 'You have this in your codex; review it any time.' : 'You will see it before the first step; it takes about a minute.'}`));
  const start = h('button', { class: 'btn primary', type: 'button', id: 'caseStart' }, 'Open the case');
  start.onclick = () => { const go = () => { RUN.idx = 0; renderCase(); }; if (!seen) showConcept(c, { required: true, onDone: go }); else go(); };
  foot.append(seen ? h('button', { class: 'btn', type: 'button', onclick: () => showConcept(c, { onDone: () => renderCase() }) }, 'Review concept card') : '', h('span', { class: 'grow' }), start);
}
function makeCtx(stepEl, onReady) {
  const run = RUN, idx = RUN.idx;
  return {
    st: RUN.st, rng: (salt) => DS.rng(RUN.st.seed ^ salt),
    teach: run.teach,
    ask: (widget, prediction) => run.teach.ask(widget, prediction, presentPrediction),
    active: () => RUN === run && RUN.idx === idx,
    done: () => { RUN.ready = true; onReady(); },
    process: (k, label, frac, w = 1) => { if (!(k in RUN.process)) RUN.process[k] = { label, frac, w }; },
    outcome: (k, label, frac, w = 1) => { RUN.outcome[k] = { label, frac: DS.clamp(frac, 0, 1), w }; },
    trap: (k, text) => { RUN.traps[k] = text; },
  };
}
function renderStep(main, foot) {
  const { c } = RUN, step = c.steps[RUN.idx]; RUN.ready = false;
  const body = h('div', { style: 'display:grid;gap:14px;min-width:0' });
  main.append(h('div', { class: 'eyebrow' }, `Step ${RUN.idx + 1} of ${c.steps.length} · ${step.label}`), h('h2', { class: 'step' }, step.title));
  if (step.intro) main.append(h('p', { class: 'lede' }, step.intro));
  const hintBox = h('div', { style: 'display:grid;gap:8px' }); main.append(body, hintBox);
  const next = h('button', { class: 'btn primary', type: 'button', id: 'nextStep', disabled: true }, RUN.idx === c.steps.length - 1 ? 'Close the case' : 'Next step');
  const used = RUN.hintsByStep[RUN.idx] || 0;
  const hintBtn = h('button', { class: 'btn', type: 'button', id: 'hintBtn' }, used >= 3 ? 'No more hints' : `Hint ${used + 1}/3 (−5 pts)`); hintBtn.disabled = used >= 3;
  const tiers = ['Nudge', 'Concept', 'Worked step'];
  const showHints = () => { hintBox.replaceChildren(...(step.hints || []).slice(0, RUN.hintsByStep[RUN.idx] || 0).map((t, i) => h('div', { class: 'hint' }, h('b', {}, tiers[i]), h('span', {}, t)))); };
  hintBtn.onclick = () => { const u = (RUN.hintsByStep[RUN.idx] || 0) + 1; RUN.hintsByStep[RUN.idx] = u; RUN.hints++; Analytics.track('hint_used', { case: c.id, step: RUN.idx, tier: u }); showHints(); hintBtn.textContent = u >= 3 ? 'No more hints' : `Hint ${u + 1}/3 (−5 pts)`; hintBtn.disabled = u >= 3; };
  showHints();
  const ctx = makeCtx(body, () => { next.disabled = false; });
  next.onclick = () => { Analytics.track('step_completed', { case: c.id, step: RUN.idx }); RUN.idx++; renderCase(); };
  foot.append(hintBtn, h('span', { class: 'grow' }), next);
  if (step.type === 'choice') body.append(choiceBlock(ctx, { key: step.key, label: step.title, prompt: step.prompt, options: step.options, weight: step.weight || 1, onPick: () => ctx.done() }));
  else if (step.type === 'widget') step.render(body, ctx);
  else if (step.type === 'decide') renderDecide(body, step, ctx);
  else if (step.type === 'field') { hintBtn.hidden = true; renderField(body, step, ctx); }
}
/* ---- Field work: a case step played in the city (World.startField, src/world/field.ts) ---- */
function fieldState() { return RUN.field || (RUN.field = { started: false, done: false, log: [], quote: '' }); }
function renderField(el, step, ctx) {
  const F_ = fieldState();
  el.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'Where'), h('p', { class: 'lede' }, step.where)));
  if (F_.done) {
    el.append(fieldSummary(step), note('ok', step.doneText || 'Field work complete. The data you gathered is in the case file.'));
    ctx.done(); return;
  }
  if (F_.started) el.append(fieldSummary(step));
  const go = h('button', { class: 'btn primary', type: 'button', id: 'fieldGo' }, F_.started ? 'Back to the field' : step.go);
  go.onclick = () => startFieldWork(step);
  el.append(h('div', { class: 'controls' }, go), h('p', { class: 'sub' }, 'The case file stays open in your pocket: walk back to ' + RUN.c.citizen + ' or press “Case file” to return to it.'));
}
function fieldSummary(step) {
  const F_ = fieldState();
  if (step.task === 'sky') return h('div', {}, h('p', { class: 'sub' }, `Recorded ${F_.log.length} of ${RUN.st.nights.length} nights`), h('div', { class: 'chips' }, F_.log.map((x, i) => h('span', { class: 'chip' }, `day ${RUN.st.nights[i].t} · ${x.value.toFixed(2)}°`))));
  if (step.task === 'claw') { const w = F_.log.filter((x) => x.win).length; return h('div', {}, h('p', { class: 'sub' }, `Recorded ${F_.log.length} of ${RUN.st.plays.length} plays · ${w} wins`), h('div', { class: 'chips' }, F_.log.map((x) => h('span', { class: 'chip ' + (x.win ? 'w' : 'l') }, x.win ? 'WIN' : 'lose')))); }
  return h('div', {}, h('p', { class: 'sub' }, `Asked ${F_.log.length} of ${RUN.st.s10.length} shoppers`), h('div', { class: 'chips' }, F_.log.map((x) => h('span', { class: 'chip' }, '£' + x.value.toFixed(2)))));
}
function startFieldWork(step) {
  const F_ = fieldState(), run = RUN;
  if (!World.field || World.field.kind !== step.task) World.startField(step.task, RUN.st, {
    progress: (e) => { if (RUN !== run) return; F_.log.push({ win: e.win, value: e.value }); if (e.text) F_.quote = e.text; drawFieldHud(step); },
    done: () => { if (RUN !== run) return; F_.done = true; drawFieldHud(step); World.audio?.ping(); notify({ kicker: 'Field work complete', title: step.doneTitle || 'Back to the case file', icon: '✓' }); setTimeout(() => { if (RUN === run && OV.hidden) { $('#fieldHud').hidden = true; renderCase(); } }, 1600); },
  });
  F_.started = true; RUN.fieldStep = step; closeOverlay(); drawFieldHud(step); $('#fieldHud').hidden = false;
}
function drawFieldHud(step) {
  if (!RUN) return; const F_ = fieldState(), claw = step.task === 'claw', sky = step.task === 'sky', total = claw ? RUN.st.plays.length : sky ? RUN.st.nights.length : RUN.st.s10.length;
  $('#fieldK').textContent = `Field work · Case ${RUN.c.no}`; $('#fieldT').textContent = step.title;
  const wins = F_.log.filter((x) => x.win).length;
  $('#fieldS').textContent = F_.done ? 'All recorded. Opening the case file…' : claw ? `Plays ${F_.log.length} / ${total} · wins ${wins}` : sky ? `Nights ${F_.log.length} / ${total}` : `Asked ${F_.log.length} / ${total} shoppers`;
  const log = $('#fieldLog'); log.className = 'fl' + (claw ? '' : ' list');
  if (claw) log.replaceChildren(...Array.from({ length: total }, (_, i) => h('i', { class: i < F_.log.length ? (F_.log[i].win ? 'w' : 'l') : '', title: i < F_.log.length ? (F_.log[i].win ? 'win' : 'lose') : '' })));
  else if (sky) log.replaceChildren(...F_.log.map((x, i) => h('span', { class: 'e' }, `day ${RUN.st.nights[i].t} `, h('b', {}, x.value.toFixed(2) + '°'))));
  else log.replaceChildren(...F_.log.map((x, i) => h('span', { class: 'e' }, `#${i + 1} `, h('b', {}, '£' + x.value.toFixed(2)))));
  const q = $('#fieldQ'); q.hidden = claw || sky || !F_.quote; q.textContent = F_.quote;
  const fb = $('#fieldBatch'); fb.hidden = !(claw || sky) || F_.done; fb.textContent = sky ? 'Record all nights' : 'Play next 10';
}
function endFieldWork() { World.stopField?.(); const fh = $('#fieldHud'); if (fh) fh.hidden = true; }
function renderDecide(el, step, ctx) {
  const st = ctx.st, val = (v) => (typeof v === 'function' ? v(st) : v); let pick = -1;
  el.append(h('p', { class: 'lede' }, step.prompt));
  let numInp = null;
  if (step.numeric) { numInp = h('input', { type: 'number', step: 'any', id: 'decNum', 'aria-label': step.numeric.label }); el.append(h('div', { class: 'controls' }, h('label', {}, step.numeric.label, numInp))); }
  const btns = step.options.map((o, i) => { const fb = h('span', { class: 'fb' }); const b = h('button', { class: 'opt', type: 'button', id: 'dec-' + i, 'aria-pressed': 'false' }, h('span', {}, val(o.t)), fb); b._fb = fb; b.onclick = () => { pick = i; btns.forEach((x, j) => { x.setAttribute('aria-pressed', String(j === i)); x.style.borderColor = j === i ? COL.signal : ''; }); check(); }; return b; });
  el.append(h('div', { class: 'opts' }, btns));
  const conf = slider('Confidence', { min: 50, max: 100, step: 5, value: 75, id: 'decConf', fmt: (v) => v + '%' });
  const why = h('textarea', { id: 'decWhy', placeholder: 'One sentence of reasoning for the citizen…', 'aria-label': 'Reasoning' });
  const submit = h('button', { class: 'btn primary', type: 'button', id: 'decSubmit', disabled: true }, 'Submit recommendation'); const fbBox = h('div');
  el.append(h('div', { class: 'controls' }, conf), why, h('p', { class: 'sub' }, 'Reasoning is checked for the key idea behind your answer, so name it.'), h('div', { class: 'controls' }, submit), fbBox);
  const check = () => { submit.disabled = pick < 0 || (numInp && numInp.value === ''); };
  if (numInp) numInp.addEventListener('input', check);
  submit.onclick = () => {
    submit.disabled = true; btns.forEach((b) => (b.disabled = true)); conf.input.disabled = true; why.disabled = true; if (numInp) numInp.disabled = true;
    const o = step.options[pick], s = DS.clamp(val(o.s), 0, 1), cf = +conf.input.value, txt = why.value.toLowerCase(); st.mine = st.mine || {}; st.mine.decision = pick;
    btns[pick].classList.add(s >= 1 ? 'ok' : s > 0 ? 'part' : 'bad'); btns[pick]._fb.textContent = val(o.fb) || '';
    if (s < 1) { const bi = step.options.findIndex((q) => val(q.s) >= 1); if (bi >= 0) { btns[bi].classList.add('ok'); btns[bi]._fb.textContent = 'Best answer. ' + (val(step.options[bi].fb) || ''); } }
    const calib = s >= 1 ? (cf >= 70 ? 4 : 2) : (cf <= 65 ? 3 : 0);
    const words = txt.split(/\s+/).filter(Boolean).length, hit = (step.keywords || []).some((k) => txt.includes(k));
    const reason = words >= 6 && hit ? 4 : words >= 6 ? 2 : words >= 2 && hit ? 2 : 0;
    RUN.rec = { action: s * 12, calib, reason, frac: (s * 12 + calib + reason) / 20 };
    if (o.trap) ctx.trap(o.trap[0], o.trap[1]);
    if (step.numeric) { const v = parseFloat(numInp.value), t = step.numeric.truth(st); st.mine.numeric = v; ctx.outcome('numeric', step.numeric.label, 1 - Math.abs(v - t) / step.numeric.tol, 1); }
    fbBox.replaceChildren(note(s >= 1 ? 'ok' : 'warn', `Action ${F.n(s * 12, 0)}/12 · confidence calibration ${calib}/4 · reasoning ${reason}/4${reason < 4 ? ' (name the key idea in at least six words)' : ''}.`));
    ctx.done();
  };
}
function computeScore() {
  const agg = (obj) => { const v = Object.values(obj); if (!v.length) return 1; const W = v.reduce((s, x) => s + x.w, 0); return v.reduce((s, x) => s + x.w * x.frac, 0) / W; };
  const P = agg(RUN.process), O = agg(RUN.outcome), R = RUN.rec ? RUN.rec.frac : 0;
  const raw = 50 * P + 30 * O + 20 * R, pen = 5 * RUN.hints, total = Math.max(0, Math.round(raw - pen));
  return { P, O, R, pen, total, stars: total >= 85 ? 3 : total >= 65 ? 2 : 1 };
}
function renderDebrief(main, foot) {
  const { c, st } = RUN; const sc = computeScore(); const prev = SAVE.cases[c.id];
  if (!RUN.saved) {
    RUN.saved = true;
    const rec = prev || { best: 0, stars: 0, plays: 0 }; rec.plays++; rec.best = Math.max(rec.best, sc.total); rec.stars = Math.max(rec.stars, sc.stars); rec.lastStars = sc.stars;
    if (c.id === 'rent' && st.fit) rec.cons = { fit: st.fit }; if (c.id === 'claw') rec.cons = { decision: st.mine?.decision ?? 0 }; if (c.id === 'market') rec.cons = { suspend: st.mine?.suspend ?? null }; if (c.id === 'gauss') rec.cons = { nights: st.nights, lamRef: st.lamRef, truthT: st.truthT, betaT: st.betaT, fov: st.fov, pred: st.mine?.numeric ?? st.pred }; if (c.id === 'docks' && st.centres) rec.cons = { centres: st.centres, points: st.points.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3)]) };
    SAVE.cases[c.id] = rec;
    if (RUN.daily) { const k = todayKey(); if (SAVE.streak.last !== k) { const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10); SAVE.streak.count = SAVE.streak.last === y ? SAVE.streak.count + 1 : 1; SAVE.streak.last = k; } }
    persist(); updateHUD(); Analytics.track('case_completed', { case: c.id, score: sc.total, stars: sc.stars });
    // pay: a first solve pays a fee plus the score; replays pay for the score (a better analysis earns more)
    pay(rec.plays === 1 ? 150 + sc.total * 2 : sc.total, 'case', `Case ${c.no} · ${c.title} · ${sc.total}/100`);
  }
  const stars = h('div', { class: 'bigstars', 'aria-label': `${sc.stars} of 3 stars` }, [0, 1, 2].map((i) => h('span', { class: i < sc.stars ? 'star' : 'off' }, '★')));
  main.append(h('div', { class: 'eyebrow' }, 'Case closed'), h('h2', { class: 'step' }, `${sc.total} / 100`), stars,
    h('div', { class: 'scoreline' }, stat('Process', `${Math.round(50 * sc.P)}/50`), stat('Outcome', `${Math.round(30 * sc.O)}/30`), stat('Recommendation', `${Math.round(20 * sc.R)}/20`), stat('Hints', sc.pen ? '−' + sc.pen : '0')));
  if (RUN.teach.line()) main.append(h('div', { class: 'note' }, RUN.teach.line()));
  const rows = c.rows(st);
  main.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'Your analysis against the hidden ground truth'), h('div', { style: 'overflow-x:auto' }, h('table', { class: 'cmp' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Yours'), h('th', {}, 'Reference')), rows.map((r) => h('tr', {}, h('td', {}, r[0]), h('td', { class: 'n' }, r[1]), h('td', { class: 'n' }, r[2])))))));
  const items = [...Object.values(RUN.process).map((x) => ['Process', x]), ...Object.values(RUN.outcome).map((x) => ['Outcome', x])];
  main.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'How each part scored'), h('div', { style: 'overflow-x:auto' }, h('table', { class: 'cmp' }, items.map(([k, x]) => h('tr', {}, h('td', {}, x.label), h('td', { class: 'n' }, k), h('td', { class: 'n' }, F.pct(x.frac, 0))))))));
  const traps = Object.values(RUN.traps);
  main.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, traps.length ? 'Traps you walked into' : 'Traps'), traps.length ? h('ul', { class: 'obj' }, traps.map((t) => h('li', { class: 'trap' }, t))) : h('p', { class: 'sub' }, 'None. Clean work.')));
  main.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'A stronger analysis would'), h('ul', { class: 'obj' }, c.stronger.map((t) => h('li', {}, t)))));
  foot.append(h('button', { class: 'btn', type: 'button', id: 'replay', onclick: () => openCase(c.id) }, 'Replay with new data'), h('span', { class: 'grow' }), h('button', { class: 'btn primary', type: 'button', id: 'toCity', onclick: finishToCity }, 'Return to the city'));
}
function finishToCity() {
  const { c, st } = RUN; const d = distById(c.district); const stars = (SAVE.cases[c.id] || {}).lastStars || (SAVE.cases[c.id] || {}).stars || 1; RUN = null; endFieldWork(); closeOverlay(); updateObjective();
  const msgs = { bank: 'The bank queue clears and the alert board turns green', claw: ['The arcade lights up: “Fair Play Certified”', 'Trading Standards put the claw machine out of order pending review', 'The arcade agrees to 50 more supervised test plays'][st.mine?.decision ?? 0], boot: 'Lanterns go up and three new stalls open at the Bazaar', rent: 'Fair-rent signs appear along Linear Lane', camera: 'The junction camera turns green: retuned and reviewed', docks: 'New bike docks appear in Cluster Cove where trips begin', market: !st.mine?.suspend ? 'Trading carries on; the inquiry stays open' : st.mine.suspend === st.stocks?.[st.m]?.name ? `${st.mine.suspend} is suspended pending investigation; the ticker carries on` : `${st.mine.suspend} is suspended… though it was a random walk all along`, gauss: Math.abs((st.mine?.numeric ?? 0) - st.truthT) <= st.fov ? 'The telescope finds Datapolis-1 right where you said' : 'The telescope looks where you said, and sees empty sky' };
  World.applyConsequence(c.id, st); World.S.paused = true;
  showBanner(c, stars);
  const done = () => { if (OV.hidden) World.S.paused = false; $('#banner').hidden = true; notify({ kicker: `${d.name} · health ${districtHealth(d.id)}%`, title: msgs[c.id], icon: '✓' }); const n = nextCase(); if (n) setTimeout(() => notify({ kicker: 'New case', title: `${n.citizen} needs you at ${distById(n.district).name}`, icon: '!' }), 1600); };
  (World.celebrate ? World.celebrate(c.id) : Promise.resolve()).then(done);
}
const districtHealth = (id) => { const c = SAVE.cases[distById(id).caseId]; return 30 + (c ? c.stars : 0) * 23; };

/* ---- Map modal ---- */
function showMap() {
  if (predictionModalOpen()) return;
  const cv = h('canvas', { id: 'bigmap', width: 1100, height: 1000, 'aria-label': 'City map. Click a visited district to fast-travel.' });
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'CITY MAP'), h('h1', {}, 'Datapolis'), cv, h('div', { class: 'controls' }, h('span', { class: 'sub' }, 'Districts you have walked into become fast-travel stations.'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Close')));
  openOverlay(m, true); const inv = drawMap(cv, { big: true });
  cv.onclick = (e) => { const r = cv.getBoundingClientRect(); const x = inv.ix((e.clientX - r.left) * cv.width / r.width), z = inv.iz((e.clientY - r.top) * cv.height / r.height); const d = DISTRICTS.find((q) => Math.abs(q.x - x) < q.rx + 4 && Math.abs(q.z - z) < q.rz + 4); if (!d) return; if (!World.visited.has(d.id)) { toast(`Walk to ${d.name} once to unlock fast travel`); return; } World.teleport(d); closeOverlay(); toast('Fast travel: ' + d.name); };
}

/* ---- Journal ---- */
function showJournal(tab = 'skills') {
  if (predictionModalOpen()) return;
  const tabs = [['skills', 'Skill tree'], ['codex', 'Codex'], ['finds', 'Data Cards'], ['daily', 'Daily case'], ['pass', 'Analyst Pass'], ['settings', 'Settings']];
  const body = h('div', { style: 'display:grid;gap:12px' });
  const bar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), id: 'tab-' + k, onclick: () => showJournal(k) }, l)));
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'ANALYST JOURNAL'), h('h1', {}, $('#rankName').textContent), bar, body, h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', id: 'closeJournal', onclick: closeOverlay }, 'Close')));
  if (tab === 'skills') {
    body.append(h('div', { class: 'eyebrow' }, 'District health'), h('div', { class: 'health' }, DISTRICTS.map((d) => { const v = districtHealth(d.id); return h('div', { class: 'hb' }, h('span', {}, d.name), h('span', { class: 'track' }, h('span', { class: 'fill', style: `width:${v}%;display:block` })), h('span', { class: 'mono' }, v + '%')); })));
    body.append(h('div', { class: 'eyebrow' }, 'Open now'), h('div', { class: 'grid2' }, ORDER.map((id) => { const c = caseById(id), r = SAVE.cases[id]; return h('div', { class: 'node-card' }, h('div', {}, h('span', { class: 'pill ' + (c.tier === 'pass' ? 'pass' : 'free') }, c.tier === 'pass' ? 'Pass' : 'Free')), h('span', { class: 't' }, c.topic), h('span', { class: 'd' }, `${distById(c.district).name} · ${c.title}`), h('span', { class: 'star', 'aria-label': `${r ? r.stars : 0} stars` }, '★'.repeat(r ? r.stars : 0) + '☆'.repeat(3 - (r ? r.stars : 0))), r ? h('span', { class: 'd' }, `Best ${r.best}/100 · played ${r.plays}×`) : ''); })));
    body.append(h('div', { class: 'eyebrow' }, 'Coming in later builds'), h('div', { class: 'grid2' }, UPCOMING.map(([b, d, t, cs]) => h('div', { class: 'node-card', style: 'opacity:.7' }, h('div', {}, h('span', { class: 'pill soon' }, b)), h('span', { class: 't' }, t), h('span', { class: 'd' }, `${d} · ${cs}`)))));
  } else if (tab === 'codex') {
    const cards = CASES.filter((c) => SAVE.codex.includes(c.concept.id));
    body.append(cards.length ? h('div', { class: 'grid2' }, cards.map((c) => h('button', { class: 'node-card opt', type: 'button', onclick: () => showConcept(c, { onDone: () => showJournal('codex') }) }, h('span', { class: 't' }, c.concept.title), h('span', { class: 'd' }, c.topic + ' · open card')))) : h('p', { class: 'sub' }, 'Concept cards you meet in cases are kept here.'),
      h('p', { class: 'sub' }, `${cards.length} of ${CASES.length} cards collected.`));
  } else if (tab === 'finds') {
    const got = SAVE.finds || [];
    body.append(h('p', { class: 'lede' }, `${got.length} of ${FINDS.length} Data Cards found. Each one marks a moment in the history of data. They glow yellow around the city; walk into one to collect it.`),
      h('div', { class: 'grid2' }, FINDS.map((f, i) => got.includes(i) ? h('div', { class: 'node-card' }, h('span', { class: 'case-no' }, String(f.year)), h('span', { class: 't' }, f.title), h('span', { class: 'd' }, f.text)) : h('div', { class: 'node-card', style: 'opacity:.55' }, h('span', { class: 'case-no' }, '????'), h('span', { class: 't' }, 'Not found yet'), h('span', { class: 'd' }, 'Somewhere in the city.')))));
  } else if (tab === 'daily') {
    const dc = dailyCase(), c = caseById(dc.id); const done = SAVE.streak.last === todayKey();
    body.append(h('p', { class: 'lede' }, `Today’s case is “${c.title}” with a dataset seeded for ${todayKey()}. Everyone who plays today gets the same data.`), h('div', { class: 'stats' }, stat('Streak', SAVE.streak.count + (SAVE.streak.count === 1 ? ' day' : ' days')), stat('Today', done ? 'Done' : 'Not yet')), h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', id: 'playDaily', onclick: () => openCase(dc.id, { daily: true }) }, 'Play today’s case')));
  } else if (tab === 'pass') {
    body.append(h('p', { class: 'lede' }, 'Free forever: Foundations, the Uncertainty borough, Linear Lane and the Daily Case. The Analyst Pass will add the rest of the Learning borough, Scale & Ship and the capstone, plus career packs such as Quant Finance.'),
      h('p', { class: 'sub' }, 'No pay-to-win: the Pass never sells stars, answers or hints, and nothing is ever locked in the middle of a case. In this prototype Pass districts are open as a preview.'),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', disabled: true }, 'Get the Analyst Pass · coming soon')));
  } else {
    const rm = h('input', { type: 'checkbox', id: 'setRM', checked: SAVE.settings.reduceMotion }); rm.onchange = () => { SAVE.settings.reduceMotion = rm.checked; World.S.reduceMotion = rm.checked; persist(); };
    const q = h('select', { id: 'setQ' }, h('option', { value: 'high' }, 'High: 2K shadows, full crowd'), h('option', { value: 'medium' }, 'Medium: 1K shadows'), h('option', { value: 'low' }, 'Low: no shadows, for older laptops')); q.value = SAVE.settings.quality; q.style.cssText = 'background:var(--ink-3);color:var(--paper);border:1px solid var(--line);border-radius:4px;padding:5px'; q.onchange = () => { SAVE.settings.quality = q.value; World.setQuality(q.value); persist(); };
    const an = h('input', { type: 'checkbox', id: 'setAn', checked: SAVE.settings.analytics }); an.onchange = () => { SAVE.settings.analytics = an.checked; persist(); };
    const so = h('input', { type: 'checkbox', id: 'setSound', checked: SAVE.settings.sound !== false }); const vol = slider('Volume', { min: 0, max: 1, step: 0.05, value: SAVE.settings.volume ?? 0.7, id: 'setVol', fmt: (v) => Math.round(v * 100) + '%', oninput: (v) => { SAVE.settings.volume = v; World.audio?.setEnabled(SAVE.settings.sound !== false, v); persist(); } });
    so.onchange = () => { SAVE.settings.sound = so.checked; World.audio?.unlock(); World.audio?.setEnabled(so.checked, SAVE.settings.volume ?? 0.7); $('#btnSound').setAttribute('aria-pressed', String(so.checked)); persist(); };
    const pf = h('input', { type: 'checkbox', id: 'setPerf', checked: World.S.perf }); pf.onchange = () => { World.S.perf = pf.checked; };
    const reset = h('button', { class: 'btn', type: 'button', id: 'resetBtn' }, 'Reset all progress');
    reset.onclick = () => { reset.replaceWith(h('span', { class: 'controls' }, h('span', { class: 'sub' }, 'This clears stars, codex, streak and your character, and starts again from the welcome screen.'), h('button', { class: 'btn primary', type: 'button', onclick: () => { SAVE = Progress.blank(); persist(); location.reload(); } }, 'Yes, reset'))); };
    body.append(h('div', { class: 'controls' }, h('label', {}, rm, 'Reduce motion (stops the day cycle and bobbing)')), h('div', { class: 'controls' }, h('label', {}, 'Graphics', q)), h('div', { class: 'controls' }, h('label', {}, so, 'Sound'), vol), h('div', { class: 'controls' }, h('label', {}, pf, 'Performance overlay (F3)')), h('div', { class: 'controls' }, h('label', {}, an, 'Allow anonymous usage events (kept on this device only in this build)')),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: () => showCharacterPicker(false) }, 'Change character'), h('button', { class: 'btn', type: 'button', onclick: showIntro }, 'How to play'), reset), h('p', { class: 'sub' }, `Guest profile ${SAVE.userId}. Progress is saved in this browser. All datasets are synthetic and generated from a seed.`));
  }
  openOverlay(m, true);
}

/* ---- Immersion layer: talking, notifications, world labels, minimap ---- */
function talkTo(id) {
  if (OV.hidden === false) return;
  if (RUN && RUN.c.id === id) { $('#prompt').hidden = true; $('#fieldHud').hidden = true; renderCase(); return; }
  if (RUN && RUN.field && RUN.field.started && !RUN.field.done) { toast(`Finish the field work for “${RUN.c.title}” first, or leave that case from its case file.`); return; }
  $('#prompt').hidden = true;
  (World.focusTalk ? World.focusTalk(id) : Promise.resolve()).then(() => openCase(id));
}
const notes = [];
function notify({ kicker, title, icon = '!', kind = '' }) {
  const n = h('div', { class: 'note-card ' + kind }, h('span', { class: 'ic' }, icon), h('span', { class: 'k' }, kicker), h('span', { class: 't' }, title));
  $('#notify').append(n); notes.push(n); World.audio?.ping();
  while (notes.length > 3) notes.shift().remove();
  setTimeout(() => { n.classList.add('out'); setTimeout(() => { n.remove(); const i = notes.indexOf(n); if (i >= 0) notes.splice(i, 1); }, 420); }, 4200);
}
function showBanner(c, stars) {
  const b = $('#banner'); b.replaceChildren(h('div', { class: 'stamp' }, h('div', { class: 'eyebrow' }, `Case ${c.no}`), h('div', { class: 'big' }, 'CASE CLOSED'), h('div', { class: 'sub' }, c.title), h('div', { class: 'stars' }, [0, 1, 2].map((i) => h('span', { class: i < stars ? 'star' : 'off', style: `animation-delay:${0.45 + i * 0.18}s` }, '★')))));
  b.hidden = false;
}
const plates = {};
function updateWorldLabels() {
  const host = $('#plates'), p = World.player, hide = !OV.hidden || World.S.talking;
  for (const [id, cz] of Object.entries(World.citizens)) {
    let el = plates[id];
    if (!el) { const c = cz.c; el = plates[id] = h('div', { class: 'plate' }, h('span', { class: 'n' }, c.citizen), h('span', { class: 'c' }, c.title, h('span', { class: 'st' }))); host.append(el); }
    const d = Math.hypot(p.position.x - cz.pos[0], p.position.z - cz.pos[1]), s = World.worldToScreen(cz.pos[0], 3.45, cz.pos[1]);
    const show = !hide && d < 26 && s.on; el.style.opacity = show ? String(Math.min(1, (26 - d) / 6)) : '0';
    if (show) { el.style.left = s.x + 'px'; el.style.top = s.y + 'px'; const r = SAVE.cases[id]; el.querySelector('.st').textContent = r ? '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars) : ''; }
  }
  const n = nextCase(), mk = $('#objMarker'), sus = World.pursuit?.suspect, mp = World.missions?.pointer?.(), jt = mp || (sus ? [sus.x, sus.z] : World.jobs?.target()), ft = jt || World.fieldTarget?.();
  if ((!n && !ft) || hide) { mk.hidden = true; return; }
  const cz = ft ? { pos: ft } : World.citizens[n.id], d = Math.hypot(p.position.x - cz.pos[0], p.position.z - cz.pos[1]);
  if (d < (ft ? 4 : 12)) { mk.hidden = true; return; }
  const s = World.worldToScreen(cz.pos[0], 4.2, cz.pos[1]); mk.hidden = false; $('#objDist').textContent = Math.round(d) + ' m';
  let x = s.x, y = s.y; const W = innerWidth, H = innerHeight, m = 46;
  if (!s.on) { let dx = x - W / 2, dy = y - H / 2; if (s.behind) { dx = -dx; dy = -dy; } const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6)); x = W / 2 + dx * k; y = H / 2 + dy * k; mk.classList.add('edge'); } else mk.classList.remove('edge');
  mk.style.left = x + 'px'; mk.style.top = y + 'px';
}
/** Heading-up circular minimap: roads, water, buildings, districts, citizens, nearby Data Cards. */
function drawMinimap(cv) {
  const g = cv.getContext('2d'), W = cv.width, R = W / 2, p = World.player; if (!p) return;
  const scale = R / 75, yaw = World.S.yaw, t = performance.now() / 1000;
  g.save(); g.clearRect(0, 0, W, W); g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
  g.fillStyle = '#1a2638'; g.fillRect(0, 0, W, W);
  g.translate(R, R); g.rotate(yaw); g.scale(scale, scale); g.translate(-p.position.x, -p.position.z);
  g.fillStyle = '#2a3a50'; g.fillRect(BOUNDS.x0, BOUNDS.z0, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0);
  g.fillStyle = '#2f6d96'; g.fillRect(-440, 74, 800, 60); g.fillRect(82, -80, 88, 58); g.fillRect(BAY.x0, BAY.z0, 60, BAY.z1 - BAY.z0);
  HOODS.forEach((hd) => { if (hd.kind === 'park') { g.fillStyle = hd.color; g.fillRect(hd.x0, hd.z0, hd.x1 - hd.x0, hd.z1 - hd.z0); } });
  g.fillStyle = '#56627a'; ROADS_H.forEach((r) => g.fillRect(r.x0, r.z - ROAD_W / 2 - 3, r.x1 - r.x0, ROAD_W + 6)); ROADS_V.forEach((r) => g.fillRect(r.x - ROAD_W / 2 - 3, r.z0, ROAD_W + 6, r.z1 - r.z0));
  g.fillStyle = '#6b7891'; ROADS_H.forEach((r) => g.fillRect(r.x0, r.z - ROAD_W / 2, r.x1 - r.x0, ROAD_W)); ROADS_V.forEach((r) => g.fillRect(r.x - ROAD_W / 2, r.z0, ROAD_W, r.z1 - r.z0));
  g.fillStyle = '#d9d2c2'; g.beginPath(); g.arc(0, 0, 21, 0, 7); g.fill();
  DISTRICTS.forEach((d) => { g.fillStyle = '#' + new THREE.Color(d.pal[0]).getHexString(); g.globalAlpha = 0.55; g.fillRect(d.x - d.rx, d.z - d.rz, d.rx * 2, d.rz * 2); g.globalAlpha = 1; });
  g.fillStyle = '#0f1828'; (World.footprints || []).forEach(([x0, z0, x1, z1]) => g.fillRect(x0, z0, x1 - x0, z1 - z0));
  (World.cards || []).forEach((c) => { if (c.taken || Math.hypot(c.x - p.position.x, c.z - p.position.z) > 30) return; g.fillStyle = '#56b4e9'; g.save(); g.translate(c.x, c.z); g.rotate(Math.PI / 4 - yaw); g.fillRect(-1.6, -1.6, 3.2, 3.2); g.restore(); });
  const n = nextCase();
  Object.values(World.citizens).forEach((cz) => { const solved = SAVE.cases[cz.c.id], obj = n && n.id === cz.c.id;
    if (obj) { g.strokeStyle = '#ffc531'; g.lineWidth = 1.5 / scale * 1.5; g.beginPath(); g.arc(cz.pos[0], cz.pos[1], 5 + Math.sin(t * 4) * 1.5, 0, 7); g.stroke(); }
    g.fillStyle = solved ? '#ffc531' : ({ 1: '#3fd69a', 2: '#ffc531', 3: '#ff6f61' })[cz.c.difficulty]; g.beginPath(); g.arc(cz.pos[0], cz.pos[1], 3.2, 0, 7); g.fill(); g.strokeStyle = '#0e1726'; g.lineWidth = 1; g.stroke(); });
  { const rc = World.race, gates = World.raceGates || [], gr = World.raceGrid; if (gr) { g.fillStyle = '#f4f4f4'; g.fillRect(gr.x - 2, gr.z - 3, 4, 6); g.fillStyle = '#111'; g.fillRect(gr.x - 2, gr.z - 3, 2, 3); g.fillRect(gr.x, gr.z, 2, 3); }
    if (rc && rc.active) { g.strokeStyle = 'rgba(255,197,49,.55)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(gr.x, gr.z); gates.forEach(([x, z]) => g.lineTo(x, z)); g.stroke(); const t = rc.target; if (t) { g.fillStyle = '#ffc531'; g.beginPath(); g.arc(t[0], t[1], 4.5, 0, 7); g.fill(); } } }
  { const J = World.jobs, D = World.depot;
    if (J && J.mode === 'taxi') HOODS.forEach((hd) => { const s = J.surge(hd.id); if (s > 1.05) { g.fillStyle = `rgba(255,111,97,${Math.min(0.42, (s - 1) * 0.3)})`; g.fillRect(hd.x0, hd.z0, hd.x1 - hd.x0, hd.z1 - hd.z0); } });
    if (D) { g.fillStyle = '#ff9f43'; g.fillRect(D.x - 3, D.z - 3, 6, 6); }
    (World.ramps || []).forEach((r, i) => { if ((SAVE.stunts || []).includes(i)) return; g.save(); g.translate(r.x, r.z); g.rotate(-r.yaw); g.fillStyle = '#ffc531'; g.beginPath(); g.moveTo(0, r.len + 3); g.lineTo(-3, -1); g.lineTo(3, -1); g.closePath(); g.fill(); g.restore(); });
    { const se = World.streetEv; if (se) { g.fillStyle = '#ff9f43'; g.beginPath(); g.arc(se.spot.x, se.spot.z, 4.5 + Math.sin(t * 5), 0, 7); g.fill(); } }
    { const MS = World.missions; if (MS?.gps?.length > 1) { g.strokeStyle = '#ffc531'; g.lineWidth = 3.4; g.lineJoin = 'round'; g.beginPath(); g.moveTo(MS.gps[0][0], MS.gps[0][1]); MS.gps.forEach((q) => g.lineTo(q[0], q[1])); g.stroke(); }
      const mp = MS?.pointer(); if (mp) { g.fillStyle = MS.stage?.type === 'chase' || MS.stage?.type === 'tail' ? '#ff3344' : '#ffc531'; g.beginPath(); g.arc(mp[0], mp[1], 5 + Math.sin(t * 6), 0, 7); g.fill(); }
      MS?.drivers?.forEach((d) => { g.fillStyle = MS.stage?.type === 'escape' ? '#111' : '#ff3344'; g.beginPath(); g.arc(d.x, d.z, 3.6, 0, 7); g.fill(); });
      if (!MS?.m && nextMission()) { g.fillStyle = '#ffc531'; g.beginPath(); g.arc(13, -2.5, 5, 0, 7); g.fill(); } }
    const PS = World.pursuit;
    if (PS) { PS.cameras.forEach((c) => { g.fillStyle = '#ffc531'; g.fillRect(c.x - 1.6, c.z - 1.6, 3.2, 3.2); });
      if (PS.gps.length > 1) { g.strokeStyle = '#ff6f61'; g.lineWidth = 3.2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(PS.gps[0][0], PS.gps[0][1]); PS.gps.forEach((q) => g.lineTo(q[0], q[1])); g.stroke(); }
      if (PS.next) { const [x, z] = PS.next.at, [dx, dz] = PS.next.dir; g.strokeStyle = '#ffc531'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, z); g.lineTo(x + dx * 14, z + dz * 14); g.stroke(); g.fillStyle = '#ffc531'; g.beginPath(); g.moveTo(x + dx * 18, z + dz * 18); g.lineTo(x + dx * 12 - dz * 4, z + dz * 12 + dx * 4); g.lineTo(x + dx * 12 + dz * 4, z + dz * 12 - dx * 4); g.closePath(); g.fill(); }
      if (PS.suspect) { g.fillStyle = '#ff3344'; g.beginPath(); g.arc(PS.suspect.x, PS.suspect.z, 4.5 + Math.sin(t * 8) * 1.2, 0, 7); g.fill(); }
      PS.cops.forEach((c) => { g.fillStyle = Math.floor(t * 6) % 2 ? '#2b6cff' : '#ff3344'; g.beginPath(); g.arc(c.x, c.z, 4, 0, 7); g.fill(); }); }
    if (J && J.gps.length > 1) { g.strokeStyle = '#c77dff'; g.lineWidth = 3.2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(J.gps[0][0], J.gps[0][1]); J.gps.forEach((q) => g.lineTo(q[0], q[1])); g.stroke(); }
    const tg = J?.target(); if (tg) { g.fillStyle = J.phase === 'pickup' ? '#ffc531' : '#3fd69a'; g.beginPath(); g.arc(tg[0], tg[1], 4.5 + Math.sin(t * 4), 0, 7); g.fill(); }
    if (J && J.mode === 'courier') J.stops.forEach((s) => { if (s.done) return; g.fillStyle = '#62b2f5'; g.beginPath(); g.arc(s.at[0], s.at[1], 5, 0, 7); g.fill(); g.save(); g.translate(s.at[0], s.at[1]); g.rotate(-yaw); g.fillStyle = '#10151f'; g.font = `800 ${7}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.id, 0, 0.5); g.restore(); }); }
  (World.carSpots || []).forEach((c) => { if (c.driving) return; g.save(); g.translate(c.x, c.z); g.rotate(-c.yaw); g.fillStyle = '#62b2f5'; g.fillRect(-c.w / 2 - 0.3, -c.l / 2 - 0.3, c.w + 0.6, c.l + 0.6); g.restore(); });
  g.restore();
  // objective off the edge: arrow on the rim
  if (n) { const cz = World.citizens[n.id], dx = cz.pos[0] - p.position.x, dz = cz.pos[1] - p.position.z; if (Math.hypot(dx, dz) * scale > R - 8) { const sx = dx * Math.cos(yaw) - dz * Math.sin(yaw), sy = dx * Math.sin(yaw) + dz * Math.cos(yaw), a = Math.atan2(sy, sx); g.save(); g.translate(R + Math.cos(a) * (R - 12), R + Math.sin(a) * (R - 12)); g.rotate(a); g.fillStyle = '#ffc531'; g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, -7); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore(); } }
  // north marker and player
  const na = -Math.PI / 2 + yaw; g.fillStyle = '#e8edf4'; g.font = '700 22px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', R + Math.cos(na) * (R - 16), R + Math.sin(na) * (R - 16));
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(R, R - 11); g.lineTo(R + 8, R + 9); g.lineTo(R, R + 4); g.lineTo(R - 8, R + 9); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 3; g.beginPath(); g.arc(R, R, R - 1.5, 0, 7); g.stroke();
}

/* ---- Datapolis Grand Prix (World.race, src/world/race.ts) ---- */
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const fmtLap = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
function setupRace(coarse) {
  const rc = World.race; if (!rc) return;
  SAVE.race = SAVE.race || { best: null, runs: [] }; if (SAVE.race.best) rc.best = SAVE.race.best;
  rc.onFinish = (r, isBest, prev) => {
    SAVE.race.runs = [...(SAVE.race.runs || []), { t: r.time, kind: r.kind, d: todayKey(), p: r.place }].slice(-40);
    if (r.place === 1) SAVE.race.wins = (SAVE.race.wins || 0) + 1; if (r.place && r.place <= 3) SAVE.race.podiums = (SAVE.race.podiums || 0) + 1;
    if (isBest) SAVE.race.best = r; persist();
    pay(([250, 150, 100, 50][(r.place || 4) - 1] ?? 50) + (isBest && SAVE.race.runs.length > 1 ? 100 : 0), 'race', `Grand Prix · ${r.place ? ordinal(r.place) : 'finished'}${isBest && SAVE.race.runs.length > 1 ? ' · personal best' : ''}`);
    setTimeout(() => showRaceResult(r, isBest, prev), 900);
  };
  const hud = $('#raceHud'), cnt = $('#raceCount'), pr = $('#racePrompt'), btn = $('#raceBtn'); let lastMsg = '';
  World.frameHooks.push(() => {
    const st = rc.state, on = OV.hidden;
    hud.hidden = !(on && (st === 'countdown' || st === 'running')); document.body.classList.toggle('racing', !hud.hidden);
    if (st === 'countdown') { cnt.hidden = !on; cnt.textContent = String(Math.max(1, Math.ceil(rc.countdown))); $('#raceTime').textContent = fmtLap(0); }
    else if (st === 'running' && rc.t < 0.8) { cnt.hidden = !on; cnt.textContent = 'GO!'; } else cnt.hidden = true;
    if (st === 'running') {
      $('#racePos').textContent = `${ordinal(rc.place)} / ${rc.rivals.length + 1}`;
      $('#raceTime').textContent = fmtLap(rc.t); $('#raceCp').textContent = `Checkpoint ${rc.next} / ${World.raceGates.length}`;
      const d = rc.delta, el = $('#raceDelta'); el.textContent = d == null ? '' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2) + ' s'; el.className = d == null ? '' : d > 0 ? 'up' : 'down';
    }
    const can = on && World.raceCanStart; pr.hidden = !can;
    if (can) $('#raceWhat').textContent = `Race three rivals · one lap · traffic on${rc.best ? ' · your best ' + fmtLap(rc.best.time) : ''}`;
    if (coarse) { btn.hidden = !(on && (can || rc.active)); btn.textContent = rc.active ? 'Restart' : 'Race'; }
    if (rc.message && rc.message !== lastMsg) { lastMsg = rc.message; toast(rc.message); } else if (!rc.message) lastMsg = '';
  });
  btn.onclick = () => World.raceStart();
}
function showRaceResult(r, isBest, prev) {
  const rc = World.race, runs = (SAVE.race.runs || []).map((x) => x.t), n = runs.length, mean = DS.mean(runs), sd = n > 1 ? Math.sqrt(runs.reduce((a, t) => a + (t - mean) ** 2, 0) / (n - 1)) : 0;
  const best = SAVE.race.best, ref = isBest ? prev : best, top = Math.max(...r.samples.map((s) => s[4])) * 3.6, avg = (r.dist / r.time) * 3.6;
  // distance along the lap for each telemetry sample
  const trace = (lap) => { let d = 0; return lap.samples.map((s, i) => { if (i) d += Math.hypot(s[1] - lap.samples[i - 1][1], s[2] - lap.samples[i - 1][2]); return [d, s[4] * 3.6]; }); };
  const T = trace(r), B = ref ? trace(ref) : null, maxD = Math.max(T[T.length - 1][0], B ? B[B.length - 1][0] : 0), maxV = Math.max(...T.map((p) => p[1]), ...(B ? B.map((p) => p[1]) : [0]));
  const plotBox = h('div', { class: 'card' });
  const gates = World.raceGates.length, rows = r.splits.map((t, i) => { const b = ref ? ref.splits[i] : null, d = b != null ? t - b : null; return h('tr', {}, h('td', {}, i === gates - 1 ? 'Finish' : `Checkpoint ${i + 1}`), h('td', {}, fmtLap(t)), h('td', {}, b != null ? fmtLap(b) : '–'), h('td', { class: d == null ? '' : d > 0 ? 'up' : 'down' }, d == null ? '' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2))); });
  const spread = n >= 3
    ? `Across your ${n} laps the average is <b>${mean.toFixed(2)} s</b> and the standard deviation is <b>${sd.toFixed(2)} s</b>. If your lap times are roughly bell-shaped, about two in three laps land between ${(mean - sd).toFixed(1)} and ${(mean + sd).toFixed(1)} s. Your best is ${sd > 0 ? ((mean - best.time) / sd).toFixed(1) + ' standard deviations' : 'just'} below your average.`
    : `Drive ${3 - n} more lap${3 - n === 1 ? '' : 's'} to see your average and how much your times spread.`;
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'raceT' },
    h('div', { class: 'case-no' }, `DATAPOLIS GRAND PRIX · RACE${SAVE.race.wins ? ` · ${SAVE.race.wins} win${SAVE.race.wins === 1 ? '' : 's'}` : ''}`),
    h('h1', { id: 'raceT' }, r.place ? `${ordinal(r.place)} · ` : '', fmtLap(r.time), ' ', isBest ? h('span', { class: 'pill free' }, n > 1 ? 'New personal best' : 'First lap') : h('span', { class: 'pill soon' }, `+${(r.time - best.time).toFixed(2)} s on your best`)),
    h('div', { class: 'race-grid' }, stat('Vehicle', World.carName || r.kind), stat('Distance', r.dist + ' m'), stat('Average speed', Math.round(avg) + ' km/h'), stat('Top speed', Math.round(top) + ' km/h')),
    r.standings ? h('div', { class: 'eyebrow' }, 'Result') : '',
    r.standings ? h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Pos'), h('th', { style: 'text-align:left' }, 'Driver'), h('th', {}, 'Car'), h('th', {}, 'Time'), h('th', {}, 'Gap'))),
      h('tbody', {}, r.standings.map((x, i) => h('tr', { class: x.you ? 'you' : '' }, h('td', {}, ordinal(i + 1)), h('td', { style: 'text-align:left' }, x.name), h('td', {}, x.kind), h('td', {}, fmtLap(x.time)), h('td', {}, i ? '+' + (x.time - r.standings[0].time).toFixed(2) : ''))))) : '',
    h('div', { class: 'eyebrow' }, 'Speed through the lap'), plotBox,
    h('div', { class: 'eyebrow' }, 'Split times'), h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'This lap'), h('th', {}, isBest ? 'Previous best' : 'Best'), h('th', {}, 'Δ'))), h('tbody', {}, rows)),
    h('div', { class: 'eyebrow' }, 'Your laps as data'), note('', spread),
    h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', id: 'raceAgain', onclick: () => { closeOverlay(); World.raceStart(); } }, 'Race again'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', id: 'raceClose', onclick: closeOverlay }, 'Drive on')));
  openOverlay(m, true);
  const plot = Plot(plotBox, { height: 190, x: [0, maxD], y: [0, Math.ceil(maxV / 20) * 20 + 10], xlabel: 'Distance into the lap (m)', ylabel: 'Speed (km/h)', xfmt: (v) => Math.round(v), yfmt: (v) => Math.round(v) });
  plot.draw((p) => { if (B) p.line(B.map((q) => q[0]), B.map((q) => q[1]), COL.muted, 1.6, [5, 4]); p.line(T.map((q) => q[0]), T.map((q) => q[1]), COL.signal, 2.4); });
  plotBox.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${COL.signal}` }), 'this lap'), B ? h('span', {}, h('i', { style: `background:${COL.muted}` }), isBest ? 'your previous best' : 'your best lap') : ''));
}

/* ---- Surf Park (World.surf, src/world/surf.ts and surfphys.ts) ---- */
const fmtU = (v) => Math.round(v).toLocaleString('en-GB');
const SURF_MEDALS = [['Gold', 18], ['Silver', 20.5], ['Bronze', 25]];
const surfMedal = (t) => (SURF_MEDALS.find(([, lim]) => t <= lim) || [null])[0];
const SURF_LESSONS = {
  start: () => ({ k: 'Surf School · 1 of 6', t: 'Wish direction', b: 'W, A, S and D choose a <b>wish direction</b> relative to where you look; the engine then pushes you towards it. Walk off the platform. The key at the bottom of the screen is the one that presses you into the ramp below you: <b>hold it before you land</b>. Assist (G) aims the camera for you; turn it off to aim with the mouse, as in Counter-Strike.' }),
  ramp: (l) => ({ k: 'Surf School · 2 of 6', t: 'The 0.7 rule', b: `This face is ${l.deg.toFixed(0)}° steep: its normal has height <code>n.y = ${l.ny.toFixed(2)}</code>. The engine only calls a surface ground if <code>n.y &gt; 0.7</code> (flatter than 45.6°). So on a surf ramp you are, physically, <b>in the air</b>: no friction and no jumping, and gravity slides you along the face. Holding the key into the face is an air push that stops you sliding off.` }),
  clip: (l) => ({ k: 'Surf School · 3 of 6', t: 'Landing: ClipVelocity', b: `You touched down at ${fmtU(l.before)} u/s and kept ${fmtU(l.after)} u/s (${Math.round((l.after / l.before) * 100)}%). Hitting a surface removes only the part of your velocity that points into it: <code>v ← v − n (v · n)</code>. A glancing landing, lined up with the ramp, keeps almost everything; that is why surfers land as smoothly as they can.` }),
  switch: (l) => ({ k: 'Surf School · 4 of 6', t: 'Switch sides', b: `The ramp under you now faces the other way, so the key flipped to <b>${l.key}</b>. Pressing into a face is a 30 u/s air push (AirAccelerate caps the wish speed at 30 in the air), and only the key towards the ramp does it.` }),
  booster: () => ({ k: 'Surf School · 5 of 6', t: 'Booster: trigger_push', b: 'Inside the orange box the map adds velocity every tick you are in it: forward up to 2,830 u/s and a lift upwards. Maps use boosters to launch a stage at speed. Ride the big ramp below you to the finish.' }),
  cap: (l) => ({ k: 'Surf School · 6 of 6', t: 'sv_maxvelocity is per axis', b: `Your speed along the x axis just hit the limit of 3,500 u/s, yet you are doing <b>${fmtU(l.total)} u/s</b>. The engine clamps <i>each axis</i> separately, so moving diagonally lets the total pass the limit: up to √2 × 3,500 ≈ 4,950 u/s on the flat, and √3 × 3,500 ≈ 6,060 u/s if you are falling too.` }),
};
function setupSurf(coarse) {
  const sp = World.surf; if (!sp) return;
  SAVE.surf = SAVE.surf || { best: null, runs: [], lessons: [], lens: true }; if (SAVE.surf.best) sp.best = SAVE.surf.best;
  const hud = $('#surfHud'), pr = $('#surfPrompt'), key = $('#surfKey'), lens = $('#surfLens'), les = $('#surfLesson'), btns = $('#surfBtns'), cv = $('#surfLensCv'), g = cv.getContext('2d');
  let lessonT = 0, lensAcc = 0;
  sp.onLesson = (l) => {
    if (SAVE.surf.lessons.includes(l.id) && l.id !== 'start') return;
    const c = SURF_LESSONS[l.id](l); $('#surfLessonK').textContent = c.k; $('#surfLessonT').textContent = c.t; $('#surfLessonB').innerHTML = c.b;
    les.hidden = false; les.style.animation = 'none'; void les.offsetWidth; les.style.animation = ''; lessonT = l.id === 'start' ? 16 : 13;
    if (!SAVE.surf.lessons.includes(l.id)) { SAVE.surf.lessons.push(l.id); persist(); }
  };
  sp.onFinish = (r, isBest, prev) => {
    SAVE.surf.runs = [...(SAVE.surf.runs || []), { t: r.time, d: todayKey(), a: r.assist }].slice(-40); if (isBest) SAVE.surf.best = r; persist();
    { const md = surfMedal(r.time); pay(md === 'Gold' ? 150 : md === 'Silver' ? 100 : md === 'Bronze' ? 60 : 30, 'surf', `Surf Park · ${md ? md + ' medal' : 'run finished'}`); }
    setTimeout(() => showSurfResult(r, isBest, prev), 700);
  };
  World.frameHooks.push((dt) => {
    const on = OV.hidden, act = sp.active; document.body.classList.toggle('surfing', act);
    pr.hidden = !(on && World.nearPortal); if (coarse && !pr.hidden) { $('#talk').hidden = false; $('#talk').textContent = 'Surf'; }
    if (!pr.hidden) $('#surfWhat').textContent = sp.best ? `Ride the ramps above Tech Park · your best ${fmtLap(sp.best.time)}` : 'Ride the ramps above Tech Park · 3 stages';
    hud.hidden = !(on && act); key.hidden = hud.hidden || sp.state === 'done'; lens.hidden = hud.hidden || !SAVE.surf.lens; btns.hidden = !(coarse && act && on);
    if (lessonT > 0) { lessonT -= dt; if (lessonT <= 0 || !act) les.hidden = true; } if (!act) les.hidden = true;
    if (!act || !on) return;
    const st = sp.state, names = sp.course.stages;
    $('#surfStage').textContent = st === 'done' ? 'Surf Park · finished' : `Surf Park · stage ${Math.min(sp.stage + 1, 3)} of 3 · ${names[Math.min(sp.stage, 2)]}${sp.assist ? '' : ' · assist off'}`;
    $('#surfTime').textContent = fmtLap(sp.t);
    const u = sp.speedU, sv = $('#surfSpeed'); sv.textContent = fmtU(u) + ' u/s'; sv.classList.toggle('capped', sp.s.clamped[0] || sp.s.clamped[2]);
    $('#surfBest').textContent = sp.best ? 'best ' + fmtLap(sp.best.time) : `${(u * 0.0254 * 3.6).toFixed(0)} km/h`;
    const k = sp.key; key.classList.toggle('idle', !k);
    $('#surfKeyK').textContent = k || (sp.s.grounded ? 'W' : '–');
    $('#surfKeyT').textContent = k ? `Hold ${k}: press into the ramp` : sp.s.grounded ? (st === 'ready' ? 'Walk off the edge' : 'Walk') : sp.s.boosting ? 'Boosting…' : 'Let go: you are flying';
    if (sp.message) { toast(sp.message); sp.message = ''; }
    if ((lensAcc += dt) > 0.08 && !lens.hidden) { lensAcc = 0; drawSurfLens(g, cv, sp); }
  });
  $('#surfCp').onclick = () => World.surfRespawn(); $('#surfOut').onclick = () => leaveSurf();
}
async function enterSurf() {
  const fade = $('#fade'), slow = !World.S.reduceMotion; fade.classList.add('on'); if (slow) await new Promise((r) => setTimeout(r, 350));
  World.surfEnter(); if (slow) await new Promise((r) => setTimeout(r, 150)); fade.classList.remove('on');
}
async function leaveSurf() {
  const fade = $('#fade'), slow = !World.S.reduceMotion; fade.classList.add('on'); if (slow) await new Promise((r) => setTimeout(r, 300));
  World.surfLeave(); if (slow) await new Promise((r) => setTimeout(r, 120)); fade.classList.remove('on'); toast('Back in Tech Park');
}
/** The physics lens: your velocity and wish direction seen from above (the view's forward is up), and the numbers behind them. */
function drawSurfLens(g, cv, sp) {
  const s = sp.s, U = 0.0254, W = cv.width, H = cv.height, cx = W * 0.3, cy = H * 0.55, yaw = sp.aimYaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const scr = (x, z) => [x * rx + z * rz, -(x * fx + z * fz)];
  g.clearRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 110, 0, 7); g.stroke(); g.beginPath(); g.moveTo(cx, cy - 120); g.lineTo(cx, cy + 120); g.moveTo(cx - 120, cy); g.lineTo(cx + 120, cy); g.stroke();
  const arrow = (dx, dy, col, w) => { const l = Math.hypot(dx, dy); if (l < 2) return; g.strokeStyle = g.fillStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + dx, cy + dy); g.stroke(); const a = Math.atan2(dy, dx); g.beginPath(); g.moveTo(cx + dx, cy + dy); g.lineTo(cx + dx - 16 * Math.cos(a - 0.45), cy + dy - 16 * Math.sin(a - 0.45)); g.lineTo(cx + dx - 16 * Math.cos(a + 0.45), cy + dy - 16 * Math.sin(a + 0.45)); g.closePath(); g.fill(); };
  const hv = Math.hypot(s.v.x, s.v.z), vl = Math.min(110, (hv / U) / 32);
  if (s.contact && s.onRamp) { const n = s.contact.n, [a, b] = scr(n.x, n.z), l = Math.hypot(a, b) || 1; arrow((a / l) * 60, (b / l) * 60, '#2ec4b6', 3); }
  if (hv > 0.05) { const [a, b] = scr(s.v.x / hv, s.v.z / hv); arrow(a * vl, b * vl, '#56b4e9', 6); }
  const wl = Math.hypot(s.wish.x, s.wish.z); if (wl > 0.1) { const [a, b] = scr(s.wish.x, s.wish.z); arrow(a * 70, b * 70, '#ffc531', 5); }
  // per-axis bars against the 3,500 u/s cap
  const bx = W * 0.66, bw = W * 0.3, bar = (y, v, lab) => { g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(bx, y, bw, 22); g.fillStyle = v >= 3499 ? '#ff9f43' : '#56b4e9'; g.fillRect(bx, y, bw * Math.min(1, v / 3500), 22); g.fillStyle = '#c9d3e0'; g.font = '600 20px ui-monospace, monospace'; g.fillText(lab, bx, y - 6); };
  bar(70, Math.abs(s.v.x) / U, '|vx|'); bar(140, Math.abs(s.v.z) / U, '|vz|'); g.fillStyle = '#8a94a6'; g.font = '18px ui-monospace, monospace'; g.fillText('cap 3,500', bx, 196);
  const vw = (s.v.x * s.wish.x + s.v.z * s.wish.z) / U, surf = s.contact ? s.contact.n.y : null;
  $('#surfLensTxt').innerHTML = `<span style="color:#56b4e9">■</span> velocity <b>${fmtU(s.speed() / U)}</b> u/s\n<span style="color:#ffc531">■</span> wish · v · wish = <b>${wl > 0.1 ? fmtU(vw) : '–'}</b>${wl > 0.1 ? (vw >= 30 ? ' ≥ 30: no push' : ' < 30: push') : ''}\n<span style="color:#2ec4b6">■</span> ${surf == null ? 'in the air' : surf > 0.7 ? `ground: n.y ${surf.toFixed(2)} > 0.7` : `ramp: n.y ${surf.toFixed(2)} < 0.7 → air`}`;
}
function showSurfResult(r, isBest, prev) {
  const runs = (SAVE.surf.runs || []).map((x) => x.t), n = runs.length, best = SAVE.surf.best, ref = isBest ? prev : best, medal = surfMedal(r.time);
  const kept = r.landings.filter((l) => l.before > 300).map((l) => l.after / l.before), avgKept = kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 1, worst = kept.length ? Math.min(...kept) : 1;
  const names = ['Checkpoint 1', 'Checkpoint 2', 'Finish'], rows = r.splits.map((t, i) => { const b = ref ? ref.splits[i] : null, d = b != null ? t - b : null; return h('tr', {}, h('td', {}, names[i] || ''), h('td', {}, fmtLap(t)), h('td', {}, b != null ? fmtLap(b) : '–'), h('td', { class: d == null ? '' : d > 0 ? 'up' : 'down' }, d == null ? '' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2))); });
  const faces = World.surf.course.solids.filter((q) => q.kind === 'ramp').flatMap((q) => q.planes.slice(0, 2).map((pl) => pl.n.y)), nyLo = Math.min(...faces), nyHi = Math.max(...faces);
  const plotBox = h('div', { class: 'card' });
  const card = (t, html) => h('div', { class: 'card' }, h('h3', {}, t), h('p', { html }));
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'surfT' },
    h('div', { class: 'case-no' }, `SURF PARK · RUN ${n}${r.assist ? '' : ' · NO ASSIST'}`),
    h('h1', { id: 'surfT' }, fmtLap(r.time), ' ', medal ? h('span', { class: 'pill free' }, medal) : '', ' ', isBest ? h('span', { class: 'pill free' }, n > 1 ? 'New personal best' : 'First run') : h('span', { class: 'pill soon' }, `+${(r.time - best.time).toFixed(2)} s on your best`)),
    h('div', { class: 'race-grid' }, stat('Top speed', fmtU(r.top) + ' u/s'), stat('In km/h', Math.round(r.top * 0.0254 * 3.6)), stat('Speed kept on landing', Math.round(avgKept * 100) + '%'), stat('Respawns', r.respawns)),
    h('div', { class: 'eyebrow' }, 'Speed through the run'), plotBox,
    h('div', { class: 'eyebrow' }, 'What the maths did on this run'),
    h('div', { class: 'surf-math' },
      card('The 0.7 rule', `Every ramp face here has a normal with <code>n.y</code> between ${nyLo.toFixed(2)} and ${nyHi.toFixed(2)}, below the 0.7 that counts as ground. So you rode the whole course <b>in the air</b>: no friction ever slowed you, and only gravity and your air pushes changed your speed.`),
      card('ClipVelocity', `You touched a ramp ${kept.length} time${kept.length === 1 ? '' : 's'} at speed and kept <b>${Math.round(avgKept * 100)}%</b> of your speed on average (worst ${Math.round(worst * 100)}%). Each touch removes the component into the surface, <code>v · n</code>: line up with the ramp and you lose almost nothing.`),
      card('The 30 u/s air budget', `AirAccelerate only adds speed while <code>v · wish &lt; 30</code> u/s. Holding the key into a ramp keeps that dot product low, so the push never stops and holds you on the face. ${r.airGain > 30 ? `In open air you also gained ${fmtU(r.airGain)} u/s by strafing.` : 'With assist off, turning the mouse as you strafe in open air builds speed the same way.'}`),
      card('sv_maxvelocity, per axis', `Your speed along one axis peaked at <b>${fmtU(r.axisTop)}</b> u/s (the cap is 3,500), but your top speed was <b>${fmtU(r.top)}</b> u/s. The clamp works on x, y and z separately, so a diagonal can reach √2 × 3,500 ≈ 4,950 u/s. It is the gap between the L∞ norm (the biggest component) and the L2 norm (the length).`)),
    h('div', { class: 'eyebrow' }, 'Split times'), h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'This run'), h('th', {}, isBest ? 'Previous best' : 'Best'), h('th', {}, 'Δ'))), h('tbody', {}, rows)),
    note('', `Medals: gold under ${SURF_MEDALS[0][1]} s, silver under ${SURF_MEDALS[1][1]} s, bronze under ${SURF_MEDALS[2][1]} s. ${r.assist ? 'Try it with assist off (G) to aim with the mouse yourself.' : 'You did this without assist. Respect.'}`),
    h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', id: 'surfAgain', onclick: () => { closeOverlay(); World.surfRestart(); } }, 'Surf again'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', id: 'surfStay', onclick: closeOverlay }, 'Look around'), h('button', { class: 'btn', type: 'button', id: 'surfHome', onclick: () => { closeOverlay(); leaveSurf(); } }, 'Back to the city')));
  openOverlay(m, true);
  const S = r.samples, maxT = Math.max(r.time, ref ? ref.time : 0), maxV = Math.max(4000, ...S.map((q) => q[1]));
  const plot = Plot(plotBox, { height: 200, x: [0, Math.ceil(maxT)], y: [0, Math.ceil(maxV / 500) * 500], xlabel: 'Time into the run (s)', ylabel: 'Speed (u/s)', xfmt: (v) => Math.round(v), yfmt: (v) => fmtU(v) });
  plot.draw((p) => {
    p.line([0, maxT], [3500, 3500], '#ff9f43', 1.4, [6, 4]); p.text('sv_maxvelocity 3,500 (per axis)', p.sx(0.4), p.sy(3500) - 9, '#ff9f43', 'left', '600 11px "Public Sans", sans-serif');
    r.splits.slice(0, -1).forEach((t) => p.vline(t, COL.muted, ''));
    if (ref) p.line(ref.samples.map((q) => q[0]), ref.samples.map((q) => q[1]), COL.muted, 1.6, [5, 4]);
    p.line(S.map((q) => q[0]), S.map((q) => Math.max(q[2], q[3])), '#56b4e9', 1.6); p.line(S.map((q) => q[0]), S.map((q) => q[1]), '#2ec4b6', 2.6);
  });
  plotBox.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:#2ec4b6' }), 'speed'), h('span', {}, h('i', { style: 'background:#56b4e9' }), 'largest axis, max(|vx|, |vz|)'), ref ? h('span', {}, h('i', { style: `background:${COL.muted}` }), isBest ? 'previous best' : 'your best') : ''));
}

/* ---- Wallet: cash earned from cases, races, the Surf Park, Data Cards and side jobs ---- */
const CASH_SOURCES = { case: 'Cases', race: 'Grand Prix', surf: 'Surf Park', find: 'Data Cards', taxi: 'Taxi fares', courier: 'Courier runs', chase: 'Police chases', fine: 'Fines', shop: 'Shopping', invest: 'Trading (cash in and out)', street: 'Street questions', stunt: 'Stunt jumps', combo: 'Driving combos', story: 'Story missions', emergency: 'City emergencies', start: 'Starting money' };
const fmtCash = (n) => 'D$ ' + Math.round(n).toLocaleString('en-GB');
function wallet() { if (SAVE.cash == null) { SAVE.cash = 200; SAVE.ledger = [{ t: Date.now(), src: 'start', label: 'Welcome to Datapolis', amt: 200 }]; } return SAVE; }
/** Money in: saved with progress, logged in the ledger, shown as a pop-up by the cash counter. */
function pay(amt, src, label) {
  wallet(); amt = Math.round(amt); if (amt < 0) amt = -Math.min(-amt, Math.max(0, Math.round(SAVE.cash))); // fines never take you below zero
  if (!amt) return; SAVE.cash += amt;
  SAVE.ledger = [...(SAVE.ledger || []), { t: Date.now(), src, label, amt }].slice(-300); persist(); updateCash();
  World.audio?.cash?.();
  const pop = h('div', { class: 'cash-pop' + (amt < 0 ? ' neg' : '') }, (amt > 0 ? '+' : '−') + fmtCash(Math.abs(amt)).replace('D$ ', 'D$ '), h('span', {}, label)); $('#cashPops').append(pop); setTimeout(() => pop.remove(), 2600);
}
function updateCash() { wallet(); $('#cashNum').textContent = Math.round(SAVE.cash).toLocaleString('en-GB'); }
function showWallet() {
  wallet(); const L = SAVE.ledger || [], by = {}; L.forEach((e) => (by[e.src] = (by[e.src] || 0) + e.amt));
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...rows.map((r) => Math.abs(r[1])));
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'walletT' },
    h('div', { class: 'case-no' }, 'WALLET'), h('h1', { id: 'walletT' }, fmtCash(SAVE.cash)),
    h('p', { class: 'sub' }, 'Earn from cases (more for a better score), races, the Surf Park, Data Cards, stunt jumps, street questions and side jobs: taxi fares (T in a taxi), courier runs (T at the depot on Harbour Road) and police patrol (T in the police car). Spend it on engine tuning, outfits and an Old Town apartment, or invest it on the trading floor at the Stock Exchange.'),
    h('div', { class: 'eyebrow' }, 'Where your money came from'),
    h('div', { class: 'bars' }, rows.map(([k, v]) => h('div', { class: 'bar-row' }, h('span', { class: 'l' }, CASH_SOURCES[k] || k), h('span', { class: 'b' + (v < 0 ? ' neg' : '') }, h('i', { style: `width:${(Math.abs(v) / max) * 100}%` })), h('span', { class: 'v' }, fmtCash(v))))),
    h('div', { class: 'eyebrow' }, 'Recent'), h('table', { class: 'race-tbl' }, h('tbody', {}, L.slice(-8).reverse().map((e) => h('tr', {}, h('td', {}, e.label), h('td', {}, CASH_SOURCES[e.src] || e.src), h('td', {}, fmtCash(e.amt)))))),
    h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Back to the city')));
  openOverlay(m, true);
}

/* ---- Side jobs (World.jobs, src/world/jobs.ts) ---- */
const fmtM = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m');
const fmtClock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function setupJobs(coarse) {
  const J = World.jobs; if (!J) return;
  SAVE.jobs = SAVE.jobs || { rides: [], shifts: [], runs: [] };
  let rides = []; // this shift's rides, for the shift report
  const hud = $('#jobHud'), pr = $('#jobPrompt'), btn = $('#jobBtn');
  J.onRide = (r) => {
    rides.push(r); pay(r.paid, 'taxi', `Fare: ${r.offer.from} → ${r.offer.to}${r.tip ? ` · tip D$ ${r.tip}` : ''}`);
    SAVE.jobs.rides = [...SAVE.jobs.rides, { d: todayKey(), paid: r.paid, pm: +r.perMin.toFixed(2), best: +r.best.perMin.toFixed(2), surge: r.offer.surge }].slice(-200); persist();
    if (r.bumps) toast(`${r.offer.name} felt ${r.bumps} bump${r.bumps > 1 ? 's' : ''}${r.tip ? '' : ': no tip'}.`);
  };
  J.onShift = (s) => { SAVE.jobs.shifts = [...SAVE.jobs.shifts, { d: todayKey(), ...s }].slice(-50); persist(); const R = rides; rides = []; setTimeout(() => showShift(s, R), 400); };
  J.onCourier = (r) => {
    pay(r.paid, 'courier', `Courier run · ${r.delivered}/5 parcels${r.bonus ? ` · time bonus D$ ${r.bonus}` : ''}`);
    SAVE.jobs.runs = [...SAVE.jobs.runs, { d: todayKey(), yours: Math.round(r.yourLen), best: Math.round(r.best.len), nn: Math.round(r.nn.len), t: Math.round(r.time) }].slice(-50); persist();
    setTimeout(() => showCourier(r), 900);
  };
  const offerEl = (o, i) => h('button', { class: 'offer', type: 'button', onclick: () => World.jobChoose(i) },
    h('span', { class: 'k' }, String(i + 1)), h('span', { class: 'o-main' }, h('b', {}, `${o.from} → ${o.to}`), h('span', {}, `Trip ${fmtM(o.tripLen)} · pickup ${fmtM(o.pickLen)} · ≈ ${o.mins.toFixed(1)} min`)),
    h('span', { class: 'o-pay' }, h('b', {}, fmtCash(o.fare)), o.surge > 1 ? h('span', { class: 'surge' }, `×${o.surge.toFixed(1)} surge`) : h('span', {}, 'no surge')));
  let lastKey = '', firstShift = !SAVE.jobs.shifts.length, firstRun = !SAVE.jobs.runs.length;
  World.frameHooks.push(() => {
    const car = World.driving, on = OV.hidden && J.mode !== 'off', raceOn = World.race?.active;
    // prompts: in a taxi, or stopped in the depot bay
    const police = car && World.carKind === 'police', P = World.pursuit, patrolling = !!P?.patrol;
    const canTaxi = OV.hidden && !on && !raceOn && car && World.carKind === 'taxi', canCourier = OV.hidden && !on && !raceOn && !police && J.canCourier(car ? World.drivingCar : null);
    const canPatrol = OV.hidden && !on && !raceOn && police && !patrolling;
    pr.hidden = !(canTaxi || canCourier || canPatrol);
    if (canPatrol) { $('#jobWho').textContent = 'Go on patrol'; $('#jobWhat').textContent = 'Chase fraud suspects · learn how they drive'; }
    else if (canCourier) { $('#jobWho').textContent = 'Start a courier run'; $('#jobWhat').textContent = 'Five parcels, five addresses, against the clock'; }
    else if (canTaxi) { $('#jobWho').textContent = 'Go on duty'; $('#jobWhat').textContent = 'Taxi fares · pick the rides that pay best per minute'; }
    if (coarse) { btn.hidden = !(canTaxi || canCourier || canPatrol || on || patrolling); btn.textContent = on ? (J.mode === 'taxi' ? 'Off duty' : 'Quit run') : patrolling ? 'Off patrol' : canPatrol ? 'Patrol' : canCourier ? 'Start run' : 'On duty'; }
    hud.hidden = !on; if (J.message) { toast(J.message); J.message = ''; }
    if (!on) { lastKey = ''; return; }
    let key = J.mode + J.phase + (J.ride?.id || '') + J.offers.map((o) => o.id).join();
    if (J.mode === 'taxi') {
      $('#jobK').textContent = `Taxi · on duty · ${J.shift.rides} ride${J.shift.rides === 1 ? '' : 's'} · ${fmtCash(J.shift.earned)}`;
      if (J.phase === 'offers') {
        if (key !== lastKey) { $('#jobBody').replaceChildren(h('div', { class: 'jt' }, 'Choose a fare'), ...J.offers.map(offerEl)); }
        $('#jobFoot').textContent = `New offers in ${Math.ceil(J.offersT)} s · ${coarse ? 'tap a fare' : '1 2 3 choose · T off duty'}`;
      } else {
        const o = J.ride, d = J.gpsLen;
        if (key !== lastKey) $('#jobBody').replaceChildren(h('div', { class: 'jt', id: 'jobT' }), h('div', { class: 'js', id: 'jobS' }));
        $('#jobT').textContent = J.phase === 'pickup' ? `Pick up ${o.name}` : `Take ${o.name} to ${o.to}`;
        $('#jobS').textContent = J.phase === 'pickup' ? `${fmtM(d)} · stop by the yellow light` : `${fmtM(d)} · ${fmtClock(J.rideT)} of ≈ ${fmtClock(o.tripLen / 9 + 20)} · ${J.bumps ? J.bumps + ' bump' + (J.bumps > 1 ? 's' : '') : 'smooth so far'}`;
        $('#jobFoot').textContent = 'Follow the GPS line on the minimap · T off duty';
      }
    } else {
      const left = J.limit - J.runT;
      $('#jobK').textContent = `Courier run · ${J.yours.length}/5 delivered`;
      if (key + J.yours.length !== lastKey) $('#jobBody').replaceChildren(h('div', { class: 'jt', id: 'jobT' }), h('div', { class: 'stops' }, J.stops.map((s) => h('span', { class: 'stop' + (s.done ? ' done' : '') }, h('b', {}, s.id), s.name))));
      $('#jobT').textContent = left >= 0 ? `${fmtClock(left)} left` : `${fmtClock(-left)} over time`; $('#jobT').className = 'jt' + (left < 15 ? ' hot' : '');
      $('#jobFoot').textContent = 'Any order: you choose · stop at each blue letter · T quit';
      key += J.yours.length;
    }
    lastKey = key;
    if (J.mode === 'taxi' && firstShift) { firstShift = false; explainOnce('taxi'); }
    if (J.mode === 'courier' && firstRun) { firstRun = false; explainOnce('courier'); }
  });
  btn.onclick = () => (World.carKind === 'police' ? World.patrolToggle() : World.jobToggle());
}
function explainOnce(kind) {
  const t = kind === 'taxi'
    ? ['Taxi: which fare pays best?', 'Three offers at a time. A long trip pays more, but the drive to the pickup is unpaid, and surge multiplies the fare where demand outruns the cabs nearby. Compare offers by money per minute: fare ÷ (pickup time + trip time). Drive smoothly and on time for a tip.']
    : ['Courier: what order?', 'Five parcels, five addresses. You choose the order. With 5 stops there are 5 × 4 × 3 × 2 × 1 = 120 orders; at the end you will see how yours compares with the shortest one and with the simple rule “always go to the nearest stop next”. Open the map (M) to plan.'];
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'SIDE JOB'), h('h1', {}, t[0]), h('p', {}, t[1]), h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Got it')));
  openOverlay(m, true);
}
function showShift(s, R) {
  if (!R.length) return;
  const got = R.reduce((a, r) => a + r.paid, 0), mins = R.reduce((a, r) => a + r.paid / r.perMin, 0), pm = got / Math.max(0.1, mins);
  const picked = R.filter((r) => r.offer.id === r.best.id).length;
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'shiftT' },
    h('div', { class: 'case-no' }, 'TAXI · SHIFT REPORT'), h('h1', { id: 'shiftT' }, fmtCash(got), ' ', h('span', { class: 'pill free' }, `${fmtCash(pm)} a minute`)),
    h('div', { class: 'race-grid' }, stat('Rides', R.length), stat('Time on rides', Math.round(mins) + ' min'), stat('Best offer taken', `${picked} of ${R.length}`), stat('Tips', fmtCash(R.reduce((a, r) => a + r.tip, 0)))),
    h('div', { class: 'eyebrow' }, 'Each choice: estimated pay per minute of the offers you saw'),
    h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Ride'), h('th', {}, 'Offer 1'), h('th', {}, 'Offer 2'), h('th', {}, 'Offer 3'), h('th', {}, 'You earned'))),
      h('tbody', {}, R.map((r, i) => h('tr', {}, h('td', {}, `${i + 1}. ${r.offer.from} → ${r.offer.to}`), ...r.others.map((o) => h('td', { class: o.id === r.offer.id ? (o.id === r.best.id ? 'down' : 'up') : '' }, (o.id === r.best.id ? '★ ' : '') + fmtCash(o.perMin) + '/min')), h('td', {}, fmtCash(r.perMin) + '/min'))))),
    note('', 'Your pick is coloured: green when it was the best estimated offer (★), red when another paid more per minute. The estimate counts the unpaid drive to the pickup. Surge is demand over supply in the pickup’s neighbourhood: offices peak at the morning and evening rush, nightlife areas late at night.'),
    h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Drive on')));
  openOverlay(m, true);
}
function showCourier(r) {
  const over = (x) => (x / r.best.len - 1) * 100, letters = (o) => o.map((i) => 'ABCDE'[i - 1]).join(' → ');
  const full = r.delivered === 5;
  const box = h('div', {});
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'courT' },
    h('div', { class: 'case-no' }, 'COURIER RUN · RESULTS'), h('h1', { id: 'courT' }, fmtCash(r.paid), ' ', full ? h('span', { class: 'pill ' + (over(r.yourLen) < 1 ? 'free' : 'soon') }, over(r.yourLen) < 1 ? 'Shortest possible order' : `+${over(r.yourLen).toFixed(0)}% on the shortest order`) : h('span', { class: 'pill soon' }, `${r.delivered} of 5 delivered`)),
    h('div', { class: 'race-grid' }, stat('Time', fmtClock(r.time) + ' / ' + fmtClock(r.limit)), stat('You drove', fmtM(r.driven)), stat('Parcels', `${r.delivered} × D$ 35`), stat('Time bonus', fmtCash(r.bonus))),
    box,
    h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Order'), h('th', {}, 'Stops'), h('th', {}, 'Road distance'), h('th', {}, 'vs shortest'))),
      h('tbody', {}, [[full ? 'Yours' : 'Yours (so far)', r.yours, r.yourLen, 'you'], ['Shortest (all 120 tried)', r.best.order, r.best.len, ''], ['Nearest stop next', r.nn.order, r.nn.len, '']].map(([n, o, L, c]) => h('tr', { class: c }, h('td', {}, n), h('td', {}, 'Depot → ' + letters(o)), h('td', {}, fmtM(L)), h('td', {}, full || c !== 'you' ? (over(L) < 0.5 ? '—' : `+${over(L).toFixed(0)}%`) : ''))))),
    note('', 'This is the travelling salesman problem. Trying every order is exact but explodes: 5 stops give 120 orders, 10 give 3.6 million, 20 give 2.4 × 10¹⁸. Real couriers use heuristics. “Nearest stop next” is quick and usually within about 25% of the best, but it can strand you far from the last stop. Distances here are along the streets, not as the crow flies.'),
    h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Drive on')));
  openOverlay(m, true);
  // a map of the run: your order against the shortest
  const cv = h('canvas', { class: 'plot', width: 900, height: 420, style: 'width:100%;height:auto;max-height:300px;object-fit:contain;border-radius:10px;margin:8px 0;background:#1a2638' }); box.append(cv, h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:#ffc531' }), 'your order'), h('span', {}, h('i', { style: 'background:#3fd69a' }), 'shortest order'), h('span', {}, h('i', { style: 'background:#ff9f43' }), 'P: parcel depot')));
  const g = cv.getContext('2d'), D = World.depot, pts = [[D.x, D.z], ...r.stops.map((s) => s.at)], xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - 40, x1 = Math.max(...xs) + 40, z0 = Math.min(...zs) - 40, z1 = Math.max(...zs) + 40, k = Math.min(900 / (x1 - x0), 420 / (z1 - z0)), ox = (900 - (x1 - x0) * k) / 2, oz = (420 - (z1 - z0) * k) / 2;
  const P = (x, z) => [ox + (x - x0) * k, oz + (z - z0) * k];
  g.fillStyle = '#1a2638'; g.fillRect(0, 0, 900, 420); g.strokeStyle = '#3a4a62'; g.lineWidth = ROAD_W * k;
  ROADS_H.forEach((rd) => { g.beginPath(); g.moveTo(...P(rd.x0, rd.z)); g.lineTo(...P(rd.x1, rd.z)); g.stroke(); }); ROADS_V.forEach((rd) => { g.beginPath(); g.moveTo(...P(rd.x, rd.z0)); g.lineTo(...P(rd.x, rd.z1)); g.stroke(); });
  const path = (order, col, w, dash) => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); let at = pts[0]; g.moveTo(...P(...at)); for (const i of order) { const rt = World.graph.route(at, pts[i]).pts; rt.forEach((q) => g.lineTo(...P(q[0], q[1]))); g.lineTo(...P(...pts[i])); at = pts[i]; } g.stroke(); g.setLineDash([]); };
  path(r.best.order, '#3fd69a', 7, []); path(r.yours, '#ffc531', 3.5, [10, 7]);
  pts.forEach((p, i) => { const [x, y] = P(...p); g.fillStyle = i ? '#62b2f5' : '#ff9f43'; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); g.fillStyle = '#10151f'; g.font = '800 15px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i ? 'ABCDE'[i - 1] : 'P', x, y + 1); });
  g.fillStyle = '#ff9f43'; g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'left'; { const [x, y] = P(...pts[0]); g.fillText('Parcel depot', x + 18, y + 1); }
}

/* ---- Police patrol, chases and heat (World.pursuit, src/world/pursuit.ts) ---- */
const TURN_NAMES = ['Straight on', 'Left', 'Right'];
function setupPursuit(coarse) {
  const P = World.pursuit; if (!P) return;
  SAVE.chase = SAVE.chase || { runs: [], fines: 0, flashes: 0 };
  const hud = $('#chaseHud'), heat = $('#heat'), dots = [...heat.querySelectorAll('i')];
  P.onChase = (r) => {
    SAVE.chase.runs = [...SAVE.chase.runs, { d: todayKey(), caught: r.caught, t: Math.round(r.time), acc: r.predicted ? +(r.correct / r.predicted).toFixed(2) : null }].slice(-50); persist();
    if (r.caught) pay(r.paid, 'chase', `Caught ${r.suspect}`);
    setTimeout(() => showChase(r), r.caught ? 900 : 300);
  };
  P.onCamera = (c) => {
    SAVE.chase.flashes++; pay(-c.fine, 'fine', `Speed camera · ${Math.round(c.kmh)} km/h`);
    notify({ kicker: `Speed camera · z = ${c.z.toFixed(1)}`, title: `${Math.round(c.kmh)} km/h where traffic does ${Math.round(c.mean)} ± ${Math.round(c.sd)}. Fine D$ ${c.fine}`, icon: '⚑', kind: 'warn' });
  };
  P.onPulled = (fine) => { SAVE.chase.fines += fine; pay(-fine, 'fine', 'Pulled over by traffic police'); };
  let lastPhase = '', firstPatrol = !SAVE.chase.runs.length;
  World.frameHooks.push(() => {
    if (P.message) { toast(P.message); P.message = ''; }
    // heat: five lights under your rank, while it lasts
    heat.hidden = !(P.heat > 0 || P.cops.length); dots.forEach((d, i) => d.classList.toggle('on', i < P.heat)); heat.classList.toggle('chased', P.cops.length > 0);
    const on = OV.hidden && (P.patrol || P.phase === 'chase'); hud.hidden = !on;
    if (!on) { lastPhase = ''; return; }
    if (P.phase !== 'chase') {
      if (lastPhase !== 'patrol') { lastPhase = 'patrol'; $('#chaseK').textContent = 'Police patrol · on duty'; $('#chaseBody').replaceChildren(h('div', { class: 'jt' }, 'Waiting for a call…'), h('div', { class: 'js' }, 'Cruise the city. Dispatch will call when a suspect runs.')); $('#chaseFoot').textContent = coarse ? '' : 'T off patrol'; }
      return;
    }
    if (lastPhase !== 'chase') {
      lastPhase = 'chase';
      $('#chaseBody').replaceChildren(h('div', { class: 'jt', id: 'chD' }), h('div', { class: 'meter' }, h('i', { id: 'chM' })), h('div', { class: 'js', id: 'chS' }),
        h('div', { class: 'model' }, h('div', { class: 'mh', id: 'chN' }), ...[0, 1, 2].map((k) => h('div', { class: 'mrow' }, h('span', {}, TURN_NAMES[k]), h('span', { class: 'mb' }, h('i', { id: 'chB' + k })), h('span', { class: 'mv', id: 'chV' + k })))));
      if (firstPatrol) { firstPatrol = false; explainChase(); }
    }
    const n = P.counts.reduce((a, b) => a + b, 0), probs = P.counts.map((c) => (c + 1) / (n + 3));
    $('#chaseK').textContent = `Pursuit · ${P.who.name}`;
    $('#chD').textContent = P.dist > 45 ? `${fmtM(P.dist)} ahead` : P.meter > 0 ? 'Boxing them in' : `${Math.round(P.dist)} m: get closer`;
    $('#chM').style.width = (P.meter * 100).toFixed(0) + '%';
    $('#chS').textContent = `${fmtClock(P.t)} of 3:00 · ${P.next ? `next junction: likely ${TURN_NAMES[P.next.turn].toLowerCase()} (${Math.round(probs[P.next.turn] * 100)}%)` : 'no junction ahead'}`;
    $('#chN').textContent = `Their turning habits, learned from ${n} turn${n === 1 ? '' : 's'} (counts + 1)`;
    probs.forEach((p, k) => { $('#chB' + k).style.width = (p * 100).toFixed(0) + '%'; $('#chV' + k).textContent = Math.round(p * 100) + '%'; });
    $('#chaseFoot').textContent = coarse ? 'Stay within 9 m to box them in' : 'Stay within 9 m to box them in · T off patrol';
  });
}
function explainChase() {
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'POLICE PATROL'), h('h1', {}, 'Learn how they drive'),
    h('p', {}, 'Every suspect has habits: at each junction they go straight, left or right with their own hidden odds. The panel counts the turns you see and estimates those odds, adding one to every count so a turn never seen still gets a chance (Laplace’s rule of succession). The arrow on the minimap marks the likeliest turn at the next junction: take the short way round and cut them off.'),
    h('p', {}, 'Stay within 9 metres to box them in. Lose them by more than 220 m for eight seconds and they get away.'),
    h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Go')));
  openOverlay(m, true);
}
function showChase(r) {
  const n = r.counts.reduce((a, b) => a + b, 0), learned = r.counts.map((c) => (c + 1) / (n + 3));
  const acc = r.predicted ? r.correct / r.predicted : null, base = r.predicted ? r.straightRight / r.predicted : null;
  const bars = h('div', { class: 'bars' }, [0, 1, 2].map((k) => h('div', { class: 'cmp-row' }, h('span', { class: 'l' }, TURN_NAMES[k]),
    h('span', { class: 'b2' }, h('i', { class: 'you', style: `width:${learned[k] * 100}%` }), h('i', { class: 'truth', style: `width:${r.truth[k] * 100}%` })),
    h('span', { class: 'v' }, `${Math.round(learned[k] * 100)}% vs ${Math.round(r.truth[k] * 100)}%`))));
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'chaseT' },
    h('div', { class: 'case-no' }, `PURSUIT · ${r.suspect.toUpperCase()}`), h('h1', { id: 'chaseT' }, r.caught ? `Caught in ${fmtClock(r.time)}` : 'They got away', ' ', r.caught ? h('span', { class: 'pill free' }, fmtCash(r.paid)) : ''),
    h('div', { class: 'race-grid' }, stat('Turns seen', n), stat('Model’s guesses right', acc == null ? '–' : `${r.correct} of ${r.predicted}`), stat('Always “straight”', base == null ? '–' : `${r.straightRight} of ${r.predicted}`), stat('Time', fmtClock(r.time))),
    h('div', { class: 'eyebrow' }, 'Their habits: your estimate against the truth'), bars,
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:#62b2f5' }), 'estimated from the turns you saw (counts + 1)'), h('span', {}, h('i', { style: 'background:#ffc531' }), 'the suspect’s real odds')),
    note('', `With ${n} turn${n === 1 ? '' : 's'} the estimate is still rough: each count moves it a lot, and adding one to every count pulls it towards a third each. ${acc != null && base != null ? (acc > base ? 'Your model beat the simple “always straight” guess, so the habits were worth learning.' : acc < base ? '“Always straight” did better this time: with few turns seen, a simple rule can beat a noisy model.' : 'Your model and “always straight” did equally well this time.') : ''} The more you watch, the closer the blue bars get to the yellow ones.`),
    h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Back on patrol')));
  openOverlay(m, true);
}

/* ---- Things to buy (v0.24): engine tuning, outfits, an apartment, and the trading floor ---- */
const VENUES = [
  { id: 'tune', name: 'Datapolis Tuning', what: 'Engine upgrades and body repairs', x: 150, z: 2.9, car: true, color: 0xff9f43, label: '⚙' },
  { id: 'clothes', name: 'Thread & Needle', what: 'Outfits for the analyst', x: -53.8, z: -80, color: 0xcc79a7, label: '✂' },
  { id: 'home', name: 'Old Town apartment', what: 'Your own place: sleep, cool off, save', x: -293.8, z: -150, color: 0x3fd69a, label: '⌂' },
  { id: 'trade', name: 'Trading floor', what: 'Invest your cash at the Stock Exchange', x: -101, z: -122.2, color: 0xffc531, label: '$' },
];
const TUNE = [{ k: 1, price: 0, name: 'Stock' }, { k: 1.07, price: 400, name: 'Stage I' }, { k: 1.14, price: 900, name: 'Stage II' }, { k: 1.22, price: 1800, name: 'Stage III' }];
const OUTFITS = [
  { id: 'bureau', name: 'Bureau standard', price: 0, top: 0x24365a, bottom: 0x2b3446, shirt: 0xf2f2f2 },
  { id: 'harbour', name: 'Harbour navy', price: 150, top: 0x1f3b57, bottom: 0x4a4f57, shirt: 0xdfe8ef },
  { id: 'quant', name: 'Quant charcoal', price: 250, top: 0x2f3237, bottom: 0x1e2024, shirt: 0xbfd7ff },
  { id: 'field', name: 'Field-work olive', price: 250, top: 0x55603a, bottom: 0x3b3a33, shirt: 0xe8e2cf },
  { id: 'bazaar', name: 'Bazaar ochre', price: 350, top: 0xb07a2a, bottom: 0x3a2f25, shirt: 0xfff3dc },
  { id: 'gala', name: 'Gala burgundy', price: 600, top: 0x6b1f2e, bottom: 0x1a1a1f, shirt: 0xffffff },
];
const HOME_PRICE = 2500;
let nearVenue = null;
function setupShops(coarse) {
  SAVE.shop = SAVE.shop || { tune: 0, outfits: ['bureau'], outfit: 'bureau', home: false };
  World.setTune(TUNE[SAVE.shop.tune].k); applyOutfit();
  VENUES.forEach((v) => (v.mark = World.addMarker(v.x, v.z, v.color, v.label, false, v.car ? 0 : 0.14)));
  const pr = $('#venuePrompt');
  World.frameHooks.push(() => {
    const p = World.player; if (!p) return; const drv = World.driving;
    nearVenue = !OV.hidden || World.nearCase || World.S.talking ? null : VENUES.find((v) => (v.car ? drv && Math.abs(World.speed) < 3 && Math.hypot(p.position.x - v.x, p.position.z - v.z) < 7 : !drv && Math.hypot(p.position.x - v.x, p.position.z - v.z) < 2.6)) || null;
    if (nearMission) { pr.hidden = false; $('#venueWho').textContent = `Mission ${nearMission.no}: ${nearMission.title}`; $('#venueWhat').textContent = 'Act 1 · The Leak · talk to Hale'; if (coarse) { const b = $('#venueBtn'); b.hidden = false; b.textContent = 'Start'; } return; }
    const st = !nearVenue && OV.hidden && !World.nearCase ? World.streetNear : null;
    if (st) { pr.hidden = false; $('#venueWho').textContent = `Talk to the ${st.q.who.toLowerCase()}`; $('#venueWhat').textContent = st.q.title; if (coarse) { const b = $('#venueBtn'); b.hidden = false; b.textContent = 'Talk'; } return; }
    pr.hidden = !nearVenue; if (nearVenue) { $('#venueWho').textContent = nearVenue.name; $('#venueWhat').textContent = nearVenue.id === 'home' && SAVE.shop.home ? 'Your apartment · sleep until morning' : nearVenue.what; }
    if (coarse) { const b = $('#venueBtn'); b.hidden = !nearVenue; if (nearVenue) b.textContent = nearVenue.car ? 'Tune' : 'Enter'; }
  });
  $('#venueBtn').onclick = () => (nearMission ? World.missionStart() : nearVenue ? openVenue() : World.streetAsk?.());
  setupMarket();
}
function openVenue() { const v = nearVenue; if (!v) return; ({ tune: showTuning, clothes: showOutfits, home: showHome, trade: showTrading })[v.id](); }
function applyOutfit() { const o = OUTFITS.find((q) => q.id === SAVE.shop.outfit) || OUTFITS[0]; return World.setOutfit?.(o); }
const buyWith = (price, label, src = 'shop') => { wallet(); if (SAVE.cash < price) { toast(`You need ${fmtCash(price)}; you have ${fmtCash(SAVE.cash)}.`); return false; } pay(-price, src, label); return true; };

function showTuning() {
  const kind = World.carKind, base = kind ? World.specOf(kind) : null;
  // time to 100 km/h with this engine model: dv/dt = acc × max(0.15, 1 − v / vmax)
  const t100 = (k) => { if (!base) return null; const vmax = base.vmax * k, acc = base.acc * k, goal = 100 / 3.6; if (vmax <= goal) return null; let v = 0, t = 0; while (v < goal && t < 60) { v += acc * Math.max(0.15, 1 - v / vmax) * 0.01; t += 0.01; } return t; };
  const cur = SAVE.shop.tune, rows = TUNE.map((s, i) => {
    const owned = i <= cur, next = i === cur + 1, t = t100(s.k);
    return h('tr', { class: i === cur ? 'you' : '' }, h('td', {}, s.name), h('td', {}, i ? `+${Math.round((s.k - 1) * 100)}%` : '—'), h('td', {}, base ? Math.round(base.vmax * s.k * 3.6) + ' km/h' : '–'), h('td', {}, t ? t.toFixed(1) + ' s' : '–'),
      h('td', {}, owned ? (i === cur ? 'Fitted' : 'Owned') : next ? h('button', { class: 'btn primary', type: 'button', onclick: () => { if (buyWith(s.price, `Engine ${s.name}`)) { SAVE.shop.tune = i; persist(); World.setTune(s.k); World.audio?.fanfare?.(); showTuning(); } } }, `Buy ${fmtCash(s.price)}`) : fmtCash(s.price)));
  });
  // bodywork: priced by the damage, and never more than the wallet holds, so nobody is stuck with a wreck
  wallet(); const dmg = World.damage, fix = Math.min(Math.max(0, Math.floor(SAVE.cash)), Math.max(10, Math.round(dmg * 12) * 10));
  const body = dmg > 0.02 ? h('div', { class: 'controls' }, h('span', {}, `Bodywork: ${Math.round(dmg * 100)}% damaged`), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', id: 'repairBtn', onclick: () => { if (fix > 0 && !buyWith(fix, 'Body repair')) return; World.repairCar(); World.audio?.fanfare?.(); showTuning(); } }, fix > 0 ? `Repair ${fmtCash(fix)}` : 'Repair (on the house)')) : '';
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'DATAPOLIS TUNING'), h('h1', {}, 'Engine and bodywork'), body,
    h('p', { class: 'sub' }, `Each stage raises top speed and acceleration for every car you drive. Figures are for your ${World.carName || 'car'}.`),
    h('table', { class: 'race-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Stage'), h('th', {}, 'Power'), h('th', {}, 'Top speed'), h('th', {}, '0–100 km/h'), h('th', {}, ''))), h('tbody', {}, rows)),
    note('', 'In this engine model the push fades as you near top speed: acceleration × (1 − v / top speed). So a car whose top speed is close to 100 km/h crawls through the last stretch, or never gets there, and a small rise in top speed cuts the 0–100 time a lot. Speed cameras still flag anything far above normal traffic.'),
    h('div', { class: 'controls' }, h('span', { class: 'sub' }, fmtCash(SAVE.cash) + ' in your wallet'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Drive off')));
  openOverlay(m, true);
}
function showOutfits() {
  const fits = World.playerCharacter === 'analyst' || !World.playerCharacter;
  const cards = OUTFITS.map((o) => { const own = SAVE.shop.outfits.includes(o.id), on = SAVE.shop.outfit === o.id;
    return h('div', { class: 'outfit' + (on ? ' on' : '') }, h('span', { class: 'sw' }, h('i', { style: `background:#${o.top.toString(16).padStart(6, '0')}` }), h('i', { style: `background:#${o.shirt.toString(16).padStart(6, '0')}` }), h('i', { style: `background:#${o.bottom.toString(16).padStart(6, '0')}` })),
      h('b', {}, o.name), h('button', { class: 'btn' + (own ? '' : ' primary'), type: 'button', disabled: on, onclick: () => { if (!own && !buyWith(o.price, `Outfit: ${o.name}`)) return; if (!own) SAVE.shop.outfits.push(o.id); SAVE.shop.outfit = o.id; persist(); applyOutfit(); showOutfits(); } }, on ? 'Wearing' : own ? 'Wear' : `Buy ${fmtCash(o.price)}`)); });
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'THREAD & NEEDLE'), h('h1', {}, 'Outfits'),
    fits ? '' : note('', 'Outfits are cut for the analyst. Switch back to the analyst in the journal’s settings to wear them.'),
    h('div', { class: 'outfits' }, cards), h('div', { class: 'controls' }, h('span', { class: 'sub' }, fmtCash(SAVE.cash) + ' in your wallet'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Back outside')));
  openOverlay(m, true);
}
function showHome() {
  const own = SAVE.shop.home, P = World.pursuit;
  const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'OLD TOWN APARTMENT'), h('h1', {}, own ? 'Home' : `For sale: ${fmtCash(HOME_PRICE)}`),
    h('p', {}, own ? 'Sleep until morning: the clock jumps to 07:00, your heat cools to nothing and the game saves.' : 'A first-floor flat over the old square. Yours to come back to: sleep until morning, lie low until the police lose interest, and find it on the map.'),
    h('div', { class: 'controls' }, h('span', { class: 'sub' }, fmtCash(SAVE.cash) + ' in your wallet'), h('span', { style: 'flex:1' }),
      own ? h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); sleepHome(); } }, 'Sleep until 07:00')
        : h('button', { class: 'btn primary', type: 'button', onclick: () => { if (buyWith(HOME_PRICE, 'Old Town apartment')) { SAVE.shop.home = true; persist(); World.audio?.fanfare?.(); notify({ kicker: 'Property', title: 'The Old Town apartment is yours', icon: '⌂', kind: 'find' }); showHome(); } } }, 'Buy it'),
      h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Leave')));
  openOverlay(m, true); void P;
}
async function sleepHome() {
  const fade = $('#fade'); fade.classList.add('on'); await new Promise((r) => setTimeout(r, 600));
  World.sleepTo(7); const P = World.pursuit; if (P) { P.heat = 0; P.heatT = 0; P.cops.forEach((c) => c.dispose()); P.cops = []; } persist();
  await new Promise((r) => setTimeout(r, 500)); fade.classList.remove('on'); toast('07:00. Rested, and the heat is off.');
}

/* ---- The trading floor (src/world/market.ts) ---- */
function setupMarket() {
  if (!SAVE.market) SAVE.market = newMarket(SAVE.seed || 20261201);
  let last = Math.floor(World.gameHour);
  World.frameHooks.push(() => {
    const hNow = Math.floor(World.gameHour); if (hNow === last) return;
    const n = (hNow - last + 24) % 24; last = hNow; for (let i = 0; i < Math.min(n, 24); i++) step(SAVE.market); persist();
    if (!OV.hidden && OV.querySelector('#tradeT')) showTrading();
  });
}
function spark(hist, w = 150, hgt = 34) {
  const c = h('canvas', { width: w * 2, height: hgt * 2, style: `width:${w}px;height:${hgt}px` }), g = c.getContext('2d'), H = hist.slice(-48), lo = Math.min(...H), hi = Math.max(...H);
  g.scale(2, 2); g.strokeStyle = H[H.length - 1] >= H[0] ? '#3fd69a' : '#ff6f61'; g.lineWidth = 1.6; g.beginPath();
  H.forEach((v, i) => { const x = (i / (H.length - 1)) * (w - 2) + 1, y = hgt - 2 - ((v - lo) / (hi - lo || 1)) * (hgt - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); return c;
}
function showTrading() {
  const M = SAVE.market, port = value(M), pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%';
  const doTrade = (sym, n) => { const r = trade(M, sym, n, SAVE.cash); if (!r.ok) { toast(n > 0 ? 'Not enough cash for that (prices include a 0.5% fee).' : 'You do not hold that many.'); return; } pay(r.cash, 'invest', `${n > 0 ? 'Bought' : 'Sold'} ${Math.abs(n)} ${sym}`); persist(); showTrading(); };
  const rows = SYMS().map((sym) => {
    const hst = M.hist[sym], p = M.px[sym], day = hst.length > 24 ? p / hst[hst.length - 25] - 1 : 0, st = stats(hst), have = M.hold[sym] || 0, worth = have * p, gain = have ? worth - (M.cost[sym] || 0) : 0;
    const n100 = Math.max(1, Math.floor(100 / (p * 1.005)));
    return h('tr', {}, h('td', {}, h('b', {}, sym), h('div', { class: 'sub2' }, nameOf(sym))), h('td', {}, spark(hst)), h('td', {}, fmtCash(p).replace('D$ ', 'D$ ') + (p < 100 ? '' : ''), h('div', { class: 'sub2 ' + (day >= 0 ? 'down' : 'up') }, pct(day) + ' today')),
      h('td', {}, `${(st.sd * 100).toFixed(1)}%`), h('td', {}, `${pct(st.mean)} ± ${(2 * st.se * 100).toFixed(1)}%`),
      h('td', {}, have ? `${have} · ${fmtCash(worth)}` : '–', have ? h('div', { class: 'sub2 ' + (gain >= 0 ? 'down' : 'up') }, (gain >= 0 ? '+' : '−') + fmtCash(Math.abs(gain))) : ''),
      h('td', { class: 'tbtns' }, h('button', { class: 'btn', type: 'button', onclick: () => doTrade(sym, n100) }, `Buy ${n100}`), h('button', { class: 'btn', type: 'button', disabled: !have, onclick: () => doTrade(sym, -have) }, 'Sell all')));
  });
  const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tradeT' },
    h('div', { class: 'case-no' }, `STOCK EXCHANGE · ${String(Math.floor(World.gameHour)).padStart(2, '0')}:00`), h('h1', { id: 'tradeT' }, 'Trading floor'),
    h('div', { class: 'race-grid' }, stat('Cash', fmtCash(SAVE.cash)), stat('Invested', fmtCash(port)), stat('Total', fmtCash(SAVE.cash + port)), stat('Fee per trade', '0.5%')),
    h('div', { style: 'overflow-x:auto' }, h('table', { class: 'race-tbl trade' }, h('thead', {}, h('tr', {}, h('th', {}, 'Stock'), h('th', {}, 'Last 48 h'), h('th', {}, 'Price'), h('th', {}, 'Hourly risk'), h('th', {}, 'Hourly return'), h('th', {}, 'You hold'), h('th', {}, ''))), h('tbody', {}, rows))),
    note('', 'Prices move once per game hour. “Hourly risk” is the standard deviation of the last week’s hourly returns; “hourly return” is their average ± 2 standard errors. See how wide that ± is: a week of data pins down how bumpy a stock is far better than which way it will go. The City Index Fund holds all four equally, so their separate shocks partly cancel: lower risk for a similar return. That is diversification.'),
    h('div', { class: 'controls' }, h('span', { class: 'sub' }, 'Buy buttons spend about D$ 100.'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Leave the floor')));
  openOverlay(m, true);
}

/* ---- A living city (v0.25): street events, stunt jumps, the radio ---- */
// Street events: someone on the pavement wants a quick data decision. Each is generated fresh, with its answer worked
// out by a standard test: two-proportion z-test, exact binomial test, Tukey's fences.
const normCdf = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
const binom = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i; return c; };
const STREET = {
  ab: () => {
    const nA = 300 + Math.floor(Math.random() * 300), nB = 300 + Math.floor(Math.random() * 300), base = 0.08 + Math.random() * 0.06, lift = [0, 0, 0.04, 0.06, -0.04][Math.floor(Math.random() * 5)];
    const draw = (n, p) => { let k = 0; for (let i = 0; i < n; i++) if (Math.random() < p) k++; return k; };
    const kA = draw(nA, base), kB = draw(nB, Math.max(0.01, base + lift)), pA = kA / nA, pB = kB / nB, pp = (kA + kB) / (nA + nB), se = Math.sqrt(pp * (1 - pp) * (1 / nA + 1 / nB)), z = (pB - pA) / se, p = 2 * (1 - normCdf(Math.abs(z)));
    const answer = p < 0.05 ? (z > 0 ? 1 : 0) : 2;
    return { who: 'Café owner', title: 'Which menu board?', ask: `Board A: ${kA} of ${nA} passers-by came in (${(pA * 100).toFixed(1)}%). Board B: ${kB} of ${nB} (${(pB * 100).toFixed(1)}%). Which should I keep?`,
      options: ['Keep A', 'Keep B', 'Can’t tell yet: keep testing'], answer,
      why: `Two-proportion z-test: pooled rate ${(pp * 100).toFixed(1)}%, standard error ${(se * 100).toFixed(2)} points, z = ${z.toFixed(2)}, p = ${p < 0.001 ? '< 0.001' : p.toFixed(3)}. ${answer === 2 ? 'With p above 0.05 the gap is within what chance alone produces at these sample sizes: keep testing.' : `p below 0.05: the difference is unlikely to be chance, so keep ${answer ? 'B' : 'A'}.`}` };
  },
  coin: () => {
    const n = [20, 30, 40, 50][Math.floor(Math.random() * 4)], bias = Math.random() < 0.5 ? 0.5 : 0.7; let k = 0; for (let i = 0; i < n; i++) if (Math.random() < bias) k++;
    const pk = (j) => binom(n, j) * 0.5 ** n, obs = pk(k); let p = 0; for (let j = 0; j <= n; j++) if (pk(j) <= obs + 1e-12) p += pk(j);
    const answer = p < 0.05 ? 1 : 0;
    return { who: 'Street magician', title: 'Is my coin fair?', ask: `I flipped it ${n} times and got ${k} heads. Fair coin, or a trick one? Bet D$ 80 on your answer.`,
      options: ['Fair, as far as we can tell', 'Biased'], answer,
      why: `Exact binomial test: if the coin were fair, a result at least as unlikely as ${k} of ${n} has probability p = ${p < 0.001 ? '< 0.001' : p.toFixed(3)}. ${answer ? 'Below 0.05, so call it biased.' : 'Not below 0.05: no strong evidence against a fair coin (which is not proof that it is fair).'} ${bias !== 0.5 ? 'In fact it was weighted to land heads 70% of the time.' : 'In fact it was fair.'}` };
  },
  atm: () => {
    const xs = Array.from({ length: 11 }, () => Math.round((40 + Math.random() * 80) / 10) * 10), odd = Math.round((420 + Math.random() * 400) / 10) * 10;
    const all = [...xs, odd].sort(() => Math.random() - 0.5), s = [...all].sort((a, b) => a - b), q = (f) => { const i = (s.length - 1) * f, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
    const q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1, hi = q3 + 1.5 * iqr;
    const cands = [odd, ...[...new Set(xs)].sort(() => Math.random() - 0.5).slice(0, 3)].sort(() => Math.random() - 0.5);
    return { who: 'Bank clerk', title: 'Which withdrawal looks wrong?', ask: `Today’s withdrawals at this cash machine, in D$: ${all.join(', ')}. One of these is worth a fraud check. Which?`,
      options: cands.map((c) => `D$ ${c}`), answer: cands.indexOf(odd),
      why: `Tukey’s fences: quartiles Q1 = ${q1.toFixed(0)}, Q3 = ${q3.toFixed(0)}, so the interquartile range is ${iqr.toFixed(0)} and anything above Q3 + 1.5 × IQR = ${hi.toFixed(0)} is an outlier. Only D$ ${odd} is beyond it. Quartiles barely move when one value is extreme, which is why this rule works better than the mean ± 2 SD here.` };
  },
};
function setupStreet() {
  let ev = null, nextT = 60 + Math.random() * 40;
  World.frameHooks.push((dt) => {
    const p = World.player; if (!p || !OV.hidden) return;
    const busy = (World.jobs && World.jobs.mode !== 'off') || World.pursuit?.patrol || World.pursuit?.phase === 'chase' || World.race?.active || World.surf?.active || RUN;
    if (!ev) { nextT -= dt; if (nextT <= 0 && !busy) { const kinds = Object.keys(STREET), kind = kinds[Math.floor(Math.random() * kinds.length)], spot = World.streetSpot(p.position.x, p.position.z); ev = { kind, spot, q: STREET[kind](), life: 120, remove: World.streetPerson(spot.x, spot.z, spot.yaw) }; World.streetEv = ev; notify({ kicker: 'Nearby', title: `${ev.q.who}: “${ev.q.title}”`, icon: '!', kind: 'travel' }); } return; }
    ev.life -= dt; const d = Math.hypot(p.position.x - ev.spot.x, p.position.z - ev.spot.z);
    if (ev.life <= 0 && d > 15) { ev.remove(); ev = null; World.streetEv = null; World.streetNear = null; nextT = 90 + Math.random() * 60; return; }
    World.streetNear = d < 2.4 && !World.driving ? ev : null;
  });
  World.streetSoon = () => { nextT = 0; }; // debug and tests: the next street event now
  World.streetAsk = () => {
    const e = World.streetNear; if (!e) return false; const q = e.q;
    const box = h('div', { class: 'choices' }), m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, q.who.toUpperCase()), h('h1', {}, q.title), h('p', {}, q.ask), box);
    q.options.forEach((o, i) => box.append(h('button', { class: 'btn', type: 'button', onclick: () => {
      const ok = i === q.answer; if (ok) pay(80, 'street', `${q.who}: right call`); SAVE.street = SAVE.street || { right: 0, asked: 0 }; SAVE.street.asked++; if (ok) SAVE.street.right++; persist();
      box.replaceChildren(h('div', { class: 'eyebrow' }, ok ? 'Right call · D$ 80' : `Not quite: the answer was “${q.options[q.answer]}”`), note('', q.why), h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Thanks')));
      e.remove(); ev_clear(e);
    } }, o)));
    openOverlay(m, true); return true;
  };
  const ev_clear = (e) => { if (ev === e) { ev = null; World.streetEv = null; nextT = 90 + Math.random() * 60; World.streetNear = null; } };
}
// Stunt jumps: six ramps; the first landing off each counts. The card compares the flight with projectile physics.
function setupStunts() {
  SAVE.stunts = SAVE.stunts || [];
  World.listeners.stunt?.push((l) => {
    if (l.dist < 6) return;
    const first = !SAVE.stunts.includes(l.ramp); if (first) { SAVE.stunts.push(l.ramp); persist(); pay(150, 'stunt', `Stunt jump ${SAVE.stunts.length}/${World.ramps.length}`); }
    notify({ kicker: first ? `Stunt jump ${SAVE.stunts.length} of ${World.ramps.length}` : 'Stunt jump', title: `${l.dist.toFixed(1)} m in ${l.air.toFixed(2)} s · physics said ${l.predicted.toFixed(1)} m`, icon: '↗', kind: 'find' });
  });
}
// Radio: Q while driving. Data News reads live facts from the city.
function setupRadio() {
  const R = World.radio; if (!R) return; const tag = $('#radioTag'); let tagT = 0;
  R.headlines = () => {
    const out = [], J = World.jobs, M = SAVE.market;
    if (J) { const hs = HOODS.map((hd) => [hd.name, J.surge(hd.id)]).sort((a, b) => b[1] - a[1]); if (hs[0][1] > 1.05) out.push(`Taxi drivers report surge pricing of ${hs[0][1].toFixed(1)} times in ${hs[0][0]}. Demand is outrunning the cabs.`); else out.push('Taxi demand is calm across the city: no surge pricing anywhere right now.'); }
    if (M) { const h = M.hist.CITY, d = h.length > 24 ? M.px.CITY / h[h.length - 25] - 1 : 0; out.push(`Markets: the City Index Fund is ${d >= 0 ? 'up' : 'down'} ${Math.abs(d * 100).toFixed(1)} percent over the last day. Analysts remind listeners that one day is mostly noise.`); }
    const solved = Object.keys(SAVE.cases).length; out.push(solved ? `The City Data Bureau has now closed ${solved} of ${CASES.length} cases.` : `The City Data Bureau has ${CASES.length} open cases and is looking for a new analyst.`);
    const P = World.pursuit; if (P) out.push(P.heat ? 'Traffic police are looking for a speeding driver. Speed cameras flag anyone more than three standard deviations above normal traffic.' : 'Roads are quiet. Speed cameras report traffic at around thirty-two kilometres an hour.');
    out.push(`Weather: it is ${String(Math.floor(World.gameHour)).padStart(2, '0')} hundred hours in Datapolis.`);
    return out;
  };
  World.frameHooks.push((dt) => { tagT -= dt; tag.hidden = !(World.driving && tagT > 0); });
  World.showRadio = () => { const s = World.radioCycle(); if (!s) return; $('#radioName').textContent = s.name; $('#radioSub').textContent = s.tag || 'Q to turn it on'; tagT = 2.5; World.listeners.car?.length; };
  World.listeners.car?.push((st) => { if (st === 'in' && !SAVE.radioHint) { SAVE.radioHint = true; persist(); setTimeout(() => notify({ kicker: 'Tip', title: 'Q switches the radio on and between stations', icon: '♪', kind: 'travel' }), 3500); } });
}

/* ---- Driving thrills (v0.26): combos, nitro, speed lines ---- */
function setupThrills(coarse) {
  const T = World.thrills; if (!T) return;
  const box = $('#combo'), pts = $('#comboPts'), mult = $('#comboMult'), lab = $('#comboLabel'), tim = $('#comboTimer'), lines = $('#speedLines'), speedo = $('#speedo'), bar = $('#nitroBar'), bb = $('#boostBtn');
  let lastMult = 1, wreckT = 0, lost = 0;
  T.onBank = (b) => {
    SAVE.bestCombo = Math.max(SAVE.bestCombo || 0, b.total); persist();
    pay(b.cash, 'combo', `Combo ${b.total.toLocaleString('en-GB')} (×${b.mult})`); World.audio?.combo?.(b.mult);
    if (b.total >= 1500) notify({ kicker: b.total >= (SAVE.bestCombo || 0) ? 'New best combo' : 'Combo banked', title: `${b.total.toLocaleString('en-GB')} points · ${b.events} stunts · ×${b.mult}`, icon: '★', kind: 'find' });
  };
  T.onWreck = (n) => { lost = n; wreckT = 1.4; };
  World.frameHooks.push((dt) => {
    const drv = World.driving && OV.hidden; wreckT -= dt;
    box.hidden = !drv || (!T.chain && wreckT <= 0 && T.labelT <= 0);
    if (!box.hidden) {
      box.classList.toggle('wreck', wreckT > 0);
      if (wreckT > 0) { lab.textContent = 'Wrecked: chain lost'; pts.textContent = lost.toLocaleString('en-GB'); mult.textContent = ''; tim.style.width = '0'; }
      else { lab.textContent = T.labelT > 0 ? T.lastLabel : ''; pts.textContent = Math.round(T.chain * T.mult).toLocaleString('en-GB'); mult.textContent = '×' + T.mult; tim.style.width = (T.chain ? (T.timer / 3.2) * 100 : 0) + '%';
        if (T.mult !== lastMult) { box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop'); lastMult = T.mult; } }
    }
    if (drv) { bar.style.width = (T.nitro * 100).toFixed(0) + '%'; { const d = World.damage, b = $('#bodyBar'); if (b) { b.parentNode.hidden = d < 0.03; b.style.width = Math.round((1 - d) * 100) + '%'; b.parentNode.className = 'body' + (d > 0.65 ? ' bad' : d > 0.35 ? ' warn' : ''); if (d > 0.45 && !SAVE.repairHint) { SAVE.repairHint = true; persist(); notify({ kicker: 'Tip', title: 'Datapolis Tuning (⚙ on the map) repairs bodywork', icon: '⚙', kind: 'travel' }); } } } const c = World.drivingCar; speedo.classList.toggle('boost', !!c?.boosting);
      const v = Math.abs(World.speed), vmax = c?.spec.vmax || 20, k = c?.boosting ? 0.55 : Math.max(0, (v / vmax - 0.82) * 2.2);
      if (!World.S.reduceMotion) { lines.style.opacity = String(Math.min(0.4, k)); lines.classList.toggle('on', k > 0.05); } }
    else { lines.style.opacity = '0'; lines.classList.remove('on'); }
    if (coarse) bb.hidden = !drv;
  });
  const hold = (on) => (e) => { e.preventDefault(); World.boostTouch = on; };
  bb.addEventListener('pointerdown', hold(true)); bb.addEventListener('pointerup', hold(false)); bb.addEventListener('pointercancel', hold(false)); bb.addEventListener('pointerleave', hold(false));
}

/* ---- Story missions (v0.27): Act 1, "The Leak" (src/world/missions.ts) ---- */
const VOICES = { 'Deputy Director Hale': { pitch: 0.75, rate: 0.95 }, Null: { pitch: 0.5, rate: 0.85 }, You: { pitch: 1.05, rate: 1.02 } };
let nearMission = null;
function nextMission() { const done = SAVE.story?.done || []; return World.act1.find((m) => !done.includes(m.id)) || null; }
function setupMissions(coarse) {
  const M = World.missions; if (!M) return;
  SAVE.story = SAVE.story || { done: [], sharp: 0 };
  const giver = World.addMarker(13, -2.5, 0xffc531, 'M', true);
  // Deputy Director Hale waits by the Bureau's doors while there is work to hand out
  let hale = null; const haleOn = (on) => { if (on && !hale) hale = World.streetPerson(15.5, -4.2, 0, false); if (!on && hale) { hale(); hale = null; } };
  const hud = $('#missionHud'), dlg = $('#dialog');
  M.onStage = (s, m) => {
    if (s.type === 'talk') talk(s.lines, () => M.advance());
    if (s.type === 'puzzle') PUZZLES[s.id](() => M.advance());
    if (s.type === 'tail' || s.type === 'escape' || s.type === 'chase' || s.type === 'goto') toast(s.text);
  };
  M.onDone = (m) => {
    if (m.em) { const e = EM; EM = null; e?.E.end(true); pay(m.pay, 'emergency', m.title); notify({ kicker: 'Emergency over', title: `${m.title}: handled in time`, icon: '✓', kind: 'find' }); return; }
    SAVE.story.done = [...new Set([...SAVE.story.done, m.id])]; persist(); pay(m.pay, 'story', `Mission ${m.no}: ${m.title}`);
    const nx = nextMission();
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, `MISSION ${m.no} · COMPLETE`), h('h1', {}, m.title), h('p', {}, `Paid ${fmtCash(m.pay)}.`),
      h('p', { class: 'sub' }, nx ? `Next: Mission ${nx.no}, “${nx.title}”. Hale is waiting at the Bureau (the yellow M).` : 'That is the end of Act 1. The city sleeps a little easier. For now.'),
      h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: closeOverlay }, 'Continue')));
    setTimeout(() => openOverlay(box, true), 600);
  };
  M.onFail = (m, why) => {
    if (m.em) { const e = EM; EM = null; e?.E.end(false); dlg.hidden = true; toast(`${m.title}: ${why}`); return; }
    dlg.hidden = true; speechSynthesis?.cancel?.();
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, `MISSION ${m.no} · FAILED`), h('h1', {}, why),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Later'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); M.start(m); } }, 'Try again')));
    setTimeout(() => openOverlay(box, true), 400);
  };
  World.frameHooks.push(() => {
    const p = World.player; if (!p) return; const nx = nextMission(), active = !!M.m;
    giver.visible = !!nx && !active; haleOn(!!nx && (!active || M.m?.id !== 'm3' || M.i < 1));
    nearMission = !active && nx && OV.hidden && Math.hypot(p.position.x - 13, p.position.z + 2.5) < (World.driving ? 7 : 3) && (!World.driving || Math.abs(World.speed) < 3) ? nx : null;
    hud.hidden = !active || !OV.hidden || !dlg.hidden || M.waiting;
    if (!hud.hidden) {
      const s = M.stage, m = M.m; $('#misK').textContent = m.em ? `Emergency · ${m.title}` : `Mission ${m.no} · ${m.title}`; $('#misT').textContent = M.text;
      let sub = '', bar = -1, cls = '';
      if (M.limit) sub = `${fmtClock(Math.max(0, M.limit - M.t))} left`;
      if (s.type === 'goto' && M.gps.length) sub = (sub ? sub + ' · ' : '') + fmtM(M.target ? Math.hypot(p.position.x - M.target[0], p.position.z - M.target[1]) : 0);
      if (s.type === 'tail') { sub = `${Math.round(M.gap)} m · ${fmtClock(Math.max(0, s.dur - M.t))} to go`; bar = Math.min(1, M.gap / s.far); cls = M.gap < s.near ? 'hot' : M.gap > s.far ? 'far' : 'ok'; if (M.spotted > 0.3) sub = 'Too close: they’re looking in the mirror!'; if (M.lost > 0.3) sub = 'Falling behind!'; }
      if (s.type === 'escape') { sub = `${fmtClock(Math.max(0, s.limit - M.t))} left · car damage ${Math.round(M.damage)}%`; bar = M.damage / 100; cls = 'dmg'; if (M.lost > 0.5) sub = `Lost them? ${Math.ceil(12 - M.lost)} s…`; }
      if (s.type === 'chase') { sub = M.gap > 45 ? `${fmtM(M.gap)} ahead` : M.meter > 0 ? 'Boxing them in' : `${Math.round(M.gap)} m: get closer`; bar = M.meter; cls = 'box'; }
      $('#misS').textContent = sub; const b = $('#misBar'); b.parentElement.hidden = bar < 0; b.style.width = Math.max(0, bar) * 100 + '%'; b.className = cls;
    }
  });
  World.missionStart = () => { const m = nearMission; if (!m) return; if (World.jobs?.mode !== 'off') World.jobs.stop(''); World.pursuit?.stopAll('');
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, `ACT 1 · THE LEAK · MISSION ${m.no} OF ${World.act1.length}`), h('h1', {}, m.title), h('p', {}, m.blurb), h('p', { class: 'sub' }, `Pays ${fmtCash(m.pay)}.`),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: closeOverlay }, 'Not now'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); M.start(m); } }, 'Start mission')));
    openOverlay(box, true); };
}
/** Dialogue: one line at a time at the bottom of the screen, voiced by the browser when sound is on. Click, E, Space or Enter for the next line. */
function talk(lines, done) {
  const dlg = $('#dialog'); let i = 0;
  const say = () => {
    if (i >= lines.length) { dlg.hidden = true; document.removeEventListener('keydown', key, true); dlg.onclick = null; done(); return; }
    const L = lines[i]; $('#dlgWho').textContent = L.who; $('#dlgText').textContent = L.text; dlg.hidden = false;
    if (SAVE.settings.sound !== false && 'speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(L.text), v = VOICES[L.who] || (/Ines/.test(L.who) ? { pitch: 1.25, rate: 1.05 } : { pitch: 1, rate: 1 }); u.pitch = v.pitch; u.rate = v.rate; const en = speechSynthesis.getVoices().find((x) => /en[-_]GB/i.test(x.lang)); if (en) u.voice = en; speechSynthesis.speak(u); }
  };
  const nextLine = () => { i++; say(); };
  const key = (e) => { if (!OV.hidden) return; if (['KeyE', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) nextLine(); } };
  document.addEventListener('keydown', key, true); dlg.onclick = nextLine; say();
}
const PUZZLES = {
  /** Which hour's logins are unusual? Judge each hour against its own normal level, not against the busiest hour. */
  logins(done) {
    const normal = Array.from({ length: 24 }, (_, hr) => Math.round(4 + 46 * Math.exp(-((hr - 13) ** 2) / 18))), odd = 3;
    const pois = (m) => { let L = Math.exp(-m), k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; };
    const today = normal.map((m, hr) => (hr === odd ? m * 9 + 4 : Math.max(0, Math.round(m + (Math.random() - 0.5) * 2 * Math.sqrt(m) * 0.8))));
    void pois; const peak = today.indexOf(Math.max(...today.filter((_, i) => i !== odd)));
    const opts = [...new Set([odd, peak, 8, 20])].slice(0, 4).sort((a, b) => a - b);
    const cv = h('canvas', { width: 880, height: 300, style: 'width:100%;height:auto;border-radius:10px;background:#141c28' }), g = cv.getContext('2d'), mx = Math.max(...today, ...normal) * 1.1;
    g.font = '13px system-ui'; g.fillStyle = '#8b97a8'; for (let hr = 0; hr < 24; hr += 3) g.fillText(String(hr).padStart(2, '0') + ':00', 30 + hr * 35, 292);
    today.forEach((v, hr) => { const x = 30 + hr * 35, y = 270 - (v / mx) * 250; g.fillStyle = '#62b2f5'; g.fillRect(x, y, 26, 270 - y); });
    g.strokeStyle = '#ffc531'; g.lineWidth = 3; g.beginPath(); normal.forEach((v, hr) => { const x = 43 + hr * 35, y = 270 - (v / mx) * 250; hr ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    const out = h('div', {});
    const m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'DATA CENTRE · SERVER LOGINS'), h('h1', {}, 'Which hour is out of line?'), cv,
      h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:#62b2f5' }), 'logins yesterday, by hour'), h('span', {}, h('i', { style: 'background:#ffc531' }), 'the usual number at that hour (4-week average)')),
      out);
    out.append(h('div', { class: 'choices' }, opts.map((hr) => h('button', { class: 'btn', type: 'button', onclick: () => {
      const ok = hr === odd; if (ok) { SAVE.story.sharp = (SAVE.story.sharp || 0) + 1; persist(); }
      const z = (today[odd] - normal[odd]) / Math.sqrt(normal[odd]);
      out.replaceChildren(h('div', { class: 'eyebrow' }, ok ? 'Spot on' : `Not that one: it was ${String(odd).padStart(2, '0')}:00`),
        note('', `Judge each hour against its own normal, not against the busiest hour. ${String(peak).padStart(2, '0')}:00 has the most logins, but that hour is always busy. At 03:00 there were ${today[odd]} logins where ${normal[odd]} is usual. For counts like these the natural spread is about √${normal[odd]} ≈ ${Math.sqrt(normal[odd]).toFixed(1)}, so that is z ≈ ${z.toFixed(0)} standard deviations out. The badge on all of them: B-0417.`),
        h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); done(); } }, 'Continue')));
    } }, `${String(hr).padStart(2, '0')}:00`))));
    openOverlay(m, true);
  },
  /** Trilateration: three receivers, three noisy distances; click where the transmitter must be. The best answer is
   *  the least-squares point (minimising the squared misfit of all three distances), found by Gauss–Newton. */
  trilat(done) {
    const T = World.act1[2] ? [-237.6, -88] : [0, 0], R = [[-300, -45], [-175, -60], [-262, -172]];
    const d = R.map((r) => Math.hypot(r[0] - T[0], r[1] - T[1]) * (1 + (Math.random() - 0.5) * 0.08));
    let e = [-240, -80]; for (let it = 0; it < 30; it++) { let a = 0, b = 0, c = 0, gx = 0, gy = 0; R.forEach((r, k) => { const dx = e[0] - r[0], dy = e[1] - r[1], n = Math.hypot(dx, dy) || 1, res = n - d[k], jx = dx / n, jy = dy / n; a += jx * jx; b += jx * jy; c += jy * jy; gx += jx * res; gy += jy * res; }); const det = a * c - b * b; if (Math.abs(det) < 1e-9) break; e = [e[0] - (c * gx - b * gy) / det, e[1] - (a * gy - b * gx) / det]; }
    const W = 880, H = 440, x0 = -345, z0 = -225, sc = 2.2, P = (x, z) => [(x - x0) * sc, (z - z0) * sc], U = (px, py) => [px / sc + x0, py / sc + z0];
    const cv = h('canvas', { width: W, height: H, style: 'width:100%;height:auto;border-radius:10px;background:#141c28;cursor:crosshair' }), g = cv.getContext('2d');
    const draw = (click) => {
      g.clearRect(0, 0, W, H); g.strokeStyle = '#2c3a4f'; g.lineWidth = ROAD_W * sc; ROADS_H.forEach((r) => { g.beginPath(); g.moveTo(...P(r.x0, r.z)); g.lineTo(...P(r.x1, r.z)); g.stroke(); }); ROADS_V.forEach((r) => { g.beginPath(); g.moveTo(...P(r.x, r.z0)); g.lineTo(...P(r.x, r.z1)); g.stroke(); });
      R.forEach((r, k) => { const [x, y] = P(...r); g.strokeStyle = 'rgba(98,178,245,.55)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, d[k] * sc, 0, 7); g.stroke(); g.fillStyle = '#62b2f5'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.fillStyle = '#e8eef6'; g.font = '600 14px system-ui'; g.fillText(`${'ABC'[k]}: ${Math.round(d[k])} m`, x + 12, y - 10); });
      if (click) { const [x, y] = P(...click); g.fillStyle = '#ffc531'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); const [ex, ey] = P(...e); g.strokeStyle = '#3fd69a'; g.lineWidth = 3; g.beginPath(); g.arc(ex, ey, 10, 0, 7); g.stroke(); }
    };
    draw(null); const out = h('div', { class: 'sub' }, 'Click where you think the transmitter is.');
    cv.onclick = (ev) => {
      if (cv.dataset.done) return; cv.dataset.done = '1'; const r = cv.getBoundingClientRect(), click = U(((ev.clientX - r.left) / r.width) * W, ((ev.clientY - r.top) / r.height) * H); draw(click);
      const err = Math.hypot(click[0] - e[0], click[1] - e[1]), ok = err < 30; if (ok) { SAVE.story.sharp = (SAVE.story.sharp || 0) + 1; persist(); }
      out.replaceChildren(h('div', { class: 'eyebrow' }, ok ? `Within ${Math.round(err)} m of the best estimate` : `${Math.round(err)} m from the best estimate`),
        note('', 'Each distance puts the transmitter somewhere on a circle. With perfect measurements the three circles meet at one point; real signal strengths are noisy, so they almost never do. The best guess is the point that fits all three distances as well as possible: the least-squares point (green), which minimises the sum of squared differences between its distances and the measured ones. It is found by Gauss–Newton steps, the same idea behind GPS. Null is just east of it, on the road through Old Town.'),
        h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); done(); } }, 'Go there')));
    };
    openOverlay(h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no' }, 'RADIO RECEIVERS · LAST UPLOAD'), h('h1', {}, 'Where are the circles crossing?'), cv, out), true);
  },
};

/* ---- City emergencies (v0.28): storm, blackout, harbour flood ---- */
// Each starts with a world effect, asks one data decision, then a timed drive. Run through the mission engine.
let EM = null;
const EM_PLACES = {
  gauges: [{ name: 'Riverside', at: [1.6, 195] }, { name: 'Linear Lane', at: [-58.4, 30] }, { name: 'Bayes Bay', at: [61.6, -30] }, { name: 'Old Town', at: [-238.4, -150] }, { name: 'Tech Park', at: [120, -177.6] }],
  subs: [{ name: 'Northgate', at: [-150, -117.6] }, { name: 'Harbour', at: [180, -114.4] }, { name: 'Old Town', at: [-298.4, -30] }, { name: 'Riverside', at: [-118.4, 190] }],
  gates: { name: 'the harbour flood gates', at: [228, -117.6] },
};
const EMERGENCIES = {
  storm: { title: 'Flash-flood warning', alert: 'A storm is sitting over the city and the drains are filling. Five rain gauges report every ten minutes. Where will the water top 50 cm first? Get sandbags there.', puzzle: 'em-gauges', pay: 350, start: () => { World.weather.storm = true; }, end: (ok) => setTimeout(() => { World.weather.storm = false; }, ok ? 25000 : 60000) },
  blackout: { title: 'Blackout', alert: 'The lights just went out across the city. One of four substations has failed; reset it before the backup batteries run down.', puzzle: 'em-subs', pay: 350, start: () => { if (World.gameHour > 6 && World.gameHour < 19.5) World.sleepTo(20); World.blackout = true; }, end: (ok) => setTimeout(() => { World.blackout = false; }, ok ? 0 : 45000) },
  flood: { title: 'Harbour flood', alert: 'A storm surge is pushing up the harbour. The tide gauge has a day of readings. How high will the next high tide reach? Then shut the flood gates.', puzzle: 'em-tide', pay: 400, start: () => { World.flood.target = 0.45; }, end: (ok) => setTimeout(() => { World.flood.target = 0; }, ok ? 0 : 60000) },
};
function setupEmergencies() {
  let next = 240 + Math.random() * 60; const order = ['storm', 'blackout', 'flood']; let k = Math.floor(Math.random() * 3);
  World.frameHooks.push((dt) => {
    if (EM || !OV.hidden) return;
    const busy = World.missions?.m || (World.jobs && World.jobs.mode !== 'off') || World.pursuit?.patrol || World.race?.active || World.surf?.active || RUN;
    if (busy) return; next -= dt; if (next > 0) return;
    next = 420 + Math.random() * 180; startEmergency(order[k++ % 3]);
  });
  World.emergencyNow = (kind) => startEmergency(kind || order[k++ % 3]);
}
function startEmergency(kind) {
  const E = EMERGENCIES[kind]; E.start(); World.audio?.siren?.(false); World.audio?.ping?.();
  const m = { id: 'em-' + kind, no: '!', em: kind, title: E.title, blurb: E.alert, pay: E.pay, giver: [0, 0], stages: [{ type: 'puzzle', id: E.puzzle }, { type: 'goto', to: [0, 0], r: 9, limit: 150, text: '', drive: true }] };
  EM = { kind, m, E };
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no', style: 'color:#ff6f61' }, 'CITY EMERGENCY'), h('h1', {}, E.title), h('p', {}, E.alert), h('p', { class: 'sub' }, `Pays ${fmtCash(E.pay)} if you make it in time.`),
    h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: () => { closeOverlay(); E.end(false); EM = null; toast('Someone else will have to deal with it.'); } }, 'Ignore'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); if (World.jobs?.mode !== 'off') World.jobs.stop(''); World.pursuit?.stopAll(''); World.missions.start(m); } }, 'Respond')));
  openOverlay(box, true);
}
/** The puzzle sets where to drive: the right place, with less time if the call was wrong. */
function emTarget(place, ok, verb) { const g = EM.m.stages[1]; g.to = place.at; g.text = `${verb} ${place.name}`; g.limit = ok ? 150 : 100; }
const emModal = (kicker, title, body, opts, answer, why, onPick) => {
  const out = h('div', {}), m = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'case-no', style: 'color:#ff6f61' }, kicker), h('h1', {}, title), body, out);
  out.append(h('div', { class: 'choices' }, opts.map((o, i) => h('button', { class: 'btn', type: 'button', onclick: () => { const ok = i === answer; onPick(ok); out.replaceChildren(h('div', { class: 'eyebrow' }, ok ? 'Right call' : `Not quite: “${opts[answer]}”. You lose time getting there.`), note('', why), h('div', { class: 'controls' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { closeOverlay(); onPick.done(); } }, 'Go'))); } }, o))));
  openOverlay(m, true);
};
const lineChart = (series, w = 880, hh = 240, opts = {}) => {
  const cv = h('canvas', { width: w, height: hh, style: 'width:100%;height:auto;border-radius:10px;background:#141c28' }), g = cv.getContext('2d'), all = series.flatMap((s) => s.y), lo = opts.lo ?? Math.min(...all), hi = opts.hi ?? Math.max(...all), n = Math.max(...series.map((s) => s.y.length));
  const X = (i) => 40 + (i / (n - 1)) * (w - 60), Y = (v) => hh - 24 - ((v - lo) / (hi - lo || 1)) * (hh - 44);
  if (opts.line != null) { g.strokeStyle = '#ff6f61'; g.setLineDash([6, 5]); g.beginPath(); g.moveTo(40, Y(opts.line)); g.lineTo(w - 20, Y(opts.line)); g.stroke(); g.setLineDash([]); }
  series.forEach((s) => { g.strokeStyle = s.col; g.lineWidth = 2.5; g.beginPath(); s.y.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.stroke(); });
  // labels at the right-hand end, nudged apart so they never overlap
  const labs = series.map((s) => ({ s, y: Y(s.y[s.y.length - 1]) })).sort((a, b) => a.y - b.y); for (let i = 1; i < labs.length; i++) labs[i].y = Math.max(labs[i].y, labs[i - 1].y + 16);
  g.font = '600 13px system-ui'; g.textAlign = 'right'; labs.forEach((l) => { g.fillStyle = l.s.col; g.fillText(l.s.name, w - 22, l.y - 6); }); g.textAlign = 'left';
  return cv;
};
Object.assign(PUZZLES, {
  /** Five rain gauges: which crosses 50 cm first? Fit each one's trend (least squares) and extrapolate. */
  'em-gauges'(done) {
    const P = EM_PLACES.gauges, cols = ['#62b2f5', '#3fd69a', '#ffc531', '#cc79a7', '#ff9f43'];
    const first = Math.floor(Math.random() * 5), cur = P.map(() => 22 + Math.random() * 12), rate = P.map(() => 0.6 + Math.random() * 0.8);
    let hiCur = cur.indexOf(Math.max(...cur)); if (hiCur === first) { hiCur = (first + 1) % 5; cur[hiCur] = Math.max(...cur) + 4; }
    cur[hiCur] = Math.max(cur[hiCur], 36); rate[hiCur] = 0.35; cur[first] = 26 + Math.random() * 4; rate[first] = 2.6 + Math.random() * 0.6; // the highest now is rising slowly; the first to flood is lower but rising fast
    const series = P.map((p, i) => ({ name: p.name, col: cols[i], y: Array.from({ length: 7 }, (_, t) => +(cur[i] - rate[i] * (6 - t) + (Math.random() - 0.5) * 1.2).toFixed(1)) }));
    const fit = series.map((s) => { const n = s.y.length, xb = (n - 1) / 2, yb = s.y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0; s.y.forEach((v, t) => { sxy += (t - xb) * (v - yb); sxx += (t - xb) ** 2; }); const b = sxy / sxx, now = yb + b * (n - 1 - xb); return { b, now, eta: (50 - now) / Math.max(1e-6, b) * 10 }; });
    const ans = fit.reduce((bi, f, i) => (f.eta < fit[bi].eta ? i : bi), 0);
    emModal('STORM · RAIN GAUGES', 'Where does the water top 50 cm first?', h('div', {}, lineChart(series, 880, 260, { line: 50, lo: 0, hi: 55 }), h('p', { class: 'sub' }, 'Water depth in drains, cm, every 10 minutes for the last hour. The dashed line is 50 cm.')),
      P.map((p) => p.name), ans,
      `Fit a straight line to each gauge (least squares) and extrapolate: time to 50 cm = (50 − level now) ÷ rise per reading. ${P[ans].name} rises ${fit[ans].b.toFixed(1)} cm every 10 minutes and gets there in about ${Math.round(fit[ans].eta)} minutes. ${P[hiCur].name} is highest right now but rising only ${fit[hiCur].b.toFixed(1)} cm per reading, so about ${Math.round(fit[hiCur].eta)} minutes. The highest level now is not the first to flood: the trend is.`,
      Object.assign((ok) => emTarget(P[ans], ok, 'Get sandbags to'), { done }));
  },
  /** Four substations: which has failed? A lasting drop in the mean (a change point), not a one-off dip. */
  'em-subs'(done) {
    const P = EM_PLACES.subs, cols = ['#62b2f5', '#3fd69a', '#ffc531', '#cc79a7'], bad = Math.floor(Math.random() * 4), spike = (bad + 1 + Math.floor(Math.random() * 3)) % 4, cp = 19 + Math.floor(Math.random() * 4);
    const series = P.map((p, i) => ({ name: p.name, col: cols[i], y: Array.from({ length: 30 }, (_, t) => { let v = 60 + i * 6 + Math.sin(t / 4 + i) * 3 + (Math.random() - 0.5) * 6; if (i === bad && t >= cp) v = 10 + (Math.random() - 0.5) * 4; if (i === spike && t === 22) v = 6; return +v.toFixed(1); }) }));
    emModal('BLACKOUT · SUBSTATION LOAD', 'Which substation has failed?', h('div', {}, lineChart(series, 880, 280, { lo: 0 }), h('p', { class: 'sub' }, 'Load on each substation, MW, one reading a minute for the last half hour.')),
      P.map((p) => p.name), bad,
      `${P[bad].name} drops at minute ${cp} and stays down: the mean of the series shifts and does not come back. That is a change point. ${P[spike].name} dips once at minute 22 and recovers the next minute: a one-off outlier, like a meter glitch. Change-point methods such as CUSUM add up the deviations from the old mean: a lasting shift piles them up, a single spike does not.`,
      Object.assign((ok) => emTarget(P[bad], ok, 'Reset the substation in'), { done }));
  },
  /** The tide: periodic (12.4 h) plus a rising surge. Predict the next high tide's height. */
  'em-tide'(done) {
    const amp = 0.62, per = 12.42, ph = Math.random() * 6, tr = 0.028, base = 1.1;
    const y = Array.from({ length: 25 }, (_, t) => +(base + tr * t + amp * Math.sin((2 * Math.PI * t) / per + ph) + (Math.random() - 0.5) * 0.06).toFixed(2));
    let tp = 25; while (Math.cos((2 * Math.PI * tp) / per + ph) > 0.05 || Math.sin((2 * Math.PI * tp) / per + ph) < 0.9) tp += 0.05; // the next crest after now
    const pred = base + tr * tp + amp, prev = tp - per, lastPeak = Math.max(...y.filter((_, t) => Math.abs(t - prev) <= 2.5)), dayMax = Math.max(...y);
    const opts = [`${lastPeak.toFixed(2)} m, like the last high tide`, `${pred.toFixed(2)} m`, `${(pred + 0.45).toFixed(2)} m`, `${(y.reduce((a, b) => a + b, 0) / y.length).toFixed(2)} m, the day’s average`].map((o, i) => ({ o, i })).sort(() => Math.random() - 0.5);
    const ans = opts.findIndex((q) => q.i === 1);
    emModal('HARBOUR · TIDE GAUGE', 'How high will the next high tide reach?', h('div', {}, lineChart([{ name: 'Tide gauge', col: '#62b2f5', y }], 880, 240, { line: 2.0 }), h('p', { class: 'sub' }, 'Water level, metres, every hour for the last day. The harbour wall is 2.0 m (dashed).')),
      opts.map((q) => q.o), ans,
      `Split the series into its parts: a tide that repeats every 12.4 hours (amplitude about ${amp.toFixed(2)} m) and a surge that has been lifting the whole curve by about ${(tr * 100).toFixed(1)} cm an hour. The next crest is the tide’s peak on top of the trend at that time: ${pred.toFixed(2)} m, ${pred > 2 ? 'over' : 'close to'} the wall. Copying the last high tide (${lastPeak.toFixed(2)} m) misses the ${(tr * per * 100).toFixed(0)} cm the surge adds over one tidal cycle, and the day’s average ignores the tide altogether. The day’s highest reading so far was ${dayMax.toFixed(2)} m.`,
      Object.assign((ok) => emTarget(EM_PLACES.gates, ok, 'Shut'), { done }));
  },
});

/* ---- Doors ---- */
let doorBusy = false;
async function goThroughDoor() {
  if (doorBusy || !World.nearDoor) return; doorBusy = true;
  const fade = $('#fade'), slow = !World.S.reduceMotion; fade.classList.add('on');
  if (slow) await new Promise((r) => setTimeout(r, 300));
  const into = World.nearDoor === 'enter'; World.useDoor();
  if (slow) await new Promise((r) => setTimeout(r, 120));
  fade.classList.remove('on'); doorBusy = false;
  if (into && !SAVE.office) { SAVE.office = true; persist(); toast('The analysts’ floor: desks, coffee and colleagues. More to do here soon.'); }
}

/* ---- Boot ---- */
async function boot() {
  readTokens();
  try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch (e) {}
  World.S.reduceMotion = SAVE.settings.reduceMotion; World.S.quality = SAVE.settings.quality;
  World.init($('#scene'), CASES);
  SAVE.visited.forEach((v) => World.markVisited(v));
  Object.entries(SAVE.cases).forEach(([id, r]) => World.applyConsequence(id, r.cons || {}));
  World.listeners.visit.push((d) => { if (!SAVE.visited.includes(d.id)) { SAVE.visited.push(d.id); persist(); notify({ kicker: 'Fast travel unlocked', title: d.name, icon: '⇄', kind: 'travel' }); } });
  World.listeners.near.push((c) => {
    const pr = $('#prompt'); if (!c) { pr.hidden = true; $('#talk').hidden = true; return; }
    const r = SAVE.cases[c.id]; $('#promptWho').textContent = `Talk to ${c.citizen}`; $('#promptWhat').textContent = `${c.title}${r ? ' · ' + '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars) + ' · replay' : ''}`; pr.hidden = false; if (coarse) { $('#talk').hidden = false; $('#talk').textContent = 'Talk'; }
  });
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse) { $('#joy').hidden = false; $('#keys').textContent = 'Joystick to walk · drag to look'; }
  $('#talk').onclick = () => { if (World.field && World.field.near >= 0) World.fieldInteract(); else if (World.nearCase) talkTo(World.nearCase.id); else if (World.nearDoor) goThroughDoor(); else if (World.nearPortal) enterSurf(); };
  // field work: its E prompt, the batch button and the way back to the case file
  $('#fieldBatch').onclick = () => { if (!World.fieldPlayBatch()) toast(World.field?.kind === 'sky' ? 'Stand at the observatory door to use the telescope' : 'Stand in front of the claw machine to play'); };
  $('#fieldCase').onclick = () => { if (RUN) { $('#fieldHud').hidden = true; renderCase(); } };
  let fieldPromptOn = false;
  World.frameHooks.push(() => {
    const fp = OV.hidden && World.field ? World.field.prompt() : null, pr = $('#prompt');
    if (fp) { $('#promptWho').textContent = fp.who; $('#promptWhat').textContent = fp.what; pr.hidden = false; fieldPromptOn = true; if (coarse) { $('#talk').hidden = false; $('#talk').textContent = World.field.kind === 'claw' ? 'Play' : World.field.kind === 'sky' ? 'Observe' : 'Ask'; } }
    else if (fieldPromptOn) { fieldPromptOn = false; if (!World.nearCase) { pr.hidden = true; $('#talk').hidden = true; } }
    if (RUN && RUN.field && RUN.field.started && OV.hidden && World.field) $('#fieldBatch').disabled = World.field.near < 0;
  });
  // the Bureau's door: fade out, step through, fade in
  const doorP = $('#doorPrompt'), doorWho = doorP.querySelector('.who'), doorWhat = doorP.querySelector('.what'); let lastDoor = null;
  World.frameHooks.push(() => {
    const d = OV.hidden && !World.nearCase ? World.nearDoor : null; doorP.hidden = !d;
    if (d !== lastDoor) { lastDoor = d; if (d) { doorWho.textContent = d === 'enter' ? 'Enter the Bureau' : 'Go outside'; doorWhat.textContent = d === 'enter' ? 'The analysts’ floor' : 'Back to Bureau Plaza'; } if (coarse && !World.nearCase) { $('#talk').hidden = !d; $('#talk').textContent = d === 'enter' ? 'Enter' : d === 'exit' ? 'Go out' : 'Talk'; } }
  });
  // driving: F (or the Drive button on touch screens) to get in and out
  $('#drive').onclick = () => World.toggleCar?.();
  World.listeners.car?.push((st) => {
    if (st === 'blocked') toast('No room to get out here. Move the car a little.');
    if (st === 'in' && !SAVE.drove) { SAVE.drove = true; persist(); toast(coarse ? 'Joystick to drive · Get out button to stop' : 'W accelerate · S brake and reverse · A D steer · Space handbrake · F get out'); }
  });
  const carP = $('#carPrompt'), carWho = carP.querySelector('.who'), speedo = $('#speedo'), speedNum = $('#speedNum'), speedHint = $('#speedHint'), driveBtn = $('#drive'); let lastName = '';
  World.frameHooks.push(() => {
    const drv = !!World.driving, canDrive = !drv && World.nearCar && !World.nearCase && OV.hidden;
    carP.hidden = !canDrive; speedo.hidden = !drv;
    const name = World.carName || ''; if (canDrive && name !== lastName) { lastName = name; carWho.textContent = `Drive the ${name}`; }
    if (drv) { speedNum.textContent = String(Math.round(Math.abs(World.speed) * 3.6)); speedHint.textContent = World.exiting ? 'Stopping to get out…' : `F get out · Space handbrake / drift · Shift nitro · H ${/police|ambulance|fire/.test(World.carName) ? 'siren' : 'horn'} · Q radio`; }
    if (coarse) { driveBtn.hidden = !(drv || canDrive) || !OV.hidden; driveBtn.textContent = drv ? 'Get out' : 'Drive'; }
  });
  $('#btnMap').onclick = showMap; $('#btnJournal').onclick = () => showJournal(); $('#minimap').onclick = showMap;
  addEventListener('keydown', (e) => {
    if (e.target.matches && e.target.matches('input, textarea, select')) return;
    if (!OV.hidden) { if (predictionModalOpen()) return; if (e.code === 'Escape') { if (RUN) { const f = OV.querySelector('footer'); f ? confirmLeave(f) : closeOverlay(); } else closeOverlay(); } return; }
    if (e.code === 'KeyE' && World.field && World.field.near >= 0) World.fieldInteract();
    else if (e.code === 'KeyE' && World.nearCase && !World.S.talking) talkTo(World.nearCase.id);
    else if (e.code === 'KeyE' && !e.repeat && World.nearDoor && !World.S.talking && OV.hidden) goThroughDoor();
    else if (e.code === 'KeyE' && !e.repeat && World.nearPortal) enterSurf();
    else if (e.code === 'KeyE' && !e.repeat && nearMission) World.missionStart();
    else if (e.code === 'KeyE' && !e.repeat && nearVenue) openVenue();
    else if (e.code === 'KeyE' && !e.repeat && World.streetNear) World.streetAsk();
    if (e.code === 'KeyQ' && !e.repeat && World.driving) World.showRadio?.();
    if (World.surf?.active && !e.repeat) { if (e.code === 'KeyR') World.surfRespawn(); if (e.code === 'KeyT') World.surfRestart(); if (e.code === 'KeyX') leaveSurf(); if (e.code === 'KeyL') { SAVE.surf.lens = !SAVE.surf.lens; persist(); } if (e.code === 'KeyG') { World.surf.assist = !World.surf.assist; toast(World.surf.assist ? 'Assist on: the camera aims for you' : 'Assist off: aim with the mouse (or ← →)'); } }
    if (e.code === 'KeyF' && !e.repeat && !World.S.talking) World.toggleCar?.();
    if (e.code === 'KeyR' && !e.repeat && World.driving && (World.raceCanStart || World.race?.active)) World.raceStart();
    if (e.code === 'KeyT' && !e.repeat && World.driving && !World.surf?.active && !World.missions?.m) { if (World.carKind === 'police') World.patrolToggle(); else World.jobToggle(); }
    if (/^Digit[123]$/.test(e.code) && World.jobs?.mode === 'taxi') World.jobChoose(+e.code.slice(5) - 1);
    if (e.code === 'KeyM') showMap(); if (e.code === 'KeyJ') showJournal();
  });
  const mm = $('#minimap'); let acc = 0, keysT = 0; World.frameHooks.push((dt) => { acc += dt; keysT += dt; if (keysT > 40) $('#keys').classList.add('fade'); updateWorldLabels(); if (acc > 0.1) { acc = 0; drawMinimap(mm); updateObjective(); if (World.S.perf) { const i = World.info(); $('#perf').hidden = false; $('#perf').textContent = `${i.fps} fps · cpu ${i.cpuMs} ms\n${i.calls} draw calls · ${(i.tris / 1000).toFixed(0)}k tris\n${i.geometries} geos · ${i.textures} tex · ${i.programs} shaders\nquality ${i.quality} · crowd ${i.crowd}`; } else $('#perf').hidden = true; } });
  SAVE.finds = SAVE.finds || []; World.setCollected?.(SAVE.finds);
  const hoodSeen = {}; World.listeners.area?.push((hd) => { if (hd && Date.now() - (hoodSeen[hd.id] || 0) > 90000) { hoodSeen[hd.id] = Date.now(); notify({ kicker: 'Now entering', title: hd.name, icon: '⌂', kind: 'travel' }); } });
  setupRace(coarse); setupSurf(coarse); setupJobs(coarse); setupPursuit(coarse); setupShops(coarse); setupStreet(); setupStunts(); setupRadio(); setupThrills(coarse); setupMissions(coarse); setupEmergencies(); $('#cash').onclick = showWallet;
  World.listeners.collect?.push((id) => { if (!SAVE.finds.includes(id)) { SAVE.finds.push(id); persist(); updateHUD(); pay(50, 'find', 'Data Card found'); const f = FINDS[id]; notify({ kicker: `Data Card ${SAVE.finds.length}/12 · ${f.year}`, title: f.title, icon: '◆', kind: 'find' }); } });
  const snd = SAVE.settings.sound !== false; World.audio?.setEnabled(snd, SAVE.settings.volume ?? 0.7); $('#btnSound').setAttribute('aria-pressed', String(snd));
  $('#btnSound').onclick = () => { const on = $('#btnSound').getAttribute('aria-pressed') !== 'true'; SAVE.settings.sound = on; persist(); World.audio?.unlock(); World.audio?.setEnabled(on, SAVE.settings.volume ?? 0.7); $('#btnSound').setAttribute('aria-pressed', String(on)); };
  updateHUD(); updateObjective();
  if (!SAVE.intro) showIntro();
  else if (SAVE.character && SAVE.character !== 'analyst') World.setPlayerCharacter?.(SAVE.character);
  window.__dp = { openCase, talkTo, World, SAVE: () => SAVE, RUN: () => RUN, CASES, Analytics, DISTRICTS };
}

export { boot, SAVE, toast, updateHUD, openCase, showJournal, showMap };
