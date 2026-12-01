// In-car radio, all generated in the browser (no recordings, so nothing to license):
//  - Datapolis FM: lo-fi beats. A I–vi–IV–V progression of seventh chords at 78 bpm, a swung hi-hat, kick and snare,
//    a bass line on the roots and a sparse pentatonic melody, through a warm low-pass filter with a little crackle.
//  - Signal & Noise: ambient. Slow pads and bell notes from a pentatonic scale, through a feedback delay.
//  - Data News: headlines about the city read by the browser's own speech synthesiser, over a quiet bed.
// Notes are scheduled a little ahead on the audio clock, the standard Web Audio pattern ("A Tale of Two Clocks").
export type Station = { id: string; name: string; tag: string };
export const STATIONS: Station[] = [
  { id: 'off', name: 'Radio off', tag: '' }, { id: 'fm', name: 'Datapolis FM', tag: 'Lo-fi beats to model to' },
  { id: 'ambient', name: 'Signal & Noise', tag: 'Ambient for long drives' }, { id: 'news', name: 'Data News', tag: 'The city, in numbers' },
];
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
// C major: Cmaj7, Am7, Fmaj7, G7 (roots C3, A2, F2, G2)
const CHORDS = [[48, 52, 55, 59], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 53, 59]];
const PENTA = [60, 62, 64, 67, 69, 72, 74, 76];

export class Radio {
  index = 0; private out: GainNode | null = null; private lp: BiquadFilterNode | null = null; private delay: DelayNode | null = null;
  private timer: number | null = null; private next = 0; private beat = 0; private noise: AudioBuffer | null = null; private crackle: AudioBufferSourceNode | null = null;
  private newsT = 0; private speaking = false;
  headlines: () => string[] = () => [];
  constructor(private getCtx: () => { ctx: AudioContext; master: GainNode } | null) {}
  get station() { return STATIONS[this.index]; }
  /** Next station (wraps round to off). */
  cycle() { this.set((this.index + 1) % STATIONS.length); return this.station; }
  set(i: number) {
    this.stop(); this.index = i; const s = this.station; if (s.id === 'off') return;
    const a = this.getCtx(); if (!a) return; const c = a.ctx;
    this.out = c.createGain(); this.out.gain.value = 0; this.out.gain.setTargetAtTime(s.id === 'news' ? 0.5 : 0.55, c.currentTime, 0.4);
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = s.id === 'fm' ? 2600 : 5000; this.lp.connect(this.out); this.out.connect(a.master);
    if (s.id === 'ambient') { const d = c.createDelay(1.5), fb = c.createGain(); d.delayTime.value = 0.62; fb.gain.value = 0.42; d.connect(fb).connect(d); d.connect(this.lp); this.delay = d; }
    if (!this.noise) { const len = c.sampleRate; this.noise = c.createBuffer(1, len, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
    if (s.id === 'fm') { // vinyl crackle: sparse clicks
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() < 0.0006 ? (Math.random() * 2 - 1) * 0.6 : 0;
      const src = c.createBufferSource(); src.buffer = b; src.loop = true; const g = c.createGain(); g.gain.value = 0.25; src.connect(g).connect(this.lp); src.start(); this.crackle = src;
    }
    this.next = c.currentTime + 0.1; this.beat = 0; this.newsT = 0;
    this.timer = window.setInterval(() => this.schedule(), 100);
  }
  stop() {
    if (this.timer != null) { clearInterval(this.timer); this.timer = null; }
    const a = this.getCtx(); if (this.out && a) { const o = this.out; o.gain.setTargetAtTime(0, a.ctx.currentTime, 0.15); setTimeout(() => o.disconnect(), 800); }
    this.crackle?.stop(); this.crackle = null; this.out = null; this.lp = null; this.delay = null;
    if (this.speaking && 'speechSynthesis' in window) { speechSynthesis.cancel(); this.speaking = false; }
  }
  private schedule() {
    const a = this.getCtx(); if (!a || !this.lp) return; const c = a.ctx, id = this.station.id;
    if (id === 'news') return this.news(c);
    const spb = id === 'fm' ? 60 / 78 / 2 : 60 / 50; // eighth notes for the beat, slow pulses for ambient
    while (this.next < c.currentTime + 0.35) {
      const b = this.beat, t = this.next + (id === 'fm' && b % 2 ? spb * 0.18 : 0); // swing the off-beats
      if (id === 'fm') this.fm(c, t, b, spb); else this.ambient(c, t, b);
      this.next += spb; this.beat++;
    }
  }
  private tone(c: AudioContext, f: number, t: number, dur: number, vol: number, type: OscillatorType, attack = 0.01, dest: AudioNode = this.lp!) {
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 8;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  private hit(c: AudioContext, t: number, freq: number, dur: number, vol: number, type: BiquadFilterType) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(this.lp!); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  private fm(c: AudioContext, t: number, b: number, spb: number) {
    const bar = Math.floor(b / 8) % 4, step = b % 8, ch = CHORDS[bar];
    if (step === 0) ch.forEach((n) => this.tone(c, midi(n + 12), t, spb * 7.5, 0.035, 'triangle', 0.25)); // the chord, held for the bar
    if (step === 0 || step === 5) this.tone(c, midi(ch[0] - 12 + (step === 5 ? 7 : 0)), t, spb * 2.5, 0.16, 'sine', 0.02); // bass
    if (step === 0 || step === 4) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); o.connect(g).connect(this.lp!); o.start(t); o.stop(t + 0.32); } // kick
    if (step === 2 || step === 6) this.hit(c, t, 1800, 0.16, 0.18, 'bandpass'); // snare
    this.hit(c, t, 8000, 0.04, step % 2 ? 0.05 : 0.08, 'highpass'); // hats
    if (step % 2 === 0 && Math.random() < 0.35) this.tone(c, midi(PENTA[Math.floor(Math.random() * PENTA.length)] + 12), t, spb * 1.6, 0.05, 'sine', 0.01); // melody
  }
  private ambient(c: AudioContext, t: number, b: number) {
    const bar = Math.floor(b / 4) % 4, ch = CHORDS[bar];
    if (b % 4 === 0) ch.forEach((n) => this.tone(c, midi(n + 12), t, 5.5, 0.03, 'sine', 1.2));
    if (Math.random() < 0.55) this.tone(c, midi(PENTA[Math.floor(Math.random() * PENTA.length)] + 12), t, 2.2, 0.045, 'triangle', 0.005, this.delay ?? this.lp!);
  }
  private news(c: AudioContext) {
    if (this.speaking) return;
    if (c.currentTime < this.newsT) return;
    const lines = this.headlines(); if (!lines.length) return;
    // a short jingle, then one headline
    [72, 76, 79].forEach((n, i) => this.tone(c, midi(n), c.currentTime + i * 0.12, 0.3, 0.05, 'triangle'));
    if (!('speechSynthesis' in window)) { this.newsT = c.currentTime + 10; return; }
    const u = new SpeechSynthesisUtterance(lines[Math.floor(Math.random() * lines.length)]); u.rate = 1.02; u.pitch = 1; u.volume = 0.9;
    const en = speechSynthesis.getVoices().find((v) => /en[-_]GB/i.test(v.lang)) ?? speechSynthesis.getVoices().find((v) => /^en/i.test(v.lang)); if (en) u.voice = en;
    this.speaking = true; u.onend = u.onerror = () => { this.speaking = false; this.newsT = c.currentTime + 4; };
    setTimeout(() => speechSynthesis.speak(u), 450);
  }
}
