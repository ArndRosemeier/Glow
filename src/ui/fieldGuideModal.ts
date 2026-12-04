import {
  FACTION_DEFINITIONS,
  FACTION_IDENTITIES,
  type FactionId,
} from '../factions/index.ts';
import { FACTION_PITCH_CARDS, type FactionPitchCard } from '../factions/factionVehicles.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
} from './designTokens.ts';
import { BaseModal } from './baseModal.ts';

const CODEX_FACTION_ORDER: readonly FactionId[] = Object.freeze([
  'weavers',
  'architects',
  'reclaimers',
  'archivists',
]);

export interface FieldGuideModalCallbacks {
  onClose?: () => void;
  onReplayOnboarding?: () => void;
  onUiInteract?: () => void;
}

export type FieldGuideChapterId =
  | 'controls'
  | 'materials'
  | 'forms'
  | 'quanta'
  | 'world'
  | 'modes';

export type FieldGuideShowcaseFormId = 'cycle' | 'prism' | 'delta' | 'siege';

export type FieldGuideMaterialFocus = 'obsidian' | 'mirror' | 'elastic';

export interface FieldGuideChapterMeta {
  readonly id: FieldGuideChapterId;
  readonly number: string;
  readonly label: string;
  readonly shortTitle: string;
  readonly subtitle: string;
  readonly accent: string;
  readonly actionLabel: string;
}

export const FIELD_GUIDE_CHAPTERS: readonly FieldGuideChapterMeta[] = [
  {
    id: 'controls',
    number: '01',
    label: '01 · DRIVE & LOOK',
    shortTitle: 'DRIVE & LOOK',
    subtitle: 'RMB STEERING · MMB FREE-LOOK · 1P↔3P ZOOM · TOUCH',
    accent: '#2cf6ff',
    actionLabel: 'TOGGLE 1P ↔ 3P',
  },
  {
    id: 'materials',
    number: '02',
    label: '02 · 3 MATERIALS',
    shortTitle: '3 MATERIALS',
    subtitle: 'OBSIDIAN FRACTURE · CHROME RESONANCE · EMERALD SLINGSHOT',
    accent: '#24ff9e',
    actionLabel: 'TRIGGER PULSE',
  },
  {
    id: 'forms',
    number: '03',
    label: '03 · 4 MORPH FORMS',
    shortTitle: '4 MORPH FORMS',
    subtitle: 'OCTAHEDRAL MORPH MATRIX · VEHICLE BLUEPRINTS & WEAPONS',
    accent: '#ffbe2e',
    actionLabel: 'AUTO-CYCLE: ON',
  },
  {
    id: 'quanta',
    number: '04',
    label: '04 · QUANTA REACTOR',
    shortTitle: 'QUANTA REACTOR',
    subtitle: 'CRYSTAL TIERS · LIVE LOAD ×M · SUBROUTINES & OVERCLOCKS',
    accent: '#ff3ea5',
    actionLabel: 'INJECT +75 Q',
  },
  {
    id: 'world',
    number: '05',
    label: '05 · FACTIONS & RIFTS',
    shortTitle: 'FACTIONS & RIFTS',
    subtitle: '[E] DIRECT SYNC · GRAND PLANS · ABYSS TRAMPOLINES',
    accent: '#2cf6ff',
    actionLabel: 'PULSE SYNC & RIFT',
  },
  {
    id: 'modes',
    number: '06',
    label: '06 · MODES & CO-OP',
    shortTitle: 'MODES & CO-OP',
    subtitle: 'NORMAL · SANDBOX · ROGUE · GAMEHUB MULTIPLAYER [P]',
    accent: '#ffbe2e',
    actionLabel: 'CYCLE SPOTLIGHT',
  },
] as const;

const FORM_ORDER: readonly FieldGuideShowcaseFormId[] = ['cycle', 'prism', 'delta', 'siege'];
const FORM_AUTO_CYCLE_SEC = 5.0;

const FIELD_GUIDE_STYLE_ID = 'glow-field-guide-modal-styles';

const FIELD_GUIDE_CSS = /* css */ `
@keyframes gvecFgScanline {
  0% { transform: translateX(-35%); opacity: 0.35; }
  50% { transform: translateX(35%); opacity: 0.95; }
  100% { transform: translateX(-35%); opacity: 0.35; }
}

@keyframes gvecFgStageSweep {
  0% { top: -8%; opacity: 0.9; }
  100% { top: 106%; opacity: 0; }
}

@keyframes gvecFgDeckEnter {
  0% { opacity: 0.18; transform: translateY(6px); }
  100% { opacity: 1; transform: translateY(0); }
}

.gvec-fg-panel {
  width: min(1020px, 95vw);
  height: min(640px, 90vh);
  display: flex;
  flex-direction: column;
  padding: 14px 18px;
  overflow: hidden;
  box-sizing: border-box;
}

.gvec-fg-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.22);
  flex-shrink: 0;
}

.gvec-fg-header::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 1px;
  background: linear-gradient(90deg, transparent 0%, rgba(44, 246, 255, 0.95) 50%, transparent 100%);
  animation: gvecFgScanline 5.5s ease-in-out infinite;
  pointer-events: none;
}

.gvec-fg-title-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.gvec-fg-title-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.gvec-fg-title {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 16.5px;
  font-weight: 700;
  letter-spacing: 0.22em;
  color: #ffffff;
  text-shadow: 0 0 18px rgba(44, 246, 255, 0.5);
  white-space: nowrap;
}

.gvec-fg-sub {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.16em;
  color: var(--gvec-text-dim);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-fg-header-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.gvec-fg-counter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  background: rgba(6, 16, 30, 0.85);
  border: 1px solid rgba(44, 246, 255, 0.36);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--gvec-cyan);
}

.gvec-fg-counter span {
  color: var(--gvec-text-dim);
  font-weight: 500;
}

.gvec-fg-workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 14px;
  margin-top: 10px;
  overflow: hidden;
}

@media (max-width: 860px) {
  .gvec-fg-workspace {
    grid-template-columns: 172px minmax(0, 1fr);
    gap: 10px;
  }
}

/* Left Chapter Rail */
.gvec-fg-rail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  padding-right: 2px;
}

.gvec-fg-rail-label {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.22em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
  padding: 0 2px 2px;
}

.gvec-fg-nav-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  min-height: 0;
}

.gvec-fg-tab {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  background: rgba(6, 14, 28, 0.72);
  border: 1px solid rgba(148, 200, 232, 0.16);
  border-left: 2px solid rgba(148, 200, 232, 0.28);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease, transform 0.12s ease;
}

.gvec-fg-tab:hover,
.gvec-fg-tab:focus-visible {
  background: rgba(12, 26, 48, 0.88);
  border-color: rgba(44, 246, 255, 0.45);
  color: var(--gvec-text);
  transform: translateX(2px);
}

.gvec-fg-tab.active {
  background: linear-gradient(90deg, rgba(44, 246, 255, 0.2), rgba(8, 20, 38, 0.92));
  border-color: var(--tab-accent, var(--gvec-cyan));
  border-left: 3px solid var(--tab-accent, var(--gvec-cyan));
  color: #ffffff;
  box-shadow: inset 0 0 18px rgba(44, 246, 255, 0.12), 0 0 14px rgba(44, 246, 255, 0.16);
}

.gvec-fg-tab-num {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--tab-accent, var(--gvec-cyan));
  min-width: 18px;
  flex-shrink: 0;
}

.gvec-fg-tab-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.gvec-fg-tab-title {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-fg-tab-tag {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 9.2px;
  color: var(--gvec-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}

.gvec-fg-tab.active .gvec-fg-tab-tag {
  color: rgba(230, 246, 255, 0.82);
}

.gvec-fg-rail-tip {
  margin-top: auto;
  padding: 7px 9px;
  background: rgba(5, 13, 25, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.16);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  line-height: 1.45;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
}

.gvec-fg-rail-tip strong {
  color: var(--gvec-cyan);
}

/* Main Interactive Stage */
.gvec-fg-stage {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.gvec-fg-canvas-frame {
  position: relative;
  height: 210px;
  flex-shrink: 0;
  background: radial-gradient(circle at 50% 30%, rgba(10, 26, 48, 0.85), rgba(2, 6, 15, 0.98));
  border: 1px solid rgba(44, 246, 255, 0.36);
  clip-path: var(--gvec-chamfer-md);
  box-shadow:
    inset 0 0 28px rgba(44, 246, 255, 0.08),
    0 6px 24px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}

.gvec-fg-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: pointer;
}

.gvec-fg-stage-sweep {
  position: absolute;
  left: 0;
  right: 0;
  height: 28px;
  top: -32px;
  background: linear-gradient(180deg, transparent, rgba(44, 246, 255, 0.32), rgba(255, 255, 255, 0.55), transparent);
  pointer-events: none;
  opacity: 0;
}

.gvec-fg-stage-sweep.sweeping {
  animation: gvecFgStageSweep 0.44s ease-out forwards;
}

.gvec-fg-canvas-hud {
  position: absolute;
  top: 7px;
  left: 10px;
  right: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
}

.gvec-fg-live-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  background: rgba(3, 9, 20, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.34);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
}

.gvec-fg-live-dot {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  background: var(--gvec-cyan);
  box-shadow: 0 0 8px var(--gvec-cyan);
}

.gvec-fg-stage-btn {
  pointer-events: auto;
  padding: 3px 9px;
  font-size: 8.8px;
  letter-spacing: 0.13em;
  background: rgba(4, 14, 28, 0.86);
}

/* Chapter Deck Container */
.gvec-fg-deck-wrap {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}

.gvec-fg-chapter-deck {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gvec-fg-chapter-deck.hidden {
  display: none;
}

.gvec-fg-chapter-deck.entering {
  animation: gvecFgDeckEnter 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.gvec-fg-deck-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.gvec-fg-deck-title {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
}

.gvec-fg-deck-sub {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Chapter 1: Keycap Clusters */
.gvec-fg-key-clusters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-cluster {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 8px;
  background: rgba(6, 14, 28, 0.76);
  border: 1px solid rgba(44, 246, 255, 0.2);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-cluster-title {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
  padding-bottom: 3px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.14);
}

.gvec-fg-key-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
}

.gvec-fg-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 5px;
  background: rgba(44, 246, 255, 0.12);
  border: 1px solid rgba(44, 246, 255, 0.44);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--gvec-cyan);
  white-space: nowrap;
  flex-shrink: 0;
}

.gvec-fg-key-label {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10px;
  color: rgba(218, 238, 252, 0.88);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gvec-fg-touch-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(8, 20, 38, 0.78);
  border: 1px solid rgba(36, 255, 158, 0.34);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.5px;
  color: rgba(218, 238, 252, 0.9);
}

.gvec-fg-touch-pill {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #24ff9e;
  padding: 2px 6px;
  background: rgba(36, 255, 158, 0.14);
  border: 1px solid rgba(36, 255, 158, 0.45);
  clip-path: var(--gvec-chamfer-sm);
  flex-shrink: 0;
}

/* Chapter 2: 3 Interactive Material Cards */
.gvec-fg-mat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}

.gvec-fg-mat-card {
  appearance: none;
  -webkit-appearance: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 11px;
  background: rgba(6, 14, 28, 0.8);
  border: 1px solid var(--mat-border, rgba(44, 246, 255, 0.34));
  clip-path: var(--gvec-chamfer-sm);
  box-shadow: inset 0 0 16px var(--mat-glow, rgba(44, 246, 255, 0.06));
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: transform 0.14s ease, box-shadow 0.16s ease, border-color 0.16s ease, background 0.16s ease;
}

.gvec-fg-mat-card:hover,
.gvec-fg-mat-card.active {
  background: rgba(10, 24, 44, 0.94);
  border-color: var(--mat-accent, var(--gvec-cyan));
  box-shadow: inset 0 0 22px var(--mat-glow, rgba(44, 246, 255, 0.16)), 0 0 14px var(--mat-glow, rgba(44, 246, 255, 0.22));
  transform: translateY(-1px);
}

.gvec-fg-mat-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gvec-fg-swatch {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(3, 8, 18, 0.92);
  border: 1px solid var(--mat-border, rgba(44, 246, 255, 0.48));
  clip-path: var(--gvec-chamfer-sm);
  flex-shrink: 0;
}

.gvec-fg-card-title {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: var(--mat-accent, var(--gvec-text));
}

.gvec-fg-card-tag {
  display: block;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.2px;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
  margin-top: 1px;
}

.gvec-fg-card-desc {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.6px;
  line-height: 1.38;
  color: rgba(218, 238, 252, 0.9);
}

.gvec-fg-card-cta {
  margin-top: auto;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.4px;
  letter-spacing: 0.14em;
  color: var(--mat-accent, var(--gvec-cyan));
  text-transform: uppercase;
  opacity: 0.88;
}

/* Chapter 3: 4 Interactive Morph Form Selector Cards */
.gvec-fg-forms-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-form-btn {
  appearance: none;
  -webkit-appearance: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  background: rgba(6, 14, 28, 0.76);
  border: 1px solid rgba(148, 200, 232, 0.2);
  border-left: 3px solid var(--form-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, transform 0.12s ease;
}

.gvec-fg-form-btn:hover {
  background: rgba(12, 26, 46, 0.9);
  border-color: var(--form-accent, var(--gvec-cyan));
  transform: translateY(-1px);
}

.gvec-fg-form-btn.active {
  background: linear-gradient(90deg, rgba(44, 246, 255, 0.14), rgba(8, 20, 38, 0.94));
  border-color: var(--form-accent, var(--gvec-cyan));
  box-shadow: inset 0 0 18px rgba(44, 246, 255, 0.1), 0 0 14px rgba(44, 246, 255, 0.18);
}

.gvec-fg-slot-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 26px;
  padding: 0 5px;
  background: rgba(4, 12, 24, 0.95);
  border: 1px solid var(--form-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--form-accent, var(--gvec-cyan));
  flex-shrink: 0;
}

.gvec-fg-form-btn.active .gvec-fg-slot-badge {
  background: var(--form-accent, var(--gvec-cyan));
  color: #030812;
  box-shadow: 0 0 10px var(--form-accent, var(--gvec-cyan));
}

.gvec-fg-form-meta {
  min-width: 0;
  flex: 1;
}

.gvec-fg-form-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #ffffff;
}

.gvec-fg-form-role {
  font-size: 8.2px;
  color: var(--form-accent, var(--gvec-cyan));
  letter-spacing: 0.1em;
}

.gvec-fg-form-desc {
  margin-top: 2px;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.4px;
  line-height: 1.32;
  color: rgba(206, 232, 248, 0.86);
}

/* Chapter 4: Quanta Reactor Cards */
.gvec-fg-tier-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-tier-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: rgba(6, 14, 28, 0.82);
  border: 1px solid var(--tier-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-tier-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--tier-accent, var(--gvec-cyan));
}

.gvec-fg-tier-val {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  color: #ffffff;
}

.gvec-fg-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-info-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 9px 11px;
  background: rgba(6, 14, 28, 0.78);
  border: 1px solid var(--card-border, rgba(44, 246, 255, 0.26));
  border-top: 2px solid var(--card-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-info-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.13em;
  color: var(--card-accent, var(--gvec-cyan));
  text-transform: uppercase;
}

.gvec-fg-info-body {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.6px;
  line-height: 1.38;
  color: rgba(218, 238, 252, 0.88);
}

.gvec-fg-info-body strong {
  color: #ffffff;
}

/* Chapter 5: Sync & World Cards */
.gvec-fg-sync-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-sync-card {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 10px;
  background: rgba(6, 14, 28, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.22);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-sync-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  padding: 3px 6px;
  background: rgba(44, 246, 255, 0.14);
  border: 1px solid rgba(44, 246, 255, 0.48);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
  flex-shrink: 0;
  margin-top: 1px;
}

.gvec-fg-sync-badge.rift {
  background: rgba(255, 190, 46, 0.16);
  border-color: rgba(255, 190, 46, 0.56);
  color: #ffd978;
}

.gvec-fg-sync-text {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.6px;
  line-height: 1.36;
  color: rgba(218, 238, 252, 0.9);
}

.gvec-fg-sync-text strong {
  color: #ffffff;
  font-weight: 600;
}

/* Chapter 6: Modes & Co-op Comparison Grid */
.gvec-fg-modes-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-mode-pill {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.4px;
  padding: 1px 6px;
  background: rgba(4, 12, 24, 0.88);
  border: 1px solid var(--card-accent, var(--gvec-cyan));
  color: var(--card-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

/* Chapter 3 & 5: Asymmetric Faction Fleet Matrix & Faction Pitch Dossiers */
.gvec-fg-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
}

.gvec-fg-fleet-matrix {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gvec-fg-fleet-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  background: rgba(6, 14, 28, 0.8);
  border: 1px solid rgba(148, 200, 232, 0.18);
  border-left: 3px solid var(--fac-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-fleet-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--fac-accent, var(--gvec-cyan));
  text-transform: uppercase;
}

.gvec-fg-fleet-row-sub {
  font-size: 8px;
  font-weight: 600;
  color: rgba(190, 224, 244, 0.78);
  letter-spacing: 0.08em;
}

.gvec-fg-fleet-cells {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}

.gvec-fg-fleet-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 6px;
  background: rgba(4, 10, 22, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.16);
  clip-path: var(--gvec-chamfer-sm);
  min-width: 0;
}

.gvec-fg-fleet-cell-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.6px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #f4feff;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-fg-fleet-cell-name span {
  color: var(--fac-accent, var(--gvec-cyan));
}

.gvec-fg-fleet-cell-role {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.6px;
  color: rgba(186, 222, 244, 0.8);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-fg-fleet-cell-stats {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.4px;
  color: rgba(154, 198, 224, 0.72);
  letter-spacing: 0.04em;
}

.gvec-fg-faction-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-fg-faction-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  background: rgba(6, 14, 28, 0.84);
  border: 1px solid rgba(148, 200, 232, 0.2);
  border-left: 3px solid var(--fac-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-faction-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 6px;
}

.gvec-fg-faction-title {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.11em;
  color: var(--fac-accent, var(--gvec-cyan));
  text-transform: uppercase;
}

.gvec-fg-faction-badge {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.8px;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 1px 5px;
  background: rgba(4, 12, 24, 0.88);
  border: 1px solid var(--fac-accent, var(--gvec-cyan));
  color: #eefcff;
  clip-path: var(--gvec-chamfer-sm);
  text-transform: uppercase;
}

.gvec-fg-faction-coalition {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.8px;
  letter-spacing: 0.08em;
  color: rgba(186, 224, 244, 0.82);
  text-transform: uppercase;
}

.gvec-fg-faction-body {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10px;
  line-height: 1.32;
  color: rgba(220, 242, 255, 0.9);
}

.gvec-fg-faction-body strong {
  color: #ffffff;
}

.gvec-fg-faction-arch {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 9.4px;
  line-height: 1.28;
  color: rgba(176, 214, 238, 0.82);
}

.gvec-fg-faction-traits {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 9.2px;
  line-height: 1.26;
}

.gvec-fg-faction-pro {
  color: rgba(164, 255, 214, 0.92);
}

.gvec-fg-faction-con {
  color: rgba(255, 198, 170, 0.9);
}

.gvec-fg-faction-fleet {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 200, 232, 0.14);
}

.gvec-fg-faction-veh {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8px;
  color: #e6f9ff;
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-fg-faction-veh span {
  color: var(--fac-accent, var(--gvec-cyan));
  font-weight: 700;
}

/* Pinned Footer */
.gvec-fg-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(44, 246, 255, 0.2);
  flex-shrink: 0;
}

.gvec-fg-footer-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gvec-fg-footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gvec-fg-pips {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
}

.gvec-fg-pip {
  appearance: none;
  -webkit-appearance: none;
  width: 9px;
  height: 9px;
  padding: 0;
  transform: rotate(45deg);
  background: rgba(148, 200, 232, 0.2);
  border: 1px solid rgba(44, 246, 255, 0.36);
  cursor: pointer;
  outline: none;
  transition: background 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.gvec-fg-pip:hover {
  border-color: var(--gvec-cyan);
  background: rgba(44, 246, 255, 0.45);
}

.gvec-fg-pip.active {
  background: var(--gvec-cyan);
  border-color: #ffffff;
  box-shadow: 0 0 10px var(--gvec-cyan);
  transform: rotate(45deg) scale(1.18);
}

.gvec-fg-footer .gvec-btn {
  padding: 8px 13px;
  font-size: 10px;
}
`;

interface SingularityParticle {
  t: number;
  startX: number;
  startY: number;
  tier: 1 | 2 | 3;
}

/**
 * Interactive 6-Chapter Animated Grid Codex ("Animated Field Manual", `[H]`)
 * strictly adhering to Glow's Vector UI Design Language.
 * Features live 60fps HTML5 2D Vector Canvas dioramas while open, paused cleanly on close/dispose,
 * and completely safe as a no-op in headless Node environments without `document` or `requestAnimationFrame`.
 */
export class FieldGuideModal extends BaseModal {
  private readonly callbacks: FieldGuideModalCallbacks;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly sweepEl: HTMLElement | null = null;
  private readonly counterEl: HTMLElement | null = null;
  private readonly stageBtnEl: HTMLButtonElement | null = null;
  private readonly liveChipEl: HTMLElement | null = null;
  private readonly keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  private activeChapter: FieldGuideChapterId = 'controls';
  private showcaseForm: FieldGuideShowcaseFormId = 'cycle';
  private formAutoCycle = true;
  private formAutoElapsed = 0;
  private morphBurst = 0;

  private controlsFirstPerson = false;
  private controlsZoomLerp = 0;

  private materialFocus: FieldGuideMaterialFocus | null = null;
  private materialPulseAge = 99;

  private quantaBoostParticles: SingularityParticle[] = [];
  private quantaBoostFlash = 0;

  private worldPulseAge = 99;

  private modeSpotlight = 0;
  private modeSpotlightElapsed = 0;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private animTime = 1.4;

  constructor(container: HTMLElement | null, callbacks: FieldGuideModalCallbacks = {}) {
    super();
    this.callbacks = callbacks;

    const backdrop = this.mountModal(container, {
      ref: 'fieldGuideModal',
      ariaLabel: 'Grid Codex Interactive Field Manual',
      markup: this.buildMarkup(),
      styles: [
        [GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS],
        [FIELD_GUIDE_STYLE_ID, FIELD_GUIDE_CSS],
      ],
      bindCloseButtons: true,
      onUiInteract: callbacks.onUiInteract,
      onBeforeClose: () => this.stopAnimationLoop(),
      onClose: callbacks.onClose,
    });

    if (backdrop) {
      this.canvas = backdrop.querySelector<HTMLCanvasElement>('[data-ref="stageCanvas"]');
      this.sweepEl = backdrop.querySelector<HTMLElement>('[data-ref="stageSweep"]');
      this.counterEl = backdrop.querySelector<HTMLElement>('[data-ref="chapterCounter"]');
      this.stageBtnEl = backdrop.querySelector<HTMLButtonElement>('[data-action="stage-action"]');
      this.liveChipEl = backdrop.querySelector<HTMLElement>('[data-ref="liveChipText"]');

      this.bindEvents();
      this.syncChapterDom(false);
      this.syncFormButtonsDom();
      this.syncMaterialButtonsDom();

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this.keydownHandler = (e: KeyboardEvent) => this.handleKeyDown(e);
        window.addEventListener('keydown', this.keydownHandler);
      }
    }
  }

  getActiveChapterId(): FieldGuideChapterId {
    return this.activeChapter;
  }

  getShowcaseForm(): FieldGuideShowcaseFormId {
    return this.showcaseForm;
  }

  getMaterialFocus(): FieldGuideMaterialFocus | null {
    return this.materialFocus;
  }

  override open(): void {
    super.open();
    this.syncChapterDom(true);
    this.startAnimationLoop();
  }

  openChapter(chapterId: FieldGuideChapterId): void {
    if (!FIELD_GUIDE_CHAPTERS.some((c) => c.id === chapterId)) return;
    const changed = this.activeChapter !== chapterId;
    this.activeChapter = chapterId;
    if (!this.isOpen) {
      this.open();
    } else if (changed) {
      this.syncChapterDom(true);
      this.renderStageFrame(0);
    }
  }

  private stepChapter(delta: 1 | -1): FieldGuideChapterId {
    const idx = FIELD_GUIDE_CHAPTERS.findIndex((c) => c.id === this.activeChapter);
    const len = FIELD_GUIDE_CHAPTERS.length;
    const targetIdx = (idx + delta + len) % len;
    const target = FIELD_GUIDE_CHAPTERS[targetIdx] ?? FIELD_GUIDE_CHAPTERS[0]!;
    this.activeChapter = target.id;
    this.syncChapterDom(true);
    if (this.isOpen) this.renderStageFrame(0);
    return target.id;
  }

  nextChapter(): FieldGuideChapterId {
    return this.stepChapter(1);
  }

  prevChapter(): FieldGuideChapterId {
    return this.stepChapter(-1);
  }

  setShowcaseForm(formId: FieldGuideShowcaseFormId, manual = false): void {
    if (!FORM_ORDER.includes(formId)) return;
    this.showcaseForm = formId;
    this.morphBurst = 1.0;
    this.formAutoElapsed = 0;
    if (manual) {
      this.formAutoCycle = false;
      this.syncStageActionButton();
    }
    this.syncFormButtonsDom();
    if (this.isOpen && this.activeChapter === 'forms') {
      this.renderStageFrame(0);
    }
  }

  triggerMaterialPulse(focus: FieldGuideMaterialFocus | null = null): void {
    this.materialFocus = focus;
    this.materialPulseAge = 0;
    this.syncMaterialButtonsDom();
    if (this.isOpen && this.activeChapter === 'materials') {
      this.renderStageFrame(0);
    }
  }

  /**
   * Triggers the replay onboarding callback cleanly (used by the footer button and programmatic hooks).
   */
  triggerReplayOnboarding(): void {
    this.callbacks.onUiInteract?.();
    this.callbacks.onReplayOnboarding?.();
  }

  override dispose(): void {
    this.stopAnimationLoop();
    if (
      this.keydownHandler &&
      typeof window !== 'undefined' &&
      typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('keydown', this.keydownHandler);
    }
    super.dispose();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.callbacks.onUiInteract?.();
      this.nextChapter();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.callbacks.onUiInteract?.();
      this.prevChapter();
      return;
    }
    if (this.activeChapter === 'forms') {
      const formByDigit: Record<string, FieldGuideShowcaseFormId> = {
        '1': 'cycle',
        '2': 'prism',
        '3': 'delta',
        '4': 'siege',
      };
      const picked = formByDigit[e.key];
      if (picked) {
        this.callbacks.onUiInteract?.();
        this.setShowcaseForm(picked, true);
      }
    }
  }

  private startAnimationLoop(): void {
    if (!this.isOpen || !this.canvas) return;
    if (typeof requestAnimationFrame !== 'function') return;
    if (this.rafId !== null) return;

    this.lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.renderStageFrame(0);

    const tick = (nowMs: number) => {
      if (!this.isOpen) {
        this.rafId = null;
        return;
      }
      const rawDt = (nowMs - this.lastFrameMs) / 1000;
      this.lastFrameMs = nowMs;
      const dt = Math.min(0.05, Math.max(0, Number.isFinite(rawDt) ? rawDt : 0.016));
      this.renderStageFrame(dt);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private stopAnimationLoop(): void {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;
    }
  }

  private handleStageAction(): void {
    this.callbacks.onUiInteract?.();
    switch (this.activeChapter) {
      case 'controls':
        this.controlsFirstPerson = !this.controlsFirstPerson;
        break;
      case 'materials':
        this.triggerMaterialPulse(this.materialFocus);
        break;
      case 'forms':
        this.formAutoCycle = !this.formAutoCycle;
        this.formAutoElapsed = 0;
        this.syncStageActionButton();
        break;
      case 'quanta':
        this.injectSingularityBurst();
        break;
      case 'world':
        this.worldPulseAge = 0;
        break;
      case 'modes':
        this.modeSpotlight = (this.modeSpotlight + 1) % 4;
        this.modeSpotlightElapsed = 0;
        break;
    }
    this.renderStageFrame(0);
  }

  private handleCanvasClick(ev: MouseEvent): void {
    this.callbacks.onUiInteract?.();
    const canvas = this.canvas;
    let relX = 0.5;
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0) {
        relX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      }
    }

    switch (this.activeChapter) {
      case 'controls':
        this.controlsFirstPerson = !this.controlsFirstPerson;
        break;
      case 'materials': {
        const focus: FieldGuideMaterialFocus =
          relX < 0.333 ? 'obsidian' : relX < 0.666 ? 'mirror' : 'elastic';
        this.triggerMaterialPulse(focus);
        break;
      }
      case 'forms': {
        const idx = FORM_ORDER.indexOf(this.showcaseForm);
        const nextForm = FORM_ORDER[(idx + 1) % FORM_ORDER.length] ?? 'cycle';
        this.setShowcaseForm(nextForm, false);
        break;
      }
      case 'quanta':
        this.injectSingularityBurst();
        break;
      case 'world':
        this.worldPulseAge = 0;
        break;
      case 'modes':
        this.modeSpotlight = (this.modeSpotlight + 1) % 4;
        this.modeSpotlightElapsed = 0;
        break;
    }
    this.renderStageFrame(0);
  }

  private injectSingularityBurst(): void {
    this.quantaBoostFlash = 1.0;
    for (let i = 0; i < 4; i++) {
      this.quantaBoostParticles.push({
        t: -i * 0.08,
        startX: 28 + (i % 2) * 32,
        startY: 32 + i * 44,
        tier: i === 0 ? 3 : i === 1 ? 2 : 1,
      });
    }
    if (this.quantaBoostParticles.length > 16) {
      this.quantaBoostParticles.splice(0, this.quantaBoostParticles.length - 16);
    }
  }

  private syncChapterDom(animate: boolean): void {
    const root = this.backdrop;
    if (!root) return;

    const meta =
      FIELD_GUIDE_CHAPTERS.find((c) => c.id === this.activeChapter) ?? FIELD_GUIDE_CHAPTERS[0]!;

    if (this.counterEl) {
      this.counterEl.innerHTML = `${meta.number} <span>/ 0${FIELD_GUIDE_CHAPTERS.length}</span>`;
    }
    if (this.liveChipEl) {
      this.liveChipEl.textContent = `LIVE SIM · ${meta.shortTitle}`;
    }
    this.syncStageActionButton();

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-chapter"]').forEach((btn) => {
      const active = btn.dataset['chapter'] === this.activeChapter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-pip"]').forEach((pip) => {
      const active = pip.dataset['chapter'] === this.activeChapter;
      pip.classList.toggle('active', active);
    });

    root.querySelectorAll<HTMLElement>('[data-chapter-deck]').forEach((deck) => {
      const active = deck.dataset['chapterDeck'] === this.activeChapter;
      deck.classList.toggle('hidden', !active);
      deck.dataset['active'] = active ? 'true' : 'false';
      if (active && animate) {
        deck.classList.remove('entering');
        // Reflow restart for crisp CSS entrance glow in browser environments
        void deck.offsetWidth;
        deck.classList.add('entering');
      }
    });

    if (animate && this.sweepEl) {
      this.sweepEl.classList.remove('sweeping');
      void this.sweepEl.offsetWidth;
      this.sweepEl.classList.add('sweeping');
    }
  }

  private syncStageActionButton(): void {
    if (!this.stageBtnEl) return;
    const meta =
      FIELD_GUIDE_CHAPTERS.find((c) => c.id === this.activeChapter) ?? FIELD_GUIDE_CHAPTERS[0]!;
    if (this.activeChapter === 'forms') {
      this.stageBtnEl.textContent = this.formAutoCycle ? 'AUTO-CYCLE: ON' : 'AUTO-CYCLE: OFF';
    } else {
      this.stageBtnEl.textContent = meta.actionLabel;
    }
  }

  private syncSelectableButtons(
    action: string,
    dataKey: string,
    activeValue: string | null,
    includeAriaPressed: boolean,
  ): void {
    const root = this.backdrop;
    if (!root) return;
    root.querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`).forEach((btn) => {
      const active = btn.dataset[dataKey] === activeValue;
      btn.classList.toggle('active', active);
      if (includeAriaPressed) {
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    });
  }

  private syncFormButtonsDom(): void {
    this.syncSelectableButtons('select-form', 'form', this.showcaseForm, true);
  }

  private syncMaterialButtonsDom(): void {
    this.syncSelectableButtons('select-material', 'material', this.materialFocus, false);
  }

  private buildMarkup(): string {
    const navTabsHtml = FIELD_GUIDE_CHAPTERS.map((ch) => {
      const isFirst = ch.id === this.activeChapter;
      return /* html */ `
        <button
          type="button"
          class="gvec-fg-tab${isFirst ? ' active' : ''}"
          style="--tab-accent:${ch.accent};"
          data-action="select-chapter"
          data-chapter="${ch.id}"
          role="tab"
          aria-selected="${isFirst ? 'true' : 'false'}"
        >
          <span class="gvec-fg-tab-num">${ch.number}</span>
          <span class="gvec-fg-tab-meta">
            <span class="gvec-fg-tab-title">${ch.shortTitle}</span>
            <span class="gvec-fg-tab-tag">${this.getChapterRailTag(ch.id)}</span>
          </span>
        </button>
      `;
    }).join('');

    const pipsHtml = FIELD_GUIDE_CHAPTERS.map((ch) => {
      const isFirst = ch.id === this.activeChapter;
      return `<button type="button" class="gvec-fg-pip${isFirst ? ' active' : ''}" data-action="select-pip" data-chapter="${ch.id}" title="${ch.label}" aria-label="${ch.label}"></button>`;
    }).join('');

    return /* html */ `
      <div class="gvec-panel gvec-fg-panel">
        <div class="gvec-fg-header">
          <div class="gvec-fg-title-group">
            <div class="gvec-fg-title-row">
              <div class="gvec-fg-title">GRID CODEX</div>
              <span class="gvec-badge">INTERACTIVE FIELD MANUAL</span>
              <span class="gvec-badge">[H]</span>
            </div>
            <div class="gvec-fg-sub">6-CHAPTER LIVE VECTOR DIORAMA MANUAL · DRIVE · MATERIALS · MORPHS · QUANTA · WORLD · CO-OP</div>
          </div>
          <div class="gvec-fg-header-right">
            <div class="gvec-fg-counter" data-ref="chapterCounter">01 <span>/ 06</span></div>
            <button type="button" class="gvec-icon-btn" data-action="close">H / ESC &#10005;</button>
          </div>
        </div>

        <div class="gvec-fg-workspace">
          <aside class="gvec-fg-rail" aria-label="Codex Chapters">
            <div class="gvec-fg-rail-label">CODEX CHAPTERS</div>
            <div class="gvec-fg-nav-list" role="tablist">
              ${navTabsHtml}
            </div>
            <div class="gvec-fg-rail-tip">
              <strong>&larr; / &rarr;</strong> FLIP CHAPTERS<br/>
              <strong>CLICK STAGE</strong> TO INTERACT
            </div>
          </aside>

          <section class="gvec-fg-stage">
            <div class="gvec-fg-canvas-frame">
              <canvas class="gvec-fg-canvas" data-ref="stageCanvas" width="760" height="210" aria-label="Live animated chapter vector simulation"></canvas>
              <div class="gvec-fg-stage-sweep" data-ref="stageSweep" aria-hidden="true"></div>
              <div class="gvec-fg-canvas-hud">
                <div class="gvec-fg-live-chip">
                  <span class="gvec-fg-live-dot"></span>
                  <span data-ref="liveChipText">LIVE SIM · DRIVE &amp; LOOK</span>
                </div>
                <button type="button" class="gvec-icon-btn gvec-fg-stage-btn" data-action="stage-action">TOGGLE 1P &#8596; 3P</button>
              </div>
            </div>

            <div class="gvec-scroll gvec-fg-deck-wrap">
              ${this.buildControlsDeck()}
              ${this.buildMaterialsDeck()}
              ${this.buildFormsDeck()}
              ${this.buildQuantaDeck()}
              ${this.buildWorldDeck()}
              ${this.buildModesDeck()}
            </div>
          </section>
        </div>

        <div class="gvec-fg-footer">
          <div class="gvec-fg-footer-nav">
            <button type="button" class="gvec-btn gvec-btn-ghost" data-action="prev-chapter">&larr; PREV</button>
            <div class="gvec-fg-pips" aria-label="Chapter progress">${pipsHtml}</div>
            <button type="button" class="gvec-btn gvec-btn-ghost" data-action="next-chapter">NEXT &rarr;</button>
          </div>
          <div class="gvec-fg-footer-actions">
            <button type="button" class="gvec-btn gvec-btn-ghost" data-action="replay-onboarding">Replay Onboarding Hints</button>
            <button type="button" class="gvec-btn" data-action="close" style="min-width:152px;">Close [H / ESC]</button>
          </div>
        </div>
      </div>
    `;
  }

  private getChapterRailTag(id: FieldGuideChapterId): string {
    switch (id) {
      case 'controls':
        return 'Steer · Orbit · Zoom';
      case 'materials':
        return 'Obsidian · Chrome · Elastic';
      case 'forms':
        return 'Cycle · Prism · Delta · Siege';
      case 'quanta':
        return 'Crystals · Load ×M · Mods';
      case 'world':
        return 'Sync [E] · Abyss Rifts';
      case 'modes':
        return 'Normal · Rogue · Co-op';
    }
  }

  private buildControlsDeck(): string {
    return /* html */ `
      <div class="gvec-fg-chapter-deck" data-chapter-deck="controls" data-active="true">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">01 · DRIVE, STEER &amp; CAMERA ORBIT</div>
          <div class="gvec-fg-deck-sub">HOLD RMB TO STEER · HOLD MMB TO FREE-LOOK · SCROLL 1P&#8596;3P</div>
        </div>
        <div class="gvec-fg-key-clusters">
          <div class="gvec-fg-cluster">
            <div class="gvec-fg-cluster-title">DRIVE &amp; CAMERA</div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">WASD</span><span class="gvec-fg-key-label">Drive / Steer / Strafe</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">R</span><span class="gvec-fg-key-label">Auto-Run (Cruise Toggle)</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">RMB</span><span class="gvec-fg-key-label">Mouse Steer (+Fly Pitch)</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">MMB</span><span class="gvec-fg-key-label">Free Mouse Look Orbit</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SHIFT</span><span class="gvec-fg-key-label">Overdrive Boost (or Click Dock)</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SCROLL</span><span class="gvec-fg-key-label">Camera Zoom 1P&#8596;3P</span></div>
          </div>

          <div class="gvec-fg-cluster">
            <div class="gvec-fg-cluster-title">COMBAT &amp; MORPH</div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">LMB</span><span class="gvec-fg-key-label">Fire Active Weapon</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">Q</span><span class="gvec-fg-key-label">Vehicle Signature Ability</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">1–4</span><span class="gvec-fg-key-label">Morph Active Form</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SPACE/C</span><span class="gvec-fg-key-label">Ascend / Descend</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">TAB / SHIFT+TAB</span><span class="gvec-fg-key-label">Lock / Clear Target</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">Z/X/V·G·B</span><span class="gvec-fg-key-label">Overclock / Repair / Mods</span></div>
          </div>

          <div class="gvec-fg-cluster">
            <div class="gvec-fg-cluster-title">WORLD &amp; SYSTEM</div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">E</span><span class="gvec-fg-key-label">Direct Sync / Overcharge</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">J / M</span><span class="gvec-fg-key-label">Signals / World Map</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">P</span><span class="gvec-fg-key-label">GameHub Multiplayer</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">I / K</span><span class="gvec-fg-key-label">3D Hangar / Saves</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">H / ESC</span><span class="gvec-fg-key-label">Field Manual / Menu</span></div>
            <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">F11 / U</span><span class="gvec-fg-key-label">Safe Respawn / Mute</span></div>
          </div>
        </div>
        <div class="gvec-fg-touch-note">
          <span class="gvec-fg-touch-pill">TABLET / TOUCH</span>
          <span>Dual-thumb Virtual Joystick, right-screen Camera Drag, and quick-tap Morph &amp; Fire pads activate automatically on touchscreens.</span>
        </div>
      </div>
    `;
  }

  private buildMaterialsDeck(): string {
    return /* html */ `
      <div class="gvec-fg-chapter-deck hidden" data-chapter-deck="materials" data-active="false">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">02 · THREE PHYSICAL MATERIAL RULES</div>
          <div class="gvec-fg-deck-sub">CLICK ANY CARD OR CANVAS PANEL TO FIRE LIVE PHYSICS PULSE</div>
        </div>
        <div class="gvec-fg-mat-grid">
          <button
            type="button"
            class="gvec-fg-mat-card"
            data-action="select-material"
            data-material="obsidian"
            style="--mat-accent:#2cf6ff;--mat-border:rgba(44,246,255,0.48);--mat-glow:rgba(44,246,255,0.12);"
          >
            <div class="gvec-fg-mat-head">
              <div class="gvec-fg-swatch" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="rgba(6,16,30,0.95)" stroke="#2cf6ff" stroke-width="1.7"/>
                  <polyline points="3,7 12,12 21,7" stroke="#ff9f2e" stroke-width="1.3"/>
                  <line x1="12" y1="12" x2="12" y2="22" stroke="#2cf6ff" stroke-width="1.3"/>
                </svg>
              </div>
              <div>
                <div class="gvec-fg-card-title">OBSIDIAN</div>
                <span class="gvec-fg-card-tag">#2CF6FF EDGE · FRACTURE</span>
              </div>
            </div>
            <div class="gvec-fg-card-desc">Destructible architecture. Hits carve glowing amber shear cracks and trigger multi-pillar collapse cascades.</div>
            <div class="gvec-fg-card-cta">&rsaquo; PULSE FRACTURE</div>
          </button>

          <button
            type="button"
            class="gvec-fg-mat-card"
            data-action="select-material"
            data-material="mirror"
            style="--mat-accent:#e8f7ff;--mat-border:rgba(232,247,255,0.52);--mat-glow:rgba(232,247,255,0.12);"
          >
            <div class="gvec-fg-mat-head">
              <div class="gvec-fg-swatch" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <polygon points="5,4 19,4 15,20 3,20" fill="rgba(232,247,255,0.16)" stroke="#e8f7ff" stroke-width="1.5"/>
                  <polyline points="4,15 11,10 20,16" stroke="#2cf6ff" stroke-width="1.6"/>
                  <circle cx="11" cy="10" r="2.2" fill="#ffffff"/>
                </svg>
              </div>
              <div>
                <div class="gvec-fg-card-title">CHROME MIRROR</div>
                <span class="gvec-fg-card-tag">#E8F7FF SHEEN · +25% &amp; AOE</span>
              </div>
            </div>
            <div class="gvec-fg-card-desc">Optical reflector. Bounces bolts &amp; beams (+25% bank-shot) and triggers Mirror Resonance AoE zapping nearby targets.</div>
            <div class="gvec-fg-card-cta">&rsaquo; PULSE RESONANCE</div>
          </button>

          <button
            type="button"
            class="gvec-fg-mat-card"
            data-action="select-material"
            data-material="elastic"
            style="--mat-accent:#24ff9e;--mat-border:rgba(36,255,158,0.52);--mat-glow:rgba(36,255,158,0.12);"
          >
            <div class="gvec-fg-mat-head">
              <div class="gvec-fg-swatch" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <polygon points="12,2 20,6.5 20,17.5 12,22 4,17.5 4,6.5" fill="rgba(36,255,158,0.14)" stroke="#24ff9e" stroke-width="1.7"/>
                  <polygon points="12,6.5 16.5,9.2 16.5,14.8 12,17.5 7.5,14.8 7.5,9.2" fill="none" stroke="#24ff9e" stroke-width="1.2"/>
                  <circle cx="12" cy="12" r="2" fill="#24ff9e"/>
                </svg>
              </div>
              <div>
                <div class="gvec-fg-card-title">EMERALD ELASTIC</div>
                <span class="gvec-fg-card-tag">#24FF9E HEX · 100+ m/s</span>
              </div>
            </div>
            <div class="gvec-fg-card-desc">Kinetic repulse membrane. Caves in on slam and snaps back to fling you past 100+ m/s overspeed at zero Energy cost.</div>
            <div class="gvec-fg-card-cta">&rsaquo; PULSE SLINGSHOT</div>
          </button>
        </div>
      </div>
    `;
  }

  private mapCodexFactions(
    render: (card: FactionPitchCard, displayNameUpper: string) => string,
  ): string {
    return CODEX_FACTION_ORDER.map((fid) =>
      render(FACTION_PITCH_CARDS[fid], FACTION_DEFINITIONS[fid].displayName.toUpperCase()),
    ).join('');
  }

  private buildFormsDeck(): string {
    const fleetRowsHtml = this.mapCodexFactions((card, displayNameUpper) => {
      const cellsHtml = card.vehicles
        .map(
          (v) => `
            <div class="gvec-fg-fleet-cell" data-faction-vehicle="${v.vehicleId}" title="${v.displayName} — ${v.tagline}">
              <div class="gvec-fg-fleet-cell-name"><span>[${v.slot}]</span> ${v.displayName}</div>
              <div class="gvec-fg-fleet-cell-role">${v.roleTag} &middot; ${v.weaponLabel}</div>
              <div class="gvec-fg-fleet-cell-stats">SPD ${v.statBars.speed}/5 &middot; PWR ${v.statBars.firepower}/5 &middot; DEF ${v.statBars.defense}/5</div>
            </div>`,
        )
        .join('');
      return /* html */ `
        <div class="gvec-fg-fleet-row" data-fleet-faction="${card.factionId}" style="--fac-accent:${card.primaryHex};">
          <div class="gvec-fg-fleet-row-head">
            <span>${card.glyph} ${displayNameUpper} &middot; ${card.doctrineTitle}</span>
            <span class="gvec-fg-fleet-row-sub">${card.coalitionName}</span>
          </div>
          <div class="gvec-fg-fleet-cells">${cellsHtml}</div>
        </div>
      `;
    });

    return /* html */ `
      <div class="gvec-fg-chapter-deck hidden" data-chapter-deck="forms" data-active="false">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">03 · FOUR MORPHING FORMS (KEYS 1–4)</div>
          <div class="gvec-fg-deck-sub">SELECT A CHASSIS TO TRIGGER OCTAHEDRAL MORPH &amp; LIVE WEAPON DEMO</div>
        </div>
        <div class="gvec-fg-forms-grid">
          <button type="button" class="gvec-fg-form-btn active" data-action="select-form" data-form="cycle" style="--form-accent:#2cf6ff;" aria-pressed="true">
            <span class="gvec-fg-slot-badge">[1]</span>
            <div class="gvec-fg-form-meta">
              <div class="gvec-fg-form-name"><span>VECTOR CYCLE</span><span class="gvec-fg-form-role">GROUND CARVE</span></div>
              <div class="gvec-fg-form-desc">High-traction ramp &amp; highway carver armed with rapid Energy Bolt bursts.</div>
            </div>
          </button>

          <button type="button" class="gvec-fg-form-btn" data-action="select-form" data-form="prism" style="--form-accent:#24ff9e;" aria-pressed="false">
            <span class="gvec-fg-slot-badge">[2]</span>
            <div class="gvec-fg-form-meta">
              <div class="gvec-fg-form-name"><span>HOVER-PRISM</span><span class="gvec-fg-form-role">6-DOF HOVER</span></div>
              <div class="gvec-fg-form-desc">Precision 6-DOF hover (SPACE/C) + continuous Mirror-Bouncing Beam Cutter.</div>
            </div>
          </button>

          <button type="button" class="gvec-fg-form-btn" data-action="select-form" data-form="delta" style="--form-accent:#ffbe2e;" aria-pressed="false">
            <span class="gvec-fg-slot-badge">[3]</span>
            <div class="gvec-fg-form-meta">
              <div class="gvec-fg-form-name"><span>DELTA WING</span><span class="gvec-fg-form-role">3D FLIGHT</span></div>
              <div class="gvec-fg-form-desc">High-altitude interceptor (42–92 m/s) + 5-Lock Delta Salvo homing missiles.</div>
            </div>
          </button>

          <button type="button" class="gvec-fg-form-btn" data-action="select-form" data-form="siege" style="--form-accent:#ff3ea5;" aria-pressed="false">
            <span class="gvec-fg-slot-badge">[4]</span>
            <div class="gvec-fg-form-meta">
              <div class="gvec-fg-form-name"><span>SIEGE TANK</span><span class="gvec-fg-form-role">50% ARMOR</span></div>
              <div class="gvec-fg-form-desc">Low-hover armored slewing tank unleashing a 24m Seismic Shockwave cannon.</div>
            </div>
          </button>
        </div>

        <div class="gvec-fg-section-head">
          <div class="gvec-fg-deck-title">FACTION FLEET MATRIX · 16 UNIQUE ASYMMETRIC CHASSIS</div>
          <div class="gvec-fg-deck-sub">YOUR ALLEGIANCE TRANSFORMS SLOTS [1]–[4] INTO A DEDICATED FACTION ROSTER</div>
        </div>
        <div class="gvec-fg-fleet-matrix" data-ref="codexFactionFleetMatrix">
          ${fleetRowsHtml}
        </div>
      </div>
    `;
  }

  private buildQuantaDeck(): string {
    return /* html */ `
      <div class="gvec-fg-chapter-deck hidden" data-chapter-deck="quanta" data-active="false">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">04 · QUANTA REACTOR, SUBROUTINES &amp; OVERCLOCKS</div>
          <div class="gvec-fg-deck-sub">HARVEST CRYSTALS TO SUSTAIN LIVE LOAD &times;M · PRESS [B] ANYTIME</div>
        </div>
        <div class="gvec-fg-tier-strip">
          <div class="gvec-fg-tier-chip" style="--tier-accent:#2cf6ff;">
            <span class="gvec-fg-tier-name">TIER 1 · CYAN SHARD</span>
            <span class="gvec-fg-tier-val">+10 Q</span>
          </div>
          <div class="gvec-fg-tier-chip" style="--tier-accent:#ffbe2e;">
            <span class="gvec-fg-tier-name">TIER 2 · GOLD PRISM</span>
            <span class="gvec-fg-tier-val">+30 Q</span>
          </div>
          <div class="gvec-fg-tier-chip" style="--tier-accent:#ff3ea5;">
            <span class="gvec-fg-tier-name">TIER 3 · SINGULARITY</span>
            <span class="gvec-fg-tier-val">+75 Q</span>
          </div>
        </div>
        <div class="gvec-fg-two-col">
          <div class="gvec-fg-info-card" style="--card-accent:#2cf6ff;--card-border:rgba(44,246,255,0.3);">
            <div class="gvec-fg-info-head"><span>CORE SUBROUTINES</span><span>[V] DOCK · [B] ALL</span></div>
            <div class="gvec-fg-info-body">Click the on-screen <strong>Boost Dock</strong> (or press <strong>[V]</strong>) for 1-click Core Boost, or open <strong>[B]</strong> to tune Tiers 0–3. Higher tiers raise live reactor <strong>LOAD &times;M</strong> draw.</div>
          </div>
          <div class="gvec-fg-info-card" style="--card-accent:#ff3a5c;--card-border:rgba(255,58,92,0.35);">
            <div class="gvec-fg-info-head"><span>OVERCLOCKS &amp; STANDBY</span><span>[Z]/[X] DOCK</span></div>
            <div class="gvec-fg-info-body">Click form <strong>Overclock</strong> pills on the Boost Dock (optional <strong>[Z]/[X]</strong>) for vivid boosts. Draining to <strong>0 Q</strong> trips a <strong>Standby Brown-Out</strong> until crystals refill the core.</div>
          </div>
        </div>
      </div>
    `;
  }

  private buildWorldDeck(): string {
    const factionCardsHtml = this.mapCodexFactions((card, displayNameUpper) => {
      const ally = FACTION_IDENTITIES[card.allyFactionId];
      const fleetHtml = card.vehicles
        .map(
          (v) =>
            `<div class="gvec-fg-faction-veh" title="${v.displayName} — ${v.roleTag}"><span>[${v.slot}]</span> ${v.displayName}</div>`,
        )
        .join('');
      const traitsHtml = [
        ...card.strengths.map((s) => `<div class="gvec-fg-faction-pro">+ ${s}</div>`),
        ...card.weaknesses.map((w) => `<div class="gvec-fg-faction-con">&minus; ${w}</div>`),
      ].join('');

      return /* html */ `
        <div class="gvec-fg-faction-card" data-codex-faction="${card.factionId}" style="--fac-accent:${card.primaryHex};">
          <div class="gvec-fg-faction-head">
            <span class="gvec-fg-faction-title">${card.glyph} ${displayNameUpper}</span>
            <span class="gvec-fg-faction-badge">${card.doctrineTitle}</span>
          </div>
          <div class="gvec-fg-faction-coalition">${card.coalitionName} &middot; ALLY: ${ally.glyph} ${ally.name} (${ally.quadrant})</div>
          <div class="gvec-fg-faction-body"><strong>${card.pitchSummary}</strong> ${card.combatStyleBlurb}</div>
          <div class="gvec-fg-faction-arch"><strong>Architecture:</strong> ${card.architectureBlurb}</div>
          <div class="gvec-fg-faction-traits">${traitsHtml}</div>
          <div class="gvec-fg-faction-fleet">${fleetHtml}</div>
        </div>
      `;
    });

    return /* html */ `
      <div class="gvec-fg-chapter-deck hidden" data-chapter-deck="world" data-active="false">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">05 · LIVING WORLD, [E] DIRECT SYNC &amp; ABYSS RIFTS</div>
          <div class="gvec-fg-deck-sub">INTERACT DIRECTLY WITH FACTIONS &amp; RIDE DEFORMING ABYSS TRAMPOLINES</div>
        </div>
        <div class="gvec-fg-sync-grid">
          <div class="gvec-fg-sync-card">
            <span class="gvec-fg-sync-badge">[E]</span>
            <div class="gvec-fg-sync-text">Near <strong>Builders</strong> = <strong>Overcharge 3&times;</strong> orthogonal Data Stream accelerates Grand Plan scaffolds &amp; boosts peaceful standing.</div>
          </div>
          <div class="gvec-fg-sync-card">
            <span class="gvec-fg-sync-badge">[E]</span>
            <div class="gvec-fg-sync-text">Near <strong>Friendly Actors</strong> = <strong>Handshake Ping</strong> reveals nearby Relic Shrines &amp; Vaults on the <strong>[M]</strong> World Map.</div>
          </div>
          <div class="gvec-fg-sync-card">
            <span class="gvec-fg-sync-badge">[E]</span>
            <div class="gvec-fg-sync-text">At <strong>Relay Gates</strong> = Sky-beacon recharges Energy/Integrity &amp; unlocks <strong>Faction Signals [J]</strong>.</div>
          </div>
          <div class="gvec-fg-sync-card">
            <span class="gvec-fg-sync-badge rift">RIFT</span>
            <div class="gvec-fg-sync-text"><strong>Rifts</strong> = Rising updraft plumes warn ahead; deforming <strong>Abyss Trampoline</strong> catches &amp; Plasma-Jets you skyward!</div>
          </div>
        </div>

        <div class="gvec-fg-section-head">
          <div class="gvec-fg-deck-title">FOUR GRID FACTIONS · 2V2 COALITION DOCTRINES</div>
          <div class="gvec-fg-deck-sub">HARMONIC PACT (WVR + ARV) VS IRON CONCORD (ARC + REC)</div>
        </div>
        <div class="gvec-fg-faction-grid" data-ref="codexFactionPitchCards">
          ${factionCardsHtml}
        </div>
      </div>
    `;
  }

  private buildModesDeck(): string {
    return /* html */ `
      <div class="gvec-fg-chapter-deck hidden" data-chapter-deck="modes" data-active="false">
        <div class="gvec-fg-deck-head">
          <div class="gvec-fg-deck-title">06 · GAME MODES &amp; GAMEHUB MULTIPLAYER [P]</div>
          <div class="gvec-fg-deck-sub">CHOOSE YOUR RISK CURVE OR LINK UP WITH PILOTS &amp; [AI] WINGMEN</div>
        </div>
        <div class="gvec-fg-modes-grid">
          <div class="gvec-fg-info-card" style="--card-accent:#2cf6ff;--card-border:rgba(44,246,255,0.32);">
            <div class="gvec-fg-info-head"><span>NORMAL</span><span class="gvec-fg-mode-pill">4.5s REASSEMBLY</span></div>
            <div class="gvec-fg-info-body">Earned morph unlocks, live Quanta reactor economy, and <strong>4.5s Base Reassembly</strong> at your nearest Relay Anchor on hull loss.</div>
          </div>
          <div class="gvec-fg-info-card" style="--card-accent:#24ff9e;--card-border:rgba(36,255,158,0.34);">
            <div class="gvec-fg-info-head"><span>SANDBOX</span><span class="gvec-fg-mode-pill">0 Q/s FREE PLAY</span></div>
            <div class="gvec-fg-info-body">All 4 Morph Forms unlocked immediately with <strong>0 Q/s Free Play</strong> reactor drain — ideal for stunts, mirrors, and architecture experiments.</div>
          </div>
          <div class="gvec-fg-info-card" style="--card-accent:#ff3a5c;--card-border:rgba(255,58,92,0.36);">
            <div class="gvec-fg-info-head"><span>ROGUE</span><span class="gvec-fg-mode-pill">IRONMAN</span></div>
            <div class="gvec-fg-info-body">High-stakes <strong>Ironman Delete-on-Load</strong> run. No safe recompile anchor — master material physics and reactor discipline to survive.</div>
          </div>
          <div class="gvec-fg-info-card" style="--card-accent:#ffbe2e;--card-border:rgba(255,190,46,0.36);">
            <div class="gvec-fg-info-head"><span>GAMEHUB CO-OP [P]</span><span class="gvec-fg-mode-pill">[AI] WINGMEN</span></div>
            <div class="gvec-fg-info-body">Live <strong>Light-Run</strong> 9-CP circuits, <strong>Faction War</strong> tug-of-war, <strong>Golden Prism Crown</strong> hunts, and orbiting <strong>[AI] Wingmen</strong> escorts.</div>
          </div>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    this.bindAction('replay-onboarding', () => this.triggerReplayOnboarding());
    this.bindAction('prev-chapter', () => this.prevChapter(), this.callbacks.onUiInteract);
    this.bindAction('next-chapter', () => this.nextChapter(), this.callbacks.onUiInteract);
    this.bindAction('stage-action', () => this.handleStageAction());

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-chapter"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = btn.dataset['chapter'] as FieldGuideChapterId | undefined;
        if (!ch) return;
        this.callbacks.onUiInteract?.();
        this.openChapter(ch);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-pip"]').forEach((pip) => {
      pip.addEventListener('click', () => {
        const ch = pip.dataset['chapter'] as FieldGuideChapterId | undefined;
        if (!ch) return;
        this.callbacks.onUiInteract?.();
        this.openChapter(ch);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-form"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const form = btn.dataset['form'] as FieldGuideShowcaseFormId | undefined;
        if (!form) return;
        this.callbacks.onUiInteract?.();
        this.setShowcaseForm(form, true);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="select-material"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mat = btn.dataset['material'] as FieldGuideMaterialFocus | undefined;
        if (!mat) return;
        this.callbacks.onUiInteract?.();
        this.triggerMaterialPulse(mat);
      });
    });

    if (this.canvas && typeof this.canvas.addEventListener === 'function') {
      this.canvas.addEventListener('click', (ev) => this.handleCanvasClick(ev));
    }
  }

  // =========================================================================
  // LIVE 60FPS HTML5 2D VECTOR CANVAS DIORAMA ENGINE
  // =========================================================================

  private renderStageFrame(dt: number): void {
    const canvas = this.canvas;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    this.animTime += dt;

    // Advance interactive simulation timers
    const zoomTarget = this.controlsFirstPerson ? 1 : 0;
    this.controlsZoomLerp += (zoomTarget - this.controlsZoomLerp) * Math.min(1, dt * 7);

    if (this.materialPulseAge < 10) {
      this.materialPulseAge += dt;
    }
    if (this.worldPulseAge < 10) {
      this.worldPulseAge += dt;
    }

    if (this.morphBurst > 0) {
      this.morphBurst = Math.max(0, this.morphBurst - dt * 1.85);
    }

    if (this.activeChapter === 'forms' && this.formAutoCycle) {
      this.formAutoElapsed += dt;
      if (this.formAutoElapsed >= FORM_AUTO_CYCLE_SEC) {
        this.formAutoElapsed = 0;
        const idx = FORM_ORDER.indexOf(this.showcaseForm);
        const nextForm = FORM_ORDER[(idx + 1) % FORM_ORDER.length] ?? 'cycle';
        this.showcaseForm = nextForm;
        this.morphBurst = 1.0;
        this.syncFormButtonsDom();
      }
    }

    if (this.quantaBoostFlash > 0) {
      this.quantaBoostFlash = Math.max(0, this.quantaBoostFlash - dt * 1.9);
    }
    for (let i = this.quantaBoostParticles.length - 1; i >= 0; i--) {
      const p = this.quantaBoostParticles[i];
      if (!p) continue;
      p.t += dt * 1.35;
      if (p.t > 1.05) {
        this.quantaBoostParticles.splice(i, 1);
      }
    }

    if (this.activeChapter === 'modes') {
      this.modeSpotlightElapsed += dt;
      if (this.modeSpotlightElapsed >= 4.2) {
        this.modeSpotlightElapsed = 0;
        this.modeSpotlight = (this.modeSpotlight + 1) % 4;
      }
    }

    // Crisp HiDPI backing store sizing
    const rect =
      typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    const cssW = Math.max(460, Math.round(rect && rect.width > 40 ? rect.width : 760));
    const cssH = Math.max(180, Math.round(rect && rect.height > 40 ? rect.height : 210));
    const dpr =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? Math.min(2, Math.max(1, window.devicePixelRatio))
        : 1;

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.drawTronStageBg(ctx, cssW, cssH, this.animTime);

    switch (this.activeChapter) {
      case 'controls':
        this.drawControlsDiorama(ctx, cssW, cssH, this.animTime);
        break;
      case 'materials':
        this.drawMaterialsDiorama(ctx, cssW, cssH, this.animTime);
        break;
      case 'forms':
        this.drawFormsDiorama(ctx, cssW, cssH, this.animTime);
        break;
      case 'quanta':
        this.drawQuantaDiorama(ctx, cssW, cssH, this.animTime);
        break;
      case 'world':
        this.drawWorldDiorama(ctx, cssW, cssH, this.animTime);
        break;
      case 'modes':
        this.drawModesDiorama(ctx, cssW, cssH, this.animTime);
        break;
    }

    ctx.restore();
  }

  private drawTronStageBg(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#02060f');
    grad.addColorStop(0.55, '#051022');
    grad.addColorStop(1, '#030916');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle holo dot/grid lattice
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.05)';
    ctx.lineWidth = 1;
    const step = 32;
    ctx.beginPath();
    for (let x = (t * 6) % step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 24; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Corner vector reticles
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.35)';
    ctx.lineWidth = 1.2;
    const b = 10;
    ctx.beginPath();
    ctx.moveTo(6, 6 + b);
    ctx.lineTo(6, 6);
    ctx.lineTo(6 + b, 6);
    ctx.moveTo(w - 6 - b, 6);
    ctx.lineTo(w - 6, 6);
    ctx.lineTo(w - 6, 6 + b);
    ctx.moveTo(6, h - 6 - b);
    ctx.lineTo(6, h - 6);
    ctx.lineTo(6 + b, h - 6);
    ctx.moveTo(w - 6 - b, h - 6);
    ctx.lineTo(w - 6, h - 6);
    ctx.lineTo(w - 6, h - 6 - b);
    ctx.stroke();
  }

  // -------------------------------------------------------------------------
  // CHAPTER 1: DRIVE & LOOK — Perspective Tron Highway + RMB Arc + MMB Orbit
  // -------------------------------------------------------------------------
  private drawControlsDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const zoom = this.controlsZoomLerp;
    const hy = 66 + zoom * 16;
    const steer = Math.sin(t * 1.45);
    const vpX = w * 0.5 - steer * (28 + zoom * 24);

    // Glowing horizon skyline
    const skyGlow = ctx.createRadialGradient(vpX, hy, 4, vpX, hy, 220);
    skyGlow.addColorStop(0, 'rgba(44, 246, 255, 0.28)');
    skyGlow.addColorStop(0.55, 'rgba(44, 246, 255, 0.06)');
    skyGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, w, hy + 20);

    // Obsidian horizon skyline towers
    const skyline = [0.1, 0.17, 0.26, 0.34, 0.66, 0.74, 0.83, 0.91];
    const heights = [26, 40, 20, 32, 28, 44, 24, 34];
    for (let i = 0; i < skyline.length; i++) {
      const bx = (skyline[i] ?? 0.5) * w;
      const bh = heights[i] ?? 24;
      const bw = 20 + (i % 3) * 10;
      ctx.fillStyle = 'rgba(4, 12, 26, 0.9)';
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.fillRect(bx - bw * 0.5, hy - bh, bw, bh);
      ctx.strokeRect(bx - bw * 0.5, hy - bh, bw, bh);
    }

    // Horizon line
    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(w, hy);
    ctx.stroke();

    // Perspective highway lanes
    const roadHalfW = w * (0.44 + zoom * 0.18);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hy, w, h - hy);
    ctx.clip();

    const lanes = 10;
    for (let i = -lanes; i <= lanes; i++) {
      const frac = i / lanes;
      const botX = w * 0.5 + frac * roadHalfW * 1.55;
      const isEdge = Math.abs(i) === 4;
      ctx.strokeStyle = isEdge
        ? 'rgba(44, 246, 255, 0.75)'
        : Math.abs(i) < 4
          ? 'rgba(44, 246, 255, 0.24)'
          : 'rgba(44, 246, 255, 0.11)';
      ctx.lineWidth = isEdge ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(vpX + frac * 18, hy);
      ctx.lineTo(botX, h + 10);
      ctx.stroke();
    }

    // Scrolling perspective cross-lines
    const speed = 1.65 + zoom * 0.65;
    const rows = 11;
    for (let i = 0; i < rows; i++) {
      const u = ((i / rows) + (t * speed) % 1) % 1;
      const depth = u * u * u;
      const y = hy + depth * (h - hy);
      ctx.strokeStyle = `rgba(44, 246, 255, ${(0.08 + depth * 0.45).toFixed(3)})`;
      ctx.lineWidth = 0.8 + depth * 1.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();

    // Vehicle position & carving bank
    const cycleX = w * 0.5 + steer * (76 * (1 - zoom * 0.55));
    const cycleY = h * 0.73 + zoom * 24;

    // Pulsing MMB Free-Look Orbit Frustum
    const orbitAngle = Math.sin(t * 0.85) * 1.05 - Math.PI * 0.5;
    const frustumRadius = 64 - zoom * 12;
    const frustumSpread = 0.34;
    ctx.save();
    ctx.translate(cycleX, cycleY - 4);
    ctx.strokeStyle = 'rgba(255, 190, 46, 0.32)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 4, frustumRadius, frustumRadius * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Orbit cone wedge
    const camX = Math.cos(orbitAngle) * frustumRadius;
    const camY = Math.sin(orbitAngle) * frustumRadius * 0.44 + 4;
    const lookAngle = Math.atan2(-camY, -camX);
    const coneGrad = ctx.createRadialGradient(camX, camY, 2, camX, camY, 54);
    coneGrad.addColorStop(0, 'rgba(255, 190, 46, 0.38)');
    coneGrad.addColorStop(1, 'rgba(255, 190, 46, 0.02)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(camX, camY);
    ctx.arc(camX, camY, 52, lookAngle - frustumSpread, lookAngle + frustumSpread);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 190, 46, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Camera reticle node
    ctx.fillStyle = '#ffbe2e';
    ctx.beginPath();
    ctx.arc(camX, camY, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 8.5px ui-monospace, monospace';
    ctx.fillStyle = '#ffd978';
    ctx.fillText('MMB FREE-LOOK', camX + 8, camY - 4);
    ctx.restore();

    // Glowing RMB Steering Arc ahead of cycle
    ctx.save();
    ctx.translate(cycleX, cycleY - 12);
    const arcEndX = steer * 68;
    const arcEndY = -44;
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.32)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(steer * 14, -24, arcEndX, arcEndY);
    ctx.stroke();
    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(steer * 14, -24, arcEndX, arcEndY);
    ctx.stroke();

    // Arrowhead at end of steer arc
    const tanX = arcEndX - steer * 14;
    const tanY = arcEndY + 24;
    const ang = Math.atan2(tanY, tanX);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(arcEndX + Math.cos(ang) * 7, arcEndY + Math.sin(ang) * 7);
    ctx.lineTo(arcEndX + Math.cos(ang + 2.45) * 6, arcEndY + Math.sin(ang + 2.45) * 6);
    ctx.lineTo(arcEndX + Math.cos(ang - 2.45) * 6, arcEndY + Math.sin(ang - 2.45) * 6);
    ctx.closePath();
    ctx.fill();

    ctx.font = '700 8.5px ui-monospace, monospace';
    ctx.fillStyle = '#2cf6ff';
    ctx.fillText('RMB STEER', arcEndX + (steer >= 0 ? 8 : -64), arcEndY + 3);
    ctx.restore();

    // Twin light-ribbon trails behind Vector Cycle (fades out in 1P cockpit)
    if (zoom < 0.88) {
      const alpha = 1 - zoom;
      ctx.save();
      ctx.globalAlpha = alpha;
      for (const offset of [-7, 7]) {
        const trailGrad = ctx.createLinearGradient(cycleX + offset, cycleY + 8, cycleX + offset - steer * 45, h + 6);
        trailGrad.addColorStop(0, 'rgba(44, 246, 255, 0.85)');
        trailGrad.addColorStop(1, 'rgba(44, 246, 255, 0)');
        ctx.strokeStyle = trailGrad;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cycleX + offset, cycleY + 6);
        ctx.quadraticCurveTo(
          cycleX + offset - steer * 16,
          cycleY + 28,
          cycleX + offset - steer * 46,
          h + 6,
        );
        ctx.stroke();
      }

      // Vector Cycle silhouette leaning into turn
      ctx.translate(cycleX, cycleY);
      ctx.rotate(steer * 0.24);
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(10, -2);
      ctx.lineTo(8, 13);
      ctx.lineTo(0, 17);
      ctx.lineTo(-8, 13);
      ctx.lineTo(-10, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // glowing canopy spine & rear hub core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(0, 12);
      ctx.stroke();
      ctx.fillStyle = '#2cf6ff';
      ctx.fillRect(-3, 7, 6, 4);
      ctx.restore();
    }

    // 1P Cockpit Reticle Frame when zoomed in
    if (zoom > 0.15) {
      ctx.save();
      ctx.globalAlpha = zoom * 0.85;
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.4;
      const rx = w * 0.5;
      const ry = hy + 18;
      ctx.beginPath();
      ctx.arc(rx, ry, 24, -0.8, 0.8);
      ctx.moveTo(rx - 24 * Math.cos(0.8), ry - 24 * Math.sin(0.8));
      ctx.arc(rx, ry, 24, Math.PI - 0.8, Math.PI + 0.8);
      ctx.stroke();
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#2cf6ff';
      ctx.fillText('1P COCKPIT HUD', rx - 42, ry - 28);
      ctx.restore();
    }

    // Bottom HUD badges: Speed & 1P <-> 3P Zoom Indicator
    const speedVal = Math.round(58 + Math.abs(steer) * 18 + (Math.sin(t * 2.2) * 0.5 + 0.5) * 14);
    ctx.fillStyle = 'rgba(4, 12, 24, 0.82)';
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.42)';
    ctx.lineWidth = 1;
    ctx.fillRect(14, h - 32, 150, 20);
    ctx.strokeRect(14, h - 32, 150, 20);
    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.fillStyle = '#2cf6ff';
    ctx.fillText(`SPD ${speedVal} m/s · CARVE`, 22, h - 19);

    const zBoxX = w - 186;
    ctx.fillStyle = 'rgba(4, 12, 24, 0.82)';
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.42)';
    ctx.fillRect(zBoxX, h - 32, 172, 20);
    ctx.strokeRect(zBoxX, h - 32, 172, 20);
    ctx.font = '700 8.8px ui-monospace, monospace';
    ctx.fillStyle = zoom < 0.5 ? '#ffffff' : 'rgba(186,222,245,0.55)';
    ctx.fillText('3P', zBoxX + 8, h - 19);
    ctx.fillStyle = zoom >= 0.5 ? '#ffffff' : 'rgba(186,222,245,0.55)';
    ctx.fillText('1P', zBoxX + 150, h - 19);

    // Zoom slider bar
    const trackX = zBoxX + 30;
    const trackW = 112;
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(trackX, h - 22);
    ctx.lineTo(trackX + trackW, h - 22);
    ctx.stroke();

    const pipX = trackX + zoom * trackW;
    ctx.fillStyle = '#2cf6ff';
    ctx.save();
    ctx.translate(pipX, h - 22);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();
  }

  private drawDioramaPanelFrame(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    title: string,
    accent: string,
    active: boolean,
    titleSizePx: number,
    titleOffsetY: number,
  ): { x: number; y: number; w: number; h: number } {
    ctx.fillStyle = active ? 'rgba(9, 22, 42, 0.89)' : 'rgba(4, 11, 22, 0.77)';
    ctx.strokeStyle = active ? accent : 'rgba(148, 200, 232, 0.23)';
    ctx.lineWidth = active ? 1.8 : 1;
    ctx.fillRect(x, y, width, height);
    ctx.strokeRect(x, y, width, height);
    ctx.font = `700 ${titleSizePx}px ui-monospace, monospace`;
    ctx.fillStyle = accent;
    ctx.fillText(title, x + 8, y + titleOffsetY);
    return { x, y, w: width, h: height };
  }

  // -------------------------------------------------------------------------
  // CHAPTER 2: 3 MATERIALS — Obsidian Fracture | Chrome AoE | Emerald Elastic
  // -------------------------------------------------------------------------
  private drawMaterialsDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const pad = 10;
    const topY = 30;
    const panelH = h - topY - 10;
    const panelW = (w - pad * 4) / 3;
    const cycleDur = 2.8;
    const phase =
      this.materialPulseAge < cycleDur
        ? this.materialPulseAge / cycleDur
        : (t % cycleDur) / cycleDur;

    // --- PANEL 1: OBSIDIAN SHEAR FRACTURE ---
    {
      const { x: px, y: py, w: pw, h: ph } = this.drawDioramaPanelFrame(
        ctx,
        pad,
        topY,
        panelW,
        panelH,
        'OBSIDIAN · FRACTURE',
        '#2cf6ff',
        this.materialFocus === 'obsidian',
        8.8,
        14,
      );
      const groundY = py + ph - 16;
      const towerX = px + pw * 0.64;
      const towerW = 40;
      const towerH = ph - 48;

      ctx.strokeStyle = 'rgba(44, 246, 255, 0.22)';
      ctx.beginPath();
      ctx.moveTo(px + 8, groundY);
      ctx.lineTo(px + pw - 8, groundY);
      ctx.stroke();

      if (phase < 0.34) {
        // Intact obsidian tower + incoming cyan Energy Bolt
        const u = phase / 0.34;
        ctx.fillStyle = '#061326';
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 1.6;
        ctx.fillRect(towerX - towerW * 0.5, groundY - towerH, towerW, towerH);
        ctx.strokeRect(towerX - towerW * 0.5, groundY - towerH, towerW, towerH);

        // Facet lines
        ctx.strokeStyle = 'rgba(44, 246, 255, 0.35)';
        ctx.beginPath();
        ctx.moveTo(towerX, groundY - towerH);
        ctx.lineTo(towerX, groundY);
        ctx.stroke();

        const bx = px + 14 + u * (towerX - towerW * 0.5 - (px + 14));
        const by = groundY - towerH * 0.52;
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(bx - 20, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (phase < 0.86) {
        const u = (phase - 0.34) / 0.52;
        const crackFlash = Math.max(0, 1 - u * 2.2);

        // Base stump remains standing
        const stumpH = towerH * 0.42;
        ctx.fillStyle = '#061326';
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(towerX - towerW * 0.5, groundY);
        ctx.lineTo(towerX - towerW * 0.5, groundY - stumpH - 6);
        ctx.lineTo(towerX - 4, groundY - stumpH + 4);
        ctx.lineTo(towerX + towerW * 0.5, groundY - stumpH - 12);
        ctx.lineTo(towerX + towerW * 0.5, groundY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing amber shear fracture seam
        ctx.strokeStyle = `rgba(255, 159, 46, ${(0.35 + crackFlash * 0.65).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(towerX - towerW * 0.5, groundY - stumpH - 6);
        ctx.lineTo(towerX - 4, groundY - stumpH + 4);
        ctx.lineTo(towerX + towerW * 0.5, groundY - stumpH - 12);
        ctx.stroke();

        // Tumbling polygon shards
        const shards = [
          { vx: 22, vy: -42, rot: 2.2, size: 11, ox: -8, oy: -stumpH - 28 },
          { vx: 42, vy: -28, rot: -3.1, size: 13, ox: 6, oy: -stumpH - 40 },
          { vx: 12, vy: -52, rot: 3.8, size: 9, ox: 2, oy: -stumpH - 18 },
          { vx: 34, vy: -14, rot: -2.4, size: 10, ox: 12, oy: -stumpH - 22 },
          { vx: -10, vy: -34, rot: -2.8, size: 8, ox: -12, oy: -stumpH - 16 },
        ];
        for (const s of shards) {
          const sx = towerX + s.ox + s.vx * u;
          const sy = Math.min(groundY - 5, groundY + s.oy + s.vy * u + 115 * u * u);
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(s.rot * u);
          ctx.fillStyle = '#07162a';
          ctx.strokeStyle = crackFlash > 0.25 ? '#ff9f2e' : '#2cf6ff';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(-s.size, -s.size * 0.6);
          ctx.lineTo(s.size * 0.8, -s.size * 0.4);
          ctx.lineTo(s.size * 0.5, s.size * 0.8);
          ctx.lineTo(-s.size * 0.7, s.size * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else {
        // Holographic wireframe reform
        const u = (phase - 0.86) / 0.14;
        ctx.strokeStyle = `rgba(44, 246, 255, ${(0.25 + u * 0.75).toFixed(3)})`;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(towerX - towerW * 0.5, groundY - towerH * u, towerW, towerH * u);
        ctx.setLineDash([]);
      }
    }

    // --- PANEL 2: CHROME MIRROR RESONANCE AOE ---
    {
      const { x: px, y: py, w: pw, h: ph } = this.drawDioramaPanelFrame(
        ctx,
        pad + (panelW + pad),
        topY,
        panelW,
        panelH,
        'CHROME · RESONANCE AOE',
        '#e8f7ff',
        this.materialFocus === 'mirror',
        8.8,
        14,
      );
      const mx = px + pw * 0.44;
      const my = py + ph * 0.58;

      // Angled Chrome Prism Monolith
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(-0.42);
      ctx.fillStyle = 'rgba(220, 244, 255, 0.22)';
      ctx.strokeStyle = '#e8f7ff';
      ctx.lineWidth = 2;
      ctx.fillRect(-7, -28, 14, 56);
      ctx.strokeRect(-7, -28, 14, 56);
      // Specular sheen streak
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2, -22);
      ctx.lineTo(-2, 22);
      ctx.stroke();
      ctx.restore();

      // Two nearby target nodes
      const targets = [
        { x: px + pw * 0.8, y: py + ph * 0.34 },
        { x: px + pw * 0.78, y: py + ph * 0.76 },
      ];

      const hit = phase >= 0.3;
      const aoeU = hit ? Math.min(1, (phase - 0.3) / 0.62) : 0;

      // Incoming bolt
      if (phase < 0.32) {
        const u = phase / 0.3;
        const bx = px + 12 + u * (mx - (px + 12));
        const by = my + 12 - u * 12;
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(Math.max(px + 10, bx - 18), by + 3);
        ctx.lineTo(bx, by);
        ctx.stroke();
      } else {
        // Bank-shot reflected ray (+25%)
        const rAlpha = Math.max(0, 1 - aoeU * 1.15);
        ctx.strokeStyle = `rgba(232, 247, 255, ${rAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + 46, my - 46);
        ctx.stroke();

        // Blazing Cyan-White Mirror Resonance AoE Shockwave Rings
        for (let r = 0; r < 2; r++) {
          const ringU = Math.max(0, Math.min(1, aoeU * 1.25 - r * 0.22));
          if (ringU <= 0 || ringU >= 1) continue;
          const radius = 8 + ringU * (pw * 0.48);
          ctx.strokeStyle =
            r === 0
              ? `rgba(255, 255, 255, ${(1 - ringU).toFixed(3)})`
              : `rgba(44, 246, 255, ${((1 - ringU) * 0.85).toFixed(3)})`;
          ctx.lineWidth = 2.6 - ringU * 1.4;
          ctx.beginPath();
          ctx.arc(mx, my, radius, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Lightning resonance arcs zapping nearby targets
        if (aoeU > 0.14 && aoeU < 0.82) {
          const zapAlpha = Math.sin(((aoeU - 0.14) / 0.68) * Math.PI);
          for (const tgt of targets) {
            ctx.strokeStyle = `rgba(180, 250, 255, ${zapAlpha.toFixed(3)})`;
            ctx.lineWidth = 1.6;
            const midX = (mx + tgt.x) * 0.5;
            const midY = (my + tgt.y) * 0.5 + Math.sin(t * 42 + tgt.y) * 9;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(midX, midY);
            ctx.lineTo(tgt.x, tgt.y);
            ctx.stroke();
          }
        }
      }

      // Render target octahedra
      for (const tgt of targets) {
        const zapped = hit && aoeU > 0.2 && aoeU < 0.85;
        ctx.fillStyle = zapped ? 'rgba(44, 246, 255, 0.45)' : 'rgba(255, 62, 165, 0.18)';
        ctx.strokeStyle = zapped ? '#ffffff' : '#ff3ea5';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(tgt.x, tgt.y - 9);
        ctx.lineTo(tgt.x + 9, tgt.y);
        ctx.lineTo(tgt.x, tgt.y + 9);
        ctx.lineTo(tgt.x - 9, tgt.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (hit && aoeU < 0.8) {
        ctx.font = '700 8.5px ui-monospace, monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('MIRROR AOE · +25%', px + 10, py + ph - 8);
      }
    }

    // --- PANEL 3: EMERALD ELASTIC MEMBRANE SLINGSHOT ---
    {
      const { x: px, y: py, w: pw, h: ph } = this.drawDioramaPanelFrame(
        ctx,
        pad + 2 * (panelW + pad),
        topY,
        panelW,
        panelH,
        'EMERALD · 100+ m/s',
        '#24ff9e',
        this.materialFocus === 'elastic',
        8.8,
        14,
      );
      const wallX = px + pw * 0.78;
      const wallTop = py + 24;
      const wallBot = py + ph - 14;
      const cy = (wallTop + wallBot) * 0.5;

      // Membrane deformation & cycle trajectory
      let flex = 0;
      let cycleX = px + 26;
      let overspeed = 0;

      if (phase < 0.34) {
        const u = phase / 0.34;
        cycleX = px + 22 + u * (wallX - 10 - (px + 22));
      } else if (phase < 0.54) {
        const u = (phase - 0.34) / 0.2;
        const bend = Math.sin(u * Math.PI);
        flex = bend * 28;
        cycleX = wallX - 8 + flex * 0.82;
      } else {
        const u = (phase - 0.54) / 0.46;
        flex = Math.exp(-u * 6.5) * Math.sin(u * 22) * -14;
        cycleX = wallX - 10 - Math.min(1, u * 1.35) * (wallX - px - 26);
        overspeed = Math.max(0, 1 - u * 1.15);
      }

      // Draw vivid Emerald Hex-Membrane bowing dynamically
      ctx.strokeStyle = 'rgba(36, 255, 158, 0.26)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(wallX, wallTop);
      ctx.quadraticCurveTo(wallX + flex * 1.45, cy, wallX, wallBot);
      ctx.stroke();

      ctx.strokeStyle = '#24ff9e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(wallX, wallTop);
      ctx.quadraticCurveTo(wallX + flex * 1.45, cy, wallX, wallBot);
      ctx.stroke();

      // Hex cell nodes along the flexed membrane
      for (let i = 1; i <= 5; i++) {
        const s = i / 6;
        const curveX = wallX + 2 * (1 - s) * s * flex * 1.45;
        const curveY = wallTop + s * (wallBot - wallTop);
        ctx.strokeStyle = 'rgba(36, 255, 158, 0.72)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          const hx = curveX + Math.cos(a) * 5.5;
          const hy = curveY + Math.sin(a) * 5.5;
          if (k === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.stroke();
      }

      // Cyan 100+ m/s overspeed streaks on fling-back
      if (overspeed > 0.05) {
        ctx.strokeStyle = `rgba(44, 246, 255, ${overspeed.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        for (let s = -2; s <= 2; s++) {
          const sy = cy + s * 11;
          const len = 28 + (Math.abs(s) === 0 ? 22 : 8);
          ctx.beginPath();
          ctx.moveTo(cycleX + 12, sy);
          ctx.lineTo(Math.min(wallX - 2, cycleX + 12 + len), sy);
          ctx.stroke();
        }
        ctx.font = '700 8.5px ui-monospace, monospace';
        ctx.fillStyle = '#2cf6ff';
        ctx.fillText('112 m/s · 0 ENERGY', px + 10, py + ph - 8);
      }

      // Vector Cycle arrow icon
      const dir = phase < 0.44 ? 1 : -1;
      ctx.save();
      ctx.translate(cycleX, cy);
      ctx.scale(dir, 1);
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = overspeed > 0.2 ? '#ffffff' : '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-9, -7);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-9, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // CHAPTER 3: 4 MORPH FORMS — Interactive Blueprint Pedestal + Signature Weapon
  // -------------------------------------------------------------------------
  private drawFormsDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const cx = w * 0.28;
    const cy = h * 0.58;

    const accentByForm: Record<FieldGuideShowcaseFormId, string> = {
      cycle: '#2cf6ff',
      prism: '#24ff9e',
      delta: '#ffbe2e',
      siege: '#ff3ea5',
    };
    const titleByForm: Record<FieldGuideShowcaseFormId, string> = {
      cycle: 'FORM 01 // VECTOR CYCLE — ENERGY BOLT',
      prism: 'FORM 02 // HOVER-PRISM — MIRROR-BOUNCING BEAM CUTTER',
      delta: 'FORM 03 // DELTA WING — 5-LOCK DELTA SALVO',
      siege: 'FORM 04 // SIEGE TANK — 24m SEISMIC SHOCKWAVE',
    };
    const accent = accentByForm[this.showcaseForm];

    // Holographic blueprint pedestal rings
    ctx.save();
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 36, 76, 20, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -t * 28;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 36, 56, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Active Vehicle Blueprint + Signature Weapon Animation
    if (this.showcaseForm === 'cycle') {
      // Sleek Tron Vector Cycle side-profile blueprint
      const bob = Math.sin(t * 7) * 1.4;
      ctx.save();
      ctx.translate(cx, cy + 12 + bob);

      // Speed trail behind cycle
      const trail = ctx.createLinearGradient(-46, 0, -110, 0);
      trail.addColorStop(0, 'rgba(44, 246, 255, 0.72)');
      trail.addColorStop(1, 'transparent');
      ctx.fillStyle = trail;
      ctx.fillRect(-108, -6, 62, 16);

      // Front & rear neon hub wheels
      for (const wx of [-30, 32]) {
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(wx, 12, 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(wx, 12, 7, t * 8, t * 8 + Math.PI * 1.2);
        ctx.stroke();
      }

      // Armored sleek canopy hull
      ctx.fillStyle = '#061528';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-36, 6);
      ctx.lineTo(-14, -14);
      ctx.lineTo(18, -11);
      ctx.lineTo(44, 5);
      ctx.lineTo(20, 13);
      ctx.lineTo(-22, 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Rapid Energy Bolts firing rightward into target monolith
      const targetX = w * 0.84;
      ctx.fillStyle = '#071528';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.6;
      ctx.fillRect(targetX - 14, cy - 26, 28, 66);
      ctx.strokeRect(targetX - 14, cy - 26, 28, 66);

      for (let i = 0; i < 3; i++) {
        const u = (t * 1.4 + i / 3) % 1;
        const bx = cx + 52 + u * (targetX - 18 - (cx + 52));
        const by = cy + 6;
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(bx - 24, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.showcaseForm === 'prism') {
      // Hover-Prism rotating crystalline octahedron
      const bob = Math.sin(t * 2.8) * 10;
      const py = cy - 4 + bob;
      ctx.save();
      ctx.translate(cx, py);
      const spin = Math.cos(t * 1.8) * 12;
      ctx.fillStyle = 'rgba(36, 255, 158, 0.14)';
      ctx.strokeStyle = '#24ff9e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -28);
      ctx.lineTo(30, 0);
      ctx.lineTo(0, 28);
      ctx.lineTo(-30, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 255, 245, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -28);
      ctx.lineTo(spin, 0);
      ctx.lineTo(0, 28);
      ctx.moveTo(-30, 0);
      ctx.lineTo(30, 0);
      ctx.stroke();
      ctx.restore();

      // Mirror-Bouncing Beam Cutter ricocheting off Chrome Mirror to Target
      const mirrorX = w * 0.66;
      const mirrorY = h * 0.28;
      const targetX = w * 0.85;
      const targetY = h * 0.74;

      // Angled Chrome Mirror
      ctx.save();
      ctx.translate(mirrorX, mirrorY);
      ctx.rotate(0.45);
      ctx.fillStyle = 'rgba(232, 247, 255, 0.26)';
      ctx.strokeStyle = '#e8f7ff';
      ctx.lineWidth = 2;
      ctx.fillRect(-26, -5, 52, 10);
      ctx.strokeRect(-26, -5, 52, 10);
      ctx.restore();

      // Target Crystal
      ctx.fillStyle = 'rgba(255, 62, 165, 0.22)';
      ctx.strokeStyle = '#ff3ea5';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(targetX, targetY - 16);
      ctx.lineTo(targetX + 16, targetY);
      ctx.lineTo(targetX, targetY + 16);
      ctx.lineTo(targetX - 16, targetY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Continuous Beam Cutter (glow + core)
      const pulse = 0.72 + Math.sin(t * 20) * 0.28;
      ctx.strokeStyle = `rgba(36, 255, 158, ${(0.35 * pulse).toFixed(3)})`;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cx + 30, py);
      ctx.lineTo(mirrorX, mirrorY);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + 30, py);
      ctx.lineTo(mirrorX, mirrorY);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      // Mirror bounce flare
      ctx.fillStyle = '#e8f7ff';
      ctx.beginPath();
      ctx.arc(mirrorX, mirrorY, 5 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#e8f7ff';
      ctx.fillText('+25% BANK BEAM', mirrorX + 14, mirrorY - 8);
    } else if (this.showcaseForm === 'delta') {
      // Delta Wing swept-wing interceptor banking in 3D flight
      const bankY = Math.sin(t * 2.2) * 12;
      const dx = cx;
      const dy = cy - 6 + bankY;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(Math.cos(t * 2.2) * 0.08);
      ctx.fillStyle = '#1b1406';
      ctx.strokeStyle = '#ffbe2e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(42, 0);
      ctx.lineTo(-26, -26);
      ctx.lineTo(-14, -4);
      ctx.lineTo(-32, 0);
      ctx.lineTo(-14, 4);
      ctx.lineTo(-26, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-34, -2, 10, 4);
      ctx.restore();

      // 5-Lock Delta Salvo Targets & Curving Homing Missiles
      const targets = [
        { x: w * 0.72, y: h * 0.25 },
        { x: w * 0.84, y: h * 0.36 },
        { x: w * 0.78, y: h * 0.54 },
        { x: w * 0.87, y: h * 0.68 },
        { x: w * 0.71, y: h * 0.79 },
      ];
      const salvoU = (t * 0.55) % 1;

      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i]!;
        // Spinning diamond lock reticle
        ctx.save();
        ctx.translate(tgt.x, tgt.y);
        ctx.rotate(t * 2.4 + i);
        ctx.strokeStyle = salvoU < 0.85 ? '#ffbe2e' : '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(-8, -8, 16, 16);
        ctx.restore();

        if (salvoU > 0.22 && salvoU < 0.88) {
          const mu = (salvoU - 0.22) / 0.66;
          const ctrlX = (dx + tgt.x) * 0.48;
          const ctrlY = dy + (i - 2) * 34;
          const inv = 1 - mu;
          const mx = inv * inv * (dx + 22) + 2 * inv * mu * ctrlX + mu * mu * tgt.x;
          const my = inv * inv * dy + 2 * inv * mu * ctrlY + mu * mu * tgt.y;

          ctx.strokeStyle = 'rgba(255, 190, 46, 0.42)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(dx + 22, dy);
          ctx.quadraticCurveTo(ctrlX, ctrlY, mx, my);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(mx, my, 2.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (salvoU >= 0.88) {
          const bu = (salvoU - 0.88) / 0.12;
          ctx.strokeStyle = `rgba(255, 190, 46, ${(1 - bu).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(tgt.x, tgt.y, 6 + bu * 16, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#ffbe2e';
      ctx.fillText('5-LOCK SALVO ARMED', w * 0.67, h - 14);
    } else {
      // Siege Tank low-hover armored chassis + slewing cannon + 24m Seismic Shockwave
      const cycleU = (t * 0.48) % 1;
      const recoil = cycleU > 0.28 && cycleU < 0.42 ? Math.sin(((cycleU - 0.28) / 0.14) * Math.PI) * 8 : 0;
      const hoverY = Math.sin(t * 3.2) * 2.2;

      ctx.save();
      ctx.translate(cx - recoil * 0.4, cy + 8 + hoverY);

      // Low-hover anti-grav glow pads
      ctx.fillStyle = 'rgba(255, 62, 165, 0.26)';
      ctx.fillRect(-44, 18, 88, 5);

      // Heavy armored chamfered hull
      ctx.fillStyle = '#1b0718';
      ctx.strokeStyle = '#ff3ea5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-46, 14);
      ctx.lineTo(-36, -6);
      ctx.lineTo(36, -6);
      ctx.lineTo(48, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Slewing turret & barrel
      const aimAngle = -0.14 + Math.sin(t * 1.6) * 0.08;
      ctx.save();
      ctx.translate(0, -10);
      ctx.rotate(aimAngle);
      ctx.fillStyle = '#240a20';
      ctx.strokeStyle = '#ff3ea5';
      ctx.fillRect(-18, -10, 34, 16);
      ctx.strokeRect(-18, -10, 34, 16);
      // Heavy seismic barrel
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(16 - recoil, -4, 34, 6);
      ctx.strokeStyle = '#ff3ea5';
      ctx.strokeRect(16 - recoil, -4, 34, 6);
      ctx.restore();
      ctx.restore();

      // Projectile & 24m Seismic Shockwave Blast Zone
      const blastX = w * 0.76;
      const blastY = cy + 20;
      if (cycleU >= 0.28 && cycleU < 0.5) {
        const pu = (cycleU - 0.28) / 0.22;
        const sx = cx + 44 + pu * (blastX - (cx + 44));
        const sy = cy - 4 + pu * (blastY - (cy - 4)) - Math.sin(pu * Math.PI) * 26;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ff3ea5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (cycleU >= 0.5) {
        const su = (cycleU - 0.5) / 0.5;
        for (let r = 0; r < 3; r++) {
          const ru = Math.max(0, Math.min(1, su * 1.3 - r * 0.18));
          if (ru <= 0 || ru >= 1) continue;
          ctx.strokeStyle =
            r === 0
              ? `rgba(255, 255, 255, ${(1 - ru).toFixed(3)})`
              : `rgba(255, 62, 165, ${((1 - ru) * 0.9).toFixed(3)})`;
          ctx.lineWidth = 3 - ru * 1.6;
          ctx.beginPath();
          ctx.ellipse(blastX, blastY, 16 + ru * 92, 6 + ru * 32, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Upward seismic spikes
        const spikeAlpha = Math.max(0, 1 - su * 1.4);
        ctx.strokeStyle = `rgba(255, 160, 215, ${spikeAlpha.toFixed(3)})`;
        ctx.lineWidth = 2;
        for (let k = -3; k <= 3; k++) {
          const xk = blastX + k * 14 * su;
          const hk = (26 - Math.abs(k) * 5) * spikeAlpha;
          ctx.beginPath();
          ctx.moveTo(xk, blastY);
          ctx.lineTo(xk, blastY - hk);
          ctx.stroke();
        }
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.fillStyle = '#ff7ec4';
        ctx.fillText('24m SEISMIC SHOCKWAVE', blastX - 66, blastY - 38);
      }
    }

    // Glowing Octahedral Prism Morph Burst on form switch
    if (this.morphBurst > 0.01) {
      const b = this.morphBurst;
      const rad = 28 + (1 - b) * 68;
      const rot = (1 - b) * 4.4;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(255, 255, 255, ${b.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      const pts: Array<[number, number]> = [
        [0, -rad],
        [Math.cos(rot) * rad, Math.sin(rot) * rad * 0.35],
        [Math.cos(rot + Math.PI * 0.5) * rad, Math.sin(rot + Math.PI * 0.5) * rad * 0.35],
        [Math.cos(rot + Math.PI) * rad, Math.sin(rot + Math.PI) * rad * 0.35],
        [Math.cos(rot + Math.PI * 1.5) * rad, Math.sin(rot + Math.PI * 1.5) * rad * 0.35],
        [0, rad],
      ];
      ctx.beginPath();
      for (let i = 1; i <= 4; i++) {
        const p = pts[i]!;
        const next = pts[i === 4 ? 1 : i + 1]!;
        ctx.moveTo(pts[0]![0], pts[0]![1]);
        ctx.lineTo(p[0], p[1]);
        ctx.lineTo(pts[5]![0], pts[5]![1]);
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(next[0], next[1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Blueprint title & auto-cycle progress bar
    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.fillStyle = accent;
    ctx.fillText(titleByForm[this.showcaseForm], 14, h - 14);

    if (this.formAutoCycle) {
      const barW = 110;
      const bx = w - barW - 14;
      const by = h - 18;
      ctx.fillStyle = 'rgba(44, 246, 255, 0.16)';
      ctx.fillRect(bx, by, barW, 4);
      ctx.fillStyle = accent;
      ctx.fillRect(bx, by, barW * Math.min(1, this.formAutoElapsed / FORM_AUTO_CYCLE_SEC), 4);
    }
  }

  // -------------------------------------------------------------------------
  // CHAPTER 4: QUANTA REACTOR — 3 Crystal Tiers + Core + Load xM & Standby
  // -------------------------------------------------------------------------
  private drawQuantaDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const coreX = w * 0.47;
    const coreY = h * 0.54;

    // Animated Reactor Load cycle: Nominal -> Overclock -> Critical -> brief Standby brown-out
    const loadCycle = (t * 0.14) % 1;
    const inStandby = loadCycle > 0.84 && this.quantaBoostFlash < 0.25;
    const loadFactor = inStandby
      ? 0.15
      : loadCycle < 0.35
        ? 0.32 + (loadCycle / 0.35) * 0.22
        : loadCycle < 0.65
          ? 0.54 + ((loadCycle - 0.35) / 0.3) * 0.28
          : 0.82 + ((loadCycle - 0.65) / 0.19) * 0.18;

    const loadMult = inStandby ? 0.0 : 1.0 + loadFactor * 1.85;
    const stateColor = inStandby
      ? '#ff9f2e'
      : loadFactor < 0.52
        ? '#2cf6ff'
        : loadFactor < 0.78
          ? '#ffbe2e'
          : '#ff3a5c';

    // Magnetic stream guide curves on left
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let lane = -1; lane <= 1; lane++) {
      ctx.beginPath();
      ctx.moveTo(16, coreY + lane * 48);
      ctx.quadraticCurveTo(coreX * 0.52, coreY + lane * 26, coreX - 44, coreY);
      ctx.stroke();
    }

    // Ambient streaming Tier 1 / Tier 2 / Tier 3 crystals
    const crystalDefs: Array<{ tier: 1 | 2 | 3; lane: number; offset: number; speed: number }> = [
      { tier: 1, lane: -1, offset: 0.0, speed: 0.42 },
      { tier: 1, lane: 0, offset: 0.33, speed: 0.45 },
      { tier: 1, lane: 1, offset: 0.66, speed: 0.4 },
      { tier: 2, lane: -0.6, offset: 0.18, speed: 0.36 },
      { tier: 2, lane: 0.7, offset: 0.54, speed: 0.38 },
      { tier: 3, lane: 0, offset: 0.78, speed: 0.3 },
    ];

    const drawCrystal = (x: number, y: number, tier: 1 | 2 | 3, rot: number) => {
      const col = tier === 1 ? '#2cf6ff' : tier === 2 ? '#ffbe2e' : '#ff3ea5';
      const r = tier === 1 ? 6 : tier === 2 ? 8.5 : 11;
      ctx.save();
      ctx.translate(x, y);
      if (tier === 3) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, r + 5, (r + 5) * 0.45, rot, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.rotate(rot);
      ctx.fillStyle = tier === 3 ? 'rgba(255, 230, 248, 0.55)' : 'rgba(6, 18, 34, 0.9)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    for (const c of crystalDefs) {
      const u = (t * c.speed + c.offset) % 1;
      const sx = 18;
      const sy = coreY + c.lane * 52;
      const cx1 = coreX * 0.52;
      const cy1 = coreY + c.lane * 28;
      const inv = 1 - u;
      const x = inv * inv * sx + 2 * inv * u * cx1 + u * u * coreX;
      const y = inv * inv * sy + 2 * inv * u * cy1 + u * u * coreY;
      drawCrystal(x, y, c.tier, t * 2.5 + c.offset * 6);
    }

    // User-injected singularity burst particles
    for (const p of this.quantaBoostParticles) {
      if (p.t < 0 || p.t > 1) continue;
      const inv = 1 - p.t;
      const x = inv * inv * p.startX + 2 * inv * p.t * (coreX * 0.5) + p.t * p.t * coreX;
      const y = inv * inv * p.startY + 2 * inv * p.t * coreY + p.t * p.t * coreY;
      drawCrystal(x, y, p.tier, t * 5);
    }

    // Tier legend tags on left
    ctx.font = '700 8.5px ui-monospace, monospace';
    ctx.fillStyle = '#2cf6ff';
    ctx.fillText('T1 +10 Q', 16, 46);
    ctx.fillStyle = '#ffbe2e';
    ctx.fillText('T2 +30 Q', 16, 62);
    ctx.fillStyle = '#ff7ec4';
    ctx.fillText('T3 +75 Q', 16, 78);

    // Center Quanta Reactor Core
    const flicker = inStandby ? 0.4 + Math.abs(Math.sin(t * 24)) * 0.35 : 1;
    ctx.save();
    ctx.translate(coreX, coreY);
    ctx.globalAlpha = flicker;

    const coreGlow = ctx.createRadialGradient(0, 0, 8, 0, 0, 56 + this.quantaBoostFlash * 16);
    coreGlow.addColorStop(0, inStandby ? 'rgba(255, 159, 46, 0.36)' : 'rgba(44, 246, 255, 0.32)');
    coreGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();

    // Outer segmented containment ring
    const spinRate = inStandby ? 0.35 : 0.9 + loadFactor * 2.2;
    ctx.strokeStyle = stateColor;
    ctx.lineWidth = 2.4;
    for (let s = 0; s < 4; s++) {
      const a0 = t * spinRate + (s * Math.PI) / 2 + 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, 44, a0, a0 + Math.PI * 0.36);
      ctx.stroke();
    }

    // Inner counter-rotating ring
    ctx.strokeStyle = 'rgba(230, 246, 255, 0.72)';
    ctx.lineWidth = 1.4;
    for (let s = 0; s < 3; s++) {
      const a0 = -t * spinRate * 1.4 + (s * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(0, 0, 31, a0, a0 + Math.PI * 0.42);
      ctx.stroke();
    }

    // Core readout
    ctx.fillStyle = 'rgba(4, 12, 24, 0.92)';
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = stateColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillStyle = '#ffffff';
    const qDisplay = inStandby ? '0 Q' : `${Math.round(140 + (1 - loadFactor) * 180 + this.quantaBoostFlash * 75)} Q`;
    ctx.fillText(qDisplay, 0, 2);
    ctx.font = '700 7.5px ui-monospace, monospace';
    ctx.fillStyle = stateColor;
    ctx.fillText(inStandby ? 'STANDBY' : 'CORE LIVE', 0, 13);
    ctx.textAlign = 'left';
    ctx.restore();

    // Right Panel: LOAD xM Meter & Subroutine Bars
    const gx = w * 0.66;
    const gw = w - gx - 16;
    const gy = 40;
    const gh = h - 54;

    ctx.fillStyle = 'rgba(4, 12, 24, 0.8)';
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeRect(gx, gy, gw, gh);

    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.fillStyle = stateColor;
    const statusText = inStandby ? 'STANDBY BROWN-OUT' : `LOAD ×${loadMult.toFixed(1)}`;
    ctx.fillText(statusText, gx + 10, gy + 18);

    // Segmented cyan -> amber -> crimson bar
    const barX = gx + 10;
    const barY = gy + 28;
    const barW = gw - 20;
    const segs = 14;
    const segGap = 3;
    const segW = (barW - segGap * (segs - 1)) / segs;
    const litSegs = inStandby ? 1 : Math.max(1, Math.round(loadFactor * segs));
    for (let i = 0; i < segs; i++) {
      const ratio = i / (segs - 1);
      const col = ratio < 0.5 ? '#2cf6ff' : ratio < 0.78 ? '#ffbe2e' : '#ff3a5c';
      ctx.fillStyle = i < litSegs ? col : 'rgba(148, 200, 232, 0.12)';
      ctx.fillRect(barX + i * (segW + segGap), barY, segW, 14);
    }

    // 4 Live Subroutine Draw Bars
    const subs = [
      { name: 'SHLD', val: inStandby ? 0.12 : 0.45 + loadFactor * 0.45 },
      { name: 'DRIV', val: inStandby ? 0.12 : 0.35 + loadFactor * 0.52 },
      { name: 'FLUX', val: inStandby ? 0.12 : 0.55 + loadFactor * 0.38 },
      { name: 'MAGN', val: inStandby ? 0.12 : 0.3 + loadFactor * 0.4 },
    ];
    for (let i = 0; i < subs.length; i++) {
      const s = subs[i]!;
      const ry = barY + 26 + i * 16;
      ctx.font = '700 8px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(186, 222, 245, 0.75)';
      ctx.fillText(s.name, barX, ry + 8);
      ctx.fillStyle = 'rgba(148, 200, 232, 0.14)';
      ctx.fillRect(barX + 36, ry + 2, barW - 36, 7);
      ctx.fillStyle = stateColor;
      ctx.fillRect(barX + 36, ry + 2, (barW - 36) * Math.min(1, s.val), 7);
    }
  }

  // -------------------------------------------------------------------------
  // CHAPTER 5: FACTIONS & RIFTS — 90° Data Stream + Abyss Trampoline Jet
  // -------------------------------------------------------------------------
  private drawWorldDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const mid = w * 0.5;
    const cycleDur = 3.2;
    const phase =
      this.worldPulseAge < cycleDur ? this.worldPulseAge / cycleDur : (t % cycleDur) / cycleDur;

    // Split divider
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mid, 30);
    ctx.lineTo(mid, h - 10);
    ctx.stroke();

    // --- LEFT HALF: 90° ORTHOGONAL DATA STREAM + BUILDER + RELAY GATE ---
    {
      const groundY = h - 22;
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(12, groundY);
      ctx.lineTo(mid - 12, groundY);
      ctx.stroke();

      // Relay Gate + Vertical Sky-Beacon
      const gateX = 52;
      const beaconGrad = ctx.createLinearGradient(gateX, groundY, gateX, 26);
      beaconGrad.addColorStop(0, 'rgba(44, 246, 255, 0.35)');
      beaconGrad.addColorStop(1, 'rgba(44, 246, 255, 0.02)');
      ctx.fillStyle = beaconGrad;
      ctx.fillRect(gateX - 10, 26, 20, groundY - 26);

      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(gateX - 16, groundY);
      ctx.lineTo(gateX - 16, groundY - 36);
      ctx.lineTo(gateX, groundY - 46);
      ctx.lineTo(gateX + 16, groundY - 36);
      ctx.lineTo(gateX + 16, groundY);
      ctx.stroke();

      // Rising beacon pulse ring
      const ringY = groundY - 12 - ((t * 48) % (groundY - 46));
      ctx.strokeStyle = 'rgba(255, 217, 120, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(gateX, ringY, 12, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Player Cycle on left
      const pX = 112;
      const pY = groundY - 10;
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(pX + 14, pY);
      ctx.lineTo(pX - 10, pY - 7);
      ctx.lineTo(pX - 6, pY + 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Builder Drone
      const bX = mid - 128;
      const bY = groundY - 56 + Math.sin(t * 3) * 4;
      ctx.fillStyle = '#081b2e';
      ctx.strokeStyle = '#24ff9e';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(bX, bY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#24ff9e';
      ctx.beginPath();
      ctx.arc(bX, bY, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // 90° Orthogonal Tron Data Stream (Cycle -> Right -> 90° Up -> 90° Right -> Builder)
      const turnX = (pX + bX) * 0.52;
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.3)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(pX + 14, pY);
      ctx.lineTo(turnX, pY);
      ctx.lineTo(turnX, bY);
      ctx.lineTo(bX - 12, bY);
      ctx.stroke();

      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(pX + 14, pY);
      ctx.lineTo(turnX, pY);
      ctx.lineTo(turnX, bY);
      ctx.lineTo(bX - 12, bY);
      ctx.stroke();

      // Traveling square data packets along the 90° conduit
      const seg1 = turnX - (pX + 14);
      const seg2 = pY - bY;
      const seg3 = bX - 12 - turnX;
      const totalLen = Math.max(1, seg1 + seg2 + seg3);
      for (let k = 0; k < 4; k++) {
        const d = ((t * 120 + (k * totalLen) / 4) % totalLen);
        let dx = pX + 14;
        let dy = pY;
        if (d < seg1) {
          dx = pX + 14 + d;
        } else if (d < seg1 + seg2) {
          dx = turnX;
          dy = pY - (d - seg1);
        } else {
          dx = turnX + (d - seg1 - seg2);
          dy = bY;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(dx - 2.5, dy - 2.5, 5, 5);
      }

      // Rising Wireframe Grand Plan Scaffold on right of Builder
      const scX = mid - 62;
      const scW = 46;
      const maxH = 104;
      const buildH = 26 + ((phase * 0.85 + 0.15) % 1) * (maxH - 26);
      ctx.strokeStyle = '#24ff9e';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(scX - scW * 0.5, groundY - buildH, scW, buildH);

      // Horizontal wireframe scaffold floors
      ctx.strokeStyle = 'rgba(36, 255, 158, 0.45)';
      ctx.lineWidth = 1;
      for (let fy = groundY - 18; fy > groundY - buildH; fy -= 18) {
        ctx.beginPath();
        ctx.moveTo(scX - scW * 0.5, fy);
        ctx.lineTo(scX + scW * 0.5, fy);
        ctx.stroke();
      }
      // Builder weld laser to top of scaffold
      ctx.strokeStyle = '#24ff9e';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bX + 11, bY);
      ctx.lineTo(scX - scW * 0.5 + ((t * 36) % scW), groundY - buildH);
      ctx.stroke();

      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#24ff9e';
      ctx.fillText('[E] OVERCHARGE 3×', 96, 46);
      ctx.fillStyle = '#2cf6ff';
      ctx.fillText('RELAY GATE', 22, h - 8);
    }

    // --- RIGHT HALF: DEFORMING ABYSS TRAMPOLINE & VERTICAL PLASMA JET ---
    {
      const rx = mid + 14;
      const rw = w - rx - 14;
      const rimY = h * 0.56;
      const riftLeft = rx + rw * 0.2;
      const riftRight = rx + rw * 0.8;
      const riftMid = (riftLeft + riftRight) * 0.5;
      const trampY = h - 38;

      // Cliff rims
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.6;
      ctx.fillRect(rx, rimY, riftLeft - rx, h - rimY - 12);
      ctx.strokeRect(rx, rimY, riftLeft - rx, h - rimY - 12);
      ctx.fillRect(riftRight, rimY, rx + rw - riftRight, h - rimY - 12);
      ctx.strokeRect(riftRight, rimY, rx + rw - riftRight, h - rimY - 12);

      // Rising updraft warning plumes
      ctx.strokeStyle = 'rgba(255, 190, 46, 0.34)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const px = riftLeft + 16 + (i / 4) * (riftRight - riftLeft - 32);
        const py = trampY - ((t * 44 + i * 24) % 92);
        ctx.beginPath();
        ctx.moveTo(px, py + 12);
        ctx.lineTo(px, py);
        ctx.stroke();
      }

      // Compute trampoline flex + cycle trajectory + plasma jet
      let dip = 0;
      let jetStrength = 0;
      let cxPos = rx + 26;
      let cyPos = rimY - 8;

      if (phase < 0.34) {
        const u = phase / 0.34;
        cxPos = rx + 18 + u * (riftMid - (rx + 18));
        cyPos = rimY - 8 + u * u * (trampY - (rimY - 8));
      } else if (phase < 0.54) {
        const u = (phase - 0.34) / 0.2;
        dip = Math.sin(u * Math.PI) * 26;
        cxPos = riftMid;
        cyPos = trampY - 6 + dip * 0.85;
      } else {
        const u = (phase - 0.54) / 0.46;
        dip = Math.exp(-u * 6) * Math.sin(u * 20) * -10;
        jetStrength = Math.max(0, 1 - u * 1.15);
        cxPos = riftMid + u * (riftRight - riftMid + 22);
        cyPos = trampY - 8 - Math.sin(Math.min(1, u * 1.2) * Math.PI * 0.62) * 112;
      }

      // Vertical Plasma Jet eruption column
      if (jetStrength > 0.04) {
        const jetW = 26 + jetStrength * 22;
        const jGrad = ctx.createLinearGradient(riftMid, trampY, riftMid, 30);
        jGrad.addColorStop(0, `rgba(255, 255, 255, ${(jetStrength * 0.85).toFixed(3)})`);
        jGrad.addColorStop(0.4, `rgba(44, 246, 255, ${(jetStrength * 0.65).toFixed(3)})`);
        jGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = jGrad;
        ctx.fillRect(riftMid - jetW * 0.5, 30, jetW, trampY - 30);

        // Expanding plasma shock rings
        for (let k = 0; k < 2; k++) {
          const ry = trampY - (1 - jetStrength) * 95 - k * 24;
          ctx.strokeStyle = `rgba(255, 217, 120, ${(jetStrength * 0.9).toFixed(3)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(riftMid, ry, 24 + (1 - jetStrength) * 18, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Deforming Abyss Trampoline Mesh
      ctx.strokeStyle = dip > 6 ? '#ffd978' : '#24ff9e';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(riftLeft, trampY);
      ctx.quadraticCurveTo(riftMid, trampY + dip * 1.5, riftRight, trampY);
      ctx.stroke();

      // Secondary mesh strand
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(riftLeft, trampY + 6);
      ctx.quadraticCurveTo(riftMid, trampY + 6 + dip * 1.3, riftRight, trampY + 6);
      ctx.stroke();

      // Cycle riding the trampoline & plasma jet
      ctx.save();
      ctx.translate(cxPos, cyPos);
      ctx.rotate(phase < 0.34 ? 0.55 : phase < 0.54 ? 0 : -0.95);
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = jetStrength > 0.2 ? '#ffffff' : '#2cf6ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-8, -6);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#ffd978';
      ctx.fillText('ABYSS TRAMPOLINE · PLASMA JET', rx + 8, 46);
    }
  }

  // -------------------------------------------------------------------------
  // CHAPTER 6: MODES & CO-OP — Light-Run Rings | Faction War | Crown | Wingmen
  // -------------------------------------------------------------------------
  private drawModesDiorama(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const pad = 10;
    const topY = 30;
    const gridW = (w - pad * 3) / 2;
    const gridH = (h - topY - pad * 2) / 2;

    const drawTile = (col: number, row: number, idx: number, title: string, accent: string) => {
      const tx = pad + col * (gridW + pad);
      const ty = topY + row * (gridH + pad);
      this.drawDioramaPanelFrame(
        ctx,
        tx,
        ty,
        gridW,
        gridH,
        title,
        accent,
        this.modeSpotlight === idx,
        8.5,
        13,
      );
      return { tx, ty, tw: gridW, th: gridH };
    };

    // 0: Light-Run 3D Checkpoint Rings
    {
      const { tx, ty, tw, th } = drawTile(0, 0, 0, 'LIGHT-RUN · 9-CP CIRCUIT', '#2cf6ff');
      const cy = ty + th * 0.58;
      const ringCount = 5;
      const racerU = (t * 0.48) % 1;
      const racerX = tx + 22 + racerU * (tw - 44);

      // Circuit spline
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.3)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tx + 16, cy);
      ctx.bezierCurveTo(tx + tw * 0.35, cy - 18, tx + tw * 0.65, cy + 18, tx + tw - 16, cy);
      ctx.stroke();

      for (let i = 0; i < ringCount; i++) {
        const u = (i + 0.5) / ringCount;
        const rx = tx + 24 + u * (tw - 48);
        const ry = cy + Math.sin(u * Math.PI * 2) * -8;
        const passed = racerX >= rx - 4;
        ctx.strokeStyle = passed ? '#ffbe2e' : '#2cf6ff';
        ctx.lineWidth = passed ? 2.1 : 1.5;
        ctx.beginPath();
        ctx.ellipse(rx, ry, 7, 16, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Racing cursor
      const racerY = cy + Math.sin(racerU * Math.PI * 2) * -8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(racerX + 7, racerY);
      ctx.lineTo(racerX - 5, racerY - 4);
      ctx.lineTo(racerX - 5, racerY + 4);
      ctx.closePath();
      ctx.fill();
    }

    // 1: Golden Prism Crown Sky-Beacon
    {
      const { tx, ty, tw, th } = drawTile(1, 0, 1, 'GOLDEN PRISM CROWN', '#ffbe2e');
      const cx = tx + tw * 0.5;
      const cy = ty + th * 0.62;

      const beam = ctx.createLinearGradient(cx, ty + th - 6, cx, ty + 16);
      beam.addColorStop(0, 'rgba(255, 190, 46, 0.38)');
      beam.addColorStop(1, 'transparent');
      ctx.fillStyle = beam;
      ctx.fillRect(cx - 18, ty + 16, 36, th - 22);

      // Pulsing capture rings
      const pulse = (t * 0.7) % 1;
      ctx.strokeStyle = `rgba(255, 190, 46, ${(1 - pulse).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12, 16 + pulse * 48, 5 + pulse * 10, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating Golden Prism Crown wireframe
      const bob = Math.sin(t * 3.2) * 3;
      ctx.save();
      ctx.translate(cx, cy - 4 + bob);
      ctx.fillStyle = 'rgba(255, 190, 46, 0.24)';
      ctx.strokeStyle = '#ffd978';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-16, 8);
      ctx.lineTo(-18, -8);
      ctx.lineTo(-7, -1);
      ctx.lineTo(0, -14);
      ctx.lineTo(7, -1);
      ctx.lineTo(18, -8);
      ctx.lineTo(16, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 2: Faction War 4-Bar Tug-of-War
    {
      const { tx, ty, tw } = drawTile(0, 1, 2, 'FACTION WAR · 4-BAR TUG-OF-WAR', '#ff3ea5');
      const factions = [
        { tag: 'ARC', col: '#2cf6ff', v: 0.28 + Math.sin(t * 1.1) * 0.08 },
        { tag: 'SEN', col: '#24ff9e', v: 0.26 + Math.cos(t * 1.3) * 0.07 },
        { tag: 'COR', col: '#ffbe2e', v: 0.24 + Math.sin(t * 0.9 + 2) * 0.06 },
        { tag: 'NUL', col: '#ff3ea5', v: 0.22 + Math.cos(t * 1.2 + 1) * 0.06 },
      ];
      const total = factions.reduce((acc, f) => acc + f.v, 0);
      const bx = tx + 10;
      const bw = tw - 20;
      const by = ty + 24;

      // Combined tug-of-war header strip
      let curX = bx;
      for (const f of factions) {
        const segW = (f.v / total) * bw;
        ctx.fillStyle = f.col;
        ctx.fillRect(curX, by, Math.max(2, segW - 2), 9);
        curX += segW;
      }

      // 4 crisp bars underneath
      const rowY = by + 16;
      const colW = (bw - 12) / 4;
      for (let i = 0; i < factions.length; i++) {
        const f = factions[i]!;
        const x0 = bx + i * (colW + 4);
        const pct = Math.round((f.v / total) * 100);
        ctx.font = '700 8px ui-monospace, monospace';
        ctx.fillStyle = f.col;
        ctx.fillText(`${f.tag} ${pct}%`, x0, rowY + 8);
        ctx.fillStyle = 'rgba(148, 200, 232, 0.14)';
        ctx.fillRect(x0, rowY + 13, colW, 5);
        ctx.fillStyle = f.col;
        ctx.fillRect(x0, rowY + 13, colW * Math.min(1, (f.v / total) * 2.4), 5);
      }
    }

    // 3: [AI] Wingman Orbit Rings & Co-op Formation
    {
      const { tx, ty, tw, th } = drawTile(1, 1, 3, '[AI] WINGMAN ESCORT ORBIT', '#24ff9e');
      const cx = tx + tw * 0.5;
      const cy = ty + th * 0.58;

      // Dashed escort orbit ring
      ctx.strokeStyle = 'rgba(36, 255, 158, 0.42)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 56, 20, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Player center chevron
      ctx.fillStyle = '#2cf6ff';
      ctx.beginPath();
      ctx.moveTo(cx + 8, cy);
      ctx.lineTo(cx - 6, cy - 5);
      ctx.lineTo(cx - 3, cy);
      ctx.lineTo(cx - 6, cy + 5);
      ctx.closePath();
      ctx.fill();

      // Two orbiting [AI] Wingmen with sync tether lines
      for (let k = 0; k < 2; k++) {
        const ang = t * 1.5 + k * Math.PI;
        const wx = cx + Math.cos(ang) * 56;
        const wy = cy + Math.sin(ang) * 20;

        ctx.strokeStyle = 'rgba(36, 255, 158, 0.34)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(wx, wy);
        ctx.stroke();

        ctx.fillStyle = '#24ff9e';
        ctx.beginPath();
        ctx.arc(wx, wy, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '700 8px ui-monospace, monospace';
        ctx.fillStyle = '#24ff9e';
        ctx.fillText('[AI]', wx + 6, wy + 3);
      }
    }
  }
}
