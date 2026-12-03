import * as THREE from 'three';
import type { QuantaSystem } from '../actors/index.ts';
import type { SectorDeltaLog } from '../destruction/index.ts';
import type { FactionId, FactionSystem } from '../factions/index.ts';
import { serializeDeltaLog, type MatchModeId } from '../net/index.ts';
import {
  SaveSlotStore,
  type GameSaveSnapshot,
  type SaveSlotSummary,
  type SaveSnapshotPayload,
  type SaveWriteResult,
  type SaveableGameMode,
} from '../persistence/saveStore.ts';
import {
  DEFAULT_DIFFICULTY,
  type CycleController,
  type DifficultyId,
  type EnergyPool,
  type FormUnlockStore,
  type GameMode,
  type UpgradeStore,
} from '../player/index.ts';
import { SaveLoadModal, type GlowHud, type SaveLoadModalState, type WorldMapStore } from '../ui/index.ts';
import type { SectorManager, SovereignCoreId } from '../world/index.ts';

export const NORMAL_AUTOSAVE_INTERVAL_SEC = 45;
export const ROGUE_AUTOSAVE_INTERVAL_SEC = 30;

export function stripAutoSuffix(name: string): string {
  return name.replace(/\s*\[auto\]$/i, '').trim();
}

export function defaultRunNameForMode(mode: GameMode): string {
  return mode === 'rogue' ? 'IRONMAN RUN' : 'ORIGAMI RUN';
}

export function autosaveIntervalForMode(mode: GameMode): number {
  return mode === 'rogue' ? ROGUE_AUTOSAVE_INTERVAL_SEC : NORMAL_AUTOSAVE_INTERVAL_SEC;
}

export interface SaveControllerDeps {
  container: HTMLElement | null;
  store?: SaveSlotStore;
  isPlaying: () => boolean;
  getActiveWorldSeed: () => number;
  getDifficulty?: () => DifficultyId;
  getAllegianceFaction?: () => FactionId;
  getController: () => CycleController;
  getEnergyPool: () => EnergyPool;
  getUpgradeStore: () => UpgradeStore;
  getFormUnlockStore: () => FormUnlockStore;
  getFactionSystem: () => FactionSystem;
  getSectorManager: () => SectorManager;
  getDeltaLog: () => SectorDeltaLog;
  getWorldMapStore: () => WorldMapStore;
  getQuantaSystem: () => QuantaSystem;
  getSilencedRelayGateIds: () => ReadonlySet<string>;
  getLiberatedCoreIds?: () => SovereignCoreId[];
  getMatchMode: () => MatchModeId;
  isInNetRoom: () => boolean;
  getHud: () => GlowHud | null;
  playUiChime: (volume?: number, playbackRate?: number) => void;
  resetInputs: () => void;
  closeOtherModals: (keep?: 'saveLoad') => void;
  onReturnToTitle: (opts?: { skipAutosave?: boolean }) => void;
  onStartNewRun: (mode: SaveableGameMode) => void;
  onApplyLoadedSnapshot: (mode: GameMode, snapshot: GameSaveSnapshot) => void;
  syncWorldMapFromSectors?: () => void;
}

export interface DebugSaveStateSnapshot {
  normalSlots: SaveSlotSummary[];
  rogueSlot: SaveSlotSummary | null;
  hasRogueAutosave: boolean;
  activeRunName: string;
  lastAutosaveMs: number | null;
  modalOpen: boolean;
}

/**
 * Coordinates Glow's named Normal save slots, periodic/milestone/exit autosaves,
 * single-slot Rogue Ironman persistence, unclaimed Blueprint Core recovery, HUD save badges,
 * and `SaveLoadModal` lifecycle.
 */
export class SaveController {
  readonly store: SaveSlotStore;
  readonly modal: SaveLoadModal;

  private readonly deps: SaveControllerDeps;
  private readonly recoveredVaultCoreIds = new Set<string>();
  private activeRunName = 'ORIGAMI RUN';
  private autosaveCountdownSec = NORMAL_AUTOSAVE_INTERVAL_SEC;
  private lastAutosaveMs: number | null = null;
  private rogueDirtySinceManualSave = false;

  constructor(deps: SaveControllerDeps) {
    this.deps = deps;
    this.store = deps.store ?? new SaveSlotStore();
    this.modal = new SaveLoadModal(deps.container, {
      onUiInteract: () => deps.playUiChime(0.45, 1.18),
      onSaveManual: (name, overwriteSlotId) => this.saveCurrentRunManual(name, overwriteSlotId),
      onSaveAndReturnToTitle: (name) => {
        const res = this.saveCurrentRunManual(name);
        if (res.ok) {
          this.modal.close();
          deps.onReturnToTitle({ skipAutosave: true });
        }
        return res;
      },
      onLoadSlot: (slotId) => {
        this.loadSlot(slotId);
      },
      onDeleteSlot: (slotId) => {
        this.store.deleteSlot(slotId);
        this.syncSaveBadges();
      },
      onStartNewRun: (mode) => {
        this.modal.close();
        deps.onStartNewRun(mode);
      },
      onClose: () => {
        deps.resetInputs();
      },
    });
  }

  isModalOpen(): boolean {
    return this.modal.isOpen();
  }

  closeModal(): void {
    this.modal.close();
  }

  showModal(initialTab?: SaveableGameMode): void {
    this.modal.open(this.buildModalState(initialTab));
  }

  openModal(initialTab?: SaveableGameMode): void {
    this.deps.playUiChime(0.5, 1.2);
    this.deps.resetInputs();
    if (this.modal.isOpen()) {
      this.modal.close();
      return;
    }
    this.deps.closeOtherModals('saveLoad');
    this.modal.open(this.buildModalState(initialTab));
  }

  buildModalState(initialTab?: SaveableGameMode): SaveLoadModalState {
    const controller = this.deps.getController();
    const inActiveRun = this.deps.isPlaying() && !controller.isGameOver;
    const isSaveableMode = controller.mode === 'normal' || controller.mode === 'rogue';
    return {
      inActiveRun,
      activeMode: controller.mode,
      activeRunName: this.activeRunName,
      canSaveCurrentRun: inActiveRun && controller.integrity > 0 && isSaveableMode,
      lastAutosaveMs: this.lastAutosaveMs,
      nextAutosaveSec: inActiveRun && isSaveableMode ? this.autosaveCountdownSec : null,
      normalSlots: this.store.listSlots('normal'),
      rogueSlot: this.store.getRogueSaveSummary(),
      initialTab,
    };
  }

  syncSaveBadges(): void {
    const normalSlots = this.store.listSlots('normal');
    const rogueSlot = this.store.getRogueSaveSummary();
    const totalCount = normalSlots.length + (rogueSlot ? 1 : 0);
    this.deps.getHud()?.setSaveSlotsSummary(normalSlots[0] ?? null, rogueSlot, totalCount);
    if (this.modal.isOpen()) {
      this.modal.updateState(this.buildModalState());
    }
  }

  buildCurrentSavePayload(): SaveSnapshotPayload {
    const controller = this.deps.getController();
    const sectorManager = this.deps.getSectorManager();
    const worldMapStore = this.deps.getWorldMapStore();
    const formUnlockStore = this.deps.getFormUnlockStore();
    const upgradeStore = this.deps.getUpgradeStore();
    const energyPool = this.deps.getEnergyPool();
    const factionSystem = this.deps.getFactionSystem();
    const deltaLog = this.deps.getDeltaLog();

    if (this.deps.syncWorldMapFromSectors) {
      this.deps.syncWorldMapFromSectors();
    } else {
      worldMapStore.syncFromSectorManager(sectorManager, (siteId) =>
        formUnlockStore.isSiteClaimed(siteId, controller.mode),
      );
    }
    const st = controller.getState();
    const biomeInfo = sectorManager.getBiomeInfoAt(st.position.x, st.position.z);
    const upg = upgradeStore.exportModeState(controller.mode);
    const forms = formUnlockStore.exportModeState(controller.mode);
    const rawStandings = factionSystem.exportStandingsMap();
    return {
      biomeLabel: biomeInfo.displayName,
      difficulty: this.deps.getDifficulty?.() ?? DEFAULT_DIFFICULTY,
      allegianceFaction:
        this.deps.getAllegianceFaction?.() ??
        (typeof factionSystem.getAllegiance === 'function'
          ? factionSystem.getAllegiance()
          : 'weavers'),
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
        unlockedCoreTiers: upg.unlockedCoreTiers,
        unlockedOverclocks: upg.unlockedOverclocks,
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
        worldSeed: this.deps.getActiveWorldSeed(),
        deltaLog: serializeDeltaLog(deltaLog, Array.from(this.deps.getSilencedRelayGateIds())),
        exploredSectors: worldMapStore.exportExploredKeys(),
        liberatedCoreIds: this.deps.getLiberatedCoreIds?.() ?? [],
      },
      telemetry: controller.exportTelemetry(),
    };
  }

  performAutosave(reason: 'periodic' | 'milestone' | 'exit'): SaveWriteResult {
    const controller = this.deps.getController();
    if (!this.deps.isPlaying() || controller.isGameOver || controller.integrity <= 0) {
      return { ok: false, error: 'invalid_input' };
    }
    if (this.deps.getMatchMode() === 'citadel_assault' || this.deps.isInNetRoom()) {
      return { ok: false, error: 'invalid_input' };
    }
    const mode = controller.mode;
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    if (
      mode === 'rogue' &&
      reason === 'exit' &&
      !this.rogueDirtySinceManualSave &&
      this.store.hasRogueSave()
    ) {
      return { ok: true, slot: this.store.getRogueSaveSummary() ?? undefined };
    }

    const res = this.store.saveAutosave(mode, this.buildCurrentSavePayload(), this.activeRunName);
    if (res.ok) {
      this.lastAutosaveMs = res.slot?.savedAtMs ?? Date.now();
      this.autosaveCountdownSec = autosaveIntervalForMode(mode);
      if (reason !== 'exit') {
        this.deps.getHud()?.flashAutosavePulse(
          mode === 'rogue' ? 'IRONMAN AUTOSAVED' : 'AUTOSAVED',
          mode === 'rogue' ? 'amber' : 'cyan',
        );
      }
      this.syncSaveBadges();
    }
    return res;
  }

  triggerMilestoneAutosave(): SaveWriteResult {
    return this.performAutosave('milestone');
  }

  saveBeforeExit(): SaveWriteResult {
    return this.performAutosave('exit');
  }

  tick(dt: number): void {
    const controller = this.deps.getController();
    if (
      !controller.isReassembling &&
      controller.integrity > 0 &&
      (controller.mode === 'normal' || controller.mode === 'rogue')
    ) {
      if (controller.mode === 'rogue') {
        this.rogueDirtySinceManualSave = true;
      }
      this.autosaveCountdownSec -= dt;
      if (this.autosaveCountdownSec <= 0) {
        this.performAutosave('periodic');
      }
    }
  }

  saveCurrentRunManual(rawName: string, overwriteSlotId?: string): SaveWriteResult {
    const controller = this.deps.getController();
    if (!this.deps.isPlaying() || controller.isGameOver || controller.integrity <= 0) {
      return { ok: false, error: 'invalid_input' };
    }
    const mode = controller.mode;
    if (mode !== 'normal' && mode !== 'rogue') {
      return { ok: false, error: 'invalid_input' };
    }
    const res = this.store.saveManual(
      mode,
      rawName,
      this.buildCurrentSavePayload(),
      overwriteSlotId,
    );
    if (res.ok && res.slot) {
      this.activeRunName = stripAutoSuffix(res.slot.name) || defaultRunNameForMode(mode);
      this.autosaveCountdownSec = autosaveIntervalForMode(mode);
      if (mode === 'rogue') {
        this.rogueDirtySinceManualSave = false;
      }
      this.syncSaveBadges();
    }
    return res;
  }

  loadSlot(slotId: string): boolean {
    const summary = this.store.getSlotSummary(slotId);
    if (!summary) return false;
    const controller = this.deps.getController();
    if (this.deps.isPlaying() && controller.mode === 'rogue' && summary.mode !== 'rogue') {
      this.performAutosave('exit');
    }
    const snapshot = this.store.loadSlot(slotId);
    if (!snapshot) return false;
    this.deps.onApplyLoadedSnapshot(snapshot.mode, snapshot);
    const hud = this.deps.getHud();
    if (snapshot.mode === 'rogue') {
      hud?.notifyWorldEvent(
        `IRONMAN RESUMED · "${snapshot.name}" · SAVE CONSUMED ON LOAD`,
        '#ffbe2e',
      );
    } else {
      hud?.notifyWorldEvent(`ARCHIVE LOADED · "${snapshot.name}"`, '#2cf6ff');
    }
    return true;
  }

  getLatestNormalSlot(): SaveSlotSummary | null {
    return this.store.getLatestSlot('normal');
  }

  getRogueSaveSummary(): SaveSlotSummary | null {
    return this.store.getRogueSaveSummary();
  }

  wipeRogueSave(syncUi = false): void {
    this.store.wipeRogueSave();
    this.rogueDirtySinceManualSave = false;
    if (syncUi) {
      this.syncSaveBadges();
    }
  }

  clearAllSaves(): void {
    this.store.clearAll();
    this.rogueDirtySinceManualSave = false;
    this.lastAutosaveMs = null;
    this.syncSaveBadges();
  }

  markVaultCoreSpawned(vaultId: string): void {
    this.recoveredVaultCoreIds.add(vaultId);
  }

  resetVaultCoreRecovery(): void {
    this.recoveredVaultCoreIds.clear();
  }

  recoverUnclaimedBlueprintCores(activeMode: GameMode): void {
    if (activeMode !== 'normal' && activeMode !== 'rogue') return;
    const sectorManager = this.deps.getSectorManager();
    const deltaLog = this.deps.getDeltaLog();
    const formUnlockStore = this.deps.getFormUnlockStore();
    const quantaSystem = this.deps.getQuantaSystem();

    for (const vault of sectorManager.getBlueprintVaultsInActiveSectors()) {
      if (vault.live || this.recoveredVaultCoreIds.has(vault.vaultId)) continue;
      if (!deltaLog.isNodeDestroyed(vault.sx, vault.sz, vault.vaultId)) continue;
      if (formUnlockStore.isUnlocked(vault.formId, activeMode)) continue;
      if (formUnlockStore.isSiteClaimed(vault.vaultId, activeMode)) continue;
      this.recoveredVaultCoreIds.add(vault.vaultId);
      quantaSystem.spawnBlueprintCore(
        new THREE.Vector3(vault.position[0], vault.position[1] + 2.0, vault.position[2]),
        vault.formId,
        vault.vaultId,
        sectorManager,
      );
    }
  }

  onRunStarted(mode: GameMode, snapshot: GameSaveSnapshot | null): void {
    this.activeRunName = snapshot
      ? stripAutoSuffix(snapshot.name) || defaultRunNameForMode(mode)
      : defaultRunNameForMode(mode);
    this.autosaveCountdownSec = autosaveIntervalForMode(mode);
    this.rogueDirtySinceManualSave = false;
  }

  installExitListeners(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return () => {};
    }
    const onPageHide = () => {
      this.saveBeforeExit();
    };
    const onBeforeUnload = () => {
      this.saveBeforeExit();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.saveBeforeExit();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }

  getDebugSaveState(): DebugSaveStateSnapshot {
    return {
      normalSlots: this.store.listSlots('normal'),
      rogueSlot: this.store.getRogueSaveSummary(),
      hasRogueAutosave: this.store.hasRogueAutosave(),
      activeRunName: this.activeRunName,
      lastAutosaveMs: this.lastAutosaveMs,
      modalOpen: this.modal.isOpen(),
    };
  }
}
