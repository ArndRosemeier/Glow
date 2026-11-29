/**
 * Strict shader compilation budget & pacing queue.
 *
 * Rules enforced in-game:
 * - At most 1 shader compile per tick/frame.
 * - Mandatory multi-frame cooldown (`cooldownFrames`, default 4) after each compile.
 * - Flags budget violations whenever a runtime compile exceeds `maxCompileBudgetMs` (5ms)
 *   or `maxFrameFraction` (20%) of the current frame time.
 * - Pre-game `prewarm()` tracks boot compilation stats completely separately from
 *   runtime gameplay compiles.
 */

export interface ShaderCompileQueueOptions {
  /** Number of frames that must elapse after a runtime compile before another starts. */
  cooldownFrames?: number;
  /** Maximum acceptable runtime compile duration in milliseconds (default 5ms). */
  maxCompileBudgetMs?: number;
  /** Maximum fraction of a frame's duration allowed for a runtime compile (default 0.20). */
  maxFrameFraction?: number;
  /** Optional clock override for deterministic testing. */
  now?: () => number;
  /** Optional warning callback invoked when a runtime compile breaches budget. */
  onBudgetViolation?: (violation: CompileBudgetViolation) => void;
}

export interface CompileBudgetViolation {
  readonly id: string;
  readonly compileMs: number;
  readonly frameTimeMs: number;
  readonly reason: string;
}

export interface ShaderCompileStats {
  readonly lastCompileMs: number;
  readonly maxCompileMs: number;
  readonly totalRuntimeCompiles: number;
  readonly budgetViolations: number;
  readonly violations: readonly CompileBudgetViolation[];
  readonly pendingCount: number;
  readonly cooldownRemaining: number;
  readonly prewarmCount: number;
  readonly prewarmTotalMs: number;
  readonly prewarmMaxMs: number;
}

interface QueuedCompileJob {
  readonly id: string;
  readonly compile: () => void;
}

const defaultNow = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

export class ShaderCompileQueue {
  private readonly cooldownFrames: number;
  private readonly maxCompileBudgetMs: number;
  private readonly maxFrameFraction: number;
  private readonly now: () => number;
  private readonly onBudgetViolation?: (violation: CompileBudgetViolation) => void;

  private readonly queue: QueuedCompileJob[] = [];
  private readonly knownIds = new Set<string>();

  private cooldownRemaining = 0;
  private lastCompileMs = 0;
  private maxCompileMs = 0;
  private totalRuntimeCompiles = 0;
  private readonly violations: CompileBudgetViolation[] = [];

  private prewarmCount = 0;
  private prewarmTotalMs = 0;
  private prewarmMaxMs = 0;

  constructor(options: ShaderCompileQueueOptions = {}) {
    this.cooldownFrames = Math.max(1, Math.floor(options.cooldownFrames ?? 4));
    this.maxCompileBudgetMs = options.maxCompileBudgetMs ?? 5;
    this.maxFrameFraction = options.maxFrameFraction ?? 0.2;
    this.now = options.now ?? defaultNow;
    this.onBudgetViolation = options.onBudgetViolation;
  }

  /**
   * Compiles a list of materials/programs during boot before gameplay starts.
   * Recorded strictly under prewarm metrics without polluting runtime compile stats.
   */
  prewarm<T>(items: readonly T[], compileFn: (item: T) => void): void {
    for (const item of items) {
      const t0 = this.now();
      compileFn(item);
      const elapsed = Math.max(0, this.now() - t0);
      this.prewarmCount++;
      this.prewarmTotalMs += elapsed;
      if (elapsed > this.prewarmMaxMs) {
        this.prewarmMaxMs = elapsed;
      }
    }
  }

  /**
   * Enqueues a shader compile job for paced in-game execution.
   * Deduplicates by ID so the same shader program is never compiled twice.
   */
  enqueue(id: string, compile: () => void): boolean {
    if (this.knownIds.has(id)) {
      return false;
    }
    this.knownIds.add(id);
    this.queue.push({ id, compile });
    return true;
  }

  /**
   * Advances the compile queue by one frame.
   * Executes AT MOST 1 compile if cooldown is 0, then arms cooldownFrames.
   * Returns true if a compile ran on this tick.
   */
  tick(frameTimeMs = 16.67): boolean {
    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining--;
      return false;
    }

    const job = this.queue.shift();
    if (!job) {
      return false;
    }

    const t0 = this.now();
    job.compile();
    const compileMs = Math.max(0, this.now() - t0);

    this.lastCompileMs = compileMs;
    if (compileMs > this.maxCompileMs) {
      this.maxCompileMs = compileMs;
    }
    this.totalRuntimeCompiles++;
    this.cooldownRemaining = this.cooldownFrames;

    const exceedsAbsolute = compileMs > this.maxCompileBudgetMs;
    const frameLimitMs = frameTimeMs > 0 ? frameTimeMs * this.maxFrameFraction : Infinity;
    const exceedsFraction = compileMs > frameLimitMs;

    if (exceedsAbsolute || exceedsFraction) {
      const reasons: string[] = [];
      if (exceedsAbsolute) {
        reasons.push(`exceeded ${this.maxCompileBudgetMs}ms budget`);
      }
      if (exceedsFraction) {
        reasons.push(
          `exceeded ${(this.maxFrameFraction * 100).toFixed(0)}% of ${frameTimeMs.toFixed(2)}ms frame`,
        );
      }
      const violation: CompileBudgetViolation = {
        id: job.id,
        compileMs,
        frameTimeMs,
        reason: reasons.join(' and '),
      };
      this.violations.push(violation);
      this.onBudgetViolation?.(violation);
    }

    return true;
  }

  getStats(): ShaderCompileStats {
    return {
      lastCompileMs: this.lastCompileMs,
      maxCompileMs: this.maxCompileMs,
      totalRuntimeCompiles: this.totalRuntimeCompiles,
      budgetViolations: this.violations.length,
      violations: this.violations.slice(),
      pendingCount: this.queue.length,
      cooldownRemaining: this.cooldownRemaining,
      prewarmCount: this.prewarmCount,
      prewarmTotalMs: this.prewarmTotalMs,
      prewarmMaxMs: this.prewarmMaxMs,
    };
  }
}
