import * as THREE from 'three';
import { clampScalar } from '../player/types.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import type { CelebrationTier } from '../ui/celebrationBanner.ts';

export interface CelebrationFxOptions {
  /** Registers every pre-allocated canonical `tronRibbonEffect` material before `pipeline.prewarm()`. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

interface SpiralMoteSlot {
  active: boolean;
  angle0: number;
  angularVel: number;
  baseRadius: number;
  maxRadius: number;
  maxHeight: number;
  delay: number;
  life: number;
  scale: number;
  spinSpeed: number;
}

const PILLAR_HEIGHT = 58;
const PILLAR_DURATION_SEC = 1.7;
const RING_COUNT = 3;
const RING_STAGGER_SEC = 0.14;
const RING_DURATION_SEC = 1.38;
const MAX_SPARK_MOTES = 32;
const MAJOR_SPARK_MOTES = 24;
const FOUNTAIN_DURATION_SEC = 1.9;
const MAX_CELEBRATION_SEC = 1.92;
const GOLDEN_ANGLE = 2.399963229728653;

function applyRibbonUniforms(
  mat: THREE.ShaderMaterial,
  opacity: number,
  timeSec: number,
  colorHex?: number,
): void {
  const uOpacity = mat.uniforms['uOpacity'];
  if (uOpacity && typeof uOpacity.value === 'number') {
    uOpacity.value = clampScalar(opacity, 0, 1);
  }
  const uTime = mat.uniforms['uTime'];
  if (uTime && typeof uTime.value === 'number') {
    uTime.value = timeSec;
  }
  if (colorHex !== undefined) {
    const uColor = mat.uniforms['uColor'];
    if (uColor && uColor.value instanceof THREE.Color) {
      uColor.value.setHex(colorHex);
    }
  }
}

/**
 * Pooled 3D celebratory triumph FX strictly reusing the canonical `tronRibbonEffect` shader:
 * - Vertical Triumph Light Pillar (58m tapered additive cylinder pulsing white-to-accent over 1.7s)
 * - Triple Concentric Rising Holo-Rings (staggered 0.0s / 0.14s / 0.28s, rising skyward 0m -> +28m)
 * - Radiant Spiral Spark Fountain (32 faceted octahedral motes for `'grand'`, 24 for `'major'`, spiraling over 1.9s)
 * Zero new shaders, zero runtime compiles, zero per-frame allocations.
 */
export class CelebrationFx {
  readonly group = new THREE.Group();

  private readonly pillarGeom: THREE.BufferGeometry;
  private readonly ringGeom: THREE.BufferGeometry;
  private readonly moteGeom: THREE.BufferGeometry;

  private readonly pillarMat: THREE.ShaderMaterial;
  private readonly ringMats: THREE.ShaderMaterial[] = [];
  private readonly moteMat: THREE.ShaderMaterial;

  private readonly pillarMesh: THREE.Mesh;
  private readonly ringMeshes: THREE.Mesh[] = [];
  private readonly moteInstancedMesh: THREE.InstancedMesh;

  private readonly motes: SpiralMoteSlot[] = [];
  private readonly origin = new THREE.Vector3();
  private readonly dummy = new THREE.Object3D();
  private readonly accentColorObj = new THREE.Color(0x2cf6ff);
  private readonly whiteColorObj = new THREE.Color(0xffffff);
  private readonly scratchColor = new THREE.Color();

  private active = false;
  private ageSec = 0;
  private localClock = 0;
  private currentTier: CelebrationTier = 'grand';
  private activeMoteCount = 0;
  private activeRingCount = 0;

  constructor(options: CelebrationFxOptions = {}) {
    this.group.name = 'GlowCelebrationFx';

    // 1. Vertical Triumph Light Pillar (height 58m, sleek translucent additive cylinder)
    this.pillarGeom = new THREE.CylinderGeometry(0.55, 1.35, PILLAR_HEIGHT, 16, 1, true);
    this.pillarGeom.translate(0, PILLAR_HEIGHT * 0.5, 0);
    const uvAttr = this.pillarGeom.getAttribute('uv');
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        const u = uvAttr.getX(i);
        const v = uvAttr.getY(i);
        uvAttr.setXY(i, 1.0 - v, (u * 6.0) % 1.0);
      }
      uvAttr.needsUpdate = true;
    }

    this.pillarMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 2.25,
      opacity: 0.0,
      pulseSpeed: -4.2,
      tailFade: 0.48,
      additive: true,
    });
    options.onMaterialCreated?.(this.pillarMat);

    this.pillarMesh = new THREE.Mesh(this.pillarGeom, this.pillarMat);
    this.pillarMesh.name = 'CelebrationTriumphPillar';
    this.pillarMesh.frustumCulled = false;
    this.pillarMesh.visible = false;
    this.group.add(this.pillarMesh);

    // 2. Triple Concentric Rising Holo-Rings
    this.ringGeom = new THREE.RingGeometry(0.84, 1.0, 36);
    for (let i = 0; i < RING_COUNT; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 4.8,
        opacity: 0.0,
        pulseSpeed: 5.0 + i * 0.8,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      this.ringMats.push(mat);

      const ring = new THREE.Mesh(this.ringGeom, mat);
      ring.name = `CelebrationRisingRing_${i}`;
      ring.rotation.x = -Math.PI * 0.5;
      ring.frustumCulled = false;
      ring.visible = false;
      this.ringMeshes.push(ring);
      this.group.add(ring);
    }

    // 3. Radiant Spiral Spark Fountain (32 faceted octahedral motes)
    this.moteGeom = new THREE.OctahedronGeometry(0.28, 0);
    this.moteMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 4.8,
      opacity: 0.0,
      pulseSpeed: 5.8,
      additive: true,
    });
    options.onMaterialCreated?.(this.moteMat);

    this.moteInstancedMesh = new THREE.InstancedMesh(this.moteGeom, this.moteMat, MAX_SPARK_MOTES);
    this.moteInstancedMesh.name = 'CelebrationSpiralSparkFountain';
    this.moteInstancedMesh.frustumCulled = false;
    this.moteInstancedMesh.visible = false;
    this.group.add(this.moteInstancedMesh);

    for (let i = 0; i < MAX_SPARK_MOTES; i++) {
      this.motes.push({
        active: false,
        angle0: 0,
        angularVel: 0,
        baseRadius: 1.5,
        maxRadius: 12,
        maxHeight: 24,
        delay: 0,
        life: 1.5,
        scale: 1,
        spinSpeed: 4,
      });
    }
  }

  isActive(): boolean {
    return this.active;
  }

  getActiveMoteCount(): number {
    return this.activeMoteCount;
  }

  getActiveRingCount(): number {
    return this.activeRingCount;
  }

  /** Erupts the vertical light pillar, triple staggered rising holo-rings & spiral spark fountain. */
  trigger(origin: THREE.Vector3, accentHex: number, tier: CelebrationTier = 'grand'): void {
    const safeX = Number.isFinite(origin.x) ? origin.x : 0;
    const safeY = Number.isFinite(origin.y) ? origin.y : 0;
    const safeZ = Number.isFinite(origin.z) ? origin.z : 0;
    this.origin.set(safeX, safeY, safeZ);
    this.currentTier = tier;
    this.active = true;
    this.ageSec = 0;
    this.accentColorObj.setHex(accentHex);

    const isGrand = tier === 'grand';

    // Pillar starts bright white-tinted and shifts smoothly into the accent color
    this.pillarMesh.position.set(safeX, safeY - 0.5, safeZ);
    this.pillarMesh.scale.set(isGrand ? 1.0 : 0.72, 0.2, isGrand ? 1.0 : 0.72);
    this.pillarMesh.visible = true;
    applyRibbonUniforms(this.pillarMat, isGrand ? 0.42 : 0.32, this.localClock, 0xffffff);

    // Prepare triple concentric rising holo-rings
    this.activeRingCount = RING_COUNT;
    for (let i = 0; i < RING_COUNT; i++) {
      const ring = this.ringMeshes[i]!;
      const mat = this.ringMats[i]!;
      ring.position.set(safeX, safeY + 0.6, safeZ);
      ring.scale.setScalar(2.0);
      ring.visible = i === 0;
      applyRibbonUniforms(mat, i === 0 ? 0.96 : 0.0, this.localClock, accentHex);
    }

    // Configure 32 (grand) or 24 (major) spiral spark motes deterministically
    const moteQuota = isGrand ? MAX_SPARK_MOTES : MAJOR_SPARK_MOTES;
    this.activeMoteCount = moteQuota;
    applyRibbonUniforms(this.moteMat, 0.96, this.localClock, accentHex);

    for (let i = 0; i < MAX_SPARK_MOTES; i++) {
      const m = this.motes[i]!;
      if (i >= moteQuota) {
        m.active = false;
        this.parkMoteInstance(i);
        continue;
      }
      const norm = i / moteQuota;
      m.active = true;
      m.angle0 = i * GOLDEN_ANGLE;
      m.angularVel = (i % 2 === 0 ? 1 : -1) * (2.6 + (i % 5) * 0.68);
      m.baseRadius = 1.6 + (i % 4) * 0.75;
      m.maxRadius = (isGrand ? 10.5 : 7.2) + (i % 6) * (isGrand ? 1.8 : 1.15);
      m.maxHeight = (isGrand ? 16.0 : 11.0) + norm * (isGrand ? 14.0 : 8.5);
      m.delay = (i % 8) * 0.045;
      m.life = FOUNTAIN_DURATION_SEC - m.delay;
      m.scale = (isGrand ? 1.05 : 0.85) + (i % 4) * 0.22;
      m.spinSpeed = 4.2 + (i % 5) * 1.1;
    }

    this.moteInstancedMesh.visible = true;
    this.updateMotes(0);
  }

  update(dt: number, elapsedSec?: number): void {
    const safeDt = Number.isFinite(dt) ? clampScalar(dt, 0, 0.1) : 0;
    this.localClock =
      elapsedSec !== undefined && Number.isFinite(elapsedSec)
        ? elapsedSec
        : this.localClock + safeDt;

    if (!this.active) return;

    this.ageSec += safeDt;
    if (this.ageSec >= MAX_CELEBRATION_SEC) {
      this.reset();
      return;
    }

    const isGrand = this.currentTier === 'grand';

    // 1. Vertical Triumph Light Pillar (1.7s, bright white -> accent color dissolve)
    if (this.ageSec < PILLAR_DURATION_SEC) {
      const pT = clampScalar(this.ageSec / PILLAR_DURATION_SEC, 0, 1);
      const rise = clampScalar(pT / 0.14, 0, 1);
      const fade = Math.pow(1 - pT, 1.45);
      const baseW = isGrand ? 1.0 : 0.72;
      const rad = baseW * (0.85 + Math.sin(Math.min(1, pT * 1.8) * Math.PI * 0.5) * 0.32);
      const whiteMix = Math.pow(1 - pT, 2.2);
      this.scratchColor.copy(this.accentColorObj).lerp(this.whiteColorObj, whiteMix * 0.65);
      const uCol = this.pillarMat.uniforms['uColor'];
      if (uCol && uCol.value instanceof THREE.Color) {
        uCol.value.copy(this.scratchColor);
      }
      this.pillarMesh.scale.set(rad, 0.22 + rise * 0.82, rad);
      this.pillarMesh.rotation.y = this.localClock * 2.6;
      this.pillarMesh.visible = true;
      applyRibbonUniforms(this.pillarMat, (isGrand ? 0.42 : 0.32) * fade, this.localClock);
    } else {
      this.pillarMesh.visible = false;
      applyRibbonUniforms(this.pillarMat, 0, this.localClock);
    }

    // 2. Triple Concentric Rising Holo-Rings (staggered 0.0s, 0.14s, 0.28s)
    const maxRingRadius = isGrand ? 24.0 : 14.0;
    const maxRingRise = isGrand ? 28.0 : 18.0;
    let visibleRings = 0;

    for (let i = 0; i < RING_COUNT; i++) {
      const ring = this.ringMeshes[i]!;
      const mat = this.ringMats[i]!;
      const localAge = this.ageSec - i * RING_STAGGER_SEC;
      if (localAge <= 0 || localAge >= RING_DURATION_SEC) {
        ring.visible = false;
        applyRibbonUniforms(mat, 0, this.localClock);
        continue;
      }
      visibleRings++;
      const t = clampScalar(localAge / RING_DURATION_SEC, 0, 1);
      const radiusEase = 1 - Math.pow(1 - t, 2.15);
      const riseEase = 1 - Math.pow(1 - t, 1.45);
      const radius = 2.0 + (maxRingRadius - 2.0) * radiusEase;
      const height = 0.6 + maxRingRise * riseEase;
      const opacity = (isGrand ? 0.96 : 0.85) * Math.pow(1 - t, 1.35);

      ring.position.set(this.origin.x, this.origin.y + height, this.origin.z);
      ring.scale.setScalar(radius);
      ring.rotation.z = this.localClock * (1.2 + i * 0.45);
      ring.visible = true;
      applyRibbonUniforms(mat, opacity, this.localClock);
    }
    this.activeRingCount = visibleRings;

    // 3. Radiant Spiral Spark Fountain (1.9s)
    this.updateMotes(this.ageSec);
  }

  private updateMotes(age: number): void {
    const fountainFrac = clampScalar(age / FOUNTAIN_DURATION_SEC, 0, 1);
    const globalFade = Math.pow(1 - fountainFrac, 1.15);
    applyRibbonUniforms(this.moteMat, 0.96 * globalFade, this.localClock);

    let liveCount = 0;
    for (let i = 0; i < MAX_SPARK_MOTES; i++) {
      const m = this.motes[i]!;
      if (!m.active) {
        this.parkMoteInstance(i);
        continue;
      }
      const localAge = age - m.delay;
      if (localAge < 0 || localAge >= m.life) {
        this.parkMoteInstance(i);
        continue;
      }
      liveCount++;
      const t = clampScalar(localAge / Math.max(0.05, m.life), 0, 1);
      const outEase = 1 - Math.pow(1 - t, 1.85);
      const upEase = 1 - Math.pow(1 - t, 1.35);
      const angle = m.angle0 + m.angularVel * localAge;
      const radius = m.baseRadius + (m.maxRadius - m.baseRadius) * outEase;
      const px = this.origin.x + Math.cos(angle) * radius;
      const py = this.origin.y + 0.8 + m.maxHeight * upEase;
      const pz = this.origin.z + Math.sin(angle) * radius;

      const fadeScale = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 0.85);
      const s = Math.max(0.05, m.scale * fadeScale);

      this.dummy.position.set(px, py, pz);
      this.dummy.rotation.set(
        localAge * m.spinSpeed,
        angle + localAge * m.spinSpeed * 0.7,
        localAge * 2.1,
      );
      this.dummy.scale.set(s, s * 1.45, s);
      this.dummy.updateMatrix();
      this.moteInstancedMesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.activeMoteCount = liveCount;
    this.moteInstancedMesh.visible = liveCount > 0;
    this.moteInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  private parkMoteInstance(index: number): void {
    this.dummy.position.set(0, -9999, 0);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix();
    this.moteInstancedMesh.setMatrixAt(index, this.dummy.matrix);
  }

  reset(): void {
    this.active = false;
    this.ageSec = 0;
    this.activeMoteCount = 0;
    this.activeRingCount = 0;
    this.pillarMesh.visible = false;
    applyRibbonUniforms(this.pillarMat, 0, this.localClock);
    for (let i = 0; i < RING_COUNT; i++) {
      this.ringMeshes[i]!.visible = false;
      applyRibbonUniforms(this.ringMats[i]!, 0, this.localClock);
    }
    this.moteInstancedMesh.visible = false;
    applyRibbonUniforms(this.moteMat, 0, this.localClock);
  }

  dispose(): void {
    this.reset();
    this.group.removeFromParent();
    this.pillarGeom.dispose();
    this.ringGeom.dispose();
    this.moteGeom.dispose();
    this.pillarMat.dispose();
    for (const mat of this.ringMats) {
      mat.dispose();
    }
    this.moteMat.dispose();
  }
}
