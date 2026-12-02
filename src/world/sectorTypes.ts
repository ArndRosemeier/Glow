import * as THREE from 'three';
import type { RgbTuple, SeededRandom, Vec3, VectorMeshBuilder } from '../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../render/index.ts';
import type { MegastructureMeta } from './architecture/grammarTypes.ts';
import type { MountainTunnelSpec } from './architecture/mountainTunnel.ts';
import type { RegionalCenterpieceMeta } from './architecture/regionalCenterpieces.ts';
import type { DistrictZoneKind, DistrictZoneSpec } from './districtZoning.ts';
import type { MeshWallCollider } from './meshWallCollider.ts';

export type BiomeId = 'origamiReach' | 'lattice' | 'alabasterArchive' | 'overclockForge';

export const ALL_BIOME_IDS: readonly BiomeId[] = [
  'origamiReach',
  'lattice',
  'alabasterArchive',
  'overclockForge',
];

/** Side length of a single square world sector in meters. */
export const SECTOR_SIZE = 160;

/** Elevation of the glowing sub-grid circuit chasm floor in meters. */
export const ABYSS_Y = -58;

/** Base elevation at the world origin hub (0, 0) so grounded highways meet spawn cleanly. */
export const ORIGIN_GROUND_Y = 5.78;

/** Coarse triangular facet spacing in meters (divides SECTOR_SIZE = 160m cleanly into 10x10 cells). */
export const TERRAIN_CELL_SIZE = 16;

export type SurfaceType = 'highway' | 'plate' | 'canyon' | 'abyss';

export interface SurfaceSample {
  height: number;
  normal: THREE.Vector3;
  surfaceType: SurfaceType;
  slope: number;
  biomeId: BiomeId;
}

export type HitSurfaceClass = 'destructible' | 'actor' | 'mirror' | 'indestructible';

export interface WorldHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  structureId?: string;
  actorId?: string;
  actorRole?: string;
  surfaceClass?: HitSurfaceClass;
}

export type ParcelState = 'occupied' | 'cleared' | 'anchor';
export type ParcelPurpose = 'standard' | 'relay_gate';

/** Milestone 3 NPC Builder spatial claim hook. */
export interface SpatialParcel {
  id: string;
  center: [number, number, number];
  halfExtents: [number, number, number];
  state: ParcelState;
  biomeId: BiomeId;
  purpose?: ParcelPurpose;
}

export interface CeilingSample {
  height: number;
  normal: THREE.Vector3;
  sourceId: string;
}

export type StructuralKind =
  | 'tower'
  | 'arch'
  | 'plate'
  | 'monolith'
  | 'truss'
  | 'pylon'
  | 'relay_gate'
  | 'blueprint_vault'
  | 'mirror_monolith'
  | 'elastic_bumper'
  | 'pillar'
  | 'wall'
  | 'rib'
  | 'roof'
  | 'ramp'
  | 'deck';

/** Rim edge anchor where solid terrain borders a rare fault rift, driving 18–26m updraft plumes. */
export interface RiftRimAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
}

/** Spatial metadata for a vivid emerald Kinetic Elastic Repulse Bumper / Slingshot Wall. */
export interface ElasticBumperMeta {
  readonly id: string;
  readonly center: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly halfWidth: number;
  readonly height: number;
  readonly yaw: number;
  readonly sx: number;
  readonly sz: number;
}

/** Generated Elastic Bumper spec ready to mount as an individually deforming live mesh. */
export interface ElasticBumperSpec {
  readonly meta: ElasticBumperMeta;
  readonly geometry: THREE.BufferGeometry;
  readonly position: [number, number, number];
  readonly rotation: [number, number, number];
  readonly bounds: THREE.Box3;
}

/** Mounted live Kinetic Elastic Repulse Bumper mesh with 1:1 MeshWallCollider & squash animation state. */
export interface MountedElasticBumper {
  readonly meta: ElasticBumperMeta;
  readonly mesh: THREE.Mesh;
  readonly wallCollider: MeshWallCollider;
  /** Elapsed deformation seconds since impact (< 0 when at rest, 0..0.85 while animating). */
  deformTime: number;
}

export type UnlockableFormRewardId = 'hover_prism' | 'delta_wing' | 'siege_monolith';

/** Metadata linking a destructible Faction Relay Gate to its physical spawn origin. */
export interface RelayGateMeta {
  readonly gateId: string;
  readonly factionId: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  readonly spawnPoint: readonly [number, number, number];
  readonly sx: number;
  readonly sz: number;
}

/** Metadata linking a destructible armored Blueprint Vault to its guarded form reward. */
export interface BlueprintVaultMeta {
  readonly vaultId: string;
  readonly formId: UnlockableFormRewardId;
  readonly factionId: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  readonly sx: number;
  readonly sz: number;
}

/** Snapshot of a Blueprint Vault in an active sector (live or breached/destroyed). */
export interface BlueprintVaultSnapshot {
  readonly vaultId: string;
  readonly formId: UnlockableFormRewardId;
  readonly factionId: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  readonly position: readonly [number, number, number];
  readonly sx: number;
  readonly sz: number;
  readonly live: boolean;
  readonly maxHp: number;
}

/** Deterministic world Relic Shrine spec unlocking a morphing form on proximity absorption. */
export interface RelicShrineSpec {
  readonly shrineId: string;
  readonly formId: UnlockableFormRewardId;
  readonly position: readonly [number, number, number];
  readonly sx: number;
  readonly sz: number;
  readonly accentHex: number;
  readonly accentCss: string;
  readonly label: string;
}

/** Mounted live Relic Shrine meshes inside an active sector. */
export interface MountedRelicShrine {
  readonly spec: RelicShrineSpec;
  readonly crystalMesh: THREE.Mesh;
  readonly haloMesh: THREE.Mesh;
  readonly plinthMesh: THREE.Mesh;
  claimed: boolean;
}

/** Snapshot of a Relay Gate in an active sector (live or silenced/destroyed). */
export interface RelayGateSnapshot {
  readonly gateId: string;
  readonly parcelId: string;
  readonly factionId: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  readonly position: readonly [number, number, number];
  readonly spawnPoint: readonly [number, number, number];
  readonly sx: number;
  readonly sz: number;
  readonly live: boolean;
  readonly maxHp: number;
}

/** Structural dependency graph node supporting both legacy single-parent and multi-support DAGs. */
export interface StructuralNode {
  id: string;
  kind: StructuralKind;
  bounds: THREE.Box3;
  supportParentId: string | null;
  supportParentIds?: readonly string[];
  minSupportsRequired?: number;
  buildStage?: 0 | 1 | 2 | 3 | 4;
  megastructureId?: string;
}

/** Individually detachable hero destructible mesh & structural metadata. */
export interface DestructiblePartSpec {
  id: string;
  kind: StructuralKind;
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  rotation: [number, number, number];
  bounds: THREE.Box3;
  maxHp: number;
  supportParentId: string | null;
  supportParentIds?: readonly string[];
  minSupportsRequired?: number;
  buildStage?: 0 | 1 | 2 | 3 | 4;
  megastructureId?: string;
  parcelId: string | null;
  plateId?: string | null;
  factionId?: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  relayGate?: RelayGateMeta;
  blueprintVault?: BlueprintVaultMeta;
  baseColor: RgbTuple;
  glowColor: RgbTuple;
}

export interface DestructiblePartInput {
  localId: string;
  kind: StructuralKind;
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  rotation?: [number, number, number];
  bounds: THREE.Box3;
  maxHp: number;
  supportParentId?: string | null;
  supportParentIds?: readonly string[];
  minSupportsRequired?: number;
  buildStage?: 0 | 1 | 2 | 3 | 4;
  megastructureId?: string;
  parcelId?: string | null;
  plateId?: string | null;
  factionId?: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  relayGate?: RelayGateMeta;
  blueprintVault?: BlueprintVaultMeta;
  baseColor: RgbTuple;
  glowColor: RgbTuple;
}

export interface MountedDestructiblePart {
  readonly spec: DestructiblePartSpec;
  readonly mesh: THREE.Mesh;
  readonly wallCollider: MeshWallCollider;
  readonly sx: number;
  readonly sz: number;
  destroyed: boolean;
}

/** Analytical convex 3- or 4-vertex drivable surface facet used by SectorManager.sampleSurface. */
export interface PlateCollider {
  vertices: readonly Vec3[];
  normal: readonly [number, number, number];
  planeD: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  surfaceType: 'plate' | 'canyon';
  biomeId: BiomeId;
  plateId?: string;
}

/** Animated sky or hovering megastructure rendered with the shared tronVectorSurface material. */
export interface AnimatedLandmark {
  id: string;
  geometry: THREE.BufferGeometry;
  basePosition: [number, number, number];
  baseRotation: [number, number, number];
  spinSpeed: [number, number, number];
  bobAmplitude: number;
  bobFrequency: number;
  bobPhase: number;
  hitRadius: number;
  nodeId?: string;
  maxHp?: number;
  baseColor?: RgbTuple;
  glowColor?: RgbTuple;
}

export interface SectorGenContext {
  readonly sx: number;
  readonly sz: number;
  readonly seed: number;
  readonly originX: number;
  readonly originZ: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly districtZone: DistrictZoneSpec;
  readonly rng: SeededRandom;
  readonly builder: VectorMeshBuilder;
  readonly parcels: SpatialParcel[];
  readonly structuralNodes: StructuralNode[];
  readonly destructibleParts: DestructiblePartSpec[];
  readonly plateColliders: PlateCollider[];
  readonly animatedLandmarks: AnimatedLandmark[];
  readonly megastructures: MegastructureMeta[];
  readonly tunnels: MountainTunnelSpec[];
  readonly centerpieces: RegionalCenterpieceMeta[];
  readonly relicShrines: RelicShrineSpec[];
  readonly elasticBumpers: ElasticBumperSpec[];

  addPlateCollider(
    vertices: readonly Vec3[],
    surfaceType: 'plate' | 'canyon',
    biomeId: BiomeId,
    plateId?: string,
  ): PlateCollider | null;

  addParcel(
    localId: string,
    center: [number, number, number],
    halfExtents: [number, number, number],
    state: ParcelState,
    biomeId: BiomeId,
    purpose?: ParcelPurpose,
  ): SpatialParcel;

  addStructuralNode(
    localId: string,
    kind: StructuralKind,
    bounds: THREE.Box3,
    supportParentId?: string | null,
  ): StructuralNode;

  addDestructiblePart(input: DestructiblePartInput): DestructiblePartSpec;

  addAnimatedLandmark(landmark: AnimatedLandmark): void;

  addMegastructure(meta: MegastructureMeta): void;

  addMountainTunnel(tunnel: MountainTunnelSpec): void;

  addCenterpiece(centerpiece: RegionalCenterpieceMeta): void;

  addRelicShrine(shrine: RelicShrineSpec): void;

  addElasticBumper(spec: ElasticBumperSpec): void;

  isInsideMegastructure(x: number, z: number, padding?: number): boolean;

  isInsideTunnel(x: number, z: number, padding?: number): boolean;

  isInsideCenterpiece(x: number, z: number, padding?: number): boolean;
}

export interface BiomeGenerator {
  readonly id: BiomeId;
  readonly displayName: string;
  readonly subtitle: string;
  readonly atmosphere: BiomeAtmosphereParams;
  generateSector(ctx: SectorGenContext): void;
}

export interface SectorRecord {
  key: string;
  sx: number;
  sz: number;
  biomeId: BiomeId;
  zoneKind: DistrictZoneKind;
  group: THREE.Group;
  staticMesh: THREE.Mesh;
  staticWallCollider: MeshWallCollider;
  abyssMesh: THREE.Mesh | null;
  riftPlumesMesh: THREE.Mesh | null;
  riftRimAnchors: RiftRimAnchor[];
  elasticBumpers: MountedElasticBumper[];
  landmarkMeshes: Array<{ landmark: AnimatedLandmark; mesh: THREE.Mesh }>;
  relicShrines: MountedRelicShrine[];
  blueprintVaults: Array<{ meta: BlueprintVaultMeta; position: [number, number, number]; maxHp: number }>;
  destructibleParts: Map<string, MountedDestructiblePart>;
  pendingGrandPlanParts: DestructiblePartSpec[];
  pendingGrandPlanPlates: PlateCollider[];
  parcels: SpatialParcel[];
  structuralNodes: StructuralNode[];
  plateColliders: PlateCollider[];
  megastructures: MegastructureMeta[];
  tunnels: MountainTunnelSpec[];
  centerpieces: RegionalCenterpieceMeta[];
}

export type BiomeWeights = Record<BiomeId, number>;

export function sectorKey(sx: number, sz: number): string {
  return `${sx},${sz}`;
}

export function worldToSectorCoord(v: number): number {
  const s = Math.floor((v + SECTOR_SIZE * 0.5) / SECTOR_SIZE);
  return s === 0 ? 0 : s;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
