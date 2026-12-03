import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  ALL_FACTION_IDS,
  getFactionVehicle,
} from '../src/factions/index.ts';
import {
  ALL_PLAYER_FORM_IDS,
  BeamCutterSystem,
  CameraRig,
  EnergyBoltSystem,
  EnergyPool,
  SeismicCannonSystem,
  TargetingSystem,
  VehicleAbilitySystem,
  computeInterceptPoint,
  createFactionFormDefinition,
  findProximityAirburstTarget,
  type CycleMotionState,
  type ProximityAirburstTarget,
  type WorldQuery,
} from '../src/player/index.ts';

function createFlatOpenWorld(opts: { hasLos?: boolean } = {}): WorldQuery {
  const hasLos = opts.hasLos ?? true;
  return {
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      slope: 0,
      surfaceType: 'highway',
      biomeId: 'origamiReach',
    }),
    raycast: () => null,
    hasLineOfSight: () => hasLos,
  };
}

function makeCycleState(formId: CycleMotionState['formId'] = 'cycle'): CycleMotionState {
  return {
    position: new THREE.Vector3(0, 0.5, 0),
    velocity: new THREE.Vector3(0, 0, -20),
    forward: new THREE.Vector3(0, 0, -1),
    surfaceNormal: new THREE.Vector3(0, 1, 0),
    speed: 20,
    forwardSpeed: 20,
    maxSpeed: 50,
    yaw: 0,
    bankAngle: 0,
    pitchAngle: 0,
    grounded: formId === 'cycle' || formId === 'siege_monolith',
    boosting: false,
    airtime: 0,
    respawnFlash: 0,
    surfaceType: 'highway',
    biomeId: 'origamiReach',
    mode: 'normal',
    isGameOver: false,
    derezzCount: 0,
    formId,
    altitude: formId === 'delta_wing' ? 18 : formId === 'hover_prism' ? 2 : 0,
  };
}

describe('v0.040 — [Q] Signature Active Abilities for All 16 Vehicles & All-4-Slot Anti-Air Overhaul', () => {
  it('defines 16 unique [Q] signature abilities across all 4 factions × 4 slots and triggers every one cleanly on cooldown', () => {
    const trackedMaterials: THREE.ShaderMaterial[] = [];
    const abilitySys = new VehicleAbilitySystem({
      onMaterialCreated: (m) => trackedMaterials.push(m),
    });
    // All pooled FX materials are pre-allocated upfront before pipeline.prewarm() (0 runtime compiles)
    expect(trackedMaterials.length).toBeGreaterThanOrEqual(20);
    const initialMatCount = trackedMaterials.length;

    const seenKinds = new Set<string>();
    const seenNames = new Set<string>();
    const world = createFlatOpenWorld();

    for (const factionId of ALL_FACTION_IDS) {
      for (const formId of ALL_PLAYER_FORM_IDS) {
        const spec = getFactionVehicle(factionId, formId);
        const ab = spec.secondaryAbility;
        expect(ab).toBeDefined();
        expect(seenKinds.has(ab.kind)).toBe(false);
        expect(seenNames.has(ab.name)).toBe(false);
        seenKinds.add(ab.kind);
        seenNames.add(ab.name);
        expect(ab.cooldownSec).toBeGreaterThan(2);
        expect(ab.energyCost).toBeGreaterThan(0);

        const energyPool = new EnergyPool();
        const dashSpy = vi.fn();
        const areaSpy = vi.fn(() => 2);
        const paintSpy = vi.fn(() => 3);
        const stripSpy = vi.fn(() => 2);
        const shieldSpy = vi.fn();

        const res = abilitySys.trigger({
          spec,
          energyPool,
          world,
          playerPos: new THREE.Vector3(0, 10, 0),
          playerForward: new THREE.Vector3(0, 0, -1),
          playerYaw: 0,
          muzzlePos: new THREE.Vector3(0, 11, -2),
          aimDirection: new THREE.Vector3(0, 0.1, -1).normalize(),
          onApplyPlayerDash: dashSpy,
          onDamageArea: areaSpy,
          onPaintHostiles: paintSpy,
          onStripEnemyShieldsAndTelegraphs: stripSpy,
          onRestorePlayerShield: shieldSpy,
          onConsumePlayerShieldFraction: () => 40,
          onMultiLockRailVolley: () => 4,
          onClearNearbyHostileBolts: () => 3,
          onHealNearbyAllies: () => 2,
          onShedHostileLocks: () => {},
          onForceBeamMaxRamp: () => {},
          onResetSalvoCooldown: () => {},
        });

        expect(res.ok, `${spec.displayName} [Q] ${ab.name} should trigger`).toBe(true);
        expect(abilitySys.getCooldownRemaining(ab.kind)).toBeCloseTo(ab.cooldownSec, 3);

        // Second immediate trigger is rejected on cooldown
        const blocked = abilitySys.trigger({
          spec,
          energyPool,
          world,
          playerPos: new THREE.Vector3(0, 10, 0),
          playerForward: new THREE.Vector3(0, 0, -1),
          playerYaw: 0,
          muzzlePos: new THREE.Vector3(0, 11, -2),
          aimDirection: new THREE.Vector3(0, 0.1, -1).normalize(),
        });
        expect(blocked.ok).toBe(false);
        expect(blocked.reason).toBe('cooldown');
      }
    }

    expect(seenKinds.size).toBe(ALL_FACTION_IDS.length * ALL_PLAYER_FORM_IDS.length);
    expect(seenKinds.size).toBe(16);
    // Zero runtime material allocations during all 16 ability triggers!
    expect(trackedMaterials.length).toBe(initialMatCount);
    abilitySys.dispose();
  });

  it('Hardlight Aegis Wall and Sanctuary Ward Dome intercept incoming hostile projectiles cleanly', () => {
    const world = createFlatOpenWorld();
    const abilitySys = new VehicleAbilitySystem();

    // 1. Architects Monolith Cube -> Hardlight Aegis Wall (placed ~7.5m in front of player facing -Z)
    const monolithSpec = getFactionVehicle('architects', 'siege_monolith');
    const poolA = new EnergyPool();
    const resA = abilitySys.trigger({
      spec: monolithSpec,
      energyPool: poolA,
      world,
      playerPos: new THREE.Vector3(0, 0, 0),
      playerForward: new THREE.Vector3(0, 0, -1),
      playerYaw: 0,
      muzzlePos: new THREE.Vector3(0, 2, -2),
      aimDirection: new THREE.Vector3(0, 0, -1),
    });
    expect(resA.ok).toBe(true);
    expect(abilitySys.isAegisWallActive()).toBe(true);

    // Incoming hostile bolt crossing from z=-14 to z=-4 along center hits the Aegis Wall
    expect(
      abilitySys.interceptsHostileProjectile(
        new THREE.Vector3(0, 2.5, -14),
        new THREE.Vector3(0, 2.5, -4),
      ),
    ).toBe(true);
    // Bolt flying far off to the flank misses the wall
    expect(
      abilitySys.interceptsHostileProjectile(
        new THREE.Vector3(30, 2.5, -14),
        new THREE.Vector3(30, 2.5, -4),
      ),
    ).toBe(false);

    abilitySys.reset();

    // 2. Archivists Sanctuary Vessel -> Sanctuary Ward Dome (14m sphere around player)
    const sanctuarySpec = getFactionVehicle('archivists', 'hover_prism');
    const poolB = new EnergyPool();
    const resB = abilitySys.trigger({
      spec: sanctuarySpec,
      energyPool: poolB,
      world,
      playerPos: new THREE.Vector3(0, 4, 0),
      playerForward: new THREE.Vector3(0, 0, -1),
      playerYaw: 0,
      muzzlePos: new THREE.Vector3(0, 4, -2),
      aimDirection: new THREE.Vector3(0, 0, -1),
    });
    expect(resB.ok).toBe(true);
    expect(abilitySys.isWardDomeActive()).toBe(true);

    // Incoming hostile bolt crossing outer dome shell from z=-22 to z=-8 is intercepted
    expect(
      abilitySys.interceptsHostileProjectile(
        new THREE.Vector3(0, 5, -22),
        new THREE.Vector3(0, 5, -8),
      ),
    ).toBe(true);
    // Distant bolt outside the 14m dome is NOT intercepted
    expect(
      abilitySys.interceptsHostileProjectile(
        new THREE.Vector3(35, 5, -22),
        new THREE.Vector3(35, 5, -8),
      ),
    ).toBe(false);

    abilitySys.dispose();
  });

  it('Slag Gunship Flak Airburst Barrage fires forward spread (zero downward bombs) and detonates mid-air near flyers', () => {
    const openWorld = createFlatOpenWorld({ hasLos: true });
    const abilitySys = new VehicleAbilitySystem();
    const slagSpec = getFactionVehicle('reclaimers', 'delta_wing');
    const pool = new EnergyPool();

    const triggerRes = abilitySys.trigger({
      spec: slagSpec,
      energyPool: pool,
      world: openWorld,
      playerPos: new THREE.Vector3(0, 24, 0),
      playerForward: new THREE.Vector3(0, 0.12, -1).normalize(),
      playerYaw: 0,
      muzzlePos: new THREE.Vector3(0, 24, -2),
      aimDirection: new THREE.Vector3(0, 0.12, -1).normalize(),
    });
    expect(triggerRes.ok).toBe(true);
    expect(abilitySys.activeProjectileCount).toBe(5);

    const impacts: Array<{ point: THREE.Vector3; splashRadius: number }> = [];
    const flyerTarget: ProximityAirburstTarget = {
      id: 'flyer-1',
      position: new THREE.Vector3(0, 28, -34),
      hitRadius: 2.2,
      hostile: true,
    };

    for (let step = 0; step < 30; step++) {
      abilitySys.update(0.03, {
        world: openWorld,
        playerPos: new THREE.Vector3(0, 24, 0),
        playerForward: new THREE.Vector3(0, 0.12, -1).normalize(),
        playerYaw: 0,
        elapsedSec: step * 0.03,
        airburstTargets: [flyerTarget],
        onProjectileImpact: (point, _dir, _dmg, splashRadius) => {
          impacts.push({ point, splashRadius });
        },
      });
    }

    // At least one forward flak shell airbursted mid-air near the elevated flyer (high Y, negative Z)
    expect(impacts.length).toBeGreaterThanOrEqual(1);
    for (const imp of impacts) {
      expect(imp.point.y).toBeGreaterThan(15); // Mid-air, NOT dropped into the floor!
      expect(imp.point.z).toBeLessThan(-10); // Straight ahead in view cone!
    }
    abilitySys.dispose();
  });

  it('splash rockets and Siege Monolith shells airburst mid-air near flyers and NEVER airburst through solid walls', () => {
    const flyer: ProximityAirburstTarget = {
      id: 'flyer-air',
      position: new THREE.Vector3(2.2, 20, -30),
      hitRadius: 2.0,
      hostile: true,
    };

    // 1. Shared fuse helper respects LOS strictly
    const outPt = new THREE.Vector3();
    const blockedWorld = createFlatOpenWorld({ hasLos: false });
    const openWorld = createFlatOpenWorld({ hasLos: true });
    expect(
      findProximityAirburstTarget(
        new THREE.Vector3(0, 20, -25),
        new THREE.Vector3(0, 20, -35),
        4.5,
        [flyer],
        blockedWorld,
        outPt,
      ),
    ).toBeNull();
    expect(
      findProximityAirburstTarget(
        new THREE.Vector3(0, 20, -25),
        new THREE.Vector3(0, 20, -35),
        4.5,
        [flyer],
        openWorld,
        outPt,
      ),
    ).toBe('flyer-air');

    // 2. EnergyBoltSystem splash rocket (Slag Gunship 7.5m splash) airbursts mid-air near flyer
    const boltHits: THREE.Vector3[] = [];
    const boltSys = new EnergyBoltSystem({
      energyPool: new EnergyPool(),
      onBoltImpact: (hit) => boltHits.push(hit.point.clone()),
    });
    boltSys.setFactionWeaponProfile({ splashRadius: 7.5, boltSpeed: 120 });
    expect(
      boltSys.tryFire(
        new THREE.Vector3(0, 20, 0),
        new THREE.Vector3(0, 20, 0),
        new THREE.Vector3(0, 0, -1),
        openWorld,
      ),
    ).toBe(true);
    for (let i = 0; i < 20; i++) {
      boltSys.update(0.03, openWorld, new THREE.Vector3(0, 22, 8), undefined, undefined, [flyer]);
    }
    expect(boltHits.length).toBeGreaterThanOrEqual(1);
    expect(boltHits[0]!.y).toBeGreaterThan(15);

    // 3. SeismicCannonSystem shell airbursts mid-air near locked elevated flyer & honors overrideAimPoint
    const detonations: THREE.Vector3[] = [];
    const siegeSys = new SeismicCannonSystem({
      energyPool: new EnergyPool(),
      onDetonate: (ev) => detonations.push(ev.point.clone()),
    });
    expect(
      siegeSys.tryFire(
        new THREE.Vector3(0, 2, 0),
        new THREE.Vector3(0, 4, 8),
        new THREE.Vector3(0, 0, -1),
        openWorld,
        { overrideAimPoint: flyer.position },
      ),
    ).toBe(true);
    for (let i = 0; i < 40; i++) {
      siegeSys.update(0.03, openWorld, i * 0.03, [flyer]);
    }
    expect(detonations.length).toBeGreaterThanOrEqual(1);
    expect(detonations[0]!.y).toBeGreaterThan(12);
    boltSys.dispose();
    siegeSys.dispose();
  });

  it('Beam Cutter tracks locked overrideAimPoint, snaps ramp on Focal Overcharge, and exposes faction splashRadius', () => {
    const beamDamages: Array<{ point: THREE.Vector3; damage: number }> = [];
    const beamSys = new BeamCutterSystem({
      energyPool: new EnergyPool(),
      onBeamDamage: (hit, _dir, damage) => beamDamages.push({ point: hit.point.clone(), damage }),
    });

    // Crucible Skiff splash radius synced cleanly
    const crucibleSpec = getFactionVehicle('reclaimers', 'hover_prism');
    beamSys.setFactionWeaponProfile({
      baseDps: 80,
      maxRange: 95,
      beamRampMax: crucibleSpec.beamRampMax,
      splashRadius: crucibleSpec.splashRadius,
    });
    expect(beamSys.currentSplashRadius).toBeCloseTo(5.8, 2);

    // Lattice Lens Focal Overcharge snaps straight to max ramp (1.84x)
    const latticeSpec = getFactionVehicle('architects', 'hover_prism');
    beamSys.setFactionWeaponProfile({
      baseDps: 100,
      maxRange: 140,
      beamRampMax: latticeSpec.beamRampMax,
      splashRadius: latticeSpec.splashRadius,
    });
    beamSys.forceMaxRamp(3.5);

    const lockedFlyerPos = new THREE.Vector3(8, 24, -40);
    const raycastSpy = vi.fn((origin: THREE.Vector3, dir: THREE.Vector3) => {
      // Confirm beam aimed directly at lockedFlyerPos rather than straight down -Z
      const expected = lockedFlyerPos.clone().sub(origin).normalize();
      if (dir.dot(expected) > 0.995) {
        return {
          point: lockedFlyerPos.clone(),
          normal: new THREE.Vector3(0, 0, 1),
          distance: origin.distanceTo(lockedFlyerPos),
          structureId: 'actor:flyer-1',
          actorId: 'flyer-1',
          surfaceClass: 'actor' as const,
        };
      }
      return null;
    });
    const beamWorld: WorldQuery = {
      ...createFlatOpenWorld(),
      raycast: raycastSpy,
    };

    let lastBeamRes = beamSys.update(
      0.05,
      true,
      new THREE.Vector3(0, 4, 0),
      new THREE.Vector3(0, 6, 8),
      new THREE.Vector3(0, 0, -1), // Unaligned camera ray; overrideAimPoint steers beam onto flyer!
      beamWorld,
      new THREE.Vector3(0, 6, 8),
      1.0,
      { overrideAimPoint: lockedFlyerPos },
    );
    for (let t = 1; t < 4; t++) {
      lastBeamRes = beamSys.update(
        0.05,
        true,
        new THREE.Vector3(0, 4, 0),
        new THREE.Vector3(0, 6, 8),
        new THREE.Vector3(0, 0, -1),
        beamWorld,
        new THREE.Vector3(0, 6, 8),
        1.0 + t * 0.05,
        { overrideAimPoint: lockedFlyerPos },
      );
    }
    expect(lastBeamRes.active).toBe(true);
    expect(lastBeamRes.hit).not.toBeNull();
    expect(beamDamages.length).toBeGreaterThanOrEqual(1);
    // With Focal Overcharge active, first damage tick already applies max ramp (1.84x * 100 dps * tickInterval)
    expect(beamDamages[0]!.damage).toBeGreaterThan(15);
    beamSys.dispose();
  });

  it('levels 3P camera horizon pitch, widens upper reticle clamp, pauses upward pitch auto-recenter, and computes predictive lead cleanly', () => {
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.2, 600);
    const rig = new CameraRig(camera);
    const world = createFlatOpenWorld();

    for (const formId of ALL_PLAYER_FORM_IDS) {
      const def = createFactionFormDefinition('weavers', formId);
      const state = makeCycleState(formId);
      rig.reset();
      rig.update(0.016, state, world, undefined, def);
      const aimOrigin = new THREE.Vector3();
      const aimDir = new THREE.Vector3();
      rig.getAimRay(aimOrigin, aimDir);
      // Aim ray should be near-level (pitch gentler than -3°; never diving steeply into the floor)
      const pitchDeg = (Math.asin(aimDir.y) * 180) / Math.PI;
      expect(pitchDeg, `${formId} neutral 3P pitch should be near-level`).toBeGreaterThan(-3.0);
    }

    // Upper reticleNdc.y clamp allows aiming high at flyers (+0.46)
    rig.setPointerNdc(0, 0.9);
    expect(rig.reticleNdc.y).toBeCloseTo(0.46, 3);

    // Upward lookPitchOffset stays held when looking up (> 0.05) or when holdPitchRecenter is true
    rig.applyLookDelta(0, -120); // Negative dy looks UP
    const cycleDef = createFactionFormDefinition('weavers', 'cycle');
    const cycleState = makeCycleState('cycle');
    rig.update(0.016, cycleState, world, undefined, cycleDef, { holdPitchRecenter: true });
    const pitchDirStart = new THREE.Vector3();
    rig.getAimRay(new THREE.Vector3(), pitchDirStart);
    expect(pitchDirStart.y).toBeGreaterThan(0.1);
    for (let i = 0; i < 30; i++) {
      rig.update(0.05, cycleState, world, undefined, cycleDef, { holdPitchRecenter: false });
    }
    const pitchDirAfter = new THREE.Vector3();
    rig.getAimRay(new THREE.Vector3(), pitchDirAfter);
    // Did not snap back down to floor while aiming upward at flyers!
    expect(pitchDirAfter.y).toBeGreaterThan(0.1);

    // Predictive lead works for finite speed (Delta/Siege) and infinite hitscan speed (Beam Cutter)
    const targetPos = new THREE.Vector3(0, 25, -60);
    const targetVel = new THREE.Vector3(24, 0, 0);
    const leadProj = computeInterceptPoint(new THREE.Vector3(0, 2, 0), 120, targetPos, targetVel);
    expect(leadProj.x).toBeGreaterThan(10);
    const leadBeam = computeInterceptPoint(new THREE.Vector3(0, 2, 0), Infinity, targetPos, targetVel);
    expect(leadBeam.x).toBeCloseTo(0, 4);

    // TargetingSystem acquires elevated airborne target smoothly with widened 24°/32° cone
    const targeting = new TargetingSystem();
    const elevatedCam = new THREE.PerspectiveCamera(68, 16 / 9, 0.2, 600);
    elevatedCam.position.set(0, 4, 10);
    elevatedCam.lookAt(0, 4, -50);
    elevatedCam.updateMatrixWorld();
    elevatedCam.updateProjectionMatrix();
    const hudSnap = targeting.update(elevatedCam, new THREE.Vector3(0, 2, 0), 120, [
      {
        id: 'air-enforcer',
        label: 'AIR ENFORCER',
        kind: 'enforcer',
        accentColor: '#ff3a5c',
        position: new THREE.Vector3(0, 26, -65),
        velocity: new THREE.Vector3(10, 0, 0),
        hp: 100,
        maxHp: 100,
        hostile: true,
        hitRadius: 2.2,
      },
    ]);
    expect(hudSnap.locked).not.toBeNull();
    expect(hudSnap.locked?.id).toBe('air-enforcer');
  });
});
