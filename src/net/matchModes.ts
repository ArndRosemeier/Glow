import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FACTION_IDENTITIES,
  getProtectedFactionsForAllegiance,
  isCoalitionEnemy,
  type CoalitionId,
  type FactionId,
} from '../factions/index.ts';
import type { PlayerFormId } from '../player/types.ts';
import {
  GRID_PERIMETER_BARRIER_EXTENT,
  evalBaseTerrainHeight,
  getBorderCheckpoints,
  isChasmAt,
  isPointInMountainTunnel,
  isPointInsideTunnelBore,
  type MountainTunnelSpec,
  type RelayGateSnapshot,
  type SovereignCoreId,
} from '../world/index.ts';
import {
  AI_PILOT_ID_BASE,
  ARENA_HALF_EXTENT_BY_SIZE,
  CITADEL_ASSAULT_DEFAULT_DURATION_SEC,
  COMPETITIVE_ARENA_CEILING_AGL,
  CTF_DEFAULT_DURATION_SEC,
  MAX_AI_PILOTS,
  TOURNAMENT_DEFAULT_DURATION_SEC,
  cloneCoalitionRoomRules,
  defaultCoalitionRoomRules,
  isCompetitiveArenaMode,
  sanitizeCoalitionRoomRules,
  type AiBackfillMode,
  type AiDifficultyId,
  type AssaultPhaseId,
  type BorderCheckpointState,
  type CoalitionRoomRules,
  type CoalitionWarState,
  type CombatRuleId,
  type CtfMatchState,
  type MatchModeConfig,
  type MatchModeDelta,
  type MatchModeId,
  type MatchModeSnapshot,
  type MatchPhase,
  type NexusSurgeState,
  type PilotHitWeaponKind,
  type TournamentMatchState,
  type TournamentPilotStockState,
  type UnlockRuleId,
  type VictoryReasonId,
  type WardenBountyEntry,
} from './protocol.ts';

/** Maps any faction ID to its canonical Coalition (`harmonic_pact` or `iron_concord`). */
export function getCoalitionForFaction(factionId: FactionId): CoalitionId {
  return FACTION_IDENTITIES[factionId].coalitionId;
}

// ---- Scoring, Objective & Competitive Arena Constants ----

export const BORDER_CHECKPOINT_CAPTURE_RADIUS = 36;
export const BORDER_CHECKPOINT_CAPTURE_TIME_SEC = 6.0;
export const BORDER_CHECKPOINT_DECAY_PER_SEC = 0.2;

export const NEXUS_SURGE_RADIUS = 45;
export const NEXUS_SURGE_FIRST_AT_SEC = 120;
export const NEXUS_SURGE_INTERVAL_SEC = 150;
export const NEXUS_SURGE_DURATION_SEC = 75;
export const NEXUS_SURGE_CAPTURE_TIME_SEC = 8.0;
export const CITADEL_SIEGE_FINAL_WINDOW_SEC = 240;

/** Horizontal pickup radius (`8m`) for opposing-team CTF flag steals. */
export const CTF_FLAG_PICKUP_RADIUS = 8.0;
/** Horizontal delivery radius (`10m`) at own team's CTF flag stand. */
export const CTF_FLAG_CAPTURE_RADIUS = 10.0;
/** Distance fraction (`0.62x` arena half-extent) placing symmetrical opposite CTF stands. */
export const CTF_STAND_EXTENT_FRACTION = 0.62;
export const CTF_CAPTURE_POINTS = 100;

/** Consecutive kills without dying triggering Neutral Peacekeeper Warden retaliation. */
export const WARDEN_RAMPAGE_KILL_THRESHOLD = 2;
/** Duration (seconds) a Neutral Warden Bounty Lock persists without a new kill/provocation. */
export const WARDEN_BOUNTY_COOLDOWN_SEC = 18.0;
/** Default spawn-shield grace duration (seconds) after competitive arena respawn (cancels on fire). */
export const ARENA_RESPAWN_SHIELD_SEC = 2.5;

export interface AiDifficultyProfile {
  readonly id: AiDifficultyId;
  readonly label: string;
  readonly shortLabel: string;
  readonly accuracyMult: number;
  readonly leadPrecision: number;
  readonly reactionSec: number;
  readonly fireCooldownMult: number;
  readonly damageMult: number;
  readonly abilityUrgency: number;
  readonly objectiveUrgency: number;
}

/** Single canonical 5-tier AI commander difficulty curve shared across all 4 match modes. */
export const AI_DIFFICULTY_PROFILES: Readonly<Record<AiDifficultyId, AiDifficultyProfile>> =
  Object.freeze({
    zen: Object.freeze({
      id: 'zen',
      label: 'ZEN',
      shortLabel: 'ZEN',
      accuracyMult: 0.55,
      leadPrecision: 0.2,
      reactionSec: 0.72,
      fireCooldownMult: 1.55,
      damageMult: 0.65,
      abilityUrgency: 0.25,
      objectiveUrgency: 0.85,
    }),
    calm: Object.freeze({
      id: 'calm',
      label: 'CALM',
      shortLabel: 'CALM',
      accuracyMult: 0.76,
      leadPrecision: 0.45,
      reactionSec: 0.52,
      fireCooldownMult: 1.25,
      damageMult: 0.82,
      abilityUrgency: 0.45,
      objectiveUrgency: 0.92,
    }),
    standard: Object.freeze({
      id: 'standard',
      label: 'STANDARD',
      shortLabel: 'STD',
      accuracyMult: 1.0,
      leadPrecision: 0.7,
      reactionSec: 0.35,
      fireCooldownMult: 1.0,
      damageMult: 1.0,
      abilityUrgency: 0.7,
      objectiveUrgency: 1.0,
    }),
    veteran: Object.freeze({
      id: 'veteran',
      label: 'VETERAN',
      shortLabel: 'VET',
      accuracyMult: 1.18,
      leadPrecision: 0.88,
      reactionSec: 0.22,
      fireCooldownMult: 0.88,
      damageMult: 1.08,
      abilityUrgency: 0.88,
      objectiveUrgency: 1.06,
    }),
    apex: Object.freeze({
      id: 'apex',
      label: 'APEX',
      shortLabel: 'APEX',
      accuracyMult: 1.32,
      leadPrecision: 1.0,
      reactionSec: 0.14,
      fireCooldownMult: 0.76,
      damageMult: 1.16,
      abilityUrgency: 1.0,
      objectiveUrgency: 1.12,
    }),
  });

export function getAiDifficultyProfile(difficulty?: AiDifficultyId | null): AiDifficultyProfile {
  return AI_DIFFICULTY_PROFILES[difficulty ?? 'standard'] ?? AI_DIFFICULTY_PROFILES.standard;
}

export const COALITION_CHECKPOINT_CAPTURE_PTS = 45;
export const COALITION_GATE_SILENCED_PTS = 60;
export const COALITION_GRAND_PLAN_STAGE_PTS = 35;
export const COALITION_BUILDER_OVERCHARGE_PTS = 20;
export const COALITION_STRUCTURE_DESTROYED_PTS = 10;
export const COALITION_COMBAT_KILL_PTS = 25;
export const COALITION_NEXUS_SURGE_PTS = 120;
export const COALITION_CITADEL_SHATTERED_PTS = 160;
export const COALITION_PASSIVE_TICK_SEC = 10;
export const COALITION_PASSIVE_CHECKPOINT_PTS = 1;
export const COALITION_PASSIVE_GATE_PTS = 2;

export const FAST_MATCH_UNLOCK_THRESHOLDS: Readonly<Record<PlayerFormId, number>> = Object.freeze({
  cycle: 0,
  hover_prism: 40,
  delta_wing: 100,
  siege_monolith: 180,
});

export const FAST_MATCH_CHECKPOINT_PROGRESS = 50;
export const FAST_MATCH_GATE_PROGRESS = 45;
export const FAST_MATCH_KILL_PROGRESS = 30;
export const FAST_MATCH_ASSIST_PROGRESS = 15;
export const FAST_MATCH_STRUCTURE_PROGRESS = 12;
export const FAST_MATCH_NEXUS_SURGE_PROGRESS = 65;
export const FAST_MATCH_CITADEL_PROGRESS = 90;

export const MATCH_REWARD_FIRST_QUANTA = 180;
export const MATCH_REWARD_SECOND_QUANTA = 90;
export const MATCH_REWARD_PARTICIPATION_QUANTA = 45;

export const COALITION_DISPLAY_NAMES: Readonly<Record<CoalitionId, string>> = Object.freeze({
  harmonic_pact: 'HARMONIC PACT',
  iron_concord: 'IRON CONCORD',
});

export const COALITION_ACCENT_CSS: Readonly<Record<CoalitionId, string>> = Object.freeze({
  harmonic_pact: '#2ee6ff',
  iron_concord: '#ff6e40',
});

export const SOVEREIGN_CORE_FACTION: Readonly<Record<SovereignCoreId, FactionId>> = Object.freeze({
  halo_sovereign: 'weavers',
  crater_sovereign: 'archivists',
  citadel_sovereign: 'architects',
  crucible_sovereign: 'reclaimers',
});

export const ALL_SOVEREIGN_CITADEL_CORE_IDS: readonly SovereignCoreId[] = Object.freeze([
  'halo_sovereign',
  'crater_sovereign',
  'citadel_sovereign',
  'crucible_sovereign',
]);

// ---- Canonical Diplomacy, Unlock & Coalition AI Backfill Helpers ----

export interface CombatantIdentity {
  readonly pilotId: number;
  readonly isAi: boolean;
  readonly factionId: FactionId;
}

/**
 * Single canonical faction hostility predicate across all 3 host-selectable diplomacy rules:
 * - `coalition_pvp`: opposing 2v2 coalitions are hostile; allies protected.
 * - `coop_alliance`: opposing 2v2 coalitions are hostile; human/allied co-op forces protected.
 * - `free_for_all`: all 4 factions fight independently (every other faction is hostile).
 */
export function areFactionsHostileUnderRule(
  a: FactionId,
  b: FactionId,
  combatRule: CombatRuleId,
): boolean {
  if (a === b) return false;
  if (combatRule === 'free_for_all') return true;
  return isCoalitionEnemy(a, b);
}

/**
 * Single canonical PvP / AI pilot friendly-fire gate enforced across player weapons,
 * `AiPilotSystem`, and host hit authority.
 */
export function canPilotDamagePilot(
  attacker: CombatantIdentity,
  target: CombatantIdentity,
  combatRule: CombatRuleId,
): boolean {
  if (attacker.pilotId === target.pilotId) return false;
  if (combatRule === 'coop_alliance') {
    if (!attacker.isAi && !target.isAi) return false;
    return isCoalitionEnemy(attacker.factionId, target.factionId);
  }
  return areFactionsHostileUnderRule(attacker.factionId, target.factionId, combatRule);
}

/** Returns factions protected from friendly fire for NPCs & destructibles under the active rule. */
export function getProtectedFactionsForRule(
  allegiance: FactionId,
  combatRule: CombatRuleId,
): readonly FactionId[] {
  if (combatRule === 'free_for_all') {
    return [allegiance];
  }
  return getProtectedFactionsForAllegiance(allegiance);
}

/** Returns unlocked vehicle forms earned via `fast_match` War-Progress points. */
export function computeFastMatchUnlockedForms(warProgress: number): PlayerFormId[] {
  const safe = Number.isFinite(warProgress) ? Math.max(0, warProgress) : 0;
  const unlocked: PlayerFormId[] = ['cycle'];
  if (safe >= FAST_MATCH_UNLOCK_THRESHOLDS.hover_prism) unlocked.push('hover_prism');
  if (safe >= FAST_MATCH_UNLOCK_THRESHOLDS.delta_wing) unlocked.push('delta_wing');
  if (safe >= FAST_MATCH_UNLOCK_THRESHOLDS.siege_monolith) unlocked.push('siege_monolith');
  return unlocked;
}

/** Single canonical form-unlock predicate respecting `all_unlocked`, `fast_match`, and `keep_save`. */
export function isFormUnlockedUnderRule(
  formId: PlayerFormId,
  unlockRule: UnlockRuleId,
  warProgress: number,
  soloStoreUnlocked: boolean,
): boolean {
  if (formId === 'cycle') return true;
  if (unlockRule === 'all_unlocked') return true;
  if (unlockRule === 'fast_match') {
    return warProgress >= FAST_MATCH_UNLOCK_THRESHOLDS[formId];
  }
  return soloStoreUnlocked;
}

export interface FastMatchNextUnlockInfo {
  readonly nextFormId: PlayerFormId | null;
  readonly currentProgress: number;
  readonly targetProgress: number;
  readonly fraction: number;
}

export function getNextFastMatchUnlockTier(warProgress: number): FastMatchNextUnlockInfo {
  const cur = Math.max(0, Math.floor(warProgress));
  const order: readonly PlayerFormId[] = ['hover_prism', 'delta_wing', 'siege_monolith'];
  for (const formId of order) {
    const threshold = FAST_MATCH_UNLOCK_THRESHOLDS[formId];
    if (cur < threshold) {
      return {
        nextFormId: formId,
        currentProgress: cur,
        targetProgress: threshold,
        fraction: Math.max(0, Math.min(1, cur / threshold)),
      };
    }
  }
  return {
    nextFormId: null,
    currentProgress: cur,
    targetProgress: FAST_MATCH_UNLOCK_THRESHOLDS.siege_monolith,
    fraction: 1,
  };
}

export interface CoalitionAiCommanderSpec {
  readonly pilotId: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly preferredFormId: PlayerFormId;
}

const CALLSIGNS_BY_FACTION: Readonly<
  Record<FactionId, ReadonlyArray<{ readonly name: string; readonly form: PlayerFormId }>>
> = Object.freeze({
  weavers: [
    { name: 'AI-VEX', form: 'cycle' },
    { name: 'AI-KAI', form: 'delta_wing' },
    { name: 'AI-LYRA', form: 'hover_prism' },
  ],
  architects: [
    { name: 'AI-KORA', form: 'hover_prism' },
    { name: 'AI-RIFT', form: 'delta_wing' },
    { name: 'AI-AXIS', form: 'siege_monolith' },
  ],
  reclaimers: [
    { name: 'AI-NUL', form: 'siege_monolith' },
    { name: 'AI-CRAG', form: 'cycle' },
    { name: 'AI-SLAG', form: 'hover_prism' },
  ],
  archivists: [
    { name: 'AI-SOL', form: 'delta_wing' },
    { name: 'AI-VERA', form: 'hover_prism' },
    { name: 'AI-ORIN', form: 'siege_monolith' },
  ],
});

/**
 * Deterministic balanced AI commander planner across all 4 `AiBackfillMode` options
 * with 100% AI-replaceable player slots:
 * - `humans_only`: `0` AI pilots
 * - `skirmish`: 4 AI commanders in solo (`1` per faction), or dynamically fills up to `4` total
 *   combatants balanced across both coalitions when `2+` humans are present (vacated slots refill on disconnect)
 * - `full_war`: `6` AI commanders in solo (`3` HP / `3` IC), or fills up to `8` total combatants (`4v4`)
 *   capped at `MAX_AI_PILOTS` when `2+` humans are present
 * - `auto_balance`: fills missing factions evenly across BOTH coalitions (guaranteed
 *   balanced 2v2 coalition representation across all 4 factions; in `coop_alliance`,
 *   reinforces the opposing coalition with boosted enemy commanders).
 */
export function resolveCoalitionAiBackfillPlan(
  aiBackfill: AiBackfillMode,
  humanFactions: ReadonlyArray<FactionId>,
  combatRule: CombatRuleId = 'coalition_pvp',
): CoalitionAiCommanderSpec[] {
  if (aiBackfill === 'humans_only') {
    return [];
  }

  let plannedFactions: FactionId[] = [];
  const humanCounts: Record<FactionId, number> = {
    weavers: 0,
    architects: 0,
    reclaimers: 0,
    archivists: 0,
  };
  for (const f of humanFactions) {
    humanCounts[f]++;
  }

  const fillBalancedSlots = (targetAiCount: number): void => {
    const aiCounts: Record<FactionId, number> = {
      weavers: 0,
      architects: 0,
      reclaimers: 0,
      archivists: 0,
    };
    const countTotal = (f: FactionId): number => humanCounts[f] + aiCounts[f];
    const totalHp = (): number => countTotal('weavers') + countTotal('archivists');
    const totalIc = (): number => countTotal('architects') + countTotal('reclaimers');

    const cappedTarget = Math.max(0, Math.min(MAX_AI_PILOTS, targetAiCount));
    for (let i = 0; i < cappedTarget; i++) {
      let pick: FactionId;
      if (totalHp() <= totalIc()) {
        pick = countTotal('weavers') <= countTotal('archivists') ? 'weavers' : 'archivists';
      } else {
        pick = countTotal('architects') <= countTotal('reclaimers') ? 'architects' : 'reclaimers';
      }
      plannedFactions.push(pick);
      aiCounts[pick]++;
    }
  };

  if (aiBackfill === 'skirmish') {
    if (humanFactions.length <= 1) {
      plannedFactions = ['weavers', 'architects', 'reclaimers', 'archivists'];
    } else {
      fillBalancedSlots(Math.max(0, 4 - humanFactions.length));
    }
  } else if (aiBackfill === 'full_war') {
    if (humanFactions.length <= 1) {
      // 3 Harmonic Pact (WVR, ARV, WVR) vs 3 Iron Concord (ARC, REC, REC)
      plannedFactions = ['weavers', 'architects', 'reclaimers', 'archivists', 'weavers', 'reclaimers'];
    } else {
      fillBalancedSlots(Math.min(MAX_AI_PILOTS, Math.max(0, 8 - humanFactions.length)));
    }
  } else {
    // auto_balance:
    if (combatRule === 'coop_alliance') {
      const coopCoalition: CoalitionId =
        humanFactions.length > 0
          ? FACTION_IDENTITIES[humanFactions[0]!].coalitionId
          : 'harmonic_pact';
      const allyPair: readonly [FactionId, FactionId] =
        coopCoalition === 'harmonic_pact' ? ['weavers', 'archivists'] : ['architects', 'reclaimers'];
      const enemyPair: readonly [FactionId, FactionId] =
        coopCoalition === 'harmonic_pact' ? ['architects', 'reclaimers'] : ['weavers', 'archivists'];

      // Ensure at least 1 allied AI for any missing allied faction + 4 boosted enemy commanders!
      const missingAllies = allyPair.filter((f) => humanCounts[f] === 0);
      plannedFactions.push(...missingAllies.slice(0, 2));
      const enemySlots = Math.min(MAX_AI_PILOTS - plannedFactions.length, Math.max(4, humanFactions.length + 2));
      for (let i = 0; i < enemySlots; i++) {
        plannedFactions.push(enemyPair[i % 2]!);
      }
    } else {
      // Fill every missing faction first so all 4 factions are represented
      const order: readonly FactionId[] = ['weavers', 'architects', 'reclaimers', 'archivists'];
      const aiCounts: Record<FactionId, number> = {
        weavers: 0,
        architects: 0,
        reclaimers: 0,
        archivists: 0,
      };
      for (const f of order) {
        if (humanCounts[f] === 0 && plannedFactions.length < MAX_AI_PILOTS) {
          plannedFactions.push(f);
          aiCounts[f]++;
        }
      }

      // Balance Harmonic Pact vs Iron Concord total roster counts evenly
      const totalHp = () =>
        humanCounts.weavers + humanCounts.archivists + aiCounts.weavers + aiCounts.archivists;
      const totalIc = () =>
        humanCounts.architects + humanCounts.reclaimers + aiCounts.architects + aiCounts.reclaimers;

      while (plannedFactions.length < MAX_AI_PILOTS && totalHp() !== totalIc()) {
        if (totalHp() < totalIc()) {
          const pick: FactionId =
            humanCounts.weavers + aiCounts.weavers <= humanCounts.archivists + aiCounts.archivists
              ? 'weavers'
              : 'archivists';
          plannedFactions.push(pick);
          aiCounts[pick]++;
        } else {
          const pick: FactionId =
            humanCounts.architects + aiCounts.architects <=
            humanCounts.reclaimers + aiCounts.reclaimers
              ? 'architects'
              : 'reclaimers';
          plannedFactions.push(pick);
          aiCounts[pick]++;
        }
      }
    }
  }

  const usedPerFaction: Record<FactionId, number> = {
    weavers: 0,
    architects: 0,
    reclaimers: 0,
    archivists: 0,
  };

  return plannedFactions.slice(0, MAX_AI_PILOTS).map((factionId, idx) => {
    const bucket = CALLSIGNS_BY_FACTION[factionId];
    const slotIdx = usedPerFaction[factionId]++;
    const entry = bucket[slotIdx % bucket.length]!;
    return {
      pilotId: AI_PILOT_ID_BASE + idx,
      name: entry.name,
      factionId,
      preferredFormId: entry.form,
    };
  });
}

// ---- Max-Min Furthest-Safe Competitive Arena Respawn ----

export interface ArenaRespawnPoint {
  readonly x: number;
  readonly z: number;
  readonly weight?: number;
}

export interface ArenaRespawnCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly minEnemyDist: number;
}

export interface ResolveFurthestSafeArenaSpawnParams {
  readonly arenaHalfExtent: number;
  readonly seed: number;
  readonly enemies: ReadonlyArray<ArenaRespawnPoint>;
  readonly avoidPoints?: ReadonlyArray<ArenaRespawnPoint>;
  readonly sampleGroundY?: (x: number, z: number) => number;
  readonly isPointSafe?: (x: number, z: number) => boolean;
  /** Active mountain tunnels to explicitly exclude from spawn points so pilots never spawn inside a bore. */
  readonly tunnels?: ReadonlyArray<MountainTunnelSpec>;
  readonly sampleCount?: number;
  readonly margin?: number;
}

/**
 * Deterministic Max-Min Furthest-Safe Respawn solver for competitive arenas (`CTF` & `Tournament`).
 * Samples `24–32` interior grounded points well inside `±(arenaHalfExtent - margin)` (default `36m`),
 * rejects chasms, mountain tunnel bores, and obstructed/unsafe points, and returns the candidate
 * maximizing the **minimum distance** (`argmax min dist`) to every active opposing pilot (with
 * tie-break away from `avoidPoints`).
 */
export function resolveFurthestSafeArenaSpawn(
  params: ResolveFurthestSafeArenaSpawnParams,
): ArenaRespawnCandidate {
  const safeHalf = Math.max(80, Math.min(GRID_PERIMETER_BARRIER_EXTENT, params.arenaHalfExtent));
  const margin = Math.max(16, Math.min(safeHalf * 0.35, params.margin ?? 36));
  const usable = Math.max(24, safeHalf - margin);
  const count = Math.max(24, Math.min(32, Math.floor(params.sampleCount ?? 28)));
  const goldenAngle = 2.399963229728653;
  const tunnels = params.tunnels;

  const sampleY = (x: number, z: number): number => {
    if (params.sampleGroundY) {
      const h = params.sampleGroundY(x, z);
      if (Number.isFinite(h)) return h;
    }
    return evalBaseTerrainHeight(x, z, params.seed);
  };

  const isInsideAnyTunnel = (x: number, gy: number, z: number): boolean => {
    if (!tunnels || tunnels.length === 0) return false;
    return (
      isPointInsideTunnelBore(x, gy + 1.0, z, tunnels, params.seed) !== null ||
      isPointInMountainTunnel(x, z, tunnels, params.seed, 6)
    );
  };

  let best: ArenaRespawnCandidate | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < count; i++) {
    const frac = (i + 0.5) / count;
    const ringRadius = usable * (0.34 + 0.64 * Math.sqrt(frac));
    const angle = i * goldenAngle + ((params.seed & 0xff) * 0.017);
    const cx = Math.max(-usable, Math.min(usable, Math.cos(angle) * ringRadius));
    const cz = Math.max(-usable, Math.min(usable, Math.sin(angle) * ringRadius));

    if (isChasmAt(cx, cz, params.seed)) continue;
    const gy = sampleY(cx, cz);
    if (isInsideAnyTunnel(cx, gy, cz)) continue;
    if (params.isPointSafe && !params.isPointSafe(cx, cz)) continue;

    let minEnemyDist = Infinity;
    for (let e = 0; e < params.enemies.length; e++) {
      const enemy = params.enemies[e]!;
      const d = Math.hypot(cx - enemy.x, cz - enemy.z);
      if (d < minEnemyDist) minEnemyDist = d;
    }
    if (!Number.isFinite(minEnemyDist)) {
      minEnemyDist = usable;
    }

    // Soft penalty for spawning right on top of enemy flag stand / neutral wardens
    let avoidPenalty = 0;
    if (params.avoidPoints && params.avoidPoints.length > 0) {
      for (let a = 0; a < params.avoidPoints.length; a++) {
        const av = params.avoidPoints[a]!;
        const d = Math.hypot(cx - av.x, cz - av.z);
        const w = av.weight ?? 1.0;
        if (d < 85) {
          avoidPenalty += (85 - d) * 0.45 * w;
        }
      }
    }

    const score = minEnemyDist - avoidPenalty;
    if (score > bestScore) {
      bestScore = score;
      // Face cleanly inward toward arena center (0, 0) using Glow yaw convention (-sin(yaw), -cos(yaw))
      const yaw = Math.atan2(cx, cz);
      best = {
        x: Math.round(cx * 100) / 100,
        y: gy + 0.6,
        z: Math.round(cz * 100) / 100,
        yaw,
        minEnemyDist,
      };
    }
  }

  if (best) return best;

  // Deterministic open-air fallback inside arena bounds (still skipping chasms & tunnel bores)
  for (let step = 0; step < 12; step++) {
    const ang = step * (Math.PI / 6);
    const fx = Math.cos(ang) * usable * 0.5;
    const fz = Math.sin(ang) * usable * 0.5;
    if (isChasmAt(fx, fz, params.seed)) continue;
    const fgy = sampleY(fx, fz);
    if (isInsideAnyTunnel(fx, fgy, fz)) continue;
    return {
      x: Math.round(fx * 100) / 100,
      y: fgy + 0.6,
      z: Math.round(fz * 100) / 100,
      yaw: Math.atan2(fx, fz),
      minEnemyDist: usable * 0.5,
    };
  }
  const gy = sampleY(0, usable * 0.5);
  return {
    x: 0,
    y: gy + 0.6,
    z: usable * 0.5,
    yaw: 0,
    minEnemyDist: usable * 0.5,
  };
}

// ---- Match Quanta Reward Helper ----

export interface MatchQuantaReward {
  readonly quanta: number;
  readonly label: string;
}

export function computeMatchQuantaReward(
  placement: number,
  completed: boolean,
): MatchQuantaReward {
  if (!completed) {
    return { quanta: 0, label: 'MATCH INCOMPLETE · +0 Q' };
  }
  const rank = Number.isFinite(placement) ? Math.floor(placement) : 3;
  if (rank === 1) {
    return { quanta: MATCH_REWARD_FIRST_QUANTA, label: 'COALITION VICTORY · +180 Q' };
  }
  if (rank === 2) {
    return { quanta: MATCH_REWARD_SECOND_QUANTA, label: 'FRONTLINE STAND · +90 Q' };
  }
  return { quanta: MATCH_REWARD_PARTICIPATION_QUANTA, label: 'CAMPAIGN COMPLETE · +45 Q' };
}

// ---- Match Runtime Input / Output Contracts ----

export interface MatchPilotInput {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly speed: number;
  readonly formId: PlayerFormId;
  readonly factionId?: FactionId | null;
  readonly alive?: boolean;
}

export interface SovereignCoreStatusInput {
  readonly coreId: SovereignCoreId;
  readonly liberated: boolean;
}

export interface MatchStartContext {
  readonly liberatedCoreIds?: ReadonlyArray<SovereignCoreId>;
  readonly sampleGroundY?: (x: number, z: number) => number;
  readonly tunnels?: ReadonlyArray<MountainTunnelSpec>;
  readonly initialPilots?: ReadonlyArray<{
    readonly pilotId: number;
    readonly name: string;
    readonly isAi: boolean;
    readonly factionId: FactionId;
  }>;
}

export interface MatchUpdateContext {
  readonly pilots: ReadonlyArray<MatchPilotInput>;
  readonly relayGates?: ReadonlyArray<RelayGateSnapshot>;
  readonly sovereignCores?: ReadonlyArray<SovereignCoreStatusInput>;
  readonly sampleGroundY?: (x: number, z: number) => number;
}

export interface PilotHitInput {
  readonly targetPilotId: number;
  readonly attackerPilotId: number;
  readonly attackerIsAi?: boolean;
  readonly targetIsAi?: boolean;
  readonly attackerFactionId?: FactionId;
  readonly targetFactionId?: FactionId;
  readonly weapon: PilotHitWeaponKind;
  readonly damage: number;
  readonly bankShot?: boolean;
  readonly targetFormId?: PlayerFormId;
  readonly dir?: readonly [number, number, number];
}

export interface PilotHitResult {
  readonly handled: boolean;
  readonly allowed: boolean;
  readonly friendlyFireBlocked: boolean;
  readonly damageApplied: number;
}

export interface BorderCheckpointCaptureEvent {
  readonly checkpointId: string;
  readonly previousOwnerFactionId: FactionId;
  readonly newOwnerFactionId: FactionId;
  readonly newOwnerCoalitionId: CoalitionId;
  readonly capturerPilotIds: number[];
  readonly x: number;
  readonly z: number;
}

export interface NexusSurgeEvent {
  readonly kind: 'started' | 'captured' | 'expired';
  readonly surgeNumber: number;
  readonly winnerFactionId: FactionId | null;
  readonly winnerCoalitionId: CoalitionId | null;
  readonly capturerPilotIds: number[];
}

export interface CtfFlagEvent {
  readonly kind: 'picked_up' | 'dropped' | 'captured';
  readonly flagTeam: CoalitionId;
  readonly actorPilotId: number;
  readonly actorName: string;
  readonly actorCoalition: CoalitionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TournamentEliminationEvent {
  readonly pilotId: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly remainingAlive: number;
}

export interface MatchTickResult {
  readonly checkpointsCaptured: BorderCheckpointCaptureEvent[];
  readonly nexusSurgeEvent: NexusSurgeEvent | null;
  readonly ctfEvents: CtfFlagEvent[];
  readonly eliminations: TournamentEliminationEvent[];
  readonly victoryTriggered: boolean;
  readonly passiveTickAwarded: boolean;
}

// ---- Mutable Internal State Helpers ----

interface MutableBorderCheckpoint {
  readonly id: string;
  readonly homeFactionId: FactionId;
  ownerFactionId: FactionId;
  ownerCoalitionId: CoalitionId;
  readonly x: number;
  readonly z: number;
  readonly axis: 'x' | 'z';
  captureProgress: number;
  capturingFactionId: FactionId | null;
  contested: boolean;
}

interface MutableSovereignCitadel {
  readonly coreId: SovereignCoreId;
  readonly factionId: FactionId;
  readonly coalitionId: CoalitionId;
  standing: boolean;
}

interface MutablePilotStat {
  pilotId: number;
  name: string;
  isAi: boolean;
  factionId: FactionId;
  score: number;
  kills: number;
  deaths: number;
  captures: number;
  warProgress: number;
  lives: number;
  eliminated: boolean;
  killStreak: number;
  wardenBountyRemainingSec: number;
  wardenBountyReason: 'rampage' | 'provoked' | null;
}

interface MutableCtfFlag {
  readonly team: CoalitionId;
  status: 'home' | 'carried' | 'dropped';
  readonly standX: number;
  readonly standY: number;
  readonly standZ: number;
  x: number;
  y: number;
  z: number;
  carrierPilotId: number | null;
  carrierName: string | null;
}

function emptyFactionRecord(): Record<FactionId, number> {
  return {
    architects: 0,
    reclaimers: 0,
    weavers: 0,
    archivists: 0,
  };
}

function emptyCoalitionRecord(): Record<CoalitionId, number> {
  return {
    harmonic_pact: 0,
    iron_concord: 0,
  };
}

function cloneFactionRecord(src: Readonly<Record<FactionId, number>>): Record<FactionId, number> {
  return {
    architects: src.architects,
    reclaimers: src.reclaimers,
    weavers: src.weavers,
    archivists: src.archivists,
  };
}

function cloneCoalitionRecord(
  src: Readonly<Record<CoalitionId, number>>,
): Record<CoalitionId, number> {
  return {
    harmonic_pact: src.harmonic_pact,
    iron_concord: src.iron_concord,
  };
}

function createInitialCheckpoints(): MutableBorderCheckpoint[] {
  return getBorderCheckpoints().map((cp) => ({
    id: cp.id,
    homeFactionId: cp.factionId,
    ownerFactionId: cp.factionId,
    ownerCoalitionId: FACTION_IDENTITIES[cp.factionId].coalitionId,
    x: cp.x,
    z: cp.z,
    axis: cp.axis,
    captureProgress: 0,
    capturingFactionId: null,
    contested: false,
  }));
}

function createInitialCitadels(
  liberatedCoreIds?: ReadonlyArray<SovereignCoreId>,
): MutableSovereignCitadel[] {
  const liberatedSet = new Set(liberatedCoreIds ?? []);
  return ALL_SOVEREIGN_CITADEL_CORE_IDS.map((coreId) => {
    const factionId = SOVEREIGN_CORE_FACTION[coreId];
    return {
      coreId,
      factionId,
      coalitionId: FACTION_IDENTITIES[factionId].coalitionId,
      standing: !liberatedSet.has(coreId),
    };
  });
}

function createInitialNexusSurge(campaignStyle: MatchModeId): NexusSurgeState {
  return {
    active: false,
    surgeNumber: 0,
    timeToNextSec: campaignStyle === 'citadel_assault' ? NEXUS_SURGE_FIRST_AT_SEC : 0,
    remainingSec: 0,
    x: 0,
    z: 0,
    radius: NEXUS_SURGE_RADIUS,
    captureProgress: 0,
    capturingFactionId: null,
    lastWinnerCoalition: null,
    lastWinnerFaction: null,
    contested: false,
  };
}

function resolveSafeStandCoords(
  baseX: number,
  baseZ: number,
  seed: number,
  sampleGroundY?: (x: number, z: number) => number,
  tunnels?: ReadonlyArray<MountainTunnelSpec>,
): { x: number; y: number; z: number } {
  const sampleAt = (x: number, z: number): number => {
    const sampled = sampleGroundY?.(x, z);
    return typeof sampled === 'number' && Number.isFinite(sampled)
      ? sampled
      : evalBaseTerrainHeight(x, z, seed);
  };
  const isBlocked = (x: number, z: number): boolean => {
    if (isChasmAt(x, z, seed)) return true;
    if (tunnels && tunnels.length > 0) {
      const gy = sampleAt(x, z);
      if (
        isPointInsideTunnelBore(x, gy + 1.0, z, tunnels, seed) !== null ||
        isPointInMountainTunnel(x, z, tunnels, seed, 8)
      ) {
        return true;
      }
    }
    return false;
  };

  let sx = baseX;
  let sz = baseZ;
  if (isBlocked(sx, sz)) {
    for (let offset = 24; offset <= 168; offset += 24) {
      if (!isBlocked(baseX, baseZ + offset)) {
        sz = baseZ + offset;
        break;
      }
      if (!isBlocked(baseX, baseZ - offset)) {
        sz = baseZ - offset;
        break;
      }
    }
  }
  const sy = sampleAt(sx, sz);
  return { x: sx, y: sy, z: sz };
}

function createInitialCtfFlags(
  arenaHalfExtent: number,
  seed: number,
  sampleGroundY?: (x: number, z: number) => number,
  tunnels?: ReadonlyArray<MountainTunnelSpec>,
): Record<CoalitionId, MutableCtfFlag> {
  const standDist = Math.round(arenaHalfExtent * CTF_STAND_EXTENT_FRACTION);
  const hpPos = resolveSafeStandCoords(-standDist, 0, seed, sampleGroundY, tunnels);
  const icPos = resolveSafeStandCoords(standDist, 0, seed, sampleGroundY, tunnels);
  return {
    harmonic_pact: {
      team: 'harmonic_pact',
      status: 'home',
      standX: hpPos.x,
      standY: hpPos.y,
      standZ: hpPos.z,
      x: hpPos.x,
      y: hpPos.y,
      z: hpPos.z,
      carrierPilotId: null,
      carrierName: null,
    },
    iron_concord: {
      team: 'iron_concord',
      status: 'home',
      standX: icPos.x,
      standY: icPos.y,
      standZ: icPos.z,
      x: icPos.x,
      y: icPos.y,
      z: icPos.z,
      carrierPilotId: null,
      carrierName: null,
    },
  };
}

function resolveArenaHalfExtentForRules(rules: CoalitionRoomRules): number {
  if (!isCompetitiveArenaMode(rules.campaignStyle)) {
    return GRID_PERIMETER_BARRIER_EXTENT;
  }
  return ARENA_HALF_EXTENT_BY_SIZE[rules.arenaSize ?? 'medium'] ?? 600;
}

function resolveTimeLimitForRules(rules: CoalitionRoomRules): number | null {
  if (rules.campaignStyle === 'citadel_assault') {
    return rules.durationSec ?? CITADEL_ASSAULT_DEFAULT_DURATION_SEC;
  }
  if (rules.campaignStyle === 'capture_the_flag') {
    return rules.durationSec ?? CTF_DEFAULT_DURATION_SEC;
  }
  if (rules.campaignStyle === 'stock_tournament') {
    return rules.durationSec ?? TOURNAMENT_DEFAULT_DURATION_SEC;
  }
  return null;
}

/**
 * Single Canonical Coalition War & Competitive Arena Engine driving both Solo Offline and GameHub rooms:
 * - **Campaign & Arena Modes**: `grid_war`, `citadel_assault`, `capture_the_flag`, `stock_tournament`.
 * - **Diplomacy**: `coalition_pvp`, `coop_alliance`, `free_for_all`.
 * - **Unlocks**: `all_unlocked`, `fast_match` (live War-Progress tiers), `keep_save`.
 * - **Competitive Systems**: Symmetrical CTF flags (opponents-only carry, `-40%` speed, `30m` AGL cap,
 *   no friendly put-back, drop on death, zero-deadlock scoring), Limited-Lives Tournament (`3/5/7` stocks,
 *   FFA & 2v2 Teams), shrunk arena extents (`600m / 1200m / 2400m`), `65m` AGL overhead ceiling, and
 *   Neutral Peacekeeper Warden Retaliation Bounties (`2+` kill rampage or direct provocation).
 */
export class MatchModeController {
  private readonly seed: number;
  private rules: CoalitionRoomRules = defaultCoalitionRoomRules('grid_war');
  private phase: MatchPhase = 'active';
  private matchSeq = 1;
  private campaignWave = 1;
  private elapsedSec = 0;
  private timeLimitSec: number | null = null;
  private winnerLabel: string | null = null;
  private winnerId: CoalitionId | FactionId | null = null;
  private victoryReason: VictoryReasonId | null = null;
  private dirty = true;

  private coalitionScores: Record<CoalitionId, number> = emptyCoalitionRecord();
  private factionScores: Record<FactionId, number> = emptyFactionRecord();
  private factionGates: Record<FactionId, number> = emptyFactionRecord();
  private checkpoints: MutableBorderCheckpoint[] = createInitialCheckpoints();
  private citadels: MutableSovereignCitadel[] = createInitialCitadels();
  private nexusSurge: NexusSurgeState = createInitialNexusSurge('grid_war');
  private nextSurgeAtSec = NEXUS_SURGE_FIRST_AT_SEC;
  private passiveTickAccumSec = 0;
  private checkpointRevision = 1;
  private readonly pilotStats = new Map<number, MutablePilotStat>();

  // Competitive Arena state (CTF + Stock Tournament)
  private arenaHalfExtent: number = GRID_PERIMETER_BARRIER_EXTENT;
  private overheadCeilingAgl: number | null = null;
  private ctfCaptures: Record<CoalitionId, number> = emptyCoalitionRecord();
  private ctfFlags: Record<CoalitionId, MutableCtfFlag> | null = null;
  private lastGroundSampler?: (x: number, z: number) => number;

  constructor(
    seed = 1337,
    initialConfig?: MatchModeConfig,
    startContext?: MatchStartContext,
  ) {
    this.seed = seed;
    this.startMode(initialConfig ?? { mode: 'grid_war' }, startContext);
  }

  getMode(): MatchModeId {
    return this.rules.campaignStyle;
  }

  getRules(): CoalitionRoomRules {
    return cloneCoalitionRoomRules(this.rules);
  }

  getPhase(): MatchPhase {
    return this.phase;
  }

  getMatchSeq(): number {
    return this.matchSeq;
  }

  getCampaignWave(): number {
    return this.campaignWave;
  }

  getElapsedSec(): number {
    return this.elapsedSec;
  }

  getArenaHalfExtent(): number {
    return this.arenaHalfExtent;
  }

  getOverheadCeilingAgl(): number | null {
    return this.overheadCeilingAgl;
  }

  getCheckpointRevision(): number {
    return this.checkpointRevision;
  }

  getCheckpoints(): readonly BorderCheckpointState[] {
    return this.checkpoints;
  }

  getPilotWarProgress(pilotId: number): number {
    return this.pilotStats.get(pilotId)?.warProgress ?? 0;
  }

  /** Returns `true` when `pilotId` is currently carrying an opposing team's CTF flag. */
  isPilotCarryingFlag(pilotId: number): boolean {
    return this.getCarriedFlagTeam(pilotId) !== null;
  }

  /** Returns the owning coalition of the flag carried by `pilotId`, or `null`. */
  getCarriedFlagTeam(pilotId: number): CoalitionId | null {
    if (!this.ctfFlags || this.rules.campaignStyle !== 'capture_the_flag') return null;
    if (this.ctfFlags.harmonic_pact.status === 'carried' && this.ctfFlags.harmonic_pact.carrierPilotId === pilotId) {
      return 'harmonic_pact';
    }
    if (this.ctfFlags.iron_concord.status === 'carried' && this.ctfFlags.iron_concord.carrierPilotId === pilotId) {
      return 'iron_concord';
    }
    return null;
  }

  getCtfState(): CtfMatchState | null {
    if (!this.ctfFlags || this.rules.campaignStyle !== 'capture_the_flag') return null;
    return {
      scoreLimit: this.rules.scoreLimit ?? 3,
      captures: cloneCoalitionRecord(this.ctfCaptures),
      flags: {
        harmonic_pact: { ...this.ctfFlags.harmonic_pact },
        iron_concord: { ...this.ctfFlags.iron_concord },
      },
    };
  }

  /** Returns `true` when `pilotId` has hit `0` lives in `stock_tournament`. */
  isPilotEliminated(pilotId: number): boolean {
    if (this.rules.campaignStyle !== 'stock_tournament') return false;
    return Boolean(this.pilotStats.get(pilotId)?.eliminated);
  }

  getPilotRemainingLives(pilotId: number): number | null {
    if (this.rules.campaignStyle !== 'stock_tournament') return null;
    const st = this.pilotStats.get(pilotId);
    return st ? st.lives : (this.rules.stockLives ?? 5);
  }

  getTournamentState(): TournamentMatchState | null {
    if (this.rules.campaignStyle !== 'stock_tournament') return null;
    const stockLives = this.rules.stockLives ?? 5;
    const stocks: TournamentPilotStockState[] = Array.from(this.pilotStats.values())
      .map((s) => ({
        pilotId: s.pilotId,
        name: s.name,
        isAi: s.isAi,
        factionId: s.factionId,
        coalitionId: FACTION_IDENTITIES[s.factionId].coalitionId,
        lives: s.lives,
        maxLives: stockLives,
        eliminated: s.eliminated,
        kills: s.kills,
        deaths: s.deaths,
      }))
      .sort((a, b) => {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        if (b.lives !== a.lives) return b.lives - a.lives;
        if (b.kills !== a.kills) return b.kills - a.kills;
        return a.pilotId - b.pilotId;
      });
    const alivePilots = stocks.filter((s) => !s.eliminated).length;
    return {
      stockLives,
      alivePilots,
      totalPilots: stocks.length,
      stocks,
    };
  }

  /** Returns all currently active Neutral Peacekeeper Warden Retaliation Bounties. */
  getActiveWardenBounties(): WardenBountyEntry[] {
    const out: WardenBountyEntry[] = [];
    for (const st of this.pilotStats.values()) {
      if (st.wardenBountyRemainingSec > 0 && st.wardenBountyReason && !st.eliminated) {
        out.push({
          pilotId: st.pilotId,
          name: st.name,
          reason: st.wardenBountyReason,
          killStreak: st.killStreak,
          remainingSec: Math.round(st.wardenBountyRemainingSec * 10) / 10,
        });
      }
    }
    out.sort((a, b) => b.remainingSec - a.remainingSec || a.pilotId - b.pilotId);
    return out;
  }

  /**
   * Updates host-selectable room rules cleanly. Changing `campaignStyle`, `arenaSize`, or
   * `stockLives` resets match state; toggling diplomacy, unlocks, AI backfill, or AI difficulty updates live!
   */
  updateRules(
    partial: Partial<CoalitionRoomRules>,
    options: { resetMatch?: boolean; context?: MatchStartContext } = {},
  ): MatchModeSnapshot {
    const nextStyle = partial.campaignStyle ?? this.rules.campaignStyle;
    const styleChanged = nextStyle !== this.rules.campaignStyle;
    const styleDefaults = defaultCoalitionRoomRules(nextStyle);
    const mergedFallback: CoalitionRoomRules = styleChanged
      ? {
          ...styleDefaults,
          aiBackfill: this.rules.aiBackfill,
          aiDifficulty: partial.aiDifficulty ?? this.rules.aiDifficulty ?? 'standard',
          unlockRule: partial.unlockRule ?? styleDefaults.unlockRule,
          combatRule: partial.combatRule ?? styleDefaults.combatRule,
          ...(isCompetitiveArenaMode(nextStyle)
            ? { arenaSize: partial.arenaSize ?? this.rules.arenaSize ?? 'medium' }
            : {}),
        }
      : this.rules;

    const sanitized = sanitizeCoalitionRoomRules(
      styleChanged
        ? { ...mergedFallback, ...partial, campaignStyle: nextStyle }
        : { ...this.rules, ...partial },
      mergedFallback,
    );

    const arenaChanged = sanitized.arenaSize !== this.rules.arenaSize;
    const livesChanged =
      sanitized.campaignStyle === 'stock_tournament' &&
      sanitized.stockLives !== this.rules.stockLives;

    if (styleChanged || arenaChanged || livesChanged || options.resetMatch) {
      return this.startMode(
        {
          mode: sanitized.campaignStyle,
          rules: sanitized,
          durationSec: sanitized.durationSec,
        },
        options.context,
      );
    }

    this.rules = sanitized;
    this.timeLimitSec = resolveTimeLimitForRules(sanitized);
    this.dirty = true;
    return this.exportSnapshot();
  }

  /** Starts a fresh match across any of the 4 modes with sanitized room rules. */
  startMode(config: MatchModeConfig, context: MatchStartContext = {}): MatchModeSnapshot {
    const defaults = defaultCoalitionRoomRules(config.mode);
    const mergedRules = sanitizeCoalitionRoomRules(
      {
        ...defaults,
        ...config.rules,
        campaignStyle: config.mode,
        ...(config.durationSec !== undefined ? { durationSec: config.durationSec } : {}),
      },
      defaults,
    );

    this.rules = mergedRules;
    this.phase = 'active';
    this.matchSeq++;
    this.elapsedSec = 0;
    this.winnerLabel = null;
    this.winnerId = null;
    this.victoryReason = null;

    this.timeLimitSec = resolveTimeLimitForRules(mergedRules);
    this.arenaHalfExtent = resolveArenaHalfExtentForRules(mergedRules);
    this.overheadCeilingAgl = isCompetitiveArenaMode(mergedRules.campaignStyle)
      ? COMPETITIVE_ARENA_CEILING_AGL
      : null;

    this.coalitionScores = emptyCoalitionRecord();
    this.factionScores = emptyFactionRecord();
    this.factionGates = emptyFactionRecord();
    this.checkpoints = createInitialCheckpoints();
    this.citadels = createInitialCitadels(context.liberatedCoreIds);
    this.nexusSurge = createInitialNexusSurge(mergedRules.campaignStyle);
    this.nextSurgeAtSec = NEXUS_SURGE_FIRST_AT_SEC;
    this.passiveTickAccumSec = 0;
    this.checkpointRevision++;
    this.pilotStats.clear();

    if (context.sampleGroundY) {
      this.lastGroundSampler = context.sampleGroundY;
    }

    this.ctfCaptures = emptyCoalitionRecord();
    this.ctfFlags =
      mergedRules.campaignStyle === 'capture_the_flag'
        ? createInitialCtfFlags(
            this.arenaHalfExtent,
            config.seed ?? this.seed,
            context.sampleGroundY ?? this.lastGroundSampler,
            context.tunnels,
          )
        : null;

    if (context.initialPilots && context.initialPilots.length > 0) {
      for (const ip of context.initialPilots) {
        this.ensurePilotStat(ip.pilotId, ip.name, ip.isAi, ip.factionId);
      }
    }

    this.dirty = true;
    return this.exportSnapshot();
  }

  /** Launches the next Coalition Campaign Wave (fresh checkpoints & citadels, preserving rules). */
  startNextWave(): MatchModeSnapshot {
    this.campaignWave++;
    return this.startMode({
      mode: this.rules.campaignStyle,
      rules: this.rules,
      durationSec: this.rules.durationSec,
    });
  }

  /** Overrides controlled live Relay Gate counts per faction (used by passive dominance tick). */
  setFactionGateCounts(counts: Readonly<Record<FactionId, number>>): void {
    this.factionGates = cloneFactionRecord(counts);
  }

  // ---- Scoring & Strategic Objective APIs ----

  recordGateSilenced(scoringFaction: FactionId, scorerPilotId?: number): number {
    this.addPilotContribution(scorerPilotId, scoringFaction, COALITION_GATE_SILENCED_PTS, FAST_MATCH_GATE_PROGRESS);
    return this.awardFactionDominance(scoringFaction, COALITION_GATE_SILENCED_PTS);
  }

  recordGrandPlanStage(faction: FactionId, pilotId?: number): number {
    this.addPilotContribution(pilotId, faction, COALITION_GRAND_PLAN_STAGE_PTS, 30);
    return this.awardFactionDominance(faction, COALITION_GRAND_PLAN_STAGE_PTS);
  }

  recordBuilderOvercharge(faction: FactionId, pilotId?: number): number {
    this.addPilotContribution(pilotId, faction, COALITION_BUILDER_OVERCHARGE_PTS, 20);
    return this.awardFactionDominance(faction, COALITION_BUILDER_OVERCHARGE_PTS);
  }

  recordStructureDestroyed(scoringFaction: FactionId, scorerPilotId?: number): number {
    this.addPilotContribution(
      scorerPilotId,
      scoringFaction,
      COALITION_STRUCTURE_DESTROYED_PTS,
      FAST_MATCH_STRUCTURE_PROGRESS,
    );
    return this.awardFactionDominance(scoringFaction, COALITION_STRUCTURE_DESTROYED_PTS);
  }

  recordCombatKill(
    scoringFaction: FactionId,
    killerPilotId?: number,
    assistPilotId?: number,
  ): number {
    if (killerPilotId !== undefined) {
      const st = this.ensurePilotStat(killerPilotId, `PILOT-${killerPilotId}`, false, scoringFaction);
      st.kills++;
      st.killStreak++;
      st.score += COALITION_COMBAT_KILL_PTS;
      st.warProgress += FAST_MATCH_KILL_PROGRESS;

      // Competitive Neutral Peacekeeper Warden anti-rampage lock (2+ consecutive kills without dying!)
      if (
        isCompetitiveArenaMode(this.rules.campaignStyle) &&
        st.killStreak >= WARDEN_RAMPAGE_KILL_THRESHOLD
      ) {
        st.wardenBountyRemainingSec = WARDEN_BOUNTY_COOLDOWN_SEC;
        st.wardenBountyReason = 'rampage';
        this.dirty = true;
      }
    }
    if (assistPilotId !== undefined && assistPilotId !== killerPilotId) {
      const ast = this.ensurePilotStat(assistPilotId, `PILOT-${assistPilotId}`, false, scoringFaction);
      ast.score += Math.round(COALITION_COMBAT_KILL_PTS * 0.5);
      ast.warProgress += FAST_MATCH_ASSIST_PROGRESS;
    }
    return this.awardFactionDominance(scoringFaction, COALITION_COMBAT_KILL_PTS);
  }

  /**
   * Triggers immediate Neutral Peacekeeper Warden retaliation against a pilot (human OR AI)
   * who fires directly at a Neutral Peacekeeper Warden in a competitive arena.
   */
  recordWardenProvocation(
    pilotId: number,
    opts: { name?: string; isAi?: boolean; factionId?: FactionId } = {},
  ): WardenBountyEntry | null {
    if (this.phase !== 'active') return null;
    const existing = this.pilotStats.get(pilotId);
    const st = this.ensurePilotStat(
      pilotId,
      opts.name ?? existing?.name ?? `PILOT-${pilotId}`,
      opts.isAi ?? existing?.isAi ?? false,
      opts.factionId ?? existing?.factionId ?? 'weavers',
    );
    st.wardenBountyRemainingSec = WARDEN_BOUNTY_COOLDOWN_SEC;
    if (st.wardenBountyReason !== 'rampage') {
      st.wardenBountyReason = 'provoked';
    }
    this.dirty = true;
    return {
      pilotId: st.pilotId,
      name: st.name,
      reason: st.wardenBountyReason,
      killStreak: st.killStreak,
      remainingSec: st.wardenBountyRemainingSec,
    };
  }

  /** Returns true when Neutral Peacekeeper Wardens currently hold an active retaliation bounty on `pilotId`. */
  hasActiveWardenBounty(pilotId: number): boolean {
    const st = this.pilotStats.get(pilotId);
    return Boolean(st && st.wardenBountyRemainingSec > 0 && st.wardenBountyReason !== null);
  }

  /**
   * Records a pilot's death across competitive modes:
   * - Clears victim's killStreak & Warden Bounty lock.
   * - In `capture_the_flag`: drops any carried enemy flag at the exact ground position.
   * - In `stock_tournament`: decrements lives, marks `eliminated` at `0` lives, and checks victory!
   */
  recordPilotDeath(
    victimPilotId: number,
    opts: {
      readonly position?: { readonly x: number; readonly y: number; readonly z: number };
      readonly name?: string;
      readonly isAi?: boolean;
      readonly factionId?: FactionId;
      readonly sampleGroundY?: (x: number, z: number) => number;
    } = {},
  ): {
    readonly droppedFlag: CtfFlagEvent | null;
    readonly elimination: TournamentEliminationEvent | null;
    readonly victoryTriggered: boolean;
  } {
    const existing = this.pilotStats.get(victimPilotId);
    const st = this.ensurePilotStat(
      victimPilotId,
      opts.name ?? existing?.name ?? `PILOT-${victimPilotId}`,
      opts.isAi ?? existing?.isAi ?? false,
      opts.factionId ?? existing?.factionId ?? 'weavers',
    );
    st.deaths++;
    st.killStreak = 0;
    st.wardenBountyRemainingSec = 0;
    st.wardenBountyReason = null;
    this.dirty = true;

    const droppedFlag = this.dropFlagHeldBy(victimPilotId, opts.position, opts.sampleGroundY);

    let elimination: TournamentEliminationEvent | null = null;
    let victoryTriggered = false;
    if (this.rules.campaignStyle === 'stock_tournament' && this.phase === 'active' && !st.eliminated) {
      st.lives = Math.max(0, st.lives - 1);
      if (st.lives <= 0) {
        st.eliminated = true;
        const aliveCount = Array.from(this.pilotStats.values()).filter((p) => !p.eliminated).length;
        elimination = {
          pilotId: st.pilotId,
          name: st.name,
          factionId: st.factionId,
          remainingAlive: aliveCount,
        };
        victoryTriggered = this.checkTournamentVictory();
      }
    }

    return { droppedFlag, elimination, victoryTriggered };
  }

  /** Drops any carried CTF flag cleanly when a human carrier disconnects mid-match. */
  handlePilotDisconnected(
    pilotId: number,
    lastPos?: { readonly x: number; readonly y: number; readonly z: number },
    sampleGroundY?: (x: number, z: number) => number,
  ): CtfFlagEvent | null {
    return this.dropFlagHeldBy(pilotId, lastPos, sampleGroundY);
  }

  /**
   * Marks a Sovereign Citadel shattered, awards coalition dominance + Fast-Match progress,
   * and triggers immediate Coalition Victory when both enemy Sovereign Citadels have fallen.
   */
  recordCitadelShattered(
    coreId: SovereignCoreId,
    attackerFaction: FactionId,
    attackerPilotId?: number,
  ): boolean {
    if (isCompetitiveArenaMode(this.rules.campaignStyle)) return false;
    const citadel = this.citadels.find((c) => c.coreId === coreId);
    if (!citadel || !citadel.standing) return false;

    citadel.standing = false;
    this.addPilotContribution(
      attackerPilotId,
      attackerFaction,
      COALITION_CITADEL_SHATTERED_PTS,
      FAST_MATCH_CITADEL_PROGRESS,
    );
    this.awardFactionDominance(attackerFaction, COALITION_CITADEL_SHATTERED_PTS);
    this.dirty = true;
    return this.checkCitadelVictory();
  }

  /** Synchronizes external `SovereignCoreSystem` liberation states into the war engine. */
  syncSovereignCores(cores: ReadonlyArray<SovereignCoreStatusInput>): boolean {
    if (isCompetitiveArenaMode(this.rules.campaignStyle)) return false;
    let changed = false;
    for (const input of cores) {
      const citadel = this.citadels.find((c) => c.coreId === input.coreId);
      if (!citadel) continue;
      const nextStanding = !input.liberated;
      if (citadel.standing !== nextStanding) {
        citadel.standing = nextStanding;
        changed = true;
      }
    }
    if (changed) {
      this.dirty = true;
      return this.checkCitadelVictory();
    }
    return false;
  }

  /**
   * Enforces canonical `combatRule` diplomacy on a pilot-vs-pilot hit:
   * - `coalition_pvp`: opposing coalitions take full lethal damage; coalition allies strictly blocked.
   * - `coop_alliance`: human-to-human & allied friendly fire strictly blocked; hostile AI takes full damage.
   * - `free_for_all`: all other pilots take full lethal damage (in `stock_tournament` FFA, even same-faction pilots!).
   */
  applyPilotHit(hit: PilotHitInput): PilotHitResult {
    if (hit.targetPilotId === hit.attackerPilotId) {
      return { handled: false, allowed: false, friendlyFireBlocked: false, damageApplied: 0 };
    }
    if (this.phase !== 'active') {
      return { handled: false, allowed: false, friendlyFireBlocked: false, damageApplied: 0 };
    }

    const attackerStat = this.pilotStats.get(hit.attackerPilotId);
    const targetStat = this.pilotStats.get(hit.targetPilotId);
    if (attackerStat?.eliminated || targetStat?.eliminated) {
      return { handled: true, allowed: false, friendlyFireBlocked: false, damageApplied: 0 };
    }

    const attackerFaction = hit.attackerFactionId ?? attackerStat?.factionId ?? 'weavers';
    const targetFaction = hit.targetFactionId ?? targetStat?.factionId ?? 'architects';

    // In Stock Tournament Free-For-All, EVERY other contender is a valid opponent regardless of vehicle faction
    const allowed =
      this.rules.campaignStyle === 'stock_tournament' && this.rules.combatRule === 'free_for_all'
        ? true
        : canPilotDamagePilot(
            {
              pilotId: hit.attackerPilotId,
              isAi: Boolean(hit.attackerIsAi ?? attackerStat?.isAi),
              factionId: attackerFaction,
            },
            {
              pilotId: hit.targetPilotId,
              isAi: Boolean(hit.targetIsAi ?? targetStat?.isAi),
              factionId: targetFaction,
            },
            this.rules.combatRule,
          );

    if (!allowed) {
      return {
        handled: true,
        allowed: false,
        friendlyFireBlocked: true,
        damageApplied: 0,
      };
    }

    const rawDmg = Math.max(0, Number.isFinite(hit.damage) ? hit.damage : 0);
    const mitigated = hit.targetFormId === 'siege_monolith' && !hit.bankShot ? rawDmg * 0.72 : rawDmg;
    return {
      handled: true,
      allowed: true,
      friendlyFireBlocked: false,
      damageApplied: Math.round(mitigated * 10) / 10,
    };
  }

  /**
   * Advances match timers, CTF flag pickup/delivery, Stock Tournament checks, Neutral Warden
   * Bounty cooldowns, open-world Border Checkpoints, Nexus Conduit Surges, and victory detection.
   */
  update(dt: number, ctx: MatchUpdateContext): MatchTickResult {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const checkpointsCaptured: BorderCheckpointCaptureEvent[] = [];
    const ctfEvents: CtfFlagEvent[] = [];
    const eliminations: TournamentEliminationEvent[] = [];
    let nexusSurgeEvent: NexusSurgeEvent | null = null;
    let victoryTriggered = false;
    let passiveTickAwarded = false;

    if (this.phase !== 'active') {
      return {
        checkpointsCaptured,
        nexusSurgeEvent,
        ctfEvents,
        eliminations,
        victoryTriggered,
        passiveTickAwarded,
      };
    }

    if (ctx.sampleGroundY) {
      this.lastGroundSampler = ctx.sampleGroundY;
    }

    this.elapsedSec += safeDt;

    // 1. Register / refresh pilot telemetry entries & tick Warden Bounty cooldowns
    for (const p of ctx.pilots) {
      if (!p.factionId) continue;
      const st = this.ensurePilotStat(p.pilotId, p.name, p.isAi, p.factionId);
      st.name = p.name;
      st.isAi = p.isAi;
      st.factionId = p.factionId;
    }

    for (const st of this.pilotStats.values()) {
      if (st.wardenBountyRemainingSec > 0) {
        st.wardenBountyRemainingSec = Math.max(0, st.wardenBountyRemainingSec - safeDt);
        if (st.wardenBountyRemainingSec === 0) {
          st.wardenBountyReason = null;
          st.killStreak = 0;
          this.dirty = true;
        }
      }
    }

    const competitive = isCompetitiveArenaMode(this.rules.campaignStyle);

    if (this.rules.campaignStyle === 'capture_the_flag') {
      // Competitive Capture the Flag tick
      const events = this.updateCaptureTheFlag(ctx.pilots, ctx.sampleGroundY);
      ctfEvents.push(...events);
      if ((this.phase as MatchPhase) === 'victory') {
        victoryTriggered = true;
      }
    } else if (this.rules.campaignStyle === 'stock_tournament') {
      if (this.checkTournamentVictory()) {
        victoryTriggered = true;
      }
    } else {
      // Open-world Grid War & Citadel Assault objectives
      if (ctx.relayGates) {
        const counts = emptyFactionRecord();
        for (const gate of ctx.relayGates) {
          if (gate.live) {
            counts[gate.factionId]++;
          }
        }
        this.factionGates = counts;
      }

      if (ctx.sovereignCores && ctx.sovereignCores.length > 0) {
        if (this.syncSovereignCores(ctx.sovereignCores)) {
          victoryTriggered = true;
        }
      }

      if (this.phase === 'active') {
        const captured = this.updateBorderCheckpoints(safeDt, ctx.pilots);
        checkpointsCaptured.push(...captured);
      }

      if (this.phase === 'active' && this.rules.campaignStyle === 'citadel_assault') {
        nexusSurgeEvent = this.updateNexusSurge(safeDt, ctx.pilots);
      }

      this.passiveTickAccumSec += safeDt;
      while (this.passiveTickAccumSec >= COALITION_PASSIVE_TICK_SEC && this.phase === 'active') {
        this.passiveTickAccumSec -= COALITION_PASSIVE_TICK_SEC;
        const cpByFaction = this.countCheckpointsByFaction();
        for (const factionId of ALL_FACTION_IDS) {
          const pts =
            cpByFaction[factionId] * COALITION_PASSIVE_CHECKPOINT_PTS +
            this.factionGates[factionId] * COALITION_PASSIVE_GATE_PTS;
          if (pts > 0) {
            this.awardFactionDominance(factionId, pts);
            passiveTickAwarded = true;
          }
        }
      }
    }

    // Timed match completion
    if (
      this.phase === 'active' &&
      this.timeLimitSec !== null &&
      this.elapsedSec >= this.timeLimitSec
    ) {
      if (this.rules.campaignStyle === 'capture_the_flag') {
        this.finishCtfByTimer();
      } else if (this.rules.campaignStyle === 'stock_tournament') {
        this.finishTournamentByTimer();
      } else if (!competitive) {
        this.finishByDominanceTimer();
      }
      victoryTriggered = true;
    }

    return {
      checkpointsCaptured,
      nexusSurgeEvent,
      ctfEvents,
      eliminations,
      victoryTriggered,
      passiveTickAwarded,
    };
  }

  /** Forces an active Nexus Conduit Surge immediately (useful for live staging & deterministic tests). */
  triggerNexusSurgeNow(): void {
    if (this.rules.campaignStyle !== 'citadel_assault' || this.phase !== 'active') return;
    this.nexusSurge = {
      ...this.nexusSurge,
      active: true,
      surgeNumber: Math.max(1, this.nexusSurge.surgeNumber + 1),
      timeToNextSec: 0,
      remainingSec: NEXUS_SURGE_DURATION_SEC,
      captureProgress: 0,
      capturingFactionId: null,
      contested: false,
    };
    this.nextSurgeAtSec = this.elapsedSec + NEXUS_SURGE_INTERVAL_SEC;
    this.dirty = true;
  }

  /** Exports a JSON-safe authoritative snapshot for GameHub `GlowWorldSnapshot.matchState`. */
  exportSnapshot(): MatchModeSnapshot {
    const cpByCoalition = this.countCheckpointsByCoalition();
    const cpByFaction = this.countCheckpointsByFaction();
    const citadelsByCoalition = this.countStandingCitadelsByCoalition();
    const sortedStats = Array.from(this.pilotStats.values())
      .map((s) => ({
        pilotId: s.pilotId,
        name: s.name,
        isAi: s.isAi,
        factionId: s.factionId,
        score: s.score,
        kills: s.kills,
        deaths: s.deaths,
        captures: s.captures,
        warProgress: s.warProgress,
        ...(this.rules.campaignStyle === 'stock_tournament'
          ? { lives: s.lives, eliminated: s.eliminated }
          : {}),
        ...(s.killStreak > 0 ? { killStreak: s.killStreak } : {}),
      }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.pilotId - b.pilotId));
    const mvp = sortedStats.length > 0 && sortedStats[0]!.score > 0 ? sortedStats[0]! : null;
    const ctf = this.getCtfState() ?? undefined;
    const tournament = this.getTournamentState() ?? undefined;
    const wardenBounties = this.getActiveWardenBounties();

    const war: CoalitionWarState = {
      rules: cloneCoalitionRoomRules(this.rules),
      campaignWave: this.campaignWave,
      assaultPhase: this.resolveAssaultPhase(),
      arenaHalfExtent: this.arenaHalfExtent,
      overheadCeilingAgl: this.overheadCeilingAgl,
      coalitionScores: cloneCoalitionRecord(this.coalitionScores),
      factionScores: cloneFactionRecord(this.factionScores),
      checkpoints: this.checkpoints.map((cp) => ({
        ...cp,
        captureProgress: Math.round(cp.captureProgress * 1000) / 1000,
      })),
      checkpointsHeldByCoalition: cpByCoalition,
      checkpointsHeldByFaction: cpByFaction,
      citadels: this.citadels.map((c) => ({ ...c })),
      citadelsStandingByCoalition: citadelsByCoalition,
      gatesControlledByFaction: cloneFactionRecord(this.factionGates),
      nexusSurge: {
        ...this.nexusSurge,
        timeToNextSec: Math.round(this.nexusSurge.timeToNextSec * 10) / 10,
        remainingSec: Math.round(this.nexusSurge.remainingSec * 10) / 10,
        captureProgress: Math.round(this.nexusSurge.captureProgress * 1000) / 1000,
      },
      ...(ctf ? { ctf } : {}),
      ...(tournament ? { tournament } : {}),
      ...(wardenBounties.length > 0 ? { wardenBounties } : {}),
      pilotStats: sortedStats,
      mvpPilotName: mvp ? mvp.name : null,
      mvpFactionId: mvp ? mvp.factionId : null,
      checkpointRevision: this.checkpointRevision,
    };

    return {
      mode: this.rules.campaignStyle,
      rules: cloneCoalitionRoomRules(this.rules),
      phase: this.phase,
      matchSeq: this.matchSeq,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      timeLimitSec: this.timeLimitSec,
      winnerLabel: this.winnerLabel,
      winnerId: this.winnerId,
      victoryReason: this.victoryReason,
      war,
    };
  }

  /** Hydrates guest controller state from an authoritative Host snapshot. */
  applySnapshot(snapshot: MatchModeSnapshot): void {
    this.rules = sanitizeCoalitionRoomRules(
      snapshot.rules ?? snapshot.war?.rules,
      defaultCoalitionRoomRules(snapshot.mode),
    );
    this.phase = snapshot.phase;
    this.matchSeq = snapshot.matchSeq;
    this.elapsedSec = snapshot.elapsedSec;
    this.timeLimitSec = snapshot.timeLimitSec;
    this.winnerLabel = snapshot.winnerLabel;
    this.winnerId = snapshot.winnerId;
    this.victoryReason = snapshot.victoryReason;
    this.arenaHalfExtent =
      snapshot.war?.arenaHalfExtent ?? resolveArenaHalfExtentForRules(this.rules);
    this.overheadCeilingAgl =
      snapshot.war?.overheadCeilingAgl !== undefined
        ? snapshot.war.overheadCeilingAgl
        : isCompetitiveArenaMode(this.rules.campaignStyle)
          ? COMPETITIVE_ARENA_CEILING_AGL
          : null;

    if (snapshot.war) {
      this.campaignWave = Math.max(1, Math.floor(snapshot.war.campaignWave || 1));
      this.coalitionScores = cloneCoalitionRecord(snapshot.war.coalitionScores);
      this.factionScores = cloneFactionRecord(snapshot.war.factionScores);
      this.factionGates = cloneFactionRecord(snapshot.war.gatesControlledByFaction);
      this.checkpoints = snapshot.war.checkpoints.map((cp) => ({ ...cp }));
      this.citadels = snapshot.war.citadels.map((c) => ({ ...c }));
      this.nexusSurge = { ...snapshot.war.nexusSurge };
      this.checkpointRevision = snapshot.war.checkpointRevision;

      if (snapshot.war.ctf) {
        this.ctfCaptures = cloneCoalitionRecord(snapshot.war.ctf.captures);
        this.ctfFlags = {
          harmonic_pact: { ...snapshot.war.ctf.flags.harmonic_pact },
          iron_concord: { ...snapshot.war.ctf.flags.iron_concord },
        };
      } else {
        this.ctfCaptures = emptyCoalitionRecord();
        this.ctfFlags = null;
      }

      const defaultLives = this.rules.stockLives ?? 5;
      const bountyByPilot = new Map<number, WardenBountyEntry>();
      for (const b of snapshot.war.wardenBounties ?? []) {
        bountyByPilot.set(b.pilotId, b);
      }

      this.pilotStats.clear();
      for (const s of snapshot.war.pilotStats) {
        const b = bountyByPilot.get(s.pilotId);
        this.pilotStats.set(s.pilotId, {
          pilotId: s.pilotId,
          name: s.name,
          isAi: s.isAi,
          factionId: s.factionId,
          score: s.score,
          kills: s.kills,
          deaths: s.deaths ?? 0,
          captures: s.captures,
          warProgress: s.warProgress,
          lives: s.lives ?? defaultLives,
          eliminated: Boolean(s.eliminated),
          killStreak: s.killStreak ?? b?.killStreak ?? 0,
          wardenBountyRemainingSec: b?.remainingSec ?? 0,
          wardenBountyReason: b?.reason ?? null,
        });
      }
    }

    this.dirty = false;
  }

  /** Consumes pending authoritative match delta for Host 10 Hz `GlowWorldDelta` batching. */
  consumeDirtyDelta(): MatchModeDelta | null {
    if (!this.dirty) return null;
    this.dirty = false;
    return {
      snapshot: this.exportSnapshot(),
    };
  }

  /** Applies an incoming `MatchModeDelta` on a guest peer. */
  applyDelta(delta: MatchModeDelta): void {
    this.applySnapshot(delta.snapshot);
  }

  // ---- Internal Competitive CTF & Tournament Helpers ----

  private dropFlagHeldBy(
    pilotId: number,
    position?: { readonly x: number; readonly y: number; readonly z: number },
    sampleGroundY?: (x: number, z: number) => number,
  ): CtfFlagEvent | null {
    if (!this.ctfFlags || this.rules.campaignStyle !== 'capture_the_flag') return null;
    const teams: readonly CoalitionId[] = ['harmonic_pact', 'iron_concord'];
    for (const team of teams) {
      const flag = this.ctfFlags[team];
      if (flag.status === 'carried' && flag.carrierPilotId === pilotId) {
        const dropX = position ? position.x : flag.x;
        const dropZ = position ? position.z : flag.z;
        const sampler = sampleGroundY ?? this.lastGroundSampler;
        const sampledY = sampler?.(dropX, dropZ);
        const dropY =
          typeof sampledY === 'number' && Number.isFinite(sampledY)
            ? sampledY
            : evalBaseTerrainHeight(dropX, dropZ, this.seed);
        const carrierName = flag.carrierName ?? `PILOT-${pilotId}`;
        const carrierCoalition: CoalitionId =
          team === 'harmonic_pact' ? 'iron_concord' : 'harmonic_pact';
        flag.status = 'dropped';
        flag.carrierPilotId = null;
        flag.carrierName = null;
        flag.x = dropX;
        flag.y = dropY;
        flag.z = dropZ;
        this.dirty = true;
        return {
          kind: 'dropped',
          flagTeam: team,
          actorPilotId: pilotId,
          actorName: carrierName,
          actorCoalition: carrierCoalition,
          x: dropX,
          y: dropY,
          z: dropZ,
        };
      }
    }
    return null;
  }

  private updateCaptureTheFlag(
    pilots: ReadonlyArray<MatchPilotInput>,
    sampleGroundY?: (x: number, z: number) => number,
  ): CtfFlagEvent[] {
    if (!this.ctfFlags) return [];
    const events: CtfFlagEvent[] = [];
    const pilotById = new Map<number, MatchPilotInput>();
    for (const p of pilots) {
      pilotById.set(p.pilotId, p);
    }

    const pickupRadiusSq = CTF_FLAG_PICKUP_RADIUS * CTF_FLAG_PICKUP_RADIUS;
    const captureRadiusSq = CTF_FLAG_CAPTURE_RADIUS * CTF_FLAG_CAPTURE_RADIUS;
    const scoreLimit = this.rules.scoreLimit ?? 3;
    const teams: readonly CoalitionId[] = ['harmonic_pact', 'iron_concord'];

    // 1. Update active carried flag positions & handle carrier missing/dead fallback
    for (const team of teams) {
      const flag = this.ctfFlags[team];
      if (flag.status !== 'carried' || flag.carrierPilotId === null) continue;
      const carrier = pilotById.get(flag.carrierPilotId);
      if (!carrier || carrier.alive === false) {
        const dropEv = this.dropFlagHeldBy(
          flag.carrierPilotId,
          carrier ? { x: carrier.x, y: carrier.y, z: carrier.z } : undefined,
          sampleGroundY,
        );
        if (dropEv) events.push(dropEv);
        continue;
      }
      flag.x = carrier.x;
      flag.y = carrier.y + 2.4;
      flag.z = carrier.z;
      flag.carrierName = carrier.name;
      this.dirty = true;

      // 2. Check delivery at carrier's OWN stand (zero deadlock: scores even if own flag is away!)
      if (!carrier.factionId) continue;
      const carrierCoalition = FACTION_IDENTITIES[carrier.factionId].coalitionId;
      if (carrierCoalition === team) continue;
      const ownStand = this.ctfFlags[carrierCoalition];
      const dx = carrier.x - ownStand.standX;
      const dz = carrier.z - ownStand.standZ;
      if (dx * dx + dz * dz <= captureRadiusSq) {
        this.ctfCaptures[carrierCoalition]++;
        this.addPilotContribution(
          carrier.pilotId,
          carrier.factionId,
          CTF_CAPTURE_POINTS,
          FAST_MATCH_NEXUS_SURGE_PROGRESS,
          true,
        );
        this.awardFactionDominance(carrier.factionId, CTF_CAPTURE_POINTS);

        // Reset captured enemy flag cleanly to its home stand
        flag.status = 'home';
        flag.carrierPilotId = null;
        flag.carrierName = null;
        flag.x = flag.standX;
        flag.y = flag.standY;
        flag.z = flag.standZ;
        this.dirty = true;

        events.push({
          kind: 'captured',
          flagTeam: team,
          actorPilotId: carrier.pilotId,
          actorName: carrier.name,
          actorCoalition: carrierCoalition,
          x: ownStand.standX,
          y: ownStand.standY,
          z: ownStand.standZ,
        });

        if (this.ctfCaptures[carrierCoalition] >= scoreLimit) {
          this.finishCoalitionVictory(carrierCoalition, 'ctf_cap_limit');
          return events;
        }
      }
    }

    // 3. Check OPPONENTS-ONLY pickup on home or dropped flags (NO friendly touch-return!)
    for (const team of teams) {
      const flag = this.ctfFlags[team];
      if (flag.status === 'carried') continue;
      for (const p of pilots) {
        if (!p.factionId || p.alive === false) continue;
        const pilotCoalition = FACTION_IDENTITIES[p.factionId].coalitionId;
        // Strict opponents-only rule: friendly pilots CANNOT pick up or put back their own flag!
        if (pilotCoalition === team) continue;
        if (this.isPilotCarryingFlag(p.pilotId)) continue;
        const dx = p.x - flag.x;
        const dz = p.z - flag.z;
        const dy = Math.abs(p.y - flag.y);
        if (dx * dx + dz * dz <= pickupRadiusSq && dy <= 12.0) {
          flag.status = 'carried';
          flag.carrierPilotId = p.pilotId;
          flag.carrierName = p.name;
          flag.x = p.x;
          flag.y = p.y + 2.4;
          flag.z = p.z;
          this.dirty = true;
          events.push({
            kind: 'picked_up',
            flagTeam: team,
            actorPilotId: p.pilotId,
            actorName: p.name,
            actorCoalition: pilotCoalition,
            x: p.x,
            y: p.y,
            z: p.z,
          });
          break;
        }
      }
    }

    return events;
  }

  private checkTournamentVictory(): boolean {
    if (this.rules.campaignStyle !== 'stock_tournament' || this.phase !== 'active') return false;
    const all = Array.from(this.pilotStats.values());
    if (all.length < 2) return false;

    if (this.rules.combatRule === 'free_for_all') {
      const alive = all.filter((s) => !s.eliminated);
      if (alive.length <= 1) {
        const winner =
          alive[0] ??
          all.slice().sort((a, b) => b.kills - a.kills || a.pilotId - b.pilotId)[0]!;
        this.phase = 'victory';
        this.winnerId = winner.factionId;
        this.winnerLabel = winner.name;
        this.victoryReason = 'last_standing';
        this.dirty = true;
        return true;
      }
      return false;
    }

    // 2v2 Coalition PvP Tournament: last coalition with active lives wins
    let hpTotal = 0;
    let icTotal = 0;
    let hpAlive = 0;
    let icAlive = 0;
    for (const s of all) {
      const coal = FACTION_IDENTITIES[s.factionId].coalitionId;
      if (coal === 'harmonic_pact') {
        hpTotal++;
        if (!s.eliminated) hpAlive++;
      } else {
        icTotal++;
        if (!s.eliminated) icAlive++;
      }
    }
    if (hpTotal === 0 || icTotal === 0) return false;
    if (icAlive === 0 && hpAlive > 0) {
      this.finishCoalitionVictory('harmonic_pact', 'last_standing');
      return true;
    }
    if (hpAlive === 0 && icAlive > 0) {
      this.finishCoalitionVictory('iron_concord', 'last_standing');
      return true;
    }
    if (hpAlive === 0 && icAlive === 0) {
      const winner: CoalitionId =
        this.coalitionScores.harmonic_pact >= this.coalitionScores.iron_concord
          ? 'harmonic_pact'
          : 'iron_concord';
      this.finishCoalitionVictory(winner, 'last_standing');
      return true;
    }
    return false;
  }

  private finishCtfByTimer(): void {
    const hpCaps = this.ctfCaptures.harmonic_pact;
    const icCaps = this.ctfCaptures.iron_concord;
    const winner: CoalitionId =
      hpCaps !== icCaps
        ? hpCaps > icCaps
          ? 'harmonic_pact'
          : 'iron_concord'
        : this.coalitionScores.harmonic_pact >= this.coalitionScores.iron_concord
          ? 'harmonic_pact'
          : 'iron_concord';
    this.finishCoalitionVictory(winner, 'ctf_timer');
  }

  private finishTournamentByTimer(): void {
    const all = Array.from(this.pilotStats.values());
    if (this.rules.combatRule === 'free_for_all') {
      const ranked = all
        .slice()
        .sort(
          (a, b) =>
            (a.eliminated ? 1 : 0) - (b.eliminated ? 1 : 0) ||
            b.lives - a.lives ||
            b.kills - a.kills ||
            a.pilotId - b.pilotId,
        );
      const winner = ranked[0];
      this.phase = 'victory';
      this.winnerId = winner?.factionId ?? 'weavers';
      this.winnerLabel = winner?.name ?? 'DRAW';
      this.victoryReason = 'dominance_timer';
      this.dirty = true;
      return;
    }
    let hpLives = 0;
    let icLives = 0;
    for (const s of all) {
      if (FACTION_IDENTITIES[s.factionId].coalitionId === 'harmonic_pact') {
        hpLives += s.lives;
      } else {
        icLives += s.lives;
      }
    }
    const winner: CoalitionId =
      hpLives !== icLives
        ? hpLives > icLives
          ? 'harmonic_pact'
          : 'iron_concord'
        : this.coalitionScores.harmonic_pact >= this.coalitionScores.iron_concord
          ? 'harmonic_pact'
          : 'iron_concord';
    this.finishCoalitionVictory(winner, 'dominance_timer');
  }

  // ---- Internal Helpers ----

  private ensurePilotStat(
    pilotId: number,
    name: string,
    isAi: boolean,
    factionId: FactionId,
  ): MutablePilotStat {
    let st = this.pilotStats.get(pilotId);
    if (!st) {
      st = {
        pilotId,
        name,
        isAi,
        factionId,
        score: 0,
        kills: 0,
        deaths: 0,
        captures: 0,
        warProgress: 0,
        lives: this.rules.stockLives ?? 5,
        eliminated: false,
        killStreak: 0,
        wardenBountyRemainingSec: 0,
        wardenBountyReason: null,
      };
      this.pilotStats.set(pilotId, st);
    }
    return st;
  }

  private addPilotContribution(
    pilotId: number | undefined,
    factionId: FactionId,
    scoreDelta: number,
    warProgressDelta: number,
    isCapture = false,
  ): void {
    if (pilotId === undefined) return;
    const st = this.ensurePilotStat(pilotId, `PILOT-${pilotId}`, false, factionId);
    st.score += scoreDelta;
    st.warProgress += warProgressDelta;
    if (isCapture) st.captures++;
  }

  private awardFactionDominance(faction: FactionId, points: number): number {
    if (this.phase !== 'active' || points <= 0) {
      return this.factionScores[faction];
    }
    this.factionScores[faction] += points;
    const coalition = FACTION_IDENTITIES[faction].coalitionId;
    this.coalitionScores[coalition] += points;
    this.dirty = true;
    return this.factionScores[faction];
  }

  private resolveAssaultPhase(): AssaultPhaseId {
    if (this.rules.campaignStyle !== 'citadel_assault') {
      const anyFallen = this.citadels.some((c) => !c.standing);
      return anyFallen ? 'citadel_siege' : 'border_clash';
    }
    if (this.nexusSurge.active) {
      return 'nexus_surge';
    }
    const limit = this.timeLimitSec ?? CITADEL_ASSAULT_DEFAULT_DURATION_SEC;
    const remaining = Math.max(0, limit - this.elapsedSec);
    const anyFallen = this.citadels.some((c) => !c.standing);
    if (anyFallen || remaining <= CITADEL_SIEGE_FINAL_WINDOW_SEC) {
      return 'citadel_siege';
    }
    return 'border_clash';
  }

  private countCheckpointsByCoalition(): Record<CoalitionId, number> {
    const counts = emptyCoalitionRecord();
    for (const cp of this.checkpoints) {
      counts[cp.ownerCoalitionId]++;
    }
    return counts;
  }

  private countCheckpointsByFaction(): Record<FactionId, number> {
    const counts = emptyFactionRecord();
    for (const cp of this.checkpoints) {
      counts[cp.ownerFactionId]++;
    }
    return counts;
  }

  private countStandingCitadelsByCoalition(): Record<CoalitionId, number> {
    const counts = emptyCoalitionRecord();
    for (const c of this.citadels) {
      if (c.standing) counts[c.coalitionId]++;
    }
    return counts;
  }

  private isSameTeam(a: FactionId, b: FactionId): boolean {
    if (this.rules.combatRule === 'free_for_all') return a === b;
    return FACTION_IDENTITIES[a].coalitionId === FACTION_IDENTITIES[b].coalitionId;
  }

  private updateBorderCheckpoints(
    safeDt: number,
    pilots: ReadonlyArray<MatchPilotInput>,
  ): BorderCheckpointCaptureEvent[] {
    const capturedEvents: BorderCheckpointCaptureEvent[] = [];
    const radiusSq = BORDER_CHECKPOINT_CAPTURE_RADIUS * BORDER_CHECKPOINT_CAPTURE_RADIUS;

    for (const cp of this.checkpoints) {
      const present: Array<{ pilotId: number; factionId: FactionId }> = [];
      for (const p of pilots) {
        if (!p.factionId) continue;
        const dx = p.x - cp.x;
        const dz = p.z - cp.z;
        if (dx * dx + dz * dz <= radiusSq) {
          present.push({ pilotId: p.pilotId, factionId: p.factionId });
        }
      }

      if (present.length === 0) {
        if (cp.contested) {
          cp.contested = false;
          this.dirty = true;
        }
        if (cp.captureProgress > 0) {
          cp.captureProgress = Math.max(0, cp.captureProgress - BORDER_CHECKPOINT_DECAY_PER_SEC * safeDt);
          if (cp.captureProgress === 0) cp.capturingFactionId = null;
          this.dirty = true;
        }
        continue;
      }

      // Check whether multiple opposing teams are inside the checkpoint radius
      const firstFaction = present[0]!.factionId;
      let multiTeam = false;
      for (let i = 1; i < present.length; i++) {
        if (!this.isSameTeam(firstFaction, present[i]!.factionId)) {
          multiTeam = true;
          break;
        }
      }

      if (multiTeam) {
        if (!cp.contested) {
          cp.contested = true;
          this.dirty = true;
        }
        continue;
      }

      if (cp.contested) {
        cp.contested = false;
        this.dirty = true;
      }

      // Single uncontested team inside radius
      if (this.isSameTeam(firstFaction, cp.ownerFactionId)) {
        // Allied defender stabilizes any enemy capture progress
        if (cp.captureProgress > 0) {
          cp.captureProgress = Math.max(0, cp.captureProgress - safeDt / 3.0);
          if (cp.captureProgress === 0) cp.capturingFactionId = null;
          this.dirty = true;
        }
        continue;
      }

      // Opposing team is capturing this checkpoint!
      const speedMult = Math.min(1.8, 1 + (present.length - 1) * 0.4);
      if (cp.capturingFactionId && !this.isSameTeam(cp.capturingFactionId, firstFaction)) {
        cp.captureProgress = Math.max(
          0,
          cp.captureProgress - (safeDt / BORDER_CHECKPOINT_CAPTURE_TIME_SEC) * speedMult * 1.4,
        );
        if (cp.captureProgress === 0) {
          cp.capturingFactionId = firstFaction;
        }
      } else {
        cp.capturingFactionId = firstFaction;
        cp.captureProgress = Math.min(
          1,
          cp.captureProgress + (safeDt / BORDER_CHECKPOINT_CAPTURE_TIME_SEC) * speedMult,
        );
      }
      this.dirty = true;

      if (cp.captureProgress >= 1) {
        const prevOwner = cp.ownerFactionId;
        const newOwner = firstFaction;
        const newCoalition = FACTION_IDENTITIES[newOwner].coalitionId;
        cp.ownerFactionId = newOwner;
        cp.ownerCoalitionId = newCoalition;
        cp.captureProgress = 0;
        cp.capturingFactionId = null;
        cp.contested = false;
        this.checkpointRevision++;

        const capturerIds = present.map((e) => e.pilotId);
        for (const pid of capturerIds) {
          this.addPilotContribution(
            pid,
            newOwner,
            COALITION_CHECKPOINT_CAPTURE_PTS,
            FAST_MATCH_CHECKPOINT_PROGRESS,
            true,
          );
        }
        this.awardFactionDominance(newOwner, COALITION_CHECKPOINT_CAPTURE_PTS);
        capturedEvents.push({
          checkpointId: cp.id,
          previousOwnerFactionId: prevOwner,
          newOwnerFactionId: newOwner,
          newOwnerCoalitionId: newCoalition,
          capturerPilotIds: capturerIds,
          x: cp.x,
          z: cp.z,
        });
      }
    }

    return capturedEvents;
  }

  private updateNexusSurge(
    safeDt: number,
    pilots: ReadonlyArray<MatchPilotInput>,
  ): NexusSurgeEvent | null {
    if (!this.nexusSurge.active) {
      const remaining = Math.max(0, this.nextSurgeAtSec - this.elapsedSec);
      if (this.elapsedSec >= this.nextSurgeAtSec) {
        const nextNum = this.nexusSurge.surgeNumber + 1;
        this.nexusSurge = {
          ...this.nexusSurge,
          active: true,
          surgeNumber: nextNum,
          timeToNextSec: 0,
          remainingSec: NEXUS_SURGE_DURATION_SEC,
          captureProgress: 0,
          capturingFactionId: null,
          contested: false,
        };
        this.nextSurgeAtSec = this.elapsedSec + NEXUS_SURGE_INTERVAL_SEC;
        this.dirty = true;
        return {
          kind: 'started',
          surgeNumber: nextNum,
          winnerFactionId: null,
          winnerCoalitionId: null,
          capturerPilotIds: [],
        };
      }
      if (Math.abs(this.nexusSurge.timeToNextSec - remaining) >= 0.5) {
        this.nexusSurge = { ...this.nexusSurge, timeToNextSec: remaining };
      }
      return null;
    }

    // Active Nexus Conduit Surge
    const nextRemaining = Math.max(0, this.nexusSurge.remainingSec - safeDt);
    const radiusSq = this.nexusSurge.radius * this.nexusSurge.radius;
    const inside: Array<{ pilotId: number; factionId: FactionId }> = [];
    for (const p of pilots) {
      if (!p.factionId) continue;
      const dx = p.x - this.nexusSurge.x;
      const dz = p.z - this.nexusSurge.z;
      if (dx * dx + dz * dz <= radiusSq) {
        inside.push({ pilotId: p.pilotId, factionId: p.factionId });
      }
    }

    let contested = false;
    let progress = this.nexusSurge.captureProgress;
    let capturingFaction = this.nexusSurge.capturingFactionId;

    if (inside.length > 0) {
      const firstFaction = inside[0]!.factionId;
      for (let i = 1; i < inside.length; i++) {
        if (!this.isSameTeam(firstFaction, inside[i]!.factionId)) {
          contested = true;
          break;
        }
      }

      if (!contested) {
        const speedMult = Math.min(1.8, 1 + (inside.length - 1) * 0.4);
        if (capturingFaction && !this.isSameTeam(capturingFaction, firstFaction)) {
          progress = Math.max(0, progress - (safeDt / NEXUS_SURGE_CAPTURE_TIME_SEC) * speedMult * 1.4);
          if (progress === 0) capturingFaction = firstFaction;
        } else {
          capturingFaction = firstFaction;
          progress = Math.min(1, progress + (safeDt / NEXUS_SURGE_CAPTURE_TIME_SEC) * speedMult);
        }

        if (progress >= 1) {
          const winFaction = firstFaction;
          const winCoalition = FACTION_IDENTITIES[winFaction].coalitionId;
          const capturerIds = inside.map((e) => e.pilotId);
          for (const pid of capturerIds) {
            this.addPilotContribution(
              pid,
              winFaction,
              COALITION_NEXUS_SURGE_PTS,
              FAST_MATCH_NEXUS_SURGE_PROGRESS,
              true,
            );
          }
          this.awardFactionDominance(winFaction, COALITION_NEXUS_SURGE_PTS);
          const surgeNum = this.nexusSurge.surgeNumber;
          this.nexusSurge = {
            ...this.nexusSurge,
            active: false,
            timeToNextSec: Math.max(0, this.nextSurgeAtSec - this.elapsedSec),
            remainingSec: 0,
            captureProgress: 0,
            capturingFactionId: null,
            lastWinnerCoalition: winCoalition,
            lastWinnerFaction: winFaction,
            contested: false,
          };
          this.dirty = true;
          return {
            kind: 'captured',
            surgeNumber: surgeNum,
            winnerFactionId: winFaction,
            winnerCoalitionId: winCoalition,
            capturerPilotIds: capturerIds,
          };
        }
      }
    } else if (progress > 0) {
      progress = Math.max(0, progress - 0.12 * safeDt);
      if (progress === 0) capturingFaction = null;
    }

    if (nextRemaining <= 0) {
      const surgeNum = this.nexusSurge.surgeNumber;
      this.nexusSurge = {
        ...this.nexusSurge,
        active: false,
        timeToNextSec: Math.max(0, this.nextSurgeAtSec - this.elapsedSec),
        remainingSec: 0,
        captureProgress: 0,
        capturingFactionId: null,
        contested: false,
      };
      this.dirty = true;
      return {
        kind: 'expired',
        surgeNumber: surgeNum,
        winnerFactionId: null,
        winnerCoalitionId: null,
        capturerPilotIds: [],
      };
    }

    this.nexusSurge = {
      ...this.nexusSurge,
      remainingSec: nextRemaining,
      captureProgress: progress,
      capturingFactionId: capturingFaction,
      contested,
    };
    this.dirty = true;
    return null;
  }

  private checkCitadelVictory(): boolean {
    if (this.phase !== 'active') return false;
    if (this.rules.combatRule === 'free_for_all') {
      const standing = this.citadels.filter((c) => c.standing);
      if (standing.length <= 1) {
        const winner = this.resolveLeadingFaction() ?? standing[0]?.factionId ?? 'weavers';
        this.phase = 'victory';
        this.winnerId = winner;
        this.winnerLabel = FACTION_DEFINITIONS[winner].displayName;
        this.victoryReason = 'citadels_shattered';
        this.dirty = true;
        return true;
      }
      return false;
    }

    const byCoalition = this.countStandingCitadelsByCoalition();
    if (byCoalition.iron_concord === 0 && byCoalition.harmonic_pact > 0) {
      this.finishCoalitionVictory('harmonic_pact', 'citadels_shattered');
      return true;
    }
    if (byCoalition.harmonic_pact === 0 && byCoalition.iron_concord > 0) {
      this.finishCoalitionVictory('iron_concord', 'citadels_shattered');
      return true;
    }
    if (byCoalition.harmonic_pact === 0 && byCoalition.iron_concord === 0) {
      const winner: CoalitionId =
        this.coalitionScores.harmonic_pact >= this.coalitionScores.iron_concord
          ? 'harmonic_pact'
          : 'iron_concord';
      this.finishCoalitionVictory(winner, 'citadels_shattered');
      return true;
    }
    return false;
  }

  private resolveLeadingFaction(): FactionId | null {
    let best: FactionId | null = null;
    let bestScore = -1;
    for (const id of ALL_FACTION_IDS) {
      if (this.factionScores[id] > bestScore) {
        bestScore = this.factionScores[id];
        best = id;
      }
    }
    return bestScore > 0 ? best : null;
  }

  private finishCoalitionVictory(winner: CoalitionId, reason: VictoryReasonId): void {
    this.phase = 'victory';
    this.winnerId = winner;
    this.winnerLabel = COALITION_DISPLAY_NAMES[winner];
    this.victoryReason = reason;
    this.dirty = true;
  }

  private finishByDominanceTimer(): void {
    if (this.rules.combatRule === 'free_for_all') {
      const winner = this.resolveLeadingFaction() ?? 'weavers';
      this.phase = 'victory';
      this.winnerId = winner;
      this.winnerLabel = FACTION_DEFINITIONS[winner].displayName;
      this.victoryReason = 'dominance_timer';
      this.dirty = true;
      return;
    }

    const cpByCoalition = this.countCheckpointsByCoalition();
    const hpTotal = this.coalitionScores.harmonic_pact;
    const icTotal = this.coalitionScores.iron_concord;
    const winner: CoalitionId =
      hpTotal !== icTotal
        ? hpTotal > icTotal
          ? 'harmonic_pact'
          : 'iron_concord'
        : cpByCoalition.harmonic_pact >= cpByCoalition.iron_concord
          ? 'harmonic_pact'
          : 'iron_concord';
    this.finishCoalitionVictory(winner, 'dominance_timer');
  }
}
