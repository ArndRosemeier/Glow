import * as THREE from 'three';
import {
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type SurfaceStyle,
} from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  definePlayerForm,
  type FormVisualOptions,
  type PlayerFormDefinition,
} from './formRegistry.ts';
import { BasePlayerFormVisual, addMirroredBox, orientFormGroup } from './formShared.ts';
import { LightRibbonTrail } from './vectorCycleForm.ts';
import { clampScalar, type CycleMotionState, type PlayerFormId } from './types.ts';

export const HOVER_PRISM_FORM_ID: PlayerFormId = 'hover_prism';

export interface HoverPrismGeometries {
  core: THREE.BufferGeometry;
  innerGyro: THREE.BufferGeometry;
  outerGyro: THREE.BufferGeometry;
}

function buildGyroRingGeometry(
  outerRadius: number,
  innerRadius: number,
  width: number,
  segments: number,
  tireStyle: SurfaceStyle,
  glowStyle: SurfaceStyle,
  nodeStyle: SurfaceStyle,
): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  builder.addHollowWheelRing({
    center: [0, 0, 0],
    outerRadius,
    innerRadius,
    width,
    segments,
    axis: 'y',
    tireStyle,
    glowStyle,
  });

  const midR = (outerRadius + innerRadius) * 0.5;
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    builder.addBox({
      center: [Math.cos(angle) * midR, 0, Math.sin(angle) * midR],
      size: [0.16, width * 1.35, 0.16],
      rotation: [0, -angle, 0],
      style: nodeStyle,
    });
  }

  return builder.toBufferGeometry();
}

/**
 * Builds deterministic faceted geometries for the riderless Hover Prism:
 * faceted obsidian octahedron core + glowing cyan/magenta equatorial sensor band +
 * forward lens prow (-Z) + twin counter-rotating tilted gyro rings.
 */
export function buildHoverPrismGeometries(): HoverPrismGeometries {
  const obsidianCore = createSurfaceStyle({
    baseColor: [0.02, 0.025, 0.044],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.34,
    emissiveStrength: 0.6,
    roughness: 0.1,
    edgeWidth: 0.9,
  });

  const magentaBand = createSurfaceStyle({
    baseColor: [0.07, 0.015, 0.055],
    glowColor: PALETTE_GLOW.magenta,
    circuitDensity: 0.14,
    emissiveStrength: 2.15,
    roughness: 0.08,
    edgeWidth: 1.25,
  });

  const cyanLens = createSurfaceStyle({
    baseColor: [0.03, 0.18, 0.26],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.08,
    emissiveStrength: 2.5,
    roughness: 0.06,
    edgeWidth: 1.35,
  });

  const gyroObsidian = createSurfaceStyle({
    baseColor: [0.022, 0.026, 0.042],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.18,
    emissiveStrength: 0.45,
    roughness: 0.15,
    edgeWidth: 0.78,
  });

  const coreBuilder = new VectorMeshBuilder();

  // 1. Central faceted obsidian octahedron core
  coreBuilder.addPolyhedron({
    center: [0, 1.22, 0],
    radius: 0.76,
    kind: 'octahedron',
    scale: [1.02, 1.12, 1.22],
    style: obsidianCore,
  });

  // 2. Equatorial glowing cyan/magenta sensor collar
  coreBuilder.addTaperedPrism({
    baseCenter: [0, 1.12, 0],
    height: 0.2,
    bottomRadius: [0.86, 0.96],
    topRadius: [0.86, 0.96],
    sides: 8,
    phaseAngle: Math.PI / 8,
    capTop: true,
    capBottom: true,
    style: magentaBand,
    capStyle: obsidianCore,
  });

  // 3. Forward beveled lens prow (-Z) + flanking cyan optical blades
  coreBuilder.addBox({
    center: [0, 1.22, -0.96],
    size: [0.56, 0.34, 0.52],
    rotation: [0.06, 0, 0],
    style: obsidianCore,
  });
  coreBuilder.addPolyhedron({
    center: [0, 1.22, -1.26],
    radius: 0.2,
    kind: 'diamond',
    scale: [0.95, 0.65, 1.25],
    rotation: [Math.PI * 0.5, 0, 0],
    style: cyanLens,
  });
  addMirroredBox(coreBuilder, [0.48, 1.22, -0.84], [0.1, 0.14, 0.78], [0, -0.22, 0], cyanLens);

  // 4. Dorsal crown crystal & ventral repulsor emitter pedestal
  coreBuilder.addTaperedPrism({
    baseCenter: [0, 1.98, 0.08],
    height: 0.32,
    bottomRadius: 0.24,
    topRadius: 0.06,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: cyanLens,
  });
  coreBuilder.addTaperedPrism({
    baseCenter: [0, 0.36, 0],
    height: 0.16,
    bottomRadius: 0.48,
    topRadius: 0.36,
    sides: 8,
    style: magentaBand,
    capStyle: cyanLens,
  });

  // 5. Rear rudder stabilizers (+Z)
  addMirroredBox(coreBuilder, [0.46, 1.36, 0.86], [0.08, 0.42, 0.58], [0.22, 0.28, -0.26], obsidianCore);
  addMirroredBox(coreBuilder, [0.48, 1.38, 0.96], [0.035, 0.34, 0.42], [0.22, 0.28, -0.26], magentaBand);

  const innerGyro = buildGyroRingGeometry(
    1.12,
    0.98,
    0.11,
    24,
    gyroObsidian,
    cyanLens,
    cyanLens,
  );
  const outerGyro = buildGyroRingGeometry(
    1.36,
    1.22,
    0.1,
    28,
    gyroObsidian,
    magentaBand,
    magentaBand,
  );

  return {
    core: coreBuilder.toBufferGeometry(),
    innerGyro,
    outerGyro,
  };
}

/**
 * Pure-geometric 6-DOF Hover Prism visual: faceted obsidian octahedron core,
 * counter-rotating tilted gyro rings (+1.8 / -2.6 rad/s), underside pulsing
 * `tronRibbonEffect` repulsor halo, and sleek cyan-magenta wake trail.
 */
export class HoverPrismForm extends BasePlayerFormVisual {
  readonly coreMesh: THREE.Mesh;
  readonly innerGyroPivot = new THREE.Group();
  readonly outerGyroPivot = new THREE.Group();
  readonly innerGyroMesh: THREE.Mesh;
  readonly outerGyroMesh: THREE.Mesh;
  readonly repulsorHaloMesh: THREE.Mesh;
  readonly trail: LightRibbonTrail;

  private readonly haloMaterial: THREE.ShaderMaterial;
  private readonly tailLocal = new THREE.Vector3(0, 1.12, 1.38);
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private spinClock = 0;

  constructor(options: FormVisualOptions = {}) {
    super(
      {
        id: HOVER_PRISM_FORM_ID,
        groupName: 'AutonomousHoverPrism',
        pivotName: 'HoverPrismChassisPivot',
        muzzleLocal: new THREE.Vector3(0, 1.22, -1.52),
        fpPosLocal: new THREE.Vector3(0, 1.62, -0.52),
        fpLookLocal: new THREE.Vector3(0, 1.2, -24.0),
      },
      options,
    );

    const geometries = buildHoverPrismGeometries();
    this.coreMesh = new THREE.Mesh(geometries.core, this.surfaceMaterial);
    this.coreMesh.name = 'HoverPrismCore';

    this.innerGyroPivot.position.set(0, 1.22, 0);
    this.innerGyroPivot.rotation.set(0.36, 0, 0.22);
    this.innerGyroMesh = new THREE.Mesh(geometries.innerGyro, this.surfaceMaterial);
    this.innerGyroMesh.name = 'HoverPrismInnerGyro';
    this.innerGyroPivot.add(this.innerGyroMesh);

    this.outerGyroPivot.position.set(0, 1.22, 0);
    this.outerGyroPivot.rotation.set(-0.32, 0, -0.28);
    this.outerGyroMesh = new THREE.Mesh(geometries.outerGyro, this.surfaceMaterial);
    this.outerGyroMesh.name = 'HoverPrismOuterGyro';
    this.outerGyroPivot.add(this.outerGyroMesh);

    const haloGeometry = new THREE.RingGeometry(0.42, 1.15, 24);
    haloGeometry.rotateX(-Math.PI * 0.5);
    this.haloMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0x2cf6ff,
      coreColor: 0xff3ea5,
      intensity: 2.5,
      opacity: 0.72,
      pulseSpeed: 3.0,
      additive: true,
    });
    options.onMaterialCreated?.(this.haloMaterial);

    this.managedGeometries.push(
      geometries.core,
      geometries.innerGyro,
      geometries.outerGyro,
      haloGeometry,
    );
    this.managedMaterials.push(this.haloMaterial);

    this.repulsorHaloMesh = new THREE.Mesh(haloGeometry, this.haloMaterial);
    this.repulsorHaloMesh.name = 'HoverPrismRepulsorHalo';
    this.repulsorHaloMesh.position.set(0, 0.22, 0);
    this.repulsorHaloMesh.frustumCulled = false;

    this.chassisPivot.add(
      this.coreMesh,
      this.innerGyroPivot,
      this.outerGyroPivot,
      this.repulsorHaloMesh,
    );

    this.trail = new LightRibbonTrail({
      segments: 48,
      minSpacing: 0.45,
      color: 0xff3ea5,
      coreColor: 0x62f8ff,
      heightScale: 0.62,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.trail.mesh.name = 'HoverPrismLightRibbon';
    this.trails.push(this.trail);
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    this.spinClock += safeDt;
    const t = elapsedSec ?? this.spinClock;

    orientFormGroup(this.group, state.position, state.yaw);

    // Subtle levitation hover bob + responsive tilt into motion
    const bobY = Math.sin(t * 3.6) * 0.085;
    this.chassisPivot.position.set(0, bobY, 0);
    this.chassisPivot.rotation.set(state.pitchAngle * 0.55, 0, state.bankAngle * 0.85);

    // Counter-rotating tilted gyro rings (+1.8 rad/s inner, -2.6 rad/s outer)
    const boostMul = state.boosting ? 1.55 : 1.0;
    this.innerGyroMesh.rotation.y += 1.8 * boostMul * safeDt;
    this.outerGyroMesh.rotation.y -= 2.6 * boostMul * safeDt;

    // Pulse underside repulsor halo
    const pulse = 0.92 + Math.sin(t * 7.5) * 0.1 + (state.boosting ? 0.24 : 0);
    this.repulsorHaloMesh.scale.setScalar(pulse);
    this.repulsorHaloMesh.rotation.y -= safeDt * 1.4;
    if (this.haloMaterial.uniforms['uTime']) {
      this.haloMaterial.uniforms['uTime'].value = t;
    }
    if (this.haloMaterial.uniforms['uOpacity']) {
      this.haloMaterial.uniforms['uOpacity'].value = state.boosting ? 0.92 : 0.68;
    }

    this.group.updateMatrixWorld(true);
    this.updateSingleTrail(this.trail, this.tailLocal, safeDt, state, t, this.worldUp);
  }
}

const HOVER_PRISM_FORM_SPEC: Omit<PlayerFormDefinition, 'createVisual'> = {
  id: HOVER_PRISM_FORM_ID,
  slot: 2,
  shortLabel: 'PRISM',
  displayName: 'Hover Prism',
  description:
    'Omnidirectional 6-DOF crystalline repulsor drone with twin counter-rotating gyro rings and continuous mirror-reflecting Beam Cutter.',
  controlHint: 'WASD Glide · SPACE Ascend · C/CTRL Descend · SHIFT Surge · HOLD LMB Beam',
  weaponLabel: 'BEAM CUTTER',
  unlockSource: 'rareRelic',
  morphEnergyCost: 22,
  morphLockoutSec: 1.4,
  cruiseSpeed: 34,
  boostSpeed: 58,
  jumpImpulse: 0,
  collisionRadius: 1.5,
  headClearance: 2.35,
  damageMultiplier: 1.0,
  cameraTrailDist: 7.8,
  cameraTrailHeight: 3.1,
  cameraLookAhead: 10.5,
  cameraBaseFov: 64,
  cameraBoostFov: 76,
};

/** Factory creating the 6-DOF Hover Prism PlayerFormDefinition. */
export function createHoverPrismFormDefinition(): PlayerFormDefinition {
  return definePlayerForm(HOVER_PRISM_FORM_SPEC, HoverPrismForm);
}
