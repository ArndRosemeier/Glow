import * as THREE from 'three';
import { buildRelayGateGeometry } from '../../actors/actorGeometry.ts';
import { FACTION_DEFINITIONS, biomeToOwnerFaction } from '../../factions/index.ts';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  ridged2D,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import { computeTransformedGeometryBounds } from '../meshWallCollider.ts';
import type {
  BiomeId,
  DestructiblePartSpec,
  ElasticBumperSpec,
  PlateCollider,
  SectorGenContext,
  StructuralKind,
  StructuralNode,
} from '../sectorTypes.ts';
import { sampleTerrainSurface } from '../terrainField.ts';

/**
 * Samples the solid terrain elevation at (x, z), returning null if (x, z) lies inside a rare chasm.
 * Keeps every biome structure, monolith, arch, and plaza firmly grounded in solid vector earth.
 */
export function sampleGroundedElevation(x: number, z: number, seed: number): number | null {
  const sample = sampleTerrainSurface(x, z, seed);
  return sample.isChasm ? null : sample.height;
}

export interface SiteFootprintSample {
  readonly centerY: number;
  readonly minY: number;
  readonly maxY: number;
  readonly relief: number;
  readonly minNormalY: number;
}

/**
 * Samples terrain elevation and slope normals across a structure's horizontal footprint
 * (center + 4 cardinal perimeter points, plus 4 diagonals for larger footprints).
 * Returns null if any corner falls inside a rare fault rift chasm.
 */
export function sampleSiteFootprintGround(
  x: number,
  z: number,
  radius: number,
  seed: number,
): SiteFootprintSample | null {
  const center = sampleTerrainSurface(x, z, seed);
  if (center.isChasm) return null;

  let minY = center.height;
  let maxY = center.height;
  let minNormalY = center.normal.y;

  const r = Math.max(1.5, radius);
  const offsets: Array<readonly [number, number]> = [
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ];
  if (r >= 7.0) {
    const d = r * Math.SQRT1_2;
    offsets.push([d, d], [-d, d], [d, -d], [-d, -d]);
  }

  for (let i = 0; i < offsets.length; i++) {
    const off = offsets[i]!;
    const s = sampleTerrainSurface(x + off[0], z + off[1], seed);
    if (s.isChasm) return null;
    if (s.height < minY) minY = s.height;
    if (s.height > maxY) maxY = s.height;
    if (s.normal.y < minNormalY) minNormalY = s.normal.y;
  }

  return {
    centerY: center.height,
    minY,
    maxY,
    relief: maxY - minY,
    minNormalY,
  };
}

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
  destructible?: boolean;
  maxHp?: number;
  parcelId?: string | null;
}

function emitTriPlateFaces(
  builder: VectorMeshBuilder,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  thickness: number,
  topStyle: SurfaceStyle,
  underStyle: SurfaceStyle,
  sideStyle: SurfaceStyle,
): { aB: Vec3; bB: Vec3; cB: Vec3 } {
  const cx = (a[0] + b[0] + c[0]) / 3;
  const cz = (a[2] + b[2] + c[2]) / 3;
  const inset = (v: Vec3): Vec3 => [
    cx + (v[0] - cx) * 0.9,
    v[1] - thickness,
    cz + (v[2] - cz) * 0.9,
  ];
  const aB = inset(a);
  const bB = inset(b);
  const cB = inset(c);

  builder.addTri(a, b, c, topStyle, EDGE_ALL_TRI);
  builder.addTri(aB, cB, bB, underStyle, EDGE_ALL_TRI);
  builder.addQuad(aB, bB, b, a, sideStyle, QUAD_EDGE_ALL);
  builder.addQuad(bB, cB, c, b, sideStyle, QUAD_EDGE_ALL);
  builder.addQuad(cB, aB, a, c, sideStyle, QUAD_EDGE_ALL);
  return { aB, bB, cB };
}

/**
 * Emits a beveled, cracked triangular tectonic floor plate with glowing sub-strata
 * underside and registers both a drivable PlateCollider and optional StructuralNode
 * (or individually detachable DestructiblePartSpec when `destructible` is true).
 */
export function addFracturedTriPlate(
  ctx: SectorGenContext,
  options: FracturedTriPlateOptions,
): { collider: PlateCollider | null; node: StructuralNode | null } {
  const [a, b, c] = orientTriangleUp(options.p0, options.p1, options.p2);
  const t = Math.max(0.4, options.thickness);
  const sideStyle = options.sideStyle ?? options.underStyle;

  const minX = Math.min(a[0], b[0], c[0]);
  const maxX = Math.max(a[0], b[0], c[0]);
  const minY = Math.min(a[1], b[1], c[1]) - t;
  const maxY = Math.max(a[1], b[1], c[1]);
  const minZ = Math.min(a[2], b[2], c[2]);
  const maxZ = Math.max(a[2], b[2], c[2]);
  const bounds = new THREE.Box3(
    new THREE.Vector3(minX, minY, minZ),
    new THREE.Vector3(maxX, maxY, maxZ),
  );

  if (options.destructible && options.nodeId) {
    const cx = (a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3 - t * 0.5;
    const cz = (a[2] + b[2] + c[2]) / 3;
    const shift = (v: Vec3): Vec3 => [v[0] - cx, v[1] - cy, v[2] - cz];

    const geom = buildCenteredLandmarkGeometry((localBuilder) => {
      emitTriPlateFaces(
        localBuilder,
        shift(a),
        shift(b),
        shift(c),
        t,
        options.topStyle,
        options.underStyle,
        sideStyle,
      );
    });

    const fullId = `s_${ctx.sx}_${ctx.sz}_n_${options.nodeId}`;
    const part = ctx.addDestructiblePart({
      localId: options.nodeId,
      kind: 'plate',
      geometry: geom,
      position: [cx, cy, cz],
      bounds,
      maxHp: options.maxHp ?? 35,
      supportParentId: options.supportParentId ?? null,
      parcelId: options.parcelId ?? null,
      plateId: fullId,
      baseColor: options.topStyle.baseColor,
      glowColor: options.topStyle.glowColor,
    });
    const collider = ctx.addPlateCollider(
      [a, b, c],
      options.surfaceType ?? 'plate',
      options.biomeId,
      part.id,
    );
    const node = ctx.structuralNodes[ctx.structuralNodes.length - 1] ?? null;
    return { collider, node };
  }

  emitTriPlateFaces(ctx.builder, a, b, c, t, options.topStyle, options.underStyle, sideStyle);
  const collider = ctx.addPlateCollider([a, b, c], options.surfaceType ?? 'plate', options.biomeId);

  let node: StructuralNode | null = null;
  if (options.nodeId) {
    node = ctx.addStructuralNode(
      options.nodeId,
      'plate',
      bounds,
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

  // Build outward-facing back slope (foot -> mid -> crest) so the ridge is a closed 3D solid
  // visible from ALL 360 degrees (zero backface-culled invisible walls from outside the canyon).
  const backGrid: Vec3[][] = [];
  for (let iz = 0; iz <= zSteps; iz++) {
    const frontCol = grid[iz]!;
    const crest = frontCol[ySteps]!;
    let maxOut = -Infinity;
    for (let iy = 0; iy <= ySteps; iy++) {
      const outProj = side * frontCol[iy]![0];
      if (outProj > maxOut) maxOut = outProj;
    }
    const z = crest[2];
    const backRidge = ridged2D(z * 0.02 + side * 7.3, 1.1, { octaves: 2, seed: seed + 79 });
    const midX = side * (maxOut + 8.5 + backRidge * 5.0);
    const midY = baseY + (crest[1] - baseY) * 0.48;
    const footX = side * (maxOut + 16.5 + backRidge * 4.0);
    backGrid.push([
      [footX, baseY, z],
      [midX, midY, z],
      crest,
    ]);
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

    // Back slope outward faces (normal points +side along X)
    for (let by = 0; by < 2; by++) {
      const b00 = backGrid[iz]![by]!;
      const b10 = backGrid[iz + 1]![by]!;
      const b11 = backGrid[iz + 1]![by + 1]!;
      const b01 = backGrid[iz]![by + 1]!;
      const backStyle = (iz + by) % 4 === 0 ? opts.accentStyle : opts.wallStyle;
      if (side === -1) {
        // West ridge outer slope faces -X ((+Z) x (+Y) = -X)
        ctx.builder.addTri(b00, b11, b01, backStyle, EDGE_ALL_TRI);
        ctx.builder.addTri(b00, b10, b11, opts.wallStyle, EDGE_ALL_TRI);
      } else {
        // East ridge outer slope faces +X ((+Y) x (+Z) = +X)
        ctx.builder.addTri(b00, b01, b11, backStyle, EDGE_ALL_TRI);
        ctx.builder.addTri(b00, b11, b10, opts.wallStyle, EDGE_ALL_TRI);
      }
    }
  }

  // Close ridge end caps at zStart (normal -Z) and zEnd (normal +Z)
  for (const endIdx of [0, zSteps] as const) {
    const isStart = endIdx === 0;
    const fCol = grid[endIdx]!;
    const bCol = backGrid[endIdx]!;
    const crest = fCol[ySteps]!;
    const bMid = bCol[1]!;
    const bFoot = bCol[0]!;
    const flipWinding = (side === -1) !== isStart;

    const emitCap = (a: Vec3, b: Vec3, c: Vec3): void => {
      if (flipWinding) {
        ctx.builder.addTri(a, c, b, opts.wallStyle, EDGE_ALL_TRI);
      } else {
        ctx.builder.addTri(a, b, c, opts.wallStyle, EDGE_ALL_TRI);
      }
    };

    for (let iy = 0; iy < ySteps - 1; iy++) {
      emitCap(fCol[iy]!, bFoot, fCol[iy + 1]!);
    }
    emitCap(fCol[ySteps - 1]!, bFoot, crest);
    emitCap(bFoot, bMid, crest);
  }
}

/** Builds a centered BufferGeometry for a landmark or destructible part using a dedicated VectorMeshBuilder. */
export function buildCenteredLandmarkGeometry(
  build: (builder: VectorMeshBuilder) => void,
): THREE.BufferGeometry {
  const localBuilder = new VectorMeshBuilder();
  build(localBuilder);
  return localBuilder.toBufferGeometry();
}

export interface DestructibleArchOptions {
  localId: string;
  center: Vec3;
  span: number;
  height: number;
  depth: number;
  ringWidth: number;
  segments?: number;
  pointed?: number;
  yaw?: number;
  style: SurfaceStyle;
  innerStyle: SurfaceStyle;
  maxHp?: number;
  supportParentId?: string | null;
  parcelId?: string | null;
}

/** Emits an individually detachable segmented arch centered on its geometric midpoint. */
export function addDestructibleArch(
  ctx: SectorGenContext,
  opts: DestructibleArchOptions,
): DestructiblePartSpec {
  const halfH = opts.height * 0.5;
  const geom = buildCenteredLandmarkGeometry((b) => {
    b.addSegmentedArch({
      center: [0, -halfH, 0],
      span: opts.span,
      height: opts.height,
      depth: opts.depth,
      ringWidth: opts.ringWidth,
      segments: opts.segments ?? 12,
      pointed: opts.pointed ?? 0.35,
      yaw: opts.yaw ?? 0,
      style: opts.style,
      innerStyle: opts.innerStyle,
    });
  });

  const worldCenter: [number, number, number] = [
    opts.center[0],
    opts.center[1] + halfH,
    opts.center[2],
  ];
  const halfSpan = opts.span * 0.52;
  const halfD = Math.max(opts.depth, opts.ringWidth) * 1.15;
  const yaw = opts.yaw ?? 0;
  const cosY = Math.abs(Math.cos(yaw));
  const sinY = Math.abs(Math.sin(yaw));
  const bx = halfSpan * cosY + halfD * sinY;
  const bz = halfSpan * sinY + halfD * cosY;

  return ctx.addDestructiblePart({
    localId: opts.localId,
    kind: 'arch',
    geometry: geom,
    position: worldCenter,
    bounds: boxFromCenter(worldCenter, [bx, halfH + opts.ringWidth * 0.4, bz]),
    maxHp: opts.maxHp ?? 60,
    supportParentId: opts.supportParentId ?? null,
    parcelId: opts.parcelId ?? null,
    baseColor: opts.style.baseColor,
    glowColor: opts.style.glowColor,
  });
}

export interface TieredSpireSegment {
  suffix: string;
  height: number;
  bottomRadius: number | readonly [number, number];
  topRadius: number | readonly [number, number];
  kind: StructuralKind;
  maxHp: number;
  style: SurfaceStyle;
  capStyle?: SurfaceStyle;
  twist?: number;
  lean?: readonly [number, number];
  crownFin?: {
    size: Vec3;
    yaw?: number;
    style: SurfaceStyle;
  };
  crownDiamond?: {
    radius: number;
    offsetY: number;
    style: SurfaceStyle;
  };
}

export interface DestructibleTieredSpireOptions {
  localIdPrefix: string;
  baseCenter: Vec3;
  sides: number;
  phaseAngle?: number;
  parcelId?: string | null;
  tiers: readonly TieredSpireSegment[];
}

/**
 * Emits a multi-tier destructible tower/spire with linked `base -> mid -> crown`
 * `supportParentId` dependencies so shearing the base cascades every upper tier
 * into falling rigid-body physics.
 */
export function addDestructibleTieredSpire(
  ctx: SectorGenContext,
  opts: DestructibleTieredSpireOptions,
): DestructiblePartSpec[] {
  const parts: DestructiblePartSpec[] = [];
  let curX = opts.baseCenter[0];
  let curY = opts.baseCenter[1];
  let curZ = opts.baseCenter[2];
  let parentId: string | null = null;
  const phaseAngle = opts.phaseAngle ?? Math.PI / opts.sides;

  for (const tier of opts.tiers) {
    const leanX = tier.lean?.[0] ?? 0;
    const leanZ = tier.lean?.[1] ?? 0;
    const halfH = tier.height * 0.5;
    const extraTopH =
      tier.crownFin
        ? tier.crownFin.size[1]
        : tier.crownDiamond
          ? tier.crownDiamond.offsetY + tier.crownDiamond.radius
          : 0;

    const geom = buildCenteredLandmarkGeometry((b) => {
      b.addTaperedPrism({
        baseCenter: [-leanX * 0.5, -halfH, -leanZ * 0.5],
        height: tier.height,
        bottomRadius: tier.bottomRadius,
        topRadius: tier.topRadius,
        sides: opts.sides,
        twist: tier.twist ?? 0,
        phaseAngle,
        topOffset: [leanX, 0, leanZ],
        capTop: true,
        capBottom: true,
        style: tier.style,
        capStyle: tier.capStyle ?? tier.style,
      });

      if (tier.crownFin) {
        b.addBox({
          center: [leanX * 0.5, halfH + tier.crownFin.size[1] * 0.5, leanZ * 0.5],
          size: tier.crownFin.size,
          rotation: [0, tier.crownFin.yaw ?? 0, 0],
          style: tier.crownFin.style,
          skipFaces: ['-y'],
        });
      }

      if (tier.crownDiamond) {
        b.addPolyhedron({
          center: [leanX * 0.5, halfH + tier.crownDiamond.offsetY, leanZ * 0.5],
          radius: tier.crownDiamond.radius,
          kind: 'diamond',
          style: tier.crownDiamond.style,
        });
      }
    });

    const maxBotR = Array.isArray(tier.bottomRadius)
      ? Math.max(tier.bottomRadius[0], tier.bottomRadius[1])
      : (tier.bottomRadius as number);
    const maxTopR = Array.isArray(tier.topRadius)
      ? Math.max(tier.topRadius[0], tier.topRadius[1])
      : (tier.topRadius as number);
    const boundR = Math.max(maxBotR, maxTopR) + Math.max(Math.abs(leanX), Math.abs(leanZ)) * 0.5 + 0.5;

    const worldPos: [number, number, number] = [
      curX + leanX * 0.5,
      curY + halfH,
      curZ + leanZ * 0.5,
    ];
    const bounds = boxFromCenter(
      [worldPos[0], curY + (tier.height + extraTopH) * 0.5, worldPos[2]],
      [boundR, (tier.height + extraTopH) * 0.5, boundR],
    );

    const part = ctx.addDestructiblePart({
      localId: `${opts.localIdPrefix}_${tier.suffix}`,
      kind: tier.kind,
      geometry: geom,
      position: worldPos,
      bounds,
      maxHp: tier.maxHp,
      supportParentId: parentId,
      parcelId: opts.parcelId ?? null,
      baseColor: tier.style.baseColor,
      glowColor: tier.style.glowColor,
    });

    parts.push(part);
    parentId = part.id;
    curX += leanX;
    curY += tier.height;
    curZ += leanZ;
  }

  return parts;
}

export interface ClearGroundedSite {
  readonly x: number;
  readonly y: number;
  readonly minY: number;
  readonly maxY: number;
  readonly relief: number;
  readonly z: number;
}

/**
 * Deterministically locates a solid grounded site inside a sector clear of highways,
 * chasms, steep mountain cliff walls (normalY < 0.72), existing parcels, and destructibles.
 * Prefers gentle relief <= 5.5m with a fallback up to 9.0m so mountainous sectors always ground cleanly.
 */
export function findClearGroundedSite(
  ctx: SectorGenContext,
  rng: SeededRandom,
  minHighwayClearance: number,
  minStructureClearance: number,
  footprintRadius: number,
  extraAvoid: ReadonlyArray<readonly [number, number]>,
  attempts = 44,
): ClearGroundedSite | null {
  const margin = Math.max(16, footprintRadius + 8);
  const loX = ctx.minX + margin;
  const hiX = ctx.maxX - margin;
  const loZ = ctx.minZ + margin;
  const hiZ = ctx.maxZ - margin;
  const minClearSq = minStructureClearance * minStructureClearance;
  let fallback: ClearGroundedSite | null = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const x = rng.range(loX, hiX);
    const z = rng.range(loZ, hiZ);
    if (getHighwayClearance(x, z, ctx.seed) < minHighwayClearance) continue;
    if (ctx.isInsideMegastructure(x, z, Math.max(24, footprintRadius + 6))) continue;
    if (ctx.isInsideTunnel(x, z, footprintRadius + 6)) continue;
    if (ctx.isInsideCenterpiece(x, z, footprintRadius + 6)) continue;

    const fp = sampleSiteFootprintGround(x, z, footprintRadius, ctx.seed);
    if (!fp || fp.minNormalY < 0.72 || fp.relief > 9.0) continue;

    let blocked = false;
    for (const parcel of ctx.parcels) {
      const dx = x - parcel.center[0];
      const dz = z - parcel.center[2];
      if (dx * dx + dz * dz < minClearSq) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    for (const part of ctx.destructibleParts) {
      const dx = x - part.position[0];
      const dz = z - part.position[2];
      if (dx * dx + dz * dz < minClearSq) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    for (const [ax, az] of extraAvoid) {
      const dx = x - ax;
      const dz = z - az;
      if (dx * dx + dz * dz < minClearSq) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const candidate: ClearGroundedSite = {
      x,
      y: fp.centerY,
      minY: fp.minY,
      maxY: fp.maxY,
      relief: fp.relief,
      z,
    };
    if (fp.relief <= 5.5) {
      return candidate;
    }
    if (!fallback || fp.relief < fallback.relief) {
      fallback = candidate;
    }
  }
  return fallback;
}

/**
 * Deterministically emits 1 destructible Faction Relay Gate per sector after biome
 * generation (so biome RNG stays 100% deterministic & untouched). Registers a
 * `purpose: 'relay_gate'` parcel and a `kind: 'relay_gate'` destructible part.
 */
export function emitSectorRelayGate(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): DestructiblePartSpec | null {
  const gateSeed = mixHash32(
    Math.imul(ctx.sx | 0, 19349663) ^
      Math.imul(ctx.sz | 0, 83492791) ^
      Math.imul(ctx.seed | 0, 73856093) ^
      0x52454c41,
  );
  const rng = new SeededRandom(gateSeed);

  const site =
    findClearGroundedSite(ctx, rng, 16, 18, 5.8, [], 56) ??
    findClearGroundedSite(ctx, rng, 12, 12, 4.5, [], 56);
  if (!site) return null;

  const factionId = biomeToOwnerFaction(biomeId);
  const def = FACTION_DEFINITIONS[factionId];
  const yaw = rng.range(0, Math.PI * 2);
  const groundY = Math.max(site.y, site.maxY - 0.6);
  const baseY = groundY - 0.35;
  const spawnPoint: readonly [number, number, number] = [site.x, groundY + 17.5, site.z];
  const gateId = `s_${ctx.sx}_${ctx.sz}_n_relay_gate`;

  const parcel = ctx.addParcel(
    'relay_gate_parcel',
    [site.x, groundY, site.z],
    [6.5, 9.5, 6.5],
    'occupied',
    biomeId,
    'relay_gate',
  );

  const geometry = buildRelayGateGeometry(factionId);
  return ctx.addDestructiblePart({
    localId: 'relay_gate',
    kind: 'relay_gate',
    geometry,
    position: [site.x, baseY, site.z],
    rotation: [0, yaw, 0],
    bounds: boxFromCenter([site.x, groundY + 9.5, site.z], [6.2, 10.2, 6.2]),
    maxHp: 110,
    parcelId: parcel.id,
    factionId,
    relayGate: {
      gateId,
      factionId,
      spawnPoint,
      sx: ctx.sx,
      sz: ctx.sz,
    },
    baseColor: PALETTE_BASE.obsidian,
    glowColor: def.glowColor,
  });
}

/**
 * Deterministically bakes 1-2 tall angled high-sheen 6-sided beveled Mirror Monoliths
 * directly into the sector's static geometry (`ctx.builder`, 0 new shaders) so they
 * enter `staticMesh` & `staticWallCollider` for exact facet-normal ricochet physics.
 */
export function emitMirrorMonoliths(ctx: SectorGenContext): StructuralNode[] {
  const mirrorSeed = mixHash32(
    Math.imul(ctx.sx | 0, 50331653) ^
      Math.imul(ctx.sz | 0, 25165843) ^
      Math.imul(ctx.seed | 0, 12582917) ^
      0x4d495252,
  );
  const rng = new SeededRandom(mirrorSeed);
  const count = rng.chance(0.55) ? 2 : 1;

  const mirrorFaceStyle = createSurfaceStyle({
    baseColor: [0.14, 0.21, 0.3],
    glowColor: PALETTE_GLOW.iceWhite,
    circuitDensity: 0.14,
    emissiveStrength: 1.9,
    roughness: 0.04,
    edgeWidth: 1.45,
  });
  const mirrorCapStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.iceWhite,
    circuitDensity: 0.25,
    emissiveStrength: 2.35,
    roughness: 0.04,
    edgeWidth: 1.65,
  });

  const nodes: StructuralNode[] = [];
  const placed: Array<readonly [number, number]> = [];

  for (let i = 0; i < count; i++) {
    const site = findClearGroundedSite(ctx, rng, 15, 16, 4.2, placed, 48);
    if (!site) continue;
    placed.push([site.x, site.z]);

    const height = rng.range(18, 24);
    const bottomR = rng.range(2.8, 3.4);
    const topR = bottomR * rng.range(0.72, 0.86);
    const phaseAngle = rng.range(0, Math.PI / 3);
    const twist = rng.range(-0.14, 0.14);
    const plinthBaseY = site.minY - 4.5;
    const plinthTopY = site.maxY + 1.0;
    const plinthH = Math.max(2.0, plinthTopY - plinthBaseY);
    const crownH = 2.6;

    // Grounded beveled obsidian mirror retaining plinth anchored deep into slope
    ctx.builder.addTaperedPrism({
      baseCenter: [site.x, plinthBaseY, site.z],
      height: plinthH,
      bottomRadius: bottomR * 1.24,
      topRadius: bottomR * 1.02,
      sides: 6,
      phaseAngle,
      style: mirrorCapStyle,
      capStyle: mirrorCapStyle,
    });

    // Main tall high-sheen 6-sided reflector prism
    ctx.builder.addTaperedPrism({
      baseCenter: [site.x, plinthTopY, site.z],
      height,
      bottomRadius: bottomR,
      topRadius: topR,
      sides: 6,
      phaseAngle,
      twist,
      style: mirrorFaceStyle,
      capStyle: mirrorCapStyle,
    });

    // Sharp crystalline beveled crown spire
    ctx.builder.addTaperedPrism({
      baseCenter: [site.x, plinthTopY + height, site.z],
      height: crownH,
      bottomRadius: topR,
      topRadius: 0.0,
      sides: 6,
      phaseAngle: phaseAngle + twist,
      style: mirrorCapStyle,
    });

    const boundR = bottomR * 1.25;
    const bounds = new THREE.Box3(
      new THREE.Vector3(site.x - boundR, plinthBaseY, site.z - boundR),
      new THREE.Vector3(site.x + boundR, plinthTopY + height + crownH, site.z + boundR),
    );
    nodes.push(ctx.addStructuralNode(`mirror_monolith_${i}`, 'mirror_monolith', bounds, null));
  }

  return nodes;
}

/**
 * 3rd Physical Material Family: Vivid dark-emerald obsidian + bright electric-mint/lime
 * kinetic repulse membrane using the canonical `tronVectorSurface` shader (0 new shaders).
 */
export const ELASTIC_MEMBRANE_STYLE: SurfaceStyle = createSurfaceStyle({
  baseColor: [0.03, 0.16, 0.12],
  glowColor: [0.14, 1.0, 0.62],
  circuitDensity: 0.42,
  emissiveStrength: 1.85,
  roughness: 0.12,
  edgeWidth: 1.55,
});

const ELASTIC_FRAME_STYLE: SurfaceStyle = createSurfaceStyle({
  baseColor: [0.02, 0.08, 0.07],
  glowColor: [0.22, 1.0, 0.72],
  circuitDensity: 0.28,
  emissiveStrength: 2.25,
  roughness: 0.09,
  edgeWidth: 1.65,
});

/**
 * Builds a dramatic angled beveled emerald Kinetic Repulse Wall / Slingshot Bumper geometry
 * centered at local `(0, 0, 0)` with local Z as the bounce/squash axis (`width ~11m, height ~7.5m,
 * thickness ~2.2m`) and a deep retaining plinth so it grounds seamlessly on sloped hillsides.
 */
export function buildElasticBumperGeometry(
  width = 11.0,
  height = 7.5,
  thickness = 2.2,
): THREE.BufferGeometry {
  return buildCenteredLandmarkGeometry((b) => {
    const halfW = width * 0.5;
    const plinthDepth = 3.2;

    // 1. Deep grounded dark-emerald retaining plinth extending below ground level
    b.addBox({
      center: [0, -plinthDepth * 0.5 + 0.45, 0],
      size: [width + 1.1, plinthDepth + 0.9, thickness + 0.95],
      style: ELASTIC_FRAME_STYLE,
    });

    // 2. Main vivid emerald kinetic repulse membrane slab (width x height x thickness)
    b.addBox({
      center: [0, height * 0.5 + 0.3, 0],
      size: [width * 0.88, height - 0.5, thickness],
      style: ELASTIC_MEMBRANE_STYLE,
    });

    // 3. Protruding faceted kinetic pad chevrons on both +Z and -Z faces for instant visual readability
    for (const faceSign of [1, -1] as const) {
      const zOff = faceSign * (thickness * 0.5 + 0.18);
      b.addBox({
        center: [0, height * 0.52 + 0.2, zOff],
        size: [width * 0.72, height * 0.62, 0.42],
        style: ELASTIC_MEMBRANE_STYLE,
      });
      // Twin diagonal tension chevron fins flanking center pad
      for (const side of [-1, 1] as const) {
        b.addBox({
          center: [side * (width * 0.28), height * 0.52 + 0.2, zOff + faceSign * 0.16],
          size: [0.65, height * 0.54, 0.34],
          rotation: [0, 0, side * 0.28],
          style: ELASTIC_FRAME_STYLE,
        });
      }
    }

    // 4. Heavy beveled emerald clamp pylons on left & right ends
    for (const side of [-1, 1] as const) {
      b.addTaperedPrism({
        baseCenter: [side * (halfW - 0.35), -plinthDepth * 0.4, 0],
        height: height + plinthDepth * 0.4 + 0.9,
        bottomRadius: [1.15, thickness * 0.72],
        topRadius: [0.75, thickness * 0.52],
        sides: 6,
        phaseAngle: Math.PI / 6,
        style: ELASTIC_FRAME_STYLE,
        capStyle: ELASTIC_FRAME_STYLE,
      });
    }

    // 5. Luminous beveled top crown rail crowning the elastic wall
    b.addBox({
      center: [0, height + 0.35, 0],
      size: [width * 0.96, 0.68, thickness * 0.84],
      style: ELASTIC_FRAME_STYLE,
    });
  });
}

function tryPickHeroSpawnBumperSite(ctx: SectorGenContext): ClearGroundedSite | null {
  const candidates: ReadonlyArray<readonly [number, number]> = [
    [18, 6],
    [20, -8],
    [-19, 4],
    [22, 16],
    [-21, -10],
    [24, -18],
  ];
  for (const [dx, dz] of candidates) {
    const x = ctx.originX + dx;
    const z = ctx.originZ + dz;
    if (getHighwayClearance(x, z, ctx.seed) < 10.5) continue;
    if (ctx.isInsideMegastructure(x, z, 26)) continue;
    const fp = sampleSiteFootprintGround(x, z, 5.2, ctx.seed);
    if (!fp || fp.minNormalY < 0.76 || fp.relief > 4.5) continue;
    let blocked = false;
    for (const p of ctx.parcels) {
      if (Math.hypot(x - p.center[0], z - p.center[2]) < 15) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (const part of ctx.destructibleParts) {
      if (Math.hypot(x - part.position[0], z - part.position[2]) < 15) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    return { x, y: fp.centerY, minY: fp.minY, maxY: fp.maxY, relief: fp.relief, z };
  }
  return null;
}

/**
 * Deterministically emits 1–2 vivid emerald Kinetic Elastic Repulse Bumpers / Slingshot Walls
 * per sector (including a clearly visible opening bumper near Weaver Home Sanctuary `(-3, -3)`).
 * Each bumper mounts as a live individual mesh with a 1:1 `MeshWallCollider` and real squash/snap impact deformation.
 */
export function emitElasticBumpers(ctx: SectorGenContext): ElasticBumperSpec[] {
  const bumperSeed = mixHash32(
    Math.imul(ctx.sx | 0, 374761393) ^
      Math.imul(ctx.sz | 0, 668265263) ^
      Math.imul(ctx.seed | 0, 2246822519) ^
      0x454c4153,
  );
  const rng = new SeededRandom(bumperSeed);
  const isHeroSpawnSector = ctx.sx === -3 && ctx.sz === -3;
  const targetCount = isHeroSpawnSector ? 2 : rng.chance(0.55) ? 2 : 1;

  const emitted: ElasticBumperSpec[] = [];
  const placed: Array<readonly [number, number]> = [];
  const prefix = `s_${ctx.sx}_${ctx.sz}`;

  for (let i = 0; i < targetCount; i++) {
    let site: ClearGroundedSite | null = null;
    let yaw = 0;

    if (isHeroSpawnSector && i === 0) {
      site = tryPickHeroSpawnBumperSite(ctx);
      if (site) {
        // Angle diagonally toward the spawn road corridor so players see & can slam it immediately
        yaw = site.x >= ctx.originX ? -0.58 : 0.58;
      }
    }
    if (!site) {
      site = findClearGroundedSite(ctx, rng, 12, 15, 5.4, placed, 48);
      if (!site) continue;
      yaw = rng.range(-Math.PI, Math.PI);
    }

    placed.push([site.x, site.z]);

    const width = 10.6 + rng.range(0, 1.4);
    const height = 7.2 + rng.range(0, 0.8);
    const thickness = 2.2;
    const baseY = site.minY + (site.maxY - site.minY) * 0.35;
    const position: [number, number, number] = [site.x, baseY, site.z];
    const rotation: [number, number, number] = [0, yaw, 0];
    const geometry = buildElasticBumperGeometry(width, height, thickness);
    const bounds = computeTransformedGeometryBounds(geometry, position, rotation);

    // Local +Z normal rotated around Y by yaw -> (sin(yaw), 0, cos(yaw))
    const nx = Math.sin(yaw);
    const nz = Math.cos(yaw);
    const id = `${prefix}_elastic_bumper_${i}`;

    const spec: ElasticBumperSpec = {
      meta: {
        id,
        center: [site.x, baseY + height * 0.5, site.z],
        normal: [nx, 0, nz],
        halfWidth: width * 0.5,
        height,
        yaw,
        sx: ctx.sx,
        sz: ctx.sz,
      },
      geometry,
      position,
      rotation,
      bounds,
    };
    ctx.addElasticBumper(spec);
    emitted.push(spec);
  }

  return emitted;
}



