import * as THREE from 'three';
import {
  FactionDiplomacyController,
  type FactionDiplomacyView,
  type FactionId,
} from '../factions/index.ts';
import { PALETTE_BASE, PALETTE_GLOW, SeededRandom, type RgbTuple } from '../geometry/index.ts';
import type { WorldQuery } from '../player/types.ts';
import {
  ABYSS_Y,
  type SectorManager,
  type SpatialParcel,
  type StructuralKind,
} from '../world/index.ts';
import {
  HOT_CUT_GLOW_COLOR,
  classifyShardPalette,
  createSharedShardLibrary,
  type ShardGeometryLibrary,
  type ShardPaletteGroup,
} from './fractureGeometry.ts';

export type DamageSource = 'player' | 'ai' | 'skirmish' | 'remote' | 'environment';

export interface ApplyHitOptions {
  readonly source?: DamageSource;
}

export interface StructureHitEvent {
  structureId: string;
  point: THREE.Vector3;
  remainingHp: number;
  maxHp: number;
  source: DamageSource;
}

export interface StructureDestroyEvent {
  structureId: string;
  kind: StructuralKind;
  point: THREE.Vector3;
  cascadedCount: number;
  source: DamageSource;
  sx?: number;
  sz?: number;
  destroyedNodeIds?: string[];
  destroyedPlateIds?: string[];
  clearedParcelIds?: string[];
}

export interface StructureCollapseEvent {
  structureId: string;
  kind: StructuralKind;
  point: THREE.Vector3;
  severity: number;
  phase: 'detach' | 'impact';
  source: DamageSource;
}

export interface ShardBurstEvent {
  point: THREE.Vector3;
  count: number;
  intensity: number;
}

export interface DestructionStats {
  destroyedStructures: number;
  activeFallingBodies: number;
  activeShards: number;
  clearedParcels: number;
}

export interface DamageResult {
  handled: boolean;
  friendlyFireBlocked?: boolean;
  destroyed: boolean;
  remainingHp: number;
  cascadedCount: number;
  clearedParcelIds: string[];
}

export interface DestructionSystemOptions {
  scene: THREE.Scene;
  sectorManager: SectorManager;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial: THREE.ShaderMaterial;
  /** Canonical diplomacy & friendly-fire protection view (mutate only via `FactionDiplomacyController`). */
  diplomacy?: FactionDiplomacyView;
  /** Hard cap on simultaneous pooled fracture shards (default: 140). */
  maxActiveShards?: number;
  onStructureHit?: (event: StructureHitEvent) => void;
  onStructureDestroy?: (event: StructureDestroyEvent) => void;
  onStructureCollapse?: (event: StructureCollapseEvent) => void;
  onShardBurst?: (event: ShardBurstEvent) => void;
  onParcelCleared?: (parcel: SpatialParcel) => void;
}

interface PooledShard {
  mesh: THREE.Mesh;
  paletteGroup: ShardPaletteGroup;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  baseScale: THREE.Vector3;
  age: number;
  maxAge: number;
  bounces: number;
  active: boolean;
}

interface FallingRigidAssembly {
  id: string;
  kind: StructuralKind;
  source: DamageSource;
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  angularAxis: THREE.Vector3;
  angularSpeed: number;
  yawSpin: number;
  halfHeight: number;
  halfRadius: number;
  baseColor: RgbTuple;
  glowColor: RgbTuple;
  age: number;
  maxAge: number;
  bounces: number;
}

interface HitRecoilState {
  mesh: THREE.Mesh;
  restPosition: THREE.Vector3;
  recoilOffset: THREE.Vector3;
  timer: number;
  duration: number;
  origGlow: Float32Array | null;
  origParams: Float32Array | null;
}

const DEFAULT_MAX_SHARDS = 140;
const SHARD_GRAVITY = 26;
const BODY_GRAVITY = 24;
const HIT_FLASH_DURATION = 0.16;

function isSlabKind(kind: StructuralKind): boolean {
  return kind === 'plate' || kind === 'deck' || kind === 'roof' || kind === 'ramp';
}

function isSupportKind(kind: StructuralKind): boolean {
  return kind === 'pillar' || kind === 'wall' || kind === 'rib';
}

/**
 * Heats the sheared fracture seam vertices (bottom band of a detached upper section)
 * to blazing molten white-orange HDR so collapsing towers reveal a glowing laser cut.
 */
function heatShearedSeamVertices(geometry: THREE.BufferGeometry, bandFraction = 0.3): void {
  const posAttr = geometry.getAttribute('position');
  const glowAttr = geometry.getAttribute('aGlowColor');
  const paramAttr = geometry.getAttribute('aMatParams');
  if (!posAttr || !glowAttr || !paramAttr) return;

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const threshold = minY + Math.max(0.2, (maxY - minY) * bandFraction);

  for (let i = 0; i < posAttr.count; i++) {
    if (posAttr.getY(i) <= threshold) {
      glowAttr.setXYZ(i, HOT_CUT_GLOW_COLOR[0], HOT_CUT_GLOW_COLOR[1], HOT_CUT_GLOW_COLOR[2]);
      paramAttr.setY(i, 2.45);
      paramAttr.setW(i, 1.6);
    }
  }
  glowAttr.needsUpdate = true;
  paramAttr.needsUpdate = true;
}

/**
 * Vector Destruction, Support-Graph Collapse & Simple Rigid-Body Physics System.
 * - Uses strictly the shared canonical `tronVectorSurface` ShaderMaterial (zero shader compiles).
 * - Fractures structures into sharp faceted polygonal vector slabs with hot molten-orange cut edges.
 * - Cascades unsupported upper tiers into tumbling rigid-body assemblies that shatter on impact.
 */
export class DestructionSystem {
  readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly sectorManager: SectorManager;
  private readonly shardLibrary: ShardGeometryLibrary;
  private readonly shardPool: PooledShard[] = [];
  private readonly fallingBodies: FallingRigidAssembly[] = [];
  private readonly nodeHp = new Map<string, number>();
  private readonly activeHits = new Map<string, HitRecoilState>();

  private readonly onStructureHit?: (event: StructureHitEvent) => void;
  private readonly onStructureDestroy?: (event: StructureDestroyEvent) => void;
  private readonly onStructureCollapse?: (event: StructureCollapseEvent) => void;
  private readonly onShardBurst?: (event: ShardBurstEvent) => void;
  private readonly onParcelCleared?: (parcel: SpatialParcel) => void;

  private readonly rng = new SeededRandom(0x9e3779b9);
  private shardCursor = 0;
  /** Canonical diplomacy & friendly-fire protection view (mutate only via `FactionDiplomacyController`). */
  private readonly diplomacy: FactionDiplomacyView;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpDeltaQuat = new THREE.Quaternion();
  private readonly tmpYawQuat = new THREE.Quaternion();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpCenter = new THREE.Vector3();
  private readonly tmpSize = new THREE.Vector3();
  private readonly tmpMoveDelta = new THREE.Vector3();
  private readonly tmpMoveRes = {
    blocked: false,
    hitWall: false,
    hitCeiling: false,
    hitFloor: false,
    hitNormalX: 0,
    hitNormalY: 0,
    hitNormalZ: 0,
    movedDist: 0,
  };

  constructor(options: DestructionSystemOptions) {
    this.scene = options.scene;
    this.sectorManager = options.sectorManager;
    this.diplomacy = options.diplomacy ?? new FactionDiplomacyController();
    this.onStructureHit = options.onStructureHit;
    this.onStructureDestroy = options.onStructureDestroy;
    this.onStructureCollapse = options.onStructureCollapse;
    this.onShardBurst = options.onShardBurst;
    this.onParcelCleared = options.onParcelCleared;

    this.group.name = 'GlowVectorDestruction';
    this.scene.add(this.group);

    // Pre-build the 8 crisp shard geometries once at boot (zero runtime geometry allocs)
    this.shardLibrary = createSharedShardLibrary(9103);

    const maxShards = Math.max(16, Math.floor(options.maxActiveShards ?? DEFAULT_MAX_SHARDS));
    const variants = this.shardLibrary.variants;
    for (let i = 0; i < maxShards; i++) {
      const variant = variants[i % variants.length]!;
      const mesh = new THREE.Mesh(variant.geometry, options.surfaceMaterial);
      mesh.visible = false;
      mesh.frustumCulled = true;
      this.group.add(mesh);
      this.shardPool.push({
        mesh,
        paletteGroup: variant.paletteGroup,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        angularVelocity: new THREE.Vector3(),
        baseScale: new THREE.Vector3(1, 1, 1),
        age: 0,
        maxAge: 4.2,
        bounces: 0,
        active: false,
      });
    }
  }

  /**
   * Compatibility wrapper for standalone unit tests: updates the underlying `FactionDiplomacyController`
   * when mutable. Production callers mutate the shared `FactionDiplomacyController` directly.
   */
  setProtectedFactions(factions: readonly FactionId[] | null): void {
    if (this.diplomacy instanceof FactionDiplomacyController) {
      this.diplomacy.setProtectedFactionsOverride(factions);
    }
  }

  /** Sets a single protected faction (1-item wrapper over `setProtectedFactions`). */
  setProtectedFaction(factionId: FactionId | null): void {
    this.setProtectedFactions(factionId ? [factionId] : null);
  }

  /** Returns the primary protected allied faction, or `null` if friendly-fire protection is unset. */
  getProtectedFaction(): FactionId | null {
    return this.diplomacy.getProtectedFactionsSnapshot()[0] ?? null;
  }

  /** Returns all currently protected allied factions. */
  getProtectedFactions(): FactionId[] {
    return [...this.diplomacy.getProtectedFactionsSnapshot()];
  }

  /** True when the given faction is currently protected from player friendly fire. */
  isFactionProtected(factionId: FactionId | 'peacekeeper' | null | undefined): boolean {
    return this.diplomacy.isPlayerProtectedFaction(factionId);
  }

  /** Returns remaining HP for a live destructible node, falling back to maxHp when undamaged. */
  getRemainingHp(structureId: string, maxHp: number): number {
    return this.nodeHp.get(structureId) ?? maxHp;
  }

  /**
   * Applies Energy Bolt or impulse damage to a live destructible structure or landmark.
   * Partial hits kick tactile recoil + glowing chips; lethal hits shatter the node,
   * update SectorDeltaLog & SpatialParcels, and cascade unsupported children into
   * falling rigid-body physics.
   */
  applyHit(
    structureId: string,
    hitPoint: THREE.Vector3,
    hitDir: THREE.Vector3,
    damage: number,
    options?: ApplyHitOptions,
  ): DamageResult {
    if (!structureId || damage <= 0) {
      return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
    }

    const source: DamageSource = options?.source ?? 'player';
    const normDir = this.tmpDir.copy(hitDir);
    if (normDir.lengthSq() < 1e-6) {
      normDir.set(0, 0, -1);
    } else {
      normDir.normalize();
    }

    const foundPart = this.sectorManager.findDestructibleById(structureId);
    if (foundPart) {
      if (
        source === 'player' &&
        this.diplomacy.hasAnyProtectedFaction() &&
        foundPart.part.spec.kind !== 'blueprint_vault'
      ) {
        const ownerFaction = this.sectorManager.getStructureOwnerFaction(foundPart.part.spec.id);
        if (this.isFactionProtected(ownerFaction)) {
          return {
            handled: false,
            friendlyFireBlocked: true,
            destroyed: false,
            remainingHp: this.getRemainingHp(foundPart.part.spec.id, foundPart.part.spec.maxHp),
            cascadedCount: 0,
            clearedParcelIds: [],
          };
        }
      }
      return this.applyDamageToPart(foundPart.part.spec.id, hitPoint, normDir, damage, source);
    }

    const foundLandmark = this.sectorManager.findLandmarkByNodeId(structureId);
    if (foundLandmark) {
      const landmarkNodeId = foundLandmark.item.landmark.nodeId ?? foundLandmark.item.landmark.id;
      if (source === 'player' && this.diplomacy.hasAnyProtectedFaction()) {
        const ownerFaction = this.sectorManager.getStructureOwnerFaction(landmarkNodeId);
        if (this.isFactionProtected(ownerFaction)) {
          return {
            handled: false,
            friendlyFireBlocked: true,
            destroyed: false,
            remainingHp: this.getRemainingHp(
              landmarkNodeId,
              foundLandmark.item.landmark.maxHp ?? 60,
            ),
            cascadedCount: 0,
            clearedParcelIds: [],
          };
        }
      }
      return this.applyDamageToLandmark(landmarkNodeId, hitPoint, normDir, damage, source);
    }

    return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
  }

  /** Triggers a pooled molten-edged vector shard shatter burst when an autonomous actor is destroyed. */
  spawnActorShatterBurst(
    origin: THREE.Vector3,
    hitDir: THREE.Vector3,
    baseColor: RgbTuple,
    glowColor: RgbTuple,
  ): void {
    const normDir = this.tmpDir.copy(hitDir);
    if (normDir.lengthSq() < 1e-6) {
      normDir.set(0, 1, 0);
    } else {
      normDir.normalize();
    }
    this.spawnShardBurst(origin, normDir, 12, baseColor, glowColor, {
      scaleMin: 0.45,
      scaleMax: 1.15,
      speedMin: 10,
      speedMax: 24,
      spreadRadius: 1.8,
    });
  }

  private applyDamageToPart(
    nodeId: string,
    hitPoint: THREE.Vector3,
    hitDir: THREE.Vector3,
    damage: number,
    source: DamageSource,
  ): DamageResult {
    const found = this.sectorManager.findDestructibleById(nodeId);
    if (!found) {
      return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
    }

    const { part } = found;
    const maxHp = part.spec.maxHp;
    const prevHp = this.nodeHp.get(nodeId) ?? maxHp;
    const remainingHp = Math.max(0, prevHp - damage);
    this.nodeHp.set(nodeId, remainingHp);

    if (remainingHp > 0) {
      // Tactile partial hit: spawn 5 hot glowing vector chips + brief recoil/flash on mesh
      this.spawnShardBurst(
        hitPoint,
        hitDir,
        5,
        part.spec.baseColor,
        part.spec.glowColor,
        { scaleMin: 0.35, scaleMax: 0.72, speedMin: 10, speedMax: 22, spreadRadius: 0.9 },
      );
      this.triggerHitRecoil(nodeId, part.mesh, hitDir);
      this.onStructureHit?.({
        structureId: nodeId,
        point: hitPoint.clone(),
        remainingHp,
        maxHp,
        source,
      });
      return { handled: true, destroyed: false, remainingHp, cascadedCount: 0, clearedParcelIds: [] };
    }

    // Lethal strike!
    this.clearHitRecoil(nodeId, true);
    this.nodeHp.delete(nodeId);

    const detached = this.sectorManager.detachDestructiblePart(nodeId);
    if (!detached) {
      return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
    }

    const clearedParcelIds: string[] = [];
    if (detached.clearedParcel) {
      clearedParcelIds.push(detached.clearedParcel.id);
      this.onParcelCleared?.(detached.clearedParcel);
    }

    const destroyedNodeIds: string[] = [nodeId];
    const destroyedPlateIds: string[] = [];
    if (detached.part.spec.plateId) {
      destroyedPlateIds.push(detached.part.spec.plateId);
    }

    const spec = detached.part.spec;
    spec.bounds.getCenter(this.tmpCenter);
    spec.bounds.getSize(this.tmpSize);
    const burstOrigin = this.tmpCenter.clone();
    const spreadR = Math.min(8, Math.max(1.8, Math.hypot(this.tmpSize.x, this.tmpSize.z) * 0.28));

    if (isSlabKind(spec.kind)) {
      // Cantilevered plate/deck/roof/ramp tilts downward as a falling rigid slab + edge fracture burst
      this.spawnShardBurst(
        hitPoint,
        hitDir,
        10,
        spec.baseColor,
        spec.glowColor,
        { scaleMin: 0.65, scaleMax: 1.45, speedMin: 9, speedMax: 22, spreadRadius: spreadR },
      );
      this.launchFallingAssembly(detached.part.mesh, spec, hitDir, 0, true, source);
    } else {
      // Directly obliterated structural section bursts into 12-16 dramatic vector slabs
      detached.part.mesh.geometry.dispose();
      const shardCount = 12 + Math.floor(this.rng.next() * 5);
      this.spawnShardBurst(
        burstOrigin,
        hitDir,
        shardCount,
        spec.baseColor,
        spec.glowColor,
        { scaleMin: 0.85, scaleMax: 2.1, speedMin: 11, speedMax: 27, spreadRadius: spreadR },
      );
    }

    // Structural Support-Graph Cascade (recursive BFS across all unsupported upper tiers, decks, roofs & trusses)
    let cascadedCount = 0;
    const queue: Array<{ parentId: string; depth: number }> = [{ parentId: nodeId, depth: 0 }];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = this.sectorManager.getSupportChildren(current.parentId);
      for (const child of children) {
        const childId = child.spec.id;
        this.clearHitRecoil(childId, true);
        this.nodeHp.delete(childId);

        const detachedChild = this.sectorManager.detachDestructiblePart(childId);
        if (!detachedChild) continue;

        destroyedNodeIds.push(childId);
        if (detachedChild.part.spec.plateId) {
          destroyedPlateIds.push(detachedChild.part.spec.plateId);
        }

        if (detachedChild.clearedParcel) {
          clearedParcelIds.push(detachedChild.clearedParcel.id);
          this.onParcelCleared?.(detachedChild.clearedParcel);
        }

        // Spawn molten fracture seam shards right at the sheared base plane of the child
        const seamCenter = detachedChild.part.mesh.position.clone();
        seamCenter.y = detachedChild.part.spec.bounds.min.y + 0.8;
        this.spawnShardBurst(
          seamCenter,
          hitDir,
          6,
          detachedChild.part.spec.baseColor,
          detachedChild.part.spec.glowColor,
          { scaleMin: 0.7, scaleMax: 1.55, speedMin: 8, speedMax: 19, spreadRadius: 2.4 },
        );

        this.launchFallingAssembly(
          detachedChild.part.mesh,
          detachedChild.part.spec,
          hitDir,
          current.depth + 1,
          isSlabKind(detachedChild.part.spec.kind),
          source,
        );
        cascadedCount++;
        queue.push({ parentId: childId, depth: current.depth + 1 });
      }
    }

    this.onStructureDestroy?.({
      structureId: nodeId,
      kind: spec.kind,
      point: burstOrigin.clone(),
      cascadedCount,
      source,
      sx: detached.sector.sx,
      sz: detached.sector.sz,
      destroyedNodeIds,
      destroyedPlateIds,
      clearedParcelIds,
    });

    if (
      cascadedCount > 0 ||
      isSlabKind(spec.kind) ||
      isSupportKind(spec.kind) ||
      spec.kind === 'arch'
    ) {
      this.onStructureCollapse?.({
        structureId: nodeId,
        kind: spec.kind,
        point: burstOrigin.clone(),
        severity: Math.min(1, 0.45 + cascadedCount * 0.25),
        phase: 'detach',
        source,
      });
    }

    return {
      handled: true,
      destroyed: true,
      remainingHp: 0,
      cascadedCount,
      clearedParcelIds,
    };
  }

  private applyDamageToLandmark(
    nodeId: string,
    hitPoint: THREE.Vector3,
    hitDir: THREE.Vector3,
    damage: number,
    source: DamageSource,
  ): DamageResult {
    const found = this.sectorManager.findLandmarkByNodeId(nodeId);
    if (!found) {
      return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
    }

    const lm = found.item.landmark;
    const baseColor = lm.baseColor ?? PALETTE_BASE.obsidian;
    const glowColor = lm.glowColor ?? PALETTE_GLOW.magenta;
    const maxHp = lm.maxHp ?? 60;
    const prevHp = this.nodeHp.get(nodeId) ?? maxHp;
    const remainingHp = Math.max(0, prevHp - damage);
    this.nodeHp.set(nodeId, remainingHp);

    if (remainingHp > 0) {
      this.spawnShardBurst(hitPoint, hitDir, 5, baseColor, glowColor, {
        scaleMin: 0.45,
        scaleMax: 0.85,
        speedMin: 11,
        speedMax: 23,
        spreadRadius: 1.2,
      });
      this.triggerHitRecoil(nodeId, found.item.mesh, hitDir);
      this.onStructureHit?.({ structureId: nodeId, point: hitPoint.clone(), remainingHp, maxHp, source });
      return { handled: true, destroyed: false, remainingHp, cascadedCount: 0, clearedParcelIds: [] };
    }

    this.clearHitRecoil(nodeId, true);
    this.nodeHp.delete(nodeId);
    const detached = this.sectorManager.detachLandmarkByNodeId(nodeId);
    if (!detached) {
      return { handled: false, destroyed: false, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
    }

    const center = detached.mesh.position.clone();
    this.spawnShardBurst(center, hitDir, 14, baseColor, glowColor, {
      scaleMin: 0.9,
      scaleMax: 2.2,
      speedMin: 12,
      speedMax: 28,
      spreadRadius: Math.min(8, lm.hitRadius * 0.4),
    });

    const half = Math.max(3, lm.hitRadius * 0.55);
    this.launchFallingAssembly(
      detached.mesh,
      {
        id: nodeId,
        kind: 'monolith',
        bounds: new THREE.Box3(
          new THREE.Vector3(center.x - half, center.y - half, center.z - half),
          new THREE.Vector3(center.x + half, center.y + half, center.z + half),
        ),
        baseColor,
        glowColor,
      },
      hitDir,
      1,
      false,
      source,
    );

    this.onStructureDestroy?.({
      structureId: nodeId,
      kind: 'monolith',
      point: center.clone(),
      cascadedCount: 0,
      source,
      sx: found.sector.sx,
      sz: found.sector.sz,
      destroyedNodeIds: [nodeId],
    });
    this.onStructureCollapse?.({
      structureId: nodeId,
      kind: 'monolith',
      point: center.clone(),
      severity: 0.72,
      phase: 'detach',
      source,
    });

    return { handled: true, destroyed: true, remainingHp: 0, cascadedCount: 0, clearedParcelIds: [] };
  }

  private launchFallingAssembly(
    mesh: THREE.Mesh,
    spec: {
      id: string;
      kind: StructuralKind;
      bounds: THREE.Box3;
      baseColor: RgbTuple;
      glowColor: RgbTuple;
    },
    hitDir: THREE.Vector3,
    tierDepth: number,
    isPlate: boolean,
    source: DamageSource,
  ): void {
    heatShearedSeamVertices(mesh.geometry, isPlate ? 0.55 : 0.3);
    this.group.add(mesh);

    spec.bounds.getSize(this.tmpSize);
    const halfHeight = Math.max(0.8, this.tmpSize.y * 0.5);
    const halfRadius = Math.max(1.2, Math.hypot(this.tmpSize.x, this.tmpSize.z) * 0.35);

    // Topple axis perpendicular to horizontal hit direction so the structure leans away dramatically
    const horiz = new THREE.Vector3(hitDir.x, 0, hitDir.z);
    if (horiz.lengthSq() < 1e-4) {
      horiz.set(Math.cos(this.rng.next() * Math.PI * 2), 0, Math.sin(this.rng.next() * Math.PI * 2));
    } else {
      horiz.normalize();
    }
    const toppleAxis = new THREE.Vector3().crossVectors(this.tmpUp, horiz).normalize();
    if (toppleAxis.lengthSq() < 1e-4) {
      toppleAxis.set(1, 0, 0);
    }

    const pushSpeed = isPlate ? this.rng.range(2.0, 4.5) : this.rng.range(4.2, 7.8) + tierDepth * 2.1;
    const liftY = isPlate ? -this.rng.range(2.5, 4.8) : this.rng.range(1.4, 3.6) + tierDepth * 0.9;
    const angularSpeed = isPlate
      ? this.rng.range(1.15, 1.85)
      : this.rng.range(0.72, 1.28) + tierDepth * 0.24;

    this.fallingBodies.push({
      id: spec.id,
      kind: spec.kind,
      source,
      mesh,
      velocity: new THREE.Vector3(horiz.x * pushSpeed, liftY, horiz.z * pushSpeed),
      angularAxis: toppleAxis,
      angularSpeed,
      yawSpin: this.rng.range(-0.28, 0.28),
      halfHeight,
      halfRadius,
      baseColor: spec.baseColor,
      glowColor: spec.glowColor,
      age: 0,
      maxAge: isPlate ? 2.2 : 2.8,
      bounces: 0,
    });
  }

  private triggerHitRecoil(nodeId: string, mesh: THREE.Mesh, hitDir: THREE.Vector3): void {
    let state = this.activeHits.get(nodeId);
    if (!state) {
      const glowAttr = mesh.geometry.getAttribute('aGlowColor');
      const paramAttr = mesh.geometry.getAttribute('aMatParams');
      state = {
        mesh,
        restPosition: mesh.position.clone(),
        recoilOffset: new THREE.Vector3(),
        timer: HIT_FLASH_DURATION,
        duration: HIT_FLASH_DURATION,
        origGlow: glowAttr ? new Float32Array(glowAttr.array as Float32Array) : null,
        origParams: paramAttr ? new Float32Array(paramAttr.array as Float32Array) : null,
      };
      this.activeHits.set(nodeId, state);
    }

    state.timer = state.duration;
    state.recoilOffset.copy(hitDir).multiplyScalar(0.45);
    mesh.position.copy(state.restPosition).add(state.recoilOffset);
    this.applyHitHeatBlend(state, 1);
  }

  private applyHitHeatBlend(state: HitRecoilState, heat: number): void {
    const glowAttr = state.mesh.geometry.getAttribute('aGlowColor');
    const paramAttr = state.mesh.geometry.getAttribute('aMatParams');
    if (glowAttr && state.origGlow) {
      const arr = glowAttr.array as Float32Array;
      const orig = state.origGlow;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = orig[i]! + (HOT_CUT_GLOW_COLOR[0] - orig[i]!) * heat;
        arr[i + 1] = orig[i + 1]! + (HOT_CUT_GLOW_COLOR[1] - orig[i + 1]!) * heat;
        arr[i + 2] = orig[i + 2]! + (HOT_CUT_GLOW_COLOR[2] - orig[i + 2]!) * heat;
      }
      glowAttr.needsUpdate = true;
    }
    if (paramAttr && state.origParams) {
      const arr = paramAttr.array as Float32Array;
      const orig = state.origParams;
      for (let i = 0; i < arr.length; i += 4) {
        arr[i + 1] = orig[i + 1]! + (2.45 - orig[i + 1]!) * heat;
        arr[i + 3] = orig[i + 3]! + (1.6 - orig[i + 3]!) * heat;
      }
      paramAttr.needsUpdate = true;
    }
  }

  private clearHitRecoil(nodeId: string, restoreVisuals: boolean): void {
    const state = this.activeHits.get(nodeId);
    if (!state) return;
    if (restoreVisuals) {
      state.mesh.position.copy(state.restPosition);
      this.applyHitHeatBlend(state, 0);
    }
    this.activeHits.delete(nodeId);
  }

  private allocateShard(preferredPalette: ShardPaletteGroup): PooledShard {
    const pool = this.shardPool;
    const len = pool.length;
    // 1. Prefer an inactive shard matching the structure's biome palette
    for (let step = 0; step < len; step++) {
      const idx = (this.shardCursor + step) % len;
      const candidate = pool[idx]!;
      if (!candidate.active && candidate.paletteGroup === preferredPalette) {
        this.shardCursor = (idx + 1) % len;
        return candidate;
      }
    }
    // 2. Any inactive shard
    for (let step = 0; step < len; step++) {
      const idx = (this.shardCursor + step) % len;
      const candidate = pool[idx]!;
      if (!candidate.active) {
        this.shardCursor = (idx + 1) % len;
        return candidate;
      }
    }
    // 3. Pool saturated: recycle oldest active shard to keep hard cap rock-solid
    let oldest = pool[0]!;
    for (let i = 1; i < len; i++) {
      if (pool[i]!.age > oldest.age) oldest = pool[i]!;
    }
    return oldest;
  }

  private spawnShardBurst(
    origin: THREE.Vector3,
    hitDir: THREE.Vector3,
    count: number,
    baseColor: RgbTuple,
    glowColor: RgbTuple,
    opts: {
      scaleMin: number;
      scaleMax: number;
      speedMin: number;
      speedMax: number;
      spreadRadius: number;
    },
  ): void {
    const paletteGroup = classifyShardPalette(baseColor, glowColor);
    for (let i = 0; i < count; i++) {
      const shard = this.allocateShard(paletteGroup);
      const az = this.rng.next() * Math.PI * 2;
      const elev = this.rng.range(-0.25, 0.95);
      const cosE = Math.cos(elev);
      const rOff = this.rng.next() * opts.spreadRadius;

      shard.active = true;
      shard.age = 0;
      shard.maxAge = this.rng.range(3.5, 5.5);
      shard.bounces = 0;

      shard.position.set(
        origin.x + Math.cos(az) * rOff,
        origin.y + this.rng.range(-opts.spreadRadius * 0.4, opts.spreadRadius * 0.6),
        origin.z + Math.sin(az) * rOff,
      );

      const speed = this.rng.range(opts.speedMin, opts.speedMax);
      shard.velocity
        .set(Math.cos(az) * cosE, Math.sin(elev) + 0.35, Math.sin(az) * cosE)
        .addScaledVector(hitDir, this.rng.range(0.45, 1.25))
        .normalize()
        .multiplyScalar(speed);

      shard.angularVelocity.set(
        this.rng.range(-5.5, 5.5),
        this.rng.range(-5.5, 5.5),
        this.rng.range(-5.5, 5.5),
      );

      const sBase = this.rng.range(opts.scaleMin, opts.scaleMax);
      shard.baseScale.set(
        sBase * this.rng.range(0.85, 1.35),
        sBase * this.rng.range(0.75, 1.25),
        sBase * this.rng.range(0.85, 1.35),
      );

      shard.mesh.position.copy(shard.position);
      shard.mesh.rotation.set(
        this.rng.next() * Math.PI * 2,
        this.rng.next() * Math.PI * 2,
        this.rng.next() * Math.PI * 2,
      );
      shard.mesh.scale.copy(shard.baseScale);
      shard.mesh.visible = true;
    }

    this.onShardBurst?.({
      point: origin.clone(),
      count,
      intensity: Math.min(1, count / 16),
    });
  }

  private shatterFallingBody(body: FallingRigidAssembly, idx: number): void {
    const shatterPoint = body.mesh.position.clone();
    const shatterDir = body.velocity.clone();
    if (shatterDir.lengthSq() > 1e-4) {
      shatterDir.y = Math.abs(shatterDir.y) * 0.35 + 0.4;
      shatterDir.normalize();
    } else {
      shatterDir.set(0, 1, 0);
    }

    const isSlab = isSlabKind(body.kind);
    const burstCount = isSlab ? 12 : 16;
    this.spawnShardBurst(shatterPoint, shatterDir, burstCount, body.baseColor, body.glowColor, {
      scaleMin: 0.9,
      scaleMax: 2.25,
      speedMin: 12,
      speedMax: 30,
      spreadRadius: Math.min(7.5, body.halfRadius),
    });

    this.onStructureCollapse?.({
      structureId: body.id,
      kind: body.kind,
      point: shatterPoint,
      severity: isSlab ? 0.55 : 0.92,
      phase: 'impact',
      source: body.source,
    });

    this.group.remove(body.mesh);
    body.mesh.geometry.dispose();
    this.fallingBodies.splice(idx, 1);
  }

  /** Steps recoil flashes, rigid-body falling assemblies, and bouncing/fading vector shards. */
  update(dt: number, world: WorldQuery): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    if (safeDt <= 0) return;

    // 1. Partial-hit recoil & heat flash recovery
    for (const [nodeId, state] of this.activeHits) {
      state.timer -= safeDt;
      if (state.timer <= 0) {
        this.clearHitRecoil(nodeId, true);
        continue;
      }
      const t = state.timer / state.duration;
      state.mesh.position.copy(state.restPosition).addScaledVector(state.recoilOffset, t * t);
      this.applyHitHeatBlend(state, t);
    }

    // 2. Rigid-body toppling & crashing upper sections / slabs
    for (let i = this.fallingBodies.length - 1; i >= 0; i--) {
      const body = this.fallingBodies[i]!;
      body.age += safeDt;
      body.velocity.y -= BODY_GRAVITY * safeDt;
      body.mesh.position.addScaledVector(body.velocity, safeDt);

      // Gravity accelerates topple tilt as the sheared tower leans further over
      body.angularSpeed = Math.min(2.6, body.angularSpeed + safeDt * 0.45);
      this.tmpAxis.copy(body.angularAxis);
      this.tmpDeltaQuat.setFromAxisAngle(this.tmpAxis, body.angularSpeed * safeDt);
      body.mesh.quaternion.premultiply(this.tmpDeltaQuat);

      if (Math.abs(body.yawSpin) > 1e-4) {
        this.tmpYawQuat.setFromAxisAngle(this.tmpUp, body.yawSpin * safeDt);
        body.mesh.quaternion.premultiply(this.tmpYawQuat);
      }

      const pos = body.mesh.position;
      const surface = world.sampleSurface(pos.x, pos.z, pos.y);
      const impactY = surface.height + body.halfHeight * 0.45;

      if (surface.surfaceType !== 'abyss' && pos.y <= impactY && body.velocity.y < 0) {
        const impactSpeed = Math.abs(body.velocity.y);
        if (impactSpeed > 10 || body.bounces >= 1 || body.age > body.maxAge) {
          this.shatterFallingBody(body, i);
          continue;
        }
        pos.y = impactY;
        body.velocity.y = impactSpeed * 0.28;
        body.velocity.x *= 0.72;
        body.velocity.z *= 0.72;
        body.angularSpeed = Math.min(2.6, body.angularSpeed + 0.55);
        body.bounces++;
        continue;
      }

      if (body.age >= body.maxAge || pos.y <= ABYSS_Y + 2) {
        this.shatterFallingBody(body, i);
      }
    }

    // 3. Tumbling pooled fracture vector shards with surface bounce & smooth derezz fade
    for (const shard of this.shardPool) {
      if (!shard.active) continue;
      shard.age += safeDt;
      if (shard.age >= shard.maxAge) {
        shard.active = false;
        shard.mesh.visible = false;
        continue;
      }

      shard.velocity.y -= SHARD_GRAVITY * safeDt;
      if (world.moveEntity) {
        const res = world.moveEntity(
          shard.position,
          this.tmpMoveDelta.set(
            shard.velocity.x * safeDt,
            shard.velocity.y * safeDt,
            shard.velocity.z * safeDt,
          ),
          {
            radius: 0.35,
            headClearance: 0.35,
            minGroundClearance: 0.32,
            maxCeilingDrop: true,
            velocity: shard.velocity,
            velocityBounce: 1.42,
          },
          this.tmpMoveRes,
        );
        if (res.blocked) {
          shard.velocity.x *= 0.78;
          shard.velocity.z *= 0.78;
          shard.angularVelocity.multiplyScalar(0.75);
          shard.bounces++;
        }
      } else {
        shard.position.addScaledVector(shard.velocity, safeDt);
        const surface = world.sampleSurface(shard.position.x, shard.position.z);
        if (surface.surfaceType !== 'abyss' && shard.position.y <= surface.height + 0.32 && shard.velocity.y < 0) {
          shard.position.y = surface.height + 0.32;
          shard.velocity.y = -shard.velocity.y * 0.42;
          shard.velocity.x *= 0.76;
          shard.velocity.z *= 0.76;
          shard.angularVelocity.multiplyScalar(0.75);
          shard.bounces++;
        }
      }

      if (shard.position.y < ABYSS_Y - 6) {
        shard.active = false;
        shard.mesh.visible = false;
        continue;
      }

      shard.mesh.position.copy(shard.position);
      shard.mesh.rotation.x += shard.angularVelocity.x * safeDt;
      shard.mesh.rotation.y += shard.angularVelocity.y * safeDt;
      shard.mesh.rotation.z += shard.angularVelocity.z * safeDt;

      // Smooth derezz scale-out over the final 28% of shard lifespan
      const lifeRatio = shard.age / shard.maxAge;
      if (lifeRatio > 0.72) {
        const fade = Math.max(0.01, 1 - (lifeRatio - 0.72) / 0.28);
        shard.mesh.scale.copy(shard.baseScale).multiplyScalar(fade);
      }
    }
  }

  getStats(): DestructionStats {
    let activeShards = 0;
    for (const s of this.shardPool) {
      if (s.active) activeShards++;
    }
    return {
      destroyedStructures: this.sectorManager.deltaLog.getTotalDestroyedCount(),
      activeFallingBodies: this.fallingBodies.length,
      activeShards,
      clearedParcels: this.sectorManager.deltaLog.getTotalClearedParcelCount(),
    };
  }

  /** Clears transient falling debris, active shards, and partial-hit timers. */
  clearTransientDebris(): void {
    for (const nodeId of Array.from(this.activeHits.keys())) {
      this.clearHitRecoil(nodeId, true);
    }
    for (const body of this.fallingBodies) {
      this.group.remove(body.mesh);
      body.mesh.geometry.dispose();
    }
    this.fallingBodies.length = 0;

    for (const shard of this.shardPool) {
      shard.active = false;
      shard.mesh.visible = false;
    }
  }

  /** Fully resets transient debris, shards, hit recoil, and partial node HP across save/mode transitions. */
  reset(): void {
    this.clearTransientDebris();
    this.nodeHp.clear();
  }

  dispose(): void {
    this.reset();
    this.group.removeFromParent();
    this.shardLibrary.dispose();
  }
}
