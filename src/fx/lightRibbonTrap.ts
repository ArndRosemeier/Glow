import * as THREE from 'three';

export const LIGHT_RIBBON_TRAP_DAMAGE = 34;
export const LIGHT_RIBBON_TRAP_STUN_SEC = 1.6;
export const LIGHT_RIBBON_TRAP_LIFETIME_SEC = 2.6;
export const LIGHT_RIBBON_TRAP_SPEED_THRESHOLD = 52;
export const LIGHT_RIBBON_TRAP_EXCLUDE_NEWEST_SEC = 0.18;
export const LIGHT_RIBBON_TRAP_HALF_WIDTH = 1.15;
export const LIGHT_RIBBON_TRAP_MIN_SPACING = 0.75;

const MAX_TELEPORT_BREAK_SQ = 20 * 20;

export interface LightRibbonTrapOptions {
  /** Ring-buffer capacity in trailing world stations (default 128). */
  readonly maxPoints?: number;
  /** Lifetime in seconds for energized ribbon segments (default 2.6s). */
  readonly lifetimeSec?: number;
  /** Minimum world distance in meters between recorded ribbon stations (default 0.75m). */
  readonly minSpacing?: number;
  /** Minimum Vector Cycle speed (m/s) that energizes the ribbon even without boost held (default 52 m/s). */
  readonly speedThreshold?: number;
  /** Half-width thickness added to targetRadius when testing ribbon hits (default 1.15m). */
  readonly trapHalfWidth?: number;
  /** Default exclusion age (seconds) right behind the bike (default 0.18s). */
  readonly defaultExcludeNewestSec?: number;
}

export interface LightRibbonTrapHitResult {
  readonly hit: boolean;
  readonly hitPoint?: THREE.Vector3;
  readonly damage: number;
  readonly stunSec: number;
}

const MISS_RESULT: LightRibbonTrapHitResult = Object.freeze({
  hit: false,
  damage: 0,
  stunSec: 0,
});

/**
 * Zero-allocation ring buffer tracking energized Vector Cycle Light-Ribbon Trap segments.
 * Records trailing world stations whenever the Cycle is boosting (`boosting` or `speed >= 52 m/s`)
 * for `2.6s`, letting pursuing Enforcers & Interceptors crossing the wake take `34 DMG` + `1.6s` stun.
 */
export class LightRibbonTrap {
  private readonly maxPoints: number;
  private readonly lifetimeSec: number;
  private readonly minSpacingSq: number;
  private readonly speedThreshold: number;
  private readonly trapHalfWidth: number;
  private readonly defaultExcludeNewestSec: number;

  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly zs: Float32Array;
  private readonly ages: Float32Array;
  private readonly energized: Uint8Array;
  private readonly broken: Uint8Array;

  private tail = 0;
  private count = 0;
  private hasOpenChain = false;

  private readonly hitPointScratch = new THREE.Vector3();
  private readonly hitResultScratch: {
    hit: boolean;
    hitPoint: THREE.Vector3;
    damage: number;
    stunSec: number;
  };

  constructor(options: LightRibbonTrapOptions = {}) {
    this.maxPoints = Math.max(16, Math.floor(options.maxPoints ?? 128));
    this.lifetimeSec = Math.max(0.25, options.lifetimeSec ?? LIGHT_RIBBON_TRAP_LIFETIME_SEC);
    const minSpacing = Math.max(0.15, options.minSpacing ?? LIGHT_RIBBON_TRAP_MIN_SPACING);
    this.minSpacingSq = minSpacing * minSpacing;
    this.speedThreshold = Math.max(0, options.speedThreshold ?? LIGHT_RIBBON_TRAP_SPEED_THRESHOLD);
    this.trapHalfWidth = Math.max(0.1, options.trapHalfWidth ?? LIGHT_RIBBON_TRAP_HALF_WIDTH);
    this.defaultExcludeNewestSec = Math.max(
      0,
      options.defaultExcludeNewestSec ?? LIGHT_RIBBON_TRAP_EXCLUDE_NEWEST_SEC,
    );

    this.xs = new Float32Array(this.maxPoints);
    this.ys = new Float32Array(this.maxPoints);
    this.zs = new Float32Array(this.maxPoints);
    this.ages = new Float32Array(this.maxPoints);
    this.energized = new Uint8Array(this.maxPoints);
    this.broken = new Uint8Array(this.maxPoints);

    this.hitResultScratch = {
      hit: true,
      hitPoint: this.hitPointScratch,
      damage: LIGHT_RIBBON_TRAP_DAMAGE,
      stunSec: LIGHT_RIBBON_TRAP_STUN_SEC,
    };
  }

  /** Number of live stations currently held in the ring buffer. */
  get activePointCount(): number {
    return this.count;
  }

  /** Number of connected, energized trap segments currently live. */
  get activeSegmentCount(): number {
    if (this.count < 2) return 0;
    let segs = 0;
    for (let i = 0; i < this.count - 1; i++) {
      const idxA = (this.tail + i) % this.maxPoints;
      const idxB = (idxA + 1) % this.maxPoints;
      if (this.broken[idxB] === 0 && this.energized[idxA] === 1 && this.energized[idxB] === 1) {
        segs++;
      }
    }
    return segs;
  }

  /** Clears all recorded trap segments (call on teleport, derezz, or run reset). */
  reset(): void {
    this.tail = 0;
    this.count = 0;
    this.hasOpenChain = false;
  }

  /**
   * Ages existing stations, prunes expired ones (`> 2.6s`), and records a new energized station
   * whenever Vector Cycle is active and (`boosting === true` or `speed >= 52 m/s`).
   */
  update(
    dt: number,
    position: THREE.Vector3,
    speed: number,
    boosting: boolean,
    active = true,
  ): void {
    const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));

    // 1. Age all live stations and prune expired stations from the oldest end
    if (safeDt > 0 && this.count > 0) {
      for (let i = 0; i < this.count; i++) {
        const idx = (this.tail + i) % this.maxPoints;
        this.ages[idx] = this.ages[idx]! + safeDt;
      }
      while (this.count > 0 && this.ages[this.tail]! > this.lifetimeSec) {
        this.tail = (this.tail + 1) % this.maxPoints;
        this.count--;
      }
      if (this.count === 0) {
        this.hasOpenChain = false;
      }
    }

    // 2. Record new energized segment station while Vector Cycle is boosting / high-speed
    const isEnergized = active && (boosting || speed >= this.speedThreshold);
    if (!isEnergized) {
      this.hasOpenChain = false;
      return;
    }

    if (!this.hasOpenChain || this.count === 0) {
      this.pushStation(position.x, position.y, position.z, 1, 1);
      this.hasOpenChain = true;
      return;
    }

    const newestIdx = (this.tail + this.count - 1) % this.maxPoints;
    const dx = position.x - this.xs[newestIdx]!;
    const dy = position.y - this.ys[newestIdx]!;
    const dz = position.z - this.zs[newestIdx]!;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq > MAX_TELEPORT_BREAK_SQ) {
      // Teleport / sudden snap: start a fresh disconnected ribbon chain
      this.pushStation(position.x, position.y, position.z, 1, 1);
    } else if (distSq >= this.minSpacingSq) {
      this.pushStation(position.x, position.y, position.z, 1, 0);
    }
  }

  /**
   * Tests whether a pursuing actor at `targetPos` (with `targetRadius`) intersects any live
   * energized ribbon segment older than `excludeNewestSec` (default `0.18s`).
   * Strictly zero heap allocations on hit or miss.
   */
  checkTrapHit(
    targetPos: THREE.Vector3,
    targetRadius: number,
    excludeNewestSec = this.defaultExcludeNewestSec,
    outHitPoint?: THREE.Vector3,
  ): LightRibbonTrapHitResult {
    if (this.count < 2) return MISS_RESULT;

    const minAge = Math.max(0, Number.isFinite(excludeNewestSec) ? excludeNewestSec : 0);
    const hitRadius = Math.max(0, Number.isFinite(targetRadius) ? targetRadius : 0) + this.trapHalfWidth;
    const hitRadiusSq = hitRadius * hitRadius;

    let bestDistSq = hitRadiusSq;
    let found = false;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;

    for (let i = 0; i < this.count - 1; i++) {
      const idxA = (this.tail + i) % this.maxPoints;
      const idxB = (idxA + 1) % this.maxPoints;
      if (this.broken[idxB] === 1) continue;
      if (this.energized[idxA] === 0 || this.energized[idxB] === 0) continue;
      if (this.ages[idxB]! < minAge) continue;
      if (this.ages[idxA]! > this.lifetimeSec) continue;

      const ax = this.xs[idxA]!;
      const ay = this.ys[idxA]!;
      const az = this.zs[idxA]!;
      const bx = this.xs[idxB]!;
      const by = this.ys[idxB]!;
      const bz = this.zs[idxB]!;

      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const abLenSq = abx * abx + aby * aby + abz * abz;
      let t = 0;
      if (abLenSq > 1e-8) {
        t = ((targetPos.x - ax) * abx + (targetPos.y - ay) * aby + (targetPos.z - az) * abz) / abLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }

      const cx = ax + abx * t;
      const cy = ay + aby * t;
      const cz = az + abz * t;

      const dx = targetPos.x - cx;
      const dy = targetPos.y - cy;
      const dz = targetPos.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        bestX = cx;
        bestY = cy;
        bestZ = cz;
        found = true;
      }
    }

    if (!found) return MISS_RESULT;

    const hitPt = outHitPoint ?? this.hitPointScratch;
    hitPt.set(bestX, bestY, bestZ);
    this.hitResultScratch.hitPoint = hitPt;
    return this.hitResultScratch;
  }

  private pushStation(
    x: number,
    y: number,
    z: number,
    energizedFlag: 0 | 1,
    brokenFlag: 0 | 1,
  ): void {
    let writeIdx: number;
    if (this.count < this.maxPoints) {
      writeIdx = (this.tail + this.count) % this.maxPoints;
      this.count++;
    } else {
      writeIdx = this.tail;
      this.tail = (this.tail + 1) % this.maxPoints;
    }
    this.xs[writeIdx] = x;
    this.ys[writeIdx] = y;
    this.zs[writeIdx] = z;
    this.ages[writeIdx] = 0;
    this.energized[writeIdx] = energizedFlag;
    this.broken[writeIdx] = brokenFlag;
  }
}
