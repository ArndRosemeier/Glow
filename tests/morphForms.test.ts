import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { computeLightCycleSynthParams } from '../src/audio/audioEngine.ts';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { FactionSystem } from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  ALL_PLAYER_FORM_IDS,
  BeamCutterSystem,
  CameraRig,
  CycleController,
  DeltaWingForm,
  EnergyBoltSystem,
  EnergyPool,
  FormRegistry,
  HoverPrismForm,
  MORPH_COOLDOWN_SEC,
  MORPH_ENERGY_COST,
  MORPH_LOCKOUT_SEC,
  MorphFlashEffect,
  SEISMIC_BLAST_RADIUS,
  SeismicCannonSystem,
  SiegeMonolithForm,
  TargetingSystem,
  VectorCycleForm,
  buildDeltaWingGeometry,
  buildHoverPrismGeometries,
  buildSiegeMonolithGeometries,
  buildVectorCycleGeometries,
  computeSeismicFalloffDamage,
  createDeltaWingFormDefinition,
  createHoverPrismFormDefinition,
  createSiegeMonolithFormDefinition,
  createVectorCycleFormDefinition,
  type PlayerFormId,
  type PlayerInputState,
  type SurfaceSample,
  type TargetableEntity,
  type WorldHit,
  type WorldQuery,
} from '../src/player/index.ts';
import {
  CANONICAL_SHADER_IDS,
  createCircuitAbyssMaterial,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';

function emptyInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    ...overrides,
  };
}

function createTestWorld(options: {
  floorY?: number;
  ceilingY?: number | null;
  abyss?: boolean;
  slopeDeg?: number;
  wallAtZ?: number;
  raycast?: WorldQuery['raycast'];
} = {}): WorldQuery {
  const floorY = options.floorY ?? 0;
  const slopeRad = ((options.slopeDeg ?? 0) * Math.PI) / 180;
  const ny = Math.cos(slopeRad);
  const nz = Math.sin(slopeRad);

  return {
    sampleSurface(_x: number, z: number): SurfaceSample {
      if (options.abyss) {
        return {
          height: -60,
          normal: new THREE.Vector3(0, 1, 0),
          surfaceType: 'abyss',
          slope: 0,
          biomeId: 'subgrid-abyss',
        };
      }
      const slopeHeight = slopeRad !== 0 ? floorY + Math.max(0, -z) * Math.tan(slopeRad) : floorY;
      return {
        height: slopeHeight,
        normal: new THREE.Vector3(0, ny, nz).normalize(),
        surfaceType: 'plate',
        slope: Math.tan(slopeRad),
        biomeId: 'origami-reach',
      };
    },
    sampleCeiling:
      options.ceilingY !== undefined && options.ceilingY !== null
        ? () => ({
            height: options.ceilingY!,
            normal: new THREE.Vector3(0, -1, 0),
            sourceId: 'test-vault-roof',
          })
        : undefined,
    resolveHorizontalCollision:
      options.wallAtZ !== undefined
        ? (_x, _y, z, radius) => {
            const minZ = options.wallAtZ! + radius;
            if (z < minZ) {
              return {
                pushX: 0,
                pushZ: minZ - z,
                normalX: 0,
                normalZ: 1,
              };
            }
            return null;
          }
        : undefined,
    raycast: options.raycast ?? (() => null),
  };
}

describe('Phase 6A: All 4 Pure-Geometric Form Meshes & Registry', () => {
  it('passes auditGeometry with 0 defects across all 4 form meshes and registers all 4 slots cleanly', () => {
    const cycleGeoms = buildVectorCycleGeometries();
    const prismGeoms = buildHoverPrismGeometries();
    const deltaGeom = buildDeltaWingGeometry();
    const siegeGeoms = buildSiegeMonolithGeometries();

    const audited: Array<[string, THREE.BufferGeometry]> = [
      ['cycle.chassis', cycleGeoms.chassis],
      ['cycle.frontWheel', cycleGeoms.frontWheel],
      ['cycle.rearWheel', cycleGeoms.rearWheel],
      ['hover_prism.core', prismGeoms.core],
      ['hover_prism.innerGyro', prismGeoms.innerGyro],
      ['hover_prism.outerGyro', prismGeoms.outerGyro],
      ['delta_wing.hull', deltaGeom],
      ['siege_monolith.hull', siegeGeoms.hull],
      ['siege_monolith.turret', siegeGeoms.turret],
      ['siege_monolith.cannonRails', siegeGeoms.cannonRails],
    ];

    // Verify wide low-slung hover-hull silhouette (~4.4m wide x ~5.2m long)
    siegeGeoms.hull.computeBoundingBox();
    const hullSize = siegeGeoms.hull.boundingBox!.getSize(new THREE.Vector3());
    expect(hullSize.x).toBeGreaterThan(4.1);
    expect(hullSize.x).toBeLessThan(4.8);
    expect(hullSize.z).toBeGreaterThan(4.9);
    expect(hullSize.z).toBeLessThan(5.6);

    for (const [label, geom] of audited) {
      const report = auditGeometry(geom, { maxTriangles: 10_000 });
      expect(report.issues, `${label} geometry issues`).toEqual([]);
      expect(report.ok, `${label} ok`).toBe(true);
      expect(report.nonFiniteCount, `${label} nonFinite`).toBe(0);
      expect(report.badNormalCount, `${label} badNormals`).toBe(0);
      expect(report.degenerateTriangleCount, `${label} degenerate`).toBe(0);
      geom.dispose();
    }

    const registry = new FormRegistry();
    registry.register(createVectorCycleFormDefinition());
    registry.register(createHoverPrismFormDefinition());
    registry.register(createDeltaWingFormDefinition());
    registry.register(createSiegeMonolithFormDefinition());

    expect(registry.count).toBe(4);
    expect(registry.getBySlot(1)?.id).toBe('cycle');
    expect(registry.getBySlot(2)?.id).toBe('hover_prism');
    expect(registry.getBySlot(3)?.id).toBe('delta_wing');
    expect(registry.getBySlot(4)?.id).toBe('siege_monolith');
    const siegeDef = registry.get('siege_monolith');
    expect(siegeDef.damageMultiplier).toBe(0.5);
    expect(siegeDef.headClearance).toBeCloseTo(2.65, 3);
    expect(siegeDef.cameraTrailDist).toBeCloseTo(10.6, 3);
    expect(siegeDef.cameraTrailHeight).toBeCloseTo(3.9, 3);
  });

  it('animates Hover Prism gyros, Delta Wing 3 muzzles, low-hover Tron Siege Tank turret/recoil/halos, and MorphFlashEffect cleanly', () => {
    const trackedMaterials: THREE.ShaderMaterial[] = [];
    const onMaterialCreated = (m: THREE.ShaderMaterial) => trackedMaterials.push(m);
    const sharedSurface = createVectorSurfaceMaterial();

    const prism = new HoverPrismForm({ surfaceMaterial: sharedSurface, onMaterialCreated });
    const delta = new DeltaWingForm({ surfaceMaterial: sharedSurface, onMaterialCreated });
    const siege = new SiegeMonolithForm({ surfaceMaterial: sharedSurface, onMaterialCreated });
    const flash = new MorphFlashEffect({ onMaterialCreated });
    const cycle = new VectorCycleForm({ surfaceMaterial: sharedSurface, onMaterialCreated });

    // Every tracked material uses the canonical tronRibbonEffect shader (includes Siege repulsor halos + dual wake trails)
    expect(trackedMaterials.length).toBeGreaterThanOrEqual(8);
    for (const mat of trackedMaterials) {
      expect(mat.name).toBe('tronRibbonEffect');
    }

    // Siege Monolith has zero walking legs, 3 magnetic repulsor halos, and dual rear hover-wake ribbons
    expect('legMeshes' in siege).toBe(false);
    expect(siege.repulsorHaloMeshes.length).toBe(3);
    expect(siege.leftTrail).toBeDefined();
    expect(siege.rightTrail).toBeDefined();

    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 2, 0) });
    const state = controller.getState();

    // Hover Prism gyro counter-rotation
    prism.update(0.05, state, 0.05);
    expect(prism.innerGyroMesh.rotation.y).toBeGreaterThan(0);
    expect(prism.outerGyroMesh.rotation.y).toBeLessThan(0);

    // Delta Wing 3 secondary muzzles (center + twin wingtips)
    delta.update(0.05, state, 0.05);
    const muzzles: THREE.Vector3[] = [];
    delta.getSecondaryMuzzles(muzzles);
    expect(muzzles.length).toBe(3);
    expect(Math.abs(muzzles[1]!.x - muzzles[2]!.x)).toBeGreaterThan(3.5);

    // Low-hover Tron Siege Tank: smooth hover bob, independent turret slewing, live rotated muzzle, and twin-rail recoil
    siege.update(0.05, { ...state, aimYaw: 0 }, 0.05);
    expect(siege.chassisPivot.position.y).toBeGreaterThan(0.5);
    expect(siege.chassisPivot.position.y).toBeLessThan(0.75);
    const forwardMuzzle = siege.getMuzzleWorldPosition(new THREE.Vector3());

    // Slew turret +PI/2 (left, -X) and verify muzzle swings cleanly to -X
    for (let i = 0; i < 20; i++) {
      siege.update(0.05, { ...state, aimYaw: Math.PI * 0.5 }, 0.1 + i * 0.05);
    }
    expect(siege.turretYaw).toBeGreaterThan(1.2);
    expect(siege.turretGroup.rotation.y).toBeCloseTo(siege.turretYaw, 5);
    const slewedMuzzle = siege.getMuzzleWorldPosition(new THREE.Vector3());
    expect(slewedMuzzle.x).toBeLessThan(forwardMuzzle.x - 2.4);

    // Trigger split twin-rail recoil kick & verify recovery
    siege.triggerRecoil();
    expect(siege.currentRecoilOffset).toBeGreaterThan(0.6);
    siege.update(0.05, { ...state, aimYaw: Math.PI * 0.5 }, 1.2);
    expect(siege.currentRecoilOffset).toBeLessThan(0.72);
    expect(siege.cannonRecoilGroup.position.z).toBeGreaterThan(0);

    // MorphFlashEffect expands 0.6 -> 5.4 over 0.42s and fades cleanly to inactive
    flash.trigger(new THREE.Vector3(0, 2, 0), 0xff3ea5);
    expect(flash.isActive).toBe(true);
    expect(flash.currentScale).toBeCloseTo(0.6, 2);
    flash.update(0.05, 0.05);
    expect(flash.currentScale).toBeGreaterThan(1.0);
    for (let i = 0; i < 10; i++) {
      flash.update(0.05, 0.1 + i * 0.05);
    }
    expect(flash.isActive).toBe(false);

    cycle.setVisible(false);
    expect(cycle.group.visible).toBe(false);

    prism.dispose();
    delta.dispose();
    siege.dispose();
    flash.dispose();
    cycle.dispose();
    sharedSurface.dispose();
  });
});

describe('Phase 6A: On-the-Fly Morphing, Lockout, Momentum & Indoor Ceiling Clamping', () => {
  it('enforces 22 E cost, 1.4s lockout, 0.45s cooldown, insufficient energy rejection, and momentum carryover', () => {
    const onFormMorph = vi.fn();
    const world = createTestWorld({ floorY: 0 });
    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: { onFormMorph },
    });

    // Build forward speed in Cycle before morphing
    controller.setForwardSpeed(40);
    const r1 = controller.tryMorph('hover_prism', world);
    expect(r1.ok).toBe(true);
    expect(controller.activeFormId).toBe('hover_prism');
    expect(controller.energyPool.energy).toBeCloseTo(100 - MORPH_ENERGY_COST, 4);
    expect(controller.energyPool.lockoutRemaining).toBeCloseTo(MORPH_LOCKOUT_SEC, 4);
    expect(controller.morphCooldownRemaining).toBeCloseTo(MORPH_COOLDOWN_SEC, 4);
    expect(controller.speed).toBeGreaterThan(35);
    expect(onFormMorph).toHaveBeenCalledTimes(1);

    // Same-form morph rejected cleanly
    const same = controller.tryMorph('hover_prism', world);
    expect(same.ok).toBe(false);
    expect(same.reason).toBe('same_form');

    // Immediate morph blocked by 0.45s cooldown
    const duringCd = controller.tryMorph('delta_wing', world);
    expect(duringCd.ok).toBe(false);
    expect(duringCd.reason).toBe('cooldown');

    // Advance past 0.45s cooldown -> morph into Delta Wing succeeds & enforces >= 42 m/s airspeed + lift
    for (let i = 0; i < 12; i++) {
      controller.update(0.04, emptyInput(), world);
    }
    const yBeforeDelta = controller.position.y;
    const r2 = controller.tryMorph('delta_wing', world);
    expect(r2.ok).toBe(true);
    expect(controller.activeFormId).toBe('delta_wing');
    expect(controller.speed).toBeGreaterThanOrEqual(42);
    expect(controller.position.y).toBeGreaterThan(yBeforeDelta + 1.5);

    // Drain energy below 22 E and wait out cooldown -> insufficient_energy rejection
    controller.energyPool.trySpend(controller.energyPool.energy - 10, 2.0);
    for (let i = 0; i < 12; i++) {
      controller.update(0.04, emptyInput(), world);
    }
    const lowEnergy = controller.tryMorph('siege_monolith', world);
    expect(lowEnergy.ok).toBe(false);
    expect(lowEnergy.reason).toBe('insufficient_energy');
    expect(controller.activeFormId).toBe('delta_wing');
  });

  it('safely clamps indoor morph height below ceiling clearance without clipping', () => {
    const indoorWorld = createTestWorld({ floorY: 0, ceilingY: 5.0 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });

    // Morph to Delta Wing indoors: +2.6m lift must clamp below ceilingY - 1.75m = 3.25m
    const toDelta = controller.tryMorph('delta_wing', indoorWorld, { free: true });
    expect(toDelta.ok).toBe(true);
    expect(controller.position.y + 1.75).toBeLessThanOrEqual(5.0 + 1e-4);

    // Morph to low-hovering Siege Tank (headClearance 2.65m) indoors: must clamp <= 5.0 - 2.65 = 2.35m
    const toSiege = controller.tryMorph('siege_monolith', indoorWorld, { free: true });
    expect(toSiege.ok).toBe(true);
    expect(controller.position.y + 2.65).toBeLessThanOrEqual(5.0 + 1e-4);
    expect(controller.position.y).toBeGreaterThanOrEqual(0);
  });
});

describe('Phase 6A: Four Form Movement Solvers & Siege Armor', () => {
  it('Hover Prism ascends, descends, respects ceilings, and glides freely over abyss chasms', () => {
    const indoorWorld = createTestWorld({ floorY: 0, ceilingY: 12.0 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    controller.tryMorph('hover_prism', indoorWorld, { free: true });

    // Ascend with Space up to ceiling clamp (12 - 2.35 = 9.65m)
    for (let i = 0; i < 40; i++) {
      controller.update(0.03, emptyInput({ jump: true }), indoorWorld);
    }
    expect(controller.position.y).toBeGreaterThan(7.0);
    expect(controller.position.y + 2.35).toBeLessThanOrEqual(12.0 + 1e-3);

    // Descend with C/Ctrl down to soft repulsor cushion (>= 1.35m)
    for (let i = 0; i < 40; i++) {
      controller.update(0.03, emptyInput({ descend: true }), indoorWorld);
    }
    expect(controller.position.y).toBeGreaterThanOrEqual(1.34);
    expect(controller.position.y).toBeLessThan(2.5);

    // Glide cleanly over abyss chasm without falling to DEREZZ_Y
    const abyssWorld = createTestWorld({ abyss: true });
    controller.position.set(0, 15, 0);
    controller.velocity.set(0, 0, 0);
    for (let i = 0; i < 40; i++) {
      controller.update(0.03, emptyInput({ forward: true }), abyssWorld);
    }
    expect(controller.position.y).toBeGreaterThan(14.5);
    expect(controller.position.z).toBeLessThan(-20);
    expect(controller.isGameOver).toBe(false);
  });

  it('Delta Wing uses W/S throttle & airbrake (32..56..92 m/s), Space/C climb & dive, and deflects safely off floor/ceiling/walls', () => {
    const world = createTestWorld({ floorY: 0, ceilingY: 40, wallAtZ: -180 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 14, 0) });
    controller.tryMorph('delta_wing', world, { free: true });

    // W forward throttle accelerates cleanly to ~56 m/s without unintended climb
    for (let i = 0; i < 30; i++) {
      controller.update(0.03, emptyInput({ forward: true }), world);
    }
    expect(controller.speed).toBeGreaterThan(53);
    expect(controller.speed).toBeLessThanOrEqual(56.5);
    expect(Math.abs(controller.getState().pitchAngle)).toBeLessThan(0.06);

    // S airbrake slows down tactically toward 32 m/s for tight turns without unintended dive
    for (let i = 0; i < 40; i++) {
      controller.update(0.03, emptyInput({ backward: true }), world);
    }
    expect(controller.speed).toBeLessThan(34);
    expect(controller.speed).toBeGreaterThanOrEqual(31.5);
    expect(Math.abs(controller.getState().pitchAngle)).toBeLessThan(0.06);

    // Space climbs cleanly (pitch > 0, Y rises)
    const yBeforeClimb = controller.position.y;
    for (let i = 0; i < 15; i++) {
      controller.update(0.03, emptyInput({ forward: true, jump: true }), world);
    }
    expect(controller.speed).toBeGreaterThanOrEqual(42);
    expect(controller.position.y).toBeGreaterThan(yBeforeClimb + 4);

    // Shift afterburner surges toward 92 m/s while C/Ctrl dives cleanly
    const yPeak = controller.position.y;
    for (let i = 0; i < 18; i++) {
      controller.update(0.03, emptyInput({ descend: true, boost: true }), world);
    }
    expect(controller.speed).toBeGreaterThan(74);
    expect(controller.position.y).toBeLessThan(yPeak);

    // Dive into floor & fly into wall: floor skim cushion + glancing wall deflection keep Delta Wing alive & airborne
    controller.position.set(0, 4, -175);
    for (let i = 0; i < 20; i++) {
      controller.update(0.03, emptyInput({ descend: true, left: true }), world);
    }
    expect(controller.position.y).toBeGreaterThanOrEqual(1.39);
    expect(controller.position.z).toBeGreaterThanOrEqual(-180 + 1.84);
    expect(controller.speed).toBeGreaterThanOrEqual(41.5);
    expect(controller.isGameOver).toBe(false);

    // Verify all 4 Form Strip control hints stay crisp and compact with zero ellipsis truncation risk
    const defs = [
      createVectorCycleFormDefinition(),
      createHoverPrismFormDefinition(),
      createDeltaWingFormDefinition(),
      createSiegeMonolithFormDefinition(),
    ];
    for (const def of defs) {
      expect(def.controlHint.length).toBeLessThanOrEqual(48);
      expect(def.weaponLabel.length + def.controlHint.length).toBeLessThanOrEqual(59);
    }
    const deltaDef = defs[2]!;
    expect(deltaDef.controlHint).toContain('W/S Speed');
    expect(deltaDef.controlHint).toContain('SPACE/C Pitch');
  });

  it('Siege Monolith climbs 32° slopes effortlessly and applies exact 50% damage reduction', () => {
    const slopeWorld = createTestWorld({ floorY: 0, slopeDeg: 32 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    controller.tryMorph('siege_monolith', slopeWorld, { free: true });

    for (let i = 0; i < 60; i++) {
      controller.update(0.03, emptyInput({ forward: true }), slopeWorld);
    }
    // Climbed cleanly up the 32° slope (z < -20 -> height > 12m)
    expect(controller.position.z).toBeLessThan(-20);
    expect(controller.position.y).toBeGreaterThan(12);
    expect(controller.grounded).toBe(true);

    // Exact 50% armor damage reduction (40 raw DMG -> 20 effective DMG -> 80 remaining integrity)
    const onDamage = vi.fn();
    const armored = new CycleController({ callbacks: { onDamage } });
    armored.tryMorph('siege_monolith', createTestWorld(), { free: true });
    armored.applyDamage(40);
    expect(armored.integrity).toBe(80);
    expect(onDamage).toHaveBeenCalledWith(20, 80);
  });
});

describe('Phase 6A: Four Distinct Weapons (Beam Cutter, Shatter Salvo, Seismic Cannon)', () => {
  it('Beam Cutter drains 24 E/s, reflects off mirror surfaces (segments >= 2), and applies +25% bank-shot DPS', () => {
    const mirrorWorld: WorldQuery = {
      sampleSurface: () => ({
        height: 0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'plate',
        slope: 0,
        biomeId: 'lattice',
      }),
      raycast: (origin, dir, maxDist): WorldHit | null => {
        // Angled 45° mirror plane at z = -10 reflecting -Z rays toward +X
        if (dir.z < -0.5 && origin.z > -10) {
          const t = (-10 - origin.z) / dir.z;
          if (t > 0 && t <= maxDist) {
            return {
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2),
              distance: t,
              structureId: 'mirror-panel',
              surfaceClass: 'mirror',
            };
          }
        }
        // Destructible target sitting at x = 12 along reflected +X path
        if (dir.x > 0.5 && origin.x < 12) {
          const t = (12 - origin.x) / dir.x;
          if (t > 0 && t <= maxDist) {
            return {
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(-1, 0, 0),
              distance: t,
              structureId: 'target-pillar',
              surfaceClass: 'destructible',
            };
          }
        }
        return null;
      },
    };

    const directWorld: WorldQuery = {
      ...mirrorWorld,
      raycast: (origin, dir, maxDist): WorldHit | null => {
        const t = (-10 - origin.z) / dir.z;
        if (t > 0 && t <= maxDist) {
          return {
            point: origin.clone().addScaledVector(dir, t),
            normal: new THREE.Vector3(0, 0, 1),
            distance: t,
            structureId: 'target-pillar',
            surfaceClass: 'destructible',
          };
        }
        return null;
      },
    };

    const poolBank = new EnergyPool({ maxEnergy: 100 });
    let bankDamage = 0;
    const onReflect = vi.fn();
    const bankBeam = new BeamCutterSystem({
      energyPool: poolBank,
      onMirrorReflect: onReflect,
      onBeamDamage: (_hit, _dir, dmg) => {
        bankDamage += dmg;
      },
    });

    const poolDirect = new EnergyPool({ maxEnergy: 100 });
    let directDamage = 0;
    const directBeam = new BeamCutterSystem({
      energyPool: poolDirect,
      onBeamDamage: (_hit, _dir, dmg) => {
        directDamage += dmg;
      },
    });

    const muzzle = new THREE.Vector3(0, 2, 0);
    const dir = new THREE.Vector3(0, 0, -1);

    let lastBankRes = bankBeam.update(0.04, true, muzzle, muzzle, dir, mirrorWorld);
    directBeam.update(0.04, true, muzzle, muzzle, dir, directWorld);
    for (let i = 0; i < 14; i++) {
      lastBankRes = bankBeam.update(0.04, true, muzzle, muzzle, dir, mirrorWorld);
      directBeam.update(0.04, true, muzzle, muzzle, dir, directWorld);
    }

    // Total elapsed = 15 * 0.04 = 0.60s -> drained 24 * 0.6 = 14.4 E
    expect(poolBank.energy).toBeCloseTo(100 - 14.4, 2);
    expect(lastBankRes.active).toBe(true);
    expect(lastBankRes.segmentCount).toBeGreaterThanOrEqual(2);
    expect(lastBankRes.bounces).toBeGreaterThanOrEqual(1);
    expect(onReflect).toHaveBeenCalled();

    // Bank-shot damage is exactly +25% higher than direct beam DPS
    expect(directDamage).toBeGreaterThan(35);
    expect(bankDamage / directDamage).toBeCloseTo(1.25, 3);

    bankBeam.dispose();
    directBeam.dispose();
  });

  it('Delta Wing Multi-Lock Shatter Salvo locks up to 3 targets and launches 3 synchronized bolts', () => {
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.2, 500);
    camera.position.set(0, 6, 10);
    camera.lookAt(0, 6, -40);
    camera.updateMatrixWorld();

    const makeTarget = (id: string, x: number, z: number): TargetableEntity => ({
      id,
      label: id.toUpperCase(),
      kind: 'enforcer',
      accentColor: '#ff3a5c',
      position: new THREE.Vector3(x, 6, z),
      velocity: new THREE.Vector3(0, 0, 0),
      hp: 80,
      maxHp: 80,
      hostile: true,
      hitRadius: 2.0,
    });

    const targets: TargetableEntity[] = [
      makeTarget('enf-1', -6, -35),
      makeTarget('enf-2', 0, -40),
      makeTarget('enf-3', 7, -38),
      makeTarget('enf-4', 2, -60),
    ];

    const targeting = new TargetingSystem();
    const playerPos = new THREE.Vector3(0, 6, 0);
    const snap = targeting.update(camera, playerPos, 165, targets, { multiLockCount: 3 });
    expect(snap.locked).not.toBeNull();
    expect(snap.secondaryLocks?.length).toBe(2);

    const acquired = targeting.acquireMultiLockTargets(camera, playerPos, 3, 24);
    expect(acquired.length).toBe(3);

    const pool = new EnergyPool({ maxEnergy: 100 });
    const bolts = new EnergyBoltSystem({ energyPool: pool });
    const world = createTestWorld();
    const muzzles = [
      new THREE.Vector3(0, 6, -2),
      new THREE.Vector3(-2.2, 6, 0),
      new THREE.Vector3(2.2, 6, 0),
    ];
    const launched = bolts.tryFireSalvo(
      muzzles,
      camera.position,
      new THREE.Vector3(0, 0, -1),
      world,
      {
        targets: acquired.map((t) => ({ id: t.id, aimPoint: t.position.clone() })),
      },
    );

    expect(launched).toBe(3);
    expect(bolts.activeBoltCount).toBe(3);
    expect(pool.energy).toBeCloseTo(84, 4);
    expect(pool.lockoutRemaining).toBeCloseTo(0.9, 4);

    bolts.dispose();
  });

  it('Seismic Cannon detonates a 16m radial blast hitting multiple destructibles & actors with falloff damage', () => {
    expect(computeSeismicFalloffDamage(0)).toBe(110);
    expect(computeSeismicFalloffDamage(SEISMIC_BLAST_RADIUS)).toBe(45);
    expect(computeSeismicFalloffDamage(SEISMIC_BLAST_RADIUS + 0.5)).toBe(0);

    // Real SectorManager + ActorSystem spatial radius integration
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial();
    const abyssMat = createCircuitAbyssMaterial();
    const deltaLog = new SectorDeltaLog();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial: surfaceMat,
      abyssMaterial: abyssMat,
      deltaLog,
      seed: 42019,
      streamRadius: 1,
    });
    sectorManager.warmupAround(0, 0, 1);

    const destruction = new DestructionSystem({
      scene,
      sectorManager,
      surfaceMaterial: surfaceMat,
    });
    const factionSystem = new FactionSystem();
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial: surfaceMat });
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem,
      surfaceMaterial: surfaceMat,
    });

    // Stage 3 actors right near the player and pick a destructible cluster
    const origin = new THREE.Vector3(0, 4, 0);
    actorSystem.stageFactionDemo(origin, 0);
    const nearbyDest = sectorManager.getNearbyDestructible(origin, 160, false);
    expect(nearbyDest).not.toBeNull();

    const destructiblesInBlast = sectorManager.getDestructiblesInRadius(
      nearbyDest!.position,
      SEISMIC_BLAST_RADIUS,
    );
    expect(destructiblesInBlast.length).toBeGreaterThanOrEqual(1);
    expect(destructiblesInBlast.some((d) => d.id === nearbyDest!.id)).toBe(true);

    // Stage actors around a blast center and verify getActorsInRadius catches multiple actors
    const actors = actorSystem.getTargetableActors();
    expect(actors.length).toBeGreaterThanOrEqual(2);
    const blastCenter = actors[0]!.position.clone();
    const actorsInBlast = actorSystem.getActorsInRadius(blastCenter, SEISMIC_BLAST_RADIUS * 2.5);
    expect(actorsInBlast.length).toBeGreaterThanOrEqual(2);

    // Fire a Seismic Cannon shell into a nearby wall and verify detonation + shockwave
    const pool = new EnergyPool({ maxEnergy: 100 });
    const onDetonate = vi.fn();
    const cannon = new SeismicCannonSystem({ energyPool: pool, onDetonate });
    const wallWorld = createTestWorld({
      raycast: (o, d, maxD) => {
        if (d.z >= -1e-4) return null;
        const t = (-14 - o.z) / d.z;
        if (t > 0 && t <= maxD) {
          return {
            point: o.clone().addScaledVector(d, t),
            normal: new THREE.Vector3(0, 0, 1),
            distance: t,
          };
        }
        return null;
      },
    });

    expect(
      cannon.tryFire(
        new THREE.Vector3(0, 3, 0),
        new THREE.Vector3(0, 3, 2),
        new THREE.Vector3(0, 0, -1),
        wallWorld,
      ),
    ).toBe(true);
    expect(pool.energy).toBeCloseTo(76, 4);
    expect(pool.lockoutRemaining).toBeCloseTo(1.35, 4);

    for (let i = 0; i < 16; i++) {
      cannon.update(0.025, wallWorld, i * 0.025);
    }
    expect(onDetonate).toHaveBeenCalledTimes(1);
    expect(onDetonate.mock.calls[0]![0].radius).toBe(SEISMIC_BLAST_RADIUS);
    expect(cannon.activeShockwaveCount).toBe(1);

    cannon.dispose();
    actorSystem.dispose();
    quantaSystem.dispose();
    destruction.dispose();
    sectorManager.dispose();
    surfaceMat.dispose();
    abyssMat.dispose();
  });
});

describe('Phase 6A: Multi-Form Synth Audio, Adaptive Camera & Canonical Shader Invariant', () => {
  it('produces distinct finite <= 3400 Hz synth parameters for all 4 forms and preserves exact 4 canonical shaders', () => {
    const profiles = ALL_PLAYER_FORM_IDS.map((formId) => ({
      formId,
      params: computeLightCycleSynthParams({
        speed: 32,
        maxSpeed: 56,
        boosting: false,
        grounded: formId === 'cycle' || formId === 'siege_monolith',
        active: true,
        formId,
      }),
    }));

    const subFreqs = new Set<number>();
    for (const { formId, params } of profiles) {
      for (const [k, val] of Object.entries(params)) {
        expect(Number.isFinite(val), `${formId}.${k} finite`).toBe(true);
      }
      expect(params.ceilingFreq, `${formId} ceilingFreq <= 3400`).toBeLessThanOrEqual(3400);
      subFreqs.add(Math.round(params.subFreq));
    }

    // All 4 forms produce distinct fundamental frequency signatures
    expect(subFreqs.size).toBe(4);
    const siegeSub = profiles.find((p) => p.formId === 'siege_monolith')!.params.subFreq;
    const prismSub = profiles.find((p) => p.formId === 'hover_prism')!.params.subFreq;
    expect(siegeSub).toBeLessThan(prismSub);

    // Adaptive CameraRig frames Siege Monolith higher than Vector Cycle
    const world = createTestWorld({ floorY: 0 });
    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1200);
    const rig = new CameraRig(cam, { initialZoom: 1.0 });
    const ctrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    const cycleDef = createVectorCycleFormDefinition();
    const siegeDef = createSiegeMonolithFormDefinition();
    rig.update(0.016, ctrl.getState(), world, undefined, cycleDef);
    const cycleCamY = cam.position.y;
    ctrl.tryMorph('siege_monolith', world, { free: true });
    rig.reset();
    rig.update(0.016, ctrl.getState(), world, undefined, siegeDef);
    expect(cam.position.y).toBeGreaterThan(cycleCamY + 1.0);

    // Exact 4 canonical shaders preserved
    expect(defaultShaderRegistry.count).toBe(4);
    expect(defaultShaderRegistry.listIds()).toEqual([...CANONICAL_SHADER_IDS]);
  });

  it('keeps all 4 form synth profiles finite even with NaN/Infinity inputs', () => {
    for (const formId of ALL_PLAYER_FORM_IDS as readonly PlayerFormId[]) {
      const weird = computeLightCycleSynthParams({
        speed: Number.NaN,
        maxSpeed: Number.POSITIVE_INFINITY,
        boosting: true,
        grounded: false,
        active: true,
        formId,
      });
      for (const v of Object.values(weird)) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(weird.ceilingFreq).toBeLessThanOrEqual(3400);
    }
  });
});
