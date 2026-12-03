import * as THREE from 'three';
import {
  buildFactionStructureGeometry,
  buildRelayGateGeometry,
  getFactionBlueprintSpec,
} from '../actors/actorGeometry.ts';
import {
  SectorDeltaLog,
  type BuiltStructureRecord,
  type GraftedAdditionRecord,
} from '../destruction/sectorDelta.ts';
import {
  FACTION_DEFINITIONS,
  biomeToOwnerFaction,
  type FactionId,
  type FactionStructureBlueprintId,
} from '../factions/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  type Vec3,
} from '../geometry/index.ts';
import {
  createCircuitAbyssMaterial,
  createRibbonEffectMaterial,
  createVectorSurfaceMaterial,
  type BiomeAtmosphereParams,
} from '../render/index.ts';
import {
  blendBiomeAtmosphere,
  getDominantBiome,
  sampleBiomeWeights,
} from './biomeField.ts';
import {
  GRAFT_KIND_LABELS,
  MAX_GRAFTS_PER_HOST,
  buildBorderCheckpointGeometry,
  buildBorderPylonGeometry,
  buildCrossFactionGraftPart,
  buildFactionLandmarkGeometry,
  buildNeutralNexusHubGeometry,
  computeGraftAttachment,
  emitSectorMegacityLinks,
  emitSectorMegastructure,
  emitSectorMountainTunnels,
  emitSectorRegionalCenterpiece,
  formatMegastructureLabel,
  isPointInCenterpiece,
  isPointInMountainTunnel,
  recolorGeometryGlowForFaction,
  type GrandPlanTarget,
  type MegastructureMeta,
  type MountainTunnelSpec,
  type RegionalCenterpieceMeta,
  type StageAdvanceResult,
} from './architecture/index.ts';
import {
  GRID_PERIMETER_BARRIER_EXTENT,
  classifyGridZone,
  getBorderCheckpoints,
  getBorderPerimeterPylons,
} from './gridGeography.ts';
import { evaluateDistrictZone, type DistrictZoneKind } from './districtZoning.ts';
import {
  emitElasticBumpers,
  emitMirrorMonoliths,
  emitSectorRelayGate,
} from './biomes/biomeHelpers.ts';
import { getBiomeGenerator } from './biomes/registry.ts';
import {
  FORM_REWARD_META,
  buildRelicShrineCrystalGeometry,
  buildRelicShrineHaloGeometry,
  buildRelicShrinePlinthGeometry,
  emitSectorBlueprintVault,
  emitSectorRelicShrine,
} from './formUnlockSites.ts';
import {
  buildSectorHighwayGeometry,
  getHighwayClearance,
  sampleHighwayAt,
} from './highwayNetwork.ts';
import {
  DEFAULT_CEILING_SEARCH_HEIGHT,
  DEFAULT_PLAYER_HEIGHT,
  DEFAULT_STEP_UP_CLEARANCE,
  MeshWallCollider,
  WALL_NORMAL_Y_MAX,
  computeMeshWorldBounds,
  computeTransformedGeometryBounds,
  createWallCollisionAccumulator,
} from './meshWallCollider.ts';
import {
  moveEntity as resolveEntityMove,
  stepProjectile as resolveProjectileStep,
  type MoveEntityOptions,
  type MoveEntityResult,
  type SolidRaycastHitScratch,
  type StepProjectileOptions,
  type StepProjectileResult,
} from './entityMotion.ts';
import {
  buildFarHorizonTerrainGeometry,
  buildSectorAbyssGeometry,
  buildSectorRiftPlumesGeometry,
  buildSectorTerrainGeometry,
  evalBaseTerrainHeight,
  findNearestSolidRimPoint,
  isChasmAt,
  sampleTerrainSurface,
  type SolidRimPoint,
} from './terrainField.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  sectorKey,
  worldToSectorCoord,
  type AnimatedLandmark,
  type BiomeId,
  type BiomeWeights,
  type BlueprintVaultMeta,
  type BlueprintVaultSnapshot,
  type CeilingSample,
  type DestructiblePartInput,
  type DestructiblePartSpec,
  type ElasticBumperSpec,
  type MountedDestructiblePart,
  type MountedElasticBumper,
  type MountedRelicShrine,
  type ParcelPurpose,
  type ParcelState,
  type PlateCollider,
  type RelayGateSnapshot,
  type RelicShrineSpec,
  type RiftRimAnchor,
  type SectorGenContext,
  type SectorRecord,
  type SpatialParcel,
  type StructuralKind,
  type StructuralNode,
  type SurfaceSample,
  type UnlockableFormRewardId,
  type WorldHit,
} from './sectorTypes.ts';

export interface GeneratedSectorData {
  sx: number;
  sz: number;
  biomeId: BiomeId;
  zoneKind: DistrictZoneKind;
  staticGeometry: THREE.BufferGeometry;
  abyssGeometry: THREE.BufferGeometry | null;
  riftRimAnchors: RiftRimAnchor[];
  riftPlumesGeometry: THREE.BufferGeometry | null;
  elasticBumpers: ElasticBumperSpec[];
  animatedLandmarks: AnimatedLandmark[];
  destructibleParts: DestructiblePartSpec[];
  parcels: SpatialParcel[];
  structuralNodes: StructuralNode[];
  plateColliders: PlateCollider[];
  megastructures: MegastructureMeta[];
  tunnels: MountainTunnelSpec[];
  centerpieces: RegionalCenterpieceMeta[];
  relicShrines: RelicShrineSpec[];
}

export interface SectorManagerOptions {
  scene: THREE.Scene;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial?: THREE.ShaderMaterial;
  /** Shared canonical tronCircuitAbyss ShaderMaterial for localized rare rift floors. */
  abyssMaterial?: THREE.ShaderMaterial;
  /** Optional shared tronRibbonEffect ('mote') ShaderMaterial. */
  moteMaterial?: THREE.ShaderMaterial;
  /** Optional persistent sector mutation log (creates internal log when omitted). */
  deltaLog?: SectorDeltaLog;
  /** Deterministic world seed (default: 4201). */
  seed?: number;
  /** Active streaming radius in sectors (default: 2 -> 5x5 ring). */
  streamRadius?: number;
  /** Max new sectors built per frame during streaming (default: 2). */
  maxBuildsPerFrame?: number;
  /** Atmospheric floating data-mote count around player (default: 220). */
  moteCount?: number;
}

export interface BiomeInfo {
  id: BiomeId;
  displayName: string;
  subtitle: string;
  weights: BiomeWeights;
}

export interface NearbyDestructibleInfo {
  id: string;
  kind: StructuralKind;
  position: THREE.Vector3;
  distance: number;
  hasChildren: boolean;
}

function createPlateCollider(
  vertices: readonly Vec3[],
  surfaceType: 'plate' | 'canyon',
  biomeId: BiomeId,
  plateId?: string,
): PlateCollider | null {
  if (vertices.length < 3) return null;
  const p0 = vertices[0]!;
  const p1 = vertices[1]!;
  const p2 = vertices[2]!;

  const e1x = p1[0] - p0[0];
  const e1y = p1[1] - p0[1];
  const e1z = p1[2] - p0[2];
  const e2x = p2[0] - p0[0];
  const e2y = p2[1] - p0[1];
  const e2z = p2[2] - p0[2];

  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return null;

  nx /= len;
  ny /= len;
  nz /= len;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  if (ny < 0.15) return null; // too steep to be a drivable plate

  const planeD = nx * p0[0] + ny * p0[1] + nz * p0[2];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const v of vertices) {
    if (v[0] < minX) minX = v[0];
    if (v[0] > maxX) maxX = v[0];
    if (v[2] < minZ) minZ = v[2];
    if (v[2] > maxZ) maxZ = v[2];
  }

  return {
    vertices,
    normal: [nx, ny, nz],
    planeD,
    minX,
    maxX,
    minZ,
    maxZ,
    surfaceType,
    biomeId,
    plateId,
  };
}

/** Deterministic sector generator producing geometry, colliders, landmarks, and M2/M3 metadata. */
export function generateSectorData(
  sx: number,
  sz: number,
  seed: number = 4201,
): GeneratedSectorData {
  const originX = sx * SECTOR_SIZE;
  const originZ = sz * SECTOR_SIZE;
  const half = SECTOR_SIZE * 0.5;
  const biomeId = getDominantBiome(originX, originZ, seed);
  const districtZone = evaluateDistrictZone(sx, sz, seed);

  const sectorSeed = mixHash32(
    Math.imul(sx | 0, 73856093) ^
      Math.imul(sz | 0, 19349663) ^
      Math.imul(seed | 0, 83492791),
  );
  const rng = new SeededRandom(sectorSeed);
  const builder = new VectorMeshBuilder();

  const parcels: SpatialParcel[] = [];
  const structuralNodes: StructuralNode[] = [];
  const destructibleParts: DestructiblePartSpec[] = [];
  const plateColliders: PlateCollider[] = [];
  const animatedLandmarks: AnimatedLandmark[] = [];
  const megastructures: MegastructureMeta[] = [];
  const tunnels: MountainTunnelSpec[] = [];
  const centerpieces: RegionalCenterpieceMeta[] = [];
  const relicShrines: RelicShrineSpec[] = [];
  const elasticBumpers: ElasticBumperSpec[] = [];
  const riftRimAnchors: RiftRimAnchor[] = [];
  const prefix = `s_${sx}_${sz}`;

  const ctx: SectorGenContext = {
    sx,
    sz,
    seed,
    originX,
    originZ,
    minX: originX - half,
    maxX: originX + half,
    minZ: originZ - half,
    maxZ: originZ + half,
    districtZone,
    rng,
    builder,
    parcels,
    structuralNodes,
    destructibleParts,
    plateColliders,
    animatedLandmarks,
    megastructures,
    tunnels,
    centerpieces,
    relicShrines,
    elasticBumpers,

    addPlateCollider(vertices, surfaceType, bId, plateId): PlateCollider | null {
      const col = createPlateCollider(vertices, surfaceType, bId, plateId);
      if (col) plateColliders.push(col);
      return col;
    },

    addParcel(
      localId: string,
      center: [number, number, number],
      halfExtents: [number, number, number],
      state: ParcelState,
      bId: BiomeId,
      purpose: ParcelPurpose = 'standard',
    ): SpatialParcel {
      const parcel: SpatialParcel = {
        id: `${prefix}_p_${localId}`,
        center,
        halfExtents,
        state,
        biomeId: bId,
        purpose,
      };
      parcels.push(parcel);
      return parcel;
    },

    addStructuralNode(
      localId: string,
      kind: StructuralKind,
      bounds: THREE.Box3,
      supportParentId: string | null = null,
    ): StructuralNode {
      const node: StructuralNode = {
        id: `${prefix}_n_${localId}`,
        kind,
        bounds,
        supportParentId,
      };
      structuralNodes.push(node);
      return node;
    },

    addDestructiblePart(input: DestructiblePartInput): DestructiblePartSpec {
      const id = `${prefix}_n_${input.localId}`;
      const supportParentId = input.supportParentId ?? null;
      const supportParentIds =
        input.supportParentIds && input.supportParentIds.length > 0
          ? [...input.supportParentIds]
          : undefined;
      const minSupportsRequired = input.minSupportsRequired;
      const buildStage = input.buildStage;
      const megastructureId = input.megastructureId;
      const rotation: [number, number, number] = input.rotation ?? [0, 0, 0];
      const exactBounds = computeTransformedGeometryBounds(
        input.geometry,
        input.position,
        rotation,
      );
      const bounds = exactBounds.isEmpty() ? input.bounds : exactBounds;
      const spec: DestructiblePartSpec = {
        id,
        kind: input.kind,
        geometry: input.geometry,
        position: input.position,
        rotation,
        bounds,
        maxHp: input.maxHp,
        supportParentId,
        supportParentIds,
        minSupportsRequired,
        buildStage,
        megastructureId,
        parcelId: input.parcelId ?? null,
        plateId: input.plateId ?? null,
        factionId: input.factionId,
        relayGate: input.relayGate,
        blueprintVault: input.blueprintVault,
        baseColor: input.baseColor,
        glowColor: input.glowColor,
      };
      destructibleParts.push(spec);
      structuralNodes.push({
        id,
        kind: input.kind,
        bounds,
        supportParentId,
        supportParentIds,
        minSupportsRequired,
        buildStage,
        megastructureId,
      });
      return spec;
    },

    addAnimatedLandmark(landmark: AnimatedLandmark): void {
      animatedLandmarks.push(landmark);
    },

    addMegastructure(meta: MegastructureMeta): void {
      megastructures.push(meta);
    },

    addMountainTunnel(tunnel: MountainTunnelSpec): void {
      tunnels.push(tunnel);
    },

    addCenterpiece(centerpiece: RegionalCenterpieceMeta): void {
      centerpieces.push(centerpiece);
    },

    addRelicShrine(shrine: RelicShrineSpec): void {
      relicShrines.push(shrine);
    },

    addElasticBumper(spec: ElasticBumperSpec): void {
      elasticBumpers.push(spec);
    },

    isInsideMegastructure(x: number, z: number, padding = 0): boolean {
      for (const m of megastructures) {
        const dx = x - m.center[0];
        const dz = z - m.center[2];
        const r = m.radius + padding;
        if (dx * dx + dz * dz < r * r) {
          return true;
        }
      }
      return false;
    },

    isInsideTunnel(x: number, z: number, padding = 0): boolean {
      return isPointInMountainTunnel(x, z, tunnels, seed, padding);
    },

    isInsideCenterpiece(x: number, z: number, padding = 0): boolean {
      return isPointInCenterpiece(x, z, centerpieces, padding);
    },
  };

  // 1. Continuous drivable faceted vector terrain (solid ~97.5% of world, rare localized rifts ~2.5%)
  buildSectorTerrainGeometry(builder, sx, sz, seed, riftRimAnchors);
  const abyssGeometry = buildSectorAbyssGeometry(sx, sz, seed);
  const riftPlumesGeometry = buildSectorRiftPlumesGeometry(riftRimAnchors, seed);

  // 2. Grounded arterial spline highways & viaduct bridges over rare rifts
  buildSectorHighwayGeometry(builder, sx, sz, seed, biomeId);

  // 2a. Central Neutral Nexus Sanctuary (sector 0,0), 16 Fortified Border Checkpoints,
  // 72 Perimeter Beacon Pylons & 3.2 km Perimeter Rim Beacons (single draw call, 0 new shaders)
  if (sx === 0 && sz === 0) {
    const nexusY = evalBaseTerrainHeight(0, 0, seed);
    const nexusGeom = buildNeutralNexusHubGeometry();
    builder.appendGeometry(nexusGeom, [0, nexusY, 0], 0);
    nexusGeom.dispose();
  }
  emitSectorBorderFortifications(builder, sx, sz, seed);
  emitSectorPerimeterRimBeacons(builder, sx, sz, seed);

  const sectorZone = classifyGridZone(originX, originZ);
  const isFactionTerritory = sectorZone.kind === 'faction' && sectorZone.factionId !== null;

  // 2b. True non-heightfield Mountain Bore Tunnels piercing mountain ridges along highways
  emitSectorMountainTunnels(ctx, biomeId);

  // 2c. Colossal 200m+ sightline Regional Centerpieces (strictly outside Neutral Nexus & Frontier)
  if (isFactionTerritory) {
    emitSectorRegionalCenterpiece(ctx, biomeId);
  }

  // Keep Neutral Nexus (<= 200m), Neutral Frontier (|x| <= 95 / |z| <= 95) & Outer Rim stark,
  // readable, and wide open for high-speed travel and border skirmishes!
  if (isFactionTerritory && sectorZone.factionId) {
    // 3. Combinatorial enterable indoor megastructure (emitted first so biome scatter respects its footprint)
    if (districtZone.allowMegastructure) {
      emitSectorMegastructure(ctx, biomeId);
    }

    // 3b. Prominent Faction-Distinct Architectural Landmarks (Origami fins, Architect megacubes,
    // Reclaimer armored bunkers + twin smokestacks, Archivist fluted obelisks + astrolabe domes)
    emitSectorFactionLandmarks(ctx, sectorZone.factionId);

    // 4. Dominant biome grounded architecture, terraces & sky landmarks
    getBiomeGenerator(biomeId).generateSector(ctx);

    // 4b. Interlocking Megacity Sky-Bridges & Cliff-Embedded Cantilevered Observation Galleries
    emitSectorMegacityLinks(ctx, biomeId);

    // 5. Physical Faction Relay Gate, high-sheen Mirror Monoliths & Kinetic Elastic Repulse Bumpers
    emitSectorRelayGate(ctx, biomeId);
    emitMirrorMonoliths(ctx);
    emitElasticBumpers(ctx);

    // 6. Rare World Relic Shrines & Guarded Armored Blueprint Vaults (v0.006 form progression)
    emitSectorRelicShrine(ctx, biomeId);
    emitSectorBlueprintVault(ctx, biomeId);
  }

  return {
    sx,
    sz,
    biomeId,
    zoneKind: districtZone.kind,
    staticGeometry: builder.toBufferGeometry(),
    abyssGeometry,
    riftRimAnchors,
    riftPlumesGeometry,
    elasticBumpers,
    animatedLandmarks,
    destructibleParts,
    parcels,
    structuralNodes,
    plateColliders,
    megastructures,
    tunnels,
    centerpieces,
    relicShrines,
  };
}

/**
 * Emits all Fortified Border Checkpoints (16 total) and Perimeter Beacon Pylons (72 total)
 * whose world coordinates map to sector `(sx, sz)`, grounded cleanly to terrain height.
 */
function emitSectorBorderFortifications(
  builder: VectorMeshBuilder,
  sx: number,
  sz: number,
  seed: number,
): void {
  const checkpoints = getBorderCheckpoints();
  for (let i = 0; i < checkpoints.length; i++) {
    const cp = checkpoints[i]!;
    if (worldToSectorCoord(cp.x) !== sx || worldToSectorCoord(cp.z) !== sz) continue;
    const baseY = evalBaseTerrainHeight(cp.x, cp.z, seed) - 0.35;
    const geom = buildBorderCheckpointGeometry(cp.factionId);
    builder.appendGeometry(geom, [cp.x, baseY, cp.z], cp.facingYaw);
    geom.dispose();
  }

  const pylons = getBorderPerimeterPylons();
  for (let i = 0; i < pylons.length; i++) {
    const pylon = pylons[i]!;
    if (worldToSectorCoord(pylon.x) !== sx || worldToSectorCoord(pylon.z) !== sz) continue;
    // Skip any pylon sitting within 24m of a checkpoint arch so drive-through approaches stay open
    let nearCheckpoint = false;
    for (let j = 0; j < checkpoints.length; j++) {
      const cp = checkpoints[j]!;
      if (Math.hypot(pylon.x - cp.x, pylon.z - cp.z) < 28) {
        nearCheckpoint = true;
        break;
      }
    }
    if (nearCheckpoint) continue;
    const baseY = evalBaseTerrainHeight(pylon.x, pylon.z, seed) - 0.35;
    const geom = buildBorderPylonGeometry(pylon.factionId);
    builder.appendGeometry(geom, [pylon.x, baseY, pylon.z], 0);
    geom.dispose();
  }
}

const RIM_BEACON_POS = GRID_PERIMETER_BARRIER_EXTENT; // 1600m — aligned 1:1 with the Perimeter Energy Barrier
const RIM_POST_BASE_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: [1.0, 0.2, 0.38],
  circuitDensity: 0.45,
  emissiveStrength: 1.95,
  roughness: 0.14,
  edgeWidth: 1.4,
});
const RIM_POST_CROWN_STYLE = createSurfaceStyle({
  baseColor: [0.85, 0.9, 0.96],
  glowColor: PALETTE_GLOW.iceWhite,
  circuitDensity: 0.55,
  emissiveStrength: 2.5,
  roughness: 0.08,
  edgeWidth: 1.55,
});

/**
 * Emits crisp glowing Perimeter Rim Beacons along `|x| = 1600` / `|z| = 1600` sectors so the
 * bounded `3.2 km × 3.2 km` playable Grid perimeter stanchions lock flush into the energy barrier.
 */
function emitSectorPerimeterRimBeacons(
  builder: VectorMeshBuilder,
  sx: number,
  sz: number,
  seed: number,
): void {
  const rimSector = worldToSectorCoord(RIM_BEACON_POS); // 10
  const isXEdge = Math.abs(sx) === rimSector;
  const isZEdge = Math.abs(sz) === rimSector;
  if (!isXEdge && !isZEdge) return;

  const emitPost = (wx: number, wz: number): void => {
    if (Math.abs(wx) > RIM_BEACON_POS + 2 || Math.abs(wz) > RIM_BEACON_POS + 2) return;
    if (Math.abs(wx) > RIM_BEACON_POS - 24 && Math.abs(wz) > RIM_BEACON_POS - 24) return;
    if (isChasmAt(wx, wz, seed)) return;
    const baseY = evalBaseTerrainHeight(wx, wz, seed) - 0.4;
    builder.addTaperedPrism({
      baseCenter: [wx, baseY, wz],
      height: 28,
      bottomRadius: 2.6,
      topRadius: 1.1,
      sides: 4,
      phaseAngle: Math.PI / 4,
      style: RIM_POST_BASE_STYLE,
      capStyle: RIM_POST_CROWN_STYLE,
    });
    builder.addBox({
      center: [wx, baseY + 29.8, wz],
      size: [3.2, 3.2, 3.2],
      rotation: [0, Math.PI / 4, 0],
      style: RIM_POST_CROWN_STYLE,
    });
  };

  if (isXEdge) {
    const wx = Math.sign(sx) * RIM_BEACON_POS;
    const zBase = sz * SECTOR_SIZE;
    emitPost(wx, zBase - 40);
    emitPost(wx, zBase + 40);
  }
  if (isZEdge) {
    const wz = Math.sign(sz) * RIM_BEACON_POS;
    const xBase = sx * SECTOR_SIZE;
    emitPost(xBase - 40, wz);
    emitPost(xBase + 40, wz);
  }
}

/**
 * Emits 1–2 prominent faction-distinct architectural landmarks in each faction quadrant sector
 * (respecting highways, megastructures, tunnels, centerpieces, checkpoints, and border bands)
 * so every quadrant's skyline is unmistakably defined by its faction's architectural grammar.
 */
function emitSectorFactionLandmarks(
  ctx: SectorGenContext,
  factionId: FactionId,
): void {
  const { sx, sz, seed, originX, originZ, rng, builder } = ctx;
  const isSanctuarySector = Math.abs(sx) === 3 && Math.abs(sz) === 3;
  const targetCount = isSanctuarySector ? 3 : 2;
  const checkpoints = getBorderCheckpoints();
  const placed: Array<readonly [number, number]> = [];

  for (let slot = 0; slot < targetCount; slot++) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const lx = originX + rng.range(-56, 56);
      const lz = originZ + rng.range(-56, 56);
      const zone = classifyGridZone(lx, lz);
      if (zone.kind !== 'faction' || zone.factionId !== factionId || zone.isBorderBand) continue;
      if (
        isChasmAt(lx, lz, seed) ||
        isChasmAt(lx + 20, lz, seed) ||
        isChasmAt(lx - 20, lz, seed) ||
        isChasmAt(lx, lz + 20, seed) ||
        isChasmAt(lx, lz - 20, seed)
      ) {
        continue;
      }
      if (getHighwayClearance(lx, lz, seed) < 26) continue;
      if (ctx.isInsideMegastructure(lx, lz, 26)) continue;
      if (ctx.isInsideTunnel(lx, lz, 24)) continue;
      if (ctx.isInsideCenterpiece(lx, lz, 26)) continue;

      let overlaps = false;
      for (let p = 0; p < placed.length; p++) {
        const prev = placed[p]!;
        if (Math.hypot(lx - prev[0], lz - prev[1]) < 46) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      for (let c = 0; c < checkpoints.length; c++) {
        const cp = checkpoints[c]!;
        if (Math.hypot(lx - cp.x, lz - cp.z) < 42) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      const variant = (Math.abs(sx * 7 + sz * 13 + slot) % 3) as 0 | 1 | 2;
      const scale = isSanctuarySector ? rng.range(1.0, 1.25) : rng.range(0.85, 1.18);
      const yaw =
        factionId === 'architects'
          ? Math.floor(rng.range(0, 4)) * (Math.PI * 0.5)
          : rng.range(0, Math.PI * 2);
      const landmarkSeed = mixHash32(seed ^ Math.imul(sx, 9187) ^ Math.imul(sz, 3571) ^ (slot * 131));
      const baseY = evalBaseTerrainHeight(lx, lz, seed) - 0.65;
      const geom = buildFactionLandmarkGeometry(factionId, variant, scale, landmarkSeed);
      builder.appendGeometry(geom, [lx, baseY, lz], yaw);
      geom.dispose();
      placed.push([lx, lz]);
      break;
    }
  }
}

function pointInConvexXZ(x: number, z: number, verts: readonly Vec3[]): boolean {
  let sign = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    const cross = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) {
      sign = s;
    } else if (sign !== s) {
      return false;
    }
  }
  return true;
}

function computeBoxFaceNormal(point: THREE.Vector3, box: THREE.Box3): THREE.Vector3 {
  const cx = (box.min.x + box.max.x) * 0.5;
  const cy = (box.min.y + box.max.y) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  const hx = Math.max((box.max.x - box.min.x) * 0.5, 1e-4);
  const hy = Math.max((box.max.y - box.min.y) * 0.5, 1e-4);
  const hz = Math.max((box.max.z - box.min.z) * 0.5, 1e-4);

  const dx = (point.x - cx) / hx;
  const dy = (point.y - cy) / hy;
  const dz = (point.z - cz) / hz;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);

  if (ax >= ay && ax >= az) return new THREE.Vector3(dx >= 0 ? 1 : -1, 0, 0);
  if (ay >= ax && ay >= az) return new THREE.Vector3(0, dy >= 0 ? 1 : -1, 0);
  return new THREE.Vector3(0, 0, dz >= 0 ? 1 : -1);
}

/** Möller–Trumbore ray-triangle intersection returning distance t > 0 or null. */
function intersectRayTriangle(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
): number | null {
  const e1x = p1[0] - p0[0];
  const e1y = p1[1] - p0[1];
  const e1z = p1[2] - p0[2];
  const e2x = p2[0] - p0[0];
  const e2y = p2[1] - p0[1];
  const e2z = p2[2] - p0[2];

  const px = dir.y * e2z - dir.z * e2y;
  const py = dir.z * e2x - dir.x * e2z;
  const pz = dir.x * e2y - dir.y * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-7) return null;
  const invDet = 1 / det;

  const tx = origin.x - p0[0];
  const ty = origin.y - p0[1];
  const tz = origin.z - p0[2];
  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0 || u > 1) return null;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dir.x * qx + dir.y * qy + dir.z * qz) * invDet;
  if (v < 0 || u + v > 1) return null;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 1e-4 ? t : null;
}

interface MoteParticle {
  ox: number;
  oy: number;
  oz: number;
  riseSpeed: number;
  driftPhase: number;
  scale: number;
}

const MOTE_VOLUME_XZ = 140;
const MOTE_VOLUME_Y = 56;

/**
 * Streaming multi-biome world manager: maintains a time-sliced 5x5 sector ring
 * around the player using ONE shared tronVectorSurface material, animates sky
 * landmarks and drifting atmospheric data-motes, and serves O(1)/fast surface
 * sampling and world raycasting.
 */
export class SectorManager {
  readonly scene: THREE.Scene;
  readonly surfaceMaterial: THREE.ShaderMaterial;
  readonly abyssMaterial: THREE.ShaderMaterial;
  readonly moteMaterial: THREE.ShaderMaterial;
  readonly riftPlumesMaterial: THREE.ShaderMaterial;
  readonly deltaLog: SectorDeltaLog;
  private _seed: number;
  readonly streamRadius: number;
  readonly maxBuildsPerFrame: number;

  get seed(): number {
    return this._seed;
  }

  private readonly ownsSurfaceMaterial: boolean;
  private readonly ownsAbyssMaterial: boolean;
  private readonly ownsMoteMaterial: boolean;
  private readonly worldRoot = new THREE.Group();
  private readonly activeSectors = new Map<string, SectorRecord>();
  private readonly elasticBumperById = new Map<string, MountedElasticBumper>();
  private readonly buildQueue: Array<{ sx: number; sz: number; key: string }> = [];
  private readonly queuedKeys = new Set<string>();
  private horizonMesh: THREE.Mesh | null = null;
  private readonly abyssPrewarmMesh: THREE.Mesh;
  private readonly riftPlumesPrewarmMesh: THREE.Mesh;
  private readonly shrineHaloGeometry: THREE.BufferGeometry;
  private readonly shrineHaloMaterials: Record<UnlockableFormRewardId, THREE.ShaderMaterial>;
  private readonly shrineCrystalGeoms: Record<UnlockableFormRewardId, THREE.BufferGeometry>;
  private readonly shrinePlinthGeoms: Record<UnlockableFormRewardId, THREE.BufferGeometry>;
  private readonly shrineHaloPrewarmMeshes: THREE.Mesh[] = [];

  private lastCenterSX: number | null = null;
  private lastCenterSZ: number | null = null;

  // Atmospheric drifting data-mote field (1 draw call via InstancedMesh)
  private readonly moteMesh: THREE.InstancedMesh;
  private readonly motes: MoteParticle[] = [];
  private readonly moteDummy = new THREE.Object3D();
  private readonly scratchRay = new THREE.Ray();
  private readonly scratchVec = new THREE.Vector3();
  private readonly scratchSphere = new THREE.Sphere();
  private readonly scratchLosOrigin = new THREE.Vector3();
  private readonly scratchLosDir = new THREE.Vector3();

  constructor(options: SectorManagerOptions) {
    this.scene = options.scene;
    this.deltaLog = options.deltaLog ?? new SectorDeltaLog();
    this._seed = options.seed ?? 4201;
    this.streamRadius = Math.max(0, Math.floor(options.streamRadius ?? 2));
    this.maxBuildsPerFrame = Math.max(1, Math.floor(options.maxBuildsPerFrame ?? 2));

    this.ownsSurfaceMaterial = !options.surfaceMaterial;
    this.surfaceMaterial = options.surfaceMaterial ?? createVectorSurfaceMaterial();

    this.ownsAbyssMaterial = !options.abyssMaterial;
    this.abyssMaterial = options.abyssMaterial ?? createCircuitAbyssMaterial();

    this.ownsMoteMaterial = !options.moteMaterial;
    this.moteMaterial =
      options.moteMaterial ??
      createRibbonEffectMaterial({
        mode: 'mote',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 1.9,
        opacity: 0.72,
        pulseSpeed: 1.2,
      });

    // Shared pre-allocated canonical tronRibbonEffect material for 18–26m Rift Updraft Plumes (0 new shaders)
    this.riftPlumesMaterial = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x24f0ff,
      coreColor: 0xffb830,
      intensity: 1.55,
      opacity: 0.58,
      pulseSpeed: -2.2,
      tailFade: 0.72,
      additive: true,
    });

    this.worldRoot.name = 'GlowStreamingWorld';
    this.scene.add(this.worldRoot);

    // Pre-allocate shared Relic Shrine geometries & 3 canonical tronRibbonEffect halo materials (0 new shaders)
    this.shrineHaloGeometry = buildRelicShrineHaloGeometry(3.15, 0.58, 24);
    this.shrineCrystalGeoms = {
      hover_prism: buildRelicShrineCrystalGeometry('hover_prism'),
      delta_wing: buildRelicShrineCrystalGeometry('delta_wing'),
      siege_monolith: buildRelicShrineCrystalGeometry('siege_monolith'),
    };
    this.shrinePlinthGeoms = {
      hover_prism: buildRelicShrinePlinthGeometry('hover_prism'),
      delta_wing: buildRelicShrinePlinthGeometry('delta_wing'),
      siege_monolith: buildRelicShrinePlinthGeometry('siege_monolith'),
    };
    const makeHaloMat = (formId: UnlockableFormRewardId): THREE.ShaderMaterial =>
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: FORM_REWARD_META[formId].accentHex,
        coreColor: 0xffffff,
        intensity: 2.8,
        opacity: 0.82,
        pulseSpeed: 3.1,
        tailFade: 0.0,
        additive: true,
      });
    this.shrineHaloMaterials = {
      hover_prism: makeHaloMat('hover_prism'),
      delta_wing: makeHaloMat('delta_wing'),
      siege_monolith: makeHaloMat('siege_monolith'),
    };
    for (const formId of ['hover_prism', 'delta_wing', 'siege_monolith'] as const) {
      const anchor = new THREE.Mesh(this.shrineHaloGeometry, this.shrineHaloMaterials[formId]);
      anchor.name = `ShrineHaloPrewarm_${formId}`;
      anchor.scale.setScalar(0.05);
      anchor.position.set(0, ABYSS_Y - 14, 0);
      this.worldRoot.add(anchor);
      this.shrineHaloPrewarmMeshes.push(anchor);
    }

    // Tiny underground shader-prewarm anchors for tronCircuitAbyss & Rift Updraft Plumes so boot
    // prewarm compiles them upfront (0 runtime compiles) even when spawn has zero rift cells.
    const prewarmGeom = new THREE.PlaneGeometry(0.5, 0.5);
    prewarmGeom.rotateX(-Math.PI * 0.5);
    this.abyssPrewarmMesh = new THREE.Mesh(prewarmGeom, this.abyssMaterial);
    this.abyssPrewarmMesh.name = 'CircuitAbyssPrewarmAnchor';
    this.abyssPrewarmMesh.position.set(0, ABYSS_Y - 12, 0);
    this.worldRoot.add(this.abyssPrewarmMesh);

    const plumePrewarmGeom = new THREE.PlaneGeometry(0.4, 0.4);
    this.riftPlumesPrewarmMesh = new THREE.Mesh(plumePrewarmGeom, this.riftPlumesMaterial);
    this.riftPlumesPrewarmMesh.name = 'RiftPlumesPrewarmAnchor';
    this.riftPlumesPrewarmMesh.position.set(0, ABYSS_Y - 13, 0);
    this.worldRoot.add(this.riftPlumesPrewarmMesh);

    // Build shared single-draw-call atmospheric data-mote field
    const moteCount = Math.max(0, Math.floor(options.moteCount ?? 220));
    const moteGeom = new THREE.PlaneGeometry(0.85, 0.85);
    this.moteMesh = new THREE.InstancedMesh(moteGeom, this.moteMaterial, Math.max(1, moteCount));
    this.moteMesh.name = 'AtmosphericDataMotes';
    this.moteMesh.frustumCulled = false;
    this.moteMesh.count = moteCount;

    const moteRng = new SeededRandom(mixHash32(this.seed ^ 0x51a7c3));
    for (let i = 0; i < moteCount; i++) {
      this.motes.push({
        ox: moteRng.range(-MOTE_VOLUME_XZ * 0.5, MOTE_VOLUME_XZ * 0.5),
        oy: moteRng.range(-12, MOTE_VOLUME_Y - 12),
        oz: moteRng.range(-MOTE_VOLUME_XZ * 0.5, MOTE_VOLUME_XZ * 0.5),
        riseSpeed: moteRng.range(0.65, 2.3),
        driftPhase: moteRng.range(0, Math.PI * 2),
        scale: moteRng.range(0.45, 1.35),
      });
    }
    this.scene.add(this.moteMesh);
  }

  /** Returns pre-allocated canonical tronRibbonEffect halo & rift plume materials for boot prewarm tracking. */
  getShrineHaloMaterials(): THREE.ShaderMaterial[] {
    return [
      this.shrineHaloMaterials.hover_prism,
      this.shrineHaloMaterials.delta_wing,
      this.shrineHaloMaterials.siege_monolith,
      this.riftPlumesMaterial,
    ];
  }

  /** Rebuilds the seamless solid far-horizon faceted terrain skirt snapped to sector (cx, cz). */
  private refreshHorizonSkirt(cx: number, cz: number, radius: number): void {
    const geom = buildFarHorizonTerrainGeometry(cx, cz, radius, this.seed);
    if (!this.horizonMesh) {
      this.horizonMesh = new THREE.Mesh(geom, this.surfaceMaterial);
      this.horizonMesh.name = 'GlowFarHorizonTerrain';
      this.horizonMesh.frustumCulled = false;
      this.worldRoot.add(this.horizonMesh);
    } else {
      this.horizonMesh.geometry.dispose();
      this.horizonMesh.geometry = geom;
    }
  }

  /** Synchronously builds all sectors within `radius` around (x, z) — ideal at boot before fade-in. */
  warmupAround(x: number, z: number, radius: number = this.streamRadius): void {
    const cx = worldToSectorCoord(x);
    const cz = worldToSectorCoord(z);
    const r = Math.max(0, Math.floor(radius));

    this.unloadOutside(cx, cz, Math.max(r, this.streamRadius));
    this.buildQueue.length = 0;
    this.queuedKeys.clear();

    const coords: Array<{ sx: number; sz: number; d2: number }> = [];
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        coords.push({ sx: cx + dx, sz: cz + dz, d2: dx * dx + dz * dz });
      }
    }
    coords.sort((a, b) => a.d2 - b.d2);

    for (const c of coords) {
      if (!this.activeSectors.has(sectorKey(c.sx, c.sz))) {
        this.mountSector(c.sx, c.sz);
      }
    }

    this.lastCenterSX = cx;
    this.lastCenterSZ = cz;
    this.refreshHorizonSkirt(cx, cz, Math.max(r, this.streamRadius));
    this.updateMotes(0, new THREE.Vector3(x, 6, z));
  }

  /**
   * Streams sectors around `playerPos` (time-sliced to maxBuildsPerFrame),
   * animates hovering landmarks, and drifts atmospheric data-motes.
   */
  update(dt: number, elapsedTime: number, playerPos: THREE.Vector3): void {
    const safeDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0));
    const cx = worldToSectorCoord(playerPos.x);
    const cz = worldToSectorCoord(playerPos.z);

    if (cx !== this.lastCenterSX || cz !== this.lastCenterSZ) {
      this.refreshStreamingRing(cx, cz);
      this.refreshHorizonSkirt(cx, cz, this.streamRadius);
      this.lastCenterSX = cx;
      this.lastCenterSZ = cz;
    }

    // Time-sliced sector generation (<= maxBuildsPerFrame per frame)
    let builtThisFrame = 0;
    while (builtThisFrame < this.maxBuildsPerFrame && this.buildQueue.length > 0) {
      const next = this.buildQueue.shift()!;
      this.queuedKeys.delete(next.key);
      if (this.activeSectors.has(next.key)) continue;
      if (
        Math.abs(next.sx - cx) > this.streamRadius ||
        Math.abs(next.sz - cz) > this.streamRadius
      ) {
        continue;
      }
      this.mountSector(next.sx, next.sz);
      builtThisFrame++;
    }

    // Update shared Relic Shrine halo & Rift Updraft Plumes shader time uniforms
    for (const mat of Object.values(this.shrineHaloMaterials)) {
      const uTime = mat.uniforms['uTime'];
      if (uTime && typeof uTime.value === 'number') {
        uTime.value = elapsedTime;
      }
    }
    const plumeTime = this.riftPlumesMaterial.uniforms['uTime'];
    if (plumeTime && typeof plumeTime.value === 'number') {
      plumeTime.value = elapsedTime;
    }

    // Animate hovering megastructures, landmarks, Relic Shrines & Elastic Bumper deformation across active sectors
    for (const sector of this.activeSectors.values()) {
      for (const item of sector.landmarkMeshes) {
        const lm = item.landmark;
        const bob = Math.sin(elapsedTime * lm.bobFrequency + lm.bobPhase) * lm.bobAmplitude;
        item.mesh.position.set(
          lm.basePosition[0],
          lm.basePosition[1] + bob,
          lm.basePosition[2],
        );
        item.mesh.rotation.set(
          lm.baseRotation[0] + lm.spinSpeed[0] * elapsedTime,
          lm.baseRotation[1] + lm.spinSpeed[1] * elapsedTime,
          lm.baseRotation[2] + lm.spinSpeed[2] * elapsedTime,
        );
      }

      for (const shrine of sector.relicShrines) {
        if (shrine.claimed) continue;
        const basePos = shrine.spec.position;
        const bob = Math.sin(elapsedTime * 2.2 + shrine.spec.sx * 1.7 + shrine.spec.sz * 2.3) * 0.45;
        shrine.crystalMesh.position.set(basePos[0], basePos[1] + 4.4 + bob, basePos[2]);
        shrine.crystalMesh.rotation.y = elapsedTime * 1.15;
        shrine.crystalMesh.rotation.x = Math.sin(elapsedTime * 1.4) * 0.14;

        shrine.haloMesh.position.set(basePos[0], basePos[1] + 4.4 + bob * 0.65, basePos[2]);
        shrine.haloMesh.rotation.y = -elapsedTime * 0.85;
        shrine.haloMesh.rotation.z = Math.sin(elapsedTime * 1.1) * 0.18;
        const haloPulse = 1.0 + Math.sin(elapsedTime * 3.0) * 0.08;
        shrine.haloMesh.scale.set(haloPulse, 1.0, haloPulse);
      }

      for (const bumper of sector.elasticBumpers) {
        if (bumper.deformTime < 0) continue;
        bumper.deformTime += safeDt;
        const t = bumper.deformTime;
        if (t >= 0.85) {
          bumper.deformTime = -1;
          bumper.mesh.scale.set(1, 1, 1);
          continue;
        }
        let scaleZ = 1.0;
        let scaleXY = 1.0;
        if (t < 0.09) {
          // 0.00s -> 0.09s: visibly squashes inward along local thickness Z (1.0 -> 0.42), expands XY (1.0 -> 1.14)
          const p = Math.sin((t / 0.09) * Math.PI * 0.5);
          scaleZ = 1.0 - 0.58 * p;
          scaleXY = 1.0 + 0.14 * p;
        } else if (t < 0.34) {
          // 0.09s -> 0.34s: violently snaps outward past rest (0.42 -> 1.48)
          const p = (t - 0.09) / 0.25;
          const snap = Math.sin(p * Math.PI * 0.85);
          scaleZ = 0.42 + 1.06 * snap;
          scaleXY = 1.14 - 0.22 * snap;
        } else {
          // 0.34s -> 0.85s: damped elastic wobble settling cleanly back to 1.0
          const ringT = (t - 0.34) / 0.51;
          const decay = Math.exp(-ringT * 4.5) * (1.0 - ringT);
          const osc = Math.cos(ringT * Math.PI * 3.5);
          scaleZ = 1.0 + 0.36 * osc * decay;
          scaleXY = 1.0 - 0.09 * osc * decay;
        }
        bumper.mesh.scale.set(scaleXY, scaleXY, Math.max(0.35, scaleZ));
      }
    }

    this.updateMotes(elapsedTime, playerPos);
  }

  /** Triggers visible squash-in / snap-out elastic deformation on a mounted Elastic Bumper. */
  triggerElasticBumperDeform(bumperId: string): boolean {
    const bumper = this.elasticBumperById.get(bumperId);
    if (!bumper) return false;
    bumper.deformTime = 0;
    return true;
  }

  private refreshStreamingRing(cx: number, cz: number): void {
    this.unloadOutside(cx, cz, this.streamRadius);

    const missing: Array<{ sx: number; sz: number; key: string; d2: number }> = [];
    for (let dx = -this.streamRadius; dx <= this.streamRadius; dx++) {
      for (let dz = -this.streamRadius; dz <= this.streamRadius; dz++) {
        const sx = cx + dx;
        const sz = cz + dz;
        const key = sectorKey(sx, sz);
        if (!this.activeSectors.has(key) && !this.queuedKeys.has(key)) {
          missing.push({ sx, sz, key, d2: dx * dx + dz * dz });
        }
      }
    }

    missing.sort((a, b) => a.d2 - b.d2);
    for (const m of missing) {
      this.buildQueue.push({ sx: m.sx, sz: m.sz, key: m.key });
      this.queuedKeys.add(m.key);
    }
  }

  private unloadOutside(cx: number, cz: number, radius: number): void {
    for (const [key, record] of this.activeSectors) {
      if (Math.abs(record.sx - cx) > radius || Math.abs(record.sz - cz) > radius) {
        this.disposeSectorRecord(record);
        this.activeSectors.delete(key);
      }
    }
  }

  private mountSector(sx: number, sz: number): SectorRecord {
    const key = sectorKey(sx, sz);
    const data = generateSectorData(sx, sz, this.seed);

    const group = new THREE.Group();
    group.name = `Sector_${sx}_${sz}_${data.biomeId}`;

    const staticMesh = new THREE.Mesh(data.staticGeometry, this.surfaceMaterial);
    staticMesh.name = `SectorStatic_${sx}_${sz}`;
    group.add(staticMesh);

    let abyssMesh: THREE.Mesh | null = null;
    if (data.abyssGeometry) {
      abyssMesh = new THREE.Mesh(data.abyssGeometry, this.abyssMaterial);
      abyssMesh.name = `SectorAbyss_${sx}_${sz}`;
      group.add(abyssMesh);
    }

    let riftPlumesMesh: THREE.Mesh | null = null;
    if (data.riftPlumesGeometry) {
      riftPlumesMesh = new THREE.Mesh(data.riftPlumesGeometry, this.riftPlumesMaterial);
      riftPlumesMesh.name = `SectorRiftPlumes_${sx}_${sz}`;
      riftPlumesMesh.frustumCulled = false;
      group.add(riftPlumesMesh);
    }

    const elasticBumpers: MountedElasticBumper[] = [];
    for (const spec of data.elasticBumpers) {
      const mesh = new THREE.Mesh(spec.geometry, this.surfaceMaterial);
      mesh.name = spec.meta.id;
      mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
      mesh.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2]);
      group.add(mesh);
      const wallCollider = MeshWallCollider.fromMesh(mesh, spec.meta.id);
      const mounted: MountedElasticBumper = {
        meta: spec.meta,
        mesh,
        wallCollider,
        deformTime: -1,
      };
      elasticBumpers.push(mounted);
      this.elasticBumperById.set(spec.meta.id, mounted);
    }

    this.worldRoot.add(group);
    const staticWallCollider = MeshWallCollider.fromMesh(staticMesh, staticMesh.name);

    // Synchronize persistent parcel states from SectorDeltaLog
    for (const parcel of data.parcels) {
      if (this.deltaLog.isParcelCleared(sx, sz, parcel.id)) {
        parcel.state = 'cleared';
      }
    }

    // Resolve effective Grand Plan buildStage for each megastructure from deterministic initial stage + SectorDeltaLog
    const stageCapByMega = new Map<string, 1 | 2 | 3 | 4>();
    const initialStageByMega = new Map<string, 1 | 2 | 3 | 4>();
    const adoptingByMega = new Map<string, FactionId>();
    for (const mega of data.megastructures) {
      const savedStage = this.deltaLog.getGrandPlanStage(mega.id);
      const effectiveStage = Math.min(
        4,
        Math.max(mega.initialStage, savedStage ?? mega.initialStage),
      ) as 1 | 2 | 3 | 4;
      mega.currentStage = effectiveStage;
      mega.graftCount = 0;
      stageCapByMega.set(mega.id, effectiveStage);
      initialStageByMega.set(mega.id, mega.initialStage);
      const adopter = this.deltaLog.getGrandPlanAdoptingFaction(mega.id);
      if (adopter && adopter !== biomeToOwnerFaction(mega.biomeId)) {
        mega.hybridFactionId = adopter;
        adoptingByMega.set(mega.id, adopter);
      }
    }

    // Mount live destructible meshes sharing the exact ONE canonical tronVectorSurface material,
    // deferring stages > effectiveStage into pendingGrandPlanParts for live Builder progression.
    const destructibleParts = new Map<string, MountedDestructiblePart>();
    const pendingGrandPlanParts: DestructiblePartSpec[] = [];
    const pendingPartIds = new Set<string>();
    const pendingPlateIds = new Set<string>();

    for (const part of data.destructibleParts) {
      const alreadyDestroyed =
        this.deltaLog.isNodeDestroyed(sx, sz, part.id) ||
        (part.plateId ? this.deltaLog.isPlateDestroyed(sx, sz, part.plateId) : false);
      if (alreadyDestroyed) {
        part.geometry.dispose();
        continue;
      }

      const stageCap = part.megastructureId ? stageCapByMega.get(part.megastructureId) : undefined;
      const partStage = part.buildStage ?? 0;
      if (stageCap !== undefined && partStage > stageCap) {
        pendingGrandPlanParts.push(part);
        pendingPartIds.add(part.id);
        if (part.plateId) pendingPlateIds.add(part.plateId);
        continue;
      }

      // Preserve cross-faction adopting Builder tint across sector reloads for completed hybrid stages
      if (part.megastructureId) {
        const initStage = initialStageByMega.get(part.megastructureId) ?? 4;
        const adopter = adoptingByMega.get(part.megastructureId);
        if (adopter && partStage > initStage) {
          recolorGeometryGlowForFaction(part.geometry, adopter);
          part.factionId = adopter;
          part.baseColor = FACTION_DEFINITIONS[adopter].baseColor;
          part.glowColor = FACTION_DEFINITIONS[adopter].glowColor;
        }
      }

      const mounted = this.createMountedDestructiblePart(group, part, sx, sz);
      destructibleParts.set(part.id, mounted);
    }

    // Filter out destroyed and not-yet-built staged structural nodes & plate colliders
    const liveNodes = data.structuralNodes.filter(
      (node) => !this.deltaLog.isNodeDestroyed(sx, sz, node.id) && !pendingPartIds.has(node.id),
    );
    const livePlates: PlateCollider[] = [];
    const pendingGrandPlanPlates: PlateCollider[] = [];
    for (const plate of data.plateColliders) {
      if (plate.plateId) {
        if (
          this.deltaLog.isPlateDestroyed(sx, sz, plate.plateId) ||
          this.deltaLog.isNodeDestroyed(sx, sz, plate.plateId)
        ) {
          continue;
        }
        if (pendingPlateIds.has(plate.plateId)) {
          pendingGrandPlanPlates.push(plate);
          continue;
        }
      }
      livePlates.push(plate);
    }

    const landmarkMeshes: Array<{ landmark: AnimatedLandmark; mesh: THREE.Mesh }> = [];
    for (const lm of data.animatedLandmarks) {
      if (lm.nodeId && this.deltaLog.isNodeDestroyed(sx, sz, lm.nodeId)) {
        lm.geometry.dispose();
        continue;
      }
      const mesh = new THREE.Mesh(lm.geometry, this.surfaceMaterial);
      mesh.name = lm.id;
      mesh.position.set(lm.basePosition[0], lm.basePosition[1], lm.basePosition[2]);
      mesh.rotation.set(lm.baseRotation[0], lm.baseRotation[1], lm.baseRotation[2]);
      group.add(mesh);
      landmarkMeshes.push({ landmark: lm, mesh });
    }

    const blueprintVaults: Array<{
      meta: BlueprintVaultMeta;
      position: [number, number, number];
      maxHp: number;
    }> = [];
    for (const part of data.destructibleParts) {
      if (part.kind === 'blueprint_vault' && part.blueprintVault) {
        blueprintVaults.push({
          meta: part.blueprintVault,
          position: [...part.position],
          maxHp: part.maxHp,
        });
      }
    }

    const relicShrines: MountedRelicShrine[] = [];
    for (const shrine of data.relicShrines) {
      const plinthMesh = new THREE.Mesh(
        this.shrinePlinthGeoms[shrine.formId],
        this.surfaceMaterial,
      );
      plinthMesh.name = `${shrine.shrineId}_plinth`;
      plinthMesh.position.set(shrine.position[0], shrine.position[1], shrine.position[2]);
      group.add(plinthMesh);

      const crystalMesh = new THREE.Mesh(
        this.shrineCrystalGeoms[shrine.formId],
        this.surfaceMaterial,
      );
      crystalMesh.name = `${shrine.shrineId}_crystal`;
      crystalMesh.position.set(shrine.position[0], shrine.position[1] + 4.4, shrine.position[2]);
      group.add(crystalMesh);

      const haloMesh = new THREE.Mesh(
        this.shrineHaloGeometry,
        this.shrineHaloMaterials[shrine.formId],
      );
      haloMesh.name = `${shrine.shrineId}_halo`;
      haloMesh.position.set(shrine.position[0], shrine.position[1] + 4.4, shrine.position[2]);
      group.add(haloMesh);

      relicShrines.push({
        spec: shrine,
        crystalMesh,
        haloMesh,
        plinthMesh,
        claimed: false,
      });
    }

    const record: SectorRecord = {
      key,
      sx,
      sz,
      biomeId: data.biomeId,
      zoneKind: data.zoneKind,
      group,
      staticMesh,
      staticWallCollider,
      abyssMesh,
      riftPlumesMesh,
      riftRimAnchors: data.riftRimAnchors,
      elasticBumpers,
      landmarkMeshes,
      relicShrines,
      blueprintVaults,
      destructibleParts,
      pendingGrandPlanParts,
      pendingGrandPlanPlates,
      parcels: data.parcels,
      structuralNodes: liveNodes,
      plateColliders: livePlates,
      megastructures: data.megastructures,
      tunnels: data.tunnels,
      centerpieces: data.centerpieces,
    };
    this.activeSectors.set(key, record);

    // Reconstruct persisted Milestone 3 builder structures surviving unload/reload
    for (const built of this.deltaLog.getBuiltStructures(sx, sz)) {
      if (!this.deltaLog.isNodeDestroyed(sx, sz, built.id)) {
        this.mountBuiltStructureIntoSector(record, built);
      }
    }

    // Reconstruct persisted v0.004 cross-faction architectural grafts whose hosts are still live
    for (const graft of this.deltaLog.getGraftedAdditions(sx, sz)) {
      if (!this.deltaLog.isNodeDestroyed(sx, sz, graft.graftId)) {
        this.mountGraftIntoSector(record, graft);
      }
    }

    return record;
  }

  private createMountedDestructiblePart(
    group: THREE.Group,
    part: DestructiblePartSpec,
    sx: number,
    sz: number,
  ): MountedDestructiblePart {
    const mesh = new THREE.Mesh(part.geometry, this.surfaceMaterial);
    mesh.name = part.id;
    mesh.position.set(part.position[0], part.position[1], part.position[2]);
    mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
    group.add(mesh);
    const wallCollider = MeshWallCollider.fromMesh(mesh, part.id);
    if (!wallCollider.worldBounds.isEmpty()) {
      part.bounds.copy(wallCollider.worldBounds);
    }
    return {
      spec: part,
      mesh,
      wallCollider,
      sx,
      sz,
      destroyed: false,
    };
  }

  private resolveBlueprintId(record: BuiltStructureRecord): FactionStructureBlueprintId {
    if (record.blueprintId) return record.blueprintId;
    if (record.factionId) return FACTION_DEFINITIONS[record.factionId].blueprintId;
    if (
      record.kind === 'cyan_relay_dome' ||
      record.kind === 'amber_collector_pylon' ||
      record.kind === 'violet_fractal_cluster' ||
      record.kind === 'gold_ring_obelisk'
    ) {
      return record.kind;
    }
    return 'cyan_relay_dome';
  }

  private mountBuiltStructureIntoSector(
    sector: SectorRecord,
    built: BuiltStructureRecord,
  ): MountedDestructiblePart | null {
    if (sector.destructibleParts.has(built.id)) {
      return sector.destructibleParts.get(built.id) ?? null;
    }

    const blueprintId = this.resolveBlueprintId(built);
    const bpSpec = getFactionBlueprintSpec(blueprintId);
    const factionId: FactionId = built.factionId ?? bpSpec.factionId;

    // Resolve parcel ground position when a distant abstract record deferred coordinates
    const parcel = built.parcelId
      ? sector.parcels.find((p) => p.id === built.parcelId) ?? null
      : null;
    let px = built.position[0];
    let py = built.position[1];
    let pz = built.position[2];
    if (parcel && px === 0 && py === 0 && pz === 0) {
      px = parcel.center[0];
      pz = parcel.center[2];
      const surface = this.sampleSurface(px, pz);
      py =
        surface.surfaceType !== 'abyss'
          ? surface.height
          : Math.max(ABYSS_Y + 8, parcel.center[1] - parcel.halfExtents[1]);
      built.position = [px, py, pz];
    }

    const sxScale = Math.max(0.25, built.scale[0] || 1);
    const syScale = Math.max(0.25, built.scale[1] || 1);
    const szScale = Math.max(0.25, built.scale[2] || 1);

    const isRelayRebuild = parcel?.purpose === 'relay_gate';
    const geometry = isRelayRebuild
      ? buildRelayGateGeometry(factionId)
      : buildFactionStructureGeometry(blueprintId);
    const mesh = new THREE.Mesh(geometry, this.surfaceMaterial);
    mesh.name = built.id;
    mesh.position.set(px, py, pz);
    mesh.rotation.set(built.rotation[0], built.rotation[1], built.rotation[2]);
    mesh.scale.set(sxScale, syScale, szScale);
    sector.group.add(mesh);

    const wallCollider = MeshWallCollider.fromMesh(mesh, built.id);
    const bounds = !wallCollider.worldBounds.isEmpty()
      ? wallCollider.worldBounds.clone()
      : computeMeshWorldBounds(mesh);

    const resolvedKind: StructuralKind = isRelayRebuild ? 'relay_gate' : bpSpec.kind;
    const partSpec: DestructiblePartSpec = {
      id: built.id,
      kind: resolvedKind,
      geometry,
      position: [px, py, pz],
      rotation: [built.rotation[0], built.rotation[1], built.rotation[2]],
      bounds,
      maxHp: isRelayRebuild ? 110 : bpSpec.maxHp,
      supportParentId: null,
      parcelId: built.parcelId || null,
      plateId: null,
      factionId,
      relayGate: isRelayRebuild
        ? {
            gateId: built.id,
            factionId,
            spawnPoint: [px, py + 17.5 * syScale, pz],
            sx: sector.sx,
            sz: sector.sz,
          }
        : undefined,
      baseColor: bpSpec.baseColor,
      glowColor: bpSpec.glowColor,
    };

    const mounted: MountedDestructiblePart = {
      spec: partSpec,
      mesh,
      wallCollider,
      sx: sector.sx,
      sz: sector.sz,
      destroyed: false,
    };
    sector.destructibleParts.set(built.id, mounted);
    sector.structuralNodes.push({
      id: built.id,
      kind: resolvedKind,
      bounds,
      supportParentId: null,
    });

    if (parcel) {
      parcel.state = 'occupied';
    }

    return mounted;
  }

  private mountPersistedRecord(
    sx: number,
    sz: number,
    entry:
      | { kind: 'built'; record: BuiltStructureRecord }
      | { kind: 'graft'; record: GraftedAdditionRecord },
    persist: boolean,
  ): MountedDestructiblePart | null {
    const nodeId = entry.kind === 'built' ? entry.record.id : entry.record.graftId;
    if (persist) {
      if (entry.kind === 'built') this.deltaLog.recordBuiltStructure(sx, sz, entry.record);
      else this.deltaLog.recordGraftedAddition(sx, sz, entry.record);
    }
    const sector = this.activeSectors.get(sectorKey(sx, sz));
    if (!sector || this.deltaLog.isNodeDestroyed(sx, sz, nodeId)) {
      return null;
    }
    return entry.kind === 'built'
      ? this.mountBuiltStructureIntoSector(sector, entry.record)
      : this.mountGraftIntoSector(sector, entry.record);
  }

  /**
   * Materializes a newly built faction structure into an active sector (if loaded)
   * and persists it in SectorDeltaLog so it survives streaming unload/reload.
   */
  spawnBuiltStructure(
    sx: number,
    sz: number,
    built: BuiltStructureRecord,
    persist = true,
  ): MountedDestructiblePart | null {
    return this.mountPersistedRecord(sx, sz, { kind: 'built', record: built }, persist);
  }

  private countLiveGraftsForHost(sector: SectorRecord, hostKey: string): number {
    let count = 0;
    for (const part of sector.destructibleParts.values()) {
      if (part.destroyed || !part.spec.id.startsWith('graft_')) continue;
      if (
        part.spec.supportParentId === hostKey ||
        part.spec.megastructureId === hostKey ||
        (part.spec.supportParentIds?.includes(hostKey) ?? false)
      ) {
        count++;
      }
    }
    return count;
  }

  private mountGraftIntoSector(
    sector: SectorRecord,
    graft: GraftedAdditionRecord,
  ): MountedDestructiblePart | null {
    if (sector.destructibleParts.has(graft.graftId)) {
      return sector.destructibleParts.get(graft.graftId) ?? null;
    }
    // Never mount an orphaned graft if its host column/tower has already been destroyed
    if (!this.isSupportNodeLive(sector, graft.hostNodeId)) {
      return null;
    }

    const safeScale = Math.max(0.45, Math.min(2.0, graft.scale || 1.0));
    const normalized: GraftedAdditionRecord =
      safeScale === graft.scale ? graft : { ...graft, scale: safeScale };
    const built = buildCrossFactionGraftPart(normalized);

    const mesh = new THREE.Mesh(built.geometry, this.surfaceMaterial);
    mesh.name = graft.graftId;
    mesh.position.set(graft.position[0], graft.position[1], graft.position[2]);
    mesh.rotation.set(0, graft.yaw, 0);
    mesh.scale.setScalar(safeScale);
    sector.group.add(mesh);

    const wallCollider = MeshWallCollider.fromMesh(mesh, graft.graftId);
    const bounds = !wallCollider.worldBounds.isEmpty()
      ? wallCollider.worldBounds.clone()
      : computeMeshWorldBounds(mesh);

    const hasPlates = built.worldPlatePolygons.length > 0;
    const plateId = hasPlates ? graft.graftId : null;
    for (const poly of built.worldPlatePolygons) {
      const col = createPlateCollider(poly, 'plate', sector.biomeId, graft.graftId);
      if (col) {
        sector.plateColliders.push(col);
      }
    }

    const partSpec: DestructiblePartSpec = {
      id: graft.graftId,
      kind: built.kind,
      geometry: built.geometry,
      position: [graft.position[0], graft.position[1], graft.position[2]],
      rotation: [0, graft.yaw, 0],
      bounds,
      maxHp: built.maxHp,
      supportParentId: graft.hostNodeId,
      supportParentIds: [graft.hostNodeId],
      minSupportsRequired: 1,
      buildStage: 4,
      megastructureId: graft.hostMegastructureId,
      parcelId: null,
      plateId,
      factionId: graft.factionId,
      baseColor: built.baseColor,
      glowColor: built.glowColor,
    };

    const mounted: MountedDestructiblePart = {
      spec: partSpec,
      mesh,
      wallCollider,
      sx: sector.sx,
      sz: sector.sz,
      destroyed: false,
    };

    sector.destructibleParts.set(graft.graftId, mounted);
    sector.structuralNodes.push({
      id: graft.graftId,
      kind: built.kind,
      bounds,
      supportParentId: graft.hostNodeId,
      supportParentIds: [graft.hostNodeId],
      minSupportsRequired: 1,
      buildStage: 4,
      megastructureId: graft.hostMegastructureId,
    });

    if (graft.hostMegastructureId) {
      const mega = sector.megastructures.find((m) => m.id === graft.hostMegastructureId);
      if (mega) {
        mega.graftCount = this.countLiveGraftsForHost(sector, mega.id);
      }
    }

    return mounted;
  }

  /**
   * Mounts a live cross-faction architectural graft (`cantilever_wing`, `buttress_fin_array`,
   * `overlook_deck_ramp`, or `faction_spire_crown`) onto a host column/tower, wires its
   * `MeshWallCollider`, `PlateCollider`s, and `supportParentIds`, and persists it in `SectorDeltaLog`.
   */
  mountGrandPlanAddition(
    sx: number,
    sz: number,
    record: GraftedAdditionRecord,
    persist = true,
  ): MountedDestructiblePart | null {
    return this.mountPersistedRecord(sx, sz, { kind: 'graft', record }, persist);
  }

  /**
   * Advances a staged enterable megastructure (`currentStage < 4`) by one stage (`nextStage`),
   * mounting all pending `DestructiblePartSpec`s & `PlateCollider`s live with exact
   * `MeshWallCollider`s, optional cross-faction glow tinting, and `SectorDeltaLog` persistence.
   */
  advanceMegastructureStage(
    megastructureId: string,
    builderFactionId?: FactionId,
  ): StageAdvanceResult {
    let targetSector: SectorRecord | null = null;
    let targetMega: MegastructureMeta | null = null;
    for (const sector of this.activeSectors.values()) {
      const found = sector.megastructures.find((m) => m.id === megastructureId);
      if (found) {
        targetSector = sector;
        targetMega = found;
        break;
      }
    }

    if (!targetSector || !targetMega || targetMega.currentStage >= 4) {
      const stage = targetMega?.currentStage ?? 4;
      return {
        advanced: false,
        megastructureId,
        previousStage: stage,
        newStage: stage,
        mountedPartIds: [],
        mountedPlateCount: 0,
      };
    }

    const previousStage = targetMega.currentStage;
    const nextStage = Math.min(4, previousStage + 1) as 2 | 3 | 4;
    const nativeFaction = biomeToOwnerFaction(targetMega.biomeId);
    const isCrossFaction = Boolean(builderFactionId && builderFactionId !== nativeFaction);
    const mountedPartIds: string[] = [];
    const mountedPlateIds = new Set<string>();

    const remainingPending: DestructiblePartSpec[] = [];
    const stageBatch: DestructiblePartSpec[] = [];
    for (const part of targetSector.pendingGrandPlanParts) {
      if (part.megastructureId === megastructureId && (part.buildStage ?? 0) <= nextStage) {
        stageBatch.push(part);
      } else {
        remainingPending.push(part);
      }
    }
    targetSector.pendingGrandPlanParts = remainingPending;

    for (const part of stageBatch) {
      if (this.deltaLog.isNodeDestroyed(targetSector.sx, targetSector.sz, part.id)) {
        part.geometry.dispose();
        continue;
      }

      // Skip floating roof/deck parts if their required lower-tier supports were already demolished
      const parents = part.supportParentIds;
      if (parents && parents.length > 0) {
        let liveSupports = 0;
        for (const pid of parents) {
          if (this.isSupportNodeLive(targetSector, pid)) liveSupports++;
        }
        const required = Math.max(1, Math.min(part.minSupportsRequired ?? 1, parents.length));
        if (liveSupports < required) {
          part.geometry.dispose();
          continue;
        }
      }

      if (isCrossFaction && builderFactionId) {
        recolorGeometryGlowForFaction(part.geometry, builderFactionId);
        part.factionId = builderFactionId;
        part.baseColor = FACTION_DEFINITIONS[builderFactionId].baseColor;
        part.glowColor = FACTION_DEFINITIONS[builderFactionId].glowColor;
      }

      const mounted = this.createMountedDestructiblePart(
        targetSector.group,
        part,
        targetSector.sx,
        targetSector.sz,
      );
      targetSector.destructibleParts.set(part.id, mounted);
      targetSector.structuralNodes.push({
        id: part.id,
        kind: part.kind,
        bounds: part.bounds,
        supportParentId: part.supportParentId,
        supportParentIds: part.supportParentIds,
        minSupportsRequired: part.minSupportsRequired,
        buildStage: part.buildStage,
        megastructureId: part.megastructureId,
      });
      mountedPartIds.push(part.id);
      if (part.plateId) {
        mountedPlateIds.add(part.plateId);
      }
    }

    // Move matching PlateColliders for newly materialized decks/ramps into live sector plates
    let mountedPlateCount = 0;
    if (mountedPlateIds.size > 0) {
      const stillPendingPlates: PlateCollider[] = [];
      for (const plate of targetSector.pendingGrandPlanPlates) {
        if (plate.plateId && mountedPlateIds.has(plate.plateId)) {
          targetSector.plateColliders.push(plate);
          mountedPlateCount++;
        } else {
          stillPendingPlates.push(plate);
        }
      }
      targetSector.pendingGrandPlanPlates = stillPendingPlates;
    }

    targetMega.currentStage = nextStage;
    if (isCrossFaction && builderFactionId) {
      targetMega.hybridFactionId = builderFactionId;
    }
    this.deltaLog.setGrandPlanStage(megastructureId, nextStage, builderFactionId);

    return {
      advanced: true,
      megastructureId,
      previousStage,
      newStage: nextStage,
      mountedPartIds,
      mountedPlateCount,
      hybridFactionId: targetMega.hybridFactionId,
    };
  }

  /**
   * Lists all actionable Grand Plan targets across currently loaded sectors:
   * 1. Staged megastructures with `currentStage < 4` (ready for next-stage construction).
   * 2. Existing megastructures & tall standing towers eligible for a Cross-Faction Graft
   *    (capped at `MAX_GRAFTS_PER_HOST = 2` grafts per host to keep skylines sculptural).
   */
  getGrandPlanTargetsInActiveSectors(): GrandPlanTarget[] {
    const out: GrandPlanTarget[] = [];

    for (const sector of this.activeSectors.values()) {
      const nativeFactionId = biomeToOwnerFaction(sector.biomeId);

      // 1. Staged megastructures with remaining pending stages (1..3 -> 4)
      for (const mega of sector.megastructures) {
        const liveGrafts = this.countLiveGraftsForHost(sector, mega.id);
        mega.graftCount = liveGrafts;

        if (mega.currentStage < 4) {
          const nextStage = Math.min(4, mega.currentStage + 1) as 2 | 3 | 4;
          const nextParts = sector.pendingGrandPlanParts.filter(
            (p) => p.megastructureId === mega.id && (p.buildStage ?? 0) <= nextStage,
          );
          if (nextParts.length > 0) {
            let sumX = 0;
            let sumY = 0;
            let sumZ = 0;
            for (const p of nextParts) {
              sumX += p.position[0];
              sumY += p.position[1];
              sumZ += p.position[2];
            }
            const inv = 1 / nextParts.length;
            out.push({
              id: mega.id,
              kind: 'stage_expansion',
              sx: sector.sx,
              sz: sector.sz,
              biomeId: mega.biomeId,
              nativeFactionId,
              megastructureId: mega.id,
              currentStage: mega.currentStage,
              nextStage,
              existingGraftCount: liveGrafts,
              anchorPosition: [sumX * inv, sumY * inv, sumZ * inv],
              yaw: mega.dna.yaw,
              label: `${formatMegastructureLabel(mega.dna)} · STAGE ${mega.currentStage}/4`,
            });
          }
        }

        // 2a. Graftable existing megastructures (bolting onto a live Stage-0 outer structural pillar)
        if (liveGrafts < MAX_GRAFTS_PER_HOST) {
          const hostPillars = Array.from(sector.destructibleParts.values()).filter(
            (p) =>
              !p.destroyed &&
              p.spec.megastructureId === mega.id &&
              p.spec.kind === 'pillar' &&
              p.spec.buildStage === 0,
          );
          if (hostPillars.length > 0) {
            const picked = hostPillars[liveGrafts % hostPillars.length]!;
            const placement = computeGraftAttachment(
              picked.spec.bounds,
              mega.biomeId,
              liveGrafts,
              mixHash32(this.seed ^ (sector.sx * 73856093) ^ (sector.sz * 19349663) ^ liveGrafts),
            );
            out.push({
              id: `graft_slot_${picked.spec.id}_${liveGrafts}`,
              kind: 'cross_faction_graft',
              sx: sector.sx,
              sz: sector.sz,
              biomeId: mega.biomeId,
              nativeFactionId,
              megastructureId: mega.id,
              hostNodeId: picked.spec.id,
              graftKind: placement.graftKind,
              existingGraftCount: liveGrafts,
              anchorPosition: placement.position,
              yaw: placement.yaw,
              label: `${GRAFT_KIND_LABELS[placement.graftKind]} · ${formatMegastructureLabel(mega.dna)}`,
            });
          }
        }
      }

      // 2b. Graftable standing skyline towers/monoliths (1 representative candidate per sector)
      let addedTowerTarget = false;
      for (const part of sector.destructibleParts.values()) {
        if (addedTowerTarget) break;
        if (part.destroyed || part.spec.megastructureId) continue;
        if (part.spec.id.startsWith('graft_')) continue;
        if (
          part.spec.kind !== 'tower' &&
          part.spec.kind !== 'monolith' &&
          part.spec.kind !== 'pylon'
        ) {
          continue;
        }
        const height = part.spec.bounds.max.y - part.spec.bounds.min.y;
        if (height < 11.5) continue;

        const hostGrafts = this.countLiveGraftsForHost(sector, part.spec.id);
        if (hostGrafts >= MAX_GRAFTS_PER_HOST) continue;

        const placement = computeGraftAttachment(
          part.spec.bounds,
          sector.biomeId,
          hostGrafts,
          mixHash32(this.seed ^ (sector.sx * 19349663) ^ (sector.sz * 83492791) ^ hostGrafts),
        );
        out.push({
          id: `graft_slot_${part.spec.id}_${hostGrafts}`,
          kind: 'cross_faction_graft',
          sx: sector.sx,
          sz: sector.sz,
          biomeId: sector.biomeId,
          nativeFactionId: part.spec.factionId ?? nativeFactionId,
          hostNodeId: part.spec.id,
          graftKind: placement.graftKind,
          existingGraftCount: hostGrafts,
          anchorPosition: placement.position,
          yaw: placement.yaw,
          label: `${GRAFT_KIND_LABELS[placement.graftKind]} · SKYLINE`,
        });
        addedTowerTarget = true;
      }
    }

    return out;
  }

  private disposeSectorRecord(record: SectorRecord): void {
    this.worldRoot.remove(record.group);
    record.staticMesh.geometry.dispose();
    record.abyssMesh?.geometry.dispose();
    record.riftPlumesMesh?.geometry.dispose();
    for (const bumper of record.elasticBumpers) {
      this.elasticBumperById.delete(bumper.meta.id);
      bumper.mesh.geometry.dispose();
    }
    record.elasticBumpers.length = 0;
    for (const item of record.landmarkMeshes) {
      item.mesh.geometry.dispose();
    }
    for (const part of record.destructibleParts.values()) {
      part.mesh.geometry.dispose();
    }
    record.destructibleParts.clear();
    for (const pending of record.pendingGrandPlanParts) {
      pending.geometry.dispose();
    }
    record.pendingGrandPlanParts.length = 0;
    record.pendingGrandPlanPlates.length = 0;
  }

  private updateMotes(elapsedTime: number, playerPos: THREE.Vector3): void {
    if (this.motes.length === 0) return;

    const uTime = this.moteMaterial.uniforms['uTime'];
    if (uTime && typeof uTime.value === 'number') {
      uTime.value = elapsedTime;
    }

    // Smoothly tint drifting motes to match the blended biome aurora color
    const uColor = this.moteMaterial.uniforms['uColor'];
    if (uColor && uColor.value instanceof THREE.Color) {
      const atmo = blendBiomeAtmosphere(playerPos.x, playerPos.z, this.seed);
      uColor.value.set(atmo.auroraColor);
    }

    const halfXZ = MOTE_VOLUME_XZ * 0.5;
    const wrap = (val: number, span: number): number => {
      const m = ((val % span) + span) % span;
      return m - span * 0.5;
    };

    for (let i = 0; i < this.motes.length; i++) {
      const p = this.motes[i]!;
      const wx =
        playerPos.x +
        wrap(p.ox + Math.sin(elapsedTime * 0.35 + p.driftPhase) * 3.5 - playerPos.x, MOTE_VOLUME_XZ);
      const wz =
        playerPos.z +
        wrap(p.oz + Math.cos(elapsedTime * 0.28 + p.driftPhase) * 3.5 - playerPos.z, MOTE_VOLUME_XZ);
      const wy =
        Math.max(ABYSS_Y + 6, playerPos.y - 12) +
        (((p.oy + elapsedTime * p.riseSpeed) % MOTE_VOLUME_Y) + MOTE_VOLUME_Y) % MOTE_VOLUME_Y;

      // Keep motes slightly outside immediate camera bubble so they frame the vista cleanly
      const dx = wx - playerPos.x;
      const dz = wz - playerPos.z;
      const pushX = Math.abs(dx) < halfXZ ? wx : playerPos.x + Math.sign(dx) * halfXZ;
      const pushZ = Math.abs(dz) < halfXZ ? wz : playerPos.z + Math.sign(dz) * halfXZ;

      this.moteDummy.position.set(pushX, wy, pushZ);
      this.moteDummy.rotation.set(0, elapsedTime * 0.4 + p.driftPhase, elapsedTime * 0.25);
      this.moteDummy.scale.setScalar(p.scale);
      this.moteDummy.updateMatrix();
      this.moteMesh.setMatrixAt(i, this.moteDummy.matrix);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
  }

  private visitSectorColliders(
    record: SectorRecord,
    visit: (collider: MeshWallCollider) => void,
  ): void {
    visit(record.staticWallCollider);
    for (const part of record.destructibleParts.values()) {
      if (part.destroyed) continue;
      visit(part.wallCollider);
    }
    for (const bumper of record.elasticBumpers) {
      visit(bumper.wallCollider);
    }
  }

  /**
   * Iterates all live MeshWallColliders (`staticWallCollider` + live `destructibleParts`
   * + live `elasticBumpers`) in the 3x3 sector neighborhood around world `(x, z)`, pruning
   * neighbor sectors that are outside `edgeMargin` when provided.
   */
  private forEachNeighborhoodCollider(
    x: number,
    z: number,
    visit: (collider: MeshWallCollider) => void,
    edgeMargin?: number,
  ): void {
    const sx = worldToSectorCoord(x);
    const sz = worldToSectorCoord(z);
    if (edgeMargin !== undefined) {
      const half = SECTOR_SIZE * 0.5;
      const localX = x - sx * SECTOR_SIZE;
      const localZ = z - sz * SECTOR_SIZE;
      const dxs: number[] = [0];
      if (localX > half - edgeMargin) dxs.push(1);
      else if (localX < -half + edgeMargin) dxs.push(-1);
      const dzs: number[] = [0];
      if (localZ > half - edgeMargin) dzs.push(1);
      else if (localZ < -half + edgeMargin) dzs.push(-1);

      for (const dx of dxs) {
        for (const dz of dzs) {
          const record = this.activeSectors.get(sectorKey(sx + dx, sz + dz));
          if (record) this.visitSectorColliders(record, visit);
        }
      }
      return;
    }

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const record = this.activeSectors.get(sectorKey(sx + dx, sz + dz));
        if (record) this.visitSectorColliders(record, visit);
      }
    }
  }

  /**
   * Samples the lowest live downward-facing ceiling directly above `(x, y, z)` within
   * horizontal cylinder `radius` and vertical window `[y + 0.35, y + maxSearchHeight]`.
   */
  sampleCeiling(
    x: number,
    y: number,
    z: number,
    radius = 0.85,
    maxSearchHeight = DEFAULT_CEILING_SEARCH_HEIGHT,
    ignoreSourceId?: string,
  ): CeilingSample | null {
    let bestHeight = Infinity;
    let bestNormalX = 0;
    let bestNormalY = -1;
    let bestNormalZ = 0;
    let bestSourceId = '';

    this.forEachNeighborhoodCollider(
      x,
      z,
      (collider) => {
        if (ignoreSourceId !== undefined && collider.sourceId === ignoreSourceId) return;
        const hit = collider.sampleCeiling(x, y, z, radius, maxSearchHeight);
        if (hit && hit.height < bestHeight) {
          bestHeight = hit.height;
          bestNormalX = hit.normalX;
          bestNormalY = hit.normalY;
          bestNormalZ = hit.normalZ;
          bestSourceId = hit.sourceId;
        }
      },
      48,
    );

    if (!Number.isFinite(bestHeight)) return null;
    return {
      height: bestHeight,
      normal: new THREE.Vector3(bestNormalX, bestNormalY, bestNormalZ).normalize(),
      sourceId: bestSourceId,
    };
  }

  /**
   * Iterates all live MeshWallColliders (`staticWallCollider` + live `destructibleParts`
   * + live `elasticBumpers`) in every active sector whose padded XZ footprint overlaps the
   * segment `(ox, oz) -> (ex, ez)`. Prevents missed hits when rays straddle sector boundaries.
   */
  private forEachRaySegmentCollider(
    ox: number,
    oz: number,
    ex: number,
    ez: number,
    visit: (collider: MeshWallCollider) => void,
  ): void {
    const pad = 24;
    const minSx = worldToSectorCoord(Math.min(ox, ex) - pad);
    const maxSx = worldToSectorCoord(Math.max(ox, ex) + pad);
    const minSz = worldToSectorCoord(Math.min(oz, ez) - pad);
    const maxSz = worldToSectorCoord(Math.max(oz, ez) + pad);

    for (let sx = minSx; sx <= maxSx; sx++) {
      for (let sz = minSz; sz <= maxSz; sz++) {
        const record = this.activeSectors.get(sectorKey(sx, sz));
        if (record) this.visitSectorColliders(record, visit);
      }
    }
  }

  /**
   * Zero-allocation two-sided raycast against ALL live rendered solid geometry
   * (`staticWallCollider` + live `destructibleParts` + live `elasticBumpers`) across all
   * overlapping active sectors, writing closest distance and oriented unit normal into `out`.
   */
  raycastSolidInto(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    out: SolidRaycastHitScratch,
    includeCeilings = true,
    includeSurfaces = true,
    ignoreSourceId?: string,
  ): boolean {
    const dirLenSq = dir.lengthSq();
    if (maxDist <= 1e-4 || dirLenSq < 1e-12) return false;

    const invLen = 1 / Math.sqrt(dirLenSq);
    this.scratchLosDir.set(dir.x * invLen, dir.y * invLen, dir.z * invLen);
    const endX = origin.x + this.scratchLosDir.x * maxDist;
    const endZ = origin.z + this.scratchLosDir.z * maxDist;

    let bestDist = maxDist;
    let hitFound = false;
    const tmpHit: SolidRaycastHitScratch = { distance: 0, nx: 0, ny: 1, nz: 0 };

    this.forEachRaySegmentCollider(origin.x, origin.z, endX, endZ, (collider) => {
      if (ignoreSourceId !== undefined && collider.sourceId === ignoreSourceId) return;
      if (
        collider.raycastInto(
          origin,
          this.scratchLosDir,
          bestDist,
          tmpHit,
          includeCeilings,
          includeSurfaces,
        ) &&
        tmpHit.distance > 1e-4 &&
        tmpHit.distance < bestDist
      ) {
        bestDist = tmpHit.distance;
        out.distance = tmpHit.distance;
        out.nx = tmpHit.nx;
        out.ny = tmpHit.ny;
        out.nz = tmpHit.nz;
        hitFound = true;
      }
    });

    return hitFound;
  }

  /**
   * Raycasts against ALL live rendered solid geometry (`staticWallCollider` + live
   * `destructibleParts` + live `elasticBumpers`) — walls, ceilings/undersides, and upward
   * roofs/decks/bridges/mountain crests/terrain — across every active sector overlapping the
   * ray segment. Used for indoor camera-boom occlusion pull-in, projectile collision, and LOS.
   */
  raycastWalls(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings = true,
    includeSurfaces = true,
    ignoreSourceId?: string,
  ): { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const hit: SolidRaycastHitScratch = { distance: 0, nx: 0, ny: 1, nz: 0 };
    if (
      !this.raycastSolidInto(
        origin,
        dir,
        maxDist,
        hit,
        includeCeilings,
        includeSurfaces,
        ignoreSourceId,
      )
    ) {
      return null;
    }
    return {
      distance: hit.distance,
      point: new THREE.Vector3(
        origin.x + this.scratchLosDir.x * hit.distance,
        origin.y + this.scratchLosDir.y * hit.distance,
        origin.z + this.scratchLosDir.z * hit.distance,
      ),
      normal: new THREE.Vector3(hit.nx, hit.ny, hit.nz),
    };
  }

  /**
   * Zero-allocation solid-geometry raycast returning only the closest hit distance in
   * `(1e-4, maxDist]` across walls, ceilings, roofs/decks, destructibles, and bumpers in all
   * overlapping active sectors, or `-1` when unobstructed.
   */
  raycastSolidDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    includeCeilings = true,
    includeSurfaces = true,
    ignoreSourceId?: string,
  ): number {
    const dirLenSq = dir.lengthSq();
    if (maxDist <= 1e-4 || dirLenSq < 1e-12) return -1;

    const invLen = 1 / Math.sqrt(dirLenSq);
    this.scratchLosDir.set(dir.x * invLen, dir.y * invLen, dir.z * invLen);
    const endX = origin.x + this.scratchLosDir.x * maxDist;
    const endZ = origin.z + this.scratchLosDir.z * maxDist;

    let bestDist = maxDist;
    let hitFound = false;

    this.forEachRaySegmentCollider(origin.x, origin.z, endX, endZ, (collider) => {
      if (ignoreSourceId !== undefined && collider.sourceId === ignoreSourceId) return;
      const d = collider.raycastDistance(
        origin,
        this.scratchLosDir,
        bestDist,
        includeCeilings,
        includeSurfaces,
      );
      if (d > 1e-4 && d < bestDist) {
        bestDist = d;
        hitFound = true;
      }
    });

    return hitFound ? bestDist : -1;
  }

  private activePerimeterExtent = GRID_PERIMETER_BARRIER_EXTENT;
  private activeOverheadCeilingAgl: number | null = null;
  private activeOverheadCeilingWorldY: number | null = null;

  /**
   * Configures the active playable perimeter half-extent (`±300m / ±600m / ±1200m` in competitive
   * arenas or `±1600m` open world), optional overhead energy ceiling AGL (`~65m` or `null`), and
   * optional unified world ceiling elevation (`overheadCeilingWorldY`) synced 1:1 with the visual ceiling.
   */
  setActiveArenaBounds(
    halfExtent: number = GRID_PERIMETER_BARRIER_EXTENT,
    overheadCeilingAgl: number | null = null,
    overheadCeilingWorldY: number | null = null,
  ): void {
    this.activePerimeterExtent =
      Number.isFinite(halfExtent) && halfExtent > 0
        ? Math.max(120, Math.min(GRID_PERIMETER_BARRIER_EXTENT, halfExtent))
        : GRID_PERIMETER_BARRIER_EXTENT;
    this.activeOverheadCeilingAgl =
      overheadCeilingAgl !== null && Number.isFinite(overheadCeilingAgl) && overheadCeilingAgl > 0
        ? overheadCeilingAgl
        : null;
    this.activeOverheadCeilingWorldY =
      overheadCeilingWorldY !== null &&
      Number.isFinite(overheadCeilingWorldY) &&
      overheadCeilingWorldY > 0
        ? overheadCeilingWorldY
        : null;
  }

  getActivePerimeterExtent(): number {
    return this.activePerimeterExtent;
  }

  getOverheadCeilingAgl(): number | null {
    return this.activeOverheadCeilingAgl;
  }

  getOverheadCeilingWorldY(): number | null {
    return this.activeOverheadCeilingWorldY;
  }

  /**
   * Single canonical solid-world entity movement resolver shared by all autonomous actors,
   * AI pilots, quanta shards, debris, and world movers. Zero-allocation when `out` is reused.
   */
  moveEntity(
    position: THREE.Vector3,
    delta: THREE.Vector3,
    opts: MoveEntityOptions,
    out?: MoveEntityResult,
  ): MoveEntityResult {
    return resolveEntityMove(this, position, delta, opts, out);
  }

  /**
   * Single canonical solid-world projectile collision step shared by all player and NPC weapons.
   */
  stepProjectile(
    prevPos: THREE.Vector3,
    nextPos: THREE.Vector3,
    opts?: StepProjectileOptions,
    out?: StepProjectileResult,
  ): StepProjectileResult {
    return resolveProjectileStep(this, prevPos, nextPos, opts, out);
  }

  /**
   * Unified, allocation-free line-of-sight query across ALL solid world geometry:
   * - Walls, tunnel liners, portal headwalls, buildings, pillars, landmarks & Relay Gates
   * - Tunnel vaulted ceilings, building undersides & overhangs (`ny <= -0.45`)
   * - Flat building roofs, bridges, megastructure decks & mountain crests (`ny >= 0.70`)
   * - Analytical terrain hills & narrow ridges via a fine ~6m heightfield march (4..24 samples)
   *
   * Never blindly passes close-range cover (`<= 3m`): only trivially clears `dist <= 0.15m`,
   * and shrinks `targetMargin` automatically at close range so thin walls always block.
   */
  hasLineOfSight(
    from: THREE.Vector3,
    to: THREE.Vector3,
    targetMargin = 0.65,
    ignoreSourceId?: string,
  ): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.15) return true;

    const invDist = 1 / dist;
    const dirX = dx * invDist;
    const dirY = dy * invDist;
    const dirZ = dz * invDist;

    const startOffset = Math.min(0.05, dist * 0.1);
    const effectiveMargin = Math.min(Math.max(0, targetMargin), dist * 0.25);
    const rayLen = dist - startOffset - effectiveMargin;
    if (rayLen <= 1e-4) return true;

    this.scratchLosOrigin.set(
      from.x + dirX * startOffset,
      from.y + dirY * startOffset,
      from.z + dirZ * startOffset,
    );
    this.scratchLosDir.set(dirX, dirY, dirZ);

    // 1. Triangle-accurate raycast against all walls, ceilings, roofs, buildings & destructibles
    if (
      this.raycastSolidDistance(
        this.scratchLosOrigin,
        this.scratchLosDir,
        rayLen,
        true,
        true,
        ignoreSourceId,
      ) > 0
    ) {
      return false;
    }

    // 2. Fine analytical terrain-height march (~6m spacing, 4..24 samples) blocking narrow ridges
    //    even across unloaded sector borders. Under tunnels evalBaseTerrainHeight is the road floor,
    //    so valid bore sightlines remain cleanly above groundY + 0.15.
    const steps = Math.max(4, Math.min(24, Math.ceil(rayLen / 6)));
    for (let i = 1; i <= steps; i++) {
      const t = startOffset + (rayLen * i) / (steps + 1);
      const mx = from.x + dirX * t;
      const my = from.y + dirY * t;
      const mz = from.z + dirZ * t;
      if (!isChasmAt(mx, mz, this.seed)) {
        const groundY = evalBaseTerrainHeight(mx, mz, this.seed);
        if (my < groundY + 0.15) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * Samples the drivable surface height, facet normal, surface classification, slope,
   * and dominant biome at world coordinates (x, z).
   * When `referenceY` is provided, partitions candidates around `referenceY` with a live
   * ceiling guard so stacked multi-level floors, ramps, and low overhangs resolve cleanly
   * without teleporting upward through ceilings.
   */
  sampleSurface(x: number, z: number, referenceY?: number, maxStepUp = 1.15): SurfaceSample {
    const biomeId = getDominantBiome(x, z, this.seed);
    const candidates: SurfaceSample[] = [];

    // 1. Elevated spline highway network & octagonal interchanges
    const hw = sampleHighwayAt(x, z, this.seed);
    if (hw) {
      const slope = Math.acos(Math.max(-1, Math.min(1, hw.normal.y)));
      candidates.push({
        height: hw.height,
        normal: hw.normal,
        surfaceType: 'highway',
        slope,
        biomeId,
      });
    }

    // 2. Live drivable cantilevered plates, fractured plazas, ramps & stacked decks
    const sx = worldToSectorCoord(x);
    const sz = worldToSectorCoord(z);
    const localX = x - sx * SECTOR_SIZE;
    const localZ = z - sz * SECTOR_SIZE;
    const edgeMargin = 44;

    const candidateSX: number[] = [sx];
    if (localX > SECTOR_SIZE * 0.5 - edgeMargin) candidateSX.push(sx + 1);
    else if (localX < -SECTOR_SIZE * 0.5 + edgeMargin) candidateSX.push(sx - 1);

    const candidateSZ: number[] = [sz];
    if (localZ > SECTOR_SIZE * 0.5 - edgeMargin) candidateSZ.push(sz + 1);
    else if (localZ < -SECTOR_SIZE * 0.5 + edgeMargin) candidateSZ.push(sz - 1);

    for (const csx of candidateSX) {
      for (const csz of candidateSZ) {
        const record = this.activeSectors.get(sectorKey(csx, csz));
        if (!record) continue;
        for (const plate of record.plateColliders) {
          if (x < plate.minX || x > plate.maxX || z < plate.minZ || z > plate.maxZ) continue;
          if (!pointInConvexXZ(x, z, plate.vertices)) continue;
          const y = (plate.planeD - plate.normal[0] * x - plate.normal[2] * z) / plate.normal[1];
          const normal = new THREE.Vector3(
            plate.normal[0],
            plate.normal[1],
            plate.normal[2],
          );
          const slope = Math.acos(Math.max(-1, Math.min(1, normal.y)));
          candidates.push({
            height: y,
            normal,
            surfaceType: plate.surfaceType,
            slope,
            biomeId,
          });
        }
      }
    }

    // 3. Continuous drivable faceted vector terrain (solid ground everywhere outside intentional chasms)
    const terrain = sampleTerrainSurface(x, z, this.seed);
    if (!terrain.isChasm) {
      const slope = Math.acos(Math.max(-1, Math.min(1, terrain.normal.y)));
      candidates.push({
        height: terrain.height,
        normal: terrain.normal,
        surfaceType: 'canyon',
        slope,
        biomeId: terrain.biomeId,
      });
    }

    if (candidates.length > 0) {
      const pickHighest = (pool: readonly SurfaceSample[]): SurfaceSample => {
        let best = pool[0]!;
        let bestScore = best.height + (best.surfaceType === 'highway' ? 0.35 : 0);
        for (let i = 1; i < pool.length; i++) {
          const cand = pool[i]!;
          const score = cand.height + (cand.surfaceType === 'highway' ? 0.35 : 0);
          if (score > bestScore) {
            best = cand;
            bestScore = score;
          }
        }
        return best;
      };

      if (referenceY !== undefined && Number.isFinite(referenceY)) {
        const belowCut = referenceY + 0.06;
        let stepCap = referenceY + maxStepUp;
        let hasPotentialStepUp = false;
        for (let i = 0; i < candidates.length; i++) {
          const h = candidates[i]!.height;
          if (h > belowCut && h <= stepCap) {
            hasPotentialStepUp = true;
            break;
          }
        }

        // Only pay ceiling-guard cost when a candidate floor actually exists in the step-up band
        if (hasPotentialStepUp) {
          const ceiling = this.sampleCeiling(x, referenceY, z, 0.85, maxStepUp + 0.6);
          if (
            ceiling &&
            ceiling.height > referenceY + 0.4 &&
            ceiling.height <= referenceY + maxStepUp + 0.5
          ) {
            stepCap = Math.min(stepCap, ceiling.height - 0.1);
          }
        }

        const belowOrAt: SurfaceSample[] = [];
        const stepUp: SurfaceSample[] = [];

        for (const cand of candidates) {
          if (cand.height <= belowCut) {
            belowOrAt.push(cand);
          } else if (cand.height <= stepCap) {
            stepUp.push(cand);
          }
        }

        const highwayBias = (a: SurfaceSample, b: SurfaceSample): number => {
          if (Math.abs(a.height - b.height) > 0.12) return 0;
          if (a.surfaceType === 'highway' && b.surfaceType === 'canyon') return 0.08;
          if (b.surfaceType === 'highway' && a.surfaceType === 'canyon') return -0.08;
          return 0;
        };

        let bestBelow: SurfaceSample | null = null;
        for (const cand of belowOrAt) {
          if (!bestBelow || cand.height + highwayBias(cand, bestBelow) > bestBelow.height) {
            bestBelow = cand;
          }
        }

        let bestStep: SurfaceSample | null = null;
        for (const cand of stepUp) {
          if (!bestStep || cand.height - highwayBias(cand, bestStep) < bestStep.height) {
            bestStep = cand;
          }
        }

        if (bestStep && bestBelow) {
          if (
            bestBelow.surfaceType === 'highway' &&
            bestStep.surfaceType === 'canyon' &&
            bestStep.height - bestBelow.height <= 0.12 &&
            bestStep.height <= bestBelow.height + 0.08
          ) {
            return bestBelow;
          }
          return bestStep;
        }
        if (bestStep) return bestStep;
        if (bestBelow) return bestBelow;

        // Below all surfaces: return the lowest drivable surface so gravity stays consistent
        let lowest = candidates[0]!;
        for (let i = 1; i < candidates.length; i++) {
          if (candidates[i]!.height < lowest.height) {
            lowest = candidates[i]!;
          }
        }
        return lowest;
      }

      return pickHighest(candidates);
    }

    // 4. Intentional glowing circuit-river chasm abyss floor
    return {
      height: ABYSS_Y,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'abyss',
      slope: 0,
      biomeId,
    };
  }

  /**
   * Resolves horizontal circle collisions directly against live rendered solid wall geometry
   * (`staticMesh` and live visible `destructibleParts` meshes) within the player's vertical
   * span `[y + stepUpClearance, y + playerHeight]`.
   * By design, every solid wall aligns 1:1 with its live rendered triangles and disappears
   * immediately when its backing mesh is hidden or destroyed.
   */
  resolveHorizontalCollision(
    x: number,
    y: number,
    z: number,
    radius: number,
    stepUpClearance = DEFAULT_STEP_UP_CLEARANCE,
    playerHeight = DEFAULT_PLAYER_HEIGHT,
    maxWallNormalY = WALL_NORMAL_Y_MAX,
    ignoreSourceId?: string,
  ): {
    pushX: number;
    pushZ: number;
    normalX: number;
    normalZ: number;
    elasticBumperId?: string;
  } | null {
    const accum = createWallCollisionAccumulator();
    let hitBumperId: string | undefined;

    // Two relaxation passes cleanly settle multi-face corners without snagging or overshoot
    for (let iter = 0; iter < 2; iter++) {
      const prevPushX = accum.pushX;
      const prevPushZ = accum.pushZ;

      this.forEachNeighborhoodCollider(
        x,
        z,
        (collider) => {
          if (ignoreSourceId !== undefined && collider.sourceId === ignoreSourceId) return;
          const beforeX = accum.pushX;
          const beforeZ = accum.pushZ;
          collider.resolveCircle(
            x,
            y,
            z,
            radius,
            accum,
            stepUpClearance,
            playerHeight,
            maxWallNormalY,
          );
          if (
            !hitBumperId &&
            this.elasticBumperById.has(collider.sourceId) &&
            (accum.pushX !== beforeX || accum.pushZ !== beforeZ)
          ) {
            hitBumperId = collider.sourceId;
          }
        },
        48,
      );

      if (
        Math.abs(accum.pushX - prevPushX) < 1e-4 &&
        Math.abs(accum.pushZ - prevPushZ) < 1e-4
      ) {
        break;
      }
    }

    if (accum.maxPen <= 1e-5) return null;
    if (!hitBumperId && accum.hitSourceId && this.elasticBumperById.has(accum.hitSourceId)) {
      hitBumperId = accum.hitSourceId;
    }
    return {
      pushX: accum.pushX,
      pushZ: accum.pushZ,
      normalX: accum.normalX,
      normalZ: accum.normalZ,
      elasticBumperId: hitBumperId,
    };
  }

  /** Lists all live mesh-derived solid wall colliders across active sectors for auditing/testing. */
  getActiveSolidColliders(): MeshWallCollider[] {
    const out: MeshWallCollider[] = [];
    for (const sector of this.activeSectors.values()) {
      if (sector.staticWallCollider.isLive() && sector.staticWallCollider.wallTriangleCount > 0) {
        out.push(sector.staticWallCollider);
      }
      for (const part of sector.destructibleParts.values()) {
        if (!part.destroyed && part.wallCollider.isLive() && part.wallCollider.wallTriangleCount > 0) {
          out.push(part.wallCollider);
        }
      }
      for (const bumper of sector.elasticBumpers) {
        if (bumper.wallCollider.isLive() && bumper.wallCollider.wallTriangleCount > 0) {
          out.push(bumper.wallCollider);
        }
      }
    }
    return out;
  }

  /**
   * Raycasts against active sector destructibles, triangle-accurate static walls & Mirror
   * Monoliths, live Kinetic Elastic Bumpers, animated sky landmarks, drivable fractured plates,
   * elevated highway deck, continuous faceted terrain, and the abyss floor.
   * Classifies every hit as `'destructible'`, `'mirror'`, or `'indestructible'`.
   */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): WorldHit | null {
    const dirLen = dir.length();
    if (dirLen < 1e-6 || maxDist <= 0) return null;

    const normDir = dir.clone().divideScalar(dirLen);
    this.scratchRay.set(origin, normDir);

    let bestDist = maxDist;
    let bestHit: WorldHit | null = null;

    // 1. StructuralNodes, triangle-accurate staticWallCollider (including Mirror Monoliths),
    //    Elastic Bumpers, AnimatedLandmarks, and drivable Plates
    for (const sector of this.activeSectors.values()) {
      for (const node of sector.structuralNodes) {
        // Mirror monoliths are resolved triangle-accurately via staticWallCollider below
        // so bolts bounce off exact 6-sided beveled prism facet normals.
        if (node.kind === 'mirror_monolith') continue;

        const hit = this.scratchRay.intersectBox(node.bounds, this.scratchVec);
        if (!hit) continue;
        const dist = origin.distanceTo(hit);
        if (dist > 1e-4 && dist < bestDist) {
          const isDestructible = sector.destructibleParts.has(node.id);
          bestDist = dist;
          bestHit = {
            point: hit.clone(),
            normal: computeBoxFaceNormal(hit, node.bounds),
            distance: dist,
            structureId: node.id,
            surfaceClass: isDestructible ? 'destructible' : 'indestructible',
          };
        }
      }

      // Triangle-accurate static wall & Mirror Monolith intersection
      const staticHit = sector.staticWallCollider.raycast(origin, normDir, bestDist);
      if (staticHit && staticHit.distance > 1e-4 && staticHit.distance < bestDist) {
        let mirrorNodeId: string | undefined;
        const p = staticHit.point;
        for (const node of sector.structuralNodes) {
          if (node.kind !== 'mirror_monolith') continue;
          const b = node.bounds;
          if (
            p.x >= b.min.x - 0.55 &&
            p.x <= b.max.x + 0.55 &&
            p.y >= b.min.y - 0.55 &&
            p.y <= b.max.y + 0.55 &&
            p.z >= b.min.z - 0.55 &&
            p.z <= b.max.z + 0.55
          ) {
            mirrorNodeId = node.id;
            break;
          }
        }
        bestDist = staticHit.distance;
        bestHit = {
          point: staticHit.point,
          normal: staticHit.normal,
          distance: staticHit.distance,
          structureId: mirrorNodeId,
          surfaceClass: mirrorNodeId ? 'mirror' : 'indestructible',
        };
      }

      for (const bumper of sector.elasticBumpers) {
        const bHit = bumper.wallCollider.raycast(origin, normDir, bestDist);
        if (bHit && bHit.distance > 1e-4 && bHit.distance < bestDist) {
          bestDist = bHit.distance;
          bestHit = {
            point: bHit.point,
            normal: bHit.normal,
            distance: bHit.distance,
            structureId: bumper.meta.id,
            surfaceClass: 'indestructible',
          };
        }
      }

      for (const item of sector.landmarkMeshes) {
        this.scratchSphere.set(item.mesh.position, item.landmark.hitRadius);
        const hit = this.scratchRay.intersectSphere(this.scratchSphere, this.scratchVec);
        if (!hit) continue;
        const dist = origin.distanceTo(hit);
        if (dist > 1e-4 && dist < bestDist) {
          bestDist = dist;
          bestHit = {
            point: hit.clone(),
            normal: hit.clone().sub(item.mesh.position).normalize(),
            distance: dist,
            structureId: item.landmark.nodeId ?? item.landmark.id,
            surfaceClass: item.landmark.nodeId ? 'destructible' : 'indestructible',
          };
        }
      }

      for (const plate of sector.plateColliders) {
        const v = plate.vertices;
        for (let k = 1; k < v.length - 1; k++) {
          const t = intersectRayTriangle(origin, normDir, v[0]!, v[k]!, v[k + 1]!);
          if (t !== null && t < bestDist) {
            bestDist = t;
            bestHit = {
              point: origin.clone().addScaledVector(normDir, t),
              normal: new THREE.Vector3(plate.normal[0], plate.normal[1], plate.normal[2]),
              distance: t,
              structureId: plate.plateId,
              surfaceClass: plate.plateId ? 'destructible' : 'indestructible',
            };
          }
        }
      }
    }

    // 2. Elevated highway deck + continuous faceted terrain intersection (coarse march + binary refinement)
    const sampleGround = (px: number, pz: number): { height: number; normal: THREE.Vector3 } | null => {
      const hw = sampleHighwayAt(px, pz, this.seed);
      const ter = sampleTerrainSurface(px, pz, this.seed);
      if (hw && (ter.isChasm || hw.height >= ter.height)) {
        return { height: hw.height, normal: hw.normal };
      }
      if (!ter.isChasm) {
        return { height: ter.height, normal: ter.normal };
      }
      return null;
    };

    const stepSize = 2.0;
    const marchMax = Math.min(bestDist, maxDist);
    const marchSteps = marchMax > 1e-4 ? Math.max(1, Math.ceil(marchMax / stepSize)) : 0;
    let prevT = 0;
    let prevDiff: number | null = null;

    for (let si = 0; si <= marchSteps; si++) {
      const t = marchSteps > 0 ? Math.min(marchMax, (si / marchSteps) * marchMax) : 0;
      const px = origin.x + normDir.x * t;
      const py = origin.y + normDir.y * t;
      const pz = origin.z + normDir.z * t;
      const gnd = sampleGround(px, pz);
      if (gnd) {
        const diff = py - gnd.height;
        if (prevDiff !== null && prevDiff >= 0 && diff <= 0) {
          let lo = prevT;
          let hi = t;
          let refined = gnd;
          for (let iter = 0; iter < 6; iter++) {
            const mid = (lo + hi) * 0.5;
            const mx = origin.x + normDir.x * mid;
            const my = origin.y + normDir.y * mid;
            const mz = origin.z + normDir.z * mid;
            const mGnd = sampleGround(mx, mz);
            if (mGnd && my - mGnd.height <= 0) {
              hi = mid;
              refined = mGnd;
            } else {
              lo = mid;
            }
          }
          if (hi > 1e-4 && hi < bestDist) {
            bestDist = hi;
            bestHit = {
              point: origin.clone().addScaledVector(normDir, hi),
              normal: refined.normal.clone(),
              distance: hi,
              surfaceClass: 'indestructible',
            };
          }
          break;
        }
        prevDiff = diff;
        prevT = t;
      } else {
        prevDiff = null;
        prevT = t;
      }
    }

    // 3. Analytical abyss floor intersection
    if (normDir.y < -1e-5 && origin.y > ABYSS_Y) {
      const tAbyss = (ABYSS_Y - origin.y) / normDir.y;
      if (tAbyss > 1e-4 && tAbyss < bestDist) {
        bestDist = tAbyss;
        bestHit = {
          point: origin.clone().addScaledVector(normDir, tAbyss),
          normal: new THREE.Vector3(0, 1, 0),
          distance: tAbyss,
          surfaceClass: 'indestructible',
        };
      }
    }

    return bestHit;
  }

  getActiveSectorCount(): number {
    return this.activeSectors.size;
  }

  getPendingBuildCount(): number {
    return this.buildQueue.length;
  }

  getSector(sx: number, sz: number): SectorRecord | undefined {
    return this.activeSectors.get(sectorKey(sx, sz));
  }

  getActiveSectors(): IterableIterator<SectorRecord> {
    return this.activeSectors.values();
  }

  /** Lists all live destructible parts across active sectors with their sector reference. */
  getLiveDestructiblesInActiveSectors(): Array<{ sector: SectorRecord; part: MountedDestructiblePart }> {
    const out: Array<{ sector: SectorRecord; part: MountedDestructiblePart }> = [];
    for (const sector of this.activeSectors.values()) {
      for (const part of sector.destructibleParts.values()) {
        if (!part.destroyed) {
          out.push({ sector, part });
        }
      }
    }
    return out;
  }

  /**
   * Lists both live and silenced/destroyed Faction Relay Gates across active sectors
   * so ActorSystem, Minimap, and WorldMapModal stay 100% synced with world persistence.
   */
  getRelayGatesInActiveSectors(): RelayGateSnapshot[] {
    const out: RelayGateSnapshot[] = [];
    for (const sector of this.activeSectors.values()) {
      const liveParcelIds = new Set<string>();
      for (const part of sector.destructibleParts.values()) {
        if (part.destroyed || part.spec.kind !== 'relay_gate' || !part.spec.relayGate) continue;
        const meta = part.spec.relayGate;
        if (part.spec.parcelId) liveParcelIds.add(part.spec.parcelId);
        out.push({
          gateId: meta.gateId,
          parcelId: part.spec.parcelId ?? '',
          factionId: meta.factionId,
          position: [part.spec.position[0], part.spec.position[1], part.spec.position[2]],
          spawnPoint: meta.spawnPoint,
          sx: meta.sx,
          sz: meta.sz,
          live: true,
          maxHp: part.spec.maxHp,
        });
      }

      // Include silenced/destroyed Relay Gate parcels so maps & runtime state reflect suppression
      for (const parcel of sector.parcels) {
        if (parcel.purpose !== 'relay_gate') continue;
        if (liveParcelIds.has(parcel.id)) continue;
        const defaultGateId = `s_${sector.sx}_${sector.sz}_n_relay_gate`;
        const isDestroyed =
          this.deltaLog.isNodeDestroyed(sector.sx, sector.sz, defaultGateId) ||
          parcel.state === 'cleared';
        if (!isDestroyed) continue;
        out.push({
          gateId: defaultGateId,
          parcelId: parcel.id,
          factionId: biomeToOwnerFaction(sector.biomeId),
          position: [parcel.center[0], parcel.center[1], parcel.center[2]],
          spawnPoint: [parcel.center[0], parcel.center[1] + 17.5, parcel.center[2]],
          sx: sector.sx,
          sz: sector.sz,
          live: false,
          maxHp: 110,
        });
      }
    }
    return out;
  }

  /** Lists all static high-sheen Mirror Monolith structural nodes across active sectors. */
  getMirrorMonolithsInActiveSectors(): Array<{ sector: SectorRecord; node: StructuralNode }> {
    const out: Array<{ sector: SectorRecord; node: StructuralNode }> = [];
    for (const sector of this.activeSectors.values()) {
      for (const node of sector.structuralNodes) {
        if (node.kind === 'mirror_monolith') {
          out.push({ sector, node });
        }
      }
    }
    return out;
  }

  /** Lists all cleared (or optional anchor) parcels across active sectors. */
  getClearedParcelsInActiveSectors(
    includeAnchors = false,
  ): Array<{ sector: SectorRecord; parcel: SpatialParcel }> {
    const out: Array<{ sector: SectorRecord; parcel: SpatialParcel }> = [];
    for (const sector of this.activeSectors.values()) {
      for (const parcel of sector.parcels) {
        if (parcel.state === 'cleared' || (includeAnchors && parcel.state === 'anchor')) {
          out.push({ sector, parcel });
        }
      }
    }
    return out;
  }

  /** Resolves the owning faction of a live destructible part or animated landmark. */
  getStructureOwnerFaction(nodeId: string): FactionId | null {
    const foundPart = this.findDestructibleById(nodeId);
    if (foundPart) {
      return foundPart.part.spec.factionId ?? biomeToOwnerFaction(foundPart.sector.biomeId);
    }
    const foundLm = this.findLandmarkByNodeId(nodeId);
    if (foundLm) {
      return biomeToOwnerFaction(foundLm.sector.biomeId);
    }
    return null;
  }

  private countInSectors(pick: (sector: SectorRecord) => readonly unknown[]): number {
    let total = 0;
    for (const sector of this.activeSectors.values()) {
      total += pick(sector).length;
    }
    return total;
  }

  private collectFromSectors<T>(pick: (sector: SectorRecord) => readonly T[]): T[] {
    const out: T[] = [];
    for (const sector of this.activeSectors.values()) {
      out.push(...pick(sector));
    }
    return out;
  }

  getTotalParcels(): number {
    return this.countInSectors((s) => s.parcels);
  }

  getAllParcels(): SpatialParcel[] {
    return this.collectFromSectors((s) => s.parcels);
  }

  /** Lists all Mountain Bore Tunnels across currently loaded sectors. */
  getTunnelsInActiveSectors(): MountainTunnelSpec[] {
    return this.collectFromSectors((s) => s.tunnels);
  }

  /** Lists all Colossal Regional Centerpieces across currently loaded sectors. */
  getCenterpiecesInActiveSectors(): RegionalCenterpieceMeta[] {
    return this.collectFromSectors((s) => s.centerpieces);
  }

  getTotalStructuralNodes(): number {
    return this.countInSectors((s) => s.structuralNodes);
  }

  getAllStructuralNodes(): StructuralNode[] {
    return this.collectFromSectors((s) => s.structuralNodes);
  }

  /** Lists all compiled enterable megastructures across currently active streamed sectors. */
  getMegastructuresInActiveSectors(): MegastructureMeta[] {
    return this.collectFromSectors((s) => s.megastructures);
  }

  /** Lists all mounted Relic Shrines across active streamed sectors. */
  getRelicShrinesInActiveSectors(): MountedRelicShrine[] {
    return this.collectFromSectors((s) => s.relicShrines);
  }

  /** Lists all mounted live Kinetic Elastic Repulse Bumpers across active streamed sectors. */
  getElasticBumpersInActiveSectors(): MountedElasticBumper[] {
    return this.collectFromSectors((s) => s.elasticBumpers);
  }

  /** Lists all rift rim plume anchors across active streamed sectors. */
  getRiftRimAnchorsInActiveSectors(): RiftRimAnchor[] {
    return this.collectFromSectors((s) => s.riftRimAnchors);
  }

  /** Returns horizontal distance in meters to the nearest active fault-rift rim anchor (Infinity if none). */
  getNearestRiftDistance(x: number, z: number): number {
    let minSq = Infinity;
    for (const sector of this.activeSectors.values()) {
      for (const a of sector.riftRimAnchors) {
        const dx = a.x - x;
        const dz = a.z - z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minSq) minSq = dSq;
      }
    }
    return Number.isFinite(minSq) ? Math.sqrt(minSq) : Infinity;
  }

  /** Locates the nearest solid non-chasm rim point around chasm impact `(x, z)` for trampoline slingshots. */
  findNearestSolidRim(x: number, z: number): SolidRimPoint | null {
    return findNearestSolidRimPoint(x, z, this.seed);
  }

  /** Lists live and breached Blueprint Vault snapshots across active streamed sectors. */
  getBlueprintVaultsInActiveSectors(): BlueprintVaultSnapshot[] {
    const out: BlueprintVaultSnapshot[] = [];
    for (const sector of this.activeSectors.values()) {
      for (const v of sector.blueprintVaults) {
        const part = sector.destructibleParts.get(v.meta.vaultId);
        const live = Boolean(part && !part.destroyed);
        out.push({
          vaultId: v.meta.vaultId,
          formId: v.meta.formId,
          factionId: v.meta.factionId,
          position: [v.position[0], v.position[1], v.position[2]],
          sx: v.meta.sx,
          sz: v.meta.sz,
          live,
          maxHp: v.maxHp,
        });
      }
    }
    return out;
  }

  /** Marks a mounted Relic Shrine claimed, hiding its floating crystal and pulsing halo. */
  markRelicShrineClaimed(shrineId: string): boolean {
    for (const sector of this.activeSectors.values()) {
      for (const shrine of sector.relicShrines) {
        if (shrine.spec.shrineId !== shrineId) continue;
        shrine.claimed = true;
        shrine.crystalMesh.visible = false;
        shrine.haloMesh.visible = false;
        return true;
      }
    }
    return false;
  }

  /** Synchronizes mounted Relic Shrine visibility against persistent/mode claimed state. */
  syncRelicShrineClaimStates(isClaimed: (shrineId: string) => boolean): void {
    for (const sector of this.activeSectors.values()) {
      for (const shrine of sector.relicShrines) {
        const claimed = isClaimed(shrine.spec.shrineId);
        shrine.claimed = claimed;
        shrine.crystalMesh.visible = !claimed;
        shrine.haloMesh.visible = !claimed;
      }
    }
  }

  /** Finds a live mounted destructible part by its full node ID across active sectors. */
  findDestructibleById(
    nodeId: string,
  ): { sector: SectorRecord; part: MountedDestructiblePart } | null {
    for (const sector of this.activeSectors.values()) {
      const part = sector.destructibleParts.get(nodeId);
      if (part && !part.destroyed) {
        return { sector, part };
      }
    }
    return null;
  }

  /** Finds a live animated sky landmark by its structural nodeId or landmark id. */
  findLandmarkByNodeId(
    nodeId: string,
  ): { sector: SectorRecord; item: { landmark: AnimatedLandmark; mesh: THREE.Mesh }; index: number } | null {
    for (const sector of this.activeSectors.values()) {
      for (let i = 0; i < sector.landmarkMeshes.length; i++) {
        const item = sector.landmarkMeshes[i]!;
        if (item.landmark.nodeId === nodeId || item.landmark.id === nodeId) {
          return { sector, item, index: i };
        }
      }
    }
    return null;
  }

  private isSupportNodeLive(sector: SectorRecord, nodeId: string): boolean {
    const localPart = sector.destructibleParts.get(nodeId);
    if (localPart) return !localPart.destroyed;
    if (this.findDestructibleById(nodeId)) return true;
    return sector.structuralNodes.some((n) => n.id === nodeId);
  }

  /**
   * Returns all live destructible parts whose structural support fails when `destroyedNodeId`
   * is removed. Handles both legacy single-parent (`supportParentId`) and multi-parent DAGs
   * (`supportParentIds` + `minSupportsRequired`, defaulting to 1).
   */
  getSupportChildren(destroyedNodeId: string): MountedDestructiblePart[] {
    const out: MountedDestructiblePart[] = [];
    for (const sector of this.activeSectors.values()) {
      for (const part of sector.destructibleParts.values()) {
        if (part.destroyed) continue;
        const multiParents = part.spec.supportParentIds;
        if (multiParents && multiParents.length > 0) {
          if (!multiParents.includes(destroyedNodeId)) continue;
          let liveSupports = 0;
          for (const pid of multiParents) {
            if (pid === destroyedNodeId) continue;
            if (this.isSupportNodeLive(sector, pid)) {
              liveSupports++;
            }
          }
          const required = Math.max(1, part.spec.minSupportsRequired ?? 1);
          if (liveSupports < required) {
            out.push(part);
          }
          continue;
        }
        if (part.spec.supportParentId === destroyedNodeId) {
          out.push(part);
        }
      }
    }
    return out;
  }

  private removeSectorStructuralNode(sector: SectorRecord, nodeId: string): void {
    const idx = sector.structuralNodes.findIndex((n) => n.id === nodeId);
    if (idx >= 0) {
      sector.structuralNodes.splice(idx, 1);
    }
  }

  /**
   * Detaches a live destructible part from its sector, records persistent destruction
   * in SectorDeltaLog, removes synced StructuralNode & PlateCollider entries, clears
   * its parcel when no live parts remain on that parcel, and transfers mesh ownership
   * to the caller (DestructionSystem).
   */
  detachDestructiblePart(nodeId: string): {
    sector: SectorRecord;
    part: MountedDestructiblePart;
    clearedParcel: SpatialParcel | null;
  } | null {
    const found = this.findDestructibleById(nodeId);
    if (!found) return null;

    const { sector, part } = found;
    part.destroyed = true;
    sector.destructibleParts.delete(nodeId);
    sector.group.remove(part.mesh);

    this.removeSectorStructuralNode(sector, nodeId);
    this.deltaLog.markNodeDestroyed(sector.sx, sector.sz, nodeId);

    if (part.spec.plateId) {
      const plateId = part.spec.plateId;
      this.deltaLog.markPlateDestroyed(sector.sx, sector.sz, plateId);
      for (let i = sector.plateColliders.length - 1; i >= 0; i--) {
        if (sector.plateColliders[i]!.plateId === plateId) {
          sector.plateColliders.splice(i, 1);
        }
      }
    }

    let clearedParcel: SpatialParcel | null = null;
    const parcelId = part.spec.parcelId;
    if (parcelId) {
      let hasRemaining = false;
      for (const other of sector.destructibleParts.values()) {
        if (!other.destroyed && other.spec.parcelId === parcelId) {
          hasRemaining = true;
          break;
        }
      }
      if (!hasRemaining) {
        const parcel = sector.parcels.find((p) => p.id === parcelId) ?? null;
        if (parcel && parcel.state !== 'cleared') {
          parcel.state = 'cleared';
          this.deltaLog.markParcelCleared(sector.sx, sector.sz, parcelId);
          clearedParcel = parcel;
        }
      }
    }

    return { sector, part, clearedParcel };
  }

  /** Detaches a live destructible animated landmark, recording its destruction in SectorDeltaLog. */
  detachLandmarkByNodeId(nodeId: string): {
    sector: SectorRecord;
    landmark: AnimatedLandmark;
    mesh: THREE.Mesh;
  } | null {
    const found = this.findLandmarkByNodeId(nodeId);
    if (!found) return null;

    const { sector, item, index } = found;
    sector.landmarkMeshes.splice(index, 1);
    sector.group.remove(item.mesh);

    const recordNodeId = item.landmark.nodeId ?? item.landmark.id;
    this.removeSectorStructuralNode(sector, recordNodeId);
    this.deltaLog.markNodeDestroyed(sector.sx, sector.sz, recordNodeId);
    return { sector, landmark: item.landmark, mesh: item.mesh };
  }

  /** Finds the nearest live destructible part within `maxDist`, optionally preferring multi-tier bases. */
  getNearbyDestructible(
    origin: THREE.Vector3,
    maxDist = 180,
    preferWithChildren = false,
  ): NearbyDestructibleInfo | null {
    let best: NearbyDestructibleInfo | null = null;
    let bestScore = Infinity;

    for (const sector of this.activeSectors.values()) {
      for (const part of sector.destructibleParts.values()) {
        if (part.destroyed) continue;
        const pos = part.mesh.position;
        const dist = origin.distanceTo(pos);
        if (dist > maxDist) continue;
        let hasChildren = false;
        for (const candidate of sector.destructibleParts.values()) {
          if (
            !candidate.destroyed &&
            (candidate.spec.supportParentId === part.spec.id ||
              (candidate.spec.supportParentIds?.includes(part.spec.id) ?? false))
          ) {
            hasChildren = true;
            break;
          }
        }
        const score = preferWithChildren && hasChildren ? dist * 0.35 : dist;
        if (score < bestScore) {
          bestScore = score;
          best = {
            id: part.spec.id,
            kind: part.spec.kind,
            position: pos.clone(),
            distance: dist,
            hasChildren,
          };
        }
      }
    }
    return best;
  }

  /** Lists all live destructible parts within `radius` meters of `center`, sorted by distance. */
  getDestructiblesInRadius(
    center: THREE.Vector3,
    radius: number,
  ): Array<{
    id: string;
    kind: DestructiblePartSpec['kind'];
    position: THREE.Vector3;
    distance: number;
    factionId?: FactionId;
  }> {
    if (!Number.isFinite(radius) || radius <= 0) return [];
    const results: Array<{
      id: string;
      kind: DestructiblePartSpec['kind'];
      position: THREE.Vector3;
      distance: number;
      factionId?: FactionId;
    }> = [];

    for (const sector of this.activeSectors.values()) {
      for (const part of sector.destructibleParts.values()) {
        if (part.destroyed) continue;
        const distToBounds = part.spec.bounds.distanceToPoint(center);
        const distToCenter = part.mesh.position.distanceTo(center);
        const distance = Math.min(distToBounds, distToCenter);
        if (distance <= radius) {
          results.push({
            id: part.spec.id,
            kind: part.spec.kind,
            position: part.mesh.position.clone(),
            distance,
            factionId: part.spec.factionId,
          });
        }
      }
    }
    results.sort((a, b) => a.distance - b.distance);
    return results;
  }

  getBiomeInfoAt(x: number, z: number): BiomeInfo {
    const weights = sampleBiomeWeights(x, z, this.seed);
    const id = getDominantBiome(x, z, this.seed);
    const gen = getBiomeGenerator(id);
    return {
      id,
      displayName: gen.displayName,
      subtitle: gen.subtitle,
      weights,
    };
  }

  getBlendedAtmosphere(x: number, z: number): BiomeAtmosphereParams {
    return blendBiomeAtmosphere(x, z, this.seed);
  }

  /**
   * Switches the deterministic world seed, unloads all active sectors, resets the far-horizon
   * skirt and atmospheric motes, while preserving every pre-warmed shared material/shader
   * (zero runtime shader compiles).
   */
  setSeed(newSeed: number): void {
    const normalized = Number.isFinite(newSeed) ? Math.trunc(newSeed) : 42019;
    if (normalized === this._seed) return;
    this._seed = normalized;
    this.unloadAll();
    if (this.horizonMesh) {
      this.worldRoot.remove(this.horizonMesh);
      this.horizonMesh.geometry.dispose();
      this.horizonMesh = null;
    }
    const moteRng = new SeededRandom(mixHash32(this._seed ^ 0x51a7c3));
    for (let i = 0; i < this.motes.length; i++) {
      this.motes[i] = {
        ox: moteRng.range(-MOTE_VOLUME_XZ * 0.5, MOTE_VOLUME_XZ * 0.5),
        oy: moteRng.range(-12, MOTE_VOLUME_Y - 12),
        oz: moteRng.range(-MOTE_VOLUME_XZ * 0.5, MOTE_VOLUME_XZ * 0.5),
        riseSpeed: moteRng.range(0.65, 2.3),
        driftPhase: moteRng.range(0, Math.PI * 2),
        scale: moteRng.range(0.45, 1.35),
      };
    }
  }

  /**
   * Unloads and disposes every active sector and clears queued builds/caches without touching
   * prewarmed shared shaders/materials so reloading a save or fresh run rebuilds 1:1 from `deltaLog`.
   */
  unloadAll(): void {
    for (const record of this.activeSectors.values()) {
      this.disposeSectorRecord(record);
    }
    this.activeSectors.clear();
    this.elasticBumperById.clear();
    this.buildQueue.length = 0;
    this.queuedKeys.clear();
    this.lastCenterSX = null;
    this.lastCenterSZ = null;
  }

  dispose(): void {
    this.unloadAll();

    if (this.horizonMesh) {
      this.worldRoot.remove(this.horizonMesh);
      this.horizonMesh.geometry.dispose();
      this.horizonMesh = null;
    }
    this.worldRoot.remove(this.abyssPrewarmMesh);
    this.abyssPrewarmMesh.geometry.dispose();
    this.worldRoot.remove(this.riftPlumesPrewarmMesh);
    this.riftPlumesPrewarmMesh.geometry.dispose();
    this.riftPlumesMaterial.dispose();
    for (const anchor of this.shrineHaloPrewarmMeshes) {
      this.worldRoot.remove(anchor);
    }
    this.shrineHaloPrewarmMeshes.length = 0;
    this.shrineHaloGeometry.dispose();
    for (const g of Object.values(this.shrineCrystalGeoms)) g.dispose();
    for (const g of Object.values(this.shrinePlinthGeoms)) g.dispose();
    for (const m of Object.values(this.shrineHaloMaterials)) m.dispose();

    this.scene.remove(this.worldRoot);
    this.scene.remove(this.moteMesh);
    this.moteMesh.geometry.dispose();

    if (this.ownsMoteMaterial) {
      this.moteMaterial.dispose();
    }
    if (this.ownsAbyssMaterial) {
      this.abyssMaterial.dispose();
    }
    if (this.ownsSurfaceMaterial) {
      this.surfaceMaterial.dispose();
    }
  }
}
