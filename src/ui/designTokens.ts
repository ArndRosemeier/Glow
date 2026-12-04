/**
 * Canonical Glow Vector UI Design Language.
 * Every HUD panel, modal, button, toggle, segmented control, and slider in Glow MUST use
 * these chamfered obsidian-glass vector primitives — never default browser web controls.
 */
export const GLOW_DESIGN_SYSTEM_STYLE_ID = 'glow-vector-design-system';

export const GLOW_DESIGN_SYSTEM_CSS = /* css */ `
:root {
  --gvec-bg-deep: rgba(3, 7, 15, 0.90);
  --gvec-bg-panel: rgba(5, 11, 22, 0.84);
  --gvec-bg-elevated: rgba(9, 18, 34, 0.88);
  --gvec-border: rgba(44, 246, 255, 0.34);
  --gvec-border-strong: rgba(44, 246, 255, 0.72);
  --gvec-border-subtle: rgba(148, 200, 232, 0.16);
  --gvec-cyan: #2cf6ff;
  --gvec-magenta: #ff3ea5;
  --gvec-amber: #ff9f2e;
  --gvec-crimson: #ff3a5c;
  --gvec-gold: #ffbe2e;
  --gvec-text: #e6f6ff;
  --gvec-text-dim: rgba(186, 222, 245, 0.68);
  --gvec-chamfer-sm: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  --gvec-chamfer-md: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  --gvec-chamfer-lg: polygon(18px 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%, 0 18px);
}

.gvec-panel {
  position: relative;
  background:
    linear-gradient(180deg, rgba(44, 246, 255, 0.05) 0%, transparent 26%),
    repeating-linear-gradient(
      0deg,
      rgba(255, 255, 255, 0.012) 0px,
      rgba(255, 255, 255, 0.012) 1px,
      transparent 1px,
      transparent 4px
    ),
    var(--gvec-bg-deep);
  border: 1px solid var(--gvec-border);
  clip-path: var(--gvec-chamfer-lg);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 24px 64px rgba(0, 0, 0, 0.72),
    0 0 36px rgba(44, 246, 255, 0.14);
  color: var(--gvec-text);
  font-family: var(--font-sans);
}

.gvec-panel::before {
  content: '';
  position: absolute;
  top: 0;
  left: 18px;
  right: 18px;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--gvec-cyan), transparent);
  opacity: 0.75;
  pointer-events: none;
}

.gvec-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at center, rgba(4, 10, 22, 0.72), rgba(2, 4, 10, 0.88));
  pointer-events: auto;
  visibility: visible;
  opacity: 1;
  z-index: 40;
  transition: opacity 0.16s ease;
}

.gvec-backdrop.hidden {
  display: none;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  z-index: 39;
  transition: none;
}

.gvec-btn {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 11px 16px;
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.12), rgba(44, 246, 255, 0.04));
  border: 1px solid rgba(44, 246, 255, 0.45);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
}

.gvec-btn:hover:not(:disabled),
.gvec-btn:focus-visible:not(:disabled) {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.24), rgba(44, 246, 255, 0.09));
  border-color: var(--gvec-cyan);
  box-shadow: 0 0 18px rgba(44, 246, 255, 0.28);
  transform: translateY(-1px);
}

.gvec-btn:active:not(:disabled) {
  transform: translateY(0);
}

.gvec-btn:disabled {
  opacity: 0.42;
  cursor: default;
}

.gvec-btn-danger {
  background: linear-gradient(180deg, rgba(255, 62, 165, 0.14), rgba(255, 46, 120, 0.04));
  border-color: rgba(255, 62, 165, 0.48);
}

.gvec-btn-danger:hover:not(:disabled),
.gvec-btn-danger:focus-visible:not(:disabled) {
  background: linear-gradient(180deg, rgba(255, 62, 165, 0.28), rgba(255, 46, 120, 0.1));
  border-color: var(--gvec-magenta);
  box-shadow: 0 0 18px rgba(255, 62, 165, 0.3);
}

.gvec-btn-ghost {
  background: rgba(8, 16, 30, 0.65);
  border-color: rgba(148, 200, 232, 0.28);
  color: var(--gvec-text-dim);
}

.gvec-btn-ghost:hover:not(:disabled),
.gvec-btn-ghost:focus-visible:not(:disabled) {
  background: rgba(16, 30, 52, 0.85);
  border-color: rgba(44, 246, 255, 0.55);
  color: var(--gvec-text);
  box-shadow: 0 0 14px rgba(44, 246, 255, 0.16);
}

.gvec-icon-btn {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  background: var(--gvec-bg-panel);
  border: 1px solid var(--gvec-border);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-cyan);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.gvec-icon-btn:hover,
.gvec-icon-btn:focus-visible {
  background: rgba(44, 246, 255, 0.16);
  border-color: var(--gvec-cyan);
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.26);
}

.gvec-section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 5px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--gvec-cyan);
}

.gvec-section-title::after {
  content: '';
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, rgba(44, 246, 255, 0.35), transparent);
}

.gvec-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 5px 0;
  border-bottom: 1px solid rgba(148, 200, 232, 0.08);
}

.gvec-row:last-child {
  border-bottom: none;
}

.gvec-row-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.gvec-row-label {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--gvec-text);
}

.gvec-row-desc {
  font-family: var(--font-sans);
  font-size: 11px;
  color: var(--gvec-text-dim);
  line-height: 1.3;
}

/* Custom Segmented Vector Pill Group (zero default HTML selects) */
.gvec-seg-group {
  display: inline-flex;
  gap: 4px;
  flex-shrink: 0;
}

.gvec-seg-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 6px 10px;
  background: rgba(8, 16, 30, 0.72);
  border: 1px solid rgba(148, 200, 232, 0.22);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: all 0.14s ease;
}

.gvec-seg-btn:hover {
  border-color: rgba(44, 246, 255, 0.52);
  color: var(--gvec-text);
}

.gvec-seg-btn.active {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.26), rgba(44, 246, 255, 0.1));
  border-color: var(--gvec-cyan);
  color: #ffffff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.28);
}

/* Custom Geometric Vector Toggle Switch (zero default HTML checkboxes) */
.gvec-toggle {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  min-width: 78px;
  justify-content: space-between;
  background: rgba(8, 16, 30, 0.78);
  border: 1px solid rgba(148, 200, 232, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: all 0.14s ease;
}

.gvec-toggle-pip {
  width: 8px;
  height: 8px;
  transform: rotate(45deg);
  border: 1px solid rgba(148, 200, 232, 0.45);
  background: transparent;
  transition: all 0.14s ease;
}

.gvec-toggle.on {
  border-color: var(--gvec-cyan);
  background: rgba(44, 246, 255, 0.14);
  color: var(--gvec-cyan);
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.2);
}

.gvec-toggle.on .gvec-toggle-pip {
  border-color: #ffffff;
  background: var(--gvec-cyan);
  box-shadow: 0 0 8px var(--gvec-cyan);
}

/* Custom Glowing Diamond Bar Slider (zero default HTML range styling) */
.gvec-slider-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  width: 196px;
  flex-shrink: 0;
}

.gvec-slider-track {
  position: relative;
  flex: 1;
  height: 18px;
  display: flex;
  align-items: center;
}

.gvec-slider-rail {
  position: absolute;
  left: 0;
  right: 0;
  height: 3px;
  background: rgba(148, 200, 232, 0.18);
  pointer-events: none;
}

.gvec-slider-fill {
  position: absolute;
  left: 0;
  height: 3px;
  background: linear-gradient(90deg, rgba(44, 246, 255, 0.65), var(--gvec-cyan));
  box-shadow: 0 0 8px rgba(44, 246, 255, 0.6);
  pointer-events: none;
}

.gvec-slider {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 18px;
  background: transparent;
  margin: 0;
  cursor: pointer;
  position: relative;
  z-index: 2;
  outline: none;
}

.gvec-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 11px;
  height: 11px;
  background: var(--gvec-cyan);
  border: 1px solid #ffffff;
  transform: rotate(45deg);
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.85);
}

.gvec-slider::-moz-range-thumb {
  width: 11px;
  height: 11px;
  border-radius: 0;
  background: var(--gvec-cyan);
  border: 1px solid #ffffff;
  transform: rotate(45deg);
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.85);
}

.gvec-slider::-moz-range-track {
  background: transparent;
  border: none;
}

.gvec-slider-val {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--gvec-cyan);
  min-width: 36px;
  text-align: right;
}

/* Version Badges & Changelog Feed */
.gvec-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  background: rgba(8, 22, 38, 0.85);
  border: 1px solid rgba(44, 246, 255, 0.42);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
}

.gvec-badge-latest {
  background: rgba(255, 190, 46, 0.18);
  border-color: rgba(255, 190, 46, 0.78);
  color: #ffd978;
  box-shadow: 0 0 10px rgba(255, 190, 46, 0.25);
}

.gvec-scroll {
  scrollbar-width: thin;
  scrollbar-color: rgba(44, 246, 255, 0.45) rgba(6, 14, 26, 0.55);
}

.gvec-scroll::-webkit-scrollbar {
  width: 6px;
}

.gvec-scroll::-webkit-scrollbar-track {
  background: rgba(6, 14, 26, 0.55);
}

.gvec-scroll::-webkit-scrollbar-thumb {
  background: rgba(44, 246, 255, 0.42);
}

.gvec-scroll::-webkit-scrollbar-thumb:hover {
  background: rgba(44, 246, 255, 0.72);
}

.gvec-changelog-entry {
  padding: 12px 14px;
  margin-bottom: 10px;
  background: rgba(6, 14, 28, 0.72);
  border: 1px solid rgba(44, 246, 255, 0.2);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-changelog-entry.latest {
  border-color: rgba(44, 246, 255, 0.48);
  box-shadow: inset 0 0 18px rgba(44, 246, 255, 0.08);
}

.gvec-changelog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(148, 200, 232, 0.14);
}

.gvec-changelog-ver-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-changelog-title {
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--gvec-text);
}

.gvec-changelog-date {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  flex-shrink: 0;
}

.gvec-changelog-list {
  margin: 0;
  padding: 0 0 0 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-family: var(--font-sans);
  font-size: 11.5px;
  line-height: 1.42;
  color: rgba(218, 238, 252, 0.9);
}

.gvec-changelog-list li::marker {
  color: var(--gvec-cyan);
}

.gvec-inline-key {
  display: inline-block;
  padding: 0 5px;
  border: 1px solid rgba(44, 246, 255, 0.26);
  background: rgba(8, 22, 40, 0.78);
  color: #bceeff;
  font-family: var(--font-mono);
  font-size: 0.9em;
  letter-spacing: 0.04em;
}

/* Shared Progressive-Disclosure Modal Tab Bar */
.gvec-tabs {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 3px;
  background: rgba(3, 8, 18, 0.86);
  border: 1px solid rgba(44, 246, 255, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  flex-shrink: 0;
}

.gvec-tab-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 6px 8px;
  background: transparent;
  border: 1px solid transparent;
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.gvec-tab-btn:hover,
.gvec-tab-btn:focus-visible {
  color: var(--gvec-text);
  background: rgba(44, 246, 255, 0.08);
}

.gvec-tab-btn.active {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.24), rgba(44, 246, 255, 0.09));
  border-color: var(--gvec-cyan);
  color: #ffffff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.22);
}

.gvec-tab-panel.hidden {
  display: none !important;
}

/* Subtle Non-Interactive Status Indicator Chip */
.gvec-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  background: rgba(6, 14, 28, 0.62);
  border: 1px solid rgba(148, 200, 232, 0.22);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: rgba(186, 222, 245, 0.78);
  text-transform: uppercase;
  user-select: none;
}

.gvec-status-chip.is-online {
  border-color: rgba(36, 255, 158, 0.45);
  background: rgba(12, 42, 34, 0.56);
  color: #9effd3;
}

/* Tablet / Touch Ergonomic Hit Targets */
body.glow-touch-active .gvec-seg-btn {
  min-height: 38px;
  padding: 8px 11px;
}

body.glow-touch-active .gvec-tab-btn {
  min-height: 40px;
  padding: 8px 10px;
}

body.glow-touch-active .gvec-toggle {
  min-height: 40px;
  padding: 8px 11px;
}

body.glow-touch-active .gvec-icon-btn {
  min-height: 38px;
  padding: 7px 11px;
}

body.glow-touch-active .gvec-slider-track {
  height: 36px;
}

body.glow-touch-active .gvec-slider {
  height: 36px;
}

body.glow-touch-active .gvec-slider::-webkit-slider-thumb {
  width: 24px;
  height: 24px;
}

body.glow-touch-active .gvec-slider::-moz-range-thumb {
  width: 24px;
  height: 24px;
}
`;

export function injectStyleOnce(id: string, css: string): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

/** Resolves the UI mount target (`container ?? #app ?? document.body`) safely. */
export function resolveUiMountTarget(container?: HTMLElement | null): HTMLElement | null {
  if (container) return container;
  if (typeof document === 'undefined') return null;
  return document.getElementById('app') ?? document.body ?? null;
}

/** Safely detaches an element from its parent node (compatible with minimal mock DOMs). */
export function detachElement(el: HTMLElement | null | undefined): void {
  if (el && el.parentElement) {
    el.parentElement.removeChild(el);
  }
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/**
 * Returns true when an event target is an editable text field (`<input type="text">`,
 * `<textarea>`, or `contentEditable`) where native browser context menus (copy/paste)
 * should stay enabled. Non-text `<input>` controls such as `type="range"` sliders return
 * false so right-clicks never pop browser menus over HUD controls.
 */
export function isEditableTextTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: unknown;
    type?: unknown;
    isContentEditable?: unknown;
    contentEditable?: unknown;
  };
  if (el.isContentEditable === true || el.contentEditable === 'true') {
    return true;
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA') {
    return true;
  }
  if (tag === 'INPUT') {
    const inputType = typeof el.type === 'string' ? el.type.trim().toLowerCase() : '';
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

function getMouseEventButton(event: Event): number {
  const button = (event as { button?: unknown }).button;
  return typeof button === 'number' && Number.isFinite(button) ? button : -1;
}

/**
 * Installs capture-phase listeners on `window` (or a custom EventTarget) that suppress
 * browser context menus, middle-click autoscroll, right/middle-click focus rings, and
 * iPadOS Safari pinch-zoom gesture events everywhere across canvas, HUD buttons, and
 * overlays — while preserving native copy/paste on editable `<input>` / `<textarea>` fields.
 */
export function installGlobalMouseCapture(
  target: EventTarget | null | undefined = typeof window !== 'undefined' ? window : null,
): () => void {
  if (!target || typeof target.addEventListener !== 'function') {
    return () => {};
  }

  const onContextMenu: EventListener = (event) => {
    if (isEditableTextTarget(event.target)) return;
    event.preventDefault();
  };

  const onNonPrimaryButton: EventListener = (event) => {
    if (isEditableTextTarget(event.target)) return;
    const button = getMouseEventButton(event);
    if (button === 1 || button === 2) {
      event.preventDefault();
    }
  };

  const onSafariGesture: EventListener = (event) => {
    if (isEditableTextTarget(event.target)) return;
    event.preventDefault();
  };

  // Note: intentionally do NOT call preventDefault() on `pointerdown` because the Pointer Events
  // spec suppresses compatibility `mousedown`/`mousemove` events in Chromium when `pointerdown`
  // is canceled, which would block RMB steering and MMB free-look. Canceling `mousedown` +
  // `auxclick` + `contextmenu` prevents focus rings, autoscroll, and browser menus while keeping
  // `mousedown`/`mousemove`/`mouseup` intact across canvas and HUD elements.
  const captureOpts: AddEventListenerOptions = { capture: true };
  const gestureOpts: AddEventListenerOptions = { capture: true, passive: false };
  target.addEventListener('contextmenu', onContextMenu, captureOpts);
  target.addEventListener('auxclick', onNonPrimaryButton, captureOpts);
  target.addEventListener('mousedown', onNonPrimaryButton, captureOpts);
  target.addEventListener('gesturestart', onSafariGesture, gestureOpts);
  target.addEventListener('gesturechange', onSafariGesture, gestureOpts);
  target.addEventListener('gestureend', onSafariGesture, gestureOpts);

  return () => {
    target.removeEventListener('contextmenu', onContextMenu, captureOpts);
    target.removeEventListener('auxclick', onNonPrimaryButton, captureOpts);
    target.removeEventListener('mousedown', onNonPrimaryButton, captureOpts);
    target.removeEventListener('gesturestart', onSafariGesture, gestureOpts);
    target.removeEventListener('gesturechange', onSafariGesture, gestureOpts);
    target.removeEventListener('gestureend', onSafariGesture, gestureOpts);
  };
}

