import { FACTION_DEFINITIONS } from '../factions/factionSystem.ts';
import {
  MAX_SAVE_NAME_LENGTH,
  sanitizeSaveName,
  type MorphFormId,
  type SaveSlotSummary,
  type SaveWriteResult,
  type SaveableGameMode,
} from '../persistence/saveStore.ts';
import { getDifficultyPreset } from '../player/difficulty.ts';
import type { GameMode } from '../player/types.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
} from './designTokens.ts';
import { BaseModalOverlay } from './baseModal.ts';

export type SaveFeedbackTone = 'cyan' | 'amber' | 'crimson';

export interface SaveLoadModalCallbacks {
  onClose(): void;
  onSaveManual(name: string, overwriteSlotId?: string): SaveWriteResult;
  onSaveAndReturnToTitle(name: string): SaveWriteResult;
  onLoadSlot(slotId: string): void;
  onDeleteSlot(slotId: string): void;
  onStartNewRun?(mode: SaveableGameMode): void;
  onUiInteract?(): void;
}

export interface SaveLoadModalState {
  inActiveRun: boolean;
  activeMode: GameMode;
  activeRunName: string;
  canSaveCurrentRun: boolean;
  lastAutosaveMs: number | null;
  nextAutosaveSec: number | null;
  normalSlots: readonly SaveSlotSummary[];
  rogueSlot: SaveSlotSummary | null;
  initialTab?: SaveableGameMode;
}

const SAVE_LOAD_MODAL_STYLE_ID = 'glow-save-load-modal-styles';
const DELETE_CONFIRM_TIMEOUT_MS = 4000;

const SAVE_LOAD_MODAL_CSS = /* css */ `
.gvec-sl-panel {
  width: min(720px, calc(100vw - 32px));
  max-height: min(640px, calc(100vh - 32px));
  display: flex;
  flex-direction: column;
  padding: 16px 20px 14px;
  box-sizing: border-box;
  gap: 10px;
}

.gvec-sl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-sl-title {
  font-family: var(--font-sans);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-shadow: 0 0 18px rgba(44, 246, 255, 0.45);
}

.gvec-sl-subtitle {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.17em;
  color: var(--gvec-text-dim);
  margin-top: 2px;
  text-transform: uppercase;
}

.gvec-sl-savebar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.08), rgba(6, 14, 28, 0.88) 58%);
  border: 1px solid rgba(44, 246, 255, 0.34);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-md);
  flex-shrink: 0;
}

.gvec-sl-savebar.is-rogue {
  background: linear-gradient(125deg, rgba(255, 159, 46, 0.12), rgba(14, 10, 22, 0.9) 58%);
  border-color: rgba(255, 159, 46, 0.48);
  border-left-color: var(--gvec-amber);
}

.gvec-sl-savebar.hidden,
.gvec-sl-sandbox-note.hidden,
.gvec-sl-feedback.hidden {
  display: none;
}

.gvec-sl-save-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.gvec-sl-panel .gvec-input {
  appearance: none;
  -webkit-appearance: none;
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  padding: 8px 11px;
  background: rgba(3, 8, 18, 0.92);
  border: 1px solid rgba(44, 246, 255, 0.38);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.12em;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.gvec-sl-panel .gvec-input::placeholder {
  color: rgba(148, 200, 232, 0.4);
  letter-spacing: 0.12em;
}

.gvec-sl-panel .gvec-input:focus {
  border-color: var(--gvec-cyan);
  background: rgba(5, 14, 28, 0.96);
  box-shadow: 0 0 14px rgba(44, 246, 255, 0.24), inset 0 0 10px rgba(44, 246, 255, 0.08);
}

.gvec-sl-save-btn {
  padding: 8px 13px;
  flex-shrink: 0;
  white-space: nowrap;
}

.gvec-sl-status-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-sl-rule-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  background: rgba(8, 22, 38, 0.86);
  border: 1px solid rgba(44, 246, 255, 0.42);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
}

.gvec-sl-rule-badge.amber {
  background: rgba(255, 159, 46, 0.16);
  border-color: rgba(255, 159, 46, 0.68);
  color: #ffd38c;
}

.gvec-sl-autosave-meta {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}

.gvec-sl-sandbox-note {
  padding: 9px 12px;
  background: linear-gradient(90deg, rgba(148, 200, 232, 0.1), rgba(6, 14, 28, 0.86) 62%);
  border: 1px solid rgba(148, 200, 232, 0.34);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.13em;
  color: rgba(214, 240, 255, 0.9);
  text-transform: uppercase;
  flex-shrink: 0;
}

.gvec-sl-feedback {
  padding: 7px 11px;
  background: rgba(5, 16, 30, 0.9);
  border: 1px solid rgba(44, 246, 255, 0.45);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
  flex-shrink: 0;
}

.gvec-sl-feedback.tone-amber {
  border-color: rgba(255, 159, 46, 0.56);
  border-left-color: var(--gvec-amber);
  color: #ffd592;
  background: rgba(24, 15, 6, 0.88);
}

.gvec-sl-feedback.tone-crimson {
  border-color: rgba(255, 58, 92, 0.62);
  border-left-color: var(--gvec-crimson);
  color: #ff9cb0;
  background: rgba(26, 7, 14, 0.9);
}

.gvec-sl-tabs-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
  flex-shrink: 0;
}

.gvec-sl-tabs {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gvec-sl-newrun-btn {
  padding: 7px 11px;
  font-size: 9.5px;
  letter-spacing: 0.13em;
  flex-shrink: 0;
  white-space: nowrap;
}

.gvec-sl-newrun-btn.hidden {
  display: none;
}

.gvec-sl-newrun-btn.confirm-armed {
  background: linear-gradient(180deg, rgba(255, 58, 92, 0.38), rgba(255, 32, 72, 0.18));
  border-color: var(--gvec-crimson);
  color: #ffffff;
  box-shadow: 0 0 14px rgba(255, 58, 92, 0.38);
}

.gvec-sl-tab {
  appearance: none;
  -webkit-appearance: none;
  padding: 8px 12px;
  background: rgba(8, 16, 30, 0.75);
  border: 1px solid rgba(148, 200, 232, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: all 0.14s ease;
}

.gvec-sl-tab:hover {
  border-color: rgba(44, 246, 255, 0.52);
  color: var(--gvec-text);
}

.gvec-sl-tab.active {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.24), rgba(44, 246, 255, 0.08));
  border-color: var(--gvec-cyan);
  color: #ffffff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.24);
}

.gvec-sl-tab.active.rogue-tab {
  background: linear-gradient(180deg, rgba(255, 159, 46, 0.26), rgba(255, 92, 46, 0.08));
  border-color: var(--gvec-amber);
  box-shadow: 0 0 12px rgba(255, 159, 46, 0.24);
}

.gvec-sl-list {
  flex: 1;
  min-height: 120px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 4px;
}

.gvec-sl-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  background: rgba(6, 14, 28, 0.84);
  border: 1px solid rgba(44, 246, 255, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  transition: border-color 0.14s ease, background 0.14s ease;
}

.gvec-sl-card:hover {
  border-color: rgba(44, 246, 255, 0.5);
  background: rgba(9, 20, 38, 0.9);
}

.gvec-sl-card.is-rogue {
  border-color: rgba(255, 159, 46, 0.42);
  border-left: 3px solid var(--gvec-amber);
}

.gvec-sl-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.gvec-sl-card-name-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
}

.gvec-sl-card-name {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--gvec-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 310px;
}

.gvec-sl-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}

.gvec-sl-pill-manual {
  background: rgba(44, 246, 255, 0.14);
  border: 1px solid rgba(44, 246, 255, 0.52);
  color: var(--gvec-cyan);
}

.gvec-sl-pill-auto {
  background: rgba(255, 159, 46, 0.16);
  border: 1px solid rgba(255, 159, 46, 0.62);
  color: #ffd38c;
}

.gvec-sl-pill-ironman {
  background: rgba(255, 58, 92, 0.16);
  border: 1px solid rgba(255, 58, 92, 0.62);
  color: #ff9ab0;
}

.gvec-sl-card-time {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
  flex-shrink: 0;
  text-transform: uppercase;
}

.gvec-sl-card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.gvec-sl-stats {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: rgba(206, 234, 250, 0.84);
  text-transform: uppercase;
}

.gvec-sl-stat-sep {
  color: rgba(148, 200, 232, 0.34);
}

.gvec-sl-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.gvec-sl-act-btn {
  padding: 5px 10px;
  font-size: 9.5px;
  letter-spacing: 0.13em;
}

.gvec-sl-act-btn.confirm-armed {
  background: linear-gradient(180deg, rgba(255, 58, 92, 0.38), rgba(255, 32, 72, 0.18));
  border-color: var(--gvec-crimson);
  color: #ffffff;
  box-shadow: 0 0 14px rgba(255, 58, 92, 0.38);
}

.gvec-sl-empty {
  padding: 24px 16px;
  text-align: center;
  background: rgba(5, 12, 24, 0.62);
  border: 1px dashed rgba(148, 200, 232, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.55;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}

.gvec-sl-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 9px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-sl-foot-hint {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.13em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}
`;

function encodeHtmlText(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Formats elapsed seconds into `MM:SS` (or `H:MM:SS` once >= 1 hour). */
export function formatPlaytime(elapsedSeconds: number): string {
  const safe = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? Math.floor(elapsedSeconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

/** Maps a `MorphFormId` to a crisp short label for archive cards. */
export function formatFormLabel(formId: MorphFormId): string {
  switch (formId) {
    case 'cycle':
      return 'CYCLE';
    case 'hover_prism':
      return 'PRISM';
    case 'delta_wing':
      return 'DELTA';
    case 'siege_monolith':
      return 'SIEGE';
  }
}

/** Formats a save timestamp into a deterministic relative or UTC clock label. */
export function formatSaveTimestamp(savedAtMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(savedAtMs) || savedAtMs <= 0) return 'UNKNOWN';
  const diffSec = Math.max(0, Math.floor((nowMs - savedAtMs) / 1000));
  if (diffSec < 45) return 'JUST NOW';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}M AGO`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}H AGO`;
  const d = new Date(savedAtMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Builds the autosave timer / last-autosave readout shown in the Save Current Run bar. */
export function formatAutosaveStatus(
  state: Pick<SaveLoadModalState, 'lastAutosaveMs' | 'nextAutosaveSec'>,
  nowMs: number = Date.now(),
): string {
  const parts: string[] = [];
  if (state.lastAutosaveMs !== null && state.lastAutosaveMs > 0) {
    parts.push(`LAST AUTO: ${formatSaveTimestamp(state.lastAutosaveMs, nowMs)}`);
  } else {
    parts.push('LAST AUTO: NONE');
  }
  if (state.nextAutosaveSec !== null && Number.isFinite(state.nextAutosaveSec)) {
    const secs = Math.max(0, Math.ceil(state.nextAutosaveSec));
    parts.push(`NEXT IN ${secs}S`);
  }
  return parts.join(' · ');
}

/** Converts a `SaveWriteResult` into an inline modal feedback message and tone. */
export function describeSaveWriteResult(
  result: SaveWriteResult,
  fallbackName: string,
): { message: string; tone: SaveFeedbackTone } {
  if (result.ok) {
    const name = result.slot?.name ?? fallbackName;
    if (result.prunedAutosave) {
      return {
        message: `SAVED "${name}" · PREVIOUS ROGUE AUTOSAVE REMOVED (IRONMAN 1-SLOT RULE)`,
        tone: 'amber',
      };
    }
    return {
      message: `ARCHIVE SAVED: "${name}"`,
      tone: 'cyan',
    };
  }

  switch (result.error) {
    case 'quota_exceeded':
      return {
        message: 'STORAGE QUOTA EXCEEDED — DELETE OLD SAVES TO FREE SPACE',
        tone: 'crimson',
      };
    case 'storage_unavailable':
      return {
        message: 'BROWSER STORAGE UNAVAILABLE — SAVE COULD NOT BE PERSISTED',
        tone: 'crimson',
      };
    default:
      return {
        message: 'SAVE FAILED — INVALID RUN SNAPSHOT',
        tone: 'crimson',
      };
  }
}

const DEFAULT_MODAL_STATE: SaveLoadModalState = {
  inActiveRun: false,
  activeMode: 'normal',
  activeRunName: '',
  canSaveCurrentRun: false,
  lastAutosaveMs: null,
  nextAutosaveSec: null,
  normalSlots: [],
  rogueSlot: null,
};

/**
 * Chamfered Glow Vector UI Save & Load Modal.
 * Zero default browser controls (`window.confirm` / `window.prompt` / native unstyled controls).
 * Designed to fit cleanly without clipping at both 1280×720 and 1024×768.
 */
export class SaveLoadModal {
  private readonly overlay: BaseModalOverlay;
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly callbacks: SaveLoadModalCallbacks;

  private state: SaveLoadModalState = DEFAULT_MODAL_STATE;
  private activeTab: SaveableGameMode = 'normal';
  private pendingDeleteSlotId: string | null = null;
  private deleteConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingNewRunConfirm = false;
  private newRunConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private feedbackText = '';
  private feedbackTone: SaveFeedbackTone = 'cyan';

  private saveBarEl: HTMLDivElement | null = null;
  private sandboxNoteEl: HTMLDivElement | null = null;
  private saveNameInputEl: HTMLInputElement | null = null;
  private saveNowBtnEl: HTMLButtonElement | null = null;
  private saveTitleBtnEl: HTMLButtonElement | null = null;
  private ruleBadgeEl: HTMLSpanElement | null = null;
  private autosaveMetaEl: HTMLSpanElement | null = null;
  private feedbackEl: HTMLDivElement | null = null;
  private tabNormalEl: HTMLButtonElement | null = null;
  private tabRogueEl: HTMLButtonElement | null = null;
  private newRunBtnEl: HTMLButtonElement | null = null;
  private slotListEl: HTMLDivElement | null = null;

  constructor(container: HTMLElement | null, callbacks: SaveLoadModalCallbacks) {
    this.callbacks = callbacks;

    this.overlay = new BaseModalOverlay(container, {
      ref: 'saveLoadModal',
      markup: this.buildMarkup(),
      styles: [
        [GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS],
        [SAVE_LOAD_MODAL_STYLE_ID, SAVE_LOAD_MODAL_CSS],
      ],
      interactOnBackdropClick: true,
      onUiInteract: callbacks.onUiInteract,
      onBeforeClose: () => {
        this.clearPendingDelete();
        this.clearPendingNewRun();
      },
      onClose: () => {
        this.callbacks.onClose();
      },
    });
    this.backdrop = this.overlay.backdrop;

    if (this.backdrop) {
      this.cacheElements();
      this.bindEvents();
      this.render();
    }
  }

  open(state: SaveLoadModalState): void {
    this.clearPendingDelete();
    this.clearPendingNewRun();
    this.feedbackText = '';
    this.state = this.cloneState(state);
    this.activeTab =
      state.initialTab ?? (state.activeMode === 'rogue' ? 'rogue' : 'normal');

    if (this.saveNameInputEl) {
      this.saveNameInputEl.value = state.activeRunName ?? '';
    }

    this.render();
    this.overlay.open();
  }

  close(): void {
    this.overlay.close();
  }

  isOpen(): boolean {
    return this.overlay.isOpen;
  }

  updateState(state: SaveLoadModalState): void {
    this.state = this.cloneState(state);
    if (
      this.saveNameInputEl &&
      typeof document !== 'undefined' &&
      document.activeElement !== this.saveNameInputEl &&
      !this.saveNameInputEl.value.trim() &&
      state.activeRunName
    ) {
      this.saveNameInputEl.value = state.activeRunName;
    }
    if (this.pendingDeleteSlotId && !this.hasSlotInState(this.pendingDeleteSlotId)) {
      this.clearPendingDelete();
    }
    if (this.pendingNewRunConfirm && !this.state.rogueSlot) {
      this.clearPendingNewRun();
    }
    this.render();
  }

  setFeedback(message: string, tone: SaveFeedbackTone = 'cyan'): void {
    this.feedbackText = message.trim();
    this.feedbackTone = tone;
    this.renderFeedback();
  }

  dispose(): void {
    this.clearPendingDelete();
    this.clearPendingNewRun();
    this.overlay.dispose();
  }

  private cloneState(state: SaveLoadModalState): SaveLoadModalState {
    return {
      ...state,
      normalSlots: [...state.normalSlots],
    };
  }

  private hasSlotInState(slotId: string): boolean {
    if (this.state.rogueSlot?.id === slotId) return true;
    return this.state.normalSlots.some((s) => s.id === slotId);
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-sl-panel" role="dialog" aria-label="Grid Archives Save and Load">
        <div class="gvec-sl-head">
          <div>
            <div class="gvec-sl-title">GRID ARCHIVES // SAVE &amp; LOAD</div>
            <div class="gvec-sl-subtitle">PERSISTENT RUN VAULT · NORMAL SLOTS &amp; ROGUE IRONMAN</div>
          </div>
          <button type="button" class="gvec-icon-btn" data-action="close" data-ref="saveCloseBtn">ESC ✕</button>
        </div>

        <div class="gvec-sl-savebar hidden" data-ref="saveBar">
          <div class="gvec-sl-save-row">
            <input
              type="text"
              maxlength="${MAX_SAVE_NAME_LENGTH}"
              autocomplete="off"
              spellcheck="false"
              class="gvec-input"
              data-ref="saveNameInput"
              placeholder="ENTER SAVE NAME..."
              aria-label="Save Name"
            />
            <button type="button" class="gvec-btn gvec-sl-save-btn" data-action="saveNow" data-ref="saveNowBtn">SAVE GAME</button>
            <button type="button" class="gvec-btn gvec-btn-ghost gvec-sl-save-btn" data-action="saveTitle" data-ref="saveTitleBtn">SAVE &amp; TITLE</button>
          </div>
          <div class="gvec-sl-status-strip">
            <span class="gvec-sl-rule-badge" data-ref="ruleBadge">AUTOSAVE EVERY 45S · UP TO 12 NAMED SLOTS</span>
            <span class="gvec-sl-autosave-meta" data-ref="autosaveMeta">LAST AUTO: NONE</span>
          </div>
        </div>

        <div class="gvec-sl-sandbox-note hidden" data-ref="sandboxNote">
          SANDBOX MODE IS FREE-PLAY — SWITCH TO NORMAL OR ROGUE TO SAVE RUNS
        </div>

        <div class="gvec-sl-feedback hidden" data-ref="saveFeedback" role="status"></div>

        <div class="gvec-sl-tabs-row">
          <div class="gvec-sl-tabs" role="tablist">
            <button type="button" class="gvec-sl-tab active" data-tab="normal" data-ref="tabNormal" role="tab">NORMAL SAVES (0)</button>
            <button type="button" class="gvec-sl-tab rogue-tab" data-tab="rogue" data-ref="tabRogue" role="tab">ROGUE IRONMAN (0/1)</button>
          </div>
          <button type="button" class="gvec-btn gvec-btn-ghost gvec-sl-newrun-btn hidden" data-action="newRun" data-ref="newRunBtn">+ NEW RUN</button>
        </div>

        <div class="gvec-sl-list gvec-scroll" data-ref="slotList"></div>

        <div class="gvec-sl-foot">
          <span class="gvec-sl-foot-hint">CLICK DELETE TWICE TO CONFIRM · ROGUE LOADS CONSUME IRONMAN SLOT</span>
          <button type="button" class="gvec-btn gvec-btn-ghost" style="padding:7px 14px;" data-action="close">CLOSE [ESC]</button>
        </div>
      </div>
    `;
  }

  private cacheElements(): void {
    const root = this.backdrop;
    if (!root) return;
    this.saveBarEl = root.querySelector('[data-ref="saveBar"]');
    this.sandboxNoteEl = root.querySelector('[data-ref="sandboxNote"]');
    this.saveNameInputEl = root.querySelector('[data-ref="saveNameInput"]');
    this.saveNowBtnEl = root.querySelector('[data-ref="saveNowBtn"]');
    this.saveTitleBtnEl = root.querySelector('[data-ref="saveTitleBtn"]');
    this.ruleBadgeEl = root.querySelector('[data-ref="ruleBadge"]');
    this.autosaveMetaEl = root.querySelector('[data-ref="autosaveMeta"]');
    this.feedbackEl = root.querySelector('[data-ref="saveFeedback"]');
    this.tabNormalEl = root.querySelector('[data-ref="tabNormal"]');
    this.tabRogueEl = root.querySelector('[data-ref="tabRogue"]');
    this.newRunBtnEl = root.querySelector('[data-ref="newRunBtn"]');
    this.slotListEl = root.querySelector('[data-ref="slotList"]');
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    root.addEventListener('click', (ev) => {
      if (ev.target === root) return;

      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const slotBtn = target.closest<HTMLButtonElement>('[data-slot-action]');
      if (slotBtn) {
        this.clearPendingNewRun();
        const slotAction = slotBtn.dataset['slotAction'];
        const slotId = slotBtn.dataset['slotId'];
        if (!slotAction || !slotId) return;
        this.callbacks.onUiInteract?.();
        this.handleSlotAction(slotAction, slotId);
        return;
      }

      // Clicking anywhere other than a delete button cancels pending delete confirmation
      if (this.pendingDeleteSlotId) {
        this.clearPendingDelete();
        this.renderSlotList();
      }

      const tabBtn = target.closest<HTMLButtonElement>('[data-tab]');
      if (tabBtn) {
        const tab = tabBtn.dataset['tab'];
        if (tab === 'normal' || tab === 'rogue') {
          this.activeTab = tab;
          this.clearPendingNewRun();
          this.callbacks.onUiInteract?.();
          this.renderTabs();
          this.renderSlotList();
        }
        return;
      }

      const actionBtn = target.closest<HTMLElement>('[data-action]');
      const action = actionBtn?.dataset['action'];
      if (!action) {
        if (this.pendingNewRunConfirm) {
          this.clearPendingNewRun();
          this.renderTabs();
        }
        return;
      }

      if (action !== 'newRun' && this.pendingNewRunConfirm) {
        this.clearPendingNewRun();
        this.renderTabs();
      }

      this.callbacks.onUiInteract?.();
      switch (action) {
        case 'close':
          this.close();
          break;
        case 'saveNow':
          this.commitSave(false);
          break;
        case 'saveTitle':
          this.commitSave(true);
          break;
        case 'newRun':
          this.handleNewRunClick();
          break;
      }
    });

    this.saveNameInputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.close();
        return;
      }
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.callbacks.onUiInteract?.();
        this.commitSave(false);
      }
    });
  }

  private resolveInputSaveName(): string {
    const fallback = this.state.activeMode === 'rogue' ? 'IRONMAN RUN' : 'GRID RUN';
    const raw = this.saveNameInputEl?.value ?? this.state.activeRunName ?? '';
    return sanitizeSaveName(raw, fallback);
  }

  private commitSave(returnToTitle: boolean, overwriteSlotId?: string): void {
    if (!this.state.canSaveCurrentRun) return;
    const name = this.resolveInputSaveName();
    if (this.saveNameInputEl) {
      this.saveNameInputEl.value = name;
    }
    const result = returnToTitle
      ? this.callbacks.onSaveAndReturnToTitle(name)
      : this.callbacks.onSaveManual(name, overwriteSlotId);
    const fb = describeSaveWriteResult(result, name);
    this.setFeedback(fb.message, fb.tone);
  }

  private handleNewRunClick(): void {
    if (!this.callbacks.onStartNewRun) return;
    if (this.activeTab === 'rogue' && this.state.rogueSlot !== null && !this.pendingNewRunConfirm) {
      this.pendingNewRunConfirm = true;
      this.newRunConfirmTimer = setTimeout(() => {
        this.pendingNewRunConfirm = false;
        this.newRunConfirmTimer = null;
        this.renderTabs();
      }, DELETE_CONFIRM_TIMEOUT_MS);
      this.setFeedback('CLICK AGAIN TO START FRESH IRONMAN RUN (WIPES SAVED ROGUE SLOT)', 'amber');
      this.renderTabs();
      return;
    }
    this.clearPendingNewRun();
    const targetMode = this.activeTab;
    this.callbacks.onStartNewRun(targetMode);
  }

  private clearPendingNewRun(): void {
    if (this.newRunConfirmTimer !== null) {
      clearTimeout(this.newRunConfirmTimer);
      this.newRunConfirmTimer = null;
    }
    this.pendingNewRunConfirm = false;
  }

  private handleSlotAction(action: string, slotId: string): void {
    if (action === 'delete') {
      if (this.pendingDeleteSlotId === slotId) {
        this.clearPendingDelete();
        this.callbacks.onDeleteSlot(slotId);
        this.setFeedback('ARCHIVE DELETED', 'amber');
      } else {
        this.armDeleteConfirm(slotId);
      }
      return;
    }

    this.clearPendingDelete();
    if (action === 'load') {
      this.callbacks.onLoadSlot(slotId);
    } else if (action === 'overwrite') {
      this.commitSave(false, slotId);
    }
  }

  private armDeleteConfirm(slotId: string): void {
    this.clearPendingDelete();
    this.pendingDeleteSlotId = slotId;
    this.deleteConfirmTimer = setTimeout(() => {
      this.pendingDeleteSlotId = null;
      this.deleteConfirmTimer = null;
      this.renderSlotList();
    }, DELETE_CONFIRM_TIMEOUT_MS);
    this.renderSlotList();
  }

  private clearPendingDelete(): void {
    if (this.deleteConfirmTimer !== null) {
      clearTimeout(this.deleteConfirmTimer);
      this.deleteConfirmTimer = null;
    }
    this.pendingDeleteSlotId = null;
  }

  private render(): void {
    if (!this.backdrop) return;
    const s = this.state;

    const showSaveBar = s.canSaveCurrentRun && (s.activeMode === 'normal' || s.activeMode === 'rogue');
    const showSandboxNote = s.inActiveRun && s.activeMode === 'sandbox';

    if (this.saveBarEl) {
      this.saveBarEl.classList.toggle('hidden', !showSaveBar);
      this.saveBarEl.classList.toggle('is-rogue', s.activeMode === 'rogue');
    }
    if (this.sandboxNoteEl) {
      this.sandboxNoteEl.classList.toggle('hidden', !showSandboxNote);
    }
    if (this.saveNowBtnEl) {
      this.saveNowBtnEl.disabled = !showSaveBar;
    }
    if (this.saveTitleBtnEl) {
      this.saveTitleBtnEl.disabled = !showSaveBar;
    }

    if (showSaveBar) {
      if (this.ruleBadgeEl) {
        const isRogue = s.activeMode === 'rogue';
        this.ruleBadgeEl.textContent = isRogue
          ? 'IRONMAN: 1 ACTIVE SAVE ONLY · MANUAL SAVE REMOVES AUTOSAVE'
          : 'AUTOSAVE EVERY 45S · UP TO 12 NAMED SLOTS';
        this.ruleBadgeEl.classList.toggle('amber', isRogue);
      }
      if (this.autosaveMetaEl) {
        this.autosaveMetaEl.textContent = formatAutosaveStatus(s);
      }
    }

    this.renderFeedback();
    this.renderTabs();
    this.renderSlotList();
  }

  private renderFeedback(): void {
    if (!this.feedbackEl) return;
    const hasText = this.feedbackText.length > 0;
    this.feedbackEl.classList.toggle('hidden', !hasText);
    this.feedbackEl.classList.toggle('tone-amber', this.feedbackTone === 'amber');
    this.feedbackEl.classList.toggle('tone-crimson', this.feedbackTone === 'crimson');
    this.feedbackEl.textContent = this.feedbackText;
  }

  private renderTabs(): void {
    const normalCount = this.state.normalSlots.length;
    const rogueCount = this.state.rogueSlot ? 1 : 0;

    if (this.tabNormalEl) {
      this.tabNormalEl.textContent = `NORMAL SAVES (${normalCount})`;
      this.tabNormalEl.classList.toggle('active', this.activeTab === 'normal');
      this.tabNormalEl.setAttribute('aria-selected', String(this.activeTab === 'normal'));
    }
    if (this.tabRogueEl) {
      this.tabRogueEl.textContent = `ROGUE IRONMAN (${rogueCount}/1)`;
      this.tabRogueEl.classList.toggle('active', this.activeTab === 'rogue');
      this.tabRogueEl.setAttribute('aria-selected', String(this.activeTab === 'rogue'));
    }
    if (this.newRunBtnEl) {
      const hasHandler = typeof this.callbacks.onStartNewRun === 'function';
      this.newRunBtnEl.classList.toggle('hidden', !hasHandler);
      const armed = this.pendingNewRunConfirm && this.activeTab === 'rogue';
      this.newRunBtnEl.classList.toggle('confirm-armed', armed);
      this.newRunBtnEl.textContent = armed ? 'CONFIRM NEW RUN' : '+ NEW RUN';
    }
  }

  private renderSlotList(): void {
    if (!this.slotListEl) return;
    const slots: readonly SaveSlotSummary[] =
      this.activeTab === 'normal'
        ? this.state.normalSlots
        : this.state.rogueSlot
          ? [this.state.rogueSlot]
          : [];

    if (slots.length === 0) {
      this.slotListEl.innerHTML =
        this.activeTab === 'normal'
          ? '<div class="gvec-sl-empty">NO NORMAL ARCHIVES FOUND<br/>ENTER A RUN IN NORMAL MODE TO CREATE UP TO 12 NAMED SAVES + 1 LIVE AUTOSAVE.</div>'
          : '<div class="gvec-sl-empty">NO ACTIVE ROGUE IRONMAN ARCHIVE<br/>ROGUE MODE ALLOWS AT MOST 1 ACTIVE SAVE — LOADING CONSUMES IT TO PRESERVE IRONMAN STAKES.</div>';
      return;
    }

    const nowMs = Date.now();
    this.slotListEl.innerHTML = slots
      .map((slot) => this.renderSlotCard(slot, nowMs))
      .join('');
  }

  private renderSlotCard(slot: SaveSlotSummary, nowMs: number): string {
    const isRogue = slot.mode === 'rogue';
    const isAuto = slot.kind === 'autosave';
    const showOverwrite =
      this.state.canSaveCurrentRun &&
      this.state.activeMode === 'normal' &&
      slot.mode === 'normal' &&
      slot.kind === 'manual';
    const isDeleteArmed = this.pendingDeleteSlotId === slot.id;
    const escapedId = encodeHtmlText(slot.id);
    const loadLabel = isRogue ? 'RESUME IRONMAN' : 'LOAD';
    const integrityPct = Math.round(slot.integrity);
    const quantaInt = Math.floor(slot.quanta);

    const diffPill =
      slot.difficulty && slot.difficulty !== 'standard'
        ? (() => {
            const p = getDifficultyPreset(slot.difficulty);
            return `<span class="gvec-sl-pill" style="background:rgba(10,18,34,0.86);border:1px solid ${p.accentColor};color:${p.accentColor};">${p.label}</span>`;
          })()
        : '';
    const allegiancePill = slot.allegianceFaction
      ? (() => {
          const def = FACTION_DEFINITIONS[slot.allegianceFaction];
          return `<span class="gvec-sl-pill" style="background:rgba(10,18,34,0.82);border:1px solid ${def.cssColor};color:${def.cssColor};">&#9733; ${def.shortCode}</span>`;
        })()
      : '';

    const pills = [
      `<span class="gvec-sl-pill ${isAuto ? 'gvec-sl-pill-auto' : 'gvec-sl-pill-manual'}">${isAuto ? 'AUTOSAVE' : 'MANUAL'}</span>`,
      isRogue ? '<span class="gvec-sl-pill gvec-sl-pill-ironman">IRONMAN</span>' : '',
      diffPill,
      allegiancePill,
    ].join('');

    const overwriteBtn = showOverwrite
      ? `<button type="button" class="gvec-btn gvec-btn-ghost gvec-sl-act-btn" data-slot-action="overwrite" data-slot-id="${escapedId}">OVERWRITE</button>`
      : '';

    return /* html */ `
      <div class="gvec-sl-card${isRogue ? ' is-rogue' : ''}" data-slot-card="${escapedId}">
        <div class="gvec-sl-card-top">
          <div class="gvec-sl-card-name-wrap">
            <span class="gvec-sl-card-name">${encodeHtmlText(slot.name)}</span>
            ${pills}
          </div>
          <span class="gvec-sl-card-time">${encodeHtmlText(formatSaveTimestamp(slot.savedAtMs, nowMs))}</span>
        </div>
        <div class="gvec-sl-card-meta">
          <div class="gvec-sl-stats">
            <span>${encodeHtmlText(slot.biomeLabel)}</span>
            <span class="gvec-sl-stat-sep">·</span>
            <span>${formatFormLabel(slot.activeFormId)}</span>
            <span class="gvec-sl-stat-sep">·</span>
            <span>${slot.unlockedCount}/4 FORMS</span>
            <span class="gvec-sl-stat-sep">·</span>
            <span>${quantaInt} Q</span>
            <span class="gvec-sl-stat-sep">·</span>
            <span>${integrityPct}% HP</span>
            <span class="gvec-sl-stat-sep">·</span>
            <span>${formatPlaytime(slot.elapsedSeconds)}</span>${
              slot.worldSeed && slot.worldSeed > 0
                ? `\n            <span class="gvec-sl-stat-sep">·</span>\n            <span>SEED #${Math.trunc(slot.worldSeed)}</span>`
                : ''
            }
          </div>
          <div class="gvec-sl-actions">
            <button type="button" class="gvec-btn gvec-sl-act-btn" data-slot-action="load" data-slot-id="${escapedId}">${loadLabel}</button>
            ${overwriteBtn}
            <button type="button" class="gvec-btn gvec-btn-danger gvec-sl-act-btn${isDeleteArmed ? ' confirm-armed' : ''}" data-slot-action="delete" data-slot-id="${escapedId}">${isDeleteArmed ? 'CONFIRM DELETE' : 'DELETE'}</button>
          </div>
        </div>
      </div>
    `;
  }
}
