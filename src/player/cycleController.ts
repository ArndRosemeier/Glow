import * as THREE from 'three';
import { EnergyPool } from './energyPool.ts';
import {
  DEREZZ_Y,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type GameMode,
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

export interface CycleControllerCallbacks {
  onBoostStart?: () => void;
  onJump?: () => void;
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

/**
 * Arcade-weighty driving physics controller for the autonomous Vector Cycle.
 * Handles surface alignment, coyote-time electromagnetic jump, boost energy drain,
 * combat hull integrity, Sandbox recompile vs. Rogue permadeath, and run telemetry tracking.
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
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get maxCruiseSpeed(): number {
    return CRUISE_MAX_SPEED;
  }

  get maxBoostSpeed(): number {
    return BOOST_MAX_SPEED;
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

  /** Applies hostile Enforcer combat damage (0..100). Triggers recompile or Rogue permadeath at 0. */
  applyDamage(amount: number): boolean {
    if (this._isGameOver || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    this._integrity = Math.max(0, this._integrity - amount);
    this._combatRegenDelay = INTEGRITY_REGEN_DELAY_SEC;
    this._damageFlash = 1.0;
    this.callbacks.onDamage?.(amount, this._integrity);
    if (this._integrity <= 0) {
      this.handleDerezz();
      return true;
    }
    return false;
  }

  /** Records an energy bolt launch in run telemetry. */
  recordBoltFired(): void {
    this.telemetry.boltsFired++;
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
    this._grounded = true;
    this._boosting = false;
    this._airtime = 0;
    this._coyoteTimer = COYOTE_TIME_SEC;
    this._jumpConsumed = false;
  }

  /** Cleanly teleports the cycle onto a target world pose and updates its safe anchor. */
  teleport(
    pos: THREE.Vector3,
    yaw: number = this._yaw,
    surface?: SurfaceSample,
  ): void {
    this.snapMotionPose(pos, yaw, surface?.normal);
    this.lastSafePosition.copy(pos);
    this._lastSafeYaw = yaw;
    this._safeRecordTimer = 0;
    if (surface) {
      this._surfaceType = surface.surfaceType;
      this.trackBiome(surface.biomeId);
    }
  }

  /** Directly sets forward cruising velocity along the current heading (useful for scripted demos & testing). */
  setForwardSpeed(speed: number): void {
    this._forwardSpeed = clampScalar(speed, -REVERSE_MAX_SPEED, BOOST_MAX_SPEED);
    this.velocity.set(
      this.forward.x * this._forwardSpeed,
      0,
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

  /** Resets position, physics state, energy pool, integrity, and run telemetry cleanly. */
  resetRun(spawnPos: THREE.Vector3 = this.spawnPosition, spawnYaw: number = this.spawnYaw): void {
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

  /** Advances cycle physics, energy regen, integrity regen, surface tracking, and derezz checks by dt seconds. */
  update(dt: number, input: PlayerInputState, world: WorldQuery): CycleMotionState {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (safeDt <= 0 || this._isGameOver) {
      return this.getState();
    }

    this.telemetry.elapsedSeconds += safeDt;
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

    const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    // 1. Boost handling (continuous energy drain + lockout refresh)
    const wasBoosting = this._boosting;
    const wantsBoost = input.boost && (input.forward || this._forwardSpeed > 4);
    if (wantsBoost) {
      this._boosting = this.energyPool.drainContinuous(BOOST_ENERGY_RATE, safeDt, BOOST_LOCKOUT_SEC);
    } else {
      this._boosting = false;
    }
    if (this._boosting && !wasBoosting) {
      this.callbacks.onBoostStart?.();
    }

    // 2. Steering with speed-weighted agility & responsive banking roll
    // Consistent non-inverted steering: A ALWAYS turns left (CCW), D ALWAYS turns right (CW) even in reverse.
    const speedRatio = clampScalar(Math.abs(this._forwardSpeed) / BOOST_MAX_SPEED, 0, 1);
    const turnRate = (2.35 - speedRatio * 0.72) * (this._grounded ? 1.0 : 0.58);
    this._yaw += steer * turnRate * safeDt;
    this.forward.set(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));

    const bankAuthority = clampScalar(Math.abs(this._forwardSpeed) / 14, 0.2, 1.0);
    const targetBank = steer * MAX_BANK_ANGLE * bankAuthority;
    this._bankAngle += (targetBank - this._bankAngle) * expDampFactor(11, safeDt);

    // 3. Longitudinal acceleration, braking, coasting, boost thrust, and mountain grade weight/surge
    // Optional arterial light-highways grant a +14% express speed bonus & gentle energy trickle
    const onExpressway = this._grounded && this._surfaceType === 'highway';
    const expressMult = onExpressway ? 1.14 : 1.0;
    // grade > 0 when climbing uphill, grade < 0 when descending downhill
    const grade = this._grounded
      ? clampScalar(
          -(this.forward.x * this.surfaceNormal.x + this.forward.z * this.surfaceNormal.z),
          -0.65,
          0.65,
        )
      : 0;
    const baseCruiseCap = CRUISE_MAX_SPEED * expressMult;
    const cruiseCap =
      baseCruiseCap - Math.max(0, grade) * 14.0 + Math.max(0, -grade) * 11.0;
    const maxForward = (this._boosting ? BOOST_MAX_SPEED : CRUISE_MAX_SPEED) * expressMult;
    if (onExpressway && !this.energyPool.isLockedOut && !this._boosting) {
      this.energyPool.restore(6.0 * safeDt);
    }
    if (this._boosting) {
      const boostAccel = Math.max(48, BOOST_ACCEL - Math.max(0, grade) * 8.0 + Math.max(0, -grade) * 10.0);
      this._forwardSpeed = Math.min(maxForward, this._forwardSpeed + boostAccel * safeDt);
    } else if (throttle > 0) {
      if (this._forwardSpeed > cruiseCap) {
        // Gentle aerodynamic bleed back from boost/downhill surge down to cruise cap
        this._forwardSpeed = Math.max(cruiseCap, this._forwardSpeed - 18 * safeDt);
      } else {
        const climbAccel = Math.max(12, CRUISE_ACCEL - grade * 18.0);
        this._forwardSpeed = Math.min(cruiseCap, this._forwardSpeed + climbAccel * safeDt);
      }
    } else if (throttle < 0) {
      const decel = this._forwardSpeed > 0 ? BRAKE_DECEL : CRUISE_ACCEL * 0.7;
      this._forwardSpeed = Math.max(-REVERSE_MAX_SPEED, this._forwardSpeed - decel * safeDt);
    } else {
      // Smooth coasting drag + subtle gravity roll on slopes
      const drag = COAST_DRAG * safeDt;
      if (Math.abs(this._forwardSpeed) <= drag) {
        this._forwardSpeed = 0;
      } else {
        this._forwardSpeed -= Math.sign(this._forwardSpeed) * drag;
      }
      if (Math.abs(grade) > 0.12) {
        this._forwardSpeed = clampScalar(
          this._forwardSpeed - grade * 9.5 * safeDt,
          -REVERSE_MAX_SPEED,
          baseCruiseCap + 8.0,
        );
      }
    }

    // 4. Jump / Electromagnetic Launch (edge-triggered with 0.14s coyote time)
    if (!input.jump) {
      this._jumpConsumed = false;
    }
    const canJump = (this._grounded || this._coyoteTimer > 0) && !this._jumpConsumed;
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

    // 5b. Sub-stepped horizontal integration, ramp following & smooth sliding deflection against live visual wall geometry
    const stepX = this.velocity.x * safeDt;
    const stepZ = this.velocity.z * safeDt;
    const horizDist = Math.hypot(stepX, stepZ);
    const subSteps = horizDist > 0.75 ? Math.min(8, Math.ceil(horizDist / 0.75)) : 1;
    const invSub = 1 / subSteps;
    const subDy = (this.velocity.y * safeDt) * invSub;
    const downSnap = this._boosting ? 0.55 : 1.35;

    for (let s = 0; s < subSteps; s++) {
      this.position.x += this.velocity.x * safeDt * invSub;
      this.position.y += subDy;
      this.position.z += this.velocity.z * safeDt * invSub;

      // Grounded ramp/deck tracking per substep enables silky 82 m/s climbs up 28-32 deg ramps,
      // while guarding upward snaps with normal.y >= 0.68 so 60° mountain cliffs collide cleanly.
      if (this._grounded) {
        const subSurface = world.sampleSurface(
          this.position.x,
          this.position.z,
          this.position.y,
          1.15,
        );
        if (subSurface.surfaceType !== 'abyss') {
          const dy = subSurface.height - this.position.y;
          if (dy >= -downSnap && dy <= 1.15 && (subSurface.normal.y >= 0.68 || dy < 0)) {
            this.position.y = subSurface.height;
          }
        }
      }

      const wallHit = world.resolveHorizontalCollision?.(
        this.position.x,
        this.position.y,
        this.position.z,
        1.45,
      );
      if (wallHit) {
        this.position.x += wallHit.pushX;
        this.position.z += wallHit.pushZ;
        const inward = this.velocity.x * wallHit.normalX + this.velocity.z * wallHit.normalZ;
        if (inward < 0) {
          // Strip inward velocity component so the cycle slides cleanly along the visual wall
          this.velocity.x -= wallHit.normalX * inward * 1.1;
          this.velocity.z -= wallHit.normalZ * inward * 1.1;
          this._forwardSpeed =
            this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      }
    }

    // 5c. Ceiling head-bump clearance (prevents jumping or boosting through roofs & mezzanines)
    const ceilingQueryY = Math.min(this.prevPosition.y, this.position.y);
    const ceilingSearchH =
      Math.max(0, this.position.y - ceilingQueryY) + CYCLE_HEAD_CLEARANCE + 1.2;
    const ceiling = world.sampleCeiling?.(
      this.position.x,
      ceilingQueryY,
      this.position.z,
      0.95,
      ceilingSearchH,
    );
    if (ceiling && this.position.y + CYCLE_HEAD_CLEARANCE > ceiling.height) {
      this.position.y = Math.min(this.position.y, ceiling.height - CYCLE_HEAD_CLEARANCE);
      if (this.velocity.y > 0) {
        this.velocity.y = Math.min(0, -this.velocity.y * 0.15);
      }
    }

    // 6. Height-aware surface sampling, grounding, slope alignment, talus slide-back & air pitch
    const maxStepUp = this._grounded ? 1.15 : 0.45;
    const surface = world.sampleSurface(this.position.x, this.position.z, this.position.y, maxStepUp);
    this._surfaceType = surface.surfaceType;
    this.trackBiome(surface.biomeId);

    const isDrivable = surface.surfaceType !== 'abyss';
    const snapMargin = this._grounded ? downSnap : 0.34;
    const underSnapMargin = this._grounded ? 1.2 : 0.45;
    const climbAllowed = surface.normal.y >= 0.68 || surface.height <= this.position.y + 0.05;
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

      // Talus slide-back on steep rocky mountain flanks (0.58 <= ny < 0.76):
      // strips uphill velocity and pushes the cycle smoothly back down-slope.
      if (this.tmpTargetNormal.y >= 0.58 && this.tmpTargetNormal.y < 0.76) {
        const nhLen = Math.hypot(this.tmpTargetNormal.x, this.tmpTargetNormal.z);
        if (nhLen > 1e-4) {
          const downX = this.tmpTargetNormal.x / nhLen;
          const downZ = this.tmpTargetNormal.z / nhLen;
          const uphill = -(this.velocity.x * downX + this.velocity.z * downZ);
          if (uphill > 0) {
            this.velocity.x += downX * uphill * 0.85;
            this.velocity.z += downZ * uphill * 0.85;
          }
          const steepness = clampScalar((0.76 - this.tmpTargetNormal.y) / (0.76 - 0.58), 0, 1);
          const slideAccel = (14.0 + steepness * 26.0) * safeDt;
          this.velocity.x += downX * slideAccel;
          this.velocity.z += downZ * slideAccel;
          this._forwardSpeed =
            this.velocity.x * this.forward.x + this.velocity.z * this.forward.z;
        }
      }

      // Update safe respawn anchor while cleanly grounded on stable drivable terrain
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
    } else {
      if (this._grounded) {
        this._grounded = false;
      }
      this._airtime += safeDt;
      this._coyoteTimer = Math.max(0, this._coyoteTimer - safeDt);
      this.surfaceNormal.lerp(this.tmpTargetNormal.set(0, 1, 0), expDampFactor(4, safeDt)).normalize();

      // Subtle air pitch control (nose tilts gently with throttle + vertical velocity)
      const velPitch = clampScalar(this.velocity.y * 0.014, -0.22, 0.24);
      const inputPitch = -throttle * 0.14;
      const targetPitch = clampScalar(velPitch + inputPitch, -0.28, 0.28);
      this._pitchAngle += (targetPitch - this._pitchAngle) * expDampFactor(7, safeDt);
    }

    // 7. Advance energy pool (regen blocked while boosting/locked out)
    if (!this._boosting) {
      this.energyPool.update(safeDt);
    }

    // 8. Telemetry updates
    const stepDist = this.position.distanceTo(this.prevPosition);
    this.telemetry.distanceTravelled += stepDist;
    const currentSpeed = this.speed;
    if (currentSpeed > this.telemetry.topSpeed) {
      this.telemetry.topSpeed = currentSpeed;
    }

    // 9. Abyss Derezz check (Sandbox instant recompile vs. Rogue permadeath)
    if (this.position.y < DEREZZ_Y) {
      this.handleDerezz();
    }

    return this.getState();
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
      maxSpeed: this._boosting ? BOOST_MAX_SPEED : CRUISE_MAX_SPEED,
      yaw: this._yaw,
      bankAngle: this._bankAngle,
      pitchAngle: this._pitchAngle,
      grounded: this._grounded,
      boosting: this._boosting,
      airtime: this._airtime,
      respawnFlash: this._respawnFlash,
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
