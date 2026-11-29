import {
  FACTION_DEFINITIONS,
  type ActiveFactionSignal,
  type SignalOffer,
} from '../factions/index.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export interface SignalModalCallbacks {
  onAcceptOffer?: (offer: SignalOffer) => void;
  onAbandonActive?: () => void;
  onRefreshOffers?: () => void;
  onClose?: () => void;
  onUiInteract?: () => void;
}

const SIGNAL_MODAL_STYLE_ID = 'glow-signal-modal-styles';

const SIGNAL_MODAL_CSS = /* css */ `
.gvec-sig-panel {
  width: min(680px, 92vw);
  max-height: min(610px, 88vh);
  display: flex;
  flex-direction: column;
  padding: 18px 22px 16px;
}

.gvec-sig-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-sig-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 4px 4px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gvec-sig-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  background: rgba(6, 14, 28, 0.8);
  border: 1px solid rgba(148, 200, 232, 0.22);
  border-left: 3px solid var(--sig-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-sig-card.active-card {
  border-color: rgba(255, 190, 46, 0.56);
  border-left-color: #ffbe2e;
  background: linear-gradient(90deg, rgba(255, 190, 46, 0.1), rgba(6, 14, 28, 0.86) 40%);
  box-shadow: 0 0 18px rgba(255, 190, 46, 0.12);
}

.gvec-sig-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.gvec-sig-tag-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.gvec-sig-title {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #f0fdff;
}

.gvec-sig-desc {
  font-size: 11px;
  color: rgba(214, 236, 250, 0.86);
  line-height: 1.35;
}

.gvec-sig-reward {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.11em;
  color: #ffd978;
}

.gvec-sig-empty {
  padding: 16px;
  text-align: center;
  border: 1px dashed rgba(148, 200, 232, 0.24);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--gvec-text-dim);
  letter-spacing: 0.1em;
}

.gvec-sig-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}
`;

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatSignalKindLabel(kind: SignalOffer['kind']): string {
  switch (kind) {
    case 'data_courier':
      return 'COURIER RELAY';
    case 'accelerate_grand_plan':
      return 'GRAND PLAN BOOST';
    case 'clear_parcel':
      return 'PARCEL CLEARANCE';
    case 'silence_rival_gate':
      return 'GATE SUPPRESSION';
  }
}

/**
 * Vector-styled Faction Signals Modal (`[J]` key) listing live world-grounded Faction Signals
 * that players can Accept or Abandon at any time. Safe no-op in headless Node environments.
 */
export class SignalModal {
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly activeContainer: HTMLDivElement | null = null;
  private readonly offersContainer: HTMLDivElement | null = null;
  private readonly completedBadge: HTMLSpanElement | null = null;
  private readonly callbacks: SignalModalCallbacks;

  private _open = false;
  private currentOffers: readonly SignalOffer[] = [];

  constructor(container: HTMLElement | null, callbacks: SignalModalCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document !== 'undefined' && container) {
      injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
      injectStyleOnce(SIGNAL_MODAL_STYLE_ID, SIGNAL_MODAL_CSS);

      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = 'signalModal';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-label', 'Faction Signals');
      backdrop.innerHTML = /* html */ `
        <div class="gvec-panel gvec-sig-panel">
          <div class="gvec-sig-head">
            <div>
              <div style="display:flex;align-items:center;gap:10px;">
                <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.24em;text-shadow:0 0 18px rgba(44,246,255,0.45);">FACTION SIGNALS</div>
                <span class="gvec-badge">[J]</span>
                <span class="gvec-badge gvec-badge-latest" data-ref="completedCount">0 COMPLETED</span>
              </div>
              <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.15em;color:var(--gvec-text-dim);margin-top:2px;">OPTIONAL LIVE WORLD DIRECTIVES · SYNC RELAY GATES [E] OR ACCEPT BELOW</div>
            </div>
            <button type="button" class="gvec-icon-btn" data-action="close">J / ESC &#10005;</button>
          </div>

          <div class="gvec-scroll gvec-sig-body">
            <div class="gvec-section-title" style="margin-top:0;">Active Signal</div>
            <div data-ref="activeSlot"></div>
            <div class="gvec-section-title">Live Sector Signals</div>
            <div data-ref="offersSlot" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>

          <div class="gvec-sig-foot">
            <button type="button" class="gvec-btn gvec-btn-ghost" data-action="refresh">Rescan Sector</button>
            <button type="button" class="gvec-btn" data-action="close" style="min-width:160px;">Close [J / ESC]</button>
          </div>
        </div>
      `;
      container.appendChild(backdrop);

      this.backdrop = backdrop;
      this.activeContainer = backdrop.querySelector('[data-ref="activeSlot"]');
      this.offersContainer = backdrop.querySelector('[data-ref="offersSlot"]');
      this.completedBadge = backdrop.querySelector('[data-ref="completedCount"]');

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          this.close();
        }
      });

      backdrop.addEventListener('click', (e) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-action]');
        if (!target) return;
        const action = target.dataset['action'];
        this.callbacks.onUiInteract?.();
        if (action === 'close') {
          this.close();
        } else if (action === 'refresh') {
          this.callbacks.onRefreshOffers?.();
        } else if (action === 'abandon') {
          this.callbacks.onAbandonActive?.();
        } else if (action === 'accept') {
          const idx = Number(target.dataset['offerIdx'] ?? -1);
          const offer = this.currentOffers[idx];
          if (offer) {
            this.callbacks.onAcceptOffer?.(offer);
          }
        }
      });
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  open(): void {
    this._open = true;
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

  render(
    active: ActiveFactionSignal | null,
    offers: readonly SignalOffer[],
    completedCount: number,
  ): void {
    this.currentOffers = offers;
    if (!this.backdrop) return;

    if (this.completedBadge) {
      this.completedBadge.textContent = `${completedCount} COMPLETED`;
    }

    if (this.activeContainer) {
      if (!active) {
        this.activeContainer.innerHTML =
          '<div class="gvec-sig-empty">NO ACTIVE SIGNAL — ACCEPT A DIRECTIVE BELOW OR SYNC ANY RELAY GATE [E]</div>';
      } else {
        const def = FACTION_DEFINITIONS[active.factionId];
        const timerTxt =
          active.remainingSec !== null
            ? `<span style="color:#ffd978;">${Math.ceil(active.remainingSec)}S LEFT</span>`
            : '';
        this.activeContainer.innerHTML = /* html */ `
          <div class="gvec-sig-card active-card" style="--sig-accent:${def.cssColor};">
            <div class="gvec-sig-meta">
              <div class="gvec-sig-tag-row">
                <span style="color:${def.cssColor};">${def.shortCode} · ${escapeText(def.displayName)}</span>
                <span style="color:var(--gvec-text-dim);">${formatSignalKindLabel(active.kind)}</span>
                ${timerTxt}
              </div>
              <div class="gvec-sig-title">${escapeText(active.title)}</div>
              <div class="gvec-sig-desc">${escapeText(active.objectiveText)}</div>
              <div class="gvec-sig-reward">${escapeText(active.rewardSummary)}</div>
            </div>
            <button type="button" class="gvec-btn gvec-btn-danger" data-action="abandon" style="padding:8px 12px;flex-shrink:0;">Abandon</button>
          </div>
        `;
      }
    }

    if (this.offersContainer) {
      if (offers.length === 0) {
        this.offersContainer.innerHTML =
          '<div class="gvec-sig-empty">NO LIVE SIGNALS DETECTED IN CURRENT SECTORS — EXPLORE NEARBY SECTORS &amp; RESCAN</div>';
      } else {
        this.offersContainer.innerHTML = offers
          .map((offer, idx) => {
            const def = FACTION_DEFINITIONS[offer.factionId];
            const timerNote = offer.timeLimitSec ? ` · ${offer.timeLimitSec}S TIMER` : '';
            return /* html */ `
              <div class="gvec-sig-card" style="--sig-accent:${def.cssColor};">
                <div class="gvec-sig-meta">
                  <div class="gvec-sig-tag-row">
                    <span style="color:${def.cssColor};">${def.shortCode} · ${escapeText(def.displayName)}</span>
                    <span style="color:var(--gvec-text-dim);">${formatSignalKindLabel(offer.kind)}${timerNote}</span>
                  </div>
                  <div class="gvec-sig-title">${escapeText(offer.title)}</div>
                  <div class="gvec-sig-desc">${escapeText(offer.objectiveText)}</div>
                  <div class="gvec-sig-reward">${escapeText(offer.rewardSummary)}</div>
                </div>
                <button type="button" class="gvec-btn" data-action="accept" data-offer-idx="${idx}" style="padding:8px 14px;flex-shrink:0;">Accept</button>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  dispose(): void {
    this.backdrop?.remove();
  }
}
