import type { GameMode, PlayerFormId } from '../player/types.ts';
import {
  FORM_OVERCLOCKS,
  type FormOverclockId,
  type ReactorHeatLevel,
} from '../player/upgradeSystem.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export const BOOST_DOCK_STYLE_ID = 'glow-boost-dock-styles';

export const PIP_INACTIVE_GLYPH = '◇';
export const PIP_ACTIVE_GLYPH = '◆';

export interface FormOverclockSlotMeta {
  readonly id: FormOverclockId;
  readonly shortLabel: string;
  readonly keyHint: 'Z' | 'X';
  readonly drainPerSec: number;
  readonly tooltip: string;
}

export interface BoostDockState {
  readonly activeFormId: PlayerFormId;
  readonly mode: GameMode;
  readonly boosting: boolean;
  readonly energyAvailable: boolean;
  readonly quanta: number;
  readonly drainPerSec: number;
  readonly heatLevel: ReactorHeatLevel;
  readonly brownOut: boolean;
  readonly activeCoreCount: number;
  readonly totalCoreTiers: number;
  readonly activeOverclocks: readonly FormOverclockId[];
  readonly visible: boolean;
}

export interface BoostDockCallbacks {
  onBoostHoldChange?: (held: boolean) => void;
  onToggleOverclock?: (id: FormOverclockId) => void;
  onToggleCoreBoost?: () => void;
  onOpenAllMods?: () => void;
}

function buildOverclockSlotMeta(
  id: FormOverclockId,
  shortLabel: string,
  keyHint: 'Z' | 'X',
): FormOverclockSlotMeta {
  const def = FORM_OVERCLOCKS[id];
  return Object.freeze({
    id,
    shortLabel,
    keyHint,
    drainPerSec: def.baseDraw,
    tooltip: `${def.name} (${def.baseDraw.toFixed(2)} Q/s) — ${def.description} [Optional key: ${keyHint}]`,
  });
}

const FORM_OVERCLOCK_SLOTS: Readonly<Record<PlayerFormId, readonly FormOverclockSlotMeta[]>> =
  Object.freeze({
    cycle: Object.freeze([
      buildOverclockSlotMeta('cycle_twin_bolt', 'TWIN BOLT', 'Z'),
      buildOverclockSlotMeta('cycle_hardlight_wake', 'LIGHT WAKE', 'X'),
    ]),
    hover_prism: Object.freeze([
      buildOverclockSlotMeta('prism_refraction_split', 'SPLIT BEAM', 'Z'),
    ]),
    delta_wing: Object.freeze([
      buildOverclockSlotMeta('delta_storm_salvo', '5-LOCK SALVO', 'Z'),
    ]),
    siege_monolith: Object.freeze([
      buildOverclockSlotMeta('siege_seismic_aftershock', '24M AFTERSHOCK', 'Z'),
      buildOverclockSlotMeta('siege_repulsor_nova', 'REPULSOR NOVA', 'X'),
    ]),
  });

/**
 * Returns the 1–2 contextual Form Overclock slots bound to `[Z]` and `[X]` for the active form.
 */
export function getActiveFormOverclockSlots(
  formId: PlayerFormId,
): readonly FormOverclockSlotMeta[] {
  return FORM_OVERCLOCK_SLOTS[formId];
}

/**
 * Formats the compact Core Subroutines toggle badge (`CORE OFF`, `CORE T1`..`T3`, or custom mix).
 */
export function formatBoostDockCoreLabel(
  activeCoreCount: number,
  totalCoreTiers: number,
): string {
  const count = Math.max(0, Math.floor(Number.isFinite(activeCoreCount) ? activeCoreCount : 0));
  const tiers = Math.max(0, Math.floor(Number.isFinite(totalCoreTiers) ? totalCoreTiers : 0));
  if (count <= 0 || tiers <= 0) {
    return 'CORE OFF';
  }
  if (tiers % count === 0) {
    const uniformTier = tiers / count;
    if (count >= 4) {
      return `CORE T${uniformTier}`;
    }
    return `CORE ${count}×T${uniformTier}`;
  }
  return `CORE ${count}·T${tiers}`;
}

/**
 * Formats the compact reactor readout (`◈ <Q> Q` in Normal/Rogue, or `◈ 0 Q/S` in Sandbox).
 */
export function formatBoostDockReactorReadout(
  mode: GameMode,
  quanta: number,
  drainPerSec: number,
): string {
  if (mode === 'sandbox') {
    return '◈ 0 Q/S';
  }
  const safeQ = Math.max(0, Math.floor(Number.isFinite(quanta) ? quanta : 0));
  void drainPerSec;
  return `◈ ${safeQ} Q`;
}

const HEAT_CLASSES: readonly ReactorHeatLevel[] = ['idle', 'nominal', 'elevated', 'critical'];

export const BOOST_DOCK_CSS = /* css */ `
.gvec-boost-dock {
  position: fixed;
  bottom: 92px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  z-index: 22;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  max-width: calc(100vw - 420px);
  padding: 5px 8px;
  background:
    linear-gradient(180deg, rgba(44, 246, 255, 0.05) 0%, transparent 45%),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 10px 28px rgba(0, 0, 0, 0.6),
    0 0 18px rgba(44, 246, 255, 0.14);
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}

.gvec-boost-dock::before {
  content: '';
  position: absolute;
  top: 0;
  left: 12px;
  right: 12px;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--gvec-cyan, #2cf6ff), transparent);
  opacity: 0.7;
  pointer-events: none;
}

.gvec-boost-dock.hidden {
  display: none;
  pointer-events: none;
}

.gvec-bdock-divider {
  width: 1px;
  height: 18px;
  background: rgba(148, 200, 232, 0.2);
  flex-shrink: 0;
  pointer-events: none;
}

.gvec-bdock-oc-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

/* Base Inactive (OFF) Pill: subtle dark obsidian glass, muted hairline border, hollow ◇ */
.gvec-bdock-pill {
  --bdock-glow-rgb: 44, 246, 255;
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 29px;
  padding: 0 9px;
  background: rgba(4, 10, 20, 0.74);
  border: 1px solid rgba(148, 200, 232, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  color: rgba(172, 206, 230, 0.58);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  transition:
    background 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease,
    box-shadow 0.15s ease,
    transform 0.08s ease;
}

.gvec-bdock-pill:hover,
.gvec-bdock-pill:focus-visible {
  background: rgba(12, 24, 44, 0.9);
  border-color: rgba(44, 246, 255, 0.62);
  color: var(--gvec-text, #e6f6ff);
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.22);
}

.gvec-bdock-pill:active {
  transform: translateY(1px);
}

.gvec-bdock-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 4px;
  background: rgba(3, 8, 16, 0.92);
  border: 1px solid rgba(148, 200, 232, 0.26);
  clip-path: polygon(3px 0, 100% 0, 100% calc(100% - 3px), calc(100% - 3px) 100%, 0 100%, 0 3px);
  color: rgba(148, 214, 238, 0.72);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8px;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.gvec-bdock-label {
  color: inherit;
}

/* Diamond State Pip: hollow ◇ when OFF, solid radiant ◆ when ON */
.gvec-bdock-pip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  color: rgba(148, 200, 232, 0.45);
  transition: color 0.15s ease, text-shadow 0.15s ease, transform 0.15s ease;
}

.gvec-bdock-status {
  display: none;
  padding: 1px 4px;
  background: rgba(255, 159, 46, 0.26);
  border: 1px solid rgba(255, 178, 64, 0.88);
  color: #ffd98a;
  font-size: 7.5px;
  font-weight: 800;
  letter-spacing: 0.12em;
  line-height: 1.1;
  text-shadow: 0 0 6px rgba(255, 159, 46, 0.65);
}

/* 1. [SHIFT] BOOST Hold Pill — electric cyan #2cf6ff when active/held */
.gvec-bdock-boost {
  --bdock-glow-rgb: 44, 246, 255;
  border-color: rgba(44, 246, 255, 0.3);
  color: rgba(206, 238, 255, 0.76);
}

.gvec-bdock-boost .gvec-bdock-kbd {
  border-color: rgba(44, 246, 255, 0.4);
  color: rgba(44, 246, 255, 0.85);
}

.gvec-bdock-boost.active,
.gvec-bdock-boost.held {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.42), rgba(44, 246, 255, 0.16));
  border-color: var(--gvec-cyan, #2cf6ff);
  color: #ffffff;
  text-shadow: 0 0 10px rgba(44, 246, 255, 0.9);
  animation: gvecBoostGlow 1.15s ease-in-out infinite;
}

.gvec-bdock-boost.active .gvec-bdock-kbd,
.gvec-bdock-boost.held .gvec-bdock-kbd {
  background: rgba(44, 246, 255, 0.22);
  border-color: #ffffff;
  color: #ffffff;
  box-shadow: 0 0 8px rgba(44, 246, 255, 0.75);
}

.gvec-bdock-boost.active .gvec-bdock-pip,
.gvec-bdock-boost.held .gvec-bdock-pip {
  color: #2cf6ff;
  text-shadow: 0 0 10px #2cf6ff, 0 0 18px rgba(44, 246, 255, 0.9);
  transform: scale(1.18);
}

.gvec-bdock-boost.depleted {
  border-color: rgba(255, 159, 46, 0.36);
  color: rgba(255, 200, 122, 0.62);
  opacity: 0.7;
}

/* 2. Contextual [Z] / [X] Form Overclock Pills — radiant mint/cyan (#24ff9e / #2cf6ff) when ON */
.gvec-bdock-oc {
  --bdock-glow-rgb: 36, 255, 158;
}

.gvec-bdock-oc.active {
  background: linear-gradient(180deg, rgba(36, 255, 158, 0.34), rgba(44, 246, 255, 0.14));
  border-color: #24ff9e;
  color: #ffffff;
  text-shadow: 0 0 9px rgba(36, 255, 158, 0.8);
  animation: gvecBoostGlow 1.35s ease-in-out infinite;
}

.gvec-bdock-oc.active .gvec-bdock-kbd {
  background: rgba(36, 255, 158, 0.2);
  border-color: #24ff9e;
  color: #a8ffda;
  box-shadow: 0 0 8px rgba(36, 255, 158, 0.65);
}

.gvec-bdock-oc.active .gvec-bdock-pip {
  color: #24ff9e;
  text-shadow: 0 0 10px #24ff9e, 0 0 18px rgba(44, 246, 255, 0.85);
  transform: scale(1.15);
}

/* 3. [V] CORE BOOST + Reactor Readout Pill — cyan -> gold -> magenta-crimson by heatLevel */
.gvec-bdock-core {
  --bdock-glow-rgb: 44, 246, 255;
  gap: 6px;
}

.gvec-bdock-reactor {
  padding-left: 6px;
  border-left: 1px solid rgba(148, 200, 232, 0.2);
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: rgba(255, 204, 96, 0.78);
  transition: color 0.15s ease, text-shadow 0.15s ease;
}

/* Core Active base (covers Sandbox 0 Q/s where heatLevel may stay idle) */
.gvec-bdock-core.active {
  --bdock-glow-rgb: 44, 246, 255;
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.3), rgba(44, 246, 255, 0.11));
  border-color: var(--gvec-cyan, #2cf6ff);
  color: #ffffff;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.75);
  animation: gvecBoostGlow 1.4s ease-in-out infinite;
}

.gvec-bdock-core.active .gvec-bdock-kbd {
  background: rgba(44, 246, 255, 0.2);
  border-color: var(--gvec-cyan, #2cf6ff);
  color: #ffffff;
  box-shadow: 0 0 7px rgba(44, 246, 255, 0.6);
}

.gvec-bdock-core.active .gvec-bdock-pip {
  color: var(--gvec-cyan, #2cf6ff);
  text-shadow: 0 0 10px var(--gvec-cyan, #2cf6ff);
  transform: scale(1.15);
}

.gvec-bdock-core.heat-idle:not(.active):not(.standby) {
  border-color: rgba(148, 200, 232, 0.2);
}

.gvec-bdock-core.active.heat-nominal {
  --bdock-glow-rgb: 44, 246, 255;
  border-color: rgba(44, 246, 255, 0.85);
}

.gvec-bdock-core.heat-nominal .gvec-bdock-reactor {
  color: var(--gvec-cyan, #2cf6ff);
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.7);
}

.gvec-bdock-core.active.heat-elevated {
  --bdock-glow-rgb: 255, 190, 46;
  border-color: var(--gvec-gold, #ffbe2e);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.34), rgba(255, 159, 46, 0.12));
  color: #fff3d1;
  text-shadow: 0 0 9px rgba(255, 190, 46, 0.8);
}

.gvec-bdock-core.active.heat-elevated .gvec-bdock-kbd {
  background: rgba(255, 190, 46, 0.24);
  border-color: var(--gvec-gold, #ffbe2e);
  color: #fff6dc;
  box-shadow: 0 0 8px rgba(255, 190, 46, 0.65);
}

.gvec-bdock-core.active.heat-elevated .gvec-bdock-pip {
  color: var(--gvec-gold, #ffbe2e);
  text-shadow: 0 0 10px var(--gvec-gold, #ffbe2e);
}

.gvec-bdock-core.heat-elevated .gvec-bdock-reactor {
  color: var(--gvec-gold, #ffbe2e);
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.75);
}

.gvec-bdock-core.active.heat-critical {
  --bdock-glow-rgb: 255, 58, 92;
  border-color: var(--gvec-crimson, #ff3a5c);
  background: linear-gradient(180deg, rgba(255, 62, 165, 0.36), rgba(255, 58, 92, 0.16));
  color: #ffe0ea;
  text-shadow: 0 0 10px rgba(255, 58, 92, 0.9);
  animation: gvecBoostGlow 0.9s ease-in-out infinite;
}

.gvec-bdock-core.active.heat-critical .gvec-bdock-kbd {
  background: rgba(255, 62, 165, 0.28);
  border-color: var(--gvec-magenta, #ff3ea5);
  color: #ffffff;
  box-shadow: 0 0 8px rgba(255, 58, 92, 0.78);
}

.gvec-bdock-core.active.heat-critical .gvec-bdock-pip {
  color: var(--gvec-magenta, #ff3ea5);
  text-shadow: 0 0 10px var(--gvec-crimson, #ff3a5c);
}

.gvec-bdock-core.heat-critical .gvec-bdock-reactor {
  color: #ff6b8b;
  text-shadow: 0 0 9px rgba(255, 58, 92, 0.85);
}

/* Brown-out STBY state: pulsing amber dashed warning border + STBY badge */
.gvec-bdock-pill.standby {
  border-style: dashed;
  border-color: rgba(255, 159, 46, 0.94);
  background: linear-gradient(180deg, rgba(255, 159, 46, 0.24), rgba(255, 159, 46, 0.08));
  color: #ffd899;
  text-shadow: 0 0 7px rgba(255, 159, 46, 0.55);
  animation: gvecBdockStbyPulse 1.05s ease-in-out infinite;
}

.gvec-bdock-pill.standby .gvec-bdock-kbd {
  border-color: rgba(255, 178, 64, 0.82);
  color: #ffd899;
}

.gvec-bdock-pill.standby .gvec-bdock-status {
  display: inline-flex;
  align-items: center;
}

.gvec-bdock-pill.standby .gvec-bdock-pip {
  color: var(--gvec-amber, #ff9f2e);
  text-shadow: 0 0 9px rgba(255, 159, 46, 0.9);
}

/* 4. Tiny [B] ALL pill */
.gvec-bdock-all {
  padding: 0 8px;
  border-color: rgba(148, 200, 232, 0.22);
  color: rgba(178, 214, 238, 0.68);
}

@keyframes gvecBoostGlow {
  0%, 100% {
    box-shadow:
      0 0 11px rgba(var(--bdock-glow-rgb), 0.42),
      0 0 22px rgba(var(--bdock-glow-rgb), 0.16),
      inset 0 0 9px rgba(var(--bdock-glow-rgb), 0.24);
  }
  50% {
    box-shadow:
      0 0 18px rgba(var(--bdock-glow-rgb), 0.78),
      0 0 30px rgba(var(--bdock-glow-rgb), 0.34),
      inset 0 0 14px rgba(var(--bdock-glow-rgb), 0.42);
  }
}

@keyframes gvecBdockStbyPulse {
  0%, 100% {
    box-shadow: 0 0 8px rgba(255, 159, 46, 0.26), inset 0 0 6px rgba(255, 159, 46, 0.14);
    border-color: rgba(255, 159, 46, 0.64);
  }
  50% {
    box-shadow: 0 0 18px rgba(255, 159, 46, 0.68), inset 0 0 12px rgba(255, 159, 46, 0.32);
    border-color: rgba(255, 196, 64, 0.98);
  }
}

@media (max-width: 1120px) {
  .gvec-boost-dock {
    bottom: 90px;
    max-width: calc(100vw - 380px);
    padding: 4px 6px;
    gap: 4px;
  }

  .gvec-bdock-oc-group {
    gap: 4px;
  }

  .gvec-bdock-pill {
    height: 25px;
    padding: 0 6px;
    gap: 4px;
    font-size: 8.5px;
    letter-spacing: 0.08em;
  }

  .gvec-bdock-kbd {
    padding: 1px 3px;
    font-size: 7.5px;
  }

  .gvec-bdock-reactor {
    padding-left: 4px;
    font-size: 8px;
  }

  .gvec-bdock-pip {
    font-size: 9px;
  }
}

body.glow-touch-active .gvec-boost-dock {
  bottom: 102px;
  max-width: calc(100vw - 548px);
  padding: 4px 6px;
  gap: 4px;
}

body.glow-touch-active .gvec-boost-dock .gvec-bdock-kbd {
  display: none;
}

@media (max-width: 960px) {
  .gvec-boost-dock,
  body.glow-touch-active .gvec-boost-dock {
    bottom: 100px;
    max-width: calc(100vw - 420px);
    padding: 3px 5px;
    gap: 3px;
  }

  .gvec-bdock-pill {
    height: 24px;
    padding: 0 5px;
    font-size: 8px;
    letter-spacing: 0.06em;
  }

  .gvec-bdock-divider {
    height: 14px;
  }
}
`;

interface OverclockSlotElements {
  readonly btn: HTMLButtonElement;
  readonly kbd: HTMLElement;
  readonly label: HTMLSpanElement;
  readonly status: HTMLSpanElement;
  readonly pip: HTMLSpanElement;
  currentId: FormOverclockId | null;
  renderedVisible: boolean | null;
  renderedKeyHint: string;
  renderedLabel: string;
  renderedTooltip: string;
  renderedActive: boolean | null;
  renderedStandby: boolean | null;
  renderedPipGlyph: string;
}

const DEFAULT_BOOST_DOCK_STATE: BoostDockState = Object.freeze({
  activeFormId: 'cycle',
  mode: 'normal',
  boosting: false,
  energyAvailable: true,
  quanta: 0,
  drainPerSec: 0,
  heatLevel: 'idle',
  brownOut: false,
  activeCoreCount: 0,
  totalCoreTiers: 0,
  activeOverclocks: Object.freeze([]),
  visible: true,
});

function getPointerId(e: Event): number | null {
  const candidate = (e as { pointerId?: unknown }).pointerId;
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

function isNonPrimaryMouseButton(e: Event): boolean {
  const ptr = e as { pointerType?: unknown; button?: unknown };
  if (typeof ptr.button !== 'number') return false;
  if (ptr.pointerType !== undefined && ptr.pointerType !== 'mouse') return false;
  return ptr.button !== 0;
}

function stopPrimaryEventPropagation(e: Event): void {
  if (isNonPrimaryMouseButton(e)) return;
  e.stopPropagation();
}

/**
 * Clickable On-Screen Boost & Overclock Dock anchored directly above the bottom-center Form Strip.
 * Gives one-click / press-and-hold access to Thruster Boost (`[SHIFT]`), contextual Form Overclocks
 * (`[Z]` / `[X]`), Core Subroutines (`[V]`), and the full Modulator modal (`[B]`), with unmistakable
 * peripheral-vision glow contrast between OFF (`◇`), ON (`◆`), and Brown-Out Standby (`STBY`).
 * Safe no-op in headless Node environments where `document` is undefined.
 */
export class BoostDockOverlay {
  private readonly callbacks: BoostDockCallbacks;
  private readonly root: HTMLDivElement | null = null;
  private readonly boostBtn: HTMLButtonElement | null = null;
  private readonly boostPipEl: HTMLSpanElement | null = null;
  private readonly overclockSlots: OverclockSlotElements[] = [];
  private readonly coreBtn: HTMLButtonElement | null = null;
  private readonly coreLabelEl: HTMLSpanElement | null = null;
  private readonly coreStatusEl: HTMLSpanElement | null = null;
  private readonly corePipEl: HTMLSpanElement | null = null;
  private readonly reactorEl: HTMLSpanElement | null = null;
  private readonly allModsBtn: HTMLButtonElement | null = null;

  private readonly boostPointerIds = new Set<number>();
  private readonly cleanups: Array<() => void> = [];

  private boostHeld = false;
  private visible = true;
  private disposed = false;

  // Dirty-checking caches to prevent redundant per-frame DOM mutations
  private renderedVisible: boolean | null = null;
  private renderedBoosting: boolean | null = null;
  private renderedBoostPipGlyph = '';
  private renderedEnergyAvailable: boolean | null = null;
  private renderedBoostTitle = '';
  private renderedHeatLevel: ReactorHeatLevel | null = null;
  private renderedCoreActive: boolean | null = null;
  private renderedCoreStandby: boolean | null = null;
  private renderedCorePipGlyph = '';
  private renderedCoreLabel = '';
  private renderedReactorText = '';
  private renderedCoreTitle = '';

  constructor(container?: HTMLElement | null, callbacks: BoostDockCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document === 'undefined') {
      return;
    }

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(BOOST_DOCK_STYLE_ID, BOOST_DOCK_CSS);

    const mountParent = container ?? document.getElementById('app') ?? document.body;
    if (!mountParent) {
      return;
    }

    const root = document.createElement('div');
    root.className = 'gvec-boost-dock';
    root.dataset['ref'] = 'boostDock';
    root.setAttribute('role', 'toolbar');
    root.setAttribute('aria-label', 'Boost and Overclock Dock');

    // Prevent primary clicks/pointerdowns on dock background from bubbling to canvas weapon fire,
    // while allowing RMB steering (button 2) and MMB free-look (button 1) to reach window cleanly.
    this.listen(root, 'pointerdown', stopPrimaryEventPropagation);
    this.listen(root, 'mousedown', stopPrimaryEventPropagation);
    this.listen(root, 'click', stopPrimaryEventPropagation);

    // 1. Holdable [SHIFT] BOOST pill
    const boostBtn = document.createElement('button');
    boostBtn.type = 'button';
    boostBtn.className = 'gvec-bdock-pill gvec-bdock-boost';
    boostBtn.dataset['ref'] = 'boostBtn';
    boostBtn.setAttribute('aria-pressed', 'false');

    const boostKbd = document.createElement('kbd');
    boostKbd.className = 'gvec-bdock-kbd';
    boostKbd.textContent = 'SHIFT';

    const boostLabel = document.createElement('span');
    boostLabel.className = 'gvec-bdock-label';
    boostLabel.textContent = 'BOOST';

    const boostPip = document.createElement('span');
    boostPip.className = 'gvec-bdock-pip';
    boostPip.dataset['ref'] = 'boostPip';
    boostPip.setAttribute('aria-hidden', 'true');
    boostPip.textContent = PIP_INACTIVE_GLYPH;

    boostBtn.appendChild(boostKbd);
    boostBtn.appendChild(boostLabel);
    boostBtn.appendChild(boostPip);
    root.appendChild(boostBtn);

    this.listen(boostBtn, 'pointerdown', (e) => {
      if (this.disposed || isNonPrimaryMouseButton(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const pid = getPointerId(e) ?? 0;
      this.boostPointerIds.add(pid);
      this.setBoostHeld(true);
    });

    const handleBoostRelease = (e: Event): void => {
      if (!this.boostHeld && this.boostPointerIds.size === 0) return;
      if (isNonPrimaryMouseButton(e)) return;
      e.stopPropagation();
      const pid = getPointerId(e);
      if (pid !== null && this.boostPointerIds.has(pid)) {
        this.boostPointerIds.delete(pid);
      } else {
        this.boostPointerIds.clear();
      }
      if (this.boostPointerIds.size === 0) {
        this.setBoostHeld(false);
      }
    };

    this.listen(boostBtn, 'pointerup', handleBoostRelease);
    this.listen(boostBtn, 'pointerleave', handleBoostRelease);
    this.listen(boostBtn, 'pointercancel', handleBoostRelease);
    this.listen(boostBtn, 'mousedown', stopPrimaryEventPropagation);
    this.listen(boostBtn, 'click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Divider between Boost and Overclocks
    root.appendChild(this.createDivider());

    // 2. Contextual [Z] & [X] Form Overclock pills (2 pre-allocated pooled slots)
    const ocGroup = document.createElement('div');
    ocGroup.className = 'gvec-bdock-oc-group';
    ocGroup.dataset['ref'] = 'overclockGroup';

    for (let i = 0; i < 2; i += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gvec-bdock-pill gvec-bdock-oc';
      btn.dataset['ref'] = `overclockSlot${i}`;
      btn.setAttribute('aria-pressed', 'false');

      const kbd = document.createElement('kbd');
      kbd.className = 'gvec-bdock-kbd';

      const label = document.createElement('span');
      label.className = 'gvec-bdock-label';

      const status = document.createElement('span');
      status.className = 'gvec-bdock-status';
      status.dataset['ref'] = `overclockStatus${i}`;
      status.textContent = 'STBY';
      status.style.display = 'none';

      const pip = document.createElement('span');
      pip.className = 'gvec-bdock-pip';
      pip.dataset['ref'] = `overclockPip${i}`;
      pip.setAttribute('aria-hidden', 'true');
      pip.textContent = PIP_INACTIVE_GLYPH;

      btn.appendChild(kbd);
      btn.appendChild(label);
      btn.appendChild(status);
      btn.appendChild(pip);
      ocGroup.appendChild(btn);

      const slot: OverclockSlotElements = {
        btn,
        kbd,
        label,
        status,
        pip,
        currentId: null,
        renderedVisible: null,
        renderedKeyHint: '',
        renderedLabel: '',
        renderedTooltip: '',
        renderedActive: null,
        renderedStandby: null,
        renderedPipGlyph: PIP_INACTIVE_GLYPH,
      };
      this.overclockSlots.push(slot);

      this.listen(btn, 'pointerdown', stopPrimaryEventPropagation);
      this.listen(btn, 'mousedown', stopPrimaryEventPropagation);
      this.listen(btn, 'click', (e) => {
        if (this.disposed) return;
        e.preventDefault();
        e.stopPropagation();
        if (slot.currentId) {
          this.callbacks.onToggleOverclock?.(slot.currentId);
        }
      });
    }
    root.appendChild(ocGroup);

    // Divider between Overclocks and Core Boost
    root.appendChild(this.createDivider());

    // 3. Clickable [V] CORE BOOST + compact reactor readout pill
    const coreBtn = document.createElement('button');
    coreBtn.type = 'button';
    coreBtn.className = 'gvec-bdock-pill gvec-bdock-core heat-idle';
    coreBtn.dataset['ref'] = 'coreBtn';
    coreBtn.setAttribute('aria-pressed', 'false');

    const coreKbd = document.createElement('kbd');
    coreKbd.className = 'gvec-bdock-kbd';
    coreKbd.textContent = 'V';

    const coreLabel = document.createElement('span');
    coreLabel.className = 'gvec-bdock-label';
    coreLabel.dataset['ref'] = 'coreLabel';

    const coreStatus = document.createElement('span');
    coreStatus.className = 'gvec-bdock-status';
    coreStatus.dataset['ref'] = 'coreStatus';
    coreStatus.textContent = 'STBY';
    coreStatus.style.display = 'none';

    const corePip = document.createElement('span');
    corePip.className = 'gvec-bdock-pip';
    corePip.dataset['ref'] = 'corePip';
    corePip.setAttribute('aria-hidden', 'true');
    corePip.textContent = PIP_INACTIVE_GLYPH;

    const reactor = document.createElement('span');
    reactor.className = 'gvec-bdock-reactor';
    reactor.dataset['ref'] = 'reactorReadout';

    coreBtn.appendChild(coreKbd);
    coreBtn.appendChild(coreLabel);
    coreBtn.appendChild(coreStatus);
    coreBtn.appendChild(corePip);
    coreBtn.appendChild(reactor);
    root.appendChild(coreBtn);

    this.listen(coreBtn, 'pointerdown', stopPrimaryEventPropagation);
    this.listen(coreBtn, 'mousedown', stopPrimaryEventPropagation);
    this.listen(coreBtn, 'click', (e) => {
      if (this.disposed) return;
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onToggleCoreBoost?.();
    });

    // 4. Tiny [B] ALL pill opening UpgradeModal
    const allModsBtn = document.createElement('button');
    allModsBtn.type = 'button';
    allModsBtn.className = 'gvec-bdock-pill gvec-bdock-all';
    allModsBtn.dataset['ref'] = 'allModsBtn';
    allModsBtn.setAttribute(
      'title',
      'Open full Reactor Modulator for tier 0–3 tuning [Optional key: B]',
    );

    const allKbd = document.createElement('kbd');
    allKbd.className = 'gvec-bdock-kbd';
    allKbd.textContent = 'B';

    const allLabel = document.createElement('span');
    allLabel.className = 'gvec-bdock-label';
    allLabel.textContent = 'ALL';

    allModsBtn.appendChild(allKbd);
    allModsBtn.appendChild(allLabel);
    root.appendChild(allModsBtn);

    this.listen(allModsBtn, 'pointerdown', stopPrimaryEventPropagation);
    this.listen(allModsBtn, 'mousedown', stopPrimaryEventPropagation);
    this.listen(allModsBtn, 'click', (e) => {
      if (this.disposed) return;
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onOpenAllMods?.();
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const handleBlur = (): void => {
        this.resetInputs();
      };
      window.addEventListener('blur', handleBlur);
      this.cleanups.push(() => {
        window.removeEventListener('blur', handleBlur);
      });
    }

    mountParent.appendChild(root);

    this.root = root;
    this.boostBtn = boostBtn;
    this.boostPipEl = boostPip;
    this.coreBtn = coreBtn;
    this.coreLabelEl = coreLabel;
    this.coreStatusEl = coreStatus;
    this.corePipEl = corePip;
    this.reactorEl = reactor;
    this.allModsBtn = allModsBtn;
    this.renderedBoostPipGlyph = PIP_INACTIVE_GLYPH;
    this.renderedCorePipGlyph = PIP_INACTIVE_GLYPH;

    this.update(DEFAULT_BOOST_DOCK_STATE);
  }

  /**
   * Synchronizes the dock's controls and telemetry with dirty-checking so unchanged frames
   * perform zero DOM writes.
   */
  update(state: BoostDockState): void {
    if (this.disposed) {
      return;
    }

    this.setVisible(state.visible);

    if (!this.root || !this.boostBtn || !this.coreBtn || !this.coreLabelEl || !this.reactorEl) {
      return;
    }

    // 1. Boost pill state
    const boosting = Boolean(state.boosting);
    if (this.renderedBoosting !== boosting) {
      this.renderedBoosting = boosting;
      this.boostBtn.classList.toggle('active', boosting);
      this.boostBtn.setAttribute('aria-pressed', boosting ? 'true' : 'false');
    }
    this.syncBoostPipGlyph();

    const energyAvailable = Boolean(state.energyAvailable);
    if (this.renderedEnergyAvailable !== energyAvailable) {
      this.renderedEnergyAvailable = energyAvailable;
      this.boostBtn.classList.toggle('depleted', !energyAvailable);
    }

    const boostTitle = energyAvailable
      ? 'Hold to engage thruster boost [Optional key: SHIFT]'
      : 'Thruster boost recharging — wait for Energy reserve [Optional key: SHIFT]';
    if (this.renderedBoostTitle !== boostTitle) {
      this.renderedBoostTitle = boostTitle;
      this.boostBtn.setAttribute('title', boostTitle);
    }

    // 2. Contextual Form Overclock pills ([Z] / [X])
    const formSlots = getActiveFormOverclockSlots(state.activeFormId);
    const activeSet = state.activeOverclocks;
    const brownOut = Boolean(state.brownOut);

    for (let i = 0; i < this.overclockSlots.length; i += 1) {
      const slotEl = this.overclockSlots[i];
      if (!slotEl) continue;

      const meta = formSlots[i];
      if (!meta) {
        slotEl.currentId = null;
        if (slotEl.renderedVisible !== false) {
          slotEl.renderedVisible = false;
          slotEl.btn.style.display = 'none';
          slotEl.btn.dataset['overclockId'] = '';
          slotEl.btn.dataset['keyHint'] = '';
        }
        continue;
      }

      slotEl.currentId = meta.id;
      if (slotEl.renderedVisible !== true) {
        slotEl.renderedVisible = true;
        slotEl.btn.style.display = '';
      }

      if (slotEl.renderedKeyHint !== meta.keyHint) {
        slotEl.renderedKeyHint = meta.keyHint;
        slotEl.kbd.textContent = meta.keyHint;
        slotEl.btn.dataset['keyHint'] = meta.keyHint;
      }

      if (slotEl.renderedLabel !== meta.shortLabel) {
        slotEl.renderedLabel = meta.shortLabel;
        slotEl.label.textContent = meta.shortLabel;
        slotEl.btn.dataset['overclockId'] = meta.id;
      }

      if (slotEl.renderedTooltip !== meta.tooltip) {
        slotEl.renderedTooltip = meta.tooltip;
        slotEl.btn.setAttribute('title', meta.tooltip);
      }

      const isEnabled = activeSet.includes(meta.id);
      const isPoweredActive = isEnabled && !brownOut;
      const isStandby = isEnabled && brownOut;

      if (slotEl.renderedActive !== isPoweredActive) {
        slotEl.renderedActive = isPoweredActive;
        slotEl.btn.classList.toggle('active', isPoweredActive);
      }

      if (slotEl.renderedStandby !== isStandby) {
        slotEl.renderedStandby = isStandby;
        slotEl.btn.classList.toggle('standby', isStandby);
        slotEl.status.style.display = isStandby ? '' : 'none';
      }

      const nextSlotPip = isPoweredActive ? PIP_ACTIVE_GLYPH : PIP_INACTIVE_GLYPH;
      if (slotEl.renderedPipGlyph !== nextSlotPip) {
        slotEl.renderedPipGlyph = nextSlotPip;
        slotEl.pip.textContent = nextSlotPip;
      }

      const pressedAttr = isEnabled ? 'true' : 'false';
      if (slotEl.btn.getAttribute('aria-pressed') !== pressedAttr) {
        slotEl.btn.setAttribute('aria-pressed', pressedAttr);
      }
    }

    // 3. Core Boost pill + Reactor Readout + Heat Level
    const coreLabel = formatBoostDockCoreLabel(state.activeCoreCount, state.totalCoreTiers);
    if (this.renderedCoreLabel !== coreLabel) {
      this.renderedCoreLabel = coreLabel;
      this.coreLabelEl.textContent = coreLabel;
    }

    const reactorText = formatBoostDockReactorReadout(
      state.mode,
      state.quanta,
      state.drainPerSec,
    );
    if (this.renderedReactorText !== reactorText) {
      this.renderedReactorText = reactorText;
      this.reactorEl.textContent = reactorText;
    }

    const coreEnabled = state.activeCoreCount > 0 && state.totalCoreTiers > 0;
    const coreActive = coreEnabled && !brownOut;
    const coreStandby = coreEnabled && brownOut;

    if (this.renderedCoreActive !== coreActive) {
      this.renderedCoreActive = coreActive;
      this.coreBtn.classList.toggle('active', coreActive);
    }

    if (this.renderedCoreStandby !== coreStandby) {
      this.renderedCoreStandby = coreStandby;
      this.coreBtn.classList.toggle('standby', coreStandby);
      if (this.coreStatusEl) {
        this.coreStatusEl.style.display = coreStandby ? '' : 'none';
      }
    }

    const nextCorePip = coreActive ? PIP_ACTIVE_GLYPH : PIP_INACTIVE_GLYPH;
    if (this.corePipEl && this.renderedCorePipGlyph !== nextCorePip) {
      this.renderedCorePipGlyph = nextCorePip;
      this.corePipEl.textContent = nextCorePip;
    }

    const corePressed = coreEnabled ? 'true' : 'false';
    if (this.coreBtn.getAttribute('aria-pressed') !== corePressed) {
      this.coreBtn.setAttribute('aria-pressed', corePressed);
    }

    if (this.renderedHeatLevel !== state.heatLevel) {
      this.renderedHeatLevel = state.heatLevel;
      for (const level of HEAT_CLASSES) {
        this.coreBtn.classList.toggle(`heat-${level}`, level === state.heatLevel);
      }
    }

    const safeDrain = Math.max(0, Number.isFinite(state.drainPerSec) ? state.drainPerSec : 0);
    const drainSummary =
      state.mode === 'sandbox'
        ? 'Sandbox 0 Q/s'
        : `${safeDrain.toFixed(1)} Q/s draw${brownOut ? ' (STBY — low Quanta)' : ''}`;
    const coreTitle = `Toggle Core Subroutines boost (${coreLabel} · ${drainSummary}) [Optional key: V]`;
    if (this.renderedCoreTitle !== coreTitle) {
      this.renderedCoreTitle = coreTitle;
      this.coreBtn.setAttribute('title', coreTitle);
    }

    void this.allModsBtn;
  }

  /**
   * Shows or hides the dock. Hiding automatically releases any held boost input.
   */
  setVisible(visible: boolean): void {
    if (this.disposed) {
      return;
    }

    const nextVisible = Boolean(visible);
    this.visible = nextVisible;
    if (!nextVisible) {
      this.resetInputs();
    }

    if (this.root && this.renderedVisible !== nextVisible) {
      this.renderedVisible = nextVisible;
      this.root.classList.toggle('hidden', !nextVisible);
      this.root.setAttribute('aria-hidden', nextVisible ? 'false' : 'true');
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  isBoostHeld(): boolean {
    return this.boostHeld;
  }

  /**
   * Releases any held on-screen boost press and notifies `onBoostHoldChange(false)` if active.
   */
  resetInputs(): void {
    this.boostPointerIds.clear();
    this.setBoostHeld(false);
  }

  /**
   * Releases inputs, detaches all event listeners, and removes the dock element from the DOM.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.resetInputs();
    this.disposed = true;

    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;

    if (this.root && this.root.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
  }

  private setBoostHeld(held: boolean): void {
    if (this.boostHeld === held) {
      return;
    }
    this.boostHeld = held;
    if (this.boostBtn) {
      this.boostBtn.classList.toggle('held', held);
    }
    this.syncBoostPipGlyph();
    this.callbacks.onBoostHoldChange?.(held);
  }

  private syncBoostPipGlyph(): void {
    if (!this.boostPipEl) return;
    const nextGlyph =
      this.boostHeld || this.renderedBoosting === true ? PIP_ACTIVE_GLYPH : PIP_INACTIVE_GLYPH;
    if (this.renderedBoostPipGlyph !== nextGlyph) {
      this.renderedBoostPipGlyph = nextGlyph;
      this.boostPipEl.textContent = nextGlyph;
    }
  }

  private createDivider(): HTMLSpanElement {
    const divider = document.createElement('span');
    divider.className = 'gvec-bdock-divider';
    divider.setAttribute('aria-hidden', 'true');
    return divider;
  }

  private listen(target: EventTarget, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    this.cleanups.push(() => {
      target.removeEventListener(type, handler);
    });
  }
}
