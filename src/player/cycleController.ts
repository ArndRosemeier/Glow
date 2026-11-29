import * as THREE from 'three';
import { EnergyPool } from './energyPool.ts';
import {
  DEREZZ_Y,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type GameMode,
  type PlayerFormId,
  type PlayerInputState,
  type RunTelemetry,
  type RunTelemetrySummary,
  type SurfaceSample,
  type WorldQuery,
} from './types.ts';

export interface DerezzEvent {
  readonly mode: GameMode;
  readonly position: THREE.Vector3;
  readonly respawnPosition: THREE.Vector3;
}

export interface MorphResult {
  readonly ok: boolean;
  readonly reason?: 'game_over' | 'same_form' | 'cooldown' | 'insufficient_energy';
  readonly previousForm: PlayerFormId;
  readonly currentForm: PlayerFormId;
}

export interface CycleControllerCallbacks {
  onBoostStart?: () => void;
  onJump?: () => void;
  onFormMorph?: (prevForm: PlayerFormId, nextForm: PlayerFormId, position: THREE.Vector3) => void;
  onDamage?: (amount: number, remainingIntegrity: number) => void;
  onDerezz?: (event: DerezzEvent) => void;
  onRogueGameOver?: (summary: RunTelemetrySummary) => void;
  onBiomeChange?: (biomeId: string) => void;
}

export interface CycleControllerOptions {
  energyPool?: EnergyPool;
  mode?: GameMode;
  spawnPosition?: THREE.Vector3;
  spawnYaw?: number;
  callbacks?: CycleControllerCallbacks;
}

const CRUISE_MAX_SPEED = 46;
const BOOST_MAX_SPEED = 82;
const REVERSE_MAX_SPEED = 16;
const CRUISE_ACCEL = 36;
const BOOST_ACCEL = 78;
const BRAKE_DECEL = 54;
const COAST_DRAG = 14;
const BOOST_ENERGY_RATE = 28;
const BOOST_LOCKOUT_SEC = 1.15;
const JUMP_ENERGY_COST = 12;
const JUMP_LOCKOUT_SEC = 0.65;
const JUMP_IMPULSE = 17.5;
const COYOTE_TIME_SEC = 0.14;
const GRAVITY = 38;
const MAX_BANK_ANGLE = 0.42;
const SAFE_RECORD_INTERVAL_SEC = 0.35;
const MAX_INTEGRITY = 100;
const INTEGRITY_REGEN_DELAY_SEC = 4.0;
const INTEGRITY_REGEN_RATE = 10;

export const CYCLE_HEAD_CLEARANCE = 2.15;
export const MORPH_ENERGY_COST = 22;
export const MORPH_LOCKOUT_SEC = 1.4;
export const MORPH_COOLDOWN_SEC = 0.45;

export const FORM_COLLISION_RADIUS: Record<PlayerFormId, number> = {
  cycle: 1.45,
  hover_prism: 1.5,
  delta_wing: 1.85,
  siege_monolith: 1.9,
};

export const FORM_HEAD_CLEARANCE: Record<PlayerFormId, number> = {
  cycle: CYCLE_HEAD_CLEARANCE,
  hover_prism: 2.35,
  delta_wing: 1.75,
  siege_monolith: 3.45,
};

interface GroundFormTuning {
  readonly cruiseMax: number;
  readonly boostMax: number;
  readonly reverseMax: number;
  readonly cruiseAccel: number;
  readonly boostAccel: number;
  readonly brakeDecel: number;
  readonly coastDrag: number;
  readonly boostEnergyRate: number;
  readonly boostLockoutSec: number;
  readonly expressMult: number;
  readonly gradeCruisePenalty: number;
  readonly gradeAccelPenalty: number;
  readonly baseTurnRate: number;
  readonly speedTurnDamp: number;
  readonly maxBank: number;
  readonly canJump: boolean;
  readonly collisionRadius: number;
  readonly headClearance: number;
  readonly ceilingProbeRadius: number;
  readonly passHeightToWallResolver: boolean;
  readonly minClimbNormalY: number;
  readonly talusMinNy: number;
  readonly talusMaxNy: number;
}

const CYCLE_GROUND_TUNING: GroundFormTuning = {
  cruiseMax: CRUISE_MAX_SPEED,
  boostMax: BOOST_MAX_SPEED,
  reverseMax: REVERSE_MAX_SPEED,
  cruiseAccel: CRUISE_ACCEL,
  boostAccel: BOOST_ACCEL,
  brakeDecel: BRAKE_DECEL,
  coastDrag: COAST_DRAG,
  boostEnergyRate: BOOST_ENERGY_RATE,
  boostLockoutSec: BOOST_LOCKOUT_SEC,
  expressMult: 1.14,
  gradeCruisePenalty: 14.0,
  gradeAccelPenalty: 18.0,
  baseTurnRate: 2.35,
  speedTurnDamp: 0.72,
  maxBank: MAX_BANK_ANGLE,
  canJump: true,
  collisionRadius: FORM_COLLISION_RADIUS.cycle,
  headClearance: FORM_HEAD_CLEARANCE.cycle,
  ceilingProbeRadius: 0.95,
  passHeightToWallResolver: false,
  minClimbNormalY: 0.68,
  talusMinNy: 0.58,
  talusMaxNy: 0.76,
};

const SIEGE_GROUND_TUNING: GroundFormTuning = {
  cruiseMax: 28,
  boostMax: 40,
  reverseMax: 12,
  cruiseAccel: 28,
  boostAccel: 46,
  brakeDecel: 48,
  coastDrag: 18,
  boostEnergyRate: 20,
  boostLockoutSec: 1.0,
  expressMult: 1.1,
  gradeCruisePenalty: 3.5,
  gradeAccelPenalty: 4.5,
  baseTurnRate: 1.78,
  speedTurnDamp: 0.36,
  maxBank: 0.1,
  canJump: false,
  collisionRadius: FORM_COLLISION_RADIUS.siege_monolith,
  headClearance: FORM_HEAD_CLEARANCE.siege_monolith,
  ceilingProbeRadius: 1.15,
  passHeightToWallResolver: true,
  minClimbNormalY: 0.52,
  talusMinNy: 0.42,
  talusMaxNy: 0.62,
};

const HOVER_CRUISE_SPEED = 34;
const HOVER_BOOST_SPEED = 58;
const HOVER_REVERSE_SPEED = 24;
const HOVER_VERTICAL_SPEED = 22;
const HOVER_FLOOR_CUSHION = 1.35;
const HOVER_BOOST_ENERGY_RATE = 24;
const HOVER_BOOST_LOCKOUT_SEC = 1.05;

const DELTA_MIN_AIRSPEED = 42;
const DELTA_CRUISE_SPEED = 56;
const DELTA_BOOST_SPEED = 92;
const DELTA_MAX_PITCH = 0.68;
const DELTA_MAX_BANK = 0.72;
const DELTA_FLOOR_CUSHION = 1.4;
const DELTA_BOOST_ENERGY_RATE = 26;
const DELTA_BOOST_LOCKOUT_SEC = 1.1;

/**
 * Multi-form physics controller supporting on-the-fly morphing across all 4 autonomous forms:
 * Vector Cycle (ground/ramp), Hover Prism (6-DOF hover), Delta Wing (3D flight),
 * and Siege Monolith (heavy armored quadruped walker with 50% damage reduction).
 */
export class CycleController {
  readonly energyPool: EnergyPool;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly forward = new THREE.Vector3(0, 0, -1);
  readonly surfaceNormal = new THREE.Vector3(0, 1, 0);
  readonly lastSafePosition = new THREE.Vector3();

  readonly telemetry: RunTelemetry = {
    distanceTravelled: 0,
    boltsFired: 0,
    topSpeed: 0,
    elapsedSeconds: 0,
    biomesVisited: new Set<string>(),
    currentBiomeId: '',
  };

  private _mode: GameMode;
  private _activeFormId: PlayerFormId = 'cycle';
  private _morphCooldown = 0;
  private _morphFlash = 0;
  private _altitude = 0;

  private _yaw = 0;
  private _lastSafeYaw = 0;
  private _forwardSpeed = 0;
  private _bankAngle = 0;
  private _pitchAngle = 0;
  private _grounded = true;
  private _boosting = false;
  private _airtime = 0;
  private _coyoteTimer = COYOTE_TIME_SEC;
  private _jumpConsumed = false;
  private _safeRecordTimer = 0;
  private _respawnFlash = 0;
  private _integrity = MAX_INTEGRITY;
  private _combatRegenDelay = 0;
  private _damageFlash = 0;
  private _isGameOver = false;
  private _derezzCount = 0;
  private _surfaceType: SurfaceSample['surfaceType'] = 'highway';

  private readonly callbacks: CycleControllerCallbacks;
  private readonly spawnPosition = new THREE.Vector3(0, 0.2, 0);
  private readonly spawnYaw: number;
  private readonly prevPosition = new THREE.Vector3();
  private readonly tmpTargetNormal = new THREE.Vector3(0, 1, 0);

  constructor(options: CycleControllerOptions = {}) {
    this.energyPool = options.energyPool ?? new EnergyPool();
    this._mode = options.mode ?? 'sandbox';
    this.callbacks = options.callbacks ?? {};
    if (options.spawnPosition) {
      this.spawnPosition.copy(options.spawnPosition);
    }
    this.spawnYaw = options.spawnYaw ?? 0;
    this.resetRun(this.spawnPosition, this.spawnYaw);
  }

  get mode(): GameMode {
    return this._mode;
  }

  get activeFormId(): PlayerFormId {
    return this._activeFormId;
  }

  get morphCooldownRemaining(): number {
    return this._morphCooldown;
  }

  get morphFlash(): number {
    return this._morphFlash;
  }

  get altitude(): number {
    return this._altitude;
  }

  get yaw(): number {
    return this._yaw;
  }

  get lastSafeYaw(): number {
    return this._lastSafeYaw;
  }

  get isGameOver(): boolean {
    return this._isGameOver;
  }

  get grounded(): boolean {
    return this._grounded;
  }

  get boosting(): boolean {
    return this._boosting;
  }

  get speed(): number {
    if (this._activeFormId === 'delta_wing' || this._activeFormId === 'hover_prism') {
      return this.velocity.length();
    }
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get maxCruiseSpeed(): number {
    switch (this._activeFormId) {
      case 'hover_prism':
        return HOVER_CRUISE_SPEED;
      case 'delta_wing':
        return DELTA_CRUISE_SPEED;
      case 'siege_monolith':
        return SIEGE_GROUND_TUNING.cruiseMax;
      default:
        return CRUISE_MAX_SPEED;
    }
  }

  get maxBoostSpeed(): number {
    switch (this._activeFormId) {
      case 'hover_prism':
        return HOVER_BOOST_SPEED;
      case 'delta_wing':
        return DELTA_BOOST_SPEED;
      case 'siege_monolith':
        return SIEGE_GROUND_TUNING.boostMax;
      default:
        return BOOST_MAX_SPEED;
    }
  }

  get integrity(): number {
    return this._integrity;
  }

  get maxIntegrity(): number {
    return MAX_INTEGRITY;
  }

  setMode(mode: GameMode): void {
    this._mode = mode;
  }

  /**
   * Attempts an on-the-fly geometric morph into `targetFormId`.
   * Enforces energy cost (22 E), regen lockout (1.4s), cooldown (0.45s),
   * momentum carryover, and indoor floor/ceiling clearance clamping.
   */
  tryMorph(
    targetFormId: PlayerFormId,
    world: WorldQuery,
    options?: { free?: boolean },
  ): MorphResult {
    const prevForm = this._activeFormId;
    if (this._isGameOver) {
      return { ok: false, reason: 'game_over', previousForm: prevForm, currentForm: prevForm };
    }
    if (targetFormId === prevForm) {
      return { ok: false, reason: 'same_form', previousForm: prevForm, currentForm: prevForm };
    }

    const free = options?.free === true;
    if (!free && this._morphCooldown > 0) {
      return { ok: false, reason: 'cooldown', previousForm: prevForm, currentForm: prevForm };
    }
    if (!free && !this.energyPool.trySpend(MORPH_ENERGY_COST, MORPH_LOCKOUT_SEC)) {
      return {
        ok: false,
        reason: 'insufficient_energy',
        previousForm: prevForm,
        currentForm: prevForm,
      };
    }

    this._activeFormId = targetFormId;
    this._morphCooldown = free ? 0 : MORPH_COOLDOWN_SEC;
    this._morphFlash = 1.0;
    this._boosting = false;

    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    const hasFloor = surface.surfaceType !== 'abyss';
    const floorY = hasFloor ? surface.height : DEREZZ_Y + 4;
    const newHeadClearance = FORM_HEAD_CLEARANCE[targetFormId];
    const ceiling =
      world.sampleCeiling?.(
        this.position.x,
        this.position.y,
        this.position.z,
        FORM_COLLISION_RADIUS[targetFormId] * 0.65,
        newHeadClearance + 4.5,
      ) ?? null;

    const horizForwardX = -Math.sin(this._yaw);
    const horizForwardZ = -Math.cos(this._yaw);
    const carriedHoriz = this.velocity.x * horizForwardX + this.velocity.z * horizForwardZ;

    let minClearance = 0;
    if (targetFormId === 'hover_prism') {
      minClearance = HOVER_FLOOR_CUSHION;
      this._grounded = false;
      this._pitchAngle = 0;
      this.forward.set(horizForwardX, 0, horizForwardZ);
      this._forwardSpeed = clampScalar(carriedHoriz, -HOVER_REVERSE_SPEED, HOVER_BOOST_SPEED);
      this.velocity.set(
        horizForwardX * this._forwardSpeed,
        Math.max(this.velocity.y * 0.35, 2.4),
        horizForwardZ * this._forwardSpeed,
      );
      if (hasFloor && this.position.y < floorY + minClearance) {
        this.position.y = floorY + minClearance;
      }
    } else if (targetFormId === 'delta_wing') {
      minClearance = DELTA_FLOOR_CUSHION;
      this._grounded = false;
      this._pitchAngle = clampScalar(this._pitchAngle, -0.32, 0.32);
      const cosP = Math.cos(this._pitchAngle);
      const sinP = Math.sin(this._pitchAngle);
      this.forward.set(horizForwardX * cosP, sinP, horizForwardZ * cosP).normalize();
      this._forwardSpeed = Math.max(
        DELTA_MIN_AIRSPEED,
        clampScalar(Math.max(carriedHoriz, this.velocity.length()), 0, DELTA_BOOST_SPEED),
      );
      this.position.y += 2.6;
      this.velocity.set(
        horizForwardX * this._forwardSpeed,
        Math.max(this.velocity.y * 0.35, 3.0),
        horizForwardZ * this._forwardSpeed,
      );
    } else {
      const cap =
        targetFormId === 'siege_monolith' ? SIEGE_GROUND_TUNING.boostMax : BOOST_MAX_SPEED;
      const revCap =
        targetFormId === 'siege_monolith' ? SIEGE_GROUND_TUNING.reverseMax : REVERSE_MAX_SPEED;
      this._pitchAngle = 0;
      this.forward.set(horizForwardX, 0, horizForwardZ);
      this._forwardSpeed = clampScalar(carriedHoriz, -revCap, cap);
      this.velocity.x = horizForwardX * this._forwardSpeed;
      this.velocity.z = horizForwardZ * this._forwardSpeed;

      if (hasFloor && Math.abs(this.position.y - floorY) <= 0.65 && this.velocity.y <= 1.5) {
        this.position.y = floorY;
        this.velocity.y = 0;
        this._grounded = true;
      } else {
        this._grounded = false;
      }
    }

    // Clamp cleanly inside [floorY + minClearance, ceiling.height - newHeadClearance]
    const minY = hasFloor ? floorY + minClearance : this.position.y;
    if (ceiling) {
      const maxY = ceiling.height - newHeadClearance;
      if (hasFloor && maxY <= floorY) {
        this.position.y = floorY;
      } else if (maxY < minY) {
        this.position.y = Math.max(hasFloor ? floorY : maxY, maxY);
      } else {
        this.position.y = clampScalar(this.position.y, minY, maxY);
      }
      if (this.position.y >= maxY - 0.05 && this.velocity.y > 0) {
        this.velocity.y = 0;
      }
    } else if (hasFloor && this.position.y < minY) {
      this.position.y = minY;
    }

    this._surfaceType = surface.surfaceType;
    this.trackBiome(surface.biomeId);
    this._altitude = hasFloor
      ? Math.max(0, this.position.y - surface.height)
      : Math.max(0, this.position.y - DEREZZ_Y);

    this.callbacks.onFormMorph?.(prevForm, targetFormId, this.position.clone());
    return { ok: true, previousForm: prevForm, currentForm: targetFormId };
  }

  /**
   * Applies hostile Enforcer combat damage (0..100).
   * Siege Monolith armored hull applies exact 50% damage reduction.
   * Triggers recompile or Rogue permadeath at 0.
   */
  applyDamage(amount: number): boolean {
    if (this._isGameOver || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    const multiplier = this._activeFormId === 'siege_monolith' ? 0.5 : 1.0;
    const effective = amount * multiplier;
    this._integrity = Math.max(0, this._integrity - effective);
    this._combatRegenDelay = INTEGRITY_REGEN_DELAY_SEC;
    this._damageFlash = 1.0;
    this.callbacks.onDamage?.(effective, this._integrity);
    if (this._integrity <= 0) {
      this.handleDerezz();
      return true;
    }
    return false;
  }

  /** Records one or more projectile launches in run telemetry. */
  recordBoltFired(count = 1): void {
    this.telemetry.boltsFired += Math.max(1, Math.floor(count));
  }

  /** Shared internal helper resetting motion pose without touching run telemetry. */
  private snapMotionPose(pos: THREE.Vector3, yaw: number, normal?: THREE.Vector3): void {
    this.position.copy(pos);
    this.prevPosition.copy(pos);
    this._yaw = yaw;
    this.velocity.set(0, 0, 0);
    this.forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (normal && normal.lengthSq() > 1e-6) {
      this.surfaceNormal.copy(normal).normalize();
    } else {
      this.surfaceNormal.set(0, 1, 0);
    }
    this._forwardSpeed = 0;
    this._bankAngle = 0;
    this._pitchAngle = 0;
    this._grounded = this._activeFormId === 'cycle' || this._activeFormId === 'siege_monolith';
    this._boosting = false;
    this._airtime = 0;
    this._coyoteTimer = COYOTE_TIME_SEC;
    this._jumpConsumed = false;
  }

  /** Cleanly teleports the player onto a target world pose and updates its safe anchor. */
  teleport(
    pos: THREE.Vector3,
    yaw: number = this._yaw,
    surface?: SurfaceSample,
  ): void {
    this.snapMotionPose(pos, yaw, surface?.normal);
    if (this._activeFormId === 'hover_prism' && surface && surface.surfaceType !== 'abyss') {
      this.position.y = Math.max(this.position.y, surface.height + HOVER_FLOOR_CUSHION);
    } else if (this._activeFormId === 'delta_wing') {
      if (surface && surface.surfaceType !== 'abyss') {
        this.position.y = Math.max(this.position.y, surface.height + DELTA_FLOOR_CUSHION + 2.0);
      }
      this.setForwardSpeed(DELTA_CRUISE_SPEED);
    }
    this.lastSafePosition.copy(pos);
    this._lastSafeYaw = yaw;
    this._safeRecordTimer = 0;
    if (surface) {
      this._surfaceType = surface.surfaceType;
      this.trackBiome(surface.biomeId);
      this._altitude =
        surface.surfaceType !== 'abyss'
          ? Math.max(0, this.position.y - surface.height)
          : Math.max(0, this.position.y - DEREZZ_Y);
    }
  }

  /** Directly sets forward cruising velocity along the current heading (useful for scripted demos & testing). */
  setForwardSpeed(speed: number): void {
    const minSpeed = this._activeFormId === 'delta_wing' ? DELTA_MIN_AIRSPEED : -REVERSE_MAX_SPEED;
    const maxSpeed = this.maxBoostSpeed;
    this._forwardSpeed = clampScalar(speed, minSpeed, maxSpeed);
    this.velocity.set(
      this.forward.x * this._forwardSpeed,
      this.forward.y * this._forwardSpeed,
      this.forward.z * this._forwardSpeed,
    );
  }

  /** Triggers an instant Sandbox recompile to the last safe anchor (no-op in Rogue mode). */
  recompileToSafeAnchor(): boolean {
    if (this._mode !== 'sandbox' || this._isGameOver) return false;
    const target = this.lastSafePosition.clone();
    target.y += 0.25;
    this.snapMotionPose(target, this._lastSafeYaw);
    this._respawnFlash = 1.0;
    this._integrity = MAX_INTEGRITY;
    this._combatRegenDelay = 0;
    this._damageFlash = 0;
    this.energyPool.reset();
    return true;
  }

  /** Resets position, active form, physics state, energy pool, integrity, and run telemetry cleanly. */
  resetRun(spawnPos: THREE.Vector3 = this.spawnPosition, spawnYaw: number = this.spawnYaw): void {
    this._activeFormId = 'cycle';
    this._morphCooldown = 0;
    this._morphFlash = 0;
    this._altitude = 0;

    this.snapMotionPose(spawnPos, spawnYaw);
    this.lastSafePosition.copy(spawnPos);
    this._lastSafeYaw = spawnYaw;
    this._safeRecordTimer = 0;
    this._respawnFlash = 0;
    this._integrity = MAX_INTEGRITY;
    this._combatRegenDelay = 0;
    this._damageFlash = 0;
    this._isGameOver = false;
    this._derezzCount = 0;
    this._surfaceType = 'highway';

    this.energyPool.reset();

    this.telemetry.distanceTravelled = 0;
    this.telemetry.boltsFired = 0;
    this.telemetry.topSpeed = 0;
    this.telemetry.elapsedSeconds = 0;
    this.telemetry.biomesVisited.clear();
    this.telemetry.currentBiomeId = '';
  }

  /** Advances physics for the active form, energy/integrity regen, surface tracking, and derezz checks. */
  update(dt: number, input: PlayerInputState, world: WorldQuery): CycleMotionState {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (safeDt <= 0 || this._isGameOver) {
      return this.getState();
    }

    this.telemetry.elapsedSeconds += safeDt;
    if (this._morphCooldown > 0) {
      this._morphCooldown = Math.max(0, this._morphCooldown - safeDt);
    }
    if (this._morphFlash > 0) {
      this._morphFlash = Math.max(0, this._morphFlash - safeDt * 2.4);
    }
    if (this._respawnFlash > 0) {
      this._respawnFlash = Math.max(0, this._respawnFlash - safeDt * 1.5);
    }
    if (this._damageFlash > 0) {
      this._damageFlash = Math.max(0, this._damageFlash - safeDt * 2.4);
    }
    if (this._combatRegenDelay > 0) {
      this._combatRegenDelay = Math.max(0, this._combatRegenDelay - safeDt);
    } else if (this._integrity < MAX_INTEGRITY) {
      this._integrity = Math.min(MAX_INTEGRITY, this._integrity + INTEGRITY_REGEN_RATE * safeDt);
    }

    this.prevPosition.copy(this.position);

    switch (this._activeFormId) {
      case 'hover_prism':
        this.updateHoverPrism(safeDt, input, world);
        break;
      case 'delta_wing':
        this.updateDeltaWing(safeDt, input, world);
        break;
      case 'siege_monolith':
        this.updateGroundForm(safeDt, input, world, SIEGE_GROUND_TUNING);
        break;
      default:
        this.updateGroundForm(safeDt, input, world, CYCLE_GROUND_TUNING);
        break;
    }

    // Advance energy pool (regen blocked while boosting/locked out)
    if (!this._boosting) {
      this.energyPool.update(safeDt);
    }

    // Telemetry updates
    const stepDist = this.position.distanceTo(this.prevPosition);
    this.telemetry.distanceTravelled += stepDist;
    const currentSpeed = this.speed;
    if (currentSpeed > this.telemetry.topSpeed) {
      this.telemetry.topSpeed = currentSpeed;
    }

    // Emergency under-terrain bedrock rescue (NEVER triggers Rogue permadeath or damage):
    // world.sampleSurface(x, z, y, 0) returns height > y + 0.06 ONLY when zero floors exist below y.
    const bedrock = world.sampleSurface(this.position.x, this.position.z, this.position.y, 0);
    if (bedrock.surfaceType !== 'abyss' && this.position.y < bedrock.height - 0.05) {
      const headClear = FORM_HEAD_CLEARANCE[this._activeFormId];
      const rescueCeil = world.sampleCeiling?.(
        this.position.x,
        bedrock.height,
        this.position.z,
        0.85,
        headClear + 0.5,
      );
      const headroomClear = !rescueCeil || rescueCeil.height >= bedrock.height + headClear;
      if (bedrock.normal.y >= 0.65 && headroomClear) {
        this.position.y = bedrock.height + 0.05;
        this.velocity.y = Math.max(0, this.velocity.y);
        this._grounded = this._activeFormId === 'cycle' || this._activeFormId === 'siege_monolith';
      } else {
        this.position.set(
          this.lastSafePosition.x,
          this.lastSafePosition.y + 0.25,
          this.lastSafePosition.z,
        );
        this.velocity.set(0, 0, 0);
        this._forwardSpeed = 0;
        this._grounded = this._activeFormId === 'cycle' || this._activeFormId === 'siege_monolith';
      }
    }

    // Abyss Derezz check (Sandbox instant recompile vs. Rogue permadeath — ONLY over genuine abyss chasms)
    if (this.position.y < DEREZZ_Y && bedrock.surfaceType === 'abyss') {
      this.handleDerezz();
    }

    return this.getState();
  }

  /** Ground solver shared cleanly by Vector Cycle and Siege Monolith with per-form tuning. */
  private updateGroundForm(
    safeDt: number,
    input: PlayerInputState,
    world: WorldQuery,
    t: GroundFormTuning,
  ): void {
    const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    // 1. Boost handling
    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && (input.forward || this._forwardSpeed > 4);
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(
        t.boostEnergyRate,
        safeDt,
        t.boostLockoutSec,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    // 2. Non-inverted steering: A always turns left (CCW), D always turns right (CW)
    const speedRatio = clampScalar(Math.abs(this._forwardSpeed) / t.boostMax, 0, 1);
    const turnRate =
      (t.baseTurnRate - speedRatio * t.speedTurnDamp) * (this._grounded ? 1.0 : 0.58);
    this._yaw += steer * turnRate * safeDt;
    this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));

    const bankAuthority = clampScalar(Math.abs(this._forwardSpeed) / 14, 0.2, 1.0);
    const targetBank = steer * t.maxBank * bankAuthority;
    this._bankAngle += (targetBank - this._bankAngle) * expDampFactor(11, safeDt);

    // 3. Longitudinal acceleration, braking, coasting, boost thrust, and grade response
    const onExpressway = this._grounded && this._surfaceType === 'highway';
    const expressMult = onExpressway ? t.expressMult : 1.0;
    const grade = this._grounded
      ? clampScalar(
          -(this.forward.x * this.surfaceNormal.x + this.forward.z * this.surfaceNormal.z),
          -0.65,
          0.65,
        )
      : 0;
    const baseCruiseCap = t.cruiseMax * expressMult;
    const cruiseCap =
      baseCruiseCap - Math.max(0, grade) * t.gradeCruisePenalty + Math.max(0, -grade) * 11.0;
    const maxForward = (this._boosting ? t.boostMax : t.cruiseMax) * expressMult;
    if (onExpressway && !this.energyPool.isLockedOut && !this._boosting) {
      this.energyPool.restore(6.0 * safeDt);
    }
    if (this._boosting) {
      const boostAccel = Math.max(
        t.boostAccel * 0.62,
        t.boostAccel - Math.max(0, grade) * 8.0 + Math.max(0, -grade) * 10.0,
      );
      this._forwardSpeed = Math.min(maxForward, this._forwardSpeed + boostAccel * safeDt);
    } else if (throttle > 0) {
      if (this._forwardSpeed > cruiseCap) {
        this._forwardSpeed = Math.max(cruiseCap, this._forwardSpeed - 18 * safeDt);
      } else {
        const climbAccel = Math.max(12, t.cruiseAccel - grade * t.gradeAccelPenalty);
        this._forwardSpeed = Math.min(cruiseCap, this._forwardSpeed + climbAccel * safeDt);
      }
    } else if (throttle < 0) {
      const decel = this._forwardSpeed > 0 ? t.brakeDecel : t.cruiseAccel * 0.7;
      this._forwardSpeed = Math.max(-t.reverseMax, this._forwardSpeed - decel * safeDt);
    } else {
      const drag = t.coastDrag * safeDt;
      if (Math.abs(this._forwardSpeed) <= drag) {
        this._forwardSpeed = 0;
      } else {
        this._forwardSpeed -= Math.sign(this._forwardSpeed) * drag;
      }
      if (t.canJump && Math.abs(grade) > 0.12) {
        this._forwardSpeed = clampScalar(
          this._forwardSpeed - grade * 9.5 * safeDt,
          -t.reverseMax,
          baseCruiseCap + 8.0,
        );
      }
    }

    // 4. Jump / Electromagnetic Launch (Cycle only)
    if (!input.jump) {
      this._jumpConsumed = false;
    }
    const canJump = t.canJump && (this._grounded || this._coyoteTimer > 0) && !this._jumpConsumed;
    if (input.jump && canJump && this.energyPool.trySpend(JUMP_ENERGY_COST, JUMP_LOCKOUT_SEC)) {
      this.velocity.y = JUMP_IMPULSE;
      this._grounded = false;
      this._coyoteTimer = 0;
      this._jumpConsumed = true;
      this.callbacks.onJump?.();
    }

    // 5. Integrate horizontal & vertical velocity
    const targetVx = this.forward.x * this._forwardSpeed;
    const targetVz = this.forward.z * this._forwardSpeed;
    const grip = this._grounded ? 14 : 3.5;
    const gripAlpha = expDampFactor(grip, safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * gripAlpha;
    this.velocity.z += (targetVz - this.velocity.z) * gripAlpha;

    if (!this._grounded) {
      this.velocity.y -= GRAVITY * safeDt;
    }

    // 5b. 3D sub-stepped horizontal & vertical integration, wall collision, ramp tracking & bedrock clamp
    const stepX = this.velocity.x * safeDt;
    const stepZ = this.velocity.z * safeDt;
    const totalDist = Math.hypot(stepX, this.velocity.y * safeDt, stepZ);
    const subSteps = totalDist > 0.65 ? Math.min(16, Math.ceil(totalDist / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const subDt = safeDt * invSub;
    const downSnap = this._boosting ? 0.55 : 1.35;

    for (let s = 0; s < subSteps; s++) {
      const subPrevX = this.position.x;
      const subPrevY = this.position.y;
      const subPrevZ = this.position.z;

      this.position.x += this.velocity.x * subDt;
      this.position.y += this.velocity.y * subDt;
      this.position.z += this.velocity.z * subDt;

      const wallHit = t.passHeightToWallResolver
        ? world.resolveHorizontalCollision?.(
            this.position.x,
            this.position.y,
            this.position.z,
            t.collisionRadius,
            1.15,
            t.headClearance,
            t.minClimbNormalY + 0.02,
          )
        : world.resolveHorizontalCollision?.(
            this.position.x,
            this.position.y,
            this.position.z,
            t.collisionRadius,
          );
      if (wallHit) {
        this.position.x += wallHit.pushX;
        this.position.z += wallHit.pushZ;
        const inward = this.velocity.x * wallHit.normalX + this.velocity.z * wallHit.normalZ;
        if (inward < 0) {
          this.velocity.x -= wallHit.normalX * inward * 1.1;
          this.velocity.z -= wallHit.normalZ * inward * 1.1;
          this._forwardSpeed =
            this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      }

      // Per-substep swept surface + steep-slope + bedrock clamp (runs whether grounded OR airborne!)
      const subSurface = world.sampleSurface(
        this.position.x,
        this.position.z,
        Math.max(subPrevY, this.position.y),
        1.15,
      );
      if (subSurface.surfaceType !== 'abyss') {
        const dy = subSurface.height - this.position.y;
        if (
          this._grounded &&
          dy >= -downSnap &&
          dy <= 1.15 &&
          (subSurface.normal.y >= t.minClimbNormalY || dy < 0)
        ) {
          this.position.y = subSurface.height;
        } else if (
          subSurface.normal.y < t.minClimbNormalY &&
          this.position.y < subSurface.height - 0.05 &&
          subPrevY < subSurface.height - 0.05
        ) {
          // Side impact into unclimbable steep face: revert XZ and slide cleanly along mountain base
          this.position.x = subPrevX;
          this.position.z = subPrevZ;
          const nhLen = Math.hypot(subSurface.normal.x, subSurface.normal.z);
          if (nhLen > 1e-4) {
            const outX = subSurface.normal.x / nhLen;
            const outZ = subSurface.normal.z / nhLen;
            const inward = this.velocity.x * outX + this.velocity.z * outZ;
            if (inward < 0) {
              this.velocity.x -= outX * inward * 1.1;
              this.velocity.z -= outZ * inward * 1.1;
              this._forwardSpeed =
                this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
            }
          }
        } else {
          // Swept high-speed landing OR bedrock clamp (preserves viaduct underpasses & indoor decks)
          const crossedFloor =
            subPrevY >= subSurface.height - 0.15 &&
            this.position.y < subSurface.height &&
            this.velocity.y <= 0;
          let targetSurface: SurfaceSample | null = crossedFloor ? subSurface : null;
          if (!targetSurface) {
            const subBedrock = world.sampleSurface(
              this.position.x,
              this.position.z,
              this.position.y,
              0,
            );
            if (subBedrock.surfaceType !== 'abyss' && subBedrock.height > this.position.y + 0.06) {
              targetSurface = subBedrock;
            }
          }
          if (targetSurface) {
            this.position.y = targetSurface.height;
            this.velocity.y = Math.max(0, this.velocity.y);
            if (targetSurface.normal.y < t.minClimbNormalY) {
              const nhLen = Math.hypot(targetSurface.normal.x, targetSurface.normal.z);
              if (nhLen > 1e-4) {
                const downX = targetSurface.normal.x / nhLen;
                const downZ = targetSurface.normal.z / nhLen;
                const uphill = -(this.velocity.x * downX + this.velocity.z * downZ);
                if (uphill > 0) {
                  this.velocity.x += downX * uphill;
                  this.velocity.z += downZ * uphill;
                }
                const pushAccel = 26.0 * subDt;
                this.velocity.x += downX * pushAccel;
                this.velocity.z += downZ * pushAccel;
                this._forwardSpeed =
                  this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
              }
            }
          }
        }
      }
    }

    // 5c. Ceiling head-bump clearance with low-ceiling pinch-point guard
    this.applyCeilingClampWithPinchGuard(
      world,
      t.headClearance,
      t.ceilingProbeRadius,
      1.2,
      this.prevPosition.x,
      this.prevPosition.z,
      0,
      () => {
        this.velocity.y = Math.min(0, -this.velocity.y * 0.15);
      },
    );

    // 6. Height-aware surface sampling, grounding, slope alignment & talus slide-back
    const maxStepUp = this._grounded ? 1.15 : 0.45;
    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, maxStepUp);
    this._surfaceType = surface.surfaceType;
    this.trackBiome(surface.biomeId);

    const isDrivable = surface.surfaceType !== 'abyss';
    const snapMargin = this._grounded ? downSnap : 0.34;
    const underSnapMargin = this._grounded ? 1.2 : 0.45;
    const climbAllowed =
      surface.normal.y >= t.minClimbNormalY || surface.height <= this.position.y + 0.05;
    const hittingSurface =
      isDrivable &&
      climbAllowed &&
      this.position.y <= surface.height + snapMargin &&
      this.position.y >= surface.height - underSnapMargin &&
      this.velocity.y <= 2.5;

    if (hittingSurface) {
      this.position.y = surface.height;
      this.velocity.y = 0;
      this._grounded = true;
      this._airtime = 0;
      this._coyoteTimer = COYOTE_TIME_SEC;

      this.tmpTargetNormal.copy(surface.normal);
      if (this.tmpTargetNormal.lengthSq() < 1e-6) {
        this.tmpTargetNormal.set(0, 1, 0);
      } else {
        this.tmpTargetNormal.normalize();
      }
      this.surfaceNormal.lerp(this.tmpTargetNormal, expDampFactor(12, safeDt)).normalize();
      this._pitchAngle += (0 - this._pitchAngle) * expDampFactor(12, safeDt);

      // Talus slide-back on steep rocky flanks (disabled for Siege Monolith when ny >= 0.62)
      if (this.tmpTargetNormal.y >= t.talusMinNy && this.tmpTargetNormal.y < t.talusMaxNy) {
        const nhLen = Math.hypot(this.tmpTargetNormal.x, this.tmpTargetNormal.z);
        if (nhLen > 1e-4) {
          const downX = this.tmpTargetNormal.x / nhLen;
          const downZ = this.tmpTargetNormal.z / nhLen;
          const uphill = -(this.velocity.x * downX + this.velocity.z * downZ);
          if (uphill > 0) {
            this.velocity.x += downX * uphill * 0.85;
            this.velocity.z += downZ * uphill * 0.85;
          }
          const span = Math.max(0.05, t.talusMaxNy - t.talusMinNy);
          const steepness = clampScalar((t.talusMaxNy - this.tmpTargetNormal.y) / span, 0, 1);
          const slideAccel = (14.0 + steepness * 26.0) * safeDt;
          this.velocity.x += downX * slideAccel;
          this.velocity.z += downZ * slideAccel;
          this._forwardSpeed =
            this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      }

      this.maybeRecordSafeAnchor(safeDt, surface);
    } else {
      if (this._grounded) {
        this._grounded = false;
      }
      this._airtime += safeDt;
      this._coyoteTimer = Math.max(0, this._coyoteTimer - safeDt);
      this.surfaceNormal.lerp(this.tmpTargetNormal.set(0, 1, 0), expDampFactor(4, safeDt)).normalize();

      const velPitch = clampScalar(this.velocity.y * 0.014, -0.22, 0.24);
      const inputPitch = -throttle * 0.14;
      const targetPitch = clampScalar(velPitch + inputPitch, -0.28, 0.28);
      this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(7, safeDt);
    }

    this._altitude = isDrivable
      ? Math.max(0, this.position.y - surface.height)
      : Math.max(0, this.position.y - DEREZZ_Y);
  }

  /**
   * Clamps `this.position.y` below an overhead ceiling without ever shoving the player
   * underground at low ramp/slab pinch points (`ceiling.height - headClearance < floorY`).
   */
  private applyCeilingClampWithPinchGuard(
    world: WorldQuery,
    headClearance: number,
    probeRadius: number,
    extraSearchHeight: number,
    revertX: number,
    revertZ: number,
    floorPadding = 0,
    onHit?: () => void,
  ): boolean {
    const ceilingQueryY = Math.min(this.prevPosition.y, this.position.y);
    const ceilingSearchH =
      Math.max(0, this.position.y - ceilingQueryY) + headClearance + extraSearchHeight;
    const ceiling = world.sampleCeiling?.(
      this.position.x,
      ceilingQueryY,
      this.position.z,
      probeRadius,
      ceilingSearchH,
    );
    if (!ceiling || this.position.y + headClearance <= ceiling.height) {
      return false;
    }

    const maxAllowedY = ceiling.height - headClearance;
    const floorSample = world.sampleSurface(this.position.x, this.position.z, this.position.y, 0.35);
    const hasFloor = floorSample.surfaceType !== 'abyss';

    if (hasFloor && maxAllowedY < floorSample.height) {
      // Unpassable low pinch-point: revert XZ & cancel inward velocity rather than shoving underground
      const dx = this.position.x - revertX;
      const dz = this.position.z - revertZ;
      this.position.x = revertX;
      this.position.z = revertZ;
      const stepLen = Math.hypot(dx, dz);
      if (stepLen > 1e-5) {
        const dirX = dx / stepLen;
        const dirZ = dz / stepLen;
        const into = this.velocity.x * dirX + this.velocity.z * dirZ;
        if (into > 0) {
          this.velocity.x -= dirX * into;
          this.velocity.z -= dirZ * into;
        }
      } else {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
      this._forwardSpeed = this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
      const revertFloor = world.sampleSurface(revertX, revertZ, this.position.y, 0.35);
      if (revertFloor.surfaceType !== 'abyss' && this.position.y < revertFloor.height + floorPadding) {
        this.position.y = revertFloor.height + floorPadding;
      }
      if (this.velocity.y > 0) this.velocity.y = 0;
      return true;
    }

    const minFloorY = hasFloor ? floorSample.height + floorPadding : -Infinity;
    this.position.y = Math.max(minFloorY, Math.min(this.position.y, maxAllowedY));
    if (onHit) {
      onHit();
    } else if (this.velocity.y > 0) {
      this.velocity.y = 0;
    }
    return true;
  }

  /** Form 2 (Hover Prism): omnidirectional 6-DOF hover gliding cleanly over abyss chasms. */
  private updateHoverPrism(safeDt: number, input: PlayerInputState, world: WorldQuery): void {
    const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const verticalInput = (input.jump ? 1 : 0) - (input.descend ? 1 : 0);

    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && (throttle !== 0 || verticalInput !== 0 || this.speed > 4);
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(
        HOVER_BOOST_ENERGY_RATE,
        safeDt,
        HOVER_BOOST_LOCKOUT_SEC,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    const speedRatio = clampScalar(Math.abs(this._forwardSpeed) / HOVER_BOOST_SPEED, 0, 1);
    const turnRate = 2.65 - speedRatio * 0.55;
    this._yaw += steer * turnRate * safeDt;
    this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));

    const maxFwd = this._boosting ? HOVER_BOOST_SPEED : HOVER_CRUISE_SPEED;
    const targetSpeed =
      throttle > 0 ? maxFwd : throttle < 0 ? -HOVER_REVERSE_SPEED : 0;
    const accelLambda = throttle !== 0 ? (this._boosting ? 7.5 : 5.8) : 4.2;
    this._forwardSpeed += (targetSpeed - this._forwardSpeed) * expDampFactor(accelLambda, safeDt);

    const targetVx = this.forward.x * this._forwardSpeed;
    const targetVz = this.forward.z * this._forwardSpeed;
    const targetVy = verticalInput * HOVER_VERTICAL_SPEED;
    const moveAlpha = expDampFactor(8.5, safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * moveAlpha;
    this.velocity.z += (targetVz - this.velocity.z) * moveAlpha;
    this.velocity.y += (targetVy - this.velocity.y) * expDampFactor(9.5, safeDt);

    // Subtle visual tilt into motion & turn
    this._bankAngle += (steer * 0.28 - this._bankAngle) * expDampFactor(10, safeDt);
    const targetPitch = clampScalar(-throttle * 0.14 + verticalInput * 0.12, -0.24, 0.24);
    this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(9, safeDt);
    this.surfaceNormal.lerp(this.tmpTargetNormal.set(0, 1, 0), expDampFactor(8, safeDt)).normalize();

    const stepDist = this.velocity.length() * safeDt;
    const subSteps = stepDist > 0.65 ? Math.min(12, Math.ceil(stepDist / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const radius = FORM_COLLISION_RADIUS.hover_prism;
    const headClearance = FORM_HEAD_CLEARANCE.hover_prism;

    for (let s = 0; s < subSteps; s++) {
      const subPrevX = this.position.x;
      const subPrevZ = this.position.z;
      this.position.x += this.velocity.x * safeDt * invSub;
      this.position.y += this.velocity.y * safeDt * invSub;
      this.position.z += this.velocity.z * safeDt * invSub;

      const wallHit = world.resolveHorizontalCollision?.(
        this.position.x,
        this.position.y,
        this.position.z,
        radius,
        0.35,
        headClearance,
      );
      if (wallHit) {
        this.position.x += wallHit.pushX;
        this.position.z += wallHit.pushZ;
        const inward = this.velocity.x * wallHit.normalX + this.velocity.z * wallHit.normalZ;
        if (inward < 0) {
          this.velocity.x -= wallHit.normalX * inward * 1.05;
          this.velocity.z -= wallHit.normalZ * inward * 1.05;
          this._forwardSpeed =
            this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      }

      // Ceiling pinch-point clamp BEFORE floor cushion so Hover Prism never shoves underground
      const hitCeiling = this.applyCeilingClampWithPinchGuard(
        world,
        headClearance,
        1.0,
        1.5,
        subPrevX,
        subPrevZ,
        0,
      );

      // Per-substep floor cushion & bedrock clamp
      const subSurf = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
      if (subSurf.surfaceType !== 'abyss') {
        const minHoverY = hitCeiling ? subSurf.height : subSurf.height + HOVER_FLOOR_CUSHION;
        if (this.position.y < minHoverY) {
          this.position.y = minHoverY;
          if (this.velocity.y < 0) this.velocity.y = 0;
        }
      }
    }

    // Soft repulsor cushion above drivable surfaces; free glide over abyss chasms!
    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    this._surfaceType = surface.surfaceType;
    this.trackBiome(surface.biomeId);

    if (surface.surfaceType !== 'abyss') {
      const ceilingAbove = world.sampleCeiling?.(
        this.position.x,
        surface.height,
        this.position.z,
        1.0,
        headClearance + HOVER_FLOOR_CUSHION + 0.5,
      );
      const maxHoverUnderCeil = ceilingAbove ? ceilingAbove.height - headClearance : Infinity;
      const minHoverY = Math.max(
        surface.height,
        Math.min(surface.height + HOVER_FLOOR_CUSHION, maxHoverUnderCeil),
      );
      if (this.position.y < minHoverY) {
        this.position.y = minHoverY;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
      this._altitude = Math.max(0, this.position.y - surface.height);
      if (this._altitude < 45) {
        this.maybeRecordSafeAnchor(safeDt, surface);
      }
    } else {
      this._altitude = Math.max(0, this.position.y - DEREZZ_Y);
    }

    this._grounded = false;
    this._airtime += safeDt;
  }

  /** Form 3 (Delta Wing): true 3D banked flight with safe floor/ceiling/wall deflection. */
  private updateDeltaWing(safeDt: number, input: PlayerInputState, world: WorldQuery): void {
    const climb = input.forward || input.jump;
    const dive = input.backward || Boolean(input.descend);
    const pitchInput = (climb ? 1 : 0) - (dive ? 1 : 0);
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    // Afterburner surge (56 -> 92 m/s)
    const wasBoosting = this._boosting;
    if (input.boost) {
      this._boosting = this.energyPool.drainContinuous(
        DELTA_BOOST_ENERGY_RATE,
        safeDt,
        DELTA_BOOST_LOCKOUT_SEC,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    // Maintain continuous forward airspeed in [42..92 m/s]
    const targetSpeed = this._boosting ? DELTA_BOOST_SPEED : DELTA_CRUISE_SPEED;
    const speedLambda = this._boosting ? 5.2 : 3.4;
    this._forwardSpeed = clampScalar(
      Math.max(DELTA_MIN_AIRSPEED, this._forwardSpeed) +
        (targetSpeed - Math.max(DELTA_MIN_AIRSPEED, this._forwardSpeed)) *
          expDampFactor(speedLambda, safeDt),
      DELTA_MIN_AIRSPEED,
      DELTA_BOOST_SPEED,
    );

    // Smooth pitch climb/dive (+0.68 / -0.68 rad) with neutral auto-leveling
    const targetPitch = pitchInput * DELTA_MAX_PITCH;
    const pitchLambda = pitchInput !== 0 ? 5.8 : 4.0;
    this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(pitchLambda, safeDt);
    this._pitchAngle = clampScalar(this._pitchAngle, -DELTA_MAX_PITCH, DELTA_MAX_PITCH);

    // Banked aerodynamic turn (±0.72 rad roll)
    const targetBank = steer * DELTA_MAX_BANK;
    this._bankAngle += (targetBank - this._bankAngle) * expDampFactor(7.2, safeDt);
    this._yaw += steer * 1.9 * safeDt;

    const cosP = Math.cos(this._pitchAngle);
    const sinP = Math.sin(this._pitchAngle);
    this.forward.set(-Math.sin(this._yaw) * cosP, sinP, -Math.cos(this._yaw) * cosP).normalize();

    const targetVx = this.forward.x * this._forwardSpeed;
    const targetVy = this.forward.y * this._forwardSpeed;
    const targetVz = this.forward.z * this._forwardSpeed;
    const velAlpha = expDampFactor(8.5, safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * velAlpha;
    this.velocity.y += (targetVy - this.velocity.y) * velAlpha;
    this.velocity.z += (targetVz - this.velocity.z) * velAlpha;

    this.surfaceNormal.lerp(this.tmpTargetNormal.set(0, 1, 0), expDampFactor(8, safeDt)).normalize();

    // Sub-stepped 3D integration with safe floor skim, ceiling skim & glancing wall deflection
    const totalStep = this.velocity.length() * safeDt;
    const subSteps = totalStep > 0.65 ? Math.min(16, Math.ceil(totalStep / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const radius = FORM_COLLISION_RADIUS.delta_wing;
    const headClearance = FORM_HEAD_CLEARANCE.delta_wing;

    let latestSurface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    for (let s = 0; s < subSteps; s++) {
      const subPrevX = this.position.x;
      const subPrevZ = this.position.z;

      this.position.x += this.velocity.x * safeDt * invSub;
      this.position.y += this.velocity.y * safeDt * invSub;
      this.position.z += this.velocity.z * safeDt * invSub;

      // Glancing wall deflection (never instant-deaths or stalls on glancing touches)
      const wallHit = world.resolveHorizontalCollision?.(
        this.position.x,
        this.position.y,
        this.position.z,
        radius,
        0.25,
        headClearance,
      );
      if (wallHit) {
        this.position.x += wallHit.pushX;
        this.position.z += wallHit.pushZ;
        const inward = this.velocity.x * wallHit.normalX + this.velocity.z * wallHit.normalZ;
        if (inward < 0) {
          this.velocity.x -= wallHit.normalX * inward * 1.15;
          this.velocity.z -= wallHit.normalZ * inward * 1.15;
          const horizLen = Math.hypot(this.velocity.x, this.velocity.z);
          if (horizLen > 1e-3) {
            // Realign yaw gently along the deflected tangent while preserving flight speed
            const tangentYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
            const deltaYaw = Math.atan2(
              Math.sin(tangentYaw - this._yaw),
              Math.cos(tangentYaw - this._yaw),
            );
            this._yaw += deltaYaw * 0.45;
            const scale = Math.max(DELTA_MIN_AIRSPEED, horizLen) / horizLen;
            this.velocity.x *= scale;
            this.velocity.z *= scale;
          }
        }
      }

      // Ceiling skim deflection BEFORE floor skim (with pinch-point guard)
      const hitCeiling = this.applyCeilingClampWithPinchGuard(
        world,
        headClearance,
        1.1,
        2.2,
        subPrevX,
        subPrevZ,
        0,
        () => {
          if (this.velocity.y > 0) this.velocity.y = 0;
          if (this._pitchAngle > -0.04) this._pitchAngle = -0.04;
        },
      );

      // Safe floor skim cushion AFTER ceiling clamp
      latestSurface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
      if (latestSurface.surfaceType !== 'abyss') {
        const minFlightY = hitCeiling
          ? latestSurface.height
          : latestSurface.height + DELTA_FLOOR_CUSHION;
        if (this.position.y < minFlightY) {
          this.position.y = minFlightY;
          if (this.velocity.y < 0) this.velocity.y = 0;
          if (this._pitchAngle < 0.05) this._pitchAngle = 0.05;
        }
      }
    }

    this._surfaceType = latestSurface.surfaceType;
    this.trackBiome(latestSurface.biomeId);
    if (latestSurface.surfaceType !== 'abyss') {
      this._altitude = Math.max(0, this.position.y - latestSurface.height);
      if (this._altitude < 60) {
        this.maybeRecordSafeAnchor(safeDt, latestSurface);
      }
    } else {
      this._altitude = Math.max(0, this.position.y - DEREZZ_Y);
    }

    this._grounded = false;
    this._airtime += safeDt;
  }

  private maybeRecordSafeAnchor(safeDt: number, surface: SurfaceSample): void {
    this._safeRecordTimer += safeDt;
    if (
      this._safeRecordTimer >= SAFE_RECORD_INTERVAL_SEC &&
      surface.height > DEREZZ_Y + 4 &&
      surface.slope < 0.65
    ) {
      this.lastSafePosition.set(this.position.x, surface.height + 0.15, this.position.z);
      this._lastSafeYaw = this._yaw;
      this._safeRecordTimer = 0;
    }
  }

  private trackBiome(biomeId: string): void {
    if (!biomeId) return;
    if (biomeId !== this.telemetry.currentBiomeId) {
      this.telemetry.currentBiomeId = biomeId;
      this.telemetry.biomesVisited.add(biomeId);
      this.callbacks.onBiomeChange?.(biomeId);
    }
  }

  private handleDerezz(): void {
    this._derezzCount++;
    const fallPos = this.position.clone();
    const respawnPos = this.lastSafePosition.clone();

    if (this._mode === 'sandbox') {
      const target = respawnPos.clone();
      target.y += 0.25;
      this.snapMotionPose(target, this._lastSafeYaw);
      this._respawnFlash = 1.0;
      this._integrity = MAX_INTEGRITY;
      this._combatRegenDelay = 0;
      this._damageFlash = 0;
      this.energyPool.reset();

      this.callbacks.onDerezz?.({
        mode: 'sandbox',
        position: fallPos,
        respawnPosition: this.position.clone(),
      });
    } else {
      this._isGameOver = true;
      this._boosting = false;
      this.velocity.set(0, 0, 0);
      this._forwardSpeed = 0;

      this.callbacks.onDerezz?.({
        mode: 'rogue',
        position: fallPos,
        respawnPosition: respawnPos,
      });
      this.callbacks.onRogueGameOver?.(this.getTelemetrySummary());
    }
  }

  getTelemetrySummary(): RunTelemetrySummary {
    return {
      distanceTravelled: this.telemetry.distanceTravelled,
      boltsFired: this.telemetry.boltsFired,
      topSpeed: this.telemetry.topSpeed,
      elapsedSeconds: this.telemetry.elapsedSeconds,
      biomesVisited: Array.from(this.telemetry.biomesVisited),
      currentBiomeId: this.telemetry.currentBiomeId,
    };
  }

  getState(): CycleMotionState {
    return {
      position: this.position,
      velocity: this.velocity,
      forward: this.forward,
      surfaceNormal: this.surfaceNormal,
      speed: this.speed,
      forwardSpeed: this._forwardSpeed,
      maxSpeed: this._boosting ? this.maxBoostSpeed : this.maxCruiseSpeed,
      yaw: this._yaw,
      bankAngle: this._bankAngle,
      pitchAngle: this._pitchAngle,
      grounded: this._grounded,
      boosting: this._boosting,
      airtime: this._airtime,
      respawnFlash: this._respawnFlash,
      formId: this._activeFormId,
      morphFlash: this._morphFlash,
      altitude: this._altitude,
      integrity: this._integrity,
      maxIntegrity: MAX_INTEGRITY,
      damageFlash: this._damageFlash,
      surfaceType: this._surfaceType,
      biomeId: this.telemetry.currentBiomeId,
      mode: this._mode,
      isGameOver: this._isGameOver,
      derezzCount: this._derezzCount,
    };
  }
}
