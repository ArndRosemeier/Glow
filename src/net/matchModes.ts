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
  getBorderCheckpoints,
  type RelayGateSnapshot,
  type SovereignCoreId,
} from '../world/index.ts';
import {
  AI_PILOT_ID_BASE,
  CITADEL_ASSAULT_DEFAULT_DURATION_SEC,
  MAX_AI_PILOTS,
  cloneCoalitionRoomRules,
  defaultCoalitionRoomRules,
  sanitizeCoalitionRoomRules,
  type AiBackfillMode,
  type AssaultPhaseId,
  type BorderCheckpointState,
  type CoalitionRoomRules,
  type CoalitionWarState,
  type CombatRuleId,
  type MatchModeConfig,
  type MatchModeDelta,
  type MatchModeId,
  type MatchModeSnapshot,
  type MatchPhase,
  type NexusSurgeState,
  type PilotHitWeaponKind,
  type UnlockRuleId,
  type VictoryReasonId,
} from './protocol.ts';

// ---- Scoring, Objective & Fast-Match Progression Constants ----

export const BORDER_CHECKPOINT_CAPTURE_RADIUS = 36;
export const BORDER_CHECKPOINT_CAPTURE_TIME_SEC = 6.0;
export const BORDER_CHECKPOINT_DECAY_PER_SEC = 0.2;

export const NEXUS_SURGE_RADIUS = 45;
export const NEXUS_SURGE_FIRST_AT_SEC = 120;
export const NEXUS_SURGE_INTERVAL_SEC = 150;
export const NEXUS_SURGE_DURATION_SEC = 75;
export const NEXUS_SURGE_CAPTURE_TIME_SEC = 8.0;
export const CITADEL_SIEGE_FINAL_WINDOW_SEC = 240;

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
 * Deterministic balanced AI commander planner across all 4 `AiBackfillMode` options:
 * - `humans_only`: `0` AI pilots
 * - `skirmish`: `4` AI commanders — 1 per faction (2 Harmonic Pact, 2 Iron Concord)
 * - `full_war`: `6` AI commanders — 3 Harmonic Pact, 3 Iron Concord
 * - `auto_balance`: fills missing factions evenly across BOTH coalitions (guaranteed
 *   balanced 2v2 coalition representation across all 4 factions even in a 1–2 human room;
 *   in `coop_alliance`, reinforces the opposing coalition with boosted enemy commanders).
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

  if (aiBackfill === 'skirmish') {
    plannedFactions = ['weavers', 'architects', 'reclaimers', 'archivists'];
  } else if (aiBackfill === 'full_war') {
    // 3 Harmonic Pact (WVR, ARV, WVR) vs 3 Iron Concord (ARC, REC, REC)
    plannedFactions = ['weavers', 'architects', 'reclaimers', 'archivists', 'weavers', 'reclaimers'];
  } else {
    // auto_balance:
    const humanCounts: Record<FactionId, number> = {
      weavers: 0,
      architects: 0,
      reclaimers: 0,
      archivists: 0,
    };
    for (const f of humanFactions) {
      humanCounts[f]++;
    }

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
}

export interface SovereignCoreStatusInput {
  readonly coreId: SovereignCoreId;
  readonly liberated: boolean;
}

export interface MatchStartContext {
  readonly liberatedCoreIds?: ReadonlyArray<SovereignCoreId>;
}

export interface MatchUpdateContext {
  readonly pilots: ReadonlyArray<MatchPilotInput>;
  readonly relayGates?: ReadonlyArray<RelayGateSnapshot>;
  readonly sovereignCores?: ReadonlyArray<SovereignCoreStatusInput>;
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

export interface MatchTickResult {
  readonly checkpointsCaptured: BorderCheckpointCaptureEvent[];
  readonly nexusSurgeEvent: NexusSurgeEvent | null;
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
  captures: number;
  warProgress: number;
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

/**
 * Single Canonical Coalition War Engine driving both Solo Offline and GameHub Multiplayer rooms:
 * - **Campaign Styles**: `grid_war` (drop-in persistent open-world coalition war with wave reset) &
 *   `citadel_assault` (escalating 3-phase 12-min timed match with Nexus Conduit Surges).
 * - **Diplomacy**: `coalition_pvp`, `coop_alliance`, `free_for_all`.
 * - **Unlocks**: `all_unlocked`, `fast_match` (live War-Progress tiers), `keep_save`.
 * - **Objectives**: 16 canonical Border Checkpoints, Relay Gates, 4 Sovereign Citadels, and Nexus Conduit Surge.
 */
export class MatchModeController {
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

  constructor(
    _seed = 1337,
    initialConfig?: MatchModeConfig,
    startContext?: MatchStartContext,
  ) {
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

  getCheckpointRevision(): number {
    return this.checkpointRevision;
  }

  getCheckpoints(): readonly BorderCheckpointState[] {
    return this.checkpoints;
  }

  getPilotWarProgress(pilotId: number): number {
    return this.pilotStats.get(pilotId)?.warProgress ?? 0;
  }

  /**
   * Updates host-selectable room rules cleanly. Changing `campaignStyle` starts a fresh
   * campaign/match state; toggling diplomacy, unlocks, or AI backfill updates live in-place!
   */
  updateRules(
    partial: Partial<CoalitionRoomRules>,
    options: { resetMatch?: boolean; context?: MatchStartContext } = {},
  ): MatchModeSnapshot {
    const nextStyle = partial.campaignStyle ?? this.rules.campaignStyle;
    const styleChanged = nextStyle !== this.rules.campaignStyle;
    const mergedFallback: CoalitionRoomRules = styleChanged
      ? {
          ...this.rules,
          campaignStyle: nextStyle,
          unlockRule:
            partial.unlockRule ?? (nextStyle === 'citadel_assault' ? 'fast_match' : 'all_unlocked'),
          durationSec:
            nextStyle === 'citadel_assault' ? CITADEL_ASSAULT_DEFAULT_DURATION_SEC : undefined,
        }
      : this.rules;

    const sanitized = sanitizeCoalitionRoomRules({ ...this.rules, ...partial }, mergedFallback);

    if (styleChanged || options.resetMatch) {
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
    this.timeLimitSec =
      sanitized.campaignStyle === 'citadel_assault'
        ? (sanitized.durationSec ?? CITADEL_ASSAULT_DEFAULT_DURATION_SEC)
        : null;
    this.dirty = true;
    return this.exportSnapshot();
  }

  /** Starts a fresh Coalition War (`grid_war` or `citadel_assault`) with sanitized room rules. */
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

    this.timeLimitSec =
      mergedRules.campaignStyle === 'citadel_assault'
        ? (mergedRules.durationSec ?? CITADEL_ASSAULT_DEFAULT_DURATION_SEC)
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
      st.score += COALITION_COMBAT_KILL_PTS;
      st.warProgress += FAST_MATCH_KILL_PROGRESS;
    }
    if (assistPilotId !== undefined && assistPilotId !== killerPilotId) {
      const ast = this.ensurePilotStat(assistPilotId, `PILOT-${assistPilotId}`, false, scoringFaction);
      ast.score += Math.round(COALITION_COMBAT_KILL_PTS * 0.5);
      ast.warProgress += FAST_MATCH_ASSIST_PROGRESS;
    }
    return this.awardFactionDominance(scoringFaction, COALITION_COMBAT_KILL_PTS);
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
   * - `free_for_all`: all other 3 factions take full lethal damage.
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
    const attackerFaction = hit.attackerFactionId ?? attackerStat?.factionId ?? 'weavers';
    const targetFaction = hit.targetFactionId ?? targetStat?.factionId ?? 'architects';

    const allowed = canPilotDamagePilot(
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
   * Advances Coalition War timers, 16 Border Checkpoint captures, periodic Nexus Conduit Surges
   * (in `citadel_assault`), passive territory ticks, Sovereign Citadel sync, and victory detection.
   */
  update(dt: number, ctx: MatchUpdateContext): MatchTickResult {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const checkpointsCaptured: BorderCheckpointCaptureEvent[] = [];
    let nexusSurgeEvent: NexusSurgeEvent | null = null;
    let victoryTriggered = false;
    let passiveTickAwarded = false;

    if (this.phase !== 'active') {
      return { checkpointsCaptured, nexusSurgeEvent, victoryTriggered, passiveTickAwarded };
    }

    this.elapsedSec += safeDt;

    // 1. Register / refresh pilot telemetry entries
    for (const p of ctx.pilots) {
      if (!p.factionId) continue;
      const st = this.ensurePilotStat(p.pilotId, p.name, p.isAi, p.factionId);
      st.name = p.name;
      st.isAi = p.isAi;
      st.factionId = p.factionId;
    }

    // 2. Sync live Relay Gate counts if provided
    if (ctx.relayGates) {
      const counts = emptyFactionRecord();
      for (const gate of ctx.relayGates) {
        if (gate.live) {
          counts[gate.factionId]++;
        }
      }
      this.factionGates = counts;
    }

    // 3. Sync Sovereign Citadel statuses if provided
    if (ctx.sovereignCores && ctx.sovereignCores.length > 0) {
      if (this.syncSovereignCores(ctx.sovereignCores)) {
        victoryTriggered = true;
      }
    }

    // 4. Advance all 16 Border Checkpoints (36m capture radius)
    if (this.phase === 'active') {
      const captured = this.updateBorderCheckpoints(safeDt, ctx.pilots);
      checkpointsCaptured.push(...captured);
    }

    // 5. Advance Citadel Assault Phase 2: Periodic Nexus Conduit Surge
    if (this.phase === 'active' && this.rules.campaignStyle === 'citadel_assault') {
      nexusSurgeEvent = this.updateNexusSurge(safeDt, ctx.pilots);
    }

    // 6. Passive frontline dominance tick every 10s (checkpoints + live Relay Gates)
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

    // 7. Timed match completion in `citadel_assault`
    if (
      this.phase === 'active' &&
      this.timeLimitSec !== null &&
      this.elapsedSec >= this.timeLimitSec
    ) {
      this.finishByDominanceTimer();
      victoryTriggered = true;
    }

    return { checkpointsCaptured, nexusSurgeEvent, victoryTriggered, passiveTickAwarded };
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
      .map((s) => ({ ...s }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.pilotId - b.pilotId));
    const mvp = sortedStats.length > 0 && sortedStats[0]!.score > 0 ? sortedStats[0]! : null;

    const war: CoalitionWarState = {
      rules: cloneCoalitionRoomRules(this.rules),
      campaignWave: this.campaignWave,
      assaultPhase: this.resolveAssaultPhase(),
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

    if (snapshot.war) {
      this.campaignWave = Math.max(1, Math.floor(snapshot.war.campaignWave || 1));
      this.coalitionScores = cloneCoalitionRecord(snapshot.war.coalitionScores);
      this.factionScores = cloneFactionRecord(snapshot.war.factionScores);
      this.factionGates = cloneFactionRecord(snapshot.war.gatesControlledByFaction);
      this.checkpoints = snapshot.war.checkpoints.map((cp) => ({ ...cp }));
      this.citadels = snapshot.war.citadels.map((c) => ({ ...c }));
      this.nexusSurge = { ...snapshot.war.nexusSurge };
      this.checkpointRevision = snapshot.war.checkpointRevision;
      this.pilotStats.clear();
      for (const s of snapshot.war.pilotStats) {
        this.pilotStats.set(s.pilotId, { ...s });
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
        captures: 0,
        warProgress: 0,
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
