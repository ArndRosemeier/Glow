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
import { ORIGIN_GROUND_Y, evalBaseTerrainHeight, isChasmAt } from './terrainBase.ts';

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

/** Base deck crown elevation above grounded terrain (0.22m crisp visual lift). */
const ROAD_CROWN_OFFSET = 0.22;

/** Base deck elevation at world origin (0, 0) — grounded flush on ORIGIN_GROUND_Y. */
export const BASE_HIGHWAY_Y = ORIGIN_GROUND_Y + ROAD_CROWN_OFFSET; // 6.0 m

const APRON_WIDTH = 1.65;
const VIADUCT_RAIL_WIDTH = 0.72;
const VIADUCT_RAIL_HEIGHT = 0.42;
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

/** Deterministic grounded elevation of an arterial hub interchange (fixed to BASE_HIGHWAY_Y at 0,0). */
export function getHubHeight(kx: number, kz: number, seed: number): number {
  if (kx === 0 && kz === 0) return BASE_HIGHWAY_Y;
  const ground = evalBaseTerrainHeight(kx * HIGHWAY_SPACING, kz * HIGHWAY_SPACING, seed);
  return Math.max(1.5, ground + ROAD_CROWN_OFFSET);
}

interface AxisCorridorEval {
  offset: number;
  dOffset: number;
  height: number;
  dHeight: number;
}

function evalCorridorLateral(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): { offset: number; dOffset: number } {
  const env = corridorEnvelope(along);
  const salt = isNS ? 317 : 743;
  const phaseA = hash2D(gridIndex, salt, seed) * Math.PI * 2;
  const phaseB = hash2D(gridIndex, salt + 97, seed) * Math.PI * 2;

  const freqA = 0.0095;
  const freqB = 0.0195;

  const rawWarp =
    Math.sin(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72) +
    Math.sin(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28);
  const dRawWarp =
    Math.cos(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72 * freqA) +
    Math.cos(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28 * freqB);

  const eps = 0.5;
  const dEnv =
    env > 0 && env < 1
      ? (corridorEnvelope(along + eps) - corridorEnvelope(along - eps)) / (2 * eps)
      : 0;

  return {
    offset: gridIndex * HIGHWAY_SPACING + rawWarp * env,
    dOffset: dRawWarp * env + rawWarp * dEnv,
  };
}

function evalGroundedCorridorHeight(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): number {
  const sampleAt = (s: number): number => {
    const lat = evalCorridorLateral(s, gridIndex, isNS, seed).offset;
    return isNS
      ? evalBaseTerrainHeight(lat, s, seed)
      : evalBaseTerrainHeight(s, lat, seed);
  };

  // Smooth 5-tap Gaussian longitudinal filter blended via C-infinity smooth-max with a gently
  // filtered local crest so highways glide over deep valleys and ridges at <= 0.20 m/m grade
  const gM16 = sampleAt(along - 16.0);
  const g0 = sampleAt(along);
  const gP16 = sampleAt(along + 16.0);
  const smoothGround =
    sampleAt(along - 32.0) * 0.14 +
    gM16 * 0.22 +
    g0 * 0.28 +
    gP16 * 0.22 +
    sampleAt(along + 32.0) * 0.14;
  const localCrest = gM16 * 0.25 + g0 * 0.5 + gP16 * 0.25;
  const deckGround =
    0.5 * (smoothGround + localCrest + Math.hypot(smoothGround - localCrest, 0.5));
  const rawH = deckGround + ROAD_CROWN_OFFSET;
  // C-infinity smooth floor above +1.5m so spans across deep basins & calderas become viaducts with zero kink
  let h = 0.5 * (1.5 + rawH + Math.hypot(rawH - 1.5, 0.6));

  // Blend cleanly onto nearest octagonal hub elevation so interchanges are 100% flush
  const nearestHubIdx = Math.round(along / HIGHWAY_SPACING);
  const distFromHub = Math.abs(along - nearestHubIdx * HIGHWAY_SPACING);
  if (distFromHub < HUB_APOTHEM + 32.0) {
    const hubH = isNS
      ? getHubHeight(gridIndex, nearestHubIdx, seed)
      : getHubHeight(nearestHubIdx, gridIndex, seed);
    const hubBlend = 1.0 - smoothstep(HUB_APOTHEM, HUB_APOTHEM + 32.0, distFromHub);
    h = h * (1.0 - hubBlend) + hubH * hubBlend;
  }

  return h;
}

/** Fast pure-trig highway lateral centerline offset (zero terrain noise calls). */
export function evaluateHighwayLateral(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): { offset: number; dOffset: number } {
  return evalCorridorLateral(along, gridIndex, isNS, seed);
}

/** Fast grounded highway deck height without finite-difference slope evaluation. */
export function evaluateHighwayHeight(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): number {
  return evalGroundedCorridorHeight(along, gridIndex, isNS, seed);
}

function evalCorridorAxis(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): AxisCorridorEval {
  const lat = evalCorridorLateral(along, gridIndex, isNS, seed);
  const height = evalGroundedCorridorHeight(along, gridIndex, isNS, seed);
  const eps = 2.0;
  const hNext = evalGroundedCorridorHeight(along + eps, gridIndex, isNS, seed);
  const hPrev = evalGroundedCorridorHeight(along - eps, gridIndex, isNS, seed);

  return {
    offset: lat.offset,
    dOffset: lat.dOffset,
    height,
    dHeight: (hNext - hPrev) / (2.0 * eps),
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
 * Fast O(1) analytical sample of the grounded arterial light-highway network.
 * Returns null immediately via pure-trig lateral check if (x, z) is off-highway.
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

  // 2. Fast lateral-only check (zero terrain noise calls when off-highway!)
  const nsLat = evalCorridorLateral(z, kx, true, seed);
  const dNS = Math.abs(x - nsLat.offset);
  const ewLat = evalCorridorLateral(x, kz, false, seed);
  const dEW = Math.abs(z - ewLat.offset);

  const onNS = dNS <= HIGHWAY_HALF_WIDTH;
  const onEW = dEW <= HIGHWAY_HALF_WIDTH;

  if (!onNS && !onEW) return null;

  if (onNS && (!onEW || dNS <= dEW)) {
    const ns = evaluateNSHighway(z, kx, seed);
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

  const ew = evaluateEWHighway(x, kz, seed);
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
 * highway deck or hub outer apron edge. Positive values mean safely clear of the highway.
 */
export function getHighwayClearance(x: number, z: number, seed: number): number {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const hubDist = hubSignedDistance(
    x - kx * HIGHWAY_SPACING,
    z - kz * HIGHWAY_SPACING,
    HUB_APOTHEM + APRON_WIDTH,
  );
  const nsLat = evalCorridorLateral(z, kx, true, seed);
  const ewLat = evalCorridorLateral(x, kz, false, seed);
  const nsDist = Math.abs(x - nsLat.offset) - (HIGHWAY_HALF_WIDTH + APRON_WIDTH);
  const ewDist = Math.abs(z - ewLat.offset) - (HIGHWAY_HALF_WIDTH + APRON_WIDTH);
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
      emissiveStrength: 1.45,
      roughness: 0.14,
      edgeWidth: 1.1,
    }),
    underStyle: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: accent.under,
      circuitDensity: 0.38,
      emissiveStrength: 1.05,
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
  seed: number,
): void {
  const hw = HIGHWAY_HALF_WIDTH;
  const laneHalf = 0.68;
  const apronOuter = hw + APRON_WIDTH;
  const viaductOuter = hw + VIADUCT_RAIL_WIDTH;
  const keelW = hw * 0.58;

  const offsetPt = (f: RibbonFrame, lateral: number, dy: number): Vec3 => [
    f.center[0] + f.right[0] * lateral,
    f.center[1] + dy,
    f.center[2] + f.right[2] * lateral,
  ];

  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i]!;
    const b = frames[i + 1]!;
    const midX = (a.center[0] + b.center[0]) * 0.5;
    const midY = (a.center[1] + b.center[1]) * 0.5;
    const midZ = (a.center[2] + b.center[2]) * 0.5;

    const overChasm =
      isChasmAt(midX, midZ, seed) ||
      isChasmAt(a.center[0], a.center[2], seed) ||
      isChasmAt(b.center[0], b.center[2], seed);
    const groundY = evalBaseTerrainHeight(midX, midZ, seed);
    const isViaduct = overChasm || midY - groundY > 1.85;

    // Center glowing speed-guide strip & two main smooth dark reflective lanes
    const aL = offsetPt(a, -hw, 0);
    const aCL = offsetPt(a, -laneHalf, 0);
    const aCR = offsetPt(a, laneHalf, 0);
    const aR = offsetPt(a, hw, 0);

    const bL = offsetPt(b, -hw, 0);
    const bCL = offsetPt(b, -laneHalf, 0);
    const bCR = offsetPt(b, laneHalf, 0);
    const bR = offsetPt(b, hw, 0);

    const longitudinalEdges = QUAD_EDGE_12 | QUAD_EDGE_30;
    const deckMask = i % 3 === 0 ? QUAD_EDGE_ALL : longitudinalEdges;
    builder.addQuad(aL, aCL, bCL, bL, palette.deckStyle, deckMask);
    builder.addQuad(aCL, aCR, bCR, bCL, palette.laneStyle, longitudinalEdges);
    builder.addQuad(aCR, aR, bR, bCR, palette.deckStyle, deckMask);

    if (!isViaduct) {
      // Grounded highway: sleek flush glowing trim + open drive-off beveled shoulder aprons
      for (const side of [-1, 1] as const) {
        const inA = offsetPt(a, side * hw, 0);
        const inB = offsetPt(b, side * hw, 0);
        const trimA = offsetPt(a, side * (hw + 0.32), 0.04);
        const trimB = offsetPt(b, side * (hw + 0.32), 0.04);
        const skirtA = offsetPt(a, side * apronOuter, -0.58);
        const skirtB = offsetPt(b, side * apronOuter, -0.58);

        if (side === -1) {
          builder.addQuad(trimA, inA, inB, trimB, palette.railStyle, longitudinalEdges);
          builder.addQuad(skirtA, trimA, trimB, skirtB, palette.underStyle, longitudinalEdges);
        } else {
          builder.addQuad(inA, trimA, trimB, inB, palette.railStyle, longitudinalEdges);
          builder.addQuad(trimA, skirtA, skirtB, trimB, palette.underStyle, longitudinalEdges);
        }
      }
      continue;
    }

    // Viaduct span over rare rift or deep valley: low glowing parapet trim, keel & support piers
    for (const side of [-1, 1] as const) {
      const inA = offsetPt(a, side * hw, 0);
      const inB = offsetPt(b, side * hw, 0);
      const topInA = offsetPt(a, side * (hw + 0.14), VIADUCT_RAIL_HEIGHT);
      const topInB = offsetPt(b, side * (hw + 0.14), VIADUCT_RAIL_HEIGHT);
      const topOutA = offsetPt(a, side * viaductOuter, VIADUCT_RAIL_HEIGHT * 0.88);
      const topOutB = offsetPt(b, side * viaductOuter, VIADUCT_RAIL_HEIGHT * 0.88);
      const botOutA = offsetPt(a, side * viaductOuter, -0.45);
      const botOutB = offsetPt(b, side * viaductOuter, -0.45);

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

    const aOutL = offsetPt(a, -viaductOuter, -0.45);
    const aOutR = offsetPt(a, viaductOuter, -0.45);
    const bOutL = offsetPt(b, -viaductOuter, -0.45);
    const bOutR = offsetPt(b, viaductOuter, -0.45);
    const aKeelL = offsetPt(a, -keelW, -DECK_DEPTH);
    const aKeelR = offsetPt(a, keelW, -DECK_DEPTH);
    const bKeelL = offsetPt(b, -keelW, -DECK_DEPTH);
    const bKeelR = offsetPt(b, keelW, -DECK_DEPTH);

    builder.addQuad(aKeelL, aOutL, bOutL, bKeelL, palette.underStyle, longitudinalEdges);
    builder.addQuad(aOutR, aKeelR, bKeelR, bOutR, palette.underStyle, longitudinalEdges);
    builder.addQuad(
      aKeelR,
      aKeelL,
      bKeelL,
      bKeelR,
      palette.underStyle,
      QUAD_EDGE_01 | QUAD_EDGE_23 | longitudinalEdges,
    );

    // Viaduct support piers anchored to chasm floor or valley ground
    const segCoord = coordStart + (i + 0.5) * stepLen;
    const mod = ((segCoord % pylonSpacing) + pylonSpacing) % pylonSpacing;
    if (mod < stepLen) {
      const pierTopY = midY - DECK_DEPTH;
      const pierBaseY = overChasm ? ABYSS_Y - 2 : groundY - 4.0;
      const pylonHeight = Math.max(3, pierTopY - pierBaseY);
      builder.addTaperedPrism({
        baseCenter: [midX, pierBaseY, midZ],
        height: pylonHeight,
        bottomRadius: [3.0, 2.2],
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
  seed: number,
): void {
  const outerRing: Vec3[] = [];
  const apronRing: Vec3[] = [];
  const innerRing: Vec3[] = [];
  const innerR = HUB_RADIUS * 0.42;
  const apronR = HUB_RADIUS + APRON_WIDTH;
  const overChasm = isChasmAt(hubX, hubZ, seed);

  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (Math.PI / 4);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outerRing.push([hubX + ca * HUB_RADIUS, hubY, hubZ - sa * HUB_RADIUS]);
    apronRing.push([hubX + ca * apronR, hubY - 0.65, hubZ - sa * apronR]);
    innerRing.push([hubX + ca * innerR, hubY + 0.04, hubZ - sa * innerR]);
  }

  const centerTop: Vec3 = [hubX, hubY + 0.04, hubZ];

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
    // Smooth drive-off beveled perimeter aprons on the 4 diagonal faces (0, 2, 4, 6)
    if (i % 2 === 0) {
      builder.addQuad(
        outerRing[i]!,
        apronRing[i]!,
        apronRing[next]!,
        outerRing[next]!,
        palette.railStyle,
        QUAD_EDGE_ALL,
      );
    }
  }

  // Only emit a deep viaduct column if an interchange happens to bridge a rare rift
  if (overChasm) {
    const colHeight = Math.max(6, hubY - DECK_DEPTH - (ABYSS_Y - 2));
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
      emitHighwayRibbonSpan(builder, frames, palette, 40.0, zStart, dz, seed);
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
      emitHighwayRibbonSpan(builder, frames, palette, 40.0, xStart, dx, seed);
    }
  }

  // Check if an octagonal interchange hub lies inside this sector (both sx & sz even)
  const hubX = kx * HIGHWAY_SPACING;
  const hubZ = kz * HIGHWAY_SPACING;
  if (hubX >= minX && hubX <= maxX && hubZ >= minZ && hubZ <= maxZ) {
    emitOctagonalHub(builder, hubX, getHubHeight(kx, kz, seed), hubZ, palette, seed);
  }
}
