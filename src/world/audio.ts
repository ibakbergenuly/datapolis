// Procedural audio (no files): city ambience, birds by day, crickets by night, water near the quay,
// footsteps, and interface cues. Starts after the first user gesture, as browsers require.
export class Audio {
  ctx: AudioContext | null = null; master!: GainNode; private amb!: GainNode; private water!: GainNode; private noise!: AudioBuffer;
  enabled = true; volume = 0.7; private nextBird = 0; private nextCricket = 0;
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx; this.master = c.createGain(); this.master.gain.value = this.enabled ? this.volume : 0; this.master.connect(c.destination);
    const len = c.sampleRate * 2; this.noise = c.createBuffer(1, len, c.sampleRate); const d = this.noise.getChannelData(0); let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; }
    const loop = (freq: number, q: number, type: BiquadFilterType) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(this.master); s.start(); return g; };
    this.amb = loop(380, 0.4, 'lowpass'); this.water = loop(700, 0.8, 'bandpass');
  }
  setEnabled(on: boolean, vol = this.volume) { this.enabled = on; this.volume = vol; if (this.ctx) this.master.gain.setTargetAtTime(on ? vol : 0, this.ctx.currentTime, 0.1); }
  /** Per-frame ambience: day 0..1, distance to water in metres. */
  update(day: number, waterDist: number, paused: boolean) {
    const c = this.ctx; if (!c || !this.enabled) return; const t = c.currentTime;
    this.amb.gain.setTargetAtTime(paused ? 0.05 : 0.16 + 0.08 * day, t, 0.5);
    this.water.gain.setTargetAtTime(Math.max(0, 1 - waterDist / 30) * 0.22 * (0.7 + 0.3 * Math.sin(t * 0.6)), t, 0.3);
    if (!paused && day > 0.5 && t > this.nextBird) { this.nextBird = t + 2 + Math.random() * 5; this.bird(); }
    if (!paused && day < 0.3 && t > this.nextCricket) { this.nextCricket = t + 0.9 + Math.random() * 1.4; this.cricket(); }
  }
  private eng: { o1: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null;
  /** Engine note while driving: speed in m/s, throttle -1..1. Off when on is false. */
  private skid: { g: GainNode; f: BiquadFilterNode } | null = null; private nos: { g: GainNode } | null = null;
  /** Tyre squeal while drifting (a narrow band of noise that wavers), and the roar of nitro. */
  tyres(drift: number, boost: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    if (!this.skid && (drift > 0 || boost > 0)) {
      const mk = (freq: number, q: number) => { const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; src.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; src.connect(f).connect(g).connect(this.master); src.start(); return { f, g }; };
      this.skid = mk(1900, 9); this.nos = mk(420, 0.8);
    }
    if (!this.skid) return;
    this.skid.g.gain.setTargetAtTime(this.enabled ? drift * 0.12 : 0, t, 0.06); this.skid.f.frequency.setTargetAtTime(1700 + Math.sin(t * 13) * 180 + drift * 300, t, 0.03);
    this.nos!.g.gain.setTargetAtTime(this.enabled ? boost * 0.16 : 0, t, 0.1);
  }
  private rainG: GainNode | null = null;
  /** Rain on the city: a soft hiss of high noise, louder with the storm. */
  rain(level: number) {
    const c = this.ctx; if (!c) return;
    if (!this.rainG && level > 0) { const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; src.loop = true; f.type = 'highpass'; f.frequency.value = 2400; g.gain.value = 0; src.connect(f).connect(g).connect(this.master); src.start(); this.rainG = g; }
    this.rainG?.gain.setTargetAtTime(this.enabled ? level * 0.09 : 0, c.currentTime, 0.5);
  }
  /** Thunder: a crack, then a long low rumble (distance delays and softens it). */
  thunder(dist = 0.5) {
    const c = this.ctx; if (!c || !this.enabled) return; const t = c.currentTime + dist * 1.5;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; src.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(900 - dist * 500, t); f.frequency.exponentialRampToValueAtTime(90, t + 3.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * (1 - dist * 0.5), t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 4); src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 4.1);
  }
  /** A combo cashed in: a rising arpeggio, longer for bigger chains. */
  combo(mult: number) { for (let i = 0; i < Math.min(5, mult + 1); i++) this.tone(523 * 2 ** ((i * 4) / 12), 523 * 2 ** ((i * 4) / 12), 0.12, 0.05, 'triangle', i * 0.07); }
  engine(on: boolean, speed: number, throttle: number, low = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    if (!this.eng) {
      if (!on) return;
      const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.Q.value = 2; g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g).connect(this.master); o1.start(); o2.start(); this.eng = { o1, o2, f, g };
    }
    // a simple four-gear box: the note climbs through each gear and drops on the change
    const s = Math.abs(speed), gears = [0, 5, 9.5, 14, 99]; let gi = 0; while (s > gears[gi + 1]) gi++;
    const inGear = (s - gears[gi]) / ((gears[gi + 1] === 99 ? 20 : gears[gi + 1]) - gears[gi]);
    const rpm = 0.25 + 0.75 * Math.min(1, inGear) + Math.max(0, throttle) * 0.12, f0 = (38 + rpm * 70) * (1 - 0.35 * low);
    const e = this.eng; e.o1.frequency.setTargetAtTime(f0, t, 0.05); e.o2.frequency.setTargetAtTime(f0 / 2, t, 0.05); e.f.frequency.setTargetAtTime(240 + rpm * 900 + Math.abs(throttle) * 300, t, 0.08);
    e.g.gain.setTargetAtTime(on && this.enabled ? 0.035 + 0.035 * Math.abs(throttle) + rpm * 0.02 : 0, t, on ? 0.08 : 0.25);
  }
  private windN: { f: BiquadFilterNode; g: GainNode } | null = null;
  /** Rushing air for the Surf Park: louder and brighter with speed (m/s); 0 fades it out. */
  wind(speed: number) {
    const c = this.ctx; if (!c) return;
    if (!this.windN) {
      if (speed <= 0) return;
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; src.loop = true;
      f.type = 'bandpass'; f.Q.value = 0.6; g.gain.value = 0; src.connect(f); f.connect(g).connect(this.master); src.start(); this.windN = { f, g };
    }
    const t = c.currentTime, k = Math.min(1, speed / 90);
    this.windN.f.frequency.setTargetAtTime(260 + k * 1900, t, 0.1); this.windN.g.gain.setTargetAtTime(this.enabled && speed > 0 ? 0.015 + k * 0.11 : 0, t, 0.2);
  }
  private sir: { o: OscillatorNode; lfo: OscillatorNode; g: GainNode } | null = null;
  /** Wailing siren, on or off. */
  siren(on: boolean) {
    const c = this.ctx; if (!c) return;
    if (!on) { if (this.sir) { const s = this.sir; s.g.gain.setTargetAtTime(0, c.currentTime, 0.08); setTimeout(() => { s.o.stop(); s.lfo.stop(); }, 600); this.sir = null; } return; }
    if (this.sir || !this.enabled) return;
    const o = c.createOscillator(), lfo = c.createOscillator(), depth = c.createGain(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = 760; lfo.type = 'triangle'; lfo.frequency.value = 0.45; depth.gain.value = 300; f.type = 'lowpass'; f.frequency.value = 2200; g.gain.value = 0;
    lfo.connect(depth).connect(o.frequency); o.connect(f).connect(g).connect(this.master); o.start(); lfo.start(); g.gain.setTargetAtTime(0.045, c.currentTime, 0.05);
    this.sir = { o, lfo, g };
  }
  horn() { this.tone(392, 392, 0.4, 0.07, 'square'); this.tone(494, 494, 0.4, 0.05, 'square'); }
  /** Another driver's horn: a two-tone chord, each car its own pitch; `side` pans it, -1 left to 1 right. */
  carHorn(kind: 'tap' | 'angry' | 'scared', vol: number, side: number, heavy: boolean, seed: number) {
    const c = this.ctx; if (!c || !this.enabled) return; const t = c.currentTime, f = (heavy ? 185 : 370) * (1 + ((seed * 37) % 11) / 45), out = c.createGain(), pan = c.createStereoPanner(), lp = c.createBiquadFilter();
    pan.pan.value = side * 0.8; lp.type = 'lowpass'; lp.frequency.value = heavy ? 1300 : 2300; out.connect(lp).connect(pan).connect(this.master); out.gain.value = 0;
    const beeps: [number, number][] = kind === 'tap' ? [[0, 0.13], [0.2, 0.16]] : kind === 'angry' ? [[0, 0.85]] : [[0, 0.45]], v = 0.13 * Math.min(1, vol);
    for (const [a, d] of beeps) { out.gain.setValueAtTime(0, t + a); out.gain.linearRampToValueAtTime(v, t + a + 0.015); out.gain.setValueAtTime(v, t + a + d); out.gain.linearRampToValueAtTime(0, t + a + d + 0.05); }
    const end = beeps[beeps.length - 1][0] + beeps[beeps.length - 1][1] + 0.1; for (const k of [1, 1.26]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * k; o.connect(out); o.start(t); o.stop(t + end); }
  }
  /** One beep of a car alarm. */
  alarm(vol: number, hi: number) { const f = hi ? 1180 : 880; this.tone(f, f, 0.32, 0.06 * Math.min(1, vol), 'square'); }
  /** Metal and glass, on top of the thud of bump(). */
  crash(v: number) { const k = Math.min(1, v / 16); if (k < 0.12) return; this.burst(2600, 0.22 + 0.2 * k, 0.16 * k, 0.8); this.burst(430, 0.3, 0.22 * k, 2.2, 0.01); for (let i = 0; i < 2 + k * 5; i++) this.burst(4200 + ((i * 977) % 3000), 0.06, 0.06 * k, 6, 0.08 + i * 0.055); }
  bump(strength: number) { this.burst(160, 0.35, Math.min(0.45, 0.12 + strength * 0.02), 0.7); this.burst(900, 0.12, Math.min(0.2, strength * 0.012), 1.2); }
  /** A speed camera's flash: a shutter click and a charge whine. */
  flash() { this.burst(3800, 0.06, 0.25, 3); this.burst(1800, 0.09, 0.12, 2, 0.05); this.tone(5200, 2600, 0.25, 0.02, 'sine', 0.02); }
  /** Money in: a till's bell and the clink of coins. */
  cash() { this.tone(2093, 2093, 0.5, 0.05, 'triangle'); this.tone(2637, 2637, 0.6, 0.04, 'sine', 0.06); for (let i = 0; i < 4; i++) this.burst(5200 + i * 300, 0.05, 0.05, 2, 0.12 + i * 0.05); }
  carDoor() { this.burst(260, 0.18, 0.22, 1.1); this.tone(140, 90, 0.12, 0.08, 'triangle', 0.02); }
  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) {
    const c = this.ctx; if (!c || !this.enabled) return; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(freq: number, dur: number, vol: number, q = 1, delay = 0) {
    const c = this.ctx; if (!c || !this.enabled) return; const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  bird() { const b = 2400 + Math.random() * 1600; const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this.tone(b, b * (1.2 + Math.random() * 0.3), 0.09, 0.025, 'sine', i * 0.12); }
  cricket() { for (let i = 0; i < 3; i++) this.tone(4600, 4500, 0.035, 0.012, 'triangle', i * 0.06); }
  step(run: boolean) { this.burst(run ? 900 : 700, 0.07, run ? 0.16 : 0.11, 1.4); }
  door() { this.burst(500, 0.45, 0.08, 0.7); }
  click() { this.tone(1200, 900, 0.05, 0.04, 'triangle'); }
  ping() { this.tone(880, 880, 0.18, 0.05); this.tone(1320, 1320, 0.25, 0.04, 'sine', 0.09); }
  collect() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, f, 0.22, 0.06, 'triangle', i * 0.07)); }
  talk() { this.tone(330, 420, 0.12, 0.05, 'triangle'); this.tone(420, 380, 0.14, 0.04, 'triangle', 0.1); }
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.35, 0.07, 'triangle', i * 0.12)); [523, 659, 784].forEach((f) => this.tone(f, f, 1.2, 0.04, 'sine', 0.55)); }
}
