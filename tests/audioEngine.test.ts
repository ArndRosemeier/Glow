import { afterEach, describe, expect, it } from 'vitest';
import {
  AudioEngine,
  computeFormAudioProfile,
  computeLightCycleSynthParams,
} from '../src/audio/audioEngine.ts';
import type { PlayerFormId } from '../src/player/types.ts';

interface RampCall {
  value: number;
  startTime: number;
  timeConstant: number;
}

class MockAudioParam {
  value = 0;
  readonly ramps: RampCall[] = [];

  setTargetAtTime(value: number, startTime: number, timeConstant: number): void {
    if (!Number.isFinite(value) || !Number.isFinite(startTime) || !Number.isFinite(timeConstant)) {
      throw new TypeError('Non-finite AudioParam target');
    }
    this.ramps.push({ value, startTime, timeConstant });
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

    // Toggling engine hum off smoothly ramps master hum bus gain to 0
    audio.setEngineHumEnabled(false);
    const humBusGain = ctx.gains.find((g) => g.connections.includes(ctx.gains[0]))!;
    expect(humBusGain).toBeDefined();
    expect(humBusGain.gain.ramps.at(-1)?.value).toBe(0);

    // Dispose stops all oscillators, stops noise source, and closes the AudioContext
    audio.dispose();
    expect(ctx.oscillators.every((osc) => osc.stopped)).toBe(true);
    expect(noiseSrc.stopped).toBe(true);
    expect(ctx.closed).toBe(true);
  });
});
