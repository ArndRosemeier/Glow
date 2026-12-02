import * as THREE from 'three';
import type { GraftKind, GraftedAdditionRecord } from '../../destruction/sectorDelta.ts';
import {
  FACTION_DEFINITIONS,
  pickCompetingFaction,
  type FactionId,
} from '../../factions/index.ts';
import {
  PALETTE_BASE,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type { BiomeId, StructuralKind } from '../sectorTypes.ts';

export const ALL_GRAFT_KINDS: readonly GraftKind[] = [
  'cantilever_wing',
  'buttress_fin_array',
  'overlook_deck_ramp',
  'faction_spire_crown',
];

export const GRAFT_KIND_LABELS: Readonly<Record<GraftKind, string>> = {
  cantilever_wing: 'CANTILEVER WING',
  buttress_fin_array: 'BUTTRESS FIN ARRAY',
  overlook_deck_ramp: 'OVERLOOK DECK RAMP',
  faction_spire_crown: 'FACTION SPIRE CROWN',
};

/** Maximum cross-faction grafted additions per host megastructure or tower. */
export const MAX_GRAFTS_PER_HOST = 2;

export type GrandPlanTargetKind = 'stage_expansion' | 'cross_faction_graft';

/** Live actionable Grand Plan site returned by `SectorManager.getGrandPlanTargetsInActiveSectors()`. */
export interface GrandPlanTarget {
  readonly id: string;
  readonly kind: GrandPlanTargetKind;
  readonly sx: number;
  readonly sz: number;
  readonly biomeId: BiomeId;
  readonly nativeFactionId: FactionId;
  readonly megastructureId?: string;
  readonly hostNodeId?: string;
  readonly currentStage?: 1 | 2 | 3 | 4;
  readonly nextStage?: 2 | 3 | 4;
  readonly graftKind?: GraftKind;
  readonly existingGraftCount: number;
  readonly anchorPosition: readonly [number, number, number];
  readonly yaw: number;
  readonly label: string;
}

export interface StageAdvanceResult {
  readonly advanced: boolean;
  readonly megastructureId: string;
  readonly previousStage: 1 | 2 | 3 | 4;
  readonly newStage: 1 | 2 | 3 | 4;
  readonly mountedPartIds: readonly string[];
  readonly mountedPlateCount: number;
  readonly hybridFactionId?: FactionId;
}

export interface BuiltGraftPart {
  readonly geometry: THREE.BufferGeometry;
  readonly kind: StructuralKind;
  readonly maxHp: number;
  readonly baseColor: RgbTuple;
  readonly glowColor: RgbTuple;
  readonly worldPlatePolygons: readonly (readonly Vec3[])[];
}

/**
 * Deterministic initial megastructure `buildStage` (`1..4`) for sector `(sx, sz, seed)`.
 * - Weaver inner sector `(-2, -2)` always spawns at Stage 4 so the sanctuary hero hall & collapse tests stay dramatic.
 * - Adjacent Weaver sectors `(-3, -2)` and `(-1, -2)` deterministically spawn at Stage 2 so players
 *   quickly encounter active monumental Grand Plan construction nearby.
 * - Across the open world, ~35% of sectors begin in staged construction (`Stage 1` or `Stage 2`).
 */
export function resolveInitialMegastructureStage(
  sx: number,
  sz: number,
  seed: number,
): 1 | 2 | 3 | 4 {
  if (sx === -2 && sz === -2) return 4;
  if ((sx === -3 && sz === -2) || (sx === -1 && sz === -2)) return 2;

  const h = mixHash32(
    Math.imul(sx | 0, 374761393) ^
      Math.imul(sz | 0, 668265263) ^
      Math.imul(seed | 0, 2246822519) ^
      0x47524e44,
  );
  const bucket = (h >>> 0) % 100;
  if (bucket < 12) return 1;
  if (bucket < 35) return 2;
  return 4;
}

/**
 * Tints an existing Tron `BufferGeometry`'s `aGlowColor` & `aBaseColor` attributes
 * toward an adopting Builder's faction palette to create visible cross-faction hybrid stages
 * while strictly reusing `tronVectorSurface` (zero new shaders).
 */
export function recolorGeometryGlowForFaction(
  geometry: THREE.BufferGeometry,
  factionId: FactionId,
): void {
  const def = FACTION_DEFINITIONS[factionId];
  const glowAttr = geometry.getAttribute('aGlowColor');
  if (glowAttr instanceof THREE.BufferAttribute) {
    const arr = glowAttr.array as Float32Array;
    const [gr, gg, gb] = def.glowColor;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = arr[i]! * 0.2 + gr * 0.8;
      arr[i + 1] = arr[i + 1]! * 0.2 + gg * 0.8;
      arr[i + 2] = arr[i + 2]! * 0.2 + gb * 0.8;
    }
    glowAttr.needsUpdate = true;
  }

  const baseAttr = geometry.getAttribute('aBaseColor');
  if (baseAttr instanceof THREE.BufferAttribute) {
    const arr = baseAttr.array as Float32Array;
    const [br, bg, bb] = def.baseColor;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = arr[i]! * 0.65 + br * 0.35;
      arr[i + 1] = arr[i + 1]! * 0.65 + bg * 0.35;
      arr[i + 2] = arr[i + 2]! * 0.65 + bb * 0.35;
    }
    baseAttr.needsUpdate = true;
  }
}

function makeGraftStyles(factionId: FactionId): {
  hull: SurfaceStyle;
  trim: SurfaceStyle;
  glow: SurfaceStyle;
  deck: SurfaceStyle;
} {
  const def = FACTION_DEFINITIONS[factionId];
  return {
    hull: createSurfaceStyle({
      baseColor: def.baseColor,
      glowColor: def.glowColor,
      circuitDensity: 0.56,
      emissiveStrength: 1.18,
      roughness: 0.14,
      edgeWidth: 1.25,
    }),
    trim: createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: def.glowColor,
      circuitDensity: 0.64,
      emissiveStrength: 1.85,
      roughness: 0.11,
      edgeWidth: 1.45,
    }),
    glow: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: def.glowColor,
      circuitDensity: 0.42,
      emissiveStrength: 2.45,
      roughness: 0.08,
      edgeWidth: 1.65,
    }),
    deck: createSurfaceStyle({
      baseColor: PALETTE_BASE.slate,
      glowColor: def.glowColor,
      circuitDensity: 0.62,
      emissiveStrength: 1.38,
      roughness: 0.12,
      edgeWidth: 1.2,
    }),
  };
}

function transformLocalPoint(
  local: Vec3,
  origin: readonly [number, number, number],
  yaw: number,
  scale: number,
): Vec3 {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const lx = local[0] * scale;
  const ly = local[1] * scale;
  const lz = local[2] * scale;
  return [
    origin[0] + lx * cosY + lz * sinY,
    origin[1] + ly,
    origin[2] - lx * sinY + lz * cosY,
  ];
}

function buildCantileverWing(
  builder: VectorMeshBuilder,
  styles: ReturnType<typeof makeGraftStyles>,
): void {
  // Structural mounting collar bolted into the host flank at z = 0
  builder.addBox({
    center: [0, 0.2, 0.7],
    size: [5.4, 3.2, 1.5],
    style: styles.hull,
  });

  // Main asymmetric vaulted overhang wing projecting outward along +Z
  builder.addBox({
    center: [0.35, 1.35, 4.9],
    size: [7.4, 1.05, 8.6],
    rotation: [-0.07, 0.04, 0.09],
    style: styles.hull,
  });

  // Glowing canopy rib spine along top crest
  builder.addBox({
    center: [0.25, 2.25, 4.8],
    size: [1.35, 0.82, 8.8],
    rotation: [-0.07, 0.04, 0.06],
    style: styles.glow,
  });

  // Flanking swept origami wing blades
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * 3.85 + 0.25, 0.95, 5.2],
      size: [0.62, 1.85, 7.6],
      rotation: [-0.08, side * 0.1, side * 0.34],
      style: styles.trim,
    });
    // Angled knee-brace truss strut back to host anchor below
    builder.addTrussSpan({
      start: [side * 2.1, -3.4, 0.35],
      end: [side * 2.75, 0.9, 6.2],
      width: 0.72,
      height: 0.72,
      segments: 3,
      crossSection: 'triangle',
      strutThickness: 0.16,
      style: styles.hull,
    });
  }

  // Faceted wingtip collector beacon at outer nose
  builder.addPolyhedron({
    center: [0.35, 1.7, 9.4],
    radius: 1.45,
    kind: 'octahedron',
    scale: [1.25, 0.82, 1.65],
    style: styles.glow,
  });
}

function buildButtressFinArray(
  builder: VectorMeshBuilder,
  styles: ReturnType<typeof makeGraftStyles>,
): void {
  // Heavy segmented clamp band anchored to host column/wall
  builder.addTaperedPrism({
    baseCenter: [0, -2.6, 0.45],
    height: 5.4,
    bottomRadius: 2.35,
    topRadius: 1.95,
    sides: 6,
    style: styles.hull,
    capStyle: styles.trim,
  });

  // 3 dramatic splayed ribbed fin buttresses fanning radially outward
  const finAngles = [-0.54, 0, 0.54] as const;
  for (let i = 0; i < finAngles.length; i++) {
    const a = finAngles[i]!;
    const reach = i === 1 ? 5.6 : 4.7;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const midX = sinA * (reach * 0.52);
    const midZ = 0.8 + cosA * (reach * 0.52);

    // Primary raked armored fin blade
    builder.addBox({
      center: [midX, -0.35, midZ],
      size: [0.68, 7.2, reach],
      rotation: [-0.26, a, 0],
      style: styles.hull,
    });
    // Luminous outer energy ridge spine
    builder.addBox({
      center: [sinA * (reach * 0.78), 0.75, 0.8 + cosA * (reach * 0.78)],
      size: [0.34, 5.8, 1.15],
      rotation: [-0.26, a, 0],
      style: styles.glow,
    });
    // Lower diagonal buttress heel foot
    builder.addBox({
      center: [sinA * (reach * 0.68), -3.55, 0.8 + cosA * (reach * 0.68)],
      size: [0.95, 1.25, 2.2],
      rotation: [0, a, 0],
      style: styles.trim,
    });
  }
}

function buildOverlookDeckRamp(
  builder: VectorMeshBuilder,
  styles: ReturnType<typeof makeGraftStyles>,
  record: GraftedAdditionRecord,
): Array<readonly Vec3[]> {
  // Horizontal overlook terrace deck (top surface at local y = 0, z in [0.4, 7.2], width = 6.8m)
  const deckW = 6.8;
  const hx = deckW * 0.5;
  const z0 = 0.4;
  const z1 = 7.2;
  const thick = 0.95;

  const dt0: Vec3 = [-hx, 0, z1];
  const dt1: Vec3 = [hx, 0, z1];
  const dt2: Vec3 = [hx, 0, z0];
  const dt3: Vec3 = [-hx, 0, z0];
  const db0: Vec3 = [-hx + 0.35, -thick, z0 + 0.25];
  const db1: Vec3 = [hx - 0.35, -thick, z0 + 0.25];
  const db2: Vec3 = [hx - 0.35, -thick, z1 - 0.25];
  const db3: Vec3 = [-hx + 0.35, -thick, z1 - 0.25];

  builder.addQuad(dt0, dt1, dt2, dt3, styles.deck, QUAD_EDGE_ALL);
  builder.addQuad(db0, db1, db2, db3, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(db3, db2, dt1, dt0, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(db2, db1, dt2, dt1, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(db1, db0, dt3, dt2, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(db0, db3, dt0, dt3, styles.trim, QUAD_EDGE_ALL);

  // Gently descending cantilevered ramp attached to deck front (z1 -> z2 = 16.4, y: 0 -> -2.7, ny ~ 0.96)
  const rampW = 5.4;
  const rhx = rampW * 0.5;
  const z2 = 16.4;
  const yEnd = -2.7;

  const rt0: Vec3 = [-rhx, yEnd, z2];
  const rt1: Vec3 = [rhx, yEnd, z2];
  const rt2: Vec3 = [rhx, 0, z1];
  const rt3: Vec3 = [-rhx, 0, z1];
  const rb0: Vec3 = [-rhx + 0.25, -thick, z1];
  const rb1: Vec3 = [rhx - 0.25, -thick, z1];
  const rb2: Vec3 = [rhx - 0.25, yEnd - thick, z2];
  const rb3: Vec3 = [-rhx + 0.25, yEnd - thick, z2];

  builder.addQuad(rt0, rt1, rt2, rt3, styles.deck, QUAD_EDGE_ALL);
  builder.addQuad(rb0, rb1, rb2, rb3, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(rb3, rb2, rt1, rt0, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(rb2, rb1, rt2, rt1, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(rb1, rb0, rt3, rt2, styles.trim, QUAD_EDGE_ALL);
  builder.addQuad(rb0, rb3, rt0, rt3, styles.trim, QUAD_EDGE_ALL);

  // Low glowing side guide curbs (height 0.18m < step-up clearance) & diagonal under-struts
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * (hx - 0.2), 0.09, (z0 + z1) * 0.5],
      size: [0.28, 0.18, z1 - z0 - 0.4],
      style: styles.glow,
    });
    builder.addTrussSpan({
      start: [side * (hx - 0.9), -4.2, 0.3],
      end: [side * (hx - 0.9), -0.6, z1 - 0.6],
      width: 0.68,
      height: 0.68,
      segments: 3,
      crossSection: 'triangle',
      strutThickness: 0.15,
      style: styles.hull,
    });
  }

  // Exact world-space drivable plate polygons for SectorManager PlateColliders
  const toW = (p: Vec3): Vec3 => transformLocalPoint(p, record.position, record.yaw, record.scale);
  return [
    [toW(dt0), toW(dt1), toW(dt2), toW(dt3)],
    [toW(rt0), toW(rt1), toW(rt2), toW(rt3)],
  ];
}

function buildFactionSpireCrown(
  builder: VectorMeshBuilder,
  styles: ReturnType<typeof makeGraftStyles>,
): void {
  // Stepped octagonal base crown plinth seated on host roof/summit
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 1.6,
    bottomRadius: 4.4,
    topRadius: 3.5,
    sides: 8,
    style: styles.hull,
    capStyle: styles.trim,
  });

  // 4 soaring inward-leaning crown prongs framing the halo
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    builder.addBox({
      center: [cosA * 3.15, 4.4, sinA * 3.15],
      size: [0.76, 6.4, 0.95],
      rotation: [sinA * 0.22, -a, -cosA * 0.22],
      style: styles.hull,
    });
    builder.addBox({
      center: [cosA * 2.75, 5.2, sinA * 2.75],
      size: [0.32, 4.4, 0.36],
      rotation: [sinA * 0.22, -a, -cosA * 0.22],
      style: styles.glow,
    });
  }

  // Twin interlocking faction halo ring trusses
  builder.addRingTruss({
    center: [0, 6.2, 0],
    radius: 4.55,
    tubeWidth: 0.36,
    tubeDepth: 0.32,
    segments: 16,
    rotation: [Math.PI * 0.5 + 0.34, 0.2, 0],
    style: styles.glow,
    accentStyle: styles.glow,
  });
  builder.addRingTruss({
    center: [0, 6.2, 0],
    radius: 3.6,
    tubeWidth: 0.28,
    tubeDepth: 0.26,
    segments: 14,
    rotation: [Math.PI * 0.5 - 0.38, -0.35, 0.18],
    style: styles.trim,
    accentStyle: styles.glow,
  });

  // Central faceted crystal transmitter core + summit needle
  builder.addPolyhedron({
    center: [0, 6.4, 0],
    radius: 1.75,
    kind: 'diamond',
    scale: [1.0, 1.45, 1.0],
    style: styles.glow,
  });
  builder.addTaperedPrism({
    baseCenter: [0, 8.6, 0],
    height: 3.6,
    bottomRadius: 0.65,
    topRadius: 0.0,
    sides: 6,
    style: styles.glow,
  });
}

/**
 * Builds deterministic cross-faction procedural graft geometry in the adopting Builder's
 * own faction palette using `VectorMeshBuilder` (`auditGeometry`-clean, `tronVectorSurface`, 0 new shaders).
 */
export function buildCrossFactionGraftPart(record: GraftedAdditionRecord): BuiltGraftPart {
  const def = FACTION_DEFINITIONS[record.factionId];
  const styles = makeGraftStyles(record.factionId);
  const builder = new VectorMeshBuilder();
  let worldPlatePolygons: Array<readonly Vec3[]> = [];
  let kind: StructuralKind = 'arch';
  let maxHp = 70;

  switch (record.graftKind) {
    case 'cantilever_wing':
      buildCantileverWing(builder, styles);
      kind = 'roof';
      maxHp = 72;
      break;
    case 'buttress_fin_array':
      buildButtressFinArray(builder, styles);
      kind = 'rib';
      maxHp = 78;
      break;
    case 'overlook_deck_ramp':
      worldPlatePolygons = buildOverlookDeckRamp(builder, styles, record);
      kind = 'ramp';
      maxHp = 82;
      break;
    case 'faction_spire_crown':
      buildFactionSpireCrown(builder, styles);
      kind = 'monolith';
      maxHp = 68;
      break;
  }

  return {
    geometry: builder.toBufferGeometry(),
    kind,
    maxHp,
    baseColor: def.baseColor,
    glowColor: def.glowColor,
    worldPlatePolygons,
  };
}

/**
 * Computes exact world attachment position, yaw, scale, and competing faction for a
 * cross-faction architectural graft bolted onto a live host node's exact world bounds.
 */
export function computeGraftAttachment(
  hostBounds: THREE.Box3,
  hostBiomeId: BiomeId,
  graftIndex: number,
  seed: number,
  graftKindOverride?: GraftKind,
  factionOverride?: FactionId,
): {
  readonly graftKind: GraftKind;
  readonly factionId: FactionId;
  readonly position: [number, number, number];
  readonly yaw: number;
  readonly scale: number;
} {
  const h = mixHash32(seed ^ Math.imul(graftIndex + 1, 0x9e3779b1));
  const graftKind = graftKindOverride ?? ALL_GRAFT_KINDS[(h >>> 0) % ALL_GRAFT_KINDS.length]!;
  const factionId = factionOverride ?? pickCompetingFaction(hostBiomeId, (h >>> 4) + graftIndex);

  const cx = (hostBounds.min.x + hostBounds.max.x) * 0.5;
  const cz = (hostBounds.min.z + hostBounds.max.z) * 0.5;
  const sx = Math.max(2.0, hostBounds.max.x - hostBounds.min.x);
  const sy = Math.max(4.0, hostBounds.max.y - hostBounds.min.y);
  const sz = Math.max(2.0, hostBounds.max.z - hostBounds.min.z);
  const baseYaw = (((h >>> 8) % 8) / 8) * Math.PI * 2 + graftIndex * Math.PI * 0.75;

  if (graftKind === 'faction_spire_crown') {
    return {
      graftKind,
      factionId,
      position: [cx, hostBounds.max.y - 0.15, cz],
      yaw: baseYaw,
      scale: 1.0,
    };
  }

  const outDist = Math.min(5.2, Math.max(1.4, Math.max(sx, sz) * 0.42));
  const outX = Math.sin(baseYaw) * outDist;
  const outZ = Math.cos(baseYaw) * outDist;
  const attachY =
    graftKind === 'overlook_deck_ramp'
      ? Math.max(hostBounds.min.y + 3.2, Math.min(hostBounds.max.y - 2.0, hostBounds.min.y + 4.8))
      : hostBounds.min.y + Math.min(sy * 0.64, Math.max(4.8, sy - 2.8));

  return {
    graftKind,
    factionId,
    position: [cx + outX, attachY, cz + outZ],
    yaw: baseYaw,
    scale: 1.0,
  };
}
