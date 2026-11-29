import * as THREE from 'three';
import { SeededRandom } from '../geometry/index.ts';
import type { PlayerFormId, WorldQuery } from '../player/types.ts';
import { buildQuantaShardGeometry } from './actorGeometry.ts';

export interface BlueprintCoreDropEvent {
  readonly formId: PlayerFormId;
  readonly vaultId: string;
  readonly position: THREE.Vector3;
}

export interface QuantaSystemOptions {
  scene: THREE.Scene;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial: THREE.ShaderMaterial;
  /** Maximum pooled simultaneous quanta shards (default 48). */
  maxShards?: number;
  /** Magnetic pull radius in meters (default 16). */
  magnetRadius?: number;
  /** Collection radius in meters (default 3.5). */
  collectRadius?: number;
  /** Energy restored per collected shard (default 12). */
  energyPerShard?: number;
  onCollect?: (energyGain: number, totalCollected: number, position: THREE.Vector3) => void;
  onBlueprintCollect?: (event: BlueprintCoreDropEvent) => void;
}

interface PooledQuanta {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  hoverY: number;
  phase: number;
  age: number;
  maxAge: number;
  active: boolean;
  blueprintFormId: PlayerFormId | null;
  blueprintVaultId: string | null;
  baseScale: number;
}

const DEFAULT_MAX_QUANTA = 48;
const DEFAULT_MAGNET_RADIUS = 16.0;
const DEFAULT_COLLECT_RADIUS = 3.5;
const BLUEPRINT_MAGNET_RADIUS = 18.0;
const BLUEPRINT_COLLECT_RADIUS = 6.0;
const DEFAULT_ENERGY_PER_SHARD = 12;

/**
 * Pooled collectible magnetic Quanta Shard & Blueprint Quanta Core system.
 * Standard shards magnetize within 16m (3.5m pickup, +12 Energy); glowing Blueprint Cores
 * dropped by shattered Vaults magnetize within 18m (6m pickup) and unlock their morph form.
 */
export class QuantaSystem {
  readonly group = new THREE.Group();

  private readonly geometry: THREE.BufferGeometry;
  private readonly pool: PooledQuanta[] = [];
  private readonly magnetRadius: number;
  private readonly collectRadius: number;
  private readonly energyPerShard: number;
  private readonly onCollect?: (
    energyGain: number,
    totalCollected: number,
    position: THREE.Vector3,
  ) => void;
  private readonly onBlueprintCollect?: (event: BlueprintCoreDropEvent) => void;

  private readonly rng = new SeededRandom(0x517cc1b7);
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpDelta = new THREE.Vector3();
  private cursor = 0;
  private totalCollected = 0;

  constructor(options: QuantaSystemOptions) {
    this.magnetRadius = options.magnetRadius ?? DEFAULT_MAGNET_RADIUS;
    this.collectRadius = options.collectRadius ?? DEFAULT_COLLECT_RADIUS;
    this.energyPerShard = options.energyPerShard ?? DEFAULT_ENERGY_PER_SHARD;
    this.onCollect = options.onCollect;
    this.onBlueprintCollect = options.onBlueprintCollect;

    this.group.name = 'GlowQuantaShards';
    options.scene.add(this.group);

    this.geometry = buildQuantaShardGeometry();
    const maxShards = Math.max(8, Math.floor(options.maxShards ?? DEFAULT_MAX_QUANTA));
    for (let i = 0; i < maxShards; i++) {
      const mesh = new THREE.Mesh(this.geometry, options.surfaceMaterial);
      mesh.visible = false;
      mesh.frustumCulled = true;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        hoverY: 2.0,
        phase: (i / maxShards) * Math.PI * 2,
        age: 0,
        maxAge: 55,
        active: false,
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
    // Prefer recycling oldest non-blueprint shard so Blueprint Cores are never evicted
    let oldest: PooledQuanta | null = null;
    for (let i = 0; i < len; i++) {
      const cand = this.pool[i]!;
      if (cand.blueprintFormId !== null) continue;
      if (!oldest || cand.age > oldest.age) oldest = cand;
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
    slot.blueprintFormId = formId;
    slot.blueprintVaultId = vaultId;
    slot.baseScale = 2.15;
    slot.position.set(origin.x, Math.max(origin.y + 1.4, hoverY), origin.z);
    slot.velocity.set(0, 5.2, 0);
    slot.mesh.position.copy(slot.position);
    slot.mesh.scale.setScalar(slot.baseScale);
    slot.mesh.visible = true;
  }

  /** Spawns `count` spinning collectible Quanta Shards near `origin`. */
  spawnShards(
    origin: THREE.Vector3,
    count = 2,
    scatterRadius = 2.6,
    world?: WorldQuery,
  ): void {
    const n = Math.max(1, Math.min(12, Math.floor(count)));
    for (let i = 0; i < n; i++) {
      const slot = this.allocateSlot();
      const angle = (i / n) * Math.PI * 2 + this.rng.range(-0.4, 0.4);
      const r = this.rng.range(scatterRadius * 0.35, scatterRadius);
      const sx = origin.x + Math.cos(angle) * r;
      const sz = origin.z + Math.sin(angle) * r;

      let hoverY = origin.y + 1.6;
      if (world) {
        const surf = world.sampleSurface(sx, sz);
        if (surf.surfaceType !== 'abyss') {
          hoverY = surf.height + 1.85;
        }
      }

      slot.active = true;
      slot.age = 0;
      slot.maxAge = 55;
      slot.hoverY = hoverY;
      slot.phase = this.rng.range(0, Math.PI * 2);
      slot.blueprintFormId = null;
      slot.blueprintVaultId = null;
      slot.baseScale = 1.0;
      slot.position.set(sx, Math.max(origin.y + 0.8, hoverY), sz);
      slot.velocity.set(
        Math.cos(angle) * this.rng.range(2.2, 5.2),
        this.rng.range(3.5, 6.5),
        Math.sin(angle) * this.rng.range(2.2, 5.2),
      );
      slot.mesh.position.copy(slot.position);
      slot.mesh.scale.setScalar(1.0);
      slot.mesh.visible = true;
    }
  }

  /** Steps hover bobbing, magnetic pull toward player, and collection within collectRadius. */
  update(dt: number, elapsedSec: number, playerPos: THREE.Vector3): number {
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
      const magRadius = isBlueprint ? BLUEPRINT_MAGNET_RADIUS : this.magnetRadius;
      const colRadius = isBlueprint ? BLUEPRINT_COLLECT_RADIUS : this.collectRadius;

      this.tmpDelta.subVectors(this.tmpTarget, q.position);
      const distSq = this.tmpDelta.lengthSq();

      if (distSq <= colRadius * colRadius) {
        const bpForm = q.blueprintFormId;
        const bpVault = q.blueprintVaultId;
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
            position: q.position.clone(),
          });
        } else {
          this.onCollect?.(this.energyPerShard, this.totalCollected, q.position.clone());
        }
        continue;
      }

      if (distSq <= magRadius * magRadius) {
        const dist = Math.sqrt(distSq);
        const pullT = 1 - dist / magRadius;
        const pullSpeed = (isBlueprint ? 18 : 14) + pullT * 42;
        this.tmpDelta.divideScalar(Math.max(dist, 1e-4));
        q.velocity.lerp(this.tmpDelta.multiplyScalar(pullSpeed), Math.min(1, safeDt * 8.5));
        q.position.addScaledVector(q.velocity, safeDt);
      } else {
        // Gentle settle toward hover altitude + bobbing
        q.velocity.x *= Math.max(0, 1 - safeDt * 3.8);
        q.velocity.z *= Math.max(0, 1 - safeDt * 3.8);
        const targetY = q.hoverY + Math.sin(elapsedSec * 2.8 + q.phase) * (isBlueprint ? 0.6 : 0.42);
        q.velocity.y += (targetY - q.position.y) * 7.0 * safeDt;
        q.velocity.y *= Math.max(0, 1 - safeDt * 4.5);
        q.position.addScaledVector(q.velocity, safeDt);
      }

      q.mesh.position.copy(q.position);
      q.mesh.rotation.y = elapsedSec * (isBlueprint ? 3.2 : 2.4) + q.phase;
      q.mesh.rotation.x = Math.sin(elapsedSec * 1.6 + q.phase) * 0.25;

      // Subtle fade-scale out only during last 3s of lifespan
      const rem = q.maxAge - q.age;
      const pulse = isBlueprint ? 1 + Math.sin(elapsedSec * 5.0) * 0.12 : 1;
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
      q.blueprintFormId = null;
      q.blueprintVaultId = null;
      q.mesh.visible = false;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geometry.dispose();
  }
}
