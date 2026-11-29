import * as THREE from 'three';
import type { PlayerFormVisual } from './formRegistry.ts';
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

/**
 * Seamless 1st ↔ 3rd person mouse-wheel camera rig with speed-reactive FOV,
 * subtle turn banking roll, mouse-look / cursor-aim support, and terrain floor clamping.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly reticleNdc = new THREE.Vector2(0, 0);

  private _zoom: number;
  private _targetZoom: number;
  private readonly baseFov: number;
  private readonly boostFov: number;
  private readonly terrainClearance: number;

  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private orbitIdleTimer = 0;
  private smoothSlopeLookY = 0;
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

  /** Immediately locks both current and target zoom (ideal for crisp camera presets & tests). */
  setZoomImmediate(level: number): void {
    const clamped = clampScalar(level, 0, 1);
    this._targetZoom = clamped;
    this._zoom = clamped;
  }

  /**
   * Applies relative mouse-look / orbit deltas (from pointer-lock or right/middle mouse drag).
   */
  onMouseMove(dx: number, dy: number, active = true): void {
    if (!active) return;
    const sensitivity = this.isFirstPerson ? 0.0022 : 0.0032;
    const ySign = this.invertY ? 1 : -1;
    this.lookYawOffset = clampScalar(this.lookYawOffset - dx * sensitivity, -1.25, 1.25);
    this.lookPitchOffset = clampScalar(this.lookPitchOffset + dy * sensitivity * ySign, -0.45, 0.55);
    this.orbitIdleTimer = 0;
  }

  /**
   * Updates normalized cursor aim offset [-1..1] when pointer lock is inactive,
   * clamped softly inside the reticle envelope so aiming works effortlessly in any browser.
   */
  setPointerNdc(ndcX: number, ndcY: number): void {
    this.reticleNdc.set(clampScalar(ndcX, -0.42, 0.42), clampScalar(ndcY, -0.34, 0.34));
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

  /** Updates camera transform, FOV, roll banking, and terrain floor clearance. */
  update(
    dt: number,
    state: CycleMotionState,
    world: WorldQuery,
    form?: PlayerFormVisual,
  ): void {
    const safeDt = clampScalar(dt, 0, 0.05);

    // 1. Smoothly approach target zoom
    this._zoom += (this._targetZoom - this._zoom) * expDampFactor(11, safeDt);
    if (Math.abs(this._zoom - this._targetZoom) < 0.001) {
      this._zoom = this._targetZoom;
    }

    // Gentle auto-recenter of orbit offset while driving forward
    this.orbitIdleTimer += safeDt;
    if (this.orbitIdleTimer > 1.2 && state.speed > 4) {
      const recenter = expDampFactor(2.4, safeDt);
      this.lookYawOffset += (0 - this.lookYawOffset) * recenter;
      this.lookPitchOffset += (0 - this.lookPitchOffset) * recenter;
    }

    // 2. Compute 1st-person anchor (behind faceted nose & front wheel-arc)
    if (form) {
      form.getFirstPersonAnchor(this.tmpFpPos, this.tmpFpLook);
    } else {
      const sinY = Math.sin(state.yaw);
      const cosY = Math.cos(state.yaw);
      this.tmpFpPos.set(
        state.position.x - sinY * 0.58,
        state.position.y + 1.32,
        state.position.z - cosY * 0.58,
      );
      this.tmpFpLook.set(
        state.position.x - sinY * 22,
        state.position.y + 0.88,
        state.position.z - cosY * 22,
      );
    }

    // Apply subtle look yaw/pitch offset to 1st-person look direction
    if (Math.abs(this.lookYawOffset) > 1e-4 || Math.abs(this.lookPitchOffset) > 1e-4) {
      this.tmpDir.subVectors(this.tmpFpLook, this.tmpFpPos).normalize();
      const lookYaw = state.yaw + this.lookYawOffset * 0.65;
      const pitch = clampScalar(this.lookPitchOffset * 0.7 - 0.02, -0.45, 0.45);
      const cosP = Math.cos(pitch);
      this.tmpFpLook.set(
        this.tmpFpPos.x - Math.sin(lookYaw) * cosP * 22,
        this.tmpFpPos.y + Math.sin(pitch) * 22,
        this.tmpFpPos.z - Math.cos(lookYaw) * cosP * 22,
      );
    }

    // 3. Compute 3rd-person elastic trailing orbit pose with slope-reactive look-ahead
    const boostExtra = state.boosting ? 1.25 : clampScalar(state.speed / 60, 0, 1) * 0.55;
    const orbitYaw = state.yaw + this.lookYawOffset;
    const trailDist = 7.2 + boostExtra;
    const slopeGrade = clampScalar(
      -(state.forward.x * state.surfaceNormal.x + state.forward.z * state.surfaceNormal.z),
      -0.55,
      0.55,
    );
    const targetSlopeLookY = state.grounded
      ? slopeGrade * 4.8
      : clampScalar(state.velocity.y * 0.14, -2.4, 2.2);
    this.smoothSlopeLookY +=
      (targetSlopeLookY - this.smoothSlopeLookY) * expDampFactor(6.5, safeDt);
    const slopeLookY = this.smoothSlopeLookY;
    const trailHeight =
      2.8 +
      clampScalar(this.lookPitchOffset * 3.0, -1.0, 2.2) +
      clampScalar(-slopeLookY * 0.22, -0.45, 0.85);

    this.tmpTpPos.set(
      state.position.x + Math.sin(orbitYaw) * trailDist,
      state.position.y + trailHeight,
      state.position.z + Math.cos(orbitYaw) * trailDist,
    );
    this.tmpTpLook.set(
      state.position.x - Math.sin(orbitYaw) * 9.5,
      state.position.y + 1.18 + this.lookPitchOffset * 2.2 + slopeLookY,
      state.position.z - Math.cos(orbitYaw) * 9.5,
    );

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
      const posLambda = 16 - blend * 7.5; // tighter near 1P, elastic at full 3P
      const lookLambda = 18 - blend * 6.0;
      this.smoothPos.lerp(this.tmpBlendedPos, expDampFactor(posLambda, safeDt));
      this.smoothLook.lerp(this.tmpBlendedLook, expDampFactor(lookLambda, safeDt));
    }

    // 6. Terrain clearance floor clamp so camera never clips underground (height-aware under bridges/plazas)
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

    // 6b. Indoor wall boom pull-in so 3rd-person camera never clips outside indoor vaults
    if (blend > 0.15 && world.raycastWalls) {
      this.tmpEyePos.set(state.position.x, state.position.y + 1.35, state.position.z);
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
      8.5,
    );
    if (ceiling) {
      const maxCamY = Math.max(state.position.y + 1.05, ceiling.height - 0.55);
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

    const rollScale = this.isFirstPerson ? 0.24 : 0.13;
    const rollAngle = state.bankAngle * rollScale + shakeRoll;
    if (Math.abs(rollAngle) > 1e-4) {
      this.tmpRollAxis.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.tmpRollQuat.setFromAxisAngle(this.tmpRollAxis, rollAngle);
      this.camera.quaternion.premultiply(this.tmpRollQuat);
    }

    // 8. Speed-reactive FOV (62° cruise -> 78° Boost)
    const speedT = clampScalar((state.speed - 24) / 58, 0, 1);
    const boostT = state.boosting ? 1 : speedT * 0.45;
    const targetFov = this.baseFov + (this.boostFov - this.baseFov) * boostT;
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * expDampFactor(8, safeDt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
