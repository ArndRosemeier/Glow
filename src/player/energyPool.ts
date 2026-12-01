import { clampScalar } from './types.ts';

export interface EnergyPoolOptions {
  /** Maximum energy capacity (default 100). */
  maxEnergy?: number;
  /** Passive regeneration rate in energy units per second (default 24). */
  regenRate?: number;
  /** Default lockout duration in seconds after spending energy (default 1.15). */
  defaultLockout?: number;
}

/**
 * Shared energy resource pool with deterministic regeneration lockout.
 * Powers Boost, Electromagnetic Jump, Energy Bolts, and future form morphs.
 */
export class EnergyPool {
  private _maxEnergy: number;
  readonly baseRegenRate: number;
  private _regenMultiplier = 1.0;
  readonly defaultLockout: number;

  private _energy: number;
  private _lockoutRemaining = 0;

  constructor(options: EnergyPoolOptions = {}) {
    this._maxEnergy = Math.max(1, options.maxEnergy ?? 100);
    this.baseRegenRate = Math.max(0, options.regenRate ?? 24);
    this.defaultLockout = Math.max(0, options.defaultLockout ?? 1.15);
    this._energy = this._maxEnergy;
  }

  get maxEnergy(): number {
    return this._maxEnergy;
  }

  get regenRate(): number {
    return this.baseRegenRate * this._regenMultiplier;
  }

  get energy(): number {
    return this._energy;
  }

  get ratio(): number {
    return clampScalar(this._energy / this._maxEnergy, 0, 1);
  }

  get lockoutRemaining(): number {
    return this._lockoutRemaining;
  }

  get isLockedOut(): boolean {
    return this._lockoutRemaining > 0;
  }

  /** Backwards-compatible alias for `isLockedOut` (true while post-spend regen delay is active). */
  get isRegenLocked(): boolean {
    return this._lockoutRemaining > 0;
  }

  /** True when energy is critically depleted (`< 8`) and actions may be unavailable. */
  get isDepleted(): boolean {
    return this._energy < 8;
  }

  /** True when passive regeneration is paused after spending energy while below capacity. */
  get isRegenPaused(): boolean {
    return this._lockoutRemaining > 0 && this._energy < this._maxEnergy;
  }

  /** Applies live Flux Capacitor capacity & passive regeneration scaling cleanly. */
  setFluxModifiers(maxEnergy: number, regenMultiplier: number): void {
    const nextMax = Math.max(1, Number.isFinite(maxEnergy) ? maxEnergy : 100);
    const prevMax = this._maxEnergy;
    this._maxEnergy = nextMax;
    if (nextMax < prevMax) {
      this._energy = Math.min(this._energy, nextMax);
    } else if (nextMax > prevMax && this._energy >= prevMax - 0.5) {
      this._energy = nextMax;
    }
    this._regenMultiplier =
      Number.isFinite(regenMultiplier) && regenMultiplier > 0 ? regenMultiplier : 1.0;
  }

  /**
   * Attempts to spend a discrete burst of energy.
   * Returns false without mutating state if insufficient energy is available.
   */
  trySpend(amount: number, lockoutSec: number = this.defaultLockout): boolean {
    if (amount <= 0) return true;
    if (this._energy + 1e-6 < amount) {
      return false;
    }
    this._energy = Math.max(0, this._energy - amount);
    if (lockoutSec > 0) {
      this._lockoutRemaining = Math.max(this._lockoutRemaining, lockoutSec);
    }
    return true;
  }

  /**
   * Continuously drains energy (e.g., sustained Boost).
   * Returns true while energy remains and refreshes regen lockout so regeneration
   * pauses cleanly after release.
   */
  drainContinuous(
    ratePerSec: number,
    dt: number,
    lockoutSec: number = this.defaultLockout,
  ): boolean {
    if (dt <= 0) {
      return this._energy > 0;
    }
    if (ratePerSec <= 0) {
      return true;
    }
    if (this._energy <= 1e-4) {
      this._energy = 0;
      return false;
    }
    const cost = ratePerSec * dt;
    this._energy = Math.max(0, this._energy - cost);
    if (lockoutSec > 0) {
      this._lockoutRemaining = Math.max(this._lockoutRemaining, lockoutSec);
    }
    return this._energy > 1e-4;
  }

  /**
   * Advances the energy pool by dt seconds.
   * Decrements regen lockout first; energy regenerates smoothly only after lockout reaches 0.
   */
  update(dt: number): void {
    if (dt <= 0) return;

    let regenDt = dt;
    if (this._lockoutRemaining > 0) {
      if (dt <= this._lockoutRemaining) {
        this._lockoutRemaining -= dt;
        return;
      }
      regenDt = dt - this._lockoutRemaining;
      this._lockoutRemaining = 0;
    }

    if (this._energy < this._maxEnergy && regenDt > 0) {
      this._energy = Math.min(this._maxEnergy, this._energy + this.regenRate * regenDt);
    }
  }

  /** Instantly restores energy (e.g., from collecting Quanta Shards), clamped to maxEnergy. */
  restore(amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const prev = this._energy;
    this._energy = Math.min(this._maxEnergy, this._energy + amount);
    return this._energy - prev;
  }

  /** Alias for `restore(amount)` clamped to maxEnergy (used by Relay Gate sync & Signal surges). */
  add(amount: number): number {
    return this.restore(amount);
  }

  /** Directly sets current energy (clamped `0..maxEnergy`) and clears active regeneration lockout. */
  setEnergy(value: number): void {
    if (!Number.isFinite(value)) return;
    this._energy = clampScalar(value, 0, this._maxEnergy);
    this._lockoutRemaining = 0;
  }

  /** Restores full energy and clears any active regeneration lockout. */
  reset(): void {
    this._energy = this._maxEnergy;
    this._lockoutRemaining = 0;
  }
}
