import { afterEach, describe, expect, it } from 'vitest';
import { AudioEngine, computeLightCycleSynthParams } from '../src/audio/audioEngine.ts';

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

class MockAudioContext {
  currentTime = 1.25;
  state: AudioContextState = 'running';
  closed = false;
  readonly destination = new MockAudioNode();
  readonly oscillators: MockOscillatorNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly gains: MockGainNode[] = [];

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

describe('computeLightCycleSynthParams', () => {
  it('maps idle, top cruise, boost, and airborne states into sleek Tron turbine ranges', () => {
    const idle = computeLightCycleSynthParams({
      speed: 0,
      maxSpeed: 50,
      boosting: false,
      grounded: true,
      active: true,
    });
    const cruise = computeLightCycleSynthParams({
      speed: 50,
      maxSpeed: 50,
      boosting: false,
      grounded: true,
      active: true,
    });
    const boost = computeLightCycleSynthParams({
      speed: 82,
      maxSpeed: 82,
      boosting: true,
      grounded: true,
      active: true,
    });
    const airborne = computeLightCycleSynthParams({
      speed: 82,
      maxSpeed: 82,
      boosting: true,
      grounded: false,
      active: true,
    });

    // Clean magnetic sub-hum curve: ~58 Hz idle -> ~150 Hz cruise -> ~205 Hz boost
    expect(idle.subFreq).toBeCloseTo(58, 1);
    expect(cruise.subFreq).toBeCloseTo(150, 1);
    expect(boost.subFreq).toBeCloseTo(205, 1);
    expect(airborne.subFreq).toBeGreaterThan(boost.subFreq);
    expect(airborne.subGain).toBeLessThan(boost.subGain);

    // Harmonic turbine intervals: 2.0x octave, 1.498x fifth, 3.0x twelfth
    expect(cruise.choirOctaveFreq).toBeCloseTo(cruise.subFreq * 2.0, 5);
    expect(cruise.choirFifthFreq).toBeCloseTo(cruise.subFreq * 1.498, 5);
    expect(cruise.choirUpperFreq).toBeCloseTo(cruise.subFreq * 3.0, 5);

    // Boost widens choir detune spread and lifts FM shimmer + resonant formants
    expect(Math.abs(boost.choirOctaveDetune)).toBeGreaterThan(Math.abs(cruise.choirOctaveDetune));
    expect(boost.fmModFreq).toBeCloseTo(boost.fmCarrierFreq * 1.5, 5);
    expect(boost.fmModDepth).toBeGreaterThan(cruise.fmModDepth);
    expect(cruise.fmModDepth).toBeGreaterThan(idle.fmModDepth);
    expect(boost.formantFreq).toBeGreaterThan(cruise.formantFreq);
    expect(cruise.formantFreq).toBeGreaterThan(idle.formantFreq);
    expect(boost.choirFilterQ).toBeGreaterThanOrEqual(3.5);
    expect(boost.choirFilterQ).toBeLessThanOrEqual(5.5);
    expect(boost.formantQ).toBeGreaterThanOrEqual(3.5);
    expect(boost.formantQ).toBeLessThanOrEqual(5.5);

    // Soft ceiling strictly <= 3400 Hz across all states
    expect(idle.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(cruise.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(boost.ceilingFreq).toBeLessThanOrEqual(3400);
    expect(airborne.ceilingFreq).toBeLessThanOrEqual(3400);
  });

  it('always produces finite parameters even when fed NaN, Infinity, or negative speeds', () => {
    const weird = computeLightCycleSynthParams({
      speed: Number.NaN,
      maxSpeed: Number.POSITIVE_INFINITY,
      boosting: true,
      grounded: false,
      active: true,
    });
    for (const value of Object.values(weird)) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(weird.ceilingFreq).toBeLessThanOrEqual(3400);
  });
});

describe('AudioEngine Tron Light Cycle Web Audio synth graph', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('builds a zero-sawtooth harmonic FM turbine graph, ramps smoothly, and disposes cleanly', () => {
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

    // 6 oscillators: sub (sine), octave (triangle), fifth (sine), upper (sine), FM mod (sine), FM carrier (sine)
    expect(ctx.oscillators.length).toBe(6);
    expect(ctx.oscillators.every((osc) => osc.type !== 'sawtooth')).toBe(true);
    expect(ctx.oscillators.every((osc) => osc.started)).toBe(true);

    // Verify sine-to-sine FM routing: a GainNode connects directly to an oscillator's frequency AudioParam
    const fmCarrier = ctx.oscillators.find((osc) =>
      ctx.gains.some((g) => g.connections.includes(osc.frequency)),
    );
    expect(fmCarrier).toBeDefined();
    expect(fmCarrier!.type).toBe('sine');

    // Verify filter topology: resonant lowpass (choir), resonant bandpass (FM formant), and ceiling lowpass <= 3400 Hz
    const filterTypes = ctx.filters.map((f) => f.type);
    expect(filterTypes).toContain('bandpass');
    expect(filterTypes.filter((t) => t === 'lowpass').length).toBe(2);

    // Exercise idle -> cruise -> boost -> airborne -> disabled -> muted transitions with smooth ramping
    audio.updateVehicleHum({ speed: 0, maxSpeed: 50, boosting: false, grounded: true, active: true });
    audio.updateVehicleHum({ speed: 50, maxSpeed: 50, boosting: false, grounded: true, active: true });
    audio.updateVehicleHum({ speed: 82, maxSpeed: 82, boosting: true, grounded: false, active: true });

    // Non-finite input must not throw
    audio.updateVehicleHum({
      speed: Number.NaN,
      maxSpeed: Number.NaN,
      boosting: false,
      grounded: true,
      active: true,
    });

    // Ceiling filter never exceeds 3400 Hz
    const ceilingFilter = ctx.filters.find((f) => f.type === 'lowpass' && f.Q.value < 1)!;
    expect(ceilingFilter).toBeDefined();
    expect(ceilingFilter.frequency.ramps.length).toBeGreaterThan(0);
    expect(ceilingFilter.frequency.ramps.every((r) => r.value <= 3400)).toBe(true);

    // Toggling engine hum off smoothly ramps bus gain to 0
    audio.setEngineHumEnabled(false);
    const busGain = ctx.gains.find((g) => g.connections.includes(ctx.gains[0]))!;
    expect(busGain).toBeDefined();
    expect(busGain.gain.ramps.at(-1)?.value).toBe(0);

    // Dispose stops all oscillators and closes the context
    audio.dispose();
    expect(ctx.oscillators.every((osc) => osc.stopped)).toBe(true);
    expect(ctx.closed).toBe(true);
  });
});
