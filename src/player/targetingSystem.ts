import * as THREE from 'three';
import type { AutoLockMode, TargetingMode } from '../ui/settingsStore.ts';

export type TargetKind =
  | 'enforcer'
  | 'harvester'
  | 'builder'
  | 'relay_gate'
  | 'blueprint_vault'
  | 'structure'
  | 'ai_pilot'
  | 'remote_pilot'
  | 'sovereign_core'
  | 'sovereign_pylon';

export interface TargetableEntity {
  readonly id: string;
  readonly label: string;
  readonly kind: TargetKind;
  readonly accentColor: string;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly hp: number;
  readonly maxHp: number;
  readonly hostile: boolean;
  readonly hitRadius: number;
}

export interface ScreenLockMarker {
  readonly id: string;
  readonly label: string;
  readonly kind: TargetKind;
  readonly accentColor: string;
  readonly hardLocked: boolean;
  readonly hostile: boolean;
  readonly hpRatio: number;
  readonly distance: number;
  readonly onScreen: boolean;
  /** Viewport normalized coordinates [0..1] for CSS positioning. */
  readonly screenX: number;
  readonly screenY: number;
  /** Optional predictive intercept lead pip [0..1] in 'predictive' targeting mode. */
  readonly leadVisible: boolean;
  readonly leadX: number;
  readonly leadY: number;
}

export interface ThreatEdgeChevron {
  readonly id: string;
  readonly accentColor: string;
  /** Clockwise angle in radians around screen center (0 = right, PI/2 = down). */
  readonly angleRad: number;
  readonly distance: number;
}

export interface TargetingHudSnapshot {
  readonly mode: TargetingMode;
  readonly autoLockMode: AutoLockMode;
  readonly locked: ScreenLockMarker | null;
  readonly secondaryLocks?: readonly ScreenLockMarker[];
  readonly offscreenThreats: readonly ThreatEdgeChevron[];
}

export interface FiringSolution {
  readonly aimPoint: THREE.Vector3;
  readonly homingTargetId: string | null;
}

/**
 * Exact quadratic ballistic intercept solver: finds the future 3D point where a projectile
 * travelling at `projectileSpeed` from `shooterPos` intercepts a target moving with `targetVel`.
 * Falls back cleanly to targetPos if target outruns projectile or is stationary.
 */
export function computeInterceptPoint(
  shooterPos: THREE.Vector3,
  projectileSpeed: number,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  const rx = targetPos.x - shooterPos.x;
  const ry = targetPos.y - shooterPos.y;
  const rz = targetPos.z - shooterPos.z;

  const vx = targetVel.x;
  const vy = targetVel.y;
  const vz = targetVel.z;

  if (!Number.isFinite(projectileSpeed) || projectileSpeed >= 1e5) {
    return out.copy(targetPos);
  }
  const vSq = vx * vx + vy * vy + vz * vz;
  const sSq = projectileSpeed * projectileSpeed;
  if (vSq < 1e-4 || sSq <= 1e-4) {
    return out.copy(targetPos);
  }

  const a = vSq - sSq;
  const b = 2 * (rx * vx + ry * vy + rz * vz);
  const c = rx * rx + ry * ry + rz * rz;

  let t = 0;
  if (Math.abs(a) < 1e-4) {
    if (Math.abs(b) > 1e-4) {
      t = -c / b;
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const t1 = (-b - sqrtDisc) / (2 * a);
      const t2 = (-b + sqrtDisc) / (2 * a);
      if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
      else if (t1 > 0) t = t1;
      else if (t2 > 0) t = t2;
    }
  }

  // Clamp lead horizon to sensible projectile lifetime (<= 1.6s)
  const clampedT = Math.max(0, Math.min(t, 1.6));
  return out.set(
    targetPos.x + vx * clampedT,
    targetPos.y + vy * clampedT,
    targetPos.z + vz * clampedT,
  );
}

const MAX_LOCK_RANGE = 175;
const AUTO_CONE_COS = Math.cos((24 * Math.PI) / 180); // generous 24-degree half-cone
const AIRBORNE_CONE_COS = Math.cos((32 * Math.PI) / 180); // extra upward elevation tolerance for airborne targets
const DEFAULT_MULTI_LOCK_CONE_DEG = 34;

/**
 * Dual-mode onboard vector fire-control system supporting:
 * - Soft Auto-Lock Cone + Tab Hard-Lock cycling + Q clear
 * - 'homing' (curved Tron seeking arcs), 'predictive' (auto-computed intercept lead), and 'manual'
 * - 3D-to-2D projected lock bracket, lead pip, and off-screen hostile edge chevrons
 */
export class TargetingSystem {
  private targetingMode: TargetingMode = 'homing';
  private autoLockMode: AutoLockMode = 'autoCone';
  private lockRangeMultiplier = 1.0;

  private hardLockedId: string | null = null;
  private softLockedId: string | null = null;
  private latestTargets: readonly TargetableEntity[] = [];

  private readonly tmpProj = new THREE.Vector3();
  private readonly tmpLead = new THREE.Vector3();
  private readonly tmpCamDir = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();
  private readonly tmpCamSpace = new THREE.Vector3();

  setOptions(targetingMode: TargetingMode, autoLockMode: AutoLockMode): void {
    this.targetingMode = targetingMode;
    this.autoLockMode = autoLockMode;
    if (targetingMode === 'manual') {
      this.hardLockedId = null;
      this.softLockedId = null;
    } else if (autoLockMode === 'tabOnly') {
      this.softLockedId = null;
    }
  }

  /** Scales maximum target lock-on range cleanly (e.g. Architects standoff lockRangeMultiplier). */
  setLockRangeMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this.lockRangeMultiplier = Math.max(0.5, Math.min(2.0, mult));
    }
  }

  get effectiveMaxLockRange(): number {
    return MAX_LOCK_RANGE * this.lockRangeMultiplier;
  }

  get mode(): TargetingMode {
    return this.targetingMode;
  }

  get autoLock(): AutoLockMode {
    return this.autoLockMode;
  }

  get activeTargetId(): string | null {
    if (this.targetingMode === 'manual') return null;
    return this.hardLockedId ?? this.softLockedId;
  }

  get isHardLocked(): boolean {
    return this.targetingMode !== 'manual' && this.hardLockedId !== null;
  }

  clearLock(): void {
    this.hardLockedId = null;
    this.softLockedId = null;
  }

  /**
   * Cycles Tab hard-lock across available targets in range, prioritizing hostile Enforcers,
   * then nearby Harvesters/Builders, ordered by proximity & forward alignment.
   */
  cycleTabLock(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    targets: readonly TargetableEntity[] = this.latestTargets,
  ): TargetableEntity | null {
    if (this.targetingMode === 'manual') return null;

    camera.getWorldDirection(this.tmpCamDir);
    const maxLockRange = this.effectiveMaxLockRange;
    const ranked = targets
      .map((t) => {
        const dist = playerPos.distanceTo(t.position);
        this.tmpToTarget.subVectors(t.position, camera.position).normalize();
        const align = this.tmpCamDir.dot(this.tmpToTarget);
        return { target: t, dist, align };
      })
      .filter((entry) => entry.dist <= maxLockRange)
      .sort((a, b) => {
        if (a.target.hostile !== b.target.hostile) return a.target.hostile ? -1 : 1;
        // Prefer targets roughly ahead and close
        const scoreA = a.dist - a.align * 45;
        const scoreB = b.dist - b.align * 45;
        return scoreA - scoreB;
      });

    if (ranked.length === 0) {
      this.hardLockedId = null;
      return null;
    }

    const currentIdx = this.hardLockedId
      ? ranked.findIndex((r) => r.target.id === this.hardLockedId)
      : -1;
    const nextIdx = (currentIdx + 1) % ranked.length;
    const picked = ranked[nextIdx]!.target;
    this.hardLockedId = picked.id;
    return picked;
  }

  /** Looks up the live entity for the current active lock (hard or soft). */
  getLockedEntity(targets: readonly TargetableEntity[] = this.latestTargets): TargetableEntity | null {
    const id = this.activeTargetId;
    if (!id) return null;
    return targets.find((t) => t.id === id) ?? null;
  }

  /** Resolves the live world position of an entity by ID (used by homing bolts each frame). */
  resolveTargetPosition(id: string, out: THREE.Vector3): boolean {
    const entity = this.latestTargets.find((t) => t.id === id);
    if (!entity) return false;
    out.copy(entity.position);
    return true;
  }

  /**
   * Re-acquires a live target inside the reflected cone after a mirror/indestructible ricochet
   * so Homing Arc bank shots cleanly curve into enemies or Relay Gates around corners.
   */
  findRicochetTarget(
    origin: THREE.Vector3,
    reflectedDir: THREE.Vector3,
    maxRange = 120,
    maxConeDeg = 32,
    targets: readonly TargetableEntity[] = this.latestTargets,
  ): string | null {
    const dirLen = reflectedDir.length();
    if (dirLen < 1e-6 || targets.length === 0) return null;

    this.tmpCamDir.copy(reflectedDir).divideScalar(dirLen);
    const minCos = Math.cos((maxConeDeg * Math.PI) / 180);

    let bestId: string | null = null;
    let bestScore = Infinity;

    for (const t of targets) {
      this.tmpToTarget.subVectors(t.position, origin);
      const dist = this.tmpToTarget.length();
      if (dist < 1.5 || dist > maxRange) continue;
      this.tmpToTarget.divideScalar(dist);

      const cosAng = this.tmpCamDir.dot(this.tmpToTarget);
      if (cosAng < minCos) continue;

      const anglePenalty = (1 - cosAng) * 320;
      const roleBonus = t.hostile ? -60 : t.kind === 'relay_gate' ? -25 : 0;
      const score = anglePenalty + dist * 0.55 + roleBonus;
      if (score < bestScore) {
        bestScore = score;
        bestId = t.id;
      }
    }

    return bestId;
  }

  /** Computes the firing aim point & optional homing ID based on the selected targeting mode. */
  computeFiringSolution(
    muzzlePos: THREE.Vector3,
    boltSpeed: number,
    fallbackAimPoint: THREE.Vector3,
  ): FiringSolution {
    if (this.targetingMode === 'manual') {
      return { aimPoint: fallbackAimPoint.clone(), homingTargetId: null };
    }
    const target = this.getLockedEntity();
    if (!target) {
      return { aimPoint: fallbackAimPoint.clone(), homingTargetId: null };
    }

    const lead = computeInterceptPoint(
      muzzlePos,
      boltSpeed,
      target.position,
      target.velocity,
      new THREE.Vector3(),
    );

    if (this.targetingMode === 'homing') {
      return {
        aimPoint: lead,
        homingTargetId: target.id,
      };
    }

    // 'predictive': straight high-speed bolt aimed squarely at exact intercept lead point
    return {
      aimPoint: lead,
      homingTargetId: null,
    };
  }

  /**
   * Acquires up to `maxCount` distinct targets inside the forward `maxConeDeg` half-cone
   * for Delta Wing's 3-bolt Shatter Salvo, prioritizing the active primary lock and hostiles.
   */
  acquireMultiLockTargets(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    maxCount = 3,
    maxConeDeg = DEFAULT_MULTI_LOCK_CONE_DEG,
    targets: readonly TargetableEntity[] = this.latestTargets,
  ): TargetableEntity[] {
    if (this.targetingMode === 'manual' || maxCount <= 0 || targets.length === 0) {
      return [];
    }

    camera.getWorldDirection(this.tmpCamDir);
    const minCos = Math.cos((maxConeDeg * Math.PI) / 180);
    const primaryId = this.activeTargetId;
    const maxLockRange = this.effectiveMaxLockRange;

    const scored: Array<{ entity: TargetableEntity; score: number }> = [];
    for (const t of targets) {
      const dist = playerPos.distanceTo(t.position);
      if (dist > maxLockRange) continue;
      this.tmpToTarget.subVectors(t.position, camera.position);
      const len = this.tmpToTarget.length();
      if (len < 1e-4) continue;
      this.tmpToTarget.divideScalar(len);
      const cosAng = this.tmpCamDir.dot(this.tmpToTarget);
      if (cosAng < minCos && t.id !== primaryId) continue;

      const primaryBonus = t.id === primaryId ? -1000 : 0;
      const anglePenalty = (1 - Math.max(-1, cosAng)) * 360;
      const roleBonus = t.hostile ? -90 : t.kind === 'harvester' ? -20 : 0;
      scored.push({ entity: t, score: primaryBonus + anglePenalty + dist * 0.45 + roleBonus });
    }

    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, maxCount).map((entry) => entry.entity);
  }

  private buildScreenLockMarker(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    boltSpeed: number,
    entity: TargetableEntity,
  ): ScreenLockMarker {
    const proj = this.projectToViewport(camera, entity.position);
    const leadWorld = computeInterceptPoint(
      playerPos,
      boltSpeed,
      entity.position,
      entity.velocity,
      this.tmpLead,
    );
    const leadProj = this.projectToViewport(camera, leadWorld);
    const showLead =
      this.targetingMode === 'predictive' &&
      leadProj.onScreen &&
      Number.isFinite(boltSpeed) &&
      boltSpeed < 1e5 &&
      entity.velocity.lengthSq() > 1.5;

    return {
      id: entity.id,
      label: entity.label,
      kind: entity.kind,
      accentColor: entity.accentColor,
      hardLocked: this.hardLockedId === entity.id,
      hostile: entity.hostile,
      hpRatio: entity.maxHp > 0 ? Math.max(0, Math.min(1, entity.hp / entity.maxHp)) : 1,
      distance: playerPos.distanceTo(entity.position),
      onScreen: proj.onScreen,
      screenX: proj.x,
      screenY: proj.y,
      leadVisible: showLead,
      leadX: leadProj.x,
      leadY: leadProj.y,
    };
  }

  /**
   * Updates soft-lock acquisition, validates hard-lock persistence, and computes
   * screen-space HUD markers, optional multi-lock diamonds, & off-screen hostile chevrons.
   */
  update(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    boltSpeed: number,
    targets: readonly TargetableEntity[],
    options?: { multiLockCount?: number; multiLockConeDeg?: number },
  ): TargetingHudSnapshot {
    this.latestTargets = targets;
    const maxLockRange = this.effectiveMaxLockRange;

    if (this.targetingMode === 'manual') {
      this.hardLockedId = null;
      this.softLockedId = null;
    } else {
      // Drop hard lock if target died or fled far out of range
      if (this.hardLockedId !== null) {
        const hard = targets.find((t) => t.id === this.hardLockedId);
        if (!hard || playerPos.distanceTo(hard.position) > maxLockRange * 1.15) {
          this.hardLockedId = null;
        }
      }

      // Soft auto-lock inside forward screen cone (with extra upward elevation tolerance for airborne flyers)
      if (this.hardLockedId === null && this.autoLockMode === 'autoCone') {
        camera.getWorldDirection(this.tmpCamDir);
        let bestId: string | null = null;
        let bestScore = Infinity;

        for (const t of targets) {
          const dist = playerPos.distanceTo(t.position);
          if (dist > maxLockRange) continue;
          this.tmpToTarget.subVectors(t.position, camera.position).normalize();
          const cosAng = this.tmpCamDir.dot(this.tmpToTarget);
          const isAirborneAbove = t.position.y > playerPos.y + 4.5 && this.tmpToTarget.y > 0.05;
          const requiredCos = isAirborneAbove ? AIRBORNE_CONE_COS : AUTO_CONE_COS;
          if (cosAng < requiredCos) continue;

          // Strongly prioritize hostile attackers, then centeredness & proximity
          const anglePenalty = (1 - cosAng) * 420;
          const roleBonus = t.hostile ? -90 : t.kind === 'harvester' ? -20 : 0;
          const score = anglePenalty + dist * 0.45 + roleBonus;
          if (score < bestScore) {
            bestScore = score;
            bestId = t.id;
          }
        }
        this.softLockedId = bestId;
      } else if (this.autoLockMode === 'tabOnly') {
        this.softLockedId = null;
      }
    }

    // Project active primary lock marker + optional secondary multi-lock diamonds
    let lockedMarker: ScreenLockMarker | null = null;
    const lockedEntity = this.getLockedEntity(targets);
    if (lockedEntity) {
      lockedMarker = this.buildScreenLockMarker(camera, playerPos, boltSpeed, lockedEntity);
    }

    const multiLockCount = options?.multiLockCount ?? 1;
    const multiLockConeDeg = options?.multiLockConeDeg ?? DEFAULT_MULTI_LOCK_CONE_DEG;
    const secondaryLocks: ScreenLockMarker[] = [];
    if (multiLockCount > 1 && this.targetingMode !== 'manual') {
      const multi = this.acquireMultiLockTargets(
        camera,
        playerPos,
        multiLockCount,
        multiLockConeDeg,
        targets,
      );
      for (const ent of multi) {
        if (lockedEntity && ent.id === lockedEntity.id) continue;
        const marker = this.buildScreenLockMarker(camera, playerPos, boltSpeed, ent);
        if (marker.onScreen) {
          secondaryLocks.push(marker);
        }
      }
    }

    // Project off-screen directional threat chevrons for hostile Enforcers
    const offscreenThreats: ThreatEdgeChevron[] = [];
    for (const t of targets) {
      if (!t.hostile) continue;
      const dist = playerPos.distanceTo(t.position);
      if (dist > maxLockRange * 1.2) continue;
      const proj = this.projectToViewport(camera, t.position);
      if (proj.onScreen) continue;

      this.tmpCamSpace.copy(t.position).applyMatrix4(camera.matrixWorldInverse);
      // Camera space: +X right, +Y up, -Z forward -> screen angle clockwise from +X
      const angleRad = Math.atan2(-this.tmpCamSpace.y, this.tmpCamSpace.x);
      offscreenThreats.push({
        id: t.id,
        accentColor: t.accentColor,
        angleRad,
        distance: dist,
      });
    }

    return {
      mode: this.targetingMode,
      autoLockMode: this.autoLockMode,
      locked: lockedMarker,
      secondaryLocks,
      offscreenThreats,
    };
  }

  private projectToViewport(
    camera: THREE.Camera,
    worldPos: THREE.Vector3,
  ): { x: number; y: number; onScreen: boolean } {
    this.tmpProj.copy(worldPos).project(camera);
    const inFront = this.tmpProj.z >= -1 && this.tmpProj.z <= 1;
    const x = this.tmpProj.x * 0.5 + 0.5;
    const y = -this.tmpProj.y * 0.5 + 0.5;
    const onScreen = inFront && x >= 0.03 && x <= 0.97 && y >= 0.04 && y <= 0.96;
    return { x, y, onScreen };
  }
}
