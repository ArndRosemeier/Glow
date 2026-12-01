import { clampScalar, type PlayerFormId } from '../player/types.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
  resolveUiMountTarget,
} from './designTokens.ts';

export type CelebrationTier = 'grand' | 'major';

export type CelebrationIconId =
  | PlayerFormId
  | 'allied'
  | 'singularity'
  | 'signal'
  | 'gate'
  | 'grand_plan'
  | 'star';

export interface CelebrationEvent {
  readonly tier: CelebrationTier;
  readonly eyebrow: string;
  readonly title: string;
  readonly actionChip: string;
  readonly accentColor?: string;
  readonly icon?: CelebrationIconId;
  readonly formId?: PlayerFormId;
  readonly durationSec?: number;
}

export type CelebrationPhase = 'idle' | 'enter' | 'hold' | 'exit';

export interface ActiveCelebrationState {
  readonly event: CelebrationEvent;
  readonly phase: CelebrationPhase;
  readonly elapsedSec: number;
  readonly durationSec: number;
  readonly remainingSec: number;
  readonly queueLength: number;
}

export const CELEBRATION_GRAND_DURATION_SEC = 4.6;
export const CELEBRATION_MAJOR_DURATION_SEC = 3.3;

const ENTER_DURATION_SEC = 0.28;
const EXIT_DURATION_SEC = 0.36;
const MAX_QUEUED_EVENTS = 12;

export const FORM_CELEBRATION_HIGHLIGHT: Readonly<Record<PlayerFormId, string>> = {
  cycle: 'HIGH-SPEED DRIVE + MIRROR-BOUNCING ENERGY BOLT',
  hover_prism: '6-DOF HOVER + MIRROR BEAM CUTTER',
  delta_wing: 'BANKED 3D FLIGHT + 3-TARGET SHATTER SALVO',
  siege_monolith: 'ARMORED HOVER-TANK + 16M SEISMIC CANNON',
};

const CELEBRATION_STYLE_ID = 'glow-celebration-banner-styles';

const CELEBRATION_CSS = /* css */ `
@keyframes glowCelebSweep {
  0% { transform: translateX(-120%) skewX(-24deg); opacity: 0; }
  18% { opacity: 0.85; }
  82% { opacity: 0.85; }
  100% { transform: translateX(240%) skewX(-24deg); opacity: 0; }
}

@keyframes glowCelebCornerFlare {
  0% { transform: scale(1.26); opacity: 0.2; }
  55% { transform: scale(0.98); opacity: 1; }
  100% { transform: scale(1); opacity: 0.92; }
}

@keyframes glowCelebChipPulse {
  0%, 100% { box-shadow: inset 0 0 12px rgba(255, 255, 255, 0.08), 0 0 14px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 38%, transparent); }
  50% { box-shadow: inset 0 0 18px rgba(255, 255, 255, 0.16), 0 0 24px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 72%, transparent); }
}

.glow-celeb-host {
  position: fixed;
  top: 94px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: none;
  user-select: none;
  z-index: 27;
  display: flex;
  justify-content: center;
  width: max-content;
  max-width: 92vw;
}

.glow-celeb-host.hidden {
  display: none;
}

.glow-celeb-frame {
  position: relative;
  padding: 5px;
  transition: opacity 0.24s ease, transform 0.28s cubic-bezier(0.18, 0.89, 0.32, 1.15);
}

.glow-celeb-frame.phase-enter {
  opacity: 0;
  transform: translateY(-12px) scale(0.94);
}

.glow-celeb-frame.phase-hold {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.glow-celeb-frame.phase-exit {
  opacity: 0;
  transform: translateY(-10px) scale(0.97);
}

.glow-celeb-corner {
  position: absolute;
  width: 14px;
  height: 14px;
  border-color: var(--celeb-accent, var(--gvec-cyan, #2cf6ff));
  border-style: solid;
  border-width: 0;
  filter: drop-shadow(0 0 8px var(--celeb-accent, #2cf6ff));
  animation: glowCelebCornerFlare 0.42s ease-out both;
}

.glow-celeb-corner.tl { top: 0; left: 0; border-top-width: 2px; border-left-width: 2px; }
.glow-celeb-corner.tr { top: 0; right: 0; border-top-width: 2px; border-right-width: 2px; }
.glow-celeb-corner.bl { bottom: 0; left: 0; border-bottom-width: 2px; border-left-width: 2px; }
.glow-celeb-corner.br { bottom: 0; right: 0; border-bottom-width: 2px; border-right-width: 2px; }

.glow-celeb-card {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 14px;
  background:
    radial-gradient(circle at 14% 50%, color-mix(in srgb, var(--celeb-accent, #2cf6ff) 18%, transparent), transparent 54%),
    linear-gradient(115deg, rgba(6, 15, 30, 0.94) 0%, rgba(3, 8, 18, 0.92) 74%),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border: 1px solid var(--celeb-accent, var(--gvec-cyan, #2cf6ff));
  border-left: 3px solid var(--celeb-accent, var(--gvec-cyan, #2cf6ff));
  border-right: 3px solid var(--celeb-accent, var(--gvec-cyan, #2cf6ff));
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  color: var(--gvec-text, #e6f6ff);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.08),
    0 18px 46px rgba(0, 0, 0, 0.72),
    0 0 30px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 32%, transparent);
}

.glow-celeb-card.tier-grand {
  min-width: 440px;
  max-width: min(600px, 90vw);
  padding: 13px 18px 15px 16px;
  clip-path: var(--gvec-chamfer-lg);
}

.glow-celeb-card.tier-major {
  min-width: 340px;
  max-width: min(490px, 86vw);
  padding: 10px 15px 12px 13px;
  clip-path: var(--gvec-chamfer-md);
  gap: 12px;
}

.glow-celeb-sweep {
  position: absolute;
  inset: 0;
  width: 44%;
  background: linear-gradient(
    90deg,
    transparent 0%,
    color-mix(in srgb, var(--celeb-accent, #2cf6ff) 24%, rgba(255, 255, 255, 0.14)) 50%,
    transparent 100%
  );
  animation: glowCelebSweep 2.1s ease-in-out infinite;
  pointer-events: none;
}

.glow-celeb-emblem {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(5, 14, 28, 0.88);
  border: 1px solid color-mix(in srgb, var(--celeb-accent, #2cf6ff) 78%, #ffffff 22%);
  clip-path: var(--gvec-chamfer-sm);
  box-shadow:
    inset 0 0 14px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 24%, transparent),
    0 0 18px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 32%, transparent);
}

.glow-celeb-card.tier-grand .glow-celeb-emblem {
  width: 56px;
  height: 56px;
}

.glow-celeb-card.tier-major .glow-celeb-emblem {
  width: 42px;
  height: 42px;
}

.glow-celeb-emblem svg {
  width: 82%;
  height: 82%;
  filter: drop-shadow(0 0 7px var(--celeb-accent, #2cf6ff));
}

.glow-celeb-body {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.glow-celeb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.glow-celeb-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--celeb-accent, var(--gvec-cyan, #2cf6ff));
  text-shadow: 0 0 10px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 65%, transparent);
}

.glow-celeb-queue-pill {
  padding: 1px 6px;
  background: rgba(8, 20, 38, 0.9);
  border: 1px solid rgba(186, 222, 245, 0.34);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: rgba(214, 238, 252, 0.85);
}

.glow-celeb-queue-pill.hidden {
  display: none;
}

.glow-celeb-title {
  font-family: var(--font-sans);
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow:
    0 1px 6px rgba(2, 6, 14, 0.92),
    0 0 16px color-mix(in srgb, var(--celeb-accent, #2cf6ff) 64%, transparent);
  line-height: 1.15;
}

.glow-celeb-card.tier-grand .glow-celeb-title {
  font-size: 16.5px;
}

.glow-celeb-card.tier-major .glow-celeb-title {
  font-size: 13.5px;
}

.glow-celeb-chip {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  margin-top: 2px;
  padding: 4px 10px;
  background: color-mix(in srgb, var(--celeb-accent, #2cf6ff) 16%, rgba(5, 13, 25, 0.9));
  border: 1px solid color-mix(in srgb, var(--celeb-accent, #2cf6ff) 74%, #ffffff 26%);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #f4fdff;
  line-height: 1.25;
}

.glow-celeb-card.tier-grand .glow-celeb-chip {
  animation: glowCelebChipPulse 1.4s ease-in-out infinite;
}

.glow-celeb-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: rgba(148, 200, 232, 0.14);
}

.glow-celeb-progress-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #ffffff, var(--celeb-accent, #2cf6ff));
  box-shadow: 0 0 10px var(--celeb-accent, #2cf6ff);
  transform-origin: left center;
}

@media (max-width: 1120px) {
  .glow-celeb-card.tier-grand {
    min-width: 360px;
    max-width: min(500px, 86vw);
    padding: 11px 14px 13px 13px;
  }
  .glow-celeb-card.tier-major {
    min-width: 300px;
    max-width: min(440px, 84vw);
  }
  .glow-celeb-card.tier-grand .glow-celeb-title {
    font-size: 14.5px;
  }
  .glow-celeb-chip {
    font-size: 8.8px;
  }
}
`;

const CELEBRATION_ICON_BODIES: Readonly<Record<CelebrationIconId, string>> = {
  cycle:
    '<circle cx="13" cy="31" r="7" stroke="__A__" stroke-width="2.2"/><circle cx="13" cy="31" r="2.6" fill="#ffffff"/><circle cx="35" cy="31" r="7" stroke="__A__" stroke-width="2.2"/><circle cx="35" cy="31" r="2.6" fill="#ffffff"/><path d="M13 24 L23 15 L36 18 L39 24 L13 24 Z" fill="__A__" fill-opacity="0.2" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/><line x1="4" y1="20" x2="17" y2="20" stroke="__A__" stroke-width="2" stroke-linecap="round"/>',
  hover_prism:
    '<polygon points="24,6 39,24 24,42 9,24" fill="__A__" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.9" stroke-linejoin="round"/><polygon points="24,13 32,24 24,35 16,24" fill="none" stroke="__A__" stroke-width="1.8"/><ellipse cx="24" cy="24" rx="20" ry="7" stroke="__A__" stroke-width="1.6" stroke-dasharray="5 3"/><circle cx="24" cy="24" r="3" fill="#ffffff"/>',
  delta_wing:
    '<polygon points="24,6 43,36 28,31 24,38 20,31 5,36" fill="__A__" fill-opacity="0.24" stroke="#ffffff" stroke-width="1.9" stroke-linejoin="round"/><line x1="24" y1="9" x2="24" y2="35" stroke="__A__" stroke-width="1.8"/><polyline points="15,40 19,35" stroke="__A__" stroke-width="2" stroke-linecap="round"/><polyline points="33,40 29,35" stroke="__A__" stroke-width="2" stroke-linecap="round"/>',
  siege_monolith:
    '<polygon points="10,21 17,14 31,14 38,21 38,32 31,37 17,37 10,32" fill="__A__" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.9" stroke-linejoin="round"/><rect x="20" y="6" width="3" height="14" fill="__A__" stroke="#ffffff" stroke-width="1"/><rect x="25" y="6" width="3" height="14" fill="__A__" stroke="#ffffff" stroke-width="1"/><polygon points="18,22 30,22 32,29 24,33 16,29" fill="none" stroke="__A__" stroke-width="1.8"/><line x1="8" y1="41" x2="40" y2="41" stroke="__A__" stroke-width="2" stroke-dasharray="6 3"/>',
  allied:
    '<polygon points="24,5 40,14 37,33 24,43 11,33 8,14" fill="__A__" fill-opacity="0.2" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/><polygon points="24,13 33,24 24,35 15,24" fill="__A__" fill-opacity="0.35" stroke="__A__" stroke-width="1.8"/><circle cx="24" cy="24" r="2.8" fill="#ffffff"/>',
  singularity:
    '<polygon points="24,4 29,19 44,24 29,29 24,44 19,29 4,24 19,19" fill="__A__" fill-opacity="0.28" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/><circle cx="24" cy="24" r="14" stroke="__A__" stroke-width="1.4" stroke-dasharray="4 4"/><circle cx="24" cy="24" r="4" fill="#ffffff"/>',
  signal:
    '<polygon points="24,12 34,24 24,36 14,24" fill="__A__" fill-opacity="0.24" stroke="#ffffff" stroke-width="1.8"/><path d="M12 12 A17 17 0 0 0 12 36" stroke="__A__" stroke-width="2" stroke-linecap="round"/><path d="M36 12 A17 17 0 0 1 36 36" stroke="__A__" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="24" r="3" fill="#ffffff"/>',
  gate:
    '<polygon points="16,7 32,7 41,16 41,32 32,41 16,41 7,32 7,16" fill="__A__" fill-opacity="0.18" stroke="__A__" stroke-width="2"/><line x1="15" y1="15" x2="33" y2="33" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/><line x1="33" y1="15" x2="15" y2="33" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/>',
  grand_plan:
    '<polygon points="24,5 32,19 29,19 36,31 32,31 39,41 9,41 16,31 12,31 19,19 16,19" fill="__A__" fill-opacity="0.24" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/><line x1="24" y1="8" x2="24" y2="41" stroke="__A__" stroke-width="1.6"/>',
  star:
    '<polygon points="24,5 29,19 43,24 29,29 24,43 19,29 5,24 19,19" fill="__A__" fill-opacity="0.26" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/><circle cx="24" cy="24" r="3.2" fill="#ffffff"/>',
};

export function buildCelebrationIconSvg(icon: CelebrationIconId, accent: string): string {
  const body = (CELEBRATION_ICON_BODIES[icon] ?? CELEBRATION_ICON_BODIES.star).replaceAll(
    '__A__',
    accent,
  );
  return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">${body}</svg>`;
}

function defaultDurationForTier(tier: CelebrationTier): number {
  return tier === 'grand' ? CELEBRATION_GRAND_DURATION_SEC : CELEBRATION_MAJOR_DURATION_SEC;
}

/**
 * Non-blocking, queued chamfered obsidian-glass celebration holo-banner for Glow.
 * - `'grand'` (4.6s): New Morph Form Unlocks with inline SVG emblem, sweeping border, corner brackets & press-[slot] callout chip.
 * - `'major'` (3.3s): Allied Standing, Tier-3 Prism Singularity, Faction Signals, Silenced Relay Gates & Overcharged Grand Plans.
 * - FIFO queue with `'grand'` priority ahead of queued `'major'` events; safe no-op in headless Node.
 */
export class CelebrationBanner {
  private readonly hostEl: HTMLDivElement | null = null;
  private readonly frameEl: HTMLDivElement | null = null;
  private readonly cardEl: HTMLDivElement | null = null;
  private readonly emblemEl: HTMLDivElement | null = null;
  private readonly eyebrowEl: HTMLSpanElement | null = null;
  private readonly queuePillEl: HTMLSpanElement | null = null;
  private readonly titleEl: HTMLDivElement | null = null;
  private readonly chipEl: HTMLDivElement | null = null;
  private readonly progressFillEl: HTMLDivElement | null = null;

  private readonly queue: CelebrationEvent[] = [];
  private activeEvent: CelebrationEvent | null = null;
  private elapsedSec = 0;
  private durationSec = CELEBRATION_MAJOR_DURATION_SEC;
  private phase: CelebrationPhase = 'idle';

  constructor(container?: HTMLElement | null) {
    if (typeof document === 'undefined') {
      return;
    }

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(CELEBRATION_STYLE_ID, CELEBRATION_CSS);

    const mountParent = resolveUiMountTarget(container);
    if (!mountParent) {
      return;
    }
    const host = document.createElement('div');
    host.className = 'glow-celeb-host hidden';
    host.setAttribute('aria-live', 'polite');
    host.innerHTML = /* html */ `
      <div class="glow-celeb-frame phase-enter" data-ref="frame">
        <span class="glow-celeb-corner tl"></span>
        <span class="glow-celeb-corner tr"></span>
        <span class="glow-celeb-corner bl"></span>
        <span class="glow-celeb-corner br"></span>
        <div class="glow-celeb-card tier-grand" data-ref="card">
          <div class="glow-celeb-sweep"></div>
          <div class="glow-celeb-emblem" data-ref="emblem"></div>
          <div class="glow-celeb-body">
            <div class="glow-celeb-head">
              <span class="glow-celeb-eyebrow" data-ref="eyebrow">MILESTONE</span>
              <span class="glow-celeb-queue-pill hidden" data-ref="queuePill">+1 QUEUED</span>
            </div>
            <div class="glow-celeb-title" data-ref="title">UNLOCKED</div>
            <div class="glow-celeb-chip" data-ref="chip">READY</div>
          </div>
          <div class="glow-celeb-progress">
            <div class="glow-celeb-progress-fill" data-ref="progressFill"></div>
          </div>
        </div>
      </div>
    `;
    mountParent.appendChild(host);

    this.hostEl = host;
    this.frameEl = host.querySelector<HTMLDivElement>('[data-ref="frame"]');
    this.cardEl = host.querySelector<HTMLDivElement>('[data-ref="card"]');
    this.emblemEl = host.querySelector<HTMLDivElement>('[data-ref="emblem"]');
    this.eyebrowEl = host.querySelector<HTMLSpanElement>('[data-ref="eyebrow"]');
    this.queuePillEl = host.querySelector<HTMLSpanElement>('[data-ref="queuePill"]');
    this.titleEl = host.querySelector<HTMLDivElement>('[data-ref="title"]');
    this.chipEl = host.querySelector<HTMLDivElement>('[data-ref="chip"]');
    this.progressFillEl = host.querySelector<HTMLDivElement>('[data-ref="progressFill"]');
  }

  enqueue(event: CelebrationEvent): void {
    const normalized: CelebrationEvent = {
      ...event,
      accentColor: event.accentColor ?? (event.tier === 'grand' ? '#2cf6ff' : '#ffbe2e'),
      icon: event.icon ?? event.formId ?? 'star',
      durationSec:
        event.durationSec !== undefined && Number.isFinite(event.durationSec) && event.durationSec > 0.5
          ? event.durationSec
          : defaultDurationForTier(event.tier),
    };

    if (!this.activeEvent) {
      this.activateEvent(normalized);
      return;
    }

    if (normalized.tier === 'grand') {
      // Insert ahead of any queued 'major' events while preserving FIFO order among queued 'grand' events.
      const firstMajorIdx = this.queue.findIndex((queued) => queued.tier !== 'grand');
      if (firstMajorIdx === -1) {
        this.queue.push(normalized);
      } else {
        this.queue.splice(firstMajorIdx, 0, normalized);
      }
    } else {
      this.queue.push(normalized);
    }

    while (this.queue.length > MAX_QUEUED_EVENTS) {
      let dropIdx = -1;
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (this.queue[i]!.tier === 'major') {
          dropIdx = i;
          break;
        }
      }
      this.queue.splice(dropIdx >= 0 ? dropIdx : this.queue.length - 1, 1);
    }

    this.syncQueueBadge();
  }

  update(dt: number): void {
    if (!this.activeEvent) return;
    const safeDt = Number.isFinite(dt) ? clampScalar(dt, 0, 0.25) : 0;
    this.elapsedSec += safeDt;

    if (this.elapsedSec >= this.durationSec) {
      const next = this.queue.shift() ?? null;
      if (next) {
        this.activateEvent(next);
      } else {
        this.activeEvent = null;
        this.elapsedSec = 0;
        this.phase = 'idle';
        this.hostEl?.classList.add('hidden');
      }
      return;
    }

    const nextPhase = this.computePhase(this.elapsedSec, this.durationSec);
    if (nextPhase !== this.phase) {
      this.phase = nextPhase;
      this.syncPhaseClass();
    }
    this.syncProgress();
  }

  clear(): void {
    this.queue.length = 0;
    this.activeEvent = null;
    this.elapsedSec = 0;
    this.phase = 'idle';
    this.hostEl?.classList.add('hidden');
  }

  isActive(): boolean {
    return this.activeEvent !== null;
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  getActiveState(): ActiveCelebrationState | null {
    if (!this.activeEvent) return null;
    return {
      event: this.activeEvent,
      phase: this.phase,
      elapsedSec: this.elapsedSec,
      durationSec: this.durationSec,
      remainingSec: Math.max(0, this.durationSec - this.elapsedSec),
      queueLength: this.queue.length,
    };
  }

  private computePhase(elapsed: number, duration: number): CelebrationPhase {
    if (elapsed < ENTER_DURATION_SEC) return 'enter';
    if (elapsed >= Math.max(ENTER_DURATION_SEC, duration - EXIT_DURATION_SEC)) return 'exit';
    return 'hold';
  }

  private activateEvent(event: CelebrationEvent): void {
    this.activeEvent = event;
    this.elapsedSec = 0;
    this.durationSec = event.durationSec ?? defaultDurationForTier(event.tier);
    this.phase = 'enter';

    if (!this.hostEl || !this.cardEl) return;

    const accent = event.accentColor ?? '#2cf6ff';
    this.hostEl.style.setProperty('--celeb-accent', accent);
    this.cardEl.classList.toggle('tier-grand', event.tier === 'grand');
    this.cardEl.classList.toggle('tier-major', event.tier !== 'grand');

    if (this.emblemEl) {
      this.emblemEl.innerHTML = buildCelebrationIconSvg(event.icon ?? event.formId ?? 'star', accent);
    }
    if (this.eyebrowEl) {
      this.eyebrowEl.textContent = event.eyebrow;
    }
    if (this.titleEl) {
      this.titleEl.textContent = event.title;
    }
    if (this.chipEl) {
      this.chipEl.textContent = event.actionChip;
    }

    this.syncQueueBadge();
    this.syncPhaseClass();
    this.syncProgress();
    this.hostEl.classList.remove('hidden');

    // Trigger smooth CSS transition from enter -> hold on next frame in browser environments.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (this.activeEvent === event && this.phase === 'enter') {
          this.frameEl?.classList.remove('phase-enter');
          this.frameEl?.classList.add('phase-hold');
        }
      });
    }
  }

  private syncPhaseClass(): void {
    if (!this.frameEl) return;
    this.frameEl.classList.toggle('phase-enter', this.phase === 'enter');
    this.frameEl.classList.toggle('phase-hold', this.phase === 'hold');
    this.frameEl.classList.toggle('phase-exit', this.phase === 'exit');
  }

  private syncQueueBadge(): void {
    if (!this.queuePillEl) return;
    if (this.queue.length > 0) {
      this.queuePillEl.textContent = `+${this.queue.length} QUEUED`;
      this.queuePillEl.classList.remove('hidden');
    } else {
      this.queuePillEl.classList.add('hidden');
    }
  }

  private syncProgress(): void {
    if (!this.progressFillEl) return;
    const remainRatio = clampScalar(1 - this.elapsedSec / Math.max(0.01, this.durationSec), 0, 1);
    this.progressFillEl.style.transform = `scaleX(${remainRatio.toFixed(4)})`;
  }

  dispose(): void {
    this.clear();
    this.hostEl?.remove();
  }
}
