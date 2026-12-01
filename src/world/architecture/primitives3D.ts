import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type {
  BiomeId,
  DestructiblePartSpec,
  SectorGenContext,
  StructuralKind,
} from '../sectorTypes.ts';
import type { VaultStyle } from './grammarTypes.ts';

/** Local-to-world horizontal transform frame for a compiled megastructure. */
export interface MegastructureFrame {
  readonly megastructureId: string;
  readonly biomeId: BiomeId;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly yaw: number;
  readonly cosY: number;
  readonly sinY: number;
}

export function createMegastructureFrame(
  megastructureId: string,
  biomeId: BiomeId,
  originX: number,
  originY: number,
  originZ: number,
  yaw: number,
): MegastructureFrame {
  return {
    megastructureId,
    biomeId,
    originX,
    originY,
    originZ,
    yaw,
    cosY: Math.cos(yaw),
    sinY: Math.sin(yaw),
  };
}

/** Transforms a megastructure-local point `(lx, ly, lz)` into exact world coordinates (matching Three.js Euler Y). */
export function frameToWorld(frame: MegastructureFrame, local: Vec3): [number, number, number] {
  const [lx, ly, lz] = local;
  return [
    frame.originX + lx * frame.cosY + lz * frame.sinY,
    frame.originY + ly,
    frame.originZ - lx * frame.sinY + lz * frame.cosY,
  ];
}

/** Transforms a horizontal local unit direction `(dx, dz)` into world XZ direction. */
export function frameDirToWorld(
  frame: MegastructureFrame,
  dx: number,
  dz: number,
): readonly [number, number] {
  return [dx * frame.cosY + dz * frame.sinY, -dx * frame.sinY + dz * frame.cosY];
}

export interface MegastructurePalette {
  readonly deckTop: SurfaceStyle;
  readonly deckUnder: SurfaceStyle;
  readonly deckTrim: SurfaceStyle;
  readonly rampTop: SurfaceStyle;
  readonly columnMain: SurfaceStyle;
  readonly columnAccent: SurfaceStyle;
  readonly wallMain: SurfaceStyle;
  readonly wallTrim: SurfaceStyle;
  readonly vaultOuter: SurfaceStyle;
  readonly vaultInner: SurfaceStyle;
  readonly vaultSoffit: SurfaceStyle;
  readonly coreGlow: SurfaceStyle;
}

const PALETTE_CACHE = new Map<BiomeId, MegastructurePalette>();

const ORIGAMI_GLACIER_BASE = [0.045, 0.115, 0.155] as const;
const ORIGAMI_SLATE_BASE = [0.075, 0.165, 0.215] as const;
const ORIGAMI_FJORD_VOID = [0.018, 0.042, 0.062] as const;
const ORIGAMI_ICE_CYAN = [0.24, 0.96, 1.0] as const;
const ORIGAMI_CHAMPAGNE = [1.0, 0.84, 0.52] as const;

const LATTICE_OBSIDIAN_VIOLET = [0.045, 0.032, 0.088] as const;
const LATTICE_TITANIUM_VIOLET = [0.095, 0.072, 0.158] as const;
const LATTICE_VOID_VIOLET = [0.022, 0.016, 0.044] as const;
const LATTICE_COBALT_CYAN = [0.12, 0.66, 1.0] as const;
const LATTICE_ELECTRIC_MAGENTA = [1.0, 0.14, 0.66] as const;

export function getMegastructurePalette(biomeId: BiomeId): MegastructurePalette {
  const cached = PALETTE_CACHE.get(biomeId);
  if (cached) return cached;

  let pal: MegastructurePalette;
  switch (biomeId) {
    case 'origamiReach':
      pal = {
        deckTop: createSurfaceStyle({
          baseColor: ORIGAMI_GLACIER_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.48,
          emissiveStrength: 0.92,
          roughness: 0.14,
          edgeWidth: 1.05,
        }),
        deckUnder: createSurfaceStyle({
          baseColor: ORIGAMI_FJORD_VOID,
          glowColor: ORIGAMI_CHAMPAGNE,
          circuitDensity: 0.44,
          emissiveStrength: 1.42,
          roughness: 0.22,
          edgeWidth: 1.15,
        }),
        deckTrim: createSurfaceStyle({
          baseColor: ORIGAMI_SLATE_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.54,
          emissiveStrength: 1.52,
          roughness: 0.12,
          edgeWidth: 1.22,
        }),
        rampTop: createSurfaceStyle({
          baseColor: ORIGAMI_SLATE_BASE,
          glowColor: ORIGAMI_CHAMPAGNE,
          circuitDensity: 0.6,
          emissiveStrength: 1.35,
          roughness: 0.12,
          edgeWidth: 1.2,
        }),
        columnMain: createSurfaceStyle({
          baseColor: ORIGAMI_GLACIER_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.42,
          emissiveStrength: 0.88,
          roughness: 0.16,
          edgeWidth: 1.0,
        }),
        columnAccent: createSurfaceStyle({
          baseColor: ORIGAMI_SLATE_BASE,
          glowColor: ORIGAMI_CHAMPAGNE,
          circuitDensity: 0.54,
          emissiveStrength: 1.45,
          roughness: 0.12,
          edgeWidth: 1.2,
        }),
        wallMain: createSurfaceStyle({
          baseColor: ORIGAMI_GLACIER_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.44,
          emissiveStrength: 0.82,
          roughness: 0.18,
          edgeWidth: 0.95,
        }),
        wallTrim: createSurfaceStyle({
          baseColor: ORIGAMI_SLATE_BASE,
          glowColor: ORIGAMI_CHAMPAGNE,
          circuitDensity: 0.52,
          emissiveStrength: 1.35,
          roughness: 0.14,
          edgeWidth: 1.15,
        }),
        vaultOuter: createSurfaceStyle({
          baseColor: ORIGAMI_GLACIER_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.44,
          emissiveStrength: 0.84,
          roughness: 0.16,
          edgeWidth: 1.0,
        }),
        vaultInner: createSurfaceStyle({
          baseColor: ORIGAMI_FJORD_VOID,
          glowColor: ORIGAMI_CHAMPAGNE,
          circuitDensity: 0.6,
          emissiveStrength: 1.68,
          roughness: 0.12,
          edgeWidth: 1.32,
        }),
        vaultSoffit: createSurfaceStyle({
          baseColor: ORIGAMI_FJORD_VOID,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.34,
          emissiveStrength: 0.46,
          roughness: 0.24,
          edgeWidth: 0.85,
        }),
        coreGlow: createSurfaceStyle({
          baseColor: ORIGAMI_SLATE_BASE,
          glowColor: ORIGAMI_ICE_CYAN,
          circuitDensity: 0.72,
          emissiveStrength: 2.1,
          roughness: 0.08,
          edgeWidth: 1.45,
        }),
      };
      break;

    case 'lattice':
      pal = {
        deckTop: createSurfaceStyle({
          baseColor: LATTICE_OBSIDIAN_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.54,
          emissiveStrength: 0.95,
          roughness: 0.14,
          edgeWidth: 1.05,
        }),
        deckUnder: createSurfaceStyle({
          baseColor: LATTICE_VOID_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.48,
          emissiveStrength: 1.48,
          roughness: 0.2,
          edgeWidth: 1.15,
        }),
        deckTrim: createSurfaceStyle({
          baseColor: LATTICE_TITANIUM_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.58,
          emissiveStrength: 1.55,
          roughness: 0.11,
          edgeWidth: 1.2,
        }),
        rampTop: createSurfaceStyle({
          baseColor: LATTICE_TITANIUM_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.64,
          emissiveStrength: 1.38,
          roughness: 0.11,
          edgeWidth: 1.2,
        }),
        columnMain: createSurfaceStyle({
          baseColor: LATTICE_OBSIDIAN_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.46,
          emissiveStrength: 0.9,
          roughness: 0.15,
          edgeWidth: 1.0,
        }),
        columnAccent: createSurfaceStyle({
          baseColor: LATTICE_TITANIUM_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.52,
          emissiveStrength: 1.45,
          roughness: 0.12,
          edgeWidth: 1.18,
        }),
        wallMain: createSurfaceStyle({
          baseColor: LATTICE_OBSIDIAN_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.48,
          emissiveStrength: 0.85,
          roughness: 0.16,
          edgeWidth: 0.95,
        }),
        wallTrim: createSurfaceStyle({
          baseColor: LATTICE_TITANIUM_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.54,
          emissiveStrength: 1.36,
          roughness: 0.13,
          edgeWidth: 1.15,
        }),
        vaultOuter: createSurfaceStyle({
          baseColor: LATTICE_OBSIDIAN_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.46,
          emissiveStrength: 0.9,
          roughness: 0.15,
          edgeWidth: 1.0,
        }),
        vaultInner: createSurfaceStyle({
          baseColor: LATTICE_VOID_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.6,
          emissiveStrength: 1.72,
          roughness: 0.11,
          edgeWidth: 1.3,
        }),
        vaultSoffit: createSurfaceStyle({
          baseColor: LATTICE_VOID_VIOLET,
          glowColor: LATTICE_COBALT_CYAN,
          circuitDensity: 0.36,
          emissiveStrength: 0.46,
          roughness: 0.24,
          edgeWidth: 0.85,
        }),
        coreGlow: createSurfaceStyle({
          baseColor: LATTICE_TITANIUM_VIOLET,
          glowColor: LATTICE_ELECTRIC_MAGENTA,
          circuitDensity: 0.72,
          emissiveStrength: 2.1,
          roughness: 0.08,
          edgeWidth: 1.45,
        }),
      };
      break;

    case 'alabasterArchive':
      pal = {
        deckTop: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.34,
          emissiveStrength: 0.85,
          roughness: 0.18,
          edgeWidth: 1.0,
        }),
        deckUnder: createSurfaceStyle({
          baseColor: PALETTE_BASE.slate,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.46,
          emissiveStrength: 1.45,
          roughness: 0.2,
          edgeWidth: 1.15,
        }),
        deckTrim: createSurfaceStyle({
          baseColor: PALETTE_BASE.titanium,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.5,
          emissiveStrength: 1.5,
          roughness: 0.14,
          edgeWidth: 1.2,
        }),
        rampTop: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.44,
          emissiveStrength: 1.25,
          roughness: 0.14,
          edgeWidth: 1.15,
        }),
        columnMain: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.32,
          emissiveStrength: 0.82,
          roughness: 0.18,
          edgeWidth: 0.95,
        }),
        columnAccent: createSurfaceStyle({
          baseColor: PALETTE_BASE.slate,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.54,
          emissiveStrength: 1.48,
          roughness: 0.12,
          edgeWidth: 1.2,
        }),
        wallMain: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.34,
          emissiveStrength: 0.78,
          roughness: 0.2,
          edgeWidth: 0.95,
        }),
        wallTrim: createSurfaceStyle({
          baseColor: PALETTE_BASE.slate,
          glowColor: PALETTE_GLOW.iceWhite,
          circuitDensity: 0.48,
          emissiveStrength: 1.32,
          roughness: 0.14,
          edgeWidth: 1.15,
        }),
        vaultOuter: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.34,
          emissiveStrength: 0.85,
          roughness: 0.17,
          edgeWidth: 1.0,
        }),
        vaultInner: createSurfaceStyle({
          baseColor: PALETTE_BASE.slate,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.58,
          emissiveStrength: 1.65,
          roughness: 0.12,
          edgeWidth: 1.3,
        }),
        vaultSoffit: createSurfaceStyle({
          baseColor: [0.055, 0.065, 0.1],
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.34,
          emissiveStrength: 0.48,
          roughness: 0.22,
          edgeWidth: 0.85,
        }),
        coreGlow: createSurfaceStyle({
          baseColor: PALETTE_BASE.alabaster,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.65,
          emissiveStrength: 2.05,
          roughness: 0.08,
          edgeWidth: 1.4,
        }),
      };
      break;

    case 'overclockForge':
      pal = {
        deckTop: createSurfaceStyle({
          baseColor: PALETTE_BASE.charcoal,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.52,
          emissiveStrength: 0.98,
          roughness: 0.16,
          edgeWidth: 1.05,
        }),
        deckUnder: createSurfaceStyle({
          baseColor: PALETTE_BASE.deepVoid,
          glowColor: PALETTE_GLOW.hotOrange,
          circuitDensity: 0.5,
          emissiveStrength: 1.65,
          roughness: 0.22,
          edgeWidth: 1.2,
        }),
        deckTrim: createSurfaceStyle({
          baseColor: PALETTE_BASE.obsidian,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.58,
          emissiveStrength: 1.55,
          roughness: 0.14,
          edgeWidth: 1.25,
        }),
        rampTop: createSurfaceStyle({
          baseColor: PALETTE_BASE.slate,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.62,
          emissiveStrength: 1.42,
          roughness: 0.14,
          edgeWidth: 1.2,
        }),
        columnMain: createSurfaceStyle({
          baseColor: PALETTE_BASE.charcoal,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.48,
          emissiveStrength: 0.92,
          roughness: 0.18,
          edgeWidth: 1.0,
        }),
        columnAccent: createSurfaceStyle({
          baseColor: PALETTE_BASE.obsidian,
          glowColor: PALETTE_GLOW.hotOrange,
          circuitDensity: 0.56,
          emissiveStrength: 1.6,
          roughness: 0.14,
          edgeWidth: 1.2,
        }),
        wallMain: createSurfaceStyle({
          baseColor: PALETTE_BASE.charcoal,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.5,
          emissiveStrength: 0.88,
          roughness: 0.19,
          edgeWidth: 1.0,
        }),
        wallTrim: createSurfaceStyle({
          baseColor: PALETTE_BASE.obsidian,
          glowColor: PALETTE_GLOW.gold,
          circuitDensity: 0.56,
          emissiveStrength: 1.42,
          roughness: 0.14,
          edgeWidth: 1.2,
        }),
        vaultOuter: createSurfaceStyle({
          baseColor: PALETTE_BASE.charcoal,
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.48,
          emissiveStrength: 0.92,
          roughness: 0.17,
          edgeWidth: 1.0,
        }),
        vaultInner: createSurfaceStyle({
          baseColor: PALETTE_BASE.deepVoid,
          glowColor: PALETTE_GLOW.hotOrange,
          circuitDensity: 0.64,
          emissiveStrength: 1.85,
          roughness: 0.13,
          edgeWidth: 1.35,
        }),
        vaultSoffit: createSurfaceStyle({
          baseColor: [0.025, 0.018, 0.022],
          glowColor: PALETTE_GLOW.amber,
          circuitDensity: 0.38,
          emissiveStrength: 0.48,
          roughness: 0.24,
          edgeWidth: 0.85,
        }),
        coreGlow: createSurfaceStyle({
          baseColor: PALETTE_BASE.obsidian,
          glowColor: PALETTE_GLOW.hotOrange,
          circuitDensity: 0.72,
          emissiveStrength: 2.2,
          roughness: 0.08,
          edgeWidth: 1.45,
        }),
      };
      break;
  }

  PALETTE_CACHE.set(biomeId, pal);
  return pal;
}

export interface StructuralSupportLinks {
  readonly buildStage: 0 | 1 | 2 | 3 | 4;
  readonly supportParentIds?: readonly string[];
  readonly minSupportsRequired?: number;
  readonly maxHp?: number;
  readonly parcelId?: string | null;
}

export interface EmitPartOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly kind: StructuralKind;
  readonly localCenter: Vec3;
  readonly style: SurfaceStyle;
  readonly plateTagged?: boolean;
  readonly build: (builder: VectorMeshBuilder) => void;
}

/**
 * Shared megastructure part emitter: builds centered local geometry, transforms its origin
 * through `frame`, attaches exact `rotation: [0, frame.yaw, 0]`, and wires multi-support DAG fields.
 */
export function emitMegastructurePart(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: EmitPartOptions,
): DestructiblePartSpec {
  const localBuilder = new VectorMeshBuilder();
  opts.build(localBuilder);
  const geometry = localBuilder.toBufferGeometry();
  const worldPos = frameToWorld(frame, opts.localCenter);
  const fullId = `s_${ctx.sx}_${ctx.sz}_n_${opts.localId}`;

  const parents =
    opts.supportParentIds && opts.supportParentIds.length > 0 ? opts.supportParentIds : undefined;

  return ctx.addDestructiblePart({
    localId: opts.localId,
    kind: opts.kind,
    geometry,
    position: worldPos,
    rotation: [0, frame.yaw, 0],
    bounds: new THREE.Box3(),
    maxHp: opts.maxHp ?? 85,
    supportParentId: parents && parents.length === 1 ? parents[0]! : null,
    supportParentIds: parents,
    minSupportsRequired: parents ? opts.minSupportsRequired ?? 1 : undefined,
    buildStage: opts.buildStage,
    megastructureId: frame.megastructureId,
    parcelId: opts.parcelId ?? null,
    plateId: opts.plateTagged ? fullId : null,
    baseColor: opts.style.baseColor,
    glowColor: opts.style.glowColor,
  });
}

export interface DrivableSlabOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly kind?: 'deck' | 'roof' | 'plate';
  /** Local center of the TOP drivable surface `(cx, topY, cz)`. */
  readonly topCenter: Vec3;
  readonly width: number;
  readonly depth: number;
  readonly thickness?: number;
  readonly topStyle: SurfaceStyle;
  readonly underStyle: SurfaceStyle;
  readonly trimStyle?: SurfaceStyle;
  /** Optional glowing low curb bevel strips along the left/right edges (`<= 0.22m` tall). */
  readonly sideCurbs?: boolean;
}

/**
 * Emits a closed-manifold beveled drivable floor, mezzanine, or roof deck with glowing
 * edge trim and registers exact world-space `PlateCollider`s tagged with `plateId = part.id`.
 */
export function emitDrivableSlab(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: DrivableSlabOptions,
): DestructiblePartSpec {
  const thickness = Math.max(0.55, opts.thickness ?? 1.05);
  const hx = Math.max(0.8, opts.width * 0.5);
  const hz = Math.max(0.8, opts.depth * 0.5);
  const hy = thickness * 0.5;
  const ihx = Math.max(0.4, hx - Math.min(0.45, thickness * 0.35));
  const ihz = Math.max(0.4, hz - Math.min(0.45, thickness * 0.35));
  const trimStyle = opts.trimStyle ?? opts.underStyle;
  const [cx, topY, cz] = opts.topCenter;

  const part = emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: opts.kind ?? 'deck',
    localCenter: [cx, topY - hy, cz],
    style: opts.topStyle,
    plateTagged: true,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired,
    maxHp: opts.maxHp ?? 90,
    parcelId: opts.parcelId,
    build: (b) => {
      const t0: Vec3 = [-hx, hy, hz];
      const t1: Vec3 = [hx, hy, hz];
      const t2: Vec3 = [hx, hy, -hz];
      const t3: Vec3 = [-hx, hy, -hz];

      const b0: Vec3 = [-ihx, -hy, -ihz];
      const b1: Vec3 = [ihx, -hy, -ihz];
      const b2: Vec3 = [ihx, -hy, ihz];
      const b3: Vec3 = [-ihx, -hy, ihz];

      // Top drivable surface (+Y) & solid ceiling underside (-Y)
      b.addQuad(t0, t1, t2, t3, opts.topStyle, QUAD_EDGE_ALL);
      b.addQuad(b0, b1, b2, b3, opts.underStyle, QUAD_EDGE_ALL);

      // 4 outward-facing beveled edge trim faces
      b.addQuad(b3, b2, t1, t0, trimStyle, QUAD_EDGE_ALL);
      b.addQuad(b2, b1, t2, t1, trimStyle, QUAD_EDGE_ALL);
      b.addQuad(b1, b0, t3, t2, trimStyle, QUAD_EDGE_ALL);
      b.addQuad(b0, b3, t0, t3, trimStyle, QUAD_EDGE_ALL);

      // Optional low glowing guidance trims (height 0.18m < step-up clearance, crisp visual read)
      if (opts.sideCurbs && hx > 2.2) {
        const curbW = 0.28;
        const curbH = 0.18;
        b.addBox({
          center: [-hx + curbW * 0.55, hy + curbH * 0.5, 0],
          size: [curbW, curbH, Math.max(0.8, opts.depth - 0.5)],
          style: trimStyle,
        });
        b.addBox({
          center: [hx - curbW * 0.55, hy + curbH * 0.5, 0],
          size: [curbW, curbH, Math.max(0.8, opts.depth - 0.5)],
          style: trimStyle,
        });
      }
    },
  });

  // Exact world-space top quad matching mesh top face
  const w0 = frameToWorld(frame, [cx - hx, topY, cz + hz]);
  const w1 = frameToWorld(frame, [cx + hx, topY, cz + hz]);
  const w2 = frameToWorld(frame, [cx + hx, topY, cz - hz]);
  const w3 = frameToWorld(frame, [cx - hx, topY, cz - hz]);
  ctx.addPlateCollider([w0, w1, w2, w3], 'plate', frame.biomeId, part.id);
  return part;
}

export interface DrivablePolygonSlabOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly kind?: 'deck' | 'roof' | 'plate';
  readonly topCenter: Vec3;
  readonly radius: number;
  readonly sides: number;
  readonly thickness?: number;
  readonly phaseAngle?: number;
  readonly topStyle: SurfaceStyle;
  readonly underStyle: SurfaceStyle;
  readonly trimStyle?: SurfaceStyle;
}

/**
 * Emits a closed-manifold beveled regular-polygon drivable slab (e.g. hexagonal/octagonal
 * rotunda court or terrace) with exact matching triangular fan `PlateCollider`s (`plateId = part.id`).
 */
export function emitDrivablePolygonSlab(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: DrivablePolygonSlabOptions,
): DestructiblePartSpec {
  const sides = Math.max(5, Math.min(10, Math.floor(opts.sides)));
  const thickness = Math.max(0.6, opts.thickness ?? 1.1);
  const hy = thickness * 0.5;
  const r = Math.max(2.0, opts.radius);
  const ir = Math.max(1.2, r - Math.min(0.55, thickness * 0.4));
  const phase = opts.phaseAngle ?? Math.PI / sides;
  const trimStyle = opts.trimStyle ?? opts.underStyle;
  const [cx, topY, cz] = opts.topCenter;

  const topRingLocal: Vec3[] = [];
  const botRingLocal: Vec3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = phase + (i / sides) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    topRingLocal.push([ca * r, hy, -sa * r]);
    botRingLocal.push([ca * ir, -hy, -sa * ir]);
  }

  const part = emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: opts.kind ?? 'deck',
    localCenter: [cx, topY - hy, cz],
    style: opts.topStyle,
    plateTagged: true,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired,
    maxHp: opts.maxHp ?? 100,
    parcelId: opts.parcelId,
    build: (b) => {
      const topC: Vec3 = [0, hy, 0];
      const botC: Vec3 = [0, -hy, 0];
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const tA = topRingLocal[i]!;
        const tB = topRingLocal[next]!;
        const bA = botRingLocal[i]!;
        const bB = botRingLocal[next]!;
        b.addTri(topC, tA, tB, opts.topStyle, EDGE_ALL_TRI);
        b.addTri(botC, bB, bA, opts.underStyle, EDGE_ALL_TRI);
        b.addQuad(bA, bB, tB, tA, trimStyle, QUAD_EDGE_ALL);
      }
    },
  });

  const worldCenter = frameToWorld(frame, [cx, topY, cz]);
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const tA = topRingLocal[i]!;
    const tB = topRingLocal[next]!;
    const wA = frameToWorld(frame, [cx + tA[0], topY, cz + tA[2]]);
    const wB = frameToWorld(frame, [cx + tB[0], topY, cz + tB[2]]);
    ctx.addPlateCollider([worldCenter, wA, wB], 'plate', frame.biomeId, part.id);
  }
  return part;
}

export interface DrivableRampOptions extends StructuralSupportLinks {
  readonly localId: string;
  /** Local center of the start edge of the top drivable surface. */
  readonly start: Vec3;
  /** Local center of the end edge of the top drivable surface. */
  readonly end: Vec3;
  readonly width: number;
  readonly thickness?: number;
  readonly topStyle: SurfaceStyle;
  readonly underStyle: SurfaceStyle;
  readonly sideStyle?: SurfaceStyle;
}

/** Max allowed ramp slope tangent (`tan(25.5 deg) ≈ 0.477`, guaranteeing `ny >= 0.90`). */
const MAX_RAMP_SLOPE_TAN = Math.tan((25.5 * Math.PI) / 180);

/**
 * Emits a closed-manifold inclined ramp prism strictly clamped to `<= 26°` (`ny >= 0.89`),
 * with flush downward-extending thickness so bottom & top lips never snag wheels,
 * and registers an exact world-space `PlateCollider` (`plateId = part.id`).
 */
export function emitDrivableRamp(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: DrivableRampOptions,
): DestructiblePartSpec {
  const thickness = Math.max(0.6, opts.thickness ?? 1.0);
  const hw = Math.max(1.4, opts.width * 0.5);
  const sideStyle = opts.sideStyle ?? opts.underStyle;

  const dx = opts.end[0] - opts.start[0];
  const dz = opts.end[2] - opts.start[2];
  const run = Math.max(1.0, Math.hypot(dx, dz));
  const fx = dx / run;
  const fz = dz / run;
  // Right unit vector satisfying R x F = +Y
  const rx = -fz;
  const rz = fx;

  // Enforce strict <= 25.5 deg slope cap (ny >= 0.90)
  const rawDy = opts.end[1] - opts.start[1];
  const maxDy = run * MAX_RAMP_SLOPE_TAN;
  const clampedDy = Math.max(-maxDy, Math.min(maxDy, rawDy));
  const endY = opts.start[1] + clampedDy;

  const startTop: Vec3 = [opts.start[0], opts.start[1], opts.start[2]];
  const endTop: Vec3 = [opts.end[0], endY, opts.end[2]];

  const midX = (startTop[0] + endTop[0]) * 0.5;
  const midY = (startTop[1] + endTop[1]) * 0.5 - thickness * 0.5;
  const midZ = (startTop[2] + endTop[2]) * 0.5;

  const rel = (x: number, y: number, z: number): Vec3 => [x - midX, y - midY, z - midZ];

  const sL: Vec3 = [startTop[0] - rx * hw, startTop[1], startTop[2] - rz * hw];
  const sR: Vec3 = [startTop[0] + rx * hw, startTop[1], startTop[2] + rz * hw];
  const eR: Vec3 = [endTop[0] + rx * hw, endTop[1], endTop[2] + rz * hw];
  const eL: Vec3 = [endTop[0] - rx * hw, endTop[1], endTop[2] - rz * hw];

  const lsL = rel(sL[0], sL[1], sL[2]);
  const lsR = rel(sR[0], sR[1], sR[2]);
  const leR = rel(eR[0], eR[1], eR[2]);
  const leL = rel(eL[0], eL[1], eL[2]);

  const lbSL: Vec3 = [lsL[0], lsL[1] - thickness, lsL[2]];
  const lbSR: Vec3 = [lsR[0], lsR[1] - thickness, lsR[2]];
  const lbER: Vec3 = [leR[0], leR[1] - thickness, leR[2]];
  const lbEL: Vec3 = [leL[0], leL[1] - thickness, leL[2]];

  const part = emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: 'ramp',
    localCenter: [midX, midY, midZ],
    style: opts.topStyle,
    plateTagged: true,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired,
    maxHp: opts.maxHp ?? 80,
    parcelId: opts.parcelId,
    build: (b) => {
      // Top drivable surface (+Y / -F) & soffit underside (-Y / +F)
      b.addQuad(lsL, lsR, leR, leL, opts.topStyle, QUAD_EDGE_ALL);
      b.addQuad(lbSL, lbEL, lbER, lbSR, opts.underStyle, QUAD_EDGE_ALL);
      // 4 closed-manifold outward faces (start, end, right, left)
      b.addQuad(lbSL, lbSR, lsR, lsL, sideStyle, QUAD_EDGE_ALL);
      b.addQuad(lbER, lbEL, leL, leR, sideStyle, QUAD_EDGE_ALL);
      b.addQuad(lbSR, lbER, leR, lsR, sideStyle, QUAD_EDGE_ALL);
      b.addQuad(lbEL, lbSL, lsL, leL, sideStyle, QUAD_EDGE_ALL);
    },
  });

  ctx.addPlateCollider(
    [
      frameToWorld(frame, sL),
      frameToWorld(frame, sR),
      frameToWorld(frame, eR),
      frameToWorld(frame, eL),
    ],
    'plate',
    frame.biomeId,
    part.id,
  );
  return part;
}

export type ColumnVariant = 'faceted_pier' | 'tapered_pylon' | 'y_buttress' | 'twin_fin';

export interface StructuralColumnOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly x: number;
  readonly z: number;
  /** Local top Y of the column (base automatically grounds `-12.5m` below `baseY`, or deeper on slopes). */
  readonly baseY?: number;
  readonly topY: number;
  readonly groundDepth?: number;
  readonly radius?: number;
  readonly variant: ColumnVariant;
  readonly mainStyle: SurfaceStyle;
  readonly accentStyle: SurfaceStyle;
  readonly leanX?: number;
  readonly leanZ?: number;
}

/**
 * Emits a closed-manifold load-bearing architectural column grounded `-12.5m` into terrain
 * so steep mountain slopes never expose floating pier bases.
 */
export function emitStructuralColumn(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: StructuralColumnOptions,
): DestructiblePartSpec {
  const groundDepth = Math.max(12.5, opts.groundDepth ?? 12.5);
  const bottomY = (opts.baseY ?? 0) - groundDepth;
  const totalH = Math.max(4.0, opts.topY - bottomY);
  const halfH = totalH * 0.5;
  const r = Math.max(0.85, opts.radius ?? 1.45);
  const leanX = opts.leanX ?? 0;
  const leanZ = opts.leanZ ?? 0;

  return emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: 'pillar',
    localCenter: [opts.x, bottomY + halfH, opts.z],
    style: opts.mainStyle,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired,
    maxHp: opts.maxHp ?? 105,
    parcelId: opts.parcelId,
    build: (b) => {
      if (opts.variant === 'faceted_pier') {
        // Grounded hexagonal plinth + slender faceted shaft + flared glowing capital
        const plinthH = groundDepth + 1.6;
        const capH = 1.8;
        const shaftH = Math.max(1.5, totalH - plinthH - capH);
        b.addTaperedPrism({
          baseCenter: [0, -halfH, 0],
          height: plinthH,
          bottomRadius: r * 1.28,
          topRadius: r * 1.05,
          sides: 6,
          phaseAngle: Math.PI / 6,
          style: opts.accentStyle,
        });
        b.addTaperedPrism({
          baseCenter: [0, -halfH + plinthH, 0],
          height: shaftH,
          bottomRadius: r * 0.96,
          topRadius: r * 0.82,
          sides: 6,
          phaseAngle: Math.PI / 6,
          topOffset: [leanX, 0, leanZ],
          style: opts.mainStyle,
        });
        b.addTaperedPrism({
          baseCenter: [leanX, -halfH + plinthH + shaftH, leanZ],
          height: capH,
          bottomRadius: r * 0.85,
          topRadius: r * 1.32,
          sides: 6,
          phaseAngle: Math.PI / 6,
          style: opts.accentStyle,
        });
      } else if (opts.variant === 'tapered_pylon') {
        // Brutalist 4-sided chamfered pier with mid-height luminous collar
        b.addTaperedPrism({
          baseCenter: [0, -halfH, 0],
          height: totalH,
          bottomRadius: [r * 1.22, r * 1.04],
          topRadius: [r * 0.92, r * 0.88],
          sides: 4,
          phaseAngle: Math.PI / 4,
          topOffset: [leanX, 0, leanZ],
          style: opts.mainStyle,
          capStyle: opts.accentStyle,
        });
        b.addBox({
          center: [leanX * 0.55, 0.2, leanZ * 0.55],
          size: [r * 2.05, 1.15, r * 1.85],
          style: opts.accentStyle,
        });
      } else if (opts.variant === 'y_buttress') {
        // Heavy lower pier splitting into twin upper structural V-arms bracing the vault
        const trunkH = Math.max(2.5, totalH * 0.66);
        const armH = Math.max(2.0, totalH - trunkH);
        b.addTaperedPrism({
          baseCenter: [0, -halfH, 0],
          height: trunkH,
          bottomRadius: r * 1.25,
          topRadius: r * 0.92,
          sides: 5,
          style: opts.mainStyle,
        });
        for (const side of [-1, 1] as const) {
          b.addTaperedPrism({
            baseCenter: [0, -halfH + trunkH - 0.3, 0],
            height: armH + 0.3,
            bottomRadius: r * 0.56,
            topRadius: r * 0.48,
            sides: 4,
            phaseAngle: Math.PI / 4,
            topOffset: [leanX + side * r * 1.25, 0, leanZ],
            style: opts.accentStyle,
          });
        }
      } else {
        // twin_fin: paired tall origami blade piers with glowing central vertical spine
        const finSep = r * 0.68;
        for (const side of [-1, 1] as const) {
          b.addBox({
            center: [side * finSep, 0, 0],
            size: [r * 0.55, totalH, r * 1.65],
            style: opts.mainStyle,
          });
        }
        b.addBox({
          center: [0, 0.4, 0],
          size: [r * 0.48, Math.max(2, totalH - 1.2), r * 0.72],
          style: opts.accentStyle,
        });
      }
    },
  });
}

export type WallBayVariant = 'clerestory' | 'braced_chevron' | 'colonnade_screen';

export interface WallBayOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly baseY: number;
  readonly topY: number;
  readonly thickness?: number;
  readonly variant: WallBayVariant;
  readonly mainStyle: SurfaceStyle;
  readonly trimStyle: SurfaceStyle;
}

/**
 * Emits a closed-manifold perimeter wall bay spanning between `(x0, z0)` and `(x1, z1)`
 * with clerestory sky slots, diagonal structural chevrons, or rhythmic colonnade louvres.
 */
export function emitWallBay(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: WallBayOptions,
): DestructiblePartSpec {
  const dx = opts.x1 - opts.x0;
  const dz = opts.z1 - opts.z0;
  const span = Math.max(2.0, Math.hypot(dx, dz));
  const localYaw = Math.atan2(-dz, dx);
  const height = Math.max(3.0, opts.topY - opts.baseY);
  const halfH = height * 0.5;
  const thick = Math.max(0.8, opts.thickness ?? 1.4);
  const midX = (opts.x0 + opts.x1) * 0.5;
  const midZ = (opts.z0 + opts.z1) * 0.5;

  const rot: Vec3 = [0, localYaw, 0];

  return emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: 'wall',
    localCenter: [midX, opts.baseY + halfH, midZ],
    style: opts.mainStyle,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired ?? 1,
    maxHp: opts.maxHp ?? 80,
    parcelId: opts.parcelId,
    build: (b) => {
      if (opts.variant === 'clerestory') {
        // Grounded solid parapet + glowing upper header leaving a tall clerestory light window
        const lowH = height * 0.44;
        const headH = Math.max(1.4, height * 0.2);
        b.addBox({
          center: [0, -halfH + lowH * 0.5, 0],
          size: [span, lowH, thick],
          rotation: rot,
          style: opts.mainStyle,
        });
        b.addBox({
          center: [0, halfH - headH * 0.5, 0],
          size: [span, headH, thick * 1.15],
          rotation: rot,
          style: opts.trimStyle,
        });
        // Two sleek vertical mullions framing the skylight window
        const mullionH = Math.max(1.0, height - lowH - headH);
        const mullionY = -halfH + lowH + mullionH * 0.5;
        const c = Math.cos(localYaw);
        const s = Math.sin(localYaw);
        for (const frac of [-0.26, 0.26]) {
          const along = span * frac;
          b.addBox({
            center: [along * c, mullionY, -along * s],
            size: [0.75, mullionH, thick * 0.82],
            rotation: rot,
            style: opts.trimStyle,
          });
        }
      } else if (opts.variant === 'braced_chevron') {
        // Bold solid outer hull with diagonal origami chevron truss ribs
        b.addBox({
          center: [0, 0, 0],
          size: [span, height * 0.88, thick * 0.82],
          rotation: rot,
          style: opts.mainStyle,
        });
        b.addBox({
          center: [0, halfH - 0.65, 0],
          size: [span + 0.4, 1.3, thick * 1.3],
          rotation: rot,
          style: opts.trimStyle,
        });
        // Glowing central spine rib projecting slightly for dramatic indoor specular read
        b.addBox({
          center: [0, -0.35, 0],
          size: [span * 0.72, 1.0, thick * 1.38],
          rotation: rot,
          style: opts.trimStyle,
        });
      } else {
        // colonnade_screen: open architectural louvre fins between ground plinth & cornice beam
        const plinthH = Math.min(2.2, height * 0.24);
        const corniceH = Math.min(1.8, height * 0.2);
        b.addBox({
          center: [0, -halfH + plinthH * 0.5, 0],
          size: [span, plinthH, thick * 1.1],
          rotation: rot,
          style: opts.mainStyle,
        });
        b.addBox({
          center: [0, halfH - corniceH * 0.5, 0],
          size: [span, corniceH, thick * 1.2],
          rotation: rot,
          style: opts.trimStyle,
        });
        const finCount = Math.max(3, Math.min(5, Math.round(span / 3.4)));
        const finH = Math.max(1.2, height - plinthH - corniceH);
        const finY = -halfH + plinthH + finH * 0.5;
        const c = Math.cos(localYaw);
        const s = Math.sin(localYaw);
        for (let i = 0; i < finCount; i++) {
          const t = (i + 0.5) / finCount - 0.5;
          const along = t * (span * 0.86);
          b.addBox({
            center: [along * c, finY, -along * s],
            size: [0.68, finH, thick * 1.35],
            rotation: rot,
            style: i % 2 === 0 ? opts.mainStyle : opts.trimStyle,
          });
        }
      }
    },
  });
}

export interface VaultBayOptions extends StructuralSupportLinks {
  readonly localId: string;
  readonly vaultStyle: VaultStyle;
  readonly centerX: number;
  readonly centerZ: number;
  /** Clear interior span across X. */
  readonly spanWidth: number;
  /** Longitudinal bay depth along Z. */
  readonly bayDepth: number;
  /** Elevation where the vault springs upward (always `>= tierHeight`). */
  readonly springY: number;
  /** Additional soaring peak height above `springY` (`5..12m`). */
  readonly peakExtra: number;
  readonly asymmetryRatio: number;
  readonly ribLean: number;
  readonly outerStyle: SurfaceStyle;
  readonly innerStyle: SurfaceStyle;
  readonly soffitStyle?: SurfaceStyle;
  readonly accentStyle: SurfaceStyle;
  /** Optional flat drivable roof promenade deck on top of the vault bay. */
  readonly drivableRoofTopY?: number;
}

/**
 * Emits a closed-manifold overhead architectural vault bay implementing all 7 distinct
 * `VaultStyle` silhouettes with solid dark-obsidian canopy soffits, upper enclosure friezes,
 * illuminated interior rib light-strips, and exact matching ceiling colliders.
 */
export function emitVaultBay(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: VaultBayOptions,
): DestructiblePartSpec {
  const span = Math.max(14, opts.spanWidth);
  const halfSpan = span * 0.5;
  const depth = Math.max(6, opts.bayDepth);
  const peak = Math.max(4.5, opts.peakExtra);
  const asymShift = (opts.asymmetryRatio - 1.0) * halfSpan * 0.32;
  const leanZ = opts.ribLean * depth * 0.45;
  const roofCenterY = opts.springY + peak * 0.45;
  const isDrivableRoof = opts.drivableRoofTopY !== undefined;
  const soffitStyle = opts.soffitStyle ?? opts.outerStyle;

  const part = emitMegastructurePart(ctx, frame, {
    localId: opts.localId,
    kind: opts.vaultStyle === 'splayed_rib_arches' ? 'rib' : 'roof',
    localCenter: [opts.centerX, roofCenterY, opts.centerZ],
    style: opts.outerStyle,
    plateTagged: isDrivableRoof,
    buildStage: opts.buildStage,
    supportParentIds: opts.supportParentIds,
    minSupportsRequired: opts.minSupportsRequired ?? 2,
    maxHp: opts.maxHp ?? 75,
    parcelId: opts.parcelId,
    build: (b) => {
      const localSpringY = opts.springY - roofCenterY;
      const localPeakY = localSpringY + peak;

      const emitPitchedCanopyWings = (
        slotHalf: number,
        shiftX: number,
        eaveY: number,
        ridgeY: number,
        thick: number,
        zShift: number,
        withUnderRibs: boolean,
      ): void => {
        for (const side of [-1, 1] as const) {
          const eaveX = side * (halfSpan + 1.1);
          const ridgeX = shiftX + side * slotHalf;
          const wingDx = ridgeX - eaveX;
          const wingDy = ridgeY - eaveY;
          const wingLen = Math.hypot(wingDx, wingDy);
          const tiltZ = Math.atan2(wingDy, Math.abs(wingDx)) * -side;
          b.addBox({
            center: [(eaveX + ridgeX) * 0.5, (eaveY + ridgeY) * 0.5, zShift],
            size: [wingLen, thick, depth * 0.98],
            rotation: [0, 0, tiltZ],
            style: opts.outerStyle,
            faceStyles: { '-y': soffitStyle },
          });
          if (withUnderRibs) {
            b.addBox({
              center: [(eaveX + ridgeX) * 0.5, (eaveY + ridgeY) * 0.5 - 0.68, 0],
              size: [wingLen * 0.92, 0.58, 1.15],
              rotation: [0, 0, tiltZ],
              style: opts.innerStyle,
            });
          }
        }
      };

      const emitSolidCanopySlab = (centerY: number, thick = 0.95): void => {
        b.addBox({
          center: [0, centerY, 0],
          size: [span + 2.4, thick, depth * 0.99],
          style: opts.outerStyle,
          faceStyles: { '-y': soffitStyle },
        });
      };

      // Architectural cathedral enclosure framing: upper haunch drop-friezes closing the side sky gap
      // (descends to vaultSpringY - 3.5m >= tierH + 4.3m) + crisp glowing interior cornice & rib light-strips
      const friezeH = 3.9;
      for (const side of [-1, 1] as const) {
        b.addBox({
          center: [side * (halfSpan - 0.15), localSpringY - friezeH * 0.5 + 0.4, 0],
          size: [1.15, friezeH, depth * 0.99],
          style: soffitStyle,
          faceStyles: { '+x': opts.outerStyle, '-x': opts.outerStyle },
        });
        // Glowing interior cornice light-strip framing the vaulted nave shoulder
        b.addBox({
          center: [side * (halfSpan - 0.82), localSpringY - friezeH + 0.55, 0],
          size: [0.24, 0.24, depth * 0.98],
          style: opts.accentStyle,
        });
        // Longitudinal recessed soffit rib accent light-strip
        b.addBox({
          center: [side * halfSpan * 0.62, localSpringY + peak * 0.3, 0],
          size: [0.34, 0.22, depth * 0.98],
          style: opts.innerStyle,
        });
      }
      // Transverse bay-boundary luminous architrave rib
      b.addBox({
        center: [0, localSpringY + 0.24, -depth * 0.46],
        size: [span - 1.4, 0.32, 0.36],
        style: opts.accentStyle,
      });

      switch (opts.vaultStyle) {
        case 'origami_chevron': {
          // Twin steep folded dark-obsidian roof wings capped by a raised ridge louver hood
          const slotHalf = Math.min(1.15, span * 0.045);
          emitPitchedCanopyWings(
            slotHalf,
            asymShift,
            localSpringY,
            localPeakY,
            1.05,
            leanZ * 0.3,
            true,
          );
          // Raised solid dark-obsidian ridge hood enclosing the clerestory spine overhead
          b.addBox({
            center: [asymShift, localPeakY + 0.62, 0],
            size: [slotHalf * 3.4, 0.72, depth * 0.99],
            style: opts.outerStyle,
            faceStyles: { '-y': soffitStyle },
          });
          // Glowing central ridge bridge struts framing indirect clerestory light
          for (const zFrac of [-0.35, 0.35]) {
            b.addBox({
              center: [asymShift, localPeakY - 0.22, depth * zFrac],
              size: [slotHalf * 2.5, 0.62, 0.95],
              style: opts.accentStyle,
            });
          }
          break;
        }

        case 'brutalist_coffer': {
          // Deep geometric coffered ceiling beams capped by a solid dark-obsidian canopy deck
          const deckY = localSpringY + peak * 0.42;
          for (const zFrac of [-0.38, 0.38]) {
            b.addBox({
              center: [0, deckY, depth * zFrac],
              size: [span + 2.4, 1.85, 1.8],
              style: opts.outerStyle,
              faceStyles: { '-y': opts.innerStyle },
            });
          }
          for (const xFrac of [-0.46, -0.16, 0.16, 0.46]) {
            b.addBox({
              center: [span * xFrac, deckY + 0.55, 0],
              size: [1.75, 1.5, depth * 0.96],
              style: Math.abs(xFrac) < 0.25 ? opts.accentStyle : opts.outerStyle,
              faceStyles: { '-y': opts.innerStyle },
            });
          }
          emitSolidCanopySlab(deckY + 1.55, 0.95);
          break;
        }

        case 'splayed_rib_arches': {
          // Twin soaring pointed segmented arch ribs sheathed in pitched dark-obsidian vault canopy panels
          const archOffsets = [-depth * 0.28, depth * 0.28];
          for (let i = 0; i < archOffsets.length; i++) {
            const zOff = archOffsets[i]!;
            b.addSegmentedArch({
              center: [0, localSpringY - 1.2, zOff],
              span: span + 0.8,
              height: peak + 2.2,
              depth: 1.75,
              ringWidth: 1.45,
              segments: 8,
              pointed: 0.46,
              yaw: opts.ribLean * 0.25 * (i === 0 ? 1 : -1),
              style: opts.outerStyle,
              innerStyle: opts.innerStyle,
            });
          }
          emitPitchedCanopyWings(0.35, 0, localSpringY + 0.35, localPeakY + 0.85, 0.88, 0, false);
          // Crown ridge luminous spine connecting the splayed arches
          b.addBox({
            center: [0, localPeakY + 0.3, 0],
            size: [1.35, 0.95, depth * 0.98],
            style: opts.accentStyle,
          });
          break;
        }

        case 'suspended_tension_rings': {
          // Solid dark-obsidian upper canopy housing a suspended luminous octagonal tension halo
          const ringY = localSpringY + peak * 0.52;
          const ringR = Math.min(halfSpan * 0.66, depth * 0.46 + 3.2);
          b.addRingTruss({
            center: [asymShift * 0.5, ringY, 0],
            radius: ringR,
            tubeWidth: 1.05,
            tubeDepth: 1.1,
            segments: 8,
            rotation: [Math.PI * 0.5 + opts.ribLean * 0.25, 0, 0],
            spokes: 4,
            style: opts.accentStyle,
            accentStyle: opts.innerStyle,
          });
          for (const side of [-1, 1] as const) {
            const beamLen = Math.max(3.5, halfSpan - ringR * 0.68);
            b.addBox({
              center: [side * (halfSpan - beamLen * 0.45), ringY + 0.4, 0],
              size: [beamLen, 1.25, 1.9],
              style: opts.outerStyle,
              faceStyles: { '-y': opts.innerStyle },
            });
          }
          emitSolidCanopySlab(ringY + 2.1, 0.95);
          break;
        }

        case 'staggered_diagonal_baffles': {
          // Dramatic angled interior louver baffles capped by a solid dark-obsidian upper canopy
          const baffleCount = 3;
          const diagYaw = (opts.ribLean >= 0 ? 1 : -1) * 0.28;
          for (let i = 0; i < baffleCount; i++) {
            const t = (i + 0.5) / baffleCount - 0.5;
            const bz = t * depth * 0.82;
            const by = localSpringY + peak * (0.35 + (i % 2) * 0.24);
            b.addBox({
              center: [asymShift * 0.35 * (i - 1), by, bz],
              size: [span + 1.8, 2.2, 1.15],
              rotation: [0.22, diagYaw, 0],
              style: i === 1 ? opts.accentStyle : opts.outerStyle,
              faceStyles: { '-y': opts.innerStyle },
            });
          }
          emitSolidCanopySlab(localPeakY + 0.35, 0.95);
          break;
        }

        case 'open_oculus_dome': {
          // Solid dark-obsidian coffered roof aprons framing a crisp central octagonal sky oculus
          const oculusR = Math.min(halfSpan * 0.36, depth * 0.32 + 1.6);
          const domeDeckY = localPeakY - 0.1;
          b.addRingTruss({
            center: [0, localPeakY - 0.4, 0],
            radius: oculusR,
            tubeWidth: 1.05,
            tubeDepth: 1.2,
            segments: 8,
            rotation: [Math.PI * 0.5, 0, 0],
            style: opts.accentStyle,
          });
          // Solid side canopy decks enclosing left & right shoulders around the central oculus
          const sideDeckW = Math.max(2.0, halfSpan + 1.1 - oculusR * 0.85);
          for (const side of [-1, 1] as const) {
            b.addBox({
              center: [side * (oculusR * 0.85 + sideDeckW * 0.5), domeDeckY, 0],
              size: [sideDeckW, 0.92, depth * 0.99],
              style: opts.outerStyle,
              faceStyles: { '-y': soffitStyle },
            });
          }
          // Solid fore & aft canopy aprons closing the ceiling in front/behind the oculus opening
          const endDeckD = depth * 0.5 - oculusR * 0.86;
          if (endDeckD > 0.75) {
            for (const zSign of [-1, 1] as const) {
              b.addBox({
                center: [0, domeDeckY, zSign * (oculusR * 0.86 + endDeckD * 0.5)],
                size: [oculusR * 1.9, 0.92, endDeckD],
                style: opts.outerStyle,
                faceStyles: { '-y': soffitStyle },
              });
            }
          }
          // 4 diagonal cathedral ribs rising from bay corners to the central oculus ring
          for (const sxSign of [-1, 1] as const) {
            for (const szSign of [-1, 1] as const) {
              const p0X = sxSign * halfSpan;
              const p0Z = szSign * depth * 0.42;
              const p1X = sxSign * oculusR * 0.72;
              const p1Z = szSign * oculusR * 0.72;
              const rDx = p1X - p0X;
              const rDy = localPeakY - 0.4 - localSpringY;
              const rDz = p1Z - p0Z;
              const horiz = Math.hypot(rDx, rDz);
              const ribLen = Math.hypot(horiz, rDy);
              const ribYaw = Math.atan2(rDx, rDz);
              const ribPitch = -Math.atan2(rDy, horiz);
              b.addBox({
                center: [
                  (p0X + p1X) * 0.5,
                  (localSpringY + localPeakY - 0.4) * 0.5,
                  (p0Z + p1Z) * 0.5,
                ],
                size: [1.35, 1.25, ribLen],
                rotation: [ribPitch, ribYaw, 0],
                style: opts.outerStyle,
                faceStyles: { '-y': opts.innerStyle },
              });
            }
          }
          break;
        }

        case 'asymmetric_overhang_fins': {
          // Overlapping stepped dark-obsidian canopy wings with illuminated underside clerestory reveals
          const highSide = opts.asymmetryRatio >= 1.0 ? 1 : -1;
          const stepCount = 3;
          for (let i = 0; i < stepCount; i++) {
            const frac = i / (stepCount - 1);
            const finX = highSide * (-halfSpan * 0.48 + frac * halfSpan * 1.02);
            const finY = localSpringY + peak * (0.28 + frac * 0.62);
            const finW = span * (0.56 - frac * 0.04);
            b.addBox({
              center: [finX, finY, leanZ * (frac - 0.5)],
              size: [finW, 1.12, depth * 0.99],
              rotation: [0, 0, highSide * 0.14],
              style: i === stepCount - 1 ? opts.accentStyle : opts.outerStyle,
              faceStyles: { '-y': soffitStyle },
            });
          }
          // Sweeping underside illuminated tie-rib anchoring the stepped canopy wings
          b.addBox({
            center: [0, localSpringY + peak * 0.24, 0],
            size: [span + 1.2, 0.88, 1.35],
            rotation: [0, 0, highSide * 0.12],
            style: opts.innerStyle,
          });
          break;
        }
      }

      // Optional flat drivable roof promenade strip on top of the vault
      if (isDrivableRoof) {
        const localRoofTopY = opts.drivableRoofTopY! - roofCenterY;
        const deckThick = 1.0;
        b.addBox({
          center: [0, localRoofTopY - deckThick * 0.5, 0],
          size: [span * 0.86, deckThick, depth],
          style: opts.outerStyle,
          faceStyles: { '+y': opts.accentStyle, '-y': soffitStyle },
        });
      }
    },
  });

  if (isDrivableRoof) {
    const rw = span * 0.43;
    const rd = depth * 0.5;
    const ry = opts.drivableRoofTopY!;
    ctx.addPlateCollider(
      [
        frameToWorld(frame, [opts.centerX - rw, ry, opts.centerZ + rd]),
        frameToWorld(frame, [opts.centerX + rw, ry, opts.centerZ + rd]),
        frameToWorld(frame, [opts.centerX + rw, ry, opts.centerZ - rd]),
        frameToWorld(frame, [opts.centerX - rw, ry, opts.centerZ - rd]),
      ],
      'plate',
      frame.biomeId,
      part.id,
    );
  }

  return part;
}
