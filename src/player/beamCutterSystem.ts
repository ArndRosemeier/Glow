import * as THREE from 'three';
import { createUnitBeamGeometry, orientUnitBeamMesh } from '../actors/actorGeometry.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import type { EnergyPool } from './energyPool.ts';
import { resolveAimWorldPoint } from './formShared.ts';
import { clampScalar, type WorldHit, type WorldQuery } from './types.ts';

export interface BeamDamageMeta {
  readonly bounces: number;
  readonly shieldPiercing: boolean;
  readonly shieldDamageMultiplier: number;
}

export interface BeamCutterPerkModifiers {
  /** Energy cost discount fraction `0..0.5` (e.g. Axiom Allied perk). */
  readonly energyDiscount?: number;
  /** Outgoing beam damage multiplier `>= 1` (e.g. Forge Allied perk). */
  readonly damageMultiplier?: number;
  /** Optional world-space aim override (e.g. live target lock tracking for anti-air beams). */
  readonly overrideAimPoint?: THREE.Vector3 | null;
}

export interface BeamCutterSystemOptions {
  energyPool: EnergyPool;
  /** Energy drained per second while firing (default 24). */
  energyRatePerSec?: number;
  /** Energy regen lockout refreshed while cutting (default 0.9). */
  lockoutSec?: number;
  /** Maximum cumulative beam reach across all segments in meters (default 160). */
  maxRange?: number;
  /** Base continuous DPS before bank-shot mirror bonus (default 72). */
  baseDps?: number;
  /** Discrete damage tick interval in seconds (default 0.12). */
  tickIntervalSec?: number;
  /** Bank-shot mirror reflection DPS multiplier (default 1.25 -> +25%). */
  bankBonusMultiplier?: number;
  /** Optional energy discount `0..0.5` (Axiom Allied perk). */
  energyDiscount?: number;
  /** Optional outgoing damage multiplier `>= 1.0` (Forge Allied perk). */
  damageMultiplier?: number;
  /** Invoked on each damage tick against a terminal target/world hit. */
  onBeamDamage?: (
    hit: WorldHit,
    direction: THREE.Vector3,
    damage: number,
    bounces: number,
    meta?: BeamDamageMeta,
  ) => void;
  /** Invoked when beam reflects off a mirror surface (throttled to >= 0.35s). */
  onMirrorReflect?: (point: THREE.Vector3, bounceIndex: number) => void;
  /** Invoked on throttled (0.40s) Mirror Resonance AoE pulse while slicing a mirror surface. */
  onMirrorPulse?: (point: THREE.Vector3, bounceIndex: number) => void;
  /** Callback to register canonical tronRibbonEffect materials before pipeline.prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

export interface BeamCutterFrameResult {
  readonly active: boolean;
  readonly segmentCount: number;
  readonly bounces: number;
  readonly hit: WorldHit | null;
  readonly damageApplied: number;
  readonly shieldPiercing: boolean;
  readonly shieldDamageMultiplier: number;
}

const MAX_SEGMENTS = 4;
const REFLECT_CHIME_COOLDOWN_SEC = 0.35;
export const BEAM_MIRROR_PULSE_COOLDOWN_SEC = 0.4;
export const BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER = 2.2;
const REFLECT_OFFSET = 0.14;

/**
 * Resolves effective Beam Cutter damage against a target, applying the `2.2x`
 * mirror-resonance shield-piercing bonus whenever `bounces > 0` and `targetShielded` is true.
 */
export function resolveBeamDamageAgainstTarget(
  baseDamage: number,
  bounces: number,
  targetShielded: boolean,
): number {
  if (!Number.isFinite(baseDamage) || baseDamage <= 0) return 0;
  return targetShielded && bounces > 0
    ? baseDamage * BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER
    : baseDamage;
}

/**
 * Pooled 4-segment continuous mirror-reflecting Beam Cutter weapon for Form 2 (Hover Prism).
 * Drains 24 E/s, reflects off 'mirror' surfaces (d' = d - 2(d·n)n), flags mirror-bounced beams
 * as `shieldPiercing` (`2.2x` vs shields), and applies crisp 72 DPS (+25%..+100% bank-shot bonus
 * when bounces > 0) using strictly `tronRibbonEffect`.
 */
export class BeamCutterSystem {
  readonly group = new THREE.Group();

  private readonly energyPool: EnergyPool;
  private readonly energyRatePerSec: number;
  private readonly lockoutSec: number;
  private maxRange: number;
  private baseDps: number;
  private beamRampMax = 1.0;
  private beamSplashRadius = 0;
  private sustainedHoldSec = 0;
  private forceMaxRampTimer = 0;
  private combatBlocked = false;
  private readonly tickIntervalSec: number;
  private bankBonusMultiplier: number;
  private energyDiscount = 0;
  private damageMultiplier = 1.0;
  private readonly onBeamDamage?: (
    hit: WorldHit,
    direction: THREE.Vector3,
    damage: number,
    bounces: number,
    meta?: BeamDamageMeta,
  ) => void;
  private readonly onMirrorReflect?: (point: THREE.Vector3, bounceIndex: number) => void;
  private readonly onMirrorPulse?: (point: THREE.Vector3, bounceIndex: number) => void;

  private readonly beamGeometry: THREE.BufferGeometry;
  private readonly moteGeometry: THREE.BufferGeometry;
  private readonly beamMeshes: THREE.Mesh[] = [];
  private readonly beamMaterials: THREE.ShaderMaterial[] = [];
  private readonly moteMeshes: THREE.Mesh[] = [];
  private readonly moteMaterials: THREE.ShaderMaterial[] = [];

  private damageTickAccum = 0;
  private chimeCooldown = 0;
  private mirrorPulseCooldown = 0;
  private _active = false;
  private _lastSegmentCount = 0;
  private _lastBounceCount = 0;

  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpTerminalDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(options: BeamCutterSystemOptions) {
    this.group.name = 'BeamCutterSystem';
    this.energyPool = options.energyPool;
    this.energyRatePerSec = options.energyRatePerSec ?? 24;
    this.lockoutSec = options.lockoutSec ?? 0.9;
    this.maxRange = options.maxRange ?? 160;
    this.baseDps = options.baseDps ?? 72;
    this.tickIntervalSec = options.tickIntervalSec ?? 0.12;
    this.bankBonusMultiplier = options.bankBonusMultiplier ?? 1.25;
    if (options.energyDiscount !== undefined && Number.isFinite(options.energyDiscount)) {
      this.energyDiscount = clampScalar(options.energyDiscount, 0, 0.5);
    }
    if (options.damageMultiplier !== undefined && Number.isFinite(options.damageMultiplier)) {
      this.damageMultiplier = clampScalar(options.damageMultiplier, 1.0, 4.0);
    }
    this.onBeamDamage = options.onBeamDamage;
    this.onMirrorReflect = options.onMirrorReflect;
    this.onMirrorPulse = options.onMirrorPulse;

    this.beamGeometry = createUnitBeamGeometry(1.0);
    this.moteGeometry = new THREE.PlaneGeometry(1.45, 1.45);

    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const segColor = i === 0 ? 0x2cf6ff : 0xff3ea5;
      const beamMat = createRibbonEffectMaterial({
        mode: 'bolt',
        color: segColor,
        coreColor: 0xffffff,
        intensity: 3.6 + i * 0.35,
        opacity: 0.92,
        pulseSpeed: 6.2,
        additive: true,
      });
      options.onMaterialCreated?.(beamMat);
      this.beamMaterials.push(beamMat);

      const beamMesh = new THREE.Mesh(this.beamGeometry, beamMat);
      beamMesh.name = `BeamCutterSegment_${i}`;
      beamMesh.visible = false;
      beamMesh.frustumCulled = false;
      this.beamMeshes.push(beamMesh);
      this.group.add(beamMesh);

      const moteMat = createRibbonEffectMaterial({
        mode: 'mote',
        color: i === 0 ? 0xff4fa2 : 0x7efaff,
        coreColor: 0xffffff,
        intensity: 3.8,
        opacity: 0.95,
        pulseSpeed: 5.0,
        additive: true,
      });
      options.onMaterialCreated?.(moteMat);
      this.moteMaterials.push(moteMat);

      const moteMesh = new THREE.Mesh(this.moteGeometry, moteMat);
      moteMesh.name = `BeamCutterMote_${i}`;
      moteMesh.visible = false;
      moteMesh.frustumCulled = false;
      this.moteMeshes.push(moteMesh);
      this.group.add(moteMesh);
    }
  }

  get isActive(): boolean {
    return this._active;
  }

  get lastSegmentCount(): number {
    return this._lastSegmentCount;
  }

  get lastBounceCount(): number {
    return this._lastBounceCount;
  }

  /** Applies live Prism Resonance bank-shot DPS multiplier (`1.25..2.0`). */
  setBankBonusMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this.bankBonusMultiplier = Math.max(1.0, mult);
    }
  }

  /** Applies live energy cost discount fraction (`0..0.5`, e.g. Axiom Allied perk). */
  setEnergyDiscount(discount: number): void {
    if (Number.isFinite(discount)) {
      this.energyDiscount = clampScalar(discount, 0, 0.5);
    }
  }

  /** Applies live outgoing beam damage multiplier (`>= 1.0`, e.g. Forge Allied perk). */
  setDamageMultiplier(mult: number): void {
    if (Number.isFinite(mult)) {
      this.damageMultiplier = clampScalar(mult, 1.0, 4.0);
    }
  }

  /** Applies optional Allied perk modifiers cleanly in one call. */
  setPerkModifiers(modifiers: BeamCutterPerkModifiers): void {
    if (modifiers.energyDiscount !== undefined) {
      this.setEnergyDiscount(modifiers.energyDiscount);
    }
    if (modifiers.damageMultiplier !== undefined) {
      this.setDamageMultiplier(modifiers.damageMultiplier);
    }
  }

  /** Applies faction vehicle beam stats (DPS, range, splash, Architects sustained-lock ramp, and glow color). */
  setFactionWeaponProfile(profile: {
    readonly baseDps?: number;
    readonly maxRange?: number;
    readonly beamRampMax?: number;
    readonly splashRadius?: number;
    readonly accentHex?: number;
  }): void {
    if (profile.baseDps !== undefined && Number.isFinite(profile.baseDps)) {
      this.baseDps = clampScalar(profile.baseDps, 20, 220);
    }
    if (profile.maxRange !== undefined && Number.isFinite(profile.maxRange)) {
      this.maxRange = clampScalar(profile.maxRange, 60, 280);
    }
    if (profile.beamRampMax !== undefined && Number.isFinite(profile.beamRampMax)) {
      this.beamRampMax = clampScalar(profile.beamRampMax, 1.0, 2.5);
    }
    if (profile.splashRadius !== undefined && Number.isFinite(profile.splashRadius)) {
      this.beamSplashRadius = clampScalar(profile.splashRadius, 0, 16);
    }
    if (profile.accentHex !== undefined && Number.isFinite(profile.accentHex)) {
      const mat0 = this.beamMaterials[0];
      const uColor = mat0?.uniforms['uColor'];
      if (uColor && uColor.value instanceof THREE.Color) {
        uColor.value.setHex(profile.accentHex);
      }
    }
  }

  /** Forces the Focus Beam straight to max ramp for `durationSec` (e.g. Lattice Lens Focal Overcharge). */
  forceMaxRamp(durationSec: number): void {
    if (Number.isFinite(durationSec) && durationSec > 0) {
      this.forceMaxRampTimer = Math.max(this.forceMaxRampTimer, durationSec);
      this.sustainedHoldSec = 3.5;
    }
  }

  get currentMaxRange(): number {
    return this.maxRange;
  }

  get currentSplashRadius(): number {
    return this.beamSplashRadius;
  }

  get currentBeamRampMultiplier(): number {
    if (this.beamRampMax <= 1.0) return 1.0;
    if (this.forceMaxRampTimer > 0) return this.beamRampMax;
    return 1 + (this.beamRampMax - 1) * clampScalar(this.sustainedHoldSec / 3.0, 0, 1);
  }

  private hideAllSegments(): void {
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      this.beamMeshes[i]!.visible = false;
      this.moteMeshes[i]!.visible = false;
    }
    this._active = false;
    this._lastSegmentCount = 0;
    this._lastBounceCount = 0;
  }

  /** Suppresses continuous Beam Cutter activation while the local pilot is eliminated or reassembling. */
  setCombatBlocked(blocked: boolean): void {
    this.combatBlocked = Boolean(blocked);
    if (this.combatBlocked && this._active) {
      this.reset();
    }
  }

  /**
   * Updates continuous Beam Cutter raycasting, mirror reflections, beam geometry,
   * throttled Mirror Resonance AoE pulses, shield-piercing flags (`2.2x` on bounce),
   * and 0.12s-ticked continuous DPS delivery.
   */
  update(
    dt: number,
    firing: boolean,
    muzzlePosition: THREE.Vector3,
    aimOrigin: THREE.Vector3,
    aimDirection: THREE.Vector3,
    world: WorldQuery,
    cameraPosition?: THREE.Vector3,
    elapsedSec?: number,
    modifiers?: BeamCutterPerkModifiers,
  ): BeamCutterFrameResult {
    const safeDt = clampScalar(dt, 0, 0.05);
    if (this.chimeCooldown > 0) {
      this.chimeCooldown = Math.max(0, this.chimeCooldown - safeDt);
    }
    if (this.mirrorPulseCooldown > 0) {
      this.mirrorPulseCooldown = Math.max(0, this.mirrorPulseCooldown - safeDt);
    }
    if (this.forceMaxRampTimer > 0) {
      this.forceMaxRampTimer = Math.max(0, this.forceMaxRampTimer - safeDt);
    }

    if (!firing || this.combatBlocked || safeDt <= 0) {
      this.damageTickAccum = 0;
      if (this.forceMaxRampTimer <= 0) {
        this.sustainedHoldSec = 0;
      }
      this.hideAllSegments();
      return {
        active: false,
        segmentCount: 0,
        bounces: 0,
        hit: null,
        damageApplied: 0,
        shieldPiercing: false,
        shieldDamageMultiplier: 1.0,
      };
    }

    const activeDiscount =
      modifiers?.energyDiscount !== undefined && Number.isFinite(modifiers.energyDiscount)
        ? clampScalar(modifiers.energyDiscount, 0, 0.5)
        : this.energyDiscount;
    const activeDamageMult =
      modifiers?.damageMultiplier !== undefined && Number.isFinite(modifiers.damageMultiplier)
        ? clampScalar(modifiers.damageMultiplier, 1.0, 4.0)
        : this.damageMultiplier;
    const effectiveEnergyRate = this.energyRatePerSec * (1 - activeDiscount);

    if (!this.energyPool.drainContinuous(effectiveEnergyRate, safeDt, this.lockoutSec)) {
      this.damageTickAccum = 0;
      if (this.forceMaxRampTimer <= 0) {
        this.sustainedHoldSec = 0;
      }
      this.hideAllSegments();
      return {
        active: false,
        segmentCount: 0,
        bounces: 0,
        hit: null,
        damageApplied: 0,
        shieldPiercing: false,
        shieldDamageMultiplier: 1.0,
      };
    }

    // Resolve initial beam aim point (using locked anti-air override when active, else crosshair ray)
    if (modifiers?.overrideAimPoint) {
      this.tmpTarget.copy(modifiers.overrideAimPoint);
    } else {
      resolveAimWorldPoint(
        aimOrigin,
        aimDirection,
        world,
        this.maxRange,
        this.maxRange,
        2.5,
        this.tmpTarget,
      );
    }

    this.tmpDir.subVectors(this.tmpTarget, muzzlePosition);
    if (this.tmpDir.lengthSq() < 1e-6) {
      this.tmpDir.copy(aimDirection);
    }
    this.tmpDir.normalize();
    this.tmpOrigin.copy(muzzlePosition);

    let remainingRange = this.maxRange;
    let segmentCount = 0;
    let bounces = 0;
    let terminalHit: WorldHit | null = null;

    for (let i = 0; i < MAX_SEGMENTS; i++) {
      this.beamMeshes[i]!.visible = false;
      this.moteMeshes[i]!.visible = false;
    }

    for (let i = 0; i < MAX_SEGMENTS && remainingRange > 0.25; i++) {
      const hit = world.raycast(this.tmpOrigin, this.tmpDir, remainingRange);
      const beamMesh = this.beamMeshes[i]!;
      const beamMat = this.beamMaterials[i]!;
      const moteMesh = this.moteMeshes[i]!;
      const moteMat = this.moteMaterials[i]!;

      if (elapsedSec !== undefined) {
        if (beamMat.uniforms['uTime']) beamMat.uniforms['uTime'].value = elapsedSec;
        if (moteMat.uniforms['uTime']) moteMat.uniforms['uTime'].value = elapsedSec;
      }

      const width = 0.28 + (bounces > 0 ? 0.08 : 0);

      if (!hit) {
        this.tmpEnd.copy(this.tmpOrigin).addScaledVector(this.tmpDir, remainingRange);
        orientUnitBeamMesh(beamMesh, this.tmpOrigin, this.tmpEnd, width, 0.05);
        segmentCount++;
        break;
      }

      orientUnitBeamMesh(beamMesh, this.tmpOrigin, hit.point, width, 0.05);
      segmentCount++;

      moteMesh.position.copy(hit.point);
      if (cameraPosition) {
        moteMesh.lookAt(cameraPosition);
      }
      const pulse = 0.85 + Math.sin((elapsedSec ?? 0) * 18 + i) * 0.25;
      moteMesh.scale.setScalar(pulse * (hit.surfaceClass === 'mirror' ? 1.25 : 1.0));
      moteMesh.visible = true;

      if (hit.surfaceClass === 'mirror' && i < MAX_SEGMENTS - 1) {
        this.tmpNormal.copy(hit.normal);
        if (this.tmpNormal.lengthSq() < 1e-6) {
          this.tmpNormal.copy(this.tmpUp);
        } else {
          this.tmpNormal.normalize();
        }
        if (this.tmpDir.dot(this.tmpNormal) > 0) {
          this.tmpNormal.negate();
        }
        const dotVN = this.tmpDir.dot(this.tmpNormal);
        this.tmpDir.addScaledVector(this.tmpNormal, -2 * dotVN).normalize();
        this.tmpOrigin.copy(hit.point).addScaledVector(this.tmpNormal, REFLECT_OFFSET);
        remainingRange = Math.max(0, remainingRange - Math.max(0.2, hit.distance));
        bounces++;

        if (this.chimeCooldown <= 0) {
          this.chimeCooldown = REFLECT_CHIME_COOLDOWN_SEC;
          this.onMirrorReflect?.(hit.point.clone(), bounces);
        }
        if (this.mirrorPulseCooldown <= 0) {
          this.mirrorPulseCooldown = BEAM_MIRROR_PULSE_COOLDOWN_SEC;
          this.onMirrorPulse?.(hit.point.clone(), bounces);
        }
        continue;
      }

      terminalHit = hit;
      this.tmpTerminalDir.copy(this.tmpDir);
      break;
    }

    this._active = segmentCount > 0;
    this._lastSegmentCount = segmentCount;
    this._lastBounceCount = bounces;

    const shieldPiercing = bounces > 0;
    const shieldDamageMultiplier = shieldPiercing ? BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER : 1.0;

    // Continuous DPS delivered in crisp 0.12s ticks (+bank-shot bonus + Architects sustained-beam ramp)
    let damageApplied = 0;
    if (terminalHit) {
      this.sustainedHoldSec = Math.min(3.5, this.sustainedHoldSec + safeDt);
      this.damageTickAccum += safeDt;
      const mult =
        (bounces > 0 ? this.bankBonusMultiplier : 1.0) *
        activeDamageMult *
        this.currentBeamRampMultiplier;
      const tickDamage = this.baseDps * this.tickIntervalSec * mult;
      const meta: BeamDamageMeta = { bounces, shieldPiercing, shieldDamageMultiplier };
      while (this.damageTickAccum >= this.tickIntervalSec) {
        this.damageTickAccum -= this.tickIntervalSec;
        damageApplied += tickDamage;
        this.onBeamDamage?.(terminalHit, this.tmpTerminalDir.clone(), tickDamage, bounces, meta);
      }
    } else {
      this.damageTickAccum = 0;
      this.sustainedHoldSec = Math.max(0, this.sustainedHoldSec - safeDt * 1.5);
    }

    return {
      active: this._active,
      segmentCount,
      bounces,
      hit: terminalHit,
      damageApplied,
      shieldPiercing,
      shieldDamageMultiplier,
    };
  }

  reset(): void {
    this.damageTickAccum = 0;
    this.sustainedHoldSec = 0;
    this.chimeCooldown = 0;
    this.mirrorPulseCooldown = 0;
    this.hideAllSegments();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.beamGeometry.dispose();
    this.moteGeometry.dispose();
    for (const mat of this.beamMaterials) mat.dispose();
    for (const mat of this.moteMaterials) mat.dispose();
  }
}
