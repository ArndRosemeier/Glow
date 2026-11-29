import * as THREE from 'three';
import { createRibbonEffectMaterial } from '../render/index.ts';
import { clampScalar } from '../player/types.ts';

export interface ElasticSlingshotFxOptions {
  /** Callback registering every pre-allocated tronRibbonEffect material before pipeline.prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

interface JetSpark {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
}

const ABYSS_WAVE_DURATION = 2.18;
const JET_DURATION = 1.45;
const BUMPER_RING_DURATION = 0.52;
const JET_SPARK_COUNT = 36;
const BUMPER_SPARK_COUNT = 24;

/**
 * Pre-allocated visual FX system for:
 * 1. Deforming Electromagnetic Abyss Trampoline shader wave driver + vertical Plasma Jet Column,
 *    expanding concentric shock rings & rising spark shower.
 * 2. Kinetic Elastic Repulse Bumper emerald expanding shock rings & outward spark burst.
 * Uses strictly the canonical `tronRibbonEffect` shader (0 new shaders, 0 runtime compiles).
 */
export class ElasticSlingshotFx {
  readonly group = new THREE.Group();

  private readonly jetOuterGeom: THREE.BufferGeometry;
  private readonly jetCoreGeom: THREE.BufferGeometry;
  private readonly shockRingGeom: THREE.BufferGeometry;
  private readonly sparkGeom: THREE.BufferGeometry;

  private readonly jetOuterMat: THREE.ShaderMaterial;
  private readonly jetCoreMat: THREE.ShaderMaterial;
  private readonly abyssRingMat: THREE.ShaderMaterial;
  private readonly jetSparkMat: THREE.ShaderMaterial;
  private readonly bumperRingMat: THREE.ShaderMaterial;
  private readonly bumperSparkMat: THREE.ShaderMaterial;

  private readonly jetOuterMesh: THREE.Mesh;
  private readonly jetCoreMesh: THREE.Mesh;
  private readonly abyssRings: THREE.Mesh[] = [];
  private readonly jetSparkMesh: THREE.InstancedMesh;
  private readonly bumperRingMesh: THREE.Mesh;
  private readonly bumperHaloMesh: THREE.Mesh;
  private readonly bumperSparkMesh: THREE.InstancedMesh;

  private readonly jetSparks: JetSpark[] = [];
  private readonly bumperSparks: JetSpark[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly tmpNormal = new THREE.Vector3();

  private readonly abyssCenter = new THREE.Vector3(0, -9999, 0);
  private abyssWaveAge = -1;
  private jetAge = -1;
  private bumperAge = -1;
  private bumperIntensity = 1.0;

  constructor(options: ElasticSlingshotFxOptions = {}) {
    this.group.name = 'ElasticSlingshotFx';

    // 1. Vertical Plasma Jet Column geometries (open tapered cylinders anchored at base y = 0)
    this.jetOuterGeom = new THREE.CylinderGeometry(1.9, 3.8, 112, 16, 1, true);
    this.jetOuterGeom.translate(0, 56, 0);
    this.jetCoreGeom = new THREE.CylinderGeometry(0.75, 1.85, 118, 12, 1, true);
    this.jetCoreGeom.translate(0, 59, 0);

    // Remap cylinder UVs so vUv.x runs 1.0 (base) -> 0.0 (top) for upward-streaming ribbon shader
    this.remapColumnUv(this.jetOuterGeom);
    this.remapColumnUv(this.jetCoreGeom);

    this.shockRingGeom = new THREE.RingGeometry(0.74, 1.0, 28);
    this.sparkGeom = new THREE.PlaneGeometry(0.9, 2.4);

    // Pre-allocate canonical tronRibbonEffect materials (0 new shaders)
    this.jetOuterMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x1eeaff,
      coreColor: 0xc8ffff,
      intensity: 1.95,
      opacity: 0.0,
      pulseSpeed: -4.2,
      tailFade: 0.55,
      additive: true,
    });
    this.jetCoreMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x7efaff,
      coreColor: 0xffffff,
      intensity: 2.85,
      opacity: 0.0,
      pulseSpeed: -5.5,
      tailFade: 0.38,
      additive: true,
    });
    this.abyssRingMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 4.2,
      opacity: 0.0,
      pulseSpeed: 4.0,
      additive: true,
    });
    this.jetSparkMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x66fbff,
      coreColor: 0xffffff,
      intensity: 4.4,
      opacity: 0.0,
      pulseSpeed: 5.0,
      additive: true,
    });
    this.bumperRingMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x24ff9e,
      coreColor: 0xffffff,
      intensity: 4.6,
      opacity: 0.0,
      pulseSpeed: 5.2,
      additive: true,
    });
    this.bumperSparkMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x38ffb0,
      coreColor: 0xffffff,
      intensity: 4.4,
      opacity: 0.0,
      pulseSpeed: 5.6,
      additive: true,
    });

    for (const mat of [
      this.jetOuterMat,
      this.jetCoreMat,
      this.abyssRingMat,
      this.jetSparkMat,
      this.bumperRingMat,
      this.bumperSparkMat,
    ]) {
      options.onMaterialCreated?.(mat);
    }

    this.jetOuterMesh = new THREE.Mesh(this.jetOuterGeom, this.jetOuterMat);
    this.jetOuterMesh.name = 'AbyssPlasmaJetOuter';
    this.jetOuterMesh.frustumCulled = false;
    this.jetOuterMesh.visible = false;

    this.jetCoreMesh = new THREE.Mesh(this.jetCoreGeom, this.jetCoreMat);
    this.jetCoreMesh.name = 'AbyssPlasmaJetCore';
    this.jetCoreMesh.frustumCulled = false;
    this.jetCoreMesh.visible = false;

    this.group.add(this.jetOuterMesh, this.jetCoreMesh);

    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(this.shockRingGeom, this.abyssRingMat);
      ring.name = `AbyssShockRing_${i}`;
      ring.rotation.x = -Math.PI * 0.5;
      ring.frustumCulled = false;
      ring.visible = false;
      this.abyssRings.push(ring);
      this.group.add(ring);
    }

    this.jetSparkMesh = new THREE.InstancedMesh(this.sparkGeom, this.jetSparkMat, JET_SPARK_COUNT);
    this.jetSparkMesh.name = 'AbyssPlasmaJetSparks';
    this.jetSparkMesh.frustumCulled = false;
    this.jetSparkMesh.visible = false;
    this.group.add(this.jetSparkMesh);

    this.bumperRingMesh = new THREE.Mesh(this.shockRingGeom, this.bumperRingMat);
    this.bumperRingMesh.name = 'ElasticBumperShockRing';
    this.bumperRingMesh.frustumCulled = false;
    this.bumperRingMesh.visible = false;

    this.bumperHaloMesh = new THREE.Mesh(this.shockRingGeom, this.bumperRingMat);
    this.bumperHaloMesh.name = 'ElasticBumperShockHalo';
    this.bumperHaloMesh.frustumCulled = false;
    this.bumperHaloMesh.visible = false;

    this.bumperSparkMesh = new THREE.InstancedMesh(
      this.sparkGeom,
      this.bumperSparkMat,
      BUMPER_SPARK_COUNT,
    );
    this.bumperSparkMesh.name = 'ElasticBumperSparks';
    this.bumperSparkMesh.frustumCulled = false;
    this.bumperSparkMesh.visible = false;

    this.group.add(this.bumperRingMesh, this.bumperHaloMesh, this.bumperSparkMesh);

    for (let i = 0; i < JET_SPARK_COUNT; i++) {
      this.jetSparks.push({ px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, scale: 1 });
    }
    for (let i = 0; i < BUMPER_SPARK_COUNT; i++) {
      this.bumperSparks.push({ px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, scale: 1 });
    }
  }

  private remapColumnUv(geom: THREE.BufferGeometry): void {
    const uv = geom.getAttribute('uv');
    if (!uv) return;
    for (let i = 0; i < uv.count; i++) {
      const origU = uv.getX(i);
      const origV = uv.getY(i);
      // vUv.x = 1 at bottom -> 0 at top; vUv.y = 0..1 around seam for edge highlight bands
      uv.setXY(i, 1.0 - origV, (origU * 4.0) % 1.0);
    }
    uv.needsUpdate = true;
  }

  get isAbyssWaveActive(): boolean {
    return this.abyssWaveAge >= 0 && this.abyssWaveAge < ABYSS_WAVE_DURATION;
  }

  get isAbyssJetActive(): boolean {
    return this.jetAge >= 0 && this.jetAge < JET_DURATION;
  }

  get isBumperBurstActive(): boolean {
    return this.bumperAge >= 0 && this.bumperAge < BUMPER_RING_DURATION;
  }

  /** Stage 1 (0.00s): starts the tronCircuitAbyss membrane dip & tight epicenter charge ring. */
  triggerAbyssCharge(impactPos: THREE.Vector3, abyssMaterial?: THREE.ShaderMaterial): void {
    this.abyssCenter.copy(impactPos);
    this.abyssWaveAge = 0;
    this.syncAbyssUniforms(abyssMaterial);

    const baseRing = this.abyssRings[0]!;
    baseRing.position.set(impactPos.x, impactPos.y + 1.2, impactPos.z);
    baseRing.scale.setScalar(5.5);
    baseRing.visible = true;
    this.setOpacity(this.abyssRingMat, 0.85);
  }

  /** Stage 2 (0.22s): erupts vertical Plasma Jet Column, 3 expanding shock rings & 36 rising sparks. */
  triggerAbyssJet(impactPos: THREE.Vector3, launchVel: THREE.Vector3): void {
    this.abyssCenter.copy(impactPos);
    if (this.abyssWaveAge < 0 || this.abyssWaveAge > 0.4) {
      this.abyssWaveAge = 0.22;
    }
    this.jetAge = 0;

    this.jetOuterMesh.position.set(impactPos.x, impactPos.y - 1.5, impactPos.z);
    this.jetCoreMesh.position.set(impactPos.x, impactPos.y - 1.5, impactPos.z);
    this.jetOuterMesh.visible = true;
    this.jetCoreMesh.visible = true;

    for (let i = 0; i < this.abyssRings.length; i++) {
      const ring = this.abyssRings[i]!;
      ring.position.set(impactPos.x, impactPos.y + 2.0 + i * 5.0, impactPos.z);
      ring.scale.setScalar(4.0 + i * 2.2);
      ring.visible = true;
    }

    const biasX = launchVel.x * 0.22;
    const biasZ = launchVel.z * 0.22;
    for (let i = 0; i < this.jetSparks.length; i++) {
      const sp = this.jetSparks[i]!;
      const ang = (i / this.jetSparks.length) * Math.PI * 2 + (i % 3) * 0.4;
      const rad = 2.0 + (i % 5) * 1.45;
      const outSpd = 6.0 + (i % 7) * 2.4;
      sp.px = impactPos.x + Math.cos(ang) * rad;
      sp.py = impactPos.y + 1.5 + (i % 4) * 2.5;
      sp.pz = impactPos.z + Math.sin(ang) * rad;
      sp.vx = Math.cos(ang) * outSpd + biasX;
      sp.vy = 48.0 + (i % 9) * 6.5;
      sp.vz = Math.sin(ang) * outSpd + biasZ;
      sp.age = 0;
      sp.life = 0.72 + (i % 5) * 0.14;
      sp.scale = 0.85 + (i % 4) * 0.35;
    }
    this.jetSparkMesh.visible = true;
  }

  /** Triggers vivid emerald Kinetic Elastic Bumper shock rings & outward spark burst. */
  triggerBumperBurst(position: THREE.Vector3, normal: THREE.Vector3, intensity = 1.0): void {
    this.bumperAge = 0;
    this.bumperIntensity = clampScalar(intensity, 0.5, 1.5);

    this.tmpNormal.copy(normal);
    if (this.tmpNormal.lengthSq() < 1e-6) this.tmpNormal.set(0, 0, 1);
    else this.tmpNormal.normalize();

    const originX = position.x + this.tmpNormal.x * 0.65;
    const originY = position.y + 2.1;
    const originZ = position.z + this.tmpNormal.z * 0.65;

    this.bumperRingMesh.position.set(originX, originY, originZ);
    this.bumperRingMesh.quaternion.setFromUnitVectors(this.zAxis, this.tmpNormal);
    this.bumperRingMesh.scale.setScalar(1.8);
    this.bumperRingMesh.visible = true;

    this.bumperHaloMesh.position.set(
      originX + this.tmpNormal.x * 0.9,
      originY,
      originZ + this.tmpNormal.z * 0.9,
    );
    this.bumperHaloMesh.quaternion.copy(this.bumperRingMesh.quaternion);
    this.bumperHaloMesh.scale.setScalar(1.2);
    this.bumperHaloMesh.visible = true;

    // Tangent basis perpendicular to bumper normal
    const tx = -this.tmpNormal.z;
    const tz = this.tmpNormal.x;
    for (let i = 0; i < this.bumperSparks.length; i++) {
      const sp = this.bumperSparks[i]!;
      const ang = (i / this.bumperSparks.length) * Math.PI * 2;
      const spread = 12.0 + (i % 5) * 3.8;
      const fwdSpd = 24.0 + (i % 6) * 5.2;
      sp.px = originX + tx * Math.cos(ang) * 1.4;
      sp.py = originY + Math.sin(ang) * 1.4;
      sp.pz = originZ + tz * Math.cos(ang) * 1.4;
      sp.vx = this.tmpNormal.x * fwdSpd + tx * Math.cos(ang) * spread;
      sp.vy = Math.sin(ang) * spread + 5.0;
      sp.vz = this.tmpNormal.z * fwdSpd + tz * Math.cos(ang) * spread;
      sp.age = 0;
      sp.life = 0.34 + (i % 4) * 0.08;
      sp.scale = 0.7 + (i % 3) * 0.3;
    }
    this.bumperSparkMesh.visible = true;
    this.setOpacity(this.bumperRingMat, 0.96);
    this.setOpacity(this.bumperSparkMat, 0.94);
  }

  /** Advances shader impact wave, plasma jet eruption, shock rings, and sparks cleanly. */
  update(dt: number, elapsedSec: number, abyssMaterial?: THREE.ShaderMaterial): void {
    const safeDt = clampScalar(dt, 0, 0.05);

    for (const mat of [
      this.jetOuterMat,
      this.jetCoreMat,
      this.abyssRingMat,
      this.jetSparkMat,
      this.bumperRingMat,
      this.bumperSparkMat,
    ]) {
      const uTime = mat.uniforms['uTime'];
      if (uTime && typeof uTime.value === 'number') {
        uTime.value = elapsedSec;
      }
    }

    // 1. Advance tronCircuitAbyss membrane impact wave uniform (0.0 -> 2.18s -> inactive -1.0)
    if (this.abyssWaveAge >= 0) {
      this.abyssWaveAge += safeDt;
      if (this.abyssWaveAge >= ABYSS_WAVE_DURATION) {
        this.abyssWaveAge = -1;
      }
      this.syncAbyssUniforms(abyssMaterial);
    }

    // 2. Advance Vertical Plasma Jet Column, 3 expanding shock rings & 36 vertical sparks
    if (this.jetAge >= 0) {
      this.jetAge += safeDt;
      const t = clampScalar(this.jetAge / JET_DURATION, 0, 1);
      if (t >= 1) {
        this.jetAge = -1;
        this.jetOuterMesh.visible = false;
        this.jetCoreMesh.visible = false;
        this.jetSparkMesh.visible = false;
        for (const r of this.abyssRings) r.visible = false;
        this.setOpacity(this.jetOuterMat, 0);
        this.setOpacity(this.jetCoreMat, 0);
        this.setOpacity(this.abyssRingMat, 0);
        this.setOpacity(this.jetSparkMat, 0);
      } else {
        const rise = clampScalar(t / 0.14, 0, 1);
        const fade = Math.pow(1 - t, 1.35);
        const radScale = 0.85 + Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5) * 0.85;
        this.jetOuterMesh.scale.set(radScale, 0.25 + rise * 0.95, radScale);
        this.jetOuterMesh.rotation.y = elapsedSec * 2.4;
        this.jetCoreMesh.scale.set(radScale * 0.88, 0.3 + rise * 0.92, radScale * 0.88);
        this.jetCoreMesh.rotation.y = -elapsedSec * 3.8;

        this.setOpacity(this.jetOuterMat, 0.46 * fade);
        this.setOpacity(this.jetCoreMat, 0.68 * fade);
        this.setOpacity(this.abyssRingMat, 0.85 * fade);
        this.setOpacity(this.jetSparkMat, 0.92 * fade);

        for (let i = 0; i < this.abyssRings.length; i++) {
          const ring = this.abyssRings[i]!;
          const ringT = clampScalar(t * 1.25 - i * 0.12, 0, 1);
          const radius = 3.5 + ringT * (38.0 + i * 8.0);
          ring.position.set(
            this.abyssCenter.x,
            this.abyssCenter.y + 2.5 + ringT * (26.0 + i * 18.0),
            this.abyssCenter.z,
          );
          ring.scale.setScalar(radius);
          ring.visible = ringT > 0 && ringT < 1;
        }

        this.stepInstancedSparks(this.jetSparks, this.jetSparkMesh, safeDt, 22);
      }
    }

    // 3. Advance Kinetic Elastic Bumper emerald shock rings & spark burst
    if (this.bumperAge >= 0) {
      this.bumperAge += safeDt;
      const t = clampScalar(this.bumperAge / BUMPER_RING_DURATION, 0, 1);
      if (t >= 1) {
        this.bumperAge = -1;
        this.bumperRingMesh.visible = false;
        this.bumperHaloMesh.visible = false;
        this.bumperSparkMesh.visible = false;
        this.setOpacity(this.bumperRingMat, 0);
        this.setOpacity(this.bumperSparkMat, 0);
      } else {
        const ease = 1 - Math.pow(1 - t, 2.4);
        const fade = Math.pow(1 - t, 1.45);
        this.bumperRingMesh.scale.setScalar((1.6 + ease * 13.5) * this.bumperIntensity);
        this.bumperHaloMesh.scale.setScalar((1.1 + ease * 9.8) * this.bumperIntensity);
        this.setOpacity(this.bumperRingMat, 0.95 * fade);
        this.setOpacity(this.bumperSparkMat, 0.92 * fade);
        this.stepInstancedSparks(this.bumperSparks, this.bumperSparkMesh, safeDt, 16);
      }
    }
  }

  private stepInstancedSparks(
    pool: JetSpark[],
    mesh: THREE.InstancedMesh,
    dt: number,
    gravity: number,
  ): void {
    for (let i = 0; i < pool.length; i++) {
      const sp = pool[i]!;
      sp.age += dt;
      if (sp.age >= sp.life) {
        this.dummy.position.set(0, -9999, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      sp.vy -= gravity * dt;
      sp.px += sp.vx * dt;
      sp.py += sp.vy * dt;
      sp.pz += sp.vz * dt;
      const lifeFrac = 1 - sp.age / sp.life;
      this.dummy.position.set(sp.px, sp.py, sp.pz);
      this.tmpNormal.set(sp.vx, sp.vy, sp.vz);
      if (this.tmpNormal.lengthSq() > 1e-4) {
        this.tmpNormal.normalize();
        this.dummy.quaternion.setFromUnitVectors(this.upAxis, this.tmpNormal);
      }
      const s = Math.max(0.05, sp.scale * lifeFrac);
      this.dummy.scale.set(s, s * 1.45, s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private syncAbyssUniforms(abyssMaterial?: THREE.ShaderMaterial): void {
    if (!abyssMaterial) return;
    const uCenter = abyssMaterial.uniforms['uImpactCenter'];
    if (uCenter && uCenter.value instanceof THREE.Vector3) {
      uCenter.value.copy(this.abyssCenter);
    }
    const uWave = abyssMaterial.uniforms['uImpactWave'];
    if (uWave && uWave.value instanceof THREE.Vector4) {
      uWave.value.set(this.abyssWaveAge, 5.5, 11.0, 28.0);
    }
  }

  private setOpacity(mat: THREE.ShaderMaterial, val: number): void {
    const u = mat.uniforms['uOpacity'];
    if (u && typeof u.value === 'number') {
      u.value = clampScalar(val, 0, 1);
    }
  }

  reset(abyssMaterial?: THREE.ShaderMaterial): void {
    this.abyssWaveAge = -1;
    this.jetAge = -1;
    this.bumperAge = -1;
    this.jetOuterMesh.visible = false;
    this.jetCoreMesh.visible = false;
    this.jetSparkMesh.visible = false;
    this.bumperRingMesh.visible = false;
    this.bumperHaloMesh.visible = false;
    this.bumperSparkMesh.visible = false;
    for (const r of this.abyssRings) r.visible = false;
    this.syncAbyssUniforms(abyssMaterial);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.jetOuterGeom.dispose();
    this.jetCoreGeom.dispose();
    this.shockRingGeom.dispose();
    this.sparkGeom.dispose();
    this.jetOuterMat.dispose();
    this.jetCoreMat.dispose();
    this.abyssRingMat.dispose();
    this.jetSparkMat.dispose();
    this.bumperRingMat.dispose();
    this.bumperSparkMat.dispose();
  }
}
