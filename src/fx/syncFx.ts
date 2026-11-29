import * as THREE from 'three';
import { createUnitBeamGeometry, orientUnitBeamMesh } from '../actors/actorGeometry.ts';
import { clampScalar } from '../player/types.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';

export type SyncRingKind = 'handshake' | 'overcharge' | 'gate_sync' | 'signal_complete';

export interface SyncFxOptions {
  /** Registers every pre-allocated canonical `tronRibbonEffect` material before `pipeline.prewarm()`. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

interface PooledSyncRing {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  startRadius: number;
  endRadius: number;
  baseOpacity: number;
  riseSpeed: number;
}

const SYNC_RING_POOL_SIZE = 6;

function setRibbonColor(mat: THREE.ShaderMaterial, colorHex: number): void {
  const u = mat.uniforms['uColor'];
  if (u && u.value instanceof THREE.Color) {
    u.value.setHex(colorHex);
  }
}

function setRibbonOpacity(mat: THREE.ShaderMaterial, opacity: number): void {
  const u = mat.uniforms['uOpacity'];
  if (u && typeof u.value === 'number') {
    u.value = clampScalar(opacity, 0, 1);
  }
}

/**
 * Pooled Tron `[E]` Sync & Signal visual effects:
 * - Expanding crystalline horizontal pulse rings (Handshake Ping, Builder Overcharge, Signal Complete)
 * - Vertical cyan-gold Relay Gate Sync column beam
 * Strictly reuses canonical `tronRibbonEffect` materials pre-allocated before `pipeline.prewarm()`.
 */
export class SyncRingFx {
  readonly group = new THREE.Group();

  private readonly ringGeom: THREE.BufferGeometry;
  private readonly beamGeom: THREE.BufferGeometry;
  private readonly rings: PooledSyncRing[] = [];
  private readonly gateBeamMat: THREE.ShaderMaterial;
  private readonly gateBeamMesh: THREE.Mesh;
  private gateBeamAge = -1;
  private gateBeamDuration = 1.15;

  constructor(options: SyncFxOptions = {}) {
    this.group.name = 'GlowSyncRingFx';

    this.ringGeom = new THREE.RingGeometry(0.76, 1.0, 32);
    this.beamGeom = new THREE.CylinderGeometry(1.15, 2.4, 38, 16, 1, true);
    this.beamGeom.translate(0, 19, 0);

    for (let i = 0; i < SYNC_RING_POOL_SIZE; i++) {
      const material = createRibbonEffectMaterial({
        mode: 'mote',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 4.3,
        opacity: 0.0,
        pulseSpeed: 4.8,
        additive: true,
      });
      options.onMaterialCreated?.(material);

      const mesh = new THREE.Mesh(this.ringGeom, material);
      mesh.name = `SyncPulseRing_${i}`;
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);

      this.rings.push({
        mesh,
        material,
        active: false,
        age: 0,
        duration: 1.0,
        startRadius: 1.8,
        endRadius: 24,
        baseOpacity: 0.92,
        riseSpeed: 0,
      });
    }

    this.gateBeamMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.1,
      opacity: 0.0,
      pulseSpeed: -4.6,
      tailFade: 0.42,
      additive: true,
    });
    options.onMaterialCreated?.(this.gateBeamMat);

    this.gateBeamMesh = new THREE.Mesh(this.beamGeom, this.gateBeamMat);
    this.gateBeamMesh.name = 'RelayGateSyncBeam';
    this.gateBeamMesh.visible = false;
    this.gateBeamMesh.frustumCulled = false;
    this.group.add(this.gateBeamMesh);
  }

  get activeCount(): number {
    let n = this.gateBeamAge >= 0 ? 1 : 0;
    for (const r of this.rings) {
      if (r.active) n++;
    }
    return n;
  }

  private allocateRing(): PooledSyncRing {
    const free = this.rings.find((r) => !r.active);
    if (free) return free;
    let oldest = this.rings[0]!;
    for (const r of this.rings) {
      if (r.age > oldest.age) oldest = r;
    }
    return oldest;
  }

  private spawnRing(
    pos: THREE.Vector3,
    yOffset: number,
    colorHex: number,
    startRadius: number,
    endRadius: number,
    duration: number,
    riseSpeed: number,
    baseOpacity = 0.94,
  ): void {
    const slot = this.allocateRing();
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.startRadius = startRadius;
    slot.endRadius = endRadius;
    slot.baseOpacity = baseOpacity;
    slot.riseSpeed = riseSpeed;

    setRibbonColor(slot.material, colorHex);
    setRibbonOpacity(slot.material, baseOpacity);
    slot.mesh.position.set(pos.x, pos.y + yOffset, pos.z);
    slot.mesh.scale.setScalar(startRadius);
    slot.mesh.visible = true;
  }

  /** Triggers expanding Tron crystalline sync ring(s) and/or vertical Relay Gate sync column. */
  trigger(position: THREE.Vector3, kind: SyncRingKind, colorHex?: number): void {
    if (kind === 'handshake') {
      const col = colorHex ?? 0x2cf6ff;
      this.spawnRing(position, 0.8, col, 1.8, 34.0, 1.15, 0.5, 0.95);
      this.spawnRing(position, 1.4, 0x9cfcff, 1.2, 22.0, 0.85, 1.2, 0.82);
      return;
    }

    if (kind === 'overcharge') {
      const col = colorHex ?? 0xffbe2e;
      this.spawnRing(position, 0.0, 0xffbe2e, 1.6, 20.0, 1.0, 2.2, 0.96);
      this.spawnRing(position, -1.2, col, 2.2, 26.0, 1.15, -1.6, 0.88);
      return;
    }

    if (kind === 'gate_sync') {
      const col = colorHex ?? 0x2cf6ff;
      this.spawnRing(position, 1.0, col, 2.4, 24.0, 1.15, 1.8, 0.95);
      this.spawnRing(position, 4.2, 0x7efaff, 1.8, 16.5, 0.9, 5.5, 0.84);
      setRibbonColor(this.gateBeamMat, col);
      setRibbonOpacity(this.gateBeamMat, 0.72);
      this.gateBeamMesh.position.set(position.x, position.y, position.z);
      this.gateBeamMesh.scale.set(1.0, 0.25, 1.0);
      this.gateBeamMesh.visible = true;
      this.gateBeamAge = 0;
      this.gateBeamDuration = 1.18;
      return;
    }

    // signal_complete: dual gold + cyan celebration halos
    const col = colorHex ?? 0xffbe2e;
    this.spawnRing(position, 1.2, 0xffbe2e, 2.0, 32.0, 1.25, 3.2, 0.96);
    this.spawnRing(position, 2.2, col, 1.4, 24.0, 1.05, 5.4, 0.88);
  }

  update(dt: number, elapsedSec: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);

    for (const slot of this.rings) {
      const uTime = slot.material.uniforms['uTime'];
      if (uTime && typeof uTime.value === 'number') {
        uTime.value = elapsedSec;
      }
      if (!slot.active) continue;
      slot.age += safeDt;
      const t = slot.age / slot.duration;
      if (t >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
        setRibbonOpacity(slot.material, 0);
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 2.3);
      const radius = slot.startRadius + (slot.endRadius - slot.startRadius) * ease;
      slot.mesh.scale.setScalar(radius);
      slot.mesh.position.y += slot.riseSpeed * safeDt;
      setRibbonOpacity(slot.material, slot.baseOpacity * Math.pow(1 - t, 1.45));
    }

    const beamTime = this.gateBeamMat.uniforms['uTime'];
    if (beamTime && typeof beamTime.value === 'number') {
      beamTime.value = elapsedSec;
    }
    if (this.gateBeamAge >= 0) {
      this.gateBeamAge += safeDt;
      const t = this.gateBeamAge / this.gateBeamDuration;
      if (t >= 1) {
        this.gateBeamAge = -1;
        this.gateBeamMesh.visible = false;
        setRibbonOpacity(this.gateBeamMat, 0);
      } else {
        const rise = clampScalar(t / 0.16, 0, 1);
        const fade = Math.pow(1 - t, 1.4);
        const width = 0.85 + Math.sin(t * Math.PI) * 0.55;
        this.gateBeamMesh.scale.set(width, 0.25 + rise * 0.85, width);
        this.gateBeamMesh.rotation.y = elapsedSec * 2.8;
        setRibbonOpacity(this.gateBeamMat, 0.72 * fade);
      }
    }
  }

  reset(): void {
    for (const slot of this.rings) {
      slot.active = false;
      slot.age = 0;
      slot.mesh.visible = false;
      setRibbonOpacity(slot.material, 0);
    }
    this.gateBeamAge = -1;
    this.gateBeamMesh.visible = false;
    setRibbonOpacity(this.gateBeamMat, 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.ringGeom.dispose();
    this.beamGeom.dispose();
    for (const slot of this.rings) {
      slot.material.dispose();
    }
    this.gateBeamMat.dispose();
  }
}

/**
 * Pooled luminous trailing cyan-gold Data Courier packet orbiting behind the player vehicle
 * whenever a `data_courier` Faction Signal is active.
 * Strictly reuses canonical `tronRibbonEffect` materials tracked before `pipeline.prewarm()`.
 */
export class CourierPacketFx {
  readonly group = new THREE.Group();

  private readonly coreGeom: THREE.BufferGeometry;
  private readonly haloGeom: THREE.BufferGeometry;
  private readonly tetherGeom: THREE.BufferGeometry;

  private readonly coreMat: THREE.ShaderMaterial;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly tetherMat: THREE.ShaderMaterial;

  private readonly coreMesh: THREE.Mesh;
  private readonly haloMesh: THREE.Mesh;
  private readonly tetherMesh: THREE.Mesh;

  private readonly currentPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private readonly anchorPos = new THREE.Vector3();
  private initialized = false;
  private _visible = false;

  constructor(options: SyncFxOptions = {}) {
    this.group.name = 'GlowCourierPacketFx';

    this.coreGeom = new THREE.OctahedronGeometry(0.36, 0);
    this.haloGeom = new THREE.RingGeometry(0.54, 0.68, 24);
    this.tetherGeom = createUnitBeamGeometry(1.0);

    this.coreMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0xffd24a,
      coreColor: 0xffffff,
      intensity: 2.9,
      opacity: 0.92,
      pulseSpeed: 5.5,
      additive: true,
    });
    this.haloMat = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 2.5,
      opacity: 0.82,
      pulseSpeed: 3.6,
      additive: true,
    });
    this.tetherMat = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x2cf6ff,
      coreColor: 0xffe48a,
      intensity: 2.1,
      opacity: 0.62,
      pulseSpeed: 6.2,
      tailFade: 0.35,
      additive: true,
    });

    options.onMaterialCreated?.(this.coreMat);
    options.onMaterialCreated?.(this.haloMat);
    options.onMaterialCreated?.(this.tetherMat);

    this.coreMesh = new THREE.Mesh(this.coreGeom, this.coreMat);
    this.coreMesh.name = 'CourierPacketCore';
    this.coreMesh.frustumCulled = false;

    this.haloMesh = new THREE.Mesh(this.haloGeom, this.haloMat);
    this.haloMesh.name = 'CourierPacketHalo';
    this.haloMesh.frustumCulled = false;

    this.tetherMesh = new THREE.Mesh(this.tetherGeom, this.tetherMat);
    this.tetherMesh.name = 'CourierPacketTether';
    this.tetherMesh.frustumCulled = false;

    this.group.add(this.coreMesh, this.haloMesh, this.tetherMesh);
    this.group.visible = false;
  }

  get isVisible(): boolean {
    return this._visible;
  }

  update(
    dt: number,
    elapsedSec: number,
    active: boolean,
    playerPos: THREE.Vector3,
    playerYaw: number,
    urgencyRatio = 0,
  ): void {
    this._visible = active;
    this.group.visible = active;
    if (!active) {
      this.initialized = false;
      return;
    }

    const safeDt = clampScalar(dt, 0, 0.05);
    for (const mat of [this.coreMat, this.haloMat, this.tetherMat]) {
      const uTime = mat.uniforms['uTime'];
      if (uTime && typeof uTime.value === 'number') {
        uTime.value = elapsedSec;
      }
    }

    // Smoothly orbit at the upper-right companion shoulder (clear of the 3P chase camera lens)
    const backX = Math.sin(playerYaw);
    const backZ = Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const orbit = elapsedSec * 2.4;
    const lateral = 2.05 + Math.sin(orbit) * 0.38;
    const bob = Math.cos(orbit * 1.4) * 0.25;

    this.targetPos.set(
      playerPos.x + backX * 1.35 + rightX * lateral,
      playerPos.y + 2.05 + bob,
      playerPos.z + backZ * 1.35 + rightZ * lateral,
    );

    if (!this.initialized || this.currentPos.distanceToSquared(this.targetPos) > 900) {
      this.currentPos.copy(this.targetPos);
      this.initialized = true;
    } else {
      const follow = 1 - Math.exp(-safeDt * 12);
      this.currentPos.lerp(this.targetPos, follow);
    }

    const pulse = 1.0 + Math.sin(elapsedSec * (6 + urgencyRatio * 10)) * 0.12;
    this.coreMesh.position.copy(this.currentPos);
    this.coreMesh.rotation.set(elapsedSec * 1.8, elapsedSec * 2.9, elapsedSec * 0.9);
    this.coreMesh.scale.setScalar(pulse);

    this.haloMesh.position.copy(this.currentPos);
    this.haloMesh.rotation.set(Math.PI * 0.5 + Math.sin(elapsedSec * 2.2) * 0.35, elapsedSec * 2.4, 0);
    this.haloMesh.scale.setScalar(1.0 + Math.sin(elapsedSec * 5.0) * 0.1);

    this.anchorPos.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
    orientUnitBeamMesh(this.tetherMesh, this.anchorPos, this.currentPos, 0.12, 0.2);

    if (urgencyRatio > 0.72) {
      setRibbonColor(this.coreMat, 0xff5a36);
    } else {
      setRibbonColor(this.coreMat, 0xffd24a);
    }
  }

  reset(): void {
    this._visible = false;
    this.initialized = false;
    this.group.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.coreGeom.dispose();
    this.haloGeom.dispose();
    this.tetherGeom.dispose();
    this.coreMat.dispose();
    this.haloMat.dispose();
    this.tetherMat.dispose();
  }
}
