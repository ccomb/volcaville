/** Every sound is computed here: no recording to download. */
export class Sound {
  on = true;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private jet!: { gain: GainNode; filter: BiquadFilterNode };
  private motor!: { gain: GainNode; tone: OscillatorNode; sub: OscillatorNode };
  private rumble!: { gain: GainNode; filter: BiquadFilterNode };
  private stride = 0;

  /** Browsers only let sound start from a click. */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? 0.5 : 0;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let k = 0; k < data.length; k++) data[k] = Math.random() * 2 - 1;
    const hiss = (type: BiquadFilterType, frequency: number): { gain: GainNode; filter: BiquadFilterNode } => {
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = this.noise; source.loop = true;
      filter.type = type; filter.frequency.value = frequency; gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start();
      return { gain, filter };
    };
    this.wind = hiss('lowpass', 380);
    this.jet = hiss('bandpass', 900);
    this.rumble = hiss('lowpass', 70);
    const gain = ctx.createGain(), soft = ctx.createBiquadFilter(), tone = ctx.createOscillator(), sub = ctx.createOscillator();
    gain.gain.value = 0; soft.type = 'lowpass'; soft.frequency.value = 620;
    tone.type = 'sawtooth'; sub.type = 'triangle';
    tone.connect(soft); sub.connect(soft); soft.connect(gain).connect(this.master);
    tone.start(); sub.start();
    this.motor = { gain, tone, sub };
  }
  toggle(on: boolean): void { this.on = on; if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.1); }

  update(now: { height: number; speed: number; jets: boolean; car: number | null; walking: boolean; lava: number; inside: boolean }, dt: number): void {
    const { ctx } = this;
    if (!ctx) return;
    const ease = (p: AudioParam, v: number, t = 0.12): void => { p.setTargetAtTime(v, ctx.currentTime, t); };
    ease(this.wind.gain.gain, now.inside ? 0.05 : 0.07 + Math.min(0.35, now.height / 500 + now.speed / 160), 0.4);
    ease(this.wind.filter.frequency, now.inside ? 160 : 300 + now.speed * 14 + now.height * 1.5, 0.4);
    ease(this.jet.gain.gain, now.jets ? 0.42 : 0, 0.07);
    ease(this.rumble.gain.gain, now.lava * 1.6, 0.4);
    ease(this.motor.gain.gain, now.car === null ? 0 : 0.09 + Math.min(0.08, Math.abs(now.car) / 300));
    if (now.car !== null) {
      const v = Math.abs(now.car), gear = v < 9 ? v / 9 : v < 20 ? 0.45 + (v - 9) / 20 : 0.5 + (v - 20) / 60; // three gears
      ease(this.motor.tone.frequency, 46 + 92 * gear, 0.05); ease(this.motor.sub.frequency, 23 + 46 * gear, 0.05);
    }
    if (now.walking) {
      this.stride += now.speed * dt;
      if (this.stride > 2.3) { this.stride = 0; this.burst(0.05, now.inside ? 1500 : 700, 0.09); }
    }
  }
  private burst(length: number, frequency: number, level: number): void {
    const { ctx } = this;
    if (!ctx) return;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noise; filter.type = 'bandpass'; filter.frequency.value = frequency * (0.85 + Math.random() * 0.3);
    gain.gain.setValueAtTime(level, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(0, Math.random()); source.stop(ctx.currentTime + length);
  }
  private note(frequency: number, at: number, length: number, level = 0.16, type: OscillatorType = 'triangle'): void {
    const { ctx } = this;
    if (!ctx) return;
    const tone = ctx.createOscillator(), gain = ctx.createGain(), t0 = ctx.currentTime + at;
    tone.type = type; tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, t0); gain.gain.linearRampToValueAtTime(level, t0 + 0.015); gain.gain.exponentialRampToValueAtTime(0.001, t0 + length);
    tone.connect(gain).connect(this.master);
    tone.start(t0); tone.stop(t0 + length);
  }
  play(what: 'door' | 'found' | 'win' | 'bump' | 'tick' | 'case'): void {
    switch (what) {
      case 'door': this.burst(0.5, 420, 0.4); this.note(196, 0, 0.5, 0.1); this.note(294, 0.09, 0.6, 0.1); break;
      case 'found': [523, 659, 784].forEach((f, k) => this.note(f, k * 0.09, 0.5, 0.1)); break;
      case 'win': [392, 523, 659, 784, 1047].forEach((f, k) => this.note(f, k * 0.12, 0.9, 0.16)); break;
      case 'case': [220, 262, 330].forEach((f, k) => this.note(f, k * 0.16, 0.7, 0.12, 'sine')); break;
      case 'bump': this.burst(0.25, 160, 0.9); break;
      case 'tick': this.note(880, 0, 0.08, 0.06); break;
    }
  }
}
