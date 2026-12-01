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

interface RibbonGeoBuffers {
  positions: number[];
  uvs: number[];
  indices: number[];
}

const PILLAR_HEIGHT = 58;
const HEX_SIDES = 6;
const HEX_CAGE_RADIUS = 2.35;
const PILLAR_DURATION_SEC = 1.7;
const RING_COUNT = 3;
const RING_STAGGER_SEC = 0.14;
const RING_DURATION_SEC = 1.38;
const MAX_SPARK_MOTES = 32;
const MAJOR_SPARK_MOTES = 24;
const FOUNTAIN_DURATION_SEC = 1.9;
const MAX_CELEBRATION_SEC = 1.92;
const GOLDEN_ANGLE = 2.399963229728653;

/** Appends one UV-mapped laser blade quad (u: 0..1 along beam, v: 0..1 across width). */
function pushRibbonQuad(
  buf: RibbonGeoBuffers,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sx: number,
  sy: number,
  sz: number,
  halfWidthA: number,
  halfWidthB: number,
): void {
  const base = buf.positions.length / 3;
  buf.positions.push(
    ax - sx * halfWidthA,
    ay - sy * halfWidthA,
    az - sz * halfWidthA,
    ax + sx * halfWidthA,
    ay + sy * halfWidthA,
    az + sz * halfWidthA,
    bx + sx * halfWidthB,
    by + sy * halfWidthB,
    bz + sz * halfWidthB,
    bx - sx * halfWidthB,
    by - sy * halfWidthB,
    bz - sz * halfWidthB,
  );
  buf.uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** Appends a crossed twin-blade vector laser strut between A and B so it stays sharp at every angle. */
function pushCrossedVectorStrut(
  buf: RibbonGeoBuffers,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  halfWidthA: number,
  halfWidthB: number = halfWidthA,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;

  const invLen = 1 / len;
  const dirX = dx * invLen;
  const dirY = dy * invLen;
  const dirZ = dz * invLen;

  // Choose an orthogonal reference axis safely away from colinearity
  const refX = Math.abs(dirY) < 0.92 ? 0 : 1;
  const refY = Math.abs(dirY) < 0.92 ? 1 : 0;
  const refZ = 0;

  let ux = dirY * refZ - dirZ * refY;
  let uy = dirZ * refX - dirX * refZ;
  let uz = dirX * refY - dirY * refX;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  const vx = dirY * uz - dirZ * uy;
  const vy = dirZ * ux - dirX * uz;
  const vz = dirX * uy - dirY * ux;

  pushRibbonQuad(buf, ax, ay, az, bx, by, bz, ux, uy, uz, halfWidthA, halfWidthB);
  pushRibbonQuad(buf, ax, ay, az, bx, by, bz, vx, vy, vz, halfWidthA, halfWidthB);
}

type AddVectorStrutFn = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  halfWidthA: number,
  halfWidthB?: number,
) => void;

function createVectorRibbonGeometry(populate: (addStrut: AddVectorStrutFn) => void): THREE.BufferGeometry {
  const buf: RibbonGeoBuffers = { positions: [], uvs: [], indices: [] };
  populate((ax, ay, az, bx, by, bz, halfWidthA, halfWidthB = halfWidthA) => {
    pushCrossedVectorStrut(buf, ax, ay, az, bx, by, bz, halfWidthA, halfWidthB);
  });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds the razor-sharp segmented holographic hexagonal wireframe prism lattice:
 * - 6 segmented vertical laser struts on a 2.35m hexagonal prism perimeter
 * - 5 tiered hexagonal wireframe cross-brace rings locking the prism cage together
 * - Tight slender luminous central core spire (0.21m tapering to 0.05m over 58m)
 */
function buildHexLatticePrismGeometry(): THREE.BufferGeometry {
  return createVectorRibbonGeometry((addStrut) => {
    const hexVerts: Array<readonly [number, number]> = [];
    for (let k = 0; k < HEX_SIDES; k++) {
      const a = (k / HEX_SIDES) * Math.PI * 2;
      hexVerts.push([Math.cos(a) * HEX_CAGE_RADIUS, Math.sin(a) * HEX_CAGE_RADIUS]);
    }

    // 1. Six crisp segmented vertical vector struts (4 stacked holographic beam tiers)
    const verticalTiers: ReadonlyArray<readonly [number, number, number, number]> = [
      [0.2, 13.6, 0.12, 0.105],
      [14.3, 27.6, 0.105, 0.092],
      [28.3, 42.6, 0.092, 0.078],
      [43.3, PILLAR_HEIGHT, 0.078, 0.055],
    ];
    for (let k = 0; k < HEX_SIDES; k++) {
      const [vx, vz] = hexVerts[k]!;
      for (const [y0, y1, w0, w1] of verticalTiers) {
        const topTaper = 1.0 - (y1 / PILLAR_HEIGHT) * 0.18;
        const botTaper = 1.0 - (y0 / PILLAR_HEIGHT) * 0.18;
        addStrut(vx * botTaper, y0, vz * botTaper, vx * topTaper, y1, vz * topTaper, w0, w1);
      }
    }

    // 2. Segmented horizontal hexagonal wireframe cross-braces locking the 6 struts into a prism lattice
    const braceHeights: readonly number[] = [4.6, 13.95, 27.95, 42.95, 54.0];
    for (const by of braceHeights) {
      const taper = 1.0 - (by / PILLAR_HEIGHT) * 0.18;
      const hw = 0.085 - (by / PILLAR_HEIGHT) * 0.025;
      for (let k = 0; k < HEX_SIDES; k++) {
        const [ax, az] = hexVerts[k]!;
        const [bx, bz] = hexVerts[(k + 1) % HEX_SIDES]!;
        addStrut(ax * taper, by, az * taper, bx * taper, by, bz * taper, hw);
      }
    }

    // 3. Tight slender luminous core spire along the center axis (zero foggy cylinder wash)
    addStrut(0, 0.35, 0, 0, PILLAR_HEIGHT, 0, 0.21, 0.05);
    addStrut(0, 0.8, 0, 0, PILLAR_HEIGHT * 0.62, 0, 0.11, 0.04);
  });
}

/**
 * Builds a crisp double-rimmed hexagonal wireframe energy ring (unit radius in XZ plane)
 * with outer hex beams, recessed inner hex beams, and 6 radial corner vertex ticks.
 */
function buildHexWireframeRingGeometry(): THREE.BufferGeometry {
  return createVectorRibbonGeometry((addStrut) => {
    const outerR = 1.0;
    const innerR = 0.86;
    const tickOuterR = 1.07;

    for (let k = 0; k < HEX_SIDES; k++) {
      const a0 = (k / HEX_SIDES) * Math.PI * 2;
      const a1 = ((k + 1) / HEX_SIDES) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      addStrut(c0 * outerR, 0, s0 * outerR, c1 * outerR, 0, s1 * outerR, 0.048);
      addStrut(c0 * innerR, 0, s0 * innerR, c1 * innerR, 0, s1 * innerR, 0.032);
      addStrut(c0 * innerR, 0, s0 * innerR, c0 * tickOuterR, 0, s0 * tickOuterR, 0.036, 0.026);
    }
  });
}

/**
 * Builds an elongated razor-sharp Tron vector diamond shard (crossed vertical blades)
 * for the spiraling celebratory shard fountain.
 */
function buildVectorShardGeometry(): THREE.BufferGeometry {
  return createVectorRibbonGeometry((addStrut) => {
    addStrut(0, -0.46, 0, 0, 0.06, 0, 0.02, 0.15);
    addStrut(0, 0.06, 0, 0, 0.54, 0, 0.15, 0.015);
  });
}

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
 * - Segmented Holographic Hexagonal Wireframe Prism Lattice (6 crisp vertical vector struts,
 *   tiered hex cross-braces & tight slender luminous core spire rising 58m over 1.7s)
 * - Triple Ascending Rotated Hexagonal Wireframe Energy Rings (staggered 0.0s / 0.14s / 0.28s)
 * - Spiraling Vector Shard Fountain (32 diamond vector shards for `'grand'`, 24 for `'major'`)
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

    // 1. Segmented Holographic Hexagonal Wireframe Prism Lattice + Slender Luminous Core Spire
    this.pillarGeom = buildHexLatticePrismGeometry();
    this.pillarMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.1,
      opacity: 0.0,
      pulseSpeed: -2.4,
      tailFade: 0.65,
      additive: true,
    });
    options.onMaterialCreated?.(this.pillarMat);

    this.pillarMesh = new THREE.Mesh(this.pillarGeom, this.pillarMat);
    this.pillarMesh.name = 'CelebrationHexPrismLattice';
    this.pillarMesh.frustumCulled = false;
    this.pillarMesh.visible = false;
    this.group.add(this.pillarMesh);

    // 2. Triple Ascending Rotated Hexagonal Wireframe Energy Rings
    this.ringGeom = buildHexWireframeRingGeometry();
    for (let i = 0; i < RING_COUNT; i++) {
      const mat = createRibbonEffectMaterial({
        mode: 'bolt',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 3.6,
        opacity: 0.0,
        pulseSpeed: 2.2 + i * 0.55,
        additive: true,
      });
      options.onMaterialCreated?.(mat);
      this.ringMats.push(mat);

      const ring = new THREE.Mesh(this.ringGeom, mat);
      ring.name = `CelebrationHexRing_${i}`;
      ring.frustumCulled = false;
      ring.visible = false;
      this.ringMeshes.push(ring);
      this.group.add(ring);
    }

    // 3. Spiraling Vector Shard Fountain (32 razor-faceted diamond vector shards)
    this.moteGeom = buildVectorShardGeometry();
    this.moteMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0x2cf6ff,
      coreColor: 0xffffff,
      intensity: 3.4,
      opacity: 0.0,
      pulseSpeed: 3.2,
      additive: true,
    });
    options.onMaterialCreated?.(this.moteMat);

    this.moteInstancedMesh = new THREE.InstancedMesh(this.moteGeom, this.moteMat, MAX_SPARK_MOTES);
    this.moteInstancedMesh.name = 'CelebrationSpiralVectorShards';
    this.moteInstancedMesh.frustumCulled = false;
    this.moteInstancedMesh.visible = false;
    this.group.add(this.moteInstancedMesh);

    for (let i = 0; i < MAX_SPARK_MOTES; i++) {
      this.motes.push({
        active: false,
        angle0: 0,
        angularVel: 0,
        baseRadius: 1.8,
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

  /** Erupts the hexagonal wireframe prism lattice, 3 rotated hex energy rings & spiraling vector shards. */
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

    // Hexagonal wireframe prism lattice snaps into crisp luminous neon framing the player
    this.pillarMesh.position.set(safeX, safeY - 0.35, safeZ);
    this.pillarMesh.scale.set(isGrand ? 1.0 : 0.78, 0.25, isGrand ? 1.0 : 0.78);
    this.pillarMesh.visible = true;
    applyRibbonUniforms(this.pillarMat, isGrand ? 0.92 : 0.78, this.localClock, accentHex);

    // Prepare 3 ascending rotated hexagonal wireframe energy rings
    this.activeRingCount = RING_COUNT;
    for (let i = 0; i < RING_COUNT; i++) {
      const ring = this.ringMeshes[i]!;
      const mat = this.ringMats[i]!;
      ring.position.set(safeX, safeY + 0.8, safeZ);
      ring.scale.setScalar(HEX_CAGE_RADIUS);
      ring.rotation.set(0, (i * Math.PI) / 6, 0);
      ring.visible = i === 0;
      applyRibbonUniforms(mat, i === 0 ? 0.96 : 0.0, this.localClock, accentHex);
    }

    // Configure 32 (grand) or 24 (major) spiraling vector shards deterministically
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
      m.baseRadius = 2.1 + (i % 4) * 0.65;
      m.maxRadius = (isGrand ? 10.5 : 7.2) + (i % 6) * (isGrand ? 1.8 : 1.15);
      m.maxHeight = (isGrand ? 16.0 : 11.0) + norm * (isGrand ? 14.0 : 8.5);
      m.delay = (i % 8) * 0.045;
      m.life = FOUNTAIN_DURATION_SEC - m.delay;
      m.scale = (isGrand ? 1.12 : 0.88) + (i % 4) * 0.24;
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

    // 1. Segmented Hexagonal Wireframe Prism Lattice (1.7s, crisp electric neon surge & dissolve)
    if (this.ageSec < PILLAR_DURATION_SEC) {
      const pT = clampScalar(this.ageSec / PILLAR_DURATION_SEC, 0, 1);
      const rise = clampScalar(pT / 0.12, 0, 1);
      const fade = Math.pow(1 - pT, 1.35);
      const baseW = isGrand ? 1.0 : 0.78;
      const rad = baseW * (0.94 + Math.sin(Math.min(1, pT * 1.6) * Math.PI * 0.5) * 0.16);
      const whiteMix = Math.pow(1 - pT, 2.8);
      this.scratchColor.copy(this.accentColorObj).lerp(this.whiteColorObj, whiteMix * 0.34);
      const uCol = this.pillarMat.uniforms['uColor'];
      if (uCol && uCol.value instanceof THREE.Color) {
        uCol.value.copy(this.scratchColor);
      }
      this.pillarMesh.scale.set(rad, 0.25 + rise * 0.75, rad);
      this.pillarMesh.rotation.y = this.localClock * 0.75;
      this.pillarMesh.visible = true;
      applyRibbonUniforms(this.pillarMat, (isGrand ? 0.92 : 0.78) * fade, this.localClock);
    } else {
      this.pillarMesh.visible = false;
      applyRibbonUniforms(this.pillarMat, 0, this.localClock);
    }

    // 2. Triple Ascending Rotated Hexagonal Wireframe Energy Rings (staggered 0.0s, 0.14s, 0.28s)
    const maxRingRadius = isGrand ? 21.0 : 13.5;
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
      const radiusEase = 1 - Math.pow(1 - t, 2.1);
      const riseEase = 1 - Math.pow(1 - t, 1.4);
      const radius = HEX_CAGE_RADIUS + (maxRingRadius - HEX_CAGE_RADIUS) * radiusEase;
      const height = 0.8 + maxRingRise * riseEase;
      const opacity = (isGrand ? 0.96 : 0.85) * Math.pow(1 - t, 1.3);
      const spinDir = i % 2 === 0 ? 1 : -1;

      ring.position.set(this.origin.x, this.origin.y + height, this.origin.z);
      ring.scale.setScalar(radius);
      ring.rotation.set(0, (i * Math.PI) / 6 + spinDir * this.localClock * (1.1 + i * 0.35), 0);
      ring.visible = true;
      applyRibbonUniforms(mat, opacity, this.localClock);
    }
    this.activeRingCount = visibleRings;

    // 3. Spiraling Vector Shard Fountain (1.9s)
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
        0.22 * Math.sin(localAge * m.spinSpeed),
        angle + localAge * m.spinSpeed * 0.65,
        0.18 * Math.cos(localAge * 2.1),
      );
      this.dummy.scale.set(s, s * 1.65, s);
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
