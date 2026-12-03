import type {
  BuiltStructureRecord,
  GraftedAdditionRecord,
  SectorDeltaLog,
} from '../destruction/sectorDelta.ts';
import type { CoalitionCombatRule, CoalitionId, FactionId } from '../factions/index.ts';
import { ALL_PLAYER_FORM_IDS, type GameMode, type PlayerFormId } from '../player/types.ts';
import { sectorKey } from '../world/sectorTypes.ts';
import type { SovereignCoreId } from '../world/sovereignCoreSystem.ts';

export const GLOW_PROTOCOL_VERSION = 1 as const;

/** Binary packet kind discriminator for 44-byte player pose frames. */
export const POSE_PACKET_KIND = 1;
/** Binary packet kind discriminator for host-batched AI pilot pose frames. */
export const POSE_PACKET_KIND_AI_BATCH = 2;
/** Fixed byte size of a binary pose packet: 4 header bytes + 10 × f32 little-endian. */
export const POSE_PACKET_BYTES = 44;
/** Fixed byte size of the AI batch packet header: `[u8 kind=2, u8 count, u16 seq]`. */
export const AI_POSE_BATCH_HEADER_BYTES = 4;
/** Fixed byte size per AI batch entry: `[u32 aiPilotId (LE), 44B pose]`. */
export const AI_POSE_BATCH_ENTRY_BYTES = 4 + POSE_PACKET_BYTES;

/** Base ID for deterministic AI pilots (`10000..10005`), distinct from human GameHub IDs. */
export const AI_PILOT_ID_BASE = 10000;
/** Maximum number of simultaneous autonomous AI pilots. */
export const MAX_AI_PILOTS = 6;

/** Returns true when `id` belongs to the AI pilot namespace (`>= AI_PILOT_ID_BASE`). */
export function isAiPilotId(id: number): boolean {
  return Number.isInteger(id) && id >= AI_PILOT_ID_BASE;
}

export const POSE_FLAG_BOOSTING = 1 << 0;
export const POSE_FLAG_GROUNDED = 1 << 1;
export const POSE_FLAG_FIRING_BEAM = 1 << 2;
export const POSE_FLAG_ABYSS_SLINGSHOT = 1 << 3;
export const POSE_FLAG_GAME_OVER = 1 << 4;
export const POSE_FLAG_HAS_CROWN = 1 << 5;
export const POSE_FLAG_IS_WINGMAN = 1 << 6;
export const POSE_FLAG_CARRYING_FLAG = 1 << 7;

/** Decoded representation of the 44-byte binary pose packet. */
export interface PosePacket {
  formId: PlayerFormId;
  boosting: boolean;
  grounded: boolean;
  firingBeam: boolean;
  abyssSlingshotActive: boolean;
  isGameOver: boolean;
  hasCrown?: boolean;
  isWingman?: boolean;
  carryingFlag?: boolean;
  integrityPct: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitchAngle: number;
  bankAngle: number;
  aimYaw: number;
}

export interface AiPoseBatchEntry {
  readonly pilotId: number;
  readonly pose: PosePacket;
}

export interface DecodedAiPoseBatch {
  readonly seq: number;
  readonly entries: AiPoseBatchEntry[];
}

const FORM_TO_INDEX: Readonly<Record<PlayerFormId, number>> = {
  cycle: 0,
  hover_prism: 1,
  delta_wing: 2,
  siege_monolith: 3,
};

export function formIdToIndex(formId: PlayerFormId): number {
  return FORM_TO_INDEX[formId] ?? 0;
}

export function indexToFormId(index: number): PlayerFormId | null {
  if (!Number.isInteger(index) || index < 0 || index >= ALL_PLAYER_FORM_IDS.length) {
    return null;
  }
  return ALL_PLAYER_FORM_IDS[index] ?? null;
}

function finiteOr(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clampIntegrityPct(value: number): number {
  const safe = finiteOr(value, 100);
  if (safe <= 0) return 0;
  if (safe >= 100) return 100;
  return Math.round(safe);
}

/** Wraps an angle difference into `[-PI, PI]` for shortest-arc interpolation & delta checks. */
export function wrapSignedAngle(diff: number): number {
  let d = diff % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Monotonic millisecond clock safe in both browser and headless Node environments. */
export function netClockNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function writePoseToView(view: DataView, byteOffset: number, pose: PosePacket): void {
  let flags = 0;
  if (pose.boosting) flags |= POSE_FLAG_BOOSTING;
  if (pose.grounded) flags |= POSE_FLAG_GROUNDED;
  if (pose.firingBeam) flags |= POSE_FLAG_FIRING_BEAM;
  if (pose.abyssSlingshotActive) flags |= POSE_FLAG_ABYSS_SLINGSHOT;
  if (pose.isGameOver) flags |= POSE_FLAG_GAME_OVER;
  if (pose.hasCrown) flags |= POSE_FLAG_HAS_CROWN;
  if (pose.isWingman) flags |= POSE_FLAG_IS_WINGMAN;
  if (pose.carryingFlag) flags |= POSE_FLAG_CARRYING_FLAG;

  view.setUint8(byteOffset + 0, POSE_PACKET_KIND);
  view.setUint8(byteOffset + 1, formIdToIndex(pose.formId));
  view.setUint8(byteOffset + 2, flags);
  view.setUint8(byteOffset + 3, clampIntegrityPct(pose.integrityPct));

  view.setFloat32(byteOffset + 4, finiteOr(pose.x, 0), true);
  view.setFloat32(byteOffset + 8, finiteOr(pose.y, 0), true);
  view.setFloat32(byteOffset + 12, finiteOr(pose.z, 0), true);
  view.setFloat32(byteOffset + 16, finiteOr(pose.vx, 0), true);
  view.setFloat32(byteOffset + 20, finiteOr(pose.vy, 0), true);
  view.setFloat32(byteOffset + 24, finiteOr(pose.vz, 0), true);
  view.setFloat32(byteOffset + 28, finiteOr(pose.yaw, 0), true);
  view.setFloat32(byteOffset + 32, finiteOr(pose.pitchAngle, 0), true);
  view.setFloat32(byteOffset + 36, finiteOr(pose.bankAngle, 0), true);
  view.setFloat32(byteOffset + 40, finiteOr(pose.aimYaw, 0), true);
}

function readPoseFromView(view: DataView, byteOffset: number): PosePacket | null {
  const kind = view.getUint8(byteOffset + 0);
  if (kind !== POSE_PACKET_KIND) {
    return null;
  }

  const formId = indexToFormId(view.getUint8(byteOffset + 1));
  if (!formId) {
    return null;
  }

  const flags = view.getUint8(byteOffset + 2);
  const integrityPct = Math.min(100, view.getUint8(byteOffset + 3));

  const x = view.getFloat32(byteOffset + 4, true);
  const y = view.getFloat32(byteOffset + 8, true);
  const z = view.getFloat32(byteOffset + 12, true);
  const vx = view.getFloat32(byteOffset + 16, true);
  const vy = view.getFloat32(byteOffset + 20, true);
  const vz = view.getFloat32(byteOffset + 24, true);
  const yaw = view.getFloat32(byteOffset + 28, true);
  const pitchAngle = view.getFloat32(byteOffset + 32, true);
  const bankAngle = view.getFloat32(byteOffset + 36, true);
  const aimYaw = view.getFloat32(byteOffset + 40, true);

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    !Number.isFinite(vx) ||
    !Number.isFinite(vy) ||
    !Number.isFinite(vz) ||
    !Number.isFinite(yaw) ||
    !Number.isFinite(pitchAngle) ||
    !Number.isFinite(bankAngle) ||
    !Number.isFinite(aimYaw)
  ) {
    return null;
  }

  return {
    formId,
    boosting: (flags & POSE_FLAG_BOOSTING) !== 0,
    grounded: (flags & POSE_FLAG_GROUNDED) !== 0,
    firingBeam: (flags & POSE_FLAG_FIRING_BEAM) !== 0,
    abyssSlingshotActive: (flags & POSE_FLAG_ABYSS_SLINGSHOT) !== 0,
    isGameOver: (flags & POSE_FLAG_GAME_OVER) !== 0,
    hasCrown: (flags & POSE_FLAG_HAS_CROWN) !== 0,
    isWingman: (flags & POSE_FLAG_IS_WINGMAN) !== 0,
    carryingFlag: (flags & POSE_FLAG_CARRYING_FLAG) !== 0,
    integrityPct,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    yaw,
    pitchAngle,
    bankAngle,
    aimYaw,
  };
}

function toDataView(bytes: Uint8Array | ArrayBuffer): DataView {
  return bytes instanceof ArrayBuffer
    ? new DataView(bytes)
    : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Encodes a player pose into a 44-byte little-endian binary packet backed by a regular `ArrayBuffer`:
 * `[u8 kind=1, u8 formIndex, u8 flags, u8 integrityPct, f32 x, y, z, vx, vy, vz, yaw, pitchAngle, bankAngle, aimYaw]`.
 * All non-finite floats (NaN/Infinity) are safely zero-clamped on encode.
 */
export function encodePosePacket(pose: PosePacket): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(POSE_PACKET_BYTES);
  writePoseToView(new DataView(buffer), 0, pose);
  return new Uint8Array(buffer);
}

/**
 * Decodes a 44-byte binary pose packet. Returns `null` if the byte length, packet kind,
 * form index, or any floating-point component is invalid or non-finite.
 */
export function decodePosePacket(bytes: Uint8Array | ArrayBuffer): PosePacket | null {
  const view = toDataView(bytes);
  if (view.byteLength !== POSE_PACKET_BYTES) {
    return null;
  }
  return readPoseFromView(view, 0);
}

/**
 * Encodes up to `MAX_AI_PILOTS` AI pilot poses into a single host-authoritative binary batch:
 * `[u8 kind=2, u8 count, u16 seq (LE)]` + `count × [u32 aiPilotId (LE), 44B pose]`.
 */
export function encodeAiPoseBatch(
  entries: ReadonlyArray<AiPoseBatchEntry>,
  seq = 0,
): Uint8Array<ArrayBuffer> {
  const validEntries: AiPoseBatchEntry[] = [];
  for (let i = 0; i < entries.length && validEntries.length < MAX_AI_PILOTS; i++) {
    const entry = entries[i]!;
    if (isAiPilotId(entry.pilotId)) {
      validEntries.push(entry);
    }
  }

  const count = validEntries.length;
  const totalBytes = AI_POSE_BATCH_HEADER_BYTES + count * AI_POSE_BATCH_ENTRY_BYTES;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  view.setUint8(0, POSE_PACKET_KIND_AI_BATCH);
  view.setUint8(1, count);
  view.setUint16(2, (Math.floor(finiteOr(seq, 0)) >>> 0) & 0xffff, true);

  for (let i = 0; i < count; i++) {
    const entry = validEntries[i]!;
    const offset = AI_POSE_BATCH_HEADER_BYTES + i * AI_POSE_BATCH_ENTRY_BYTES;
    view.setUint32(offset, entry.pilotId >>> 0, true);
    writePoseToView(view, offset + 4, entry.pose);
  }

  return new Uint8Array(buffer);
}

/**
 * Decodes a host-batched AI pose packet. Strictly validates packet kind (`2`), `count <= MAX_AI_PILOTS`,
 * exact byte length, `aiPilotId >= AI_PILOT_ID_BASE`, and finite pose payloads.
 */
export function decodeAiPoseBatch(bytes: Uint8Array | ArrayBuffer): DecodedAiPoseBatch | null {
  const view = toDataView(bytes);
  if (view.byteLength < AI_POSE_BATCH_HEADER_BYTES) {
    return null;
  }

  const kind = view.getUint8(0);
  if (kind !== POSE_PACKET_KIND_AI_BATCH) {
    return null;
  }

  const count = view.getUint8(1);
  if (count > MAX_AI_PILOTS) {
    return null;
  }

  const expectedBytes = AI_POSE_BATCH_HEADER_BYTES + count * AI_POSE_BATCH_ENTRY_BYTES;
  if (view.byteLength !== expectedBytes) {
    return null;
  }

  const seq = view.getUint16(2, true);
  const entries: AiPoseBatchEntry[] = [];

  for (let i = 0; i < count; i++) {
    const offset = AI_POSE_BATCH_HEADER_BYTES + i * AI_POSE_BATCH_ENTRY_BYTES;
    const pilotId = view.getUint32(offset, true);
    if (!isAiPilotId(pilotId)) {
      return null;
    }
    const pose = readPoseFromView(view, offset + 4);
    if (!pose) {
      return null;
    }
    entries.push({ pilotId, pose });
  }

  return { seq, entries };
}

/** Host-selectable campaign & competitive arena modes for Coalition Multiplayer & Solo War Room. */
export type CampaignStyleId =
  | 'grid_war'
  | 'citadel_assault'
  | 'capture_the_flag'
  | 'stock_tournament';

/** Canonical match mode identifier (alias of `CampaignStyleId`). */
export type MatchModeId = CampaignStyleId;

export const ALL_CAMPAIGN_STYLE_IDS: readonly CampaignStyleId[] = [
  'grid_war',
  'citadel_assault',
  'capture_the_flag',
  'stock_tournament',
];

export const ALL_MATCH_MODE_IDS: readonly MatchModeId[] = ALL_CAMPAIGN_STYLE_IDS;

/** Returns true when `style` runs inside a shrunk Neutral Arena (`capture_the_flag` or `stock_tournament`). */
export function isCompetitiveArenaMode(style: CampaignStyleId): boolean {
  return style === 'capture_the_flag' || style === 'stock_tournament';
}

/** Host-selectable combat diplomacy rules (aliased to canonical `CoalitionCombatRule`). */
export type CombatRuleId = CoalitionCombatRule;

export const ALL_COMBAT_RULE_IDS: readonly CombatRuleId[] = [
  'coalition_pvp',
  'coop_alliance',
  'free_for_all',
];

/** Host-selectable 4-slot vehicle unlock progression rules. */
export type UnlockRuleId = 'all_unlocked' | 'fast_match' | 'keep_save';

export const ALL_UNLOCK_RULE_IDS: readonly UnlockRuleId[] = [
  'all_unlocked',
  'fast_match',
  'keep_save',
];

/** Host-selectable autonomous AI commander backfill rules. */
export type AiBackfillMode = 'auto_balance' | 'full_war' | 'skirmish' | 'humans_only';

export const ALL_AI_BACKFILL_MODES: readonly AiBackfillMode[] = [
  'auto_balance',
  'full_war',
  'skirmish',
  'humans_only',
];

/** Host-selectable 5-tier autonomous AI commander difficulty (all 4 match modes). */
export type AiDifficultyId = 'zen' | 'calm' | 'standard' | 'veteran' | 'apex';

export const ALL_AI_DIFFICULTY_IDS: readonly AiDifficultyId[] = [
  'zen',
  'calm',
  'standard',
  'veteran',
  'apex',
];

/** Host-selectable shrunk competitive arena extents (`600m`, `1200m`, `2400m` across). */
export type ArenaSizeId = 'small' | 'medium' | 'large';

export const ALL_ARENA_SIZE_IDS: readonly ArenaSizeId[] = ['small', 'medium', 'large'];

export const ARENA_HALF_EXTENT_BY_SIZE: Readonly<Record<ArenaSizeId, number>> = Object.freeze({
  small: 300,
  medium: 600,
  large: 1200,
});

export const ALL_CTF_SCORE_LIMITS: readonly number[] = [3, 5];
export const ALL_TOURNAMENT_STOCK_LIVES: readonly number[] = [3, 5, 7];

/** Visible overhead energy ceiling AGL in competitive arenas (`capture_the_flag` & `stock_tournament`). */
export const COMPETITIVE_ARENA_CEILING_AGL = 65;

/** Heavy CTF flag speed multiplier applied to cruise & boost (`-40%` speed = `0.60x`). */
export const CTF_FLAG_CARRIER_SPEED_MULT = 0.6;

/** Maximum AGL altitude (`30m`) for flying vehicles (`hover_prism` & `delta_wing`) carrying a CTF flag. */
export const CTF_FLAG_CARRIER_MAX_AGL = 30;

export const CITADEL_ASSAULT_DEFAULT_DURATION_SEC = 720;
export const CTF_DEFAULT_DURATION_SEC = 600;
export const TOURNAMENT_DEFAULT_DURATION_SEC = 600;

/** Authoritative host-selectable Coalition War Room rules across all 4 modes. */
export interface CoalitionRoomRules {
  readonly campaignStyle: CampaignStyleId;
  readonly combatRule: CombatRuleId;
  readonly unlockRule: UnlockRuleId;
  readonly aiBackfill: AiBackfillMode;
  readonly aiDifficulty?: AiDifficultyId;
  readonly arenaSize?: ArenaSizeId;
  readonly scoreLimit?: number;
  readonly stockLives?: number;
  readonly durationSec?: number;
}

export function defaultCoalitionRoomRules(
  campaignStyle: CampaignStyleId = 'grid_war',
): CoalitionRoomRules {
  if (campaignStyle === 'capture_the_flag') {
    return {
      campaignStyle,
      combatRule: 'coalition_pvp',
      unlockRule: 'all_unlocked',
      aiBackfill: 'auto_balance',
      aiDifficulty: 'standard',
      arenaSize: 'medium',
      scoreLimit: 3,
      durationSec: CTF_DEFAULT_DURATION_SEC,
    };
  }
  if (campaignStyle === 'stock_tournament') {
    return {
      campaignStyle,
      combatRule: 'free_for_all',
      unlockRule: 'all_unlocked',
      aiBackfill: 'auto_balance',
      aiDifficulty: 'standard',
      arenaSize: 'medium',
      stockLives: 5,
      durationSec: TOURNAMENT_DEFAULT_DURATION_SEC,
    };
  }
  return {
    campaignStyle,
    combatRule: 'coalition_pvp',
    unlockRule: campaignStyle === 'citadel_assault' ? 'fast_match' : 'all_unlocked',
    aiBackfill: 'auto_balance',
    aiDifficulty: 'standard',
    ...(campaignStyle === 'citadel_assault'
      ? { durationSec: CITADEL_ASSAULT_DEFAULT_DURATION_SEC }
      : {}),
  };
}

export function sanitizeCoalitionRoomRules(
  raw: unknown,
  fallback: CoalitionRoomRules = defaultCoalitionRoomRules('grid_war'),
): CoalitionRoomRules {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const styleRaw = obj['campaignStyle'];
  const campaignStyle: CampaignStyleId =
    typeof styleRaw === 'string' && (ALL_CAMPAIGN_STYLE_IDS as readonly string[]).includes(styleRaw)
      ? (styleRaw as CampaignStyleId)
      : fallback.campaignStyle;

  const combatRaw = obj['combatRule'];
  let combatRule: CombatRuleId =
    typeof combatRaw === 'string' && (ALL_COMBAT_RULE_IDS as readonly string[]).includes(combatRaw)
      ? (combatRaw as CombatRuleId)
      : fallback.combatRule;
  // CTF is strictly 2-team Coalition PvP (Harmonic Pact vs Iron Concord)
  if (campaignStyle === 'capture_the_flag') {
    combatRule = 'coalition_pvp';
  } else if (campaignStyle === 'stock_tournament' && combatRule === 'coop_alliance') {
    combatRule = 'coalition_pvp';
  }

  const unlockRaw = obj['unlockRule'];
  const unlockRule: UnlockRuleId =
    typeof unlockRaw === 'string' && (ALL_UNLOCK_RULE_IDS as readonly string[]).includes(unlockRaw)
      ? (unlockRaw as UnlockRuleId)
      : fallback.unlockRule;

  const aiRaw = obj['aiBackfill'];
  const aiBackfill: AiBackfillMode =
    typeof aiRaw === 'string' && (ALL_AI_BACKFILL_MODES as readonly string[]).includes(aiRaw)
      ? (aiRaw as AiBackfillMode)
      : fallback.aiBackfill;

  const diffRaw = obj['aiDifficulty'];
  const aiDifficulty: AiDifficultyId =
    typeof diffRaw === 'string' && (ALL_AI_DIFFICULTY_IDS as readonly string[]).includes(diffRaw)
      ? (diffRaw as AiDifficultyId)
      : (fallback.aiDifficulty ?? 'standard');

  const competitive = isCompetitiveArenaMode(campaignStyle);
  const arenaRaw = obj['arenaSize'];
  const arenaSize: ArenaSizeId | undefined = competitive
    ? typeof arenaRaw === 'string' && (ALL_ARENA_SIZE_IDS as readonly string[]).includes(arenaRaw)
      ? (arenaRaw as ArenaSizeId)
      : (fallback.arenaSize ?? 'medium')
    : undefined;

  const scoreRaw = obj['scoreLimit'];
  const scoreLimit: number | undefined =
    campaignStyle === 'capture_the_flag'
      ? typeof scoreRaw === 'number' && (scoreRaw === 3 || scoreRaw === 5)
        ? scoreRaw
        : (fallback.scoreLimit === 5 ? 5 : 3)
      : undefined;

  const livesRaw = obj['stockLives'];
  const stockLives: number | undefined =
    campaignStyle === 'stock_tournament'
      ? typeof livesRaw === 'number' && (livesRaw === 3 || livesRaw === 5 || livesRaw === 7)
        ? livesRaw
        : (fallback.stockLives === 3 || fallback.stockLives === 7 ? fallback.stockLives : 5)
      : undefined;

  const durRaw = obj['durationSec'];
  const defaultTimedDur =
    campaignStyle === 'citadel_assault'
      ? CITADEL_ASSAULT_DEFAULT_DURATION_SEC
      : campaignStyle === 'capture_the_flag'
        ? CTF_DEFAULT_DURATION_SEC
        : campaignStyle === 'stock_tournament'
          ? TOURNAMENT_DEFAULT_DURATION_SEC
          : undefined;
  const durationSec =
    typeof durRaw === 'number' && Number.isFinite(durRaw) && durRaw >= 60
      ? Math.min(3600, Math.floor(durRaw))
      : defaultTimedDur !== undefined
        ? (fallback.durationSec ?? defaultTimedDur)
        : undefined;

  return {
    campaignStyle,
    combatRule,
    unlockRule,
    aiBackfill,
    aiDifficulty,
    ...(arenaSize !== undefined ? { arenaSize } : {}),
    ...(scoreLimit !== undefined ? { scoreLimit } : {}),
    ...(stockLives !== undefined ? { stockLives } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
  };
}

export function cloneCoalitionRoomRules(rules: CoalitionRoomRules): CoalitionRoomRules {
  return {
    campaignStyle: rules.campaignStyle,
    combatRule: rules.combatRule,
    unlockRule: rules.unlockRule,
    aiBackfill: rules.aiBackfill,
    ...(rules.aiDifficulty !== undefined ? { aiDifficulty: rules.aiDifficulty } : {}),
    ...(rules.arenaSize !== undefined ? { arenaSize: rules.arenaSize } : {}),
    ...(rules.scoreLimit !== undefined ? { scoreLimit: rules.scoreLimit } : {}),
    ...(rules.stockLives !== undefined ? { stockLives: rules.stockLives } : {}),
    ...(rules.durationSec !== undefined ? { durationSec: rules.durationSec } : {}),
  };
}

export type MatchPhase = 'active' | 'victory';
export type AssaultPhaseId = 'border_clash' | 'nexus_surge' | 'citadel_siege';
export type VictoryReasonId =
  | 'citadels_shattered'
  | 'dominance_timer'
  | 'ctf_cap_limit'
  | 'ctf_timer'
  | 'last_standing';

export interface MatchModeConfig {
  readonly mode: MatchModeId;
  readonly rules?: Partial<CoalitionRoomRules>;
  readonly durationSec?: number;
  readonly seed?: number;
}

/** Deterministic metadata synced for active autonomous AI pilots (including host migration). */
export interface SerializedAiPilotMeta {
  readonly pilotId: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly preferredFormId: PlayerFormId;
  readonly activeFormId: PlayerFormId;
  readonly wingmanOwnerId: number | null;
  readonly wingmanRemainingSec: number;
  readonly hasCrown?: boolean;
  readonly carryingFlag?: boolean;
}

/** Authoritative live control & capture state for each of the 16 canonical Border Checkpoints. */
export interface BorderCheckpointState {
  readonly id: string;
  readonly homeFactionId: FactionId;
  readonly ownerFactionId: FactionId;
  readonly ownerCoalitionId: CoalitionId;
  readonly x: number;
  readonly z: number;
  readonly axis: 'x' | 'z';
  readonly captureProgress: number;
  readonly capturingFactionId: FactionId | null;
  readonly contested: boolean;
}

/** Authoritative standing status for each of the 4 Sovereign Citadels (2 per coalition). */
export interface SovereignCitadelStatus {
  readonly coreId: SovereignCoreId;
  readonly factionId: FactionId;
  readonly coalitionId: CoalitionId;
  readonly standing: boolean;
}

/** Periodic central Nexus Conduit Surge objective state (`citadel_assault` Phase 2). */
export interface NexusSurgeState {
  readonly active: boolean;
  readonly surgeNumber: number;
  readonly timeToNextSec: number;
  readonly remainingSec: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly captureProgress: number;
  readonly capturingFactionId: FactionId | null;
  readonly lastWinnerCoalition: CoalitionId | null;
  readonly lastWinnerFaction: FactionId | null;
  readonly contested: boolean;
}

/** Authoritative Capture the Flag flag state (mutated ONLY via `MatchModeController`). */
export type CtfFlagStatus = 'home' | 'carried' | 'dropped';

export interface CtfFlagState {
  readonly team: CoalitionId;
  readonly status: CtfFlagStatus;
  readonly standX: number;
  readonly standY: number;
  readonly standZ: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly carrierPilotId: number | null;
  readonly carrierName: string | null;
}

export interface CtfMatchState {
  readonly scoreLimit: number;
  readonly captures: Record<CoalitionId, number>;
  readonly flags: Record<CoalitionId, CtfFlagState>;
}

/** Authoritative Limited-Lives Tournament pilot stock state (mutated ONLY via `MatchModeController`). */
export interface TournamentPilotStockState {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly factionId: FactionId;
  readonly coalitionId: CoalitionId;
  readonly lives: number;
  readonly maxLives: number;
  readonly eliminated: boolean;
  readonly kills: number;
  readonly deaths: number;
}

export interface TournamentMatchState {
  readonly stockLives: number;
  readonly alivePilots: number;
  readonly totalPilots: number;
  readonly stocks: TournamentPilotStockState[];
}

/** Active Neutral Peacekeeper Warden retaliation bounty on a rampaging or provoking pilot. */
export interface WardenBountyEntry {
  readonly pilotId: number;
  readonly name: string;
  readonly reason: 'rampage' | 'provoked';
  readonly killStreak: number;
  readonly remainingSec: number;
}

/** Per-pilot combat, capture, stock, and Fast-Match War-Progress telemetry entry. */
export interface PilotMatchScoreEntry {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly factionId: FactionId;
  readonly score: number;
  readonly kills: number;
  readonly deaths?: number;
  readonly captures: number;
  readonly warProgress: number;
  readonly lives?: number;
  readonly eliminated?: boolean;
  readonly killStreak?: number;
}

/** Authoritative live strategic state of the Coalition War & Competitive Arena Engine. */
export interface CoalitionWarState {
  readonly rules: CoalitionRoomRules;
  readonly campaignWave: number;
  readonly assaultPhase: AssaultPhaseId;
  readonly arenaHalfExtent: number;
  readonly overheadCeilingAgl: number | null;
  readonly coalitionScores: Record<CoalitionId, number>;
  readonly factionScores: Record<FactionId, number>;
  readonly checkpoints: BorderCheckpointState[];
  readonly checkpointsHeldByCoalition: Record<CoalitionId, number>;
  readonly checkpointsHeldByFaction: Record<FactionId, number>;
  readonly citadels: SovereignCitadelStatus[];
  readonly citadelsStandingByCoalition: Record<CoalitionId, number>;
  readonly gatesControlledByFaction: Record<FactionId, number>;
  readonly nexusSurge: NexusSurgeState;
  readonly ctf?: CtfMatchState;
  readonly tournament?: TournamentMatchState;
  readonly wardenBounties?: WardenBountyEntry[];
  readonly pilotStats: PilotMatchScoreEntry[];
  readonly mvpPilotName: string | null;
  readonly mvpFactionId: FactionId | null;
  readonly checkpointRevision: number;
}

/** Authoritative serialized state of the active Coalition War controller. */
export interface MatchModeSnapshot {
  readonly mode: MatchModeId;
  readonly rules: CoalitionRoomRules;
  readonly phase: MatchPhase;
  readonly matchSeq: number;
  readonly elapsedSec: number;
  readonly timeLimitSec: number | null;
  readonly winnerLabel: string | null;
  readonly winnerId: CoalitionId | FactionId | null;
  readonly victoryReason: VictoryReasonId | null;
  readonly war: CoalitionWarState;
}

/** Incremental match mode delta transmitted inside `GlowWorldDelta`. */
export interface MatchModeDelta {
  readonly snapshot: MatchModeSnapshot;
}

/** JSON-serializable per-sector mutation entry matching `SectorDeltaLog`. */
export interface SerializedSectorDeltaEntry {
  sx: number;
  sz: number;
  destroyedNodes: string[];
  destroyedPlates: string[];
  clearedParcels: string[];
  builtStructures: BuiltStructureRecord[];
  graftedAdditions?: GraftedAdditionRecord[];
}

/** Full JSON-serializable representation of `SectorDeltaLog` for GameHub room snapshots. */
export interface SerializedSectorDeltaLog {
  sectors: SerializedSectorDeltaEntry[];
  grandPlans: Array<[string, number, FactionId?]>;
  relayGatesSilenced?: string[];
}

/** Authoritative GameHub room state snapshot published by the host. */
export interface GlowWorldSnapshot {
  protocolVersion: 1;
  worldSeed: number;
  mode: GameMode;
  seqTick: number;
  deltas: SerializedSectorDeltaLog;
  rules?: CoalitionRoomRules;
  matchState?: MatchModeSnapshot;
  aiPilots?: SerializedAiPilotMeta[];
  humanFactions?: Record<number, FactionId>;
}

/** Incremental world mutation batch emitted by the host at up to 10 Hz. */
export interface GlowWorldDelta {
  destroyedNodes?: Array<[number, number, string]>;
  destroyedPlates?: Array<[number, number, string]>;
  clearedParcels?: Array<[number, number, string]>;
  builtStructures?: Array<[number, number, BuiltStructureRecord]>;
  grandPlans?: Array<[string, number, FactionId?]>;
  grafts?: Array<[number, number, GraftedAdditionRecord]>;
  relayGatesSilenced?: string[];
  rules?: CoalitionRoomRules;
  matchDelta?: MatchModeDelta;
  aiPilots?: SerializedAiPilotMeta[];
  humanFactions?: Record<number, FactionId>;
}

export type GlowWeaponKind = 'bolt' | 'salvo' | 'seismic' | 'beam_start' | 'beam_stop';
export type PilotHitWeaponKind = 'bolt' | 'salvo' | 'seismic' | 'beam';

/** Ephemeral client-to-room or client-to-host JSON message. */
export type GlowClientMsg =
  | {
      type: 'weapon_fire';
      weapon: GlowWeaponKind;
      origin: [number, number, number];
      dir: [number, number, number];
      formId: PlayerFormId;
      actorPilotId?: number;
    }
  | {
      type: 'morph';
      formId: PlayerFormId;
      pos: [number, number, number];
      actorPilotId?: number;
    }
  | {
      type: 'structure_hit';
      structureId: string;
      sx: number;
      sz: number;
      damage: number;
      point: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'bumper_hit';
      bumperId: string;
      pos: [number, number, number];
    }
  | {
      type: 'pilot_hit';
      targetPilotId: number;
      attackerPilotId: number;
      weapon: PilotHitWeaponKind;
      damage: number;
      bankShot?: boolean;
      point: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'ai_wingman_ping';
      pilotId: number;
      durationSec?: number;
    }
  | {
      type: 'faction_pledge';
      factionId: FactionId;
    }
  | {
      type: 'match_intent';
      action: 'update_rules' | 'launch_match' | 'rematch' | 'next_wave';
      rules?: Partial<CoalitionRoomRules>;
    };

export interface DeltaApplyResult {
  readonly mutatedSectors: Array<[number, number]>;
  readonly relayGatesSilenced: string[];
  readonly changed: boolean;
}

function cloneBuiltStructure(rec: BuiltStructureRecord): BuiltStructureRecord {
  const cloned: BuiltStructureRecord = {
    id: rec.id,
    parcelId: rec.parcelId,
    kind: rec.kind,
    position: [rec.position[0], rec.position[1], rec.position[2]],
    rotation: [rec.rotation[0], rec.rotation[1], rec.rotation[2]],
    scale: [rec.scale[0], rec.scale[1], rec.scale[2]],
  };
  if (rec.factionId !== undefined) cloned.factionId = rec.factionId;
  if (rec.blueprintId !== undefined) cloned.blueprintId = rec.blueprintId;
  if (rec.createdAt !== undefined) cloned.createdAt = rec.createdAt;
  return cloned;
}

function cloneGraftedAddition(rec: GraftedAdditionRecord): GraftedAdditionRecord {
  const base = {
    graftId: rec.graftId,
    hostNodeId: rec.hostNodeId,
    factionId: rec.factionId,
    graftKind: rec.graftKind,
    position: [rec.position[0], rec.position[1], rec.position[2]] as [number, number, number],
    yaw: rec.yaw,
    scale: rec.scale,
    timestamp: rec.timestamp,
  };
  return rec.hostMegastructureId !== undefined
    ? { ...base, hostMegastructureId: rec.hostMegastructureId }
    : base;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Serializes a live `SectorDeltaLog` (plus optional silenced relay gate ids) into a
 * deterministic JSON-safe `SerializedSectorDeltaLog` snapshot payload.
 */
export function serializeDeltaLog(
  deltaLog: SectorDeltaLog,
  relayGatesSilenced?: readonly string[],
): SerializedSectorDeltaLog {
  const rawSectors = deltaLog.listMutatedSectors().slice();
  rawSectors.sort((a, b) => (a.sx !== b.sx ? a.sx - b.sx : a.sz - b.sz));

  const sectors: SerializedSectorDeltaEntry[] = [];
  for (const entry of rawSectors) {
    const grafts = deltaLog.getGraftedAdditions(entry.sx, entry.sz);
    const serialized: SerializedSectorDeltaEntry = {
      sx: entry.sx,
      sz: entry.sz,
      destroyedNodes: Array.from(entry.destroyedNodes).sort(compareStrings),
      destroyedPlates: Array.from(entry.destroyedPlates).sort(compareStrings),
      clearedParcels: Array.from(entry.clearedParcels).sort(compareStrings),
      builtStructures: entry.builtStructures.map(cloneBuiltStructure),
    };
    if (grafts.length > 0) {
      serialized.graftedAdditions = grafts.map(cloneGraftedAddition);
    }
    sectors.push(serialized);
  }

  const grandPlanIds = Array.from(deltaLog.grandPlanStage.keys()).sort(compareStrings);
  const grandPlans: Array<[string, number, FactionId?]> = [];
  for (const megaId of grandPlanIds) {
    const stage = deltaLog.getGrandPlanStage(megaId);
    if (stage === undefined) continue;
    const adopting = deltaLog.getGrandPlanAdoptingFaction(megaId);
    if (adopting !== undefined) {
      grandPlans.push([megaId, stage, adopting]);
    } else {
      grandPlans.push([megaId, stage]);
    }
  }

  const result: SerializedSectorDeltaLog = {
    sectors,
    grandPlans,
  };
  if (relayGatesSilenced && relayGatesSilenced.length > 0) {
    result.relayGatesSilenced = Array.from(new Set(relayGatesSilenced)).sort(compareStrings);
  }
  return result;
}

/**
 * Applies a full `SerializedSectorDeltaLog` onto a `SectorDeltaLog` instance.
 * Clears existing mutations by default (`clearFirst = true`) so snapshots replace cleanly.
 */
export function applySerializedDeltaLog(
  deltaLog: SectorDeltaLog,
  data: SerializedSectorDeltaLog,
  options: { clearFirst?: boolean } = {},
): DeltaApplyResult {
  const clearFirst = options.clearFirst ?? true;
  if (clearFirst) {
    deltaLog.clear();
  }

  const touched = new Map<string, [number, number]>();
  const touch = (sx: number, sz: number): void => {
    const key = sectorKey(sx, sz);
    if (!touched.has(key)) touched.set(key, [sx, sz]);
  };

  let changed = clearFirst;

  for (const sector of data.sectors ?? []) {
    const { sx, sz } = sector;
    for (const nodeId of sector.destroyedNodes ?? []) {
      if (deltaLog.markNodeDestroyed(sx, sz, nodeId)) {
        changed = true;
      }
      touch(sx, sz);
    }
    for (const plateId of sector.destroyedPlates ?? []) {
      if (deltaLog.markPlateDestroyed(sx, sz, plateId)) {
        changed = true;
      }
      touch(sx, sz);
    }
    for (const parcelId of sector.clearedParcels ?? []) {
      if (deltaLog.markParcelCleared(sx, sz, parcelId)) {
        changed = true;
      }
      touch(sx, sz);
    }
    for (const rec of sector.builtStructures ?? []) {
      deltaLog.recordBuiltStructure(sx, sz, cloneBuiltStructure(rec));
      changed = true;
      touch(sx, sz);
    }
    for (const graft of sector.graftedAdditions ?? []) {
      if (deltaLog.recordGraftedAddition(sx, sz, cloneGraftedAddition(graft))) {
        changed = true;
      }
      touch(sx, sz);
    }
  }

  for (const entry of data.grandPlans ?? []) {
    const [megaId, stage, adoptingFaction] = entry;
    deltaLog.setGrandPlanStage(megaId, stage, adoptingFaction);
    changed = true;
  }

  const relayGatesSilenced = data.relayGatesSilenced
    ? Array.from(new Set(data.relayGatesSilenced))
    : [];

  return {
    mutatedSectors: Array.from(touched.values()),
    relayGatesSilenced,
    changed,
  };
}

/** Applies an incremental `GlowWorldDelta` onto a `SectorDeltaLog` and returns affected sectors. */
export function applyWorldDeltaToLog(
  deltaLog: SectorDeltaLog,
  delta: GlowWorldDelta,
): DeltaApplyResult {
  const touched = new Map<string, [number, number]>();
  const touch = (sx: number, sz: number): void => {
    const key = sectorKey(sx, sz);
    if (!touched.has(key)) touched.set(key, [sx, sz]);
  };

  let changed = false;

  for (const [sx, sz, nodeId] of delta.destroyedNodes ?? []) {
    if (deltaLog.markNodeDestroyed(sx, sz, nodeId)) {
      changed = true;
      touch(sx, sz);
    }
  }

  for (const [sx, sz, plateId] of delta.destroyedPlates ?? []) {
    if (deltaLog.markPlateDestroyed(sx, sz, plateId)) {
      changed = true;
      touch(sx, sz);
    }
  }

  for (const [sx, sz, parcelId] of delta.clearedParcels ?? []) {
    if (deltaLog.markParcelCleared(sx, sz, parcelId)) {
      changed = true;
      touch(sx, sz);
    }
  }

  for (const [sx, sz, rec] of delta.builtStructures ?? []) {
    const existing = deltaLog.getBuiltStructures(sx, sz);
    if (!existing.some((item) => item.id === rec.id)) {
      deltaLog.recordBuiltStructure(sx, sz, cloneBuiltStructure(rec));
      changed = true;
      touch(sx, sz);
    }
  }

  for (const [megaId, stage, adoptingFaction] of delta.grandPlans ?? []) {
    const prevStage = deltaLog.getGrandPlanStage(megaId) ?? 0;
    const prevFaction = deltaLog.getGrandPlanAdoptingFaction(megaId);
    deltaLog.setGrandPlanStage(megaId, stage, adoptingFaction);
    const nextStage = deltaLog.getGrandPlanStage(megaId) ?? 0;
    const nextFaction = deltaLog.getGrandPlanAdoptingFaction(megaId);
    if (nextStage !== prevStage || nextFaction !== prevFaction) {
      changed = true;
    }
  }

  for (const [sx, sz, graft] of delta.grafts ?? []) {
    if (deltaLog.recordGraftedAddition(sx, sz, cloneGraftedAddition(graft))) {
      changed = true;
      touch(sx, sz);
    }
  }

  const relayGatesSilenced = delta.relayGatesSilenced
    ? Array.from(new Set(delta.relayGatesSilenced))
    : [];
  if (relayGatesSilenced.length > 0) {
    changed = true;
  }

  return {
    mutatedSectors: Array.from(touched.values()),
    relayGatesSilenced,
    changed,
  };
}

/** Returns true if a `GlowWorldDelta` contains zero mutations. */
export function isWorldDeltaEmpty(delta: GlowWorldDelta): boolean {
  return (
    (!delta.destroyedNodes || delta.destroyedNodes.length === 0) &&
    (!delta.destroyedPlates || delta.destroyedPlates.length === 0) &&
    (!delta.clearedParcels || delta.clearedParcels.length === 0) &&
    (!delta.builtStructures || delta.builtStructures.length === 0) &&
    (!delta.grandPlans || delta.grandPlans.length === 0) &&
    (!delta.grafts || delta.grafts.length === 0) &&
    (!delta.relayGatesSilenced || delta.relayGatesSilenced.length === 0) &&
    delta.rules === undefined &&
    delta.matchDelta === undefined &&
    delta.aiPilots === undefined &&
    (!delta.humanFactions || Object.keys(delta.humanFactions).length === 0)
  );
}

function cloneAiPilotMeta(meta: SerializedAiPilotMeta): SerializedAiPilotMeta {
  return {
    pilotId: meta.pilotId,
    name: meta.name,
    factionId: meta.factionId,
    preferredFormId: meta.preferredFormId,
    activeFormId: meta.activeFormId,
    wingmanOwnerId: meta.wingmanOwnerId,
    wingmanRemainingSec: meta.wingmanRemainingSec,
    ...(meta.hasCrown !== undefined ? { hasCrown: meta.hasCrown } : {}),
    ...(meta.carryingFlag !== undefined ? { carryingFlag: meta.carryingFlag } : {}),
  };
}

/** Merges `patch` into `target` in place, deduplicating identical keys for compact 10 Hz host batches. */
export function mergeWorldDeltas(target: GlowWorldDelta, patch: GlowWorldDelta): boolean {
  let added = false;

  if (patch.destroyedNodes?.length) {
    const list = (target.destroyedNodes ??= []);
    for (const item of patch.destroyedNodes) {
      if (!list.some((e) => e[0] === item[0] && e[1] === item[1] && e[2] === item[2])) {
        list.push([item[0], item[1], item[2]]);
        added = true;
      }
    }
  }

  if (patch.destroyedPlates?.length) {
    const list = (target.destroyedPlates ??= []);
    for (const item of patch.destroyedPlates) {
      if (!list.some((e) => e[0] === item[0] && e[1] === item[1] && e[2] === item[2])) {
        list.push([item[0], item[1], item[2]]);
        added = true;
      }
    }
  }

  if (patch.clearedParcels?.length) {
    const list = (target.clearedParcels ??= []);
    for (const item of patch.clearedParcels) {
      if (!list.some((e) => e[0] === item[0] && e[1] === item[1] && e[2] === item[2])) {
        list.push([item[0], item[1], item[2]]);
        added = true;
      }
    }
  }

  if (patch.builtStructures?.length) {
    const list = (target.builtStructures ??= []);
    for (const [sx, sz, rec] of patch.builtStructures) {
      if (!list.some((e) => e[0] === sx && e[1] === sz && e[2].id === rec.id)) {
        list.push([sx, sz, cloneBuiltStructure(rec)]);
        added = true;
      }
    }
  }

  if (patch.grandPlans?.length) {
    const list = (target.grandPlans ??= []);
    for (const [megaId, stage, adoptingFaction] of patch.grandPlans) {
      const idx = list.findIndex((e) => e[0] === megaId);
      const next: [string, number, FactionId?] =
        adoptingFaction !== undefined ? [megaId, stage, adoptingFaction] : [megaId, stage];
      if (idx >= 0) {
        const prev = list[idx]!;
        if (stage >= prev[1]) {
          list[idx] = next;
          added = true;
        }
      } else {
        list.push(next);
        added = true;
      }
    }
  }

  if (patch.grafts?.length) {
    const list = (target.grafts ??= []);
    for (const [sx, sz, graft] of patch.grafts) {
      if (!list.some((e) => e[0] === sx && e[1] === sz && e[2].graftId === graft.graftId)) {
        list.push([sx, sz, cloneGraftedAddition(graft)]);
        added = true;
      }
    }
  }

  if (patch.relayGatesSilenced?.length) {
    const list = (target.relayGatesSilenced ??= []);
    for (const gateId of patch.relayGatesSilenced) {
      if (!list.includes(gateId)) {
        list.push(gateId);
        added = true;
      }
    }
  }

  if (patch.rules !== undefined) {
    target.rules = cloneCoalitionRoomRules(patch.rules);
    added = true;
  }

  if (patch.matchDelta !== undefined) {
    target.matchDelta = patch.matchDelta;
    added = true;
  }

  if (patch.aiPilots !== undefined) {
    target.aiPilots = patch.aiPilots.map(cloneAiPilotMeta);
    added = true;
  }

  if (patch.humanFactions !== undefined) {
    const map = (target.humanFactions ??= {});
    for (const [idKey, factionId] of Object.entries(patch.humanFactions)) {
      const pid = Number(idKey);
      if (Number.isInteger(pid) && factionId) {
        map[pid] = factionId;
        added = true;
      }
    }
  }

  return added;
}
