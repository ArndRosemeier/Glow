import * as THREE from 'three';
import {
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
} from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  definePlayerForm,
  type FormVisualOptions,
  type PlayerFormDefinition,
} from './formRegistry.ts';
import { BasePlayerFormVisual, addMirroredBox, orientFormGroup } from './formShared.ts';
import { LightRibbonTrail } from './vectorCycleForm.ts';
import { clampScalar, expDampFactor, type CycleMotionState, type PlayerFormId } from './types.ts';

export const SIEGE_MONOLITH_FORM_ID: PlayerFormId = 'siege_monolith';

/**
 * Faceted geometry set for the low-hovering Tron Siege Tank:
 * wide low-slung hover-hull with twin flanking repulsor sponsons,
 * independent angular hexagonal slewing turret, and split twin-rail Seismic Cannon.
 */
export interface SiegeMonolithGeometries {
  hull: THREE.BufferGeometry;
  turret: THREE.BufferGeometry;
  cannonRails: THREE.BufferGeometry;
}

function wrapSignedAngle(rad: number): number {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Builds deterministic faceted geometries for the monumental low-hovering Tron Siege Tank:
 * - Wide low-slung hover-hull (~4.4m wide × 5.2m long, local y = 0.0..1.06m, hovering at +0.62m)
 *   with sloped obsidian prow, beveled dorsal deck, reactor spine, and twin flanking armored
 *   repulsor sponsons / hover-tread nacelles at x = ±1.75m with underside emitter wells.
 * - Independent angular hexagonal beveled turret crown mounted on a glowing ring bearing
 *   (chassis local y = 1.06m -> world y = 1.68m, top ~2.35m).
 * - Long split twin-rail Seismic Cannon barrel (length ~3.2m) with glowing amber-cyan
 *   accelerator coil ribs between the rails.
 */
export function buildSiegeMonolithGeometries(): SiegeMonolithGeometries {
  const citadelArmor = createSurfaceStyle({
    baseColor: [0.024, 0.028, 0.044],
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.36,
    emissiveStrength: 0.58,
    roughness: 0.14,
    edgeWidth: 0.98,
  });

  const heavyPlate = createSurfaceStyle({
    baseColor: [0.016, 0.022, 0.038],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.28,
    emissiveStrength: 0.56,
    roughness: 0.11,
    edgeWidth: 0.92,
  });

  const amberCore = createSurfaceStyle({
    baseColor: [0.22, 0.08, 0.02],
    glowColor: PALETTE_GLOW.amber,
    circuitDensity: 0.08,
    emissiveStrength: 2.55,
    roughness: 0.08,
    edgeWidth: 1.35,
  });

  const cyanRail = createSurfaceStyle({
    baseColor: [0.03, 0.18, 0.26],
    glowColor: PALETTE_GLOW.cyan,
    circuitDensity: 0.1,
    emissiveStrength: 2.35,
    roughness: 0.08,
    edgeWidth: 1.25,
  });

  // 1. Wide low-slung hover-hull (~4.4m wide × 5.2m long, local y = 0.0..1.08m)
  const hullBuilder = new VectorMeshBuilder();

  // Central armored hull belly & beveled dorsal deck (width 2.4m)
  hullBuilder.addBox({
    center: [0, 0.42, 0.12],
    size: [2.4, 0.58, 3.84],
    style: citadelArmor,
  });
  hullBuilder.addTaperedPrism({
    baseCenter: [0, 0.71, 0.12],
    height: 0.32,
    bottomRadius: [1.56, 2.42],
    topRadius: [1.26, 1.98],
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: heavyPlate,
    capStyle: citadelArmor,
  });

  // Broad faceted sloped obsidian prow & armored glacis wedge reaching z = -2.60m
  hullBuilder.addBox({
    center: [0, 0.48, -2.02],
    size: [2.24, 0.46, 0.94],
    rotation: [0.24, 0, 0],
    style: heavyPlate,
  });
  hullBuilder.addBox({
    center: [0, 0.34, -2.42],
    size: [1.86, 0.24, 0.36],
    rotation: [0.36, 0, 0],
    style: citadelArmor,
  });
  // Glowing amber-cyan prow sensor slit & glacis vent strips
  hullBuilder.addBox({
    center: [0, 0.54, -2.48],
    size: [1.46, 0.11, 0.09],
    rotation: [0.24, 0, 0],
    style: amberCore,
  });
  hullBuilder.addBox({
    center: [0, 0.41, -2.56],
    size: [0.92, 0.07, 0.08],
    rotation: [0.32, 0, 0],
    style: cyanRail,
  });

  // Dorsal glowing amber-cyan reactor spine & rear thruster exhaust bay reaching z = +2.60m
  hullBuilder.addBox({
    center: [0, 0.98, 1.56],
    size: [0.64, 0.14, 1.48],
    style: heavyPlate,
  });
  hullBuilder.addBox({
    center: [0, 1.06, 1.58],
    size: [0.26, 0.07, 1.38],
    style: amberCore,
  });
  addMirroredBox(hullBuilder, [0.58, 0.88, 1.62], [0.24, 0.12, 1.18], [0, 0, 0.18], cyanRail);

  hullBuilder.addBox({
    center: [0, 0.52, 2.34],
    size: [2.04, 0.54, 0.52],
    style: heavyPlate,
  });
  hullBuilder.addBox({
    center: [0, 0.52, 2.58],
    size: [1.56, 0.26, 0.08],
    style: amberCore,
  });
  hullBuilder.addBox({
    center: [0, 0.36, 2.58],
    size: [1.14, 0.09, 0.08],
    style: cyanRail,
  });

  // Recessed central underside magnetic emitter well
  hullBuilder.addTaperedPrism({
    baseCenter: [0, 0.02, 0.1],
    height: 0.12,
    bottomRadius: [0.88, 1.12],
    topRadius: [1.04, 1.28],
    sides: 8,
    phaseAngle: Math.PI / 8,
    style: cyanRail,
    capStyle: amberCore,
  });

  // Glowing circular/octagonal turret ring bearing seated cleanly at chassis local y = 1.02..1.08m
  // (at hover offset +0.62m -> world bearing y = 1.68m)
  hullBuilder.addTaperedPrism({
    baseCenter: [0, 0.98, 0.12],
    height: 0.1,
    bottomRadius: 1.16,
    topRadius: 1.12,
    sides: 12,
    style: amberCore,
    capStyle: heavyPlate,
  });

  // Twin flanking heavy armored repulsor sponsons / hover-tread nacelles at x = ±1.75m
  // Outer span reaches x = ±2.20m -> total hull width ~4.40m, length ~4.95m
  addMirroredBox(hullBuilder, [1.75, 0.48, 0.02], [0.88, 0.64, 4.18], [0, 0, 0], citadelArmor);
  // Sloped outer trapezoidal armor shield flanks
  addMirroredBox(hullBuilder, [2.14, 0.44, 0.02], [0.16, 0.56, 3.96], [0, 0, 0.22], heavyPlate);
  // Beveled upper sponson deck cap
  addMirroredBox(hullBuilder, [1.72, 0.84, 0.06], [0.72, 0.18, 3.64], [0, 0, -0.14], heavyPlate);
  // Glowing amber-cyan lateral circuit trim rails along full sponson length
  addMirroredBox(hullBuilder, [2.2, 0.52, -0.02], [0.06, 0.12, 3.72], [0, 0, 0.22], amberCore);
  addMirroredBox(hullBuilder, [2.16, 0.32, 0.04], [0.05, 0.07, 3.44], [0, 0, 0.22], cyanRail);
  addMirroredBox(hullBuilder, [1.75, 0.94, 0.08], [0.14, 0.05, 3.28], [0, 0, 0], amberCore);

  // Forward armored sponson intake cowls & angled intake fins (z = -2.26m..-2.48m)
  addMirroredBox(hullBuilder, [1.75, 0.44, -2.24], [0.84, 0.48, 0.46], [0.28, 0, 0], heavyPlate);
  addMirroredBox(hullBuilder, [1.75, 0.36, -2.46], [0.64, 0.22, 0.12], [0.28, 0, 0], cyanRail);
  addMirroredBox(hullBuilder, [2.16, 0.56, -2.02], [0.12, 0.34, 0.72], [0.18, -0.16, 0.14], amberCore);

  // Rear sponson thruster cowls & glowing amber wake vents (z = +2.28m..+2.48m)
  addMirroredBox(hullBuilder, [1.75, 0.46, 2.28], [0.82, 0.52, 0.42], [-0.14, 0, 0], heavyPlate);
  addMirroredBox(hullBuilder, [1.75, 0.44, 2.48], [0.62, 0.24, 0.09], [0, 0, 0], amberCore);
  addMirroredBox(hullBuilder, [1.75, 0.26, 2.48], [0.5, 0.08, 0.08], [0, 0, 0], cyanRail);

  // Heavy transverse armored structural yokes bridging central hull into flanking sponsons
  addMirroredBox(hullBuilder, [1.22, 0.48, -0.96], [0.46, 0.48, 0.88], [0, 0, 0], heavyPlate);
  addMirroredBox(hullBuilder, [1.22, 0.48, 1.08], [0.46, 0.48, 0.92], [0, 0, 0], heavyPlate);

  // Recessed underside magnetic repulsor emitter wells beneath each sponson
  for (const side of [-1, 1] as const) {
    hullBuilder.addTaperedPrism({
      baseCenter: [side * 1.75, 0.02, 0.0],
      height: 0.14,
      bottomRadius: [0.36, 1.24],
      topRadius: [0.44, 1.42],
      sides: 6,
      style: amberCore,
      capStyle: cyanRail,
    });
  }

  // 2. Independent angular hexagonal beveled turret crown (local origin at bearing y = 0 -> world y = 1.68m)
  const turretBuilder = new VectorMeshBuilder();
  turretBuilder.addTaperedPrism({
    baseCenter: [0, 0.0, 0.0],
    height: 0.56,
    bottomRadius: [1.18, 1.42],
    topRadius: [0.84, 1.04],
    sides: 6,
    phaseAngle: Math.PI / 6,
    style: citadelArmor,
    capStyle: heavyPlate,
  });
  // Glowing equatorial amber-cyan turret trim collar
  turretBuilder.addTaperedPrism({
    baseCenter: [0, 0.18, 0.0],
    height: 0.12,
    bottomRadius: [1.16, 1.38],
    topRadius: [1.12, 1.32],
    sides: 6,
    phaseAngle: Math.PI / 6,
    style: amberCore,
    capStyle: citadelArmor,
  });
  // Forward armored cannon mantlet yoke & optical targeter block
  turretBuilder.addBox({
    center: [0, 0.31, -1.04],
    size: [1.22, 0.42, 0.56],
    rotation: [0.08, 0, 0],
    style: heavyPlate,
  });
  turretBuilder.addBox({
    center: [0, 0.34, -1.3],
    size: [0.86, 0.14, 0.1],
    style: cyanRail,
  });
  // Rear turret bustle counterweight & glowing capacitor fins (+Z)
  turretBuilder.addBox({
    center: [0, 0.32, 1.22],
    size: [1.34, 0.38, 0.72],
    style: heavyPlate,
  });
  turretBuilder.addBox({
    center: [0, 0.34, 1.58],
    size: [0.96, 0.16, 0.08],
    style: amberCore,
  });
  addMirroredBox(turretBuilder, [0.76, 0.44, 1.18], [0.1, 0.24, 0.64], [0, 0.12, -0.22], cyanRail);

  // Dorsal beveled commander sensor crest (world top ~0.62 + 1.06 + 0.68 = 2.36m)
  turretBuilder.addTaperedPrism({
    baseCenter: [0, 0.56, 0.12],
    height: 0.12,
    bottomRadius: [0.56, 0.68],
    topRadius: [0.36, 0.44],
    sides: 6,
    phaseAngle: Math.PI / 6,
    style: heavyPlate,
    capStyle: cyanRail,
  });

  // 3. Long unmistakable split twin-rail Seismic Cannon barrel (length ~3.2m, z = -0.35m..-3.55m)
  const cannonBuilder = new VectorMeshBuilder();
  // Heavy outer armored accelerator rails (x = ±0.34m)
  addMirroredBox(cannonBuilder, [0.34, 0.32, -1.95], [0.22, 0.28, 3.2], [0, 0, 0], heavyPlate);
  // Glowing amber dorsal rail spines
  addMirroredBox(cannonBuilder, [0.34, 0.47, -1.98], [0.09, 0.06, 3.08], [0, 0, 0], amberCore);
  // Electric cyan inner plasma channel rails
  addMirroredBox(cannonBuilder, [0.21, 0.32, -2.02], [0.06, 0.16, 3.04], [0, 0, 0], cyanRail);
  // Forward beveled muzzle brake prongs at tip (z = -3.44m)
  addMirroredBox(cannonBuilder, [0.38, 0.32, -3.42], [0.26, 0.34, 0.28], [0, 0, 0], citadelArmor);
  addMirroredBox(cannonBuilder, [0.38, 0.32, -3.54], [0.14, 0.22, 0.08], [0, 0, 0], amberCore);
  // Breech recoil yoke anchoring the twin rails inside the mantlet
  cannonBuilder.addBox({
    center: [0, 0.32, -0.46],
    size: [0.92, 0.32, 0.44],
    style: citadelArmor,
  });
  // 5 glowing amber-cyan accelerator coil ribs spanning the gap between the twin rails
  const coilZs = [-0.88, -1.46, -2.04, -2.62, -3.16] as const;
  for (let i = 0; i < coilZs.length; i++) {
    const cz = coilZs[i]!;
    cannonBuilder.addBox({
      center: [0, 0.32, cz],
      size: [0.46, 0.12, 0.11],
      style: i % 2 === 0 ? amberCore : cyanRail,
    });
  }

  return {
    hull: hullBuilder.toBufferGeometry(),
    turret: turretBuilder.toBufferGeometry(),
    cannonRails: cannonBuilder.toBufferGeometry(),
  };
}

/**
 * Pure-geometric low-hovering Tron Siege Tank visual:
 * wide low-slung armored hover-hull with twin flanking repulsor sponsons,
 * pulsing underside magnetic repulsor halos (`tronRibbonEffect`), dual wide rear
 * hover-wake ribbons, independent slewing hexagonal turret tracking live aim yaw,
 * and a 3.2m split twin-rail Seismic Cannon with sharp recoil recovery.
 */
export class SiegeMonolithForm extends BasePlayerFormVisual {
  readonly hullMesh: THREE.Mesh;
  readonly turretGroup = new THREE.Group();
  readonly turretMesh: THREE.Mesh;
  readonly cannonRecoilGroup = new THREE.Group();
  readonly cannonRailsMesh: THREE.Mesh;
  readonly repulsorHaloMeshes: THREE.Mesh[] = [];
  readonly leftTrail: LightRibbonTrail;
  readonly rightTrail: LightRibbonTrail;

  private readonly repulsorHaloMaterial: THREE.ShaderMaterial;
  private readonly leftTailLocal = new THREE.Vector3(-1.75, 0.24, 2.52);
  private readonly rightTailLocal = new THREE.Vector3(1.75, 0.24, 2.52);
  private hoverClock = 0;
  private _turretYaw = 0;
  private recoilOffset = 0;
  private recoilPitch = 0;

  constructor(options: FormVisualOptions = {}) {
    super(
      {
        id: SIEGE_MONOLITH_FORM_ID,
        groupName: 'AutonomousSiegeMonolith',
        pivotName: 'SiegeMonolithChassisPivot',
        muzzleLocal: new THREE.Vector3(0, 0.32, -3.58),
        fpPosLocal: new THREE.Vector3(0, 0.72, -0.22),
        fpLookLocal: new THREE.Vector3(0, 0.32, -26.0),
      },
      options,
    );

    const geometries = buildSiegeMonolithGeometries();
    this.hullMesh = new THREE.Mesh(geometries.hull, this.surfaceMaterial);
    this.hullMesh.name = 'SiegeTankHull';

    // Independent slewing turret mounted cleanly on the dorsal ring bearing (world y = 1.68m)
    this.turretGroup.name = 'SiegeTankTurretGroup';
    this.turretGroup.position.set(0, 1.06, 0.12);
    this.turretMesh = new THREE.Mesh(geometries.turret, this.surfaceMaterial);
    this.turretMesh.name = 'SiegeTankTurret';

    this.cannonRecoilGroup.name = 'SiegeTankCannonRecoilGroup';
    this.cannonRailsMesh = new THREE.Mesh(geometries.cannonRails, this.surfaceMaterial);
    this.cannonRailsMesh.name = 'SiegeTankTwinRailCannon';
    this.cannonRecoilGroup.add(this.cannonRailsMesh);
    this.turretGroup.add(this.turretMesh, this.cannonRecoilGroup);
    this.muzzleParent = this.cannonRecoilGroup;
    this.fpParent = this.turretGroup;

    // Pre-allocated underside magnetic repulsor halo rings (tracked before prewarm!)
    const sponsonHaloGeom = new THREE.RingGeometry(0.32, 0.92, 24);
    sponsonHaloGeom.rotateX(-Math.PI * 0.5);
    const bellyHaloGeom = new THREE.RingGeometry(0.24, 1.06, 24);
    bellyHaloGeom.rotateX(-Math.PI * 0.5);

    this.repulsorHaloMaterial = createRibbonEffectMaterial({
      mode: 'mote',
      color: 0xff7a1a,
      coreColor: 0x2cf6ff,
      intensity: 2.6,
      opacity: 0.78,
      pulseSpeed: 3.4,
      additive: true,
    });
    options.onMaterialCreated?.(this.repulsorHaloMaterial);

    const haloPlacements: ReadonlyArray<{
      name: string;
      geom: THREE.BufferGeometry;
      pos: readonly [number, number, number];
      scaleZ: number;
    }> = [
      { name: 'SiegeTankRepulsorLeft', geom: sponsonHaloGeom, pos: [-1.75, -0.04, 0.0], scaleZ: 1.55 },
      { name: 'SiegeTankRepulsorRight', geom: sponsonHaloGeom, pos: [1.75, -0.04, 0.0], scaleZ: 1.55 },
      { name: 'SiegeTankRepulsorBelly', geom: bellyHaloGeom, pos: [0, -0.05, 0.1], scaleZ: 1.25 },
    ];
    for (const h of haloPlacements) {
      const mesh = new THREE.Mesh(h.geom, this.repulsorHaloMaterial);
      mesh.name = h.name;
      mesh.position.set(h.pos[0], h.pos[1], h.pos[2]);
      mesh.scale.set(1, 1, h.scaleZ);
      mesh.frustumCulled = false;
      this.repulsorHaloMeshes.push(mesh);
      this.chassisPivot.add(mesh);
    }

    this.managedGeometries.push(
      geometries.hull,
      geometries.turret,
      geometries.cannonRails,
      sponsonHaloGeom,
      bellyHaloGeom,
    );
    this.managedMaterials.push(this.repulsorHaloMaterial);

    this.chassisPivot.position.set(0, 0.62, 0);
    this.chassisPivot.add(this.hullMesh, this.turretGroup);

    // Dual wide glowing amber-cyan rear hover-wake ribbons anchored behind each sponson
    this.leftTrail = new LightRibbonTrail({
      segments: 42,
      minSpacing: 0.52,
      color: 0xff7a1a,
      coreColor: 0x6bf8ff,
      heightScale: 0.72,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.leftTrail.mesh.name = 'SiegeTankWakeLeft';

    this.rightTrail = new LightRibbonTrail({
      segments: 42,
      minSpacing: 0.52,
      color: 0xff7a1a,
      coreColor: 0x6bf8ff,
      heightScale: 0.72,
      onMaterialCreated: options.onMaterialCreated,
    });
    this.rightTrail.mesh.name = 'SiegeTankWakeRight';
    this.trails.push(this.leftTrail, this.rightTrail);
  }

  /** Backward-compatible primary trail accessor (left sponson hover-wake). */
  get trail(): LightRibbonTrail {
    return this.leftTrail;
  }

  /** Current relative turret yaw in radians (0 = aligned with hull prow -Z). */
  get turretYaw(): number {
    return this._turretYaw;
  }

  get currentRecoilOffset(): number {
    return this.recoilOffset;
  }

  /** Kicks the split twin-rail Seismic Cannon sharply backward and pitches the hover-hull on fire. */
  triggerRecoil(): void {
    this.recoilOffset = 0.72;
    this.recoilPitch = 0.048;
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    this.hoverClock += safeDt;
    const t = elapsedSec ?? this.hoverClock;

    orientFormGroup(this.group, state.position, state.yaw, state.surfaceNormal);

    // Smooth low-hover glide bob (y = 0.62 + sin(t * 2.8) * 0.08) + gentle banking & recoil pitch
    const hoverY = 0.62 + Math.sin(t * 2.8) * 0.08;
    const speedPitch = clampScalar(-state.forwardSpeed * 0.0012, -0.05, 0.05);
    this.chassisPivot.position.set(0, hoverY, 0);
    this.chassisPivot.rotation.set(
      state.pitchAngle * 0.45 + speedPitch + this.recoilPitch,
      0,
      state.bankAngle * 0.65,
    );

    // Smooth independent turret slewing toward live world aimYaw (or recentering forward)
    const targetRelYaw =
      state.aimYaw !== undefined && Number.isFinite(state.aimYaw)
        ? wrapSignedAngle(state.aimYaw - state.yaw)
        : 0;
    const yawDelta = wrapSignedAngle(targetRelYaw - this._turretYaw);
    this._turretYaw = wrapSignedAngle(this._turretYaw + yawDelta * expDampFactor(10.5, safeDt));
    this.turretGroup.rotation.y = this._turretYaw;

    // Split twin-rail cannon recoil & hull kick elastic recovery
    if (this.recoilOffset > 1e-4) {
      this.recoilOffset *= Math.exp(-6.2 * safeDt);
      if (this.recoilOffset < 1e-4) this.recoilOffset = 0;
    }
    if (this.recoilPitch > 1e-4) {
      this.recoilPitch *= Math.exp(-7.5 * safeDt);
      if (this.recoilPitch < 1e-4) this.recoilPitch = 0;
    }
    this.cannonRecoilGroup.position.z = this.recoilOffset;

    // Pulse underside magnetic repulsor halo rings
    const pulse = 0.94 + Math.sin(t * 6.4) * 0.09 + (state.boosting ? 0.18 : 0);
    for (let i = 0; i < this.repulsorHaloMeshes.length; i++) {
      const halo = this.repulsorHaloMeshes[i]!;
      const baseZ = i < 2 ? 1.55 : 1.25;
      halo.scale.set(pulse, 1, baseZ * pulse);
    }
    if (this.repulsorHaloMaterial.uniforms['uTime']) {
      this.repulsorHaloMaterial.uniforms['uTime'].value = t;
    }
    if (this.repulsorHaloMaterial.uniforms['uOpacity']) {
      this.repulsorHaloMaterial.uniforms['uOpacity'].value = state.boosting ? 0.95 : 0.74;
    }

    this.group.updateMatrixWorld(true);
    this.updateSingleTrail(
      this.leftTrail,
      this.leftTailLocal,
      safeDt,
      state,
      t,
      state.surfaceNormal,
    );
    this.updateSingleTrail(
      this.rightTrail,
      this.rightTailLocal,
      safeDt,
      state,
      t,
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
    'Monumental low-hovering armored Tron siege tank with 50% damage reduction, twin repulsor sponsons, slewing split-rail turret, 32° slope glide, and 16m-radius Seismic Cannon.',
  controlHint: 'WASD Hover-Tank (50% Armor) · SHIFT Surge · LMB Seismic Cannon',
  weaponLabel: 'SEISMIC CANNON',
  unlockSource: 'factionGift',
  morphEnergyCost: 22,
  morphLockoutSec: 1.4,
  cruiseSpeed: 28,
  boostSpeed: 40,
  jumpImpulse: 0,
  collisionRadius: 1.9,
  headClearance: 2.65,
  damageMultiplier: 0.5,
  cameraTrailDist: 10.6,
  cameraTrailHeight: 3.9,
  cameraLookAhead: 12.0,
  cameraBaseFov: 60,
  cameraBoostFov: 70,
};

/** Factory creating the heavy armored low-hovering Tron Siege Tank PlayerFormDefinition. */
export function createSiegeMonolithFormDefinition(): PlayerFormDefinition {
  return definePlayerForm(SIEGE_MONOLITH_FORM_SPEC, SiegeMonolithForm);
}
