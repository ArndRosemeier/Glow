import * as THREE from 'three';
import {
  FACTION_DEFINITIONS,
  type FactionId,
  type FactionStructureBlueprintId,
} from '../factions/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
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
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.cyan,
  },
  violet_fractal_cluster: {
    id: 'violet_fractal_cluster',
    factionId: 'weavers',
    label: 'FRACTAL CLUSTER',
    kind: 'monolith',
    maxHp: 75,
    halfExtents: [5.0, 9.0, 5.0],
    height: 18.0,
    baseColor: PALETTE_BASE.slate,
    glowColor: PALETTE_GLOW.magenta,
  },
  gold_ring_obelisk: {
    id: 'gold_ring_obelisk',
    factionId: 'archivists',
    label: 'RING OBELISK',
    kind: 'monolith',
    maxHp: 80,
    halfExtents: [5.2, 9.5, 5.2],
    height: 19.0,
    baseColor: PALETTE_BASE.alabaster,
    glowColor: PALETTE_GLOW.gold,
  },
  amber_collector_pylon: {
    id: 'amber_collector_pylon',
    factionId: 'reclaimers',
    label: 'COLLECTOR PYLON',
    kind: 'pylon',
    maxHp: 75,
    halfExtents: [5.2, 9.4, 5.2],
    height: 18.8,
    baseColor: PALETTE_BASE.charcoal,
    glowColor: PALETTE_GLOW.amber,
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

/**
 * Menacing hovering Harvester: faceted octahedron/prism core flanked by twin
 * angled dark-charcoal cutting pylons and glowing emitter rings.
 */
export function buildHarvesterGeometry(faction: FactionId): THREE.BufferGeometry {
  const def = FACTION_DEFINITIONS[faction];
  const builder = new VectorMeshBuilder();

  const hullStyle = makeHullStyle(PALETTE_BASE.charcoal, def.glowColor, 1.25, 0.15);
  const armorStyle = makeHullStyle(PALETTE_BASE.obsidian, def.glowColor, 0.95, 0.13);
  const emitterStyle = makeGlowStyle(def.glowColor, PALETTE_BASE.deepVoid, 2.55);

  // Central faceted octahedron core + armored hexagonal belt
  builder.addPolyhedron({
    center: [0, 0.4, 0],
    radius: 1.85,
    kind: 'octahedron',
    scale: [1.05, 1.32, 1.05],
    style: hullStyle,
  });

  builder.addTaperedPrism({
    baseCenter: [0, -0.35, 0],
    height: 0.95,
    bottomRadius: 2.25,
    topRadius: 2.05,
    sides: 6,
    style: armorStyle,
    capStyle: emitterStyle,
  });

  // Dorsal sensor crown spire
  builder.addTaperedPrism({
    baseCenter: [0, 2.1, 0],
    height: 1.45,
    bottomRadius: 0.72,
    topRadius: 0.0,
    sides: 4,
    style: emitterStyle,
  });

  // Twin angled dark-charcoal cutting pylons flanking +/-X
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * 2.55, 0.15, 0.25],
      size: [0.68, 3.8, 1.15],
      rotation: [0.22, 0, side * 0.24],
      style: armorStyle,
    });
    // Inner glowing plasma rail along each cutting pylon
    builder.addBox({
      center: [side * 2.12, -0.4, 0.55],
      size: [0.22, 2.6, 0.34],
      rotation: [0.22, 0, side * 0.24],
      style: emitterStyle,
    });
    // Horizontal yoke linking core to cutting pylon
    builder.addBox({
      center: [side * 1.65, 0.45, 0.0],
      size: [1.5, 0.44, 0.58],
      style: hullStyle,
    });
  }

  // Twin glowing emitter collimator rings beneath the core
  builder.addRingTruss({
    center: [0, -1.55, 0.1],
    radius: 1.45,
    tubeWidth: 0.24,
    tubeDepth: 0.22,
    segments: 10,
    rotation: [Math.PI * 0.5, 0, 0],
    style: emitterStyle,
    accentStyle: emitterStyle,
  });
  builder.addRingTruss({
    center: [0, -2.25, 0.22],
    radius: 0.92,
    tubeWidth: 0.18,
    tubeDepth: 0.18,
    segments: 8,
    rotation: [Math.PI * 0.5, 0, 0],
    style: emitterStyle,
    accentStyle: emitterStyle,
  });

  return builder.toBufferGeometry();
}

/**
 * Sleek hovering Builder Drone: faceted diamond core surrounded by twin tilted
 * glowing orbital rings and twin downward holographic projector prongs.
 */
export function buildBuilderDroneGeometry(faction: FactionId): THREE.BufferGeometry {
  const def = FACTION_DEFINITIONS[faction];
  const builder = new VectorMeshBuilder();

  const hullStyle = makeHullStyle(def.baseColor, def.glowColor, 1.15, 0.12);
  const glowStyle = makeGlowStyle(def.glowColor, PALETTE_BASE.deepVoid, 2.5);

  // Sleek central diamond core
  builder.addPolyhedron({
    center: [0, 0.35, 0],
    radius: 1.25,
    kind: 'diamond',
    scale: [1.05, 0.95, 1.05],
    style: hullStyle,
  });

  // Twin tilted intersecting orbital ring trusses
  builder.addRingTruss({
    center: [0, 0.35, 0],
    radius: 2.55,
    tubeWidth: 0.24,
    tubeDepth: 0.2,
    segments: 12,
    rotation: [Math.PI * 0.5 + 0.48, 0.25, 0],
    style: hullStyle,
    accentStyle: glowStyle,
  });
  builder.addRingTruss({
    center: [0, 0.35, 0],
    radius: 2.15,
    tubeWidth: 0.2,
    tubeDepth: 0.18,
    segments: 12,
    rotation: [Math.PI * 0.5 - 0.52, -0.35, 0.2],
    style: glowStyle,
    accentStyle: glowStyle,
  });

  // Twin downward holographic projector prongs
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * 1.25, -0.55, 0],
      size: [0.34, 1.55, 0.42],
      rotation: [0, 0, -side * 0.22],
      style: hullStyle,
    });
    builder.addTaperedPrism({
      baseCenter: [side * 1.08, -2.05, 0],
      height: 0.85,
      bottomRadius: 0.0,
      topRadius: 0.3,
      sides: 4,
      style: glowStyle,
    });
  }

  return builder.toBufferGeometry();
}

/**
 * Razor-sharp predator Enforcer interceptor: swept chevron wings, forward needle
 * prism, dorsal blade, and blazing hostile core accent.
 */
export function buildEnforcerGeometry(faction: FactionId): THREE.BufferGeometry {
  const def = FACTION_DEFINITIONS[faction];
  const builder = new VectorMeshBuilder();

  const crimsonCore: RgbTuple = [1.0, 0.14, 0.22];
  const hullStyle = makeHullStyle(PALETTE_BASE.obsidian, def.glowColor, 1.15, 0.11);
  const coreStyle = makeGlowStyle(crimsonCore, PALETTE_BASE.deepVoid, 2.65);
  const accentStyle = makeGlowStyle(def.glowColor, PALETTE_BASE.deepVoid, 2.2);

  // Sleek arrowhead central fuselage aligned along -Z forward
  builder.addBox({
    center: [0, 0, 0.2],
    size: [1.05, 0.62, 3.2],
    style: hullStyle,
  });
  // Forward predator beak
  builder.addPolyhedron({
    center: [0, 0, -2.15],
    radius: 0.82,
    kind: 'octahedron',
    scale: [0.72, 0.45, 1.85],
    style: coreStyle,
  });
  // Blazing core spine ridge
  builder.addBox({
    center: [0, 0.44, 0.05],
    size: [0.24, 0.52, 2.75],
    style: coreStyle,
  });

  // Swept razor chevron wings (+/-X)
  for (const side of [-1, 1] as const) {
    builder.addBox({
      center: [side * 1.75, -0.04, 0.55],
      size: [2.45, 0.22, 1.05],
      rotation: [0, side * 0.52, side * 0.14],
      style: hullStyle,
    });
    // Wing leading-edge blade glow
    builder.addBox({
      center: [side * 1.85, -0.04, 0.05],
      size: [2.2, 0.14, 0.22],
      rotation: [0, side * 0.52, side * 0.14],
      style: accentStyle,
    });
    // Twin rear thruster vents
    builder.addTaperedPrism({
      baseCenter: [side * 0.65, 0, 1.85],
      height: 0.72,
      bottomRadius: 0.26,
      topRadius: 0.14,
      sides: 6,
      style: coreStyle,
    });
  }

  return builder.toBufferGeometry();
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

/** Builds the Architects' faceted geodesic relay dome on 4 sleek angled truss legs. */
function buildCyanRelayDome(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const hull = makeHullStyle(PALETTE_BASE.obsidian, PALETTE_GLOW.cyan, 1.05, 0.12);
  const accent = makeGlowStyle(PALETTE_GLOW.cyan, PALETTE_BASE.deepVoid, 2.25);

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
      style: hull,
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
    style: hull,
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

/** Builds the Weavers' nested recursive tilted Menger & octahedron fractal cluster. */
function buildVioletFractalCluster(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const hull = makeHullStyle(PALETTE_BASE.slate, PALETTE_GLOW.violet, 1.05, 0.13);
  const inner = makeGlowStyle(PALETTE_GLOW.magenta, PALETTE_BASE.deepVoid, 2.35);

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
      style: hull,
    });
  }

  return builder.toBufferGeometry();
}

/** Builds the Archivists' alabaster obelisk crowned with glowing interlocking golden rings. */
function buildGoldRingObelisk(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const alabaster = makeHullStyle(PALETTE_BASE.alabaster, PALETTE_GLOW.gold, 1.0, 0.16);
  const gold = makeGlowStyle(PALETTE_GLOW.gold, PALETTE_BASE.obsidian, 2.25);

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
    style: alabaster,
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

  // Twin interlocking glowing golden rings crowning the obelisk
  builder.addRingTruss({
    center: [0, 13.6, 0],
    radius: 4.5,
    tubeWidth: 0.36,
    tubeDepth: 0.32,
    segments: 16,
    rotation: [Math.PI * 0.5 + 0.55, 0.3, 0],
    style: gold,
    accentStyle: gold,
  });
  builder.addRingTruss({
    center: [0, 13.6, 0],
    radius: 3.65,
    tubeWidth: 0.3,
    tubeDepth: 0.28,
    segments: 16,
    rotation: [Math.PI * 0.5 - 0.55, -0.4, 0.25],
    style: alabaster,
    accentStyle: gold,
  });

  return builder.toBufferGeometry();
}

/** Builds the Reclaimers' angular dark-charcoal energy extractor spire with glowing amber conduit fins. */
function buildAmberCollectorPylon(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const hull = makeHullStyle(PALETTE_BASE.charcoal, PALETTE_GLOW.amber, 1.1, 0.15);
  const hot = makeGlowStyle(PALETTE_GLOW.amber, PALETTE_BASE.deepVoid, 2.4);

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
    style: hull,
    capStyle: hot,
  });

  // 4 splayed glowing amber conduit fin buttresses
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

/**
 * Physical Faction Relay Gate — the unmistakable local spawn origin for each sector:
 * retaining foundation skirt (y=-6.5..0), octagonal obsidian anchor plinth (y=0..2.4, r=5.8->4.8),
 * 3 splayed triangular truss buttress pylons (y=2..16), elevated glowing ring-truss portal cradle
 * (y=14.5, r=4.2), and a floating central octahedron dispatch core (y=17.5) in faction HDR glow.
 */
export function buildRelayGateGeometry(faction: FactionId): THREE.BufferGeometry {
  const def = FACTION_DEFINITIONS[faction];
  const builder = new VectorMeshBuilder();

  const plinthStyle = makeHullStyle(PALETTE_BASE.obsidian, def.glowColor, 1.15, 0.13);
  const pylonStyle = makeHullStyle(PALETTE_BASE.charcoal, def.glowColor, 1.35, 0.12);
  const glowStyle = makeGlowStyle(def.glowColor, PALETTE_BASE.deepVoid, 2.65);

  // 0. Deep octagonal retaining foundation skirt (-6.5m..0) anchoring cleanly into mountain slopes
  addRetainingSkirt(builder, 6.5, 5.8, 8, plinthStyle);

  // 1. Octagonal obsidian anchor plinth (y = 0..2.4, radius 5.8 -> 4.8)
  builder.addTaperedPrism({
    baseCenter: [0, 0, 0],
    height: 2.4,
    bottomRadius: 5.8,
    topRadius: 4.8,
    sides: 8,
    style: plinthStyle,
    capStyle: glowStyle,
  });

  // Inner conduit pedestal collar
  builder.addTaperedPrism({
    baseCenter: [0, 2.4, 0],
    height: 1.4,
    bottomRadius: 2.7,
    topRadius: 1.9,
    sides: 6,
    style: pylonStyle,
    capStyle: glowStyle,
  });

  // 2. Three splayed triangular truss buttress pylons (y = 2..16)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    builder.addTrussSpan({
      start: [cosA * 4.55, 2.0, sinA * 4.55],
      end: [cosA * 3.85, 16.0, sinA * 3.85],
      width: 1.05,
      height: 1.05,
      segments: 4,
      crossSection: 'triangle',
      strutThickness: 0.18,
      style: pylonStyle,
    });
    // Crown pylon spire tip
    builder.addTaperedPrism({
      baseCenter: [cosA * 3.85, 16.0, sinA * 3.85],
      height: 2.6,
      bottomRadius: 0.56,
      topRadius: 0.0,
      sides: 3,
      phaseAngle: a,
      style: glowStyle,
    });
  }

  // 3. Elevated glowing ring-truss portal cradle (y = 14.5, radius = 4.2)
  builder.addRingTruss({
    center: [0, 14.5, 0],
    radius: 4.2,
    tubeWidth: 0.44,
    tubeDepth: 0.36,
    segments: 16,
    rotation: [Math.PI * 0.5, 0, 0],
    style: plinthStyle,
    accentStyle: glowStyle,
  });

  // Secondary vertical focus halo framing the dispatch core
  builder.addRingTruss({
    center: [0, 17.5, 0],
    radius: 3.15,
    tubeWidth: 0.28,
    tubeDepth: 0.24,
    segments: 12,
    rotation: [0, Math.PI / 6, 0],
    style: glowStyle,
    accentStyle: glowStyle,
  });

  // 4. Floating central octahedron dispatch core (y = 17.5)
  builder.addPolyhedron({
    center: [0, 17.5, 0],
    radius: 1.65,
    kind: 'octahedron',
    scale: [1.0, 1.38, 1.0],
    style: glowStyle,
  });

  return builder.toBufferGeometry();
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
