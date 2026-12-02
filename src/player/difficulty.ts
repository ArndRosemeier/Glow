export type DifficultyId = 'relaxed' | 'standard' | 'veteran' | 'overclock' | 'apex';

export const DEFAULT_DIFFICULTY: DifficultyId = 'standard';

export const DIFFICULTY_ORDER: readonly DifficultyId[] = Object.freeze([
  'relaxed',
  'standard',
  'veteran',
  'overclock',
  'apex',
]);

export interface DifficultyPreset {
  readonly id: DifficultyId;
  readonly tier: 1 | 2 | 3 | 4 | 5;
  readonly label: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly accentColor: string;
  readonly incomingDamageMultiplier: number;
  readonly enemyHpMultiplier: number;
  readonly enemyFireRateMultiplier: number;
  readonly enemyLeadMultiplier: number;
  readonly heatGainMultiplier: number;
  readonly heatCooldownMultiplier: number;
  readonly hostileCapBonus: number;
  readonly sovereignHpMultiplier: number;
  readonly sovereignSweepSpeedMultiplier: number;
  readonly fallDamageMultiplier: number;
  readonly quantaRewardMultiplier: number;
}

export const DIFFICULTY_PRESETS: Readonly<Record<DifficultyId, DifficultyPreset>> = Object.freeze({
  relaxed: Object.freeze({
    id: 'relaxed',
    tier: 1,
    label: 'ZEN',
    shortLabel: 'ZEN',
    summary: 'Light resistance · +25% Quanta',
    accentColor: '#38f2d0',
    incomingDamageMultiplier: 0.45,
    enemyHpMultiplier: 0.7,
    enemyFireRateMultiplier: 0.65,
    enemyLeadMultiplier: 0.55,
    heatGainMultiplier: 0.6,
    heatCooldownMultiplier: 1.45,
    hostileCapBonus: -1,
    sovereignHpMultiplier: 0.7,
    sovereignSweepSpeedMultiplier: 0.75,
    fallDamageMultiplier: 0.4,
    quantaRewardMultiplier: 1.25,
  }),
  standard: Object.freeze({
    id: 'standard',
    tier: 2,
    label: 'STANDARD',
    shortLabel: 'STD',
    summary: 'Balanced Grid combat & raids',
    accentColor: '#28e8ff',
    incomingDamageMultiplier: 1.0,
    enemyHpMultiplier: 1.0,
    enemyFireRateMultiplier: 1.0,
    enemyLeadMultiplier: 1.0,
    heatGainMultiplier: 1.0,
    heatCooldownMultiplier: 1.0,
    hostileCapBonus: 0,
    sovereignHpMultiplier: 1.0,
    sovereignSweepSpeedMultiplier: 1.0,
    fallDamageMultiplier: 1.0,
    quantaRewardMultiplier: 1.0,
  }),
  veteran: Object.freeze({
    id: 'veteran',
    tier: 3,
    label: 'VETERAN',
    shortLabel: 'VET',
    summary: 'Sharper squads & heat · +15% Quanta',
    accentColor: '#ffb830',
    incomingDamageMultiplier: 1.35,
    enemyHpMultiplier: 1.25,
    enemyFireRateMultiplier: 1.2,
    enemyLeadMultiplier: 1.15,
    heatGainMultiplier: 1.25,
    heatCooldownMultiplier: 0.85,
    hostileCapBonus: 0,
    sovereignHpMultiplier: 1.25,
    sovereignSweepSpeedMultiplier: 1.15,
    fallDamageMultiplier: 1.2,
    quantaRewardMultiplier: 1.15,
  }),
  overclock: Object.freeze({
    id: 'overclock',
    tier: 4,
    label: 'OVERCLOCK',
    shortLabel: 'OC',
    summary: 'Relentless hunters & lethal raids · +35% Q',
    accentColor: '#ff5e2b',
    incomingDamageMultiplier: 1.75,
    enemyHpMultiplier: 1.5,
    enemyFireRateMultiplier: 1.42,
    enemyLeadMultiplier: 1.3,
    heatGainMultiplier: 1.5,
    heatCooldownMultiplier: 0.7,
    hostileCapBonus: 1,
    sovereignHpMultiplier: 1.5,
    sovereignSweepSpeedMultiplier: 1.32,
    fallDamageMultiplier: 1.4,
    quantaRewardMultiplier: 1.35,
  }),
  apex: Object.freeze({
    id: 'apex',
    tier: 5,
    label: 'APEX',
    shortLabel: 'APEX',
    summary: 'Brutal Grid hostility · +60% Quanta',
    accentColor: '#ff2478',
    incomingDamageMultiplier: 2.25,
    enemyHpMultiplier: 1.8,
    enemyFireRateMultiplier: 1.65,
    enemyLeadMultiplier: 1.45,
    heatGainMultiplier: 1.8,
    heatCooldownMultiplier: 0.55,
    hostileCapBonus: 2,
    sovereignHpMultiplier: 1.8,
    sovereignSweepSpeedMultiplier: 1.5,
    fallDamageMultiplier: 1.65,
    quantaRewardMultiplier: 1.6,
  }),
});

/** Validates any unknown input into a canonical 5-tier DifficultyId, defaulting to `'standard'`. */
export function sanitizeDifficultyId(raw: unknown): DifficultyId {
  switch (raw) {
    case 'relaxed':
    case 'standard':
    case 'veteran':
    case 'overclock':
    case 'apex':
      return raw;
    default:
      return DEFAULT_DIFFICULTY;
  }
}

/** Returns the immutable difficulty preset configuration for any DifficultyId. */
export function getDifficultyPreset(id: DifficultyId): DifficultyPreset {
  return DIFFICULTY_PRESETS[sanitizeDifficultyId(id)];
}

/** Scales an integer combat/raid stat by a difficulty multiplier with a safe floor. */
export function scaleDifficultyInt(base: number, mult: number, min = 1): number {
  const safeMin = Number.isFinite(min) ? Math.floor(min) : 1;
  if (!Number.isFinite(base) || !Number.isFinite(mult)) {
    return Math.max(safeMin, Number.isFinite(base) ? Math.round(base) : safeMin);
  }
  return Math.max(safeMin, Math.round(base * mult));
}
