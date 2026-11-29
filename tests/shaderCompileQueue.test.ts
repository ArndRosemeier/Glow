import { describe, expect, it } from 'vitest';
import {
  ShaderCompileQueue,
  type CompileBudgetViolation,
} from '../src/render/shaderCompileQueue.ts';

describe('ShaderCompileQueue', () => {
  it('enforces max 1 compile per frame and multi-frame cooldown between compiles', () => {
    let fakeNow = 100;
    const queue = new ShaderCompileQueue({
      cooldownFrames: 4,
      now: () => fakeNow,
    });

    const executed: string[] = [];
    queue.enqueue('progA', () => {
      fakeNow += 1.2;
      executed.push('progA');
    });
    queue.enqueue('progB', () => {
      fakeNow += 1.5;
      executed.push('progB');
    });
    queue.enqueue('progC', () => {
      fakeNow += 1.0;
      executed.push('progC');
    });

    // Duplicate ID must be ignored
    expect(queue.enqueue('progB', () => executed.push('duplicate'))).toBe(false);

    // Frame 1: compiles progA only, arms cooldown = 4
    expect(queue.tick(16.67)).toBe(true);
    expect(executed).toEqual(['progA']);
    expect(queue.getStats().cooldownRemaining).toBe(4);
    expect(queue.getStats().totalRuntimeCompiles).toBe(1);

    // Frames 2..5: cooldown blocks all compiles
    for (let f = 0; f < 4; f++) {
      expect(queue.tick(16.67)).toBe(false);
    }
    expect(executed).toEqual(['progA']);
    expect(queue.getStats().cooldownRemaining).toBe(0);

    // Frame 6: compiles progB only
    expect(queue.tick(16.67)).toBe(true);
    expect(executed).toEqual(['progA', 'progB']);
    expect(queue.getStats().totalRuntimeCompiles).toBe(2);

    // Frames 7..10: cooldown again
    for (let f = 0; f < 4; f++) {
      expect(queue.tick(16.67)).toBe(false);
    }

    // Frame 11: compiles progC
    expect(queue.tick(16.67)).toBe(true);
    expect(executed).toEqual(['progA', 'progB', 'progC']);
    expect(queue.getStats().pendingCount).toBe(0);
    expect(queue.getStats().budgetViolations).toBe(0);
    expect(queue.getStats().maxCompileMs).toBeCloseTo(1.5, 5);
  });

  it('flags budget violations when compile exceeds 5ms or 20% of frame time', () => {
    let fakeNow = 0;
    const logged: CompileBudgetViolation[] = [];
    const queue = new ShaderCompileQueue({
      cooldownFrames: 1,
      maxCompileBudgetMs: 5,
      maxFrameFraction: 0.2,
      now: () => fakeNow,
      onBudgetViolation: (v) => logged.push(v),
    });

    // Job 1: 2.0ms in 16.67ms frame -> OK (under 5ms and under 3.33ms = 20%)
    queue.enqueue('okJob', () => {
      fakeNow += 2.0;
    });
    // Job 2: 6.2ms in 33.3ms frame -> violates >5ms absolute budget
    queue.enqueue('slowAbsolute', () => {
      fakeNow += 6.2;
    });
    // Job 3: 3.5ms in 16.67ms frame -> under 5ms, but 21% > 20% frame budget
    queue.enqueue('slowFraction', () => {
      fakeNow += 3.5;
    });

    expect(queue.tick(16.67)).toBe(true);
    expect(queue.getStats().budgetViolations).toBe(0);

    expect(queue.tick(16.67)).toBe(false); // cooldown frame
    expect(queue.tick(33.3)).toBe(true);
    expect(queue.getStats().budgetViolations).toBe(1);
    expect(logged[0]?.id).toBe('slowAbsolute');
    expect(logged[0]?.reason).toContain('5ms');

    expect(queue.tick(16.67)).toBe(false); // cooldown frame
    expect(queue.tick(16.67)).toBe(true);
    expect(queue.getStats().budgetViolations).toBe(2);
    expect(logged[1]?.id).toBe('slowFraction');
    expect(logged[1]?.reason).toContain('20%');

    const stats = queue.getStats();
    expect(stats.lastCompileMs).toBeCloseTo(3.5, 5);
    expect(stats.maxCompileMs).toBeCloseTo(6.2, 5);
    expect(stats.totalRuntimeCompiles).toBe(3);
  });

  it('tracks prewarm compiles separately from runtime gameplay stats and cooldown', () => {
    let fakeNow = 0;
    const queue = new ShaderCompileQueue({
      cooldownFrames: 4,
      now: () => fakeNow,
    });

    queue.prewarm(['s1', 's2', 's3', 's4'], () => {
      fakeNow += 12.5; // Slow boot compile should NOT count as runtime violation
    });

    const stats = queue.getStats();
    expect(stats.prewarmCount).toBe(4);
    expect(stats.prewarmTotalMs).toBeCloseTo(50.0, 5);
    expect(stats.prewarmMaxMs).toBeCloseTo(12.5, 5);
    expect(stats.totalRuntimeCompiles).toBe(0);
    expect(stats.budgetViolations).toBe(0);
    expect(stats.cooldownRemaining).toBe(0);
  });
});
