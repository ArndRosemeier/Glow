import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { auditGeometry } from '../src/geometry/index.ts';
import { buildQuantaShardGeometry } from '../src/actors/actorGeometry.ts';
import {
  QUANTA_TIER_SPECS,
  QuantaSystem,
  type QuantaCollectEvent,
  type QuantaTier,
} from '../src/actors/quantaSystem.ts';
import {
  BEAM_MIRROR_PULSE_COOLDOWN_SEC,
  BeamCutterSystem,
  CycleController,
  EnergyBoltSystem,
  EnergyPool,
  NORMAL_REASSEMBLY_DURATION_SEC,
  SEISMIC_AFTERSHOCK_DAMAGE_MULT,
  SeismicCannonSystem,
  UpgradeStore,
  computeMirrorPulseFalloffDamage,
  type PlayerInputState,
  type WorldHit,
  type WorldQuery,
} from '../src/player/index.ts';
import { SyncRingFx } from '../src/fx/syncFx.ts';

function makeFlatMirrorQuery(mirrorZ = -18): WorldQuery {
  return {
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'highway',
      slope: 0,
      biomeId: 'origami-reach',
    }),
    raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldHit | null {
      if (direction.z >= -1e-5) return null;
      const t = (mirrorZ - origin.z) / direction.z;
      if (t < 0 || t > maxDistance) return null;
      return {
        point: origin.clone().addScaledVector(direction, t),
        normal: new THREE.Vector3(0.28, 0, 0.96).normalize(),
        distance: t,
        structureId: 'mirror-monolith-test',
        surfaceClass: 'mirror',
      };
    },
  };
}

function makeIdleInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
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

describe('v0.013 Tiered Quanta Crystals (T1 Cyan · T2 Gold/Amber · T3 Magenta-White)', () => {
  it('builds 3 distinct audit-passing geometries with exact 10/30/75 Q & 12/24/45 E yields', () => {
    const tiers: QuantaTier[] = [1, 2, 3];
    const triCounts: number[] = [];

    for (const tier of tiers) {
      const geom = buildQuantaShardGeometry(tier);
      const report = auditGeometry(geom);
      expect(report.ok).toBe(true);
      expect(report.triangleCount).toBeGreaterThan(0);
      triCounts.push(report.triangleCount);
      geom.dispose();
    }

    // Higher crystal tiers have progressively richer faceted silhouettes
    expect(triCounts[1]!).toBeGreaterThan(triCounts[0]!);
    expect(triCounts[2]!).toBeGreaterThan(triCounts[1]!);

    expect(QUANTA_TIER_SPECS[1]).toMatchObject({
      tier: 1,
      quantaValue: 10,
      energyValue: 12,
      scale: 1.0,
    });
    expect(QUANTA_TIER_SPECS[2]).toMatchObject({
      tier: 2,
      quantaValue: 30,
      energyValue: 24,
      scale: 1.45,
    });
    expect(QUANTA_TIER_SPECS[3]).toMatchObject({
      tier: 3,
      quantaValue: 75,
      energyValue: 45,
      scale: 1.95,
    });
  });

  it('spawns all 3 tiers, tracks active counts, refills energy, and emits tier-accurate Quanta collect events', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = new THREE.ShaderMaterial();
    const energyPool = new EnergyPool({ maxEnergy: 100, regenRate: 0 });
    energyPool.trySpend(80, 0);
    const collected: QuantaCollectEvent[] = [];
    const qs = new QuantaSystem({
      scene,
      surfaceMaterial,
      onQuantaCollect: (ev) => {
        collected.push(ev);
        energyPool.restore(ev.energyValue);
      },
    });

    const world = makeFlatMirrorQuery(-500);
    qs.spawnShards(new THREE.Vector3(0, 1.5, 0), 2, 0.2, world, 1);
    qs.spawnShards(new THREE.Vector3(0, 1.5, 0), 1, 0.2, world, 2);
    qs.spawnShards(new THREE.Vector3(0, 1.5, 0), 1, 0.2, world, 3);

    expect(qs.getActiveTierCounts()).toEqual({ 1: 2, 2: 1, 3: 1 });
    expect(qs.activeCount).toBe(4);

    // Step player directly onto spawn point to magnetically collect all 4 crystals
    const playerPos = new THREE.Vector3(0, 1.5, 0);
    for (let i = 0; i < 40; i++) {
      qs.update(0.05, i * 0.05, playerPos);
    }

    expect(collected.length).toBe(4);
    const totalQuanta = collected.reduce((sum, ev) => sum + ev.quantaValue, 0);
    expect(totalQuanta).toBe(10 * 2 + 30 + 75);
    expect(energyPool.energy).toBe(100);
    qs.dispose();
    surfaceMaterial.dispose();
  });
});

describe('v0.013 Mirror Resonance AoE Pulses & Form Overclock Hooks', () => {
  it('computes Mirror Resonance AoE falloff (1.0 -> 0.45) scaled by prism_resonance tiers (18..34m, 32..74 DMG)', () => {
    const store = new UpgradeStore({ storage: null });
    store.addQuanta(500, 'normal');

    const t0 = store.getModifiers('normal');
    expect(t0.mirrorPulseRadius).toBe(18);
    expect(t0.mirrorPulseDamage).toBe(32);
    expect(computeMirrorPulseFalloffDamage(0, t0.mirrorPulseRadius, t0.mirrorPulseDamage)).toBe(32);
    expect(
      computeMirrorPulseFalloffDamage(t0.mirrorPulseRadius, t0.mirrorPulseRadius, t0.mirrorPulseDamage),
    ).toBe(Math.round(32 * 0.45));
    expect(
      computeMirrorPulseFalloffDamage(
        t0.mirrorPulseRadius + 0.1,
        t0.mirrorPulseRadius,
        t0.mirrorPulseDamage,
      ),
    ).toBe(0);

    store.setCoreTier('prism_resonance', 2, 'normal');
    store.setCoreTier('prism_resonance', 3, 'normal');
    const t3 = store.getModifiers('normal');
    expect(t3.mirrorPulseRadius).toBe(34);
    expect(t3.mirrorPulseDamage).toBe(74);
    expect(computeMirrorPulseFalloffDamage(0, t3.mirrorPulseRadius, t3.mirrorPulseDamage)).toBe(74);
    expect(
      computeMirrorPulseFalloffDamage(17, t3.mirrorPulseRadius, t3.mirrorPulseDamage),
    ).toBe(Math.round(74 * (1 - 0.5 * 0.55)));
  });

  it('triggers Mirror Resonance callback on Energy Bolt mirror ricochets and throttles Beam Cutter pulses at 0.40s', () => {
    const energyPool = new EnergyPool({ maxEnergy: 165, regenRate: 30 });
    const mirrorHits: number[] = [];
    const boltSystem = new EnergyBoltSystem({
      energyPool,
      energyCost: 10,
      onBoltRicochet: (ev) => {
        if (ev.surfaceClass === 'mirror') mirrorHits.push(ev.bounceIndex);
      },
    });
    boltSystem.setUpgradeModifiers({ maxBounces: 6, ricochetBonusMultiplier: 2.0 });

    const world = makeFlatMirrorQuery(-12);
    const origin = new THREE.Vector3(0, 2, 0);
    const dir = new THREE.Vector3(0, 0, -1);

    // Cycle Twin-Bolt Overclock launches 2 staggered bolts for a single 10 E energy spend
    const energyBefore = energyPool.energy;
    const fired = boltSystem.tryFire(origin, origin, dir, world, { twinBolt: true });
    expect(fired).toBe(true);
    expect(boltSystem.activeBoltCount).toBe(2);
    expect(energyPool.energy).toBe(energyBefore - 10);

    // Step until both bolts reflect off the mirror monolith
    for (let i = 0; i < 15; i++) {
      boltSystem.update(0.02, world, origin);
    }
    expect(mirrorHits.length).toBeGreaterThanOrEqual(2);
    boltSystem.dispose();

    // Hover-Prism Beam Cutter throttles mirror AoE pulse emissions at 0.40s cadence
    const beamPool = new EnergyPool({ maxEnergy: 165, regenRate: 30 });
    let beamPulseCount = 0;
    const beam = new BeamCutterSystem({
      energyPool: beamPool,
      onMirrorPulse: () => {
        beamPulseCount++;
      },
    });
    expect(BEAM_MIRROR_PULSE_COOLDOWN_SEC).toBeCloseTo(0.4, 5);
    // Run 1.0s of continuous mirror slicing (0.05s steps -> pulses at t=0, t=0.40, t=0.80 => 3 pulses)
    for (let i = 0; i < 20; i++) {
      beam.update(0.05, true, origin, origin, dir, world, origin, i * 0.05);
    }
    expect(beamPulseCount).toBe(3);
    beam.dispose();
  });

  it('supports Delta Storm Salvo 5-bolt lock fan and Siege Seismic Aftershock (24m + 0.65s delayed 60% ring)', () => {
    const boltPool = new EnergyPool({ maxEnergy: 165, regenRate: 0 });
    const bolts = new EnergyBoltSystem({ energyPool: boltPool });
    const world = makeFlatMirrorQuery(-200);
    const origin = new THREE.Vector3(0, 12, 0);
    const dir = new THREE.Vector3(0, 0, -1);

    const targets = ['t1', 't2', 't3', 't4', 't5'].map((id, i) => ({
      id,
      aimPoint: new THREE.Vector3((i - 2) * 6, 12, -45),
    }));
    const launchedCount = bolts.tryFireSalvo([origin], origin, dir, world, {
      targets,
      maxBolts: 5,
    });
    expect(launchedCount).toBe(5);
    expect(bolts.activeBoltCount).toBe(5);
    bolts.dispose();

    const seismicPool = new EnergyPool({ maxEnergy: 165, regenRate: 0 });
    const detonations: Array<{ radius: number; maxDamage: number; isAftershock: boolean }> = [];
    const cannon = new SeismicCannonSystem({
      energyPool: seismicPool,
      onDetonate: (ev) => {
        detonations.push({
          radius: ev.radius,
          maxDamage: ev.maxDamage,
          isAftershock: Boolean(ev.isAftershock),
        });
      },
    });
    cannon.setUpgradeConfig({
      blastRadius: 24,
      aftershockEnabled: true,
      aftershockDelaySec: 0.65,
    });

    const wallWorld = makeFlatMirrorQuery(-10);
    expect(
      cannon.tryFire(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 2, 0), dir, wallWorld),
    ).toBe(true);

    // Step until primary shell hits wall at z=-10 (~0.15s)
    for (let i = 0; i < 12; i++) {
      cannon.update(0.02, wallWorld, i * 0.02);
    }
    expect(detonations.length).toBe(1);
    expect(detonations[0]!.radius).toBe(24);
    expect(detonations[0]!.isAftershock).toBe(false);
    expect(cannon.pendingAftershockCount).toBe(1);

    // Advance 0.70s -> delayed secondary aftershock triggers at 60% damage
    for (let i = 0; i < 14; i++) {
      cannon.update(0.05, wallWorld, 0.24 + i * 0.05);
    }
    expect(detonations.length).toBe(2);
    expect(detonations[1]!.isAftershock).toBe(true);
    expect(detonations[1]!.radius).toBe(24);
    expect(detonations[1]!.maxDamage).toBeCloseTo(
      detonations[0]!.maxDamage * SEISMIC_AFTERSHOCK_DAMAGE_MULT,
      4,
    );
    cannon.dispose();
  });

  it('tracks all SyncRingFx Mirror Pulse, Repulsor Nova, Wake Spark & Reassembly Scan rings with 0 extra shaders', () => {
    const tracked: THREE.ShaderMaterial[] = [];
    const fx = new SyncRingFx({ onMaterialCreated: (m) => tracked.push(m) });
    expect(tracked.length).toBeGreaterThanOrEqual(18);
    fx.triggerMirrorPulse(new THREE.Vector3(0, 2, 0), 34);
    fx.triggerRepulsorNova(new THREE.Vector3(5, 1, 0), 18);
    fx.triggerWakeSpark(new THREE.Vector3(-4, 1, 2));
    fx.triggerReassemblyScan(new THREE.Vector3(0, 0, 0), 0.5);
    expect(fx.activeCount).toBeGreaterThanOrEqual(6);
    fx.update(0.05, 0.05);
    fx.dispose();
  });
});

describe('v0.013 Normal Mode Death Penalty (Quanta Strip + 4.5s Base Reassembly)', () => {
  it('strips Quanta to 0 on Normal derezz, snaps to Base anchor, freezes control for 4.5s, and restores full Integrity', () => {
    const store = new UpgradeStore({ storage: null });
    store.addQuanta(240, 'normal');
    store.setCoreTier('aegis_lattice', 2, 'normal'); // maxIntegrity = 145
    const mods = store.getModifiers('normal');
    expect(mods.maxIntegrity).toBe(145);

    const energyPool = new EnergyPool({ maxEnergy: mods.maxEnergy });
    const onReassemblyComplete = vi.fn();
    const baseAnchor = new THREE.Vector3(120, 6.0, -84);

    const controller = new CycleController({
      energyPool,
      mode: 'normal',
      spawnPosition: new THREE.Vector3(12, 0, 12),
      callbacks: {
        resolveBaseReassemblyPose: () => ({
          position: baseAnchor.clone(),
          yaw: Math.PI * 0.5,
          baseName: 'WEAVERS RELAY GATE',
        }),
        onDerezz: (ev) => {
          if (ev.mode === 'normal') {
            store.stripQuantaOnDeath('normal');
            controller.setUpgradeModifiers(store.getModifiers('normal'));
          }
        },
        onReassemblyComplete,
      },
    });
    controller.setUpgradeModifiers(mods);
    expect(controller.maxIntegrity).toBe(145);

    // Inflict lethal damage in Normal Mode (strips carried Quanta, preserves permanent unlocks with 0 brown-out)
    controller.applyDamage(500);
    expect(store.getQuanta('normal')).toBe(0);
    expect(store.isBrownOut('normal')).toBe(false);
    expect(store.getModifiers('normal').maxIntegrity).toBe(145);
    expect(controller.isGameOver).toBe(false);
    expect(controller.isReassembling).toBe(true);
    expect(controller.integrity).toBe(0);

    const expectedAnchor = baseAnchor.clone().add(new THREE.Vector3(0, 0.25, 0));
    const midState = controller.getState();
    expect(midState.position.distanceTo(expectedAnchor)).toBeLessThan(0.01);
    expect(midState.reassembling).toBe(true);
    expect(midState.reassemblyBaseName).toBe('WEAVERS RELAY GATE');

    // Attempt full-throttle driving during Base Reassembly -> remains locked at base anchor
    const world = makeFlatMirrorQuery(-500);
    const driveInput = makeIdleInput({ forward: true, boost: true, jump: true });
    for (let i = 0; i < 40; i++) {
      controller.update(0.05, driveInput, world);
    }
    const halfway = controller.getState();
    expect(halfway.reassembling).toBe(true);
    expect(halfway.reassemblyProgress).toBeGreaterThan(0.4);
    expect(halfway.reassemblyProgress).toBeLessThan(0.5);
    expect(halfway.position.distanceTo(expectedAnchor)).toBeLessThan(0.01);
    expect(halfway.speed).toBe(0);
    expect(onReassemblyComplete).not.toHaveBeenCalled();

    // Finish remaining 2.5s of the 4.5s Base Reassembly sequence
    expect(NORMAL_REASSEMBLY_DURATION_SEC).toBe(4.5);
    for (let i = 0; i < 52; i++) {
      controller.update(0.05, driveInput, world);
    }
    const done = controller.getState();
    expect(controller.isReassembling).toBe(false);
    expect(done.reassembling).toBe(false);
    expect(controller.integrity).toBe(controller.maxIntegrity);
    expect(onReassemblyComplete).toHaveBeenCalledTimes(1);
  });
});
