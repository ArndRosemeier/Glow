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
import { clampScalar, type WorldQuery } from './types.ts';

export interface SeismicDetonationEvent {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly radius: number;
  readonly maxDamage: number;
  readonly minDamage: number;
  readonly isAftershock?: boolean;
}

export interface SeismicCannonSystemOptions {
  energyPool: EnergyPool;
  /** Energy cost per seismic shell (default 24). */
  energyCost?: number;
  /** Energy regen lockout per shot in seconds (default 1.35). */
  lockoutSec?: number;
  /** Base cooldown between shots in seconds (default 1.35). */
  cooldownSec?: number;
  /** Optional cooldown multiplier (e.g. 0.82 for Forge Allied -18% reload perk). */
  cooldownMultiplier?: number;
  /** Optional damage multiplier (default 1.0). */
  damageMultiplier?: number;
  /** Shell muzzle velocity in m/s (default 72). */
  shellSpeed?: number;
  /** Downward ballistic gravity in m/s^2 (default 9.8). */
  gravity?: number;
  /** Blast splash radius in meters (default 16). */
  blastRadius?: number;
  /** Core damage at ground zero (default 82). */
  maxDamage?: number;
  /** Edge damage at blastRadius (default 38). */
  minDamage?: number;
  /** Callback invoked when a shell launches (e.g. recoil kick + audio). */
  onFire?: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  /** Callback invoked on detonation so caller applies splash damage to destructibles & actors. */
  onDetonate?: (event: SeismicDetonationEvent) => void;
  /** Callback to register canonical tronRibbonEffect materials before pipeline.prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

export interface SeismicFireOptions {
  readonly cooldownMultiplier?: number;
  readonly damageMultiplier?: number;
  /** Optional predictive/locked world aim point for anti-air lead + gravity arc compensation. */
  readonly overrideAimPoint?: THREE.Vector3 | null;
}

/** Pooled Seismic Cannon shell; position is owned by `body` and MUST advance via `SectorManager.stepProjectile`. */
interface PooledShell {
  mesh: THREE.Mesh;
  readonly body: ProjectileBody;
  readonly position: ReadonlyVec3;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  active: boolean;
  cosmetic: boolean;
  damageMultiplier: number;
}

interface PooledShockwave {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  radius: number;
  active: boolean;
}

interface PendingAftershock {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  maxDamage: number;
  minDamage: number;
  delayRemaining: number;
}

const MAX_SHELLS = 6;
const MAX_SHOCKWAVES = 12;
const SHOCKWAVE_DURATION_SEC = 0.55;
export const SEISMIC_BLAST_RADIUS = 16;
export const SEISMIC_MAX_DAMAGE = 82;
export const SEISMIC_MIN_DAMAGE = 38;
export const SEISMIC_BASE_COOLDOWN_SEC = 1.35;
export const SEISMIC_AFTERSHOCK_DAMAGE_MULT = 0.6;

/**
 * Computes linear distance-falloff seismic blast damage inside `radius` (`82 -> 38 DMG`),
 * returning `0` cleanly when `distance > radius`.
 */
export function computeSeismicFalloffDamage(
  distance: number,
  radius = SEISMIC_BLAST_RADIUS,
  maxDamage = SEISMIC_MAX_DAMAGE,
  minDamage = SEISMIC_MIN_DAMAGE,
): number {
  if (!Number.isFinite(distance) || distance > radius) return 0;
  const t = clampScalar(distance / Math.max(0.01, radius), 0, 1);
  return Math.round(maxDamage + (minDamage - maxDamage) * t);
}

/**
 * Pooled parabolic plasma-prism Seismic Cannon for Form 4 (Siege Monolith):
 * 6 pooled shells (`72 m/s`, `-9.8 m/s²`, `24 E`, `1.35s` lockout, `1.35s` base cooldown)
 * detonating into blazing `16m` (`24m` + `0.65s` aftershock with Overclock) radial shockwave rings
 * using strictly `tronRibbonEffect`.
 */
export class SeismicCannonSystem {
  readonly group = new THREE.Group();

  private readonly energyPool: EnergyPool;
  private readonly energyCost: number;
  private readonly lockoutSec: number;
  private cooldownSec: number;
  private cooldownMultiplier = 1.0;
  private damageMultiplier = 1.0;
  private shellSpeed: number;
  private readonly gravity: number;
  private blastRadius: number;
  private aftershockEnabled = false;
  private aftershockDelaySec = 0.65;
  private maxDamage: number;
  private minDamage: number;
  private shockwaveColorHex = 0xff7b1a;
  private readonly onFire?: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  private readonly onDetonate?: (event: SeismicDetonationEvent) => void;

  private readonly shellGeometry: THREE.BufferGeometry;
  private readonly ringGeometry: THREE.BufferGeometry;
  private readonly shellMaterial: THREE.ShaderMaterial;

  private readonly shells: PooledShell[] = [];
  private readonly shockwaves: PooledShockwave[] = [];
  private readonly pendingAftershocks: PendingAftershock[] = [];
  private cooldownRemaining = 0;
  private ringCursor = 0;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpNextPos = new THREE.Vector3();
  private readonly tmpAirburstPoint = new THREE.Vector3();
  private readonly tmpAirburstNormal = new THREE.Vector3(0, 1, 0);
  private readonly tmpStepResult: StepProjectileResult = createStepProjectileResult();

  constructor(options: SeismicCannonSystemOptions) {
    this.group.name = 'SeismicCannonSystem';
    this.energyPool = options.energyPool;
    this.energyCost = options.energyCost ?? 24;
    this.lockoutSec = options.lockoutSec ?? 1.35;
    this.cooldownSec = options.cooldownSec ?? SEISMIC_BASE_COOLDOWN_SEC;
    if (options.cooldownMultiplier !== undefined && Number.isFinite(options.cooldownMultiplier)) {
      this.cooldownMultiplier = clampScalar(options.cooldownMultiplier, 0.25, 2.5);
    }
    if (options.damageMultiplier !== undefined && Number.isFinite(options.damageMultiplier)) {
      this.damageMultiplier = clampScalar(options.damageMultiplier, 0.25, 3.0);
    }
    this.shellSpeed = options.shellSpeed ?? 72;
    this.gravity = options.gravity ?? 9.8;
    this.blastRadius = options.blastRadius ?? SEISMIC_BLAST_RADIUS;
    this.maxDamage = options.maxDamage ?? SEISMIC_MAX_DAMAGE;
    this.minDamage = options.minDamage ?? SEISMIC_MIN_DAMAGE;
    this.onFire = options.onFire;
    this.onDetonate = options.onDetonate;

    this.shellGeometry = new THREE.OctahedronGeometry(0.46, 0);
    this.ringGeometry = new THREE.RingGeometry(0.76, 1.0, 28);

    this.shellMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0xff8224,
      coreColor: 0x9efaff,
      intensity: 3.9,
      opacity: 0.96,
      pulseSpeed: 4.6,
      additive: true,
    });
    options.onMaterialCreated?.(this.shellMaterial);

    for (let i = 0; i < MAX_SHELLS; i++) {
      const mesh = new THREE.Mesh(this.shellGeometry, this.shellMaterial);
      mesh.name = `SeismicShell_${i}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const body = new ProjectileBody();
      this.shells.push({
        mesh,
        body,
        position: body.position,
        velocity: new THREE.Vector3(),
        age: 0,
        maxAge: 3.4,
        active: false,
        cosmetic: false,
        damageMultiplier: 1.0,
      });
    }

    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const ringMat = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0xff7b1a,
        coreColor: 0xbefaff,
        intensity: 3.8,
        opacity: 0.0,
        pulseSpeed: 3.5,
        additive: true,
      });
      options.onMaterialCreated?.(ringMat);
      const ringMesh = new THREE.Mesh(this.ringGeometry, ringMat);
      ringMesh.name = `SeismicShockwave_${i}`;
      ringMesh.visible = false;
      ringMesh.frustumCulled = false;
      this.group.add(ringMesh);
      this.shockwaves.push({
        mesh: ringMesh,
        material: ringMat,
        age: 0,
        maxAge: SHOCKWAVE_DURATION_SEC,
        radius: this.blastRadius,
        active: false,
      });
    }
  }

  setUpgradeConfig(opts: {
    blastRadius?: number;
    aftershockEnabled?: boolean;
    aftershockDelaySec?: number;
    cooldownMultiplier?: number;
    damageMultiplier?: number;
  }): void {
    if (opts.blastRadius !== undefined && Number.isFinite(opts.blastRadius)) {
      this.blastRadius = Math.max(8, opts.blastRadius);
    }
    if (opts.aftershockEnabled !== undefined) {
      this.aftershockEnabled = opts.aftershockEnabled;
    }
    if (opts.aftershockDelaySec !== undefined && Number.isFinite(opts.aftershockDelaySec)) {
      this.aftershockDelaySec = Math.max(0.15, opts.aftershockDelaySec);
    }
    if (opts.cooldownMultiplier !== undefined && Number.isFinite(opts.cooldownMultiplier)) {
      this.cooldownMultiplier = clampScalar(opts.cooldownMultiplier, 0.25, 2.5);
    }
    if (opts.damageMultiplier !== undefined && Number.isFinite(opts.damageMultiplier)) {
      this.damageMultiplier = clampScalar(opts.damageMultiplier, 0.25, 3.0);
    }
  }

  setCooldownMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this.cooldownMultiplier = clampScalar(mult, 0.25, 2.5);
    }
  }

  setDamageMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this.damageMultiplier = clampScalar(mult, 0.25, 3.0);
    }
  }

  /** Applies active faction siege cannon stats and glow accent (zero runtime shader compiles). */
  setFactionWeaponProfile(profile: {
    readonly maxDamage?: number;
    readonly minDamage?: number;
    readonly cooldownSec?: number;
    readonly shellSpeed?: number;
    readonly blastRadius?: number;
    readonly accentHex?: number;
  }): void {
    if (profile.maxDamage !== undefined && Number.isFinite(profile.maxDamage)) {
      this.maxDamage = clampScalar(profile.maxDamage, 25, 220);
    }
    if (profile.minDamage !== undefined && Number.isFinite(profile.minDamage)) {
      this.minDamage = clampScalar(profile.minDamage, 10, this.maxDamage);
    }
    if (profile.cooldownSec !== undefined && Number.isFinite(profile.cooldownSec)) {
      this.cooldownSec = clampScalar(profile.cooldownSec, 0.45, 2.5);
    }
    if (profile.shellSpeed !== undefined && Number.isFinite(profile.shellSpeed)) {
      this.shellSpeed = clampScalar(profile.shellSpeed, 50, 260);
    }
    if (profile.blastRadius !== undefined && Number.isFinite(profile.blastRadius)) {
      this.blastRadius = Math.max(4.5, Math.min(32, profile.blastRadius));
    }
    if (profile.accentHex !== undefined && Number.isFinite(profile.accentHex)) {
      this.shockwaveColorHex = profile.accentHex;
      const uColor = this.shellMaterial.uniforms['uColor'];
      if (uColor && uColor.value instanceof THREE.Color) {
        uColor.value.setHex(profile.accentHex);
      }
    }
  }

  get speed(): number {
    return this.shellSpeed;
  }

  get effectiveCooldownSec(): number {
    return this.cooldownSec * this.cooldownMultiplier;
  }

  get cooldownRemainingSec(): number {
    return this.cooldownRemaining;
  }

  get currentBlastRadius(): number {
    return this.blastRadius;
  }

  get pendingAftershockCount(): number {
    return this.pendingAftershocks.length;
  }

  get activeShellCount(): number {
    let n = 0;
    for (const s of this.shells) if (s.active) n++;
    return n;
  }

  get activeShockwaveCount(): number {
    let n = 0;
    for (const w of this.shockwaves) if (w.active) n++;
    return n;
  }

  /** Launches a parabolic plasma-prism seismic shell if cooldown & energy permit. */
  tryFire(
    muzzlePosition: THREE.Vector3,
    aimOrigin: THREE.Vector3,
    aimDirection: THREE.Vector3,
    world: WorldQuery,
    options?: SeismicFireOptions,
  ): boolean {
    if (this.cooldownRemaining > 0) return false;
    if (!this.energyPool.trySpend(this.energyCost, this.lockoutSec)) return false;

    if (options?.overrideAimPoint) {
      this.tmpTarget.copy(options.overrideAimPoint);
    } else {
      resolveAimWorldPoint(aimOrigin, aimDirection, world, 180, 120, 4.0, this.tmpTarget);
    }

    this.tmpDir.subVectors(this.tmpTarget, muzzlePosition);
    const dist = this.tmpDir.length();
    if (dist < 1e-4) {
      this.tmpDir.copy(aimDirection);
    } else {
      this.tmpDir.divideScalar(dist);
      // Upward ballistic gravity-arc compensation so mid-range & anti-air locked shots land squarely on target
      const flightSec = clampScalar(dist / this.shellSpeed, 0, 1.8);
      this.tmpDir.y += (0.5 * this.gravity * flightSec * flightSec) / Math.max(8, dist);
      this.tmpDir.normalize();
    }

    const dmgMult =
      options?.damageMultiplier !== undefined && Number.isFinite(options.damageMultiplier)
        ? clampScalar(options.damageMultiplier, 0.25, 3.0)
        : this.damageMultiplier;
    const cdMult =
      options?.cooldownMultiplier !== undefined && Number.isFinite(options.cooldownMultiplier)
        ? clampScalar(options.cooldownMultiplier, 0.25, 2.5)
        : this.cooldownMultiplier;

    this.activateShellSlot(muzzlePosition, this.tmpDir, false, dmgMult);
    this.cooldownRemaining = this.cooldownSec * cdMult;
    this.onFire?.(muzzlePosition.clone(), this.tmpDir.clone());
    return true;
  }

  /** Spawns a cosmetic remote-pilot seismic shell + shockwave ring (zero energy drain, zero double-damage). */
  spawnRemoteShell(origin: THREE.Vector3, direction: THREE.Vector3): void {
    if (direction.lengthSq() < 1e-6) return;
    this.tmpDir.copy(direction).normalize();
    this.activateShellSlot(origin, this.tmpDir, true, 1.0);
  }

  private activateShellSlot(
    origin: THREE.Vector3,
    unitDir: THREE.Vector3,
    cosmetic: boolean,
    damageMultiplier = 1.0,
  ): void {
    const slot = this.shells.find((s) => !s.active) ?? this.shells[0]!;
    slot.active = true;
    slot.cosmetic = cosmetic;
    slot.damageMultiplier = damageMultiplier;
    slot.age = 0;
    slot.maxAge = 3.4;
    slot.body.launchFrom(origin);
    slot.velocity.copy(unitDir).multiplyScalar(this.shellSpeed);
    slot.mesh.position.copy(origin);
    slot.mesh.visible = true;
  }

  /** Advances parabolic shells, checks world/terrain impacts & mid-air proximity flak fuse, and expands shockwave rings. */
  update(
    dt: number,
    world: WorldQuery,
    elapsedSec?: number,
    airburstTargets?: readonly ProximityAirburstTarget[],
  ): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - safeDt);
    }

    if (elapsedSec !== undefined && this.shellMaterial.uniforms['uTime']) {
      this.shellMaterial.uniforms['uTime'].value = elapsedSec;
    }

    const airburstFuseRadius = clampScalar(this.blastRadius * 0.42, 2.6, 6.2);

    for (const shell of this.shells) {
      if (!shell.active) continue;
      shell.age += safeDt;
      shell.velocity.y -= this.gravity * safeDt;
      this.tmpNextPos.copy(shell.velocity).multiplyScalar(safeDt);

      const stepRes = shell.body.step(
        world,
        this.tmpNextPos,
        {
          pad: 0.5,
          floorMargin: 0.35,
          checkDestructibles: true,
          referenceY: shell.position.y,
        },
        this.tmpStepResult,
      );
      if (stepRes.hitWorld) {
        this.detonateShell(shell, stepRes.hitPoint.clone(), stepRes.hitNormal.clone());
        continue;
      }

      // LOS-guarded mid-air proximity airburst fuse for all 4 Siege Monolith cannons
      if (
        !shell.cosmetic &&
        shell.age >= 0.08 &&
        airburstTargets &&
        airburstTargets.length > 0
      ) {
        const matchedId = findProximityAirburstTarget(
          shell.body.asReadonlyPrevVector3(),
          shell.body.asReadonlyVector3(),
          airburstFuseRadius,
          airburstTargets,
          world,
          this.tmpAirburstPoint,
        );
        if (matchedId !== null) {
          this.detonateShell(shell, this.tmpAirburstPoint.clone(), this.tmpAirburstNormal.clone());
          continue;
        }
      }

      shell.mesh.position.set(shell.position.x, shell.position.y, shell.position.z);
      shell.mesh.rotation.x += safeDt * 7.5;
      shell.mesh.rotation.y += safeDt * 5.2;

      if (shell.age >= shell.maxAge) {
        shell.active = false;
        shell.mesh.visible = false;
      }
    }

    // Step pending delayed Seismic Aftershock rings (0.65s later, 60% damage)
    for (let i = this.pendingAftershocks.length - 1; i >= 0; i--) {
      const pending = this.pendingAftershocks[i]!;
      pending.delayRemaining -= safeDt;
      if (pending.delayRemaining <= 0) {
        this.pendingAftershocks.splice(i, 1);
        this.spawnShockwaveRing(pending.point, pending.normal, pending.radius, 0x24ff9e);
        this.onDetonate?.({
          point: pending.point.clone(),
          normal: pending.normal.clone(),
          radius: pending.radius,
          maxDamage: pending.maxDamage,
          minDamage: pending.minDamage,
          isAftershock: true,
        });
      }
    }

    for (const wave of this.shockwaves) {
      if (!wave.active) continue;
      wave.age += safeDt;
      if (wave.age >= wave.maxAge) {
        wave.active = false;
        wave.mesh.visible = false;
        if (wave.material.uniforms['uOpacity']) {
          wave.material.uniforms['uOpacity'].value = 0;
        }
        continue;
      }
      const t = clampScalar(wave.age / wave.maxAge, 0, 1);
      const easeOut = 1 - Math.pow(1 - t, 2.4);
      const radius = 0.8 + (wave.radius - 0.8) * easeOut;
      wave.mesh.scale.setScalar(radius);
      if (elapsedSec !== undefined && wave.material.uniforms['uTime']) {
        wave.material.uniforms['uTime'].value = elapsedSec;
      }
      if (wave.material.uniforms['uOpacity']) {
        wave.material.uniforms['uOpacity'].value = Math.pow(1 - t, 1.35) * 0.95;
      }
    }
  }

  private spawnShockwaveRing(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    radius: number,
    colorHex: number,
  ): THREE.Vector3 {
    const wave = this.shockwaves[this.ringCursor]!;
    this.ringCursor = (this.ringCursor + 1) % this.shockwaves.length;

    wave.active = true;
    wave.age = 0;
    wave.maxAge = SHOCKWAVE_DURATION_SEC;
    wave.radius = radius;
    const uColor = wave.material.uniforms['uColor'];
    if (uColor && uColor.value instanceof THREE.Color) {
      uColor.value.setHex(colorHex);
    }
    const n = alignPlanarEffectToNormal(wave.mesh, point, normal, 0.12);
    wave.mesh.scale.setScalar(0.8);
    wave.mesh.visible = true;
    if (wave.material.uniforms['uOpacity']) {
      wave.material.uniforms['uOpacity'].value = 0.95;
    }
    return n;
  }

  private detonateShell(shell: PooledShell, point: THREE.Vector3, normal: THREE.Vector3): void {
    shell.active = false;
    shell.mesh.visible = false;

    const n = this.spawnShockwaveRing(point, normal, this.blastRadius, this.shockwaveColorHex);

    if (!shell.cosmetic) {
      const scaledMax = Math.round(this.maxDamage * shell.damageMultiplier);
      const scaledMin = Math.round(this.minDamage * shell.damageMultiplier);
      this.onDetonate?.({
        point: point.clone(),
        normal: n.clone(),
        radius: this.blastRadius,
        maxDamage: scaledMax,
        minDamage: scaledMin,
        isAftershock: false,
      });

      if (this.aftershockEnabled) {
        this.pendingAftershocks.push({
          point: point.clone(),
          normal: n.clone(),
          radius: this.blastRadius,
          maxDamage: scaledMax * SEISMIC_AFTERSHOCK_DAMAGE_MULT,
          minDamage: scaledMin * SEISMIC_AFTERSHOCK_DAMAGE_MULT,
          delayRemaining: this.aftershockDelaySec,
        });
      }
    }
  }

  reset(): void {
    this.cooldownRemaining = 0;
    this.pendingAftershocks.length = 0;
    for (const s of this.shells) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const w of this.shockwaves) {
      w.active = false;
      w.mesh.visible = false;
      if (w.material.uniforms['uOpacity']) {
        w.material.uniforms['uOpacity'].value = 0;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.shellGeometry.dispose();
    this.ringGeometry.dispose();
    this.shellMaterial.dispose();
    for (const w of this.shockwaves) {
      w.material.dispose();
    }
  }
}
