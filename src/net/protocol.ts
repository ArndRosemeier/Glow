import type {
  BuiltStructureRecord,
  GraftedAdditionRecord,
  SectorDeltaLog,
} from '../destruction/sectorDelta.ts';
import type { FactionId } from '../factions/index.ts';
import { ALL_PLAYER_FORM_IDS, type GameMode, type PlayerFormId } from '../player/types.ts';
import { sectorKey } from '../world/sectorTypes.ts';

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

/** Playable Glow arena/co-op match modes. */
export type MatchModeId = 'free_roam' | 'light_run' | 'faction_war' | 'prism_crown';

export const ALL_MATCH_MODE_IDS: readonly MatchModeId[] = [
  'free_roam',
  'light_run',
  'faction_war',
  'prism_crown',
];

export type MatchPhase = 'active' | 'victory';

export interface MatchModeConfig {
  readonly mode: MatchModeId;
  readonly laps?: 1 | 2 | 3;
  readonly durationSec?: number;
  readonly scoreLimit?: number;
  readonly pvpSparring?: boolean;
  readonly aiPilotCount?: number;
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
}

export interface LightRunCheckpoint {
  readonly index: number;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly recommendedForm: PlayerFormId;
  readonly yaw: number;
}

export interface LightRunRacerState {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly lap: number;
  readonly checkpointIndex: number;
  readonly totalCheckpointsPassed: number;
  readonly finishTimeSec: number | null;
  readonly lastSplitSec: number;
  readonly distToNextCp: number;
}

export interface FactionWarState {
  readonly scores: Record<FactionId, number>;
  readonly gatesControlled: Record<FactionId, number>;
  readonly leadingFaction: FactionId | null;
}

export interface PrismCrownState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly carrierId: number | null;
  readonly carrierName: string | null;
  readonly carrierIsAi: boolean;
  readonly droppedLockoutSec: number;
  readonly lastDropperId: number | null;
  readonly scores: Record<number, number>;
  readonly holderNames: Record<number, string>;
}

export interface FreeRoamSparringState {
  readonly enabled: boolean;
  readonly hitsLanded: Record<number, number>;
  readonly hitsTaken: Record<number, number>;
}

/** Authoritative serialized state of the active match mode controller. */
export interface MatchModeSnapshot {
  readonly mode: MatchModeId;
  readonly phase: MatchPhase;
  readonly matchSeq: number;
  readonly elapsedSec: number;
  readonly timeLimitSec: number | null;
  readonly scoreLimit: number | null;
  readonly winnerLabel: string | null;
  readonly winnerId: number | FactionId | null;
  readonly laps?: 1 | 2 | 3;
  readonly pvpSparring?: boolean;
  readonly lightRun?: {
    readonly laps: 1 | 2 | 3;
    readonly checkpoints: LightRunCheckpoint[];
    readonly racers: LightRunRacerState[];
  };
  readonly factionWar?: FactionWarState;
  readonly prismCrown?: PrismCrownState;
  readonly freeRoam?: FreeRoamSparringState;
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
      action: 'start_mode' | 'restart' | 'set_sparring' | 'set_ai_count';
      mode?: MatchModeId;
      laps?: 1 | 2 | 3;
      pvpSparring?: boolean;
      aiPilotCount?: number;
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
    delta.matchDelta === undefined &&
    delta.aiPilots === undefined &&
    (!delta.humanFactions || Object.keys(delta.humanFactions).length === 0)
  );
}

function cloneAiPilotMeta(meta: SerializedAiPilotMeta): SerializedAiPilotMeta {
  return meta.hasCrown !== undefined
    ? { ...meta, hasCrown: meta.hasCrown }
    : {
        pilotId: meta.pilotId,
        name: meta.name,
        factionId: meta.factionId,
        preferredFormId: meta.preferredFormId,
        activeFormId: meta.activeFormId,
        wingmanOwnerId: meta.wingmanOwnerId,
        wingmanRemainingSec: meta.wingmanRemainingSec,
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
