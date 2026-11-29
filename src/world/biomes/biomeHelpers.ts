import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  ridged2D,
  type SeededRandom,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type {
  BiomeId,
  PlateCollider,
  SectorGenContext,
  StructuralNode,
} from '../sectorTypes.ts';

/** Creates a THREE.Box3 from center coordinates and half-extents. */
export function boxFromCenter(
  center: readonly [number, number, number],
  halfExtents: readonly [number, number, number],
): THREE.Box3 {
  return new THREE.Box3(
    new THREE.Vector3(
      center[0] - halfExtents[0],
      center[1] - halfExtents[1],
      center[2] - halfExtents[2],
    ),
    new THREE.Vector3(
      center[0] + halfExtents[0],
      center[1] + halfExtents[1],
      center[2] + halfExtents[2],
    ),
  );
}

/** Ensures 3 vertices are ordered counter-clockwise when viewed from +Y (upward normal). */
export function orientTriangleUp(p0: Vec3, p1: Vec3, p2: Vec3): [Vec3, Vec3, Vec3] {
  const e1x = p1[0] - p0[0];
  const e1z = p1[2] - p0[2];
  const e2x = p2[0] - p0[0];
  const e2z = p2[2] - p0[2];
  // Cross product Y component = e1z * e2x - e1x * e2z
  const ny = e1z * e2x - e1x * e2z;
  return ny >= 0 ? [p0, p1, p2] : [p0, p2, p1];
}

export interface FracturedTriPlateOptions {
  p0: Vec3;
  p1: Vec3;
  p2: Vec3;
  thickness: number;
  topStyle: SurfaceStyle;
  underStyle: SurfaceStyle;
  sideStyle?: SurfaceStyle;
  biomeId: BiomeId;
  surfaceType?: 'plate' | 'canyon';
  nodeId?: string;
  supportParentId?: string | null;
}

/**
 * Emits a beveled, cracked triangular tectonic floor plate with glowing sub-strata
 * underside and registers both a drivable PlateCollider and optional StructuralNode.
 */
export function addFracturedTriPlate(
  ctx: SectorGenContext,
  options: FracturedTriPlateOptions,
): { collider: PlateCollider | null; node: StructuralNode | null } {
  const [a, b, c] = orientTriangleUp(options.p0, options.p1, options.p2);
  const t = Math.max(0.4, options.thickness);
  const sideStyle = options.sideStyle ?? options.underStyle;

  // Slightly inset the underside vertices to give a crisp dramatic chamfered undercut
  const cx = (a[0] + b[0] + c[0]) / 3;
  const cz = (a[2] + b[2] + c[2]) / 3;
  const inset = (v: Vec3): Vec3 => [
    cx + (v[0] - cx) * 0.9,
    v[1] - t,
    cz + (v[2] - cz) * 0.9,
  ];
  const aB = inset(a);
  const bB = inset(b);
  const cB = inset(c);

  // Top drivable facet
  ctx.builder.addTri(a, b, c, options.topStyle, EDGE_ALL_TRI);
  // Glowing sub-strata underside facet (downward normal)
  ctx.builder.addTri(aB, cB, bB, options.underStyle, EDGE_ALL_TRI);
  // Three chamfered side bevels
  ctx.builder.addQuad(aB, bB, b, a, sideStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(bB, cB, c, b, sideStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(cB, aB, a, c, sideStyle, QUAD_EDGE_ALL);

  const collider = ctx.addPlateCollider([a, b, c], options.surfaceType ?? 'plate', options.biomeId);

  let node: StructuralNode | null = null;
  if (options.nodeId) {
    const minX = Math.min(a[0], b[0], c[0]);
    const maxX = Math.max(a[0], b[0], c[0]);
    const minY = Math.min(aB[1], bB[1], cB[1]);
    const maxY = Math.max(a[1], b[1], c[1]);
    const minZ = Math.min(a[2], b[2], c[2]);
    const maxZ = Math.max(a[2], b[2], c[2]);
    node = ctx.addStructuralNode(
      options.nodeId,
      'plate',
      new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ)),
      options.supportParentId ?? null,
    );
  }

  return { collider, node };
}

export interface FracturedPlazaOptions {
  center: Vec3;
  radius: number;
  segments: number;
  thickness: number;
  fractureGap?: number;
  tiltMax?: number;
  topStyle: SurfaceStyle;
  underStyle: SurfaceStyle;
  biomeId: BiomeId;
  localId: string;
  parcelState?: 'occupied' | 'cleared' | 'anchor';
}

/**
 * Emits a wide, drivable fractured-triangle elevated plaza composed of slightly
 * separated and micro-tilted triangular plates exposing glowing sub-strata fissures.
 */
export function addFracturedPlaza(
  ctx: SectorGenContext,
  options: FracturedPlazaOptions,
): StructuralNode {
  const [cx, cy, cz] = options.center;
  const segs = Math.max(4, Math.floor(options.segments));
  const gap = options.fractureGap ?? 0.36;
  const tiltMax = options.tiltMax ?? 0.35;

  const anchorNode = ctx.addStructuralNode(
    options.localId,
    'plate',
    boxFromCenter(
      [cx, cy - options.thickness * 0.5, cz],
      [options.radius, options.thickness * 0.65, options.radius],
    ),
    null,
  );

  ctx.addParcel(
    `${options.localId}_parcel`,
    [cx, cy, cz],
    [options.radius * 0.85, 2.5, options.radius * 0.85],
    options.parcelState ?? 'cleared',
    options.biomeId,
  );

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const midA = (a0 + a1) * 0.5;
    const radJitter = 0.86 + ctx.rng.next() * 0.28;
    const r = options.radius * radJitter;

    // Slight radial pull-out creates clean glowing fracture gaps between triangular slabs
    const pullX = Math.cos(midA) * gap;
    const pullZ = -Math.sin(midA) * gap;
    const tilt = (ctx.rng.next() - 0.5) * 2 * tiltMax;

    const pCenter: Vec3 = [cx + pullX * 0.55, cy + tilt * 0.3, cz + pullZ * 0.55];
    const p1: Vec3 = [cx + Math.cos(a0) * r + pullX, cy + tilt, cz - Math.sin(a0) * r + pullZ];
    const p2: Vec3 = [cx + Math.cos(a1) * r + pullX, cy - tilt * 0.6, cz - Math.sin(a1) * r + pullZ];

    addFracturedTriPlate(ctx, {
      p0: pCenter,
      p1,
      p2,
      thickness: options.thickness,
      topStyle: options.topStyle,
      underStyle: options.underStyle,
      biomeId: options.biomeId,
      surfaceType: 'plate',
    });
  }

  return anchorNode;
}

export interface OrigamiWallOptions {
  /** Which side of the canyon (+1 = East wall facing -X, -1 = West wall facing +X). */
  side: 1 | -1;
  baseX: number;
  zStart: number;
  zEnd: number;
  baseY: number;
  crestY: number;
  wallDepth: number;
  zSteps: number;
  ySteps: number;
  seed: number;
  wallStyle: SurfaceStyle;
  accentStyle: SurfaceStyle;
  rng: SeededRandom;
}

/**
 * Generates dramatic razor-folded origami cliff walls with sharp alternating diagonal
 * creases and glowing strata accent facets descending into the circuit abyss.
 */
export function addOrigamiWallRidge(ctx: SectorGenContext, opts: OrigamiWallOptions): void {
  const { side, baseX, zStart, zEnd, baseY, crestY, wallDepth, zSteps, ySteps, seed } = opts;
  const grid: Vec3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const tz = iz / zSteps;
    const z = zStart + (zEnd - zStart) * tz;
    const col: Vec3[] = [];
    for (let iy = 0; iy <= ySteps; iy++) {
      const ty = iy / ySteps;
      const ridge = ridged2D(z * 0.022 + side * 3.1, ty * 2.4, { octaves: 3, seed: seed + 17 });
      const fold = (ridge - 0.45) * 15.0;
      const shelfPull = Math.pow(ty, 1.2) * wallDepth;
      const crestBoost = iy === ySteps ? ridge * 16.0 : 0;
      const x = baseX + side * (shelfPull + fold);
      const y = baseY + (crestY - baseY) * ty + crestBoost;
      col.push([x, y, z]);
    }
    grid.push(col);
  }

  for (let iz = 0; iz < zSteps; iz++) {
    for (let iy = 0; iy < ySteps; iy++) {
      const p00 = grid[iz]![iy]!;
      const p10 = grid[iz + 1]![iy]!;
      const p11 = grid[iz + 1]![iy + 1]!;
      const p01 = grid[iz]![iy + 1]!;

      const isAccentA = ((iz + iy) % 5 === 0) && opts.rng.chance(0.55);
      const isAccentB = ((iz + iy) % 7 === 0) && opts.rng.chance(0.45);
      const styleA = isAccentA ? opts.accentStyle : opts.wallStyle;
      const styleB = isAccentB ? opts.accentStyle : opts.wallStyle;

      // Face normal points inward toward canyon center (-side along X)
      const diagFlip = (iz + iy) % 2 === 0;
      if (side === -1) {
        // West wall (-X): inward normal is +X ((+Y) x (+Z) = +X)
        if (diagFlip) {
          ctx.builder.addTri(p00, p01, p11, styleA, EDGE_ALL_TRI);
          ctx.builder.addTri(p00, p11, p10, styleB, EDGE_ALL_TRI);
        } else {
          ctx.builder.addTri(p00, p01, p10, styleA, EDGE_ALL_TRI);
          ctx.builder.addTri(p10, p01, p11, styleB, EDGE_ALL_TRI);
        }
      } else {
        // East wall (+X): inward normal is -X ((+Z) x (+Y) = -X)
        if (diagFlip) {
          ctx.builder.addTri(p00, p11, p01, styleA, EDGE_ALL_TRI);
          ctx.builder.addTri(p00, p10, p11, styleB, EDGE_ALL_TRI);
        } else {
          ctx.builder.addTri(p00, p10, p01, styleA, EDGE_ALL_TRI);
          ctx.builder.addTri(p10, p11, p01, styleB, EDGE_ALL_TRI);
        }
      }
    }
  }
}

/** Builds a centered BufferGeometry for an AnimatedLandmark using a dedicated VectorMeshBuilder. */
export function buildCenteredLandmarkGeometry(
  build: (builder: VectorMeshBuilder) => void,
): THREE.BufferGeometry {
  const localBuilder = new VectorMeshBuilder();
  build(localBuilder);
  return localBuilder.toBufferGeometry();
}
