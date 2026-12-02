import {
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  hash2D,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import {
  SECTOR_SIZE,
  type BiomeId,
  type SectorGenContext,
} from '../sectorTypes.ts';
import { evalBaseTerrainHeight, isChasmAt } from '../terrainBase.ts';
import { boxFromCenter, buildCenteredLandmarkGeometry } from '../biomes/biomeHelpers.ts';

export type RegionalCenterpieceKind =
  | 'tilted_halo_ring'
  | 'sunken_mirror_crater'
  | 'hollow_core_citadel'
  | 'forge_crucible_gorge';

export interface RegionalCenterpieceMeta {
  readonly id: string;
  readonly kind: RegionalCenterpieceKind;
  readonly label: string;
  readonly sx: number;
  readonly sz: number;
  readonly center: readonly [number, number, number];
  readonly radius: number;
  readonly peakHeight: number;
  readonly biomeId: BiomeId;
  readonly yaw: number;
}

export const ALL_CENTERPIECE_KINDS: readonly RegionalCenterpieceKind[] = [
  'tilted_halo_ring',
  'sunken_mirror_crater',
  'hollow_core_citadel',
  'forge_crucible_gorge',
];

export const CENTERPIECE_KIND_LABELS: Readonly<Record<RegionalCenterpieceKind, string>> = {
  tilted_halo_ring: 'TILTED BROKEN HALO RING',
  sunken_mirror_crater: 'SUNKEN MIRROR CRATER SPIRE',
  hollow_core_citadel: 'HOLLOW-CORE CITADEL',
  forge_crucible_gorge: 'FORGE CRUCIBLE GORGE',
};

export const BIOME_TO_CENTERPIECE_KIND: Readonly<Record<BiomeId, RegionalCenterpieceKind>> = {
  origamiReach: 'tilted_halo_ring',
  alabasterArchive: 'sunken_mirror_crater',
  lattice: 'hollow_core_citadel',
  overclockForge: 'forge_crucible_gorge',
};

const CENTERPIECE_SPECS: Readonly<
  Record<RegionalCenterpieceKind, { radius: number; peakHeight: number }>
> = {
  tilted_halo_ring: { radius: 52, peakHeight: 174 },
  sunken_mirror_crater: { radius: 54, peakHeight: 165 },
  hollow_core_citadel: { radius: 44, peakHeight: 175 },
  forge_crucible_gorge: { radius: 46, peakHeight: 160 },
};

const CURATED_HERO_SECTOR = { sx: 1, sz: -2 } as const;

interface CenterpieceFrame {
  readonly cx: number;
  readonly baseY: number;
  readonly rootY: number;
  readonly cz: number;
  readonly cosY: number;
  readonly sinY: number;
  readonly yaw: number;
}

function toWorld(f: CenterpieceFrame, lx: number, ly: number, lz: number): [number, number, number] {
  return [
    f.cx + lx * f.cosY + lz * f.sinY,
    f.baseY + ly,
    f.cz - lx * f.sinY + lz * f.cosY,
  ];
}

function sampleFootprintRange(
  cx: number,
  cz: number,
  radius: number,
  seed: number,
): { centerY: number; minY: number; maxY: number } {
  const centerY = evalBaseTerrainHeight(cx, cz, seed);
  let minY = centerY;
  let maxY = centerY;
  const r = Math.max(12, radius * 0.72);
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
    [r * 0.7, r * 0.7],
    [-r * 0.7, r * 0.7],
    [r * 0.7, -r * 0.7],
    [-r * 0.7, -r * 0.7],
  ];
  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i]!;
    const h = evalBaseTerrainHeight(cx + d[0], cz + d[1], seed);
    if (h < minY) minY = h;
    if (h > maxY) maxY = h;
  }
  return { centerY, minY, maxY };
}

function pickClearCenterpiecePoint(
  sx: number,
  sz: number,
  seed: number,
  preferred: ReadonlyArray<readonly [number, number]>,
  minHighwayClearance: number,
): readonly [number, number] | null {
  for (let i = 0; i < preferred.length; i++) {
    const pt = preferred[i]!;
    const [x, z] = pt;
    if (isChasmAt(x, z, seed)) continue;
    if (getHighwayClearance(x, z, seed) < minHighwayClearance) continue;
    // Also verify cardinal flank clearance so anchor piers stay off highways and chasms
    if (
      isChasmAt(x + 24, z, seed) ||
      isChasmAt(x - 24, z, seed) ||
      isChasmAt(x, z + 24, seed) ||
      isChasmAt(x, z - 24, seed)
    ) {
      continue;
    }
    return pt;
  }
  // Safe fallback at sector center if highway clearance permits
  const ox = sx * SECTOR_SIZE;
  const oz = sz * SECTOR_SIZE;
  if (!isChasmAt(ox, oz, seed) && getHighwayClearance(ox, oz, seed) >= 28) {
    return [ox, oz];
  }
  return null;
}

/**
 * Deterministically assigns colossal 200m+ Regional Centerpieces on a 4x4-sector (640m) macro scale:
 * - Curated hero `tilted_halo_ring` in `(1, -2)` visibly towering on the spawn skyline (~340m NNE of spawn).
 * - 1 deterministic centerpiece per 4x4 region `(Math.floor(sx / 4), Math.floor(sz / 4))` placed on
 *   highway-free odd-odd sectors outside the 3x3 spawn ring and mapped cleanly by dominant biome.
 */
export function getRegionalCenterpieceForSector(
  sx: number,
  sz: number,
  biomeId: BiomeId,
  seed: number,
): RegionalCenterpieceMeta | null {
  // 1. Curated hero centerpiece in (1, -2) — colossal 208m-wide tilted broken halo ring visible from spawn
  if (sx === CURATED_HERO_SECTOR.sx && sz === CURATED_HERO_SECTOR.sz) {
    const heroCandidates: ReadonlyArray<readonly [number, number]> = [
      [148, -264],
      [156, -262],
      [140, -262],
      [166, -264],
      [152, -374],
      [168, -372],
    ];
    const picked = pickClearCenterpiecePoint(sx, sz, seed, heroCandidates, 28);
    if (!picked) return null;
    const [cx, cz] = picked;
    const groundY = evalBaseTerrainHeight(cx, cz, seed);
    const spec = CENTERPIECE_SPECS.tilted_halo_ring;
    return {
      id: `centerpiece_${sx}_${sz}_tilted_halo_ring`,
      kind: 'tilted_halo_ring',
      label: 'ORIGAMI HALO RING',
      sx,
      sz,
      center: [cx, groundY, cz],
      radius: spec.radius,
      peakHeight: spec.peakHeight,
      biomeId,
      yaw: 0.42, // Oblique 3/4 monumental hero framing from spawn (0, 36)
    };
  }

  // 2. 4x4 macro region placement (region (0, -1) is already served by curated (1, -2))
  const rx = Math.floor(sx / 4);
  const rz = Math.floor(sz / 4);
  if (rx === 0 && rz === -1) return null;

  // Never displace the curated 3x3 spawn ring
  if (Math.abs(sx) <= 1 && Math.abs(sz) <= 1) return null;

  // Pick 1 odd-odd sector inside the 4x4 region (odd-odd sectors have zero arterial highways & zero tunnels)
  const rawOdd: ReadonlyArray<readonly [number, number]> = [
    [rx * 4 + 1, rz * 4 + 1],
    [rx * 4 + 3, rz * 4 + 1],
    [rx * 4 + 1, rz * 4 + 3],
    [rx * 4 + 3, rz * 4 + 3],
  ];
  const oddCandidates = rawOdd.filter(([csx, csz]) => Math.abs(csx) > 1 || Math.abs(csz) > 1);

  if (oddCandidates.length === 0) return null;
  const pickIdx = Math.min(
    oddCandidates.length - 1,
    Math.floor(hash2D(rx * 23 + 5, rz * 37 - 11, seed + 7717) * oddCandidates.length),
  );
  const [targetSx, targetSz] = oddCandidates[pickIdx]!;
  if (sx !== targetSx || sz !== targetSz) return null;

  const ox = sx * SECTOR_SIZE;
  const oz = sz * SECTOR_SIZE;
  const jx = (hash2D(sx * 19 + 3, sz * 29 - 7, seed + 511) - 0.5) * 44;
  const jz = (hash2D(sx * 31 - 5, sz * 17 + 11, seed + 919) - 0.5) * 44;
  const localCandidates: ReadonlyArray<readonly [number, number]> = [
    [ox + jx, oz + jz],
    [ox + 18, oz - 14],
    [ox - 18, oz + 14],
    [ox + 22, oz + 18],
    [ox - 22, oz - 18],
  ];
  const picked = pickClearCenterpiecePoint(sx, sz, seed, localCandidates, 28);
  if (!picked) return null;

  const [cx, cz] = picked;
  const groundY = evalBaseTerrainHeight(cx, cz, seed);
  const kind = BIOME_TO_CENTERPIECE_KIND[biomeId];
  const spec = CENTERPIECE_SPECS[kind];
  const yaw = hash2D(sx * 17 + 3, sz * 29 + 7, seed + 7919) * Math.PI * 2;

  return {
    id: `centerpiece_${sx}_${sz}_${kind}`,
    kind,
    label: CENTERPIECE_KIND_LABELS[kind],
    sx,
    sz,
    center: [cx, groundY, cz],
    radius: spec.radius,
    peakHeight: spec.peakHeight,
    biomeId,
    yaw,
  };
}

/**
 * Checks whether world `(x, z)` lies within the core exclusion footprint of any regional
 * centerpiece in the current sector so megastructures, towers, and scatter never clip inside.
 */
export function isPointInCenterpiece(
  x: number,
  z: number,
  centerpieces: readonly RegionalCenterpieceMeta[],
  padding = 0,
): boolean {
  for (let i = 0; i < centerpieces.length; i++) {
    const cp = centerpieces[i]!;
    const dx = x - cp.center[0];
    const dz = z - cp.center[2];
    const r = cp.radius + padding;
    if (dx * dx + dz * dz < r * r) {
      return true;
    }
  }
  return false;
}

interface RingProfilePoint {
  readonly rOff: number;
  readonly aOff: number;
  readonly innerGlow: boolean;
}

/**
 * Emits a watertight, beveled segmented geometric ring (full 360° or broken open arc)
 * in a tilted plane around `ringCenterLocal`, with closed end-caps at any broken gap tips.
 */
function emitBeveledSegmentedRing(
  builder: VectorMeshBuilder,
  frame: CenterpieceFrame,
  opts: {
    readonly ringCenterLocal: Vec3;
    readonly radius: number;
    readonly radialWidth: number;
    readonly axialDepth: number;
    readonly segments: number;
    readonly tiltXRad: number;
    readonly horizontal?: boolean;
    readonly skipSegments?: ReadonlySet<number>;
    readonly outerStyle: SurfaceStyle;
    readonly innerGlowStyle: SurfaceStyle;
    readonly capStyle: SurfaceStyle;
  },
): void {
  const hr = opts.radialWidth * 0.5;
  const ha = opts.axialDepth * 0.5;
  const bev = Math.min(hr, ha) * 0.34;
  // 8-point CCW closed cross-section in (radial, axial) space
  const profile: readonly RingProfilePoint[] = [
    { rOff: hr, aOff: ha - bev, innerGlow: false },
    { rOff: hr, aOff: -ha + bev, innerGlow: false },
    { rOff: hr - bev, aOff: -ha, innerGlow: false },
    { rOff: -hr + bev, aOff: -ha, innerGlow: true },
    { rOff: -hr, aOff: -ha + bev, innerGlow: true },
    { rOff: -hr, aOff: ha - bev, innerGlow: true },
    { rOff: -hr + bev, aOff: ha, innerGlow: true },
    { rOff: hr - bev, aOff: ha, innerGlow: false },
  ];

  const cosT = Math.cos(opts.tiltXRad);
  const sinT = Math.sin(opts.tiltXRad);
  const [rcx, rcy, rcz] = opts.ringCenterLocal;

  const evalRingPt = (angle: number, rOff: number, aOff: number): Vec3 => {
    const r = opts.radius + rOff;
    if (opts.horizontal) {
      const lx = rcx + Math.cos(angle) * r;
      const lz = rcz + Math.sin(angle) * r;
      const ly = rcy + aOff;
      return toWorld(frame, lx, ly, lz);
    }
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    const pz = aOff;
    // Tilt around local X axis
    const ly = rcy + py * cosT - pz * sinT;
    const lz = rcz + py * sinT + pz * cosT;
    return toWorld(frame, rcx + px, ly, lz);
  };

  const n = opts.segments;
  const pCount = profile.length;
  const skip = opts.skipSegments;

  const emitCap = (angle: number, flip: boolean): void => {
    const center = evalRingPt(angle, 0, 0);
    const ring = profile.map((pt) => evalRingPt(angle, pt.rOff, pt.aOff));
    for (let k = 0; k < pCount; k++) {
      const a = ring[k]!;
      const b = ring[(k + 1) % pCount]!;
      if (flip) {
        builder.addTri(center, b, a, opts.capStyle);
      } else {
        builder.addTri(center, a, b, opts.capStyle);
      }
    }
  };

  for (let i = 0; i < n; i++) {
    if (skip?.has(i)) continue;
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const ring0 = profile.map((pt) => evalRingPt(a0, pt.rOff, pt.aOff));
    const ring1 = profile.map((pt) => evalRingPt(a1, pt.rOff, pt.aOff));

    for (let k = 0; k < pCount; k++) {
      const kn = (k + 1) % pCount;
      const style = profile[k]!.innerGlow && profile[kn]!.innerGlow ? opts.innerGlowStyle : opts.outerStyle;
      builder.addQuad(ring0[k]!, ring0[kn]!, ring1[kn]!, ring1[k]!, style, QUAD_EDGE_ALL);
    }

    // Emit watertight glowing fractured end-caps whenever an adjacent segment is broken open
    const prevIdx = (i - 1 + n) % n;
    const nextIdx = (i + 1) % n;
    if (skip?.has(prevIdx)) {
      emitCap(a0, false);
    }
    if (skip?.has(nextIdx)) {
      emitCap(a1, true);
    }
  }
}

/** Emits a centered destructible resonance crystal / stabilizer coil node in centerpiece frame. */
function emitDestructibleNode(
  ctx: SectorGenContext,
  frame: CenterpieceFrame,
  localId: string,
  localPos: Vec3,
  radius: number,
  scale: Vec3,
  style: SurfaceStyle,
  maxHp = 55,
): void {
  const worldPos = toWorld(frame, localPos[0], localPos[1], localPos[2]);
  const geom = buildCenteredLandmarkGeometry((b) => {
    b.addPolyhedron({
      center: [0, 0, 0],
      radius,
      kind: 'diamond',
      scale,
      style,
    });
  });
  ctx.addDestructiblePart({
    localId,
    kind: 'pylon',
    geometry: geom,
    position: worldPos,
    bounds: boxFromCenter(worldPos, [radius * scale[0], radius * scale[1], radius * scale[2]]),
    maxHp,
    baseColor: style.baseColor,
    glowColor: style.glowColor,
  });
}

/** Emits a horizontal closed-manifold drivable deck quad in centerpiece frame + PlateCollider. */
function emitStaticDrivableDeck(
  ctx: SectorGenContext,
  frame: CenterpieceFrame,
  cx: number,
  topY: number,
  cz: number,
  width: number,
  depth: number,
  thickness: number,
  topStyle: SurfaceStyle,
  underStyle: SurfaceStyle,
  biomeId: BiomeId,
): void {
  const hx = width * 0.5;
  const hz = depth * 0.5;
  const t0 = toWorld(frame, cx - hx, topY, cz + hz);
  const t1 = toWorld(frame, cx + hx, topY, cz + hz);
  const t2 = toWorld(frame, cx + hx, topY, cz - hz);
  const t3 = toWorld(frame, cx - hx, topY, cz - hz);

  const botY = topY - thickness;
  const b0 = toWorld(frame, cx - hx * 0.92, botY, cz - hz * 0.92);
  const b1 = toWorld(frame, cx + hx * 0.92, botY, cz - hz * 0.92);
  const b2 = toWorld(frame, cx + hx * 0.92, botY, cz + hz * 0.92);
  const b3 = toWorld(frame, cx - hx * 0.92, botY, cz + hz * 0.92);

  ctx.builder.addQuad(t0, t1, t2, t3, topStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b0, b1, b2, b3, underStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b3, b2, t1, t0, underStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b2, b1, t2, t1, underStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b1, b0, t3, t2, underStyle, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b0, b3, t0, t3, underStyle, QUAD_EDGE_ALL);

  ctx.addPlateCollider([t0, t1, t2, t3], 'plate', biomeId);
}

/**
 * Archetype 1: Colossal 208m-diameter Tilted Broken Halo Ring (tilted 26° into bedrock),
 * with beveled obsidian/magenta-cyan flange, luminous inner plasma arc, twin massive
 * ground anchor monolith buttresses rooted -14m deep, 148m open aerial flight ring, and
 * 4 destructible outer resonance nodes.
 */
function buildTiltedHaloRing(
  ctx: SectorGenContext,
  meta: RegionalCenterpieceMeta,
  frame: CenterpieceFrame,
): void {
  const obsidianFlange = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.magenta,
    circuitDensity: 0.44,
    emissiveStrength: 1.05,
    roughness: 0.14,
    edgeWidth: 1.25,
  });
  const innerPlasma = createSurfaceStyle({
    baseColor: [0.04, 0.12, 0.22],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.18,
    emissiveStrength: 2.55,
    roughness: 0.06,
    edgeWidth: 1.5,
  });
  const fractureCap = createSurfaceStyle({
    baseColor: [0.16, 0.04, 0.18],
    glowColor: PALETTE_GLOW.magenta,
    circuitDensity: 0.16,
    emissiveStrength: 2.75,
    roughness: 0.06,
    edgeWidth: 1.6,
  });
  const buttressStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.slate,
    glowColor: PALETTE_GLOW.violet,
    circuitDensity: 0.48,
    emissiveStrength: 0.92,
    roughness: 0.16,
    edgeWidth: 1.18,
  });

  const ringRadius = 96.0;
  const ringRadialW = 14.0;
  const ringDepth = 11.0;
  const tiltRad = (26 * Math.PI) / 180;
  const ringCenterY = 74.0;
  const ringCenterZ = 34.0; // Centers the twin ground anchor entries cleanly around local z = 0

  // 24-segment broken halo ring (segments 2, 3, 4 fractured open near upper-right crest!)
  const brokenGap = new Set<number>([2, 3, 4]);
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, ringCenterY, ringCenterZ],
    radius: ringRadius,
    radialWidth: ringRadialW,
    axialDepth: ringDepth,
    segments: 24,
    tiltXRad: tiltRad,
    skipSegments: brokenGap,
    outerStyle: obsidianFlange,
    innerGlowStyle: innerPlasma,
    capStyle: fractureCap,
  });

  // Secondary recessed inner plasma collar fin around the intact upper arc for 1km+ visibility
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, ringCenterY, ringCenterZ],
    radius: ringRadius - 10.5,
    radialWidth: 3.4,
    axialDepth: 3.6,
    segments: 24,
    tiltXRad: tiltRad,
    skipSegments: new Set<number>([1, 2, 3, 4, 5, 17, 18, 19]),
    outerStyle: innerPlasma,
    innerGlowStyle: innerPlasma,
    capStyle: fractureCap,
  });

  // Twin massive ground anchor monolith buttresses rooted -14m deep clamping the ring into bedrock
  const rootDepth = frame.baseY - frame.rootY;
  for (const side of [-1, 1] as const) {
    const bx = side * 42.0;
    const bz = -3.0;
    const buttressH = rootDepth + 44.0;
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, bx, -rootDepth, bz),
      height: buttressH,
      bottomRadius: [15.5, 12.5],
      topRadius: [8.0, 6.8],
      sides: 6,
      phaseAngle: frame.yaw + Math.PI / 6,
      topOffset: [-side * 4.2 * frame.cosY, 0, side * 4.2 * frame.sinY],
      capTop: true,
      capBottom: true,
      style: buttressStyle,
      capStyle: innerPlasma,
    });

    // Outer raking stabilizer fin beside each ground anchor monolith
    const finH = rootDepth + 26.0;
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, bx + side * 12.5, -rootDepth, bz + 3.0),
      height: finH,
      bottomRadius: [7.2, 6.2],
      topRadius: [2.8, 3.2],
      sides: 4,
      phaseAngle: frame.yaw + Math.PI / 4,
      topOffset: [-side * 7.5 * frame.cosY, 0, side * 7.5 * frame.sinY],
      capTop: true,
      capBottom: true,
      style: obsidianFlange,
      capStyle: fractureCap,
    });

    // 2 destructible outer resonance nodes mounted on each lower-flank shoulder (4 total)
    emitDestructibleNode(
      ctx,
      frame,
      `cp_halo_node_${side > 0 ? 'r' : 'l'}_lo`,
      [bx + side * 6.5, 22.0, bz - 5.5],
      2.6,
      [1.0, 1.45, 1.0],
      innerPlasma,
      55,
    );
    emitDestructibleNode(
      ctx,
      frame,
      `cp_halo_node_${side > 0 ? 'r' : 'l'}_hi`,
      [bx + side * 16.5, 44.0, bz + 12.0],
      2.8,
      [1.0, 1.5, 1.0],
      fractureCap,
      60,
    );
  }

  ctx.addCenterpiece(meta);
}

/**
 * Archetype 2: Sunken Mirror Crater (`R = 54m` stepped alabaster-and-obsidian circular
 * amphitheater terrace + soaring `165m`-tall hollow 4-fin Mirror Prism Spire with
 * high-sheen chrome inner facets triggering mirror ricochets & 4 open drive-through portals).
 */
function buildSunkenMirrorCrater(
  ctx: SectorGenContext,
  meta: RegionalCenterpieceMeta,
  frame: CenterpieceFrame,
): void {
  const alabaster = createSurfaceStyle({
    baseColor: PALETTE_BASE.alabaster,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.32,
    emissiveStrength: 0.82,
    roughness: 0.14,
    edgeWidth: 1.15,
  });
  const obsidianTrim = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.46,
    emissiveStrength: 1.05,
    roughness: 0.1,
    edgeWidth: 1.18,
  });
  const mirrorChrome = createSurfaceStyle({
    baseColor: [0.76, 0.86, 0.96],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.18,
    emissiveStrength: 1.85,
    roughness: 0.03,
    edgeWidth: 1.45,
  });
  const goldGlow = createSurfaceStyle({
    baseColor: [0.18, 0.13, 0.04],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.2,
    emissiveStrength: 2.35,
    roughness: 0.08,
    edgeWidth: 1.4,
  });

  const rootDepth = frame.baseY - frame.rootY;

  // 1. Central drivable mirror court slab (rooted -14m into bedrock) + concentric stepped amphitheater rim
  ctx.builder.addTaperedPrism({
    baseCenter: toWorld(frame, 0, -rootDepth, 0),
    height: rootDepth + 0.35,
    bottomRadius: 56.0,
    topRadius: 54.0,
    sides: 12,
    phaseAngle: frame.yaw,
    capTop: true,
    capBottom: true,
    style: obsidianTrim,
    capStyle: alabaster,
  });
  emitStaticDrivableDeck(ctx, frame, 0, 0.4, 0, 44.0, 44.0, 1.2, alabaster, obsidianTrim, meta.biomeId);

  // Outer stepped circular amphitheater terraces (8 terraced arcs, leaving 4 cardinal drive-in portals open!)
  const portalSkip = new Set<number>([0, 3, 6, 9]);
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, 2.2, 0],
    radius: 36.0,
    radialWidth: 11.0,
    axialDepth: 3.4,
    segments: 12,
    tiltXRad: 0,
    horizontal: true,
    skipSegments: portalSkip,
    outerStyle: alabaster,
    innerGlowStyle: obsidianTrim,
    capStyle: goldGlow,
  });
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, 5.2, 0],
    radius: 48.0,
    radialWidth: 11.5,
    axialDepth: 4.8,
    segments: 12,
    tiltXRad: 0,
    horizontal: true,
    skipSegments: portalSkip,
    outerStyle: alabaster,
    innerGlowStyle: goldGlow,
    capStyle: obsidianTrim,
  });

  // 2. Soaring 165m-tall hollow 4-fin Mirror Prism Spire on diagonal corners (open 22m central court & portals)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const fx = cosA * 22.0;
    const fz = sinA * 22.0;
    const leanWorldX = (-cosA * 10.5) * frame.cosY + (-sinA * 10.5) * frame.sinY;
    const leanWorldZ = -(-cosA * 10.5) * frame.sinY + (-sinA * 10.5) * frame.cosY;

    // Outer alabaster spire fin
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, fx, -rootDepth, fz),
      height: rootDepth + 165.0,
      bottomRadius: [7.6, 5.6],
      topRadius: [2.2, 1.8],
      sides: 6,
      phaseAngle: frame.yaw + a,
      topOffset: [leanWorldX, 0, leanWorldZ],
      capTop: true,
      capBottom: true,
      style: alabaster,
      capStyle: goldGlow,
    });

    // High-sheen chrome inner mirror prism blade facing the central court (triggers mirror ricochets!)
    const mx = cosA * 16.5;
    const mz = sinA * 16.5;
    const mirrorH = 38.0;
    const mirrorBase = toWorld(frame, mx, 0.2, mz);
    ctx.builder.addTaperedPrism({
      baseCenter: mirrorBase,
      height: mirrorH,
      bottomRadius: [4.2, 2.4],
      topRadius: [3.2, 1.8],
      sides: 6,
      phaseAngle: frame.yaw + a,
      capTop: true,
      capBottom: true,
      style: mirrorChrome,
      capStyle: mirrorChrome,
    });

    // Register exact bounding box as `mirror_monolith` so SectorManager.raycastWorld returns surfaceClass: 'mirror'
    const mirrorCenter = toWorld(frame, mx, mirrorH * 0.5 + 0.2, mz);
    ctx.addStructuralNode(
      `cp_mirror_fin_${i}`,
      'mirror_monolith',
      boxFromCenter(mirrorCenter, [5.0, mirrorH * 0.52, 5.0]),
      null,
    );

    // 4 destructible golden obelisk resonance nodes perched on the outer amphitheater terrace
    emitDestructibleNode(
      ctx,
      frame,
      `cp_crater_node_${i}`,
      [cosA * 46.5, 10.2, sinA * 46.5],
      2.3,
      [0.95, 1.55, 0.95],
      goldGlow,
      50,
    );
  }

  // 3. Elevated golden-chrome spire collar rings at +52m, +104m, and +150m
  for (const [ry, rad, rw] of [
    [52.0, 21.0, 4.2],
    [104.0, 17.5, 3.8],
    [150.0, 13.5, 3.4],
  ] as const) {
    emitBeveledSegmentedRing(ctx.builder, frame, {
      ringCenterLocal: [0, ry, 0],
      radius: rad,
      radialWidth: rw,
      axialDepth: 3.4,
      segments: 12,
      tiltXRad: 0,
      horizontal: true,
      outerStyle: obsidianTrim,
      innerGlowStyle: goldGlow,
      capStyle: goldGlow,
    });
  }

  ctx.addCenterpiece(meta);
}

/**
 * Archetype 3: Towering 175m-tall Hollow-Core Citadel framed by 4 massive corner mega-pylons
 * around a 38m-wide open vertical central light-well, linked by drivable elevated cross-skyways
 * (+24m, +52m) and destructible core energy trusses.
 */
function buildHollowCoreCitadel(
  ctx: SectorGenContext,
  meta: RegionalCenterpieceMeta,
  frame: CenterpieceFrame,
): void {
  const monolith = createSurfaceStyle({
    baseColor: PALETTE_BASE.deepVoid,
    glowColor: [0.36, 0.56, 1.0],
    circuitDensity: 0.54,
    emissiveStrength: 1.0,
    roughness: 0.14,
    edgeWidth: 1.15,
  });
  const cyanFrame = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.42,
    emissiveStrength: 1.48,
    roughness: 0.1,
    edgeWidth: 1.28,
  });
  const skyDeckTop = createSurfaceStyle({
    baseColor: PALETTE_BASE.slate,
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.36,
    emissiveStrength: 1.15,
    roughness: 0.12,
    edgeWidth: 1.1,
  });
  const trussGlow = createSurfaceStyle({
    baseColor: [0.06, 0.1, 0.24],
    glowColor: [0.36, 0.56, 1.0],
    circuitDensity: 0.2,
    emissiveStrength: 2.4,
    roughness: 0.08,
    edgeWidth: 1.45,
  });

  const rootDepth = frame.baseY - frame.rootY;
  const cornerDist = 27.0; // Inner clear well = 54 - 13 = 41m (>= 38m!)

  // 1. 4 massive 175m-tall corner mega-pylons rooted -14m deep into bedrock
  const corners: ReadonlyArray<readonly [number, number]> = [
    [-cornerDist, -cornerDist],
    [cornerDist, -cornerDist],
    [cornerDist, cornerDist],
    [-cornerDist, cornerDist],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [kx, kz] = corners[i]!;
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, kx, -rootDepth, kz),
      height: rootDepth + 175.0,
      bottomRadius: [9.2, 9.2],
      topRadius: [5.4, 5.4],
      sides: 4,
      phaseAngle: frame.yaw + Math.PI / 4,
      capTop: true,
      capBottom: true,
      style: monolith,
      capStyle: cyanFrame,
    });
    // Crown antenna spire fin atop each corner mega-pylon
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, kx, 175.0, kz),
      height: 14.0,
      bottomRadius: 3.4,
      topRadius: 0.5,
      sides: 4,
      phaseAngle: frame.yaw + Math.PI / 4,
      capTop: true,
      capBottom: true,
      style: cyanFrame,
      capStyle: trussGlow,
    });
  }

  // 2. Elevated drivable perimeter cross-skyways at +24m and +52m (open central vertical flight well!)
  for (const skyY of [24.0, 52.0] as const) {
    emitStaticDrivableDeck(ctx, frame, 0, skyY, -cornerDist, 42.0, 8.6, 1.4, skyDeckTop, cyanFrame, meta.biomeId);
    emitStaticDrivableDeck(ctx, frame, 0, skyY, cornerDist, 42.0, 8.6, 1.4, skyDeckTop, cyanFrame, meta.biomeId);
    emitStaticDrivableDeck(ctx, frame, -cornerDist, skyY, 0, 8.6, 42.0, 1.4, skyDeckTop, cyanFrame, meta.biomeId);
    emitStaticDrivableDeck(ctx, frame, cornerDist, skyY, 0, 8.6, 42.0, 1.4, skyDeckTop, cyanFrame, meta.biomeId);
  }

  // 3. Upper monolithic structural perimeter girders at +108m and +160m
  for (const beamY of [108.0, 160.0] as const) {
    for (const side of [-1, 1] as const) {
      ctx.builder.addBox({
        center: toWorld(frame, 0, beamY, side * cornerDist),
        size: [46.0, 5.4, 5.8],
        rotation: [0, frame.yaw, 0],
        style: cyanFrame,
      });
      ctx.builder.addBox({
        center: toWorld(frame, side * cornerDist, beamY, 0),
        size: [5.8, 5.4, 46.0],
        rotation: [0, frame.yaw, 0],
        style: cyanFrame,
      });
    }
  }

  // 4. Destructible core energy trusses along the 4 inner faces (leaving central 28m shaft clear!)
  const trussSides: ReadonlyArray<readonly [number, number, number, string]> = [
    [0, 16.5, -21.0, 'n'],
    [0, 16.5, 21.0, 's'],
    [-21.0, 38.0, 0, 'w'],
    [21.0, 38.0, 0, 'e'],
  ];
  for (const [tx, ty, tz, tag] of trussSides) {
    const isNS = tag === 'n' || tag === 's';
    const worldPos = toWorld(frame, tx, ty, tz);
    const geom = buildCenteredLandmarkGeometry((b) => {
      b.addTrussSpan({
        start: isNS ? [-14, 0, 0] : [0, 0, -14],
        end: isNS ? [14, 0, 0] : [0, 0, 14],
        width: 2.2,
        height: 2.6,
        segments: 5,
        style: trussGlow,
      });
    });
    ctx.addDestructiblePart({
      localId: `cp_citadel_truss_${tag}`,
      kind: 'truss',
      geometry: geom,
      position: worldPos,
      rotation: [0, frame.yaw, 0],
      bounds: boxFromCenter(worldPos, [15, 2.2, 15]),
      maxHp: 75,
      baseColor: trussGlow.baseColor,
      glowColor: trussGlow.glowColor,
    });
  }

  ctx.addCenterpiece(meta);
}

/**
 * Archetype 4: Forge Crucible Gorge — twin 160m-tall leaning monolithic smelter pylons
 * straddling a glowing forge core conduit, spanned by tiered industrial cross-gantries
 * (+24m drivable deck, +66m, +116m) and elevated halo rings (+94m, +140m).
 */
function buildForgeCrucibleGorge(
  ctx: SectorGenContext,
  meta: RegionalCenterpieceMeta,
  frame: CenterpieceFrame,
): void {
  const basaltIron = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.48,
    emissiveStrength: 1.05,
    roughness: 0.16,
    edgeWidth: 1.2,
  });
  const forgeCrimson = createSurfaceStyle({
    baseColor: [0.16, 0.04, 0.04],
    glowColor: PALETTE_GLOW.hotOrange,
    circuitDensity: 0.34,
    emissiveStrength: 1.95,
    roughness: 0.1,
    edgeWidth: 1.38,
  });
  const moltenCore = createSurfaceStyle({
    baseColor: [0.24, 0.1, 0.02],
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.18,
    emissiveStrength: 2.65,
    roughness: 0.06,
    edgeWidth: 1.55,
  });
  const deckSteel = createSurfaceStyle({
    baseColor: PALETTE_BASE.slate,
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.38,
    emissiveStrength: 1.12,
    roughness: 0.14,
    edgeWidth: 1.1,
  });

  const rootDepth = frame.baseY - frame.rootY;

  // 1. Twin 160m-tall inward-leaning monolithic smelter pylons rooted -14m deep into bedrock
  for (const side of [-1, 1] as const) {
    const px = side * 30.0;
    const leanIn = -side * 10.5;
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, px, -rootDepth, 0),
      height: rootDepth + 160.0,
      bottomRadius: [12.5, 16.5],
      topRadius: [6.4, 8.8],
      sides: 6,
      phaseAngle: frame.yaw,
      topOffset: [leanIn * frame.cosY, 0, -leanIn * frame.sinY],
      capTop: true,
      capBottom: true,
      style: basaltIron,
      capStyle: moltenCore,
    });

    // External raking smelter heat-sink buttress fin
    ctx.builder.addTaperedPrism({
      baseCenter: toWorld(frame, px + side * 12.0, -rootDepth, 0),
      height: rootDepth + 92.0,
      bottomRadius: [6.2, 9.5],
      topRadius: [2.6, 4.2],
      sides: 4,
      phaseAngle: frame.yaw + Math.PI / 4,
      topOffset: [-side * 11.0 * frame.cosY, 0, side * 11.0 * frame.sinY],
      capTop: true,
      capBottom: true,
      style: forgeCrimson,
      capStyle: moltenCore,
    });

    // 4 destructible molten-amber Forge Stabilizer Coils on the lower pylon shoulders
    for (const zSign of [-1, 1] as const) {
      emitDestructibleNode(
        ctx,
        frame,
        `cp_forge_coil_${side > 0 ? 'e' : 'w'}_${zSign > 0 ? 's' : 'n'}`,
        [px - side * 7.0, 26.0, zSign * 14.5],
        2.6,
        [1.0, 1.5, 1.0],
        moltenCore,
        55,
      );
    }
  }

  // 2. Glowing Forge Core Conduit suspended above an 18m-tall drive-through ground portal!
  ctx.builder.addTaperedPrism({
    baseCenter: toWorld(frame, 0, 19.0, 0),
    height: 132.0,
    bottomRadius: 4.8,
    topRadius: 3.4,
    sides: 6,
    phaseAngle: frame.yaw,
    capTop: true,
    capBottom: true,
    style: moltenCore,
    capStyle: forgeCrimson,
  });

  // 3. Tiered industrial cross-gantries (+24m drivable bridge deck, +66m, +116m)
  emitStaticDrivableDeck(ctx, frame, 0, 24.0, 0, 48.0, 12.0, 1.6, deckSteel, forgeCrimson, meta.biomeId);
  for (const [gy, spanW] of [
    [66.0, 46.0],
    [116.0, 40.0],
  ] as const) {
    ctx.builder.addBox({
      center: toWorld(frame, 0, gy, 0),
      size: [spanW, 4.4, 9.5],
      rotation: [0, frame.yaw, 0],
      style: basaltIron,
    });
  }

  // 4. Twin elevated Forge Halo Rings encircling the upper crucible summit (+94m & +140m)
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, 94.0, 0],
    radius: 26.5,
    radialWidth: 4.8,
    axialDepth: 4.0,
    segments: 16,
    tiltXRad: 0,
    horizontal: true,
    outerStyle: forgeCrimson,
    innerGlowStyle: moltenCore,
    capStyle: moltenCore,
  });
  emitBeveledSegmentedRing(ctx.builder, frame, {
    ringCenterLocal: [0, 140.0, 0],
    radius: 20.5,
    radialWidth: 4.0,
    axialDepth: 3.6,
    segments: 16,
    tiltXRad: 0,
    horizontal: true,
    outerStyle: basaltIron,
    innerGlowStyle: moltenCore,
    capStyle: moltenCore,
  });

  ctx.addCenterpiece(meta);
}

/**
 * Emits a specific Regional Centerpiece meta directly into `ctx` (used both by sector
 * generation and by deterministic unit tests auditing all 4 monumental archetypes).
 */
export function emitRegionalCenterpieceAt(
  ctx: SectorGenContext,
  meta: RegionalCenterpieceMeta,
): void {
  const fp = sampleFootprintRange(meta.center[0], meta.center[2], meta.radius, ctx.seed);
  const baseY = meta.kind === 'tilted_halo_ring' ? fp.centerY : fp.maxY + 0.45;
  const rootY = fp.minY - 14.5;
  const frame: CenterpieceFrame = {
    cx: meta.center[0],
    baseY,
    rootY,
    cz: meta.center[2],
    cosY: Math.cos(meta.yaw),
    sinY: Math.sin(meta.yaw),
    yaw: meta.yaw,
  };

  if (meta.kind === 'tilted_halo_ring') {
    buildTiltedHaloRing(ctx, meta, frame);
  } else if (meta.kind === 'sunken_mirror_crater') {
    buildSunkenMirrorCrater(ctx, meta, frame);
  } else if (meta.kind === 'hollow_core_citadel') {
    buildHollowCoreCitadel(ctx, meta, frame);
  } else {
    buildForgeCrucibleGorge(ctx, meta, frame);
  }
}

/**
 * Emits the Colossal Regional Centerpiece assigned to `(ctx.sx, ctx.sz)` if one exists.
 */
export function emitSectorRegionalCenterpiece(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): RegionalCenterpieceMeta | null {
  const meta = getRegionalCenterpieceForSector(ctx.sx, ctx.sz, biomeId, ctx.seed);
  if (!meta) return null;
  if (ctx.isInsideTunnel(meta.center[0], meta.center[2], meta.radius * 0.5)) {
    return null;
  }
  emitRegionalCenterpieceAt(ctx, meta);
  return meta;
}

/** Accent CSS color per centerpiece archetype for Minimap & Tactical World Map rendering. */
export function centerpieceAccentCss(kind: RegionalCenterpieceKind): string {
  switch (kind) {
    case 'tilted_halo_ring':
      return '#ff3ea5';
    case 'sunken_mirror_crater':
      return '#ffd25a';
    case 'hollow_core_citadel':
      return '#52a8ff';
    case 'forge_crucible_gorge':
      return '#ff861a';
  }
}

/** Convenience helper converting an RgbTuple glow accent for external tooling/tests. */
export function centerpieceGlowRgb(kind: RegionalCenterpieceKind): RgbTuple {
  switch (kind) {
    case 'tilted_halo_ring':
      return PALETTE_GLOW.magenta;
    case 'sunken_mirror_crater':
      return PALETTE_GLOW.gold;
    case 'hollow_core_citadel':
      return [0.36, 0.56, 1.0];
    case 'forge_crucible_gorge':
      return PALETTE_GLOW.amber;
  }
}
