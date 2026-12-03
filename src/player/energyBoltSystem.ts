import * as THREE from 'three';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  ProjectileBody,
  createStepProjectileResult,
  type ReadonlyVec3,
  type StepProjectileResult,
} from '../world/entityMotion.ts';
import type { EnergyPool } from './energyPool.ts';
import {
  alignPlanarEffectToNormal,
  findProximityAirburstTarget,
  resolveAimWorldPoint,
  type ProximityAirburstTarget,
} from './formShared.ts';
import type { WorldHit, WorldQuery } from './types.ts';

export interface RicochetEvent {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly incomingDir: THREE.Vector3;
  readonly reflectedDir: THREE.Vector3;
  readonly bounceIndex: number;
  readonly surfaceClass: 'mirror' | 'indestructible';
  readonly structureId?: string;
}

export interface EnergyBoltSystemOptions {
  energyPool: EnergyPool;
  /** Energy cost per shot (default 8). */
  energyCost?: number;
  /** Energy regen lockout per shot in seconds (default 0.55). */
  lockoutSec?: number;
  /** Minimum interval between shots in seconds (default 0.18). */
  cooldownSec?: number;
  /** Projectile velocity in m/s (default 165). */
  boltSpeed?: number;
  /** Structural damage dealt per Energy Bolt impact (default 38). */
  boltDamage?: number;
  /** Maximum mirror/indestructible ricochet bounces per bolt (default 3). */
  maxBounces?: number;
  /** Bank-shot bonus damage multiplier after >= 1 ricochet (default 1.25 -> +25%). */
  ricochetBonusMultiplier?: number;
  /** Optional callback invoked when a bolt or salvo fires. */
  onBoltFire?: (origin: THREE.Vector3, direction: THREE.Vector3, count?: number) => void;
  /** Optional callback invoked when a bolt ricochets off a mirror or indestructible surface. */
  onBoltRicochet?: (event: RicochetEvent) => void;
  /** Optional callback invoked when a bolt impacts world geometry or a destructible structure. */
  onBoltImpact?: (hit: WorldHit, direction: THREE.Vector3, damage: number, bounces: number) => void;
  /** Optional callback to register canonical ShaderMaterials with RendererPipeline. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

/** Pooled player Energy Bolt; position is owned by `body` and MUST advance via `SectorManager.stepProjectile`. */
interface ActiveBolt {
  mesh: THREE.Mesh;
  readonly body: ProjectileBody;
  readonly position: ReadonlyVec3;
  direction: THREE.Vector3;
  homingTargetId: string | null;
  bounces: number;
  age: number;
  maxAge: number;
  active: boolean;
  cosmetic: boolean;
}

interface ActiveSpark {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  defaultColor: number;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  active: boolean;
}

interface ActiveScorch {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

const MAX_ACTIVE_BOLTS = 36;
const MAX_ACTIVE_SPARKS = 96;
const MAX_ACTIVE_SCORCHES = 16;
const SPARKS_PER_IMPACT = 20;
const SPARKS_PER_RICOCHET = 16;
const DEFAULT_MAX_BOUNCES = 3;
const DEFAULT_RICOCHET_BONUS = 1.25;
const RICOCHET_NORMAL_OFFSET = 0.14;
const RICOCHET_LIFE_BONUS_SEC = 0.45;
const RICOCHET_MAX_AGE_SEC = 3.6;

/** Creates crossed dual-quad elongated plasma bolt geometry aligned along local -Z. */
function createBoltGeometry(length = 4.6, width = 0.28): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const positions = new Float32Array([
    // Horizontal fin quad (u: 0 tail -> 1 nose)
    -halfW, 0, length,
     halfW, 0, length,
     halfW, 0, 0,
    -halfW, 0, 0,
    // Vertical fin quad
    0, -halfW, length,
    0,  halfW, length,
    0,  halfW, 0,
    0, -halfW, 0,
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
 * Computes Mirror Resonance AoE pulse damage with linear falloff from `1.0x` at impact
 * down to `0.45x` at `radius` (`0` outside `radius`).
 */
export function computeMirrorPulseFalloffDamage(
  distance: number,
  radius: number,
  maxDamage: number,
): number {
  if (!Number.isFinite(distance) || !Number.isFinite(radius) || radius <= 0 || distance > radius) {
    return 0;
  }
  const t = Math.max(0, Math.min(1, distance / radius));
  return Math.round(maxDamage * (1 - 0.55 * t));
}

/**
 * Pooled Energy Bolt projectile, muzzle flash, mirror ricochet reflection physics,
 * crystalline impact/prism spark burst, and glowing laser scorch decal system.
 * Uses strictly the canonical `tronRibbonEffect` shader with zero runtime compiles.
 */
export class EnergyBoltSystem {
  readonly group = new THREE.Group();

  private readonly energyPool: EnergyPool;
  private readonly energyCost: number;
  private readonly lockoutSec: number;
  private cooldownSec: number;
  private boltSpeed: number;
  private boltDamage: number;
  private boltMaxRange = 360;
  private boltSplashRadius = 0;
  private damageMultiplier = 1.0;
  private maxBounces: number;
  private ricochetBonusMultiplier: number;
  private readonly onBoltFire?: (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    count?: number,
  ) => void;
  private readonly onBoltRicochet?: (event: RicochetEvent) => void;
  private readonly onBoltImpact?: (
    hit: WorldHit,
    direction: THREE.Vector3,
    damage: number,
    bounces: number,
  ) => void;

  private readonly boltGeometry: THREE.BufferGeometry;
  private readonly sparkGeometry: THREE.BufferGeometry;
  private readonly scorchGeometry: THREE.BufferGeometry;
  private readonly boltMaterial: THREE.ShaderMaterial;
  private readonly muzzleMaterial: THREE.ShaderMaterial;
  private readonly muzzleMesh: THREE.Mesh;

  private readonly bolts: ActiveBolt[] = [];
  private readonly sparks: ActiveSpark[] = [];
  private readonly scorches: ActiveScorch[] = [];

  private cooldownRemaining = 0;
  private muzzleFlashTimer = 0;
  private sparkCursor = 0;
  private scorchCursor = 0;
  private sparkSeed = 1337;
  private _totalRicochets = 0;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpTangentA = new THREE.Vector3();
  private readonly tmpTangentB = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpIncoming = new THREE.Vector3();
  private readonly tmpNextPos = new THREE.Vector3();
  private readonly tmpAirburstPoint = new THREE.Vector3();
  private readonly tmpStepResult: StepProjectileResult = createStepProjectileResult();

  constructor(options: EnergyBoltSystemOptions) {
    this.group.name = 'EnergyBoltSystem';
    this.energyPool = options.energyPool;
    this.energyCost = options.energyCost ?? 8;
    this.lockoutSec = options.lockoutSec ?? 0.55;
    this.cooldownSec = options.cooldownSec ?? 0.18;
    this.boltSpeed = options.boltSpeed ?? 165;
    this.boltDamage = options.boltDamage ?? 38;
    this.maxBounces = Math.max(0, Math.floor(options.maxBounces ?? DEFAULT_MAX_BOUNCES));
    this.ricochetBonusMultiplier = Math.max(
      1.0,
      options.ricochetBonusMultiplier ?? DEFAULT_RICOCHET_BONUS,
    );
    this.onBoltFire = options.onBoltFire;
    this.onBoltRicochet = options.onBoltRicochet;
    this.onBoltImpact = options.onBoltImpact;

    this.boltGeometry = createBoltGeometry(4.6, 0.3);
    this.sparkGeometry = new THREE.PlaneGeometry(0.18, 0.72);
    this.scorchGeometry = new THREE.PlaneGeometry(1.55, 1.55);

    this.boltMaterial = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.6,
      opacity: 0.98,
      pulseSpeed: 3.2,
      additive: true,
    });
    options.onMaterialCreated?.(this.boltMaterial);

    this.muzzleMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x3ef8ff,
      coreColor: 0xffffff,
      intensity: 3.8,
      opacity: 0.0,
      pulseSpeed: 4.0,
      additive: true,
    });
    options.onMaterialCreated?.(this.muzzleMaterial);

    this.muzzleMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), this.muzzleMaterial);
    this.muzzleMesh.visible = false;
    this.muzzleMesh.frustumCulled = false;
    this.group.add(this.muzzleMesh);

    // Pre-allocate bolt pool
    for (let i = 0; i < MAX_ACTIVE_BOLTS; i++) {
      const mesh = new THREE.Mesh(this.boltGeometry, this.boltMaterial);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const body = new ProjectileBody();
      this.bolts.push({
        mesh,
        body,
        position: body.position,
        direction: new THREE.Vector3(0, 0, -1),
        homingTargetId: null,
        bounces: 0,
        age: 0,
        maxAge: 2.2,
        active: false,
        cosmetic: false,
      });
    }

    // Pre-allocate spark shard pool (reusing the same canonical shader program)
    for (let i = 0; i < MAX_ACTIVE_SPARKS; i++) {
      const defaultColor = i % 3 === 0 ? 0xff9b30 : 0x2cf6ff;
      const mat = createRibbonEffectMaterial({
        mode: 'mote',
        color: defaultColor,
        coreColor: 0xffffff,
        intensity: 3.4,
        opacity: 0.0,
        pulseSpeed: 3.0,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      const mesh = new THREE.Mesh(this.sparkGeometry, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.sparks.push({
        mesh,
        material: mat,
        defaultColor,
        velocity: new THREE.Vector3(),
        age: 0,
        maxAge: 0.42,
        active: false,
      });
    }

    // Pre-allocate glowing scorch decal ring pool
    for (let i = 0; i < MAX_ACTIVE_SCORCHES; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0xff6e24,
        coreColor: 0x7efaff,
        intensity: 2.5,
        opacity: 0.0,
        pulseSpeed: 1.4,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      const mesh = new THREE.Mesh(this.scorchGeometry, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.scorches.push({
        mesh,
        material: mat,
        age: 0,
        maxAge: 3.6,
        active: false,
      });
    }
  }

  private countActive(pool: readonly { active: boolean }[]): number {
    let count = 0;
    for (const item of pool) {
      if (item.active) count++;
    }
    return count;
  }

  get activeBoltCount(): number {
    return this.countActive(this.bolts);
  }

  get activeSparkCount(): number {
    return this.countActive(this.sparks);
  }

  get activeScorchCount(): number {
    return this.countActive(this.scorches);
  }

  get totalRicochets(): number {
    return this._totalRicochets;
  }

  get speed(): number {
    return this.boltSpeed;
  }

  get currentMaxBounces(): number {
    return this.maxBounces;
  }

  get currentRicochetBonusMultiplier(): number {
    return this.ricochetBonusMultiplier;
  }

  get currentSplashRadius(): number {
    return this.boltSplashRadius;
  }

  /** Applies live Prism Resonance & Allied perk modifiers (`maxBounces`, `ricochetBonusMultiplier`, `damageMultiplier`). */
  setUpgradeModifiers({
    maxBounces,
    ricochetBonusMultiplier,
    damageMultiplier,
  }: {
    maxBounces?: number;
    ricochetBonusMultiplier?: number;
    damageMultiplier?: number;
  }): void {
    this.maxBounces = Math.max(0, Math.floor(maxBounces ?? this.maxBounces));
    this.ricochetBonusMultiplier = Math.max(1.0, ricochetBonusMultiplier ?? this.ricochetBonusMultiplier);
    if (damageMultiplier !== undefined && Number.isFinite(damageMultiplier)) {
      this.damageMultiplier = Math.max(0.25, Math.min(4.0, damageMultiplier));
    }
  }

  /** Applies active faction vehicle weapon stats and glow color (zero runtime shader compiles). */
  setFactionWeaponProfile(profile: {
    readonly boltDamage?: number;
    readonly cooldownSec?: number;
    readonly boltSpeed?: number;
    readonly maxRange?: number;
    readonly splashRadius?: number;
    readonly accentHex?: number;
  }): void {
    if (profile.boltDamage !== undefined && Number.isFinite(profile.boltDamage)) {
      this.boltDamage = Math.max(8, Math.min(120, profile.boltDamage));
    }
    if (profile.cooldownSec !== undefined && Number.isFinite(profile.cooldownSec)) {
      this.cooldownSec = Math.max(0.1, Math.min(1.5, profile.cooldownSec));
    }
    if (profile.boltSpeed !== undefined && Number.isFinite(profile.boltSpeed)) {
      this.boltSpeed = Math.max(60, Math.min(320, profile.boltSpeed));
    }
    if (profile.maxRange !== undefined && Number.isFinite(profile.maxRange)) {
      this.boltMaxRange = Math.max(60, Math.min(500, profile.maxRange));
    }
    if (profile.splashRadius !== undefined && Number.isFinite(profile.splashRadius)) {
      this.boltSplashRadius = Math.max(0, Math.min(20, profile.splashRadius));
    }
    if (profile.accentHex !== undefined && Number.isFinite(profile.accentHex)) {
      const uBolt = this.boltMaterial.uniforms['uColor'];
      if (uBolt && uBolt.value instanceof THREE.Color) {
        uBolt.value.setHex(profile.accentHex);
      }
      const uMuzzle = this.muzzleMaterial.uniforms['uColor'];
      if (uMuzzle && uMuzzle.value instanceof THREE.Color) {
        uMuzzle.value.setHex(profile.accentHex);
      }
    }
  }

  private orientBoltMesh(bolt: ActiveBolt): void {
    bolt.mesh.position.set(bolt.position.x, bolt.position.y, bolt.position.z);
    this.tmpLookTarget.set(
      bolt.position.x + bolt.direction.x,
      bolt.position.y + bolt.direction.y,
      bolt.position.z + bolt.direction.z,
    );
    bolt.mesh.lookAt(this.tmpLookTarget);
  }

  private spawnBolt(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    homingTargetId: string | null,
    cosmetic = false,
  ): void {
    const slot = this.bolts.find((b) => !b.active) ?? this.bolts[0]!;
    slot.active = true;
    slot.cosmetic = cosmetic;
    slot.age = 0;
    slot.maxAge = Math.max(1.2, Math.min(3.2, this.boltMaxRange / Math.max(40, this.boltSpeed)));
    slot.bounces = 0;
    slot.body.launchFrom(origin);
    slot.direction.copy(direction).normalize();
    slot.homingTargetId = homingTargetId;
    this.orientBoltMesh(slot);
    slot.mesh.visible = true;
  }

  /**
   * Spawns a cosmetic remote-pilot Energy Bolt from the existing pre-allocated pool.
   * Zero local energy drain, zero cooldown impact, zero double-damage on impact.
   */
  spawnRemoteBolt(origin: THREE.Vector3, direction: THREE.Vector3): void {
    if (direction.lengthSq() < 1e-6) return;
    this.spawnBolt(origin, direction, null, true);
  }

  private triggerMuzzleFlash(muzzlePosition: THREE.Vector3, aimOrigin: THREE.Vector3): void {
    this.muzzleFlashTimer = 0.075;
    this.muzzleMesh.position.copy(muzzlePosition);
    this.muzzleMesh.lookAt(aimOrigin);
    this.muzzleMesh.visible = true;
    if (this.muzzleMaterial.uniforms['uOpacity']) {
      this.muzzleMaterial.uniforms['uOpacity'].value = 0.95;
    }
  }

  /**
   * Attempts to fire an Energy Bolt (or staggered Twin-Bolt pair when `twinBolt: true`) from
   * `muzzlePosition` toward the aimed 3D point. Enforces cooldown and single EnergyPool spend.
   */
  tryFire(
    muzzlePosition: THREE.Vector3,
    aimOrigin: THREE.Vector3,
    aimDirection: THREE.Vector3,
    world: WorldQuery,
    options?: {
      overrideAimPoint?: THREE.Vector3 | null;
      homingTargetId?: string | null;
      twinBolt?: boolean;
    },
  ): boolean {
    if (this.cooldownRemaining > 0) {
      return false;
    }
    if (!this.energyPool.trySpend(this.energyCost, this.lockoutSec)) {
      return false;
    }

    if (options?.overrideAimPoint) {
      this.tmpTarget.copy(options.overrideAimPoint);
    } else {
      resolveAimWorldPoint(aimOrigin, aimDirection, world, 240, 180, 3.5, this.tmpTarget);
    }

    this.tmpDir.subVectors(this.tmpTarget, muzzlePosition);
    if (this.tmpDir.lengthSq() < 1e-6) {
      this.tmpDir.copy(aimDirection);
    }
    this.tmpDir.normalize();

    let launched = 1;
    if (options?.twinBolt) {
      const lateralRight = this.tmpTangentA.crossVectors(this.tmpDir, this.tmpUp);
      if (lateralRight.lengthSq() < 1e-6) {
        lateralRight.set(1, 0, 0);
      } else {
        lateralRight.normalize();
      }
      const leftOrigin = muzzlePosition.clone().addScaledVector(lateralRight, -0.45);
      const rightOrigin = muzzlePosition
        .clone()
        .addScaledVector(lateralRight, 0.45)
        .addScaledVector(this.tmpDir, -0.85);
      this.spawnBolt(leftOrigin, this.tmpDir, options.homingTargetId ?? null);
      this.spawnBolt(rightOrigin, this.tmpDir, options.homingTargetId ?? null);
      launched = 2;
    } else {
      this.spawnBolt(muzzlePosition, this.tmpDir, options?.homingTargetId ?? null);
    }
    this.cooldownRemaining = this.cooldownSec;
    this.triggerMuzzleFlash(muzzlePosition, aimOrigin);
    this.onBoltFire?.(muzzlePosition.clone(), this.tmpDir.clone(), launched);
    return true;
  }

  /** Immediately clears weapon fire cooldown (e.g. Zephyr Kite Vector Snap-Boost salvo reset). */
  resetCooldown(): void {
    this.cooldownRemaining = 0;
  }

  /**
   * Form 3 (Delta Wing) Shatter Salvo: spends 16 E (0.9s lockout, 0.42s cooldown) to launch
   * 3 (or 5 with Storm Salvo Matrix overclock) synchronized bolts fanning outward onto locked targets.
   */
  tryFireSalvo(
    muzzles: readonly THREE.Vector3[],
    aimOrigin: THREE.Vector3,
    aimDirection: THREE.Vector3,
    world: WorldQuery,
    options?: {
      targets?: readonly { id: string | null; aimPoint: THREE.Vector3 }[];
      maxBolts?: number;
      energyCost?: number;
      lockoutSec?: number;
      cooldownSec?: number;
    },
  ): number {
    if (this.cooldownRemaining > 0 || muzzles.length === 0) {
      return 0;
    }
    const cost = options?.energyCost ?? 16;
    const lockout = options?.lockoutSec ?? 0.9;
    const cooldown = options?.cooldownSec ?? 0.42;
    if (!this.energyPool.trySpend(cost, lockout)) {
      return 0;
    }

    const defaultPoint = resolveAimWorldPoint(
      aimOrigin,
      aimDirection,
      world,
      240,
      180,
      3.5,
      new THREE.Vector3(),
    );

    const targets = options?.targets ?? [];
    const lateralRight = this.tmpTangentA.crossVectors(aimDirection, this.tmpUp);
    if (lateralRight.lengthSq() < 1e-6) {
      lateralRight.set(1, 0, 0);
    } else {
      lateralRight.normalize();
    }

    const launchCount = Math.max(3, Math.min(5, Math.floor(options?.maxBolts ?? 3)));
    const fanOffsets = [0, -0.085, 0.085, -0.165, 0.165];
    const spreadOffsets = [0, -0.042, 0.042, -0.082, 0.082];
    const centerMuzzle = muzzles[0]!;
    const launchDir = new THREE.Vector3();

    for (let i = 0; i < launchCount; i++) {
      const muzzle = muzzles[i % muzzles.length] ?? centerMuzzle;
      const locked = targets.length > 0 ? targets[i % targets.length]! : null;
      const targetPt = locked ? locked.aimPoint : defaultPoint;
      const isHoming = Boolean(locked && locked.id !== null);

      launchDir.subVectors(targetPt, muzzle);
      if (launchDir.lengthSq() < 1e-6) {
        launchDir.copy(aimDirection);
      }
      launchDir.normalize();

      // Fan outward gracefully when homing; tighter spread for predictive lead or unlocked forward bursts
      const lat = isHoming ? fanOffsets[i]! : spreadOffsets[i]!;
      if (Math.abs(lat) > 1e-5) {
        launchDir.addScaledVector(lateralRight, lat).normalize();
      }
      if (isHoming && i > 0) {
        launchDir.y += i >= 3 ? 0.065 : 0.035;
        launchDir.normalize();
      }

      this.spawnBolt(muzzle, launchDir, locked ? locked.id : null);
    }

    this.cooldownRemaining = cooldown;
    this.triggerMuzzleFlash(centerMuzzle, aimOrigin);
    this.onBoltFire?.(centerMuzzle.clone(), aimDirection.clone().normalize(), launchCount);
    return launchCount;
  }

  /**
   * Advances active projectiles, applies smooth Tron homing arcs, performs substepped
   * mirror/indestructible ricochet reflections with post-bounce homing re-acquisition,
   * LOS-guarded mid-air proximity flak airburst for splash bolts, and animates sparks & scorch decals.
   */
  update(
    dt: number,
    world: WorldQuery,
    cameraPosition?: THREE.Vector3,
    resolveTargetPos?: (id: string, out: THREE.Vector3) => boolean,
    findRicochetTarget?: (origin: THREE.Vector3, reflectedDir: THREE.Vector3) => string | null,
    airburstTargets?: readonly ProximityAirburstTarget[],
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - safeDt);
    }

    // Muzzle flash decay
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - safeDt);
      const t = this.muzzleFlashTimer / 0.075;
      if (this.muzzleMaterial.uniforms['uOpacity']) {
        this.muzzleMaterial.uniforms['uOpacity'].value = t * 0.95;
      }
      this.muzzleMesh.scale.setScalar(0.65 + (1 - t) * 0.8);
      if (cameraPosition) {
        this.muzzleMesh.lookAt(cameraPosition);
      }
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleMesh.visible = false;
      }
    }

    // Swept bolt motion + optional smooth Tron homing arc + substepped mirror ricochet + proximity airburst
    const stepLen = this.boltSpeed * safeDt;
    const homingTurnRate = 11.5;
    const maxSubsteps = this.maxBounces + 1;
    const airburstFuseRadius =
      this.boltSplashRadius > 0.5
        ? Math.max(1.4, Math.min(5.2, this.boltSplashRadius * 0.72))
        : 0;

    for (const bolt of this.bolts) {
      if (!bolt.active) continue;
      bolt.age += safeDt;
      if (bolt.age >= bolt.maxAge) {
        bolt.active = false;
        bolt.homingTargetId = null;
        bolt.mesh.visible = false;
        continue;
      }

      if (bolt.homingTargetId && resolveTargetPos) {
        if (resolveTargetPos(bolt.homingTargetId, this.tmpTarget)) {
          this.tmpDir.set(
            this.tmpTarget.x - bolt.position.x,
            this.tmpTarget.y - bolt.position.y,
            this.tmpTarget.z - bolt.position.z,
          );
          const distToTarget = this.tmpDir.length();
          if (distToTarget > 0.25) {
            this.tmpDir.divideScalar(distToTarget);
            const steerT = 1 - Math.exp(-homingTurnRate * safeDt);
            bolt.direction.lerp(this.tmpDir, steerT).normalize();
          }
        } else {
          bolt.homingTargetId = null;
        }
      }

      let remainingDist = stepLen;
      for (let sub = 0; sub < maxSubsteps && bolt.active && remainingDist > 1e-4; sub++) {
        this.tmpNextPos.copy(bolt.direction).multiplyScalar(remainingDist);
        const stepRes = bolt.body.step(
          world,
          this.tmpNextPos,
          {
            pad: 0.45,
            floorMargin: 0,
            checkDestructibles: true,
            referenceY: bolt.position.y,
          },
          this.tmpStepResult,
        );
        const hit = stepRes.worldHit;
        if (!hit) {
          // LOS-guarded mid-air proximity flak fuse for splash bolts/rockets after brief arming delay
          if (
            !bolt.cosmetic &&
            airburstFuseRadius > 0 &&
            bolt.age >= 0.06 &&
            airburstTargets &&
            airburstTargets.length > 0
          ) {
            const matchedId = findProximityAirburstTarget(
              bolt.body.asReadonlyPrevVector3(),
              bolt.body.asReadonlyVector3(),
              airburstFuseRadius,
              airburstTargets,
              world,
              this.tmpAirburstPoint,
            );
            if (matchedId !== null) {
              bolt.homingTargetId = null;
              const baseDamage = this.boltDamage * this.damageMultiplier;
              const finalDamage =
                bolt.bounces > 0
                  ? Math.round(baseDamage * this.ricochetBonusMultiplier)
                  : Math.round(baseDamage);
              this.tmpNormal.copy(bolt.direction).negate();
              const airburstHit: WorldHit = {
                point: this.tmpAirburstPoint.clone(),
                normal: this.tmpNormal.clone(),
                distance: 0,
                surfaceClass: 'actor',
              };
              this.handleImpact(bolt, airburstHit, finalDamage, bolt.bounces);
              this.spawnSparkBurst(airburstHit.point, this.tmpUp, false);
              break;
            }
          }
          remainingDist = 0;
          break;
        }

        // Backward-compatible default: omitted surfaceClass is treated as 'destructible'
        const surfaceClass = hit.surfaceClass ?? 'destructible';
        const canRicochet =
          (surfaceClass === 'mirror' || surfaceClass === 'indestructible') &&
          bolt.bounces < this.maxBounces;

        if (canRicochet) {
          this.tmpNormal.copy(hit.normal);
          if (this.tmpNormal.lengthSq() < 1e-6) {
            this.tmpNormal.copy(this.tmpUp);
          } else {
            this.tmpNormal.normalize();
          }
          if (bolt.direction.dot(this.tmpNormal) > 0) {
            this.tmpNormal.negate();
          }

          this.tmpIncoming.copy(bolt.direction);
          const dotVN = bolt.direction.dot(this.tmpNormal);
          bolt.direction.addScaledVector(this.tmpNormal, -2 * dotVN).normalize();
          bolt.body.reboundTo(hit.point, this.tmpNormal, RICOCHET_NORMAL_OFFSET);
          bolt.bounces += 1;
          bolt.maxAge = Math.min(RICOCHET_MAX_AGE_SEC, bolt.maxAge + RICOCHET_LIFE_BONUS_SEC);
          if (!bolt.cosmetic) {
            this._totalRicochets += 1;
          }

          // Bright cyan-white prism spark burst at bounce apex
          this.spawnSparkBurst(hit.point, this.tmpNormal, true);

          // Re-acquire homing target inside the reflected cone if available
          bolt.homingTargetId =
            !bolt.cosmetic && findRicochetTarget
              ? findRicochetTarget(bolt.body.asReadonlyVector3(), bolt.direction)
              : null;

          if (!bolt.cosmetic) {
            this.onBoltRicochet?.({
              point: hit.point.clone(),
              normal: this.tmpNormal.clone(),
              incomingDir: this.tmpIncoming.clone(),
              reflectedDir: bolt.direction.clone(),
              bounceIndex: bolt.bounces,
              surfaceClass,
              structureId: hit.structureId,
            });
          }

          remainingDist = Math.max(0, remainingDist - Math.max(0.05, hit.distance));
          continue;
        }

        // Final impact on destructible, actor, or after max bounces
        bolt.homingTargetId = null;
        const baseDamage = this.boltDamage * this.damageMultiplier;
        const finalDamage =
          bolt.bounces > 0
            ? Math.round(baseDamage * this.ricochetBonusMultiplier)
            : Math.round(baseDamage);
        this.handleImpact(bolt, hit, finalDamage, bolt.bounces);
        break;
      }

      if (bolt.active) {
        this.orientBoltMesh(bolt);
      }
    }

    // Crystalline spark burst animation
    for (const spark of this.sparks) {
      if (!spark.active) continue;
      spark.age += safeDt;
      if (spark.age >= spark.maxAge) {
        spark.active = false;
        spark.mesh.visible = false;
        continue;
      }
      spark.velocity.y -= 26 * safeDt;
      spark.velocity.multiplyScalar(Math.max(0, 1 - 2.4 * safeDt));
      spark.mesh.position.addScaledVector(spark.velocity, safeDt);

      const lifeT = 1 - spark.age / spark.maxAge;
      if (spark.material.uniforms['uOpacity']) {
        spark.material.uniforms['uOpacity'].value = lifeT * 0.95;
      }
      spark.mesh.scale.set(0.6 + lifeT * 0.6, 0.5 + lifeT * 1.1, 1);
      if (cameraPosition) {
        spark.mesh.lookAt(cameraPosition);
      }
    }

    // Glowing laser scorch decal fade
    for (const scorch of this.scorches) {
      if (!scorch.active) continue;
      scorch.age += safeDt;
      if (scorch.age >= scorch.maxAge) {
        scorch.active = false;
        scorch.mesh.visible = false;
        continue;
      }
      const fade = Math.pow(1 - scorch.age / scorch.maxAge, 1.4);
      if (scorch.material.uniforms['uOpacity']) {
        scorch.material.uniforms['uOpacity'].value = fade * 0.85;
      }
    }
  }

  private handleImpact(
    bolt: ActiveBolt,
    hit: WorldHit,
    damage: number,
    bounces: number,
  ): void {
    bolt.active = false;
    bolt.mesh.visible = false;

    this.spawnSparkBurst(hit.point, hit.normal, false);
    this.spawnScorchDecal(hit.point, hit.normal);
    if (!bolt.cosmetic) {
      this.onBoltImpact?.(hit, bolt.direction.clone(), damage, bounces);
    }
  }

  private nextRand(): number {
    // Deterministic lightweight LCG for crisp varied spark shard arcs
    this.sparkSeed = (Math.imul(this.sparkSeed, 1664525) + 1013904223) >>> 0;
    return this.sparkSeed / 4294967296;
  }

  private spawnSparkBurst(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    prismRicochet = false,
  ): void {
    const n = normal.lengthSq() > 1e-6 ? normal.clone().normalize() : this.tmpUp.clone();
    const ref = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : this.tmpUp;
    this.tmpTangentA.crossVectors(ref, n).normalize();
    this.tmpTangentB.crossVectors(n, this.tmpTangentA).normalize();

    const count = prismRicochet ? SPARKS_PER_RICOCHET : SPARKS_PER_IMPACT;
    for (let i = 0; i < count; i++) {
      const spark = this.sparks[this.sparkCursor]!;
      this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;

      const angle = this.nextRand() * Math.PI * 2;
      const spread = prismRicochet ? 0.35 + this.nextRand() * 0.95 : 0.28 + this.nextRand() * 0.82;
      const speed = prismRicochet ? 14 + this.nextRand() * 22 : 10 + this.nextRand() * 20;
      const lift = 0.35 + this.nextRand() * 0.95;

      spark.active = true;
      spark.age = 0;
      spark.maxAge = (prismRicochet ? 0.22 : 0.26) + this.nextRand() * 0.22;
      spark.mesh.position.copy(point).addScaledVector(n, 0.08);
      spark.velocity
        .copy(n)
        .multiplyScalar(lift)
        .addScaledVector(this.tmpTangentA, Math.cos(angle) * spread)
        .addScaledVector(this.tmpTangentB, Math.sin(angle) * spread)
        .normalize()
        .multiplyScalar(speed);
      spark.mesh.visible = true;

      const uColor = spark.material.uniforms['uColor'];
      if (uColor && uColor.value instanceof THREE.Color) {
        uColor.value.setHex(prismRicochet ? (i % 2 === 0 ? 0xe6fbff : 0x56f7ff) : spark.defaultColor);
      }
      if (spark.material.uniforms['uOpacity']) {
        spark.material.uniforms['uOpacity'].value = 1.0;
      }
    }
  }

  private spawnScorchDecal(point: THREE.Vector3, normal: THREE.Vector3): void {
    const scorch = this.scorches[this.scorchCursor]!;
    this.scorchCursor = (this.scorchCursor + 1) % this.scorches.length;

    scorch.active = true;
    scorch.age = 0;
    scorch.maxAge = 3.5;

    alignPlanarEffectToNormal(scorch.mesh, point, normal, 0.045);
    scorch.mesh.scale.setScalar(0.85 + this.nextRand() * 0.45);
    scorch.mesh.visible = true;
    if (scorch.material.uniforms['uOpacity']) {
      scorch.material.uniforms['uOpacity'].value = 0.9;
    }
  }

  /** Clears all in-flight bolts, sparks, and decals (e.g. on run reset). */
  reset(): void {
    this.cooldownRemaining = 0;
    this.muzzleFlashTimer = 0;
    this.muzzleMesh.visible = false;
    for (const b of this.bolts) {
      b.active = false;
      b.bounces = 0;
      b.homingTargetId = null;
      b.mesh.visible = false;
    }
    for (const s of this.sparks) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const d of this.scorches) {
      d.active = false;
      d.mesh.visible = false;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.boltGeometry.dispose();
    this.sparkGeometry.dispose();
    this.scorchGeometry.dispose();
    this.muzzleMesh.geometry.dispose();
    this.boltMaterial.dispose();
    this.muzzleMaterial.dispose();
    for (const s of this.sparks) {
      s.material.dispose();
    }
    for (const d of this.scorches) {
      d.material.dispose();
    }
  }
}
