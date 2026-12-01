import {
  ALL_PLAYER_FORM_IDS,
  type GameMode,
  type PlayerFormId,
} from './types.ts';

export type CoreSubroutineId =
  | 'flux_capacitor'
  | 'prism_resonance'
  | 'kinetic_overdrive'
  | 'aegis_lattice';

export const ALL_CORE_SUBROUTINE_IDS: readonly CoreSubroutineId[] = Object.freeze([
  'flux_capacitor',
  'prism_resonance',
  'kinetic_overdrive',
  'aegis_lattice',
]);

export const MAX_CORE_SUBROUTINE_TIER = 3;

export type FormOverclockId =
  | 'cycle_twin_bolt'
  | 'cycle_hardlight_wake'
  | 'prism_refraction_split'
  | 'delta_storm_salvo'
  | 'siege_seismic_aftershock'
  | 'siege_repulsor_nova';

export const ALL_FORM_OVERCLOCK_IDS: readonly FormOverclockId[] = Object.freeze([
  'cycle_twin_bolt',
  'cycle_hardlight_wake',
  'prism_refraction_split',
  'delta_storm_salvo',
  'siege_seismic_aftershock',
  'siege_repulsor_nova',
]);

export const UPGRADE_NORMAL_STORAGE_KEY = 'glow.upgrades.normal.v1';
export const ROGUE_IRONMAN_STORAGE_KEY = 'glow.rogueRun.v1';

/** Tier 1 of every Core Subroutine is unlocked by default so pilots can customize immediately. */
export const DEFAULT_UNLOCKED_CORE_TIER = 1;

/** Permanent Quanta unlock costs for Core Subroutine tiers 0..3 (`T1 = 0 Q`, `T2 = 140 Q`, `T3 = 300 Q`). */
export const CORE_TIER_UNLOCK_COSTS: readonly [number, number, number, number] = Object.freeze([
  0,
  0,
  140,
  300,
]);

/** Permanent Quanta unlock cost for each Form Overclock (`180 Q`, `0 Q` in Sandbox). */
export const OVERCLOCK_UNLOCK_COST = 180;

/** Active Quanta Overdrive Surge parameters (`80 Q` -> `18s` Hyper-Overdrive, `6s` cooldown). */
export const OVERDRIVE_QUANTA_COST = 80;
export const OVERDRIVE_DURATION_SEC = 18;
export const OVERDRIVE_COOLDOWN_SEC = 6;
export const OVERDRIVE_WEAPON_DAMAGE_MULTIPLIER = 1.35;
export const OVERDRIVE_TOP_SPEED_MULTIPLIER = 1.2;

/** Tactical Field Repair parameters (`60 Q` -> `+45 Integrity`, `8s` cooldown). */
export const FIELD_REPAIR_QUANTA_COST = 60;
export const FIELD_REPAIR_INTEGRITY_AMOUNT = 45;
export const FIELD_REPAIR_COOLDOWN_SEC = 8;

/** Retained legacy load telemetry constants (passive equipped drain is now 0 Q/s). */
export const SUPERLINEAR_LOAD_STEP = 0.14;
export const OVERCLOCK_LOAD_UNITS = 2;

export interface CoreSubroutineDefinition {
  readonly id: CoreSubroutineId;
  readonly name: string;
  readonly shortCode: string;
  readonly accentColor: string;
  readonly summary: string;
  /** Passive Quanta upkeep draw per tier (0 Q/s — zero travel tax). */
  readonly drawPerTier: number;
  /** Permanent Quanta unlock costs for tiers 0..3. */
  readonly tierUnlockCosts: readonly [number, number, number, number];
}

export const CORE_SUBROUTINES: Readonly<Record<CoreSubroutineId, CoreSubroutineDefinition>> =
  Object.freeze({
    flux_capacitor: {
      id: 'flux_capacitor',
      name: 'FLUX CAPACITOR',
      shortCode: 'FLUX',
      accentColor: '#2cf6ff',
      summary: 'Expands Energy reserve, boosts passive regeneration, and shortens morph lockout.',
      drawPerTier: 0,
      tierUnlockCosts: CORE_TIER_UNLOCK_COSTS,
    },
    prism_resonance: {
      id: 'prism_resonance',
      name: 'PRISM RESONANCE',
      shortCode: 'PRSM',
      accentColor: '#e8f7ff',
      summary: 'Amplifies Mirror Monolith AoE pulse radius, damage, ricochet bonus, and max bounces.',
      drawPerTier: 0,
      tierUnlockCosts: CORE_TIER_UNLOCK_COSTS,
    },
    kinetic_overdrive: {
      id: 'kinetic_overdrive',
      name: 'KINETIC OVERDRIVE',
      shortCode: 'KINT',
      accentColor: '#24ff9e',
      summary: 'Raises boost top speed, lowers boost energy drain, and supercharges Elastic Bumpers.',
      drawPerTier: 0,
      tierUnlockCosts: CORE_TIER_UNLOCK_COSTS,
    },
    aegis_lattice: {
      id: 'aegis_lattice',
      name: 'AEGIS LATTICE',
      shortCode: 'AEGS',
      accentColor: '#ffbe2e',
      summary: 'Reinforces chassis Max Integrity and dampens fall and Enforcer impact damage.',
      drawPerTier: 0,
      tierUnlockCosts: CORE_TIER_UNLOCK_COSTS,
    },
  });

export interface FormOverclockDefinition {
  readonly id: FormOverclockId;
  readonly formId: PlayerFormId;
  readonly formBadge: string;
  readonly formAccent: string;
  readonly name: string;
  /** Passive Quanta upkeep draw (0 Q/s — zero travel tax). */
  readonly baseDraw: number;
  /** Permanent Quanta unlock cost (`180 Q` in Normal/Rogue, `0 Q` in Sandbox). */
  readonly unlockCost: number;
  readonly description: string;
}

export const FORM_OVERCLOCKS: Readonly<Record<FormOverclockId, FormOverclockDefinition>> =
  Object.freeze({
    cycle_twin_bolt: {
      id: 'cycle_twin_bolt',
      formId: 'cycle',
      formBadge: '[1] CYCLE',
      formAccent: '#2cf6ff',
      name: 'TWIN-BOLT CAPACITOR',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description: 'Fires staggered dual Energy Bolts per shot for rapid lattice suppression.',
    },
    cycle_hardlight_wake: {
      id: 'cycle_hardlight_wake',
      formId: 'cycle',
      formBadge: '[1] CYCLE',
      formAccent: '#2cf6ff',
      name: 'HARDLIGHT WAKE SURGE',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description:
        'Boosting energizes the rear light-ribbon wake to zap pursuing Enforcers and rival pilots.',
    },
    prism_refraction_split: {
      id: 'prism_refraction_split',
      formId: 'hover_prism',
      formBadge: '[2] PRISM',
      formAccent: '#c084fc',
      name: 'REFRACTION PRISM SPLIT',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description:
        'Beam Cutter hits on Mirror Monoliths or targets trigger a secondary AoE prism split.',
    },
    delta_storm_salvo: {
      id: 'delta_storm_salvo',
      formId: 'delta_wing',
      formBadge: '[3] DELTA',
      formAccent: '#ff9f2e',
      name: 'STORM SALVO MATRIX',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description:
        'Expands Multi-Lock Shatter Salvo from 3 → 5 simultaneous homing locks with wider cone.',
    },
    siege_seismic_aftershock: {
      id: 'siege_seismic_aftershock',
      formId: 'siege_monolith',
      formBadge: '[4] SIEGE',
      formAccent: '#24ff9e',
      name: 'SEISMIC AFTERSHOCK CORE',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description:
        'Expands Seismic Cannon blast 16m → 24m and triggers a delayed aftershock ring (0.65s later).',
    },
    siege_repulsor_nova: {
      id: 'siege_repulsor_nova',
      formId: 'siege_monolith',
      formBadge: '[4] SIEGE',
      formAccent: '#24ff9e',
      name: 'REPULSOR NOVA THRUSTER',
      baseDraw: 0,
      unlockCost: OVERCLOCK_UNLOCK_COST,
      description:
        'Space jump triggers an omnidirectional 18m emerald-gold Repulsor Nova knockback blast.',
    },
  });

const FLUX_MAX_ENERGY = [100, 125, 145, 165] as const;
const FLUX_REGEN_MULT = [1.0, 1.18, 1.36, 1.55] as const;
const FLUX_MORPH_LOCKOUT_SEC = [1.4, 1.2, 1.05, 0.85] as const;

const PRISM_PULSE_RADIUS_M = [18, 23, 28, 34] as const;
const PRISM_PULSE_DAMAGE = [32, 44, 58, 74] as const;
const PRISM_RICOCHET_BONUS = [0.25, 0.45, 0.7, 1.0] as const;
const PRISM_MAX_RICOCHETS = [3, 4, 5, 6] as const;

const KINETIC_BOOST_SPEED_MULT = [1.0, 1.08, 1.16, 1.24] as const;
const KINETIC_BOOST_DRAIN_MULT = [1.0, 0.88, 0.76, 0.65] as const;
const KINETIC_ELASTIC_LAUNCH_MULT = [1.0, 1.1, 1.2, 1.3] as const;

const AEGIS_MAX_INTEGRITY = [100, 125, 145, 165] as const;
const AEGIS_FALL_DAMAGE_MULT = [1.0, 0.78, 0.56, 0.35] as const;
const AEGIS_ENFORCER_DAMAGE_MULT = [1.0, 0.9, 0.82, 0.74] as const;

export const DELTA_BASE_MAX_LOCKS = 3;
export const DELTA_STORM_SALVO_MAX_LOCKS = 5;
export const DELTA_STORM_SALVO_CONE_MULTIPLIER = 1.35;

export const SIEGE_BASE_SEISMIC_RADIUS_M = 16;
export const SIEGE_AFTERSHOCK_SEISMIC_RADIUS_M = 24;
export const SIEGE_AFTERSHOCK_DELAY_SEC = 0.65;
export const SIEGE_REPULSOR_NOVA_RADIUS_M = 18;

export type ReactorHeatLevel = 'idle' | 'nominal' | 'elevated' | 'critical';

export interface UpgradeModeState {
  quanta: number;
  totalEarned: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: FormOverclockId[];
  unlockedCoreTiers: Record<CoreSubroutineId, number>;
  unlockedOverclocks: FormOverclockId[];
}

export interface CoreTierUnlockResult {
  readonly ok: boolean;
  readonly reason?: 'insufficient_quanta' | 'already_unlocked' | 'requires_prev_tier';
  readonly cost: number;
}

export interface OverclockUnlockResult {
  readonly ok: boolean;
  readonly reason?: 'insufficient_quanta' | 'already_unlocked';
  readonly cost: number;
}

export interface OverclockToggleResult {
  readonly ok: boolean;
  readonly enabled: boolean;
  readonly action: 'unlocked' | 'enabled' | 'disabled' | 'locked';
  readonly reason?: 'locked' | 'insufficient_quanta';
  readonly cost: number;
}

export interface OverdriveTriggerResult {
  readonly ok: boolean;
  readonly reason?: 'already_active' | 'cooldown' | 'insufficient_quanta';
  readonly remainingSec: number;
}

export interface OverdriveState {
  readonly active: boolean;
  readonly remainingSec: number;
  readonly durationSec: number;
  readonly cooldownSec: number;
  readonly cost: number;
  readonly canActivate: boolean;
}

export interface FieldRepairResult {
  readonly ok: boolean;
  readonly healAmount: number;
  readonly reason?: 'full_health' | 'cooldown' | 'insufficient_quanta';
}

export interface FieldRepairState {
  readonly cost: number;
  readonly healAmount: number;
  readonly cooldownSec: number;
  readonly canActivate: boolean;
}

export interface ReactorLoadTelemetry {
  readonly mode: GameMode;
  readonly baseDrawPerSec: number;
  readonly activeCoreTiers: number;
  readonly activeOverclockCount: number;
  readonly activeUnits: number;
  readonly loadMultiplier: number;
  readonly drainPerSec: number;
  readonly hasActiveModules: boolean;
  readonly powered: boolean;
  readonly brownOut: boolean;
  /** Always `null` (infinite) because passive equipped upgrades have 0 Q/s travel drain. */
  readonly runtimeSec: number | null;
  readonly heatLevel: ReactorHeatLevel;
}

export interface UpkeepTickResult {
  readonly mode: GameMode;
  readonly quantaBefore: number;
  readonly quantaAfter: number;
  readonly drained: number;
  readonly drainPerSec: number;
  readonly loadMultiplier: number;
  readonly powered: boolean;
  readonly brownOut: boolean;
  readonly enteredBrownOut: boolean;
}

export interface UpgradeModifiers {
  readonly mode: GameMode;
  readonly powered: boolean;
  readonly brownOut: boolean;
  readonly drainPerSec: number;
  readonly loadMultiplier: number;
  readonly coreTiers: Readonly<Record<CoreSubroutineId, number>>;
  // Active Overdrive Surge multipliers
  readonly overdriveActive: boolean;
  readonly overdriveRemainingSec: number;
  readonly weaponDamageMultiplier: number;
  readonly topSpeedMultiplier: number;
  // Flux Capacitor
  readonly maxEnergy: number;
  readonly energyRegenMultiplier: number;
  readonly morphLockoutSec: number;
  // Prism Resonance
  readonly mirrorPulseRadius: number;
  readonly mirrorPulseDamage: number;
  readonly mirrorRicochetBonus: number;
  readonly mirrorRicochetMultiplier: number;
  readonly maxRicochets: number;
  // Kinetic Overdrive
  readonly boostSpeedMultiplier: number;
  readonly boostDrainMultiplier: number;
  readonly elasticLaunchMultiplier: number;
  // Aegis Lattice
  readonly maxIntegrity: number;
  readonly fallDamageMultiplier: number;
  readonly enforcerDamageMultiplier: number;
  // Form Overclocks
  readonly cycleTwinBolt: boolean;
  readonly cycleHardlightWake: boolean;
  readonly prismRefractionSplit: boolean;
  readonly deltaStormSalvo: boolean;
  readonly deltaMaxLocks: number;
  readonly deltaLockConeMultiplier: number;
  readonly siegeSeismicAftershock: boolean;
  readonly siegeSeismicRadius: number;
  readonly siegeAftershockDelaySec: number;
  readonly siegeRepulsorNova: boolean;
  readonly siegeRepulsorNovaRadius: number;
  readonly activeOverclocks: readonly FormOverclockId[];
}

export type EffectiveUpgradeModifiers = UpgradeModifiers;

export interface RogueIronmanSnapshot {
  version: 1;
  savedAt: number;
  quanta: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: FormOverclockId[];
  unlockedCoreTiers?: Record<CoreSubroutineId, number>;
  unlockedOverclocks?: FormOverclockId[];
  unlockedForms: PlayerFormId[];
  integrity: number;
  position: [number, number, number];
  yaw: number;
  activeFormId: PlayerFormId;
  factionStandings: Record<string, number>;
}

export interface UpgradeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface UpgradeStoreOptions {
  storage?: UpgradeStorageLike | null;
  normalStorageKey?: string;
  rogueStorageKey?: string;
}

export type UpgradeStoreListener = (mode: GameMode) => void;

const VALID_CORE_SET: ReadonlySet<string> = new Set<string>(ALL_CORE_SUBROUTINE_IDS);
const VALID_OVERCLOCK_SET: ReadonlySet<string> = new Set<string>(ALL_FORM_OVERCLOCK_IDS);
const VALID_FORM_SET: ReadonlySet<string> = new Set<string>(ALL_PLAYER_FORM_IDS);

function isValidCoreId(val: unknown): val is CoreSubroutineId {
  return typeof val === 'string' && VALID_CORE_SET.has(val);
}

function isValidOverclockId(val: unknown): val is FormOverclockId {
  return typeof val === 'string' && VALID_OVERCLOCK_SET.has(val);
}

function isValidFormId(val: unknown): val is PlayerFormId {
  return typeof val === 'string' && VALID_FORM_SET.has(val);
}

export function clampCoreTier(tier: number): 0 | 1 | 2 | 3 {
  if (!Number.isFinite(tier)) return 0;
  const floored = Math.floor(tier);
  if (floored <= 0) return 0;
  if (floored >= MAX_CORE_SUBROUTINE_TIER) return MAX_CORE_SUBROUTINE_TIER;
  return floored as 0 | 1 | 2 | 3;
}

export function createEmptyCoreTiers(): Record<CoreSubroutineId, number> {
  return {
    flux_capacitor: 0,
    prism_resonance: 0,
    kinetic_overdrive: 0,
    aegis_lattice: 0,
  };
}

export function createDefaultUnlockedCoreTiers(
  tier: number = DEFAULT_UNLOCKED_CORE_TIER,
): Record<CoreSubroutineId, number> {
  const clamped = Math.max(DEFAULT_UNLOCKED_CORE_TIER, clampCoreTier(tier));
  return {
    flux_capacitor: clamped,
    prism_resonance: clamped,
    kinetic_overdrive: clamped,
    aegis_lattice: clamped,
  };
}

function createEmptyModeState(mode: GameMode = 'normal'): UpgradeModeState {
  if (mode === 'sandbox') {
    return {
      quanta: 0,
      totalEarned: 0,
      coreTiers: createEmptyCoreTiers(),
      overclocks: [],
      unlockedCoreTiers: createDefaultUnlockedCoreTiers(MAX_CORE_SUBROUTINE_TIER),
      unlockedOverclocks: [...ALL_FORM_OVERCLOCK_IDS],
    };
  }
  return {
    quanta: 0,
    totalEarned: 0,
    coreTiers: createEmptyCoreTiers(),
    overclocks: [],
    unlockedCoreTiers: createDefaultUnlockedCoreTiers(DEFAULT_UNLOCKED_CORE_TIER),
    unlockedOverclocks: [],
  };
}

function sanitizeCoreTiers(raw: unknown): Record<CoreSubroutineId, number> {
  const result = createEmptyCoreTiers();
  if (!raw || typeof raw !== 'object') return result;
  const record = raw as Record<string, unknown>;
  for (const id of ALL_CORE_SUBROUTINE_IDS) {
    const val = record[id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[id] = clampCoreTier(val);
    }
  }
  return result;
}

function sanitizeOverclocks(raw: unknown): FormOverclockId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<FormOverclockId>();
  const out: FormOverclockId[] = [];
  for (const item of raw) {
    if (isValidOverclockId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function hydrateUnlockedCoreTiers(
  rawUnlocked: unknown,
  equippedCoreTiers: Readonly<Record<CoreSubroutineId, number>>,
  mode: GameMode,
): Record<CoreSubroutineId, number> {
  if (mode === 'sandbox') {
    return createDefaultUnlockedCoreTiers(MAX_CORE_SUBROUTINE_TIER);
  }
  const parsed = sanitizeCoreTiers(rawUnlocked);
  const out = createDefaultUnlockedCoreTiers(DEFAULT_UNLOCKED_CORE_TIER);
  for (const id of ALL_CORE_SUBROUTINE_IDS) {
    const equipped = clampCoreTier(equippedCoreTiers[id] ?? 0);
    out[id] = Math.max(DEFAULT_UNLOCKED_CORE_TIER, parsed[id], equipped);
  }
  return out;
}

function hydrateUnlockedOverclocks(
  rawUnlocked: unknown,
  equippedOverclocks: readonly FormOverclockId[],
  mode: GameMode,
): FormOverclockId[] {
  if (mode === 'sandbox') {
    return [...ALL_FORM_OVERCLOCK_IDS];
  }
  const parsedList = Array.isArray(rawUnlocked)
    ? sanitizeOverclocks(rawUnlocked)
    : rawUnlocked && typeof rawUnlocked === 'object'
      ? ALL_FORM_OVERCLOCK_IDS.filter((id) =>
          Boolean((rawUnlocked as Record<string, unknown>)[id]),
        )
      : [];
  const seen = new Set<FormOverclockId>([...parsedList, ...equippedOverclocks]);
  return ALL_FORM_OVERCLOCK_IDS.filter((id) => seen.has(id));
}

function sanitizeUnlockedForms(raw: unknown): PlayerFormId[] {
  const seen = new Set<PlayerFormId>(['cycle']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isValidFormId(item)) {
        seen.add(item);
      }
    }
  }
  return ALL_PLAYER_FORM_IDS.filter((id) => seen.has(id));
}

function sanitizeNonNegativeFloat(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
  return val;
}

/**
 * Pure unlock cost lookup for Core Subroutine tiers (`0 / 0 / 140 / 300 Q`).
 */
export function getCoreTierUnlockCost(coreId: CoreSubroutineId, tier: number): number {
  if (!isValidCoreId(coreId)) return 0;
  return CORE_TIER_UNLOCK_COSTS[clampCoreTier(tier)];
}

/**
 * Pure unlock cost lookup for Form Overclocks (`180 Q`).
 */
export function getOverclockUnlockCost(id: FormOverclockId): number {
  if (!isValidOverclockId(id)) return 0;
  return OVERCLOCK_UNLOCK_COST;
}

/**
 * Formats a concise single-line readout of a Core Subroutine's stats at `tier` (`0..3`).
 * Used by the Vector Subroutines UI for live current/next previews.
 */
export function formatCoreTierStats(id: CoreSubroutineId, tier: number): string {
  const t = clampCoreTier(tier);
  switch (id) {
    case 'flux_capacitor':
      return `${FLUX_MAX_ENERGY[t]} E · ${FLUX_REGEN_MULT[t].toFixed(2)}× Regen · ${FLUX_MORPH_LOCKOUT_SEC[t].toFixed(2)}s Morph`;
    case 'prism_resonance': {
      const pct = Math.round(PRISM_RICOCHET_BONUS[t] * 100);
      return `${PRISM_PULSE_RADIUS_M[t]}m AoE · ${PRISM_PULSE_DAMAGE[t]} DMG (+${pct}%) · ${PRISM_MAX_RICOCHETS[t]} Bounces`;
    }
    case 'kinetic_overdrive':
      return `${KINETIC_BOOST_SPEED_MULT[t].toFixed(2)}× Boost · ${KINETIC_BOOST_DRAIN_MULT[t].toFixed(2)}× Drain · ${KINETIC_ELASTIC_LAUNCH_MULT[t].toFixed(2)}× Elastic`;
    case 'aegis_lattice':
      return `${AEGIS_MAX_INTEGRITY[t]} HP · ${Math.round(AEGIS_FALL_DAMAGE_MULT[t] * 100)}% Fall · ${Math.round(AEGIS_ENFORCER_DAMAGE_MULT[t] * 100)}% Enforcer`;
  }
}

/**
 * Computes reactor telemetry for the given module configuration.
 * Passive equipped upgrades have `0 Q/s` travel drain and never enter Standby (`brownOut = false`).
 */
export function computeReactorLoad(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'> & { readonly quanta?: number },
  mode: GameMode,
): ReactorLoadTelemetry {
  let activeCoreTiers = 0;

  for (const id of ALL_CORE_SUBROUTINE_IDS) {
    activeCoreTiers += clampCoreTier(state.coreTiers[id] ?? 0);
  }

  const validOverclocks = sanitizeOverclocks(state.overclocks);
  const activeOverclockCount = validOverclocks.length;
  const activeUnits = activeCoreTiers + OVERCLOCK_LOAD_UNITS * activeOverclockCount;
  const hasActiveModules = activeUnits > 0;

  return {
    mode,
    baseDrawPerSec: 0,
    activeCoreTiers,
    activeOverclockCount,
    activeUnits,
    loadMultiplier: 1,
    drainPerSec: 0,
    hasActiveModules,
    powered: true,
    brownOut: false,
    runtimeSec: null,
    heatLevel: hasActiveModules ? 'nominal' : 'idle',
  };
}

/**
 * Passive equipped upgrades incur zero continuous travel drain (`0 Q/s` across all modes).
 */
export function computeQuantaDrainPerSec(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'>,
  mode: GameMode,
): number {
  return computeReactorLoad(state, mode).drainPerSec;
}

/** Alias for `computeQuantaDrainPerSec` returning `0` for passive equipped upgrades. */
export const computeDrainPerSec = computeQuantaDrainPerSec;

export interface UpgradeModifierOptions {
  readonly overdriveActive?: boolean;
  readonly overdriveRemainingSec?: number;
}

/**
 * Pure computation of all active gameplay modifiers from current mode, equipped core subroutine
 * tiers, enabled form overclocks, and active Overdrive Surge state.
 * - Equipped unlocked modules are always online (`powered = true`, `brownOut = false`, `0 Q/s`).
 * - When `overdriveActive === true`:
 *   - `weaponDamageMultiplier = 1.35`
 *   - `topSpeedMultiplier = 1.20`
 *   - `boostSpeedMultiplier *= 1.20`
 *   - `boostDrainMultiplier = 0` (ZERO Energy drain during Overdrive!)
 */
export function computeUpgradeModifiers(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'> & { readonly quanta?: number },
  mode: GameMode,
  options: UpgradeModifierOptions = {},
): EffectiveUpgradeModifiers {
  const load = computeReactorLoad(state, mode);
  const overdriveActive = Boolean(options.overdriveActive);
  const overdriveRemainingSec = overdriveActive
    ? sanitizeNonNegativeFloat(options.overdriveRemainingSec)
    : 0;

  const flux = clampCoreTier(state.coreTiers.flux_capacitor ?? 0);
  const prism = clampCoreTier(state.coreTiers.prism_resonance ?? 0);
  const kinetic = clampCoreTier(state.coreTiers.kinetic_overdrive ?? 0);
  const aegis = clampCoreTier(state.coreTiers.aegis_lattice ?? 0);

  const activeOverclocks = sanitizeOverclocks(state.overclocks);
  const overclockSet = new Set<FormOverclockId>(activeOverclocks);

  const cycleTwinBolt = overclockSet.has('cycle_twin_bolt');
  const cycleHardlightWake = overclockSet.has('cycle_hardlight_wake');
  const prismRefractionSplit = overclockSet.has('prism_refraction_split');
  const deltaStormSalvo = overclockSet.has('delta_storm_salvo');
  const siegeSeismicAftershock = overclockSet.has('siege_seismic_aftershock');
  const siegeRepulsorNova = overclockSet.has('siege_repulsor_nova');

  const mirrorRicochetBonus = PRISM_RICOCHET_BONUS[prism];
  const weaponDamageMultiplier = overdriveActive ? OVERDRIVE_WEAPON_DAMAGE_MULTIPLIER : 1.0;
  const topSpeedMultiplier = overdriveActive ? OVERDRIVE_TOP_SPEED_MULTIPLIER : 1.0;

  return {
    mode,
    powered: true,
    brownOut: false,
    drainPerSec: 0,
    loadMultiplier: load.loadMultiplier,
    coreTiers: {
      flux_capacitor: flux,
      prism_resonance: prism,
      kinetic_overdrive: kinetic,
      aegis_lattice: aegis,
    },
    overdriveActive,
    overdriveRemainingSec,
    weaponDamageMultiplier,
    topSpeedMultiplier,

    maxEnergy: FLUX_MAX_ENERGY[flux],
    energyRegenMultiplier: FLUX_REGEN_MULT[flux],
    morphLockoutSec: FLUX_MORPH_LOCKOUT_SEC[flux],

    mirrorPulseRadius: PRISM_PULSE_RADIUS_M[prism],
    mirrorPulseDamage: PRISM_PULSE_DAMAGE[prism],
    mirrorRicochetBonus,
    mirrorRicochetMultiplier: 1 + mirrorRicochetBonus,
    maxRicochets: PRISM_MAX_RICOCHETS[prism],

    boostSpeedMultiplier: KINETIC_BOOST_SPEED_MULT[kinetic] * topSpeedMultiplier,
    boostDrainMultiplier: overdriveActive ? 0 : KINETIC_BOOST_DRAIN_MULT[kinetic],
    elasticLaunchMultiplier: KINETIC_ELASTIC_LAUNCH_MULT[kinetic],

    maxIntegrity: AEGIS_MAX_INTEGRITY[aegis],
    fallDamageMultiplier: AEGIS_FALL_DAMAGE_MULT[aegis],
    enforcerDamageMultiplier: AEGIS_ENFORCER_DAMAGE_MULT[aegis],

    cycleTwinBolt,
    cycleHardlightWake,
    prismRefractionSplit,
    deltaStormSalvo,
    deltaMaxLocks: deltaStormSalvo ? DELTA_STORM_SALVO_MAX_LOCKS : DELTA_BASE_MAX_LOCKS,
    deltaLockConeMultiplier: deltaStormSalvo ? DELTA_STORM_SALVO_CONE_MULTIPLIER : 1.0,
    siegeSeismicAftershock,
    siegeSeismicRadius: siegeSeismicAftershock
      ? SIEGE_AFTERSHOCK_SEISMIC_RADIUS_M
      : SIEGE_BASE_SEISMIC_RADIUS_M,
    siegeAftershockDelaySec: SIEGE_AFTERSHOCK_DELAY_SEC,
    siegeRepulsorNova,
    siegeRepulsorNovaRadius: SIEGE_REPULSOR_NOVA_RADIUS_M,
    activeOverclocks,
  };
}

function isStorageLike(candidate: unknown): candidate is UpgradeStorageLike {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj['getItem'] === 'function' &&
    typeof obj['setItem'] === 'function' &&
    typeof obj['removeItem'] === 'function'
  );
}

function resolveDefaultStorage(): UpgradeStorageLike | null {
  try {
    if (typeof window !== 'undefined' && isStorageLike(window.localStorage)) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted window storage
  }
  try {
    const candidate = (globalThis as { localStorage?: unknown }).localStorage;
    if (isStorageLike(candidate)) {
      return candidate;
    }
  } catch {
    // Ignore restricted global storage
  }
  return null;
}

function sanitizeRogueSnapshot(raw: unknown): RogueIronmanSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj['version'] !== 1) return null;

  const savedAt =
    typeof obj['savedAt'] === 'number' && Number.isFinite(obj['savedAt'])
      ? obj['savedAt']
      : Date.now();
  const quanta = sanitizeNonNegativeFloat(obj['quanta']);
  const coreTiers = sanitizeCoreTiers(obj['coreTiers']);
  const overclocks = sanitizeOverclocks(obj['overclocks']);
  const unlockedForms = sanitizeUnlockedForms(obj['unlockedForms']);

  const integrityRaw = obj['integrity'];
  if (typeof integrityRaw !== 'number' || !Number.isFinite(integrityRaw) || integrityRaw < 0) {
    return null;
  }

  const posRaw = obj['position'];
  if (
    !Array.isArray(posRaw) ||
    posRaw.length !== 3 ||
    typeof posRaw[0] !== 'number' ||
    typeof posRaw[1] !== 'number' ||
    typeof posRaw[2] !== 'number' ||
    !Number.isFinite(posRaw[0]) ||
    !Number.isFinite(posRaw[1]) ||
    !Number.isFinite(posRaw[2])
  ) {
    return null;
  }

  const yawRaw = obj['yaw'];
  const yaw = typeof yawRaw === 'number' && Number.isFinite(yawRaw) ? yawRaw : 0;

  const activeFormRaw = obj['activeFormId'];
  const activeFormId: PlayerFormId = isValidFormId(activeFormRaw) ? activeFormRaw : 'cycle';

  const factionStandings: Record<string, number> = {};
  const rawStandings = obj['factionStandings'];
  if (rawStandings && typeof rawStandings === 'object' && !Array.isArray(rawStandings)) {
    for (const [k, v] of Object.entries(rawStandings as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        factionStandings[k] = v;
      }
    }
  }

  const snapshot: RogueIronmanSnapshot = {
    version: 1,
    savedAt,
    quanta,
    coreTiers,
    overclocks,
    unlockedForms,
    integrity: integrityRaw,
    position: [posRaw[0], posRaw[1], posRaw[2]],
    yaw,
    activeFormId,
    factionStandings,
  };

  if (obj['unlockedCoreTiers'] !== undefined) {
    snapshot.unlockedCoreTiers = hydrateUnlockedCoreTiers(
      obj['unlockedCoreTiers'],
      coreTiers,
      'rogue',
    );
  }
  if (obj['unlockedOverclocks'] !== undefined) {
    snapshot.unlockedOverclocks = hydrateUnlockedOverclocks(
      obj['unlockedOverclocks'],
      overclocks,
      'rogue',
    );
  }

  return snapshot;
}

interface PersistedNormalUpgrades {
  version: 1;
  quanta: number;
  totalEarned: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: FormOverclockId[];
  unlockedCoreTiers?: Record<CoreSubroutineId, number>;
  unlockedOverclocks?: FormOverclockId[];
}

/**
 * Quanta Power-Fantasy Upgrade Store + Active Abilities + Authentic Ironman Rogue Persistence.
 * - Zero passive travel drain (`0 Q/s`): equipped unlocked modules stay online without taxing exploration.
 * - Permanent unlocks per run/mode:
 *   - Core Subroutines: Tier 1 is free (`0 Q`), Tier 2 unlocks permanently for `140 Q`, Tier 3 for `300 Q`.
 *   - Form Overclocks (`6` mods): each unlocks permanently for `180 Q`.
 *   - Toggling any unlocked tier or overclock ON/OFF is 100% free.
 *   - In `sandbox`, all Tier 3 cores and all 6 Form Overclocks are automatically unlocked at `0 Q`.
 * - Active Quanta abilities:
 *   - Overdrive Surge (`80 Q` -> `18s` Hyper-Overdrive, `6s` cooldown; `0 Q` in Sandbox).
 *   - Tactical Field Repair (`60 Q` -> `+45 Integrity`, `8s` cooldown; `0 Q` in Sandbox).
 * - `normal` persists in `'glow.upgrades.normal.v1'`; `rogue` supports delete-on-load in `'glow.rogueRun.v1'`.
 */
export class UpgradeStore {
  private readonly storage: UpgradeStorageLike | null;
  private readonly normalStorageKey: string;
  private readonly rogueStorageKey: string;

  private normalState: UpgradeModeState = createEmptyModeState('normal');
  private sandboxState: UpgradeModeState = createEmptyModeState('sandbox');
  private rogueState: UpgradeModeState = createEmptyModeState('rogue');
  private readonly listeners = new Set<UpgradeStoreListener>();

  private lastActiveMode: GameMode = 'normal';
  private overdriveRemainingSec = 0;
  private overdriveCooldownSec = 0;
  private repairCooldownSec = 0;

  constructor(storageOrOptions?: UpgradeStorageLike | UpgradeStoreOptions | null) {
    if (storageOrOptions === null) {
      this.storage = null;
      this.normalStorageKey = UPGRADE_NORMAL_STORAGE_KEY;
      this.rogueStorageKey = ROGUE_IRONMAN_STORAGE_KEY;
    } else if (isStorageLike(storageOrOptions)) {
      this.storage = storageOrOptions;
      this.normalStorageKey = UPGRADE_NORMAL_STORAGE_KEY;
      this.rogueStorageKey = ROGUE_IRONMAN_STORAGE_KEY;
    } else {
      const opts = storageOrOptions ?? {};
      this.storage = opts.storage === undefined ? resolveDefaultStorage() : opts.storage;
      this.normalStorageKey = opts.normalStorageKey ?? UPGRADE_NORMAL_STORAGE_KEY;
      this.rogueStorageKey = opts.rogueStorageKey ?? ROGUE_IRONMAN_STORAGE_KEY;
    }

    this.loadNormalFromStorage();
  }

  private getStateRef(mode: GameMode): UpgradeModeState {
    this.lastActiveMode = mode;
    if (mode === 'sandbox') return this.sandboxState;
    if (mode === 'rogue') return this.rogueState;
    return this.normalState;
  }

  private notify(mode: GameMode): void {
    for (const listener of this.listeners) {
      listener(mode);
    }
  }

  private clearActiveAbilityTimers(): void {
    this.overdriveRemainingSec = 0;
    this.overdriveCooldownSec = 0;
    this.repairCooldownSec = 0;
  }

  subscribe(listener: UpgradeStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getQuanta(mode: GameMode): number {
    return this.getStateRef(mode).quanta;
  }

  getTotalEarned(mode: GameMode): number {
    return this.getStateRef(mode).totalEarned;
  }

  /**
   * Absorbs fresh Quanta into `mode` for permanent unlocks, Overdrive Surge, and Field Repair.
   */
  addQuanta(amount: number, mode: GameMode): number {
    const state = this.getStateRef(mode);
    const delta = sanitizeNonNegativeFloat(amount);
    if (delta <= 0) return state.quanta;
    state.quanta += delta;
    state.totalEarned += delta;
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
    return state.quanta;
  }

  /**
   * Strips unspent carried Quanta to `0` on death (e.g. Normal mode Base Reassembly),
   * while keeping all permanent Core Tier and Form Overclock unlocks intact and online.
   * Returns the amount of Quanta lost.
   */
  stripQuantaOnDeath(mode: GameMode): number {
    const state = this.getStateRef(mode);
    const lost = state.quanta;
    state.quanta = 0;
    this.overdriveRemainingSec = 0;
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    if (lost > 0) {
      this.notify(mode);
    }
    return lost;
  }

  // ---- Permanent Core Subroutine Unlocks & Free Toggling ----

  isCoreTierUnlocked(mode: GameMode, coreId: CoreSubroutineId, tier: number): boolean {
    if (!isValidCoreId(coreId)) return false;
    const clamped = clampCoreTier(tier);
    if (clamped <= DEFAULT_UNLOCKED_CORE_TIER || mode === 'sandbox') {
      return true;
    }
    const state = this.getStateRef(mode);
    return clampCoreTier(state.unlockedCoreTiers[coreId] ?? DEFAULT_UNLOCKED_CORE_TIER) >= clamped;
  }

  getUnlockedCoreTier(mode: GameMode, coreId: CoreSubroutineId): number {
    if (!isValidCoreId(coreId)) return 0;
    if (mode === 'sandbox') return MAX_CORE_SUBROUTINE_TIER;
    const state = this.getStateRef(mode);
    return Math.max(
      DEFAULT_UNLOCKED_CORE_TIER,
      clampCoreTier(state.unlockedCoreTiers[coreId] ?? DEFAULT_UNLOCKED_CORE_TIER),
    );
  }

  getCoreTierUnlockCost(coreId: CoreSubroutineId, tier: number, mode?: GameMode): number {
    if (mode === 'sandbox') return 0;
    return getCoreTierUnlockCost(coreId, tier);
  }

  /**
   * Permanently unlocks `tier` (`2` = `140 Q`, `3` = `300 Q`; `0 Q` in Sandbox) for `coreId`
   * and auto-equips it. Requires the previous tier to already be unlocked.
   */
  unlockCoreTier(mode: GameMode, coreId: CoreSubroutineId, tier: number): CoreTierUnlockResult {
    if (!isValidCoreId(coreId)) {
      return { ok: false, reason: 'already_unlocked', cost: 0 };
    }
    const clamped = clampCoreTier(tier);
    const cost = this.getCoreTierUnlockCost(coreId, clamped, mode);

    if (this.isCoreTierUnlocked(mode, coreId, clamped)) {
      return { ok: false, reason: 'already_unlocked', cost };
    }
    if (clamped > DEFAULT_UNLOCKED_CORE_TIER && !this.isCoreTierUnlocked(mode, coreId, clamped - 1)) {
      return { ok: false, reason: 'requires_prev_tier', cost };
    }

    const state = this.getStateRef(mode);
    if (mode !== 'sandbox' && state.quanta < cost) {
      return { ok: false, reason: 'insufficient_quanta', cost };
    }

    if (mode !== 'sandbox') {
      state.quanta = Math.max(0, state.quanta - cost);
    }
    state.unlockedCoreTiers[coreId] = Math.max(state.unlockedCoreTiers[coreId], clamped);
    state.coreTiers[coreId] = clamped;

    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
    return { ok: true, cost };
  }

  getCoreTier(id: CoreSubroutineId, mode: GameMode): number {
    if (!isValidCoreId(id)) return 0;
    return clampCoreTier(this.getStateRef(mode).coreTiers[id]);
  }

  /**
   * Sets a Core Subroutine's equipped tier (`0..3`):
   * - If `tier` is already unlocked (including `T0`, `T1`, or any tier in `sandbox`), equips it for `0 Q`.
   * - If `tier` is the next locked tier (`unlocked + 1`) and affordable, permanently unlocks & equips it.
   * - Otherwise leaves the current tier unchanged.
   */
  setCoreTier(id: CoreSubroutineId, tier: number, mode: GameMode): number {
    if (!isValidCoreId(id)) return 0;
    const clamped = clampCoreTier(tier);
    const state = this.getStateRef(mode);

    if (this.isCoreTierUnlocked(mode, id, clamped)) {
      state.coreTiers[id] = clamped;
      if (mode === 'normal') {
        this.saveNormalToStorage();
      }
      this.notify(mode);
      return clamped;
    }

    const unlockRes = this.unlockCoreTier(mode, id, clamped);
    if (unlockRes.ok) {
      return clamped;
    }
    return clampCoreTier(state.coreTiers[id]);
  }

  /**
   * Increments or decrements a Core Subroutine tier by `+1` or `-1` (clamped `0..3`).
   */
  stepCoreTier(id: CoreSubroutineId, delta: 1 | -1, mode: GameMode): number {
    const cur = this.getCoreTier(id, mode);
    return this.setCoreTier(id, cur + delta, mode);
  }

  /** Convenience alias for stepping a Sandbox Core Subroutine tier (`0..3`). */
  setSandboxCoreTier(id: CoreSubroutineId, tier: number): number {
    return this.setCoreTier(id, tier, 'sandbox');
  }

  // ---- Permanent Form Overclock Unlocks & Free Toggling ----

  isOverclockUnlocked(mode: GameMode, id: FormOverclockId): boolean {
    if (!isValidOverclockId(id)) return false;
    if (mode === 'sandbox') return true;
    return this.getStateRef(mode).unlockedOverclocks.includes(id);
  }

  getOverclockUnlockCost(id: FormOverclockId, mode?: GameMode): number {
    if (mode === 'sandbox') return 0;
    return getOverclockUnlockCost(id);
  }

  /**
   * Permanently unlocks a Form Overclock (`180 Q` in Normal/Rogue, `0 Q` in Sandbox)
   * and auto-enables it immediately.
   */
  unlockOverclock(mode: GameMode, id: FormOverclockId): OverclockUnlockResult {
    if (!isValidOverclockId(id)) {
      return { ok: false, reason: 'already_unlocked', cost: 0 };
    }
    const cost = this.getOverclockUnlockCost(id, mode);
    if (this.isOverclockUnlocked(mode, id)) {
      return { ok: false, reason: 'already_unlocked', cost };
    }

    const state = this.getStateRef(mode);
    if (mode !== 'sandbox' && state.quanta < cost) {
      return { ok: false, reason: 'insufficient_quanta', cost };
    }

    if (mode !== 'sandbox') {
      state.quanta = Math.max(0, state.quanta - cost);
    }
    if (!state.unlockedOverclocks.includes(id)) {
      state.unlockedOverclocks.push(id);
    }
    if (!state.overclocks.includes(id)) {
      state.overclocks.push(id);
    }

    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
    return { ok: true, cost };
  }

  hasOverclock(id: FormOverclockId, mode: GameMode): boolean {
    if (!isValidOverclockId(id)) return false;
    return this.getStateRef(mode).overclocks.includes(id);
  }

  /**
   * Smart Overclock toggle with explicit status:
   * - If already enabled -> turns OFF for `0 Q`.
   * - If unlocked & disabled -> turns ON for `0 Q`.
   * - If locked & affordable -> permanently unlocks (`180 Q`) and enables it.
   * - If locked & unaffordable -> rejects cleanly with `reason: 'locked'`.
   */
  unlockOrToggleOverclock(mode: GameMode, id: FormOverclockId): OverclockToggleResult {
    if (!isValidOverclockId(id)) {
      return { ok: false, enabled: false, action: 'locked', reason: 'locked', cost: 0 };
    }
    const state = this.getStateRef(mode);
    const idx = state.overclocks.indexOf(id);

    if (idx >= 0) {
      state.overclocks.splice(idx, 1);
      if (mode === 'normal') {
        this.saveNormalToStorage();
      }
      this.notify(mode);
      return { ok: true, enabled: false, action: 'disabled', cost: 0 };
    }

    if (this.isOverclockUnlocked(mode, id)) {
      state.overclocks.push(id);
      if (mode === 'normal') {
        this.saveNormalToStorage();
      }
      this.notify(mode);
      return { ok: true, enabled: true, action: 'enabled', cost: 0 };
    }

    const unlockRes = this.unlockOverclock(mode, id);
    if (unlockRes.ok) {
      return { ok: true, enabled: true, action: 'unlocked', cost: unlockRes.cost };
    }
    return {
      ok: false,
      enabled: false,
      action: 'locked',
      reason: 'locked',
      cost: unlockRes.cost,
    };
  }

  /**
   * Toggles a Form Overclock ON/OFF (free once unlocked; auto-unlocks if locked & affordable).
   * Returns the resulting enabled state (`true` = ON, `false` = OFF).
   */
  toggleOverclock(id: FormOverclockId, mode: GameMode): boolean {
    return this.unlockOrToggleOverclock(mode, id).enabled;
  }

  /**
   * Explicitly enables or disables a Form Overclock in `mode`.
   */
  setOverclock(id: FormOverclockId, enabled: boolean, mode: GameMode): boolean {
    if (!isValidOverclockId(id)) return false;
    const currentlyOn = this.hasOverclock(id, mode);
    if (currentlyOn === enabled) return enabled;
    return this.toggleOverclock(id, mode);
  }

  /**
   * Unequips all Core Subroutines (`0`) and Form Overclocks (`OFF`) in `mode`
   * while preserving every permanent unlock.
   */
  disableAllModules(mode: GameMode): void {
    const state = this.getStateRef(mode);
    state.coreTiers = createEmptyCoreTiers();
    state.overclocks = [];
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
  }

  // ---- Active Quanta Overdrive Surge (`80 Q` -> `18s` Hyper-Overdrive, `6s` cooldown) ----

  triggerOverdrive(mode: GameMode): OverdriveTriggerResult {
    const state = this.getStateRef(mode);
    if (this.overdriveRemainingSec > 0) {
      return {
        ok: false,
        reason: 'already_active',
        remainingSec: this.overdriveRemainingSec,
      };
    }
    if (this.overdriveCooldownSec > 0) {
      return {
        ok: false,
        reason: 'cooldown',
        remainingSec: 0,
      };
    }
    const cost = mode === 'sandbox' ? 0 : OVERDRIVE_QUANTA_COST;
    if (mode !== 'sandbox' && state.quanta < cost) {
      return {
        ok: false,
        reason: 'insufficient_quanta',
        remainingSec: 0,
      };
    }

    if (mode !== 'sandbox') {
      state.quanta = Math.max(0, state.quanta - cost);
      if (mode === 'normal') {
        this.saveNormalToStorage();
      }
    }
    this.overdriveRemainingSec = OVERDRIVE_DURATION_SEC;
    this.notify(mode);
    return {
      ok: true,
      remainingSec: this.overdriveRemainingSec,
    };
  }

  getOverdriveState(mode?: GameMode): OverdriveState {
    const resolvedMode = mode ?? this.lastActiveMode;
    const state = this.getStateRef(resolvedMode);
    const active = this.overdriveRemainingSec > 0;
    const cost = resolvedMode === 'sandbox' ? 0 : OVERDRIVE_QUANTA_COST;
    const affordable = resolvedMode === 'sandbox' || state.quanta >= cost;
    const canActivate = !active && this.overdriveCooldownSec <= 0 && affordable;
    return {
      active,
      remainingSec: this.overdriveRemainingSec,
      durationSec: OVERDRIVE_DURATION_SEC,
      cooldownSec: this.overdriveCooldownSec,
      cost,
      canActivate,
    };
  }

  // ---- Tactical Field Repair (`60 Q` -> `+45 Integrity`, `8s` cooldown) ----

  triggerFieldRepair(
    mode: GameMode,
    currentIntegrity: number,
    maxIntegrity: number,
  ): FieldRepairResult {
    const state = this.getStateRef(mode);
    const safeMax = sanitizeNonNegativeFloat(maxIntegrity);
    const safeCur = Math.min(safeMax, sanitizeNonNegativeFloat(currentIntegrity));
    const missing = Math.max(0, safeMax - safeCur);

    if (missing <= 1e-6) {
      return { ok: false, healAmount: 0, reason: 'full_health' };
    }
    if (this.repairCooldownSec > 0) {
      return { ok: false, healAmount: 0, reason: 'cooldown' };
    }

    const cost = mode === 'sandbox' ? 0 : FIELD_REPAIR_QUANTA_COST;
    if (mode !== 'sandbox' && state.quanta < cost) {
      return { ok: false, healAmount: 0, reason: 'insufficient_quanta' };
    }

    if (mode !== 'sandbox') {
      state.quanta = Math.max(0, state.quanta - cost);
      if (mode === 'normal') {
        this.saveNormalToStorage();
      }
    }
    this.repairCooldownSec = FIELD_REPAIR_COOLDOWN_SEC;
    const healAmount = Math.min(FIELD_REPAIR_INTEGRITY_AMOUNT, missing);
    this.notify(mode);
    return { ok: true, healAmount };
  }

  getFieldRepairState(
    mode: GameMode,
    currentIntegrity: number,
    maxIntegrity: number,
  ): FieldRepairState {
    const state = this.getStateRef(mode);
    const safeMax = sanitizeNonNegativeFloat(maxIntegrity);
    const safeCur = Math.min(safeMax, sanitizeNonNegativeFloat(currentIntegrity));
    const missing = Math.max(0, safeMax - safeCur);
    const cost = mode === 'sandbox' ? 0 : FIELD_REPAIR_QUANTA_COST;
    const affordable = mode === 'sandbox' || state.quanta >= cost;
    const canActivate = missing > 1e-6 && this.repairCooldownSec <= 0 && affordable;
    return {
      cost,
      healAmount: FIELD_REPAIR_INTEGRITY_AMOUNT,
      cooldownSec: this.repairCooldownSec,
      canActivate,
    };
  }

  // ---- Active Ability Timers & Zero-Drain Telemetry ----

  /**
   * Advances active Overdrive Surge duration, Overdrive cooldown, and Field Repair cooldown by `dt` seconds.
   */
  tickTimers(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    let stateTransition = false;

    if (this.overdriveRemainingSec > 0) {
      const nextRem = this.overdriveRemainingSec - dt;
      if (nextRem <= 1e-9) {
        const overflow = Math.max(0, -nextRem);
        this.overdriveRemainingSec = 0;
        this.overdriveCooldownSec = Math.max(0, OVERDRIVE_COOLDOWN_SEC - overflow);
        stateTransition = true;
      } else {
        this.overdriveRemainingSec = nextRem;
      }
    } else if (this.overdriveCooldownSec > 0) {
      const nextCd = this.overdriveCooldownSec - dt;
      if (nextCd <= 1e-9) {
        this.overdriveCooldownSec = 0;
        stateTransition = true;
      } else {
        this.overdriveCooldownSec = nextCd;
      }
    }

    if (this.repairCooldownSec > 0) {
      const nextRepairCd = this.repairCooldownSec - dt;
      if (nextRepairCd <= 1e-9) {
        this.repairCooldownSec = 0;
        stateTransition = true;
      } else {
        this.repairCooldownSec = nextRepairCd;
      }
    }

    if (stateTransition) {
      this.notify(this.lastActiveMode);
    }
  }

  getDrainPerSec(mode: GameMode): number {
    return computeQuantaDrainPerSec(this.getStateRef(mode), mode);
  }

  getReactorLoad(mode: GameMode): ReactorLoadTelemetry {
    return computeReactorLoad(this.getStateRef(mode), mode);
  }

  isBrownOut(mode: GameMode): boolean {
    return this.getReactorLoad(mode).brownOut;
  }

  isPowered(mode: GameMode): boolean {
    return this.getReactorLoad(mode).powered;
  }

  /**
   * Backwards-compatible frame tick: advances active Overdrive/Repair timers via `tickTimers(dt)`
   * with ZERO passive Quanta travel drain.
   */
  tickUpkeep(dt: number, mode: GameMode): UpkeepTickResult {
    const state = this.getStateRef(mode);
    const quantaBefore = state.quanta;
    this.tickTimers(dt);
    return {
      mode,
      quantaBefore,
      quantaAfter: state.quanta,
      drained: 0,
      drainPerSec: 0,
      loadMultiplier: 1,
      powered: true,
      brownOut: false,
      enteredBrownOut: false,
    };
  }

  /**
   * Returns all effective gameplay modifiers for `mode`, including live Overdrive Surge bonuses
   * (`weaponDamageMultiplier = 1.35`, `topSpeedMultiplier = 1.20`, `boostDrainMultiplier = 0`).
   */
  getEffectiveModifiers(mode: GameMode): EffectiveUpgradeModifiers {
    return computeUpgradeModifiers(this.getStateRef(mode), mode, {
      overdriveActive: this.overdriveRemainingSec > 0,
      overdriveRemainingSec: this.overdriveRemainingSec,
    });
  }

  /** Alias for `getEffectiveModifiers(mode)`. */
  getModifiers(mode: GameMode): EffectiveUpgradeModifiers {
    return this.getEffectiveModifiers(mode);
  }

  getModeSnapshot(mode: GameMode): Readonly<UpgradeModeState> {
    const s = this.getStateRef(mode);
    return {
      quanta: s.quanta,
      totalEarned: s.totalEarned,
      coreTiers: { ...s.coreTiers },
      overclocks: [...s.overclocks],
      unlockedCoreTiers:
        mode === 'sandbox'
          ? createDefaultUnlockedCoreTiers(MAX_CORE_SUBROUTINE_TIER)
          : { ...s.unlockedCoreTiers },
      unlockedOverclocks:
        mode === 'sandbox' ? [...ALL_FORM_OVERCLOCK_IDS] : [...s.unlockedOverclocks],
    };
  }

  /** Exports full Quanta, equipped & permanently unlocked Core Tiers and Form Overclocks for persistent saves. */
  exportModeState(mode: GameMode): {
    quanta: number;
    totalQuantaEarned: number;
    coreTiers: Record<CoreSubroutineId, number>;
    overclocks: Record<FormOverclockId, boolean>;
    unlockedCoreTiers: Record<CoreSubroutineId, number>;
    unlockedOverclocks: FormOverclockId[];
  } {
    const s = this.getStateRef(mode);
    const overclocks: Record<FormOverclockId, boolean> = {
      cycle_twin_bolt: false,
      cycle_hardlight_wake: false,
      prism_refraction_split: false,
      delta_storm_salvo: false,
      siege_seismic_aftershock: false,
      siege_repulsor_nova: false,
    };
    for (const id of s.overclocks) {
      overclocks[id] = true;
    }
    return {
      quanta: s.quanta,
      totalQuantaEarned: s.totalEarned,
      coreTiers: { ...s.coreTiers },
      overclocks,
      unlockedCoreTiers:
        mode === 'sandbox'
          ? createDefaultUnlockedCoreTiers(MAX_CORE_SUBROUTINE_TIER)
          : { ...s.unlockedCoreTiers },
      unlockedOverclocks:
        mode === 'sandbox' ? [...ALL_FORM_OVERCLOCK_IDS] : [...s.unlockedOverclocks],
    };
  }

  /**
   * Restores Quanta, equipped & permanently unlocked Core Subroutine tiers and Form Overclocks
   * from a save snapshot. Legacy saves lacking `unlockedCoreTiers`/`unlockedOverclocks` hydrate
   * every previously equipped tier/overclock as unlocked so zero saves lose perks.
   */
  restoreModeState(
    mode: GameMode,
    state: {
      quanta: number;
      totalQuantaEarned: number;
      coreTiers: Readonly<Record<CoreSubroutineId, number>>;
      overclocks: Readonly<Record<FormOverclockId, boolean>> | readonly FormOverclockId[];
      unlockedCoreTiers?: Readonly<Record<CoreSubroutineId, number>>;
      unlockedOverclocks?: readonly FormOverclockId[] | Readonly<Record<FormOverclockId, boolean>>;
    },
  ): void {
    const quanta = sanitizeNonNegativeFloat(state.quanta);
    const totalEarned = Math.max(quanta, sanitizeNonNegativeFloat(state.totalQuantaEarned));
    const coreTiers = sanitizeCoreTiers(state.coreTiers);
    const overclocks = Array.isArray(state.overclocks)
      ? sanitizeOverclocks(state.overclocks)
      : ALL_FORM_OVERCLOCK_IDS.filter((id) =>
          Boolean((state.overclocks as Readonly<Record<FormOverclockId, boolean>>)[id]),
        );

    const unlockedCoreTiers = hydrateUnlockedCoreTiers(state.unlockedCoreTiers, coreTiers, mode);
    const unlockedOverclocks = hydrateUnlockedOverclocks(state.unlockedOverclocks, overclocks, mode);

    const next: UpgradeModeState = {
      quanta,
      totalEarned,
      coreTiers,
      overclocks,
      unlockedCoreTiers,
      unlockedOverclocks,
    };
    if (mode === 'sandbox') {
      this.sandboxState = next;
    } else if (mode === 'rogue') {
      this.rogueState = next;
    } else {
      this.normalState = next;
      this.saveNormalToStorage();
    }
    this.lastActiveMode = mode;
    this.clearActiveAbilityTimers();
    this.notify(mode);
  }

  resetRogueRuntime(): void {
    this.rogueState = createEmptyModeState('rogue');
    this.clearActiveAbilityTimers();
    this.notify('rogue');
  }

  applyRogueResume(snapshot: RogueIronmanSnapshot): void {
    const q = sanitizeNonNegativeFloat(snapshot.quanta);
    const coreTiers = sanitizeCoreTiers(snapshot.coreTiers);
    const overclocks = sanitizeOverclocks(snapshot.overclocks);
    this.rogueState = {
      quanta: q,
      totalEarned: q,
      coreTiers,
      overclocks,
      unlockedCoreTiers: hydrateUnlockedCoreTiers(snapshot.unlockedCoreTiers, coreTiers, 'rogue'),
      unlockedOverclocks: hydrateUnlockedOverclocks(snapshot.unlockedOverclocks, overclocks, 'rogue'),
    };
    this.clearActiveAbilityTimers();
    this.lastActiveMode = 'rogue';
    this.notify('rogue');
  }

  resetNormalProgress(): void {
    this.normalState = createEmptyModeState('normal');
    this.clearActiveAbilityTimers();
    this.saveNormalToStorage();
    this.notify('normal');
  }

  resetSandboxState(): void {
    this.sandboxState = createEmptyModeState('sandbox');
    this.clearActiveAbilityTimers();
    this.notify('sandbox');
  }

  /**
   * Returns true if a valid saved Ironman Rogue run snapshot exists in storage.
   */
  hasSavedRogueRun(): boolean {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(this.rogueStorageKey);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as unknown;
      return sanitizeRogueSnapshot(parsed) !== null;
    } catch {
      return false;
    }
  }

  /**
   * Persists an active alive Ironman Rogue run snapshot for clean save-and-exit / tab-hide resume.
   */
  saveRogueRun(snapshot: RogueIronmanSnapshot): void {
    if (!this.storage) return;
    const clean = sanitizeRogueSnapshot(snapshot);
    if (!clean) return;
    try {
      this.storage.setItem(this.rogueStorageKey, JSON.stringify(clean));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }

  /**
   * Authentic Ironman delete-on-load: reads the stored Rogue snapshot AND immediately removes
   * `'glow.rogueRun.v1'` from storage so players can resume a paused run cleanly without
   * ever being able to save-scum a death.
   */
  consumeRogueRun(): RogueIronmanSnapshot | null {
    if (!this.storage) return null;
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(this.rogueStorageKey);
    } catch {
      return null;
    }

    if (!raw) return null;

    // Delete immediately before returning (authentic ironman delete-on-load)
    try {
      this.storage.removeItem(this.rogueStorageKey);
    } catch {
      // Ignore restricted storage removal errors
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      return sanitizeRogueSnapshot(parsed);
    } catch {
      return null;
    }
  }

  /**
   * Permanently wipes any saved Ironman Rogue run (called on Rogue permadeath or starting fresh).
   */
  wipeRogueRun(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.rogueStorageKey);
    } catch {
      // Ignore restricted storage removal errors
    }
  }

  private loadNormalFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.normalStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedNormalUpgrades> | null;
      if (!parsed || typeof parsed !== 'object') return;
      const coreTiers = sanitizeCoreTiers(parsed.coreTiers);
      const overclocks = sanitizeOverclocks(parsed.overclocks);
      this.normalState = {
        quanta: sanitizeNonNegativeFloat(parsed.quanta),
        totalEarned: sanitizeNonNegativeFloat(parsed.totalEarned),
        coreTiers,
        overclocks,
        unlockedCoreTiers: hydrateUnlockedCoreTiers(parsed.unlockedCoreTiers, coreTiers, 'normal'),
        unlockedOverclocks: hydrateUnlockedOverclocks(
          parsed.unlockedOverclocks,
          overclocks,
          'normal',
        ),
      };
    } catch {
      // Ignore malformed/restricted storage cleanly
    }
  }

  private saveNormalToStorage(): void {
    if (!this.storage) return;
    try {
      const payload: PersistedNormalUpgrades = {
        version: 1,
        quanta: this.normalState.quanta,
        totalEarned: this.normalState.totalEarned,
        coreTiers: { ...this.normalState.coreTiers },
        overclocks: [...this.normalState.overclocks],
        unlockedCoreTiers: { ...this.normalState.unlockedCoreTiers },
        unlockedOverclocks: [...this.normalState.unlockedOverclocks],
      };
      this.storage.setItem(this.normalStorageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}
