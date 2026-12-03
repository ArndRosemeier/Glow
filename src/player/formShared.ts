import * as THREE from 'three';
import type { SurfaceStyle, Vec3, VectorMeshBuilder } from '../geometry/index.ts';
import { createVectorSurfaceMaterial } from '../render/index.ts';
import type { FormVisualOptions, PlayerFormVisual } from './formRegistry.ts';
import type { CycleMotionState, PlayerFormId, WorldQuery } from './types.ts';

export const FORM_ACCENT_HEX: Record<PlayerFormId, number> = {
  cycle: 0x2cf6ff,
  hover_prism: 0xff3ea5,
  delta_wing: 0xffbe2e,
  siege_monolith: 0xff7a1a,
};

export const FORM_ACCENT_CSS: Record<PlayerFormId, string> = {
  cycle: '#2cf6ff',
  hover_prism: '#ff3ea5',
  delta_wing: '#ffbe2e',
  siege_monolith: '#ff7a1a',
};

/** Minimal structural contract for pooled ribbon trails managed by BasePlayerFormVisual. */
export interface FormTrailLike {
  readonly mesh: THREE.Mesh;
  reset(): void;
  update(
    dt: number,
    tailBottomWorld: THREE.Vector3,
    upWorld: THREE.Vector3,
    speed: number,
    boosting: boolean,
    elapsedSec?: number,
  ): void;
  dispose(): void;
}

const _tmpUp = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpBack = new THREE.Vector3();
const _tmpBasis = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _planeForward = new THREE.Vector3(0, 0, 1);
const _tmpQuat = new THREE.Quaternion();

/**
 * Resolves the shared canonical `tronVectorSurface` material for a player form,
 * registering newly created fallback materials when none was supplied.
 */
export function resolveFormSurfaceMaterial(options: FormVisualOptions = {}): {
  surfaceMaterial: THREE.ShaderMaterial;
  ownsSurfaceMaterial: boolean;
} {
  const ownsSurfaceMaterial = options.surfaceMaterial === undefined;
  const surfaceMaterial = options.surfaceMaterial ?? createVectorSurfaceMaterial();
  if (ownsSurfaceMaterial) {
    options.onMaterialCreated?.(surfaceMaterial);
  }
  return { surfaceMaterial, ownsSurfaceMaterial };
}

/**
 * Orients a form root group to match `position`, heading `yaw`, and `surfaceNormal`
 * (or upright world Y when `surfaceNormal` is omitted/degenerate).
 */
export function orientFormGroup(
  group: THREE.Group,
  position: THREE.Vector3,
  yaw: number,
  surfaceNormal?: THREE.Vector3,
): void {
  group.position.copy(position);

  if (surfaceNormal && surfaceNormal.lengthSq() > 1e-6) {
    _tmpUp.copy(surfaceNormal).normalize();
  } else {
    _tmpUp.copy(_worldUp);
  }

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const dot = -sinY * _tmpUp.x - cosY * _tmpUp.z;
  _tmpFwd.set(-sinY, 0, -cosY).addScaledVector(_tmpUp, -dot);
  if (_tmpFwd.lengthSq() < 1e-6) {
    _tmpFwd.set(0, 0, -1);
  } else {
    _tmpFwd.normalize();
  }

  _tmpRight.crossVectors(_tmpFwd, _tmpUp).normalize();
  _tmpBack.copy(_tmpFwd).negate();
  _tmpBasis.makeBasis(_tmpRight, _tmpUp, _tmpBack);
  group.quaternion.setFromRotationMatrix(_tmpBasis);
}

/** Emits a symmetric X-mirrored pair of faceted boxes in a VectorMeshBuilder. */
export function addMirroredBox(
  builder: VectorMeshBuilder,
  center: Vec3,
  size: Vec3,
  rotation: Vec3,
  style: SurfaceStyle,
): void {
  builder.addBox({ center, size, rotation, style });
  builder.addBox({
    center: [-center[0], center[1], center[2]],
    size,
    rotation: [rotation[0], -rotation[1], -rotation[2]],
    style,
  });
}

/** Target descriptor consumed by the shared LOS-guarded proximity airburst / flak fuse. */
export interface ProximityAirburstTarget {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly hitRadius: number;
  readonly hostile: boolean;
}

const _airburstSeg = new THREE.Vector3();
const _airburstClosest = new THREE.Vector3();

/**
 * Canonical zero-allocation mid-air proximity / flak fuse check along projectile segment `[prevPos, currPos]`.
 * Guards every candidate with `world.hasLineOfSight(closestPoint, target.position)` so splash shells and
 * flak rounds NEVER airburst through solid walls, ceilings, or terrain ridges.
 * Writes the detonation point into `outPoint` and returns the matched target ID (or `null`).
 */
export function findProximityAirburstTarget(
  prevPos: THREE.Vector3,
  currPos: THREE.Vector3,
  fuseRadius: number,
  targets: readonly ProximityAirburstTarget[] | undefined,
  world: WorldQuery,
  outPoint: THREE.Vector3,
): string | null {
  if (!targets || targets.length === 0 || fuseRadius <= 0) return null;
  _airburstSeg.subVectors(currPos, prevPos);
  const segLenSq = _airburstSeg.lengthSq();

  let bestId: string | null = null;
  let bestDistSq = Infinity;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    if (!t.hostile) continue;
    let frac = 0;
    if (segLenSq > 1e-8) {
      frac =
        ((t.position.x - prevPos.x) * _airburstSeg.x +
          (t.position.y - prevPos.y) * _airburstSeg.y +
          (t.position.z - prevPos.z) * _airburstSeg.z) /
        segLenSq;
      if (frac < 0) frac = 0;
      else if (frac > 1) frac = 1;
    }
    _airburstClosest.set(
      prevPos.x + _airburstSeg.x * frac,
      prevPos.y + _airburstSeg.y * frac,
      prevPos.z + _airburstSeg.z * frac,
    );
    const dx = t.position.x - _airburstClosest.x;
    const dy = t.position.y - _airburstClosest.y;
    const dz = t.position.z - _airburstClosest.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const triggerR = fuseRadius + Math.max(0.5, t.hitRadius);
    if (distSq > triggerR * triggerR || distSq >= bestDistSq) continue;

    // World Law: never detonate through solid walls/ceilings/ridges
    if (world.hasLineOfSight && !world.hasLineOfSight(_airburstClosest, t.position)) {
      continue;
    }
    bestDistSq = distSq;
    bestId = t.id;
    outPoint.copy(_airburstClosest);
  }

  return bestId;
}

/** Resolves a world-space aim target along an aim ray with fallback distance when open sky. */
export function resolveAimWorldPoint(
  aimOrigin: THREE.Vector3,
  aimDirection: THREE.Vector3,
  world: WorldQuery,
  maxRayDist: number,
  fallbackDist: number,
  minHitDist: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const aimHit = world.raycast(aimOrigin, aimDirection, maxRayDist);
  if (aimHit && aimHit.distance > minHitDist) {
    return out.copy(aimHit.point);
  }
  return out.copy(aimOrigin).addScaledVector(aimDirection, fallbackDist);
}

/** Places a planar XY effect mesh (scorch decal or shockwave ring) flush against `normal`. */
export function alignPlanarEffectToNormal(
  mesh: THREE.Mesh,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  normalOffset: number,
): THREE.Vector3 {
  const n = normal.lengthSq() > 1e-6 ? normal.clone().normalize() : _worldUp.clone();
  mesh.position.copy(point).addScaledVector(n, normalOffset);
  _tmpQuat.setFromUnitVectors(_planeForward, n);
  mesh.quaternion.copy(_tmpQuat);
  return n;
}

export interface BaseFormConfig {
  readonly id: PlayerFormId;
  readonly groupName: string;
  readonly pivotName: string;
  readonly muzzleLocal: THREE.Vector3;
  readonly fpPosLocal: THREE.Vector3;
  readonly fpLookLocal: THREE.Vector3;
}

/**
 * Shared abstract visual base for all 4 autonomous geometric player forms.
 * Centralizes scene mount/unmount, visibility toggles, trail lifecycle,
 * 1st-person anchor sampling, muzzle sampling, and disposal.
 */
export abstract class BasePlayerFormVisual implements PlayerFormVisual {
  readonly id: PlayerFormId;
  readonly group = new THREE.Group();
  readonly chassisPivot = new THREE.Group();

  protected readonly surfaceMaterial: THREE.ShaderMaterial;
  private readonly ownsSurfaceMaterial: boolean;
  protected readonly trails: FormTrailLike[] = [];
  protected readonly managedGeometries: THREE.BufferGeometry[] = [];
  protected readonly managedMaterials: THREE.Material[] = [];

  protected readonly muzzleLocal: THREE.Vector3;
  protected readonly fpPosLocal: THREE.Vector3;
  protected readonly fpLookLocal: THREE.Vector3;
  protected muzzleParent: THREE.Object3D;
  protected fpParent: THREE.Object3D;

  private readonly tmpTailPos = new THREE.Vector3();
  private readonly tmpTrailUp = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();

  constructor(config: BaseFormConfig, options: FormVisualOptions = {}) {
    this.id = config.id;
    this.group.name = config.groupName;
    this.chassisPivot.name = config.pivotName;
    this.group.add(this.chassisPivot);

    this.muzzleLocal = config.muzzleLocal.clone();
    this.fpPosLocal = config.fpPosLocal.clone();
    this.fpLookLocal = config.fpLookLocal.clone();
    this.muzzleParent = this.chassisPivot;
    this.fpParent = this.chassisPivot;

    const matInfo = resolveFormSurfaceMaterial(options);
    this.surfaceMaterial = matInfo.surfaceMaterial;
    this.ownsSurfaceMaterial = matInfo.ownsSurfaceMaterial;
  }

  get trailMesh(): THREE.Mesh {
    return this.trails[0]!.mesh;
  }

  mount(scene: THREE.Scene): void {
    scene.add(this.group);
    for (const trail of this.trails) {
      scene.add(trail.mesh);
    }
  }

  unmount(): void {
    this.group.removeFromParent();
    for (const trail of this.trails) {
      trail.mesh.removeFromParent();
    }
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
    for (const trail of this.trails) {
      trail.mesh.visible = visible;
    }
    if (!visible) {
      this.resetTrail();
    }
  }

  abstract update(dt: number, state: CycleMotionState, elapsedSec?: number): void;

  /** Updates one trail from a chassis-local tail offset using chassis-up or explicit world-up. */
  protected updateSingleTrail(
    trail: FormTrailLike,
    localTail: THREE.Vector3,
    dt: number,
    state: CycleMotionState,
    elapsedSec?: number,
    explicitUp?: THREE.Vector3,
  ): void {
    this.tmpTailPos.copy(localTail).applyMatrix4(this.chassisPivot.matrixWorld);
    if (explicitUp) {
      this.tmpTrailUp.copy(explicitUp);
      if (this.tmpTrailUp.lengthSq() > 1e-6) this.tmpTrailUp.normalize();
      else this.tmpTrailUp.set(0, 1, 0);
    } else {
      this.tmpWorldQuat.setFromRotationMatrix(this.chassisPivot.matrixWorld);
      this.tmpTrailUp.set(0, 1, 0).applyQuaternion(this.tmpWorldQuat).normalize();
    }
    trail.update(dt, this.tmpTailPos, this.tmpTrailUp, state.speed, state.boosting, elapsedSec);
  }

  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return out.copy(this.muzzleLocal).applyMatrix4(this.muzzleParent.matrixWorld);
  }

  getFirstPersonAnchor(outPosition: THREE.Vector3, outLookTarget: THREE.Vector3): void {
    this.group.updateMatrixWorld(true);
    outPosition.copy(this.fpPosLocal).applyMatrix4(this.fpParent.matrixWorld);
    outLookTarget.copy(this.fpLookLocal).applyMatrix4(this.fpParent.matrixWorld);
  }

  resetTrail(): void {
    for (const trail of this.trails) {
      trail.reset();
    }
  }

  dispose(): void {
    this.unmount();
    for (const geom of this.managedGeometries) {
      geom.dispose();
    }
    for (const mat of this.managedMaterials) {
      mat.dispose();
    }
    for (const trail of this.trails) {
      trail.dispose();
    }
    if (this.ownsSurfaceMaterial) {
      this.surfaceMaterial.dispose();
    }
  }
}
