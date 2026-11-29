import * as THREE from 'three';
import {
  ActorSystem,
  QuantaSystem,
  type ActorSystemStats,
} from './actors/index.ts';
import { AudioEngine } from './audio/index.ts';
import {
  DestructionSystem,
  SectorDeltaLog,
  type DamageResult,
  type DestructionStats,
} from './destruction/index.ts';
import {
  FACTION_DEFINITIONS,
  FactionSystem,
  biomeToOwnerFaction,
  type FactionStandingEntry,
} from './factions/index.ts';
import { DataStreamSystem } from './fx/index.ts';
import {
  CameraRig,
  CycleController,
  EnergyBoltSystem,
  EnergyPool,
  FormRegistry,
  TargetingSystem,
  VECTOR_CYCLE_FORM_ID,
  createVectorCycleFormDefinition,
  type CycleMotionState,
  type GameMode,
  type PlayerInputState,
  type SurfaceSample,
  type TargetingHudSnapshot,
  type WorldHit,
  type WorldQuery,
} from './player/index.ts';
import { RendererPipeline } from './render/index.ts';
import {
  BLOOM_PRESET_MULTIPLIER,
  ChangelogModal,
  GlowHud,
  SettingsModal,
  SettingsStore,
  VectorMinimap,
  WorldMapModal,
  WorldMapStore,
  type GlowSettings,
  type TargetingMode,
} from './ui/index.ts';
import { APP_VERSION } from './version.ts';
import {
  HIGHWAY_SPACING,
  SectorManager,
  evaluateEWHighway,
  evaluateNSHighway,
} from './world/index.ts';

const WORLD_SEED = 42019;
const SPAWN_Z = 36;
const MAX_FRAME_DT = 0.05;

export interface GlowDebugStats {
  version: string;
  bootReady: boolean;
  mode: GameMode;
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
  startMode(mode: GameMode): void;
  teleportTo(x: number, z: number, yaw?: number, referenceY?: number): void;
  setZoom(level: number): void;
  setForwardSpeed(speed: number): void;
  fireBolt(): boolean;
  setTelemetryVisible(visible: boolean): void;
  setSettingsOpen(open: boolean): void;
  setChangelogOpen(open: boolean): void;
  setWorldMapOpen(open: boolean): void;
  setTargetingMode(mode: TargetingMode): void;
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
  getMegastructures(): DebugMegastructureSummary[];
  teleportToMegastructureInterior(
    targetSx?: number,
    targetSz?: number,
    upperTier?: boolean,
  ): DebugMegastructureSummary | null;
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

function bootstrap(): void {
  const canvas = document.getElementById('glow-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;

  // 1. Core Three.js scene, camera & WebGL2 HDR bloom pipeline (4 canonical shaders)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    0.2,
    2400,
  );

  const pipeline = new RendererPipeline({ canvas, scene, camera });
  const skyDomeMesh = pipeline.createSkyDomeMesh(1950);
  scene.add(skyDomeMesh);

  // 2. Persistent delta log & streaming multi-biome world (reuses canonical tronVectorSurface + tronCircuitAbyss + tronRibbonEffect)
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    abyssMaterial: pipeline.circuitAbyssMaterial,
    deltaLog,
    seed: WORLD_SEED,
    streamRadius: 2,
    maxBuildsPerFrame: 2,
  });
  pipeline.trackMaterial(sectorManager.moteMaterial);

  // 3. Modular autonomous player form registry + starter Vector Cycle
  const formRegistry = new FormRegistry();
  formRegistry.register(createVectorCycleFormDefinition());
  const cycleForm = formRegistry.get(VECTOR_CYCLE_FORM_ID).createVisual({
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  cycleForm.mount(scene);

  // 4. Spawn precisely on the grounded Origami Reach spline highway facing north (-Z)
  const spawnHw = evaluateNSHighway(SPAWN_Z, 0, WORLD_SEED);
  const spawnPos = new THREE.Vector3(spawnHw.offset, spawnHw.height, SPAWN_Z);
  const spawnYaw = Math.atan2(spawnHw.dOffset, 1);

  // 5. Audio, HUD, EnergyPool, CycleController, CameraRig, DestructionSystem, and EnergyBoltSystem
  const audio = new AudioEngine();
  const energyPool = new EnergyPool();
  const cameraRig = new CameraRig(camera, { initialZoom: 0.76 });

  let playing = false;
  let bootReady = false;
  let debugForcedSpeed: number | null = null;
  let lastDominantBiomeId = '';
  let smoothFps = 60;
  let smoothFrameMs = 16.67;
  let elapsedSec = 0;

  const input: PlayerInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    fire: false,
  };

  const resetInputs = (): void => {
    input.forward = false;
    input.backward = false;
    input.left = false;
    input.right = false;
    input.boost = false;
    input.jump = false;
    input.fire = false;
  };

  const appContainer = document.getElementById('app');
  const settingsStore = new SettingsStore();
  const targetingSystem = new TargetingSystem();
  let latestTargetingHud: TargetingHudSnapshot = {
    mode: settingsStore.get().targetingMode,
    autoLockMode: settingsStore.get().autoLockMode,
    locked: null,
    offscreenThreats: [],
  };

  const playUiChime = (volume = 0.48, playbackRate = 1.14): void => {
    audio.unlock();
    audio.playSfx('ui_chime', { volume, playbackRate });
  };

  const worldMapStore = new WorldMapStore();

  const settingsModal = new SettingsModal(appContainer, settingsStore, {
    onUiInteract: () => playUiChime(0.45, 1.18),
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

  const isAnyModalOpen = (): boolean =>
    settingsModal.isOpen || changelogModal.isOpen || worldMapModal.isOpen;

  const openWorldMap = (): void => {
    playUiChime(0.5, 1.22);
    resetInputs();
    settingsModal.close();
    changelogModal.close();
    const pos = controller.getState().position;
    worldMapStore.syncFromSectorManager(sectorManager);
    worldMapModal.toggle(pos.x, pos.z);
  };

  const minimap = new VectorMinimap(appContainer, {
    onOpenWorldMap: () => openWorldMap(),
  });

  const hud = new GlowHud(appContainer, {
    onSelectMode: (mode) => startMode(mode),
    onRebootRogue: () => startMode('rogue'),
    onSwitchToSandbox: () => startMode('sandbox'),
    onOpenSettings: () => {
      playUiChime(0.5, 1.1);
      resetInputs();
      changelogModal.close();
      worldMapModal.close();
      settingsModal.toggle();
    },
    onOpenChangelog: () => {
      playUiChime(0.5, 1.16);
      resetInputs();
      settingsModal.close();
      worldMapModal.close();
      changelogModal.toggle();
    },
    onOpenWorldMap: () => openWorldMap(),
    onToggleMute: () => {
      audio.toggleMute();
    },
  });
  hud.setBootStatus(false, 'WARMING SECTORS & CANONICAL SHADERS...');

  const applySettings = (s: Readonly<GlowSettings>): void => {
    targetingSystem.setOptions(s.targetingMode, s.autoLockMode);
    audio.setMasterVolume(s.masterVolume);
    audio.setMusicEnabled(s.musicEnabled);
    audio.setEngineHumEnabled(s.engineHumEnabled);
    pipeline.setBloomMultiplier(BLOOM_PRESET_MULTIPLIER[s.bloomPreset]);
    cameraRig.setShakeScale(s.cameraShake);
    cameraRig.setInvertY(s.invertLookY);
    hud.setHintsVisible(s.showHints);
    hud.setTelemetryVisible(s.showTelemetry);
    minimap.setVisible(s.showMinimap);
    minimap.setOrientation(s.minimapOrientation);
  };
  applySettings(settingsStore.get());
  settingsStore.subscribe(applySettings);

  const controller = new CycleController({
    energyPool,
    mode: 'sandbox',
    spawnPosition: spawnPos,
    spawnYaw,
    callbacks: {
      onBoostStart: () => {
        audio.playSfx('boost_surge', { volume: 0.78 });
      },
      onJump: () => {
        audio.playSfx('jump_launch', { volume: 0.76 });
      },
      onDamage: (_amount, _remaining) => {
        hud.triggerDamageFlash();
        cameraRig.addTrauma(0.42);
        audio.playSfx('bolt_impact', { volume: 0.78, playbackRate: 0.82 });
      },
      onDerezz: (event) => {
        if (event.mode === 'sandbox') {
          cycleForm.resetTrail();
          cameraRig.reset();
          hud.triggerRespawnFlash();
          audio.playSfx('ui_chime', { volume: 0.7 });
        } else {
          playing = false;
          resetInputs();
          debugForcedSpeed = null;
          audio.playSfx('bolt_impact', { volume: 0.85, playbackRate: 0.72 });
        }
      },
      onRogueGameOver: (summary) => {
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

  const factionSystem = new FactionSystem({
    onStanceChange: (event) => {
      const def = FACTION_DEFINITIONS[event.factionId];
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
    onCollect: (energyGain) => {
      energyPool.restore(energyGain);
      audio.playSfx('ui_chime', { volume: 0.55, playbackRate: 1.32 });
    },
  });

  let actorSystemRef: ActorSystem | null = null;

  const destruction = new DestructionSystem({
    scene,
    sectorManager,
    surfaceMaterial: pipeline.vectorSurfaceMaterial,
    onStructureDestroy: (event) => {
      quantaSystem.spawnShards(event.point, 2, 3.0, sectorManager);
      if (event.kind === 'relay_gate') {
        actorSystemRef?.notifyGateDestroyed(event.structureId);
        hud.notifyWorldEvent('RELAY GATE SILENCED · LOCAL SPAWNS HALTED', '#2cf6ff');
      }
    },
    onStructureCollapse: (event) => {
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
      playSpatialSfx('shard_shatter', event.point, 0.35 + event.intensity * 0.5, 130, 0.15, 0.92);
    },
  });

  const dataStreamSystem = new DataStreamSystem({
    scene,
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
    seed: WORLD_SEED,
  });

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
      const def = FACTION_DEFINITIONS[event.factionId];
      hud.notifyWorldEvent(
        `${def.displayName.toUpperCase()} BUILT ${event.label}`,
        def.cssColor,
      );
      audio.playSfx('ui_chime', { volume: 0.48, playbackRate: 1.08 });
    },
    onGrandPlanProgress: (event) => {
      const def = FACTION_DEFINITIONS[event.factionId];
      const dist = controller.getState().position.distanceTo(event.position);
      const proximity = Math.max(0.25, 1 - dist / 220);
      audio.playDataChatter(proximity, event.kind === 'stage_expansion' ? 2 : 1);
      hud.notifyWorldEvent(
        `${def.displayName.toUpperCase()} · ${event.label}`,
        def.cssColor,
      );
    },
    onDataStreamEmit: (kind, from, to) => {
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
      const def = FACTION_DEFINITIONS[event.factionId];
      playSpatialSfx('shard_shatter', event.position, 0.85, 140, 0.2, 0.95);
      hud.notifyWorldEvent(
        `${def.shortCode} ${event.role.toUpperCase()} DEREZZED · +3 QUANTA`,
        def.cssColor,
      );
    },
    onGateDispatchStart: (event) => {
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
    onPlayerHit: (damage) => {
      controller.applyDamage(damage);
    },
  });
  actorSystemRef = actorSystem;

  const ACTOR_HIT_PREFIX = 'actor:';
  const combatWorldQuery: WorldQuery = {
    sampleSurface: (x, z, referenceY, maxStepUp) =>
      sectorManager.sampleSurface(x, z, referenceY, maxStepUp),
    sampleCeiling: (x, y, z, radius, maxSearchHeight) =>
      sectorManager.sampleCeiling(x, y, z, radius, maxSearchHeight),
    raycastWalls: (origin, dir, maxDist) => sectorManager.raycastWalls(origin, dir, maxDist),
    resolveHorizontalCollision: (x, y, z, radius) =>
      sectorManager.resolveHorizontalCollision(x, y, z, radius),
    raycast: (origin, direction, maxDistance): WorldHit | null => {
      const worldHit = sectorManager.raycast(origin, direction, maxDistance);
      const maxActorDist = worldHit ? worldHit.distance : maxDistance;
      const actorHit = actorSystem.raycastActors(origin, direction, maxActorDist);
      if (actorHit && (!worldHit || actorHit.distance < worldHit.distance)) {
        return {
          point: actorHit.point,
          normal: actorHit.normal,
          distance: actorHit.distance,
          structureId: `${ACTOR_HIT_PREFIX}${actorHit.actorId}`,
          actorId: actorHit.actorId,
          surfaceClass: 'actor',
        };
      }
      return worldHit;
    },
  };

  const boltSystem = new EnergyBoltSystem({
    energyPool,
    boltDamage: 38,
    onBoltFire: () => {
      controller.recordBoltFired();
      hud.notifyBoltFired();
      audio.playSfx('bolt_fire', { volume: 0.72 });
    },
    onBoltRicochet: (event) => {
      const dist = controller.getState().position.distanceTo(event.point);
      const proximity = Math.max(0.25, 1 - dist / 150);
      audio.playRicochetChime(event.bounceIndex, proximity);
    },
    onBoltImpact: (hit, direction, damage, bounces) => {
      audio.playSfx('bolt_impact', { volume: 0.65 });
      const dist = controller.getState().position.distanceTo(hit.point);
      if (dist < 48) {
        cameraRig.addTrauma((1 - dist / 48) * 0.22);
      }
      if (!hit.structureId) return;

      if (hit.structureId.startsWith(ACTOR_HIT_PREFIX)) {
        const actorId = hit.structureId.slice(ACTOR_HIT_PREFIX.length);
        const actorRes = actorSystem.damageActor(actorId, damage, hit.point, direction);
        if (bounces > 0 && actorRes.handled) {
          hud.notifyWorldEvent(`BANK SHOT +25% · ${damage} DMG (${bounces}X RICOCHET)`, '#7efaff');
        }
        return;
      }

      const found = sectorManager.findDestructibleById(hit.structureId);
      const ownerFaction =
        found?.part.spec.factionId ??
        biomeToOwnerFaction(sectorManager.getBiomeInfoAt(hit.point.x, hit.point.z).id);
      const res = destruction.applyHit(hit.structureId, hit.point, direction, damage);
      if (bounces > 0 && res.handled) {
        hud.notifyWorldEvent(`BANK SHOT +25% · ${damage} DMG (${bounces}X RICOCHET)`, '#7efaff');
      }
      if (res.destroyed) {
        factionSystem.recordStructureDestroyed(ownerFaction);
      }
    },
    onMaterialCreated: (mat) => pipeline.trackMaterial(mat),
  });
  scene.add(boltSystem.group);

  const tmpMuzzle = new THREE.Vector3();
  const tmpAimOrigin = new THREE.Vector3();
  const tmpAimDir = new THREE.Vector3();
  const tmpFallbackAim = new THREE.Vector3();

  const tryFireEnergyBolt = (): boolean => {
    cycleForm.getMuzzleWorldPosition(tmpMuzzle);
    cameraRig.getAimRay(tmpAimOrigin, tmpAimDir);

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
      });
    }

    return boltSystem.tryFire(tmpMuzzle, tmpAimOrigin, tmpAimDir, combatWorldQuery);
  };

  const syncBiomeAndBackdrop = (state: CycleMotionState): void => {
    const pos = state.position;
    pipeline.updateBiomeAtmosphere(sectorManager.getBlendedAtmosphere(pos.x, pos.z));
    skyDomeMesh.position.copy(camera.position);

    const biomeInfo = sectorManager.getBiomeInfoAt(pos.x, pos.z);
    if (biomeInfo.id !== lastDominantBiomeId) {
      lastDominantBiomeId = biomeInfo.id;
      hud.notifyBiome(biomeInfo.displayName);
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
    worldMapStore.syncFromSectorManager(sectorManager);
    const mapPayload = {
      playerX: state.position.x,
      playerZ: state.position.z,
      playerYaw: state.yaw,
      seed: WORLD_SEED,
      elapsedSec,
      store: worldMapStore,
      gateStates: actorSystem.getRelayGateStates(),
      actors: actorSystem.getMapActors(),
      lockedTargetId: targetingSystem.activeTargetId,
    };
    minimap.update(mapPayload);
    if (worldMapModal.isOpen) {
      worldMapModal.render(mapPayload);
    }
  };

  const updateHudState = (state: CycleMotionState): void => {
    const m = sampleEngineMetrics(state);
    hud.update({
      speed: state.speed,
      maxSpeed: state.maxSpeed,
      boosting: state.boosting,
      energy: energyPool.energy,
      maxEnergy: energyPool.maxEnergy,
      energyLockedOut: energyPool.isLockedOut,
      lockoutRemaining: energyPool.lockoutRemaining,
      integrity: state.integrity,
      maxIntegrity: state.maxIntegrity,
      quantaCollected: quantaSystem.collectedCount,
      factionStandings: factionSystem.getAllStandings(),
      targeting: latestTargetingHud,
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
      },
    });
    renderTacticalMaps(state);
  };

  const startMode = (mode: GameMode): void => {
    audio.unlock();
    audio.playSfx('ui_chime', { volume: 0.72 });
    debugForcedSpeed = null;
    resetInputs();
    settingsModal.close();
    changelogModal.close();
    worldMapModal.close();

    sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
    const spawnSurface = sectorManager.sampleSurface(spawnPos.x, spawnPos.z);
    controller.setMode(mode);
    controller.resetRun(spawnPos, spawnYaw);
    controller.teleport(spawnPos, spawnYaw, spawnSurface);
    cycleForm.resetTrail();
    boltSystem.reset();
    dataStreamSystem.reset(false);
    actorSystem.reset(true);
    quantaSystem.reset();
    factionSystem.reset();
    targetingSystem.clearLock();
    cameraRig.reset();

    hud.hideModeSelect();
    hud.hideGameOver();
    playing = true;

    const state = controller.getState();
    cycleForm.update(0, state, elapsedSec);
    cameraRig.update(0, state, sectorManager, cycleForm);
    syncBiomeAndBackdrop(state);
    updateHudState(state);
  };

  // 6. Boot pre-warm sequence: load 5x5 spawn vista & compile all 4 canonical shaders upfront
  sectorManager.warmupAround(spawnPos.x, spawnPos.z, 2);
  const initialSurface = sectorManager.sampleSurface(spawnPos.x, spawnPos.z);
  controller.teleport(spawnPos, spawnYaw, initialSurface);

  const bootState = controller.getState();
  cycleForm.update(0, bootState, 0);
  cameraRig.update(0, bootState, sectorManager, cycleForm);
  syncBiomeAndBackdrop(bootState);

  pipeline.prewarm();
  audio.preload();
  bootReady = true;

  const prewarmStats = pipeline.getCompileStats();
  hud.setBootStatus(
    true,
    `GRID READY · ${pipeline.registry.count} SHADERS PRE-WARMED (${prewarmStats.prewarmTotalMs.toFixed(1)} MS) · ${sectorManager.getActiveSectorCount()} SECTORS`,
  );
  updateHudState(bootState);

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
      case 'KeyF':
        input.fire = pressed;
        return true;
      default:
        return false;
    }
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) {
        resetInputs();
        if (worldMapModal.isOpen) {
          worldMapModal.close();
        } else if (changelogModal.isOpen) {
          changelogModal.close();
        } else {
          settingsModal.toggle();
        }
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
          actorSystem.getTargetableActors(),
        );
        if (picked) {
          audio.playSfx('ui_chime', { volume: 0.45, playbackRate: 1.38 });
        }
      }
      return;
    }
    if (isAnyModalOpen() || e.repeat) return;

    if (e.code === 'KeyQ' && playing) {
      targetingSystem.clearLock();
      return;
    }
    if (e.code === 'KeyU') {
      audio.toggleMute();
      return;
    }
    if (e.code === 'KeyH') {
      settingsStore.update({ showHints: !settingsStore.get().showHints });
      return;
    }
    if (e.code === 'KeyR' && playing && controller.mode === 'sandbox') {
      if (controller.recompileToSafeAnchor()) {
        debugForcedSpeed = null;
        cycleForm.resetTrail();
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
          tryFireEnergyBolt();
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

  let rightDragging = false;

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (isAnyModalOpen()) return;
      e.preventDefault();
      cameraRig.onWheel(e.deltaY);
    },
    { passive: false },
  );

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  canvas.addEventListener('mousedown', (e) => {
    if (!playing || isAnyModalOpen()) return;
    audio.unlock();
    if (e.button === 0) {
      tryFireEnergyBolt();
    } else if (e.button === 2) {
      rightDragging = true;
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) {
      rightDragging = false;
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
    if (pointerLocked || rightDragging) {
      cameraRig.onMouseMove(e.movementX, e.movementY, true);
    }
  });

  window.addEventListener('resize', () => {
    pipeline.resize(window.innerWidth, window.innerHeight);
  });

  // 8. Debug / Visual Verification Hook (window.__GLOW_DEBUG__)
  window.__GLOW_DEBUG__ = {
    startMode: (mode: GameMode) => {
      startMode(mode);
    },
    teleportTo: (x: number, z: number, yaw?: number, referenceY?: number) => {
      debugForcedSpeed = null;
      resetInputs();
      sectorManager.warmupAround(x, z, 2);
      const { pos, surface } = resolveSafeSurfacePose(sectorManager, x, z, WORLD_SEED, referenceY);
      controller.teleport(pos, yaw ?? controller.yaw, surface);
      cycleForm.resetTrail();
      boltSystem.reset();
      cameraRig.reset();

      const state = controller.getState();
      cycleForm.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, cycleForm);
      syncBiomeAndBackdrop(state);
      updateHudState(state);
    },
    setZoom: (level: number) => {
      cameraRig.setZoomImmediate(level);
      const state = controller.getState();
      cameraRig.update(0, state, sectorManager, cycleForm);
      skyDomeMesh.position.copy(camera.position);
      updateHudState(state);
    },
    setForwardSpeed: (speed: number) => {
      debugForcedSpeed = speed > 0 ? speed : null;
      controller.setForwardSpeed(speed);
    },
    fireBolt: () => tryFireEnergyBolt(),
    setTelemetryVisible: (visible: boolean) => {
      settingsStore.update({ showTelemetry: visible });
      updateHudState(controller.getState());
    },
    setSettingsOpen: (open: boolean) => {
      if (open) {
        changelogModal.close();
        worldMapModal.close();
        settingsModal.open();
      } else {
        settingsModal.close();
      }
    },
    setChangelogOpen: (open: boolean) => {
      if (open) {
        settingsModal.close();
        worldMapModal.close();
        changelogModal.open();
      } else {
        changelogModal.close();
      }
    },
    setWorldMapOpen: (open: boolean) => {
      if (open) {
        settingsModal.close();
        changelogModal.close();
        const pos = controller.getState().position;
        worldMapStore.syncFromSectorManager(sectorManager);
        worldMapModal.open(pos.x, pos.z);
        renderTacticalMaps(controller.getState());
      } else {
        worldMapModal.close();
      }
    },
    setTargetingMode: (mode: TargetingMode) => {
      settingsStore.update({ targetingMode: mode });
      updateHudState(controller.getState());
    },
    cycleTargetLock: () => {
      const picked = targetingSystem.cycleTabLock(
        camera,
        controller.getState().position,
        actorSystem.getTargetableActors(),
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
      cameraRig.update(0, state, sectorManager, cycleForm);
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
      cycleForm.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, cycleForm);
      cycleForm.getMuzzleWorldPosition(tmpMuzzle);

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
      cycleForm.resetTrail();
      boltSystem.reset();
      cameraRig.reset();
      cameraRig.setZoomImmediate(0.68);

      const state = controller.getState();
      cycleForm.update(0, state, elapsedSec);
      cameraRig.update(0, state, sectorManager, cycleForm);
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

      // Pick 2 primary Stage-0 structural columns ahead of the player to blast for a dramatic vault cascade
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
      cameraRig.update(0, state, sectorManager, cycleForm);
      updateHudState(state);

      return staged;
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
      return {
        version: APP_VERSION,
        bootReady,
        mode: state.mode,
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
    let state: CycleMotionState;
    if (activePlay) {
      if (debugForcedSpeed !== null) {
        controller.setForwardSpeed(debugForcedSpeed);
      }
      state = controller.update(dt, input, combatWorldQuery);
      if (input.fire) {
        tryFireEnergyBolt();
      }
    } else {
      state = controller.getState();
    }

    sectorManager.update(dt, elapsedSec, state.position);
    cycleForm.update(dt, state, elapsedSec);

    if (playing) {
      cameraRig.update(dt, state, sectorManager, cycleForm);
    } else {
      // Subtle cinematic orbit behind the glowing cycle while the Mode Select overlay is up
      const sway = Math.sin(elapsedSec * 0.24) * 0.16;
      const dist = 7.6;
      const orbitYaw = state.yaw + sway;
      camera.position.set(
        state.position.x + Math.sin(orbitYaw) * dist,
        state.position.y + 3.05 + Math.sin(elapsedSec * 0.35) * 0.18,
        state.position.z + Math.cos(orbitYaw) * dist,
      );
      camera.lookAt(
        state.position.x - Math.sin(state.yaw) * 16,
        state.position.y + 2.2,
        state.position.z - Math.cos(state.yaw) * 16,
      );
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
    destruction.update(dt, sectorManager);
    actorSystem.update(dt, elapsedSec, state.position, activePlay);
    const frameAtmo = sectorManager.getBlendedAtmosphere(state.position.x, state.position.z);
    dataStreamSystem.update(dt, elapsedSec, state.position, frameAtmo.auroraColor);
    quantaSystem.update(dt, elapsedSec, state.position);
    latestTargetingHud = targetingSystem.update(
      camera,
      state.position,
      boltSystem.speed,
      actorSystem.getTargetableActors(),
    );
    syncBiomeAndBackdrop(state);

    audio.updateVehicleHum(
      {
        speed: state.speed,
        maxSpeed: state.maxSpeed,
        boosting: state.boosting,
        grounded: state.grounded,
        active: activePlay,
      },
      dt,
    );

    pipeline.render(rawDtMs, elapsedSec);
    updateHudState(state);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
