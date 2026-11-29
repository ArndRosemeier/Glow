import * as THREE from 'three';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  QUAD_EDGE_01,
  QUAD_EDGE_23,
  QUAD_EDGE_12,
  QUAD_EDGE_30,
  EDGE_12,
  createSurfaceStyle,
  hash2D,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
  type VectorMeshBuilder,
} from '../geometry/index.ts';
import { ABYSS_Y, SECTOR_SIZE, smoothstep, type BiomeId } from './sectorTypes.ts';

/** Distance between parallel arterial highways in meters (every 2 sectors). */
export const HIGHWAY_SPACING = SECTOR_SIZE * 2; // 320 m

/** Apothem (center-to-flat-edge distance) of octagonal interchange hubs. */
export const HUB_APOTHEM = 16.2;

/** Circumradius of octagonal interchange hubs. */
export const HUB_RADIUS = HUB_APOTHEM / Math.cos(Math.PI / 8);

/** Half-width of the drivable highway deck (matches octagonal hub cardinal faces flush). */
export const HIGHWAY_HALF_WIDTH = HUB_APOTHEM * Math.tan(Math.PI / 8); // ~6.71 m

/** Total width of the drivable highway deck (~13.42 m). */
export const HIGHWAY_WIDTH = HIGHWAY_HALF_WIDTH * 2;

/** Base deck elevation at world origin (0, 0). */
export const BASE_HIGHWAY_Y = 6.0;

const RAIL_WIDTH = 0.72;
const RAIL_HEIGHT = 0.56;
const DECK_DEPTH = 1.55;
const MAX_WARP_AMP = 18.0;

export interface HighwaySample {
  onHighway: boolean;
  height: number;
  normal: THREE.Vector3;
  distToCenter: number;
  halfWidth: number;
  tangent: readonly [number, number];
  corridorKind: 'ns' | 'ew' | 'hub';
}

/**
 * Smooth 0..1 envelope that equals 0 inside and just outside every hub interchange,
 * ramping smoothly to 1 along open highway spans.
 */
function corridorEnvelope(coord: number): number {
  const nearest = Math.round(coord / HIGHWAY_SPACING) * HIGHWAY_SPACING;
  const distFromHub = Math.abs(coord - nearest);
  return smoothstep(HUB_APOTHEM + 6.0, HUB_APOTHEM + 68.0, distFromHub);
}

/** Deterministic elevation of an arterial hub interchange (fixed to BASE_HIGHWAY_Y at 0,0). */
export function getHubHeight(kx: number, kz: number, seed: number): number {
  if (kx === 0 && kz === 0) return BASE_HIGHWAY_Y;
  const h = hash2D(kx * 7 + 13, kz * 11 - 5, seed + 911);
  return BASE_HIGHWAY_Y + (h - 0.35) * 5.0; // ~4.25 m to ~9.25 m
}

interface AxisCorridorEval {
  offset: number;
  dOffset: number;
  height: number;
  dHeight: number;
}

function evalCorridorAxis(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): AxisCorridorEval {
  const env = corridorEnvelope(along);

  // Interpolate smoothly between neighboring hub heights along the span
  const cell = Math.floor(along / HIGHWAY_SPACING);
  const localT = (along - cell * HIGHWAY_SPACING) / HIGHWAY_SPACING;
  const smoothT = localT * localT * (3 - 2 * localT);
  const dSmoothT = (6 * localT * (1 - localT)) / HIGHWAY_SPACING;

  const h0 = isNS
    ? getHubHeight(gridIndex, cell, seed)
    : getHubHeight(cell, gridIndex, seed);
  const h1 = isNS
    ? getHubHeight(gridIndex, cell + 1, seed)
    : getHubHeight(cell + 1, gridIndex, seed);

  const baseHeight = h0 + (h1 - h0) * smoothT;
  const dBaseHeight = (h1 - h0) * dSmoothT;

  const salt = isNS ? 317 : 743;
  const phaseA = hash2D(gridIndex, salt, seed) * Math.PI * 2;
  const phaseB = hash2D(gridIndex, salt + 97, seed) * Math.PI * 2;
  const elevPhase = hash2D(gridIndex, salt + 211, seed) * Math.PI * 2;

  const freqA = 0.0095;
  const freqB = 0.0195;
  const elevFreq = 0.0145;

  const rawWarp =
    Math.sin(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72) +
    Math.sin(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28);
  const dRawWarp =
    Math.cos(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72 * freqA) +
    Math.cos(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28 * freqB);

  const elevWave = Math.sin(along * elevFreq + elevPhase) * 3.8 + 1.4;
  const dElevWave = Math.cos(along * elevFreq + elevPhase) * (3.8 * elevFreq);

  // Finite-difference derivative of envelope only when in transition band
  const eps = 0.5;
  const dEnv =
    env > 0 && env < 1
      ? (corridorEnvelope(along + eps) - corridorEnvelope(along - eps)) / (2 * eps)
      : 0;

  return {
    offset: gridIndex * HIGHWAY_SPACING + rawWarp * env,
    dOffset: dRawWarp * env + rawWarp * dEnv,
    height: baseHeight + elevWave * env,
    dHeight: dBaseHeight + dElevWave * env + elevWave * dEnv,
  };
}

/** Exact analytical N-S highway centerline X & height at world Z for grid index kx. */
export function evaluateNSHighway(z: number, kx: number, seed: number): AxisCorridorEval {
  return evalCorridorAxis(z, kx, true, seed);
}

/** Exact analytical E-W highway centerline Z & height at world X for grid index kz. */
export function evaluateEWHighway(x: number, kz: number, seed: number): AxisCorridorEval {
  return evalCorridorAxis(x, kz, false, seed);
}

/** Checks if point (dx, dz) relative to hub center lies inside the regular octagon. */
function isInsideHubOctagon(dx: number, dz: number, apothem: number): boolean {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  if (ax > apothem || az > apothem) return false;
  return (ax + az) * Math.SQRT1_2 <= apothem;
}

/** Approximate signed distance outside the octagonal hub (negative inside). */
function hubSignedDistance(dx: number, dz: number, apothem: number): number {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  return Math.max(ax, az, (ax + az) * Math.SQRT1_2) - apothem;
}

/**
 * Fast O(1) analytical sample of the elevated spline light-bridge highway network.
 * Returns null if (x, z) is outside the highway deck & interchange hubs.
 */
export function sampleHighwayAt(x: number, z: number, seed: number): HighwaySample | null {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const hubX = kx * HIGHWAY_SPACING;
  const hubZ = kz * HIGHWAY_SPACING;
  const dx = x - hubX;
  const dz = z - hubZ;

  // 1. Check octagonal interchange hub
  if (isInsideHubOctagon(dx, dz, HUB_APOTHEM)) {
    return {
      onHighway: true,
      height: getHubHeight(kx, kz, seed),
      normal: new THREE.Vector3(0, 1, 0),
      distToCenter: Math.hypot(dx, dz),
      halfWidth: HUB_APOTHEM,
      tangent: [0, -1],
      corridorKind: 'hub',
    };
  }

  // 2. Evaluate nearest N-S and E-W arterial splines
  const ns = evaluateNSHighway(z, kx, seed);
  const dNS = Math.abs(x - ns.offset);
  const ew = evaluateEWHighway(x, kz, seed);
  const dEW = Math.abs(z - ew.offset);

  const onNS = dNS <= HIGHWAY_HALF_WIDTH;
  const onEW = dEW <= HIGHWAY_HALF_WIDTH;

  if (!onNS && !onEW) return null;

  if (onNS && (!onEW || dNS <= dEW)) {
    const tLen = Math.hypot(ns.dOffset, 1);
    const nx = 0;
    const ny = 1;
    const nz = -ns.dHeight;
    const invN = 1 / Math.hypot(nx, ny, nz);
    return {
      onHighway: true,
      height: ns.height,
      normal: new THREE.Vector3(nx * invN, ny * invN, nz * invN),
      distToCenter: dNS,
      halfWidth: HIGHWAY_HALF_WIDTH,
      tangent: [ns.dOffset / tLen, 1 / tLen],
      corridorKind: 'ns',
    };
  }

  const tLen = Math.hypot(1, ew.dOffset);
  const nx = -ew.dHeight;
  const ny = 1;
  const nz = 0;
  const invN = 1 / Math.hypot(nx, ny, nz);
  return {
    onHighway: true,
    height: ew.height,
    normal: new THREE.Vector3(nx * invN, ny * invN, nz * invN),
    distToCenter: dEW,
    halfWidth: HIGHWAY_HALF_WIDTH,
    tangent: [1 / tLen, ew.dOffset / tLen],
    corridorKind: 'ew',
  };
}

/**
 * Returns the minimum signed horizontal clearance (meters) from (x, z) to the
 * highway deck or hub outer rail edge. Positive values mean safely clear of the highway.
 */
export function getHighwayClearance(x: number, z: number, seed: number): number {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const hubDist = hubSignedDistance(x - kx * HIGHWAY_SPACING, z - kz * HIGHWAY_SPACING, HUB_APOTHEM + RAIL_WIDTH);
  const ns = evaluateNSHighway(z, kx, seed);
  const ew = evaluateEWHighway(x, kz, seed);
  const nsDist = Math.abs(x - ns.offset) - (HIGHWAY_HALF_WIDTH + RAIL_WIDTH);
  const ewDist = Math.abs(z - ew.offset) - (HIGHWAY_HALF_WIDTH + RAIL_WIDTH);
  return Math.min(hubDist, nsDist, ewDist);
}

interface HighwayPalette {
  deckStyle: SurfaceStyle;
  laneStyle: SurfaceStyle;
  railStyle: SurfaceStyle;
  underStyle: SurfaceStyle;
  pylonStyle: SurfaceStyle;
}

const BIOME_HIGHWAY_ACCENTS: Record<BiomeId, { rail: RgbTuple; under: RgbTuple }> = {
  origamiReach: { rail: PALETTE_GLOW.cyan, under: PALETTE_GLOW.magenta },
  lattice: { rail: PALETTE_GLOW.cyan, under: PALETTE_GLOW.iceWhite },
  alabasterArchive: { rail: PALETTE_GLOW.gold, under: PALETTE_GLOW.violet },
  overclockForge: { rail: PALETTE_GLOW.amber, under: PALETTE_GLOW.hotOrange },
};

function getHighwayPalette(biomeId: BiomeId): HighwayPalette {
  const accent = BIOME_HIGHWAY_ACCENTS[biomeId];
  const isAlabaster = biomeId === 'alabasterArchive';
  return {
    deckStyle: createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: accent.rail,
      circuitDensity: 0.44,
      emissiveStrength: 0.62,
      roughness: 0.08,
      edgeWidth: 0.85,
    }),
    laneStyle: createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: accent.under,
      circuitDensity: 0.52,
      emissiveStrength: 0.95,
      roughness: 0.07,
      edgeWidth: 0.95,
    }),
    railStyle: createSurfaceStyle({
      baseColor: isAlabaster ? [0.76, 0.78, 0.84] : PALETTE_BASE.obsidian,
      glowColor: accent.rail,
      circuitDensity: 0.25,
      emissiveStrength: 1.65,
      roughness: 0.14,
      edgeWidth: 1.2,
    }),
    underStyle: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: accent.under,
      circuitDensity: 0.38,
      emissiveStrength: 1.15,
      roughness: 0.22,
      edgeWidth: 0.95,
    }),
    pylonStyle: createSurfaceStyle({
      baseColor: isAlabaster ? [0.76, 0.78, 0.84] : PALETTE_BASE.obsidian,
      glowColor: accent.rail,
      circuitDensity: 0.42,
      emissiveStrength: 0.72,
      roughness: 0.18,
      edgeWidth: 0.9,
    }),
  };
}

interface RibbonFrame {
  center: Vec3;
  right: Vec3;
}

function emitHighwayRibbonSpan(
  builder: VectorMeshBuilder,
  frames: readonly RibbonFrame[],
  palette: HighwayPalette,
  pylonSpacing: number,
  coordStart: number,
  stepLen: number,
): void {
  const hw = HIGHWAY_HALF_WIDTH;
  const laneHalf = 0.68;
  const outerW = hw + RAIL_WIDTH;
  const keelW = hw * 0.58;

  const offsetPt = (f: RibbonFrame, lateral: number, dy: number): Vec3 => [
    f.center[0] + f.right[0] * lateral,
    f.center[1] + dy,
    f.center[2] + f.right[2] * lateral,
  ];

  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i]!;
    const b = frames[i + 1]!;

    // Center glowing speed-guide strip & two main smooth dark reflective lanes
    const aL = offsetPt(a, -hw, 0);
    const aCL = offsetPt(a, -laneHalf, 0);
    const aCR = offsetPt(a, laneHalf, 0);
    const aR = offsetPt(a, hw, 0);

    const bL = offsetPt(b, -hw, 0);
    const bCL = offsetPt(b, -laneHalf, 0);
    const bCR = offsetPt(b, laneHalf, 0);
    const bR = offsetPt(b, hw, 0);

    // Emit road deck quads with longitudinal edges glowing (suppress cross-seam clutter except subtle pulse)
    const longitudinalEdges = QUAD_EDGE_12 | QUAD_EDGE_30;
    const deckMask = i % 3 === 0 ? QUAD_EDGE_ALL : longitudinalEdges;
    builder.addQuad(aL, aCL, bCL, bL, palette.deckStyle, deckMask);
    builder.addQuad(aCL, aCR, bCR, bCL, palette.laneStyle, longitudinalEdges);
    builder.addQuad(aCR, aR, bR, bCR, palette.deckStyle, deckMask);

    // Raised glowing beveled side energy rails (left and right)
    for (const side of [-1, 1] as const) {
      const inA = offsetPt(a, side * hw, 0);
      const inB = offsetPt(b, side * hw, 0);
      const topInA = offsetPt(a, side * (hw + 0.14), RAIL_HEIGHT);
      const topInB = offsetPt(b, side * (hw + 0.14), RAIL_HEIGHT);
      const topOutA = offsetPt(a, side * outerW, RAIL_HEIGHT * 0.88);
      const topOutB = offsetPt(b, side * outerW, RAIL_HEIGHT * 0.88);
      const botOutA = offsetPt(a, side * outerW, -0.45);
      const botOutB = offsetPt(b, side * outerW, -0.45);

      if (side === -1) {
        builder.addQuad(topInA, inA, inB, topInB, palette.railStyle, longitudinalEdges);
        builder.addQuad(topOutA, topInA, topInB, topOutB, palette.railStyle, QUAD_EDGE_ALL);
        builder.addQuad(botOutA, topOutA, topOutB, botOutB, palette.railStyle, longitudinalEdges);
      } else {
        builder.addQuad(inA, topInA, topInB, inB, palette.railStyle, longitudinalEdges);
        builder.addQuad(topInA, topOutA, topOutB, topInB, palette.railStyle, QUAD_EDGE_ALL);
        builder.addQuad(topOutA, botOutA, botOutB, topOutB, palette.railStyle, longitudinalEdges);
      }
    }

    // Underside chamfered structural keel
    const aOutL = offsetPt(a, -outerW, -0.45);
    const aOutR = offsetPt(a, outerW, -0.45);
    const bOutL = offsetPt(b, -outerW, -0.45);
    const bOutR = offsetPt(b, outerW, -0.45);
    const aKeelL = offsetPt(a, -keelW, -DECK_DEPTH);
    const aKeelR = offsetPt(a, keelW, -DECK_DEPTH);
    const bKeelL = offsetPt(b, -keelW, -DECK_DEPTH);
    const bKeelR = offsetPt(b, keelW, -DECK_DEPTH);

    builder.addQuad(aKeelL, aOutL, bOutL, bKeelL, palette.underStyle, longitudinalEdges);
    builder.addQuad(aOutR, aKeelR, bKeelR, bOutR, palette.underStyle, longitudinalEdges);
    builder.addQuad(aKeelR, aKeelL, bKeelL, bKeelR, palette.underStyle, QUAD_EDGE_01 | QUAD_EDGE_23 | longitudinalEdges);

    // Periodic architectural support pylons descending to the glowing chasm
    const segCoord = coordStart + (i + 0.5) * stepLen;
    const mod = ((segCoord % pylonSpacing) + pylonSpacing) % pylonSpacing;
    if (mod < stepLen) {
      const midX = (a.center[0] + b.center[0]) * 0.5;
      const midY = (a.center[1] + b.center[1]) * 0.5 - DECK_DEPTH;
      const midZ = (a.center[2] + b.center[2]) * 0.5;
      const pylonHeight = Math.max(4, midY - (ABYSS_Y - 2));
      builder.addTaperedPrism({
        baseCenter: [midX, ABYSS_Y - 2, midZ],
        height: pylonHeight,
        bottomRadius: [3.2, 2.4],
        topRadius: [1.5, 1.3],
        sides: 4,
        phaseAngle: Math.PI * 0.25,
        capTop: false,
        capBottom: false,
        style: palette.pylonStyle,
      });
    }
  }
}

function emitOctagonalHub(
  builder: VectorMeshBuilder,
  hubX: number,
  hubY: number,
  hubZ: number,
  palette: HighwayPalette,
): void {
  const outerRing: Vec3[] = [];
  const innerRing: Vec3[] = [];
  const underRing: Vec3[] = [];
  const innerR = HUB_RADIUS * 0.42;
  const underR = HUB_RADIUS * 0.72;

  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (Math.PI / 4);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outerRing.push([hubX + ca * HUB_RADIUS, hubY, hubZ - sa * HUB_RADIUS]);
    innerRing.push([hubX + ca * innerR, hubY + 0.04, hubZ - sa * innerR]);
    underRing.push([hubX + ca * underR, hubY - DECK_DEPTH * 1.45, hubZ - sa * underR]);
  }

  const centerTop: Vec3 = [hubX, hubY + 0.04, hubZ];
  const centerBot: Vec3 = [hubX, hubY - DECK_DEPTH * 1.45, hubZ];

  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;
    // Central glowing vector medallion
    builder.addTri(centerTop, innerRing[i]!, innerRing[next]!, palette.laneStyle, EDGE_12);
    // Outer reflective interchange deck ring
    builder.addQuad(
      innerRing[i]!,
      outerRing[i]!,
      outerRing[next]!,
      innerRing[next]!,
      palette.deckStyle,
      QUAD_EDGE_ALL,
    );
    // Chamfered diagonal corner curb rails (indices 0, 2, 4, 6 face NE, NW, SW, SE — diagonal faces!)
    // Let's verify: i=0 -> angle 22.5° to 67.5° (NE diagonal), i=1 -> 67.5° to 112.5° (North flat road join!)
    if (i % 2 === 0) {
      const o0 = outerRing[i]!;
      const o1 = outerRing[next]!;
      const top0: Vec3 = [o0[0], o0[1] + RAIL_HEIGHT * 1.15, o0[2]];
      const top1: Vec3 = [o1[0], o1[1] + RAIL_HEIGHT * 1.15, o1[2]];
      const outDirX = ((o0[0] + o1[0]) * 0.5 - hubX) / HUB_RADIUS;
      const outDirZ = ((o0[2] + o1[2]) * 0.5 - hubZ) / HUB_RADIUS;
      const ext0: Vec3 = [o0[0] + outDirX * RAIL_WIDTH, o0[1] + RAIL_HEIGHT, o0[2] + outDirZ * RAIL_WIDTH];
      const ext1: Vec3 = [o1[0] + outDirX * RAIL_WIDTH, o1[1] + RAIL_HEIGHT, o1[2] + outDirZ * RAIL_WIDTH];
      builder.addQuad(o0, top0, top1, o1, palette.railStyle, QUAD_EDGE_ALL);
      builder.addQuad(top0, ext0, ext1, top1, palette.railStyle, QUAD_EDGE_ALL);
      builder.addQuad(ext0, o0, o1, ext1, palette.underStyle, QUAD_EDGE_ALL);
    }

    // Underside beveled shell & bottom cap
    builder.addQuad(
      outerRing[next]!,
      outerRing[i]!,
      underRing[i]!,
      underRing[next]!,
      palette.underStyle,
      QUAD_EDGE_ALL,
    );
    builder.addTri(centerBot, underRing[next]!, underRing[i]!, palette.underStyle, EDGE_12);
  }

  // Grand central abyss support column under hub
  const colHeight = Math.max(6, hubY - DECK_DEPTH * 1.45 - (ABYSS_Y - 2));
  builder.addTaperedPrism({
    baseCenter: [hubX, ABYSS_Y - 2, hubZ],
    height: colHeight,
    bottomRadius: 7.5,
    topRadius: 4.2,
    sides: 8,
    phaseAngle: Math.PI / 8,
    capTop: false,
    capBottom: false,
    style: palette.pylonStyle,
  });
}

function buildCorridorIntervals(minC: number, maxC: number): Array<[number, number]> {
  const intervals: Array<[number, number]> = [];
  let cursor = minC;
  const firstHub = Math.floor(minC / HIGHWAY_SPACING) * HIGHWAY_SPACING;

  for (let hub = firstHub; hub <= maxC + HIGHWAY_SPACING; hub += HIGHWAY_SPACING) {
    const gapStart = hub - HUB_APOTHEM;
    const gapEnd = hub + HUB_APOTHEM;
    if (gapStart > cursor + 0.25) {
      intervals.push([cursor, Math.min(gapStart, maxC)]);
    }
    if (gapEnd > cursor) {
      cursor = gapEnd;
    }
    if (cursor >= maxC) break;
  }
  if (cursor < maxC - 0.25) {
    intervals.push([cursor, maxC]);
  }
  return intervals;
}

/**
 * Emits all elevated light-bridge highway decks, glowing energy rails, octagonal
 * interchanges, and abyss-anchored support pylons falling within sector (sx, sz).
 */
export function buildSectorHighwayGeometry(
  builder: VectorMeshBuilder,
  sx: number,
  sz: number,
  seed: number,
  biomeId: BiomeId = 'origamiReach',
): void {
  const originX = sx * SECTOR_SIZE;
  const originZ = sz * SECTOR_SIZE;
  const minX = originX - SECTOR_SIZE * 0.5;
  const maxX = originX + SECTOR_SIZE * 0.5;
  const minZ = originZ - SECTOR_SIZE * 0.5;
  const maxZ = originZ + SECTOR_SIZE * 0.5;

  const palette = getHighwayPalette(biomeId);
  const stepTarget = 8.0;

  // Check if a N-S arterial corridor runs through this sector (even sx)
  const kx = Math.round(originX / HIGHWAY_SPACING);
  if (Math.abs(kx * HIGHWAY_SPACING - originX) < SECTOR_SIZE * 0.5) {
    const intervals = buildCorridorIntervals(minZ, maxZ);
    for (const [zStart, zEnd] of intervals) {
      const span = zEnd - zStart;
      const steps = Math.max(1, Math.round(span / stepTarget));
      const dz = span / steps;
      const frames: RibbonFrame[] = [];
      for (let i = 0; i <= steps; i++) {
        const z = zStart + i * dz;
        const ev = evaluateNSHighway(z, kx, seed);
        // Forward is -Z (from maxZ to minZ) or +Z; keep right perpendicular to tangent so +Y is up
        // With frames stepping +Z (a -> b along +Z), right = (-1, 0, dOffset) normalized keeps aL->aR->bR->bL facing +Y!
        const inv = 1 / Math.hypot(1, ev.dOffset);
        frames.push({
          center: [ev.offset, ev.height, z],
          right: [-inv, 0, ev.dOffset * inv],
        });
      }
      emitHighwayRibbonSpan(builder, frames, palette, 40.0, zStart, dz);
    }
  }

  // Check if an E-W arterial corridor runs through this sector (even sz)
  const kz = Math.round(originZ / HIGHWAY_SPACING);
  if (Math.abs(kz * HIGHWAY_SPACING - originZ) < SECTOR_SIZE * 0.5) {
    const intervals = buildCorridorIntervals(minX, maxX);
    for (const [xStart, xEnd] of intervals) {
      const span = xEnd - xStart;
      const steps = Math.max(1, Math.round(span / stepTarget));
      const dx = span / steps;
      const frames: RibbonFrame[] = [];
      for (let i = 0; i <= steps; i++) {
        const x = xStart + i * dx;
        const ev = evaluateEWHighway(x, kz, seed);
        // Stepping +X: right = (-dOffset, 0, 1) normalized keeps aL->aR->bR->bL facing +Y!
        const inv = 1 / Math.hypot(ev.dOffset, 1);
        frames.push({
          center: [x, ev.height, ev.offset],
          right: [-ev.dOffset * inv, 0, inv],
        });
      }
      emitHighwayRibbonSpan(builder, frames, palette, 40.0, xStart, dx);
    }
  }

  // Check if an octagonal interchange hub lies inside this sector (both sx & sz even)
  const hubX = kx * HIGHWAY_SPACING;
  const hubZ = kz * HIGHWAY_SPACING;
  if (hubX >= minX && hubX <= maxX && hubZ >= minZ && hubZ <= maxZ) {
    emitOctagonalHub(builder, hubX, getHubHeight(kx, kz, seed), hubZ, palette);
  }
}
