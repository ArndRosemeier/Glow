import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  LIGHT_RIBBON_TRAP_DAMAGE,
  LIGHT_RIBBON_TRAP_EXCLUDE_NEWEST_SEC,
  LIGHT_RIBBON_TRAP_HALF_WIDTH,
  LIGHT_RIBBON_TRAP_LIFETIME_SEC,
  LIGHT_RIBBON_TRAP_SPEED_THRESHOLD,
  LIGHT_RIBBON_TRAP_STUN_SEC,
  LightRibbonTrap,
} from '../src/fx/lightRibbonTrap.ts';
import {
  BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER,
  BeamCutterSystem,
  CYCLE_BOOST_MAX_SPEED,
  CycleController,
  DELTA_BOOST_ENERGY_RATE,
  DELTA_CLIMB_ENERGY_RATE,
  DELTA_SOFT_CEILING_Y,
  EnergyPool,
  SEISMIC_BASE_COOLDOWN_SEC,
  SEISMIC_BLAST_RADIUS,
  SEISMIC_MAX_DAMAGE,
  SEISMIC_MIN_DAMAGE,
  SeismicCannonSystem,
  computeSeismicFalloffDamage,
  resolveBeamDamageAgainstTarget,
  type BeamDamageMeta,
  type PlayerInputState,
  type WorldHit,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  CURATED_RELIC_SHRINES,
  SECTOR_SIZE,
  SectorManager,
  getHighwayClearance,
  resolveSectorRelicShrineForm,
} from '../src/world/index.ts';

function makeInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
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

function makeOpenSkyWorld(raycast?: WorldQuery['raycast']): WorldQuery {
  return {
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'plate',
      slope: 0,
      biomeId: 'origamiReach',
    }),
    raycast: raycast ?? (() => null),
  };
}

describe('v0.026B: Relic Shrine Discovery Pacing', () => {
  it('places curated shrines deterministically at (-1,-1) >=180m and (2,-2)/(-3,1) >=360m with road clearance', () => {
    expect(CURATED_RELIC_SHRINES).toEqual({
      '-1,-1': 'hover_prism',
      '2,-2': 'delta_wing',
      '-3,1': 'siege_monolith',
    });

    // Zero unguarded shrines inside immediate origin ring except curated (0, 1)
    for (const seed of [42019, 1337, 99881]) {
      expect(resolveSectorRelicShrineForm(0, 0, seed)).toBeNull();
      expect(resolveSectorRelicShrineForm(1, 0, seed)).toBeNull();
      expect(resolveSectorRelicShrineForm(-1, 0, seed)).toBeNull();
      expect(resolveSectorRelicShrineForm(0, -1, seed)).toBeNull();
      expect(resolveSectorRelicShrineForm(-1, -1, seed)).toBe('hover_prism');
      expect(resolveSectorRelicShrineForm(2, -2, seed)).toBe('delta_wing');
      expect(resolveSectorRelicShrineForm(-3, 1, seed)).toBe('siege_monolith');
    }

    const mat = createVectorSurfaceMaterial();
    const checkSite = (sx: number, sz: number, formId: string, minDist: number) => {
      const m1 = new SectorManager({
        scene: new THREE.Scene(),
        surfaceMaterial: mat,
        seed: 42019,
        streamRadius: 0,
        moteCount: 0,
      });
      m1.warmupAround(sx * SECTOR_SIZE, sz * SECTOR_SIZE, 0);
      const s1 = m1
        .getRelicShrinesInActiveSectors()
        .find((s) => s.spec.sx === sx && s.spec.sz === sz && s.spec.formId === formId);
      expect(s1).toBeDefined();
      const dist = Math.hypot(s1!.spec.position[0], s1!.spec.position[2]);
      expect(dist).toBeGreaterThanOrEqual(minDist);
      expect(getHighwayClearance(s1!.spec.position[0], s1!.spec.position[2], 42019)).toBeGreaterThanOrEqual(
        11,
      );

      // Deterministic across fresh manager instances
      const m2 = new SectorManager({
        scene: new THREE.Scene(),
        surfaceMaterial: mat,
        seed: 42019,
        streamRadius: 0,
        moteCount: 0,
      });
      m2.warmupAround(sx * SECTOR_SIZE, sz * SECTOR_SIZE, 0);
      const s2 = m2
        .getRelicShrinesInActiveSectors()
        .find((s) => s.spec.sx === sx && s.spec.sz === sz && s.spec.formId === formId);
      expect(s2!.spec.position).toEqual(s1!.spec.position);
      m1.dispose();
      m2.dispose();
    };

    checkSite(-1, -1, 'hover_prism', 180);
    checkSite(2, -2, 'delta_wing', 360);
    checkSite(-3, 1, 'siege_monolith', 360);
    mat.dispose();
  });
});

describe('v0.026B: Delta Wing Flight Energy & Soft Atmospheric Ceiling', () => {
  it('draws 11 E/s while climbing, 22 E/s on afterburner, softens climb into smooth glide when empty, and recovers bonus Energy while diving', () => {
    const world = makeOpenSkyWorld();
    const ctrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 45, 0) });
    ctrl.tryMorph('delta_wing', world, { free: true });

    // 1. Sustained climb (Space) for 1.0s draws exactly 11 E/s
    ctrl.energyPool.setEnergy(100);
    for (let i = 0; i < 20; i++) {
      ctrl.update(0.05, makeInput({ forward: true, jump: true }), world);
    }
    expect(DELTA_CLIMB_ENERGY_RATE).toBe(11);
    expect(ctrl.energyPool.energy).toBeCloseTo(100 - 11, 1);

    // Climb drain respects boostDrainMultiplier (energy efficiency)
    ctrl.setUpgradeModifiers({ boostDrainMultiplier: 0.7 });
    ctrl.energyPool.setEnergy(100);
    for (let i = 0; i < 20; i++) {
      ctrl.update(0.05, makeInput({ forward: true, jump: true }), world);
    }
    expect(ctrl.energyPool.energy).toBeCloseTo(100 - 11 * 0.7, 1);

    // 2. Afterburner Boost (Shift) draws 22 E/s in level flight
    ctrl.setUpgradeModifiers({ boostDrainMultiplier: 1.0 });
    ctrl.energyPool.setEnergy(100);
    for (let i = 0; i < 20; i++) {
      // Let pitch settle level first
      ctrl.update(0.05, makeInput({ forward: true }), world);
    }
    ctrl.energyPool.setEnergy(100);
    for (let i = 0; i < 20; i++) {
      ctrl.update(0.05, makeInput({ forward: true, boost: true }), world);
    }
    expect(DELTA_BOOST_ENERGY_RATE).toBe(22);
    expect(ctrl.energyPool.energy).toBeCloseTo(100 - 22, 1);

    // 3. When Energy runs empty (<= 1), upward climb softens into smooth level glide, then recharges & resumes
    ctrl.energyPool.setEnergy(0.5);
    ctrl.energyPool.drainContinuous(0.1, 0.01, 0.45);
    for (let i = 0; i < 12; i++) {
      ctrl.update(0.05, makeInput({ forward: true, jump: true }), world);
    }
    expect(ctrl.getState().pitchAngle).toBeLessThan(0.12);
    expect(ctrl.getState().pitchAngle).toBeGreaterThanOrEqual(-0.12);
    expect(ctrl.speed).toBeGreaterThanOrEqual(44);
    expect(ctrl.energyPool.energy).toBeGreaterThan(2);

    // After further recharge above threshold, climb authority smoothly resumes
    for (let i = 0; i < 15; i++) {
      ctrl.update(0.05, makeInput({ forward: true, jump: true }), world);
    }
    expect(ctrl.getState().pitchAngle).toBeGreaterThan(0.2);

    // 4. Downward diving recovers Energy faster than neutral glide (active dive bonus)
    const diveCtrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 90, 0) });
    const glideCtrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 90, 0) });
    diveCtrl.tryMorph('delta_wing', world, { free: true });
    glideCtrl.tryMorph('delta_wing', world, { free: true });
    // Put both in brief lockout with 40 E
    diveCtrl.energyPool.trySpend(60, 1.0);
    glideCtrl.energyPool.trySpend(60, 1.0);
    for (let i = 0; i < 16; i++) {
      diveCtrl.update(0.05, makeInput({ forward: true, descend: true }), world);
      glideCtrl.update(0.05, makeInput({ forward: true }), world);
    }
    expect(diveCtrl.energyPool.energy).toBeGreaterThan(glideCtrl.energyPool.energy + 6);
  });

  it('applies soft atmospheric ceiling drag above DELTA_SOFT_CEILING_Y (150m) to curve nose back level', () => {
    expect(DELTA_SOFT_CEILING_Y).toBe(150);
    const world = makeOpenSkyWorld();
    const ctrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 152, 0) });
    ctrl.tryMorph('delta_wing', world, { free: true });

    // Hold climb + boost with topped-up energy above 150m -> nose smoothly levels, never rockets to Y=800m
    for (let i = 0; i < 120; i++) {
      ctrl.energyPool.setEnergy(100);
      ctrl.update(0.05, makeInput({ forward: true, jump: true }), world);
    }
    expect(ctrl.getState().pitchAngle).toBeLessThan(0.08);
    expect(ctrl.position.y).toBeLessThan(210);
    expect(ctrl.speed).toBeGreaterThanOrEqual(45);
  });
});

describe('v0.026B: Siege Monolith Seismic Cannon & Hover-Prism Shield-Piercing Beam', () => {
  it('tunes Seismic Cannon to 82/38 damage, 1.35s base cooldown, and supports Forge -18% cooldownMultiplier', () => {
    expect(SEISMIC_MAX_DAMAGE).toBe(82);
    expect(SEISMIC_MIN_DAMAGE).toBe(38);
    expect(SEISMIC_BASE_COOLDOWN_SEC).toBe(1.35);
    expect(computeSeismicFalloffDamage(0)).toBe(82);
    expect(computeSeismicFalloffDamage(SEISMIC_BLAST_RADIUS)).toBe(38);
    expect(computeSeismicFalloffDamage(SEISMIC_BLAST_RADIUS + 0.1)).toBe(0);

    const wallWorld = makeOpenSkyWorld((o, d, maxD) => {
      if (d.z >= -1e-4) return null;
      const t = (-12 - o.z) / d.z;
      return t > 0 && t <= maxD
        ? { point: o.clone().addScaledVector(d, t), normal: new THREE.Vector3(0, 0, 1), distance: t }
        : null;
    });

    const pool = new EnergyPool({ maxEnergy: 200 });
    const onDetonate = vi.fn();
    const cannon = new SeismicCannonSystem({ energyPool: pool, onDetonate });
    const muzzle = new THREE.Vector3(0, 2, 0);
    const dir = new THREE.Vector3(0, 0, -1);

    expect(cannon.effectiveCooldownSec).toBeCloseTo(1.35, 5);
    expect(cannon.tryFire(muzzle, muzzle, dir, wallWorld)).toBe(true);
    expect(cannon.cooldownRemainingSec).toBeCloseTo(1.35, 5);

    // Still locked out at 1.15s (< 1.35s)
    for (let i = 0; i < 23; i++) cannon.update(0.05, wallWorld, i * 0.05);
    expect(cannon.tryFire(muzzle, muzzle, dir, wallWorld)).toBe(false);
    expect(onDetonate).toHaveBeenCalledTimes(1);
    expect(onDetonate.mock.calls[0]![0].maxDamage).toBe(82);
    expect(onDetonate.mock.calls[0]![0].minDamage).toBe(38);

    // Clears after remaining 0.25s; apply Forge Allied -18% cooldownMultiplier (0.82)
    for (let i = 0; i < 6; i++) cannon.update(0.05, wallWorld, 1.2 + i * 0.05);
    cannon.setCooldownMultiplier(0.82);
    expect(cannon.effectiveCooldownSec).toBeCloseTo(1.35 * 0.82, 5);
    expect(cannon.tryFire(muzzle, muzzle, dir, wallWorld)).toBe(true);
    expect(cannon.cooldownRemainingSec).toBeCloseTo(1.35 * 0.82, 5);

    // Ready again after 1.15s (> 1.107s)
    for (let i = 0; i < 23; i++) cannon.update(0.05, wallWorld, 1.5 + i * 0.05);
    expect(cannon.tryFire(muzzle, muzzle, dir, wallWorld)).toBe(true);
    cannon.dispose();
  });

  it('flags mirror-bounced Beam Cutter rays as shieldPiercing (2.2x) and honors energyDiscount & damageMultiplier', () => {
    expect(BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER).toBe(2.2);
    expect(resolveBeamDamageAgainstTarget(50, 0, true)).toBe(50);
    expect(resolveBeamDamageAgainstTarget(50, 1, false)).toBe(50);
    expect(resolveBeamDamageAgainstTarget(50, 1, true)).toBeCloseTo(110, 5);

    const mirrorWorld = makeOpenSkyWorld((origin, dir, maxDist): WorldHit | null => {
      if (dir.z < -0.5 && origin.z > -10) {
        const t = (-10 - origin.z) / dir.z;
        if (t > 0 && t <= maxDist) {
          return {
            point: origin.clone().addScaledVector(dir, t),
            normal: new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2),
            distance: t,
            structureId: 'mirror-monolith',
            surfaceClass: 'mirror',
          };
        }
      }
      if (dir.x > 0.5 && origin.x < 12) {
        const t = (12 - origin.x) / dir.x;
        if (t > 0 && t <= maxDist) {
          return {
            point: origin.clone().addScaledVector(dir, t),
            normal: new THREE.Vector3(-1, 0, 0),
            distance: t,
            structureId: 'aegis-bastion',
            surfaceClass: 'destructible',
          };
        }
      }
      return null;
    });

    const directWorld = makeOpenSkyWorld((origin, dir, maxDist): WorldHit | null => {
      const t = (-10 - origin.z) / dir.z;
      return t > 0 && t <= maxDist
        ? {
            point: origin.clone().addScaledVector(dir, t),
            normal: new THREE.Vector3(0, 0, 1),
            distance: t,
            structureId: 'aegis-bastion',
            surfaceClass: 'destructible',
          }
        : null;
    });

    const metas: BeamDamageMeta[] = [];
    let mirrorDmg = 0;
    const mirrorPool = new EnergyPool({ maxEnergy: 100 });
    const mirrorBeam = new BeamCutterSystem({
      energyPool: mirrorPool,
      energyDiscount: 0.25,
      damageMultiplier: 1.2,
      onBeamDamage: (_h, _d, dmg, _b, meta) => {
        mirrorDmg += dmg;
        if (meta) metas.push(meta);
      },
    });

    const directPool = new EnergyPool({ maxEnergy: 100 });
    let directDmg = 0;
    let directMeta: BeamDamageMeta | undefined;
    const directBeam = new BeamCutterSystem({
      energyPool: directPool,
      onBeamDamage: (_h, _d, dmg, _b, meta) => {
        directDmg += dmg;
        directMeta = meta;
      },
    });

    const muzzle = new THREE.Vector3(0, 2, 0);
    const dir = new THREE.Vector3(0, 0, -1);
    let mirrorRes = mirrorBeam.update(0.04, true, muzzle, muzzle, dir, mirrorWorld);
    let directRes = directBeam.update(0.04, true, muzzle, muzzle, dir, directWorld);
    for (let i = 0; i < 14; i++) {
      mirrorRes = mirrorBeam.update(0.04, true, muzzle, muzzle, dir, mirrorWorld);
      directRes = directBeam.update(0.04, true, muzzle, muzzle, dir, directWorld);
    }

    // Axiom 25% energy discount: 24 * 0.75 * 0.6s = 10.8 E drained vs 14.4 E base
    expect(mirrorPool.energy).toBeCloseTo(100 - 10.8, 2);
    expect(directPool.energy).toBeCloseTo(100 - 14.4, 2);

    // Mirror bounce sets shieldPiercing = true & 2.2x shieldDamageMultiplier; direct beam is false & 1.0
    expect(mirrorRes.shieldPiercing).toBe(true);
    expect(mirrorRes.shieldDamageMultiplier).toBe(BEAM_MIRROR_SHIELD_PIERCE_MULTIPLIER);
    expect(metas.length).toBeGreaterThan(0);
    expect(metas[0]!.shieldPiercing).toBe(true);
    expect(metas[0]!.shieldDamageMultiplier).toBe(2.2);

    expect(directRes.shieldPiercing).toBe(false);
    expect(directRes.shieldDamageMultiplier).toBe(1.0);
    expect(directMeta?.shieldPiercing).toBe(false);

    // Forge 1.2x damageMultiplier stacks cleanly with 1.25x bank bonus -> 1.5x vs base direct
    expect(mirrorDmg / directDmg).toBeCloseTo(1.25 * 1.2, 3);

    mirrorBeam.dispose();
    directBeam.dispose();
  });
});

describe('v0.026B: Vector Cycle 94 m/s Boost Speed & Energized Light-Ribbon Trap', () => {
  it('raises Vector Cycle boost speed to 94 m/s and supports Entropy cycleTopSpeedMultiplier', () => {
    expect(CYCLE_BOOST_MAX_SPEED).toBe(94);
    const world = makeOpenSkyWorld();
    const ctrl = new CycleController({ spawnPosition: new THREE.Vector3(0, 0, 0) });
    expect(ctrl.maxBoostSpeed).toBe(94);

    for (let i = 0; i < 40; i++) {
      ctrl.energyPool.setEnergy(100);
      ctrl.update(0.05, makeInput({ forward: true, boost: true }), world);
    }
    expect(ctrl.speed).toBeGreaterThan(91);
    expect(ctrl.speed).toBeLessThanOrEqual(94.5);

    // Apply Entropy Allied cycleTopSpeedMultiplier (+12%)
    ctrl.setUpgradeModifiers({ cycleTopSpeedMultiplier: 1.12 });
    expect(ctrl.maxBoostSpeed).toBeCloseTo(94 * 1.12, 4);
    for (let i = 0; i < 30; i++) {
      ctrl.energyPool.setEnergy(100);
      ctrl.update(0.05, makeInput({ forward: true, boost: true }), world);
    }
    expect(ctrl.speed).toBeGreaterThan(102);

    // Other forms ignore cycleTopSpeedMultiplier
    ctrl.tryMorph('siege_monolith', world, { free: true });
    expect(ctrl.maxBoostSpeed).toBe(40);
  });

  it('records energized Light-Ribbon Trap segments, skips newest 0.18s, hits pursuers (34 DMG + 1.6s stun), and expires after 2.6s', () => {
    expect(LIGHT_RIBBON_TRAP_DAMAGE).toBe(34);
    expect(LIGHT_RIBBON_TRAP_STUN_SEC).toBe(1.6);
    expect(LIGHT_RIBBON_TRAP_LIFETIME_SEC).toBe(2.6);
    expect(LIGHT_RIBBON_TRAP_SPEED_THRESHOLD).toBe(52);
    expect(LIGHT_RIBBON_TRAP_EXCLUDE_NEWEST_SEC).toBe(0.18);
    expect(LIGHT_RIBBON_TRAP_HALF_WIDTH).toBe(1.15);

    const trap = new LightRibbonTrap();

    // Cruising slowly (< 52 m/s, not boosting) does NOT lay energized traps
    const pos = new THREE.Vector3(0, 0.2, 0);
    for (let i = 0; i < 10; i++) {
      pos.z -= 1.2;
      trap.update(0.05, pos, 38, false, true);
    }
    expect(trap.activeSegmentCount).toBe(0);

    // Boosting lays energized segments along z = 0 .. -48 over 0.6s (12 steps * 0.05s, 4m/step -> 80 m/s)
    pos.set(0, 0.2, 0);
    for (let i = 0; i <= 12; i++) {
      pos.set(0, 0.2, -i * 4);
      trap.update(0.05, pos, 80, true, true);
    }
    expect(trap.activeSegmentCount).toBeGreaterThanOrEqual(10);

    // Pursuer right behind the bike (newest 0.18s at z = -47) is EXCLUDED
    const pointBlank = trap.checkTrapHit(new THREE.Vector3(0, 0.5, -47.5), 0.8);
    expect(pointBlank.hit).toBe(false);

    // Pursuer crossing an older section of the ribbon (z = -12, lateral offset 1.9m <= 1.0 + 1.15m) -> HIT!
    const outPt = new THREE.Vector3();
    const hit = trap.checkTrapHit(new THREE.Vector3(1.9, 0.4, -12), 1.0, undefined, outPt);
    expect(hit.hit).toBe(true);
    expect(hit.damage).toBe(34);
    expect(hit.stunSec).toBe(1.6);
    expect(hit.hitPoint).toBe(outPt);
    expect(outPt.x).toBeCloseTo(0, 3);
    expect(outPt.z).toBeCloseTo(-12, 1);

    // Far away lateral target (x = 5m > 1.0 + 1.15m) -> MISS!
    const farMiss = trap.checkTrapHit(new THREE.Vector3(5.0, 0.4, -12), 1.0);
    expect(farMiss.hit).toBe(false);

    // Aging past 2.6s lifetime expires all segments cleanly
    for (let i = 0; i < 30; i++) {
      trap.update(0.1, pos, 20, false, true);
    }
    expect(trap.activeSegmentCount).toBe(0);
    expect(trap.checkTrapHit(new THREE.Vector3(0, 0.4, -12), 1.0).hit).toBe(false);
  });
});
