import * as THREE from 'three';
import {
  getFactionVehicle,
  type FactionId,
  type FactionVehicleSpec,
} from '../factions/index.ts';
import {
  CTF_FLAG_CARRIER_MAX_AGL,
  CTF_FLAG_CARRIER_SPEED_MULT,
} from '../net/protocol.ts';
import type { SaveTelemetryData } from '../persistence/saveStore.ts';
import { EnergyPool } from './energyPool.ts';
import {
  DEREZZ_Y,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type GameMode,
  type HorizontalCollisionResult,
  type PlayerFormId,
  type PlayerInputState,
  type RunTelemetry,
  type RunTelemetrySummary,
  type SolidRimTarget,
  type SurfaceSample,
  type WorldQuery,
} from './types.ts';

export const NORMAL_REASSEMBLY_DURATION_SEC = 4.5;

export interface BaseReassemblyPose {
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly baseName?: string;
}

export interface DerezzEvent {
  readonly mode: GameMode;
  readonly position: THREE.Vector3;
  readonly respawnPosition: THREE.Vector3;
  readonly reassembling?: boolean;
  readonly baseName?: string;
}

export interface ElasticBumperHitEvent {
  readonly bumperId: string;
  readonly position: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly launchSpeed: number;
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
  onFallImpact?: (damage: number, impactSpeed: number) => void;
  onAbyssImpactStart?: (position: THREE.Vector3) => void;
  onAbyssSlingshotLaunch?: (position: THREE.Vector3, launchVelocity: THREE.Vector3) => void;
  onElasticBumperHit?: (event: ElasticBumperHitEvent) => void;
  onDerezz?: (event: DerezzEvent) => void;
  resolveBaseReassemblyPose?: (fallPosition: THREE.Vector3) => BaseReassemblyPose | null;
  onReassemblyComplete?: (position: THREE.Vector3) => void;
  onRogueGameOver?: (summary: RunTelemetrySummary) => void;
  onBiomeChange?: (biomeId: string) => void;
}

export interface CycleControllerOptions {
  energyPool?: EnergyPool;
  mode?: GameMode;
  allegianceFaction?: FactionId | null;
  spawnPosition?: THREE.Vector3;
  spawnYaw?: number;
  invertFlightPitch?: boolean;
  callbacks?: CycleControllerCallbacks;
}

export interface CycleUpgradeModifierInput {
  readonly morphLockoutSec?: number;
  readonly maxIntegrity?: number;
  readonly fallDamageMultiplier?: number;
  readonly enforcerDamageMultiplier?: number;
  readonly boostSpeedMultiplier?: number;
  readonly boostDrainMultiplier?: number;
  readonly elasticLaunchMultiplier?: number;
  /** Optional all-form top cruise speed multiplier (e.g. Overdrive Surge +20%). */
  readonly topSpeedMultiplier?: number;
  /** Optional Vector Cycle-only top speed multiplier (e.g. Entropy Allied perk). */
  readonly cycleTopSpeedMultiplier?: number;
}

const CRUISE_MAX_SPEED = 46;
export const CYCLE_BOOST_MAX_SPEED = 94;
const BOOST_MAX_SPEED = CYCLE_BOOST_MAX_SPEED;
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

const ABYSS_FLOOR_Y = -58;
const ABYSS_CATCH_Y = ABYSS_FLOOR_Y + 4.5;
const ABYSS_CATCH_DURATION_SEC = 0.22;
const DEEP_VOID_DEREZZ_Y = ABYSS_FLOOR_Y - 35;

export const FALL_DAMAGE_SAFE_SPEED = 24.0;
const FALL_DAMAGE_RATE = 0.55;
export const FALL_DAMAGE_MAX = 22;

const ELASTIC_BUMPER_COOLDOWN_SEC = 0.45;
const OVERSPEED_DURATION_SEC = 1.8;

const FORM_OVERSPEED_CAP: Record<PlayerFormId, { min: number; max: number }> = {
  cycle: { min: 104, max: 118 },
  hover_prism: { min: 66, max: 78 },
  delta_wing: { min: 98, max: 112 },
  siege_monolith: { min: 48, max: 58 },
};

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
  siege_monolith: 2.65,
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
  maxBank: 0.14,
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

export const DELTA_AIRBRAKE_SPEED = 32;
export const DELTA_GLIDE_SPEED = 46;
export const DELTA_CRUISE_SPEED = 56;
export const DELTA_BOOST_SPEED = 92;
export const DELTA_BOOST_ENERGY_RATE = 22;
export const DELTA_CLIMB_ENERGY_RATE = 11;
export const DELTA_CLIMB_LOCKOUT_SEC = 0.45;
export const DELTA_CLIMB_ENERGY_FLOOR = 1.0;
export const DELTA_CLIMB_RECHARGE_THRESHOLD = 10.0;
export const DELTA_DIVE_ENERGY_BONUS_RATE = 14;
export const DELTA_SOFT_CEILING_Y = 150;
const DELTA_LAUNCH_AIRSPEED = 44;
const DELTA_MAX_PITCH = 0.68;
const DELTA_MAX_BANK = 0.72;
const DELTA_FLOOR_CUSHION = 1.4;
const DELTA_BOOST_LOCKOUT_SEC = 1.1;
export const FLYER_CAMERA_PITCH_DEADZONE = 0.03;

/** Maps active camera pitch (+up, -down) through a small level deadzone so near-horizontal flight never drifts. */
function resolveFlyerCameraPitch(cameraPitch: number | undefined): number {
  if (typeof cameraPitch !== 'number' || !Number.isFinite(cameraPitch)) return 0;
  const clamped = clampScalar(cameraPitch, -0.78, 0.78);
  if (Math.abs(clamped) <= FLYER_CAMERA_PITCH_DEADZONE) return 0;
  return clamped - Math.sign(clamped) * FLYER_CAMERA_PITCH_DEADZONE;
}

/** Resolves continuous analog throttle in [-1..1] when provided, falling back cleanly to digital forward/backward. */
function resolveThrottleInput(input: PlayerInputState): number {
  if (typeof input.analogThrottle === 'number' && Number.isFinite(input.analogThrottle)) {
    return clampScalar(input.analogThrottle, -1, 1);
  }
  return (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
}

/** Resolves continuous analog steering in [-1..1] (+left, -right) when provided, falling back cleanly to digital left/right. */
function resolveSteerInput(input: PlayerInputState): number {
  if (typeof input.analogSteer === 'number' && Number.isFinite(input.analogSteer)) {
    return clampScalar(input.analogSteer, -1, 1);
  }
  return (input.left ? 1 : 0) - (input.right ? 1 : 0);
}

/**
 * Multi-form physics controller supporting on-the-fly morphing across all 4 autonomous forms:
 * Vector Cycle (ground/ramp), Hover Prism (6-DOF hover), Delta Wing (3D flight),
 * and Siege Monolith (low-hovering armored Tron siege tank with 50% damage reduction).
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
  private _allegianceFaction: FactionId | null = null;
  private _invertFlightPitch = false;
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
  private _maxIntegrity = MAX_INTEGRITY;
  private _shield = 0;
  private _maxShield = 0;
  private _shieldRegenDelay = 0;
  private _combatRegenDelay = 0;
  private _damageFlash = 0;
  private _isGameOver = false;
  private _derezzCount = 0;
  private _surfaceType: SurfaceSample['surfaceType'] = 'highway';

  // v0.013: Live Quanta-Powered Core Subroutines & Normal Mode Base Reassembly (4.5s)
  private _morphLockoutSec = MORPH_LOCKOUT_SEC;
  private _fallDamageMultiplier = 1.0;
  private _difficultyFallDamageMultiplier = 1.0;
  private _enforcerDamageMultiplier = 1.0;
  private _boostSpeedMultiplier = 1.0;
  private _boostDrainMultiplier = 1.0;
  private _elasticLaunchMultiplier = 1.0;
  private _topSpeedMultiplier = 1.0;
  private _cycleTopSpeedMultiplier = 1.0;
  private _abilitySpeedMultiplier = 1.0;
  private _abilityDamageTakenMultiplier = 1.0;
  private _carryingFlag = false;
  private _arenaOverheadCeilingAgl: number | null = null;
  private _arenaOverheadCeilingWorldY: number | null = null;
  private _deltaClimbExhausted = false;
  private _reassemblyRemainingSec = 0;
  private _reassemblyTotalSec = NORMAL_REASSEMBLY_DURATION_SEC;
  private _reassemblyBaseName = 'SPAWN HUB';

  // v0.007: Two-stage Abyss Trampoline Slingshot, Fair Fall Damage & Elastic Bumper Overspeed
  private _abyssCatchActive = false;
  private _abyssCatchTimer = 0;
  private _abyssSlingshotActive = false;
  private _peakAirDownSpeed = 0;
  private _overspeedTimer = 0;
  private _overspeedCap = 0;
  private _abyssSlingshotCount = 0;
  private _elasticBounceCount = 0;
  private readonly _abyssImpactPos = new THREE.Vector3();
  private readonly _abyssLaunchVel = new THREE.Vector3();
  private readonly bumperCooldowns = new Map<string, number>();

  private readonly callbacks: CycleControllerCallbacks;
  private readonly spawnPosition = new THREE.Vector3(0, 0.2, 0);
  private readonly spawnYaw: number;
  private readonly prevPosition = new THREE.Vector3();
  private readonly tmpTargetNormal = new THREE.Vector3(0, 1, 0);

  constructor(options: CycleControllerOptions = {}) {
    this.energyPool = options.energyPool ?? new EnergyPool();
    this._mode = options.mode ?? 'sandbox';
    this._allegianceFaction = options.allegianceFaction ?? null;
    this._invertFlightPitch = Boolean(options.invertFlightPitch);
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

  get allegianceFaction(): FactionId | null {
    return this._allegianceFaction;
  }

  get activeFormId(): PlayerFormId {
    return this._activeFormId;
  }

  /** Returns the active faction vehicle spec when an allegiance faction is set, or `null` in legacy mode. */
  getActiveFactionVehicle(): FactionVehicleSpec | null {
    return this._allegianceFaction
      ? getFactionVehicle(this._allegianceFaction, this._activeFormId)
      : null;
  }

  /** Sets or clears the active allegiance faction, syncing Harmonic Shield capacity cleanly. */
  setAllegianceFaction(factionId: FactionId | null): void {
    if (this._allegianceFaction === factionId) return;
    this._allegianceFaction = factionId;
    this.syncFactionShieldCap(true);
  }

  private syncFactionShieldCap(fillFull: boolean): void {
    const spec = this.getActiveFactionVehicle();
    const nextMax = spec ? spec.maxShield : 0;
    if (nextMax <= 0) {
      this._maxShield = 0;
      this._shield = 0;
      this._shieldRegenDelay = 0;
      return;
    }
    const prevMax = this._maxShield;
    this._maxShield = nextMax;
    if (fillFull || prevMax <= 0) {
      this._shield = nextMax;
      this._shieldRegenDelay = 0;
    } else {
      const ratio = clampScalar(this._shield / prevMax, 0, 1);
      this._shield = clampScalar(nextMax * ratio, 0, nextMax);
    }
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

  get isReassembling(): boolean {
    return this._reassemblyRemainingSec > 0;
  }

  get reassemblyRemainingSec(): number {
    return this._reassemblyRemainingSec;
  }

  get reassemblyProgress(): number {
    if (this._reassemblyRemainingSec <= 0) return 1;
    return clampScalar(
      1 - this._reassemblyRemainingSec / Math.max(0.01, this._reassemblyTotalSec),
      0,
      1,
    );
  }

  get reassemblyBaseName(): string {
    return this._reassemblyBaseName;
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

  get isCarryingFlag(): boolean {
    return this._carryingFlag;
  }

  /** Enables or clears the Capture-the-Flag heavy carrier penalty (`-40%` speed & `30m` AGL cap for flyers). */
  setFlagCarrierState(carrying: boolean): void {
    this._carryingFlag = Boolean(carrying);
  }

  /** Sets the competitive arena overhead energy ceiling AGL in meters (`null` restores open sky). */
  setArenaOverheadCeilingAgl(maxAgl: number | null): void {
    this._arenaOverheadCeilingAgl =
      maxAgl !== null && Number.isFinite(maxAgl) && maxAgl > 0 ? maxAgl : null;
  }

  get arenaOverheadCeilingAgl(): number | null {
    return this._arenaOverheadCeilingAgl;
  }

  /**
   * Sets the unified absolute world elevation (`Y`, meters) of the competitive arena overhead
   * energy ceiling so the physical flyer cap aligns 1:1 with the visible glowing ceiling plane.
   */
  setArenaOverheadCeilingWorldY(worldY: number | null): void {
    this._arenaOverheadCeilingWorldY =
      worldY !== null && Number.isFinite(worldY) && worldY > 0 ? worldY : null;
  }

  get arenaOverheadCeilingWorldY(): number | null {
    return this._arenaOverheadCeilingWorldY;
  }

  /**
   * Immediately clears active reassembly state when a Stock Tournament pilot is eliminated
   * (`0` lives remaining) so the player transitions cleanly into Spectator Orbit without getting
   * stuck on `RECOMPILING PROGRAM · 0%`.
   */
  cancelReassemblyForSpectator(): void {
    this._reassemblyRemainingSec = 0;
    this._reassemblyBaseName = 'SPECTATOR ORBIT';
    this._forwardSpeed = 0;
    this.velocity.set(0, 0, 0);
    this._boosting = false;
  }

  getFlagSpeedMultiplier(): number {
    return this._carryingFlag ? CTF_FLAG_CARRIER_SPEED_MULT : 1.0;
  }

  /** Returns the effective hard AGL altitude ceiling for the current form (`30m` carrying flag, `65m` arena, or `null`). */
  getEffectiveMaxAgl(): number | null {
    const isFlyer = this._activeFormId === 'hover_prism' || this._activeFormId === 'delta_wing';
    if (isFlyer && this._carryingFlag) {
      return this._arenaOverheadCeilingAgl !== null
        ? Math.min(this._arenaOverheadCeilingAgl, CTF_FLAG_CARRIER_MAX_AGL)
        : CTF_FLAG_CARRIER_MAX_AGL;
    }
    return this._arenaOverheadCeilingAgl;
  }

  /**
   * Resolves the effective hard world-Y altitude ceiling for the current flyer above `groundRefY`:
   * - Respects the unified visual/physical `arenaOverheadCeilingWorldY` (never above the glowing ceiling plane)
   * - Respects the `30m` AGL CTF flag carrier cap whenever carrying a flag (takes the stricter bound)
   * - Falls back to `groundRefY + effectiveMaxAgl` when only AGL ceiling is configured.
   */
  resolveEffectiveCeilingWorldY(groundRefY: number): number | null {
    const effectiveMaxAgl = this.getEffectiveMaxAgl();
    let maxY: number | null = this._arenaOverheadCeilingWorldY;
    if (this._carryingFlag && effectiveMaxAgl !== null) {
      const carrierCapY = groundRefY + effectiveMaxAgl;
      maxY = maxY !== null ? Math.min(maxY, carrierCapY) : carrierCapY;
    } else if (maxY === null && effectiveMaxAgl !== null) {
      maxY = groundRefY + effectiveMaxAgl;
    }
    return maxY;
  }

  get maxCruiseSpeed(): number {
    const spec = this.getActiveFactionVehicle();
    const abilityMult = this._abilitySpeedMultiplier * this.getFlagSpeedMultiplier();
    if (spec) {
      const cycleMult = this._activeFormId === 'cycle' ? this._cycleTopSpeedMultiplier : 1.0;
      return spec.cruiseSpeed * cycleMult * this._topSpeedMultiplier * abilityMult;
    }
    switch (this._activeFormId) {
      case 'hover_prism':
        return HOVER_CRUISE_SPEED * this._topSpeedMultiplier * abilityMult;
      case 'delta_wing':
        return DELTA_CRUISE_SPEED * this._topSpeedMultiplier * abilityMult;
      case 'siege_monolith':
        return SIEGE_GROUND_TUNING.cruiseMax * this._topSpeedMultiplier * abilityMult;
      default:
        return CRUISE_MAX_SPEED * this._cycleTopSpeedMultiplier * this._topSpeedMultiplier * abilityMult;
    }
  }

  get maxBoostSpeed(): number {
    const mult =
      this._boostSpeedMultiplier * this._abilitySpeedMultiplier * this.getFlagSpeedMultiplier();
    const spec = this.getActiveFactionVehicle();
    if (spec) {
      const cycleMult = this._activeFormId === 'cycle' ? this._cycleTopSpeedMultiplier : 1.0;
      return spec.boostSpeed * mult * cycleMult;
    }
    switch (this._activeFormId) {
      case 'hover_prism':
        return HOVER_BOOST_SPEED * mult;
      case 'delta_wing':
        return DELTA_BOOST_SPEED * mult;
      case 'siege_monolith':
        return SIEGE_GROUND_TUNING.boostMax * mult;
      default:
        return BOOST_MAX_SPEED * mult * this._cycleTopSpeedMultiplier;
    }
  }

  get integrity(): number {
    return this._integrity;
  }

  get maxIntegrity(): number {
    return this._maxIntegrity;
  }

  get shield(): number {
    return this._shield;
  }

  get maxShield(): number {
    return this._maxShield;
  }

  get abyssCatchActive(): boolean {
    return this._abyssCatchActive;
  }

  get abyssSlingshotActive(): boolean {
    return this._abyssSlingshotActive;
  }

  get abyssSlingshotCount(): number {
    return this._abyssSlingshotCount;
  }

  get elasticBounceCount(): number {
    return this._elasticBounceCount;
  }

  get overspeedRemaining(): number {
    return this._overspeedTimer;
  }

  get invertFlightPitch(): boolean {
    return this._invertFlightPitch;
  }

  setInvertFlightPitch(invert: boolean): void {
    this._invertFlightPitch = Boolean(invert);
  }

  setMode(mode: GameMode): void {
    this._mode = mode;
  }

  /** Directly restores integrity (e.g. authentic Ironman Rogue run resume), clamped cleanly. */
  setIntegrity(value: number): void {
    if (!Number.isFinite(value)) return;
    this._integrity = clampScalar(value, 0, this._maxIntegrity);
  }

  /** Applies optional Vector Cycle-only top speed multiplier (e.g. Entropy Allied perk). */
  setCycleTopSpeedMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this._cycleTopSpeedMultiplier = clampScalar(mult, 0.5, 2.0);
    }
  }

  /** Returns the active difficulty fall-damage multiplier (default `1.0`, clamped `0.1..3.0`). */
  get fallDamageMultiplier(): number {
    return this._difficultyFallDamageMultiplier;
  }

  /** Sets the difficulty fall-damage multiplier (default `1.0`, clamped `0.1..3.0`). */
  setFallDamageMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this._difficultyFallDamageMultiplier = clampScalar(mult, 0.1, 3.0);
    }
  }

  /** Applies live Quanta-powered Core Subroutine modifiers from `UpgradeStore.getModifiers()`. */
  setUpgradeModifiers(mods: CycleUpgradeModifierInput): void {
    if (mods.morphLockoutSec !== undefined && Number.isFinite(mods.morphLockoutSec)) {
      this._morphLockoutSec = clampScalar(mods.morphLockoutSec, 0.25, 3.0);
    }
    if (mods.maxIntegrity !== undefined && Number.isFinite(mods.maxIntegrity)) {
      const nextMax = Math.max(20, Math.round(mods.maxIntegrity));
      const prevMax = this._maxIntegrity;
      this._maxIntegrity = nextMax;
      if (this._reassemblyRemainingSec <= 0 && !this._isGameOver) {
        if (nextMax < prevMax) {
          this._integrity = Math.min(this._integrity, nextMax);
        } else if (nextMax > prevMax && this._integrity >= prevMax - 0.5) {
          this._integrity = nextMax;
        }
      }
    }
    if (mods.fallDamageMultiplier !== undefined && Number.isFinite(mods.fallDamageMultiplier)) {
      this._fallDamageMultiplier = clampScalar(mods.fallDamageMultiplier, 0.1, 2.0);
    }
    if (
      mods.enforcerDamageMultiplier !== undefined &&
      Number.isFinite(mods.enforcerDamageMultiplier)
    ) {
      this._enforcerDamageMultiplier = clampScalar(mods.enforcerDamageMultiplier, 0.2, 2.0);
    }
    if (mods.boostSpeedMultiplier !== undefined && Number.isFinite(mods.boostSpeedMultiplier)) {
      this._boostSpeedMultiplier = clampScalar(mods.boostSpeedMultiplier, 0.5, 2.0);
    }
    if (mods.boostDrainMultiplier !== undefined && Number.isFinite(mods.boostDrainMultiplier)) {
      this._boostDrainMultiplier = clampScalar(mods.boostDrainMultiplier, 0.0, 2.0);
    }
    if (
      mods.elasticLaunchMultiplier !== undefined &&
      Number.isFinite(mods.elasticLaunchMultiplier)
    ) {
      this._elasticLaunchMultiplier = clampScalar(mods.elasticLaunchMultiplier, 0.5, 2.0);
    }
    if (mods.topSpeedMultiplier !== undefined && Number.isFinite(mods.topSpeedMultiplier)) {
      this._topSpeedMultiplier = clampScalar(mods.topSpeedMultiplier, 0.5, 2.0);
    }
    if (
      mods.cycleTopSpeedMultiplier !== undefined &&
      Number.isFinite(mods.cycleTopSpeedMultiplier)
    ) {
      this._cycleTopSpeedMultiplier = clampScalar(mods.cycleTopSpeedMultiplier, 0.5, 2.0);
    }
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
    if (this._isGameOver || this._reassemblyRemainingSec > 0) {
      return { ok: false, reason: 'game_over', previousForm: prevForm, currentForm: prevForm };
    }
    if (targetFormId === prevForm) {
      return { ok: false, reason: 'same_form', previousForm: prevForm, currentForm: prevForm };
    }

    const free = options?.free === true;
    if (!free && this._morphCooldown > 0) {
      return { ok: false, reason: 'cooldown', previousForm: prevForm, currentForm: prevForm };
    }
    if (!free && !this.energyPool.trySpend(MORPH_ENERGY_COST, this._morphLockoutSec)) {
      return {
        ok: false,
        reason: 'insufficient_energy',
        previousForm: prevForm,
        currentForm: prevForm,
      };
    }

    this._activeFormId = targetFormId;
    this.syncFactionShieldCap(false);
    this._morphCooldown = free ? 0 : MORPH_COOLDOWN_SEC;
    this._morphFlash = 1.0;
    this._boosting = false;
    this._deltaClimbExhausted = false;
    this._abyssCatchActive = false;
    this._abyssSlingshotActive = false;
    this._peakAirDownSpeed = 0;

    const targetSpec = this.getActiveFactionVehicle();
    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    const hasFloor = surface.surfaceType !== 'abyss';
    const floorY = hasFloor ? surface.height : DEREZZ_Y + 4;
    const newHeadClearance = targetSpec
      ? targetSpec.headClearance
      : FORM_HEAD_CLEARANCE[targetFormId];
    const targetRadius = targetSpec
      ? targetSpec.collisionRadius
      : FORM_COLLISION_RADIUS[targetFormId];
    const ceiling =
      world.sampleCeiling?.(
        this.position.x,
        this.position.y,
        this.position.z,
        targetRadius * 0.65,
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
      this._forwardSpeed = clampScalar(carriedHoriz, -HOVER_REVERSE_SPEED, this.maxBoostSpeed);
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
        DELTA_LAUNCH_AIRSPEED,
        clampScalar(Math.max(carriedHoriz, this.velocity.length()), 0, this.maxBoostSpeed),
      );
      this.position.y += 2.6;
      this.velocity.set(
        horizForwardX * this._forwardSpeed,
        Math.max(this.velocity.y * 0.35, 3.0),
        horizForwardZ * this._forwardSpeed,
      );
    } else {
      const cap = this.maxBoostSpeed;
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
   * Applies hostile Enforcer combat or fall damage.
   * Applies active faction vehicle armor (`damageMultiplier`) and absorbs incoming damage
   * into regenerating Harmonic Shields first before hull integrity.
   * Triggers Base Reassembly (Normal), instant recompile (Sandbox), or Rogue permadeath at 0.
   */
  applyDamage(amount: number, source: 'combat' | 'fall' = 'combat'): boolean {
    if (
      this._isGameOver ||
      this._reassemblyRemainingSec > 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return false;
    }
    const spec = this.getActiveFactionVehicle();
    const formMult = spec
      ? spec.damageMultiplier
      : this._activeFormId === 'siege_monolith'
        ? 0.5
        : 1.0;
    const subroutineMult =
      source === 'fall'
        ? this._fallDamageMultiplier * this._difficultyFallDamageMultiplier
        : this._enforcerDamageMultiplier * this._abilityDamageTakenMultiplier;
    const effective = amount * formMult * subroutineMult;
    let remainingDamage = effective;
    if (this._maxShield > 0 && spec) {
      this._shieldRegenDelay = spec.shieldRegenDelaySec;
      if (this._shield > 0) {
        const absorbed = Math.min(this._shield, remainingDamage);
        this._shield = Math.max(0, this._shield - absorbed);
        remainingDamage -= absorbed;
      }
    }
    if (remainingDamage > 0) {
      this._integrity = Math.max(0, this._integrity - remainingDamage);
    }
    this._combatRegenDelay = INTEGRITY_REGEN_DELAY_SEC;
    this._damageFlash = 1.0;
    this.callbacks.onDamage?.(effective, this._integrity);
    if (this._integrity <= 0) {
      this.handleDerezz();
      return true;
    }
    return false;
  }

  /**
   * Restores hull integrity safely (e.g. Relay Gate sync or Signal completion surge),
   * strictly clamped to `maxIntegrity` and ignored when game over or reassembling.
   */
  healIntegrity(amount: number): number {
    if (
      this._isGameOver ||
      this._reassemblyRemainingSec > 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return 0;
    }
    const prev = this._integrity;
    this._integrity = Math.min(this._maxIntegrity, this._integrity + amount);
    return this._integrity - prev;
  }

  /** Sets live temporary speed and damage-taken multipliers from active `[Q]` vehicle abilities. */
  setAbilityModifiers(mods: { speedMultiplier?: number; damageTakenMultiplier?: number }): void {
    if (mods.speedMultiplier !== undefined && Number.isFinite(mods.speedMultiplier)) {
      this._abilitySpeedMultiplier = clampScalar(mods.speedMultiplier, 0.5, 2.2);
    }
    if (mods.damageTakenMultiplier !== undefined && Number.isFinite(mods.damageTakenMultiplier)) {
      this._abilityDamageTakenMultiplier = clampScalar(mods.damageTakenMultiplier, 0.25, 2.0);
    }
  }

  /**
   * Restores Harmonic Shield safely (clamped to `maxShield`) and optionally resets the shield
   * regen delay to `0` (e.g. Archivist Harmonic Surge / Sanctuary Ward Dome).
   */
  restoreShield(amount: number, resetRegenDelay = false): number {
    if (
      this._isGameOver ||
      this._reassemblyRemainingSec > 0 ||
      this._maxShield <= 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return 0;
    }
    const prev = this._shield;
    this._shield = Math.min(this._maxShield, this._shield + amount);
    if (resetRegenDelay) {
      this._shieldRegenDelay = 0;
    }
    return this._shield - prev;
  }

  /** Consumes a fraction of current Harmonic Shield (e.g. Vault Sovereign Astrolabe Convergence) and returns the spent amount. */
  consumeShieldFraction(fraction: number): number {
    if (
      this._isGameOver ||
      this._reassemblyRemainingSec > 0 ||
      this._maxShield <= 0 ||
      this._shield <= 0 ||
      !Number.isFinite(fraction) ||
      fraction <= 0
    ) {
      return 0;
    }
    const clampedFrac = clampScalar(fraction, 0, 1);
    const spent = this._shield * clampedFrac;
    this._shield = Math.max(0, this._shield - spent);
    return spent;
  }

  /**
   * Executes a collision-safe forward slip-dash / thruster surge for `[Q]` mobility abilities
   * (`Phase Slip-Dash`, `Vector Snap-Boost`, `Slag-Thruster Ram`), honoring walls, floors,
   * ceilings, and the world perimeter barrier via `world.resolveHorizontalCollision`.
   */
  applyForwardDash(
    distanceMeters: number,
    burstSpeed: number,
    durationSec: number,
    world: WorldQuery,
  ): number {
    if (this._isGameOver || this._reassemblyRemainingSec > 0) return 0;
    const spec = this.getActiveFactionVehicle();
    const collisionRadius = spec ? spec.collisionRadius : FORM_COLLISION_RADIUS[this._activeFormId];
    const headClearance = spec ? spec.headClearance : FORM_HEAD_CLEARANCE[this._activeFormId];
    const dirX = this.forward.x;
    const dirY = this._activeFormId === 'delta_wing' ? this.forward.y : 0;
    const dirZ = this.forward.z;
    const dirLen = Math.hypot(dirX, dirY, dirZ);
    const nx = dirLen > 1e-5 ? dirX / dirLen : -Math.sin(this._yaw);
    const ny = dirLen > 1e-5 ? dirY / dirLen : 0;
    const nz = dirLen > 1e-5 ? dirZ / dirLen : -Math.cos(this._yaw);

    let moved = 0;
    const totalDist = Math.max(0, distanceMeters);
    if (totalDist > 0.05) {
      const steps = Math.max(1, Math.min(18, Math.ceil(totalDist / 1.1)));
      const stepDist = totalDist / steps;
      for (let i = 0; i < steps; i++) {
        const prevX = this.position.x;
        const prevY = this.position.y;
        const prevZ = this.position.z;
        this.position.x += nx * stepDist;
        this.position.y += ny * stepDist;
        this.position.z += nz * stepDist;

        const wallHit = world.resolveHorizontalCollision?.(
          this.position.x,
          this.position.y,
          this.position.z,
          collisionRadius,
          1.15,
          headClearance,
        );
        if (wallHit) {
          this.position.x += wallHit.pushX;
          this.position.z += wallHit.pushZ;
          const stepProg =
            (this.position.x - prevX) * nx +
            (this.position.y - prevY) * ny +
            (this.position.z - prevZ) * nz;
          if (stepProg < stepDist * 0.25) {
            moved += Math.max(0, stepProg);
            break;
          }
        }

        const surf = world.sampleSurface(this.position.x, this.position.z, Math.max(prevY, this.position.y), 1.15);
        if (surf.surfaceType !== 'abyss') {
          const minY =
            this._activeFormId === 'hover_prism'
              ? surf.height + HOVER_FLOOR_CUSHION
              : this._activeFormId === 'delta_wing'
                ? surf.height + DELTA_FLOOR_CUSHION
                : surf.height;
          if (this.position.y < minY) {
            this.position.y = minY;
          } else if (
            (this._activeFormId === 'cycle' || this._activeFormId === 'siege_monolith') &&
            this._grounded &&
            this.position.y - surf.height <= 0.9
          ) {
            this.position.y = surf.height;
          }
        }

        const ceil = world.sampleCeiling?.(
          this.position.x,
          this.position.y,
          this.position.z,
          collisionRadius * 0.65,
          headClearance + 2.0,
        );
        if (ceil && this.position.y > ceil.height - headClearance) {
          this.position.y = Math.max(prevY, ceil.height - headClearance);
        }

        moved += Math.hypot(
          this.position.x - prevX,
          this.position.y - prevY,
          this.position.z - prevZ,
        );
      }
    }

    const safeBurst = Math.max(this._forwardSpeed, burstSpeed);
    if (safeBurst > this.maxBoostSpeed) {
      this._overspeedCap = Math.max(this._overspeedCap, safeBurst);
      this._overspeedTimer = Math.max(this._overspeedTimer, clampScalar(durationSec, 0.2, 2.2));
    }
    this._forwardSpeed = safeBurst;
    this.velocity.set(nx * safeBurst, ny * safeBurst + (this._activeFormId === 'cycle' ? 0 : this.velocity.y * 0.25), nz * safeBurst);
    return moved;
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
    this._deltaClimbExhausted = false;
    this._airtime = 0;
    this._coyoteTimer = COYOTE_TIME_SEC;
    this._jumpConsumed = false;
    this._abyssCatchActive = false;
    this._abyssCatchTimer = 0;
    this._abyssSlingshotActive = false;
    this._peakAirDownSpeed = 0;
    this._overspeedTimer = 0;
    this._overspeedCap = 0;
    this.bumperCooldowns.clear();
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
      this.setForwardSpeed(this.maxCruiseSpeed);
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
          : Math.max(0, this.position.y - ABYSS_FLOOR_Y);
    }
  }

  /** Directly sets forward cruising velocity along the current heading (useful for scripted demos & testing). */
  setForwardSpeed(speed: number): void {
    const minSpeed = this._activeFormId === 'delta_wing' ? DELTA_AIRBRAKE_SPEED : -REVERSE_MAX_SPEED;
    const maxSpeed = Math.max(this.maxBoostSpeed, this._overspeedCap);
    this._forwardSpeed = clampScalar(speed, minSpeed, maxSpeed);
    this.velocity.set(
      this.forward.x * this._forwardSpeed,
      this.forward.y * this._forwardSpeed,
      this.forward.z * this._forwardSpeed,
    );
  }

  /** Triggers an instant safe recompile to the safe sanctuary or last safe anchor (no-op in Rogue mode or while reassembling). */
  recompileToSafeAnchor(overridePose?: { position: THREE.Vector3; yaw: number }): boolean {
    if (this._mode === 'rogue' || this._isGameOver || this._reassemblyRemainingSec > 0) {
      return false;
    }
    const target = overridePose ? overridePose.position.clone() : this.lastSafePosition.clone();
    const targetYaw = overridePose ? overridePose.yaw : this._lastSafeYaw;
    target.y += 0.25;
    this.snapMotionPose(target, targetYaw);
    this.lastSafePosition.copy(target);
    this._lastSafeYaw = targetYaw;
    this._respawnFlash = 1.0;
    this._integrity = this._maxIntegrity;
    this.syncFactionShieldCap(true);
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
    this._integrity = this._maxIntegrity;
    this.syncFactionShieldCap(true);
    this._combatRegenDelay = 0;
    this._damageFlash = 0;
    this._isGameOver = false;
    this._reassemblyRemainingSec = 0;
    this._reassemblyBaseName = 'SPAWN HUB';
    this._derezzCount = 0;
    this._abyssSlingshotCount = 0;
    this._elasticBounceCount = 0;
    this._surfaceType = 'highway';
    this._abilitySpeedMultiplier = 1.0;
    this._abilityDamageTakenMultiplier = 1.0;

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

    // Normal mode 4.5s Base Reassembly freeze: holds pose at Base anchor until countdown finishes
    if (this._reassemblyRemainingSec > 0) {
      this._boosting = false;
      this.velocity.set(0, 0, 0);
      this._forwardSpeed = 0;
      this._reassemblyRemainingSec = Math.max(0, this._reassemblyRemainingSec - safeDt);
      if (this._reassemblyRemainingSec <= 0) {
        this._integrity = this._maxIntegrity;
        this.syncFactionShieldCap(true);
        this._combatRegenDelay = 0;
        this._damageFlash = 0;
        this._respawnFlash = 1.0;
        this._morphFlash = 1.0;
        this.energyPool.reset();
        this.callbacks.onReassemblyComplete?.(this.position.clone());
      }
      return this.getState();
    }

    if (this._overspeedTimer > 0) {
      this._overspeedTimer = Math.max(0, this._overspeedTimer - safeDt);
      if (this._overspeedTimer <= 0) {
        this._overspeedCap = 0;
      }
    }
    for (const [id, rem] of this.bumperCooldowns.entries()) {
      const next = rem - safeDt;
      if (next <= 0) this.bumperCooldowns.delete(id);
      else this.bumperCooldowns.set(id, next);
    }
    if (this._combatRegenDelay > 0) {
      this._combatRegenDelay = Math.max(0, this._combatRegenDelay - safeDt);
    } else if (this._integrity < this._maxIntegrity) {
      this._integrity = Math.min(this._maxIntegrity, this._integrity + INTEGRITY_REGEN_RATE * safeDt);
    }
    const activeSpec = this.getActiveFactionVehicle();
    if (this._maxShield > 0 && activeSpec) {
      if (this._shieldRegenDelay > 0) {
        this._shieldRegenDelay = Math.max(0, this._shieldRegenDelay - safeDt);
      } else if (this._shield < this._maxShield) {
        this._shield = Math.min(
          this._maxShield,
          this._shield + activeSpec.shieldRegenPerSec * safeDt,
        );
      }
    }

    this.prevPosition.copy(this.position);

    // Unreachable deep-void fallback derezz (ONLY if somehow below ABYSS_Y - 35m = -93m over chasm)
    if (this.position.y < DEEP_VOID_DEREZZ_Y) {
      const voidCheck = world.sampleSurface(this.position.x, this.position.z, this.position.y, 0);
      if (voidCheck.surfaceType === 'abyss') {
        this._abyssCatchActive = false;
        this.handleDerezz();
        return this.getState();
      }
    }

    if (this._abyssCatchActive) {
      this.stepAbyssCatch(safeDt);
    } else {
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
    if (!this._abyssCatchActive && bedrock.surfaceType !== 'abyss' && this.position.y < bedrock.height - 0.05) {
      this._peakAirDownSpeed = 0;
      const headClear = activeSpec ? activeSpec.headClearance : FORM_HEAD_CLEARANCE[this._activeFormId];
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

    // Unreachable deep-void fallback derezz (ONLY if somehow below ABYSS_Y - 35m = -93m)
    if (!this._abyssCatchActive && this.position.y < DEEP_VOID_DEREZZ_Y && bedrock.surfaceType === 'abyss') {
      this.handleDerezz();
    }

    return this.getState();
  }

  /** Smoothly decaying temporary supercharged speed ceiling granted by Kinetic Elastic Bumpers. */
  private resolveOverspeedCap(baseCap: number): number {
    if (this._overspeedTimer <= 0 || this._overspeedCap <= baseCap) {
      return baseCap;
    }
    const frac = clampScalar(this._overspeedTimer / OVERSPEED_DURATION_SEC, 0, 1);
    return baseCap + (this._overspeedCap - baseCap) * frac;
  }

  /**
   * Handles Kinetic Elastic Repulse Bumper contact across all 4 forms: reflects + forward-biases
   * velocity cleanly away from the bumper, imparts a gentle hop (+9.5 m/s, 0 fall damage),
   * grants zero-Energy supercharged overspeed decaying over 1.8s, and fires audio/visual FX hooks.
   */
  private handleElasticBumperContact(wallHit: HorizontalCollisionResult): boolean {
    const bumperId = wallHit.elasticBumperId;
    if (!bumperId) return false;
    if ((this.bumperCooldowns.get(bumperId) ?? 0) > 0) return false;
    this.bumperCooldowns.set(bumperId, ELASTIC_BUMPER_COOLDOWN_SEC);

    const nLen = Math.hypot(wallHit.normalX, wallHit.normalZ);
    const nx = nLen > 1e-5 ? wallHit.normalX / nLen : -this.forward.x;
    const nz = nLen > 1e-5 ? wallHit.normalZ / nLen : -this.forward.z;

    const inVx = this.velocity.x;
    const inVz = this.velocity.z;
    const inSpeed = Math.hypot(inVx, inVz);

    // Reflect horizontal velocity across bumper normal & blend slight outward bias so grazing hits kick hard
    const dot = inVx * nx + inVz * nz;
    const refX = inVx - 2 * Math.min(0, dot) * nx;
    const refZ = inVz - 2 * Math.min(0, dot) * nz;
    const refLen = Math.hypot(refX, refZ);

    let dirX = nx;
    let dirZ = nz;
    if (refLen > 1.0) {
      const rdx = refX / refLen;
      const rdz = refZ / refLen;
      const bx = rdx * 0.68 + nx * 0.32;
      const bz = rdz * 0.68 + nz * 0.32;
      const bLen = Math.hypot(bx, bz);
      if (bLen > 1e-4) {
        dirX = bx / bLen;
        dirZ = bz / bLen;
      }
      if (dirX * nx + dirZ * nz < 0.35) {
        dirX = nx;
        dirZ = nz;
      }
    }

    const caps = FORM_OVERSPEED_CAP[this._activeFormId];
    const scaledMin = caps.min * this._elasticLaunchMultiplier;
    const scaledMax = caps.max * this._elasticLaunchMultiplier;
    const targetSpeed = clampScalar(
      Math.max(inSpeed * 1.45 * this._elasticLaunchMultiplier, scaledMin),
      scaledMin,
      scaledMax,
    );
    this._overspeedCap = targetSpeed;
    this._overspeedTimer = OVERSPEED_DURATION_SEC;
    this._elasticBounceCount++;

    this._yaw = Math.atan2(-dirX, -dirZ);
    if (this._activeFormId === 'delta_wing') {
      const cosP = Math.cos(this._pitchAngle);
      this.forward.set(dirX * cosP, Math.sin(this._pitchAngle), dirZ * cosP).normalize();
    } else {
      this.forward.set(dirX, 0, dirZ);
    }
    this._forwardSpeed = targetSpeed;
    this.velocity.x = dirX * targetSpeed;
    this.velocity.z = dirZ * targetSpeed;
    this.velocity.y = Math.max(this.velocity.y, 0) + (this._activeFormId === 'delta_wing' ? 7.5 : 9.5);
    this._grounded = false;

    this.callbacks.onElasticBumperHit?.({
      bumperId,
      position: this.position.clone(),
      normal: new THREE.Vector3(nx, 0, nz),
      launchSpeed: targetSpeed,
    });
    return true;
  }

  /** Resolves the nearest guaranteed solid non-chasm rim target for a chasm trampoline slingshot. */
  private resolveAbyssRimTarget(world: WorldQuery): SolidRimTarget | null {
    const direct = world.findNearestSolidRim?.(this.position.x, this.position.z);
    if (direct) return direct;

    // Built-in concentric ring scan fallback for lightweight/mock WorldQuery instances
    const rings = [16, 28, 44, 64, 88] as const;
    for (const r of rings) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const sx = this.position.x + Math.cos(ang) * r;
        const sz = this.position.z + Math.sin(ang) * r;
        const sample = world.sampleSurface(sx, sz);
        if (sample.surfaceType !== 'abyss') {
          return { x: sx, y: sample.height, z: sz, dist: r };
        }
      }
    }

    const safeSurf = world.sampleSurface(this.lastSafePosition.x, this.lastSafePosition.z);
    if (safeSurf.surfaceType !== 'abyss') {
      const dist = Math.hypot(
        this.lastSafePosition.x - this.position.x,
        this.lastSafePosition.z - this.position.z,
      );
      return {
        x: this.lastSafePosition.x,
        y: safeSurf.height,
        z: this.lastSafePosition.z,
        dist: Math.max(8, dist),
      };
    }
    return null;
  }

  /** Stage 1 (0.00s -> 0.22s): catches player on the flexing electromagnetic abyss membrane. */
  private beginAbyssTrampolineCatch(world: WorldQuery): void {
    this._abyssCatchActive = true;
    this._abyssCatchTimer = 0;
    this._abyssSlingshotActive = false;
    this._grounded = false;
    this._boosting = false;
    this._peakAirDownSpeed = 0;

    this._abyssImpactPos.set(this.position.x, ABYSS_FLOOR_Y, this.position.z);
    const launchY0 = ABYSS_FLOOR_Y + 2.5;
    this.position.y = launchY0;

    const rim = this.resolveAbyssRimTarget(world);
    const rimY = rim ? rim.y : Math.max(4.0, this.lastSafePosition.y);
    const dx = rim ? rim.x - this.position.x : this.lastSafePosition.x - this.position.x;
    const dz = rim ? rim.z - this.position.z : this.lastSafePosition.z - this.position.z;
    const rawDist = Math.hypot(dx, dz);
    const dirX = rawDist > 1e-3 ? dx / rawDist : -Math.sin(this._yaw);
    const dirZ = rawDist > 1e-3 ? dz / rawDist : -Math.cos(this._yaw);
    const rimDist = rim ? rim.dist : Math.max(12, rawDist);

    // Ballistic parabolic arc guaranteed to clear rimY + 28m and land ~14m inland on solid ground
    const apexY = Math.max(rimY + 28.0, launchY0 + 62.0);
    const climbHeight = Math.max(48.0, apexY - launchY0);
    const launchVy = clampScalar(Math.sqrt(2.0 * GRAVITY * climbHeight), 52.0, 96.0);
    const tUp = launchVy / GRAVITY;
    const dropFromApex = Math.max(8.0, apexY - rimY);
    const tDown = Math.sqrt((2.0 * dropFromApex) / GRAVITY);
    const flightTime = Math.max(0.9, tUp + tDown);
    const horizSpeed = clampScalar((rimDist + 14.0) / flightTime, 10.0, 48.0);

    this._abyssLaunchVel.set(dirX * horizSpeed, launchVy, dirZ * horizSpeed);
    this.velocity.set(this.velocity.x * 0.18, 0, this.velocity.z * 0.18);
    this._forwardSpeed = 0;
    this._surfaceType = 'abyss';

    this.callbacks.onAbyssImpactStart?.(this._abyssImpactPos.clone());
  }

  /** Advances Stage 1 catch dip (0..0.22s) and triggers Stage 2 violent vertical plasma jet launch. */
  private stepAbyssCatch(safeDt: number): void {
    this._abyssCatchTimer += safeDt;
    const phase = clampScalar(this._abyssCatchTimer / ABYSS_CATCH_DURATION_SEC, 0, 1);
    const dipOffset = Math.sin(phase * Math.PI * 0.5) * 5.2;

    this.position.y = ABYSS_FLOOR_Y + 2.5 - dipOffset;
    this.velocity.x *= Math.exp(-8 * safeDt);
    this.velocity.z *= Math.exp(-8 * safeDt);
    this.velocity.y = 0;

    // Gently orient yaw toward the upcoming rim-clearing trajectory
    const targetYaw = Math.atan2(-this._abyssLaunchVel.x, -this._abyssLaunchVel.z);
    const dYaw = Math.atan2(Math.sin(targetYaw - this._yaw), Math.cos(targetYaw - this._yaw));
    this._yaw += dYaw * expDampFactor(14, safeDt);
    this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));
    this._pitchAngle += (0.24 - this._pitchAngle) * expDampFactor(10, safeDt);
    this._altitude = Math.max(0, this.position.y - ABYSS_FLOOR_Y);

    if (this._abyssCatchTimer >= ABYSS_CATCH_DURATION_SEC) {
      // Stage 2: Violent elastic snap-back plasma jet launch!
      this._abyssCatchActive = false;
      this._abyssSlingshotActive = true;
      this._abyssSlingshotCount++;
      this._peakAirDownSpeed = 0;

      this.position.y = ABYSS_FLOOR_Y + 3.4;
      this.velocity.copy(this._abyssLaunchVel);
      const horizSpeed = Math.hypot(this._abyssLaunchVel.x, this._abyssLaunchVel.z);
      if (horizSpeed > 0.5) {
        this._yaw = Math.atan2(-this._abyssLaunchVel.x, -this._abyssLaunchVel.z);
        this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));
      }
      this._forwardSpeed = horizSpeed;
      this.callbacks.onAbyssSlingshotLaunch?.(
        this._abyssImpactPos.clone(),
        this._abyssLaunchVel.clone(),
      );
    }
  }

  /** Evaluates modest, fair fall damage on solid ground landing for ground forms only. */
  private resolveLandingFallDamage(wasGrounded: boolean): void {
    const impactSpeed = this._peakAirDownSpeed;
    this._peakAirDownSpeed = 0;
    this._abyssSlingshotActive = false;

    if (wasGrounded && impactSpeed <= FALL_DAMAGE_SAFE_SPEED) return;
    if (impactSpeed <= FALL_DAMAGE_SAFE_SPEED) return;

    const rawDamage = Math.min(
      FALL_DAMAGE_MAX,
      Math.round((impactSpeed - FALL_DAMAGE_SAFE_SPEED) * FALL_DAMAGE_RATE),
    );
    if (rawDamage <= 0) return;

    const fallSpec = this.getActiveFactionVehicle();
    const fallFormMult = fallSpec
      ? fallSpec.damageMultiplier
      : this._activeFormId === 'siege_monolith'
        ? 0.5
        : 1.0;
    const effectiveDamage =
      rawDamage *
      fallFormMult *
      this._fallDamageMultiplier *
      this._difficultyFallDamageMultiplier;
    this.callbacks.onFallImpact?.(effectiveDamage, impactSpeed);
    this.applyDamage(rawDamage, 'fall');
  }

  /** Ground solver shared cleanly by Vector Cycle and Siege Monolith with per-form tuning. */
  private updateGroundForm(
    safeDt: number,
    input: PlayerInputState,
    world: WorldQuery,
    t: GroundFormTuning,
  ): void {
    const spec = this.getActiveFactionVehicle();
    const wasGrounded = this._grounded;
    const throttle = resolveThrottleInput(input);
    const steer = resolveSteerInput(input);

    // 1. Boost handling
    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && (throttle > 0 || input.forward || this._forwardSpeed > 4);
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(
        t.boostEnergyRate * this._boostDrainMultiplier,
        safeDt,
        t.boostLockoutSec,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    // 2. Non-inverted steering: A always turns left (CCW), D always turns right (CW), plus optional RMB mouse steering
    const cycleSpeedMult =
      this._activeFormId === 'cycle' ? this._cycleTopSpeedMultiplier : 1.0;
    const flagSpeedMult = this.getFlagSpeedMultiplier();
    const baseCruise = spec ? spec.cruiseSpeed : t.cruiseMax;
    const baseBoost = spec ? spec.boostSpeed : t.boostMax;
    const effectiveCruiseMax = baseCruise * cycleSpeedMult * this._topSpeedMultiplier * flagSpeedMult;
    const effectiveBoostMax = baseBoost * this._boostSpeedMultiplier * cycleSpeedMult * flagSpeedMult;
    const speedRatio = clampScalar(Math.abs(this._forwardSpeed) / effectiveBoostMax, 0, 1);
    const turnMult = spec ? spec.turnRateMultiplier : 1.0;
    const turnRate =
      (t.baseTurnRate - speedRatio * t.speedTurnDamp) *
      turnMult *
      (this._grounded ? 1.0 : 0.58);
    const mouseYaw =
      typeof input.steerYawDelta === 'number' && Number.isFinite(input.steerYawDelta)
        ? clampScalar(input.steerYawDelta, -0.45, 0.45)
        : 0;
    this._yaw += steer * turnRate * safeDt + mouseYaw * (this._grounded ? 1.0 : 0.65);
    this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));

    const bankAuthority = clampScalar(Math.abs(this._forwardSpeed) / 14, 0.2, 1.0);
    const mouseSteerNorm = clampScalar(mouseYaw / Math.max(0.01, turnRate * safeDt), -1, 1);
    const effectiveSteer = clampScalar(steer + mouseSteerNorm, -1, 1);
    const targetBank = effectiveSteer * t.maxBank * bankAuthority;
    this._bankAngle += (targetBank - this._bankAngle) * expDampFactor(11, safeDt);

    // 3. Longitudinal acceleration, braking, coasting, boost thrust, overspeed & grade response
    const onExpressway = this._grounded && this._surfaceType === 'highway';
    const expressMult = onExpressway ? t.expressMult : 1.0;
    const grade = this._grounded
      ? clampScalar(
          -(this.forward.x * this.surfaceNormal.x + this.forward.z * this.surfaceNormal.z),
          -0.65,
          0.65,
        )
      : 0;
    const baseCruiseCap = effectiveCruiseMax * expressMult;
    const cruiseCap = this.resolveOverspeedCap(
      baseCruiseCap - Math.max(0, grade) * t.gradeCruisePenalty + Math.max(0, -grade) * 11.0,
    );
    const maxForward = this.resolveOverspeedCap(
      (this._boosting ? effectiveBoostMax : effectiveCruiseMax) * expressMult,
    );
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
      const desiredCruise = throttle >= 0.98 ? cruiseCap : cruiseCap * clampScalar(throttle, 0.25, 1);
      if (this._forwardSpeed > desiredCruise) {
        this._forwardSpeed = Math.max(desiredCruise, this._forwardSpeed - 18 * safeDt);
      } else {
        const climbAccel = Math.max(12, t.cruiseAccel - grade * t.gradeAccelPenalty) * clampScalar(throttle, 0.35, 1);
        this._forwardSpeed = Math.min(desiredCruise, this._forwardSpeed + climbAccel * safeDt);
      }
    } else if (throttle < 0) {
      const mag = clampScalar(-throttle, 0.35, 1);
      const decel = (this._forwardSpeed > 0 ? t.brakeDecel : t.cruiseAccel * 0.7) * mag;
      const revCap = t.reverseMax * mag;
      this._forwardSpeed = Math.max(-revCap, this._forwardSpeed - decel * safeDt);
    } else if (!this._abyssSlingshotActive) {
      const drag = (this._overspeedTimer > 0 ? t.coastDrag * 0.35 : t.coastDrag) * safeDt;
      if (Math.abs(this._forwardSpeed) <= drag) {
        this._forwardSpeed = 0;
      } else {
        this._forwardSpeed -= Math.sign(this._forwardSpeed) * drag;
      }
      if (t.canJump && Math.abs(grade) > 0.12) {
        this._forwardSpeed = clampScalar(
          this._forwardSpeed - grade * 9.5 * safeDt,
          -t.reverseMax,
          Math.max(baseCruiseCap + 8.0, cruiseCap),
        );
      }
    }

    // 4. Jump / Electromagnetic Launch (Cycle only)
    if (!input.jump) {
      this._jumpConsumed = false;
    }
    const canJump = t.canJump && (this._grounded || this._coyoteTimer > 0) && !this._jumpConsumed;
    if (input.jump && canJump && this.energyPool.trySpend(JUMP_ENERGY_COST, JUMP_LOCKOUT_SEC)) {
      this.velocity.y = spec && spec.jumpImpulse > 0 ? spec.jumpImpulse : JUMP_IMPULSE;
      this._grounded = false;
      this._coyoteTimer = 0;
      this._jumpConsumed = true;
      this.callbacks.onJump?.();
    }

    // 5. Integrate horizontal & vertical velocity
    const targetVx = this.forward.x * this._forwardSpeed;
    const targetVz = this.forward.z * this._forwardSpeed;
    const grip = this._grounded
      ? 14
      : this._abyssSlingshotActive
        ? throttle !== 0 || steer !== 0
          ? 1.4
          : 0.2
        : 3.5;
    const gripAlpha = expDampFactor(grip, safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * gripAlpha;
    this.velocity.z += (targetVz - this.velocity.z) * gripAlpha;

    if (!this._grounded) {
      this.velocity.y -= GRAVITY * safeDt;
    }
    if (this.velocity.y < 0) {
      this._peakAirDownSpeed = Math.max(this._peakAirDownSpeed, -this.velocity.y);
    }

    // 5b. 3D sub-stepped horizontal & vertical integration, wall/bumper collision, ramp tracking & bedrock clamp
    const stepX = this.velocity.x * safeDt;
    const stepZ = this.velocity.z * safeDt;
    const totalDist = Math.hypot(stepX, this.velocity.y * safeDt, stepZ);
    const subSteps = totalDist > 0.65 ? Math.min(16, Math.ceil(totalDist / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const subDt = safeDt * invSub;
    const downSnap = this._boosting || this._overspeedTimer > 0 ? 0.55 : 1.35;
    const collisionRadius = spec ? spec.collisionRadius : t.collisionRadius;
    const headClearance = spec ? spec.headClearance : t.headClearance;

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
            collisionRadius,
            1.15,
            headClearance,
            t.minClimbNormalY + 0.02,
          )
        : world.resolveHorizontalCollision?.(
            this.position.x,
            this.position.y,
            this.position.z,
            collisionRadius,
          );
      if (wallHit) {
        this.position.x += wallHit.pushX;
        this.position.z += wallHit.pushZ;
        if (this.handleElasticBumperContact(wallHit)) {
          break;
        }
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
      headClearance,
      t.ceilingProbeRadius,
      1.2,
      this.prevPosition.x,
      this.prevPosition.z,
      0,
      () => {
        this.velocity.y = Math.min(0, -this.velocity.y * 0.15);
      },
    );

    // 6. Height-aware surface sampling, grounding, slope alignment, fall damage & abyss trampoline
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

      this.resolveLandingFallDamage(wasGrounded);
      if (this._isGameOver) return;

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

      // Two-stage Deforming Electromagnetic Abyss Trampoline Catch!
      if (!isDrivable && this.position.y <= ABYSS_CATCH_Y && this.velocity.y <= 4.0) {
        this.beginAbyssTrampolineCatch(world);
      }
    }

    this._altitude = isDrivable
      ? Math.max(0, this.position.y - surface.height)
      : Math.max(0, this.position.y - ABYSS_FLOOR_Y);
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
      const nextClearance = ceiling.height - floorSample.height;
      const prevFloor = world.sampleSurface(revertX, revertZ, this.position.y, 0.35);
      const prevCeil =
        prevFloor.surfaceType !== 'abyss'
          ? world.sampleCeiling?.(
              revertX,
              prevFloor.height,
              revertZ,
              probeRadius,
              headClearance + extraSearchHeight + 1.5,
            )
          : null;
      const prevClearance =
        prevCeil && prevFloor.surfaceType !== 'abyss'
          ? prevCeil.height - prevFloor.height
          : Infinity;

      // Case A: entering an unpassable low pinch-point from open space -> block entry cleanly
      if (prevClearance >= headClearance) {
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
        if (prevFloor.surfaceType !== 'abyss' && this.position.y < prevFloor.height + floorPadding) {
          this.position.y = prevFloor.height + floorPadding;
        }
        if (this.velocity.y > 0) this.velocity.y = 0;
        return true;
      }

      // Case B: ALREADY inside a tight pinch wedge -> NEVER freeze the player!
      // Allow any movement that does not worsen clearance, and assist laterally toward open air.
      const worsened = nextClearance < prevClearance - 0.02;
      if (worsened) {
        this.position.x = revertX;
        this.position.z = revertZ;
      }

      const activeFloor = worsened ? prevFloor : floorSample;
      const baseClearance = worsened ? prevClearance : nextClearance;
      if (activeFloor.surfaceType !== 'abyss' && this.position.y < activeFloor.height + floorPadding) {
        this.position.y = activeFloor.height + floorPadding;
      }
      if (this.velocity.y > 0) this.velocity.y = 0;

      // Probe 8 radial directions at 2.5m & 4.5m to nudge out from under low road lips
      let bestEscapeX = 0;
      let bestEscapeZ = 0;
      let bestGain = 0.04;
      for (const probeDist of [2.5, 4.5]) {
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const dirX = Math.cos(ang);
          const dirZ = Math.sin(ang);
          const cx = this.position.x + dirX * probeDist;
          const cz = this.position.z + dirZ * probeDist;
          const cFloor = world.sampleSurface(cx, cz, this.position.y, 0.5);
          if (cFloor.surfaceType === 'abyss') continue;
          const cCeil = world.sampleCeiling?.(
            cx,
            cFloor.height,
            cz,
            probeRadius,
            headClearance + extraSearchHeight + 1.5,
          );
          const cClear = cCeil ? cCeil.height - cFloor.height : headClearance + 8.0;
          const gain = cClear - baseClearance;
          if (gain > bestGain) {
            bestGain = gain;
            bestEscapeX = dirX;
            bestEscapeZ = dirZ;
          }
        }
        if (bestGain >= headClearance - baseClearance) break;
      }

      if (bestEscapeX !== 0 || bestEscapeZ !== 0) {
        // Gentle lateral escape push toward open clearance (never pushes deeper or underground)
        const nudge = worsened ? 0.55 : 0.28;
        this.position.x += bestEscapeX * nudge;
        this.position.z += bestEscapeZ * nudge;
        const nudgedFloor = world.sampleSurface(this.position.x, this.position.z, this.position.y, 0.5);
        if (nudgedFloor.surfaceType !== 'abyss' && this.position.y < nudgedFloor.height + floorPadding) {
          this.position.y = nudgedFloor.height + floorPadding;
        }
        const outwardSpeed = this.velocity.x * bestEscapeX + this.velocity.z * bestEscapeZ;
        if (worsened && outwardSpeed < 6.0) {
          this.velocity.x += bestEscapeX * (6.0 - outwardSpeed);
          this.velocity.z += bestEscapeZ * (6.0 - outwardSpeed);
          this._forwardSpeed = this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      } else if (worsened && ceiling.height - activeFloor.height < 3.6) {
        // Surrounded under a low grounded road/platform slab -> cleanly step UP onto its top deck
        const deck = world.sampleSurface(this.position.x, this.position.z, ceiling.height + 3.2, 1.5);
        if (
          (deck.surfaceType === 'highway' || deck.surfaceType === 'plate') &&
          deck.height >= ceiling.height - 0.25 &&
          deck.height <= ceiling.height + 3.6
        ) {
          this.position.y = deck.height + 0.08;
          this._grounded = true;
          this.velocity.y = 0;
        }
      }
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
    const spec = this.getActiveFactionVehicle();
    const throttle = resolveThrottleInput(input);
    const steer = resolveSteerInput(input);
    const verticalInput = (input.jump ? 1 : 0) - (input.descend ? 1 : 0);

    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && (throttle !== 0 || verticalInput !== 0 || this.speed > 4);
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(
        HOVER_BOOST_ENERGY_RATE * this._boostDrainMultiplier,
        safeDt,
        HOVER_BOOST_LOCKOUT_SEC,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    const flagSpeedMult = this.getFlagSpeedMultiplier();
    const hoverBaseCruise = (spec ? spec.cruiseSpeed : HOVER_CRUISE_SPEED) * flagSpeedMult;
    const hoverBaseBoost = (spec ? spec.boostSpeed : HOVER_BOOST_SPEED) * flagSpeedMult;
    const hoverBoostCap = hoverBaseBoost * this._boostSpeedMultiplier;
    const speedRatio = clampScalar(Math.abs(this._forwardSpeed) / hoverBoostCap, 0, 1);
    const turnRate = (2.65 - speedRatio * 0.55) * (spec ? spec.turnRateMultiplier : 1.0);
    const mouseYaw =
      typeof input.steerYawDelta === 'number' && Number.isFinite(input.steerYawDelta)
        ? clampScalar(input.steerYawDelta, -0.45, 0.45)
        : 0;
    const mousePitch =
      typeof input.steerPitchDelta === 'number' && Number.isFinite(input.steerPitchDelta)
        ? clampScalar(input.steerPitchDelta, -0.45, 0.45)
        : 0;
    const effectiveCamPitch = resolveFlyerCameraPitch(input.cameraPitch);
    this._yaw += steer * turnRate * safeDt + mouseYaw;
    const horizFwdX = -Math.sin(this._yaw);
    const horizFwdZ = -Math.cos(this._yaw);

    // Decompose W/S thrust cleanly along the 3D camera forward vector (cos(pitch) horiz, sin(pitch) vert);
    // releasing W/S holds current hover altitude cleanly while Space/C remain additive pure-vertical controls.
    const flightPitch = throttle !== 0 ? effectiveCamPitch : 0;
    const cosP = Math.cos(flightPitch);
    const sinP = Math.sin(flightPitch);
    this.forward.set(horizFwdX * cosP, sinP, horizFwdZ * cosP).normalize();

    const maxFwd = this.resolveOverspeedCap(
      this._boosting ? hoverBoostCap : hoverBaseCruise * this._topSpeedMultiplier,
    );
    const targetSpeed =
      throttle > 0
        ? maxFwd * (this._boosting ? 1 : throttle)
        : throttle < 0
          ? HOVER_REVERSE_SPEED * flagSpeedMult * throttle
          : 0;
    const accelLambda =
      this._overspeedTimer > 0 && this._forwardSpeed > hoverBoostCap
        ? 1.4
        : throttle !== 0
          ? this._boosting
            ? 7.5
            : 5.8
          : 4.2;
    this._forwardSpeed += (targetSpeed - this._forwardSpeed) * expDampFactor(accelLambda, safeDt);

    const targetVx = this.forward.x * this._forwardSpeed;
    const targetVz = this.forward.z * this._forwardSpeed;
    const camFlightVy = throttle !== 0 ? this.forward.y * this._forwardSpeed : 0;
    const mouseClimbVel = clampScalar(
      (mousePitch / Math.max(0.008, safeDt)) * 18.0,
      -HOVER_VERTICAL_SPEED * 1.4,
      HOVER_VERTICAL_SPEED * 1.4,
    );
    const maxVertSpeed = Math.max(HOVER_VERTICAL_SPEED * 1.4, hoverBoostCap * 0.85);
    const targetVy = clampScalar(
      camFlightVy + verticalInput * HOVER_VERTICAL_SPEED + mouseClimbVel,
      -maxVertSpeed,
      maxVertSpeed,
    );
    const moveAlpha = expDampFactor(8.5, safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * moveAlpha;
    this.velocity.z += (targetVz - this.velocity.z) * moveAlpha;
    this.velocity.y += (targetVy - this.velocity.y) * expDampFactor(9.5, safeDt);

    // Responsive chassis nose pitch along camera flight vector, vertical climb, and mouse steering bank
    const mouseSteerNorm = clampScalar(mouseYaw / Math.max(0.01, turnRate * safeDt), -1, 1);
    const effectiveSteer = clampScalar(steer + mouseSteerNorm, -1, 1);
    this._bankAngle += (effectiveSteer * 0.28 - this._bankAngle) * expDampFactor(10, safeDt);
    const camVisualPitch =
      throttle !== 0
        ? effectiveCamPitch * (throttle > 0 ? 0.85 : -0.45)
        : effectiveCamPitch * 0.35;
    const levelThrottleTilt = Math.abs(effectiveCamPitch) > 0.01 ? 0 : -throttle * 0.12;
    const targetPitch = clampScalar(
      camVisualPitch +
        levelThrottleTilt +
        verticalInput * 0.16 +
        clampScalar(mousePitch * 4.0, -0.18, 0.18),
      -0.55,
      0.55,
    );
    this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(9, safeDt);
    this.surfaceNormal.lerp(this.tmpTargetNormal.set(0, 1, 0), expDampFactor(8, safeDt)).normalize();

    const stepDist = this.velocity.length() * safeDt;
    const subSteps = stepDist > 0.65 ? Math.min(12, Math.ceil(stepDist / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const radius = spec ? spec.collisionRadius : FORM_COLLISION_RADIUS.hover_prism;
    const headClearance = spec ? spec.headClearance : FORM_HEAD_CLEARANCE.hover_prism;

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
        if (this.handleElasticBumperContact(wallHit)) {
          break;
        }
        const inward = this.velocity.x * wallHit.normalX + this.velocity.z * wallHit.normalZ;
        if (inward < 0) {
          this.velocity.x -= wallHit.normalX * inward * 1.05;
          this.velocity.z -= wallHit.normalZ * inward * 1.05;
          this._forwardSpeed =
            this.velocity.x * this.forward.x +
            this.velocity.y * this.forward.y +
            this.velocity.z * this.forward.z;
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

    // Soft repulsor cushion above drivable surfaces; free glide + membrane bounce over abyss chasms!
    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    this._surfaceType = surface.surfaceType;
    this.trackBiome(surface.biomeId);

    const groundRefY = surface.surfaceType !== 'abyss' ? surface.height : 0;
    const maxAllowedY = this.resolveEffectiveCeilingWorldY(groundRefY);
    if (maxAllowedY !== null && this.position.y > maxAllowedY) {
      this.position.y = maxAllowedY;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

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
      if (this.position.y <= ABYSS_CATCH_Y && this.velocity.y <= 0) {
        this.position.y = ABYSS_CATCH_Y + 0.8;
        this.velocity.y = Math.max(this.velocity.y, 44);
        this._abyssSlingshotCount++;
        const impact = new THREE.Vector3(this.position.x, ABYSS_FLOOR_Y, this.position.z);
        this.callbacks.onAbyssImpactStart?.(impact);
        this.callbacks.onAbyssSlingshotLaunch?.(impact, this.velocity.clone());
      }
      this._altitude = Math.max(0, this.position.y - ABYSS_FLOOR_Y);
    }

    this._peakAirDownSpeed = 0;
    this._grounded = false;
    this._airtime += safeDt;
  }

  /**
   * Form 3 (Delta Wing): true 3D banked flight with skillful energy & altitude dynamics —
   * W forward throttle (56 m/s), S airbrake (32 m/s), Shift afterburner (92 m/s, 22 E/s),
   * Space climb (11 E/s; softens into smooth glide if empty) / C-Ctrl dive (energy recovery bonus),
   * soft atmospheric ceiling drag above 150m, RMB mouse pitch (respecting `invertFlightPitch`),
   * and safe floor/ceiling/wall deflection.
   */
  private updateDeltaWing(safeDt: number, input: PlayerInputState, world: WorldQuery): void {
    const spec = this.getActiveFactionVehicle();
    const throttle = resolveThrottleInput(input);
    const climb = input.jump;
    const dive = Boolean(input.descend);
    const pitchInput = (climb ? 1 : 0) - (dive ? 1 : 0);
    const steer = resolveSteerInput(input);

    // Afterburner surge (56 -> 92 m/s * Kinetic Overdrive, 22 E/s); airbrake S overrides boost cleanly
    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && throttle >= 0 && !input.backward;
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(
        DELTA_BOOST_ENERGY_RATE * this._boostDrainMultiplier,
        safeDt,
        DELTA_BOOST_LOCKOUT_SEC,
      );
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    // Continuous forward airspeed: S airbrake, neutral glide, W cruise, Shift afterburner (scaled -40% when carrying CTF flag)
    const airbraking = throttle < 0 && !this._boosting;
    const flagSpeedMult = this.getFlagSpeedMultiplier();
    const effectiveAirbrakeSpeed = DELTA_AIRBRAKE_SPEED * flagSpeedMult;
    const deltaBaseCruise = (spec ? spec.cruiseSpeed : DELTA_CRUISE_SPEED) * flagSpeedMult;
    const deltaBaseBoost = (spec ? spec.boostSpeed : DELTA_BOOST_SPEED) * flagSpeedMult;
    const deltaGlide = spec
      ? Math.max(effectiveAirbrakeSpeed + 2, deltaBaseCruise * 0.82)
      : DELTA_GLIDE_SPEED * flagSpeedMult;
    const deltaBoostCap = deltaBaseBoost * this._boostSpeedMultiplier;
    const deltaMaxCap = this.resolveOverspeedCap(deltaBoostCap);
    const fullCruise = deltaBaseCruise * this._topSpeedMultiplier;
    const baseTargetSpeed = this._boosting
      ? deltaBoostCap
      : throttle > 0
        ? deltaGlide + (fullCruise - deltaGlide) * throttle
        : airbraking
          ? deltaGlide + (effectiveAirbrakeSpeed - deltaGlide) * Math.min(1, -throttle)
          : deltaGlide;
    const targetSpeed = airbraking ? baseTargetSpeed : this.resolveOverspeedCap(baseTargetSpeed);
    const speedLambda =
      this._overspeedTimer > 0 && !airbraking
        ? 1.8
        : this._boosting
          ? 5.2
          : airbraking
            ? 6.4
            : throttle > 0
              ? 4.8
              : 2.4;
    const currentSpeed = Math.max(effectiveAirbrakeSpeed, this._forwardSpeed);
    this._forwardSpeed = clampScalar(
      currentSpeed + (targetSpeed - currentSpeed) * expDampFactor(speedLambda, safeDt),
      effectiveAirbrakeSpeed,
      deltaMaxCap,
    );

    // Smooth pitch climb/dive: direct RMB mouse pitch [-0.85..+0.85] respects invertFlightPitch
    const mouseYaw =
      typeof input.steerYawDelta === 'number' && Number.isFinite(input.steerYawDelta)
        ? clampScalar(input.steerYawDelta, -0.45, 0.45)
        : 0;
    const rawMousePitch =
      typeof input.steerPitchDelta === 'number' && Number.isFinite(input.steerPitchDelta)
        ? clampScalar(input.steerPitchDelta, -0.45, 0.45)
        : 0;
    const mousePitch = this._invertFlightPitch ? -rawMousePitch : rawMousePitch;
    const hasCameraPitch =
      typeof input.cameraPitch === 'number' && Number.isFinite(input.cameraPitch);
    const effectiveCamPitch = resolveFlyerCameraPitch(input.cameraPitch);

    // Sustained climbing draws 11 E/s (* energy efficiency); empty energy softens into smooth glide
    // until Energy recharges above DELTA_CLIMB_RECHARGE_THRESHOLD; downward diving grants bonus recovery!
    const wantsClimb =
      !dive &&
      (climb ||
        mousePitch > 1e-4 ||
        (pitchInput === 0 && effectiveCamPitch > 0.05) ||
        this._pitchAngle > 0.08);
    if (this.energyPool.energy <= DELTA_CLIMB_ENERGY_FLOOR) {
      this._deltaClimbExhausted = true;
    } else if (
      this._deltaClimbExhausted &&
      this.energyPool.energy >= DELTA_CLIMB_RECHARGE_THRESHOLD
    ) {
      this._deltaClimbExhausted = false;
    }

    let climbAuthority = 1.0;
    if (wantsClimb) {
      if (!this._deltaClimbExhausted && this.energyPool.energy > DELTA_CLIMB_ENERGY_FLOOR) {
        const climbScale =
          climb || mousePitch > 1e-4
            ? 1.0
            : clampScalar(
                Math.max(this._pitchAngle, pitchInput === 0 ? effectiveCamPitch : 0) / DELTA_MAX_PITCH,
                0.35,
                1.0,
              );
        this.energyPool.drainContinuous(
          DELTA_CLIMB_ENERGY_RATE * climbScale * this._boostDrainMultiplier,
          safeDt,
          DELTA_CLIMB_LOCKOUT_SEC,
        );
        if (this.energyPool.energy <= DELTA_CLIMB_ENERGY_FLOOR) {
          this._deltaClimbExhausted = true;
          climbAuthority = 0;
        }
      } else {
        climbAuthority = 0;
      }
    } else if (
      !this._boosting &&
      (dive || (pitchInput === 0 && effectiveCamPitch < -0.05) || this._pitchAngle < -0.08)
    ) {
      const divePitchRef = Math.min(this._pitchAngle, pitchInput === 0 ? effectiveCamPitch : 0);
      const diveFactor = clampScalar(
        -divePitchRef / DELTA_MAX_PITCH,
        dive ? 0.5 : 0.2,
        1.0,
      );
      this.energyPool.restore(DELTA_DIVE_ENERGY_BONUS_RATE * diveFactor * safeDt);
    }

    // Soft atmospheric ceiling drag above 150m (or below active competitive/flag-carrier ceiling)
    const preSurf = world.sampleSurface(this.position.x, this.position.z, this.position.y, 1.5);
    const preGroundY = preSurf.surfaceType !== 'abyss' ? preSurf.height : 0;
    const preHardCeilingY = this.resolveEffectiveCeilingWorldY(preGroundY);
    const softCeilingY =
      preHardCeilingY !== null
        ? Math.max(preGroundY + 4, preHardCeilingY - 6)
        : DELTA_SOFT_CEILING_Y;
    const ceilingExcess = Math.max(0, this.position.y - softCeilingY);
    const ceilingBand = preHardCeilingY !== null ? 6.0 : 30.0;
    const ceilingDrag = clampScalar(ceilingExcess / ceilingBand, 0, 1);
    const effectiveClimbAuth = climbAuthority * (1 - ceilingDrag);

    if (Math.abs(mousePitch) > 1e-6) {
      const effMousePitch = mousePitch > 0 ? mousePitch * effectiveClimbAuth : mousePitch;
      this._pitchAngle = clampScalar(this._pitchAngle + effMousePitch, -0.85, 0.85);
    } else if (pitchInput !== 0) {
      const effPitchInput = pitchInput > 0 ? pitchInput * effectiveClimbAuth : pitchInput;
      const targetPitch = effPitchInput * DELTA_MAX_PITCH;
      this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(5.8, safeDt);
      this._pitchAngle = clampScalar(this._pitchAngle, -0.85, 0.85);
    } else if (hasCameraPitch) {
      // Camera-directed 3D flight: smoothly align Delta Wing trajectory to active camera pitch
      const targetPitch =
        effectiveCamPitch > 0 ? effectiveCamPitch * effectiveClimbAuth : effectiveCamPitch;
      const pitchLambda = Math.abs(effectiveCamPitch) > 1e-4 ? 6.8 : 4.2;
      this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(pitchLambda, safeDt);
      this._pitchAngle = clampScalar(this._pitchAngle, -0.85, 0.85);
    } else if (input.mouseSteerActive) {
      this._pitchAngle = clampScalar(this._pitchAngle, -0.85, 0.85);
    } else {
      this._pitchAngle += (0 - this._pitchAngle) * expDampFactor(4.0, safeDt);
      this._pitchAngle = clampScalar(this._pitchAngle, -0.85, 0.85);
    }

    if (climbAuthority <= 0 && this._pitchAngle > 0) {
      this._pitchAngle += (0 - this._pitchAngle) * expDampFactor(4.5, safeDt);
    }
    if (ceilingExcess > 0) {
      const ceilingTargetPitch = ceilingExcess > (preHardCeilingY !== null ? 3 : 24) ? -0.05 : 0;
      if (this._pitchAngle > ceilingTargetPitch) {
        const ceilingPull = 2.4 + ceilingDrag * 7.6;
        this._pitchAngle +=
          (ceilingTargetPitch - this._pitchAngle) * expDampFactor(ceilingPull, safeDt);
      }
    }

    // Banked aerodynamic turn (±0.72 rad roll) with tighter turn authority during S airbrake
    const airbrakeTurnBonus = clampScalar(
      (deltaBaseCruise - this._forwardSpeed) / Math.max(4, deltaBaseCruise - effectiveAirbrakeSpeed),
      0,
      1,
    );
    const yawTurnRate = (1.9 + airbrakeTurnBonus * 0.55) * (spec ? spec.turnRateMultiplier : 1.0);
    const mouseSteerNorm = clampScalar(mouseYaw / Math.max(0.01, yawTurnRate * safeDt), -1, 1);
    const effectiveSteer = clampScalar(steer + mouseSteerNorm, -1, 1);
    const targetBank = effectiveSteer * DELTA_MAX_BANK;
    this._bankAngle += (targetBank - this._bankAngle) * expDampFactor(7.2, safeDt);
    this._yaw += steer * yawTurnRate * safeDt + mouseYaw;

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

    // Sub-stepped 3D integration with safe floor skim, ceiling skim & glancing wall/bumper deflection
    const totalStep = this.velocity.length() * safeDt;
    const subSteps = totalStep > 0.65 ? Math.min(16, Math.ceil(totalStep / 0.65)) : 1;
    const invSub = 1 / subSteps;
    const radius = spec ? spec.collisionRadius : FORM_COLLISION_RADIUS.delta_wing;
    const headClearance = spec ? spec.headClearance : FORM_HEAD_CLEARANCE.delta_wing;
    const minWallSpeed = airbraking ? effectiveAirbrakeSpeed : DELTA_LAUNCH_AIRSPEED * flagSpeedMult;

    let latestSurface = preSurf;
    for (let s = 0; s < subSteps; s++) {
      const subPrevX = this.position.x;
      const subPrevZ = this.position.z;

      this.position.x += this.velocity.x * safeDt * invSub;
      this.position.y += this.velocity.y * safeDt * invSub;
      this.position.z += this.velocity.z * safeDt * invSub;

      // Glancing wall deflection or Elastic Bumper slingshot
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
        if (this.handleElasticBumperContact(wallHit)) {
          break;
        }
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
            const scale = Math.max(minWallSpeed, horizLen) / horizLen;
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

    // Firm competitive overhead energy ceiling (aligned 1:1 with visual ceiling) & heavy CTF carrier cap (30m AGL)
    const groundRefY = latestSurface.surfaceType !== 'abyss' ? latestSurface.height : 0;
    const maxAllowedY = this.resolveEffectiveCeilingWorldY(groundRefY);
    if (maxAllowedY !== null && this.position.y > maxAllowedY) {
      this.position.y = maxAllowedY;
      if (this.velocity.y > 0) this.velocity.y = 0;
      if (this._pitchAngle > 0) this._pitchAngle = 0;
    }

    this._surfaceType = latestSurface.surfaceType;
    this.trackBiome(latestSurface.biomeId);
    if (latestSurface.surfaceType !== 'abyss') {
      this._altitude = Math.max(0, this.position.y - latestSurface.height);
      if (this._altitude < 60) {
        this.maybeRecordSafeAnchor(safeDt, latestSurface);
      }
    } else {
      if (this.position.y <= ABYSS_CATCH_Y && this.velocity.y <= 0) {
        this.position.y = ABYSS_CATCH_Y + 1.0;
        this.velocity.y = Math.max(this.velocity.y, 46);
        this._pitchAngle = Math.max(this._pitchAngle, 0.38);
        this._abyssSlingshotCount++;
        const impact = new THREE.Vector3(this.position.x, ABYSS_FLOOR_Y, this.position.z);
        this.callbacks.onAbyssImpactStart?.(impact);
        this.callbacks.onAbyssSlingshotLaunch?.(impact, this.velocity.clone());
      }
      this._altitude = Math.max(0, this.position.y - ABYSS_FLOOR_Y);
    }

    this._peakAirDownSpeed = 0;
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

    if (this._mode === 'normal') {
      const resolved = this.callbacks.resolveBaseReassemblyPose?.(fallPos);
      const basePos = resolved ? resolved.position.clone() : this.spawnPosition.clone();
      basePos.y += 0.25;
      const baseYaw = resolved ? resolved.yaw : this.spawnYaw;
      this._reassemblyBaseName = resolved?.baseName ?? 'SPAWN HUB';
      this.snapMotionPose(basePos, baseYaw);
      this.lastSafePosition.copy(basePos);
      this._lastSafeYaw = baseYaw;
      this._respawnFlash = 1.0;
      this._integrity = 0;
      this._shield = 0;
      this._shieldRegenDelay = 0;
      this._combatRegenDelay = 0;
      this._damageFlash = 0;
      this._reassemblyTotalSec = NORMAL_REASSEMBLY_DURATION_SEC;
      this._reassemblyRemainingSec = NORMAL_REASSEMBLY_DURATION_SEC;
      this.energyPool.reset();

      this.callbacks.onDerezz?.({
        mode: 'normal',
        position: fallPos,
        respawnPosition: this.position.clone(),
        reassembling: true,
        baseName: this._reassemblyBaseName,
      });
    } else if (this._mode === 'sandbox') {
      const resolved = this.callbacks.resolveBaseReassemblyPose?.(fallPos);
      const target = resolved ? resolved.position.clone() : respawnPos.clone();
      const targetYaw = resolved ? resolved.yaw : this._lastSafeYaw;
      target.y += 0.25;
      this.snapMotionPose(target, targetYaw);
      this.lastSafePosition.copy(target);
      this._lastSafeYaw = targetYaw;
      this._respawnFlash = 1.0;
      this._integrity = this._maxIntegrity;
      this.syncFactionShieldCap(true);
      this._combatRegenDelay = 0;
      this._damageFlash = 0;
      this.energyPool.reset();

      this.callbacks.onDerezz?.({
        mode: 'sandbox',
        position: fallPos,
        respawnPosition: this.position.clone(),
        reassembling: false,
        baseName: resolved?.baseName,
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
        reassembling: false,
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

  /** Exports run telemetry for persistent save snapshots. */
  exportTelemetry(): SaveTelemetryData {
    return {
      elapsedSeconds: this.telemetry.elapsedSeconds,
      distanceTravelled: this.telemetry.distanceTravelled,
      boltsFired: this.telemetry.boltsFired,
      topSpeed: this.telemetry.topSpeed,
      biomesVisited: Array.from(this.telemetry.biomesVisited).sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
      derezzCount: this._derezzCount,
    };
  }

  /** Restores run telemetry cleanly from a saved snapshot. */
  restoreTelemetry(data: SaveTelemetryData): void {
    this.telemetry.elapsedSeconds =
      Number.isFinite(data.elapsedSeconds) && data.elapsedSeconds > 0 ? data.elapsedSeconds : 0;
    this.telemetry.distanceTravelled =
      Number.isFinite(data.distanceTravelled) && data.distanceTravelled > 0
        ? data.distanceTravelled
        : 0;
    this.telemetry.boltsFired =
      Number.isFinite(data.boltsFired) && data.boltsFired > 0 ? Math.floor(data.boltsFired) : 0;
    this.telemetry.topSpeed =
      Number.isFinite(data.topSpeed) && data.topSpeed > 0 ? data.topSpeed : 0;
    this.telemetry.biomesVisited.clear();
    if (Array.isArray(data.biomesVisited)) {
      for (const biome of data.biomesVisited) {
        if (typeof biome === 'string' && biome.length > 0) {
          this.telemetry.biomesVisited.add(biome);
        }
      }
    }
    this._derezzCount =
      Number.isFinite(data.derezzCount) && data.derezzCount > 0 ? Math.floor(data.derezzCount) : 0;
  }

  getState(): CycleMotionState {
    return {
      position: this.position,
      velocity: this.velocity,
      forward: this.forward,
      surfaceNormal: this.surfaceNormal,
      speed: this.speed,
      forwardSpeed: this._forwardSpeed,
      maxSpeed: this.resolveOverspeedCap(this._boosting ? this.maxBoostSpeed : this.maxCruiseSpeed),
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
      maxIntegrity: this._maxIntegrity,
      shield: this._shield,
      maxShield: this._maxShield,
      damageFlash: this._damageFlash,
      abyssSlingshotActive: this._abyssSlingshotActive,
      overspeedBoostRemaining: this._overspeedTimer,
      surfaceType: this._surfaceType,
      biomeId: this.telemetry.currentBiomeId,
      mode: this._mode,
      isGameOver: this._isGameOver,
      derezzCount: this._derezzCount,
      reassembling: this._reassemblyRemainingSec > 0,
      reassemblyProgress: this.reassemblyProgress,
      reassemblyRemainingSec: this._reassemblyRemainingSec,
      reassemblyBaseName: this._reassemblyBaseName,
    };
  }
}
