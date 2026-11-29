import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_FORM_OVERCLOCK_IDS,
  CORE_SUBROUTINES,
  DELTA_BASE_MAX_LOCKS,
  DELTA_STORM_SALVO_MAX_LOCKS,
  FORM_OVERCLOCKS,
  OVERCLOCK_LOAD_UNITS,
  ROGUE_IRONMAN_STORAGE_KEY,
  SIEGE_AFTERSHOCK_DELAY_SEC,
  SIEGE_AFTERSHOCK_SEISMIC_RADIUS_M,
  SIEGE_BASE_SEISMIC_RADIUS_M,
  SIEGE_REPULSOR_NOVA_RADIUS_M,
  SUPERLINEAR_LOAD_STEP,
  UPGRADE_NORMAL_STORAGE_KEY,
  UpgradeStore,
  computeQuantaDrainPerSec,
  computeReactorLoad,
  computeUpgradeModifiers,
  createEmptyCoreTiers,
  formatCoreTierStats,
  type RogueIronmanSnapshot,
  type UpgradeStorageLike,
} from '../src/player/upgradeSystem.ts';
import { GLOW_DESIGN_SYSTEM_STYLE_ID } from '../src/ui/designTokens.ts';
import {
  UPGRADE_MODAL_STYLE_ID,
  UpgradeModal,
  createUpgradeModalViewState,
} from '../src/ui/upgradeModal.ts';

function createMemoryStorage(): UpgradeStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

describe('Superlinear Quanta Upkeep Scaling & Reactor Load Telemetry', () => {
  it('scales drain superlinearly from 1 casual tier to stacked Tier-3 + Overclocks, and stays 0 Q/s in Sandbox', () => {
    // 0 active modules -> 0 Q/s, idle
    const idleLoad = computeReactorLoad(
      { quanta: 0, coreTiers: createEmptyCoreTiers(), overclocks: [] },
      'normal',
    );
    expect(idleLoad.drainPerSec).toBe(0);
    expect(idleLoad.loadMultiplier).toBe(1);
    expect(idleLoad.activeUnits).toBe(0);
    expect(idleLoad.heatLevel).toBe('idle');
    expect(idleLoad.powered).toBe(true);
    expect(idleLoad.brownOut).toBe(false);
    expect(idleLoad.runtimeSec).toBeNull();

    // 1 casual tier: flux_capacitor T1 -> activeUnits=1, loadMultiplier=1.0, drain=0.45 Q/s
    const oneTierState = {
      quanta: 45,
      coreTiers: { ...createEmptyCoreTiers(), flux_capacitor: 1 },
      overclocks: [],
    };
    const oneTierLoad = computeReactorLoad(oneTierState, 'normal');
    expect(oneTierLoad.activeUnits).toBe(1);
    expect(oneTierLoad.loadMultiplier).toBeCloseTo(1.0, 6);
    expect(oneTierLoad.drainPerSec).toBeCloseTo(0.45, 6);
    expect(oneTierLoad.heatLevel).toBe('nominal');
    expect(oneTierLoad.runtimeSec).toBeCloseTo(100, 6);
    expect(computeQuantaDrainPerSec(oneTierState, 'normal')).toBeCloseTo(0.45, 6);

    // 3 units: kinetic_overdrive T3 -> base=1.50, loadMult=1 + 0.14*2 = 1.28, drain=1.92 Q/s
    const threeUnitState = {
      coreTiers: { ...createEmptyCoreTiers(), kinetic_overdrive: 3 },
      overclocks: [],
    };
    const threeUnitDrain = computeQuantaDrainPerSec(threeUnitState, 'normal');
    expect(threeUnitDrain).toBeCloseTo(1.5 * (1 + SUPERLINEAR_LOAD_STEP * 2), 6);
    expect(threeUnitDrain).toBeGreaterThan(1.5); // strictly superlinear

    // Heavy stack: 1 full Tier-3 core + 3 Overclocks -> activeUnits = 3 + 2*3 = 9
    // loadMult = 1 + 0.14 * 8 = 2.12, base = 3*0.50 + 1.25 + 1.45 + 1.60 = 5.80 -> drain = 12.296 Q/s
    const stackedState = {
      quanta: 123,
      coreTiers: { ...createEmptyCoreTiers(), kinetic_overdrive: 3 },
      overclocks: [
        'cycle_twin_bolt',
        'prism_refraction_split',
        'siege_seismic_aftershock',
      ] as const,
    };
    const stackedLoad = computeReactorLoad(
      { ...stackedState, overclocks: [...stackedState.overclocks] },
      'normal',
    );
    expect(stackedLoad.activeUnits).toBe(3 + OVERCLOCK_LOAD_UNITS * 3);
    expect(stackedLoad.loadMultiplier).toBeCloseTo(2.12, 6);
    expect(stackedLoad.drainPerSec).toBeCloseTo(5.8 * 2.12, 6);
    expect(stackedLoad.drainPerSec).toBeGreaterThan(10);
    expect(stackedLoad.drainPerSec).toBeLessThan(14);
    expect(stackedLoad.heatLevel).toBe('elevated');

    // Full overload: all 4 cores T3 + all 6 overclocks -> critical heat & massive superlinear draw
    const fullOverloadState = {
      quanta: 100,
      coreTiers: {
        flux_capacitor: 3,
        prism_resonance: 3,
        kinetic_overdrive: 3,
        aegis_lattice: 3,
      },
      overclocks: [...ALL_FORM_OVERCLOCK_IDS],
    };
    const fullLoad = computeReactorLoad(fullOverloadState, 'normal');
    expect(fullLoad.activeUnits).toBe(12 + OVERCLOCK_LOAD_UNITS * 6);
    expect(fullLoad.loadMultiplier).toBeCloseTo(1 + SUPERLINEAR_LOAD_STEP * 23, 6);
    expect(fullLoad.heatLevel).toBe('critical');
    expect(fullLoad.drainPerSec).toBeGreaterThan(fullLoad.baseDrawPerSec * 4);

    // Sandbox mode: ALWAYS 0 Q/s drain & always powered even at full overload and 0 Quanta!
    const sandboxFull = computeReactorLoad({ ...fullOverloadState, quanta: 0 }, 'sandbox');
    expect(sandboxFull.drainPerSec).toBe(0);
    expect(sandboxFull.powered).toBe(true);
    expect(sandboxFull.brownOut).toBe(false);
    expect(sandboxFull.runtimeSec).toBeNull();
    expect(computeQuantaDrainPerSec(fullOverloadState, 'sandbox')).toBe(0);
  });
});

describe('Live Reactor Upkeep Tick, Smooth Brown-Out Standby & Death Quanta Strip', () => {
  it('drains Quanta over time, enters Standby brownOut reverting modifiers to baseline while remembering toggles, and recovers immediately on addQuanta()', () => {
    const store = new UpgradeStore(null);

    // Freely enable Flux T2 (0.90 base) + cycle_twin_bolt (1.25 base) with 0 upfront purchase cost
    expect(store.setCoreTier('flux_capacitor', 2, 'normal')).toBe(2);
    expect(store.toggleOverclock('cycle_twin_bolt', 'normal')).toBe(true);
    expect(store.getCoreTier('flux_capacitor', 'normal')).toBe(2);
    expect(store.hasOverclock('cycle_twin_bolt', 'normal')).toBe(true);

    // At 0 Quanta, modules are remembered but in Standby (brownOut = true -> baseline modifiers!)
    expect(store.isBrownOut('normal')).toBe(true);
    expect(store.isPowered('normal')).toBe(false);
    const standbyMods = store.getModifiers('normal');
    expect(standbyMods.brownOut).toBe(true);
    expect(standbyMods.powered).toBe(false);
    expect(standbyMods.maxEnergy).toBe(100);
    expect(standbyMods.energyRegenMultiplier).toBeCloseTo(1.0, 6);
    expect(standbyMods.cycleTwinBolt).toBe(false);
    expect(standbyMods.activeOverclocks).toEqual([]);

    // Absorb 10 Q -> snaps immediately ONLINE with full modifiers!
    store.addQuanta(10, 'normal');
    expect(store.isBrownOut('normal')).toBe(false);
    expect(store.isPowered('normal')).toBe(true);
    const onlineMods = store.getModifiers('normal');
    expect(onlineMods.powered).toBe(true);
    expect(onlineMods.brownOut).toBe(false);
    expect(onlineMods.maxEnergy).toBe(145);
    expect(onlineMods.energyRegenMultiplier).toBeCloseTo(1.36, 6);
    expect(onlineMods.cycleTwinBolt).toBe(true);

    // Compute exact drain: activeUnits = 2 + 2 = 4 -> loadMult = 1 + 0.14*3 = 1.42
    // baseSum = 2*0.45 + 1.25 = 2.15 -> drain = 2.15 * 1.42 = 3.053 Q/s
    const expectedDrain = 2.15 * 1.42;
    expect(store.getDrainPerSec('normal')).toBeCloseTo(expectedDrain, 6);

    // Tick 2.0s -> drains 6.106 Q, stays online
    const tick1 = store.tickUpkeep(2.0, 'normal');
    expect(tick1.drained).toBeCloseTo(expectedDrain * 2, 6);
    expect(tick1.quantaAfter).toBeCloseTo(10 - expectedDrain * 2, 6);
    expect(tick1.powered).toBe(true);
    expect(tick1.brownOut).toBe(false);
    expect(tick1.enteredBrownOut).toBe(false);
    expect(store.getModifiers('normal').maxEnergy).toBe(145);

    // Tick another 2.0s -> exhausts remaining Quanta smoothly into Standby brownOut!
    const tick2 = store.tickUpkeep(2.0, 'normal');
    expect(tick2.quantaAfter).toBe(0);
    expect(tick2.powered).toBe(false);
    expect(tick2.brownOut).toBe(true);
    expect(tick2.enteredBrownOut).toBe(true);

    // Modifiers reverted to baseline, yet toggles remain remembered!
    const afterBrownOut = store.getModifiers('normal');
    expect(afterBrownOut.brownOut).toBe(true);
    expect(afterBrownOut.maxEnergy).toBe(100);
    expect(afterBrownOut.cycleTwinBolt).toBe(false);
    expect(store.getCoreTier('flux_capacitor', 'normal')).toBe(2);
    expect(store.hasOverclock('cycle_twin_bolt', 'normal')).toBe(true);

    // Subsequent tick while at 0 Q stays in brownOut without re-triggering enteredBrownOut
    const tick3 = store.tickUpkeep(1.0, 'normal');
    expect(tick3.drained).toBe(0);
    expect(tick3.brownOut).toBe(true);
    expect(tick3.enteredBrownOut).toBe(false);

    // Absorbing fresh Quanta snaps everything right back online!
    store.addQuanta(25, 'normal');
    expect(store.isBrownOut('normal')).toBe(false);
    expect(store.getModifiers('normal').maxEnergy).toBe(145);
    expect(store.getModifiers('normal').cycleTwinBolt).toBe(true);
  });

  it('stripQuantaOnDeath() zeroes Quanta and puts active modules into Standby while preserving toggles and persisting Normal', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    store.addQuanta(180, 'normal');
    store.setCoreTier('aegis_lattice', 3, 'normal');
    store.toggleOverclock('siege_repulsor_nova', 'normal');
    expect(store.getModifiers('normal').maxIntegrity).toBe(165);
    expect(store.getModifiers('normal').siegeRepulsorNova).toBe(true);

    // Normal death -> strip Quanta to 0
    const lost = store.stripQuantaOnDeath('normal');
    expect(lost).toBe(180);
    expect(store.getQuanta('normal')).toBe(0);
    expect(store.isBrownOut('normal')).toBe(true);

    // Baseline stats during Standby, toggles still remembered
    expect(store.getModifiers('normal').maxIntegrity).toBe(100);
    expect(store.getModifiers('normal').siegeRepulsorNova).toBe(false);
    expect(store.getCoreTier('aegis_lattice', 'normal')).toBe(3);
    expect(store.hasOverclock('siege_repulsor_nova', 'normal')).toBe(true);

    // Reloading confirms Quanta=0 and remembered toggles persisted to glow.upgrades.normal.v1
    const reloaded = new UpgradeStore(storage);
    expect(reloaded.getQuanta('normal')).toBe(0);
    expect(reloaded.getTotalEarned('normal')).toBe(180);
    expect(reloaded.getCoreTier('aegis_lattice', 'normal')).toBe(3);
    expect(reloaded.hasOverclock('siege_repulsor_nova', 'normal')).toBe(true);
    expect(reloaded.isBrownOut('normal')).toBe(true);
  });
});

describe('Core Subroutines (0 → 3) & All 6 Form Overclocks Exact Modifier Math', () => {
  it('computes exact tier 0 → 3 stats for all 4 Core Subroutines and all 6 Form Overclocks', () => {
    const expectedFlux = [
      { maxEnergy: 100, regen: 1.0, morph: 1.4 },
      { maxEnergy: 125, regen: 1.18, morph: 1.2 },
      { maxEnergy: 145, regen: 1.36, morph: 1.05 },
      { maxEnergy: 165, regen: 1.55, morph: 0.85 },
    ];
    for (let t = 0; t <= 3; t++) {
      const m = computeUpgradeModifiers(
        { coreTiers: { ...createEmptyCoreTiers(), flux_capacitor: t }, overclocks: [] },
        'normal',
      );
      expect(m.maxEnergy).toBe(expectedFlux[t]!.maxEnergy);
      expect(m.energyRegenMultiplier).toBeCloseTo(expectedFlux[t]!.regen, 6);
      expect(m.morphLockoutSec).toBeCloseTo(expectedFlux[t]!.morph, 6);
    }

    const expectedPrism = [
      { radius: 18, dmg: 32, bonus: 0.25, mult: 1.25, ricochets: 3 },
      { radius: 23, dmg: 44, bonus: 0.45, mult: 1.45, ricochets: 4 },
      { radius: 28, dmg: 58, bonus: 0.7, mult: 1.7, ricochets: 5 },
      { radius: 34, dmg: 74, bonus: 1.0, mult: 2.0, ricochets: 6 },
    ];
    for (let t = 0; t <= 3; t++) {
      const m = computeUpgradeModifiers(
        { coreTiers: { ...createEmptyCoreTiers(), prism_resonance: t }, overclocks: [] },
        'normal',
      );
      expect(m.mirrorPulseRadius).toBe(expectedPrism[t]!.radius);
      expect(m.mirrorPulseDamage).toBe(expectedPrism[t]!.dmg);
      expect(m.mirrorRicochetBonus).toBeCloseTo(expectedPrism[t]!.bonus, 6);
      expect(m.mirrorRicochetMultiplier).toBeCloseTo(expectedPrism[t]!.mult, 6);
      expect(m.maxRicochets).toBe(expectedPrism[t]!.ricochets);
    }

    const expectedKinetic = [
      { speed: 1.0, drain: 1.0, elastic: 1.0 },
      { speed: 1.08, drain: 0.88, elastic: 1.1 },
      { speed: 1.16, drain: 0.76, elastic: 1.2 },
      { speed: 1.24, drain: 0.65, elastic: 1.3 },
    ];
    for (let t = 0; t <= 3; t++) {
      const m = computeUpgradeModifiers(
        { coreTiers: { ...createEmptyCoreTiers(), kinetic_overdrive: t }, overclocks: [] },
        'normal',
      );
      expect(m.boostSpeedMultiplier).toBeCloseTo(expectedKinetic[t]!.speed, 6);
      expect(m.boostDrainMultiplier).toBeCloseTo(expectedKinetic[t]!.drain, 6);
      expect(m.elasticLaunchMultiplier).toBeCloseTo(expectedKinetic[t]!.elastic, 6);
    }

    const expectedAegis = [
      { hp: 100, fall: 1.0, enforcer: 1.0 },
      { hp: 125, fall: 0.78, enforcer: 0.9 },
      { hp: 145, fall: 0.56, enforcer: 0.82 },
      { hp: 165, fall: 0.35, enforcer: 0.74 },
    ];
    for (let t = 0; t <= 3; t++) {
      const m = computeUpgradeModifiers(
        { coreTiers: { ...createEmptyCoreTiers(), aegis_lattice: t }, overclocks: [] },
        'normal',
      );
      expect(m.maxIntegrity).toBe(expectedAegis[t]!.hp);
      expect(m.fallDamageMultiplier).toBeCloseTo(expectedAegis[t]!.fall, 6);
      expect(m.enforcerDamageMultiplier).toBeCloseTo(expectedAegis[t]!.enforcer, 6);
    }

    // All 6 Form Overclocks
    const base = computeUpgradeModifiers(
      { coreTiers: createEmptyCoreTiers(), overclocks: [] },
      'normal',
    );
    expect(base.deltaMaxLocks).toBe(DELTA_BASE_MAX_LOCKS);
    expect(base.siegeSeismicRadius).toBe(SIEGE_BASE_SEISMIC_RADIUS_M);

    const allMods = computeUpgradeModifiers(
      { coreTiers: createEmptyCoreTiers(), overclocks: [...ALL_FORM_OVERCLOCK_IDS] },
      'normal',
    );
    expect(allMods.cycleTwinBolt).toBe(true);
    expect(allMods.cycleHardlightWake).toBe(true);
    expect(allMods.prismRefractionSplit).toBe(true);
    expect(allMods.deltaStormSalvo).toBe(true);
    expect(allMods.deltaMaxLocks).toBe(DELTA_STORM_SALVO_MAX_LOCKS);
    expect(allMods.deltaLockConeMultiplier).toBeGreaterThan(1.0);
    expect(allMods.siegeSeismicAftershock).toBe(true);
    expect(allMods.siegeSeismicRadius).toBe(SIEGE_AFTERSHOCK_SEISMIC_RADIUS_M);
    expect(allMods.siegeAftershockDelaySec).toBeCloseTo(SIEGE_AFTERSHOCK_DELAY_SEC, 6);
    expect(allMods.siegeRepulsorNova).toBe(true);
    expect(allMods.siegeRepulsorNovaRadius).toBe(SIEGE_REPULSOR_NOVA_RADIUS_M);

    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(formatCoreTierStats(id, 3).length).toBeGreaterThan(10);
    }
  });
});

describe('Sandbox Infinite 0 Q/s Power & Normal Persistence Isolation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('powers all Sandbox modules infinitely at 0 Q/s without mutating Normal saved state', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    // Seed Normal state
    store.addQuanta(95, 'normal');
    store.setCoreTier('aegis_lattice', 1, 'normal');
    const persistedBefore = storage.getItem(UPGRADE_NORMAL_STORAGE_KEY);
    expect(persistedBefore).not.toBeNull();

    // Crank Sandbox to full overload at 0 Quanta
    expect(store.getQuanta('sandbox')).toBe(0);
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(store.setSandboxCoreTier(id, 3)).toBe(3);
    }
    for (const id of ALL_FORM_OVERCLOCK_IDS) {
      expect(store.toggleOverclock(id, 'sandbox')).toBe(true);
    }

    // Sandbox drain is 0 Q/s, tickUpkeep never enters brownOut, full modifiers apply!
    expect(store.getDrainPerSec('sandbox')).toBe(0);
    const tick = store.tickUpkeep(120, 'sandbox');
    expect(tick.drained).toBe(0);
    expect(tick.powered).toBe(true);
    expect(tick.brownOut).toBe(false);

    const sandboxMods = store.getModifiers('sandbox');
    expect(sandboxMods.powered).toBe(true);
    expect(sandboxMods.maxEnergy).toBe(165);
    expect(sandboxMods.mirrorPulseRadius).toBe(34);
    expect(sandboxMods.deltaMaxLocks).toBe(5);
    expect(sandboxMods.siegeSeismicRadius).toBe(24);

    // Toggle off & disableAllModules work cleanly in Sandbox
    expect(store.toggleOverclock('delta_storm_salvo', 'sandbox')).toBe(false);
    expect(store.hasOverclock('delta_storm_salvo', 'sandbox')).toBe(false);
    store.disableAllModules('sandbox');
    expect(store.getModifiers('sandbox').maxEnergy).toBe(100);

    // Normal state & persisted storage remain 100% untouched!
    expect(store.getQuanta('normal')).toBe(95);
    expect(store.getCoreTier('aegis_lattice', 'normal')).toBe(1);
    expect(store.getCoreTier('flux_capacitor', 'normal')).toBe(0);
    expect(storage.getItem(UPGRADE_NORMAL_STORAGE_KEY)).toBe(persistedBefore);
  });

  it('persists Normal quanta/tiers/overclocks/totalEarned across reload and handles corrupt storage safely', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    store.addQuanta(120, 'normal');
    store.setCoreTier('prism_resonance', 2, 'normal');
    store.toggleOverclock('prism_refraction_split', 'normal');
    store.tickUpkeep(1.5, 'normal');

    const expectedQuanta = store.getQuanta('normal');
    expect(expectedQuanta).toBeLessThan(120);
    expect(expectedQuanta).toBeGreaterThan(100);

    const reloaded = new UpgradeStore(storage);
    expect(reloaded.getQuanta('normal')).toBeCloseTo(expectedQuanta, 6);
    expect(reloaded.getTotalEarned('normal')).toBe(120);
    expect(reloaded.getCoreTier('prism_resonance', 'normal')).toBe(2);
    expect(reloaded.hasOverclock('prism_refraction_split', 'normal')).toBe(true);

    // Corrupt storage never throws
    const badStorage: UpgradeStorageLike = {
      getItem: () => '{broken-json',
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const safeStore = new UpgradeStore(badStorage);
    expect(safeStore.getQuanta('normal')).toBe(0);
    expect(() => safeStore.addQuanta(50, 'normal')).not.toThrow();
    expect(safeStore.hasSavedRogueRun()).toBe(false);
    expect(safeStore.consumeRogueRun()).toBeNull();
  });
});

describe('Authentic Ironman Rogue Persistence (Delete-on-Load)', () => {
  it('persists live Rogue snapshot, deletes glow.rogueRun.v1 IMMEDIATELY on consumeRogueRun(), and wipes on permadeath', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    expect(store.hasSavedRogueRun()).toBe(false);
    expect(store.consumeRogueRun()).toBeNull();

    const snapshot: RogueIronmanSnapshot = {
      version: 1,
      savedAt: 1795900800000,
      quanta: 142.5,
      coreTiers: {
        flux_capacitor: 2,
        prism_resonance: 1,
        kinetic_overdrive: 3,
        aegis_lattice: 1,
      },
      overclocks: ['cycle_twin_bolt', 'delta_storm_salvo'],
      unlockedForms: ['cycle', 'hover_prism', 'delta_wing'],
      integrity: 87.5,
      position: [128.25, 14.5, -310.75],
      yaw: 1.234,
      activeFormId: 'delta_wing',
      factionStandings: {
        weavers: 42,
        archivists: 68,
        architects: -15,
        reclaimers: 0,
      },
    };

    store.saveRogueRun(snapshot);
    expect(storage.map.has(ROGUE_IRONMAN_STORAGE_KEY)).toBe(true);
    expect(store.hasSavedRogueRun()).toBe(true);

    // Fresh store instance sees saved run
    const resumedSession = new UpgradeStore(storage);
    expect(resumedSession.hasSavedRogueRun()).toBe(true);

    // consumeRogueRun() returns exact snapshot AND immediately deletes glow.rogueRun.v1
    const consumed = resumedSession.consumeRogueRun();
    expect(consumed).toEqual(snapshot);
    expect(storage.map.has(ROGUE_IRONMAN_STORAGE_KEY)).toBe(false);
    expect(resumedSession.hasSavedRogueRun()).toBe(false);
    expect(store.hasSavedRogueRun()).toBe(false);
    expect(resumedSession.consumeRogueRun()).toBeNull();

    // Hydrate Rogue runtime and verify live upkeep works without touching Normal
    resumedSession.applyRogueResume(consumed!);
    expect(resumedSession.getQuanta('rogue')).toBeCloseTo(142.5, 6);
    expect(resumedSession.getCoreTier('kinetic_overdrive', 'rogue')).toBe(3);
    expect(resumedSession.getModifiers('rogue').deltaMaxLocks).toBe(5);
    expect(resumedSession.getQuanta('normal')).toBe(0);

    // Permadeath wipe clears both storage key and runtime state
    resumedSession.saveRogueRun(snapshot);
    expect(resumedSession.hasSavedRogueRun()).toBe(true);
    resumedSession.wipeRogueRun();
    resumedSession.resetRogueRuntime();

    expect(resumedSession.hasSavedRogueRun()).toBe(false);
    expect(storage.map.has(ROGUE_IRONMAN_STORAGE_KEY)).toBe(false);
    expect(resumedSession.consumeRogueRun()).toBeNull();
    expect(resumedSession.getQuanta('rogue')).toBe(0);
    expect(resumedSession.getCoreTier('flux_capacitor', 'rogue')).toBe(0);
    expect(resumedSession.hasOverclock('delta_storm_salvo', 'rogue')).toBe(false);
  });
});

describe('UpgradeModal — Headless Node Lifecycle & Live Upkeep Vector DOM Render', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('operates safely as a no-op in headless Node without document or container', () => {
    const onClose = vi.fn();
    const modal = new UpgradeModal(null, { onClose });

    expect(modal.isOpen).toBe(false);
    modal.setViewState({
      mode: 'normal',
      quanta: 90,
      coreTiers: { ...createEmptyCoreTiers(), flux_capacitor: 2 },
      activeOverclocks: ['cycle_twin_bolt'],
    });
    modal.open();
    expect(modal.isOpen).toBe(true);
    expect(modal.toggle()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(() => modal.dispose()).not.toThrow();
  });

  it('renders live Quanta telemetry, heat badges, ONLINE/STANDBY pills, universal -/+ steppers & OFF/ON toggles', () => {
    type Listener = (ev: { target: unknown }) => void;

    class MockElement {
      readonly tagName: string;
      id = '';
      textContent = '';
      className = '';
      disabled = false;
      dataset: Record<string, string> = {};
      attributes: Record<string, string> = {};
      children: MockElement[] = [];
      private _innerHTML = '';
      private readonly listeners = new Map<string, Listener[]>();
      private readonly refs = new Map<string, MockElement>();
      removed = false;

      readonly classList = {
        add: (...cls: string[]) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.add(c);
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls: string[]) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = Array.from(set).join(' ');
        },
        contains: (c: string) => this.className.split(/\s+/).filter(Boolean).includes(c),
      };

      constructor(tagName: string) {
        this.tagName = tagName.toUpperCase();
      }

      get innerHTML(): string {
        return this._innerHTML;
      }

      set innerHTML(html: string) {
        this._innerHTML = html;
        this.refs.clear();
        const refRegex = /data-ref="([^"]+)"/g;
        let match: RegExpExecArray | null;
        while ((match = refRegex.exec(html)) !== null) {
          const refName = match[1]!;
          const child = new MockElement('div');
          child.dataset['ref'] = refName;
          this.refs.set(refName, child);
        }
      }

      setAttribute(name: string, value: string): void {
        this.attributes[name] = value;
      }

      appendChild(child: MockElement): MockElement {
        this.children.push(child);
        return child;
      }

      addEventListener(type: string, cb: Listener): void {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }

      dispatchClick(target: unknown = this): void {
        for (const cb of this.listeners.get('click') ?? []) {
          cb({ target });
        }
      }

      querySelector(selector: string): MockElement | null {
        const m = selector.match(/\[data-ref="([^"]+)"\]/);
        if (m) {
          return this.refs.get(m[1]!) ?? null;
        }
        return null;
      }

      closest(selector: string): MockElement | null {
        if (selector === 'button[data-action]' && this.tagName === 'BUTTON' && this.dataset['action']) {
          return this;
        }
        return null;
      }

      remove(): void {
        this.removed = true;
      }
    }

    const head = new MockElement('head');
    const container = new MockElement('div');
    const stylesById = new Map<string, MockElement>();

    vi.stubGlobal('document', {
      head: {
        appendChild: (el: MockElement) => {
          if (el.id) stylesById.set(el.id, el);
          return head.appendChild(el);
        },
      },
      getElementById: (id: string) => stylesById.get(id) ?? null,
      createElement: (tag: string) => new MockElement(tag),
    });

    const store = new UpgradeStore(null);
    store.addQuanta(128, 'normal');
    store.setCoreTier('flux_capacitor', 2, 'normal');
    store.toggleOverclock('cycle_twin_bolt', 'normal');

    const onSetCoreTier = vi.fn();
    const onToggleOverclock = vi.fn();
    const onDisableAll = vi.fn();
    const onClose = vi.fn();
    const onUiInteract = vi.fn();

    const modal = new UpgradeModal(container as unknown as HTMLElement, {
      onSetCoreTier,
      onToggleOverclock,
      onDisableAll,
      onClose,
      onUiInteract,
    });

    expect(stylesById.has(GLOW_DESIGN_SYSTEM_STYLE_ID)).toBe(true);
    expect(stylesById.has(UPGRADE_MODAL_STYLE_ID)).toBe(true);
    const backdrop = container.children[0]!;
    expect(backdrop.classList.contains('gvec-backdrop')).toBe(true);
    expect(backdrop.innerHTML).toContain('gvec-panel');
    expect(backdrop.innerHTML).toContain('gvec-scroll');

    // Normal mode ONLINE with ~41s runtime (128 / 3.053 = 41.9s -> 41S)
    modal.setViewState(createUpgradeModalViewState(store, 'normal', ['cycle']));
    modal.open();

    const modePill = backdrop.querySelector('[data-ref="modePill"]')!;
    const statusPill = backdrop.querySelector('[data-ref="statusPill"]')!;
    const quantaBadge = backdrop.querySelector('[data-ref="quantaBadge"]')!;
    const drainBadge = backdrop.querySelector('[data-ref="drainBadge"]')!;
    const loadBadge = backdrop.querySelector('[data-ref="loadBadge"]')!;
    const runtimeBadge = backdrop.querySelector('[data-ref="runtimeBadge"]')!;
    const coreList = backdrop.querySelector('[data-ref="coreList"]')!;
    const overclockList = backdrop.querySelector('[data-ref="overclockList"]')!;

    expect(modePill.textContent).toBe('NORMAL');
    expect(statusPill.textContent).toBe('ONLINE');
    expect(quantaBadge.textContent).toBe('◈ 128 Q');
    expect(drainBadge.textContent).toBe('DRAIN: 3.1 Q/S');
    expect(loadBadge.textContent).toBe('LOAD ×1.42');
    expect(loadBadge.className).toContain('heat-nominal');
    expect(runtimeBadge.textContent).toBe('RUN TIME: 41S');

    // Universal -/+ steppers and OFF/ON toggles present even in Normal mode!
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(coreList.innerHTML).toContain(CORE_SUBROUTINES[id].name);
    }
    expect(coreList.innerHTML).toContain('data-action="core-dec"');
    expect(coreList.innerHTML).toContain('data-action="core-inc"');
    expect(coreList.innerHTML).toContain('■');
    expect(coreList.innerHTML).toContain('□');

    for (const badge of ['[1] CYCLE', '[2] PRISM', '[3] DELTA', '[4] SIEGE']) {
      expect(overclockList.innerHTML).toContain(badge);
    }
    for (const id of ALL_FORM_OVERCLOCK_IDS) {
      expect(overclockList.innerHTML).toContain(FORM_OVERCLOCKS[id].name);
    }
    expect(overclockList.innerHTML).toContain('>ON<');
    expect(overclockList.innerHTML).toContain('>OFF<');

    // Heavy load + 0 Quanta in Rogue -> STANDBY (NO QUANTA), critical heat badge, RUN TIME: 0S
    modal.setViewState({
      mode: 'rogue',
      quanta: 0,
      coreTiers: {
        flux_capacitor: 3,
        prism_resonance: 3,
        kinetic_overdrive: 3,
        aegis_lattice: 3,
      },
      activeOverclocks: ['cycle_twin_bolt', 'delta_storm_salvo', 'siege_seismic_aftershock'],
    });
    expect(modePill.textContent).toBe('ROGUE');
    expect(statusPill.textContent).toBe('STANDBY (NO QUANTA)');
    expect(statusPill.className).toContain('status-standby');
    expect(loadBadge.className).toContain('heat-critical');
    expect(runtimeBadge.textContent).toBe('RUN TIME: 0S');
    expect(coreList.innerHTML).toContain('is-standby');

    // Sandbox mode -> ONLINE, SANDBOX · 0 Q/S, RUN TIME: ∞
    modal.setViewState({
      mode: 'sandbox',
      quanta: 0,
      coreTiers: { ...createEmptyCoreTiers(), prism_resonance: 2 },
      activeOverclocks: ['siege_repulsor_nova'],
    });
    expect(modePill.textContent).toBe('SANDBOX');
    expect(statusPill.textContent).toBe('ONLINE');
    expect(drainBadge.textContent).toBe('SANDBOX · 0 Q/S');
    expect(runtimeBadge.textContent).toBe('RUN TIME: ∞');

    // Interactive click delegation checks
    const incBtn = new MockElement('button');
    incBtn.dataset['action'] = 'core-inc';
    incBtn.dataset['coreId'] = 'prism_resonance';
    backdrop.dispatchClick(incBtn);
    expect(onSetCoreTier).toHaveBeenCalledWith('prism_resonance', 3);

    const decBtn = new MockElement('button');
    decBtn.dataset['action'] = 'core-dec';
    decBtn.dataset['coreId'] = 'prism_resonance';
    backdrop.dispatchClick(decBtn);
    expect(onSetCoreTier).toHaveBeenCalledWith('prism_resonance', 1);

    const toggleBtn = new MockElement('button');
    toggleBtn.dataset['action'] = 'toggle-overclock';
    toggleBtn.dataset['overclockId'] = 'delta_storm_salvo';
    backdrop.dispatchClick(toggleBtn);
    expect(onToggleOverclock).toHaveBeenCalledWith('delta_storm_salvo');

    const disableAllBtn = new MockElement('button');
    disableAllBtn.dataset['action'] = 'disable-all';
    backdrop.dispatchClick(disableAllBtn);
    expect(onDisableAll).toHaveBeenCalledTimes(1);
    expect(onUiInteract).toHaveBeenCalledTimes(4);

    // Backdrop click closes modal
    backdrop.dispatchClick(backdrop);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    modal.dispose();
    expect(backdrop.removed).toBe(true);
  });
});
