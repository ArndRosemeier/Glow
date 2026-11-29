import * as THREE from 'three';
import {
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
} from '../geometry/index.ts';
import {
  definePlayerForm,
  type FormVisualOptions,
  type PlayerFormDefinition,
} from './formRegistry.ts';
import { BasePlayerFormVisual, addMirroredBox, orientFormGroup } from './formShared.ts';
import { LightRibbonTrail } from './vectorCycleForm.ts';
import { clampScalar, expDampFactor, type CycleMotionState, type PlayerFormId } from './types.ts';

export const SIEGE_MONOLITH_FORM_ID: PlayerFormId = 'siege_monolith';

export interface SiegeMonolithGeometries {
  hull: THREE.BufferGeometry;
  recoilRails: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
}

const LEG_HIP_OFFSETS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-1.18, 1.35, -1.05, 0], // Front-Left (phase 0)
  [1.18, 1.35, -1.05, Math.PI], // Front-Right (phase PI)
  [-1.18, 1.35, 1.05, Math.PI], // Rear-Left (phase PI)
  [1.18, 1.35, 1.05, 0], // Rear-Right (phase 0)
];

/**
 * Builds deterministic faceted geometries for the riderless Siege Monolith:
 * towering armored citadel hull (~3.2m tall, ~2.6m wide) with beveled obsidian plates,
 * amber-cyan core slit, twin dorsal recoil rail-plates, and articulated triangular prism legs.
 */
export function buildSiegeMonolithGeometries(): SiegeMonolithGeometries {
  const citadelArmor = createSurfaceStyle({
    baseColor: [0.025, 0.028, 0.044],
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.34,
    emissiveStrength: 0.55,
    roughness: 0.16,
    edgeWidth: 0.95,
  });

  const heavyPlate = createSurfaceStyle({
    baseColor: [0.018, 0.022, 0.036],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.24,
    emissiveStrength: 0.52,
    roughness: 0.12,
    edgeWidth: 0.9,
  });

  const amberCore = createSurfaceStyle({
    baseColor: [0.18, 0.07, 0.02],
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.08,
    emissiveStrength: 2.45,
    roughness: 0.08,
    edgeWidth: 1.35,
  });

  const cyanRail = createSurfaceStyle({
    baseColor: [0.03, 0.18, 0.24],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.1,
    emissiveStrength: 2.3,
    roughness: 0.08,
    edgeWidth: 1.25,
  });

  // 1. Armored citadel hull (height ~3.2m, width ~2.6m)
  const hullBuilder = new VectorMeshBuilder();
  hullBuilder.addBox({
    center: [0, 1.98, 0.05],
    size: [2.02, 1.36, 2.38],
    style: citadelArmor,
  });
  // Angled upper bastion crown
  hullBuilder.addTaperedPrism({
    baseCenter: [0, 2.66, 0.1],
    height: 0.54,
    bottomRadius: [1.08, 1.18],
    topRadius: [0.76, 0.88],
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: heavyPlate,
    capStyle: citadelArmor,
  });
  // Beveled front glacis armor + glowing amber-cyan reactor slit
  hullBuilder.addBox({
    center: [0, 1.88, -1.24],
    size: [1.66, 1.12, 0.34],
    rotation: [0.18, 0, 0],
    style: heavyPlate,
  });
  hullBuilder.addBox({
    center: [0, 1.96, -1.42],
    size: [1.08, 0.18, 0.12],
    style: amberCore,
  });
  hullBuilder.addBox({
    center: [0, 1.96, -1.48],
    size: [0.62, 0.08, 0.08],
    style: cyanRail,
  });

  // Heavy armored shoulder sponsons pushing total hull width to ~2.6m
  addMirroredBox(hullBuilder, [1.14, 1.92, -0.02], [0.34, 1.06, 2.08], [0, 0, 0.08], citadelArmor);
  addMirroredBox(hullBuilder, [1.31, 2.04, -0.05], [0.06, 0.18, 1.72], [0, 0, 0.08], amberCore);

  // Rear armored reactor louver block (+Z)
  hullBuilder.addBox({
    center: [0, 1.94, 1.34],
    size: [1.34, 0.94, 0.32],
    style: heavyPlate,
  });
  hullBuilder.addBox({
    center: [0, 1.94, 1.5],
    size: [0.88, 0.36, 0.08],
    style: amberCore,
  });

  // Hip socket mounts at [±1.18, 1.35, ±1.05]
  for (const [hx, hy, hz] of LEG_HIP_OFFSETS) {
    hullBuilder.addBox({
      center: [hx * 0.86, hy, hz],
      size: [0.46, 0.32, 0.42],
      style: heavyPlate,
    });
  }

  // 2. Twin dorsal recoil rail-plates (mounted on recoilGroup for cannon kick!)
  const railBuilder = new VectorMeshBuilder();
  addMirroredBox(railBuilder, [0.58, 2.86, -0.52], [0.22, 0.34, 2.48], [0, 0, 0], heavyPlate);
  addMirroredBox(railBuilder, [0.58, 3.04, -0.56], [0.08, 0.07, 2.32], [0, 0, 0], amberCore);
  addMirroredBox(railBuilder, [0.46, 2.86, -0.62], [0.05, 0.14, 2.24], [0, 0, 0], cyanRail);
  // Breech stabilizer yoke bridging the twin rails at the rear
  railBuilder.addBox({
    center: [0, 2.86, 0.62],
    size: [1.02, 0.28, 0.36],
    style: citadelArmor,
  });

  // 3. Articulated triangular prism walker leg (local origin = hip joint at y = 0, foot at y = -1.35)
  const legBuilder = new VectorMeshBuilder();
  legBuilder.addTaperedPrism({
    baseCenter: [0, -1.24, 0],
    height: 1.24,
    bottomRadius: 0.22,
    topRadius: 0.34,
    sides: 3,
    phaseAngle: Math.PI / 6,
    style: citadelArmor,
    capStyle: heavyPlate,
  });
  // Glowing knee stabilizer collar
  legBuilder.addBox({
    center: [0, -0.56, 0],
    size: [0.44, 0.14, 0.44],
    style: amberCore,
  });
  // Heavy beveled foot pad resting cleanly at y = -1.35
  legBuilder.addBox({
    center: [0, -1.29, 0],
    size: [0.54, 0.12, 0.62],
    style: heavyPlate,
  });

  return {
    hull: hullBuilder.toBufferGeometry(),
    recoilRails: railBuilder.toBufferGeometry(),
    leg: legBuilder.toBufferGeometry(),
  };
}

/**
 * Pure-geometric armored Siege Monolith visual: heavy obsidian citadel hull,
 * 4 articulated triangular prism walker legs with diagonal quadruped stride gait,
 * and twin dorsal recoil rail-plates kicked smoothly on Seismic Cannon fire.
 */
export class SiegeMonolithForm extends BasePlayerFormVisual {
  readonly hullMesh: THREE.Mesh;
  readonly recoilGroup = new THREE.Group();
  readonly recoilRailsMesh: THREE.Mesh;
  readonly legMeshes: THREE.Mesh[] = [];
  readonly trail: LightRibbonTrail;

  private readonly tailLocal = new THREE.Vector3(0, 0.35, 1.65);
  private gaitPhase = 0;
  private recoilOffset = 0;

  constructor(options: FormVisualOptions = {}) {
    super(
      {
        id: SIEGE_MONOLITH_FORM_ID,
        groupName: 'AutonomousSiegeMonolith',
        pivotName: 'SiegeMonolithChassisPivot',
        muzzleLocal: new THREE.Vector3(0, 2.82, -1.92),
        fpPosLocal: new THREE.Vector3(0, 2.74, -0.52),
        fpLookLocal: new THREE.Vector3(0, 2.34, -24.0),
      },
      options,
    );

    const geometries = buildSiegeMonolithGeometries();
    this.managedGeometries.push(geometries.hull, geometries.recoilRails, geometries.leg);

    this.hullMesh = new THREE.Mesh(geometries.hull, this.surfaceMaterial);
    this.hullMesh.name = 'SiegeMonolithHull';

    this.recoilGroup.name = 'SiegeMonolithRecoilGroup';
    this.recoilRailsMesh = new THREE.Mesh(geometries.recoilRails, this.surfaceMaterial);
    this.recoilRailsMesh.name = 'SiegeMonolithRecoilRails';
    this.recoilGroup.add(this.recoilRailsMesh);
    this.muzzleParent = this.recoilGroup;

    this.chassisPivot.add(this.hullMesh, this.recoilGroup);

    for (let i = 0; i < LEG_HIP_OFFSETS.length; i++) {
      const [hx, hy, hz] = LEG_HIP_OFFSETS[i]!;
      const legMesh = new THREE.Mesh(geometries.leg, this.surfaceMaterial);
      legMesh.name = `SiegeMonolithLeg_${i}`;
      legMesh.position.set(hx, hy, hz);
      this.legMeshes.push(legMesh);
      this.chassisPivot.add(legMesh);
    }

    this.trail = new LightRibbonTrail({
      segments: 36,
      minSpacing: 0.55,
      color: 0xff7a1a,
      coreColor: 0x6bf8ff,
      heightScale: 0.55,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.trail.mesh.name = 'SiegeMonolithWake';
    this.trails.push(this.trail);
  }

  get currentRecoilOffset(): number {
    return this.recoilOffset;
  }

  /** Kicks the twin dorsal rail-plates backward on Seismic Cannon fire. */
  triggerRecoil(): void {
    this.recoilOffset = 0.58;
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    orientFormGroup(this.group, state.position, state.yaw, state.surfaceNormal);

    // Subtle heavy stride body sway + lean
    const speedMag = Math.abs(state.forwardSpeed);
    const strideFactor = clampScalar(speedMag / 14, 0, 1);
    this.gaitPhase += state.forwardSpeed * 0.55 * safeDt;

    const bob = Math.abs(Math.sin(this.gaitPhase)) * 0.09 * strideFactor;
    this.chassisPivot.position.set(0, bob, 0);
    this.chassisPivot.rotation.set(state.pitchAngle * 0.4, 0, state.bankAngle * 0.35);

    // Smooth diagonal quadruped stride gait for the 4 articulated prism legs
    for (let i = 0; i < this.legMeshes.length; i++) {
      const leg = this.legMeshes[i]!;
      const [, baseY, , phaseOffset] = LEG_HIP_OFFSETS[i]!;
      const phase = this.gaitPhase + phaseOffset;
      const swing = Math.sin(phase) * 0.34 * strideFactor;
      const lift = Math.max(0, Math.cos(phase)) * 0.2 * strideFactor;
      leg.rotation.x += (swing - leg.rotation.x) * expDampFactor(14, safeDt);
      leg.position.y += (baseY + lift - leg.position.y) * expDampFactor(14, safeDt);
    }

    // Recoil rail-plate elastic recovery
    if (this.recoilOffset > 1e-4) {
      this.recoilOffset *= Math.exp(-6.5 * safeDt);
      if (this.recoilOffset < 1e-4) this.recoilOffset = 0;
    }
    this.recoilGroup.position.z = this.recoilOffset;

    this.group.updateMatrixWorld(true);
    this.updateSingleTrail(
      this.trail,
      this.tailLocal,
      safeDt,
      state,
      elapsedSec,
      state.surfaceNormal,
    );
  }
}

const SIEGE_MONOLITH_FORM_SPEC: Omit<PlayerFormDefinition, 'createVisual'> = {
  id: SIEGE_MONOLITH_FORM_ID,
  slot: 4,
  shortLabel: 'SIEGE',
  displayName: 'Siege Monolith',
  description:
    'Armored quadruped citadel walker with 50% damage reduction, 32° high-traction slope climbing, and 16m-radius Seismic Cannon.',
  controlHint: 'WASD Stride · SHIFT Surge · 50% Armor · LMB Seismic Cannon',
  weaponLabel: 'SEISMIC CANNON',
  unlockSource: 'factionGift',
  morphEnergyCost: 22,
  morphLockoutSec: 1.4,
  cruiseSpeed: 28,
  boostSpeed: 40,
  jumpImpulse: 0,
  collisionRadius: 1.9,
  headClearance: 3.45,
  damageMultiplier: 0.5,
  cameraTrailDist: 9.8,
  cameraTrailHeight: 4.4,
  cameraLookAhead: 11.0,
  cameraBaseFov: 60,
  cameraBoostFov: 70,
};

/** Factory creating the heavy armored Siege Monolith PlayerFormDefinition. */
export function createSiegeMonolithFormDefinition(): PlayerFormDefinition {
  return definePlayerForm(SIEGE_MONOLITH_FORM_SPEC, SiegeMonolithForm);
}
