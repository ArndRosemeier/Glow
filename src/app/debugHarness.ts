import * as THREE from 'three';
import type {
  ActorDamageResult,
  ActorSystem,
  ActorSystemStats,
  AiPilotSystem,
  GridHeatSnapshot,
  HostileActorRole,
  QuantaSystem,
  QuantaTier,
  SyncableActorSnapshot,
} from '../actors/index.ts';
import type { AudioEngine, MusicThemeMode, MusicTrackId } from '../audio/index.ts';
import type {
  DamageResult,
  DestructionStats,
  DestructionSystem,
} from '../destruction/index.ts';
import {
  biomeToOwnerFaction,
  findNearestSyncCandidate,
  type AiWingmanCandidate,
  type AlliedFactionPerks,
  type FactionId,
  type FactionSignalSystem,
  type FactionStandingEntry,
  type FactionSystem,
  type FactionVehicleSpec,
  type SyncCandidate,
  type SyncInteractionState,
} from '../factions/index.ts';
import type {
  CelebrationFx,
  CourierPacketFx,
  DataStreamSystem,
  ElasticSlingshotFx,
  LightRibbonTrap,
  SyncRingFx,
} from '../fx/index.ts';
import {
  computeFastMatchUnlockedForms,
  defaultCoalitionRoomRules,
  sanitizeCoalitionRoomRules,
  type CoalitionRoomRules,
  type GlowNetSession,
  type MatchModeConfig,
  type MatchModeController,
  type MatchModeId,
  type MatchModeSnapshot,
  type MatchModeVisuals,
  type NetConnectionStatus,
  type PilotHitWeaponKind,
  type RemotePlayerManager,
} from '../net/index.ts';
import type {
  SaveSlotSummary,
  SaveWriteResult,
  SaveableGameMode,
} from '../persistence/saveStore.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  VECTOR_CYCLE_FORM_ID,
  type BeamCutterSystem,
  type CameraRig,
  type CycleController,
  type CycleMotionState,
  type DifficultyId,
  type EnergyBoltSystem,
  type EnergyPool,
  type FieldRepairResult,
  type FormOverclockId,
  type FormUnlockStore,
  type GameMode,
  type MorphFlashEffect,
  type MorphResult,
  type OverdriveTriggerResult,
  type PlayerFormDefinition,
  type PlayerFormId,
  type PlayerFormVisual,
  type PlayerInputState,
  type SeismicCannonSystem,
  type SurfaceSample,
  type TargetableEntity,
  type TargetingHudSnapshot,
  type TargetingSystem,
  type TitleCameraDirector,
  type TitleCameraFrame,
  type TitleCameraShotId,
  type UpgradeStore,
  type WorldQuery,
} from '../player/index.ts';
import type { RendererPipeline } from '../render/index.ts';
import {
  formatBoostDockCoreLabel,
  type BoostDockOverlay,
  type CelebrationBanner,
  type CelebrationTier,
  type ChangelogModal,
  type FieldGuideChapterId,
  type FieldGuideModal,
  type GlowHud,
  type HudDensityPreset,
  type HudMultiplayerRoomState,
  type MatchHud,
  type MatchHudWingmanInfo,
  type MatchSelectionConfig,
  type MultiplayerModal,
  type OnboardingGuideOverlay,
  type PoiHudCategory,
  type PoiHudMarkerOverlay,
  type SettingsModal,
  type SettingsStore,
  type SignalModal,
  type TargetingMode,
  type TouchControlsMode,
  type TouchControlsOverlay,
  type UpgradeModal,
  type VehicleHangarModal,
  type VehicleHangarOpenOptions,
  type VehicleHangarStateSnapshot,
  type WorldMapModal,
  type WorldMapStore,
} from '../ui/index.ts';
import { APP_VERSION } from '../version.ts';
import {
  ABYSS_Y,
  evaluateEWHighway,
  evaluateNSHighway,
  isChasmAt,
  isPointInsideTunnelBore,
  type PerimeterBarrierState,
  type SectorManager,
  type SovereignCampaignProgress,
  type SovereignCoreId,
  type SovereignCoreMapSnapshot,
  type SovereignCoreSystem,
  type SovereignDamageResult,
  type SovereignRaidHudSnapshot,
} from '../world/index.ts';
import type { SaveController } from './saveController.ts';

export type ModalKey =
  | 'settings'
  | 'changelog'
  | 'worldMap'
  | 'fieldGuide'
  | 'vehicleHangar'
  | 'signals'
  | 'multiplayer'
  | 'upgrades'
  | 'saveLoad';

export interface GlowDebugStats {
  version: string;
  worldSeed: number;
  bootReady: boolean;
  mode: GameMode;
  activeFormId: PlayerFormId;
  allegianceFaction: FactionId;
  activeVehicleId: string | null;
  activeVehicleName: string;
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
  maxIntegrity: number;
  shield: number;
  maxShield: number;
  surfaceType: SurfaceSample['surfaceType'];
  biomeId: string;
  biomeFactionId: FactionId;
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
  actorsInterceptors: number;
  actorsAegisBastions: number;
  actorsNullReapers: number;
  actorsTotalHostiles: number;
  gridHeat: number;
  gridHeatTier: number;
  builtStructures: number;
  quantaCollected: number;
  activeQuanta: number;
  targetingMode: TargetingMode;
  lockedTargetId: string | null;
  settingsOpen: boolean;
  changelogOpen: boolean;
  worldMapOpen: boolean;
  worldMapZoom: number;
  worldMapPan: { x: number; z: number };
  fieldGuideOpen: boolean;
  vehicleHangarOpen: boolean;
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
  coalitionRules: CoalitionRoomRules;
  aiPilotCount: number;
  aiWingmanCount: number;
  checkpointsHeldByCoalition: { harmonic_pact: number; iron_concord: number };
  nexusSurgeActive: boolean;
  warWave: number;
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
  hudPreset: HudDensityPreset;
  saveLoadModalOpen: boolean;
  overdriveActive: boolean;
  overdriveRemainingSec: number;
  liberatedCoreCount: number;
  totalSovereignCores: number;
  activeSovereignCoreId: SovereignCoreId | null;
  beamActive: boolean;
  groundHeight: number;
  isGameOver: boolean;
  energyDepleted: boolean;
  coreTiers: Record<string, number>;
  arenaHalfExtent: number;
  overheadCeilingAgl: number | null;
  overheadCeilingWorldY: number | null;
  carryingFlag: boolean;
  localEliminated: boolean;
  inMountainTunnel: boolean;
  competitiveWardenCount: number;
  wardenBountyCount: number;
  peacekeeperIds: string[];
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
  openVehicleHangar(opts?: VehicleHangarOpenOptions): void;
  closeVehicleHangar(): void;
  isVehicleHangarOpen(): boolean;
  getVehicleHangarState(): VehicleHangarStateSnapshot;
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
      rules?: Partial<CoalitionRoomRules>;
      pledgedFactionId?: FactionId;
      resetSolo?: boolean;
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
  stageCoalitionGridWarDemo(): {
    matchMode: MatchModeId;
    pledgedFaction: FactionId;
    harmonicCheckpoints: number;
    ironCheckpoints: number;
    flippedCheckpoints: number;
    aiPilotCount: number;
  };
  stageCitadelAssaultDemo(): {
    matchMode: MatchModeId;
    surgePos: { x: number; y: number; z: number };
    surgeActive: boolean;
    aiPilotCount: number;
    unlockedForms: PlayerFormId[];
  };
  setTargetingMode(mode: TargetingMode): void;
  setTouchControlsMode(mode: TouchControlsMode): void;
  setHudPreset(preset: HudDensityPreset): void;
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
    overdriveActive: boolean;
    coreLabel: string;
    quanta: number;
    integrity: number;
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
  getGridHeat(): GridHeatSnapshot;
  setGridHeat(value: number): GridHeatSnapshot;
  spawnHostileArchetype(
    role: HostileActorRole,
    offsetX: number,
    offsetZ: number,
    factionId?: FactionId,
  ): SyncableActorSnapshot;
  getAlliedPerks(): AlliedFactionPerks;
  getLightRibbonTrapStats(): {
    activePointCount: number;
    activeSegmentCount: number;
    cooldownActors: number;
  };
  getSovereignState(): {
    progress: SovereignCampaignProgress;
    activeRaid: SovereignRaidHudSnapshot | null;
    cores: SovereignCoreMapSnapshot[];
  };
  stageSovereignRaid(coreId?: SovereignCoreId): {
    coreId: SovereignCoreId;
    activeRaid: SovereignRaidHudSnapshot | null;
    overdriveActive: boolean;
    quantaBefore: number;
    quantaAfter: number;
    pylonIds: string[];
  };
  damageSovereignTarget(
    targetId: string,
    dmg: number,
    shieldPiercing?: boolean,
  ): SovereignDamageResult;
  triggerOverdrive(): OverdriveTriggerResult;
  triggerFieldRepair(): FieldRepairResult;
  grantQuanta(amount: number): number;
  damagePlayer(
    amount: number,
    source?: 'combat' | 'fall',
  ): { integrity: number; isGameOver: boolean; reassembling: boolean };
  completeReassemblyNow(): { integrity: number; reassembling: boolean };
  unlockAllForms(): PlayerFormId[];
  setDifficulty(id: DifficultyId): DifficultyId;
  getDifficulty(): DifficultyId;
  setAllegiance(factionId: FactionId): FactionId;
  getAllegiance(): FactionId;
  getActiveFactionVehicle(): FactionVehicleSpec | null;
  getRespawnProtectionSec(): number;
  triggerSafeRespawn(): {
    ok: boolean;
    baseName: string;
    position: { x: number; y: number; z: number };
    protectionSec: number;
  };
  hasHostilesNear(radius?: number): boolean;
  damageActor(actorId: string, amount: number): ActorDamageResult;
  getActorStats(): ActorSystemStats;
  getFactionStandings(): FactionStandingEntry[];
  getPerimeterBarrierState(): Readonly<PerimeterBarrierState> | null;
  stageCompetitiveCtfDemo(): {
    mode: MatchModeId;
    arenaHalfExtent: number;
    overheadCeilingAgl: number | null;
    overheadCeilingVisible: boolean;
    carryingFlag: boolean;
    flagSpeedMultiplier: number;
    competitiveWardenCount: number;
    factionNpcCount: number;
  };
  getMatchState(): MatchModeSnapshot;
  getAiPilotStates(): Array<{
    pilotId: number;
    name: string;
    factionId: FactionId;
    hp: number;
    maxHp: number;
    shield: number;
    maxShield: number;
    integrityPct: number;
    derezzed: boolean;
    eliminated: boolean;
    respawnTimerSec: number;
    meshVisible: boolean;
    targetable: boolean;
    x: number;
    y: number;
    z: number;
  }>;
  damageAiPilot(
    pilotId: number,
    amount: number,
  ): {
    pilotId: number;
    hp: number;
    maxHp: number;
    shield: number;
    derezzed: boolean;
    eliminated: boolean;
    respawnTimerSec: number;
    meshVisible: boolean;
    targetable: boolean;
    activeQuantaShards: number;
  } | null;
  getStats(): GlowDebugStats;
}

declare global {
  interface Window {
    __GLOW_DEBUG__?: GlowDebugHook;
  }
}

export interface EngineMetricsSample {
  biomeInfo: { id: string; displayName: string };
  compileStats: {
    totalRuntimeCompiles: number;
    prewarmCount: number;
    prewarmTotalMs: number;
    maxCompileMs: number;
    budgetViolations: number;
  };
  dStats: DestructionStats;
  aStats: ActorSystemStats;
  drawCalls: number;
  triangles: number;
  activeSectors: number;
  registeredShaders: number;
}

export interface GlowDebugContext {
  // Core 3D & world systems
  camera: THREE.PerspectiveCamera;
  pipeline: RendererPipeline;
  skyDomeMesh: THREE.Mesh;
  sectorManager: SectorManager;
  sovereignCoreSystem: SovereignCoreSystem;
  getPerimeterBarrierState?: () => Readonly<PerimeterBarrierState>;
  controller: CycleController;
  cameraRig: CameraRig;
  titleCameraDirector: TitleCameraDirector;
  energyPool: EnergyPool;
  audio: AudioEngine;
  boltSystem: EnergyBoltSystem;
  beamCutterSystem: BeamCutterSystem;
  seismicCannonSystem: SeismicCannonSystem;
  destruction: DestructionSystem;
  actorSystem: ActorSystem;
  quantaSystem: QuantaSystem;
  dataStreamSystem: DataStreamSystem;
  factionSystem: FactionSystem;
  factionSignalSystem: FactionSignalSystem;
  syncInteractionState: SyncInteractionState;
  targetingSystem: TargetingSystem;
  formUnlockStore: FormUnlockStore;
  upgradeStore: UpgradeStore;
  settingsStore: SettingsStore;
  worldMapStore: WorldMapStore;
  morphEffect: MorphFlashEffect;
  elasticSlingshotFx: ElasticSlingshotFx;
  syncRingFx: SyncRingFx;
  courierPacketFx: CourierPacketFx;
  celebrationFx: CelebrationFx;
  lightRibbonTrap: LightRibbonTrap;
  ribbonTrapActorCooldowns: Map<string, number>;
  remotePlayerManager: RemotePlayerManager;
  aiPilotSystem: AiPilotSystem;
  matchModeController: MatchModeController;
  matchModeVisuals: MatchModeVisuals;
  netSession: GlowNetSession;
  saveController: SaveController;
  combatWorldQuery: WorldQuery;

  // UI overlays & modals
  hud: GlowHud;
  matchHud: MatchHud;
  celebrationBanner: CelebrationBanner;
  poiHudOverlay: PoiHudMarkerOverlay;
  onboardingGuide: OnboardingGuideOverlay;
  boostDock: BoostDockOverlay;
  touchControls: TouchControlsOverlay;
  settingsModal: SettingsModal;
  changelogModal: ChangelogModal;
  worldMapModal: WorldMapModal;
  fieldGuideModal: FieldGuideModal;
  vehicleHangarModal: VehicleHangarModal;
  signalModal: SignalModal;
  multiplayerModal: MultiplayerModal;
  upgradeModal: UpgradeModal;

  // Mutable input & scratch references
  input: PlayerInputState;
  mergedInput: PlayerInputState;
  tmpMuzzle: THREE.Vector3;

  // Live state getters & setters
  getActiveWorldSeed: () => number;
  getSpawnPos: () => THREE.Vector3;
  getSpawnYaw: () => number;
  getBootReady: () => boolean;
  isPlaying: () => boolean;
  setPlaying: (v: boolean) => void;
  getElapsedSec: () => number;
  getSmoothFps: () => number;
  getSmoothFrameMs: () => number;
  setDebugForcedSpeed: (v: number | null) => void;
  setDockBoostHeld: (v: boolean) => void;
  getMirrorPulseCount: () => number;
  setDemoRoomPillState: (v: HudMultiplayerRoomState | null) => void;
  getLatestSyncCandidate: () => SyncCandidate | null;
  setLatestSyncCandidate: (v: SyncCandidate | null) => void;
  setLatestTargetingHud: (v: TargetingHudSnapshot) => void;
  getLatestSovereignRaidHud: () => SovereignRaidHudSnapshot | null;
  setLatestSovereignRaidHud: (v: SovereignRaidHudSnapshot | null) => void;
  getDesiredAiPilotCount: () => number;
  setDesiredAiPilotCount: (v: number) => void;
  getPledgedFactionId: () => FactionId;
  getCurrentMatchConfig: () => MatchModeConfig;
  setCurrentMatchConfig: (v: MatchModeConfig) => void;
  setCoalitionHudActive: (v: boolean) => void;

  // Engine helper callbacks
  startMode: (mode: GameMode, opts?: { fresh?: boolean; seed?: number; rollSeed?: boolean }) => void;
  returnToTitleScreen: (opts?: { skipAutosave?: boolean }) => void;
  requestFormMorph: (formId: PlayerFormId, opts?: { free?: boolean }) => MorphResult;
  getActiveFormVisual: () => PlayerFormVisual;
  getActiveFormDef: () => PlayerFormDefinition;
  resolveSafeSurfacePose: (
    sectorManager: SectorManager,
    x: number,
    z: number,
    seed: number,
    referenceY?: number,
  ) => { pos: THREE.Vector3; surface: SurfaceSample };
  resetInputs: () => void;
  closeOtherModals: (keep?: ModalKey) => void;
  isAnyModalOpen: () => boolean;
  tryFireActiveWeapon: () => boolean;
  tryFireShatterSalvo: () => boolean;
  tryExecuteSync: () => { ok: boolean; kind?: string } | null;
  triggerOverdrive: () => OverdriveTriggerResult;
  triggerFieldRepair: () => FieldRepairResult;
  triggerMirrorResonancePulse: (
    point: THREE.Vector3,
    weapon: PilotHitWeaponKind,
  ) => { radius: number; damage: number; kills: number };
  triggerFormUnlockCelebration: (
    formId: PlayerFormId,
    eyebrow: string,
    origin?: THREE.Vector3,
  ) => void;
  applyMatchConfig: (config: MatchSelectionConfig, opts?: { notify?: boolean }) => void;
  buildMatchStartContext: () => Parameters<MatchModeController['startMode']>[1];
  syncAiSlotsToRemoteManager: () => void;
  syncMultiplayerModal: () => void;
  refreshSignalsModal: () => void;
  syncUpgradeModifiers: (opts?: { silent?: boolean }) => void;
  syncUpgradeModal: () => void;
  syncBiomeAndBackdrop: (state: CycleMotionState, focusPos?: THREE.Vector3) => void;
  syncWorldMapFromSectors: () => void;
  updateHudState: (state: CycleMotionState, hudDt?: number) => void;
  updatePoiHudMarkers: (state: CycleMotionState) => void;
  renderTacticalMaps: (state: CycleMotionState) => void;
  applyTitleCameraFrame: (dt: number, options?: { warmupFocus?: boolean }) => TitleCameraFrame;
  sampleEngineMetrics: (state: CycleMotionState) => EngineMetricsSample;
  getAllTargetableEntities: () => TargetableEntity[];
  getAiWingmanCandidates: () => AiWingmanCandidate[];
  getActiveLocalWingmen: () => MatchHudWingmanInfo[];
  getLocalPilotId: () => number;
  isMatchAuthority: () => boolean;
  getRespawnProtectionSec: () => number;
  triggerSafeRespawn: () => {
    ok: boolean;
    baseName: string;
    position: { x: number; y: number; z: number };
    protectionSec: number;
  };
  resolvePilotHitAuthority: (
    targetPilotId: number,
    attackerPilotId: number,
    weapon: PilotHitWeaponKind,
    damage: number,
    bankShot: boolean,
    hitPoint: THREE.Vector3,
    direction: THREE.Vector3,
  ) => void;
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

/**
 * Installs `window.__GLOW_DEBUG__` staging & telemetry hooks. Dynamically imported only in
 * dev, Playwright (`navigator.webdriver`), or `?debug` sessions so production bundles stay lean.
 */
export function installGlowDebugHarness(ctx: GlowDebugContext): void {
  const {
    camera,
    pipeline,
    skyDomeMesh,
    sectorManager,
    sovereignCoreSystem,
    controller,
    cameraRig,
    titleCameraDirector,
    energyPool,
    audio,
    boltSystem,
    beamCutterSystem,
    seismicCannonSystem,
    destruction,
    actorSystem,
    quantaSystem,
    dataStreamSystem,
    factionSystem,
    factionSignalSystem,
    syncInteractionState,
    targetingSystem,
    formUnlockStore,
    upgradeStore,
    settingsStore,
    worldMapStore,
    morphEffect,
    elasticSlingshotFx,
    syncRingFx,
    courierPacketFx,
    celebrationFx,
    lightRibbonTrap,
    ribbonTrapActorCooldowns,
    remotePlayerManager,
    aiPilotSystem,
    matchModeController,
    matchModeVisuals,
    netSession,
    saveController,
    combatWorldQuery,
    hud,
    matchHud,
    celebrationBanner,
    poiHudOverlay,
    onboardingGuide,
    boostDock,
    touchControls,
    settingsModal,
    changelogModal,
    worldMapModal,
    fieldGuideModal,
    vehicleHangarModal,
    signalModal,
    multiplayerModal,
    upgradeModal,
    input,
    mergedInput,
    tmpMuzzle,
  } = ctx;

  const setDebugModalOpen = (
    except: ModalKey,
    open: boolean,
    modal: { open(): void; close(): void },
    beforeOpen?: () => void,
  ): void => {
    if (open) {
      ctx.closeOtherModals(except);
      beforeOpen?.();
      modal.open();
    } else {
      modal.close();
    }
    const isMinimalHud = settingsStore.get().hudPreset === 'minimal';
    onboardingGuide.setVisible(!ctx.isAnyModalOpen() && !isMinimalHud);
    boostDock.setVisible(
      ctx.isPlaying() &&
        !controller.isGameOver &&
        !ctx.isAnyModalOpen() &&
        !controller.isReassembling &&
        !isMinimalHud,
    );
    ctx.updatePoiHudMarkers(controller.getState());
  };

  const openExclusiveDebugModal = (except: ModalKey, openFn: () => void): void => {
    ctx.closeOtherModals(except);
    openFn();
    onboardingGuide.setVisible(!ctx.isAnyModalOpen());
    boostDock.setVisible(false);
    ctx.updatePoiHudMarkers(controller.getState());
  };

  const hook: GlowDebugHook = {
    startMode: (mode: GameMode, opts?: { fresh?: boolean; seed?: number; rollSeed?: boolean }) => {
      ctx.startMode(mode, opts);
    },
    returnToTitle: () => {
      ctx.returnToTitleScreen();
    },
    morphForm: (formId: PlayerFormId, free = true) => {
      const res = ctx.requestFormMorph(formId, { free });
      const state = controller.getState();
      const vis = ctx.getActiveFormVisual();
      vis.update(0, state, ctx.getElapsedSec());
      cameraRig.update(0, state, sectorManager, vis, ctx.getActiveFormDef());
      ctx.updateHudState(state);
      return res;
    },
    teleportTo: (x: number, z: number, yaw?: number, referenceY?: number) => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      sectorManager.warmupAround(x, z, 2);
      const { pos, surface } = ctx.resolveSafeSurfacePose(
        sectorManager,
        x,
        z,
        ctx.getActiveWorldSeed(),
        referenceY,
      );
      controller.teleport(pos, yaw ?? controller.yaw, surface);
      const activeVis = ctx.getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      seismicCannonSystem.reset();
      cameraRig.reset();

      const state = controller.getState();
      activeVis.update(0, state, ctx.getElapsedSec());
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(state);
      ctx.updateHudState(state);
    },
    setZoom: (level: number) => {
      cameraRig.setZoomImmediate(level);
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      skyDomeMesh.position.copy(camera.position);
      ctx.updateHudState(state);
    },
    setForwardSpeed: (speed: number) => {
      ctx.setDebugForcedSpeed(speed > 0 ? speed : null);
      controller.setForwardSpeed(speed);
    },
    fireBolt: () => ctx.tryFireActiveWeapon(),
    setTelemetryVisible: (visible: boolean) => {
      settingsStore.update({ showTelemetry: visible });
      ctx.updateHudState(controller.getState());
    },
    setSettingsOpen: (open: boolean) => setDebugModalOpen('settings', open, settingsModal),
    setChangelogOpen: (open: boolean) => setDebugModalOpen('changelog', open, changelogModal),
    setWorldMapOpen: (open: boolean) => {
      if (open) {
        ctx.closeOtherModals('worldMap');
        const pos = controller.getState().position;
        ctx.syncWorldMapFromSectors();
        factionSignalSystem.syncToWorldMap(worldMapStore);
        worldMapModal.open(pos.x, pos.z);
        ctx.renderTacticalMaps(controller.getState());
      } else {
        worldMapModal.close();
      }
      onboardingGuide.setVisible(!ctx.isAnyModalOpen());
      ctx.updatePoiHudMarkers(controller.getState());
    },
    setFieldGuideOpen: (open: boolean) => setDebugModalOpen('fieldGuide', open, fieldGuideModal),
    openFieldGuideChapter: (id: FieldGuideChapterId) =>
      openExclusiveDebugModal('fieldGuide', () => fieldGuideModal.openChapter(id)),
    openVehicleHangar: (opts?: VehicleHangarOpenOptions) =>
      openExclusiveDebugModal('vehicleHangar', () => vehicleHangarModal.open(opts)),
    closeVehicleHangar: () => setDebugModalOpen('vehicleHangar', false, vehicleHangarModal),
    isVehicleHangarOpen: () => vehicleHangarModal.isOpen,
    getVehicleHangarState: () => vehicleHangarModal.getState(),
    setSignalModalOpen: (open: boolean) =>
      setDebugModalOpen('signals', open, signalModal, () => ctx.refreshSignalsModal()),
    setMultiplayerModalOpen: (open: boolean) =>
      setDebugModalOpen('multiplayer', open, multiplayerModal, () => ctx.syncMultiplayerModal()),
    setUpgradeModalOpen: (open: boolean) =>
      setDebugModalOpen('upgrades', open, upgradeModal, () => ctx.syncUpgradeModal()),
    stageSubroutinesModalDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      if (controller.mode !== 'normal') {
        ctx.startMode('normal');
      } else {
        hud.hideModeSelect();
        hud.hideGameOver();
        ctx.setPlaying(true);
      }

      // Ensure rich permanent unlocks + live Quanta reserve with unlocked forms
      formUnlockStore.unlock('hover_prism', 'normal', 'relic_shrine', 'demo_shrine_prism');
      formUnlockStore.unlock('delta_wing', 'normal', 'blueprint_vault', 'demo_vault_delta');
      formUnlockStore.unlock('siege_monolith', 'normal', 'faction_gift', 'demo_gift_siege');
      upgradeStore.resetNormalProgress();
      upgradeStore.addQuanta(1625, 'normal');
      upgradeStore.setCoreTier('flux_capacitor', 2, 'normal');
      upgradeStore.setCoreTier('prism_resonance', 2, 'normal');
      upgradeStore.setCoreTier('prism_resonance', 3, 'normal');
      upgradeStore.setCoreTier('kinetic_overdrive', 2, 'normal');
      upgradeStore.setCoreTier('aegis_lattice', 1, 'normal');
      upgradeStore.setOverclock('cycle_twin_bolt', true, 'normal');
      upgradeStore.setOverclock('prism_refraction_split', true, 'normal');
      upgradeStore.setOverclock('delta_storm_salvo', true, 'normal');
      upgradeStore.setOverclock('siege_seismic_aftershock', false, 'normal');
      ctx.syncUpgradeModifiers({ silent: true });

      setDebugModalOpen('upgrades', true, upgradeModal, () => ctx.syncUpgradeModal());
      ctx.updateHudState(controller.getState());
      const load = upgradeStore.getReactorLoad('normal');
      return {
        upgradeModalOpen: upgradeModal.isOpen,
        quantaBalance: upgradeStore.getQuanta('normal'),
        drainPerSec: load.drainPerSec,
        loadMultiplier: load.loadMultiplier,
      };
    },
    stageMirrorResonanceAndQuantaDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      ctx.setPlaying(true);

      ctx.requestFormMorph('cycle', { free: true });
      upgradeStore.addQuanta(520, controller.mode);
      upgradeStore.setCoreTier('prism_resonance', 2, controller.mode);
      upgradeStore.setCoreTier('prism_resonance', 3, controller.mode);
      ctx.syncUpgradeModifiers({ silent: true });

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
      hook.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.76);

      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());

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
      const pulse = ctx.triggerMirrorResonancePulse(pulsePoint, 'bolt');
      for (let i = 0; i < 10; i++) {
        syncRingFx.update(0.022, elapsedSec + i * 0.022);
        quantaSystem.update(0.022, elapsedSec + i * 0.022, new THREE.Vector3(9999, 0, 9999));
      }
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

      return {
        mirrorId: chosen.node.id,
        mirrorPulseCount: ctx.getMirrorPulseCount(),
        pulseRadius: pulse.radius,
        pulseDamage: pulse.damage,
        quantaTiers: quantaSystem.getActiveTierCounts(),
      };
    },
    stageNormalBaseReassemblyDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      ctx.startMode('normal');
      ctx.requestFormMorph('cycle', { free: true });

      // Seed active Quanta + modules so Normal derezz visibly strips Quanta -> 0 & Standby
      upgradeStore.addQuanta(180, 'normal');
      upgradeStore.setCoreTier('flux_capacitor', 2, 'normal');
      upgradeStore.setCoreTier('prism_resonance', 2, 'normal');
      ctx.syncUpgradeModifiers({ silent: true });

      // Trigger real Normal-mode derezz -> full Quanta strip + 4.5s Base Reassembly
      controller.applyDamage(9999);
      // Advance 2.1s into the 4.5s Base Reassembly so the holographic progress bar & scan rings pop cleanly!
      for (let i = 0; i < 42; i++) {
        controller.update(0.05, mergedInput, combatWorldQuery);
      }
      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      const progress = st.reassemblyProgress ?? 0;
      syncRingFx.triggerReassemblyScan(st.position, progress);
      for (let i = 0; i < 6; i++) {
        syncRingFx.update(0.025, elapsedSec + i * 0.025);
      }
      const activeVis = ctx.getActiveFormVisual();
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
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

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
      ctx.updateHudState(controller.getState());
    },
    setTouchControlsMode: (mode: TouchControlsMode) => {
      settingsStore.update({ touchControls: mode });
      const candidate = ctx.getLatestSyncCandidate();
      touchControls.updateContext({
        activeFormId: controller.activeFormId,
        modalOpen: !ctx.isPlaying() || controller.isGameOver || ctx.isAnyModalOpen(),
        syncAvailable: Boolean(candidate),
        syncLabel: candidate?.label,
      });
      ctx.updateHudState(controller.getState());
    },
    setHudPreset: (preset: HudDensityPreset) => {
      settingsStore.update({ hudPreset: preset });
      ctx.updateHudState(controller.getState());
    },
    cycleTargetLock: () => {
      const picked = targetingSystem.cycleTabLock(
        camera,
        controller.getState().position,
        ctx.getAllTargetableEntities(),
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
      ctx.updateHudState(state);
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
      hook.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.78);

      const staged = actorSystem.stageRelayGateDispatchDemo(targetGate.gateId);
      if (!staged) return null;

      // Tab-lock onto the Relay Gate so its target bracket & HP bar appear crisply
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      const targets = actorSystem.getTargetableActors();
      targetingSystem.update(camera, state.position, boltSystem.speed, targets);
      for (let i = 0; i < targets.length; i++) {
        const locked = targetingSystem.cycleTabLock(camera, state.position, targets);
        if (locked?.id === staged.gateId) break;
      }
      ctx.setLatestTargetingHud(
        targetingSystem.update(camera, state.position, boltSystem.speed, targets),
      );
      ctx.updateHudState(state);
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
      hook.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.76);
      settingsStore.update({ targetingMode: 'manual' });

      const state = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, state, ctx.getElapsedSec());
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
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
      ctx.updateHudState(state);

      return {
        mirrorId: chosen.node.id,
        mirrorPos: { x: center.x, y: center.y, z: center.z },
        fired,
      };
    },
    stageHoverPrismBeamDemo: () => {
      ctx.resetInputs();
      let mirrors = sectorManager.getMirrorMonolithsInActiveSectors();
      if (mirrors.length === 0) {
        sectorManager.warmupAround(-320, -320, 1);
        mirrors = sectorManager.getMirrorMonolithsInActiveSectors();
      }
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
          probeDir
            .set(
              c.x - vx,
              Math.max(hoverY + 0.4, candidate.node.bounds.min.y + 6.5) - hoverY,
              c.z - vz,
            )
            .normalize();
          const frontHit = sectorManager.raycast(probeOrigin, probeDir, dist + 8);
          if (
            !frontHit ||
            frontHit.surfaceClass !== 'mirror' ||
            frontHit.structureId !== candidate.node.id
          ) {
            continue;
          }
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
      hook.teleportTo(bestX, bestZ, aimYaw);
      settingsStore.update({ targetingMode: 'manual', showTelemetry: false });
      ctx.requestFormMorph('hover_prism', { free: true });
      const surf = sectorManager.sampleSurface(bestX, bestZ);
      controller.position.set(bestX, surf.height + 4.4, bestZ);
      controller.velocity.set(0, 0, 0);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.88);

      const elapsedSec = ctx.getElapsedSec();
      const state = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0.016, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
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
      ctx.updateHudState(state);

      return {
        mirrorId: chosen.node.id,
        beamActive: beamCutterSystem.isActive,
        bounces: beamCutterSystem.lastBounceCount,
      };
    },
    stageDeltaWingFlightDemo: () => {
      ctx.resetInputs();
      sectorManager.warmupAround(0, 12, 2);
      settingsStore.update({
        targetingMode: 'homing',
        showTelemetry: false,
      });
      const surface = sectorManager.sampleSurface(0, 12);
      const flightPos = new THREE.Vector3(0, surface.height + 34, 12);
      ctx.requestFormMorph('delta_wing', { free: true });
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
      const elapsedSec = ctx.getElapsedSec();
      const activeVis = ctx.getActiveFormVisual();
      for (let i = 0; i < 16; i++) {
        const st = controller.update(0.02, bankInput, combatWorldQuery);
        activeVis.update(0.02, st, elapsedSec + i * 0.02);
        cameraRig.update(0.02, st, sectorManager, activeVis, ctx.getActiveFormDef());
      }

      const st = controller.getState();
      ctx.setLatestTargetingHud(
        targetingSystem.update(
          camera,
          st.position,
          boltSystem.speed,
          actorSystem.getTargetableActors(),
          { multiLockCount: 3 },
        ),
      );
      energyPool.reset();
      const salvoFired = ctx.tryFireShatterSalvo();
      for (let i = 0; i < 4; i++) {
        boltSystem.update(0.016, combatWorldQuery, camera.position);
      }
      ctx.updateHudState(st);

      return {
        altitude: controller.altitude,
        salvoFired,
        activeBolts: boltSystem.activeBoltCount,
      };
    },
    stageSiegeShockwaveDemo: () => {
      ctx.resetInputs();
      sectorManager.warmupAround(-320, -320, 1);
      settingsStore.update({ showTelemetry: false });
      const mega = sectorManager
        .getMegastructuresInActiveSectors()
        .find((m) => m.sx === -2 && m.sz === -2);
      const targetPos = mega
        ? new THREE.Vector3(mega.center[0] + 10, mega.center[1], mega.center[2] + 10)
        : new THREE.Vector3(14, 0, 14);
      const vantageX = targetPos.x + 16;
      const vantageZ = targetPos.z + 18;
      const aimYaw = Math.atan2(-(targetPos.x - vantageX), -(targetPos.z - vantageZ));

      ctx.requestFormMorph('siege_monolith', { free: true });
      hook.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.84);

      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0.016, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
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
      ctx.updateHudState(st);

      return {
        fired,
        activeShockwaves: seismicCannonSystem.activeShockwaveCount,
        destroyedStructures: destruction.getStats().destroyedStructures,
      };
    },
    stageRelicAndVaultDemo: () => {
      ctx.resetInputs();
      settingsStore.update({ showTelemetry: false });
      // Ensure nearest curated Relic Shrine (-1, -1) is visible and unclaimed for close-up inspection
      sectorManager.warmupAround(-160, -160, 1);
      const shrines = sectorManager.getRelicShrinesInActiveSectors();
      const shrine = shrines.find((s) => s.spec.sx === -1 && s.spec.sz === -1) ?? shrines[0] ?? null;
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
        ctx.requestFormMorph('cycle', { free: true });
        hook.teleportTo(vx, vz, aimYaw);
        cameraRig.setZoomImmediate(0.74);
        const st = controller.getState();
        ctx.updateHudState(st);
        return {
          shrineId: shrine.spec.shrineId,
          vaultId: vault ? vault.vaultId : null,
          position: { x: sx, y: shrine.spec.position[1], z: sz },
        };
      }

      const vx = vault!.position[0] + 15;
      const vz = vault!.position[2] + 17;
      const aimYaw = Math.atan2(-(vault!.position[0] - vx), -(vault!.position[2] - vz));
      hook.teleportTo(vx, vz, aimYaw);
      cameraRig.setZoomImmediate(0.76);
      ctx.updateHudState(controller.getState());
      return {
        shrineId: null,
        vaultId: vault!.vaultId,
        position: { x: vault!.position[0], y: vault!.position[1], z: vault!.position[2] },
      };
    },
    stageRiftUpdraftDemo: () => {
      ctx.resetInputs();
      ctx.setDebugForcedSpeed(null);
      settingsStore.update({ showTelemetry: false });

      const activeWorldSeed = ctx.getActiveWorldSeed();
      const rift = findNearestRiftCell(activeWorldSeed);
      if (!rift) return null;
      const { x: riftX, z: riftZ } = rift;

      sectorManager.warmupAround(riftX, riftZ, 2);
      const anchors = sectorManager.getRiftRimAnchorsInActiveSectors();
      if (anchors.length === 0) return null;

      // Pick the anchor closest to the discovered rift cell and stand back 68m on solid ground looking at the 18-26m plumes
      anchors.sort(
        (a, b) => Math.hypot(a.x - riftX, a.z - riftZ) - Math.hypot(b.x - riftX, b.z - riftZ),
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
      ctx.requestFormMorph('cycle', { free: true });
      hook.teleportTo(vantageX, vantageZ, aimYaw);
      cameraRig.setZoomImmediate(0.84);
      const st = controller.getState();
      ctx.updateHudState(st);
      return {
        riftAnchorCount: anchors.length,
        vantageDist: Math.hypot(vantageX - focus.x, vantageZ - focus.z),
        target: { x: focus.x, y: focus.y, z: focus.z },
      };
    },
    stageAbyssTrampolineJetDemo: () => {
      ctx.resetInputs();
      ctx.setDebugForcedSpeed(null);
      settingsStore.update({ showTelemetry: false });

      const rift = findNearestRiftCell(ctx.getActiveWorldSeed());
      if (!rift) return null;
      const { x: riftX, z: riftZ } = rift;

      sectorManager.warmupAround(riftX, riftZ, 2);
      const rim = sectorManager.findNearestSolidRim(riftX, riftZ);
      const impactPos = new THREE.Vector3(riftX, ABYSS_Y + 0.5, riftZ);
      const dirX = rim ? (rim.x - riftX) / Math.max(1, rim.dist) : 0;
      const dirZ = rim ? (rim.z - riftZ) / Math.max(1, rim.dist) : -1;
      const launchVel = new THREE.Vector3(dirX * 22, 76, dirZ * 22);

      // Fire Stage 1 deformation dip + Stage 2 violent surge peak & Plasma Jet Column at peak bloom (t ~ 0.40s)
      const elapsedSec = ctx.getElapsedSec();
      elasticSlingshotFx.reset(pipeline.circuitAbyssMaterial);
      elasticSlingshotFx.triggerAbyssCharge(impactPos, pipeline.circuitAbyssMaterial);
      elasticSlingshotFx.triggerAbyssJet(impactPos, launchVel);
      for (let i = 0; i < 10; i++) {
        elasticSlingshotFx.update(0.04, elapsedSec + i * 0.04, pipeline.circuitAbyssMaterial);
      }

      // Position Cycle soaring directly above the chasm (strictly over abyss so bedrock rescue never triggers)
      // while the 3P camera orbits ~14m outside the narrow 3.8m Plasma Jet looking down at Cycle + Jet + deformed floor!
      ctx.requestFormMorph('cycle', { free: true });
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
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0.016, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

      return {
        chasmPoint: { x: impactPos.x, y: impactPos.y, z: impactPos.z },
        waveActive: elasticSlingshotFx.isAbyssWaveActive,
        jetActive: elasticSlingshotFx.isAbyssJetActive,
        playerY: controller.position.y,
      };
    },
    stageElasticBumperDemo: () => {
      ctx.resetInputs();
      ctx.setDebugForcedSpeed(null);
      settingsStore.update({ showTelemetry: false });
      sectorManager.warmupAround(-480, -480, 1);

      const bumpers = sectorManager.getElasticBumpersInActiveSectors();
      const hero = bumpers.find((b) => b.meta.sx === -3 && b.meta.sz === -3) ?? bumpers[0];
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
      ctx.requestFormMorph('cycle', { free: true });
      hook.teleportTo(startX, startZ, intoYaw, cy + 0.5);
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
      const elapsedSec = ctx.getElapsedSec();
      const activeVis = ctx.getActiveFormVisual();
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
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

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
      const mega = list.find((m) => m.sx === targetSx && m.sz === targetSz) ?? list[0];
      if (!mega || mega.portalEntries.length === 0) return null;

      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();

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
      const activeVis = ctx.getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.68);

      const state = controller.getState();
      activeVis.update(0, state, ctx.getElapsedSec());
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(state);
      ctx.updateHudState(state);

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
      const mega = hook.teleportToMegastructureInterior(targetSx, targetSz, false);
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
        const res = destruction.applyHit(col.spec.id, col.mesh.position.clone(), dir, 220, {
          source: 'environment',
        });
        if (res.destroyed) {
          blastedColumns++;
          totalCascaded += res.cascadedCount;
        }
      }
      ctx.updateHudState(controller.getState());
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
      hook.teleportTo(vx, vz, aimYaw);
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
      dataStreamSystem.update(0.32, ctx.getElapsedSec() + 0.32, state.position, atmo.auroraColor);
      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      ctx.updateHudState(state);

      return staged;
    },
    teleportToTunnel: (targetSx = -1, targetSz = 0) => {
      ctx.requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 1);
      const tunnels = sectorManager.getTunnelsInActiveSectors();
      const tunnel = tunnels.find((t) => t.sx === targetSx && t.sz === targetSz) ?? tunnels[0];
      if (!tunnel) return null;

      const activeWorldSeed = ctx.getActiveWorldSeed();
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

      hook.teleportTo(px, pz, aimYaw, curEv.height);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.62);
      ctx.setDebugForcedSpeed(48);
      controller.setForwardSpeed(48);
      settingsStore.update({ showTelemetry: false });

      const surf = sectorManager.sampleSurface(px, pz, curEv.height, 1.5);
      const ceil = sectorManager.sampleCeiling(px, surf.height, pz, 0.85, 22.0);
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      ctx.updateHudState(state);

      return {
        tunnelId: tunnel.id,
        length: Math.round(tunnel.length),
        headroomM: ceil ? Number((ceil.height - surf.height).toFixed(2)) : 0,
        surfaceType: surf.surfaceType,
      };
    },
    teleportToCenterpiece: (targetSx = 1, targetSz = -2) => {
      ctx.requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });
      sectorManager.warmupAround(targetSx * 160, targetSz * 160, 2);
      const centerpieces = sectorManager.getCenterpiecesInActiveSectors();
      const cp =
        centerpieces.find((c) => c.sx === targetSx && c.sz === targetSz) ?? centerpieces[0];
      if (!cp) return null;

      // Pick an unobstructed wide-open panoramic vista ~230m away facing the colossal 208m ring face-on!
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
      hook.teleportTo(vx, vz, aimYaw);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.86);
      // Tilt camera pitch upward (~17 deg) so the full 174m-tall broken halo ring commands the skyline!
      cameraRig.onMouseMove(0, -96, true);
      ctx.setDebugForcedSpeed(32);
      controller.setForwardSpeed(32);
      settingsStore.update({ showTelemetry: false });

      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      ctx.updateHudState(state);

      return {
        centerpieceId: cp.id,
        kind: cp.kind,
        label: cp.label,
        peakHeight: cp.peakHeight,
        vantageDist: Math.round(Math.hypot(cp.center[0] - vx, cp.center[2] - vz)),
      };
    },
    stageSyncAndSignalDemo: () => {
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDebugForcedSpeed(null);
      settingsStore.update({ showTelemetry: false });
      ctx.requestFormMorph(VECTOR_CYCLE_FORM_ID, { free: true });

      // Warm up Weaver territory and pick a live Relay Gate to frame an unmistakable [E] Sync + Signal tableau
      sectorManager.warmupAround(-320, -320, 1);
      const gates = sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
      const anchorGate = gates[0];
      const basePos = anchorGate
        ? new THREE.Vector3(
            anchorGate.position[0] + 18,
            anchorGate.position[1],
            anchorGate.position[2] + 22,
          )
        : new THREE.Vector3(0, 0, 24);
      const aimYaw = anchorGate
        ? Math.atan2(-(anchorGate.position[0] - basePos.x), -(anchorGate.position[2] - basePos.z))
        : 0;

      hook.teleportTo(basePos.x, basePos.z, aimYaw);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.8);
      factionSystem.reset();
      actorSystem.reset(false);
      syncRingFx.reset();
      syncInteractionState.reset();
      factionSignalSystem.reset(worldMapStore);
      energyPool.reset();

      const elapsedSec = ctx.getElapsedSec();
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
      const preferredOffer = offers.find((o) => o.kind === 'data_courier') ?? offers[0] ?? null;
      if (preferredOffer) {
        factionSignalSystem.acceptSignal(preferredOffer, elapsedSec);
        factionSignalSystem.syncToWorldMap(worldMapStore);
      }

      // Trigger [E] Builder Overcharge -> emits 90° orthogonal data stream, expanding gold-cyan sync rings, +12 Standing
      const syncRes = ctx.tryExecuteSync();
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

      const candidate = findNearestSyncCandidate(
        state.position,
        actorSystem,
        sectorManager,
        factionSystem,
        factionSignalSystem.activeSignal,
      );
      ctx.setLatestSyncCandidate(candidate);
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
        nearFriendlyActorOrGate: candidate !== null,
        modalOpen: false,
      });

      cameraRig.update(0, state, sectorManager, ctx.getActiveFormVisual(), ctx.getActiveFormDef());
      ctx.updateHudState(state);

      return {
        builderId: spawnedBuilder.id,
        overchargeOk: Boolean(syncRes?.ok),
        activeSignalTitle: factionSignalSystem.activeSignal?.title ?? null,
        activeSignalKind: factionSignalSystem.activeSignal?.kind ?? null,
        syncPrompt: candidate?.promptText ?? null,
        onboardingStep: onboardingGuide.activeStep,
        syncRingsActive: syncRingFx.activeCount,
      };
    },
    setMatchMode: (mode, opts) => {
      const baseRules = defaultCoalitionRoomRules(mode);
      const nextRules = sanitizeCoalitionRoomRules({
        ...baseRules,
        ...opts?.rules,
        campaignStyle: mode,
      });
      ctx.applyMatchConfig(
        {
          rules: nextRules,
          pledgedFactionId: opts?.pledgedFactionId ?? ctx.getPledgedFactionId(),
        },
        { notify: !opts?.resetSolo },
      );
      if (opts?.resetSolo) {
        ctx.setCoalitionHudActive(false);
        matchHud.dismissBriefing();
      }
      ctx.updateHudState(controller.getState());
    },
    setAiPilotCount: (count: number) => {
      const nextCount = Math.max(0, Math.min(6, Math.floor(count)));
      ctx.setDesiredAiPilotCount(nextCount);
      const p = controller.getState().position;
      aiPilotSystem.setPilotCount(nextCount, { x: p.x, z: p.z }, ctx.getActiveWorldSeed());
      ctx.syncAiSlotsToRemoteManager();
      ctx.syncMultiplayerModal();
      ctx.updateHudState(controller.getState());
      return aiPilotSystem.getPilotCount();
    },
    stageRemotePilotsDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      ctx.setPlaying(true);

      const activeWorldSeed = ctx.getActiveWorldSeed();
      const spawnPos = ctx.getSpawnPos();
      const spawnYaw = ctx.getSpawnYaw();

      // Clear autonomous AI pilots during the pure 3-human Co-Op remote pilot shot
      ctx.setDesiredAiPilotCount(0);
      aiPilotSystem.setPilotCount(0);
      const nextRules = sanitizeCoalitionRoomRules({
        campaignStyle: 'grid_war',
        combatRule: 'coop_alliance',
        unlockRule: 'all_unlocked',
        aiBackfill: 'humans_only',
      });
      const nextCfg: MatchModeConfig = {
        mode: 'grid_war',
        rules: nextRules,
        durationSec: 0,
        seed: activeWorldSeed,
      };
      ctx.setCurrentMatchConfig(nextCfg);
      ctx.setCoalitionHudActive(false);
      matchModeController.startMode(nextCfg, ctx.buildMatchStartContext());

      ctx.requestFormMorph('cycle', { free: true });
      sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
      const { pos: localPos, surface: localSurf } = ctx.resolveSafeSurfacePose(
        sectorManager,
        spawnPos.x,
        spawnPos.z,
        activeWorldSeed,
        spawnPos.y,
      );
      controller.teleport(localPos, spawnYaw, localSurf);
      const activeVis = ctx.getActiveFormVisual();
      activeVis.resetTrail();
      boltSystem.reset();
      beamCutterSystem.reset();
      seismicCannonSystem.reset();
      morphEffect.reset();
      syncRingFx.reset();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.78);

      ctx.setDemoRoomPillState({
        roomCode: 'K7Q2ZP',
        isHost: false,
        playerCount: 4,
        maxPlayers: 8,
      });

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
      const elapsedSec = ctx.getElapsedSec();
      for (let i = 1; i <= 5; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, baseNowMs + i * 16);
      }

      const state = controller.getState();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
      camera.updateMatrixWorld(true);
      ctx.syncBiomeAndBackdrop(state);
      ctx.updateHudState(state);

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
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      ctx.setPlaying(true);

      const spawnPos = ctx.getSpawnPos();
      const spawnYaw = ctx.getSpawnYaw();

      ctx.requestFormMorph('cycle', { free: true });
      sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
      const { pos: localPos, surface: localSurf } = ctx.resolveSafeSurfacePose(
        sectorManager,
        spawnPos.x,
        spawnPos.z,
        ctx.getActiveWorldSeed(),
        spawnPos.y,
      );
      controller.teleport(localPos, spawnYaw, localSurf);
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.8);
      syncInteractionState.reset();
      syncRingFx.reset();
      remotePlayerManager.clearAll();

      ctx.applyMatchConfig(
        {
          rules: sanitizeCoalitionRoomRules({
            campaignStyle: 'grid_war',
            combatRule: 'coop_alliance',
            unlockRule: 'all_unlocked',
            aiBackfill: 'skirmish',
          }),
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );
      ctx.setCoalitionHudActive(false);

      // Arrange all 4 autonomous AI forms cleanly across the spawn vista & link first AI via real [E] Handshake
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
      ctx.syncAiSlotsToRemoteManager();

      // Trigger real [E] AI Wingman Handshake on nearest AI pilot (<= 34m) so escort ring & DataStream fire
      const syncRes = ctx.tryExecuteSync();
      const syncOk = Boolean(syncRes?.ok && syncRes.kind === 'ai_pilot_handshake');
      if (!syncOk && pilots[0]) {
        aiPilotSystem.assignWingman(pilots[0].pilotId, ctx.getLocalPilotId(), 45);
        syncRingFx.trigger(
          new THREE.Vector3(pilots[0].x, pilots[0].y + 1.5, pilots[0].z),
          'handshake',
          0x2cf6ff,
        );
      }
      ctx.syncAiSlotsToRemoteManager();

      const elapsedSec = ctx.getElapsedSec();
      for (let i = 1; i <= 5; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
        syncRingFx.update(0.025, elapsedSec + i * 0.025);
        dataStreamSystem.update(0.025, elapsedSec + i * 0.025, localPos, new THREE.Color(0x2cf6ff));
      }

      const state = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, activeVis, ctx.getActiveFormDef());
      camera.updateMatrixWorld(true);
      ctx.setLatestSyncCandidate(
        findNearestSyncCandidate(
          state.position,
          actorSystem,
          sectorManager,
          factionSystem,
          factionSignalSystem.activeSignal,
          ctx.getAiWingmanCandidates(),
        ),
      );
      ctx.syncBiomeAndBackdrop(state);
      ctx.updateHudState(state);

      const labels = remotePlayerManager.getProjectedLabels(
        camera,
        window.innerWidth || 1280,
        window.innerHeight || 720,
      );
      return {
        aiPilotCount: aiPilotSystem.getPilotCount(),
        aiWingmanCount: ctx.getActiveLocalWingmen().length,
        visibleLabels: labels.filter((l) => l.visible).length,
        syncOk,
      };
    },
    stageCoalitionGridWarDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState({
        roomCode: 'WAR4V4',
        isHost: true,
        playerCount: 1,
        maxPlayers: 8,
      });
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      ctx.setPlaying(true);

      ctx.requestFormMorph('cycle', { free: true });
      remotePlayerManager.clearAll();
      ctx.applyMatchConfig(
        {
          rules: sanitizeCoalitionRoomRules({
            campaignStyle: 'grid_war',
            combatRule: 'coalition_pvp',
            unlockRule: 'all_unlocked',
            aiBackfill: 'auto_balance',
          }),
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );

      // Flip 2 Iron Concord Border Checkpoints to Weavers so the frontline & Tactical Map shift live
      const cps = matchModeController.getCheckpoints();
      const enemyCps = cps.filter((cp) => cp.ownerCoalitionId === 'iron_concord');
      const localPilotId = ctx.getLocalPilotId();
      let flippedCheckpoints = 0;
      for (let i = 0; i < Math.min(2, enemyCps.length); i++) {
        const cp = enemyCps[i]!;
        for (let step = 0; step < 28; step++) {
          matchModeController.update(0.25, {
            pilots: [
              {
                pilotId: localPilotId,
                name: netSession.callsign,
                isAi: false,
                x: cp.x,
                y: 0,
                z: cp.z,
                speed: 22,
                formId: 'cycle',
                factionId: 'weavers',
              },
            ],
          });
        }
        flippedCheckpoints += 1;
      }
      matchModeController.recordGateSilenced('weavers', localPilotId);
      matchModeController.recordCombatKill('architects');
      worldMapStore.syncCheckpointOwnership(matchModeController.getCheckpoints());

      // Position player facing the next enemy Iron Concord checkpoint with allied & enemy AI commanders
      const targetCp =
        matchModeController.getCheckpoints().find((cp) => cp.ownerCoalitionId === 'iron_concord') ??
        cps[0]!;
      const startX = targetCp.x;
      const startZ = targetCp.z + 42;
      sectorManager.warmupAround(startX, startZ, 2);
      const { pos: localPos, surface: localSurf } = ctx.resolveSafeSurfacePose(
        sectorManager,
        startX,
        startZ,
        ctx.getActiveWorldSeed(),
      );
      const aimYaw = Math.atan2(-(targetCp.x - localPos.x), -(targetCp.z - localPos.z));
      controller.teleport(localPos, aimYaw, localSurf);
      ctx.getActiveFormVisual().resetTrail();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.82);

      const pilots = aiPilotSystem.getActivePilots();
      const formations: ReadonlyArray<[number, number, number, PlayerFormId, number]> = [
        [-8.5, 0.3, -18, 'cycle', -0.2],
        [9.2, 0.4, -22, 'siege_monolith', 0.25],
        [-4.5, 8.8, -28, 'delta_wing', -0.15],
        [5.5, 3.8, -26, 'hover_prism', 0.18],
      ];
      for (let i = 0; i < pilots.length && i < formations.length; i++) {
        const p = pilots[i]!;
        const [dx, dy, dz, form, yawOff] = formations[i]!;
        const px = localPos.x + dx;
        const pz = localPos.z + dz;
        p.activeFormId = form;
        p.x = px;
        p.y = sectorManager.sampleSurface(px, pz).height + dy;
        p.z = pz;
        p.vx = 0;
        p.vy = 0;
        p.vz = -28;
        p.yaw = aimYaw + yawOff;
        p.aimYaw = aimYaw + yawOff;
        p.boosting = form === 'cycle' || form === 'delta_wing';
        p.grounded = form === 'cycle' || form === 'siege_monolith';
      }
      remotePlayerManager.resetAllTrails();
      ctx.syncAiSlotsToRemoteManager();

      const elapsedSec = ctx.getElapsedSec();
      const snap = matchModeController.exportSnapshot();
      const targetY = sectorManager.sampleSurface(targetCp.x, targetCp.z).height;
      matchModeVisuals.update(
        0.05,
        elapsedSec,
        snap,
        {
          x: targetCp.x,
          y: targetY,
          z: targetCp.z,
          ringRadius: 36,
          colorHex: 0xff6238,
        },
        sectorManager.sampleSurface(0, 0).height,
      );
      for (let i = 1; i <= 4; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
      }

      const st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
      camera.updateMatrixWorld(true);
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

      return {
        matchMode: snap.mode,
        pledgedFaction: ctx.getPledgedFactionId(),
        harmonicCheckpoints: snap.war.checkpointsHeldByCoalition.harmonic_pact,
        ironCheckpoints: snap.war.checkpointsHeldByCoalition.iron_concord,
        flippedCheckpoints,
        aiPilotCount: aiPilotSystem.getPilotCount(),
      };
    },
    stageCitadelAssaultDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState({
        roomCode: 'SURGE9',
        isHost: true,
        playerCount: 1,
        maxPlayers: 8,
      });
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      hud.hideModeSelect();
      hud.hideGameOver();
      ctx.setPlaying(true);

      ctx.requestFormMorph('cycle', { free: true });
      remotePlayerManager.clearAll();
      ctx.applyMatchConfig(
        {
          rules: sanitizeCoalitionRoomRules({
            campaignStyle: 'citadel_assault',
            combatRule: 'coalition_pvp',
            unlockRule: 'fast_match',
            aiBackfill: 'full_war',
            durationSec: 720,
          }),
          pledgedFactionId: 'weavers',
        },
        { notify: false },
      );

      // Position player 46m south of the Central Nexus facing straight into the blazing Nexus Conduit Surge!
      const startX = 0;
      const startZ = 46;
      sectorManager.warmupAround(0, 0, 2);
      const { pos: localPos, surface: localSurf } = ctx.resolveSafeSurfacePose(
        sectorManager,
        startX,
        startZ,
        ctx.getActiveWorldSeed(),
      );
      controller.teleport(localPos, 0, localSurf);
      ctx.getActiveFormVisual().resetTrail();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.84);

      // Activate Nexus Conduit Surge & award early Fast-Match war progress so Slot [2] is unlocked & [3] charging
      const localPilotId = ctx.getLocalPilotId();
      matchModeController.recordGateSilenced('weavers', localPilotId);
      matchModeController.recordCombatKill('weavers', localPilotId);
      matchModeController.recordCombatKill('architects');
      matchModeController.triggerNexusSurgeNow();

      const pilots = aiPilotSystem.getActivePilots();
      const assaultPlacements: ReadonlyArray<[number, number, number, PlayerFormId, number]> = [
        [-12.0, 0.3, 18, 'cycle', -0.42],
        [12.4, 0.4, 17, 'siege_monolith', 0.46],
        [-8.5, 9.2, 6, 'delta_wing', -0.28],
        [9.0, 4.0, 8, 'hover_prism', 0.32],
        [-17.0, 0.3, -6, 'cycle', -0.65],
        [16.5, 0.4, -5, 'siege_monolith', 0.62],
      ];
      for (let i = 0; i < pilots.length && i < assaultPlacements.length; i++) {
        const p = pilots[i]!;
        const [px, dy, pz, form, yaw] = assaultPlacements[i]!;
        p.activeFormId = form;
        p.x = px;
        p.y = sectorManager.sampleSurface(px, pz).height + dy;
        p.z = pz;
        p.vx = 0;
        p.vy = 0;
        p.vz = -26;
        p.yaw = yaw;
        p.aimYaw = yaw;
        p.boosting = form === 'cycle' || form === 'delta_wing';
        p.grounded = form === 'cycle' || form === 'siege_monolith';
      }
      remotePlayerManager.resetAllTrails();
      ctx.syncAiSlotsToRemoteManager();

      const elapsedSec = ctx.getElapsedSec();
      const snap = matchModeController.exportSnapshot();
      const nexusGroundY = sectorManager.sampleSurface(0, 0).height;
      matchModeVisuals.update(0.05, elapsedSec, snap, null, nexusGroundY);
      for (let i = 1; i <= 4; i++) {
        remotePlayerManager.update(0.025, elapsedSec + i * 0.025, performance.now() + i * 16);
      }

      const st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
      camera.updateMatrixWorld(true);
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);

      return {
        matchMode: snap.mode,
        surgePos: { x: 0, y: nexusGroundY + 4.5, z: 0 },
        surgeActive: snap.war.nexusSurge.active,
        aiPilotCount: aiPilotSystem.getPilotCount(),
        unlockedForms: computeFastMatchUnlockedForms(
          matchModeController.getPilotWarProgress(localPilotId),
        ),
      };
    },
    triggerCelebrationDemo: (formId: PlayerFormId = 'delta_wing') => {
      ctx.closeOtherModals();
      hud.setTelemetryVisible(false);
      ctx.startMode('normal');
      matchHud.dismissBriefing();
      formUnlockStore.unlock(formId, controller.mode, 'relic_shrine', `demo_relic_${formId}`);
      cameraRig.setZoomImmediate(0.95);
      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0, st, elapsedSec);
      cameraRig.update(0, st, sectorManager, activeVis, ctx.getActiveFormDef());
      camera.updateMatrixWorld(true);
      ctx.triggerFormUnlockCelebration(formId, 'RELIC ABSORBED', st.position);
      for (let i = 1; i <= 4; i++) {
        celebrationBanner.update(0.09);
        celebrationFx.update(0.09, elapsedSec + i * 0.09);
      }
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st);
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
      ctx.updatePoiHudMarkers(controller.getState());
    },
    setTitleCameraShot: (index: number) => {
      titleCameraDirector.selectShot(index, false);
      const frame = ctx.applyTitleCameraFrame(0, { warmupFocus: true });
      const frameAtmo = sectorManager.getBlendedAtmosphere(
        frame.focusAnchor.x,
        frame.focusAnchor.z,
      );
      const elapsedSec = ctx.getElapsedSec();
      dataStreamSystem.update(0.05, elapsedSec, frame.focusAnchor, frameAtmo.auroraColor);
      ctx.syncBiomeAndBackdrop(controller.getState(), frame.focusAnchor);
      pipeline.render(16.67, elapsedSec);
      return frame.shot.id;
    },
    stageBoostDockActiveDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      const startedFresh = !ctx.isPlaying() || controller.mode !== 'normal';
      if (startedFresh) {
        ctx.startMode('normal');
      }
      hud.hideModeSelect();
      hud.hideGameOver();
      matchHud.dismissBriefing();
      celebrationBanner.clear();
      celebrationFx.reset();
      hud.clearFormSlotHighlights();
      ctx.setPlaying(true);

      ctx.requestFormMorph('cycle', { free: true });
      upgradeStore.resetNormalProgress();
      upgradeStore.addQuanta(2400, 'normal');
      for (const id of ALL_CORE_SUBROUTINE_IDS) {
        upgradeStore.unlockCoreTier('normal', id, 2);
      }
      upgradeStore.unlockOrToggleOverclock('normal', 'cycle_twin_bolt');
      upgradeStore.unlockOrToggleOverclock('normal', 'cycle_hardlight_wake');
      ctx.syncUpgradeModifiers({ silent: true });
      ctx.syncUpgradeModal();

      if (!startedFresh) {
        const spawnPos = ctx.getSpawnPos();
        hook.teleportTo(spawnPos.x, spawnPos.z, ctx.getSpawnYaw());
      }
      cameraRig.setZoomImmediate(0.76);
      controller.setIntegrity(Math.max(40, controller.maxIntegrity - 30));
      ctx.triggerOverdrive();
      energyPool.reset();

      input.forward = true;
      ctx.setDockBoostHeld(true);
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
      const elapsedSec = ctx.getElapsedSec();
      let st = controller.getState();
      const activeVis = ctx.getActiveFormVisual();
      for (let i = 0; i < 12; i += 1) {
        st = controller.update(0.03, demoStepInput, combatWorldQuery);
        activeVis.update(0.03, st, elapsedSec + i * 0.03);
      }
      cameraRig.update(0.03, st, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st, 0.03);
      pipeline.render(16.67, elapsedSec);

      const load = upgradeStore.getReactorLoad('normal');
      const snap = upgradeStore.getModeSnapshot('normal');
      const activeCoreCount = ALL_CORE_SUBROUTINE_IDS.filter(
        (id) => snap.coreTiers[id] > 0,
      ).length;
      const overdriveState = upgradeStore.getOverdriveState('normal');
      return {
        boostDockVisible: boostDock.isVisible(),
        boosting: st.boosting,
        activeOverclocks: [...snap.overclocks],
        overdriveActive: overdriveState.active,
        coreLabel: formatBoostDockCoreLabel(activeCoreCount, load.activeCoreTiers),
        quanta: snap.quanta,
        integrity: controller.integrity,
        drainPerSec: load.drainPerSec,
        heatLevel: load.heatLevel,
      };
    },
    openSaveLoadModal: (initialTab?: SaveableGameMode) =>
      openExclusiveDebugModal('saveLoad', () => saveController.showModal(initialTab)),
    closeSaveLoadModal: () => {
      saveController.closeModal();
      const isMinimalHud = settingsStore.get().hudPreset === 'minimal';
      onboardingGuide.setVisible(!ctx.isAnyModalOpen() && !isMinimalHud);
      boostDock.setVisible(
        ctx.isPlaying() &&
          !controller.isGameOver &&
          !ctx.isAnyModalOpen() &&
          !controller.isReassembling &&
          !isMinimalHud,
      );
      ctx.updatePoiHudMarkers(controller.getState());
    },
    saveNamedGame: (name: string, overwriteSlotId?: string) =>
      saveController.saveCurrentRunManual(name, overwriteSlotId),
    triggerAutosave: () => saveController.performAutosave('periodic'),
    loadSaveSlot: (slotId: string) => saveController.loadSlot(slotId),
    getSaveState: () => saveController.getDebugSaveState(),
    clearAllSaves: () => {
      upgradeStore.wipeRogueRun();
      saveController.clearAllSaves();
    },
    getGridHeat: () => actorSystem.getGridHeat(),
    setGridHeat: (value: number) => {
      const snap = actorSystem.setGridHeat(value);
      ctx.updateHudState(controller.getState());
      return snap;
    },
    spawnHostileArchetype: (
      role: HostileActorRole,
      offsetX: number,
      offsetZ: number,
      factionId?: FactionId,
    ) => {
      const state = controller.getState();
      const wx = state.position.x + offsetX;
      const wz = state.position.z + offsetZ;
      const surface = sectorManager.sampleSurface(wx, wz, state.position.y);
      const wy =
        role === 'interceptor'
          ? Math.max(surface.height + 10.5, state.position.y + 8.5)
          : role === 'null_reaper'
            ? Math.max(surface.height + 6.5, state.position.y + 5.0)
            : role === 'aegis_bastion'
              ? surface.height + 2.6
              : surface.height + 3.4;
      const snap = actorSystem.spawnHostileArchetype(
        role,
        new THREE.Vector3(wx, wy, wz),
        factionId,
        {
          faceTargetPos: state.position,
          immediateTelegraph: role === 'null_reaper',
          demoLockSec: 3.5,
        },
      );
      ctx.updateHudState(state);
      return snap;
    },
    getAlliedPerks: () => factionSystem.getAlliedPerks(),
    getLightRibbonTrapStats: () => ({
      activePointCount: lightRibbonTrap.activePointCount,
      activeSegmentCount: lightRibbonTrap.activeSegmentCount,
      cooldownActors: ribbonTrapActorCooldowns.size,
    }),
    getSovereignState: () => ({
      progress: sovereignCoreSystem.getCampaignProgress(),
      activeRaid: ctx.getLatestSovereignRaidHud(),
      cores: sovereignCoreSystem.getCoreSnapshots(),
    }),
    stageSovereignRaid: (coreId: SovereignCoreId = 'halo_sovereign') => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');
      if (!ctx.isPlaying() || controller.mode !== 'normal') {
        ctx.startMode('normal');
      }
      hud.hideModeSelect();
      hud.hideGameOver();
      matchHud.dismissBriefing();
      celebrationBanner.clear();
      celebrationFx.reset();
      hud.clearFormSlotHighlights();
      hook.setAiPilotCount(0);
      remotePlayerManager.clearAll();
      actorSystem.setGridHeat(0);
      sovereignCoreSystem.reset();
      ctx.setPlaying(true);

      ctx.requestFormMorph('cycle', { free: true });
      const snap = sovereignCoreSystem.getCoreSnapshot(coreId);
      sectorManager.warmupAround(snap.x, snap.z, 2);

      // Find a clean solid vantage point ~56m from the Sovereign Core looking straight at the core + 3 pylons
      const vantageDist = 56;
      let bestX = snap.x;
      let bestZ = snap.z + vantageDist;
      let bestScore = -Infinity;
      for (let i = 0; i < 12; i += 1) {
        const angle = (i / 12) * Math.PI * 2 + 0.35;
        const cx = snap.x + Math.cos(angle) * vantageDist;
        const cz = snap.z + Math.sin(angle) * vantageDist;
        const surf = sectorManager.sampleSurface(cx, cz);
        if (surf.surfaceType === 'abyss') continue;
        const heightDiff = Math.abs(surf.height - snap.deckY);
        const score =
          (surf.surfaceType === 'plate' || surf.surfaceType === 'highway' ? 20 : 8) - heightDiff;
        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
          bestZ = cz;
        }
      }

      const yawToCore = Math.atan2(snap.x - bestX, snap.z - bestZ);
      hook.teleportTo(bestX, bestZ, yawToCore);
      cameraRig.setZoomImmediate(0.74);

      upgradeStore.resetNormalProgress();
      upgradeStore.addQuanta(360, 'normal');
      const quantaBefore = upgradeStore.getQuanta('normal');
      controller.setIntegrity(Math.max(45, controller.maxIntegrity - 25));
      ctx.triggerOverdrive();
      energyPool.reset();

      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      const activeRaid = sovereignCoreSystem.update(0.05, elapsedSec, st.position, true);
      ctx.setLatestSovereignRaidHud(activeRaid);
      onboardingGuide.setVisible(false);

      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0.05, st, elapsedSec);
      cameraRig.update(0.05, st, sectorManager, activeVis, ctx.getActiveFormDef());
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st, 0.05);
      pipeline.render(16.67, elapsedSec);

      const overdriveState = upgradeStore.getOverdriveState(controller.mode);
      return {
        coreId,
        activeRaid,
        overdriveActive: overdriveState.active,
        quantaBefore,
        quantaAfter: upgradeStore.getQuanta(controller.mode),
        pylonIds: snap.pylons.map((p) => p.id),
      };
    },
    damageSovereignTarget: (targetId: string, dmg: number, shieldPiercing = false) => {
      const res = sovereignCoreSystem.damageTarget(targetId, dmg, { shieldPiercing });
      const st = controller.getState();
      const activeRaid = sovereignCoreSystem.update(0, ctx.getElapsedSec(), st.position, true);
      ctx.setLatestSovereignRaidHud(activeRaid);
      ctx.updateHudState(st);
      return res;
    },
    triggerOverdrive: () => {
      const res = ctx.triggerOverdrive();
      ctx.updateHudState(controller.getState());
      return res;
    },
    triggerFieldRepair: () => {
      const res = ctx.triggerFieldRepair();
      ctx.updateHudState(controller.getState());
      return res;
    },
    grantQuanta: (amount: number) => {
      upgradeStore.addQuanta(amount, controller.mode);
      ctx.updateHudState(controller.getState());
      return upgradeStore.getQuanta(controller.mode);
    },
    damagePlayer: (amount: number, source: 'combat' | 'fall' = 'combat') => {
      controller.applyDamage(amount, source);
      ctx.updateHudState(controller.getState());
      return {
        integrity: controller.integrity,
        isGameOver: controller.isGameOver,
        reassembling: controller.isReassembling,
      };
    },
    completeReassemblyNow: () => {
      for (let i = 0; i < 120 && controller.isReassembling; i++) {
        controller.update(0.05, ctx.input, ctx.combatWorldQuery);
      }
      ctx.updateHudState(controller.getState());
      return {
        integrity: controller.integrity,
        reassembling: controller.isReassembling,
      };
    },
    unlockAllForms: () => {
      const mode = controller.mode;
      formUnlockStore.unlock('hover_prism', mode, 'relic_shrine', 'playtest_shrine_prism');
      formUnlockStore.unlock('delta_wing', mode, 'blueprint_vault', 'playtest_vault_delta');
      formUnlockStore.unlock('siege_monolith', mode, 'faction_gift', 'playtest_gift_siege');
      ctx.updateHudState(controller.getState());
      return formUnlockStore.getUnlockedList(mode);
    },
    setDifficulty: (id: DifficultyId) => {
      const next = settingsStore.update({ difficulty: id }).difficulty;
      ctx.updateHudState(controller.getState());
      return next;
    },
    getDifficulty: () => settingsStore.get().difficulty,
    setAllegiance: (factionId: FactionId) => {
      const next = settingsStore.update({ allegianceFaction: factionId }).allegianceFaction;
      ctx.updateHudState(controller.getState());
      return next;
    },
    getAllegiance: () => factionSystem.getAllegiance(),
    getActiveFactionVehicle: () => controller.getActiveFactionVehicle(),
    getRespawnProtectionSec: () => ctx.getRespawnProtectionSec(),
    triggerSafeRespawn: () => ctx.triggerSafeRespawn(),
    hasHostilesNear: (radius = 120) =>
      actorSystem.hasHostilesNear(controller.getState().position, radius),
    damageActor: (actorId: string, amount: number) => {
      const res = actorSystem.damageActor(actorId, amount, {
        source: 'player',
        attackerPilotId: ctx.getLocalPilotId(),
      });
      ctx.updateHudState(controller.getState());
      return res;
    },
    getActorStats: () => actorSystem.getStats(),
    getFactionStandings: () => factionSystem.getAllStandings(),
    getPerimeterBarrierState: () => ctx.getPerimeterBarrierState?.() ?? null,
    stageCompetitiveCtfDemo: () => {
      ctx.setDebugForcedSpeed(null);
      ctx.resetInputs();
      ctx.closeOtherModals();
      ctx.setDemoRoomPillState(null);
      settingsStore.update({ showTelemetry: false, touchControls: 'off' });
      touchControls.setMode('off');

      const rules = sanitizeCoalitionRoomRules({
        ...defaultCoalitionRoomRules('capture_the_flag'),
        arenaSize: 'medium',
        scoreLimit: 3,
        aiBackfill: 'skirmish',
        aiDifficulty: 'veteran',
      });
      ctx.applyMatchConfig({ rules, pledgedFactionId: 'weavers' }, { notify: false });
      matchHud.dismissBriefing();
      onboardingGuide.setVisible(false);
      celebrationBanner.clear();
      celebrationFx.reset();

      const snap0 = matchModeController.exportSnapshot();
      const ctf0 = snap0.war.ctf;
      const harmonicStandX = ctf0 ? ctf0.flags.harmonic_pact.standX : -372;
      const harmonicStandZ = ctf0 ? ctf0.flags.harmonic_pact.standZ : 0;
      const ironStandX = ctf0 ? ctf0.flags.iron_concord.standX : 372;
      const ironStandZ = ctf0 ? ctf0.flags.iron_concord.standZ : 0;

      // Pick up the Iron Concord enemy flag via canonical MatchModeController.update
      const localId = ctx.getLocalPilotId();
      matchModeController.update(0.05, {
        pilots: [
          {
            pilotId: localId,
            name: netSession.callsign,
            isAi: false,
            x: ironStandX,
            y: sectorManager.sampleSurface(ironStandX, ironStandZ).height + 1.1,
            z: ironStandZ,
            speed: 24,
            formId: 'cycle',
            factionId: 'weavers',
            alive: true,
          },
        ],
        relayGates: [],
        sovereignCores: [],
      });

      // Stage player ~36m inward from the Harmonic Pact Flag Stand facing toward the stand,
      // the shrunk ruby-crimson Perimeter Barrier, and the translucent 65m Overhead Energy Ceiling
      const stageX = harmonicStandX + 36;
      const stageZ = harmonicStandZ + 18;
      const lookYaw = Math.atan2(-(harmonicStandX - stageX), -(harmonicStandZ - stageZ));
      sectorManager.warmupAround(stageX, stageZ, 2);
      hook.teleportTo(stageX, stageZ, lookYaw);
      controller.setFlagCarrierState(matchModeController.isPilotCarryingFlag(localId));
      cameraRig.setZoomImmediate(0.66);
      cameraRig.applyPitchRadians(0.18);

      const elapsedSec = ctx.getElapsedSec();
      const st = controller.getState();
      matchModeController.update(0.016, {
        pilots: [
          {
            pilotId: localId,
            name: netSession.callsign,
            isAi: false,
            x: st.position.x,
            y: st.position.y,
            z: st.position.z,
            speed: st.speed,
            formId: controller.activeFormId,
            factionId: 'weavers',
            alive: true,
          },
        ],
        relayGates: [],
        sovereignCores: [],
      });

      const snap1 = matchModeController.exportSnapshot();
      const activeVis = ctx.getActiveFormVisual();
      activeVis.update(0.016, st, elapsedSec);
      cameraRig.update(0.016, st, sectorManager, activeVis, ctx.getActiveFormDef());
      matchModeVisuals.update(
        0.016,
        elapsedSec,
        snap1,
        null,
        sectorManager.sampleSurface(0, 0).height,
      );
      ctx.syncBiomeAndBackdrop(st);
      ctx.updateHudState(st, 0.016);
      pipeline.render(16.67, elapsedSec);

      const barrierState = ctx.getPerimeterBarrierState?.() ?? null;
      const aStats = actorSystem.getStats();
      return {
        mode: snap1.mode,
        arenaHalfExtent: snap1.war.arenaHalfExtent ?? sectorManager.getActivePerimeterExtent(),
        overheadCeilingAgl: snap1.war.overheadCeilingAgl ?? sectorManager.getOverheadCeilingAgl(),
        overheadCeilingVisible: Boolean(barrierState?.overheadCeilingVisible),
        carryingFlag: controller.isCarryingFlag,
        flagSpeedMultiplier: controller.getFlagSpeedMultiplier(),
        competitiveWardenCount: actorSystem.getCompetitiveWardenCount(),
        factionNpcCount: aStats.total - aStats.peacekeepers,
      };
    },
    getMatchState: () => matchModeController.exportSnapshot(),
    getAiPilotStates: () => {
      const targetIds = new Set(ctx.getAllTargetableEntities().map((t) => t.id));
      return aiPilotSystem.getActivePilots().map((p) => ({
        pilotId: p.pilotId,
        name: p.name,
        factionId: p.factionId,
        hp: p.hp,
        maxHp: p.maxHp,
        shield: p.shield,
        maxShield: p.maxShield,
        integrityPct: p.integrityPct,
        derezzed: p.derezzed,
        eliminated: p.eliminated,
        respawnTimerSec: p.respawnTimerSec,
        meshVisible: remotePlayerManager.isSlotVisible(p.pilotId),
        targetable: targetIds.has(`pilot:${p.pilotId}`),
        x: p.x,
        y: p.y,
        z: p.z,
      }));
    },
    damageAiPilot: (pilotId: number, amount: number) => {
      const p = aiPilotSystem.getPilot(pilotId);
      if (!p) return null;
      ctx.resolvePilotHitAuthority(
        pilotId,
        ctx.getLocalPilotId(),
        'bolt',
        amount,
        false,
        new THREE.Vector3(p.x, p.y + 1.4, p.z),
        new THREE.Vector3(0, 0, -1),
      );
      const targetIds = new Set(ctx.getAllTargetableEntities().map((t) => t.id));
      return {
        pilotId: p.pilotId,
        hp: p.hp,
        maxHp: p.maxHp,
        shield: p.shield,
        derezzed: p.derezzed,
        eliminated: p.eliminated,
        respawnTimerSec: p.respawnTimerSec,
        meshVisible: remotePlayerManager.isSlotVisible(p.pilotId),
        targetable: targetIds.has(`pilot:${p.pilotId}`),
        activeQuantaShards: quantaSystem.activeCount,
      };
    },
    getStats: (): GlowDebugStats => {
      const state = controller.getState();
      const m = ctx.sampleEngineMetrics(state);
      const dsStats = dataStreamSystem.getStats();
      const activeGrandPlans = sectorManager
        .getMegastructuresInActiveSectors()
        .filter((mg) => mg.currentStage < 4).length;
      const matchSnap = matchModeController.exportSnapshot();
      const reactorLoad = upgradeStore.getReactorLoad(state.mode);
      const overdriveState = upgradeStore.getOverdriveState(state.mode);
      const sovereignProgress = sovereignCoreSystem.getCampaignProgress();
      const activeSovereignRaid = ctx.getLatestSovereignRaidHud();
      const activeVehicle = controller.getActiveFactionVehicle();
      return {
        version: APP_VERSION,
        worldSeed: ctx.getActiveWorldSeed(),
        bootReady: ctx.getBootReady(),
        mode: state.mode,
        activeFormId: controller.activeFormId,
        allegianceFaction: factionSystem.getAllegiance(),
        activeVehicleId: activeVehicle ? activeVehicle.vehicleId : null,
        activeVehicleName: activeVehicle
          ? activeVehicle.displayName
          : ctx.getActiveFormDef().displayName,
        playing: ctx.isPlaying(),
        fps: ctx.getSmoothFps(),
        frameTimeMs: ctx.getSmoothFrameMs(),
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
        maxIntegrity: controller.maxIntegrity,
        shield: controller.shield,
        maxShield: controller.maxShield,
        surfaceType: state.surfaceType,
        biomeId: m.biomeInfo.id,
        biomeFactionId: biomeToOwnerFaction(m.biomeInfo.id),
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
        actorsInterceptors: m.aStats.interceptors,
        actorsAegisBastions: m.aStats.aegisBastions,
        actorsNullReapers: m.aStats.nullReapers,
        actorsTotalHostiles: m.aStats.totalHostiles,
        gridHeat: m.aStats.gridHeat,
        gridHeatTier: m.aStats.gridHeatTier,
        builtStructures: m.aStats.builtStructures,
        quantaCollected: quantaSystem.collectedCount,
        activeQuanta: quantaSystem.activeCount,
        targetingMode: targetingSystem.mode,
        lockedTargetId: targetingSystem.activeTargetId,
        settingsOpen: settingsModal.isOpen,
        changelogOpen: changelogModal.isOpen,
        worldMapOpen: worldMapModal.isOpen,
        worldMapZoom: worldMapModal.getZoom(),
        worldMapPan: worldMapModal.getPan(),
        fieldGuideOpen: fieldGuideModal.isOpen,
        vehicleHangarOpen: vehicleHangarModal.isOpen,
        signalModalOpen: signalModal.isOpen,
        multiplayerModalOpen: multiplayerModal.isOpen,
        remotePilotCount: remotePlayerManager.getActiveCount(),
        netStatus: netSession.getStatus(),
        activeSignalKind: factionSignalSystem.activeSignal?.kind ?? null,
        activeSignalTitle: factionSignalSystem.activeSignal?.title ?? null,
        completedSignals: factionSignalSystem.completedCount,
        syncCandidateKind: ctx.getLatestSyncCandidate()?.kind ?? null,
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
        matchMode: matchSnap.mode,
        coalitionRules: { ...matchSnap.rules },
        aiPilotCount: ctx.isMatchAuthority()
          ? aiPilotSystem.getPilotCount()
          : remotePlayerManager.getRemoteMapPilots().filter((p) => p.isAi).length,
        aiWingmanCount: ctx.getActiveLocalWingmen().length,
        checkpointsHeldByCoalition: { ...matchSnap.war.checkpointsHeldByCoalition },
        nexusSurgeActive: matchSnap.war.nexusSurge.active,
        warWave: matchSnap.war.campaignWave,
        upgradeModalOpen: upgradeModal.isOpen,
        quantaBalance: upgradeStore.getQuanta(state.mode),
        reactorDrainPerSec: reactorLoad.drainPerSec,
        reactorPowered: reactorLoad.powered,
        reactorStandby: reactorLoad.brownOut,
        mirrorPulseCount: ctx.getMirrorPulseCount(),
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
        hudPreset: settingsStore.get().hudPreset,
        saveLoadModalOpen: saveController.isModalOpen(),
        overdriveActive: overdriveState.active,
        overdriveRemainingSec: overdriveState.remainingSec,
        liberatedCoreCount: sovereignProgress.liberatedCount,
        totalSovereignCores: sovereignProgress.totalCores,
        activeSovereignCoreId: activeSovereignRaid?.coreId ?? null,
        beamActive: beamCutterSystem.isActive,
        groundHeight: sectorManager.sampleSurface(
          state.position.x,
          state.position.z,
          state.position.y,
        ).height,
        isGameOver: controller.isGameOver,
        energyDepleted: energyPool.isDepleted,
        coreTiers: { ...upgradeStore.exportModeState(state.mode).coreTiers },
        arenaHalfExtent: sectorManager.getActivePerimeterExtent(),
        overheadCeilingAgl: sectorManager.getOverheadCeilingAgl(),
        overheadCeilingWorldY: sectorManager.getOverheadCeilingWorldY(),
        carryingFlag: controller.isCarryingFlag,
        localEliminated: matchModeController.isPilotEliminated(ctx.getLocalPilotId()),
        inMountainTunnel:
          isPointInsideTunnelBore(
            state.position.x,
            state.position.y + 1.0,
            state.position.z,
            sectorManager.getTunnelsInActiveSectors(),
            ctx.getActiveWorldSeed(),
          ) !== null,
        competitiveWardenCount: actorSystem.getCompetitiveWardenCount(),
        wardenBountyCount: matchSnap.war.wardenBounties?.length ?? 0,
        peacekeeperIds: actorSystem
          .getMapActors()
          .filter((a) => a.role === 'peacekeeper')
          .map((a) => a.id),
      };
    },
  };

  window.__GLOW_DEBUG__ = hook;
}
