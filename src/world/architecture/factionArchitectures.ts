import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type { FactionId } from '../../factions/index.ts';

/** Canonical variant index (3 distinct silhouettes per faction = 12 landmarks). */
export type FactionLandmarkVariantIndex = 0 | 1 | 2;

/** Named architectural archetype IDs across all 4 Glow factions. */
export type FactionLandmarkArchetypeId =
  | 'origami_spire'
  | 'folded_arch'
  | 'crystal_crest'
  | 'hollow_megacube'
  | 'cantilever_monolith'
  | 'grid_pylon_array'
  | 'foundry_bastion'
  | 'slag_arch'
  | 'crucible_silo'
  | 'astrolabe_obelisk'
  | 'sanctuary_dome'
  | 'harmonic_monolith';

/** Ordered landmark variants per faction (index 0, 1, 2). */
export const FACTION_LANDMARK_VARIANTS: Readonly<
  Record<
    FactionId,
    readonly [FactionLandmarkArchetypeId, FactionLandmarkArchetypeId, FactionLandmarkArchetypeId]
  >
> = Object.freeze({
  weavers: ['origami_spire', 'folded_arch', 'crystal_crest'] as const,
  architects: ['hollow_megacube', 'cantilever_monolith', 'grid_pylon_array'] as const,
  reclaimers: ['foundry_bastion', 'slag_arch', 'crucible_silo'] as const,
  archivists: ['astrolabe_obelisk', 'sanctuary_dome', 'harmonic_monolith'] as const,
});

/** Minimum guaranteed unobstructed drive-through width (meters) of every Border Checkpoint. */
export const BORDER_CHECKPOINT_CLEAR_SPAN = 26;
/** Minimum guaranteed unobstructed vertical headroom (meters) under every Border Checkpoint. */
export const BORDER_CHECKPOINT_CLEAR_HEIGHT = 18;
/** Canonical cathedral ring radius (meters) of the Central Neutral Nexus Sanctuary. */
export const NEUTRAL_NEXUS_RING_RADIUS = 48;
/** Target height (meters) of frontier Perimeter Beacon Pylons. */
export const BORDER_PYLON_TARGET_HEIGHT = 24;

export interface FactionArchitecturePalette {
  readonly primary: SurfaceStyle;
  readonly secondary: SurfaceStyle;
  readonly accent: SurfaceStyle;
  readonly glow: SurfaceStyle;
}

const WEAVER_GLACIER_DARK: RgbTuple = [0.045, 0.105, 0.148];
const WEAVER_SLATE_ICE: RgbTuple = [0.075, 0.155, 0.21];
const WEAVER_VOID: RgbTuple = [0.022, 0.048, 0.072];

const ARCHITECT_OBSIDIAN: RgbTuple = [0.038, 0.045, 0.088];
const ARCHITECT_TITANIUM: RgbTuple = [0.11, 0.14, 0.22];
const ARCHITECT_VOID: RgbTuple = [0.018, 0.024, 0.052];

const RECLAIMER_ARMOR: RgbTuple = [0.052, 0.055, 0.072];
const RECLAIMER_IRON: RgbTuple = [0.095, 0.088, 0.102];
const RECLAIMER_SOOT: RgbTuple = [0.024, 0.022, 0.028];

const ARCHIVIST_ALABASTER: RgbTuple = PALETTE_BASE.alabaster;
const ARCHIVIST_MARBLE_TRIM: RgbTuple = [0.72, 0.75, 0.8];
const ARCHIVIST_SLATE_INLAY: RgbTuple = [0.1, 0.12, 0.17];

const NEUTRAL_SILVER: RgbTuple = [0.82, 0.86, 0.91];
const NEUTRAL_TITANIUM: RgbTuple = [0.22, 0.26, 0.32];
const NEUTRAL_DARK: RgbTuple = [0.06, 0.075, 0.105];

const WEAVER_CYAN_GLOW: RgbTuple = [0.1804, 0.902, 1.0];
const ARCHITECT_VIOLET_GLOW: RgbTuple = [0.6078, 0.4196, 1.0];
const RECLAIMER_EMBER_GLOW: RgbTuple = [1.0, 0.3529, 0.1647];
const ARCHIVIST_SOLAR_GLOW: RgbTuple = [0.9608, 0.8157, 0.3804];

const FACTION_PALETTES: Readonly<Record<FactionId, FactionArchitecturePalette>> = Object.freeze({
  weavers: {
    primary: createSurfaceStyle({
      baseColor: WEAVER_GLACIER_DARK,
      glowColor: WEAVER_CYAN_GLOW,
      circuitDensity: 0.44,
      emissiveStrength: 1.28,
      roughness: 0.14,
      edgeWidth: 1.15,
    }),
    secondary: createSurfaceStyle({
      baseColor: WEAVER_SLATE_ICE,
      glowColor: WEAVER_CYAN_GLOW,
      circuitDensity: 0.52,
      emissiveStrength: 1.5,
      roughness: 0.12,
      edgeWidth: 1.25,
    }),
    accent: createSurfaceStyle({
      baseColor: WEAVER_VOID,
      glowColor: PALETTE_GLOW.iceWhite,
      circuitDensity: 0.6,
      emissiveStrength: 1.72,
      roughness: 0.1,
      edgeWidth: 1.35,
    }),
    glow: createSurfaceStyle({
      baseColor: WEAVER_SLATE_ICE,
      glowColor: WEAVER_CYAN_GLOW,
      circuitDensity: 0.72,
      emissiveStrength: 2.35,
      roughness: 0.08,
      edgeWidth: 1.55,
    }),
  },
  architects: {
    primary: createSurfaceStyle({
      baseColor: ARCHITECT_OBSIDIAN,
      glowColor: ARCHITECT_VIOLET_GLOW,
      circuitDensity: 0.56,
      emissiveStrength: 1.2,
      roughness: 0.14,
      edgeWidth: 1.12,
    }),
    secondary: createSurfaceStyle({
      baseColor: ARCHITECT_TITANIUM,
      glowColor: ARCHITECT_VIOLET_GLOW,
      circuitDensity: 0.62,
      emissiveStrength: 1.52,
      roughness: 0.12,
      edgeWidth: 1.24,
    }),
    accent: createSurfaceStyle({
      baseColor: ARCHITECT_VOID,
      glowColor: PALETTE_GLOW.iceWhite,
      circuitDensity: 0.5,
      emissiveStrength: 1.65,
      roughness: 0.1,
      edgeWidth: 1.3,
    }),
    glow: createSurfaceStyle({
      baseColor: ARCHITECT_TITANIUM,
      glowColor: ARCHITECT_VIOLET_GLOW,
      circuitDensity: 0.78,
      emissiveStrength: 2.4,
      roughness: 0.08,
      edgeWidth: 1.55,
    }),
  },
  reclaimers: {
    primary: createSurfaceStyle({
      baseColor: RECLAIMER_ARMOR,
      glowColor: RECLAIMER_EMBER_GLOW,
      circuitDensity: 0.48,
      emissiveStrength: 1.18,
      roughness: 0.2,
      edgeWidth: 1.12,
    }),
    secondary: createSurfaceStyle({
      baseColor: RECLAIMER_IRON,
      glowColor: RECLAIMER_EMBER_GLOW,
      circuitDensity: 0.54,
      emissiveStrength: 1.48,
      roughness: 0.18,
      edgeWidth: 1.24,
    }),
    accent: createSurfaceStyle({
      baseColor: RECLAIMER_SOOT,
      glowColor: PALETTE_GLOW.hotOrange,
      circuitDensity: 0.64,
      emissiveStrength: 1.88,
      roughness: 0.14,
      edgeWidth: 1.38,
    }),
    glow: createSurfaceStyle({
      baseColor: RECLAIMER_SOOT,
      glowColor: RECLAIMER_EMBER_GLOW,
      circuitDensity: 0.76,
      emissiveStrength: 2.5,
      roughness: 0.09,
      edgeWidth: 1.6,
    }),
  },
  archivists: {
    primary: createSurfaceStyle({
      baseColor: ARCHIVIST_ALABASTER,
      glowColor: ARCHIVIST_SOLAR_GLOW,
      circuitDensity: 0.3,
      emissiveStrength: 0.96,
      roughness: 0.17,
      edgeWidth: 1.05,
    }),
    secondary: createSurfaceStyle({
      baseColor: ARCHIVIST_MARBLE_TRIM,
      glowColor: ARCHIVIST_SOLAR_GLOW,
      circuitDensity: 0.42,
      emissiveStrength: 1.4,
      roughness: 0.14,
      edgeWidth: 1.2,
    }),
    accent: createSurfaceStyle({
      baseColor: ARCHIVIST_SLATE_INLAY,
      glowColor: ARCHIVIST_SOLAR_GLOW,
      circuitDensity: 0.55,
      emissiveStrength: 1.78,
      roughness: 0.11,
      edgeWidth: 1.32,
    }),
    glow: createSurfaceStyle({
      baseColor: ARCHIVIST_ALABASTER,
      glowColor: ARCHIVIST_SOLAR_GLOW,
      circuitDensity: 0.64,
      emissiveStrength: 2.35,
      roughness: 0.08,
      edgeWidth: 1.5,
    }),
  },
});

const NEUTRAL_PALETTE: FactionArchitecturePalette = Object.freeze({
  primary: createSurfaceStyle({
    baseColor: NEUTRAL_SILVER,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.28,
    emissiveStrength: 0.96,
    roughness: 0.15,
    edgeWidth: 1.05,
  }),
  secondary: createSurfaceStyle({
    baseColor: NEUTRAL_TITANIUM,
    glowColor: PALETTE_GLOW.iceWhite,
    circuitDensity: 0.42,
    emissiveStrength: 1.35,
    roughness: 0.13,
    edgeWidth: 1.18,
  }),
  accent: createSurfaceStyle({
    baseColor: NEUTRAL_DARK,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.52,
    emissiveStrength: 1.72,
    roughness: 0.1,
    edgeWidth: 1.3,
  }),
  glow: createSurfaceStyle({
    baseColor: NEUTRAL_SILVER,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.65,
    emissiveStrength: 2.35,
    roughness: 0.08,
    edgeWidth: 1.5,
  }),
});

/** Returns the curated `tronVectorSurface` material palette for a faction. */
export function getFactionArchitecturePalette(factionId: FactionId): FactionArchitecturePalette {
  return FACTION_PALETTES[factionId];
}

/** Normalizes any numeric variant index into canonical `0 | 1 | 2` and resolves its archetype ID. */
export function getFactionLandmarkArchetypeId(
  factionId: FactionId,
  variant: number,
): FactionLandmarkArchetypeId {
  const idx = normalizeVariantIndex(variant);
  return FACTION_LANDMARK_VARIANTS[factionId][idx];
}

function normalizeVariantIndex(variant: number): FactionLandmarkVariantIndex {
  const safe = Number.isFinite(variant) ? Math.floor(variant) : 0;
  return (((safe % 3) + 3) % 3) as FactionLandmarkVariantIndex;
}

// ============================================================================
// Pure Vector Math & Shared Manifold Sub-Primitive Helpers
// ============================================================================

function add3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function rotatePitchYaw(p: Vec3, pitch: number, yaw: number): [number, number, number] {
  let x = p[0];
  let y = p[1];
  let z = p[2];
  if (pitch !== 0) {
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const ny = y * cp - z * sp;
    const nz = y * sp + z * cp;
    y = ny;
    z = nz;
  }
  if (yaw !== 0) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  return [x, y, z];
}

/**
 * Emits a closed-manifold 6-triangle folded origami razor wing-fin jutting outward
 * from `origin` along `yaw` and tilted upward by `pitchRad` (positive tilts tip upward).
 * Zero right-angle boxes: every facet is a crisp folded triangular origami plane.
 */
function addOrigamiWingFin(
  b: VectorMeshBuilder,
  origin: Vec3,
  yaw: number,
  pitchRad: number,
  length: number,
  rootHalfWidth: number,
  rootHalfThick: number,
  topStyle: SurfaceStyle,
  underStyle: SurfaceStyle,
): void {
  const xform = (local: Vec3): Vec3 => {
    // Negative X rotation lifts +Z upward toward +Y.
    return add3(origin, rotatePitchYaw(local, -pitchRad, yaw));
  };

  const pL = xform([-rootHalfWidth, 0, 0]);
  const pR = xform([rootHalfWidth, 0, 0]);
  const pU = xform([0, rootHalfThick, 0]);
  const pD = xform([0, -rootHalfThick * 0.72, 0]);
  const pT = xform([0, rootHalfThick * 0.15, length]);

  // 4 elongated razor facets converging to the folded tip (outward CCW)
  b.addTri(pR, pU, pT, topStyle, EDGE_ALL_TRI);
  b.addTri(pU, pL, pT, topStyle, EDGE_ALL_TRI);
  b.addTri(pL, pD, pT, underStyle, EDGE_ALL_TRI);
  b.addTri(pD, pR, pT, underStyle, EDGE_ALL_TRI);

  // Closed diamond root cap (-Z outward)
  b.addTri(pL, pU, pR, underStyle, EDGE_ALL_TRI);
  b.addTri(pL, pR, pD, underStyle, EDGE_ALL_TRI);
}

/**
 * Emits a closed-manifold trapezoidal armored frustum (bunker, buttress, or chamfered girder)
 * grounded at `baseCenter[1]` with exact outward-facing CCW quads.
 */
function addSlopedTrapezoid(
  b: VectorMeshBuilder,
  baseCenter: Vec3,
  bottomW: number,
  bottomD: number,
  topW: number,
  topD: number,
  height: number,
  sideStyle: SurfaceStyle,
  topStyle: SurfaceStyle = sideStyle,
  yaw: number = 0,
  topOffset: Vec3 = [0, 0, 0],
): void {
  const bwx = bottomW * 0.5;
  const bdz = bottomD * 0.5;
  const twx = topW * 0.5;
  const tdz = topD * 0.5;
  const [ox, oy, oz] = topOffset;

  const map = (x: number, y: number, z: number): Vec3 => {
    const r = rotatePitchYaw([x, y, z], 0, yaw);
    return [baseCenter[0] + r[0], baseCenter[1] + r[1], baseCenter[2] + r[2]];
  };

  const b0 = map(-bwx, 0, bdz);
  const b1 = map(bwx, 0, bdz);
  const b2 = map(bwx, 0, -bdz);
  const b3 = map(-bwx, 0, -bdz);

  const ty = height + oy;
  const t0 = map(-twx + ox, ty, tdz + oz);
  const t1 = map(twx + ox, ty, tdz + oz);
  const t2 = map(twx + ox, ty, -tdz + oz);
  const t3 = map(-twx + ox, ty, -tdz + oz);

  b.addQuad(b0, b1, t1, t0, sideStyle, QUAD_EDGE_ALL);
  b.addQuad(b1, b2, t2, t1, sideStyle, QUAD_EDGE_ALL);
  b.addQuad(b2, b3, t3, t2, sideStyle, QUAD_EDGE_ALL);
  b.addQuad(b3, b0, t0, t3, sideStyle, QUAD_EDGE_ALL);
  b.addQuad(t0, t1, t2, t3, topStyle, QUAD_EDGE_ALL);
  b.addQuad(b3, b2, b1, b0, sideStyle, QUAD_EDGE_ALL);
}

/**
 * Emits a closed-manifold rectangular structural beam or diagonal hydraulic strut
 * connecting `a` to `end` via `VectorMeshBuilder.addBeam`.
 */
function addAngledBeam(
  b: VectorMeshBuilder,
  a: Vec3,
  end: Vec3,
  width: number,
  height: number,
  style: SurfaceStyle,
): void {
  b.addBeam(a, end, width, height, style);
}

/**
 * Emits an angled triangular-section folded origami blade connecting `baseCenter`
 * to `topCenter` (used for Weaver folded arches and crane-shards, zero boxes).
 */
function addTriangularFoldBeam(
  b: VectorMeshBuilder,
  baseCenter: Vec3,
  topCenter: Vec3,
  baseRadiusX: number,
  baseRadiusZ: number,
  topRadiusX: number,
  topRadiusZ: number,
  phase: number,
  primaryStyle: SurfaceStyle,
  accentStyle: SurfaceStyle,
): void {
  const height = topCenter[1] - baseCenter[1];
  b.addTaperedPrism({
    baseCenter,
    height,
    bottomRadius: [baseRadiusX, baseRadiusZ],
    topRadius: [topRadiusX, topRadiusZ],
    sides: 3,
    phaseAngle: phase,
    topOffset: [topCenter[0] - baseCenter[0], 0, topCenter[2] - baseCenter[2]],
    style: primaryStyle,
    capStyle: accentStyle,
  });
}

/**
 * Emits a heavy octagonal industrial foundry smokestack ringed with heat-sink collar ribs
 * and a blazing hot-orange slag exhaust rim at its crown.
 */
function addRibbedSmokestack(
  b: VectorMeshBuilder,
  baseCenter: Vec3,
  bottomR: number,
  topR: number,
  height: number,
  ribCount: number,
  pal: FactionArchitecturePalette,
): void {
  // Primary octagonal chimney column
  b.addTaperedPrism({
    baseCenter,
    height,
    bottomRadius: bottomR,
    topRadius: topR,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.secondary,
    capStyle: pal.accent,
  });

  // Protruding industrial heat-sink collar ribs
  for (let i = 0; i < ribCount; i++) {
    const t = 0.22 + (i / Math.max(1, ribCount)) * 0.62;
    const y = baseCenter[1] + height * t;
    const localR = bottomR + (topR - bottomR) * t;
    b.addTaperedPrism({
      baseCenter: [baseCenter[0], y, baseCenter[2]],
      height: Math.max(0.65, height * 0.055),
      bottomRadius: localR + 0.55,
      topRadius: localR + 0.42,
      sides: 8,
      phaseAngle: Math.PI / 8,
      style: pal.primary,
      capStyle: pal.accent,
    });
  }

  // Flared exhaust cowl + glowing furnace throat crown
  const crownY = baseCenter[1] + height;
  b.addTaperedPrism({
    baseCenter: [baseCenter[0], crownY - 0.5, baseCenter[2]],
    height: 1.25,
    bottomRadius: topR + 0.18,
    topRadius: topR + 0.62,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.accent,
    capStyle: pal.glow,
  });
  b.addTaperedPrism({
    baseCenter: [baseCenter[0], crownY + 0.75, baseCenter[2]],
    height: 0.55,
    bottomRadius: topR * 0.72,
    topRadius: topR * 0.55,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.glow,
    capStyle: pal.glow,
  });
}

/**
 * Emits an Archivist fluted octagonal alabaster obelisk with gilded vertical harmonic ribs
 * and a pointed golden pyramidion tip.
 */
function addFlutedObelisk(
  b: VectorMeshBuilder,
  baseCenter: Vec3,
  bottomR: number,
  topR: number,
  shaftHeight: number,
  finialHeight: number,
  pal: FactionArchitecturePalette,
): void {
  // Primary tapered octagonal alabaster shaft
  b.addTaperedPrism({
    baseCenter,
    height: shaftHeight,
    bottomRadius: bottomR,
    topRadius: topR,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.primary,
    capStyle: pal.secondary,
  });

  // 4 slender vertical gilded harmonic flutes along cardinal flanks
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const botOff = bottomR * 0.92;
    const topOff = topR * 0.94;
    b.addTaperedPrism({
      baseCenter: [baseCenter[0] + ca * botOff, baseCenter[1] + 0.4, baseCenter[2] - sa * botOff],
      height: shaftHeight - 0.9,
      bottomRadius: Math.max(0.22, bottomR * 0.14),
      topRadius: Math.max(0.14, topR * 0.14),
      sides: 4,
      phaseAngle: a + Math.PI / 4,
      topOffset: [(topOff - botOff) * ca, 0, -(topOff - botOff) * sa],
      style: pal.accent,
      capStyle: pal.glow,
    });
  }

  // Ceremonial gold collar band below pyramidion
  const tipBaseY = baseCenter[1] + shaftHeight;
  b.addTaperedPrism({
    baseCenter: [baseCenter[0], tipBaseY - 0.45, baseCenter[2]],
    height: 0.75,
    bottomRadius: topR * 1.18,
    topRadius: topR * 1.12,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.glow,
    capStyle: pal.glow,
  });

  // Pointed golden pyramidion finial
  b.addTaperedPrism({
    baseCenter: [baseCenter[0], tipBaseY + 0.3, baseCenter[2]],
    height: finialHeight,
    bottomRadius: topR * 1.02,
    topRadius: 0,
    sides: 4,
    phaseAngle: Math.PI / 4,
    style: pal.glow,
    capStyle: pal.glow,
  });
}

/**
 * Emits a stepped ceremonial octagonal temple plinth grounded cleanly at `baseY = 0`.
 */
function addSteppedTemplePlinth(
  b: VectorMeshBuilder,
  cx: number,
  cz: number,
  outerRadius: number,
  totalHeight: number,
  tiers: number,
  pal: FactionArchitecturePalette,
): void {
  const tierH = totalHeight / tiers;
  for (let i = 0; i < tiers; i++) {
    const frac = i / tiers;
    const rBot = outerRadius * (1 - frac * 0.38);
    const rTop = outerRadius * (1 - (frac + 0.12) * 0.38);
    b.addTaperedPrism({
      baseCenter: [cx, i * tierH, cz],
      height: tierH,
      bottomRadius: rBot,
      topRadius: rTop,
      sides: 8,
      phaseAngle: Math.PI / 8,
      style: i % 2 === 0 ? pal.primary : pal.secondary,
      capStyle: pal.secondary,
    });
  }
}

/**
 * Uniformly scales a built BufferGeometry around the origin (preserving `y = 0` grounding
 * and unit normals) and recomputes bounds.
 */
function scaleGeometryUniform(geometry: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  if (Math.abs(scale - 1) < 1e-6) return geometry;
  const pos = geometry.getAttribute('position');
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, pos.getX(i) * scale, pos.getY(i) * scale, pos.getZ(i) * scale);
    }
    pos.needsUpdate = true;
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// ============================================================================
// Faction 1: WEAVERS (Origami Reach — Folded Razor-Edge Origami, ZERO Boxes!)
// ============================================================================

function buildWeaverOrigamiSpire(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const leanAngle = rng.range(0, Math.PI * 2);
  const leanMag = rng.range(2.6, 3.8);
  const leanX = Math.cos(leanAngle) * leanMag;
  const leanZ = Math.sin(leanAngle) * leanMag;
  const spireH = 44.0;

  // Grounded asymmetric folded diamond plinth (no boxes)
  b.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 4.6,
    bottomRadius: [7.4, 5.8],
    topRadius: [4.6, 3.6],
    sides: 4,
    phaseAngle: Math.PI / 4 + 0.18,
    twist: 0.16,
    style: pal.secondary,
    capStyle: pal.accent,
  });

  // Steep tilted faceted diamond spire slicing upward to a razor peak
  b.addTaperedPrism({
    baseCenter: [0, 3.8, 0],
    height: spireH - 3.8,
    bottomRadius: [4.4, 3.1],
    topRadius: 0,
    sides: 4,
    phaseAngle: Math.PI / 4 + 0.22,
    twist: 0.24,
    topOffset: [leanX, 0, leanZ],
    style: pal.primary,
    capStyle: pal.glow,
  });

  // Secondary counter-folded dorsal crease shard rooted at y = 0
  b.addTaperedPrism({
    baseCenter: [-leanX * 0.45, 0, -leanZ * 0.45],
    height: 22.5,
    bottomRadius: [3.2, 2.2],
    topRadius: 0,
    sides: 3,
    phaseAngle: leanAngle + Math.PI,
    topOffset: [-leanX * 1.1, 0, -leanZ * 1.1],
    style: pal.accent,
    capStyle: pal.glow,
  });

  // 3 asymmetric cantilevered razor-edge triangular wing-fins jutting out at sharp 35°–55° angles
  const wingSpecs: ReadonlyArray<{
    y: number;
    yawOffset: number;
    pitchDeg: number;
    length: number;
    halfW: number;
    halfT: number;
  }> = [
    { y: 11.0, yawOffset: 0.25, pitchDeg: 38, length: 13.5, halfW: 2.8, halfT: 1.05 },
    { y: 19.5, yawOffset: 2.35, pitchDeg: 47, length: 12.2, halfW: 2.4, halfT: 0.92 },
    { y: 28.5, yawOffset: 4.35, pitchDeg: 54, length: 10.4, halfW: 1.9, halfT: 0.78 },
  ];

  for (let i = 0; i < wingSpecs.length; i++) {
    const w = wingSpecs[i]!;
    const t = w.y / spireH;
    const cx = leanX * t * 0.9;
    const cz = leanZ * t * 0.9;
    const yaw = leanAngle + w.yawOffset + rng.range(-0.12, 0.12);
    const pitchRad = ((w.pitchDeg + rng.range(-2.5, 2.5)) * Math.PI) / 180;
    addOrigamiWingFin(
      b,
      [cx, w.y, cz],
      yaw,
      pitchRad,
      w.length,
      w.halfW,
      w.halfT,
      i === 1 ? pal.glow : pal.secondary,
      pal.accent,
    );
  }
}

function buildWeaverFoldedArch(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const halfFoot = 12.4;
  const apexY = 29.0;
  const skewZ = rng.range(-0.6, 0.6);

  // Twin swept origami chevron blades rising from ground footings to a razor peak
  for (const sign of [-1, 1] as const) {
    // Grounded faceted origami foot anchor
    b.addTaperedPrism({
      baseCenter: [sign * halfFoot, 0, 0],
      height: 5.5,
      bottomRadius: [4.2, 5.2],
      topRadius: [2.8, 3.5],
      sides: 3,
      phaseAngle: sign < 0 ? 0 : Math.PI,
      topOffset: [-sign * 1.4, 0, 0],
      style: pal.secondary,
      capStyle: pal.accent,
    });

    // Lower swept chevron leg
    addTriangularFoldBeam(
      b,
      [sign * (halfFoot - 1.0), 4.2, 0],
      [sign * 5.6, 17.5, skewZ * 0.4],
      2.9,
      3.8,
      2.2,
      2.8,
      sign < 0 ? 0.15 : Math.PI - 0.15,
      pal.primary,
      pal.accent,
    );

    // Upper chevron blade converging into sharp folded apex
    addTriangularFoldBeam(
      b,
      [sign * 5.6, 16.6, skewZ * 0.4],
      [0, apexY, skewZ],
      2.3,
      2.9,
      0.65,
      1.15,
      sign < 0 ? 0.25 : Math.PI - 0.25,
      pal.secondary,
      pal.glow,
    );

    // Cantilevered outer origami pleat fin flaring at 44°
    addOrigamiWingFin(
      b,
      [sign * 8.4, 13.5, 0],
      sign < 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
      (44 * Math.PI) / 180,
      9.4,
      2.3,
      0.88,
      pal.primary,
      pal.glow,
    );
  }

  // Faceted diamond crown crest projecting above the chevron peak
  b.addTaperedPrism({
    baseCenter: [0, apexY - 1.4, skewZ],
    height: 7.4,
    bottomRadius: [1.6, 2.2],
    topRadius: 0,
    sides: 4,
    phaseAngle: Math.PI / 4,
    style: pal.glow,
    capStyle: pal.glow,
  });
}

function buildWeaverCrystalCrest(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const baseYaw = rng.range(0, Math.PI * 2);

  // Grounded origami star plinth (diamond core)
  b.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 3.4,
    bottomRadius: [7.8, 6.2],
    topRadius: [5.4, 4.4],
    sides: 5,
    phaseAngle: baseYaw,
    style: pal.accent,
    capStyle: pal.secondary,
  });

  // Central jagged stepped triangular prism spire
  b.addTaperedPrism({
    baseCenter: [0, 2.6, 0],
    height: 32.5,
    bottomRadius: [3.6, 3.0],
    topRadius: 0,
    sides: 3,
    phaseAngle: baseYaw,
    twist: 0.22,
    topOffset: [Math.cos(baseYaw) * 1.8, 0, Math.sin(baseYaw) * 1.8],
    style: pal.primary,
    capStyle: pal.glow,
  });

  // Fan of 5 splayed folded-crane triangular shards leaping outward from the crest
  const shardSpecs: ReadonlyArray<{
    angle: number;
    dist: number;
    height: number;
    reach: number;
    br: number;
    glow: boolean;
  }> = [
    { angle: 0.0, dist: 2.2, height: 25.0, reach: 11.5, br: 2.7, glow: false },
    { angle: 1.25, dist: 2.5, height: 21.5, reach: 13.0, br: 2.5, glow: true },
    { angle: 2.55, dist: 2.3, height: 27.0, reach: 10.2, br: 2.6, glow: false },
    { angle: 3.85, dist: 2.4, height: 18.5, reach: 12.6, br: 2.4, glow: true },
    { angle: 5.05, dist: 2.1, height: 23.0, reach: 9.8, br: 2.3, glow: false },
  ];

  for (const s of shardSpecs) {
    const a = baseYaw + s.angle + rng.range(-0.08, 0.08);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    b.addTaperedPrism({
      baseCenter: [ca * s.dist, 0.8, sa * s.dist],
      height: s.height,
      bottomRadius: [s.br, s.br * 0.72],
      topRadius: 0,
      sides: 3,
      phaseAngle: a,
      topOffset: [ca * s.reach, 0, sa * s.reach],
      style: s.glow ? pal.secondary : pal.primary,
      capStyle: pal.glow,
    });
  }

  // Twin upper razor crane-wings fanning out sharply at 42°
  addOrigamiWingFin(b, [0, 18.0, 0], baseYaw + 0.6, (42 * Math.PI) / 180, 11.5, 2.2, 0.85, pal.glow, pal.accent);
  addOrigamiWingFin(
    b,
    [0, 21.5, 0],
    baseYaw + Math.PI + 0.4,
    (48 * Math.PI) / 180,
    10.4,
    2.0,
    0.8,
    pal.secondary,
    pal.accent,
  );
}

// ============================================================================
// Faction 2: ARCHITECTS (The Lattice — Brutalist Hollow Megagrid & Cubes)
// ============================================================================

function buildArchitectHollowMegacube(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const halfSpan = 8.2;
  const totalH = 32.0;
  const pierW = 2.6;

  // Grounded open perimeter foundation rails (y = 0..1.6)
  b.addBox({ center: [0, 0.8, halfSpan], size: [halfSpan * 2 + pierW, 1.6, pierW], style: pal.secondary });
  b.addBox({ center: [0, 0.8, -halfSpan], size: [halfSpan * 2 + pierW, 1.6, pierW], style: pal.secondary });
  b.addBox({ center: [halfSpan, 0.8, 0], size: [pierW, 1.6, halfSpan * 2 - pierW], style: pal.secondary });
  b.addBox({ center: [-halfSpan, 0.8, 0], size: [pierW, 1.6, halfSpan * 2 - pierW], style: pal.secondary });

  // 4 towering brutalist corner piers with inset vertical data-rail chases
  const corners: readonly [number, number][] = [
    [-halfSpan, -halfSpan],
    [halfSpan, -halfSpan],
    [halfSpan, halfSpan],
    [-halfSpan, halfSpan],
  ];
  for (const [cx, cz] of corners) {
    b.addBox({
      center: [cx, totalH * 0.5, cz],
      size: [pierW, totalH, pierW],
      style: pal.primary,
    });
    // Vertical luminous data-rail chase along outer corner edge
    const sx = cx > 0 ? 1 : -1;
    const sz = cz > 0 ? 1 : -1;
    b.addBox({
      center: [cx + sx * (pierW * 0.52), totalH * 0.5, cz],
      size: [0.42, totalH - 2.4, 0.65],
      style: pal.glow,
    });
    b.addBox({
      center: [cx, totalH * 0.5, cz + sz * (pierW * 0.52)],
      size: [0.65, totalH - 2.4, 0.42],
      style: pal.glow,
    });
  }

  // Horizontal orthogonal bridge beams at 3 structural levels forming an open hollow megacube
  for (const levelY of [11.0, 21.0, totalH - 1.2]) {
    const beamH = levelY > 28 ? 2.4 : 1.7;
    const beamT = levelY > 28 ? 2.2 : 1.65;
    b.addBox({ center: [0, levelY, halfSpan], size: [halfSpan * 2 - pierW, beamH, beamT], style: pal.secondary });
    b.addBox({ center: [0, levelY, -halfSpan], size: [halfSpan * 2 - pierW, beamH, beamT], style: pal.secondary });
    b.addBox({ center: [halfSpan, levelY, 0], size: [beamT, beamH, halfSpan * 2 - pierW], style: pal.secondary });
    b.addBox({ center: [-halfSpan, levelY, 0], size: [beamT, beamH, halfSpan * 2 - pierW], style: pal.secondary });
  }

  // Suspended inner floating Menger core cube centered orthogonally in the open megagrid atrium
  const coreY = 16.2 + rng.range(-0.6, 0.6);
  const coreSize = 7.4 + rng.range(-0.25, 0.25);
  b.addMengerMonolith({
    center: [0, coreY, 0],
    size: coreSize,
    depth: 1,
    yaw: 0,
    style: pal.secondary,
    innerStyle: pal.glow,
  });

  // Crisp orthogonal luminous suspension data-rails locking the floating core into the megagrid
  const railSpan = halfSpan - coreSize * 0.5;
  const railMid = coreSize * 0.5 + railSpan * 0.5;
  for (const sign of [-1, 1] as const) {
    b.addBox({ center: [sign * railMid, coreY, 0], size: [railSpan, 0.55, 0.55], style: pal.glow });
    b.addBox({ center: [0, coreY, sign * railMid], size: [0.55, 0.55, railSpan], style: pal.glow });
  }
  // Vertical upper suspension data-chases linking core crown to top bridge ring
  const topRise = totalH - 1.2 - (coreY + coreSize * 0.5);
  for (const [ox, oz] of [
    [-2.4, -2.4],
    [2.4, -2.4],
    [2.4, 2.4],
    [-2.4, 2.4],
  ] as const) {
    b.addBox({
      center: [ox, coreY + coreSize * 0.5 + topRise * 0.5, oz],
      size: [0.45, topRise, 0.45],
      style: pal.accent,
    });
  }
}

function buildArchitectCantileverMonolith(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const dir = rng.chance(0.5) ? 1 : -1;

  // Grounded brutalist podium base (y = 0..5.2)
  b.addBox({ center: [0, 2.6, 0], size: [12.5, 5.2, 13.5], style: pal.secondary });

  // Vertical monolithic tower core (shifted toward -dir so overhang cantilevers strongly)
  const coreX = -dir * 3.0;
  b.addBox({ center: [coreX, 19.0, 0], size: [8.4, 38.0, 11.4], style: pal.primary });

  // Crisp vertical structural rib fins along front & back facades
  for (let i = -2; i <= 2; i++) {
    const rx = coreX + i * 1.75;
    b.addBox({ center: [rx, 19.2, 5.95], size: [0.52, 34.5, 0.65], style: i === 0 ? pal.glow : pal.secondary });
    b.addBox({ center: [rx, 19.2, -5.95], size: [0.52, 34.5, 0.65], style: i === 0 ? pal.glow : pal.secondary });
  }

  // Dramatic overhanging orthogonal L-shaped sky-deck cantilevering 13m out at y = 22..29.5m
  const deckX = dir * 5.6;
  b.addBox({ center: [deckX, 25.8, 0], size: [15.2, 6.8, 12.0], style: pal.primary });
  // Glowing soffit data-bus rail beneath the cantilever
  b.addBox({ center: [deckX + dir * 0.5, 22.1, 0], size: [13.8, 0.65, 9.6], style: pal.glow });
  // Crisp structural parapet frames crowning the cantilevered sky-deck
  b.addBox({ center: [deckX, 29.9, 5.4], size: [15.2, 1.4, 1.1], style: pal.secondary });
  b.addBox({ center: [deckX, 29.9, -5.4], size: [15.2, 1.4, 1.1], style: pal.secondary });
  b.addBox({ center: [deckX + dir * 7.0, 29.9, 0], size: [1.2, 1.4, 9.7], style: pal.glow });

  // Upper stepped crown cube frame with hollow skylight portal
  b.addBox({ center: [coreX, 34.8, 4.6], size: [8.4, 6.4, 2.2], style: pal.secondary });
  b.addBox({ center: [coreX, 34.8, -4.6], size: [8.4, 6.4, 2.2], style: pal.secondary });
  b.addBox({ center: [coreX, 37.6, 0], size: [8.4, 1.6, 11.4], style: pal.glow });
}

function buildArchitectGridPylonArray(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const gateZ = 8.4;
  const pierX = 8.8;
  const gateH = 24.5;
  const pierW = 2.6;
  const midBridgeY = 14.0 + rng.range(-0.5, 0.5);

  // Paired orthogonal rectangular frame gates at z = -gateZ and z = +gateZ
  for (const gz of [-gateZ, gateZ]) {
    for (const px of [-pierX, pierX]) {
      b.addBox({ center: [px, gateH * 0.5, gz], size: [pierW, gateH, pierW], style: pal.primary });
      // Footing pad
      b.addBox({ center: [px, 0.7, gz], size: [pierW + 1.2, 1.4, pierW + 1.2], style: pal.secondary });
      // Outer vertical glowing rail
      const sx = px > 0 ? 1 : -1;
      b.addBox({
        center: [px + sx * (pierW * 0.54), gateH * 0.5, gz],
        size: [0.4, gateH - 2.0, 0.7],
        style: pal.glow,
      });
    }
    // Overhead portal lintel + secondary tie beam
    b.addBox({ center: [0, gateH - 1.3, gz], size: [pierX * 2 + pierW, 2.6, pierW], style: pal.secondary });
    b.addBox({ center: [0, gateH - 3.1, gz], size: [pierX * 2 - pierW, 0.75, 1.1], style: pal.glow });
  }

  // Elevated orthogonal sky-bridges tying the paired frame gates together
  for (const px of [-pierX, pierX]) {
    b.addBox({ center: [px, midBridgeY, 0], size: [1.8, 1.6, gateZ * 2 - pierW], style: pal.secondary });
    b.addBox({ center: [px, gateH - 1.3, 0], size: [2.1, 2.2, gateZ * 2 - pierW], style: pal.primary });
  }
  // Central suspended sky-bridge span with recessed luminous underside
  b.addBox({ center: [0, midBridgeY + 2.0, 0], size: [pierX * 2 - pierW, 1.8, 5.2], style: pal.primary });
  b.addBox({ center: [0, midBridgeY + 1.0, 0], size: [pierX * 2 - pierW - 0.8, 0.45, 3.6], style: pal.glow });
}

// ============================================================================
// Faction 3: RECLAIMERS (Overclock Forge — Sloped Bunkers & Smokestacks)
// ============================================================================

function buildReclaimerFoundryBastion(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  // Wide heavy sloped trapezoidal armored bunker base (30m x 22m -> 20m x 14m, height 11.5m)
  addSlopedTrapezoid(b, [0, 0, 0], 30.0, 22.0, 20.5, 14.5, 11.5, pal.primary, pal.secondary);

  // Recessed glowing furnace intake slits along front & back walls
  for (const sz of [-1, 1] as const) {
    for (const vx of [-5.8, 0, 5.8]) {
      b.addBox({
        center: [vx, 4.2, sz * 9.8],
        size: [3.4, 2.2, 1.1],
        style: pal.glow,
      });
    }
  }

  // 4 heavy outward-angled armored blast-shield buttresses bracing all 4 corners
  const buttressCoords: readonly [number, number, number][] = [
    [-13.5, -9.2, Math.PI * 0.25],
    [13.5, -9.2, -Math.PI * 0.25],
    [13.5, 9.2, -Math.PI * 0.75],
    [-13.5, 9.2, Math.PI * 0.75],
  ];
  for (const [bx, bz, yaw] of buttressCoords) {
    addSlopedTrapezoid(b, [bx, 0, bz], 6.4, 7.6, 3.2, 3.0, 9.8, pal.secondary, pal.accent, yaw);
  }

  // Upper armored foundry manifold crown (y = 11.5..15.2)
  addSlopedTrapezoid(b, [0, 11.5, 0], 19.2, 13.4, 16.4, 10.8, 3.7, pal.secondary, pal.primary);

  // Twin tall ribbed furnace smokestack chimneys rising boldly from the crown!
  const leftStackH = 17.0 + rng.range(-0.8, 0.8);
  const rightStackH = 14.5 + rng.range(-0.8, 0.8);
  addRibbedSmokestack(b, [-5.2, 14.6, 0], 2.75, 1.75, leftStackH, 3, pal);
  addRibbedSmokestack(b, [5.2, 14.6, 0], 2.55, 1.65, rightStackH, 3, pal);
}

function buildReclaimerSlagArch(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const pierX = 11.4;
  const beamY = 17.8;

  // Twin heavy sloped armored gantry foot-bunkers (grounded at y = 0)
  for (const sign of [-1, 1] as const) {
    const px = sign * pierX;
    addSlopedTrapezoid(b, [px, 0, 0], 10.4, 13.6, 6.8, 9.6, 9.5, pal.primary, pal.secondary);
    addSlopedTrapezoid(b, [px, 9.5, 0], 6.8, 9.6, 5.4, 7.8, 8.6, pal.secondary, pal.accent);

    // Outward blast-shield stabilizer fin on each flank
    addSlopedTrapezoid(
      b,
      [px + sign * 5.2, 0, 0],
      4.8,
      8.4,
      2.2,
      5.2,
      7.4,
      pal.secondary,
      pal.accent,
      0,
      [-sign * 1.4, 0, 0],
    );

    // Heavy angled hydraulic diagonal haunch struts supporting the overhead girder
    addAngledBeam(b, [px - sign * 2.4, 10.5, 2.8], [px - sign * 6.4, beamY - 0.6, 2.4], 1.35, 1.35, pal.accent);
    addAngledBeam(b, [px - sign * 2.4, 10.5, -2.8], [px - sign * 6.4, beamY - 0.6, -2.4], 1.35, 1.35, pal.accent);

    // Twin short exhaust stacks atop the gantry shoulders
    const stackH = 6.2 + (sign > 0 ? rng.range(0, 1.2) : 0);
    addRibbedSmokestack(b, [px, beamY + 4.4, 0], 1.85, 1.25, stackH, 2, pal);
  }

  // Thick chamfered overhead industrial foundry cross-beam girder
  addSlopedTrapezoid(b, [0, beamY - 0.6, 0], 29.0, 9.6, 26.5, 8.0, 5.2, pal.primary, pal.secondary);
  // Blazing hot-orange slag conduit running along the girder underside
  b.addBox({ center: [0, beamY - 0.9, 0], size: [16.4, 0.9, 3.6], style: pal.glow });
}

function buildReclaimerCrucibleSilo(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const phase = Math.PI / 8;

  // Heavy grounded octagonal armored base ring (y = 0..4.5)
  b.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 4.5,
    bottomRadius: 12.6,
    topRadius: 11.2,
    sides: 8,
    phaseAngle: phase,
    style: pal.secondary,
    capStyle: pal.accent,
  });

  // Main tapered octagonal reactor silo core (y = 4.2..22.5)
  b.addTaperedPrism({
    baseCenter: [0, 4.2, 0],
    height: 18.3,
    bottomRadius: 10.6,
    topRadius: 7.4,
    sides: 8,
    phaseAngle: phase,
    style: pal.primary,
    capStyle: pal.secondary,
  });

  // Armored heat-shield collar bands encircling the reactor hull
  for (const bandY of [9.5, 15.5, 20.5]) {
    const t = (bandY - 4.2) / 18.3;
    const r = 10.6 + (7.4 - 10.6) * t;
    b.addTaperedPrism({
      baseCenter: [0, bandY, 0],
      height: 1.4,
      bottomRadius: r + 0.9,
      topRadius: r + 0.7,
      sides: 8,
      phaseAngle: phase,
      style: pal.accent,
      capStyle: pal.glow,
    });
  }

  // 4 massive outward-braced armored blast-fins anchoring the silo into the ground
  const finYawOffset = rng.pick([0, Math.PI / 4]);
  for (let i = 0; i < 4; i++) {
    const a = finYawOffset + (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addSlopedTrapezoid(
      b,
      [ca * 11.8, 0, -sa * 11.8],
      8.8,
      3.8,
      3.6,
      2.2,
      15.2,
      pal.secondary,
      pal.accent,
      a,
      [-2.8, 0, 0],
    );
  }

  // Glowing hot-orange crucible exhaust vent crown
  b.addTaperedPrism({
    baseCenter: [0, 22.3, 0],
    height: 3.4,
    bottomRadius: 6.4,
    topRadius: 7.2,
    sides: 8,
    phaseAngle: phase,
    style: pal.accent,
    capStyle: pal.glow,
  });
  b.addTaperedPrism({
    baseCenter: [0, 25.5, 0],
    height: 1.1,
    bottomRadius: 5.0,
    topRadius: 4.2,
    sides: 8,
    phaseAngle: phase,
    style: pal.glow,
    capStyle: pal.glow,
  });
}

// ============================================================================
// Faction 4: ARCHIVISTS (Alabaster Archive — Obelisks, Astrolabes & Domes)
// ============================================================================

function buildArchivistAstrolabeObelisk(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  // 3-tier octagonal stepped ceremonial temple plinth (y = 0..3.6)
  addSteppedTemplePlinth(b, 0, 0, 8.6, 3.6, 3, pal);

  // Tall slender fluted alabaster obelisk rising to y = 52m
  addFlutedObelisk(b, [0, 3.5, 0], 2.7, 0.98, 42.5, 6.2, pal);

  // 2 tilted concentric floating astrolabe halo rings crowning the upper spire!
  const haloCenterY = 43.2;
  const yawShift = rng.range(-0.25, 0.25);
  b.addRingTruss({
    center: [0, haloCenterY, 0],
    radius: 8.2,
    tubeWidth: 0.72,
    tubeDepth: 0.58,
    segments: 20,
    rotation: [0.54, 0.35 + yawShift, 0.44],
    style: pal.primary,
    accentStyle: pal.glow,
  });
  b.addRingTruss({
    center: [0, haloCenterY, 0],
    radius: 5.5,
    tubeWidth: 0.58,
    tubeDepth: 0.46,
    segments: 16,
    rotation: [-0.66, -0.25 + yawShift, -0.58],
    style: pal.secondary,
    accentStyle: pal.glow,
  });
}

function buildArchivistSanctuaryDome(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  const phase = Math.PI / 8;

  // Stepped octagonal sanctuary podium (y = 0..3.3)
  addSteppedTemplePlinth(b, 0, 0, 13.4, 3.3, 3, pal);

  // 8 slender alabaster colonnade pillars forming an open octagonal peristyle (y = 3.2..14.6)
  const colRingR = 9.4;
  for (let i = 0; i < 8; i++) {
    const a = phase + (i / 8) * Math.PI * 2;
    const cx = Math.cos(a) * colRingR;
    const cz = -Math.sin(a) * colRingR;
    b.addTaperedPrism({
      baseCenter: [cx, 3.2, cz],
      height: 11.4,
      bottomRadius: 0.92,
      topRadius: 0.72,
      sides: 8,
      phaseAngle: phase,
      style: pal.primary,
      capStyle: pal.glow,
    });
  }

  // Central inner sanctuary altar pedestal
  b.addTaperedPrism({
    baseCenter: [0, 3.2, 0],
    height: 3.4,
    bottomRadius: 3.4,
    topRadius: 2.2,
    sides: 8,
    phaseAngle: phase,
    style: pal.accent,
    capStyle: pal.glow,
  });

  // Octagonal entablature drum ring (y = 14.4..16.4)
  b.addTaperedPrism({
    baseCenter: [0, 14.4, 0],
    height: 2.0,
    bottomRadius: 10.6,
    topRadius: 10.1,
    sides: 8,
    phaseAngle: phase,
    style: pal.secondary,
    capStyle: pal.glow,
  });

  // Faceted 3-tier octagonal sanctuary dome vault (y = 16.2..26.5)
  const domeTiers: readonly [number, number, number, number][] = [
    [16.2, 3.4, 9.8, 7.6],
    [19.5, 3.6, 7.6, 4.4],
    [23.0, 3.4, 4.4, 1.4],
  ];
  for (let i = 0; i < domeTiers.length; i++) {
    const [y, h, rBot, rTop] = domeTiers[i]!;
    b.addTaperedPrism({
      baseCenter: [0, y, 0],
      height: h,
      bottomRadius: rBot,
      topRadius: rTop,
      sides: 8,
      phaseAngle: phase,
      style: i === 1 ? pal.secondary : pal.primary,
      capStyle: pal.glow,
    });
  }

  // Tall golden spire finial + orbiting miniature halo
  b.addTaperedPrism({
    baseCenter: [0, 26.2, 0],
    height: 12.2,
    bottomRadius: 1.25,
    topRadius: 0,
    sides: 4,
    phaseAngle: Math.PI / 4,
    style: pal.glow,
    capStyle: pal.glow,
  });
  b.addRingTruss({
    center: [0, 31.8, 0],
    radius: 3.8,
    tubeWidth: 0.42,
    tubeDepth: 0.36,
    segments: 16,
    rotation: [0.45, rng.range(0, Math.PI), -0.35],
    style: pal.primary,
    accentStyle: pal.glow,
  });
}

function buildArchivistHarmonicMonolith(
  b: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  rng: SeededRandom,
): void {
  // Stepped ceremonial temple base (y = 0..2.8)
  addSlopedTrapezoid(b, [0, 0, 0], 15.4, 9.4, 13.6, 7.8, 1.4, pal.primary, pal.secondary);
  addSlopedTrapezoid(b, [0, 1.4, 0], 13.0, 7.2, 11.6, 6.2, 1.4, pal.secondary, pal.primary);

  // Twin slender ritual needle-pillars framing the central sanctuary glyph
  for (const sign of [-1, 1] as const) {
    addFlutedObelisk(b, [sign * 4.4, 2.7, 0], 1.55, 0.56, 37.5, 6.2, pal);
  }

  // Floating vertical diamond-ring glyph suspended between the twin needles at y = 24.5m
  const glyphY = 24.5 + rng.range(-0.8, 0.8);
  b.addRingTruss({
    center: [0, glyphY, 0],
    radius: 3.3,
    tubeWidth: 0.45,
    tubeDepth: 0.38,
    segments: 16,
    rotation: [0, 0.18, Math.PI / 4],
    style: pal.primary,
    accentStyle: pal.glow,
  });
  b.addPolyhedron({
    center: [0, glyphY, 0],
    radius: 1.65,
    kind: 'diamond',
    scale: [0.85, 1.35, 0.85],
    rotation: [0, Math.PI / 4, 0],
    style: pal.glow,
  });
}

// ============================================================================
// Public Builder 1: Faction Landmarks (4 Factions × 3 Variants = 12 Silhouettes)
// ============================================================================

/**
 * Builds a grounded (`y = 0`), `tronVectorSurface`-compatible `THREE.BufferGeometry`
 * for one of Glow's 12 faction architectural landmark silhouettes (4 factions × 3 variants).
 */
export function buildFactionLandmarkGeometry(
  factionId: FactionId,
  variant: number = 0,
  scale: number = 1,
  seed: number = 1337,
): THREE.BufferGeometry {
  const safeScale = Math.max(0.1, Number.isFinite(scale) ? scale : 1);
  const vIdx = normalizeVariantIndex(variant);
  const pal = getFactionArchitecturePalette(factionId);
  const rng = new SeededRandom((Math.floor(seed) ^ (vIdx * 7919) ^ factionId.charCodeAt(0) * 104729) >>> 0);
  const b = new VectorMeshBuilder();

  switch (factionId) {
    case 'weavers':
      if (vIdx === 0) buildWeaverOrigamiSpire(b, pal, rng);
      else if (vIdx === 1) buildWeaverFoldedArch(b, pal, rng);
      else buildWeaverCrystalCrest(b, pal, rng);
      break;
    case 'architects':
      if (vIdx === 0) buildArchitectHollowMegacube(b, pal, rng);
      else if (vIdx === 1) buildArchitectCantileverMonolith(b, pal, rng);
      else buildArchitectGridPylonArray(b, pal, rng);
      break;
    case 'reclaimers':
      if (vIdx === 0) buildReclaimerFoundryBastion(b, pal, rng);
      else if (vIdx === 1) buildReclaimerSlagArch(b, pal, rng);
      else buildReclaimerCrucibleSilo(b, pal, rng);
      break;
    case 'archivists':
      if (vIdx === 0) buildArchivistAstrolabeObelisk(b, pal, rng);
      else if (vIdx === 1) buildArchivistSanctuaryDome(b, pal, rng);
      else buildArchivistHarmonicMonolith(b, pal, rng);
      break;
  }

  return scaleGeometryUniform(b.toBufferGeometry(), safeScale);
}

// ============================================================================
// Public Builder 2: Fortified Border Checkpoint Gate (26m+ Span, 18m+ Clearance)
// ============================================================================

function addCheckpointBeaconFlank(
  b: VectorMeshBuilder,
  factionId: FactionId,
  x: number,
  pal: FactionArchitecturePalette,
): void {
  const h = 15.5;
  switch (factionId) {
    case 'weavers':
      // Folded triangular beacon shard (zero boxes)
      b.addTaperedPrism({
        baseCenter: [x, 0, 0],
        height: h,
        bottomRadius: [2.1, 1.8],
        topRadius: 0,
        sides: 3,
        phaseAngle: x > 0 ? 0 : Math.PI,
        style: pal.secondary,
        capStyle: pal.glow,
      });
      addOrigamiWingFin(
        b,
        [x, 9.2, 0],
        x > 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
        (46 * Math.PI) / 180,
        4.6,
        1.1,
        0.5,
        pal.glow,
        pal.accent,
      );
      break;
    case 'architects':
      b.addBox({ center: [x, h * 0.5, 0], size: [2.2, h, 2.2], style: pal.primary });
      b.addBox({ center: [x, h + 1.2, 0], size: [1.6, 1.6, 1.6], style: pal.glow });
      break;
    case 'reclaimers':
      addSlopedTrapezoid(b, [x, 0, 0], 4.2, 4.2, 2.2, 2.2, 5.4, pal.primary, pal.secondary);
      addRibbedSmokestack(b, [x, 5.2, 0], 1.15, 0.8, 9.6, 2, pal);
      break;
    case 'archivists':
      addSteppedTemplePlinth(b, x, 0, 2.6, 1.8, 2, pal);
      addFlutedObelisk(b, [x, 1.7, 0], 0.95, 0.42, 11.4, 2.6, pal);
      break;
  }
}

/**
 * Builds a road-spanning fortified faction Border Checkpoint Arch (`>= 26m` clear horizontal
 * drive-through span, `>= 18m` clear vertical headroom) plus flanking glowing border beacons,
 * grounded cleanly at `y = 0` with the drive-through corridor aligned along the Z axis.
 */
export function buildBorderCheckpointGeometry(factionId: FactionId): THREE.BufferGeometry {
  const pal = getFactionArchitecturePalette(factionId);
  const b = new VectorMeshBuilder();

  // All piers stay strictly outside |x| >= 14.0m (28m clear span > 26m requirement)
  // All overhead spans stay strictly above y >= 19.0m (> 18m clearance requirement)
  switch (factionId) {
    case 'weavers': {
      // Swept Origami Chevron Border Gate (ZERO boxes!)
      for (const sign of [-1, 1] as const) {
        // Grounded triangular prism abutment outside |x| >= 14.2m
        b.addTaperedPrism({
          baseCenter: [sign * 17.4, 0, 0],
          height: 19.6,
          bottomRadius: [3.1, 4.6],
          topRadius: [2.2, 3.2],
          sides: 3,
          phaseAngle: sign < 0 ? 0 : Math.PI,
          style: pal.primary,
          capStyle: pal.accent,
        });

        // Swept upper origami chevron blade rising from y = 19.2m to razor apex at y = 34.5m
        addTriangularFoldBeam(
          b,
          [sign * 16.2, 19.2, 0],
          [0, 34.5, 0],
          2.2,
          3.1,
          0.9,
          1.4,
          sign < 0 ? 0.1 : Math.PI - 0.1,
          pal.secondary,
          pal.glow,
        );

        // Twin outward-sweeping cantilevered origami wing blades flanking the checkpoint shoulders
        addOrigamiWingFin(
          b,
          [sign * 18.0, 15.0, 0],
          sign < 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
          (42 * Math.PI) / 180,
          10.5,
          2.4,
          0.95,
          pal.glow,
          pal.accent,
        );
        addCheckpointBeaconFlank(b, factionId, sign * 24.5, pal);
      }

      // Razor diamond crest perched atop the chevron apex
      b.addTaperedPrism({
        baseCenter: [0, 33.4, 0],
        height: 6.6,
        bottomRadius: [1.8, 2.4],
        topRadius: 0,
        sides: 4,
        phaseAngle: Math.PI / 4,
        style: pal.glow,
        capStyle: pal.glow,
      });
      break;
    }

    case 'architects': {
      // Brutalist Hollow Megacube Border Portal
      for (const sign of [-1, 1] as const) {
        const px = sign * 17.2; // inner face at 17.2 - 3.0 = 14.2m
        // Open-frame dual-column brutalist pier tower
        for (const pz of [-3.2, 3.2]) {
          b.addBox({ center: [px - sign * 1.8, 13.5, pz], size: [2.2, 27.0, 2.2], style: pal.primary });
          b.addBox({ center: [px + sign * 2.2, 13.5, pz], size: [2.2, 27.0, 2.2], style: pal.primary });
          // Glowing vertical data-rail chase
          b.addBox({ center: [px - sign * 2.95, 13.5, pz], size: [0.35, 25.0, 0.7], style: pal.glow });
        }
        // Horizontal brutalist tie plates inside each pier tower
        for (const ty of [1.2, 10.5, 19.8, 26.2]) {
          b.addBox({ center: [px + sign * 0.2, ty, 0], size: [6.2, 1.5, 8.6], style: pal.secondary });
        }
        addCheckpointBeaconFlank(b, factionId, sign * 25.0, pal);
      }

      // Overhead hollow brutalist cube-beam bridge (y = 19.6..27.4)
      b.addBox({ center: [0, 20.5, 3.2], size: [34.4, 1.8, 2.2], style: pal.secondary });
      b.addBox({ center: [0, 20.5, -3.2], size: [34.4, 1.8, 2.2], style: pal.secondary });
      b.addBox({ center: [0, 26.4, 3.2], size: [34.4, 2.0, 2.2], style: pal.primary });
      b.addBox({ center: [0, 26.4, -3.2], size: [34.4, 2.0, 2.2], style: pal.primary });
      // Overhead luminous soffit guidance rails
      b.addBox({ center: [0, 19.5, 0], size: [28.0, 0.45, 2.0], style: pal.glow });

      // Suspended glowing Menger gate-core centered in the upper bridge span
      b.addMengerMonolith({
        center: [0, 23.6, 0],
        size: 5.4,
        depth: 1,
        style: pal.secondary,
        innerStyle: pal.glow,
      });
      break;
    }

    case 'reclaimers': {
      // Fortified Sloped Armored Bastion Gate with Twin Smokestacks
      for (const sign of [-1, 1] as const) {
        const px = sign * 18.8; // bottomW = 9.2 -> inner foot at 18.8 - 4.6 = 14.2m
        // Wide sloped armored bastion pier
        addSlopedTrapezoid(b, [px, 0, 0], 9.2, 14.0, 6.4, 10.2, 10.5, pal.primary, pal.secondary);
        addSlopedTrapezoid(b, [px, 10.5, 0], 6.4, 10.2, 5.4, 8.4, 9.8, pal.secondary, pal.accent);

        // Outward heavy blast-shield buttress fin
        addSlopedTrapezoid(
          b,
          [px + sign * 4.8, 0, 0],
          4.8,
          8.8,
          2.2,
          5.6,
          8.4,
          pal.secondary,
          pal.accent,
          0,
          [-sign * 1.4, 0, 0],
        );

        // Twin tall ribbed foundry smokestacks rising from each bastion shoulder!
        addRibbedSmokestack(b, [px, 20.0, -2.4], 1.85, 1.2, 14.5, 3, pal);
        addRibbedSmokestack(b, [px, 20.0, 2.4], 1.65, 1.1, 11.8, 2, pal);

        addCheckpointBeaconFlank(b, factionId, sign * 26.8, pal);
      }

      // Massive sloped armored overhead foundry girder (y = 19.6..25.4)
      addSlopedTrapezoid(b, [0, 19.6, 0], 40.0, 9.0, 36.4, 7.2, 5.8, pal.primary, pal.secondary);
      // Central armored foundry keystone & blazing furnace signal housing above the road axis
      addSlopedTrapezoid(b, [0, 25.4, 0], 8.8, 7.6, 6.2, 5.4, 3.8, pal.secondary, pal.accent);
      b.addBox({ center: [0, 27.1, 0], size: [3.6, 1.4, 6.0], style: pal.glow });
      // Blazing hot-orange furnace warning strip along bottom of cross-beam
      b.addBox({ center: [0, 19.4, 0], size: [27.4, 0.55, 3.4], style: pal.glow });
      break;
    }

    case 'archivists': {
      // Tall Twin Fluted Obelisks + Overhead Astrolabe Halo Portal
      for (const sign of [-1, 1] as const) {
        const px = sign * 17.6; // outer plinth radius 3.4 -> inner edge at 17.6 - 3.4 = 14.2m
        addSteppedTemplePlinth(b, px, 0, 3.4, 2.4, 3, pal);
        addFlutedObelisk(b, [px, 2.3, 0], 2.2, 0.95, 31.5, 5.4, pal);
        addCheckpointBeaconFlank(b, factionId, sign * 24.2, pal);
      }

      // Graceful elevated ceremonial alabaster lintel arch (bottom strictly >= 19.6m)
      addSlopedTrapezoid(b, [0, 19.6, 0], 35.6, 3.2, 34.4, 2.4, 2.4, pal.primary, pal.glow);

      // Pair of majestic concentric tilted golden astrolabe halo rings soaring above the road!
      b.addRingTruss({
        center: [0, 28.8, 0],
        radius: 8.8,
        tubeWidth: 0.78,
        tubeDepth: 0.62,
        segments: 24,
        rotation: [0.32, 0.2, 0.25],
        style: pal.primary,
        accentStyle: pal.glow,
      });
      b.addRingTruss({
        center: [0, 28.8, 0],
        radius: 5.8,
        tubeWidth: 0.58,
        tubeDepth: 0.48,
        segments: 20,
        rotation: [-0.48, -0.3, -0.38],
        style: pal.secondary,
        accentStyle: pal.glow,
      });
      break;
    }
  }

  return b.toBufferGeometry();
}

// ============================================================================
// Public Builder 3: Central Neutral Nexus Sanctuary Plaza (Radius ~48m)
// ============================================================================

/**
 * Builds the Central Neutral Nexus Sanctuary Plaza (`radius ~48m` radial cathedral ring,
 * 4 open cardinal N/S/E/W drive-through avenue arches, and an elevated floating central
 * neutral Peacekeeper Spire) — cleanly grounded at `y = 0` with open cardinal avenues and
 * central floor clearance so players & Peacekeepers glide smoothly through the world center.
 */
export function buildNeutralNexusHubGeometry(): THREE.BufferGeometry {
  const pal = NEUTRAL_PALETTE;
  const b = new VectorMeshBuilder();

  const ringR = NEUTRAL_NEXUS_RING_RADIUS; // 48m

  // 1. Elevated grand radial cathedral halo ring at r = 48m (y = 22.5m, completely above vehicles!)
  b.addRingTruss({
    center: [0, 23.0, 0],
    radius: ringR,
    tubeWidth: 3.4,
    tubeDepth: 2.8,
    segments: 32,
    rotation: [Math.PI * 0.5, 0, 0],
    style: pal.primary,
    accentStyle: pal.glow,
  });

  // Secondary slender golden crown halo hovering above the main ring
  b.addRingTruss({
    center: [0, 27.6, 0],
    radius: ringR - 1.5,
    tubeWidth: 1.2,
    tubeDepth: 1.1,
    segments: 32,
    rotation: [Math.PI * 0.5, 0, 0],
    style: pal.secondary,
    accentStyle: pal.glow,
  });

  // 2. 4 open cardinal avenue arches aligned to N (-Z), S (+Z), E (+X), W (-X)
  // Each cardinal arch spans 28m clear width & 20m+ vertical headroom!
  const cardinalYaws: readonly number[] = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  for (const yaw of cardinalYaws) {
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);
    const tanX = Math.cos(yaw);
    const tanZ = -Math.sin(yaw);

    // Archway center on the 48m sanctuary perimeter
    const archCx = dirX * ringR;
    const archCz = dirZ * ringR;

    // Pair of sleek alabaster-silver portal piers flanking the 28m-wide cardinal road
    for (const side of [-1, 1] as const) {
      const offset = side * 15.6; // clear opening between inner faces ~28m
      const px = archCx + tanX * offset;
      const pz = archCz + tanZ * offset;

      // Grounded stepped silver plinth
      addSteppedTemplePlinth(b, px, pz, 2.8, 2.2, 2, pal);
      // Tapered sentinel portal pier rising to tie into the cathedral halo ring
      b.addTaperedPrism({
        baseCenter: [px, 2.1, pz],
        height: 25.5,
        bottomRadius: 2.0,
        topRadius: 1.35,
        sides: 8,
        phaseAngle: Math.PI / 8,
        style: pal.primary,
        capStyle: pal.glow,
      });
      // Finial needle crowning each cardinal gateway pier
      b.addTaperedPrism({
        baseCenter: [px, 27.5, pz],
        height: 5.5,
        bottomRadius: 1.25,
        topRadius: 0,
        sides: 4,
        phaseAngle: Math.PI / 4,
        style: pal.glow,
        capStyle: pal.glow,
      });
    }

    // Soaring faceted cardinal avenue arch vault spanning the 28m road (crown ~34m, soffit >22m)
    b.addSegmentedArch({
      center: [archCx, 20.0, archCz],
      span: 31.2,
      height: 12.5,
      depth: 3.4,
      ringWidth: 2.2,
      segments: 10,
      pointed: 0.35,
      yaw,
      style: pal.primary,
      innerStyle: pal.glow,
    });
  }

  // 3. 4 diagonal intercardinal sanctuary buttress monoliths (at 45°, 135°, 225°, 315°)
  // Grounded at y = 0 on the 48m perimeter, supporting the cathedral ring while keeping
  // the entire interior plaza & cardinal axes completely wide open.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const bx = ca * ringR;
    const bz = sa * ringR;

    addSteppedTemplePlinth(b, bx, bz, 4.4, 2.6, 2, pal);
    b.addTaperedPrism({
      baseCenter: [bx, 2.5, bz],
      height: 22.0,
      bottomRadius: 2.9,
      topRadius: 1.9,
      sides: 8,
      phaseAngle: Math.PI / 8,
      style: pal.secondary,
      capStyle: pal.glow,
    });
    // Inward-sweeping cathedral flying buttress rib soaring high above the plaza (y = 24..36m)
    addAngledBeam(
      b,
      [bx, 23.5, bz],
      [ca * 18.0, 35.5, sa * 18.0],
      1.25,
      1.45,
      pal.primary,
    );
  }

  // 4. Elevated Central Floating Neutral Peacekeeper Spire (starts at y = 20.5m -> 100% drive-through underneath!)
  const spireBaseY = 20.5;
  // Inverted lower crystal keel hovering cleanly 20.5m above the central plaza floor
  b.addTaperedPrism({
    baseCenter: [0, spireBaseY, 0],
    height: 9.0,
    bottomRadius: 0.25,
    topRadius: 4.2,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.secondary,
    capStyle: pal.glow,
  });
  // Soaring upper silver-gold Peacekeeper Spire rising to y = 66m
  b.addTaperedPrism({
    baseCenter: [0, spireBaseY + 9.0, 0],
    height: 36.5,
    bottomRadius: 4.2,
    topRadius: 0,
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: pal.primary,
    capStyle: pal.glow,
  });
  // Equatorial gold harmonic collar at the spire heart
  b.addPolyhedron({
    center: [0, spireBaseY + 9.0, 0],
    radius: 4.8,
    kind: 'octahedron',
    scale: [1.0, 0.55, 1.0],
    style: pal.glow,
  });

  // Concentric neutral Peacekeeper halo rings orbiting the floating central spire
  b.addRingTruss({
    center: [0, 35.5, 0],
    radius: 17.5,
    tubeWidth: 1.35,
    tubeDepth: 1.05,
    segments: 28,
    rotation: [Math.PI * 0.5, 0, 0],
    style: pal.primary,
    accentStyle: pal.glow,
  });
  b.addRingTruss({
    center: [0, 35.5, 0],
    radius: 12.2,
    tubeWidth: 0.9,
    tubeDepth: 0.72,
    segments: 24,
    rotation: [0.58, 0.25, 0.42],
    style: pal.secondary,
    accentStyle: pal.glow,
  });
  b.addRingTruss({
    center: [0, 35.5, 0],
    radius: 10.0,
    tubeWidth: 0.78,
    tubeDepth: 0.62,
    segments: 24,
    rotation: [-0.62, -0.35, -0.46],
    style: pal.primary,
    accentStyle: pal.glow,
  });

  return b.toBufferGeometry();
}

// ============================================================================
// Public Builder 4: Perimeter Frontier Beacon Pylon (~24m Tall per Faction)
// ============================================================================

/**
 * Builds a tall (`~24m`) faction-styled frontier sentinel pylon marking quadrant borders
 * every `160m`, grounded cleanly at `y = 0`.
 */
export function buildBorderPylonGeometry(factionId: FactionId): THREE.BufferGeometry {
  const pal = getFactionArchitecturePalette(factionId);
  const b = new VectorMeshBuilder();

  switch (factionId) {
    case 'weavers': {
      // Folded origami razor-shard sentinel pylon (24m tall, ZERO boxes)
      b.addTaperedPrism({
        baseCenter: [0, 0, 0],
        height: 3.0,
        bottomRadius: [3.2, 2.6],
        topRadius: [2.0, 1.7],
        sides: 3,
        phaseAngle: 0.2,
        style: pal.secondary,
        capStyle: pal.accent,
      });
      b.addTaperedPrism({
        baseCenter: [0, 2.6, 0],
        height: 21.4,
        bottomRadius: [1.9, 1.5],
        topRadius: 0,
        sides: 4,
        phaseAngle: Math.PI / 4,
        twist: 0.32,
        style: pal.primary,
        capStyle: pal.glow,
      });
      // 3 sharp cantilevered origami wing-fins spiraling up the sentinel
      addOrigamiWingFin(b, [0, 8.5, 0], 0.3, (44 * Math.PI) / 180, 5.2, 1.15, 0.46, pal.secondary, pal.accent);
      addOrigamiWingFin(b, [0, 13.5, 0], 2.4, (50 * Math.PI) / 180, 4.4, 0.95, 0.4, pal.glow, pal.accent);
      addOrigamiWingFin(b, [0, 17.8, 0], 4.5, (55 * Math.PI) / 180, 3.6, 0.8, 0.35, pal.secondary, pal.glow);
      break;
    }

    case 'architects': {
      // Brutalist open-frame hollow cube-truss sentinel pylon (24m tall)
      const hs = 1.65;
      const railW = 0.62;
      b.addBox({ center: [0, 0.65, 0], size: [4.4, 1.3, 4.4], style: pal.secondary });
      for (const cx of [-hs, hs]) {
        for (const cz of [-hs, hs]) {
          b.addBox({ center: [cx, 12.0, cz], size: [railW, 24.0, railW], style: pal.primary });
        }
      }
      // Crisp horizontal cube tie-frames at regular grid intervals
      for (const y of [6.0, 12.0, 17.5, 23.4]) {
        b.addBox({ center: [0, y, hs], size: [hs * 2 + railW, 0.65, railW], style: pal.secondary });
        b.addBox({ center: [0, y, -hs], size: [hs * 2 + railW, 0.65, railW], style: pal.secondary });
        b.addBox({ center: [hs, y, 0], size: [railW, 0.65, hs * 2 - railW], style: pal.secondary });
        b.addBox({ center: [-hs, y, 0], size: [railW, 0.65, hs * 2 - railW], style: pal.secondary });
      }
      // Suspended glowing cyan beacon cube locked inside the upper frame
      b.addBox({ center: [0, 20.5, 0], size: [1.9, 1.9, 1.9], rotation: [0, Math.PI / 4, 0], style: pal.glow });
      break;
    }

    case 'reclaimers': {
      // Armored sloped bunker-foot + ribbed furnace sentinel smokestack (24m tall)
      addSlopedTrapezoid(b, [0, 0, 0], 6.4, 6.4, 4.0, 4.0, 5.2, pal.primary, pal.secondary);
      // 4 outward armored stabilizing fins
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        addSlopedTrapezoid(
          b,
          [Math.cos(a) * 3.2, 0, -Math.sin(a) * 3.2],
          2.6,
          1.4,
          1.1,
          0.9,
          6.8,
          pal.secondary,
          pal.accent,
          a,
          [-0.8, 0, 0],
        );
      }
      // Ribbed industrial smokestack rising cleanly to ~24m
      addRibbedSmokestack(b, [0, 4.8, 0], 1.75, 1.12, 17.9, 3, pal);
      break;
    }

    case 'archivists': {
      // Fluted alabaster ritual beacon obelisk + tilted golden halo ring (24m tall)
      addSteppedTemplePlinth(b, 0, 0, 3.6, 2.2, 3, pal);
      addFlutedObelisk(b, [0, 2.1, 0], 1.25, 0.52, 17.8, 3.8, pal);
      b.addRingTruss({
        center: [0, 19.6, 0],
        radius: 3.1,
        tubeWidth: 0.36,
        tubeDepth: 0.3,
        segments: 16,
        rotation: [0.55, 0.25, 0.42],
        style: pal.primary,
        accentStyle: pal.glow,
      });
      break;
    }
  }

  return b.toBufferGeometry();
}
