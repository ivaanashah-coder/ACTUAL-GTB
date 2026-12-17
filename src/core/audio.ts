// Synthesised sound (no audio files): engine, gunshots, explosions, UI clicks, siren.
export class Audio {
  ctx: AudioContext | null = null; master!: GainNode; private noise!: AudioBuffer;
  private eng?: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode };
  volume = 0.7;
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = (this.ctx = new AudioContext()); this.master = C.createGain(); this.master.gain.value = this.volume; this.master.connect(C.destination);
    this.noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.value = v; }
  private burst(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'lowpass', at = 0) {
    const C = this.ctx; if (!C) return; const t = C.currentTime + at;
    const s = C.createBufferSource(); s.buffer = this.noise; const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = C.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private thump(f0: number, f1: number, dur: number, gain: number) {
    const C = this.ctx; if (!C) return; const t = C.currentTime; const o = C.createOscillator(); const g = C.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  shot(kind: string, dist = 0) {
    const fall = 1 / (1 + dist * 0.03);
    switch (kind) {
      case 'pistol': this.burst(0.18, 2400, 0.7, 0.6 * fall); this.thump(180, 50, 0.12, 0.5 * fall); break;
      case 'smg': this.burst(0.1, 2800, 0.7, 0.45 * fall); this.thump(160, 60, 0.08, 0.35 * fall); break;
      case 'shotgun': this.burst(0.4, 1200, 0.5, 0.9 * fall); this.thump(120, 35, 0.3, 0.9 * fall); break;
      case 'rifle': this.burst(0.22, 3200, 0.6, 0.7 * fall); this.thump(200, 50, 0.15, 0.6 * fall); break;
      case 'sniper': this.burst(0.7, 1800, 0.4, 0.9 * fall); this.thump(140, 30, 0.5, 1 * fall); break;
      case 'rpg': this.burst(0.6, 600, 0.6, 0.6 * fall); this.thump(90, 40, 0.4, 0.5 * fall); break;
      case 'melee': this.thump(220, 80, 0.08, 0.4); break;
    }
  }
  boom(dist = 0) { const f = 1 / (1 + dist * 0.02); this.burst(2.2, 400, 0.3, 1.2 * f); this.thump(70, 20, 1.4, 1.4 * f); this.burst(1.2, 3000, 0.3, 0.3 * f, 'highpass', 0.05); }
  ding(v = 1) { this.thump(1320, 1316, 0.45, 0.12 * v); setTimeout(() => this.thump(1320, 1316, 0.45, 0.12 * v), 190); }
  /** race countdown beep: low for 3-2-1, high for go and checkpoints */
  beep(hi = false) { this.thump(hi ? 1760 : 880, hi ? 1760 : 880, hi ? 0.35 : 0.18, 0.16); }
  click() { this.thump(900, 600, 0.05, 0.15); }
  cash() { this.thump(1200, 1600, 0.08, 0.2); setTimeout(() => this.thump(1600, 2100, 0.1, 0.2), 70); }
  crash(v: number) { this.burst(0.5, 700, 0.5, Math.min(1.2, v * 0.08)); this.thump(90, 40, 0.3, Math.min(1, v * 0.06)); }
  /** a building coming down: long low roar with crunches */
  rumble(dist = 0) { const f = 1 / (1 + dist * 0.012); this.burst(4.5, 160, 0.5, 1.6 * f); this.thump(48, 22, 3.8, 1.5 * f); for (let i = 0; i < 6; i++) this.burst(0.5, 1400, 0.4, 0.35 * f, 'bandpass', 0.3 + i * 0.45); }
  private sir?: { o: OscillatorNode; g: GainNode; lfo: OscillatorNode };
  /** a wailing police siren; `level` 0 to 1 is how close the nearest cruiser is */
  siren(level: number) {
    const C = this.ctx; if (!C) return;
    if (!this.sir) {
      if (level <= 0) return;
      const o = C.createOscillator(); o.type = 'triangle'; o.frequency.value = 900; const lfo = C.createOscillator(); lfo.frequency.value = 0.35; const lg = C.createGain(); lg.gain.value = 380;
      lfo.connect(lg).connect(o.frequency); const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.8; const g = C.createGain(); g.gain.value = 0;
      o.connect(f).connect(g).connect(this.master); o.start(); lfo.start(); this.sir = { o, g, lfo };
    }
    this.sir.g.gain.setTargetAtTime(Math.min(1, level) ** 1.5 * 0.08, C.currentTime, 0.2);
  }
  engine(on: boolean, rpm = 0, load = 0) {
    const C = this.ctx; if (!C) return;
    if (!this.eng) {
      const o1 = C.createOscillator(), o2 = C.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = C.createGain(); g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g).connect(this.master); o1.start(); o2.start(); this.eng = { o1, o2, g, f };
    }
    const e = this.eng; const t = C.currentTime; const hz = 32 + rpm * 120 + load * 10;
    e.o1.frequency.setTargetAtTime(hz, t, 0.05); e.o2.frequency.setTargetAtTime(hz * 0.5, t, 0.05); e.f.frequency.setTargetAtTime(300 + rpm * 1400 + load * 400, t, 0.05);
    e.g.gain.setTargetAtTime(on ? 0.07 + load * 0.05 : 0, t, 0.08);
  }
}
