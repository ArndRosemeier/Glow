import * as THREE from 'three';
import {
  ActorSystem,
  AiPilotSystem,
  QUANTA_TIER_SPECS,
  QuantaSystem,
  type ActorSystemStats,
  type AiStructureTarget,
  type AiWorldPilotTarget,
  type QuantaTier,
} from './actors/index.ts';
import {
  AudioEngine,
  type HitConfirmKind,
  type MusicThemeMode,
  type MusicTrackId,
} from './audio/index.ts';
import {
  DestructionSystem,
  SectorDeltaLog,
  type DamageResult,
  type DestructionStats,
} from './destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FACTION_FORM_GIFTS,
  FactionSignalSystem,
  FactionSystem,
  SyncInteractionState,
  biomeToOwnerFaction,
  executeSyncInteraction,
  findNearestSyncCandidate,
  type AiWingmanCandidate,
  type FactionId,
  type FactionStandingEntry,
  type SignalCompletionEvent,
  type SyncCandidate,
} from './factions/index.ts';
import {
  CelebrationFx,
  CourierPacketFx,
  DataStreamSystem,
  ElasticSlingshotFx,
  SyncRingFx,
} from './fx/index.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_PLAYER_FORM_IDS,
  BeamCutterSystem,
  CameraRig,
  CycleController,
  EnergyBoltSystem,
  EnergyPool,
  FORM_ACCENT_CSS,
  FORM_ACCENT_HEX,
  FORM_OVERCLOCKS,
  FORM_UNLOCK_HINTS,
  FormRegistry,
  FormUnlockStore,
  MorphFlashEffect,
  SeismicCannonSystem,
  SiegeMonolithForm,
  TargetingSystem,
  TitleCameraDirector,
  UpgradeStore,
  VECTOR_CYCLE_FORM_ID,
  computeMirrorPulseFalloffDamage,
  computeSeismicFalloffDamage,
  createDeltaWingFormDefinition,
  createHoverPrismFormDefinition,
  createSiegeMonolithFormDefinition,
  createVectorCycleFormDefinition,
  type CoreSubroutineId,
  type CycleMotionState,
  type FormOverclockId,
  type GameMode,
  type MorphResult,
  type PlayerFormDefinition,
  type PlayerFormId,
  type PlayerFormVisual,
  type PlayerInputState,
  type SurfaceSample,
  type TargetableEntity,
  type TargetingHudSnapshot,
  type TitleCameraShotId,
  type WorldHit,
  type WorldQuery,
} from './player/index.ts';
import {
  SaveSlotStore,
  type GameSaveSnapshot,
  type SaveSlotSummary,
  type SaveSnapshotPayload,
  type SaveWriteResult,
  type SaveableGameMode,
} from './persistence/saveStore.ts';
import {
  GLOW_PROTOCOL_VERSION,
  GlowNetSession,
  MAX_TOTAL_REMOTE_SLOTS,
  MatchModeController,
  MatchModeVisuals,
  RemotePlayerManager,
  applySerializedDeltaLog,
  applyWorldDeltaToLog,
  buildInviteUrl,
  isAiPilotId,
  parseGlowRoomMeta,
  parseRoomCodeFromSearch,
  serializeDeltaLog,
  type FactionWarBeaconTarget,
  type GlowClientMsg,
  type GlowWorldDelta,
  type GlowWorldSnapshot,
  type MatchModeConfig,
  type MatchModeId,
  type MatchPilotInput,
  type NetConnectionStatus,
  type PilotHitWeaponKind,
  type RemoteMapPilot,
  type SerializedAiPilotMeta,
} from './net/index.ts';
import { RendererPipeline } from './render/index.ts';
import {
  BLOOM_PRESET_MULTIPLIER,
  BoostDockOverlay,
  CelebrationBanner,
  ChangelogModal,
  FORM_CELEBRATION_HIGHLIGHT,
  FieldGuideModal,
  GlowHud,
  MatchHud,
  MultiplayerModal,
  OnboardingGuideOverlay,
  OnboardingStore,
  PoiHudMarkerOverlay,
  SaveLoadModal,
  SettingsModal,
  SettingsStore,
  SignalModal,
  TouchControlsOverlay,
  UpgradeModal,
  VectorMinimap,
  WorldMapModal,
  WorldMapStore,
  applyCanvasTouchLock,
  createUpgradeModalViewState,
  formatBoostDockCoreLabel,
  getActiveFormOverclockSlots,
  installGlobalMouseCapture,
  isEditableTextTarget,
  projectPoiHudMarkers,
  type CelebrationEvent,
  type CelebrationTier,
  type FieldGuideChapterId,
  type FormStripSlotHud,
  type GlowSettings,
  type HudMultiplayerRoomState,
  type MatchHudWingmanInfo,
  type MatchObjectiveWaypointInput,
  type MatchSelectionConfig,
  type PoiHudCandidate,
  type PoiHudCategory,
  type PoiHudSettings,
  type SaveLoadModalState,
  type TargetingMode,
  type TouchControlsMode,
} from './ui/index.ts';
import { APP_VERSION } from './version.ts';
import {
  ABYSS_Y,
  FORM_REWARD_META,
  HIGHWAY_SPACING,
  RELIC_SHRINE_ABSORB_RADIUS,
  SectorManager,
  evalBaseTerrainHeight,
  evaluateEWHighway,
  evaluateNSHighway,
  formatMegastructureLabel,
  isChasmAt,
  worldToSectorCoord,
} from './world/index.ts';

const DEFAULT_WORLD_SEED = 42019;
const SPAWN_Z = 36;
const MAX_FRAME_DT = 0.05;
const MOUSE_STEER_YAW_SENS = 0.0042;
const MOUSE_STEER_PITCH_SENS = 0.0036;
const NORMAL_AUTOSAVE_INTERVAL_SEC = 45;
const ROGUE_AUTOSAVE_INTERVAL_SEC = 30;

export interface GlowDebugStats {
  version: string;
  worldSeed: number;
  bootReady: boolean;
  mode: GameMode;
  activeFormId: PlayerFormId;
  playing: boolean;
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  activeSectors: number;
  registeredShaders: number;
  runtimeCompiles: number;
  prewarmCount: number;
  prewarmTotalMs: number;
  maxCompileMs: number;
  budgetViolations: number;
  playerPos: { x: number; y: number; z: number };
  yaw: number;
  speed: number;
  energy: number;
  integrity: number;
  surfaceType: SurfaceSample['surfaceType'];
  biomeId: string;
  biomeName: string;
  activeBolts: number;
  zoom: number;
  destroyedStructures: number;
  activeFallingBodies: number;
  activeShards: number;
  clearedParcels: number;
  actorsTotal: number;
  actorsHarvesters: number;
  actorsBuilders: number;
  actorsEnforcers: number;
  builtStructures: number;
  quantaCollected: number;
  activeQuanta: number;
  targetingMode: TargetingMode;
  lockedTargetId: string | null;
  settingsOpen: boolean;
  changelogOpen: boolean;
  worldMapOpen: boolean;
  fieldGuideOpen: boolean;
  signalModalOpen: boolean;
  multiplayerModalOpen: boolean;
  remotePilotCount: number;
  netStatus: NetConnectionStatus;
  activeSignalKind: string | null;
  activeSignalTitle: string | null;
  completedSignals: number;
  syncCandidateKind: string | null;
  onboardingStep: string | null;
  liveRelayGates: number;
  destroyedRelayGates: number;
  activeDispatches: number;
  exploredSectors: number;
  totalRicochets: number;
  activeMegastructures: number;
  activeGrandPlans: number;
  graftedAdditions: number;
  activeDataStreams: number;
  totalDataStreamsEmitted: number;
  ambientSkyBusPackets: number;
  unlockedForms: PlayerFormId[];
  activeRelicShrines: number;
  activeBlueprintVaults: number;
  activeBeamBounces: number;
  activeShockwaves: number;
  activeRiftPlumes: number;
  activeElasticBumpers: number;
  abyssSlingshots: number;
  elasticBounces: number;
  activeTunnels: number;
  activeCenterpieces: number;
  touchControlsActive: boolean;
  matchMode: MatchModeId;
  aiPilotCount: number;
  aiWingmanCount: number;
  lightRunCheckpoint: number | null;
  prismCrownCarrierId: number | null;
  upgradeModalOpen: boolean;
  quantaBalance: number;
  reactorDrainPerSec: number;
  reactorPowered: boolean;
  reactorStandby: boolean;
  mirrorPulseCount: number;
  reassembling: boolean;
  reassemblyProgress: number;
  activeMusicTrack: MusicTrackId;
  musicThemeMode: MusicThemeMode;
  gameplaySfxMuted: boolean;
  gameplaySfxBusGain: number;
  musicVolume: number;
  sfxVolume: number;
  titleCameraShotId: TitleCameraShotId;
  matchBriefingActive: boolean;
  matchBriefingCountdown: string | null;
  objectiveWaypointLabel: string | null;
  objectiveWaypointOffScreen: boolean;
  celebrationActive: boolean;
  celebrationTitle: string | null;
  celebrationFxActive: boolean;
  visiblePoiHudMarkers: number;
  boostDockVisible: boolean;
  saveLoadModalOpen: boolean;
}

export interface DebugDestructibleTarget {
  id: string;
  kind: string;
  position: { x: number; y: number; z: number };
  distance: number;
  hasChildren: boolean;
}

export interface DebugMegastructureSummary {
  id: string;
  sx: number;
  sz: number;
  biomeId: string;
  center: { x: number; y: number; z: number };
  radius: number;
  topology: string;
  vaultStyle: string;
  circulation: string;
  portalConfig: string;
  portalCount: number;
}

export interface GlowDebugHook {
  startMode(mode: GameMode, opts?: { fresh?: boolean; seed?: number; rollSeed?: boolean }): void;
  returnToTitle(): void;
  morphForm(formId: PlayerFormId, free?: boolean): MorphResult;
  teleportTo(x: number, z: number, yaw?: number, referenceY?: number): void;
  setZoom(level: number): void;
  setForwardSpeed(speed: number): void;
  fireBolt(): boolean;
  setTelemetryVisible(visible: boolean): void;
  setSettingsOpen(open: boolean): void;
  setChangelogOpen(open: boolean): void;
  setWorldMapOpen(open: boolean): void;
  setFieldGuideOpen(open: boolean): void;
  openFieldGuideChapter(id: FieldGuideChapterId): void;
  setSignalModalOpen(open: boolean): void;
  setMultiplayerModalOpen(open: boolean): void;
  setUpgradeModalOpen(open: boolean): void;
  stageSubroutinesModalDemo(): {
    upgradeModalOpen: boolean;
    quantaBalance: number;
    drainPerSec: number;
    loadMultiplier: number;
  };
  stageMirrorResonanceAndQuantaDemo(): {
    mirrorId: string;
    mirrorPulseCount: number;
    pulseRadius: number;
    pulseDamage: number;
    quantaTiers: Record<QuantaTier, number>;
  } | null;
  stageNormalBaseReassemblyDemo(): {
    mode: GameMode;
    quantaAfterDeath: number;
    reassembling: boolean;
    reassemblyProgress: number;
    baseName: string;
  };
  setMatchMode(
    mode: MatchModeId,
    opts?: {
      laps?: 1 | 2 | 3;
      pvpSparring?: boolean;
      aiPilotCount?: number;
      pledgedFactionId?: FactionId;
    },
  ): void;
  setAiPilotCount(count: number): number;
  stageRemotePilotsDemo(): {
    remotePilotCount: number;
    forms: PlayerFormId[];
    visibleLabels: number;
    mapPilots: number;
  };
  stageAiPilotEscortDemo(): {
    aiPilotCount: number;
    aiWingmanCount: number;
    visibleLabels: number;
    syncOk: boolean;
  };
  stageLightRunDemo(): {
    matchMode: MatchModeId;
    checkpoints: number;
    activeCheckpoint: number;
    aiPilotCount: number;
  };
  stageFactionWarDemo(): {
    matchMode: MatchModeId;
    pledgedFaction: FactionId;
    scores: Record<FactionId, number>;
  };
  stagePrismCrownDemo(): {
    matchMode: MatchModeId;
    crownPos: { x: number; y: number; z: number };
    carrierId: number | null;
    aiPilotCount: number;
  };
  setTargetingMode(mode: TargetingMode): void;
  setTouchControlsMode(mode: TouchControlsMode): void;
  cycleTargetLock(): string | null;
  getNearbyDestructible(maxDist?: number, preferWithChildren?: boolean): DebugDestructibleTarget | null;
  damageStructure(id: string, damage: number, hitDir?: [number, number, number]): DamageResult;
  getDestructionStats(): DestructionStats;
  stageFactionDemo(): {
    harvesterId: string;
    builderId: string;
    enforcerId: string;
    targetSpireId: string | null;
    builtStructureId: string;
  };
  stageRelayGateDispatchDemo(): {
    gateId: string;
    factionId: string;
    position: { x: number; y: number; z: number };
  } | null;
  stageMirrorRicochetDemo(): {
    mirrorId: string;
    mirrorPos: { x: number; y: number; z: number };
    fired: boolean;
  } | null;
  stageHoverPrismBeamDemo(): {
    mirrorId: string;
    beamActive: boolean;
    bounces: number;
  } | null;
  stageDeltaWingFlightDemo(): {
    altitude: number;
    salvoFired: boolean;
    activeBolts: number;
  };
  stageSiegeShockwaveDemo(): {
    fired: boolean;
    activeShockwaves: number;
    destroyedStructures: number;
  };
  stageRelicAndVaultDemo(): {
    shrineId: string | null;
    vaultId: string | null;
    position: { x: number; y: number; z: number };
  } | null;
  stageRiftUpdraftDemo(): {
    riftAnchorCount: number;
    vantageDist: number;
    target: { x: number; y: number; z: number };
  } | null;
  stageAbyssTrampolineJetDemo(): {
    chasmPoint: { x: number; y: number; z: number };
    waveActive: boolean;
    jetActive: boolean;
    playerY: number;
  } | null;
  stageElasticBumperDemo(): {
    bumperId: string;
    launchSpeed: number;
    elasticBounces: number;
    overspeedRemaining: number;
  } | null;
  stageSyncAndSignalDemo(): {
    builderId: string;
    overchargeOk: boolean;
    activeSignalTitle: string | null;
    activeSignalKind: string | null;
    syncPrompt: string | null;
    onboardingStep: string | null;
    syncRingsActive: number;
  } | null;
  getMegastructures(): DebugMegastructureSummary[];
  teleportToMegastructureInterior(
    targetSx?: number,
    targetSz?: number,
    upperTier?: boolean,
  ): DebugMegastructureSummary | null;
  teleportToTunnel(
    targetSx?: number,
    targetSz?: number,
  ): {
    tunnelId: string;
    length: number;
    headroomM: number;
    surfaceType: string;
  } | null;
  teleportToCenterpiece(
    targetSx?: number,
    targetSz?: number,
  ): {
    centerpieceId: string;
    kind: string;
    label: string;
    peakHeight: number;
    vantageDist: number;
  } | null;
  stageMegastructureCollapseDemo(
    targetSx?: number,
    targetSz?: number,
  ): { megastructureId: string; blastedColumns: number; totalCascaded: number } | null;
  stageGrandPlanAndDataStreamDemo(
    targetSx?: number,
    targetSz?: number,
  ): {
    megastructureId: string;
    builderId: string;
    graftId: string | null;
    streamsEmitted: number;
  } | null;
  triggerCelebrationDemo(formId?: PlayerFormId): {
    active: boolean;
    tier: CelebrationTier | null;
    title: string | null;
    actionChip: string | null;
    formId: PlayerFormId;
    fxActive: boolean;
    highlightedSlots: PlayerFormId[];
    queueLength: number;
  };
  setPoiHudCategory(category: PoiHudCategory, enabled: boolean): void;
  setTitleCameraShot(index: number): TitleCameraShotId;
  stageBoostDockActiveDemo(): {
    boostDockVisible: boolean;
    boosting: boolean;
    activeOverclocks: FormOverclockId[];
    coreLabel: string;
    quanta: number;
    drainPerSec: number;
    heatLevel: string;
  };
  openSaveLoadModal(initialTab?: SaveableGameMode): void;
  closeSaveLoadModal(): void;
  saveNamedGame(name: string, overwriteSlotId?: string): SaveWriteResult;
  triggerAutosave(): SaveWriteResult;
  loadSaveSlot(slotId: string): boolean;
  getSaveState(): {
    normalSlots: SaveSlotSummary[];
    rogueSlot: SaveSlotSummary | null;
    hasRogueAutosave: boolean;
    activeRunName: string;
    lastAutosaveMs: number | null;
    modalOpen: boolean;
  };
  clearAllSaves(): void;
  getActorStats(): ActorSystemStats;
  getFactionStandings(): FactionStandingEntry[];
  getStats(): GlowDebugStats;
}

declare global {
  interface Window {
    __GLOW_DEBUG__?: GlowDebugHook;
  }
}

/** Resolves a safe drivable surface near (x, z), snapping onto the nearest highway deck if over the abyss. */
function resolveSafeSurfacePose(
  sectorManager: SectorManager,
  x: number,
  z: number,
  seed: number,
  referenceY?: number,
): { pos: THREE.Vector3; surface: SurfaceSample } {
  const direct = sectorManager.sampleSurface(x, z, referenceY);
  if (direct.surfaceType !== 'abyss') {
    return { pos: new THREE.Vector3(x, direct.height, z), surface: direct };
  }

  // Try snapping onto the nearest elevated arterial spline centerline
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const ns = evaluateNSHighway(z, kx, seed);
  const ew = evaluateEWHighway(x, kz, seed);
  const dNS = Math.abs(x - ns.offset);
  const dEW = Math.abs(z - ew.offset);

  const candidates: Array<[number, number]> =
    dNS <= dEW
      ? [
          [ns.offset, z],
          [x, ew.offset],
        ]
      : [
          [x, ew.offset],
          [ns.offset, z],
        ];

  for (const [cx, cz] of candidates) {
    if (Math.hypot(cx - x, cz - z) <= 40) {
      const sample = sectorManager.sampleSurface(cx, cz);
      if (sample.surfaceType !== 'abyss') {
        return { pos: new THREE.Vector3(cx, sample.height, cz), surface: sample };
      }
    }
  }

  // Fallback: spiral search for nearest drivable plate or highway deck
  for (let radius = 4; radius <= 48; radius += 4) {
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const sx = x + Math.cos(angle) * radius;
      const sz = z + Math.sin(angle) * radius;
      const sample = sectorManager.sampleSurface(sx, sz);
      if (sample.surfaceType !== 'abyss') {
        return { pos: new THREE.Vector3(sx, sample.height, sz), surface: sample };
      }
    }
  }

  return { pos: new THREE.Vector3(x, Math.max(direct.height, 6), z), surface: direct };
}

/** Finds the nearest real fault-rift cell center around the origin for deterministic staging. */
function findNearestRiftCell(seed: number): { x: number; z: number } | null {
  let riftX = 0;
  let riftZ = 0;
  let found = false;
  let bestDistSq = Infinity;
  for (let gx = -56; gx <= 56; gx += 2) {
    for (let gz = -56; gz <= 56; gz += 2) {
      const wx = gx * 16 + 8;
      const wz = gz * 16 + 8;
      const d2 = wx * wx + wz * wz;
      if (d2 >= bestDistSq) continue;
      if (isChasmAt(wx, wz, seed)) {
        bestDistSq = d2;
        riftX = wx;
        riftZ = wz;
        found = true;
      }
    }
  }
  return found ? { x: riftX, z: riftZ } : null;
}

function rollRandomWorldSeed(): number {
  return 10000 + Math.floor(Math.random() * 90000);
}

/**
 * Computes relative attacker angle in the player-forward XZ frame:
 * `0` = front, `+PI/2` = right, `PI` = rear, `-PI/2` = left.
 */
function computeRelativeDamageAngle(playerYaw: number, dx: number, dz: number): number | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || dx * dx + dz * dz < 1e-6) {
    return null;
  }
  const sinY = Math.sin(playerYaw);
  const cosY = Math.cos(playerYaw);
  // Forward = (-sinY, -cosY), Right = (cosY, -sinY)
  const localFwd = dx * -sinY + dz * -cosY;
  const localRight = dx * cosY + dz * -sinY;
  return Math.atan2(localRight, localFwd);
}

function bootstrap(): void {
  const canvas = document.getElementById('glow-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;

  let activeWorldSeed = DEFAULT_WORLD_SEED;

  // 1. Core Three.js scene, camera & WebGL2 HDR bloom pipeline (4 canonical shaders)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    0.2,
    2400,
  );

  const pipeline = new RendererPipeline({ canvas, scene, camera });
  applyCanvasTouchLock(pipeline.renderer.domElement);
  const skyDomeMesh = pipeline.createSkyDomeMesh(1950);
  scene.add(skyDomeMesh);

  // 2. Persistent delta log & streaming multi-biome world (reuses canonical tronVectorSurface + tronCircuitAbyss + tronRibbonEffect)
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    abyssMaterial: pipeline.circuitAbyssMaterial,
    deltaLog,
    seed: activeWorldSeed,
    streamRadius: 2,
    maxBuildsPerFrame: 2,
  });
  pipeline.trackMaterial(sectorManager.moteMaterial);
  for (const haloMat of sectorManager.getShrineHaloMaterials()) {
    pipeline.trackMaterial(haloMat);
  }

  // 3. Modular autonomous player form registry: register & pre-mount all 4 forms BEFORE prewarm()
  const formRegistry = new FormRegistry();
  formRegistry.register(createVectorCycleFormDefinition());
  formRegistry.register(createHoverPrismFormDefinition());
  formRegistry.register(createDeltaWingFormDefinition());
  formRegistry.register(createSiegeMonolithFormDefinition());

  const formVisuals = new Map<PlayerFormId, PlayerFormVisual>();
  for (const formId of ALL_PLAYER_FORM_IDS) {
    const visual = formRegistry.get(formId).createVisual({
      surfaceMaterial: pipeline.vectorSurfaceMaterial,
      onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    });
    visual.mount(scene);
    visual.setVisible(formId === VECTOR_CYCLE_FORM_ID);
    formVisuals.set(formId, visual);
  }

  const morphEffect = new MorphFlashEffect({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(morphEffect.group);

  // Pre-allocate 13 remote+AI pilot slots (7 human + 6 AI) x 4 forms + MorphFlashEffect BEFORE pipeline.prewarm()
  const remotePlayerManager = new RemotePlayerManager({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    maxSlots: MAX_TOTAL_REMOTE_SLOTS,
  });

  // Pre-allocate Light-Run checkpoint rings, golden guide spire & Prism Crown sky-beacon BEFORE pipeline.prewarm()
  const matchModeVisuals = new MatchModeVisuals({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });

  const aiPilotSystem = new AiPilotSystem(activeWorldSeed);
  const matchModeController = new MatchModeController(activeWorldSeed, {
    mode: 'free_roam',
    laps: 2,
    pvpSparring: false,
    aiPilotCount: 2,
    seed: activeWorldSeed,
  });

  const elasticSlingshotFx = new ElasticSlingshotFx({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(elasticSlingshotFx.group);

  const syncRingFx = new SyncRingFx({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(syncRingFx.group);

  const courierPacketFx = new CourierPacketFx({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(courierPacketFx.group);

  const celebrationFx = new CelebrationFx({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(celebrationFx.group);

  const formUnlockStore = new FormUnlockStore();
  const upgradeStore = new UpgradeStore();
  const vaultAlarmCount = new Map<string, number>();

  // 4. Spawn precisely on the grounded Origami Reach spline highway facing north (-Z)
  const spawnHw = evaluateNSHighway(SPAWN_Z, 0, activeWorldSeed);
  const spawnPos = new THREE.Vector3(spawnHw.offset, spawnHw.height, SPAWN_Z);
  let spawnYaw = Math.atan2(spawnHw.dOffset, 1);

  // 5. Audio, HUD, EnergyPool, CycleController, CameraRig, TitleCameraDirector, DestructionSystem, and Multi-Form Weapons
  const audio = new AudioEngine();
  audio.setGameplaySfxMuted(true);
  const energyPool = new EnergyPool();
  const cameraRig = new CameraRig(camera, { initialZoom: 0.76 });
  const titleCameraDirector = new TitleCameraDirector({ seed: activeWorldSeed, spawnPos });

  const setActiveWorldSeed = (nextSeed: number): boolean => {
    const normalized =
      Number.isFinite(nextSeed) && Math.trunc(nextSeed) > 0
        ? Math.trunc(nextSeed)
        : DEFAULT_WORLD_SEED;
    if (normalized === activeWorldSeed) return false;
    activeWorldSeed = normalized;
    sectorManager.setSeed(activeWorldSeed);
    const nextHw = evaluateNSHighway(SPAWN_Z, 0, activeWorldSeed);
    spawnPos.set(nextHw.offset, nextHw.height, SPAWN_Z);
    spawnYaw = Math.atan2(nextHw.dOffset, 1);
    titleCameraDirector.setSeed(activeWorldSeed, spawnPos);
    return true;
  };

  let playing = false;
  let bootReady = false;
  let debugForcedSpeed: number | null = null;
  let mouseFireHeld = false;
  let middleDragging = false;
  let rmbSteeringHeld = false;
  let pendingSteerYawDelta = 0;
  let pendingSteerPitchDelta = 0;
  let lastDominantBiomeId = '';
  let smoothFps = 60;
  let smoothFrameMs = 16.67;
  let elapsedSec = 0;
  let elapsedPlaySec = 0;
  let cameraZoomChanged = false;
  let latestSyncCandidate: SyncCandidate | null = null;
  let prevFiringBeam = false;
  let lastBeamHitConfirmAt = -999;
  let pendingIncomingDamageAngle: number | null = null;
  let pendingStructureAttackerFaction: FactionId | null = null;
  const recoveredVaultCoreIds = new Set<string>();
  const tmpAiLosDir = new THREE.Vector3();
  let cachedAiStructures: AiStructureTarget[] = [];
  let cachedAiStructuresAt = -999;

  // v0.013 Live Quanta Upkeep, Form Overclocks, Mirror Resonance AoE & Base Reassembly runtime state
  let prevReactorPowered = true;
  let mirrorPulseCount = 0;
  let wakeZapAccum = 0;
  let prismSplitCooldown = 0;
  let repulsorNovaCooldown = 0;
  let prevJumpHeld = false;
  let reassemblyScanTimer = 0;
  let lastBuilderOverchargeAt = -999;
  let lastCombatEventAt = -999;
  let returnToTitleScreenRef: ((opts?: { skipAutosave?: boolean }) => void) | null = null;
  let syncUpgradeModifiersRef: ((opts?: { silent?: boolean }) => void) | null = null;
  let syncUpgradeModalRef: (() => void) | null = null;

  // v0.021 Named Save Slots, Periodic Autosave & Single-Slot Rogue Ironman runtime state
  const saveSlotStore = new SaveSlotStore();
  let activeRunName = 'ORIGAMI RUN';
  let autosaveCountdownSec = NORMAL_AUTOSAVE_INTERVAL_SEC;
  let lastAutosaveMs: number | null = null;
  let rogueDirtySinceManualSave = false;
  let saveCurrentRunManualRef: ((rawName: string, overwriteSlotId?: string) => SaveWriteResult) | null = null;
  let performAutosaveRef: ((reason: 'periodic' | 'milestone' | 'exit') => SaveWriteResult) | null = null;
  let loadSaveSlotRef: ((slotId: string) => boolean) | null = null;
  let syncSaveUiStateRef: (() => void) | null = null;
  let buildSaveModalStateRef: ((initialTab?: SaveableGameMode) => SaveLoadModalState) | null = null;
  let openSaveLoadModalRef: ((initialTab?: SaveableGameMode) => void) | null = null;

  // Multiplayer & Match Mode runtime state
  const SOLO_LOCAL_PILOT_ID = 0;
  let isApplyingRemoteDelta = false;
  let snapshotSeqTick = 0;
  const silencedRelayGateIds = new Set<string>();
  const pilotNameById = new Map<number, string>();
  const humanFactionById = new Map<number, FactionId>();
  const factionWarPilotHp = new Map<number, number>();
  let desiredAiPilotCount = 2;
  let pledgedFactionId: FactionId = 'weavers';
  let currentMatchConfig: MatchModeConfig = {
    mode: 'free_roam',
    laps: 2,
    pvpSparring: false,
    aiPilotCount: 2,
    seed: activeWorldSeed,
  };
  let latestReplicatedAiMeta: SerializedAiPilotMeta[] = [];
  let demoRoomPillState: HudMultiplayerRoomState | null = null;
  let netSessionRef: GlowNetSession | null = null;
  let syncMultiplayerModalRef: (() => void) | null = null;
  let copyCurrentInviteLinkRef: (() => void) | null = null;
  let applyMatchConfigRef: ((config: MatchSelectionConfig, opts?: { notify?: boolean }) => void) | null = null;

  const input: PlayerInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
  };
  const mergedInput: PlayerInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    steerYawDelta: 0,
    steerPitchDelta: 0,
    mouseSteerActive: false,
  };

  let dockBoostHeld = false;
  let boostDockRef: BoostDockOverlay | null = null;
  let touchControlsRef: TouchControlsOverlay | null = null;
  let tryExecuteSyncRef: (() => void) | null = null;

  const resetInputs = (): void => {
    input.forward = false;
    input.backward = false;
    input.left = false;
    input.right = false;
    input.boost = false;
    input.jump = false;
    input.descend = false;
    input.fire = false;
    dockBoostHeld = false;
    mouseFireHeld = false;
    middleDragging = false;
    rmbSteeringHeld = false;
    pendingSteerYawDelta = 0;
    pendingSteerPitchDelta = 0;
    boostDockRef?.resetInputs();
    touchControlsRef?.resetInputs();
  };

  const appContainer = document.getElementById('app');
  const settingsStore = new SettingsStore();
  const targetingSystem = new TargetingSystem();
  let latestTargetingHud: TargetingHudSnapshot = {
    mode: settingsStore.get().targetingMode,
    autoLockMode: settingsStore.get().autoLockMode,
    locked: null,
    secondaryLocks: [],
    offscreenThreats: [],
  };

  const playUiChime = (volume = 0.48, playbackRate = 1.14): void => {
    audio.unlock();
    if (!playing) return;
    audio.playSfx('ui_chime', { volume, playbackRate });
  };

  const worldMapStore = new WorldMapStore();
  const factionSignalSystem = new FactionSignalSystem();
  const syncInteractionState = new SyncInteractionState();
  const onboardingStore = new OnboardingStore();

  let hudRef: GlowHud | null = null;
  let onboardingGuideRef: OnboardingGuideOverlay | null = null;
  let refreshSignalsModalRef: (() => void) | null = null;

  const matchHud = new MatchHud(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onRematch: () => {
      applyMatchConfigRef?.({
        matchMode: currentMatchConfig.mode,
        aiPilotCount: desiredAiPilotCount,
        pvpSparring: Boolean(currentMatchConfig.pvpSparring),
        laps: currentMatchConfig.laps ?? 2,
        pledgedFactionId,
      });
    },
    onReturnFreeRoam: () => {
      applyMatchConfigRef?.({
        matchMode: 'free_roam',
        aiPilotCount: desiredAiPilotCount,
        pvpSparring: false,
        laps: currentMatchConfig.laps ?? 2,
        pledgedFactionId,
      });
    },
  });

  const celebrationBanner = new CelebrationBanner(appContainer);
  const poiHudOverlay = new PoiHudMarkerOverlay(appContainer);
  let activePoiHudSettings: PoiHudSettings = settingsStore.get().poiHudMarkers;
  const poiHudCandidates: PoiHudCandidate[] = [];

  const replayOnboardingHints = (): void => {
    onboardingGuideRef?.replay();
    hudRef?.notifyWorldEvent('ONBOARDING HINTS REPLAY ENABLED', '#2cf6ff');
  };

  const settingsModal = new SettingsModal(appContainer, settingsStore, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onOpenSaves: () => {
      openSaveLoadModalRef?.();
    },
    onReplayOnboarding: () => {
      replayOnboardingHints();
      settingsModal.close();
    },
    onReturnToTitle: () => {
      returnToTitleScreenRef?.();
    },
    onCycleMusicTheme: () => {
      const next = audio.cycleMusicTheme();
      settingsStore.update({ musicTheme: next });
      settingsModal.setActiveTrackLabel(audio.getActiveMusicTrackMeta().label);
    },
    onClose: () => {
      resetInputs();
    },
  });

  const changelogModal = new ChangelogModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onClose: () => {
      resetInputs();
    },
  });

  const worldMapModal = new WorldMapModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onClose: () => {
      resetInputs();
    },
  });

  const fieldGuideModal = new FieldGuideModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onReplayOnboarding: () => {
      replayOnboardingHints();
      fieldGuideModal.close();
    },
    onClose: () => {
      resetInputs();
    },
  });

  const signalModal = new SignalModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onRefreshOffers: () => {
      refreshSignalsModalRef?.();
    },
    onAcceptOffer: (offer) => {
      const accepted = factionSignalSystem.acceptSignal(offer, elapsedSec);
      factionSignalSystem.syncToWorldMap(worldMapStore);
      audio.playSyncPulse('handshake');
      hudRef?.notifyWorldEvent(
        `SIGNAL ACCEPTED · ${accepted.title}`,
        FACTION_DEFINITIONS[accepted.factionId].cssColor,
      );
      refreshSignalsModalRef?.();
      signalModal.close();
    },
    onAbandonActive: () => {
      const abandoned = factionSignalSystem.abandonSignal(worldMapStore);
      if (abandoned) {
        hudRef?.notifyWorldEvent(`SIGNAL ABANDONED · ${abandoned.signal.title}`, '#ff942e');
      }
      refreshSignalsModalRef?.();
    },
    onClose: () => {
      resetInputs();
    },
  });

  const multiplayerModal = new MultiplayerModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onCallsignChange: (callsign) => {
      netSessionRef?.setCallsign(callsign);
      syncMultiplayerModalRef?.();
    },
    onApplyMatchConfig: (cfg) => {
      applyMatchConfigRef?.(cfg, { notify: true });
    },
    onCreateRoom: ({ name, isPublic, mode, matchMode, aiPilotCount, pvpSparring, laps, pledgedFactionId: pledge }) => {
      const session = netSessionRef;
      if (!session) return;
      applyMatchConfigRef?.(
        { matchMode, aiPilotCount, pvpSparring, laps, pledgedFactionId: pledge },
        { notify: false },
      );
      void session
        .createRoom({
          name,
          isPublic,
          mode,
          worldSeed: activeWorldSeed,
          matchMode,
          aiPilotCount,
          pvpSparring,
        })
        .then((room) => {
          if (room) {
            multiplayerModal.close();
          }
          syncMultiplayerModalRef?.();
        });
    },
    onJoinRoom: (roomCode) => {
      const session = netSessionRef;
      if (!session) return;
      void session.joinRoom(roomCode).then((room) => {
        if (room) {
          multiplayerModal.close();
        }
        syncMultiplayerModalRef?.();
      });
    },
    onLeaveRoom: () => {
      demoRoomPillState = null;
      void netSessionRef?.leaveRoom().then(() => {
        syncMultiplayerModalRef?.();
      });
    },
    onRefreshLobby: () => {
      const session = netSessionRef;
      if (!session) return;
      void session.connect().then((ok) => {
        if (ok) {
          session.watchLobby(true);
          void session.listRooms().then(() => syncMultiplayerModalRef?.());
        } else {
          syncMultiplayerModalRef?.();
        }
      });
    },
    onCopyInviteLink: (code) => {
      hudRef?.notifyWorldEvent(`INVITE LINK COPIED · ROOM ${code}`, '#2cf6ff');
    },
    onClose: () => {
      netSessionRef?.watchLobby(false);
      resetInputs();
    },
  });

  const upgradeModal = new UpgradeModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.2),
    onSetCoreTier: (id, tier) => {
      upgradeStore.setCoreTier(id, tier, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
    },
    onToggleOverclock: (id) => {
      upgradeStore.toggleOverclock(id, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
    },
    onDisableAll: () => {
      upgradeStore.disableAllModules(controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
    },
    onClose: () => {
      resetInputs();
    },
  });

  const saveLoadModal = new SaveLoadModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onSaveManual: (name, overwriteSlotId) =>
      saveCurrentRunManualRef?.(name, overwriteSlotId) ?? {
        ok: false,
        error: 'invalid_input',
      },
    onSaveAndReturnToTitle: (name) => {
      const res = saveCurrentRunManualRef?.(name) ?? {
        ok: false,
        error: 'invalid_input',
      };
      if (res.ok) {
        saveLoadModal.close();
        returnToTitleScreenRef?.({ skipAutosave: true });
      }
      return res;
    },
    onLoadSlot: (slotId) => {
      loadSaveSlotRef?.(slotId);
    },
    onDeleteSlot: (slotId) => {
      saveSlotStore.deleteSlot(slotId);
      syncSaveUiStateRef?.();
    },
    onStartNewRun: (mode) => {
      saveLoadModal.close();
      startMode(mode, { fresh: true, rollSeed: true });
    },
    onClose: () => {
      resetInputs();
    },
  });

  const closeOtherModals = (
    keep?:
      | 'settings'
      | 'changelog'
      | 'worldMap'
      | 'fieldGuide'
      | 'signals'
      | 'multiplayer'
      | 'upgrades'
      | 'saveLoad',
  ): void => {
    if (keep !== 'settings') settingsModal.close();
    if (keep !== 'changelog') changelogModal.close();
    if (keep !== 'worldMap') worldMapModal.close();
    if (keep !== 'fieldGuide') fieldGuideModal.close();
    if (keep !== 'signals') signalModal.close();
    if (keep !== 'multiplayer') multiplayerModal.close();
    if (keep !== 'upgrades') upgradeModal.close();
    if (keep !== 'saveLoad') saveLoadModal.close();
  };

  const isAnyModalOpen = (): boolean =>
    settingsModal.isOpen ||
    changelogModal.isOpen ||
    worldMapModal.isOpen ||
    fieldGuideModal.isOpen ||
    signalModal.isOpen ||
    multiplayerModal.isOpen ||
    upgradeModal.isOpen ||
    saveLoadModal.isOpen();

  const openSaveLoadModal = (initialTab?: SaveableGameMode): void => {
    playUiChime(0.5, 1.2);
    resetInputs();
    if (saveLoadModal.isOpen()) {
      saveLoadModal.close();
      return;
    }
    closeOtherModals('saveLoad');
    const modalState = buildSaveModalStateRef?.(initialTab);
    if (modalState) {
      saveLoadModal.open(modalState);
    }
  };
  openSaveLoadModalRef = openSaveLoadModal;

  const openUpgradeModal = (): void => {
    playUiChime(0.5, 1.24);
    resetInputs();
    closeOtherModals('upgrades');
    syncUpgradeModalRef?.();
    upgradeModal.toggle();
  };

  const openFieldGuide = (): void => {
    playUiChime(0.5, 1.18);
    resetInputs();
    closeOtherModals('fieldGuide');
    const nowOpen = fieldGuideModal.toggle();
    if (nowOpen) {
      onboardingGuideRef?.markCompleted('tactical_map');
    }
  };

  const openSignalModal = (): void => {
    playUiChime(0.5, 1.2);
    resetInputs();
    closeOtherModals('signals');
    refreshSignalsModalRef?.();
    signalModal.toggle();
  };

  const openMultiplayerModal = (): void => {
    playUiChime(0.5, 1.2);
    resetInputs();
    closeOtherModals('multiplayer');
    syncMultiplayerModalRef?.();
    const nowOpen = multiplayerModal.toggle();
    if (nowOpen && netSessionRef) {
      const session = netSessionRef;
      void session.connect().then((ok) => {
        if (ok && multiplayerModal.isOpen) {
          session.watchLobby(true);
          void session.listRooms().then(() => syncMultiplayerModalRef?.());
        } else {
          syncMultiplayerModalRef?.();
        }
      });
    }
  };

  const openWorldMap = (): void => {
    playUiChime(0.5, 1.22);
    resetInputs();
    closeOtherModals('worldMap');
    const pos = controller.getState().position;
    worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
      formUnlockStore.isSiteClaimed(siteId, controller.mode),
    );
    factionSignalSystem.syncToWorldMap(worldMapStore);
    const nowOpen = worldMapModal.toggle(pos.x, pos.z);
    if (nowOpen) {
      onboardingGuideRef?.markCompleted('tactical_map');
    }
  };

  const onboardingGuide = new OnboardingGuideOverlay(appContainer, onboardingStore, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onOpenFieldGuide: () => openFieldGuide(),
  });
  onboardingGuideRef = onboardingGuide;

  const minimap = new VectorMinimap(appContainer, {
    onOpenWorldMap: () => openWorldMap(),
  });

  const savedCoreLoadoutByMode: Partial<Record<GameMode, Record<CoreSubroutineId, number>>> = {};

  const toggleDockOverclock = (overclockId: FormOverclockId): void => {
    if (!playing || controller.isGameOver || controller.isReassembling) return;
    const mode = controller.mode;
    const enabled = upgradeStore.toggleOverclock(overclockId, mode);
    playUiChime(0.48, enabled ? 1.24 : 0.92);
    syncUpgradeModifiersRef?.({ silent: true });
    syncUpgradeModalRef?.();
    const def = FORM_OVERCLOCKS[overclockId];
    const label =
      getActiveFormOverclockSlots(def.formId).find((s) => s.id === overclockId)?.shortLabel ??
      def.name;
    if (!enabled) {
      hudRef?.notifyWorldEvent(`${label} DISENGAGED`, '#8ab4d0');
    } else if (mode !== 'sandbox' && upgradeStore.getQuanta(mode) <= 0) {
      hudRef?.notifyWorldEvent('STANDBY — HARVEST QUANTA TO POWER', '#ff9f2e');
    } else {
      hudRef?.notifyWorldEvent(`${label} ENGAGED`, '#24ff9e');
    }
  };

  const toggleDockCoreBoost = (): void => {
    if (!playing || controller.isGameOver || controller.isReassembling) return;
    const mode = controller.mode;
    const snap = upgradeStore.getModeSnapshot(mode);
    const hasActiveCore = ALL_CORE_SUBROUTINE_IDS.some((id) => snap.coreTiers[id] > 0);
    if (hasActiveCore) {
      savedCoreLoadoutByMode[mode] = { ...snap.coreTiers };
      for (const id of ALL_CORE_SUBROUTINE_IDS) {
        upgradeStore.setCoreTier(id, 0, mode);
      }
      playUiChime(0.48, 0.9);
      syncUpgradeModifiersRef?.({ silent: true });
      syncUpgradeModalRef?.();
      hudRef?.notifyWorldEvent('CORE BOOST OFF', '#8ab4d0');
      return;
    }

    const saved = savedCoreLoadoutByMode[mode];
    const hasSaved =
      saved !== undefined && ALL_CORE_SUBROUTINE_IDS.some((id) => (saved[id] ?? 0) > 0);
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      upgradeStore.setCoreTier(id, hasSaved ? (saved[id] ?? 0) : 1, mode);
    }
    playUiChime(0.48, 1.28);
    syncUpgradeModifiersRef?.({ silent: true });
    syncUpgradeModalRef?.();
    if (mode !== 'sandbox' && upgradeStore.getQuanta(mode) <= 0) {
      hudRef?.notifyWorldEvent('STANDBY — HARVEST QUANTA TO POWER', '#ff9f2e');
    } else {
      const nextSnap = upgradeStore.getModeSnapshot(mode);
      const load = upgradeStore.getReactorLoad(mode);
      const activeCoreCount = ALL_CORE_SUBROUTINE_IDS.filter(
        (id) => nextSnap.coreTiers[id] > 0,
      ).length;
      hudRef?.notifyWorldEvent(
        `${formatBoostDockCoreLabel(activeCoreCount, load.activeCoreTiers)} ENGAGED`,
        '#2cf6ff',
      );
    }
  };

  const boostDock = new BoostDockOverlay(appContainer, {
    onBoostHoldChange: (held) => {
      dockBoostHeld = held;
      if (held) {
        debugForcedSpeed = null;
        audio.unlock();
      }
    },
    onToggleOverclock: (overclockId) => {
      toggleDockOverclock(overclockId);
    },
    onToggleCoreBoost: () => {
      toggleDockCoreBoost();
    },
    onOpenAllMods: () => {
      openUpgradeModal();
    },
  });
  boostDock.setVisible(false);
  boostDockRef = boostDock;

  let requestFormMorphRef: ((formId: PlayerFormId, options?: { free?: boolean }) => MorphResult) | null =
    null;

  const touchControls = new TouchControlsOverlay(
    appContainer,
    {
      onSync: () => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        tryExecuteSyncRef?.();
      },
      onCycleLock: () => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        const picked = targetingSystem.cycleTabLock(
          camera,
          controller.getState().position,
          getAllTargetableEntities(),
        );
        if (picked) {
          audio.playSfx('ui_chime', { volume: 0.45, playbackRate: 1.38 });
        }
      },
      onToggleMap: () => {
        if (!playing) return;
        audio.unlock();
        openWorldMap();
      },
      onSelectForm: (formId) => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        requestFormMorphRef?.(formId);
      },
    },
    settingsStore.get().touchControls,
  );
  touchControlsRef = touchControls;

  const hud = new GlowHud(appContainer, {
    onSelectMode: (mode) => startMode(mode),
    onSelectForm: (formId) => {
      if (!playing || isAnyModalOpen()) return;
      audio.unlock();
      requestFormMorphRef?.(formId);
    },
    onRebootRogue: () => startMode('rogue', { fresh: true }),
    onSwitchToSandbox: () => startMode('sandbox'),
    onOpenUpgrades: () => openUpgradeModal(),
    onOpenSaves: () => openSaveLoadModal(),
    onOpenSettings: () => {
      playUiChime(0.5, 1.1);
      resetInputs();
      closeOtherModals('settings');
      settingsModal.toggle();
    },
    onOpenChangelog: () => {
      playUiChime(0.5, 1.16);
      resetInputs();
      closeOtherModals('changelog');
      changelogModal.toggle();
    },
    onOpenWorldMap: () => openWorldMap(),
    onOpenFieldGuide: () => openFieldGuide(),
    onOpenSignals: () => openSignalModal(),
    onOpenMultiplayer: () => openMultiplayerModal(),
    onCopyRoomInvite: () => {
      playUiChime(0.45, 1.24);
      copyCurrentInviteLinkRef?.();
    },
    onLeaveMultiplayerRoom: () => {
      playUiChime(0.45, 0.92);
      demoRoomPillState = null;
      remotePlayerManager.clearAll();
      void netSessionRef?.leaveRoom().then(() => syncMultiplayerModalRef?.());
    },
    onToggleMute: () => {
      audio.toggleMute();
    },
    onTitleInteract: () => {
      audio.setGameplaySfxMuted(!playing);
      audio.unlock();
      if (!playing) {
        audio.updateMusic(0, {
          onTitleScreen: true,
          biomeId: 'origamiReach',
          matchMode: 'free_roam',
          inCombat: false,
        });
      }
    },
    onNextTitleVista: () => {
      playUiChime(0.45, 1.24);
      onTitleNextVistaRef?.();
    },
  });
  let onTitleNextVistaRef: (() => void) | null = null;
  hudRef = hud;
  hud.setBootStatus(false, 'WARMING SECTORS & CANONICAL SHADERS...');

  const applySettings = (s: Readonly<GlowSettings>): void => {
    targetingSystem.setOptions(s.targetingMode, s.autoLockMode);
    audio.setMasterVolume(s.masterVolume);
    audio.setMusicVolume(s.musicVolume);
    audio.setSfxVolume(s.sfxVolume);
    audio.setMusicEnabled(s.musicEnabled);
    audio.setMusicThemeMode(s.musicTheme);
    audio.setEngineHumEnabled(s.engineHumEnabled);
    settingsModal.setActiveTrackLabel(audio.getActiveMusicTrackMeta().label);
    pipeline.setBloomMultiplier(BLOOM_PRESET_MULTIPLIER[s.bloomPreset]);
    cameraRig.setShakeScale(s.cameraShake);
    cameraRig.setInvertY(s.invertLookY);
    touchControls.setMode(s.touchControls);
    hud.setHintsVisible(s.showHints);
    hud.setTelemetryVisible(s.showTelemetry);
    minimap.setVisible(playing && s.showMinimap);
    minimap.setOrientation(s.minimapOrientation);
    activePoiHudSettings = s.poiHudMarkers;
  };
  applySettings(settingsStore.get());
  settingsStore.subscribe(applySettings);

  const getActiveFormVisual = (): PlayerFormVisual =>
    formVisuals.get(controller.activeFormId) ?? formVisuals.get(VECTOR_CYCLE_FORM_ID)!;

  const getActiveFormDef = (): PlayerFormDefinition =>
    formRegistry.get(controller.activeFormId);

  const syncVisibleFormVisual = (activeId: PlayerFormId): void => {
    for (const [id, vis] of formVisuals.entries()) {
      vis.setVisible(id === activeId);
    }
  };

  const controller = new CycleController({
    energyPool,
    mode: 'normal',
    spawnPosition: spawnPos,
    spawnYaw,
    callbacks: {
      onBoostStart: () => {
        audio.playSfx('boost_surge', { volume: 0.78 });
      },
      onJump: () => {
        audio.playSfx('jump_launch', { volume: 0.76 });
      },
      onFormMorph: (_prevForm, nextForm, pos) => {
        syncVisibleFormVisual(nextForm);
        const vis = formVisuals.get(nextForm);
        vis?.resetTrail();
        vis?.update(0, controller.getState(), elapsedSec);
        morphEffect.trigger(pos, FORM_ACCENT_HEX[nextForm]);
        audio.playSfx('form_morph', { volume: 0.82 });
        onboardingGuide.markCompleted('morph_forms');
        const def = formRegistry.get(nextForm);
        hud.notifyWorldEvent(
          `MORPHED · ${def.displayName.toUpperCase()} · ${def.weaponLabel}`,
          FORM_ACCENT_CSS[nextForm],
        );
        netSessionRef?.broadcastMorph(nextForm, [pos.x, pos.y, pos.z]);
      },
      onDamage: (_amount, _remaining) => {
        lastCombatEventAt = elapsedSec;
        hud.notifyIncomingDamage(pendingIncomingDamageAngle);
        pendingIncomingDamageAngle = null;
        cameraRig.addTrauma(0.42);
        audio.playSfx('bolt_impact', { volume: 0.78, playbackRate: 0.82 });
      },
      onFallImpact: (damage, _impactSpeed) => {
        audio.playFallImpact(Math.min(1, damage / 22));
        cameraRig.addTrauma(Math.min(0.55, 0.18 + damage * 0.018));
        hud.notifyWorldEvent(`HARD IMPACT · -${Math.round(damage)} INTEGRITY`, '#ff942e');
      },
      onAbyssImpactStart: (impactPos) => {
        elasticSlingshotFx.triggerAbyssCharge(impactPos, pipeline.circuitAbyssMaterial);
        cameraRig.addTrauma(0.32);
        audio.playElasticBounce(0.55, true);
      },
      onAbyssSlingshotLaunch: (impactPos, launchVel) => {
        elasticSlingshotFx.triggerAbyssJet(impactPos, launchVel);
        cameraRig.addTrauma(0.82);
        audio.playElasticBounce(1.25, true);
        hud.notifyWorldEvent('ABYSS PLASMA SLINGSHOT · MORPH [2]/[3] MID-AIR', '#2cf6ff');
      },
      onElasticBumperHit: (ev) => {
        sectorManager.triggerElasticBumperDeform(ev.bumperId);
        elasticSlingshotFx.triggerBumperBurst(ev.position, ev.normal, 1.15);
        cameraRig.addTrauma(0.45);
        audio.playElasticBounce(1.1, false);
        onboardingGuide.markCompleted('elastic_slingshot');
        hud.notifyWorldEvent(
          `ELASTIC SLINGSHOT · ${Math.round(ev.launchSpeed)} M/S OVERSPEED`,
          '#24ff9e',
        );
        netSessionRef?.sendBumperHit(ev.bumperId, [ev.position.x, ev.position.y, ev.position.z]);
      },
      resolveBaseReassemblyPose: (fallPos) => {
        let bestGate: { x: number; y: number; z: number; distSq: number; code: string } | null =
          null;
        for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
          if (!gate.live) continue;
          if (factionSystem.getStance(gate.factionId) === 'hostile') continue;
          const dx = gate.position[0] - fallPos.x;
          const dz = gate.position[2] - fallPos.z;
          const d2 = dx * dx + dz * dz;
          if (!bestGate || d2 < bestGate.distSq) {
            bestGate = {
              x: gate.position[0],
              y: gate.position[1],
              z: gate.position[2],
              distSq: d2,
              code: FACTION_DEFINITIONS[gate.factionId].shortCode,
            };
          }
        }
        if (bestGate) {
          const pad = resolveSafeSurfacePose(
            sectorManager,
            bestGate.x + 14,
            bestGate.z,
            activeWorldSeed,
            bestGate.y,
          );
          const faceGateYaw = Math.atan2(-(bestGate.x - pad.pos.x), -(bestGate.z - pad.pos.z));
          return {
            position: pad.pos,
            yaw: faceGateYaw,
            baseName: `${bestGate.code} RELAY BASE`,
          };
        }
        return {
          position: spawnPos.clone(),
          yaw: spawnYaw,
          baseName: 'SPAWN HUB',
        };
      },
      onDerezz: (event) => {
        if (event.mode === 'normal') {
          upgradeStore.stripQuantaOnDeath('normal');
          syncUpgradeModifiersRef?.({ silent: true });
          syncUpgradeModalRef?.();
          factionSignalSystem.abandonSignal(worldMapStore);
          resetInputs();
          debugForcedSpeed = null;
          getActiveFormVisual().resetTrail();
          beamCutterSystem.reset();
          cameraRig.reset();
          reassemblyScanTimer = 0;
          syncRingFx.triggerReassemblyScan(event.respawnPosition, 0);
          hud.triggerRespawnFlash();
          audio.playSfx('bolt_impact', { volume: 0.72, playbackRate: 0.78 });
          hud.notifyWorldEvent(
            `DEREZZED · RECOMPILING AT ${(event.baseName ?? 'BASE').toUpperCase()} · QUANTA PURGED`,
            '#ff9f2e',
          );
        } else if (event.mode === 'sandbox') {
          getActiveFormVisual().resetTrail();
          cameraRig.reset();
          hud.triggerRespawnFlash();
          audio.playSfx('ui_chime', { volume: 0.7 });
        } else {
          playing = false;
          settingsModal.setInActiveRun(false);
          resetInputs();
          debugForcedSpeed = null;
          saveSlotStore.wipeRogueSave();
          rogueDirtySinceManualSave = false;
          upgradeStore.wipeRogueRun();
          upgradeStore.resetRogueRuntime();
          syncSaveUiStateRef?.();
          audio.playPermadeathDerez();
        }
      },
      onReassemblyComplete: (pos) => {
        const vis = getActiveFormVisual();
        vis.group.scale.setScalar(1);
        vis.resetTrail();
        morphEffect.trigger(pos, FORM_ACCENT_HEX[controller.activeFormId]);
        syncRingFx.trigger(pos, 'gate_sync', 0x24ff9e);
        audio.playSfx('form_morph', { volume: 0.88 });
        hud.triggerRespawnFlash();
        hud.notifyWorldEvent(
          'PROGRAM RECOMPILED · HARVEST QUANTA TO RESTORE SUBROUTINES',
          '#24ff9e',
        );
      },
      onRogueGameOver: (summary) => {
        saveSlotStore.wipeRogueSave();
        rogueDirtySinceManualSave = false;
        upgradeStore.wipeRogueRun();
        upgradeStore.resetRogueRuntime();
        syncSaveUiStateRef?.();
        hud.showGameOver(summary);
      },
    },
  });

  const playSpatialSfx = (
    sfxId: 'structure_collapse' | 'shard_shatter',
    point: THREE.Vector3,
    baseVolume: number,
    maxRange: number,
    minProximity: number,
    maxVolume: number,
  ): number => {
    const dist = controller.getState().position.distanceTo(point);
    const proximity = Math.max(minProximity, 1 - dist / maxRange);
    audio.playSfx(sfxId, { volume: Math.min(maxVolume, baseVolume * proximity) });
    return proximity;
  };

  const getLocalPilotId = (): number => netSessionRef?.playerId ?? SOLO_LOCAL_PILOT_ID;
  const isMatchAuthority = (): boolean => !netSessionRef?.isInRoom() || netSessionRef.isHost();

  const canMorphTo = (formId: PlayerFormId): boolean =>
    matchModeController.getMode() !== 'free_roam' ||
    formUnlockStore.isUnlocked(formId, controller.mode);

  const isPilotCombatEnabled = (): boolean => {
    const mode = matchModeController.getMode();
    return (
      mode === 'prism_crown' ||
      mode === 'faction_war' ||
      (mode === 'free_roam' && matchModeController.isPvpSparringEnabled())
    );
  };

  const isPilotHostileToLocal = (pilot: RemoteMapPilot): boolean => {
    if (pilot.isWingman) return false;
    const mode = matchModeController.getMode();
    if (mode === 'prism_crown') return true;
    if (mode === 'faction_war') {
      return pilot.factionId === null || pilot.factionId !== pledgedFactionId;
    }
    if (mode === 'free_roam') return matchModeController.isPvpSparringEnabled();
    return false;
  };

  let dataStreamSystemRef: DataStreamSystem | null = null;

  const triggerMilestoneCelebration = (
    event: CelebrationEvent,
    accentHex: number,
    origin: THREE.Vector3 = controller.getState().position,
  ): void => {
    celebrationBanner.enqueue(event);
    celebrationFx.trigger(origin, accentHex, event.tier);
    audio.playCelebrationFanfare(event.tier);
    cameraRig.addTrauma(event.tier === 'grand' ? 0.24 : 0.14);
  };

  const triggerFormUnlockCelebration = (
    formId: PlayerFormId,
    eyebrow: string,
    origin: THREE.Vector3 = controller.getState().position,
    accentHexOverride?: number,
    accentCssOverride?: string,
  ): void => {
    const formDef = formRegistry.get(formId);
    const accentHex = accentHexOverride ?? FORM_ACCENT_HEX[formId];
    const accentCss = accentCssOverride ?? FORM_ACCENT_CSS[formId];
    const highlight = FORM_CELEBRATION_HIGHLIGHT[formId];
    hud.highlightFormSlot(formId, 6.0);
    triggerMilestoneCelebration(
      {
        tier: 'grand',
        eyebrow,
        title: `[${formDef.slot}] ${formDef.displayName.toUpperCase()} UNLOCKED`,
        actionChip: `PRESS [${formDef.slot}] TO MORPH NOW · ${highlight}`,
        accentColor: accentCss,
        icon: formId,
        formId,
      },
      accentHex,
      origin,
    );
  };

  const factionSystem = new FactionSystem({
    onStanceChange: (event) => {
      if (!playing) return;
      const def = FACTION_DEFINITIONS[event.factionId];
      if (event.stance === 'allied') {
        const giftForm = FACTION_FORM_GIFTS[event.factionId];
        const giftDef = formRegistry.get(giftForm);
        const unlockRes = formUnlockStore.unlock(
          giftForm,
          controller.mode,
          'faction_gift',
          `faction_gift_${event.factionId}`,
        );
        const playerPos = controller.getState().position;
        const alliedGate = sectorManager
          .getRelayGatesInActiveSectors()
          .find((g) => g.live && g.factionId === event.factionId);
        const streamOrigin = alliedGate
          ? new THREE.Vector3(alliedGate.position[0], alliedGate.position[1] + 15, alliedGate.position[2])
          : playerPos.clone().add(new THREE.Vector3(0, 26, -18));
        dataStreamSystemRef?.emitStream(
          streamOrigin,
          playerPos.clone().add(new THREE.Vector3(0, 2.5, 0)),
          def.glowHex,
          'builder_blueprint',
          1.8,
        );
        if (unlockRes.newlyUnlocked) {
          morphEffect.trigger(playerPos, FORM_ACCENT_HEX[giftForm]);
          audio.playSfx('form_morph', { volume: 0.88 });
          hud.notifyWorldEvent(
            `ALLIED GIFT · ${def.displayName.toUpperCase()} GRANTED [${giftDef.slot}] ${giftDef.displayName.toUpperCase()}`,
            FORM_ACCENT_CSS[giftForm],
          );
          triggerFormUnlockCelebration(giftForm, 'ALLIED FACTION GIFT', playerPos);
          celebrationBanner.enqueue({
            tier: 'major',
            eyebrow: 'ALLIED STANDING REACHED',
            title: `ALLIED · ${def.displayName.toUpperCase()}`,
            actionChip: `ALLIED STANDING · ${def.displayName.toUpperCase()} · TERRITORY OPEN`,
            accentColor: def.cssColor,
            icon: 'allied',
          });
          performAutosaveRef?.('milestone');
          return;
        }
        triggerMilestoneCelebration(
          {
            tier: 'major',
            eyebrow: 'ALLIED STANDING REACHED',
            title: `ALLIED · ${def.displayName.toUpperCase()}`,
            actionChip: `ALLIED STANDING · ${def.displayName.toUpperCase()} · TERRITORY OPEN`,
            accentColor: def.cssColor,
            icon: 'allied',
          },
          def.glowHex,
          playerPos,
        );
      }

      const suffix =
        event.stance === 'hostile'
          ? 'HOSTILE · RELAY GATES ARMED'
          : event.stance === 'allied'
            ? 'ALLIED · TERRITORY OPEN'
            : 'NEUTRAL STANDING';
      hud.notifyWorldEvent(`${def.displayName.toUpperCase()}: ${suffix}`, def.cssColor);
      audio.playSfx('ui_chime', {
        volume: 0.62,
        playbackRate: event.stance === 'hostile' ? 0.76 : 1.15,
      });
    },
  });

  const quantaSystem = new QuantaSystem({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onQuantaCollect: (ev) => {
      if (!playing) return;
      energyPool.restore(ev.energyValue);
      upgradeStore.addQuanta(ev.quantaValue, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
      audio.playSfx('ui_chime', {
        volume: 0.55 + (ev.tier - 1) * 0.1,
        playbackRate: 1.28 + (ev.tier - 1) * 0.14,
      });
      if (ev.tier >= 2) {
        const spec = QUANTA_TIER_SPECS[ev.tier];
        hud.notifyWorldEvent(
          `+${ev.quantaValue} ◈ QUANTA · ${spec.label}`,
          ev.tier === 3 ? '#ff7ef2' : '#ffbe2e',
        );
      }
      if (ev.tier === 3) {
        triggerMilestoneCelebration(
          {
            tier: 'major',
            eyebrow: 'PRISM SINGULARITY ABSORBED',
            title: 'TIER-3 PRISM SINGULARITY',
            actionChip: `+${ev.quantaValue} ◈ QUANTA · +${Math.round(ev.energyValue)} ENERGY`,
            accentColor: '#ff3ea5',
            icon: 'singularity',
          },
          0xff3ea5,
          controller.getState().position,
        );
      }
    },
    onBlueprintCollect: (event) => {
      const unlockRes = formUnlockStore.unlock(
        event.formId,
        controller.mode,
        'blueprint_vault',
        event.vaultId,
      );
      const def = formRegistry.get(event.formId);
      morphEffect.trigger(event.position, FORM_ACCENT_HEX[event.formId]);
      audio.playSfx('form_morph', { volume: 0.92 });
      hud.notifyWorldEvent(
        `VAULT HEIST COMPLETE · [${def.slot}] ${def.displayName.toUpperCase()} ${unlockRes.newlyUnlocked ? 'UNLOCKED' : 'SECURED'}`,
        FORM_ACCENT_CSS[event.formId],
      );
      if (unlockRes.newlyUnlocked) {
        triggerFormUnlockCelebration(
          event.formId,
          'VAULT HEIST COMPLETE',
          controller.getState().position,
        );
      }
      performAutosaveRef?.('milestone');
    },
  });

  const handleSignalCompletion = (ev: SignalCompletionEvent | null): void => {
    if (!ev) return;
    const def = FACTION_DEFINITIONS[ev.signal.factionId];
    if (ev.outcome === 'completed') {
      factionSystem.adjustStanding(ev.signal.factionId, ev.standingGain, 'signal_complete');
      upgradeStore.addQuanta(45, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
      if (ev.fullEnergySurge) energyPool.add(energyPool.maxEnergy);
      if (ev.fullIntegritySurge) controller.healIntegrity(controller.maxIntegrity);
      if (ev.spawnQuantaBurst) {
        quantaSystem.spawnShards(ev.position, 4, 3.6, sectorManager, 1);
        quantaSystem.spawnShards(ev.position, 1, 2.2, sectorManager, 2);
      }
      syncRingFx.trigger(controller.getState().position, 'signal_complete', def.glowHex);
      audio.playSyncPulse('signal_complete');
      hud.notifyWorldEvent(
        `SIGNAL COMPLETE · ${ev.signal.title} · +${ev.standingGain} ${def.shortCode} · +45 ◈ Q`,
        '#ffbe2e',
      );
      triggerMilestoneCelebration(
        {
          tier: 'major',
          eyebrow: 'FACTION SIGNAL COMPLETE',
          title: `SIGNAL COMPLETE · ${ev.signal.title.toUpperCase()}`,
          actionChip: `+45 ◈ QUANTA · +${ev.standingGain} ${def.shortCode} STANDING`,
          accentColor: '#ffbe2e',
          icon: 'signal',
        },
        0xffbe2e,
        controller.getState().position,
      );
    } else if (ev.outcome === 'expired') {
      audio.playSfx('ui_chime', { volume: 0.45, playbackRate: 0.72 });
      hud.notifyWorldEvent(`SIGNAL EXPIRED · ${ev.signal.title}`, '#ff7b14');
    }
  };

  let actorSystemRef: ActorSystem | null = null;

  const destruction = new DestructionSystem({
    scene,
    sectorManager,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onStructureDestroy: (event) => {
      const idLower = event.structureId.toLowerCase();
      if (
        event.kind === 'relay_gate' ||
        event.kind === 'blueprint_vault' ||
        idLower.includes('centerpiece') ||
        idLower.includes('resonance')
      ) {
        quantaSystem.spawnShards(event.point, 1, 1.8, sectorManager, 3);
      } else if (
        event.kind === 'roof' ||
        idLower.includes('core') ||
        idLower.includes('vault') ||
        idLower.includes('crown')
      ) {
        quantaSystem.spawnShards(event.point, 1, 2.4, sectorManager, 2);
      } else {
        quantaSystem.spawnShards(event.point, 2, 3.0, sectorManager, 1);
      }

      const creditFaction = pendingStructureAttackerFaction ?? pledgedFactionId;

      if (event.kind === 'relay_gate') {
        silencedRelayGateIds.add(event.structureId);
        actorSystemRef?.notifyGateDestroyed(event.structureId);
        handleSignalCompletion(
          factionSignalSystem.notifyGateDestroyed(event.structureId, worldMapStore),
        );
        if (isMatchAuthority() && matchModeController.getMode() === 'faction_war') {
          matchModeController.recordGateSilenced(creditFaction);
        }
        hud.notifyWorldEvent('RELAY GATE SILENCED · PRISM SINGULARITY DROPPED (+75 ◈ Q)', '#ff7ef2');
        triggerMilestoneCelebration(
          {
            tier: 'major',
            eyebrow: 'RELAY GATE SILENCED',
            title: 'RELAY GATE SILENCED · LOCAL SPAWNS DISABLED',
            actionChip: 'PRISM SINGULARITY DROPPED · +75 ◈ QUANTA',
            accentColor: '#ff3ea5',
            icon: 'gate',
          },
          0xff3ea5,
          controller.getState().position,
        );
        performAutosaveRef?.('milestone');
      } else if (event.kind === 'blueprint_vault') {
        const vault = sectorManager
          .getBlueprintVaultsInActiveSectors()
          .find((v) => v.vaultId === event.structureId);
        if (vault) {
          recoveredVaultCoreIds.add(vault.vaultId);
          quantaSystem.spawnBlueprintCore(event.point, vault.formId, vault.vaultId, sectorManager);
          const meta = FORM_REWARD_META[vault.formId];
          hud.notifyWorldEvent(
            `VAULT BREACHED · COLLECT [${meta.slot}] ${meta.shortLabel} BLUEPRINT CORE`,
            meta.accentCss,
          );
        }
      } else if (isMatchAuthority() && matchModeController.getMode() === 'faction_war') {
        matchModeController.recordStructureDestroyed(creditFaction);
      }
      handleSignalCompletion(
        factionSignalSystem.notifyStructureDestroyed(event.structureId, worldMapStore),
      );
      if (!isApplyingRemoteDelta && netSessionRef?.isHost()) {
        const sx = event.sx ?? worldToSectorCoord(event.point.x);
        const sz = event.sz ?? worldToSectorCoord(event.point.z);
        const nodeIds = event.destroyedNodeIds?.length ? event.destroyedNodeIds : [event.structureId];
        const delta: GlowWorldDelta = {
          destroyedNodes: nodeIds.map((id) => [sx, sz, id] as [number, number, string]),
        };
        if (event.destroyedPlateIds?.length) {
          delta.destroyedPlates = event.destroyedPlateIds.map(
            (id) => [sx, sz, id] as [number, number, string],
          );
        }
        if (event.clearedParcelIds?.length) {
          delta.clearedParcels = event.clearedParcelIds.map(
            (id) => [sx, sz, id] as [number, number, string],
          );
        }
        if (event.kind === 'relay_gate') {
          delta.relayGatesSilenced = [event.structureId];
        }
        netSessionRef.enqueueHostDelta(delta);
      }
    },
    onStructureCollapse: (event) => {
      if (!playing) return;
      const proximity = playSpatialSfx(
        'structure_collapse',
        event.point,
        0.45 + event.severity * 0.5,
        140,
        0.18,
        1.0,
      );
      cameraRig.addTrauma(event.severity * proximity * 0.65);
    },
    onShardBurst: (event) => {
      if (!playing) return;
      playSpatialSfx('shard_shatter', event.point, 0.35 + event.intensity * 0.5, 130, 0.15, 0.92);
    },
  });

  const dataStreamSystem = new DataStreamSystem({
    scene,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    seed: activeWorldSeed,
  });
  dataStreamSystemRef = dataStreamSystem;

  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem: destruction,
    factionSystem,
    quantaSystem,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    dataStreamSystem,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    onStructureBuilt: (event) => {
      if (playing) {
        const def = FACTION_DEFINITIONS[event.factionId];
        hud.notifyWorldEvent(
          `${def.displayName.toUpperCase()} BUILT ${event.label}`,
          def.cssColor,
        );
        audio.playSfx('ui_chime', { volume: 0.48, playbackRate: 1.08 });
      }
      if (
        !isApplyingRemoteDelta &&
        netSessionRef?.isHost() &&
        event.record &&
        event.sx !== undefined &&
        event.sz !== undefined
      ) {
        netSessionRef.enqueueHostDelta({
          builtStructures: [[event.sx, event.sz, event.record]],
        });
      }
    },
    onGrandPlanProgress: (event) => {
      if (!playing) return;
      const def = FACTION_DEFINITIONS[event.factionId];
      const dist = controller.getState().position.distanceTo(event.position);
      const proximity = Math.max(0.25, 1 - dist / 220);
      audio.playDataChatter(proximity, event.kind === 'stage_expansion' ? 2 : 1);
      const overchargeBonus =
        event.kind === 'stage_expansion' &&
        (elapsedSec - lastBuilderOverchargeAt <= 32 || dist <= 110);
      if (overchargeBonus) {
        upgradeStore.addQuanta(30, controller.mode);
        syncUpgradeModifiersRef?.();
        syncUpgradeModalRef?.();
        triggerMilestoneCelebration(
          {
            tier: 'major',
            eyebrow: 'GRAND PLAN EXPANSION COMPLETE',
            title: `${def.displayName.toUpperCase()} · ${event.label.toUpperCase()}`,
            actionChip: '+30 ◈ QUANTA · BUILDER OVERCHARGE COMPLETE',
            accentColor: def.cssColor,
            icon: 'grand_plan',
          },
          def.glowHex,
          controller.getState().position,
        );
      }
      hud.notifyWorldEvent(
        `${def.displayName.toUpperCase()} · ${event.label}${overchargeBonus ? ' · +30 ◈ Q' : ''}`,
        def.cssColor,
      );
      if (event.kind === 'stage_expansion' && event.megastructureId) {
        if (isMatchAuthority() && matchModeController.getMode() === 'faction_war') {
          matchModeController.recordGrandPlanStage(event.factionId);
        }
        handleSignalCompletion(
          factionSignalSystem.notifyGrandPlanStageAdvanced(
            event.megastructureId,
            controller.getState().position,
            worldMapStore,
          ),
        );
        if (!isApplyingRemoteDelta && netSessionRef?.isHost() && event.stage !== undefined) {
          netSessionRef.enqueueHostDelta({
            grandPlans: [[event.megastructureId, event.stage, event.factionId]],
          });
        }
      } else if (
        event.kind === 'cross_faction_graft' &&
        !isApplyingRemoteDelta &&
        netSessionRef?.isHost() &&
        event.graftRecord &&
        event.sx !== undefined &&
        event.sz !== undefined
      ) {
        netSessionRef.enqueueHostDelta({
          grafts: [[event.sx, event.sz, event.graftRecord]],
        });
      }
    },
    onDataStreamEmit: (kind, from, to) => {
      if (!playing) return;
      const midX = (from.x + to.x) * 0.5;
      const midY = (from.y + to.y) * 0.5;
      const midZ = (from.z + to.z) * 0.5;
      const pos = controller.getState().position;
      const dist = Math.hypot(midX - pos.x, midY - pos.y, midZ - pos.z);
      if (dist < 140) {
        const proximity = Math.max(0.2, 1 - dist / 140);
        const tier = kind === 'enforcer_alert' ? 3 : kind === 'builder_blueprint' ? 1 : 0;
        audio.playDataChatter(proximity, tier);
      }
    },
    onActorDestroyed: (event) => {
      if (!playing) return;
      const def = FACTION_DEFINITIONS[event.factionId];
      playSpatialSfx('shard_shatter', event.position, 0.85, 140, 0.2, 0.95);
      if (
        isMatchAuthority() &&
        matchModeController.getMode() === 'faction_war' &&
        event.role === 'enforcer' &&
        event.factionId !== pledgedFactionId
      ) {
        matchModeController.recordCombatKill(pledgedFactionId);
      }
      hud.notifyWorldEvent(
        `${def.shortCode} ${event.role.toUpperCase()} DEREZZED · +3 QUANTA`,
        def.cssColor,
      );
    },
    onGateDispatchStart: (event) => {
      if (!playing) return;
      if (event.role !== 'enforcer') return;
      const def = FACTION_DEFINITIONS[event.factionId];
      const dist = controller.getState().position.distanceTo(event.position);
      const proximity = Math.max(0.25, 1 - dist / 180);
      audio.playRelayWarning(proximity);
      hud.notifyWorldEvent(
        `${def.shortCode} RELAY GATE DISPATCHING ENFORCER`,
        '#ff3a5c',
      );
    },
    onPlayerHit: (damage, _factionId, point, incomingDir) => {
      const st = controller.getState();
      const dx = incomingDir ? -incomingDir.x : point.x - st.position.x;
      const dz = incomingDir ? -incomingDir.z : point.z - st.position.z;
      pendingIncomingDamageAngle = computeRelativeDamageAngle(st.yaw, dx, dz);
      controller.applyDamage(damage, 'combat');
      pendingIncomingDamageAngle = null;
    },
  });
  actorSystemRef = actorSystem;

  refreshSignalsModalRef = () => {
    const offers = factionSignalSystem.generateOffers(
      controller.getState().position,
      sectorManager,
      actorSystem,
      factionSystem,
    );
    signalModal.render(
      factionSignalSystem.activeSignal,
      offers,
      factionSignalSystem.completedCount,
    );
  };

  const ACTOR_HIT_PREFIX = 'actor:';
  const PILOT_HIT_PREFIX = 'pilot:';

  const getAllTargetableEntities = (): TargetableEntity[] => {
    const base = actorSystem.getTargetableActors();
    if (!isPilotCombatEnabled()) return base;
    const extras: TargetableEntity[] = [];
    for (const pilot of remotePlayerManager.getRemoteMapPilots()) {
      if (!isPilotHostileToLocal(pilot)) continue;
      const aiState = aiPilotSystem.getPilot(pilot.playerId);
      const hp = factionWarPilotHp.get(pilot.playerId) ?? 100;
      extras.push({
        id: `${PILOT_HIT_PREFIX}${pilot.playerId}`,
        label: pilot.hasCrown
          ? `★ ${pilot.name}`
          : pilot.isAi
            ? `${pilot.name} [AI]`
            : pilot.name,
        kind: pilot.isAi ? 'ai_pilot' : 'remote_pilot',
        accentColor: pilot.hasCrown ? '#ffbe2e' : pilot.accentCss,
        position: new THREE.Vector3(pilot.x, pilot.y + 1.4, pilot.z),
        velocity: aiState ? new THREE.Vector3(aiState.vx, aiState.vy, aiState.vz) : new THREE.Vector3(),
        hp,
        maxHp: 100,
        hostile: true,
        hitRadius: 3.4,
      });
    }
    return extras.length > 0 ? [...base, ...extras] : base;
  };

  const raycastRemotePilots = (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): WorldHit | null => {
    if (!isPilotCombatEnabled()) return null;
    const pilots = remotePlayerManager.getRemoteMapPilots();
    if (pilots.length === 0) return null;
    const hitRadius = 3.2;
    const rSq = hitRadius * hitRadius;
    let bestDist = maxDistance;
    let bestPilot: RemoteMapPilot | null = null;
    let bestPoint: THREE.Vector3 | null = null;

    for (const pilot of pilots) {
      if (!isPilotHostileToLocal(pilot)) continue;
      const cx = pilot.x;
      const cy = pilot.y + 1.4;
      const cz = pilot.z;
      const ocx = origin.x - cx;
      const ocy = origin.y - cy;
      const ocz = origin.z - cz;
      const b = ocx * direction.x + ocy * direction.y + ocz * direction.z;
      const c = ocx * ocx + ocy * ocy + ocz * ocz - rSq;
      const disc = b * b - c;
      if (disc < 0) continue;
      const sqrtD = Math.sqrt(disc);
      let t = -b - sqrtD;
      if (t < 0.25) t = -b + sqrtD;
      if (t >= 0.25 && t < bestDist) {
        bestDist = t;
        bestPilot = pilot;
        bestPoint = new THREE.Vector3(
          origin.x + direction.x * t,
          origin.y + direction.y * t,
          origin.z + direction.z * t,
        );
      }
    }

    if (!bestPilot || !bestPoint) return null;
    const normal = bestPoint
      .clone()
      .sub(new THREE.Vector3(bestPilot.x, bestPilot.y + 1.4, bestPilot.z));
    if (normal.lengthSq() < 1e-5) normal.set(0, 1, 0);
    else normal.normalize();

    return {
      point: bestPoint,
      normal,
      distance: bestDist,
      structureId: `${PILOT_HIT_PREFIX}${bestPilot.playerId}`,
      surfaceClass: 'actor',
    };
  };

  const triggerHitConfirm = (kind: HitConfirmKind, isBeamTick = false): void => {
    if (!playing) return;
    if (isBeamTick && kind !== 'kill') {
      if (elapsedSec - lastBeamHitConfirmAt < 0.18) return;
      lastBeamHitConfirmAt = elapsedSec;
    }
    hud.notifyHitConfirmed(kind);
    audio.playHitConfirm(kind);
  };

  const applyIncomingPilotDamageToLocal = (
    attackerPilotId: number,
    damage: number,
    direction: THREE.Vector3,
  ): void => {
    const st = controller.getState();
    const attackerSnap = remotePlayerManager.getRemotePlayerState(attackerPilotId);
    const dx = attackerSnap ? attackerSnap.position.x - st.position.x : -direction.x;
    const dz = attackerSnap ? attackerSnap.position.z - st.position.z : -direction.z;
    pendingIncomingDamageAngle = computeRelativeDamageAngle(st.yaw, dx, dz);
    controller.applyDamage(damage, 'combat');
    pendingIncomingDamageAngle = null;
  };

  const resolvePilotFactionId = (pilotId: number): FactionId => {
    if (pilotId === getLocalPilotId()) return pledgedFactionId;
    return (
      aiPilotSystem.getPilot(pilotId)?.factionId ??
      remotePlayerManager.getRemotePlayerState(pilotId)?.factionId ??
      humanFactionById.get(pilotId) ??
      pledgedFactionId
    );
  };

  const resolvePilotHitAuthority = (
    targetPilotId: number,
    attackerPilotId: number,
    weapon: PilotHitWeaponKind,
    damage: number,
    bankShot: boolean,
    hitPoint: THREE.Vector3,
    direction: THREE.Vector3,
  ): void => {
    const localId = getLocalPilotId();
    const targetSnap = remotePlayerManager.getRemotePlayerState(targetPilotId);
    const targetFormId =
      targetPilotId === localId ? controller.activeFormId : targetSnap?.formId;
    const isBeam = weapon === 'beam';

    if (!isMatchAuthority()) {
      netSessionRef?.sendPilotHit(
        targetPilotId,
        attackerPilotId,
        weapon,
        damage,
        [hitPoint.x, hitPoint.y, hitPoint.z],
        [direction.x, direction.y, direction.z],
        bankShot,
      );
      if (attackerPilotId === localId) {
        triggerHitConfirm(bankShot ? 'crit' : 'normal', isBeam);
      }
      syncRingFx.trigger(hitPoint, 'handshake', bankShot ? 0xffbe2e : 0x2cf6ff);
      return;
    }

    aiPilotSystem.notifyUnderFire(targetPilotId, attackerPilotId, 4.0);
    const res = matchModeController.applyPilotHit({
      targetPilotId,
      attackerPilotId,
      weapon,
      damage,
      bankShot,
      targetFormId,
      dir: [direction.x, direction.y, direction.z],
    });

    if (res.knockedCrown) {
      if (attackerPilotId === localId) {
        triggerHitConfirm('crit', false);
      }
      syncRingFx.trigger(hitPoint, 'signal_complete', 0xffbe2e);
      audio.playSyncPulse('signal_complete');
      cameraRig.addTrauma(0.42);
      hud.notifyWorldEvent(
        res.bankShotKnock
          ? 'MIRROR BANK-SHOT · PRISM CROWN KNOCKED LOOSE!'
          : 'PRISM CROWN KNOCKED LOOSE!',
        '#ffbe2e',
      );
      return;
    }

    if (res.sparringHit) {
      if (targetPilotId === localId) {
        applyIncomingPilotDamageToLocal(attackerPilotId, damage, direction);
      } else if (netSessionRef?.isHost() && !isAiPilotId(targetPilotId)) {
        netSessionRef.sendHostPilotHit(
          targetPilotId,
          attackerPilotId,
          weapon,
          damage,
          [hitPoint.x, hitPoint.y, hitPoint.z],
          [direction.x, direction.y, direction.z],
          bankShot,
        );
      }
      syncRingFx.trigger(hitPoint, 'handshake', 0xff9f2e);
      const targetName = targetSnap?.name ?? `PILOT-${targetPilotId}`;
      if (attackerPilotId === localId) {
        triggerHitConfirm(bankShot ? 'crit' : 'normal', isBeam);
        hud.notifyWorldEvent(
          bankShot ? `SPARRING BANK-SHOT · ${targetName}` : `SPARRING HIT · ${targetName}`,
          '#ff9f2e',
        );
      }
      return;
    }

    if (matchModeController.getMode() === 'faction_war') {
      const scoringFaction = resolvePilotFactionId(attackerPilotId);
      if (targetPilotId === localId) {
        applyIncomingPilotDamageToLocal(attackerPilotId, damage, direction);
        const derezzed =
          controller.integrity <= 0 || controller.isReassembling || controller.isGameOver;
        if (derezzed) {
          matchModeController.recordCombatKill(scoringFaction);
          syncRingFx.trigger(hitPoint, 'overcharge', FACTION_DEFINITIONS[scoringFaction].glowHex);
          hud.notifyWorldEvent(
            `DEREZZED BY RIVAL PILOT · +25 ${FACTION_DEFINITIONS[scoringFaction].shortCode}`,
            FACTION_DEFINITIONS[scoringFaction].cssColor,
          );
        } else {
          syncRingFx.trigger(hitPoint, 'handshake', 0xff3a5c);
        }
        return;
      }

      if (netSessionRef?.isHost() && !isAiPilotId(targetPilotId)) {
        netSessionRef.sendHostPilotHit(
          targetPilotId,
          attackerPilotId,
          weapon,
          damage,
          [hitPoint.x, hitPoint.y, hitPoint.z],
          [direction.x, direction.y, direction.z],
          bankShot,
        );
      }

      const nextHp = (factionWarPilotHp.get(targetPilotId) ?? 100) - damage;
      if (nextHp <= 0) {
        factionWarPilotHp.set(targetPilotId, 100);
        matchModeController.recordCombatKill(scoringFaction);
        if (attackerPilotId === localId) {
          triggerHitConfirm('kill', false);
        }
        syncRingFx.trigger(hitPoint, 'overcharge', FACTION_DEFINITIONS[scoringFaction].glowHex);
        hud.notifyWorldEvent(
          `RIVAL PILOT DEREZZED · +25 ${FACTION_DEFINITIONS[scoringFaction].shortCode}`,
          FACTION_DEFINITIONS[scoringFaction].cssColor,
        );
      } else {
        factionWarPilotHp.set(targetPilotId, nextHp);
        if (attackerPilotId === localId) {
          triggerHitConfirm(bankShot ? 'crit' : 'normal', isBeam);
        }
        syncRingFx.trigger(hitPoint, 'handshake', 0xff3a5c);
      }
    } else if (attackerPilotId === localId && (res.handled || targetSnap?.hasCrown)) {
      triggerHitConfirm(bankShot ? 'crit' : 'normal', isBeam);
    }
  };

  const combatWorldQuery: WorldQuery = {
    sampleSurface: (x, z, referenceY, maxStepUp) =>
      sectorManager.sampleSurface(x, z, referenceY, maxStepUp),
    sampleCeiling: (x, y, z, radius, maxSearchHeight) =>
      sectorManager.sampleCeiling(x, y, z, radius, maxSearchHeight),
    raycastWalls: (origin, dir, maxDist) => sectorManager.raycastWalls(origin, dir, maxDist),
    resolveHorizontalCollision: (
      x,
      y,
      z,
      radius,
      stepUpClearance,
      playerHeight,
      maxWallNormalY,
    ) =>
      sectorManager.resolveHorizontalCollision(
        x,
        y,
        z,
        radius,
        stepUpClearance,
        playerHeight,
        maxWallNormalY,
      ),
    findNearestSolidRim: (x, z) => sectorManager.findNearestSolidRim(x, z),
    raycast: (origin, direction, maxDistance): WorldHit | null => {
      let bestHit = sectorManager.raycast(origin, direction, maxDistance);
      let bestDist = bestHit ? bestHit.distance : maxDistance;
      const actorHit = actorSystem.raycastActors(origin, direction, bestDist);
      if (actorHit && actorHit.distance < bestDist) {
        bestDist = actorHit.distance;
        bestHit = {
          point: actorHit.point,
          normal: actorHit.normal,
          distance: actorHit.distance,
          structureId: `${ACTOR_HIT_PREFIX}${actorHit.actorId}`,
          actorId: actorHit.actorId,
          surfaceClass: 'actor',
        };
      }
      const pilotHit = raycastRemotePilots(origin, direction, bestDist);
      if (pilotHit && pilotHit.distance < bestDist) {
        bestHit = pilotHit;
      }
      return bestHit;
    },
  };

  const triggerVaultHeistAlarm = (vaultId: string, ownerFaction: ReturnType<typeof biomeToOwnerFaction>): void => {
    const hits = vaultAlarmCount.get(vaultId) ?? 0;
    if (hits >= 2) return;
    vaultAlarmCount.set(vaultId, hits + 1);
    factionSystem.adjustStanding(ownerFaction, -18);
  };

  const applyWeaponHitDamage = (
    hit: WorldHit,
    direction: THREE.Vector3,
    damage: number,
    bounces: number,
    announceBankShot: boolean,
    weapon: PilotHitWeaponKind = 'bolt',
  ): void => {
    if (!hit.structureId) return;
    const isBeam = weapon === 'beam';

    if (hit.structureId.startsWith(PILOT_HIT_PREFIX)) {
      const targetPilotId = Number(hit.structureId.slice(PILOT_HIT_PREFIX.length));
      if (Number.isInteger(targetPilotId)) {
        resolvePilotHitAuthority(
          targetPilotId,
          getLocalPilotId(),
          weapon,
          damage,
          bounces > 0,
          hit.point,
          direction,
        );
      }
      return;
    }

    if (hit.structureId.startsWith(ACTOR_HIT_PREFIX)) {
      const actorId = hit.structureId.slice(ACTOR_HIT_PREFIX.length);
      const actorRes = actorSystem.damageActor(actorId, damage, hit.point, direction);
      if (actorRes.handled) {
        triggerHitConfirm(
          actorRes.destroyed ? 'kill' : bounces > 0 ? 'crit' : 'normal',
          isBeam,
        );
      }
      if (announceBankShot && bounces > 0 && actorRes.handled) {
        hud.notifyWorldEvent(
          `BANK SHOT +25% · ${Math.round(damage)} DMG (${bounces}X RICOCHET)`,
          '#7efaff',
        );
      }
      return;
    }

    const found = sectorManager.findDestructibleById(hit.structureId);
    const ownerFaction =
      found?.part.spec.factionId ??
      biomeToOwnerFaction(sectorManager.getBiomeInfoAt(hit.point.x, hit.point.z).id);
    if (found?.part.spec.kind === 'blueprint_vault') {
      triggerVaultHeistAlarm(found.part.spec.id, ownerFaction);
    }
    const res = destruction.applyHit(hit.structureId, hit.point, direction, damage);
    if (res.handled) {
      triggerHitConfirm(
        res.destroyed ? 'kill' : bounces > 0 ? 'crit' : 'normal',
        isBeam,
      );
    }
    if (!isApplyingRemoteDelta && netSessionRef?.isInRoom() && !netSessionRef.isHost()) {
      const sx = found?.sector.sx ?? worldToSectorCoord(hit.point.x);
      const sz = found?.sector.sz ?? worldToSectorCoord(hit.point.z);
      netSessionRef.sendStructureHit(
        hit.structureId,
        sx,
        sz,
        damage,
        [hit.point.x, hit.point.y, hit.point.z],
        [direction.x, direction.y, direction.z],
      );
    }
    if (announceBankShot && bounces > 0 && res.handled) {
      hud.notifyWorldEvent(
        `BANK SHOT +25% · ${Math.round(damage)} DMG (${bounces}X RICOCHET)`,
        '#7efaff',
      );
    }
    if (res.destroyed) {
      factionSystem.recordStructureDestroyed(ownerFaction);
    }
  };

  const applyRadialAreaDamage = (opts: {
    origin: THREE.Vector3;
    radius: number;
    weapon: PilotHitWeaponKind;
    bankShot: boolean;
    includeDestructibles: boolean;
    knockbackSpeed?: number;
    computeDamage: (distance: number) => number;
  }): { kills: number; hits: number } => {
    const blastDir = new THREE.Vector3();
    let kills = 0;
    let hits = 0;

    if (opts.includeDestructibles) {
      const hitDestructibles = sectorManager.getDestructiblesInRadius(opts.origin, opts.radius);
      for (const item of hitDestructibles) {
        const dmg = opts.computeDamage(item.distance);
        if (dmg <= 0) continue;
        hits++;
        blastDir.subVectors(item.position, opts.origin);
        if (blastDir.lengthSq() < 1e-4) blastDir.set(0, 1, 0);
        else blastDir.normalize();

        const ownerFaction =
          item.factionId ??
          biomeToOwnerFaction(sectorManager.getBiomeInfoAt(item.position.x, item.position.z).id);
        if (item.kind === 'blueprint_vault') {
          triggerVaultHeistAlarm(item.id, ownerFaction);
        }
        const res = destruction.applyHit(item.id, item.position, blastDir, dmg);
        if (!isApplyingRemoteDelta && netSessionRef?.isInRoom() && !netSessionRef.isHost()) {
          netSessionRef.sendStructureHit(
            item.id,
            worldToSectorCoord(item.position.x),
            worldToSectorCoord(item.position.z),
            dmg,
            [item.position.x, item.position.y, item.position.z],
            [blastDir.x, blastDir.y, blastDir.z],
          );
        }
        if (res.destroyed) {
          kills++;
          factionSystem.recordStructureDestroyed(ownerFaction);
        }
      }
    }

    const hitActors = actorSystem.getActorsInRadius(opts.origin, opts.radius);
    for (const a of hitActors) {
      const dmg = opts.computeDamage(a.distance);
      if (dmg <= 0) continue;
      hits++;
      blastDir.subVectors(a.position, opts.origin);
      if (blastDir.lengthSq() < 1e-4) blastDir.set(0, 1, 0);
      else blastDir.normalize();
      if (opts.knockbackSpeed && opts.knockbackSpeed > 0) {
        actorSystem.knockbackActor(
          a.actorId,
          blastDir.clone().multiplyScalar(opts.knockbackSpeed).add(new THREE.Vector3(0, 8, 0)),
        );
      }
      const actorRes = actorSystem.damageActor(a.actorId, dmg, a.position, blastDir);
      if (actorRes.destroyed) kills++;
    }

    const combatOn = isPilotCombatEnabled();
    for (const pilot of remotePlayerManager.getRemoteMapPilots()) {
      if (!combatOn && !pilot.hasCrown) continue;
      if (!isPilotHostileToLocal(pilot) && !pilot.hasCrown) continue;
      const pPos = new THREE.Vector3(pilot.x, pilot.y + 1.2, pilot.z);
      const pDist = pPos.distanceTo(opts.origin);
      if (pDist > opts.radius) continue;
      const dmg = opts.computeDamage(pDist);
      if (dmg <= 0) continue;
      hits++;
      blastDir.subVectors(pPos, opts.origin);
      if (blastDir.lengthSq() < 1e-4) blastDir.set(0, 1, 0);
      else blastDir.normalize();
      resolvePilotHitAuthority(
        pilot.playerId,
        getLocalPilotId(),
        opts.weapon,
        dmg,
        opts.bankShot,
        pPos,
        blastDir,
      );
    }

    if (kills > 0) {
      triggerHitConfirm('kill', false);
    } else if (hits > 0) {
      triggerHitConfirm(opts.bankShot ? 'crit' : 'normal', opts.weapon === 'beam');
    }

    return { kills, hits };
  };

  const triggerMirrorResonancePulse = (
    point: THREE.Vector3,
    weapon: PilotHitWeaponKind,
  ): { radius: number; damage: number; kills: number } => {
    const mods = upgradeStore.getModifiers(controller.mode);
    const radius = mods.mirrorPulseRadius;
    const damage = mods.mirrorPulseDamage;
    mirrorPulseCount++;

    syncRingFx.triggerMirrorPulse(point, radius, 0x7efaff);
    const dist = controller.getState().position.distanceTo(point);
    const proximity = Math.max(0.28, 1 - dist / 160);
    cameraRig.addTrauma(0.32 * proximity);

    const outcome = applyRadialAreaDamage({
      origin: point,
      radius,
      weapon,
      bankShot: true,
      includeDestructibles: true,
      computeDamage: (d) => computeMirrorPulseFalloffDamage(d, radius, damage),
    });

    if (outcome.kills >= 2) {
      quantaSystem.spawnShards(point, 1, 1.4, sectorManager, 2);
      hud.notifyWorldEvent(
        `MIRROR RESONANCE MULTI-KILL (${outcome.kills}×) · GOLD QUANTA CORE`,
        '#ffbe2e',
      );
    } else if (outcome.hits > 0) {
      hud.notifyWorldEvent(
        `MIRROR RESONANCE PULSE · ${radius}M AoE · ${damage} DMG`,
        '#7efaff',
      );
    }
    return { radius, damage, kills: outcome.kills };
  };

  const triggerPrismRefractionSplit = (point: THREE.Vector3): void => {
    const mods = upgradeStore.getModifiers(controller.mode);
    if (!mods.prismRefractionSplit || prismSplitCooldown > 0) return;
    prismSplitCooldown = 0.45;
    syncRingFx.triggerMirrorPulse(point, 12, 0xc084fc);
    applyRadialAreaDamage({
      origin: point,
      radius: 12,
      weapon: 'beam',
      bankShot: true,
      includeDestructibles: true,
      computeDamage: (d) => computeMirrorPulseFalloffDamage(d, 12, 22),
    });
  };

  const triggerSiegeRepulsorNova = (pos: THREE.Vector3): boolean => {
    const mods = upgradeStore.getModifiers(controller.mode);
    if (!mods.siegeRepulsorNova || repulsorNovaCooldown > 0) return false;
    if (!energyPool.trySpend(14, 0.85)) return false;
    repulsorNovaCooldown = 4.0;
    const radius = mods.siegeRepulsorNovaRadius;
    syncRingFx.triggerRepulsorNova(pos, radius);
    cameraRig.addTrauma(0.54);
    audio.playElasticBounce(1.15, false);
    audio.playSfx('bolt_impact', { volume: 0.78, playbackRate: 0.68 });
    applyRadialAreaDamage({
      origin: pos,
      radius,
      weapon: 'seismic',
      bankShot: false,
      includeDestructibles: false,
      knockbackSpeed: 34,
      computeDamage: (d) => computeSeismicFalloffDamage(d, radius, 36, 16),
    });
    hud.notifyWorldEvent(`REPULSOR NOVA · ${radius}M SHOCKWAVE`, '#24ff9e');
    return true;
  };

  const boltSystem = new EnergyBoltSystem({
    energyPool,
    boltDamage: 38,
    onBoltFire: (origin, dir, count) => {
      controller.recordBoltFired(count ?? 1);
      hud.notifyBoltFired();
      if (controller.activeFormId === 'delta_wing') {
        audio.playSalvoBurst(count ?? 1);
      } else {
        audio.playSfx('bolt_fire', {
          volume: count && count > 1 ? 0.84 : 0.72,
          playbackRate: count && count > 1 ? 1.16 : undefined,
        });
      }
      netSessionRef?.broadcastWeaponFire(
        controller.activeFormId === 'delta_wing' || (count && count > 1) ? 'salvo' : 'bolt',
        [origin.x, origin.y, origin.z],
        [dir.x, dir.y, dir.z],
        controller.activeFormId,
      );
    },
    onBoltRicochet: (event) => {
      const dist = controller.getState().position.distanceTo(event.point);
      const proximity = Math.max(0.25, 1 - dist / 150);
      audio.playRicochetChime(event.bounceIndex, proximity);
      onboardingGuide.markCompleted('mirror_ricochet');
      if (event.surfaceClass === 'mirror') {
        const weapon: PilotHitWeaponKind =
          controller.activeFormId === 'delta_wing' ? 'salvo' : 'bolt';
        triggerMirrorResonancePulse(event.point, weapon);
      }
    },
    onBoltImpact: (hit, direction, damage, bounces) => {
      audio.playSfx('bolt_impact', { volume: 0.65 });
      const dist = controller.getState().position.distanceTo(hit.point);
      if (dist < 48) {
        cameraRig.addTrauma((1 - dist / 48) * 0.22);
      }
      const weapon: PilotHitWeaponKind =
        controller.activeFormId === 'delta_wing' ? 'salvo' : 'bolt';
      applyWeaponHitDamage(hit, direction, damage, bounces, true, weapon);
    },
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(boltSystem.group);

  const beamCutterSystem = new BeamCutterSystem({
    energyPool,
    onMirrorReflect: (point, bounceIndex) => {
      const dist = controller.getState().position.distanceTo(point);
      const proximity = Math.max(0.25, 1 - dist / 160);
      audio.playRicochetChime(bounceIndex, proximity);
      onboardingGuide.markCompleted('mirror_ricochet');
      triggerPrismRefractionSplit(point);
    },
    onMirrorPulse: (point) => {
      triggerMirrorResonancePulse(point, 'beam');
    },
    onBeamDamage: (hit, direction, damage, bounces) => {
      applyWeaponHitDamage(hit, direction, damage, bounces, false, 'beam');
      triggerPrismRefractionSplit(hit.point);
    },
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(beamCutterSystem.group);

  const seismicCannonSystem = new SeismicCannonSystem({
    energyPool,
    onFire: (origin, dir) => {
      controller.recordBoltFired(1);
      hud.notifyBoltFired();
      const siegeVis = formVisuals.get('siege_monolith');
      if (siegeVis instanceof SiegeMonolithForm) {
        siegeVis.triggerRecoil();
      }
      cameraRig.addTrauma(0.26);
      audio.playSeismicBoom(upgradeStore.getModifiers(controller.mode).siegeSeismicAftershock);
      netSessionRef?.broadcastWeaponFire(
        'seismic',
        [origin.x, origin.y, origin.z],
        [dir.x, dir.y, dir.z],
        controller.activeFormId,
      );
    },
    onDetonate: (event) => {
      const dist = controller.getState().position.distanceTo(event.point);
      const proximity = Math.max(0.35, 1 - dist / 140);
      cameraRig.addTrauma((event.isAftershock ? 0.48 : 0.72) * proximity);
      playSpatialSfx('structure_collapse', event.point, event.isAftershock ? 0.65 : 0.9, 150, 0.25, 1.0);
      audio.playSfx('bolt_impact', {
        volume: (event.isAftershock ? 0.68 : 0.85) * proximity,
        playbackRate: event.isAftershock ? 0.74 : 0.62,
      });

      applyRadialAreaDamage({
        origin: event.point,
        radius: event.radius,
        weapon: 'seismic',
        bankShot: false,
        includeDestructibles: true,
        computeDamage: (d) =>
          computeSeismicFalloffDamage(d, event.radius, event.maxDamage, event.minDamage),
      });
    },
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(seismicCannonSystem.group);

  const syncUpgradeModifiers = (opts?: { silent?: boolean }): void => {
    const mode = controller.mode;
    const mods = upgradeStore.getModifiers(mode);
    energyPool.setFluxModifiers(mods.maxEnergy, mods.energyRegenMultiplier);
    controller.setUpgradeModifiers(mods);
    boltSystem.setUpgradeModifiers({
      maxBounces: mods.maxRicochets,
      ricochetBonusMultiplier: mods.mirrorRicochetMultiplier,
    });
    beamCutterSystem.setBankBonusMultiplier(mods.mirrorRicochetMultiplier);
    seismicCannonSystem.setUpgradeConfig({
      blastRadius: mods.siegeSeismicRadius,
      aftershockEnabled: mods.siegeSeismicAftershock,
      aftershockDelaySec: mods.siegeAftershockDelaySec,
    });

    if (!opts?.silent && playing) {
      if (prevReactorPowered && !mods.powered) {
        audio.playSfx('ui_chime', { volume: 0.56, playbackRate: 0.72 });
        hud.notifyWorldEvent('QUANTA DEPLETED · SUBROUTINES STANDBY', '#ff9f2e');
      } else if (!prevReactorPowered && mods.powered) {
        audio.playSfx('ui_chime', { volume: 0.56, playbackRate: 1.28 });
        hud.notifyWorldEvent('REACTOR ONLINE · SUBROUTINES ACTIVE', '#24ff9e');
      }
    }
    prevReactorPowered = mods.powered;
  };
  syncUpgradeModifiersRef = syncUpgradeModifiers;

  const syncUpgradeModal = (): void => {
    upgradeModal.setViewState(
      createUpgradeModalViewState(
        upgradeStore,
        controller.mode,
        formUnlockStore.getUnlockedList(controller.mode),
      ),
    );
  };
  syncUpgradeModalRef = syncUpgradeModal;
  syncUpgradeModifiers({ silent: true });

  // 5b. Live GameHub Multiplayer Session, World Snapshot/Delta Replay & Cosmetic Remote FX
  const tmpRemoteOrigin = new THREE.Vector3();
  const tmpRemoteDir = new THREE.Vector3();
  const tmpRemoteRight = new THREE.Vector3();
  const tmpRemoteUp = new THREE.Vector3(0, 1, 0);

  const syncLoadedSectorsWithDeltaLog = (visibleCollapse: boolean): void => {
    for (const sec of sectorManager.getActiveSectors()) {
      const entry = deltaLog.getSectorEntry(sec.sx, sec.sz);
      if (entry) {
        for (const nodeId of entry.destroyedNodes) {
          const foundPart = sectorManager.findDestructibleById(nodeId);
          if (foundPart) {
            if (visibleCollapse) {
              destruction.applyHit(nodeId, foundPart.part.mesh.position.clone(), tmpRemoteUp, 9999);
            } else {
              sectorManager.detachDestructiblePart(nodeId);
            }
            continue;
          }
          const foundLm = sectorManager.findLandmarkByNodeId(nodeId);
          if (foundLm) {
            if (visibleCollapse) {
              destruction.applyHit(nodeId, foundLm.item.mesh.position.clone(), tmpRemoteUp, 9999);
            } else {
              sectorManager.detachLandmarkByNodeId(nodeId);
            }
          }
        }
        for (const plateId of entry.destroyedPlates) {
          const foundPlate = sectorManager.findDestructibleById(plateId);
          if (foundPlate) {
            if (visibleCollapse) {
              destruction.applyHit(plateId, foundPlate.part.mesh.position.clone(), tmpRemoteUp, 9999);
            } else {
              sectorManager.detachDestructiblePart(plateId);
            }
          }
        }
        for (const built of entry.builtStructures) {
          sectorManager.spawnBuiltStructure(sec.sx, sec.sz, built, false);
        }
      }
      for (const mega of sec.megastructures) {
        const targetStage = deltaLog.getGrandPlanStage(mega.id);
        const adopting = deltaLog.getGrandPlanAdoptingFaction(mega.id);
        while (targetStage !== undefined && mega.currentStage < targetStage) {
          const adv = sectorManager.advanceMegastructureStage(mega.id, adopting);
          if (!adv.advanced) break;
        }
      }
      for (const graft of deltaLog.getGraftedAdditions(sec.sx, sec.sz)) {
        sectorManager.mountGrandPlanAddition(sec.sx, sec.sz, graft, false);
      }
    }
  };

  const emitRemoteWeaponVisual = (
    weapon: 'bolt' | 'salvo' | 'seismic' | 'beam_start' | 'beam_stop',
    formId: PlayerFormId,
    origin: readonly [number, number, number],
    dir: readonly [number, number, number],
  ): void => {
    const playerPos = controller.getState().position;
    tmpRemoteOrigin.set(origin[0], origin[1], origin[2]);
    tmpRemoteDir.set(dir[0], dir[1], dir[2]);
    if (tmpRemoteDir.lengthSq() < 1e-6) tmpRemoteDir.set(0, 0, -1);
    else tmpRemoteDir.normalize();

    const dist = playerPos.distanceTo(tmpRemoteOrigin);
    const prox = Math.max(0, 1 - dist / 220);
    if (weapon === 'bolt') {
      boltSystem.spawnRemoteBolt(tmpRemoteOrigin, tmpRemoteDir);
      if (prox > 0.05) {
        audio.playSfx('bolt_fire', { volume: prox * 0.45 });
      }
    } else if (weapon === 'salvo') {
      tmpRemoteRight.crossVectors(tmpRemoteDir, tmpRemoteUp);
      if (tmpRemoteRight.lengthSq() < 1e-4) tmpRemoteRight.set(1, 0, 0);
      else tmpRemoteRight.normalize();
      for (const offset of [-0.04, 0, 0.04]) {
        const spreadDir = tmpRemoteDir.clone().addScaledVector(tmpRemoteRight, offset).normalize();
        boltSystem.spawnRemoteBolt(tmpRemoteOrigin, spreadDir);
      }
      if (prox > 0.05) {
        audio.playSfx('bolt_fire', { volume: prox * 0.52, playbackRate: 1.15 });
      }
    } else if (weapon === 'seismic') {
      seismicCannonSystem.spawnRemoteShell(tmpRemoteOrigin, tmpRemoteDir);
      if (prox > 0.05) {
        audio.playSfx('bolt_fire', { volume: prox * 0.62, playbackRate: 0.58 });
      }
    } else if (weapon === 'beam_start') {
      syncRingFx.trigger(tmpRemoteOrigin, 'handshake', FORM_ACCENT_HEX[formId]);
    }
  };

  const syncAiSlotsToRemoteManager = (): void => {
    const activePilots = aiPilotSystem.getActivePilots();
    const activeIds = new Set<number>();
    for (const p of activePilots) {
      activeIds.add(p.pilotId);
      remotePlayerManager.setDirectLocalPose(p.pilotId, aiPilotSystem.toPosePacket(p), {
        name: p.name,
        isAi: true,
        factionId: p.factionId,
        isWingman: p.wingmanOwnerId !== null && p.wingmanRemainingSec > 0,
        hasCrown: p.hasCrown,
      });
    }
    for (const existing of remotePlayerManager.getRemoteMapPilots()) {
      if (existing.isAi && !activeIds.has(existing.playerId)) {
        remotePlayerManager.onPlayerLeft(existing.playerId);
      }
    }
  };

  const applyReplicatedAiMeta = (metaList: readonly SerializedAiPilotMeta[]): void => {
    latestReplicatedAiMeta = metaList.map((m) => ({ ...m }));
    const activeIds = new Set<number>();
    for (const meta of metaList) {
      activeIds.add(meta.pilotId);
      const patch = {
        name: meta.name,
        isAi: true,
        factionId: meta.factionId,
        isWingman: meta.wingmanOwnerId !== null && meta.wingmanRemainingSec > 0,
        hasCrown: Boolean(meta.hasCrown),
      };
      if (!remotePlayerManager.setSlotMeta(meta.pilotId, patch)) {
        remotePlayerManager.onPlayerJoined(meta.pilotId, meta.name, false, patch);
      }
    }
    if (!isMatchAuthority()) {
      for (const existing of remotePlayerManager.getRemoteMapPilots()) {
        if (existing.isAi && !activeIds.has(existing.playerId)) {
          remotePlayerManager.onPlayerLeft(existing.playerId);
        }
      }
    }
  };

  const findNearestRivalRelayGate = (x: number, z: number) => {
    let bestGate: ReturnType<typeof sectorManager.getRelayGatesInActiveSectors>[number] | null = null;
    let bestDistSq = Infinity;
    for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
      if (!gate.live || gate.factionId === pledgedFactionId) continue;
      const dx = gate.position[0] - x;
      const dz = gate.position[2] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestGate = gate;
      }
    }
    return bestGate;
  };

  const resolveActiveMatchObjective = (
    matchSnap: ReturnType<typeof matchModeController.exportSnapshot>,
    state: CycleMotionState,
  ): {
    waypoint: MatchObjectiveWaypointInput | null;
    rivalGateBeacon: FactionWarBeaconTarget | null;
  } => {
    if (matchSnap.phase !== 'active') {
      return { waypoint: null, rivalGateBeacon: null };
    }

    if (matchSnap.mode === 'prism_crown' && matchSnap.prismCrown) {
      const pc = matchSnap.prismCrown;
      const localId = getLocalPilotId();
      const distM = Math.round(
        Math.hypot(pc.x - state.position.x, pc.y - state.position.y, pc.z - state.position.z),
      );
      if (pc.carrierId === localId) {
        return {
          waypoint: {
            id: 'prism_crown_evade',
            label: 'EVADE · +6/S',
            accent: '#ffbe2e',
            worldX: state.position.x,
            worldY: state.position.y + 4.4,
            worldZ: state.position.z,
            distanceM: 0,
            icon: 'diamond',
            subtle: true,
          },
          rivalGateBeacon: null,
        };
      }
      if (pc.carrierId !== null) {
        const carrierName = (pc.carrierName ?? `PILOT-${pc.carrierId}`).toUpperCase();
        return {
          waypoint: {
            id: `prism_crown_carrier_${pc.carrierId}`,
            label: `CARRIER: ${carrierName} · ${distM}M`,
            accent: '#ffbe2e',
            worldX: pc.x,
            worldY: pc.y + 2.4,
            worldZ: pc.z,
            distanceM: distM,
            icon: 'star',
          },
          rivalGateBeacon: null,
        };
      }
      return {
        waypoint: {
          id: 'prism_crown_unclaimed',
          label: `PRISM CROWN · ${distM}M`,
          accent: '#ffbe2e',
          worldX: pc.x,
          worldY: pc.y + 2.4,
          worldZ: pc.z,
          distanceM: distM,
          icon: 'diamond',
        },
        rivalGateBeacon: null,
      };
    }

    if (matchSnap.mode === 'light_run' && matchSnap.lightRun) {
      const cps = matchSnap.lightRun.checkpoints;
      const nextCp = matchModeController.getLightRunNextCheckpoint(getLocalPilotId()) ?? cps[0];
      if (!nextCp) return { waypoint: null, rivalGateBeacon: null };
      const distM = Math.round(
        Math.hypot(nextCp.x - state.position.x, nextCp.y - state.position.y, nextCp.z - state.position.z),
      );
      const shortForm: Record<PlayerFormId, string> = {
        cycle: 'CYCLE',
        hover_prism: 'HOVER-PRISM',
        delta_wing: 'DELTA WING',
        siege_monolith: 'SIEGE',
      };
      return {
        waypoint: {
          id: `light_run_cp_${nextCp.index}`,
          label: `CP ${nextCp.index + 1}/${cps.length} · ${nextCp.label} · ${distM}M`,
          sublabel: `[${shortForm[nextCp.recommendedForm]}]`,
          accent: '#2cf6ff',
          worldX: nextCp.x,
          worldY: nextCp.y + 1.5,
          worldZ: nextCp.z,
          distanceM: distM,
          icon: 'diamond',
        },
        rivalGateBeacon: null,
      };
    }

    if (matchSnap.mode === 'faction_war') {
      const rivalGate = findNearestRivalRelayGate(state.position.x, state.position.z);
      if (!rivalGate) return { waypoint: null, rivalGateBeacon: null };
      const def = FACTION_DEFINITIONS[rivalGate.factionId];
      const distM = Math.round(
        Math.hypot(
          rivalGate.position[0] - state.position.x,
          rivalGate.position[1] - state.position.y,
          rivalGate.position[2] - state.position.z,
        ),
      );
      return {
        waypoint: {
          id: rivalGate.gateId,
          label: `RIVAL GATE · ${distM}M · +60 PTS`,
          sublabel: def.shortCode,
          accent: def.cssColor,
          worldX: rivalGate.position[0],
          worldY: rivalGate.position[1] + 10.0,
          worldZ: rivalGate.position[2],
          distanceM: distM,
          icon: 'diamond',
        },
        rivalGateBeacon: {
          x: rivalGate.position[0],
          y: rivalGate.position[1],
          z: rivalGate.position[2],
          colorHex: def.glowHex,
        },
      };
    }

    return { waypoint: null, rivalGateBeacon: null };
  };

  const buildMatchStartContext = (
    preferredOrigin?: { readonly x: number; readonly y?: number; readonly z: number },
    preferredForward?: { readonly x: number; readonly z: number },
  ) => {
    const bumpers = sectorManager.getElasticBumpersInActiveSectors();
    const heroBumper = bumpers.find((b) => b.meta.sx === 0 && b.meta.sz === 0) ?? bumpers[0];
    return {
      bumperPos: heroBumper ? heroBumper.meta.center : undefined,
      centerpieces: sectorManager.getCenterpiecesInActiveSectors(),
      megastructures: sectorManager.getMegastructuresInActiveSectors(),
      preferredOrigin,
      preferredForward,
      sampleGroundY: (x: number, z: number) => sectorManager.sampleSurface(x, z).height,
    };
  };

  const getAiWingmanCandidates = (): AiWingmanCandidate[] => {
    const mode = matchModeController.getMode();
    if (isMatchAuthority()) {
      return aiPilotSystem.getActivePilots().map((p) => ({
        pilotId: p.pilotId,
        name: p.name,
        factionId: p.factionId,
        x: p.x,
        y: p.y,
        z: p.z,
        isWingman: p.wingmanOwnerId !== null && p.wingmanRemainingSec > 0,
        hostile:
          mode === 'prism_crown' ||
          (mode === 'faction_war' && p.factionId !== pledgedFactionId),
      }));
    }
    return remotePlayerManager
      .getRemoteMapPilots()
      .filter((p) => p.isAi)
      .map((p) => ({
        pilotId: p.playerId,
        name: p.name,
        factionId: p.factionId ?? 'weavers',
        x: p.x,
        y: p.y,
        z: p.z,
        isWingman: p.isWingman,
        hostile:
          mode === 'prism_crown' ||
          (mode === 'faction_war' && p.factionId !== null && p.factionId !== pledgedFactionId),
      }));
  };

  const getActiveLocalWingmen = (): MatchHudWingmanInfo[] => {
    const localId = getLocalPilotId();
    if (isMatchAuthority()) {
      return aiPilotSystem
        .getActivePilots()
        .filter((p) => p.wingmanOwnerId === localId && p.wingmanRemainingSec > 0)
        .map((p) => ({
          pilotId: p.pilotId,
          name: p.name,
          remainingSec: p.wingmanRemainingSec,
        }));
    }
    return latestReplicatedAiMeta
      .filter((m) => m.wingmanOwnerId === localId && m.wingmanRemainingSec > 0)
      .map((m) => ({
        pilotId: m.pilotId,
        name: m.name,
        remainingSec: m.wingmanRemainingSec,
      }));
  };

  const applyHumanFactionsMap = (factions?: Record<number, FactionId>): void => {
    if (!factions) return;
    for (const [idKey, factionId] of Object.entries(factions)) {
      const pid = Number(idKey);
      if (!Number.isInteger(pid) || !ALL_FACTION_IDS.includes(factionId)) continue;
      humanFactionById.set(pid, factionId);
      if (pid !== getLocalPilotId()) {
        remotePlayerManager.setSlotMeta(pid, { factionId });
      }
    }
  };

  const applyMatchConfig = (
    cfg: MatchSelectionConfig,
    opts: { notify?: boolean } = {},
  ): void => {
    desiredAiPilotCount = Math.max(0, Math.min(6, Math.floor(cfg.aiPilotCount)));
    pledgedFactionId = cfg.pledgedFactionId;
    humanFactionById.set(getLocalPilotId(), pledgedFactionId);
    if (netSessionRef?.isInRoom()) {
      netSessionRef.broadcastFactionPledge(pledgedFactionId);
    }
    currentMatchConfig = {
      mode: cfg.matchMode,
      laps: cfg.laps,
      pvpSparring: cfg.pvpSparring,
      aiPilotCount: desiredAiPilotCount,
      seed: activeWorldSeed,
    };
    factionWarPilotHp.clear();

    if (!isMatchAuthority()) {
      netSessionRef?.sendMatchIntent({
        action: 'start_mode',
        mode: cfg.matchMode,
        laps: cfg.laps,
        pvpSparring: cfg.pvpSparring,
        aiPilotCount: desiredAiPilotCount,
      });
      return;
    }

    const isCompetitive = cfg.matchMode !== 'free_roam';
    if (isCompetitive) {
      let stageX = 0;
      let stageZ = cfg.matchMode === 'prism_crown' ? 8 : cfg.matchMode === 'light_run' ? 16 : 14;
      let stageYaw = 0;

      sectorManager.warmupAround(stageX, stageZ, 2);
      if (cfg.matchMode === 'faction_war') {
        const rivalGate = findNearestRivalRelayGate(stageX, stageZ);
        if (rivalGate) {
          stageYaw = Math.atan2(-(rivalGate.position[0] - stageX), -(rivalGate.position[2] - stageZ));
        }
      }

      const stageFwd = { x: -Math.sin(stageYaw), z: -Math.cos(stageYaw) };
      matchModeController.startMode(
        currentMatchConfig,
        buildMatchStartContext({ x: stageX, z: stageZ }, stageFwd),
      );

      const { pos: stagedPos, surface: stagedSurf } = resolveSafeSurfacePose(
        sectorManager,
        stageX,
        stageZ,
        activeWorldSeed,
      );
      controller.teleport(stagedPos, stageYaw, stagedSurf);
      getActiveFormVisual().resetTrail();

      aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: stagedPos.x, z: stagedPos.z }, activeWorldSeed);
      aiPilotSystem.restagePilots(
        { x: stagedPos.x, z: stagedPos.z },
        stageYaw,
        activeWorldSeed,
        (x, z) => sectorManager.sampleSurface(x, z).height,
      );
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();

      const stagedState = controller.getState();
      cameraRig.reset();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, stagedState, elapsedSec);
      cameraRig.update(0, stagedState, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
    } else {
      const pos = controller.getState().position;
      matchModeController.startMode(currentMatchConfig, buildMatchStartContext());
      aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: pos.x, z: pos.z }, activeWorldSeed);
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();
    }

    const snap = matchModeController.exportSnapshot();
    const curState = controller.getState();
    const { rivalGateBeacon } = resolveActiveMatchObjective(snap, curState);
    matchModeVisuals.update(0, elapsedSec, snap, getLocalPilotId(), rivalGateBeacon);

    if (netSessionRef?.isHost()) {
      netSessionRef.enqueueHostDelta({
        matchDelta: { snapshot: snap },
        aiPilots: aiPilotSystem.exportMeta(),
        humanFactions: Object.fromEntries(humanFactionById.entries()),
      });
      netSessionRef.flushHostDeltas(performance.now(), true);
    }

    if (opts.notify !== false) {
      matchHud.triggerBriefing(cfg.matchMode, { pledgedFactionId });
      const modeTitle = cfg.matchMode.replace(/_/g, ' ').toUpperCase();
      hud.notifyWorldEvent(
        `MATCH MODE · ${modeTitle} · ${desiredAiPilotCount} AI PILOTS`,
        cfg.matchMode === 'prism_crown' ? '#ffbe2e' : '#2cf6ff',
      );
    } else {
      matchHud.dismissBriefing();
    }
    syncMultiplayerModalRef?.();
    updateHudState(curState, 0);
  };
  applyMatchConfigRef = applyMatchConfig;

  const applyRemoteSnapshot = (snapshot: GlowWorldSnapshot): void => {
    isApplyingRemoteDelta = true;
    try {
      if (snapshot.worldSeed > 0 && !netSession.isHost()) {
        if (setActiveWorldSeed(snapshot.worldSeed)) {
          const p = controller.getState().position;
          sectorManager.warmupAround(p.x, p.z, 2);
        }
      }
      const res = applySerializedDeltaLog(deltaLog, snapshot.deltas, { clearFirst: true });
      silencedRelayGateIds.clear();
      for (const gateId of res.relayGatesSilenced) {
        silencedRelayGateIds.add(gateId);
        actorSystem.notifyGateDestroyed(gateId);
      }
      syncLoadedSectorsWithDeltaLog(false);
      if (snapshot.matchState) {
        const prevSeq = matchModeController.getMatchSeq();
        matchModeController.applySnapshot(snapshot.matchState);
        currentMatchConfig = {
          mode: snapshot.matchState.mode,
          laps: snapshot.matchState.laps ?? 2,
          pvpSparring: Boolean(snapshot.matchState.pvpSparring),
          aiPilotCount: snapshot.aiPilots?.length ?? desiredAiPilotCount,
          seed: activeWorldSeed,
        };
        if (playing && snapshot.matchState.matchSeq !== prevSeq) {
          matchHud.triggerBriefing(snapshot.matchState.mode, { pledgedFactionId });
        }
      }
      if (snapshot.aiPilots) {
        desiredAiPilotCount = snapshot.aiPilots.length;
        applyReplicatedAiMeta(snapshot.aiPilots);
      }
      applyHumanFactionsMap(snapshot.humanFactions);
      syncMultiplayerModalRef?.();
    } finally {
      isApplyingRemoteDelta = false;
    }
  };

  const applyRemoteDelta = (delta: GlowWorldDelta): void => {
    isApplyingRemoteDelta = true;
    try {
      const res = applyWorldDeltaToLog(deltaLog, delta);
      for (const gateId of res.relayGatesSilenced) {
        silencedRelayGateIds.add(gateId);
        actorSystem.notifyGateDestroyed(gateId);
      }
      for (const [, , nodeId] of delta.destroyedNodes ?? []) {
        const foundPart = sectorManager.findDestructibleById(nodeId);
        if (foundPart) {
          destruction.applyHit(nodeId, foundPart.part.mesh.position.clone(), tmpRemoteUp, 9999);
          continue;
        }
        const foundLm = sectorManager.findLandmarkByNodeId(nodeId);
        if (foundLm) {
          destruction.applyHit(nodeId, foundLm.item.mesh.position.clone(), tmpRemoteUp, 9999);
        }
      }
      for (const [, , plateId] of delta.destroyedPlates ?? []) {
        const foundPlate = sectorManager.findDestructibleById(plateId);
        if (foundPlate) {
          destruction.applyHit(plateId, foundPlate.part.mesh.position.clone(), tmpRemoteUp, 9999);
        }
      }
      for (const [sx, sz, rec] of delta.builtStructures ?? []) {
        sectorManager.spawnBuiltStructure(sx, sz, rec, false);
      }
      for (const [megaId, stage, adoptingFaction] of delta.grandPlans ?? []) {
        for (const sec of sectorManager.getActiveSectors()) {
          const mega = sec.megastructures.find((m) => m.id === megaId);
          if (!mega) continue;
          while (mega.currentStage < stage) {
            const adv = sectorManager.advanceMegastructureStage(megaId, adoptingFaction);
            if (!adv.advanced) break;
          }
        }
      }
      for (const [sx, sz, graft] of delta.grafts ?? []) {
        sectorManager.mountGrandPlanAddition(sx, sz, graft, false);
      }
      if (delta.matchDelta) {
        const prevSeq = matchModeController.getMatchSeq();
        matchModeController.applyDelta(delta.matchDelta);
        if (playing && delta.matchDelta.snapshot.matchSeq !== prevSeq) {
          matchHud.triggerBriefing(delta.matchDelta.snapshot.mode, { pledgedFactionId });
        }
      }
      if (delta.aiPilots) {
        desiredAiPilotCount = delta.aiPilots.length;
        applyReplicatedAiMeta(delta.aiPilots);
      }
      applyHumanFactionsMap(delta.humanFactions);
    } finally {
      isApplyingRemoteDelta = false;
    }
  };

  const handleRemoteClientMsg = (from: number, msg: GlowClientMsg): void => {
    const playerPos = controller.getState().position;
    switch (msg.type) {
      case 'morph': {
        const actorId = msg.actorPilotId ?? from;
        remotePlayerManager.onMorphReceived(actorId, msg.formId, msg.pos);
        const dist = Math.hypot(
          msg.pos[0] - playerPos.x,
          msg.pos[1] - playerPos.y,
          msg.pos[2] - playerPos.z,
        );
        if (dist < 180) {
          audio.playSfx('form_morph', { volume: Math.max(0.14, (1 - dist / 180) * 0.55) });
        }
        break;
      }
      case 'weapon_fire': {
        emitRemoteWeaponVisual(msg.weapon, msg.formId, msg.origin, msg.dir);
        break;
      }
      case 'structure_hit': {
        if (!netSession.isHost()) return;
        tmpRemoteOrigin.set(msg.point[0], msg.point[1], msg.point[2]);
        tmpRemoteDir.set(msg.dir[0], msg.dir[1], msg.dir[2]);
        if (tmpRemoteDir.lengthSq() < 1e-6) tmpRemoteDir.set(0, 1, 0);
        else tmpRemoteDir.normalize();
        const clampedDmg = Math.max(1, Math.min(250, msg.damage));
        pendingStructureAttackerFaction = resolvePilotFactionId(from);
        try {
          destruction.applyHit(msg.structureId, tmpRemoteOrigin, tmpRemoteDir, clampedDmg);
        } finally {
          pendingStructureAttackerFaction = null;
        }
        break;
      }
      case 'bumper_hit': {
        sectorManager.triggerElasticBumperDeform(msg.bumperId);
        tmpRemoteOrigin.set(msg.pos[0], msg.pos[1], msg.pos[2]);
        elasticSlingshotFx.triggerBumperBurst(tmpRemoteOrigin, tmpRemoteUp, 0.95);
        const dist = playerPos.distanceTo(tmpRemoteOrigin);
        if (dist < 160) {
          audio.playElasticBounce(Math.max(0.15, (1 - dist / 160) * 0.65), false);
        }
        break;
      }
      case 'faction_pledge': {
        if (!ALL_FACTION_IDS.includes(msg.factionId)) return;
        humanFactionById.set(from, msg.factionId);
        remotePlayerManager.setSlotMeta(from, { factionId: msg.factionId });
        if (netSession.isHost()) {
          netSession.enqueueHostDelta({ humanFactions: { [from]: msg.factionId } });
        }
        break;
      }
      case 'pilot_hit': {
        const clampedDmg = Math.max(1, Math.min(120, msg.damage));
        tmpRemoteOrigin.set(msg.point[0], msg.point[1], msg.point[2]);
        tmpRemoteDir.set(msg.dir[0], msg.dir[1], msg.dir[2]);
        if (tmpRemoteDir.lengthSq() < 1e-6) tmpRemoteDir.set(0, 0, -1);
        else tmpRemoteDir.normalize();

        if (!netSession.isHost()) {
          // Host-authoritative incoming damage notification delivered to this remote victim
          if (from === netSession.hostId && msg.targetPilotId === getLocalPilotId()) {
            applyIncomingPilotDamageToLocal(msg.attackerPilotId, clampedDmg, tmpRemoteDir);
          }
          return;
        }

        // Reject spoofed attacker identities
        if (msg.attackerPilotId !== from) return;

        // Validate attack range <= 120m to reject cross-map spoofing
        const attackerSnap = remotePlayerManager.getRemotePlayerState(from);
        if (attackerSnap) {
          const targetPos =
            msg.targetPilotId === getLocalPilotId()
              ? playerPos
              : remotePlayerManager.getRemotePlayerState(msg.targetPilotId)?.position;
          if (targetPos && attackerSnap.position.distanceTo(targetPos) > 120) {
            return;
          }
          if (attackerSnap.position.distanceTo(tmpRemoteOrigin) > 120) {
            return;
          }
        }

        resolvePilotHitAuthority(
          msg.targetPilotId,
          msg.attackerPilotId,
          msg.weapon,
          clampedDmg,
          Boolean(msg.bankShot),
          tmpRemoteOrigin,
          tmpRemoteDir,
        );
        break;
      }
      case 'ai_wingman_ping': {
        if (!netSession.isHost()) return;
        if (aiPilotSystem.assignWingman(msg.pilotId, from, msg.durationSec)) {
          syncAiSlotsToRemoteManager();
          netSession.enqueueHostDelta({ aiPilots: aiPilotSystem.exportMeta() });
        }
        break;
      }
      case 'match_intent': {
        if (!netSession.isHost()) return;
        if (msg.action === 'start_mode' && msg.mode) {
          applyMatchConfig({
            matchMode: msg.mode,
            aiPilotCount: msg.aiPilotCount ?? desiredAiPilotCount,
            pvpSparring: msg.pvpSparring ?? Boolean(currentMatchConfig.pvpSparring),
            laps: msg.laps ?? currentMatchConfig.laps ?? 2,
            pledgedFactionId,
          });
        } else if (msg.action === 'set_sparring' && msg.pvpSparring !== undefined) {
          matchModeController.setPvpSparring(msg.pvpSparring);
        } else if (msg.action === 'set_ai_count' && msg.aiPilotCount !== undefined) {
          desiredAiPilotCount = Math.max(0, Math.min(6, Math.floor(msg.aiPilotCount)));
          const p = controller.getState().position;
          aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: p.x, z: p.z }, activeWorldSeed);
          syncAiSlotsToRemoteManager();
          netSession.enqueueHostDelta({ aiPilots: aiPilotSystem.exportMeta() });
        }
        break;
      }
    }
  };

  const netSession = new GlowNetSession({
    callbacks: {
      onStatusChange: () => {
        syncMultiplayerModalRef?.();
      },
      onLobbyRooms: () => {
        syncMultiplayerModalRef?.();
      },
      onRoomJoined: (room, meta, isHost) => {
        demoRoomPillState = null;
        remotePlayerManager.clearAll();
        pilotNameById.clear();
        humanFactionById.clear();
        humanFactionById.set(getLocalPilotId(), pledgedFactionId);
        for (const pilot of netSession.getRoster()) {
          pilotNameById.set(pilot.id, pilot.name);
          if (!pilot.isLocal) {
            remotePlayerManager.onPlayerJoined(pilot.id, pilot.name, pilot.isHost);
          }
        }
        netSession.broadcastFactionPledge(pledgedFactionId);
        if (!playing) {
          startMode(meta?.mode ?? 'normal', {
            preserveNetSession: true,
            seed: meta?.worldSeed && meta.worldSeed > 0 ? meta.worldSeed : activeWorldSeed,
          });
        } else if (!isHost && meta?.worldSeed && meta.worldSeed > 0) {
          if (setActiveWorldSeed(meta.worldSeed)) {
            const p = controller.getState().position;
            sectorManager.warmupAround(p.x, p.z, 2);
          }
        }
        if (isHost) {
          const roomAiCount = meta?.aiPilotCount ?? desiredAiPilotCount;
          applyMatchConfig(
            {
              matchMode: meta?.matchMode ?? currentMatchConfig.mode,
              aiPilotCount: roomAiCount,
              pvpSparring: meta?.pvpSparring ?? Boolean(currentMatchConfig.pvpSparring),
              laps: currentMatchConfig.laps ?? 2,
              pledgedFactionId,
            },
            { notify: false },
          );
        } else {
          aiPilotSystem.setPilotCount(0);
        }
        hud.notifyWorldEvent(
          `GRID LINKED · ROOM ${room.id} · ${isHost ? 'HOST' : 'SYNCED'}`,
          '#2cf6ff',
        );
        syncMultiplayerModalRef?.();
      },
      onRoomLeft: () => {
        demoRoomPillState = null;
        remotePlayerManager.clearAll();
        pilotNameById.clear();
        humanFactionById.clear();
        latestReplicatedAiMeta = [];
        const p = controller.getState().position;
        aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: p.x, z: p.z }, activeWorldSeed);
        syncAiSlotsToRemoteManager();
        hud.notifyWorldEvent('DISCONNECTED FROM CO-OP GRID', '#ff942e');
        syncMultiplayerModalRef?.();
      },
      onRosterChange: (roster) => {
        pilotNameById.clear();
        for (const pilot of roster) {
          pilotNameById.set(pilot.id, pilot.name);
        }
        remotePlayerManager.setHostPlayer(netSession.hostId);
        syncMultiplayerModalRef?.();
      },
      onPlayerJoined: (player) => {
        pilotNameById.set(player.id, player.name);
        remotePlayerManager.onPlayerJoined(player.id, player.name, player.id === netSession.hostId);
        netSession.broadcastFactionPledge(pledgedFactionId);
        hud.notifyWorldEvent(`PILOT ${player.name.toUpperCase()} ENTERED THE GRID`, '#24ff9e');
      },
      onPlayerLeft: (playerId) => {
        const name = pilotNameById.get(playerId) ?? `PILOT-${playerId}`;
        pilotNameById.delete(playerId);
        humanFactionById.delete(playerId);
        remotePlayerManager.onPlayerLeft(playerId);
        hud.notifyWorldEvent(`PILOT ${name.toUpperCase()} LEFT THE GRID`, '#ff942e');
      },
      onHostMigrated: (isNowHost, hostId) => {
        remotePlayerManager.setHostPlayer(hostId);
        if (isNowHost) {
          if (latestReplicatedAiMeta.length > 0) {
            aiPilotSystem.hydrateFromRemoteSlots(latestReplicatedAiMeta, remotePlayerManager);
            syncAiSlotsToRemoteManager();
          }
          hud.notifyWorldEvent('HOST MIGRATED · YOU ARE NOW GRID AUTHORITY', '#ffbe2e');
        }
        syncMultiplayerModalRef?.();
      },
      onPoseReceived: (playerId, pose) => {
        remotePlayerManager.onPoseReceived(playerId, pose, performance.now());
      },
      onClientMsgReceived: (from, msg) => {
        handleRemoteClientMsg(from, msg);
      },
      onSnapshotReceived: (snapshot) => {
        applyRemoteSnapshot(snapshot);
      },
      onDeltaReceived: (delta) => {
        applyRemoteDelta(delta);
      },
      getSnapshot: () => ({
        protocolVersion: GLOW_PROTOCOL_VERSION,
        worldSeed: activeWorldSeed,
        mode: controller.mode,
        seqTick: ++snapshotSeqTick,
        deltas: serializeDeltaLog(deltaLog, Array.from(silencedRelayGateIds)),
        matchState: matchModeController.exportSnapshot(),
        aiPilots: aiPilotSystem.exportMeta(),
        humanFactions: Object.fromEntries(humanFactionById.entries()),
      }),
    },
  });
  netSessionRef = netSession;

  syncMultiplayerModalRef = () => {
    const room = netSession.room;
    const roomMeta = room ? parseGlowRoomMeta(room.meta) : null;
    const roomCode = netSession.roomCode;
    multiplayerModal.setState({
      status: netSession.getStatus(),
      configured: netSession.isConfigured(),
      callsign: netSession.callsign,
      roomCode,
      roomName: room?.name ?? null,
      roomMode: roomMeta?.mode ?? null,
      isHost: netSession.isHost(),
      roster: netSession.getRoster(),
      lobbyRooms: netSession.lobbyRooms,
      errorMessage: netSession.getLastError(),
      inviteUrl: roomCode ? buildInviteUrl(window.location.href, roomCode) : null,
      matchMode: matchModeController.getMode(),
      aiPilotCount: desiredAiPilotCount,
      pvpSparring: matchModeController.isPvpSparringEnabled(),
      lightRunLaps: currentMatchConfig.laps ?? 2,
      pledgedFactionId,
    });
  };

  copyCurrentInviteLinkRef = () => {
    const code = netSession.roomCode ?? demoRoomPillState?.roomCode;
    if (!code) return;
    const inviteUrl = buildInviteUrl(window.location.href, code);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(inviteUrl).catch(() => {});
    }
    hud.notifyWorldEvent(`INVITE LINK COPIED · ROOM ${code}`, '#2cf6ff');
  };
  syncMultiplayerModalRef();

  const requestFormMorph = (
    targetFormId: PlayerFormId,
    options?: { free?: boolean },
  ): MorphResult => {
    const prev = controller.activeFormId;
    if (!options?.free && !canMorphTo(targetFormId)) {
      const def = formRegistry.get(targetFormId);
      audio.playSfx('ui_chime', { volume: 0.42, playbackRate: 0.72 });
      hud.notifyWorldEvent(
        `[${def.slot}] ${def.displayName.toUpperCase()} LOCKED · ${FORM_UNLOCK_HINTS[targetFormId]}`,
        '#ff9f2e',
      );
      return { ok: false, previousForm: prev, currentForm: prev };
    }
    const result = controller.tryMorph(targetFormId, combatWorldQuery, options);
    if (result.ok) {
      beamCutterSystem.reset();
    } else if (result.reason === 'insufficient_energy') {
      hud.notifyWorldEvent('MORPH REQUIRES 22 ENERGY', '#ff7b14');
    }
    return result;
  };
  requestFormMorphRef = requestFormMorph;

  const tmpMuzzle = new THREE.Vector3();
  const tmpAimOrigin = new THREE.Vector3();
  const tmpAimDir = new THREE.Vector3();
  const tmpFallbackAim = new THREE.Vector3();
  const tmpSalvoMuzzles: THREE.Vector3[] = [];

  const tryFireEnergyBolt = (): boolean => {
    const activeForm = getActiveFormVisual();
    activeForm.getMuzzleWorldPosition(tmpMuzzle);
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    const mods = upgradeStore.getModifiers(controller.mode);
    const twinBolt = mods.cycleTwinBolt && controller.activeFormId === 'cycle';

    const lockedEntity = targetingSystem.getLockedEntity();
    if (lockedEntity && targetingSystem.mode !== 'manual') {
      tmpFallbackAim.copy(tmpAimOrigin).addScaledVector(tmpAimDir, 180);
      const solution = targetingSystem.computeFiringSolution(
        tmpMuzzle,
        boltSystem.speed,
        tmpFallbackAim,
      );
      return boltSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery, {
        overrideAimPoint: solution.aimPoint,
        homingTargetId: solution.homingTargetId,
        twinBolt,
      });
    }

    return boltSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery, { twinBolt });
  };

  const tryFireShatterSalvo = (): boolean => {
    const activeForm = getActiveFormVisual();
    if (activeForm.getSecondaryMuzzles) {
      activeForm.getSecondaryMuzzles(tmpSalvoMuzzles);
    } else {
      activeForm.getMuzzleWorldPosition(tmpMuzzle);
      tmpSalvoMuzzles.length = 1;
      tmpSalvoMuzzles[0] = tmpMuzzle;
    }
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    const mods = upgradeStore.getModifiers(controller.mode);
    const maxLocks = mods.deltaMaxLocks;
    const coneDeg = 24 * mods.deltaLockConeMultiplier;

    const multiTargets = targetingSystem.acquireMultiLockTargets(
      camera,
      controller.getState().position,
      maxLocks,
      coneDeg,
    );
    const salvoTargets = multiTargets.map((ent) => ({
      id: ent.id,
      aimPoint: ent.position.clone(),
    }));
    return (
      boltSystem.tryFireSalvo(tmpSalvoMuzzles, tmpAimOrigin, tmpAimDir, combatWorldQuery, {
        targets: salvoTargets,
        maxBolts: maxLocks,
      }) > 0
    );
  };

  const tryFireSeismicCannon = (): boolean => {
    getActiveFormVisual().getMuzzleWorldPosition(tmpMuzzle);
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    return seismicCannonSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery);
  };

  const tryFireActiveWeapon = (): boolean => {
    switch (controller.activeFormId) {
      case 'hover_prism':
        // Continuous Beam Cutter is driven per-frame while fire is held
        return true;
      case 'delta_wing':
        return tryFireShatterSalvo();
      case 'siege_monolith':
        return tryFireSeismicCannon();
      default:
        return tryFireEnergyBolt();
    }
  };

  const buildFormSlotsHud = (): FormStripSlotHud[] =>
    ALL_PLAYER_FORM_IDS.map((id) => {
      const def = formRegistry.get(id);
      return {
        id: def.id,
        slot: def.slot,
        shortLabel: def.shortLabel,
        weaponLabel: def.weaponLabel,
        controlHint: def.controlHint,
        unlocked: canMorphTo(def.id),
        accentColor: FORM_ACCENT_CSS[def.id],
      };
    });

  const syncBiomeAndBackdrop = (
    state: CycleMotionState,
    focusPos: THREE.Vector3 = state.position,
  ): void => {
    pipeline.updateBiomeAtmosphere(sectorManager.getBlendedAtmosphere(focusPos.x, focusPos.z));
    skyDomeMesh.position.copy(camera.position);

    const biomeInfo = sectorManager.getBiomeInfoAt(focusPos.x, focusPos.z);
    if (biomeInfo.id !== lastDominantBiomeId) {
      lastDominantBiomeId = biomeInfo.id;
      if (playing) {
        hud.notifyBiome(biomeInfo.displayName);
      }
    }
  };

  const sampleEngineMetrics = (state: CycleMotionState) => {
    const biomeInfo = sectorManager.getBiomeInfoAt(state.position.x, state.position.z);
    const compileStats = pipeline.getCompileStats();
    const dStats = destruction.getStats();
    const aStats = actorSystem.getStats();
    return {
      biomeInfo,
      compileStats,
      dStats,
      aStats,
      drawCalls: pipeline.renderer.info.render.calls,
      triangles: pipeline.renderer.info.render.triangles,
      activeSectors: sectorManager.getActiveSectorCount(),
      registeredShaders: pipeline.registry.count,
    };
  };

  const renderTacticalMaps = (state: CycleMotionState): void => {
    worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
      formUnlockStore.isSiteClaimed(siteId, controller.mode),
    );
    factionSignalSystem.syncToWorldMap(worldMapStore);
    const matchSnap = matchModeController.exportSnapshot();
    const mapPayload = {
      playerX: state.position.x,
      playerZ: state.position.z,
      playerYaw: state.yaw,
      seed: activeWorldSeed,
      elapsedSec,
      store: worldMapStore,
      gateStates: actorSystem.getRelayGateStates(),
      actors: actorSystem.getMapActors(),
      lockedTargetId: targetingSystem.activeTargetId,
      remotePilots: remotePlayerManager.getRemoteMapPilots(),
      matchState: matchSnap,
      localPilotId: getLocalPilotId(),
    };
    minimap.update(mapPayload);
    if (worldMapModal.isOpen) {
      worldMapModal.render(mapPayload);
    }
  };

  const tryExecuteSync = () => {
    const pos = controller.getState().position;
    const candidate = findNearestSyncCandidate(
      pos,
      actorSystem,
      sectorManager,
      factionSystem,
      factionSignalSystem.activeSignal,
      getAiWingmanCandidates(),
    );
    if (!candidate) return null;
    const result = executeSyncInteraction(candidate, {
      nowSec: elapsedSec,
      playerPos: pos,
      actorSystem,
      sectorManager,
      factionSystem,
      energyPool,
      controller,
      signalSystem: factionSignalSystem,
      worldMapStore,
      dataStreamSystem,
      syncRingFx,
      audio,
      onboarding: onboardingGuide,
      state: syncInteractionState,
      onAiWingmanHandshake: (pilotId, durationSec) => {
        if (isMatchAuthority()) {
          const ok = aiPilotSystem.assignWingman(pilotId, getLocalPilotId(), durationSec);
          if (ok) {
            syncAiSlotsToRemoteManager();
            if (netSession.isHost()) {
              netSession.enqueueHostDelta({ aiPilots: aiPilotSystem.exportMeta() });
            }
          }
          return ok;
        }
        return netSession.sendAiWingmanPing(pilotId, durationSec);
      },
    });
    if (result.ok && result.kind === 'builder_overcharge') {
      lastBuilderOverchargeAt = elapsedSec;
      if (isMatchAuthority() && matchModeController.getMode() === 'faction_war') {
        matchModeController.recordBuilderOvercharge(candidate.factionId);
      }
    }
    hud.notifyWorldEvent(result.toastMessage, result.accentColor);
    if (signalModal.isOpen) {
      refreshSignalsModalRef?.();
    }
    return result;
  };
  tryExecuteSyncRef = () => {
    tryExecuteSync();
  };

  const getActiveRoomPillState = (): HudMultiplayerRoomState | null => {
    if (netSession.isInRoom() && netSession.roomCode) {
      const room = netSession.room;
      const rosterCount = Math.max(1, netSession.getRoster().length || room?.players || 1);
      return {
        roomCode: netSession.roomCode,
        isHost: netSession.isHost(),
        playerCount: rosterCount,
        maxPlayers: room?.maxPlayers ?? 8,
      };
    }
    return demoRoomPillState;
  };

  const updatePoiHudMarkers = (state: CycleMotionState): void => {
    if (!playing || controller.isGameOver || isAnyModalOpen() || state.reassembling) {
      poiHudOverlay.setVisible(false);
      return;
    }

    const poiCfg = activePoiHudSettings;
    poiHudCandidates.length = 0;
    const px = state.position.x;
    const pz = state.position.z;

    if (poiCfg.relic_shrine) {
      for (const shrine of sectorManager.getRelicShrinesInActiveSectors()) {
        if (shrine.claimed || formUnlockStore.isSiteClaimed(shrine.spec.shrineId, controller.mode)) {
          continue;
        }
        const meta = FORM_REWARD_META[shrine.spec.formId];
        poiHudCandidates.push({
          id: shrine.spec.shrineId,
          category: 'relic_shrine',
          label: meta ? `${meta.shortLabel} RELIC` : 'RELIC SHRINE',
          x: shrine.spec.position[0],
          y: shrine.spec.position[1] + 5.5,
          z: shrine.spec.position[2],
        });
      }
    }

    if (poiCfg.blueprint_vault) {
      for (const vault of sectorManager.getBlueprintVaultsInActiveSectors()) {
        if (!vault.live) continue;
        const meta = FORM_REWARD_META[vault.formId];
        poiHudCandidates.push({
          id: vault.vaultId,
          category: 'blueprint_vault',
          label: meta ? `${meta.shortLabel} VAULT` : 'BLUEPRINT VAULT',
          x: vault.position[0],
          y: vault.position[1] + 6.5,
          z: vault.position[2],
        });
      }
    }

    if (poiCfg.regional_centerpiece) {
      for (const cp of sectorManager.getCenterpiecesInActiveSectors()) {
        poiHudCandidates.push({
          id: cp.id,
          category: 'regional_centerpiece',
          label: cp.label,
          x: cp.center[0],
          y: cp.center[1] + Math.min(48, cp.peakHeight * 0.35),
          z: cp.center[2],
        });
      }
    }

    if (poiCfg.mountain_tunnel) {
      for (const tunnel of sectorManager.getTunnelsInActiveSectors()) {
        const ps = tunnel.portalStart;
        const pe = tunnel.portalEnd;
        const dsSq = (ps.x - px) * (ps.x - px) + (ps.z - pz) * (ps.z - pz);
        const deSq = (pe.x - px) * (pe.x - px) + (pe.z - pz) * (pe.z - pz);
        const portal = dsSq <= deSq ? ps : pe;
        poiHudCandidates.push({
          id: tunnel.id,
          category: 'mountain_tunnel',
          label: tunnel.label,
          x: portal.x,
          y: portal.y + 8.5,
          z: portal.z,
        });
      }
    }

    if (poiCfg.grand_plan) {
      for (const gp of sectorManager.getGrandPlanTargetsInActiveSectors()) {
        if (gp.kind !== 'stage_expansion' || gp.currentStage === undefined || gp.currentStage >= 4) {
          continue;
        }
        poiHudCandidates.push({
          id: `gp_${gp.id}`,
          category: 'grand_plan',
          label: `GRAND PLAN STG ${gp.currentStage}/4`,
          x: gp.anchorPosition[0],
          y: gp.anchorPosition[1] + 8.0,
          z: gp.anchorPosition[2],
        });
      }
    }

    if (poiCfg.relay_gate) {
      for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
        if (!gate.live) continue;
        const fDef = FACTION_DEFINITIONS[gate.factionId];
        poiHudCandidates.push({
          id: gate.gateId,
          category: 'relay_gate',
          label: `${fDef.shortCode} RELAY GATE`,
          x: gate.position[0],
          y: gate.position[1] + 10.0,
          z: gate.position[2],
          accentCss: fDef.cssColor,
        });
      }
    }

    if (poiCfg.megastructure) {
      for (const mega of sectorManager.getMegastructuresInActiveSectors()) {
        poiHudCandidates.push({
          id: `mega_${mega.id}`,
          category: 'megastructure',
          label: formatMegastructureLabel(mega.dna),
          x: mega.center[0],
          y: mega.center[1] + 12.0,
          z: mega.center[2],
        });
      }
    }

    if (poiCfg.elastic_bumper) {
      for (const bumper of sectorManager.getElasticBumpersInActiveSectors()) {
        poiHudCandidates.push({
          id: bumper.meta.id,
          category: 'elastic_bumper',
          label: 'ELASTIC BUMPER',
          x: bumper.meta.center[0],
          y: bumper.meta.center[1] + bumper.meta.height * 0.65,
          z: bumper.meta.center[2],
        });
      }
    }

    const projected = projectPoiHudMarkers(
      camera,
      state.position,
      poiHudCandidates,
      poiCfg,
      window.innerWidth,
      window.innerHeight,
      6,
    );
    poiHudOverlay.setVisible(true);
    poiHudOverlay.update(projected);
  };

  const updateHudState = (state: CycleMotionState, hudDt = 0): void => {
    const m = sampleEngineMetrics(state);
    const remoteLabels =
      playing && !isAnyModalOpen()
        ? remotePlayerManager.getProjectedLabels(camera, window.innerWidth, window.innerHeight)
        : [];
    const matchSnap = matchModeController.exportSnapshot();
    const { waypoint: objectiveWaypoint } = resolveActiveMatchObjective(matchSnap, state);
    const reactorLoad = upgradeStore.getReactorLoad(state.mode);
    hud.update({
      dt: hudDt,
      speed: state.speed,
      maxSpeed: state.maxSpeed,
      boosting: state.boosting,
      energy: energyPool.energy,
      maxEnergy: energyPool.maxEnergy,
      energyLockedOut: energyPool.isLockedOut,
      lockoutRemaining: energyPool.lockoutRemaining,
      energyDepleted: energyPool.isDepleted,
      energyRegenPaused: energyPool.isRegenPaused,
      activeFormId: controller.activeFormId,
      formSlots: buildFormSlotsHud(),
      integrity: state.integrity,
      maxIntegrity: state.maxIntegrity,
      quantaCollected: quantaSystem.collectedCount,
      quantaBalance: upgradeStore.getQuanta(state.mode),
      reactorStandby: reactorLoad.brownOut,
      reactorDrainPerSec: reactorLoad.drainPerSec,
      reassembly: state.reassembling
        ? {
            active: true,
            progress: state.reassemblyProgress ?? 0,
            remainingSec: state.reassemblyRemainingSec ?? 0,
            baseName: state.reassemblyBaseName ?? 'BASE',
          }
        : null,
      factionStandings: factionSystem.getAllStandings(),
      targeting: latestTargetingHud,
      syncCandidate: playing && !isAnyModalOpen() && !state.reassembling ? latestSyncCandidate : null,
      signalHud: factionSignalSystem.getHudSnapshot(state.position),
      multiplayerRoom: getActiveRoomPillState(),
      remotePilotLabels: remoteLabels,
      mode: state.mode,
      isFirstPerson: cameraRig.isFirstPerson,
      muted: audio.isMuted,
      reticleNdcX: cameraRig.reticleNdc.x,
      reticleNdcY: cameraRig.reticleNdc.y,
      biomeLabel: m.biomeInfo.displayName,
      telemetry: {
        fps: smoothFps,
        frameTimeMs: smoothFrameMs,
        drawCalls: m.drawCalls,
        triangles: m.triangles,
        activeSectors: m.activeSectors,
        registeredShaders: m.registeredShaders,
        compileStats: m.compileStats,
        playerX: state.position.x,
        playerY: state.position.y,
        playerZ: state.position.z,
        speed: state.speed,
        energy: energyPool.energy,
        maxEnergy: energyPool.maxEnergy,
        lockoutRemaining: energyPool.lockoutRemaining,
        surfaceType: state.surfaceType,
        biomeId: m.biomeInfo.id,
        activeFormId: controller.activeFormId,
        destroyedStructures: m.dStats.destroyedStructures,
        activeShards: m.dStats.activeShards,
        activeFallingBodies: m.dStats.activeFallingBodies,
        clearedParcels: m.dStats.clearedParcels,
        actorsHarvesters: m.aStats.harvesters,
        actorsBuilders: m.aStats.builders,
        actorsEnforcers: m.aStats.enforcers,
        liveRelayGates: m.aStats.liveRelayGates,
        activeDispatches: m.aStats.activeDispatches,
        quantaCollected: quantaSystem.collectedCount,
        builtStructures: m.aStats.builtStructures,
        integrity: state.integrity,
        maxIntegrity: state.maxIntegrity,
        remotePilots: remotePlayerManager.getActiveCount(),
        netStatus: netSession.getStatus(),
      },
    });
    const dockVisible =
      playing && !controller.isGameOver && !isAnyModalOpen() && !state.reassembling;
    const upgSnap = upgradeStore.getModeSnapshot(state.mode);
    let activeCoreCount = 0;
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      if (upgSnap.coreTiers[id] > 0) activeCoreCount += 1;
    }
    boostDock.update({
      visible: dockVisible,
      activeFormId: controller.activeFormId,
      mode: state.mode,
      boosting: state.boosting,
      energyAvailable: energyPool.energy >= 4,
      quanta: upgSnap.quanta,
      drainPerSec: reactorLoad.drainPerSec,
      heatLevel: reactorLoad.heatLevel,
      brownOut: reactorLoad.brownOut,
      activeCoreCount,
      totalCoreTiers: reactorLoad.activeCoreTiers,
      activeOverclocks: upgSnap.overclocks,
    });
    matchHud.update({
      visible: dockVisible,
      telemetryOpen: hud.isTelemetryVisible,
      snapshot: matchSnap,
      localPilotId: getLocalPilotId(),
      dt: hudDt,
      pledgedFactionId,
      activeWingmen: getActiveLocalWingmen(),
      playerPos: state.position,
      objectiveWaypoint,
      camera,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    });
    updatePoiHudMarkers(state);
    renderTacticalMaps(state);
  };

  const stripAutoSuffix = (name: string): string =>
    name.replace(/\s*\[auto\]$/i, '').trim();

  const defaultRunNameForMode = (mode: GameMode): string =>
    mode === 'rogue' ? 'IRONMAN RUN' : 'ORIGAMI RUN';

  const autosaveIntervalForMode = (mode: GameMode): number =>
    mode === 'rogue' ? ROGUE_AUTOSAVE_INTERVAL_SEC : NORMAL_AUTOSAVE_INTERVAL_SEC;

  const buildSaveModalState = (initialTab?: SaveableGameMode): SaveLoadModalState => {
    const inActiveRun = playing && !controller.isGameOver;
    const isSaveableMode = controller.mode === 'normal' || controller.mode === 'rogue';
    return {
      inActiveRun,
      activeMode: controller.mode,
      activeRunName,
      canSaveCurrentRun: inActiveRun && controller.integrity > 0 && isSaveableMode,
      lastAutosaveMs,
      nextAutosaveSec: inActiveRun && isSaveableMode ? autosaveCountdownSec : null,
      normalSlots: saveSlotStore.listSlots('normal'),
      rogueSlot: saveSlotStore.getRogueSaveSummary(),
      initialTab,
    };
  };
  buildSaveModalStateRef = buildSaveModalState;

  const syncSaveUiState = (): void => {
    const normalSlots = saveSlotStore.listSlots('normal');
    const rogueSlot = saveSlotStore.getRogueSaveSummary();
    const totalCount = normalSlots.length + (rogueSlot ? 1 : 0);
    hud.setSaveSlotsSummary(normalSlots[0] ?? null, rogueSlot, totalCount);
    if (saveLoadModal.isOpen()) {
      saveLoadModal.updateState(buildSaveModalState());
    }
  };
  syncSaveUiStateRef = syncSaveUiState;

  const buildCurrentSavePayload = (): SaveSnapshotPayload => {
    worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
      formUnlockStore.isSiteClaimed(siteId, controller.mode),
    );
    const st = controller.getState();
    const biomeInfo = sectorManager.getBiomeInfoAt(st.position.x, st.position.z);
    const upg = upgradeStore.exportModeState(controller.mode);
    const forms = formUnlockStore.exportModeState(controller.mode);
    const rawStandings = factionSystem.exportStandingsMap();
    return {
      biomeLabel: biomeInfo.displayName,
      player: {
        position: [st.position.x, st.position.y, st.position.z],
        yaw: st.yaw,
        activeFormId: controller.activeFormId,
        integrity: controller.integrity,
        energy: energyPool.energy,
      },
      progression: {
        quanta: upg.quanta,
        totalQuantaEarned: upg.totalQuantaEarned,
        coreTiers: upg.coreTiers,
        overclocks: upg.overclocks,
        unlockedForms: forms.unlockedForms,
        claimedSites: forms.claimedSites,
      },
      factionStandings: {
        architects: rawStandings['architects'] ?? 0,
        reclaimers: rawStandings['reclaimers'] ?? 0,
        weavers: rawStandings['weavers'] ?? 0,
        archivists: rawStandings['archivists'] ?? 0,
      },
      world: {
        worldSeed: activeWorldSeed,
        deltaLog: serializeDeltaLog(deltaLog, Array.from(silencedRelayGateIds)),
        exploredSectors: worldMapStore.exportExploredKeys(),
      },
      telemetry: controller.exportTelemetry(),
    };
  };

  const performAutosave = (reason: 'periodic' | 'milestone' | 'exit'): SaveWriteResult => {
    if (!playing || controller.isGameOver || controller.integrity <= 0) {
      return { ok: false, error: 'invalid_input' };
    }
    if (matchModeController.getMode() !== 'free_roam' || netSession.isInRoom()) {
      return { ok: false, error: 'invalid_input' };
    }
    const mode = controller.mode;
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    if (mode === 'rogue' && reason === 'exit' && !rogueDirtySinceManualSave && saveSlotStore.hasRogueSave()) {
      return { ok: true, slot: saveSlotStore.getRogueSaveSummary() ?? undefined };
    }

    const res = saveSlotStore.saveAutosave(mode, buildCurrentSavePayload(), activeRunName);
    if (res.ok) {
      lastAutosaveMs = res.slot?.savedAtMs ?? Date.now();
      autosaveCountdownSec = autosaveIntervalForMode(mode);
      if (reason !== 'exit') {
        hud.flashAutosavePulse(
          mode === 'rogue' ? 'IRONMAN AUTOSAVED' : 'AUTOSAVED',
          mode === 'rogue' ? 'amber' : 'cyan',
        );
      }
      syncSaveUiState();
    }
    return res;
  };
  performAutosaveRef = performAutosave;

  const saveCurrentRunManual = (rawName: string, overwriteSlotId?: string): SaveWriteResult => {
    if (!playing || controller.isGameOver || controller.integrity <= 0) {
      return { ok: false, error: 'invalid_input' };
    }
    const mode = controller.mode;
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    const res = saveSlotStore.saveManual(mode, rawName, buildCurrentSavePayload(), overwriteSlotId);
    if (res.ok && res.slot) {
      activeRunName = stripAutoSuffix(res.slot.name) || defaultRunNameForMode(mode);
      autosaveCountdownSec = autosaveIntervalForMode(mode);
      if (mode === 'rogue') {
        rogueDirtySinceManualSave = false;
      }
      syncSaveUiState();
    }
    return res;
  };
  saveCurrentRunManualRef = saveCurrentRunManual;

  const syncAdaptiveMusic = (dt: number, posX: number, posZ: number): void => {
    const curSec = sectorManager.getSector(worldToSectorCoord(posX), worldToSectorCoord(posZ));
    const inCombat = playing && !controller.isGameOver && elapsedSec - lastCombatEventAt < 8.0;
    audio.updateMusic(dt, {
      onTitleScreen: !playing,
      biomeId: lastDominantBiomeId || curSec?.biomeId || 'origamiReach',
      zoneKind: curSec?.zoneKind,
      matchMode: matchModeController.getMode(),
      inCombat,
    });
    settingsModal.setActiveTrackLabel(audio.getActiveMusicTrackMeta().label);
  };

  const sampleTitleGroundY = (x: number, z: number, referenceY?: number): number =>
    sectorManager.sampleSurface(x, z, referenceY).height;

  const applyTitleCameraFrame = (
    dt: number,
    options?: { warmupFocus?: boolean },
  ) => {
    let frame =
      dt > 0
        ? titleCameraDirector.update(dt, sampleTitleGroundY)
        : titleCameraDirector.evaluateCurrent(sampleTitleGroundY);
    if (options?.warmupFocus) {
      sectorManager.warmupAround(frame.focusAnchor.x, frame.focusAnchor.z, 2);
      frame = titleCameraDirector.evaluateCurrent(sampleTitleGroundY);
    } else {
      sectorManager.update(dt, elapsedSec, frame.focusAnchor);
    }
    titleCameraDirector.applyToCamera(camera, frame);
    hud.setTitleCameraFeed(frame.shot.code, frame.shot.caption, frame.cutFade);
    return frame;
  };

  onTitleNextVistaRef = () => {
    if (playing) return;
    titleCameraDirector.nextShot();
    const frame = applyTitleCameraFrame(0, { warmupFocus: true });
    const frameAtmo = sectorManager.getBlendedAtmosphere(frame.focusAnchor.x, frame.focusAnchor.z);
    dataStreamSystem.update(0.04, elapsedSec, frame.focusAnchor, frameAtmo.auroraColor);
    syncBiomeAndBackdrop(controller.getState(), frame.focusAnchor);
  };

  const returnToTitleScreen = (opts?: { skipAutosave?: boolean }): void => {
    if (playing && !controller.isGameOver && !opts?.skipAutosave) {
      performAutosave('exit');
    }
    if (netSession.isInRoom() || demoRoomPillState !== null) {
      demoRoomPillState = null;
      remotePlayerManager.clearAll();
      void netSession.leaveRoom().then(() => syncMultiplayerModalRef?.());
    }
    closeOtherModals();
    resetInputs();
    debugForcedSpeed = null;
    lastCombatEventAt = -999;
    playing = false;
    audio.updateBeamCutterAudio(false, false, 0, 0);
    audio.setGameplaySfxMuted(true);
    minimap.setVisible(false);
    boostDock.setVisible(false);
    matchHud.dismissBriefing();
    celebrationBanner.clear();
    celebrationFx.reset();
    hud.clearFormSlotHighlights();
    settingsModal.setInActiveRun(false);
    onboardingGuide.setVisible(false);
    hud.showBootOverlay();
    syncSaveUiState();
    titleCameraDirector.reset();
    const st = controller.getState();
    const titleFrame = applyTitleCameraFrame(0, { warmupFocus: true });
    syncBiomeAndBackdrop(st, titleFrame.focusAnchor);
    syncAdaptiveMusic(0, titleFrame.focusAnchor.x, titleFrame.focusAnchor.z);
    updateHudState(st);
  };
  returnToTitleScreenRef = returnToTitleScreen;

  const recoverUnclaimedBlueprintCores = (activeMode: GameMode): void => {
    if (activeMode !== 'normal' && activeMode !== 'rogue') return;
    for (const vault of sectorManager.getBlueprintVaultsInActiveSectors()) {
      if (vault.live || recoveredVaultCoreIds.has(vault.vaultId)) continue;
      if (!deltaLog.isNodeDestroyed(vault.sx, vault.sz, vault.vaultId)) continue;
      if (formUnlockStore.isUnlocked(vault.formId, activeMode)) continue;
      if (formUnlockStore.isSiteClaimed(vault.vaultId, activeMode)) continue;
      recoveredVaultCoreIds.add(vault.vaultId);
      quantaSystem.spawnBlueprintCore(
        new THREE.Vector3(vault.position[0], vault.position[1] + 2.0, vault.position[2]),
        vault.formId,
        vault.vaultId,
        sectorManager,
      );
    }
  };

  const applyWorldAndRunState = (
    mode: GameMode,
    snapshot: GameSaveSnapshot | null,
    options?: { preserveNetSession?: boolean; seed?: number },
  ): void => {
    audio.unlock();
    audio.updateBeamCutterAudio(false, false, 0, 0);
    debugForcedSpeed = null;
    elapsedPlaySec = snapshot ? snapshot.telemetry.elapsedSeconds : 0;
    cameraZoomChanged = false;
    latestSyncCandidate = null;
    prevFiringBeam = false;
    lastBeamHitConfirmAt = -999;
    wakeZapAccum = 0;
    prismSplitCooldown = 0;
    repulsorNovaCooldown = 0;
    prevJumpHeld = false;
    reassemblyScanTimer = 0;
    lastCombatEventAt = -999;
    resetInputs();
    settingsModal.setGameMode(mode);
    closeOtherModals();

    const targetSeed = snapshot
      ? snapshot.world.worldSeed > 0
        ? snapshot.world.worldSeed
        : DEFAULT_WORLD_SEED
      : options?.seed !== undefined && Number.isFinite(options.seed)
        ? Math.trunc(options.seed)
        : DEFAULT_WORLD_SEED;

    const hadWorldMutations =
      deltaLog.listMutatedSectors().length > 0 ||
      deltaLog.grandPlanStage.size > 0 ||
      deltaLog.graftedAdditions.size > 0 ||
      silencedRelayGateIds.size > 0;

    destruction.reset();
    const seedChanged = setActiveWorldSeed(targetSeed);

    if (!options?.preserveNetSession && !netSession.isInRoom()) {
      demoRoomPillState = null;
      remotePlayerManager.clearAll();
      desiredAiPilotCount = 2;
      currentMatchConfig = {
        mode: 'free_roam',
        laps: 2,
        pvpSparring: false,
        aiPilotCount: desiredAiPilotCount,
        seed: activeWorldSeed,
      };
      matchModeController.startMode(currentMatchConfig, buildMatchStartContext());
    }

    vaultAlarmCount.clear();
    recoveredVaultCoreIds.clear();
    cachedAiStructures = [];
    cachedAiStructuresAt = -999;
    factionWarPilotHp.clear();
    deltaLog.clear();
    silencedRelayGateIds.clear();
    worldMapStore.clear();

    if (snapshot) {
      upgradeStore.restoreModeState(mode, snapshot.progression);
      formUnlockStore.restoreModeState(
        mode,
        snapshot.progression.unlockedForms,
        snapshot.progression.claimedSites,
      );
      applySerializedDeltaLog(deltaLog, snapshot.world.deltaLog, { clearFirst: true });
      for (const gateId of snapshot.world.deltaLog.relayGatesSilenced ?? []) {
        silencedRelayGateIds.add(gateId);
      }
      worldMapStore.restoreExploredKeys(snapshot.world.exploredSectors, activeWorldSeed);
    }

    const targetPos = snapshot
      ? new THREE.Vector3(
          snapshot.player.position[0],
          snapshot.player.position[1],
          snapshot.player.position[2],
        )
      : spawnPos;
    const targetYaw = snapshot ? snapshot.player.yaw : spawnYaw;

    const snapshotHasMutations =
      snapshot !== null &&
      (snapshot.world.deltaLog.sectors.length > 0 ||
        snapshot.world.deltaLog.grandPlans.length > 0 ||
        (snapshot.world.deltaLog.relayGatesSilenced?.length ?? 0) > 0);

    // Cleanly unload and rebuild active sectors 1:1 from deltaLog whenever outgoing or incoming world has mutations (0 shader compiles)
    if (!seedChanged && (hadWorldMutations || snapshotHasMutations)) {
      sectorManager.unloadAll();
    }
    sectorManager.warmupAround(targetPos.x, targetPos.z, 2);
    sectorManager.syncRelicShrineClaimStates((siteId) =>
      formUnlockStore.isSiteClaimed(siteId, mode),
    );
    worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
      formUnlockStore.isSiteClaimed(siteId, mode),
    );

    const spawnSurface = sectorManager.sampleSurface(targetPos.x, targetPos.z, targetPos.y);
    controller.setMode(mode);
    syncUpgradeModifiers({ silent: true });
    controller.resetRun(targetPos, targetYaw);
    if (snapshot && snapshot.player.activeFormId !== 'cycle') {
      controller.tryMorph(snapshot.player.activeFormId, combatWorldQuery, { free: true });
    }
    controller.teleport(targetPos, targetYaw, spawnSurface);
    if (snapshot) {
      controller.setIntegrity(snapshot.player.integrity);
      energyPool.setEnergy(snapshot.player.energy);
      controller.restoreTelemetry(snapshot.telemetry);
    }

    for (const vis of formVisuals.values()) {
      vis.group.scale.setScalar(1);
      vis.resetTrail();
    }
    syncVisibleFormVisual(controller.activeFormId);
    boltSystem.reset();
    beamCutterSystem.reset();
    seismicCannonSystem.reset();
    morphEffect.reset();
    elasticSlingshotFx.reset(pipeline.circuitAbyssMaterial);
    syncRingFx.reset();
    courierPacketFx.reset();
    celebrationFx.reset();
    celebrationBanner.clear();
    hud.clearFormSlotHighlights();
    dataStreamSystem.reset(false);
    actorSystem.reset(true);
    quantaSystem.reset();
    if (snapshot) {
      recoverUnclaimedBlueprintCores(mode);
    }
    factionSystem.reset();
    if (snapshot) {
      factionSystem.restoreStandings(snapshot.factionStandings);
    }
    factionSignalSystem.reset(worldMapStore);
    syncInteractionState.reset();
    worldMapStore.setPingHighlight(null);
    targetingSystem.clearLock();
    cameraRig.reset();

    if (!options?.preserveNetSession && !netSession.isInRoom()) {
      aiPilotSystem.setPilotCount(
        desiredAiPilotCount,
        { x: targetPos.x, z: targetPos.z - 28 },
        activeWorldSeed,
      );
      syncAiSlotsToRemoteManager();
    }

    activeRunName = snapshot
      ? stripAutoSuffix(snapshot.name) || defaultRunNameForMode(mode)
      : defaultRunNameForMode(mode);
    autosaveCountdownSec = autosaveIntervalForMode(mode);
    rogueDirtySinceManualSave = false;

    hud.hideModeSelect();
    hud.hideGameOver();
    playing = true;
    audio.setGameplaySfxMuted(false);
    audio.playSfx('ui_chime', { volume: 0.72 });
    minimap.setVisible(settingsStore.get().showMinimap);
    settingsModal.setInActiveRun(true);
    syncUpgradeModifiers({ silent: true });
    syncUpgradeModal();
    syncSaveUiState();

    const state = controller.getState();
    const activeVis = getActiveFormVisual();
    activeVis.update(0, state, elapsedSec);
    cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
    matchModeVisuals.update(0, elapsedSec, matchModeController.exportSnapshot(), getLocalPilotId());
    syncBiomeAndBackdrop(state);
    syncAdaptiveMusic(0, state.position.x, state.position.z);
    updateHudState(state);
  };

  const loadSaveSlot = (slotId: string): boolean => {
    const summary = saveSlotStore.getSlotSummary(slotId);
    if (!summary) return false;
    if (playing && controller.mode === 'rogue' && summary.mode !== 'rogue') {
      performAutosave('exit');
    }
    const snapshot = saveSlotStore.loadSlot(slotId);
    if (!snapshot) return false;
    applyWorldAndRunState(snapshot.mode, snapshot);
    if (snapshot.mode === 'rogue') {
      hud.notifyWorldEvent(`IRONMAN RESUMED · "${snapshot.name}" · SAVE CONSUMED ON LOAD`, '#ffbe2e');
    } else {
      hud.notifyWorldEvent(`ARCHIVE LOADED · "${snapshot.name}"`, '#2cf6ff');
    }
    return true;
  };
  loadSaveSlotRef = loadSaveSlot;

  const startMode = (
    mode: GameMode,
    options?: {
      preserveNetSession?: boolean;
      fresh?: boolean;
      freshRogue?: boolean;
      seed?: number;
      rollSeed?: boolean;
    },
  ): void => {
    const forceFresh = Boolean(options?.fresh || options?.freshRogue);
    if (playing && !forceFresh && controller.mode !== mode) {
      performAutosave('exit');
    }

    if (!forceFresh && !options?.preserveNetSession) {
      if (mode === 'normal') {
        const latestNormal = saveSlotStore.getLatestSlot('normal');
        if (latestNormal) {
          loadSaveSlot(latestNormal.id);
          return;
        }
      } else if (mode === 'rogue') {
        const rogueSummary = saveSlotStore.getRogueSaveSummary();
        if (rogueSummary) {
          loadSaveSlot(rogueSummary.id);
          return;
        }
      }
    }

    if (mode === 'rogue') {
      saveSlotStore.wipeRogueSave();
      upgradeStore.wipeRogueRun();
      upgradeStore.resetRogueRuntime();
      formUnlockStore.resetRogueRun();
    } else if (mode === 'normal' && forceFresh) {
      upgradeStore.resetNormalProgress();
      formUnlockStore.resetNormalProgress();
    }

    const desiredSeed =
      options?.seed !== undefined && Number.isFinite(options.seed)
        ? Math.trunc(options.seed)
        : options?.rollSeed && (mode === 'normal' || mode === 'rogue')
          ? rollRandomWorldSeed()
          : DEFAULT_WORLD_SEED;

    applyWorldAndRunState(mode, null, {
      preserveNetSession: options?.preserveNetSession,
      seed: desiredSeed,
    });
  };

  // 6. Boot pre-warm sequence: load 5x5 spawn vista & compile all 4 canonical shaders upfront
  sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
  const initialSurface = sectorManager.sampleSurface(spawnPos.x, spawnPos.z);
  controller.teleport(spawnPos, spawnYaw, initialSurface);

  const bootState = controller.getState();
  const bootVis = getActiveFormVisual();
  bootVis.update(0, bootState, 0);
  const bootTitleFrame = applyTitleCameraFrame(0);
  const bootAtmo = sectorManager.getBlendedAtmosphere(
    bootTitleFrame.focusAnchor.x,
    bootTitleFrame.focusAnchor.z,
  );
  dataStreamSystem.update(0.05, 0, bootTitleFrame.focusAnchor, bootAtmo.auroraColor);
  syncBiomeAndBackdrop(bootState, bootTitleFrame.focusAnchor);

  pipeline.prewarm();
  audio.preload();
  audio.setGameplaySfxMuted(true);
  minimap.setVisible(false);
  bootReady = true;

  const prewarmStats = pipeline.getCompileStats();
  hud.setBootStatus(
    true,
    `GRID READY · ${pipeline.registry.count} SHADERS PRE-WARMED (${prewarmStats.prewarmTotalMs.toFixed(1)} MS) · ${sectorManager.getActiveSectorCount()} SECTORS`,
  );
  syncSaveUiState();
  updateHudState(bootState);

  window.addEventListener('pagehide', () => {
    performAutosave('exit');
  });
  window.addEventListener('beforeunload', () => {
    performAutosave('exit');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      performAutosave('exit');
    }
  });

  // Lazy Multiplayer Auto-Join: ONLY open a WebSocket on boot when `?room=XXXXXX` is explicitly present
  const initialRoomCode = parseRoomCodeFromSearch(window.location.search);
  if (initialRoomCode) {
    void netSession.joinRoom(initialRoomCode).then((joined) => {
      if (!joined) {
        const reason = netSession.getLastError() ?? 'UNREACHABLE';
        hud.notifyWorldEvent(
          `COULD NOT JOIN ROOM ${initialRoomCode} (${reason}) · SOLO GRID ACTIVE`,
          '#ff942e',
        );
      }
      syncMultiplayerModalRef?.();
    });
  }

  // 7. Keyboard & Mouse input listeners
  const setKeyInput = (code: string, pressed: boolean): boolean => {
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = pressed;
        return true;
      case 'KeyS':
      case 'ArrowDown':
        input.backward = pressed;
        return true;
      case 'KeyA':
      case 'ArrowLeft':
        input.left = pressed;
        return true;
      case 'KeyD':
      case 'ArrowRight':
        input.right = pressed;
        return true;
      case 'ShiftLeft':
      case 'ShiftRight':
        input.boost = pressed;
        return true;
      case 'Space':
        input.jump = pressed;
        return true;
      case 'KeyC':
      case 'ControlLeft':
      case 'ControlRight':
        input.descend = pressed;
        return true;
      case 'KeyF':
        input.fire = pressed;
        return true;
      default:
        return false;
    }
  };

  const DIGIT_TO_FORM: Record<string, PlayerFormId> = {
    Digit1: 'cycle',
    Digit2: 'hover_prism',
    Digit3: 'delta_wing',
    Digit4: 'siege_monolith',
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) {
        resetInputs();
        if (saveLoadModal.isOpen()) {
          saveLoadModal.close();
        } else if (upgradeModal.isOpen) {
          upgradeModal.close();
        } else if (multiplayerModal.isOpen) {
          multiplayerModal.close();
        } else if (worldMapModal.isOpen) {
          worldMapModal.close();
        } else if (fieldGuideModal.isOpen) {
          fieldGuideModal.close();
        } else if (signalModal.isOpen) {
          signalModal.close();
        } else if (changelogModal.isOpen) {
          changelogModal.close();
        } else {
          settingsModal.toggle();
        }
      }
      return;
    }
    if (isEditableTextTarget(e.target)) {
      return;
    }
    if (e.code === 'KeyK') {
      e.preventDefault();
      if (!e.repeat) {
        openSaveLoadModal();
      }
      return;
    }
    if (e.code === 'KeyB') {
      e.preventDefault();
      if (!e.repeat) {
        openUpgradeModal();
      }
      return;
    }
    if (e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) {
        openMultiplayerModal();
      }
      return;
    }
    if (e.code === 'KeyM') {
      e.preventDefault();
      if (!e.repeat) {
        openWorldMap();
      }
      return;
    }
    if (e.code === 'KeyH') {
      e.preventDefault();
      if (!e.repeat) {
        openFieldGuide();
      }
      return;
    }
    if (e.code === 'KeyJ') {
      e.preventDefault();
      if (!e.repeat) {
        openSignalModal();
      }
      return;
    }
    if (e.code === 'F3') {
      e.preventDefault();
      settingsStore.update({ showTelemetry: !settingsStore.get().showTelemetry });
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat && playing && !isAnyModalOpen()) {
        const picked = targetingSystem.cycleTabLock(
          camera,
          controller.getState().position,
          getAllTargetableEntities(),
        );
        if (picked) {
          audio.playSfx('ui_chime', { volume: 0.45, playbackRate: 1.38 });
        }
      }
      return;
    }
    if (isAnyModalOpen() || e.repeat) return;

    if (e.code === 'KeyE' && playing) {
      e.preventDefault();
      audio.unlock();
      tryExecuteSync();
      return;
    }

    if (e.code === 'KeyZ' && playing) {
      e.preventDefault();
      audio.unlock();
      const slot0 = getActiveFormOverclockSlots(controller.activeFormId)[0];
      if (slot0) toggleDockOverclock(slot0.id);
      return;
    }
    if (e.code === 'KeyX' && playing) {
      e.preventDefault();
      audio.unlock();
      const slot1 = getActiveFormOverclockSlots(controller.activeFormId)[1];
      if (slot1) toggleDockOverclock(slot1.id);
      return;
    }
    if (e.code === 'KeyV' && playing) {
      e.preventDefault();
      audio.unlock();
      toggleDockCoreBoost();
      return;
    }

    const morphTarget = DIGIT_TO_FORM[e.code];
    if (morphTarget && playing) {
      audio.unlock();
      requestFormMorph(morphTarget);
      return;
    }

    if (e.code === 'KeyQ' && playing) {
      targetingSystem.clearLock();
      return;
    }
    if (e.code === 'KeyU') {
      audio.toggleMute();
      return;
    }
    if (e.code === 'KeyR' && playing && controller.mode !== 'rogue') {
      if (controller.recompileToSafeAnchor()) {
        debugForcedSpeed = null;
        getActiveFormVisual().resetTrail();
        beamCutterSystem.reset();
        cameraRig.reset();
        hud.triggerRespawnFlash();
        audio.playSfx('ui_chime', { volume: 0.7 });
      }
      return;
    }

    if (setKeyInput(e.code, true)) {
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        e.preventDefault();
      }
      debugForcedSpeed = null;
      if (playing) {
        audio.unlock();
        if (e.code === 'KeyF') {
          tryFireActiveWeapon();
        }
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    setKeyInput(e.code, false);
  });

  window.addEventListener('blur', () => {
    resetInputs();
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (isAnyModalOpen()) return;
      e.preventDefault();
      cameraRig.onWheel(e.deltaY);
      cameraZoomChanged = true;
    },
    { passive: false },
  );

  // Global capture-phase suppression of browser context menus, middle-click autoscroll, and
  // right/middle-click focus rings across canvas, HUD buttons, and overlays (preserving text inputs).
  installGlobalMouseCapture(window);

  canvas.addEventListener('mousedown', (e) => {
    if (!playing || isAnyModalOpen()) return;
    if (e.button !== 0) return;
    audio.unlock();
    mouseFireHeld = true;
    tryFireActiveWeapon();
  });

  window.addEventListener('mousedown', (e) => {
    if (!playing || isAnyModalOpen() || isEditableTextTarget(e.target)) return;
    if (e.button === 1) {
      // Middle Mouse Button: pure free camera look / orbit (works across canvas & HUD)
      e.preventDefault();
      audio.unlock();
      middleDragging = true;
    } else if (e.button === 2) {
      // Right Mouse Button: direct vehicle mouse steering (+ flyer vertical pitch / climb)
      e.preventDefault();
      audio.unlock();
      rmbSteeringHeld = true;
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
      mouseFireHeld = false;
    } else if (e.button === 1) {
      middleDragging = false;
    } else if (e.button === 2) {
      rmbSteeringHeld = false;
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (isAnyModalOpen()) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      cameraRig.setPointerNdc(ndcX, ndcY);
    }

    const pointerLocked = document.pointerLockElement === canvas;
    if (pointerLocked || middleDragging) {
      cameraRig.onMouseMove(e.movementX, e.movementY, true);
    } else if (rmbSteeringHeld && playing) {
      debugForcedSpeed = null;
      pendingSteerYawDelta -= e.movementX * MOUSE_STEER_YAW_SENS;
      if (controller.activeFormId === 'delta_wing' || controller.activeFormId === 'hover_prism') {
        const ySign = settingsStore.get().invertLookY ? 1 : -1;
        pendingSteerPitchDelta += e.movementY * MOUSE_STEER_PITCH_SENS * ySign;
      } else {
        cameraRig.applyLookDelta(0, e.movementY);
      }
    }
  });

  window.addEventListener('resize', () => {
    pipeline.resize(window.innerWidth, window.innerHeight);
  });

  const setDebugModalOpen = (
    except:
      | 'settings'
      | 'changelog'
      | 'worldMap'
      | 'fieldGuide'
      | 'signals'
      | 'multiplayer'
      | 'upgrades'
      | 'saveLoad',
    open: boolean,
    modal: { open(): void; close(): void },
    beforeOpen?: () => void,
  ): void => {
    if (open) {
      closeOtherModals(except);
      beforeOpen?.();
      modal.open();
    } else {
      modal.close();
    }
    onboardingGuide.setVisible(!isAnyModalOpen());
    boostDock.setVisible(
      playing && !controller.isGameOver && !isAnyModalOpen() && !controller.isReassembling,
    );
    updatePoiHudMarkers(controller.getState());
  };

  // 8. Debug / Visual Verification Hook (window.__GLOW_DEBUG__)
  window.__GLOW_DEBUG__ = {
    startMode: (mode: GameMode, opts?: { fresh?: boolean; seed?: number; rollSeed?: boolean }) => {
      startMode(mode, opts);
    },
    returnToTitle: () => {
      returnToTitleScreen();
    },
    morphForm: (formId: PlayerFormId, free = true) => {
      const res = requestFormMorph(formId, { free });
      const state = controller.getState();
      const vis = getActiveFormVisual();
      vis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, vis, getActiveFormDef());
      updateHudState(state);
      return res;
    },
    teleportTo: (x: number, z: number, yaw?: number, referenceY?: number) => {
      debugForcedSpeed = null;
      resetInputs();
      sectorManager.warmupAround(x, z, 2);
      const { pos, surface } = resolveSafeSurfacePose(sectorManager, x, z, activeWorldSeed, referenceY);
      controller.teleport(pos, yaw ?? controller.yaw, surface);
      const activeVis = getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      seismicCannonSystem.reset();
      cameraRig.reset();

      const state = controller.getState();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      syncBiomeAndBackdrop(state);
      updateHudState(state);
    },
    setZoom: (level: number) => {
      cameraRig.setZoomImmediate(level);
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      skyDomeMesh.position.copy(camera.position);
      updateHudState(state);
    },
    setForwardSpeed: (speed: number) => {
      debugForcedSpeed = speed > 0 ? speed : null;
      controller.setForwardSpeed(speed);
    },
    fireBolt: () => tryFireActiveWeapon(),
    setTelemetryVisible: (visible: boolean) => {
      settingsStore.update({ showTelemetry: visible });
      updateHudState(controller.getState());
    },
    setSettingsOpen: (open: boolean) => setDebugModalOpen('settings', open, settingsModal),
    setChangelogOpen: (open: boolean) => setDebugModalOpen('changelog', open, changelogModal),
    setWorldMapOpen: (open: boolean) => {
      if (open) {
        closeOtherModals('worldMap');
        const pos = controller.getState().position;
        worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
          formUnlockStore.isSiteClaimed(siteId, controller.mode),
        );
        factionSignalSystem.syncToWorldMap(worldMapStore);
        worldMapModal.open(pos.x, pos.z);
        renderTacticalMaps(controller.getState());
      } else {
        worldMapModal.close();
      }
      onboardingGuide.setVisible(!isAnyModalOpen());
      updatePoiHudMarkers(controller.getState());
    },
    setFieldGuideOpen: (open: boolean) => setDebugModalOpen('fieldGuide', open, fieldGuideModal),
    openFieldGuideChapter: (id: FieldGuideChapterId) => {
      closeOtherModals('fieldGuide');
      fieldGuideModal.openChapter(id);
      onboardingGuide.setVisible(!isAnyModalOpen());
      boostDock.setVisible(false);
      updatePoiHudMarkers(controller.getState());
    },
    setSignalModalOpen: (open: boolean) =>
      setDebugModalOpen('signals', open, signalModal, () => refreshSignalsModalRef?.()),
    setMultiplayerModalOpen: (open: boolean) =>
      setDebugModalOpen('multiplayer', open, multiplayerModal, () => syncMultiplayerModalRef?.()),
    setUpgradeModalOpen: (open: boolean) =>
      setDebugModalOpen('upgrades', open, upgradeModal, () => syncUpgradeModal()),
    stageSubroutinesModalDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      if (controller.mode !== 'normal') {
        startMode('normal');
      } else {
        hud.hideModeSelect();
        hud.hideGameOver();
        playing = true;
      }

      // Ensure rich live reactor load with unlocked forms and powered Core Subroutines + Overclocks
      formUnlockStore.unlock('hover_prism', 'normal', 'relic_shrine', 'demo_shrine_prism');
      formUnlockStore.unlock('delta_wing', 'normal', 'blueprint_vault', 'demo_vault_delta');
      formUnlockStore.unlock('siege_monolith', 'normal', 'faction_gift', 'demo_gift_siege');
      upgradeStore.stripQuantaOnDeath('normal');
      upgradeStore.addQuanta(365, 'normal');
      upgradeStore.setCoreTier('flux_capacitor', 2, 'normal');
      upgradeStore.setCoreTier('prism_resonance', 3, 'normal');
      upgradeStore.setCoreTier('kinetic_overdrive', 2, 'normal');
      upgradeStore.setCoreTier('aegis_lattice', 1, 'normal');
      upgradeStore.setOverclock('cycle_twin_bolt', true, 'normal');
      upgradeStore.setOverclock('prism_refraction_split', true, 'normal');
      upgradeStore.setOverclock('delta_storm_salvo', true, 'normal');
      upgradeStore.setOverclock('siege_seismic_aftershock', false, 'normal');
      syncUpgradeModifiers({ silent: true });

      setDebugModalOpen('upgrades', true, upgradeModal, () => syncUpgradeModal());
      updateHudState(controller.getState());
      const load = upgradeStore.getReactorLoad('normal');
      return {
        upgradeModalOpen: upgradeModal.isOpen,
        quantaBalance: upgradeStore.getQuanta('normal'),
        drainPerSec: load.drainPerSec,
        loadMultiplier: load.loadMultiplier,
      };
    },
    stageMirrorResonanceAndQuantaDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      requestFormMorph('cycle', { free: true });
      upgradeStore.addQuanta(280, controller.mode);
      upgradeStore.setCoreTier('prism_resonance', 3, controller.mode);
      syncUpgradeModifiers({ silent: true });

      const mirrors = sectorManager.getMirrorMonolithsInActiveSectors();
      if (mirrors.length === 0) return null;
      const playerPos = controller.getState().position;
      mirrors.sort((a, b) => {
        const ca = a.node.bounds.getCenter(new THREE.Vector3());
        const cb = b.node.bounds.getCenter(new THREE.Vector3());
        return ca.distanceTo(playerPos) - cb.distanceTo(playerPos);
      });
      const chosen = mirrors[0]!;
      const center = chosen.node.bounds.getCenter(new THREE.Vector3());

      // Vantage 30m away looking cleanly across the Mirror Monolith & foreground crystal trio
      const vantageX = center.x + 21;
      const vantageZ = center.z + 22;
      const aimYaw = Math.atan2(-(center.x - vantageX), -(center.z - vantageZ));
      window.__GLOW_DEBUG__?.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.76);

      const st = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());

      // Spawn a crisp display of Tier 1 (Cyan), Tier 2 (Gold/Amber), and Tier 3 (Magenta-White) Quanta
      const fwd = new THREE.Vector3(-Math.sin(aimYaw), 0, -Math.cos(aimYaw));
      const right = new THREE.Vector3(Math.cos(aimYaw), 0, -Math.sin(aimYaw));
      const baseCrystalPos = st.position.clone().addScaledVector(fwd, 13);
      const t1Pos = baseCrystalPos.clone().addScaledVector(right, -5.2);
      const t2Pos = baseCrystalPos.clone().addScaledVector(right, 0.2);
      const t3Pos = baseCrystalPos.clone().addScaledVector(right, 5.6);
      t1Pos.y = sectorManager.sampleSurface(t1Pos.x, t1Pos.z).height + 1.6;
      t2Pos.y = sectorManager.sampleSurface(t2Pos.x, t2Pos.z).height + 2.0;
      t3Pos.y = sectorManager.sampleSurface(t3Pos.x, t3Pos.z).height + 2.6;
      quantaSystem.spawnShards(t1Pos, 3, 1.8, sectorManager, 1);
      quantaSystem.spawnShards(t2Pos, 2, 1.4, sectorManager, 2);
      quantaSystem.spawnShards(t3Pos, 2, 1.2, sectorManager, 3);

      // Fire Mirror Resonance AoE pulse directly off the Mirror Monolith face
      const pulsePoint = new THREE.Vector3(
        center.x + 0.4,
        Math.max(st.position.y + 4.2, chosen.node.bounds.min.y + 6.5),
        center.z + 0.4,
      );
      const pulse = triggerMirrorResonancePulse(pulsePoint, 'bolt');
      for (let i = 0; i < 10; i++) {
        syncRingFx.update(0.022, elapsedSec + i * 0.022);
        quantaSystem.update(0.022, elapsedSec + i * 0.022, new THREE.Vector3(9999, 0, 9999));
      }
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        mirrorId: chosen.node.id,
        mirrorPulseCount,
        pulseRadius: pulse.radius,
        pulseDamage: pulse.damage,
        quantaTiers: quantaSystem.getActiveTierCounts(),
      };
    },
    stageNormalBaseReassemblyDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      startMode('normal');
      requestFormMorph('cycle', { free: true });

      // Seed active Quanta + modules so Normal derezz visibly strips Quanta -> 0 & Standby
      upgradeStore.addQuanta(180, 'normal');
      upgradeStore.setCoreTier('flux_capacitor', 2, 'normal');
      upgradeStore.setCoreTier('prism_resonance', 2, 'normal');
      syncUpgradeModifiers({ silent: true });

      // Trigger real Normal-mode derezz -> full Quanta strip + 4.5s Base Reassembly
      controller.applyDamage(9999);
      // Advance 2.1s into the 4.5s Base Reassembly so the holographic progress bar & scan rings pop cleanly!
      for (let i = 0; i < 42; i++) {
        controller.update(0.05, mergedInput, combatWorldQuery);
      }
      const st = controller.getState();
      const progress = st.reassemblyProgress ?? 0;
      syncRingFx.triggerReassemblyScan(st.position, progress);
      for (let i = 0; i < 6; i++) {
        syncRingFx.update(0.025, elapsedSec + i * 0.025);
      }
      const activeVis = getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      const scale = 0.35 + 0.65 * Math.min(1, progress);
      activeVis.group.scale.setScalar(scale);
      const orbitYaw = st.yaw + 0.55;
      camera.position.set(
        st.position.x + Math.sin(orbitYaw) * 9.5,
        st.position.y + 4.0,
        st.position.z + Math.cos(orbitYaw) * 9.5,
      );
      camera.lookAt(st.position.x, st.position.y + 1.4, st.position.z);
      skyDomeMesh.position.copy(camera.position);
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        mode: controller.mode,
        quantaAfterDeath: upgradeStore.getQuanta('normal'),
        reassembling: controller.isReassembling,
        reassemblyProgress: progress,
        baseName: st.reassemblyBaseName ?? 'SPAWN HUB',
      };
    },
    setTargetingMode: (mode: TargetingMode) => {
      settingsStore.update({ targetingMode: mode });
      updateHudState(controller.getState());
    },
    setTouchControlsMode: (mode: TouchControlsMode) => {
      settingsStore.update({ touchControls: mode });
      touchControls.updateContext({
        activeFormId: controller.activeFormId,
        modalOpen: !playing || controller.isGameOver || isAnyModalOpen(),
        syncAvailable: Boolean(latestSyncCandidate),
        syncLabel: latestSyncCandidate?.label,
      });
      updateHudState(controller.getState());
    },
    cycleTargetLock: () => {
      const picked = targetingSystem.cycleTabLock(
        camera,
        controller.getState().position,
        getAllTargetableEntities(),
      );
      return picked ? picked.id : null;
    },
    getNearbyDestructible: (maxDist = 180, preferWithChildren = true) => {
      const target = sectorManager.getNearbyDestructible(
        controller.getState().position,
        maxDist,
        preferWithChildren,
      );
      if (!target) return null;
      return {
        id: target.id,
        kind: target.kind,
        position: { x: target.position.x, y: target.position.y, z: target.position.z },
        distance: target.distance,
        hasChildren: target.hasChildren,
      };
    },
    damageStructure: (id: string, damage: number, hitDir?: [number, number, number]) => {
      const playerPos = controller.getState().position;
      const found = sectorManager.findDestructibleById(id);
      const foundLm = found ? null : sectorManager.findLandmarkByNodeId(id);
      const targetPos = found
        ? found.part.mesh.position.clone()
        : foundLm
          ? foundLm.item.mesh.position.clone()
          : playerPos.clone().add(new THREE.Vector3(0, 6, -24));
      const dir = hitDir
        ? new THREE.Vector3(hitDir[0], hitDir[1], hitDir[2]).normalize()
        : targetPos.clone().sub(playerPos).normalize();
      return destruction.applyHit(id, targetPos, dir, damage);
    },
    getDestructionStats: () => destruction.getStats(),
    stageFactionDemo: () => {
      const state = controller.getState();
      const result = actorSystem.stageFactionDemo(state.position, state.yaw);
      updateHudState(state);
      return result;
    },
    stageRelayGateDispatchDemo: () => {
      const gates = sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
      const playerPos = controller.getState().position;
      gates.sort(
        (a, b) =>
          Math.hypot(a.position[0] - playerPos.x, a.position[2] - playerPos.z) -
          Math.hypot(b.position[0] - playerPos.x, b.position[2] - playerPos.z),
      );
      const targetGate = gates[0];
      if (!targetGate) return null;

      // Position player at a scenic grounded 46m vantage looking cleanly at the Relay Gate & its 65m sky beam
      const gx = targetGate.position[0];
      const gz = targetGate.position[2];
      const vantageX = gx + 28;
      const vantageZ = gz + 38;
      const aimYaw = Math.atan2(-(gx - vantageX), -(gz - vantageZ));
      window.__GLOW_DEBUG__?.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.78);

      const staged = actorSystem.stageRelayGateDispatchDemo(targetGate.gateId);
      if (!staged) return null;

      // Tab-lock onto the Relay Gate so its target bracket & HP bar appear crisply
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      const targets = actorSystem.getTargetableActors();
      targetingSystem.update(camera, state.position, boltSystem.speed, targets);
      for (let i = 0; i < targets.length; i++) {
        const locked = targetingSystem.cycleTabLock(camera, state.position, targets);
        if (locked?.id === staged.gateId) break;
      }
      latestTargetingHud = targetingSystem.update(camera, state.position, boltSystem.speed, targets);
      updateHudState(state);
      return {
        gateId: staged.gateId,
        factionId: staged.factionId,
        position: { x: staged.position[0], y: staged.position[1], z: staged.position[2] },
      };
    },
    stageMirrorRicochetDemo: () => {
      const mirrors = sectorManager.getMirrorMonolithsInActiveSectors();
      if (mirrors.length === 0) return null;
      const playerPos = controller.getState().position;
      mirrors.sort((a, b) => {
        const ca = a.node.bounds.getCenter(new THREE.Vector3());
        const cb = b.node.bounds.getCenter(new THREE.Vector3());
        return ca.distanceTo(playerPos) - cb.distanceTo(playerPos);
      });
      const chosen = mirrors[0]!;
      const center = chosen.node.bounds.getCenter(new THREE.Vector3());

      // Stand ~28m away at an oblique angle so the reflected bolt & prism sparks flash across the frame!
      const vantageX = center.x + 19;
      const vantageZ = center.z + 21;
      const aimYaw = Math.atan2(-(center.x - vantageX), -(center.z - vantageZ));
      window.__GLOW_DEBUG__?.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.76);
      settingsStore.update({ targetingMode: 'manual' });

      const state = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      activeVis.getMuzzleWorldPosition(tmpMuzzle);

      // Aim slightly off-center onto an angled 6-sided prism facet for a dramatic grazing ricochet
      const facetAim = new THREE.Vector3(
        center.x - 0.85,
        Math.max(tmpMuzzle.y + 1.8, chosen.node.bounds.min.y + 6.5),
        center.z + 0.55,
      );
      const aimDir = facetAim.clone().sub(tmpMuzzle).normalize();
      const fired = boltSystem.tryFire(tmpMuzzle, tmpMuzzle, aimDir, combatWorldQuery, {
        overrideAimPoint: facetAim,
      });

      // Step simulation forward briefly until the bolt bounces off the Mirror Monolith & prism sparks bloom
      for (let i = 0; i < 14; i++) {
        boltSystem.update(0.018, combatWorldQuery, camera.position);
      }
      updateHudState(state);

      return {
        mirrorId: chosen.node.id,
        mirrorPos: { x: center.x, y: center.y, z: center.z },
        fired,
      };
    },
    stageHoverPrismBeamDemo: () => {
      resetInputs();
      const mirrors = sectorManager.getMirrorMonolithsInActiveSectors();
      if (mirrors.length === 0) return null;
      const playerPos = controller.getState().position;
      mirrors.sort((a, b) => {
        const ca = a.node.bounds.getCenter(new THREE.Vector3());
        const cb = b.node.bounds.getCenter(new THREE.Vector3());
        return ca.distanceTo(playerPos) - cb.distanceTo(playerPos);
      });

      // Choose the best mirror + bearing with clear line-of-sight AND open air behind for 3P camera
      let chosen = mirrors[0]!;
      let chosenCenter = chosen.node.bounds.getCenter(new THREE.Vector3());
      let bestX = chosenCenter.x + 17;
      let bestZ = chosenCenter.z + 19;
      let bestScore = -Infinity;
      const probeOrigin = new THREE.Vector3();
      const probeDir = new THREE.Vector3();

      for (const candidate of mirrors.slice(0, 6)) {
        const c = candidate.node.bounds.getCenter(new THREE.Vector3());
        for (let b = 0; b < 8; b++) {
          const ang = b * (Math.PI * 0.25) + 0.35;
          const dist = 24;
          const vx = c.x + Math.cos(ang) * dist;
          const vz = c.z + Math.sin(ang) * dist;
          const surf = sectorManager.sampleSurface(vx, vz);
          if (surf.surfaceType === 'abyss') continue;
          const hoverY = surf.height + 4.4;
          probeOrigin.set(vx, hoverY, vz);
          // Check unobstructed sightline to mirror facet
          probeDir.set(c.x - vx, Math.max(hoverY + 0.4, candidate.node.bounds.min.y + 6.5) - hoverY, c.z - vz).normalize();
          const frontHit = sectorManager.raycast(probeOrigin, probeDir, dist + 8);
          if (!frontHit || frontHit.surfaceClass !== 'mirror' || frontHit.structureId !== candidate.node.id) continue;
          // Check clear air 15m behind for the 3P camera
          probeDir.set(Math.cos(ang), 0.16, Math.sin(ang)).normalize();
          const rearHit = sectorManager.raycast(probeOrigin, probeDir, 15);
          const rearClear = rearHit ? rearHit.distance : 15;
          const score = rearClear * 2 - Math.abs(surf.height - candidate.node.bounds.min.y) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            chosen = candidate;
            chosenCenter = c;
            bestX = vx;
            bestZ = vz;
          }
        }
      }

      const aimYaw = Math.atan2(-(chosenCenter.x - bestX), -(chosenCenter.z - bestZ));
      window.__GLOW_DEBUG__?.teleportTo(bestX, bestZ, aimYaw);
      settingsStore.update({ targetingMode: 'manual', showTelemetry: false });
      requestFormMorph('hover_prism', { free: true });
      const surf = sectorManager.sampleSurface(bestX, bestZ);
      controller.position.set(bestX, surf.height + 4.4, bestZ);
      controller.velocity.set(0, 0, 0);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.88);

      const state = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0.016, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      activeVis.getMuzzleWorldPosition(tmpMuzzle);

      const facetAim = new THREE.Vector3(
        chosenCenter.x - 0.65,
        Math.max(tmpMuzzle.y + 0.4, chosen.node.bounds.min.y + 6.5),
        chosenCenter.z + 0.45,
      );
      const aimDir = facetAim.clone().sub(tmpMuzzle).normalize();
      energyPool.reset();
      beamCutterSystem.update(
        0.016,
        true,
        tmpMuzzle,
        tmpMuzzle,
        aimDir,
        combatWorldQuery,
        camera.position,
        elapsedSec,
      );
      // Keep beam locked on mirror for deterministic screenshot frames
      input.fire = true;
      cameraRig.centerReticle();
      updateHudState(state);

      return {
        mirrorId: chosen.node.id,
        beamActive: beamCutterSystem.isActive,
        bounces: beamCutterSystem.lastBounceCount,
      };
    },
    stageDeltaWingFlightDemo: () => {
      resetInputs();
      sectorManager.warmupAround(0, 12, 2);
      settingsStore.update({
        targetingMode: 'homing',
        showTelemetry: false,
      });
      const surface = sectorManager.sampleSurface(0, 12);
      const flightPos = new THREE.Vector3(0, surface.height + 34, 12);
      requestFormMorph('delta_wing', { free: true });
      controller.teleport(flightPos, -0.24, surface);
      controller.position.copy(flightPos);
      controller.setForwardSpeed(64);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.84);

      // Step banked flight forward so twin wingtip light-ribbons sweep clearly across Origami peaks
      const bankInput: PlayerInputState = {
        forward: false,
        backward: false,
        left: true,
        right: false,
        boost: true,
        jump: false,
        descend: false,
        fire: false,
      };
      const activeVis = getActiveFormVisual();
      for (let i = 0; i < 16; i++) {
        const st = controller.update(0.02, bankInput, combatWorldQuery);
        activeVis.update(0.02, st, elapsedSec + i * 0.02);
        cameraRig.update(0.02, st, sectorManager, activeVis, getActiveFormDef());
      }

      const st = controller.getState();
      latestTargetingHud = targetingSystem.update(
        camera,
        st.position,
        boltSystem.speed,
        actorSystem.getTargetableActors(),
        { multiLockCount: 3 },
      );
      energyPool.reset();
      const salvoFired = tryFireShatterSalvo();
      for (let i = 0; i < 4; i++) {
        boltSystem.update(0.016, combatWorldQuery, camera.position);
      }
      updateHudState(st);

      return {
        altitude: controller.altitude,
        salvoFired,
        activeBolts: boltSystem.activeBoltCount,
      };
    },
    stageSiegeShockwaveDemo: () => {
      resetInputs();
      sectorManager.warmupAround(0, 0, 2);
      settingsStore.update({ showTelemetry: false });
      const mega = sectorManager
        .getMegastructuresInActiveSectors()
        .find((m) => m.sx === 0 && m.sz === 0);
      const targetPos = mega
        ? new THREE.Vector3(mega.center[0] + 10, mega.center[1], mega.center[2] + 10)
        : new THREE.Vector3(14, 0, 14);
      const vantageX = targetPos.x + 16;
      const vantageZ = targetPos.z + 18;
      const aimYaw = Math.atan2(-(targetPos.x - vantageX), -(targetPos.z - vantageZ));

      requestFormMorph('siege_monolith', { free: true });
      window.__GLOW_DEBUG__?.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.84);

      const st = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0.016, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      activeVis.getMuzzleWorldPosition(tmpMuzzle);

      const aimPoint = new THREE.Vector3(targetPos.x, st.position.y + 1.2, targetPos.z);
      const aimDir = aimPoint.clone().sub(tmpMuzzle).normalize();
      energyPool.reset();
      const fired = seismicCannonSystem.tryFire(tmpMuzzle, tmpMuzzle, aimDir, combatWorldQuery);
      // Step shell forward until detonation & expanding 16m Seismic Shockwave Ring
      for (let i = 0; i < 24; i++) {
        seismicCannonSystem.update(0.02, combatWorldQuery, elapsedSec + i * 0.02);
        destruction.update(0.02, sectorManager);
        if (seismicCannonSystem.activeShockwaveCount > 0 && i > 6) break;
      }
      updateHudState(st);

      return {
        fired,
        activeShockwaves: seismicCannonSystem.activeShockwaveCount,
        destroyedStructures: destruction.getStats().destroyedStructures,
      };
    },
    stageRelicAndVaultDemo: () => {
      resetInputs();
      settingsStore.update({ showTelemetry: false });
      // Ensure sector (0, 0) Relic Shrine is visible and unclaimed for close-up inspection
      sectorManager.warmupAround(0, 0, 2);
      const shrines = sectorManager.getRelicShrinesInActiveSectors();
      const shrine = shrines.find((s) => s.spec.sx === 0 && s.spec.sz === 0) ?? shrines[0] ?? null;
      const vaults = sectorManager.getBlueprintVaultsInActiveSectors();
      const vault = vaults.find((v) => v.live) ?? vaults[0] ?? null;
      if (!shrine && !vault) return null;

      if (shrine) {
        shrine.claimed = false;
        shrine.crystalMesh.visible = true;
        shrine.haloMesh.visible = true;
        const sx = shrine.spec.position[0];
        const sz = shrine.spec.position[2];
        const vx = sx + 13;
        const vz = sz + 15;
        const aimYaw = Math.atan2(-(sx - vx), -(sz - vz));
        requestFormMorph('cycle', { free: true });
        window.__GLOW_DEBUG__?.teleportTo(vx, vz, aimYaw);
        cameraRig.setZoomImmediate(0.74);
        const st = controller.getState();
        updateHudState(st);
        return {
          shrineId: shrine.spec.shrineId,
          vaultId: vault ? vault.vaultId : null,
          position: { x: sx, y: shrine.spec.position[1], z: sz },
        };
      }

      const vx = vault!.position[0] + 15;
      const vz = vault!.position[2] + 17;
      const aimYaw = Math.atan2(-(vault!.position[0] - vx), -(vault!.position[2] - vz));
      window.__GLOW_DEBUG__?.teleportTo(vx, vz, aimYaw);
      cameraRig.setZoomImmediate(0.76);
      updateHudState(controller.getState());
      return {
        shrineId: null,
        vaultId: vault!.vaultId,
        position: { x: vault!.position[0], y: vault!.position[1], z: vault!.position[2] },
      };
    },
    stageRiftUpdraftDemo: () => {
      resetInputs();
      debugForcedSpeed = null;
      settingsStore.update({ showTelemetry: false });

      const rift = findNearestRiftCell(activeWorldSeed);
      if (!rift) return null;
      const { x: riftX, z: riftZ } = rift;

      sectorManager.warmupAround(riftX, riftZ, 2);
      const anchors = sectorManager.getRiftRimAnchorsInActiveSectors();
      if (anchors.length === 0) return null;

      // Pick the anchor closest to the discovered rift cell and stand back 68m on solid ground looking at the 18-26m plumes
      anchors.sort(
        (a, b) =>
          Math.hypot(a.x - riftX, a.z - riftZ) - Math.hypot(b.x - riftX, b.z - riftZ),
      );
      const focus = anchors[0]!;
      let vantageX = focus.x + focus.nx * 68;
      let vantageZ = focus.z + focus.nz * 68;
      for (const dist of [72, 62, 84, 52]) {
        for (const angOff of [0, 0.35, -0.35, 0.7, -0.7]) {
          const ca = Math.cos(angOff);
          const sa = Math.sin(angOff);
          const ox = focus.nx * ca - focus.nz * sa;
          const oz = focus.nx * sa + focus.nz * ca;
          const tx = focus.x + ox * dist;
          const tz = focus.z + oz * dist;
          if (!isChasmAt(tx, tz, activeWorldSeed)) {
            const surf = sectorManager.sampleSurface(tx, tz);
            if (surf.surfaceType !== 'abyss') {
              vantageX = tx;
              vantageZ = tz;
              break;
            }
          }
        }
        if (!isChasmAt(vantageX, vantageZ, activeWorldSeed)) break;
      }

      const aimYaw = Math.atan2(-(focus.x - vantageX), -(focus.z - vantageZ));
      requestFormMorph('cycle', { free: true });
      window.__GLOW_DEBUG__?.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.84);
      const st = controller.getState();
      updateHudState(st);
      return {
        riftAnchorCount: anchors.length,
        vantageDist: Math.hypot(vantageX - focus.x, vantageZ - focus.z),
        target: { x: focus.x, y: focus.y, z: focus.z },
      };
    },
    stageAbyssTrampolineJetDemo: () => {
      resetInputs();
      debugForcedSpeed = null;
      settingsStore.update({ showTelemetry: false });

      const rift = findNearestRiftCell(activeWorldSeed);
      if (!rift) return null;
      const { x: riftX, z: riftZ } = rift;

      sectorManager.warmupAround(riftX, riftZ, 2);
      const rim = sectorManager.findNearestSolidRim(riftX, riftZ);
      const impactPos = new THREE.Vector3(riftX, ABYSS_Y + 0.5, riftZ);
      const dirX = rim ? (rim.x - riftX) / Math.max(1, rim.dist) : 0;
      const dirZ = rim ? (rim.z - riftZ) / Math.max(1, rim.dist) : -1;
      const launchVel = new THREE.Vector3(dirX * 22, 76, dirZ * 22);

      // Fire Stage 1 deformation dip + Stage 2 violent surge peak & Plasma Jet Column at peak bloom (t ~ 0.40s)
      elasticSlingshotFx.reset(pipeline.circuitAbyssMaterial);
      elasticSlingshotFx.triggerAbyssCharge(impactPos, pipeline.circuitAbyssMaterial);
      elasticSlingshotFx.triggerAbyssJet(impactPos, launchVel);
      for (let i = 0; i < 10; i++) {
        elasticSlingshotFx.update(0.04, elapsedSec + i * 0.04, pipeline.circuitAbyssMaterial);
      }

      // Position Cycle soaring directly above the chasm (strictly over abyss so bedrock rescue never triggers)
      // while the 3P camera orbits ~14m outside the narrow 3.8m Plasma Jet looking down at Cycle + Jet + deformed floor!
      requestFormMorph('cycle', { free: true });
      const aimYaw = Math.atan2(-dirX, -dirZ);
      const airPos = new THREE.Vector3(riftX, ABYSS_Y + 36, riftZ);
      const abyssSurf = sectorManager.sampleSurface(riftX, riftZ);
      controller.teleport(airPos, aimYaw, abyssSurf);
      controller.position.copy(airPos);
      controller.velocity.set(dirX * 14, 24, dirZ * 14);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.95);
      cameraRig.onMouseMove(130, 88, true);

      const st = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0.016, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        chasmPoint: { x: impactPos.x, y: impactPos.y, z: impactPos.z },
        waveActive: elasticSlingshotFx.isAbyssWaveActive,
        jetActive: elasticSlingshotFx.isAbyssJetActive,
        playerY: controller.position.y,
      };
    },
    stageElasticBumperDemo: () => {
      resetInputs();
      debugForcedSpeed = null;
      settingsStore.update({ showTelemetry: false });
      sectorManager.warmupAround(0, 0, 2);

      const bumpers = sectorManager.getElasticBumpersInActiveSectors();
      const hero =
        bumpers.find((b) => b.meta.sx === 0 && b.meta.sz === 0) ?? bumpers[0];
      if (!hero) return null;

      const [cx, cy, cz] = hero.meta.center;
      const [nx, , nz] = hero.meta.normal;
      const nLen = Math.hypot(nx, nz) || 1;
      const ux = nx / nLen;
      const uz = nz / nLen;

      // Place Cycle facing straight into the glowing emerald bumper face 5.5m away and drive into it!
      const startX = cx + ux * 5.8;
      const startZ = cz + uz * 5.8;
      const intoYaw = Math.atan2(ux, uz); // forward = (-sin, -cos) = (-ux, -uz)
      requestFormMorph('cycle', { free: true });
      window.__GLOW_DEBUG__?.teleportTo(startX, startZ, intoYaw, cy + 0.5);
      controller.setForwardSpeed(52);
      const beforeBounces = controller.elasticBounceCount;

      const driveIn: PlayerInputState = {
        forward: true,
        backward: false,
        left: false,
        right: false,
        boost: false,
        jump: false,
        descend: false,
        fire: false,
      };
      const activeVis = getActiveFormVisual();
      let peakLaunchSpeed = 0;
      for (let i = 0; i < 24; i++) {
        const st = controller.update(0.016, driveIn, combatWorldQuery);
        sectorManager.update(0.016, elapsedSec + i * 0.016, st.position);
        elasticSlingshotFx.update(0.016, elapsedSec + i * 0.016, pipeline.circuitAbyssMaterial);
        activeVis.update(0.016, st, elapsedSec + i * 0.016);
        if (controller.elasticBounceCount > beforeBounces) {
          peakLaunchSpeed = Math.max(peakLaunchSpeed, st.speed);
          // Step 2 brief ticks so bumper snap-out & emerald shock ring bloom while Cycle stays right beside it
          for (let k = 0; k < 2; k++) {
            const st2 = controller.update(0.016, driveIn, combatWorldQuery);
            peakLaunchSpeed = Math.max(peakLaunchSpeed, st2.speed);
            sectorManager.update(0.016, elapsedSec + (i + k + 1) * 0.016, st2.position);
            elasticSlingshotFx.update(
              0.016,
              elapsedSec + (i + k + 1) * 0.016,
              pipeline.circuitAbyssMaterial,
            );
            activeVis.update(0.016, st2, elapsedSec + (i + k + 1) * 0.016);
          }
          break;
        }
      }

      const st = controller.getState();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.86);
      // Orbit around front-side so BOTH the launching Cycle AND the snapping vivid emerald Bumper fill the frame
      cameraRig.onMouseMove(215, 16, true);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        bumperId: hero.meta.id,
        launchSpeed: Math.max(peakLaunchSpeed, st.speed),
        elasticBounces: controller.elasticBounceCount,
        overspeedRemaining: controller.overspeedRemaining,
      };
    },
    getMegastructures: (): DebugMegastructureSummary[] => {
      return sectorManager.getMegastructuresInActiveSectors().map((m) => ({
        id: m.id,
        sx: m.sx,
        sz: m.sz,
        biomeId: m.biomeId,
        center: { x: m.center[0], y: m.center[1], z: m.center[2] },
        radius: m.radius,
        topology: m.dna.topology,
        vaultStyle: m.dna.vaultStyle,
        circulation: m.dna.circulation,
        portalConfig: m.dna.portalConfig,
        portalCount: m.portalEntries.length,
      }));
    },
    teleportToMegastructureInterior: (
      targetSx = 0,
      targetSz = 0,
      upperTier = false,
    ): DebugMegastructureSummary | null => {
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 1);
      const list = sectorManager.getMegastructuresInActiveSectors();
      const mega =
        list.find((m) => m.sx === targetSx && m.sz === targetSz) ?? list[0];
      if (!mega || mega.portalEntries.length === 0) return null;

      debugForcedSpeed = null;
      resetInputs();

      const portal = mega.portalEntries[0]!;
      let px = portal.x + portal.dirX * 5.0;
      let pz = portal.z + portal.dirZ * 5.0;
      let refY = mega.center[1] + 0.5;
      let aimYaw = Math.atan2(-portal.dirX, -portal.dirZ);

      if (upperTier) {
        const sec = sectorManager.getSector(mega.sx, mega.sz);
        const upperDeck = sec
          ? Array.from(sec.destructibleParts.values()).find(
              (p) =>
                !p.destroyed &&
                p.spec.megastructureId === mega.id &&
                p.spec.kind === 'deck' &&
                p.spec.buildStage === 2 &&
                p.spec.bounds.max.y > mega.center[1] + 5.0,
            )
          : undefined;
        if (upperDeck) {
          const c = upperDeck.spec.bounds.getCenter(new THREE.Vector3());
          px = c.x;
          pz = c.z;
          refY = upperDeck.spec.bounds.max.y + 0.4;
          aimYaw = Math.atan2(-(mega.center[0] - px), -(mega.center[2] - pz));
        }
      }

      const surface = sectorManager.sampleSurface(px, pz, refY, 2.5);
      const pos = new THREE.Vector3(px, surface.height, pz);
      controller.teleport(pos, aimYaw, surface);
      const activeVis = getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.68);

      const state = controller.getState();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      syncBiomeAndBackdrop(state);
      updateHudState(state);

      return {
        id: mega.id,
        sx: mega.sx,
        sz: mega.sz,
        biomeId: mega.biomeId,
        center: { x: mega.center[0], y: mega.center[1], z: mega.center[2] },
        radius: mega.radius,
        topology: mega.dna.topology,
        vaultStyle: mega.dna.vaultStyle,
        circulation: mega.dna.circulation,
        portalConfig: mega.dna.portalConfig,
        portalCount: mega.portalEntries.length,
      };
    },
    stageMegastructureCollapseDemo: (targetSx = 0, targetSz = 0) => {
      const mega = window.__GLOW_DEBUG__?.teleportToMegastructureInterior(
        targetSx,
        targetSz,
        false,
      );
      if (!mega) return null;
      const sec = sectorManager.getSector(mega.sx, mega.sz);
      if (!sec) return null;

      // Pick primary Stage-0 structural columns ahead of the player to blast for a dramatic vault cascade
      const columns = Array.from(sec.destructibleParts.values())
        .filter(
          (p) =>
            !p.destroyed &&
            p.spec.megastructureId === mega.id &&
            p.spec.kind === 'pillar' &&
            p.spec.buildStage === 0,
        )
        .slice(0, 3);

      let blastedColumns = 0;
      let totalCascaded = 0;
      const playerPos = controller.getState().position;
      for (const col of columns) {
        const dir = col.mesh.position.clone().sub(playerPos).normalize();
        const res = destruction.applyHit(col.spec.id, col.mesh.position.clone(), dir, 220);
        if (res.destroyed) {
          blastedColumns++;
          totalCascaded += res.cascadedCount;
        }
      }
      updateHudState(controller.getState());
      return { megastructureId: mega.id, blastedColumns, totalCascaded };
    },
    stageGrandPlanAndDataStreamDemo: (targetSx = 1, targetSz = 0) => {
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 1);
      const megas = sectorManager.getMegastructuresInActiveSectors();
      const mega =
        megas.find((m) => m.sx === targetSx && m.sz === targetSz) ??
        megas.find((m) => m.currentStage < 4) ??
        megas[0];
      if (!mega) return null;

      // Position player at a clear grounded scenic vantage ~60m away facing the Grand Plan megastructure
      const vantageDist = Math.max(54, mega.radius + 32);
      const vx = mega.center[0] - Math.sin(mega.dna.yaw + 0.55) * vantageDist;
      const vz = mega.center[2] + Math.cos(mega.dna.yaw + 0.55) * vantageDist;
      const aimYaw = Math.atan2(-(mega.center[0] - vx), -(mega.center[2] - vz));
      window.__GLOW_DEBUG__?.teleportTo(vx, vz, aimYaw);
      cameraRig.setZoomImmediate(0.84);
      settingsStore.update({ showTelemetry: false });

      const state = controller.getState();
      const anchor = new THREE.Vector3(mega.center[0], mega.center[1] + 5.5, mega.center[2]);
      const staged = actorSystem.stageGrandPlanAndDataStreamDemo(
        mega.id,
        mega.sx,
        mega.sz,
        anchor,
        state.position,
      );

      // Advance data streams briefly so bright light-packet dashes shine mid-flight along 90° corners
      const atmo = sectorManager.getBlendedAtmosphere(state.position.x, state.position.z);
      dataStreamSystem.update(0.32, elapsedSec + 0.32, state.position, atmo.auroraColor);
      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      updateHudState(state);

      return staged;
    },
    teleportToTunnel: (targetSx = -1, targetSz = 0) => {
      requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 1);
      const tunnels = sectorManager.getTunnelsInActiveSectors();
      const tunnel =
        tunnels.find((t) => t.sx === targetSx && t.sz === targetSz) ?? tunnels[0];
      if (!tunnel) return null;

      const alongStart = tunnel.axis === 'ew' ? tunnel.startX : tunnel.startZ;
      const alongEnd = tunnel.axis === 'ew' ? tunnel.endX : tunnel.endZ;
      const curAlong = alongEnd - (alongEnd - alongStart) * 0.34;
      const aheadAlong = curAlong - 26;
      const curEv =
        tunnel.axis === 'ew'
          ? evaluateEWHighway(curAlong, tunnel.gridIndex, activeWorldSeed)
          : evaluateNSHighway(curAlong, tunnel.gridIndex, activeWorldSeed);
      const aheadEv =
        tunnel.axis === 'ew'
          ? evaluateEWHighway(aheadAlong, tunnel.gridIndex, activeWorldSeed)
          : evaluateNSHighway(aheadAlong, tunnel.gridIndex, activeWorldSeed);
      const px = tunnel.axis === 'ew' ? curAlong : curEv.offset;
      const pz = tunnel.axis === 'ew' ? curEv.offset : curAlong;
      const ax = tunnel.axis === 'ew' ? aheadAlong : aheadEv.offset;
      const az = tunnel.axis === 'ew' ? aheadEv.offset : aheadAlong;
      const aimYaw = Math.atan2(-(ax - px), -(az - pz));

      window.__GLOW_DEBUG__?.teleportTo(px, pz, aimYaw, curEv.height);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.62);
      debugForcedSpeed = 48;
      controller.setForwardSpeed(48);
      settingsStore.update({ showTelemetry: false });

      const surf = sectorManager.sampleSurface(px, pz, curEv.height, 1.5);
      const ceil = sectorManager.sampleCeiling(px, surf.height, pz, 0.85, 22.0);
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      updateHudState(state);

      return {
        tunnelId: tunnel.id,
        length: Math.round(tunnel.length),
        headroomM: ceil ? Number((ceil.height - surf.height).toFixed(2)) : 0,
        surfaceType: surf.surfaceType,
      };
    },
    teleportToCenterpiece: (targetSx = 1, targetSz = -2) => {
      requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 2);
      const centerpieces = sectorManager.getCenterpiecesInActiveSectors();
      const cp =
        centerpieces.find((c) => c.sx === targetSx && c.sz === targetSz) ?? centerpieces[0];
      if (!cp) return null;

      // Pick an unobstructed wide-open panoramic vista ~230m away facing the colossal 208m ring face-on!
      // Ring normal lies along (+sin(yaw), 0, +cos(yaw)); viewing from NNW along the open highway valley
      // frames the entire broken ring, glowing plasma inner arc, and twin anchor monoliths cleanly.
      const normalX = Math.sin(cp.yaw);
      const normalZ = Math.cos(cp.yaw);
      const vantageCandidates: ReadonlyArray<readonly [number, number]> = [
        [cp.center[0] - normalX * 225 - 35, cp.center[2] - normalZ * 225],
        [cp.center[0] - normalX * 240, cp.center[2] - normalZ * 240],
        [cp.center[0] + normalX * 230, cp.center[2] + normalZ * 230],
        [cp.center[0] - 190, cp.center[2] - 70],
      ];
      let vx = vantageCandidates[0]![0];
      let vz = vantageCandidates[0]![1];
      let bestScore = -Infinity;
      for (const [cx, cz] of vantageCandidates) {
        const s = sectorManager.sampleSurface(cx, cz);
        if (s.surfaceType === 'abyss') continue;
        // Prefer vantages with open lower terrain along the midpoint sightline (no blocking ridge!)
        const midX = (cx + cp.center[0]) * 0.5;
        const midZ = (cz + cp.center[2]) * 0.5;
        const midS = sectorManager.sampleSurface(midX, midZ);
        const ridgeBlock = Math.max(0, midS.height - Math.max(s.height, cp.center[1]));
        const score = s.height * 0.35 - ridgeBlock * 2.0;
        if (score > bestScore) {
          bestScore = score;
          vx = cx;
          vz = cz;
        }
      }
      // Warm up around midpoint so both vantage and centerpiece sector (1, -2) stay loaded simultaneously
      sectorManager.warmupAround((vx + cp.center[0]) * 0.5, (vz + cp.center[2]) * 0.5, 2);
      const aimYaw = Math.atan2(-(cp.center[0] - vx), -(cp.center[2] - vz));
      window.__GLOW_DEBUG__?.teleportTo(vx, vz, aimYaw);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.86);
      // Tilt camera pitch upward (~17 deg) so the full 174m-tall broken halo ring commands the skyline!
      cameraRig.onMouseMove(0, -96, true);
      debugForcedSpeed = 32;
      controller.setForwardSpeed(32);
      settingsStore.update({ showTelemetry: false });

      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      updateHudState(state);

      return {
        centerpieceId: cp.id,
        kind: cp.kind,
        label: cp.label,
        peakHeight: cp.peakHeight,
        vantageDist: Math.round(Math.hypot(cp.center[0] - vx, cp.center[2] - vz)),
      };
    },
    stageSyncAndSignalDemo: () => {
      resetInputs();
      closeOtherModals();
      debugForcedSpeed = null;
      settingsStore.update({ showTelemetry: false });
      requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });

      // Warm up around spawn vista and pick a live Relay Gate to frame an unmistakable [E] Sync + Signal tableau
      sectorManager.warmupAround(0, 0, 2);
      const gates = sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
      const anchorGate = gates[0];
      const basePos = anchorGate
        ? new THREE.Vector3(anchorGate.position[0] + 18, anchorGate.position[1], anchorGate.position[2] + 22)
        : new THREE.Vector3(0, 0, 24);
      const aimYaw = anchorGate
        ? Math.atan2(-(anchorGate.position[0] - basePos.x), -(anchorGate.position[2] - basePos.z))
        : 0;

      window.__GLOW_DEBUG__?.teleportTo(basePos.x, basePos.z, aimYaw);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.8);
      factionSystem.reset();
      actorSystem.reset(false);
      syncRingFx.reset();
      syncInteractionState.reset();
      factionSignalSystem.reset(worldMapStore);
      energyPool.reset();

      const state = controller.getState();
      const fwd = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));

      // Place a Weaver Builder Drone ~16m ahead projecting a live construction scaffold so [E] OVERCHARGE triggers cleanly
      const builderAnchor = state.position
        .clone()
        .addScaledVector(fwd, 17)
        .addScaledVector(right, 3.5);
      const bSurf = sectorManager.sampleSurface(builderAnchor.x, builderAnchor.z);
      const groundY = bSurf.surfaceType !== 'abyss' ? bSurf.height : state.position.y;
      const spawnedBuilder = actorSystem.spawnBuilderForParcel(
        0,
        0,
        {
          id: 'sync_demo_parcel',
          biomeId: 'origamiReach',
          state: 'cleared',
          center: [builderAnchor.x, groundY, builderAnchor.z],
          halfExtents: [6, 8, 6],
        },
        'weavers',
      );
      spawnedBuilder.buildProgress = 0.58;
      spawnedBuilder.demoLockTimer = 14;

      // Accept a live Data Courier Faction Signal (so Active Signal card, Courier Packet orb & Minimap Waypoint all shine!)
      const offers = factionSignalSystem.generateOffers(
        state.position,
        sectorManager,
        actorSystem,
        factionSystem,
        anchorGate?.gateId,
      );
      const preferredOffer =
        offers.find((o) => o.kind === 'data_courier') ?? offers[0] ?? null;
      if (preferredOffer) {
        factionSignalSystem.acceptSignal(preferredOffer, elapsedSec);
        factionSignalSystem.syncToWorldMap(worldMapStore);
      }

      // Trigger [E] Builder Overcharge -> emits 90° orthogonal data stream, expanding gold-cyan sync rings, +12 Standing
      const syncRes = tryExecuteSync();
      // Replay onboarding right after so BOTH the contextual [E] prompt AND the compact Onboarding micro-banner appear cleanly stacked!
      onboardingGuide.replay();

      // Step FX briefly so the 90° data stream light packets, expanding sync rings & trailing Courier Packet bloom mid-frame
      actorSystem.update(0.016, elapsedSec + 0.016, state.position, false);
      const atmo = sectorManager.getBlendedAtmosphere(state.position.x, state.position.z);
      dataStreamSystem.update(0.24, elapsedSec + 0.24, state.position, atmo.auroraColor);
      syncRingFx.update(0.26, elapsedSec + 0.26);
      courierPacketFx.update(
        0.016,
        elapsedSec + 0.26,
        factionSignalSystem.activeSignal?.kind === 'data_courier',
        state.position,
        state.yaw,
        0.15,
      );

      latestSyncCandidate = findNearestSyncCandidate(
        state.position,
        actorSystem,
        sectorManager,
        factionSystem,
        factionSignalSystem.activeSignal,
      );
      onboardingGuide.update({
        elapsedPlaySec: 2,
        speed: state.speed,
        boosting: false,
        cameraZoomChanged: false,
        activeFormId: controller.activeFormId,
        unlockedFormCount: formUnlockStore.getUnlockedList(controller.mode).length,
        nearMirrorMonolith: false,
        nearElasticBumper: false,
        nearRelicShrine: false,
        nearFriendlyActorOrGate: latestSyncCandidate !== null,
        modalOpen: false,
      });

      cameraRig.update(0, state, sectorManager, getActiveFormVisual(), getActiveFormDef());
      updateHudState(state);

      return {
        builderId: spawnedBuilder.id,
        overchargeOk: Boolean(syncRes?.ok),
        activeSignalTitle: factionSignalSystem.activeSignal?.title ?? null,
        activeSignalKind: factionSignalSystem.activeSignal?.kind ?? null,
        syncPrompt: latestSyncCandidate?.promptText ?? null,
        onboardingStep: onboardingGuide.activeStep,
        syncRingsActive: syncRingFx.activeCount,
      };
    },
    setMatchMode: (mode, opts) => {
      applyMatchConfig({
        matchMode: mode,
        aiPilotCount: opts?.aiPilotCount ?? desiredAiPilotCount,
        pvpSparring: opts?.pvpSparring ?? Boolean(currentMatchConfig.pvpSparring),
        laps: opts?.laps ?? currentMatchConfig.laps ?? 2,
        pledgedFactionId: opts?.pledgedFactionId ?? pledgedFactionId,
      });
      updateHudState(controller.getState());
    },
    setAiPilotCount: (count: number) => {
      desiredAiPilotCount = Math.max(0, Math.min(6, Math.floor(count)));
      const p = controller.getState().position;
      aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: p.x, z: p.z }, activeWorldSeed);
      syncAiSlotsToRemoteManager();
      syncMultiplayerModalRef?.();
      updateHudState(controller.getState());
      return aiPilotSystem.getPilotCount();
    },
    stageRemotePilotsDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      // Clear autonomous AI pilots during the pure 3-human Co-Op remote pilot shot
      desiredAiPilotCount = 0;
      aiPilotSystem.setPilotCount(0);
      currentMatchConfig = {
        mode: 'free_roam',
        laps: 2,
        pvpSparring: false,
        aiPilotCount: 0,
        seed: activeWorldSeed,
      };
      matchModeController.startMode(currentMatchConfig, buildMatchStartContext());

      requestFormMorph('cycle', { free: true });
      sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
      const { pos: localPos, surface: localSurf } = resolveSafeSurfacePose(
        sectorManager,
        spawnPos.x,
        spawnPos.z,
        activeWorldSeed,
        spawnPos.y,
      );
      controller.teleport(localPos, spawnYaw, localSurf);
      const activeVis = getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      seismicCannonSystem.reset();
      morphEffect.reset();
      syncRingFx.reset();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.78);

      demoRoomPillState = {
        roomCode: 'K7Q2ZP',
        isHost: false,
        playerCount: 4,
        maxPlayers: 8,
      };

      remotePlayerManager.clearAll();
      const baseNowMs = performance.now();
      const p1X = localPos.x - 5.2;
      const p1Z = localPos.z - 14;
      const p1Y = sectorManager.sampleSurface(p1X, p1Z).height;
      const p2X = localPos.x + 1.8;
      const p2Z = localPos.z - 22;
      const p2Y = localPos.y + 8.4;
      const p3X = localPos.x + 6.8;
      const p3Z = localPos.z - 16;
      const p3Y = sectorManager.sampleSurface(p3X, p3Z).height;

      const staged = [
        {
          id: 101,
          name: 'NOVA-HOST',
          isHost: true,
          formId: 'cycle' as PlayerFormId,
          x: p1X,
          y: p1Y,
          z: p1Z,
          vx: 0,
          vy: 0,
          vz: -36,
          yaw: 0.04,
          pitchAngle: 0,
          bankAngle: -0.14,
          aimYaw: 0.04,
          boosting: true,
          grounded: true,
        },
        {
          id: 102,
          name: 'AERO-VEX',
          isHost: false,
          formId: 'delta_wing' as PlayerFormId,
          x: p2X,
          y: p2Y,
          z: p2Z,
          vx: -3.2,
          vy: 1.4,
          vz: -48,
          yaw: -0.06,
          pitchAngle: 0.1,
          bankAngle: 0.42,
          aimYaw: -0.06,
          boosting: true,
          grounded: false,
        },
        {
          id: 103,
          name: 'TITAN-9',
          isHost: false,
          formId: 'siege_monolith' as PlayerFormId,
          x: p3X,
          y: p3Y,
          z: p3Z,
          vx: 0,
          vy: 0,
          vz: -18,
          yaw: -0.05,
          pitchAngle: 0,
          bankAngle: 0.05,
          aimYaw: 0.22,
          boosting: false,
          grounded: true,
        },
      ];

      for (const pilot of staged) {
        remotePlayerManager.onPlayerJoined(pilot.id, pilot.name, pilot.isHost);
        for (let step = 0; step < 4; step++) {
          const dtBack = (3 - step) * 0.05;
          remotePlayerManager.onPoseReceived(
            pilot.id,
            {
              formId: pilot.formId,
              boosting: pilot.boosting,
              grounded: pilot.grounded,
              firingBeam: false,
              abyssSlingshotActive: false,
              isGameOver: false,
              integrityPct: 100,
              x: pilot.x - pilot.vx * dtBack,
              y: pilot.y - pilot.vy * dtBack,
              z: pilot.z - pilot.vz * dtBack,
              vx: pilot.vx,
              vy: pilot.vy,
              vz: pilot.vz,
              yaw: pilot.yaw,
              pitchAngle: pilot.pitchAngle,
              bankAngle: pilot.bankAngle,
              aimYaw: pilot.aimYaw,
            },
            baseNowMs - (3 - step) * 50,
          );
        }
      }

      // Advance several visual ticks so trails and remote forms settle crisply mid-frame
      for (let i = 1; i <= 5; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, baseNowMs + i * 16);
      }

      const state = controller.getState();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
      syncBiomeAndBackdrop(state);
      updateHudState(state);

      const labels = remotePlayerManager.getProjectedLabels(
        camera,
        window.innerWidth || 1280,
        window.innerHeight || 720,
      );
      const mapPilots = remotePlayerManager.getRemoteMapPilots();
      return {
        remotePilotCount: remotePlayerManager.getActiveCount(),
        forms: staged.map((p) => p.formId),
        visibleLabels: labels.filter((l) => l.visible).length,
        mapPilots: mapPilots.length,
      };
    },
    stageAiPilotEscortDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      requestFormMorph('cycle', { free: true });
      sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
      const { pos: localPos, surface: localSurf } = resolveSafeSurfacePose(
        sectorManager,
        spawnPos.x,
        spawnPos.z,
        activeWorldSeed,
        spawnPos.y,
      );
      controller.teleport(localPos, spawnYaw, localSurf);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.8);
      syncInteractionState.reset();
      syncRingFx.reset();
      remotePlayerManager.clearAll();

      applyMatchConfig(
        {
          matchMode: 'free_roam',
          aiPilotCount: 4,
          pvpSparring: false,
          laps: 2,
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );

      // Arrange all 4 autonomous AI forms cleanly across the spawn vista & link AI-VEX via real [E] Handshake
      const pilots = aiPilotSystem.getActivePilots();
      const placements: ReadonlyArray<{
        dx: number;
        dy: number;
        dz: number;
        form: PlayerFormId;
        yaw: number;
        vz: number;
      }> = [
        { dx: -5.4, dy: 0, dz: -13.5, form: 'cycle', yaw: 0.05, vz: -32 },
        { dx: 5.8, dy: 3.4, dz: -16.5, form: 'hover_prism', yaw: -0.08, vz: -22 },
        { dx: -9.8, dy: 0, dz: -22.0, form: 'siege_monolith', yaw: 0.06, vz: -18 },
        { dx: 1.4, dy: 9.2, dz: -24.0, form: 'delta_wing', yaw: -0.04, vz: -48 },
      ];
      for (let i = 0; i < pilots.length && i < placements.length; i++) {
        const p = pilots[i]!;
        const cfg = placements[i]!;
        const px = localPos.x + cfg.dx;
        const pz = localPos.z + cfg.dz;
        const surfY = sectorManager.sampleSurface(px, pz).height;
        p.activeFormId = cfg.form;
        p.x = px;
        p.y = surfY + cfg.dy + (cfg.form === 'cycle' || cfg.form === 'siege_monolith' ? 0.2 : 0);
        p.z = pz;
        p.vx = 0;
        p.vy = 0;
        p.vz = cfg.vz;
        p.yaw = cfg.yaw;
        p.aimYaw = cfg.yaw;
        p.boosting = cfg.form === 'cycle' || cfg.form === 'delta_wing';
        p.grounded = cfg.form === 'cycle' || cfg.form === 'siege_monolith';
      }
      syncAiSlotsToRemoteManager();

      // Trigger real [E] AI Wingman Handshake on AI-VEX (<= 34m) so escort ring & DataStream fire
      const syncRes = tryExecuteSync();
      const syncOk = Boolean(syncRes?.ok && syncRes.kind === 'ai_pilot_handshake');
      if (!syncOk && pilots[0]) {
        aiPilotSystem.assignWingman(pilots[0].pilotId, getLocalPilotId(), 45);
        syncRingFx.trigger(
          new THREE.Vector3(pilots[0].x, pilots[0].y + 1.5, pilots[0].z),
          'handshake',
          0x2cf6ff,
        );
      }
      syncAiSlotsToRemoteManager();

      for (let i = 1; i <= 5; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
        syncRingFx.update(0.025, elapsedSec + i * 0.025);
        dataStreamSystem.update(0.025, elapsedSec + i * 0.025, localPos, new THREE.Color(0x2cf6ff));
      }

      const state = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
      latestSyncCandidate = findNearestSyncCandidate(
        state.position,
        actorSystem,
        sectorManager,
        factionSystem,
        factionSignalSystem.activeSignal,
        getAiWingmanCandidates(),
      );
      syncBiomeAndBackdrop(state);
      updateHudState(state);

      const labels = remotePlayerManager.getProjectedLabels(
        camera,
        window.innerWidth || 1280,
        window.innerHeight || 720,
      );
      return {
        aiPilotCount: aiPilotSystem.getPilotCount(),
        aiWingmanCount: getActiveLocalWingmen().length,
        visibleLabels: labels.filter((l) => l.visible).length,
        syncOk,
      };
    },
    stageLightRunDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      requestFormMorph('cycle', { free: true });
      sectorManager.warmupAround(0, 12, 2);
      remotePlayerManager.clearAll();
      applyMatchConfig(
        {
          matchMode: 'light_run',
          aiPilotCount: 4,
          pvpSparring: false,
          laps: 2,
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );

      const cps = matchModeController.getLightRunCheckpoints();
      const cp0 = cps[0]!;
      const startX = cp0.x;
      const startZ = cp0.z + 36;
      const aimYaw = Math.atan2(-(cp0.x - startX), -(cp0.z - startZ));
      const { pos: localPos, surface: localSurf } = resolveSafeSurfacePose(
        sectorManager,
        startX,
        startZ,
        activeWorldSeed,
        cp0.y,
      );
      controller.teleport(localPos, aimYaw, localSurf);
      getActiveFormVisual().resetTrail();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.8);

      // Position AI racers ahead threading toward Checkpoint #1 & #2
      const racers = aiPilotSystem.getActivePilots();
      const offsets: ReadonlyArray<[number, number, number, PlayerFormId]> = [
        [-4.5, 0, -14, 'cycle'],
        [4.8, 0, -21, 'cycle'],
        [-2.2, 4.2, -28, 'hover_prism'],
        [5.5, 9.5, -34, 'delta_wing'],
      ];
      for (let i = 0; i < racers.length && i < offsets.length; i++) {
        const p = racers[i]!;
        const [dx, dy, dz, form] = offsets[i]!;
        const px = localPos.x + dx;
        const pz = localPos.z + dz;
        p.activeFormId = form;
        p.x = px;
        p.y = sectorManager.sampleSurface(px, pz).height + dy + 0.3;
        p.z = pz;
        p.vx = 0;
        p.vy = 0;
        p.vz = -42;
        p.yaw = aimYaw;
        p.boosting = true;
        p.grounded = form === 'cycle';
      }
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();

      // Register local + AI racers in Light-Run scoreboard immediately
      const st = controller.getState();
      matchModeController.update(0.05, {
        pilots: [
          {
            pilotId: getLocalPilotId(),
            name: netSession.callsign,
            isAi: false,
            x: st.position.x,
            y: st.position.y,
            z: st.position.z,
            speed: 44,
            formId: controller.activeFormId,
            factionId: pledgedFactionId,
          },
          ...aiPilotSystem.getMatchPilotInputs(),
        ],
      });

      const snap = matchModeController.exportSnapshot();
      matchModeVisuals.update(0.05, elapsedSec, snap, getLocalPilotId());
      for (let i = 1; i <= 4; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
      }

      const activeVis = getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        matchMode: snap.mode,
        checkpoints: cps.length,
        activeCheckpoint: matchModeController.getLightRunNextCheckpoint(getLocalPilotId())?.index ?? 0,
        aiPilotCount: aiPilotSystem.getPilotCount(),
      };
    },
    stageFactionWarDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      remotePlayerManager.clearAll();
      applyMatchConfig(
        {
          matchMode: 'faction_war',
          aiPilotCount: 4,
          pvpSparring: false,
          laps: 2,
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );
      matchModeController.recordGateSilenced('weavers');
      matchModeController.recordGrandPlanStage('architects');
      matchModeController.recordCombatKill('reclaimers');
      matchModeController.recordBuilderOvercharge('archivists');
      const snap = matchModeController.exportSnapshot();
      updateHudState(controller.getState());
      return {
        matchMode: snap.mode,
        pledgedFaction: pledgedFactionId,
        scores: snap.factionWar?.scores ?? {
          architects: 0,
          reclaimers: 0,
          weavers: 0,
          archivists: 0,
        },
      };
    },
    stagePrismCrownDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      playing = true;

      requestFormMorph('cycle', { free: true });
      remotePlayerManager.clearAll();
      applyMatchConfig(
        {
          matchMode: 'prism_crown',
          aiPilotCount: 4,
          pvpSparring: false,
          laps: 2,
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );

      sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
      const { pos: localPos, surface: localSurf } = resolveSafeSurfacePose(
        sectorManager,
        spawnPos.x,
        spawnPos.z,
        activeWorldSeed,
        spawnPos.y,
      );
      controller.teleport(localPos, spawnYaw, localSurf);
      getActiveFormVisual().resetTrail();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.82);

      // Stage the blazing golden Prism Crown + 140m vertical sky-beacon 24m ahead of the player
      // with rival AI hunters converging from left & right in varied forms!
      const crownX = localPos.x;
      const crownZ = localPos.z - 24;
      const crownY = sectorManager.sampleSurface(crownX, crownZ).height + 4.5;
      const baseSnap = matchModeController.exportSnapshot();
      const pilots = aiPilotSystem.getActivePilots();
      const stagedSnap = {
        ...baseSnap,
        elapsedSec: 42,
        prismCrown: {
          x: crownX,
          y: crownY,
          z: crownZ,
          carrierId: null,
          carrierName: null,
          carrierIsAi: false,
          droppedLockoutSec: 0,
          lastDropperId: null,
          scores: {
            [getLocalPilotId()]: 68,
            ...(pilots[0] ? { [pilots[0].pilotId]: 84 } : {}),
            ...(pilots[1] ? { [pilots[1].pilotId]: 42 } : {}),
            ...(pilots[2] ? { [pilots[2].pilotId]: 26 } : {}),
          },
          holderNames: {
            [getLocalPilotId()]: netSession.callsign,
            ...(pilots[0] ? { [pilots[0].pilotId]: pilots[0].name } : {}),
            ...(pilots[1] ? { [pilots[1].pilotId]: pilots[1].name } : {}),
            ...(pilots[2] ? { [pilots[2].pilotId]: pilots[2].name } : {}),
          },
        },
      };
      matchModeController.applySnapshot(stagedSnap);

      const hunterPlacements: ReadonlyArray<[number, number, number, PlayerFormId, number]> = [
        [-11.5, 0.3, -18, 'cycle', -0.45],
        [11.8, 0.4, -19, 'siege_monolith', 0.48],
        [-7.5, 9.0, -30, 'delta_wing', -0.32],
        [8.5, 4.2, -31, 'hover_prism', 0.35],
      ];
      for (let i = 0; i < pilots.length && i < hunterPlacements.length; i++) {
        const p = pilots[i]!;
        const [dx, dy, dz, form, yaw] = hunterPlacements[i]!;
        const px = localPos.x + dx;
        const pz = localPos.z + dz;
        p.activeFormId = form;
        p.x = px;
        p.y = sectorManager.sampleSurface(px, pz).height + dy;
        p.z = pz;
        p.vx = 0;
        p.vy = 0;
        p.vz = -28;
        p.yaw = yaw;
        p.boosting = form === 'cycle' || form === 'delta_wing';
        p.grounded = form === 'cycle' || form === 'siege_monolith';
      }
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();

      const snap = matchModeController.exportSnapshot();
      matchModeVisuals.update(0.05, elapsedSec, snap, getLocalPilotId());
      for (let i = 1; i <= 4; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
      }

      const st = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
      syncBiomeAndBackdrop(st);
      updateHudState(st);

      return {
        matchMode: snap.mode,
        crownPos: { x: crownX, y: crownY, z: crownZ },
        carrierId: matchModeController.getCrownCarrierId(),
        aiPilotCount: aiPilotSystem.getPilotCount(),
      };
    },
    triggerCelebrationDemo: (formId: PlayerFormId = 'delta_wing') => {
      closeOtherModals();
      hud.setTelemetryVisible(false);
      startMode('normal');
      matchHud.dismissBriefing();
      formUnlockStore.unlock(formId, controller.mode, 'relic_shrine', `demo_relic_${formId}`);
      cameraRig.setZoomImmediate(0.95);
      const st = controller.getState();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
      triggerFormUnlockCelebration(formId, 'RELIC ABSORBED', st.position);
      for (let i = 1; i <= 4; i++) {
        celebrationBanner.update(0.09);
        celebrationFx.update(0.09, elapsedSec + i * 0.09);
      }
      syncBiomeAndBackdrop(st);
      updateHudState(st);
      const activeState = celebrationBanner.getActiveState();
      return {
        active: celebrationBanner.isActive(),
        tier: activeState?.event.tier ?? null,
        title: activeState?.event.title ?? null,
        actionChip: activeState?.event.actionChip ?? null,
        formId,
        fxActive: celebrationFx.isActive(),
        highlightedSlots: hud.getHighlightedFormSlots(),
        queueLength: celebrationBanner.getQueueLength(),
      };
    },
    setPoiHudCategory: (category: PoiHudCategory, enabled: boolean) => {
      const curPoi = settingsStore.get().poiHudMarkers;
      settingsStore.update({
        poiHudMarkers: {
          ...curPoi,
          [category]: Boolean(enabled),
        },
      });
      updatePoiHudMarkers(controller.getState());
    },
    setTitleCameraShot: (index: number) => {
      titleCameraDirector.selectShot(index, false);
      const frame = applyTitleCameraFrame(0, { warmupFocus: true });
      const frameAtmo = sectorManager.getBlendedAtmosphere(
        frame.focusAnchor.x,
        frame.focusAnchor.z,
      );
      dataStreamSystem.update(0.05, elapsedSec, frame.focusAnchor, frameAtmo.auroraColor);
      syncBiomeAndBackdrop(controller.getState(), frame.focusAnchor);
      pipeline.render(16.67, elapsedSec);
      return frame.shot.id;
    },
    stageBoostDockActiveDemo: () => {
      debugForcedSpeed = null;
      resetInputs();
      closeOtherModals();
      demoRoomPillState = null;
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      const startedFresh = !playing || controller.mode !== 'normal';
      if (startedFresh) {
        startMode('normal');
      }
      hud.hideModeSelect();
      hud.hideGameOver();
      matchHud.dismissBriefing();
      celebrationBanner.clear();
      celebrationFx.reset();
      hud.clearFormSlotHighlights();
      playing = true;

      requestFormMorph('cycle', { free: true });
      upgradeStore.disableAllModules('normal');
      upgradeStore.stripQuantaOnDeath('normal');
      upgradeStore.addQuanta(265, 'normal');
      for (const id of ALL_CORE_SUBROUTINE_IDS) {
        upgradeStore.setCoreTier(id, 2, 'normal');
      }
      upgradeStore.setOverclock('cycle_twin_bolt', true, 'normal');
      upgradeStore.setOverclock('cycle_hardlight_wake', true, 'normal');
      syncUpgradeModifiers({ silent: true });
      syncUpgradeModal();

      if (!startedFresh) {
        window.__GLOW_DEBUG__?.teleportTo(spawnPos.x, spawnPos.z, spawnYaw);
      }
      cameraRig.setZoomImmediate(0.76);
      energyPool.reset();

      input.forward = true;
      dockBoostHeld = true;
      const demoStepInput: PlayerInputState = {
        forward: true,
        backward: false,
        left: false,
        right: false,
        boost: true,
        jump: false,
        descend: false,
        fire: false,
        steerYawDelta: 0,
        steerPitchDelta: 0,
        mouseSteerActive: false,
      };
      let st = controller.getState();
      const activeVis = getActiveFormVisual();
      for (let i = 0; i < 12; i += 1) {
        st = controller.update(0.03, demoStepInput, combatWorldQuery);
        activeVis.update(0.03, st, elapsedSec + i * 0.03);
      }
      cameraRig.update(0.03, st, sectorManager, activeVis, getActiveFormDef());
      syncBiomeAndBackdrop(st);
      updateHudState(st, 0.03);
      pipeline.render(16.67, elapsedSec);

      const load = upgradeStore.getReactorLoad('normal');
      const snap = upgradeStore.getModeSnapshot('normal');
      const activeCoreCount = ALL_CORE_SUBROUTINE_IDS.filter(
        (id) => snap.coreTiers[id] > 0,
      ).length;
      return {
        boostDockVisible: boostDock.isVisible(),
        boosting: st.boosting,
        activeOverclocks: [...snap.overclocks],
        coreLabel: formatBoostDockCoreLabel(activeCoreCount, load.activeCoreTiers),
        quanta: snap.quanta,
        drainPerSec: load.drainPerSec,
        heatLevel: load.heatLevel,
      };
    },
    openSaveLoadModal: (initialTab?: SaveableGameMode) => {
      closeOtherModals('saveLoad');
      saveLoadModal.open(buildSaveModalState(initialTab));
      onboardingGuide.setVisible(!isAnyModalOpen());
      boostDock.setVisible(false);
      updatePoiHudMarkers(controller.getState());
    },
    closeSaveLoadModal: () => {
      saveLoadModal.close();
      onboardingGuide.setVisible(!isAnyModalOpen());
      boostDock.setVisible(
        playing && !controller.isGameOver && !isAnyModalOpen() && !controller.isReassembling,
      );
      updatePoiHudMarkers(controller.getState());
    },
    saveNamedGame: (name: string, overwriteSlotId?: string) =>
      saveCurrentRunManual(name, overwriteSlotId),
    triggerAutosave: () => performAutosave('periodic'),
    loadSaveSlot: (slotId: string) => loadSaveSlot(slotId),
    getSaveState: () => ({
      normalSlots: saveSlotStore.listSlots('normal'),
      rogueSlot: saveSlotStore.getRogueSaveSummary(),
      hasRogueAutosave: saveSlotStore.hasRogueAutosave(),
      activeRunName,
      lastAutosaveMs,
      modalOpen: saveLoadModal.isOpen(),
    }),
    clearAllSaves: () => {
      saveSlotStore.clearAll();
      upgradeStore.wipeRogueRun();
      rogueDirtySinceManualSave = false;
      lastAutosaveMs = null;
      syncSaveUiState();
    },
    getActorStats: () => actorSystem.getStats(),
    getFactionStandings: () => factionSystem.getAllStandings(),
    getStats: (): GlowDebugStats => {
      const state = controller.getState();
      const m = sampleEngineMetrics(state);
      const dsStats = dataStreamSystem.getStats();
      const activeGrandPlans = sectorManager
        .getMegastructuresInActiveSectors()
        .filter((mg) => mg.currentStage < 4).length;
      const nextCp = matchModeController.getLightRunNextCheckpoint(getLocalPilotId());
      const reactorLoad = upgradeStore.getReactorLoad(state.mode);
      return {
        version: APP_VERSION,
        worldSeed: activeWorldSeed,
        bootReady,
        mode: state.mode,
        activeFormId: controller.activeFormId,
        playing,
        fps: smoothFps,
        frameTimeMs: smoothFrameMs,
        drawCalls: m.drawCalls,
        triangles: m.triangles,
        activeSectors: m.activeSectors,
        registeredShaders: m.registeredShaders,
        runtimeCompiles: m.compileStats.totalRuntimeCompiles,
        prewarmCount: m.compileStats.prewarmCount,
        prewarmTotalMs: m.compileStats.prewarmTotalMs,
        maxCompileMs: m.compileStats.maxCompileMs,
        budgetViolations: m.compileStats.budgetViolations,
        playerPos: {
          x: state.position.x,
          y: state.position.y,
          z: state.position.z,
        },
        yaw: state.yaw,
        speed: state.speed,
        energy: energyPool.energy,
        integrity: controller.integrity,
        surfaceType: state.surfaceType,
        biomeId: m.biomeInfo.id,
        biomeName: m.biomeInfo.displayName,
        activeBolts: boltSystem.activeBoltCount,
        zoom: cameraRig.zoom,
        destroyedStructures: m.dStats.destroyedStructures,
        activeFallingBodies: m.dStats.activeFallingBodies,
        activeShards: m.dStats.activeShards,
        clearedParcels: m.dStats.clearedParcels,
        actorsTotal: m.aStats.total,
        actorsHarvesters: m.aStats.harvesters,
        actorsBuilders: m.aStats.builders,
        actorsEnforcers: m.aStats.enforcers,
        builtStructures: m.aStats.builtStructures,
        quantaCollected: quantaSystem.collectedCount,
        activeQuanta: quantaSystem.activeCount,
        targetingMode: targetingSystem.mode,
        lockedTargetId: targetingSystem.activeTargetId,
        settingsOpen: settingsModal.isOpen,
        changelogOpen: changelogModal.isOpen,
        worldMapOpen: worldMapModal.isOpen,
        fieldGuideOpen: fieldGuideModal.isOpen,
        signalModalOpen: signalModal.isOpen,
        multiplayerModalOpen: multiplayerModal.isOpen,
        remotePilotCount: remotePlayerManager.getActiveCount(),
        netStatus: netSession.getStatus(),
        activeSignalKind: factionSignalSystem.activeSignal?.kind ?? null,
        activeSignalTitle: factionSignalSystem.activeSignal?.title ?? null,
        completedSignals: factionSignalSystem.completedCount,
        syncCandidateKind: latestSyncCandidate?.kind ?? null,
        onboardingStep: onboardingGuide.activeStep,
        liveRelayGates: m.aStats.liveRelayGates,
        destroyedRelayGates: m.aStats.destroyedRelayGates,
        activeDispatches: m.aStats.activeDispatches,
        exploredSectors: worldMapStore.exploredCount,
        totalRicochets: boltSystem.totalRicochets,
        activeMegastructures: sectorManager.getMegastructuresInActiveSectors().length,
        activeGrandPlans,
        graftedAdditions: m.aStats.graftedAdditions,
        activeDataStreams: dsStats.activeStreams,
        totalDataStreamsEmitted: dsStats.totalStreamsEmitted,
        ambientSkyBusPackets: dsStats.ambientPackets,
        unlockedForms: formUnlockStore.getUnlockedList(state.mode),
        activeRelicShrines: sectorManager.getRelicShrinesInActiveSectors().filter((s) => !s.claimed)
          .length,
        activeBlueprintVaults: sectorManager
          .getBlueprintVaultsInActiveSectors()
          .filter((v) => v.live).length,
        activeBeamBounces: beamCutterSystem.lastBounceCount,
        activeShockwaves: seismicCannonSystem.activeShockwaveCount,
        activeRiftPlumes: sectorManager.getRiftRimAnchorsInActiveSectors().length,
        activeElasticBumpers: sectorManager.getElasticBumpersInActiveSectors().length,
        abyssSlingshots: controller.abyssSlingshotCount,
        elasticBounces: controller.elasticBounceCount,
        activeTunnels: sectorManager.getTunnelsInActiveSectors().length,
        activeCenterpieces: sectorManager.getCenterpiecesInActiveSectors().length,
        touchControlsActive: touchControls.isActive(),
        matchMode: matchModeController.getMode(),
        aiPilotCount: isMatchAuthority()
          ? aiPilotSystem.getPilotCount()
          : remotePlayerManager.getRemoteMapPilots().filter((p) => p.isAi).length,
        aiWingmanCount: getActiveLocalWingmen().length,
        lightRunCheckpoint: nextCp ? nextCp.index : null,
        prismCrownCarrierId: matchModeController.getCrownCarrierId(),
        upgradeModalOpen: upgradeModal.isOpen,
        quantaBalance: upgradeStore.getQuanta(state.mode),
        reactorDrainPerSec: reactorLoad.drainPerSec,
        reactorPowered: reactorLoad.powered,
        reactorStandby: reactorLoad.brownOut,
        mirrorPulseCount,
        reassembling: controller.isReassembling,
        reassemblyProgress: state.reassemblyProgress ?? 0,
        activeMusicTrack: audio.getActiveMusicTrack(),
        musicThemeMode: audio.getMusicThemeMode(),
        gameplaySfxMuted: audio.isGameplaySfxMuted(),
        gameplaySfxBusGain: audio.getGameplaySfxBusGain(),
        musicVolume: audio.getMusicVolume(),
        sfxVolume: audio.getSfxVolume(),
        titleCameraShotId: titleCameraDirector.currentShotId,
        matchBriefingActive: matchHud.getActiveBriefing() !== null,
        matchBriefingCountdown: matchHud.getActiveBriefing()?.countdownLabel ?? null,
        objectiveWaypointLabel: matchHud.getLastProjectedWaypoint()?.label ?? null,
        objectiveWaypointOffScreen: matchHud.getLastProjectedWaypoint()?.offScreen ?? false,
        celebrationActive: celebrationBanner.isActive(),
        celebrationTitle: celebrationBanner.getActiveState()?.event.title ?? null,
        celebrationFxActive: celebrationFx.isActive(),
        visiblePoiHudMarkers: poiHudOverlay.getActiveCount(),
        boostDockVisible: boostDock.isVisible(),
        saveLoadModalOpen: saveLoadModal.isOpen(),
      };
    },
  };

  // 9. Main animation loop (live 3D vista runs behind Mode Select overlay and during active play)
  let prevMs = performance.now();

  const frame = (nowMs: number): void => {
    const rawDtMs = Math.max(0.5, nowMs - prevMs);
    prevMs = nowMs;

    const dt = Math.min(MAX_FRAME_DT, rawDtMs * 0.001);
    elapsedSec += dt;

    smoothFrameMs += (rawDtMs - smoothFrameMs) * 0.12;
    smoothFps = 1000 / Math.max(1, smoothFrameMs);

    const activePlay = playing && !controller.isGameOver && !isAnyModalOpen();
    touchControls.updateContext({
      activeFormId: controller.activeFormId,
      modalOpen: !activePlay,
      syncAvailable: activePlay && Boolean(latestSyncCandidate),
      syncLabel: latestSyncCandidate?.label,
    });
    const touch = touchControls.consumeSnapshot();

    mergedInput.forward = input.forward || touch.forward;
    mergedInput.backward = input.backward || touch.backward;
    mergedInput.left = input.left || touch.turnLeft;
    mergedInput.right = input.right || touch.turnRight;
    mergedInput.boost = input.boost || touch.boost || dockBoostHeld;
    mergedInput.jump = input.jump || touch.jump;
    mergedInput.descend = Boolean(input.descend) || touch.descend;
    mergedInput.fire = input.fire || touch.fire;
    mergedInput.steerYawDelta = activePlay ? pendingSteerYawDelta : 0;
    mergedInput.steerPitchDelta = activePlay ? pendingSteerPitchDelta : 0;
    mergedInput.mouseSteerActive = activePlay && rmbSteeringHeld;
    pendingSteerYawDelta = 0;
    pendingSteerPitchDelta = 0;

    prismSplitCooldown = Math.max(0, prismSplitCooldown - dt);
    repulsorNovaCooldown = Math.max(0, repulsorNovaCooldown - dt);

    let state: CycleMotionState;
    if (activePlay) {
      elapsedPlaySec += dt;
      if (
        !controller.isReassembling &&
        controller.integrity > 0 &&
        (controller.mode === 'normal' || controller.mode === 'rogue')
      ) {
        if (controller.mode === 'rogue') {
          rogueDirtySinceManualSave = true;
        }
        autosaveCountdownSec -= dt;
        if (autosaveCountdownSec <= 0) {
          performAutosave('periodic');
        }
      }
      if (!controller.isReassembling) {
        upgradeStore.tickUpkeep(dt, controller.mode);
        syncUpgradeModifiers();
      }
      const anyTouchInput =
        touch.forward ||
        touch.backward ||
        touch.turnLeft ||
        touch.turnRight ||
        touch.boost ||
        touch.jump ||
        touch.descend ||
        touch.fire ||
        touch.lookDeltaX !== 0 ||
        touch.lookDeltaY !== 0 ||
        touch.pinchZoomDelta !== 0;
      if (anyTouchInput) {
        audio.unlock();
      }
      if (touch.forward || touch.backward || touch.turnLeft || touch.turnRight) {
        debugForcedSpeed = null;
      }
      if (touch.lookDeltaX !== 0 || touch.lookDeltaY !== 0) {
        cameraRig.applyLookDelta(touch.lookDeltaX, touch.lookDeltaY);
      }
      if (touch.pinchZoomDelta !== 0) {
        cameraRig.applyZoomWheel(touch.pinchZoomDelta);
        cameraZoomChanged = true;
      }
      if (rmbSteeringHeld) {
        cameraRig.decayLookYawOffset(dt);
      }
      if (debugForcedSpeed !== null) {
        controller.setForwardSpeed(debugForcedSpeed);
      }
      state = controller.update(dt, mergedInput, combatWorldQuery);

      if (!controller.isReassembling) {
        if ((mergedInput.fire || mouseFireHeld) && controller.activeFormId !== 'hover_prism') {
          tryFireActiveWeapon();
        }

        // Overclock: Siege Hover-Tank Repulsor Nova on Space edge
        if (controller.activeFormId === 'siege_monolith' && mergedInput.jump && !prevJumpHeld) {
          triggerSiegeRepulsorNova(state.position);
        }

        // Overclock: Vector Cycle Hard-Light Wake Surge while boosting (<= 7m behind, 35 DPS in 0.25s ticks)
        const liveMods = upgradeStore.getModifiers(controller.mode);
        if (controller.activeFormId === 'cycle' && state.boosting && liveMods.cycleHardlightWake) {
          wakeZapAccum += dt;
          if (wakeZapAccum >= 0.25) {
            wakeZapAccum -= 0.25;
            const wakeDamage = 35 * 0.25;
            const wakeOrigin = state.position.clone().addScaledVector(state.forward, -3.5);
            const wakeActors = actorSystem.getActorsInRadius(wakeOrigin, 5.0);
            let zapped = false;
            for (const a of wakeActors) {
              if (a.role !== 'enforcer') continue;
              const toTarget = a.position.clone().sub(state.position);
              if (toTarget.length() > 7.2 || toTarget.dot(state.forward) > 0.5) continue;
              actorSystem.damageActor(a.actorId, wakeDamage, a.position, toTarget.normalize());
              syncRingFx.triggerWakeSpark(a.position);
              zapped = true;
            }
            if (isPilotCombatEnabled()) {
              for (const pilot of remotePlayerManager.getRemoteMapPilots()) {
                if (!isPilotHostileToLocal(pilot)) continue;
                const pPos = new THREE.Vector3(pilot.x, pilot.y + 1.2, pilot.z);
                const toPilot = pPos.clone().sub(state.position);
                if (toPilot.length() > 7.2 || toPilot.dot(state.forward) > 0.5) continue;
                resolvePilotHitAuthority(
                  pilot.playerId,
                  getLocalPilotId(),
                  'bolt',
                  wakeDamage,
                  false,
                  pPos,
                  toPilot.normalize(),
                );
                syncRingFx.triggerWakeSpark(pPos);
                zapped = true;
              }
            }
            if (zapped) {
              triggerHitConfirm('normal');
              audio.playSfx('ui_chime', { volume: 0.42, playbackRate: 1.65 });
            }
          }
        } else {
          wakeZapAccum = 0;
        }
      }
    } else {
      state = controller.getState();
    }
    prevJumpHeld = mergedInput.jump;

    const activeFormVis = getActiveFormVisual();
    const activeFormDef = getActiveFormDef();

    let titleFocusPos: THREE.Vector3 | null = null;
    if (playing) {
      sectorManager.update(dt, elapsedSec, state.position);
    }
    const formState: CycleMotionState = playing
      ? { ...state, aimYaw: cameraRig.getAimYaw() }
      : state;
    activeFormVis.update(dt, formState, elapsedSec);

    if (playing && controller.isReassembling) {
      const progress = Math.min(1, Math.max(0, state.reassemblyProgress ?? 0));
      const eased = 1 - (1 - progress) * (1 - progress);
      const pulse = 1 + Math.sin(elapsedSec * 22) * 0.035;
      activeFormVis.group.scale.setScalar((0.35 + 0.65 * eased) * pulse);
      reassemblyScanTimer += dt;
      if (reassemblyScanTimer >= 0.9) {
        reassemblyScanTimer -= 0.9;
        syncRingFx.triggerReassemblyScan(state.position, progress);
        audio.playSfx('ui_chime', { volume: 0.52, playbackRate: 0.85 + eased * 0.65 });
      }
    } else {
      reassemblyScanTimer = 0;
      if (activeFormVis.group.scale.x !== 1) {
        activeFormVis.group.scale.setScalar(1);
      }
    }

    remotePlayerManager.update(dt, elapsedSec, nowMs);
    morphEffect.update(dt, elapsedSec);
    elasticSlingshotFx.update(dt, elapsedSec, pipeline.circuitAbyssMaterial);
    syncRingFx.update(dt, elapsedSec);
    celebrationFx.update(dt, elapsedSec);
    celebrationBanner.update(dt);

    // Path 1 — Rare World Relic Shrine proximity absorption (within 8m)
    if (activePlay && !controller.isReassembling) {
      const p = state.position;
      for (const shrine of sectorManager.getRelicShrinesInActiveSectors()) {
        if (shrine.claimed) continue;
        if (formUnlockStore.isSiteClaimed(shrine.spec.shrineId, controller.mode)) {
          sectorManager.markRelicShrineClaimed(shrine.spec.shrineId);
          continue;
        }
        const sp = shrine.spec.position;
        const dist = Math.hypot(p.x - sp[0], p.y + 1.2 - (sp[1] + 3.4), p.z - sp[2]);
        if (dist <= RELIC_SHRINE_ABSORB_RADIUS) {
          sectorManager.markRelicShrineClaimed(shrine.spec.shrineId);
          const unlockRes = formUnlockStore.unlock(
            shrine.spec.formId,
            controller.mode,
            'relic_shrine',
            shrine.spec.shrineId,
          );
          const formDef = formRegistry.get(shrine.spec.formId);
          const shrineOrigin = new THREE.Vector3(sp[0], sp[1] + 4.0, sp[2]);
          morphEffect.trigger(shrineOrigin, shrine.spec.accentHex);
          dataStreamSystem.emitStream(
            shrineOrigin,
            new THREE.Vector3(sp[0], sp[1] + 46.0, sp[2]),
            shrine.spec.accentHex,
            'builder_blueprint',
            1.65,
          );
          audio.playSfx('form_morph', { volume: 0.9 });
          hud.notifyWorldEvent(
            `RELIC ABSORBED · [${formDef.slot}] ${formDef.displayName.toUpperCase()} ${unlockRes.newlyUnlocked ? 'UNLOCKED' : 'RESONATED'}`,
            shrine.spec.accentCss,
          );
          if (unlockRes.newlyUnlocked) {
            triggerFormUnlockCelebration(
              shrine.spec.formId,
              'RELIC ABSORBED',
              state.position,
              shrine.spec.accentHex,
              shrine.spec.accentCss,
            );
          }
          performAutosave('milestone');
        }
      }
    }

    if (playing && controller.isReassembling) {
      const orbitYaw = state.yaw + elapsedSec * 0.65;
      camera.position.set(
        state.position.x + Math.sin(orbitYaw) * 9.5,
        state.position.y + 3.8 + Math.sin(elapsedSec * 1.4) * 0.35,
        state.position.z + Math.cos(orbitYaw) * 9.5,
      );
      camera.lookAt(state.position.x, state.position.y + 1.4, state.position.z);
    } else if (playing) {
      cameraRig.update(dt, state, sectorManager, activeFormVis, activeFormDef);
    } else {
      const titleFrame = applyTitleCameraFrame(dt);
      titleFocusPos = titleFrame.focusAnchor;
    }

    // Form 2 (Hover Prism) continuous mirror-reflecting Beam Cutter
    const firingBeam =
      activePlay &&
      !controller.isReassembling &&
      controller.activeFormId === 'hover_prism' &&
      (mouseFireHeld || mergedInput.fire);
    if (firingBeam !== prevFiringBeam) {
      prevFiringBeam = firingBeam;
      if (netSession.isInRoom()) {
        activeFormVis.getMuzzleWorldPosition(tmpMuzzle);
        cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
        netSession.broadcastWeaponFire(
          firingBeam ? 'beam_start' : 'beam_stop',
          [tmpMuzzle.x, tmpMuzzle.y, tmpMuzzle.z],
          [tmpAimDir.x, tmpAimDir.y, tmpAimDir.z],
          controller.activeFormId,
        );
      }
    }
    let beamAudioActive = false;
    let beamAudioHitting = false;
    let beamAudioBounces = 0;
    if (firingBeam) {
      activeFormVis.getMuzzleWorldPosition(tmpMuzzle);
      cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
      const beamRes = beamCutterSystem.update(
        dt,
        true,
        tmpMuzzle,
        tmpAimOrigin,
        tmpAimDir,
        combatWorldQuery,
        camera.position,
        elapsedSec,
      );
      beamAudioActive = beamRes.active;
      beamAudioHitting = Boolean(beamRes.hit);
      beamAudioBounces = beamRes.bounces;
    } else if (beamCutterSystem.isActive) {
      beamCutterSystem.update(
        dt,
        false,
        tmpMuzzle,
        tmpAimOrigin,
        tmpAimDir,
        combatWorldQuery,
        camera.position,
        elapsedSec,
      );
    }

    if (activePlay && isMatchAuthority()) {
      const localId = getLocalPilotId();
      const crownCarrierId = matchModeController.getCrownCarrierId();
      const remoteHumans = remotePlayerManager.getRemoteMapPilots().filter((p) => !p.isAi);
      const humanPilots: AiWorldPilotTarget[] = [
        {
          pilotId: localId,
          name: netSession.callsign,
          isAi: false,
          x: state.position.x,
          y: state.position.y,
          z: state.position.z,
          vx: state.velocity.x,
          vz: state.velocity.z,
          yaw: state.yaw,
          formId: controller.activeFormId,
          factionId: pledgedFactionId,
          hasCrown: crownCarrierId === localId,
        },
        ...remoteHumans.map((h) => ({
          pilotId: h.playerId,
          name: h.name,
          isAi: false,
          x: h.x,
          y: h.y,
          z: h.z,
          vx: h.vx,
          vz: h.vz,
          yaw: h.yaw,
          formId: h.formId,
          factionId: h.factionId ?? humanFactionById.get(h.playerId) ?? null,
          hasCrown: h.hasCrown,
        })),
      ];

      const relayGates = sectorManager.getRelayGatesInActiveSectors();
      if (elapsedSec - cachedAiStructuresAt >= 0.45) {
        cachedAiStructuresAt = elapsedSec;
        const nextStructs: AiStructureTarget[] = [];
        for (const gate of relayGates) {
          if (!gate.live) continue;
          nextStructs.push({
            id: gate.gateId,
            x: gate.position[0],
            y: gate.position[1],
            z: gate.position[2],
            radius: 7.5,
            factionId: gate.factionId,
          });
        }
        const nearbyDestructibles = sectorManager.getDestructiblesInRadius(state.position, 190);
        let addedStructCount = 0;
        for (const d of nearbyDestructibles) {
          if (addedStructCount >= 32) break;
          if (d.kind === 'relay_gate') continue;
          nextStructs.push({
            id: d.id,
            x: d.position.x,
            y: d.position.y,
            z: d.position.z,
            radius: 6.0,
            factionId:
              d.factionId ??
              biomeToOwnerFaction(sectorManager.getBiomeInfoAt(d.position.x, d.position.z).id),
          });
          addedStructCount++;
        }
        cachedAiStructures = nextStructs;
      }

      const aiEvents = aiPilotSystem.update(dt, {
        seed: activeWorldSeed,
        matchState: matchModeController.exportSnapshot(),
        humanPilots,
        relayGates,
        structures: cachedAiStructures,
        elasticBumpers: sectorManager.getElasticBumpersInActiveSectors().map((b) => b.meta),
        tunnels: sectorManager.getTunnelsInActiveSectors(),
        megastructures: sectorManager.getMegastructuresInActiveSectors(),
        sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
        hasLineOfSight: (from, to) => {
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const dz = to.z - from.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist <= 3.0) return true;
          for (let i = 1; i <= 4; i++) {
            const t = i / 5;
            const mx = from.x + dx * t;
            const my = from.y + dy * t;
            const mz = from.z + dz * t;
            if (my < evalBaseTerrainHeight(mx, mz, activeWorldSeed) - 0.4) {
              return false;
            }
          }
          tmpAiLosDir.set(dx / dist, dy / dist, dz / dist);
          return sectorManager.raycastWalls(from, tmpAiLosDir, Math.max(0.5, dist - 3.5)) === null;
        },
        resolveObstaclePush: (x, y, z, radius) => {
          const pdx = x - state.position.x;
          const pdz = z - state.position.z;
          if (pdx * pdx + pdz * pdz > 220 * 220) return null;
          if (y > evalBaseTerrainHeight(x, z, activeWorldSeed) + 48) return null;
          const push = sectorManager.resolveHorizontalCollision(x, y, z, radius);
          if (!push) return null;
          return { x: x + push.pushX, z: z + push.pushZ, blocked: true };
        },
      });

      for (const m of aiEvents.morphs) {
        if (netSession.isHost()) {
          netSession.broadcastMorph(m.toFormId, m.pos, m.pilotId);
        }
      }
      for (const fire of aiEvents.weaponFires) {
        emitRemoteWeaponVisual(fire.weapon, fire.formId, fire.origin, fire.dir);
        if (netSession.isHost()) {
          netSession.broadcastWeaponFire(
            fire.weapon,
            fire.origin,
            fire.dir,
            fire.formId,
            fire.pilotId,
          );
        }
        if (fire.targetStructureId && fire.damage && fire.damage > 0) {
          const foundTarget = sectorManager.findDestructibleById(fire.targetStructureId);
          if (foundTarget) {
            tmpRemoteOrigin.copy(foundTarget.part.mesh.position);
            tmpRemoteDir.set(fire.dir[0], fire.dir[1], fire.dir[2]);
            if (tmpRemoteDir.lengthSq() < 1e-6) tmpRemoteDir.set(0, 1, 0);
            else tmpRemoteDir.normalize();
            pendingStructureAttackerFaction = fire.attackerFactionId ?? null;
            try {
              destruction.applyHit(
                fire.targetStructureId,
                tmpRemoteOrigin,
                tmpRemoteDir,
                fire.damage,
              );
            } finally {
              pendingStructureAttackerFaction = null;
            }
          }
        }
      }
      for (const bh of aiEvents.bumperHits) {
        sectorManager.triggerElasticBumperDeform(bh.bumperId);
        tmpRemoteOrigin.set(bh.pos[0], bh.pos[1], bh.pos[2]);
        elasticSlingshotFx.triggerBumperBurst(tmpRemoteOrigin, tmpRemoteUp, 0.95);
        if (netSession.isHost()) {
          netSession.sendBumperHit(bh.bumperId, bh.pos);
        }
      }
      for (const ph of aiEvents.pilotHits) {
        tmpRemoteOrigin.set(ph.point[0], ph.point[1], ph.point[2]);
        tmpRemoteDir.set(ph.dir[0], ph.dir[1], ph.dir[2]);
        resolvePilotHitAuthority(
          ph.targetPilotId,
          ph.attackerPilotId,
          ph.weapon,
          ph.damage,
          false,
          tmpRemoteOrigin,
          tmpRemoteDir,
        );
      }

      if (aiPilotSystem.getPilotCount() > 0) {
        syncAiSlotsToRemoteManager();
        if (netSession.isHost()) {
          netSession.sendAiPoseBatch(aiPilotSystem.getAiPoseBatchEntries(), nowMs);
        }
      }

      const matchPilots: MatchPilotInput[] = [
        {
          pilotId: localId,
          name: netSession.callsign,
          isAi: false,
          x: state.position.x,
          y: state.position.y,
          z: state.position.z,
          speed: state.speed,
          formId: controller.activeFormId,
          factionId: pledgedFactionId,
        },
        ...remoteHumans.map((h) => ({
          pilotId: h.playerId,
          name: h.name,
          isAi: false,
          x: h.x,
          y: h.y,
          z: h.z,
          speed: h.speed,
          formId: h.formId,
          factionId: h.factionId ?? humanFactionById.get(h.playerId) ?? null,
        })),
        ...aiPilotSystem.getMatchPilotInputs(),
      ];

      const matchTick = matchModeController.update(dt, {
        pilots: matchPilots,
        relayGates,
        centerpieces: sectorManager.getCenterpiecesInActiveSectors(),
        megastructures: sectorManager.getMegastructuresInActiveSectors(),
      });

      for (const cpEv of matchTick.checkpointsPassed) {
        if (cpEv.pilotId === localId) {
          audio.playSyncPulse(cpEv.finished ? 'signal_complete' : 'handshake');
          hud.notifyWorldEvent(
            cpEv.finished
              ? `LIGHT-RUN FINISHED · ${cpEv.splitSec.toFixed(1)}S`
              : `CHECKPOINT ${cpEv.checkpointIndex + 1}/9 · LAP ${cpEv.lap + 1}`,
            '#2cf6ff',
          );
        }
      }
      if (matchTick.crownClaimedBy !== null) {
        const claimerName =
          matchTick.crownClaimedBy === localId
            ? 'YOU'
            : (aiPilotSystem.getPilot(matchTick.crownClaimedBy)?.name ??
              pilotNameById.get(matchTick.crownClaimedBy) ??
              `PILOT-${matchTick.crownClaimedBy}`);
        audio.playSyncPulse('overcharge');
        hud.notifyWorldEvent(`PRISM CROWN CLAIMED BY ${claimerName.toUpperCase()}`, '#ffbe2e');
      }
      if (matchTick.victoryTriggered) {
        const snapNow = matchModeController.exportSnapshot();
        audio.playSyncPulse('signal_complete');
        hud.notifyWorldEvent(
          `MATCH COMPLETE · WINNER: ${(snapNow.winnerLabel ?? 'DRAW').toUpperCase()}`,
          '#ffbe2e',
        );
      }

      if (netSession.isHost()) {
        const matchDelta = matchModeController.consumeDirtyDelta();
        if (matchDelta) {
          netSession.enqueueHostDelta({
            matchDelta,
            aiPilots: aiPilotSystem.exportMeta(),
          });
        }
      }
    }

    const frameMatchSnap = matchModeController.exportSnapshot();
    const { rivalGateBeacon: frameRivalBeacon } = resolveActiveMatchObjective(frameMatchSnap, state);
    matchModeVisuals.update(dt, elapsedSec, frameMatchSnap, getLocalPilotId(), frameRivalBeacon);

    if (netSession.isInRoom()) {
      const integrityPct =
        controller.maxIntegrity > 0
          ? Math.round((controller.integrity / controller.maxIntegrity) * 100)
          : 100;
      const localId = getLocalPilotId();
      netSession.sendLocalPose(
        {
          formId: controller.activeFormId,
          boosting: state.boosting,
          grounded: state.grounded,
          firingBeam,
          abyssSlingshotActive: Boolean(state.abyssSlingshotActive),
          isGameOver: state.isGameOver,
          hasCrown: matchModeController.getCrownCarrierId() === localId,
          integrityPct,
          x: state.position.x,
          y: state.position.y,
          z: state.position.z,
          vx: state.velocity.x,
          vy: state.velocity.y,
          vz: state.velocity.z,
          yaw: state.yaw,
          pitchAngle: state.pitchAngle ?? 0,
          bankAngle: state.bankAngle,
          aimYaw: cameraRig.getAimYaw(),
        },
        nowMs,
      );
      netSession.tick(nowMs);
    }

    boltSystem.update(
      dt,
      combatWorldQuery,
      camera.position,
      (id, out) => targetingSystem.resolveTargetPosition(id, out),
      targetingSystem.mode === 'homing'
        ? (origin, reflectedDir) => targetingSystem.findRicochetTarget(origin, reflectedDir, 120, 32)
        : undefined,
    );
    seismicCannonSystem.update(dt, combatWorldQuery, elapsedSec);
    destruction.update(dt, sectorManager);
    actorSystem.update(dt, elapsedSec, state.position, activePlay);

    if (activePlay) {
      handleSignalCompletion(
        factionSignalSystem.update(dt, {
          playerPos: state.position,
          sectorManager,
          actorSystem,
          factionSystem,
          worldMapStore,
        }),
      );
    }

    const activeSig = factionSignalSystem.activeSignal;
    const isCourierActive = activePlay && activeSig?.kind === 'data_courier';
    const courierUrgency =
      isCourierActive && activeSig.remainingSec !== null && activeSig.timeLimitSec
        ? 1 - activeSig.remainingSec / activeSig.timeLimitSec
        : 0;
    courierPacketFx.update(
      dt,
      elapsedSec,
      isCourierActive,
      state.position,
      state.yaw,
      courierUrgency,
    );

    latestSyncCandidate = activePlay
      ? findNearestSyncCandidate(
          state.position,
          actorSystem,
          sectorManager,
          factionSystem,
          factionSignalSystem.activeSignal,
          getAiWingmanCandidates(),
        )
      : null;

    if (playing) {
      onboardingGuide.setVisible(true);
      const px = state.position.x;
      const pz = state.position.z;
      const nearMirrorMonolith = sectorManager
        .getMirrorMonolithsInActiveSectors()
        .some((m) => {
          const cx = (m.node.bounds.min.x + m.node.bounds.max.x) * 0.5;
          const cz = (m.node.bounds.min.z + m.node.bounds.max.z) * 0.5;
          return Math.hypot(cx - px, cz - pz) <= 38;
        });
      const nearElasticBumper = sectorManager
        .getElasticBumpersInActiveSectors()
        .some((b) => Math.hypot(b.meta.center[0] - px, b.meta.center[2] - pz) <= 36);
      const nearRelicShrine = sectorManager
        .getRelicShrinesInActiveSectors()
        .some(
          (s) =>
            !s.claimed && Math.hypot(s.spec.position[0] - px, s.spec.position[2] - pz) <= 42,
        );
      onboardingGuide.update({
        elapsedPlaySec,
        speed: state.speed,
        boosting: state.boosting,
        cameraZoomChanged,
        activeFormId: controller.activeFormId,
        unlockedFormCount: formUnlockStore.getUnlockedList(controller.mode).length,
        nearMirrorMonolith,
        nearElasticBumper,
        nearRelicShrine,
        nearFriendlyActorOrGate: latestSyncCandidate !== null,
        modalOpen: isAnyModalOpen(),
      });
    } else {
      onboardingGuide.setVisible(false);
    }

    const activeFocusPos = titleFocusPos ?? state.position;
    const frameAtmo = sectorManager.getBlendedAtmosphere(activeFocusPos.x, activeFocusPos.z);
    dataStreamSystem.update(dt, elapsedSec, activeFocusPos, frameAtmo.auroraColor);
    if (playing) {
      quantaSystem.update(dt, elapsedSec, state.position);
    }
    const liveDeltaLocks = upgradeStore.getModifiers(controller.mode).deltaMaxLocks;
    latestTargetingHud = targetingSystem.update(
      camera,
      state.position,
      boltSystem.speed,
      getAllTargetableEntities(),
      { multiLockCount: controller.activeFormId === 'delta_wing' ? liveDeltaLocks : 1 },
    );
    syncBiomeAndBackdrop(state, activeFocusPos);

    if (
      activePlay &&
      (latestTargetingHud.offscreenThreats.length > 0 || Boolean(latestTargetingHud.locked?.hostile))
    ) {
      lastCombatEventAt = elapsedSec;
    }
    syncAdaptiveMusic(dt, activeFocusPos.x, activeFocusPos.z);

    audio.updateBeamCutterAudio(
      activePlay && beamAudioActive,
      activePlay && beamAudioHitting,
      activePlay ? beamAudioBounces : 0,
      dt,
    );
    audio.updateVehicleHum(
      {
        speed: state.speed,
        maxSpeed: state.maxSpeed,
        boosting: state.boosting,
        grounded: state.grounded,
        active: activePlay,
        formId: state.formId ?? controller.activeFormId,
        altitude: state.altitude ?? 0,
      },
      dt,
    );
    audio.updateRiftHum(
      sectorManager.getNearestRiftDistance(state.position.x, state.position.z),
      activePlay,
    );

    pipeline.render(rawDtMs, elapsedSec);
    updateHudState(state, dt);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
