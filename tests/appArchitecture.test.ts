import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SaveController,
  NORMAL_AUTOSAVE_INTERVAL_SEC,
  ROGUE_AUTOSAVE_INTERVAL_SEC,
  autosaveIntervalForMode,
  defaultRunNameForMode,
  stripAutoSuffix,
} from '../src/app/saveController.ts';
import {
  MOUSE_STEER_PITCH_SENS,
  MOUSE_STEER_YAW_SENS,
  installInputBindings,
} from '../src/app/inputBindings.ts';
import { SaveSlotStore } from '../src/persistence/saveStore.ts';
import type { GameMode, PlayerFormId, PlayerInputState } from '../src/player/types.ts';
import { BaseModal, BaseModalOverlay } from '../src/ui/baseModal.ts';

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

interface MockElement {
  tagName: string;
  className: string;
  dataset: Record<string, string>;
  innerHTML: string;
  attributes: Record<string, string>;
  classes: Set<string>;
  removed: boolean;
  listeners: Map<string, Array<(ev: unknown) => void>>;
  closeButtons: MockElement[];
  classList: {
    add: (cls: string) => void;
    remove: (cls: string) => void;
    contains: (cls: string) => boolean;
  };
  setAttribute: (k: string, v: string) => void;
  appendChild: (child: MockElement) => MockElement;
  addEventListener: (type: string, fn: (ev: unknown) => void) => void;
  removeEventListener: (type: string, fn: (ev: unknown) => void) => void;
  querySelectorAll: (sel: string) => MockElement[];
  remove: () => void;
  dispatch: (type: string, ev?: Record<string, unknown>) => void;
}

function createMockElement(tagName = 'DIV'): MockElement {
  const classes = new Set<string>();
  const listeners = new Map<string, Array<(ev: unknown) => void>>();
  const el: MockElement = {
    tagName,
    className: '',
    dataset: {},
    innerHTML: '',
    attributes: {},
    classes,
    removed: false,
    listeners,
    closeButtons: [],
    classList: {
      add: (cls: string) => {
        classes.add(cls);
      },
      remove: (cls: string) => {
        classes.delete(cls);
      },
      contains: (cls: string) => classes.has(cls),
    },
    setAttribute: (k: string, v: string) => {
      el.attributes[k] = v;
    },
    appendChild: (child: MockElement) => child,
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (ev: unknown) => void) => {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
    querySelectorAll: (sel: string) => (sel === '[data-action="close"]' ? el.closeButtons : []),
    remove: () => {
      el.removed = true;
    },
    dispatch: (type: string, ev: Record<string, unknown> = {}) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({ target: el, preventDefault: () => {}, ...ev });
      }
    },
  };
  return el;
}

class TestModalSubclass extends BaseModal {
  beforeCloseCalls = 0;

  constructor(container: HTMLElement | null, onClose?: () => void) {
    super();
    this.mountModal(container, {
      ref: 'testSubclassModal',
      markup: '<div class="gvec-panel"></div>',
      bindCloseButtons: true,
      onClose,
    });
  }

  protected override onBeforeClose(): void {
    this.beforeCloseCalls++;
  }
}

describe('v0.024 — BaseModal, SaveController & InputBindings architecture', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('BaseModalOverlay handles headless lifecycle, backdrop clicks, close buttons, and ARIA attributes', () => {
    const order: string[] = [];
    const headless = new BaseModalOverlay(null, {
      ref: 'headlessModal',
      markup: '',
      onBeforeClose: () => order.push('before'),
      onClose: () => order.push('close'),
    });

    expect(headless.backdrop).toBeNull();
    expect(headless.isOpen).toBe(false);
    expect(headless.close()).toBe(false);
    expect(order).toEqual([]);

    expect(headless.toggle()).toBe(true);
    expect(headless.isOpen).toBe(true);
    expect(headless.close()).toBe(true);
    expect(headless.isOpen).toBe(false);
    expect(order).toEqual(['before', 'close']);

    // Verify DOM mounting, ARIA dialog semantics, backdrop click, and close-button wiring
    const created: MockElement[] = [];
    const closeBtn = createMockElement('BUTTON');
    Object.defineProperty(globalThis, 'document', {
      value: {
        createElement: (tag: string) => {
          const el = createMockElement(tag.toUpperCase());
          el.closeButtons = [closeBtn];
          created.push(el);
          return el;
        },
        getElementById: () => null,
        head: { appendChild: () => {} },
      },
      configurable: true,
      writable: true,
    });

    const container = createMockElement('DIV');
    const onClose = vi.fn();
    const onUiInteract = vi.fn();
    const mounted = new BaseModalOverlay(container as unknown as HTMLElement, {
      ref: 'demoModal',
      ariaLabel: 'Demo Dialog',
      markup: '<div class="gvec-panel"></div>',
      bindCloseButtons: true,
      interactOnBackdropClick: true,
      onClose,
      onUiInteract,
    });

    const backdrop = created[0]!;
    expect(backdrop.dataset['ref']).toBe('demoModal');
    expect(backdrop.attributes['role']).toBe('dialog');
    expect(backdrop.attributes['aria-modal']).toBe('true');
    expect(backdrop.attributes['aria-label']).toBe('Demo Dialog');

    mounted.open();
    expect(mounted.isOpen).toBe(true);
    expect(backdrop.classList.contains('hidden')).toBe(false);

    // Direct backdrop click closes modal and triggers interact callback
    backdrop.dispatch('click', { target: backdrop });
    expect(mounted.isOpen).toBe(false);
    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(onUiInteract).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Close button closes modal cleanly
    mounted.open();
    closeBtn.dispatch('click', { target: closeBtn });
    expect(mounted.isOpen).toBe(false);
    expect(onUiInteract).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(2);

    mounted.dispose();
    expect(backdrop.removed).toBe(true);
  });

  it('BaseModal subclass inherits open/close/toggle/dispose and runs onBeforeClose hook', () => {
    const onClose = vi.fn();
    const modal = new TestModalSubclass(null, onClose);
    expect(modal.isOpen).toBe(false);
    expect(modal.toggle()).toBe(true);
    expect(modal.isOpen).toBe(true);
    expect(modal.toggle()).toBe(false);
    expect(modal.beforeCloseCalls).toBe(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    modal.dispose();
    expect(modal.isOpen).toBe(false);
  });

  it('SaveController enforces mode/match/multiplayer guards, periodic tick, and Rogue manual-exit preservation', () => {
    expect(stripAutoSuffix('ORIGAMI RUN [auto]')).toBe('ORIGAMI RUN');
    expect(defaultRunNameForMode('normal')).toBe('ORIGAMI RUN');
    expect(defaultRunNameForMode('rogue')).toBe('IRONMAN RUN');
    expect(autosaveIntervalForMode('normal')).toBe(NORMAL_AUTOSAVE_INTERVAL_SEC);
    expect(autosaveIntervalForMode('rogue')).toBe(ROGUE_AUTOSAVE_INTERVAL_SEC);

    const store = new SaveSlotStore(new MemoryStorage());
    let playing = true;
    let mode: GameMode = 'normal';
    let matchMode: 'grid_war' | 'citadel_assault' = 'grid_war';
    let inNetRoom = false;
    const flashAutosavePulse = vi.fn();
    const setSaveSlotsSummary = vi.fn();

    const saveCtrl = new SaveController({
      container: null,
      store,
      isPlaying: () => playing,
      getActiveWorldSeed: () => 54321,
      getController: () =>
        ({
          mode,
          activeFormId: 'cycle' as PlayerFormId,
          integrity: 92,
          isGameOver: false,
          isReassembling: false,
          getState: () => ({ position: { x: 10, y: 2, z: -20 }, yaw: 0.5 }),
          exportTelemetry: () => ({
            elapsedSeconds: 45,
            distanceMeters: 1200,
            topSpeed: 74,
            jumps: 3,
            boltsFired: 12,
            respawns: 0,
            abyssSlingshots: 1,
            elasticBounces: 2,
          }),
        }) as any,
      getEnergyPool: () => ({ energy: 80 }) as any,
      getUpgradeStore: () =>
        ({
          exportModeState: () => ({
            quanta: 140,
            totalQuantaEarned: 200,
            coreTiers: {
              flux_capacitor: 1,
              prism_resonance: 0,
              kinetic_overdrive: 0,
              aegis_lattice: 0,
            },
            overclocks: [],
          }),
        }) as any,
      getFormUnlockStore: () =>
        ({
          exportModeState: () => ({ unlockedForms: ['cycle'], claimedSites: [] }),
          isSiteClaimed: () => false,
          isUnlocked: () => false,
        }) as any,
      getFactionSystem: () =>
        ({
          exportStandingsMap: () => ({
            architects: 10,
            reclaimers: 0,
            weavers: 25,
            archivists: 5,
          }),
        }) as any,
      getSectorManager: () =>
        ({
          getBiomeInfoAt: () => ({ displayName: 'Origami Reach' }),
          getBlueprintVaultsInActiveSectors: () => [],
        }) as any,
      getDeltaLog: () =>
        ({
          listMutatedSectors: () => [],
          grandPlanStage: new Map(),
          graftedAdditions: new Map(),
          isNodeDestroyed: () => false,
        }) as any,
      getWorldMapStore: () =>
        ({
          syncFromSectorManager: () => {},
          exportExploredKeys: () => ['0,0'],
        }) as any,
      getQuantaSystem: () => ({ spawnBlueprintCore: () => {} }) as any,
      getSilencedRelayGateIds: () => new Set<string>(),
      getMatchMode: () => matchMode,
      isInNetRoom: () => inNetRoom,
      getHud: () => ({ flashAutosavePulse, setSaveSlotsSummary, notifyWorldEvent: () => {} }) as any,
      playUiChime: () => {},
      resetInputs: () => {},
      closeOtherModals: () => {},
      onReturnToTitle: () => {},
      onStartNewRun: () => {},
      onApplyLoadedSnapshot: () => {},
    });

    // Guard: refuse autosave during Citadel Assault timed match or multiplayer room
    matchMode = 'citadel_assault';
    expect(saveCtrl.performAutosave('periodic').ok).toBe(false);
    matchMode = 'grid_war';
    inNetRoom = true;
    expect(saveCtrl.performAutosave('periodic').ok).toBe(false);
    inNetRoom = false;

    // Periodic tick triggers Normal autosave after 45s
    saveCtrl.onRunStarted('normal', null);
    saveCtrl.tick(45.1);
    expect(flashAutosavePulse).toHaveBeenCalledWith('AUTOSAVED', 'cyan');
    expect(store.listSlots('normal').length).toBe(1);

    // Rogue Ironman: manual save immediately followed by exit autosave preserves manual save
    mode = 'rogue';
    saveCtrl.onRunStarted('rogue', null);
    const manualRes = saveCtrl.saveCurrentRunManual('IRON RUN ONE');
    expect(manualRes.ok).toBe(true);
    const exitRes = saveCtrl.saveBeforeExit();
    expect(exitRes.ok).toBe(true);
    expect(store.getRogueSaveSummary()?.name).toBe('IRON RUN ONE');
    expect(store.hasRogueAutosave()).toBe(false);

    // After ticking gameplay in Rogue, exit autosave updates the single Rogue slot
    saveCtrl.tick(2.0);
    saveCtrl.saveBeforeExit();
    expect(store.hasRogueAutosave()).toBe(true);
  });

  function createInputBindingsHarness(opts: {
    getActiveFormId?: () => PlayerFormId;
    getGameMode?: () => GameMode;
    now?: () => number;
  } = {}) {
    const windowListeners = new Map<string, Array<(ev: any) => void>>();
    const canvas = createMockElement('CANVAS') as any;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });

    const mockWindow = {
      addEventListener: (type: string, fn: (ev: any) => void) => {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (ev: any) => void) => {
        const list = windowListeners.get(type);
        if (!list) return;
        windowListeners.set(
          type,
          list.filter((f) => f !== fn),
        );
      },
    };
    const emitWindow = (type: string, ev: Record<string, unknown>) => {
      for (const fn of windowListeners.get(type) ?? []) {
        fn({ preventDefault: () => {}, target: null, repeat: false, ...ev });
      }
    };

    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: { pointerLockElement: null },
      configurable: true,
      writable: true,
    });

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
    const onEscapePressed = vi.fn();
    const onMorphForm = vi.fn();
    const onAutoRunChange = vi.fn();
    const onRecompileSafeAnchor = vi.fn();
    const onCameraLookMove = vi.fn();
    const onCameraPitchDelta = vi.fn();
    const onFireWeapon = vi.fn();
    const onWheelZoom = vi.fn();
    const onClearTargetLock = vi.fn();
    const onTriggerVehicleAbility = vi.fn();

    const handle = installInputBindings({
      canvas,
      input,
      isPlaying: () => true,
      isAnyModalOpen: () => false,
      getActiveFormId: opts.getActiveFormId ?? (() => 'delta_wing'),
      getGameMode: opts.getGameMode ?? (() => 'normal'),
      getInvertLookY: () => false,
      unlockAudio: () => {},
      toggleMute: () => {},
      resetAllInputs: () => {},
      clearDebugForcedSpeed: () => {},
      onEscapePressed,
      onOpenSaveLoad: () => {},
      onOpenUpgrades: () => {},
      onOpenMultiplayer: () => {},
      onOpenWorldMap: () => {},
      onOpenFieldGuide: () => {},
      onOpenSignals: () => {},
      onToggleTelemetry: () => {},
      onCycleTabLock: () => {},
      onClearTargetLock,
      onTriggerVehicleAbility,
      onExecuteSync: () => {},
      onToggleOverclockSlot: () => {},
      onToggleCoreBoost: () => {},
      onMorphForm,
      onAutoRunChange,
      onRecompileSafeAnchor,
      onFireWeapon,
      onWheelZoom,
      onPointerNdc: () => {},
      onCameraLookMove,
      onCameraPitchDelta,
      onWindowResize: () => {},
      now: opts.now,
    });

    return {
      canvas,
      input,
      emitWindow,
      handle,
      onEscapePressed,
      onMorphForm,
      onAutoRunChange,
      onRecompileSafeAnchor,
      onCameraLookMove,
      onCameraPitchDelta,
      onFireWeapon,
      onWheelZoom,
      onClearTargetLock,
      onTriggerVehicleAbility,
    };
  }

  it('installInputBindings handles keyboard controls, RMB steering accumulation, and clean disposal', () => {
    const { input, emitWindow, handle, onEscapePressed, onMorphForm, onCameraLookMove } =
      createInputBindingsHarness();

    // Keyboard movement & form morph
    emitWindow('keydown', { code: 'KeyW' });
    expect(input.forward).toBe(true);
    emitWindow('keyup', { code: 'KeyW' });
    expect(input.forward).toBe(false);

    emitWindow('keydown', { code: 'Digit3' });
    expect(onMorphForm).toHaveBeenCalledWith('delta_wing');

    // Editable input suppresses gameplay hotkeys
    emitWindow('keydown', { code: 'Digit2', target: { tagName: 'INPUT' } });
    expect(onMorphForm).toHaveBeenCalledTimes(1);

    // RMB steering accumulates yaw & flyer pitch deltas and drains cleanly
    emitWindow('mousedown', { button: 2 });
    expect(handle.isRmbSteeringHeld()).toBe(true);
    emitWindow('mousemove', { clientX: 640, clientY: 360, movementX: 10, movementY: -5 });
    const deltas = handle.consumePendingSteerDeltas();
    expect(deltas.yawDelta).toBeCloseTo(-10 * MOUSE_STEER_YAW_SENS, 6);
    expect(deltas.pitchDelta).toBeCloseTo(5 * MOUSE_STEER_PITCH_SENS, 6);
    expect(handle.consumePendingSteerDeltas()).toEqual({ yawDelta: 0, pitchDelta: 0 });
    emitWindow('mouseup', { button: 2 });
    expect(handle.isRmbSteeringHeld()).toBe(false);

    // MMB free look forwards to camera look handler
    emitWindow('mousedown', { button: 1 });
    expect(handle.isMiddleDragging()).toBe(true);
    emitWindow('mousemove', { clientX: 640, clientY: 360, movementX: 12, movementY: 4 });
    expect(onCameraLookMove).toHaveBeenCalledWith(12, 4, true);

    // Escape triggers callback
    emitWindow('keydown', { code: 'Escape' });
    expect(onEscapePressed).toHaveBeenCalledTimes(1);

    // Dispose detaches listeners and resets transient state
    handle.dispose();
    expect(handle.isMiddleDragging()).toBe(false);
    expect(handle.isFreeLookActive()).toBe(false);
    emitWindow('keydown', { code: 'Escape' });
    expect(onEscapePressed).toHaveBeenCalledTimes(1);
  });

  it('binds KeyQ to vehicle ability, Shift+Tab & Backquote to clear lock, and routes Hover Prism RMB vertical drag to camera pitch', () => {
    const {
      emitWindow,
      handle,
      onTriggerVehicleAbility,
      onClearTargetLock,
      onCameraPitchDelta,
    } = createInputBindingsHarness({ getActiveFormId: () => 'hover_prism' });

    emitWindow('keydown', { code: 'KeyQ' });
    expect(onTriggerVehicleAbility).toHaveBeenCalledTimes(1);
    expect(onClearTargetLock).not.toHaveBeenCalled();

    emitWindow('keydown', { code: 'Tab', shiftKey: true });
    emitWindow('keydown', { code: 'Backquote' });
    expect(onClearTargetLock).toHaveBeenCalledTimes(2);

    // Hover Prism RMB drag steers yaw horizontally and pitches camera vertically
    emitWindow('mousedown', { button: 2 });
    emitWindow('mousemove', { clientX: 640, clientY: 360, movementX: 8, movementY: -12 });
    expect(onCameraPitchDelta).toHaveBeenCalledWith(-12);
    const deltas = handle.consumePendingSteerDeltas();
    expect(deltas.yawDelta).toBeCloseTo(-8 * MOUSE_STEER_YAW_SENS, 6);
    expect(deltas.pitchDelta).toBe(0);
    emitWindow('mouseup', { button: 2 });
    handle.dispose();
  });

  it('supports Alt+mouse/drag ergonomic free-look and guards wheel zoom for 220ms after MMB press/release', () => {
    let clockMs = 1000;
    const { canvas, emitWindow, handle, onCameraLookMove, onFireWeapon, onWheelZoom } =
      createInputBindingsHarness({ now: () => clockMs });

    // 1. Holding Alt + moving mouse (trackpad hover) orbits camera smoothly
    emitWindow('keydown', { code: 'AltLeft' });
    expect(handle.isFreeLookActive()).toBe(true);
    emitWindow('mousemove', { clientX: 640, clientY: 360, movementX: 15, movementY: -6, altKey: true });
    expect(onCameraLookMove).toHaveBeenLastCalledWith(15, -6, true);

    // 2. Alt + LMB drag does NOT fire weapon, and Alt + RMB drag does NOT steer vehicle
    canvas.dispatch('mousedown', { button: 0, altKey: true });
    expect(onFireWeapon).not.toHaveBeenCalled();
    expect(handle.isMouseFireHeld()).toBe(false);
    emitWindow('mousedown', { button: 2, altKey: true });
    expect(handle.isRmbSteeringHeld()).toBe(false);
    emitWindow('mousemove', { clientX: 645, clientY: 358, movementX: 5, movementY: -2, altKey: true });
    expect(onCameraLookMove).toHaveBeenLastCalledWith(5, -2, true);
    expect(handle.consumePendingSteerDeltas()).toEqual({ yawDelta: 0, pitchDelta: 0 });
    emitWindow('mouseup', { button: 2 });
    emitWindow('mouseup', { button: 0 });
    emitWindow('keyup', { code: 'AltLeft' });
    expect(handle.isFreeLookActive()).toBe(false);

    // 3. Wheel zoom works normally before MMB click
    canvas.dispatch('wheel', { deltaY: -100 });
    expect(onWheelZoom).toHaveBeenCalledTimes(1);

    // 4. MMB press guards wheel zoom while held and for 220ms after press/release
    emitWindow('mousedown', { button: 1 });
    canvas.dispatch('wheel', { deltaY: 120 });
    clockMs += 300; // Still held down -> still guarded!
    canvas.dispatch('wheel', { deltaY: 120 });
    expect(onWheelZoom).toHaveBeenCalledTimes(1);

    // Release MMB -> guarded for full 220ms window
    emitWindow('mouseup', { button: 1 });
    clockMs += 150;
    canvas.dispatch('wheel', { deltaY: 120 });
    expect(onWheelZoom).toHaveBeenCalledTimes(1);

    // After 220ms elapses, wheel zoom resumes cleanly
    clockMs += 80;
    canvas.dispatch('wheel', { deltaY: 120 });
    expect(onWheelZoom).toHaveBeenCalledTimes(2);
    expect(onWheelZoom).toHaveBeenLastCalledWith(120);

    handle.dispose();
  });

  it('toggles Auto-Run cruise on KeyR without triggering Safe Respawn, preserves forward on KeyW release, and cancels on KeyS/ArrowDown or reset', () => {
    const { input, emitWindow, handle, onAutoRunChange, onRecompileSafeAnchor } =
      createInputBindingsHarness();

    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(false);

    // Pressing KeyR engages Auto-Run and sets forward=true without triggering Safe Respawn
    const preventR = vi.fn();
    emitWindow('keydown', { code: 'KeyR', preventDefault: preventR });
    expect(preventR).toHaveBeenCalledTimes(1);
    expect(handle.isAutoRunActive()).toBe(true);
    expect(input.forward).toBe(true);
    expect(onAutoRunChange).toHaveBeenLastCalledWith(true);
    expect(onRecompileSafeAnchor).not.toHaveBeenCalled();

    // Key repeat on KeyR does NOT flip auto-run off
    emitWindow('keydown', { code: 'KeyR', repeat: true });
    expect(handle.isAutoRunActive()).toBe(true);
    expect(input.forward).toBe(true);

    // Holding and releasing KeyW (or ArrowUp) while auto-run is ON keeps input.forward === true
    emitWindow('keydown', { code: 'KeyW' });
    expect(input.forward).toBe(true);
    emitWindow('keyup', { code: 'KeyW' });
    expect(handle.isAutoRunActive()).toBe(true);
    expect(input.forward).toBe(true);

    // Pressing KeyS immediately cancels auto-run and engages brake
    emitWindow('keydown', { code: 'KeyS' });
    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(false);
    expect(input.backward).toBe(true);
    expect(onAutoRunChange).toHaveBeenLastCalledWith(false);
    emitWindow('keyup', { code: 'KeyS' });
    expect(input.backward).toBe(false);

    // Re-enable with KeyR, then ArrowDown also cancels auto-run
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(true);
    expect(input.forward).toBe(true);
    emitWindow('keydown', { code: 'ArrowDown' });
    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(false);
    emitWindow('keyup', { code: 'ArrowDown' });

    // Pressing KeyR a second time toggles auto-run OFF (and respects physically held KeyW)
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(true);
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(false);

    // If KeyW is physically held when toggling KeyR OFF, forward remains true until KeyW is released
    emitWindow('keydown', { code: 'KeyW' });
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(true);
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(true);
    emitWindow('keyup', { code: 'KeyW' });
    expect(input.forward).toBe(false);

    // resetTransientState cancels active auto-run cleanly
    emitWindow('keydown', { code: 'KeyR' });
    expect(handle.isAutoRunActive()).toBe(true);
    handle.resetTransientState();
    expect(handle.isAutoRunActive()).toBe(false);
    expect(input.forward).toBe(false);

    handle.dispose();
  });

  it('triggers Safe Respawn on F11 with preventDefault in Normal and Sandbox modes, and blocks F11 in Rogue mode', () => {
    let mode: GameMode = 'normal';
    const { emitWindow, handle, onRecompileSafeAnchor } = createInputBindingsHarness({
      getGameMode: () => mode,
    });

    const preventNormal = vi.fn();
    emitWindow('keydown', { code: 'F11', preventDefault: preventNormal });
    expect(preventNormal).toHaveBeenCalledTimes(1);
    expect(onRecompileSafeAnchor).toHaveBeenCalledTimes(1);

    mode = 'sandbox';
    const preventSandbox = vi.fn();
    emitWindow('keydown', { code: 'F11', preventDefault: preventSandbox });
    expect(preventSandbox).toHaveBeenCalledTimes(1);
    expect(onRecompileSafeAnchor).toHaveBeenCalledTimes(2);

    // Rogue Ironman forbids manual safe respawn
    mode = 'rogue';
    const preventRogue = vi.fn();
    emitWindow('keydown', { code: 'F11', preventDefault: preventRogue });
    expect(preventRogue).not.toHaveBeenCalled();
    expect(onRecompileSafeAnchor).toHaveBeenCalledTimes(2);

    handle.dispose();
  });
});
