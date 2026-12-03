import * as THREE from 'three';
import type { PlayerFormDefinition, PlayerFormVisual } from './formRegistry.ts';
import { clampScalar, expDampFactor, type CycleMotionState, type WorldQuery } from './types.ts';

export interface CameraRigOptions {
  /** Initial zoom level in [0, 1] (0 = 1st-person nose view, 1 = full 3rd-person follow). */
  initialZoom?: number;
  /** Base cruising vertical field of view in degrees (default 62). */
  baseFov?: number;
  /** Boost vertical field of view in degrees (default 78). */
  boostFov?: number;
  /** Minimum clearance above drivable terrain surface (default 0.65m). */
  terrainClearance?: number;
}

const FIRST_PERSON_THRESHOLD = 0.12;
const WHEEL_ZOOM_STEP = 0.12;

/** Maximum upward mouse-look pitch offset for ground vehicles (`cycle` & `siege_monolith`, ~+66°). */
export const GROUND_MAX_LOOK_PITCH_RAD = 1.15;
/** Maximum total upward 1P/3P camera pitch angle for ground vehicles (~+70°). */
export const GROUND_MAX_TOTAL_PITCH_RAD = 1.22;
/** Maximum upward mouse-look pitch offset for flying/hovering forms (~+41°). */
export const FLYER_MAX_LOOK_PITCH_RAD = 0.72;

/**
 * Seamless 1st ↔ 3rd person mouse-wheel camera rig with form-adaptive framing,
 * speed-reactive FOV, subtle turn banking roll, mouse-look / cursor-aim support,
 * and terrain/wall/ceiling clearance.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly reticleNdc = new THREE.Vector2(0, 0);

  private _zoom: number;
  private _targetZoom: number;
  private readonly baseFov: number;
  private readonly boostFov: number;
  private readonly terrainClearance: number;

  private activeFormId: 'cycle' | 'hover_prism' | 'delta_wing' | 'siege_monolith' = 'cycle';
  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private orbitIdleTimer = 0;
  private smoothSlopeLookY = 0;
  private smoothTrailDist = 7.2;
  private smoothTrailHeight = 2.8;
  private smoothLookAhead = 9.5;
  private trauma = 0;
  private shakeTime = 0;

  private readonly smoothPos = new THREE.Vector3();
  private readonly smoothLook = new THREE.Vector3();
  private initialized = false;
  private invertY = false;
  private shakeScale = 1.0;

  private readonly tmpFpPos = new THREE.Vector3();
  private readonly tmpFpLook = new THREE.Vector3();
  private readonly tmpTpPos = new THREE.Vector3();
  private readonly tmpTpLook = new THREE.Vector3();
  private readonly tmpBlendedPos = new THREE.Vector3();
  private readonly tmpBlendedLook = new THREE.Vector3();
  private readonly tmpEyePos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpRollAxis = new THREE.Vector3();
  private readonly tmpRollQuat = new THREE.Quaternion();
  private readonly tmpRaycaster = new THREE.Raycaster();

  constructor(camera: THREE.PerspectiveCamera, options: CameraRigOptions = {}) {
    this.camera = camera;
    const initial = clampScalar(options.initialZoom ?? 0.8, 0, 1);
    this._zoom = initial;
    this._targetZoom = initial;
    this.baseFov = options.baseFov ?? 62;
    this.boostFov = options.boostFov ?? 78;
    this.terrainClearance = options.terrainClearance ?? 0.65;
  }

  get zoom(): number {
    return this._zoom;
  }

  get targetZoom(): number {
    return this._targetZoom;
  }

  get isFirstPerson(): boolean {
    return this._zoom < FIRST_PERSON_THRESHOLD;
  }

  get currentTrauma(): number {
    return this.trauma;
  }

  get yawOffset(): number {
    return this.lookYawOffset;
  }

  get pitchOffset(): number {
    return this.lookPitchOffset;
  }

  /** Sets the active vehicle form so upward anti-air camera pitch limits stay form-accurate. */
  setActiveForm(formId: 'cycle' | 'hover_prism' | 'delta_wing' | 'siege_monolith'): void {
    this.activeFormId = formId;
    const maxPitch = this.getMaxUpwardLookPitch();
    if (this.lookPitchOffset > maxPitch) {
      this.lookPitchOffset = maxPitch;
    }
  }

  private getMaxUpwardLookPitch(): number {
    return this.activeFormId === 'hover_prism' || this.activeFormId === 'delta_wing'
      ? FLYER_MAX_LOOK_PITCH_RAD
      : GROUND_MAX_LOOK_PITCH_RAD;
  }

  setInvertY(invert: boolean): void {
    this.invertY = invert;
  }

  setShakeScale(scale: number): void {
    this.shakeScale = clampScalar(scale, 0, 1.5);
  }

  /** Injects additive camera trauma [0..1] for tactile collapse/impact shake. */
  addTrauma(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0 || this.shakeScale <= 0) return;
    this.trauma = clampScalar(this.trauma + amount * this.shakeScale, 0, 1);
  }

  /** Smoothly adjusts target zoom in [0, 1] from mouse wheel scroll delta. */
  onWheel(deltaY: number): void {
    if (!Number.isFinite(deltaY) || deltaY === 0) return;
    const scaled = clampScalar(deltaY / 120, -2, 2) * WHEEL_ZOOM_STEP;
    this._targetZoom = clampScalar(this._targetZoom + scaled, 0, 1);
  }

  /** Applies wheel-equivalent zoom delta (e.g. two-finger tablet pinch zoom). */
  applyZoomWheel(deltaY: number): void {
    this.onWheel(deltaY);
  }

  /** Immediately locks both current and target zoom (ideal for crisp camera presets & tests). */
  setZoomImmediate(level: number): void {
    const clamped = clampScalar(level, 0, 1);
    this._targetZoom = clamped;
    this._zoom = clamped;
  }

  /**
   * Applies relative free mouse-look / orbit deltas (from Middle Mouse Button drag, pointer-lock, or touch drag).
   * Vertical mouse motion adjusts true camera pitch angle (respecting invertY consistently in 1P & 3P).
   */
  onMouseMove(dx: number, dy: number, active = true): void {
    if (!active) return;
    const sensitivity = this.isFirstPerson ? 0.0022 : 0.0032;
    const ySign = this.invertY ? 1 : -1;
    this.lookYawOffset = clampScalar(this.lookYawOffset - dx * sensitivity, -1.25, 1.25);
    this.lookPitchOffset = clampScalar(
      this.lookPitchOffset + dy * sensitivity * ySign,
      -0.68,
      this.getMaxUpwardLookPitch(),
    );
    this.orbitIdleTimer = 0;
  }

  /** Applies a signed camera pitch delta in radians (+up, -down) to keep flyer pitch & camera pitch synchronized. */
  applyPitchRadians(deltaRad: number): void {
    if (!Number.isFinite(deltaRad) || deltaRad === 0) return;
    this.lookPitchOffset = clampScalar(
      this.lookPitchOffset + deltaRad,
      -0.68,
      this.getMaxUpwardLookPitch(),
    );
    this.orbitIdleTimer = 0;
  }

  private decayOffset(current: number, dt: number, rate: number): number {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (Math.abs(current) < 1e-4) return 0;
    if (safeDt <= 0) return current;
    return current + (0 - current) * expDampFactor(rate, safeDt);
  }

  /** Smoothly decays horizontal camera orbit offset toward 0 so the camera follows RMB mouse steering. */
  decayLookYawOffset(dt: number, rate = 7.5): void {
    this.lookYawOffset = this.decayOffset(this.lookYawOffset, dt, rate);
  }

  /** Smoothly decays vertical camera pitch offset toward 0 (e.g. when keyboard Space/C overrides flyer pitch). */
  decayLookPitchOffset(dt: number, rate = 7.5): void {
    this.lookPitchOffset = this.decayOffset(this.lookPitchOffset, dt, rate);
  }

  /** Applies relative look drag deltas (e.g. MMB drag, tablet touch look zone, or ground RMB pitch), respecting invertY. */
  applyLookDelta(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (dx === 0 && dy === 0) return;
    this.onMouseMove(dx, dy, true);
  }

  /**
   * Updates normalized cursor aim offset [-1..1] when pointer lock is inactive,
   * clamped softly inside the reticle envelope so aiming works effortlessly in any browser.
   */
  setPointerNdc(ndcX: number, ndcY: number): void {
    this.reticleNdc.set(clampScalar(ndcX, -0.42, 0.42), clampScalar(ndcY, -0.34, 0.46));
  }

  /** Re-centers reticle to dead-center (e.g. when entering pointer-lock). */
  centerReticle(): void {
    this.reticleNdc.set(0, 0);
  }

  /** Resets damped follow buffers (called on respawn/mode reset to avoid elastic snap). */
  reset(): void {
    this.initialized = false;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this.orbitIdleTimer = 0;
    this.smoothSlopeLookY = 0;
    this.trauma = 0;
  }

  /** Computes the world-space aim ray originating from the camera through the HUD reticle. */
  getAimRay(outOrigin: THREE.Vector3, outDir: THREE.Vector3): void {
    this.camera.updateMatrixWorld();
    this.tmpRaycaster.setFromCamera(this.reticleNdc, this.camera);
    outOrigin.copy(this.tmpRaycaster.ray.origin);
    outDir.copy(this.tmpRaycaster.ray.direction).normalize();
  }

  /** Returns the current world horizontal aim yaw (0 = -Z, matching CycleController yaw). */
  getAimYaw(): number {
    this.getAimRay(this.tmpEyePos, this.tmpDir);
    if (this.tmpDir.x * this.tmpDir.x + this.tmpDir.z * this.tmpDir.z < 1e-8) {
      return 0;
    }
    return Math.atan2(-this.tmpDir.x, -this.tmpDir.z);
  }

  /** Updates camera transform, FOV, roll banking, form-adaptive framing, and floor/wall/ceiling clearance. */
  update(
    dt: number,
    state: CycleMotionState,
    world: WorldQuery,
    form?: PlayerFormVisual,
    formDef?: PlayerFormDefinition,
    options?: { readonly holdPitchRecenter?: boolean; readonly freeLookActive?: boolean },
  ): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    const formId = state.formId ?? formDef?.id ?? 'cycle';
    this.setActiveForm(formId);
    const isDelta = formId === 'delta_wing';
    const isSiege = formId === 'siege_monolith';
    const isHover = formId === 'hover_prism';
    const isFlyer = isHover || isDelta;
    const freeLookActive = Boolean(options?.freeLookActive);

    // 1. Smoothly approach target zoom & form-specific trail envelope
    this._zoom += (this._targetZoom - this._zoom) * expDampFactor(11, safeDt);
    if (Math.abs(this._zoom - this._targetZoom) < 0.001) {
      this._zoom = this._targetZoom;
    }

    const targetTrailDist = formDef?.cameraTrailDist ?? 7.2;
    const targetTrailHeight = formDef?.cameraTrailHeight ?? 2.8;
    const targetLookAhead = formDef?.cameraLookAhead ?? 9.5;
    if (!this.initialized) {
      this.smoothTrailDist = targetTrailDist;
      this.smoothTrailHeight = targetTrailHeight;
      this.smoothLookAhead = targetLookAhead;
    } else {
      const formBlend = expDampFactor(7.5, safeDt);
      this.smoothTrailDist += (targetTrailDist - this.smoothTrailDist) * formBlend;
      this.smoothTrailHeight += (targetTrailHeight - this.smoothTrailHeight) * formBlend;
      this.smoothLookAhead += (targetLookAhead - this.smoothLookAhead) * formBlend;
    }

    // Gentle auto-recenter of orbit yaw while moving; preserve camera pitch for all flyers & anti-air upward aim
    this.orbitIdleTimer += safeDt;
    if (this.orbitIdleTimer > 1.2 && state.speed > 4) {
      const recenter = expDampFactor(2.4, safeDt);
      this.lookYawOffset += (0 - this.lookYawOffset) * recenter;
      if (!options?.holdPitchRecenter && !isFlyer && this.lookPitchOffset <= 0.05) {
        this.lookPitchOffset += (0 - this.lookPitchOffset) * recenter;
      }
    }

    // Unified Delta Wing camera pitch: smoothly uses lookPitchOffset when player pitched the camera
    // (avoiding double-pitching with state.pitchAngle), and follows state.pitchAngle for keyboard Space/C.
    const camPitchWeight = clampScalar(Math.abs(this.lookPitchOffset) / 0.06, 0, 1);
    const effectiveDeltaPitch = freeLookActive
      ? state.pitchAngle * 0.85 + this.lookPitchOffset
      : state.pitchAngle * 0.85 * (1 - camPitchWeight) + this.lookPitchOffset;

    // 2. Compute 1st-person anchor
    if (form) {
      form.getFirstPersonAnchor(this.tmpFpPos, this.tmpFpLook);
    } else {
      const sinY = Math.sin(state.yaw);
      const cosY = Math.cos(state.yaw);
      const fallbackEyeY = isSiege ? 2.4 : 1.32;
      this.tmpFpPos.set(
        state.position.x - sinY * 0.58,
        state.position.y + fallbackEyeY,
        state.position.z - cosY * 0.58,
      );
      this.tmpFpLook.set(
        state.position.x - sinY * 22,
        state.position.y + fallbackEyeY - 0.44,
        state.position.z - cosY * 22,
      );
    }

    // Apply subtle look yaw/pitch angle offset to 1st-person look direction
    if (
      Math.abs(this.lookYawOffset) > 1e-4 ||
      Math.abs(this.lookPitchOffset) > 1e-4 ||
      (isDelta && Math.abs(state.pitchAngle) > 1e-4)
    ) {
      this.tmpDir.subVectors(this.tmpFpLook, this.tmpFpPos).normalize();
      const lookYaw = state.yaw + this.lookYawOffset * 0.65;
      const rawFpPitch = isDelta ? effectiveDeltaPitch : -0.02 + this.lookPitchOffset;
      const maxFpPitch = isFlyer ? 0.8 : GROUND_MAX_TOTAL_PITCH_RAD;
      const pitch = clampScalar(rawFpPitch, -0.76, maxFpPitch);
      const cosP = Math.cos(pitch);
      this.tmpFpLook.set(
        this.tmpFpPos.x - Math.sin(lookYaw) * cosP * 22,
        this.tmpFpPos.y + Math.sin(pitch) * 22,
        this.tmpFpPos.z - Math.cos(lookYaw) * cosP * 22,
      );
    }

    // 3. Compute 3rd-person elastic trailing pose with steady camera height & near-horizon anti-air pitch
    const boostExtra = state.boosting ? 1.25 : clampScalar(state.speed / 60, 0, 1) * 0.55;
    const orbitYaw = state.yaw + this.lookYawOffset;
    const trailDist = this.smoothTrailDist + boostExtra;
    const slopeGrade = clampScalar(
      -(state.forward.x * state.surfaceNormal.x + state.forward.z * state.surfaceNormal.z),
      -0.55,
      0.55,
    );
    const targetSlopeLookY = isFlyer
      ? 0
      : state.grounded
        ? slopeGrade * 4.8
        : clampScalar(state.velocity.y * 0.14, -2.4, 2.2);
    this.smoothSlopeLookY +=
      (targetSlopeLookY - this.smoothSlopeLookY) * expDampFactor(6.5, safeDt);
    const slopeLookY = this.smoothSlopeLookY;

    // Keep 3rd-person camera anchored at a steady comfortable height behind the form
    // (mouselook pitches the camera viewing angle instead of sliding camera Y into the floor)
    const deltaPitchBoomY = isDelta ? -Math.sin(state.pitchAngle) * trailDist * 0.48 : 0;
    const trailHeight =
      this.smoothTrailHeight +
      deltaPitchBoomY +
      (isFlyer ? 0 : clampScalar(-slopeLookY * 0.22, -0.45, 0.85));

    this.tmpTpPos.set(
      state.position.x + Math.sin(orbitYaw) * trailDist,
      state.position.y + trailHeight,
      state.position.z + Math.cos(orbitYaw) * trailDist,
    );

    const tpLookX = state.position.x - Math.sin(orbitYaw) * this.smoothLookAhead;
    const tpLookZ = state.position.z - Math.cos(orbitYaw) * this.smoothLookAhead;
    const tpHorizDist = Math.max(1.0, trailDist + this.smoothLookAhead);
    // Near-level default horizon pitch (~-0.86°..-1.26°) so unlocked shots travel cleanly downrange instead of diving into the floor
    const baseHorizonPitch = isDelta ? -0.015 : isHover ? -0.018 : isSiege ? -0.02 : -0.022;
    let pitchAngle: number;
    if (isDelta) {
      pitchAngle = clampScalar(baseHorizonPitch + effectiveDeltaPitch, -0.78, 0.85);
    } else if (isHover) {
      pitchAngle = clampScalar(baseHorizonPitch + this.lookPitchOffset, -0.78, 0.85);
    } else {
      const baseTpLookY = this.tmpTpPos.y + Math.tan(baseHorizonPitch) * tpHorizDist + slopeLookY;
      const baseTpPitch = Math.atan2(baseTpLookY - this.tmpTpPos.y, tpHorizDist);
      pitchAngle = clampScalar(baseTpPitch + this.lookPitchOffset, -0.78, GROUND_MAX_TOTAL_PITCH_RAD);
    }
    const lookDist = tpHorizDist / Math.max(0.25, Math.cos(pitchAngle));
    const tpLookY = this.tmpTpPos.y + Math.sin(pitchAngle) * lookDist;

    this.tmpTpLook.set(tpLookX, tpLookY, tpLookZ);

    // 4. Blend 1st ↔ 3rd person smoothly using zoom^1.15 curve for snappy nose transition
    const blend = Math.pow(this._zoom, 1.15);
    this.tmpBlendedPos.lerpVectors(this.tmpFpPos, this.tmpTpPos, blend);
    this.tmpBlendedLook.lerpVectors(this.tmpFpLook, this.tmpTpLook, blend);

    // 5. Damping: 1st-person tracks rigidly without lag; 3rd-person uses elastic chase smoothing
    if (!this.initialized || this.isFirstPerson) {
      this.smoothPos.copy(this.tmpBlendedPos);
      this.smoothLook.copy(this.tmpBlendedLook);
      this.initialized = true;
    } else {
      const posLambda = 16 - blend * 7.5;
      const lookLambda = 18 - blend * 6.0;
      this.smoothPos.lerp(this.tmpBlendedPos, expDampFactor(posLambda, safeDt));
      this.smoothLook.lerp(this.tmpBlendedLook, expDampFactor(lookLambda, safeDt));
    }

    // 6. Terrain clearance floor clamp so camera never clips underground
    const clampFloor = (): void => {
      const groundSample = world.sampleSurface(this.smoothPos.x, this.smoothPos.z, state.position.y);
      if (groundSample.surfaceType !== 'abyss') {
        const minY = groundSample.height + this.terrainClearance;
        if (this.smoothPos.y < minY) {
          this.smoothPos.y = minY;
        }
      }
    };
    clampFloor();

    // 6b. Indoor wall boom pull-in (elevated +2.05m eye origin for low-hover Siege Tank)
    const eyeOriginOffsetY = isSiege ? 2.05 : 1.35;
    if (blend > 0.15 && world.raycastWalls) {
      this.tmpEyePos.set(state.position.x, state.position.y + eyeOriginOffsetY, state.position.z);
      this.tmpDir.subVectors(this.smoothPos, this.tmpEyePos);
      const boomDist = this.tmpDir.length();
      if (boomDist > 0.6) {
        this.tmpDir.divideScalar(boomDist);
        const wallHit = world.raycastWalls(this.tmpEyePos, this.tmpDir, boomDist);
        if (wallHit && wallHit.distance < boomDist) {
          const pullDist = Math.max(0.55, wallHit.distance - 0.45);
          this.smoothPos.copy(this.tmpEyePos).addScaledVector(this.tmpDir, pullDist);
          clampFloor();
        }
      }
    }

    // 6c. Ceiling clamp so camera stays cleanly below indoor roofs, arches, and mezzanines
    const ceiling = world.sampleCeiling?.(
      this.smoothPos.x,
      state.position.y,
      this.smoothPos.z,
      0.45,
      isSiege ? 9.5 : 8.5,
    );
    if (ceiling) {
      const maxCamY = Math.max(state.position.y + (isSiege ? 1.85 : 1.05), ceiling.height - 0.55);
      if (this.smoothPos.y > maxCamY) {
        this.smoothPos.y = maxCamY;
      }
    }

    // 7. Apply camera transform + subtle turn banking roll + trauma impact shake
    this.trauma = Math.max(0, this.trauma - safeDt * 1.45);
    this.camera.position.copy(this.smoothPos);

    let shakeRoll = 0;
    if (this.trauma > 1e-4) {
      this.shakeTime += safeDt * 38;
      const shake = this.trauma * this.trauma;
      this.camera.position.x += Math.sin(this.shakeTime * 1.13) * 0.42 * shake;
      this.camera.position.y += Math.cos(this.shakeTime * 1.47) * 0.34 * shake;
      this.camera.position.z += Math.sin(this.shakeTime * 0.89 + 1.4) * 0.28 * shake;
      shakeRoll = Math.sin(this.shakeTime * 1.71 + 0.6) * 0.035 * shake;
    }

    this.camera.up.copy(this.tmpUp);
    this.camera.lookAt(this.smoothLook);

    const rollScale = this.isFirstPerson ? 0.24 : isDelta ? 0.18 : 0.13;
    const rollAngle = state.bankAngle * rollScale + shakeRoll;
    if (Math.abs(rollAngle) > 1e-4) {
      this.tmpRollAxis.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.tmpRollQuat.setFromAxisAngle(this.tmpRollAxis, rollAngle);
      this.camera.quaternion.premultiply(this.tmpRollQuat);
    }

    // 8. Speed-reactive & form-adaptive FOV
    const formBaseFov = formDef?.cameraBaseFov ?? this.baseFov;
    const formBoostFov = formDef?.cameraBoostFov ?? this.boostFov;
    const speedT = clampScalar((state.speed - 24) / Math.max(20, state.maxSpeed), 0, 1);
    const boostT = state.boosting ? 1 : speedT * 0.45;
    const targetFov = formBaseFov + (formBoostFov - formBaseFov) * boostT;
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * expDampFactor(8, safeDt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }
}

export interface SpectatorCandidatePilot {
  readonly playerId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SpectatorOrbitCameraInput {
  readonly pilots: readonly SpectatorCandidatePilot[];
  readonly isPilotEliminated: (pilotId: number) => boolean;
  readonly elapsedSec: number;
  readonly sampleGroundY: (x: number, z: number) => number;
  readonly raycastSolidInto: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    out: { distance: number; nx: number; ny: number; nz: number },
    includeCeilings?: boolean,
    includeSurfaces?: boolean,
  ) => boolean;
  readonly orbitRadius?: number;
  readonly orbitHeight?: number;
  readonly safetyCushion?: number;
}

export interface SpectatorOrbitCameraOut {
  readonly focus: THREE.Vector3;
  readonly cameraPos: THREE.Vector3;
  targetPilotId: number | null;
  clampedBySolid: boolean;
}

const spectatorDesiredOffset = new THREE.Vector3();
const spectatorOrbitDir = new THREE.Vector3();
const spectatorHitScratch = { distance: 0, nx: 0, ny: 1, nz: 0 };

/**
 * Zero-allocation spectator orbit camera solver for eliminated Stock Tournament pilots:
 * - Strictly selects only non-eliminated pilots (`!isPilotEliminated(p.playerId)`), falling back
 *   to arena center `(0, groundY + 14, 0)` when no live contenders remain.
 * - Raycasts from `focus` toward the desired orbit position via `raycastSolidInto` and pulls the
 *   camera inward with a `2.5m` safety cushion so it never clips into pillars, walls, or tunnels.
 */
export function resolveSpectatorOrbitCameraPose(
  input: SpectatorOrbitCameraInput,
  out: SpectatorOrbitCameraOut,
): SpectatorOrbitCameraOut {
  let aliveTarget: SpectatorCandidatePilot | null = null;
  for (let i = 0; i < input.pilots.length; i++) {
    const candidate = input.pilots[i]!;
    if (!input.isPilotEliminated(candidate.playerId)) {
      aliveTarget = candidate;
      break;
    }
  }

  if (aliveTarget) {
    out.focus.set(aliveTarget.x, aliveTarget.y + 4, aliveTarget.z);
    out.targetPilotId = aliveTarget.playerId;
  } else {
    const centerGroundY = input.sampleGroundY(0, 0);
    out.focus.set(0, centerGroundY + 14, 0);
    out.targetPilotId = null;
  }

  const orbitYaw = input.elapsedSec * 0.28;
  const horizRadius = input.orbitRadius ?? 44;
  const heightOffset = (input.orbitHeight ?? 24) + Math.sin(input.elapsedSec * 0.6) * 2.5;
  spectatorDesiredOffset.set(
    Math.sin(orbitYaw) * horizRadius,
    heightOffset,
    Math.cos(orbitYaw) * horizRadius,
  );
  const desiredDist = spectatorDesiredOffset.length();
  if (desiredDist > 1e-4) {
    spectatorOrbitDir.copy(spectatorDesiredOffset).divideScalar(desiredDist);
    const cushion = input.safetyCushion ?? 2.5;
    if (
      input.raycastSolidInto(
        out.focus,
        spectatorOrbitDir,
        desiredDist,
        spectatorHitScratch,
        true,
        true,
      ) &&
      spectatorHitScratch.distance < desiredDist
    ) {
      const safeDist = Math.max(4.0, spectatorHitScratch.distance - cushion);
      out.cameraPos.copy(out.focus).addScaledVector(spectatorOrbitDir, safeDist);
      out.clampedBySolid = true;
    } else {
      out.cameraPos.copy(out.focus).add(spectatorDesiredOffset);
      out.clampedBySolid = false;
    }
  } else {
    out.cameraPos.copy(out.focus).add(spectatorDesiredOffset);
    out.clampedBySolid = false;
  }

  const camGroundY = input.sampleGroundY(out.cameraPos.x, out.cameraPos.z);
  if (Number.isFinite(camGroundY) && out.cameraPos.y < camGroundY + 3.0) {
    out.cameraPos.y = camGroundY + 3.0;
  }
  return out;
}

