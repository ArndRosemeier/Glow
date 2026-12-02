import type { BuiltStructureRecord, GraftedAdditionRecord, GraftKind } from '../destruction/sectorDelta.ts';
import {
  ALL_FACTION_IDS,
  DEFAULT_ALLEGIANCE_FACTION,
  sanitizeFactionId,
  type FactionId,
} from '../factions/index.ts';
import type { SerializedSectorDeltaEntry, SerializedSectorDeltaLog } from '../net/protocol.ts';
import {
  DEFAULT_DIFFICULTY,
  sanitizeDifficultyId,
  type DifficultyId,
} from '../player/difficulty.ts';
import { ALL_PLAYER_FORM_IDS, type PlayerFormId } from '../player/types.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_FORM_OVERCLOCK_IDS,
  ROGUE_IRONMAN_STORAGE_KEY,
  clampCoreTier,
  createEmptyCoreTiers,
  type CoreSubroutineId,
  type FormOverclockId,
} from '../player/upgradeSystem.ts';
import {
  ALL_SOVEREIGN_CORE_IDS,
  type SovereignCoreId,
} from '../world/sovereignCoreSystem.ts';

/** Legacy monolithic v1 storage key retained for automatic one-time migration. */
export const SAVE_SLOTS_STORAGE_KEY = 'glow.saves.v1';
/** Lightweight v2 index key storing only slot summaries & sequence counter (< 4 KB). */
export const SAVE_INDEX_STORAGE_KEY = 'glow.saves.index.v2';
/** Per-slot v2 payload key prefix (`glow.saves.slot.<id>.v2`). */
export const SAVE_SLOT_KEY_PREFIX = 'glow.saves.slot.';
export const MAX_NORMAL_MANUAL_SAVES = 12;
export const MAX_SAVE_NAME_LENGTH = 32;

/** Builds the canonical v2 localStorage key for an individual save slot snapshot. */
export function getSaveSlotStorageKey(slotId: string): string {
  return `${SAVE_SLOT_KEY_PREFIX}${slotId}.v2`;
}

const NORMAL_AUTOSAVE_ID = 'normal-autosave';
const ROGUE_MANUAL_ID = 'rogue-manual';
const ROGUE_AUTOSAVE_ID = 'rogue-autosave';
const DEFAULT_BIOME_LABEL = 'THE LATTICE';

/** Alias kept aligned with Glow's canonical `PlayerFormId`. */
export type MorphFormId = PlayerFormId;

export type SaveableGameMode = 'normal' | 'rogue';
export type SaveSlotKind = 'manual' | 'autosave';
export type SaveWriteError = 'quota_exceeded' | 'storage_unavailable' | 'invalid_input';

export interface SaveStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveSlotStoreOptions {
  storage?: SaveStorageLike | null;
  storageKey?: string;
  legacyStorageKey?: string;
  legacyRogueKey?: string;
  now?: () => number;
}

export interface SaveTelemetryData {
  elapsedSeconds: number;
  distanceTravelled: number;
  boltsFired: number;
  topSpeed: number;
  biomesVisited: string[];
  derezzCount: number;
}

export interface SavePlayerState {
  position: [number, number, number];
  yaw: number;
  activeFormId: MorphFormId;
  integrity: number;
  energy: number;
}

export interface SaveProgressionState {
  quanta: number;
  totalQuantaEarned: number;
  coreTiers: Record<CoreSubroutineId, number>;
  overclocks: Record<FormOverclockId, boolean>;
  unlockedCoreTiers?: Record<CoreSubroutineId, number>;
  unlockedOverclocks?: FormOverclockId[];
  unlockedForms: MorphFormId[];
  claimedSites: string[];
}

export interface SaveWorldState {
  worldSeed: number;
  deltaLog: SerializedSectorDeltaLog;
  exploredSectors: string[];
  liberatedCoreIds?: SovereignCoreId[];
}

export interface SaveSnapshotPayload {
  biomeLabel: string;
  difficulty?: DifficultyId;
  allegianceFaction?: FactionId;
  player: SavePlayerState;
  progression: SaveProgressionState;
  factionStandings: Record<FactionId, number>;
  world: SaveWorldState;
  telemetry: SaveTelemetryData;
}

export interface GameSaveSnapshot extends SaveSnapshotPayload {
  schemaVersion: 1;
  id: string;
  name: string;
  mode: SaveableGameMode;
  kind: SaveSlotKind;
  savedAtMs: number;
}

export interface SaveSlotSummary {
  readonly id: string;
  readonly name: string;
  readonly mode: SaveableGameMode;
  readonly kind: SaveSlotKind;
  readonly savedAtMs: number;
  readonly biomeLabel: string;
  readonly difficulty?: DifficultyId;
  readonly allegianceFaction?: FactionId;
  readonly activeFormId: MorphFormId;
  readonly unlockedCount: number;
  readonly quanta: number;
  readonly integrity: number;
  readonly elapsedSeconds: number;
  readonly worldSeed?: number;
}

export interface SaveWriteResult {
  readonly ok: boolean;
  readonly slot?: SaveSlotSummary;
  readonly error?: SaveWriteError;
  readonly prunedAutosave?: boolean;
}

export interface LoadSlotOptions {
  consumeIfRogue?: boolean;
}

interface PersistedSaveEnvelope {
  schemaVersion: 1;
  nextSeq: number;
  normalAutosave: GameSaveSnapshot | null;
  normalManuals: GameSaveSnapshot[];
  rogueSlot: GameSaveSnapshot | null;
}

interface PersistedSaveIndexV2 {
  schemaVersion: 2;
  nextSeq: number;
  slots: SaveSlotSummary[];
}

const VALID_FORMS = new Set<string>(ALL_PLAYER_FORM_IDS);
const VALID_FACTIONS = new Set<string>(ALL_FACTION_IDS);
const VALID_GRAFT_KINDS = new Set<string>([
  'cantilever_wing',
  'buttress_fin_array',
  'overlook_deck_ramp',
  'faction_spire_crown',
]);

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function finiteTuple3(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const x = value[0];
  const y = value[1];
  const z = value[2];
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
  return [x, y, z];
}

function nonNegativeNumber(value: unknown, fallback = 0): number {
  return isFiniteNumber(value) && value >= 0 ? value : fallback;
}

function nonNegativeInt(value: unknown, fallback = 0): number {
  return isFiniteNumber(value) && value >= 0 ? Math.floor(value) : fallback;
}

function isFormId(value: unknown): value is MorphFormId {
  return typeof value === 'string' && VALID_FORMS.has(value);
}

function isFactionId(value: unknown): value is FactionId {
  return typeof value === 'string' && VALID_FACTIONS.has(value);
}

function isGraftKind(value: unknown): value is GraftKind {
  return typeof value === 'string' && VALID_GRAFT_KINDS.has(value);
}

function isSaveStorageLike(candidate: unknown): candidate is SaveStorageLike {
  if (!isRecord(candidate)) return false;
  return (
    typeof candidate['getItem'] === 'function' &&
    typeof candidate['setItem'] === 'function' &&
    typeof candidate['removeItem'] === 'function'
  );
}

function resolveBrowserStorage(): SaveStorageLike | null {
  const getters: Array<() => unknown> = [
    () => (typeof window !== 'undefined' ? window.localStorage : null),
    () => (globalThis as { localStorage?: unknown }).localStorage,
  ];
  for (const get of getters) {
    try {
      const candidate = get();
      if (isSaveStorageLike(candidate)) return candidate;
    } catch {
      // Ignore restricted storage environments
    }
  }
  return null;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

/** Strips control chars, collapses whitespace, trims, and bounds to `MAX_SAVE_NAME_LENGTH`. */
export function sanitizeSaveName(raw: string, fallback: string): string {
  const clean = (input: string): string =>
    input
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_SAVE_NAME_LENGTH)
      .trim();

  const primary = typeof raw === 'string' ? clean(raw) : '';
  if (primary.length > 0) return primary;
  const secondary = typeof fallback === 'string' ? clean(fallback) : '';
  return secondary.length > 0 ? secondary : 'GRID SAVE';
}

function formatNormalAutosaveName(runName?: string): string {
  if (!runName) return 'AUTOSAVE';
  const cleaned = sanitizeSaveName(runName, '');
  if (!cleaned || cleaned === 'GRID SAVE') return 'AUTOSAVE';
  if (cleaned.toUpperCase().endsWith('[AUTO]')) return cleaned;
  const maxBase = MAX_SAVE_NAME_LENGTH - ' [AUTO]'.length;
  const base = cleaned.slice(0, maxBase).trim();
  return base.length > 0 ? `${base} [AUTO]` : 'AUTOSAVE';
}

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  return slug.length > 0 ? slug : 'run';
}

/** Creates a zeroed `Record<FormOverclockId, boolean>` map. */
export function createEmptyOverclockMap(): Record<FormOverclockId, boolean> {
  return {
    cycle_twin_bolt: false,
    cycle_hardlight_wake: false,
    prism_refraction_split: false,
    delta_storm_salvo: false,
    siege_seismic_aftershock: false,
    siege_repulsor_nova: false,
  };
}

/** Converts an active overclock id list into a complete boolean record. */
export function overclockListToRecord(
  list: readonly FormOverclockId[],
): Record<FormOverclockId, boolean> {
  const out = createEmptyOverclockMap();
  for (const id of list) {
    if (id in out) {
      out[id] = true;
    }
  }
  return out;
}

/** Converts a boolean overclock record back into a deterministic sorted id list. */
export function overclockRecordToList(
  record: Readonly<Record<FormOverclockId, boolean>>,
): FormOverclockId[] {
  return ALL_FORM_OVERCLOCK_IDS.filter((id) => Boolean(record[id]));
}

/** Creates a neutral `0` standing record across all four Grid factions. */
export function createNeutralFactionStandings(): Record<FactionId, number> {
  return {
    architects: 0,
    reclaimers: 0,
    weavers: 0,
    archivists: 0,
  };
}

function sanitizeStringSetSorted(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0) {
      seen.add(item);
    }
  }
  return Array.from(seen).sort(compareCodeUnits);
}

function sanitizeNumericRecord<K extends string>(
  keys: readonly K[],
  raw: unknown,
  base: Record<K, number>,
  transform: (value: number) => number,
): Record<K, number> {
  if (!isRecord(raw)) return base;
  for (const id of keys) {
    const val = raw[id];
    if (isFiniteNumber(val)) {
      base[id] = transform(val);
    }
  }
  return base;
}

function sanitizeCoreTierRecord(raw: unknown): Record<CoreSubroutineId, number> {
  return sanitizeNumericRecord(ALL_CORE_SUBROUTINE_IDS, raw, createEmptyCoreTiers(), clampCoreTier);
}

function sanitizeOverclockRecord(raw: unknown): Record<FormOverclockId, boolean> {
  const out = createEmptyOverclockMap();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item in out) {
        out[item as FormOverclockId] = true;
      }
    }
    return out;
  }
  if (!isRecord(raw)) return out;
  for (const id of ALL_FORM_OVERCLOCK_IDS) {
    out[id] = Boolean(raw[id]);
  }
  return out;
}

function sanitizeUnlockedFormList(raw: unknown): MorphFormId[] {
  const unlocked = new Set<MorphFormId>(Array.isArray(raw) ? raw.filter(isFormId) : []);
  return ALL_PLAYER_FORM_IDS.filter((id) => id === 'cycle' || unlocked.has(id));
}

function sanitizeFactionStandings(raw: unknown): Record<FactionId, number> {
  return sanitizeNumericRecord(
    ALL_FACTION_IDS,
    raw,
    createNeutralFactionStandings(),
    (value) => value,
  );
}

function sanitizeBuiltStructure(raw: unknown): BuiltStructureRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw['id'] !== 'string' ||
    typeof raw['parcelId'] !== 'string' ||
    typeof raw['kind'] !== 'string'
  ) {
    return null;
  }
  const position = finiteTuple3(raw['position']);
  const rotation = finiteTuple3(raw['rotation']);
  const scale = finiteTuple3(raw['scale']);
  if (!position || !rotation || !scale) return null;

  const rec: BuiltStructureRecord = {
    id: raw['id'],
    parcelId: raw['parcelId'],
    kind: raw['kind'],
    position,
    rotation,
    scale,
  };
  if (isFactionId(raw['factionId'])) rec.factionId = raw['factionId'];
  if (typeof raw['blueprintId'] === 'string') {
    rec.blueprintId = raw['blueprintId'] as BuiltStructureRecord['blueprintId'];
  }
  if (isFiniteNumber(raw['createdAt'])) rec.createdAt = raw['createdAt'];
  return rec;
}

function sanitizeGraftedAddition(raw: unknown): GraftedAdditionRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw['graftId'] !== 'string' ||
    typeof raw['hostNodeId'] !== 'string' ||
    !isFactionId(raw['factionId']) ||
    !isGraftKind(raw['graftKind'])
  ) {
    return null;
  }
  const position = finiteTuple3(raw['position']);
  if (!position || !isFiniteNumber(raw['yaw']) || !isFiniteNumber(raw['scale'])) return null;
  const timestamp = isFiniteNumber(raw['timestamp']) ? raw['timestamp'] : 0;

  const base: GraftedAdditionRecord = {
    graftId: raw['graftId'],
    hostNodeId: raw['hostNodeId'],
    factionId: raw['factionId'],
    graftKind: raw['graftKind'],
    position,
    yaw: raw['yaw'],
    scale: raw['scale'],
    timestamp,
  };
  return typeof raw['hostMegastructureId'] === 'string'
    ? { ...base, hostMegastructureId: raw['hostMegastructureId'] }
    : base;
}

function sanitizeDeltaLog(raw: unknown): SerializedSectorDeltaLog {
  if (!isRecord(raw)) {
    return { sectors: [], grandPlans: [] };
  }

  const sectors: SerializedSectorDeltaEntry[] = [];
  if (Array.isArray(raw['sectors'])) {
    for (const item of raw['sectors']) {
      if (!isRecord(item)) continue;
      if (!isFiniteNumber(item['sx']) || !isFiniteNumber(item['sz'])) continue;
      const sx = Math.trunc(item['sx']);
      const sz = Math.trunc(item['sz']);
      const builtStructures: BuiltStructureRecord[] = [];
      if (Array.isArray(item['builtStructures'])) {
        for (const rec of item['builtStructures']) {
          const cleanRec = sanitizeBuiltStructure(rec);
          if (cleanRec) builtStructures.push(cleanRec);
        }
      }
      const graftedAdditions: GraftedAdditionRecord[] = [];
      if (Array.isArray(item['graftedAdditions'])) {
        for (const graft of item['graftedAdditions']) {
          const cleanGraft = sanitizeGraftedAddition(graft);
          if (cleanGraft) graftedAdditions.push(cleanGraft);
        }
      }
      const entry: SerializedSectorDeltaEntry = {
        sx,
        sz,
        destroyedNodes: sanitizeStringSetSorted(item['destroyedNodes']),
        destroyedPlates: sanitizeStringSetSorted(item['destroyedPlates']),
        clearedParcels: sanitizeStringSetSorted(item['clearedParcels']),
        builtStructures,
      };
      if (graftedAdditions.length > 0) {
        entry.graftedAdditions = graftedAdditions;
      }
      sectors.push(entry);
    }
  }
  sectors.sort((a, b) => (a.sx !== b.sx ? a.sx - b.sx : a.sz - b.sz));

  const grandPlans: Array<[string, number, FactionId?]> = [];
  if (Array.isArray(raw['grandPlans'])) {
    for (const item of raw['grandPlans']) {
      if (!Array.isArray(item) || item.length < 2) continue;
      const megaId = item[0];
      const stage = item[1];
      const adopting = item[2];
      if (typeof megaId !== 'string' || !megaId || !isFiniteNumber(stage)) continue;
      if (isFactionId(adopting)) {
        grandPlans.push([megaId, Math.trunc(stage), adopting]);
      } else {
        grandPlans.push([megaId, Math.trunc(stage)]);
      }
    }
  }
  grandPlans.sort((a, b) => compareCodeUnits(a[0], b[0]));

  const relayGatesSilenced = sanitizeStringSetSorted(raw['relayGatesSilenced']);
  const out: SerializedSectorDeltaLog = { sectors, grandPlans };
  if (relayGatesSilenced.length > 0) {
    out.relayGatesSilenced = relayGatesSilenced;
  }
  return out;
}

function sanitizePayload(raw: unknown): SaveSnapshotPayload | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw['player'])) return null;

  const position = finiteTuple3(raw['player']['position']);
  if (!position) return null;

  const yaw = isFiniteNumber(raw['player']['yaw']) ? raw['player']['yaw'] : 0;
  const activeFormId: MorphFormId = isFormId(raw['player']['activeFormId'])
    ? raw['player']['activeFormId']
    : 'cycle';
  const integrity = nonNegativeNumber(raw['player']['integrity'], 100);
  const energy = nonNegativeNumber(raw['player']['energy'], 100);

  const progRaw = isRecord(raw['progression']) ? raw['progression'] : {};
  const quanta = nonNegativeNumber(progRaw['quanta'], 0);
  const totalQuantaEarned = Math.max(quanta, nonNegativeNumber(progRaw['totalQuantaEarned'], quanta));
  const unlockedForms = sanitizeUnlockedFormList(progRaw['unlockedForms']);
  const resolvedFormId: MorphFormId = unlockedForms.includes(activeFormId) ? activeFormId : 'cycle';

  const worldRaw = isRecord(raw['world']) ? raw['world'] : {};
  const worldSeed = isFiniteNumber(worldRaw['worldSeed']) ? Math.trunc(worldRaw['worldSeed']) : 0;

  const telRaw = isRecord(raw['telemetry']) ? raw['telemetry'] : {};
  const biomeLabel = sanitizeSaveName(
    typeof raw['biomeLabel'] === 'string' ? raw['biomeLabel'] : DEFAULT_BIOME_LABEL,
    DEFAULT_BIOME_LABEL,
  );

  const progression: SaveProgressionState = {
    quanta,
    totalQuantaEarned,
    coreTiers: sanitizeCoreTierRecord(progRaw['coreTiers']),
    overclocks: sanitizeOverclockRecord(progRaw['overclocks']),
    unlockedForms,
    claimedSites: sanitizeStringSetSorted(progRaw['claimedSites']),
  };
  if (progRaw['unlockedCoreTiers'] !== undefined) {
    progression.unlockedCoreTiers = sanitizeCoreTierRecord(progRaw['unlockedCoreTiers']);
  }
  if (progRaw['unlockedOverclocks'] !== undefined) {
    const ocRec = sanitizeOverclockRecord(progRaw['unlockedOverclocks']);
    progression.unlockedOverclocks = ALL_FORM_OVERCLOCK_IDS.filter((id) => ocRec[id]);
  }

  const world: SaveWorldState = {
    worldSeed,
    deltaLog: sanitizeDeltaLog(worldRaw['deltaLog']),
    exploredSectors: sanitizeStringSetSorted(worldRaw['exploredSectors']),
  };
  if (Array.isArray(worldRaw['liberatedCoreIds'])) {
    const libSet = new Set<string>(
      worldRaw['liberatedCoreIds'].filter((item): item is string => typeof item === 'string'),
    );
    world.liberatedCoreIds = ALL_SOVEREIGN_CORE_IDS.filter((id) => libSet.has(id));
  }

  return {
    biomeLabel,
    difficulty: sanitizeDifficultyId(raw['difficulty']),
    allegianceFaction: sanitizeFactionId(raw['allegianceFaction'], DEFAULT_ALLEGIANCE_FACTION),
    player: {
      position,
      yaw,
      activeFormId: resolvedFormId,
      integrity,
      energy,
    },
    progression,
    factionStandings: sanitizeFactionStandings(raw['factionStandings']),
    world,
    telemetry: {
      elapsedSeconds: nonNegativeNumber(telRaw['elapsedSeconds'], 0),
      distanceTravelled: nonNegativeNumber(telRaw['distanceTravelled'], 0),
      boltsFired: nonNegativeInt(telRaw['boltsFired'], 0),
      topSpeed: nonNegativeNumber(telRaw['topSpeed'], 0),
      biomesVisited: sanitizeStringSetSorted(telRaw['biomesVisited']),
      derezzCount: nonNegativeInt(telRaw['derezzCount'], 0),
    },
  };
}

function sanitizeSnapshot(raw: unknown): GameSaveSnapshot | null {
  if (!isRecord(raw)) return null;
  if (raw['schemaVersion'] !== 1) return null;
  const mode = raw['mode'];
  const kind = raw['kind'];
  const id = raw['id'];
  if (mode !== 'normal' && mode !== 'rogue') return null;
  if (kind !== 'manual' && kind !== 'autosave') return null;
  if (typeof id !== 'string' || id.trim().length === 0) return null;

  const payload = sanitizePayload(raw);
  if (!payload) return null;

  const fallbackName =
    mode === 'rogue'
      ? kind === 'autosave'
        ? 'IRONMAN AUTOSAVE'
        : 'IRONMAN RUN'
      : kind === 'autosave'
        ? 'AUTOSAVE'
        : 'GRID RUN';

  return {
    schemaVersion: 1,
    id: id.trim(),
    name: sanitizeSaveName(typeof raw['name'] === 'string' ? raw['name'] : '', fallbackName),
    mode,
    kind,
    savedAtMs: nonNegativeNumber(raw['savedAtMs'], 0),
    ...payload,
  };
}

function cloneSnapshot(snapshot: GameSaveSnapshot): GameSaveSnapshot {
  const sectors: SerializedSectorDeltaEntry[] = snapshot.world.deltaLog.sectors.map((entry) => {
    const copy: SerializedSectorDeltaEntry = {
      sx: entry.sx,
      sz: entry.sz,
      destroyedNodes: [...entry.destroyedNodes],
      destroyedPlates: [...entry.destroyedPlates],
      clearedParcels: [...entry.clearedParcels],
      builtStructures: entry.builtStructures.map((rec) => ({
        ...rec,
        position: [rec.position[0], rec.position[1], rec.position[2]],
        rotation: [rec.rotation[0], rec.rotation[1], rec.rotation[2]],
        scale: [rec.scale[0], rec.scale[1], rec.scale[2]],
      })),
    };
    if (entry.graftedAdditions && entry.graftedAdditions.length > 0) {
      copy.graftedAdditions = entry.graftedAdditions.map((g) => ({
        ...g,
        position: [g.position[0], g.position[1], g.position[2]],
      }));
    }
    return copy;
  });

  const grandPlans: Array<[string, number, FactionId?]> = snapshot.world.deltaLog.grandPlans.map(
    (item) => (item[2] !== undefined ? [item[0], item[1], item[2]] : [item[0], item[1]]),
  );

  const deltaLog: SerializedSectorDeltaLog = { sectors, grandPlans };
  if (snapshot.world.deltaLog.relayGatesSilenced) {
    deltaLog.relayGatesSilenced = [...snapshot.world.deltaLog.relayGatesSilenced];
  }

  const progression: SaveProgressionState = {
    quanta: snapshot.progression.quanta,
    totalQuantaEarned: snapshot.progression.totalQuantaEarned,
    coreTiers: { ...snapshot.progression.coreTiers },
    overclocks: { ...snapshot.progression.overclocks },
    unlockedForms: [...snapshot.progression.unlockedForms],
    claimedSites: [...snapshot.progression.claimedSites],
  };
  if (snapshot.progression.unlockedCoreTiers) {
    progression.unlockedCoreTiers = { ...snapshot.progression.unlockedCoreTiers };
  }
  if (snapshot.progression.unlockedOverclocks) {
    progression.unlockedOverclocks = [...snapshot.progression.unlockedOverclocks];
  }

  const world: SaveWorldState = {
    worldSeed: snapshot.world.worldSeed,
    deltaLog,
    exploredSectors: [...snapshot.world.exploredSectors],
  };
  if (snapshot.world.liberatedCoreIds) {
    world.liberatedCoreIds = [...snapshot.world.liberatedCoreIds];
  }

  return {
    schemaVersion: 1,
    id: snapshot.id,
    name: snapshot.name,
    mode: snapshot.mode,
    kind: snapshot.kind,
    savedAtMs: snapshot.savedAtMs,
    biomeLabel: snapshot.biomeLabel,
    difficulty: sanitizeDifficultyId(snapshot.difficulty),
    allegianceFaction: sanitizeFactionId(snapshot.allegianceFaction, DEFAULT_ALLEGIANCE_FACTION),
    player: {
      position: [snapshot.player.position[0], snapshot.player.position[1], snapshot.player.position[2]],
      yaw: snapshot.player.yaw,
      activeFormId: snapshot.player.activeFormId,
      integrity: snapshot.player.integrity,
      energy: snapshot.player.energy,
    },
    progression,
    factionStandings: { ...snapshot.factionStandings },
    world,
    telemetry: {
      elapsedSeconds: snapshot.telemetry.elapsedSeconds,
      distanceTravelled: snapshot.telemetry.distanceTravelled,
      boltsFired: snapshot.telemetry.boltsFired,
      topSpeed: snapshot.telemetry.topSpeed,
      biomesVisited: [...snapshot.telemetry.biomesVisited],
      derezzCount: snapshot.telemetry.derezzCount,
    },
  };
}

/** Derives a lightweight display summary from a full `GameSaveSnapshot`. */
export function toSaveSlotSummary(snapshot: GameSaveSnapshot): SaveSlotSummary {
  return {
    id: snapshot.id,
    name: snapshot.name,
    mode: snapshot.mode,
    kind: snapshot.kind,
    savedAtMs: snapshot.savedAtMs,
    biomeLabel: snapshot.biomeLabel,
    difficulty: sanitizeDifficultyId(snapshot.difficulty),
    allegianceFaction: sanitizeFactionId(snapshot.allegianceFaction, DEFAULT_ALLEGIANCE_FACTION),
    activeFormId: snapshot.player.activeFormId,
    unlockedCount: snapshot.progression.unlockedForms.length,
    quanta: snapshot.progression.quanta,
    integrity: snapshot.player.integrity,
    elapsedSeconds: snapshot.telemetry.elapsedSeconds,
    worldSeed: snapshot.world.worldSeed,
  };
}

/**
 * Returns `true` iff `slot` exists and its saved allegiance matches `selectedFaction`
 * (legacy saves missing `allegianceFaction` sanitize to `DEFAULT_ALLEGIANCE_FACTION`).
 */
export function doesSaveMatchAllegiance(
  slot: SaveSlotSummary | null | undefined,
  selectedFaction: FactionId,
): boolean {
  if (!slot) return false;
  return sanitizeFactionId(slot.allegianceFaction, DEFAULT_ALLEGIANCE_FACTION) === selectedFaction;
}

/**
 * Resolves which existing save slot (if any) clicking `NORMAL` or `ROGUE` on the Start Screen
 * should auto-resume. Only resumes when the saved slot's allegiance matches `selectedFaction`
 * so switching allegiance on the Start Screen or in the 3D Hangar starts a fresh run with the
 * player's chosen faction & vehicle instead of silently restoring an older faction's save.
 */
export function resolveTitleStartResumeSlot(
  mode: 'normal' | 'sandbox' | 'rogue',
  selectedFaction: FactionId,
  normalLatest: SaveSlotSummary | null,
  rogueSlot: SaveSlotSummary | null,
): SaveSlotSummary | null {
  if (mode === 'normal') {
    return doesSaveMatchAllegiance(normalLatest, selectedFaction) ? normalLatest : null;
  }
  if (mode === 'rogue') {
    return doesSaveMatchAllegiance(rogueSlot, selectedFaction) ? rogueSlot : null;
  }
  return null;
}

function sortNewestFirst(a: GameSaveSnapshot, b: GameSaveSnapshot): number {
  if (b.savedAtMs !== a.savedAtMs) return b.savedAtMs - a.savedAtMs;
  if (a.kind !== b.kind) return a.kind === 'manual' ? -1 : 1;
  return compareCodeUnits(a.id, b.id);
}

function compactSnapshotDeltaLog(snapshot: GameSaveSnapshot, stripSectors: boolean): void {
  if (stripSectors) {
    snapshot.world.deltaLog.sectors = [];
    return;
  }
  const compacted: SerializedSectorDeltaEntry[] = [];
  for (const sector of snapshot.world.deltaLog.sectors) {
    const entry: SerializedSectorDeltaEntry = {
      sx: sector.sx,
      sz: sector.sz,
      destroyedNodes: sector.destroyedNodes,
      destroyedPlates: sector.destroyedPlates,
      clearedParcels: sector.clearedParcels,
      builtStructures: [],
    };
    if (sector.graftedAdditions && sector.graftedAdditions.length > 0) {
      entry.graftedAdditions = sector.graftedAdditions;
    }
    if (
      entry.destroyedNodes.length > 0 ||
      entry.destroyedPlates.length > 0 ||
      entry.clearedParcels.length > 0 ||
      (entry.graftedAdditions !== undefined && entry.graftedAdditions.length > 0)
    ) {
      compacted.push(entry);
    }
  }
  snapshot.world.deltaLog.sectors = compacted;
}

/**
 * Unified persistence store for Glow saves (v2 per-slot storage architecture):
 * - Lightweight index (`glow.saves.index.v2`, < 4 KB) tracks slot summaries & sequence counter.
 * - Each save slot snapshot lives under its own isolated key (`glow.saves.slot.<id>.v2`).
 * - Automatically migrates legacy monolithic `glow.saves.v1` and `glow.rogueRun.v1` keys once.
 * - Normal mode: up to `MAX_NORMAL_MANUAL_SAVES` (12) named manual saves + 1 dedicated autosave.
 * - Rogue mode: strict Ironman single active save invariant (`listSlots('rogue').length <= 1`),
 *   where manual save replaces/removes any Rogue autosave, autosave replaces the single slot
 *   in place, and loading consumes (deletes) the slot by default.
 */
export class SaveSlotStore {
  private readonly storage: SaveStorageLike | null;
  private readonly indexKey: string;
  private readonly legacyStorageKey: string | null;
  private readonly legacyRogueKey: string;
  private readonly now: () => number;

  private normalAutosave: GameSaveSnapshot | null = null;
  private normalManuals: GameSaveSnapshot[] = [];
  private rogueSlot: GameSaveSnapshot | null = null;
  private nextSeq = 1;

  constructor(storageOrOptions?: SaveStorageLike | SaveSlotStoreOptions | null) {
    if (storageOrOptions === null) {
      this.storage = null;
      this.indexKey = SAVE_INDEX_STORAGE_KEY;
      this.legacyStorageKey = SAVE_SLOTS_STORAGE_KEY;
      this.legacyRogueKey = ROGUE_IRONMAN_STORAGE_KEY;
      this.now = () => Date.now();
    } else if (isSaveStorageLike(storageOrOptions)) {
      this.storage = storageOrOptions;
      this.indexKey = SAVE_INDEX_STORAGE_KEY;
      this.legacyStorageKey = SAVE_SLOTS_STORAGE_KEY;
      this.legacyRogueKey = ROGUE_IRONMAN_STORAGE_KEY;
      this.now = () => Date.now();
    } else {
      const opts = storageOrOptions ?? {};
      this.storage = opts.storage === undefined ? resolveBrowserStorage() : opts.storage;
      this.indexKey = opts.storageKey ?? SAVE_INDEX_STORAGE_KEY;
      this.legacyStorageKey =
        opts.legacyStorageKey !== undefined
          ? opts.legacyStorageKey
          : this.indexKey === SAVE_INDEX_STORAGE_KEY
            ? SAVE_SLOTS_STORAGE_KEY
            : null;
      this.legacyRogueKey = opts.legacyRogueKey ?? ROGUE_IRONMAN_STORAGE_KEY;
      this.now = opts.now ?? (() => Date.now());
    }

    this.loadFromStorage();
    this.migrateLegacyRogueIfPresent();
  }

  /**
   * Migrates a legacy `glow.rogueRun.v1` snapshot into the unified store if no Rogue save exists.
   * Returns `true` when a legacy snapshot was migrated.
   */
  migrateLegacyRogueIfPresent(): boolean {
    if (!this.storage || this.rogueSlot !== null) return false;
    const raw = this.safeGetItem(this.legacyRogueKey);
    if (!raw) return false;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return false;
    }

    if (!isRecord(parsed) || parsed['version'] !== 1) return false;
    const position = finiteTuple3(parsed['position']);
    const integrityRaw = parsed['integrity'];
    if (!position || !isFiniteNumber(integrityRaw) || integrityRaw < 0) return false;

    const quanta = nonNegativeNumber(parsed['quanta'], 0);
    const unlockedForms = sanitizeUnlockedFormList(parsed['unlockedForms']);
    const rawActive = parsed['activeFormId'];
    const activeFormId: MorphFormId =
      isFormId(rawActive) && unlockedForms.includes(rawActive) ? rawActive : 'cycle';
    const savedAtMs =
      isFiniteNumber(parsed['savedAt']) && parsed['savedAt'] >= 0 ? parsed['savedAt'] : this.now();

    const migrated: GameSaveSnapshot = {
      schemaVersion: 1,
      id: ROGUE_AUTOSAVE_ID,
      name: 'LEGACY IRONMAN',
      mode: 'rogue',
      kind: 'autosave',
      savedAtMs,
      biomeLabel: DEFAULT_BIOME_LABEL,
      difficulty: DEFAULT_DIFFICULTY,
      allegianceFaction: DEFAULT_ALLEGIANCE_FACTION,
      player: {
        position,
        yaw: isFiniteNumber(parsed['yaw']) ? parsed['yaw'] : 0,
        activeFormId,
        integrity: integrityRaw,
        energy: 100,
      },
      progression: {
        quanta,
        totalQuantaEarned: quanta,
        coreTiers: sanitizeCoreTierRecord(parsed['coreTiers']),
        overclocks: sanitizeOverclockRecord(parsed['overclocks']),
        unlockedForms,
        claimedSites: [],
      },
      factionStandings: sanitizeFactionStandings(parsed['factionStandings']),
      world: {
        worldSeed: 0,
        deltaLog: { sectors: [], grandPlans: [] },
        exploredSectors: [],
      },
      telemetry: {
        elapsedSeconds: 0,
        distanceTravelled: 0,
        boltsFired: 0,
        topSpeed: 0,
        biomesVisited: [],
        derezzCount: 0,
      },
    };

    const prevState = this.captureStateBackup();
    this.rogueSlot = migrated;
    const err = this.persistSlotWrite(migrated, []);
    if (err) {
      this.restoreStateBackup(prevState);
      return false;
    }

    this.safeRemoveItem(this.legacyRogueKey);
    return true;
  }

  saveManual(
    mode: SaveableGameMode,
    name: string,
    payload: SaveSnapshotPayload,
    overwriteSlotId?: string,
  ): SaveWriteResult {
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    const cleanPayload = sanitizePayload(payload);
    if (!cleanPayload) {
      return { ok: false, error: 'invalid_input' };
    }

    const savedAtMs = nonNegativeNumber(this.now(), 0);
    const prevState = this.captureStateBackup();

    if (mode === 'rogue') {
      const hadRogueAutosave = this.rogueSlot !== null && this.rogueSlot.kind === 'autosave';
      const removedIds =
        this.rogueSlot && this.rogueSlot.id !== ROGUE_MANUAL_ID ? [this.rogueSlot.id] : [];
      const cleanName = sanitizeSaveName(name, 'IRONMAN RUN');
      const snapshot: GameSaveSnapshot = {
        schemaVersion: 1,
        id: ROGUE_MANUAL_ID,
        name: cleanName,
        mode: 'rogue',
        kind: 'manual',
        savedAtMs,
        ...cleanPayload,
      };
      this.rogueSlot = snapshot;

      const err = this.persistSlotWrite(snapshot, removedIds);
      if (err) {
        this.restoreStateBackup(prevState);
        return { ok: false, error: err };
      }
      return {
        ok: true,
        slot: toSaveSlotSummary(this.rogueSlot),
        prunedAutosave: hadRogueAutosave,
      };
    }

    const cleanName = sanitizeSaveName(name, 'GRID RUN');
    let targetIdx = -1;
    if (overwriteSlotId) {
      targetIdx = this.normalManuals.findIndex((slot) => slot.id === overwriteSlotId);
    }
    if (targetIdx < 0) {
      const lower = cleanName.toLowerCase();
      targetIdx = this.normalManuals.findIndex((slot) => slot.name.toLowerCase() === lower);
    }

    let slotId: string;
    if (targetIdx >= 0) {
      slotId = this.normalManuals[targetIdx]!.id;
    } else {
      slotId = this.allocateNormalManualId(cleanName);
    }

    const snapshot: GameSaveSnapshot = {
      schemaVersion: 1,
      id: slotId,
      name: cleanName,
      mode: 'normal',
      kind: 'manual',
      savedAtMs,
      ...cleanPayload,
    };

    if (targetIdx >= 0) {
      this.normalManuals[targetIdx] = snapshot;
    } else {
      this.normalManuals.push(snapshot);
    }

    this.normalManuals.sort(sortNewestFirst);
    const evictedIds: string[] = [];
    while (this.normalManuals.length > MAX_NORMAL_MANUAL_SAVES) {
      const removed = this.normalManuals.pop();
      if (removed) evictedIds.push(removed.id);
    }

    const err = this.persistSlotWrite(snapshot, evictedIds);
    if (err) {
      this.restoreStateBackup(prevState);
      return { ok: false, error: err };
    }

    const saved = this.normalManuals.find((s) => s.id === slotId) ?? snapshot;
    return {
      ok: true,
      slot: toSaveSlotSummary(saved),
    };
  }

  saveAutosave(
    mode: SaveableGameMode,
    payload: SaveSnapshotPayload,
    runName?: string,
  ): SaveWriteResult {
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    const cleanPayload = sanitizePayload(payload);
    if (!cleanPayload) {
      return { ok: false, error: 'invalid_input' };
    }

    const savedAtMs = nonNegativeNumber(this.now(), 0);
    const prevState = this.captureStateBackup();

    if (mode === 'rogue') {
      const trimmedRunName = typeof runName === 'string' ? runName.trim() : '';
      const resolvedName =
        trimmedRunName.length > 0
          ? sanitizeSaveName(trimmedRunName, 'IRONMAN AUTOSAVE')
          : this.rogueSlot
            ? this.rogueSlot.name
            : 'IRONMAN AUTOSAVE';
      const removedIds =
        this.rogueSlot && this.rogueSlot.id !== ROGUE_AUTOSAVE_ID ? [this.rogueSlot.id] : [];

      const snapshot: GameSaveSnapshot = {
        schemaVersion: 1,
        id: ROGUE_AUTOSAVE_ID,
        name: resolvedName,
        mode: 'rogue',
        kind: 'autosave',
        savedAtMs,
        ...cleanPayload,
      };
      this.rogueSlot = snapshot;

      const err = this.persistSlotWrite(snapshot, removedIds);
      if (err) {
        this.restoreStateBackup(prevState);
        return { ok: false, error: err };
      }
      return {
        ok: true,
        slot: toSaveSlotSummary(this.rogueSlot),
      };
    }

    const snapshot: GameSaveSnapshot = {
      schemaVersion: 1,
      id: NORMAL_AUTOSAVE_ID,
      name: formatNormalAutosaveName(runName),
      mode: 'normal',
      kind: 'autosave',
      savedAtMs,
      ...cleanPayload,
    };
    this.normalAutosave = snapshot;

    const err = this.persistSlotWrite(snapshot, []);
    if (err) {
      this.restoreStateBackup(prevState);
      return { ok: false, error: err };
    }
    return {
      ok: true,
      slot: toSaveSlotSummary(this.normalAutosave),
    };
  }

  /**
   * Loads a saved snapshot by `id` as a deep clone.
   * For Rogue slots, `consumeIfRogue` defaults to `true` (authentic Ironman delete-on-load).
   * Normal slots are never deleted on load.
   */
  loadSlot(id: string, options: LoadSlotOptions = {}): GameSaveSnapshot | null {
    const slot = this.findSlotRef(id);
    if (!slot) return null;
    if (slot.mode === 'rogue' && (options.consumeIfRogue ?? true)) {
      return this.consumeRogueSave();
    }
    return cloneSnapshot(slot);
  }

  /**
   * Authentic Ironman delete-on-load: returns a deep clone of the single active Rogue save
   * and immediately deletes its per-slot key from storage.
   */
  consumeRogueSave(): GameSaveSnapshot | null {
    if (!this.rogueSlot) return null;
    const id = this.rogueSlot.id;
    const copy = cloneSnapshot(this.rogueSlot);
    this.rogueSlot = null;
    this.safeRemoveItem(getSaveSlotStorageKey(id));
    this.persistIndexBestEffort();
    return copy;
  }

  /** Immediately deletes the single Rogue save (manual or autosave) and its storage keys on permadeath or fresh restart. */
  wipeRogueSave(): void {
    const prevId = this.rogueSlot?.id ?? null;
    this.rogueSlot = null;
    this.safeRemoveItem(getSaveSlotStorageKey(ROGUE_MANUAL_ID));
    this.safeRemoveItem(getSaveSlotStorageKey(ROGUE_AUTOSAVE_ID));
    if (prevId && prevId !== ROGUE_MANUAL_ID && prevId !== ROGUE_AUTOSAVE_ID) {
      this.safeRemoveItem(getSaveSlotStorageKey(prevId));
    }
    if (prevId !== null) {
      this.persistIndexBestEffort();
    }
    this.safeRemoveItem(this.legacyRogueKey);
  }

  deleteSlot(id: string): boolean {
    if (this.rogueSlot && this.rogueSlot.id === id) {
      this.rogueSlot = null;
      this.safeRemoveItem(getSaveSlotStorageKey(id));
      this.persistIndexBestEffort();
      return true;
    }
    if (this.normalAutosave && this.normalAutosave.id === id) {
      this.normalAutosave = null;
      this.safeRemoveItem(getSaveSlotStorageKey(id));
      this.persistIndexBestEffort();
      return true;
    }
    const idx = this.normalManuals.findIndex((slot) => slot.id === id);
    if (idx >= 0) {
      this.normalManuals.splice(idx, 1);
      this.safeRemoveItem(getSaveSlotStorageKey(id));
      this.persistIndexBestEffort();
      return true;
    }
    return false;
  }

  listSlots(mode?: SaveableGameMode): SaveSlotSummary[] {
    const collected: GameSaveSnapshot[] = [];
    if (!mode || mode === 'normal') {
      if (this.normalAutosave) collected.push(this.normalAutosave);
      collected.push(...this.normalManuals);
    }
    if (!mode || mode === 'rogue') {
      if (this.rogueSlot) collected.push(this.rogueSlot);
    }
    collected.sort(sortNewestFirst);
    return collected.map(toSaveSlotSummary);
  }

  getSlotSummary(id: string): SaveSlotSummary | null {
    const slot = this.findSlotRef(id);
    return slot ? toSaveSlotSummary(slot) : null;
  }

  getRogueSaveSummary(): SaveSlotSummary | null {
    return this.rogueSlot ? toSaveSlotSummary(this.rogueSlot) : null;
  }

  hasRogueSave(): boolean {
    return this.rogueSlot !== null;
  }

  hasRogueAutosave(): boolean {
    return this.rogueSlot !== null && this.rogueSlot.kind === 'autosave';
  }

  hasNormalSaves(): boolean {
    return this.normalAutosave !== null || this.normalManuals.length > 0;
  }

  getLatestSlot(mode: SaveableGameMode): SaveSlotSummary | null {
    const slots = this.listSlots(mode);
    return slots[0] ?? null;
  }

  clearAll(): void {
    const keysToRemove = new Set<string>([
      getSaveSlotStorageKey(NORMAL_AUTOSAVE_ID),
      getSaveSlotStorageKey(ROGUE_MANUAL_ID),
      getSaveSlotStorageKey(ROGUE_AUTOSAVE_ID),
    ]);
    for (const slot of this.getAllSlotRefs()) {
      keysToRemove.add(getSaveSlotStorageKey(slot.id));
    }

    this.normalAutosave = null;
    this.normalManuals = [];
    this.rogueSlot = null;
    this.nextSeq = 1;

    for (const key of keysToRemove) {
      this.safeRemoveItem(key);
    }
    this.safeRemoveItem(this.indexKey);
    if (this.legacyStorageKey) {
      this.safeRemoveItem(this.legacyStorageKey);
    }
  }

  private getAllSlotRefs(): GameSaveSnapshot[] {
    const out: GameSaveSnapshot[] = [];
    if (this.normalAutosave) out.push(this.normalAutosave);
    out.push(...this.normalManuals);
    if (this.rogueSlot) out.push(this.rogueSlot);
    return out;
  }

  private safeGetItem(key: string): string | null {
    if (!this.storage) return null;
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  private safeSetItem(key: string, value: string): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(key, value);
    } catch {
      // Ignore best-effort rollback/cleanup errors
    }
  }

  private safeRemoveItem(key: string): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(key);
    } catch {
      // Ignore restricted storage removal errors
    }
  }

  private allocateNormalManualId(name: string): string {
    const slug = slugifyName(name);
    let candidate = `normal-manual-${slug}-${this.nextSeq}`;
    this.nextSeq += 1;
    while (this.normalManuals.some((slot) => slot.id === candidate)) {
      candidate = `normal-manual-${slug}-${this.nextSeq}`;
      this.nextSeq += 1;
    }
    return candidate;
  }

  private captureStateBackup(): PersistedSaveEnvelope {
    return {
      schemaVersion: 1,
      nextSeq: this.nextSeq,
      normalAutosave: this.normalAutosave ? cloneSnapshot(this.normalAutosave) : null,
      normalManuals: this.normalManuals.map(cloneSnapshot),
      rogueSlot: this.rogueSlot ? cloneSnapshot(this.rogueSlot) : null,
    };
  }

  private restoreStateBackup(backup: PersistedSaveEnvelope): void {
    this.nextSeq = backup.nextSeq;
    this.normalAutosave = backup.normalAutosave;
    this.normalManuals = backup.normalManuals;
    this.rogueSlot = backup.rogueSlot;
  }

  private serializeIndex(): string {
    const index: PersistedSaveIndexV2 = {
      schemaVersion: 2,
      nextSeq: this.nextSeq,
      slots: this.listSlots(),
    };
    return JSON.stringify(index);
  }

  private persistIndexBestEffort(): void {
    if (!this.storage) return;
    this.safeSetItem(this.indexKey, this.serializeIndex());
  }

  private writeTargetAndIndex(targetSlot: GameSaveSnapshot): SaveWriteError | null {
    if (!this.storage) return null;
    try {
      this.storage.setItem(getSaveSlotStorageKey(targetSlot.id), JSON.stringify(targetSlot));
      this.storage.setItem(this.indexKey, this.serializeIndex());
      return null;
    } catch (err) {
      return isQuotaError(err) ? 'quota_exceeded' : 'storage_unavailable';
    }
  }

  /**
   * Persists a single slot under its dedicated `v2` key + updates the lightweight index.
   * On `QuotaExceededError`:
   *   1. Never wipes or mutates other slots' `sectors`!
   *   2. First compacts ONLY the incoming slot (preserving `graftedAdditions`, `grandPlans`, `relayGatesSilenced`).
   *   3. If still over quota, loop-evicts the oldest Normal manual slot (never the target slot or Rogue slot),
   *      removing its per-slot key and retrying after each eviction.
   *   4. If still over quota after evicting all other Normal manuals, rolls back storage cleanly.
   */
  private persistSlotWrite(
    targetSlot: GameSaveSnapshot,
    removedSlotIds: readonly string[],
  ): SaveWriteError | null {
    if (!this.storage) return null;

    const targetKey = getSaveSlotStorageKey(targetSlot.id);
    const prevIndexRaw = this.safeGetItem(this.indexKey);
    const prevTargetRaw = this.safeGetItem(targetKey);
    const removedBackups: Array<[string, string | null]> = [];

    for (const rid of removedSlotIds) {
      if (rid === targetSlot.id) continue;
      const rKey = getSaveSlotStorageKey(rid);
      removedBackups.push([rKey, this.safeGetItem(rKey)]);
      this.safeRemoveItem(rKey);
    }

    const rollbackStorage = (): void => {
      if (prevTargetRaw === null) {
        this.safeRemoveItem(targetKey);
      }
      for (const [key, value] of removedBackups) {
        if (value !== null) {
          this.safeSetItem(key, value);
        }
      }
      if (prevTargetRaw !== null) {
        this.safeSetItem(targetKey, prevTargetRaw);
      }
      if (prevIndexRaw !== null) {
        this.safeSetItem(this.indexKey, prevIndexRaw);
      } else {
        this.safeRemoveItem(this.indexKey);
      }
    };

    const firstErr = this.writeTargetAndIndex(targetSlot);
    if (firstErr === null) return null;
    if (firstErr !== 'quota_exceeded') {
      rollbackStorage();
      return firstErr;
    }

    // Step 1: Compact ONLY the incoming slot's redundant data (preserving graftedAdditions, grandPlans, relayGatesSilenced)
    compactSnapshotDeltaLog(targetSlot, false);
    const compactErr = this.writeTargetAndIndex(targetSlot);
    if (compactErr === null) return null;
    if (compactErr !== 'quota_exceeded') {
      rollbackStorage();
      return compactErr;
    }

    // Step 2: Evict oldest Normal manual slots in a loop (never evicting targetSlot or Rogue slot)
    while (true) {
      const oldestIdx = this.findOldestNormalManualIndex(targetSlot.id);
      if (oldestIdx < 0) break;

      const [evicted] = this.normalManuals.splice(oldestIdx, 1);
      if (evicted) {
        const eKey = getSaveSlotStorageKey(evicted.id);
        removedBackups.push([eKey, this.safeGetItem(eKey)]);
        this.safeRemoveItem(eKey);
      }

      const retryErr = this.writeTargetAndIndex(targetSlot);
      if (retryErr === null) return null;
      if (retryErr !== 'quota_exceeded') {
        rollbackStorage();
        return retryErr;
      }
    }

    // Step 3: Still over quota — roll back storage cleanly so no prior slots are lost
    rollbackStorage();
    return 'quota_exceeded';
  }

  private findOldestNormalManualIndex(excludeId: string): number {
    let oldestIdx = -1;
    let oldestTime = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.normalManuals.length; i++) {
      const slot = this.normalManuals[i]!;
      if (slot.id === excludeId) continue;
      if (
        slot.savedAtMs < oldestTime ||
        (slot.savedAtMs === oldestTime &&
          oldestIdx >= 0 &&
          compareCodeUnits(slot.id, this.normalManuals[oldestIdx]!.id) < 0)
      ) {
        oldestTime = slot.savedAtMs;
        oldestIdx = i;
      }
    }
    return oldestIdx;
  }

  private findSlotRef(id: string): GameSaveSnapshot | null {
    if (this.rogueSlot && this.rogueSlot.id === id) return this.rogueSlot;
    if (this.normalAutosave && this.normalAutosave.id === id) return this.normalAutosave;
    return this.normalManuals.find((s) => s.id === id) ?? null;
  }

  private applyLoadedSlots(
    normalAutoCandidates: GameSaveSnapshot[],
    manuals: GameSaveSnapshot[],
    rogueCandidates: GameSaveSnapshot[],
  ): void {
    if (normalAutoCandidates.length > 0) {
      normalAutoCandidates.sort(sortNewestFirst);
      const winner = normalAutoCandidates[0]!;
      winner.id = NORMAL_AUTOSAVE_ID;
      this.normalAutosave = winner;
    }

    manuals.sort(sortNewestFirst);
    if (manuals.length > MAX_NORMAL_MANUAL_SAVES) {
      manuals.length = MAX_NORMAL_MANUAL_SAVES;
    }
    this.normalManuals = manuals;

    if (rogueCandidates.length > 0) {
      rogueCandidates.sort(sortNewestFirst);
      const winner = rogueCandidates[0]!;
      winner.id = winner.kind === 'manual' ? ROGUE_MANUAL_ID : ROGUE_AUTOSAVE_ID;
      this.rogueSlot = winner;
    }
  }

  private loadFromStorage(): void {
    if (!this.storage) return;

    const indexRaw = this.safeGetItem(this.indexKey);
    if (indexRaw !== null) {
      this.loadV2IndexAndSlots(indexRaw);
      return;
    }

    if (this.legacyStorageKey) {
      const legacyRaw = this.safeGetItem(this.legacyStorageKey);
      if (legacyRaw !== null) {
        this.loadAndMigrateLegacyV1(legacyRaw);
      }
    }
  }

  private loadV2IndexAndSlots(indexRaw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(indexRaw) as unknown;
    } catch {
      return;
    }
    if (!isRecord(parsed) || parsed['schemaVersion'] !== 2) return;

    const nextSeqRaw = parsed['nextSeq'];
    if (isFiniteNumber(nextSeqRaw) && nextSeqRaw >= 1) {
      this.nextSeq = Math.floor(nextSeqRaw);
    }

    const normalAutoCandidates: GameSaveSnapshot[] = [];
    const manuals: GameSaveSnapshot[] = [];
    const rogueCandidates: GameSaveSnapshot[] = [];
    const seenIds = new Set<string>();

    if (Array.isArray(parsed['slots'])) {
      for (const entry of parsed['slots']) {
        if (!isRecord(entry) || typeof entry['id'] !== 'string') continue;
        const id = entry['id'].trim();
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);

        const slotRaw = this.safeGetItem(getSaveSlotStorageKey(id));
        if (!slotRaw) continue;
        let slotParsed: unknown;
        try {
          slotParsed = JSON.parse(slotRaw) as unknown;
        } catch {
          continue;
        }
        const clean = sanitizeSnapshot(slotParsed);
        if (!clean) continue;

        if (clean.mode === 'rogue') {
          rogueCandidates.push(clean);
        } else if (clean.kind === 'autosave') {
          normalAutoCandidates.push(clean);
        } else {
          manuals.push(clean);
        }
      }
    }

    this.applyLoadedSlots(normalAutoCandidates, manuals, rogueCandidates);
  }

  private loadAndMigrateLegacyV1(legacyRaw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(legacyRaw) as unknown;
    } catch {
      return;
    }
    if (!isRecord(parsed) || parsed['schemaVersion'] !== 1) return;

    const nextSeqRaw = parsed['nextSeq'];
    if (isFiniteNumber(nextSeqRaw) && nextSeqRaw >= 1) {
      this.nextSeq = Math.floor(nextSeqRaw);
    }

    const normalAutoCandidates: GameSaveSnapshot[] = [];
    const normalAuto = sanitizeSnapshot(parsed['normalAutosave']);
    if (normalAuto && normalAuto.mode === 'normal' && normalAuto.kind === 'autosave') {
      normalAutoCandidates.push(normalAuto);
    }

    const manuals: GameSaveSnapshot[] = [];
    const seenIds = new Set<string>();
    if (Array.isArray(parsed['normalManuals'])) {
      for (const item of parsed['normalManuals']) {
        const clean = sanitizeSnapshot(item);
        if (!clean || clean.mode !== 'normal' || clean.kind !== 'manual') continue;
        if (seenIds.has(clean.id)) continue;
        seenIds.add(clean.id);
        manuals.push(clean);
      }
    }

    const rogueCandidates: GameSaveSnapshot[] = [];
    const singleRogue = sanitizeSnapshot(parsed['rogueSlot']);
    if (singleRogue && singleRogue.mode === 'rogue') {
      rogueCandidates.push(singleRogue);
    }
    if (Array.isArray(parsed['rogueSlots'])) {
      for (const item of parsed['rogueSlots']) {
        const clean = sanitizeSnapshot(item);
        if (clean && clean.mode === 'rogue') {
          rogueCandidates.push(clean);
        }
      }
    }

    this.applyLoadedSlots(normalAutoCandidates, manuals, rogueCandidates);
    this.migrateLoadedV1ToV2(legacyRaw);
  }

  private migrateLoadedV1ToV2(legacyRaw: string): void {
    if (!this.storage || !this.legacyStorageKey) return;
    const allSlots = this.getAllSlotRefs();

    const writeAllV2 = (): boolean => {
      try {
        for (const slot of allSlots) {
          this.storage!.setItem(getSaveSlotStorageKey(slot.id), JSON.stringify(slot));
        }
        this.storage!.setItem(this.indexKey, this.serializeIndex());
        return true;
      } catch {
        return false;
      }
    };

    if (writeAllV2()) {
      this.safeRemoveItem(this.legacyStorageKey);
      return;
    }

    // If monolithic v1 blob itself crowded the quota, remove v1 and retry; restore v1 on failure.
    this.safeRemoveItem(this.legacyStorageKey);
    if (writeAllV2()) {
      return;
    }

    for (const slot of allSlots) {
      this.safeRemoveItem(getSaveSlotStorageKey(slot.id));
    }
    this.safeRemoveItem(this.indexKey);
    this.safeSetItem(this.legacyStorageKey, legacyRaw);
  }
}
