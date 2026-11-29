import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import {
  definePlayerForm,
  type FormVisualOptions,
  type PlayerFormDefinition,
} from './formRegistry.ts';
import { BasePlayerFormVisual, addMirroredBox, orientFormGroup } from './formShared.ts';
import { LightRibbonTrail } from './vectorCycleForm.ts';
import { clampScalar, type CycleMotionState, type PlayerFormId } from './types.ts';

export const DELTA_WING_FORM_ID: PlayerFormId = 'delta_wing';

/** Emits a crisp thick faceted origami wing half on +X and mirrors it cleanly to -X. */
function addMirroredOrigamiWing(
  builder: VectorMeshBuilder,
  styleTop: SurfaceStyle,
  styleBelly: SurfaceStyle,
): void {
  for (const side of [1, -1] as const) {
    // Wing root (x = side*0.42), mid-fold (x = side*1.42), outer tip (x = side*2.38)
    const rLeadT: Vec3 = [side * 0.42, 0.88, -1.25];
    const rLeadB: Vec3 = [side * 0.42, 0.56, -1.25];
    const rTrailT: Vec3 = [side * 0.42, 0.84, 1.32];
    const rTrailB: Vec3 = [side * 0.42, 0.54, 1.32];

    const mLeadT: Vec3 = [side * 1.44, 0.86, -0.18];
    const mLeadB: Vec3 = [side * 1.44, 0.64, -0.18];
    const mTrailT: Vec3 = [side * 1.44, 0.82, 1.12];
    const mTrailB: Vec3 = [side * 1.44, 0.62, 1.12];

    const tipLead: Vec3 = [side * 2.4, 0.82, 0.68];
    const tipTrailT: Vec3 = [side * 2.4, 0.86, 1.48];
    const tipTrailB: Vec3 = [side * 2.4, 0.68, 1.48];

    if (side === 1) {
      // Inner panel (+X): outward normals (+Y top, -Y belly, -Z/+X leading, +Z trailing)
      builder.addQuad(rLeadT, rTrailT, mTrailT, mLeadT, styleTop, QUAD_EDGE_ALL);
      builder.addQuad(rLeadB, mLeadB, mTrailB, rTrailB, styleBelly, QUAD_EDGE_ALL);
      builder.addQuad(rLeadT, mLeadT, mLeadB, rLeadB, styleTop, QUAD_EDGE_ALL);
      builder.addQuad(rTrailB, mTrailB, mTrailT, rTrailT, styleBelly, QUAD_EDGE_ALL);

      // Outer delta wingtip panel (+X)
      builder.addTri(mLeadT, mTrailT, tipLead, styleTop, EDGE_ALL_TRI);
      builder.addTri(mTrailT, tipTrailT, tipLead, styleTop, EDGE_ALL_TRI);
      builder.addTri(mLeadB, tipLead, mTrailB, styleBelly, EDGE_ALL_TRI);
      builder.addTri(mTrailB, tipLead, tipTrailB, styleBelly, EDGE_ALL_TRI);
      builder.addTri(mLeadT, tipLead, mLeadB, styleTop, EDGE_ALL_TRI);
      builder.addQuad(mTrailB, tipTrailB, tipTrailT, mTrailT, styleBelly, QUAD_EDGE_ALL);
      builder.addTri(tipLead, tipTrailT, tipTrailB, styleTop, EDGE_ALL_TRI);
    } else {
      // Mirrored inner panel (-X) with reversed winding so all normals face strictly outward
      builder.addQuad(rLeadT, mLeadT, mTrailT, rTrailT, styleTop, QUAD_EDGE_ALL);
      builder.addQuad(rLeadB, rTrailB, mTrailB, mLeadB, styleBelly, QUAD_EDGE_ALL);
      builder.addQuad(rLeadT, rLeadB, mLeadB, mLeadT, styleTop, QUAD_EDGE_ALL);
      builder.addQuad(rTrailB, rTrailT, mTrailT, mTrailB, styleBelly, QUAD_EDGE_ALL);

      // Mirrored outer delta wingtip panel (-X)
      builder.addTri(mLeadT, tipLead, mTrailT, styleTop, EDGE_ALL_TRI);
      builder.addTri(mTrailT, tipLead, tipTrailT, styleTop, EDGE_ALL_TRI);
      builder.addTri(mLeadB, mTrailB, tipLead, styleBelly, EDGE_ALL_TRI);
      builder.addTri(mTrailB, tipTrailB, tipLead, styleBelly, EDGE_ALL_TRI);
      builder.addTri(mLeadT, mLeadB, tipLead, styleTop, EDGE_ALL_TRI);
      builder.addQuad(mTrailB, mTrailT, tipTrailT, tipTrailB, styleBelly, QUAD_EDGE_ALL);
      builder.addTri(tipLead, tipTrailB, tipTrailT, styleTop, EDGE_ALL_TRI);
    }
  }
}

/**
 * Builds deterministic faceted origami geometry for the riderless Delta Wing:
 * ~4.8m span, ~3.4m length, dorsal ridge keel, swept split triangular wings,
 * upturned winglets, glowing cyan/gold leading-edge plasma trims, and twin rear thrusters.
 */
export function buildDeltaWingGeometry(): THREE.BufferGeometry {
  const obsidianWing = createSurfaceStyle({
    baseColor: [0.02, 0.026, 0.045],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.3,
    emissiveStrength: 0.55,
    roughness: 0.1,
    edgeWidth: 0.85,
  });

  const slateBelly = createSurfaceStyle({
    baseColor: [0.015, 0.02, 0.036],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.22,
    emissiveStrength: 0.52,
    roughness: 0.14,
    edgeWidth: 0.8,
  });

  const cyanTrim = createSurfaceStyle({
    baseColor: [0.03, 0.18, 0.24],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.1,
    emissiveStrength: 2.35,
    roughness: 0.08,
    edgeWidth: 1.25,
  });

  const goldTrim = createSurfaceStyle({
    baseColor: [0.16, 0.11, 0.02],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.1,
    emissiveStrength: 2.25,
    roughness: 0.08,
    edgeWidth: 1.25,
  });

  const builder = new VectorMeshBuilder();

  // 1. Sleek central fuselage spine (~3.4m total length from z = -1.85 to z = +1.55)
  builder.addBox({
    center: [0, 0.74, -0.05],
    size: [0.88, 0.36, 2.75],
    style: obsidianWing,
  });
  // Tapered needle nose prow (-Z)
  builder.addTaperedPrism({
    baseCenter: [0, 0.72, -1.42],
    height: 0.52,
    bottomRadius: [0.42, 0.18],
    topRadius: [0.08, 0.06],
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    topOffset: [0, 0, -0.45],
    style: obsidianWing,
    capStyle: cyanTrim,
  });
  // Forward optical sensor diamond at nose tip
  builder.addPolyhedron({
    center: [0, 0.72, -1.84],
    radius: 0.14,
    kind: 'diamond',
    scale: [0.75, 0.5, 1.4],
    rotation: [Math.PI * 0.5, 0, 0],
    style: cyanTrim,
  });

  // 2. Dorsal origami ridge keel
  builder.addBox({
    center: [0, 1.04, 0.08],
    size: [0.16, 0.28, 2.52],
    rotation: [-0.04, 0, 0],
    style: obsidianWing,
  });
  builder.addBox({
    center: [0, 1.18, 0.14],
    size: [0.06, 0.08, 2.38],
    rotation: [-0.04, 0, 0],
    style: goldTrim,
  });

  // 3. Swept split triangular origami wings (span 4.8m)
  addMirroredOrigamiWing(builder, obsidianWing, slateBelly);

  // 4. Glowing cyan & gold leading-edge plasma trims
  addMirroredBox(builder, [0.95, 0.82, -0.78], [0.08, 0.07, 1.56], [0, -0.76, 0], cyanTrim);
  addMirroredBox(builder, [1.88, 0.8, 0.22], [0.07, 0.06, 1.38], [0, -0.78, 0], goldTrim);

  // 5. Upturned faceted winglets at x = ±2.36m
  addMirroredBox(builder, [2.36, 1.14, 1.12], [0.08, 0.62, 0.78], [-0.18, 0.08, -0.34], obsidianWing);
  addMirroredBox(builder, [2.42, 1.18, 1.16], [0.035, 0.52, 0.64], [-0.18, 0.08, -0.34], cyanTrim);

  // 6. Wingtip salvo launcher pods + twin rear vector thruster nozzles
  addMirroredBox(builder, [2.16, 0.74, 0.64], [0.14, 0.12, 0.54], [0, 0, 0], goldTrim);
  addMirroredBox(builder, [0.46, 0.72, 1.38], [0.28, 0.22, 0.34], [0, 0, 0], obsidianWing);
  addMirroredBox(builder, [0.46, 0.72, 1.56], [0.18, 0.13, 0.08], [0, 0, 0], goldTrim);

  return builder.toBufferGeometry();
}

/**
 * Pure-geometric 3D-flight Delta Wing visual: swept origami flying wing,
 * twin wingtip `LightRibbonTrail` wakes brightening on afterburner, and
 * 3-muzzle Shatter Salvo launch anchors (center + twin wingtips).
 */
export class DeltaWingForm extends BasePlayerFormVisual {
  readonly hullMesh: THREE.Mesh;
  readonly leftTrail: LightRibbonTrail;
  readonly rightTrail: LightRibbonTrail;

  private readonly leftTipLocal = new THREE.Vector3(-2.38, 0.94, 1.42);
  private readonly rightTipLocal = new THREE.Vector3(2.38, 0.94, 1.42);
  private readonly leftMuzzleLocal = new THREE.Vector3(-2.16, 0.74, 0.32);
  private readonly rightMuzzleLocal = new THREE.Vector3(2.16, 0.74, 0.32);

  constructor(options: FormVisualOptions = {}) {
    super(
      {
        id: DELTA_WING_FORM_ID,
        groupName: 'AutonomousDeltaWing',
        pivotName: 'DeltaWingChassisPivot',
        muzzleLocal: new THREE.Vector3(0, 0.72, -1.96),
        fpPosLocal: new THREE.Vector3(0, 1.24, -0.36),
        fpLookLocal: new THREE.Vector3(0, 0.96, -26.0),
      },
      options,
    );

    const hullGeometry = buildDeltaWingGeometry();
    this.managedGeometries.push(hullGeometry);

    this.hullMesh = new THREE.Mesh(hullGeometry, this.surfaceMaterial);
    this.hullMesh.name = 'DeltaWingHull';
    this.chassisPivot.add(this.hullMesh);

    this.leftTrail = new LightRibbonTrail({
      segments: 68,
      minSpacing: 0.55,
      color: 0x2cf6ff,
      coreColor: 0xffe48a,
      heightScale: 0.48,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.leftTrail.mesh.name = 'DeltaWingLeftWake';

    this.rightTrail = new LightRibbonTrail({
      segments: 68,
      minSpacing: 0.55,
      color: 0xffbe2e,
      coreColor: 0xbefaff,
      heightScale: 0.48,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.rightTrail.mesh.name = 'DeltaWingRightWake';
    this.trails.push(this.leftTrail, this.rightTrail);
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    orientFormGroup(this.group, state.position, state.yaw);

    // 3D pitch climb/dive & dramatic aerodynamic banking roll
    this.chassisPivot.rotation.set(state.pitchAngle, 0, state.bankAngle);

    this.group.updateMatrixWorld(true);
    this.updateSingleTrail(this.leftTrail, this.leftTipLocal, safeDt, state, elapsedSec);
    this.updateSingleTrail(this.rightTrail, this.rightTipLocal, safeDt, state, elapsedSec);
  }

  /** Populates center nose + left/right wingtip launch anchors for 3-bolt Shatter Salvo. */
  getSecondaryMuzzles(out: THREE.Vector3[]): void {
    this.group.updateMatrixWorld(true);
    while (out.length < 3) {
      out.push(new THREE.Vector3());
    }
    out[0]!.copy(this.muzzleLocal).applyMatrix4(this.chassisPivot.matrixWorld);
    out[1]!.copy(this.leftMuzzleLocal).applyMatrix4(this.chassisPivot.matrixWorld);
    out[2]!.copy(this.rightMuzzleLocal).applyMatrix4(this.chassisPivot.matrixWorld);
    out.length = 3;
  }
}

const DELTA_WING_FORM_SPEC: Omit<PlayerFormDefinition, 'createVisual'> = {
  id: DELTA_WING_FORM_ID,
  slot: 3,
  shortLabel: 'DELTA',
  displayName: 'Delta Wing',
  description:
    'High-altitude faceted origami flying wing with twin wingtip plasma wakes, afterburner surge, and 3-lock Shatter Salvo.',
  controlHint: 'W/SPACE Climb · S/C Dive · A/D Bank · SHIFT Afterburner · LMB Salvo',
  weaponLabel: 'SHATTER SALVO',
  unlockSource: 'heist',
  morphEnergyCost: 22,
  morphLockoutSec: 1.4,
  cruiseSpeed: 56,
  boostSpeed: 92,
  jumpImpulse: 0,
  collisionRadius: 1.85,
  headClearance: 1.75,
  damageMultiplier: 1.0,
  cameraTrailDist: 9.2,
  cameraTrailHeight: 3.0,
  cameraLookAhead: 14.0,
  cameraBaseFov: 68,
  cameraBoostFov: 86,
};

/** Factory creating the 3D-flight Delta Wing PlayerFormDefinition. */
export function createDeltaWingFormDefinition(): PlayerFormDefinition {
  return definePlayerForm(DELTA_WING_FORM_SPEC, DeltaWingForm);
}
