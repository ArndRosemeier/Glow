import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  CameraRig,
  CycleController,
  DEREZZ_Y,
  EnergyBoltSystem,
  EnergyPool,
  FormRegistry,
  VECTOR_CYCLE_FORM_ID,
  VectorCycleForm,
  buildVectorCycleGeometries,
  createVectorCycleFormDefinition,
  type PlayerInputState,
  type SurfaceSample,
  type WorldHit,
  type WorldQuery,
} from '../src/player/index.ts';
import { AudioEngine } from '../src/audio/index.ts';
import { GlowHud, SettingsStore } from '../src/ui/index.ts';

function emptyInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    fire: false,
    ...overrides,
  };
}

function createFlatWorld(
  options: {
    height?: number;
    surfaceType?: SurfaceSample['surfaceType'];
    biomeId?: string;
    abyssAfterZ?: number;
    hitWallZ?: number;
  } = {},
): WorldQuery {
  const height = options.height ?? 0;
  const surfaceType = options.surfaceType ?? 'highway';
  const biomeId = options.biomeId ?? 'neon-artery';

  return {
    sampleSurface(_x: number, z: number): SurfaceSample {
      if (options.abyssAfterZ !== undefined && z < options.abyssAfterZ) {
        return {
          height: -40,
          normal: new THREE.Vector3(0, 1, 0),
          surfaceType: 'abyss',
          slope: 0,
          biomeId: 'subgrid-abyss',
        };
      }
      return {
        height,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType,
        slope: 0,
        biomeId,
      };
    },
    raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldHit | null {
      if (options.hitWallZ === undefined) return null;
      if (Math.abs(direction.z) < 1e-6) return null;
      const t = (options.hitWallZ - origin.z) / direction.z;
      if (t >= 0 && t <= maxDistance) {
        return {
          point: origin.clone().addScaledVector(direction, t),
          normal: new THREE.Vector3(0, 0, 1),
          distance: t,
          structureId: 'test-monolith',
        };
      }
      return null;
    },
  };
}

describe('EnergyPool', () => {
  it('spends energy, enforces regeneration lockout, and resumes smoothly after lockout expires', () => {
    const pool = new EnergyPool({ maxEnergy: 100, regenRate: 24, defaultLockout: 1.15 });
    expect(pool.energy).toBe(100);
    expect(pool.ratio).toBe(1);
    expect(pool.isLockedOut).toBe(false);

    // Spend 30 energy -> 70 left, locked out for 1.15s
    expect(pool.trySpend(30)).toBe(true);
    expect(pool.energy).toBe(70);
    expect(pool.isLockedOut).toBe(true);
    expect(pool.lockoutRemaining).toBeCloseTo(1.15, 5);

    // Spending more than available fails without mutating energy
    expect(pool.trySpend(80)).toBe(false);
    expect(pool.energy).toBe(70);

    // Updating during lockout decrements lockout but does NOT regenerate energy
    pool.update(0.65);
    expect(pool.isLockedOut).toBe(true);
    expect(pool.lockoutRemaining).toBeCloseTo(0.5, 5);
    expect(pool.energy).toBe(70);

    // Updating past lockout resumes regeneration for the post-lockout delta (0.5s * 24 = +12)
    pool.update(1.0);
    expect(pool.isLockedOut).toBe(false);
    expect(pool.lockoutRemaining).toBe(0);
    expect(pool.energy).toBeCloseTo(82, 4);

    // Clamps cleanly at maxEnergy
    pool.update(3.0);
    expect(pool.energy).toBe(100);
  });

  it('drains continuously during boost and refreshes lockout until depletion', () => {
    const pool = new EnergyPool({ maxEnergy: 100, regenRate: 24, defaultLockout: 1.15 });

    // Drain 25/sec for 2.0s across 20 ticks -> 50 left, lockout stays refreshed
    for (let i = 0; i < 20; i++) {
      expect(pool.drainContinuous(25, 0.1, 1.15)).toBe(true);
    }
    expect(pool.energy).toBeCloseTo(50, 3);
    expect(pool.lockoutRemaining).toBeCloseTo(1.15, 5);

    // Drain remaining 50 -> depletes and returns false
    expect(pool.drainContinuous(100, 0.6, 1.15)).toBe(false);
    expect(pool.energy).toBe(0);
    expect(pool.drainContinuous(25, 0.1, 1.15)).toBe(false);

    pool.reset();
    expect(pool.energy).toBe(100);
    expect(pool.isLockedOut).toBe(false);
  });

  it('distinguishes healthy regen pause (isRegenPaused) from true critical depletion (isDepleted)', () => {
    const pool = new EnergyPool({ maxEnergy: 100, regenRate: 24, defaultLockout: 1.15 });
    expect(pool.isDepleted).toBe(false);
    expect(pool.isRegenPaused).toBe(false);
    expect(pool.isRegenLocked).toBe(false);

    // Spend 2 energy -> 98/100: regen paused briefly, NOT depleted!
    expect(pool.trySpend(2)).toBe(true);
    expect(pool.energy).toBe(98);
    expect(pool.isLockedOut).toBe(true);
    expect(pool.isRegenLocked).toBe(true);
    expect(pool.isRegenPaused).toBe(true);
    expect(pool.isDepleted).toBe(false);

    // Restoring back to full clears isRegenPaused even if lockout timer hasn't ticked down
    pool.restore(2);
    expect(pool.energy).toBe(100);
    expect(pool.isRegenPaused).toBe(false);

    // Drain down to 8 -> still not depleted (< 8 is depleted)
    expect(pool.trySpend(92)).toBe(true);
    expect(pool.energy).toBe(8);
    expect(pool.isDepleted).toBe(false);
    expect(pool.isRegenPaused).toBe(true);

    // Drain 1 more -> 7 energy -> isDepleted = true
    expect(pool.trySpend(1)).toBe(true);
    expect(pool.energy).toBe(7);
    expect(pool.isDepleted).toBe(true);

    // After lockout expires, regeneration clears isRegenPaused and lifts out of isDepleted
    pool.update(1.5);
    expect(pool.isRegenPaused).toBe(false);
    expect(pool.isDepleted).toBe(false);
    expect(pool.energy).toBeGreaterThan(8);
  });
});

describe('VectorCycleForm & FormRegistry', () => {
  it('passes auditGeometry for chassis, front hollow wheel, and rear hollow wheel', () => {
    const geoms = buildVectorCycleGeometries();

    const chassisReport = auditGeometry(geoms.chassis, { maxTriangles: 8_000 });
    expect(chassisReport.issues).toEqual([]);
    expect(chassisReport.ok).toBe(true);
    expect(chassisReport.triangleCount).toBeGreaterThan(80);
    expect(chassisReport.nonFiniteCount).toBe(0);
    expect(chassisReport.badNormalCount).toBe(0);
    expect(chassisReport.degenerateTriangleCount).toBe(0);

    const frontReport = auditGeometry(geoms.frontWheel, { maxTriangles: 4_000 });
    expect(frontReport.issues).toEqual([]);
    expect(frontReport.ok).toBe(true);

    const rearReport = auditGeometry(geoms.rearWheel, { maxTriangles: 4_000 });
    expect(rearReport.issues).toEqual([]);
    expect(rearReport.ok).toBe(true);

    geoms.chassis.dispose();
    geoms.frontWheel.dispose();
    geoms.rearWheel.dispose();
  });

  it('registers starter and future unlockable forms cleanly in FormRegistry', () => {
    const registry = new FormRegistry();
    const cycleDef = createVectorCycleFormDefinition();
    registry.register(cycleDef);

    expect(registry.has(VECTOR_CYCLE_FORM_ID)).toBe(true);
    expect(registry.get(VECTOR_CYCLE_FORM_ID).unlockSource).toBe('starter');

    // Register a future unlockable relic form
    registry.register({
      id: 'prism-glider',
      displayName: 'Prism Glider',
      description: 'Future rare relic aerial morph.',
      unlockSource: 'rareRelic',
      morphEnergyCost: 35,
      morphLockoutSec: 1.5,
      cruiseSpeed: 58,
      boostSpeed: 96,
      jumpImpulse: 22,
      createVisual: (opts) => new VectorCycleForm(opts),
    });

    expect(registry.count).toBe(2);
    expect(registry.listByUnlockSource('rareRelic').map((f) => f.id)).toEqual(['prism-glider']);
    expect(() => registry.register(cycleDef)).toThrow(/already registered/i);
    expect(() => registry.get('non-existent')).toThrow(/not registered/i);
  });

  it('spins hollow wheels with forward speed and places 1st-person anchor behind nose', () => {
    const form = new VectorCycleForm();
    const world = createFlatWorld();
    const controller = new CycleController();

    for (let i = 0; i < 15; i++) {
      const state = controller.update(1 / 60, emptyInput({ forward: true }), world);
      form.update(1 / 60, state, i / 60);
    }

    expect(form.frontWheelMesh.rotation.x).toBeLessThan(0);
    expect(form.rearWheelMesh.rotation.x).toBeLessThan(0);

    const fpPos = new THREE.Vector3();
    const fpLook = new THREE.Vector3();
    form.getFirstPersonAnchor(fpPos, fpLook);
    const lookDir = fpLook.clone().sub(fpPos).normalize();
    // Forward is -Z when yaw = 0
    expect(lookDir.z).toBeLessThan(-0.9);

    form.dispose();
  });
});

describe('CameraRig', () => {
  it('smoothly transitions 1st <-> 3rd person via wheel and respects setZoomImmediate + floor clamp', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1200);
    const rig = new CameraRig(camera, { initialZoom: 1.0, baseFov: 62, boostFov: 78 });
    const world = createFlatWorld({ height: 0 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    const form = new VectorCycleForm();

    // Scroll inward toward 1st person
    for (let i = 0; i < 12; i++) {
      rig.onWheel(-120);
    }
    expect(rig.targetZoom).toBe(0);

    // Immediate 1st-person switch
    rig.setZoomImmediate(0);
    expect(rig.isFirstPerson).toBe(true);
    const state = controller.update(1 / 60, emptyInput({ forward: true }), world);
    form.update(1 / 60, state, 0.016);
    rig.update(1 / 60, state, world, form);

    const fpAnchor = new THREE.Vector3();
    const fpLook = new THREE.Vector3();
    form.getFirstPersonAnchor(fpAnchor, fpLook);
    expect(camera.position.distanceTo(fpAnchor)).toBeLessThan(0.05);

    // Immediate 3rd-person switch places camera behind cycle (+Z) and above terrain clearance
    rig.setZoomImmediate(1.0);
    expect(rig.isFirstPerson).toBe(false);
    rig.reset();
    rig.update(1 / 60, state, world, form);
    expect(camera.position.z).toBeGreaterThan(state.position.z + 5.0);
    expect(camera.position.y).toBeGreaterThanOrEqual(0.65);

    // Boosting widens camera FOV above baseFov
    for (let i = 0; i < 30; i++) {
      const boostState = controller.update(1 / 60, emptyInput({ forward: true, boost: true }), world);
      form.update(1 / 60, boostState, i / 60);
      rig.update(1 / 60, boostState, world, form);
    }
    expect(camera.fov).toBeGreaterThan(68);

    // Aim ray returns a clean unit direction
    const rayOrigin = new THREE.Vector3();
    const rayDir = new THREE.Vector3();
    rig.getAimRay(rayOrigin, rayDir);
    expect(rayDir.length()).toBeCloseTo(1, 4);

    form.dispose();
  });

  it('pitches camera viewing angle up/down on vertical mouselook while keeping 3P camera height steady and respecting invertY', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1200);
    const rig = new CameraRig(camera, { initialZoom: 1.0 });
    const world = createFlatWorld({ height: 0 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    const form = new VectorCycleForm();

    const state = controller.getState();
    form.update(0, state, 0);
    rig.reset();
    rig.update(0, state, world, form);

    const neutralCamY = camera.position.y;
    const neutralFwd = new THREE.Vector3();
    camera.getWorldDirection(neutralFwd);

    // Move mouse UP (dy < 0, invertY = false): pitch angle tilts cleanly UP while camera height stays steady
    rig.onMouseMove(0, -140, true);
    for (let i = 0; i < 40; i++) {
      rig.update(0.02, state, world, form);
    }
    const upCamY = camera.position.y;
    const upFwd = new THREE.Vector3();
    camera.getWorldDirection(upFwd);
    expect(upFwd.y).toBeGreaterThan(neutralFwd.y + 0.25);
    expect(Math.abs(upCamY - neutralCamY)).toBeLessThan(0.05);

    // Move mouse DOWN (dy > 0, invertY = false): pitch angle tilts cleanly DOWN while camera height stays steady
    rig.reset();
    rig.update(0, state, world, form);
    rig.onMouseMove(0, 140, true);
    for (let i = 0; i < 40; i++) {
      rig.update(0.02, state, world, form);
    }
    const downCamY = camera.position.y;
    const downFwd = new THREE.Vector3();
    camera.getWorldDirection(downFwd);
    expect(downFwd.y).toBeLessThan(neutralFwd.y - 0.25);
    expect(Math.abs(downCamY - neutralCamY)).toBeLessThan(0.05);

    // Invert Y flips vertical pitch direction consistently in both 3P and 1P
    rig.setInvertY(true);
    rig.reset();
    rig.update(0, state, world, form);
    rig.onMouseMove(0, -140, true);
    for (let i = 0; i < 40; i++) {
      rig.update(0.02, state, world, form);
    }
    const inv3pFwd = new THREE.Vector3();
    camera.getWorldDirection(inv3pFwd);
    expect(inv3pFwd.y).toBeLessThan(neutralFwd.y - 0.25);

    rig.setZoomImmediate(0);
    rig.reset();
    rig.update(0, state, world, form);
    const fpNeutralFwd = new THREE.Vector3();
    camera.getWorldDirection(fpNeutralFwd);
    rig.onMouseMove(0, -140, true);
    rig.update(0.02, state, world, form);
    const inv1pFwd = new THREE.Vector3();
    camera.getWorldDirection(inv1pFwd);
    expect(inv1pFwd.y).toBeLessThan(fpNeutralFwd.y - 0.15);

    form.dispose();
  });
});

describe('CycleController (Normal/Sandbox Recompile, Abyss Trampoline & Rogue Permadeath)', () => {
  it('handles driving, boost, coyote jump, abyss trampoline slingshot recovery, and instant safe recompile', () => {
    const onBoostStart = vi.fn();
    const onJump = vi.fn();
    const onAbyssImpactStart = vi.fn();
    const onAbyssSlingshotLaunch = vi.fn();
    const onDerezz = vi.fn();
    const onRogueGameOver = vi.fn();

    const world = createFlatWorld({ height: 0, abyssAfterZ: -12, biomeId: 'obsidian-canyon' });
    const controller = new CycleController({
      mode: 'normal',
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: {
        onBoostStart,
        onJump,
        onAbyssImpactStart,
        onAbyssSlingshotLaunch,
        onDerezz,
        onRogueGameOver,
      },
    });

    // Drive forward on safe ground long enough to record safe respawn position
    for (let i = 0; i < 30; i++) {
      controller.update(1 / 60, emptyInput({ forward: true }), world);
    }
    expect(controller.speed).toBeGreaterThan(10);
    expect(controller.telemetry.biomesVisited.has('obsidian-canyon')).toBe(true);

    // Trigger jump + boost
    controller.update(1 / 60, emptyInput({ forward: true, jump: true, boost: true }), world);
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onBoostStart).toHaveBeenCalledTimes(1);
    expect(controller.grounded).toBe(false);

    // Drop into chasm: bumpy abyss floor catches & catapults Cycle back onto solid ground!
    controller.position.set(0, -1, -25);
    controller.velocity.set(0, -18, 0);
    for (let i = 0; i < 180; i++) {
      controller.update(1 / 30, emptyInput(), world);
      if (onAbyssSlingshotLaunch.mock.calls.length > 0 && controller.grounded) break;
    }

    expect(onAbyssImpactStart).toHaveBeenCalledTimes(1);
    expect(onAbyssSlingshotLaunch).toHaveBeenCalledTimes(1);
    expect(onRogueGameOver).not.toHaveBeenCalled();
    expect(controller.isGameOver).toBe(false);
    // Catapulted cleanly back onto solid land!
    expect(controller.position.z).toBeGreaterThan(-12);
    expect(controller.position.y).toBeGreaterThanOrEqual(-0.1);

    // Deep-void fallback (< -93m) triggers instant safe recompile in Normal & Sandbox modes
    controller.position.set(0, -100, -25);
    controller.velocity.set(0, -18, 0);
    controller.update(1 / 30, emptyInput(), world);
    expect(onDerezz).toHaveBeenCalledTimes(1);
    expect(controller.isGameOver).toBe(false);
    expect(controller.position.y).toBeGreaterThan(DEREZZ_Y + 10);
    expect(controller.energyPool.energy).toBe(controller.energyPool.maxEnergy);
  });

  it('triggers permadeath game-over with telemetry summary in Rogue Mode on zero integrity or deep void', () => {
    const onRogueGameOver = vi.fn();
    const world = createFlatWorld({ height: 0, abyssAfterZ: -5, biomeId: 'fracture-rift' });
    const controller = new CycleController({
      mode: 'rogue',
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: { onRogueGameOver },
    });

    // Drive briefly to accumulate distance and biome visit telemetry
    for (let i = 0; i < 12; i++) {
      controller.update(1 / 30, emptyInput({ forward: true }), world);
    }
    controller.recordBoltFired();
    controller.recordBoltFired();

    // Lethal damage (e.g., Enforcers / fatal fall impact) brings Integrity to 0 -> Rogue Game Over!
    controller.applyDamage(controller.maxIntegrity);

    expect(controller.isGameOver).toBe(true);
    expect(onRogueGameOver).toHaveBeenCalledTimes(1);
    const summary = onRogueGameOver.mock.calls[0]![0];
    expect(summary.boltsFired).toBe(2);
    expect(summary.distanceTravelled).toBeGreaterThan(0);
    expect(summary.biomesVisited.length).toBeGreaterThan(0);
  });

  it('keeps steering non-inverted in reverse: A always turns left (yaw+) and D always turns right (yaw-)', () => {
    const world = createFlatWorld({ height: 6.0 });
    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, 6.0, 0),
      spawnYaw: 0,
    });

    // Accelerate smoothly into reverse (S held) until forwardSpeed < -6 m/s
    let state = controller.getState();
    for (let i = 0; i < 30; i++) {
      state = controller.update(0.025, emptyInput({ backward: true }), world);
    }
    expect(state.forwardSpeed).toBeLessThan(-6);

    // Hold A (left) while reversing -> yaw MUST strictly increase (CCW / left turn)
    const yawBeforeLeft = controller.yaw;
    for (let i = 0; i < 15; i++) {
      state = controller.update(0.025, emptyInput({ backward: true, left: true }), world);
    }
    expect(state.forwardSpeed).toBeLessThan(-6);
    expect(controller.yaw).toBeGreaterThan(yawBeforeLeft + 0.35);

    // Hold D (right) while reversing -> yaw MUST strictly decrease (CW / right turn)
    const yawBeforeRight = controller.yaw;
    for (let i = 0; i < 15; i++) {
      state = controller.update(0.025, emptyInput({ backward: true, right: true }), world);
    }
    expect(state.forwardSpeed).toBeLessThan(-6);
    expect(controller.yaw).toBeLessThan(yawBeforeRight - 0.35);
  });

  it('steers Cycle and Siege Hover-Tank smoothly via RMB steerYawDelta with natural bank lean', () => {
    const world = createFlatWorld({ height: 6.0 });
    const controller = new CycleController({
      mode: 'sandbox',
      spawnPosition: new THREE.Vector3(0, 6.0, 0),
      spawnYaw: 0,
    });

    // Cycle turns left (positive steerYawDelta) and leans naturally
    const cycleStartYaw = controller.yaw;
    let state = controller.getState();
    for (let i = 0; i < 10; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerYawDelta: 0.04, mouseSteerActive: true }),
        world,
      );
    }
    expect(controller.yaw).toBeGreaterThan(cycleStartYaw + 0.3);
    expect(Math.abs(state.bankAngle)).toBeGreaterThan(0.05);

    // Siege Hover-Tank turns right (negative steerYawDelta)
    const morphRes = controller.tryMorph('siege_monolith', world, { free: true });
    expect(morphRes.ok).toBe(true);
    const siegeStartYaw = controller.yaw;
    for (let i = 0; i < 10; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerYawDelta: -0.035, mouseSteerActive: true }),
        world,
      );
    }
    expect(controller.yaw).toBeLessThan(siegeStartYaw - 0.25);
  });

  it('pitches Delta Wing up/down and climbs/descends Hover-Prism via RMB steerPitchDelta', () => {
    const world = createFlatWorld({ height: 6.0 });
    const controller = new CycleController({
      mode: 'sandbox',
      spawnPosition: new THREE.Vector3(0, 6.0, 0),
      spawnYaw: 0,
    });

    // Delta Wing: positive steerPitchDelta climbs (pitch > 0, y rises), negative dives (pitch < 0, clamped)
    expect(controller.tryMorph('delta_wing', world, { free: true }).ok).toBe(true);
    const wingStartY = controller.position.y;
    let state = controller.getState();
    for (let i = 0; i < 15; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerPitchDelta: 0.06, mouseSteerActive: true }),
        world,
      );
    }
    expect(state.pitchAngle).toBeGreaterThan(0.45);
    expect(state.pitchAngle).toBeLessThanOrEqual(0.85);
    expect(controller.position.y).toBeGreaterThan(wingStartY + 2.0);

    for (let i = 0; i < 30; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerPitchDelta: -0.09, mouseSteerActive: true }),
        world,
      );
    }
    expect(state.pitchAngle).toBeLessThan(-0.45);
    expect(state.pitchAngle).toBeGreaterThanOrEqual(-0.85);

    // Hover-Prism: positive steerPitchDelta climbs altitude, negative descends
    expect(controller.tryMorph('hover_prism', world, { free: true }).ok).toBe(true);
    controller.position.y = 14.0;
    const prismBaseY = controller.position.y;
    for (let i = 0; i < 12; i++) {
      controller.update(
        0.02,
        emptyInput({ steerPitchDelta: 0.08, mouseSteerActive: true }),
        world,
      );
    }
    const climbedY = controller.position.y;
    expect(climbedY).toBeGreaterThan(prismBaseY + 1.0);

    for (let i = 0; i < 16; i++) {
      controller.update(
        0.02,
        emptyInput({ steerPitchDelta: -0.08, mouseSteerActive: true }),
        world,
      );
    }
    expect(controller.position.y).toBeLessThan(climbedY - 1.0);
  });

  it('respects invertFlightPitch on Delta Wing RMB pitch and sanitizes invertFlightPitch in SettingsStore', () => {
    const world = createFlatWorld({ height: 6.0 });
    const controller = new CycleController({
      mode: 'sandbox',
      spawnPosition: new THREE.Vector3(0, 20.0, 0),
      spawnYaw: 0,
    });
    expect(controller.invertFlightPitch).toBe(false);
    expect(controller.tryMorph('delta_wing', world, { free: true }).ok).toBe(true);

    // Enable classic flight-stick pitch inversion: positive steerPitchDelta (drag up) now pitches DOWN
    controller.setInvertFlightPitch(true);
    expect(controller.invertFlightPitch).toBe(true);
    let state = controller.getState();
    for (let i = 0; i < 12; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerPitchDelta: 0.05, mouseSteerActive: true }),
        world,
      );
    }
    expect(state.pitchAngle).toBeLessThan(-0.35);

    // Negative steerPitchDelta (drag down / pull back) now pitches UP
    for (let i = 0; i < 24; i++) {
      state = controller.update(
        0.02,
        emptyInput({ forward: true, steerPitchDelta: -0.06, mouseSteerActive: true }),
        world,
      );
    }
    expect(state.pitchAngle).toBeGreaterThan(0.35);

    // SettingsStore default, update, corrupt sanitization, and reset for invertFlightPitch
    const store = new SettingsStore();
    expect(store.get().invertFlightPitch).toBe(false);
    expect(store.update({ invertFlightPitch: true }).invertFlightPitch).toBe(true);
    expect(
      store.update({ invertFlightPitch: 'yes' as unknown as boolean }).invertFlightPitch,
    ).toBe(false);
    store.update({ invertFlightPitch: true });
    expect(store.resetDefaults().invertFlightPitch).toBe(false);
  });

  it('decouples MMB free-look orbit from vehicle heading and decays yawOffset smoothly when RMB steering', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1200);
    const rig = new CameraRig(camera, { initialZoom: 1.0 });
    const world = createFlatWorld({ height: 0 });
    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    const form = new VectorCycleForm();

    const startYaw = controller.yaw;
    rig.onMouseMove(160, -80, true);
    expect(Math.abs(rig.yawOffset)).toBeGreaterThan(0.3);
    expect(controller.yaw).toBe(startYaw);

    const state = controller.update(0.02, emptyInput(), world);
    expect(state.yaw).toBe(startYaw);

    const beforeDecay = Math.abs(rig.yawOffset);
    for (let i = 0; i < 20; i++) {
      rig.decayLookYawOffset(0.025);
    }
    expect(Math.abs(rig.yawOffset)).toBeLessThan(beforeDecay * 0.15);

    form.dispose();
  });
});

describe('EnergyBoltSystem', () => {
  it('spends energy with lockout, respects cooldown, and resolves swept world raycast hits', () => {
    const pool = new EnergyPool({ maxEnergy: 100 });
    const onBoltFire = vi.fn();
    const onBoltImpact = vi.fn();
    const world = createFlatWorld({ hitWallZ: -20 });

    const bolts = new EnergyBoltSystem({
      energyPool: pool,
      onBoltFire,
      onBoltImpact,
    });

    const muzzle = new THREE.Vector3(0, 1, 0);
    const aimOrigin = new THREE.Vector3(0, 1.5, 4);
    const aimDir = new THREE.Vector3(0, 0, -1);

    expect(bolts.tryFire(muzzle, aimOrigin, aimDir, world)).toBe(true);
    expect(onBoltFire).toHaveBeenCalledTimes(1);
    expect(pool.energy).toBe(92);
    expect(pool.isLockedOut).toBe(true);
    expect(bolts.activeBoltCount).toBe(1);

    // Immediate second fire blocked by cooldown
    expect(bolts.tryFire(muzzle, aimOrigin, aimDir, world)).toBe(false);

    // Advance bolts until wall impact at z = -20 (at 165 m/s takes ~0.12s)
    for (let i = 0; i < 12; i++) {
      bolts.update(0.02, world, aimOrigin);
    }

    expect(onBoltImpact).toHaveBeenCalledTimes(1);
    expect(bolts.activeBoltCount).toBe(0);
    expect(bolts.activeSparkCount).toBeGreaterThan(0);
    expect(bolts.activeScorchCount).toBe(1);

    bolts.dispose();
  });
});

describe('Headless safety for AudioEngine & GlowHud', () => {
  it('operates safely with zero throws in non-browser Node environment', () => {
    const audio = new AudioEngine();
    audio.preload();
    audio.unlock();
    audio.playSfx('bolt_fire');
    audio.updateVehicleHum({
      speed: 42,
      maxSpeed: 46,
      boosting: true,
      grounded: true,
      active: true,
    });
    expect(audio.toggleMute()).toBe(true);
    audio.dispose();

    const hud = new GlowHud();
    hud.setBootStatus(true, '4/4 SHADERS PRE-WARMED');
    hud.toggleTelemetry();
    hud.notifyHitConfirmed('crit');
    hud.notifyIncomingDamage(Math.PI * 0.5);
    hud.dispose();
  });

  it('never shows orange LOCKOUT at healthy energy and renders hit-markers, directional damage arc, and low-HP vignette', () => {
    vi.useFakeTimers();

    interface MockHudEl {
      tagName: string;
      id: string;
      textContent: string;
      style: Record<string, string>;
      dataset: Record<string, string>;
      offsetWidth: number;
      children: unknown[];
      classList: {
        add: (...names: string[]) => void;
        remove: (...names: string[]) => void;
        toggle: (name: string, force?: boolean) => boolean;
        contains: (name: string) => boolean;
      };
      className: string;
      innerHTML: string;
      querySelector: (selector: string) => MockHudEl | null;
      appendChild: (c: unknown) => unknown;
      append: (...cs: unknown[]) => void;
      addEventListener: () => void;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      remove: () => void;
      _refs: Map<string, MockHudEl>;
    }

    const makeEl = (tag: string): MockHudEl => {
      const classes = new Set<string>();
      const attrs = new Map<string, string>();
      const refs = new Map<string, MockHudEl>();
      let html = '';
      const el: MockHudEl = {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        style: {},
        dataset: {},
        offsetWidth: 0,
        children: [],
        classList: {
          add: (...names: string[]) => names.forEach((n) => classes.add(n)),
          remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
          toggle: (name: string, force?: boolean) => {
            const next = force ?? !classes.has(name);
            if (next) classes.add(name);
            else classes.delete(name);
            return next;
          },
          contains: (name: string) => classes.has(name),
        },
        set className(val: string) {
          classes.clear();
          val
            .split(/\s+/)
            .filter(Boolean)
            .forEach((c) => classes.add(c));
        },
        get className(): string {
          return Array.from(classes).join(' ');
        },
        set innerHTML(val: string) {
          html = val;
          refs.clear();
          for (const m of val.matchAll(/data-ref="([^"]+)"/g)) {
            const refName = m[1]!;
            const child = makeEl('div');
            if (refName === 'gameOverModal') child.classList.add('hidden');
            refs.set(refName, child);
          }
        },
        get innerHTML(): string {
          return html;
        },
        querySelector: (selector: string) => {
          const m = selector.match(/\[data-ref="([^"]+)"\]/);
          return m ? (refs.get(m[1]!) ?? null) : null;
        },
        appendChild: (c: unknown) => {
          el.children.push(c);
          return c;
        },
        append: (...cs: unknown[]) => {
          el.children.push(...cs);
        },
        addEventListener: () => {},
        setAttribute: (k: string, v: string) => {
          attrs.set(k, v);
        },
        getAttribute: (k: string) => attrs.get(k) ?? null,
        remove: () => {},
        _refs: refs,
      };
      return el;
    };

    const head = makeEl('head');
    const body = makeEl('body');
    const byId = new Map<string, MockHudEl>();
    const mockDoc = {
      head,
      body,
      getElementById: (id: string) => byId.get(id) ?? null,
      createElement: (tag: string) => makeEl(tag),
    };

    try {
      vi.stubGlobal('document', mockDoc);
      const hud = new GlowHud(body as unknown as HTMLElement);
      const root = body.children[0] as MockHudEl;
      const energyArc = root._refs.get('energyArc')!;
      const energyLabel = root._refs.get('energyLabel')!;
      const energyHoldDot = root._refs.get('energyHoldDot')!;
      const lowHpVignette = root._refs.get('lowHpVignette')!;
      const hitMarker = root._refs.get('hitMarker')!;
      const damageArc = root._refs.get('damageArc')!;

      const baseHudState = {
        speed: 32,
        maxSpeed: 60,
        boosting: false,
        energy: 98,
        maxEnergy: 100,
        energyLockedOut: true,
        lockoutRemaining: 1.15,
        integrity: 100,
        maxIntegrity: 100,
        mode: 'normal' as const,
        isFirstPerson: false,
        muted: false,
        reticleNdcX: 0,
        reticleNdcY: 0,
        biomeLabel: 'NEON ARTERY',
      };

      // Active gameplay
      hud.hideModeSelect();

      // 1. Healthy energy during post-spend regen pause: stays electric cyan ENERGY (NEVER LOCKOUT!)
      hud.update(baseHudState);
      expect(energyLabel.textContent).toBe('ENERGY');
      expect(energyArc.classList.contains('regen-paused')).toBe(true);
      expect(energyArc.classList.contains('low-energy')).toBe(false);
      expect(energyArc.classList.contains('depleted')).toBe(false);
      expect(energyHoldDot.classList.contains('active')).toBe(true);

      // 2. Low energy (< 12) -> warning-orange LOW ENERGY
      hud.update({ ...baseHudState, energy: 10 });
      expect(energyLabel.textContent).toBe('LOW ENERGY');
      expect(energyArc.classList.contains('low-energy')).toBe(true);
      expect(energyArc.classList.contains('depleted')).toBe(false);
      expect(energyHoldDot.classList.contains('active')).toBe(false);

      // 3. Depleted energy (<= 1) -> crimson DEPLETED
      hud.update({ ...baseHudState, energy: 0.5 });
      expect(energyLabel.textContent).toBe('DEPLETED');
      expect(energyArc.classList.contains('depleted')).toBe(true);

      // 4. Low-HP tension vignette (< 30% while alive & playing)
      expect(lowHpVignette.classList.contains('active')).toBe(false);
      hud.update({ ...baseHudState, integrity: 24, maxIntegrity: 100 });
      expect(lowHpVignette.classList.contains('active')).toBe(true);
      // Hidden when dead (0 HP) or back on title screen
      hud.update({ ...baseHudState, integrity: 0, maxIntegrity: 100 });
      expect(lowHpVignette.classList.contains('active')).toBe(false);
      hud.showModeSelect();
      hud.update({ ...baseHudState, integrity: 20, maxIntegrity: 100 });
      expect(lowHpVignette.classList.contains('active')).toBe(false);

      // 5. Crosshair X hit-markers with per-kind duration
      hud.notifyHitConfirmed('normal');
      expect(hitMarker.classList.contains('active')).toBe(true);
      expect(hitMarker.classList.contains('hit-normal')).toBe(true);
      vi.advanceTimersByTime(145);
      expect(hitMarker.classList.contains('active')).toBe(false);

      hud.notifyHitConfirmed('kill');
      expect(hitMarker.classList.contains('active')).toBe(true);
      expect(hitMarker.classList.contains('hit-kill')).toBe(true);
      vi.advanceTimersByTime(210);
      expect(hitMarker.classList.contains('active')).toBe(true);
      vi.advanceTimersByTime(60);
      expect(hitMarker.classList.contains('active')).toBe(false);

      // 6. Directional incoming damage arc rotates toward attacker and fades over 420ms
      hud.notifyIncomingDamage(Math.PI * 0.5);
      expect(damageArc.classList.contains('active')).toBe(true);
      expect(damageArc.style['transform']).toBe('rotate(90.0deg)');
      vi.advanceTimersByTime(425);
      expect(damageArc.classList.contains('active')).toBe(false);

      hud.dispose();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
