import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  SectorDeltaLog,
  type BuiltStructureRecord,
  type GraftedAdditionRecord,
} from '../src/destruction/sectorDelta.ts';
import {
  AI_PILOT_ID_BASE,
  AI_POSE_BATCH_ENTRY_BYTES,
  AI_POSE_BATCH_HEADER_BYTES,
  buildInviteUrl,
  COALITION_GATE_SILENCED_PTS,
  connectSocket,
  decodeAiPoseBatch,
  decodePosePacket,
  DEFAULT_GAMEHUB_KEY,
  encodeAiPoseBatch,
  encodePosePacket,
  generateDefaultCallsign,
  GLOW_PROTOCOL_VERSION,
  GlowNetSession,
  isAiPilotId,
  isMultiplayerConfigured,
  isWorldDeltaEmpty,
  loadCallsign,
  MatchModeController,
  MAX_AI_PILOTS,
  MAX_REMOTE_SLOTS,
  MAX_TOTAL_REMOTE_SLOTS,
  mergeWorldDeltas,
  parseGlowRoomMeta,
  parseRoomCodeFromSearch,
  POSE_FLAG_HAS_CROWN,
  POSE_FLAG_IS_WINGMAN,
  POSE_PACKET_BYTES,
  POSE_PACKET_KIND,
  POSE_PACKET_KIND_AI_BATCH,
  readGameHubConfig,
  RemotePlayerManager,
  resolveCoalitionAiBackfillPlan,
  sanitizeCallsign,
  sanitizeCoalitionRoomRules,
  saveCallsign,
  serializeDeltaLog,
  applySerializedDeltaLog,
  applyWorldDeltaToLog,
  type GameHub,
  type GlowClientMsg,
  type GlowWorldDelta,
  type GlowWorldSnapshot,
  type HubEvents,
  type PlayerInfo,
  type PosePacket,
  type RoomSummary,
  type SerializedAiPilotMeta,
  type SocketLike,
} from '../src/net/index.ts';
import { ALL_PLAYER_FORM_IDS, type PlayerFormId } from '../src/player/types.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { MultiplayerModal, type MultiplayerModalViewState } from '../src/ui/multiplayerModal.ts';

function makePose(overrides: Partial<PosePacket> = {}): PosePacket {
  return {
    formId: 'cycle',
    boosting: false,
    grounded: true,
    firingBeam: false,
    abyssSlingshotActive: false,
    isGameOver: false,
    integrityPct: 100,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitchAngle: 0,
    bankAngle: 0,
    aimYaw: 0,
    ...overrides,
  };
}

/** Deterministic in-memory mock GameHub implementing the exact `GameHub` interface. */
class MockGameHub implements GameHub<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg> {
  readonly ready: Promise<{ you: number; name: string }>;
  private resolveReady!: (v: { you: number; name: string }) => void;
  private rejectReady!: (e: Error) => void;

  you: number | null = null;
  host: number | null = null;
  room: RoomSummary | null = null;
  players: PlayerInfo[] = [];

  readonly sentStates: GlowWorldSnapshot[] = [];
  readonly sentDeltas: GlowWorldDelta[] = [];
  readonly sentMessages: Array<{ data: GlowClientMsg; to?: number }> = [];
  readonly sentBinaries: Uint8Array[] = [];
  lobbyWatchCount = 0;
  closed = false;

  private readonly handlers = new Map<string, Set<(...args: unknown[]) => void>>();

  constructor(autoReady = true, localId = 1, localName = 'HOST-PILOT') {
    this.ready = new Promise<{ you: number; name: string }>((res, rej) => {
      this.resolveReady = res;
      this.rejectReady = rej;
    });
    this.ready.catch(() => {});
    if (autoReady) {
      this.you = localId;
      this.resolveReady({ you: localId, name: localName });
    }
  }

  get isHost(): boolean {
    return this.you !== null && this.you === this.host;
  }

  failReady(reason = 'connection refused'): void {
    this.rejectReady(new Error(reason));
  }

  on<E extends keyof HubEvents<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>>(
    event: E,
    fn: HubEvents<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>[E],
  ): () => void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    const set = this.handlers.get(event)!;
    set.add(fn as (...args: unknown[]) => void);
    return () => {
      set.delete(fn as (...args: unknown[]) => void);
    };
  }

  emit<E extends keyof HubEvents<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>>(
    event: E,
    ...args: Parameters<HubEvents<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>[E]>
  ): void {
    for (const fn of this.handlers.get(event) ?? []) {
      fn(...args);
    }
  }

  async listRooms(): Promise<RoomSummary[]> {
    return [];
  }

  watchLobby(onRooms: (rooms: RoomSummary[]) => void): () => void {
    this.lobbyWatchCount++;
    const off = this.on('lobby', onRooms);
    return () => {
      off();
      this.lobbyWatchCount--;
    };
  }

  async create(opts: { name?: string; public?: boolean; maxPlayers?: number; meta?: unknown } = {}): Promise<RoomSummary> {
    const id = this.you ?? 1;
    const summary: RoomSummary = {
      id: 'K7Q2ZP',
      name: opts.name ?? 'TEST GRID',
      public: opts.public ?? true,
      players: 1,
      maxPlayers: opts.maxPlayers ?? 8,
      meta: opts.meta ?? null,
      host: id,
      createdAt: 1000,
    };
    this.room = summary;
    this.host = id;
    this.players = [{ id, name: 'HOST-PILOT' }];
    this.emit('joined', summary, { you: id, host: id, players: this.players });
    return summary;
  }

  async join(roomId: string): Promise<RoomSummary> {
    const id = this.you ?? 2;
    const hostId = 1;
    const summary: RoomSummary = {
      id: roomId,
      name: 'REMOTE GRID',
      public: true,
      players: 2,
      maxPlayers: 8,
      meta: { mode: 'sandbox', worldSeed: 4242, protocolVersion: 1 },
      host: hostId,
      createdAt: 1000,
    };
    this.room = summary;
    this.host = hostId;
    this.players = [
      { id: hostId, name: 'ALPHA' },
      { id, name: 'BETA' },
    ];
    this.emit('joined', summary, { you: id, host: hostId, players: this.players });
    return summary;
  }

  async leave(): Promise<unknown> {
    this.room = null;
    this.host = null;
    this.players = [];
    return { t: 'left' };
  }

  setState(data: GlowWorldSnapshot): void {
    this.sentStates.push(data);
  }

  sendDelta(data: GlowWorldDelta): void {
    this.sentDeltas.push(data);
  }

  send(data: GlowClientMsg, to?: number): void {
    this.sentMessages.push({ data, to });
  }

  sendBinary(bytes: Uint8Array<ArrayBuffer> | ArrayBuffer): void {
    const arr = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes);
    this.sentBinaries.push(arr);
  }

  setRoom(): void {
    // no-op for mock
  }

  close(): void {
    this.closed = true;
  }

  simulatePlayerJoin(player: PlayerInfo): void {
    this.players.push(player);
    this.emit('player+', player);
  }

  simulatePlayerLeave(playerId: number): void {
    this.players = this.players.filter((p) => p.id !== playerId);
    this.emit('player-', playerId);
  }

  simulateHostMigration(newHostId: number): void {
    this.host = newHostId;
    this.emit('host', newHostId);
  }
}

describe('GameHub config, invite URLs, and callsign persistence', () => {
  it('reads defaults safely and detects configured credentials', () => {
    const defaultCfg = readGameHubConfig({});
    expect(defaultCfg.serverUrl).toBe('https://games.futuremagic.de');
    expect(defaultCfg.appId).toBe('glow');
    expect(defaultCfg.appKey).toBe(DEFAULT_GAMEHUB_KEY);
    expect(defaultCfg.appKey).toBe('ghk_glow_5qO538EwyJ1AogHCdt3QHv4jboUtKldd');
    expect(defaultCfg.access).toBe(false);
    expect(isMultiplayerConfigured(defaultCfg)).toBe(true);

    const offlineCfg = readGameHubConfig({ VITE_GAMEHUB_KEY: '' });
    expect(offlineCfg.appKey).toBe('');
    expect(isMultiplayerConfigured(offlineCfg)).toBe(false);

    const keyCfg = readGameHubConfig({
      VITE_GAMEHUB_URL: 'https://hub.example.test',
      VITE_GAMEHUB_APP: 'glow-staging',
      VITE_GAMEHUB_KEY: 'secret-key-123',
    });
    expect(keyCfg.serverUrl).toBe('https://hub.example.test');
    expect(keyCfg.appId).toBe('glow-staging');
    expect(keyCfg.appKey).toBe('secret-key-123');
    expect(isMultiplayerConfigured(keyCfg)).toBe(true);

    const accessCfg = readGameHubConfig({ VITE_GAMEHUB_KEY: '', VITE_GAMEHUB_ACCESS: 'true' });
    expect(accessCfg.appKey).toBe('');
    expect(accessCfg.access).toBe(true);
    expect(isMultiplayerConfigured(accessCfg)).toBe(true);
  });

  it('parses ?room=XXXXXX case-insensitively and builds valid invite URLs', () => {
    expect(parseRoomCodeFromSearch('?room=k7q2zp')).toBe('K7Q2ZP');
    expect(parseRoomCodeFromSearch('?mode=sandbox&ROOM=AbCd1234')).toBe('ABCD1234');
    expect(parseRoomCodeFromSearch('room=9z8y7x')).toBe('9Z8Y7X');
    expect(parseRoomCodeFromSearch('?room=ABC')).toBeNull();
    expect(parseRoomCodeFromSearch('?room=ABCDEFGHIJKLM')).toBeNull();
    expect(parseRoomCodeFromSearch('?room=AB-123')).toBeNull();
    expect(parseRoomCodeFromSearch('')).toBeNull();

    expect(buildInviteUrl('https://glow.example/play?mode=normal', 'k7q2zp')).toBe(
      'https://glow.example/play?mode=normal&room=K7Q2ZP',
    );
  });

  it('sanitizes callsigns and provides deterministic defaults in headless Node', () => {
    expect(sanitizeCallsign('  Tron_Rider#99!!   ')).toBe('Tron_Rider99');
    expect(sanitizeCallsign('A'.repeat(40)).length).toBe(24);
    expect(generateDefaultCallsign(1234)).toBe(generateDefaultCallsign(1234));
    expect(generateDefaultCallsign(1234)).toMatch(/^GRID-PILOT-[0-9A-F]{4}$/);
    expect(loadCallsign(77)).toBe(generateDefaultCallsign(77));
    expect(saveCallsign('   Flynn   ')).toBe('Flynn');
  });
});

describe('44-byte binary pose codec', () => {
  it('round-trips all 4 forms, flags, integrity, and 10 f32 fields in exactly 44 bytes', () => {
    for (let i = 0; i < ALL_PLAYER_FORM_IDS.length; i++) {
      const formId = ALL_PLAYER_FORM_IDS[i]!;
      const pose = makePose({
        formId,
        boosting: i % 2 === 0,
        grounded: i !== 2,
        firingBeam: i === 1,
        abyssSlingshotActive: i === 2,
        isGameOver: i === 3,
        integrityPct: 25 * i + 12,
        x: -142.5 + i * 19.25,
        y: 18.75 - i * 3.5,
        z: 980.125,
        vx: 44.5,
        vy: -12.25,
        vz: -78.75,
        yaw: 1.570796,
        pitchAngle: -0.25,
        bankAngle: 0.42,
        aimYaw: -2.1,
      });

      const encoded = encodePosePacket(pose);
      expect(encoded.byteLength).toBe(POSE_PACKET_BYTES);
      expect(encoded.buffer).toBeInstanceOf(ArrayBuffer);
      expect(encoded[0]).toBe(POSE_PACKET_KIND);
      expect(encoded[1]).toBe(i);

      const decoded = decodePosePacket(encoded);
      expect(decoded).not.toBeNull();
      expect(decoded!.formId).toBe(formId);
      expect(decoded!.boosting).toBe(pose.boosting);
      expect(decoded!.grounded).toBe(pose.grounded);
      expect(decoded!.firingBeam).toBe(pose.firingBeam);
      expect(decoded!.abyssSlingshotActive).toBe(pose.abyssSlingshotActive);
      expect(decoded!.isGameOver).toBe(pose.isGameOver);
      expect(decoded!.integrityPct).toBe(pose.integrityPct);
      expect(decoded!.x).toBeCloseTo(pose.x, 3);
      expect(decoded!.y).toBeCloseTo(pose.y, 3);
      expect(decoded!.z).toBeCloseTo(pose.z, 3);
      expect(decoded!.vx).toBeCloseTo(pose.vx, 3);
      expect(decoded!.vy).toBeCloseTo(pose.vy, 3);
      expect(decoded!.vz).toBeCloseTo(pose.vz, 3);
      expect(decoded!.yaw).toBeCloseTo(pose.yaw, 4);
      expect(decoded!.pitchAngle).toBeCloseTo(pose.pitchAngle, 4);
      expect(decoded!.bankAngle).toBeCloseTo(pose.bankAngle, 4);
      expect(decoded!.aimYaw).toBeCloseTo(pose.aimYaw, 4);
    }
  });

  it('guards NaN/Infinity on encode and rejects invalid or non-finite wire buffers on decode', () => {
    const poisoned = encodePosePacket(
      makePose({
        x: Number.NaN,
        y: Number.POSITIVE_INFINITY,
        z: Number.NEGATIVE_INFINITY,
        yaw: Number.NaN,
        integrityPct: Number.NaN,
      }),
    );
    const decoded = decodePosePacket(poisoned);
    expect(decoded).not.toBeNull();
    expect(decoded!.x).toBe(0);
    expect(decoded!.y).toBe(0);
    expect(decoded!.z).toBe(0);
    expect(decoded!.yaw).toBe(0);
    expect(decoded!.integrityPct).toBe(100);

    // Wrong byte lengths
    expect(decodePosePacket(new Uint8Array(0))).toBeNull();
    expect(decodePosePacket(new Uint8Array(43))).toBeNull();
    expect(decodePosePacket(new Uint8Array(45))).toBeNull();

    // Wrong packet kind
    const badKind = encodePosePacket(makePose());
    badKind[0] = 9;
    expect(decodePosePacket(badKind)).toBeNull();

    // Out-of-range form index
    const badForm = encodePosePacket(makePose());
    badForm[1] = 4;
    expect(decodePosePacket(badForm)).toBeNull();

    // Raw NaN injected directly into wire bytes
    const wireNaN = encodePosePacket(makePose());
    new DataView(wireNaN.buffer).setFloat32(4, Number.NaN, true);
    expect(decodePosePacket(wireNaN)).toBeNull();
  });

  it('decodes binary payloads framed through official GameHub connectSocket', () => {
    const socket: SocketLike = {
      readyState: 1,
      send: vi.fn(),
      close: vi.fn(),
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    const hub = connectSocket<GlowWorldSnapshot, GlowWorldDelta, GlowClientMsg>(socket);
    const received: Array<{ from: number; pose: PosePacket | null }> = [];
    hub.on('binary', (bytes, from) => {
      received.push({ from, pose: decodePosePacket(bytes) });
    });

    const poseBytes = encodePosePacket(makePose({ formId: 'delta_wing', x: 12, y: 34, z: -56 }));
    const framed = new Uint8Array(4 + poseBytes.byteLength);
    new DataView(framed.buffer).setUint32(0, 42);
    framed.set(poseBytes, 4);

    socket.onmessage?.({ data: framed.buffer });
    expect(received).toHaveLength(1);
    expect(received[0]!.from).toBe(42);
    expect(received[0]!.pose?.formId).toBe('delta_wing');
    expect(received[0]!.pose?.y).toBeCloseTo(34, 3);
  });
});

describe('SectorDeltaLog snapshot & incremental delta round-trip', () => {
  it('serializes and replays nodes, plates, parcels, built structures, grand plans, and grafts', () => {
    const source = new SectorDeltaLog();
    source.markNodeDestroyed(1, -2, 'spire-01');
    source.markPlateDestroyed(1, -2, 'plate-09');
    source.markParcelCleared(0, 0, 'parcel-alpha');

    const built: BuiltStructureRecord = {
      id: 'built-77',
      parcelId: 'parcel-beta',
      kind: 'tower',
      factionId: 'architects',
      position: [12, 4, -28],
      rotation: [0, 1.57, 0],
      scale: [1, 1.5, 1],
      createdAt: 9001,
    };
    source.recordBuiltStructure(2, 3, built);
    source.setGrandPlanStage('mega-citadel-1', 3, 'archivists');

    const graft: GraftedAdditionRecord = {
      graftId: 'graft-01',
      hostNodeId: 'spire-host-2',
      hostMegastructureId: 'mega-citadel-1',
      factionId: 'reclaimers',
      graftKind: 'cantilever_wing',
      position: [15, 22, 8],
      yaw: 0.75,
      scale: 1.2,
      timestamp: 4444,
    };
    source.recordGraftedAddition(2, 3, graft);

    const wireJson = JSON.stringify(serializeDeltaLog(source, ['gate-north-1']));
    const parsed = JSON.parse(wireJson);

    const target = new SectorDeltaLog();
    target.markNodeDestroyed(9, 9, 'stale-node');
    const applied = applySerializedDeltaLog(target, parsed);

    expect(target.isNodeDestroyed(9, 9, 'stale-node')).toBe(false);
    expect(target.isNodeDestroyed(1, -2, 'spire-01')).toBe(true);
    expect(target.isPlateDestroyed(1, -2, 'plate-09')).toBe(true);
    expect(target.isParcelCleared(0, 0, 'parcel-alpha')).toBe(true);
    expect(target.getBuiltStructures(2, 3)).toHaveLength(1);
    expect(target.getBuiltStructures(2, 3)[0]!.id).toBe('built-77');
    expect(target.getGrandPlanStage('mega-citadel-1')).toBe(3);
    expect(target.getGrandPlanAdoptingFaction('mega-citadel-1')).toBe('archivists');
    expect(target.getGraftedAdditions(2, 3)).toHaveLength(1);
    expect(target.getGraftedAdditions(2, 3)[0]!.graftId).toBe('graft-01');
    expect(applied.relayGatesSilenced).toEqual(['gate-north-1']);
    expect(applied.mutatedSectors.length).toBe(3);
  });

  it('merges and applies incremental GlowWorldDelta batches idempotently', () => {
    const batch: GlowWorldDelta = {};
    expect(
      mergeWorldDeltas(batch, {
        destroyedNodes: [[0, 1, 'node-a']],
        grandPlans: [['mega-1', 2, 'weavers']],
      }),
    ).toBe(true);
    expect(
      mergeWorldDeltas(batch, {
        destroyedNodes: [
          [0, 1, 'node-a'],
          [0, 1, 'node-b'],
        ],
        grandPlans: [['mega-1', 3, 'weavers']],
        relayGatesSilenced: ['gate-a'],
      }),
    ).toBe(true);

    expect(batch.destroyedNodes).toHaveLength(2);
    expect(batch.grandPlans).toEqual([['mega-1', 3, 'weavers']]);

    const log = new SectorDeltaLog();
    const first = applyWorldDeltaToLog(log, batch);
    expect(first.changed).toBe(true);
    expect(first.mutatedSectors).toEqual([[0, 1]]);
    expect(first.relayGatesSilenced).toEqual(['gate-a']);
    expect(log.isNodeDestroyed(0, 1, 'node-a')).toBe(true);
    expect(log.isNodeDestroyed(0, 1, 'node-b')).toBe(true);
    expect(log.getGrandPlanStage('mega-1')).toBe(3);

    // Replaying identical structural mutations without relay gates reports no new change
    const second = applyWorldDeltaToLog(log, {
      destroyedNodes: [[0, 1, 'node-a']],
      grandPlans: [['mega-1', 3, 'weavers']],
    });
    expect(second.changed).toBe(false);
    expect(second.mutatedSectors).toEqual([]);
  });
});

describe('GlowNetSession transport, throttling, delta batching, and host migration', () => {
  it('stays cleanly offline with zero unhandled rejections when unconfigured or unreachable', async () => {
    const hubFactory = vi.fn();
    const unconfiguredSession = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: '' }),
      hubFactory,
    });
    expect(await unconfiguredSession.connect()).toBe(false);
    expect(unconfiguredSession.getStatus()).toBe('offline');
    expect(hubFactory).not.toHaveBeenCalled();

    const failingHub = new MockGameHub(false);
    const failingSession = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: 'test-key' }),
      hubFactory: () => failingHub,
    });
    const connectPromise = failingSession.connect();
    failingHub.failReady('ECONNREFUSED');
    expect(await connectPromise).toBe(false);
    expect(failingSession.getStatus()).toBe('offline');
    expect(failingSession.getLastError()).toContain('ECONNREFUSED');
  });

  it('creates rooms, throttles poses at 20Hz moving / 5Hz stationary, batches host deltas at 10Hz, and handles need-snapshot', async () => {
    let clockMs = 1000;
    const mockHub = new MockGameHub(true, 1, 'FLYNN');
    let snapshotCalls = 0;

    const session = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: 'test-key' }),
      callsign: 'FLYNN',
      hubFactory: () => mockHub,
      now: () => clockMs,
      callbacks: {
        getSnapshot: () => ({
          protocolVersion: GLOW_PROTOCOL_VERSION,
          worldSeed: 1337,
          mode: 'normal',
          seqTick: ++snapshotCalls,
          deltas: { sectors: [], grandPlans: [] },
        }),
      },
    });

    const room = await session.createRoom({
      name: 'TRON ARENA',
      isPublic: true,
      mode: 'normal',
      worldSeed: 1337,
    });
    expect(room?.id).toBe('K7Q2ZP');
    expect(session.isInRoom()).toBe(true);
    expect(session.isHost()).toBe(true);
    expect(mockHub.sentStates).toHaveLength(1);

    // 20 Hz moving pose throttling (50ms)
    expect(session.sendLocalPose(makePose({ x: 1, vx: 20 }), 1000)).toBe(true);
    expect(session.sendLocalPose(makePose({ x: 2, vx: 20 }), 1030)).toBe(false);
    expect(session.sendLocalPose(makePose({ x: 3, vx: 20 }), 1050)).toBe(true);
    expect(mockHub.sentBinaries).toHaveLength(2);

    // 5 Hz stationary pose throttling (200ms)
    expect(session.sendLocalPose(makePose({ x: 3, vx: 0 }), 1150)).toBe(false);
    expect(session.sendLocalPose(makePose({ x: 3, vx: 0 }), 1250)).toBe(true);
    expect(mockHub.sentBinaries).toHaveLength(3);

    // 10 Hz host delta batching (100ms)
    expect(session.enqueueHostDelta({ destroyedNodes: [[0, 0, 'spire-1']] })).toBe(true);
    expect(session.enqueueHostDelta({ destroyedPlates: [[0, 0, 'plate-2']] })).toBe(true);
    session.tick(1300);
    expect(mockHub.sentDeltas).toHaveLength(1);
    expect(mockHub.sentDeltas[0]!.destroyedNodes).toEqual([[0, 0, 'spire-1']]);
    expect(mockHub.sentDeltas[0]!.destroyedPlates).toEqual([[0, 0, 'plate-2']]);

    // Enqueue again within 100ms window — should wait until 1400ms
    session.enqueueHostDelta({ clearedParcels: [[1, 1, 'parcel-9']] });
    session.tick(1350);
    expect(mockHub.sentDeltas).toHaveLength(1);
    session.tick(1400);
    expect(mockHub.sentDeltas).toHaveLength(2);

    // Server requesting a snapshot triggers immediate setState
    mockHub.emit('need-snapshot');
    expect(mockHub.sentStates).toHaveLength(2);

    // Client event messages
    expect(session.broadcastMorph('hover_prism', [1, 2, 3])).toBe(true);
    expect(session.broadcastWeaponFire('bolt', [0, 1, 0], [0, 0, -1], 'hover_prism')).toBe(true);
    expect(mockHub.sentMessages).toHaveLength(2);

    await session.leaveRoom();
    expect(session.isInRoom()).toBe(false);
    expect(session.getStatus()).toBe('connected');
  });

  it('handles automatic host migration by promoting client and immediately publishing fresh snapshot', async () => {
    const mockHub = new MockGameHub(true, 2, 'QUORRA');
    const migratedEvents: Array<{ isNowHost: boolean; hostId: number }> = [];

    const session = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: 'test-key' }),
      callsign: 'QUORRA',
      hubFactory: () => mockHub,
      callbacks: {
        onHostMigrated: (isNowHost, hostId) => migratedEvents.push({ isNowHost, hostId }),
        getSnapshot: () => ({
          protocolVersion: GLOW_PROTOCOL_VERSION,
          worldSeed: 4242,
          mode: 'sandbox',
          seqTick: 99,
          deltas: { sectors: [], grandPlans: [] },
        }),
      },
    });

    const room = await session.joinRoom('K7Q2ZP');
    expect(room?.id).toBe('K7Q2ZP');
    expect(session.isHost()).toBe(false);
    expect(session.enqueueHostDelta({ destroyedNodes: [[0, 0, 'ignored']] })).toBe(false);
    expect(mockHub.sentStates).toHaveLength(0);

    // Previous host leaves and server migrates host to player 2 (us!)
    mockHub.simulatePlayerLeave(1);
    mockHub.simulateHostMigration(2);

    expect(session.isHost()).toBe(true);
    expect(migratedEvents).toEqual([{ isNowHost: true, hostId: 2 }]);
    expect(mockHub.sentStates).toHaveLength(1);
    expect(mockHub.sentStates[0]!.seqTick).toBe(99);
  });
});

describe('RemotePlayerManager avatar pool, interpolation, morphing, and slot recycling', () => {
  it('pre-allocates slots with shared surfaceMaterial, interpolates poses, switches all 4 forms, and recycles slots cleanly', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const trackedMaterials: THREE.ShaderMaterial[] = [];

    let nowMs = 1000;
    const manager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      onMaterialCreated: (mat) => trackedMaterials.push(mat),
      maxSlots: 2,
      interpDelayMs: 80,
      now: () => nowMs,
    });

    const prewarmedMaterialCount = trackedMaterials.length;
    expect(prewarmedMaterialCount).toBeGreaterThan(0);
    expect(manager.getSlotCapacity()).toBe(2);
    expect(MAX_REMOTE_SLOTS).toBe(7);

    // Join player 10 and stream two poses 100ms apart
    expect(manager.onPlayerJoined(10, 'CLU', true)).toBe(true);
    manager.onPoseReceived(10, makePose({ x: 0, y: 2, z: 0, vx: 100, yaw: 0 }), 1000);
    manager.onPoseReceived(10, makePose({ x: 10, y: 2, z: 0, vx: 100, yaw: Math.PI * 0.5 }), 1100);

    // At nowMs=1130, renderTimeMs = 1130 - 80 = 1050 (midpoint t=0.5 between 1000 and 1100)
    nowMs = 1130;
    manager.update(0.016, 1.13, nowMs);

    const stateMid = manager.getRemotePlayerState(10);
    expect(stateMid).not.toBeNull();
    expect(stateMid!.position.x).toBeCloseTo(5.0, 2);
    expect(stateMid!.yaw).toBeCloseTo(Math.PI * 0.25, 2);

    // Switch through all 4 forms with zero new shader materials allocated
    for (const formId of ALL_PLAYER_FORM_IDS) {
      manager.onMorphReceived(10, formId as PlayerFormId, [5, 2, 0]);
      manager.update(0.016, 1.2, nowMs);
      expect(manager.getRemotePlayerState(10)?.formId).toBe(formId);
    }
    expect(trackedMaterials.length).toBe(prewarmedMaterialCount);

    // Minimap & World Map pilot snapshots
    const mapPilots = manager.getRemoteMapPilots();
    expect(mapPilots).toHaveLength(1);
    expect(mapPilots[0]!.name).toBe('CLU');
    expect(mapPilots[0]!.isHost).toBe(true);
    expect(mapPilots[0]!.formId).toBe('siege_monolith');

    // Projected screen labels
    const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
    camera.position.set(5, 6, 20);
    camera.lookAt(5, 2, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const labels = manager.getProjectedLabels(camera, 1280, 720);
    expect(labels).toHaveLength(1);
    expect(labels[0]!.visible).toBe(true);
    expect(labels[0]!.screenX).toBeGreaterThan(500);
    expect(labels[0]!.screenX).toBeLessThan(780);
    expect(labels[0]!.distanceMeters).toBeCloseTo(Math.hypot(4, 20), 1);

    // Pool exhaustion & clean recycle on disconnect
    expect(manager.onPlayerJoined(11, 'SARK', false)).toBe(true);
    expect(manager.onPlayerJoined(12, 'OVERFLOW', false)).toBe(false);
    expect(manager.getActiveCount()).toBe(2);

    manager.onPlayerLeft(10);
    expect(manager.getActiveCount()).toBe(1);
    expect(manager.getRemotePlayerState(10)).toBeNull();
    expect(manager.onPlayerJoined(12, 'RINZLER', false)).toBe(true);
    expect(manager.getActiveCount()).toBe(2);

    manager.dispose();
    surfaceMaterial.dispose();
  });
});

describe('MultiplayerModal headless Node lifecycle', () => {
  it('operates safely with null container in headless Node and tracks open/close/state cleanly', () => {
    const onClose = vi.fn();
    const modal = new MultiplayerModal(null, { onClose });
    expect(modal.isOpen).toBe(false);

    modal.open();
    expect(modal.isOpen).toBe(true);

    const nextState: MultiplayerModalViewState = {
      status: 'in_room',
      configured: true,
      callsign: 'FLYNN',
      roomCode: 'K7Q2ZP',
      roomName: 'NEON GRID',
      roomMode: 'normal',
      isHost: true,
      roster: [{ id: 1, name: 'FLYNN', isHost: true, isLocal: true }],
      lobbyRooms: [],
      errorMessage: null,
      inviteUrl: 'https://glow.example/?room=K7Q2ZP',
    };
    modal.setState(nextState);
    expect(modal.getState().roomCode).toBe('K7Q2ZP');
    expect(modal.getState().roster).toHaveLength(1);

    expect(modal.toggle()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    modal.dispose();
    expect(modal.isOpen).toBe(false);
  });
});

describe('Phase 12A AI pose batch codec, host-only security, 13-slot RemotePlayerManager & match sync', () => {
  it('round-trips POSE_PACKET_KIND_AI_BATCH with crown/wingman flags and rejects malformed or spoofed packets', () => {
    expect(AI_PILOT_ID_BASE).toBe(10000);
    expect(MAX_AI_PILOTS).toBe(6);
    expect(isAiPilotId(10000)).toBe(true);
    expect(isAiPilotId(9999)).toBe(false);

    const entries = [
      {
        pilotId: 10000,
        pose: makePose({
          formId: 'delta_wing',
          hasCrown: true,
          isWingman: false,
          x: 120.5,
          y: 64.25,
          z: -210.75,
          vx: 55,
          yaw: 0.75,
        }),
      },
      {
        pilotId: 10003,
        pose: makePose({
          formId: 'siege_monolith',
          hasCrown: false,
          isWingman: true,
          x: -44.5,
          y: 8.5,
          z: 19.25,
          boosting: true,
        }),
      },
    ];

    const encoded = encodeAiPoseBatch(entries, 42);
    expect(encoded.byteLength).toBe(
      AI_POSE_BATCH_HEADER_BYTES + entries.length * AI_POSE_BATCH_ENTRY_BYTES,
    );
    expect(encoded[0]).toBe(POSE_PACKET_KIND_AI_BATCH);
    expect(encoded[1]).toBe(2);

    // Verify new PosePacket flag bits occupy unused bits 5 & 6 of byte 2 inside the 44-byte pose
    const firstPoseFlags = encoded[AI_POSE_BATCH_HEADER_BYTES + 4 + 2]!;
    const secondPoseFlags =
      encoded[AI_POSE_BATCH_HEADER_BYTES + AI_POSE_BATCH_ENTRY_BYTES + 4 + 2]!;
    expect((firstPoseFlags & POSE_FLAG_HAS_CROWN) !== 0).toBe(true);
    expect((firstPoseFlags & POSE_FLAG_IS_WINGMAN) !== 0).toBe(false);
    expect((secondPoseFlags & POSE_FLAG_HAS_CROWN) !== 0).toBe(false);
    expect((secondPoseFlags & POSE_FLAG_IS_WINGMAN) !== 0).toBe(true);

    const decoded = decodeAiPoseBatch(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.seq).toBe(42);
    expect(decoded!.entries).toHaveLength(2);
    expect(decoded!.entries[0]!.pilotId).toBe(10000);
    expect(decoded!.entries[0]!.pose.formId).toBe('delta_wing');
    expect(decoded!.entries[0]!.pose.hasCrown).toBe(true);
    expect(decoded!.entries[0]!.pose.isWingman).toBe(false);
    expect(decoded!.entries[1]!.pilotId).toBe(10003);
    expect(decoded!.entries[1]!.pose.isWingman).toBe(true);

    // Reject truncated/extended length, bad kind, count > MAX_AI_PILOTS, and non-AI pilotId < 10000
    expect(decodeAiPoseBatch(encoded.slice(0, encoded.byteLength - 1))).toBeNull();
    const badKind = new Uint8Array(encoded);
    badKind[0] = POSE_PACKET_KIND;
    expect(decodeAiPoseBatch(badKind)).toBeNull();

    const badCount = new Uint8Array(AI_POSE_BATCH_HEADER_BYTES + 7 * AI_POSE_BATCH_ENTRY_BYTES);
    badCount[0] = POSE_PACKET_KIND_AI_BATCH;
    badCount[1] = 7;
    expect(decodeAiPoseBatch(badCount)).toBeNull();

    const spoofedHumanId = new Uint8Array(encoded);
    new DataView(spoofedHumanId.buffer).setUint32(AI_POSE_BATCH_HEADER_BYTES, 42, true);
    expect(decodeAiPoseBatch(spoofedHumanId)).toBeNull();
  });

  it('enforces host-only AI pose batch sending (55ms throttle) and rejects non-host spoofed AI batches on receive', async () => {
    const receivedPoses: Array<{ id: number; pose: PosePacket }> = [];
    const hostHub = new MockGameHub(true, 1, 'HOST');
    const hostSession = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: 'test-key' }),
      callsign: 'HOST',
      hubFactory: () => hostHub,
      callbacks: {
        onPoseReceived: (id, pose) => receivedPoses.push({ id, pose }),
      },
    });

    const room = await hostSession.createRoom({
      mode: 'normal',
      worldSeed: 1337,
      rules: sanitizeCoalitionRoomRules({
        campaignStyle: 'citadel_assault',
        combatRule: 'coalition_pvp',
        unlockRule: 'fast_match',
        aiBackfill: 'full_war',
        durationSec: 720,
      }),
    });
    const parsedMeta = parseGlowRoomMeta(room?.meta);
    expect(parsedMeta?.rules?.campaignStyle).toBe('citadel_assault');
    expect(parsedMeta?.rules?.combatRule).toBe('coalition_pvp');
    expect(parsedMeta?.rules?.unlockRule).toBe('fast_match');
    expect(parsedMeta?.rules?.aiBackfill).toBe('full_war');
    expect(parsedMeta?.rules?.durationSec).toBe(720);

    const batchEntries = [{ pilotId: 10000, pose: makePose({ formId: 'cycle', x: 10 }) }];
    expect(hostSession.sendAiPoseBatch(batchEntries, 1000)).toBe(true);
    expect(hostSession.sendAiPoseBatch(batchEntries, 1030)).toBe(false); // throttled (<55ms)
    expect(hostSession.sendAiPoseBatch(batchEntries, 1056)).toBe(true);
    expect(hostHub.sentBinaries).toHaveLength(2);

    // Match & pilot messages
    expect(
      hostSession.sendPilotHit(10000, 1, 'bolt', 25, [1, 2, 3], [0, 0, -1], true),
    ).toBe(true);
    expect(hostSession.sendAiWingmanPing(10000, 45)).toBe(true);
    expect(
      hostSession.sendMatchIntent({
        action: 'update_rules',
        rules: { campaignStyle: 'grid_war', combatRule: 'coop_alliance', unlockRule: 'all_unlocked', aiBackfill: 'auto_balance' },
      }),
    ).toBe(true);
    expect(hostHub.sentMessages).toHaveLength(3);

    // Guest session: accepts AI batch from host (id=1), REJECTS spoofed AI batch from non-host (id=3)!
    const guestHub = new MockGameHub(true, 2, 'GUEST');
    const guestPoses: Array<{ id: number; pose: PosePacket }> = [];
    const guestSession = new GlowNetSession({
      config: readGameHubConfig({ VITE_GAMEHUB_KEY: 'test-key' }),
      callsign: 'GUEST',
      hubFactory: () => guestHub,
      callbacks: {
        onPoseReceived: (id, pose) => guestPoses.push({ id, pose }),
      },
    });
    await guestSession.joinRoom('K7Q2ZP');
    expect(guestSession.sendAiPoseBatch(batchEntries, 1000)).toBe(false); // Non-host cannot send!

    const batchBytes = encodeAiPoseBatch([
      { pilotId: 10000, pose: makePose({ x: 88, hasCrown: true }) },
      { pilotId: 10001, pose: makePose({ x: 99, isWingman: true }) },
    ]);

    // Spoofed from peer 3 (not host 1) -> silently rejected!
    guestHub.emit('binary', batchBytes, 3);
    expect(guestPoses).toHaveLength(0);

    // Legitimate from host (id=1) -> delivered!
    guestHub.emit('binary', batchBytes, 1);
    expect(guestPoses).toHaveLength(2);
    expect(guestPoses[0]!.id).toBe(10000);
    expect(guestPoses[0]!.pose.hasCrown).toBe(true);
    expect(guestPoses[1]!.id).toBe(10001);
    expect(guestPoses[1]!.pose.isWingman).toBe(true);
  });

  it('pre-allocates 13 slots in RemotePlayerManager and supports zero-latency setDirectLocalPose with AI/crown/wingman metadata', () => {
    expect(MAX_TOTAL_REMOTE_SLOTS).toBe(13);
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const trackedMaterials: THREE.ShaderMaterial[] = [];

    const manager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      onMaterialCreated: (mat) => trackedMaterials.push(mat),
      interpDelayMs: 80,
    });
    expect(manager.getSlotCapacity()).toBe(13);
    const initialMatCount = trackedMaterials.length;

    // Fill all 13 slots: 7 humans (1..7) + 6 AI pilots (10000..10005)
    for (let h = 1; h <= 7; h++) {
      expect(manager.onPlayerJoined(h, `HUMAN-${h}`, h === 1)).toBe(true);
    }
    for (let a = 0; a < 6; a++) {
      const aiId = AI_PILOT_ID_BASE + a;
      expect(
        manager.setDirectLocalPose(
          aiId,
          makePose({
            formId: a % 2 === 0 ? 'delta_wing' : 'cycle',
            x: 10 + a * 5,
            y: 12,
            z: -20,
            hasCrown: a === 0,
            isWingman: a === 1,
          }),
          {
            name: `AI-${a}`,
            factionId: 'weavers',
            hasCrown: a === 0,
            isWingman: a === 1,
          },
        ),
      ).toBe(true);
    }
    expect(manager.getActiveCount()).toBe(13);
    expect(manager.onPlayerJoined(99, 'OVERFLOW', false)).toBe(false);

    // Direct local pose updates immediately with zero 80ms interpolation lag
    manager.setDirectLocalPose(
      10000,
      makePose({ formId: 'siege_monolith', x: 77.5, y: 14, z: -33, hasCrown: true }),
    );
    manager.update(0.016, 1.0, 5000);

    const state = manager.getRemotePlayerState(10000)!;
    expect(state.position.x).toBeCloseTo(77.5, 4);
    expect(state.formId).toBe('siege_monolith');
    expect(state.isAi).toBe(true);
    expect(state.factionId).toBe('weavers');
    expect(state.hasCrown).toBe(true);

    const mapPilots = manager.getRemoteMapPilots();
    const crownPilot = mapPilots.find((p) => p.playerId === 10000)!;
    const wingmanPilot = mapPilots.find((p) => p.playerId === 10001)!;
    expect(crownPilot.isAi).toBe(true);
    expect(crownPilot.hasCrown).toBe(true);
    expect(wingmanPilot.isWingman).toBe(true);

    const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
    camera.position.set(77.5, 18, -10);
    camera.lookAt(77.5, 14, -33);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    const labels = manager.getProjectedLabels(camera, 1280, 720);
    const crownLabel = labels.find((l) => l.playerId === 10000)!;
    expect(crownLabel.visible).toBe(true);
    expect(crownLabel.hasCrown).toBe(true);
    expect(crownLabel.isAi).toBe(true);

    // Zero runtime shader material allocations
    expect(trackedMaterials.length).toBe(initialMatCount);

    manager.dispose();
    surfaceMaterial.dispose();
  });

  it('round-trips GlowWorldSnapshot & GlowWorldDelta with CoalitionRoomRules, matchState, matchDelta, and aiPilots', () => {
    const rules = sanitizeCoalitionRoomRules({
      campaignStyle: 'citadel_assault',
      combatRule: 'coalition_pvp',
      unlockRule: 'fast_match',
      aiBackfill: 'auto_balance',
      durationSec: 720,
    });
    const matchCtrl = new MatchModeController(1337, { mode: 'citadel_assault', rules, seed: 1337 });
    matchCtrl.recordGateSilenced('architects');
    const aiPilots: SerializedAiPilotMeta[] = [
      {
        pilotId: 10000,
        name: 'AI-VEX',
        factionId: 'weavers',
        preferredFormId: 'cycle',
        activeFormId: 'delta_wing',
        wingmanOwnerId: 1,
        wingmanRemainingSec: 38.5,
      },
    ];

    const snapshot: GlowWorldSnapshot = {
      protocolVersion: GLOW_PROTOCOL_VERSION,
      worldSeed: 1337,
      mode: 'normal',
      seqTick: 7,
      rules,
      deltas: { sectors: [], grandPlans: [] },
      matchState: matchCtrl.exportSnapshot(),
      aiPilots,
    };

    const rehydrated = JSON.parse(JSON.stringify(snapshot)) as GlowWorldSnapshot;
    expect(rehydrated.rules?.campaignStyle).toBe('citadel_assault');
    expect(rehydrated.rules?.unlockRule).toBe('fast_match');
    expect(rehydrated.matchState?.mode).toBe('citadel_assault');
    expect(rehydrated.matchState?.war.factionScores.architects).toBe(COALITION_GATE_SILENCED_PTS);
    expect(rehydrated.matchState?.war.checkpoints).toHaveLength(16);
    expect(rehydrated.aiPilots).toEqual(aiPilots);

    const deltaBatch: GlowWorldDelta = {};
    expect(isWorldDeltaEmpty(deltaBatch)).toBe(true);
    const matchDelta = matchCtrl.consumeDirtyDelta()!;
    expect(mergeWorldDeltas(deltaBatch, { rules, matchDelta, aiPilots })).toBe(true);
    expect(isWorldDeltaEmpty(deltaBatch)).toBe(false);
    expect(deltaBatch.rules?.aiBackfill).toBe('auto_balance');
    expect(deltaBatch.matchDelta?.snapshot.mode).toBe('citadel_assault');
    expect(deltaBatch.aiPilots).toHaveLength(1);

    // Balanced coalition backfill across 1..8 humans
    const soloPlan = resolveCoalitionAiBackfillPlan('auto_balance', ['weavers'], 'coalition_pvp');
    expect(soloPlan).toHaveLength(3);
    expect(soloPlan.map((s) => s.factionId)).toEqual(
      expect.arrayContaining(['archivists', 'architects', 'reclaimers']),
    );
    const fullHumanPlan = resolveCoalitionAiBackfillPlan(
      'auto_balance',
      ['weavers', 'weavers', 'archivists', 'archivists', 'architects', 'architects', 'reclaimers', 'reclaimers'],
      'coalition_pvp',
    );
    expect(fullHumanPlan).toHaveLength(0);
  });

  it('replicates humanFactions in GlowWorldDelta and exposes real scalar speed on RemotePlayerManager', () => {
    const emptyDelta: GlowWorldDelta = {};
    expect(isWorldDeltaEmpty(emptyDelta)).toBe(true);
    expect(mergeWorldDeltas(emptyDelta, { humanFactions: { 2: 'architects', 3: 'reclaimers' } })).toBe(
      true,
    );
    expect(isWorldDeltaEmpty(emptyDelta)).toBe(false);
    expect(emptyDelta.humanFactions).toEqual({ 2: 'architects', 3: 'reclaimers' });

    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    let clockMs = 1000;
    const manager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      now: () => clockMs,
    });

    manager.onPlayerJoined(2, 'NOVA', false);
    manager.setSlotMeta(2, { factionId: 'architects' });
    manager.onPoseReceived(
      2,
      makePose({ x: 0, y: 2, z: 0, vx: 30, vy: 0, vz: 40, boosting: false }),
      clockMs,
    );
    clockMs += 100;
    manager.onPoseReceived(
      2,
      makePose({ x: 3, y: 2, z: 4, vx: 30, vy: 0, vz: 40, boosting: false }),
      clockMs,
    );
    manager.update(0.016, 1.0, clockMs);

    const pilot = manager.getRemoteMapPilots().find((p) => p.playerId === 2)!;
    expect(pilot).toBeDefined();
    expect(pilot.factionId).toBe('architects');
    expect(pilot.speed).toBeCloseTo(50, 1);
    expect(pilot.vx).toBeCloseTo(30, 1);
    expect(pilot.vz).toBeCloseTo(40, 1);

    const snap = manager.getRemotePlayerState(2)!;
    expect(snap.speed).toBeCloseTo(50, 1);

    manager.dispose();
    surfaceMaterial.dispose();
  });
});
