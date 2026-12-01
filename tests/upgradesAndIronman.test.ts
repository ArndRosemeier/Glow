import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_FORM_OVERCLOCK_IDS,
  CORE_SUBROUTINES,
  CORE_TIER_UNLOCK_COSTS,
  DELTA_BASE_MAX_LOCKS,
  DELTA_STORM_SALVO_MAX_LOCKS,
  FIELD_REPAIR_COOLDOWN_SEC,
  FIELD_REPAIR_INTEGRITY_AMOUNT,
  FIELD_REPAIR_QUANTA_COST,
  FORM_OVERCLOCKS,
  OVERCLOCK_UNLOCK_COST,
  OVERDRIVE_COOLDOWN_SEC,
  OVERDRIVE_DURATION_SEC,
  OVERDRIVE_QUANTA_COST,
  OVERDRIVE_TOP_SPEED_MULTIPLIER,
  OVERDRIVE_WEAPON_DAMAGE_MULTIPLIER,
  ROGUE_IRONMAN_STORAGE_KEY,
  SIEGE_AFTERSHOCK_DELAY_SEC,
  SIEGE_AFTERSHOCK_SEISMIC_RADIUS_M,
  SIEGE_BASE_SEISMIC_RADIUS_M,
  SIEGE_REPULSOR_NOVA_RADIUS_M,
  UPGRADE_NORMAL_STORAGE_KEY,
  UpgradeStore,
  computeDrainPerSec,
  computeQuantaDrainPerSec,
  computeReactorLoad,
  computeUpgradeModifiers,
  createEmptyCoreTiers,
  formatCoreTierStats,
  getCoreTierUnlockCost,
  getOverclockUnlockCost,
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

describe('Zero Passive Travel Drain & Reactor Telemetry', () => {
  it('incurs 0 Q/s passive drain for any equipped loadout across Normal, Rogue, and Sandbox with zero Standby flicker', () => {
    const fullLoadout = {
      quanta: 0,
      coreTiers: {
        flux_capacitor: 3,
        prism_resonance: 3,
        kinetic_overdrive: 3,
        aegis_lattice: 3,
      },
      overclocks: [...ALL_FORM_OVERCLOCK_IDS],
    };

    for (const mode of ['normal', 'rogue', 'sandbox'] as const) {
      const load = computeReactorLoad(fullLoadout, mode);
      expect(load.drainPerSec).toBe(0);
      expect(load.baseDrawPerSec).toBe(0);
      expect(load.powered).toBe(true);
      expect(load.brownOut).toBe(false);
      expect(load.runtimeSec).toBeNull();
      expect(computeQuantaDrainPerSec(fullLoadout, mode)).toBe(0);
      expect(computeDrainPerSec(fullLoadout, mode)).toBe(0);
    }

    const store = new UpgradeStore(null);
    store.addQuanta(100, 'normal');
    store.setCoreTier('flux_capacitor', 1, 'normal');

    const tick = store.tickUpkeep(120, 'normal');
    expect(tick.drained).toBe(0);
    expect(tick.drainPerSec).toBe(0);
    expect(tick.quantaAfter).toBe(100);
    expect(tick.powered).toBe(true);
    expect(tick.brownOut).toBe(false);
    expect(tick.enteredBrownOut).toBe(false);
    expect(store.getQuanta('normal')).toBe(100);
  });
});

describe('Permanent Quanta Unlocks & Free Toggling', () => {
  it('unlocks Tier 1 at 0 Q, Tier 2 for 140 Q, Tier 3 for 300 Q, and Overclocks for 180 Q, with 0 Q free toggles thereafter', () => {
    const store = new UpgradeStore(null);

    expect(CORE_TIER_UNLOCK_COSTS).toEqual([0, 0, 140, 300]);
    expect(getCoreTierUnlockCost('flux_capacitor', 1)).toBe(0);
    expect(getCoreTierUnlockCost('flux_capacitor', 2)).toBe(140);
    expect(getCoreTierUnlockCost('flux_capacitor', 3)).toBe(300);
    expect(getOverclockUnlockCost('cycle_twin_bolt')).toBe(OVERCLOCK_UNLOCK_COST);
    expect(OVERCLOCK_UNLOCK_COST).toBe(180);

    // Tier 1 is unlocked from second zero at 0 Q
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(store.isCoreTierUnlocked('normal', id, 1)).toBe(true);
      expect(store.isCoreTierUnlocked('normal', id, 2)).toBe(false);
      expect(store.isCoreTierUnlocked('normal', id, 3)).toBe(false);
    }
    expect(store.setCoreTier('flux_capacitor', 1, 'normal')).toBe(1);
    expect(store.getEffectiveModifiers('normal').maxEnergy).toBe(125);

    // Tier 2 blocked without 140 Q; Tier 3 blocked until Tier 2 is unlocked
    expect(store.unlockCoreTier('normal', 'flux_capacitor', 2)).toEqual({
      ok: false,
      reason: 'insufficient_quanta',
      cost: 140,
    });
    expect(store.unlockCoreTier('normal', 'flux_capacitor', 3)).toEqual({
      ok: false,
      reason: 'requires_prev_tier',
      cost: 300,
    });
    expect(store.setCoreTier('flux_capacitor', 2, 'normal')).toBe(1);

    // Earn 500 Q -> unlock T2 (140 Q) & T3 (300 Q), leaving 60 Q
    store.addQuanta(500, 'normal');
    expect(store.unlockCoreTier('normal', 'flux_capacitor', 2)).toEqual({ ok: true, cost: 140 });
    expect(store.getQuanta('normal')).toBe(360);
    expect(store.getCoreTier('flux_capacitor', 'normal')).toBe(2); // auto-equipped!
    expect(store.isCoreTierUnlocked('normal', 'flux_capacitor', 2)).toBe(true);

    // Re-unlocking already unlocked tier is a clean no-op
    expect(store.unlockCoreTier('normal', 'flux_capacitor', 2)).toEqual({
      ok: false,
      reason: 'already_unlocked',
      cost: 140,
    });

    expect(store.unlockCoreTier('normal', 'flux_capacitor', 3)).toEqual({ ok: true, cost: 300 });
    expect(store.getQuanta('normal')).toBe(60);
    expect(store.getCoreTier('flux_capacitor', 'normal')).toBe(3);

    // Toggling freely between T0, T1, T2, T3 spends 0 Q
    expect(store.setCoreTier('flux_capacitor', 0, 'normal')).toBe(0);
    expect(store.setCoreTier('flux_capacitor', 3, 'normal')).toBe(3);
    expect(store.setCoreTier('flux_capacitor', 2, 'normal')).toBe(2);
    expect(store.getQuanta('normal')).toBe(60);

    // Overclock locked when Quanta < 180 Q
    expect(store.isOverclockUnlocked('normal', 'cycle_twin_bolt')).toBe(false);
    expect(store.unlockOverclock('normal', 'cycle_twin_bolt')).toEqual({
      ok: false,
      reason: 'insufficient_quanta',
      cost: 180,
    });
    expect(store.unlockOrToggleOverclock('normal', 'cycle_twin_bolt')).toEqual({
      ok: false,
      enabled: false,
      action: 'locked',
      reason: 'locked',
      cost: 180,
    });
    expect(store.toggleOverclock('cycle_twin_bolt', 'normal')).toBe(false);

    // Earn +140 Q -> 200 Q -> unlock Overclock permanently for 180 Q -> 20 Q remaining
    store.addQuanta(140, 'normal');
    expect(store.unlockOverclock('normal', 'cycle_twin_bolt')).toEqual({ ok: true, cost: 180 });
    expect(store.getQuanta('normal')).toBe(20);
    expect(store.isOverclockUnlocked('normal', 'cycle_twin_bolt')).toBe(true);
    expect(store.hasOverclock('cycle_twin_bolt', 'normal')).toBe(true);

    // Toggling unlocked Overclock OFF and back ON is 100% free
    expect(store.toggleOverclock('cycle_twin_bolt', 'normal')).toBe(false);
    expect(store.toggleOverclock('cycle_twin_bolt', 'normal')).toBe(true);
    expect(store.getQuanta('normal')).toBe(20);

    // Smart toggleOverclock auto-unlocks another Overclock when player has >= 180 Q
    store.addQuanta(180, 'normal'); // 200 Q
    const autoUnlock = store.unlockOrToggleOverclock('normal', 'delta_storm_salvo');
    expect(autoUnlock).toEqual({ ok: true, enabled: true, action: 'unlocked', cost: 180 });
    expect(store.getQuanta('normal')).toBe(20);
    expect(store.isOverclockUnlocked('normal', 'delta_storm_salvo')).toBe(true);
  });

  it('stripQuantaOnDeath() zeroes unspent Quanta while keeping all permanent unlocks intact and online', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    store.addQuanta(700, 'normal');
    expect(store.unlockCoreTier('normal', 'aegis_lattice', 2).ok).toBe(true);
    expect(store.unlockCoreTier('normal', 'aegis_lattice', 3).ok).toBe(true);
    expect(store.unlockOverclock('normal', 'siege_repulsor_nova').ok).toBe(true);
    expect(store.getQuanta('normal')).toBe(80);

    const lost = store.stripQuantaOnDeath('normal');
    expect(lost).toBe(80);
    expect(store.getQuanta('normal')).toBe(0);
    expect(store.isBrownOut('normal')).toBe(false);
    expect(store.isPowered('normal')).toBe(true);

    // Permanent unlocks stay online even at 0 carried Quanta!
    expect(store.getEffectiveModifiers('normal').maxIntegrity).toBe(165);
    expect(store.getEffectiveModifiers('normal').siegeRepulsorNova).toBe(true);

    // Reloading from storage preserves permanent unlocks
    const reloaded = new UpgradeStore(storage);
    expect(reloaded.getQuanta('normal')).toBe(0);
    expect(reloaded.isCoreTierUnlocked('normal', 'aegis_lattice', 3)).toBe(true);
    expect(reloaded.isOverclockUnlocked('normal', 'siege_repulsor_nova')).toBe(true);
    expect(reloaded.getCoreTier('aegis_lattice', 'normal')).toBe(3);
    expect(reloaded.hasOverclock('siege_repulsor_nova', 'normal')).toBe(true);
  });
});

describe('Active Quanta Overdrive Surge & Tactical Field Repair', () => {
  it('activates 18s Hyper-Overdrive for 80 Q with +35% weapon DMG, +20% speed, 0 boost drain, and 6s cooldown', () => {
    const store = new UpgradeStore(null);

    // Cannot activate at 0 Q
    expect(store.getOverdriveState('normal')).toEqual({
      active: false,
      remainingSec: 0,
      durationSec: OVERDRIVE_DURATION_SEC,
      cooldownSec: 0,
      cost: OVERDRIVE_QUANTA_COST,
      canActivate: false,
    });
    expect(store.triggerOverdrive('normal')).toEqual({
      ok: false,
      reason: 'insufficient_quanta',
      remainingSec: 0,
    });

    // Add 160 Q and equip Kinetic T1
    store.addQuanta(160, 'normal');
    store.setCoreTier('kinetic_overdrive', 1, 'normal');
    expect(store.getOverdriveState().canActivate).toBe(true);

    const baseMods = store.getEffectiveModifiers('normal');
    expect(baseMods.overdriveActive).toBe(false);
    expect(baseMods.weaponDamageMultiplier).toBeCloseTo(1.0, 6);
    expect(baseMods.topSpeedMultiplier).toBeCloseTo(1.0, 6);
    expect(baseMods.boostDrainMultiplier).toBeCloseTo(0.88, 6);

    // Trigger Overdrive -> spends 80 Q -> 18s active
    const trig = store.triggerOverdrive('normal');
    expect(trig).toEqual({ ok: true, remainingSec: OVERDRIVE_DURATION_SEC });
    expect(store.getQuanta('normal')).toBe(80);

    // Cannot re-trigger while already active
    expect(store.triggerOverdrive('normal')).toEqual({
      ok: false,
      reason: 'already_active',
      remainingSec: OVERDRIVE_DURATION_SEC,
    });

    const odMods = store.getEffectiveModifiers('normal');
    expect(odMods.overdriveActive).toBe(true);
    expect(odMods.overdriveRemainingSec).toBeCloseTo(OVERDRIVE_DURATION_SEC, 6);
    expect(odMods.weaponDamageMultiplier).toBeCloseTo(OVERDRIVE_WEAPON_DAMAGE_MULTIPLIER, 6);
    expect(odMods.topSpeedMultiplier).toBeCloseTo(OVERDRIVE_TOP_SPEED_MULTIPLIER, 6);
    expect(odMods.boostSpeedMultiplier).toBeCloseTo(1.08 * OVERDRIVE_TOP_SPEED_MULTIPLIER, 6);
    expect(odMods.boostDrainMultiplier).toBe(0);

    // Tick 10s via tickTimers -> 8s left
    store.tickTimers(10);
    expect(store.getOverdriveState('normal').active).toBe(true);
    expect(store.getOverdriveState('normal').remainingSec).toBeCloseTo(8, 6);

    // Tick remaining 8s via tickUpkeep (backwards compat) -> expires into 6s cooldown!
    store.tickUpkeep(8, 'normal');
    const cooling = store.getOverdriveState('normal');
    expect(cooling.active).toBe(false);
    expect(cooling.remainingSec).toBe(0);
    expect(cooling.cooldownSec).toBeCloseTo(OVERDRIVE_COOLDOWN_SEC, 6);
    expect(cooling.canActivate).toBe(false);

    expect(store.triggerOverdrive('normal')).toEqual({
      ok: false,
      reason: 'cooldown',
      remainingSec: 0,
    });

    // Modifiers cleanly reverted after Overdrive ends
    const afterMods = store.getEffectiveModifiers('normal');
    expect(afterMods.overdriveActive).toBe(false);
    expect(afterMods.weaponDamageMultiplier).toBeCloseTo(1.0, 6);
    expect(afterMods.topSpeedMultiplier).toBeCloseTo(1.0, 6);
    expect(afterMods.boostDrainMultiplier).toBeCloseTo(0.88, 6);

    // Tick 6s cooldown -> ready again!
    store.tickTimers(OVERDRIVE_COOLDOWN_SEC);
    expect(store.getOverdriveState('normal').cooldownSec).toBe(0);
    expect(store.getOverdriveState('normal').canActivate).toBe(true);

    // Sandbox Overdrive is 0 Q!
    store.resetSandboxState();
    expect(store.getOverdriveState('sandbox').cost).toBe(0);
    expect(store.triggerOverdrive('sandbox')).toEqual({ ok: true, remainingSec: 18 });
    expect(store.getQuanta('sandbox')).toBe(0);
  });

  it('triggers Tactical Field Repair (+45 Integrity for 60 Q, 8s cooldown) with full-health guard and Sandbox 0 Q', () => {
    const store = new UpgradeStore(null);
    store.addQuanta(100, 'normal');

    // Full health guard prevents wasting Quanta
    expect(store.getFieldRepairState('normal', 100, 100)).toEqual({
      cost: FIELD_REPAIR_QUANTA_COST,
      healAmount: FIELD_REPAIR_INTEGRITY_AMOUNT,
      cooldownSec: 0,
      canActivate: false,
    });
    expect(store.triggerFieldRepair('normal', 100, 100)).toEqual({
      ok: false,
      healAmount: 0,
      reason: 'full_health',
    });
    expect(store.getQuanta('normal')).toBe(100);

    // Damaged (40 / 100) -> heals +45 HP, deducts 60 Q, starts 8s cooldown
    expect(store.getFieldRepairState('normal', 40, 100).canActivate).toBe(true);
    expect(store.triggerFieldRepair('normal', 40, 100)).toEqual({
      ok: true,
      healAmount: FIELD_REPAIR_INTEGRITY_AMOUNT,
    });
    expect(store.getQuanta('normal')).toBe(40);

    // Cooldown guard blocks repeat activation
    expect(store.triggerFieldRepair('normal', 50, 100)).toEqual({
      ok: false,
      healAmount: 0,
      reason: 'cooldown',
    });
    expect(store.getFieldRepairState('normal', 50, 100).cooldownSec).toBeCloseTo(
      FIELD_REPAIR_COOLDOWN_SEC,
      6,
    );

    // After 8s cooldown, only 40 Q left -> insufficient_quanta
    store.tickTimers(FIELD_REPAIR_COOLDOWN_SEC);
    expect(store.triggerFieldRepair('normal', 50, 100)).toEqual({
      ok: false,
      healAmount: 0,
      reason: 'insufficient_quanta',
    });

    // Partial missing HP (85 / 100) clamps healAmount to 15
    store.addQuanta(60, 'normal');
    expect(store.triggerFieldRepair('normal', 85, 100)).toEqual({
      ok: true,
      healAmount: 15,
    });

    // Sandbox Field Repair costs 0 Q
    store.tickTimers(FIELD_REPAIR_COOLDOWN_SEC);
    expect(store.getFieldRepairState('sandbox', 20, 100)).toEqual({
      cost: 0,
      healAmount: FIELD_REPAIR_INTEGRITY_AMOUNT,
      cooldownSec: 0,
      canActivate: true,
    });
    expect(store.triggerFieldRepair('sandbox', 20, 100)).toEqual({
      ok: true,
      healAmount: FIELD_REPAIR_INTEGRITY_AMOUNT,
    });
    expect(store.getQuanta('sandbox')).toBe(0);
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

describe('Sandbox Free All-Unlocks, Persistence & Legacy Save Hydration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('auto-unlocks all Tier 3 Cores & all 6 Form Overclocks at 0 Q in Sandbox without mutating Normal saved state', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    store.addQuanta(95, 'normal');
    store.setCoreTier('aegis_lattice', 1, 'normal');
    const persistedBefore = storage.getItem(UPGRADE_NORMAL_STORAGE_KEY);
    expect(persistedBefore).not.toBeNull();

    // Sandbox has every T3 Core & every Overclock unlocked at 0 Q
    expect(store.getQuanta('sandbox')).toBe(0);
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(store.isCoreTierUnlocked('sandbox', id, 3)).toBe(true);
      expect(store.setSandboxCoreTier(id, 3)).toBe(3);
    }
    for (const id of ALL_FORM_OVERCLOCK_IDS) {
      expect(store.isOverclockUnlocked('sandbox', id)).toBe(true);
      expect(store.toggleOverclock(id, 'sandbox')).toBe(true);
    }

    expect(store.getDrainPerSec('sandbox')).toBe(0);
    const sandboxMods = store.getEffectiveModifiers('sandbox');
    expect(sandboxMods.powered).toBe(true);
    expect(sandboxMods.maxEnergy).toBe(165);
    expect(sandboxMods.mirrorPulseRadius).toBe(34);
    expect(sandboxMods.deltaMaxLocks).toBe(5);
    expect(sandboxMods.siegeSeismicRadius).toBe(24);

    // Disable all keeps permanent Sandbox unlocks intact
    store.disableAllModules('sandbox');
    expect(store.getEffectiveModifiers('sandbox').maxEnergy).toBe(100);
    expect(store.isCoreTierUnlocked('sandbox', 'flux_capacitor', 3)).toBe(true);

    // Normal state & persisted storage remain 100% untouched!
    expect(store.getQuanta('normal')).toBe(95);
    expect(store.getCoreTier('aegis_lattice', 'normal')).toBe(1);
    expect(store.isCoreTierUnlocked('normal', 'flux_capacitor', 2)).toBe(false);
    expect(storage.getItem(UPGRADE_NORMAL_STORAGE_KEY)).toBe(persistedBefore);
  });

  it('persists unlockedCoreTiers/unlockedOverclocks via exportModeState/restoreModeState and hydrates legacy saves without losing perks', () => {
    const storage = createMemoryStorage();
    const store = new UpgradeStore(storage);

    store.addQuanta(400, 'normal');
    expect(store.unlockCoreTier('normal', 'prism_resonance', 2).ok).toBe(true);
    expect(store.unlockOverclock('normal', 'prism_refraction_split').ok).toBe(true);
    // Unequip Overclock after unlocking — permanent unlock must still persist!
    expect(store.toggleOverclock('prism_refraction_split', 'normal')).toBe(false);

    const exported = store.exportModeState('normal');
    expect(exported.quanta).toBe(80);
    expect(exported.unlockedCoreTiers.prism_resonance).toBe(2);
    expect(exported.unlockedOverclocks).toEqual(['prism_refraction_split']);
    expect(exported.overclocks.prism_refraction_split).toBe(false);

    // Reload from storage confirms unlocked-but-unequipped overclock persisted
    const reloaded = new UpgradeStore(storage);
    expect(reloaded.getQuanta('normal')).toBe(80);
    expect(reloaded.isCoreTierUnlocked('normal', 'prism_resonance', 2)).toBe(true);
    expect(reloaded.isOverclockUnlocked('normal', 'prism_refraction_split')).toBe(true);
    expect(reloaded.hasOverclock('prism_refraction_split', 'normal')).toBe(false);
    expect(reloaded.toggleOverclock('prism_refraction_split', 'normal')).toBe(true);
    expect(reloaded.getQuanta('normal')).toBe(80); // free toggle!

    // Legacy save hydration: older save lacked unlockedCoreTiers/unlockedOverclocks
    const legacyStore = new UpgradeStore(null);
    legacyStore.restoreModeState('normal', {
      quanta: 55,
      totalQuantaEarned: 500,
      coreTiers: {
        flux_capacitor: 0,
        prism_resonance: 3,
        kinetic_overdrive: 2,
        aegis_lattice: 1,
      },
      overclocks: {
        cycle_twin_bolt: true,
        cycle_hardlight_wake: false,
        prism_refraction_split: false,
        delta_storm_salvo: true,
        siege_seismic_aftershock: false,
        siege_repulsor_nova: false,
      },
    });
    expect(legacyStore.isCoreTierUnlocked('normal', 'flux_capacitor', 1)).toBe(true);
    expect(legacyStore.isCoreTierUnlocked('normal', 'prism_resonance', 3)).toBe(true);
    expect(legacyStore.isCoreTierUnlocked('normal', 'kinetic_overdrive', 2)).toBe(true);
    expect(legacyStore.isOverclockUnlocked('normal', 'cycle_twin_bolt')).toBe(true);
    expect(legacyStore.isOverclockUnlocked('normal', 'delta_storm_salvo')).toBe(true);
    expect(legacyStore.isOverclockUnlocked('normal', 'siege_repulsor_nova')).toBe(false);

    // Legacy localStorage hydration
    const legacyStorage = createMemoryStorage();
    legacyStorage.setItem(
      UPGRADE_NORMAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        quanta: 25,
        totalEarned: 250,
        coreTiers: { flux_capacitor: 2, prism_resonance: 0, kinetic_overdrive: 0, aegis_lattice: 0 },
        overclocks: ['siege_seismic_aftershock'],
      }),
    );
    const fromLegacyStorage = new UpgradeStore(legacyStorage);
    expect(fromLegacyStorage.isCoreTierUnlocked('normal', 'flux_capacitor', 2)).toBe(true);
    expect(fromLegacyStorage.isOverclockUnlocked('normal', 'siege_seismic_aftershock')).toBe(true);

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
  it('persists live Rogue snapshot, deletes glow.rogueRun.v1 IMMEDIATELY on consumeRogueRun(), hydrates unlocks, and wipes on permadeath', () => {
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

    const resumedSession = new UpgradeStore(storage);
    expect(resumedSession.hasSavedRogueRun()).toBe(true);

    const consumed = resumedSession.consumeRogueRun();
    expect(consumed).toEqual(snapshot);
    expect(storage.map.has(ROGUE_IRONMAN_STORAGE_KEY)).toBe(false);
    expect(resumedSession.hasSavedRogueRun()).toBe(false);
    expect(resumedSession.consumeRogueRun()).toBeNull();

    resumedSession.applyRogueResume(consumed!);
    expect(resumedSession.getQuanta('rogue')).toBeCloseTo(142.5, 6);
    expect(resumedSession.getCoreTier('kinetic_overdrive', 'rogue')).toBe(3);
    expect(resumedSession.isCoreTierUnlocked('rogue', 'kinetic_overdrive', 3)).toBe(true);
    expect(resumedSession.isOverclockUnlocked('rogue', 'delta_storm_salvo')).toBe(true);
    expect(resumedSession.getEffectiveModifiers('rogue').deltaMaxLocks).toBe(5);
    expect(resumedSession.getQuanta('normal')).toBe(0);

    resumedSession.saveRogueRun(snapshot);
    resumedSession.wipeRogueRun();
    resumedSession.resetRogueRuntime();

    expect(resumedSession.hasSavedRogueRun()).toBe(false);
    expect(resumedSession.getQuanta('rogue')).toBe(0);
    expect(resumedSession.getCoreTier('flux_capacitor', 'rogue')).toBe(0);
    expect(resumedSession.isCoreTierUnlocked('rogue', 'kinetic_overdrive', 2)).toBe(false);
    expect(resumedSession.hasOverclock('delta_storm_salvo', 'rogue')).toBe(false);
  });
});

describe('UpgradeModal — Permanent Unlock & Free Toggle Vector DOM Render', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('operates safely as a no-op in headless Node without document or container', () => {
    const onClose = vi.fn();
    const modal = new UpgradeModal(null, { onClose });

    expect(modal.isOpen).toBe(false);
    modal.setViewState({
      mode: 'normal',
      quanta: 200,
      coreTiers: { ...createEmptyCoreTiers(), flux_capacitor: 1 },
      activeOverclocks: [],
    });
    modal.open();
    expect(modal.isOpen).toBe(true);
    expect(modal.toggle()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(() => modal.dispose()).not.toThrow();
  });

  it('renders QUANTA RESERVE, OVERDRIVE [V], REPAIR [G], permanent UNLOCK buttons, and free ACTIVE/OFF toggles', () => {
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
    store.addQuanta(520, 'normal');
    expect(store.unlockCoreTier('normal', 'flux_capacitor', 2).ok).toBe(true); // -140 -> 380
    expect(store.unlockOverclock('normal', 'cycle_twin_bolt').ok).toBe(true); // -180 -> 200

    const onSetCoreTier = vi.fn();
    const onUnlockCoreTier = vi.fn();
    const onToggleOverclock = vi.fn();
    const onUnlockOverclock = vi.fn();
    const onDisableAll = vi.fn();
    const onClose = vi.fn();
    const onUiInteract = vi.fn();

    const modal = new UpgradeModal(container as unknown as HTMLElement, {
      onSetCoreTier,
      onUnlockCoreTier,
      onToggleOverclock,
      onUnlockOverclock,
      onDisableAll,
      onClose,
      onUiInteract,
    });

    expect(stylesById.has(GLOW_DESIGN_SYSTEM_STYLE_ID)).toBe(true);
    expect(stylesById.has(UPGRADE_MODAL_STYLE_ID)).toBe(true);
    const backdrop = container.children[0]!;
    expect(backdrop.classList.contains('gvec-backdrop')).toBe(true);

    modal.setViewState(createUpgradeModalViewState(store, 'normal', ['cycle']));
    modal.open();

    const modePill = backdrop.querySelector('[data-ref="modePill"]')!;
    const statusPill = backdrop.querySelector('[data-ref="statusPill"]')!;
    const quantaBadge = backdrop.querySelector('[data-ref="quantaBadge"]')!;
    const overdriveBadge = backdrop.querySelector('[data-ref="overdriveBadge"]')!;
    const repairBadge = backdrop.querySelector('[data-ref="repairBadge"]')!;
    const coreList = backdrop.querySelector('[data-ref="coreList"]')!;
    const overclockList = backdrop.querySelector('[data-ref="overclockList"]')!;

    expect(modePill.textContent).toBe('NORMAL');
    expect(statusPill.textContent).toBe('0 Q/S PASSIVE');
    expect(quantaBadge.textContent).toBe('QUANTA RESERVE: 200 Q');
    expect(overdriveBadge.textContent).toBe('OVERDRIVE [V]: 80 Q');
    expect(repairBadge.textContent).toBe('REPAIR [G]: 60 Q');

    // Core cards show UNLOCK T2 · 140 Q (affordable at 200 Q) & UNLOCK T3 · 300 Q (unaffordable/disabled at 200 Q)
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      expect(coreList.innerHTML).toContain(CORE_SUBROUTINES[id].name);
    }
    expect(coreList.innerHTML).toContain('UNLOCK T2 · 140 Q');
    expect(coreList.innerHTML).toContain('UNLOCK T3 · 300 Q');
    expect(coreList.innerHTML).toContain('is-affordable');
    expect(coreList.innerHTML).toContain('is-unaffordable');

    // Overclock cards show ACTIVE for unlocked cycle_twin_bolt and UNLOCK · 180 Q for locked overclocks
    for (const id of ALL_FORM_OVERCLOCK_IDS) {
      expect(overclockList.innerHTML).toContain(FORM_OVERCLOCKS[id].name);
    }
    expect(overclockList.innerHTML).toContain('>ACTIVE<');
    expect(overclockList.innerHTML).toContain('UNLOCK · 180 Q');

    // Sandbox mode shows 0 Q for abilities and no locked buttons
    modal.setViewState(createUpgradeModalViewState(store, 'sandbox'));
    expect(modePill.textContent).toBe('SANDBOX');
    expect(statusPill.textContent).toBe('SANDBOX · FREE UNLOCKS');
    expect(overdriveBadge.textContent).toBe('OVERDRIVE [V]: 0 Q');
    expect(repairBadge.textContent).toBe('REPAIR [G]: 0 Q');
    expect(coreList.innerHTML).not.toContain('UNLOCK T2');
    expect(overclockList.innerHTML).not.toContain('UNLOCK · 180 Q');

    // Click delegation checks
    const setTierBtn = new MockElement('button');
    setTierBtn.dataset['action'] = 'core-set-tier';
    setTierBtn.dataset['coreId'] = 'prism_resonance';
    setTierBtn.dataset['tier'] = '1';
    backdrop.dispatchClick(setTierBtn);
    expect(onSetCoreTier).toHaveBeenCalledWith('prism_resonance', 1);

    const unlockCoreBtn = new MockElement('button');
    unlockCoreBtn.dataset['action'] = 'core-unlock';
    unlockCoreBtn.dataset['coreId'] = 'prism_resonance';
    unlockCoreBtn.dataset['tier'] = '2';
    backdrop.dispatchClick(unlockCoreBtn);
    expect(onUnlockCoreTier).toHaveBeenCalledWith('prism_resonance', 2);

    const unlockOcBtn = new MockElement('button');
    unlockOcBtn.dataset['action'] = 'unlock-overclock';
    unlockOcBtn.dataset['overclockId'] = 'delta_storm_salvo';
    backdrop.dispatchClick(unlockOcBtn);
    expect(onUnlockOverclock).toHaveBeenCalledWith('delta_storm_salvo');

    const toggleBtn = new MockElement('button');
    toggleBtn.dataset['action'] = 'toggle-overclock';
    toggleBtn.dataset['overclockId'] = 'cycle_twin_bolt';
    backdrop.dispatchClick(toggleBtn);
    expect(onToggleOverclock).toHaveBeenCalledWith('cycle_twin_bolt');

    const disableAllBtn = new MockElement('button');
    disableAllBtn.dataset['action'] = 'disable-all';
    backdrop.dispatchClick(disableAllBtn);
    expect(onDisableAll).toHaveBeenCalledTimes(1);
    expect(onUiInteract).toHaveBeenCalledTimes(5);

    backdrop.dispatchClick(backdrop);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    modal.dispose();
    expect(backdrop.removed).toBe(true);
  });
});
