import * as THREE from 'three';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/shaderRegistry.ts';
import type { ReadonlyVec3 } from './entityMotion.ts';
import {
  GRID_PERIMETER_BARRIER_EXTENT,
  PERIMETER_BARRIER_PROXIMITY_RADIUS,
} from './gridGeography.ts';
import { evalBaseTerrainHeight } from './terrainBase.ts';

export type PerimeterBarrierSide = 'north' | 'south' | 'east' | 'west';

export const PERIMETER_BARRIER_SIDES: readonly PerimeterBarrierSide[] = Object.freeze([
  'north',
  'south',
  'east',
  'west',
]);

/** Exact barrier plane coordinate (`±1600m`), unified 1:1 with `GRID_HALF_EXTENT`. */
export const PERIMETER_BARRIER_EXTENT = GRID_PERIMETER_BARRIER_EXTENT;

/** Bottom vertical bound (`-28m`), sealing below the deepest canyon valley floors. */
export const PERIMETER_BARRIER_MIN_Y = -28;

/** Top vertical bound (`+192m`), towering above Delta-Wing flight ceiling (`150m`). */
export const PERIMETER_BARRIER_MAX_Y = 192;

/** Bay span (`80m`), matching 2 Rim Beacon bays per `160m` world sector. */
export const PERIMETER_BARRIER_BAY_SPAN = 80;

/** Distance (`1040m`) beyond which a perimeter wall smoothly dissolves into horizon fog. */
export const PERIMETER_BARRIER_FADE_FAR = 1040;

/** Distance (`280m`) at which a perimeter wall reaches full nominal approach brightness. */
export const PERIMETER_BARRIER_FADE_NEAR = 280;

/** Distance (`140m`) where the localized high-voltage proximity deflection field activates. */
export const PERIMETER_BARRIER_SURGE_RADIUS = PERIMETER_BARRIER_PROXIMITY_RADIUS;

/** Distance (`6m`) where the proximity surge reaches maximum `1.0` intensity. */
export const PERIMETER_BARRIER_SURGE_PEAK_DIST = 6;

const CURTAIN_TIER_BOUNDS: readonly number[] = Object.freeze([
  PERIMETER_BARRIER_MIN_Y,
  8,
  32,
  68,
  124,
  PERIMETER_BARRIER_MAX_Y,
]);

const HORIZONTAL_RAIL_SPECS: ReadonlyArray<{ readonly y: number; readonly halfHeight: number }> =
  Object.freeze([
    { y: 6.0, halfHeight: 0.28 },
    { y: 18.0, halfHeight: 0.28 },
    { y: 32.0, halfHeight: 0.36 },
    { y: 56.0, halfHeight: 0.36 },
    { y: 92.0, halfHeight: 0.4 },
    { y: 136.0, halfHeight: 0.44 },
    { y: 190.5, halfHeight: 0.68 },
  ]);

const HARDWARE_OBSIDIAN_CRIMSON = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: [1.0, 0.16, 0.36],
  circuitDensity: 0.55,
  emissiveStrength: 2.05,
  roughness: 0.14,
  edgeWidth: 1.45,
});

const HARDWARE_CROWN_WHITE = createSurfaceStyle({
  baseColor: [0.84, 0.9, 0.96],
  glowColor: PALETTE_GLOW.iceWhite,
  circuitDensity: 0.5,
  emissiveStrength: 2.45,
  roughness: 0.08,
  edgeWidth: 1.55,
});

const QUADRANT_COUPLER_GLOW: Readonly<Record<'NW' | 'NE' | 'SW' | 'SE', RgbTuple>> = Object.freeze({
  NW: PALETTE_GLOW.cyan, // Weavers
  NE: PALETTE_GLOW.violet, // Architects
  SW: PALETTE_GLOW.hotOrange, // Reclaimers
  SE: PALETTE_GLOW.gold, // Archivists
});

function createQuadrantAccentStyle(quadrant: 'NW' | 'NE' | 'SW' | 'SE'): SurfaceStyle {
  return createSurfaceStyle({
    baseColor: PALETTE_BASE.slate,
    glowColor: QUADRANT_COUPLER_GLOW[quadrant],
    circuitDensity: 0.6,
    emissiveStrength: 2.15,
    roughness: 0.15,
    edgeWidth: 1.45,
  });
}

const QUADRANT_ACCENT_STYLES: Readonly<Record<'NW' | 'NE' | 'SW' | 'SE', SurfaceStyle>> =
  Object.freeze({
    NW: createQuadrantAccentStyle('NW'),
    NE: createQuadrantAccentStyle('NE'),
    SW: createQuadrantAccentStyle('SW'),
    SE: createQuadrantAccentStyle('SE'),
  });

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-8) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

/**
 * Smooth proximity surge factor in `[0..1]` ramping from `0` at `>= 140m` up to `1` at `<= 6m`.
 */
export function computeBarrierProximityFactor(distanceToWall: number): number {
  if (!Number.isFinite(distanceToWall) || distanceToWall >= PERIMETER_BARRIER_SURGE_RADIUS) {
    return 0;
  }
  if (distanceToWall <= PERIMETER_BARRIER_SURGE_PEAK_DIST) {
    return 1;
  }
  return smoothstep01(
    PERIMETER_BARRIER_SURGE_RADIUS,
    PERIMETER_BARRIER_SURGE_PEAK_DIST,
    distanceToWall,
  );
}

/**
 * Smooth far-distance visibility envelope in `[0..1]`:
 * - `0` beyond `1040m` (keeps central Nexus & Home Sanctuary horizons clean)
 * - Strongly visible at `500m+` (`~0.76` at `500m`)
 * - Full `1.0` inside `280m`.
 */
export function computeBarrierDistanceVisibility(distanceToWall: number): number {
  if (!Number.isFinite(distanceToWall) || distanceToWall >= PERIMETER_BARRIER_FADE_FAR) {
    return 0;
  }
  if (distanceToWall <= PERIMETER_BARRIER_FADE_NEAR) {
    return 1;
  }
  return smoothstep01(PERIMETER_BARRIER_FADE_FAR, PERIMETER_BARRIER_FADE_NEAR, distanceToWall);
}

/** Returns perpendicular distance (meters) from `(x, z)` to a specific perimeter barrier side. */
export function getDistanceToPerimeterSide(
  side: PerimeterBarrierSide,
  x: number,
  z: number,
  extent: number = PERIMETER_BARRIER_EXTENT,
): number {
  const e = extent;
  switch (side) {
    case 'north':
      return Math.abs(z + e);
    case 'south':
      return Math.abs(e - z);
    case 'east':
      return Math.abs(e - x);
    case 'west':
      return Math.abs(x + e);
  }
}

interface RibbonBufferAccumulator {
  positions: number[];
  normals: number[];
  uvs: number[];
}

interface WallPlaneBasis {
  readonly side: PerimeterBarrierSide;
  readonly inwardNormal: Vec3;
  mapPoint(along: number, y: number, inwardOffset: number): [number, number, number];
}

function getWallPlaneBasis(
  side: PerimeterBarrierSide,
  extent: number = PERIMETER_BARRIER_EXTENT,
): WallPlaneBasis {
  const e = extent;
  switch (side) {
    case 'north':
      return {
        side,
        inwardNormal: [0, 0, 1],
        mapPoint: (along, y, inward) => [along, y, -e + inward],
      };
    case 'south':
      return {
        side,
        inwardNormal: [0, 0, -1],
        mapPoint: (along, y, inward) => [-along, y, e - inward],
      };
    case 'east':
      return {
        side,
        inwardNormal: [-1, 0, 0],
        mapPoint: (along, y, inward) => [e - inward, y, along],
      };
    case 'west':
      return {
        side,
        inwardNormal: [1, 0, 0],
        mapPoint: (along, y, inward) => [-e + inward, y, -along],
      };
  }
}

function pushRibbonQuad(
  acc: RibbonBufferAccumulator,
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  p3: readonly [number, number, number],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  normal: Vec3,
): void {
  const nx = normal[0];
  const ny = normal[1];
  const nz = normal[2];
  // Triangle 1: p0, p1, p2
  acc.positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  acc.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uvs.push(u0, v0, u1, v0, u1, v1);
  // Triangle 2: p0, p2, p3
  acc.positions.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  acc.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uvs.push(u0, v0, u1, v1, u0, v1);
}

function pushWallBeamQuad(
  acc: RibbonBufferAccumulator,
  basis: WallPlaneBasis,
  a0: number,
  y0: number,
  a1: number,
  y1: number,
  halfWidth: number,
  inwardOffset: number,
  u0 = 0,
  u1 = 1,
): void {
  const da = a1 - a0;
  const dy = y1 - y0;
  const len = Math.hypot(da, dy);
  if (len < 1e-4) return;
  const pa = (-dy / len) * halfWidth;
  const py = (da / len) * halfWidth;

  const p0 = basis.mapPoint(a0 - pa, y0 - py, inwardOffset);
  const p1 = basis.mapPoint(a1 - pa, y1 - py, inwardOffset);
  const p2 = basis.mapPoint(a1 + pa, y1 + py, inwardOffset);
  const p3 = basis.mapPoint(a0 + pa, y0 + py, inwardOffset);
  pushRibbonQuad(acc, p0, p1, p2, p3, u0, 0, u1, 1, basis.inwardNormal);
}

function finalizeRibbonGeometry(acc: RibbonBufferAccumulator): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(acc.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uvs, 2));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds the 5-tier continuous translucent containment curtain geometry for one perimeter side
 * (`±extent` exact plane, `-28m..+maxY` elevation, `mode: 'ribbon'`).
 */
export function buildPerimeterSideCurtainGeometry(
  side: PerimeterBarrierSide,
  extent: number = PERIMETER_BARRIER_EXTENT,
  maxY: number = PERIMETER_BARRIER_MAX_Y,
): THREE.BufferGeometry {
  const basis = getWallPlaneBasis(side, extent);
  const acc: RibbonBufferAccumulator = { positions: [], normals: [], uvs: [] };
  const e = extent;
  const baySpan = e <= 400 ? 60 : PERIMETER_BARRIER_BAY_SPAN;
  const bays = Math.max(4, Math.round((e * 2) / baySpan));
  const actualSpan = (e * 2) / bays;

  const tierBounds =
    maxY >= PERIMETER_BARRIER_MAX_Y - 1
      ? CURTAIN_TIER_BOUNDS
      : [PERIMETER_BARRIER_MIN_Y, 8, Math.min(34, maxY * 0.55), maxY];

  for (let t = 0; t < tierBounds.length - 1; t++) {
    const yBot = tierBounds[t]!;
    const yTop = tierBounds[t + 1]!;
    if (yTop <= yBot + 0.5) continue;
    for (let b = 0; b < bays; b++) {
      const a0 = -e + b * actualSpan;
      const a1 = a0 + actualSpan;
      // U >= 1.0 eliminates tail fade dropoff while driving smooth scrolling harmonic shimmer waves
      const u0 = 1.0 + (a0 + e) / 48.0;
      const u1 = 1.0 + (a1 + e) / 48.0;
      const p0 = basis.mapPoint(a0, yBot, 0);
      const p1 = basis.mapPoint(a1, yBot, 0);
      const p2 = basis.mapPoint(a1, yTop, 0);
      const p3 = basis.mapPoint(a0, yTop, 0);
      pushRibbonQuad(acc, p0, p1, p2, p3, u0, 0, u1, 1, basis.inwardNormal);
    }
  }

  return finalizeRibbonGeometry(acc);
}

/**
 * Builds the structured high-voltage laser rails, eye-level warning chevron lattice,
 * monumental sky diamond cross-braces, and vertical energy columns for one side
 * (`±(extent - 0.22)` inward offset, `mode: 'bolt'`).
 */
export function buildPerimeterSideLatticeGeometry(
  side: PerimeterBarrierSide,
  extent: number = PERIMETER_BARRIER_EXTENT,
  maxY: number = PERIMETER_BARRIER_MAX_Y,
): THREE.BufferGeometry {
  const basis = getWallPlaneBasis(side, extent);
  const acc: RibbonBufferAccumulator = { positions: [], normals: [], uvs: [] };
  const e = extent;
  const inward = 0.22;
  const baySpan = e <= 400 ? 60 : PERIMETER_BARRIER_BAY_SPAN;
  const bays = Math.max(4, Math.round((e * 2) / baySpan));
  const actualSpan = (e * 2) / bays;
  const topY = Math.max(36, maxY);

  // 1. Horizontal laser containment rails across elevation tiers up to topY
  for (let b = 0; b < bays; b++) {
    const a0 = -e + b * actualSpan;
    const a1 = a0 + actualSpan;
    for (let r = 0; r < HORIZONTAL_RAIL_SPECS.length; r++) {
      const rail = HORIZONTAL_RAIL_SPECS[r]!;
      if (rail.y > topY - 1.5) continue;
      pushWallBeamQuad(acc, basis, a0, rail.y, a1, rail.y, rail.halfHeight, inward, 0, 1);
    }
    // Crown rail flush at the top containment edge
    if (topY < PERIMETER_BARRIER_MAX_Y - 1) {
      pushWallBeamQuad(acc, basis, a0, topY - 0.5, a1, topY - 0.5, 0.58, inward, 0, 1);
    }
  }

  // 2. Crisp eye-level diamond warning chevron lattice (`y = 2..32m`, clean 40m diamond cells)
  const lowerStep = e <= 400 ? 30 : 40;
  const lowerCells = Math.max(4, Math.round((e * 2) / lowerStep));
  const actualLowerStep = (e * 2) / lowerCells;
  for (let c = 0; c < lowerCells; c++) {
    const a0 = -e + c * actualLowerStep;
    const a1 = a0 + actualLowerStep;
    pushWallBeamQuad(acc, basis, a0, 2, a1, 32, 0.24, inward, 0, 1);
    pushWallBeamQuad(acc, basis, a0, 32, a1, 2, 0.24, inward, 0, 1);
  }

  // 3. Sweeping monumental mid & sky diamond lattice cross-beams
  const upperBands: ReadonlyArray<readonly [number, number, number]> =
    topY >= PERIMETER_BARRIER_MAX_Y - 1
      ? [
          [32, 92, 0.34],
          [92, 190, 0.42],
        ]
      : [[32, Math.max(40, topY - 1), 0.36]];
  for (let b = 0; b < bays; b++) {
    const a0 = -e + b * actualSpan;
    const a1 = a0 + actualSpan;
    for (let u = 0; u < upperBands.length; u++) {
      const [y0, y1, hw] = upperBands[u]!;
      pushWallBeamQuad(acc, basis, a0, y0, a1, y1, hw, inward, 0, 1);
      pushWallBeamQuad(acc, basis, a0, y1, a1, y0, hw, inward, 0, 1);
    }
  }

  // 4. Crisp vertical emitter phase columns aligned across bays + corners
  for (let b = 0; b < bays; b++) {
    const along = -e + (b + 0.5) * actualSpan;
    pushWallBeamQuad(
      acc,
      basis,
      along,
      PERIMETER_BARRIER_MIN_Y + 2,
      along,
      topY - 1,
      0.44,
      inward,
      0,
      1,
    );
  }
  pushWallBeamQuad(
    acc,
    basis,
    -e + 2,
    PERIMETER_BARRIER_MIN_Y + 2,
    -e + 2,
    topY - 1,
    0.72,
    inward,
    0,
    1,
  );
  pushWallBeamQuad(
    acc,
    basis,
    e - 2,
    PERIMETER_BARRIER_MIN_Y + 2,
    e - 2,
    topY - 1,
    0.72,
    inward,
    0,
    1,
  );

  return finalizeRibbonGeometry(acc);
}

/**
 * Computes the single canonical world elevation (`Y`, meters) for a competitive arena's overhead
 * energy ceiling so that BOTH visual ceiling plane and physical flyer cap align 1:1 across hilly
 * terrain (never letting a flyer rise above the visible glowing ceiling plane).
 */
export function computeArenaCeilingWorldY(
  halfExtent: number,
  ceilingAgl: number,
  seed: number,
  sampleGroundY?: (x: number, z: number) => number,
): number {
  const safeHalf = Math.max(80, Math.min(PERIMETER_BARRIER_EXTENT, halfExtent));
  const safeAgl = Math.max(30, ceilingAgl);
  const sampleAt = (x: number, z: number): number => {
    if (sampleGroundY) {
      const h = sampleGroundY(x, z);
      if (Number.isFinite(h)) return h;
    }
    return evalBaseTerrainHeight(x, z, seed);
  };
  const centerY = sampleAt(0, 0);
  const span = Math.max(40, safeHalf - 20);
  const steps = 6;
  let maxGroundY = centerY;
  for (let ix = 0; ix <= steps; ix++) {
    const x = -span + (ix / steps) * span * 2;
    for (let iz = 0; iz <= steps; iz++) {
      const z = -span + (iz / steps) * span * 2;
      const gy = sampleAt(x, z);
      if (gy > maxGroundY) maxGroundY = gy;
    }
  }
  const minCeiling = centerY + safeAgl;
  const terrainCleared = Math.min(maxGroundY + 50, minCeiling + 42);
  return Math.max(40, Math.round(Math.max(minCeiling, terrainCleared) * 10) / 10);
}

/**
 * Builds a crisp, high-contrast ruby-crimson & white-hot overhead containment lattice grid spanning
 * `[-extent, +extent]` on X and Z at world altitude `ceilingY` (`mode: 'bolt'` on `tronRibbonEffect`),
 * engineered to stay unmistakably legible against both dark night AND bright daylight skies.
 */
export function buildOverheadArenaCeilingGeometry(
  extent: number,
  ceilingY: number,
): THREE.BufferGeometry {
  const acc: RibbonBufferAccumulator = { positions: [], normals: [], uvs: [] };
  const e = Math.max(60, extent);
  const y = ceilingY;
  const downNormal: Vec3 = [0, -1, 0];

  const pushHorizBeam = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    halfWidth: number,
  ): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    pushRibbonQuad(
      acc,
      [x0 - px, y, z0 - pz],
      [x1 - px, y, z1 - pz],
      [x1 + px, y, z1 + pz],
      [x0 + px, y, z0 + pz],
      0,
      0,
      1,
      1,
      downNormal,
    );
  };

  // Bold outer perimeter frame crown beams
  pushHorizBeam(-e, -e, e, -e, 1.45);
  pushHorizBeam(-e, e, e, e, 1.45);
  pushHorizBeam(-e, -e, -e, e, 1.45);
  pushHorizBeam(e, -e, e, e, 1.45);

  // Crisp geometric lattice grid lines spaced cleanly by arena scale + diamond intersection nodes
  const divisions = e <= 350 ? 10 : e <= 700 ? 12 : 16;
  const step = (e * 2) / divisions;
  const majorCoords: number[] = [];
  for (let i = 1; i < divisions; i++) {
    const coord = -e + i * step;
    const isMajor = i === divisions / 2 || i % 2 === 0;
    const hw = isMajor ? 0.68 : 0.36;
    pushHorizBeam(-e, coord, e, coord, hw);
    pushHorizBeam(coord, -e, coord, e, hw);
    if (isMajor) majorCoords.push(coord);
  }

  // Crisp white-hot intersection diamond nodes at major grid crossings for high daylight readability
  const nodeR = Math.min(7.5, step * 0.11);
  for (let ix = 0; ix < majorCoords.length; ix++) {
    const nx = majorCoords[ix]!;
    for (let iz = 0; iz < majorCoords.length; iz++) {
      const nz = majorCoords[iz]!;
      pushHorizBeam(nx - nodeR, nz, nx, nz - nodeR, 0.36);
      pushHorizBeam(nx, nz - nodeR, nx + nodeR, nz, 0.36);
      pushHorizBeam(nx + nodeR, nz, nx, nz + nodeR, 0.36);
      pushHorizBeam(nx, nz + nodeR, nx - nodeR, nz, 0.36);
    }
  }

  // Sweeping corner-to-corner X diagonal containment tension ribs
  pushHorizBeam(-e, -e, e, e, 0.54);
  pushHorizBeam(-e, e, e, -e, 0.54);

  return finalizeRibbonGeometry(acc);
}

/**
 * Builds a localized high-voltage concentric hexagonal deflection shield ripple in local XY plane
 * (`z = 0`, facing `+Z`) that glides along the nearest barrier wall abreast of the player.
 */
export function buildProximityDeflectionLatticeGeometry(): THREE.BufferGeometry {
  const acc: RibbonBufferAccumulator = { positions: [], normals: [], uvs: [] };
  const normal: Vec3 = [0, 0, 1];

  const emitLocalBeam = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidth: number,
  ): void => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const px = (-dy / len) * halfWidth;
    const py = (dx / len) * halfWidth;
    pushRibbonQuad(
      acc,
      [x0 - px, y0 - py, 0],
      [x1 - px, y1 - py, 0],
      [x1 + px, y1 + py, 0],
      [x0 + px, y0 + py, 0],
      0,
      0,
      1,
      1,
      normal,
    );
  };

  // 3 crisp concentric hexagonal shield deflection rings (clean silhouette, zero glare spaghetti)
  const rings: ReadonlyArray<readonly [number, number, number]> = [
    [10, 8, 0.3],
    [22, 16, 0.34],
    [38, 26, 0.38],
  ];
  for (let i = 0; i < rings.length; i++) {
    const [rx, ry, hw] = rings[i]!;
    const cx = rx * 0.52;
    const pts: ReadonlyArray<readonly [number, number]> = [
      [-rx, 0],
      [-cx, ry],
      [cx, ry],
      [rx, 0],
      [cx, -ry],
      [-cx, -ry],
    ];
    for (let p = 0; p < pts.length; p++) {
      const a = pts[p]!;
      const b = pts[(p + 1) % pts.length]!;
      emitLocalBeam(a[0], a[1], b[0], b[1], hw);
    }
  }

  // Crisp flanking directional warning chevrons (`<<` / `>>`) framing the outer hexagon
  for (const sign of [-1, 1] as const) {
    for (const offset of [44, 54]) {
      const tipX = sign * offset;
      const tailX = sign * (offset + 8);
      emitLocalBeam(tipX, 0, tailX, 10, 0.32);
      emitLocalBeam(tipX, 0, tailX, -10, 0.32);
    }
  }

  return finalizeRibbonGeometry(acc);
}

/** Builds a tight, jewel-like localized repulsion-core diamond quad in local XY plane (`mode: 'mote'`). */
export function buildProximityCoreQuadGeometry(): THREE.BufferGeometry {
  const acc: RibbonBufferAccumulator = { positions: [], normals: [], uvs: [] };
  const s = 5.5;
  pushRibbonQuad(acc, [-s, -s, 0], [s, -s, 0], [s, s, 0], [-s, s, 0], 0, 0, 1, 1, [0, 0, 1]);
  return finalizeRibbonGeometry(acc);
}

function resolveCornerQuadrant(sx: -1 | 1, sz: -1 | 1): 'NW' | 'NE' | 'SW' | 'SE' {
  if (sx < 0) return sz < 0 ? 'NW' : 'SW';
  return sz < 0 ? 'NE' : 'SE';
}

function resolveEdgeQuadrant(x: number, z: number): 'NW' | 'NE' | 'SW' | 'SE' {
  return resolveCornerQuadrant(x < 0 ? -1 : 1, z < 0 ? -1 : 1);
}

/**
 * Builds the single batched `tronVectorSurface` architectural hardware mesh along all 4 perimeter
 * edges:
 * - 4 monumental Corner Containment Bastion Spires at `(±1600, ±1600)` rising to `+194m`
 * - Continuous terrain-hugging armored obsidian-crimson Emitter Conduit Sill along `±1600m`
 * - Elevated cross-conduit girders linking consecutive Rim Beacons (`80m` bays) + faction couplers
 */
export function buildPerimeterHardwareGeometry(seed: number): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const e = PERIMETER_BARRIER_EXTENT;

  // 1. 4 Monumental Corner Containment Bastion Spires at (±1600, ±1600)
  const cornerSigns: ReadonlyArray<readonly [-1 | 1, -1 | 1]> = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (let i = 0; i < cornerSigns.length; i++) {
    const [sx, sz] = cornerSigns[i]!;
    const cx = sx * e;
    const cz = sz * e;
    const quadrant = resolveCornerQuadrant(sx, sz);
    const factionStyle = QUADRANT_ACCENT_STYLES[quadrant];
    const groundY = evalBaseTerrainHeight(cx, cz, seed);
    const baseY = Math.min(groundY - 8, PERIMETER_BARRIER_MIN_Y + 4);
    const midDeckY = Math.max(groundY + 34, 42);
    const crownY = PERIMETER_BARRIER_MAX_Y;

    // Lower armored tapered bastion plinth
    builder.addTaperedPrism({
      baseCenter: [cx, baseY, cz],
      height: midDeckY - baseY,
      bottomRadius: 15.5,
      topRadius: 7.4,
      sides: 4,
      phaseAngle: Math.PI / 4,
      style: HARDWARE_OBSIDIAN_CRIMSON,
      capStyle: HARDWARE_CROWN_WHITE,
    });

    // Quadrant-accented faction containment coupler collar
    builder.addBox({
      center: [cx, midDeckY + 3.2, cz],
      size: [14.4, 6.4, 14.4],
      rotation: [0, Math.PI / 4, 0],
      style: factionStyle,
    });

    // Soaring upper containment spire shaft reaching the +192m energy crown
    const upperHeight = Math.max(24, crownY - (midDeckY + 6.4));
    builder.addTaperedPrism({
      baseCenter: [cx, midDeckY + 6.4, cz],
      height: upperHeight,
      bottomRadius: 5.6,
      topRadius: 2.6,
      sides: 4,
      phaseAngle: Math.PI / 4,
      style: HARDWARE_OBSIDIAN_CRIMSON,
      capStyle: HARDWARE_CROWN_WHITE,
    });

    // Blazing HDR ice-white beacon apex diamond
    builder.addPolyhedron({
      center: [cx, crownY + 4.5, cz],
      radius: 5.8,
      kind: 'octahedron',
      scale: [1, 1.45, 1],
      style: HARDWARE_CROWN_WHITE,
    });
  }

  // 2. Continuous grounded Emitter Conduit Sill + elevated Beacon Cross-Rails on all 4 sides
  const baySpan = PERIMETER_BARRIER_BAY_SPAN;
  const bays = Math.round((e * 2) / baySpan);
  for (let s = 0; s < PERIMETER_BARRIER_SIDES.length; s++) {
    const side = PERIMETER_BARRIER_SIDES[s]!;
    const isNS = side === 'north' || side === 'south';
    const fixedCoord = side === 'north' || side === 'west' ? -e : e;

    for (let b = 0; b < bays; b++) {
      const midAlong = -e + (b + 0.5) * baySpan;
      const wx = isNS ? midAlong : fixedCoord;
      const wz = isNS ? fixedCoord : midAlong;
      const groundY = evalBaseTerrainHeight(wx, wz, seed);
      const sillHeight = 7.2;
      const sillCenterY = groundY - 1.4;
      const railY = groundY + 26.8;
      const bayLen = baySpan - 0.8;

      // Grounded beveled obsidian-crimson emitter conduit sill (flush on ±1600m)
      builder.addBox({
        center: [wx, sillCenterY, wz],
        size: isNS ? [bayLen, sillHeight, 2.8] : [2.8, sillHeight, bayLen],
        style: HARDWARE_OBSIDIAN_CRIMSON,
      });

      // Elevated armored emitter girder tying Rim Beacons into a unified containment frame
      builder.addBox({
        center: [wx, railY, wz],
        size: isNS ? [bayLen, 1.35, 1.35] : [1.35, 1.35, bayLen],
        style: HARDWARE_OBSIDIAN_CRIMSON,
      });

      // Mid-bay faction-trimmed emitter fin anchor (gives quadrant context right along the sill)
      const qStyle = QUADRANT_ACCENT_STYLES[resolveEdgeQuadrant(wx, wz)];
      builder.addBox({
        center: [wx, groundY + 3.8, wz],
        size: isNS ? [3.4, 4.4, 3.6] : [3.6, 4.4, 3.4],
        style: qStyle,
      });
    }
  }

  return builder.toBufferGeometry();
}

export interface PerimeterBarrierSystemOptions {
  /** Shared canonical `tronVectorSurface` material from `RendererPipeline`. */
  readonly surfaceMaterial: THREE.ShaderMaterial;
  /** Initial procedural world seed for terrain-hugging hardware elevation. */
  readonly seed: number;
  /** Callback registering every created canonical `tronRibbonEffect` material BEFORE `pipeline.prewarm()`. */
  readonly onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

export interface PerimeterBarrierState {
  nearestSide: PerimeterBarrierSide;
  nearestDistance: number;
  proximity: number;
  visibleSides: number;
  totalTriangles: number;
  extent: number;
  minY: number;
  maxY: number;
  overheadCeilingAgl: number | null;
  overheadCeilingWorldY: number | null;
  overheadCeilingVisible: boolean;
}

interface SideRenderHandles {
  readonly side: PerimeterBarrierSide;
  readonly group: THREE.Group;
  readonly curtainMesh: THREE.Mesh;
  readonly latticeMesh: THREE.Mesh;
  readonly curtainMat: THREE.ShaderMaterial;
  readonly latticeMat: THREE.ShaderMaterial;
}

function countGeometryTriangles(geom: THREE.BufferGeometry): number {
  const index = geom.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geom.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

/**
 * Unmistakable multi-layered Tron Grid World & Competitive Arena Perimeter Energy Barrier mounted
 * along all 4 sides (`±1600m` open world or dynamic `±300m / ±600m / ±1200m` competitive arenas)
 * plus a pre-allocated high-contrast ruby-crimson Overhead Energy Ceiling (`~65m` AGL) using strictly
 * canonical `tronRibbonEffect` + `tronVectorSurface` shaders (0 new shaders, 0 runtime compiles).
 */
export class PerimeterBarrierSystem {
  readonly group = new THREE.Group();

  private readonly hardwareMesh: THREE.Mesh;
  private readonly sides: readonly SideRenderHandles[];
  private readonly proximityGroup = new THREE.Group();
  private readonly proximityLatticeMesh: THREE.Mesh;
  private readonly proximityCoreMesh: THREE.Mesh;
  private readonly proximityLatticeMat: THREE.ShaderMaterial;
  private readonly proximityCoreMat: THREE.ShaderMaterial;
  private readonly overheadCeilingMesh: THREE.Mesh;
  private readonly overheadCeilingMat: THREE.ShaderMaterial;
  private readonly createdMaterials: THREE.ShaderMaterial[] = [];
  private seed: number;
  private activeExtent: number = PERIMETER_BARRIER_EXTENT;
  private activeOverheadCeilingAgl: number | null = null;
  private activeCeilingWorldY: number = PERIMETER_BARRIER_MAX_Y;
  private totalTriangles = 0;

  private readonly state: PerimeterBarrierState = {
    nearestSide: 'north',
    nearestDistance: PERIMETER_BARRIER_EXTENT,
    proximity: 0,
    visibleSides: 4,
    totalTriangles: 0,
    extent: PERIMETER_BARRIER_EXTENT,
    minY: PERIMETER_BARRIER_MIN_Y,
    maxY: PERIMETER_BARRIER_MAX_Y,
    overheadCeilingAgl: null,
    overheadCeilingWorldY: null,
    overheadCeilingVisible: false,
  };

  constructor(options: PerimeterBarrierSystemOptions) {
    this.seed = options.seed;
    this.group.name = 'GridPerimeterEnergyBarrier';

    // Layer D — Architectural Emitter Hardware & 4 Corner Bastion Spires (1 batched draw call)
    const hardwareGeom = buildPerimeterHardwareGeometry(this.seed);
    this.hardwareMesh = new THREE.Mesh(hardwareGeom, options.surfaceMaterial);
    this.hardwareMesh.name = 'PerimeterBarrierHardware';
    this.hardwareMesh.frustumCulled = false;
    this.group.add(this.hardwareMesh);

    // Layers A & B — Per-side Translucent Containment Curtain + Structured Laser Chevron Lattice
    const sideList: SideRenderHandles[] = [];
    for (let i = 0; i < PERIMETER_BARRIER_SIDES.length; i++) {
      const side = PERIMETER_BARRIER_SIDES[i]!;
      const sideGroup = new THREE.Group();
      sideGroup.name = `PerimeterBarrierSide_${side}`;

      const curtainGeom = buildPerimeterSideCurtainGeometry(side);
      const curtainMat = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0xe61248,
        coreColor: 0xffd6e6,
        intensity: 0.92,
        opacity: 0.16,
        pulseSpeed: 0.75,
        tailFade: 0.05,
        additive: true,
      });
      this.createdMaterials.push(curtainMat);
      options.onMaterialCreated?.(curtainMat);

      const curtainMesh = new THREE.Mesh(curtainGeom, curtainMat);
      curtainMesh.name = `PerimeterCurtain_${side}`;
      curtainMesh.frustumCulled = false;
      curtainMesh.renderOrder = 3;
      sideGroup.add(curtainMesh);

      const latticeGeom = buildPerimeterSideLatticeGeometry(side);
      const latticeMat = createRibbonEffectMaterial({
        mode: 'bolt',
        color: 0xff1e56,
        coreColor: 0xfff5fa,
        intensity: 1.28,
        opacity: 0.62,
        pulseSpeed: 1.3,
        tailFade: 0.1,
        additive: true,
      });
      this.createdMaterials.push(latticeMat);
      options.onMaterialCreated?.(latticeMat);

      const latticeMesh = new THREE.Mesh(latticeGeom, latticeMat);
      latticeMesh.name = `PerimeterLattice_${side}`;
      latticeMesh.frustumCulled = false;
      latticeMesh.renderOrder = 4;
      sideGroup.add(latticeMesh);

      this.group.add(sideGroup);
      sideList.push({
        side,
        group: sideGroup,
        curtainMesh,
        latticeMesh,
        curtainMat,
        latticeMat,
      });
    }
    this.sides = sideList;

    // Layer C — Localized Dynamic Proximity Deflection Lattice & Repulsion Core
    this.proximityGroup.name = 'PerimeterProximityDeflection';
    const proxLatticeGeom = buildProximityDeflectionLatticeGeometry();
    this.proximityLatticeMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xff2b66,
      coreColor: 0xffffff,
      intensity: 1.65,
      opacity: 0.72,
      pulseSpeed: 2.2,
      tailFade: 0.1,
      additive: true,
    });
    this.createdMaterials.push(this.proximityLatticeMat);
    options.onMaterialCreated?.(this.proximityLatticeMat);

    this.proximityLatticeMesh = new THREE.Mesh(proxLatticeGeom, this.proximityLatticeMat);
    this.proximityLatticeMesh.name = 'PerimeterProximityLattice';
    this.proximityLatticeMesh.frustumCulled = false;
    this.proximityLatticeMesh.renderOrder = 5;
    this.proximityGroup.add(this.proximityLatticeMesh);

    const proxCoreGeom = buildProximityCoreQuadGeometry();
    this.proximityCoreMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0xff2466,
      coreColor: 0xffffff,
      intensity: 1.55,
      opacity: 0.55,
      pulseSpeed: 2.4,
      tailFade: 0.1,
      additive: true,
    });
    this.createdMaterials.push(this.proximityCoreMat);
    options.onMaterialCreated?.(this.proximityCoreMat);

    this.proximityCoreMesh = new THREE.Mesh(proxCoreGeom, this.proximityCoreMat);
    this.proximityCoreMesh.name = 'PerimeterProximityCore';
    this.proximityCoreMesh.frustumCulled = false;
    this.proximityCoreMesh.renderOrder = 6;
    this.proximityGroup.add(this.proximityCoreMesh);

    // Layer E — Pre-allocated Overhead Competitive Arena Energy Ceiling Lattice (0 runtime compiles)
    // Uses NormalBlending (additive: false) so crimson-magenta borders & white-hot cores stay
    // unmistakably legible against BOTH dark night AND bright daytime skies without bloom glare.
    const ceilingGeom = buildOverheadArenaCeilingGeometry(600, 71);
    this.overheadCeilingMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xe6124e,
      coreColor: 0xffffff,
      intensity: 1.42,
      opacity: 0.56,
      pulseSpeed: 1.15,
      tailFade: 0.06,
      additive: false,
    });
    this.createdMaterials.push(this.overheadCeilingMat);
    options.onMaterialCreated?.(this.overheadCeilingMat);

    this.overheadCeilingMesh = new THREE.Mesh(ceilingGeom, this.overheadCeilingMat);
    this.overheadCeilingMesh.name = 'ArenaOverheadEnergyCeiling';
    this.overheadCeilingMesh.frustumCulled = false;
    this.overheadCeilingMesh.renderOrder = 4;
    this.overheadCeilingMesh.visible = false;
    this.group.add(this.overheadCeilingMesh);

    // Position proximity group on North border initially so pipeline.prewarm() compiles all shaders upfront
    this.proximityGroup.position.set(0, 18, -PERIMETER_BARRIER_EXTENT + 0.52);
    this.group.add(this.proximityGroup);

    this.recomputeTriangleCount();
  }

  private recomputeTriangleCount(): void {
    let tris = this.hardwareMesh.visible ? countGeometryTriangles(this.hardwareMesh.geometry) : 0;
    for (let i = 0; i < this.sides.length; i++) {
      const s = this.sides[i]!;
      tris += countGeometryTriangles(s.curtainMesh.geometry);
      tris += countGeometryTriangles(s.latticeMesh.geometry);
    }
    tris += countGeometryTriangles(this.proximityLatticeMesh.geometry);
    tris += countGeometryTriangles(this.proximityCoreMesh.geometry);
    if (this.overheadCeilingMesh.visible) {
      tris += countGeometryTriangles(this.overheadCeilingMesh.geometry);
    }
    this.totalTriangles = tris;
    this.state.totalTriangles = tris;
  }

  /** Rebuilds the terrain-hugging hardware sill & corner spires when the world seed changes (0 shader compiles). */
  setSeed(seed: number): void {
    if (seed === this.seed) return;
    this.seed = seed;
    const nextGeom = buildPerimeterHardwareGeometry(seed);
    this.hardwareMesh.geometry.dispose();
    this.hardwareMesh.geometry = nextGeom;
    this.recomputeTriangleCount();
  }

  /**
   * Dynamically resizes the 4-sided glowing Perimeter Energy Barrier (`±300m / ±600m / ±1200m` in
   * competitive arenas, or restores `±1600m` in open-world Grid War / Citadel Assault) and toggles
   * the visible high-contrast Overhead Energy Ceiling lattice synced 1:1 with `explicitCeilingWorldY`.
   * Strictly reuses pre-warmed `tronRibbonEffect` materials (`0` runtime shader compiles).
   */
  setActiveHalfExtent(
    halfExtent: number = PERIMETER_BARRIER_EXTENT,
    overheadCeilingAgl: number | null = null,
    baselineY = 6,
    explicitCeilingWorldY: number | null = null,
  ): void {
    const nextExtent =
      Number.isFinite(halfExtent) && halfExtent > 0
        ? Math.max(120, Math.min(PERIMETER_BARRIER_EXTENT, halfExtent))
        : PERIMETER_BARRIER_EXTENT;
    const nextCeilingAgl =
      overheadCeilingAgl !== null && Number.isFinite(overheadCeilingAgl) && overheadCeilingAgl > 0
        ? overheadCeilingAgl
        : null;
    const nextCeilingY =
      nextCeilingAgl !== null
        ? explicitCeilingWorldY !== null &&
          Number.isFinite(explicitCeilingWorldY) &&
          explicitCeilingWorldY > 0
          ? Math.max(40, explicitCeilingWorldY)
          : Math.max(40, baselineY + nextCeilingAgl)
        : PERIMETER_BARRIER_MAX_Y;

    const changed =
      Math.abs(nextExtent - this.activeExtent) > 0.01 ||
      nextCeilingAgl !== this.activeOverheadCeilingAgl ||
      Math.abs(nextCeilingY - this.activeCeilingWorldY) > 0.5;
    if (!changed) return;

    this.activeExtent = nextExtent;
    this.activeOverheadCeilingAgl = nextCeilingAgl;
    this.activeCeilingWorldY = nextCeilingY;

    const isOpenWorld = nextExtent >= PERIMETER_BARRIER_EXTENT - 0.5 && nextCeilingAgl === null;
    this.hardwareMesh.visible = isOpenWorld;

    const wallMaxY = nextCeilingAgl !== null ? nextCeilingY : PERIMETER_BARRIER_MAX_Y;
    for (let i = 0; i < this.sides.length; i++) {
      const handle = this.sides[i]!;
      const nextCurtain = buildPerimeterSideCurtainGeometry(handle.side, nextExtent, wallMaxY);
      const nextLattice = buildPerimeterSideLatticeGeometry(handle.side, nextExtent, wallMaxY);
      handle.curtainMesh.geometry.dispose();
      handle.latticeMesh.geometry.dispose();
      handle.curtainMesh.geometry = nextCurtain;
      handle.latticeMesh.geometry = nextLattice;
    }

    if (nextCeilingAgl !== null) {
      const nextCeiling = buildOverheadArenaCeilingGeometry(nextExtent, nextCeilingY);
      this.overheadCeilingMesh.geometry.dispose();
      this.overheadCeilingMesh.geometry = nextCeiling;
      this.overheadCeilingMesh.visible = true;
    } else {
      this.overheadCeilingMesh.visible = false;
    }

    this.state.extent = this.activeExtent;
    this.state.maxY = wallMaxY;
    this.state.overheadCeilingAgl = this.activeOverheadCeilingAgl;
    this.state.overheadCeilingWorldY =
      this.activeOverheadCeilingAgl !== null ? this.activeCeilingWorldY : null;
    this.state.overheadCeilingVisible = this.overheadCeilingMesh.visible;
    this.recomputeTriangleCount();
  }

  /**
   * Updates per-side distance visibility, animated energy wave intensity, overhead ceiling clarity,
   * and localized proximity deflection surge directly abreast of `playerPos`. Zero heap allocations.
   */
  update(playerPos: ReadonlyVec3, elapsedSec: number): void {
    const px = playerPos.x;
    const py = playerPos.y;
    const pz = playerPos.z;
    const e = this.activeExtent;
    const isShrunkArena = e < PERIMETER_BARRIER_EXTENT - 1;

    let nearestSide: PerimeterBarrierSide = 'north';
    let nearestDist = Infinity;
    let visibleSides = 0;

    const breathe = 0.95 + 0.05 * Math.sin(elapsedSec * 2.1);

    for (let i = 0; i < this.sides.length; i++) {
      const handle = this.sides[i]!;
      const dist = getDistanceToPerimeterSide(handle.side, px, pz, e);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestSide = handle.side;
      }

      const rawVis = computeBarrierDistanceVisibility(dist);
      const vis = isShrunkArena ? Math.max(0.42, rawVis) : rawVis;
      if (vis <= 0.002) {
        handle.group.visible = false;
        continue;
      }

      handle.group.visible = true;
      visibleSides++;

      const prox = computeBarrierProximityFactor(dist);
      const curtainOpacity = (0.14 + prox * 0.12) * vis;
      const curtainIntensity = (0.88 + prox * 0.34) * breathe;
      const latticeOpacity = (0.58 + prox * 0.24) * vis;
      const latticeIntensity = (1.26 + prox * 0.52) * breathe;
      const latticePulse = 1.25 + prox * 1.9;

      handle.curtainMat.uniforms['uOpacity']!.value = curtainOpacity;
      handle.curtainMat.uniforms['uIntensity']!.value = curtainIntensity;
      handle.curtainMat.uniforms['uPulseSpeed']!.value = 0.75 + prox * 0.95;

      handle.latticeMat.uniforms['uOpacity']!.value = latticeOpacity;
      handle.latticeMat.uniforms['uIntensity']!.value = latticeIntensity;
      handle.latticeMat.uniforms['uPulseSpeed']!.value = latticePulse;
    }

    if (this.overheadCeilingMesh.visible) {
      const ceilDist = Math.max(0, this.activeCeilingWorldY - py);
      const ceilProx = smoothstep01(60, 6, ceilDist);
      this.overheadCeilingMat.uniforms['uOpacity']!.value = 0.48 + ceilProx * 0.38;
      this.overheadCeilingMat.uniforms['uIntensity']!.value = (1.36 + ceilProx * 0.58) * breathe;
      this.overheadCeilingMat.uniforms['uPulseSpeed']!.value = 1.1 + ceilProx * 1.75;
    }

    const nearestProx = computeBarrierProximityFactor(nearestDist);
    if (nearestProx <= 0.002) {
      this.proximityGroup.visible = false;
    } else {
      this.proximityGroup.visible = true;
      const maxProxY = Math.max(18, this.state.maxY - 16);
      const clampedY = Math.max(14, Math.min(maxProxY, py + 11));
      const alongLimit = Math.max(20, e - 68);
      const clampedX = Math.max(-alongLimit, Math.min(alongLimit, px));
      const clampedZ = Math.max(-alongLimit, Math.min(alongLimit, pz));
      const inward = 0.52;

      switch (nearestSide) {
        case 'north':
          this.proximityGroup.position.set(clampedX, clampedY, -e + inward);
          this.proximityGroup.rotation.set(0, 0, 0);
          break;
        case 'south':
          this.proximityGroup.position.set(clampedX, clampedY, e - inward);
          this.proximityGroup.rotation.set(0, Math.PI, 0);
          break;
        case 'east':
          this.proximityGroup.position.set(e - inward, clampedY, clampedZ);
          this.proximityGroup.rotation.set(0, -Math.PI * 0.5, 0);
          break;
        case 'west':
          this.proximityGroup.position.set(-e + inward, clampedY, clampedZ);
          this.proximityGroup.rotation.set(0, Math.PI * 0.5, 0);
          break;
      }

      const rippleScale = 0.82 + nearestProx * 0.24 + 0.025 * Math.sin(elapsedSec * 4.8);
      this.proximityLatticeMesh.scale.set(rippleScale, rippleScale, 1);
      this.proximityLatticeMat.uniforms['uOpacity']!.value = nearestProx * 0.78;
      this.proximityLatticeMat.uniforms['uIntensity']!.value = (1.42 + nearestProx * 0.68) * breathe;
      this.proximityLatticeMat.uniforms['uPulseSpeed']!.value = 1.7 + nearestProx * 2.4;

      const coreStrength = nearestProx * nearestProx;
      const coreScale = 0.72 + coreStrength * 0.55 + 0.06 * Math.sin(elapsedSec * 7.2);
      this.proximityCoreMesh.scale.set(coreScale, coreScale, 1);
      this.proximityCoreMat.uniforms['uOpacity']!.value = coreStrength * 0.58;
      this.proximityCoreMat.uniforms['uIntensity']!.value = 1.45 + coreStrength * 0.85;
    }

    this.state.nearestSide = nearestSide;
    this.state.nearestDistance = nearestDist;
    this.state.proximity = nearestProx;
    this.state.visibleSides = visibleSides;
    this.state.extent = this.activeExtent;
    this.state.overheadCeilingAgl = this.activeOverheadCeilingAgl;
    this.state.overheadCeilingWorldY =
      this.activeOverheadCeilingAgl !== null ? this.activeCeilingWorldY : null;
    this.state.overheadCeilingVisible = this.overheadCeilingMesh.visible;
    this.state.totalTriangles = this.totalTriangles;
  }

  /** Returns the pre-allocated live telemetry snapshot for debug/HUD inspection. */
  getState(): Readonly<PerimeterBarrierState> {
    return this.state;
  }

  /** Returns all created `tronRibbonEffect` materials for inspection or untracking. */
  getRibbonMaterials(): readonly THREE.ShaderMaterial[] {
    return this.createdMaterials;
  }

  dispose(): void {
    this.hardwareMesh.geometry.dispose();
    for (let i = 0; i < this.sides.length; i++) {
      this.sides[i]!.curtainMesh.geometry.dispose();
      this.sides[i]!.latticeMesh.geometry.dispose();
    }
    this.proximityLatticeMesh.geometry.dispose();
    this.proximityCoreMesh.geometry.dispose();
    this.overheadCeilingMesh.geometry.dispose();
    for (let i = 0; i < this.createdMaterials.length; i++) {
      this.createdMaterials[i]!.dispose();
    }
    this.createdMaterials.length = 0;
  }
}
