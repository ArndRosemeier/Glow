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

/** Superlinear load ramp coefficient per active unit beyond the first unit. */
export const SUPERLINEAR_LOAD_STEP = 0.14;

/** Weight of a single active Form Overclock in `activeUnits` for superlinear scaling. */
export const OVERCLOCK_LOAD_UNITS = 2;

export interface CoreSubroutineDefinition {
  readonly id: CoreSubroutineId;
  readonly name: string;
  readonly shortCode: string;
  readonly accentColor: string;
  readonly summary: string;
  /** Base Quanta upkeep draw per active tier (Q/s) before superlinear load scaling. */
  readonly drawPerTier: number;
}

export const CORE_SUBROUTINES: Readonly<Record<CoreSubroutineId, CoreSubroutineDefinition>> =
  Object.freeze({
    flux_capacitor: {
      id: 'flux_capacitor',
      name: 'FLUX CAPACITOR',
      shortCode: 'FLUX',
      accentColor: '#2cf6ff',
      summary: 'Expands Energy reserve, boosts passive regeneration, and shortens morph lockout.',
      drawPerTier: 0.45,
    },
    prism_resonance: {
      id: 'prism_resonance',
      name: 'PRISM RESONANCE',
      shortCode: 'PRSM',
      accentColor: '#e8f7ff',
      summary: 'Amplifies Mirror Monolith AoE pulse radius, damage, ricochet bonus, and max bounces.',
      drawPerTier: 0.55,
    },
    kinetic_overdrive: {
      id: 'kinetic_overdrive',
      name: 'KINETIC OVERDRIVE',
      shortCode: 'KINT',
      accentColor: '#24ff9e',
      summary: 'Raises boost top speed, lowers boost energy drain, and supercharges Elastic Bumpers.',
      drawPerTier: 0.5,
    },
    aegis_lattice: {
      id: 'aegis_lattice',
      name: 'AEGIS LATTICE',
      shortCode: 'AEGS',
      accentColor: '#ffbe2e',
      summary: 'Reinforces chassis Max Integrity and dampens fall and Enforcer impact damage.',
      drawPerTier: 0.45,
    },
  });

export interface FormOverclockDefinition {
  readonly id: FormOverclockId;
  readonly formId: PlayerFormId;
  readonly formBadge: string;
  readonly formAccent: string;
  readonly name: string;
  /** Base Quanta upkeep draw (Q/s) before superlinear load scaling. */
  readonly baseDraw: number;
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
      baseDraw: 1.25,
      description: 'Fires staggered dual Energy Bolts per shot for rapid lattice suppression.',
    },
    cycle_hardlight_wake: {
      id: 'cycle_hardlight_wake',
      formId: 'cycle',
      formBadge: '[1] CYCLE',
      formAccent: '#2cf6ff',
      name: 'HARDLIGHT WAKE SURGE',
      baseDraw: 1.35,
      description:
        'Boosting energizes the rear light-ribbon wake to zap pursuing Enforcers and rival pilots.',
    },
    prism_refraction_split: {
      id: 'prism_refraction_split',
      formId: 'hover_prism',
      formBadge: '[2] PRISM',
      formAccent: '#c084fc',
      name: 'REFRACTION PRISM SPLIT',
      baseDraw: 1.45,
      description:
        'Beam Cutter hits on Mirror Monoliths or targets trigger a secondary AoE prism split.',
    },
    delta_storm_salvo: {
      id: 'delta_storm_salvo',
      formId: 'delta_wing',
      formBadge: '[3] DELTA',
      formAccent: '#ff9f2e',
      name: 'STORM SALVO MATRIX',
      baseDraw: 1.5,
      description:
        'Expands Multi-Lock Shatter Salvo from 3 → 5 simultaneous homing locks with wider cone.',
    },
    siege_seismic_aftershock: {
      id: 'siege_seismic_aftershock',
      formId: 'siege_monolith',
      formBadge: '[4] SIEGE',
      formAccent: '#24ff9e',
      name: 'SEISMIC AFTERSHOCK CORE',
      baseDraw: 1.6,
      description:
        'Expands Seismic Cannon blast 16m → 24m and triggers a delayed aftershock ring (0.65s later).',
    },
    siege_repulsor_nova: {
      id: 'siege_repulsor_nova',
      formId: 'siege_monolith',
      formBadge: '[4] SIEGE',
      formAccent: '#24ff9e',
      name: 'REPULSOR NOVA THRUSTER',
      baseDraw: 1.3,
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
  /** Remaining powered seconds at current Quanta & drain, or `null` when drain is 0 (infinite). */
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

export interface RogueIronmanSnapshot {
  version: 1;
  savedAt: number;
  quanta: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: FormOverclockId[];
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

function createEmptyModeState(): UpgradeModeState {
  return {
    quanta: 0,
    totalEarned: 0,
    coreTiers: createEmptyCoreTiers(),
    overclocks: [],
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

function resolveHeatLevel(activeUnits: number, loadMultiplier: number): ReactorHeatLevel {
  if (activeUnits <= 0) return 'idle';
  if (loadMultiplier >= 2.4) return 'critical';
  if (loadMultiplier >= 1.7) return 'elevated';
  return 'nominal';
}

/**
 * Computes full superlinear reactor load & upkeep telemetry for the given module configuration.
 * - `activeUnits = totalActiveCoreTiers + 2 * activeOverclockCount`
 * - `loadMultiplier = 1 + 0.14 * Math.max(0, activeUnits - 1)`
 * - In `sandbox`, `drainPerSec = 0` and modules are always powered (`brownOut = false`).
 * - In `normal`/`rogue`, if `drainPerSec > 0` and `quanta <= 0`, `brownOut = true` (Standby).
 */
export function computeReactorLoad(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'> & { readonly quanta?: number },
  mode: GameMode,
): ReactorLoadTelemetry {
  let activeCoreTiers = 0;
  let baseDrawPerSec = 0;

  for (const id of ALL_CORE_SUBROUTINE_IDS) {
    const tier = clampCoreTier(state.coreTiers[id] ?? 0);
    activeCoreTiers += tier;
    baseDrawPerSec += tier * CORE_SUBROUTINES[id].drawPerTier;
  }

  const validOverclocks = sanitizeOverclocks(state.overclocks);
  const activeOverclockCount = validOverclocks.length;
  for (const id of validOverclocks) {
    baseDrawPerSec += FORM_OVERCLOCKS[id].baseDraw;
  }

  const activeUnits = activeCoreTiers + OVERCLOCK_LOAD_UNITS * activeOverclockCount;
  const hasActiveModules = activeUnits > 0;
  const loadMultiplier = hasActiveModules
    ? 1 + SUPERLINEAR_LOAD_STEP * Math.max(0, activeUnits - 1)
    : 1;
  const drainPerSec = mode === 'sandbox' ? 0 : baseDrawPerSec * loadMultiplier;

  const quanta = state.quanta === undefined ? Number.POSITIVE_INFINITY : sanitizeNonNegativeFloat(state.quanta);
  const brownOut = mode !== 'sandbox' && drainPerSec > 0 && quanta <= 0;
  const powered = !brownOut;
  const runtimeSec =
    drainPerSec <= 0 ? null : brownOut ? 0 : Number.isFinite(quanta) ? quanta / drainPerSec : null;

  return {
    mode,
    baseDrawPerSec,
    activeCoreTiers,
    activeOverclockCount,
    activeUnits,
    loadMultiplier,
    drainPerSec,
    hasActiveModules,
    powered,
    brownOut,
    runtimeSec,
    heatLevel: mode === 'sandbox' ? (hasActiveModules ? 'nominal' : 'idle') : resolveHeatLevel(activeUnits, loadMultiplier),
  };
}

/**
 * Computes live Quanta upkeep drain in Q/s with superlinear load scaling.
 * Always returns `0` in `sandbox` mode.
 */
export function computeQuantaDrainPerSec(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'>,
  mode: GameMode,
): number {
  return computeReactorLoad(state, mode).drainPerSec;
}

/**
 * Pure computation of all active gameplay modifiers from current mode, core subroutine tiers,
 * installed form overclocks, and optional live Quanta reserve.
 * When `quanta <= 0` in `normal` or `rogue` with active modules (`brownOut = true`),
 * returns baseline un-upgraded modifiers while preserving the player's module toggles in state.
 */
export function computeUpgradeModifiers(
  state: Pick<UpgradeModeState, 'coreTiers' | 'overclocks'> & { readonly quanta?: number },
  mode: GameMode,
): UpgradeModifiers {
  const load = computeReactorLoad(state, mode);

  const flux = load.powered ? clampCoreTier(state.coreTiers.flux_capacitor ?? 0) : 0;
  const prism = load.powered ? clampCoreTier(state.coreTiers.prism_resonance ?? 0) : 0;
  const kinetic = load.powered ? clampCoreTier(state.coreTiers.kinetic_overdrive ?? 0) : 0;
  const aegis = load.powered ? clampCoreTier(state.coreTiers.aegis_lattice ?? 0) : 0;

  const activeOverclocks = load.powered ? sanitizeOverclocks(state.overclocks) : [];
  const overclockSet = new Set<FormOverclockId>(activeOverclocks);

  const cycleTwinBolt = overclockSet.has('cycle_twin_bolt');
  const cycleHardlightWake = overclockSet.has('cycle_hardlight_wake');
  const prismRefractionSplit = overclockSet.has('prism_refraction_split');
  const deltaStormSalvo = overclockSet.has('delta_storm_salvo');
  const siegeSeismicAftershock = overclockSet.has('siege_seismic_aftershock');
  const siegeRepulsorNova = overclockSet.has('siege_repulsor_nova');

  const mirrorRicochetBonus = PRISM_RICOCHET_BONUS[prism];

  return {
    mode,
    powered: load.powered,
    brownOut: load.brownOut,
    drainPerSec: load.drainPerSec,
    loadMultiplier: load.loadMultiplier,
    coreTiers: {
      flux_capacitor: flux,
      prism_resonance: prism,
      kinetic_overdrive: kinetic,
      aegis_lattice: aegis,
    },
    maxEnergy: FLUX_MAX_ENERGY[flux],
    energyRegenMultiplier: FLUX_REGEN_MULT[flux],
    morphLockoutSec: FLUX_MORPH_LOCKOUT_SEC[flux],

    mirrorPulseRadius: PRISM_PULSE_RADIUS_M[prism],
    mirrorPulseDamage: PRISM_PULSE_DAMAGE[prism],
    mirrorRicochetBonus,
    mirrorRicochetMultiplier: 1 + mirrorRicochetBonus,
    maxRicochets: PRISM_MAX_RICOCHETS[prism],

    boostSpeedMultiplier: KINETIC_BOOST_SPEED_MULT[kinetic],
    boostDrainMultiplier: KINETIC_BOOST_DRAIN_MULT[kinetic],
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

  return {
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
}

interface PersistedNormalUpgrades {
  version: 1;
  quanta: number;
  totalEarned: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: FormOverclockId[];
}

/**
 * Live Quanta-Powered Module Upkeep Store + Authentic Ironman Rogue Persistence.
 * - Core Subroutines (`0..3`) and Form Overclocks (`6` mods) are live powered modules — freely
 *   stepped or toggled anytime across all modes (Morph Forms remain the only permanent unlocks).
 * - In `normal` & `rogue`, active modules draw Quanta continuously via `tickUpkeep(dt, mode)`
 *   with superlinear load scaling; running out of Quanta puts modules into Standby (`brownOut`),
 *   reverting modifiers to baseline until fresh Quanta is absorbed.
 * - In `sandbox`, `drainPerSec = 0` (infinite free power isolated from Normal saved state).
 * - `normal` persists `quanta`, `coreTiers`, `overclocks`, `totalEarned` in `'glow.upgrades.normal.v1'`.
 * - `rogue` supports authentic delete-on-load ironman persistence in `'glow.rogueRun.v1'`.
 */
export class UpgradeStore {
  private readonly storage: UpgradeStorageLike | null;
  private readonly normalStorageKey: string;
  private readonly rogueStorageKey: string;

  private normalState: UpgradeModeState = createEmptyModeState();
  private sandboxState: UpgradeModeState = createEmptyModeState();
  private rogueState: UpgradeModeState = createEmptyModeState();
  private readonly listeners = new Set<UpgradeStoreListener>();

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
    if (mode === 'sandbox') return this.sandboxState;
    if (mode === 'rogue') return this.rogueState;
    return this.normalState;
  }

  private notify(mode: GameMode): void {
    for (const listener of this.listeners) {
      listener(mode);
    }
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
   * Absorbs fresh Quanta fuel into `mode`. If modules were in Standby (`brownOut`),
   * they snap right back online immediately once `quanta > 0`.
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
   * Strips all carried Quanta to `0` on death (e.g. Normal mode Base Reassembly),
   * placing any active modules into Standby (`brownOut`) while keeping toggles remembered.
   * Returns the amount of Quanta lost.
   */
  stripQuantaOnDeath(mode: GameMode): number {
    const state = this.getStateRef(mode);
    const lost = state.quanta;
    state.quanta = 0;
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    if (lost > 0) {
      this.notify(mode);
    }
    return lost;
  }

  getCoreTier(id: CoreSubroutineId, mode: GameMode): number {
    if (!isValidCoreId(id)) return 0;
    return clampCoreTier(this.getStateRef(mode).coreTiers[id]);
  }

  /**
   * Sets a Core Subroutine's live power tier (`0..3`) in any mode with zero upfront cost.
   */
  setCoreTier(id: CoreSubroutineId, tier: number, mode: GameMode): number {
    if (!isValidCoreId(id)) return 0;
    const clamped = clampCoreTier(tier);
    const state = this.getStateRef(mode);
    state.coreTiers[id] = clamped;
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
    return clamped;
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

  hasOverclock(id: FormOverclockId, mode: GameMode): boolean {
    if (!isValidOverclockId(id)) return false;
    return this.getStateRef(mode).overclocks.includes(id);
  }

  /**
   * Freely toggles a Form Overclock ON/OFF in any mode with zero upfront cost.
   * Returns the new enabled state (`true` = ON, `false` = OFF).
   */
  toggleOverclock(id: FormOverclockId, mode: GameMode): boolean {
    if (!isValidOverclockId(id)) return false;
    const state = this.getStateRef(mode);
    const idx = state.overclocks.indexOf(id);
    let enabled: boolean;
    if (idx >= 0) {
      state.overclocks.splice(idx, 1);
      enabled = false;
    } else {
      state.overclocks.push(id);
      enabled = true;
    }
    if (mode === 'normal') {
      this.saveNormalToStorage();
    }
    this.notify(mode);
    return enabled;
  }

  /**
   * Explicitly enables or disables a Form Overclock in any mode.
   */
  setOverclock(id: FormOverclockId, enabled: boolean, mode: GameMode): boolean {
    if (!isValidOverclockId(id)) return false;
    const currentlyOn = this.hasOverclock(id, mode);
    if (currentlyOn === enabled) return enabled;
    return this.toggleOverclock(id, mode);
  }

  /**
   * Cuts power to all Core Subroutines (`0`) and Form Overclocks (`OFF`) in `mode`.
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
   * Advances the live Quanta reactor upkeep by `dt` seconds.
   * - In `sandbox`, drain is `0` and modules stay powered indefinitely.
   * - In `normal` & `rogue`, deducts `drainPerSec * dt` while `quanta > 0`.
   * - When `quanta` reaches `0`, enters Standby (`brownOut = true`) so `getModifiers(mode)`
   *   returns baseline stats while keeping all module toggles remembered.
   */
  tickUpkeep(dt: number, mode: GameMode): UpkeepTickResult {
    const state = this.getStateRef(mode);
    const loadBefore = computeReactorLoad(state, mode);
    const quantaBefore = state.quanta;

    if (!Number.isFinite(dt) || dt <= 0 || mode === 'sandbox' || loadBefore.drainPerSec <= 0) {
      return {
        mode,
        quantaBefore,
        quantaAfter: quantaBefore,
        drained: 0,
        drainPerSec: loadBefore.drainPerSec,
        loadMultiplier: loadBefore.loadMultiplier,
        powered: loadBefore.powered,
        brownOut: loadBefore.brownOut,
        enteredBrownOut: false,
      };
    }

    if (quantaBefore <= 0) {
      state.quanta = 0;
      return {
        mode,
        quantaBefore: 0,
        quantaAfter: 0,
        drained: 0,
        drainPerSec: loadBefore.drainPerSec,
        loadMultiplier: loadBefore.loadMultiplier,
        powered: false,
        brownOut: true,
        enteredBrownOut: false,
      };
    }

    const drainAmount = loadBefore.drainPerSec * dt;
    const rawNext = quantaBefore - drainAmount;
    const quantaAfter = rawNext <= 1e-9 ? 0 : rawNext;
    const drained = quantaBefore - quantaAfter;
    state.quanta = quantaAfter;

    const enteredBrownOut = quantaAfter === 0;
    const brownOut = enteredBrownOut;
    const powered = !brownOut;

    if (mode === 'normal' && drained > 0) {
      this.saveNormalToStorage();
    }
    if (drained > 0) {
      this.notify(mode);
    }

    return {
      mode,
      quantaBefore,
      quantaAfter,
      drained,
      drainPerSec: loadBefore.drainPerSec,
      loadMultiplier: loadBefore.loadMultiplier,
      powered,
      brownOut,
      enteredBrownOut,
    };
  }

  getModifiers(mode: GameMode): UpgradeModifiers {
    return computeUpgradeModifiers(this.getStateRef(mode), mode);
  }

  getModeSnapshot(mode: GameMode): Readonly<UpgradeModeState> {
    const s = this.getStateRef(mode);
    return {
      quanta: s.quanta,
      totalEarned: s.totalEarned,
      coreTiers: { ...s.coreTiers },
      overclocks: [...s.overclocks],
    };
  }

  /** Exports full Quanta, Core Subroutine tiers, and Form Overclocks map for persistent saves. */
  exportModeState(mode: GameMode): {
    quanta: number;
    totalQuantaEarned: number;
    coreTiers: Record<CoreSubroutineId, number>;
    overclocks: Record<FormOverclockId, boolean>;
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
    };
  }

  /**
   * Restores Quanta, Core Subroutine tiers, and Form Overclocks for `mode` from a save snapshot.
   * Sanitizes values, persists when `mode === 'normal'`, and notifies listeners (Standby auto-resolves).
   */
  restoreModeState(
    mode: GameMode,
    state: {
      quanta: number;
      totalQuantaEarned: number;
      coreTiers: Readonly<Record<CoreSubroutineId, number>>;
      overclocks: Readonly<Record<FormOverclockId, boolean>> | readonly FormOverclockId[];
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

    const next: UpgradeModeState = {
      quanta,
      totalEarned,
      coreTiers,
      overclocks,
    };
    if (mode === 'sandbox') {
      this.sandboxState = next;
    } else if (mode === 'rogue') {
      this.rogueState = next;
    } else {
      this.normalState = next;
      this.saveNormalToStorage();
    }
    this.notify(mode);
  }

  resetRogueRuntime(): void {
    this.rogueState = createEmptyModeState();
    this.notify('rogue');
  }

  applyRogueResume(snapshot: RogueIronmanSnapshot): void {
    const q = sanitizeNonNegativeFloat(snapshot.quanta);
    this.rogueState = {
      quanta: q,
      totalEarned: q,
      coreTiers: sanitizeCoreTiers(snapshot.coreTiers),
      overclocks: sanitizeOverclocks(snapshot.overclocks),
    };
    this.notify('rogue');
  }

  resetNormalProgress(): void {
    this.normalState = createEmptyModeState();
    this.saveNormalToStorage();
    this.notify('normal');
  }

  resetSandboxState(): void {
    this.sandboxState = createEmptyModeState();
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
      this.normalState = {
        quanta: sanitizeNonNegativeFloat(parsed.quanta),
        totalEarned: sanitizeNonNegativeFloat(parsed.totalEarned),
        coreTiers: sanitizeCoreTiers(parsed.coreTiers),
        overclocks: sanitizeOverclocks(parsed.overclocks),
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
      };
      this.storage.setItem(this.normalStorageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}
