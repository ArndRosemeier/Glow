import * as THREE from 'three';
import type { SurfaceSample, WorldHit } from '../player/types.ts';
import { GRID_PERIMETER_BARRIER_EXTENT } from './gridGeography.ts';
import { WALL_NORMAL_Y_MAX } from './meshWallCollider.ts';
import { ABYSS_Y } from './sectorTypes.ts';
import { evalBaseTerrainHeight, isChasmAt } from './terrainBase.ts';

/**
 * Compile-time read-only 3D position view exposed by `WorldBody` and `ProjectileBody`.
 * Reading `.x / .y / .z` works everywhere; mutating coordinates outside canonical
 * `moveEntity(...)`, `stepProjectile(...)`, or explicit spawn/teleport helpers is a TS error.
 */
export interface ReadonlyVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SolidRaycastHitScratch {
  distance: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface MoveEntityOptions {
  /** Horizontal hull clearance radius in meters. */
  readonly radius: number;
  /** Vertical half-height / head clearance in meters (default: `max(0.8, radius * 0.55)`). */
  readonly headClearance?: number;
  /** Minimum clearance above solid base terrain (`<= 0` disables terrain floor clamp). */
  readonly minGroundClearance?: number;
  /** When `true` (default), enforces downward ceiling clearance via `sampleCeiling`. */
  readonly maxCeilingDrop?: boolean;
  /** Optional single mesh collider `sourceId` to ignore (e.g. own Relay Gate during dispatch/docking). */
  readonly ignoreSourceId?: string;
  /** Optional velocity vector to project cleanly onto hit surface tangents (or softly bounce). */
  readonly velocity?: THREE.Vector3;
  /** Normal impulse multiplier when `velocity` is deflected (`1.0` = slide, `> 1.0` = soft bounce). */
  readonly velocityBounce?: number;
}

export interface MoveEntityResult {
  blocked: boolean;
  hitWall: boolean;
  hitCeiling: boolean;
  hitFloor: boolean;
  hitNormalX: number;
  hitNormalY: number;
  hitNormalZ: number;
  movedDist: number;
}

export interface StepProjectileOptions {
  /** Extra ray look-ahead padding beyond segment length in meters (default: `0`). */
  readonly pad?: number;
  /** Extra vertical margin above drivable surface height for floor hits (default: `0.12`). */
  readonly floorMargin?: number;
  /** When `true` (default), checks analytical/plate terrain floor in addition to solid geometry. */
  readonly checkTerrain?: boolean;
  /**
   * When `true`, uses full `world.raycast()` (destructibles, mirrors, actors, sovereign cores,
   * solid walls/ceilings/roofs). When `false` (default), uses zero-allocation solid-geometry raycast.
   */
  readonly checkDestructibles?: boolean;
  /** Multi-level surface sampling reference altitude (defaults to `prevPos.y`). */
  readonly referenceY?: number;
  /** Optional collider `sourceId` to ignore. */
  readonly ignoreSourceId?: string;
}

export interface StepProjectileResult {
  hitWorld: boolean;
  hitDist: number;
  readonly hitPoint: THREE.Vector3;
  readonly hitNormal: THREE.Vector3;
  worldHit: WorldHit | null;
}

/** Minimal world-query host contract implemented by `SectorManager` for canonical entity motion. */
export interface SolidWorldMotionHost {
  readonly seed: number;
  raycastSolidInto(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    out: SolidRaycastHitScratch,
    includeCeilings?: boolean,
    includeSurfaces?: boolean,
    ignoreSourceId?: string,
  ): boolean;
  raycastSolidDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings?: boolean,
    includeSurfaces?: boolean,
    ignoreSourceId?: string,
  ): number;
  resolveHorizontalCollision(
    x: number,
    y: number,
    z: number,
    radius: number,
    stepUpClearance?: number,
    playerHeight?: number,
    maxWallNormalY?: number,
    ignoreSourceId?: string,
  ): {
    pushX: number;
    pushZ: number;
    normalX: number;
    normalZ: number;
  } | null;
  sampleCeiling(
    x: number,
    y: number,
    z: number,
    radius?: number,
    maxSearchHeight?: number,
    ignoreSourceId?: string,
  ): { height: number; normal: THREE.Vector3; sourceId: string } | null;
  hasLineOfSight?(
    from: THREE.Vector3,
    to: THREE.Vector3,
    targetMargin?: number,
    ignoreSourceId?: string,
  ): boolean;
  sampleSurface(x: number, z: number, referenceY?: number, maxStepUp?: number): SurfaceSample;
  raycast?(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldHit | null;
  /** Optional dynamic arena perimeter half-extent (defaults to `GRID_PERIMETER_BARRIER_EXTENT`). */
  getActivePerimeterExtent?(): number;
  /** Optional competitive arena overhead energy ceiling AGL in meters (`null` = open sky). */
  getOverheadCeilingAgl?(): number | null;
  /** Optional unified competitive arena overhead energy ceiling world Y in meters (`null` = open sky). */
  getOverheadCeilingWorldY?(): number | null;
}

/** Minimal host contract for `stepProjectile` (satisfied by both `SectorManager` and `WorldQuery`). */
export interface ProjectileWorldHost {
  sampleSurface(x: number, z: number, referenceY?: number, maxStepUp?: number): SurfaceSample;
  raycast?(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldHit | null;
  raycastSolidInto?(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    out: SolidRaycastHitScratch,
    includeCeilings?: boolean,
    includeSurfaces?: boolean,
    ignoreSourceId?: string,
  ): boolean;
  raycastSolidDistance?(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings?: boolean,
    includeSurfaces?: boolean,
    ignoreSourceId?: string,
  ): number;
  hasLineOfSight?(
    from: THREE.Vector3,
    to: THREE.Vector3,
    targetMargin?: number,
    ignoreSourceId?: string,
  ): boolean;
  /** Optional dynamic arena perimeter half-extent (defaults to `GRID_PERIMETER_BARRIER_EXTENT`). */
  getActivePerimeterExtent?(): number;
  /** Optional competitive arena overhead energy ceiling AGL in meters (`null` = open sky). */
  getOverheadCeilingAgl?(): number | null;
  /** Optional unified competitive arena overhead energy ceiling world Y in meters (`null` = open sky). */
  getOverheadCeilingWorldY?(): number | null;
}

export function createMoveEntityResult(): MoveEntityResult {
  return {
    blocked: false,
    hitWall: false,
    hitCeiling: false,
    hitFloor: false,
    hitNormalX: 0,
    hitNormalY: 0,
    hitNormalZ: 0,
    movedDist: 0,
  };
}

export function createStepProjectileResult(): StepProjectileResult {
  return {
    hitWorld: false,
    hitDist: Infinity,
    hitPoint: new THREE.Vector3(),
    hitNormal: new THREE.Vector3(0, 1, 0),
    worldHit: null,
  };
}

const scratchOrigin = new THREE.Vector3();
const scratchDir = new THREE.Vector3();
const scratchRayHit: SolidRaycastHitScratch = { distance: 0, nx: 0, ny: 1, nz: 0 };

function recordHitNormal(
  out: MoveEntityResult,
  nx: number,
  ny: number,
  nz: number,
  hasNormal: boolean,
): boolean {
  out.blocked = true;
  if (ny <= -0.45) {
    out.hitCeiling = true;
  } else if (ny >= 0.7) {
    out.hitFloor = true;
  } else {
    out.hitWall = true;
  }
  if (!hasNormal) {
    out.hitNormalX = nx;
    out.hitNormalY = ny;
    out.hitNormalZ = nz;
    return true;
  }
  return hasNormal;
}

/**
 * Single canonical solid-world entity movement function for Glow.
 *
 * Guarantees that moving `position` by `delta` NEVER crosses any live solid surface
 * (tunnel side walls, chamfered shoulders, vaulted ceilings, exterior mountain overburden,
 * portal headwalls, flat roofs, buildings, pillars, or terrain floor) from EITHER side:
 * 1. Two-sided solid sweep-and-slide (2 iterations) with hull sweep padding.
 * 2. Horizontal hull push-out (`resolveHorizontalCollision`) guarded by a zero-crossing check.
 * 3. Overhead ceiling clearance (`sampleCeiling`) and terrain floor clearance.
 * 4. Final two-sided zero-crossing barrier verifying `prev -> final` crosses ZERO solid faces.
 *
 * Zero per-frame heap allocations when a reusable `out` object is supplied.
 */
export function moveEntity(
  world: SolidWorldMotionHost,
  position: THREE.Vector3,
  delta: THREE.Vector3,
  opts: MoveEntityOptions,
  out: MoveEntityResult = createMoveEntityResult(),
): MoveEntityResult {
  out.blocked = false;
  out.hitWall = false;
  out.hitCeiling = false;
  out.hitFloor = false;
  out.hitNormalX = 0;
  out.hitNormalY = 0;
  out.hitNormalZ = 0;
  out.movedDist = 0;

  const prevX = position.x;
  const prevY = position.y;
  const prevZ = position.z;

  const radius = Math.max(0.15, opts.radius);
  const headClearance = Math.max(0.35, opts.headClearance ?? Math.max(0.8, radius * 0.55));
  const minGroundClearance = opts.minGroundClearance ?? 0;
  const checkCeiling = opts.maxCeilingDrop !== false;
  const ignoreSourceId = opts.ignoreSourceId;
  const sweepPad = Math.max(0.25, Math.min(radius * 0.55, 1.05));

  let hasPrimaryNormal = false;

  // 1. Pre-clamp desired target altitude against solid base terrain floor
  let candX = prevX + delta.x;
  let candY = prevY + delta.y;
  let candZ = prevZ + delta.z;

  if (minGroundClearance > 0 && !isChasmAt(candX, candZ, world.seed)) {
    const floorY = evalBaseTerrainHeight(candX, candZ, world.seed) + minGroundClearance;
    if (candY < floorY) {
      candY = floorY;
      hasPrimaryNormal = recordHitNormal(out, 0, 1, 0, hasPrimaryNormal);
    }
  }

  // 2. Two-sided 3D solid sweep-and-slide against walls, ceilings, roofs & mountain slopes
  let curX = prevX;
  let curY = prevY;
  let curZ = prevZ;
  let remX = candX - prevX;
  let remY = candY - prevY;
  let remZ = candZ - prevZ;

  for (let iter = 0; iter < 2; iter++) {
    const remLen = Math.hypot(remX, remY, remZ);
    if (remLen <= 1e-5) break;
    const invRem = 1 / remLen;
    const dirX = remX * invRem;
    const dirY = remY * invRem;
    const dirZ = remZ * invRem;

    scratchOrigin.set(curX, curY, curZ);
    scratchDir.set(dirX, dirY, dirZ);
    if (
      !world.raycastSolidInto(
        scratchOrigin,
        scratchDir,
        remLen + sweepPad,
        scratchRayHit,
        true,
        true,
        ignoreSourceId,
      )
    ) {
      curX += remX;
      curY += remY;
      curZ += remZ;
      break;
    }

    const nx = scratchRayHit.nx;
    const ny = scratchRayHit.ny;
    const nz = scratchRayHit.nz;
    hasPrimaryNormal = recordHitNormal(out, nx, ny, nz, hasPrimaryNormal);

    const advance = Math.max(0, Math.min(remLen, scratchRayHit.distance - sweepPad));
    curX += dirX * advance;
    curY += dirY * advance;
    curZ += dirZ * advance;

    let leftX = remX - dirX * advance;
    let leftY = remY - dirY * advance;
    let leftZ = remZ - dirZ * advance;
    const dotN = leftX * nx + leftY * ny + leftZ * nz;
    if (dotN < 0) {
      leftX -= dotN * nx;
      leftY -= dotN * ny;
      leftZ -= dotN * nz;
    }
    remX = leftX;
    remY = leftY;
    remZ = leftZ;
  }

  // 3. Horizontal hull push-out with zero-crossing guard (prevents backface push-through)
  const push = world.resolveHorizontalCollision(
    curX,
    curY - headClearance,
    curZ,
    radius,
    0.25,
    headClearance * 2.0,
    WALL_NORMAL_Y_MAX,
    ignoreSourceId,
  );
  if (push) {
    const pushLen = Math.hypot(push.pushX, push.pushZ);
    if (pushLen > 1e-5) {
      const pDirX = push.pushX / pushLen;
      const pDirZ = push.pushZ / pushLen;
      scratchOrigin.set(curX, curY, curZ);
      scratchDir.set(pDirX, 0, pDirZ);
      const pushHitDist = world.raycastSolidDistance(
        scratchOrigin,
        scratchDir,
        pushLen + 0.15,
        true,
        true,
        ignoreSourceId,
      );
      const safePush = pushHitDist > 0 ? Math.max(0, pushHitDist - 0.15) : pushLen;
      curX += pDirX * safePush;
      curZ += pDirZ * safePush;
      hasPrimaryNormal = recordHitNormal(out, push.normalX, 0, push.normalZ, hasPrimaryNormal);
    }
  }

  // 4. Overhead ceiling clearance & post-slide terrain floor clamp
  if (checkCeiling) {
    const ceil = world.sampleCeiling(
      curX,
      Math.min(prevY, curY) - headClearance * 0.5,
      curZ,
      Math.max(0.5, radius * 0.65),
      headClearance + 3.5,
      ignoreSourceId,
    );
    if (ceil && prevY < ceil.height && curY > ceil.height - headClearance) {
      curY = ceil.height - headClearance;
      hasPrimaryNormal = recordHitNormal(
        out,
        ceil.normal.x,
        ceil.normal.y,
        ceil.normal.z,
        hasPrimaryNormal,
      );
    }
  }

  if (minGroundClearance > 0 && !isChasmAt(curX, curZ, world.seed)) {
    const floorY = evalBaseTerrainHeight(curX, curZ, world.seed) + minGroundClearance;
    if (curY < floorY) {
      curY = floorY;
      hasPrimaryNormal = recordHitNormal(out, 0, 1, 0, hasPrimaryNormal);
    }
  }

  // 5. Final ironclad zero-crossing barrier guaranteeing `prev -> final` crosses ZERO solid faces
  //    and maintains full `sweepPad` clearance from both front-facing and back-facing surfaces.
  const finalDx = curX - prevX;
  const finalDy = curY - prevY;
  const finalDz = curZ - prevZ;
  const finalDist = Math.hypot(finalDx, finalDy, finalDz);
  if (finalDist > 1e-4) {
    const invFinal = 1 / finalDist;
    scratchOrigin.set(prevX, prevY, prevZ);
    scratchDir.set(finalDx * invFinal, finalDy * invFinal, finalDz * invFinal);
    if (
      world.raycastSolidInto(
        scratchOrigin,
        scratchDir,
        finalDist + sweepPad,
        scratchRayHit,
        true,
        true,
        ignoreSourceId,
      )
    ) {
      const safeDist = Math.max(0, scratchRayHit.distance - sweepPad);
      curX = prevX + scratchDir.x * safeDist;
      curY = prevY + scratchDir.y * safeDist;
      curZ = prevZ + scratchDir.z * safeDist;
      hasPrimaryNormal = recordHitNormal(
        out,
        scratchRayHit.nx,
        scratchRayHit.ny,
        scratchRayHit.nz,
        hasPrimaryNormal,
      );
    }
  }

  // 6. Canonical world/arena perimeter energy barrier clamp (±activeExtent - radius)
  //    and optional competitive overhead energy ceiling AGL so no mob, AI pilot, shard, or debris
  //    ever flies or drifts past the luminous containment walls or ceiling.
  const rawActiveExtent = world.getActivePerimeterExtent?.();
  const activeExtent =
    typeof rawActiveExtent === 'number' && Number.isFinite(rawActiveExtent) && rawActiveExtent > 0
      ? Math.min(GRID_PERIMETER_BARRIER_EXTENT, rawActiveExtent)
      : GRID_PERIMETER_BARRIER_EXTENT;
  const perimeterLimit = Math.max(0, activeExtent - radius);
  if (curX > perimeterLimit) {
    curX = perimeterLimit;
    hasPrimaryNormal = recordHitNormal(out, -1, 0, 0, hasPrimaryNormal);
  } else if (curX < -perimeterLimit) {
    curX = -perimeterLimit;
    hasPrimaryNormal = recordHitNormal(out, 1, 0, 0, hasPrimaryNormal);
  }
  if (curZ > perimeterLimit) {
    curZ = perimeterLimit;
    hasPrimaryNormal = recordHitNormal(out, 0, 0, -1, hasPrimaryNormal);
  } else if (curZ < -perimeterLimit) {
    curZ = -perimeterLimit;
    hasPrimaryNormal = recordHitNormal(out, 0, 0, 1, hasPrimaryNormal);
  }

  const overheadCeilingWorldY = world.getOverheadCeilingWorldY?.();
  const overheadCeilingAgl = world.getOverheadCeilingAgl?.();
  if (
    typeof overheadCeilingWorldY === 'number' &&
    Number.isFinite(overheadCeilingWorldY) &&
    overheadCeilingWorldY > 0
  ) {
    const maxArenaY = overheadCeilingWorldY - headClearance;
    if (curY > maxArenaY) {
      curY = maxArenaY;
      hasPrimaryNormal = recordHitNormal(out, 0, -1, 0, hasPrimaryNormal);
    }
  } else if (
    typeof overheadCeilingAgl === 'number' &&
    Number.isFinite(overheadCeilingAgl) &&
    overheadCeilingAgl > 0
  ) {
    const baseY = isChasmAt(curX, curZ, world.seed)
      ? 0
      : evalBaseTerrainHeight(curX, curZ, world.seed);
    const maxArenaY = baseY + overheadCeilingAgl - headClearance;
    if (curY > maxArenaY) {
      curY = maxArenaY;
      hasPrimaryNormal = recordHitNormal(out, 0, -1, 0, hasPrimaryNormal);
    }
  }

  position.set(curX, curY, curZ);
  out.movedDist = Math.hypot(curX - prevX, curY - prevY, curZ - prevZ);

  if (opts.velocity && out.blocked && hasPrimaryNormal) {
    const nx = out.hitNormalX;
    const ny = out.hitNormalY;
    const nz = out.hitNormalZ;
    const vn = opts.velocity.x * nx + opts.velocity.y * ny + opts.velocity.z * nz;
    if (vn < 0) {
      const bounce = opts.velocityBounce ?? 1.0;
      opts.velocity.x -= vn * nx * bounce;
      opts.velocity.y -= vn * ny * bounce;
      opts.velocity.z -= vn * nz * bounce;
    }
  }

  return out;
}

/**
 * Single canonical projectile world-collision step function for Glow.
 *
 * Tests the segment `prevPos -> nextPos` against ALL live solid world geometry
 * (walls, tunnel liners, ceilings, flat roofs, mountain crests, buildings, destructibles
 * when `checkDestructibles: true`, and drivable surfaces/terrain).
 */
export function stepProjectile(
  world: ProjectileWorldHost,
  prevPos: THREE.Vector3,
  nextPos: THREE.Vector3,
  opts?: StepProjectileOptions,
  out: StepProjectileResult = createStepProjectileResult(),
): StepProjectileResult {
  out.hitWorld = false;
  out.hitDist = Infinity;
  out.hitPoint.copy(nextPos);
  out.hitNormal.set(0, 1, 0);
  out.worldHit = null;

  const dx = nextPos.x - prevPos.x;
  const dy = nextPos.y - prevPos.y;
  const dz = nextPos.z - prevPos.z;
  const stepLen = Math.hypot(dx, dy, dz);
  const pad = Math.max(0, opts?.pad ?? 0);
  const floorMargin = opts?.floorMargin ?? 0.12;
  const checkTerrain = opts?.checkTerrain !== false;
  const checkDestructibles = Boolean(opts?.checkDestructibles);
  const ignoreSourceId = opts?.ignoreSourceId;

  if (stepLen > 1e-5) {
    const invLen = 1 / stepLen;
    scratchDir.set(dx * invLen, dy * invLen, dz * invLen);

    if (checkDestructibles && typeof world.raycast === 'function') {
      const hit = world.raycast(prevPos, scratchDir, stepLen + pad);
      if (hit) {
        out.hitWorld = true;
        out.hitDist = hit.distance;
        out.hitPoint.copy(hit.point);
        out.hitNormal.copy(hit.normal);
        out.worldHit = hit;
      }
    } else if (typeof world.raycastSolidInto === 'function') {
      if (
        world.raycastSolidInto(
          prevPos,
          scratchDir,
          stepLen + pad,
          scratchRayHit,
          true,
          true,
          ignoreSourceId,
        )
      ) {
        out.hitWorld = true;
        out.hitDist = scratchRayHit.distance;
        out.hitPoint.set(
          prevPos.x + scratchDir.x * scratchRayHit.distance,
          prevPos.y + scratchDir.y * scratchRayHit.distance,
          prevPos.z + scratchDir.z * scratchRayHit.distance,
        );
        out.hitNormal.set(scratchRayHit.nx, scratchRayHit.ny, scratchRayHit.nz);
      }
    } else if (typeof world.raycastSolidDistance === 'function') {
      const solidDist = world.raycastSolidDistance(
        prevPos,
        scratchDir,
        stepLen + pad,
        true,
        true,
        ignoreSourceId,
      );
      if (solidDist > 0) {
        out.hitWorld = true;
        out.hitDist = solidDist;
        out.hitPoint.set(
          prevPos.x + scratchDir.x * solidDist,
          prevPos.y + scratchDir.y * solidDist,
          prevPos.z + scratchDir.z * solidDist,
        );
        out.hitNormal.set(-scratchDir.x, -scratchDir.y, -scratchDir.z);
      }
    }
  }

  // Canonical world/arena perimeter energy barrier plane intersection (±activeExtent)
  // so no projectile ever flies beyond the luminous map or competitive arena boundary.
  const rawLimit = world.getActivePerimeterExtent?.();
  const limit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(GRID_PERIMETER_BARRIER_EXTENT, rawLimit)
      : GRID_PERIMETER_BARRIER_EXTENT;
  let perimT = Infinity;
  let perimNx = 0;
  let perimNz = 0;

  if (nextPos.x >= limit || prevPos.x >= limit) {
    const t =
      prevPos.x >= limit ? 0 : dx > 1e-6 ? Math.max(0, Math.min(1, (limit - prevPos.x) / dx)) : 0;
    if (t < perimT) {
      perimT = t;
      perimNx = -1;
      perimNz = 0;
    }
  } else if (nextPos.x <= -limit || prevPos.x <= -limit) {
    const t =
      prevPos.x <= -limit ? 0 : dx < -1e-6 ? Math.max(0, Math.min(1, (-limit - prevPos.x) / dx)) : 0;
    if (t < perimT) {
      perimT = t;
      perimNx = 1;
      perimNz = 0;
    }
  }

  if (nextPos.z >= limit || prevPos.z >= limit) {
    const t =
      prevPos.z >= limit ? 0 : dz > 1e-6 ? Math.max(0, Math.min(1, (limit - prevPos.z) / dz)) : 0;
    if (t < perimT) {
      perimT = t;
      perimNx = 0;
      perimNz = -1;
    }
  } else if (nextPos.z <= -limit || prevPos.z <= -limit) {
    const t =
      prevPos.z <= -limit ? 0 : dz < -1e-6 ? Math.max(0, Math.min(1, (-limit - prevPos.z) / dz)) : 0;
    if (t < perimT) {
      perimT = t;
      perimNx = 0;
      perimNz = 1;
    }
  }

  if (perimT <= 1) {
    const perimDist = perimT * stepLen;
    if (perimDist < out.hitDist) {
      out.hitWorld = true;
      out.hitDist = perimDist;
      out.hitPoint.set(
        Math.max(-limit, Math.min(limit, prevPos.x + dx * perimT)),
        prevPos.y + dy * perimT,
        Math.max(-limit, Math.min(limit, prevPos.z + dz * perimT)),
      );
      out.hitNormal.set(perimNx, 0, perimNz);
      if (checkDestructibles) {
        out.worldHit = {
          point: out.hitPoint.clone(),
          normal: out.hitNormal.clone(),
          distance: perimDist,
          surfaceClass: 'indestructible',
        };
      }
    }
  }

  if (checkTerrain && !(checkDestructibles && out.worldHit !== null)) {
    const refY = opts?.referenceY ?? prevPos.y;
    const surface = world.sampleSurface(nextPos.x, nextPos.z, refY);
    if (
      surface.surfaceType !== 'abyss' &&
      surface.height > ABYSS_Y + 0.5 &&
      nextPos.y <= surface.height + floorMargin
    ) {
      const floorThresh = surface.height + floorMargin;
      const denom = prevPos.y - nextPos.y;
      const tFloor =
        prevPos.y > floorThresh && denom > 1e-5
          ? Math.max(0, Math.min(stepLen, stepLen * ((prevPos.y - floorThresh) / denom)))
          : 0;
      if (tFloor < out.hitDist) {
        out.hitWorld = true;
        out.hitDist = tFloor;
        out.hitPoint.set(nextPos.x, surface.height, nextPos.z);
        out.hitNormal.copy(surface.normal);
        if (out.hitNormal.lengthSq() > 1e-6) {
          out.hitNormal.normalize();
        } else {
          out.hitNormal.set(0, 1, 0);
        }
        if (checkDestructibles) {
          out.worldHit = {
            point: out.hitPoint.clone(),
            normal: out.hitNormal.clone(),
            distance: tFloor,
            surfaceClass: 'indestructible',
          };
        }
      }
    }
  }

  return out;
}

/**
 * Canonical segment-vs-target check ensuring a projectile hits `(targetPos, hitRadius)`
 * STRICTLY BEFORE any world impact (`worldHitDist`) and without reaching through thin cover.
 */
export function testProjectileSegmentTarget(
  world: ProjectileWorldHost,
  prevPos: THREE.Vector3,
  stepDir: THREE.Vector3,
  stepLen: number,
  targetPos: ReadonlyVec3,
  hitRadius: number,
  worldHitDist: number,
  outHitPoint: THREE.Vector3,
): boolean {
  let proj = 0;
  if (stepLen > 1e-4) {
    const rawProj =
      (targetPos.x - prevPos.x) * stepDir.x +
      (targetPos.y - prevPos.y) * stepDir.y +
      (targetPos.z - prevPos.z) * stepDir.z;
    proj = Math.max(0, Math.min(stepLen, rawProj));
  }
  outHitPoint.copy(prevPos).addScaledVector(stepDir, proj);
  const dx = outHitPoint.x - targetPos.x;
  const dy = outHitPoint.y - targetPos.y;
  const dz = outHitPoint.z - targetPos.z;
  if (dx * dx + dy * dy + dz * dz > hitRadius * hitRadius) {
    return false;
  }
  if (worldHitDist <= proj) {
    return false;
  }
  if (typeof world.hasLineOfSight === 'function') {
    scratchOrigin.set(targetPos.x, targetPos.y, targetPos.z);
    if (!world.hasLineOfSight(outHitPoint, scratchOrigin, 0.35)) {
      return false;
    }
  }
  return true;
}

/**
 * Compile-time encapsulated 3D spatial body for moving world entities (actors, shards, orbs).
 * Exposes read-only coordinates (`position: ReadonlyVec3`) and ONLY permits displacement
 * through `move(world, delta, opts, out)` (canonical `moveEntity`) or explicit spawn/reset `placeAt(...)`.
 * Mutating `.position.x/y/z` directly is a TypeScript compile error (`tsc --noEmit`).
 */
export class WorldBody {
  private readonly _pos = new THREE.Vector3();

  constructor(x = 0, y = 0, z = 0) {
    this._pos.set(x, y, z);
  }

  get position(): ReadonlyVec3 {
    return this._pos;
  }

  /** Explicit spawn or reset placement (NEVER use for per-frame locomotion — call `move()`). */
  placeAt(x: number, y: number, z: number): void {
    this._pos.set(x, y, z);
  }

  placeAtVec(v: ReadonlyVec3): void {
    this._pos.set(v.x, v.y, v.z);
  }

  copyTo(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this._pos.x, this._pos.y, this._pos.z);
  }

  clonePosition(): THREE.Vector3 {
    return this._pos.clone();
  }

  distanceTo(other: ReadonlyVec3): number {
    return Math.hypot(this._pos.x - other.x, this._pos.y - other.y, this._pos.z - other.z);
  }

  distanceToSquared(other: ReadonlyVec3): number {
    const dx = this._pos.x - other.x;
    const dy = this._pos.y - other.y;
    const dz = this._pos.z - other.z;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Zero-allocation read-only THREE.Vector3 view for Three.js ray/LOS/beam math. */
  asReadonlyVector3(): THREE.Vector3 {
    return this._pos;
  }

  /** Moves this body strictly through canonical `moveEntity(...)` (zero allocations when `out` is reused). */
  move(
    world:
      | {
          moveEntity?: (
            position: THREE.Vector3,
            delta: THREE.Vector3,
            opts: MoveEntityOptions,
            out?: MoveEntityResult,
          ) => MoveEntityResult;
        }
      | null
      | undefined,
    delta: THREE.Vector3,
    opts: MoveEntityOptions,
    out?: MoveEntityResult,
  ): MoveEntityResult {
    if (world && typeof world.moveEntity === 'function') {
      return world.moveEntity(this._pos, delta, opts, out);
    }
    this._pos.add(delta);
    const res = out ?? createMoveEntityResult();
    res.blocked = false;
    res.hitWall = false;
    res.hitCeiling = false;
    res.hitFloor = false;
    res.hitNormalX = 0;
    res.hitNormalY = 0;
    res.hitNormalZ = 0;
    res.movedDist = delta.length();
    return res;
  }
}

/**
 * Compile-time encapsulated 3D spatial body for projectiles (`HostileBolt`, `PeacekeeperBolt`,
 * `EnergyBolt`, `SeismicShell`). Exposes read-only `position` / `prevPosition` (`ReadonlyVec3`)
 * and advances strictly through `step(world, delta, opts, out)` (canonical `stepProjectile`),
 * `launchFrom(...)`, or `reboundTo(...)`.
 */
export class ProjectileBody {
  private readonly _pos = new THREE.Vector3();
  private readonly _prev = new THREE.Vector3();
  private readonly _next = new THREE.Vector3();

  get position(): ReadonlyVec3 {
    return this._pos;
  }

  get prevPosition(): ReadonlyVec3 {
    return this._prev;
  }

  launchFrom(origin: ReadonlyVec3, dir?: ReadonlyVec3, forwardOffset = 0): void {
    const ox = origin.x + (dir ? dir.x * forwardOffset : 0);
    const oy = origin.y + (dir ? dir.y * forwardOffset : 0);
    const oz = origin.z + (dir ? dir.z * forwardOffset : 0);
    this._pos.set(ox, oy, oz);
    this._prev.set(ox, oy, oz);
  }

  reboundTo(point: ReadonlyVec3, normal: ReadonlyVec3, offset: number): void {
    this._prev.copy(this._pos);
    this._pos.set(
      point.x + normal.x * offset,
      point.y + normal.y * offset,
      point.z + normal.z * offset,
    );
  }

  copyTo(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this._pos.x, this._pos.y, this._pos.z);
  }

  clonePosition(): THREE.Vector3 {
    return this._pos.clone();
  }

  asReadonlyVector3(): THREE.Vector3 {
    return this._pos;
  }

  asReadonlyPrevVector3(): THREE.Vector3 {
    return this._prev;
  }

  /** Steps this projectile by `delta` strictly through canonical `stepProjectile(...)`. */
  step(
    world: ProjectileWorldHost & {
      stepProjectile?: (
        prevPos: THREE.Vector3,
        nextPos: THREE.Vector3,
        opts?: StepProjectileOptions,
        out?: StepProjectileResult,
      ) => StepProjectileResult;
    },
    delta: THREE.Vector3,
    opts?: StepProjectileOptions,
    out?: StepProjectileResult,
  ): StepProjectileResult {
    this._prev.copy(this._pos);
    this._next.copy(this._pos).add(delta);
    const res = world.stepProjectile
      ? world.stepProjectile(this._prev, this._next, opts, out)
      : stepProjectile(world, this._prev, this._next, opts, out);
    this._pos.copy(this._next);
    return res;
  }
}
