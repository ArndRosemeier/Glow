import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  ActorSystem,
  HEAT_COOLDOWN_DELAY_SEC,
  HEAT_COOL_RATE_PER_SEC,
  QuantaSystem,
  REAPER_LANCE_DAMAGE,
  REAPER_TELEGRAPH_SEC,
  getHostileCapForHeatTier,
  type GridHeatTier,
  type HostileActorRole,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { FactionSystem } from '../src/factions/index.ts';
import {
  CycleController,
  DEFAULT_DIFFICULTY,
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  FALL_DAMAGE_SAFE_SPEED,
  getDifficultyPreset,
  sanitizeDifficultyId,
  scaleDifficultyInt,
  type DifficultyId,
  type PlayerInputState,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { DEFAULT_GLOW_SETTINGS, SettingsStore } from '../src/ui/index.ts';
import {
  SOVEREIGN_CORE_MAX_HP,
  SOVEREIGN_PYLON_MAX_HP,
  SOVEREIGN_SWEEP_DAMAGE,
  SOVEREIGN_SWEEP_DURATION_SEC,
  SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC,
  SOVEREIGN_SWEEP_TELEGRAPH_SEC,
  SectorManager,
  SovereignCoreSystem,
} from '../src/world/index.ts';

function buildDifficultyActorRig(onPlayerHit?: (damage: number) => void) {
  const scene = new THREE.Scene();
  const surfaceMaterial = createVectorSurfaceMaterial();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial,
    deltaLog: new SectorDeltaLog(),
    seed: 7731,
    streamRadius: 0,
    moteCount: 0,
  });
  sectorManager.warmupAround(0, 0, 0);
  const factionSystem = new FactionSystem();
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
  const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    surfaceMaterial,
    maxHarvesters: 0,
    maxBuilders: 0,
    onPlayerHit: onPlayerHit ? (dmg) => onPlayerHit(dmg) : undefined,
  });

  return {
    actorSystem,
    cleanup() {
      actorSystem.dispose();
      destructionSystem.dispose();
      quantaSystem.dispose();
      sectorManager.dispose();
      surfaceMaterial.dispose();
    },
  };
}

const FLAT_WORLD: WorldQuery = {
  sampleSurface: () => ({
    height: 0,
    normal: new THREE.Vector3(0, 1, 0),
    surfaceType: 'highway',
    slope: 0,
    biomeId: 'neonLattice',
  }),
  raycast: () => null,
};

const IDLE_INPUT: PlayerInputState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  boost: false,
  jump: false,
  fire: false,
};

describe('v0.030A: 5-Tier Difficulty Presets & Sanitization', () => {
  it('defines all 5 presets in DIFFICULTY_ORDER with exact 1.0x standard baseline and monotonic combat scaling', () => {
    expect(DIFFICULTY_ORDER).toEqual(['relaxed', 'standard', 'veteran', 'overclock', 'apex']);
    expect(DEFAULT_DIFFICULTY).toBe('standard');

    const std = DIFFICULTY_PRESETS.standard;
    expect(std.tier).toBe(2);
    expect(std.label).toBe('STANDARD');
    expect(std.shortLabel).toBe('STD');
    expect(std.incomingDamageMultiplier).toBe(1.0);
    expect(std.enemyHpMultiplier).toBe(1.0);
    expect(std.enemyFireRateMultiplier).toBe(1.0);
    expect(std.enemyLeadMultiplier).toBe(1.0);
    expect(std.heatGainMultiplier).toBe(1.0);
    expect(std.heatCooldownMultiplier).toBe(1.0);
    expect(std.hostileCapBonus).toBe(0);
    expect(std.sovereignHpMultiplier).toBe(1.0);
    expect(std.sovereignSweepSpeedMultiplier).toBe(1.0);
    expect(std.fallDamageMultiplier).toBe(1.0);
    expect(std.quantaRewardMultiplier).toBe(1.0);

    const ordered = DIFFICULTY_ORDER.map((id) => getDifficultyPreset(id));
    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i]!;
      expect(p.id).toBe(DIFFICULTY_ORDER[i]);
      expect(p.tier).toBe(i + 1);
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.shortLabel.length).toBeGreaterThan(0);
      expect(p.summary.length).toBeGreaterThan(0);
      expect(p.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      if (i > 0) {
        const prev = ordered[i - 1]!;
        expect(p.incomingDamageMultiplier).toBeGreaterThan(prev.incomingDamageMultiplier);
        expect(p.enemyHpMultiplier).toBeGreaterThan(prev.enemyHpMultiplier);
        expect(p.enemyFireRateMultiplier).toBeGreaterThan(prev.enemyFireRateMultiplier);
        expect(p.enemyLeadMultiplier).toBeGreaterThan(prev.enemyLeadMultiplier);
        expect(p.heatGainMultiplier).toBeGreaterThan(prev.heatGainMultiplier);
        expect(p.heatCooldownMultiplier).toBeLessThan(prev.heatCooldownMultiplier);
        expect(p.hostileCapBonus).toBeGreaterThanOrEqual(prev.hostileCapBonus);
        expect(p.sovereignHpMultiplier).toBeGreaterThan(prev.sovereignHpMultiplier);
        expect(p.sovereignSweepSpeedMultiplier).toBeGreaterThan(prev.sovereignSweepSpeedMultiplier);
        expect(p.fallDamageMultiplier).toBeGreaterThan(prev.fallDamageMultiplier);
      }
    }
  });

  it('sanitizes valid and invalid difficulty values and scales integers safely', () => {
    for (const id of DIFFICULTY_ORDER) {
      expect(sanitizeDifficultyId(id)).toBe(id);
    }
    expect(sanitizeDifficultyId('nightmare')).toBe('standard');
    expect(sanitizeDifficultyId('APEX')).toBe('standard');
    expect(sanitizeDifficultyId('toString')).toBe('standard');
    expect(sanitizeDifficultyId('')).toBe('standard');
    expect(sanitizeDifficultyId(null)).toBe('standard');
    expect(sanitizeDifficultyId(undefined)).toBe('standard');
    expect(sanitizeDifficultyId(42)).toBe('standard');

    expect(scaleDifficultyInt(100, 1.0)).toBe(100);
    expect(scaleDifficultyInt(55, 1.8, 10)).toBe(99);
    expect(scaleDifficultyInt(14, 0.45, 1)).toBe(6);
    expect(scaleDifficultyInt(2, 0.1, 4)).toBe(4);
    expect(scaleDifficultyInt(20, Number.NaN, 5)).toBe(20);
  });
});

describe('v0.030A: SettingsStore difficulty persistence', () => {
  it('defaults, persists, sanitizes, notifies, and resets difficulty in localStorage', () => {
    const backing = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => backing.get(k) ?? null,
        setItem: (k: string, v: string) => {
          backing.set(k, v);
        },
        removeItem: (k: string) => {
          backing.delete(k);
        },
      },
    };

    try {
      expect(DEFAULT_GLOW_SETTINGS.difficulty).toBe('standard');
      const store = new SettingsStore();
      expect(store.get().difficulty).toBe('standard');

      const seen: DifficultyId[] = [];
      const unsub = store.subscribe((s) => seen.push(s.difficulty));
      store.update({ difficulty: 'overclock' });
      expect(store.get().difficulty).toBe('overclock');
      expect(seen).toEqual(['overclock']);

      const reloaded = new SettingsStore();
      expect(reloaded.get().difficulty).toBe('overclock');

      backing.set('glow.settings.v1', JSON.stringify({ difficulty: 'corrupt_tier' }));
      const sanitized = new SettingsStore();
      expect(sanitized.get().difficulty).toBe('standard');

      store.resetDefaults();
      expect(store.get().difficulty).toBe('standard');
      unsub();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

describe('v0.030A: ActorSystem difficulty scaling & safe-respawn helpers', () => {
  it('scales spawned hostile HP, bolt/lance damage, heat gain/cooling, and hostile cap accurately', () => {
    const baseHpByRole: Record<HostileActorRole, number> = {
      enforcer: 55,
      interceptor: 42,
      aegis_bastion: 140,
      null_reaper: 115,
    };

    for (const diff of ['relaxed', 'standard', 'apex'] as const) {
      const hits: number[] = [];
      const rig = buildDifficultyActorRig((dmg) => hits.push(dmg));
      const { actorSystem } = rig;
      try {
        expect(actorSystem.getDifficulty()).toBe('standard');
        actorSystem.setDifficulty(diff);
        expect(actorSystem.getDifficulty()).toBe(diff);
        const preset = getDifficultyPreset(diff);

        // 1. Spawned hostile HP & synced maxHp across all 4 combat roles
        const roles: HostileActorRole[] = ['enforcer', 'interceptor', 'aegis_bastion', 'null_reaper'];
        for (let i = 0; i < roles.length; i++) {
          const role = roles[i]!;
          const snap = actorSystem.spawnHostileArchetype(role, new THREE.Vector3(i * 20, 12, 0));
          const expectedHp = scaleDifficultyInt(baseHpByRole[role], preset.enemyHpMultiplier, 10);
          expect(snap.hp).toBe(expectedHp);
          expect(snap.maxHp).toBe(expectedHp);
        }

        // 2. Hostile cap scaling per heat tier
        for (const tier of [0, 1, 2, 3, 4] as GridHeatTier[]) {
          const expectedCap = Math.max(2, getHostileCapForHeatTier(tier) + preset.hostileCapBonus);
          expect(actorSystem.getEffectiveHostileCap(tier)).toBe(expectedCap);
        }

        // 3. Grid Heat gain & passive cooldown rate
        actorSystem.addHeat(25);
        expect(actorSystem.getGridHeat().value).toBeCloseTo(25 * preset.heatGainMultiplier, 4);

        const farPos = new THREE.Vector3(0, 10, 800);
        // Advance past HEAT_COOLDOWN_DELAY_SEC (8.0s) so passive cooling is active
        const delaySteps = Math.ceil(HEAT_COOLDOWN_DELAY_SEC / 0.05) + 2;
        for (let s = 0; s < delaySteps; s++) {
          actorSystem.update(0.05, s * 0.05, farPos, false);
        }
        const heatAtCoolStart = actorSystem.getGridHeat().value;
        const coolSteps = 40; // exact 2.0s of active passive cooling
        for (let s = 0; s < coolSteps; s++) {
          actorSystem.update(0.05, (delaySteps + s) * 0.05, farPos, false);
        }
        const expectedAfterCool = Math.max(
          0,
          heatAtCoolStart - HEAT_COOL_RATE_PER_SEC * preset.heatCooldownMultiplier * 2.0,
        );
        expect(actorSystem.getGridHeat().value).toBeCloseTo(expectedAfterCool, 4);

        // 4. Hostile Null-Reaper rail-lance damage scaling (staged outside Neutral Nexus Peacekeeper range)
        actorSystem.reset(false);
        const playerPos = new THREE.Vector3(480, 30, 480);
        actorSystem.spawnHostileArchetype('null_reaper', new THREE.Vector3(480, 30, 510), 'reclaimers', {
          faceTargetPos: playerPos,
          immediateTelegraph: true,
        });
        for (let step = 0; step < Math.ceil((REAPER_TELEGRAPH_SEC + 0.6) / 0.05); step++) {
          actorSystem.update(0.05, step * 0.05, playerPos, true);
          if (hits.length > 0) break;
        }
        const expectedLanceDmg = scaleDifficultyInt(
          REAPER_LANCE_DAMAGE,
          preset.incomingDamageMultiplier,
          1,
        );
        expect(hits).toEqual([expectedLanceDmg]);
      } finally {
        rig.cleanup();
      }
    }
  });

  it('detects nearby hostiles via hasHostilesNear and clears hostiles, bolts, and sniper beams via clearHostilesAround', () => {
    const rig = buildDifficultyActorRig();
    const { actorSystem } = rig;
    try {
      const origin = new THREE.Vector3(0, 10, 0);
      expect(actorSystem.hasHostilesNear(origin, 120)).toBe(false);

      // Spawn two nearby hostiles (including an actively telegraphing Null-Reaper) and one distant Null-Reaper
      actorSystem.spawnHostileArchetype('enforcer', new THREE.Vector3(35, 14, 0));
      actorSystem.spawnHostileArchetype('null_reaper', new THREE.Vector3(-50, 14, 20), 'reclaimers', {
        faceTargetPos: origin,
        immediateTelegraph: true,
      });
      const distantReaper = actorSystem.spawnHostileArchetype(
        'null_reaper',
        new THREE.Vector3(240, 14, 0),
        'reclaimers',
        {
          faceTargetPos: origin,
          immediateTelegraph: true,
        },
      );

      expect(actorSystem.hasHostilesNear(origin, 120)).toBe(true);
      expect(actorSystem.hasHostilesNear(new THREE.Vector3(500, 10, 500), 120)).toBe(false);

      // Let the nearby enforcer fire at least one in-flight bolt before clearing
      for (let i = 0; i < 60; i++) {
        actorSystem.update(0.05, i * 0.05, origin, true);
        if (actorSystem.getStats().activeHostileBolts > 0) break;
      }
      expect(actorSystem.getStats().activeHostileBolts).toBeGreaterThan(0);

      const cleared = actorSystem.clearHostilesAround(origin, 150);
      expect(cleared).toBe(2);
      expect(actorSystem.hasHostilesNear(origin, 150)).toBe(false);
      expect(actorSystem.getStats().activeHostileBolts).toBe(0);
      expect(actorSystem.getStats().totalHostiles).toBe(1);

      // Distant Null-Reaper survives outside 150m, but its active sniper telegraph was extinguished
      const remaining = actorSystem
        .getSyncableActors()
        .find((a) => a.id === distantReaper.id);
      expect(remaining).toBeDefined();
      expect(remaining!.reaperTelegraphRemaining).toBe(0);
    } finally {
      rig.cleanup();
    }
  });
});

describe('v0.030A: SovereignCoreSystem difficulty scaling', () => {
  it('scales Core/Pylon HP (preserving live HP ratio), sweep cadence, and sweep damage across relaxed/standard/apex', () => {
    const scene = new THREE.Scene();
    const sweepHits: Array<{ difficulty: DifficultyId; damage: number }> = [];
    let currentLabel: DifficultyId = 'standard';
    const system = new SovereignCoreSystem(scene, {
      worldSeed: 4201,
      onCoreSweepHit: (_coreId, damage) => {
        sweepHits.push({ difficulty: currentLabel, damage });
      },
    });

    try {
      expect(system.getDifficulty()).toBe('standard');
      const stdSnap = system.getCoreSnapshot('halo_sovereign');
      expect(stdSnap.maxHp).toBe(SOVEREIGN_CORE_MAX_HP);
      expect(stdSnap.hp).toBe(SOVEREIGN_CORE_MAX_HP);
      expect(stdSnap.pylons[0]!.maxHp).toBe(SOVEREIGN_PYLON_MAX_HP);

      // Damage core (shield-piercing) and pylon 0 to ~50% on standard, then switch live to apex & relaxed
      const pylon0 = stdSnap.pylons[0]!;
      system.damageTarget(pylon0.id, 42); // ~50.6% remaining
      system.damageTarget('halo_sovereign:core', 168, { shieldPiercing: true }); // 168 * 1.25 = 210 => exact 50%

      const midStandard = system.getCoreSnapshot('halo_sovereign');
      const expectedCoreRatio = midStandard.hp / midStandard.maxHp;
      const expectedPylonRatio = midStandard.pylons[0]!.hp / midStandard.pylons[0]!.maxHp;
      expect(expectedCoreRatio).toBeCloseTo(0.5, 4);

      system.setDifficulty('apex');
      expect(system.getDifficulty()).toBe('apex');
      const apexPreset = getDifficultyPreset('apex');
      const apexSnap = system.getCoreSnapshot('halo_sovereign');
      expect(apexSnap.maxHp).toBe(
        scaleDifficultyInt(SOVEREIGN_CORE_MAX_HP, apexPreset.sovereignHpMultiplier, 60),
      );
      expect(apexSnap.hp / apexSnap.maxHp).toBeCloseTo(expectedCoreRatio, 2);
      expect(apexSnap.pylons[0]!.maxHp).toBe(
        scaleDifficultyInt(SOVEREIGN_PYLON_MAX_HP, apexPreset.sovereignHpMultiplier, 15),
      );
      expect(apexSnap.pylons[0]!.hp / apexSnap.pylons[0]!.maxHp).toBeCloseTo(expectedPylonRatio, 2);

      system.setDifficulty('relaxed');
      const relaxedPreset = getDifficultyPreset('relaxed');
      const relaxedSnap = system.getCoreSnapshot('halo_sovereign');
      expect(relaxedSnap.maxHp).toBe(
        scaleDifficultyInt(SOVEREIGN_CORE_MAX_HP, relaxedPreset.sovereignHpMultiplier, 60),
      );
      expect(relaxedSnap.hp / relaxedSnap.maxHp).toBeCloseTo(expectedCoreRatio, 2);
      expect(relaxedSnap.maxHp).toBeLessThan(stdSnap.maxHp);
      expect(apexSnap.maxHp).toBeGreaterThan(stdSnap.maxHp);

      // Verify sweep cadence and damage on apex vs relaxed
      const measureFirstSweep = (diff: DifficultyId): { timeToTelegraph: number; damage: number } => {
        currentLabel = diff;
        system.setDifficulty(diff);
        system.reset();
        const snap = system.getCoreSnapshot('halo_sovereign');
        const playerPos = new THREE.Vector3(snap.x + 28, snap.sweepRingY, snap.z);
        let elapsed = 0;
        let timeToTelegraph = -1;
        const startHits = sweepHits.length;
        const maxSimSec =
          SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC / 0.5 +
          SOVEREIGN_SWEEP_TELEGRAPH_SEC +
          SOVEREIGN_SWEEP_DURATION_SEC +
          1.0;

        while (elapsed < maxSimSec && sweepHits.length === startHits) {
          elapsed += 0.05;
          const hud = system.update(0.05, elapsed, playerPos, true);
          if (timeToTelegraph < 0 && hud?.sweepState === 'telegraph') {
            timeToTelegraph = elapsed;
          }
        }
        return {
          timeToTelegraph,
          damage: sweepHits[startHits]?.damage ?? 0,
        };
      };

      const relaxedSweep = measureFirstSweep('relaxed');
      const standardSweep = measureFirstSweep('standard');
      const apexSweep = measureFirstSweep('apex');

      expect(apexSweep.timeToTelegraph).toBeGreaterThan(0);
      expect(apexSweep.timeToTelegraph).toBeLessThan(standardSweep.timeToTelegraph);
      expect(standardSweep.timeToTelegraph).toBeLessThan(relaxedSweep.timeToTelegraph);

      expect(relaxedSweep.damage).toBe(
        scaleDifficultyInt(SOVEREIGN_SWEEP_DAMAGE, relaxedPreset.incomingDamageMultiplier, 4),
      );
      expect(standardSweep.damage).toBe(SOVEREIGN_SWEEP_DAMAGE);
      expect(apexSweep.damage).toBe(
        scaleDifficultyInt(SOVEREIGN_SWEEP_DAMAGE, apexPreset.incomingDamageMultiplier, 4),
      );
    } finally {
      system.dispose();
    }
  });
});

describe('v0.030A: CycleController fall-damage difficulty scaling', () => {
  it('clamps fallDamageMultiplier (0.1..3.0), scales ground impact damage, and composes cleanly with upgrades', () => {
    const simulateHardLanding = (difficultyMult: number, upgradeMult = 1.0): number => {
      const onFallImpact = vi.fn();
      const ctrl = new CycleController({
        mode: 'normal',
        spawnPosition: new THREE.Vector3(0, 0, 0),
        callbacks: { onFallImpact },
      });
      expect(ctrl.fallDamageMultiplier).toBe(1.0);
      ctrl.setFallDamageMultiplier(difficultyMult);
      ctrl.setUpgradeModifiers({ fallDamageMultiplier: upgradeMult });

      // Put cycle airborne with strong downward velocity well past FALL_DAMAGE_SAFE_SPEED
      ctrl.position.set(0, 6.0, 0);
      ctrl.velocity.set(0, -(FALL_DAMAGE_SAFE_SPEED + 20), 0);
      for (let i = 0; i < 20; i++) {
        ctrl.update(0.02, IDLE_INPUT, FLAT_WORLD);
        if (ctrl.grounded) break;
      }
      expect(onFallImpact).toHaveBeenCalledTimes(1);
      return 100 - ctrl.integrity;
    };

    const relaxedLoss = simulateHardLanding(getDifficultyPreset('relaxed').fallDamageMultiplier);
    const standardLoss = simulateHardLanding(getDifficultyPreset('standard').fallDamageMultiplier);
    const apexLoss = simulateHardLanding(getDifficultyPreset('apex').fallDamageMultiplier);
    const upgradedApexLoss = simulateHardLanding(
      getDifficultyPreset('apex').fallDamageMultiplier,
      0.5,
    );

    expect(relaxedLoss).toBeGreaterThan(0);
    expect(relaxedLoss).toBeLessThan(standardLoss);
    expect(standardLoss).toBeLessThan(apexLoss);
    expect(relaxedLoss).toBeCloseTo(standardLoss * 0.4, 3);
    expect(apexLoss).toBeCloseTo(standardLoss * 1.65, 3);
    expect(upgradedApexLoss).toBeCloseTo(apexLoss * 0.5, 3);

    // Verify clamping & NaN safety
    const ctrl = new CycleController();
    ctrl.setFallDamageMultiplier(0.01);
    expect(ctrl.fallDamageMultiplier).toBe(0.1);
    ctrl.setFallDamageMultiplier(9.5);
    expect(ctrl.fallDamageMultiplier).toBe(3.0);
    ctrl.setFallDamageMultiplier(Number.NaN);
    expect(ctrl.fallDamageMultiplier).toBe(3.0);
  });
});
