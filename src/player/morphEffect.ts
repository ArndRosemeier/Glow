import * as THREE from 'three';
import { createRibbonEffectMaterial } from '../render/index.ts';
import { clampScalar } from './types.ts';

export interface MorphFlashEffectOptions {
  /** Callback registering newly created tronRibbonEffect materials before pipeline.prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

const MORPH_DURATION_SEC = 0.42;
const MORPH_MIN_SCALE = 0.6;
const MORPH_MAX_SCALE = 5.4;

/**
 * Pre-allocated expanding faceted octahedral prism shell + equatorial energy ring
 * rendered strictly with the canonical `tronRibbonEffect` shader (0 runtime compiles).
 */
export class MorphFlashEffect {
  readonly group = new THREE.Group();

  private readonly shellGeometry: THREE.BufferGeometry;
  private readonly ringGeometry: THREE.BufferGeometry;
  private readonly shellMaterial: THREE.ShaderMaterial;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly shellMesh: THREE.Mesh;
  private readonly ringMesh: THREE.Mesh;

  private active = false;
  private age = 0;

  constructor(options: MorphFlashEffectOptions = {}) {
    this.group.name = 'MorphFlashEffect';
    this.group.visible = false;

    this.shellGeometry = new THREE.OctahedronGeometry(1.0, 0);
    this.ringGeometry = new THREE.RingGeometry(0.86, 1.16, 20);
    this.ringGeometry.rotateX(-Math.PI * 0.5);

    this.shellMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.4,
      opacity: 0.0,
      pulseSpeed: 4.2,
      additive: true,
    });
    options.onMaterialCreated?.(this.shellMaterial);

    this.ringMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 4.0,
      opacity: 0.0,
      pulseSpeed: 5.0,
      additive: true,
    });
    options.onMaterialCreated?.(this.ringMaterial);

    this.shellMesh = new THREE.Mesh(this.shellGeometry, this.shellMaterial);
    this.shellMesh.name = 'MorphOctahedronShell';
    this.shellMesh.frustumCulled = false;

    this.ringMesh = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    this.ringMesh.name = 'MorphEquatorialRing';
    this.ringMesh.frustumCulled = false;

    this.group.add(this.shellMesh, this.ringMesh);
  }

  get isActive(): boolean {
    return this.active;
  }

  get currentScale(): number {
    return this.shellMesh.scale.x;
  }

  /** Triggers an expanding morph flash centered around `position` tinted with `accentHex`. */
  trigger(position: THREE.Vector3, accentHex = 0x2cf6ff): void {
    this.active = true;
    this.age = 0;

    this.group.position.set(position.x, position.y + 1.2, position.z);
    this.group.visible = true;

    this.shellMesh.scale.setScalar(MORPH_MIN_SCALE);
    this.shellMesh.rotation.set(0, 0, 0);
    this.ringMesh.scale.setScalar(MORPH_MIN_SCALE * 1.15);
    this.ringMesh.rotation.set(0, 0, 0);

    const sColor = this.shellMaterial.uniforms['uColor'];
    if (sColor && sColor.value instanceof THREE.Color) {
      sColor.value.setHex(accentHex);
    }
    const rColor = this.ringMaterial.uniforms['uColor'];
    if (rColor && rColor.value instanceof THREE.Color) {
      rColor.value.setHex(accentHex);
    }
    if (this.shellMaterial.uniforms['uOpacity']) {
      this.shellMaterial.uniforms['uOpacity'].value = 0.88;
    }
    if (this.ringMaterial.uniforms['uOpacity']) {
      this.ringMaterial.uniforms['uOpacity'].value = 0.96;
    }
  }

  /** Advances expansion (`0.6 -> 5.4` over `0.42s`), counter-spin, and clean alpha fade-out. */
  update(dt: number, elapsedSec?: number): void {
    if (!this.active) return;

    const safeDt = clampScalar(dt, 0, 0.05);
    this.age += safeDt;
    const t = clampScalar(this.age / MORPH_DURATION_SEC, 0, 1);

    const easeOut = 1 - Math.pow(1 - t, 2.2);
    const scale = MORPH_MIN_SCALE + (MORPH_MAX_SCALE - MORPH_MIN_SCALE) * easeOut;

    this.shellMesh.scale.setScalar(scale);
    this.shellMesh.rotation.y += safeDt * 6.5;
    this.shellMesh.rotation.x += safeDt * 3.2;

    this.ringMesh.scale.setScalar(scale * 1.12);
    this.ringMesh.rotation.y -= safeDt * 8.4;

    const shellAlpha = Math.pow(1 - t, 1.55) * 0.88;
    const ringAlpha = Math.pow(1 - t, 1.35) * 0.96;

    if (elapsedSec !== undefined) {
      if (this.shellMaterial.uniforms['uTime']) this.shellMaterial.uniforms['uTime'].value = elapsedSec;
      if (this.ringMaterial.uniforms['uTime']) this.ringMaterial.uniforms['uTime'].value = elapsedSec;
    }
    if (this.shellMaterial.uniforms['uOpacity']) {
      this.shellMaterial.uniforms['uOpacity'].value = shellAlpha;
    }
    if (this.ringMaterial.uniforms['uOpacity']) {
      this.ringMaterial.uniforms['uOpacity'].value = ringAlpha;
    }

    if (t >= 1) {
      this.reset();
    }
  }

  reset(): void {
    this.active = false;
    this.age = 0;
    this.group.visible = false;
    if (this.shellMaterial.uniforms['uOpacity']) {
      this.shellMaterial.uniforms['uOpacity'].value = 0;
    }
    if (this.ringMaterial.uniforms['uOpacity']) {
      this.ringMaterial.uniforms['uOpacity'].value = 0;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.shellGeometry.dispose();
    this.ringGeometry.dispose();
    this.shellMaterial.dispose();
    this.ringMaterial.dispose();
  }
}
