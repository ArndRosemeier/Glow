import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export type OnboardingStepId =
  | 'drive_boost'
  | 'mirror_ricochet'
  | 'elastic_slingshot'
  | 'morph_forms'
  | 'actor_sync'
  | 'tactical_map';

export const ONBOARDING_STORAGE_KEY = 'glow.onboarding.v1';

export const ONBOARDING_STEP_ORDER: readonly OnboardingStepId[] = Object.freeze([
  'drive_boost',
  'mirror_ricochet',
  'elastic_slingshot',
  'morph_forms',
  'actor_sync',
  'tactical_map',
]);

export interface OnboardingStepDefinition {
  readonly id: OnboardingStepId;
  readonly plainText: string;
  readonly html: string;
  readonly touchHtml: string;
  readonly accent: string;
}

export const ONBOARDING_STEPS: Readonly<Record<OnboardingStepId, OnboardingStepDefinition>> =
  Object.freeze({
    drive_boost: {
      id: 'drive_boost',
      plainText: 'WASD Drive · SHIFT Boost · Scroll 1P↔3P',
      html: '<kbd class="gvec-onb-key">WASD</kbd> Drive <span class="gvec-onb-sep">·</span> <kbd class="gvec-onb-key">SHIFT</kbd> Boost <span class="gvec-onb-sep">·</span> <kbd class="gvec-onb-key">SCROLL</kbd> 1P↔3P',
      touchHtml: 'Stick Drive <span class="gvec-onb-sep">·</span> <span class="gvec-onb-em-cyan">BOOST</span> Overdrive <span class="gvec-onb-sep">·</span> Pinch 1P↔3P',
      accent: '#2cf6ff',
    },
    mirror_ricochet: {
      id: 'mirror_ricochet',
      plainText: 'LMB Fire · TAB Lock · Bank shots off Chrome Mirrors (+25%)',
      html: '<kbd class="gvec-onb-key">LMB</kbd> Fire <span class="gvec-onb-sep">·</span> <kbd class="gvec-onb-key">TAB</kbd> Lock <span class="gvec-onb-sep">·</span> Bank shots off <span class="gvec-onb-em-chrome">Chrome Mirrors (+25%)</span>',
      touchHtml: 'Tap FIRE <span class="gvec-onb-sep">·</span> LOCK Target <span class="gvec-onb-sep">·</span> Bank off <span class="gvec-onb-em-chrome">Chrome Mirrors (+25%)</span>',
      accent: '#e8f7ff',
    },
    elastic_slingshot: {
      id: 'elastic_slingshot',
      plainText: 'Slam Emerald Repulse Bumpers for zero-Energy overspeed',
      html: 'Slam <span class="gvec-onb-em-emerald">Emerald Repulse Bumpers</span> for zero-Energy overspeed',
      touchHtml: 'Slam <span class="gvec-onb-em-emerald">Emerald Repulse Bumpers</span> for zero-Energy overspeed',
      accent: '#24ff9e',
    },
    morph_forms: {
      id: 'morph_forms',
      plainText: 'Press [1–4] to Morph · Absorb glowing Relic Shrines to unlock',
      html: 'Press <kbd class="gvec-onb-key">1–4</kbd> to Morph <span class="gvec-onb-sep">·</span> Absorb glowing <span class="gvec-onb-em-gold">Relic Shrines</span> to unlock',
      touchHtml: 'Tap Form Strip to Morph <span class="gvec-onb-sep">·</span> Absorb <span class="gvec-onb-em-gold">Relic Shrines</span> to unlock',
      accent: '#ffbe2e',
    },
    actor_sync: {
      id: 'actor_sync',
      plainText: 'Press [E] near Builders or Relay Gates to Sync & Overcharge',
      html: 'Press <kbd class="gvec-onb-key">E</kbd> near Builders or Relay Gates to <span class="gvec-onb-em-cyan">Sync &amp; Overcharge</span>',
      touchHtml: 'Tap <span class="gvec-onb-em-cyan">SYNC</span> near Builders or Relay Gates to Overcharge',
      accent: '#2cf6ff',
    },
    tactical_map: {
      id: 'tactical_map',
      plainText: 'Press [M] for Tactical Map · Press [H] for Field Guide',
      html: 'Press <kbd class="gvec-onb-key">M</kbd> for Tactical Map <span class="gvec-onb-sep">·</span> Press <kbd class="gvec-onb-key">H</kbd> for Field Guide',
      touchHtml: 'Tap <span class="gvec-onb-em-cyan">MAP</span> for World Atlas <span class="gvec-onb-sep">·</span> <span class="gvec-onb-em-cyan">GUIDE</span> for Codex',
      accent: '#2cf6ff',
    },
  });

export interface OnboardingStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface OnboardingContext {
  readonly elapsedPlaySec: number;
  readonly speed: number;
  readonly boosting: boolean;
  readonly cameraZoomChanged: boolean;
  readonly activeFormId: string;
  readonly unlockedFormCount: number;
  readonly nearMirrorMonolith: boolean;
  readonly nearElasticBumper: boolean;
  readonly nearRelicShrine: boolean;
  readonly nearFriendlyActorOrGate: boolean;
  readonly modalOpen: boolean;
  readonly bannerActive?: boolean;
}

export interface OnboardingGuideCallbacks {
  onOpenFieldGuide?: () => void;
  onDismiss?: () => void;
  onUiInteract?: () => void;
}

interface PersistedOnboardingState {
  completed?: unknown;
  dismissed?: unknown;
}

const VALID_STEP_SET: ReadonlySet<string> = new Set<string>(ONBOARDING_STEP_ORDER);

function isValidStepId(value: unknown): value is OnboardingStepId {
  return typeof value === 'string' && VALID_STEP_SET.has(value);
}

function resolveDefaultStorage(): OnboardingStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted window storage
  }
  try {
    const candidate = (globalThis as { localStorage?: OnboardingStorageLike }).localStorage;
    if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      return candidate;
    }
  } catch {
    // Ignore restricted global storage
  }
  return null;
}

/**
 * Persistent localStorage-backed spatial onboarding tracker.
 * Safe no-op in headless Node environments when localStorage is unavailable.
 */
export class OnboardingStore {
  private readonly completed = new Set<OnboardingStepId>();
  private _dismissed = false;
  private readonly storageOverride: OnboardingStorageLike | null | undefined;

  constructor(storage?: OnboardingStorageLike | null) {
    this.storageOverride = storage;
    this.loadFromStorage();
  }

  get dismissed(): boolean {
    return this._dismissed;
  }

  isDismissed(): boolean {
    return this._dismissed;
  }

  isCompleted(id: OnboardingStepId): boolean {
    return this.completed.has(id);
  }

  /**
   * Marks a step completed. Returns true on first completion and persists.
   */
  complete(id: OnboardingStepId): boolean {
    if (this.completed.has(id)) return false;
    this.completed.add(id);
    this.saveToStorage();
    return true;
  }

  isAllCompleted(): boolean {
    return this.completed.size >= ONBOARDING_STEP_ORDER.length;
  }

  dismiss(): void {
    if (this._dismissed) return;
    this._dismissed = true;
    this.saveToStorage();
  }

  /**
   * Clears all completed steps and dismissal state so onboarding cues replay from step 1.
   */
  replay(): void {
    this.completed.clear();
    this._dismissed = false;
    this.saveToStorage();
  }

  getCompletedCount(): number {
    return this.completed.size;
  }

  getTotalCount(): number {
    return ONBOARDING_STEP_ORDER.length;
  }

  getCompletedSteps(): readonly OnboardingStepId[] {
    return ONBOARDING_STEP_ORDER.filter((id) => this.completed.has(id));
  }

  private getStorage(): OnboardingStorageLike | null {
    if (this.storageOverride !== undefined) return this.storageOverride;
    return resolveDefaultStorage();
  }

  private loadFromStorage(): void {
    try {
      const storage = this.getStorage();
      if (!storage) return;
      const raw = storage.getItem(ONBOARDING_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PersistedOnboardingState | null;
      if (!parsed || typeof parsed !== 'object') return;
      if (Array.isArray(parsed.completed)) {
        for (const item of parsed.completed) {
          if (isValidStepId(item)) {
            this.completed.add(item);
          }
        }
      }
      if (typeof parsed.dismissed === 'boolean') {
        this._dismissed = parsed.dismissed;
      }
    } catch {
      // Ignore corrupt or inaccessible storage cleanly
    }
  }

  private saveToStorage(): void {
    try {
      const storage = this.getStorage();
      if (!storage) return;
      const payload = {
        completed: this.getCompletedSteps(),
        dismissed: this._dismissed,
      };
      storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}

/**
 * Resolves the highest-priority contextual onboarding cue for the current world snapshot.
 * Baseline movement (`drive_boost`) always leads until completed so spawn never jumps ahead
 * to `[E] Sync`; afterwards spatial proximity cues surface ahead of remaining sequential tips.
 */
export function selectOnboardingStep(
  store: OnboardingStore,
  ctx: OnboardingContext,
): OnboardingStepId | null {
  if (ctx.modalOpen || ctx.bannerActive || store.isDismissed() || store.isAllCompleted()) {
    return null;
  }

  // 1. Baseline drive & boost ALWAYS takes top priority until completed
  if (!store.isCompleted('drive_boost')) {
    return 'drive_boost';
  }

  // 2. Immediate spatial proximity triggers once baseline controls are learned
  if (ctx.nearElasticBumper && !store.isCompleted('elastic_slingshot')) {
    return 'elastic_slingshot';
  }
  if (ctx.nearFriendlyActorOrGate && !store.isCompleted('actor_sync')) {
    return 'actor_sync';
  }
  if ((ctx.nearRelicShrine || ctx.unlockedFormCount > 1) && !store.isCompleted('morph_forms')) {
    return 'morph_forms';
  }
  if (ctx.nearMirrorMonolith && !store.isCompleted('mirror_ricochet')) {
    return 'mirror_ricochet';
  }

  // 3. Remaining sequential baseline progression
  if (!store.isCompleted('mirror_ricochet')) {
    return 'mirror_ricochet';
  }

  // 4. Tactical map & Field Guide cue once baseline cues have settled
  if (!store.isCompleted('tactical_map')) {
    return 'tactical_map';
  }

  return null;
}

const ONBOARDING_STYLE_ID = 'glow-onboarding-guide-styles';

const ONBOARDING_CSS = /* css */ `
.gvec-onb-banner {
  position: fixed;
  top: calc(56px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  max-width: min(700px, calc(100vw - 400px));
  width: max-content;
  z-index: 26;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 9px 4px 7px;
  background:
    linear-gradient(90deg, rgba(44, 246, 255, 0.08), rgba(5, 11, 22, 0.86) 28%, rgba(5, 11, 22, 0.88)),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.88));
  border: 1px solid var(--onb-accent, var(--gvec-border, rgba(44, 246, 255, 0.42)));
  clip-path: var(--gvec-chamfer-sm, polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px));
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    0 6px 24px rgba(0, 0, 0, 0.52),
    0 0 14px rgba(44, 246, 255, 0.14);
  color: var(--gvec-text, #e6f6ff);
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.5px;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: auto;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.gvec-onb-banner.hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) translateY(-6px);
}

body.glow-touch-active .gvec-onb-banner,
.gvec-onb-banner.glow-touch-active {
  max-width: min(620px, calc(100vw - 340px));
}
body.glow-touch-active .gvec-onb-banner .glow-kbd-hint,
.gvec-onb-banner.glow-touch-active .glow-kbd-hint {
  display: none !important;
}

@media (max-width: 960px) {
  .gvec-onb-banner,
  body.glow-touch-active .gvec-onb-banner,
  .gvec-onb-banner.glow-touch-active {
    top: calc(102px + env(safe-area-inset-top, 0px));
    max-width: calc(100vw - 24px);
  }
}

.gvec-onb-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  background: rgba(8, 22, 38, 0.88);
  border: 1px solid var(--onb-accent, var(--gvec-cyan, #2cf6ff));
  clip-path: var(--gvec-chamfer-sm, polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px));
  color: var(--onb-accent, var(--gvec-cyan, #2cf6ff));
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  flex-shrink: 0;
}

.gvec-onb-text {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--gvec-text, #e6f6ff);
  font-size: 11px;
  letter-spacing: 0.02em;
}

.gvec-onb-key {
  display: inline-block;
  padding: 1px 5px;
  margin: 0 1px;
  background: rgba(44, 246, 255, 0.14);
  border: 1px solid rgba(44, 246, 255, 0.46);
  color: #ffffff;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  vertical-align: baseline;
}

.gvec-onb-sep {
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.52));
  margin: 0 3px;
}

.gvec-onb-em-chrome {
  color: #e8f7ff;
  font-weight: 600;
  text-shadow: 0 0 8px rgba(232, 247, 255, 0.45);
}

.gvec-onb-em-emerald {
  color: #24ff9e;
  font-weight: 600;
  text-shadow: 0 0 8px rgba(36, 255, 158, 0.42);
}

.gvec-onb-em-gold {
  color: #ffbe2e;
  font-weight: 600;
}

.gvec-onb-em-cyan {
  color: #2cf6ff;
  font-weight: 600;
}

.gvec-onb-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 2px;
  padding-left: 7px;
  border-left: 1px solid rgba(148, 200, 232, 0.18);
  flex-shrink: 0;
}

.gvec-onb-link {
  appearance: none;
  -webkit-appearance: none;
  padding: 2px 6px;
  background: rgba(44, 246, 255, 0.08);
  border: 1px solid rgba(44, 246, 255, 0.34);
  clip-path: var(--gvec-chamfer-sm, polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px));
  color: var(--gvec-cyan, #2cf6ff);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gvec-onb-link:hover,
.gvec-onb-link:focus-visible {
  background: rgba(44, 246, 255, 0.22);
  border-color: var(--gvec-cyan, #2cf6ff);
  color: #ffffff;
}

.gvec-onb-dismiss {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  background: rgba(8, 16, 30, 0.72);
  border: 1px solid rgba(148, 200, 232, 0.26);
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.72));
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gvec-onb-dismiss:hover,
.gvec-onb-dismiss:focus-visible {
  background: rgba(255, 62, 165, 0.18);
  border-color: var(--gvec-magenta, #ff3ea5);
  color: #ffffff;
}
`;

/**
 * Pure DOM Vector UI micro-banner positioned cleanly above the bottom-center Form Strip.
 * Safe no-op in headless Node environments without `document`.
 */
export class OnboardingGuideOverlay {
  private readonly store: OnboardingStore;
  private readonly callbacks: OnboardingGuideCallbacks;
  private readonly root: HTMLDivElement | null = null;
  private readonly pillEl: HTMLSpanElement | null = null;
  private readonly textEl: HTMLSpanElement | null = null;

  private _visible = true;
  private _touchActive = false;
  private _activeStep: OnboardingStepId | null = null;
  private lastCtx: OnboardingContext | null = null;
  private renderedStep: OnboardingStepId | null = null;
  private renderedCount = -1;
  private renderedTouchActive = false;

  constructor(
    container: HTMLElement | null,
    store: OnboardingStore = new OnboardingStore(),
    callbacks: OnboardingGuideCallbacks = {},
  ) {
    this.store = store;
    this.callbacks = callbacks;

    if (typeof document !== 'undefined' && container) {
      injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
      injectStyleOnce(ONBOARDING_STYLE_ID, ONBOARDING_CSS);

      const root = document.createElement('div');
      root.className = 'gvec-onb-banner hidden';
      root.dataset['ref'] = 'onboardingGuide';
      root.setAttribute('role', 'status');
      root.setAttribute('aria-live', 'polite');
      root.innerHTML = /* html */ `
        <span class="gvec-onb-pill" data-ref="stepPill">GUIDE 1/6</span>
        <span class="gvec-onb-text" data-ref="stepText"></span>
        <span class="gvec-onb-actions">
          <button type="button" class="gvec-onb-link" data-action="field-guide"><span class="glow-kbd-hint">[H] </span>FIELD GUIDE</button>
          <button type="button" class="gvec-onb-dismiss" data-action="dismiss" aria-label="Dismiss Onboarding Hints" title="Dismiss Hints">&#10005;</button>
        </span>
      `;
      container.appendChild(root);

      this.root = root;
      this.pillEl = root.querySelector<HTMLSpanElement>('[data-ref="stepPill"]');
      this.textEl = root.querySelector<HTMLSpanElement>('[data-ref="stepText"]');

      root.querySelector<HTMLButtonElement>('[data-action="field-guide"]')?.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.callbacks.onOpenFieldGuide?.();
      });

      root.querySelector<HTMLButtonElement>('[data-action="dismiss"]')?.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.store.dismiss();
        this._activeStep = null;
        this.syncDom();
        this.callbacks.onDismiss?.();
      });
    }
  }

  get activeStep(): OnboardingStepId | null {
    return this._activeStep;
  }

  get isVisible(): boolean {
    return this._visible && this._activeStep !== null;
  }

  get onboardingStore(): OnboardingStore {
    return this.store;
  }

  /** Switches between desktop keycap cues and clean touch-native cues on tablets. */
  setTouchActive(active: boolean): void {
    const next = Boolean(active);
    if (this._touchActive === next) return;
    this._touchActive = next;
    this.root?.classList.toggle('glow-touch-active', next);
    this.syncDom();
  }

  /**
   * Updates contextual cue selection and auto-completes obvious movement/morph milestones.
   */
  update(ctx: OnboardingContext): OnboardingStepId | null {
    this.lastCtx = ctx;

    // Passive auto-completions driven directly by player context
    if (
      !this.store.isCompleted('drive_boost') &&
      ctx.boosting &&
      ctx.speed >= 16 &&
      (ctx.cameraZoomChanged || ctx.elapsedPlaySec >= 8)
    ) {
      this.store.complete('drive_boost');
    }

    if (
      !this.store.isCompleted('morph_forms') &&
      ctx.activeFormId !== '' &&
      ctx.activeFormId !== 'cycle'
    ) {
      this.store.complete('morph_forms');
    }

    this._activeStep = this._visible ? selectOnboardingStep(this.store, ctx) : null;
    this.syncDom();
    return this._activeStep;
  }

  markCompleted(id: OnboardingStepId): boolean {
    const changed = this.store.complete(id);
    if (this.lastCtx) {
      this._activeStep = this._visible ? selectOnboardingStep(this.store, this.lastCtx) : null;
    } else if (this._activeStep === id) {
      this._activeStep = null;
    }
    this.syncDom();
    return changed;
  }

  replay(): void {
    this.store.replay();
    this.renderedStep = null;
    this.renderedCount = -1;
    if (this.lastCtx) {
      this._activeStep = this._visible ? selectOnboardingStep(this.store, this.lastCtx) : null;
    }
    this.syncDom();
  }

  setVisible(visible: boolean): void {
    this._visible = visible;
    if (!visible) {
      this._activeStep = null;
    } else if (this.lastCtx) {
      this._activeStep = selectOnboardingStep(this.store, this.lastCtx);
    }
    this.syncDom();
  }

  dispose(): void {
    this.root?.remove();
  }

  private syncDom(): void {
    const root = this.root;
    if (!root) return;

    const step = this._visible ? this._activeStep : null;
    if (!step) {
      root.classList.add('hidden');
      return;
    }

    const completedCount = this.store.getCompletedCount();
    const totalCount = this.store.getTotalCount();
    const stepDisplayNum = Math.min(totalCount, completedCount + 1);

    if (
      this.renderedStep !== step ||
      this.renderedCount !== completedCount ||
      this.renderedTouchActive !== this._touchActive
    ) {
      const def = ONBOARDING_STEPS[step];
      root.style.setProperty('--onb-accent', def.accent);
      root.dataset['step'] = step;
      if (this.pillEl) {
        this.pillEl.textContent = `GUIDE ${stepDisplayNum}/${totalCount}`;
      }
      if (this.textEl) {
        this.textEl.innerHTML = this._touchActive ? def.touchHtml : def.html;
      }
      this.renderedStep = step;
      this.renderedCount = completedCount;
      this.renderedTouchActive = this._touchActive;
    }

    root.classList.remove('hidden');
  }
}
