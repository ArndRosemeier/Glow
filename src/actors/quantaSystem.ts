import * as THREE from 'three';
import { SeededRandom } from '../geometry/index.ts';
import type { PlayerFormId, WorldQuery } from '../player/types.ts';
import {
  WorldBody,
  createMoveEntityResult,
  type MoveEntityOptions,
  type MoveEntityResult,
  type ReadonlyVec3,
} from '../world/entityMotion.ts';
import { buildQuantaShardGeometry } from './actorGeometry.ts';

export interface QuantaWorldQuery {
  hasLineOfSight?(from: THREE.Vector3, to: THREE.Vector3, targetMargin?: number): boolean;
  moveEntity?(
    position: THREE.Vector3,
    delta: THREE.Vector3,
    opts: MoveEntityOptions,
    out?: MoveEntityResult,
  ): MoveEntityResult;
}

export type QuantaTier = 1 | 2 | 3;

export interface QuantaTierSpec {
  readonly tier: QuantaTier;
  readonly label: string;
  readonly scale: number;
  readonly quantaValue: number;
  readonly energyValue: number;
}

export const QUANTA_TIER_SPECS: Readonly<Record<QuantaTier, QuantaTierSpec>> = Object.freeze({
  1: { tier: 1, label: 'CYAN SHARD', scale: 1.0, quantaValue: 10, energyValue: 12 },
  2: { tier: 2, label: 'GOLD CORE', scale: 1.45, quantaValue: 30, energyValue: 24 },
  3: { tier: 3, label: 'PRISM SINGULARITY', scale: 1.95, quantaValue: 75, energyValue: 45 },
});

export interface QuantaCollectEvent {
  readonly tier: QuantaTier;
  readonly quantaValue: number;
  readonly energyValue: number;
  readonly totalCollected: number;
  readonly position: THREE.Vector3;
}

export interface BlueprintCoreDropEvent {
  readonly formId: PlayerFormId;
  readonly vaultId: string;
  readonly position: THREE.Vector3;
}

export interface QuantaSystemOptions {
  scene: THREE.Scene;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial: THREE.ShaderMaterial;
  /** Maximum pooled simultaneous quanta shards (default 56). */
  maxShards?: number;
  /** Magnetic pull radius in meters (default 16). */
  magnetRadius?: number;
  /** Collection radius in meters (default 3.5). */
  collectRadius?: number;
  /** Energy restored per collected Tier-1 shard (default 12). */
  energyPerShard?: number;
  onCollect?: (energyGain: number, totalCollected: number, position: THREE.Vector3) => void;
  onQuantaCollect?: (event: QuantaCollectEvent) => void;
  onBlueprintCollect?: (event: BlueprintCoreDropEvent) => void;
}

/** Pooled collectible Quanta shard; position is owned by `body` and MUST move via `SectorManager.moveEntity`. */
interface PooledQuanta {
  mesh: THREE.Mesh;
  readonly body: WorldBody;
  readonly position: ReadonlyVec3;
  velocity: THREE.Vector3;
  hoverY: number;
  phase: number;
  age: number;
  maxAge: number;
  active: boolean;
  tier: QuantaTier;
  blueprintFormId: PlayerFormId | null;
  blueprintVaultId: string | null;
  baseScale: number;
}

const DEFAULT_MAX_QUANTA = 56;
const DEFAULT_MAGNET_RADIUS = 16.0;
const DEFAULT_COLLECT_RADIUS = 3.5;
const BLUEPRINT_MAGNET_RADIUS = 18.0;
const BLUEPRINT_COLLECT_RADIUS = 6.0;
const DEFAULT_ENERGY_PER_SHARD = 12;

/**
 * Pooled collectible magnetic 3-Tier Quanta Crystal & Blueprint Quanta Core system:
 * - Tier 1 (Cyan Shard): 1.0x scale, +10 Q, +12 E
 * - Tier 2 (Gold/Amber Core): 1.45x scale, +30 Q, +24 E
 * - Tier 3 (Magenta-White Prism Singularity): 1.95x scale, +75 Q, +45 E
 * Uses strictly the canonical `tronVectorSurface` material (zero new shaders).
 */
export class QuantaSystem {
  readonly group = new THREE.Group();

  private readonly geometries: Readonly<Record<QuantaTier, THREE.BufferGeometry>>;
  private readonly pool: PooledQuanta[] = [];
  private readonly magnetRadius: number;
  private readonly collectRadius: number;
  private readonly energyPerShard: number;
  private readonly onCollect?: (
    energyGain: number,
    totalCollected: number,
    position: THREE.Vector3,
  ) => void;
  private readonly onQuantaCollect?: (event: QuantaCollectEvent) => void;
  private readonly onBlueprintCollect?: (event: BlueprintCoreDropEvent) => void;

  private readonly rng = new SeededRandom(0x517cc1b7);
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpDelta = new THREE.Vector3();
  private readonly tmpMoveDelta = new THREE.Vector3();
  private readonly tmpMoveRes: MoveEntityResult = createMoveEntityResult();
  private cursor = 0;
  private totalCollected = 0;

  constructor(options: QuantaSystemOptions) {
    this.magnetRadius = options.magnetRadius ?? DEFAULT_MAGNET_RADIUS;
    this.collectRadius = options.collectRadius ?? DEFAULT_COLLECT_RADIUS;
    this.energyPerShard = options.energyPerShard ?? DEFAULT_ENERGY_PER_SHARD;
    this.onCollect = options.onCollect;
    this.onQuantaCollect = options.onQuantaCollect;
    this.onBlueprintCollect = options.onBlueprintCollect;

    this.group.name = 'GlowQuantaShards';
    options.scene.add(this.group);

    this.geometries = {
      1: buildQuantaShardGeometry(1),
      2: buildQuantaShardGeometry(2),
      3: buildQuantaShardGeometry(3),
    };
    const maxShards = Math.max(8, Math.floor(options.maxShards ?? DEFAULT_MAX_QUANTA));
    for (let i = 0; i < maxShards; i++) {
      const mesh = new THREE.Mesh(this.geometries[1], options.surfaceMaterial);
      mesh.visible = false;
      mesh.frustumCulled = true;
      this.group.add(mesh);
      const body = new WorldBody();
      this.pool.push({
        mesh,
        body,
        position: body.position,
        velocity: new THREE.Vector3(),
        hoverY: 2.0,
        phase: (i / maxShards) * Math.PI * 2,
        age: 0,
        maxAge: 55,
        active: false,
        tier: 1,
        blueprintFormId: null,
        blueprintVaultId: null,
        baseScale: 1.0,
      });
    }
  }

  get collectedCount(): number {
    return this.totalCollected;
  }

  get activeCount(): number {
    let n = 0;
    for (const q of this.pool) {
      if (q.active) n++;
    }
    return n;
  }

  get activeBlueprintCoreCount(): number {
    let n = 0;
    for (const q of this.pool) {
      if (q.active && q.blueprintFormId !== null) n++;
    }
    return n;
  }

  getActiveTierCounts(): Record<QuantaTier, number> {
    const counts: Record<QuantaTier, number> = { 1: 0, 2: 0, 3: 0 };
    for (const q of this.pool) {
      if (q.active && q.blueprintFormId === null) {
        counts[q.tier]++;
      }
    }
    return counts;
  }

  private allocateSlot(): PooledQuanta {
    const len = this.pool.length;
    for (let step = 0; step < len; step++) {
      const idx = (this.cursor + step) % len;
      const q = this.pool[idx]!;
      if (!q.active) {
        this.cursor = (idx + 1) % len;
        return q;
      }
    }
    // Prefer recycling oldest Tier-1 non-blueprint shard so high-tier crystals & Blueprint Cores are preserved
    let oldest: PooledQuanta | null = null;
    for (let i = 0; i < len; i++) {
      const cand = this.pool[i]!;
      if (cand.blueprintFormId !== null) continue;
      if (!oldest || cand.tier < oldest.tier || (cand.tier === oldest.tier && cand.age > oldest.age)) {
        oldest = cand;
      }
    }
    return oldest ?? this.pool[0]!;
  }

  /** Spawns a glowing magnetic Blueprint Quanta Core (18m magnet, 6m pickup) when a Vault shatters. */
  spawnBlueprintCore(
    origin: THREE.Vector3,
    formId: PlayerFormId,
    vaultId: string,
    world?: WorldQuery,
  ): void {
    const slot = this.allocateSlot();
    let hoverY = origin.y + 2.4;
    if (world) {
      const surf = world.sampleSurface(origin.x, origin.z);
      if (surf.surfaceType !== 'abyss') {
        hoverY = surf.height + 2.6;
      }
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 180;
    slot.hoverY = hoverY;
    slot.phase = 0;
    slot.tier = 3;
    slot.blueprintFormId = formId;
    slot.blueprintVaultId = vaultId;
    slot.baseScale = 2.15;
    slot.mesh.geometry = this.geometries[3];
    slot.body.placeAt(origin.x, Math.max(origin.y + 1.4, hoverY), origin.z);
    slot.velocity.set(0, 5.2, 0);
    slot.mesh.position.set(slot.position.x, slot.position.y, slot.position.z);
    slot.mesh.scale.setScalar(slot.baseScale);
    slot.mesh.visible = true;
  }

  /** Spawns `count` spinning collectible Quanta Crystals of `tier` (`1 | 2 | 3`) near `origin`. */
  spawnShards(
    origin: THREE.Vector3,
    count = 2,
    scatterRadius = 2.6,
    world?: WorldQuery,
    tier: QuantaTier = 1,
  ): void {
    const spec = QUANTA_TIER_SPECS[tier];
    const n = Math.max(1, Math.min(12, Math.floor(count)));
    for (let i = 0; i < n; i++) {
      const slot = this.allocateSlot();
      const angle = (i / n) * Math.PI * 2 + this.rng.range(-0.4, 0.4);
      const r = n === 1 ? Math.min(scatterRadius, 0.35) : this.rng.range(scatterRadius * 0.35, scatterRadius);
      const sx = origin.x + Math.cos(angle) * r;
      const sz = origin.z + Math.sin(angle) * r;

      let hoverY = origin.y + 1.6 + (tier - 1) * 0.35;
      if (world) {
        const surf = world.sampleSurface(sx, sz);
        if (surf.surfaceType !== 'abyss') {
          hoverY = surf.height + 1.85 + (tier - 1) * 0.4;
        }
      }

      slot.active = true;
      slot.age = 0;
      slot.maxAge = tier === 3 ? 95 : tier === 2 ? 75 : 55;
      slot.hoverY = hoverY;
      slot.phase = this.rng.range(0, Math.PI * 2);
      slot.tier = tier;
      slot.blueprintFormId = null;
      slot.blueprintVaultId = null;
      slot.baseScale = spec.scale;
      slot.mesh.geometry = this.geometries[tier];
      slot.body.placeAt(origin.x, Math.max(origin.y + 0.8, hoverY), origin.z);
      slot.body.move(
        world,
        this.tmpMoveDelta.set(sx - origin.x, 0, sz - origin.z),
        { radius: 0.45, headClearance: 0.45, minGroundClearance: 0.35, maxCeilingDrop: true },
        this.tmpMoveRes,
      );
      slot.velocity.set(
        Math.cos(angle) * this.rng.range(2.2, 5.2),
        this.rng.range(3.5, 6.5),
        Math.sin(angle) * this.rng.range(2.2, 5.2),
      );
      slot.mesh.position.set(slot.position.x, slot.position.y, slot.position.z);
      slot.mesh.scale.setScalar(spec.scale);
      slot.mesh.visible = true;
    }
  }

  /** Steps hover bobbing, LOS-gated magnetic pull toward player, solid-world motion, and collection. */
  update(
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    world?: QuantaWorldQuery,
  ): number {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    if (safeDt <= 0) return 0;

    this.tmpTarget.set(playerPos.x, playerPos.y + 1.25, playerPos.z);
    let collectedThisFrame = 0;

    for (const q of this.pool) {
      if (!q.active) continue;
      q.age += safeDt;
      if (q.age >= q.maxAge) {
        q.active = false;
        q.blueprintFormId = null;
        q.blueprintVaultId = null;
        q.mesh.visible = false;
        continue;
      }

      const isBlueprint = q.blueprintFormId !== null;
      const magRadius = isBlueprint
        ? BLUEPRINT_MAGNET_RADIUS
        : this.magnetRadius + (q.tier - 1) * 2.5;
      const colRadius = isBlueprint
        ? BLUEPRINT_COLLECT_RADIUS
        : this.collectRadius + (q.tier - 1) * 0.45;

      this.tmpDelta.set(
        this.tmpTarget.x - q.position.x,
        this.tmpTarget.y - q.position.y,
        this.tmpTarget.z - q.position.z,
      );
      const distSq = this.tmpDelta.lengthSq();
      const withinMagnet = distSq <= magRadius * magRadius;
      const hasClearPath =
        !withinMagnet ||
        !world?.hasLineOfSight ||
        world.hasLineOfSight(q.body.asReadonlyVector3(), this.tmpTarget, 0.35);

      if (distSq <= colRadius * colRadius && hasClearPath) {
        const bpForm = q.blueprintFormId;
        const bpVault = q.blueprintVaultId;
        const tier = q.tier;
        q.active = false;
        q.blueprintFormId = null;
        q.blueprintVaultId = null;
        q.mesh.visible = false;
        this.totalCollected++;
        collectedThisFrame++;
        if (bpForm && bpVault) {
          this.onBlueprintCollect?.({
            formId: bpForm,
            vaultId: bpVault,
            position: q.body.clonePosition(),
          });
        } else {
          const spec = QUANTA_TIER_SPECS[tier];
          const energyValue = tier === 1 ? this.energyPerShard : spec.energyValue;
          const posClone = q.body.clonePosition();
          this.onCollect?.(energyValue, this.totalCollected, posClone);
          this.onQuantaCollect?.({
            tier,
            quantaValue: spec.quantaValue,
            energyValue,
            totalCollected: this.totalCollected,
            position: posClone,
          });
        }
        continue;
      }

      if (withinMagnet && hasClearPath) {
        const dist = Math.sqrt(distSq);
        const pullT = 1 - dist / magRadius;
        const pullSpeed = (isBlueprint ? 18 : 14 + (q.tier - 1) * 2) + pullT * 42;
        this.tmpDelta.divideScalar(Math.max(dist, 1e-4));
        q.velocity.lerp(this.tmpDelta.multiplyScalar(pullSpeed), Math.min(1, safeDt * 8.5));
      } else {
        // Gentle settle toward hover altitude + bobbing
        q.velocity.x *= Math.max(0, 1 - safeDt * 3.8);
        q.velocity.z *= Math.max(0, 1 - safeDt * 3.8);
        const targetY =
          q.hoverY +
          Math.sin(elapsedSec * (2.8 + (q.tier - 1) * 0.35) + q.phase) *
            (isBlueprint ? 0.6 : 0.42 + (q.tier - 1) * 0.12);
        q.velocity.y += (targetY - q.position.y) * 7.0 * safeDt;
        q.velocity.y *= Math.max(0, 1 - safeDt * 4.5);
      }

      q.body.move(
        world,
        this.tmpMoveDelta.set(
          q.velocity.x * safeDt,
          q.velocity.y * safeDt,
          q.velocity.z * safeDt,
        ),
        {
          radius: 0.45,
          headClearance: 0.45,
          minGroundClearance: 0.35,
          maxCeilingDrop: true,
          velocity: q.velocity,
          velocityBounce: 1.35,
        },
        this.tmpMoveRes,
      );

      q.mesh.position.set(q.position.x, q.position.y, q.position.z);
      q.mesh.rotation.y = elapsedSec * (isBlueprint ? 3.2 : 2.2 + (q.tier - 1) * 0.45) + q.phase;
      q.mesh.rotation.x = Math.sin(elapsedSec * 1.6 + q.phase) * 0.25;

      // Subtle fade-scale out only during last 3s of lifespan
      const rem = q.maxAge - q.age;
      const pulse =
        isBlueprint || q.tier === 3
          ? 1 + Math.sin(elapsedSec * 5.0 + q.phase) * 0.11
          : q.tier === 2
            ? 1 + Math.sin(elapsedSec * 3.8 + q.phase) * 0.06
            : 1;
      const scale = (rem < 3.0 ? Math.max(0.05, rem / 3.0) : 1.0) * q.baseScale * pulse;
      q.mesh.scale.setScalar(scale);
    }

    return collectedThisFrame;
  }

  /** Clears all active shards and resets collected counter (e.g. on run reset). */
  reset(): void {
    this.totalCollected = 0;
    for (const q of this.pool) {
      q.active = false;
      q.tier = 1;
      q.blueprintFormId = null;
      q.blueprintVaultId = null;
      q.mesh.visible = false;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geometries[1].dispose();
    this.geometries[2].dispose();
    this.geometries[3].dispose();
  }
}
