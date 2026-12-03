import * as THREE from 'three';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type RgbTuple,
} from '../geometry/index.ts';
import {
  createRibbonEffectMaterial,
  createVectorSurfaceMaterial,
} from '../render/index.ts';
import {
  getRegionalCenterpieceForSector,
  type RegionalCenterpieceKind,
  type RegionalCenterpieceMeta,
} from './architecture/regionalCenterpieces.ts';
import { getDominantBiome } from './biomeField.ts';
import {
  DEFAULT_DIFFICULTY,
  getDifficultyPreset,
  sanitizeDifficultyId,
  scaleDifficultyInt,
  type DifficultyId,
  type DifficultyPreset,
} from '../player/difficulty.ts';
import { SECTOR_SIZE, type BiomeId } from './sectorTypes.ts';
import { evalBaseTerrainHeight } from './terrainBase.ts';

export type SovereignCoreId =
  | 'halo_sovereign'
  | 'crater_sovereign'
  | 'citadel_sovereign'
  | 'crucible_sovereign';

export type SovereignCorePhase = 'shielded' | 'exposed' | 'liberated';

export type SovereignSweepState = 'idle' | 'telegraph' | 'sweeping';

export type SovereignDefenderRole = 'interceptor' | 'aegis_bastion' | 'null_reaper';

export const ALL_SOVEREIGN_CORE_IDS: readonly SovereignCoreId[] = [
  'halo_sovereign',
  'crater_sovereign',
  'citadel_sovereign',
  'crucible_sovereign',
];

export const SOVEREIGN_TOTAL_CORES = 4;
export const SOVEREIGN_CORE_MAX_HP = 420;
export const SOVEREIGN_PYLON_MAX_HP = 85;
export const SOVEREIGN_PYLON_COUNT = 3;
export const SOVEREIGN_PYLON_RADIUS = 22;
export const SOVEREIGN_PYLON_QUANTA_REWARD = 75;
export const SOVEREIGN_CORE_QUANTA_REWARD = 250;
export const SOVEREIGN_SHIELD_PIERCE_MULTIPLIER = 1.25;

export const SOVEREIGN_HUD_RANGE = 170;
export const SOVEREIGN_RAID_ATTACK_RANGE = 135;

export const SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC = 5.5;
export const SOVEREIGN_SWEEP_INTERVAL_EXPOSED_SEC = 4.0;
export const SOVEREIGN_SWEEP_TELEGRAPH_SEC = 1.35;
export const SOVEREIGN_SWEEP_DURATION_SEC = 1.85;
export const SOVEREIGN_SWEEP_MIN_RADIUS = 4;
export const SOVEREIGN_SWEEP_MAX_RADIUS = 88;
export const SOVEREIGN_SWEEP_BAND_HALF_HEIGHT = 5.5;
export const SOVEREIGN_SWEEP_DAMAGE = 22;

export const SOVEREIGN_CORE_HIT_RADIUS = 7.5;
export const SOVEREIGN_PYLON_HIT_RADIUS = 3.6;

const SWEEP_RING_DECK_OFFSET = 2.0;
const SWEEP_RING_HALF_THICKNESS = 3.0;
const PYLON_TARGET_HEIGHT_OFFSET = 6.2;
const PYLON_APEX_HEIGHT_OFFSET = 10.6;
const DEFENDER_ESCALATION_ORDER: readonly SovereignDefenderRole[] = [
  'interceptor',
  'aegis_bastion',
  'null_reaper',
];

export interface SovereignCoreMetadata {
  readonly coreId: SovereignCoreId;
  readonly name: string;
  readonly centerpieceKind: RegionalCenterpieceKind;
  readonly centerpieceName: string;
  readonly biomeId: BiomeId;
  readonly regionName: string;
  readonly tacticalHint: string;
  readonly accentHex: number;
  readonly accentCss: string;
  readonly glowRgb: RgbTuple;
  readonly coreElevation: number;
  readonly pylonPhaseOffset: number;
}

export const SOVEREIGN_CORE_METADATA: Readonly<Record<SovereignCoreId, SovereignCoreMetadata>> = {
  halo_sovereign: {
    coreId: 'halo_sovereign',
    name: 'HALO RING SOVEREIGN',
    centerpieceKind: 'tilted_halo_ring',
    centerpieceName: 'Tilted Broken Halo Ring',
    biomeId: 'origamiReach',
    regionName: 'Origami Reach',
    tacticalHint: 'AIRBORNE DELTA WING OR HIGH-GROUND PYLON STRIKE',
    accentHex: 0xff3ea5,
    accentCss: '#ff3ea5',
    glowRgb: PALETTE_GLOW.magenta,
    coreElevation: 18.0,
    pylonPhaseOffset: 0,
  },
  crater_sovereign: {
    coreId: 'crater_sovereign',
    name: 'MIRROR CRATER SOVEREIGN',
    centerpieceKind: 'sunken_mirror_crater',
    centerpieceName: 'Sunken Mirror Crater',
    biomeId: 'alabasterArchive',
    regionName: 'Alabaster Archive',
    tacticalHint: 'HOVER-PRISM MIRROR RICOCHET PIERCES SHIELD',
    accentHex: 0xffd25a,
    accentCss: '#ffd25a',
    glowRgb: PALETTE_GLOW.gold,
    coreElevation: 15.0,
    pylonPhaseOffset: 0,
  },
  citadel_sovereign: {
    coreId: 'citadel_sovereign',
    name: 'HOLLOW CITADEL SOVEREIGN',
    centerpieceKind: 'hollow_core_citadel',
    centerpieceName: 'Hollow Core Citadel',
    biomeId: 'lattice',
    regionName: 'The Lattice',
    tacticalHint: 'FLANK SHIELD PYLONS ACROSS MULTI-TIER VAULTS',
    accentHex: 0x52a8ff,
    accentCss: '#52a8ff',
    glowRgb: [0.36, 0.56, 1.0],
    coreElevation: 20.0,
    pylonPhaseOffset: Math.PI / 6,
  },
  crucible_sovereign: {
    coreId: 'crucible_sovereign',
    name: 'FORGE CRUCIBLE SOVEREIGN',
    centerpieceKind: 'forge_crucible_gorge',
    centerpieceName: 'Forge Crucible Gorge',
    biomeId: 'overclockForge',
    regionName: 'Overclock Forge',
    tacticalHint: 'SIEGE BREACH PYLONS & BOOST PAST SWEEP PULSE',
    accentHex: 0xff861a,
    accentCss: '#ff861a',
    glowRgb: PALETTE_GLOW.amber,
    coreElevation: 13.0,
    pylonPhaseOffset: Math.PI / 2,
  },
};

const CENTERPIECE_KIND_TO_CORE_ID: Readonly<Record<RegionalCenterpieceKind, SovereignCoreId>> = {
  tilted_halo_ring: 'halo_sovereign',
  sunken_mirror_crater: 'crater_sovereign',
  hollow_core_citadel: 'citadel_sovereign',
  forge_crucible_gorge: 'crucible_sovereign',
};

const FALLBACK_SECTORS: Readonly<Record<SovereignCoreId, readonly [number, number]>> = {
  halo_sovereign: [1, -2],
  crater_sovereign: [3, 3],
  citadel_sovereign: [3, -3],
  crucible_sovereign: [-3, 3],
};

export interface SovereignCoreLiberatedEvent {
  readonly coreId: SovereignCoreId;
  readonly name: string;
  readonly liberatedCount: number;
  readonly totalCores: number;
  readonly allLiberated: boolean;
  readonly quantaReward: number;
  readonly position: THREE.Vector3;
}

export interface SovereignPylonDestroyedEvent {
  readonly coreId: SovereignCoreId;
  readonly pylonId: string;
  readonly pylonIndex: number;
  readonly remainingPylons: number;
  readonly quantaReward: number;
  readonly spawnDefenderRole: SovereignDefenderRole;
  readonly position: THREE.Vector3;
  readonly coreExposed: boolean;
}

export interface SovereignCoreSystemOptions {
  /** Deterministic world seed matching SectorManager (default: 4201). */
  worldSeed?: number;
  /** Terrain/surface height sampler at world (x, z). Defaults to evalBaseTerrainHeight. */
  sampleTerrainHeight?: (x: number, z: number) => number;
  /** Shared canonical tronVectorSurface ShaderMaterial (optional). */
  surfaceMaterial?: THREE.ShaderMaterial;
  /** Optional shared canonical tronRibbonEffect ShaderMaterial. */
  ribbonMaterial?: THREE.ShaderMaterial;
  /** Registers every newly created canonical ShaderMaterial before pipeline.prewarm(). */
  trackMaterial?: (material: THREE.ShaderMaterial) => void;
  /** Alias matching Glow FX systems for registering newly created canonical ShaderMaterials. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  /** Fired when a Sovereign Pulse Sweep shockwave strikes the player inside its vertical band. */
  onCoreSweepHit?: (coreId: SovereignCoreId, damage: number, corePos: THREE.Vector3) => void;
  /** Fired when a Sovereign Core reaches 0 HP and transitions into a liberated beacon spire. */
  onCoreLiberated?: (event: SovereignCoreLiberatedEvent) => void;
  /** Optional callback fired when one of the 3 Resonance Shield Pylons is destroyed. */
  onPylonDestroyed?: (event: SovereignPylonDestroyedEvent) => void;
}

export interface SovereignDamageOptions {
  readonly shieldPiercing?: boolean;
  readonly hitPoint?: THREE.Vector3;
}

export interface SovereignDamageResult {
  readonly hit: boolean;
  readonly coreId: SovereignCoreId | null;
  readonly targetId: string;
  readonly targetKind: 'core' | 'pylon' | null;
  readonly damageApplied: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: SovereignCorePhase | null;
  readonly shieldDeflected: boolean;
  readonly shieldPierced: boolean;
  readonly pylonDestroyed: boolean;
  readonly remainingPylons: number;
  readonly spawnDefenderRole: SovereignDefenderRole | null;
  readonly defenderSpawnPos: THREE.Vector3 | null;
  readonly coreLiberated: boolean;
  readonly quantaReward: number;
  readonly liberatedCount: number;
  readonly totalCores: number;
  readonly allLiberated: boolean;
}

export interface SovereignTargetDescriptor {
  readonly id: string;
  readonly coreId: SovereignCoreId;
  readonly targetKind: 'core' | 'pylon';
  readonly pylonIndex: number | null;
  readonly label: string;
  readonly accentColor: string;
  readonly position: THREE.Vector3;
  readonly hitRadius: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shielded: boolean;
  readonly hostile: true;
}

export interface SovereignRaidHudSnapshot {
  readonly coreId: SovereignCoreId;
  readonly name: string;
  readonly regionName: string;
  readonly centerpieceName: string;
  readonly tacticalHint: string;
  readonly phase: SovereignCorePhase;
  readonly hp: number;
  readonly maxHp: number;
  readonly hpRatio: number;
  readonly activePylons: number;
  readonly totalPylons: number;
  readonly distance: number;
  readonly accentCss: string;
  readonly sweepState: SovereignSweepState;
  readonly telegraphProgress: number;
  readonly sweepRadius: number;
  readonly liberatedCount: number;
  readonly totalCores: number;
}

export interface SovereignCampaignProgress {
  readonly liberatedIds: SovereignCoreId[];
  readonly liberatedCount: number;
  readonly totalCores: number;
  readonly allLiberated: boolean;
}

export interface SovereignPylonMapSnapshot {
  readonly id: string;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly destroyed: boolean;
}

export interface SovereignCoreMapSnapshot {
  readonly coreId: SovereignCoreId;
  readonly name: string;
  readonly regionName: string;
  readonly centerpieceName: string;
  readonly centerpieceKind: RegionalCenterpieceKind;
  readonly biomeId: BiomeId;
  readonly tacticalHint: string;
  readonly sx: number;
  readonly sz: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly deckY: number;
  readonly sweepRingY: number;
  readonly phase: SovereignCorePhase;
  readonly hp: number;
  readonly maxHp: number;
  readonly activePylons: number;
  readonly totalPylons: number;
  readonly liberated: boolean;
  readonly accentCss: string;
  readonly accentHex: number;
  readonly pylons: readonly SovereignPylonMapSnapshot[];
}

interface RibbonStripAccumulator {
  positions: number[];
  uvs: number[];
  indices: number[];
}

function appendBandQuad(
  acc: RibbonStripAccumulator,
  a0: readonly [number, number, number],
  a1: readonly [number, number, number],
  b1: readonly [number, number, number],
  b0: readonly [number, number, number],
  u0: number,
  u1: number,
): void {
  const base = acc.positions.length / 3;
  acc.positions.push(
    a0[0], a0[1], a0[2],
    a1[0], a1[1], a1[2],
    b1[0], b1[1], b1[2],
    b0[0], b0[1], b0[2],
  );
  acc.uvs.push(u0, 0, u0, 1, u1, 1, u1, 0);
  acc.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function buildRibbonStripGeometry(
  emit: (acc: RibbonStripAccumulator) => void,
): THREE.BufferGeometry {
  const acc: RibbonStripAccumulator = { positions: [], uvs: [], indices: [] };
  emit(acc);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uvs, 2));
  geom.setIndex(acc.indices);
  geom.computeBoundingSphere();
  return geom;
}

interface SovereignSurfaceGeometryPack {
  readonly outerCore: THREE.BufferGeometry;
  readonly innerHeart: THREE.BufferGeometry;
  readonly pylon: THREE.BufferGeometry;
  readonly beaconSpire: THREE.BufferGeometry;
}

function buildSovereignSurfaceGeometries(): SovereignSurfaceGeometryPack {
  const obsidianMagenta = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.magenta,
    circuitDensity: 0.56,
    emissiveStrength: 1.85,
    roughness: 0.1,
    edgeWidth: 1.48,
  });
  const radiantGold = createSurfaceStyle({
    baseColor: [0.2, 0.12, 0.04],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.28,
    emissiveStrength: 2.6,
    roughness: 0.06,
    edgeWidth: 1.58,
  });
  const pylonCrystal = createSurfaceStyle({
    baseColor: [0.14, 0.05, 0.16],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.3,
    emissiveStrength: 2.4,
    roughness: 0.07,
    edgeWidth: 1.5,
  });
  const cyanBeacon = createSurfaceStyle({
    baseColor: [0.05, 0.16, 0.22],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.24,
    emissiveStrength: 2.55,
    roughness: 0.06,
    edgeWidth: 1.55,
  });

  // 1. Colossal outer octahedral Sovereign Core hull + 4 equatorial armature blades
  const outerBuilder = new VectorMeshBuilder();
  outerBuilder.addPolyhedron({
    center: [0, 0, 0],
    radius: 6.2,
    kind: 'octahedron',
    scale: [1.0, 1.18, 1.0],
    style: obsidianMagenta,
  });
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2 + Math.PI / 4;
    outerBuilder.addBox({
      center: [Math.cos(yaw) * 5.2, 0, Math.sin(yaw) * 5.2],
      size: [1.35, 3.6, 2.2],
      rotation: [0, -yaw, 0.24],
      style: radiantGold,
    });
  }

  // 2. Counter-rotating nested golden diamond heart
  const heartBuilder = new VectorMeshBuilder();
  heartBuilder.addPolyhedron({
    center: [0, 0, 0],
    radius: 3.3,
    kind: 'diamond',
    scale: [1.0, 1.05, 1.0],
    style: radiantGold,
  });

  // 3. Grounded Resonance Shield Pylon spire with subterranean footing + apex crystal emitter
  const pylonBuilder = new VectorMeshBuilder();
  pylonBuilder.addTaperedPrism({
    baseCenter: [0, -3.2, 0],
    height: 4.8,
    bottomRadius: 3.4,
    topRadius: 2.35,
    sides: 6,
    capTop: true,
    capBottom: true,
    style: obsidianMagenta,
    capStyle: pylonCrystal,
  });
  pylonBuilder.addTaperedPrism({
    baseCenter: [0, 1.6, 0],
    height: 7.4,
    bottomRadius: 1.85,
    topRadius: 0.55,
    sides: 6,
    capTop: true,
    capBottom: true,
    style: pylonCrystal,
    capStyle: pylonCrystal,
  });
  pylonBuilder.addPolyhedron({
    center: [0, PYLON_APEX_HEIGHT_OFFSET, 0],
    radius: 1.55,
    kind: 'diamond',
    scale: [0.9, 0.95, 0.9],
    style: pylonCrystal,
  });

  // 4. Serene cyan-gold Liberated Beacon Spire revealed when core HP reaches 0
  const beaconBuilder = new VectorMeshBuilder();
  beaconBuilder.addTaperedPrism({
    baseCenter: [0, -2.5, 0],
    height: 18.5,
    bottomRadius: 3.6,
    topRadius: 0.65,
    sides: 6,
    capTop: true,
    capBottom: true,
    style: cyanBeacon,
    capStyle: radiantGold,
  });
  beaconBuilder.addPolyhedron({
    center: [0, 19.2, 0],
    radius: 2.4,
    kind: 'diamond',
    scale: [1.0, 1.15, 1.0],
    style: radiantGold,
  });

  return {
    outerCore: outerBuilder.toBufferGeometry(),
    innerHeart: heartBuilder.toBufferGeometry(),
    pylon: pylonBuilder.toBufferGeometry(),
    beaconSpire: beaconBuilder.toBufferGeometry(),
  };
}

/** Translucent hexagonal wireframe shield shell rendered with canonical tronRibbonEffect. */
function buildHexShieldCageGeometry(radius = 8.9): THREE.BufferGeometry {
  return buildRibbonStripGeometry((acc) => {
    const sides = 6;
    const bandHalfH = 0.28;
    const latitudes: readonly number[] = [-0.58, 0.0, 0.58];

    // Three horizontal hexagonal latitude energy bands
    for (let li = 0; li < latitudes.length; li++) {
      const lat = latitudes[li]!;
      const y = Math.sin(lat) * radius;
      const r = Math.cos(lat) * radius;
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        appendBandQuad(
          acc,
          [c0 * r, y - bandHalfH, s0 * r],
          [c0 * r, y + bandHalfH, s0 * r],
          [c1 * r, y + bandHalfH, s1 * r],
          [c1 * r, y - bandHalfH, s1 * r],
          i / sides,
          (i + 1) / sides,
        );
      }
    }

    // Six vertical hexagonal meridian ribs from south pole to north pole
    const ribHalfW = 0.26;
    const meridianSteps = 6;
    for (let m = 0; m < sides; m++) {
      const phi = (m / sides) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const tx = -sinP * ribHalfW;
      const tz = cosP * ribHalfW;

      for (let k = 0; k < meridianSteps; k++) {
        const t0 = -Math.PI * 0.46 + (k / meridianSteps) * Math.PI * 0.92;
        const t1 = -Math.PI * 0.46 + ((k + 1) / meridianSteps) * Math.PI * 0.92;
        const r0 = Math.cos(t0) * radius;
        const y0 = Math.sin(t0) * radius;
        const r1 = Math.cos(t1) * radius;
        const y1 = Math.sin(t1) * radius;
        appendBandQuad(
          acc,
          [cosP * r0 - tx, y0, sinP * r0 - tz],
          [cosP * r0 + tx, y0, sinP * r0 + tz],
          [cosP * r1 + tx, y1, sinP * r1 + tz],
          [cosP * r1 - tx, y1, sinP * r1 - tz],
          k / meridianSteps,
          (k + 1) / meridianSteps,
        );
      }
    }
  });
}

/** Unit-length crossed twin-blade tether beam along +Z (0..1), scaled to exact pylon->core span. */
function buildUnitTetherBeamGeometry(halfWidth = 0.42): THREE.BufferGeometry {
  return buildRibbonStripGeometry((acc) => {
    appendBandQuad(
      acc,
      [-halfWidth, 0, 0],
      [halfWidth, 0, 0],
      [halfWidth, 0, 1],
      [-halfWidth, 0, 1],
      0,
      1,
    );
    appendBandQuad(
      acc,
      [0, -halfWidth, 0],
      [0, halfWidth, 0],
      [0, halfWidth, 1],
      [0, -halfWidth, 1],
      0,
      1,
    );
  });
}

/** Unit-radius horizontal shockwave / telegraph ring with vertical crest wall + ground lip. */
function buildUnitSweepRingGeometry(segments = 36): THREE.BufferGeometry {
  return buildRibbonStripGeometry((acc) => {
    const wallHalfH = 1.45;
    const innerR = 0.92;
    const outerR = 1.0;

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const u0 = i / segments;
      const u1 = (i + 1) / segments;

      // Vertical luminous pulse wall
      appendBandQuad(
        acc,
        [c0 * outerR, -wallHalfH, s0 * outerR],
        [c0 * outerR, wallHalfH, s0 * outerR],
        [c1 * outerR, wallHalfH, s1 * outerR],
        [c1 * outerR, -wallHalfH, s1 * outerR],
        u0,
        u1,
      );

      // Horizontal inner flare ribbon for unmistakable overhead Delta-Wing readability
      appendBandQuad(
        acc,
        [c0 * innerR, 0, s0 * innerR],
        [c0 * outerR, 0, s0 * outerR],
        [c1 * outerR, 0, s1 * outerR],
        [c1 * innerR, 0, s1 * innerR],
        u0,
        u1,
      );
    }
  });
}

/** Tall crossed sky-beacon light column visible across the world after Core Liberation. */
function buildLiberatedSkyBeamGeometry(height = 96, halfWidth = 1.65): THREE.BufferGeometry {
  return buildRibbonStripGeometry((acc) => {
    const topW = halfWidth * 0.42;
    appendBandQuad(
      acc,
      [-halfWidth, 0, 0],
      [halfWidth, 0, 0],
      [topW, height, 0],
      [-topW, height, 0],
      0,
      1,
    );
    appendBandQuad(
      acc,
      [0, 0, -halfWidth],
      [0, 0, halfWidth],
      [0, height, topW],
      [0, height, -topW],
      0,
      1,
    );
  });
}

/**
 * Deterministically resolves the 4 canonical Regional Centerpieces hosting the 4 Sovereign Cores
 * for any `worldSeed`:
 * - `halo_sovereign`: Curated hero `tilted_halo_ring` in `(1, -2)` on the spawn skyline
 * - `crater_sovereign`, `citadel_sovereign`, `crucible_sovereign`: nearest deterministic 4x4
 *   regional centerpieces matching each biome archetype from `getRegionalCenterpieceForSector`.
 */
export function resolveSovereignCenterpieces(
  worldSeed: number,
): Readonly<Record<SovereignCoreId, RegionalCenterpieceMeta>> {
  const found: Partial<Record<SovereignCoreId, RegionalCenterpieceMeta>> = {};
  const bestDistSq: Partial<Record<SovereignCoreId, number>> = {};

  const recordCandidate = (meta: RegionalCenterpieceMeta): void => {
    const coreId = CENTERPIECE_KIND_TO_CORE_ID[meta.kind];
    const distSq = meta.center[0] * meta.center[0] + meta.center[2] * meta.center[2];
    const prev = bestDistSq[coreId];
    if (
      prev === undefined ||
      distSq < prev - 1e-4 ||
      (Math.abs(distSq - prev) <= 1e-4 &&
        (meta.sx < found[coreId]!.sx ||
          (meta.sx === found[coreId]!.sx && meta.sz < found[coreId]!.sz)))
    ) {
      found[coreId] = meta;
      bestDistSq[coreId] = distSq;
    }
  };

  // 1. Anchor halo_sovereign strictly to the curated spawn-skyline Tilted Broken Halo Ring in (1, -2)
  const heroBiome = getDominantBiome(1 * SECTOR_SIZE, -2 * SECTOR_SIZE, worldSeed);
  const heroHalo = getRegionalCenterpieceForSector(1, -2, heroBiome, worldSeed);
  if (heroHalo && heroHalo.kind === 'tilted_halo_ring') {
    found.halo_sovereign = heroHalo;
    bestDistSq.halo_sovereign = -1;
  }

  // 2. Scan 4x4 macro regions in expanding rings around origin until all 4 archetypes are located
  const scanMacroRing = (ringRadius: number): void => {
    for (let rx = -ringRadius; rx <= ringRadius; rx++) {
      for (let rz = -ringRadius; rz <= ringRadius; rz++) {
        if (Math.max(Math.abs(rx), Math.abs(rz)) !== ringRadius) continue;
        const oddSectors: ReadonlyArray<readonly [number, number]> = [
          [rx * 4 + 1, rz * 4 + 1],
          [rx * 4 + 3, rz * 4 + 1],
          [rx * 4 + 1, rz * 4 + 3],
          [rx * 4 + 3, rz * 4 + 3],
        ];
        for (let i = 0; i < oddSectors.length; i++) {
          const [sx, sz] = oddSectors[i]!;
          const biomeId = getDominantBiome(sx * SECTOR_SIZE, sz * SECTOR_SIZE, worldSeed);
          const meta = getRegionalCenterpieceForSector(sx, sz, biomeId, worldSeed);
          if (!meta) continue;
          if (meta.kind === 'tilted_halo_ring' && found.halo_sovereign) continue;
          recordCandidate(meta);
        }
      }
    }
  };

  // Always scan rings 0..4 completely so we pick the closest centerpiece of each kind
  for (let ring = 0; ring <= 4; ring++) {
    scanMacroRing(ring);
  }
  // Expand further only if a rare seed still lacks an archetype
  for (let ring = 5; ring <= 10; ring++) {
    if (ALL_SOVEREIGN_CORE_IDS.every((id) => found[id] !== undefined)) break;
    scanMacroRing(ring);
  }

  // Ultimate deterministic fallback if any archetype remained unmapped
  for (const coreId of ALL_SOVEREIGN_CORE_IDS) {
    if (!found[coreId]) {
      const spec = SOVEREIGN_CORE_METADATA[coreId];
      const [sx, sz] = FALLBACK_SECTORS[coreId];
      const cx = sx * SECTOR_SIZE;
      const cz = sz * SECTOR_SIZE;
      const groundY = evalBaseTerrainHeight(cx, cz, worldSeed);
      found[coreId] = {
        id: `centerpiece_${sx}_${sz}_${spec.centerpieceKind}`,
        kind: spec.centerpieceKind,
        label: spec.centerpieceName.toUpperCase(),
        sx,
        sz,
        center: [cx, groundY, cz],
        radius: 48,
        peakHeight: 165,
        biomeId: spec.biomeId,
        yaw: 0.42,
      };
    }
  }

  return found as Record<SovereignCoreId, RegionalCenterpieceMeta>;
}

interface PylonRuntimeState {
  readonly id: string;
  readonly index: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  readonly groundPos: THREE.Vector3;
  readonly targetPos: THREE.Vector3;
  readonly apexPos: THREE.Vector3;
  readonly spireMesh: THREE.Mesh;
  readonly tetherMesh: THREE.Mesh;
}

interface SovereignCoreRuntimeState {
  readonly meta: SovereignCoreMetadata;
  readonly coreTargetId: string;
  centerpiece: RegionalCenterpieceMeta;
  deckY: number;
  sweepRingY: number;
  readonly position: THREE.Vector3;
  hp: number;
  maxHp: number;
  liberated: boolean;
  phase: SovereignCorePhase;
  destroyedPylonCount: number;
  attackState: SovereignSweepState;
  attackCooldown: number;
  telegraphElapsed: number;
  sweepElapsed: number;
  sweepRadius: number;
  sweepHasHitPlayer: boolean;
  shieldFlashTimer: number;
  hitFlashTimer: number;
  readonly group: THREE.Group;
  readonly outerCoreMesh: THREE.Mesh;
  readonly innerHeartMesh: THREE.Mesh;
  readonly shieldMesh: THREE.Mesh;
  readonly sweepRingMesh: THREE.Mesh;
  readonly beaconGroup: THREE.Group;
  readonly beaconSpireMesh: THREE.Mesh;
  readonly beaconBeamMesh: THREE.Mesh;
  readonly pylons: PylonRuntimeState[];
}

interface TargetLookupEntry {
  readonly core: SovereignCoreRuntimeState;
  readonly pylon: PylonRuntimeState | null;
}

function isSovereignCoreId(value: string): value is SovereignCoreId {
  return (
    value === 'halo_sovereign' ||
    value === 'crater_sovereign' ||
    value === 'citadel_sovereign' ||
    value === 'crucible_sovereign'
  );
}

/**
 * Grid Convergence Raid System: manages the 4 Colossal Sovereign Cores anchored to Glow's
 * 4 Regional Centerpieces, their 3 Resonance Shield Pylons + energy tethers, shield-piercing
 * & exposed damage state machines, telegraphed horizontal Sovereign Pulse Sweep attacks,
 * and radiant cyan-gold Liberation Beacon Spires using strictly canonical shaders (0 runtime compiles).
 */
export class SovereignCoreSystem {
  readonly root = new THREE.Group();

  private readonly scene: THREE.Scene;
  private _worldSeed: number;
  private readonly customTerrainSampler?: (x: number, z: number) => number;
  private readonly onCoreSweepHit?: (
    coreId: SovereignCoreId,
    damage: number,
    corePos: THREE.Vector3,
  ) => void;
  private readonly onCoreLiberated?: (event: SovereignCoreLiberatedEvent) => void;
  private readonly onPylonDestroyed?: (event: SovereignPylonDestroyedEvent) => void;

  private readonly surfaceMaterial: THREE.ShaderMaterial;
  private readonly ownsSurfaceMaterial: boolean;
  private readonly ownsRibbonMaterials: boolean;
  private readonly shieldMaterial: THREE.ShaderMaterial;
  private readonly tetherMaterial: THREE.ShaderMaterial;
  private readonly sweepMaterial: THREE.ShaderMaterial;
  private readonly beaconMaterial: THREE.ShaderMaterial;
  private readonly allMaterials: THREE.ShaderMaterial[] = [];

  private readonly outerCoreGeometry: THREE.BufferGeometry;
  private readonly innerHeartGeometry: THREE.BufferGeometry;
  private readonly shieldGeometry: THREE.BufferGeometry;
  private readonly pylonGeometry: THREE.BufferGeometry;
  private readonly tetherGeometry: THREE.BufferGeometry;
  private readonly sweepRingGeometry: THREE.BufferGeometry;
  private readonly beaconSpireGeometry: THREE.BufferGeometry;
  private readonly beaconBeamGeometry: THREE.BufferGeometry;

  private readonly cores: SovereignCoreRuntimeState[] = [];
  private readonly coreById = new Map<SovereignCoreId, SovereignCoreRuntimeState>();
  private readonly targetLookup = new Map<string, TargetLookupEntry>();
  private difficultyId: DifficultyId = DEFAULT_DIFFICULTY;
  private difficultyPreset: DifficultyPreset = getDifficultyPreset(DEFAULT_DIFFICULTY);

  constructor(scene: THREE.Scene, options: SovereignCoreSystemOptions = {}) {
    this.scene = scene;
    this._worldSeed = options.worldSeed ?? 4201;
    this.customTerrainSampler = options.sampleTerrainHeight;
    this.onCoreSweepHit = options.onCoreSweepHit;
    this.onCoreLiberated = options.onCoreLiberated;
    this.onPylonDestroyed = options.onPylonDestroyed;

    const registerMaterial = (mat: THREE.ShaderMaterial): void => {
      options.trackMaterial?.(mat);
      options.onMaterialCreated?.(mat);
    };

    this.ownsSurfaceMaterial = !options.surfaceMaterial;
    this.surfaceMaterial = options.surfaceMaterial ?? createVectorSurfaceMaterial();
    if (this.ownsSurfaceMaterial) {
      registerMaterial(this.surfaceMaterial);
    }
    this.allMaterials.push(this.surfaceMaterial);

    if (options.ribbonMaterial) {
      this.ownsRibbonMaterials = false;
      this.shieldMaterial = options.ribbonMaterial;
      this.tetherMaterial = options.ribbonMaterial;
      this.sweepMaterial = options.ribbonMaterial;
      this.beaconMaterial = options.ribbonMaterial;
      this.allMaterials.push(options.ribbonMaterial);
    } else {
      this.ownsRibbonMaterials = true;
      this.shieldMaterial = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0xff3ea5,
        coreColor: 0xffd86b,
        intensity: 2.35,
        opacity: 0.72,
        pulseSpeed: 2.2,
        tailFade: 0.0,
        additive: true,
      });
      this.tetherMaterial = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0xffc83d,
        coreColor: 0xff40aa,
        intensity: 2.6,
        opacity: 0.86,
        pulseSpeed: 3.6,
        tailFade: 0.0,
        additive: true,
      });
      this.sweepMaterial = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0xff2244,
        coreColor: 0xffb347,
        intensity: 3.1,
        opacity: 0.9,
        pulseSpeed: 5.0,
        tailFade: 0.0,
        additive: true,
      });
      this.beaconMaterial = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0x2cf6ff,
        coreColor: 0xffdc64,
        intensity: 2.45,
        opacity: 0.78,
        pulseSpeed: 1.6,
        tailFade: 0.85,
        additive: true,
      });
      for (const mat of [
        this.shieldMaterial,
        this.tetherMaterial,
        this.sweepMaterial,
        this.beaconMaterial,
      ]) {
        registerMaterial(mat);
        this.allMaterials.push(mat);
      }
    }

    const surfaceGeoms = buildSovereignSurfaceGeometries();
    this.outerCoreGeometry = surfaceGeoms.outerCore;
    this.innerHeartGeometry = surfaceGeoms.innerHeart;
    this.pylonGeometry = surfaceGeoms.pylon;
    this.beaconSpireGeometry = surfaceGeoms.beaconSpire;
    this.shieldGeometry = buildHexShieldCageGeometry(8.9);
    this.tetherGeometry = buildUnitTetherBeamGeometry(0.45);
    this.sweepRingGeometry = buildUnitSweepRingGeometry(36);
    this.beaconBeamGeometry = buildLiberatedSkyBeamGeometry(96, 1.65);

    this.root.name = 'SovereignCoreRaidSystem';
    this.scene.add(this.root);

    const resolved = resolveSovereignCenterpieces(this._worldSeed);
    for (const coreId of ALL_SOVEREIGN_CORE_IDS) {
      const state = this.createCoreRuntime(SOVEREIGN_CORE_METADATA[coreId], resolved[coreId]);
      this.cores.push(state);
      this.coreById.set(coreId, state);
      this.targetLookup.set(state.coreTargetId, { core: state, pylon: null });
      for (const pylon of state.pylons) {
        this.targetLookup.set(pylon.id, { core: state, pylon });
      }
    }

    this.positionAllCores(resolved);
  }

  get worldSeed(): number {
    return this._worldSeed;
  }

  /** Toggles visibility of all 3D Sovereign Core shrines/beams (suppressed inside competitive arenas). */
  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /** Returns the active 5-tier difficulty ID applied to Sovereign Core raid encounters. */
  getDifficulty(): DifficultyId {
    return this.difficultyId;
  }

  /**
   * Switches Sovereign Core raid difficulty live, rescaling non-liberated Core & Pylon max HP
   * while preserving current HP ratios and proportional sweep cadence.
   */
  setDifficulty(id: DifficultyId): void {
    const nextId = sanitizeDifficultyId(id);
    if (nextId === this.difficultyId) return;
    const prevSweepSpeed = this.difficultyPreset.sovereignSweepSpeedMultiplier;
    this.difficultyId = nextId;
    this.difficultyPreset = getDifficultyPreset(nextId);

    const nextCoreMaxHp = this.getScaledCoreMaxHp();
    const nextPylonMaxHp = this.getScaledPylonMaxHp();

    for (const core of this.cores) {
      if (!core.liberated) {
        const coreRatio = core.maxHp > 0 ? core.hp / core.maxHp : 1;
        core.maxHp = nextCoreMaxHp;
        core.hp =
          core.hp <= 0
            ? 0
            : Math.max(1, Math.min(nextCoreMaxHp, Math.round(nextCoreMaxHp * coreRatio)));

        const scaledInterval = this.getScaledSweepInterval(core.phase);
        if (core.attackState === 'idle') {
          const ratio = prevSweepSpeed / this.difficultyPreset.sovereignSweepSpeedMultiplier;
          core.attackCooldown = Math.max(0, Math.min(scaledInterval, core.attackCooldown * ratio));
        }
      } else {
        core.maxHp = nextCoreMaxHp;
      }

      for (const pylon of core.pylons) {
        if (!core.liberated && !pylon.destroyed) {
          const pylonRatio = pylon.maxHp > 0 ? pylon.hp / pylon.maxHp : 1;
          pylon.maxHp = nextPylonMaxHp;
          pylon.hp =
            pylon.hp <= 0
              ? 0
              : Math.max(1, Math.min(nextPylonMaxHp, Math.round(nextPylonMaxHp * pylonRatio)));
        } else {
          pylon.maxHp = nextPylonMaxHp;
        }
      }
    }
  }

  private getScaledCoreMaxHp(): number {
    return scaleDifficultyInt(SOVEREIGN_CORE_MAX_HP, this.difficultyPreset.sovereignHpMultiplier, 60);
  }

  private getScaledPylonMaxHp(): number {
    return scaleDifficultyInt(SOVEREIGN_PYLON_MAX_HP, this.difficultyPreset.sovereignHpMultiplier, 15);
  }

  private getScaledSweepInterval(phase: SovereignCorePhase): number {
    const base =
      phase === 'exposed'
        ? SOVEREIGN_SWEEP_INTERVAL_EXPOSED_SEC
        : SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC;
    return base / this.difficultyPreset.sovereignSweepSpeedMultiplier;
  }

  private getScaledSweepDamage(): number {
    return scaleDifficultyInt(
      SOVEREIGN_SWEEP_DAMAGE,
      this.difficultyPreset.incomingDamageMultiplier,
      4,
    );
  }

  /** Returns all canonical ShaderMaterials referenced by this system (strictly 2 canonical shaders). */
  getMaterials(): readonly THREE.ShaderMaterial[] {
    return this.allMaterials;
  }

  private sampleHeight(x: number, z: number): number {
    if (this.customTerrainSampler) {
      const h = this.customTerrainSampler(x, z);
      return Number.isFinite(h) ? h : 0;
    }
    return evalBaseTerrainHeight(x, z, this._worldSeed);
  }

  private computeCenterpieceDeckY(meta: RegionalCenterpieceMeta): number {
    const cx = meta.center[0];
    const cz = meta.center[2];
    const centerH = this.sampleHeight(cx, cz);
    if (meta.kind === 'tilted_halo_ring') {
      return centerH;
    }
    const r = Math.max(12, meta.radius * 0.72);
    let maxH = centerH;
    const offsets: ReadonlyArray<readonly [number, number]> = [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i]!;
      const h = this.sampleHeight(cx + ox, cz + oz);
      if (h > maxH) maxH = h;
    }
    return maxH + 0.45;
  }

  private createCoreRuntime(
    meta: SovereignCoreMetadata,
    centerpiece: RegionalCenterpieceMeta,
  ): SovereignCoreRuntimeState {
    const group = new THREE.Group();
    group.name = `SovereignCore_${meta.coreId}`;
    this.root.add(group);

    const outerCoreMesh = new THREE.Mesh(this.outerCoreGeometry, this.surfaceMaterial);
    outerCoreMesh.name = `SovereignOuterCore_${meta.coreId}`;
    group.add(outerCoreMesh);

    const innerHeartMesh = new THREE.Mesh(this.innerHeartGeometry, this.surfaceMaterial);
    innerHeartMesh.name = `SovereignInnerHeart_${meta.coreId}`;
    group.add(innerHeartMesh);

    const shieldMesh = new THREE.Mesh(this.shieldGeometry, this.shieldMaterial);
    shieldMesh.name = `SovereignShieldShell_${meta.coreId}`;
    group.add(shieldMesh);

    const sweepRingMesh = new THREE.Mesh(this.sweepRingGeometry, this.sweepMaterial);
    sweepRingMesh.name = `SovereignSweepRing_${meta.coreId}`;
    sweepRingMesh.visible = false;
    sweepRingMesh.frustumCulled = false;
    group.add(sweepRingMesh);

    const beaconGroup = new THREE.Group();
    beaconGroup.name = `SovereignLiberatedBeacon_${meta.coreId}`;
    beaconGroup.visible = false;
    group.add(beaconGroup);

    const beaconSpireMesh = new THREE.Mesh(this.beaconSpireGeometry, this.surfaceMaterial);
    beaconSpireMesh.name = `SovereignBeaconSpire_${meta.coreId}`;
    beaconGroup.add(beaconSpireMesh);

    const beaconBeamMesh = new THREE.Mesh(this.beaconBeamGeometry, this.beaconMaterial);
    beaconBeamMesh.name = `SovereignBeaconBeam_${meta.coreId}`;
    beaconBeamMesh.position.y = 14.0;
    beaconBeamMesh.frustumCulled = false;
    beaconGroup.add(beaconBeamMesh);

    const scaledCoreMaxHp = this.getScaledCoreMaxHp();
    const scaledPylonMaxHp = this.getScaledPylonMaxHp();

    const pylons: PylonRuntimeState[] = [];
    for (let i = 0; i < SOVEREIGN_PYLON_COUNT; i++) {
      const spireMesh = new THREE.Mesh(this.pylonGeometry, this.surfaceMaterial);
      spireMesh.name = `SovereignPylon_${meta.coreId}_${i}`;
      group.add(spireMesh);

      const tetherMesh = new THREE.Mesh(this.tetherGeometry, this.tetherMaterial);
      tetherMesh.name = `SovereignTether_${meta.coreId}_${i}`;
      tetherMesh.frustumCulled = false;
      group.add(tetherMesh);

      pylons.push({
        id: `${meta.coreId}:pylon:${i}`,
        index: i,
        hp: scaledPylonMaxHp,
        maxHp: scaledPylonMaxHp,
        destroyed: false,
        groundPos: new THREE.Vector3(),
        targetPos: new THREE.Vector3(),
        apexPos: new THREE.Vector3(),
        spireMesh,
        tetherMesh,
      });
    }

    return {
      meta,
      coreTargetId: `${meta.coreId}:core`,
      centerpiece,
      deckY: 0,
      sweepRingY: SWEEP_RING_DECK_OFFSET,
      position: new THREE.Vector3(),
      hp: scaledCoreMaxHp,
      maxHp: scaledCoreMaxHp,
      liberated: false,
      phase: 'shielded',
      destroyedPylonCount: 0,
      attackState: 'idle',
      attackCooldown: this.getScaledSweepInterval('shielded'),
      telegraphElapsed: 0,
      sweepElapsed: 0,
      sweepRadius: 0,
      sweepHasHitPlayer: false,
      shieldFlashTimer: 0,
      hitFlashTimer: 0,
      group,
      outerCoreMesh,
      innerHeartMesh,
      shieldMesh,
      sweepRingMesh,
      beaconGroup,
      beaconSpireMesh,
      beaconBeamMesh,
      pylons,
    };
  }

  private positionAllCores(
    resolved: Readonly<Record<SovereignCoreId, RegionalCenterpieceMeta>>,
  ): void {
    for (const core of this.cores) {
      const cp = resolved[core.meta.coreId];
      core.centerpiece = cp;
      const cx = cp.center[0];
      const cz = cp.center[2];
      const deckY = this.computeCenterpieceDeckY(cp);
      const coreY = deckY + core.meta.coreElevation;

      core.deckY = deckY;
      core.sweepRingY = deckY + SWEEP_RING_DECK_OFFSET;
      core.position.set(cx, coreY, cz);

      core.outerCoreMesh.position.copy(core.position);
      core.innerHeartMesh.position.copy(core.position);
      core.shieldMesh.position.copy(core.position);
      core.sweepRingMesh.position.set(cx, core.sweepRingY, cz);
      core.beaconGroup.position.set(cx, deckY, cz);

      const baseAngle = cp.yaw + core.meta.pylonPhaseOffset;
      for (const pylon of core.pylons) {
        const angle = baseAngle + (pylon.index * Math.PI * 2) / SOVEREIGN_PYLON_COUNT;
        const px = cx + Math.cos(angle) * SOVEREIGN_PYLON_RADIUS;
        const pz = cz + Math.sin(angle) * SOVEREIGN_PYLON_RADIUS;
        const groundY = Math.max(this.sampleHeight(px, pz), deckY - 6.0);

        pylon.groundPos.set(px, groundY, pz);
        pylon.targetPos.set(px, groundY + PYLON_TARGET_HEIGHT_OFFSET, pz);
        pylon.apexPos.set(px, groundY + PYLON_APEX_HEIGHT_OFFSET, pz);

        pylon.spireMesh.position.copy(pylon.groundPos);
        pylon.spireMesh.rotation.y = -angle;

        pylon.tetherMesh.position.copy(pylon.apexPos);
        pylon.tetherMesh.lookAt(core.position);
        const span = Math.max(0.5, pylon.apexPos.distanceTo(core.position));
        pylon.tetherMesh.scale.set(1, 1, span);
      }
    }
  }

  private syncCoreVisuals(core: SovereignCoreRuntimeState): void {
    const aliveCore = !core.liberated;
    const activePylons = this.countActivePylons(core);

    core.outerCoreMesh.visible = aliveCore;
    core.innerHeartMesh.visible = aliveCore;
    core.shieldMesh.visible = aliveCore && activePylons > 0;
    core.beaconGroup.visible = core.liberated;

    if (core.liberated) {
      core.sweepRingMesh.visible = false;
    }

    for (const pylon of core.pylons) {
      const livePylon = aliveCore && !pylon.destroyed;
      pylon.spireMesh.visible = livePylon;
      pylon.tetherMesh.visible = livePylon;
    }
  }

  private countActivePylons(core: SovereignCoreRuntimeState): number {
    let count = 0;
    for (const pylon of core.pylons) {
      if (!pylon.destroyed) count++;
    }
    return count;
  }

  private stepCoreAttack(
    core: SovereignCoreRuntimeState,
    stepDt: number,
    playerPos: THREE.Vector3,
    allowAttacks: boolean,
  ): void {
    if (core.liberated) {
      core.attackState = 'idle';
      core.sweepRadius = 0;
      core.sweepRingMesh.visible = false;
      return;
    }

    if (!allowAttacks) {
      core.sweepRingMesh.visible = false;
      return;
    }

    const distToCore = playerPos.distanceTo(core.position);
    const interval = this.getScaledSweepInterval(core.phase);

    if (core.attackState === 'idle') {
      core.sweepRingMesh.visible = false;
      core.sweepRadius = 0;
      if (distToCore <= SOVEREIGN_RAID_ATTACK_RANGE) {
        core.attackCooldown -= stepDt;
        if (core.attackCooldown <= 0) {
          const overflow = -core.attackCooldown;
          core.attackCooldown = 0;
          core.attackState = 'telegraph';
          core.telegraphElapsed = overflow;
        }
      } else if (core.attackCooldown < interval) {
        core.attackCooldown = Math.min(interval, core.attackCooldown + stepDt);
      }
    }

    if (core.attackState === 'telegraph') {
      core.telegraphElapsed += stepDt;
      const tNorm = Math.min(1, core.telegraphElapsed / SOVEREIGN_SWEEP_TELEGRAPH_SEC);
      const telegraphRadius = 6.0 + tNorm * 12.0;
      core.sweepRingMesh.visible = true;
      core.sweepRingMesh.scale.set(telegraphRadius, 0.55 + tNorm * 0.65, telegraphRadius);

      if (core.telegraphElapsed >= SOVEREIGN_SWEEP_TELEGRAPH_SEC) {
        const overflow = core.telegraphElapsed - SOVEREIGN_SWEEP_TELEGRAPH_SEC;
        core.attackState = 'sweeping';
        core.telegraphElapsed = 0;
        core.sweepElapsed = 0;
        core.sweepRadius = SOVEREIGN_SWEEP_MIN_RADIUS;
        core.sweepHasHitPlayer = false;
        if (overflow > 0) {
          this.advanceSweepWave(core, overflow, playerPos, interval);
        }
      }
      return;
    }

    if (core.attackState === 'sweeping') {
      this.advanceSweepWave(core, stepDt, playerPos, interval);
    }
  }

  private advanceSweepWave(
    core: SovereignCoreRuntimeState,
    dt: number,
    playerPos: THREE.Vector3,
    nextInterval: number,
  ): void {
    const prevRadius = core.sweepRadius;
    core.sweepElapsed += dt;
    const progress = Math.min(1, core.sweepElapsed / SOVEREIGN_SWEEP_DURATION_SEC);
    const currRadius =
      SOVEREIGN_SWEEP_MIN_RADIUS +
      (SOVEREIGN_SWEEP_MAX_RADIUS - SOVEREIGN_SWEEP_MIN_RADIUS) * progress;
    core.sweepRadius = currRadius;

    core.sweepRingMesh.visible = true;
    const waveHeightScale = 1.15 - progress * 0.35;
    core.sweepRingMesh.scale.set(currRadius, waveHeightScale, currRadius);

    if (!core.sweepHasHitPlayer) {
      const horizDist = Math.hypot(
        playerPos.x - core.position.x,
        playerPos.z - core.position.z,
      );
      const vertDelta = Math.abs(playerPos.y - core.sweepRingY);
      if (
        vertDelta <= SOVEREIGN_SWEEP_BAND_HALF_HEIGHT &&
        horizDist <= SOVEREIGN_SWEEP_MAX_RADIUS &&
        horizDist >= Math.max(0, prevRadius - SWEEP_RING_HALF_THICKNESS) &&
        horizDist <= currRadius + SWEEP_RING_HALF_THICKNESS
      ) {
        core.sweepHasHitPlayer = true;
        this.onCoreSweepHit?.(core.meta.coreId, this.getScaledSweepDamage(), core.position.clone());
      }
    }

    if (core.sweepElapsed >= SOVEREIGN_SWEEP_DURATION_SEC) {
      core.attackState = 'idle';
      core.sweepElapsed = 0;
      core.sweepRadius = 0;
      core.sweepHasHitPlayer = false;
      core.attackCooldown = nextInterval;
      core.sweepRingMesh.visible = false;
    }
  }

  /** Repositions all 4 Sovereign Cores & their Shield Pylons cleanly to the new seed's centerpieces. */
  setSeed(seed: number): void {
    this._worldSeed = seed;
    const resolved = resolveSovereignCenterpieces(seed);
    this.positionAllCores(resolved);
    for (const core of this.cores) {
      this.syncCoreVisuals(core);
    }
  }

  /**
   * Advances animations and telegraphed Sovereign Pulse Sweep attacks across all 4 cores.
   * Returns the active raid boss-bar snapshot when within 170m of a non-liberated core, else null.
   */
  update(
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    allowAttacks = true,
  ): SovereignRaidHudSnapshot | null {
    const clampedDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 20.0) : 0;
    const timeSec = Number.isFinite(elapsedSec) ? elapsedSec : 0;

    // Sub-step large test/frame deltas into <= 0.05s slices for exact telegraph/sweep transitions
    const maxSlice = 0.05;
    let remaining = clampedDt;
    while (remaining > 1e-6) {
      const slice = Math.min(remaining, maxSlice);
      remaining -= slice;
      for (const core of this.cores) {
        if (core.shieldFlashTimer > 0) core.shieldFlashTimer = Math.max(0, core.shieldFlashTimer - slice);
        if (core.hitFlashTimer > 0) core.hitFlashTimer = Math.max(0, core.hitFlashTimer - slice);
        this.stepCoreAttack(core, slice, playerPos, allowAttacks);
      }
    }

    let closestCore: SovereignCoreRuntimeState | null = null;
    let closestDist = Infinity;

    for (const core of this.cores) {
      const bob = Math.sin(timeSec * 1.45 + core.meta.pylonPhaseOffset) * 0.95;
      const hitPulse = 1 + core.hitFlashTimer * 0.55;

      if (!core.liberated) {
        const spinMul = core.phase === 'exposed' ? 1.85 : 1.0;
        core.outerCoreMesh.position.y = core.position.y + bob;
        core.outerCoreMesh.rotation.y = timeSec * 0.55 * spinMul;
        core.outerCoreMesh.rotation.x = Math.sin(timeSec * 0.4) * 0.16;
        core.outerCoreMesh.scale.setScalar(hitPulse);

        core.innerHeartMesh.position.y = core.position.y + bob;
        core.innerHeartMesh.rotation.y = -timeSec * 1.15 * spinMul;
        core.innerHeartMesh.rotation.z = Math.cos(timeSec * 0.65) * 0.22;
        core.innerHeartMesh.scale.setScalar(hitPulse);

        const shieldPulse = 1 + core.shieldFlashTimer * 0.45 + Math.sin(timeSec * 2.6) * 0.025;
        core.shieldMesh.position.y = core.position.y + bob;
        core.shieldMesh.rotation.y = -timeSec * 0.32;
        core.shieldMesh.scale.setScalar(shieldPulse);

        for (const pylon of core.pylons) {
          if (pylon.destroyed) continue;
          pylon.spireMesh.rotation.y = timeSec * 0.75 + pylon.index * 2.094;
        }

        const dist = playerPos.distanceTo(core.position);
        if (dist <= SOVEREIGN_HUD_RANGE && dist < closestDist) {
          closestDist = dist;
          closestCore = core;
        }
      } else {
        core.beaconSpireMesh.rotation.y = timeSec * 0.35;
        core.beaconBeamMesh.rotation.y = -timeSec * 0.45;
      }
    }

    if (!closestCore) return null;

    const progress = this.getCampaignProgress();
    const activePylons = this.countActivePylons(closestCore);
    const telegraphProgress =
      closestCore.attackState === 'telegraph'
        ? Math.min(1, closestCore.telegraphElapsed / SOVEREIGN_SWEEP_TELEGRAPH_SEC)
        : 0;

    return {
      coreId: closestCore.meta.coreId,
      name: closestCore.meta.name,
      regionName: closestCore.meta.regionName,
      centerpieceName: closestCore.meta.centerpieceName,
      tacticalHint: closestCore.meta.tacticalHint,
      phase: closestCore.phase,
      hp: closestCore.hp,
      maxHp: closestCore.maxHp,
      hpRatio: closestCore.maxHp > 0 ? closestCore.hp / closestCore.maxHp : 0,
      activePylons,
      totalPylons: SOVEREIGN_PYLON_COUNT,
      distance: closestDist,
      accentCss: closestCore.meta.accentCss,
      sweepState: closestCore.attackState,
      telegraphProgress,
      sweepRadius: closestCore.sweepRadius,
      liberatedCount: progress.liberatedCount,
      totalCores: progress.totalCores,
    };
  }

  /**
   * Lists live Sovereign Core and Resonance Shield Pylon targets for player Bolts, Beam Cutter,
   * Shatter Salvo, Seismic Cannon, and Target Lock-On.
   */
  getInteractableTargets(
    maxRangeFromPos?: THREE.Vector3,
    range?: number,
  ): SovereignTargetDescriptor[] {
    const out: SovereignTargetDescriptor[] = [];
    const effectiveRange = range ?? (maxRangeFromPos ? 240 : Infinity);
    const rangeSq = Number.isFinite(effectiveRange) ? effectiveRange * effectiveRange : Infinity;

    for (const core of this.cores) {
      if (core.liberated) continue;
      const activePylons = this.countActivePylons(core);

      if (!maxRangeFromPos || core.position.distanceToSquared(maxRangeFromPos) <= rangeSq) {
        out.push({
          id: core.coreTargetId,
          coreId: core.meta.coreId,
          targetKind: 'core',
          pylonIndex: null,
          label: core.meta.name,
          accentColor: core.meta.accentCss,
          position: core.position.clone(),
          hitRadius: SOVEREIGN_CORE_HIT_RADIUS,
          hp: core.hp,
          maxHp: core.maxHp,
          shielded: activePylons > 0,
          hostile: true,
        });
      }

      for (const pylon of core.pylons) {
        if (pylon.destroyed) continue;
        if (!maxRangeFromPos || pylon.targetPos.distanceToSquared(maxRangeFromPos) <= rangeSq) {
          out.push({
            id: pylon.id,
            coreId: core.meta.coreId,
            targetKind: 'pylon',
            pylonIndex: pylon.index,
            label: `SHIELD PYLON ${pylon.index + 1}`,
            accentColor: '#ffd25a',
            position: pylon.targetPos.clone(),
            hitRadius: SOVEREIGN_PYLON_HIT_RADIUS,
            hp: pylon.hp,
            maxHp: pylon.maxHp,
            shielded: false,
            hostile: true,
          });
        }
      }
    }

    return out;
  }

  /** Applies weapon damage to a Sovereign Core (`<coreId>:core`) or Shield Pylon (`<coreId>:pylon:0..2`). */
  damageTarget(
    targetId: string,
    amount: number,
    options?: SovereignDamageOptions,
  ): SovereignDamageResult {
    const progressBefore = this.getCampaignProgress();
    const miss: SovereignDamageResult = {
      hit: false,
      coreId: null,
      targetId,
      targetKind: null,
      damageApplied: 0,
      hp: 0,
      maxHp: 0,
      phase: null,
      shieldDeflected: false,
      shieldPierced: false,
      pylonDestroyed: false,
      remainingPylons: 0,
      spawnDefenderRole: null,
      defenderSpawnPos: null,
      coreLiberated: false,
      quantaReward: 0,
      liberatedCount: progressBefore.liberatedCount,
      totalCores: progressBefore.totalCores,
      allLiberated: progressBefore.allLiberated,
    };

    if (!Number.isFinite(amount) || amount <= 0) {
      return miss;
    }

    const entry = this.targetLookup.get(targetId);
    if (!entry) return miss;

    const { core, pylon } = entry;
    if (core.liberated) return miss;

    // Case 1: Hitting a Resonance Shield Pylon
    if (pylon) {
      if (pylon.destroyed) return miss;
      const applied = Math.min(pylon.hp, amount);
      pylon.hp = Math.max(0, pylon.hp - amount);

      let pylonDestroyed = false;
      let spawnDefenderRole: SovereignDefenderRole | null = null;
      let defenderSpawnPos: THREE.Vector3 | null = null;
      let quantaReward = 0;

      if (pylon.hp <= 0) {
        pylon.destroyed = true;
        pylonDestroyed = true;
        const orderIndex = Math.min(
          DEFENDER_ESCALATION_ORDER.length - 1,
          core.destroyedPylonCount,
        );
        core.destroyedPylonCount++;
        spawnDefenderRole = DEFENDER_ESCALATION_ORDER[orderIndex]!;
        defenderSpawnPos = pylon.targetPos.clone();
        quantaReward = SOVEREIGN_PYLON_QUANTA_REWARD;
      }

      const remainingPylons = this.countActivePylons(core);
      const becameExposed = remainingPylons === 0 && core.phase !== 'exposed';
      if (becameExposed) {
        core.phase = 'exposed';
        core.attackCooldown = Math.min(core.attackCooldown, this.getScaledSweepInterval('exposed'));
      }

      this.syncCoreVisuals(core);

      if (pylonDestroyed && spawnDefenderRole && defenderSpawnPos) {
        this.onPylonDestroyed?.({
          coreId: core.meta.coreId,
          pylonId: pylon.id,
          pylonIndex: pylon.index,
          remainingPylons,
          quantaReward,
          spawnDefenderRole,
          position: defenderSpawnPos.clone(),
          coreExposed: becameExposed,
        });
      }

      const prog = this.getCampaignProgress();
      return {
        hit: true,
        coreId: core.meta.coreId,
        targetId,
        targetKind: 'pylon',
        damageApplied: applied,
        hp: pylon.hp,
        maxHp: pylon.maxHp,
        phase: core.phase,
        shieldDeflected: false,
        shieldPierced: false,
        pylonDestroyed,
        remainingPylons,
        spawnDefenderRole,
        defenderSpawnPos,
        coreLiberated: false,
        quantaReward,
        liberatedCount: prog.liberatedCount,
        totalCores: prog.totalCores,
        allLiberated: prog.allLiberated,
      };
    }

    // Case 2: Hitting the Central Sovereign Core
    const activePylons = this.countActivePylons(core);
    const shieldPiercing = options?.shieldPiercing === true;

    if (activePylons > 0 && !shieldPiercing) {
      core.shieldFlashTimer = 0.25;
      return {
        hit: true,
        coreId: core.meta.coreId,
        targetId,
        targetKind: 'core',
        damageApplied: 0,
        hp: core.hp,
        maxHp: core.maxHp,
        phase: core.phase,
        shieldDeflected: true,
        shieldPierced: false,
        pylonDestroyed: false,
        remainingPylons: activePylons,
        spawnDefenderRole: null,
        defenderSpawnPos: null,
        coreLiberated: false,
        quantaReward: 0,
        liberatedCount: progressBefore.liberatedCount,
        totalCores: progressBefore.totalCores,
        allLiberated: progressBefore.allLiberated,
      };
    }

    const shieldPierced = activePylons > 0 && shieldPiercing;
    const effectiveDamage = shieldPierced
      ? amount * SOVEREIGN_SHIELD_PIERCE_MULTIPLIER
      : amount;
    core.hp = Math.max(0, core.hp - effectiveDamage);
    core.hitFlashTimer = 0.2;

    let coreLiberated = false;
    let quantaReward = 0;
    if (core.hp <= 0) {
      core.liberated = true;
      core.phase = 'liberated';
      core.attackState = 'idle';
      core.sweepRadius = 0;
      core.sweepHasHitPlayer = false;
      for (const p of core.pylons) {
        p.destroyed = true;
        p.hp = 0;
      }
      coreLiberated = true;
      quantaReward = SOVEREIGN_CORE_QUANTA_REWARD;
      this.syncCoreVisuals(core);
    }

    const progressAfter = this.getCampaignProgress();
    if (coreLiberated) {
      this.onCoreLiberated?.({
        coreId: core.meta.coreId,
        name: core.meta.name,
        liberatedCount: progressAfter.liberatedCount,
        totalCores: progressAfter.totalCores,
        allLiberated: progressAfter.allLiberated,
        quantaReward,
        position: core.position.clone(),
      });
    }

    return {
      hit: true,
      coreId: core.meta.coreId,
      targetId,
      targetKind: 'core',
      damageApplied: effectiveDamage,
      hp: core.hp,
      maxHp: core.maxHp,
      phase: core.phase,
      shieldDeflected: false,
      shieldPierced,
      pylonDestroyed: false,
      remainingPylons: this.countActivePylons(core),
      spawnDefenderRole: null,
      defenderSpawnPos: null,
      coreLiberated,
      quantaReward,
      liberatedCount: progressAfter.liberatedCount,
      totalCores: progressAfter.totalCores,
      allLiberated: progressAfter.allLiberated,
    };
  }

  /** Summarizes Grid Convergence campaign progress across the 4 Sovereign Cores. */
  getCampaignProgress(): SovereignCampaignProgress {
    const liberatedIds: SovereignCoreId[] = [];
    for (const core of this.cores) {
      if (core.liberated) liberatedIds.push(core.meta.coreId);
    }
    return {
      liberatedIds,
      liberatedCount: liberatedIds.length,
      totalCores: SOVEREIGN_TOTAL_CORES,
      allLiberated: liberatedIds.length === SOVEREIGN_TOTAL_CORES,
    };
  }

  private buildCoreMapSnapshot(core: SovereignCoreRuntimeState): SovereignCoreMapSnapshot {
    return {
      coreId: core.meta.coreId,
      name: core.meta.name,
      regionName: core.meta.regionName,
      centerpieceName: core.meta.centerpieceName,
      centerpieceKind: core.meta.centerpieceKind,
      biomeId: core.meta.biomeId,
      tacticalHint: core.meta.tacticalHint,
      sx: core.centerpiece.sx,
      sz: core.centerpiece.sz,
      x: core.position.x,
      y: core.position.y,
      z: core.position.z,
      deckY: core.deckY,
      sweepRingY: core.sweepRingY,
      phase: core.phase,
      hp: core.hp,
      maxHp: core.maxHp,
      activePylons: this.countActivePylons(core),
      totalPylons: SOVEREIGN_PYLON_COUNT,
      liberated: core.liberated,
      accentCss: core.meta.accentCss,
      accentHex: core.meta.accentHex,
      pylons: core.pylons.map((p) => ({
        id: p.id,
        index: p.index,
        x: p.targetPos.x,
        y: p.targetPos.y,
        z: p.targetPos.z,
        hp: p.hp,
        maxHp: p.maxHp,
        destroyed: p.destroyed,
      })),
    };
  }

  /** Returns map & HUD POI snapshots for all 4 Sovereign Cores. */
  getCoreSnapshots(): SovereignCoreMapSnapshot[] {
    return this.cores.map((core) => this.buildCoreMapSnapshot(core));
  }

  /** Returns the map & state snapshot for a single Sovereign Core by ID. */
  getCoreSnapshot(coreId: SovereignCoreId): SovereignCoreMapSnapshot {
    const core = this.coreById.get(coreId);
    if (!core) {
      throw new Error(`Unknown SovereignCoreId: ${coreId}`);
    }
    return this.buildCoreMapSnapshot(core);
  }

  /** Exports liberated core IDs for save-game serialization. */
  exportLiberatedCoreIds(): SovereignCoreId[] {
    return this.getCampaignProgress().liberatedIds;
  }

  /** Restores exact liberated core state from a saved ID list. */
  restoreLiberatedCoreIds(ids: readonly string[]): void {
    const liberatedSet = new Set<SovereignCoreId>();
    for (const raw of ids) {
      if (isSovereignCoreId(raw)) {
        liberatedSet.add(raw);
      }
    }

    const scaledCoreMaxHp = this.getScaledCoreMaxHp();
    const scaledPylonMaxHp = this.getScaledPylonMaxHp();
    const scaledShieldedInterval = this.getScaledSweepInterval('shielded');

    for (const core of this.cores) {
      const isLiberated = liberatedSet.has(core.meta.coreId);
      core.liberated = isLiberated;
      core.phase = isLiberated ? 'liberated' : 'shielded';
      core.maxHp = scaledCoreMaxHp;
      core.hp = isLiberated ? 0 : scaledCoreMaxHp;
      core.destroyedPylonCount = isLiberated ? SOVEREIGN_PYLON_COUNT : 0;
      core.attackState = 'idle';
      core.attackCooldown = scaledShieldedInterval;
      core.telegraphElapsed = 0;
      core.sweepElapsed = 0;
      core.sweepRadius = 0;
      core.sweepHasHitPlayer = false;
      core.shieldFlashTimer = 0;
      core.hitFlashTimer = 0;
      for (const pylon of core.pylons) {
        pylon.destroyed = isLiberated;
        pylon.maxHp = scaledPylonMaxHp;
        pylon.hp = isLiberated ? 0 : scaledPylonMaxHp;
      }
      this.syncCoreVisuals(core);
    }
  }

  /** Resets all 4 Sovereign Cores back to fresh shielded raid encounters. */
  reset(): void {
    this.restoreLiberatedCoreIds([]);
  }

  /** Removes all Sovereign Core meshes from the scene and disposes owned GPU resources. */
  dispose(): void {
    this.scene.remove(this.root);
    this.outerCoreGeometry.dispose();
    this.innerHeartGeometry.dispose();
    this.shieldGeometry.dispose();
    this.pylonGeometry.dispose();
    this.tetherGeometry.dispose();
    this.sweepRingGeometry.dispose();
    this.beaconSpireGeometry.dispose();
    this.beaconBeamGeometry.dispose();

    if (this.ownsSurfaceMaterial) {
      this.surfaceMaterial.dispose();
    }
    if (this.ownsRibbonMaterials) {
      this.shieldMaterial.dispose();
      this.tetherMaterial.dispose();
      this.sweepMaterial.dispose();
      this.beaconMaterial.dispose();
    }
  }
}
