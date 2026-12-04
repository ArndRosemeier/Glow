import * as THREE from 'three';
import {
  AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC,
  ActorSystem,
  AiPilotSystem,
  QUANTA_TIER_SPECS,
  QuantaSystem,
  formatActorRoleLabel,
  isHostileActorRole,
  type AiPilotRespawnPose,
  type AiPilotState,
  type AiStructureTarget,
  type AiWorldPilotTarget,
  type WardenBountyTarget,
} from './actors/index.ts';
import type {
  DebugDestructibleTarget,
  DebugMegastructureSummary,
  GlowDebugContext,
  GlowDebugHook,
  GlowDebugStats,
  ModalKey,
} from './app/debugHarness.ts';
import {
  MOUSE_STEER_PITCH_SENS,
  MOUSE_STEER_YAW_SENS,
  installInputBindings,
  type InputBindingHandle,
} from './app/inputBindings.ts';
import { collectPoiHudCandidates } from './app/poiHudCollector.ts';
import { SaveController } from './app/saveController.ts';
import { resolveSafeSurfacePose } from './app/surfacePose.ts';
import { AudioEngine, type HitConfirmKind } from './audio/index.ts';
import { DestructionSystem, SectorDeltaLog } from './destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FACTION_FORM_GIFTS,
  FACTION_IDENTITIES,
  FactionDiplomacyController,
  FactionSignalSystem,
  FactionSystem,
  SyncInteractionState,
  biomeToOwnerFaction,
  executeSyncInteraction,
  findNearestSyncCandidate,
  getFactionIdentity,
  getFactionVehicle,
  sanitizeFactionId,
  type AiWingmanCandidate,
  type FactionId,
  type SignalCompletionEvent,
  type SyncCandidate,
} from './factions/index.ts';
import {
  CelebrationFx,
  CourierPacketFx,
  DataStreamSystem,
  ElasticSlingshotFx,
  LIGHT_RIBBON_TRAP_DAMAGE,
  LIGHT_RIBBON_TRAP_STUN_SEC,
  LightRibbonTrap,
  SyncRingFx,
} from './fx/index.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_PLAYER_FORM_IDS,
  BeamCutterSystem,
  CORE_SUBROUTINES,
  CameraRig,
  CycleController,
  EnergyBoltSystem,
  EnergyPool,
  FIELD_REPAIR_QUANTA_COST,
  FORM_ACCENT_CSS,
  FORM_ACCENT_HEX,
  FORM_COLLISION_RADIUS,
  FORM_OVERCLOCKS,
  FORM_UNLOCK_HINTS,
  FactionVehicleVisual,
  FormRegistry,
  FormUnlockStore,
  MorphFlashEffect,
  OVERDRIVE_QUANTA_COST,
  SEISMIC_BLAST_RADIUS,
  SeismicCannonSystem,
  SiegeMonolithForm,
  TargetingSystem,
  TitleCameraDirector,
  UpgradeStore,
  VECTOR_CYCLE_FORM_ID,
  VehicleAbilitySystem,
  computeInterceptPoint,
  computeMirrorPulseFalloffDamage,
  computeSeismicFalloffDamage,
  createFactionFormDefinition,
  createFactionVehicleVisual,
  getDifficultyPreset,
  prewarmFactionVehicleCache,
  resolveSpectatorOrbitCameraPose,
  sanitizeDifficultyId,
  scaleDifficultyInt,
  type BeamDamageMeta,
  type CycleMotionState,
  type DifficultyPreset,
  type FieldRepairResult,
  type FormOverclockId,
  type GameMode,
  type MorphResult,
  type OverdriveTriggerResult,
  type PlayerFormDefinition,
  type PlayerFormId,
  type PlayerFormVisual,
  type PlayerInputState,
  type SpectatorOrbitCameraOut,
  type SurfaceSample,
  type TargetableEntity,
  type TargetingHudSnapshot,
  type WorldHit,
  type WorldQuery,
} from './player/index.ts';
import {
  resolveTitleStartResumeSlot,
  type GameSaveSnapshot,
} from './persistence/saveStore.ts';
import {
  ARENA_HALF_EXTENT_BY_SIZE,
  COMPETITIVE_ARENA_CEILING_AGL,
  GLOW_PROTOCOL_VERSION,
  GlowNetSession,
  MAX_TOTAL_REMOTE_SLOTS,
  MatchModeController,
  MatchModeVisuals,
  RemotePlayerManager,
  applySerializedDeltaLog,
  applyWorldDeltaToLog,
  areFactionsHostileUnderRule,
  buildInviteUrl,
  canPilotDamagePilot,
  cloneCoalitionRoomRules,
  computeFastMatchUnlockedForms,
  computeMatchQuantaReward,
  defaultCoalitionRoomRules,
  getCoalitionForFaction,
  isAiPilotId,
  isCompetitiveArenaMode,
  isFormUnlockedUnderRule,
  parseGlowRoomMeta,
  parseRoomCodeFromSearch,
  resolveCoalitionAiBackfillPlan,
  resolveFurthestSafeArenaSpawn,
  serializeDeltaLog,
  type CoalitionRoomRules,
  type FrontlineBeaconTarget,
  type GlowClientMsg,
  type GlowWorldDelta,
  type GlowWorldSnapshot,
  type MatchModeConfig,
  type MatchPilotInput,
  type PilotHitWeaponKind,
  type ProjectedRemoteLabel,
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
  SettingsModal,
  SettingsStore,
  SignalModal,
  TouchControlsOverlay,
  UpgradeModal,
  VectorMinimap,
  VehicleHangarModal,
  WorldMapModal,
  WorldMapStore,
  applyCanvasTouchLock,
  computeCentralArcAvoidRects,
  createUpgradeModalViewState,
  getActiveFormOverclockSlots,
  projectPoiHudMarkers,
  resolveMarkerRectCollisions,
  type CelebrationEvent,
  type FormStripSlotHud,
  type GlowSettings,
  type HudDensityPreset,
  type HudMultiplayerRoomState,
  type MarkerCollisionCandidate,
  type MatchHudWingmanInfo,
  type MatchObjectiveWaypointInput,
  type MatchSelectionConfig,
  type PoiHudCandidate,
  type PoiHudSettings,
  type ScreenMarkerRect,
  type WaypointAvoidRect,
} from './ui/index.ts';
import {
  FORM_REWARD_META,
  GRID_PERIMETER_BARRIER_EXTENT,
  PerimeterBarrierSystem,
  RELIC_SHRINE_ABSORB_RADIUS,
  SectorManager,
  SovereignCoreSystem,
  clampToPlayableGrid,
  classifyGridZone,
  computeArenaCeilingWorldY,
  evalBaseTerrainHeight,
  evaluateNSHighway,
  isChasmAt,
  isPointInMountainTunnel,
  isPointInsideTunnelBore,
  resolveFactionHomeSpawn,
  stepProjectile,
  worldToSectorCoord,
  type SovereignRaidHudSnapshot,
} from './world/index.ts';

export type {
  DebugDestructibleTarget,
  DebugMegastructureSummary,
  GlowDebugHook,
  GlowDebugStats,
};

const DEFAULT_WORLD_SEED = 42019;
const SPAWN_Z = 36;
const MAX_FRAME_DT = 0.05;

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

  // Luminous World Perimeter Energy Barrier (±1600m, canonical tronRibbonEffect + tronVectorSurface) mounted BEFORE prewarm()
  const perimeterBarrier = new PerimeterBarrierSystem({
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    seed: activeWorldSeed,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(perimeterBarrier.group);

  // 3. Modular autonomous player form registry: pre-create all 16 StarCraft faction vehicles (4 factions x 4 slots) BEFORE prewarm()
  prewarmFactionVehicleCache();
  const formRegistry = new FormRegistry();
  const factionFormVisuals = new Map<FactionId, Map<PlayerFormId, FactionVehicleVisual>>();
  for (const fid of ALL_FACTION_IDS) {
    const slotMap = new Map<PlayerFormId, FactionVehicleVisual>();
    for (const formId of ALL_PLAYER_FORM_IDS) {
      const visual = createFactionVehicleVisual(fid, formId, {
        surfaceMaterial: pipeline.vectorSurfaceMaterial,
        onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
      });
      visual.mount(scene);
      visual.setVisible(false);
      slotMap.set(formId, visual);
    }
    factionFormVisuals.set(fid, slotMap);
  }
  let activeVehicleFaction: FactionId = 'weavers';
  let formVisuals: Map<PlayerFormId, PlayerFormVisual> = factionFormVisuals.get(activeVehicleFaction)!;
  for (const formId of ALL_PLAYER_FORM_IDS) {
    formRegistry.register(createFactionFormDefinition(activeVehicleFaction, formId));
  }
  formVisuals.get(VECTOR_CYCLE_FORM_ID)?.setVisible(true);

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

  // Pre-allocate Coalition War Nexus Surge & Frontline Objective beacons BEFORE pipeline.prewarm()
  const matchModeVisuals = new MatchModeVisuals({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });

  const aiPilotSystem = new AiPilotSystem(activeWorldSeed);
  const initialSoloRules: CoalitionRoomRules = {
    ...defaultCoalitionRoomRules('grid_war'),
    unlockRule: 'keep_save',
  };
  const matchModeController = new MatchModeController(activeWorldSeed, {
    mode: 'grid_war',
    rules: initialSoloRules,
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
  const activeHomeSpawnPos = spawnPos.clone();
  let activeHomeSpawnYaw = spawnYaw;

  // 5. Audio, HUD, EnergyPool, CycleController, CameraRig, TitleCameraDirector, DestructionSystem, and Multi-Form Weapons
  const audio = new AudioEngine();
  audio.setGameplaySfxMuted(true);
  const energyPool = new EnergyPool();
  const cameraRig = new CameraRig(camera, { initialZoom: 0.76 });
  const titleCameraDirector = new TitleCameraDirector({ seed: activeWorldSeed, spawnPos });

  let sovereignCoreSystemRef: SovereignCoreSystem | null = null;
  let factionSystemRef: FactionSystem | null = null;
  let actorSystemRef: ActorSystem | null = null;
  let latestSovereignRaidHud: SovereignRaidHudSnapshot | null = null;
  let lastSovereignShieldToastAt = -999;
  let activeDifficultyPreset: DifficultyPreset = getDifficultyPreset('standard');
  let respawnProtectionRemainingSec = 0;
  let arrivalGraceRemainingSec = 0;
  let lastFriendlyFireNoticeAt = -999;

  const isCombatGraceActive = (): boolean =>
    respawnProtectionRemainingSec > 0 || arrivalGraceRemainingSec > 0;

  const clearCombatGrace = (): void => {
    respawnProtectionRemainingSec = 0;
    arrivalGraceRemainingSec = 0;
  };

  const syncActiveHomeSpawn = (factionId: FactionId): void => {
    const resolved = resolveFactionHomeSpawn(factionId, activeWorldSeed, spawnPos);
    activeHomeSpawnPos.set(resolved.x, resolved.y, resolved.z);
    activeHomeSpawnYaw = resolved.yaw;
  };

  const scaleQuantaReward = (base: number): number =>
    scaleDifficultyInt(base, activeDifficultyPreset.quantaRewardMultiplier, 1);

  const setActiveWorldSeed = (nextSeed: number): boolean => {
    const normalized =
      Number.isFinite(nextSeed) && Math.trunc(nextSeed) > 0
        ? Math.trunc(nextSeed)
        : DEFAULT_WORLD_SEED;
    if (normalized === activeWorldSeed) return false;
    activeWorldSeed = normalized;
    sectorManager.setSeed(activeWorldSeed);
    perimeterBarrier.setSeed(activeWorldSeed);
    sovereignCoreSystemRef?.setSeed(activeWorldSeed);
    const nextHw = evaluateNSHighway(SPAWN_Z, 0, activeWorldSeed);
    spawnPos.set(nextHw.offset, nextHw.height, SPAWN_Z);
    spawnYaw = Math.atan2(nextHw.dOffset, 1);
    syncActiveHomeSpawn(settingsStore.get().allegianceFaction);
    titleCameraDirector.setSeed(activeWorldSeed, spawnPos);
    return true;
  };

  let playing = false;
  let bootReady = false;
  let debugForcedSpeed: number | null = null;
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
  let lastCombatEventAt = -999;
  let lastStructureDamageHeatAt = -999;
  let lastSyncedModifierSig = '';
  const lightRibbonTrap = new LightRibbonTrap();
  const ribbonTrapActorCooldowns = new Map<string, number>();
  let returnToTitleScreenRef: ((opts?: { skipAutosave?: boolean }) => void) | null = null;
  let syncUpgradeModifiersRef: ((opts?: { silent?: boolean }) => void) | null = null;
  let syncUpgradeModalRef: (() => void) | null = null;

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
  let coalitionHudActive = false;
  let lastFastMatchUnlockedCount = 1;
  let currentMatchConfig: MatchModeConfig = {
    mode: 'grid_war',
    rules: cloneCoalitionRoomRules(initialSoloRules),
    seed: activeWorldSeed,
  };
  let latestReplicatedAiMeta: SerializedAiPilotMeta[] = [];
  let demoRoomPillState: HudMultiplayerRoomState | null = null;
  let netSessionRef: GlowNetSession | null = null;
  const getLocalPilotId = (): number => netSessionRef?.playerId ?? SOLO_LOCAL_PILOT_ID;
  let syncMultiplayerModalRef: (() => void) | null = null;
  let copyCurrentInviteLinkRef: (() => void) | null = null;
  let applyMatchConfigRef: ((config: MatchSelectionConfig, opts?: { notify?: boolean }) => void) | null = null;
  let syncCoalitionAiBackfillRef: (() => void) | null = null;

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
    cameraPitch: undefined,
  };

  let dockBoostHeld = false;
  let inputBindingsRef: InputBindingHandle | null = null;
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
    inputBindingsRef?.resetTransientState();
    boostDockRef?.resetInputs();
    touchControlsRef?.resetInputs();
  };

  const appContainer = document.getElementById('app');
  const settingsStore = new SettingsStore();
  const factionDiplomacy = new FactionDiplomacyController({
    playerAllegiance: settingsStore.get().allegianceFaction,
    combatRule: matchModeController.getRules().combatRule,
  });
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
      const rules = matchModeController.getRules();
      if (rules.campaignStyle === 'grid_war') {
        matchModeController.startNextWave();
        sovereignCoreSystemRef?.reset();
        worldMapStore.syncCheckpointOwnership(matchModeController.getCheckpoints());
        if (netSessionRef?.isHost()) {
          netSessionRef.enqueueHostDelta({
            matchDelta: { snapshot: matchModeController.exportSnapshot() },
          });
          netSessionRef.flushHostDeltas(performance.now(), true);
        }
        hudRef?.notifyWorldEvent(
          `COALITION GRID WAR · WAVE ${matchModeController.getCampaignWave()} DEPLOYED`,
          '#2ee6ff',
        );
      } else {
        applyMatchConfigRef?.({ rules, pledgedFactionId }, { notify: true });
      }
    },
    onOpenWarRoom: () => {
      multiplayerModalRef?.open();
      syncMultiplayerModalRef?.();
    },
  });
  let multiplayerModalRef: MultiplayerModal | null = null;

  const celebrationBanner = new CelebrationBanner(appContainer);
  const poiHudOverlay = new PoiHudMarkerOverlay(appContainer);
  let activePoiHudSettings: PoiHudSettings = settingsStore.get().poiHudMarkers;
  const poiHudCandidates: PoiHudCandidate[] = [];

  const replayOnboardingHints = (): void => {
    onboardingGuideRef?.replay();
    hudRef?.notifyWorldEvent('ONBOARDING HINTS REPLAY ENABLED', '#2cf6ff');
  };

  let openVehicleHangarRef: ((factionId?: FactionId) => void) | null = null;

  const settingsModal = new SettingsModal(appContainer, settingsStore, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onOpenSaves: () => {
      saveController.openModal();
    },
    onOpenHangar: () => {
      openVehicleHangarRef?.();
    },
    onOpenFieldGuide: () => {
      openFieldGuide();
    },
    onOpenChangelog: () => {
      resetInputs();
      closeOtherModals('changelog');
      changelogModal.open();
    },
    onReplayOnboarding: () => {
      replayOnboardingHints();
      settingsModal.close();
    },
    onTriggerSafeRespawn: () => {
      settingsModal.close();
      if (controller.mode === 'rogue') return;
      if (!isLocalCombatActionAllowed()) return;
      triggerSafeRespawn();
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
      if (playing) {
        hudRef?.peekFactions(4.5);
      }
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

  const vehicleHangarModal = new VehicleHangarModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onSelectAllegiance: (allegianceFaction) => {
      playUiChime(0.5, 1.26);
      settingsStore.update({ allegianceFaction });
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

  let applyLiveRulesUpdateRef: ((rules: CoalitionRoomRules) => void) | null = null;

  const multiplayerModal = new MultiplayerModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.18),
    onCallsignChange: (callsign) => {
      netSessionRef?.setCallsign(callsign);
      syncMultiplayerModalRef?.();
    },
    onSelectFaction: (factionId) => {
      playUiChime(0.5, 1.26);
      settingsStore.update({ allegianceFaction: factionId });
      syncMultiplayerModalRef?.();
    },
    onOpenHangar: (factionId) => {
      openVehicleHangarRef?.(factionId);
    },
    onUpdateRules: (rules) => {
      applyLiveRulesUpdateRef?.(rules);
    },
    onLaunchMatch: (cfg) => {
      applyMatchConfigRef?.(cfg, { notify: true });
    },
    onCreateRoom: ({ name, isPublic, mode, rules, pledgedFactionId: pledge }) => {
      const session = netSessionRef;
      if (!session) return;
      applyMatchConfigRef?.({ rules, pledgedFactionId: pledge }, { notify: false });
      void session
        .createRoom({
          name,
          isPublic,
          mode,
          worldSeed: activeWorldSeed,
          rules,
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
    onCopyInviteLink: (code, inviteUrl) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(inviteUrl).catch(() => {});
      }
      hudRef?.notifyWorldEvent(`INVITE LINK COPIED · ROOM ${code}`, '#2cf6ff');
    },
    onClose: () => {
      netSessionRef?.watchLobby(false);
      resetInputs();
    },
  });
  multiplayerModalRef = multiplayerModal;

  const finalizeUpgradeUnlock = (
    unlocked: boolean,
    label: string,
    cost: number,
    accentColor: string,
    insufficientMsg?: string,
  ): void => {
    if (unlocked) {
      playUiChime(0.62, 1.36);
      hudRef?.notifyWorldEvent(
        `${label} UNLOCKED PERMANENTLY${cost > 0 ? ` (-${cost} Q)` : ''}`,
        accentColor,
      );
      saveController.triggerMilestoneAutosave();
    } else if (insufficientMsg) {
      playUiChime(0.42, 0.72);
      hudRef?.notifyWorldEvent(insufficientMsg, '#ff9f2e');
    }
    syncUpgradeModifiersRef?.();
    syncUpgradeModalRef?.();
  };

  const upgradeModal = new UpgradeModal(appContainer, {
    onUiInteract: () => playUiChime(0.45, 1.2),
    onSetCoreTier: (id, tier) => {
      upgradeStore.setCoreTier(id, tier, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
    },
    onUnlockCoreTier: (id, tier) => {
      const res = upgradeStore.unlockCoreTier(controller.mode, id, tier);
      const def = CORE_SUBROUTINES[id];
      finalizeUpgradeUnlock(
        res.ok,
        `${def.name} T${tier}`,
        res.cost,
        def.accentColor,
        res.reason === 'insufficient_quanta'
          ? `REQUIRES ${res.cost} Q TO UNLOCK TIER ${tier}`
          : undefined,
      );
    },
    onToggleOverclock: (id) => {
      const res = upgradeStore.unlockOrToggleOverclock(controller.mode, id);
      finalizeUpgradeUnlock(
        res.action === 'unlocked',
        FORM_OVERCLOCKS[id].name,
        res.cost,
        '#ffbe2e',
      );
    },
    onUnlockOverclock: (id) => {
      const res = upgradeStore.unlockOverclock(controller.mode, id);
      finalizeUpgradeUnlock(
        res.ok,
        FORM_OVERCLOCKS[id].name,
        res.cost,
        '#ffbe2e',
        res.reason === 'insufficient_quanta'
          ? `REQUIRES ${res.cost} Q TO UNLOCK OVERCLOCK`
          : undefined,
      );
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

  let worldMapSyncDirty = true;
  let lastWorldMapSyncAt = -Infinity;
  let lastSyncedSectorCount = -1;
  let lastSyncedPlayerSector = '';
  let lastWorldMapBgRenderAt = -Infinity;

  const syncWorldMapFromSectors = (mode: GameMode = controller.mode): void => {
    worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
      formUnlockStore.isSiteClaimed(siteId, mode),
    );
    worldMapSyncDirty = false;
    lastWorldMapSyncAt = elapsedSec;
    lastSyncedSectorCount = sectorManager.getActiveSectorCount();
  };

  const saveController = new SaveController({
    container: appContainer,
    isPlaying: () => playing,
    getActiveWorldSeed: () => activeWorldSeed,
    getDifficulty: () => settingsStore.get().difficulty,
    getAllegianceFaction: () => settingsStore.get().allegianceFaction,
    getController: () => controller,
    getEnergyPool: () => energyPool,
    getUpgradeStore: () => upgradeStore,
    getFormUnlockStore: () => formUnlockStore,
    getFactionSystem: () => factionSystem,
    getSectorManager: () => sectorManager,
    getDeltaLog: () => deltaLog,
    getWorldMapStore: () => worldMapStore,
    getQuantaSystem: () => quantaSystem,
    getSilencedRelayGateIds: () => silencedRelayGateIds,
    getLiberatedCoreIds: () => sovereignCoreSystemRef?.exportLiberatedCoreIds() ?? [],
    getMatchMode: () => matchModeController.getMode(),
    isInNetRoom: () => netSession.isInRoom(),
    getHud: () => hudRef,
    playUiChime,
    resetInputs,
    closeOtherModals: (keep) => closeOtherModals(keep),
    onReturnToTitle: (opts) => returnToTitleScreenRef?.(opts),
    onStartNewRun: (mode) => startMode(mode, { fresh: true, rollSeed: true }),
    onApplyLoadedSnapshot: (mode, snapshot) => applyWorldAndRunState(mode, snapshot),
    syncWorldMapFromSectors: () => syncWorldMapFromSectors(),
  });

  const closeOtherModals = (keep?: ModalKey): void => {
    if (keep !== 'settings') settingsModal.close();
    if (keep !== 'changelog') changelogModal.close();
    if (keep !== 'worldMap') worldMapModal.close();
    if (keep !== 'fieldGuide') fieldGuideModal.close();
    if (keep !== 'vehicleHangar') vehicleHangarModal.close();
    if (keep !== 'signals') signalModal.close();
    if (keep !== 'multiplayer') multiplayerModal.close();
    if (keep !== 'upgrades') upgradeModal.close();
    if (keep !== 'saveLoad') saveController.closeModal();
  };

  const isAnyModalOpen = (): boolean =>
    settingsModal.isOpen ||
    changelogModal.isOpen ||
    worldMapModal.isOpen ||
    fieldGuideModal.isOpen ||
    vehicleHangarModal.isOpen ||
    signalModal.isOpen ||
    multiplayerModal.isOpen ||
    upgradeModal.isOpen ||
    saveController.isModalOpen();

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

  const openVehicleHangar = (factionId?: FactionId): void => {
    playUiChime(0.5, 1.22);
    resetInputs();
    closeOtherModals('vehicleHangar');
    const activeFac = factionId ?? settingsStore.get().allegianceFaction;
    const activeForm = playing ? controllerRef?.activeFormId : undefined;
    vehicleHangarModal.toggle({
      factionId: activeFac,
      slotFormId: activeForm,
    });
  };
  openVehicleHangarRef = openVehicleHangar;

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
    syncWorldMapFromSectors();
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

  const toggleDockOverclock = (overclockId: FormOverclockId): void => {
    if (!playing || controller.isGameOver || controller.isReassembling) return;
    const mode = controller.mode;
    const res = upgradeStore.unlockOrToggleOverclock(mode, overclockId);
    const def = FORM_OVERCLOCKS[overclockId];
    const label =
      getActiveFormOverclockSlots(def.formId).find((s) => s.id === overclockId)?.shortLabel ??
      def.name;

    if (res.action === 'unlocked') {
      playUiChime(0.62, 1.36);
      syncRingFx.trigger(controller.getState().position, 'handshake', 0xffbe2e);
      hudRef?.notifyWorldEvent(
        `${label} UNLOCKED PERMANENTLY${res.cost > 0 ? ` (-${res.cost} Q)` : ''}`,
        '#ffbe2e',
      );
      saveController.triggerMilestoneAutosave();
    } else if (res.action === 'enabled') {
      playUiChime(0.48, 1.24);
      hudRef?.notifyWorldEvent(`${label} ENGAGED`, '#24ff9e');
    } else if (res.action === 'disabled') {
      playUiChime(0.48, 0.92);
      hudRef?.notifyWorldEvent(`${label} DISENGAGED`, '#8ab4d0');
    } else {
      playUiChime(0.42, 0.72);
      hudRef?.notifyWorldEvent(`${label} LOCKED — REQUIRES ${res.cost} Q`, '#ff9f2e');
    }
    syncUpgradeModifiersRef?.({ silent: true });
    syncUpgradeModalRef?.();
  };

  const emitQuantaActionBlocked = (
    reason: 'insufficient_quanta' | 'cooldown' | 'full_health' | 'already_active' | undefined,
    actionLabel: string,
    cost: number,
    cooldownSec: number,
  ): void => {
    if (reason === 'full_health') {
      playUiChime(0.38, 0.88);
      hudRef?.notifyWorldEvent('INTEGRITY ALREADY AT MAXIMUM', '#8ab4d0');
    } else if (reason === 'insufficient_quanta') {
      playUiChime(0.42, 0.72);
      hudRef?.notifyWorldEvent(`${actionLabel} REQUIRES ${cost} Q`, '#ff9f2e');
    } else if (reason === 'cooldown') {
      playUiChime(0.4, 0.76);
      hudRef?.notifyWorldEvent(
        `${actionLabel} RECHARGING (${Math.ceil(cooldownSec)}S)`,
        '#ff9f2e',
      );
    }
  };

  const emitQuantaActionSuccess = (
    pulseKind: 'overcharge' | 'handshake',
    ringKind: 'signal_complete' | 'handshake',
    ringHex: number,
    chimeVol: number,
    chimeRate: number,
    message: string,
    color: string,
  ): void => {
    syncUpgradeModalRef?.();
    audio.playSyncPulse(pulseKind);
    audio.playSfx('ui_chime', { volume: chimeVol, playbackRate: chimeRate });
    syncRingFx.trigger(controller.getState().position, ringKind, ringHex);
    hudRef?.notifyWorldEvent(message, color);
  };

  const triggerOverdrive = (): OverdriveTriggerResult => {
    if (!playing || controller.isGameOver || controller.isReassembling) {
      return { ok: false, reason: 'cooldown', remainingSec: 0 };
    }
    const mode = controller.mode;
    const res = upgradeStore.triggerOverdrive(mode);
    if (res.ok) {
      energyPool.reset();
      syncUpgradeModifiersRef?.({ silent: true });
      cameraRig.addTrauma(0.24);
      emitQuantaActionSuccess(
        'overcharge',
        'signal_complete',
        0xffbe2e,
        0.66,
        1.42,
        'OVERDRIVE SURGE ACTIVE (18S) — 0 ENERGY DRAIN · +35% DMG · +20% SPD',
        '#ffbe2e',
      );
      return res;
    }
    emitQuantaActionBlocked(
      res.reason,
      'OVERDRIVE',
      OVERDRIVE_QUANTA_COST,
      upgradeStore.getOverdriveState(mode).cooldownSec,
    );
    return res;
  };

  const triggerFieldRepair = (): FieldRepairResult => {
    if (!playing || controller.isGameOver || controller.isReassembling) {
      return { ok: false, healAmount: 0, reason: 'cooldown' };
    }
    const mode = controller.mode;
    const curIntegrity = controller.integrity;
    const maxIntegrity = controller.maxIntegrity;
    const res = upgradeStore.triggerFieldRepair(mode, curIntegrity, maxIntegrity);
    if (res.ok) {
      controller.setIntegrity(Math.min(maxIntegrity, curIntegrity + res.healAmount));
      boostDockRef?.flashRepair();
      emitQuantaActionSuccess(
        'handshake',
        'handshake',
        0x24ff9e,
        0.62,
        1.32,
        `FIELD REPAIR +${Math.round(res.healAmount)} INTEGRITY`,
        '#24ff9e',
      );
      return res;
    }
    emitQuantaActionBlocked(
      res.reason,
      'FIELD REPAIR',
      FIELD_REPAIR_QUANTA_COST,
      upgradeStore.getFieldRepairState(mode, curIntegrity, maxIntegrity).cooldownSec,
    );
    return res;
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
    onTriggerOverdrive: () => {
      triggerOverdrive();
    },
    onTriggerFieldRepair: () => {
      triggerFieldRepair();
    },
    onOpenAllMods: () => {
      openUpgradeModal();
    },
  });
  boostDock.setVisible(false);
  boostDockRef = boostDock;

  let requestFormMorphRef: ((formId: PlayerFormId, options?: { free?: boolean }) => MorphResult) | null =
    null;

  const cycleTabLockTarget = (): void => {
    const picked = targetingSystem.cycleTabLock(
      camera,
      controller.getState().position,
      getAllTargetableEntities(),
    );
    if (picked) {
      audio.playSfx('ui_chime', { volume: 0.45, playbackRate: 1.38 });
    }
  };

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
        cycleTabLockTarget();
      },
      onClearLock: () => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        targetingSystem.clearLock();
        playUiChime(0.42, 0.85);
      },
      onTriggerAbility: () => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        triggerActiveVehicleAbilityRef?.();
      },
      onToggleAutoRun: () => {
        if (!playing || isAnyModalOpen()) return;
        audio.unlock();
        inputBindingsRef?.toggleAutoRun();
      },
      onCancelAutoRun: () => {
        inputBindingsRef?.setAutoRun(false);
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
    onSelectDifficulty: (difficulty) => {
      playUiChime(0.45, 1.18);
      settingsStore.update({ difficulty });
    },
    onSelectAllegiance: (allegianceFaction) => {
      playUiChime(0.45, 1.24);
      settingsStore.update({ allegianceFaction });
    },
    onSelectForm: (formId) => {
      if (!playing || isAnyModalOpen()) return;
      audio.unlock();
      requestFormMorphRef?.(formId);
    },
    onRebootRogue: () => startMode('rogue', { fresh: true }),
    onSwitchToSandbox: () => startMode('sandbox'),
    onOpenUpgrades: () => openUpgradeModal(),
    onOpenSaves: () => saveController.openModal(),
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
    onOpenHangar: (factionId) => openVehicleHangar(factionId),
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
          matchMode: 'grid_war',
          inCombat: false,
        });
      }
    },
    onNextTitleVista: () => {
      playUiChime(0.45, 1.24);
      onTitleNextVistaRef?.();
    },
    onTriggerVehicleAbility: () => {
      if (!playing || isAnyModalOpen()) return;
      audio.unlock();
      triggerActiveVehicleAbilityRef?.();
    },
    onExecuteSync: () => {
      if (!playing || isAnyModalOpen()) return;
      audio.unlock();
      tryExecuteSyncRef?.();
    },
  });
  let onTitleNextVistaRef: (() => void) | null = null;
  let triggerActiveVehicleAbilityRef: (() => void) | null = null;
  hudRef = hud;
  hud.setBootStatus(false, 'WARMING SECTORS & CANONICAL SHADERS...');

  let controllerRef: CycleController | null = null;
  let syncActiveFactionWeaponProfileRef: (() => void) | null = null;
  let lastTouchActiveSynced: boolean | null = null;
  const syncTouchUiState = (): void => {
    const active = touchControls.isActive();
    if (lastTouchActiveSynced === active) return;
    lastTouchActiveSynced = active;
    hud.setTouchActive(active);
    onboardingGuide.setTouchActive(active);
  };

  const applyPlayerFactionVehicles = (factionId: FactionId): void => {
    const nextSlotMap = factionFormVisuals.get(factionId);
    if (!nextSlotMap) return;

    const activeSlotId: PlayerFormId = controllerRef?.activeFormId ?? VECTOR_CYCLE_FORM_ID;
    activeVehicleFaction = factionId;

    for (const formId of ALL_PLAYER_FORM_IDS) {
      formRegistry.replace(createFactionFormDefinition(factionId, formId));
    }

    // Guarantee strictly zero stale visuals remain visible from any other faction
    for (const [fid, slotMap] of factionFormVisuals.entries()) {
      if (fid === factionId) continue;
      for (const vis of slotMap.values()) {
        vis.setVisible(false);
        vis.resetTrail();
      }
    }
    formVisuals = nextSlotMap;

    for (const [id, vis] of formVisuals.entries()) {
      vis.resetTrail();
      vis.setVisible(id === activeSlotId);
    }

    if (controllerRef) {
      controllerRef.setAllegianceFaction(factionId);
      const activeVis = formVisuals.get(activeSlotId);
      activeVis?.update(0, controllerRef.getState(), elapsedSec);
    }
    syncActiveFactionWeaponProfileRef?.();
  };

  let activeHudPreset: HudDensityPreset = settingsStore.get().hudPreset;

  const applySettings = (s: Readonly<GlowSettings>): void => {
    activeDifficultyPreset = getDifficultyPreset(s.difficulty);
    activeHudPreset = s.hudPreset;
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
    controllerRef?.setInvertFlightPitch(s.invertFlightPitch);
    controllerRef?.setFallDamageMultiplier(activeDifficultyPreset.fallDamageMultiplier);
    actorSystemRef?.setDifficulty(s.difficulty);
    sovereignCoreSystemRef?.setDifficulty(s.difficulty);
    factionSystemRef?.setAllegiance(s.allegianceFaction);
    factionDiplomacy.setState(s.allegianceFaction, matchModeController.getRules().combatRule);
    syncActiveHomeSpawn(s.allegianceFaction);
    applyPlayerFactionVehicles(s.allegianceFaction);
    if (pledgedFactionId !== s.allegianceFaction) {
      pledgedFactionId = s.allegianceFaction;
      humanFactionById.set(getLocalPilotId(), pledgedFactionId);
      if (netSessionRef?.isInRoom()) {
        netSessionRef.broadcastFactionPledge(pledgedFactionId);
      }
      if (coalitionHudActive) {
        syncCoalitionAiBackfillRef?.();
      }
      syncMultiplayerModalRef?.();
    }
    hud.setTitleRunSetup(s.difficulty, s.allegianceFaction);
    vehicleHangarModal.setActiveAllegiance(s.allegianceFaction);
    touchControls.setMode(s.touchControls);
    syncTouchUiState();
    hud.setHudPreset(s.hudPreset);
    hud.setHintsVisible(s.showHints);
    hud.setTelemetryVisible(s.showTelemetry);
    minimap.setVisible(playing && s.showMinimap && s.hudPreset !== 'minimal');
    minimap.setOrientation(s.minimapOrientation);
    activePoiHudSettings = s.poiHudMarkers;
    if (controllerRef) {
      const dockAllowed =
        playing &&
        !controllerRef.isGameOver &&
        !isAnyModalOpen() &&
        !controllerRef.isReassembling &&
        s.hudPreset !== 'minimal';
      boostDock.setVisible(dockAllowed);
    }
  };
  applySettings(settingsStore.get());
  settingsStore.subscribe(applySettings);

  const notifyFriendlyFireBlocked = (): void => {
    if (!playing) return;
    if (elapsedSec - lastFriendlyFireNoticeAt < 2.5) return;
    lastFriendlyFireNoticeAt = elapsedSec;
    const fid = factionSystemRef?.getAllegiance() ?? settingsStore.get().allegianceFaction;
    const def = FACTION_DEFINITIONS[fid];
    hud.notifyWorldEvent(
      `FRIENDLY FIRE BLOCKED \u2014 ALLIED FACTION (${def.shortCode})`,
      def.cssColor,
    );
  };

  let localDerezzHandledByPilotHit = false;

  const resolveCompetitiveArenaRespawn = (
    pilotId: number,
    pilotFactionId: FactionId,
    seedSalt: number,
  ): { position: THREE.Vector3; yaw: number; baseName: string } => {
    const snap = matchModeController.exportSnapshot();
    const rules = snap.rules;
    const arenaHalf = snap.war.arenaHalfExtent ?? ARENA_HALF_EXTENT_BY_SIZE[rules.arenaSize ?? 'medium'];
    const enemies: { x: number; z: number }[] = [];

    const localId = getLocalPilotId();
    if (pilotId !== localId) {
      const localPos = controllerRef?.getState().position;
      if (
        localPos &&
        canPilotDamagePilot(
          { pilotId, isAi: isAiPilotId(pilotId), factionId: pilotFactionId },
          { pilotId: localId, isAi: false, factionId: pledgedFactionId },
          rules.combatRule,
        )
      ) {
        enemies.push({ x: localPos.x, z: localPos.z });
      }
    }

    for (const remote of remotePlayerManager.getRemoteMapPilots()) {
      if (remote.playerId === pilotId) continue;
      if (
        remote.factionId &&
        canPilotDamagePilot(
          { pilotId, isAi: isAiPilotId(pilotId), factionId: pilotFactionId },
          { pilotId: remote.playerId, isAi: remote.isAi, factionId: remote.factionId },
          rules.combatRule,
        )
      ) {
        enemies.push({ x: remote.x, z: remote.z });
      }
    }

    const avoidPoints: { x: number; z: number }[] = [];
    if (snap.war.ctf) {
      const myCoal = getCoalitionForFaction(pilotFactionId);
      const enemyCoal = myCoal === 'harmonic_pact' ? 'iron_concord' : 'harmonic_pact';
      const enemyFlag = snap.war.ctf.flags[enemyCoal];
      avoidPoints.push({ x: enemyFlag.standX, z: enemyFlag.standZ });
    }
    if (actorSystemRef) {
      for (const a of actorSystemRef.getMapActors()) {
        if (a.role === 'peacekeeper') {
          avoidPoints.push({ x: a.x, z: a.z });
        }
      }
    }

    const activeTunnels = sectorManager.getTunnelsInActiveSectors();
    const chosen = resolveFurthestSafeArenaSpawn({
      arenaHalfExtent: arenaHalf,
      enemies,
      avoidPoints,
      seed: activeWorldSeed ^ seedSalt,
      tunnels: activeTunnels,
      sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
      isPointSafe: (x, z) => isOpenAirArenaPoint(x, z),
    });
    sectorManager.warmupAround(chosen.x, chosen.z, 1);
    const pad = resolveSafeSurfacePose(sectorManager, chosen.x, chosen.z, activeWorldSeed, chosen.y);
    return {
      position: pad.pos,
      yaw: chosen.yaw,
      baseName: 'NEUTRAL ARENA SPAWN',
    };
  };

  const isOpenAirArenaPoint = (x: number, z: number): boolean => {
    if (isChasmAt(x, z, activeWorldSeed)) return false;
    const gy = sectorManager.sampleSurface(x, z).height;
    const tunnels = sectorManager.getTunnelsInActiveSectors();
    if (tunnels.length > 0) {
      if (
        isPointInsideTunnelBore(x, gy + 1.0, z, tunnels, activeWorldSeed) !== null ||
        isPointInMountainTunnel(x, z, tunnels, activeWorldSeed, 6)
      ) {
        return false;
      }
    }
    return sectorManager.resolveHorizontalCollision(x, gy + 1.1, z, 3.4, 0.8, 2.6, 0.55) === null;
  };

  const resolveSafeRespawnPose = (
    fromPos: THREE.Vector3,
  ): { position: THREE.Vector3; yaw: number; baseName: string } => {
    const preferredFaction = factionSystemRef?.getAllegiance() ?? settingsStore.get().allegianceFaction;
    if (isCompetitiveArenaMode(matchModeController.getRules().campaignStyle)) {
      return resolveCompetitiveArenaRespawn(
        getLocalPilotId(),
        preferredFaction,
        Math.floor(elapsedSec * 100) + 17,
      );
    }

    const tmpGatePos = new THREE.Vector3();
    let bestAllied: { x: number; y: number; z: number; distSq: number; code: string } | null = null;
    let bestNeutral: { x: number; y: number; z: number; distSq: number; code: string } | null = null;

    for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
      if (!gate.live) continue;
      if (factionSystemRef?.getStance(gate.factionId) === 'hostile') continue;
      tmpGatePos.set(gate.position[0], gate.position[1], gate.position[2]);
      if (actorSystemRef?.hasHostilesNear(tmpGatePos, 120)) continue;
      const dx = gate.position[0] - fromPos.x;
      const dz = gate.position[2] - fromPos.z;
      const d2 = dx * dx + dz * dz;
      const entry = {
        x: gate.position[0],
        y: gate.position[1],
        z: gate.position[2],
        distSq: d2,
        code: FACTION_DEFINITIONS[gate.factionId].shortCode,
      };
      if (gate.factionId === preferredFaction) {
        if (!bestAllied || d2 < bestAllied.distSq) bestAllied = entry;
      } else if (!bestNeutral || d2 < bestNeutral.distSq) {
        bestNeutral = entry;
      }
    }

    const chosen = bestAllied ?? bestNeutral;
    if (chosen) {
      const pad = resolveSafeSurfacePose(
        sectorManager,
        chosen.x + 14,
        chosen.z,
        activeWorldSeed,
        chosen.y,
      );
      const faceGateYaw = Math.atan2(-(chosen.x - pad.pos.x), -(chosen.z - pad.pos.z));
      return {
        position: pad.pos,
        yaw: faceGateYaw,
        baseName: `${chosen.code} RELAY BASE`,
      };
    }

    syncActiveHomeSpawn(preferredFaction);
    sectorManager.warmupAround(activeHomeSpawnPos.x, activeHomeSpawnPos.z, 2);
    const homeSafe = resolveSafeSurfacePose(
      sectorManager,
      activeHomeSpawnPos.x,
      activeHomeSpawnPos.z,
      activeWorldSeed,
      activeHomeSpawnPos.y,
    );
    return {
      position: homeSafe.pos,
      yaw: activeHomeSpawnYaw,
      baseName: `${FACTION_DEFINITIONS[preferredFaction].shortCode} HOME HUB`,
    };
  };

  const applySafeRespawnSanctuary = (
    respawnPos: THREE.Vector3,
    opts?: { notify?: boolean; baseName?: string },
  ): void => {
    const isComp = isCompetitiveArenaMode(matchModeController.getRules().campaignStyle);
    if (!isComp) {
      actorSystemRef?.clearHostilesAround(respawnPos, 180);
      actorSystemRef?.coolHeat(100);
    }
    respawnProtectionRemainingSec = isComp ? 2.5 : 5.0;
    arrivalGraceRemainingSec = 0;
    if (opts?.notify) {
      hud.notifyWorldEvent(
        isComp
          ? `ARENA RESPAWN · 2.5S SPAWN SHIELD (CANCELS ON FIRE)`
          : `SANCTUARY SAFE \u00b7 ${(opts.baseName ?? 'HOME HUB').toUpperCase()} \u00b7 5S GRACE`,
        '#38f2d0',
      );
    }
  };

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
    allegianceFaction: settingsStore.get().allegianceFaction,
    spawnPosition: spawnPos,
    spawnYaw,
    invertFlightPitch: settingsStore.get().invertFlightPitch,
    callbacks: {
      onBoostStart: () => {
        audio.playSfx('boost_surge', { volume: 0.78 });
      },
      onJump: () => {
        audio.playSfx('jump_launch', { volume: 0.76 });
      },
      onFormMorph: (_prevForm, nextForm, pos) => {
        syncVisibleFormVisual(nextForm);
        cameraRig.setActiveForm(nextForm);
        syncActiveFactionWeaponProfileRef?.();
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
      resolveBaseReassemblyPose: (fallPos) => resolveSafeRespawnPose(fallPos),
      onDerezz: (event) => {
        const isComp = isCompetitiveArenaMode(matchModeController.getRules().campaignStyle);
        let eliminatedNow = matchModeController.isPilotEliminated(getLocalPilotId());
        if (!localDerezzHandledByPilotHit && isMatchAuthority() && isComp) {
          const deathPos = controller.getState().position;
          const deathRes = matchModeController.recordPilotDeath(getLocalPilotId(), {
            position: { x: deathPos.x, y: deathPos.y, z: deathPos.z },
            name: netSessionRef?.callsign ?? 'LOCAL PILOT',
            isAi: false,
            factionId: pledgedFactionId,
          });
          if (deathRes.droppedFlag) {
            hud.notifyWorldEvent('FLAG DROPPED ON FIELD!', '#ffbe2e');
          }
          if (deathRes.elimination) {
            eliminatedNow = true;
            hud.notifyWorldEvent('ELIMINATED · ENTERING SPECTATOR ORBIT', '#ff4270');
          }
        }
        localDerezzHandledByPilotHit = false;
        if (event.mode === 'normal') {
          if (!isComp) {
            upgradeStore.stripQuantaOnDeath('normal');
            syncUpgradeModifiersRef?.({ silent: true });
            syncUpgradeModalRef?.();
          }
          factionSignalSystem.abandonSignal(worldMapStore);
          resetInputs();
          debugForcedSpeed = null;
          getActiveFormVisual().resetTrail();
          beamCutterSystem.reset();
          targetingSystem.clearLock();
          cameraRig.reset();
          reassemblyScanTimer = 0;
          if (eliminatedNow || matchModeController.isPilotEliminated(getLocalPilotId())) {
            controller.cancelReassemblyForSpectator();
            hud.triggerRespawnFlash();
            audio.playSfx('bolt_impact', { volume: 0.72, playbackRate: 0.78 });
            return;
          }
          applySafeRespawnSanctuary(event.respawnPosition);
          syncRingFx.triggerReassemblyScan(event.respawnPosition, 0);
          hud.triggerRespawnFlash();
          audio.playSfx('bolt_impact', { volume: 0.72, playbackRate: 0.78 });
          hud.notifyWorldEvent(
            isComp
              ? 'DEREZZED · REDEPLOYING TO FURTHEST SAFE ARENA SPAWN (2.5S SHIELD)'
              : `DEREZZED · RECOMPILING AT ${(event.baseName ?? 'BASE').toUpperCase()} · QUANTA PURGED`,
            '#ff9f2e',
          );
        } else if (event.mode === 'sandbox') {
          resetInputs();
          getActiveFormVisual().resetTrail();
          cameraRig.reset();
          applySafeRespawnSanctuary(event.respawnPosition, {
            notify: true,
            baseName: event.baseName,
          });
          hud.triggerRespawnFlash();
          audio.playSfx('ui_chime', { volume: 0.7 });
        } else {
          playing = false;
          clearCombatGrace();
          settingsModal.setInActiveRun(false);
          vehicleHangarModal.setInActiveRun(false);
          resetInputs();
          debugForcedSpeed = null;
          upgradeStore.wipeRogueRun();
          upgradeStore.resetRogueRuntime();
          saveController.wipeRogueSave(true);
          audio.playPermadeathDerez();
        }
      },
      onReassemblyComplete: (pos) => {
        const vis = getActiveFormVisual();
        vis.group.scale.setScalar(1);
        vis.resetTrail();
        applySafeRespawnSanctuary(pos);
        morphEffect.trigger(pos, FORM_ACCENT_HEX[controller.activeFormId]);
        syncRingFx.trigger(pos, 'gate_sync', 0x24ff9e);
        audio.playSfx('form_morph', { volume: 0.88 });
        hud.triggerRespawnFlash();
        hud.notifyWorldEvent(
          'PROGRAM RECOMPILED · SANCTUARY SAFE 5S · HARVEST QUANTA TO RESTORE SUBROUTINES',
          '#24ff9e',
        );
      },
      onRogueGameOver: (summary) => {
        upgradeStore.wipeRogueRun();
        upgradeStore.resetRogueRuntime();
        saveController.wipeRogueSave(true);
        hud.showGameOver(summary);
      },
    },
  });
  controllerRef = controller;
  controller.setFallDamageMultiplier(activeDifficultyPreset.fallDamageMultiplier);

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

  const isMatchAuthority = (): boolean => !netSessionRef?.isInRoom() || netSessionRef.isHost();

  const canMorphTo = (formId: PlayerFormId): boolean => {
    const rules = matchModeController.getRules();
    const soloUnlocked = formUnlockStore.isUnlocked(formId, controller.mode);
    const warProgress = matchModeController.getPilotWarProgress(getLocalPilotId());
    return isFormUnlockedUnderRule(formId, rules.unlockRule, warProgress, soloUnlocked);
  };

  const isPilotCombatEnabled = (): boolean => matchModeController.getPhase() === 'active';

  const isPilotHostileToLocal = (pilot: RemoteMapPilot): boolean => {
    if (pilot.isWingman) return false;
    if (!pilot.factionId) return false;
    const combatRule = matchModeController.getRules().combatRule;
    return canPilotDamagePilot(
      { pilotId: getLocalPilotId(), isAi: false, factionId: pledgedFactionId },
      { pilotId: pilot.playerId, isAi: pilot.isAi, factionId: pilot.factionId },
      combatRule,
    );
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
      syncUpgradeModifiersRef?.({ silent: true });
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
          saveController.triggerMilestoneAutosave();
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
  factionSystemRef = factionSystem;

  const quantaSystem = new QuantaSystem({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onQuantaCollect: (ev) => {
      if (!playing) return;
      const quantaGain = scaleQuantaReward(ev.quantaValue);
      energyPool.restore(ev.energyValue);
      upgradeStore.addQuanta(quantaGain, controller.mode);
      syncUpgradeModifiersRef?.();
      syncUpgradeModalRef?.();
      audio.playSfx('ui_chime', {
        volume: 0.55 + (ev.tier - 1) * 0.1,
        playbackRate: 1.28 + (ev.tier - 1) * 0.14,
      });
      if (ev.tier >= 2) {
        const spec = QUANTA_TIER_SPECS[ev.tier];
        hud.notifyWorldEvent(
          `+${quantaGain} ◈ QUANTA · ${spec.label}`,
          ev.tier === 3 ? '#ff7ef2' : '#ffbe2e',
        );
      }
      if (ev.tier === 3) {
        triggerMilestoneCelebration(
          {
            tier: 'major',
            eyebrow: 'PRISM SINGULARITY ABSORBED',
            title: 'TIER-3 PRISM SINGULARITY',
            actionChip: `+${quantaGain} ◈ QUANTA · +${Math.round(ev.energyValue)} ENERGY`,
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
      worldMapSyncDirty = true;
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
      saveController.triggerMilestoneAutosave();
    },
  });

  const handleSignalCompletion = (ev: SignalCompletionEvent | null): void => {
    if (!ev) return;
    const def = FACTION_DEFINITIONS[ev.signal.factionId];
    if (ev.outcome === 'completed') {
      const signalQuanta = scaleQuantaReward(45);
      factionSystem.adjustStanding(ev.signal.factionId, ev.standingGain, 'signal_complete');
      upgradeStore.addQuanta(signalQuanta, controller.mode);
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
        `SIGNAL COMPLETE · ${ev.signal.title} · +${ev.standingGain} ${def.shortCode} · +${signalQuanta} ◈ Q`,
        '#ffbe2e',
      );
      triggerMilestoneCelebration(
        {
          tier: 'major',
          eyebrow: 'FACTION SIGNAL COMPLETE',
          title: `SIGNAL COMPLETE · ${ev.signal.title.toUpperCase()}`,
          actionChip: `+${signalQuanta} ◈ QUANTA · +${ev.standingGain} ${def.shortCode} STANDING`,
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

  const escalateGridHeat = (delta: number, sourcePos?: THREE.Vector3): void => {
    if (!playing || controller.mode === 'sandbox') return;
    actorSystemRef?.addHeat(delta, sourcePos);
  };

  const destruction = new DestructionSystem({
    scene,
    sectorManager,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    diplomacy: factionDiplomacy,
    onStructureDestroy: (event) => {
      const byPlayer = event.source === 'player';
      const idLower = event.structureId.toLowerCase();
      if (byPlayer) {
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
      }

      const creditFaction = pendingStructureAttackerFaction ?? pledgedFactionId;

      if (event.kind === 'relay_gate') {
        silencedRelayGateIds.add(event.structureId);
        actorSystemRef?.notifyGateDestroyed(event.structureId);
        handleSignalCompletion(
          factionSignalSystem.notifyGateDestroyed(event.structureId, worldMapStore, byPlayer),
        );
        if (isMatchAuthority()) {
          matchModeController.recordGateSilenced(
            creditFaction,
            byPlayer ? getLocalPilotId() : undefined,
          );
        }
        if (byPlayer) {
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
          saveController.triggerMilestoneAutosave();
        }
      } else if (event.kind === 'blueprint_vault') {
        if (byPlayer) {
          escalateGridHeat(22, event.point);
          const vault = sectorManager
            .getBlueprintVaultsInActiveSectors()
            .find((v) => v.vaultId === event.structureId);
          if (vault) {
            saveController.markVaultCoreSpawned(vault.vaultId);
            quantaSystem.spawnBlueprintCore(event.point, vault.formId, vault.vaultId, sectorManager);
            const meta = FORM_REWARD_META[vault.formId];
            hud.notifyWorldEvent(
              `VAULT BREACHED · COLLECT [${meta.slot}] ${meta.shortLabel} BLUEPRINT CORE`,
              meta.accentCss,
            );
          }
        }
      } else {
        if (byPlayer) {
          escalateGridHeat(8, event.point);
        }
        if (isMatchAuthority()) {
          matchModeController.recordStructureDestroyed(
            creditFaction,
            byPlayer ? getLocalPilotId() : undefined,
          );
        }
      }
      handleSignalCompletion(
        factionSignalSystem.notifyStructureDestroyed(event.structureId, worldMapStore, byPlayer),
      );
      worldMapSyncDirty = true;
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
    diplomacy: factionDiplomacy,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    dataStreamSystem,
    useFactionCombatProfiles: true,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    onNexusViolation: () => {
      if (playing) {
        hud.notifyWorldEvent(
          'NEXUS PEACEKEEPER ALERT — CEASE FIRE IN NEUTRAL HUB!',
          '#eaf4ff',
        );
      }
    },
    onWardenProvoked: (attackerPilotId, source) => {
      if (!isMatchAuthority()) return;
      const pid = attackerPilotId ?? (source === 'player' ? getLocalPilotId() : null);
      if (pid === null) return;
      const name =
        pid === getLocalPilotId()
          ? netSessionRef?.callsign ?? 'LOCAL PILOT'
          : (aiPilotSystem.getPilot(pid)?.name ?? pilotNameById.get(pid) ?? `PILOT-${pid}`);
      const bounty = matchModeController.recordWardenProvocation(pid, {
        name,
        isAi: isAiPilotId(pid),
        factionId: resolvePilotFactionId(pid),
      });
      if (bounty && playing) {
        hud.notifyWorldEvent(
          `⚠ NEUTRAL WARDEN PROVOKED BY ${name.toUpperCase()} — BOUNTY LOCK ENGAGED!`,
          '#dceeff',
        );
      }
    },
    onPeacekeeperHitPilot: (targetPilotId, damage, point) => {
      if (!isMatchAuthority()) return;
      tmpPeacekeeperHitDir.set(0, 1, 0);
      applyNonLocalPilotDamage({
        targetPilotId,
        attackerPilotId: null,
        attackerFaction: null,
        damage,
        hitPoint: point,
        hitDir: tmpPeacekeeperHitDir,
        bankShot: false,
        isBeam: false,
        isPeacekeeper: true,
      });
    },
    onStructureBuilt: (event) => {
      if (playing && event.assistedByPlayer) {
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
      if (dist <= 160) {
        const proximity = Math.max(0.25, 1 - dist / 160);
        audio.playDataChatter(proximity, event.kind === 'stage_expansion' ? 2 : 1);
      }
      const assisted = Boolean(event.assistedByPlayer);
      if (assisted) {
        const overchargeBonus = event.kind === 'stage_expansion';
        const grandPlanQuanta = scaleQuantaReward(30);
        if (overchargeBonus) {
          upgradeStore.addQuanta(grandPlanQuanta, controller.mode);
          syncUpgradeModifiersRef?.();
          syncUpgradeModalRef?.();
          triggerMilestoneCelebration(
            {
              tier: 'major',
              eyebrow: 'GRAND PLAN EXPANSION COMPLETE',
              title: `${def.displayName.toUpperCase()} · ${event.label.toUpperCase()}`,
              actionChip: `+${grandPlanQuanta} ◈ QUANTA · BUILDER OVERCHARGE COMPLETE`,
              accentColor: def.cssColor,
              icon: 'grand_plan',
            },
            def.glowHex,
            controller.getState().position,
          );
        }
        hud.notifyWorldEvent(
          `${def.displayName.toUpperCase()} · ${event.label}${overchargeBonus ? ` · +${grandPlanQuanta} ◈ Q` : ''}`,
          def.cssColor,
        );
      }
      if (event.kind === 'stage_expansion' && event.megastructureId) {
        if (isMatchAuthority()) {
          matchModeController.recordGrandPlanStage(
            event.factionId,
            assisted ? getLocalPilotId() : undefined,
          );
        }
        if (assisted) {
          handleSignalCompletion(
            factionSignalSystem.notifyGrandPlanStageAdvanced(
              event.megastructureId,
              controller.getState().position,
              worldMapStore,
              true,
            ),
          );
        }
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
      playSpatialSfx('shard_shatter', event.position, 0.85, 140, 0.2, 0.95);
      if (!event.byPlayer) return;
      const def = FACTION_DEFINITIONS[event.factionId];
      const hostileRole = isHostileActorRole(event.role);
      escalateGridHeat(hostileRole ? 14 : 16, event.position);
      if (
        isMatchAuthority() &&
        hostileRole &&
        areFactionsHostileUnderRule(
          pledgedFactionId,
          event.factionId,
          matchModeController.getRules().combatRule,
        )
      ) {
        matchModeController.recordCombatKill(pledgedFactionId, getLocalPilotId());
      }
      hud.notifyWorldEvent(
        `${def.shortCode} ${formatActorRoleLabel(event.role)} DEREZZED · +QUANTA`,
        def.cssColor,
      );
    },
    onGateDispatchStart: (event) => {
      if (!playing) return;
      if (!isHostileActorRole(event.role)) return;
      const def = FACTION_DEFINITIONS[event.factionId];
      const dist = controller.getState().position.distanceTo(event.position);
      const proximity = Math.max(0.25, 1 - dist / 180);
      audio.playRelayWarning(proximity);
      hud.notifyWorldEvent(
        `${def.shortCode} RELAY GATE DISPATCHING ${formatActorRoleLabel(event.role)}`,
        '#ff3a5c',
      );
    },
    onPlayerHit: (damage, _factionId, point, incomingDir) => {
      if (isCombatGraceActive()) return;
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
  const SOVEREIGN_HIT_PREFIX = 'sovereign:';

  const sovereignCoreSystem = new SovereignCoreSystem(scene, {
    worldSeed: activeWorldSeed,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    sampleTerrainHeight: (x, z) => evalBaseTerrainHeight(x, z, activeWorldSeed),
    trackMaterial: (mat) => pipeline.trackMaterial(mat),
    onCoreSweepHit: (_coreId, damage, corePos) => {
      if (isCombatGraceActive()) return;
      const st = controller.getState();
      const relAngle = computeRelativeDamageAngle(
        st.yaw,
        corePos.x - st.position.x,
        corePos.z - st.position.z,
      );
      pendingIncomingDamageAngle = relAngle;
      controller.applyDamage(damage, 'combat');
      pendingIncomingDamageAngle = null;
      hud.notifyIncomingDamage(relAngle);
      cameraRig.addTrauma(0.55);
      lastCombatEventAt = elapsedSec;
    },
    onPylonDestroyed: (ev) => {
      const pylonQuanta = scaleQuantaReward(ev.quantaReward);
      upgradeStore.addQuanta(pylonQuanta, controller.mode);
      if (playing) {
        hud.notifyHitConfirmed('kill');
        audio.playHitConfirm('kill');
        audio.playSfx('structure_collapse', { volume: 0.72, playbackRate: 1.18 });
      }
      syncRingFx.trigger(ev.position, 'signal_complete', 0xffd25a);
      cameraRig.addTrauma(0.45);
      escalateGridHeat(18, ev.position);
      const st = controller.getState();
      const spawnPos = ev.position.clone().add(new THREE.Vector3(6, 4, 6));
      actorSystem.spawnHostileArchetype(ev.spawnDefenderRole, spawnPos, undefined, {
        faceTargetPos: st.position,
      });
      hud.notifyWorldEvent(
        ev.coreExposed
          ? `ALL PYLONS SHATTERED · SOVEREIGN CORE EXPOSED! (+${pylonQuanta} Q)`
          : `SHIELD PYLON DESTROYED · +${pylonQuanta} Q · ${ev.remainingPylons} REMAINING`,
        ev.coreExposed ? '#2cf6ff' : '#ffd25a',
      );
      syncUpgradeModifiersRef?.({ silent: true });
      syncUpgradeModalRef?.();
    },
    onCoreLiberated: (ev) => {
      const coreQuanta = scaleQuantaReward(ev.quantaReward);
      upgradeStore.addQuanta(coreQuanta, controller.mode);
      actorSystem.coolHeat(60);
      cameraRig.addTrauma(0.75);
      const tier = ev.allLiberated ? 'grand' : 'major';
      const accentHex = ev.allLiberated ? 0xffbe2e : 0x2cf6ff;
      const accentCss = ev.allLiberated ? '#ffbe2e' : '#2cf6ff';
      if (playing) {
        audio.playCelebrationFanfare(tier);
      }
      celebrationFx.trigger(ev.position, accentHex, tier);
      celebrationBanner.enqueue({
        tier,
        eyebrow: ev.allLiberated
          ? 'GRID CONVERGENCE ACHIEVED'
          : `SOVEREIGN CORE LIBERATED · ${ev.liberatedCount}/${ev.totalCores}`,
        title: ev.allLiberated
          ? 'ALL 4 SOVEREIGN CORES LIBERATED!'
          : `${ev.name} LIBERATED · ${ev.liberatedCount}/${ev.totalCores}`,
        actionChip: ev.allLiberated
          ? `+${coreQuanta} ◈ QUANTA · HEAT -60 · GRID CONVERGED`
          : `+${coreQuanta} ◈ QUANTA · HEAT -60 · ${ev.totalCores - ev.liberatedCount} REMAINING`,
        accentColor: accentCss,
        icon: 'star',
      });
      if (isMatchAuthority()) {
        matchModeController.recordCitadelShattered(ev.coreId, pledgedFactionId, getLocalPilotId());
      }
      hud.clearWorldToast();
      saveController.triggerMilestoneAutosave();
      syncUpgradeModifiersRef?.({ silent: true });
      syncUpgradeModalRef?.();
    },
  });
  sovereignCoreSystemRef = sovereignCoreSystem;
  applySettings(settingsStore.get());

  const getAllTargetableEntities = (): TargetableEntity[] => {
    const base = actorSystem.getTargetableActors();
    const extras: TargetableEntity[] = [];
    const playerPos = controller.getState().position;
    for (const st of sovereignCoreSystem.getInteractableTargets(playerPos, 240)) {
      extras.push({
        id: `${SOVEREIGN_HIT_PREFIX}${st.id}`,
        label: st.targetKind === 'core' && st.shielded ? `[SHIELDED] ${st.label}` : st.label,
        kind: st.targetKind === 'core' ? 'sovereign_core' : 'sovereign_pylon',
        accentColor: st.accentColor,
        position: st.position,
        velocity: new THREE.Vector3(),
        hp: st.hp,
        maxHp: st.maxHp,
        hostile: true,
        hitRadius: st.hitRadius,
      });
    }
    if (isPilotCombatEnabled()) {
      for (const pilot of remotePlayerManager.getRemoteMapPilots()) {
        if (!isPilotHostileToLocal(pilot)) continue;
        const aiState = aiPilotSystem.getPilot(pilot.playerId);
        if (aiState && (aiState.derezzed || aiState.eliminated)) continue;
        const health = getPilotHealthValues(pilot.playerId);
        if (!health.alive) continue;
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
          hp: health.hp,
          maxHp: health.maxHp,
          hostile: true,
          hitRadius: 3.4,
        });
      }
    }
    return extras.length > 0 ? [...base, ...extras] : base;
  };

  const AI_COMPETITIVE_RESPAWN_DELAY_SEC = 3.5;
  const tmpPeacekeeperHitDir = new THREE.Vector3(0, 1, 0);

  const getPilotHealthValues = (pilotId: number): { hp: number; maxHp: number; alive: boolean } => {
    if (isAiPilotId(pilotId)) {
      const health = aiPilotSystem.getPilotHealth(pilotId);
      if (!health) return { hp: 0, maxHp: 100, alive: false };
      return {
        hp: health.hp + health.shield,
        maxHp: health.maxHp + health.maxShield,
        alive: !health.derezzed && !health.eliminated && health.hp > 0,
      };
    }
    const hp = factionWarPilotHp.get(pilotId) ?? 100;
    return { hp, maxHp: 100, alive: hp > 0 };
  };

  const resolveAiPilotRespawnPose = (pilot: AiPilotState): AiPilotRespawnPose => {
    const style = matchModeController.getRules().campaignStyle;
    if (isCompetitiveArenaMode(style)) {
      const spawn = resolveCompetitiveArenaRespawn(
        pilot.pilotId,
        pilot.factionId,
        pilot.pilotId + Math.floor(elapsedSec * 10),
      );
      return {
        x: spawn.position.x,
        y: spawn.position.y,
        z: spawn.position.z,
        yaw: spawn.yaw,
      };
    }
    const resolved = resolveFactionHomeSpawn(pilot.factionId, activeWorldSeed, spawnPos);
    const gy = sectorManager.sampleSurface(resolved.x, resolved.z).height;
    const altOffset =
      pilot.preferredFormId === 'delta_wing'
        ? 11.5
        : pilot.preferredFormId === 'hover_prism'
          ? 3.2
          : 1.05;
    return {
      x: resolved.x,
      y: gy + altOffset,
      z: resolved.z,
      yaw: resolved.yaw,
    };
  };

  const intersectRaySphere = (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    maxDist: number,
  ): number | null => {
    const ocx = origin.x - cx;
    const ocy = origin.y - cy;
    const ocz = origin.z - cz;
    const b = ocx * direction.x + ocy * direction.y + ocz * direction.z;
    const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const sqrtD = Math.sqrt(disc);
    let t = -b - sqrtD;
    if (t < 0.25) t = -b + sqrtD;
    return t >= 0.25 && t < maxDist ? t : null;
  };

  const buildSphereWorldHit = (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    t: number,
    cx: number,
    cy: number,
    cz: number,
    structureId: string,
  ): WorldHit => {
    const point = new THREE.Vector3(
      origin.x + direction.x * t,
      origin.y + direction.y * t,
      origin.z + direction.z * t,
    );
    const normal = new THREE.Vector3(point.x - cx, point.y - cy, point.z - cz);
    if (normal.lengthSq() < 1e-5) normal.set(0, 1, 0);
    else normal.normalize();
    return {
      point,
      normal,
      distance: t,
      structureId,
      surfaceClass: 'actor',
    };
  };

  const raycastSovereignTargets = (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): WorldHit | null => {
    const targets = sovereignCoreSystem.getInteractableTargets(origin, maxDistance + 16);
    if (targets.length === 0) return null;
    let bestDist = maxDistance;
    let bestHit: WorldHit | null = null;
    for (const target of targets) {
      const t = intersectRaySphere(
        origin,
        direction,
        target.position.x,
        target.position.y,
        target.position.z,
        target.hitRadius,
        bestDist,
      );
      if (t !== null) {
        bestDist = t;
        bestHit = buildSphereWorldHit(
          origin,
          direction,
          t,
          target.position.x,
          target.position.y,
          target.position.z,
          `${SOVEREIGN_HIT_PREFIX}${target.id}`,
        );
      }
    }
    return bestHit;
  };

  const raycastRemotePilots = (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): WorldHit | null => {
    if (!isPilotCombatEnabled()) return null;
    const pilots = remotePlayerManager.getRemoteMapPilots();
    if (pilots.length === 0) return null;
    let bestDist = maxDistance;
    let bestHit: WorldHit | null = null;
    for (const pilot of pilots) {
      if (!isPilotHostileToLocal(pilot)) continue;
      if (pilot.isAi && aiPilotSystem.getPilotHealth(pilot.playerId)?.derezzed) continue;
      const t = intersectRaySphere(origin, direction, pilot.x, pilot.y + 1.4, pilot.z, 3.2, bestDist);
      if (t !== null) {
        bestDist = t;
        bestHit = buildSphereWorldHit(
          origin,
          direction,
          t,
          pilot.x,
          pilot.y + 1.4,
          pilot.z,
          `${PILOT_HIT_PREFIX}${pilot.playerId}`,
        );
      }
    }
    return bestHit;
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
    if (isCombatGraceActive()) return;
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

  const applyNonLocalPilotDamage = (opts: {
    targetPilotId: number;
    attackerPilotId: number | null;
    attackerFaction: FactionId | null;
    damage: number;
    hitPoint: THREE.Vector3;
    hitDir: THREE.Vector3;
    bankShot: boolean;
    isBeam: boolean;
    isPeacekeeper?: boolean;
  }): void => {
    const {
      targetPilotId,
      attackerPilotId,
      attackerFaction,
      damage,
      hitPoint,
      hitDir,
      bankShot,
      isBeam,
      isPeacekeeper,
    } = opts;
    const localId = getLocalPilotId();
    const attackerIsLocalPlayer = attackerPilotId !== null && attackerPilotId === localId;
    const targetIsAi = isAiPilotId(targetPilotId);
    const targetFaction = resolvePilotFactionId(targetPilotId);
    const isComp = isCompetitiveArenaMode(matchModeController.getRules().campaignStyle);

    let killed = false;
    const deathPos = hitPoint.clone();
    let callsign = pilotNameById.get(targetPilotId) ?? `PILOT-${targetPilotId}`;

    if (targetIsAi) {
      const aiRes = aiPilotSystem.applyPilotDamage(targetPilotId, damage, {
        respawnDelaySec: isComp
          ? AI_COMPETITIVE_RESPAWN_DELAY_SEC
          : AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC,
        attackerId: attackerPilotId,
      });
      if (!aiRes) {
        return;
      }
      killed = aiRes.killed;
      deathPos.copy(aiRes.position);
      callsign = aiRes.callsign;
    } else {
      const nextHp = (factionWarPilotHp.get(targetPilotId) ?? 100) - damage;
      if (nextHp <= 0) {
        killed = true;
        factionWarPilotHp.set(targetPilotId, 100);
      } else {
        factionWarPilotHp.set(targetPilotId, nextHp);
      }
    }

    if (!killed) {
      if (attackerIsLocalPlayer) {
        triggerHitConfirm(bankShot ? 'crit' : 'normal', isBeam);
      }
      syncRingFx.trigger(hitPoint, 'handshake', isPeacekeeper ? 0xdceeff : 0xff3a5c);
      return;
    }

    const hadBounty =
      attackerPilotId !== null && matchModeController.hasActiveWardenBounty(attackerPilotId);
    if (attackerPilotId !== null && attackerFaction !== null) {
      matchModeController.recordCombatKill(attackerFaction, attackerPilotId);
    }
    const deathRes = matchModeController.recordPilotDeath(targetPilotId, {
      position: { x: deathPos.x, y: deathPos.y, z: deathPos.z },
      name: callsign,
      isAi: targetIsAi,
      factionId: targetFaction,
      sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
    });

    if (targetIsAi) {
      if (deathRes.elimination) {
        aiPilotSystem.markPilotEliminated(targetPilotId);
      }
      const aiPilot = aiPilotSystem.getPilot(targetPilotId);
      if (aiPilot) {
        remotePlayerManager.setDirectLocalPose(targetPilotId, aiPilotSystem.toPosePacket(aiPilot), {
          name: aiPilot.name,
          isAi: true,
          factionId: aiPilot.factionId,
          isWingman: false,
          hasCrown: false,
          carryingFlag: false,
        });
      }
    }

    if (targetingSystem.activeTargetId === `${PILOT_HIT_PREFIX}${targetPilotId}`) {
      targetingSystem.clearLock();
    }

    const targetDef = FACTION_DEFINITIONS[targetFaction];
    destruction.spawnActorShatterBurst(deathPos, hitDir, targetDef.baseColor, targetDef.glowColor);
    playSpatialSfx('shard_shatter', deathPos, 0.92, 160, 0.2, 0.9);
    syncRingFx.trigger(
      deathPos,
      'overcharge',
      isPeacekeeper
        ? 0xdceeff
        : attackerFaction
          ? FACTION_DEFINITIONS[attackerFaction].glowHex
          : targetDef.glowHex,
    );

    if (isComp) {
      if (deathRes.droppedFlag) {
        hud.notifyWorldEvent('ENEMY CARRIER DOWN · FLAG DROPPED ON FIELD!', '#ffbe2e');
      }
      if (
        attackerPilotId !== null &&
        !hadBounty &&
        matchModeController.hasActiveWardenBounty(attackerPilotId)
      ) {
        hud.notifyWorldEvent(
          '⚠ WARDEN BOUNTY LOCK — NEUTRAL WARDENS HUNTING RAMPAGE!',
          '#dceeff',
        );
      }
    }

    if (attackerIsLocalPlayer) {
      triggerHitConfirm('kill', false);
      if (!isComp) {
        quantaSystem.spawnShards(deathPos, 4, 3.6, sectorManager, 1);
        quantaSystem.spawnShards(deathPos, 1, 2.2, sectorManager, 2);
        hud.notifyWorldEvent(`${callsign.toUpperCase()} DEREZZED · +QUANTA`, targetDef.cssColor);
      } else if (attackerFaction) {
        hud.notifyWorldEvent(
          `${callsign.toUpperCase()} DEREZZED · +25 ${FACTION_DEFINITIONS[attackerFaction].shortCode}`,
          FACTION_DEFINITIONS[attackerFaction].cssColor,
        );
      }
    } else if (isPeacekeeper && playing) {
      hud.notifyWorldEvent(`NEUTRAL WARDEN DEREZZED ${callsign.toUpperCase()}!`, '#dceeff');
    }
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
    const attackerFaction = resolvePilotFactionId(attackerPilotId);
    const targetFaction = resolvePilotFactionId(targetPilotId);
    const attackerIsAi = isAiPilotId(attackerPilotId);
    const targetIsAi = isAiPilotId(targetPilotId);
    const isBeam = weapon === 'beam';

    if (targetIsAi && aiPilotSystem.getPilotHealth(targetPilotId)?.derezzed) {
      return;
    }

    if (!isMatchAuthority()) {
      const combatRule = matchModeController.getRules().combatRule;
      if (
        !canPilotDamagePilot(
          { pilotId: attackerPilotId, isAi: attackerIsAi, factionId: attackerFaction },
          { pilotId: targetPilotId, isAi: targetIsAi, factionId: targetFaction },
          combatRule,
        )
      ) {
        return;
      }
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

    const res = matchModeController.applyPilotHit({
      targetPilotId,
      attackerPilotId,
      attackerIsAi,
      targetIsAi,
      attackerFactionId: attackerFaction,
      targetFactionId: targetFaction,
      weapon,
      damage,
      bankShot,
      targetFormId,
      dir: [direction.x, direction.y, direction.z],
    });

    if (res.friendlyFireBlocked || !res.allowed) {
      if (res.friendlyFireBlocked && attackerPilotId === localId && elapsedSec - lastFriendlyFireNoticeAt >= 2.0) {
        lastFriendlyFireNoticeAt = elapsedSec;
        hud.notifyWorldEvent('ALLIED COALITION PILOT · FRIENDLY FIRE BLOCKED', '#24ff9e');
      }
      return;
    }

    const appliedDamage = res.damageApplied > 0 ? res.damageApplied : damage;

    if (targetPilotId === localId) {
      const prePos = controller.getState().position;
      const preX = prePos.x;
      const preY = prePos.y;
      const preZ = prePos.z;
      localDerezzHandledByPilotHit = true;
      applyIncomingPilotDamageToLocal(attackerPilotId, appliedDamage, direction);
      const derezzed =
        controller.integrity <= 0 || controller.isReassembling || controller.isGameOver;
      if (derezzed) {
        const hadBounty = matchModeController.hasActiveWardenBounty(attackerPilotId);
        matchModeController.recordCombatKill(attackerFaction, attackerPilotId);
        if (isCompetitiveArenaMode(matchModeController.getRules().campaignStyle)) {
          const deathRes = matchModeController.recordPilotDeath(localId, {
            position: { x: preX, y: preY, z: preZ },
            name: netSessionRef?.callsign ?? 'LOCAL PILOT',
            isAi: false,
            factionId: pledgedFactionId,
          });
          if (deathRes.droppedFlag) {
            hud.notifyWorldEvent('FLAG DROPPED ON FIELD!', '#ffbe2e');
          }
          if (!hadBounty && matchModeController.hasActiveWardenBounty(attackerPilotId)) {
            hud.notifyWorldEvent('⚠ WARDEN BOUNTY LOCK — RAMPAGE DETECTED!', '#dceeff');
          }
          if (deathRes.elimination) {
            controller.cancelReassemblyForSpectator();
            beamCutterSystem.reset();
            resetInputs();
            targetingSystem.clearLock();
            hud.notifyWorldEvent('ELIMINATED · ENTERING SPECTATOR ORBIT', '#ff4270');
          }
        }
        syncRingFx.trigger(hitPoint, 'overcharge', FACTION_DEFINITIONS[attackerFaction].glowHex);
        hud.notifyWorldEvent(
          `DEREZZED BY HOSTILE PILOT · +25 ${FACTION_DEFINITIONS[attackerFaction].shortCode}`,
          FACTION_DEFINITIONS[attackerFaction].cssColor,
        );
      } else {
        localDerezzHandledByPilotHit = false;
        syncRingFx.trigger(hitPoint, 'handshake', 0xff3a5c);
      }
      return;
    }

    if (netSessionRef?.isHost() && !targetIsAi) {
      netSessionRef.sendHostPilotHit(
        targetPilotId,
        attackerPilotId,
        weapon,
        appliedDamage,
        [hitPoint.x, hitPoint.y, hitPoint.z],
        [direction.x, direction.y, direction.z],
        bankShot,
      );
    }

    applyNonLocalPilotDamage({
      targetPilotId,
      attackerPilotId,
      attackerFaction,
      damage: appliedDamage,
      hitPoint,
      hitDir: direction,
      bankShot,
      isBeam,
    });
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
    getActivePerimeterExtent: () => sectorManager.getActivePerimeterExtent(),
    getOverheadCeilingAgl: () => sectorManager.getOverheadCeilingAgl(),
    getOverheadCeilingWorldY: () => sectorManager.getOverheadCeilingWorldY(),
    moveEntity: (pos, delta, opts, out) => sectorManager.moveEntity(pos, delta, opts, out),
    stepProjectile: (prevPos, nextPos, opts, out) =>
      stepProjectile(combatWorldQuery, prevPos, nextPos, opts, out),
    hasLineOfSight: (from, to, targetMargin, ignoreSourceId) =>
      sectorManager.hasLineOfSight(from, to, targetMargin, ignoreSourceId),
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
          actorRole: actorHit.role,
          surfaceClass: 'actor',
        };
      }
      const sovereignHit = raycastSovereignTargets(origin, direction, bestDist);
      if (sovereignHit && sovereignHit.distance < bestDist) {
        bestDist = sovereignHit.distance;
        bestHit = sovereignHit;
      }
      const pilotHit = raycastRemotePilots(origin, direction, bestDist);
      if (pilotHit && pilotHit.distance < bestDist) {
        bestHit = pilotHit;
      }
      return bestHit;
    },
  };

  const notifySovereignShieldDeflected = (): void => {
    if (elapsedSec - lastSovereignShieldToastAt >= 4.5) {
      lastSovereignShieldToastAt = elapsedSec;
      hud.notifyWorldEvent(
        'SHIELD ACTIVE — BREAK 3 PYLONS OR PIERCE WITH MIRROR BEAM!',
        '#ff3ea5',
      );
    }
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
    beamMeta?: BeamDamageMeta,
  ): void => {
    if (!hit.structureId) return;
    const isBeam = weapon === 'beam';

    if (hit.structureId.startsWith(SOVEREIGN_HIT_PREFIX)) {
      const targetId = hit.structureId.slice(SOVEREIGN_HIT_PREFIX.length);
      const shieldPiercing = isBeam ? Boolean(beamMeta?.shieldPiercing) : false;
      const sovRes = sovereignCoreSystem.damageTarget(targetId, damage, {
        shieldPiercing,
        hitPoint: hit.point,
      });
      if (sovRes.hit) {
        lastCombatEventAt = elapsedSec;
        if (sovRes.shieldDeflected) {
          triggerHitConfirm('armor', isBeam);
          notifySovereignShieldDeflected();
        } else {
          triggerHitConfirm(
            sovRes.coreLiberated || sovRes.pylonDestroyed
              ? 'kill'
              : sovRes.shieldPierced || bounces > 0
                ? 'crit'
                : 'normal',
            isBeam,
          );
        }
      }
      return;
    }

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
      const shieldPiercing = isBeam ? Boolean(beamMeta?.shieldPiercing) : false;
      const effectiveDamage =
        isBeam && hit.actorRole === 'aegis_bastion' && beamMeta
          ? damage * (beamMeta.shieldDamageMultiplier ?? 1)
          : damage;
      const actorRes = actorSystem.damageActor(actorId, effectiveDamage, hit.point, direction, {
        hitFromPos: controller.getState().position,
        shieldPiercing,
        source: 'player',
        attackerPilotId: getLocalPilotId(),
      });
      if (actorRes.friendlyFireBlocked) {
        notifyFriendlyFireBlocked();
        return;
      }
      if (actorRes.handled) {
        if (actorRes.shieldDeflected) {
          triggerHitConfirm('armor', isBeam);
        } else {
          triggerHitConfirm(
            actorRes.destroyed ? 'kill' : bounces > 0 ? 'crit' : 'normal',
            isBeam,
          );
        }
      }
      if (announceBankShot && bounces > 0 && actorRes.handled) {
        hud.notifyWorldEvent(
          `BANK SHOT +25% · ${Math.round(effectiveDamage)} DMG (${bounces}X RICOCHET)`,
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
    const res = destruction.applyHit(hit.structureId, hit.point, direction, damage, {
      source: 'player',
    });
    if (res.friendlyFireBlocked) {
      notifyFriendlyFireBlocked();
      return;
    }
    if (res.handled) {
      triggerHitConfirm(
        res.destroyed ? 'kill' : bounces > 0 ? 'crit' : 'normal',
        isBeam,
      );
      if (
        !res.destroyed &&
        found?.part.spec.kind !== 'relay_gate' &&
        elapsedSec - lastStructureDamageHeatAt >= 3.5
      ) {
        lastStructureDamageHeatAt = elapsedSec;
        escalateGridHeat(8, hit.point);
      }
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
    shieldPiercing?: boolean;
    computeDamage: (distance: number) => number;
  }): { kills: number; hits: number } => {
    const blastDir = new THREE.Vector3();
    let kills = 0;
    let hits = 0;
    let anyShieldDeflected = false;

    if (opts.includeDestructibles) {
      const hitDestructibles = sectorManager.getDestructiblesInRadius(opts.origin, opts.radius);
      for (const item of hitDestructibles) {
        const dmg = opts.computeDamage(item.distance);
        if (dmg <= 0) continue;
        blastDir.subVectors(item.position, opts.origin);
        if (blastDir.lengthSq() < 1e-4) blastDir.set(0, 1, 0);
        else blastDir.normalize();

        const ownerFaction =
          item.factionId ??
          biomeToOwnerFaction(sectorManager.getBiomeInfoAt(item.position.x, item.position.z).id);
        if (item.kind === 'blueprint_vault') {
          triggerVaultHeistAlarm(item.id, ownerFaction);
        }
        const res = destruction.applyHit(item.id, item.position, blastDir, dmg, {
          source: 'player',
        });
        if (res.friendlyFireBlocked) {
          notifyFriendlyFireBlocked();
          continue;
        }
        if (res.handled) {
          hits++;
        }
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
    const playerPos = controller.getState().position;
    for (const a of hitActors) {
      const dmg = opts.computeDamage(a.distance);
      if (dmg <= 0) continue;
      blastDir.subVectors(a.position, opts.origin);
      if (blastDir.lengthSq() < 1e-4) blastDir.set(0, 1, 0);
      else blastDir.normalize();
      const actorRes = actorSystem.damageActor(a.actorId, dmg, a.position, blastDir, {
        hitFromPos: playerPos,
        shieldPiercing: Boolean(opts.shieldPiercing),
        source: 'player',
        attackerPilotId: getLocalPilotId(),
      });
      if (actorRes.friendlyFireBlocked) {
        notifyFriendlyFireBlocked();
        continue;
      }
      if (!actorRes.handled) continue;
      hits++;
      if (opts.knockbackSpeed && opts.knockbackSpeed > 0 && !actorRes.destroyed) {
        actorSystem.knockbackActor(
          a.actorId,
          blastDir.clone().multiplyScalar(opts.knockbackSpeed).add(new THREE.Vector3(0, 8, 0)),
        );
      }
      if (actorRes.shieldDeflected) anyShieldDeflected = true;
      if (actorRes.destroyed) kills++;
    }

    const sovTargets = sovereignCoreSystem.getInteractableTargets(opts.origin, opts.radius + 8);
    for (const st of sovTargets) {
      const dist = Math.max(0, st.position.distanceTo(opts.origin) - st.hitRadius);
      if (dist > opts.radius) continue;
      const dmg = opts.computeDamage(dist);
      if (dmg <= 0) continue;
      const sovRes = sovereignCoreSystem.damageTarget(st.id, dmg, {
        shieldPiercing: Boolean(opts.shieldPiercing),
        hitPoint: st.position,
      });
      if (sovRes.hit) {
        hits++;
        lastCombatEventAt = elapsedSec;
        if (sovRes.shieldDeflected) {
          anyShieldDeflected = true;
          notifySovereignShieldDeflected();
        }
        if (sovRes.pylonDestroyed || sovRes.coreLiberated) {
          kills++;
        }
      }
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
    } else if (anyShieldDeflected) {
      triggerHitConfirm('armor', opts.weapon === 'beam');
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
        audio.playSalvoBurst(count ?? 1, activeVehicleFaction);
      } else {
        audio.playSfx('bolt_fire', {
          volume: count && count > 1 ? 0.94 : 0.86,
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
      audio.playSfx('bolt_impact', { volume: 0.78 });
      const dist = controller.getState().position.distanceTo(hit.point);
      if (dist < 48) {
        cameraRig.addTrauma((1 - dist / 48) * 0.22);
      }
      const weapon: PilotHitWeaponKind =
        controller.activeFormId === 'delta_wing' ? 'salvo' : 'bolt';
      applyWeaponHitDamage(hit, direction, damage, bounces, true, weapon);
      const splashRadius = boltSystem.currentSplashRadius;
      if (splashRadius > 0.5) {
        applyRadialAreaDamage({
          origin: hit.point,
          radius: splashRadius,
          weapon,
          bankShot: bounces > 0,
          includeDestructibles: true,
          shieldPiercing: false,
          computeDamage: (d) =>
            computeSeismicFalloffDamage(
              d,
              splashRadius,
              Math.max(4, Math.round(damage * 0.4)),
              Math.max(2, Math.round(damage * 0.18)),
            ),
        });
      }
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
    onBeamDamage: (hit, direction, damage, bounces, meta) => {
      applyWeaponHitDamage(hit, direction, damage, bounces, false, 'beam', meta);
      const beamSplash = beamCutterSystem.currentSplashRadius;
      if (beamSplash > 0.5) {
        const splashMax = Math.max(4, Math.round(damage * 0.65));
        const splashMin = Math.max(2, Math.round(damage * 0.25));
        applyRadialAreaDamage({
          origin: hit.point,
          radius: beamSplash,
          weapon: 'beam',
          bankShot: bounces > 0,
          includeDestructibles: true,
          shieldPiercing: false,
          computeDamage: (d) =>
            computeSeismicFalloffDamage(d, beamSplash, splashMax, splashMin),
        });
      }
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
      if (siegeVis instanceof SiegeMonolithForm || siegeVis instanceof FactionVehicleVisual) {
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
        shieldPiercing: false,
        computeDamage: (d) =>
          computeSeismicFalloffDamage(d, event.radius, event.maxDamage, event.minDamage),
      });
    },
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(seismicCannonSystem.group);

  // Pre-allocate all pooled [Q] Signature Ability FX & projectiles BEFORE pipeline.prewarm() (0 runtime compiles)
  const vehicleAbilitySystem = new VehicleAbilitySystem({
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    onAbilityTriggered: (spec, accentHex, summary) => {
      audio.playVehicleAbility(spec.kind);
      cameraRig.addTrauma(0.22);
      hud.notifyWorldEvent(`[Q] ${spec.name.toUpperCase()} · ${summary}`, accentHex);
    },
  });
  scene.add(vehicleAbilitySystem.group);

  const parseAccentHexNumber = (hex: string): number =>
    Number.parseInt(hex.replace('#', ''), 16);

  const syncActiveFactionWeaponProfile = (): void => {
    const factionId = activeVehicleFaction;
    const activeFormId = controller.activeFormId;
    const activeSpec = getFactionVehicle(factionId, activeFormId);
    const cycleSpec = getFactionVehicle(factionId, 'cycle');
    const hoverSpec = getFactionVehicle(factionId, 'hover_prism');
    const deltaSpec = getFactionVehicle(factionId, 'delta_wing');
    const siegeSpec = getFactionVehicle(factionId, 'siege_monolith');
    const boltSpec = activeFormId === 'delta_wing' ? deltaSpec : cycleSpec;

    targetingSystem.setLockRangeMultiplier(
      activeSpec.lockRangeMultiplier * vehicleAbilitySystem.getLockRangeBonusMultiplier(),
    );
    boltSystem.setFactionWeaponProfile({
      boltDamage: Math.round(boltSpec.weaponDamage * 3.3),
      cooldownSec:
        activeFormId === 'delta_wing'
          ? Math.max(0.28, boltSpec.fireIntervalSec * 0.65)
          : Math.max(0.14, boltSpec.fireIntervalSec * 0.72),
      boltSpeed: boltSpec.projectileSpeed,
      maxRange: boltSpec.weaponRange * 1.45,
      splashRadius: boltSpec.splashRadius,
      accentHex: parseAccentHexNumber(boltSpec.accentHex),
    });
    beamCutterSystem.setFactionWeaponProfile({
      baseDps: Math.round((hoverSpec.weaponDamage / Math.max(0.1, hoverSpec.fireIntervalSec)) * 2.15),
      maxRange: Math.round(hoverSpec.weaponRange * 1.25),
      beamRampMax: hoverSpec.beamRampMax,
      splashRadius: hoverSpec.splashRadius,
      accentHex: parseAccentHexNumber(hoverSpec.accentHex),
    });
    const mods = upgradeStore.getModifiers(controller.mode);
    const overclockRadiusBonus = Math.max(0, mods.siegeSeismicRadius - SEISMIC_BLAST_RADIUS);
    const siegeMaxDmg = Math.round(siegeSpec.weaponDamage * 2.4);
    seismicCannonSystem.setFactionWeaponProfile({
      maxDamage: siegeMaxDmg,
      minDamage: Math.round(siegeMaxDmg * 0.46),
      cooldownSec: siegeSpec.fireIntervalSec,
      shellSpeed: siegeSpec.projectileSpeed,
      blastRadius: Math.max(6.0, siegeSpec.splashRadius + overclockRadiusBonus),
      accentHex: parseAccentHexNumber(siegeSpec.accentHex),
    });
  };
  syncActiveFactionWeaponProfileRef = syncActiveFactionWeaponProfile;
  syncActiveFactionWeaponProfile();

  const syncUpgradeModifiers = (opts?: { silent?: boolean }): void => {
    const mode = controller.mode;
    const mods = upgradeStore.getModifiers(mode);
    const perks = factionSystem.getAlliedPerks();
    const modSig = [
      mode,
      activeVehicleFaction,
      controller.activeFormId,
      mods.powered ? 1 : 0,
      mods.overdriveActive ? 1 : 0,
      mods.weaponDamageMultiplier,
      mods.topSpeedMultiplier,
      mods.maxEnergy,
      mods.energyRegenMultiplier,
      mods.maxIntegrity,
      mods.maxRicochets,
      mods.mirrorRicochetMultiplier,
      mods.siegeSeismicRadius,
      mods.siegeSeismicAftershock ? 1 : 0,
      mods.siegeAftershockDelaySec,
      mods.boostSpeedMultiplier,
      mods.boostDrainMultiplier,
      mods.morphLockoutSec,
      mods.fallDamageMultiplier,
      mods.enforcerDamageMultiplier,
      mods.elasticLaunchMultiplier,
      perks.activeAllies.join(','),
    ].join('|');

    if (modSig !== lastSyncedModifierSig) {
      lastSyncedModifierSig = modSig;
      const weaponDamageMultiplier =
        (1 + perks.weaponDamageBonus) * mods.weaponDamageMultiplier;
      energyPool.setFluxModifiers(
        mods.maxEnergy,
        mods.energyRegenMultiplier * (1 + perks.boostEnergyRegenBonus),
      );
      controller.setUpgradeModifiers(mods);
      controller.setCycleTopSpeedMultiplier(1 + perks.cycleTopSpeedBonus);
      boltSystem.setUpgradeModifiers({
        maxBounces: mods.maxRicochets,
        ricochetBonusMultiplier: mods.mirrorRicochetMultiplier,
        damageMultiplier: weaponDamageMultiplier,
      });
      beamCutterSystem.setBankBonusMultiplier(mods.mirrorRicochetMultiplier);
      beamCutterSystem.setPerkModifiers({
        energyDiscount: perks.beamEnergyDiscount,
        damageMultiplier: weaponDamageMultiplier,
      });
      const siegeSpec = getFactionVehicle(activeVehicleFaction, 'siege_monolith');
      const overclockRadiusBonus = Math.max(0, mods.siegeSeismicRadius - SEISMIC_BLAST_RADIUS);
      seismicCannonSystem.setUpgradeConfig({
        blastRadius: Math.max(6.0, siegeSpec.splashRadius + overclockRadiusBonus),
        aftershockEnabled: mods.siegeSeismicAftershock,
        aftershockDelaySec: mods.siegeAftershockDelaySec,
        cooldownMultiplier: 1 - perks.seismicReloadDiscount,
        damageMultiplier: weaponDamageMultiplier,
      });
      syncActiveFactionWeaponProfile();
      actorSystem.setHeatCooldownMultiplier(perks.heatCooldownMultiplier);
    }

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
              destruction.applyHit(nodeId, foundPart.part.mesh.position.clone(), tmpRemoteUp, 9999, {
                source: 'remote',
              });
            } else {
              sectorManager.detachDestructiblePart(nodeId);
            }
            continue;
          }
          const foundLm = sectorManager.findLandmarkByNodeId(nodeId);
          if (foundLm) {
            if (visibleCollapse) {
              destruction.applyHit(nodeId, foundLm.item.mesh.position.clone(), tmpRemoteUp, 9999, {
                source: 'remote',
              });
            } else {
              sectorManager.detachLandmarkByNodeId(nodeId);
            }
          }
        }
        for (const plateId of entry.destroyedPlates) {
          const foundPlate = sectorManager.findDestructibleById(plateId);
          if (foundPlate) {
            if (visibleCollapse) {
              destruction.applyHit(
                plateId,
                foundPlate.part.mesh.position.clone(),
                tmpRemoteUp,
                9999,
                { source: 'remote' },
              );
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
        carryingFlag: p.carryingFlag,
      });
    }
    for (const existingId of remotePlayerManager.getActiveAiPlayerIds()) {
      if (!activeIds.has(existingId)) {
        remotePlayerManager.onPlayerLeft(existingId);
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
        carryingFlag: Boolean(meta.carryingFlag),
      };
      if (!remotePlayerManager.setSlotMeta(meta.pilotId, patch)) {
        remotePlayerManager.onPlayerJoined(meta.pilotId, meta.name, false, patch);
      }
    }
    if (!isMatchAuthority()) {
      for (const existingId of remotePlayerManager.getActiveAiPlayerIds()) {
        if (!activeIds.has(existingId)) {
          remotePlayerManager.onPlayerLeft(existingId);
        }
      }
    }
  };

  const resolveActiveMatchObjective = (
    matchSnap: ReturnType<typeof matchModeController.exportSnapshot>,
    state: CycleMotionState,
  ): {
    waypoint: MatchObjectiveWaypointInput | null;
    frontlineBeacon: FrontlineBeaconTarget | null;
  } => {
    if (matchSnap.phase !== 'active' || !coalitionHudActive) {
      return { waypoint: null, frontlineBeacon: null };
    }

    const war = matchSnap.war;
    const localId = getLocalPilotId();

    // Competitive Mode 1: Capture the Flag waypoint (Return Flag -> Own Stand, else Enemy Flag)
    if (matchSnap.mode === 'capture_the_flag' && war.ctf) {
      const myCoal = getCoalitionForFaction(pledgedFactionId);
      const enemyCoal = myCoal === 'harmonic_pact' ? 'iron_concord' : 'harmonic_pact';
      const myFlag = war.ctf.flags[myCoal];
      const enemyFlag = war.ctf.flags[enemyCoal];

      if (enemyFlag.carrierPilotId === localId) {
        const groundY = sectorManager.sampleSurface(myFlag.standX, myFlag.standZ).height;
        const distM = Math.round(
          Math.hypot(myFlag.standX - state.position.x, groundY - state.position.y, myFlag.standZ - state.position.z),
        );
        return {
          waypoint: {
            id: 'ctf_return_stand',
            label: `⚑ RETURN FLAG · ${distM}M`,
            sublabel: 'SCORE AT STAND',
            accent: '#ffbe2e',
            worldX: myFlag.standX,
            worldY: groundY + 12.0,
            worldZ: myFlag.standZ,
            distanceM: distM,
            icon: 'star',
          },
          frontlineBeacon: {
            x: myFlag.standX,
            y: groundY,
            z: myFlag.standZ,
            colorHex: 0xffbe2e,
            ringRadius: 12,
          },
        };
      }

      const groundY = sectorManager.sampleSurface(enemyFlag.x, enemyFlag.z).height;
      const distM = Math.round(
        Math.hypot(enemyFlag.x - state.position.x, groundY - state.position.y, enemyFlag.z - state.position.z),
      );
      const accent = enemyCoal === 'harmonic_pact' ? '#2ee6ff' : '#ff6e40';
      return {
        waypoint: {
          id: 'ctf_enemy_flag',
          label: `⚑ ENEMY FLAG · ${distM}M`,
          sublabel:
            enemyFlag.status === 'dropped'
              ? 'DROPPED'
              : enemyFlag.status === 'carried'
                ? 'CARRIED'
                : 'AT STAND',
          accent,
          worldX: enemyFlag.x,
          worldY: groundY + 12.0,
          worldZ: enemyFlag.z,
          distanceM: distM,
          icon: 'diamond',
        },
        frontlineBeacon: null,
      };
    }

    // Competitive Mode 2: Stock Tournament waypoint (nearest active hostile contender)
    if (matchSnap.mode === 'stock_tournament') {
      let bestTarget: RemoteMapPilot | null = null;
      let bestDistSq = Infinity;
      for (const remote of remotePlayerManager.getRemoteMapPilots()) {
        if (!isPilotHostileToLocal(remote)) continue;
        if (matchModeController.isPilotEliminated(remote.playerId)) continue;
        const dx = remote.x - state.position.x;
        const dz = remote.z - state.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestTarget = remote;
        }
      }
      if (bestTarget) {
        const distM = Math.round(Math.sqrt(bestDistSq));
        return {
          waypoint: {
            id: `tourn_target_${bestTarget.playerId}`,
            label: `${bestTarget.name.toUpperCase()} · ${distM}M`,
            sublabel: 'CONTENDER',
            accent: '#24ff9e',
            worldX: bestTarget.x,
            worldY: bestTarget.y + 6.0,
            worldZ: bestTarget.z,
            distanceM: distM,
            icon: 'diamond',
            subtle: true,
          },
          frontlineBeacon: null,
        };
      }
      return { waypoint: null, frontlineBeacon: null };
    }

    const surge = war.nexusSurge;
    if (surge.active) {
      const groundY = sectorManager.sampleSurface(surge.x, surge.z).height;
      const distM = Math.round(
        Math.hypot(surge.x - state.position.x, groundY - state.position.y, surge.z - state.position.z),
      );
      return {
        waypoint: {
          id: `nexus_surge_${surge.surgeNumber}`,
          label: `⚡ NEXUS SURGE · ${distM}M`,
          sublabel: surge.contested ? 'CONTESTED' : '+120 PTS',
          accent: surge.contested ? '#ff3a5c' : '#ffbe2e',
          worldX: surge.x,
          worldY: groundY + 12.0,
          worldZ: surge.z,
          distanceM: distM,
          icon: 'star',
        },
        frontlineBeacon: null,
      };
    }

    const combatRule = war.rules.combatRule;
    let bestCp: (typeof war.checkpoints)[number] | null = null;
    let bestDistSq = Infinity;
    for (const cp of war.checkpoints) {
      if (!areFactionsHostileUnderRule(pledgedFactionId, cp.ownerFactionId, combatRule)) continue;
      const dx = cp.x - state.position.x;
      const dz = cp.z - state.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestCp = cp;
      }
    }

    if (bestCp) {
      const def = FACTION_DEFINITIONS[bestCp.ownerFactionId];
      const groundY = sectorManager.sampleSurface(bestCp.x, bestCp.z).height;
      const distM = Math.round(
        Math.hypot(bestCp.x - state.position.x, groundY - state.position.y, bestCp.z - state.position.z),
      );
      return {
        waypoint: {
          id: bestCp.id,
          label: `CHECKPOINT · ${distM}M`,
          sublabel: bestCp.contested ? 'CONTESTED' : def.shortCode,
          accent: bestCp.contested ? '#ff3a5c' : def.cssColor,
          worldX: bestCp.x,
          worldY: groundY + 10.0,
          worldZ: bestCp.z,
          distanceM: distM,
          icon: 'diamond',
        },
        frontlineBeacon: {
          x: bestCp.x,
          y: groundY,
          z: bestCp.z,
          colorHex: def.glowHex,
          ringRadius: 36,
        },
      };
    }

    return { waypoint: null, frontlineBeacon: null };
  };

  const buildMatchStartContext = () => ({
    liberatedCoreIds: sovereignCoreSystem.exportLiberatedCoreIds(),
    sampleGroundY: (x: number, z: number) => sectorManager.sampleSurface(x, z).height,
    tunnels: sectorManager.getTunnelsInActiveSectors(),
  });

  const getAiWingmanCandidates = (): AiWingmanCandidate[] => {
    const combatRule = matchModeController.getRules().combatRule;
    if (isMatchAuthority()) {
      return aiPilotSystem
        .getActivePilots()
        .filter((p) => !p.derezzed && !p.eliminated)
        .map((p) => ({
          pilotId: p.pilotId,
          name: p.name,
          factionId: p.factionId,
          x: p.x,
          y: p.y,
          z: p.z,
          isWingman: p.wingmanOwnerId !== null && p.wingmanRemainingSec > 0,
          hostile: areFactionsHostileUnderRule(pledgedFactionId, p.factionId, combatRule),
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
          p.factionId !== null &&
          areFactionsHostileUnderRule(pledgedFactionId, p.factionId, combatRule),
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

  const syncDiplomacyProtectionToWorld = (): void => {
    factionDiplomacy.setState(pledgedFactionId, matchModeController.getRules().combatRule);
  };

  /**
   * Synchronizes canonical dynamic Perimeter Energy Barrier extent, visible 65m Overhead Ceiling,
   * player flyer ceiling cap, and Pure Neutral Ground Warden mode from active room rules.
   */
  const syncActiveArenaState = (rules: CoalitionRoomRules): void => {
    const isComp = isCompetitiveArenaMode(rules.campaignStyle);
    const halfExtent = isComp
      ? ARENA_HALF_EXTENT_BY_SIZE[rules.arenaSize ?? 'medium']
      : GRID_PERIMETER_BARRIER_EXTENT;
    const ceilingAgl = isComp ? COMPETITIVE_ARENA_CEILING_AGL : null;
    const baseY = sectorManager.sampleSurface(0, 0).height;
    const ceilingWorldY =
      isComp && ceilingAgl !== null
        ? computeArenaCeilingWorldY(
            halfExtent,
            ceilingAgl,
            activeWorldSeed,
            (x, z) => sectorManager.sampleSurface(x, z).height,
          )
        : null;
    sectorManager.setActiveArenaBounds(halfExtent, ceilingAgl, ceilingWorldY);
    perimeterBarrier.setActiveHalfExtent(halfExtent, ceilingAgl, baseY, ceilingWorldY);
    controller.setArenaOverheadCeilingAgl(ceilingAgl);
    controller.setArenaOverheadCeilingWorldY(ceilingWorldY);
    sovereignCoreSystem.setVisible(!isComp);
    if (!isComp) {
      controller.setFlagCarrierState(false);
    }
    actorSystem.setCompetitiveArenaMode(isComp, halfExtent);
  };

  const collectRoomHumanFactions = (): FactionId[] => {
    humanFactionById.set(getLocalPilotId(), pledgedFactionId);
    if (netSessionRef?.isInRoom()) {
      const roster = netSessionRef.getRoster();
      if (roster.length > 0) {
        return roster.map((p) =>
          p.isLocal ? pledgedFactionId : (humanFactionById.get(p.id) ?? 'weavers'),
        );
      }
    }
    return [pledgedFactionId];
  };

  const syncCoalitionAiBackfill = (): void => {
    if (!isMatchAuthority()) return;
    const rules = matchModeController.getRules();
    const plan = resolveCoalitionAiBackfillPlan(
      rules.aiBackfill,
      collectRoomHumanFactions(),
      rules.combatRule,
    );
    desiredAiPilotCount = plan.length;
    const pos = controller.getState().position;
    aiPilotSystem.applyCoalitionBackfill(plan, { x: pos.x, z: pos.z }, activeWorldSeed);
    syncAiSlotsToRemoteManager();
    if (netSessionRef?.isHost()) {
      netSessionRef.enqueueHostDelta({
        aiPilots: aiPilotSystem.exportMeta(),
      });
    }
  };
  syncCoalitionAiBackfillRef = syncCoalitionAiBackfill;

  const applyLiveRulesUpdate = (nextRules: CoalitionRoomRules): void => {
    if (!isMatchAuthority()) {
      netSessionRef?.sendMatchIntent({
        action: 'update_rules',
        rules: nextRules,
      });
      return;
    }
    const snap = matchModeController.updateRules(nextRules);
    currentMatchConfig = {
      mode: snap.mode,
      rules: snap.rules,
      durationSec: snap.rules.durationSec,
      seed: activeWorldSeed,
    };
    syncDiplomacyProtectionToWorld();
    syncActiveArenaState(snap.rules);
    if (coalitionHudActive || netSessionRef?.isInRoom()) {
      syncCoalitionAiBackfill();
    }
    if (netSessionRef?.isHost()) {
      netSessionRef.enqueueHostDelta({
        rules: snap.rules,
        matchDelta: { snapshot: snap },
        aiPilots: aiPilotSystem.exportMeta(),
        humanFactions: Object.fromEntries(humanFactionById.entries()),
      });
      netSessionRef.flushHostDeltas(performance.now(), true);
    }
    syncMultiplayerModalRef?.();
  };
  applyLiveRulesUpdateRef = applyLiveRulesUpdate;

  const applyMatchConfig = (
    cfg: MatchSelectionConfig,
    opts: { notify?: boolean } = {},
  ): void => {
    if (settingsStore.get().allegianceFaction !== cfg.pledgedFactionId) {
      settingsStore.update({ allegianceFaction: cfg.pledgedFactionId });
    } else {
      pledgedFactionId = cfg.pledgedFactionId;
      humanFactionById.set(getLocalPilotId(), pledgedFactionId);
      if (netSessionRef?.isInRoom()) {
        netSessionRef.broadcastFactionPledge(pledgedFactionId);
      }
    }

    currentMatchConfig = {
      mode: cfg.rules.campaignStyle,
      rules: cloneCoalitionRoomRules(cfg.rules),
      durationSec: cfg.rules.durationSec,
      seed: activeWorldSeed,
    };
    factionWarPilotHp.clear();
    coalitionHudActive = true;
    lastFastMatchUnlockedCount = 1;

    if (!isMatchAuthority()) {
      netSessionRef?.sendMatchIntent({
        action: 'launch_match',
        rules: cfg.rules,
      });
      return;
    }

    if (!playing) {
      startMode('normal', { preserveNetSession: true, seed: activeWorldSeed });
    }

    const isAssault = cfg.rules.campaignStyle === 'citadel_assault';
    const isCompetitive = isCompetitiveArenaMode(cfg.rules.campaignStyle);
    if (isAssault) {
      sovereignCoreSystem.reset();
    }

    if (isCompetitive) {
      // Warm up arena sectors upfront so active mountain tunnels are registered before placing stands/spawns
      sectorManager.warmupAround(0, 0, 2);
    }

    syncActiveArenaState(cfg.rules);
    matchModeController.startMode(currentMatchConfig, buildMatchStartContext());
    syncDiplomacyProtectionToWorld();
    worldMapStore.syncCheckpointOwnership(matchModeController.getCheckpoints());

    const plan = resolveCoalitionAiBackfillPlan(
      cfg.rules.aiBackfill,
      collectRoomHumanFactions(),
      cfg.rules.combatRule,
    );
    desiredAiPilotCount = plan.length;

    if (isCompetitive) {
      const snap0 = matchModeController.exportSnapshot();
      const arenaHalf = snap0.war.arenaHalfExtent ?? ARENA_HALF_EXTENT_BY_SIZE[cfg.rules.arenaSize ?? 'medium'];
      const activeTunnels = sectorManager.getTunnelsInActiveSectors();
      const safeBound = Math.max(48, arenaHalf - 44);
      const findOpenAirNear = (
        baseX: number,
        baseZ: number,
        seedSalt: number,
      ): { x: number; z: number } => {
        const offsets = [0, 28, -28, 56, -56, 84, -84, 112, -112];
        for (let oi = 0; oi < offsets.length; oi++) {
          const cx = Math.max(-safeBound, Math.min(safeBound, baseX));
          const cz = Math.max(-safeBound, Math.min(safeBound, baseZ + offsets[oi]!));
          if (isOpenAirArenaPoint(cx, cz)) {
            return { x: cx, z: cz };
          }
        }
        const fallback = resolveFurthestSafeArenaSpawn({
          arenaHalfExtent: arenaHalf,
          enemies: [],
          seed: activeWorldSeed ^ seedSalt,
          tunnels: activeTunnels,
          sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
          isPointSafe: (x, z) => isOpenAirArenaPoint(x, z),
        });
        return { x: fallback.x, z: fallback.z };
      };

      let stageX = 0;
      let stageZ = 0;
      let stageYaw = 0;
      if (cfg.rules.campaignStyle === 'capture_the_flag' && snap0.war.ctf) {
        const myCoal = getCoalitionForFaction(pledgedFactionId);
        const myStand = snap0.war.ctf.flags[myCoal];
        const inwardSign = myStand.standX < 0 ? 1 : -1;
        const picked = findOpenAirNear(myStand.standX + inwardSign * 26, myStand.standZ, 881);
        stageX = picked.x;
        stageZ = picked.z;
        stageYaw = Math.atan2(stageX, stageZ);
      } else {
        const spawn = resolveFurthestSafeArenaSpawn({
          arenaHalfExtent: arenaHalf,
          enemies: [],
          seed: activeWorldSeed ^ 901,
          tunnels: activeTunnels,
          sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
          isPointSafe: (x, z) => isOpenAirArenaPoint(x, z),
        });
        stageX = spawn.x;
        stageZ = spawn.z;
        stageYaw = spawn.yaw;
      }
      sectorManager.warmupAround(stageX, stageZ, 2);
      const { pos: stagedPos, surface: stagedSurf } = resolveSafeSurfacePose(
        sectorManager,
        stageX,
        stageZ,
        activeWorldSeed,
      );
      controller.teleport(stagedPos, stageYaw, stagedSurf);
      getActiveFormVisual().resetTrail();
      aiPilotSystem.applyCoalitionBackfill(plan, { x: 0, z: 0 }, activeWorldSeed);
      // Place AI pilots cleanly inside the active competitive arena bounds (never inside tunnel bores)
      const placedAi = aiPilotSystem.getActivePilots();
      for (let i = 0; i < placedAi.length; i++) {
        const ai = placedAi[i]!;
        let rawX = 0;
        let rawZ = 0;
        if (cfg.rules.campaignStyle === 'capture_the_flag' && snap0.war.ctf) {
          const coal = getCoalitionForFaction(ai.factionId);
          const stand = snap0.war.ctf.flags[coal];
          const inSign = stand.standX < 0 ? 1 : -1;
          rawX = stand.standX + inSign * (24 + (i % 3) * 14);
          rawZ = stand.standZ + ((i % 2 === 0 ? 1 : -1) * (18 + Math.floor(i / 2) * 14));
        } else {
          const ang = (i / Math.max(1, placedAi.length)) * Math.PI * 2 + 0.5;
          const r = Math.max(60, arenaHalf * 0.55);
          rawX = Math.cos(ang) * r;
          rawZ = Math.sin(ang) * r;
        }
        const safeAi = findOpenAirNear(rawX, rawZ, 940 + i * 17);
        const ax = safeAi.x;
        const az = safeAi.z;
        const gy = sectorManager.sampleSurface(ax, az).height;
        ai.x = ax;
        ai.y = gy + (ai.activeFormId === 'delta_wing' ? 12 : 1.1);
        ai.z = az;
        ai.vx = 0;
        ai.vy = 0;
        ai.vz = 0;
        ai.yaw = Math.atan2(ax, az);
      }
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();

      const stagedState = controller.getState();
      cameraRig.reset();
      const activeVis = getActiveFormVisual();
      activeVis.update(0, stagedState, elapsedSec);
      cameraRig.update(0, stagedState, sectorManager, activeVis, getActiveFormDef());
      camera.updateMatrixWorld(true);
    } else if (isAssault) {
      const home = activeHomeSpawnPos;
      const stageYaw = activeHomeSpawnYaw;
      sectorManager.warmupAround(home.x, home.z, 2);
      const { pos: stagedPos, surface: stagedSurf } = resolveSafeSurfacePose(
        sectorManager,
        home.x,
        home.z,
        activeWorldSeed,
      );
      controller.teleport(stagedPos, stageYaw, stagedSurf);
      getActiveFormVisual().resetTrail();
      aiPilotSystem.applyCoalitionBackfill(plan, { x: stagedPos.x, z: stagedPos.z }, activeWorldSeed);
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
      aiPilotSystem.applyCoalitionBackfill(plan, { x: pos.x, z: pos.z }, activeWorldSeed);
      remotePlayerManager.resetAllTrails();
      syncAiSlotsToRemoteManager();
    }

    const snap = matchModeController.exportSnapshot();
    const curState = controller.getState();
    const { frontlineBeacon } = resolveActiveMatchObjective(snap, curState);
    matchModeVisuals.update(
      0,
      elapsedSec,
      snap,
      frontlineBeacon,
      sectorManager.sampleSurface(0, 0).height,
    );
    perimeterBarrier.update(curState.position, elapsedSec);

    if (netSessionRef?.isHost()) {
      netSessionRef.enqueueHostDelta({
        rules: snap.rules,
        matchDelta: { snapshot: snap },
        aiPilots: aiPilotSystem.exportMeta(),
        humanFactions: Object.fromEntries(humanFactionById.entries()),
      });
      netSessionRef.flushHostDeltas(performance.now(), true);
    }

    if (opts.notify !== false) {
      matchHud.triggerBriefing(snap.mode, { pledgedFactionId });
      const modeTitle =
        snap.mode === 'capture_the_flag'
          ? 'CAPTURE THE FLAG'
          : snap.mode === 'stock_tournament'
            ? 'STOCK TOURNAMENT'
            : snap.mode === 'citadel_assault'
              ? 'CITADEL ASSAULT'
              : 'COALITION GRID WAR';
      const modeAccent =
        snap.mode === 'capture_the_flag'
          ? '#ff4270'
          : snap.mode === 'stock_tournament'
            ? '#24ff9e'
            : snap.mode === 'citadel_assault'
              ? '#ffbe2e'
              : '#2ee6ff';
      hud.notifyWorldEvent(
        `${modeTitle} · ${desiredAiPilotCount} AI COMMANDERS DEPLOYED`,
        modeAccent,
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
        coalitionHudActive = true;
        currentMatchConfig = {
          mode: snapshot.matchState.mode,
          rules: snapshot.matchState.rules,
          durationSec: snapshot.matchState.rules.durationSec,
          seed: activeWorldSeed,
        };
        syncDiplomacyProtectionToWorld();
        syncActiveArenaState(snapshot.matchState.rules);
        worldMapStore.syncCheckpointOwnership(snapshot.matchState.war.checkpoints);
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
          destruction.applyHit(nodeId, foundPart.part.mesh.position.clone(), tmpRemoteUp, 9999, {
            source: 'remote',
          });
          continue;
        }
        const foundLm = sectorManager.findLandmarkByNodeId(nodeId);
        if (foundLm) {
          destruction.applyHit(nodeId, foundLm.item.mesh.position.clone(), tmpRemoteUp, 9999, {
            source: 'remote',
          });
        }
      }
      for (const [, , plateId] of delta.destroyedPlates ?? []) {
        const foundPlate = sectorManager.findDestructibleById(plateId);
        if (foundPlate) {
          destruction.applyHit(plateId, foundPlate.part.mesh.position.clone(), tmpRemoteUp, 9999, {
            source: 'remote',
          });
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
        coalitionHudActive = true;
        currentMatchConfig = {
          mode: delta.matchDelta.snapshot.mode,
          rules: delta.matchDelta.snapshot.rules,
          durationSec: delta.matchDelta.snapshot.rules.durationSec,
          seed: activeWorldSeed,
        };
        syncDiplomacyProtectionToWorld();
        syncActiveArenaState(delta.matchDelta.snapshot.rules);
        worldMapStore.syncCheckpointOwnership(delta.matchDelta.snapshot.war.checkpoints);
        if (playing && delta.matchDelta.snapshot.matchSeq !== prevSeq) {
          matchHud.triggerBriefing(delta.matchDelta.snapshot.mode, { pledgedFactionId });
        }
        syncMultiplayerModalRef?.();
      }
      if (delta.aiPilots) {
        desiredAiPilotCount = delta.aiPilots.length;
        applyReplicatedAiMeta(delta.aiPilots);
        syncMultiplayerModalRef?.();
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
          destruction.applyHit(msg.structureId, tmpRemoteOrigin, tmpRemoteDir, clampedDmg, {
            source: 'remote',
          });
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
          syncCoalitionAiBackfill();
          netSession.enqueueHostDelta({ humanFactions: { [from]: msg.factionId } });
        }
        syncMultiplayerModalRef?.();
        break;
      }
      case 'pilot_hit': {
        const clampedDmg = Math.max(1, Math.min(120, msg.damage));
        tmpRemoteOrigin.set(msg.point[0], msg.point[1], msg.point[2]);
        tmpRemoteDir.set(msg.dir[0], msg.dir[1], msg.dir[2]);
        if (tmpRemoteDir.lengthSq() < 1e-6) tmpRemoteDir.set(0, 0, -1);
        else tmpRemoteDir.normalize();

        if (!netSession.isHost()) {
          if (from === netSession.hostId && msg.targetPilotId === getLocalPilotId()) {
            applyIncomingPilotDamageToLocal(msg.attackerPilotId, clampedDmg, tmpRemoteDir);
          }
          return;
        }

        if (msg.attackerPilotId !== from) return;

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
        if (msg.action === 'update_rules' && msg.rules) {
          applyLiveRulesUpdate({ ...matchModeController.getRules(), ...msg.rules });
        } else if (msg.action === 'launch_match') {
          const merged = { ...matchModeController.getRules(), ...msg.rules };
          applyMatchConfig({ rules: merged, pledgedFactionId });
        } else if (msg.action === 'rematch') {
          applyMatchConfig({ rules: matchModeController.getRules(), pledgedFactionId });
        } else if (msg.action === 'next_wave') {
          matchModeController.startNextWave();
          sovereignCoreSystem.reset();
          worldMapStore.syncCheckpointOwnership(matchModeController.getCheckpoints());
          netSession.enqueueHostDelta({
            matchDelta: { snapshot: matchModeController.exportSnapshot() },
          });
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
        coalitionHudActive = true;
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
          const roomRules = meta?.rules ?? defaultCoalitionRoomRules('grid_war');
          applyMatchConfig({ rules: roomRules, pledgedFactionId }, { notify: false });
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
        coalitionHudActive = false;
        remotePlayerManager.clearAll();
        pilotNameById.clear();
        humanFactionById.clear();
        latestReplicatedAiMeta = [];
        syncActiveArenaState(defaultCoalitionRoomRules('grid_war'));
        const p = controller.getState().position;
        aiPilotSystem.setPilotCount(desiredAiPilotCount, { x: p.x, z: p.z }, activeWorldSeed);
        syncAiSlotsToRemoteManager();
        hud.notifyWorldEvent('DISCONNECTED FROM COALITION GRID', '#ff942e');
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
        if (netSession.isHost()) {
          syncCoalitionAiBackfill();
        }
        hud.notifyWorldEvent(`PILOT ${player.name.toUpperCase()} ENTERED THE GRID`, '#24ff9e');
      },
      onPlayerLeft: (playerId) => {
        const name = pilotNameById.get(playerId) ?? `PILOT-${playerId}`;
        const lastPos = remotePlayerManager.getRemotePlayerState(playerId)?.position;
        pilotNameById.delete(playerId);
        humanFactionById.delete(playerId);
        remotePlayerManager.onPlayerLeft(playerId);
        if (netSession.isHost()) {
          matchModeController.handlePilotDisconnected(
            playerId,
            lastPos ? { x: lastPos.x, y: lastPos.y, z: lastPos.z } : undefined,
          );
          syncCoalitionAiBackfill();
        }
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
        rules: matchModeController.getRules(),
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
    const activeRules = matchModeController.getRules();
    const displayRules: CoalitionRoomRules =
      coalitionHudActive || netSession.isInRoom()
        ? activeRules
        : defaultCoalitionRoomRules('grid_war');
    const previewAiPilots: SerializedAiPilotMeta[] = isMatchAuthority()
      ? aiPilotSystem.getPilotCount() > 0 && (coalitionHudActive || netSession.isInRoom())
        ? aiPilotSystem.exportMeta()
        : resolveCoalitionAiBackfillPlan(
            displayRules.aiBackfill,
            collectRoomHumanFactions(),
            displayRules.combatRule,
          ).map((spec) => ({
            pilotId: spec.pilotId,
            name: spec.name,
            factionId: spec.factionId,
            preferredFormId: spec.preferredFormId,
            activeFormId: spec.preferredFormId,
            wingmanOwnerId: null,
            wingmanRemainingSec: 0,
          }))
      : latestReplicatedAiMeta;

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
      rules: displayRules,
      pledgedFactionId,
      humanFactions: Object.fromEntries(humanFactionById.entries()),
      aiPilots: previewAiPilots,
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

  const isLocalCombatActionAllowed = (): boolean =>
    playing &&
    !isAnyModalOpen() &&
    !controller.isGameOver &&
    !controller.isReassembling &&
    !matchModeController.isPilotEliminated(getLocalPilotId());

  const requestFormMorph = (
    targetFormId: PlayerFormId,
    options?: { free?: boolean },
  ): MorphResult => {
    const prev = controller.activeFormId;
    if (!options?.free && !isLocalCombatActionAllowed()) {
      return { ok: false, previousForm: prev, currentForm: prev };
    }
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
    if (!isLocalCombatActionAllowed()) return false;
    const activeForm = getActiveFormVisual();
    activeForm.getMuzzleWorldPosition(tmpMuzzle);
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    const mods = upgradeStore.getModifiers(controller.mode);
    const cycleSpec = getFactionVehicle(activeVehicleFaction, 'cycle');
    const twinBolt =
      (mods.cycleTwinBolt || cycleSpec.burstCount >= 2) && controller.activeFormId === 'cycle';

    const lockedEntity = targetingSystem.getLockedEntity();
    let fired: boolean;
    if (lockedEntity && targetingSystem.mode !== 'manual') {
      tmpFallbackAim.copy(tmpAimOrigin).addScaledVector(tmpAimDir, 180);
      const solution = targetingSystem.computeFiringSolution(
        tmpMuzzle,
        boltSystem.speed,
        tmpFallbackAim,
      );
      fired = boltSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery, {
        overrideAimPoint: solution.aimPoint,
        homingTargetId: solution.homingTargetId,
        twinBolt,
      });
    } else {
      fired = boltSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery, { twinBolt });
    }
    if (fired) {
      clearCombatGrace();
      actorSystem.notifyPlayerWeaponFiredInNexus(controller.getState().position);
    }
    return fired;
  };

  const tmpSalvoLead = new THREE.Vector3();
  const tmpAbilityMuzzle = new THREE.Vector3();
  const tmpAbilityAimOrigin = new THREE.Vector3();
  const tmpAbilityAimDir = new THREE.Vector3();
  const tmpDecoyPos = new THREE.Vector3();
  const tmpBeamToTarget = new THREE.Vector3();
  const BEAM_LOCK_MIN_COS = Math.cos((36 * Math.PI) / 180);

  const tryFireShatterSalvo = (): boolean => {
    if (!isLocalCombatActionAllowed()) return false;
    const activeForm = getActiveFormVisual();
    if (activeForm.getSecondaryMuzzles) {
      activeForm.getSecondaryMuzzles(tmpSalvoMuzzles);
    } else {
      activeForm.getMuzzleWorldPosition(tmpMuzzle);
      tmpSalvoMuzzles.length = 1;
      tmpSalvoMuzzles[0] = tmpMuzzle;
    }
    const centerMuzzle = tmpSalvoMuzzles[0] ?? tmpMuzzle;
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    const mods = upgradeStore.getModifiers(controller.mode);
    const deltaSpec = getFactionVehicle(activeVehicleFaction, 'delta_wing');
    const maxLocks = mods.deltaMaxLocks;
    const coneDeg = 34 * mods.deltaLockConeMultiplier;

    const multiTargets =
      targetingSystem.mode === 'manual'
        ? []
        : targetingSystem.acquireMultiLockTargets(
            camera,
            controller.getState().position,
            maxLocks,
            coneDeg,
          );
    const allowHoming = targetingSystem.mode === 'homing';
    const salvoTargets = multiTargets.map((ent) => {
      computeInterceptPoint(
        centerMuzzle,
        boltSystem.speed,
        ent.position,
        ent.velocity,
        tmpSalvoLead,
      );
      return {
        id: allowHoming ? ent.id : null,
        aimPoint: tmpSalvoLead.clone(),
      };
    });
    const fired =
      boltSystem.tryFireSalvo(tmpSalvoMuzzles, tmpAimOrigin, tmpAimDir, combatWorldQuery, {
        targets: salvoTargets,
        maxBolts: maxLocks,
        cooldownSec: Math.max(0.28, deltaSpec.fireIntervalSec * 0.65),
      }) > 0;
    if (fired) {
      clearCombatGrace();
      actorSystem.notifyPlayerWeaponFiredInNexus(controller.getState().position);
    }
    return fired;
  };

  const tryFireSeismicCannon = (): boolean => {
    if (!isLocalCombatActionAllowed()) return false;
    getActiveFormVisual().getMuzzleWorldPosition(tmpMuzzle);
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);
    const lockedEntity = targetingSystem.getLockedEntity();
    let fired: boolean;
    if (lockedEntity && targetingSystem.mode !== 'manual') {
      computeInterceptPoint(
        tmpMuzzle,
        seismicCannonSystem.speed,
        lockedEntity.position,
        lockedEntity.velocity,
        tmpFallbackAim,
      );
      fired = seismicCannonSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery, {
        overrideAimPoint: tmpFallbackAim,
      });
    } else {
      fired = seismicCannonSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery);
    }
    if (fired) {
      clearCombatGrace();
      actorSystem.notifyPlayerWeaponFiredInNexus(controller.getState().position);
    }
    return fired;
  };

  const triggerActiveVehicleAbility = (): boolean => {
    if (!isLocalCombatActionAllowed()) {
      return false;
    }
    const st = controller.getState();
    const spec = getFactionVehicle(activeVehicleFaction, controller.activeFormId);
    getActiveFormVisual().getMuzzleWorldPosition(tmpAbilityMuzzle);
    cameraRig.getAimRay(tmpAbilityAimOrigin, tmpAbilityAimDir);
    const targets = getAllTargetableEntities();

    const result = vehicleAbilitySystem.trigger({
      spec,
      energyPool,
      world: combatWorldQuery,
      playerPos: st.position,
      playerForward: st.forward,
      playerYaw: st.yaw,
      muzzlePos: tmpAbilityMuzzle,
      aimDirection: tmpAbilityAimDir,
      targets,
      onApplyPlayerDash: (distanceMeters, boostSpeed, durationSec) => {
        controller.applyForwardDash(distanceMeters, boostSpeed, durationSec, combatWorldQuery);
      },
      onResetSalvoCooldown: () => {
        boltSystem.resetCooldown();
      },
      onForceBeamMaxRamp: (durationSec) => {
        beamCutterSystem.forceMaxRamp(durationSec);
        syncActiveFactionWeaponProfile();
      },
      onRestorePlayerShield: (amount, resetRegenDelay) => {
        controller.restoreShield(amount, resetRegenDelay);
      },
      onConsumePlayerShieldFraction: (fraction) => controller.consumeShieldFraction(fraction),
      onDamageArea: (origin, radius, maxDamage, minDamage, knockbackSpeed, shieldPiercing) => {
        const res = applyRadialAreaDamage({
          origin,
          radius,
          weapon: controller.activeFormId === 'siege_monolith' ? 'seismic' : 'bolt',
          bankShot: false,
          includeDestructibles: true,
          knockbackSpeed,
          shieldPiercing: Boolean(shieldPiercing),
          computeDamage: (d) => computeSeismicFalloffDamage(d, radius, maxDamage, minDamage),
        });
        return res.hits;
      },
      onPaintHostiles: (origin, radius, durationSec, damageTakenMult, speedMult) =>
        actorSystem.paintActorsInRadius(origin, radius, durationSec, damageTakenMult, speedMult),
      onStripEnemyShieldsAndTelegraphs: (origin, forward, range, minCos, damage) => {
        const res = actorSystem.disruptHostilesInCone(
          origin,
          forward,
          range,
          minCos,
          damage,
          'player',
        );
        return res.hits + res.shieldsStripped + res.telegraphsCanceled;
      },
      onShedHostileLocks: (durationSec) => {
        actorSystem.shedHostileLocksOnPlayer(durationSec);
      },
      onClearNearbyHostileBolts: (origin, radius) =>
        actorSystem.clearHostileBoltsInRadius(origin, radius),
      onHealNearbyAllies: (origin, radius, amount) => {
        controller.healIntegrity(Math.round(amount * 0.45));
        return actorSystem.healAlliedActorsInRadius(origin, radius, amount);
      },
      onMultiLockRailVolley: (maxTargets, coneDeg, _damage) => {
        const activeForm = getActiveFormVisual();
        if (activeForm.getSecondaryMuzzles) {
          activeForm.getSecondaryMuzzles(tmpSalvoMuzzles);
        } else {
          tmpSalvoMuzzles.length = 1;
          tmpSalvoMuzzles[0] = tmpAbilityMuzzle;
        }
        const centerMuzzle = tmpSalvoMuzzles[0] ?? tmpAbilityMuzzle;
        const locked = targetingSystem.acquireMultiLockTargets(
          camera,
          st.position,
          maxTargets,
          coneDeg,
        );
        const allowHoming = targetingSystem.mode === 'homing';
        const salvoTargets = locked.map((ent) => {
          computeInterceptPoint(
            centerMuzzle,
            boltSystem.speed,
            ent.position,
            ent.velocity,
            tmpSalvoLead,
          );
          return {
            id: allowHoming ? ent.id : null,
            aimPoint: tmpSalvoLead.clone(),
          };
        });
        boltSystem.resetCooldown();
        const fired = boltSystem.tryFireSalvo(
          tmpSalvoMuzzles,
          tmpAbilityAimOrigin,
          tmpAbilityAimDir,
          combatWorldQuery,
          {
            targets: salvoTargets,
            maxBolts: Math.max(1, maxTargets),
            energyCost: 0,
            lockoutSec: 0,
            cooldownSec: 0.35,
          },
        );
        return Math.max(locked.length, fired);
      },
    });

    if (result.ok) {
      clearCombatGrace();
      if (
        spec.secondaryAbility.kind !== 'harmonic_surge' &&
        spec.secondaryAbility.kind !== 'sanctuary_ward_dome' &&
        spec.secondaryAbility.kind !== 'hardlight_aegis_wall' &&
        spec.secondaryAbility.kind !== 'refraction_decoy'
      ) {
        actorSystem.notifyPlayerWeaponFiredInNexus(st.position);
      }
      return true;
    }
    return false;
  };
  triggerActiveVehicleAbilityRef = triggerActiveVehicleAbility;

  const tryFireActiveWeapon = (): boolean => {
    if (!isLocalCombatActionAllowed()) return false;
    switch (controller.activeFormId) {
      case 'hover_prism':
        // Continuous Beam Cutter is driven per-frame while fire is held
        clearCombatGrace();
        actorSystem.notifyPlayerWeaponFiredInNexus(controller.getState().position);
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
        displayName: def.displayName,
        weaponLabel: def.weaponLabel,
        controlHint: def.controlHint,
        unlocked: canMorphTo(def.id),
        accentColor: FORM_ACCENT_CSS[def.id],
      };
    });

  let lastZoneBannerKey = '';
  let perimeterRimToastCooldown = 0;
  const resolveDiegeticZoneBanner = (
    x: number,
    z: number,
  ): { readonly key: string; readonly label: string; readonly accent: string } => {
    const activeRules = matchModeController.getRules();
    if (isCompetitiveArenaMode(activeRules.campaignStyle)) {
      const modeTag =
        activeRules.campaignStyle === 'capture_the_flag' ? 'CAPTURE THE FLAG' : 'STOCK TOURNAMENT';
      return {
        key: `comp:${activeRules.campaignStyle}`,
        label: `◈ ${modeTag} · PURE NEUTRAL ARENA`,
        accent: activeRules.campaignStyle === 'capture_the_flag' ? '#ff4270' : '#24ff9e',
      };
    }
    const zone = classifyGridZone(x, z);
    if (zone.kind === 'nexus') {
      return {
        key: 'nexus',
        label: '✦ NEUTRAL NEXUS · PEACEKEEPER HUB',
        accent: '#eaf4ff',
      };
    }
    if (zone.kind === 'frontier') {
      return {
        key: 'frontier',
        label: '◈ NEUTRAL FRONTIER · UNCLAIMED',
        accent: '#a2bdd4',
      };
    }
    if (zone.kind === 'outer_rim') {
      return {
        key: 'outer_rim',
        label: '▲ GRID PERIMETER RIM · BOUNDARY',
        accent: '#ff5a6e',
      };
    }
    const fid = zone.factionId!;
    const ident = FACTION_IDENTITIES[fid];
    const allegiance = factionSystem.getAllegiance();
    const stanceTag =
      fid === allegiance
        ? 'HOME'
        : factionDiplomacy.areFactionsAllied(fid, allegiance)
          ? 'COALITION ALLY'
          : 'HOSTILE';
    const singularName = ident.name.replace(/S$/, '');
    return {
      key: `faction:${fid}:${stanceTag}`,
      label: `${ident.glyph} ${singularName} TERRITORY · ${stanceTag}`,
      accent: ident.primaryHex,
    };
  };

  const syncBiomeAndBackdrop = (
    state: CycleMotionState,
    focusPos: THREE.Vector3 = state.position,
  ): void => {
    pipeline.updateBiomeAtmosphere(sectorManager.getBlendedAtmosphere(focusPos.x, focusPos.z));
    skyDomeMesh.position.copy(camera.position);

    const biomeInfo = sectorManager.getBiomeInfoAt(focusPos.x, focusPos.z);
    if (biomeInfo.id !== lastDominantBiomeId) {
      lastDominantBiomeId = biomeInfo.id;
    }
    if (playing) {
      const banner = resolveDiegeticZoneBanner(focusPos.x, focusPos.z);
      if (banner.key !== lastZoneBannerKey) {
        lastZoneBannerKey = banner.key;
        hud.notifyGridZone(banner.label, banner.accent);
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
    const curSecKey = `${worldToSectorCoord(state.position.x)},${worldToSectorCoord(state.position.z)}`;
    const activeSecCount = sectorManager.getActiveSectorCount();
    if (
      worldMapSyncDirty ||
      curSecKey !== lastSyncedPlayerSector ||
      activeSecCount !== lastSyncedSectorCount ||
      elapsedSec - lastWorldMapSyncAt >= 0.25
    ) {
      lastSyncedPlayerSector = curSecKey;
      syncWorldMapFromSectors();
      factionSignalSystem.syncToWorldMap(worldMapStore);
    }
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
      sovereignCores: sovereignCoreSystem.getCoreSnapshots(),
    };
    if (worldMapModal.isOpen) {
      worldMapModal.render(mapPayload);
    } else {
      minimap.update(mapPayload);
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
      if (isMatchAuthority()) {
        matchModeController.recordBuilderOvercharge(candidate.factionId, getLocalPilotId());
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

  let latestPoiAvoidRects: ScreenMarkerRect[] = [];

  const isTopBannerSuppressingGuide = (): boolean =>
    latestSovereignRaidHud !== null ||
    matchHud.getActiveBriefing() !== null ||
    matchHud.isStatusBannerVisible() ||
    matchHud.isVictoryVisible() ||
    celebrationBanner.isActive();

  const resolvePilotLabelsAndAvoidRects = (
    rawLabels: readonly ProjectedRemoteLabel[],
    viewportW: number,
    viewportH: number,
    matchScoreboardVisible: boolean,
  ): { labels: ProjectedRemoteLabel[]; avoidRects: ScreenMarkerRect[] } => {
    const fixedAvoid: ScreenMarkerRect[] = computeCentralArcAvoidRects(viewportW, viewportH);
    const locked = latestTargetingHud.locked;
    if (locked && locked.onScreen) {
      fixedAvoid.push({
        x: locked.screenX * viewportW,
        y: locked.screenY * viewportH - 12,
        halfW: 66,
        halfH: 56,
      });
    }
    for (const secLock of latestTargetingHud.secondaryLocks ?? []) {
      fixedAvoid.push({
        x: secLock.screenX * viewportW,
        y: secLock.screenY * viewportH,
        halfW: 20,
        halfH: 20,
      });
    }
    const wp = matchHud.getLastProjectedWaypoint();
    if (wp && !wp.offScreen) {
      fixedAvoid.push({
        x: wp.screenX,
        y: wp.screenY + 14,
        halfW: 70,
        halfH: 30,
      });
    }
    if (matchScoreboardVisible) {
      fixedAvoid.push({
        x: viewportW - 132,
        y: 136,
        halfW: 122,
        halfH: 82,
      });
    }

    const visibleRaw = rawLabels.filter((lbl) => lbl.visible);
    if (visibleRaw.length === 0 || viewportW <= 160 || viewportH <= 260) {
      return { labels: [], avoidRects: fixedAvoid };
    }

    visibleRaw.sort((a, b) => {
      if (a.hasCrown !== b.hasCrown) return a.hasCrown ? -1 : 1;
      if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
      return a.playerId - b.playerId;
    });

    const halfH = 13;
    const candidates: MarkerCollisionCandidate<ProjectedRemoteLabel>[] = visibleRaw.map((lbl) => {
      const tagChars =
        (lbl.hasCrown ? 2 : 0) +
        (lbl.isHost ? 7 : 0) +
        (lbl.isAi ? 5 : 0) +
        (lbl.isWingman ? 9 : 0) +
        lbl.name.length +
        `${Math.round(lbl.distanceMeters)}M`.length +
        3;
      const halfW = Math.max(48, Math.min(114, Math.round(tagChars * 3.8 + 16)));
      return {
        id: `pilot_${lbl.playerId}`,
        x: lbl.screenX,
        y: lbl.screenY - halfH,
        halfW,
        halfH,
        payload: lbl,
      };
    });

    const resolved = resolveMarkerRectCollisions(candidates, {
      bounds: {
        minX: 72,
        maxX: viewportW - 72,
        minY: 82,
        maxY: viewportH - 178,
      },
      avoidRects: fixedAvoid,
      gapPx: 6,
      passes: 5,
    });

    const avoidRects: ScreenMarkerRect[] = [...fixedAvoid];
    const resolvedLabels: ProjectedRemoteLabel[] = new Array(resolved.length);
    for (let i = 0; i < resolved.length; i += 1) {
      const r = resolved[i]!;
      const orig = r.payload!;
      resolvedLabels[i] = {
        ...orig,
        screenX: r.x,
        screenY: r.y + r.halfH,
        visible: true,
      };
      avoidRects.push({
        x: r.x,
        y: r.y,
        halfW: r.halfW,
        halfH: r.halfH,
      });
    }
    return { labels: resolvedLabels, avoidRects };
  };

  const updatePoiHudMarkers = (
    state: CycleMotionState,
    avoidRects: readonly ScreenMarkerRect[] = latestPoiAvoidRects,
  ): void => {
    const isCompMode = isCompetitiveArenaMode(matchModeController.getRules().campaignStyle);
    if (
      !playing ||
      controller.isGameOver ||
      isAnyModalOpen() ||
      state.reassembling ||
      isCompMode ||
      activeHudPreset === 'minimal'
    ) {
      poiHudOverlay.setVisible(false);
      return;
    }

    collectPoiHudCandidates(
      sectorManager,
      formUnlockStore,
      controller.mode,
      state.position.x,
      state.position.z,
      activePoiHudSettings,
      poiHudCandidates,
      sovereignCoreSystem.getCoreSnapshots(),
    );

    const projected = projectPoiHudMarkers(
      camera,
      state.position,
      poiHudCandidates,
      activePoiHudSettings,
      window.innerWidth,
      window.innerHeight,
      6,
      avoidRects,
    );
    poiHudOverlay.setVisible(true);
    poiHudOverlay.update(projected);
  };

  const updateHudState = (state: CycleMotionState, hudDt = 0): void => {
    const m = sampleEngineMetrics(state);
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const matchSnap = matchModeController.exportSnapshot();
    const isCompMode = isCompetitiveArenaMode(matchSnap.mode);
    const localPid = getLocalPilotId();
    const localEliminated = matchModeController.isPilotEliminated(localPid);
    const effectiveReassembling = Boolean(state.reassembling) && !localEliminated;
    let { waypoint: objectiveWaypoint } = resolveActiveMatchObjective(matchSnap, state);
    const dockVisible =
      playing && !controller.isGameOver && !isAnyModalOpen() && !effectiveReassembling;

    const rawRemoteLabels =
      playing && !isAnyModalOpen()
        ? remotePlayerManager
            .getProjectedLabels(camera, viewportW, viewportH)
            .filter((lbl) => !matchModeController.isPilotEliminated(lbl.playerId))
        : [];

    // Suppress redundant Stock Tournament CONTENDER waypoint when that pilot's own nameplate is already on-screen
    if (objectiveWaypoint && objectiveWaypoint.id.startsWith('tourn_target_')) {
      const targetPid = Number(objectiveWaypoint.id.slice('tourn_target_'.length));
      if (
        Number.isFinite(targetPid) &&
        rawRemoteLabels.some((lbl) => lbl.visible && lbl.playerId === targetPid)
      ) {
        objectiveWaypoint = null;
      }
    }

    // Build avoid rects so on-screen objective markers never sit on top of locked target brackets or central Speed/Energy arcs
    const waypointAvoidRects: WaypointAvoidRect[] = computeCentralArcAvoidRects(viewportW, viewportH);
    const locked = latestTargetingHud.locked;
    if (locked && locked.onScreen) {
      waypointAvoidRects.push({
        x: locked.screenX * viewportW,
        y: locked.screenY * viewportH - 10,
        halfW: 70,
        halfH: 56,
      });
    }
    for (const secLock of latestTargetingHud.secondaryLocks ?? []) {
      waypointAvoidRects.push({
        x: secLock.screenX * viewportW,
        y: secLock.screenY * viewportH,
        halfW: 24,
        halfH: 24,
      });
    }
    for (let i = 0; i < rawRemoteLabels.length; i++) {
      const lbl = rawRemoteLabels[i]!;
      if (!lbl.visible) continue;
      waypointAvoidRects.push({
        x: lbl.screenX,
        y: lbl.screenY - 13,
        halfW: 64,
        halfH: 15,
      });
    }

    matchHud.update({
      visible: dockVisible,
      telemetryOpen: hud.isTelemetryVisible,
      snapshot: matchSnap,
      localPilotId: localPid,
      dt: hudDt,
      pledgedFactionId,
      activeWingmen: getActiveLocalWingmen(),
      showFrontlinePanel: coalitionHudActive,
      objectiveWaypoint,
      avoidRects: waypointAvoidRects,
      camera,
      viewportW,
      viewportH,
    });

    if (isTopBannerSuppressingGuide() || isCompMode || activeHudPreset === 'minimal') {
      onboardingGuide.setVisible(false);
    }

    const { labels: remoteLabels, avoidRects } = resolvePilotLabelsAndAvoidRects(
      rawRemoteLabels,
      viewportW,
      viewportH,
      dockVisible && coalitionHudActive && !hud.isTelemetryVisible,
    );
    latestPoiAvoidRects = avoidRects;

    const reactorLoad = upgradeStore.getReactorLoad(state.mode);
    const odState = upgradeStore.getOverdriveState(state.mode);
    const repairState = upgradeStore.getFieldRepairState(
      state.mode,
      state.integrity ?? controller.integrity,
      state.maxIntegrity ?? controller.maxIntegrity,
    );
    const activeVehicleSpec = getFactionVehicle(activeVehicleFaction, controller.activeFormId);
    hud.update({
      dt: hudDt,
      hudPreset: activeHudPreset,
      competitiveArena: isCompMode,
      speed: state.speed,
      maxSpeed: state.maxSpeed,
      boosting: state.boosting,
      autoRun: inputBindingsRef?.isAutoRunActive() ?? false,
      energy: energyPool.energy,
      maxEnergy: energyPool.maxEnergy,
      energyLockedOut: energyPool.isLockedOut,
      lockoutRemaining: energyPool.lockoutRemaining,
      energyDepleted: energyPool.isDepleted,
      energyRegenPaused: energyPool.isRegenPaused,
      activeFormId: controller.activeFormId,
      formSlots: buildFormSlotsHud(),
      vehicleAbility: vehicleAbilitySystem.getHudSnapshot(activeVehicleSpec, energyPool.energy),
      integrity: state.integrity,
      maxIntegrity: state.maxIntegrity,
      quantaCollected: quantaSystem.collectedCount,
      quantaBalance: upgradeStore.getQuanta(state.mode),
      reactorStandby: reactorLoad.brownOut,
      reactorDrainPerSec: reactorLoad.drainPerSec,
      overdriveActive: odState.active,
      respawnProtectionSec: respawnProtectionRemainingSec,
      sovereignRaid: dockVisible && !isCompMode ? latestSovereignRaidHud : null,
      sovereignCampaign: isCompMode ? null : sovereignCoreSystem.getCampaignProgress(),
      reassembly: effectiveReassembling
        ? {
            active: true,
            progress: state.reassemblyProgress ?? 0,
            remainingSec: state.reassemblyRemainingSec ?? 0,
            baseName: state.reassemblyBaseName ?? 'BASE',
          }
        : null,
      factionStandings: factionSystem.getAllStandings(),
      allegianceFaction: factionSystem.getAllegiance(),
      gridHeat: actorSystem.getGridHeat(),
      alliedPerkLabels: factionSystem.getAlliedPerks().perkLabels,
      targeting: latestTargetingHud,
      syncCandidate:
        playing && !isAnyModalOpen() && !effectiveReassembling && !localEliminated && !isCompMode
          ? latestSyncCandidate
          : null,
      signalHud: isCompMode ? undefined : factionSignalSystem.getHudSnapshot(state.position),
      multiplayerRoom: getActiveRoomPillState(),
      remotePilotLabels: remoteLabels,
      mode: state.mode,
      isFirstPerson: cameraRig.isFirstPerson,
      muted: audio.isMuted,
      reticleNdcX: cameraRig.reticleNdc.x,
      reticleNdcY: cameraRig.reticleNdc.y,
      biomeLabel: resolveDiegeticZoneBanner(state.position.x, state.position.z).label,
      biomeAccent: resolveDiegeticZoneBanner(state.position.x, state.position.z).accent,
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
    const upgSnap = upgradeStore.getModeSnapshot(state.mode);
    let activeCoreCount = 0;
    for (const id of ALL_CORE_SUBROUTINE_IDS) {
      if (upgSnap.coreTiers[id] > 0) activeCoreCount += 1;
    }
    boostDock.update({
      visible: dockVisible,
      hudPreset: activeHudPreset,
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
      unlockedOverclocks: upgSnap.unlockedOverclocks,
      overdriveActive: odState.active,
      overdriveRemainingSec: odState.remainingSec,
      overdriveCooldownSec: odState.cooldownSec,
      integrity: state.integrity,
      maxIntegrity: state.maxIntegrity,
      repairCooldownSec: repairState.cooldownSec,
    });
    updatePoiHudMarkers(state, avoidRects);
    renderTacticalMaps(state);
  };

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
      saveController.saveBeforeExit();
    }
    if (netSession.isInRoom() || demoRoomPillState !== null) {
      demoRoomPillState = null;
      remotePlayerManager.clearAll();
      void netSession.leaveRoom().then(() => syncMultiplayerModalRef?.());
    }
    closeOtherModals();
    resetInputs();
    debugForcedSpeed = null;
    clearCombatGrace();
    lastCombatEventAt = -999;
    lastStructureDamageHeatAt = -999;
    lightRibbonTrap.reset();
    ribbonTrapActorCooldowns.clear();
    playing = false;
    audio.updateBeamCutterAudio(false, false, 0, 0);
    audio.setGameplaySfxMuted(true);
    minimap.setVisible(false);
    boostDock.setVisible(false);
    matchHud.dismissBriefing();
    celebrationBanner.clear();
    celebrationFx.reset();
    hud.clearFormSlotHighlights();
    hud.resetFactionPeekState();
    settingsModal.setInActiveRun(false);
    vehicleHangarModal.setInActiveRun(false);
    onboardingGuide.setVisible(false);
    hud.showBootOverlay();
    saveController.syncSaveBadges();
    titleCameraDirector.reset();
    const st = controller.getState();
    const titleFrame = applyTitleCameraFrame(0, { warmupFocus: true });
    syncBiomeAndBackdrop(st, titleFrame.focusAnchor);
    syncAdaptiveMusic(0, titleFrame.focusAnchor.x, titleFrame.focusAnchor.z);
    updateHudState(st);
  };
  returnToTitleScreenRef = returnToTitleScreen;

  const applyWorldAndRunState = (
    mode: GameMode,
    snapshot: GameSaveSnapshot | null,
    options?: { preserveNetSession?: boolean; seed?: number },
  ): void => {
    audio.unlock();
    audio.updateBeamCutterAudio(false, false, 0, 0);
    debugForcedSpeed = null;
    clearCombatGrace();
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
    lastStructureDamageHeatAt = -999;
    lastSovereignShieldToastAt = -999;
    latestSovereignRaidHud = null;
    lastSyncedModifierSig = '';
    lightRibbonTrap.reset();
    ribbonTrapActorCooldowns.clear();
    resetInputs();
    settingsModal.setGameMode(mode);
    vehicleHangarModal.setGameMode(mode);
    closeOtherModals();

    if (snapshot) {
      settingsStore.update({
        difficulty: sanitizeDifficultyId(snapshot.difficulty),
        allegianceFaction: sanitizeFactionId(snapshot.allegianceFaction),
      });
    }

    const declaredFaction = settingsStore.get().allegianceFaction;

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
    syncActiveHomeSpawn(declaredFaction);

    if (!options?.preserveNetSession && !netSession.isInRoom()) {
      demoRoomPillState = null;
      coalitionHudActive = false;
      lastFastMatchUnlockedCount = 1;
      remotePlayerManager.clearAll();
      desiredAiPilotCount = 2;
      currentMatchConfig = {
        mode: 'grid_war',
        rules: cloneCoalitionRoomRules(initialSoloRules),
        seed: activeWorldSeed,
      };
      matchModeController.startMode(currentMatchConfig, buildMatchStartContext());
    }

    vaultAlarmCount.clear();
    saveController.resetVaultCoreRecovery();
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
      sovereignCoreSystem.restoreLiberatedCoreIds(snapshot.world.liberatedCoreIds ?? []);
    } else {
      sovereignCoreSystem.reset();
    }

    const rawTargetPos = snapshot
      ? new THREE.Vector3(
          snapshot.player.position[0],
          snapshot.player.position[1],
          snapshot.player.position[2],
        )
      : activeHomeSpawnPos.clone();
    const targetYaw = snapshot ? snapshot.player.yaw : activeHomeSpawnYaw;

    const snapshotHasMutations =
      snapshot !== null &&
      (snapshot.world.deltaLog.sectors.length > 0 ||
        snapshot.world.deltaLog.grandPlans.length > 0 ||
        (snapshot.world.deltaLog.relayGatesSilenced?.length ?? 0) > 0);

    // Cleanly unload and rebuild active sectors 1:1 from deltaLog whenever outgoing or incoming world has mutations (0 shader compiles)
    if (!seedChanged && (hadWorldMutations || snapshotHasMutations)) {
      sectorManager.unloadAll();
    }
    sectorManager.warmupAround(rawTargetPos.x, rawTargetPos.z, 2);
    sectorManager.syncRelicShrineClaimStates((siteId) =>
      formUnlockStore.isSiteClaimed(siteId, mode),
    );
    syncWorldMapFromSectors(mode);

    let targetPos = rawTargetPos;
    let spawnSurface: SurfaceSample = sectorManager.sampleSurface(targetPos.x, targetPos.z, targetPos.y);
    if (!snapshot && !(declaredFaction === 'weavers' && activeWorldSeed === DEFAULT_WORLD_SEED)) {
      const safe = resolveSafeSurfacePose(
        sectorManager,
        rawTargetPos.x,
        rawTargetPos.z,
        activeWorldSeed,
        rawTargetPos.y,
      );
      const push = sectorManager.resolveHorizontalCollision(
        safe.pos.x,
        safe.pos.y + 1.2,
        safe.pos.z,
        2.2,
      );
      if (push) {
        const nudgedX = safe.pos.x + push.pushX;
        const nudgedZ = safe.pos.z + push.pushZ;
        const nudged = resolveSafeSurfacePose(
          sectorManager,
          nudgedX,
          nudgedZ,
          activeWorldSeed,
          safe.pos.y,
        );
        targetPos = nudged.pos;
        spawnSurface = nudged.surface;
      } else {
        targetPos = safe.pos;
        spawnSurface = safe.surface;
      }
      activeHomeSpawnPos.copy(targetPos);
    }

    controller.setMode(mode);
    applyPlayerFactionVehicles(declaredFaction);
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
    applyPlayerFactionVehicles(declaredFaction);
    syncVisibleFormVisual(controller.activeFormId);
    boltSystem.reset();
    beamCutterSystem.reset();
    seismicCannonSystem.reset();
    vehicleAbilitySystem.reset();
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
      saveController.recoverUnclaimedBlueprintCores(mode);
    }
    factionSystem.reset();
    factionSystem.setAllegiance(declaredFaction);
    if (snapshot) {
      factionSystem.restoreStandings(snapshot.factionStandings);
    }
    factionDiplomacy.setState(declaredFaction, matchModeController.getRules().combatRule);
    actorSystem.clearHostilesAround(targetPos, 180);
    actorSystem.coolHeat(100);
    lastZoneBannerKey = '';
    arrivalGraceRemainingSec = 5.0;
    factionSignalSystem.reset(worldMapStore);
    syncInteractionState.reset();
    worldMapStore.setPingHighlight(null);
    targetingSystem.clearLock();
    latestTargetingHud = {
      mode: targetingSystem.mode,
      autoLockMode: settingsStore.get().autoLockMode,
      locked: null,
      secondaryLocks: [],
      offscreenThreats: [],
    };
    cameraRig.setActiveForm(controller.activeFormId);
    cameraRig.reset();

    if (!options?.preserveNetSession && !netSession.isInRoom()) {
      syncActiveArenaState(defaultCoalitionRoomRules('grid_war'));
      aiPilotSystem.setPilotCount(0, { x: targetPos.x, z: targetPos.z }, activeWorldSeed);
      aiPilotSystem.setPilotCount(
        desiredAiPilotCount,
        { x: targetPos.x, z: targetPos.z - 28 },
        activeWorldSeed,
      );
      syncAiSlotsToRemoteManager();
    }

    saveController.onRunStarted(mode, snapshot);

    hud.resetFactionPeekState();
    hud.hideModeSelect();
    hud.hideGameOver();
    playing = true;
    audio.setGameplaySfxMuted(false);
    audio.playSfx('ui_chime', { volume: 0.72 });
    minimap.setVisible(settingsStore.get().showMinimap && activeHudPreset !== 'minimal');
    settingsModal.setInActiveRun(true);
    vehicleHangarModal.setInActiveRun(true, mode);
    syncUpgradeModifiers({ silent: true });
    syncUpgradeModal();
    saveController.syncSaveBadges();

    const state = controller.getState();
    const activeVis = getActiveFormVisual();
    activeVis.update(0, state, elapsedSec);
    cameraRig.update(0, state, sectorManager, activeVis, getActiveFormDef());
    const loadedSnap = matchModeController.exportSnapshot();
    const { frontlineBeacon: loadedBeacon } = resolveActiveMatchObjective(loadedSnap, state);
    matchModeVisuals.update(
      0,
      elapsedSec,
      loadedSnap,
      loadedBeacon,
      sectorManager.sampleSurface(0, 0).height,
    );
    syncBiomeAndBackdrop(state);
    syncAdaptiveMusic(0, state.position.x, state.position.z);
    updateHudState(state);
  };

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
      saveController.saveBeforeExit();
    }

    const selectedFaction = settingsStore.get().allegianceFaction;
    const latestNormal = mode === 'normal' ? saveController.getLatestNormalSlot() : null;
    const rogueSummary = mode === 'rogue' ? saveController.getRogueSaveSummary() : null;
    const resumeSlot =
      !forceFresh && !options?.preserveNetSession
        ? resolveTitleStartResumeSlot(mode, selectedFaction, latestNormal, rogueSummary)
        : null;

    if (resumeSlot) {
      saveController.loadSlot(resumeSlot.id);
      return;
    }

    // Starting Normal with a newly selected faction that differs from an older save starts a clean
    // run for that faction while leaving the previous faction's saves intact in SAVES.
    const startingDifferentFactionNormal =
      mode === 'normal' &&
      !forceFresh &&
      !options?.preserveNetSession &&
      latestNormal !== null &&
      resumeSlot === null;

    if (mode === 'rogue') {
      saveController.wipeRogueSave();
      upgradeStore.wipeRogueRun();
      upgradeStore.resetRogueRuntime();
      formUnlockStore.resetRogueRun();
    } else if (mode === 'normal' && (forceFresh || startingDifferentFactionNormal)) {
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
  perimeterBarrier.update(bootTitleFrame.focusAnchor, 0);
  audio.preload();
  audio.setGameplaySfxMuted(true);
  minimap.setVisible(false);
  bootReady = true;

  const prewarmStats = pipeline.getCompileStats();
  hud.setBootStatus(
    true,
    `GRID READY · ${pipeline.registry.count} SHADERS PRE-WARMED (${prewarmStats.prewarmTotalMs.toFixed(1)} MS) · ${sectorManager.getActiveSectorCount()} SECTORS`,
  );
  saveController.syncSaveBadges();
  updateHudState(bootState);
  saveController.installExitListeners();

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

  // 7. Keyboard & Mouse input listeners (extracted to src/app/inputBindings.ts)
  inputBindingsRef = installInputBindings({
    canvas,
    input,
    isPlaying: () => playing,
    isAnyModalOpen,
    getActiveFormId: () => controller.activeFormId,
    getGameMode: () => controller.mode,
    getInvertLookY: () => settingsStore.get().invertLookY,
    unlockAudio: () => audio.unlock(),
    toggleMute: () => audio.toggleMute(),
    resetAllInputs: resetInputs,
    clearDebugForcedSpeed: () => {
      debugForcedSpeed = null;
    },
    onEscapePressed: () => {
      if (saveController.isModalOpen()) {
        saveController.closeModal();
      } else if (upgradeModal.isOpen) {
        upgradeModal.close();
      } else if (multiplayerModal.isOpen) {
        multiplayerModal.close();
      } else if (worldMapModal.isOpen) {
        worldMapModal.close();
      } else if (fieldGuideModal.isOpen) {
        fieldGuideModal.close();
      } else if (vehicleHangarModal.isOpen) {
        vehicleHangarModal.close();
      } else if (signalModal.isOpen) {
        signalModal.close();
      } else if (changelogModal.isOpen) {
        changelogModal.close();
      } else {
        settingsModal.toggle();
      }
    },
    onOpenSaveLoad: () => saveController.openModal(),
    onOpenUpgrades: openUpgradeModal,
    onOpenMultiplayer: openMultiplayerModal,
    onOpenWorldMap: openWorldMap,
    onOpenFieldGuide: openFieldGuide,
    onOpenVehicleHangar: () => openVehicleHangar(),
    onOpenSignals: openSignalModal,
    onToggleTelemetry: () => {
      settingsStore.update({ showTelemetry: !settingsStore.get().showTelemetry });
    },
    onCycleTabLock: () => {
      if (!isLocalCombatActionAllowed()) return;
      cycleTabLockTarget();
    },
    onClearTargetLock: () => targetingSystem.clearLock(),
    onTabPeekChange: (held) => {
      hud.setFactionPeekHeld(held);
    },
    onTriggerVehicleAbility: () => {
      triggerActiveVehicleAbility();
    },
    onExecuteSync: () => {
      if (!isLocalCombatActionAllowed()) return;
      tryExecuteSync();
    },
    onToggleOverclockSlot: (slotIndex) => {
      if (!isLocalCombatActionAllowed()) return;
      const slot = getActiveFormOverclockSlots(controller.activeFormId)[slotIndex];
      if (slot) toggleDockOverclock(slot.id);
    },
    onTriggerOverdrive: () => {
      if (!isLocalCombatActionAllowed()) return;
      triggerOverdrive();
    },
    onTriggerFieldRepair: () => {
      if (!isLocalCombatActionAllowed()) return;
      triggerFieldRepair();
    },
    onMorphForm: (formId) => {
      requestFormMorph(formId);
    },
    onAutoRunChange: (active) => {
      hud.setAutoRun(active);
    },
    onRecompileSafeAnchor: () => {
      if (!isLocalCombatActionAllowed()) return;
      triggerSafeRespawn();
    },
    onFireWeapon: () => {
      tryFireActiveWeapon();
    },
    onWheelZoom: (deltaY) => {
      cameraRig.onWheel(deltaY);
      cameraZoomChanged = true;
    },
    onPointerNdc: (ndcX, ndcY) => {
      cameraRig.setPointerNdc(ndcX, ndcY);
    },
    onCameraLookMove: (dx, dy, lockedOrDragging) => {
      cameraRig.onMouseMove(dx, dy, lockedOrDragging);
    },
    onCameraPitchDelta: (dy) => {
      cameraRig.applyLookDelta(0, dy);
    },
    onWindowResize: () => {
      pipeline.resize(window.innerWidth, window.innerHeight);
    },
  });

  const spectatorOrbitOut: SpectatorOrbitCameraOut = {
    focus: new THREE.Vector3(),
    cameraPos: new THREE.Vector3(),
    targetPilotId: null,
    clampedBySolid: false,
  };

  function triggerSafeRespawn(): {
    ok: boolean;
    baseName: string;
    position: { x: number; y: number; z: number };
    protectionSec: number;
  } {
    const curPos = controller.getState().position;
    const safePose = resolveSafeRespawnPose(curPos);
    const ok = controller.recompileToSafeAnchor(safePose);
    if (ok) {
      resetInputs();
      debugForcedSpeed = null;
      getActiveFormVisual().resetTrail();
      beamCutterSystem.reset();
      cameraRig.reset();
      applySafeRespawnSanctuary(safePose.position, {
        notify: true,
        baseName: safePose.baseName,
      });
      hud.triggerRespawnFlash();
      audio.playSfx('ui_chime', { volume: 0.7 });
      updateHudState(controller.getState());
    }
    const p = controller.getState().position;
    return {
      ok,
      baseName: safePose.baseName,
      position: { x: p.x, y: p.y, z: p.z },
      protectionSec: respawnProtectionRemainingSec,
    };
  }

  // 8. Lazy-Loaded Debug / Visual Verification Hook (window.__GLOW_DEBUG__)
  const shouldLoadDebugHarness =
    import.meta.env.DEV ||
    (typeof navigator !== 'undefined' && navigator.webdriver === true) ||
    (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug'));

  if (shouldLoadDebugHarness) {
    const debugCtx: GlowDebugContext = {
      camera,
      pipeline,
      skyDomeMesh,
      sectorManager,
      sovereignCoreSystem,
      getPerimeterBarrierState: () => perimeterBarrier.getState(),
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
      getActiveWorldSeed: () => activeWorldSeed,
      getSpawnPos: () => spawnPos,
      getSpawnYaw: () => spawnYaw,
      getBootReady: () => bootReady,
      isPlaying: () => playing,
      setPlaying: (v) => {
        playing = v;
      },
      getElapsedSec: () => elapsedSec,
      getSmoothFps: () => smoothFps,
      getSmoothFrameMs: () => smoothFrameMs,
      setDebugForcedSpeed: (v) => {
        debugForcedSpeed = v;
      },
      setDockBoostHeld: (v) => {
        dockBoostHeld = v;
      },
      getMirrorPulseCount: () => mirrorPulseCount,
      setDemoRoomPillState: (v) => {
        demoRoomPillState = v;
      },
      getLatestSyncCandidate: () => latestSyncCandidate,
      setLatestSyncCandidate: (v) => {
        latestSyncCandidate = v;
      },
      setLatestTargetingHud: (v) => {
        latestTargetingHud = v;
      },
      getLatestSovereignRaidHud: () => latestSovereignRaidHud,
      setLatestSovereignRaidHud: (v) => {
        latestSovereignRaidHud = v;
      },
      getDesiredAiPilotCount: () => desiredAiPilotCount,
      setDesiredAiPilotCount: (v) => {
        desiredAiPilotCount = v;
      },
      getPledgedFactionId: () => pledgedFactionId,
      getCurrentMatchConfig: () => currentMatchConfig,
      setCurrentMatchConfig: (v) => {
        currentMatchConfig = v;
      },
      setCoalitionHudActive: (v) => {
        coalitionHudActive = v;
      },
      startMode,
      returnToTitleScreen,
      requestFormMorph,
      getActiveFormVisual,
      getActiveFormDef,
      resolveSafeSurfacePose,
      resetInputs,
      closeOtherModals,
      isAnyModalOpen,
      tryFireActiveWeapon,
      tryFireShatterSalvo,
      tryExecuteSync,
      triggerOverdrive,
      triggerFieldRepair,
      triggerMirrorResonancePulse,
      triggerFormUnlockCelebration,
      applyMatchConfig,
      buildMatchStartContext,
      syncAiSlotsToRemoteManager,
      syncMultiplayerModal: () => {
        syncMultiplayerModalRef?.();
      },
      refreshSignalsModal: () => {
        refreshSignalsModalRef?.();
      },
      syncUpgradeModifiers,
      syncUpgradeModal,
      syncBiomeAndBackdrop,
      syncWorldMapFromSectors: () => syncWorldMapFromSectors(),
      updateHudState,
      updatePoiHudMarkers,
      renderTacticalMaps,
      applyTitleCameraFrame,
      sampleEngineMetrics,
      getAllTargetableEntities,
      getAiWingmanCandidates,
      getActiveLocalWingmen,
      getLocalPilotId,
      isMatchAuthority,
      getRespawnProtectionSec: () => respawnProtectionRemainingSec,
      triggerSafeRespawn,
      resolvePilotHitAuthority,
    };
    void import('./app/debugHarness.ts').then(({ installGlowDebugHarness }) => {
      installGlowDebugHarness(debugCtx);
    });
  }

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
    const touchActiveNow = touchControls.isActive();
    const touchAbilitySnap =
      activePlay && touchActiveNow
        ? vehicleAbilitySystem.getHudSnapshot(
            getFactionVehicle(activeVehicleFaction, controller.activeFormId),
            energyPool.energy,
          )
        : null;
    touchControls.updateContext({
      activeFormId: controller.activeFormId,
      modalOpen: !activePlay,
      syncAvailable: activePlay && Boolean(latestSyncCandidate),
      syncLabel: latestSyncCandidate?.label,
      autoRunActive: inputBindingsRef?.isAutoRunActive() ?? false,
      ability: touchAbilitySnap,
    });
    syncTouchUiState();
    const touch = touchControls.consumeSnapshot();

    const steer = inputBindingsRef?.consumePendingSteerDeltas() ?? { yawDelta: 0, pitchDelta: 0 };
    const rmbSteeringHeld = inputBindingsRef?.isRmbSteeringHeld() ?? false;
    const freeLookActive = inputBindingsRef?.isFreeLookActive() ?? false;
    const mouseFireHeld = inputBindingsRef?.isMouseFireHeld() ?? false;

    const kbThrottleActive = input.forward || input.backward;
    const kbSteerActive = input.left || input.right;
    const touchYawDelta = activePlay && touch.lookDeltaX !== 0 ? -touch.lookDeltaX * MOUSE_STEER_YAW_SENS : 0;
    const touchDeltaWingPitchDelta =
      activePlay && controller.activeFormId === 'delta_wing' && touch.lookDeltaY !== 0
        ? -touch.lookDeltaY * MOUSE_STEER_PITCH_SENS
        : 0;
    const totalPitchDelta = steer.pitchDelta + touchDeltaWingPitchDelta;

    mergedInput.forward = input.forward || touch.forward;
    mergedInput.backward = input.backward || touch.backward;
    mergedInput.left = input.left || touch.turnLeft;
    mergedInput.right = input.right || touch.turnRight;
    mergedInput.analogThrottle = !kbThrottleActive && touch.stickY !== 0 ? -touch.stickY : undefined;
    mergedInput.analogSteer = !kbSteerActive && touch.stickX !== 0 ? -touch.stickX : undefined;
    mergedInput.boost = input.boost || touch.boost || dockBoostHeld;
    mergedInput.jump = input.jump || touch.jump;
    mergedInput.descend = Boolean(input.descend) || touch.descend;
    mergedInput.fire = input.fire || touch.fire;
    mergedInput.steerYawDelta = activePlay ? steer.yawDelta + touchYawDelta : 0;
    mergedInput.steerPitchDelta = activePlay ? totalPitchDelta : 0;
    mergedInput.mouseSteerActive = activePlay && (rmbSteeringHeld || touch.lookDragging);
    mergedInput.cameraPitch = undefined;

    prismSplitCooldown = Math.max(0, prismSplitCooldown - dt);
    repulsorNovaCooldown = Math.max(0, repulsorNovaCooldown - dt);

    let state: CycleMotionState;
    if (activePlay) {
      elapsedPlaySec += dt;
      saveController.tick(dt);
      if (!controller.isReassembling) {
        upgradeStore.tickUpkeep(dt, controller.mode);
        syncUpgradeModifiers();
      }
      const anyTouchInput =
        touch.forward ||
        touch.backward ||
        touch.turnLeft ||
        touch.turnRight ||
        touch.stickX !== 0 ||
        touch.stickY !== 0 ||
        touch.boost ||
        touch.jump ||
        touch.descend ||
        touch.fire ||
        touch.lookDragging ||
        touch.lookDeltaX !== 0 ||
        touch.lookDeltaY !== 0 ||
        touch.pinchZoomDelta !== 0;
      if (anyTouchInput) {
        audio.unlock();
      }
      if (touchActiveNow && (anyTouchInput || inputBindingsRef?.isRecentTouchInput())) {
        cameraRig.centerReticle();
      }
      if (
        touch.forward ||
        touch.backward ||
        touch.turnLeft ||
        touch.turnRight ||
        touch.lookDeltaX !== 0
      ) {
        debugForcedSpeed = null;
      }
      // Touch right-side drag steers heading smoothly (via touchYawDelta above) and pitches camera/flyer vertically
      if (touch.lookDeltaY !== 0 && controller.activeFormId !== 'delta_wing') {
        cameraRig.applyLookDelta(0, touch.lookDeltaY);
      }
      if (touch.pinchZoomDelta !== 0) {
        cameraRig.applyZoomWheel(touch.pinchZoomDelta);
        cameraZoomChanged = true;
      }
      if (rmbSteeringHeld || touch.lookDragging || touch.lookDeltaX !== 0) {
        cameraRig.decayLookYawOffset(dt);
      }
      // Keep Delta Wing RMB / touch flight pitch & keyboard Space/C trim cleanly synchronized with CameraRig pitch
      if (controller.activeFormId === 'delta_wing' && !freeLookActive) {
        if (Math.abs(totalPitchDelta) > 1e-6) {
          const effPitchDelta = controller.invertFlightPitch ? -totalPitchDelta : totalPitchDelta;
          cameraRig.applyPitchRadians(effPitchDelta);
        } else if (mergedInput.jump || mergedInput.descend) {
          cameraRig.decayLookPitchOffset(dt, 8.0);
        }
      }
      // Feed active forward-aligned camera pitch into flying/hovering forms (never while peeking with Alt/MMB)
      const cameraAlignedForward = !freeLookActive && Math.abs(cameraRig.yawOffset) < 0.35;
      mergedInput.cameraPitch = cameraAlignedForward ? cameraRig.pitchOffset : undefined;
      const localEliminatedNow = matchModeController.isPilotEliminated(getLocalPilotId());
      if (localEliminatedNow && controller.isReassembling) {
        controller.cancelReassemblyForSpectator();
      }
      controller.setFlagCarrierState(matchModeController.isPilotCarryingFlag(getLocalPilotId()));
      if (debugForcedSpeed !== null) {
        controller.setForwardSpeed(debugForcedSpeed);
      }
      state = localEliminatedNow
        ? controller.getState()
        : controller.update(dt, mergedInput, combatWorldQuery);
      perimeterRimToastCooldown = Math.max(0, perimeterRimToastCooldown - dt);
      const playerBarrierMargin = FORM_COLLISION_RADIUS[controller.activeFormId] + 0.35;
      const rimClamp = clampToPlayableGrid(
        controller.position.x,
        controller.position.z,
        playerBarrierMargin,
        sectorManager.getActivePerimeterExtent(),
      );
      if (rimClamp.clamped) {
        controller.position.x = rimClamp.x;
        controller.position.z = rimClamp.z;
        state.position.x = rimClamp.x;
        state.position.z = rimClamp.z;
        const vDotN =
          controller.velocity.x * rimClamp.normalX + controller.velocity.z * rimClamp.normalZ;
        if (vDotN < 0) {
          controller.velocity.x -= 1.35 * vDotN * rimClamp.normalX;
          controller.velocity.z -= 1.35 * vDotN * rimClamp.normalZ;
          state.velocity.copy(controller.velocity);
        }
        if (perimeterRimToastCooldown <= 0) {
          perimeterRimToastCooldown = 2.6;
          hud.notifyWorldEvent(
            isCompetitiveArenaMode(matchModeController.getRules().campaignStyle)
              ? 'ARENA PERIMETER BARRIER — DEFLECTING INWARD'
              : 'GRID PERIMETER BARRIER — DEFLECTING INWARD',
            '#ff3b6b',
          );
        }
      }

      if (!controller.isReassembling && !localEliminatedNow) {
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
            let wakeDeflected = false;
            for (const a of wakeActors) {
              if (!isHostileActorRole(a.role)) continue;
              const toTarget = a.position.clone().sub(state.position);
              if (toTarget.length() > 7.2 || toTarget.dot(state.forward) > 0.5) continue;
              const wakeRes = actorSystem.damageActor(
                a.actorId,
                wakeDamage,
                a.position,
                toTarget.normalize(),
                { hitFromPos: state.position, shieldPiercing: false, source: 'player' },
              );
              if (!wakeRes.handled) continue;
              if (wakeRes.shieldDeflected) wakeDeflected = true;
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
              triggerHitConfirm(wakeDeflected ? 'armor' : 'normal');
              audio.playSfx('ui_chime', { volume: 0.42, playbackRate: 1.65 });
            }
          }
        } else {
          wakeZapAccum = 0;
        }

        // Vector Cycle Light-Ribbon Trap: energized wake stuns & damages pursuing hostiles
        for (const [actorId, rem] of ribbonTrapActorCooldowns) {
          const next = rem - dt;
          if (next <= 0) ribbonTrapActorCooldowns.delete(actorId);
          else ribbonTrapActorCooldowns.set(actorId, next);
        }
        lightRibbonTrap.update(
          dt,
          state.position,
          state.speed,
          state.boosting,
          controller.activeFormId === 'cycle',
        );
        if (lightRibbonTrap.activeSegmentCount > 0) {
          const nearbyActors = actorSystem.getActorsInRadius(state.position, 265);
          for (const a of nearbyActors) {
            if (!isHostileActorRole(a.role)) continue;
            if (ribbonTrapActorCooldowns.has(a.actorId)) continue;
            const trapHit = lightRibbonTrap.checkTrapHit(a.position, a.hitRadius);
            if (!trapHit.hit) continue;
            ribbonTrapActorCooldowns.set(a.actorId, 0.85);
            const res = actorSystem.stunActor(
              a.actorId,
              LIGHT_RIBBON_TRAP_STUN_SEC,
              LIGHT_RIBBON_TRAP_DAMAGE,
              'player',
            );
            if (res.handled) {
              const hitKind = res.destroyed ? 'kill' : 'crit';
              hud.notifyHitConfirmed(hitKind);
              audio.playHitConfirm(hitKind);
              syncRingFx.triggerWakeSpark(trapHit.hitPoint ?? a.position, 0x2cf6ff);
              hud.notifyWorldEvent('LIGHT-RIBBON INTERCEPT!', '#2cf6ff');
            }
          }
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
          worldMapSyncDirty = true;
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
          saveController.triggerMilestoneAutosave();
        }
      }
    }

    const localEliminatedCam = playing && matchModeController.isPilotEliminated(getLocalPilotId());
    if (localEliminatedCam) {
      resolveSpectatorOrbitCameraPose(
        {
          pilots: remotePlayerManager.getRemoteMapPilots(),
          isPilotEliminated: (pid) => matchModeController.isPilotEliminated(pid),
          elapsedSec,
          sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
          raycastSolidInto: (origin, dir, maxDist, out, includeCeilings, includeSurfaces) =>
            sectorManager.raycastSolidInto(
              origin,
              dir,
              maxDist,
              out,
              includeCeilings,
              includeSurfaces,
            ),
          orbitRadius: 44,
          orbitHeight: 24,
          safetyCushion: 2.5,
        },
        spectatorOrbitOut,
      );
      camera.position.copy(spectatorOrbitOut.cameraPos);
      camera.lookAt(spectatorOrbitOut.focus);
    } else if (playing && controller.isReassembling) {
      const orbitYaw = state.yaw + elapsedSec * 0.65;
      camera.position.set(
        state.position.x + Math.sin(orbitYaw) * 9.5,
        state.position.y + 3.8 + Math.sin(elapsedSec * 1.4) * 0.35,
        state.position.z + Math.cos(orbitYaw) * 9.5,
      );
      camera.lookAt(state.position.x, state.position.y + 1.4, state.position.z);
    } else if (playing) {
      cameraRig.update(dt, state, sectorManager, activeFormVis, activeFormDef, {
        holdPitchRecenter: Boolean(latestTargetingHud.locked) || mouseFireHeld || mergedInput.fire,
        freeLookActive,
      });
    } else {
      const titleFrame = applyTitleCameraFrame(dt);
      titleFocusPos = titleFrame.focusAnchor;
    }

    if (activePlay && !controller.isReassembling) {
      if (respawnProtectionRemainingSec > 0) {
        respawnProtectionRemainingSec = Math.max(0, respawnProtectionRemainingSec - dt);
      }
      if (arrivalGraceRemainingSec > 0) {
        arrivalGraceRemainingSec = Math.max(0, arrivalGraceRemainingSec - dt);
      }
    }

    // Form 2 (Hover Prism) continuous mirror-reflecting Beam Cutter
    const combatAllowedNow = isLocalCombatActionAllowed();
    beamCutterSystem.setCombatBlocked(!combatAllowedNow);
    const firingBeam =
      combatAllowedNow &&
      controller.activeFormId === 'hover_prism' &&
      (mouseFireHeld || mergedInput.fire);
    if (firingBeam) {
      if (isCombatGraceActive()) {
        clearCombatGrace();
      }
      actorSystem.notifyPlayerWeaponFiredInNexus(state.position);
    }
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
      let beamOverrideAim: THREE.Vector3 | null = null;
      if (targetingSystem.mode !== 'manual') {
        const lockedBeamTarget = targetingSystem.getLockedEntity();
        if (lockedBeamTarget) {
          tmpBeamToTarget.subVectors(lockedBeamTarget.position, tmpMuzzle);
          const targetDist = tmpBeamToTarget.length();
          if (targetDist > 0.5 && targetDist <= beamCutterSystem.currentMaxRange) {
            tmpBeamToTarget.divideScalar(targetDist);
            if (
              tmpBeamToTarget.dot(tmpAimDir) >= BEAM_LOCK_MIN_COS &&
              sectorManager.hasLineOfSight(tmpMuzzle, lockedBeamTarget.position)
            ) {
              beamOverrideAim = lockedBeamTarget.position;
            }
          }
        }
      }
      const beamRes = beamCutterSystem.update(
        dt,
        true,
        tmpMuzzle,
        tmpAimOrigin,
        tmpAimDir,
        combatWorldQuery,
        camera.position,
        elapsedSec,
        beamOverrideAim ? { overrideAimPoint: beamOverrideAim } : undefined,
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
          hasCrown: false,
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
        hasLineOfSight: (from, to, ignoreSourceId) =>
          sectorManager.hasLineOfSight(from, to, 0.65, ignoreSourceId),
        moveEntity: (pos, delta, opts, out) => sectorManager.moveEntity(pos, delta, opts, out),
        resolveAiRespawnPose: (pilot) => resolveAiPilotRespawnPose(pilot),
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
                { source: 'ai' },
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
          alive:
            !controller.isReassembling &&
            !controller.isGameOver &&
            !matchModeController.isPilotEliminated(localId),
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
          alive: !matchModeController.isPilotEliminated(h.playerId),
        })),
        ...aiPilotSystem.getMatchPilotInputs(),
      ];

      const matchTick = matchModeController.update(dt, {
        pilots: matchPilots,
        relayGates,
        sovereignCores: sovereignCoreSystem.getCoreSnapshots(),
      });

      if (matchTick.ctfEvents.length > 0) {
        for (const ctfEv of matchTick.ctfEvents) {
          const flagLabel = ctfEv.flagTeam === 'harmonic_pact' ? 'HARMONIC FLAG' : 'IRON FLAG';
          if (ctfEv.kind === 'picked_up') {
            audio.playSyncPulse(ctfEv.actorPilotId === localId ? 'overcharge' : 'handshake');
            hud.notifyWorldEvent(
              ctfEv.actorPilotId === localId
                ? `⚑ YOU SEIZED THE ${flagLabel} · -40% SPD · 30M CAP`
                : `⚑ ${ctfEv.actorName.toUpperCase()} SEIZED THE ${flagLabel}!`,
              '#ffbe2e',
            );
          } else if (ctfEv.kind === 'captured') {
            audio.playSyncPulse('signal_complete');
            const scorer = ctfEv.actorCoalition === 'harmonic_pact' ? 'HARMONIC PACT' : 'IRON CONCORD';
            hud.notifyWorldEvent(
              `⚑ FLAG CAPTURED BY ${ctfEv.actorName.toUpperCase()} · +1 ${scorer}!`,
              ctfEv.actorCoalition === 'harmonic_pact' ? '#2ee6ff' : '#ff6e40',
            );
          } else if (ctfEv.kind === 'dropped') {
            hud.notifyWorldEvent(`⚑ ${flagLabel} DROPPED ON THE FIELD!`, '#ff942e');
          }
        }
      }

      if (matchTick.eliminations.length > 0) {
        for (const elim of matchTick.eliminations) {
          hud.notifyWorldEvent(`✕ ${elim.name.toUpperCase()} ELIMINATED (0 LIVES)!`, '#ff4270');
        }
      }

      if (matchTick.checkpointsCaptured.length > 0) {
        worldMapStore.syncCheckpointOwnership(matchModeController.getCheckpoints());
        for (const cpEv of matchTick.checkpointsCaptured) {
          const def = FACTION_DEFINITIONS[cpEv.newOwnerFactionId];
          const involved = cpEv.capturerPilotIds.includes(localId);
          if (involved || coalitionHudActive) {
            audio.playSyncPulse(involved ? 'signal_complete' : 'handshake');
            hud.notifyWorldEvent(
              `CHECKPOINT CAPTURED BY ${def.displayName.toUpperCase()} · +45 DOMINANCE`,
              def.cssColor,
            );
          }
        }
      }

      if (matchTick.nexusSurgeEvent) {
        const ev = matchTick.nexusSurgeEvent;
        if (ev.kind === 'started') {
          audio.playSyncPulse('overcharge');
          hud.notifyWorldEvent(
            `⚡ NEXUS CONDUIT SURGE #${ev.surgeNumber} ACTIVE AT CENTRAL NEXUS · +120 PTS`,
            '#ffbe2e',
          );
        } else if (ev.kind === 'captured' && ev.winnerFactionId) {
          const def = FACTION_DEFINITIONS[ev.winnerFactionId];
          audio.playSyncPulse('signal_complete');
          hud.notifyWorldEvent(
            `⚡ NEXUS SURGE CLAIMED BY ${def.displayName.toUpperCase()} · +120 DOMINANCE`,
            def.cssColor,
          );
        } else if (ev.kind === 'expired') {
          hud.notifyWorldEvent(`NEXUS CONDUIT SURGE #${ev.surgeNumber} SUBSIDED`, '#94c8e8');
        }
      }

      if (matchModeController.getRules().unlockRule === 'fast_match') {
        const localProgress = matchModeController.getPilotWarProgress(localId);
        const unlockedForms = computeFastMatchUnlockedForms(localProgress);
        if (unlockedForms.length > lastFastMatchUnlockedCount) {
          const newestForm = unlockedForms[unlockedForms.length - 1]!;
          lastFastMatchUnlockedCount = unlockedForms.length;
          triggerFormUnlockCelebration(newestForm, 'FAST-MATCH WAR TIER UNLOCKED');
        }
      }

      if (matchTick.victoryTriggered) {
        const snapNow = matchModeController.exportSnapshot();
        audio.playSyncPulse('signal_complete');
        const localCoalition = getFactionIdentity(pledgedFactionId).coalitionId;
        let placement = 2;
        if (snapNow.rules.combatRule === 'free_for_all') {
          if (snapNow.winnerId === pledgedFactionId || snapNow.winnerId === String(localId)) {
            placement = 1;
          } else {
            const myScore = snapNow.war.factionScores[pledgedFactionId] ?? 0;
            const higher = ALL_FACTION_IDS.filter(
              (fid) => fid !== pledgedFactionId && snapNow.war.factionScores[fid] > myScore,
            ).length;
            placement = higher + 1;
          }
        } else {
          placement = snapNow.winnerId === localCoalition ? 1 : 2;
        }
        const reward = computeMatchQuantaReward(placement, true);
        if (reward.quanta > 0) {
          const matchQuanta = scaleQuantaReward(reward.quanta);
          upgradeStore.addQuanta(matchQuanta, 'normal');
          if (controller.mode === 'rogue') {
            upgradeStore.addQuanta(matchQuanta, 'rogue');
          }
          syncUpgradeModifiers({ silent: true });
          syncUpgradeModal();
          hud.notifyWorldEvent(
            `CAMPAIGN COMPLETE · ${(snapNow.winnerLabel ?? 'DRAW').toUpperCase()} · +${matchQuanta} QUANTA`,
            '#ffbe2e',
          );
        }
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
    const { frontlineBeacon: frameFrontlineBeacon } = resolveActiveMatchObjective(
      frameMatchSnap,
      state,
    );
    matchModeVisuals.update(
      dt,
      elapsedSec,
      frameMatchSnap,
      frameFrontlineBeacon,
      sectorManager.sampleSurface(0, 0).height,
    );

    if (netSession.isInRoom()) {
      const integrityPct =
        controller.maxIntegrity > 0
          ? Math.round((controller.integrity / controller.maxIntegrity) * 100)
          : 100;
      netSession.sendLocalPose(
        {
          formId: controller.activeFormId,
          boosting: state.boosting,
          grounded: state.grounded,
          firingBeam,
          abyssSlingshotActive: Boolean(state.abyssSlingshotActive),
          isGameOver: state.isGameOver || matchModeController.isPilotEliminated(getLocalPilotId()),
          hasCrown: false,
          carryingFlag: controller.isCarryingFlag,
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

    const frameTargets = getAllTargetableEntities();
    boltSystem.update(
      dt,
      combatWorldQuery,
      camera.position,
      (id, out) => targetingSystem.resolveTargetPosition(id, out),
      targetingSystem.mode === 'homing'
        ? (origin, reflectedDir) => targetingSystem.findRicochetTarget(origin, reflectedDir, 120, 32)
        : undefined,
      frameTargets,
    );
    seismicCannonSystem.update(dt, combatWorldQuery, elapsedSec, frameTargets);
    vehicleAbilitySystem.update(dt, {
      world: combatWorldQuery,
      playerPos: state.position,
      playerForward: state.forward,
      playerYaw: state.yaw,
      elapsedSec,
      airburstTargets: frameTargets,
      onDamageArea: (origin, radius, maxDamage, minDamage, knockbackSpeed, shieldPiercing) => {
        const res = applyRadialAreaDamage({
          origin,
          radius,
          weapon: 'bolt',
          bankShot: false,
          includeDestructibles: true,
          knockbackSpeed,
          shieldPiercing: Boolean(shieldPiercing),
          computeDamage: (d) => computeSeismicFalloffDamage(d, radius, maxDamage, minDamage),
        });
        return res.hits;
      },
      onRestorePlayerShield: (amount, resetRegenDelay) => {
        controller.restoreShield(amount, resetRegenDelay);
      },
      onHealNearbyAllies: (origin, radius, amount) =>
        actorSystem.healAlliedActorsInRadius(origin, radius, amount),
      onProjectileImpact: (point, _direction, damage, splashRadius) => {
        const dist = state.position.distanceTo(point);
        const prox = Math.max(0.2, 1 - dist / 140);
        audio.playSfx('bolt_impact', { volume: 0.72 * prox, playbackRate: 0.85 });
        applyRadialAreaDamage({
          origin: point,
          radius: Math.max(2.6, splashRadius),
          weapon: 'bolt',
          bankShot: false,
          includeDestructibles: true,
          knockbackSpeed: splashRadius > 4 ? 14 : 6,
          shieldPiercing: false,
          computeDamage: (d) =>
            computeSeismicFalloffDamage(
              d,
              Math.max(2.6, splashRadius),
              damage,
              Math.round(damage * 0.45),
            ),
        });
      },
    });
    controller.setAbilityModifiers({
      speedMultiplier: vehicleAbilitySystem.getPlayerSpeedMultiplier(),
      damageTakenMultiplier: vehicleAbilitySystem.getPlayerDamageTakenMultiplier(),
    });
    const activeVehSpecForLock = getFactionVehicle(activeVehicleFaction, controller.activeFormId);
    targetingSystem.setLockRangeMultiplier(
      activeVehSpecForLock.lockRangeMultiplier * vehicleAbilitySystem.getLockRangeBonusMultiplier(),
    );

    destruction.update(dt, sectorManager);
    const allowCombatFire =
      activePlay && !controller.isReassembling && !isCombatGraceActive();
    const hasActiveDecoy = vehicleAbilitySystem.getActiveDecoyPosition(tmpDecoyPos);
    const activeBounties = frameMatchSnap.war.wardenBounties;
    let wardenBountyTargets: WardenBountyTarget[] | undefined;
    if (activeBounties && activeBounties.length > 0) {
      wardenBountyTargets = [];
      const localPid = getLocalPilotId();
      for (let i = 0; i < activeBounties.length; i++) {
        const b = activeBounties[i]!;
        if (b.remainingSec <= 0) continue;
        if (b.pilotId === localPid) {
          if (!controller.isReassembling && !controller.isGameOver && !matchModeController.isPilotEliminated(localPid)) {
            wardenBountyTargets.push({
              pilotId: localPid,
              x: state.position.x,
              y: state.position.y,
              z: state.position.z,
              isLocal: true,
            });
          }
        } else {
          const aiP = aiPilotSystem.getPilot(b.pilotId);
          if (aiP && !aiP.derezzed && !aiP.eliminated) {
            wardenBountyTargets.push({
              pilotId: aiP.pilotId,
              x: aiP.x,
              y: aiP.y,
              z: aiP.z,
              isLocal: false,
            });
          } else if (!aiP) {
            const rem = remotePlayerManager.getRemotePlayerState(b.pilotId);
            if (rem && !rem.isGameOver) {
              wardenBountyTargets.push({
                pilotId: rem.playerId,
                x: rem.position.x,
                y: rem.position.y,
                z: rem.position.z,
                isLocal: false,
              });
            }
          }
        }
      }
    }
    actorSystem.update(dt, elapsedSec, state.position, allowCombatFire, {
      playerVelocity: state.velocity,
      decoyPosition: hasActiveDecoy ? tmpDecoyPos : null,
      lockShedActive: vehicleAbilitySystem.isLockShedActive(),
      interceptHostileProjectile:
        vehicleAbilitySystem.isAegisWallActive() || vehicleAbilitySystem.isWardDomeActive()
          ? (prevPos, nextPos) => vehicleAbilitySystem.interceptsHostileProjectile(prevPos, nextPos)
          : undefined,
      wardenBountyTargets,
    });
    const isCompArenaNow = isCompetitiveArenaMode(frameMatchSnap.mode);
    latestSovereignRaidHud = isCompArenaNow
      ? null
      : sovereignCoreSystem.update(
          dt,
          elapsedSec,
          state.position,
          allowCombatFire,
        );

    if (activePlay && !isCompArenaNow) {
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

    const activeSig = isCompArenaNow ? null : factionSignalSystem.activeSignal;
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
      sectorManager,
    );

    latestSyncCandidate =
      activePlay && !isCompArenaNow && !localEliminatedCam
        ? findNearestSyncCandidate(
            state.position,
            actorSystem,
            sectorManager,
            factionSystem,
            factionSignalSystem.activeSignal,
            getAiWingmanCandidates(),
          )
        : null;

    const topBannerActive = isTopBannerSuppressingGuide();
    if (playing && !topBannerActive && !isCompArenaNow && activeHudPreset !== 'minimal') {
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
        bannerActive: topBannerActive,
      });
    } else {
      onboardingGuide.setVisible(false);
    }

    const activeFocusPos = titleFocusPos ?? (localEliminatedCam ? spectatorOrbitOut.focus : state.position);
    const frameAtmo = sectorManager.getBlendedAtmosphere(activeFocusPos.x, activeFocusPos.z);
    dataStreamSystem.update(dt, elapsedSec, activeFocusPos, frameAtmo.auroraColor);
    perimeterBarrier.update(activeFocusPos, elapsedSec);
    if (playing) {
      quantaSystem.update(dt, elapsedSec, state.position, sectorManager);
    }
    const liveMods = upgradeStore.getModifiers(controller.mode);
    const activeWeaponProjectileSpeed =
      controller.activeFormId === 'hover_prism'
        ? Infinity
        : controller.activeFormId === 'siege_monolith'
          ? seismicCannonSystem.speed
          : boltSystem.speed;
    const postHitTargets = getAllTargetableEntities();
    latestTargetingHud = targetingSystem.update(
      camera,
      state.position,
      activeWeaponProjectileSpeed,
      postHitTargets,
      {
        multiLockCount: controller.activeFormId === 'delta_wing' ? liveMods.deltaMaxLocks : 1,
        multiLockConeDeg: 34 * liveMods.deltaLockConeMultiplier,
      },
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

    const worldMapThrottled3d =
      worldMapModal.isOpen &&
      !netSession.isInRoom() &&
      elapsedSec - lastWorldMapBgRenderAt < 0.34;
    if ((window as { __GLOW_SKIP_RENDER__?: boolean }).__GLOW_SKIP_RENDER__ || worldMapThrottled3d) {
      camera.updateMatrixWorld();
    } else {
      pipeline.render(rawDtMs, elapsedSec);
      lastWorldMapBgRenderAt = worldMapModal.isOpen ? elapsedSec : -Infinity;
    }
    updateHudState(state, dt);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
