const RING_BOOST_FREQS = [440, 660, 880] as const;
const SECTOR_COMPLETE_NOTES = [523.25, 659.25, 783.99, 1046.5] as const;
const MAX_CONCURRENT_VOICES = 12;

class StratosAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private muted = false;
  private initialized = false;
  private activeVoices = 0;
  private lastHumUpdate = -1;
  private lastHumActive = false;
  private lastHumFocusing = false;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.32;
      this.masterGain.connect(this.ctx.destination);

      // Continuous subtle aerospace jet turbine hum
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 180;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 68;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 34;

      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc.start();
      this.engineSubOsc.start();
      this.initialized = true;
    } catch {
      // Gracefully ignore audio errors in restricted headless environments
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.32, this.ctx.currentTime, 0.03);
    }
  }

  public setSuspended(suspended: boolean): void {
    if (!this.ctx) return;
    if (suspended && this.ctx.state === 'running') {
      void this.ctx.suspend();
    } else if (!suspended && this.ctx.state === 'suspended' && this.initialized) {
      void this.ctx.resume();
    }
  }

  private canSpawnVoice(): boolean {
    return (
      this.ctx !== null &&
      this.masterGain !== null &&
      !this.muted &&
      this.ctx.state === 'running' &&
      this.activeVoices < MAX_CONCURRENT_VOICES
    );
  }

  private trackVoice(osc: OscillatorNode, ...nodes: AudioNode[]): void {
    this.activeVoices++;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc.disconnect();
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].disconnect();
      }
    };
  }

  public updateEngineHum(active: boolean, mach: number, focusing: boolean, lateralEffort: number): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    const effectiveActive = active && !this.muted;
    const stateChanged =
      effectiveActive !== this.lastHumActive || focusing !== this.lastHumFocusing;

    if (!stateChanged && now - this.lastHumUpdate < 0.065) return;
    this.lastHumUpdate = now;
    this.lastHumActive = effectiveActive;
    this.lastHumFocusing = focusing;

    if (!effectiveActive) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = focusing ? 48 : 62 + Math.min(mach, 6) * 9 + lateralEffort * 14;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(focusing ? 120 : 190 + mach * 35, now, 0.08);
    this.engineGain.gain.setTargetAtTime(focusing ? 0.07 : 0.1, now, 0.08);
  }

  public playClick(): void {
    this.init();
    if (!this.ctx || !this.masterGain || this.muted || this.activeVoices >= MAX_CONCURRENT_VOICES) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.045);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playNearMiss(combo: number): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const pitchBoost = Math.min(combo, 10) * 52;
    const jitter = 0.96 + Math.random() * 0.08;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((480 + pitchBoost) * jitter, now);
    osc.frequency.exponentialRampToValueAtTime((920 + pitchBoost * 1.4) * jitter, now + 0.14);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playRingBoost(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;
    for (let idx = 0; idx < RING_BOOST_FREQS.length; idx++) {
      if (this.activeVoices >= MAX_CONCURRENT_VOICES) break;
      const f = RING_BOOST_FREQS[idx];
      const start = now + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);
      osc.frequency.exponentialRampToValueAtTime(f * 1.25, start + 0.22);
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(master);
      this.trackVoice(osc, gain);
      osc.start(start);
      osc.stop(start + 0.26);
    }
  }

  public playBarrelRoll(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + 0.12);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.26);
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.26);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, filter, gain);
    osc.start(now);
    osc.stop(now + 0.29);
  }

  public playLaserTelegraph(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.42);
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.36);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playHit(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    gain.gain.setValueAtTime(0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playShieldDeflect(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.16);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playPickup(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.18);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playEmpBlast(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(125, now);
    bass.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    bassGain.gain.setValueAtTime(0.55, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    bass.connect(bassGain);
    bassGain.connect(master);
    this.trackVoice(bass, bassGain);
    bass.start(now);
    bass.stop(now + 0.6);

    const sweep = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(1400, now);
    sweep.frequency.exponentialRampToValueAtTime(110, now + 0.36);
    sweepGain.gain.setValueAtTime(0.18, now);
    sweepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sweep.connect(sweepGain);
    sweepGain.connect(master);
    this.trackVoice(sweep, sweepGain);
    sweep.start(now);
    sweep.stop(now + 0.4);
  }

  public playWarp(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(1850, now + 0.72);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.78);
  }

  public playSectorComplete(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;
    for (let i = 0; i < SECTOR_COMPLETE_NOTES.length; i++) {
      if (this.activeVoices >= MAX_CONCURRENT_VOICES) break;
      const freq = SECTOR_COMPLETE_NOTES[i];
      const start = now + i * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(master);
      this.trackVoice(osc, gain);
      osc.start(start);
      osc.stop(start + 0.58);
    }
  }

  public playDefeat(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.75);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.8);
  }

  public playPlasmaFire(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(920 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(210 * jitter, now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.078);
  }

  public playMissileLaunch(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.22);
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.22);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, filter, gain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public playEnemyDestroyed(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.18);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(master);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.22);

    if (this.activeVoices < MAX_CONCURRENT_VOICES - 2) {
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(98, now);
      sub.frequency.exponentialRampToValueAtTime(32, now + 0.22);
      subGain.gain.setValueAtTime(0.26, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      sub.connect(subGain);
      subGain.connect(master);
      this.trackVoice(sub, subGain);
      sub.start(now);
      sub.stop(now + 0.25);
    }
  }

  public playOverheat(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.22);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    this.trackVoice(osc, gain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playBossDefeated(): void {
    if (!this.canSpawnVoice()) return;
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    for (let i = 0; i < notes.length; i++) {
      if (this.activeVoices >= MAX_CONCURRENT_VOICES) break;
      const start = now + i * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(master);
      this.trackVoice(osc, gain);
      osc.start(start);
      osc.stop(start + 0.58);
    }
  }
}

export const stratosAudio = new StratosAudioEngine();
