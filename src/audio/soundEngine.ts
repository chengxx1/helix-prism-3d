import { createSeededRandom, SeededRng } from '../core/random';

/**
 * Pure Web Audio API procedural synthesizer for Helix Prism 3D.
 * Zero external audio assets; strictly subordinate to YouTube Playables host mute.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;

  private hostAudioEnabled = true;
  private hostPaused = false;
  private bgmUserEnabled = false;
  private duckLevel = 1;

  private bgmTimerId: number | null = null;
  private bgmStep = 0;
  private readonly rng: SeededRng = createSeededRandom(0x51a7c0de);

  // Pentatonic / Lydian crystalline twilight scale (Hz)
  private readonly chimeScale = [
    523.25, // C5
    587.33, // D5
    659.25, // E5
    783.99, // G5
    880.0, // A5
    1046.5, // C6
    1174.66, // D6
    1318.51, // E6
    1567.98, // G6
  ];

  private readonly ambientChords = [
    [130.81, 196.0, 246.94, 329.63], // Cmaj7
    [110.0, 164.81, 220.0, 293.66], // Am9
    [146.83, 220.0, 261.63, 329.63], // Dm9
    [123.47, 185.0, 246.94, 311.13], // B/G twilight lift
  ];

  public get isHostAudioEnabled(): boolean {
    return this.hostAudioEnabled;
  }

  public get isBgmEnabled(): boolean {
    return this.bgmUserEnabled;
  }

  public get isBgmAudiblyActive(): boolean {
    return this.hostAudioEnabled && !this.hostPaused && this.bgmUserEnabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.hostAudioEnabled) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.sfxBus = this.ctx.createGain();
        this.bgmBus = this.ctx.createGain();

        this.masterGain.gain.value = this.hostAudioEnabled && !this.hostPaused ? 0.72 : 0;
        this.sfxBus.gain.value = 0.9;
        this.bgmBus.gain.value = 0.24;

        this.sfxBus.connect(this.masterGain);
        this.bgmBus.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        return null;
      }
    }

    return this.ctx;
  }

  public unlock(): void {
    if (!this.hostAudioEnabled || this.hostPaused) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore browser autoplay restrictions until gesture
      });
    }
    this.syncBgmLoop();
  }

  public setHostAudioEnabled(enabled: boolean): void {
    this.hostAudioEnabled = Boolean(enabled);
    this.applyAudioPolicy();
  }

  public setHostPaused(paused: boolean): void {
    this.hostPaused = Boolean(paused);
    this.applyAudioPolicy();
  }

  public toggleBgm(): boolean {
    // Strictly subordinate: never unmute or start audio while YouTube host is muted
    if (!this.hostAudioEnabled) {
      this.stopBgmLoop();
      return this.bgmUserEnabled;
    }
    this.bgmUserEnabled = !this.bgmUserEnabled;
    this.unlock();
    this.syncBgmLoop();
    return this.bgmUserEnabled;
  }

  public setDuck(level: number): void {
    this.duckLevel = Math.max(0.25, Math.min(1, level));
    if (this.bgmBus && this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      this.bgmBus.gain.setTargetAtTime(0.24 * this.duckLevel, now, 0.03);
    }
  }

  private applyAudioPolicy(): void {
    const allowSound = this.hostAudioEnabled && !this.hostPaused;
    if (!allowSound) {
      this.stopBgmLoop();
      if (this.masterGain && this.ctx) {
        try {
          const now = this.ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setTargetAtTime(0, now, 0.01);
        } catch {
          // Safe guard
        }
      }
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {
          // Ignore
        });
      }
      return;
    }

    if (this.ctx && this.masterGain) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Wait for gesture
        });
      }
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.72, now, 0.025);
      } catch {
        // Safe guard
      }
    }
    this.syncBgmLoop();
  }

  private syncBgmLoop(): void {
    if (!this.isBgmAudiblyActive) {
      this.stopBgmLoop();
      return;
    }
    if (this.bgmTimerId !== null) return;
    this.triggerAmbientBar();
    this.bgmTimerId = window.setInterval(() => {
      if (!this.isBgmAudiblyActive) {
        this.stopBgmLoop();
        return;
      }
      this.triggerAmbientBar();
    }, 2400);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  private triggerAmbientBar(): void {
    if (!this.isBgmAudiblyActive) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmBus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const chord = this.ambientChords[this.bgmStep % this.ambientChords.length];
    this.bgmStep += 1;

    for (let i = 0; i < chord.length; i += 1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(chord[i], now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720 + i * 160, now);

      const peak = i === 0 ? 0.16 : 0.075;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.35);

      osc.connect(filter).connect(gain).connect(this.bgmBus);
      osc.start(now);
      osc.stop(now + 2.4);
    }
  }

  private canPlaySfx(): boolean {
    if (!this.hostAudioEnabled || this.hostPaused) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore until gesture
      });
    }
    return ctx.state === 'running';
  }

  private jitter(spread = 0.04): number {
    return 1 + (this.rng() - 0.5) * 2 * spread;
  }

  public playUiClick(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760 * this.jitter(0.03), now);
    osc.frequency.exponentialRampToValueAtTime(1120, now + 0.045);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playBounce(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const pitch = this.jitter(0.045);

    // Elastic body pluck
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(410 * pitch, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(295 * pitch, now + 0.13);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.145);

    // Crystalline glass ping overtone
    const overtone = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(880 * pitch, now);
    oGain.gain.setValueAtTime(0.07, now);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    overtone.connect(oGain).connect(this.sfxBus);
    overtone.start(now);
    overtone.stop(now + 0.09);
  }

  public playFloorPass(streak: number): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const idx = Math.min(this.chimeScale.length - 1, Math.max(0, streak - 1));
    const baseFreq = this.chimeScale[idx] * this.jitter(0.015);

    const osc = this.ctx.createOscillator();
    const shimmer = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const sGain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.015, now + 0.18);

    shimmer.type = 'triangle';
    shimmer.frequency.setValueAtTime(baseFreq * 2.0, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    sGain.gain.setValueAtTime(0.08, now);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(gain).connect(this.sfxBus);
    shimmer.connect(sGain).connect(this.sfxBus);
    osc.start(now);
    shimmer.start(now);
    osc.stop(now + 0.25);
    shimmer.stop(now + 0.16);
  }

  public playFeverIgnite(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const notes = [440, 659.25, 880];

    for (let i = 0; i < notes.length; i += 1) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(notes[i] * 0.92, now);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.25, now + 0.28);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(3400, now + 0.24);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      osc.connect(filter).connect(gain).connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  }

  public playFeverSmash(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;

    // Punchy sub-bass impact
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    sub.connect(subGain).connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + 0.26);

    // Filtered noise crystalline shatter burst
    const sampleCount = Math.floor(this.ctx.sampleRate * 0.24);
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (this.rng() * 2 - 1) * Math.exp(-i / (sampleCount * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(2400, now);
    bandpass.Q.value = 1.4;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.32, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.23);

    noise.connect(bandpass).connect(nGain).connect(this.sfxBus);
    noise.start(now);

    // Sparkling crystal shard pings
    const shardFreqs = [1318.5, 1760, 2349.3];
    for (let i = 0; i < shardFreqs.length; i += 1) {
      const ping = this.ctx.createOscillator();
      const pGain = this.ctx.createGain();
      const t0 = now + i * 0.028;
      ping.type = 'sine';
      ping.frequency.setValueAtTime(shardFreqs[i] * this.jitter(0.04), t0);
      pGain.gain.setValueAtTime(0.11, t0);
      pGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      ping.connect(pGain).connect(this.sfxBus);
      ping.start(t0);
      ping.stop(t0 + 0.15);
    }
  }

  public playStageClear(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const fanfare = [523.25, 659.25, 783.99, 987.77, 1046.5];

    for (let i = 0; i < fanfare.length; i += 1) {
      const t0 = now + i * 0.068;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === fanfare.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(fanfare[i], t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.2, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (i === fanfare.length - 1 ? 0.5 : 0.24));

      osc.connect(gain).connect(this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + 0.52);
    }
  }

  public playHazardFail(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;

    // Low dissonant crunch
    const freqs = [196, 138.59];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.42, now + 0.36);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.36);

      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

      osc.connect(filter).connect(gain).connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.4);
    }
  }
}

export const soundEngine = new SoundEngine();
