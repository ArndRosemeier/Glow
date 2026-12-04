import type { GameMode, PlayerFormId, PlayerInputState } from '../player/index.ts';
import { installGlobalMouseCapture, isEditableTextTarget } from '../ui/index.ts';

export const MOUSE_STEER_YAW_SENS = 0.0042;
export const MOUSE_STEER_PITCH_SENS = 0.0036;
export const MMB_WHEEL_ZOOM_GUARD_MS = 220;
export const TOUCH_COMPAT_MOUSE_GUARD_MS = 800;

const DIGIT_TO_FORM: Readonly<Record<string, PlayerFormId>> = {
  Digit1: 'cycle',
  Digit2: 'hover_prism',
  Digit3: 'delta_wing',
  Digit4: 'siege_monolith',
};

export interface InputBindingsContext {
  canvas: HTMLCanvasElement;
  input: PlayerInputState;
  isPlaying: () => boolean;
  isAnyModalOpen: () => boolean;
  getActiveFormId: () => PlayerFormId;
  getGameMode: () => GameMode;
  getInvertLookY: () => boolean;
  unlockAudio: () => void;
  toggleMute: () => void;
  resetAllInputs: () => void;
  clearDebugForcedSpeed: () => void;
  onEscapePressed: () => void;
  onOpenSaveLoad: () => void;
  onOpenUpgrades: () => void;
  onOpenMultiplayer: () => void;
  onOpenWorldMap: () => void;
  onOpenFieldGuide: () => void;
  onOpenVehicleHangar?: () => void;
  onOpenSignals: () => void;
  onToggleTelemetry: () => void;
  onCycleTabLock: () => void;
  onClearTargetLock: () => void;
  onTabPeekChange?: (held: boolean) => void;
  onTriggerVehicleAbility?: () => void;
  onExecuteSync: () => void;
  onToggleOverclockSlot: (slotIndex: 0 | 1) => void;
  onTriggerOverdrive?: () => void;
  onTriggerFieldRepair?: () => void;
  /** Legacy fallback for KeyV when `onTriggerOverdrive` is not provided. */
  onToggleCoreBoost?: () => void;
  onMorphForm: (formId: PlayerFormId) => void;
  onAutoRunChange?: (active: boolean) => void;
  onRecompileSafeAnchor: () => void;
  onFireWeapon: () => void;
  onWheelZoom: (deltaY: number) => void;
  onPointerNdc: (ndcX: number, ndcY: number) => void;
  onCameraLookMove: (dx: number, dy: number, lockedOrDragging: boolean) => void;
  onCameraPitchDelta: (dy: number) => void;
  onWindowResize: () => void;
  /** Optional monotonic clock in ms (defaults to performance.now / Date.now). */
  now?: () => number;
}

export interface InputBindingHandle {
  isMouseFireHeld(): boolean;
  isMiddleDragging(): boolean;
  isFreeLookActive(): boolean;
  isRmbSteeringHeld(): boolean;
  isAutoRunActive(): boolean;
  setAutoRun(active: boolean): void;
  toggleAutoRun(): boolean;
  isRecentTouchInput(): boolean;
  consumePendingSteerDeltas(): { yawDelta: number; pitchDelta: number };
  resetTransientState(): void;
  dispose(): void;
}

/**
 * Installs Glow's keyboard, mouse, wheel, global right/middle-click capture, and resize listeners,
 * encapsulating RMB steering, MMB + Alt free-look, Auto-Run cruise toggle, touch-compatibility
 * mousemove guarding, and the 220ms MMB wheel-zoom guard behind a disposable handle.
 */
export function installInputBindings(ctx: InputBindingsContext): InputBindingHandle {
  const now =
    ctx.now ??
    (() => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()));

  let mouseFireHeld = false;
  let middleDragging = false;
  let altFreeLookHeld = false;
  let altMouseDragging = false;
  let mmbWheelGuardUntilMs = 0;
  let lastTouchEventMs = -Infinity;
  let rmbSteeringHeld = false;
  let physicalForwardHeld = false;
  let autoRunActive = false;
  let pendingSteerYawDelta = 0;
  let pendingSteerPitchDelta = 0;

  const isRecentTouchInput = (): boolean => now() - lastTouchEventMs < TOUCH_COMPAT_MOUSE_GUARD_MS;

  const syncForwardInput = (): void => {
    ctx.input.forward = physicalForwardHeld || autoRunActive;
  };

  const setAutoRun = (next: boolean): void => {
    if (autoRunActive === next) return;
    autoRunActive = next;
    syncForwardInput();
    ctx.onAutoRunChange?.(autoRunActive);
  };

  const setKeyInput = (code: string, pressed: boolean): boolean => {
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        physicalForwardHeld = pressed;
        syncForwardInput();
        return true;
      case 'KeyS':
      case 'ArrowDown':
        ctx.input.backward = pressed;
        if (pressed && autoRunActive) {
          setAutoRun(false);
        }
        return true;
      case 'KeyA':
      case 'ArrowLeft':
        ctx.input.left = pressed;
        return true;
      case 'KeyD':
      case 'ArrowRight':
        ctx.input.right = pressed;
        return true;
      case 'ShiftLeft':
      case 'ShiftRight':
        ctx.input.boost = pressed;
        return true;
      case 'Space':
        ctx.input.jump = pressed;
        return true;
      case 'KeyC':
      case 'ControlLeft':
      case 'ControlRight':
        ctx.input.descend = pressed;
        return true;
      case 'KeyF':
        ctx.input.fire = pressed;
        return true;
      default:
        return false;
    }
  };

  const resetTransientState = (): void => {
    mouseFireHeld = false;
    middleDragging = false;
    altFreeLookHeld = false;
    altMouseDragging = false;
    mmbWheelGuardUntilMs = 0;
    rmbSteeringHeld = false;
    physicalForwardHeld = false;
    setAutoRun(false);
    pendingSteerYawDelta = 0;
    pendingSteerPitchDelta = 0;
    ctx.onTabPeekChange?.(false);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) {
        ctx.resetAllInputs();
        ctx.onEscapePressed();
      }
      return;
    }
    if (isEditableTextTarget(e.target)) {
      return;
    }
    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      if (!ctx.isAnyModalOpen() && ctx.isPlaying()) {
        e.preventDefault();
        altFreeLookHeld = true;
      }
      return;
    }
    if (e.code === 'KeyK') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenSaveLoad();
      return;
    }
    if (e.code === 'KeyB') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenUpgrades();
      return;
    }
    if (e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenMultiplayer();
      return;
    }
    if (e.code === 'KeyM') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenWorldMap();
      return;
    }
    if (e.code === 'KeyH') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenFieldGuide();
      return;
    }
    if (e.code === 'KeyI') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenVehicleHangar?.();
      return;
    }
    if (e.code === 'KeyJ') {
      e.preventDefault();
      if (!e.repeat) ctx.onOpenSignals();
      return;
    }
    if (e.code === 'F3') {
      e.preventDefault();
      ctx.onToggleTelemetry();
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat && ctx.isPlaying() && !ctx.isAnyModalOpen()) {
        ctx.onTabPeekChange?.(true);
        if (e.shiftKey) {
          ctx.onClearTargetLock();
        } else {
          ctx.onCycleTabLock();
        }
      }
      return;
    }
    if (ctx.isAnyModalOpen() || e.repeat) return;

    const playing = ctx.isPlaying();
    if (e.code === 'KeyE' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      ctx.onExecuteSync();
      return;
    }
    if (e.code === 'KeyZ' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      ctx.onToggleOverclockSlot(0);
      return;
    }
    if (e.code === 'KeyX' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      ctx.onToggleOverclockSlot(1);
      return;
    }
    if (e.code === 'KeyV' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      if (ctx.onTriggerOverdrive) {
        ctx.onTriggerOverdrive();
      } else {
        ctx.onToggleCoreBoost?.();
      }
      return;
    }
    if (e.code === 'KeyG' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      ctx.onTriggerFieldRepair?.();
      return;
    }

    const morphTarget = DIGIT_TO_FORM[e.code];
    if (morphTarget && playing) {
      ctx.unlockAudio();
      ctx.onMorphForm(morphTarget);
      return;
    }

    if (e.code === 'KeyQ' && playing) {
      e.preventDefault();
      ctx.unlockAudio();
      ctx.onTriggerVehicleAbility?.();
      return;
    }
    if (e.code === 'Backquote' && playing) {
      e.preventDefault();
      ctx.onClearTargetLock();
      return;
    }
    if (e.code === 'KeyU') {
      ctx.toggleMute();
      return;
    }
    if (e.code === 'KeyR' && playing) {
      e.preventDefault();
      ctx.clearDebugForcedSpeed();
      ctx.unlockAudio();
      setAutoRun(!autoRunActive);
      return;
    }
    if (e.code === 'F11' && playing && ctx.getGameMode() !== 'rogue') {
      e.preventDefault();
      ctx.onRecompileSafeAnchor();
      return;
    }

    if (setKeyInput(e.code, true)) {
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        e.preventDefault();
      }
      ctx.clearDebugForcedSpeed();
      if (playing) {
        ctx.unlockAudio();
        if (e.code === 'KeyF') {
          ctx.onFireWeapon();
        }
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Tab') {
      ctx.onTabPeekChange?.(false);
      return;
    }
    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      altFreeLookHeld = false;
      altMouseDragging = false;
      return;
    }
    setKeyInput(e.code, false);
  };

  const onBlur = (): void => {
    ctx.resetAllInputs();
  };

  const onCanvasWheel = (e: WheelEvent): void => {
    if (ctx.isAnyModalOpen()) return;
    e.preventDefault();
    if (middleDragging || now() < mmbWheelGuardUntilMs) {
      return;
    }
    ctx.onWheelZoom(e.deltaY);
  };

  const onCanvasMouseDown = (e: MouseEvent): void => {
    if (!ctx.isPlaying() || ctx.isAnyModalOpen()) return;
    if (e.button !== 0) return;
    if (e.altKey || altFreeLookHeld) {
      // Alt + Left drag enters ergonomic free-look instead of firing weapons
      e.preventDefault();
      ctx.unlockAudio();
      altMouseDragging = true;
      return;
    }
    ctx.unlockAudio();
    mouseFireHeld = true;
    ctx.onFireWeapon();
  };

  const onWindowMouseDown = (e: MouseEvent): void => {
    if (!ctx.isPlaying() || ctx.isAnyModalOpen() || isEditableTextTarget(e.target)) return;
    if (e.button === 1) {
      // Middle Mouse Button: pure free camera look / orbit (works across canvas & HUD)
      e.preventDefault();
      ctx.unlockAudio();
      middleDragging = true;
      mmbWheelGuardUntilMs = now() + MMB_WHEEL_ZOOM_GUARD_MS;
    } else if ((e.button === 0 || e.button === 2) && (e.altKey || altFreeLookHeld)) {
      // Alt + Left/Right mouse drag: laptop/trackpad-friendly free camera look
      e.preventDefault();
      ctx.unlockAudio();
      altMouseDragging = true;
    } else if (e.button === 2) {
      // Right Mouse Button: direct vehicle mouse steering (+ flyer vertical pitch / camera pitch)
      e.preventDefault();
      ctx.unlockAudio();
      rmbSteeringHeld = true;
    }
  };

  const onWindowMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      mouseFireHeld = false;
      altMouseDragging = false;
    } else if (e.button === 1) {
      middleDragging = false;
      mmbWheelGuardUntilMs = now() + MMB_WHEEL_ZOOM_GUARD_MS;
    } else if (e.button === 2) {
      rmbSteeringHeld = false;
      altMouseDragging = false;
    }
  };

  const onWindowPointerTouchTrack = (e: Event): void => {
    const ptr = e as { pointerType?: unknown };
    if (ptr.pointerType === 'touch' || ptr.pointerType === 'pen') {
      lastTouchEventMs = now();
    }
  };

  const onWindowTouchTrack = (): void => {
    lastTouchEventMs = now();
  };

  const onWindowMouseMove = (e: MouseEvent): void => {
    if (ctx.isAnyModalOpen()) return;
    if (e.altKey === false) {
      altFreeLookHeld = false;
    }
    const firesTouchEvents = Boolean(
      (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities
        ?.firesTouchEvents,
    );
    const ignoreTouchCompatMouse = firesTouchEvents || isRecentTouchInput();
    if (!ignoreTouchCompatMouse) {
      const rect = ctx.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        ctx.onPointerNdc(ndcX, ndcY);
      }
    }

    const pointerLocked = document.pointerLockElement === ctx.canvas;
    const altFreeLookActive =
      ctx.isPlaying() && (altMouseDragging || altFreeLookHeld || Boolean(e.altKey));
    if (pointerLocked || middleDragging || altFreeLookActive) {
      ctx.onCameraLookMove(e.movementX, e.movementY, true);
    } else if (rmbSteeringHeld && ctx.isPlaying()) {
      ctx.clearDebugForcedSpeed();
      pendingSteerYawDelta -= e.movementX * MOUSE_STEER_YAW_SENS;
      const activeFormId = ctx.getActiveFormId();
      if (activeFormId === 'delta_wing') {
        // Canonical drag-up = positive pitch delta; CycleController.setInvertFlightPitch() applies flight inversion
        pendingSteerPitchDelta += -e.movementY * MOUSE_STEER_PITCH_SENS;
      } else {
        // Cycle, Hover Prism (Space/C handle climb/descend), and Siege Monolith all pitch camera cleanly on RMB vertical drag
        ctx.onCameraPitchDelta(e.movementY);
      }
    }
  };

  const onResize = (): void => {
    ctx.onWindowResize();
  };

  const capturePassiveOpts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  ctx.canvas.addEventListener('wheel', onCanvasWheel, { passive: false });

  // Global capture-phase suppression of browser context menus, middle-click autoscroll, and
  // right/middle-click focus rings across canvas, HUD buttons, and overlays (preserving text inputs).
  const disposeMouseCapture = installGlobalMouseCapture(window);

  window.addEventListener('pointerdown', onWindowPointerTouchTrack, capturePassiveOpts);
  window.addEventListener('pointermove', onWindowPointerTouchTrack, capturePassiveOpts);
  window.addEventListener('touchstart', onWindowTouchTrack, capturePassiveOpts);
  window.addEventListener('touchend', onWindowTouchTrack, capturePassiveOpts);
  ctx.canvas.addEventListener('mousedown', onCanvasMouseDown);
  window.addEventListener('mousedown', onWindowMouseDown);
  window.addEventListener('mouseup', onWindowMouseUp);
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('resize', onResize);

  return {
    isMouseFireHeld: () => mouseFireHeld,
    isMiddleDragging: () => middleDragging,
    isFreeLookActive: () => middleDragging || altFreeLookHeld || altMouseDragging,
    isRmbSteeringHeld: () => rmbSteeringHeld,
    isAutoRunActive: () => autoRunActive,
    setAutoRun: (active: boolean) => {
      if (active) {
        ctx.clearDebugForcedSpeed();
      }
      setAutoRun(Boolean(active));
    },
    toggleAutoRun: () => {
      ctx.clearDebugForcedSpeed();
      setAutoRun(!autoRunActive);
      return autoRunActive;
    },
    isRecentTouchInput,
    consumePendingSteerDeltas: () => {
      const yawDelta = pendingSteerYawDelta;
      const pitchDelta = pendingSteerPitchDelta;
      pendingSteerYawDelta = 0;
      pendingSteerPitchDelta = 0;
      return { yawDelta, pitchDelta };
    },
    resetTransientState,
    dispose: () => {
      resetTransientState();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      ctx.canvas.removeEventListener('wheel', onCanvasWheel);
      disposeMouseCapture();
      window.removeEventListener('pointerdown', onWindowPointerTouchTrack, capturePassiveOpts);
      window.removeEventListener('pointermove', onWindowPointerTouchTrack, capturePassiveOpts);
      window.removeEventListener('touchstart', onWindowTouchTrack, capturePassiveOpts);
      window.removeEventListener('touchend', onWindowTouchTrack, capturePassiveOpts);
      ctx.canvas.removeEventListener('mousedown', onCanvasMouseDown);
      window.removeEventListener('mousedown', onWindowMouseDown);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('resize', onResize);
    },
  };
}
