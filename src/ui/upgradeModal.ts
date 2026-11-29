import type { GameMode, PlayerFormId } from '../player/types.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_FORM_OVERCLOCK_IDS,
  CORE_SUBROUTINES,
  FORM_OVERCLOCKS,
  MAX_CORE_SUBROUTINE_TIER,
  clampCoreTier,
  computeReactorLoad,
  createEmptyCoreTiers,
  formatCoreTierStats,
  type CoreSubroutineId,
  type FormOverclockId,
  type ReactorLoadTelemetry,
  type UpgradeStore,
} from '../player/upgradeSystem.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export interface UpgradeModalViewState {
  readonly mode: GameMode;
  readonly quanta: number;
  readonly coreTiers: Readonly<Record<CoreSubroutineId, number>>;
  readonly activeOverclocks: readonly FormOverclockId[];
  readonly unlockedForms?: readonly PlayerFormId[];
}

export interface UpgradeModalCallbacks {
  onSetCoreTier?: (id: CoreSubroutineId, tier: number) => void;
  onToggleOverclock?: (id: FormOverclockId) => void;
  onDisableAll?: () => void;
  onClose?: () => void;
  onUiInteract?: () => void;
}

export function createUpgradeModalViewState(
  store: UpgradeStore,
  mode: GameMode,
  unlockedForms?: readonly PlayerFormId[],
): UpgradeModalViewState {
  const snap = store.getModeSnapshot(mode);
  return {
    mode,
    quanta: snap.quanta,
    coreTiers: snap.coreTiers,
    activeOverclocks: snap.overclocks,
    unlockedForms,
  };
}

export const UPGRADE_MODAL_STYLE_ID = 'glow-upgrade-modal-styles';

const UPGRADE_MODAL_CSS = /* css */ `
.gvec-upg-panel {
  width: min(980px, 94vw);
  max-height: min(650px, 90vh);
  display: flex;
  flex-direction: column;
  padding: 14px 20px 13px;
}

.gvec-upg-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-upg-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.gvec-upg-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-upg-title {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-shadow: 0 0 18px rgba(44, 246, 255, 0.45);
  color: var(--gvec-text);
}

.gvec-upg-telemetry-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  background: rgba(5, 13, 26, 0.84);
  border: 1px solid rgba(44, 246, 255, 0.22);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-upg-telemetry-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-upg-mode-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  border: 1px solid rgba(44, 246, 255, 0.52);
  background: rgba(44, 246, 255, 0.12);
  color: var(--gvec-cyan);
}

.gvec-upg-mode-pill.mode-sandbox {
  border-color: rgba(36, 255, 158, 0.65);
  background: rgba(36, 255, 158, 0.14);
  color: #24ff9e;
  box-shadow: 0 0 10px rgba(36, 255, 158, 0.18);
}

.gvec-upg-mode-pill.mode-rogue {
  border-color: rgba(255, 62, 127, 0.72);
  background: rgba(255, 62, 127, 0.16);
  color: #ff6b9d;
  box-shadow: 0 0 10px rgba(255, 62, 127, 0.2);
}

.gvec-upg-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}

.gvec-upg-status-pill.status-online {
  border: 1px solid rgba(36, 255, 158, 0.65);
  background: rgba(36, 255, 158, 0.14);
  color: #7affc8;
  box-shadow: 0 0 12px rgba(36, 255, 158, 0.18);
}

.gvec-upg-status-pill.status-standby {
  border: 1px solid rgba(255, 62, 92, 0.78);
  background: rgba(255, 58, 92, 0.18);
  color: #ff8aa0;
  box-shadow: 0 0 14px rgba(255, 58, 92, 0.28);
}

.gvec-upg-quanta-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  clip-path: var(--gvec-chamfer-sm);
  border: 1px solid rgba(255, 190, 46, 0.72);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.18), rgba(255, 190, 46, 0.06));
  color: #ffd978;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  text-shadow: 0 0 10px rgba(255, 190, 46, 0.5);
}

.gvec-upg-drain-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  clip-path: var(--gvec-chamfer-sm);
  border: 1px solid rgba(44, 246, 255, 0.42);
  background: rgba(44, 246, 255, 0.08);
  color: #ccf5ff;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.gvec-upg-drain-pill.sandbox-free {
  border-color: rgba(36, 255, 158, 0.65);
  background: rgba(36, 255, 158, 0.12);
  color: #7affc8;
}

.gvec-upg-load-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  border: 1px solid rgba(44, 246, 255, 0.42);
  background: rgba(44, 246, 255, 0.1);
  color: var(--gvec-cyan);
}

.gvec-upg-load-badge.heat-idle {
  border-color: rgba(148, 200, 232, 0.28);
  background: rgba(8, 16, 30, 0.72);
  color: var(--gvec-text-dim);
}

.gvec-upg-load-badge.heat-nominal {
  border-color: rgba(44, 246, 255, 0.62);
  background: rgba(44, 246, 255, 0.14);
  color: #7bf8ff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.22);
}

.gvec-upg-load-badge.heat-elevated {
  border-color: rgba(255, 159, 46, 0.78);
  background: rgba(255, 159, 46, 0.18);
  color: #ffc56e;
  box-shadow: 0 0 14px rgba(255, 159, 46, 0.28);
}

.gvec-upg-load-badge.heat-critical {
  border-color: rgba(255, 58, 92, 0.88);
  background: rgba(255, 58, 92, 0.22);
  color: #ff7f96;
  box-shadow: 0 0 16px rgba(255, 58, 92, 0.36);
}

.gvec-upg-runtime-pill {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #e6f6ff;
}

.gvec-upg-runtime-pill.low-runtime {
  color: #ff8aa0;
  text-shadow: 0 0 10px rgba(255, 58, 92, 0.45);
}

.gvec-upg-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 6px 4px 0;
}

.gvec-upg-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr);
  gap: 14px;
  align-items: start;
}

@media (max-width: 780px) {
  .gvec-upg-grid {
    grid-template-columns: 1fr;
  }
}

.gvec-upg-col {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.gvec-upg-col .gvec-section-title {
  margin: 0 0 2px;
}

.gvec-upg-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 11px;
  background: rgba(6, 14, 28, 0.8);
  border: 1px solid rgba(148, 200, 232, 0.22);
  border-left: 3px solid var(--upg-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.gvec-upg-card.is-active {
  border-color: rgba(44, 246, 255, 0.5);
  box-shadow: inset 0 0 16px rgba(44, 246, 255, 0.08);
}

.gvec-upg-card.is-standby {
  border-color: rgba(255, 159, 46, 0.42);
  box-shadow: inset 0 0 14px rgba(255, 58, 92, 0.08);
  opacity: 0.82;
}

.gvec-upg-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.gvec-upg-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #f0fdff;
}

.gvec-upg-draw-tag {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: #ffd978;
  text-transform: uppercase;
}

.gvec-upg-pips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  letter-spacing: 0.08em;
}

.gvec-upg-pip {
  display: inline-block;
  line-height: 1;
  color: rgba(148, 200, 232, 0.34);
}

.gvec-upg-pip.filled {
  color: var(--upg-accent, var(--gvec-cyan));
  text-shadow: 0 0 8px var(--upg-accent, var(--gvec-cyan));
}

.gvec-upg-card.is-standby .gvec-upg-pip.filled {
  color: #ff9f2e;
  text-shadow: 0 0 6px rgba(255, 159, 46, 0.45);
}

.gvec-upg-tier-tag {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  margin-left: 3px;
}

.gvec-upg-stat-cur {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: #ccf5ff;
}

.gvec-upg-stat-next {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.06em;
  color: #ffd978;
}

.gvec-upg-stat-max {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: #24ff9e;
}

.gvec-upg-desc {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.5px;
  line-height: 1.3;
  color: rgba(206, 232, 248, 0.84);
}

.gvec-upg-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 1px;
}

.gvec-upg-stepper {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.gvec-upg-step-btn {
  padding: 4px 10px;
  min-width: 30px;
  font-size: 12px;
  letter-spacing: 0;
}

.gvec-upg-step-val {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #7bf8ff;
  min-width: 32px;
  text-align: center;
}

.gvec-upg-form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gvec-upg-form-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 7px;
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  border: 1px solid var(--upg-accent, var(--gvec-cyan));
  background: rgba(5, 14, 28, 0.9);
  color: var(--upg-accent, var(--gvec-cyan));
}

.gvec-upg-locked-tag {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  letter-spacing: 0.12em;
  color: rgba(255, 190, 46, 0.8);
  text-transform: uppercase;
}

.gvec-upg-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-upg-foot-hint {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
}

.gvec-upg-foot-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
`;

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function defaultViewState(): UpgradeModalViewState {
  return {
    mode: 'normal',
    quanta: 0,
    coreTiers: createEmptyCoreTiers(),
    activeOverclocks: [],
  };
}

function renderTierPips(tier: number): string {
  const t = clampCoreTier(tier);
  let html = '';
  for (let i = 1; i <= MAX_CORE_SUBROUTINE_TIER; i++) {
    const filled = i <= t;
    html += `<span class="gvec-upg-pip${filled ? ' filled' : ''}" aria-hidden="true">${filled ? '■' : '□'}</span>`;
  }
  return html;
}

function formatModePillLabel(mode: GameMode): string {
  if (mode === 'sandbox') return 'SANDBOX';
  if (mode === 'rogue') return 'ROGUE';
  return 'NORMAL';
}

function formatQuantaAmount(quanta: number): string {
  const safe = Number.isFinite(quanta) && quanta > 0 ? quanta : 0;
  if (safe === 0) return '0';
  if (safe < 10 && Math.abs(safe - Math.round(safe)) > 0.05) {
    return safe.toFixed(1);
  }
  return String(Math.floor(safe));
}

function formatRuntimeLabel(load: ReactorLoadTelemetry): string {
  if (load.runtimeSec === null) return 'RUN TIME: ∞';
  if (load.brownOut || load.runtimeSec <= 0) return 'RUN TIME: 0S';
  return `RUN TIME: ${Math.floor(load.runtimeSec)}S`;
}

function formatFooterHint(mode: GameMode, brownOut: boolean): string {
  if (mode === 'sandbox') {
    return 'SANDBOX INFINITE POWER · 0 Q/S UPKEEP WITHOUT ALTERING NORMAL SAVE';
  }
  if (brownOut) {
    return 'REACTOR IN STANDBY · ABSORB QUANTA SHARDS TO SNAP MODULES BACK ONLINE';
  }
  if (mode === 'rogue') {
    return 'ROGUE IRONMAN REACTOR · STACKING MODULES RAMPS SUPERLINEAR QUANTA DRAW';
  }
  return 'LIVE QUANTA UPKEEP · FREELY TUNE LOADOUT ANYTIME · HIGHER LOAD DRAINS FASTER';
}

const OVERCLOCK_FORM_GROUPS: readonly {
  readonly formId: PlayerFormId;
  readonly badge: string;
  readonly accent: string;
  readonly ids: readonly FormOverclockId[];
}[] = Object.freeze([
  {
    formId: 'cycle',
    badge: '[1] CYCLE',
    accent: '#2cf6ff',
    ids: ['cycle_twin_bolt', 'cycle_hardlight_wake'],
  },
  {
    formId: 'hover_prism',
    badge: '[2] PRISM',
    accent: '#c084fc',
    ids: ['prism_refraction_split'],
  },
  {
    formId: 'delta_wing',
    badge: '[3] DELTA',
    accent: '#ff9f2e',
    ids: ['delta_storm_salvo'],
  },
  {
    formId: 'siege_monolith',
    badge: '[4] SIEGE',
    accent: '#24ff9e',
    ids: ['siege_seismic_aftershock', 'siege_repulsor_nova'],
  },
]);

/**
 * Vector-styled Live Quanta-Powered Core Subroutines & Form Overclocks Modal.
 * All modules are freely stepped (`0..3`) or toggled (`OFF / ON`) anytime across all 3 modes;
 * active modules draw superlinearly scaled Quanta upkeep (`0 Q/s` in Sandbox).
 * Safe no-op in headless Node environments.
 */
export class UpgradeModal {
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly modePillEl: HTMLSpanElement | null = null;
  private readonly statusPillEl: HTMLSpanElement | null = null;
  private readonly quantaPillEl: HTMLSpanElement | null = null;
  private readonly drainPillEl: HTMLSpanElement | null = null;
  private readonly loadBadgeEl: HTMLSpanElement | null = null;
  private readonly runtimePillEl: HTMLSpanElement | null = null;
  private readonly coreListEl: HTMLDivElement | null = null;
  private readonly overclockListEl: HTMLDivElement | null = null;
  private readonly footerHintEl: HTMLDivElement | null = null;
  private readonly callbacks: UpgradeModalCallbacks;

  private _open = false;
  private viewState: UpgradeModalViewState = defaultViewState();

  constructor(container: HTMLElement | null, callbacks: UpgradeModalCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document !== 'undefined' && container) {
      injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
      injectStyleOnce(UPGRADE_MODAL_STYLE_ID, UPGRADE_MODAL_CSS);

      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = 'upgradeModal';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-label', 'Core Subroutines and Overclocks');
      backdrop.innerHTML = /* html */ `
        <div class="gvec-panel gvec-upg-panel">
          <div class="gvec-upg-head">
            <div class="gvec-upg-head-top">
              <div class="gvec-upg-title-row">
                <div class="gvec-upg-title">CORE SUBROUTINES &amp; OVERCLOCKS</div>
                <span class="gvec-upg-mode-pill" data-ref="modePill">NORMAL</span>
                <span class="gvec-upg-status-pill status-online" data-ref="statusPill">ONLINE</span>
              </div>
              <button type="button" class="gvec-icon-btn" data-action="close">B / ESC &#10005;</button>
            </div>
            <div class="gvec-upg-telemetry-bar">
              <div class="gvec-upg-telemetry-group">
                <span class="gvec-upg-quanta-pill" data-ref="quantaBadge">◈ 0 Q</span>
                <span class="gvec-upg-drain-pill" data-ref="drainBadge">DRAIN: 0.0 Q/S</span>
                <span class="gvec-upg-load-badge heat-idle" data-ref="loadBadge">LOAD ×1.00</span>
              </div>
              <span class="gvec-upg-runtime-pill" data-ref="runtimeBadge">RUN TIME: ∞</span>
            </div>
          </div>

          <div class="gvec-scroll gvec-upg-body">
            <div class="gvec-upg-grid">
              <div class="gvec-upg-col">
                <div class="gvec-section-title">Core Subroutines · Live Power Tiers 0–3</div>
                <div class="gvec-upg-col" data-ref="coreList"></div>
              </div>
              <div class="gvec-upg-col">
                <div class="gvec-section-title">Signature Form Overclocks · Live Toggles</div>
                <div class="gvec-upg-col" data-ref="overclockList"></div>
              </div>
            </div>
          </div>

          <div class="gvec-upg-foot">
            <div class="gvec-upg-foot-hint" data-ref="footerHint"></div>
            <div class="gvec-upg-foot-actions">
              <button type="button" class="gvec-btn gvec-btn-ghost" data-action="disable-all" style="padding:7px 12px;">All Off</button>
              <button type="button" class="gvec-btn" data-action="close" style="min-width:144px;padding:7px 14px;">Close [B / ESC]</button>
            </div>
          </div>
        </div>
      `;
      container.appendChild(backdrop);

      this.backdrop = backdrop;
      this.modePillEl = backdrop.querySelector('[data-ref="modePill"]');
      this.statusPillEl = backdrop.querySelector('[data-ref="statusPill"]');
      this.quantaPillEl = backdrop.querySelector('[data-ref="quantaBadge"]');
      this.drainPillEl = backdrop.querySelector('[data-ref="drainBadge"]');
      this.loadBadgeEl = backdrop.querySelector('[data-ref="loadBadge"]');
      this.runtimePillEl = backdrop.querySelector('[data-ref="runtimeBadge"]');
      this.coreListEl = backdrop.querySelector('[data-ref="coreList"]');
      this.overclockListEl = backdrop.querySelector('[data-ref="overclockList"]');
      this.footerHintEl = backdrop.querySelector('[data-ref="footerHint"]');

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          this.close();
          return;
        }
        const rawTarget = e.target as HTMLElement | null;
        const btn =
          rawTarget && typeof rawTarget.closest === 'function'
            ? rawTarget.closest<HTMLButtonElement>('button[data-action]')
            : rawTarget && rawTarget.dataset?.['action']
              ? (rawTarget as unknown as HTMLButtonElement)
              : null;
        if (!btn || btn.disabled) return;

        const action = btn.dataset['action'];
        this.callbacks.onUiInteract?.();

        if (action === 'close') {
          this.close();
        } else if (action === 'disable-all') {
          this.callbacks.onDisableAll?.();
        } else if (action === 'core-dec' || action === 'core-inc') {
          const id = btn.dataset['coreId'] as CoreSubroutineId | undefined;
          if (id && ALL_CORE_SUBROUTINE_IDS.includes(id)) {
            const cur = clampCoreTier(this.viewState.coreTiers[id] ?? 0);
            const next = clampCoreTier(cur + (action === 'core-inc' ? 1 : -1));
            this.callbacks.onSetCoreTier?.(id, next);
          }
        } else if (action === 'toggle-overclock') {
          const id = btn.dataset['overclockId'] as FormOverclockId | undefined;
          if (id && ALL_FORM_OVERCLOCK_IDS.includes(id)) {
            this.callbacks.onToggleOverclock?.(id);
          }
        }
      });

      this.render();
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  open(): void {
    this._open = true;
    this.render();
    this.backdrop?.classList.remove('hidden');
  }

  close(): void {
    if (!this._open) return;
    this._open = false;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  toggle(): boolean {
    if (this._open) this.close();
    else this.open();
    return this._open;
  }

  setViewState(state: UpgradeModalViewState): void {
    this.viewState = {
      mode: state.mode,
      quanta: Number.isFinite(state.quanta) && state.quanta > 0 ? state.quanta : 0,
      coreTiers: {
        flux_capacitor: clampCoreTier(state.coreTiers.flux_capacitor ?? 0),
        prism_resonance: clampCoreTier(state.coreTiers.prism_resonance ?? 0),
        kinetic_overdrive: clampCoreTier(state.coreTiers.kinetic_overdrive ?? 0),
        aegis_lattice: clampCoreTier(state.coreTiers.aegis_lattice ?? 0),
      },
      activeOverclocks: [...state.activeOverclocks],
      unlockedForms: state.unlockedForms ? [...state.unlockedForms] : undefined,
    };
    this.render();
  }

  private render(): void {
    if (!this.backdrop) return;
    const state = this.viewState;
    const isSandbox = state.mode === 'sandbox';
    const load = computeReactorLoad(
      {
        quanta: state.quanta,
        coreTiers: state.coreTiers,
        overclocks: [...state.activeOverclocks],
      },
      state.mode,
    );

    if (this.modePillEl) {
      this.modePillEl.textContent = formatModePillLabel(state.mode);
      this.modePillEl.className = `gvec-upg-mode-pill mode-${state.mode}`;
    }

    if (this.statusPillEl) {
      this.statusPillEl.textContent = load.brownOut ? 'STANDBY (NO QUANTA)' : 'ONLINE';
      this.statusPillEl.className = load.brownOut
        ? 'gvec-upg-status-pill status-standby'
        : 'gvec-upg-status-pill status-online';
    }

    if (this.quantaPillEl) {
      this.quantaPillEl.textContent = `◈ ${formatQuantaAmount(state.quanta)} Q`;
    }

    if (this.drainPillEl) {
      this.drainPillEl.textContent = isSandbox
        ? 'SANDBOX · 0 Q/S'
        : `DRAIN: ${load.drainPerSec.toFixed(1)} Q/S`;
      this.drainPillEl.className = isSandbox
        ? 'gvec-upg-drain-pill sandbox-free'
        : 'gvec-upg-drain-pill';
    }

    if (this.loadBadgeEl) {
      this.loadBadgeEl.textContent = `LOAD ×${load.loadMultiplier.toFixed(2)}`;
      this.loadBadgeEl.className = `gvec-upg-load-badge heat-${load.heatLevel}`;
    }

    if (this.runtimePillEl) {
      this.runtimePillEl.textContent = formatRuntimeLabel(load);
      const isLow = load.runtimeSec !== null && load.runtimeSec <= 15;
      this.runtimePillEl.className = isLow
        ? 'gvec-upg-runtime-pill low-runtime'
        : 'gvec-upg-runtime-pill';
    }

    if (this.footerHintEl) {
      this.footerHintEl.textContent = formatFooterHint(state.mode, load.brownOut);
    }

    if (this.coreListEl) {
      this.coreListEl.innerHTML = ALL_CORE_SUBROUTINE_IDS.map((id) => {
        const def = CORE_SUBROUTINES[id];
        const tier = clampCoreTier(state.coreTiers[id] ?? 0);
        const maxed = tier >= MAX_CORE_SUBROUTINE_TIER;
        const standby = tier > 0 && load.brownOut;
        const cardClass = standby
          ? 'gvec-upg-card is-standby'
          : tier > 0
            ? 'gvec-upg-card is-active'
            : 'gvec-upg-card';

        const curPreview = formatCoreTierStats(id, tier);
        const nextHtml = maxed
          ? '<div class="gvec-upg-stat-max">PEAK TIER SELECTED</div>'
          : `<div class="gvec-upg-stat-next">NEXT T${tier + 1}: ${escapeText(formatCoreTierStats(id, tier + 1))}</div>`;
        const drawLabel = isSandbox
          ? '0 Q/S'
          : `${(tier * def.drawPerTier).toFixed(2)} Q/S BASE (${def.drawPerTier.toFixed(2)}/T)`;

        return /* html */ `
          <div class="${cardClass}" style="--upg-accent:${def.accentColor};" data-core-card="${id}">
            <div class="gvec-upg-card-top">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <div class="gvec-upg-name">${escapeText(def.name)}</div>
                <span class="gvec-upg-draw-tag">${drawLabel}</span>
              </div>
              <div class="gvec-upg-pips" aria-label="Tier ${tier} of ${MAX_CORE_SUBROUTINE_TIER}">
                ${renderTierPips(tier)}
                <span class="gvec-upg-tier-tag">T${tier}/${MAX_CORE_SUBROUTINE_TIER}</span>
              </div>
            </div>
            <div class="gvec-upg-stat-cur">${escapeText(curPreview)}</div>
            ${nextHtml}
            <div class="gvec-upg-card-foot">
              <div class="gvec-upg-desc">${escapeText(def.summary)}</div>
              <div class="gvec-upg-stepper" aria-label="${escapeText(def.name)} Power Tier Stepper">
                <button type="button" class="gvec-btn gvec-btn-ghost gvec-upg-step-btn" data-action="core-dec" data-core-id="${id}"${tier <= 0 ? ' disabled' : ''}>−</button>
                <span class="gvec-upg-step-val">T${tier}/3</span>
                <button type="button" class="gvec-btn gvec-upg-step-btn" data-action="core-inc" data-core-id="${id}"${maxed ? ' disabled' : ''}>+</button>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    if (this.overclockListEl) {
      const unlockedSet = state.unlockedForms ? new Set<PlayerFormId>(state.unlockedForms) : null;

      this.overclockListEl.innerHTML = OVERCLOCK_FORM_GROUPS.map((group) => {
        const formLocked =
          !isSandbox && unlockedSet !== null && !unlockedSet.has(group.formId);

        const cardsHtml = group.ids
          .map((id) => {
            const def = FORM_OVERCLOCKS[id];
            const enabled = state.activeOverclocks.includes(id);
            const standby = enabled && load.brownOut;
            const cardClass = standby
              ? 'gvec-upg-card is-standby'
              : enabled
                ? 'gvec-upg-card is-active'
                : 'gvec-upg-card';
            const drawLabel = isSandbox ? '0 Q/S' : `${def.baseDraw.toFixed(2)} Q/S BASE`;

            return /* html */ `
              <div class="${cardClass}" style="--upg-accent:${group.accent};" data-overclock-card="${id}">
                <div class="gvec-upg-card-top">
                  <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                    <span class="gvec-upg-form-badge">${escapeText(group.badge)}</span>
                    <span class="gvec-upg-name">${escapeText(def.name)}</span>
                    <span class="gvec-upg-draw-tag">${drawLabel}</span>
                  </div>
                  ${formLocked ? '<span class="gvec-upg-locked-tag">FORM LOCKED</span>' : ''}
                </div>
                <div class="gvec-upg-card-foot">
                  <div class="gvec-upg-desc">${escapeText(def.description)}</div>
                  <button type="button" class="gvec-toggle${enabled ? ' on' : ''}" data-action="toggle-overclock" data-overclock-id="${id}">
                    <span data-label>${enabled ? 'ON' : 'OFF'}</span><span class="gvec-toggle-pip"></span>
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

        return `<div class="gvec-upg-form-group" data-form-group="${group.formId}">${cardsHtml}</div>`;
      }).join('');
    }
  }

  dispose(): void {
    this._open = false;
    this.backdrop?.remove();
  }
}
