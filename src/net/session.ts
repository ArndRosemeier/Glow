import type { GameMode, PlayerFormId } from '../player/types.ts';
import {
  isMultiplayerConfigured,
  loadCallsign,
  normalizeRoomCode,
  readGameHubConfig,
  saveCallsign,
  type GameHubConfig,
} from './config.ts';
import {
  connect,
  type ConnectOptions,
  type GameHub,
  type PlayerInfo,
  type RoomSummary,
} from './gamehub.ts';
import {
  ALL_MATCH_MODE_IDS,
  decodeAiPoseBatch,
  decodePosePacket,
  encodeAiPoseBatch,
  encodePosePacket,
  GLOW_PROTOCOL_VERSION,
  isWorldDeltaEmpty,
  MAX_AI_PILOTS,
  mergeWorldDeltas,
  netClockNow,
  POSE_PACKET_KIND,
  POSE_PACKET_KIND_AI_BATCH,
  wrapSignedAngle,
  type AiPoseBatchEntry,
  type GlowClientMsg,
  type GlowWeaponKind,
  type GlowWorldDelta,
  type GlowWorldSnapshot,
  type MatchModeId,
  type PilotHitWeaponKind,
  type PosePacket,
} from './protocol.ts';

export type NetConnectionStatus = 'offline' | 'connecting' | 'connected' | 'in_room' | 'error';

export interface RemotePilotSummary {
  readonly id: number;
  readonly name: string;
  readonly isHost: boolean;
  readonly isLocal: boolean;
}

export interface GlowRoomMeta {
  readonly mode: GameMode;
  readonly worldSeed: number;
  readonly protocolVersion: 1;
  readonly matchMode?: MatchModeId;
  readonly aiPilotCount?: number;
  readonly pvpSparring?: boolean;
}

export interface CreateGlowRoomOptions {
  readonly name?: string;
  readonly isPublic?: boolean;
  readonly mode: GameMode;
  readonly worldSeed: number;
  readonly maxPlayers?: number;
  readonly matchMode?: MatchModeId;
  readonly aiPilotCount?: number;
  readonly pvpSparring?: boolean;
}

export interface GlowNetSessionCallbacks {
  onStatusChange?: (status: NetConnectionStatus, errorMessage?: string | null) => void;
  onLobbyRooms?: (rooms: RoomSummary[]) => void;
  onRoomJoined?: (room: RoomSummary, meta: GlowRoomMeta | null, isHost: boolean) => void;
  onRoomLeft?: () => void;
  onRosterChange?: (roster: RemotePilotSummary[]) => void;
  onPlayerJoined?: (player: PlayerInfo) => void;
  onPlayerLeft?: (playerId: number) => void;
  onHostMigrated?: (isNowHost: boolean, hostId: number) => void;
  onSnapshotReceived?: (snapshot: GlowWorldSnapshot, seq: number) => void;
  onDeltaReceived?: (delta: GlowWorldDelta, seq: number) => void;
  onPoseReceived?: (playerId: number, pose: PosePacket) => void;
  onClientMsgReceived?: (playerId: number, msg: GlowClientMsg) => void;
  getSnapshot?: () => GlowWorldSnapshot | null;
}

export type GameHubFactory = (
  options: ConnectOptions,
) => GameHub<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>;

export interface GlowNetSessionOptions {
  config?: GameHubConfig;
  callsign?: string;
  hubFactory?: GameHubFactory;
  now?: () => number;
  callbacks?: GlowNetSessionCallbacks;
  /** Pose publish interval while moving (default 50ms = 20 Hz). */
  movingPoseIntervalMs?: number;
  /** Pose publish interval while stationary (default 200ms = 5 Hz). */
  stationaryPoseIntervalMs?: number;
  /** Host AI pose batch publish interval (default 55ms ≈ 18 Hz). */
  aiPoseBatchIntervalMs?: number;
  /** Host incremental delta batch flush interval (default 100ms = 10 Hz). */
  deltaFlushIntervalMs?: number;
  /** Periodic dirty snapshot refresh interval while host (default 10_000ms). */
  snapshotRefreshIntervalMs?: number;
}

const DEFAULT_MOVING_POSE_INTERVAL_MS = 50;
const DEFAULT_STATIONARY_POSE_INTERVAL_MS = 200;
const DEFAULT_AI_POSE_BATCH_INTERVAL_MS = 55;
const DEFAULT_DELTA_FLUSH_INTERVAL_MS = 100;
const DEFAULT_SNAPSHOT_REFRESH_INTERVAL_MS = 10_000;
const DEFAULT_MAX_PLAYERS = 8;

const STATIONARY_SPEED_SQ = 0.04; // 0.2 m/s
const POSITION_EPS_SQ = 0.0025; // 0.05 m
const ANGLE_EPS = 0.015; // ~0.86 deg

export function parseGlowRoomMeta(meta: unknown): GlowRoomMeta | null {
  if (!meta || typeof meta !== 'object') return null;
  const obj = meta as Record<string, unknown>;
  const modeRaw = obj['mode'];
  const mode: GameMode =
    modeRaw === 'normal' || modeRaw === 'sandbox' || modeRaw === 'rogue' ? modeRaw : 'normal';
  const seedRaw = obj['worldSeed'];
  const worldSeed =
    typeof seedRaw === 'number' && Number.isFinite(seedRaw) ? Math.floor(seedRaw) : 0;

  const matchModeRaw = obj['matchMode'];
  const matchMode =
    typeof matchModeRaw === 'string' &&
    (ALL_MATCH_MODE_IDS as readonly string[]).includes(matchModeRaw)
      ? (matchModeRaw as MatchModeId)
      : undefined;

  const aiCountRaw = obj['aiPilotCount'];
  const aiPilotCount =
    typeof aiCountRaw === 'number' && Number.isFinite(aiCountRaw)
      ? Math.max(0, Math.min(MAX_AI_PILOTS, Math.floor(aiCountRaw)))
      : undefined;

  const pvpSparring =
    typeof obj['pvpSparring'] === 'boolean' ? obj['pvpSparring'] : undefined;

  return {
    mode,
    worldSeed,
    protocolVersion: GLOW_PROTOCOL_VERSION,
    ...(matchMode !== undefined ? { matchMode } : {}),
    ...(aiPilotCount !== undefined ? { aiPilotCount } : {}),
    ...(pvpSparring !== undefined ? { pvpSparring } : {}),
  };
}

function defaultClockNow(): number {
  return netClockNow();
}

function angleDeltaAbs(a: number, b: number): number {
  return Math.abs(wrapSignedAngle(a - b));
}

/**
 * Authoritative multiplayer session controller wrapping `GameHub`.
 * Provides offline-safe startup, 20 Hz / 5 Hz adaptive binary pose streaming,
 * ~18 Hz host-authoritative AI pose batches, 10 Hz host delta batching,
 * snapshot replay/refresh, and automatic host migration.
 */
export class GlowNetSession {
  private readonly config: GameHubConfig;
  private readonly hubFactory: GameHubFactory;
  private readonly now: () => number;
  private readonly callbacks: GlowNetSessionCallbacks;
  private readonly movingPoseIntervalMs: number;
  private readonly stationaryPoseIntervalMs: number;
  private readonly aiPoseBatchIntervalMs: number;
  private readonly deltaFlushIntervalMs: number;
  private readonly snapshotRefreshIntervalMs: number;

  private _callsign: string;
  private status: NetConnectionStatus = 'offline';
  private lastError: string | null = null;
  private hub: GameHub<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg> | null = null;
  private connectPromise: Promise<boolean> | null = null;
  private unsubHubHandlers: Array<() => void> = [];
  private unsubLobby: (() => void) | null = null;
  private wantLobbyWatch = false;
  private _lobbyRooms: RoomSummary[] = [];

  private wasHost = false;
  private lastPoseSentMs = -Infinity;
  private lastSentPose: PosePacket | null = null;
  private lastAiBatchSentMs = -Infinity;
  private aiBatchSeq = 0;

  private pendingDelta: GlowWorldDelta = {};
  private lastDeltaFlushMs = -Infinity;
  private snapshotDirty = false;
  private lastSnapshotSentMs = -Infinity;
  private initialSnapshotRoomId: string | null = null;

  constructor(options: GlowNetSessionOptions = {}) {
    this.config = options.config ?? readGameHubConfig();
    this.hubFactory = options.hubFactory ?? connect;
    this.now = options.now ?? defaultClockNow;
    this.callbacks = options.callbacks ?? {};
    this._callsign = options.callsign ? saveCallsign(options.callsign) : loadCallsign();

    this.movingPoseIntervalMs = options.movingPoseIntervalMs ?? DEFAULT_MOVING_POSE_INTERVAL_MS;
    this.stationaryPoseIntervalMs =
      options.stationaryPoseIntervalMs ?? DEFAULT_STATIONARY_POSE_INTERVAL_MS;
    this.aiPoseBatchIntervalMs =
      options.aiPoseBatchIntervalMs ?? DEFAULT_AI_POSE_BATCH_INTERVAL_MS;
    this.deltaFlushIntervalMs = options.deltaFlushIntervalMs ?? DEFAULT_DELTA_FLUSH_INTERVAL_MS;
    this.snapshotRefreshIntervalMs =
      options.snapshotRefreshIntervalMs ?? DEFAULT_SNAPSHOT_REFRESH_INTERVAL_MS;
  }

  getConfig(): GameHubConfig {
    return this.config;
  }

  isConfigured(): boolean {
    return isMultiplayerConfigured(this.config);
  }

  getStatus(): NetConnectionStatus {
    return this.status;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  get callsign(): string {
    return this._callsign;
  }

  get room(): RoomSummary | null {
    return this.hub?.room ?? null;
  }

  get roomCode(): string | null {
    return this.hub?.room?.id ?? null;
  }

  get playerId(): number | null {
    return this.hub?.you ?? null;
  }

  get hostId(): number | null {
    return this.hub?.host ?? null;
  }

  get lobbyRooms(): readonly RoomSummary[] {
    return this._lobbyRooms;
  }

  isInRoom(): boolean {
    return this.status === 'in_room' && this.hub !== null && this.hub.room !== null;
  }

  isHost(): boolean {
    return this.isInRoom() && this.hub !== null && this.hub.isHost;
  }

  setCallsign(name: string): string {
    this._callsign = saveCallsign(name);
    return this._callsign;
  }

  getRoster(): RemotePilotSummary[] {
    if (!this.hub || !this.hub.room) return [];
    const hostId = this.hub.host;
    const you = this.hub.you;
    return this.hub.players.map((p) => ({
      id: p.id,
      name: p.name,
      isHost: hostId !== null && p.id === hostId,
      isLocal: you !== null && p.id === you,
    }));
  }

  /**
   * Connects to GameHub if configured. When unconfigured or unreachable, transitions cleanly
   * to `'offline'` and resolves `false` with zero unhandled promise rejections.
   */
  async connect(): Promise<boolean> {
    if (!this.isConfigured()) {
      this.setStatus('offline', null);
      return false;
    }

    if (this.hub && (this.status === 'connected' || this.status === 'in_room')) {
      return true;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.setStatus('connecting', null);

    const run = async (): Promise<boolean> => {
      let hub: GameHub<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>;
      try {
        hub = this.hubFactory({
          url: this.config.serverUrl,
          app: this.config.appId,
          appKey: this.config.appKey || undefined,
          access: this.config.access,
          name: this._callsign,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to initialize GameHub transport';
        this.teardownHub();
        this.setStatus('offline', message);
        return false;
      }

      this.hub = hub;
      this.bindHubEvents(hub);

      try {
        await hub.ready;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'GameHub connection failed';
        if (this.hub === hub) {
          this.teardownHub();
          this.setStatus('offline', message);
        }
        return false;
      }

      if (this.hub !== hub) {
        return false;
      }

      this.setStatus(hub.room ? 'in_room' : 'connected', null);
      if (this.wantLobbyWatch) {
        this.startLobbyWatch();
      }
      return true;
    };

    const promise = run().finally(() => {
      if (this.connectPromise === promise) {
        this.connectPromise = null;
      }
    });
    this.connectPromise = promise;
    return promise;
  }

  disconnect(): void {
    const wasInRoom = this.isInRoom();
    this.wantLobbyWatch = false;
    this._lobbyRooms = [];
    this.resetRoomRuntimeState();
    this.teardownHub();
    this.setStatus('offline', null);
    if (wasInRoom) {
      this.callbacks.onRoomLeft?.();
      this.callbacks.onRosterChange?.([]);
    }
  }

  watchLobby(on: boolean): void {
    this.wantLobbyWatch = on;
    if (on) {
      if (this.hub && (this.status === 'connected' || this.status === 'in_room')) {
        this.startLobbyWatch();
      }
    } else {
      this.stopLobbyWatch();
    }
  }

  async listRooms(): Promise<RoomSummary[]> {
    if (!this.hub || (this.status !== 'connected' && this.status !== 'in_room')) {
      return [];
    }
    try {
      const rooms = await this.hub.listRooms();
      this._lobbyRooms = rooms;
      this.callbacks.onLobbyRooms?.(rooms);
      return rooms;
    } catch {
      return [];
    }
  }

  async createRoom(opts: CreateGlowRoomOptions): Promise<RoomSummary | null> {
    const ok = await this.connect();
    if (!ok || !this.hub) return null;

    const roomName = (opts.name ?? '').trim() || `${this._callsign}'S GRID`;
    const meta: GlowRoomMeta = {
      mode: opts.mode,
      worldSeed: Math.floor(opts.worldSeed),
      protocolVersion: GLOW_PROTOCOL_VERSION,
      ...(opts.matchMode !== undefined ? { matchMode: opts.matchMode } : {}),
      ...(opts.aiPilotCount !== undefined
        ? { aiPilotCount: Math.max(0, Math.min(MAX_AI_PILOTS, Math.floor(opts.aiPilotCount))) }
        : {}),
      ...(opts.pvpSparring !== undefined ? { pvpSparring: opts.pvpSparring } : {}),
    };

    try {
      const room = await this.hub.create({
        name: roomName,
        public: opts.isPublic ?? true,
        maxPlayers: opts.maxPlayers ?? DEFAULT_MAX_PLAYERS,
        meta,
      });

      this.lastError = null;
      if (this.status !== 'in_room') {
        this.wasHost = this.hub.isHost;
        this.setStatus('in_room', null);
      }
      if (this.hub.isHost && this.initialSnapshotRoomId !== room.id) {
        this.initialSnapshotRoomId = room.id;
        this.publishSnapshot();
      }
      return room;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create room';
      this.lastError = message;
      this.callbacks.onStatusChange?.(this.status, message);
      return null;
    }
  }

  async joinRoom(code: string): Promise<RoomSummary | null> {
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      this.lastError = 'Invalid room code (4–12 letters/digits)';
      this.callbacks.onStatusChange?.(this.status, this.lastError);
      return null;
    }

    const ok = await this.connect();
    if (!ok || !this.hub) return null;

    try {
      const room = await this.hub.join(normalized);
      this.lastError = null;
      if (this.status !== 'in_room') {
        this.wasHost = this.hub.isHost;
        this.setStatus('in_room', null);
      }
      return room;
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not join room ${normalized}`;
      this.lastError = message;
      this.callbacks.onStatusChange?.(this.status, message);
      return null;
    }
  }

  async leaveRoom(): Promise<void> {
    const hub = this.hub;
    const wasInRoom = this.isInRoom();
    this.resetRoomRuntimeState();

    if (hub && hub.room) {
      try {
        await hub.leave();
      } catch {
        // Leave cleanup proceeds regardless of socket close race
      }
    }

    if (this.hub === hub && hub !== null) {
      this.setStatus('connected', null);
    } else {
      this.setStatus('offline', null);
    }

    if (wasInRoom) {
      this.callbacks.onRoomLeft?.();
      this.callbacks.onRosterChange?.([]);
    }
  }

  /**
   * Sends the local player's 44-byte binary pose frame, throttled to 20 Hz (50 ms) while moving
   * and 5 Hz (200 ms) while stationary. Returns `true` when a packet was transmitted.
   */
  sendLocalPose(pose: PosePacket, nowMs = this.now()): boolean {
    if (!this.isInRoom() || !this.hub) return false;

    const moving = this.isPoseMovingOrChanged(pose);
    const interval = moving ? this.movingPoseIntervalMs : this.stationaryPoseIntervalMs;
    if (nowMs - this.lastPoseSentMs < interval) {
      return false;
    }

    this.hub.sendBinary(encodePosePacket(pose));
    this.lastPoseSentMs = nowMs;
    this.lastSentPose = { ...pose };
    return true;
  }

  /**
   * Host-only batched AI pilot binary pose stream, throttled to ~18 Hz (55 ms).
   * Non-host callers and empty batches are ignored cleanly.
   */
  sendAiPoseBatch(entries: ReadonlyArray<AiPoseBatchEntry>, nowMs = this.now()): boolean {
    if (!this.isHost() || !this.hub || entries.length === 0) return false;
    if (nowMs - this.lastAiBatchSentMs < this.aiPoseBatchIntervalMs) {
      return false;
    }

    const packet = encodeAiPoseBatch(entries, this.aiBatchSeq++ & 0xffff);
    if (packet.byteLength <= 4) return false;
    this.hub.sendBinary(packet);
    this.lastAiBatchSentMs = nowMs;
    return true;
  }

  broadcastMorph(
    formId: PlayerFormId,
    pos: [number, number, number],
    actorPilotId?: number,
  ): boolean {
    return this.broadcastRoomMsg({
      type: 'morph',
      formId,
      pos,
      ...(actorPilotId !== undefined ? { actorPilotId } : {}),
    });
  }

  broadcastWeaponFire(
    weapon: GlowWeaponKind,
    origin: [number, number, number],
    dir: [number, number, number],
    formId: PlayerFormId,
    actorPilotId?: number,
  ): boolean {
    return this.broadcastRoomMsg({
      type: 'weapon_fire',
      weapon,
      origin,
      dir,
      formId,
      ...(actorPilotId !== undefined ? { actorPilotId } : {}),
    });
  }

  sendStructureHit(
    structureId: string,
    sx: number,
    sz: number,
    damage: number,
    point: [number, number, number],
    dir: [number, number, number],
  ): boolean {
    return this.sendToHost({
      type: 'structure_hit',
      structureId,
      sx,
      sz,
      damage,
      point,
      dir,
    });
  }

  sendPilotHit(
    targetPilotId: number,
    attackerPilotId: number,
    weapon: PilotHitWeaponKind,
    damage: number,
    point: [number, number, number],
    dir: [number, number, number],
    bankShot = false,
  ): boolean {
    return this.sendToHost({
      type: 'pilot_hit',
      targetPilotId,
      attackerPilotId,
      weapon,
      damage,
      ...(bankShot ? { bankShot: true } : {}),
      point,
      dir,
    });
  }

  /** Host-only: delivers authoritative incoming PvP/Faction War hit damage to a remote human victim. */
  sendHostPilotHit(
    targetPilotId: number,
    attackerPilotId: number,
    weapon: PilotHitWeaponKind,
    damage: number,
    point: [number, number, number],
    dir: [number, number, number],
    bankShot = false,
  ): boolean {
    if (!this.isHost() || !this.hub) return false;
    this.hub.send(
      {
        type: 'pilot_hit',
        targetPilotId,
        attackerPilotId,
        weapon,
        damage,
        ...(bankShot ? { bankShot: true } : {}),
        point,
        dir,
      },
      targetPilotId,
    );
    return true;
  }

  broadcastFactionPledge(factionId: import('../factions/index.ts').FactionId): boolean {
    return this.broadcastRoomMsg({ type: 'faction_pledge', factionId });
  }

  sendAiWingmanPing(pilotId: number, durationSec?: number): boolean {
    return this.sendToHost({
      type: 'ai_wingman_ping',
      pilotId,
      ...(durationSec !== undefined ? { durationSec } : {}),
    });
  }

  sendMatchIntent(
    intent: Omit<Extract<GlowClientMsg, { type: 'match_intent' }>, 'type'>,
  ): boolean {
    return this.sendToHost({
      type: 'match_intent',
      ...intent,
    });
  }

  sendBumperHit(bumperId: string, pos: [number, number, number]): boolean {
    return this.broadcastRoomMsg({ type: 'bumper_hit', bumperId, pos });
  }

  private broadcastRoomMsg(msg: GlowClientMsg): boolean {
    if (!this.isInRoom() || !this.hub) return false;
    this.hub.send(msg);
    return true;
  }

  /**
   * Accumulates host-authoritative world mutations for the next 10 Hz delta batch.
   * Non-host callers are safely ignored.
   */
  enqueueHostDelta(partial: GlowWorldDelta): boolean {
    if (!this.isHost()) return false;
    const added = mergeWorldDeltas(this.pendingDelta, partial);
    if (added) {
      this.snapshotDirty = true;
    }
    return added;
  }

  /**
   * Flushes accumulated host world deltas when at least `deltaFlushIntervalMs` (100 ms = 10 Hz)
   * have elapsed (or immediately if `force === true`).
   */
  flushHostDeltas(nowMs = this.now(), force = false): boolean {
    if (!this.isHost() || !this.hub) return false;
    if (isWorldDeltaEmpty(this.pendingDelta)) return false;
    if (!force && nowMs - this.lastDeltaFlushMs < this.deltaFlushIntervalMs) {
      return false;
    }

    const batch = this.pendingDelta;
    this.pendingDelta = {};
    this.lastDeltaFlushMs = nowMs;
    this.hub.sendDelta(batch);
    return true;
  }

  /** Publishes a full authoritative snapshot via `hub.setState` if currently host. */
  publishSnapshot(nowMs = this.now()): boolean {
    if (!this.isHost() || !this.hub) return false;
    const snapshot = this.callbacks.getSnapshot?.() ?? null;
    if (!snapshot) return false;
    this.hub.setState(snapshot);
    this.snapshotDirty = false;
    this.lastSnapshotSentMs = nowMs;
    return true;
  }

  /**
   * Per-frame network maintenance: flushes batched host deltas at 10 Hz and periodically
   * publishes a fresh snapshot when the world has mutated.
   */
  tick(nowMs = this.now()): void {
    if (!this.isHost()) return;
    this.flushHostDeltas(nowMs, false);
    if (
      this.snapshotDirty &&
      nowMs - this.lastSnapshotSentMs >= this.snapshotRefreshIntervalMs
    ) {
      this.publishSnapshot(nowMs);
    }
  }

  private sendToHost(msg: GlowClientMsg): boolean {
    if (!this.isInRoom() || !this.hub) return false;
    const hostId = this.hub.host;
    this.hub.send(msg, hostId !== null ? hostId : undefined);
    return true;
  }

  private isPoseMovingOrChanged(pose: PosePacket): boolean {
    const prev = this.lastSentPose;
    if (!prev) return true;

    const speedSq = pose.vx * pose.vx + pose.vy * pose.vy + pose.vz * pose.vz;
    if (speedSq > STATIONARY_SPEED_SQ) return true;

    const dx = pose.x - prev.x;
    const dy = pose.y - prev.y;
    const dz = pose.z - prev.z;
    if (dx * dx + dy * dy + dz * dz > POSITION_EPS_SQ) return true;

    if (
      angleDeltaAbs(pose.yaw, prev.yaw) > ANGLE_EPS ||
      angleDeltaAbs(pose.aimYaw, prev.aimYaw) > ANGLE_EPS
    ) {
      return true;
    }

    return (
      pose.formId !== prev.formId ||
      pose.boosting !== prev.boosting ||
      pose.grounded !== prev.grounded ||
      pose.firingBeam !== prev.firingBeam ||
      pose.abyssSlingshotActive !== prev.abyssSlingshotActive ||
      pose.isGameOver !== prev.isGameOver ||
      Boolean(pose.hasCrown) !== Boolean(prev.hasCrown) ||
      Boolean(pose.isWingman) !== Boolean(prev.isWingman)
    );
  }

  private bindHubEvents(hub: GameHub<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>): void {
    this.clearHubHandlers();

    this.unsubHubHandlers.push(
      hub.on('joined', (room) => {
        if (this.hub !== hub) return;
        this.resetRoomRuntimeState();
        this.wasHost = hub.isHost;
        this.setStatus('in_room', null);
        const meta = parseGlowRoomMeta(room.meta);
        this.callbacks.onRoomJoined?.(room, meta, hub.isHost);
        this.callbacks.onRosterChange?.(this.getRoster());
        if (hub.isHost && this.initialSnapshotRoomId !== room.id) {
          this.initialSnapshotRoomId = room.id;
          this.publishSnapshot();
        }
      }),
      hub.on('player+', (player) => {
        if (this.hub !== hub) return;
        this.callbacks.onPlayerJoined?.(player);
        this.callbacks.onRosterChange?.(this.getRoster());
      }),
      hub.on('player-', (playerId) => {
        if (this.hub !== hub) return;
        this.callbacks.onPlayerLeft?.(playerId);
        this.callbacks.onRosterChange?.(this.getRoster());
      }),
      hub.on('host', (hostId) => {
        if (this.hub !== hub) return;
        const prevHost = this.wasHost;
        const nowHost = hub.isHost;
        this.wasHost = nowHost;
        this.callbacks.onRosterChange?.(this.getRoster());
        this.callbacks.onHostMigrated?.(nowHost, hostId);
        if (nowHost && !prevHost) {
          this.publishSnapshot();
        }
      }),
      hub.on('state', (snapshot, seq) => {
        if (this.hub !== hub) return;
        this.callbacks.onSnapshotReceived?.(snapshot, seq);
      }),
      hub.on('delta', (delta, seq) => {
        if (this.hub !== hub) return;
        this.callbacks.onDeltaReceived?.(delta, seq);
      }),
      hub.on('need-snapshot', () => {
        if (this.hub !== hub) return;
        if (this.isHost()) {
          this.publishSnapshot();
        }
      }),
      hub.on('binary', (bytes, from) => {
        if (this.hub !== hub || bytes.byteLength < 1) return;
        const kind = bytes[0];
        if (kind === POSE_PACKET_KIND) {
          const pose = decodePosePacket(bytes);
          if (pose) {
            this.callbacks.onPoseReceived?.(from, pose);
          }
        } else if (kind === POSE_PACKET_KIND_AI_BATCH) {
          // Strict host-authority check: reject spoofed AI batches from non-host peers
          if (hub.host === null || from !== hub.host) return;
          const batch = decodeAiPoseBatch(bytes);
          if (batch) {
            for (const entry of batch.entries) {
              this.callbacks.onPoseReceived?.(entry.pilotId, entry.pose);
            }
          }
        }
      }),
      hub.on('msg', (msg, from) => {
        if (this.hub !== hub) return;
        this.callbacks.onClientMsgReceived?.(from, msg);
      }),
      hub.on('error', (err) => {
        if (this.hub !== hub) return;
        this.lastError = `GameHub error: ${err.code}`;
        this.callbacks.onStatusChange?.(this.status, this.lastError);
      }),
      hub.on('close', () => {
        if (this.hub !== hub) return;
        const wasInRoom = this.isInRoom();
        this.resetRoomRuntimeState();
        this.stopLobbyWatch();
        this.clearHubHandlers();
        this.hub = null;
        this.setStatus('offline', this.lastError);
        if (wasInRoom) {
          this.callbacks.onRoomLeft?.();
          this.callbacks.onRosterChange?.([]);
        }
      }),
    );
  }

  private startLobbyWatch(): void {
    if (!this.hub || this.unsubLobby) return;
    this.unsubLobby = this.hub.watchLobby((rooms) => {
      this._lobbyRooms = rooms;
      this.callbacks.onLobbyRooms?.(rooms);
    });
  }

  private stopLobbyWatch(): void {
    if (this.unsubLobby) {
      try {
        this.unsubLobby();
      } catch {
        // Ignore cleanup errors on closed sockets
      }
      this.unsubLobby = null;
    }
  }

  private clearHubHandlers(): void {
    for (const off of this.unsubHubHandlers) {
      off();
    }
    this.unsubHubHandlers = [];
  }

  private teardownHub(): void {
    this.stopLobbyWatch();
    this.clearHubHandlers();
    if (this.hub) {
      try {
        this.hub.close();
      } catch {
        // Ignore close errors
      }
      this.hub = null;
    }
  }

  private resetRoomRuntimeState(): void {
    this.wasHost = false;
    this.lastPoseSentMs = -Infinity;
    this.lastSentPose = null;
    this.lastAiBatchSentMs = -Infinity;
    this.aiBatchSeq = 0;
    this.pendingDelta = {};
    this.lastDeltaFlushMs = -Infinity;
    this.snapshotDirty = false;
    this.lastSnapshotSentMs = -Infinity;
    this.initialSnapshotRoomId = null;
  }

  private setStatus(next: NetConnectionStatus, errorMessage: string | null): void {
    const changed = this.status !== next || this.lastError !== errorMessage;
    this.status = next;
    this.lastError = errorMessage;
    if (changed) {
      this.callbacks.onStatusChange?.(next, errorMessage);
    }
  }
}
