import { clampScalar } from '../player/types.ts';

export type SfxId =
  | 'bolt_fire'
  | 'bolt_impact'
  | 'boost_surge'
  | 'jump_launch'
  | 'ui_chime'
  | 'structure_collapse'
  | 'shard_shatter'
  | 'form_morph';

export interface PlaySfxOptions {
  /** Gain multiplier [0..1.5] (default 0.72). */
  volume?: number;
  /** Optional explicit playbackRate override; defaults to subtle ±5% variation. */
  playbackRate?: number;
}

export interface VehicleHumState {
  speed: number;
  maxSpeed: number;
  boosting: boolean;
  grounded: boolean;
  active: boolean;
}

export interface AudioEngineOptions {
  /** Base URL path where verified MP3 audio assets are served (default '/audio'). */
  basePath?: string;
  /** Target streaming volume for ambient_grid.mp3 (default 0.3). */
  ambientVolume?: number;
  /** Target master gain (default 0.85). */
  masterVolume?: number;
}

const SFX_FILES: Record<SfxId, string> = {
  bolt_fire: 'bolt_fire.mp3',
  bolt_impact: 'bolt_impact.mp3',
  boost_surge: 'boost_surge.mp3',
  jump_launch: 'jump_launch.mp3',
  ui_chime: 'ui_chime.mp3',
  structure_collapse: 'structure_collapse.mp3',
  shard_shatter: 'shard_shatter.mp3',
  form_morph: 'form_morph.mp3',
};

const AMBIENT_FILE = 'ambient_grid.mp3';

/**
 * Web Audio + streaming media manager for Glow:
 * - Preloads & decodes verified OpenRouter SFX MP3s into AudioBuffers with ±5% pitch variation.
 * - Streams Lyria ambient soundtrack via HTMLAudioElement with smooth gesture fade-in.
 * - Synthesizes a speed/boost/airtime-reactive dual-oscillator Vector Cycle engine hum.
 * - Gracefully degrades to a zero-throw no-op in headless or restricted environments.
 */
export class AudioEngine {
  private readonly basePath: string;
  private readonly targetAmbientVolume: number;
  private readonly targetMasterVolume: number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humOscA: OscillatorNode | null = null;
  private humOscB: OscillatorNode | null = null;

  private readonly sfxBuffers = new Map<SfxId, AudioBuffer>();
  private readonly rawSfxBytes = new Map<SfxId, ArrayBuffer>();
  private preloadStarted = false;
  private decodeStarted = false;

  private ambientEl: HTMLAudioElement | null = null;
  private ambientFade = 0;
  private ambientPlaying = false;
  private unlocked = false;
  private _muted = false;
  private _musicEnabled = true;
  private _engineHumEnabled = true;
  private masterVolumeLevel = 0.85;
  private pitchCounter = 0;

  constructor(options: AudioEngineOptions = {}) {
    this.basePath = (options.basePath ?? './audio').replace(/\/+$/, '');
    this.targetAmbientVolume = clampScalar(options.ambientVolume ?? 0.3, 0, 1);
    this.targetMasterVolume = clampScalar(options.masterVolume ?? 0.85, 0, 1);
    this.masterVolumeLevel = this.targetMasterVolume;
  }

  get isMuted(): boolean {
    return this._muted;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /**
   * Begins fetching SFX MP3 bytes in the background (safe before user gesture).
   * Decoding completes once AudioContext is available in `unlock()`.
   */
  preload(): void {
    if (this.preloadStarted) return;
    if (typeof fetch !== 'function' || typeof window === 'undefined') return;
    this.preloadStarted = true;

    const entries = Object.entries(SFX_FILES) as Array<[SfxId, string]>;
    for (const [id, file] of entries) {
      void this.fetchSfxAsset(id, `${this.basePath}/${file}`);
    }
  }

  private async fetchSfxAsset(id: SfxId, url: string): Promise<void> {
    try {
      const response = await fetch(url);
      if (!response.ok) return;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 64) return;
      this.rawSfxBytes.set(id, bytes);
      if (this.ctx) {
        await this.decodeSfxBuffer(id, bytes);
      }
    } catch {
      // Safe silent fallback when audio assets are unreachable or blocked.
    }
  }

  private async decodeSfxBuffer(id: SfxId, bytes: ArrayBuffer): Promise<void> {
    if (!this.ctx || this.sfxBuffers.has(id)) return;
    try {
      // Slice copy because decodeAudioData detaches the passed ArrayBuffer in browsers.
      const copy = bytes.slice(0);
      const decoded = await this.ctx.decodeAudioData(copy);
      this.sfxBuffers.set(id, decoded);
    } catch {
      // Ignore decode failure gracefully.
    }
  }

  /**
   * Unlocks Web Audio & starts ambient grid music streaming + procedural cycle hum.
   * Safe to call repeatedly on any user pointer or keyboard gesture.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    this.preload();

    const AudioCtxCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (AudioCtxCtor && !this.ctx) {
      try {
        this.ctx = new AudioCtxCtor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this._muted ? 0 : this.targetMasterVolume;
        this.masterGain.connect(this.ctx.destination);
        this.initVehicleHumNodes();
      } catch {
        this.ctx = null;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.ctx && !this.decodeStarted) {
      this.decodeStarted = true;
      for (const [id, bytes] of this.rawSfxBytes.entries()) {
        void this.decodeSfxBuffer(id, bytes);
      }
    }

    this.startAmbientStream();
    this.unlocked = true;
  }

  private initVehicleHumNodes(): void {
    if (!this.ctx || !this.masterGain) return;
    try {
      this.humFilter = this.ctx.createBiquadFilter();
      this.humFilter.type = 'lowpass';
      this.humFilter.frequency.value = 180;
      this.humFilter.Q.value = 4.2;

      this.humGain = this.ctx.createGain();
      this.humGain.gain.value = 0.0;

      this.humOscA = this.ctx.createOscillator();
      this.humOscA.type = 'sawtooth';
      this.humOscA.frequency.value = 54;

      this.humOscB = this.ctx.createOscillator();
      this.humOscB.type = 'triangle';
      this.humOscB.frequency.value = 108;
      this.humOscB.detune.value = 7;

      this.humOscA.connect(this.humFilter);
      this.humOscB.connect(this.humFilter);
      this.humFilter.connect(this.humGain);
      this.humGain.connect(this.masterGain);

      this.humOscA.start();
      this.humOscB.start();
    } catch {
      this.humGain = null;
      this.humFilter = null;
      this.humOscA = null;
      this.humOscB = null;
    }
  }

  private startAmbientStream(): void {
    if (typeof Audio === 'undefined') return;
    if (!this.ambientEl) {
      try {
        const el = new Audio(`${this.basePath}/${AMBIENT_FILE}`);
        el.loop = true;
        el.preload = 'auto';
        el.volume = 0;
        el.muted = this._muted;
        this.ambientEl = el;
      } catch {
        this.ambientEl = null;
        return;
      }
    }

    if (this.ambientEl && !this.ambientPlaying) {
      const playPromise = this.ambientEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            this.ambientPlaying = true;
          })
          .catch(() => {
            this.ambientPlaying = false;
          });
      } else {
        this.ambientPlaying = true;
      }
    }
  }

  /** Plays a preloaded SFX buffer with subtle ±5% pitch variation. */
  playSfx(id: SfxId, options: PlaySfxOptions = {}): void {
    if (this._muted || !this.ctx || !this.masterGain) return;
    const buffer = this.sfxBuffers.get(id);
    if (!buffer) return;

    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      // Subtle ±5% cyclic pitch variation so rapid bolts/impacts feel crisp and alive
      this.pitchCounter = (this.pitchCounter + 1) % 7;
      const autoJitter = 0.95 + (this.pitchCounter / 6) * 0.1;
      src.playbackRate.value = options.playbackRate ?? autoJitter;

      const gainNode = this.ctx.createGain();
      gainNode.gain.value = clampScalar(options.volume ?? 0.72, 0, 1.5);

      src.connect(gainNode);
      gainNode.connect(this.masterGain);
      src.start();
    } catch {
      // Never throw on audio playback failures.
    }
  }

  /**
   * Updates the synthesized Vector Cycle turbine hum & smooth ambient fade-in
   * from live vehicle speed, boost intensity, and airtime state.
   */
  updateVehicleHum(state: VehicleHumState, dt = 1 / 60): void {
    const safeDt = clampScalar(dt, 0, 0.1);

    // Smooth ambient grid soundtrack fade-in over ~2.2 seconds
    if (this.ambientEl && this.ambientPlaying) {
      this.ambientFade = Math.min(1, this.ambientFade + safeDt * 0.45);
      const musicSilent = this._muted || !this._musicEnabled;
      this.ambientEl.muted = musicSilent;
      this.ambientEl.volume = musicSilent
        ? 0
        : this.targetAmbientVolume * this.masterVolumeLevel * this.ambientFade;
    }

    if (!this.ctx || !this.humOscA || !this.humOscB || !this.humFilter || !this.humGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!state.active || this._muted || !this._engineHumEnabled) {
      this.humGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const speedRatio = clampScalar(state.speed / Math.max(1, state.maxSpeed), 0, 1.4);
    const boostLift = state.boosting ? 1 : 0;
    const airShift = state.grounded ? 0 : 18;

    const baseFreq = 52 + speedRatio * 105 + boostLift * 54 + airShift;
    const harmonicFreq = baseFreq * (state.boosting ? 2.02 : 1.99);
    const cutoff = 185 + speedRatio * 640 + boostLift * 560 + (state.grounded ? 0 : 180);
    const targetGain = 0.045 + clampScalar(speedRatio, 0, 1) * 0.085 + boostLift * 0.045;

    this.humOscA.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.humOscB.frequency.setTargetAtTime(harmonicFreq, now, 0.06);
    this.humFilter.frequency.setTargetAtTime(cutoff, now, 0.07);
    this.humGain.gain.setTargetAtTime(targetGain, now, 0.07);
  }

  setMasterVolume(volume: number): void {
    this.masterVolumeLevel = clampScalar(volume, 0, 1);
    this.applyVolumeState();
  }

  setMusicEnabled(enabled: boolean): void {
    this._musicEnabled = enabled;
    this.applyVolumeState();
  }

  setEngineHumEnabled(enabled: boolean): void {
    this._engineHumEnabled = enabled;
    if (!enabled && this.ctx && this.humGain) {
      this.humGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.05);
    }
  }

  private applyVolumeState(): void {
    if (this.ctx && this.masterGain) {
      const target = this._muted ? 0 : this.masterVolumeLevel;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
    if (this.ambientEl) {
      const musicSilent = this._muted || !this._musicEnabled;
      this.ambientEl.muted = musicSilent;
      this.ambientEl.volume = musicSilent
        ? 0
        : this.targetAmbientVolume * this.masterVolumeLevel * this.ambientFade;
    }
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    this.applyVolumeState();
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  dispose(): void {
    if (this.ambientEl) {
      try {
        this.ambientEl.pause();
        this.ambientEl.src = '';
      } catch {
        // Ignore cleanup errors
      }
      this.ambientEl = null;
    }
    if (this.humOscA) {
      try {
        this.humOscA.stop();
      } catch {
        // Ignore
      }
      this.humOscA = null;
    }
    if (this.humOscB) {
      try {
        this.humOscB.stop();
      } catch {
        // Ignore
      }
      this.humOscB = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.sfxBuffers.clear();
    this.rawSfxBytes.clear();
  }
}
