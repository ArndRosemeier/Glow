import * as THREE from 'three';
import type {
  FactionVehicleAbilitySpec,
  FactionVehicleSpec,
  VehicleAbilityKind,
} from '../factions/factionVehicles.ts';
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
  type ProximityAirburstTarget,
} from './formShared.ts';
import { clampScalar, type WorldQuery } from './types.ts';

export interface VehicleAbilityHudSnapshot {
  readonly id: VehicleAbilityKind;
  readonly name: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly cooldownRemainingSec: number;
  readonly cooldownTotalSec: number;
  readonly activeRemainingSec: number;
  readonly energyCost: number;
  readonly ready: boolean;
  readonly active: boolean;
  readonly accentHex: string;
}

export interface VehicleAbilityTriggerResult {
  readonly ok: boolean;
  readonly reason?: 'cooldown' | 'insufficient_energy';
  readonly ability: FactionVehicleAbilitySpec;
  readonly cooldownRemainingSec: number;
}

export interface VehicleAbilityTriggerContext {
  readonly spec: FactionVehicleSpec;
  readonly energyPool: EnergyPool;
  readonly world: WorldQuery;
  readonly playerPos: THREE.Vector3;
  readonly playerForward: THREE.Vector3;
  readonly playerYaw: number;
  readonly muzzlePos: THREE.Vector3;
  readonly aimDirection: THREE.Vector3;
  readonly targets?: readonly ProximityAirburstTarget[];
  readonly onApplyPlayerDash?: (distanceMeters: number, boostSpeed: number, durationSec: number) => void;
  readonly onResetSalvoCooldown?: () => void;
  readonly onForceBeamMaxRamp?: (durationSec: number) => void;
  readonly onRestorePlayerShield?: (amount: number, resetRegenDelay: boolean) => void;
  readonly onConsumePlayerShieldFraction?: (fraction: number) => number;
  readonly onDamageArea?: (
    origin: THREE.Vector3,
    radius: number,
    maxDamage: number,
    minDamage: number,
    knockbackSpeed: number,
    shieldPiercing?: boolean,
  ) => number;
  readonly onPaintHostiles?: (
    origin: THREE.Vector3,
    radius: number,
    durationSec: number,
    damageTakenMult: number,
    speedMult: number,
  ) => number;
  readonly onStripEnemyShieldsAndTelegraphs?: (
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    range: number,
    minCos: number,
    damage: number,
  ) => number;
  readonly onShedHostileLocks?: (durationSec: number) => void;
  readonly onClearNearbyHostileBolts?: (origin: THREE.Vector3, radius: number) => number;
  readonly onHealNearbyAllies?: (origin: THREE.Vector3, radius: number, amount: number) => number;
  readonly onMultiLockRailVolley?: (maxTargets: number, coneDeg: number, damage: number) => number;
}

export interface VehicleAbilityUpdateContext {
  readonly world: WorldQuery;
  readonly playerPos: THREE.Vector3;
  readonly playerForward: THREE.Vector3;
  readonly playerYaw: number;
  readonly elapsedSec: number;
  readonly airburstTargets?: readonly ProximityAirburstTarget[];
  readonly onDamageArea?: (
    origin: THREE.Vector3,
    radius: number,
    maxDamage: number,
    minDamage: number,
    knockbackSpeed: number,
    shieldPiercing?: boolean,
  ) => number;
  readonly onRestorePlayerShield?: (amount: number, resetRegenDelay: boolean) => void;
  readonly onHealNearbyAllies?: (origin: THREE.Vector3, radius: number, amount: number) => number;
  readonly onProjectileImpact?: (
    point: THREE.Vector3,
    direction: THREE.Vector3,
    damage: number,
    splashRadius: number,
    structureId?: string,
  ) => void;
}

export interface VehicleAbilitySystemOptions {
  readonly onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  readonly onAbilityTriggered?: (
    spec: FactionVehicleAbilitySpec,
    accentHex: string,
    summary: string,
  ) => void;
}

/** Pooled ability projectile (Prism Lancets & Molten Flak Shells); position is owned by `body` and MUST advance via `body.step`. */
interface PooledAbilityProjectile {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly body: ProjectileBody;
  readonly position: ReadonlyVec3;
  readonly direction: THREE.Vector3;
  speed: number;
  damage: number;
  splashRadius: number;
  fuseRadius: number;
  age: number;
  maxAge: number;
  kind: 'lancet' | 'flak';
  active: boolean;
}

interface PooledAbilityRing {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  startRadius: number;
  endRadius: number;
  active: boolean;
}

interface PooledEmberSphere {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  endRadius: number;
  active: boolean;
}

const MAX_ABILITY_PROJECTILES = 10;
const MAX_ABILITY_RINGS = 8;
const MAX_EMBER_SPHERES = 8;

const AEGIS_WALL_HALF_WIDTH = 5.4;
const AEGIS_WALL_HEIGHT = 6.2;
const AEGIS_WALL_THICKNESS = 0.9;
const WARD_DOME_RADIUS = 14.0;

function parseHexColor(hex: string): number {
  const cleaned = hex.startsWith('#') ? hex.slice(1) : hex;
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : 0x2cf6ff;
}

function createLancetGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    -0.22, 0, 4.4,
     0.22, 0, 4.4,
     0.0,  0, 0,
    -0.22, 0, 4.4,
     0.0,  0, 0,
     0.22, 0, 4.4,
    0, -0.22, 4.4,
    0,  0.22, 4.4,
    0,  0.0,  0,
  ]);
  const uvs = new Float32Array([
    0, 0, 0, 1, 1, 0.5,
    0, 0, 1, 0.5, 0, 1,
    0, 0, 0, 1, 1, 0.5,
  ]);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Single canonical runtime owner for all 16 faction vehicles' `[Q]` signature active abilities.
 *
 * Owns per-ability cooldowns, active buff/construct timers (Refraction Decoy, Focal Overcharge,
 * Hardlight Aegis Wall, Slag-Thruster Ram, Sanctuary Ward Dome, Phase Slip-Dash / Snap-Boost lock shed),
 * hostile projectile interception (`interceptsHostileProjectile`), pooled `ProjectileBody` ability
 * projectiles (Lancet Fan Barrage, forward Flak Airburst Barrage), and pooled canonical
 * `tronRibbonEffect` FX meshes pre-allocated before `pipeline.prewarm()` (0 runtime compiles).
 */
export class VehicleAbilitySystem {
  readonly group = new THREE.Group();

  private readonly onAbilityTriggered?: (
    spec: FactionVehicleAbilitySpec,
    accentHex: string,
    summary: string,
  ) => void;

  private readonly cooldowns = new Map<VehicleAbilityKind, number>();

  // Active timed buff & construct states
  private lockShedTimer = 0;
  private speedBuffTimer = 0;
  private speedBuffMultiplier = 1.0;
  private damageTakenBuffTimer = 0;
  private damageTakenMultiplier = 1.0;
  private focalOverchargeTimer = 0;
  private slagRamTimer = 0;
  private slagRamContactTick = 0;
  private slagRamDamage = 30;

  private decoyTimer = 0;
  private readonly decoyPos = new THREE.Vector3();

  private aegisWallTimer = 0;
  private readonly aegisWallCenter = new THREE.Vector3();
  private readonly aegisWallNormal = new THREE.Vector3(0, 0, -1);
  private readonly aegisWallRight = new THREE.Vector3(1, 0, 0);

  private wardDomeTimer = 0;
  private wardDomeHealAccum = 0;
  private readonly wardDomeCenter = new THREE.Vector3();

  // Shared geometries & pre-allocated pools (all created upfront before pipeline.prewarm())
  private readonly lancetGeom: THREE.BufferGeometry;
  private readonly flakGeom: THREE.BufferGeometry;
  private readonly ringGeom: THREE.BufferGeometry;
  private readonly sphereGeom: THREE.BufferGeometry;
  private readonly decoyGeom: THREE.BufferGeometry;
  private readonly aegisGeom: THREE.BufferGeometry;
  private readonly domeGeom: THREE.BufferGeometry;

  private readonly projectiles: PooledAbilityProjectile[] = [];
  private readonly rings: PooledAbilityRing[] = [];
  private readonly spheres: PooledEmberSphere[] = [];
  private ringCursor = 0;
  private sphereCursor = 0;

  private readonly decoyMesh: THREE.Mesh;
  private readonly decoyMat: THREE.ShaderMaterial;
  private readonly aegisMesh: THREE.Mesh;
  private readonly aegisMat: THREE.ShaderMaterial;
  private readonly domeMesh: THREE.Mesh;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly auraMesh: THREE.Mesh;
  private readonly auraMat: THREE.ShaderMaterial;

  // Scratch vectors (zero per-frame heap allocation)
  private readonly tmpMove = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpAirburst = new THREE.Vector3();
  private readonly tmpRelA = new THREE.Vector3();
  private readonly tmpRelB = new THREE.Vector3();
  private readonly tmpHit = new THREE.Vector3();
  private readonly tmpStepResult: StepProjectileResult = createStepProjectileResult();

  constructor(options: VehicleAbilitySystemOptions = {}) {
    this.group.name = 'VehicleAbilitySystem';
    this.onAbilityTriggered = options.onAbilityTriggered;

    this.lancetGeom = createLancetGeometry();
    this.flakGeom = new THREE.OctahedronGeometry(0.42, 0);
    this.ringGeom = new THREE.RingGeometry(0.76, 1.0, 32);
    this.sphereGeom = new THREE.IcosahedronGeometry(1.0, 1);
    this.decoyGeom = new THREE.OctahedronGeometry(1.35, 0);
    this.aegisGeom = new THREE.PlaneGeometry(AEGIS_WALL_HALF_WIDTH * 2, AEGIS_WALL_HEIGHT);
    this.domeGeom = new THREE.IcosahedronGeometry(WARD_DOME_RADIUS, 2);

    // Pre-allocate ability projectiles (Lancets & Flak Airburst shells)
    for (let i = 0; i < MAX_ABILITY_PROJECTILES; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'bolt',
        color: 0xff6a24,
        coreColor: 0xffffff,
        intensity: 3.9,
        opacity: 0.96,
        pulseSpeed: 5.0,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      const mesh = new THREE.Mesh(this.lancetGeom, mat);
      mesh.name = `VehicleAbilityProjectile_${i}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const body = new ProjectileBody();
      this.projectiles.push({
        mesh,
        material: mat,
        body,
        position: body.position,
        direction: new THREE.Vector3(0, 0, -1),
        speed: 140,
        damage: 24,
        splashRadius: 0,
        fuseRadius: 0,
        age: 0,
        maxAge: 2.0,
        kind: 'lancet',
        active: false,
      });
    }

    // Pre-allocate expanding shockwave/scan rings
    for (let i = 0; i < MAX_ABILITY_RINGS; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 3.6,
        opacity: 0.0,
        pulseSpeed: 4.0,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      const mesh = new THREE.Mesh(this.ringGeom, mat);
      mesh.name = `VehicleAbilityRing_${i}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.rings.push({
        mesh,
        material: mat,
        age: 0,
        maxAge: 0.65,
        startRadius: 1.0,
        endRadius: 18.0,
        active: false,
      });
    }

    // Pre-allocate mid-air flak ember detonation spheres
    for (let i = 0; i < MAX_EMBER_SPHERES; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0xff6a1a,
        coreColor: 0xffe49e,
        intensity: 4.0,
        opacity: 0.0,
        pulseSpeed: 6.0,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      const mesh = new THREE.Mesh(this.sphereGeom, mat);
      mesh.name = `VehicleAbilityEmberSphere_${i}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.spheres.push({
        mesh,
        material: mat,
        age: 0,
        maxAge: 0.42,
        endRadius: 6.5,
        active: false,
      });
    }

    // Persistent pooled constructs: Refraction Decoy, Hardlight Aegis Wall, Sanctuary Ward Dome, Player Buff Aura
    this.decoyMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x2ee6ff,
      coreColor: 0xdcfbff,
      intensity: 3.5,
      opacity: 0.85,
      pulseSpeed: 4.2,
      additive: true,
    });
    options.onMaterialCreated?.(this.decoyMat);
    this.decoyMesh = new THREE.Mesh(this.decoyGeom, this.decoyMat);
    this.decoyMesh.name = 'VehicleAbility_RefractionDecoy';
    this.decoyMesh.visible = false;
    this.decoyMesh.frustumCulled = false;
    this.group.add(this.decoyMesh);

    this.aegisMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x9b6bff,
      coreColor: 0xe6d4ff,
      intensity: 3.2,
      opacity: 0.72,
      pulseSpeed: 2.8,
      additive: true,
    });
    options.onMaterialCreated?.(this.aegisMat);
    this.aegisMesh = new THREE.Mesh(this.aegisGeom, this.aegisMat);
    this.aegisMesh.name = 'VehicleAbility_HardlightAegisWall';
    this.aegisMesh.visible = false;
    this.aegisMesh.frustumCulled = false;
    this.group.add(this.aegisMesh);

    this.domeMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0xf5d061,
      coreColor: 0xfff8de,
      intensity: 2.6,
      opacity: 0.36,
      pulseSpeed: 2.2,
      additive: true,
    });
    options.onMaterialCreated?.(this.domeMat);
    this.domeMesh = new THREE.Mesh(this.domeGeom, this.domeMat);
    this.domeMesh.name = 'VehicleAbility_SanctuaryWardDome';
    this.domeMesh.visible = false;
    this.domeMesh.frustumCulled = false;
    this.group.add(this.domeMesh);

    this.auraMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.4,
      opacity: 0.0,
      pulseSpeed: 5.5,
      additive: true,
    });
    options.onMaterialCreated?.(this.auraMat);
    this.auraMesh = new THREE.Mesh(this.ringGeom, this.auraMat);
    this.auraMesh.name = 'VehicleAbility_PlayerBuffAura';
    this.auraMesh.rotation.x = -Math.PI * 0.5;
    this.auraMesh.visible = false;
    this.auraMesh.frustumCulled = false;
    this.group.add(this.auraMesh);
  }

  getCooldownRemaining(kind: VehicleAbilityKind): number {
    return this.cooldowns.get(kind) ?? 0;
  }

  get activeProjectileCount(): number {
    let n = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (this.projectiles[i]!.active) n++;
    }
    return n;
  }

  isLockShedActive(): boolean {
    return this.lockShedTimer > 0;
  }

  isFocalOverchargeActive(): boolean {
    return this.focalOverchargeTimer > 0;
  }

  isSlagRamActive(): boolean {
    return this.slagRamTimer > 0;
  }

  isAegisWallActive(): boolean {
    return this.aegisWallTimer > 0;
  }

  isWardDomeActive(): boolean {
    return this.wardDomeTimer > 0;
  }

  isDecoyActive(): boolean {
    return this.decoyTimer > 0;
  }

  getPlayerSpeedMultiplier(): number {
    return this.speedBuffTimer > 0 ? this.speedBuffMultiplier : 1.0;
  }

  getPlayerDamageTakenMultiplier(): number {
    return this.damageTakenBuffTimer > 0 ? this.damageTakenMultiplier : 1.0;
  }

  getLockRangeBonusMultiplier(): number {
    return this.focalOverchargeTimer > 0 ? 1.25 : 1.0;
  }

  /** Copies active Refraction Decoy world position into `out` and returns true when decoy is live. */
  getActiveDecoyPosition(out: THREE.Vector3): boolean {
    if (this.decoyTimer <= 0) return false;
    out.copy(this.decoyPos);
    return true;
  }

  /**
   * Zero-allocation hostile projectile interception test for Hardlight Aegis Wall & Sanctuary Ward Dome.
   * Called ONLY for hostile NPC/enemy projectiles so player weapons pass freely outward!
   */
  interceptsHostileProjectile(prevPos: THREE.Vector3, nextPos: THREE.Vector3): boolean {
    // 1. Hardlight Aegis Wall (finite oriented barrier plane)
    if (this.aegisWallTimer > 0) {
      this.tmpRelA.subVectors(prevPos, this.aegisWallCenter);
      this.tmpRelB.subVectors(nextPos, this.aegisWallCenter);
      const dA = this.tmpRelA.dot(this.aegisWallNormal);
      const dB = this.tmpRelB.dot(this.aegisWallNormal);
      const crossed =
        (dA >= -AEGIS_WALL_THICKNESS && dB <= AEGIS_WALL_THICKNESS && dA >= dB) ||
        (dA <= AEGIS_WALL_THICKNESS && dB >= -AEGIS_WALL_THICKNESS && dA <= dB) ||
        Math.abs(dB) <= AEGIS_WALL_THICKNESS * 0.5;
      if (crossed) {
        const denom = dA - dB;
        const t = Math.abs(denom) > 1e-5 ? clampScalar(dA / denom, 0, 1) : 0.5;
        this.tmpHit.lerpVectors(prevPos, nextPos, t).sub(this.aegisWallCenter);
        const lateral = Math.abs(this.tmpHit.dot(this.aegisWallRight));
        const vertical = Math.abs(this.tmpHit.y);
        if (lateral <= AEGIS_WALL_HALF_WIDTH + 0.4 && vertical <= AEGIS_WALL_HEIGHT * 0.5 + 0.4) {
          return true;
        }
      }
    }

    // 2. Sanctuary Ward Dome (14m golden resonance sphere intercepting incoming hostile fire)
    if (this.wardDomeTimer > 0) {
      const rSq = WARD_DOME_RADIUS * WARD_DOME_RADIUS;
      const distSqA = prevPos.distanceToSquared(this.wardDomeCenter);
      const distSqB = nextPos.distanceToSquared(this.wardDomeCenter);
      // Intercept shots crossing from outside into the dome or passing through its shell
      if (distSqA > rSq * 0.72 && distSqB <= rSq) {
        return true;
      }
      if (distSqA > rSq && distSqB > rSq) {
        this.tmpRelA.subVectors(nextPos, prevPos);
        const segLenSq = this.tmpRelA.lengthSq();
        if (segLenSq > 1e-6) {
          this.tmpRelB.subVectors(this.wardDomeCenter, prevPos);
          const frac = clampScalar(this.tmpRelB.dot(this.tmpRelA) / segLenSq, 0, 1);
          this.tmpHit.copy(prevPos).addScaledVector(this.tmpRelA, frac);
          if (this.tmpHit.distanceToSquared(this.wardDomeCenter) <= rSq) {
            return true;
          }
        }
      }
    }

    return false;
  }

  private getActiveRemainingForKind(kind: VehicleAbilityKind): number {
    switch (kind) {
      case 'phase_slip_dash':
      case 'vector_snap_boost':
        return this.lockShedTimer;
      case 'refraction_decoy':
        return this.decoyTimer;
      case 'focal_overcharge':
        return this.focalOverchargeTimer;
      case 'hardlight_aegis_wall':
        return this.aegisWallTimer;
      case 'slag_thruster_ram':
        return this.slagRamTimer;
      case 'sanctuary_ward_dome':
        return this.wardDomeTimer;
      default:
        return 0;
    }
  }

  /** Builds the live HUD snapshot for the active vehicle's `[Q]` signature ability pill. */
  getHudSnapshot(spec: FactionVehicleSpec, currentEnergy: number): VehicleAbilityHudSnapshot {
    const ab = spec.secondaryAbility;
    const cd = this.getCooldownRemaining(ab.kind);
    const activeRem = this.getActiveRemainingForKind(ab.kind);
    return {
      id: ab.id,
      name: ab.name,
      shortLabel: ab.shortLabel,
      description: ab.description,
      cooldownRemainingSec: cd,
      cooldownTotalSec: ab.cooldownSec,
      activeRemainingSec: activeRem,
      energyCost: ab.energyCost,
      ready: cd <= 0.01 && currentEnergy >= ab.energyCost,
      active: activeRem > 0.05,
      accentHex: spec.accentHex,
    };
  }

  private setMaterialColor(mat: THREE.ShaderMaterial, hexColor: number): void {
    const uColor = mat.uniforms['uColor'];
    if (uColor && uColor.value instanceof THREE.Color) {
      uColor.value.setHex(hexColor);
    }
  }

  private spawnRing(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    startRadius: number,
    endRadius: number,
    durationSec: number,
    colorHex: number,
  ): void {
    const ring = this.rings[this.ringCursor]!;
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    ring.active = true;
    ring.age = 0;
    ring.maxAge = durationSec;
    ring.startRadius = startRadius;
    ring.endRadius = endRadius;
    this.setMaterialColor(ring.material, colorHex);
    alignPlanarEffectToNormal(ring.mesh, point, normal, 0.25);
    ring.mesh.scale.setScalar(startRadius);
    ring.mesh.visible = true;
    if (ring.material.uniforms['uOpacity']) {
      ring.material.uniforms['uOpacity'].value = 0.92;
    }
  }

  private spawnEmberSphere(
    point: THREE.Vector3,
    endRadius: number,
    durationSec: number,
    colorHex: number,
  ): void {
    const sphere = this.spheres[this.sphereCursor]!;
    this.sphereCursor = (this.sphereCursor + 1) % this.spheres.length;
    sphere.active = true;
    sphere.age = 0;
    sphere.maxAge = durationSec;
    sphere.endRadius = endRadius;
    this.setMaterialColor(sphere.material, colorHex);
    sphere.mesh.position.copy(point);
    sphere.mesh.scale.setScalar(0.9);
    sphere.mesh.visible = true;
    if (sphere.material.uniforms['uOpacity']) {
      sphere.material.uniforms['uOpacity'].value = 0.95;
    }
  }

  private spawnProjectile(params: {
    origin: THREE.Vector3;
    direction: THREE.Vector3;
    speed: number;
    damage: number;
    splashRadius: number;
    fuseRadius: number;
    maxAge: number;
    kind: 'lancet' | 'flak';
    colorHex: number;
  }): void {
    const slot = this.projectiles.find((p) => !p.active) ?? this.projectiles[0]!;
    slot.active = true;
    slot.kind = params.kind;
    slot.speed = params.speed;
    slot.damage = params.damage;
    slot.splashRadius = params.splashRadius;
    slot.fuseRadius = params.fuseRadius;
    slot.age = 0;
    slot.maxAge = params.maxAge;
    slot.body.launchFrom(params.origin);
    slot.direction.copy(params.direction).normalize();
    slot.mesh.geometry = params.kind === 'flak' ? this.flakGeom : this.lancetGeom;
    this.setMaterialColor(slot.material, params.colorHex);
    slot.mesh.position.set(slot.position.x, slot.position.y, slot.position.z);
    if (params.kind === 'lancet') {
      this.tmpLook.copy(params.origin).add(slot.direction);
      slot.mesh.lookAt(this.tmpLook);
    }
    slot.mesh.visible = true;
  }

  /**
   * Triggers the active vehicle's `[Q]` signature ability if off cooldown and energy permits.
   */
  trigger(ctx: VehicleAbilityTriggerContext): VehicleAbilityTriggerResult {
    const ab = ctx.spec.secondaryAbility;
    const remCd = this.getCooldownRemaining(ab.kind);
    if (remCd > 0.01) {
      return { ok: false, reason: 'cooldown', ability: ab, cooldownRemainingSec: remCd };
    }
    if (!ctx.energyPool.trySpend(ab.energyCost, 0.75)) {
      return { ok: false, reason: 'insufficient_energy', ability: ab, cooldownRemainingSec: 0 };
    }

    const accent = parseHexColor(ctx.spec.accentHex);
    let summary = ab.name.toUpperCase();

    // Compute horizontal right vector for flank/spread effects
    this.tmpRight.crossVectors(ctx.aimDirection, this.tmpUp);
    if (this.tmpRight.lengthSq() < 1e-6) {
      this.tmpRight.set(1, 0, 0);
    } else {
      this.tmpRight.normalize();
    }

    switch (ab.kind) {
      case 'phase_slip_dash': {
        this.lockShedTimer = Math.max(this.lockShedTimer, ab.durationSec);
        this.speedBuffTimer = Math.max(this.speedBuffTimer, ab.durationSec);
        this.speedBuffMultiplier = 1.28;
        ctx.onShedHostileLocks?.(ab.durationSec);
        ctx.onApplyPlayerDash?.(ab.range, ctx.spec.boostSpeed * 1.18, ab.durationSec);
        ctx.onDamageArea?.(ctx.playerPos, 11.5, Math.round(ab.damage * 2.1), Math.round(ab.damage * 0.9), 18, true);
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.5, 13.0, 0.48, accent);
        this.setMaterialColor(this.auraMat, accent);
        summary = 'PHASE SLIP-DASH · LOCK SHED';
        break;
      }

      case 'refraction_decoy': {
        this.decoyTimer = ab.durationSec;
        this.speedBuffTimer = Math.max(this.speedBuffTimer, ab.durationSec);
        this.speedBuffMultiplier = 1.2;
        this.decoyPos.copy(ctx.playerPos).addScaledVector(this.tmpRight, 8.5);
        this.decoyPos.y += 1.6;
        this.decoyMesh.position.copy(this.decoyPos);
        this.decoyMesh.visible = true;
        ctx.onShedHostileLocks?.(1.4);
        this.spawnRing(this.decoyPos, this.tmpUp, 1.2, 9.5, 0.55, accent);
        summary = `REFRACTION DECOY · ${ab.durationSec.toFixed(1)}S`;
        break;
      }

      case 'vector_snap_boost': {
        this.lockShedTimer = Math.max(this.lockShedTimer, ab.durationSec);
        this.speedBuffTimer = Math.max(this.speedBuffTimer, ab.durationSec);
        this.speedBuffMultiplier = 1.32;
        this.damageTakenBuffTimer = Math.max(this.damageTakenBuffTimer, ab.durationSec);
        this.damageTakenMultiplier = 0.65;
        ctx.onShedHostileLocks?.(ab.durationSec);
        ctx.onApplyPlayerDash?.(14, ctx.spec.boostSpeed * 1.22, ab.durationSec);
        ctx.onResetSalvoCooldown?.();
        this.spawnRing(ctx.playerPos, ctx.playerForward, 1.2, 8.5, 0.42, accent);
        this.setMaterialColor(this.auraMat, accent);
        summary = 'VECTOR SNAP-BOOST · SALVO RESET';
        break;
      }

      case 'lancet_fan_barrage': {
        const fans = [-0.075, 0, 0.075];
        for (let i = 0; i < fans.length; i++) {
          this.tmpDir.copy(ctx.aimDirection).addScaledVector(this.tmpRight, fans[i]!).normalize();
          this.spawnProjectile({
            origin: ctx.muzzlePos,
            direction: this.tmpDir,
            speed: 230,
            damage: Math.round(ab.damage * 2.1),
            splashRadius: 3.4,
            fuseRadius: 2.2,
            maxAge: 1.4,
            kind: 'lancet',
            colorHex: accent,
          });
        }
        this.spawnRing(ctx.muzzlePos, ctx.aimDirection, 0.8, 5.2, 0.35, accent);
        summary = 'LANCET FAN BARRAGE · 3X LANCETS';
        break;
      }

      case 'tactical_lock_pulse': {
        const painted = ctx.onPaintHostiles?.(ctx.playerPos, ab.range, ab.durationSec, 1.25, 0.8) ?? 0;
        ctx.onDamageArea?.(ctx.playerPos, ab.range * 0.55, Math.round(ab.damage * 1.5), Math.round(ab.damage * 0.6), 4, false);
        this.spawnRing(ctx.playerPos, this.tmpUp, 2.5, ab.range, 0.85, accent);
        summary = painted > 0 ? `TACTICAL LOCK-PULSE · ${painted} PAINTED` : 'TACTICAL LOCK-PULSE · 70M SCAN';
        break;
      }

      case 'focal_overcharge': {
        this.focalOverchargeTimer = ab.durationSec;
        ctx.onForceBeamMaxRamp?.(ab.durationSec);
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.4, 11.0, 0.5, accent);
        this.setMaterialColor(this.auraMat, accent);
        summary = `FOCAL OVERCHARGE · MAX 1.84X RAMP (${ab.durationSec.toFixed(1)}S)`;
        break;
      }

      case 'multi_lock_matrix': {
        const fired = ctx.onMultiLockRailVolley?.(6, 42, Math.round(ab.damage * 2.1)) ?? 0;
        this.spawnRing(ctx.playerPos, ctx.aimDirection, 1.4, 10.0, 0.45, accent);
        summary = fired > 0 ? `MULTI-LOCK MATRIX · ${fired}X RAIL VOLLEY` : 'MULTI-LOCK MATRIX · RAIL VOLLEY';
        break;
      }

      case 'hardlight_aegis_wall': {
        this.aegisWallTimer = ab.durationSec;
        this.aegisWallNormal.set(-Math.sin(ctx.playerYaw), 0, -Math.cos(ctx.playerYaw)).normalize();
        this.aegisWallRight.crossVectors(this.aegisWallNormal, this.tmpUp).normalize();
        this.aegisWallCenter
          .copy(ctx.playerPos)
          .addScaledVector(this.aegisWallNormal, 7.6);
        this.aegisWallCenter.y += AEGIS_WALL_HEIGHT * 0.48;
        this.aegisMesh.position.copy(this.aegisWallCenter);
        this.tmpLook.copy(this.aegisWallCenter).add(this.aegisWallNormal);
        this.aegisMesh.lookAt(this.tmpLook);
        this.aegisMesh.visible = true;
        this.spawnRing(this.aegisWallCenter, this.aegisWallNormal, 1.5, 8.0, 0.48, accent);
        summary = `HARDLIGHT AEGIS WALL · ${ab.durationSec.toFixed(1)}S`;
        break;
      }

      case 'slag_thruster_ram': {
        this.slagRamTimer = ab.durationSec;
        this.slagRamContactTick = 0;
        this.slagRamDamage = Math.round(ab.damage * 1.9);
        this.speedBuffTimer = Math.max(this.speedBuffTimer, ab.durationSec);
        this.speedBuffMultiplier = 1.45;
        this.damageTakenBuffTimer = Math.max(this.damageTakenBuffTimer, ab.durationSec);
        this.damageTakenMultiplier = 0.55;
        ctx.onApplyPlayerDash?.(12, ctx.spec.boostSpeed * 1.35, ab.durationSec);
        ctx.onDamageArea?.(ctx.playerPos, 10.5, this.slagRamDamage, Math.round(this.slagRamDamage * 0.45), 26, false);
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.5, 11.0, 0.48, accent);
        this.setMaterialColor(this.auraMat, accent);
        summary = 'SLAG-THRUSTER RAM · ARMORED SURGE';
        break;
      }

      case 'molten_vent': {
        ctx.onDamageArea?.(
          ctx.playerPos,
          ab.range,
          Math.round(ab.damage * 2.2),
          Math.round(ab.damage * 0.95),
          28,
          false,
        );
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.8, ab.range, 0.62, accent);
        this.spawnEmberSphere(ctx.playerPos, ab.range * 0.65, 0.45, accent);
        summary = 'MOLTEN VENT · 18M THERMAL RING';
        break;
      }

      case 'flak_airburst_barrage': {
        // ZERO downward bombs! Fires 5 visible forward proximity-fuzed molten flak shells straight ahead into the view cone
        const yawSpreads = [-0.14, -0.07, 0.0, 0.07, 0.14];
        const elevOffsets = [0.008, 0.032, 0.016, 0.032, 0.008];
        for (let i = 0; i < yawSpreads.length; i++) {
          this.tmpDir
            .copy(ctx.aimDirection)
            .addScaledVector(this.tmpRight, yawSpreads[i]!)
            .addScaledVector(this.tmpUp, elevOffsets[i]!)
            .normalize();
          this.spawnProjectile({
            origin: ctx.muzzlePos,
            direction: this.tmpDir,
            speed: 132,
            damage: Math.round(ab.damage * 1.9),
            splashRadius: 8.5,
            fuseRadius: 4.8,
            maxAge: 1.5,
            kind: 'flak',
            colorHex: accent,
          });
        }
        this.spawnRing(ctx.muzzlePos, ctx.aimDirection, 0.9, 6.2, 0.36, accent);
        summary = 'FLAK AIRBURST BARRAGE · 5X FORWARD SHELLS';
        break;
      }

      case 'overpressure_nova': {
        const cleared = ctx.onClearNearbyHostileBolts?.(ctx.playerPos, ab.range * 1.25) ?? 0;
        ctx.onDamageArea?.(
          ctx.playerPos,
          ab.range,
          Math.round(ab.damage * 2.3),
          Math.round(ab.damage * 1.0),
          34,
          false,
        );
        this.spawnRing(ctx.playerPos, this.tmpUp, 2.0, ab.range, 0.72, accent);
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.0, ab.range * 0.68, 0.48, 0xffd24a);
        summary =
          cleared > 0
            ? `OVERPRESSURE NOVA · ${cleared} BOLTS CLEARED`
            : 'OVERPRESSURE NOVA · DOUBLE SHOCKWAVE';
        break;
      }

      case 'harmonic_surge': {
        ctx.onRestorePlayerShield?.(35, true);
        ctx.onDamageArea?.(ctx.playerPos, ab.range, Math.round(ab.damage * 1.8), Math.round(ab.damage * 0.7), 22, false);
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.6, ab.range, 0.56, accent);
        summary = 'HARMONIC SURGE · +35 SHIELD & KNOCKBACK';
        break;
      }

      case 'sanctuary_ward_dome': {
        this.wardDomeTimer = ab.durationSec;
        this.wardDomeHealAccum = 0;
        this.wardDomeCenter.copy(ctx.playerPos);
        this.domeMesh.position.copy(this.wardDomeCenter);
        this.domeMesh.visible = true;
        this.spawnRing(ctx.playerPos, this.tmpUp, 1.5, WARD_DOME_RADIUS, 0.55, accent);
        summary = `SANCTUARY WARD DOME · ${ab.durationSec.toFixed(1)}S`;
        break;
      }

      case 'solar_disruptor_wave': {
        const hitCount =
          ctx.onStripEnemyShieldsAndTelegraphs?.(
            ctx.playerPos,
            ctx.aimDirection,
            ab.range,
            Math.cos((36 * Math.PI) / 180),
            Math.round(ab.damage * 2.1),
          ) ?? 0;
        if (hitCount > 0) {
          ctx.onRestorePlayerShield?.(Math.min(40, hitCount * 12), false);
        }
        this.spawnRing(ctx.playerPos, ctx.aimDirection, 2.0, ab.range * 0.75, 0.62, accent);
        summary =
          hitCount > 0
            ? `SOLAR DISRUPTOR WAVE · ${hitCount} STRIPPED`
            : 'SOLAR DISRUPTOR WAVE · 45M CRESCENT';
        break;
      }

      case 'astrolabe_convergence': {
        const spentShield = ctx.onConsumePlayerShieldFraction?.(0.4) ?? 0;
        const maxDmg = Math.round(ab.damage * 2.2 + spentShield * 1.6);
        const minDmg = Math.round(maxDmg * 0.45);
        ctx.onDamageArea?.(ctx.playerPos, ab.range, maxDmg, minDmg, 28, true);
        ctx.onHealNearbyAllies?.(ctx.playerPos, ab.range * 1.35, 35);
        this.spawnRing(ctx.playerPos, this.tmpUp, 2.0, ab.range, 0.78, accent);
        this.spawnEmberSphere(ctx.playerPos, ab.range * 0.55, 0.55, accent);
        summary = `ASTROLABE CONVERGENCE · ${maxDmg} RESONANT NOVA`;
        break;
      }
    }

    this.cooldowns.set(ab.kind, ab.cooldownSec);
    this.onAbilityTriggered?.(ab, ctx.spec.accentHex, summary);
    return {
      ok: true,
      ability: ab,
      cooldownRemainingSec: ab.cooldownSec,
    };
  }

  /**
   * Zero-allocation per-frame update advancing cooldowns, buffs, constructs, pooled `ProjectileBody`
   * ability projectiles (with LOS-guarded proximity airburst), and canonical ribbon FX animations.
   */
  update(dt: number, ctx: VehicleAbilityUpdateContext): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (safeDt <= 0) return;

    // 1. Decay per-ability cooldowns
    for (const [kind, rem] of this.cooldowns.entries()) {
      const next = rem - safeDt;
      if (next <= 0) this.cooldowns.delete(kind);
      else this.cooldowns.set(kind, next);
    }

    // 2. Decay active buffs & player aura
    if (this.lockShedTimer > 0) this.lockShedTimer = Math.max(0, this.lockShedTimer - safeDt);
    if (this.speedBuffTimer > 0) {
      this.speedBuffTimer = Math.max(0, this.speedBuffTimer - safeDt);
      if (this.speedBuffTimer <= 0) this.speedBuffMultiplier = 1.0;
    }
    if (this.damageTakenBuffTimer > 0) {
      this.damageTakenBuffTimer = Math.max(0, this.damageTakenBuffTimer - safeDt);
      if (this.damageTakenBuffTimer <= 0) this.damageTakenMultiplier = 1.0;
    }
    if (this.focalOverchargeTimer > 0) {
      this.focalOverchargeTimer = Math.max(0, this.focalOverchargeTimer - safeDt);
    }
    if (this.slagRamTimer > 0) {
      this.slagRamTimer = Math.max(0, this.slagRamTimer - safeDt);
      this.slagRamContactTick += safeDt;
      if (this.slagRamContactTick >= 0.28) {
        this.slagRamContactTick -= 0.28;
        ctx.onDamageArea?.(
          ctx.playerPos,
          6.8,
          Math.round(this.slagRamDamage * 0.55),
          Math.round(this.slagRamDamage * 0.25),
          22,
          false,
        );
      }
    }

    const anyPlayerBuff =
      this.lockShedTimer > 0 ||
      this.focalOverchargeTimer > 0 ||
      this.slagRamTimer > 0;
    this.auraMesh.visible = anyPlayerBuff;
    if (anyPlayerBuff) {
      this.auraMesh.position.set(ctx.playerPos.x, ctx.playerPos.y + 0.45, ctx.playerPos.z);
      const pulse = 2.6 + Math.sin(ctx.elapsedSec * 14) * 0.35;
      this.auraMesh.scale.setScalar(pulse);
      if (this.auraMat.uniforms['uTime']) this.auraMat.uniforms['uTime'].value = ctx.elapsedSec;
      if (this.auraMat.uniforms['uOpacity']) this.auraMat.uniforms['uOpacity'].value = 0.72;
    }

    // 3. Refraction Decoy
    if (this.decoyTimer > 0) {
      this.decoyTimer = Math.max(0, this.decoyTimer - safeDt);
      this.decoyMesh.rotation.y += safeDt * 3.4;
      this.decoyMesh.position.set(
        this.decoyPos.x,
        this.decoyPos.y + Math.sin(ctx.elapsedSec * 5.2) * 0.35,
        this.decoyPos.z,
      );
      if (this.decoyMat.uniforms['uTime']) this.decoyMat.uniforms['uTime'].value = ctx.elapsedSec;
      if (this.decoyTimer <= 0) {
        this.decoyMesh.visible = false;
      }
    }

    // 4. Hardlight Aegis Wall
    if (this.aegisWallTimer > 0) {
      this.aegisWallTimer = Math.max(0, this.aegisWallTimer - safeDt);
      if (this.aegisMat.uniforms['uTime']) this.aegisMat.uniforms['uTime'].value = ctx.elapsedSec;
      if (this.aegisMat.uniforms['uOpacity']) {
        const fade = this.aegisWallTimer < 0.6 ? this.aegisWallTimer / 0.6 : 1.0;
        this.aegisMat.uniforms['uOpacity'].value = 0.72 * fade;
      }
      if (this.aegisWallTimer <= 0) {
        this.aegisMesh.visible = false;
      }
    }

    // 5. Sanctuary Ward Dome (moves smoothly with Sanctuary Vessel & rapidly recharges shields)
    if (this.wardDomeTimer > 0) {
      this.wardDomeTimer = Math.max(0, this.wardDomeTimer - safeDt);
      this.wardDomeCenter.copy(ctx.playerPos);
      this.domeMesh.position.copy(this.wardDomeCenter);
      this.domeMesh.rotation.y += safeDt * 0.45;
      if (this.domeMat.uniforms['uTime']) this.domeMat.uniforms['uTime'].value = ctx.elapsedSec;
      if (this.domeMat.uniforms['uOpacity']) {
        const fade = this.wardDomeTimer < 0.6 ? this.wardDomeTimer / 0.6 : 1.0;
        this.domeMat.uniforms['uOpacity'].value = 0.36 * fade;
      }
      this.wardDomeHealAccum += safeDt;
      if (this.wardDomeHealAccum >= 0.25) {
        this.wardDomeHealAccum -= 0.25;
        ctx.onRestorePlayerShield?.(5.0, true);
        ctx.onHealNearbyAllies?.(this.wardDomeCenter, WARD_DOME_RADIUS, 4.5);
      }
      if (this.wardDomeTimer <= 0) {
        this.domeMesh.visible = false;
      }
    }

    // 6. Pooled ability projectiles (Lancet Fan Barrage & Forward Flak Airburst Barrage)
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i]!;
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.maxAge) {
        if (p.kind === 'flak') {
          this.detonateAbilityProjectile(p, p.body.asReadonlyVector3(), ctx);
        } else {
          p.active = false;
          p.mesh.visible = false;
        }
        continue;
      }

      this.tmpMove.copy(p.direction).multiplyScalar(p.speed * safeDt);
      const stepRes = p.body.step(
        ctx.world,
        this.tmpMove,
        {
          pad: 0.45,
          floorMargin: 0.15,
          checkDestructibles: true,
          referenceY: p.position.y,
        },
        this.tmpStepResult,
      );
      if (stepRes.hitWorld) {
        this.detonateAbilityProjectile(p, stepRes.hitPoint, ctx, stepRes.worldHit?.structureId);
        continue;
      }

      // LOS-guarded mid-air proximity flak fuse (triggers after brief 0.05s arming window)
      if (
        p.fuseRadius > 0 &&
        p.age >= 0.05 &&
        ctx.airburstTargets &&
        ctx.airburstTargets.length > 0
      ) {
        const matched = findProximityAirburstTarget(
          p.body.asReadonlyPrevVector3(),
          p.body.asReadonlyVector3(),
          p.fuseRadius,
          ctx.airburstTargets,
          ctx.world,
          this.tmpAirburst,
        );
        if (matched !== null) {
          this.detonateAbilityProjectile(p, this.tmpAirburst, ctx);
          continue;
        }
      }

      p.mesh.position.set(p.position.x, p.position.y, p.position.z);
      if (p.kind === 'flak') {
        p.mesh.rotation.x += safeDt * 8.5;
        p.mesh.rotation.y += safeDt * 6.5;
      }
      if (p.material.uniforms['uTime']) {
        p.material.uniforms['uTime'].value = ctx.elapsedSec;
      }
    }

    // 7. Expanding rings
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i]!;
      if (!r.active) continue;
      r.age += safeDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = clampScalar(r.age / r.maxAge, 0, 1);
      const ease = 1 - Math.pow(1 - t, 2.2);
      r.mesh.scale.setScalar(r.startRadius + (r.endRadius - r.startRadius) * ease);
      if (r.material.uniforms['uOpacity']) {
        r.material.uniforms['uOpacity'].value = Math.pow(1 - t, 1.35) * 0.9;
      }
      if (r.material.uniforms['uTime']) {
        r.material.uniforms['uTime'].value = ctx.elapsedSec;
      }
    }

    // 8. Expanding mid-air ember burst spheres
    for (let i = 0; i < this.spheres.length; i++) {
      const s = this.spheres[i]!;
      if (!s.active) continue;
      s.age += safeDt;
      if (s.age >= s.maxAge) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = clampScalar(s.age / s.maxAge, 0, 1);
      const ease = 1 - Math.pow(1 - t, 2.4);
      s.mesh.scale.setScalar(0.8 + (s.endRadius - 0.8) * ease);
      if (s.material.uniforms['uOpacity']) {
        s.material.uniforms['uOpacity'].value = Math.pow(1 - t, 1.5) * 0.88;
      }
      if (s.material.uniforms['uTime']) {
        s.material.uniforms['uTime'].value = ctx.elapsedSec;
      }
    }
  }

  private detonateAbilityProjectile(
    p: PooledAbilityProjectile,
    point: THREE.Vector3,
    ctx: VehicleAbilityUpdateContext,
    structureId?: string,
  ): void {
    p.active = false;
    p.mesh.visible = false;
    const colorHex = p.kind === 'flak' ? 0xff6a1a : 0x2ee6ff;
    if (p.kind === 'flak') {
      this.spawnEmberSphere(point, p.splashRadius * 0.72, 0.42, colorHex);
      this.spawnRing(point, this.tmpUp, 0.9, p.splashRadius, 0.45, colorHex);
    } else {
      this.spawnRing(point, p.direction, 0.6, Math.max(3.5, p.splashRadius), 0.32, colorHex);
    }
    if (ctx.onProjectileImpact) {
      ctx.onProjectileImpact(point.clone(), p.direction.clone(), p.damage, p.splashRadius, structureId);
    } else if (p.splashRadius > 0.5) {
      ctx.onDamageArea?.(point, p.splashRadius, p.damage, Math.round(p.damage * 0.45), 14, false);
    }
  }

  reset(): void {
    this.cooldowns.clear();
    this.lockShedTimer = 0;
    this.speedBuffTimer = 0;
    this.speedBuffMultiplier = 1.0;
    this.damageTakenBuffTimer = 0;
    this.damageTakenMultiplier = 1.0;
    this.focalOverchargeTimer = 0;
    this.slagRamTimer = 0;
    this.decoyTimer = 0;
    this.aegisWallTimer = 0;
    this.wardDomeTimer = 0;
    this.decoyMesh.visible = false;
    this.aegisMesh.visible = false;
    this.domeMesh.visible = false;
    this.auraMesh.visible = false;
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const s of this.spheres) {
      s.active = false;
      s.mesh.visible = false;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.lancetGeom.dispose();
    this.flakGeom.dispose();
    this.ringGeom.dispose();
    this.sphereGeom.dispose();
    this.decoyGeom.dispose();
    this.aegisGeom.dispose();
    this.domeGeom.dispose();
    this.decoyMat.dispose();
    this.aegisMat.dispose();
    this.domeMat.dispose();
    this.auraMat.dispose();
    for (const p of this.projectiles) p.material.dispose();
    for (const r of this.rings) r.material.dispose();
    for (const s of this.spheres) s.material.dispose();
  }
}
