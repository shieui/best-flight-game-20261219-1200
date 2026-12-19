// Synthesised sound: engine hum pitched by throttle, wind that rises with
// airspeed, gate chimes and a landing jingle. Everything is generated with
// WebAudio oscillators and filtered noise — no audio files at all.
export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastWarning = 0;
  }

  // Browsers only allow audio after a user gesture, so the context is
  // created lazily on the first key press or click.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, plus a sub sine.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    this.engineFilter = filter;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    const gainB = ctx.createGain(); gainB.gain.value = 0.35;
    const gainSub = ctx.createGain(); gainSub.gain.value = 0.8;
    this.oscA.connect(filter);
    this.oscB.connect(gainB); gainB.connect(filter);
    this.oscSub.connect(gainSub); gainSub.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start(); this.oscSub.start();

    // Wind: looping filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // soften into a whoosh
      data[i] = last * 2.4;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 780;
    band.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(band);
    band.connect(this.windGain);
    this.windGain.connect(this.master);
    noise.start();
  }

  // Called every frame while flying.
  update(plane, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.25 + plane.throttle * 0.75 + (plane.boost ? 0.22 : 0) : 0;
    const base = 52 + rpm * 118;
    this.oscA.frequency.setTargetAtTime(base, t, 0.08);
    this.oscB.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.08);
    this.oscSub.frequency.setTargetAtTime(base * 0.5, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(380 + rpm * 950, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.028 + rpm * 0.055 : 0, t, 0.12);
    const wind = flying ? Math.min(0.16, Math.max(0, (plane.speed - 30) / 620)) : 0;
    this.windGain.gain.setTargetAtTime(wind, t, 0.2);
  }

  tone(freq, start, dur, type = 'sine', gain = 0.16) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  gateChime(accuracy) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = accuracy > 0.8 ? 1046 : 880; // a bullseye rings higher
    this.tone(base, t, 0.5, 'sine', 0.18);
    this.tone(base * 1.5, t + 0.09, 0.6, 'sine', 0.15);
    if (accuracy > 0.8) this.tone(base * 2, t + 0.18, 0.7, 'triangle', 0.12);
  }

  touchdownThud(hard) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(hard ? 62 : 84, t, hard ? 0.5 : 0.3, 'sine', hard ? 0.4 : 0.22);
  }

  crashNoise() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.tone(48, t, 0.9, 'sawtooth', 0.3);
    this.tone(36, t + 0.08, 1.1, 'square', 0.2);
  }

  successJingle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [659, 784, 988, 1319].forEach((f, i) => this.tone(f, t + i * 0.14, 0.65, 'triangle', 0.17));
  }

  stallWarning(now) {
    if (!this.ctx || now - this.lastWarning < 0.85) return;
    this.lastWarning = now;
    this.tone(1244, this.ctx.currentTime, 0.16, 'square', 0.045);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
