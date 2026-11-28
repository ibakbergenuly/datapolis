// Phase 0: the v1 world, ported to three.js 0.186 as an ES module (light units scaled by π for physical lighting).
import * as THREE from 'three';
import { DS } from '../legacy/engine.js';
/* ===================== World: the 3D city ===================== */
const DISTRICTS = [
  { id: 'chance', name: 'Chance Market', borough: 'Uncertainty', topic: 'Probabilistic reasoning', x: -60, z: -50, rx: 14, rz: 14, pal: [0xe59a7f, 0xf0b493, 0xd27e6c, 0xe8a98a], caseId: 'bank', tier: 'free' },
  { id: 'boot', name: 'Bootstrap Bazaar', borough: 'Uncertainty', topic: 'Computational statistics', x: 0, z: -64, rx: 14, rz: 14, pal: [0xe2b45c, 0xd6a043, 0xeec778, 0xc99a4a], caseId: 'boot', tier: 'free' },
  { id: 'bayes', name: 'Bayes Bay', borough: 'Uncertainty', topic: 'Bayesian inference', x: 60, z: -50, rx: 14, rz: 14, pal: [0x5fb3b3, 0x7ec7c1, 0x4b9ba7, 0x91d1c6], caseId: 'claw', tier: 'free' },
  { id: 'linear', name: 'Linear Lane', borough: 'Learning', topic: 'Linear algorithms', x: -60, z: 52, rx: 14, rz: 14, pal: [0xa99fcb, 0x9189b9, 0xbdb4dd, 0x8c82ad], caseId: 'rent', tier: 'free' },
  { id: 'cove', name: 'Cluster Cove', borough: 'Learning', topic: 'Unsupervised learning', x: 0, z: 57, rx: 24, rz: 15, pal: [0x80d0a8, 0x67bd94, 0x9bdfbd, 0x5aa883], caseId: 'docks', tier: 'pass' },
  { id: 'court', name: 'Courthouse', borough: 'Learning', topic: 'Model validation', x: 60, z: 52, rx: 14, rz: 14, pal: [0xd9cbab, 0xc8b693, 0xe7dbc0, 0xbfae8c], caseId: 'camera', tier: 'pass' },
];
const ROADS_H = [ { z: -50, x0: -104, x1: 82 }, { z: 0, x0: -104, x1: 104 }, { z: 50, x0: -104, x1: 104 } ];
const ROADS_V = [ { x: -60, z0: -104, z1: 72 }, { x: 0, z0: -104, z1: 72 }, { x: 60, z0: -104, z1: 72 } ];
const ROAD_W = 9;
const BOUNDS = { x0: -104, x1: 104, z0: -104, z1: 71 };
const BAY = { x0: 82, x1: 130, z0: -80, z1: -22 };

const World = (() => {
  let renderer, scene, camera, sun, hemi, clock;
  const colliders = []; // {x0,x1,z0,z1,h}
  const citizens = {}; // caseId -> {group, beacon, ring, pos}
  const dyn = {};      // per-consequence objects
  const S = { yaw: 0.77, pitch: 0.42, dist: 12, keys: {}, paused: false, t: 0.18, reduceMotion: false, quality: 'high', joy: [0, 0] };
  let player, legs = [], walkPhase = 0, playerYaw = Math.PI;
  let peds, pedHeads, pedData = [], cars, carTops, carData = [];
  let bldgMat, lampMat, beaconMats = [];
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const listeners = { near: [], visit: [] };
  let nearCase = null; const visited = new Set();
  const R = DS.rng(20261128);

  const lam = (c, o = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, o));
  function box(w, h, d, mat, x, y, z, parent = scene, cast = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
  }
  function addCollider(x, z, w, d, h = 10) { colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h }); }

  function onRoad(x0, x1, z0, z1, m = 1.5) {
    for (const r of ROADS_H) if (z1 > r.z - ROAD_W / 2 - m && z0 < r.z + ROAD_W / 2 + m && x1 > r.x0 && x0 < r.x1) return true;
    for (const r of ROADS_V) if (x1 > r.x - ROAD_W / 2 - m && x0 < r.x + ROAD_W / 2 + m && z1 > r.z0 && z0 < r.z1) return true;
    return false;
  }
  function inDistrict(x0, x1, z0, z1, m = 3) { return DISTRICTS.find((d) => x1 > d.x - d.rx - m && x0 < d.x + d.rx + m && z1 > d.z - d.rz - m && z0 < d.z + d.rz + m); }
  function nearestDistrict(x, z) { let b = null, bd = 1e9; DISTRICTS.forEach((d) => { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; b = d; } }); return [b, bd]; }

  function signTexture(lines, w = 512, h = 160, bg = '#0e1726', fg = '#e8edf4', accent = '#ffc531') {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = accent; g.fillRect(0, 0, w, 10);
    g.fillStyle = accent; g.font = '600 26px "Barlow Condensed", "Arial Narrow", sans-serif'; g.textBaseline = 'top';
    g.fillText(lines[0].toUpperCase(), 22, 26);
    g.fillStyle = fg; g.font = '700 62px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillText(lines[1], 20, 58);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }
  function addSign(lines, x, z, faceX, faceZ, scale = 1, h = 4.2, colors) {
    const tex = signTexture(lines, 512, 160, ...(colors || []));
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, h, 6), lam(0x2a3448)); pole.position.y = h / 2; g.add(pole);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(4.8 * scale, 1.5 * scale), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    p.position.y = h + 0.6 * scale; g.add(p); g.position.set(x, 0, z); g.lookAt(faceX, 0, faceZ); scene.add(g); return g;
  }
  function person(bodyColor, skin = 0xe0b89a, scale = 1) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 1.05, 10), lam(bodyColor)); body.position.y = 1.25; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), lam(skin)); head.position.y = 2.05; head.castShadow = true; g.add(head);
    const lg = [];
    for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.75, 0.24), lam(0x253046)); l.geometry.translate(0, -0.375, 0); l.position.set(0.17 * s, 0.75, 0); l.castShadow = true; g.add(l); lg.push(l); }
    g.scale.setScalar(scale); g.userData.legs = lg; return g;
  }

  function windowTextures() {
    const mk = (emissive) => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
      g.fillStyle = emissive ? '#000' : '#fff'; g.fillRect(0, 0, 64, 128);
      for (let r = 0; r < 8; r++) for (let k = 0; k < 4; k++) {
        const on = ((r * 7 + k * 13) % 5) !== 0;
        g.fillStyle = emissive ? (on ? '#ffd88a' : '#000') : '#a9b6c6';
        g.fillRect(6 + k * 14, 16 + r * 14, 8, 8);
      }
      const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; return t;
    };
    return [mk(false), mk(true)];
  }

  function buildGround() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), lam(0xaebba3)); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const roadMat = lam(0x3b4251), walkMat = lam(0xd3d5cc), lineMat = lam(0xf1e3a0);
    const flat = (w, d, mat, x, z, y = 0.02) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); return m; };
    ROADS_H.forEach((r) => { const L = r.x1 - r.x0, cx = (r.x0 + r.x1) / 2; flat(L, ROAD_W + 4, walkMat, cx, r.z, 0.015); flat(L, ROAD_W, roadMat, cx, r.z, 0.03); });
    ROADS_V.forEach((r) => { const L = r.z1 - r.z0, cz = (r.z0 + r.z1) / 2; flat(ROAD_W + 4, L, walkMat, r.x, cz, 0.016); flat(ROAD_W, L, roadMat, r.x, cz, 0.031); });
    // dashed centre lines (instanced)
    const dashes = []; ROADS_H.forEach((r) => { for (let x = r.x0 + 3; x < r.x1 - 2; x += 6) if (!ROADS_V.some((v) => Math.abs(v.x - x) < 6)) dashes.push([x, r.z, 0]); });
    ROADS_V.forEach((r) => { for (let z = r.z0 + 3; z < r.z1 - 2; z += 6) if (!ROADS_H.some((h) => Math.abs(h.z - z) < 6)) dashes.push([r.x, z, 1]); });
    const dm = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.2, 0.22), lineMat, dashes.length);
    dashes.forEach(([x, z, v], i) => { tmpQ.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, v ? Math.PI / 2 : 0)); tmpM.compose(tmpP.set(x, 0.045, z), tmpQ, tmpS.set(1, 1, 1)); dm.setMatrixAt(i, tmpM); });
    scene.add(dm);
    // plaza
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(21, 48), lam(0xd9d2c2)); plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.05; plaza.receiveShadow = true; scene.add(plaza);
    const inner = new THREE.Mesh(new THREE.RingGeometry(7, 8, 48), lam(0xffc531)); inner.rotation.x = -Math.PI / 2; inner.position.y = 0.06; scene.add(inner);
    // district squares
    DISTRICTS.forEach((d) => { const m = flat(d.rx * 2 - 2, d.rz * 2 - 2, lam(new THREE.Color(d.pal[2]).lerp(new THREE.Color(0xffffff), 0.55)), d.x, d.z, 0.05); m.receiveShadow = true; });
    // water: river + bay
    const water = lam(0x3f7fa8, { emissive: 0x0d2233 });
    flat(420, 40, water, 0, 94, 0.07); flat(BAY.x1 - BAY.x0, BAY.z1 - BAY.z0, water, (BAY.x0 + BAY.x1) / 2, (BAY.z0 + BAY.z1) / 2, 0.07);
    const quay = lam(0x8a8f99); box(420, 0.5, 1.2, quay, 0, 0, 73.4, scene, false); box(1.2, 0.5, BAY.z1 - BAY.z0, quay, BAY.x0 - 0.6, 0, (BAY.z0 + BAY.z1) / 2, scene, false);
    colliders.push({ x0: BAY.x0 - 1, x1: BAY.x1, z0: BAY.z0, z1: BAY.z1, h: 0.4 });
  }

  function buildBuildings() {
    const [map, emap] = windowTextures();
    bldgMat = new THREE.MeshLambertMaterial({ map, emissiveMap: emap, emissive: 0xffffff, emissiveIntensity: 0 });
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const uv = geo.attributes.uv; for (let i = 8; i < 16; i++) uv.setXY(i, 0.5, 0.98); uv.needsUpdate = true;
    const list = [];
    const neutral = [0xc9c3b6, 0xb7c0c8, 0xd4cbbd, 0xaab4bf, 0xc2b8c9, 0xbfc9b6];
    for (let gx = -98; gx <= 98; gx += 11) for (let gz = -98; gz <= 66; gz += 11) {
      const x = gx + R.uniform(-2, 2), z = gz + R.uniform(-2, 2), w = R.uniform(6, 9), d = R.uniform(6, 9);
      const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
      if (x0 < BOUNDS.x0 + 2 || x1 > BOUNDS.x1 - 2 || z0 < BOUNDS.z0 + 2 || z1 > BOUNDS.z1 - 1) continue;
      if (onRoad(x0, x1, z0, z1)) continue;
      if (Math.hypot(x, z) < 27) continue;
      if (inDistrict(x0, x1, z0, z1)) continue;
      if (x1 > BAY.x0 - 3 && z1 > BAY.z0 && z0 < BAY.z1) continue;
      if (Math.abs(x) > 92 && Math.abs(z) < 14) continue; // gates
      const [nd, dist] = nearestDistrict(x, z);
      let color, h;
      if (dist < 34) { color = R.pick(nd.pal); h = nd.id === 'court' ? R.uniform(5, 9) : R.uniform(6, 15); }
      else if (Math.hypot(x, z) < 48) { color = R.pick(neutral); h = R.uniform(13, 30); }
      else { color = R.pick(neutral); h = R.uniform(5, 14); }
      list.push({ x, z, w, d, h, color });
    }
    const im = new THREE.InstancedMesh(geo, bldgMat, list.length); im.castShadow = true; im.receiveShadow = true;
    const col = new THREE.Color();
    list.forEach((b, i) => { tmpM.compose(tmpP.set(b.x, 0, b.z), tmpQ.identity(), tmpS.set(b.w, b.h, b.d)); im.setMatrixAt(i, tmpM); im.setColorAt(i, col.set(b.color)); addCollider(b.x, b.z, b.w, b.d, b.h); });
    im.instanceColor.needsUpdate = true; scene.add(im);
    // roofs
    const rim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(0x5d6577), list.length); rim.castShadow = true;
    list.forEach((b, i) => { tmpM.compose(tmpP.set(b.x, b.h + 0.15, b.z), tmpQ.identity(), tmpS.set(b.w * 0.9, 0.3, b.d * 0.9)); rim.setMatrixAt(i, tmpM); });
    scene.add(rim);
    return list;
  }

  function buildTreesLamps() {
    const spots = [];
    ROADS_H.forEach((r) => { for (let x = r.x0 + 6; x < r.x1 - 4; x += 13) for (const s of [-1, 1]) spots.push([x + R.uniform(-1, 1), r.z + s * 7.2]); });
    ROADS_V.forEach((r) => { for (let z = r.z0 + 6; z < r.z1 - 4; z += 13) for (const s of [-1, 1]) spots.push([r.x + s * 7.2, z + R.uniform(-1, 1)]); });
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 9) spots.push([Math.cos(a) * 19, Math.sin(a) * 19]);
    const trees = spots.filter(([x, z]) => !onRoad(x - 0.6, x + 0.6, z - 0.6, z + 0.6, 0.3) && !colliders.some((c) => x > c.x0 - 1 && x < c.x1 + 1 && z > c.z0 - 1 && z < c.z1 + 1) && !inDistrict(x, x, z, z, 0) && !(x > BAY.x0 - 2 && z > BAY.z0 && z < BAY.z1) && z < 71);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.24, 1.6, 6), lam(0x7a5a3e), trees.length);
    const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 3.4, 7), lam(0x5f9a62), trees.length); crown.castShadow = true; trunk.castShadow = true;
    const col = new THREE.Color();
    trees.forEach(([x, z], i) => { const s = R.uniform(0.8, 1.25); tmpM.compose(tmpP.set(x, 0.8 * s, z), tmpQ.identity(), tmpS.set(s, s, s)); trunk.setMatrixAt(i, tmpM); tmpM.compose(tmpP.set(x, (1.6 + 1.7) * s, z), tmpQ.identity(), tmpS.set(s, s, s)); crown.setMatrixAt(i, tmpM); crown.setColorAt(i, col.setHSL(0.3 + R.uniform(-0.04, 0.05), 0.35, 0.42 + R.uniform(-0.06, 0.06))); colliders.push({ x0: x - 0.4, x1: x + 0.4, z0: z - 0.4, z1: z + 0.4, h: 3 }); });
    crown.instanceColor.needsUpdate = true; scene.add(trunk, crown);
    const lamps = [];
    ROADS_H.forEach((r) => { for (let x = r.x0 + 10; x < r.x1; x += 20) lamps.push([x, r.z + 5.6]); });
    ROADS_V.forEach((r) => { for (let z = r.z0 + 10; z < r.z1; z += 20) lamps.push([r.x - 5.6, z]); });
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 5), lam(0x30394a), lamps.length);
    lampMat = new THREE.MeshLambertMaterial({ color: 0xfff2c4, emissive: 0xffd47a, emissiveIntensity: 0.1 });
    const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 8, 6), lampMat, lamps.length);
    lamps.forEach(([x, z], i) => { tmpM.compose(tmpP.set(x, 2.2, z), tmpQ.identity(), tmpS.set(1, 1, 1)); pole.setMatrixAt(i, tmpM); tmpM.compose(tmpP.set(x, 4.5, z), tmpQ.identity(), tmpS.set(1, 1, 1)); bulb.setMatrixAt(i, tmpM); });
    scene.add(pole, bulb);
  }

  function buildLandmarks() {
    // Bureau HQ in the plaza
    const navy = lam(0x24365a), yel = lam(0xffc531);
    box(12, 20, 10, navy, 13, 0, -13); box(12.2, 1.2, 10.2, yel, 13, 13, -13, scene, false); box(4, 3, 0.4, lam(0x9fc4e8, { emissive: 0x1b3550 }), 13, 0, -7.9, scene, false);
    addCollider(13, -13, 12, 10, 20);
    addSign(['City Data Bureau', 'Bureau HQ'], 6.5, -7, 0, 6, 0.9, 3.4);
    // central data obelisk
    const ob = box(1.6, 7, 1.6, lam(0x1d2d48, { emissive: 0x0a1424 }), 0, 0, 0); addCollider(0, 0, 2.4, 2.4, 7);
    dyn.obelisk = box(1.7, 0.5, 1.7, lam(0xffc531, { emissive: 0x3a2a00 }), 0, 7, 0, scene, false);
    // borough gates (next builds)
    for (const s of [-1, 1]) {
      const x = s * 101; const gate = lam(0xff8a3d);
      for (let k = -3; k <= 3; k++) box(0.5, 1.2, 1.1, k % 2 ? gate : lam(0xf2f2f2), x, 0, k * 1.3, scene, false);
      addCollider(x, 0, 2, 12, 2);
      addSign(s < 0 ? ['Foundations borough · next build', 'Workshop Alley'] : ['Scale & Ship borough · next build', 'Warehouse Docks'], x - s * 3, 7, x - s * 20, 7, 0.9, 3.2, ['#2b1a0c', '#ffe9d6', '#ff8a3d']);
    }
    // district signs
    DISTRICTS.forEach((d) => { const sx = d.x - d.rx + 3.5, sz = d.z + (d.z < 0 ? d.rz - 3 : -d.rz + 3); addSign([d.borough + ' borough', d.name], sx, sz, d.x, d.z + (d.z < 0 ? 30 : -30), 0.95, 3.6); });

    // Chance Market: Harbour Savings bank with alert board and a queue
    const bx = -71, bz = -61; box(11, 9, 8, lam(0xf3eee4), bx, 0, bz); box(11.4, 0.8, 8.4, lam(0xd27e6c), bx, 9, bz, scene, false);
    for (let k = -2; k <= 2; k++) box(0.6, 7, 0.6, lam(0xffffff), bx + k * 2.2, 0, bz + 4.3);
    addCollider(bx, bz, 11.4, 9.4, 9);
    const alertMat = new THREE.MeshBasicMaterial({ color: 0xff4b3e }); dyn.bankAlert = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.3), alertMat); dyn.bankAlert.position.set(bx, 10.6, bz + 4.25); scene.add(dyn.bankAlert);
    dyn.bankAlertMat = alertMat;
    dyn.bankQueue = []; for (let i = 0; i < 9; i++) { const p = person([0x6b7fa8, 0xa86b6b, 0x7aa86b, 0x9a7ab0][i % 4]); p.position.set(bx + 3 - i * 1.05, 0, bz + 6.5 + (i % 2) * 0.3); p.rotation.y = Math.PI / 2; scene.add(p); dyn.bankQueue.push(p); }

    // Bootstrap Bazaar: stalls
    dyn.stalls = []; dyn.lanterns = [];
    const stallCols = [0xd6a043, 0xc9563f, 0x4b9ba7, 0x8c82ad, 0x67bd94, 0xe2b45c];
    const stall = (x, z, c, hidden) => { const g = new THREE.Group(); box(3, 1, 2, lam(0x8a6a4a), 0, 0, 0, g); box(3.4, 0.25, 2.4, lam(c), 0, 2.6, 0, g); for (const sx of [-1.5, 1.5]) box(0.15, 2.6, 0.15, lam(0x5a4632), sx, 0, -1, g); g.position.set(x, 0, z); g.visible = !hidden; scene.add(g); return g; };
    [[-9, -71], [-9, -66], [-9, -61], [9, -71], [9, -66], [9, -61]].forEach(([x, z], i) => { dyn.stalls.push(stall(x, z, stallCols[i], i >= 3)); addCollider(x, z, 3.2, 2.2, 2); });
    const lanMat = new THREE.MeshBasicMaterial({ color: 0xffcf6a });
    for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), lanMat); const t = i / 25; m.position.set(-9 + 18 * t, 4.2 - Math.sin(t * Math.PI) * 0.8, -75); m.visible = false; scene.add(m); dyn.lanterns.push(m); }

    // Bayes Bay: claw-machine arcade on the quay
    const ax = 74, az = -40; box(5, 4.4, 4, lam(0x4b9ba7), ax, 0, az); addCollider(ax, az, 5, 4, 4.4);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, 1.4), new THREE.MeshLambertMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.55 })); glass.position.set(ax - 1.2, 2.2, az + 2.4); scene.add(glass);
    box(1.6, 1.3, 1.4, lam(0xff6f9a), ax - 1.2, 0, az + 2.4);
    dyn.arcadeSign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1), new THREE.MeshBasicMaterial({ color: 0x55606f })); dyn.arcadeSign.position.set(ax, 5.1, az + 2.05); scene.add(dyn.arcadeSign);
    dyn.balloons = []; for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), lam([0xff6f61, 0xffc531, 0x56b4e9, 0x3fd69a, 0xcc79a7, 0xe69f00][i])); b.position.set(ax - 2.4 + i * 0.95, 6.3 + (i % 2) * 0.5, az + 2.2); b.visible = false; scene.add(b); dyn.balloons.push(b); }

    // Linear Lane: riverside terrace; fair-rent tags appear after the case
    dyn.rentTags = [];
    // Courthouse with columns and the traffic camera
    const cx = 71, cz = 61; box(14, 7, 8, lam(0xe7dbc0), cx, 0, cz); const ped = new THREE.Mesh(new THREE.ConeGeometry(8.6, 2.6, 4), lam(0xc8b693)); ped.rotation.y = Math.PI / 4; ped.scale.set(1, 1, 0.62); ped.position.set(cx, 8.3, cz); ped.castShadow = true; scene.add(ped);
    for (let k = -3; k <= 3; k++) box(0.7, 6.4, 0.7, lam(0xffffff), cx + k * 2, 0, cz - 4.6);
    addCollider(cx, cz, 14.4, 10, 9);
    box(0.2, 5, 0.2, lam(0x30394a), 52, 0, 44); box(0.9, 0.6, 0.6, lam(0x30394a), 52, 5, 44, scene, false);
    dyn.camLight = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4b3e })); dyn.camLight.position.set(52, 5.3, 44.35); scene.add(dyn.camLight);
    addCollider(52, 44, 0.6, 0.6, 5);
    dyn.docks = new THREE.Group(); scene.add(dyn.docks); dyn.trips = null;
  }

  function buildCitizens(cases) {
    const diffCol = { 1: 0x3fd69a, 2: 0xffc531, 3: 0xff6f61 };
    cases.forEach((c) => {
      const d = DISTRICTS.find((x) => x.id === c.district);
      const p = person(c.coat || 0x3a6ea5, c.skin || 0xd9b08c, 1.05);
      const px = d.x + (c.spot ? c.spot[0] : 4), pz = d.z + (c.spot ? c.spot[1] : 3);
      p.position.set(px, 0, pz); p.rotation.y = Math.atan2(d.x - px, d.z - pz); scene.add(p);
      const bm = new THREE.MeshLambertMaterial({ color: diffCol[c.difficulty], emissive: diffCol[c.difficulty], emissiveIntensity: 0.55 }); beaconMats.push(bm);
      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.62), bm); beacon.position.set(px, 4.1, pz); scene.add(beacon);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.75, 32), new THREE.MeshBasicMaterial({ color: diffCol[c.difficulty], transparent: true, opacity: 0.75 })); ring.rotation.x = -Math.PI / 2; ring.position.set(px, 0.08, pz); scene.add(ring);
      addCollider(px, pz, 1, 1, 2.2);
      citizens[c.id] = { group: p, beacon, ring, pos: [px, pz], c };
    });
  }

  function buildCrowd() {
    const N = 42; const roads = [...ROADS_H.map((r) => ({ h: 1, r })), ...ROADS_V.map((r) => ({ h: 0, r }))];
    peds = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.36, 1.5, 7), lam(0xffffff), N); pedHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 8, 6), lam(0xd8b493), N);
    peds.castShadow = true; const col = new THREE.Color();
    for (let i = 0; i < N; i++) { const rd = R.pick(roads); const len = rd.h ? rd.r.x1 - rd.r.x0 : rd.r.z1 - rd.r.z0; pedData.push({ rd, s: R.uniform(0, len), side: R.pick([-1, 1]) * R.uniform(5.2, 6.2), v: R.uniform(1, 1.6) * R.pick([-1, 1]), len }); peds.setColorAt(i, col.setHSL(R.u(), 0.35, 0.5)); }
    peds.instanceColor.needsUpdate = true; scene.add(peds, pedHeads);
    const C = 16; cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1, 3.8), lam(0xffffff), C); carTops = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.7, 2), lam(0x2b3446), C); cars.castShadow = true;
    const carCols = [0xff6f61, 0x56b4e9, 0xffc531, 0xf2f2f2, 0x3fd69a, 0x8c82ad, 0x2b3446];
    for (let i = 0; i < C; i++) { const rd = R.pick(roads); const len = rd.h ? rd.r.x1 - rd.r.x0 : rd.r.z1 - rd.r.z0; const dir = R.pick([-1, 1]); carData.push({ rd, s: R.uniform(0, len), dir, lane: dir * 2.2, v: R.uniform(6, 10), len }); cars.setColorAt(i, col.set(R.pick(carCols))); }
    cars.instanceColor.needsUpdate = true; scene.add(cars, carTops);
  }
  function roadPos(rd, s, off) { return rd.h ? [rd.r.x0 + s, rd.r.z + off] : [rd.r.x + off, rd.r.z0 + s]; }
  function updateCrowd(dt, time) {
    pedData.forEach((p, i) => {
      p.s += p.v * dt; if (p.s < 0 || p.s > p.len) { p.v *= -1; p.s = DS.clamp(p.s, 0, p.len); }
      const [x, z] = roadPos(p.rd, p.s, p.side); const bob = S.reduceMotion ? 0 : Math.abs(Math.sin(time * 6 + i)) * 0.08;
      tmpM.compose(tmpP.set(x, 0.75 + bob, z), tmpQ.identity(), tmpS.set(1, 1, 1)); peds.setMatrixAt(i, tmpM);
      tmpM.compose(tmpP.set(x, 1.75 + bob, z), tmpQ.identity(), tmpS.set(1, 1, 1)); pedHeads.setMatrixAt(i, tmpM);
    });
    peds.instanceMatrix.needsUpdate = true; pedHeads.instanceMatrix.needsUpdate = true;
    carData.forEach((c, i) => {
      c.s += c.v * c.dir * dt; if (c.s > c.len) c.s -= c.len; if (c.s < 0) c.s += c.len;
      const [x, z] = roadPos(c.rd, c.s, c.lane); const ang = c.rd.h ? (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (c.dir > 0 ? 0 : Math.PI);
      tmpQ.setFromAxisAngle(UP, ang); tmpM.compose(tmpP.set(x, 0.75, z), tmpQ, tmpS.set(1, 1, 1)); cars.setMatrixAt(i, tmpM);
      tmpM.compose(tmpP.set(x, 1.55, z), tmpQ, tmpS.set(1, 1, 1)); carTops.setMatrixAt(i, tmpM);
    });
    cars.instanceMatrix.needsUpdate = true; carTops.instanceMatrix.needsUpdate = true;
  }

  /* ---------------- consequences ---------------- */
  function applyConsequence(caseId, st) {
    const c = citizens[caseId]; if (c) { c.beacon.material.color.set(0xffc531); c.beacon.material.emissive.set(0xffc531); c.beacon.scale.setScalar(0.6); c.ring.material.color.set(0xffc531); c.ring.material.opacity = 0.35; }
    if (caseId === 'bank') { dyn.bankAlertMat.color.set(0x3fd69a); dyn.bankQueue.forEach((p, i) => { p.visible = i < 2; }); }
    if (caseId === 'claw') { dyn.arcadeSign.material.color.set(0xffc531); dyn.balloons.forEach((b) => (b.visible = true)); }
    if (caseId === 'boot') { dyn.stalls.forEach((s) => (s.visible = true)); dyn.lanterns.forEach((l) => (l.visible = true)); }
    if (caseId === 'camera') { dyn.camLight.material.color.set(0x3fd69a); }
    if (caseId === 'rent' && !dyn.rentTags.length) {
      const fit = st && st.fit ? st.fit : { a: 2000, b: -200 };
      [[-70, 64, 0.4], [-60, 40, 1.6], [-48, 64, 2.6]].forEach(([x, z, km]) => {
        const g = addSign(['Fair rent · ' + km.toFixed(1) + ' km from river', '£' + Math.round(fit.a + fit.b * km).toLocaleString('en-GB') + ' pcm'], x, z, -60, 52, 0.6, 2.2, ['#1c1a2e', '#f0ecff', '#bdb4dd']);
        dyn.rentTags.push(g);
      });
    }
    if (caseId === 'docks' && st && st.centres) {
      while (dyn.docks.children.length) dyn.docks.remove(dyn.docks.children[0]);
      const toW = (p) => [-21 + 42 * p[0], 44 + 26 * p[1]];
      st.centres.forEach((cc) => {
        const [x, z] = toW(cc); const g = new THREE.Group();
        box(3.6, 0.15, 1.4, lam(0x2b3446), 0, 0, 0, g, false);
        for (let k = -1; k <= 1; k++) { const w1 = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 6, 14), lam(0x3fd69a)); w1.position.set(k * 1.1, 0.42, -0.35); g.add(w1); const w2 = w1.clone(); w2.position.z = 0.35; g.add(w2); box(0.08, 0.5, 0.8, lam(0x3fd69a), k * 1.1, 0.3, 0, g, false); }
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6), lam(0x3fd69a)); post.position.set(-2, 1.3, 0); g.add(post);
        g.position.set(x, 0, z); dyn.docks.add(g);
      });
      if (st.points) {
        if (dyn.trips) scene.remove(dyn.trips);
        const pts = st.points.filter((p) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1);
        const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.22, 6), new THREE.MeshBasicMaterial({ color: 0x3fd69a, transparent: true, opacity: 0.7 }), pts.length);
        tmpQ.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
        pts.forEach((p, i) => { const [x, z] = toW(p); tmpM.compose(tmpP.set(x, 0.09, z), tmpQ, tmpS.set(1, 1, 1)); im.setMatrixAt(i, tmpM); });
        dyn.trips = im; scene.add(im);
      }
    }
  }

  /* ---------------- input ---------------- */
  function bindInput(canvas) {
    addEventListener('keydown', (e) => { if (e.target.matches && e.target.matches('input, textarea')) return; S.keys[e.code] = true; });
    addEventListener('keyup', (e) => { S.keys[e.code] = false; });
    addEventListener('blur', () => { S.keys = {}; });
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); canvas.focus(); });
    canvas.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId) return; S.yaw -= (e.clientX - drag.x) * 0.0055; S.pitch = DS.clamp(S.pitch + (e.clientY - drag.y) * 0.004, 0.12, 1.15); drag.x = e.clientX; drag.y = e.clientY; });
    canvas.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => { S.dist = DS.clamp(S.dist + e.deltaY * 0.01, 6, 22); e.preventDefault(); }, { passive: false });
    const joy = document.getElementById('joy'); const knob = joy.querySelector('i');
    let jid = null;
    const jmove = (e) => { const r = joy.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const m = Math.hypot(dx, dy), lim = 44; if (m > lim) { dx *= lim / m; dy *= lim / m; } knob.style.transform = `translate(${dx}px, ${dy}px)`; S.joy = [dx / lim, dy / lim]; };
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(jid); jmove(e); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) jmove(e); });
    const jend = () => { jid = null; S.joy = [0, 0]; knob.style.transform = ''; };
    joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);
  }

  function collide(x, z, r = 0.7) {
    for (const c of colliders) {
      if (x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r) {
        const dl = x - (c.x0 - r), dr = c.x1 + r - x, dt = z - (c.z0 - r), db = c.z1 + r - z; const m = Math.min(dl, dr, dt, db);
        if (m === dl) x = c.x0 - r; else if (m === dr) x = c.x1 + r; else if (m === dt) z = c.z0 - r; else z = c.z1 + r;
      }
    }
    return [DS.clamp(x, BOUNDS.x0, BOUNDS.x1), DS.clamp(z, BOUNDS.z0, BOUNDS.z1)];
  }
  function rayBlock(o, d, maxT) {
    let best = maxT;
    for (const c of colliders) {
      if (c.h < 2.5) continue;
      let t0 = 0, t1 = best; const mins = [c.x0, 0, c.z0], maxs = [c.x1, c.h, c.z1], oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z]; let hit = true;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(dd[k]) < 1e-9) { if (oo[k] < mins[k] || oo[k] > maxs[k]) { hit = false; break; } continue; }
        let a = (mins[k] - oo[k]) / dd[k], b = (maxs[k] - oo[k]) / dd[k]; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { hit = false; break; }
      }
      if (hit && t0 < best) best = t0;
    }
    return best;
  }

  function updatePlayer(dt, time) {
    let fx = 0, fz = 0; const k = S.keys;
    if (!S.paused) {
      if (k.KeyW || k.ArrowUp) fz -= 1; if (k.KeyS || k.ArrowDown) fz += 1; if (k.KeyA) fx -= 1; if (k.KeyD) fx += 1;
      if (k.ArrowLeft) S.yaw += dt * 1.8; if (k.ArrowRight) S.yaw -= dt * 1.8;
      fx += S.joy[0]; fz += S.joy[1];
    }
    const m = Math.hypot(fx, fz); let moving = m > 0.05;
    if (moving) {
      const run = k.ShiftLeft || k.ShiftRight || m > 0.95 && S.joy[0] ** 2 + S.joy[1] ** 2 > 0.9;
      const sp = (run ? 13 : 7.2) * Math.min(1, m) * dt; fx /= m; fz /= m;
      const sy = Math.sin(S.yaw), cy = Math.cos(S.yaw);
      const wx = fx * cy + fz * sy, wz = -fx * sy + fz * cy;
      const [nx, nz] = collide(player.position.x + wx * sp, player.position.z + wz * sp);
      player.position.x = nx; player.position.z = nz;
      const target = Math.atan2(wx, wz); let dlt = target - playerYaw; while (dlt > Math.PI) dlt -= 2 * Math.PI; while (dlt < -Math.PI) dlt += 2 * Math.PI; playerYaw += dlt * Math.min(1, dt * 12);
      walkPhase += dt * (run ? 14 : 9);
    }
    player.rotation.y = playerYaw;
    const sw = moving && !S.reduceMotion ? Math.sin(walkPhase) * 0.6 : 0; legs[0].rotation.x = sw; legs[1].rotation.x = -sw;
    // camera
    const tgt = new THREE.Vector3(player.position.x, 2.2, player.position.z);
    const dir = new THREE.Vector3(Math.sin(S.yaw) * Math.cos(S.pitch), Math.sin(S.pitch), Math.cos(S.yaw) * Math.cos(S.pitch));
    const t = rayBlock(tgt, dir, S.dist); const dist = Math.max(2.5, t * 0.92);
    camera.position.copy(tgt).addScaledVector(dir, dist); camera.lookAt(tgt);
    // shadows follow player
    sun.target.position.set(player.position.x, 0, player.position.z); sun.position.set(player.position.x + sunDir.x * 60, sunDir.y * 60, player.position.z + sunDir.z * 60);
    // proximity
    let near = null, nd = 5.8; Object.values(citizens).forEach((c) => { const d = Math.hypot(c.pos[0] - player.position.x, c.pos[1] - player.position.z); if (d < nd) { nd = d; near = c.c; } });
    if (near !== nearCase) { nearCase = near; listeners.near.forEach((f) => f(near)); }
    DISTRICTS.forEach((d) => { if (!visited.has(d.id) && Math.abs(player.position.x - d.x) < d.rx && Math.abs(player.position.z - d.z) < d.rz) { visited.add(d.id); listeners.visit.forEach((f) => f(d)); } });
  }

  const sunDir = new THREE.Vector3(0.5, 0.8, 0.3);
  const C_DAY = new THREE.Color(0x9fcbe9), C_DUSK = new THREE.Color(0xf2a47c), C_NIGHT = new THREE.Color(0x0f1a30), C_TMP = new THREE.Color();
  function updateSky(dt) {
    if (!S.reduceMotion) S.t = (S.t + dt / 420) % 1;
    const t = S.reduceMotion ? 0.18 : S.t;
    const ang = t < 0.72 ? (t / 0.72) * Math.PI : Math.PI + ((t - 0.72) / 0.28) * Math.PI;
    const elev = Math.sin(ang); const day = THREE.MathUtils.smoothstep(elev, -0.12, 0.3); const dusk = Math.exp(-(((elev - 0.05) / 0.16) ** 2));
    sunDir.set(Math.cos(ang) * 0.8, Math.max(0.15, elev), 0.45).normalize();
    C_TMP.copy(C_NIGHT).lerp(C_DAY, day).lerp(C_DUSK, dusk * 0.55); scene.background.copy(C_TMP); scene.fog.color.copy(C_TMP);
    sun.intensity = (0.08 + 0.52 * day) * Math.PI; sun.color.copy(new THREE.Color(0xffffff).lerp(C_DUSK, dusk * 0.6));
    hemi.intensity = (0.32 + 0.33 * day) * Math.PI;
    const night = 1 - day; bldgMat.emissiveIntensity = night * 0.85; lampMat.emissiveIntensity = 0.1 + night * 1.6;
    return night;
  }

  let last = 0, running = false, frameHooks = [], pausedFrames = 0;
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; const time = now / 1000;
    frameHooks.forEach((f) => f(dt));
    if (S.paused && (++pausedFrames % 10)) { requestAnimationFrame(loop); return; }
    updatePlayer(dt, time); updateCrowd(dt, time); updateSky(dt);
    Object.values(citizens).forEach((c, i) => { c.beacon.rotation.y += dt * 1.5; c.beacon.position.y = 4.1 + (S.reduceMotion ? 0 : Math.sin(time * 2 + i) * 0.18); });
    if (dyn.bankAlertMat && dyn.bankAlertMat.color.getHex() === 0xff4b3e) dyn.bankAlert.visible = S.reduceMotion || Math.sin(time * 5) > -0.3;
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function setQuality(q) { S.quality = q; renderer.setPixelRatio(q === 'low' ? 1 : Math.min(devicePixelRatio || 1, 1.75)); renderer.shadowMap.enabled = q !== 'low'; sun.castShadow = q !== 'low'; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); resize(); }

  function init(canvas, cases) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fcbe9); scene.fog = new THREE.Fog(0x9fcbe9, 90, 230);
    camera = new THREE.PerspectiveCamera(55, 1, 0.3, 400);
    hemi = new THREE.HemisphereLight(0xdfefff, 0x8a8f78, 0.8); scene.add(hemi);
    sun = new THREE.DirectionalLight(0xffffff, 0.85); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 160 }); sun.shadow.bias = -0.0008; scene.add(sun, sun.target);
    buildGround(); buildBuildings(); buildLandmarks(); buildCitizens(cases); buildTreesLamps(); buildCrowd();
    player = person(0x24365a, 0xc99a78, 1); legs = player.userData.legs;
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.06), new THREE.MeshBasicMaterial({ color: 0xffc531 })); badge.position.set(0.12, 1.45, 0.42); player.add(badge);
    player.position.set(-4, 0, 14); scene.add(player); S.yaw = 0.77; playerYaw = Math.atan2(-Math.sin(0.77), -Math.cos(0.77));
    bindInput(canvas); addEventListener('resize', resize); setQuality(S.quality);
    running = true; requestAnimationFrame((t) => { last = t; loop(t); });
  }
  function teleport(d) { player.position.set(d.x + (d.rx > 16 ? 0 : -3), 0, d.z + (d.z < 0 ? 6 : -6)); S.yaw = d.z < 0 ? 0 : Math.PI; }

  return {
    S, init, setQuality, applyConsequence, teleport, citizens, visited, listeners, frameHooks,
    get player() { return player; }, get nearCase() { return nearCase; },
    markVisited: (id) => visited.add(id),
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  };
})();

export { World, DISTRICTS, ROADS_H, ROADS_V, ROAD_W, BOUNDS, BAY };
