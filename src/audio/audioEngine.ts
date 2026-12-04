import { clampScalar, type PlayerFormId } from '../player/types.ts';
import type { FactionId } from '../factions/factionSystem.ts';
import type { VehicleAbilityKind } from '../factions/factionVehicles.ts';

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

export type HitConfirmKind = 'normal' | 'crit' | 'kill' | 'armor';

export interface VehicleHumState {
  speed: number;
  maxSpeed: number;
  boosting: boolean;
  grounded: boolean;
  active: boolean;
  formId?: PlayerFormId;
  altitude?: number;
}

export type MusicTrackId =
  | 'ares_pulse'
  | 'origami_horizon'
  | 'alabaster_sanctuary'
  | 'forge_overdrive'
  | 'ambient_grid';

export type MusicThemeMode = 'auto' | MusicTrackId;

export interface MusicTrackMeta {
  readonly id: MusicTrackId;
  readonly label: string;
  readonly shortLabel: string;
  readonly subtitle: string;
  readonly file: string;
}

export interface MusicContext {
  onTitleScreen: boolean;
  biomeId: string;
  zoneKind?: string;
  matchMode: string;
  inCombat: boolean;
}

export const MUSIC_TRACKS: readonly MusicTrackMeta[] = [
  {
    id: 'ares_pulse',
    label: 'Ares Pulse',
    shortLabel: 'ARES',
    subtitle: 'Dark pounding title anthem & high-intensity combat (124 BPM)',
    file: './audio/theme_ares_pulse.mp3',
  },
  {
    id: 'origami_horizon',
    label: 'Origami Horizon',
    shortLabel: 'ORIGAMI',
    subtitle: 'Monumental cinematic alpine exploration theme (108 BPM)',
    file: './audio/theme_origami_horizon.mp3',
  },
  {
    id: 'alabaster_sanctuary',
    label: 'Alabaster Sanctuary',
    shortLabel: 'ALABASTER',
    subtitle: 'Luminous minimalist crystal sanctuary theme (88 BPM)',
    file: './audio/theme_alabaster_sanctuary.mp3',
  },
  {
    id: 'forge_overdrive',
    label: 'Forge Overdrive',
    shortLabel: 'FORGE',
    subtitle: 'High-octane Light-Run & Overclock Forge overdrive (132 BPM)',
    file: './audio/theme_forge_overdrive.mp3',
  },
  {
    id: 'ambient_grid',
    label: 'Grid Drift',
    shortLabel: 'DRIFT',
    subtitle: 'Minimalist deep-grid expanse soundscape',
    file: './audio/ambient_grid.mp3',
  },
] as const;

export const MUSIC_THEME_CYCLE_ORDER: readonly MusicThemeMode[] = [
  'auto',
  'ares_pulse',
  'origami_horizon',
  'alabaster_sanctuary',
  'forge_overdrive',
  'ambient_grid',
] as const;

const MUSIC_TRACK_BY_ID: Readonly<Record<MusicTrackId, MusicTrackMeta>> = {
  ares_pulse: MUSIC_TRACKS[0]!,
  origami_horizon: MUSIC_TRACKS[1]!,
  alabaster_sanctuary: MUSIC_TRACKS[2]!,
  forge_overdrive: MUSIC_TRACKS[3]!,
  ambient_grid: MUSIC_TRACKS[4]!,
};

export function isMusicThemeMode(value: unknown): value is MusicThemeMode {
  return (
    value === 'auto' ||
    value === 'ares_pulse' ||
    value === 'origami_horizon' ||
    value === 'alabaster_sanctuary' ||
    value === 'forge_overdrive' ||
    value === 'ambient_grid'
  );
}

export function getMusicTrackMeta(id: MusicTrackId): MusicTrackMeta {
  return MUSIC_TRACK_BY_ID[id];
}

/**
 * Pure adaptive soundtrack track resolver mapping live gameplay context
 * (Title Screen, Match Modes, Combat, Biomes, and Macro District Zones)
 * to one of the 5 verified Lyria soundtrack tracks.
 */
export function resolveAutoMusicTrack(ctx: MusicContext): MusicTrackId {
  if (ctx.onTitleScreen) return 'ares_pulse';
  if (ctx.matchMode === 'citadel_assault' || ctx.inCombat) {
    return 'ares_pulse';
  }
  if (ctx.biomeId === 'overclockForge') {
    return 'forge_overdrive';
  }
  if (ctx.biomeId === 'alabasterArchive') {
    return 'alabaster_sanctuary';
  }
  if (ctx.zoneKind === 'expanse') {
    return 'ambient_grid';
  }
  return 'origami_horizon';
}

export interface AudioEngineOptions {
  /** Base URL path where verified MP3 audio assets are served (default './audio'). */
  basePath?: string;
  /** Target streaming volume for soundtrack decks (default 0.34). */
  ambientVolume?: number;
  /** Target master gain (default 0.85). */
  masterVolume?: number;
  /** Independent music gain multiplier [0..1] (default 1.0). */
  musicVolume?: number;
  /** Independent FX gain multiplier [0..1] (default 1.0). */
  sfxVolume?: number;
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

const MUSIC_CROSSFADE_DURATION_SEC = 1.8;
const MAX_CEILING_FREQ_HZ = 3400;
const FORM_CROSSFADE_TC = 0.14;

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

/** Immediately cancels any scheduled ramps and hard-zeroes an AudioParam with zero ringing tail. */
function hardZeroParam(param: AudioParam, now: number): void {
  if (Number.isFinite(now)) {
    if (typeof param.cancelScheduledValues === 'function') {
      param.cancelScheduledValues(now);
    }
    if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(0, now);
    }
  }
  param.value = 0;
}

/**
 * Resolved DSP targets for the 4-form pure Web Audio Tron voice bank:
 * 1. `cycle`: Liquid-Glass Electric Turbine (220-780 Hz pure sine + 2x octave + clean sub-glow + ionized air whoosh)
 * 2. `hover_prism`: Ethereal Crystalline Levitation Chord (C4/G4/D5/B5 pure sines + gentle LFO shimmer, zero rev)
 * 3. `delta_wing`: Aerodynamic Jet-Wind Rush + Afterburner Lowpass Roar + High-Altitude Whistle Pair
 * 4. `siege_monolith`: Iconic Tron Recognizer Slow-Beating Sub-Bass (42/42.8 -> 46/47.2 Hz) + 112 Hz Cavern Formant
 */
export interface FormAudioProfile {
  /** Per-form voice crossfade mixes: exactly 1.0 for active form, 0.0 for the other 3. */
  cycleMix: number;
  prismMix: number;
  deltaMix: number;
  siegeMix: number;
  /** Representative fundamental frequency in Hz for the active form (distinct across all 4 forms). */
  subFreq: number;

  // Voice 1: Vector Cycle — Liquid-Glass Electric Turbine + Ionized Air Whoosh
  cycleTurbineFreq: number;
  cycleOctaveFreq: number;
  cycleTurbineGain: number;
  cycleOctaveGain: number;
  cycleSubFreq: number;
  cycleSubGain: number;
  cycleAirFilterFreq: number;
  cycleAirFilterQ: number;
  cycleAirGain: number;

  // Voice 2: Hover-Prism — Ethereal Crystalline Levitation Chord + Shimmer LFO
  prismNote1Freq: number;
  prismNote2Freq: number;
  prismNote3Freq: number;
  prismNote4Freq: number;
  prismLfoRate: number;
  prismLfoDepth: number;
  prismShimmerBase: number;

  // Voice 3: Delta Wing — Aerodynamic Jet-Wind Rush + High-Altitude Whistle
  deltaWindFilterFreq: number;
  deltaWindFilterQ: number;
  deltaWindGain: number;
  deltaAfterburnerFilterFreq: number;
  deltaAfterburnerGain: number;
  deltaWhistleFreq: number;
  deltaWhistleHarmFreq: number;
  deltaWhistleGain: number;
  deltaWhistleHarmGain: number;

  // Voice 4: Siege Monolith — Slow-Beating Anti-Gravity Sub-Bass + 112 Hz Cavern Formant
  siegeSubAFreq: number;
  siegeSubBFreq: number;
  siegeBeatHz: number;
  siegeSubGain: number;
  siegeFormantFreq: number;
  siegeFormantQ: number;
  siegeFormantGain: number;

  /** Soft lowpass ceiling (strictly <= 3400 Hz) preventing ear fatigue. */
  ceilingFreq: number;
  /** Overall vehicle hum bus gain prior to master volume. */
  masterHumGain: number;
}

/** Backwards-compatible alias for FormAudioProfile. */
export type LightCycleSynthParams = FormAudioProfile;

/**
 * Pure mapping from live multi-form motion state to 4-voice crossfading Tron DSP targets.
 * Zero sawtooth waves, zero low-frequency FM buzz; every value is strictly finite and <= 3400 Hz.
 */
export function computeFormAudioProfile(state: VehicleHumState): FormAudioProfile {
  const formId: PlayerFormId = state.formId ?? 'cycle';

  const safeSpeed = Number.isFinite(state.speed) ? Math.max(0, state.speed) : 0;
  const safeMaxSpeed = Number.isFinite(state.maxSpeed) && state.maxSpeed > 1 ? state.maxSpeed : 1;
  const speedRatio = clampFinite(safeSpeed / safeMaxSpeed, 0, 1.25);
  const speedNorm = clampFinite(speedRatio, 0, 1);
  const overSpeed = Math.max(0, speedRatio - 1);
  const boost = state.boosting ? 1 : 0;
  const air = state.grounded ? 0 : 1;
  const safeAlt =
    state.altitude !== undefined && Number.isFinite(state.altitude) ? Math.max(0, state.altitude) : 0;
  const altNorm = clampFinite(safeAlt / 80, 0, 1);

  const cycleMix = formId === 'cycle' ? 1 : 0;
  const prismMix = formId === 'hover_prism' ? 1 : 0;
  const deltaMix = formId === 'delta_wing' ? 1 : 0;
  const siegeMix = formId === 'siege_monolith' ? 1 : 0;

  // 1. Vector Cycle — Liquid-Glass Electric Turbine + Clean Sub-Glow + Ionized Air Whoosh
  const cycleTurbineFreq = clampFinite(
    220 + speedNorm * 300 + overSpeed * 55 + boost * 260 + air * 22,
    180,
    960,
    220,
  );
  const cycleOctaveFreq = clampFinite(cycleTurbineFreq * 2.0, 360, 1920, 440);
  const cycleTurbineGain = clampFinite(0.16 + speedNorm * 0.18 + boost * 0.1, 0, 0.52, 0.16);
  const cycleOctaveGain = clampFinite(0.06 + speedNorm * 0.11 + boost * 0.08, 0, 0.34, 0.06);
  const cycleSubFreq = clampFinite(82 + speedNorm * 24 + boost * 12, 75, 130, 82);
  const cycleSubGain = clampFinite(
    (0.28 + speedNorm * 0.08 + boost * 0.05) * (1 - air * 0.12),
    0,
    0.5,
    0.28,
  );
  const cycleAirFilterFreq = clampFinite(
    900 + speedNorm * 1100 + boost * 600 + overSpeed * 180,
    800,
    2900,
    900,
  );
  const cycleAirFilterQ = 3.0;
  const cycleAirGain = clampFinite(
    0.03 + speedNorm * 0.18 + boost * 0.15 + overSpeed * 0.04,
    0,
    0.46,
    0.03,
  );

  // 2. Hover-Prism — Ethereal Crystalline Levitation Chord (Cmaj9, +0..+8% drift, ZERO engine rev)
  const prismDrift = 1 + clampFinite(altNorm * 0.045 + speedNorm * 0.025 + boost * 0.01, 0, 0.08, 0);
  const prismNote1Freq = clampFinite(261.6 * prismDrift, 250, 300, 261.6);
  const prismNote2Freq = clampFinite(392.0 * prismDrift, 375, 440, 392.0);
  const prismNote3Freq = clampFinite(587.3 * prismDrift, 560, 660, 587.3);
  const prismNote4Freq = clampFinite(987.8 * prismDrift, 940, 1100, 987.8);
  const prismLfoRate = clampFinite(
    0.8 + speedNorm * 1.1 + boost * 1.1 + altNorm * 0.15,
    0.6,
    3.2,
    0.8,
  );
  const prismLfoDepth = clampFinite(0.14 + speedNorm * 0.06 + boost * 0.08, 0.05, 0.32, 0.14);
  const prismShimmerBase = clampFinite(0.76 + speedNorm * 0.08 + boost * 0.06, 0.5, 1.0, 0.76);

  // 3. Delta Wing — Aerodynamic Jet-Wind Rush + Afterburner Lowpass Roar + High-Altitude Whistle
  const deltaWindFilterFreq = clampFinite(
    420 + speedNorm * 1280 + boost * 750 + altNorm * 120,
    380,
    2900,
    420,
  );
  const deltaWindFilterQ = clampFinite(1.6 + speedNorm * 0.45 + boost * 0.35, 1.2, 2.8, 1.6);
  const deltaWindGain = clampFinite(0.14 + speedNorm * 0.28 + boost * 0.2, 0, 0.72, 0.14);
  const deltaAfterburnerFilterFreq = clampFinite(
    280 + speedNorm * 160 + boost * 320,
    220,
    920,
    280,
  );
  const deltaAfterburnerGain = clampFinite(0.02 + speedNorm * 0.07 + boost * 0.34, 0, 0.52, 0.02);
  const deltaWhistleFreq = clampFinite(
    440 + speedNorm * 480 + boost * 260 + altNorm * 45,
    400,
    1450,
    440,
  );
  const deltaWhistleHarmFreq = clampFinite(deltaWhistleFreq * 1.5, 600, 2200, 660);
  const deltaWhistleGain = clampFinite(0.09 + speedNorm * 0.12 + boost * 0.08, 0, 0.36, 0.09);
  const deltaWhistleHarmGain = clampFinite(0.045 + speedNorm * 0.075 + boost * 0.06, 0, 0.24, 0.045);

  // 4. Siege Monolith — Iconic Tron Recognizer Slow-Beating Anti-Gravity Sub-Bass + Cavern Formant
  const siegeSubAFreq = clampFinite(42.0 + speedNorm * 2.2 + boost * 1.8, 40, 50, 42.0);
  const siegeBeatHz = clampFinite(0.8 + speedNorm * 0.2 + boost * 0.2, 0.6, 1.4, 0.8);
  const siegeSubBFreq = clampFinite(siegeSubAFreq + siegeBeatHz, 40.6, 52, 42.8);
  const siegeSubGain = clampFinite(0.36 + speedNorm * 0.08 + boost * 0.06, 0.2, 0.56, 0.36);
  const siegeFormantFreq = clampFinite(112 + speedNorm * 10 + boost * 8, 105, 140, 112);
  const siegeFormantQ = 5.2;
  const siegeFormantGain = clampFinite(0.11 + speedNorm * 0.13 + boost * 0.11, 0, 0.42, 0.11);

  const subFreq =
    formId === 'siege_monolith'
      ? siegeSubAFreq
      : formId === 'hover_prism'
        ? prismNote1Freq
        : formId === 'delta_wing'
          ? deltaWhistleFreq
          : cycleSubFreq;

  const ceilingFreq = clampFinite(
    formId === 'siege_monolith'
      ? 1400 + speedNorm * 350 + boost * 250
      : 2500 + speedNorm * 550 + boost * 350,
    1200,
    MAX_CEILING_FREQ_HZ,
    2600,
  );

  const masterHumGain = clampFinite(0.12 + speedNorm * 0.075 + boost * 0.045, 0, 0.26, 0.12);

  return {
    cycleMix,
    prismMix,
    deltaMix,
    siegeMix,
    subFreq,
    cycleTurbineFreq,
    cycleOctaveFreq,
    cycleTurbineGain,
    cycleOctaveGain,
    cycleSubFreq,
    cycleSubGain,
    cycleAirFilterFreq,
    cycleAirFilterQ,
    cycleAirGain,
    prismNote1Freq,
    prismNote2Freq,
    prismNote3Freq,
    prismNote4Freq,
    prismLfoRate,
    prismLfoDepth,
    prismShimmerBase,
    deltaWindFilterFreq,
    deltaWindFilterQ,
    deltaWindGain,
    deltaAfterburnerFilterFreq,
    deltaAfterburnerGain,
    deltaWhistleFreq,
    deltaWhistleHarmFreq,
    deltaWhistleGain,
    deltaWhistleHarmGain,
    siegeSubAFreq,
    siegeSubBFreq,
    siegeBeatHz,
    siegeSubGain,
    siegeFormantFreq,
    siegeFormantQ,
    siegeFormantGain,
    ceilingFreq,
    masterHumGain,
  };
}

/** Backwards-compatible wrapper forwarding to `computeFormAudioProfile`. */
export function computeLightCycleSynthParams(state: VehicleHumState): LightCycleSynthParams {
  return computeFormAudioProfile(state);
}

/** Deterministically generates a 2-second blended pink/white noise buffer for smooth wind & ionized air. */
function createAirNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') {
    return null;
  }
  const sampleRate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate >= 8000 ? ctx.sampleRate : 44100;
  const length = Math.max(4096, Math.floor(sampleRate * 2));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const channel = buffer.getChannelData(0);

  let seed = 0x51a7c3d9;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    channel[i] = clampScalar(pink * 0.65 + white * 0.25, -0.85, 0.85);
  }
  return buffer;
}

interface VehicleHumVoice {
  allOscs: OscillatorNode[];
  noiseSource: AudioBufferSourceNode | null;

  // Voice 1: Vector Cycle
  cycleTurbineOsc: OscillatorNode;
  cycleTurbineGain: GainNode;
  cycleOctaveOsc: OscillatorNode;
  cycleOctaveGain: GainNode;
  cycleSubOsc: OscillatorNode;
  cycleSubGain: GainNode;
  cycleAirFilter: BiquadFilterNode;
  cycleAirGain: GainNode;
  cycleBusGain: GainNode;

  // Voice 2: Hover-Prism
  prismOsc1: OscillatorNode;
  prismOsc2: OscillatorNode;
  prismOsc3: OscillatorNode;
  prismOsc4: OscillatorNode;
  prismLfoOsc: OscillatorNode;
  prismLfoDepthGain: GainNode;
  prismShimmerGain: GainNode;
  prismBusGain: GainNode;

  // Voice 3: Delta Wing
  deltaWindFilter: BiquadFilterNode;
  deltaWindGain: GainNode;
  deltaAfterburnerFilter: BiquadFilterNode;
  deltaAfterburnerGain: GainNode;
  deltaWhistleOsc: OscillatorNode;
  deltaWhistleGain: GainNode;
  deltaWhistleHarmOsc: OscillatorNode;
  deltaWhistleHarmGain: GainNode;
  deltaBusGain: GainNode;

  // Voice 4: Siege Monolith
  siegeSubAOsc: OscillatorNode;
  siegeSubAGain: GainNode;
  siegeSubBOsc: OscillatorNode;
  siegeSubBGain: GainNode;
  siegeFormantOsc: OscillatorNode;
  siegeFormantFilter: BiquadFilterNode;
  siegeFormantGain: GainNode;
  siegeBusGain: GainNode;

  // Shared Output Stage
  ceilingFilter: BiquadFilterNode;
  busGain: GainNode;
}

interface RiftHumVoice {
  lowOsc: OscillatorNode;
  shimmerOsc: OscillatorNode;
  filter: BiquadFilterNode;
  busGain: GainNode;
}

interface BeamCutterVoice {
  coreOsc: OscillatorNode;
  harmonicOsc: OscillatorNode;
  noiseSource: AudioBufferSourceNode | null;
  sizzleFilter: BiquadFilterNode;
  sizzleGain: GainNode;
  beamFilter: BiquadFilterNode;
  busGain: GainNode;
}

interface ToneVoiceSpec {
  wave: OscillatorType;
  startTime: number;
  startFreq: number;
  endFreq?: number;
  attack: number;
  duration: number;
  peakGain: number;
  filter?: {
    type: BiquadFilterType;
    startFreq: number;
    endFreq?: number;
    q?: number;
  };
}

interface SalvoAudioProfile {
  readonly pitchStep: number;
  readonly punchWave: OscillatorType;
  readonly punchStartHz: number;
  readonly punchEndHz: number;
  readonly punchDuration: number;
  readonly punchGain: number;
  readonly punchLowpassStartHz?: number;
  readonly punchLowpassEndHz?: number;
  readonly staggerSec: number;
  readonly podWaves: readonly [OscillatorType, OscillatorType, OscillatorType];
  readonly podStartHz: readonly [number, number, number];
  readonly podEndHz: readonly [number, number, number];
  readonly podDuration: number;
  readonly podGain: number;
  readonly podLowpassStartHz: number;
  readonly podLowpassEndHz: number;
  readonly podLowpassQ: number;
  readonly noisePerPod: boolean;
  readonly noiseDelaySec: number;
  readonly noiseDuration: number;
  readonly noiseGain: number;
  readonly noiseStartHz: number;
  readonly noiseEndHz: number;
  readonly noiseQ: number;
}

const SALVO_AUDIO_PROFILES: Readonly<Record<FactionId, SalvoAudioProfile>> = {
  // Reclaimers Slag Gunship: heavy triple-staggered rocket-pod launch (sub thump + saw roar + 3x noise whoosh)
  reclaimers: {
    pitchStep: 0.04,
    punchWave: 'sine',
    punchStartHz: 155,
    punchEndHz: 46,
    punchDuration: 0.28,
    punchGain: 0.44,
    staggerSec: 0.055,
    podWaves: ['sawtooth', 'sawtooth', 'sawtooth'],
    podStartHz: [220, 248, 276],
    podEndHz: [95, 102, 110],
    podDuration: 0.22,
    podGain: 0.28,
    podLowpassStartHz: 1450,
    podLowpassEndHz: 380,
    podLowpassQ: 1.8,
    noisePerPod: true,
    noiseDelaySec: 0,
    noiseDuration: 0.24,
    noiseGain: 0.28,
    noiseStartHz: 900,
    noiseEndHz: 420,
    noiseQ: 1.5,
  },
  // Weavers Zephyr Kite: crisp rapid multi-dart prism rip + airy wind-shear hiss
  weavers: {
    pitchStep: 0.055,
    punchWave: 'triangle',
    punchStartHz: 260,
    punchEndHz: 110,
    punchDuration: 0.14,
    punchGain: 0.34,
    punchLowpassStartHz: 1200,
    punchLowpassEndHz: 320,
    staggerSec: 0.032,
    podWaves: ['sawtooth', 'triangle', 'sawtooth'],
    podStartHz: [520, 660, 820],
    podEndHz: [980, 1240, 1520],
    podDuration: 0.11,
    podGain: 0.26,
    podLowpassStartHz: 2800,
    podLowpassEndHz: 1500,
    podLowpassQ: 1.4,
    noisePerPod: false,
    noiseDelaySec: 0,
    noiseDuration: 0.18,
    noiseGain: 0.24,
    noiseStartHz: 2400,
    noiseEndHz: 1100,
    noiseQ: 1.7,
  },
  // Architects Orthogon Hawk: electromagnetic rail-pod salvo (capacitor snap + square/saw rail discharges + metallic crack)
  architects: {
    pitchStep: 0.05,
    punchWave: 'sine',
    punchStartHz: 190,
    punchEndHz: 72,
    punchDuration: 0.19,
    punchGain: 0.38,
    staggerSec: 0.038,
    podWaves: ['square', 'sawtooth', 'square'],
    podStartHz: [380, 485, 600],
    podEndHz: [760, 950, 1180],
    podDuration: 0.12,
    podGain: 0.26,
    podLowpassStartHz: 2400,
    podLowpassEndHz: 920,
    podLowpassQ: 1.9,
    noisePerPod: false,
    noiseDelaySec: 0,
    noiseDuration: 0.11,
    noiseGain: 0.28,
    noiseStartHz: 2600,
    noiseEndHz: 780,
    noiseQ: 2.0,
  },
  // Archivists Solaris Seraph: resonant golden harmonic salvo (warm bell-thump + fifth-interval plasma sweeps + airy shimmer)
  archivists: {
    pitchStep: 0.05,
    punchWave: 'sine',
    punchStartHz: 175,
    punchEndHz: 65,
    punchDuration: 0.24,
    punchGain: 0.38,
    staggerSec: 0.044,
    podWaves: ['triangle', 'triangle', 'sine'],
    podStartHz: [330, 495, 660],
    podEndHz: [520, 780, 1040],
    podDuration: 0.17,
    podGain: 0.28,
    podLowpassStartHz: 2800,
    podLowpassEndHz: 1650,
    podLowpassQ: 1.3,
    noisePerPod: false,
    noiseDelaySec: 0.02,
    noiseDuration: 0.24,
    noiseGain: 0.22,
    noiseStartHz: 2200,
    noiseEndHz: 1250,
    noiseQ: 2.1,
  },
};

interface AbilityAudioProfile {
  readonly subStartHz: number;
  readonly subEndHz: number;
  readonly subDur: number;
  readonly subGain: number;
  readonly toneWave: OscillatorType;
  readonly tones: readonly (readonly [number, number, number, number])[];
  readonly toneGain: number;
  readonly lpStartHz: number;
  readonly lpEndHz: number;
  readonly noise?: readonly [number, number, number, number, number, number];
}

const ABILITY_AUDIO_PROFILES: Readonly<Record<VehicleAbilityKind, AbilityAudioProfile>> = {
  phase_slip_dash: {
    subStartHz: 210,
    subEndHz: 88,
    subDur: 0.16,
    subGain: 0.32,
    toneWave: 'triangle',
    tones: [
      [0, 440, 1280, 0.18],
      [0.03, 660, 1760, 0.16],
    ],
    toneGain: 0.26,
    lpStartHz: 2800,
    lpEndHz: 1800,
    noise: [0, 0.2, 0.26, 1200, 2800, 1.6],
  },
  refraction_decoy: {
    subStartHz: 240,
    subEndHz: 120,
    subDur: 0.16,
    subGain: 0.26,
    toneWave: 'sine',
    tones: [
      [0, 660, 990, 0.22],
      [0.03, 880, 1320, 0.2],
    ],
    toneGain: 0.25,
    lpStartHz: 3000,
    lpEndHz: 1800,
    noise: [0, 0.2, 0.2, 2600, 1600, 2.2],
  },
  vector_snap_boost: {
    subStartHz: 180,
    subEndHz: 72,
    subDur: 0.18,
    subGain: 0.36,
    toneWave: 'sawtooth',
    tones: [
      [0, 360, 1080, 0.2],
      [0.035, 540, 1420, 0.18],
    ],
    toneGain: 0.26,
    lpStartHz: 2400,
    lpEndHz: 1400,
    noise: [0, 0.24, 0.28, 900, 2600, 1.5],
  },
  lancet_fan_barrage: {
    subStartHz: 220,
    subEndHz: 96,
    subDur: 0.16,
    subGain: 0.34,
    toneWave: 'sawtooth',
    tones: [
      [0, 560, 1120, 0.09],
      [0.025, 700, 1380, 0.09],
      [0.05, 840, 1620, 0.09],
      [0.075, 980, 1880, 0.1],
    ],
    toneGain: 0.26,
    lpStartHz: 2800,
    lpEndHz: 1600,
    noise: [0, 0.18, 0.24, 2400, 1100, 1.8],
  },
  tactical_lock_pulse: {
    subStartHz: 200,
    subEndHz: 90,
    subDur: 0.15,
    subGain: 0.3,
    toneWave: 'triangle',
    tones: [
      [0, 740, 1180, 0.14],
      [0.07, 980, 1480, 0.16],
    ],
    toneGain: 0.27,
    lpStartHz: 2900,
    lpEndHz: 1900,
  },
  focal_overcharge: {
    subStartHz: 160,
    subEndHz: 240,
    subDur: 0.26,
    subGain: 0.32,
    toneWave: 'sawtooth',
    tones: [
      [0, 480, 1360, 0.28],
      [0.04, 720, 2040, 0.24],
    ],
    toneGain: 0.26,
    lpStartHz: 2800,
    lpEndHz: 2200,
  },
  multi_lock_matrix: {
    subStartHz: 185,
    subEndHz: 68,
    subDur: 0.22,
    subGain: 0.38,
    toneWave: 'square',
    tones: [
      [0, 420, 680, 0.09],
      [0.045, 580, 960, 0.1],
      [0.09, 760, 1280, 0.13],
    ],
    toneGain: 0.26,
    lpStartHz: 2400,
    lpEndHz: 1100,
    noise: [0.05, 0.14, 0.26, 2500, 820, 2.0],
  },
  hardlight_aegis_wall: {
    subStartHz: 145,
    subEndHz: 52,
    subDur: 0.28,
    subGain: 0.4,
    toneWave: 'triangle',
    tones: [
      [0, 390, 520, 0.24],
      [0.04, 585, 780, 0.22],
    ],
    toneGain: 0.26,
    lpStartHz: 2200,
    lpEndHz: 1200,
    noise: [0, 0.14, 0.22, 1800, 720, 1.8],
  },
  slag_thruster_ram: {
    subStartHz: 140,
    subEndHz: 44,
    subDur: 0.34,
    subGain: 0.44,
    toneWave: 'sawtooth',
    tones: [
      [0, 190, 340, 0.28],
      [0.04, 285, 130, 0.26],
    ],
    toneGain: 0.29,
    lpStartHz: 1450,
    lpEndHz: 460,
    noise: [0, 0.34, 0.32, 1100, 480, 1.4],
  },
  molten_vent: {
    subStartHz: 120,
    subEndHz: 46,
    subDur: 0.38,
    subGain: 0.38,
    toneWave: 'sawtooth',
    tones: [
      [0, 320, 140, 0.28],
      [0.04, 480, 210, 0.24],
    ],
    toneGain: 0.26,
    lpStartHz: 1800,
    lpEndHz: 520,
    noise: [0, 0.38, 0.32, 2200, 680, 1.5],
  },
  flak_airburst_barrage: {
    subStartHz: 145,
    subEndHz: 42,
    subDur: 0.3,
    subGain: 0.44,
    toneWave: 'sawtooth',
    tones: [
      [0, 260, 92, 0.16],
      [0.06, 310, 108, 0.16],
      [0.12, 360, 120, 0.18],
    ],
    toneGain: 0.28,
    lpStartHz: 1600,
    lpEndHz: 420,
    noise: [0, 0.28, 0.32, 1600, 380, 1.4],
  },
  overpressure_nova: {
    subStartHz: 135,
    subEndHz: 34,
    subDur: 0.52,
    subGain: 0.46,
    toneWave: 'sawtooth',
    tones: [
      [0, 280, 58, 0.34],
      [0.05, 420, 84, 0.26],
    ],
    toneGain: 0.3,
    lpStartHz: 1500,
    lpEndHz: 240,
    noise: [0, 0.48, 0.34, 980, 140, 1.3],
  },
  harmonic_surge: {
    subStartHz: 165,
    subEndHz: 110,
    subDur: 0.36,
    subGain: 0.34,
    toneWave: 'triangle',
    tones: [
      [0, 330, 440, 0.34],
      [0.04, 495, 660, 0.32],
      [0.08, 660, 880, 0.3],
    ],
    toneGain: 0.27,
    lpStartHz: 2800,
    lpEndHz: 1900,
    noise: [0.02, 0.3, 0.2, 1800, 2600, 2.0],
  },
  sanctuary_ward_dome: {
    subStartHz: 155,
    subEndHz: 68,
    subDur: 0.34,
    subGain: 0.36,
    toneWave: 'sine',
    tones: [
      [0, 440, 660, 0.32],
      [0.05, 660, 990, 0.3],
      [0.1, 880, 1320, 0.28],
    ],
    toneGain: 0.26,
    lpStartHz: 2900,
    lpEndHz: 1800,
  },
  solar_disruptor_wave: {
    subStartHz: 150,
    subEndHz: 48,
    subDur: 0.36,
    subGain: 0.42,
    toneWave: 'triangle',
    tones: [
      [0, 495, 220, 0.3],
      [0.03, 740, 1180, 0.26],
    ],
    toneGain: 0.28,
    lpStartHz: 2600,
    lpEndHz: 960,
    noise: [0, 0.3, 0.26, 2000, 640, 1.6],
  },
  astrolabe_convergence: {
    subStartHz: 125,
    subEndHz: 42,
    subDur: 0.46,
    subGain: 0.42,
    toneWave: 'triangle',
    tones: [
      [0, 330, 495, 0.42],
      [0.04, 495, 740, 0.38],
      [0.08, 660, 990, 0.36],
    ],
    toneGain: 0.28,
    lpStartHz: 2800,
    lpEndHz: 1500,
    noise: [0.02, 0.36, 0.22, 1900, 960, 1.8],
  },
};

interface MusicDeck {
  readonly id: MusicTrackId;
  readonly el: HTMLAudioElement;
  gain: number;
  playing: boolean;
  playPending: boolean;
  playBlocked: boolean;
}

/**
 * Web Audio + streaming media manager for Glow:
 * - Preloads & decodes verified OpenRouter SFX MP3s into AudioBuffers with ±5% pitch variation.
 * - Streams 5 adaptive crossfading Lyria soundtrack decks via lazy HTMLAudioElements.
 * - Synthesizes 4 unmistakably distinct crossfading pure Web Audio Tron voices (Vector Cycle
 *   liquid-glass turbine + ionized air, Hover-Prism crystalline chord + LFO shimmer, Delta Wing
 *   aerodynamic jet-wind + whistle, Siege Monolith Recognizer slow-beating sub-bass + cavern formant).
 * - Gracefully degrades to a zero-throw no-op in headless or restricted environments.
 */
export class AudioEngine {
  private readonly basePath: string;
  private readonly targetAmbientVolume: number;
  private readonly targetMasterVolume: number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxMasterGain: GainNode | null = null;
  private gameplaySfxGateGain: GainNode | null = null;
  private humVoice: VehicleHumVoice | null = null;
  private riftHumVoice: RiftHumVoice | null = null;
  private beamCutterVoice: BeamCutterVoice | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  private readonly sfxBuffers = new Map<SfxId, AudioBuffer>();
  private readonly rawSfxBytes = new Map<SfxId, ArrayBuffer>();
  private preloadStarted = false;
  private decodeStarted = false;

  private readonly musicDecks = new Map<MusicTrackId, MusicDeck>();
  private musicThemeMode: MusicThemeMode = 'auto';
  private activeMusicTrack: MusicTrackId = 'ares_pulse';
  private musicContext: MusicContext = {
    onTitleScreen: true,
    biomeId: 'origamiReach',
    zoneKind: 'corridor',
    matchMode: 'grid_war',
    inCombat: false,
  };
  private unlocked = false;
  private _muted = false;
  private _gameplaySfxMuted = false;
  private _musicEnabled = true;
  private _engineHumEnabled = true;
  private masterVolumeLevel = 0.85;
  private musicVolumeLevel = 1.0;
  private sfxVolumeLevel = 1.0;
  private pitchCounter = 0;
  private lastDataChatterAt = -10;

  constructor(options: AudioEngineOptions = {}) {
    this.basePath = (options.basePath ?? './audio').replace(/\/+$/, '');
    this.targetAmbientVolume = clampFinite(options.ambientVolume ?? 0.34, 0, 1, 0.34);
    this.targetMasterVolume = clampFinite(options.masterVolume ?? 0.85, 0, 1, 0.85);
    this.masterVolumeLevel = this.targetMasterVolume;
    this.musicVolumeLevel = clampFinite(options.musicVolume ?? 1.0, 0, 1, 1.0);
    this.sfxVolumeLevel = clampFinite(options.sfxVolume ?? 1.0, 0, 1, 1.0);
  }

  get isMuted(): boolean {
    return this._muted;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get gameplaySfxMuted(): boolean {
    return this._gameplaySfxMuted;
  }

  isGameplaySfxMuted(): boolean {
    return this._gameplaySfxMuted;
  }

  /**
   * Returns the live effective gain of the gated Web Audio gameplay SFX bus
   * (`gameplaySfxGateGain * sfxMasterGain`), guaranteed `0` whenever `gameplaySfxMuted` is true.
   */
  getGameplaySfxBusGain(): number {
    if (!this.ctx || !this.gameplaySfxGateGain || !this.sfxMasterGain) {
      return 0;
    }
    return Math.max(0, this.gameplaySfxGateGain.gain.value * this.sfxMasterGain.gain.value);
  }

  /**
   * Architecturally silences ALL non-music Web Audio SFX, chimes, procedural synths, vehicle hum,
   * beam cutter hum, and rift thermal hum (e.g. while on the Title Screen) by hard-zeroing
   * `gameplaySfxGateGain` and `sfxMasterGain` while preserving streaming soundtrack music decks cleanly.
   */
  setGameplaySfxMuted(muted: boolean): void {
    this._gameplaySfxMuted = Boolean(muted);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this._gameplaySfxMuted) {
      if (this.gameplaySfxGateGain) {
        hardZeroParam(this.gameplaySfxGateGain.gain, now);
      }
      if (this.sfxMasterGain) {
        hardZeroParam(this.sfxMasterGain.gain, now);
      }
      if (this.humVoice) {
        hardZeroParam(this.humVoice.busGain.gain, now);
      }
      if (this.riftHumVoice) {
        hardZeroParam(this.riftHumVoice.busGain.gain, now);
      }
      if (this.beamCutterVoice) {
        hardZeroParam(this.beamCutterVoice.busGain.gain, now);
        hardZeroParam(this.beamCutterVoice.sizzleGain.gain, now);
      }
    } else {
      if (this.gameplaySfxGateGain) {
        setParamSmooth(this.gameplaySfxGateGain.gain, 1.0, now, 0.02);
      }
      this.applyVolumeState();
    }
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
   * Unlocks Web Audio & starts ambient grid music streaming + 4-form procedural Tron voice bank.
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

        this.sfxMasterGain = this.ctx.createGain();
        this.sfxMasterGain.gain.value = this._gameplaySfxMuted ? 0 : this.sfxVolumeLevel;
        this.sfxMasterGain.connect(this.masterGain);

        this.gameplaySfxGateGain = this.ctx.createGain();
        this.gameplaySfxGateGain.gain.value = this._gameplaySfxMuted ? 0 : 1.0;
        this.gameplaySfxGateGain.connect(this.sfxMasterGain);

        this.initVehicleHumNodes();
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.sfxMasterGain = null;
        this.gameplaySfxGateGain = null;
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
    if (!this.ctx || !this.gameplaySfxGateGain) return;
    const ctx = this.ctx;
    const allOscs: OscillatorNode[] = [];
    let noiseSource: AudioBufferSourceNode | null = null;

    const createSine = (freq: number): OscillatorNode => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      allOscs.push(osc);
      return osc;
    };

    try {
      const idle = computeFormAudioProfile({
        speed: 0,
        maxSpeed: 1,
        boosting: false,
        grounded: true,
        active: false,
        formId: 'cycle',
        altitude: 0,
      });

      // Output stage: soft lowpass ceiling (<= 3400 Hz) -> hum bus gain -> gameplaySfxGateGain -> sfxMasterGain -> masterGain
      const ceilingFilter = ctx.createBiquadFilter();
      ceilingFilter.type = 'lowpass';
      ceilingFilter.frequency.value = idle.ceilingFreq;
      ceilingFilter.Q.value = 0.707;

      const busGain = ctx.createGain();
      busGain.gain.value = 0.0;

      ceilingFilter.connect(busGain);
      busGain.connect(this.gameplaySfxGateGain);

      // Shared looped pink/white noise source for ionized air & aerodynamic jet-wind
      const noiseBuffer = createAirNoiseBuffer(ctx);
      this.sharedNoiseBuffer = noiseBuffer;
      if (noiseBuffer) {
        noiseSource = ctx.createBufferSource();
        noiseSource.buffer = noiseBuffer;
        noiseSource.loop = true;
      }

      // === Voice 1: Vector Cycle (Liquid-Glass Electric Turbine + Sub-Glow + Ionized Air Whoosh) ===
      const cycleBusGain = ctx.createGain();
      cycleBusGain.gain.value = idle.cycleMix;
      cycleBusGain.connect(ceilingFilter);

      const cycleTurbineOsc = createSine(idle.cycleTurbineFreq);
      const cycleTurbineGain = ctx.createGain();
      cycleTurbineGain.gain.value = idle.cycleTurbineGain;
      cycleTurbineOsc.connect(cycleTurbineGain);
      cycleTurbineGain.connect(cycleBusGain);

      const cycleOctaveOsc = createSine(idle.cycleOctaveFreq);
      const cycleOctaveGain = ctx.createGain();
      cycleOctaveGain.gain.value = idle.cycleOctaveGain;
      cycleOctaveOsc.connect(cycleOctaveGain);
      cycleOctaveGain.connect(cycleBusGain);

      const cycleSubOsc = createSine(idle.cycleSubFreq);
      const cycleSubGain = ctx.createGain();
      cycleSubGain.gain.value = idle.cycleSubGain;
      cycleSubOsc.connect(cycleSubGain);
      cycleSubGain.connect(cycleBusGain);

      const cycleAirFilter = ctx.createBiquadFilter();
      cycleAirFilter.type = 'bandpass';
      cycleAirFilter.frequency.value = idle.cycleAirFilterFreq;
      cycleAirFilter.Q.value = idle.cycleAirFilterQ;
      const cycleAirGain = ctx.createGain();
      cycleAirGain.gain.value = idle.cycleAirGain;
      if (noiseSource) {
        noiseSource.connect(cycleAirFilter);
      }
      cycleAirFilter.connect(cycleAirGain);
      cycleAirGain.connect(cycleBusGain);

      // === Voice 2: Hover-Prism (Ethereal Crystalline Levitation Chord + Amplitude LFO Shimmer) ===
      const prismBusGain = ctx.createGain();
      prismBusGain.gain.value = idle.prismMix;
      prismBusGain.connect(ceilingFilter);

      const prismShimmerGain = ctx.createGain();
      prismShimmerGain.gain.value = idle.prismShimmerBase;
      prismShimmerGain.connect(prismBusGain);

      const prismNoteSpecs: ReadonlyArray<readonly [number, number]> = [
        [idle.prismNote1Freq, 0.22],
        [idle.prismNote2Freq, 0.18],
        [idle.prismNote3Freq, 0.14],
        [idle.prismNote4Freq, 0.09],
      ];
      const prismOscs: OscillatorNode[] = [];
      for (const [freq, weight] of prismNoteSpecs) {
        const osc = createSine(freq);
        const noteGain = ctx.createGain();
        noteGain.gain.value = weight;
        osc.connect(noteGain);
        noteGain.connect(prismShimmerGain);
        prismOscs.push(osc);
      }

      const prismLfoOsc = createSine(idle.prismLfoRate);
      const prismLfoDepthGain = ctx.createGain();
      prismLfoDepthGain.gain.value = idle.prismLfoDepth;
      prismLfoOsc.connect(prismLfoDepthGain);
      prismLfoDepthGain.connect(prismShimmerGain.gain);

      // === Voice 3: Delta Wing (Aerodynamic Jet-Wind Rush + Afterburner Roar + High Whistle) ===
      const deltaBusGain = ctx.createGain();
      deltaBusGain.gain.value = idle.deltaMix;
      deltaBusGain.connect(ceilingFilter);

      const deltaWindFilter = ctx.createBiquadFilter();
      deltaWindFilter.type = 'bandpass';
      deltaWindFilter.frequency.value = idle.deltaWindFilterFreq;
      deltaWindFilter.Q.value = idle.deltaWindFilterQ;
      const deltaWindGain = ctx.createGain();
      deltaWindGain.gain.value = idle.deltaWindGain;

      const deltaAfterburnerFilter = ctx.createBiquadFilter();
      deltaAfterburnerFilter.type = 'lowpass';
      deltaAfterburnerFilter.frequency.value = idle.deltaAfterburnerFilterFreq;
      deltaAfterburnerFilter.Q.value = 1.2;
      const deltaAfterburnerGain = ctx.createGain();
      deltaAfterburnerGain.gain.value = idle.deltaAfterburnerGain;

      if (noiseSource) {
        noiseSource.connect(deltaWindFilter);
        noiseSource.connect(deltaAfterburnerFilter);
      }
      deltaWindFilter.connect(deltaWindGain);
      deltaWindGain.connect(deltaBusGain);
      deltaAfterburnerFilter.connect(deltaAfterburnerGain);
      deltaAfterburnerGain.connect(deltaBusGain);

      const deltaWhistleOsc = createSine(idle.deltaWhistleFreq);
      const deltaWhistleGain = ctx.createGain();
      deltaWhistleGain.gain.value = idle.deltaWhistleGain;
      deltaWhistleOsc.connect(deltaWhistleGain);
      deltaWhistleGain.connect(deltaBusGain);

      const deltaWhistleHarmOsc = createSine(idle.deltaWhistleHarmFreq);
      const deltaWhistleHarmGain = ctx.createGain();
      deltaWhistleHarmGain.gain.value = idle.deltaWhistleHarmGain;
      deltaWhistleHarmOsc.connect(deltaWhistleHarmGain);
      deltaWhistleHarmGain.connect(deltaBusGain);

      // === Voice 4: Siege Monolith (Slow-Beating Anti-Gravity Sub-Bass + 112 Hz Cavern Formant) ===
      const siegeBusGain = ctx.createGain();
      siegeBusGain.gain.value = idle.siegeMix;
      siegeBusGain.connect(ceilingFilter);

      const siegeSubAOsc = createSine(idle.siegeSubAFreq);
      const siegeSubAGain = ctx.createGain();
      siegeSubAGain.gain.value = idle.siegeSubGain;
      siegeSubAOsc.connect(siegeSubAGain);
      siegeSubAGain.connect(siegeBusGain);

      const siegeSubBOsc = createSine(idle.siegeSubBFreq);
      const siegeSubBGain = ctx.createGain();
      siegeSubBGain.gain.value = idle.siegeSubGain;
      siegeSubBOsc.connect(siegeSubBGain);
      siegeSubBGain.connect(siegeBusGain);

      const siegeFormantFilter = ctx.createBiquadFilter();
      siegeFormantFilter.type = 'bandpass';
      siegeFormantFilter.frequency.value = idle.siegeFormantFreq;
      siegeFormantFilter.Q.value = idle.siegeFormantQ;
      const siegeFormantOsc = createSine(idle.siegeFormantFreq);
      const siegeFormantGain = ctx.createGain();
      siegeFormantGain.gain.value = idle.siegeFormantGain;
      siegeFormantOsc.connect(siegeFormantFilter);
      if (noiseSource) {
        const cavernBreathGain = ctx.createGain();
        cavernBreathGain.gain.value = 0.28;
        noiseSource.connect(cavernBreathGain);
        cavernBreathGain.connect(siegeFormantFilter);
      }
      siegeFormantFilter.connect(siegeFormantGain);
      siegeFormantGain.connect(siegeBusGain);

      for (const osc of allOscs) {
        osc.start();
      }
      if (noiseSource) {
        noiseSource.start();
      }

      this.humVoice = {
        allOscs,
        noiseSource,
        cycleTurbineOsc,
        cycleTurbineGain,
        cycleOctaveOsc,
        cycleOctaveGain,
        cycleSubOsc,
        cycleSubGain,
        cycleAirFilter,
        cycleAirGain,
        cycleBusGain,
        prismOsc1: prismOscs[0]!,
        prismOsc2: prismOscs[1]!,
        prismOsc3: prismOscs[2]!,
        prismOsc4: prismOscs[3]!,
        prismLfoOsc,
        prismLfoDepthGain,
        prismShimmerGain,
        prismBusGain,
        deltaWindFilter,
        deltaWindGain,
        deltaAfterburnerFilter,
        deltaAfterburnerGain,
        deltaWhistleOsc,
        deltaWhistleGain,
        deltaWhistleHarmOsc,
        deltaWhistleHarmGain,
        deltaBusGain,
        siegeSubAOsc,
        siegeSubAGain,
        siegeSubBOsc,
        siegeSubBGain,
        siegeFormantOsc,
        siegeFormantFilter,
        siegeFormantGain,
        siegeBusGain,
        ceilingFilter,
        busGain,
      };
    } catch {
      for (const osc of allOscs) {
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
      if (noiseSource) {
        try {
          noiseSource.stop();
        } catch {
          // Ignore
        }
        try {
          noiseSource.disconnect();
        } catch {
          // Ignore
        }
      }
      this.humVoice = null;
    }
  }

  private resolveDesiredMusicTrack(): MusicTrackId {
    return this.musicThemeMode === 'auto'
      ? resolveAutoMusicTrack(this.musicContext)
      : this.musicThemeMode;
  }

  private resolveTrackUrl(trackId: MusicTrackId): string {
    const fileName = MUSIC_TRACK_BY_ID[trackId].file.replace(/^\.\/audio\//, '');
    return `${this.basePath}/${fileName}`;
  }

  private getOrCreateMusicDeck(trackId: MusicTrackId): MusicDeck | null {
    const existing = this.musicDecks.get(trackId);
    if (existing) return existing;
    if (typeof Audio === 'undefined') return null;

    try {
      const el = new Audio(this.resolveTrackUrl(trackId));
      el.loop = true;
      el.preload = 'none';
      el.crossOrigin = 'anonymous';
      el.volume = 0;
      el.muted = this._muted || !this._musicEnabled;
      const deck: MusicDeck = {
        id: trackId,
        el,
        gain: 0,
        playing: false,
        playPending: false,
        playBlocked: false,
      };
      this.musicDecks.set(trackId, deck);
      return deck;
    } catch {
      return null;
    }
  }

  private tryPlayDeck(deck: MusicDeck, forceRetry = false): void {
    if (deck.playing || deck.playPending) return;
    if (deck.playBlocked && !forceRetry) return;
    deck.playBlocked = false;
    try {
      const playPromise = deck.el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        deck.playPending = true;
        void playPromise
          .then(() => {
            deck.playPending = false;
            deck.playing = true;
            deck.playBlocked = false;
          })
          .catch(() => {
            deck.playPending = false;
            deck.playing = false;
            deck.playBlocked = true;
          });
      } else {
        deck.playing = true;
      }
    } catch {
      deck.playPending = false;
      deck.playing = false;
      deck.playBlocked = true;
    }
  }

  private startAmbientStream(): void {
    this.activeMusicTrack = this.resolveDesiredMusicTrack();
    for (const deck of this.musicDecks.values()) {
      deck.playBlocked = false;
    }
    if (this._muted || !this._musicEnabled) return;
    const deck = this.getOrCreateMusicDeck(this.activeMusicTrack);
    if (deck) {
      this.tryPlayDeck(deck, true);
    }
  }

  private getSfxOutputBus(): GainNode | null {
    return this.gameplaySfxGateGain;
  }

  /** Plays a preloaded SFX buffer with subtle ±5% pitch variation (silenced when gameplaySfxMuted). */
  playSfx(id: SfxId, options: PlaySfxOptions = {}): void {
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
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
      gainNode.connect(outBus);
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
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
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
        gain.connect(outBus);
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
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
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
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.min(MAX_CEILING_FREQ_HZ, startHz * 2.4), t0);
        filter.frequency.exponentialRampToValueAtTime(
          Math.min(MAX_CEILING_FREQ_HZ, endHz * 2.4),
          t0 + dur,
        );
        filter.Q.value = 2.2;

        const gain = this.ctx.createGain();
        const peak = Math.max(0.001, 0.28 * prox);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(peak, t0 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(outBus);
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
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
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
        pipGain.connect(outBus);
        pipOsc.start(startAt);
        pipOsc.stop(startAt + 0.042);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio warm ascending Tron harmonic arpeggio/chord for `[E]` Direct Sync
   * (Builder Overcharge, Actor Handshake Ping, Relay Gate Sync) and Faction Signal completions.
   * Zero MP3 assets, safe no-op in headless Node environments.
   */
  playSyncPulse(kind: 'overcharge' | 'handshake' | 'gate_sync' | 'signal_complete'): void {
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const presets: Record<
      'overcharge' | 'handshake' | 'gate_sync' | 'signal_complete',
      { wave: OscillatorType; notes: readonly number[]; step: number; decay: number; gain: number }
    > = {
      overcharge: { wave: 'triangle', notes: [440, 659.25, 880, 1318.5], step: 0.055, decay: 0.34, gain: 0.24 },
      handshake: { wave: 'sine', notes: [740, 1108.73], step: 0.07, decay: 0.28, gain: 0.22 },
      gate_sync: { wave: 'triangle', notes: [293.66, 440, 587.33, 880], step: 0.06, decay: 0.42, gain: 0.23 },
      signal_complete: { wave: 'triangle', notes: [523.25, 659.25, 783.99, 1046.5], step: 0.065, decay: 0.46, gain: 0.26 },
    };

    const cfg = presets[kind];
    try {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2800, now);
      lp.Q.value = 1.4;
      lp.connect(outBus);

      cfg.notes.forEach((hz, idx) => {
        const t = now + idx * cfg.step;
        const voice = this.ctx!.createOscillator();
        const env = this.ctx!.createGain();
        voice.type = cfg.wave;
        voice.frequency.setValueAtTime(hz, t);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(cfg.gain, t + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, t + cfg.decay);
        voice.connect(env);
        env.connect(lp);
        voice.start(t);
        voice.stop(t + cfg.decay + 0.03);
      });
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio celebratory Tron synth fanfare (zero MP3 downloads, headless-Node safe):
   * - `'grand'` (Morph Form Unlock): ascending C4 -> G4 -> B4 -> D5 -> G5 crystalline arpeggio
   *   (75ms stagger, pure sine + glassy fifth harmonic + 130.8 Hz warm sub-pad swell, 0.9s shimmer decay).
   * - `'major'` (Major Milestone): crisp 3-note G4 -> B4 -> D5 ascending triumph chime
   *   (65ms stagger, 0.55s crystalline decay).
   */
  playCelebrationFanfare(tier: 'grand' | 'major'): void {
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const isGrand = tier === 'grand';
    const notes = isGrand
      ? ([261.6, 392.0, 493.9, 587.3, 784.0] as const)
      : ([392.0, 493.9, 587.3] as const);
    const staggerSec = isGrand ? 0.075 : 0.065;
    const decaySec = isGrand ? 0.9 : 0.55;
    const baseGain = isGrand ? 0.165 : 0.135;

    try {
      const shimmerFilter = ctx.createBiquadFilter();
      shimmerFilter.type = 'lowpass';
      shimmerFilter.frequency.setValueAtTime(isGrand ? 3200 : 2800, now);
      shimmerFilter.Q.value = 1.1;
      shimmerFilter.connect(outBus);

      if (isGrand) {
        // Warm 130.8 Hz (C3) sub-pad swell supporting the crystalline arpeggio
        const padFilter = ctx.createBiquadFilter();
        padFilter.type = 'lowpass';
        padFilter.frequency.setValueAtTime(420, now);
        padFilter.connect(outBus);

        const padOsc = ctx.createOscillator();
        const padGain = ctx.createGain();
        padOsc.type = 'sine';
        padOsc.frequency.setValueAtTime(130.8, now);
        padGain.gain.setValueAtTime(0.0001, now);
        padGain.gain.linearRampToValueAtTime(0.18, now + 0.18);
        padGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
        padOsc.connect(padGain);
        padGain.connect(padFilter);
        padOsc.start(now);
        padOsc.stop(now + 1.3);
      }

      for (let i = 0; i < notes.length; i++) {
        const startAt = now + i * staggerSec;
        const hz = notes[i]!;
        const accentBoost = i === notes.length - 1 ? 1.15 : 1.0;

        // Fundamental pure sine voice
        const fundOsc = ctx.createOscillator();
        const fundEnv = ctx.createGain();
        fundOsc.type = 'sine';
        fundOsc.frequency.setValueAtTime(hz, startAt);
        fundEnv.gain.setValueAtTime(0.0001, startAt);
        fundEnv.gain.linearRampToValueAtTime(baseGain * accentBoost, startAt + 0.012);
        fundEnv.gain.exponentialRampToValueAtTime(0.0001, startAt + decaySec);
        fundOsc.connect(fundEnv);
        fundEnv.connect(shimmerFilter);
        fundOsc.start(startAt);
        fundOsc.stop(startAt + decaySec + 0.04);

        // Glassy fifth harmonic shimmer (1.5x frequency)
        const harmOsc = ctx.createOscillator();
        const harmEnv = ctx.createGain();
        harmOsc.type = 'sine';
        harmOsc.frequency.setValueAtTime(hz * 1.5, startAt);
        harmEnv.gain.setValueAtTime(0.0001, startAt);
        harmEnv.gain.linearRampToValueAtTime(baseGain * (isGrand ? 0.34 : 0.22), startAt + 0.016);
        harmEnv.gain.exponentialRampToValueAtTime(0.0001, startAt + decaySec * 0.82);
        harmOsc.connect(harmEnv);
        harmEnv.connect(shimmerFilter);
        harmOsc.start(startAt);
        harmOsc.stop(startAt + decaySec + 0.04);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio procedural elastic bounce / abyss plasma-jet surge cue:
   * - `isAbyss = false` (Kinetic Elastic Bumper): crisp tension bend + emerald harmonic slingshot snap.
   * - `isAbyss = true` (Abyss Trampoline Jet): deep electromagnetic charge dip + soaring vertical plasma surge.
   */
  playElasticBounce(intensity = 1.0, isAbyss = false): void {
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const power = clampFinite(intensity, 0.25, 1.5, 1.0);
    try {
      const dur = isAbyss ? 0.62 : 0.34;
      const baseHz = isAbyss ? 74 : 138;
      const dipHz = isAbyss ? 48 : 96;
      const peakHz = isAbyss ? 540 : 660;

      const bodyOsc = this.ctx.createOscillator();
      bodyOsc.type = isAbyss ? 'sawtooth' : 'triangle';
      bodyOsc.frequency.setValueAtTime(baseHz, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(dipHz, now + 0.055);
      bodyOsc.frequency.exponentialRampToValueAtTime(peakHz, now + dur * 0.72);

      const formant = this.ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(isAbyss ? 220 : 380, now);
      formant.frequency.exponentialRampToValueAtTime(isAbyss ? 1950 : 2400, now + dur * 0.8);
      formant.Q.value = isAbyss ? 3.2 : 4.4;

      const bodyGain = this.ctx.createGain();
      const bodyPeak = Math.max(0.002, (isAbyss ? 0.28 : 0.24) * power);
      bodyGain.gain.setValueAtTime(0.0001, now);
      bodyGain.gain.linearRampToValueAtTime(bodyPeak, now + 0.014);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      bodyOsc.connect(formant);
      formant.connect(bodyGain);
      bodyGain.connect(outBus);
      bodyOsc.start(now);
      bodyOsc.stop(now + dur + 0.03);

      // Crystalline harmonic shimmer ping riding on top of the elastic snap
      const harmonicOsc = this.ctx.createOscillator();
      harmonicOsc.type = 'sine';
      harmonicOsc.frequency.setValueAtTime(isAbyss ? 330 : 528, now + 0.03);
      harmonicOsc.frequency.exponentialRampToValueAtTime(isAbyss ? 990 : 1320, now + dur * 0.85);
      const harmGain = this.ctx.createGain();
      harmGain.gain.setValueAtTime(0.0001, now + 0.03);
      harmGain.gain.linearRampToValueAtTime(Math.max(0.001, 0.14 * power), now + 0.055);
      harmGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      harmonicOsc.connect(harmGain);
      harmGain.connect(outBus);
      harmonicOsc.start(now + 0.03);
      harmonicOsc.stop(now + dur + 0.03);
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Pure Web Audio procedural hard-landing chassis crunch & low sub-thump scaled by `severity` [0..1].
   */
  playFallImpact(severity = 0.5): void {
    const outBus = this.getSfxOutputBus();
    if (this._muted || this._gameplaySfxMuted || !this.ctx || !outBus) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const sev = clampFinite(severity, 0.1, 1.0, 0.5);
    try {
      const thumpOsc = this.ctx.createOscillator();
      thumpOsc.type = 'sine';
      thumpOsc.frequency.setValueAtTime(118 + sev * 32, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(34, now + 0.22);

      const thumpGain = this.ctx.createGain();
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(0.32 * sev, now + 0.008);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      thumpOsc.connect(thumpGain);
      thumpGain.connect(outBus);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.26);

      // Metallic chassis crunch overtone
      const crunchOsc = this.ctx.createOscillator();
      crunchOsc.type = 'square';
      crunchOsc.frequency.setValueAtTime(240 + sev * 120, now);
      crunchOsc.frequency.exponentialRampToValueAtTime(86, now + 0.14);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(920 + sev * 640, now);
      lp.frequency.exponentialRampToValueAtTime(180, now + 0.14);

      const crunchGain = this.ctx.createGain();
      crunchGain.gain.setValueAtTime(0.0001, now);
      crunchGain.gain.linearRampToValueAtTime(0.11 * sev, now + 0.006);
      crunchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

      crunchOsc.connect(lp);
      lp.connect(crunchGain);
      crunchGain.connect(outBus);
      crunchOsc.start(now);
      crunchOsc.stop(now + 0.17);
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Drives a subtle distance-attenuated rift thermal warning hum when within 140m of a fault rift.
   */
  updateRiftHum(nearestRiftDist: number, active: boolean): void {
    const outBus = this.getSfxOutputBus();
    if (!this.ctx || !outBus) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const audible =
      active &&
      !this._muted &&
      !this._gameplaySfxMuted &&
      Number.isFinite(nearestRiftDist) &&
      nearestRiftDist < 140;

    if (!this.riftHumVoice) {
      if (!audible) return;
      try {
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 185;
        filter.Q.value = 2.6;

        const busGain = this.ctx.createGain();
        busGain.gain.value = 0.0;
        filter.connect(busGain);
        busGain.connect(outBus);

        const lowOsc = this.ctx.createOscillator();
        lowOsc.type = 'sine';
        lowOsc.frequency.value = 72;
        lowOsc.connect(filter);

        const shimmerOsc = this.ctx.createOscillator();
        shimmerOsc.type = 'triangle';
        shimmerOsc.frequency.value = 144.8;
        shimmerOsc.connect(filter);

        lowOsc.start();
        shimmerOsc.start();
        this.riftHumVoice = { lowOsc, shimmerOsc, filter, busGain };
      } catch {
        this.riftHumVoice = null;
        return;
      }
    }

    const voice = this.riftHumVoice;
    if (!audible) {
      if (this._gameplaySfxMuted) {
        hardZeroParam(voice.busGain.gain, now);
      } else {
        setParamSmooth(voice.busGain.gain, 0.0, now, 0.12);
      }
      return;
    }

    const prox = clampFinite(1.0 - nearestRiftDist / 140, 0, 1, 0);
    const gain = prox * prox * 0.042;
    setParamSmooth(voice.filter.frequency, 165 + prox * 210, now, 0.1);
    setParamSmooth(voice.lowOsc.frequency, 68 + prox * 20, now, 0.1);
    setParamSmooth(voice.shimmerOsc.frequency, 138 + prox * 48, now, 0.1);
    setParamSmooth(voice.busGain.gain, gain, now, 0.12);
  }

  private getOrCreateNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.sharedNoiseBuffer) {
      this.sharedNoiseBuffer = createAirNoiseBuffer(this.ctx);
    }
    return this.sharedNoiseBuffer;
  }

  private getReadySfxBus(): { ctx: AudioContext; outBus: GainNode; now: number } | null {
    if (this._muted || this._gameplaySfxMuted || !this.ctx) return null;
    const outBus = this.getSfxOutputBus();
    if (!outBus) return null;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return null;
    return { ctx: this.ctx, outBus, now };
  }

  private scheduleToneVoice(ctx: AudioContext, dest: AudioNode, spec: ToneVoiceSpec): void {
    const startFreq = clampFinite(spec.startFreq, 20, MAX_CEILING_FREQ_HZ, 440);
    const endFreq = clampFinite(spec.endFreq ?? startFreq, 20, MAX_CEILING_FREQ_HZ, startFreq);
    const dur = Math.max(0.015, spec.duration);
    const attack = clampFinite(spec.attack, 0.002, dur * 0.5, 0.008);
    const peak = clampFinite(spec.peakGain, 0.0005, 0.6, 0.12);
    const t0 = spec.startTime;

    const osc = ctx.createOscillator();
    osc.type = spec.wave;
    osc.frequency.setValueAtTime(startFreq, t0);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    if (spec.filter) {
      const flt = ctx.createBiquadFilter();
      const fStart = clampFinite(spec.filter.startFreq, 40, MAX_CEILING_FREQ_HZ, 1200);
      const fEnd = clampFinite(spec.filter.endFreq ?? fStart, 40, MAX_CEILING_FREQ_HZ, fStart);
      flt.type = spec.filter.type;
      flt.frequency.setValueAtTime(fStart, t0);
      if (fEnd !== fStart) {
        flt.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
      }
      if (spec.filter.q !== undefined) {
        flt.Q.value = clampFinite(spec.filter.q, 0.5, 12, 1.5);
      }
      osc.connect(flt);
      flt.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + dur + 0.025);
  }

  private scheduleNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    duration: number,
    peakGain: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
  ): void {
    const buffer = this.getOrCreateNoiseBuffer();
    if (!buffer || typeof ctx.createBufferSource !== 'function') return;

    const dur = Math.max(0.02, duration);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = false;

    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(clampFinite(startFreq, 40, MAX_CEILING_FREQ_HZ, 400), startTime);
    flt.frequency.exponentialRampToValueAtTime(
      clampFinite(endFreq, 40, MAX_CEILING_FREQ_HZ, 120),
      startTime + dur,
    );
    flt.Q.value = clampFinite(q, 0.5, 10, 1.5);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(clampFinite(peakGain, 0.001, 0.5, 0.14), startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    src.connect(flt);
    flt.connect(env);
    env.connect(dest);
    src.start(startTime);
    src.stop(startTime + dur + 0.025);
  }

  /**
   * Drives the continuous Hover-Prism crystalline Beam Cutter voice (lazily allocated on first
   * audible ignition): twin detuned sine/triangle laser hum (~520 Hz & ~780 Hz) plus bandpass
   * burn/sizzle noise while `hittingTarget` is true, shifting subtly upward with `mirrorBounces`.
   * Smooth 40ms fade-in on ignition, crisp 80ms decay on release, and hard-zeroed when muted.
   */
  updateBeamCutterAudio(
    active: boolean,
    hittingTarget: boolean,
    mirrorBounces: number,
    _dt = 1 / 60,
  ): void {
    const outBus = this.getSfxOutputBus();
    if (!this.ctx || !outBus) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    if (this._gameplaySfxMuted) {
      if (this.beamCutterVoice) {
        hardZeroParam(this.beamCutterVoice.busGain.gain, now);
        hardZeroParam(this.beamCutterVoice.sizzleGain.gain, now);
      }
      return;
    }

    const audible = active && !this._muted;
    if (!this.beamCutterVoice) {
      if (!audible) return;
      try {
        const beamFilter = this.ctx.createBiquadFilter();
        beamFilter.type = 'lowpass';
        beamFilter.frequency.value = 2400;
        beamFilter.Q.value = 1.2;

        const busGain = this.ctx.createGain();
        busGain.gain.value = 0.0;
        beamFilter.connect(busGain);
        busGain.connect(outBus);

        const coreOsc = this.ctx.createOscillator();
        coreOsc.type = 'sine';
        coreOsc.frequency.value = 520;
        const coreGain = this.ctx.createGain();
        coreGain.gain.value = 0.36;
        coreOsc.connect(coreGain);
        coreGain.connect(beamFilter);

        const harmonicOsc = this.ctx.createOscillator();
        harmonicOsc.type = 'triangle';
        harmonicOsc.frequency.value = 780;
        harmonicOsc.detune.value = 7;
        const harmonicGain = this.ctx.createGain();
        harmonicGain.gain.value = 0.22;
        harmonicOsc.connect(harmonicGain);
        harmonicGain.connect(beamFilter);

        const sizzleFilter = this.ctx.createBiquadFilter();
        sizzleFilter.type = 'bandpass';
        sizzleFilter.frequency.value = 1850;
        sizzleFilter.Q.value = 3.2;

        const sizzleGain = this.ctx.createGain();
        sizzleGain.gain.value = 0.0;
        sizzleFilter.connect(sizzleGain);
        sizzleGain.connect(busGain);

        let noiseSource: AudioBufferSourceNode | null = null;
        const noiseBuffer = this.getOrCreateNoiseBuffer();
        if (noiseBuffer && typeof this.ctx.createBufferSource === 'function') {
          noiseSource = this.ctx.createBufferSource();
          noiseSource.buffer = noiseBuffer;
          noiseSource.loop = true;
          noiseSource.connect(sizzleFilter);
          noiseSource.start();
        }

        coreOsc.start();
        harmonicOsc.start();

        this.beamCutterVoice = {
          coreOsc,
          harmonicOsc,
          noiseSource,
          sizzleFilter,
          sizzleGain,
          beamFilter,
          busGain,
        };
      } catch {
        this.beamCutterVoice = null;
        return;
      }
    }

    const voice = this.beamCutterVoice;
    if (!audible) {
      setParamSmooth(voice.busGain.gain, 0.0, now, 0.08);
      setParamSmooth(voice.sizzleGain.gain, 0.0, now, 0.04);
      return;
    }

    const bounces = clampFinite(mirrorBounces, 0, 8, 0);
    const bounceLift = 1 + bounces * 0.065;
    const contactLift = hittingTarget ? 1.035 : 1.0;
    const coreHz = clampFinite(520 * bounceLift * contactLift, 480, 1100, 520);
    const harmHz = clampFinite(780 * bounceLift * contactLift, 720, 1680, 780);
    const filterHz = clampFinite(
      2200 + bounces * 220 + (hittingTarget ? 550 : 0),
      1600,
      MAX_CEILING_FREQ_HZ,
      2200,
    );
    const sizzleFreq = clampFinite(1800 + bounces * 260, 1500, 3200, 1800);
    const sizzleLevel = hittingTarget
      ? clampFinite(0.24 + bounces * 0.03, 0.16, 0.38, 0.24)
      : 0.0;
    const busLevel = clampFinite(
      0.34 + bounces * 0.02 + (hittingTarget ? 0.05 : 0),
      0.24,
      0.48,
      0.34,
    );

    setParamSmooth(voice.coreOsc.frequency, coreHz, now, 0.03);
    setParamSmooth(voice.harmonicOsc.frequency, harmHz, now, 0.03);
    setParamSmooth(voice.beamFilter.frequency, filterHz, now, 0.04);
    setParamSmooth(voice.sizzleFilter.frequency, sizzleFreq, now, 0.04);
    setParamSmooth(voice.sizzleGain.gain, sizzleLevel, now, hittingTarget ? 0.025 : 0.05);
    setParamSmooth(voice.busGain.gain, busLevel, now, 0.04);
  }

  /**
   * Dedicated Siege Monolith seismic cannon discharge: deep sub-bass drop (130 -> 34 Hz),
   * lowpass sawtooth plasma shockwave crack, and filtered sub-rumble over 0.65s.
   */
  playSeismicBoom(overclocked = false): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, outBus, now } = ready;

    try {
      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sine',
        startTime: now,
        startFreq: 130,
        endFreq: 34,
        attack: 0.01,
        duration: 0.65,
        peakGain: overclocked ? 0.44 : 0.38,
      });

      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sawtooth',
        startTime: now,
        startFreq: 340,
        endFreq: 68,
        attack: 0.006,
        duration: 0.3,
        peakGain: overclocked ? 0.3 : 0.25,
        filter: { type: 'lowpass', startFreq: 1600, endFreq: 220, q: 2.2 },
      });

      this.scheduleNoiseBurst(
        ctx,
        outBus,
        now,
        0.65,
        overclocked ? 0.3 : 0.24,
        'lowpass',
        320,
        65,
        1.8,
      );

      if (overclocked) {
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'sine',
          startTime: now + 0.14,
          startFreq: 108,
          endFreq: 28,
          attack: 0.014,
          duration: 0.5,
          peakGain: 0.26,
        });
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Dedicated faction-distinct Tier 3 (`delta_wing`) salvo launch:
   * - `reclaimers` (Slag Gunship): heavy triple-staggered rocket-pod salvo (deep sub thump + lowpass saw roar + 3x noise whooshes)
   * - `weavers` (Zephyr Kite / default): crisp multi-dart prism rip + airy high-speed wind-shear hiss
   * - `architects` (Orthogon Hawk): electromagnetic rail-pod salvo (capacitor snap + square/saw rail discharges + metallic crack)
   * - `archivists` (Solaris Seraph): resonant golden harmonic salvo (warm bell-thump + fifth-interval sweeps + shimmering tail)
   * Scales pitch cleanly with active target `lockCount` while keeping every fundamental unfiltered by high bandpass cutoffs.
   */
  playSalvoBurst(lockCount = 1, factionId?: FactionId): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, outBus, now } = ready;

    const locks = clampFinite(lockCount, 1, 6, 1);
    const profile = SALVO_AUDIO_PROFILES[factionId ?? 'weavers'] ?? SALVO_AUDIO_PROFILES.weavers;
    const pitchScale = 1 + (locks - 1) * profile.pitchStep;

    try {
      // Layer 1: Low-end ignition thump / capacitor snap (full fundamental energy)
      this.scheduleToneVoice(ctx, outBus, {
        wave: profile.punchWave,
        startTime: now,
        startFreq: profile.punchStartHz * pitchScale,
        endFreq: profile.punchEndHz * (1 + (locks - 1) * 0.015),
        attack: 0.004,
        duration: profile.punchDuration,
        peakGain: profile.punchGain,
        filter:
          profile.punchLowpassStartHz !== undefined
            ? {
                type: 'lowpass',
                startFreq: profile.punchLowpassStartHz,
                endFreq: profile.punchLowpassEndHz ?? profile.punchLowpassStartHz,
                q: 1.2,
              }
            : undefined,
      });

      // Layer 2: Triple-staggered pod / dart / rail / harmonic voices through lowpass (never starving fundamental)
      for (let i = 0; i < 3; i++) {
        const startAt = now + i * profile.staggerSec;
        const startHz = Math.min(MAX_CEILING_FREQ_HZ, profile.podStartHz[i]! * pitchScale);
        const endHz = Math.min(MAX_CEILING_FREQ_HZ, profile.podEndHz[i]! * pitchScale);
        this.scheduleToneVoice(ctx, outBus, {
          wave: profile.podWaves[i]!,
          startTime: startAt,
          startFreq: startHz,
          endFreq: endHz,
          attack: 0.005,
          duration: profile.podDuration,
          peakGain: profile.podGain,
          filter: {
            type: 'lowpass',
            startFreq: profile.podLowpassStartHz,
            endFreq: profile.podLowpassEndHz,
            q: profile.podLowpassQ,
          },
        });

        if (profile.noisePerPod) {
          this.scheduleNoiseBurst(
            ctx,
            outBus,
            startAt + profile.noiseDelaySec,
            profile.noiseDuration,
            profile.noiseGain,
            'bandpass',
            Math.min(MAX_CEILING_FREQ_HZ, profile.noiseStartHz + i * 110),
            profile.noiseEndHz,
            profile.noiseQ,
          );
        }
      }

      // Layer 3: Filtered noise shear / crack / shimmer tail for non-per-pod profiles
      if (!profile.noisePerPod) {
        this.scheduleNoiseBurst(
          ctx,
          outBus,
          now + profile.noiseDelaySec,
          profile.noiseDuration,
          profile.noiseGain,
          'bandpass',
          profile.noiseStartHz,
          profile.noiseEndHz,
          profile.noiseQ,
        );
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Dedicated punchy Web Audio synthesis for all 16 `[Q]` signature faction vehicle abilities
   * (routed strictly through `gameplaySfxGateGain`, zero bandpass-above-fundamental starvation).
   */
  playVehicleAbility(kind: VehicleAbilityKind): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, outBus, now } = ready;
    const profile = ABILITY_AUDIO_PROFILES[kind];
    if (!profile) return;

    try {
      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sine',
        startTime: now,
        startFreq: profile.subStartHz,
        endFreq: profile.subEndHz,
        attack: 0.005,
        duration: profile.subDur,
        peakGain: profile.subGain,
      });

      for (const [delay, startHz, endHz, dur] of profile.tones) {
        this.scheduleToneVoice(ctx, outBus, {
          wave: profile.toneWave,
          startTime: now + delay,
          startFreq: startHz,
          endFreq: endHz,
          attack: 0.005,
          duration: dur,
          peakGain: profile.toneGain,
          filter: {
            type: 'lowpass',
            startFreq: profile.lpStartHz,
            endFreq: profile.lpEndHz,
            q: 1.5,
          },
        });
      }

      if (profile.noise) {
        const [delay, dur, gain, startHz, endHz, q] = profile.noise;
        this.scheduleNoiseBurst(ctx, outBus, now + delay, dur, gain, 'bandpass', startHz, endHz, q);
      }
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Dedicated crisp electronic hit-confirmation cue:
   * - `'normal'`: tight 1180 -> 1480 Hz 45ms hit-tick
   * - `'crit'`: shimmering dual-tone 1320 + 1980 Hz 85ms resonance ping
   * - `'kill'`: punchy descending-then-ascending confirmation chord (880 -> 1320 -> 1760 Hz, 160ms)
   * - `'armor'`: metallic dull deflection clink (420 -> 280 Hz, 75ms)
   */
  playHitConfirm(kind: HitConfirmKind = 'normal'): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, outBus, now } = ready;

    try {
      if (kind === 'crit') {
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'sine',
          startTime: now,
          startFreq: 1320,
          endFreq: 1360,
          attack: 0.004,
          duration: 0.085,
          peakGain: 0.26,
        });
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'sine',
          startTime: now,
          startFreq: 1980,
          endFreq: 2040,
          attack: 0.004,
          duration: 0.085,
          peakGain: 0.19,
        });
        return;
      }

      if (kind === 'kill') {
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'triangle',
          startTime: now,
          startFreq: 260,
          endFreq: 110,
          attack: 0.005,
          duration: 0.09,
          peakGain: 0.25,
        });
        const chord = [880, 1320, 1760] as const;
        for (let i = 0; i < chord.length; i++) {
          this.scheduleToneVoice(ctx, outBus, {
            wave: 'sine',
            startTime: now + i * 0.032,
            startFreq: chord[i]!,
            attack: 0.005,
            duration: 0.16 - i * 0.025,
            peakGain: i === 2 ? 0.25 : 0.2,
          });
        }
        return;
      }

      if (kind === 'armor') {
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'triangle',
          startTime: now,
          startFreq: 420,
          endFreq: 280,
          attack: 0.004,
          duration: 0.08,
          peakGain: 0.25,
          filter: { type: 'lowpass', startFreq: 960, endFreq: 380, q: 1.8 },
        });
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'sine',
          startTime: now,
          startFreq: 615,
          endFreq: 490,
          attack: 0.003,
          duration: 0.06,
          peakGain: 0.14,
        });
        return;
      }

      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sine',
        startTime: now,
        startFreq: 1180,
        endFreq: 1480,
        attack: 0.004,
        duration: 0.048,
        peakGain: 0.24,
      });
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  /**
   * Dramatic Tron de-resolution power-down synth for Rogue permadeath / hull collapse:
   * descending harmonic cascade (640 -> 55 Hz over 1.1s), crystalline shatter shimmer,
   * and deep sub-bass power-off thud.
   */
  playPermadeathDerez(): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, outBus, now } = ready;

    try {
      this.scheduleToneVoice(ctx, outBus, {
        wave: 'triangle',
        startTime: now,
        startFreq: 640,
        endFreq: 55,
        attack: 0.015,
        duration: 1.1,
        peakGain: 0.28,
        filter: { type: 'lowpass', startFreq: 2400, endFreq: 160, q: 2.4 },
      });

      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sine',
        startTime: now,
        startFreq: 960,
        endFreq: 82.5,
        attack: 0.02,
        duration: 0.95,
        peakGain: 0.14,
      });

      const shatterPartials: ReadonlyArray<readonly [number, number]> = [
        [0.02, 2180],
        [0.09, 2640],
        [0.17, 1760],
      ];
      for (const [offset, hz] of shatterPartials) {
        this.scheduleToneVoice(ctx, outBus, {
          wave: 'sine',
          startTime: now + offset,
          startFreq: hz,
          endFreq: hz * 0.72,
          attack: 0.006,
          duration: 0.36,
          peakGain: 0.09,
        });
      }

      this.scheduleNoiseBurst(ctx, outBus, now + 0.02, 0.48, 0.12, 'bandpass', 2800, 640, 3.4);

      this.scheduleToneVoice(ctx, outBus, {
        wave: 'sine',
        startTime: now + 0.22,
        startFreq: 98,
        endFreq: 28,
        attack: 0.015,
        duration: 0.75,
        peakGain: 0.34,
      });
    } catch {
      // Never throw on Web Audio synthesis errors.
    }
  }

  private computeMusicDeckVolume(deckGain: number): number {
    if (this._muted || !this._musicEnabled) return 0;
    return clampFinite(
      this.targetAmbientVolume * this.masterVolumeLevel * this.musicVolumeLevel * deckGain,
      0,
      1,
      0,
    );
  }

  /**
   * Advances the 5-track adaptive streaming soundtrack crossfader (~1.8s fade out / fade in),
   * switching seamlessly between Title Screen, Biomes, Expanses, Match Modes, and Combat.
   */
  updateMusic(dt: number, ctx?: Partial<MusicContext>): void {
    if (ctx) {
      this.musicContext = {
        onTitleScreen: ctx.onTitleScreen ?? this.musicContext.onTitleScreen,
        biomeId: ctx.biomeId ?? this.musicContext.biomeId,
        zoneKind: ctx.zoneKind ?? this.musicContext.zoneKind,
        matchMode: ctx.matchMode ?? this.musicContext.matchMode,
        inCombat: ctx.inCombat ?? this.musicContext.inCombat,
      };
    }

    const desired = this.resolveDesiredMusicTrack();
    this.activeMusicTrack = desired;

    const musicSilent = this._muted || !this._musicEnabled;
    if (this.unlocked && !musicSilent) {
      const targetDeck = this.getOrCreateMusicDeck(desired);
      if (targetDeck) {
        this.tryPlayDeck(targetDeck, false);
      }
    }

    const safeDt = clampFinite(dt, 0, 0.1, 1 / 60);
    const step = safeDt / MUSIC_CROSSFADE_DURATION_SEC;

    for (const deck of this.musicDecks.values()) {
      const shouldPlay = deck.id === desired && this.unlocked && !musicSilent;
      if (shouldPlay) {
        if (deck.playing) {
          deck.gain = Math.min(1, deck.gain + step);
        }
      } else {
        deck.gain = Math.max(0, deck.gain - step);
        if (deck.gain <= 0.0005) {
          deck.gain = 0;
          if (deck.playing) {
            try {
              deck.el.pause();
            } catch {
              // Ignore pause errors cleanly.
            }
            deck.playing = false;
          }
        }
      }
      deck.el.muted = musicSilent;
      deck.el.volume = this.computeMusicDeckVolume(deck.gain);
    }
  }

  getMusicThemeMode(): MusicThemeMode {
    return this.musicThemeMode;
  }

  setMusicThemeMode(mode: MusicThemeMode): void {
    const valid: MusicThemeMode = isMusicThemeMode(mode) ? mode : 'auto';
    this.musicThemeMode = valid;
    const desired = this.resolveDesiredMusicTrack();
    this.activeMusicTrack = desired;
    if (this.unlocked && !this._muted && this._musicEnabled) {
      const deck = this.getOrCreateMusicDeck(desired);
      if (deck) {
        this.tryPlayDeck(deck, true);
      }
    }
    this.applyVolumeState();
  }

  getActiveMusicTrack(): MusicTrackId {
    return this.activeMusicTrack;
  }

  getActiveMusicTrackMeta(): MusicTrackMeta {
    return getMusicTrackMeta(this.activeMusicTrack);
  }

  cycleMusicTheme(): MusicThemeMode {
    const idx = MUSIC_THEME_CYCLE_ORDER.indexOf(this.musicThemeMode);
    const next = MUSIC_THEME_CYCLE_ORDER[(idx + 1) % MUSIC_THEME_CYCLE_ORDER.length] ?? 'auto';
    this.setMusicThemeMode(next);
    return next;
  }

  /**
   * Updates the 4-form pure Web Audio Tron voice bank
   * from live vehicle speed, altitude, boost intensity, and active morph form.
   */
  updateVehicleHum(state: VehicleHumState, _dt = 1 / 60): void {
    if (!this.ctx || !this.humVoice) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    const voice = this.humVoice;
    if (!state.active || this._muted || !this._engineHumEnabled || this._gameplaySfxMuted) {
      if (this._gameplaySfxMuted) {
        hardZeroParam(voice.busGain.gain, now);
      } else {
        setParamSmooth(voice.busGain.gain, 0.0, now, 0.08);
      }
      return;
    }

    const p = computeFormAudioProfile(state);

    // Smooth 0.14s crossfade between the 4 distinct form voice buses
    setParamSmooth(voice.cycleBusGain.gain, p.cycleMix, now, FORM_CROSSFADE_TC);
    setParamSmooth(voice.prismBusGain.gain, p.prismMix, now, FORM_CROSSFADE_TC);
    setParamSmooth(voice.deltaBusGain.gain, p.deltaMix, now, FORM_CROSSFADE_TC);
    setParamSmooth(voice.siegeBusGain.gain, p.siegeMix, now, FORM_CROSSFADE_TC);

    // Voice 1: Vector Cycle (Liquid-Glass Electric Turbine + Sub-Glow + Ionized Air Whoosh)
    setParamSmooth(voice.cycleTurbineOsc.frequency, p.cycleTurbineFreq, now, 0.055);
    setParamSmooth(voice.cycleTurbineGain.gain, p.cycleTurbineGain, now, 0.07);
    setParamSmooth(voice.cycleOctaveOsc.frequency, p.cycleOctaveFreq, now, 0.055);
    setParamSmooth(voice.cycleOctaveGain.gain, p.cycleOctaveGain, now, 0.07);
    setParamSmooth(voice.cycleSubOsc.frequency, p.cycleSubFreq, now, 0.06);
    setParamSmooth(voice.cycleSubGain.gain, p.cycleSubGain, now, 0.07);
    setParamSmooth(voice.cycleAirFilter.frequency, p.cycleAirFilterFreq, now, 0.065);
    setParamSmooth(voice.cycleAirFilter.Q, p.cycleAirFilterQ, now, 0.08);
    setParamSmooth(voice.cycleAirGain.gain, p.cycleAirGain, now, 0.07);

    // Voice 2: Hover-Prism (Ethereal Crystalline Levitation Chord + Shimmer LFO)
    setParamSmooth(voice.prismOsc1.frequency, p.prismNote1Freq, now, 0.09);
    setParamSmooth(voice.prismOsc2.frequency, p.prismNote2Freq, now, 0.09);
    setParamSmooth(voice.prismOsc3.frequency, p.prismNote3Freq, now, 0.09);
    setParamSmooth(voice.prismOsc4.frequency, p.prismNote4Freq, now, 0.09);
    setParamSmooth(voice.prismLfoOsc.frequency, p.prismLfoRate, now, 0.09);
    setParamSmooth(voice.prismLfoDepthGain.gain, p.prismLfoDepth, now, 0.09);
    setParamSmooth(voice.prismShimmerGain.gain, p.prismShimmerBase, now, 0.09);

    // Voice 3: Delta Wing (Aerodynamic Jet-Wind Rush + Afterburner + High Whistle)
    setParamSmooth(voice.deltaWindFilter.frequency, p.deltaWindFilterFreq, now, 0.065);
    setParamSmooth(voice.deltaWindFilter.Q, p.deltaWindFilterQ, now, 0.08);
    setParamSmooth(voice.deltaWindGain.gain, p.deltaWindGain, now, 0.07);
    setParamSmooth(voice.deltaAfterburnerFilter.frequency, p.deltaAfterburnerFilterFreq, now, 0.065);
    setParamSmooth(voice.deltaAfterburnerGain.gain, p.deltaAfterburnerGain, now, 0.07);
    setParamSmooth(voice.deltaWhistleOsc.frequency, p.deltaWhistleFreq, now, 0.055);
    setParamSmooth(voice.deltaWhistleGain.gain, p.deltaWhistleGain, now, 0.07);
    setParamSmooth(voice.deltaWhistleHarmOsc.frequency, p.deltaWhistleHarmFreq, now, 0.055);
    setParamSmooth(voice.deltaWhistleHarmGain.gain, p.deltaWhistleHarmGain, now, 0.07);

    // Voice 4: Siege Monolith (Slow-Beating Anti-Gravity Sub-Bass + Cavern Formant)
    setParamSmooth(voice.siegeSubAOsc.frequency, p.siegeSubAFreq, now, 0.09);
    setParamSmooth(voice.siegeSubAGain.gain, p.siegeSubGain, now, 0.08);
    setParamSmooth(voice.siegeSubBOsc.frequency, p.siegeSubBFreq, now, 0.09);
    setParamSmooth(voice.siegeSubBGain.gain, p.siegeSubGain, now, 0.08);
    setParamSmooth(voice.siegeFormantOsc.frequency, p.siegeFormantFreq, now, 0.08);
    setParamSmooth(voice.siegeFormantFilter.frequency, p.siegeFormantFreq, now, 0.08);
    setParamSmooth(voice.siegeFormantFilter.Q, p.siegeFormantQ, now, 0.08);
    setParamSmooth(voice.siegeFormantGain.gain, p.siegeFormantGain, now, 0.08);

    // Shared output ceiling & bus level
    setParamSmooth(voice.ceilingFilter.frequency, p.ceilingFreq, now, 0.07);
    setParamSmooth(voice.busGain.gain, p.masterHumGain, now, 0.07);
  }

  setMasterVolume(volume: number): void {
    this.masterVolumeLevel = clampFinite(volume, 0, 1, this.masterVolumeLevel);
    this.applyVolumeState();
  }

  getMusicVolume(): number {
    return this.musicVolumeLevel;
  }

  setMusicVolume(level: number): void {
    this.musicVolumeLevel = clampFinite(level, 0, 1, this.musicVolumeLevel);
    this.applyVolumeState();
  }

  getSfxVolume(): number {
    return this.sfxVolumeLevel;
  }

  setSfxVolume(level: number): void {
    this.sfxVolumeLevel = clampFinite(level, 0, 1, this.sfxVolumeLevel);
    this.applyVolumeState();
  }

  setMusicEnabled(enabled: boolean): void {
    this._musicEnabled = enabled;
    if (enabled && this.unlocked && !this._muted) {
      const deck = this.getOrCreateMusicDeck(this.resolveDesiredMusicTrack());
      if (deck) {
        this.tryPlayDeck(deck, true);
      }
    }
    this.applyVolumeState();
  }

  /** Alias for `setMusicEnabled` keeping ambient soundtrack API backwards-compatible. */
  setAmbientEnabled(enabled: boolean): void {
    this.setMusicEnabled(enabled);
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
    if (this.ctx && this.sfxMasterGain) {
      if (this._gameplaySfxMuted) {
        hardZeroParam(this.sfxMasterGain.gain, this.ctx.currentTime);
      } else {
        setParamSmooth(this.sfxMasterGain.gain, this.sfxVolumeLevel, this.ctx.currentTime, 0.03);
      }
    }
    if (this.ctx && this.gameplaySfxGateGain) {
      if (this._gameplaySfxMuted) {
        hardZeroParam(this.gameplaySfxGateGain.gain, this.ctx.currentTime);
      } else {
        setParamSmooth(this.gameplaySfxGateGain.gain, 1.0, this.ctx.currentTime, 0.02);
      }
    }
    const musicSilent = this._muted || !this._musicEnabled;
    for (const deck of this.musicDecks.values()) {
      deck.el.muted = musicSilent;
      deck.el.volume = this.computeMusicDeckVolume(deck.gain);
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
    for (const deck of this.musicDecks.values()) {
      try {
        deck.el.pause();
        deck.el.src = '';
      } catch {
        // Ignore cleanup errors
      }
    }
    this.musicDecks.clear();
    const stoppables: Array<{ stop(): void; disconnect(): void }> = [];
    if (this.humVoice) {
      stoppables.push(...this.humVoice.allOscs);
      if (this.humVoice.noiseSource) {
        stoppables.push(this.humVoice.noiseSource);
      }
      this.humVoice = null;
    }
    if (this.riftHumVoice) {
      stoppables.push(this.riftHumVoice.lowOsc, this.riftHumVoice.shimmerOsc);
      this.riftHumVoice = null;
    }
    if (this.beamCutterVoice) {
      stoppables.push(this.beamCutterVoice.coreOsc, this.beamCutterVoice.harmonicOsc);
      if (this.beamCutterVoice.noiseSource) {
        stoppables.push(this.beamCutterVoice.noiseSource);
      }
      this.beamCutterVoice = null;
    }
    for (const node of stoppables) {
      try {
        node.stop();
      } catch {
        // Ignore
      }
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxMasterGain = null;
    this.gameplaySfxGateGain = null;
    this.sharedNoiseBuffer = null;
    this.sfxBuffers.clear();
    this.rawSfxBytes.clear();
  }
}
