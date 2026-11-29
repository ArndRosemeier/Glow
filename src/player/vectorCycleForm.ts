import * as THREE from 'three';
import {
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import {
  createRibbonEffectMaterial,
  createVectorSurfaceMaterial,
} from '../render/index.ts';
import type { FormVisualOptions, PlayerFormDefinition, PlayerFormVisual } from './formRegistry.ts';
import { clampScalar, expDampFactor, type CycleMotionState } from './types.ts';

export const VECTOR_CYCLE_FORM_ID = 'vector-cycle';

const FRONT_WHEEL_Z = -1.36;
const REAR_WHEEL_Z = 1.32;
const WHEEL_OUTER_RADIUS = 0.56;
const FRONT_WHEEL_INNER_RADIUS = 0.37;
const REAR_WHEEL_INNER_RADIUS = 0.36;

export interface VectorCycleGeometries {
  chassis: THREE.BufferGeometry;
  frontWheel: THREE.BufferGeometry;
  rearWheel: THREE.BufferGeometry;
}

interface HullStation {
  z: number;
  halfWidthTop: number;
  halfWidthMid: number;
  halfWidthBot: number;
  yTop: number;
  yMid: number;
  yBot: number;
}

function stationRing(s: HullStation): [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3] {
  // 6-point hexagonal stealth fuselage cross-section (CCW looking from +Z toward -Z):
  // top-left, mid-left, bot-left, bot-right, mid-right, top-right
  return [
    [-s.halfWidthTop, s.yTop, s.z],
    [-s.halfWidthMid, s.yMid, s.z],
    [-s.halfWidthBot, s.yBot, s.z],
    [s.halfWidthBot, s.yBot, s.z],
    [s.halfWidthMid, s.yMid, s.z],
    [s.halfWidthTop, s.yTop, s.z],
  ];
}

function addLoftedHull(
  builder: VectorMeshBuilder,
  stations: readonly HullStation[],
  bodyStyle: SurfaceStyle,
  topStyle: SurfaceStyle,
  capStyle: SurfaceStyle,
): void {
  const rings = stations.map(stationRing);
  const count = rings.length;
  if (count < 2) return;

  for (let i = 0; i < count - 1; i++) {
    const rA = rings[i]!;
    const rB = rings[i + 1]!;
    // rA is more front (-Z), rB is more rear (+Z).
    // For outward normals around the loft: walking CCW around ring viewed from +Z,
    // quad (rA[k], rB[k], rB[k+1], rA[k+1]) has outward normal!
    for (let k = 0; k < 6; k++) {
      const next = (k + 1) % 6;
      const isTopDeck = k === 5;
      builder.addQuad(
        rA[k]!,
        rB[k]!,
        rB[next]!,
        rA[next]!,
        isTopDeck ? topStyle : bodyStyle,
        QUAD_EDGE_ALL,
      );
    }
  }

  // Front cap (-Z outward)
  const first = rings[0]!;
  builder.addQuad(first[0]!, first[5]!, first[4]!, first[1]!, capStyle, QUAD_EDGE_ALL);
  builder.addQuad(first[1]!, first[4]!, first[3]!, first[2]!, capStyle, QUAD_EDGE_ALL);

  // Rear cap (+Z outward)
  const last = rings[count - 1]!;
  builder.addQuad(last[5]!, last[0]!, last[1]!, last[4]!, capStyle, QUAD_EDGE_ALL);
  builder.addQuad(last[4]!, last[1]!, last[2]!, last[3]!, capStyle, QUAD_EDGE_ALL);
}

function addMirroredFin(
  builder: VectorMeshBuilder,
  center: Vec3,
  size: Vec3,
  rotation: Vec3,
  style: SurfaceStyle,
): void {
  builder.addBox({
    center,
    size,
    rotation,
    style,
  });
  builder.addBox({
    center: [-center[0], center[1], center[2]],
    size,
    rotation: [rotation[0], -rotation[1], -rotation[2]],
    style,
  });
}

function buildWheelGeometry(
  outerRadius: number,
  innerRadius: number,
  width: number,
  tireStyle: SurfaceStyle,
  glowStyle: SurfaceStyle,
  tickStyle: SurfaceStyle,
): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  builder.addHollowWheelRing({
    center: [0, 0, 0],
    outerRadius,
    innerRadius,
    width,
    segments: 28,
    axis: 'x',
    tireStyle,
    glowStyle,
  });

  // Twin razor-thin glowing cyan shoulder light-arcs so both wheels read unmistakably from 1P & 3P
  for (const side of [-1, 1] as const) {
    builder.addHollowWheelRing({
      center: [side * (width * 0.45), 0, 0],
      outerRadius: outerRadius + 0.006,
      innerRadius: outerRadius - 0.032,
      width: 0.034,
      segments: 28,
      axis: 'x',
      tireStyle: glowStyle,
      glowStyle,
    });
  }

  // 6 crisp geometric inner-rim magnetic nodes so wheel spin reads clearly in motion
  const nodeRadius = innerRadius + (outerRadius - innerRadius) * 0.24;
  const nodeCount = 6;
  for (let i = 0; i < nodeCount; i++) {
    const angle = (i / nodeCount) * Math.PI * 2;
    const ny = Math.cos(angle) * nodeRadius;
    const nz = Math.sin(angle) * nodeRadius;
    builder.addBox({
      center: [0, ny, nz],
      size: [width * 0.72, 0.045, 0.075],
      rotation: [angle, 0, 0],
      style: tickStyle,
    });
  }

  return builder.toBufferGeometry();
}

/**
 * Builds deterministic faceted geometries for the autonomous Vector Cycle
 * (ZERO human rider): sleek stealth-obsidian chassis, front hollow wheel, rear hollow wheel.
 */
export function buildVectorCycleGeometries(): VectorCycleGeometries {
  const obsidianHull = createSurfaceStyle({
    baseColor: [0.02, 0.025, 0.042],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.28,
    emissiveStrength: 0.45,
    roughness: 0.12,
    edgeWidth: 0.75,
  });

  const canopyArmor = createSurfaceStyle({
    baseColor: [0.015, 0.02, 0.036],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.22,
    emissiveStrength: 0.55,
    roughness: 0.08,
    edgeWidth: 0.8,
  });

  const cyanTrim = createSurfaceStyle({
    baseColor: [0.015, 0.022, 0.038],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.12,
    emissiveStrength: 1.45,
    roughness: 0.1,
    edgeWidth: 0.95,
  });

  const wheelGlowRing = createSurfaceStyle({
    baseColor: [0.04, 0.22, 0.28],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.08,
    emissiveStrength: 2.45,
    roughness: 0.08,
    edgeWidth: 1.35,
  });

  const hotCore = createSurfaceStyle({
    baseColor: [0.04, 0.14, 0.2],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.05,
    emissiveStrength: 2.05,
    roughness: 0.08,
    edgeWidth: 1.15,
  });

  const tireObsidian = createSurfaceStyle({
    baseColor: [0.02, 0.024, 0.038],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.12,
    emissiveStrength: 0.35,
    roughness: 0.2,
    edgeWidth: 0.7,
  });

  const chassisBuilder = new VectorMeshBuilder();

  // 1. Central monocoque stealth hull spanning behind the open front wheel well to the rear tail
  const hullStations: HullStation[] = [
    { z: -0.82, halfWidthTop: 0.14, halfWidthMid: 0.28, halfWidthBot: 0.18, yTop: 0.92, yMid: 0.72, yBot: 0.42 },
    { z: -0.25, halfWidthTop: 0.22, halfWidthMid: 0.42, halfWidthBot: 0.28, yTop: 1.06, yMid: 0.7, yBot: 0.3 },
    { z: 0.35, halfWidthTop: 0.22, halfWidthMid: 0.44, halfWidthBot: 0.28, yTop: 1.08, yMid: 0.68, yBot: 0.28 },
    { z: 0.88, halfWidthTop: 0.18, halfWidthMid: 0.34, halfWidthBot: 0.22, yTop: 1.04, yMid: 0.84, yBot: 0.64 },
    { z: 1.56, halfWidthTop: 0.15, halfWidthMid: 0.24, halfWidthBot: 0.16, yTop: 1.02, yMid: 0.9, yBot: 0.8 },
    { z: 2.02, halfWidthTop: 0.12, halfWidthMid: 0.18, halfWidthBot: 0.13, yTop: 0.9, yMid: 0.76, yBot: 0.64 },
  ];
  addLoftedHull(chassisBuilder, hullStations, obsidianHull, canopyArmor, canopyArmor);

  // 2. Crisp cyan dorsal keel spine behind cockpit saddle (clear of 1P sightline)
  chassisBuilder.addBox({
    center: [0, 1.08, 0.42],
    size: [0.06, 0.08, 2.08],
    rotation: [0.02, 0, 0],
    style: cyanTrim,
  });

  // 3. Swept stealth front nose winglets & open twin fork cheeks framing the hollow front wheel-arc
  addMirroredFin(
    chassisBuilder,
    [0.37, 0.78, -1.56],
    [0.24, 0.055, 0.98],
    [0.16, -0.24, -0.32],
    obsidianHull,
  );
  addMirroredFin(
    chassisBuilder,
    [0.45, 0.82, -1.72],
    [0.04, 0.035, 0.86],
    [0.16, -0.24, -0.32],
    cyanTrim,
  );
  // Twin fork cheeks cradling the hollow front wheel while leaving its glowing top arc exposed for 1P!
  addMirroredFin(
    chassisBuilder,
    [0.23, 0.68, -1.24],
    [0.075, 0.24, 0.92],
    [0.16, -0.05, 0],
    obsidianHull,
  );
  // Forward pincer nose tips flanking the front tire leading edge
  addMirroredFin(
    chassisBuilder,
    [0.2, 0.56, -1.94],
    [0.065, 0.11, 0.42],
    [0.12, -0.14, 0],
    canopyArmor,
  );
  // Low front optical sensor jewel tucked beneath the wheel prow
  chassisBuilder.addPolyhedron({
    center: [0, 0.34, -2.02],
    radius: 0.13,
    kind: 'diamond',
    scale: [0.72, 0.45, 1.35],
    rotation: [Math.PI * 0.5, 0, 0],
    style: hotCore,
  });

  // 4. Mid-body intake cowls & lower belly skid-keel
  addMirroredFin(
    chassisBuilder,
    [0.48, 0.56, -0.05],
    [0.12, 0.28, 1.28],
    [0, 0.05, 0.16],
    canopyArmor,
  );
  addMirroredFin(
    chassisBuilder,
    [0.54, 0.58, -0.08],
    [0.035, 0.045, 1.14],
    [0, 0.05, 0.16],
    cyanTrim,
  );
  chassisBuilder.addBox({
    center: [0, 0.26, 0.0],
    size: [0.44, 0.1, 1.45],
    style: canopyArmor,
  });

  // 5. Rear swingarms, tail stabilizer fins, and twin glowing thruster prism vents
  addMirroredFin(
    chassisBuilder,
    [0.26, 0.66, 1.18],
    [0.08, 0.22, 0.72],
    [-0.22, 0.08, 0],
    obsidianHull,
  );
  addMirroredFin(
    chassisBuilder,
    [0.34, 0.94, 1.66],
    [0.22, 0.05, 0.78],
    [-0.14, 0.24, 0.36],
    obsidianHull,
  );
  addMirroredFin(
    chassisBuilder,
    [0.15, 0.78, 2.08],
    [0.14, 0.18, 0.26],
    [0, 0, 0],
    obsidianHull,
  );
  addMirroredFin(
    chassisBuilder,
    [0.15, 0.78, 2.21],
    [0.08, 0.1, 0.07],
    [0, 0, 0],
    hotCore,
  );

  const frontWheel = buildWheelGeometry(
    WHEEL_OUTER_RADIUS,
    FRONT_WHEEL_INNER_RADIUS,
    0.32,
    tireObsidian,
    wheelGlowRing,
    hotCore,
  );
  const rearWheel = buildWheelGeometry(
    WHEEL_OUTER_RADIUS,
    REAR_WHEEL_INNER_RADIUS,
    0.38,
    tireObsidian,
    wheelGlowRing,
    hotCore,
  );

  return {
    chassis: chassisBuilder.toBufferGeometry(),
    frontWheel,
    rearWheel,
  };
}

interface TrailSample {
  bottom: THREE.Vector3;
  top: THREE.Vector3;
}

export interface LightRibbonTrailOptions {
  /** Number of ring-buffer trail stations (default 64). */
  segments?: number;
  /** Minimum world distance between recorded trail samples (default 0.42m). */
  minSpacing?: number;
  /** Optional callback to register the created ShaderMaterial with RendererPipeline. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

/**
 * Circular-buffer translucent neon Light-Ribbon Wake rendered with the canonical
 * `tronRibbonEffect` shader (mode: 'ribbon'). Brightens & stretches during Boost
 * and fades cleanly when stationary.
 */
export class LightRibbonTrail {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  private readonly maxPoints: number;
  private readonly minSpacingSq: number;
  private readonly samples: TrailSample[];
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly geometry: THREE.BufferGeometry;

  private count = 0;
  private headIndex = 0;
  private smoothOpacity = 0;
  private smoothHeight = 0.78;
  private readonly lastAnchor = new THREE.Vector3();

  constructor(options: LightRibbonTrailOptions = {}) {
    this.maxPoints = Math.max(8, Math.floor(options.segments ?? 64));
    const minSpacing = Math.max(0.1, options.minSpacing ?? 0.42);
    this.minSpacingSq = minSpacing * minSpacing;

    this.samples = Array.from({ length: this.maxPoints }, () => ({
      bottom: new THREE.Vector3(),
      top: new THREE.Vector3(),
    }));

    const vertCount = this.maxPoints * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);

    const indices: number[] = [];
    for (let i = 0; i < this.maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geometry.setIndex(indices);
    this.geometry.setDrawRange(0, 0);

    this.material = createRibbonEffectMaterial({
      mode: 'ribbon',
      color: 0x1eeeff,
      coreColor: 0x9cfaff,
      intensity: 1.25,
      opacity: 0.0,
      pulseSpeed: 1.8,
      tailFade: 1.25,
      additive: true,
    });
    options.onMaterialCreated?.(this.material);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'VectorCycleLightRibbon';
    this.mesh.frustumCulled = false;
  }

  /** Clears all recorded trail samples (called on respawn or hard teleport). */
  reset(): void {
    this.count = 0;
    this.headIndex = 0;
    this.smoothOpacity = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Updates the circular trail buffer and material uniforms from current cycle tail pose. */
  update(
    dt: number,
    tailBottomWorld: THREE.Vector3,
    upWorld: THREE.Vector3,
    speed: number,
    boosting: boolean,
    elapsedSec?: number,
  ): void {
    const targetHeight = boosting ? 0.92 : 0.64 + clampScalar(speed / 50, 0, 1) * 0.14;
    this.smoothHeight += (targetHeight - this.smoothHeight) * expDampFactor(8, dt);

    const movingFactor = clampScalar((speed - 1.2) / 10, 0, 1);
    const targetOpacity = movingFactor * (boosting ? 0.72 : 0.54);
    this.smoothOpacity += (targetOpacity - this.smoothOpacity) * expDampFactor(boosting ? 10 : 6, dt);

    const u = this.material.uniforms;
    if (elapsedSec !== undefined && u['uTime']) {
      u['uTime'].value = elapsedSec;
    }
    if (u['uOpacity']) {
      u['uOpacity'].value = this.smoothOpacity;
    }
    if (u['uIntensity']) {
      u['uIntensity'].value = boosting ? 1.85 : 1.18 + movingFactor * 0.22;
    }
    if (u['uPulseSpeed']) {
      u['uPulseSpeed'].value = boosting ? 3.8 : 1.5 + movingFactor * 1.1;
    }
    if (u['uTailFade']) {
      u['uTailFade'].value = boosting ? 0.85 : 1.35;
    }

    if (this.count === 0) {
      this.pushSample(tailBottomWorld, upWorld, this.smoothHeight);
      this.pushSample(tailBottomWorld, upWorld, this.smoothHeight);
      this.lastAnchor.copy(tailBottomWorld);
    } else {
      const distSq = this.lastAnchor.distanceToSquared(tailBottomWorld);
      if (distSq > 25 * 25) {
        // Large teleport (respawn): reset cleanly instead of stretching across the map
        this.reset();
        this.pushSample(tailBottomWorld, upWorld, this.smoothHeight);
        this.lastAnchor.copy(tailBottomWorld);
      } else if (distSq >= this.minSpacingSq) {
        this.pushSample(tailBottomWorld, upWorld, this.smoothHeight);
        this.lastAnchor.copy(tailBottomWorld);
      } else {
        // Keep newest ribbon edge glued tightly to the rear thruster
        const head = this.samples[this.headIndex]!;
        head.bottom.copy(tailBottomWorld);
        head.top.copy(tailBottomWorld).addScaledVector(upWorld, this.smoothHeight);
      }
    }

    // Gently retract tail if stationary so old ribbons fade away cleanly
    if (speed < 1.2 && this.smoothOpacity < 0.015 && this.count > 2) {
      this.reset();
      return;
    }

    this.rebuildBuffers();
  }

  private pushSample(bottom: THREE.Vector3, up: THREE.Vector3, height: number): void {
    if (this.count < this.maxPoints) {
      this.headIndex = this.count;
      this.count++;
    } else {
      this.headIndex = (this.headIndex + 1) % this.maxPoints;
    }
    const slot = this.samples[this.headIndex]!;
    slot.bottom.copy(bottom);
    slot.top.copy(bottom).addScaledVector(up, height);
  }

  private rebuildBuffers(): void {
    const active = this.count;
    if (active < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }

    const oldestIndex = (this.headIndex - active + 1 + this.maxPoints) % this.maxPoints;
    const invSpan = 1 / Math.max(1, active - 1);

    for (let i = 0; i < active; i++) {
      const sample = this.samples[(oldestIndex + i) % this.maxPoints]!;
      const uCoord = i * invSpan;
      const vBase = i * 2;
      const pIdx = vBase * 3;
      const uvIdx = vBase * 2;

      this.positions[pIdx] = sample.bottom.x;
      this.positions[pIdx + 1] = sample.bottom.y;
      this.positions[pIdx + 2] = sample.bottom.z;

      this.positions[pIdx + 3] = sample.top.x;
      this.positions[pIdx + 4] = sample.top.y;
      this.positions[pIdx + 5] = sample.top.z;

      this.uvs[uvIdx] = uCoord;
      this.uvs[uvIdx + 1] = 0;
      this.uvs[uvIdx + 2] = uCoord;
      this.uvs[uvIdx + 3] = 1;
    }

    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = this.geometry.getAttribute('uv') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, (active - 1) * 6);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Pure geometric autonomous Vector Cycle form (ZERO human rider) with spinning
 * hollow cyan light-ring wheels and a live translucent Light-Ribbon Wake.
 */
export class VectorCycleForm implements PlayerFormVisual {
  readonly id = VECTOR_CYCLE_FORM_ID;
  readonly group = new THREE.Group();
  readonly chassisPivot = new THREE.Group();
  readonly chassisMesh: THREE.Mesh;
  readonly frontWheelMesh: THREE.Mesh;
  readonly rearWheelMesh: THREE.Mesh;
  readonly trail: LightRibbonTrail;

  private readonly geometries: VectorCycleGeometries;
  private readonly ownsSurfaceMaterial: boolean;
  private readonly surfaceMaterial: THREE.ShaderMaterial;

  private readonly tailLocal = new THREE.Vector3(0, 0.14, 2.24);
  private readonly muzzleLocal = new THREE.Vector3(0, 0.42, -2.35);
  private readonly fpPosLocal = new THREE.Vector3(0, 1.32, -0.58);
  private readonly fpLookLocal = new THREE.Vector3(0, 0.88, -22.0);

  private readonly tmpTailWorld = new THREE.Vector3();
  private readonly tmpUpWorld = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpUpAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpForwardProj = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpBasis = new THREE.Matrix4();

  constructor(options: FormVisualOptions = {}) {
    this.geometries = buildVectorCycleGeometries();
    this.ownsSurfaceMaterial = options.surfaceMaterial === undefined;
    this.surfaceMaterial = options.surfaceMaterial ?? createVectorSurfaceMaterial();
    if (this.ownsSurfaceMaterial) {
      options.onMaterialCreated?.(this.surfaceMaterial);
    }

    this.group.name = 'AutonomousVectorCycle';
    this.chassisPivot.name = 'VectorCycleChassisPivot';

    this.chassisMesh = new THREE.Mesh(this.geometries.chassis, this.surfaceMaterial);
    this.chassisMesh.name = 'VectorCycleChassis';

    this.frontWheelMesh = new THREE.Mesh(this.geometries.frontWheel, this.surfaceMaterial);
    this.frontWheelMesh.name = 'VectorCycleFrontWheel';
    this.frontWheelMesh.position.set(0, WHEEL_OUTER_RADIUS, FRONT_WHEEL_Z);

    this.rearWheelMesh = new THREE.Mesh(this.geometries.rearWheel, this.surfaceMaterial);
    this.rearWheelMesh.name = 'VectorCycleRearWheel';
    this.rearWheelMesh.position.set(0, WHEEL_OUTER_RADIUS, REAR_WHEEL_Z);

    this.chassisPivot.add(this.chassisMesh, this.frontWheelMesh, this.rearWheelMesh);
    this.group.add(this.chassisPivot);

    this.trail = new LightRibbonTrail({
      onMaterialCreated: options.onMaterialCreated,
    });
  }

  get trailMesh(): THREE.Mesh {
    return this.trail.mesh;
  }

  get wheelRadius(): number {
    return WHEEL_OUTER_RADIUS;
  }

  mount(scene: THREE.Scene): void {
    scene.add(this.group);
    scene.add(this.trail.mesh);
  }

  unmount(): void {
    this.group.removeFromParent();
    this.trail.mesh.removeFromParent();
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    this.group.position.copy(state.position);

    // Orient root group cleanly to surface normal + heading yaw
    const up = this.tmpUpWorld.copy(state.surfaceNormal);
    if (up.lengthSq() < 1e-6) {
      up.copy(this.tmpUpAxis);
    } else {
      up.normalize();
    }

    const fwd = this.tmpForwardProj
      .set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw))
      .addScaledVector(up, -(-Math.sin(state.yaw) * up.x - Math.cos(state.yaw) * up.z));
    if (fwd.lengthSq() < 1e-6) {
      fwd.set(0, 0, -1);
    } else {
      fwd.normalize();
    }

    // Right-handed basis: X = right, Y = up, Z = -forward
    this.tmpRight.crossVectors(fwd, up).normalize();
    const back = fwd.clone().negate();
    this.tmpBasis.makeBasis(this.tmpRight, up, back);
    this.group.quaternion.setFromRotationMatrix(this.tmpBasis);

    // Local chassis banking (roll) + air pitch
    this.chassisPivot.rotation.set(state.pitchAngle, 0, state.bankAngle);

    // Spin both hollow light-ring wheels smoothly with forward speed
    const wheelDelta = (state.forwardSpeed / WHEEL_OUTER_RADIUS) * dt;
    this.frontWheelMesh.rotation.x -= wheelDelta;
    this.rearWheelMesh.rotation.x -= wheelDelta;

    // Update world matrices before sampling world-space tail wake anchor
    this.group.updateMatrixWorld(true);
    this.tmpTailWorld.copy(this.tailLocal).applyMatrix4(this.chassisPivot.matrixWorld);
    this.tmpQuat.setFromRotationMatrix(this.chassisPivot.matrixWorld);
    this.tmpUpWorld.set(0, 1, 0).applyQuaternion(this.tmpQuat).normalize();

    this.trail.update(dt, this.tmpTailWorld, this.tmpUpWorld, state.speed, state.boosting, elapsedSec);
  }

  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return out.copy(this.muzzleLocal).applyMatrix4(this.chassisPivot.matrixWorld);
  }

  getFirstPersonAnchor(outPosition: THREE.Vector3, outLookTarget: THREE.Vector3): void {
    this.group.updateMatrixWorld(true);
    outPosition.copy(this.fpPosLocal).applyMatrix4(this.chassisPivot.matrixWorld);
    outLookTarget.copy(this.fpLookLocal).applyMatrix4(this.chassisPivot.matrixWorld);
  }

  resetTrail(): void {
    this.trail.reset();
  }

  dispose(): void {
    this.unmount();
    this.geometries.chassis.dispose();
    this.geometries.frontWheel.dispose();
    this.geometries.rearWheel.dispose();
    this.trail.dispose();
    if (this.ownsSurfaceMaterial) {
      this.surfaceMaterial.dispose();
    }
  }
}

/** Factory creating the starter autonomous Vector Cycle PlayerFormDefinition. */
export function createVectorCycleFormDefinition(): PlayerFormDefinition {
  return {
    id: VECTOR_CYCLE_FORM_ID,
    displayName: 'Vector Cycle',
    description:
      'Autonomous obsidian-and-cyan light-ring interceptor with faceted nose winglets and dynamic light-ribbon wake.',
    unlockSource: 'starter',
    morphEnergyCost: 0,
    morphLockoutSec: 0,
    cruiseSpeed: 46,
    boostSpeed: 82,
    jumpImpulse: 17.5,
    createVisual: (options?: FormVisualOptions) => new VectorCycleForm(options),
  };
}
