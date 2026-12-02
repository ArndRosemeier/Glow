import * as THREE from 'three';
import {
  FACTION_DEFINITIONS,
  type FactionId,
  type FactionStructureBlueprintId,
} from '../factions/index.ts';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import {
  getFactionArchitecturePalette,
  type FactionArchitecturePalette,
} from '../world/architecture/factionArchitectures.ts';
import type { StructuralKind } from '../world/sectorTypes.ts';

export interface FactionBlueprintSpec {
  readonly id: FactionStructureBlueprintId;
  readonly factionId: FactionId;
  readonly label: string;
  readonly kind: StructuralKind;
  readonly maxHp: number;
  readonly halfExtents: readonly [number, number, number];
  readonly height: number;
  readonly baseColor: RgbTuple;
  readonly glowColor: RgbTuple;
}

export const ALL_BLUEPRINT_IDS: readonly FactionStructureBlueprintId[] = [
  'cyan_relay_dome',
  'amber_collector_pylon',
  'violet_fractal_cluster',
  'gold_ring_obelisk',
];

const BLUEPRINT_SPECS: Readonly<Record<FactionStructureBlueprintId, FactionBlueprintSpec>> = {
  cyan_relay_dome: {
    id: 'cyan_relay_dome',
    factionId: 'architects',
    label: 'RELAY DOME',
    kind: 'tower',
    maxHp: 75,
    halfExtents: [5.4, 9.6, 5.4],
    height: 19.2,
    baseColor: FACTION_DEFINITIONS.architects.baseColor,
    glowColor: FACTION_DEFINITIONS.architects.glowColor,
  },
  violet_fractal_cluster: {
    id: 'violet_fractal_cluster',
    factionId: 'weavers',
    label: 'FRACTAL CLUSTER',
    kind: 'monolith',
    maxHp: 75,
    halfExtents: [5.0, 9.0, 5.0],
    height: 18.0,
    baseColor: FACTION_DEFINITIONS.weavers.baseColor,
    glowColor: FACTION_DEFINITIONS.weavers.glowColor,
  },
  gold_ring_obelisk: {
    id: 'gold_ring_obelisk',
    factionId: 'archivists',
    label: 'RING OBELISK',
    kind: 'monolith',
    maxHp: 80,
    halfExtents: [5.2, 9.5, 5.2],
    height: 19.0,
    baseColor: FACTION_DEFINITIONS.archivists.baseColor,
    glowColor: FACTION_DEFINITIONS.archivists.glowColor,
  },
  amber_collector_pylon: {
    id: 'amber_collector_pylon',
    factionId: 'reclaimers',
    label: 'COLLECTOR PYLON',
    kind: 'pylon',
    maxHp: 75,
    halfExtents: [5.2, 9.4, 5.2],
    height: 18.8,
    baseColor: FACTION_DEFINITIONS.reclaimers.baseColor,
    glowColor: FACTION_DEFINITIONS.reclaimers.glowColor,
  },
};

export function getFactionBlueprintSpec(blueprintId: FactionStructureBlueprintId): FactionBlueprintSpec {
  return BLUEPRINT_SPECS[blueprintId];
}

function makeHullStyle(
  baseColor: RgbTuple,
  glowColor: RgbTuple,
  emissive = 1.15,
  roughness = 0.14,
): SurfaceStyle {
  return createSurfaceStyle({
    baseColor,
    glowColor,
    circuitDensity: 0.52,
    emissiveStrength: emissive,
    roughness,
    edgeWidth: 1.2,
  });
}

function makeGlowStyle(
  glowColor: RgbTuple,
  baseColor: RgbTuple = PALETTE_BASE.deepVoid,
  emissive = 2.35,
): SurfaceStyle {
  return createSurfaceStyle({
    baseColor,
    glowColor,
    circuitDensity: 0.32,
    emissiveStrength: emissive,
    roughness: 0.1,
    edgeWidth: 1.65,
  });
}

function addOutwardTri(
  builder: VectorMeshBuilder,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  centroid: Vec3,
  style: SurfaceStyle,
): void {
  const e1x = b[0] - a[0];
  const e1y = b[1] - a[1];
  const e1z = b[2] - a[2];
  const e2x = c[0] - a[0];
  const e2y = c[1] - a[1];
  const e2z = c[2] - a[2];
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const cx = (a[0] + b[0] + c[0]) / 3 - centroid[0];
  const cy = (a[1] + b[1] + c[1]) / 3 - centroid[1];
  const cz = (a[2] + b[2] + c[2]) / 3 - centroid[2];
  if (nx * cx + ny * cy + nz * cz < 0) {
    builder.addTri(a, c, b, style, EDGE_ALL_TRI);
  } else {
    builder.addTri(a, b, c, style, EDGE_ALL_TRI);
  }
}

/**
 * Emits a closed 8-triangle folded origami crystal blade from `base` to sharp `tip`,
 * spanned by `wingVec` (chord ridge) and `thickVec` (cross-fold thickness), with
 * guaranteed outward normals and zero boxy slabs (Weavers grammar).
 */
export function addOrigamiBlade(
  builder: VectorMeshBuilder,
  base: Vec3,
  tip: Vec3,
  wingVec: Vec3,
  thickVec: Vec3,
  style: SurfaceStyle,
  midRatio = 0.34,
  backWingScale = 0.3,
): void {
  const mx = base[0] + (tip[0] - base[0]) * midRatio;
  const my = base[1] + (tip[1] - base[1]) * midRatio;
  const mz = base[2] + (tip[2] - base[2]) * midRatio;
  const mid: Vec3 = [mx, my, mz];
  const pOuter: Vec3 = [mx + wingVec[0], my + wingVec[1], mz + wingVec[2]];
  const pInner: Vec3 = [
    mx - wingVec[0] * backWingScale,
    my - wingVec[1] * backWingScale,
    mz - wingVec[2] * backWingScale,
  ];
  const pTop: Vec3 = [mx + thickVec[0], my + thickVec[1], mz + thickVec[2]];
  const pBot: Vec3 = [mx - thickVec[0], my - thickVec[1], mz - thickVec[2]];

  const ring: readonly Vec3[] = [pTop, pOuter, pBot, pInner];
  for (let i = 0; i < 4; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % 4]!;
    addOutwardTri(builder, a, b, tip, mid, style);
    addOutwardTri(builder, b, a, base, mid, style);
  }
}

/**
 * Emits a crisp 12-member orthogonal hollow frame cube/prism with zero overlapping
 * corner faces (Architects brutalist hollow-lattice grammar).
 */
export function addHollowFrameBox(
  builder: VectorMeshBuilder,
  center: Vec3,
  size: Vec3,
  thickness: number,
  style: SurfaceStyle,
): void {
  const [cx, cy, cz] = center;
  const [sx, sy, sz] = size;
  const t = Math.min(thickness, sx * 0.32, sy * 0.32, sz * 0.32);
  const ox = sx * 0.5 - t * 0.5;
  const oy = sy * 0.5 - t * 0.5;
  const oz = sz * 0.5 - t * 0.5;
  const innerX = Math.max(0.06, sx - t * 2);
  const innerZ = Math.max(0.06, sz - t * 2);

  for (const dx of [-1, 1] as const) {
    for (const dz of [-1, 1] as const) {
      builder.addBox({
        center: [cx + dx * ox, cy, cz + dz * oz],
        size: [t, sy, t],
        style,
      });
    }
  }
  for (const dy of [-1, 1] as const) {
    for (const dz of [-1, 1] as const) {
      builder.addBox({
        center: [cx, cy + dy * oy, cz + dz * oz],
        size: [innerX, t, t],
        style,
      });
    }
    for (const dx of [-1, 1] as const) {
      builder.addBox({
        center: [cx + dx * ox, cy + dy * oy, cz],
        size: [t, t, innerZ],
        style,
      });
    }
  }
}

/**
 * Emits a ribbed industrial foundry smokestack/exhaust vent with a recessed glowing
 * ember crown (Reclaimers armored-foundry grammar).
 */
export function addFoundryStack(
  builder: VectorMeshBuilder,
  baseCenter: Vec3,
  height: number,
  radius: number,
  hullStyle: SurfaceStyle,
  emberStyle: SurfaceStyle,
  ribs = 2,
): void {
  const [bx, by, bz] = baseCenter;
  builder.addTaperedPrism({
    baseCenter,
    height,
    bottomRadius: radius * 1.15,
    topRadius: radius * 0.86,
    sides: 6,
    style: hullStyle,
    capStyle: emberStyle,
  });
  for (let i = 1; i <= ribs; i++) {
    const frac = i / (ribs + 1);
    const ry = by + height * frac;
    const r = radius * (1.22 - frac * 0.16);
    builder.addTaperedPrism({
      baseCenter: [bx, ry - height * 0.05, bz],
      height: Math.max(0.14, height * 0.1),
      bottomRadius: r,
      topRadius: r * 0.94,
      sides: 6,
      style: hullStyle,
    });
  }
  builder.addTaperedPrism({
    baseCenter: [bx, by + height, bz],
    height: Math.max(0.16, height * 0.12),
    bottomRadius: radius * 0.72,
    topRadius: radius * 0.54,
    sides: 6,
    style: emberStyle,
  });
}

/**
 * Emits dual intersecting tilted golden astrolabe rings (Archivists sanctuary grammar).
 */
export function addAstrolabeRings(
  builder: VectorMeshBuilder,
  center: Vec3,
  outerRadius: number,
  innerRadius: number,
  primaryStyle: SurfaceStyle,
  goldStyle: SurfaceStyle,
  segments = 12,
  tubeWidth = 0.24,
): void {
  builder.addRingTruss({
    center,
    radius: outerRadius,
    tubeWidth,
    tubeDepth: tubeWidth * 0.84,
    segments,
    rotation: [Math.PI * 0.5 + 0.5, 0.28, 0],
    style: goldStyle,
    accentStyle: goldStyle,
  });
  builder.addRingTruss({
    center,
    radius: innerRadius,
    tubeWidth: tubeWidth * 0.82,
    tubeDepth: tubeWidth * 0.74,
    segments,
    rotation: [Math.PI * 0.5 - 0.54, -0.34, 0.24],
    style: primaryStyle,
    accentStyle: goldStyle,
  });
}

/**
 * Emits a 4-sided sloped trapezoidal blast-armor hull aligned cleanly to world axes
 * (Reclaimers armored-foundry grammar).
 */
export function addSlopedArmorHull(
  builder: VectorMeshBuilder,
  baseCenter: Vec3,
  height: number,
  bottomRadius: number | readonly [number, number],
  topRadius: number | readonly [number, number],
  hullStyle: SurfaceStyle,
  capStyle: SurfaceStyle,
  topOffset?: Vec3,
): void {
  builder.addTaperedPrism({
    baseCenter,
    height,
    bottomRadius,
    topRadius,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    topOffset,
    style: hullStyle,
    capStyle,
  });
}

export type FactionMeshPartBuilder = (
  builder: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
) => void;

/** Builds a faction-styled `THREE.BufferGeometry` via a declarative per-faction builder table. */
export function buildFactionMesh(
  faction: FactionId,
  builders: Readonly<Record<FactionId, FactionMeshPartBuilder>>,
): THREE.BufferGeometry {
  const pal = getFactionArchitecturePalette(faction);
  const builder = new VectorMeshBuilder();
  builders[faction](builder, pal);
  return builder.toBufferGeometry();
}

const HARVESTER_BUILDERS: Readonly<Record<FactionId, FactionMeshPartBuilder>> = {
  weavers(builder, pal) {
    // Origami collector manta: swept triangular crystal hull, twin forward pincer fins, ventral prism cone
    builder.addTaperedPrism({
      baseCenter: [0, -0.35, 0],
      height: 1.55,
      bottomRadius: [2.3, 2.55],
      topRadius: [0.55, 0.7],
      sides: 3,
      phaseAngle: Math.PI * 0.5,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addTaperedPrism({
      baseCenter: [0, -1.35, 0.1],
      height: 1.0,
      bottomRadius: [0.5, 0.6],
      topRadius: [2.2, 2.4],
      sides: 3,
      phaseAngle: Math.PI * 0.5,
      style: pal.secondary,
    });
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 1.1, 0.15, -0.4],
        [side * 3.85, 0.55, -1.75],
        [side * 0.3, 0.18, 1.45],
        [0, 0.28, 0],
        pal.secondary,
        0.32,
      );
      addOrigamiBlade(
        builder,
        [side * 1.05, -0.25, 0.6],
        [side * 1.55, -1.7, 2.45],
        [side * 0.42, 0.25, -0.2],
        [0, 0.22, 0.18],
        pal.glow,
        0.38,
      );
    }
    builder.addPolyhedron({
      center: [0, 1.85, -0.25],
      radius: 0.72,
      kind: 'diamond',
      scale: [0.72, 1.35, 1.15],
      style: pal.accent,
    });
    builder.addTaperedPrism({
      baseCenter: [0, -2.35, 0.15],
      height: 1.05,
      bottomRadius: 0.0,
      topRadius: 0.92,
      sides: 3,
      phaseAngle: Math.PI * 0.5,
      style: pal.glow,
    });
  },
  architects(builder, pal) {
    // Brutalist hollow cube-frame extractor with suspended violet core & cantilevered mining rails
    addHollowFrameBox(builder, [0, 0.45, 0], [3.3, 2.6, 3.3], 0.34, pal.primary);
    builder.addBox({
      center: [0, 0.45, 0],
      size: [1.45, 1.45, 1.45],
      rotation: [0, Math.PI * 0.25, 0],
      style: pal.glow,
    });
    builder.addBox({ center: [0, 2.05, 0], size: [1.9, 0.34, 1.9], style: pal.secondary });
    for (const side of [-1, 1] as const) {
      builder.addBox({ center: [side * 2.15, 0.35, 0.2], size: [1.1, 0.32, 0.5], style: pal.secondary });
      addHollowFrameBox(builder, [side * 2.85, -0.15, 0.45], [1.05, 2.4, 1.45], 0.2, pal.secondary);
      builder.addBox({ center: [side * 2.85, -0.55, 0.45], size: [0.34, 1.75, 0.38], style: pal.glow });
    }
    addHollowFrameBox(builder, [0, -1.65, 0.1], [2.1, 0.62, 2.1], 0.22, pal.glow);
  },
  reclaimers(builder, pal) {
    // Heavy sloped armored slag-hauler barge with twin ribbed smokestacks & ventral jaws
    addSlopedArmorHull(builder, [0, -0.75, 0], 1.75, [2.75, 3.05], [1.95, 2.25], pal.primary, pal.secondary);
    addSlopedArmorHull(builder, [0, -0.55, 2.1], 1.25, [1.55, 1.05], [1.0, 0.65], pal.secondary, pal.accent);
    for (const side of [-1, 1] as const) {
      addFoundryStack(builder, [side * 1.45, 0.85, -1.15], 2.05, 0.42, pal.secondary, pal.glow, 2);
      builder.addBox({
        center: [side * 2.2, -0.85, 0.55],
        size: [0.72, 2.15, 1.35],
        rotation: [0.18, 0, side * 0.26],
        style: pal.primary,
      });
      builder.addBox({
        center: [side * 1.75, -1.65, 0.78],
        size: [0.3, 1.1, 0.45],
        rotation: [0.18, 0, -side * 0.22],
        style: pal.glow,
      });
    }
    builder.addTaperedPrism({
      baseCenter: [0, -2.15, 0.1],
      height: 1.4,
      bottomRadius: 0.95,
      topRadius: 1.65,
      sides: 6,
      style: pal.accent,
      capStyle: pal.glow,
    });
  },
  archivists(builder, pal) {
    // Alabaster ringed relic-collector: domed sanctuary vessel, dual golden astrolabe rings, fluted funnel
    builder.addPolyhedron({
      center: [0, 0.85, 0],
      radius: 1.68,
      kind: 'geodesic1',
      scale: [1.0, 1.12, 1.0],
      style: pal.primary,
    });
    builder.addTaperedPrism({
      baseCenter: [0, -2.2, 0],
      height: 2.35,
      bottomRadius: 0.52,
      topRadius: 1.75,
      sides: 8,
      style: pal.secondary,
      capStyle: pal.glow,
    });
    builder.addTaperedPrism({
      baseCenter: [0, 2.45, 0],
      height: 1.35,
      bottomRadius: 0.55,
      topRadius: 0.0,
      sides: 4,
      phaseAngle: Math.PI * 0.25,
      style: pal.glow,
    });
    addAstrolabeRings(builder, [0, 0.3, 0], 2.85, 2.25, pal.primary, pal.glow, 12, 0.24);
  },
};

/**
 * Builds 1 of 4 StarCraft-distinct faction Harvester meshes:
 * - Weavers: Origami collector manta
 * - Architects: Hollow cube-frame extractor
 * - Reclaimers: Armored slag-hauler barge with twin stacks
 * - Archivists: Alabaster ringed relic-collector
 */
export function buildHarvesterGeometry(faction: FactionId): THREE.BufferGeometry {
  return buildFactionMesh(faction, HARVESTER_BUILDERS);
}

const BUILDER_DRONE_BUILDERS: Readonly<Record<FactionId, FactionMeshPartBuilder>> = {
  weavers(builder, pal) {
    // Twin-fin crystal weaver drone: elongated diamond crystal core, 3 swept origami blades, crystal needles
    builder.addPolyhedron({
      center: [0, 0.45, 0],
      radius: 1.18,
      kind: 'diamond',
      scale: [0.88, 1.38, 0.88],
      style: pal.primary,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      addOrigamiBlade(
        builder,
        [ca * 0.65, 0.35, sa * 0.65],
        [ca * 2.95, 1.15, sa * 2.95],
        [-sa * 0.62, 0.28, ca * 0.62],
        [0, 0.22, 0],
        pal.secondary,
        0.34,
      );
    }
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 0.95, -0.15, 0],
        [side * 0.65, -2.05, 0],
        [side * 0.34, 0.1, 0.28],
        [0, 0.12, 0.24],
        pal.glow,
        0.36,
      );
    }
  },
  architects(builder, pal) {
    // Orthogonal truss-frame fabricator: open hollow cube cage + floating inner core + 4 downward legs
    addHollowFrameBox(builder, [0, 0.55, 0], [2.45, 1.95, 2.45], 0.26, pal.primary);
    builder.addBox({ center: [0, 0.55, 0], size: [0.95, 0.95, 0.95], style: pal.glow });
    for (const dx of [-1, 1] as const) {
      for (const dz of [-1, 1] as const) {
        builder.addBox({ center: [dx * 1.1, -0.85, dz * 1.1], size: [0.24, 1.45, 0.24], style: pal.secondary });
        builder.addBox({ center: [dx * 1.1, -1.7, dz * 1.1], size: [0.34, 0.28, 0.34], style: pal.glow });
      }
    }
  },
  reclaimers(builder, pal) {
    // Armored weld-claw forge drone: sloped hex forge body, twin micro-stacks, articulated weld claws
    builder.addTaperedPrism({
      baseCenter: [0, -0.35, 0],
      height: 1.4,
      bottomRadius: 1.75,
      topRadius: 1.35,
      sides: 6,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    for (const side of [-1, 1] as const) {
      addFoundryStack(builder, [side * 0.92, 0.9, -0.25], 1.15, 0.28, pal.secondary, pal.glow, 1);
      builder.addBox({
        center: [side * 1.35, -0.85, 0.25],
        size: [0.44, 1.45, 0.62],
        rotation: [0.16, 0, -side * 0.28],
        style: pal.primary,
      });
      builder.addBox({
        center: [side * 0.96, -1.78, 0.42],
        size: [0.24, 0.72, 0.28],
        rotation: [0.16, 0, side * 0.22],
        style: pal.glow,
      });
    }
    builder.addBox({ center: [0, -0.55, 0.7], size: [0.75, 0.45, 0.52], style: pal.accent });
  },
  archivists(builder, pal) {
    // Miniature ringed sanctuary-orb drone: geodesic alabaster orb, twin golden rings, resonator needle
    builder.addPolyhedron({ center: [0, 0.4, 0], radius: 1.05, kind: 'geodesic1', style: pal.primary });
    addAstrolabeRings(builder, [0, 0.4, 0], 2.38, 1.88, pal.secondary, pal.glow, 12, 0.2);
    builder.addTaperedPrism({
      baseCenter: [0, -2.15, 0],
      height: 1.45,
      bottomRadius: 0.0,
      topRadius: 0.42,
      sides: 6,
      style: pal.glow,
    });
    builder.addTaperedPrism({
      baseCenter: [0, 1.4, 0],
      height: 0.75,
      bottomRadius: 0.36,
      topRadius: 0.0,
      sides: 4,
      phaseAngle: Math.PI * 0.25,
      style: pal.glow,
    });
  },
};

/**
 * Builds 1 of 4 StarCraft-distinct faction Builder Drone meshes:
 * - Weavers: Twin-fin crystal weaver drone
 * - Architects: Orthogonal truss-frame fabricator
 * - Reclaimers: Armored weld-claw forge drone
 * - Archivists: Miniature ringed sanctuary-orb drone
 */
export function buildBuilderDroneGeometry(faction: FactionId): THREE.BufferGeometry {
  return buildFactionMesh(faction, BUILDER_DRONE_BUILDERS);
}

const HOSTILE_ENFORCER_CORE = makeGlowStyle([1.0, 0.16, 0.24], PALETTE_BASE.deepVoid, 2.65);

const ENFORCER_BUILDERS: Readonly<Record<FactionId, FactionMeshPartBuilder>> = {
  weavers(builder, pal) {
    // Razor-wing origami dart-enforcer oriented along +Z forward (zero boxes)
    addOrigamiBlade(builder, [0, 0, -2.1], [0, 0, 2.85], [0.95, 0, 0], [0, 0.42, 0], pal.primary, 0.38, 1.0);
    addOrigamiBlade(builder, [0, 0.22, -1.6], [0, 0.2, 1.75], [0, 0.75, 0], [0.16, 0, 0], HOSTILE_ENFORCER_CORE, 0.35, 0.15);
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 0.55, 0, 0.45],
        [side * 3.45, -0.18, -1.55],
        [side * 0.15, 0.05, 1.25],
        [0, 0.16, 0],
        pal.secondary,
        0.34,
      );
      addOrigamiBlade(
        builder,
        [side * 0.7, 0.06, 0.85],
        [side * 2.55, -0.05, -0.25],
        [side * 0.12, 0.06, 0.45],
        [0, 0.1, 0],
        pal.glow,
        0.4,
      );
    }
  },
  architects(builder, pal) {
    // Twin-rail brutalist lattice striker oriented along +Z forward
    addHollowFrameBox(builder, [0, 0, -0.3], [1.9, 1.05, 2.25], 0.22, pal.primary);
    builder.addBox({ center: [0, 0, -0.1], size: [0.78, 0.56, 1.35], style: HOSTILE_ENFORCER_CORE });
    for (const side of [-1, 1] as const) {
      builder.addBox({ center: [side * 1.42, 0, 0.45], size: [0.54, 0.58, 4.35], style: pal.secondary });
      builder.addBox({ center: [side * 1.42, 0.34, 0.7], size: [0.18, 0.16, 3.6], style: pal.glow });
      builder.addBox({ center: [side * 1.95, 0.38, -1.05], size: [0.72, 0.92, 0.24], style: pal.primary });
    }
    builder.addBox({ center: [0, 0, 1.85], size: [2.25, 0.24, 0.42], style: pal.glow });
  },
  reclaimers(builder, pal) {
    // Heavy sloped-armor wedge gunboat with twin exhaust stacks (+Z forward)
    addSlopedArmorHull(builder, [0, -0.58, -0.1], 1.24, [2.25, 2.55], [1.35, 1.75], pal.primary, pal.secondary);
    builder.addBox({ center: [0, 0.05, 1.75], size: [0.92, 0.46, 1.15], style: HOSTILE_ENFORCER_CORE });
    for (const side of [-1, 1] as const) {
      builder.addBox({
        center: [side * 1.55, -0.05, 0.65],
        size: [0.84, 0.62, 2.55],
        rotation: [0, -side * 0.14, 0],
        style: pal.secondary,
      });
      addFoundryStack(builder, [side * 1.18, 0.42, -1.25], 1.25, 0.32, pal.secondary, pal.glow, 1);
    }
  },
  archivists(builder, pal) {
    // Alabaster chevron-and-halo guardian (+Z forward)
    builder.addTaperedPrism({
      baseCenter: [0, -0.32, -0.1],
      height: 0.72,
      bottomRadius: [0.95, 2.35],
      topRadius: [0.62, 1.85],
      sides: 6,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addPolyhedron({
      center: [0, 0.05, 2.15],
      radius: 0.68,
      kind: 'diamond',
      scale: [0.7, 0.48, 1.45],
      style: HOSTILE_ENFORCER_CORE,
    });
    for (const side of [-1, 1] as const) {
      builder.addBox({
        center: [side * 1.72, -0.04, -0.35],
        size: [2.25, 0.22, 0.88],
        rotation: [0, -side * 0.48, -side * 0.12],
        style: pal.primary,
      });
      builder.addBox({
        center: [side * 1.65, 0.02, 0.12],
        size: [2.05, 0.14, 0.2],
        rotation: [0, -side * 0.48, -side * 0.12],
        style: pal.glow,
      });
    }
    builder.addRingTruss({
      center: [0, 0.18, -1.15],
      radius: 1.92,
      tubeWidth: 0.22,
      tubeDepth: 0.18,
      segments: 12,
      rotation: [0.24, 0, 0],
      style: pal.glow,
      accentStyle: pal.primary,
    });
  },
};

/**
 * Builds 1 of 4 StarCraft-distinct faction Enforcer fighter meshes (oriented `+Z` forward):
 * - Weavers: Razor-wing origami dart-enforcer
 * - Architects: Twin-rail brutalist lattice striker
 * - Reclaimers: Heavy sloped-armor wedge gunboat with exhaust stacks
 * - Archivists: Alabaster chevron-and-halo guardian
 */
export function buildEnforcerGeometry(faction: FactionId): THREE.BufferGeometry {
  return buildFactionMesh(faction, ENFORCER_BUILDERS);
}

/**
 * Spinning jewel-like collectible Quanta Crystal across 3 visual tiers:
 * - Tier 1: Cyan Shard (`1.0x`, `+10 Q`, `+12 E`) — diamond crystal + equatorial gold ring
 * - Tier 2: Gold/Amber Core (`1.45x`, `+30 Q`, `+24 E`) — faceted golden-amber octahedron + twin intersecting amber rings
 * - Tier 3: Magenta-White Prism Singularity (`1.95x`, `+75 Q`, `+45 E`) — radiant double-prism magenta-white core + dual canted prism rings
 */
export function buildQuantaShardGeometry(tier: 1 | 2 | 3 = 1): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();

  if (tier === 2) {
    const amberCore = makeGlowStyle(PALETTE_GLOW.gold, [0.28, 0.16, 0.04], 2.75);
    const hotAmber = makeGlowStyle(PALETTE_GLOW.amber, PALETTE_BASE.deepVoid, 2.5);
    const shell = makeHullStyle(PALETTE_BASE.obsidian, PALETTE_GLOW.gold, 1.45, 0.1);

    builder.addPolyhedron({
      center: [0, 0, 0],
      radius: 0.78,
      kind: 'octahedron',
      scale: [0.95, 1.22, 0.95],
      style: amberCore,
    });
    builder.addTaperedPrism({
      baseCenter: [0, -0.22, 0],
      height: 0.44,
      bottomRadius: 0.92,
      topRadius: 0.92,
      sides: 6,
      style: shell,
      capStyle: hotAmber,
    });
    builder.addRingTruss({
      center: [0, 0, 0],
      radius: 1.18,
      tubeWidth: 0.13,
      tubeDepth: 0.12,
      segments: 10,
      rotation: [Math.PI * 0.5 + 0.48, 0.25, 0],
      style: hotAmber,
      accentStyle: amberCore,
    });
    builder.addRingTruss({
      center: [0, 0, 0],
      radius: 1.06,
      tubeWidth: 0.11,
      tubeDepth: 0.11,
      segments: 10,
      rotation: [Math.PI * 0.5 - 0.52, -0.35, 0.2],
      style: amberCore,
      accentStyle: hotAmber,
    });
    return builder.toBufferGeometry();
  }

  if (tier === 3) {
    const whitePrism: RgbTuple = [0.96, 0.92, 1.0];
    const magentaCore = makeGlowStyle(PALETTE_GLOW.magenta, [0.26, 0.06, 0.24], 2.95);
    const radiantWhite = makeGlowStyle(whitePrism, [0.18, 0.14, 0.28], 2.85);
    const violetTrim = makeGlowStyle(PALETTE_GLOW.violet, PALETTE_BASE.deepVoid, 2.45);

    // Double-prism singularity: upper & lower interlocking crystal diamonds
    builder.addPolyhedron({
      center: [0, 0.24, 0],
      radius: 0.76,
      kind: 'diamond',
      scale: [0.92, 1.28, 0.92],
      style: radiantWhite,
    });
    builder.addPolyhedron({
      center: [0, -0.24, 0],
      radius: 0.76,
      kind: 'diamond',
      scale: [0.92, 1.28, 0.92],
      rotation: [0, Math.PI * 0.25, 0],
      style: magentaCore,
    });
    // Twin radiant canted singularity rings
    builder.addRingTruss({
      center: [0, 0, 0],
      radius: 1.28,
      tubeWidth: 0.14,
      tubeDepth: 0.13,
      segments: 12,
      rotation: [Math.PI * 0.5 + 0.58, 0.35, 0],
      style: magentaCore,
      accentStyle: radiantWhite,
    });
    builder.addRingTruss({
      center: [0, 0, 0],
      radius: 1.14,
      tubeWidth: 0.12,
      tubeDepth: 0.12,
      segments: 12,
      rotation: [Math.PI * 0.5 - 0.58, -0.42, 0.28],
      style: radiantWhite,
      accentStyle: violetTrim,
    });
    return builder.toBufferGeometry();
  }

  const crystalStyle = makeGlowStyle(PALETTE_GLOW.cyan, [0.06, 0.24, 0.3], 2.55);
  const ringStyle = makeGlowStyle(PALETTE_GLOW.gold, PALETTE_BASE.deepVoid, 2.35);

  builder.addPolyhedron({
    center: [0, 0, 0],
    radius: 0.72,
    kind: 'diamond',
    scale: [0.85, 1.12, 0.85],
    style: crystalStyle,
  });

  builder.addRingTruss({
    center: [0, 0, 0],
    radius: 1.05,
    tubeWidth: 0.11,
    tubeDepth: 0.11,
    segments: 8,
    rotation: [Math.PI * 0.5 + 0.35, 0.2, 0],
    style: ringStyle,
    accentStyle: ringStyle,
  });

  return builder.toBufferGeometry();
}

/**
 * Dramatic glowing holographic wireframe truss scaffold projected by a Builder Drone
 * over a cleared parcel while constructing new faction architecture.
 * Local origin sits at ground level (y = 0) and rises to y = height.
 */
export function buildWireframeScaffoldGeometry(
  radius: number,
  height: number,
  glowColor: RgbTuple,
): THREE.BufferGeometry {
  const safeR = Math.max(2.0, radius);
  const safeH = Math.max(4.0, height);
  const builder = new VectorMeshBuilder();

  const frameStyle = makeGlowStyle(glowColor, PALETTE_BASE.deepVoid, 2.35);
  const coreStyle = makeHullStyle(PALETTE_BASE.deepVoid, glowColor, 1.85, 0.12);

  // 4 corner triangular lattice columns rising from y=0 to y=safeH
  const cornerAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const colW = Math.max(0.48, safeR * 0.12);
  for (const angle of cornerAngles) {
    const cx = Math.cos(angle) * safeR;
    const cz = Math.sin(angle) * safeR;
    builder.addTrussSpan({
      start: [cx, 0, cz],
      end: [cx, safeH, cz],
      width: colW,
      height: colW,
      segments: 3,
      crossSection: 'triangle',
      strutThickness: Math.max(0.11, colW * 0.2),
      style: frameStyle,
    });
  }

  // 3 horizontal holographic ring collars (ground lock, mid-span, crown)
  const ringLevels = [0.22, safeH * 0.52, safeH - 0.22];
  for (let i = 0; i < ringLevels.length; i++) {
    const ry = ringLevels[i]!;
    const rScale = i === 2 ? 0.92 : 1.0;
    builder.addRingTruss({
      center: [0, ry, 0],
      radius: safeR * rScale,
      tubeWidth: 0.24,
      tubeDepth: 0.2,
      segments: 8,
      rotation: [Math.PI * 0.5, 0, 0],
      style: coreStyle,
      accentStyle: frameStyle,
    });
  }

  // Glowing holographic construction core preview diamond suspended inside the scaffold
  builder.addPolyhedron({
    center: [0, safeH * 0.55, 0],
    radius: Math.min(safeR * 0.45, safeH * 0.22),
    kind: 'octahedron',
    scale: [1, 1.35, 1],
    style: frameStyle,
  });

  return builder.toBufferGeometry();
}

/** Emits a downward-flared retaining foundation skirt below y = 0 so hillside placements never float. */
function addRetainingSkirt(
  builder: VectorMeshBuilder,
  depth: number,
  topRadius: number,
  sides: number,
  style: SurfaceStyle,
  phaseAngle = 0,
): void {
  builder.addTaperedPrism({
    baseCenter: [0, -depth, 0],
    height: depth,
    bottomRadius: topRadius * 1.12,
    topRadius,
    sides,
    phaseAngle,
    capTop: false,
    capBottom: false,
    style,
  });
}

/** Builds the Architects' faceted geodesic relay dome on 4 sleek angled truss legs (violet palette). */
function buildCyanRelayDome(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const pal = getFactionArchitecturePalette('architects');
  const hull = pal.primary;
  const trim = pal.secondary;
  const accent = pal.glow;

  addRetainingSkirt(builder, 3.5, 5.2, 8, hull);

  // Ground anchor plinth
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 1.5,
    bottomRadius: 5.2,
    topRadius: 4.5,
    sides: 8,
    style: hull,
    capStyle: accent,
  });

  // 4 angled truss support legs lifting the relay cradle
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const start: Vec3 = [Math.cos(a) * 4.3, 1.2, Math.sin(a) * 4.3];
    const end: Vec3 = [Math.cos(a) * 2.4, 8.2, Math.sin(a) * 2.4];
    builder.addTrussSpan({
      start,
      end,
      width: 0.9,
      height: 0.9,
      segments: 3,
      crossSection: 'triangle',
      strutThickness: 0.16,
      style: trim,
    });
  }

  // Elevated collar deck
  builder.addTaperedPrism({
    baseCenter: [0, 7.6, 0],
    height: 1.1,
    bottomRadius: 3.1,
    topRadius: 3.8,
    sides: 8,
    style: hull,
    capStyle: accent,
  });

  // Faceted geodesic relay dome
  builder.addPolyhedron({
    center: [0, 11.8, 0],
    radius: 3.9,
    kind: 'geodesic1',
    style: hull,
  });

  // Equatorial glowing relay ring & summit transmitter spire
  builder.addRingTruss({
    center: [0, 11.8, 0],
    radius: 5.0,
    tubeWidth: 0.34,
    tubeDepth: 0.3,
    segments: 16,
    rotation: [Math.PI * 0.5 + 0.18, 0, 0],
    style: trim,
    accentStyle: accent,
  });
  builder.addTaperedPrism({
    baseCenter: [0, 15.2, 0],
    height: 4.0,
    bottomRadius: 0.65,
    topRadius: 0.0,
    sides: 6,
    style: accent,
  });

  return builder.toBufferGeometry();
}

/** Builds the Weavers' nested recursive tilted Menger & crystal fractal cluster (cyan palette). */
function buildVioletFractalCluster(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const pal = getFactionArchitecturePalette('weavers');
  const hull = pal.primary;
  const trim = pal.secondary;
  const inner = pal.glow;

  addRetainingSkirt(builder, 3.5, 4.8, 6, hull);

  // Hexagonal base dais
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 1.6,
    bottomRadius: 4.8,
    topRadius: 4.1,
    sides: 6,
    style: hull,
    capStyle: inner,
  });

  // Recursive hollowed Menger monolith core
  builder.addMengerMonolith({
    center: [0, 5.4, 0],
    size: [6.4, 7.6, 6.4],
    depth: 1,
    yaw: 0.35,
    style: hull,
    innerStyle: inner,
  });

  // Crown fractal crystal cluster: central diamond + 3 angled orbiting octahedrons
  builder.addPolyhedron({
    center: [0, 13.6, 0],
    radius: 2.35,
    kind: 'diamond',
    rotation: [0.12, 0.4, -0.1],
    style: inner,
  });

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    builder.addPolyhedron({
      center: [Math.cos(a) * 3.1, 11.4 + i * 0.7, Math.sin(a) * 3.1],
      radius: 1.45,
      kind: 'octahedron',
      rotation: [0.35, a, -0.25],
      style: trim,
    });
  }

  return builder.toBufferGeometry();
}

/** Builds the Archivists' alabaster obelisk crowned with glowing interlocking solar-gold rings. */
function buildGoldRingObelisk(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const pal = getFactionArchitecturePalette('archivists');
  const alabaster = pal.primary;
  const marble = pal.secondary;
  const gold = pal.glow;

  addRetainingSkirt(builder, 3.5, 4.9, 4, alabaster, Math.PI * 0.25);

  // Stepped white-gold pedestal
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 1.2,
    bottomRadius: 4.9,
    topRadius: 4.2,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: alabaster,
  });
  builder.addTaperedPrism({
    baseCenter: [0, 1.2, 0],
    height: 1.1,
    bottomRadius: 3.6,
    topRadius: 2.9,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: marble,
    capStyle: gold,
  });

  // Sleek tapered alabaster obelisk shaft + golden pyramidion tip
  builder.addTaperedPrism({
    baseCenter: [0, 2.3, 0],
    height: 13.4,
    bottomRadius: 2.25,
    topRadius: 1.15,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: alabaster,
  });
  builder.addTaperedPrism({
    baseCenter: [0, 15.7, 0],
    height: 3.3,
    bottomRadius: 1.15,
    topRadius: 0.0,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: gold,
  });

  // Twin interlocking glowing solar-gold astrolabe rings crowning the obelisk
  addAstrolabeRings(builder, [0, 13.6, 0], 4.5, 3.65, alabaster, gold, 16, 0.34);

  return builder.toBufferGeometry();
}

/** Builds the Reclaimers' angular dark-iron energy extractor spire with glowing ember conduit fins. */
function buildAmberCollectorPylon(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const pal = getFactionArchitecturePalette('reclaimers');
  const hull = pal.primary;
  const iron = pal.secondary;
  const hot = pal.glow;

  addRetainingSkirt(builder, 3.5, 5.0, 6, hull);

  // Heavy industrial base anchor
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 2.2,
    bottomRadius: 5.0,
    topRadius: 3.8,
    sides: 6,
    style: hull,
    capStyle: hot,
  });

  // Angular energy extractor main spire
  builder.addTaperedPrism({
    baseCenter: [0, 2.2, 0],
    height: 13.2,
    bottomRadius: 2.65,
    topRadius: 1.05,
    sides: 6,
    twist: 0.28,
    style: iron,
    capStyle: hot,
  });

  // 4 splayed glowing ember conduit fin buttresses
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    builder.addBox({
      center: [cosA * 3.15, 6.2, sinA * 3.15],
      size: [1.85, 8.8, 0.55],
      rotation: [0, -a, -0.22],
      style: hull,
    });
    builder.addBox({
      center: [cosA * 3.55, 6.4, sinA * 3.55],
      size: [0.35, 8.2, 0.24],
      rotation: [0, -a, -0.22],
      style: hot,
    });
  }

  // Blazing plasma condenser crown + emitter ring
  builder.addRingTruss({
    center: [0, 14.8, 0],
    radius: 3.1,
    tubeWidth: 0.34,
    tubeDepth: 0.3,
    segments: 10,
    rotation: [Math.PI * 0.5, 0, 0],
    style: hot,
    accentStyle: hot,
  });
  builder.addPolyhedron({
    center: [0, 17.0, 0],
    radius: 1.65,
    kind: 'octahedron',
    scale: [0.95, 1.15, 0.95],
    style: hot,
  });

  return builder.toBufferGeometry();
}

const RELAY_GATE_BUILDERS: Readonly<Record<FactionId, FactionMeshPartBuilder>> = {
  weavers(builder, pal) {
    // Faceted crystal retaining skirt & hexagonal twisted plinth (zero boxes!)
    addRetainingSkirt(builder, 6.5, 5.5, 6, pal.primary);
    builder.addTaperedPrism({
      baseCenter: [0, 0, 0],
      height: 2.2,
      bottomRadius: 5.5,
      topRadius: 4.3,
      sides: 6,
      twist: 0.2,
      style: pal.primary,
      capStyle: pal.glow,
    });
    for (const side of [-1, 1] as const) {
      builder.addTaperedPrism({
        baseCenter: [side * 4.35, 1.8, 0],
        height: 16.6,
        bottomRadius: [1.55, 1.85],
        topRadius: [0.42, 0.65],
        sides: 3,
        phaseAngle: side > 0 ? 0 : Math.PI,
        topOffset: [-side * 3.85, 0, 0],
        style: pal.secondary,
        capStyle: pal.glow,
      });
      addOrigamiBlade(
        builder,
        [side * 3.8, 4.4, 0],
        [side * 6.3, 13.6, 0],
        [side * 0.35, -1.8, 1.55],
        [0, 0.35, 0.55],
        pal.primary,
        0.36,
      );
      addOrigamiBlade(
        builder,
        [side * 3.4, 3.0, 0],
        [side * 0.55, 17.6, 0],
        [-side * 0.55, 0.2, 0.45],
        [0, 0, 0.25],
        pal.glow,
        0.45,
      );
    }
    builder.addPolyhedron({
      center: [0, 18.9, 0],
      radius: 1.55,
      kind: 'diamond',
      scale: [1.35, 1.12, 0.85],
      style: pal.accent,
    });
    builder.addPolyhedron({
      center: [0, 10.6, 0],
      radius: 2.05,
      kind: 'diamond',
      scale: [0.9, 1.55, 0.9],
      style: pal.glow,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      builder.addPolyhedron({
        center: [Math.cos(a) * 2.55, 10.6 + (i - 1) * 1.15, Math.sin(a) * 2.55],
        radius: 0.68,
        kind: 'octahedron',
        scale: [0.68, 1.35, 0.68],
        style: pal.accent,
      });
    }
  },
  architects(builder, pal) {
    // Brutalist square retaining skirt & stepped orthogonal foundation
    addRetainingSkirt(builder, 6.5, 5.7, 4, pal.primary, Math.PI * 0.25);
    builder.addBox({ center: [0, 0.95, 0], size: [9.4, 1.9, 7.2], style: pal.primary });
    builder.addBox({ center: [0, 2.25, 0], size: [7.8, 0.7, 5.6], style: pal.secondary });
    for (const side of [-1, 1] as const) {
      addHollowFrameBox(builder, [side * 4.05, 9.8, 0], [2.35, 14.4, 2.85], 0.42, pal.primary);
      addHollowFrameBox(builder, [side * 5.2, 11.4, 0], [2.2, 3.2, 3.4], 0.34, pal.secondary);
      addHollowFrameBox(builder, [side * 4.35, 17.8, 0], [2.8, 2.6, 3.2], 0.36, pal.secondary);
      builder.addBox({ center: [side * 2.75, 10.0, 0], size: [0.28, 12.6, 0.55], style: pal.glow });
    }
    addHollowFrameBox(builder, [0, 17.8, 0], [6.2, 2.2, 2.8], 0.38, pal.primary);
    builder.addBox({ center: [0, 19.35, 0], size: [4.8, 0.7, 1.8], style: pal.glow });
    addHollowFrameBox(builder, [0, 10.6, 0], [4.5, 4.5, 2.6], 0.26, pal.secondary);
    builder.addBox({
      center: [0, 10.6, 0],
      size: [2.25, 2.25, 2.25],
      rotation: [0, Math.PI * 0.25, 0],
      style: pal.glow,
    });
  },
  reclaimers(builder, pal) {
    // Sloped armored iron foundry blast-gate: wide retaining skirt & sloped blast plinth
    addRetainingSkirt(builder, 6.5, 6.1, 4, pal.primary, Math.PI * 0.25);
    addSlopedArmorHull(builder, [0, 0, 0], 2.5, [6.0, 5.1], [5.1, 4.2], pal.primary, pal.secondary);
    for (const side of [-1, 1] as const) {
      addSlopedArmorHull(
        builder,
        [side * 3.75, 2.3, 0],
        12.2,
        [1.85, 2.35],
        [1.35, 1.75],
        pal.primary,
        pal.accent,
        [-side * 0.55, 0, 0],
      );
      builder.addBox({
        center: [side * 4.3, 8.6, 0],
        size: [0.9, 6.2, 3.1],
        rotation: [0, 0, side * 0.16],
        style: pal.secondary,
      });
      addFoundryStack(builder, [side * 5.25, 2.1, -0.35], 15.6, 0.92, pal.secondary, pal.glow, 3);
    }
    addSlopedArmorHull(builder, [0, 13.9, 0], 3.4, [5.4, 2.5], [4.2, 1.8], pal.primary, pal.accent);
    builder.addBox({ center: [0, 15.4, 1.85], size: [6.4, 0.72, 0.45], style: pal.glow });
    builder.addBox({ center: [0, 15.4, -1.85], size: [6.4, 0.72, 0.45], style: pal.glow });
    builder.addRingTruss({
      center: [0, 9.2, 0],
      radius: 2.55,
      tubeWidth: 0.46,
      tubeDepth: 0.44,
      segments: 8,
      rotation: [0, 0, 0],
      style: pal.secondary,
      accentStyle: pal.glow,
    });
    builder.addPolyhedron({
      center: [0, 9.2, 0],
      radius: 1.55,
      kind: 'octahedron',
      scale: [1.15, 1.25, 0.95],
      style: pal.glow,
    });
  },
  archivists(builder, pal) {
    // Stepped alabaster sanctuary plinth + deep octagonal retaining skirt
    addRetainingSkirt(builder, 6.5, 5.5, 8, pal.primary);
    builder.addTaperedPrism({
      baseCenter: [0, 0, 0],
      height: 1.3,
      bottomRadius: 5.5,
      topRadius: 4.9,
      sides: 8,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    builder.addTaperedPrism({
      baseCenter: [0, 1.3, 0],
      height: 1.3,
      bottomRadius: 4.3,
      topRadius: 3.7,
      sides: 8,
      style: pal.secondary,
      capStyle: pal.glow,
    });
    for (const side of [-1, 1] as const) {
      builder.addTaperedPrism({
        baseCenter: [side * 3.55, 2.6, 0],
        height: 13.6,
        bottomRadius: 1.28,
        topRadius: 0.86,
        sides: 8,
        style: pal.primary,
        capStyle: pal.glow,
      });
      builder.addTaperedPrism({
        baseCenter: [side * 3.55, 9.2, 0],
        height: 0.55,
        bottomRadius: 1.22,
        topRadius: 1.22,
        sides: 8,
        style: pal.glow,
      });
      builder.addTaperedPrism({
        baseCenter: [side * 3.55, 16.2, 0],
        height: 2.5,
        bottomRadius: 0.92,
        topRadius: 0.0,
        sides: 4,
        phaseAngle: Math.PI * 0.25,
        style: pal.glow,
      });
    }
    addAstrolabeRings(builder, [0, 14.8, 0], 4.85, 3.75, pal.primary, pal.glow, 16, 0.36);
    builder.addRingTruss({
      center: [0, 14.8, 0],
      radius: 5.75,
      tubeWidth: 0.28,
      tubeDepth: 0.24,
      segments: 16,
      rotation: [0, 0, 0],
      style: pal.secondary,
      accentStyle: pal.glow,
    });
    builder.addPolyhedron({
      center: [0, 14.8, 0],
      radius: 1.55,
      kind: 'geodesic1',
      style: pal.glow,
    });
  },
};

/**
 * Physical Faction Relay Gate — 4 unmistakable StarCraft-grade faction portal architectures
 * anchored by a deep `-6.5m` retaining foundation skirt so hillside placements never float:
 * - Weavers: Swept folded origami twin-blade portal arch + suspended prism shard core
 * - Architects: Massive hollow brutalist square portal frame + cantilevered megacube trusses + floating cube
 * - Reclaimers: Sloped armored iron foundry blast-gate + twin ribbed ember smokestacks + furnace throat
 * - Archivists: Stepped alabaster sanctuary plinth + twin fluted obelisk pillars + golden astrolabe rings & solar orb
 */
export function buildRelayGateGeometry(faction: FactionId): THREE.BufferGeometry {
  return buildFactionMesh(faction, RELAY_GATE_BUILDERS);
}

/** Builds one of the 4 distinct faction built-structure blueprints (base at y = 0). */
export function buildFactionStructureGeometry(
  blueprintId: FactionStructureBlueprintId,
): THREE.BufferGeometry {
  switch (blueprintId) {
    case 'cyan_relay_dome':
      return buildCyanRelayDome();
    case 'violet_fractal_cluster':
      return buildVioletFractalCluster();
    case 'gold_ring_obelisk':
      return buildGoldRingObelisk();
    case 'amber_collector_pylon':
      return buildAmberCollectorPylon();
  }
}

/**
 * Creates a crossed dual-quad volumetric laser/projection beam extending from z=0 to z=1,
 * intended to be stretched along local +Z using `mesh.lookAt(target)` and `mesh.scale.set(w, w, len)`.
 * Uses strictly `tronRibbonEffect` (zero new shaders).
 */
export function createUnitBeamGeometry(width = 1.0): THREE.BufferGeometry {
  const hw = width * 0.5;
  const positions = new Float32Array([
    // Horizontal quad
    -hw, 0, 0,
     hw, 0, 0,
     hw, 0, 1,
    -hw, 0, 1,
    // Vertical quad
    0, -hw, 0,
    0,  hw, 0,
    0,  hw, 1,
    0, -hw, 1,
  ]);
  const uvs = new Float32Array([
    0, 0, 0, 1, 1, 1, 1, 0,
    0, 0, 0, 1, 1, 1, 1, 0,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Orients a crossed dual-quad unit beam mesh from `start` to `end` with cross-section `width`,
 * hiding the mesh cleanly when endpoints are non-finite or closer than `minLength`.
 */
export function orientUnitBeamMesh(
  mesh: THREE.Mesh,
  start: THREE.Vector3,
  end: THREE.Vector3,
  width: number,
  minLength = 0.05,
): void {
  const dist = start.distanceTo(end);
  if (!Number.isFinite(dist) || dist < minLength) {
    mesh.visible = false;
    return;
  }
  mesh.position.copy(start);
  mesh.lookAt(end);
  mesh.scale.set(width, width, dist);
  mesh.visible = true;
}

/**
 * White-Silver Neutral Nexus Peacekeeper Sentinel: alabaster-silver diamond core,
 * twin tilted silver-gold gyro rings, and twin forward deterrent emitter blades
 * sharing canonical `tronVectorSurface` (0 new shaders).
 */
export function buildPeacekeeperGeometry(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const silverHull = createSurfaceStyle({
    baseColor: [0.84, 0.88, 0.94],
    glowColor: PALETTE_GLOW.iceWhite,
    circuitDensity: 0.34,
    emissiveStrength: 1.35,
    roughness: 0.14,
    edgeWidth: 1.25,
  });
  const titaniumCore = createSurfaceStyle({
    baseColor: [0.16, 0.2, 0.28],
    glowColor: [1.0, 0.86, 0.42],
    circuitDensity: 0.48,
    emissiveStrength: 1.75,
    roughness: 0.12,
    edgeWidth: 1.3,
  });
  const whiteGlow = createSurfaceStyle({
    baseColor: [0.92, 0.96, 1.0],
    glowColor: PALETTE_GLOW.iceWhite,
    circuitDensity: 0.6,
    emissiveStrength: 2.55,
    roughness: 0.08,
    edgeWidth: 1.5,
  });

  // Central faceted diamond sentinel chassis
  builder.addPolyhedron({
    center: [0, 0.4, 0],
    radius: 1.65,
    kind: 'diamond',
    scale: [1.0, 1.35, 1.0],
    style: silverHull,
  });

  // Dark-titanium equatorial collar & gold-lined emitter eye
  builder.addTaperedPrism({
    baseCenter: [0, -0.35, 0],
    height: 1.5,
    bottomRadius: 1.25,
    topRadius: 1.25,
    sides: 6,
    style: titaniumCore,
    capStyle: whiteGlow,
  });

  // Concentric Peacekeeper halo ring truss
  builder.addRingTruss({
    center: [0, 0.4, 0],
    radius: 3.1,
    tubeWidth: 0.32,
    tubeDepth: 0.24,
    segments: 16,
    rotation: [Math.PI * 0.5 + 0.32, 0.2, 0],
    style: silverHull,
    accentStyle: whiteGlow,
  });
  builder.addRingTruss({
    center: [0, 0.4, 0],
    radius: 2.45,
    tubeWidth: 0.22,
    tubeDepth: 0.18,
    segments: 14,
    rotation: [Math.PI * 0.5 - 0.44, -0.3, 0.24],
    style: titaniumCore,
    accentStyle: whiteGlow,
  });

  // Twin forward swept white-silver deterrent emitter wings
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * 2.15, 0.25, -0.4],
      size: [0.46, 0.55, 2.8],
      rotation: [0, side * 0.14, 0],
      style: silverHull,
    });
    builder.addTaperedPrism({
      baseCenter: [side * 2.25, 0.25, -2.0],
      height: 0.9,
      bottomRadius: 0.28,
      topRadius: 0.06,
      sides: 4,
      phaseAngle: Math.PI / 4,
      style: whiteGlow,
      capStyle: whiteGlow,
    });
  }

  return builder.toBufferGeometry();
}
