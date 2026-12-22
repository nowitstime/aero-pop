import type { SoundEvent } from './types';

type ThrottleChannel =
  | 'pop'
  | 'rapid'
  | 'chain'
  | 'splash'
  | 'glassClink'
  | 'pinDeflect'
  | 'shellBlock'
  | 'shellOpen'
  | 'crystalShatter'
  | 'bossArrival'
  | 'bossShatter'
  | 'tierComplete'
  | 'feverStart';

const CHANNEL_COOLDOWNS_MS: Record<ThrottleChannel, number> = {
  pop: 38,
  rapid: 45,
  chain: 42,
  splash: 60,
  glassClink: 45,
  pinDeflect: 110,
  shellBlock: 60,
  shellOpen: 160,
  crystalShatter: 80,
  bossArrival: 1500,
  bossShatter: 220,
  tierComplete: 180,
  feverStart: 1000,
};

const PENTATONIC_RATIOS = [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52];

export class AeroSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private muted = false;
  private lastPlayed: Partial<Record<ThrottleChannel, number>> = {};
  private manualComboStep = 0;
  private lastManualPopMs = -Infinity;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getOrCreateContext(fromUserGesture: boolean): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;

    if (!this.ctx) {
      if (!fromUserGesture) return null;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        const ctx = new AudioCtx();
        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.85;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 18;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;

        masterGain.connect(compressor);
        compressor.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = masterGain;
        this.compressor = compressor;
      } catch {
        return null;
      }
    }

    // iOS Safari also uses a non-standard 'interrupted' state after calls and app switches
    if (this.ctx.state !== 'running') {
      if (fromUserGesture) {
        void this.ctx.resume().catch(() => {});
      }
      return null;
    }

    return this.ctx;
  }

  public unlock(): void {
    this.getOrCreateContext(true);
  }

  public dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.lastPlayed = {};
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return this.masterGain ?? ctx.destination;
  }

  private canPlay(channel: ThrottleChannel): boolean {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastPlayed[channel] ?? -Infinity;
    if (nowMs - prev < CHANNEL_COOLDOWNS_MS[channel]) return false;
    this.lastPlayed[channel] = nowMs;
    return true;
  }

  public playEvents(events: SoundEvent[]): void {
    if (events.length === 0 || this.muted) return;
    let playedTier = false;
    let playedCrystal = false;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'tierComplete') {
        if (!playedTier) {
          playedTier = true;
          this.playTierComplete();
        }
      } else if (ev.type === 'feverStart') {
        this.playFeverStart();
      } else if (ev.type === 'bossShatter') {
        this.playBossShatter();
      } else if (ev.type === 'bossArrival') {
        this.playBossArrival();
      } else if (ev.type === 'crystalShatter') {
        if (!playedCrystal) {
          playedCrystal = true;
          this.playCrystalShatter();
        }
      } else if (ev.type === 'mode') {
        this.playModeEffect(ev.mode);
      } else if (ev.type === 'glassClink') {
        this.playGlassClink(ev.damageRatio);
      } else if (ev.type === 'pinDeflect') {
        this.playPinDeflect();
      } else if (ev.type === 'shellBlock') {
        this.playShellBlock();
      } else if (ev.type === 'shellOpen') {
        this.playShellOpen();
      } else if (ev.type === 'pop') {
        this.playBubblePop(ev.radius, ev.rarity, ev.passive);
      }
    }
  }

  public playBubblePop(radius = 40, rarity = 0, passive = false): void {
    const ctx = this.getOrCreateContext(!passive);
    if (!ctx || !this.canPlay('pop')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const clampedR = Math.max(18, Math.min(70, radius));
    const sizeNorm = (clampedR - 18) / 52;
    const jitter = 0.94 + Math.random() * 0.12;
    let comboMult = 1;
    if (!passive) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastManualPopMs <= 700) {
        this.manualComboStep = Math.min(PENTATONIC_RATIOS.length - 1, this.manualComboStep + 1);
      } else {
        this.manualComboStep = 0;
      }
      this.lastManualPopMs = nowMs;
      comboMult = PENTATONIC_RATIOS[this.manualComboStep];
    }
    const baseFreq = (700 - sizeNorm * 280) * jitter * (1 + rarity * 0.22);
    const glassFreq = baseFreq * (passive ? 2.45 : 1.75 * comboMult);
    const volScale = passive ? 0.42 : 1;

    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(baseFreq * 0.58, now);
    popOsc.frequency.exponentialRampToValueAtTime(baseFreq * 1.98, now + 0.068);

    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.linearRampToValueAtTime(0.16 * volScale, now + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    popOsc.connect(popGain);
    popGain.connect(out);
    popOsc.start(now);
    popOsc.stop(now + 0.095);

    const glassOsc = ctx.createOscillator();
    const glassGain = ctx.createGain();
    glassOsc.type = 'triangle';
    glassOsc.frequency.setValueAtTime(glassFreq, now + 0.004);
    glassOsc.frequency.exponentialRampToValueAtTime(glassFreq * 1.18, now + 0.08);

    glassGain.gain.setValueAtTime(0.0001, now + 0.004);
    glassGain.gain.linearRampToValueAtTime((0.045 + rarity * 0.05) * volScale, now + 0.012);
    glassGain.gain.exponentialRampToValueAtTime(0.0001, now + (0.12 + rarity * 0.12));

    glassOsc.connect(glassGain);
    glassGain.connect(out);
    glassOsc.start(now + 0.004);
    glassOsc.stop(now + 0.25);

    if (rarity >= 0.32 && !passive) {
      const shimmerOsc = ctx.createOscillator();
      const shimmerGain = ctx.createGain();
      shimmerOsc.type = 'sine';
      shimmerOsc.frequency.setValueAtTime(baseFreq * 3.0, now + 0.025);
      shimmerGain.gain.setValueAtTime(0.0001, now + 0.025);
      shimmerGain.gain.linearRampToValueAtTime(0.045, now + 0.04);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      shimmerOsc.connect(shimmerGain);
      shimmerGain.connect(out);
      shimmerOsc.start(now + 0.025);
      shimmerOsc.stop(now + 0.28);
    }
  }

  /** Crisp glassy crack clink when hitting a multi-HP Crystal-Core bubble */
  public playGlassClink(damageRatio = 0.5): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('glassClink')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const base = 1080 + Math.min(1, Math.max(0, damageRatio)) * 420;

    [1, 1.52].forEach((mult, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(base * mult, now);
      osc.frequency.exponentialRampToValueAtTime(base * mult * 1.12, now + 0.055);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.085 : 0.045, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.11);
    });
  }

  /** Delicate soft glass tap when a bubble glances off the side of a ceiling spike */
  public playPinDeflect(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('pinDeflect')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const freq = 920 + Math.random() * 180;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Low rubbery bounce when a tap hits a closed shell */
  public playShellBlock(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('shellBlock')) return;
    const now = ctx.currentTime;
    this.playSineGlide(ctx, now, 300, 190, 0.07, 0.12);
  }

  /** Quick rising chirp as a shell opens and its bubble can be popped */
  public playShellOpen(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('shellOpen')) return;
    const now = ctx.currentTime;
    this.playSineGlide(ctx, now, 784, 1046, 0.035, 0.1);
    this.playSineGlide(ctx, now + 0.06, 1175, 1568, 0.035, 0.16);
  }

  private playSineGlide(
    ctx: AudioContext,
    start: number,
    fromHz: number,
    toHz: number,
    volume: number,
    seconds: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fromHz, start);
    osc.frequency.exponentialRampToValueAtTime(toHz, start + seconds * 0.8);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(start);
    osc.stop(start + seconds + 0.01);
  }

  /** Sparkling crystalline jackpot chord when shattering a multi-HP Crystal-Core bubble */
  public playCrystalShatter(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('crystalShatter')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const chord = [783.99, 1046.5, 1318.51, 1567.98];
    chord.forEach((freq, idx) => {
      const start = now + idx * 0.022;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /** Shimmering glass ascending cue announcing a Sovereign Boss orb */
  public playBossArrival(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('bossArrival')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [587.33, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  }

  /** Celebratory Frutiger Aero arpeggiated jackpot chord on shattering a Sovereign Boss orb */
  public playBossShatter(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('bossShatter')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.038;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.068, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.46);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.49);
    });
  }

  public playModeEffect(mode: 'rapid' | 'splash' | 'chain'): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay(mode)) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    if (mode === 'rapid') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const pitch = 740 + Math.random() * 140;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * 1.42, now + 0.042);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.06);
      return;
    }

    if (mode === 'splash') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(175, now + 0.18);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.21);
      return;
    }

    const pitch = 1040 + Math.random() * 240;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.28, now + 0.075);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.048, now + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playUpgradePurchase(): void {
    const ctx = this.getOrCreateContext(true);
    if (!ctx) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.042;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.07, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playTierComplete(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('tierComplete')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.052;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.06, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.42);
    });
  }

  /** Bright rising run that opens Bubble Fever */
  public playFeverStart(): void {
    const ctx = this.getOrCreateContext(false);
    if (!ctx || !this.canPlay('feverStart')) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const length = idx === notes.length - 1 ? 0.9 : 0.34;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.06, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + length + 0.02);
    });
  }

  public playUiClick(): void {
    const ctx = this.getOrCreateContext(true);
    if (!ctx) return;

    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}
