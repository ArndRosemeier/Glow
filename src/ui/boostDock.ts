import type { GameMode, PlayerFormId } from '../player/types.ts';
import {
  FIELD_REPAIR_INTEGRITY_AMOUNT,
  FIELD_REPAIR_QUANTA_COST,
  FORM_OVERCLOCKS,
  OVERCLOCK_UNLOCK_COST,
  OVERDRIVE_QUANTA_COST,
  type FormOverclockId,
  type ReactorHeatLevel,
} from '../player/upgradeSystem.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  detachElement,
  injectStyleOnce,
  resolveUiMountTarget,
} from './designTokens.ts';
import type { HudDensityPreset } from './settingsStore.ts';

export const BOOST_DOCK_STYLE_ID = 'glow-boost-dock-styles';

export const PIP_INACTIVE_GLYPH = '◇';
export const PIP_ACTIVE_GLYPH = '◆';

export interface FormOverclockSlotMeta {
  readonly id: FormOverclockId;
  readonly shortLabel: string;
  readonly keyHint: 'Z' | 'X';
  readonly drainPerSec: number;
  readonly unlockCost: number;
  readonly tooltip: string;
}

export interface BoostDockState {
  readonly activeFormId: PlayerFormId;
  readonly mode: GameMode;
  readonly boosting: boolean;
  readonly energyAvailable: boolean;
  readonly quanta: number;
  readonly drainPerSec?: number;
  readonly heatLevel?: ReactorHeatLevel;
  readonly brownOut?: boolean;
  readonly activeCoreCount?: number;
  readonly totalCoreTiers?: number;
  readonly activeOverclocks: readonly FormOverclockId[];
  readonly unlockedOverclocks?: readonly FormOverclockId[];
  readonly overdriveActive?: boolean;
  readonly overdriveRemainingSec?: number;
  readonly overdriveCooldownSec?: number;
  readonly integrity?: number;
  readonly maxIntegrity?: number;
  readonly repairCooldownSec?: number;
  readonly hudPreset?: HudDensityPreset;
  readonly visible: boolean;
}

export interface BoostDockCallbacks {
  onBoostHoldChange?: (held: boolean) => void;
  onToggleOverclock?: (id: FormOverclockId) => void;
  onTriggerOverdrive?: () => void;
  onTriggerFieldRepair?: () => void;
  /** Legacy fallback invoked when `onTriggerOverdrive` is not provided. */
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
    drainPerSec: 0,
    unlockCost: def.unlockCost,
    tooltip: `${def.name} (Unlock ${def.unlockCost} Q · 0 Q/s) — ${def.description} [Key: ${keyHint}]`,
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
 * Formats the compact reactor readout (`◈ <Q> Q` in Normal/Rogue, or `◈ 0 Q` in Sandbox).
 */
export function formatBoostDockReactorReadout(
  mode: GameMode,
  quanta: number,
  drainPerSec: number,
): string {
  void drainPerSec;
  if (mode === 'sandbox') {
    return '◈ FREE';
  }
  const safeQ = Math.max(0, Math.floor(Number.isFinite(quanta) ? quanta : 0));
  return `◈ ${safeQ} Q`;
}

/**
 * Formats the `[V] OVERDRIVE` status badge (`14S` when active, `CD 4S` on cooldown, `0Q` in Sandbox, `80Q` otherwise).
 */
export function formatOverdriveBadge(
  mode: GameMode,
  active: boolean,
  remainingSec: number,
  cooldownSec: number,
): string {
  if (active && remainingSec > 0) {
    return `${Math.max(1, Math.ceil(remainingSec))}S`;
  }
  if (cooldownSec > 0) {
    return `CD ${Math.max(1, Math.ceil(cooldownSec))}S`;
  }
  return mode === 'sandbox' ? '0Q' : `${OVERDRIVE_QUANTA_COST}Q`;
}

/**
 * Formats the `[G] REPAIR` status badge (`CD 5S` on cooldown, `FULL` at max integrity, `+45 HP · 0Q` in Sandbox, `+45 HP · 60Q` when damaged).
 */
export function formatRepairBadge(
  mode: GameMode,
  isFullHealth: boolean,
  cooldownSec: number,
): string {
  if (cooldownSec > 0) {
    return `CD ${Math.max(1, Math.ceil(cooldownSec))}S`;
  }
  if (isFullHealth) {
    return 'FULL';
  }
  const costText = mode === 'sandbox' ? '0Q' : `${FIELD_REPAIR_QUANTA_COST}Q`;
  return `+${FIELD_REPAIR_INTEGRITY_AMOUNT} HP · ${costText}`;
}

export const BOOST_DOCK_CSS = /* css */ `
.gvec-boost-dock {
  position: fixed;
  bottom: calc(92px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  box-sizing: border-box;
  pointer-events: auto;
  z-index: 22;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  max-width: calc(100vw - 420px);
  padding: 5px 7px;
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
  gap: 4px;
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
  gap: 4px;
  height: 29px;
  padding: 0 8px;
  background: rgba(4, 10, 20, 0.74);
  border: 1px solid rgba(148, 200, 232, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  color: rgba(172, 206, 230, 0.64);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.09em;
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
    opacity 0.15s ease,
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

.gvec-bdock-pill.dimmed {
  opacity: 0.52;
  border-color: rgba(148, 200, 232, 0.16);
  color: rgba(154, 188, 212, 0.52);
}

.gvec-bdock-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 4px;
  background: rgba(3, 8, 16, 0.92);
  border: 1px solid rgba(148, 200, 232, 0.26);
  clip-path: polygon(3px 0, 100% 0, 100% calc(100% - 3px), calc(100% - 3px) 100%, 0 100%, 0 3px);
  color: rgba(148, 214, 238, 0.78);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.5px;
  font-weight: 800;
  letter-spacing: 0.06em;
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

.gvec-bdock-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 4px;
  background: rgba(255, 190, 46, 0.14);
  border: 1px solid rgba(255, 190, 46, 0.56);
  color: #ffd978;
  font-size: 7.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1.1;
}

.gvec-bdock-status {
  display: none;
  padding: 1px 4px;
  background: rgba(255, 190, 46, 0.18);
  border: 1px solid rgba(255, 190, 46, 0.62);
  color: #ffe294;
  font-size: 7.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1.1;
}

/* 1. [SHIFT] BOOST Hold Pill — electric cyan #2cf6ff when active/held */
.gvec-bdock-boost {
  --bdock-glow-rgb: 44, 246, 255;
  border-color: rgba(44, 246, 255, 0.3);
  color: rgba(206, 238, 255, 0.78);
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

/* 2. Contextual [Z] / [X] Form Overclock Pills — radiant mint/cyan when ON, gold unlock prompt when locked */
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

.gvec-bdock-oc.locked .gvec-bdock-status {
  display: inline-flex;
  align-items: center;
}

.gvec-bdock-oc.locked.affordable {
  border-color: rgba(255, 190, 46, 0.78);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.2), rgba(44, 246, 255, 0.08));
  color: #fff2be;
}

.gvec-bdock-oc.locked.dimmed {
  border-style: dashed;
  border-color: rgba(255, 190, 46, 0.34);
}

/* 3. [V] OVERDRIVE Surge Pill — gold-cyan pulse when active, 80Q badge when ready, dimmed when < 80Q or cooling */
.gvec-bdock-overdrive {
  --bdock-glow-rgb: 255, 190, 46;
  gap: 5px;
}

.gvec-bdock-overdrive.ready {
  border-color: rgba(255, 190, 46, 0.78);
  background: linear-gradient(180deg, rgba(255, 190, 46, 0.22), rgba(44, 246, 255, 0.1));
  color: #fff3c4;
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.55);
}

.gvec-bdock-overdrive.ready .gvec-bdock-kbd {
  border-color: rgba(255, 190, 46, 0.72);
  color: #ffe38f;
}

.gvec-bdock-overdrive.active {
  --bdock-glow-rgb: 255, 190, 46;
  border-color: #ffd454;
  background: linear-gradient(135deg, rgba(255, 190, 46, 0.44), rgba(44, 246, 255, 0.34));
  color: #ffffff;
  text-shadow: 0 0 11px rgba(255, 212, 84, 0.95);
  animation: gvecOverdrivePulse 0.85s ease-in-out infinite;
}

.gvec-bdock-overdrive.active .gvec-bdock-kbd {
  background: rgba(255, 190, 46, 0.3);
  border-color: #ffffff;
  color: #ffffff;
  box-shadow: 0 0 8px rgba(255, 190, 46, 0.85);
}

.gvec-bdock-overdrive.active .gvec-bdock-badge {
  background: rgba(44, 246, 255, 0.28);
  border-color: #7bf8ff;
  color: #ffffff;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.9);
}

.gvec-bdock-overdrive.active .gvec-bdock-pip {
  color: #ffd454;
  text-shadow: 0 0 10px #ffd454, 0 0 18px rgba(44, 246, 255, 0.9);
  transform: scale(1.18);
}

/* 4. [G] REPAIR Tactical Field Repair Pill — emerald when ready, flashes emerald on trigger, dimmed at full HP */
.gvec-bdock-repair {
  --bdock-glow-rgb: 36, 255, 158;
  gap: 5px;
}

.gvec-bdock-repair.ready {
  border-color: rgba(36, 255, 158, 0.78);
  background: linear-gradient(180deg, rgba(36, 255, 158, 0.24), rgba(36, 255, 158, 0.08));
  color: #d8ffef;
  text-shadow: 0 0 8px rgba(36, 255, 158, 0.6);
}

.gvec-bdock-repair.ready .gvec-bdock-kbd {
  border-color: rgba(36, 255, 158, 0.72);
  color: #96ffd6;
}

.gvec-bdock-repair.ready .gvec-bdock-badge {
  background: rgba(36, 255, 158, 0.2);
  border-color: rgba(36, 255, 158, 0.72);
  color: #a4ffdb;
}

.gvec-bdock-repair.repair-flash {
  border-color: #24ff9e;
  background: linear-gradient(180deg, rgba(36, 255, 158, 0.58), rgba(44, 246, 255, 0.24));
  color: #ffffff;
  box-shadow: 0 0 22px rgba(36, 255, 158, 0.9), inset 0 0 14px rgba(36, 255, 158, 0.6);
  animation: gvecRepairFlash 0.55s ease-out;
}

/* 5. Tiny [B] ALL pill */
.gvec-bdock-all {
  padding: 0 7px;
  border-color: rgba(148, 200, 232, 0.22);
  color: rgba(178, 214, 238, 0.72);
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

@keyframes gvecOverdrivePulse {
  0%, 100% {
    box-shadow:
      0 0 14px rgba(255, 190, 46, 0.72),
      0 0 26px rgba(44, 246, 255, 0.34),
      inset 0 0 12px rgba(255, 190, 46, 0.36);
    border-color: #ffbe2e;
  }
  50% {
    box-shadow:
      0 0 22px rgba(44, 246, 255, 0.85),
      0 0 34px rgba(255, 190, 46, 0.55),
      inset 0 0 16px rgba(44, 246, 255, 0.48);
    border-color: #2cf6ff;
  }
}

@keyframes gvecRepairFlash {
  0% {
    box-shadow: 0 0 26px rgba(36, 255, 158, 0.95), inset 0 0 16px rgba(36, 255, 158, 0.75);
  }
  100% {
    box-shadow: 0 0 8px rgba(36, 255, 158, 0.28), inset 0 0 4px rgba(36, 255, 158, 0.16);
  }
}

@media (max-width: 1120px) {
  .gvec-boost-dock {
    bottom: 90px;
    max-width: calc(100vw - 380px);
    padding: 4px 5px;
    gap: 3px;
  }

  .gvec-bdock-oc-group {
    gap: 3px;
  }

  .gvec-bdock-pill {
    height: 24px;
    padding: 0 5px;
    gap: 3px;
    font-size: 7.5px;
    letter-spacing: 0.04em;
  }

  .gvec-bdock-kbd {
    padding: 1px 3px;
    font-size: 7px;
  }

  .gvec-bdock-badge,
  .gvec-bdock-status {
    padding: 1px 3px;
    font-size: 6.5px;
    letter-spacing: 0.04em;
  }

  .gvec-bdock-pip {
    font-size: 8.5px;
  }
}

body.glow-touch-active .gvec-boost-dock {
  bottom: calc(112px + env(safe-area-inset-bottom, 0px));
  max-width: calc(100vw - 556px);
  flex-wrap: wrap;
  padding: 4px 6px;
  gap: 4px;
}

body.glow-touch-active .gvec-boost-dock .gvec-bdock-pill {
  min-height: 40px;
  height: auto;
  padding: 6px 8px;
  font-size: 8.5px;
  letter-spacing: 0.05em;
}

body.glow-touch-active .gvec-boost-dock .gvec-bdock-kbd,
body.glow-touch-active .gvec-boost-dock .gvec-bdock-boost,
body.glow-touch-active .gvec-boost-dock .gvec-bdock-divider-boost {
  display: none;
}

@media (max-width: 960px) {
  .gvec-boost-dock {
    bottom: calc(100px + env(safe-area-inset-bottom, 0px));
    max-width: calc(100vw - 420px);
    padding: 3px 5px;
    gap: 3px;
  }

  .gvec-bdock-pill {
    height: 23px;
    padding: 0 4px;
    font-size: 7.5px;
    letter-spacing: 0.04em;
  }

  .gvec-bdock-divider {
    height: 14px;
  }
}

@media (max-width: 860px) {
  body.glow-touch-active .gvec-boost-dock {
    bottom: calc(112px + env(safe-area-inset-bottom, 0px));
    max-width: calc(100vw - 24px);
    padding: 4px 6px;
    gap: 4px;
  }

  body.glow-touch-active .gvec-boost-dock .gvec-bdock-pill {
    min-height: 40px;
    height: auto;
    padding: 6px 8px;
    font-size: 8.5px;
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
  renderedLocked: boolean | null;
  renderedAffordable: boolean | null;
  renderedDimmed: boolean | null;
  renderedStatusText: string;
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
  overdriveActive: false,
  overdriveRemainingSec: 0,
  overdriveCooldownSec: 0,
  integrity: 100,
  maxIntegrity: 100,
  repairCooldownSec: 0,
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
 * Clickable On-Screen Boost, Overclock & Active Quanta Ability Dock anchored directly above
 * the bottom-center Form Strip.
 * - `[SHIFT] BOOST`: press-and-hold thruster boost
 * - `[Z]` / `[X]`: contextual Form Overclocks (`LOCKED · 180Q` click-to-unlock vs `OFF ◇` / `ON ◆`)
 * - `[V] OVERDRIVE`: active `80 Q` -> `18s` Hyper-Overdrive Surge with live pulsing countdown
 * - `[G] REPAIR`: active `60 Q` -> `+45 HP` Tactical Field Repair with emerald flash
 * - `[B] ALL`: full Core Subroutines & Overclocks modal
 * Safe no-op in headless Node environments where `document` is undefined.
 */
export class BoostDockOverlay {
  private readonly callbacks: BoostDockCallbacks;
  private readonly root: HTMLDivElement | null = null;
  private readonly boostBtn: HTMLButtonElement | null = null;
  private readonly boostPipEl: HTMLSpanElement | null = null;
  private readonly ocGroupEl: HTMLDivElement | null = null;
  private readonly ocDividerEl: HTMLSpanElement | null = null;
  private readonly overclockSlots: OverclockSlotElements[] = [];
  private readonly overdriveBtn: HTMLButtonElement | null = null;
  private readonly overdriveLabelEl: HTMLSpanElement | null = null;
  private readonly overdriveBadgeEl: HTMLSpanElement | null = null;
  private readonly overdrivePipEl: HTMLSpanElement | null = null;
  private readonly repairBtn: HTMLButtonElement | null = null;
  private readonly repairLabelEl: HTMLSpanElement | null = null;
  private readonly repairBadgeEl: HTMLSpanElement | null = null;
  private readonly allModsBtn: HTMLButtonElement | null = null;

  private readonly boostPointerIds = new Set<number>();
  private readonly cleanups: Array<() => void> = [];

  private boostHeld = false;
  private visible = true;
  private disposed = false;
  private repairCanActivate = false;
  private repairFlashTimer: ReturnType<typeof setTimeout> | null = null;

  // Dirty-checking caches to prevent redundant per-frame DOM mutations
  private renderedVisible: boolean | null = null;
  private renderedOcGroupVisible: boolean | null = null;
  private renderedBoosting: boolean | null = null;
  private renderedBoostPipGlyph = '';
  private renderedEnergyAvailable: boolean | null = null;
  private renderedBoostTitle = '';
  private renderedOverdriveActive: boolean | null = null;
  private renderedOverdriveReady: boolean | null = null;
  private renderedOverdriveDimmed: boolean | null = null;
  private renderedOverdriveBadge = '';
  private renderedOverdrivePipGlyph = '';
  private renderedOverdriveTitle = '';
  private renderedRepairReady: boolean | null = null;
  private renderedRepairDimmed: boolean | null = null;
  private renderedRepairBadge = '';
  private renderedRepairTitle = '';

  constructor(container?: HTMLElement | null, callbacks: BoostDockCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document === 'undefined') {
      return;
    }

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(BOOST_DOCK_STYLE_ID, BOOST_DOCK_CSS);

    const mountParent = resolveUiMountTarget(container);
    if (!mountParent) {
      return;
    }

    const root = document.createElement('div');
    root.className = 'gvec-boost-dock';
    root.dataset['ref'] = 'boostDock';
    root.setAttribute('role', 'toolbar');
    root.setAttribute('aria-label', 'Boost, Overclock, Overdrive and Repair Dock');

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

    // Divider between Boost and Overclocks (hidden on touch where touch pad provides BOOST)
    const boostDivider = this.createDivider();
    boostDivider.classList.add('gvec-bdock-divider-boost');
    root.appendChild(boostDivider);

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
      status.textContent = `LOCKED · ${OVERCLOCK_UNLOCK_COST}Q`;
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
        renderedLocked: null,
        renderedAffordable: null,
        renderedDimmed: null,
        renderedStatusText: `LOCKED · ${OVERCLOCK_UNLOCK_COST}Q`,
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

    // Divider between Overclocks and Active Quanta Abilities
    const ocDivider = this.createDivider();
    root.appendChild(ocDivider);

    // 3. Clickable [V] OVERDRIVE Surge pill
    const overdriveBtn = document.createElement('button');
    overdriveBtn.type = 'button';
    overdriveBtn.className = 'gvec-bdock-pill gvec-bdock-overdrive';
    overdriveBtn.dataset['ref'] = 'overdriveBtn';
    overdriveBtn.setAttribute('aria-pressed', 'false');

    const overdriveKbd = document.createElement('kbd');
    overdriveKbd.className = 'gvec-bdock-kbd';
    overdriveKbd.textContent = 'V';

    const overdriveLabel = document.createElement('span');
    overdriveLabel.className = 'gvec-bdock-label';
    overdriveLabel.dataset['ref'] = 'overdriveLabel';
    overdriveLabel.textContent = 'OVERDRIVE';

    const overdriveBadge = document.createElement('span');
    overdriveBadge.className = 'gvec-bdock-badge';
    overdriveBadge.dataset['ref'] = 'overdriveBadge';

    const overdrivePip = document.createElement('span');
    overdrivePip.className = 'gvec-bdock-pip';
    overdrivePip.dataset['ref'] = 'overdrivePip';
    overdrivePip.setAttribute('aria-hidden', 'true');
    overdrivePip.textContent = PIP_INACTIVE_GLYPH;

    overdriveBtn.appendChild(overdriveKbd);
    overdriveBtn.appendChild(overdriveLabel);
    overdriveBtn.appendChild(overdriveBadge);
    overdriveBtn.appendChild(overdrivePip);
    root.appendChild(overdriveBtn);

    this.listen(overdriveBtn, 'pointerdown', stopPrimaryEventPropagation);
    this.listen(overdriveBtn, 'mousedown', stopPrimaryEventPropagation);
    this.listen(overdriveBtn, 'click', (e) => {
      if (this.disposed) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.callbacks.onTriggerOverdrive) {
        this.callbacks.onTriggerOverdrive();
      } else {
        this.callbacks.onToggleCoreBoost?.();
      }
    });

    // 4. Compact clickable [G] REPAIR pill
    const repairBtn = document.createElement('button');
    repairBtn.type = 'button';
    repairBtn.className = 'gvec-bdock-pill gvec-bdock-repair';
    repairBtn.dataset['ref'] = 'repairBtn';
    repairBtn.setAttribute('aria-pressed', 'false');

    const repairKbd = document.createElement('kbd');
    repairKbd.className = 'gvec-bdock-kbd';
    repairKbd.textContent = 'G';

    const repairLabel = document.createElement('span');
    repairLabel.className = 'gvec-bdock-label';
    repairLabel.dataset['ref'] = 'repairLabel';
    repairLabel.textContent = 'REPAIR';

    const repairBadge = document.createElement('span');
    repairBadge.className = 'gvec-bdock-badge';
    repairBadge.dataset['ref'] = 'repairBadge';

    repairBtn.appendChild(repairKbd);
    repairBtn.appendChild(repairLabel);
    repairBtn.appendChild(repairBadge);
    root.appendChild(repairBtn);

    this.listen(repairBtn, 'pointerdown', stopPrimaryEventPropagation);
    this.listen(repairBtn, 'mousedown', stopPrimaryEventPropagation);
    this.listen(repairBtn, 'click', (e) => {
      if (this.disposed) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.repairCanActivate) {
        this.flashRepair();
      }
      this.callbacks.onTriggerFieldRepair?.();
    });

    // 5. Tiny [B] ALL pill opening UpgradeModal
    const allModsBtn = document.createElement('button');
    allModsBtn.type = 'button';
    allModsBtn.className = 'gvec-bdock-pill gvec-bdock-all';
    allModsBtn.dataset['ref'] = 'allModsBtn';
    allModsBtn.setAttribute(
      'title',
      'Open Core Subroutines & Overclocks Unlocks [Key: B]',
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
    this.ocGroupEl = ocGroup;
    this.ocDividerEl = ocDivider;
    this.overdriveBtn = overdriveBtn;
    this.overdriveLabelEl = overdriveLabel;
    this.overdriveBadgeEl = overdriveBadge;
    this.overdrivePipEl = overdrivePip;
    this.repairBtn = repairBtn;
    this.repairLabelEl = repairLabel;
    this.repairBadgeEl = repairBadge;
    this.allModsBtn = allModsBtn;
    this.renderedBoostPipGlyph = PIP_INACTIVE_GLYPH;
    this.renderedOverdrivePipGlyph = PIP_INACTIVE_GLYPH;

    this.update(DEFAULT_BOOST_DOCK_STATE);
  }

  /**
   * Triggers a crisp emerald flash animation on the `[G] REPAIR` pill (e.g. when triggered via click or `[G]` key).
   */
  flashRepair(): void {
    if (this.disposed || !this.repairBtn) return;
    if (this.repairFlashTimer !== null) {
      clearTimeout(this.repairFlashTimer);
      this.repairFlashTimer = null;
    }
    this.repairBtn.classList.remove('repair-flash');
    this.repairBtn.classList.add('repair-flash');
    this.repairFlashTimer = setTimeout(() => {
      this.repairFlashTimer = null;
      this.repairBtn?.classList.remove('repair-flash');
    }, 550);
  }

  /**
   * Synchronizes the dock's controls and telemetry with dirty-checking so unchanged frames
   * perform zero DOM writes.
   */
  update(state: BoostDockState): void {
    if (this.disposed) {
      return;
    }

    const effectiveVisible = state.visible && state.hudPreset !== 'minimal';
    this.setVisible(effectiveVisible);

    if (
      !this.root ||
      !this.boostBtn ||
      !this.overdriveBtn ||
      !this.overdriveBadgeEl ||
      !this.repairBtn ||
      !this.repairBadgeEl
    ) {
      return;
    }

    const isSandbox = state.mode === 'sandbox';
    const hideLockedOverclocks = state.hudPreset === 'standard';
    const quanta = Math.max(0, Number.isFinite(state.quanta) ? state.quanta : 0);

    // 1. [SHIFT] BOOST pill state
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
      ? 'Hold to engage thruster boost [Key: SHIFT]'
      : 'Thruster boost recharging — wait for Energy reserve [Key: SHIFT]';
    if (this.renderedBoostTitle !== boostTitle) {
      this.renderedBoostTitle = boostTitle;
      this.boostBtn.setAttribute('title', boostTitle);
    }

    // 2. Contextual Form Overclock pills ([Z] / [X])
    const formSlots = getActiveFormOverclockSlots(state.activeFormId);
    const activeSet = state.activeOverclocks;
    const unlockedSet = state.unlockedOverclocks;
    let visibleOverclockCount = 0;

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

      const isEnabled = activeSet.includes(meta.id);
      const isUnlocked =
        isSandbox ||
        isEnabled ||
        unlockedSet === undefined ||
        unlockedSet.includes(meta.id);
      const isLocked = !isUnlocked;

      if (hideLockedOverclocks && isLocked) {
        slotEl.currentId = meta.id;
        if (slotEl.renderedVisible !== false) {
          slotEl.renderedVisible = false;
          slotEl.btn.style.display = 'none';
        }
        continue;
      }

      visibleOverclockCount += 1;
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

      const canUnlock = isLocked && quanta >= meta.unlockCost;
      const isDimmed = isLocked && !canUnlock;

      const tooltip = isLocked
        ? canUnlock
          ? `${meta.shortLabel} — Click or press [${meta.keyHint}] to unlock permanently (${meta.unlockCost} Q)`
          : `${meta.shortLabel} — Locked (Requires ${meta.unlockCost} Q to permanently unlock)`
        : meta.tooltip;

      if (slotEl.renderedTooltip !== tooltip) {
        slotEl.renderedTooltip = tooltip;
        slotEl.btn.setAttribute('title', tooltip);
      }

      if (slotEl.renderedActive !== isEnabled) {
        slotEl.renderedActive = isEnabled;
        slotEl.btn.classList.toggle('active', isEnabled);
      }

      if (slotEl.renderedLocked !== isLocked) {
        slotEl.renderedLocked = isLocked;
        slotEl.btn.classList.toggle('locked', isLocked);
        slotEl.status.style.display = isLocked ? '' : 'none';
      }

      if (slotEl.renderedAffordable !== canUnlock) {
        slotEl.renderedAffordable = canUnlock;
        slotEl.btn.classList.toggle('affordable', canUnlock);
      }

      if (slotEl.renderedDimmed !== isDimmed) {
        slotEl.renderedDimmed = isDimmed;
        slotEl.btn.classList.toggle('dimmed', isDimmed);
      }

      const statusText = `LOCKED · ${meta.unlockCost}Q`;
      if (isLocked && slotEl.renderedStatusText !== statusText) {
        slotEl.renderedStatusText = statusText;
        slotEl.status.textContent = statusText;
      }

      const nextSlotPip = isEnabled ? PIP_ACTIVE_GLYPH : PIP_INACTIVE_GLYPH;
      if (slotEl.renderedPipGlyph !== nextSlotPip) {
        slotEl.renderedPipGlyph = nextSlotPip;
        slotEl.pip.textContent = nextSlotPip;
      }

      const pressedAttr = isEnabled ? 'true' : 'false';
      if (slotEl.btn.getAttribute('aria-pressed') !== pressedAttr) {
        slotEl.btn.setAttribute('aria-pressed', pressedAttr);
      }
    }

    const ocGroupVisible = visibleOverclockCount > 0;
    if (this.renderedOcGroupVisible !== ocGroupVisible) {
      this.renderedOcGroupVisible = ocGroupVisible;
      if (this.ocGroupEl) {
        this.ocGroupEl.style.display = ocGroupVisible ? '' : 'none';
      }
      if (this.ocDividerEl) {
        this.ocDividerEl.style.display = ocGroupVisible ? '' : 'none';
      }
    }

    // 3. [V] OVERDRIVE Surge pill
    const overdriveRemaining = Math.max(
      0,
      Number.isFinite(state.overdriveRemainingSec ?? 0) ? (state.overdriveRemainingSec ?? 0) : 0,
    );
    const overdriveCooldown = Math.max(
      0,
      Number.isFinite(state.overdriveCooldownSec ?? 0) ? (state.overdriveCooldownSec ?? 0) : 0,
    );
    const overdriveActive = Boolean(state.overdriveActive) || overdriveRemaining > 0;
    const overdriveAffordable = isSandbox || quanta >= OVERDRIVE_QUANTA_COST;
    const overdriveReady = !overdriveActive && overdriveCooldown <= 0 && overdriveAffordable;
    const overdriveDimmed = !overdriveActive && !overdriveReady;

    const overdriveBadge = formatOverdriveBadge(
      state.mode,
      overdriveActive,
      overdriveRemaining,
      overdriveCooldown,
    );
    if (this.renderedOverdriveBadge !== overdriveBadge) {
      this.renderedOverdriveBadge = overdriveBadge;
      this.overdriveBadgeEl.textContent = overdriveBadge;
    }

    if (this.renderedOverdriveActive !== overdriveActive) {
      this.renderedOverdriveActive = overdriveActive;
      this.overdriveBtn.classList.toggle('active', overdriveActive);
      this.overdriveBtn.setAttribute('aria-pressed', overdriveActive ? 'true' : 'false');
    }

    if (this.renderedOverdriveReady !== overdriveReady) {
      this.renderedOverdriveReady = overdriveReady;
      this.overdriveBtn.classList.toggle('ready', overdriveReady);
    }

    if (this.renderedOverdriveDimmed !== overdriveDimmed) {
      this.renderedOverdriveDimmed = overdriveDimmed;
      this.overdriveBtn.classList.toggle('dimmed', overdriveDimmed);
    }

    const nextOdPip = overdriveActive ? PIP_ACTIVE_GLYPH : PIP_INACTIVE_GLYPH;
    if (this.overdrivePipEl && this.renderedOverdrivePipGlyph !== nextOdPip) {
      this.renderedOverdrivePipGlyph = nextOdPip;
      this.overdrivePipEl.textContent = nextOdPip;
    }

    const overdriveTitle = overdriveActive
      ? `Overdrive Surge ACTIVE (${Math.ceil(overdriveRemaining)}s left) — +35% Weapon DMG, +20% Speed, 0 Boost Drain`
      : overdriveCooldown > 0
        ? `Overdrive cooling down (${Math.ceil(overdriveCooldown)}s) [Key: V]`
        : isSandbox
          ? 'Trigger Overdrive Surge (0 Q in Sandbox · 18s Hyper-Overdrive) [Key: V]'
          : `Trigger Overdrive Surge (${OVERDRIVE_QUANTA_COST} Q · 18s +35% DMG, +20% Speed, 0 Boost Drain) [Key: V]`;
    if (this.renderedOverdriveTitle !== overdriveTitle) {
      this.renderedOverdriveTitle = overdriveTitle;
      this.overdriveBtn.setAttribute('title', overdriveTitle);
    }

    // 4. [G] REPAIR Tactical Field Repair pill
    const maxIntegrity = Math.max(
      1,
      Number.isFinite(state.maxIntegrity ?? 100) ? (state.maxIntegrity ?? 100) : 100,
    );
    const integrity = Math.min(
      maxIntegrity,
      Math.max(0, Number.isFinite(state.integrity ?? maxIntegrity) ? (state.integrity ?? maxIntegrity) : maxIntegrity),
    );
    const repairCooldown = Math.max(
      0,
      Number.isFinite(state.repairCooldownSec ?? 0) ? (state.repairCooldownSec ?? 0) : 0,
    );
    const isFullHealth = maxIntegrity - integrity <= 1e-6;
    const repairAffordable = isSandbox || quanta >= FIELD_REPAIR_QUANTA_COST;
    const repairReady = !isFullHealth && repairCooldown <= 0 && repairAffordable;
    const repairDimmed = !repairReady;
    this.repairCanActivate = repairReady;

    const repairBadge = formatRepairBadge(state.mode, isFullHealth, repairCooldown);
    if (this.renderedRepairBadge !== repairBadge) {
      this.renderedRepairBadge = repairBadge;
      this.repairBadgeEl.textContent = repairBadge;
    }

    if (this.renderedRepairReady !== repairReady) {
      this.renderedRepairReady = repairReady;
      this.repairBtn.classList.toggle('ready', repairReady);
    }

    if (this.renderedRepairDimmed !== repairDimmed) {
      this.renderedRepairDimmed = repairDimmed;
      this.repairBtn.classList.toggle('dimmed', repairDimmed);
    }

    const repairTitle = isFullHealth
      ? 'Field Repair — Integrity full [Key: G]'
      : repairCooldown > 0
        ? `Field Repair cooling down (${Math.ceil(repairCooldown)}s) [Key: G]`
        : isSandbox
          ? `Trigger Field Repair (+${FIELD_REPAIR_INTEGRITY_AMOUNT} Integrity · 0 Q in Sandbox) [Key: G]`
          : `Trigger Field Repair (+${FIELD_REPAIR_INTEGRITY_AMOUNT} Integrity · ${FIELD_REPAIR_QUANTA_COST} Q) [Key: G]`;
    if (this.renderedRepairTitle !== repairTitle) {
      this.renderedRepairTitle = repairTitle;
      this.repairBtn.setAttribute('title', repairTitle);
    }

    void this.overdriveLabelEl;
    void this.repairLabelEl;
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
    if (this.repairFlashTimer !== null) {
      clearTimeout(this.repairFlashTimer);
      this.repairFlashTimer = null;
    }
    this.disposed = true;

    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;

    detachElement(this.root);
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
