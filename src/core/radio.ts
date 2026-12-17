// Car radio: three stations of music made live in the browser (no recordings, so nothing to license),
// like flicking through the stations in a stolen car. Q in a car changes the station. Each station
// writes its own tunes as it plays: chord loops with a melody that comes back every few bars.
import type { Audio } from './audio';

type Note = (t: number, f: number, d: number, v: number) => void;
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const R = Math.random;
const pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)];

interface Station { name: string; bpm: number; swing: number; tone: number; verb: number; crackle: number; play(step: number, t: number, sd: number): void }

export class Radio {
  station = Number(localStorage.getItem('gtb.radio') ?? '0'); on = false;
  private bus: GainNode | null = null; private filt!: BiquadFilterNode; private verb!: ConvolverNode; private verbIn!: GainNode; private crack: AudioBufferSourceNode | null = null; private crackG!: GainNode;
  private noise!: AudioBuffer; private step = 0; private nextT = 0; private stations: Station[] = [];
  static NAMES = ['Coolidge FM 91.3: lo-fi beats', 'WGTB 104.5: night drive synthwave', 'Emerald Necklace 99.5: piano', 'Radio off'];

  constructor(private A: Audio) {}

  private setup() {
    const C = this.A.ctx; if (!C || this.bus) return !!this.bus;
    this.bus = C.createGain(); this.bus.gain.value = 0;
    this.filt = C.createBiquadFilter(); this.filt.type = 'lowpass'; this.filt.frequency.value = 6000; this.filt.Q.value = 0.4;
    this.filt.connect(this.bus); this.bus.connect(this.A.master);
    // a small hall for the reverb
    const n = Math.floor(C.sampleRate * 2.4); const ir = C.createBuffer(2, n, C.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (R() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
    this.verb = C.createConvolver(); this.verb.buffer = ir; this.verbIn = C.createGain(); this.verbIn.connect(this.verb).connect(this.filt);
    const nb = C.createBuffer(1, C.sampleRate, C.sampleRate); const nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = R() * 2 - 1; this.noise = nb;
    // vinyl crackle: sparse clicks over a little hiss
    const cb = C.createBuffer(1, C.sampleRate * 3, C.sampleRate); const cd = cb.getChannelData(0);
    for (let i = 0; i < cd.length; i++) cd[i] = (R() * 2 - 1) * 0.015 + (R() < 0.0006 ? (R() * 2 - 1) * 0.8 : 0);
    this.crackG = C.createGain(); this.crackG.gain.value = 0; this.crackG.connect(this.filt);
    const cs = C.createBufferSource(); cs.buffer = cb; cs.loop = true; const hp = C.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900; cs.connect(hp).connect(this.crackG); cs.start(); this.crack = cs;
    this.stations = [this.lofi(), this.synthwave(), this.piano()];
    return true;
  }

  get label() { return Radio.NAMES[this.station] ?? Radio.NAMES[3]; }
  /** Q: the next station, then off */
  next() { this.station = (this.station + 1) % 4; localStorage.setItem('gtb.radio', String(this.station)); this.retune(); return this.label; }

  private retune() {
    const C = this.A.ctx; if (!C || !this.setup()) return;
    const S = this.stations[this.station]; const t = C.currentTime;
    this.bus!.gain.cancelScheduledValues(t); this.bus!.gain.setTargetAtTime(this.on && S ? 0.42 : 0, t, 0.08);
    if (!S) return;
    this.filt.frequency.setTargetAtTime(S.tone, t, 0.05); this.crackG.gain.setTargetAtTime(S.crackle, t, 0.1);
    this.step = 0; this.nextT = t + 0.12;
  }

  /** call every frame: on while you're in a car */
  update(inCar: boolean) {
    if (inCar !== this.on) { this.on = inCar; this.retune(); }
    const C = this.A.ctx; if (!C || !this.on || !this.bus) return;
    const S = this.stations[this.station]; if (!S) return;
    const sd = 60 / S.bpm / 4;
    if (this.nextT < C.currentTime - 0.1) this.nextT = C.currentTime + 0.05; // after a stall, pick up again instead of playing a pile of late notes
    while (this.nextT < C.currentTime + 0.3) {
      const off = this.step % 2 === 1 ? S.swing * sd : 0;
      S.play(this.step, this.nextT + off, sd); this.nextT += sd; this.step++;
    }
  }

  // ------------------------------------------------------------------ instruments
  private env(t: number, a: number, d: number, v: number, sustain = 0) {
    const g = this.A.ctx!.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0005, v * sustain || 0.0005), t + a + d);
    if (sustain > 0) g.gain.exponentialRampToValueAtTime(0.0005, t + a + d + 0.04); // let go without a click
    return g;
  }
  private out(n: AudioNode, wet: number) { n.connect(this.filt); if (wet > 0) { const s = this.A.ctx!.createGain(); s.gain.value = wet; n.connect(s).connect(this.verbIn); } }
  private kick(t: number, v: number, punch = 1) {
    const C = this.A.ctx!; const o = C.createOscillator(); o.frequency.setValueAtTime(140 * punch, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = this.env(t, 0.002, 0.4, v); o.connect(g); this.out(g, 0); o.start(t); o.stop(t + 0.45);
  }
  private hiss(t: number, v: number, dur: number, type: BiquadFilterType, f: number, wet: number, q = 0.8) {
    const C = this.A.ctx!; const s = C.createBufferSource(); s.buffer = this.noise; const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = this.env(t, 0.001, dur, v); s.connect(fl).connect(g); this.out(g, wet); s.start(t, R() * 0.5); s.stop(t + dur + 0.05);
  }
  private snare(t: number, v: number, wet: number) {
    this.hiss(t, v, 0.2, 'bandpass', 1900, wet, 0.6);
    const C = this.A.ctx!; const o = C.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const g = this.env(t, 0.001, 0.1, v * 0.5); o.connect(g); this.out(g, wet); o.start(t); o.stop(t + 0.15);
  }
  /** electric piano: a sine with a bell-like tine from a quick FM blip */
  private keys: Note = (t, f, d, v) => {
    const C = this.A.ctx!; const o = C.createOscillator(); o.frequency.value = f; const m = C.createOscillator(); m.frequency.value = f * 7; const mg = C.createGain();
    mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.25); m.connect(mg).connect(o.frequency);
    const o2 = C.createOscillator(); o2.frequency.value = f * 2.002; const g2 = C.createGain(); g2.gain.value = 0.18; o2.connect(g2);
    const g = this.env(t, 0.004, Math.max(0.4, d), v); o.connect(g); g2.connect(g); this.out(g, 0.25);
    for (const x of [o, m, o2]) { x.start(t); x.stop(t + Math.max(0.4, d) + 0.1); }
  };
  private bass: Note = (t, f, d, v) => {
    const C = this.A.ctx!; const o = C.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = this.env(t, 0.008, d, v, 0.35); o.connect(lp).connect(g); this.out(g, 0); o.start(t); o.stop(t + d + 0.05);
  };
  private saw(t: number, f: number, d: number, v: number, cut: number, wet: number, attack = 0.004, detune = 0) {
    const C = this.A.ctx!; const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(cut * 2.4, t); lp.frequency.exponentialRampToValueAtTime(cut, t + Math.min(d, 0.3));
    const g = this.env(t, attack, d, v, 0.25); lp.connect(g); this.out(g, wet);
    for (const dt of detune ? [-detune, detune] : [0]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + attack + d + 0.1); }
  }
  /** soft piano: a few harmonics that fade at different speeds */
  private pianoNote: Note = (t, f, d, v) => {
    const C = this.A.ctx!; const dd = Math.max(1.2, d * 1.6);
    [[1, 1, 1], [2, 0.35, 0.6], [3, 0.12, 0.4], [4, 0.06, 0.3]].forEach(([h, a, k]) => {
      const o = C.createOscillator(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f * h * (1 + (h - 1) * 0.0008);
      const g = this.env(t, 0.003, dd * k, v * a); o.connect(g); this.out(g, 0.45); o.start(t); o.stop(t + dd * k + 0.1);
    });
  };

  // ------------------------------------------------------------------ the stations
  /** a melody for `bars` bars, as midi notes or null on each 8th, walking a scale and landing on chord tones */
  private phrase(scale: number[], bars: number, density: number) {
    const out: (number | null)[] = []; let i = Math.floor(scale.length / 2);
    for (let k = 0; k < bars * 8; k++) {
      if (R() > (k % 2 === 0 ? density : density * 0.5)) { out.push(null); continue; }
      i = Math.max(0, Math.min(scale.length - 1, i + pick([-2, -1, -1, 1, 1, 2, 0]))); out.push(scale[i]);
    }
    return out;
  }

  private lofi(): Station {
    // ii9 V9 Imaj9 vi9 in F, laid back and swung
    const prog = [[55, 58, 62, 65, 69], [48, 52, 58, 62, 64], [53, 57, 60, 64, 67], [50, 53, 57, 60, 64]];
    const scale = [65, 67, 69, 72, 74, 77, 79, 81]; let mel = this.phrase(scale, 4, 0.45); let kicks = [0, 7, 10];
    const self = this;
    return { name: Radio.NAMES[0], bpm: 78, swing: 0.32, tone: 3200, verb: 0.25, crackle: 0.5, play(s, t, sd) {
      const i = s % 16, bar = Math.floor(s / 16), ch = prog[bar % 4];
      if (i === 0 && bar % 8 === 0 && bar > 0) { mel = self.phrase(scale, 4, 0.45); kicks = pick([[0, 7, 10], [0, 10], [0, 3, 10]]); }
      if (kicks.includes(i)) self.kick(t, 0.85, 0.9);
      if (i === 4 || i === 12) self.snare(t, 0.32, 0.15);
      if (i % 2 === 0) self.hiss(t, i % 4 === 0 ? 0.09 : 0.05, 0.05, 'highpass', 7500, 0);
      if (i === 0) ch.forEach((m, k) => self.keys(t + k * 0.012, mtof(m), sd * 15, 0.06));
      if (i === 10 && R() < 0.5) ch.slice(1).forEach((m) => self.keys(t, mtof(m), sd * 4, 0.04));
      if (i === 0) self.bass(t, mtof(ch[0] - 12), sd * 6, 0.4);
      if (i === 10) self.bass(t, mtof(ch[0] - (R() < 0.5 ? 12 : 5)), sd * 4, 0.32);
      if (bar % 8 >= 4 && i % 2 === 0) { const m = mel[(bar % 4) * 8 + i / 2]; if (m) self.keys(t, mtof(m), sd * 3, 0.07); }
    } };
  }

  private synthwave(): Station {
    // i VI III VII in A minor, driving
    const prog = [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]];
    const scale = [69, 71, 72, 74, 76, 79, 81, 84]; let mel = this.phrase(scale, 4, 0.35);
    const self = this;
    return { name: Radio.NAMES[1], bpm: 104, swing: 0, tone: 7000, verb: 0.35, crackle: 0, play(s, t, sd) {
      const i = s % 16, bar = Math.floor(s / 16), ch = prog[bar % 4];
      if (i === 0 && bar % 8 === 0 && bar > 0) mel = self.phrase(scale, 4, 0.35);
      if (i % 4 === 0) self.kick(t, 0.9, 1.1);
      if (i === 4 || i === 12) self.snare(t, 0.4, 0.7);
      if (i % 4 === 2) self.hiss(t, 0.07, 0.06, 'highpass', 8000, 0.1);
      if (i % 2 === 0) self.saw(t, mtof(ch[0] - 12 + (i % 4 === 2 ? 12 : 0)), sd * 1.6, 0.11, 380, 0);
      const arp = [ch[1], ch[2], ch[3], ch[2] + 12, ch[1] + 12, ch[3], ch[2], ch[3] + 12]; self.saw(t, mtof(arp[i % 8]), sd * 0.9, 0.035, 1500, 0.4);
      if (i === 0) for (const m of ch.slice(1)) self.saw(t, mtof(m), sd * 16, 0.028, 900, 0.6, 0.6, 9);
      if (bar % 8 >= 4 && i % 2 === 0) { const m = mel[(bar % 4) * 8 + i / 2]; if (m) self.saw(t, mtof(m), sd * 3, 0.05, 2600, 0.6, 0.01, 6); }
    } };
  }

  private piano(): Station {
    // I V vi IV in C with a slow tune over it
    const prog = [[48, 55, 64, 67, 72], [43, 55, 62, 67, 71], [45, 52, 60, 64, 69], [41, 53, 60, 65, 69]];
    const scale = [72, 74, 76, 79, 81, 84, 86, 88]; let mel = this.phrase(scale, 4, 0.3);
    const self = this;
    return { name: Radio.NAMES[2], bpm: 68, swing: 0.08, tone: 9000, verb: 0.5, crackle: 0, play(s, t, sd) {
      const i = s % 16, bar = Math.floor(s / 16), ch = prog[bar % 4];
      if (i === 0 && bar % 8 === 0 && bar > 0) mel = self.phrase(scale, 4, 0.3);
      if (i % 2 === 0) { const order = [0, 1, 2, 3, 4, 3, 2, 1]; self.pianoNote(t, mtof(ch[order[i / 2]]), sd * 4, i === 0 ? 0.34 : 0.2); }
      if (i % 4 === 0) { const m = mel[(bar % 4) * 8 + i / 2]; if (m) self.pianoNote(t, mtof(m), sd * 6, 0.28); }
    } };
  }
}
