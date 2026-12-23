/** All sound is synthesised: a heartbeat that sets the tempo, a slow harmonic score, wind, sea and the beast. */
export class Score {
  private ctx: AudioContext | null = null; private out!: GainNode; private wind!: GainNode; private windF!: BiquadFilterNode; private sea!: GainNode; private rumble!: GainNode; private verb!: ConvolverNode; private music!: GainNode;
  private noise!: AudioBuffer; private next = 0; private beat = 0; private root = 41.2; private mode = [0, 3, 7, 10, 14, 15, 19]; private vol = 0.8; near = 0; bpm = 46; private seed = 1; playing = false;
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    const c = this.ctx, comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; this.out = c.createGain(); this.out.gain.value = this.vol; this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = this.noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.97 + w * 0.03; d[i] = w * 0.25 + b * 3; }
    const ir = c.createBuffer(2, c.sampleRate * 3.5, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / q.length) ** 3; }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = 0.35; this.verb.connect(vg).connect(this.out);
    this.music = c.createGain(); this.music.gain.value = 0.75; this.music.connect(this.out); this.music.connect(this.verb);
    const loop = (type: BiquadFilterType, f: number, q: number): [GainNode, BiquadFilterNode] => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(0, Math.random() * 2); return [g, fl]; };
    [this.wind, this.windF] = loop('bandpass', 480, 0.8); [this.sea] = loop('lowpass', 340, 0.4); [this.rumble] = loop('lowpass', 75, 1.2); this.next = c.currentTime + 0.2;
  }
  volume(v: number): void { this.vol = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  suspend(on: boolean): void { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }
  tune(seed: number): void { this.seed = seed || 1; this.root = 36.7 * 2 ** ((seed % 7) / 12); this.mode = [[0, 3, 7, 10, 14, 15, 19], [0, 2, 7, 9, 14, 16, 19], [0, 3, 5, 10, 12, 15, 17], [0, 1, 7, 8, 12, 13, 19]][(seed >>> 4) % 4]!; }
  major(): void { this.mode = [0, 4, 7, 11, 14, 16, 19]; }
  private env(g: GainNode, t: number, a: number, peak: number, d: number): void { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  private tone(t: number, f: number, type: OscillatorType, a: number, peak: number, d: number, to?: number, bus: AudioNode = this.music, cut = 2400): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d); this.env(g, t, a, peak, d); o.connect(l).connect(g).connect(bus); o.start(t); o.stop(t + a + d + 0.05);
  }
  private hiss(t: number, f: number, q: number, a: number, peak: number, d: number, to?: number, type: BiquadFilterType = 'bandpass'): void {
    const c = this.ctx!, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = type; l.Q.value = q; l.frequency.setValueAtTime(f, t); if (to) l.frequency.exponentialRampToValueAtTime(to, t + a + d); this.env(g, t, a, peak, d); s.connect(l).connect(g); g.connect(this.out); g.connect(this.verb); s.start(t, Math.random() * 2); s.stop(t + a + d + 0.05);
  }
  private rnd(): number { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  update(height: number, speed: number, shake: number): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime, k = 0.3; this.wind.gain.setTargetAtTime(0.05 + Math.min(0.32, height / 900 + speed / 130), t, k); this.windF.frequency.setTargetAtTime(330 + height * 1.4 + speed * 22, t, k); this.sea.gain.setTargetAtTime(Math.max(0.02, 0.3 - height / 260), t, k); this.rumble.gain.setTargetAtTime(shake * 1.1, t, 0.08);
    while (this.next < t + 0.15) {
      const q = this.next, len = 60 / this.bpm, n = this.near, b = this.beat++;
      this.tone(q, 62, 'sine', 0.008, 0.5 + n * 0.35, 0.2, 34, this.out); this.tone(q + len * 0.27, 54, 'sine', 0.008, 0.3 + n * 0.25, 0.22, 31, this.out);
      if (this.playing) {
        if (b % 8 === 0) { const sh = [0, 0, -4, 3, -2, 5][Math.floor(b / 8) % 6]!; for (const i of [0, 2, 3, 4]) this.tone(q, this.root * 2 * 2 ** ((this.mode[i]! + sh) / 12), i ? 'triangle' : 'sawtooth', len * 2.5, i ? 0.05 : 0.07, len * 7, undefined, this.music, 420 + n * 900); }
        for (let e = 0; e < 2; e++) if (this.rnd() < 0.22 + n * 0.5) this.tone(q + e * len / 2, this.root * 8 * 2 ** (this.mode[Math.floor(this.rnd() * 7)]! / 12), 'sine', 0.01, 0.055, 1.6);
        if (n > 0.35) { this.hiss(q + len / 2, 190, 1.4, 0.004, 0.22 * n, 0.16); if (n > 0.6) for (const e of [0.25, 0.75]) this.hiss(q + len * e, 3200, 2, 0.002, 0.05 * n, 0.05); }
        if (n > 0.7 && b % 4 === 0) this.tone(q, this.root * 4 * 2 ** (this.mode[[0, 2, 3, 1][(b / 4) % 4]!]! / 12), 'sawtooth', len * 0.4, 0.07, len * 3, undefined, this.music, 1500);
      }
      this.next += len;
    }
  }
  get pulse(): number { if (!this.ctx) return 0; return this.beat; }
  sfx(k: 'step' | 'hook' | 'bite' | 'jump' | 'land' | 'grip' | 'shrine' | 'seal' | 'tick' | 'relic' | 'splash' | 'warn' | 'shake' | 'roar' | 'strike' | 'vent' | 'tired' | 'ui' | 'end'): void {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime + 0.005, r = this.root * 4;
    switch (k) {
      case 'step': this.hiss(t, 300 + Math.random() * 260, 1.4, 0.003, 0.12, 0.06); break;
      case 'grip': this.hiss(t, 900 + Math.random() * 400, 2, 0.004, 0.1, 0.07); break;
      case 'hook': this.hiss(t, 900, 3, 0.01, 0.4, 0.22, 3800); this.tone(t, 180, 'square', 0.003, 0.12, 0.06, 90, this.out); break;
      case 'bite': this.tone(t, 1250, 'triangle', 0.001, 0.25, 0.25, 820, this.out); this.hiss(t, 2600, 5, 0.001, 0.25, 0.07); break;
      case 'jump': this.hiss(t, 520, 1, 0.01, 0.14, 0.13, 900); break;
      case 'land': this.tone(t, 110, 'sine', 0.003, 0.4, 0.13, 50, this.out); this.hiss(t, 400, 1, 0.003, 0.2, 0.1); break;
      case 'tick': this.tone(t, r * 2.5 + Math.random() * 30, 'triangle', 0.003, 0.07, 0.12, undefined, this.out); break;
      case 'shrine': [0, 7, 12, 19].forEach((n, i) => this.tone(t + i * 0.1, r * 2 * 2 ** (n / 12), 'sine', 0.01, 0.15, 1.6)); break;
      case 'relic': [12, 16, 19, 23, 26].forEach((n, i) => this.tone(t + i * 0.13, r * 2 * 2 ** (n / 12), 'triangle', 0.01, 0.12, 2)); break;
      case 'seal': this.tone(t, 90, 'sawtooth', 0.005, 0.5, 1.6, 28, this.out, 700); this.hiss(t, 2400, 0.7, 0.003, 0.7, 1.2, 150); [0, 7, 12].forEach((n) => this.tone(t + 0.15, r * 2 ** (n / 12), 'sawtooth', 0.05, 0.12, 2.6)); break;
      case 'splash': this.hiss(t, 1600, 0.5, 0.01, 0.9, 1.1, 220); break;
      case 'warn': this.tone(t, 48, 'sawtooth', 0.5, 0.4, 1.7, 40, this.out, 240); break;
      case 'shake': this.hiss(t, 120, 0.8, 0.1, 1, 2.6, 60, 'lowpass'); break;
      case 'roar': this.tone(t, 78, 'sawtooth', 0.35, 0.6, 2.7, 36, this.verb, 760); this.tone(t, 83, 'square', 0.35, 0.35, 2.6, 39, this.out, 520); this.hiss(t, 620, 0.8, 0.4, 0.7, 2.6, 180); break;
      case 'strike': this.tone(t, 130, 'sawtooth', 0.004, 0.8, 1.4, 24, this.out, 900); this.hiss(t, 900, 0.5, 0.003, 1, 1.3, 90); break;
      case 'vent': this.hiss(t, 1500, 0.8, 0.02, 0.45, 0.8, 500); break;
      case 'tired': this.tone(t, 220, 'triangle', 0.01, 0.18, 0.3, 140, this.out); break;
      case 'ui': this.tone(t, 520, 'sine', 0.003, 0.09, 0.12, undefined, this.out); break;
      case 'end': [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this.tone(t + i * 0.22, r * 2 ** (n / 12), 'triangle', 0.05, 0.13, 4)); break;
    }
  }
}
