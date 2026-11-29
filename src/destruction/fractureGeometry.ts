import * as THREE from 'three';
import {
  EDGE_01,
  EDGE_12,
  EDGE_20,
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';

/** Blazing molten white-orange HDR laser-sliced cut edge glow color. */
export const HOT_CUT_GLOW_COLOR: RgbTuple = [1.0, 0.52, 0.14];

/** Superheated dark ember albedo beneath freshly sheared cut faces. */
export const HOT_CUT_BASE_COLOR: RgbTuple = [0.22, 0.06, 0.01];

/** Canonical sheared-cut surface style contrasting against glossy obsidian/alabaster exteriors. */
export const HOT_CUT_STYLE: SurfaceStyle = createSurfaceStyle({
  baseColor: HOT_CUT_BASE_COLOR,
  glowColor: HOT_CUT_GLOW_COLOR,
  circuitDensity: 0.16,
  emissiveStrength: 2.4,
  roughness: 0.24,
  edgeWidth: 1.6,
});

export const SHARD_VARIANT_COUNT = 8;

export type ShardPaletteGroup = 'dark' | 'light' | 'forge';

export interface ShardVariantSpec {
  readonly index: number;
  readonly paletteGroup: ShardPaletteGroup;
  readonly geometry: THREE.BufferGeometry;
}

export interface ShardGeometryLibrary {
  readonly variants: readonly ShardVariantSpec[];
  readonly geometries: readonly THREE.BufferGeometry[];
  pickVariantIndex(paletteGroup: ShardPaletteGroup, slotIndex: number): number;
  dispose(): void;
}

/**
 * Emits a convex planar N-gon cap (3 <= N <= 5) with perimeter-only glowing edges
 * (interior fan diagonals masked out so crisp faceted slabs never show internal seams).
 */
function addFractureCap(
  builder: VectorMeshBuilder,
  verts: readonly Vec3[],
  style: SurfaceStyle,
): void {
  const n = verts.length;
  if (n === 3) {
    builder.addTri(verts[0]!, verts[1]!, verts[2]!, style, EDGE_ALL_TRI);
    return;
  }
  if (n === 4) {
    builder.addQuad(verts[0]!, verts[1]!, verts[2]!, verts[3]!, style, QUAD_EDGE_ALL);
    return;
  }
  // N >= 5: fan from vertex 0, masking interior chords
  for (let i = 1; i < n - 1; i++) {
    const mask =
      (i === 1 ? EDGE_01 : 0) |
      EDGE_12 |
      (i === n - 2 ? EDGE_20 : 0);
    builder.addTri(verts[0]!, verts[i]!, verts[i + 1]!, style, mask);
  }
}

/**
 * Constructs a razor-sharp faceted polygonal wedge / sheared vector slab shard
 * (zero voxels). Exterior faces retain the structure's glossy obsidian/alabaster
 * albedo and biome accent glow, while freshly laser-sliced cut planes blaze hot
 * molten white-orange HDR (`aGlowColor = [1.0, 0.52, 0.14]`, `emissiveStrength = 2.4`).
 */
export function buildFractureShardGeometry(
  width: number,
  height: number,
  depth: number,
  exteriorBaseColor: RgbTuple,
  exteriorGlowColor: RgbTuple,
  seed: number,
): THREE.BufferGeometry {
  const safeW = Math.max(0.25, width);
  const safeH = Math.max(0.22, height);
  const safeD = Math.max(0.25, depth);

  const rng = new SeededRandom(mixHash32(seed | 0));
  const builder = new VectorMeshBuilder();

  const exteriorStyle = createSurfaceStyle({
    baseColor: exteriorBaseColor,
    glowColor: exteriorGlowColor,
    circuitDensity: 0.44,
    emissiveStrength: 0.96,
    roughness: 0.13,
    edgeWidth: 1.0,
  });

  // 3-, 4-, or 5-sided asymmetric sharp convex polygon footprint (CCW viewed from +Y)
  const sides = 3 + (Math.abs(seed | 0) % 3);
  const basePhase = rng.range(0, Math.PI * 2);
  const halfW = safeW * 0.5;
  const halfH = safeH * 0.5;
  const halfD = safeD * 0.5;

  // Slanted laser-shear cut planes for dramatic angular shards & knife-edge wedges
  const slopeTopX = rng.range(-0.34, 0.34) * (safeH / safeW);
  const slopeTopZ = rng.range(-0.34, 0.34) * (safeH / safeD);
  const slopeBotX = rng.range(-0.28, 0.28) * (safeH / safeW);
  const slopeBotZ = rng.range(-0.28, 0.28) * (safeH / safeD);
  const topShrink = rng.range(0.58, 0.94);
  const shearShiftX = rng.range(-0.22, 0.22) * safeW;
  const shearShiftZ = rng.range(-0.22, 0.22) * safeD;

  const botRing: Vec3[] = [];
  const topRing: Vec3[] = [];
  const sectorSpan = (Math.PI * 2) / sides;

  for (let i = 0; i < sides; i++) {
    // Keep angular jitter bounded within ±24% of sectorSpan so polygon stays strictly convex
    const angle = basePhase + sectorSpan * (i + rng.range(-0.22, 0.22));
    const rScale = rng.range(0.68, 1.12);
    const bx = Math.cos(angle) * halfW * rScale;
    const bz = -Math.sin(angle) * halfD * rScale;

    const tx = bx * topShrink + shearShiftX;
    const tz = bz * topShrink + shearShiftZ;

    let by = -halfH + slopeBotX * bx + slopeBotZ * bz;
    let ty = halfH + slopeTopX * tx + slopeTopZ * tz;

    // Guarantee non-degenerate vertical bevel thickness at every shard corner
    const minThickness = safeH * 0.26;
    if (ty - by < minThickness) {
      const mid = (ty + by) * 0.5;
      by = mid - minThickness * 0.5;
      ty = mid + minThickness * 0.5;
    }

    botRing.push([bx, by, bz]);
    topRing.push([tx, ty, tz]);
  }

  // Top cap (+Y outward): freshly sheared molten cut face on odd seeds, glossy exterior on even
  const topIsCut = (Math.abs(seed | 0) & 1) === 1;
  addFractureCap(builder, topRing, topIsCut ? HOT_CUT_STYLE : exteriorStyle);

  // Bottom cap (-Y outward): always freshly sheared molten-orange laser cut face
  const botReversed: Vec3[] = [botRing[0]!];
  for (let i = sides - 1; i >= 1; i--) {
    botReversed.push(botRing[i]!);
  }
  addFractureCap(builder, botReversed, HOT_CUT_STYLE);

  // Faceted perimeter walls: alternate blazing laser-sheared faces with glossy exterior armor
  const cutOffset = Math.abs(seed | 0) % sides;
  const cutCount = Math.max(1, Math.ceil(sides * 0.5));
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const rel = (i - cutOffset + sides) % sides;
    const isCutFace = rel < cutCount;
    builder.addQuad(
      botRing[i]!,
      botRing[next]!,
      topRing[next]!,
      topRing[i]!,
      isCutFace ? HOT_CUT_STYLE : exteriorStyle,
      QUAD_EDGE_ALL,
    );
  }

  return builder.toBufferGeometry();
}

interface ShardPreset {
  size: readonly [number, number, number];
  baseColor: RgbTuple;
  glowColor: RgbTuple;
  paletteGroup: ShardPaletteGroup;
  seedOffset: number;
}

const SHARED_SHARD_PRESETS: readonly ShardPreset[] = [
  // Dark obsidian + cyan/magenta/violet (Origami Reach & The Lattice)
  { size: [1.9, 0.72, 1.35], baseColor: PALETTE_BASE.obsidian, glowColor: PALETTE_GLOW.cyan, paletteGroup: 'dark', seedOffset: 101 },
  { size: [2.35, 0.55, 0.95], baseColor: PALETTE_BASE.obsidian, glowColor: PALETTE_GLOW.magenta, paletteGroup: 'dark', seedOffset: 202 },
  { size: [1.45, 1.35, 1.15], baseColor: PALETTE_BASE.slate, glowColor: PALETTE_GLOW.violet, paletteGroup: 'dark', seedOffset: 303 },
  { size: [2.6, 0.42, 1.6], baseColor: PALETTE_BASE.titanium, glowColor: PALETTE_GLOW.iceWhite, paletteGroup: 'dark', seedOffset: 404 },
  // Luminous Alabaster Archive ceramic slabs
  { size: [2.05, 0.68, 1.45], baseColor: PALETTE_BASE.alabaster, glowColor: PALETTE_GLOW.gold, paletteGroup: 'light', seedOffset: 505 },
  { size: [1.55, 1.28, 1.1], baseColor: [0.76, 0.78, 0.84], glowColor: PALETTE_GLOW.violet, paletteGroup: 'light', seedOffset: 606 },
  // Overclock Forge charcoal + molten amber shards
  { size: [2.2, 0.8, 1.2], baseColor: PALETTE_BASE.charcoal, glowColor: PALETTE_GLOW.amber, paletteGroup: 'forge', seedOffset: 707 },
  { size: [1.75, 1.15, 0.95], baseColor: PALETTE_BASE.obsidian, glowColor: PALETTE_GLOW.hotOrange, paletteGroup: 'forge', seedOffset: 808 },
];

/**
 * Classifies a structure's base/glow colors into a matching pre-built shard palette group.
 */
export function classifyShardPalette(baseColor: RgbTuple, glowColor: RgbTuple): ShardPaletteGroup {
  const lum = baseColor[0] * 0.2126 + baseColor[1] * 0.7152 + baseColor[2] * 0.0722;
  if (lum > 0.4) return 'light';
  if (glowColor[0] > 0.85 && glowColor[1] > 0.2 && glowColor[2] < 0.25) return 'forge';
  return 'dark';
}

/**
 * Pre-builds the shared library of 8 crisp polygonal fracture shard geometries at boot.
 * Spawning dozens of tumbling shards incurs ZERO runtime geometry allocations and ZERO shader compiles.
 */
export function createSharedShardLibrary(baseSeed = 9103): ShardGeometryLibrary {
  const variants: ShardVariantSpec[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const byGroup: Record<ShardPaletteGroup, number[]> = {
    dark: [],
    light: [],
    forge: [],
  };

  for (let i = 0; i < SHARED_SHARD_PRESETS.length; i++) {
    const preset = SHARED_SHARD_PRESETS[i]!;
    const geom = buildFractureShardGeometry(
      preset.size[0],
      preset.size[1],
      preset.size[2],
      preset.baseColor,
      preset.glowColor,
      baseSeed + preset.seedOffset,
    );
    variants.push({
      index: i,
      paletteGroup: preset.paletteGroup,
      geometry: geom,
    });
    geometries.push(geom);
    byGroup[preset.paletteGroup].push(i);
  }

  return {
    variants,
    geometries,
    pickVariantIndex(paletteGroup: ShardPaletteGroup, slotIndex: number): number {
      const groupIndices = byGroup[paletteGroup];
      if (groupIndices.length === 0) return Math.abs(slotIndex) % variants.length;
      return groupIndices[Math.abs(slotIndex) % groupIndices.length]!;
    },
    dispose(): void {
      for (const geom of geometries) {
        geom.dispose();
      }
    },
  };
}
