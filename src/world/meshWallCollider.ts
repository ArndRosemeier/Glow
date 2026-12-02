import * as THREE from 'three';

/**
 * Maximum normal.y for a non-ceiling triangle to be classified as a vertical/steep solid wall.
 * Overlaps CycleController minClimbNormalY (0.68) by +0.02 so zero unclimbable slope dead-zone exists,
 * while drivable faceted terrain (normal.y >= 0.70) and flat/gently-sloped decks remain clear.
 */
export const WALL_NORMAL_Y_MAX = 0.70;

/**
 * Maximum normal.y for a triangle to be classified as a downward-facing solid ceiling.
 * Matches roof undersides, indoor vault slabs, mezzanine soffits, and overhanging undersides.
 */
export const CEILING_NORMAL_Y_MAX = -0.45;

/**
 * Default vertical step-up clearance in meters above the cycle's wheels.
 * Allows smooth traversal over low highway curbs (0.56-0.64m), road aprons, and terrain rims,
 * while solidly colliding with any rendered wall rising above step height.
 */
export const DEFAULT_STEP_UP_CLEARANCE = 0.95;

/** Default vertical body height of the player cycle in meters for overhead clearance checks. */
export const DEFAULT_PLAYER_HEIGHT = 2.0;

/** Default upward ceiling search height in meters above player feet. */
export const DEFAULT_CEILING_SEARCH_HEIGHT = 12.0;

/** Floats stored per extracted triangle: v0(3), v1(3), v2(3), n(3), bounds(6). */
const TRI_STRIDE = 18;

/** Maximum penetration behind a front-facing wall plane still resolved outward along its normal. */
const BACKFACE_TOLERANCE = 0.55;

/** Spatial grid configuration for dense meshes (such as full-sector static geometry). */
const GRID_MIN_TRIS = 24;
const GRID_TARGET_CELL = 12;
const GRID_MAX_DIM = 24;

export interface MeshRaycastHit {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly distance: number;
  readonly triangleIndex: number;
}

export interface MeshCeilingHit {
  readonly height: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly normalZ: number;
  readonly sourceId: string;
}

interface XZTriangleGrid {
  readonly cols: number;
  readonly rows: number;
  readonly minX: number;
  readonly minZ: number;
  readonly invCellX: number;
  readonly invCellZ: number;
  readonly cells: Int32Array[];
  readonly stamps: Int32Array;
  queryStamp: number;
}

function buildXZTriangleGrid(
  tris: Float32Array,
  triCount: number,
  bounds: THREE.Box3,
): XZTriangleGrid | null {
  if (triCount < GRID_MIN_TRIS || bounds.isEmpty()) return null;

  const spanX = Math.max(1, bounds.max.x - bounds.min.x);
  const spanZ = Math.max(1, bounds.max.z - bounds.min.z);
  const cols = Math.max(1, Math.min(GRID_MAX_DIM, Math.ceil(spanX / GRID_TARGET_CELL)));
  const rows = Math.max(1, Math.min(GRID_MAX_DIM, Math.ceil(spanZ / GRID_TARGET_CELL)));
  const invCellX = cols / spanX;
  const invCellZ = rows / spanZ;
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);

  for (let ti = 0; ti < triCount; ti++) {
    const off = ti * TRI_STRIDE;
    const minX = tris[off + 12]!;
    const maxX = tris[off + 13]!;
    const minZ = tris[off + 16]!;
    const maxZ = tris[off + 17]!;

    const c0 = Math.max(0, Math.min(cols - 1, Math.floor((minX - bounds.min.x) * invCellX)));
    const c1 = Math.max(0, Math.min(cols - 1, Math.floor((maxX - bounds.min.x) * invCellX)));
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor((minZ - bounds.min.z) * invCellZ)));
    const r1 = Math.max(0, Math.min(rows - 1, Math.floor((maxZ - bounds.min.z) * invCellZ)));

    for (let r = r0; r <= r1; r++) {
      const rowBase = r * cols;
      for (let c = c0; c <= c1; c++) {
        buckets[rowBase + c]!.push(ti);
      }
    }
  }

  return {
    cols,
    rows,
    minX: bounds.min.x,
    minZ: bounds.min.z,
    invCellX,
    invCellZ,
    cells: buckets.map((b) => Int32Array.from(b)),
    stamps: new Int32Array(triCount),
    queryStamp: 0,
  };
}

function forEachGridTri(
  grid: XZTriangleGrid,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  visit: (ti: number) => void,
): void {
  const stamp = ++grid.queryStamp;
  const c0 = Math.max(0, Math.min(grid.cols - 1, Math.floor((minX - grid.minX) * grid.invCellX)));
  const c1 = Math.max(0, Math.min(grid.cols - 1, Math.floor((maxX - grid.minX) * grid.invCellX)));
  const r0 = Math.max(0, Math.min(grid.rows - 1, Math.floor((minZ - grid.minZ) * grid.invCellZ)));
  const r1 = Math.max(0, Math.min(grid.rows - 1, Math.floor((maxZ - grid.minZ) * grid.invCellZ)));

  for (let r = r0; r <= r1; r++) {
    const rowBase = r * grid.cols;
    for (let c = c0; c <= c1; c++) {
      const bucket = grid.cells[rowBase + c]!;
      for (let k = 0; k < bucket.length; k++) {
        const ti = bucket[k]!;
        if (grid.stamps[ti] === stamp) continue;
        grid.stamps[ti] = stamp;
        visit(ti);
      }
    }
  }
}

export interface WallCollisionAccumulator {
  pushX: number;
  pushZ: number;
  normalX: number;
  normalZ: number;
  maxPen: number;
  hitSourceId: string | null;
}

export function createWallCollisionAccumulator(): WallCollisionAccumulator {
  return {
    pushX: 0,
    pushZ: 0,
    normalX: 0,
    normalZ: 0,
    maxPen: 0,
    hitSourceId: null,
  };
}

// Reusable scratch buffers for zero-allocation Sutherland-Hodgman Y-slab clipping (max 5 verts).
const triInX = new Float64Array(3);
const triInY = new Float64Array(3);
const triInZ = new Float64Array(3);
const clipAx = new Float64Array(6);
const clipAy = new Float64Array(6);
const clipAz = new Float64Array(6);
const clipBx = new Float64Array(6);
const clipBy = new Float64Array(6);
const clipBz = new Float64Array(6);

const scratchV0 = new THREE.Vector3();
const scratchV1 = new THREE.Vector3();
const scratchV2 = new THREE.Vector3();
const scratchE1 = new THREE.Vector3();
const scratchE2 = new THREE.Vector3();
const scratchN = new THREE.Vector3();

/**
 * Computes the exact tight world-space bounding box directly from a live THREE.Mesh's
 * rendered vertex buffer and world transform matrix.
 */
export function computeMeshWorldBounds(mesh: THREE.Mesh, out?: THREE.Box3): THREE.Box3 {
  const target = out ?? new THREE.Box3();
  target.makeEmpty();
  const posAttr = mesh.geometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return target;

  mesh.updateMatrixWorld(true);
  const mat = mesh.matrixWorld;
  for (let i = 0; i < posAttr.count; i++) {
    scratchV0.fromBufferAttribute(posAttr, i).applyMatrix4(mat);
    target.expandByPoint(scratchV0);
  }
  return target;
}

/**
 * Computes the exact tight world-space bounding box of a BufferGeometry given local
 * translation, Euler XYZ rotation, and optional scale (matching THREE.Mesh transforms).
 */
export function computeTransformedGeometryBounds(
  geometry: THREE.BufferGeometry,
  position: readonly [number, number, number],
  rotation: readonly [number, number, number] = [0, 0, 0],
  scale: readonly [number, number, number] = [1, 1, 1],
): THREE.Box3 {
  const box = new THREE.Box3();
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return box;

  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'),
  );
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(position[0], position[1], position[2]),
    quat,
    new THREE.Vector3(scale[0], scale[1], scale[2]),
  );

  for (let i = 0; i < posAttr.count; i++) {
    scratchV0.fromBufferAttribute(posAttr, i).applyMatrix4(mat);
    box.expandByPoint(scratchV0);
  }
  return box;
}

/**
 * Clips a 3D triangle (v0, v1, v2) to the horizontal slab [yLo, yHi].
 * Writes resulting 0..5 vertices into clipBx/clipBy/clipBz and returns the vertex count.
 */
function clipTriangleToYSlab(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  yLo: number,
  yHi: number,
): number {
  // Pass 1: clip against y >= yLo into clipA
  triInX[0] = x0;
  triInX[1] = x1;
  triInX[2] = x2;
  triInY[0] = y0;
  triInY[1] = y1;
  triInY[2] = y2;
  triInZ[0] = z0;
  triInZ[1] = z1;
  triInZ[2] = z2;
  let countA = 0;

  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const ax = triInX[i]!;
    const ay = triInY[i]!;
    const az = triInZ[i]!;
    const bx = triInX[j]!;
    const by = triInY[j]!;
    const bz = triInZ[j]!;
    const aIn = ay >= yLo;
    const bIn = by >= yLo;

    if (aIn && bIn) {
      clipAx[countA] = bx;
      clipAy[countA] = by;
      clipAz[countA] = bz;
      countA++;
    } else if (aIn && !bIn) {
      const t = (yLo - ay) / (by - ay);
      clipAx[countA] = ax + (bx - ax) * t;
      clipAy[countA] = yLo;
      clipAz[countA] = az + (bz - az) * t;
      countA++;
    } else if (!aIn && bIn) {
      const t = (yLo - ay) / (by - ay);
      clipAx[countA] = ax + (bx - ax) * t;
      clipAy[countA] = yLo;
      clipAz[countA] = az + (bz - az) * t;
      countA++;
      clipAx[countA] = bx;
      clipAy[countA] = by;
      clipAz[countA] = bz;
      countA++;
    }
  }
  if (countA < 2) return 0;

  // Pass 2: clip clipA against y <= yHi into clipB
  let countB = 0;
  for (let i = 0; i < countA; i++) {
    const j = (i + 1) % countA;
    const ax = clipAx[i]!;
    const ay = clipAy[i]!;
    const az = clipAz[i]!;
    const bx = clipAx[j]!;
    const by = clipAy[j]!;
    const bz = clipAz[j]!;
    const aIn = ay <= yHi;
    const bIn = by <= yHi;

    if (aIn && bIn) {
      clipBx[countB] = bx;
      clipBy[countB] = by;
      clipBz[countB] = bz;
      countB++;
    } else if (aIn && !bIn) {
      const t = (yHi - ay) / (by - ay);
      clipBx[countB] = ax + (bx - ax) * t;
      clipBy[countB] = yHi;
      clipBz[countB] = az + (bz - az) * t;
      countB++;
    } else if (!aIn && bIn) {
      const t = (yHi - ay) / (by - ay);
      clipBx[countB] = ax + (bx - ax) * t;
      clipBy[countB] = yHi;
      clipBz[countB] = az + (bz - az) * t;
      countB++;
      clipBx[countB] = bx;
      clipBy[countB] = by;
      clipBz[countB] = bz;
      countB++;
    }
  }
  return countB;
}

interface ClosestClipResult {
  nearX: number;
  nearY: number;
  nearZ: number;
  distSq: number;
}

const closestScratch: ClosestClipResult = { nearX: 0, nearY: 0, nearZ: 0, distSq: Infinity };

/**
 * Finds the closest point in XZ on the clipped convex polygon clipB[0..count-1] to (qx, qz).
 * Returns shared `closestScratch` for zero allocations.
 */
function closestPointOnClippedXZ(qx: number, qz: number, count: number): ClosestClipResult {
  // Check interior containment when polygon has non-zero projected XZ area
  if (count >= 3) {
    let sign = 0;
    let inside = true;
    let area2 = 0;
    const p0x = clipBx[0]!;
    const p0z = clipBz[0]!;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const ax = clipBx[i]!;
      const az = clipBz[i]!;
      const bx = clipBx[j]!;
      const bz = clipBz[j]!;
      if (i > 0 && j > 0) {
        area2 += (ax - p0x) * (bz - p0z) - (az - p0z) * (bx - p0x);
      }
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (Math.abs(cross) > 1e-7) {
        const s = cross > 0 ? 1 : -1;
        if (sign === 0) sign = s;
        else if (sign !== s) {
          inside = false;
        }
      }
    }
    if (inside && Math.abs(area2) > 1e-6) {
      let avgY = 0;
      for (let i = 0; i < count; i++) avgY += clipBy[i]!;
      closestScratch.nearX = qx;
      closestScratch.nearY = avgY / count;
      closestScratch.nearZ = qz;
      closestScratch.distSq = 0;
      return closestScratch;
    }
  }

  let bestDistSq = Infinity;
  let nearX = clipBx[0]!;
  let nearY = clipBy[0]!;
  let nearZ = clipBz[0]!;

  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const ax = clipBx[i]!;
    const ay = clipBy[i]!;
    const az = clipBz[i]!;
    const bx = clipBx[j]!;
    const by = clipBy[j]!;
    const bz = clipBz[j]!;

    const abx = bx - ax;
    const abz = bz - az;
    const abLenSq = abx * abx + abz * abz;
    let t = 0;
    if (abLenSq > 1e-10) {
      t = ((qx - ax) * abx + (qz - az) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const px = ax + abx * t;
    const pz = az + abz * t;
    const dx = qx - px;
    const dz = qz - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      nearX = px;
      nearY = ay + (by - ay) * t;
      nearZ = pz;
    }
  }

  closestScratch.nearX = nearX;
  closestScratch.nearY = nearY;
  closestScratch.nearZ = nearZ;
  closestScratch.distSq = bestDistSq;
  return closestScratch;
}

/**
 * Single-source-of-truth horizontal solid collider derived exclusively from the live rendered
 * triangles of a THREE.Mesh. Guarantees by design that physical walls align 1:1 with visible
 * geometry in X, Y, and Z, and automatically ceases colliding when its mesh is hidden or removed.
 */
export class MeshWallCollider {
  readonly mesh: THREE.Mesh;
  readonly sourceId: string;
  readonly worldBounds: THREE.Box3;
  readonly wallBounds: THREE.Box3;
  readonly wallTriangleCount: number;
  readonly ceilingBounds: THREE.Box3;
  readonly ceilingTriangleCount: number;
  readonly surfaceBounds: THREE.Box3;
  readonly surfaceTriangleCount: number;

  private readonly tris: Float32Array;
  private readonly ceilingTris: Float32Array;
  private readonly surfaceTris: Float32Array;
  private readonly originX: number;
  private readonly originY: number;
  private readonly originZ: number;

  // Optional 2D XZ uniform grid spatial indices for dense meshes
  private readonly wallGrid: XZTriangleGrid | null;
  private readonly ceilingGrid: XZTriangleGrid | null;
  private readonly surfaceGrid: XZTriangleGrid | null;

  private constructor(
    mesh: THREE.Mesh,
    sourceId: string,
    worldBounds: THREE.Box3,
    wallBounds: THREE.Box3,
    tris: Float32Array,
    wallTriangleCount: number,
    ceilingBounds: THREE.Box3,
    ceilingTris: Float32Array,
    ceilingTriangleCount: number,
    surfaceBounds: THREE.Box3,
    surfaceTris: Float32Array,
    surfaceTriangleCount: number,
  ) {
    this.mesh = mesh;
    this.sourceId = sourceId;
    this.worldBounds = worldBounds;
    this.wallBounds = wallBounds;
    this.tris = tris;
    this.wallTriangleCount = wallTriangleCount;
    this.ceilingBounds = ceilingBounds;
    this.ceilingTris = ceilingTris;
    this.ceilingTriangleCount = ceilingTriangleCount;
    this.surfaceBounds = surfaceBounds;
    this.surfaceTris = surfaceTris;
    this.surfaceTriangleCount = surfaceTriangleCount;
    this.originX = mesh.position.x;
    this.originY = mesh.position.y;
    this.originZ = mesh.position.z;

    this.wallGrid = buildXZTriangleGrid(tris, wallTriangleCount, wallBounds);
    this.ceilingGrid = buildXZTriangleGrid(ceilingTris, ceilingTriangleCount, ceilingBounds);
    this.surfaceGrid = buildXZTriangleGrid(surfaceTris, surfaceTriangleCount, surfaceBounds);
  }

  /** Builds a MeshWallCollider directly from a live rendered THREE.Mesh in world space. */
  static fromMesh(mesh: THREE.Mesh, sourceId: string): MeshWallCollider {
    const worldBounds = new THREE.Box3();
    const wallBounds = new THREE.Box3();
    const ceilingBounds = new THREE.Box3();
    const surfaceBounds = new THREE.Box3();
    const geometry = mesh.geometry;
    const posAttr = geometry.getAttribute('position');

    if (!posAttr || posAttr.count < 3) {
      return new MeshWallCollider(
        mesh,
        sourceId,
        worldBounds,
        wallBounds,
        new Float32Array(0),
        0,
        ceilingBounds,
        new Float32Array(0),
        0,
        surfaceBounds,
        new Float32Array(0),
        0,
      );
    }

    mesh.updateMatrixWorld(true);
    const mat = mesh.matrixWorld;
    const indexAttr = geometry.getIndex();
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    const wallExtracted: number[] = [];
    const ceilingExtracted: number[] = [];
    const surfaceExtracted: number[] = [];

    const pushTri = (
      target: number[],
      bounds: THREE.Box3,
      minX: number,
      maxX: number,
      minY: number,
      maxY: number,
      minZ: number,
      maxZ: number,
    ): void => {
      bounds.min.x = Math.min(bounds.min.x, minX);
      bounds.max.x = Math.max(bounds.max.x, maxX);
      bounds.min.y = Math.min(bounds.min.y, minY);
      bounds.max.y = Math.max(bounds.max.y, maxY);
      bounds.min.z = Math.min(bounds.min.z, minZ);
      bounds.max.z = Math.max(bounds.max.z, maxZ);

      target.push(
        scratchV0.x,
        scratchV0.y,
        scratchV0.z,
        scratchV1.x,
        scratchV1.y,
        scratchV1.z,
        scratchV2.x,
        scratchV2.y,
        scratchV2.z,
        scratchN.x,
        scratchN.y,
        scratchN.z,
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
      );
    };

    for (let i = 0; i < triCount; i++) {
      const i0 = indexAttr ? indexAttr.getX(i * 3) : i * 3;
      const i1 = indexAttr ? indexAttr.getX(i * 3 + 1) : i * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(i * 3 + 2) : i * 3 + 2;

      scratchV0.fromBufferAttribute(posAttr, i0).applyMatrix4(mat);
      scratchV1.fromBufferAttribute(posAttr, i1).applyMatrix4(mat);
      scratchV2.fromBufferAttribute(posAttr, i2).applyMatrix4(mat);

      worldBounds.expandByPoint(scratchV0);
      worldBounds.expandByPoint(scratchV1);
      worldBounds.expandByPoint(scratchV2);

      scratchE1.subVectors(scratchV1, scratchV0);
      scratchE2.subVectors(scratchV2, scratchV0);
      scratchN.crossVectors(scratchE1, scratchE2);
      const area2 = scratchN.length();
      if (!Number.isFinite(area2) || area2 < 1e-6) continue;
      scratchN.divideScalar(area2);

      const minX = Math.min(scratchV0.x, scratchV1.x, scratchV2.x);
      const maxX = Math.max(scratchV0.x, scratchV1.x, scratchV2.x);
      const minY = Math.min(scratchV0.y, scratchV1.y, scratchV2.y);
      const maxY = Math.max(scratchV0.y, scratchV1.y, scratchV2.y);
      const minZ = Math.min(scratchV0.z, scratchV1.z, scratchV2.z);
      const maxZ = Math.max(scratchV0.z, scratchV1.z, scratchV2.z);

      if (scratchN.y <= CEILING_NORMAL_Y_MAX) {
        pushTri(ceilingExtracted, ceilingBounds, minX, maxX, minY, maxY, minZ, maxZ);
      } else if (scratchN.y < WALL_NORMAL_Y_MAX) {
        pushTri(wallExtracted, wallBounds, minX, maxX, minY, maxY, minZ, maxZ);
      } else {
        pushTri(surfaceExtracted, surfaceBounds, minX, maxX, minY, maxY, minZ, maxZ);
      }
    }

    const wallTriCount = wallExtracted.length / TRI_STRIDE;
    const ceilingTriCount = ceilingExtracted.length / TRI_STRIDE;
    const surfaceTriCount = surfaceExtracted.length / TRI_STRIDE;
    return new MeshWallCollider(
      mesh,
      sourceId,
      worldBounds,
      wallBounds,
      Float32Array.from(wallExtracted),
      wallTriCount,
      ceilingBounds,
      Float32Array.from(ceilingExtracted),
      ceilingTriCount,
      surfaceBounds,
      Float32Array.from(surfaceExtracted),
      surfaceTriCount,
    );
  }

  /** True if and only if the backing visual mesh is currently mounted, visible, and has solid faces. */
  isLive(): boolean {
    return (
      (this.wallTriangleCount > 0 ||
        this.ceilingTriangleCount > 0 ||
        this.surfaceTriangleCount > 0) &&
      this.mesh.visible &&
      this.mesh.parent !== null
    );
  }

  private resolveTriangle(
    ti: number,
    baseX: number,
    baseZ: number,
    yLo: number,
    yHi: number,
    radius: number,
    radiusSq: number,
    accum: WallCollisionAccumulator,
    maxWallNormalY: number,
  ): void {
    const off = ti * TRI_STRIDE;
    const t = this.tris;
    const ny = t[off + 10]!;
    if (ny >= maxWallNormalY) return;
    const minY = t[off + 14]!;
    const maxY = t[off + 15]!;
    if (maxY <= yLo || minY >= yHi) return;

    const qx = baseX + accum.pushX;
    const qz = baseZ + accum.pushZ;
    if (
      qx + radius < t[off + 12]! ||
      qx - radius > t[off + 13]! ||
      qz + radius < t[off + 16]! ||
      qz - radius > t[off + 17]!
    ) {
      return;
    }

    const x0 = t[off]!;
    const y0 = t[off + 1]!;
    const z0 = t[off + 2]!;
    const count = clipTriangleToYSlab(
      x0,
      y0,
      z0,
      t[off + 3]!,
      t[off + 4]!,
      t[off + 5]!,
      t[off + 6]!,
      t[off + 7]!,
      t[off + 8]!,
      yLo,
      yHi,
    );
    if (count < 2) return;

    const closest = closestPointOnClippedXZ(qx, qz, count);
    if (closest.distSq >= radiusSq) return;

    const nx = t[off + 9]!;
    const nz = t[off + 11]!;
    const signedDist =
      (qx - x0) * nx + (closest.nearY - y0) * ny + (qz - z0) * nz;
    if (signedDist < -BACKFACE_TOLERANCE) return;

    const hLen = Math.hypot(nx, nz);
    if (hLen < 1e-5) return;
    const hnx = nx / hLen;
    const hnz = nz / hLen;

    let pushDirX: number;
    let pushDirZ: number;
    let pen: number;

    if (closest.distSq > 1e-8) {
      const dist = Math.sqrt(closest.distSq);
      const vx = qx - closest.nearX;
      const vz = qz - closest.nearZ;
      const dotOut = vx * hnx + vz * hnz;
      if (dotOut >= -1e-4) {
        pushDirX = vx / dist;
        pushDirZ = vz / dist;
        pen = radius - dist;
      } else if (dotOut / dist < -0.85 && signedDist < 0) {
        // Slightly behind the interior of a front-facing wall within substep tolerance: push outward
        pushDirX = hnx;
        pushDirZ = hnz;
        pen = radius + dist;
      } else {
        // Off to the side past a corner of this face; adjacent face handles contact cleanly
        return;
      }
    } else {
      pushDirX = hnx;
      pushDirZ = hnz;
      pen = radius + Math.max(0, -signedDist / hLen);
    }

    if (pen <= 1e-5) return;

    accum.pushX += pushDirX * pen;
    accum.pushZ += pushDirZ * pen;
    if (pen > accum.maxPen) {
      accum.maxPen = pen;
      accum.normalX = pushDirX;
      accum.normalZ = pushDirZ;
      accum.hitSourceId = this.sourceId;
    }
  }

  /**
   * Resolves horizontal circle collision against this mesh's live wall triangles intersecting
   * the vertical band `[playerY + stepUpClearance, playerY + playerHeight]` with `normal.y < maxWallNormalY`.
   */
  resolveCircle(
    x: number,
    playerY: number,
    z: number,
    radius: number,
    accum: WallCollisionAccumulator,
    stepUpClearance = DEFAULT_STEP_UP_CLEARANCE,
    playerHeight = DEFAULT_PLAYER_HEIGHT,
    maxWallNormalY = WALL_NORMAL_Y_MAX,
  ): void {
    if (!this.isLive() || this.wallTriangleCount === 0) return;

    // Account for any live mesh translation relative to bake origin (e.g., hit recoil)
    const shiftX = this.mesh.position.x - this.originX;
    const shiftY = this.mesh.position.y - this.originY;
    const shiftZ = this.mesh.position.z - this.originZ;

    const baseX = x - shiftX;
    const baseZ = z - shiftZ;
    const yLo = playerY - shiftY + stepUpClearance;
    const yHi = playerY - shiftY + playerHeight;

    const wb = this.wallBounds;
    if (yHi <= wb.min.y || yLo >= wb.max.y) return;

    const curX = baseX + accum.pushX;
    const curZ = baseZ + accum.pushZ;
    if (
      curX + radius < wb.min.x ||
      curX - radius > wb.max.x ||
      curZ + radius < wb.min.z ||
      curZ - radius > wb.max.z
    ) {
      return;
    }

    const radiusSq = radius * radius;

    if (this.wallGrid) {
      forEachGridTri(
        this.wallGrid,
        curX - radius,
        curX + radius,
        curZ - radius,
        curZ + radius,
        (ti) =>
          this.resolveTriangle(
            ti,
            baseX,
            baseZ,
            yLo,
            yHi,
            radius,
            radiusSq,
            accum,
            maxWallNormalY,
          ),
      );
      return;
    }

    for (let ti = 0; ti < this.wallTriangleCount; ti++) {
      this.resolveTriangle(ti, baseX, baseZ, yLo, yHi, radius, radiusSq, accum, maxWallNormalY);
    }
  }

  /**
   * Samples the lowest live downward-facing ceiling triangle intersecting the vertical cylinder
   * centered at `(x, z)` with horizontal `radius` inside `[playerY + 0.35, playerY + maxSearchHeight]`.
   * Returns `null` immediately when the backing mesh is hidden or removed (Visual == Collider).
   */
  sampleCeiling(
    x: number,
    playerY: number,
    z: number,
    radius: number,
    maxSearchHeight = DEFAULT_CEILING_SEARCH_HEIGHT,
  ): MeshCeilingHit | null {
    if (!this.isLive() || this.ceilingTriangleCount === 0) return null;

    const shiftX = this.mesh.position.x - this.originX;
    const shiftY = this.mesh.position.y - this.originY;
    const shiftZ = this.mesh.position.z - this.originZ;

    const qx = x - shiftX;
    const qz = z - shiftZ;
    const minY = playerY - shiftY + 0.35;
    const maxY = playerY - shiftY + maxSearchHeight;
    if (maxY < minY) return null;

    const cb = this.ceilingBounds;
    if (
      maxY < cb.min.y ||
      minY > cb.max.y ||
      qx + radius < cb.min.x ||
      qx - radius > cb.max.x ||
      qz + radius < cb.min.z ||
      qz - radius > cb.max.z
    ) {
      return null;
    }

    const radiusSq = radius * radius;
    const cArr = this.ceilingTris;
    let bestY = Infinity;
    let bestNx = 0;
    let bestNy = -1;
    let bestNz = 0;

    const testCeilingTri = (ti: number): void => {
      const off = ti * TRI_STRIDE;
      const triMinY = cArr[off + 14]!;
      const triMaxY = cArr[off + 15]!;
      if (triMaxY < minY || triMinY > maxY || triMinY >= bestY) return;
      if (
        qx + radius < cArr[off + 12]! ||
        qx - radius > cArr[off + 13]! ||
        qz + radius < cArr[off + 16]! ||
        qz - radius > cArr[off + 17]!
      ) {
        return;
      }

      const x0 = cArr[off]!;
      const y0 = cArr[off + 1]!;
      const z0 = cArr[off + 2]!;
      clipBx[0] = x0;
      clipBy[0] = y0;
      clipBz[0] = z0;
      clipBx[1] = cArr[off + 3]!;
      clipBy[1] = cArr[off + 4]!;
      clipBz[1] = cArr[off + 5]!;
      clipBx[2] = cArr[off + 6]!;
      clipBy[2] = cArr[off + 7]!;
      clipBz[2] = cArr[off + 8]!;

      const closest = closestPointOnClippedXZ(qx, qz, 3);
      if (closest.distSq > radiusSq) return;

      const nx = cArr[off + 9]!;
      const ny = cArr[off + 10]!;
      const nz = cArr[off + 11]!;
      const rawY = y0 - ((closest.nearX - x0) * nx + (closest.nearZ - z0) * nz) / ny;
      const planeY = Math.max(triMinY, Math.min(triMaxY, rawY));
      if (planeY >= minY && planeY <= maxY && planeY < bestY) {
        bestY = planeY;
        bestNx = nx;
        bestNy = ny;
        bestNz = nz;
      }
    };

    if (this.ceilingGrid) {
      forEachGridTri(
        this.ceilingGrid,
        qx - radius,
        qx + radius,
        qz - radius,
        qz + radius,
        testCeilingTri,
      );
    } else {
      for (let ti = 0; ti < this.ceilingTriangleCount; ti++) {
        testCeilingTri(ti);
      }
    }

    if (!Number.isFinite(bestY)) return null;
    return {
      height: bestY + shiftY,
      normalX: bestNx,
      normalY: bestNy,
      normalZ: bestNz,
      sourceId: this.sourceId,
    };
  }

  /**
   * Computes the exact minimum horizontal Euclidean distance from (x, z) to any rendered wall
   * triangle of this mesh intersecting `[playerY + stepUpClearance, playerY + playerHeight]`.
   * Returns Infinity if the mesh is hidden/removed or has no wall triangles in that height band.
   */
  distanceToWallAtHeight(
    x: number,
    playerY: number,
    z: number,
    stepUpClearance = DEFAULT_STEP_UP_CLEARANCE,
    playerHeight = DEFAULT_PLAYER_HEIGHT,
  ): number {
    if (!this.isLive() || this.wallTriangleCount === 0) return Infinity;
    const shiftX = this.mesh.position.x - this.originX;
    const shiftY = this.mesh.position.y - this.originY;
    const shiftZ = this.mesh.position.z - this.originZ;
    const qx = x - shiftX;
    const qz = z - shiftZ;
    const yLo = playerY - shiftY + stepUpClearance;
    const yHi = playerY - shiftY + playerHeight;

    const wb = this.wallBounds;
    if (yHi <= wb.min.y || yLo >= wb.max.y) return Infinity;

    let minDistSq = Infinity;
    const t = this.tris;
    for (let ti = 0; ti < this.wallTriangleCount; ti++) {
      const off = ti * TRI_STRIDE;
      if (t[off + 15]! <= yLo || t[off + 14]! >= yHi) continue;
      const dxBox =
        qx < t[off + 12]! ? t[off + 12]! - qx : qx > t[off + 13]! ? qx - t[off + 13]! : 0;
      const dzBox =
        qz < t[off + 16]! ? t[off + 16]! - qz : qz > t[off + 17]! ? qz - t[off + 17]! : 0;
      if (dxBox * dxBox + dzBox * dzBox >= minDistSq) continue;
      const count = clipTriangleToYSlab(
        t[off]!,
        t[off + 1]!,
        t[off + 2]!,
        t[off + 3]!,
        t[off + 4]!,
        t[off + 5]!,
        t[off + 6]!,
        t[off + 7]!,
        t[off + 8]!,
        yLo,
        yHi,
      );
      if (count < 2) continue;
      const closest = closestPointOnClippedXZ(qx, qz, count);
      if (closest.distSq < minDistSq) {
        minDistSq = closest.distSq;
      }
    }

    return Number.isFinite(minDistSq) ? Math.sqrt(minDistSq) : Infinity;
  }

  private raycastBucket(
    tArr: Float32Array,
    triCount: number,
    bounds: THREE.Box3,
    grid: XZTriangleGrid | null,
    bucketId: number,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
  ): void {
    if (triCount === 0) return;

    let tEnter = 0;
    let tExit = raycastScratch.bestT;

    if (Math.abs(dx) < 1e-8) {
      if (ox < bounds.min.x || ox > bounds.max.x) return;
    } else {
      const invD = 1 / dx;
      let t1 = (bounds.min.x - ox) * invD;
      let t2 = (bounds.max.x - ox) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tEnter) tEnter = t1;
      if (t2 < tExit) tExit = t2;
      if (tEnter > tExit) return;
    }

    if (Math.abs(dy) < 1e-8) {
      if (oy < bounds.min.y || oy > bounds.max.y) return;
    } else {
      const invD = 1 / dy;
      let t1 = (bounds.min.y - oy) * invD;
      let t2 = (bounds.max.y - oy) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tEnter) tEnter = t1;
      if (t2 < tExit) tExit = t2;
      if (tEnter > tExit) return;
    }

    if (Math.abs(dz) < 1e-8) {
      if (oz < bounds.min.z || oz > bounds.max.z) return;
    } else {
      const invD = 1 / dz;
      let t1 = (bounds.min.z - oz) * invD;
      let t2 = (bounds.max.z - oz) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tEnter) tEnter = t1;
      if (t2 < tExit) tExit = t2;
      if (tEnter > tExit) return;
    }

    if (tExit < 1e-4) return;

    const segStartX = ox + dx * tEnter;
    const segStartY = oy + dy * tEnter;
    const segStartZ = oz + dz * tEnter;
    const segEndX = ox + dx * tExit;
    const segEndY = oy + dy * tExit;
    const segEndZ = oz + dz * tExit;
    const segMinX = Math.min(segStartX, segEndX) - 1e-4;
    const segMaxX = Math.max(segStartX, segEndX) + 1e-4;
    const segMinY = Math.min(segStartY, segEndY) - 1e-4;
    const segMaxY = Math.max(segStartY, segEndY) + 1e-4;
    const segMinZ = Math.min(segStartZ, segEndZ) - 1e-4;
    const segMaxZ = Math.max(segStartZ, segEndZ) + 1e-4;

    const testTriangle = (ti: number): void => {
      const off = ti * TRI_STRIDE;
      if (
        tArr[off + 15]! < segMinY ||
        tArr[off + 14]! > segMaxY ||
        tArr[off + 13]! < segMinX ||
        tArr[off + 12]! > segMaxX ||
        tArr[off + 17]! < segMinZ ||
        tArr[off + 16]! > segMaxZ
      ) {
        return;
      }

      const x0 = tArr[off]!;
      const y0 = tArr[off + 1]!;
      const z0 = tArr[off + 2]!;
      const e1x = tArr[off + 3]! - x0;
      const e1y = tArr[off + 4]! - y0;
      const e1z = tArr[off + 5]! - z0;
      const e2x = tArr[off + 6]! - x0;
      const e2y = tArr[off + 7]! - y0;
      const e2z = tArr[off + 8]! - z0;

      const px = dy * e2z - dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-7) return;
      const invDet = 1 / det;

      const tx = ox - x0;
      const ty = oy - y0;
      const tz = oz - z0;
      const u = (tx * px + ty * py + tz * pz) * invDet;
      if (u < 0 || u > 1) return;

      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * invDet;
      if (v < 0 || u + v > 1) return;

      const hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
      if (hitT > 1e-4 && hitT < raycastScratch.bestT) {
        raycastScratch.bestT = hitT;
        raycastScratch.bestTri = ti;
        raycastScratch.bestBucket = bucketId;
      }
    };

    if (grid) {
      forEachGridTri(grid, segMinX, segMaxX, segMinZ, segMaxZ, testTriangle);
    } else {
      for (let ti = 0; ti < triCount; ti++) {
        testTriangle(ti);
      }
    }
  }

  private runRaycastInternal(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings: boolean,
    includeSurfaces: boolean,
  ): boolean {
    if (!this.isLive() || maxDist <= 1e-4) return false;

    const dirLen = dir.length();
    if (dirLen < 1e-6) return false;
    const invLen = 1 / dirLen;
    const dx = dir.x * invLen;
    const dy = dir.y * invLen;
    const dz = dir.z * invLen;

    const shiftX = this.mesh.position.x - this.originX;
    const shiftY = this.mesh.position.y - this.originY;
    const shiftZ = this.mesh.position.z - this.originZ;
    const ox = origin.x - shiftX;
    const oy = origin.y - shiftY;
    const oz = origin.z - shiftZ;

    raycastScratch.bestT = maxDist;
    raycastScratch.bestTri = -1;
    raycastScratch.bestBucket = -1;
    raycastScratch.dx = dx;
    raycastScratch.dy = dy;
    raycastScratch.dz = dz;

    this.raycastBucket(
      this.tris,
      this.wallTriangleCount,
      this.wallBounds,
      this.wallGrid,
      0,
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
    );
    if (includeCeilings) {
      this.raycastBucket(
        this.ceilingTris,
        this.ceilingTriangleCount,
        this.ceilingBounds,
        this.ceilingGrid,
        1,
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
      );
    }
    if (includeSurfaces) {
      this.raycastBucket(
        this.surfaceTris,
        this.surfaceTriangleCount,
        this.surfaceBounds,
        this.surfaceGrid,
        2,
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
      );
    }

    return raycastScratch.bestTri >= 0;
  }

  /**
   * Zero-allocation grid-accelerated Möller–Trumbore raycast returning only the closest hit
   * distance in `(1e-4, maxDist]` across walls, ceilings, and upward surfaces, or `-1` on miss.
   */
  raycastDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings = true,
    includeSurfaces = true,
  ): number {
    return this.runRaycastInternal(origin, dir, maxDist, includeCeilings, includeSurfaces)
      ? raycastScratch.bestT
      : -1;
  }

  /**
   * Zero-allocation two-sided grid-accelerated Möller–Trumbore raycast writing distance,
   * oriented unit facet normal (opposing incoming ray), and triangle index into `out`.
   */
  raycastInto(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    out: { distance: number; nx: number; ny: number; nz: number; triangleIndex?: number },
    includeCeilings = true,
    includeSurfaces = true,
  ): boolean {
    if (!this.runRaycastInternal(origin, dir, maxDist, includeCeilings, includeSurfaces)) {
      return false;
    }

    const bestT = raycastScratch.bestT;
    const bestTri = raycastScratch.bestTri;
    const bucket = raycastScratch.bestBucket;
    const dx = raycastScratch.dx;
    const dy = raycastScratch.dy;
    const dz = raycastScratch.dz;

    const tArr = bucket === 0 ? this.tris : bucket === 1 ? this.ceilingTris : this.surfaceTris;
    const triIndexOffset =
      bucket === 0
        ? 0
        : bucket === 1
          ? this.wallTriangleCount
          : this.wallTriangleCount + this.ceilingTriangleCount;

    const off = bestTri * TRI_STRIDE;
    let nx = tArr[off + 9]!;
    let ny = tArr[off + 10]!;
    let nz = tArr[off + 11]!;
    if (nx * dx + ny * dy + nz * dz > 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;

    out.distance = bestT;
    out.nx = nx / nLen;
    out.ny = ny / nLen;
    out.nz = nz / nLen;
    out.triangleIndex = triIndexOffset + bestTri;
    return true;
  }

  /**
   * Grid-accelerated two-sided Möller–Trumbore raycast against this mesh's live solid triangles
   * (walls, ceilings/undersides, and upward-facing roofs/decks/bridges/terrain).
   * Returns exact world-space hit point and outward unit triangle facet normal (oriented
   * opposing the incoming ray so mirror reflections and camera boom pull-ins work cleanly).
   */
  raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings = true,
    includeSurfaces = true,
  ): MeshRaycastHit | null {
    if (
      !this.raycastInto(
        origin,
        dir,
        maxDist,
        raycastHitScratch,
        includeCeilings,
        includeSurfaces,
      )
    ) {
      return null;
    }

    const bestT = raycastHitScratch.distance;
    return {
      point: new THREE.Vector3(
        origin.x + raycastScratch.dx * bestT,
        origin.y + raycastScratch.dy * bestT,
        origin.z + raycastScratch.dz * bestT,
      ),
      normal: new THREE.Vector3(raycastHitScratch.nx, raycastHitScratch.ny, raycastHitScratch.nz),
      distance: bestT,
      triangleIndex: raycastHitScratch.triangleIndex,
    };
  }
}

const raycastScratch = {
  bestT: 0,
  bestTri: -1,
  bestBucket: -1,
  dx: 0,
  dy: 0,
  dz: 0,
};

const raycastHitScratch = {
  distance: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  triangleIndex: 0,
};
