import { afterEach, describe, expect, it } from 'vitest';
import {
  AudioEngine,
  MUSIC_THEME_CYCLE_ORDER,
  MUSIC_TRACKS,
  computeFormAudioProfile,
  computeLightCycleSynthParams,
  resolveAutoMusicTrack,
  type MusicTrackId,
} from '../src/audio/audioEngine.ts';
import type { PlayerFormId } from '../src/player/types.ts';
import type { FactionId } from '../src/factions/factionSystem.ts';
import { FACTION_VEHICLES, type VehicleAbilityKind } from '../src/factions/factionVehicles.ts';

interface RampCall {
  value: number;
  startTime: number;
  timeConstant: number;
}

class MockAudioParam {
  value = 0;
  initialSetValue: number | null = null;
  maxLinearRamp = 0;
  readonly ramps: RampCall[] = [];

  setTargetAtTime(value: number, startTime: number, timeConstant: number): void {
    if (!Number.isFinite(value) || !Number.isFinite(startTime) || !Number.isFinite(timeConstant)) {
      throw new TypeError('Non-finite AudioParam target');
    }
    this.ramps.push({ value, startTime, timeConstant });
    this.value = value;
  }

  setValueAtTime(value: number, _startTime: number): void {
    if (!Number.isFinite(value)) throw new TypeError('Non-finite AudioParam value');
    if (this.initialSetValue === null) {
      this.initialSetValue = value;
    }
    this.value = value;
  }

  linearRampToValueAtTime(value: number, _endTime: number): void {
    if (!Number.isFinite(value)) throw new TypeError('Non-finite AudioParam value');
    if (value > this.maxLinearRamp) {
      this.maxLinearRamp = value;
    }
    this.value = value;
  }

  cancelScheduledValues(_cancelTime: number): void {
    // Recorded for hard-zero verification; no-op on ramp history.
  }

  exponentialRampToValueAtTime(value: number, _endTime: number): void {
    if (!Number.isFinite(value)) throw new TypeError('Non-finite AudioParam value');
    this.value = value;
  }
}

class MockAudioNode {
  readonly connections: unknown[] = [];
  disconnected = false;

  connect(dest: unknown): unknown {
    this.connections.push(dest);
    return dest;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockAudioNode {
  readonly gain = new MockAudioParam();
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam();
  readonly Q = new MockAudioParam();
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam();
  readonly detune = new MockAudioParam();
  started = false;
  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class MockAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(index: number): Float32Array {
    return this.channels[index]!;
  }
}

class MockBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new MockAudioParam();
  started = false;
  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class MockAudioContext {
  currentTime = 1.25;
  sampleRate = 44100;
  state: AudioContextState = 'running';
  closed = false;
  readonly destination = new MockAudioNode();
  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockBufferSourceNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly gains: MockGainNode[] = [];

  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    return new MockAudioBuffer(channels, length, sampleRate);
  }

  createBufferSource(): MockBufferSourceNode {
    const src = new MockBufferSourceNode();
    this.bufferSources.push(src);
    return src;
  }

  createOscillator(): MockOscillatorNode {
    const osc = new MockOscillatorNode();
    this.oscillators.push(osc);
    return osc;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const filter = new MockBiquadFilterNode();
    this.filters.push(filter);
    return filter;
  }

  createGain(): MockGainNode {
    const gain = new MockGainNode();
    this.gains.push(gain);
    return gain;
  }

  async resume(): Promise<void> {
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.closed = true;
    this.state = 'closed';
  }
}

describe('computeFormAudioProfile (4-Form Pure Web Audio Tron Voices)', () => {
  it('activates exclusively the selected form voice mix (1.0) and mutes the other 3 (0.0)', () => {
    const forms: readonly PlayerFormId[] = ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'];
    for (const formId of forms) {
      const p = computeFormAudioProfile({
        speed: 35,
        maxSpeed: 56,
        boosting: false,
        grounded: formId === 'cycle' || formId === 'siege_monolith',
        active: true,
        formId,
        altitude: formId === 'delta_wing' ? 35 : 0,
      });

      expect(p.cycleMix).toBe(formId === 'cycle' ? 1 : 0);
      expect(p.prismMix).toBe(formId === 'hover_prism' ? 1 : 0);
      expect(p.deltaMix).toBe(formId === 'delta_wing' ? 1 : 0);
      expect(p.siegeMix).toBe(formId === 'siege_monolith' ? 1 : 0);
      expect(p.cycleMix + p.prismMix + p.deltaMix + p.siegeMix).toBe(1);
    }
  });

  it('produces 4 unmistakably distinct acoustic signatures across idle, cruise, boost, and altitude', () => {
    // 1. Vector Cycle: liquid-glass turbine (220 -> 520 -> 780 Hz) + 2x octave + clean sub + ionized air whoosh
    const cycleIdle = computeFormAudioProfile({
      speed: 0,
      maxSpeed: 50,
      boosting: false,
      grounded: true,
      active: true,
      formId: 'cycle',
    });
    const cycleCruise = computeFormAudioProfile({
      speed: 50,
      maxSpeed: 50,
      boosting: false,
      grounded: true,
      active: true,
      formId: 'cycle',
    });
    const cycleBoost = computeFormAudioProfile({
      speed: 82,
      maxSpeed: 82,
      boosting: true,
      grounded: true,
      active: true,
      formId: 'cycle',
    });

    expect(cycleIdle.cycleTurbineFreq).toBeCloseTo(220, 1);
    expect(cycleCruise.cycleTurbineFreq).toBeCloseTo(520, 1);
    expect(cycleBoost.cycleTurbineFreq).toBeCloseTo(780, 1);
    expect(cycleCruise.cycleOctaveFreq).toBeCloseTo(cycleCruise.cycleTurbineFreq * 2.0, 4);
    expect(cycleIdle.cycleSubFreq).toBeCloseTo(82, 1);
    expect(cycleBoost.cycleSubFreq).toBeCloseTo(118, 1);
    expect(cycleIdle.cycleAirFilterFreq).toBeCloseTo(900, 1);
    expect(cycleBoost.cycleAirFilterFreq).toBeCloseTo(2600, 1);
    expect(cycleIdle.cycleAirFilterQ).toBeCloseTo(3.0, 4);

    // 2. Hover-Prism: ethereal crystalline Cmaj9 chord (+0..+8% drift max, zero engine rev!) + LFO shimmer
    const prismIdle = computeFormAudioProfile({
      speed: 0,
      maxSpeed: 40,
      boosting: false,
      grounded: false,
      active: true,
      formId: 'hover_prism',
      altitude: 0,
    });
    const prismHighBoost = computeFormAudioProfile({
      speed: 40,
      maxSpeed: 40,
      boosting: true,
      grounded: false,
      active: true,
      formId: 'hover_prism',
      altitude: 80,
    });

    expect(prismIdle.prismNote1Freq).toBeCloseTo(261.6, 1);
    expect(prismIdle.prismNote2Freq).toBeCloseTo(392.0, 1);
    expect(prismIdle.prismNote3Freq).toBeCloseTo(587.3, 1);
    expect(prismIdle.prismNote4Freq).toBeCloseTo(987.8, 1);
    // Strict <= +8% crystalline drift — never revs like an engine
    expect(prismHighBoost.prismNote1Freq / prismIdle.prismNote1Freq).toBeGreaterThan(1.0);
    expect(prismHighBoost.prismNote1Freq / prismIdle.prismNote1Freq).toBeLessThanOrEqual(1.0801);
    expect(prismIdle.prismLfoRate).toBeCloseTo(0.8, 1);
    expect(prismHighBoost.prismLfoRate).toBeGreaterThanOrEqual(3.0);

    // 3. Delta Wing: aerodynamic jet-wind sweep + afterburner surge + high-altitude whistle pair
    const deltaIdle = computeFormAudioProfile({
      speed: 0,
      maxSpeed: 72,
      boosting: false,
      grounded: false,
      active: true,
      formId: 'delta_wing',
      altitude: 0,
    });
    const deltaAfterburner = computeFormAudioProfile({
      speed: 72,
      maxSpeed: 72,
      boosting: true,
      grounded: false,
      active: true,
      formId: 'delta_wing',
      altitude: 60,
    });

    expect(deltaIdle.deltaWindFilterFreq).toBeCloseTo(420, 1);
    expect(deltaAfterburner.deltaWindFilterFreq).toBeGreaterThanOrEqual(2450);
    expect(deltaAfterburner.deltaAfterburnerGain).toBeGreaterThan(deltaIdle.deltaAfterburnerGain * 5);
    expect(deltaIdle.deltaWhistleFreq).toBeCloseTo(440, 1);
    expect(deltaAfterburner.deltaWhistleFreq).toBeGreaterThanOrEqual(1180);
    expect(deltaAfterburner.deltaWhistleHarmFreq).toBeCloseTo(
      deltaAfterburner.deltaWhistleFreq * 1.5,
      4,
    );

    // 4. Siege Monolith: slow-beating Recognizer anti-gravity sub-bass (42/42.8 -> 46/47.2 Hz) + 112 Hz cavern formant
    const siegeIdle = computeFormAudioProfile({
      speed: 0,
      maxSpeed: 32,
      boosting: false,
      grounded: true,
      active: true,
      formId: 'siege_monolith',
    });
    const siegeSurge = computeFormAudioProfile({
      speed: 32,
      maxSpeed: 32,
      boosting: true,
      grounded: true,
      active: true,
      formId: 'siege_monolith',
    });

    expect(siegeIdle.siegeSubAFreq).toBeCloseTo(42.0, 1);
    expect(siegeIdle.siegeSubBFreq).toBeCloseTo(42.8, 1);
    expect(siegeIdle.siegeBeatHz).toBeCloseTo(0.8, 2);
    expect(siegeSurge.siegeSubAFreq).toBeCloseTo(46.0, 1);
    expect(siegeSurge.siegeSubBFreq).toBeCloseTo(47.2, 1);
    expect(siegeSurge.siegeBeatHz).toBeCloseTo(1.2, 2);
    expect(siegeIdle.siegeFormantFreq).toBeCloseTo(112, 1);
    expect(siegeSurge.siegeFormantGain).toBeGreaterThan(siegeIdle.siegeFormantGain);

    // Ceiling <= 3400 Hz & backwards-compatible wrapper matches
    expect(computeLightCycleSynthParams({
      speed: 50,
      maxSpeed: 50,
      boosting: false,
      grounded: true,
      active: true,
      formId: 'cycle',
    })).toEqual(cycleCruise);
    expect(cycleBoost.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(prismHighBoost.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(deltaAfterburner.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(siegeSurge.ceilingFreq).toBeLessThanOrEqual(3400);
  });

  it('keeps all frequencies, gains, and filters strictly finite & <= 3600 Hz even with NaN/Infinity/negative inputs', () => {
    const forms: readonly PlayerFormId[] = ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'];
    for (const formId of forms) {
      const weird = computeFormAudioProfile({
        speed: Number.NaN,
        maxSpeed: Number.POSITIVE_INFINITY,
        boosting: true,
        grounded: false,
        active: true,
        formId,
        altitude: Number.NaN,
      });
      for (const [key, value] of Object.entries(weird)) {
        expect(Number.isFinite(value), `${formId}.${key} must be finite`).toBe(true);
        expect(value, `${formId}.${key} must be <= 3600`).toBeLessThanOrEqual(3600);
      }
      expect(weird.ceilingFreq).toBeLessThanOrEqual(3400);
    }
  });
});

describe('AudioEngine 4-Form Pure Web Audio Tron Voice Bank Graph', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('builds a zero-sawtooth, zero-FM-buzz 4-voice crossfading graph with looped filtered air noise and disposes cleanly', () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };

    const audio = new AudioEngine({ masterVolume: 0.75 });
    audio.unlock();

    expect(audio.isUnlocked).toBe(true);
    expect(createdCtx).not.toBeNull();
    const ctx = createdCtx!;

    // 13 pure sine oscillators:
    // cycle(3: turbine, octave, sub) + prism(5: 4 chord notes + LFO) + delta(2: whistle pair) + siege(3: subA, subB, formant)
    expect(ctx.oscillators.length).toBe(13);
    expect(ctx.oscillators.every((osc) => osc.type === 'sine')).toBe(true);
    expect(ctx.oscillators.every((osc) => osc.type !== 'sawtooth')).toBe(true);
    expect(ctx.oscillators.every((osc) => osc.started)).toBe(true);

    // ZERO low-frequency motorbike FM buzz: no GainNode may connect into any oscillator's .frequency param!
    const fmTargetedOsc = ctx.oscillators.find((osc) =>
      ctx.gains.some((g) => g.connections.includes(osc.frequency)),
    );
    expect(fmTargetedOsc).toBeUndefined();

    // Hover-Prism amplitude LFO shimmer routes into a GainNode's .gain AudioParam
    const amTargetedGain = ctx.gains.find((target) =>
      ctx.gains.some((src) => src.connections.includes(target.gain)),
    );
    expect(amTargetedGain).toBeDefined();

    // Shared looped pink/white noise source feeds bandpass/lowpass wind & air whoosh filters
    expect(ctx.bufferSources.length).toBe(1);
    const noiseSrc = ctx.bufferSources[0]!;
    expect(noiseSrc.loop).toBe(true);
    expect(noiseSrc.started).toBe(true);
    expect(noiseSrc.buffer).not.toBeNull();

    // Filter topology: 3 bandpass (cycle air, delta wind, siege cavern) + 2 lowpass (delta afterburner, master ceiling)
    const filterTypes = ctx.filters.map((f) => f.type);
    expect(filterTypes.filter((t) => t === 'bandpass').length).toBe(3);
    expect(filterTypes.filter((t) => t === 'lowpass').length).toBe(2);

    // Crossfade across all 4 forms and verify only the active form bus ramps to 1.0 with 0.14s time constant
    const ceilingFilter = ctx.filters.find((f) => f.type === 'lowpass' && f.Q.value < 1)!;
    expect(ceilingFilter).toBeDefined();
    const formBusGains = ctx.gains.filter((g) => g.connections.includes(ceilingFilter));
    expect(formBusGains.length).toBe(4);

    const formSequence: readonly PlayerFormId[] = [
      'cycle',
      'hover_prism',
      'delta_wing',
      'siege_monolith',
    ];
    for (let i = 0; i < formSequence.length; i++) {
      const formId = formSequence[i]!;
      ctx.currentTime += 0.2;
      audio.updateVehicleHum({
        speed: 45,
        maxSpeed: 60,
        boosting: i % 2 === 1,
        grounded: formId === 'cycle' || formId === 'siege_monolith',
        active: true,
        formId,
        altitude: formId === 'delta_wing' ? 42 : formId === 'hover_prism' ? 12 : 0,
      });

      const lastTargets = formBusGains.map((g) => g.gain.ramps.at(-1));
      expect(lastTargets.filter((r) => r?.value === 1).length).toBe(1);
      expect(lastTargets.filter((r) => r?.value === 0).length).toBe(3);
      expect(lastTargets[i]?.value).toBe(1);
      expect(lastTargets[i]?.timeConstant).toBeCloseTo(0.14, 4);
    }

    // Non-finite input must never throw
    audio.updateVehicleHum({
      speed: Number.NaN,
      maxSpeed: Number.NaN,
      boosting: false,
      grounded: true,
      active: true,
      formId: 'hover_prism',
      altitude: Number.POSITIVE_INFINITY,
    });

    // Ceiling filter strictly <= 3400 Hz across every ramp
    expect(ceilingFilter.frequency.ramps.length).toBeGreaterThan(0);
    expect(ceilingFilter.frequency.ramps.every((r) => r.value <= 3400)).toBe(true);

    // Toggling engine hum off smoothly ramps master hum bus gain to 0;
    // verify strict gated bus topology: humBusGain -> gameplaySfxGateGain -> sfxMasterGain -> masterGain -> destination
    audio.setEngineHumEnabled(false);
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;
    const gameplaySfxGateGain = ctx.gains[2]!;
    expect(masterGain.connections.includes(ctx.destination)).toBe(true);
    expect(sfxMasterGain.connections.includes(masterGain)).toBe(true);
    expect(gameplaySfxGateGain.connections.includes(sfxMasterGain)).toBe(true);
    const humBusGain = ceilingFilter.connections[0] as MockGainNode;
    expect(humBusGain).toBeDefined();
    expect(humBusGain.connections.includes(gameplaySfxGateGain)).toBe(true);
    expect(humBusGain.gain.ramps.at(-1)?.value).toBe(0);

    // Dispose stops all oscillators, stops noise source, and closes the AudioContext
    audio.dispose();
    expect(ctx.oscillators.every((osc) => osc.stopped)).toBe(true);
    expect(noiseSrc.stopped).toBe(true);
    expect(ctx.closed).toBe(true);
  });
});

class MockHtmlAudio {
  src: string;
  loop = false;
  preload = '';
  crossOrigin: string | null = null;
  volume = 1;
  muted = false;
  playCalls = 0;
  pauseCalls = 0;
  shouldRejectPlay = false;

  constructor(src: string) {
    this.src = src;
  }

  play(): Promise<void> {
    this.playCalls++;
    if (this.shouldRejectPlay) {
      return Promise.reject(new Error('Autoplay blocked'));
    }
    return Promise.resolve();
  }

  pause(): void {
    this.pauseCalls++;
  }
}

describe('5-Track Adaptive Crossfading Soundtrack Engine', () => {
  const originalWindow = globalThis.window;
  const originalAudio = (globalThis as Record<string, unknown>).Audio;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalAudio === undefined) {
      delete (globalThis as Record<string, unknown>).Audio;
    } else {
      (globalThis as Record<string, unknown>).Audio = originalAudio;
    }
  });

  it('registers all 5 canonical Lyria soundtrack tracks with distinct files and labels', () => {
    expect(MUSIC_TRACKS.length).toBe(5);
    const ids = MUSIC_TRACKS.map((t) => t.id);
    expect(ids).toEqual([
      'ares_pulse',
      'origami_horizon',
      'alabaster_sanctuary',
      'forge_overdrive',
      'ambient_grid',
    ]);
    expect(MUSIC_TRACKS.find((t) => t.id === 'ares_pulse')?.file).toBe('./audio/theme_ares_pulse.mp3');
    expect(MUSIC_TRACKS.find((t) => t.id === 'origami_horizon')?.file).toBe(
      './audio/theme_origami_horizon.mp3',
    );
    expect(MUSIC_TRACKS.find((t) => t.id === 'alabaster_sanctuary')?.file).toBe(
      './audio/theme_alabaster_sanctuary.mp3',
    );
    expect(MUSIC_TRACKS.find((t) => t.id === 'forge_overdrive')?.file).toBe(
      './audio/theme_forge_overdrive.mp3',
    );
    expect(MUSIC_TRACKS.find((t) => t.id === 'ambient_grid')?.file).toBe('./audio/ambient_grid.mp3');
  });

  it('resolves the adaptive track cleanly across Title Screen, Match Modes, Combat, Biomes, and Expanses', () => {
    expect(
      resolveAutoMusicTrack({
        onTitleScreen: true,
        biomeId: 'alabasterArchive',
        zoneKind: 'expanse',
        matchMode: 'grid_war',
        inCombat: false,
      }),
    ).toBe('ares_pulse');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'origamiReach',
        matchMode: 'citadel_assault',
        inCombat: false,
      }),
    ).toBe('ares_pulse');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'alabasterArchive',
        matchMode: 'grid_war',
        inCombat: true,
      }),
    ).toBe('ares_pulse');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'overclockForge',
        matchMode: 'grid_war',
        inCombat: false,
      }),
    ).toBe('forge_overdrive');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'alabasterArchive',
        matchMode: 'grid_war',
        inCombat: false,
      }),
    ).toBe('alabaster_sanctuary');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'origamiReach',
        zoneKind: 'expanse',
        matchMode: 'grid_war',
        inCombat: false,
      }),
    ).toBe('ambient_grid');

    expect(
      resolveAutoMusicTrack({
        onTitleScreen: false,
        biomeId: 'origamiReach',
        zoneKind: 'corridor',
        matchMode: 'grid_war',
        inCombat: false,
      }),
    ).toBe('origami_horizon');
  });

  it('supports setMusicThemeMode, cycleMusicTheme, and zero-throw headless Node operation without Audio', () => {
    delete (globalThis as Record<string, unknown>).Audio;
    const audio = new AudioEngine();
    expect(audio.getMusicThemeMode()).toBe('auto');
    expect(audio.getActiveMusicTrack()).toBe('ares_pulse');

    const visited: string[] = [audio.getMusicThemeMode()];
    for (let i = 0; i < MUSIC_THEME_CYCLE_ORDER.length; i++) {
      visited.push(audio.cycleMusicTheme());
    }
    expect(visited.slice(0, MUSIC_THEME_CYCLE_ORDER.length)).toEqual([...MUSIC_THEME_CYCLE_ORDER]);
    expect(visited.at(-1)).toBe('auto');

    audio.setMusicThemeMode('alabaster_sanctuary');
    expect(audio.getActiveMusicTrack()).toBe('alabaster_sanctuary');
    // Still returns pinned track even when context says Title Screen
    audio.updateMusic(0.05, {
      onTitleScreen: true,
      biomeId: 'overclockForge',
      matchMode: 'citadel_assault',
      inCombat: true,
    });
    expect(audio.getActiveMusicTrack()).toBe('alabaster_sanctuary');

    // Switching back to auto follows context cleanly
    audio.setMusicThemeMode('auto');
    audio.updateMusic(0.05, {
      onTitleScreen: false,
      biomeId: 'overclockForge',
      matchMode: 'grid_war',
      inCombat: false,
    });
    expect(audio.getActiveMusicTrack()).toBe('forge_overdrive');

    audio.setAmbientEnabled(false);
    audio.setMasterVolume(0.5);
    audio.dispose();
  });

  it('lazily creates decks, crossfades smoothly over ~1.8s, respects mute/ambient/master volume, and swallows autoplay rejections', async () => {
    const createdDecks: MockHtmlAudio[] = [];
    class CapturingMockAudio extends MockHtmlAudio {
      constructor(src: string) {
        super(src);
        createdDecks.push(this);
      }
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: MockAudioContext,
    };
    (globalThis as Record<string, unknown>).Audio = CapturingMockAudio;

    const audio = new AudioEngine({ masterVolume: 1.0, ambientVolume: 0.4 });
    // Nothing created until unlocked
    expect(createdDecks.length).toBe(0);

    audio.unlock();
    await Promise.resolve();
    expect(createdDecks.length).toBe(1);
    const aresDeck = createdDecks[0]!;
    expect(aresDeck.src).toBe('./audio/theme_ares_pulse.mp3');
    expect(aresDeck.loop).toBe(true);
    expect(aresDeck.preload).toBe('none');
    expect(aresDeck.crossOrigin).toBe('anonymous');

    // Fade in Ares Pulse over ~1.8s (20 steps of 0.1s)
    for (let i = 0; i < 20; i++) {
      audio.updateMusic(0.1, {
        onTitleScreen: true,
        biomeId: 'origamiReach',
        matchMode: 'grid_war',
        inCombat: false,
      });
    }
    expect(aresDeck.volume).toBeCloseTo(0.4, 3);

    // Transition to Origami Horizon exploration -> lazily spawns 2nd deck & crossfades
    audio.updateMusic(0.1, {
      onTitleScreen: false,
      biomeId: 'origamiReach',
      zoneKind: 'corridor',
      matchMode: 'grid_war',
      inCombat: false,
    });
    await Promise.resolve();
    expect(createdDecks.length).toBe(2);
    const origamiDeck = createdDecks[1]!;
    expect(origamiDeck.src).toBe('./audio/theme_origami_horizon.mp3');

    // Mid-crossfade (~0.9s): both decks partially audible
    for (let i = 0; i < 8; i++) {
      audio.updateMusic(0.1);
    }
    expect(aresDeck.volume).toBeGreaterThan(0.05);
    expect(aresDeck.volume).toBeLessThan(0.35);
    expect(origamiDeck.volume).toBeGreaterThan(0.05);

    // Finish crossfade (~1.5s more): old deck paused at 0, new deck full volume
    for (let i = 0; i < 16; i++) {
      audio.updateMusic(0.1);
    }
    expect(aresDeck.volume).toBe(0);
    expect(aresDeck.pauseCalls).toBeGreaterThanOrEqual(1);
    expect(origamiDeck.volume).toBeCloseTo(0.4, 3);

    // Master volume and ambient toggle update active deck seamlessly
    audio.setMasterVolume(0.5);
    expect(origamiDeck.volume).toBeCloseTo(0.2, 3);
    audio.setAmbientEnabled(false);
    expect(origamiDeck.muted).toBe(true);
    expect(origamiDeck.volume).toBe(0);
    audio.setAmbientEnabled(true);
    expect(origamiDeck.muted).toBe(false);
    expect(origamiDeck.volume).toBeCloseTo(0.2, 3);

    // Switching to a track whose play() rejects must never throw or emit unhandled rejection
    const nextTrack: MusicTrackId = 'alabaster_sanctuary';
    audio.setMusicThemeMode(nextTrack);
    const alaDeck = createdDecks[2]!;
    alaDeck.shouldRejectPlay = true;
    audio.setMusicThemeMode('forge_overdrive');
    await Promise.resolve();
    expect(audio.getActiveMusicTrack()).toBe('forge_overdrive');

    audio.dispose();
    expect(createdDecks.every((d) => d.src === '')).toBe(true);
  });
});

describe('Title Screen Audio Hygiene & Independent Music/FX Volume Sliders', () => {
  const originalWindow = globalThis.window;
  const originalAudio = (globalThis as Record<string, unknown>).Audio;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalAudio === undefined) {
      delete (globalThis as Record<string, unknown>).Audio;
    } else {
      (globalThis as Record<string, unknown>).Audio = originalAudio;
    }
  });

  it('hard-silences ALL gameplay SFX, ui_chime, procedural synths, vehicle hum, and rift hum when gameplaySfxMuted is true while preserving Ares Pulse music', async () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    const createdDecks: MockHtmlAudio[] = [];
    class CapturingMockAudio extends MockHtmlAudio {
      constructor(src: string) {
        super(src);
        createdDecks.push(this);
      }
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };
    (globalThis as Record<string, unknown>).Audio = CapturingMockAudio;

    const audio = new AudioEngine({ masterVolume: 1.0, ambientVolume: 0.4, sfxVolume: 0.85 });
    expect(audio.gameplaySfxMuted).toBe(false);
    expect(audio.isGameplaySfxMuted()).toBe(false);
    expect(audio.getGameplaySfxBusGain()).toBe(0);

    audio.unlock();
    await Promise.resolve();
    const ctx = createdCtx!;
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;
    const gameplaySfxGateGain = ctx.gains[2]!;
    expect(audio.getGameplaySfxBusGain()).toBeCloseTo(0.85, 4);

    // Seed decoded SFX buffers for testing playSfx gating
    const fakeBuf = ctx.createBuffer(1, 512, 44100) as unknown as AudioBuffer;
    const sfxMap = (audio as unknown as { sfxBuffers: Map<string, AudioBuffer> }).sfxBuffers;
    for (const id of [
      'ui_chime',
      'bolt_fire',
      'bolt_impact',
      'boost_surge',
      'jump_launch',
      'structure_collapse',
      'shard_shatter',
      'form_morph',
    ]) {
      sfxMap.set(id, fakeBuf);
    }

    // Activate vehicle hum (Hover-Prism crystalline chord) & rift hum first
    audio.updateVehicleHum({
      speed: 48,
      maxSpeed: 60,
      boosting: true,
      grounded: false,
      active: true,
      formId: 'hover_prism',
      altitude: 24,
    });
    audio.updateRiftHum(30, true);
    const ceilingFilter = ctx.filters.find((f) => f.type === 'lowpass' && f.Q.value < 1)!;
    const humBusGain = ceilingFilter.connections[0] as MockGainNode;
    const riftVoice = (
      audio as unknown as { riftHumVoice: { busGain: MockGainNode } | null }
    ).riftHumVoice!;
    expect(humBusGain.gain.value).toBeGreaterThan(0);
    expect(riftVoice.busGain.gain.value).toBeGreaterThan(0);

    // Engage Title Screen strict audio hygiene -> instant hard-zero across gate, sfxMaster, hum & rift buses
    audio.setGameplaySfxMuted(true);
    expect(audio.gameplaySfxMuted).toBe(true);
    expect(audio.isGameplaySfxMuted()).toBe(true);
    expect(gameplaySfxGateGain.gain.value).toBe(0);
    expect(sfxMasterGain.gain.value).toBe(0);
    expect(audio.getGameplaySfxBusGain()).toBe(0);
    expect(humBusGain.gain.value).toBe(0);
    expect(riftVoice.busGain.gain.value).toBe(0);

    // Even with active: true, updateVehicleHum & updateRiftHum keep both hum buses pinned at 0.0
    ctx.currentTime += 0.25;
    audio.updateVehicleHum({
      speed: 60,
      maxSpeed: 60,
      boosting: true,
      grounded: true,
      active: true,
      formId: 'delta_wing',
      altitude: 40,
    });
    audio.updateRiftHum(12, true);
    expect(humBusGain.gain.value).toBe(0);
    expect(riftVoice.busGain.gain.value).toBe(0);
    expect(audio.getGameplaySfxBusGain()).toBe(0);

    // Sliding FX VOLUME or MASTER VOLUME while on the Title Screen must NEVER unmute gameplay SFX!
    audio.setSfxVolume(1.0);
    audio.setMasterVolume(0.9);
    expect(gameplaySfxGateGain.gain.value).toBe(0);
    expect(sfxMasterGain.gain.value).toBe(0);
    expect(audio.getGameplaySfxBusGain()).toBe(0);
    expect(masterGain.gain.value).toBeCloseTo(0.9, 4);

    // EVERY SFX clip (including glassy ui_chime!) & EVERY procedural synth must be a complete silent no-op
    const oscBefore = ctx.oscillators.length;
    const bufBefore = ctx.bufferSources.length;
    audio.playSfx('ui_chime', { volume: 0.5 });
    audio.playSfx('bolt_fire');
    audio.playSfx('bolt_impact');
    audio.playSfx('boost_surge');
    audio.playSfx('jump_launch');
    audio.playSfx('structure_collapse');
    audio.playSfx('shard_shatter');
    audio.playSfx('form_morph');
    audio.playRelayWarning(1.0);
    audio.playDataChatter(1.0, 2);
    audio.playRicochetChime(2, 1.0);
    audio.playElasticBounce(1.0, false);
    audio.playElasticBounce(1.0, true);
    audio.playFallImpact(0.8);
    audio.playSyncPulse('overcharge');
    audio.playCelebrationFanfare('grand');
    audio.updateBeamCutterAudio(true, true, 3, 1 / 60);
    audio.playSeismicBoom(true);
    audio.playSalvoBurst(4);
    audio.playSalvoBurst(3, 'reclaimers');
    audio.playVehicleAbility('flak_airburst_barrage');
    audio.playHitConfirm('normal');
    audio.playHitConfirm('crit');
    audio.playHitConfirm('kill');
    audio.playHitConfirm('armor');
    audio.playPermadeathDerez();
    expect(ctx.oscillators.length).toBe(oscBefore);
    expect(ctx.bufferSources.length).toBe(bufBefore);

    // Ares Pulse Title Screen soundtrack continues fading in at full quality!
    for (let i = 0; i < 20; i++) {
      audio.updateMusic(0.1, {
        onTitleScreen: true,
        biomeId: 'origamiReach',
        matchMode: 'grid_war',
        inCombat: false,
      });
    }
    expect(audio.getActiveMusicTrack()).toBe('ares_pulse');
    expect(createdDecks[0]?.volume).toBeCloseTo(0.36, 3); // 0.4 * 0.9 * 1.0

    // Unmuting gameplay SFX on game start immediately restores SFX bus gain & synths
    audio.setGameplaySfxMuted(false);
    expect(audio.isGameplaySfxMuted()).toBe(false);
    expect(gameplaySfxGateGain.gain.value).toBeCloseTo(1.0, 4);
    expect(sfxMasterGain.gain.value).toBeCloseTo(1.0, 4);
    expect(audio.getGameplaySfxBusGain()).toBeCloseTo(1.0, 4);
    ctx.currentTime += 2.0;
    audio.playSfx('ui_chime', { volume: 0.72 });
    audio.playSfx('bolt_fire');
    expect(ctx.bufferSources.length).toBe(bufBefore + 2);
    audio.playCelebrationFanfare('major');
    expect(ctx.oscillators.length).toBeGreaterThan(oscBefore);

    // Re-engaging Title Screen mute immediately hard-zeroes the bus again
    audio.setGameplaySfxMuted(true);
    expect(audio.getGameplaySfxBusGain()).toBe(0);
    expect(gameplaySfxGateGain.gain.value).toBe(0);
    expect(sfxMasterGain.gain.value).toBe(0);

    audio.dispose();
  });

  it('keeps gameplay SFX bus strictly 0 when unlocked on the Title Screen (gameplaySfxMuted set before unlock) with zero direct connections to masterGain or destination', async () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    const createdDecks: MockHtmlAudio[] = [];
    class CapturingMockAudio extends MockHtmlAudio {
      constructor(src: string) {
        super(src);
        createdDecks.push(this);
      }
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };
    (globalThis as Record<string, unknown>).Audio = CapturingMockAudio;

    // Boot sequence: setGameplaySfxMuted(true) BEFORE unlock() (exact Title Screen flow)
    const audio = new AudioEngine({
      masterVolume: 0.85,
      ambientVolume: 0.4,
      musicVolume: 0.75,
      sfxVolume: 0.85,
    });
    audio.setGameplaySfxMuted(true);
    audio.unlock();
    await Promise.resolve();

    const ctx = createdCtx!;
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;
    const gameplaySfxGateGain = ctx.gains[2]!;

    // Gate & sfxMaster initialized at exact 0 BEFORE any oscillator started
    expect(gameplaySfxGateGain.gain.value).toBe(0);
    expect(sfxMasterGain.gain.value).toBe(0);
    expect(audio.getGameplaySfxBusGain()).toBe(0);

    // ZERO oscillators or buffer sources connect directly to masterGain or ctx.destination
    for (const osc of ctx.oscillators) {
      expect(osc.connections.includes(masterGain)).toBe(false);
      expect(osc.connections.includes(ctx.destination)).toBe(false);
    }
    for (const src of ctx.bufferSources) {
      expect(src.connections.includes(masterGain)).toBe(false);
      expect(src.connections.includes(ctx.destination)).toBe(false);
    }
    // Only sfxMasterGain connects into masterGain, and only masterGain connects into destination
    const nodesToDestination = [
      ...ctx.gains,
      ...ctx.filters,
      ...ctx.oscillators,
      ...ctx.bufferSources,
    ].filter((n) => n.connections.includes(ctx.destination));
    expect(nodesToDestination).toEqual([masterGain]);
    const nodesToMaster = [
      ...ctx.gains,
      ...ctx.filters,
      ...ctx.oscillators,
      ...ctx.bufferSources,
    ].filter((n) => n.connections.includes(masterGain));
    expect(nodesToMaster).toEqual([sfxMasterGain]);

    // Sliding FX & Master volume and hammering hum/SFX APIs on Title Screen keeps bus strictly 0
    const fakeBuf = ctx.createBuffer(1, 256, 44100) as unknown as AudioBuffer;
    const sfxMap = (audio as unknown as { sfxBuffers: Map<string, AudioBuffer> }).sfxBuffers;
    sfxMap.set('ui_chime', fakeBuf);
    sfxMap.set('shard_shatter', fakeBuf);
    sfxMap.set('form_morph', fakeBuf);
    const bufBefore = ctx.bufferSources.length;
    const oscBefore = ctx.oscillators.length;

    audio.setSfxVolume(1.0);
    audio.setMasterVolume(1.0);
    audio.updateVehicleHum({
      speed: 55,
      maxSpeed: 60,
      boosting: true,
      grounded: false,
      active: true,
      formId: 'hover_prism',
      altitude: 30,
    });
    audio.updateRiftHum(10, true);
    audio.playSfx('ui_chime', { volume: 0.6 });
    audio.playSfx('shard_shatter', { volume: 0.9 });
    audio.playSfx('form_morph', { volume: 0.9 });
    audio.playRicochetChime(3, 1.0);
    audio.playSyncPulse('signal_complete');
    audio.playCelebrationFanfare('grand');
    audio.updateBeamCutterAudio(true, true, 2, 1 / 60);
    audio.playSeismicBoom(false);
    audio.playSalvoBurst(3);
    audio.playHitConfirm('kill');
    audio.playPermadeathDerez();

    expect(audio.getGameplaySfxBusGain()).toBe(0);
    expect(gameplaySfxGateGain.gain.value).toBe(0);
    expect(sfxMasterGain.gain.value).toBe(0);
    expect(ctx.bufferSources.length).toBe(bufBefore);
    expect(ctx.oscillators.length).toBe(oscBefore);

    // Music melody remains active (> 0) on the Title Screen while gameplay SFX stays 0
    for (let i = 0; i < 20; i++) {
      audio.updateMusic(0.1, {
        onTitleScreen: true,
        biomeId: 'origamiReach',
        matchMode: 'grid_war',
        inCombat: false,
      });
    }
    expect(createdDecks[0]?.volume).toBeGreaterThan(0.25);
    expect(audio.getGameplaySfxBusGain()).toBe(0);

    audio.dispose();
  });

  it('scales Music Volume and FX Volume independently without cross-bleeding', async () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    const createdDecks: MockHtmlAudio[] = [];
    class CapturingMockAudio extends MockHtmlAudio {
      constructor(src: string) {
        super(src);
        createdDecks.push(this);
      }
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };
    (globalThis as Record<string, unknown>).Audio = CapturingMockAudio;

    const audio = new AudioEngine({
      masterVolume: 0.8,
      ambientVolume: 0.5,
      musicVolume: 0.75,
      sfxVolume: 0.85,
    });
    expect(audio.getMusicVolume()).toBeCloseTo(0.75, 4);
    expect(audio.getSfxVolume()).toBeCloseTo(0.85, 4);

    audio.unlock();
    await Promise.resolve();
    const ctx = createdCtx!;
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;

    expect(masterGain.gain.value).toBeCloseTo(0.8, 4);
    expect(sfxMasterGain.gain.value).toBeCloseTo(0.85, 4);

    for (let i = 0; i < 20; i++) {
      audio.updateMusic(0.1, {
        onTitleScreen: true,
        biomeId: 'origamiReach',
        matchMode: 'grid_war',
        inCombat: false,
      });
    }
    // 0.5 (ambientVolume) * 0.8 (master) * 0.75 (music) * 1.0 (gain) = 0.30
    expect(createdDecks[0]?.volume).toBeCloseTo(0.3, 3);

    // Turning Music Volume to 0 silences music deck while leaving FX gain untouched at 0.85
    audio.setMusicVolume(0);
    expect(audio.getMusicVolume()).toBe(0);
    expect(createdDecks[0]?.volume).toBe(0);
    expect(sfxMasterGain.gain.value).toBeCloseTo(0.85, 4);

    // Adjusting FX Volume scales sfxMasterGain independently while leaving music volume unchanged
    audio.setMusicVolume(0.5);
    expect(createdDecks[0]?.volume).toBeCloseTo(0.2, 3); // 0.5 * 0.8 * 0.5
    audio.setSfxVolume(0.25);
    expect(audio.getSfxVolume()).toBeCloseTo(0.25, 4);
    expect(sfxMasterGain.gain.ramps.at(-1)?.value).toBeCloseTo(0.25, 4);
    expect(createdDecks[0]?.volume).toBeCloseTo(0.2, 3);

    // Out-of-range / NaN inputs clamp safely to [0, 1]
    audio.setMusicVolume(2.5);
    expect(audio.getMusicVolume()).toBe(1);
    audio.setSfxVolume(-0.4);
    expect(audio.getSfxVolume()).toBe(0);
    audio.setMusicVolume(Number.NaN);
    expect(audio.getMusicVolume()).toBe(1);

    audio.dispose();
  });
});

describe('Hover-Prism Beam Cutter & Dedicated Combat Synths', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('operates safely with zero throws in headless Node without AudioContext', () => {
    delete (globalThis as Record<string, unknown>).window;
    const audio = new AudioEngine();
    expect(() => audio.updateBeamCutterAudio(true, true, 2, 1 / 60)).not.toThrow();
    expect(() => audio.updateBeamCutterAudio(false, false, 0, 1 / 60)).not.toThrow();
    expect(() => audio.playSeismicBoom(false)).not.toThrow();
    expect(() => audio.playSeismicBoom(true)).not.toThrow();
    expect(() => audio.playSalvoBurst(1)).not.toThrow();
    expect(() => audio.playSalvoBurst(6)).not.toThrow();
    expect(() => audio.playHitConfirm('normal')).not.toThrow();
    expect(() => audio.playHitConfirm('crit')).not.toThrow();
    expect(() => audio.playHitConfirm('kill')).not.toThrow();
    expect(() => audio.playHitConfirm('armor')).not.toThrow();
    expect(() => audio.playPermadeathDerez()).not.toThrow();
    audio.dispose();
  });

  it('lazily initializes Beam Cutter voice routed strictly through gameplaySfxGateGain, modulates pitch/sizzle with bounces & target contact, and hard-zeroes on mute', () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };

    const audio = new AudioEngine({ masterVolume: 0.9, sfxVolume: 1.0 });
    audio.unlock();
    const ctx = createdCtx!;
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;
    const gameplaySfxGateGain = ctx.gains[2]!;

    const oscBefore = ctx.oscillators.length;
    const bufBefore = ctx.bufferSources.length;

    // Inactive call does NOT allocate beam cutter nodes
    audio.updateBeamCutterAudio(false, false, 0, 1 / 60);
    expect(ctx.oscillators.length).toBe(oscBefore);
    expect(ctx.bufferSources.length).toBe(bufBefore);

    // First active call lazily allocates twin oscillators (sine ~520Hz + triangle ~780Hz) + looped noise source
    audio.updateBeamCutterAudio(true, false, 0, 1 / 60);
    expect(ctx.oscillators.length).toBe(oscBefore + 2);
    expect(ctx.bufferSources.length).toBe(bufBefore + 1);

    const beamVoice = (
      audio as unknown as {
        beamCutterVoice: {
          coreOsc: MockOscillatorNode;
          harmonicOsc: MockOscillatorNode;
          noiseSource: MockBufferSourceNode | null;
          sizzleFilter: MockBiquadFilterNode;
          sizzleGain: MockGainNode;
          beamFilter: MockBiquadFilterNode;
          busGain: MockGainNode;
        } | null;
      }
    ).beamCutterVoice!;
    expect(beamVoice).not.toBeNull();
    expect(beamVoice.coreOsc.type).toBe('sine');
    expect(beamVoice.harmonicOsc.type).toBe('triangle');
    expect(beamVoice.noiseSource?.loop).toBe(true);
    expect(beamVoice.sizzleFilter.type).toBe('bandpass');
    expect(beamVoice.busGain.connections.includes(gameplaySfxGateGain)).toBe(true);
    expect(beamVoice.busGain.connections.includes(masterGain)).toBe(false);
    expect(beamVoice.busGain.connections.includes(ctx.destination)).toBe(false);

    // Smooth 40ms fade-in on ignition; no sizzle when not hitting target
    expect(beamVoice.busGain.gain.ramps.at(-1)?.timeConstant).toBeCloseTo(0.04, 4);
    expect(beamVoice.busGain.gain.value).toBeGreaterThan(0.1);
    expect(beamVoice.sizzleGain.gain.value).toBe(0);
    const baseCoreFreq = beamVoice.coreOsc.frequency.value;
    const baseHarmFreq = beamVoice.harmonicOsc.frequency.value;

    // Hitting a target + mirror bounces engages bandpass sizzle and raises crystalline pitch
    ctx.currentTime += 0.1;
    audio.updateBeamCutterAudio(true, true, 3, 1 / 60);
    expect(beamVoice.sizzleGain.gain.value).toBeGreaterThan(0.1);
    expect(beamVoice.coreOsc.frequency.value).toBeGreaterThan(baseCoreFreq);
    expect(beamVoice.harmonicOsc.frequency.value).toBeGreaterThan(baseHarmFreq);

    // Releasing beam smoothly decays with crisp 80ms release timeConstant
    ctx.currentTime += 0.1;
    audio.updateBeamCutterAudio(false, false, 0, 1 / 60);
    expect(beamVoice.busGain.gain.ramps.at(-1)?.value).toBe(0);
    expect(beamVoice.busGain.gain.ramps.at(-1)?.timeConstant).toBeCloseTo(0.08, 4);
    expect(beamVoice.sizzleGain.gain.value).toBe(0);

    // Re-igniting then engaging Title Screen mute immediately hard-zeroes beam bus & sizzle
    ctx.currentTime += 0.1;
    audio.updateBeamCutterAudio(true, true, 2, 1 / 60);
    expect(beamVoice.busGain.gain.value).toBeGreaterThan(0);
    audio.setGameplaySfxMuted(true);
    expect(beamVoice.busGain.gain.value).toBe(0);
    expect(beamVoice.sizzleGain.gain.value).toBe(0);
    expect(audio.getGameplaySfxBusGain()).toBe(0);

    // Active updates while muted keep beam pinned at 0
    ctx.currentTime += 0.1;
    audio.updateBeamCutterAudio(true, true, 4, 1 / 60);
    expect(beamVoice.busGain.gain.value).toBe(0);
    expect(beamVoice.sizzleGain.gain.value).toBe(0);

    // Verify strict bus topology: only sfxMasterGain feeds masterGain
    expect(ctx.gains.filter((g) => g.connections.includes(masterGain))).toEqual([sfxMasterGain]);

    audio.dispose();
    expect(beamVoice.coreOsc.stopped).toBe(true);
    expect(beamVoice.harmonicOsc.stopped).toBe(true);
    expect(beamVoice.noiseSource?.stopped).toBe(true);
  });

  it('spawns distinct weapon, hit-confirm, and permadeath synths routed strictly through gameplaySfxGateGain when unmuted', () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };

    const audio = new AudioEngine({ masterVolume: 1.0, sfxVolume: 1.0 });
    audio.unlock();
    const ctx = createdCtx!;
    const masterGain = ctx.gains[0]!;
    const sfxMasterGain = ctx.gains[1]!;
    const gameplaySfxGateGain = ctx.gains[2]!;

    // 1. Seismic Boom (standard vs overclocked)
    const osc0 = ctx.oscillators.length;
    const buf0 = ctx.bufferSources.length;
    audio.playSeismicBoom(false);
    const standardBoomOscs = ctx.oscillators.length - osc0;
    expect(standardBoomOscs).toBe(2);
    expect(ctx.bufferSources.length).toBe(buf0 + 1);

    const osc1 = ctx.oscillators.length;
    audio.playSeismicBoom(true);
    const overclockBoomOscs = ctx.oscillators.length - osc1;
    expect(overclockBoomOscs).toBe(3);

    // 2. Salvo Burst (scales pitch upward with lockCount)
    const osc2 = ctx.oscillators.length;
    audio.playSalvoBurst(1);
    const singleLockFirstFreq = ctx.oscillators[osc2]!.frequency.value;
    expect(ctx.oscillators.length - osc2).toBe(4);

    const osc3 = ctx.oscillators.length;
    audio.playSalvoBurst(5);
    const multiLockFirstFreq = ctx.oscillators[osc3]!.frequency.value;
    expect(multiLockFirstFreq).toBeGreaterThan(singleLockFirstFreq);

    // 3. Hit Confirm across all 4 combat kinds
    const oscNormal = ctx.oscillators.length;
    audio.playHitConfirm('normal');
    expect(ctx.oscillators.length - oscNormal).toBe(1);

    const oscCrit = ctx.oscillators.length;
    audio.playHitConfirm('crit');
    expect(ctx.oscillators.length - oscCrit).toBe(2);

    const oscKill = ctx.oscillators.length;
    audio.playHitConfirm('kill');
    expect(ctx.oscillators.length - oscKill).toBe(4);

    const oscArmor = ctx.oscillators.length;
    audio.playHitConfirm('armor');
    expect(ctx.oscillators.length - oscArmor).toBe(2);

    // 4. Permadeath Derez cascade + shatter shimmer + sub-thud
    const oscDerez = ctx.oscillators.length;
    const bufDerez = ctx.bufferSources.length;
    audio.playPermadeathDerez();
    expect(ctx.oscillators.length - oscDerez).toBe(6);
    expect(ctx.bufferSources.length - bufDerez).toBe(1);

    // Strict routing guarantee: EVERY new voice routes through gameplaySfxGateGain; ZERO bypass to masterGain or destination
    const allNodes = [...ctx.gains, ...ctx.filters, ...ctx.oscillators, ...ctx.bufferSources];
    expect(allNodes.filter((n) => n.connections.includes(ctx.destination))).toEqual([masterGain]);
    expect(allNodes.filter((n) => n.connections.includes(masterGain))).toEqual([sfxMasterGain]);
    const routedToGate = ctx.gains.filter((g) => g.connections.includes(gameplaySfxGateGain));
    expect(routedToGate.length).toBeGreaterThanOrEqual(20);

    audio.dispose();
  });

  it('synthesizes punchy, faction-distinct Tier 3 salvos across all 4 factions (including Reclaimers Slag Gunship triple rocket whoosh + deep sub thump) with zero bandpass tonal starvation', () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };

    const audio = new AudioEngine({ masterVolume: 1.0, sfxVolume: 1.0 });
    audio.unlock();
    const ctx = createdCtx!;
    const gameplaySfxGateGain = ctx.gains[2]!;

    const factions: readonly FactionId[] = ['weavers', 'architects', 'reclaimers', 'archivists'];
    const firstOscWaves: Record<string, OscillatorType> = {};
    const firstOscStarts: Record<string, number> = {};

    for (const factionId of factions) {
      const oscStart = ctx.oscillators.length;
      const bufStart = ctx.bufferSources.length;
      const gainStart = ctx.gains.length;
      const filterStart = ctx.filters.length;

      audio.playSalvoBurst(3, factionId);

      const addedOscs = ctx.oscillators.slice(oscStart);
      const addedBufs = ctx.bufferSources.slice(bufStart);
      const addedGains = ctx.gains.slice(gainStart);
      const addedFilters = ctx.filters.slice(filterStart);

      // Every faction fires 4 tonal voices (low-end punch + 3 staggered pods)
      expect(addedOscs.length, `${factionId} oscillator count`).toBe(4);
      expect(addedOscs.every((o) => o.started && o.stopped)).toBe(true);
      // Every tonal frequency strictly finite and <= 3400 Hz
      for (const osc of addedOscs) {
        expect(Number.isFinite(osc.frequency.value)).toBe(true);
        expect(osc.frequency.value).toBeLessThanOrEqual(3400);
        expect(osc.frequency.initialSetValue ?? 0).toBeLessThanOrEqual(3400);
      }

      // Peak gains well above the old barely-audible 0.15 attenuated blip
      const maxPeak = Math.max(...addedGains.map((g) => g.gain.maxLinearRamp));
      expect(maxPeak, `${factionId} max peakGain`).toBeGreaterThanOrEqual(0.32);

      // Every voice routes strictly through gameplaySfxGateGain
      expect(addedGains.every((g) => g.connections.includes(gameplaySfxGateGain))).toBe(true);

      // No tonal oscillator may be routed through a bandpass filter above its fundamental
      for (const osc of addedOscs) {
        for (const conn of osc.connections) {
          if (conn instanceof MockBiquadFilterNode) {
            expect(conn.type, `${factionId} tonal filter must be lowpass`).toBe('lowpass');
          }
        }
      }

      if (factionId === 'reclaimers') {
        // Slag Gunship: deep sub-bass ignition thump + 3 sawtooth rocket roars + 3 staggered noise whooshes
        expect(addedOscs[0]!.type).toBe('sine');
        expect(addedOscs[0]!.frequency.initialSetValue).toBeLessThan(180);
        expect(addedOscs[0]!.frequency.value).toBeLessThan(60);
        expect(addedOscs.slice(1).every((o) => o.type === 'sawtooth')).toBe(true);
        expect(addedBufs.length).toBe(3);
        expect(maxPeak).toBeGreaterThanOrEqual(0.42);
      } else {
        // Weavers / Architects / Archivists: punch + 3 pod voices + filtered noise shear/crack/shimmer
        expect(addedBufs.length).toBe(1);
      }

      // Noise filters must be strictly finite and <= 3400 Hz
      for (const flt of addedFilters) {
        expect(Number.isFinite(flt.frequency.value)).toBe(true);
        expect(flt.frequency.value).toBeLessThanOrEqual(3400);
      }

      firstOscWaves[factionId] = addedOscs[1]!.type;
      firstOscStarts[factionId] = addedOscs[0]!.frequency.initialSetValue ?? 0;
    }

    // Distinct acoustic signatures across factions (e.g. Architects square rail vs Reclaimers saw rocket vs Archivists triangle harmonic)
    expect(firstOscWaves['architects']).toBe('square');
    expect(firstOscWaves['reclaimers']).toBe('sawtooth');
    expect(firstOscWaves['archivists']).toBe('triangle');
    expect(new Set(Object.values(firstOscStarts)).size).toBe(4);

    // Non-finite & negative lockCount inputs never throw or schedule NaN
    expect(() => audio.playSalvoBurst(Number.NaN, 'reclaimers')).not.toThrow();
    expect(() => audio.playSalvoBurst(Number.POSITIVE_INFINITY, 'architects')).not.toThrow();
    expect(() => audio.playSalvoBurst(-4, 'archivists')).not.toThrow();

    audio.dispose();
  });

  it('synthesizes crisp, audible, zero-throw [Q] cues for all 16 faction vehicle abilities routed through gameplaySfxGateGain', () => {
    let createdCtx: MockAudioContext | null = null;
    class CapturingMockAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      AudioContext: CapturingMockAudioContext,
    };

    const audio = new AudioEngine({ masterVolume: 1.0, sfxVolume: 1.0 });
    audio.unlock();
    const ctx = createdCtx!;
    const gameplaySfxGateGain = ctx.gains[2]!;

    const allKinds: readonly VehicleAbilityKind[] = Object.values(FACTION_VEHICLES).flatMap(
      (byForm) => Object.values(byForm).map((v) => v.secondaryAbility.kind),
    );
    expect(new Set(allKinds).size).toBe(16);

    for (const kind of allKinds) {
      const oscStart = ctx.oscillators.length;
      const gainStart = ctx.gains.length;

      expect(() => audio.playVehicleAbility(kind)).not.toThrow();

      const addedOscs = ctx.oscillators.slice(oscStart);
      const addedGains = ctx.gains.slice(gainStart);
      expect(addedOscs.length, `${kind} oscillator count`).toBeGreaterThanOrEqual(3);
      expect(addedGains.every((g) => g.connections.includes(gameplaySfxGateGain))).toBe(true);

      const maxPeak = Math.max(...addedGains.map((g) => g.gain.maxLinearRamp));
      expect(maxPeak, `${kind} max peakGain`).toBeGreaterThanOrEqual(0.25);

      for (const osc of addedOscs) {
        expect(Number.isFinite(osc.frequency.value)).toBe(true);
        expect(osc.frequency.value).toBeLessThanOrEqual(3400);
        for (const conn of osc.connections) {
          if (conn instanceof MockBiquadFilterNode) {
            expect(conn.type, `${kind} tonal filter must be lowpass`).toBe('lowpass');
          }
        }
      }
    }

    audio.dispose();
  });
});



