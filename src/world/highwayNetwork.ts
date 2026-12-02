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
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
  type VectorMeshBuilder,
} from '../geometry/index.ts';
import {
  HIGHWAY_APRON_WIDTH,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_SPACING,
  HIGHWAY_WIDTH,
  HUB_APOTHEM,
  HUB_RADIUS,
  evaluateHighwayLateral,
  getCorridorLateralDistance,
  hubSignedDistance,
  isInsideHubOctagon,
} from './highwayLayout.ts';
import { ABYSS_Y, ORIGIN_GROUND_Y, SECTOR_SIZE, smoothstep, type BiomeId } from './sectorTypes.ts';
import { evalBaseTerrainHeight, isChasmAt } from './terrainBase.ts';

export {
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_SPACING,
  HIGHWAY_WIDTH,
  HUB_APOTHEM,
  HUB_RADIUS,
  evaluateHighwayLateral,
  getCorridorLateralDistance,
};

/** Base deck crown elevation above grounded terrain (0.22m crisp visual lift). */
const ROAD_CROWN_OFFSET = 0.22;

/** Base deck elevation at world origin (0, 0) — grounded flush on ORIGIN_GROUND_Y. */
export const BASE_HIGHWAY_Y = ORIGIN_GROUND_Y + ROAD_CROWN_OFFSET; // 6.0 m

const APRON_WIDTH = HIGHWAY_APRON_WIDTH;
const VIADUCT_RAIL_WIDTH = 0.72;
const VIADUCT_RAIL_HEIGHT = 0.42;
const DECK_DEPTH = 1.55;
const TALL_KEEL_DEPTH = 2.8;

export interface HighwaySample {
  onHighway: boolean;
  height: number;
  normal: THREE.Vector3;
  distToCenter: number;
  halfWidth: number;
  tangent: readonly [number, number];
  corridorKind: 'ns' | 'ew' | 'hub';
}

/** Deterministic grounded elevation of an arterial hub interchange (fixed to BASE_HIGHWAY_Y at 0,0). */
export function getHubHeight(kx: number, kz: number, seed: number): number {
  if (kx === 0 && kz === 0) return BASE_HIGHWAY_Y;
  const cx = kx * HIGHWAY_SPACING;
  const cz = kz * HIGHWAY_SPACING;
  const r = HUB_APOTHEM;
  const ground = Math.max(
    evalBaseTerrainHeight(cx, cz, seed),
    evalBaseTerrainHeight(cx + r, cz, seed),
    evalBaseTerrainHeight(cx - r, cz, seed),
    evalBaseTerrainHeight(cx, cz + r, seed),
    evalBaseTerrainHeight(cx, cz - r, seed),
  );
  return Math.max(7.5, ground + ROAD_CROWN_OFFSET);
}

interface AxisCorridorEval {
  offset: number;
  dOffset: number;
  height: number;
  dHeight: number;
}

function evalGroundedCorridorHeight(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): number {
  const sampleAt = (s: number): number => {
    const lat = evaluateHighwayLateral(s, gridIndex, isNS, seed).offset;
    const w = HIGHWAY_HALF_WIDTH;
    if (isNS) {
      return Math.max(
        evalBaseTerrainHeight(lat, s, seed),
        evalBaseTerrainHeight(lat - w, s, seed),
        evalBaseTerrainHeight(lat + w, s, seed),
      );
    }
    return Math.max(
      evalBaseTerrainHeight(s, lat, seed),
      evalBaseTerrainHeight(s, lat - w, seed),
      evalBaseTerrainHeight(s, lat + w, seed),
    );
  };

  // Wide 7-tap ±96m longitudinal filter + ±112m far chord-bridging envelope so highways
  // soar 26-44m over deep -18..-24m valleys while climbing passes smoothly (<= 0.20 m/m, ny > 0.95).
  const gM112 = sampleAt(along - 112.0);
  const gM96 = sampleAt(along - 96.0);
  const gM64 = sampleAt(along - 64.0);
  const gM32 = sampleAt(along - 32.0);
  const g0 = sampleAt(along);
  const gP32 = sampleAt(along + 32.0);
  const gP64 = sampleAt(along + 64.0);
  const gP96 = sampleAt(along + 96.0);
  const gP112 = sampleAt(along + 112.0);

  const smoothGround =
    (gM96 + gP96) * 0.08 +
    (gM64 + gP64) * 0.14 +
    (gM32 + gP32) * 0.18 +
    g0 * 0.2;
  const localCrest = (gM32 + gP32) * 0.25 + g0 * 0.5;
  const nearChord = (gM64 + gP64) * 0.5;
  const farChord = (gM112 + gP112) * 0.5;
  const chordBridge = 0.5 * (nearChord + farChord + Math.hypot(nearChord - farChord, 1.4));

  const groundedMix =
    0.5 * (smoothGround + localCrest + Math.hypot(smoothGround - localCrest, 1.4));
  const deckGround =
    0.5 * (groundedMix + chordBridge + Math.hypot(groundedMix - chordBridge, 2.2));
  const rawH = deckGround + ROAD_CROWN_OFFSET;

  // C-infinity viaduct floor (>= 7.5m outside (0,0) spawn hub approaches) so deep valley spans become soaring viaducts
  const distFromOrigin = gridIndex === 0 ? Math.abs(along) : 999.0;
  const viaductFloor = 1.5 + 6.0 * smoothstep(52.0, 112.0, distFromOrigin);
  let h = 0.5 * (viaductFloor + rawH + Math.hypot(rawH - viaductFloor, 1.2));

  // Blend cleanly onto nearest octagonal hub elevation so interchanges are 100% flush
  const nearestHubIdx = Math.round(along / HIGHWAY_SPACING);
  const distFromHub = Math.abs(along - nearestHubIdx * HIGHWAY_SPACING);
  const flatApron = gridIndex === 0 && nearestHubIdx === 0 ? 10.0 : 0.0;
  if (distFromHub < HUB_APOTHEM + flatApron + 48.0) {
    const hubH = isNS
      ? getHubHeight(gridIndex, nearestHubIdx, seed)
      : getHubHeight(nearestHubIdx, gridIndex, seed);
    const hubBlend =
      1.0 - smoothstep(HUB_APOTHEM + flatApron, HUB_APOTHEM + flatApron + 48.0, distFromHub);
    h = h * (1.0 - hubBlend) + hubH * hubBlend;
  }

  return h;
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
  const lat = evaluateHighwayLateral(along, gridIndex, isNS, seed);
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
  const nsLat = evaluateHighwayLateral(z, kx, true, seed);
  const dNS = Math.abs(x - nsLat.offset);
  const ewLat = evaluateHighwayLateral(x, kz, false, seed);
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
  const nsLat = evaluateHighwayLateral(z, kx, true, seed);
  const ewLat = evaluateHighwayLateral(x, kz, false, seed);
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
      emissiveStrength: 0.78,
      roughness: 0.16,
      edgeWidth: 0.95,
    }),
  };
}

interface RibbonFrame {
  center: Vec3;
  right: Vec3;
}

/**
 * Emits a twin splayed Y-portal sky-viaduct pier pair (±4.8m valley feet angling to ±3.0m
 * under the box-girder keel, anchored -5.0m into terrain) bridged by a glowing horizontal
 * mid-height cross-tie beam that leaves a ~8m wide drive-through arch down the valley floor.
 */
function emitYPortalPier(
  builder: VectorMeshBuilder,
  midX: number,
  midY: number,
  midZ: number,
  rx: number,
  rz: number,
  keelDepth: number,
  groundY: number,
  overChasm: boolean,
  palette: HighwayPalette,
  seed: number,
): void {
  const footSpread = 5.1;
  const topSpread = 3.0;
  const pierTopY = midY - keelDepth + 0.3;
  let maxFootGround = groundY;

  for (const side of [-1, 1] as const) {
    const footX = midX + rx * side * footSpread;
    const footZ = midZ + rz * side * footSpread;
    const footGround = overChasm ? ABYSS_Y : evalBaseTerrainHeight(footX, footZ, seed);
    if (footGround > maxFootGround) maxFootGround = footGround;
    const pierBaseY = overChasm ? ABYSS_Y - 2.0 : footGround - 5.0;
    const pylonHeight = Math.max(4.5, pierTopY - pierBaseY);
    const leanIn = footSpread - topSpread;

    builder.addTaperedPrism({
      baseCenter: [footX, pierBaseY, footZ],
      height: pylonHeight,
      bottomRadius: [1.1, 1.35],
      topRadius: [0.92, 1.1],
      sides: 4,
      phaseAngle: Math.PI * 0.25,
      topOffset: [-rx * side * leanIn, 0, -rz * side * leanIn],
      capTop: false,
      capBottom: false,
      style: palette.pylonStyle,
    });
  }

  // Glowing horizontal mid-height cross-tie beam high enough to keep an open ~8m drive-through arch
  const clearance = pierTopY - maxFootGround;
  if (clearance > 7.5) {
    const crossY = Math.max(maxFootGround + 7.2, pierTopY - Math.min(9.5, clearance * 0.36));
    const tHeight = Math.max(0, Math.min(1, (crossY - (maxFootGround - 5.0)) / Math.max(1, pierTopY - (maxFootGround - 5.0))));
    const beamHalfSpan = footSpread - (footSpread - topSpread) * tHeight;
    const yaw = Math.atan2(-rz, rx);
    builder.addBox({
      center: [midX, crossY, midZ],
      size: [beamHalfSpan * 2.0, 1.15, 1.2],
      rotation: [0, yaw, 0],
      style: palette.railStyle,
      faceStyles: { '-y': palette.underStyle },
    });
  }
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

  const evalKeelDepth = (f: RibbonFrame): number => {
    const g = evalBaseTerrainHeight(f.center[0], f.center[2], seed);
    const gap = f.center[1] - g;
    return DECK_DEPTH + smoothstep(5.0, 18.0, gap) * (TALL_KEEL_DEPTH - DECK_DEPTH);
  };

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
    const clearance = midY - groundY;
    // Only open an underside soffit once clearance exceeds 4.6m (enough to drive cleanly underneath!);
    // lower 0..4.6m spans form solid grounded embankments that players smoothly ramp onto.
    const isViaduct = overChasm || clearance > 4.6;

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
      // Grounded highway: sleek flush glowing trim + grounded embankment aprons sealed into terrain
      const extraShoulder = Math.max(0, clearance - 0.6) * 0.95;
      const effApronOuter = apronOuter + extraShoulder;
      for (const side of [-1, 1] as const) {
        const inA = offsetPt(a, side * hw, 0);
        const inB = offsetPt(b, side * hw, 0);
        const trimA = offsetPt(a, side * (hw + 0.32), 0.04);
        const trimB = offsetPt(b, side * (hw + 0.32), 0.04);
        const rawSkirtA = offsetPt(a, side * effApronOuter, -0.58);
        const rawSkirtB = offsetPt(b, side * effApronOuter, -0.58);
        const groundSkirtA = evalBaseTerrainHeight(rawSkirtA[0], rawSkirtA[2], seed) - 0.85;
        const groundSkirtB = evalBaseTerrainHeight(rawSkirtB[0], rawSkirtB[2], seed) - 0.85;
        const skirtA: Vec3 = [rawSkirtA[0], Math.min(rawSkirtA[1], groundSkirtA), rawSkirtA[2]];
        const skirtB: Vec3 = [rawSkirtB[0], Math.min(rawSkirtB[1], groundSkirtB), rawSkirtB[2]];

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

    // Viaduct span over rare rift or deep mountain valley: glowing parapet trim, deepened keel & piers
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

    const keelDepthA = overChasm ? TALL_KEEL_DEPTH : evalKeelDepth(a);
    const keelDepthB = overChasm ? TALL_KEEL_DEPTH : evalKeelDepth(b);
    const midKeelDepth = (keelDepthA + keelDepthB) * 0.5;

    const aOutL = offsetPt(a, -viaductOuter, -0.45);
    const aOutR = offsetPt(a, viaductOuter, -0.45);
    const bOutL = offsetPt(b, -viaductOuter, -0.45);
    const bOutR = offsetPt(b, viaductOuter, -0.45);
    const aKeelL = offsetPt(a, -keelW, -keelDepthA);
    const aKeelR = offsetPt(a, keelW, -keelDepthA);
    const bKeelL = offsetPt(b, -keelW, -keelDepthB);
    const bKeelR = offsetPt(b, keelW, -keelDepthB);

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

    // Viaduct support piers: twin splayed Y-portal piers on tall valley spans (>8m) at 48m spacing
    const isTallViaduct = overChasm || clearance > 8.0;
    const effSpacing = isTallViaduct ? 48.0 : pylonSpacing;
    const segCoord = coordStart + (i + 0.5) * stepLen;
    const mod = ((segCoord % effSpacing) + effSpacing) % effSpacing;
    if (mod < stepLen) {
      if (isTallViaduct) {
        const rxRaw = a.right[0] + b.right[0];
        const rzRaw = a.right[2] + b.right[2];
        const rLen = Math.hypot(rxRaw, rzRaw) || 1;
        emitYPortalPier(
          builder,
          midX,
          midY,
          midZ,
          rxRaw / rLen,
          rzRaw / rLen,
          midKeelDepth,
          groundY,
          overChasm,
          palette,
          seed,
        );
      } else {
        const pierTopY = midY - midKeelDepth;
        const pierBaseY = groundY - 4.5;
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
  const soffitRing: Vec3[] = [];
  const innerR = HUB_RADIUS * 0.42;
  const apronR = HUB_RADIUS + APRON_WIDTH;
  const soffitR = HUB_RADIUS * 0.78;
  const overChasm = isChasmAt(hubX, hubZ, seed);
  const groundY = evalBaseTerrainHeight(hubX, hubZ, seed);
  const isElevatedHub = overChasm || hubY - groundY > 4.6;
  const hubKeel = isElevatedHub ? 2.2 : DECK_DEPTH;
  const hubApronR = isElevatedHub ? apronR : apronR + Math.max(0, hubY - groundY - 0.6) * 0.9;

  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (Math.PI / 4);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outerRing.push([hubX + ca * HUB_RADIUS, hubY, hubZ - sa * HUB_RADIUS]);
    const ax = hubX + ca * hubApronR;
    const az = hubZ - sa * hubApronR;
    const apronY = isElevatedHub
      ? hubY - 0.65
      : Math.min(hubY - 0.65, evalBaseTerrainHeight(ax, az, seed) - 0.85);
    apronRing.push([ax, apronY, az]);
    innerRing.push([hubX + ca * innerR, hubY + 0.04, hubZ - sa * innerR]);
    soffitRing.push([hubX + ca * soffitR, hubY - hubKeel, hubZ - sa * soffitR]);
  }

  const centerTop: Vec3 = [hubX, hubY + 0.04, hubZ];
  const centerBot: Vec3 = [hubX, hubY - hubKeel, hubZ];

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
    // Underside octagonal soffit when interchange sits elevated above valley or rift
    if (isElevatedHub) {
      builder.addQuad(
        outerRing[next]!,
        soffitRing[next]!,
        soffitRing[i]!,
        outerRing[i]!,
        palette.underStyle,
        QUAD_EDGE_ALL,
      );
      builder.addTri(centerBot, soffitRing[next]!, soffitRing[i]!, palette.underStyle, EDGE_12);
    }
  }

  // Emit 4-leg splayed corner piers whenever an interchange bridges a valley or rare rift
  if (isElevatedHub) {
    const footR = HUB_RADIUS * 0.92;
    const topR = HUB_RADIUS * 0.56;
    const pierTopY = hubY - hubKeel + 0.25;
    for (let c = 0; c < 4; c++) {
      const ang = (c + 0.5) * (Math.PI * 0.5);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const footX = hubX + ca * footR;
      const footZ = hubZ - sa * footR;
      const footG = overChasm ? ABYSS_Y : evalBaseTerrainHeight(footX, footZ, seed);
      const pierBaseY = overChasm ? ABYSS_Y - 2.0 : footG - 5.0;
      const colH = Math.max(4.5, pierTopY - pierBaseY);
      const lean = footR - topR;
      builder.addTaperedPrism({
        baseCenter: [footX, pierBaseY, footZ],
        height: colH,
        bottomRadius: 1.85,
        topRadius: 1.35,
        sides: 4,
        phaseAngle: Math.PI * 0.25,
        topOffset: [-ca * lean, 0, sa * lean],
        capTop: false,
        capBottom: false,
        style: palette.pylonStyle,
      });
    }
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
