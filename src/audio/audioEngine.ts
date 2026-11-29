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

const MAX_CEILING_FREQ_HZ = 3400;

/** Clamps a scalar to [min, max], returning fallback when value is non-finite. */
function clampFinite(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) return fallback;
  return clampScalar(value, min, max);
}

/** Smoothly ramps an AudioParam with finite guards so transitions remain click-free. */
function setParamSmooth(
  param: AudioParam,
  value: number,
  now: number,
  timeConstant: number,
): void {
  if (!Number.isFinite(value) || !Number.isFinite(now) || !Number.isFinite(timeConstant)) {
    return;
  }
  if (timeConstant <= 0) return;
  param.setTargetAtTime(value, now, timeConstant);
}

/** Resolved DSP targets for the procedural Tron Light Cycle electromagnetic turbine synth. */
export interface LightCycleSynthParams {
  /** Pure sine magnetic sub-hum fundamental frequency in Hz (~58 idle -> ~150 cruise -> ~205 boost). */
  subFreq: number;
  subGain: number;
  /** Harmonic turbine choir voices (octave 2.0x triangle, fifth 1.498x sine, upper 3.0x sine). */
  choirOctaveFreq: number;
  choirOctaveDetune: number;
  choirOctaveGain: number;
  choirFifthFreq: number;
  choirFifthDetune: number;
  choirFifthGain: number;
  choirUpperFreq: number;
  choirUpperDetune: number;
  choirUpperGain: number;
  /** Resonant lowpass filter shaping the harmonic turbine choir (Q ~ 3.5-5.4). */
  choirFilterFreq: number;
  choirFilterQ: number;
  /** Sine-to-sine FM crystalline shimmer voice (modulator at 1.5x carrier = 3.0x fundamental). */
  fmCarrierFreq: number;
  fmModFreq: number;
  fmModDepth: number;
  shimmerGain: number;
  /** Resonant bandpass formant filter sweeping across the FM shimmer sidebands (Q ~ 3.8-5.5). */
  formantFreq: number;
  formantQ: number;
  /** Soft lowpass ceiling (strictly <= 3400 Hz) preventing harshness or ear fatigue. */
  ceilingFreq: number;
  /** Overall vehicle hum bus gain prior to master volume. */
  masterHumGain: number;
}

/**
 * Pure mapping from live Vector Cycle motion state to smooth electromagnetic turbine
 * synth parameters. Always returns finite values within safe acoustic bounds.
 */
export function computeLightCycleSynthParams(state: VehicleHumState): LightCycleSynthParams {
  const safeSpeed = Number.isFinite(state.speed) ? Math.max(0, state.speed) : 0;
  const safeMaxSpeed = Number.isFinite(state.maxSpeed) && state.maxSpeed > 1 ? state.maxSpeed : 1;
  const speedRatio = clampFinite(safeSpeed / safeMaxSpeed, 0, 1.25);
  const speedNorm = clampFinite(speedRatio, 0, 1);
  const overSpeed = Math.max(0, speedRatio - 1);
  const boost = state.boosting ? 1 : 0;
  const air = state.grounded ? 0 : 1;

  // 1. Clean Magnetic Sub-Hum: ~58 Hz idle -> ~150 Hz top cruise -> ~205 Hz boost (+14 Hz airborne glide)
  const subFreq = clampFinite(
    58 + speedNorm * 92 + overSpeed * 32 + boost * 55 + air * 14,
    40,
    320,
    58,
  );
  const subGain = clampFinite(
    (0.5 + speedNorm * 0.08 + boost * 0.06) * (1 - air * 0.16),
    0,
    0.8,
    0.5,
  );

  // 2. Harmonic Turbine Choir: clean octave (2.0x), fifth (1.498x), and twelfth (3.0x) intervals
  const detuneSpread = 4 + speedNorm * 2.5 + boost * 4.5 + air * 2;
  const choirOctaveFreq = subFreq * 2.0;
  const choirOctaveDetune = -detuneSpread;
  const choirOctaveGain = clampFinite(0.2 + speedNorm * 0.2 + boost * 0.12 + air * 0.04, 0, 0.7);

  const choirFifthFreq = subFreq * 1.498;
  const choirFifthDetune = detuneSpread;
  const choirFifthGain = clampFinite(0.14 + speedNorm * 0.18 + boost * 0.1 + air * 0.04, 0, 0.6);

  const choirUpperFreq = subFreq * 3.0;
  const choirUpperDetune = 2 + speedNorm * 2 + boost * 4 + air * 2;
  const choirUpperGain = clampFinite(0.04 + speedNorm * 0.14 + boost * 0.12 + air * 0.05, 0, 0.5);

  const choirFilterFreq = clampFinite(
    240 + speedNorm * 740 + overSpeed * 220 + boost * 670 + air * 180,
    120,
    2600,
    240,
  );
  const choirFilterQ = clampFinite(3.5 + speedNorm * 0.7 + boost * 0.8 + air * 0.25, 3.5, 5.4, 3.5);

  // 3. Glassy Sine-to-Sine FM Shimmer Voice (modulator at 1.5x carrier -> musical sidebands)
  const fmCarrierFreq = subFreq * 2.0;
  const fmModFreq = fmCarrierFreq * 1.5;
  const fmModIndex = 0.22 + speedNorm * 1.03 + overSpeed * 0.25 + boost * 0.9 + air * 0.28;
  const fmModDepth = clampFinite(fmModIndex * fmModFreq, 0, 2200, 0);
  const shimmerGain = clampFinite(0.05 + speedNorm * 0.29 + boost * 0.2 + air * 0.08, 0, 0.75);

  // 4. Resonant Bandpass Formant Sweep tracking the FM shimmer sidebands
  const formantFreq = clampFinite(
    320 + speedNorm * 860 + overSpeed * 260 + boost * 740 + air * 240,
    180,
    2900,
    320,
  );
  const formantQ = clampFinite(3.8 + speedNorm * 0.7 + boost * 0.75 + air * 0.2, 3.5, 5.5, 3.8);

  // 5. Soft Lowpass Ceiling (strictly <= 3400 Hz)
  const ceilingFreq = clampFinite(
    2200 + speedNorm * 750 + boost * 400 + air * 50,
    1200,
    MAX_CEILING_FREQ_HZ,
    2200,
  );

  // 6. Overall hum bus gain: calm digital idle -> lively cruise -> exhilarating boost
  const masterHumGain = clampFinite(
    0.052 + speedNorm * 0.082 + boost * 0.048 + air * 0.006,
    0,
    0.22,
    0.052,
  );

  return {
    subFreq,
    subGain,
    choirOctaveFreq,
    choirOctaveDetune,
    choirOctaveGain,
    choirFifthFreq,
    choirFifthDetune,
    choirFifthGain,
    choirUpperFreq,
    choirUpperDetune,
    choirUpperGain,
    choirFilterFreq,
    choirFilterQ,
    fmCarrierFreq,
    fmModFreq,
    fmModDepth,
    shimmerGain,
    formantFreq,
    formantQ,
    ceilingFreq,
    masterHumGain,
  };
}

interface VehicleHumVoice {
  subOsc: OscillatorNode;
  subGain: GainNode;
  choirOctaveOsc: OscillatorNode;
  choirOctaveGain: GainNode;
  choirFifthOsc: OscillatorNode;
  choirFifthGain: GainNode;
  choirUpperOsc: OscillatorNode;
  choirUpperGain: GainNode;
  choirFilter: BiquadFilterNode;
  fmCarrierOsc: OscillatorNode;
  fmModOsc: OscillatorNode;
  fmModGain: GainNode;
  shimmerFormantFilter: BiquadFilterNode;
  shimmerGain: GainNode;
  ceilingFilter: BiquadFilterNode;
  busGain: GainNode;
}

/**
 * Web Audio + streaming media manager for Glow:
 * - Preloads & decodes verified OpenRouter SFX MP3s into AudioBuffers with ±5% pitch variation.
 * - Streams Lyria ambient soundtrack via HTMLAudioElement with smooth gesture fade-in.
 * - Synthesizes a layered Tron Light Cycle electromagnetic turbine (sine sub-hum, harmonic
 *   octave/fifth choir, sine-to-sine FM crystalline shimmer, resonant formant sweep, and <=3.4 kHz ceiling).
 * - Gracefully degrades to a zero-throw no-op in headless or restricted environments.
 */
export class AudioEngine {
  private readonly basePath: string;
  private readonly targetAmbientVolume: number;
  private readonly targetMasterVolume: number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humVoice: VehicleHumVoice | null = null;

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
  private lastDataChatterAt = -10;

  constructor(options: AudioEngineOptions = {}) {
    this.basePath = (options.basePath ?? './audio').replace(/\/+$/, '');
    this.targetAmbientVolume = clampFinite(options.ambientVolume ?? 0.3, 0, 1, 0.3);
    this.targetMasterVolume = clampFinite(options.masterVolume ?? 0.85, 0, 1, 0.85);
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
   * Unlocks Web Audio & starts ambient grid music streaming + procedural Light Cycle turbine.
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
        this.masterGain.gain.value = this._muted ? 0 : this.masterVolumeLevel;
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
    const oscsToCleanup: OscillatorNode[] = [];
    try {
      const idle = computeLightCycleSynthParams({
        speed: 0,
        maxSpeed: 1,
        boosting: false,
        grounded: true,
        active: false,
      });

      // Output stage: soft lowpass ceiling (<= 3400 Hz) -> hum bus gain -> masterGain
      const ceilingFilter = this.ctx.createBiquadFilter();
      ceilingFilter.type = 'lowpass';
      ceilingFilter.frequency.value = idle.ceilingFreq;
      ceilingFilter.Q.value = 0.707;

      const busGain = this.ctx.createGain();
      busGain.gain.value = 0.0;

      ceilingFilter.connect(busGain);
      busGain.connect(this.masterGain);

      // 1. Clean Magnetic Sub-Hum (pure sine fundamental -> ceiling)
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = idle.subFreq;
      oscsToCleanup.push(subOsc);

      const subGain = this.ctx.createGain();
      subGain.gain.value = idle.subGain;
      subOsc.connect(subGain);
      subGain.connect(ceilingFilter);

      // 2. Harmonic Turbine Choir (octave triangle + fifth sine + upper sine -> resonant lowpass)
      const choirFilter = this.ctx.createBiquadFilter();
      choirFilter.type = 'lowpass';
      choirFilter.frequency.value = idle.choirFilterFreq;
      choirFilter.Q.value = idle.choirFilterQ;
      choirFilter.connect(ceilingFilter);

      const choirOctaveOsc = this.ctx.createOscillator();
      choirOctaveOsc.type = 'triangle';
      choirOctaveOsc.frequency.value = idle.choirOctaveFreq;
      choirOctaveOsc.detune.value = idle.choirOctaveDetune;
      oscsToCleanup.push(choirOctaveOsc);

      const choirOctaveGain = this.ctx.createGain();
      choirOctaveGain.gain.value = idle.choirOctaveGain;
      choirOctaveOsc.connect(choirOctaveGain);
      choirOctaveGain.connect(choirFilter);

      const choirFifthOsc = this.ctx.createOscillator();
      choirFifthOsc.type = 'sine';
      choirFifthOsc.frequency.value = idle.choirFifthFreq;
      choirFifthOsc.detune.value = idle.choirFifthDetune;
      oscsToCleanup.push(choirFifthOsc);

      const choirFifthGain = this.ctx.createGain();
      choirFifthGain.gain.value = idle.choirFifthGain;
      choirFifthOsc.connect(choirFifthGain);
      choirFifthGain.connect(choirFilter);

      const choirUpperOsc = this.ctx.createOscillator();
      choirUpperOsc.type = 'sine';
      choirUpperOsc.frequency.value = idle.choirUpperFreq;
      choirUpperOsc.detune.value = idle.choirUpperDetune;
      oscsToCleanup.push(choirUpperOsc);

      const choirUpperGain = this.ctx.createGain();
      choirUpperGain.gain.value = idle.choirUpperGain;
      choirUpperOsc.connect(choirUpperGain);
      choirUpperGain.connect(choirFilter);

      // 3. Glassy Sine-to-Sine FM Shimmer -> resonant bandpass formant -> ceiling
      const fmModOsc = this.ctx.createOscillator();
      fmModOsc.type = 'sine';
      fmModOsc.frequency.value = idle.fmModFreq;
      oscsToCleanup.push(fmModOsc);

      const fmModGain = this.ctx.createGain();
      fmModGain.gain.value = idle.fmModDepth;

      const fmCarrierOsc = this.ctx.createOscillator();
      fmCarrierOsc.type = 'sine';
      fmCarrierOsc.frequency.value = idle.fmCarrierFreq;
      oscsToCleanup.push(fmCarrierOsc);

      const shimmerFormantFilter = this.ctx.createBiquadFilter();
      shimmerFormantFilter.type = 'bandpass';
      shimmerFormantFilter.frequency.value = idle.formantFreq;
      shimmerFormantFilter.Q.value = idle.formantQ;

      const shimmerGain = this.ctx.createGain();
      shimmerGain.gain.value = idle.shimmerGain;

      fmModOsc.connect(fmModGain);
      fmModGain.connect(fmCarrierOsc.frequency);
      fmCarrierOsc.connect(shimmerFormantFilter);
      shimmerFormantFilter.connect(shimmerGain);
      shimmerGain.connect(ceilingFilter);

      for (const osc of oscsToCleanup) {
        osc.start();
      }

      this.humVoice = {
        subOsc,
        subGain,
        choirOctaveOsc,
        choirOctaveGain,
        choirFifthOsc,
        choirFifthGain,
        choirUpperOsc,
        choirUpperGain,
        choirFilter,
        fmCarrierOsc,
        fmModOsc,
        fmModGain,
        shimmerFormantFilter,
        shimmerGain,
        ceilingFilter,
        busGain,
      };
    } catch {
      for (const osc of oscsToCleanup) {
        try {
          osc.stop();
        } catch {
          // Ignore partial-init stop errors.
        }
        try {
          osc.disconnect();
        } catch {
          // Ignore partial-init disconnect errors.
        }
      }
      this.humVoice = null;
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
      src.playbackRate.value = clampFinite(options.playbackRate ?? autoJitter, 0.25, 4, autoJitter);

      const gainNode = this.ctx.createGain();
      gainNode.gain.value = clampFinite(options.volume ?? 0.72, 0, 1.5, 0.72);

      src.connect(gainNode);
      gainNode.connect(this.masterGain);
      src.start();
    } catch {
      // Never throw on audio playback failures.
    }
  }

  /**
   * Pure Web Audio rising-pitch crystalline mirror ricochet chime:
   * bounce 1 -> A5 (880 Hz), bounce 2 -> D6 (1174.66 Hz), bounce 3+ -> G6 (1567.98 Hz),
   * layered with glass bell overtone harmonics for unmistakable bank-shot audio feedback.
   */
  playRicochetChime(bounceIndex: number, proximity = 1.0): void {
    if (this._muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const prox = clampFinite(proximity, 0.15, 1.0, 0.8);
    const baseFreq = bounceIndex <= 1 ? 880 : bounceIndex === 2 ? 1174.66 : 1567.98;
    const partials: ReadonlyArray<readonly [number, number, number]> = [
      [1.0, 0.24, 0.3],
      [2.0, 0.12, 0.22],
      [2.997, 0.06, 0.16],
    ];

    try {
      for (const [ratio, amp, decay] of partials) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq * ratio, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * ratio * 1.025, now + decay);

        const gain = this.ctx.createGain();
        const peak = Math.max(0.001, amp * prox);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + decay + 0.02);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio dual rising resonant relay alert sweep announcing an active
   * Faction Relay Gate dispatch telegraph before an Enforcer emerges.
   */
  playRelayWarning(proximity = 1.0): void {
    if (this._muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const prox = clampFinite(proximity, 0.2, 1.0, 0.85);
    const pulses: ReadonlyArray<readonly [number, number, number]> = [
      [0.0, 260, 540],
      [0.18, 360, 760],
    ];

    try {
      for (const [offset, startHz, endHz] of pulses) {
        const t0 = now + offset;
        const dur = 0.26;

        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(startHz, t0);
        osc.frequency.exponentialRampToValueAtTime(endHz, t0 + dur);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(startHz * 1.6, t0);
        filter.frequency.exponentialRampToValueAtTime(endHz * 1.6, t0 + dur);
        filter.Q.value = 3.8;

        const gain = this.ctx.createGain();
        const peak = Math.max(0.001, 0.22 * prox);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(peak, t0 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio ultra-delicate telemetry micro-chirp (2–3 crystalline 35ms pips
   * between 1480–2640 Hz, peak <= 0.028 * proximity, throttled >= 1.8s cooldown)
   * when a nearby actor data stream zips past or a Grand Plan stage materializes.
   */
  playDataChatter(proximity = 0.6, pitchTier = 0): void {
    if (this._muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now) || now - this.lastDataChatterAt < 1.8) return;
    this.lastDataChatterAt = now;

    const prox = clampFinite(proximity, 0.1, 1.0, 0.6);
    const tier = Math.max(0, Math.min(3, Math.floor(pitchTier)));
    const baseHz = 1480 + tier * 240;
    const pipCount = tier >= 2 ? 3 : 2;
    const peakGain = Math.max(0.0005, 0.028 * prox);

    try {
      const pipFreqs = [baseHz, baseHz * 1.22, Math.min(2640, baseHz * 1.44)];
      for (let i = 0; i < pipCount; i++) {
        const startAt = now + i * 0.045;
        const pipOsc = this.ctx.createOscillator();
        const pipGain = this.ctx.createGain();
        pipOsc.type = 'sine';
        pipOsc.frequency.setValueAtTime(pipFreqs[i]!, startAt);
        pipGain.gain.setValueAtTime(0.0001, startAt);
        pipGain.gain.linearRampToValueAtTime(peakGain, startAt + 0.006);
        pipGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.035);
        pipOsc.connect(pipGain);
        pipGain.connect(this.masterGain);
        pipOsc.start(startAt);
        pipOsc.stop(startAt + 0.042);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Updates the synthesized Tron Light Cycle electromagnetic turbine & smooth ambient fade-in
   * from live vehicle speed, boost intensity, and airtime state.
   */
  updateVehicleHum(state: VehicleHumState, dt = 1 / 60): void {
    const safeDt = clampFinite(dt, 0, 0.1, 1 / 60);

    // Smooth ambient grid soundtrack fade-in over ~2.2 seconds
    if (this.ambientEl && this.ambientPlaying) {
      this.ambientFade = Math.min(1, this.ambientFade + safeDt * 0.45);
      const musicSilent = this._muted || !this._musicEnabled;
      this.ambientEl.muted = musicSilent;
      this.ambientEl.volume = musicSilent
        ? 0
        : this.targetAmbientVolume * this.masterVolumeLevel * this.ambientFade;
    }

    if (!this.ctx || !this.humVoice) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const voice = this.humVoice;
    if (!state.active || this._muted || !this._engineHumEnabled) {
      setParamSmooth(voice.busGain.gain, 0.0, now, 0.08);
      return;
    }

    const p = computeLightCycleSynthParams(state);

    // Smooth exponential ramping across all oscillators, detunes, FM depth, filters, and gains
    setParamSmooth(voice.subOsc.frequency, p.subFreq, now, 0.055);
    setParamSmooth(voice.subGain.gain, p.subGain, now, 0.07);

    setParamSmooth(voice.choirOctaveOsc.frequency, p.choirOctaveFreq, now, 0.055);
    setParamSmooth(voice.choirOctaveOsc.detune, p.choirOctaveDetune, now, 0.07);
    setParamSmooth(voice.choirOctaveGain.gain, p.choirOctaveGain, now, 0.07);

    setParamSmooth(voice.choirFifthOsc.frequency, p.choirFifthFreq, now, 0.055);
    setParamSmooth(voice.choirFifthOsc.detune, p.choirFifthDetune, now, 0.07);
    setParamSmooth(voice.choirFifthGain.gain, p.choirFifthGain, now, 0.07);

    setParamSmooth(voice.choirUpperOsc.frequency, p.choirUpperFreq, now, 0.055);
    setParamSmooth(voice.choirUpperOsc.detune, p.choirUpperDetune, now, 0.07);
    setParamSmooth(voice.choirUpperGain.gain, p.choirUpperGain, now, 0.07);

    setParamSmooth(voice.choirFilter.frequency, p.choirFilterFreq, now, 0.065);
    setParamSmooth(voice.choirFilter.Q, p.choirFilterQ, now, 0.07);

    setParamSmooth(voice.fmCarrierOsc.frequency, p.fmCarrierFreq, now, 0.055);
    setParamSmooth(voice.fmModOsc.frequency, p.fmModFreq, now, 0.055);
    setParamSmooth(voice.fmModGain.gain, p.fmModDepth, now, 0.07);

    setParamSmooth(voice.shimmerFormantFilter.frequency, p.formantFreq, now, 0.065);
    setParamSmooth(voice.shimmerFormantFilter.Q, p.formantQ, now, 0.07);
    setParamSmooth(voice.shimmerGain.gain, p.shimmerGain, now, 0.07);

    setParamSmooth(voice.ceilingFilter.frequency, p.ceilingFreq, now, 0.07);
    setParamSmooth(voice.busGain.gain, p.masterHumGain, now, 0.07);
  }

  setMasterVolume(volume: number): void {
    this.masterVolumeLevel = clampFinite(volume, 0, 1, this.masterVolumeLevel);
    this.applyVolumeState();
  }

  setMusicEnabled(enabled: boolean): void {
    this._musicEnabled = enabled;
    this.applyVolumeState();
  }

  setEngineHumEnabled(enabled: boolean): void {
    this._engineHumEnabled = enabled;
    if (!enabled && this.ctx && this.humVoice) {
      setParamSmooth(this.humVoice.busGain.gain, 0.0, this.ctx.currentTime, 0.05);
    }
  }

  private applyVolumeState(): void {
    if (this.ctx && this.masterGain) {
      const target = this._muted ? 0 : this.masterVolumeLevel;
      setParamSmooth(this.masterGain.gain, target, this.ctx.currentTime, 0.03);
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
    if (this.humVoice) {
      const voice = this.humVoice;
      const oscillators: OscillatorNode[] = [
        voice.subOsc,
        voice.choirOctaveOsc,
        voice.choirFifthOsc,
        voice.choirUpperOsc,
        voice.fmCarrierOsc,
        voice.fmModOsc,
      ];
      for (const osc of oscillators) {
        try {
          osc.stop();
        } catch {
          // Ignore
        }
        try {
          osc.disconnect();
        } catch {
          // Ignore
        }
      }
      this.humVoice = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxBuffers.clear();
    this.rawSfxBytes.clear();
  }
}
