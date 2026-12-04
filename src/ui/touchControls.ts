import { clampScalar, type PlayerFormId } from '../player/types.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  detachElement,
  injectStyleOnce,
  resolveUiMountTarget,
} from './designTokens.ts';

export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface TouchAbilityContext {
  readonly shortLabel: string;
  readonly ready: boolean;
  readonly active: boolean;
  readonly cooldownRemainingSec: number;
  readonly cooldownTotalSec: number;
  readonly activeRemainingSec: number;
  readonly accentHex?: string;
}

export interface TouchInputSnapshot {
  forward: boolean;
  backward: boolean;
  turnLeft: boolean;
  turnRight: boolean;
  /** Continuous normalized stick X in [-1..1] (-1 = left, +1 = right). */
  stickX: number;
  /** Continuous normalized stick Y in [-1..1] (-1 = forward/up, +1 = backward/down). */
  stickY: number;
  boost: boolean;
  jump: boolean;
  descend: boolean;
  fire: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  /** True while a single touch finger is actively dragging the look/steer viewport zone. */
  lookDragging: boolean;
  pinchZoomDelta: number;
}

export interface TouchControlsCallbacks {
  onSync?: () => void;
  onCycleLock?: () => void;
  onClearLock?: () => void;
  onTriggerAbility?: () => void;
  onToggleAutoRun?: () => void;
  onCancelAutoRun?: () => void;
  onToggleMap?: () => void;
  onSelectForm?: (formId: PlayerFormId) => void;
}

export interface TouchControlsContext {
  activeFormId: PlayerFormId;
  modalOpen: boolean;
  syncAvailable: boolean;
  syncLabel?: string;
  autoRunActive?: boolean;
  ability?: TouchAbilityContext | null;
}

export interface StickInputMapping {
  forward: boolean;
  backward: boolean;
  turnLeft: boolean;
  turnRight: boolean;
  normX: number;
  normY: number;
}

type HoldActionKey = 'fire' | 'boost' | 'jump' | 'descend';

interface TrackedPointer {
  x: number;
  y: number;
}

export const DEFAULT_STICK_DEADZONE = 0.18;
export const DEFAULT_PINCH_ZOOM_SENSITIVITY = 4.0;
export const MAX_PINCH_ZOOM_DELTA = 240;
export const LOCK_LONG_PRESS_MS = 450;

const TOUCH_CONTROLS_STYLE_ID = 'glow-vector-touch-controls-styles';
const TOUCH_ACTIVE_BODY_CLASS = 'glow-touch-active';
const STICK_RADIUS_PX = 46;

/**
 * Safely detects whether the current host environment supports coarse/touch input.
 * Safe to call in headless Node (returns `false` when `navigator`/`window` are absent).
 */
export function detectTouchCapable(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number') {
    if (navigator.maxTouchPoints > 0) {
      return true;
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(pointer: coarse)').matches) {
        return true;
      }
    } catch {
      // Ignore matchMedia failures in minimal browser/test environments.
    }
  }
  return false;
}

/**
 * Resolves whether touch controls should be active given the user's mode preference
 * (`'auto' | 'on' | 'off'`) and whether the current device is touch-capable.
 */
export function resolveTouchControlsActive(
  mode: TouchControlsMode,
  isTouchDevice: boolean,
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return Boolean(isTouchDevice);
}

/**
 * Maps a raw virtual thumbstick offset `(dx, dy)` in CSS pixels relative to stick center
 * into normalized clamped coordinates `[-1, 1]` and digital directional inputs with radial deadzone.
 *
 * Upward drag (`dy < 0`) maps to `forward: true`; leftward drag (`dx < 0`) maps to `turnLeft: true`.
 */
export function mapStickVectorToInput(
  dx: number,
  dy: number,
  radius: number,
  deadzone: number = DEFAULT_STICK_DEADZONE,
): StickInputMapping {
  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(dy) ||
    !Number.isFinite(radius) ||
    radius <= 0
  ) {
    return {
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      normX: 0,
      normY: 0,
    };
  }

  const effectiveDeadzone = Number.isFinite(deadzone)
    ? clampScalar(deadzone, 0, 0.95)
    : DEFAULT_STICK_DEADZONE;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0) {
    return {
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      normX: 0,
      normY: 0,
    };
  }

  const clampedDist = Math.min(dist, radius);
  const normMag = clampedDist / radius;
  if (normMag < effectiveDeadzone) {
    return {
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      normX: 0,
      normY: 0,
    };
  }

  const scale = clampedDist / (dist * radius);
  const normX = dx * scale;
  const normY = dy * scale;
  const axisThreshold = Math.max(1e-6, effectiveDeadzone * Math.SQRT1_2);

  return {
    forward: normY <= -axisThreshold,
    backward: normY >= axisThreshold,
    turnLeft: normX <= -axisThreshold,
    turnRight: normX >= axisThreshold,
    normX: normX === 0 ? 0 : normX,
    normY: normY === 0 ? 0 : normY,
  };
}

/**
 * Converts a two-finger pinch distance change (`prevDist -> nextDist`) into a smooth
 * wheel-equivalent zoom delta for `CameraRig.onWheel(deltaY)`.
 *
 * Pinching out (spreading fingers, `nextDist > prevDist`) zooms IN toward 1st-person (negative delta).
 * Pinching in (bringing fingers together, `nextDist < prevDist`) zooms OUT toward 3rd-person (positive delta).
 */
export function computePinchZoomDelta(
  prevDist: number,
  nextDist: number,
  sensitivity: number = DEFAULT_PINCH_ZOOM_SENSITIVITY,
): number {
  if (
    !Number.isFinite(prevDist) ||
    !Number.isFinite(nextDist) ||
    !Number.isFinite(sensitivity) ||
    prevDist <= 0 ||
    nextDist <= 0 ||
    sensitivity <= 0
  ) {
    return 0;
  }

  const deltaDist = nextDist - prevDist;
  if (deltaDist === 0) return 0;

  const raw = -deltaDist * sensitivity;
  const clamped = clampScalar(raw, -MAX_PINCH_ZOOM_DELTA, MAX_PINCH_ZOOM_DELTA);
  return clamped === 0 ? 0 : clamped;
}

/** Returns the form-adaptive label for the vertical UP / JUMP touch pad. */
export function getTouchVerticalLabel(formId: PlayerFormId): 'JUMP' | 'ASCEND' | 'CLIMB' {
  if (formId === 'hover_prism') return 'ASCEND';
  if (formId === 'delta_wing') return 'CLIMB';
  return 'JUMP';
}

/** Returns whether the DOWN / DESCEND pad should be shown for the active form. */
export function isTouchDescendVisible(formId: PlayerFormId): boolean {
  return formId === 'hover_prism' || formId === 'delta_wing';
}

/**
 * Applies touch gesture locking to the WebGL viewport canvas (preventing accidental tablet
 * page scrolling, rubber-banding, text selection, callout menus, and Safari pinch-zoom).
 * Returns a cleanup callback that restores previous inline styles and detaches listeners.
 */
export function applyCanvasTouchLock(canvas: HTMLElement | null): () => void {
  if (!canvas) {
    return () => {};
  }

  const style = canvas.style as CSSStyleDeclaration & {
    webkitUserSelect?: string;
    webkitTouchCallout?: string;
  };
  const prevTouchAction = style.touchAction;
  const prevUserSelect = style.userSelect;
  const prevWebkitUserSelect = style.webkitUserSelect ?? '';
  const prevWebkitTouchCallout = style.webkitTouchCallout ?? '';

  style.touchAction = 'none';
  style.userSelect = 'none';
  style.webkitUserSelect = 'none';
  style.webkitTouchCallout = 'none';

  const preventGesture = (event: Event): void => {
    event.preventDefault();
  };

  canvas.addEventListener('gesturestart', preventGesture, { passive: false });
  canvas.addEventListener('gesturechange', preventGesture, { passive: false });
  canvas.addEventListener('gestureend', preventGesture, { passive: false });
  canvas.addEventListener('contextmenu', preventGesture);

  return () => {
    style.touchAction = prevTouchAction;
    style.userSelect = prevUserSelect;
    style.webkitUserSelect = prevWebkitUserSelect;
    style.webkitTouchCallout = prevWebkitTouchCallout;
    canvas.removeEventListener('gesturestart', preventGesture);
    canvas.removeEventListener('gesturechange', preventGesture);
    canvas.removeEventListener('gestureend', preventGesture);
    canvas.removeEventListener('contextmenu', preventGesture);
  };
}

const TOUCH_CONTROLS_CSS = /* css */ `
.glow-touch-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.glow-touch-root.hidden {
  display: none;
  pointer-events: none;
}

/* Full-viewport look/pinch marker stays pointer-events: none so hybrid mouse/wheel events
   pass unobstructed to #glow-canvas while touch/pen pointers are tracked on #glow-canvas. */
.glow-touch-look-zone {
  position: fixed;
  inset: 0;
  z-index: 18;
  pointer-events: none;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  background: transparent;
}

/* Dedicated AUTO (Auto-Run Cruise) Toggle Pad above Left Thumbstick */
.glow-touch-pad.glow-touch-auto-pad {
  position: fixed;
  left: calc(18px + env(safe-area-inset-left, 0px));
  bottom: calc(166px + env(safe-area-inset-bottom, 0px));
  width: 88px;
  height: 44px;
  z-index: 24;
  flex-direction: row;
  gap: 5px;
  font-size: 9.5px;
  border-color: rgba(44, 246, 255, 0.36);
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.8));
}

.glow-touch-pad.glow-touch-auto-pad.active {
  border-color: var(--gvec-cyan, #2cf6ff);
  background:
    linear-gradient(180deg, rgba(44, 246, 255, 0.34), rgba(8, 28, 46, 0.92) 72%),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.9));
  color: #ffffff;
  text-shadow: 0 0 10px rgba(44, 246, 255, 0.85);
  box-shadow:
    inset 0 0 14px rgba(44, 246, 255, 0.34),
    0 0 20px rgba(44, 246, 255, 0.45);
}

.glow-touch-auto-dot {
  width: 7px;
  height: 7px;
  transform: rotate(45deg);
  border: 1px solid rgba(148, 200, 232, 0.65);
  background: transparent;
  flex-shrink: 0;
  pointer-events: none;
}

.glow-touch-auto-pad.active .glow-touch-auto-dot {
  border-color: #ffffff;
  background: var(--gvec-cyan, #2cf6ff);
  box-shadow: 0 0 8px var(--gvec-cyan, #2cf6ff);
}

/* Left Virtual Thumbstick: 136x136 chamfered octagonal obsidian-glass reticle base */
.glow-touch-stick-zone {
  position: fixed;
  left: calc(18px + env(safe-area-inset-left, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  width: 136px;
  height: 136px;
  z-index: 24;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(circle at center, rgba(44, 246, 255, 0.08) 0%, rgba(4, 10, 22, 0.62) 64%, rgba(3, 7, 15, 0.84) 100%);
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  clip-path: polygon(
    26% 0%, 74% 0%,
    100% 26%, 100% 74%,
    74% 100%, 26% 100%,
    0% 74%, 0% 26%
  );
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 18px rgba(44, 246, 255, 0.12),
    0 10px 28px rgba(0, 0, 0, 0.56);
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.glow-touch-stick-zone.active {
  border-color: var(--gvec-border-strong, rgba(44, 246, 255, 0.72));
  box-shadow:
    inset 0 0 24px rgba(44, 246, 255, 0.24),
    0 0 24px rgba(44, 246, 255, 0.22),
    0 10px 28px rgba(0, 0, 0, 0.6);
}

.glow-touch-stick-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.glow-touch-stick-ring {
  fill: none;
  stroke: rgba(44, 246, 255, 0.34);
  stroke-width: 1.25;
}

.glow-touch-stick-ring-inner {
  fill: none;
  stroke: rgba(44, 246, 255, 0.22);
  stroke-width: 1;
  stroke-dasharray: 4 5;
}

.glow-touch-stick-cross {
  stroke: rgba(44, 246, 255, 0.2);
  stroke-width: 1;
}

.glow-touch-stick-chevron {
  fill: none;
  stroke: rgba(186, 222, 245, 0.38);
  stroke-width: 1.6;
  stroke-linecap: square;
  transition: stroke 0.08s ease;
}

.glow-touch-stick-zone[data-dir-up="1"] .glow-touch-chev-up,
.glow-touch-stick-zone[data-dir-down="1"] .glow-touch-chev-down,
.glow-touch-stick-zone[data-dir-left="1"] .glow-touch-chev-left,
.glow-touch-stick-zone[data-dir-right="1"] .glow-touch-chev-right {
  stroke: var(--gvec-cyan, #2cf6ff);
  filter: drop-shadow(0 0 5px rgba(44, 246, 255, 0.9));
}

.glow-touch-stick-puck {
  position: relative;
  width: 48px;
  height: 48px;
  pointer-events: none;
  background:
    radial-gradient(circle at center, rgba(44, 246, 255, 0.34) 0%, rgba(8, 22, 38, 0.9) 62%);
  border: 1.5px solid var(--gvec-cyan, #2cf6ff);
  clip-path: polygon(
    28% 0%, 72% 0%,
    100% 28%, 100% 72%,
    72% 100%, 28% 100%,
    0% 72%, 0% 28%
  );
  box-shadow:
    inset 0 0 10px rgba(44, 246, 255, 0.36),
    0 0 16px rgba(44, 246, 255, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  will-change: transform;
}

.glow-touch-stick-puck::after {
  content: '';
  width: 8px;
  height: 8px;
  transform: rotate(45deg);
  background: var(--gvec-cyan, #2cf6ff);
  box-shadow: 0 0 10px var(--gvec-cyan, #2cf6ff);
}

.glow-touch-stick-zone.active .glow-touch-stick-puck {
  border-color: #ffffff;
  background:
    radial-gradient(circle at center, rgba(44, 246, 255, 0.54) 0%, rgba(12, 34, 56, 0.94) 68%);
  box-shadow:
    inset 0 0 14px rgba(44, 246, 255, 0.55),
    0 0 22px rgba(44, 246, 255, 0.65);
}

/* Right Ergonomic Tactile Action Cluster (left of & above bottom-right Minimap) */
.glow-touch-primary-stack {
  position: fixed;
  right: calc(176px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  z-index: 24;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: 88px;
  pointer-events: none;
  touch-action: none;
}

.glow-touch-upper-stack {
  position: fixed;
  right: calc(14px + env(safe-area-inset-right, 0px));
  bottom: calc(188px + env(safe-area-inset-bottom, 0px));
  z-index: 24;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: 152px;
  pointer-events: none;
  touch-action: none;
}

.glow-touch-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  pointer-events: none;
}

.glow-touch-row.single-col {
  grid-template-columns: 1fr;
}

.glow-touch-pad {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 44px;
  padding: 6px 6px;
  margin: 0;
  background:
    linear-gradient(180deg, rgba(44, 246, 255, 0.12), rgba(5, 11, 22, 0.84) 62%),
    var(--gvec-bg-panel, rgba(5, 11, 22, 0.84));
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 8px 22px rgba(0, 0, 0, 0.52);
  color: var(--gvec-text, #e6f6ff);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  overflow: hidden;
  transition:
    transform 0.07s ease,
    border-color 0.12s ease,
    background 0.12s ease,
    box-shadow 0.12s ease,
    opacity 0.14s ease;
}

.glow-touch-pad.hidden {
  display: none;
}

.glow-touch-pad-icon {
  width: 16px;
  height: 16px;
  pointer-events: none;
  opacity: 0.92;
  position: relative;
  z-index: 1;
}

.glow-touch-pad-label {
  pointer-events: none;
  line-height: 1.08;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
  position: relative;
  z-index: 1;
}

.glow-touch-pad-sub {
  pointer-events: none;
  font-size: 8px;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.72));
  position: relative;
  z-index: 1;
}

/* Primary FIRE pad */
.glow-touch-pad-fire {
  height: 74px;
  clip-path: var(--gvec-chamfer-md);
  background:
    linear-gradient(180deg, rgba(255, 159, 46, 0.24), rgba(14, 10, 22, 0.88) 66%),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border-color: rgba(255, 159, 46, 0.68);
  color: #fff4df;
  font-size: 11.5px;
  box-shadow:
    inset 0 0 14px rgba(255, 159, 46, 0.14),
    0 8px 24px rgba(0, 0, 0, 0.56),
    0 0 18px rgba(255, 159, 46, 0.18);
}

.glow-touch-pad-fire .glow-touch-pad-icon {
  width: 20px;
  height: 20px;
  color: var(--gvec-amber, #ff9f2e);
}

.glow-touch-pad-fire.pressed {
  transform: scale(0.95);
  border-color: #ffe08a;
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.44), rgba(255, 114, 38, 0.24));
  box-shadow:
    inset 0 0 18px rgba(255, 220, 120, 0.45),
    0 0 26px rgba(255, 159, 46, 0.65);
}

/* Dedicated [Q] Signature ABILITY pad */
.glow-touch-pad-ability {
  --ability-accent: #2cf6ff;
  height: 54px;
  padding: 5px 6px;
  border-color: color-mix(in srgb, var(--ability-accent) 72%, rgba(255, 255, 255, 0.18));
  background:
    linear-gradient(180deg, color-mix(in srgb, var(--ability-accent) 22%, rgba(4, 12, 24, 0.88)), rgba(4, 10, 22, 0.9) 70%),
    var(--gvec-bg-panel, rgba(5, 11, 22, 0.88));
  color: #f0fdff;
  font-size: 9px;
  box-shadow:
    inset 0 0 12px color-mix(in srgb, var(--ability-accent) 18%, transparent),
    0 8px 22px rgba(0, 0, 0, 0.52),
    0 0 14px color-mix(in srgb, var(--ability-accent) 22%, transparent);
}

.glow-touch-ability-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  background: linear-gradient(180deg, color-mix(in srgb, var(--ability-accent) 28%, transparent), color-mix(in srgb, var(--ability-accent) 12%, transparent));
  pointer-events: none;
  z-index: 0;
  transition: height 0.12s linear;
}

.glow-touch-pad-ability.is-ready .glow-touch-pad-sub {
  color: #24ff9e;
  font-weight: 700;
}

.glow-touch-pad-ability.is-active {
  border-color: #ffffff;
  box-shadow:
    inset 0 0 16px color-mix(in srgb, var(--ability-accent) 44%, transparent),
    0 0 22px color-mix(in srgb, var(--ability-accent) 72%, transparent);
}

.glow-touch-pad-ability.is-active .glow-touch-pad-sub {
  color: #ffffff;
  font-weight: 700;
}

.glow-touch-pad-ability.is-cooldown {
  opacity: 0.72;
  border-color: rgba(148, 200, 232, 0.32);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.44);
}

.glow-touch-pad-ability.is-cooldown .glow-touch-pad-sub {
  color: #ffbe2e;
  font-weight: 700;
}

.glow-touch-pad-ability.pressed {
  transform: scale(0.95);
  border-color: #ffffff;
}

/* BOOST pad */
.glow-touch-pad-boost {
  height: 48px;
  background:
    linear-gradient(180deg, rgba(36, 255, 158, 0.16), rgba(5, 16, 24, 0.86) 66%),
    var(--gvec-bg-panel, rgba(5, 11, 22, 0.84));
  border-color: rgba(36, 255, 158, 0.52);
  color: #d8ffef;
}

.glow-touch-pad-boost .glow-touch-pad-icon {
  color: #24ff9e;
}

.glow-touch-pad-boost.pressed {
  transform: scale(0.95);
  border-color: #7effc6;
  background: linear-gradient(180deg, rgba(36, 255, 158, 0.36), rgba(44, 246, 255, 0.18));
  box-shadow:
    inset 0 0 14px rgba(36, 255, 158, 0.36),
    0 0 22px rgba(36, 255, 158, 0.52);
}

/* Vertical UP/JUMP & DOWN pads */
.glow-touch-pad-vertical {
  height: 48px;
  border-color: rgba(44, 246, 255, 0.46);
}

.glow-touch-pad-vertical .glow-touch-pad-icon {
  color: var(--gvec-cyan, #2cf6ff);
}

.glow-touch-pad-vertical.pressed,
.glow-touch-pad-lock.pressed,
.glow-touch-auto-pad.pressed {
  transform: scale(0.95);
  border-color: #ffffff;
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.34), rgba(44, 246, 255, 0.14));
  box-shadow:
    inset 0 0 14px rgba(44, 246, 255, 0.4),
    0 0 20px rgba(44, 246, 255, 0.5);
}

/* Utility LOCK & SYNC pads */
.glow-touch-pad-lock,
.glow-touch-pad-sync {
  height: 44px;
  font-size: 9.5px;
}

.glow-touch-pad-lock .glow-touch-pad-icon {
  color: var(--gvec-cyan, #2cf6ff);
}

.glow-touch-pad-lock.lock-cleared {
  border-color: #ffbe2e;
  box-shadow: 0 0 18px rgba(255, 190, 46, 0.56);
}

/* SYNC idle vs active pulsing gold/cyan */
.glow-touch-pad-sync.sync-idle {
  opacity: 0.46;
  border-color: rgba(148, 200, 232, 0.22);
  background: rgba(5, 11, 22, 0.62);
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.68));
  box-shadow: none;
}

@keyframes glowTouchSyncPulse {
  0%, 100% {
    border-color: var(--gvec-gold, #ffbe2e);
    box-shadow:
      inset 0 0 12px rgba(255, 190, 46, 0.28),
      0 0 16px rgba(255, 190, 46, 0.48);
  }
  50% {
    border-color: var(--gvec-cyan, #2cf6ff);
    box-shadow:
      inset 0 0 16px rgba(44, 246, 255, 0.36),
      0 0 22px rgba(44, 246, 255, 0.62);
  }
}

.glow-touch-pad-sync.sync-ready {
  opacity: 1;
  border-color: var(--gvec-gold, #ffbe2e);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.26), rgba(44, 246, 255, 0.12));
  color: #fff8de;
  animation: glowTouchSyncPulse 1.35s ease-in-out infinite;
}

.glow-touch-pad-sync.pressed {
  transform: scale(0.95);
  border-color: #ffffff;
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.44), rgba(44, 246, 255, 0.24));
  box-shadow: 0 0 24px rgba(255, 190, 46, 0.68);
}

/* Responsive tablet HUD adjustments: hide keyboard hints, harmonize Form Strip & Minimap */
@media (pointer: coarse) {
  .glow-hud-hints {
    display: none !important;
  }
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-hints {
  display: none !important;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-minimap-widget {
  width: 152px;
  height: 164px;
  right: calc(14px + env(safe-area-inset-right, 0px));
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  padding: 5px 7px 5px;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-minimap-canvas {
  width: 136px;
  height: 136px;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-minimap-foot {
  display: none !important;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-sync-prompt {
  bottom: calc(214px + env(safe-area-inset-bottom, 0px));
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-integrity {
  width: 430px;
  max-width: calc(100vw - 556px);
  bottom: calc(8px + env(safe-area-inset-bottom, 0px));
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-form-strip {
  width: 430px;
  max-width: calc(100vw - 556px);
  bottom: calc(32px + env(safe-area-inset-bottom, 0px));
  padding: 5px 7px 4px;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-form-slot {
  min-height: 44px;
  padding: 6px 4px;
}

body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-top-actions .gvec-icon-btn {
  min-height: 40px;
  min-width: 44px;
  padding: 6px 9px;
  justify-content: center;
}

/* Portrait Tablet / Narrow Viewport (e.g. 768x1024): Two-tier bottom architecture with ZERO overlap */
@media (max-width: 860px) {
  .glow-touch-stick-zone {
    left: calc(16px + env(safe-area-inset-left, 0px));
    bottom: calc(174px + env(safe-area-inset-bottom, 0px));
    width: 132px;
    height: 132px;
  }
  .glow-touch-pad.glow-touch-auto-pad {
    left: calc(16px + env(safe-area-inset-left, 0px));
    bottom: calc(316px + env(safe-area-inset-bottom, 0px));
    width: 88px;
    height: 44px;
  }
  .glow-touch-primary-stack {
    right: calc(168px + env(safe-area-inset-right, 0px));
    bottom: calc(174px + env(safe-area-inset-bottom, 0px));
    width: 86px;
  }
  .glow-touch-pad-fire {
    height: 70px;
  }
  .glow-touch-pad-ability {
    height: 52px;
  }
  .glow-touch-pad-boost {
    height: 46px;
  }
  .glow-touch-upper-stack {
    right: calc(14px + env(safe-area-inset-right, 0px));
    bottom: calc(340px + env(safe-area-inset-bottom, 0px));
    width: 144px;
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .glow-minimap-widget {
    width: 144px;
    height: 156px;
    right: calc(14px + env(safe-area-inset-right, 0px));
    bottom: calc(174px + env(safe-area-inset-bottom, 0px));
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .glow-minimap-canvas {
    width: 128px;
    height: 128px;
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-integrity {
    width: 460px;
    max-width: calc(100vw - 28px);
    bottom: calc(8px + env(safe-area-inset-bottom, 0px));
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-form-strip {
    width: 460px;
    max-width: calc(100vw - 28px);
    bottom: calc(32px + env(safe-area-inset-bottom, 0px));
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .glow-hud-sync-prompt {
    bottom: calc(368px + env(safe-area-inset-bottom, 0px));
  }
  body.${TOUCH_ACTIVE_BODY_CLASS} .gvec-onb-banner {
    max-width: calc(100vw - 24px);
  }
}
`;

function createNeutralSnapshot(): TouchInputSnapshot {
  return {
    forward: false,
    backward: false,
    turnLeft: false,
    turnRight: false,
    stickX: 0,
    stickY: 0,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    lookDragging: false,
    pinchZoomDelta: 0,
  };
}

/**
 * Multi-touch tablet overlay following Glow's Vector Design Language.
 * Supports simultaneous virtual thumbstick steering, free-viewport camera look drag,
 * two-finger 1P ↔ 3P pinch zoom, and chamfered ergonomic action pads.
 * Safe no-op in headless Node without `document`.
 */
export class TouchControlsOverlay {
  private readonly callbacks: TouchControlsCallbacks;
  private mode: TouchControlsMode;
  private disposed = false;

  private context: TouchControlsContext = {
    activeFormId: 'cycle',
    modalOpen: false,
    syncAvailable: false,
    syncLabel: undefined,
    autoRunActive: false,
    ability: null,
  };

  // Current digital & analog input state
  private forward = false;
  private backward = false;
  private turnLeft = false;
  private turnRight = false;
  private stickX = 0;
  private stickY = 0;
  private boost = false;
  private jump = false;
  private descend = false;
  private fire = false;

  // Accumulated one-frame deltas (zeroed on consumeSnapshot)
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private pinchZoomDelta = 0;

  // Multi-touch pointer tracking
  private stickPointerId: number | null = null;
  private stickCenterX = 0;
  private stickCenterY = 0;
  private readonly lookPointers = new Map<number, TrackedPointer>();
  private lastPinchDist = 0;
  private readonly heldButtonPointers: Record<HoldActionKey, Set<number>> = {
    fire: new Set<number>(),
    boost: new Set<number>(),
    jump: new Set<number>(),
    descend: new Set<number>(),
  };
  private readonly triggerPointerSets: Set<number>[] = [];
  private lockPressPointerId: number | null = null;
  private lockLongPressTimer: ReturnType<typeof setTimeout> | null = null;
  private lockLongPressFired = false;

  // DOM references (null in headless Node)
  private readonly root: HTMLDivElement | null = null;
  private readonly mountParent: HTMLElement | null = null;
  private lookZoneEl: HTMLDivElement | null = null;
  private autoRunBtnEl: HTMLButtonElement | null = null;
  private stickZoneEl: HTMLDivElement | null = null;
  private stickPuckEl: HTMLDivElement | null = null;
  private verticalRowEl: HTMLDivElement | null = null;
  private fireBtnEl: HTMLButtonElement | null = null;
  private abilityBtnEl: HTMLButtonElement | null = null;
  private abilityLabelEl: HTMLSpanElement | null = null;
  private abilitySubEl: HTMLSpanElement | null = null;
  private abilityFillEl: HTMLDivElement | null = null;
  private boostBtnEl: HTMLButtonElement | null = null;
  private jumpBtnEl: HTMLButtonElement | null = null;
  private jumpLabelEl: HTMLSpanElement | null = null;
  private descendBtnEl: HTMLButtonElement | null = null;
  private lockBtnEl: HTMLButtonElement | null = null;
  private syncBtnEl: HTMLButtonElement | null = null;
  private syncSubEl: HTMLSpanElement | null = null;

  // Dirty-check caches for zero per-frame DOM thrash
  private lastAbilitySig = '';
  private lastAutoRunRendered: boolean | null = null;

  private readonly cleanups: Array<() => void> = [];

  constructor(
    container?: HTMLElement | null,
    callbacks: TouchControlsCallbacks = {},
    initialMode: TouchControlsMode = 'auto',
  ) {
    this.callbacks = callbacks;
    this.mode = initialMode;

    if (typeof document === 'undefined') {
      return;
    }

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(TOUCH_CONTROLS_STYLE_ID, TOUCH_CONTROLS_CSS);

    const mountParent = resolveUiMountTarget(container);
    if (!mountParent) {
      return;
    }
    this.mountParent = mountParent;

    this.root = document.createElement('div');
    this.root.className = 'glow-touch-root hidden';
    this.root.dataset['ref'] = 'touchControlsOverlay';
    this.root.setAttribute('aria-label', 'Touch Controls');
    this.root.innerHTML = this.buildMarkup();
    mountParent.appendChild(this.root);

    this.bindDom();
    this.applyContextToDom();
    this.syncVisibilityAndBodyClass();
  }

  getMode(): TouchControlsMode {
    return this.mode;
  }

  setMode(mode: TouchControlsMode): void {
    if (this.disposed) return;
    const wasActive = this.isActive();
    this.mode = mode;
    const nowActive = this.isActive();
    if (wasActive && !nowActive) {
      this.resetInputs();
    }
    this.syncVisibilityAndBodyClass();
  }

  isActive(): boolean {
    if (this.disposed) return false;
    return resolveTouchControlsActive(this.mode, detectTouchCapable());
  }

  updateContext(ctx: TouchControlsContext): void {
    if (this.disposed) return;

    const prevModalOpen = this.context.modalOpen;
    const prevFormId = this.context.activeFormId;
    this.context = {
      activeFormId: ctx.activeFormId,
      modalOpen: Boolean(ctx.modalOpen),
      syncAvailable: Boolean(ctx.syncAvailable),
      syncLabel: ctx.syncLabel,
      autoRunActive: Boolean(ctx.autoRunActive),
      ability: ctx.ability ?? null,
    };

    if (!prevModalOpen && this.context.modalOpen) {
      this.resetInputs();
    }

    if (prevFormId !== this.context.activeFormId && !isTouchDescendVisible(this.context.activeFormId)) {
      this.heldButtonPointers.descend.clear();
      this.descend = false;
      this.descendBtnEl?.classList.remove('pressed');
    }

    this.applyContextToDom();
    this.syncVisibilityAndBodyClass();
  }

  /**
   * Convenience trigger forwarding form selection through the configured callback.
   */
  selectForm(formId: PlayerFormId): void {
    if (this.disposed || !this.isActive() || this.context.modalOpen) return;
    this.callbacks.onSelectForm?.(formId);
  }

  /**
   * Returns current continuous stick/pad states alongside accumulated one-frame look & pinch
   * deltas, immediately zeroing those one-frame deltas for the next simulation frame.
   */
  consumeSnapshot(): TouchInputSnapshot {
    if (this.disposed || !this.isActive() || this.context.modalOpen) {
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      this.pinchZoomDelta = 0;
      return createNeutralSnapshot();
    }

    const snapshot: TouchInputSnapshot = {
      forward: this.forward,
      backward: this.backward,
      turnLeft: this.turnLeft,
      turnRight: this.turnRight,
      stickX: this.stickX,
      stickY: this.stickY,
      boost: this.boost,
      jump: this.jump,
      descend: this.descend,
      fire: this.fire,
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
      lookDragging: this.lookPointers.size === 1,
      pinchZoomDelta: this.pinchZoomDelta,
    };

    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.pinchZoomDelta = 0;
    return snapshot;
  }

  /** Releases all tracked pointers, resets stick visual state, and zeroes all inputs/deltas. */
  resetInputs(): void {
    this.forward = false;
    this.backward = false;
    this.turnLeft = false;
    this.turnRight = false;
    this.stickX = 0;
    this.stickY = 0;
    this.boost = false;
    this.jump = false;
    this.descend = false;
    this.fire = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.pinchZoomDelta = 0;

    this.stickPointerId = null;
    this.lookPointers.clear();
    this.lastPinchDist = 0;
    this.clearLockPressState();
    this.heldButtonPointers.fire.clear();
    this.heldButtonPointers.boost.clear();
    this.heldButtonPointers.jump.clear();
    this.heldButtonPointers.descend.clear();
    for (const set of this.triggerPointerSets) {
      set.clear();
    }

    this.resetStickVisual();
    this.autoRunBtnEl?.classList.remove('pressed');
    this.fireBtnEl?.classList.remove('pressed');
    this.abilityBtnEl?.classList.remove('pressed');
    this.boostBtnEl?.classList.remove('pressed');
    this.jumpBtnEl?.classList.remove('pressed');
    this.descendBtnEl?.classList.remove('pressed');
    this.lockBtnEl?.classList.remove('pressed', 'lock-cleared');
    this.syncBtnEl?.classList.remove('pressed');
  }

  dispose(): void {
    if (this.disposed) return;
    this.resetInputs();
    this.disposed = true;

    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;

    detachElement(this.root);

    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove(TOUCH_ACTIVE_BODY_CLASS);
    }
  }

  private clearLockPressState(): void {
    if (this.lockLongPressTimer !== null) {
      clearTimeout(this.lockLongPressTimer);
      this.lockLongPressTimer = null;
    }
    this.lockPressPointerId = null;
    this.lockLongPressFired = false;
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="glow-touch-look-zone" data-ref="lookZone" aria-hidden="true"></div>

      <button
        type="button"
        class="glow-touch-pad glow-touch-auto-pad"
        data-ref="autoRunBtn"
        aria-label="Toggle Auto-Run Cruise"
        aria-pressed="false"
      >
        <span class="glow-touch-auto-dot" aria-hidden="true"></span>
        <span class="glow-touch-pad-label">AUTO</span>
      </button>

      <div
        class="glow-touch-stick-zone"
        data-ref="stickZone"
        role="application"
        aria-label="Movement Thumbstick"
      >
        <svg class="glow-touch-stick-svg" viewBox="0 0 136 136" aria-hidden="true">
          <circle class="glow-touch-stick-ring" cx="68" cy="68" r="54" />
          <circle class="glow-touch-stick-ring-inner" cx="68" cy="68" r="30" />
          <line class="glow-touch-stick-cross" x1="68" y1="18" x2="68" y2="34" />
          <line class="glow-touch-stick-cross" x1="68" y1="102" x2="68" y2="118" />
          <line class="glow-touch-stick-cross" x1="18" y1="68" x2="34" y2="68" />
          <line class="glow-touch-stick-cross" x1="102" y1="68" x2="118" y2="68" />
          <polyline class="glow-touch-stick-chevron glow-touch-chev-up" points="62,15 68,9 74,15" />
          <polyline class="glow-touch-stick-chevron glow-touch-chev-down" points="62,121 68,127 74,121" />
          <polyline class="glow-touch-stick-chevron glow-touch-chev-left" points="15,62 9,68 15,74" />
          <polyline class="glow-touch-stick-chevron glow-touch-chev-right" points="121,62 127,68 121,74" />
        </svg>
        <div class="glow-touch-stick-puck" data-ref="stickPuck"></div>
      </div>

      <div class="glow-touch-primary-stack">
        <button
          type="button"
          class="glow-touch-pad glow-touch-pad-boost"
          data-ref="boostBtn"
          aria-label="Boost"
        >
          <svg class="glow-touch-pad-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <polyline points="5,13 10,8 15,13" />
            <polyline points="5,8 10,3 15,8" />
          </svg>
          <span class="glow-touch-pad-label">BOOST</span>
        </button>

        <button
          type="button"
          class="glow-touch-pad glow-touch-pad-ability is-ready"
          data-ref="abilityBtn"
          aria-label="Signature Ability"
        >
          <div class="glow-touch-ability-fill" data-ref="abilityFill" style="height:100%"></div>
          <span class="glow-touch-pad-label" data-ref="abilityLabel">ABILITY</span>
          <span class="glow-touch-pad-sub" data-ref="abilitySub">READY</span>
        </button>

        <button
          type="button"
          class="glow-touch-pad glow-touch-pad-fire"
          data-ref="fireBtn"
          aria-label="Fire Weapon"
        >
          <svg class="glow-touch-pad-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="7" />
            <circle cx="12" cy="12" r="2" fill="currentColor" />
            <line x1="12" y1="2" x2="12" y2="6" />
            <line x1="12" y1="18" x2="12" y2="22" />
            <line x1="2" y1="12" x2="6" y2="12" />
            <line x1="18" y1="12" x2="22" y2="12" />
          </svg>
          <span class="glow-touch-pad-label">FIRE</span>
        </button>
      </div>

      <div class="glow-touch-upper-stack">
        <div class="glow-touch-row">
          <button
            type="button"
            class="glow-touch-pad glow-touch-pad-lock"
            data-ref="lockBtn"
            aria-label="Cycle Target Lock (Hold to Clear)"
          >
            <svg class="glow-touch-pad-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
              <polygon points="10,2 18,10 10,18 2,10" />
              <circle cx="10" cy="10" r="2" fill="currentColor" />
            </svg>
            <span class="glow-touch-pad-label">LOCK</span>
          </button>

          <button
            type="button"
            class="glow-touch-pad glow-touch-pad-sync sync-idle"
            data-ref="syncBtn"
            aria-label="Sync Interact"
          >
            <span class="glow-touch-pad-label">SYNC</span>
            <span class="glow-touch-pad-sub" data-ref="syncSub">IDLE</span>
          </button>
        </div>

        <div class="glow-touch-row single-col" data-ref="verticalRow">
          <button
            type="button"
            class="glow-touch-pad glow-touch-pad-vertical"
            data-ref="jumpBtn"
            aria-label="Jump"
          >
            <svg class="glow-touch-pad-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
              <polyline points="4,13 10,7 16,13" />
            </svg>
            <span class="glow-touch-pad-label" data-ref="jumpLabel">JUMP</span>
          </button>

          <button
            type="button"
            class="glow-touch-pad glow-touch-pad-vertical hidden"
            data-ref="descendBtn"
            aria-label="Descend"
          >
            <svg class="glow-touch-pad-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
              <polyline points="4,7 10,13 16,7" />
            </svg>
            <span class="glow-touch-pad-label">DOWN</span>
          </button>
        </div>
      </div>
    `;
  }

  private bindDom(): void {
    if (!this.root) return;

    this.lookZoneEl = this.root.querySelector<HTMLDivElement>('[data-ref="lookZone"]');
    this.autoRunBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="autoRunBtn"]');
    this.stickZoneEl = this.root.querySelector<HTMLDivElement>('[data-ref="stickZone"]');
    this.stickPuckEl = this.root.querySelector<HTMLDivElement>('[data-ref="stickPuck"]');
    this.verticalRowEl = this.root.querySelector<HTMLDivElement>('[data-ref="verticalRow"]');
    this.fireBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="fireBtn"]');
    this.abilityBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="abilityBtn"]');
    this.abilityLabelEl = this.root.querySelector<HTMLSpanElement>('[data-ref="abilityLabel"]');
    this.abilitySubEl = this.root.querySelector<HTMLSpanElement>('[data-ref="abilitySub"]');
    this.abilityFillEl = this.root.querySelector<HTMLDivElement>('[data-ref="abilityFill"]');
    this.boostBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="boostBtn"]');
    this.jumpBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="jumpBtn"]');
    this.jumpLabelEl = this.root.querySelector<HTMLSpanElement>('[data-ref="jumpLabel"]');
    this.descendBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="descendBtn"]');
    this.lockBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="lockBtn"]');
    this.syncBtnEl = this.root.querySelector<HTMLButtonElement>('[data-ref="syncBtn"]');
    this.syncSubEl = this.root.querySelector<HTMLSpanElement>('[data-ref="syncSub"]');

    this.bindStickEvents();
    this.bindLookAndPinchEvents();
    this.bindHoldPad(this.fireBtnEl, 'fire');
    this.bindHoldPad(this.boostBtnEl, 'boost');
    this.bindHoldPad(this.jumpBtnEl, 'jump');
    this.bindHoldPad(this.descendBtnEl, 'descend');
    this.bindLockPad(this.lockBtnEl);
    this.bindTriggerPad(this.abilityBtnEl, () => this.callbacks.onTriggerAbility?.());
    this.bindTriggerPad(this.autoRunBtnEl, () => this.callbacks.onToggleAutoRun?.());
    this.bindTriggerPad(this.syncBtnEl, () => this.callbacks.onSync?.());

    const preventDefaultEvent = (event: Event): void => {
      event.preventDefault();
    };
    this.addCleanupListener(this.root, 'contextmenu', preventDefaultEvent);
    this.addCleanupListener(this.root, 'gesturestart', preventDefaultEvent, { passive: false });
    this.addCleanupListener(this.root, 'gesturechange', preventDefaultEvent, { passive: false });
    this.addCleanupListener(this.root, 'gestureend', preventDefaultEvent, { passive: false });

    if (typeof window !== 'undefined') {
      const onBlur = (): void => this.resetInputs();
      this.addCleanupListener(window, 'blur', onBlur);
    }
    if (typeof document !== 'undefined') {
      const onVisibility = (): void => {
        if (document.hidden) {
          this.resetInputs();
        }
      };
      this.addCleanupListener(document, 'visibilitychange', onVisibility);
    }
  }

  private bindStickEvents(): void {
    const stick = this.stickZoneEl;
    if (!stick) return;

    const onDown = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.stickPointerId !== null) return;

      e.preventDefault();
      e.stopPropagation();
      this.stickPointerId = e.pointerId;
      try {
        stick.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events or unsupported environments may reject capture.
      }

      const rect = stick.getBoundingClientRect();
      this.stickCenterX = rect.left + rect.width * 0.5;
      this.stickCenterY = rect.top + rect.height * 0.5;
      stick.classList.add('active');
      this.updateStickFromPointer(e.clientX, e.clientY);
    };

    const onMove = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.updateStickFromPointer(e.clientX, e.clientY);
    };

    const onEnd = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.stickPointerId = null;
      this.forward = false;
      this.backward = false;
      this.turnLeft = false;
      this.turnRight = false;
      this.stickX = 0;
      this.stickY = 0;
      this.resetStickVisual();
    };

    this.addCleanupListener(stick, 'pointerdown', onDown);
    this.addCleanupListener(stick, 'pointermove', onMove);
    this.addCleanupListener(stick, 'pointerup', onEnd);
    this.addCleanupListener(stick, 'pointercancel', onEnd);
    this.addCleanupListener(stick, 'lostpointercapture', onEnd);
  }

  private updateStickFromPointer(clientX: number, clientY: number): void {
    const dx = clientX - this.stickCenterX;
    const dy = clientY - this.stickCenterY;
    const mapped = mapStickVectorToInput(dx, dy, STICK_RADIUS_PX);

    this.forward = mapped.forward;
    this.backward = mapped.backward;
    this.turnLeft = mapped.turnLeft;
    this.turnRight = mapped.turnRight;
    this.stickX = mapped.normX;
    this.stickY = mapped.normY;

    // Pulling thumbstick backward cancels Auto-Run cruise cleanly, mirroring S / ArrowDown
    if (mapped.backward && this.context.autoRunActive) {
      this.callbacks.onCancelAutoRun?.();
    }

    const dist = Math.hypot(dx, dy);
    let puckX = dx;
    let puckY = dy;
    if (dist > STICK_RADIUS_PX && dist > 0) {
      const clampScale = STICK_RADIUS_PX / dist;
      puckX = dx * clampScale;
      puckY = dy * clampScale;
    }

    if (this.stickPuckEl) {
      this.stickPuckEl.style.transform = `translate3d(${puckX.toFixed(1)}px, ${puckY.toFixed(1)}px, 0)`;
    }
    if (this.stickZoneEl) {
      this.stickZoneEl.dataset['dirUp'] = mapped.forward ? '1' : '0';
      this.stickZoneEl.dataset['dirDown'] = mapped.backward ? '1' : '0';
      this.stickZoneEl.dataset['dirLeft'] = mapped.turnLeft ? '1' : '0';
      this.stickZoneEl.dataset['dirRight'] = mapped.turnRight ? '1' : '0';
    }
  }

  private resetStickVisual(): void {
    if (this.stickPuckEl) {
      this.stickPuckEl.style.transform = 'translate3d(0px, 0px, 0)';
    }
    if (this.stickZoneEl) {
      this.stickZoneEl.classList.remove('active');
      this.stickZoneEl.dataset['dirUp'] = '0';
      this.stickZoneEl.dataset['dirDown'] = '0';
      this.stickZoneEl.dataset['dirLeft'] = '0';
      this.stickZoneEl.dataset['dirRight'] = '0';
    }
  }

  private bindLookAndPinchEvents(): void {
    const targets: HTMLElement[] = [];
    if (this.lookZoneEl) {
      targets.push(this.lookZoneEl);
    }
    // Attach touch/pen look & pinch directly to #glow-canvas as well so hybrid mouse/trackpad
    // clicks, RMB steering, and wheel zoom pass straight through without any blocking overlay.
    const canvasEl =
      (this.mountParent && typeof this.mountParent.querySelector === 'function'
        ? this.mountParent.querySelector<HTMLElement>('#glow-canvas')
        : null) ??
      (typeof document !== 'undefined' && typeof document.getElementById === 'function'
        ? document.getElementById('glow-canvas')
        : null);
    if (canvasEl && !targets.includes(canvasEl)) {
      targets.push(canvasEl);
    }
    if (targets.length === 0) return;

    const getTwoPointerDist = (): number => {
      const iter = this.lookPointers.values();
      const first = iter.next().value as TrackedPointer | undefined;
      const second = iter.next().value as TrackedPointer | undefined;
      if (!first || !second) return 0;
      return Math.hypot(second.x - first.x, second.y - first.y);
    };

    const bindTarget = (target: HTMLElement): void => {
      const onDown = (event: Event): void => {
        if (!this.isActive() || this.context.modalOpen) return;
        const e = event as PointerEvent;
        // Hybrid device guarantee: NEVER capture or preventDefault mouse pointers on the look zone!
        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
        if (e.pointerId === this.stickPointerId) return;
        if (this.lookPointers.has(e.pointerId)) return;

        e.preventDefault();
        if (typeof target.setPointerCapture === 'function') {
          try {
            target.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture rejections in synthetic environments.
          }
        }

        this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.lookPointers.size === 2) {
          this.lastPinchDist = getTwoPointerDist();
        }
      };

      const onMove = (event: Event): void => {
        const e = event as PointerEvent;
        const prev = this.lookPointers.get(e.pointerId);
        if (!prev) return;

        e.preventDefault();
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        prev.x = e.clientX;
        prev.y = e.clientY;

        if (this.lookPointers.size === 1) {
          this.lookDeltaX += dx;
          this.lookDeltaY += dy;
        } else if (this.lookPointers.size >= 2) {
          const nextDist = getTwoPointerDist();
          if (this.lastPinchDist > 0 && nextDist > 0) {
            this.pinchZoomDelta += computePinchZoomDelta(this.lastPinchDist, nextDist);
          }
          this.lastPinchDist = nextDist;
        }
      };

      const onEnd = (event: Event): void => {
        const e = event as PointerEvent;
        if (!this.lookPointers.has(e.pointerId)) return;

        this.lookPointers.delete(e.pointerId);
        if (this.lookPointers.size < 2) {
          this.lastPinchDist = 0;
        } else {
          this.lastPinchDist = getTwoPointerDist();
        }
      };

      this.addCleanupListener(target, 'pointerdown', onDown);
      this.addCleanupListener(target, 'pointermove', onMove);
      this.addCleanupListener(target, 'pointerup', onEnd);
      this.addCleanupListener(target, 'pointercancel', onEnd);
      this.addCleanupListener(target, 'lostpointercapture', onEnd);
    };

    for (const target of targets) {
      bindTarget(target);
    }
  }

  private bindLockPad(button: HTMLButtonElement | null): void {
    if (!button) return;

    const onDown = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.lockPressPointerId !== null) return;

      e.preventDefault();
      e.stopPropagation();
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture rejections in synthetic environments.
      }
      this.lockPressPointerId = e.pointerId;
      this.lockLongPressFired = false;
      button.classList.add('pressed');
      button.classList.remove('lock-cleared');

      this.lockLongPressTimer = setTimeout(() => {
        this.lockLongPressTimer = null;
        if (this.lockPressPointerId === null) return;
        this.lockLongPressFired = true;
        button.classList.add('lock-cleared');
        this.callbacks.onClearLock?.();
      }, LOCK_LONG_PRESS_MS);
    };

    const onUp = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.lockPressPointerId) return;

      e.preventDefault();
      e.stopPropagation();
      const shouldCycle = e.type === 'pointerup' && !this.lockLongPressFired;
      this.clearLockPressState();
      button.classList.remove('pressed', 'lock-cleared');
      if (shouldCycle) {
        this.callbacks.onCycleLock?.();
      }
    };

    this.addCleanupListener(button, 'pointerdown', onDown);
    this.addCleanupListener(button, 'pointerup', onUp);
    this.addCleanupListener(button, 'pointercancel', onUp);
    this.addCleanupListener(button, 'lostpointercapture', onUp);
  }

  private bindHoldPad(button: HTMLButtonElement | null, action: HoldActionKey): void {
    if (!button) return;

    const setActionState = (active: boolean): void => {
      this[action] = active;
      button.classList.toggle('pressed', active);
    };

    const onDown = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.preventDefault();
      e.stopPropagation();
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture rejections in synthetic environments.
      }
      this.heldButtonPointers[action].add(e.pointerId);
      setActionState(true);
    };

    const onEnd = (event: Event): void => {
      const e = event as PointerEvent;
      const set = this.heldButtonPointers[action];
      if (!set.has(e.pointerId)) return;

      e.preventDefault();
      e.stopPropagation();
      set.delete(e.pointerId);
      setActionState(set.size > 0);
    };

    this.addCleanupListener(button, 'pointerdown', onDown);
    this.addCleanupListener(button, 'pointerup', onEnd);
    this.addCleanupListener(button, 'pointercancel', onEnd);
    this.addCleanupListener(button, 'lostpointercapture', onEnd);
  }

  private bindTriggerPad(button: HTMLButtonElement | null, onTrigger: () => void): void {
    if (!button) return;

    const activePointers = new Set<number>();
    this.triggerPointerSets.push(activePointers);

    const onDown = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.preventDefault();
      e.stopPropagation();
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture rejections in synthetic environments.
      }
      const isFreshPress = activePointers.size === 0;
      activePointers.add(e.pointerId);
      button.classList.add('pressed');
      if (isFreshPress) {
        onTrigger();
      }
    };

    const onEnd = (event: Event): void => {
      const e = event as PointerEvent;
      if (!activePointers.has(e.pointerId)) return;

      e.preventDefault();
      e.stopPropagation();
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        button.classList.remove('pressed');
      }
    };

    this.addCleanupListener(button, 'pointerdown', onDown);
    this.addCleanupListener(button, 'pointerup', onEnd);
    this.addCleanupListener(button, 'pointercancel', onEnd);
    this.addCleanupListener(button, 'lostpointercapture', onEnd);
  }

  private applyContextToDom(): void {
    const verticalLabel = getTouchVerticalLabel(this.context.activeFormId);
    const showDescend = isTouchDescendVisible(this.context.activeFormId);

    if (this.jumpLabelEl) {
      this.jumpLabelEl.textContent = verticalLabel;
    }
    if (this.jumpBtnEl) {
      this.jumpBtnEl.setAttribute('aria-label', verticalLabel);
    }
    if (this.descendBtnEl) {
      this.descendBtnEl.classList.toggle('hidden', !showDescend);
    }
    if (this.verticalRowEl) {
      this.verticalRowEl.classList.toggle('single-col', !showDescend);
    }

    if (this.syncBtnEl) {
      this.syncBtnEl.classList.toggle('sync-ready', this.context.syncAvailable);
      this.syncBtnEl.classList.toggle('sync-idle', !this.context.syncAvailable);
      const label = this.context.syncAvailable
        ? this.context.syncLabel?.trim() || 'READY'
        : 'IDLE';
      this.syncBtnEl.setAttribute(
        'aria-label',
        this.context.syncAvailable ? `Sync: ${label}` : 'Sync Unavailable',
      );
      if (this.syncSubEl) {
        this.syncSubEl.textContent = label;
      }
    }

    const autoActive = Boolean(this.context.autoRunActive);
    if (this.autoRunBtnEl && this.lastAutoRunRendered !== autoActive) {
      this.lastAutoRunRendered = autoActive;
      this.autoRunBtnEl.classList.toggle('active', autoActive);
      this.autoRunBtnEl.setAttribute('aria-pressed', autoActive ? 'true' : 'false');
    }

    if (this.abilityBtnEl) {
      const ab = this.context.ability;
      const label = ab?.shortLabel?.trim() || 'ABILITY';
      const isActive = Boolean(ab?.active);
      const cdRem = ab ? Math.max(0, ab.cooldownRemainingSec) : 0;
      const cdTotal = ab ? Math.max(0.1, ab.cooldownTotalSec) : 1;
      const isReady = ab ? ab.ready : true;
      const subText = isActive
        ? `${Math.max(1, Math.ceil(ab!.activeRemainingSec))}S`
        : cdRem > 0.05
          ? `${cdRem < 10 ? cdRem.toFixed(1) : Math.ceil(cdRem)}S`
          : isReady
            ? 'READY'
            : 'LOW E';
      const fillPct = isActive
        ? 100
        : cdRem > 0.05
          ? Math.round(clampScalar(1 - cdRem / cdTotal, 0, 1) * 100)
          : isReady
            ? 100
            : 35;
      const accent = ab?.accentHex || '#2cf6ff';
      const sig = `${label}|${subText}|${isActive ? 1 : 0}|${isReady ? 1 : 0}|${cdRem > 0.05 ? 1 : 0}|${fillPct}|${accent}`;
      if (sig !== this.lastAbilitySig) {
        this.lastAbilitySig = sig;
        if (this.abilityLabelEl) this.abilityLabelEl.textContent = label;
        if (this.abilitySubEl) this.abilitySubEl.textContent = subText;
        if (this.abilityFillEl) this.abilityFillEl.style.height = `${fillPct}%`;
        this.abilityBtnEl.classList.toggle('is-active', isActive);
        this.abilityBtnEl.classList.toggle('is-ready', !isActive && isReady && cdRem <= 0.05);
        this.abilityBtnEl.classList.toggle('is-cooldown', !isActive && (!isReady || cdRem > 0.05));
        if (typeof this.abilityBtnEl.style.setProperty === 'function') {
          this.abilityBtnEl.style.setProperty('--ability-accent', accent);
        }
        this.abilityBtnEl.setAttribute('aria-label', `${label} (${subText})`);
      }
    }
  }

  private syncVisibilityAndBodyClass(): void {
    const active = this.isActive();
    const visible = active && !this.context.modalOpen;

    if (this.root) {
      this.root.classList.toggle('hidden', !visible);
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle(TOUCH_ACTIVE_BODY_CLASS, active);
    }
  }

  private addCleanupListener(
    target: EventTarget,
    type: string,
    listener: EventListener,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, listener, options);
    this.cleanups.push(() => target.removeEventListener(type, listener, options));
  }
}
