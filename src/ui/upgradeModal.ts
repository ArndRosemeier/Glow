import type { GameMode, PlayerFormId } from '../player/types.ts';
import {
  ALL_CORE_SUBROUTINE_IDS,
  ALL_FORM_OVERCLOCK_IDS,
  CORE_SUBROUTINES,
  DEFAULT_UNLOCKED_CORE_TIER,
  FIELD_REPAIR_QUANTA_COST,
  FORM_OVERCLOCKS,
  MAX_CORE_SUBROUTINE_TIER,
  OVERCLOCK_UNLOCK_COST,
  OVERDRIVE_QUANTA_COST,
  clampCoreTier,
  createDefaultUnlockedCoreTiers,
  createEmptyCoreTiers,
  formatCoreTierStats,
  getCoreTierUnlockCost,
  type CoreSubroutineId,
  type FormOverclockId,
  type UpgradeStore,
} from '../player/upgradeSystem.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
} from './designTokens.ts';
import { BaseModal } from './baseModal.ts';

export interface UpgradeModalViewState {
  readonly mode: GameMode;
  readonly quanta: number;
  readonly coreTiers: Readonly<Record<CoreSubroutineId, number>>;
  readonly activeOverclocks: readonly FormOverclockId[];
  readonly unlockedCoreTiers?: Readonly<Record<CoreSubroutineId, number>>;
  readonly unlockedOverclocks?: readonly FormOverclockId[];
  readonly unlockedForms?: readonly PlayerFormId[];
  readonly overdriveActive?: boolean;
  readonly overdriveRemainingSec?: number;
  readonly overdriveCooldownSec?: number;
  readonly repairCooldownSec?: number;
}

export interface UpgradeModalCallbacks {
  onSetCoreTier?: (id: CoreSubroutineId, tier: number) => void;
  onUnlockCoreTier?: (id: CoreSubroutineId, tier: number) => void;
  onToggleOverclock?: (id: FormOverclockId) => void;
  onUnlockOverclock?: (id: FormOverclockId) => void;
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
  const od = store.getOverdriveState(mode);
  const repair = store.getFieldRepairState(mode, 50, 100);
  return {
    mode,
    quanta: snap.quanta,
    coreTiers: snap.coreTiers,
    activeOverclocks: snap.overclocks,
    unlockedCoreTiers: snap.unlockedCoreTiers,
    unlockedOverclocks: snap.unlockedOverclocks,
    unlockedForms,
    overdriveActive: od.active,
    overdriveRemainingSec: od.remainingSec,
    overdriveCooldownSec: od.cooldownSec,
    repairCooldownSec: repair.cooldownSec,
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

.gvec-upg-status-pill.status-overdrive {
  border: 1px solid rgba(255, 190, 46, 0.85);
  background: linear-gradient(90deg, rgba(255, 190, 46, 0.24), rgba(44, 246, 255, 0.2));
  color: #ffe38f;
  box-shadow: 0 0 14px rgba(255, 190, 46, 0.32);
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

.gvec-upg-ability-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  clip-path: var(--gvec-chamfer-sm);
  border: 1px solid rgba(44, 246, 255, 0.45);
  background: rgba(44, 246, 255, 0.09);
  color: #ccf5ff;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}

.gvec-upg-ability-pill.is-overdrive {
  border-color: rgba(255, 190, 46, 0.78);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.22), rgba(44, 246, 255, 0.12));
  color: #ffe699;
}

.gvec-upg-ability-pill.is-repair {
  border-color: rgba(36, 255, 158, 0.56);
  background: rgba(36, 255, 158, 0.11);
  color: #88ffd0;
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
  gap: 4px;
  padding: 7px 10px;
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

.gvec-upg-card.is-locked-mod {
  border-color: rgba(255, 190, 46, 0.28);
  background: rgba(5, 12, 24, 0.72);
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
  font-size: 8.5px;
  letter-spacing: 0.1em;
  color: #7affc8;
  text-transform: uppercase;
}

.gvec-upg-draw-tag.is-cost {
  color: #ffd978;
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

.gvec-upg-pip.locked {
  color: rgba(255, 190, 46, 0.32);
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
  line-height: 1.28;
  color: rgba(206, 232, 248, 0.84);
}

.gvec-upg-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 1px;
  flex-wrap: nowrap;
}
.gvec-upg-card-foot .gvec-upg-desc {
  flex: 1;
  min-width: 0;
}
.gvec-upg-card-foot > button {
  flex-shrink: 0;
}

.gvec-upg-tier-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.gvec-upg-tier-btn {
  padding: 4px 8px;
  min-width: 28px;
  font-size: 9.5px;
  letter-spacing: 0.08em;
}

.gvec-upg-tier-btn.is-selected {
  border-color: var(--upg-accent, var(--gvec-cyan));
  background: rgba(44, 246, 255, 0.24);
  color: #ffffff;
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.32);
}

.gvec-upg-unlock-btn {
  padding: 4px 9px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}

.gvec-upg-unlock-btn.is-affordable {
  border-color: rgba(255, 190, 46, 0.92);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.34), rgba(44, 246, 255, 0.14));
  color: #fff2be;
  box-shadow: 0 0 12px rgba(255, 190, 46, 0.35);
}

.gvec-upg-unlock-btn.is-unaffordable {
  border-color: rgba(148, 200, 232, 0.22);
  background: rgba(8, 16, 30, 0.65);
  color: rgba(162, 194, 218, 0.45);
  opacity: 0.62;
  cursor: not-allowed;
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
    unlockedCoreTiers: createDefaultUnlockedCoreTiers(DEFAULT_UNLOCKED_CORE_TIER),
    unlockedOverclocks: [],
  };
}

function renderTierPips(tier: number, unlockedTier: number): string {
  const t = clampCoreTier(tier);
  const maxUnlocked = Math.max(DEFAULT_UNLOCKED_CORE_TIER, clampCoreTier(unlockedTier));
  let html = '';
  for (let i = 1; i <= MAX_CORE_SUBROUTINE_TIER; i++) {
    const filled = i <= t;
    const locked = i > maxUnlocked;
    const cls = filled
      ? 'gvec-upg-pip filled'
      : locked
        ? 'gvec-upg-pip locked'
        : 'gvec-upg-pip';
    const glyph = filled ? '■' : locked ? '◇' : '□';
    html += `<span class="${cls}" aria-hidden="true">${glyph}</span>`;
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

function formatFooterHint(mode: GameMode): string {
  if (mode === 'sandbox') {
    return 'SANDBOX INFINITE POWER · ALL TIER 3 CORES & OVERCLOCKS UNLOCKED AT 0 Q';
  }
  if (mode === 'rogue') {
    return 'ROGUE IRONMAN · PERMANENT RUN UNLOCKS · 0 Q/S PASSIVE DRAIN · SPEND QUANTA ON OVERDRIVE & REPAIR';
  }
  return 'PERMANENT QUANTA UNLOCKS · 0 Q/S PASSIVE DRAIN · TOGGLE UNLOCKED MODS FREELY ANYTIME';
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
 * Vector-styled Permanent Unlock & Free Toggle Core Subroutines & Form Overclocks Modal.
 * - Core Subroutines: T1 unlocked at `0 Q`, T2 unlocks permanently for `140 Q`, T3 for `300 Q`.
 * - Form Overclocks: permanently unlock for `180 Q`, then toggle `ACTIVE / OFF` for `0 Q/s`.
 * - Sandbox mode: all T3 cores and all 6 overclocks unlocked at `0 Q`.
 * Safe no-op in headless Node environments.
 */
export class UpgradeModal extends BaseModal {
  private readonly modePillEl: HTMLSpanElement | null = null;
  private readonly statusPillEl: HTMLSpanElement | null = null;
  private readonly quantaPillEl: HTMLSpanElement | null = null;
  private readonly overdriveBadgeEl: HTMLSpanElement | null = null;
  private readonly repairBadgeEl: HTMLSpanElement | null = null;
  private readonly coreListEl: HTMLDivElement | null = null;
  private readonly overclockListEl: HTMLDivElement | null = null;
  private readonly footerHintEl: HTMLDivElement | null = null;
  private readonly callbacks: UpgradeModalCallbacks;

  private viewState: UpgradeModalViewState = defaultViewState();

  constructor(container: HTMLElement | null, callbacks: UpgradeModalCallbacks = {}) {
    super();
    this.callbacks = callbacks;

    const backdrop = this.mountModal(container, {
      ref: 'upgradeModal',
      ariaLabel: 'Core Subroutines and Overclocks',
      styles: [
        [GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS],
        [UPGRADE_MODAL_STYLE_ID, UPGRADE_MODAL_CSS],
      ],
      markup: /* html */ `
        <div class="gvec-panel gvec-upg-panel">
          <div class="gvec-upg-head">
            <div class="gvec-upg-head-top">
              <div class="gvec-upg-title-row">
                <div class="gvec-upg-title">CORE SUBROUTINES &amp; OVERCLOCKS</div>
                <span class="gvec-upg-mode-pill" data-ref="modePill">NORMAL</span>
                <span class="gvec-upg-status-pill status-online" data-ref="statusPill">0 Q/S PASSIVE</span>
              </div>
              <button type="button" class="gvec-icon-btn" data-action="close">B / ESC &#10005;</button>
            </div>
            <div class="gvec-upg-telemetry-bar">
              <div class="gvec-upg-telemetry-group">
                <span class="gvec-upg-quanta-pill" data-ref="quantaBadge">◈ QUANTA RESERVE: 0 Q</span>
                <span class="gvec-upg-ability-pill is-overdrive" data-ref="overdriveBadge">OVERDRIVE [V]: 80 Q</span>
                <span class="gvec-upg-ability-pill is-repair" data-ref="repairBadge">REPAIR [G]: 60 Q</span>
              </div>
            </div>
          </div>

          <div class="gvec-scroll gvec-upg-body">
            <div class="gvec-upg-grid">
              <div class="gvec-upg-col">
                <div class="gvec-section-title">Core Subroutines · Unlock &amp; Free Equip (T1–T3)</div>
                <div class="gvec-upg-col" data-ref="coreList"></div>
              </div>
              <div class="gvec-upg-col">
                <div class="gvec-section-title">Signature Form Overclocks · Permanent Unlocks</div>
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
      `,
      onClose: callbacks.onClose,
    });

    if (backdrop) {
      this.modePillEl = backdrop.querySelector('[data-ref="modePill"]');
      this.statusPillEl = backdrop.querySelector('[data-ref="statusPill"]');
      this.quantaPillEl = backdrop.querySelector('[data-ref="quantaBadge"]');
      this.overdriveBadgeEl = backdrop.querySelector('[data-ref="overdriveBadge"]');
      this.repairBadgeEl = backdrop.querySelector('[data-ref="repairBadge"]');
      this.coreListEl = backdrop.querySelector('[data-ref="coreList"]');
      this.overclockListEl = backdrop.querySelector('[data-ref="overclockList"]');
      this.footerHintEl = backdrop.querySelector('[data-ref="footerHint"]');

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) return;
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
        } else if (action === 'core-set-tier') {
          const id = btn.dataset['coreId'] as CoreSubroutineId | undefined;
          const tier = Number(btn.dataset['tier']);
          if (id && ALL_CORE_SUBROUTINE_IDS.includes(id) && Number.isFinite(tier)) {
            this.callbacks.onSetCoreTier?.(id, clampCoreTier(tier));
          }
        } else if (action === 'core-unlock') {
          const id = btn.dataset['coreId'] as CoreSubroutineId | undefined;
          const tier = Number(btn.dataset['tier']);
          if (id && ALL_CORE_SUBROUTINE_IDS.includes(id) && Number.isFinite(tier)) {
            const clamped = clampCoreTier(tier);
            if (this.callbacks.onUnlockCoreTier) {
              this.callbacks.onUnlockCoreTier(id, clamped);
            } else {
              this.callbacks.onSetCoreTier?.(id, clamped);
            }
          }
        } else if (action === 'core-dec' || action === 'core-inc') {
          const id = btn.dataset['coreId'] as CoreSubroutineId | undefined;
          if (id && ALL_CORE_SUBROUTINE_IDS.includes(id)) {
            const cur = clampCoreTier(this.viewState.coreTiers[id] ?? 0);
            const next = clampCoreTier(cur + (action === 'core-inc' ? 1 : -1));
            this.callbacks.onSetCoreTier?.(id, next);
          }
        } else if (action === 'unlock-overclock') {
          const id = btn.dataset['overclockId'] as FormOverclockId | undefined;
          if (id && ALL_FORM_OVERCLOCK_IDS.includes(id)) {
            if (this.callbacks.onUnlockOverclock) {
              this.callbacks.onUnlockOverclock(id);
            } else {
              this.callbacks.onToggleOverclock?.(id);
            }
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

  override open(): void {
    this.render();
    super.open();
  }

  setViewState(state: UpgradeModalViewState): void {
    const isSandbox = state.mode === 'sandbox';
    const coreTiers: Record<CoreSubroutineId, number> = {
      flux_capacitor: clampCoreTier(state.coreTiers.flux_capacitor ?? 0),
      prism_resonance: clampCoreTier(state.coreTiers.prism_resonance ?? 0),
      kinetic_overdrive: clampCoreTier(state.coreTiers.kinetic_overdrive ?? 0),
      aegis_lattice: clampCoreTier(state.coreTiers.aegis_lattice ?? 0),
    };
    const unlockedCoreTiers: Record<CoreSubroutineId, number> = isSandbox
      ? createDefaultUnlockedCoreTiers(MAX_CORE_SUBROUTINE_TIER)
      : {
          flux_capacitor: Math.max(
            DEFAULT_UNLOCKED_CORE_TIER,
            clampCoreTier(state.unlockedCoreTiers?.flux_capacitor ?? DEFAULT_UNLOCKED_CORE_TIER),
            coreTiers.flux_capacitor,
          ),
          prism_resonance: Math.max(
            DEFAULT_UNLOCKED_CORE_TIER,
            clampCoreTier(state.unlockedCoreTiers?.prism_resonance ?? DEFAULT_UNLOCKED_CORE_TIER),
            coreTiers.prism_resonance,
          ),
          kinetic_overdrive: Math.max(
            DEFAULT_UNLOCKED_CORE_TIER,
            clampCoreTier(state.unlockedCoreTiers?.kinetic_overdrive ?? DEFAULT_UNLOCKED_CORE_TIER),
            coreTiers.kinetic_overdrive,
          ),
          aegis_lattice: Math.max(
            DEFAULT_UNLOCKED_CORE_TIER,
            clampCoreTier(state.unlockedCoreTiers?.aegis_lattice ?? DEFAULT_UNLOCKED_CORE_TIER),
            coreTiers.aegis_lattice,
          ),
        };
    const unlockedOverclocks: FormOverclockId[] = isSandbox
      ? [...ALL_FORM_OVERCLOCK_IDS]
      : Array.from(
          new Set<FormOverclockId>([
            ...(state.unlockedOverclocks ?? []),
            ...state.activeOverclocks,
          ]),
        );

    this.viewState = {
      mode: state.mode,
      quanta: Number.isFinite(state.quanta) && state.quanta > 0 ? state.quanta : 0,
      coreTiers,
      activeOverclocks: [...state.activeOverclocks],
      unlockedCoreTiers,
      unlockedOverclocks,
      unlockedForms: state.unlockedForms ? [...state.unlockedForms] : undefined,
      overdriveActive: Boolean(state.overdriveActive),
      overdriveRemainingSec:
        typeof state.overdriveRemainingSec === 'number' && Number.isFinite(state.overdriveRemainingSec)
          ? Math.max(0, state.overdriveRemainingSec)
          : 0,
      overdriveCooldownSec:
        typeof state.overdriveCooldownSec === 'number' && Number.isFinite(state.overdriveCooldownSec)
          ? Math.max(0, state.overdriveCooldownSec)
          : 0,
      repairCooldownSec:
        typeof state.repairCooldownSec === 'number' && Number.isFinite(state.repairCooldownSec)
          ? Math.max(0, state.repairCooldownSec)
          : 0,
    };
    this.render();
  }

  private render(): void {
    if (!this.backdrop) return;
    const state = this.viewState;
    const isSandbox = state.mode === 'sandbox';
    const quanta = state.quanta;
    const overdriveActive = Boolean(state.overdriveActive);
    const overdriveRem = Math.ceil(state.overdriveRemainingSec ?? 0);

    if (this.modePillEl) {
      this.modePillEl.textContent = formatModePillLabel(state.mode);
      this.modePillEl.className = `gvec-upg-mode-pill mode-${state.mode}`;
    }

    if (this.statusPillEl) {
      if (overdriveActive) {
        this.statusPillEl.textContent = `OVERDRIVE · ${overdriveRem}S`;
        this.statusPillEl.className = 'gvec-upg-status-pill status-overdrive';
      } else {
        this.statusPillEl.textContent = isSandbox ? 'SANDBOX · FREE UNLOCKS' : '0 Q/S PASSIVE';
        this.statusPillEl.className = 'gvec-upg-status-pill status-online';
      }
    }

    if (this.quantaPillEl) {
      this.quantaPillEl.textContent = `QUANTA RESERVE: ${formatQuantaAmount(quanta)} Q`;
    }

    if (this.overdriveBadgeEl) {
      this.overdriveBadgeEl.textContent = overdriveActive
        ? `OVERDRIVE [V]: ACTIVE ${overdriveRem}S`
        : isSandbox
          ? 'OVERDRIVE [V]: 0 Q'
          : `OVERDRIVE [V]: ${OVERDRIVE_QUANTA_COST} Q`;
    }

    if (this.repairBadgeEl) {
      this.repairBadgeEl.textContent = isSandbox
        ? 'REPAIR [G]: 0 Q'
        : `REPAIR [G]: ${FIELD_REPAIR_QUANTA_COST} Q`;
    }

    if (this.footerHintEl) {
      this.footerHintEl.textContent = formatFooterHint(state.mode);
    }

    if (this.coreListEl) {
      this.coreListEl.innerHTML = ALL_CORE_SUBROUTINE_IDS.map((id) => {
        const def = CORE_SUBROUTINES[id];
        const tier = clampCoreTier(state.coreTiers[id] ?? 0);
        const unlockedTier = isSandbox
          ? MAX_CORE_SUBROUTINE_TIER
          : Math.max(
              DEFAULT_UNLOCKED_CORE_TIER,
              clampCoreTier(state.unlockedCoreTiers?.[id] ?? DEFAULT_UNLOCKED_CORE_TIER),
              tier,
            );
        const allUnlocked = unlockedTier >= MAX_CORE_SUBROUTINE_TIER;
        const nextUnlockTier = allUnlocked ? null : clampCoreTier(unlockedTier + 1);
        const nextUnlockCost =
          nextUnlockTier !== null ? getCoreTierUnlockCost(id, nextUnlockTier) : 0;
        const canAffordNext = isSandbox || quanta >= nextUnlockCost;

        const cardClass = tier > 0 ? 'gvec-upg-card is-active' : 'gvec-upg-card';
        const curPreview = formatCoreTierStats(id, tier);
        const previewTier = tier < MAX_CORE_SUBROUTINE_TIER ? clampCoreTier(tier + 1) : null;
        const nextHtml =
          previewTier === null
            ? '<div class="gvec-upg-stat-max">MAX TIER EQUIPPED</div>'
            : `<div class="gvec-upg-stat-next">NEXT T${previewTier}: ${escapeText(formatCoreTierStats(id, previewTier))}</div>`;

        const statusTag = isSandbox
          ? 'SANDBOX · ALL UNLOCKED'
          : allUnlocked
            ? 'ALL TIERS UNLOCKED · FREE TOGGLE'
            : `T1–T${unlockedTier} UNLOCKED · FREE TOGGLE`;

        const tierButtons: string[] = [];
        tierButtons.push(
          `<button type="button" class="gvec-btn gvec-btn-ghost gvec-upg-tier-btn${tier === 0 ? ' is-selected' : ''}" data-action="core-set-tier" data-core-id="${id}" data-tier="0">OFF</button>`,
        );
        for (let t = 1; t <= unlockedTier; t++) {
          tierButtons.push(
            `<button type="button" class="gvec-btn gvec-btn-ghost gvec-upg-tier-btn${tier === t ? ' is-selected' : ''}" data-action="core-set-tier" data-core-id="${id}" data-tier="${t}">T${t}</button>`,
          );
        }

        const unlockBtnHtml =
          nextUnlockTier !== null && !isSandbox
            ? `<button type="button" class="gvec-btn gvec-upg-unlock-btn ${canAffordNext ? 'is-affordable' : 'is-unaffordable'}" data-action="core-unlock" data-core-id="${id}" data-tier="${nextUnlockTier}"${canAffordNext ? '' : ' disabled'}>UNLOCK T${nextUnlockTier} · ${nextUnlockCost} Q</button>`
            : '';

        return /* html */ `
          <div class="${cardClass}" style="--upg-accent:${def.accentColor};" data-core-card="${id}">
            <div class="gvec-upg-card-top">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <div class="gvec-upg-name">${escapeText(def.name)}</div>
                <span class="gvec-upg-draw-tag">${statusTag}</span>
              </div>
              <div class="gvec-upg-pips" aria-label="Tier ${tier} of ${MAX_CORE_SUBROUTINE_TIER}">
                ${renderTierPips(tier, unlockedTier)}
                <span class="gvec-upg-tier-tag">T${tier}/${MAX_CORE_SUBROUTINE_TIER}</span>
              </div>
            </div>
            <div class="gvec-upg-stat-cur">${escapeText(curPreview)}</div>
            ${nextHtml}
            <div class="gvec-upg-card-foot">
              <div class="gvec-upg-desc">${escapeText(def.summary)}</div>
              <div class="gvec-upg-tier-bar" aria-label="${escapeText(def.name)} Tier Controls">
                ${tierButtons.join('')}
                ${unlockBtnHtml}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    if (this.overclockListEl) {
      const unlockedFormsSet = state.unlockedForms ? new Set<PlayerFormId>(state.unlockedForms) : null;
      const unlockedOcSet = new Set<FormOverclockId>(
        isSandbox ? ALL_FORM_OVERCLOCK_IDS : (state.unlockedOverclocks ?? []),
      );

      this.overclockListEl.innerHTML = OVERCLOCK_FORM_GROUPS.map((group) => {
        const formLocked =
          !isSandbox && unlockedFormsSet !== null && !unlockedFormsSet.has(group.formId);

        const cardsHtml = group.ids
          .map((id) => {
            const def = FORM_OVERCLOCKS[id];
            const enabled = state.activeOverclocks.includes(id);
            const unlocked = isSandbox || unlockedOcSet.has(id) || enabled;
            const affordable = isSandbox || quanta >= OVERCLOCK_UNLOCK_COST;

            const cardClass = !unlocked
              ? 'gvec-upg-card is-locked-mod'
              : enabled
                ? 'gvec-upg-card is-active'
                : 'gvec-upg-card';

            const tagHtml = isSandbox
              ? '<span class="gvec-upg-draw-tag">SANDBOX · 0 Q</span>'
              : unlocked
                ? '<span class="gvec-upg-draw-tag">UNLOCKED · FREE TOGGLE</span>'
                : `<span class="gvec-upg-draw-tag is-cost">PERMANENT · ${OVERCLOCK_UNLOCK_COST} Q</span>`;

            const actionHtml = unlocked
              ? `<button type="button" class="gvec-toggle${enabled ? ' on' : ''}" data-action="toggle-overclock" data-overclock-id="${id}"><span data-label>${enabled ? 'ACTIVE' : 'OFF'}</span><span class="gvec-toggle-pip"></span></button>`
              : `<button type="button" class="gvec-btn gvec-upg-unlock-btn ${affordable ? 'is-affordable' : 'is-unaffordable'}" data-action="unlock-overclock" data-overclock-id="${id}"${affordable ? '' : ' disabled'}>UNLOCK · ${OVERCLOCK_UNLOCK_COST} Q</button>`;

            return /* html */ `
              <div class="${cardClass}" style="--upg-accent:${group.accent};" data-overclock-card="${id}">
                <div class="gvec-upg-card-top">
                  <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                    <span class="gvec-upg-form-badge">${escapeText(group.badge)}</span>
                    <span class="gvec-upg-name">${escapeText(def.name)}</span>
                    ${tagHtml}
                  </div>
                  ${formLocked ? '<span class="gvec-upg-locked-tag">FORM LOCKED</span>' : ''}
                </div>
                <div class="gvec-upg-card-foot">
                  <div class="gvec-upg-desc">${escapeText(def.description)}</div>
                  ${actionHtml}
                </div>
              </div>
            `;
          })
          .join('');

        return `<div class="gvec-upg-form-group" data-form-group="${group.formId}">${cardsHtml}</div>`;
      }).join('');
    }
  }
}
