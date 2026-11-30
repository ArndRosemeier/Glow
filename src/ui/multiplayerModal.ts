import type { FactionId } from '../factions/index.ts';
import {
  buildInviteUrl,
  MAX_CALLSIGN_LENGTH,
  normalizeRoomCode,
  sanitizeCallsign,
} from '../net/config.ts';
import type { RoomSummary } from '../net/gamehub.ts';
import type { MatchModeId } from '../net/protocol.ts';
import {
  parseGlowRoomMeta,
  type NetConnectionStatus,
  type RemotePilotSummary,
} from '../net/session.ts';
import type { GameMode } from '../player/types.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export interface MatchSelectionConfig {
  readonly matchMode: MatchModeId;
  readonly aiPilotCount: number;
  readonly pvpSparring: boolean;
  readonly laps: 1 | 2 | 3;
  readonly pledgedFactionId: FactionId;
}

export interface MultiplayerModalViewState {
  readonly status: NetConnectionStatus;
  readonly configured: boolean;
  readonly callsign: string;
  readonly roomCode: string | null;
  readonly roomName: string | null;
  readonly roomMode: GameMode | null;
  readonly isHost: boolean;
  readonly roster: readonly RemotePilotSummary[];
  readonly lobbyRooms: readonly RoomSummary[];
  readonly errorMessage?: string | null;
  readonly inviteUrl?: string | null;
  readonly matchMode?: MatchModeId;
  readonly aiPilotCount?: number;
  readonly pvpSparring?: boolean;
  readonly lightRunLaps?: 1 | 2 | 3;
  readonly pledgedFactionId?: FactionId;
}

export interface MultiplayerModalCallbacks {
  onCallsignChange?: (callsign: string) => void;
  onCreateRoom?: (opts: {
    name: string;
    isPublic: boolean;
    mode: GameMode;
    matchMode: MatchModeId;
    aiPilotCount: number;
    pvpSparring: boolean;
    laps: 1 | 2 | 3;
    pledgedFactionId: FactionId;
  }) => void;
  onApplyMatchConfig?: (config: MatchSelectionConfig) => void;
  onJoinRoom?: (roomCode: string) => void;
  onLeaveRoom?: () => void;
  onRefreshLobby?: () => void;
  onCopyInviteLink?: (roomCode: string, inviteUrl: string) => void;
  onClose?: () => void;
  onUiInteract?: () => void;
}

const MULTIPLAYER_MODAL_STYLE_ID = 'glow-multiplayer-modal-styles';

const MULTIPLAYER_MODAL_CSS = /* css */ `
.gvec-mp-panel {
  width: min(860px, 94vw);
  max-height: min(650px, 90vh);
  display: flex;
  flex-direction: column;
  padding: 16px 22px 14px;
}

.gvec-mp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-mp-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.gvec-mp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 6px 4px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gvec-mp-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  background: linear-gradient(90deg, rgba(255, 190, 46, 0.12), rgba(6, 14, 28, 0.86) 55%);
  border: 1px solid rgba(255, 190, 46, 0.52);
  border-left: 3px solid var(--gvec-gold);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.13em;
  color: #ffe29a;
  text-transform: uppercase;
}

.gvec-mp-banner.hidden,
.gvec-mp-error.hidden,
.gvec-mp-connected.hidden {
  display: none;
}

.gvec-mp-error {
  padding: 8px 12px;
  background: linear-gradient(90deg, rgba(255, 58, 92, 0.16), rgba(16, 6, 18, 0.86) 60%);
  border: 1px solid rgba(255, 58, 92, 0.56);
  border-left: 3px solid var(--gvec-crimson);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.11em;
  color: #ff9cb0;
}

.gvec-mp-connected {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  background: linear-gradient(120deg, rgba(44, 246, 255, 0.1), rgba(5, 12, 24, 0.9) 55%);
  border: 1px solid rgba(44, 246, 255, 0.56);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-md);
  box-shadow: inset 0 0 22px rgba(44, 246, 255, 0.08);
}

.gvec-mp-connected-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.gvec-mp-code-block {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.gvec-mp-room-code {
  font-family: var(--font-mono);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.24em;
  color: var(--gvec-cyan);
  text-shadow: 0 0 14px rgba(44, 246, 255, 0.52);
}

.gvec-mp-connected-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-mp-roster {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.gvec-mp-pilot-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  background: rgba(6, 16, 30, 0.86);
  border: 1px solid rgba(44, 246, 255, 0.3);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--gvec-text);
}

.gvec-mp-pilot-chip.is-host {
  border-color: rgba(255, 190, 46, 0.65);
}

.gvec-mp-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

@media (max-width: 760px) {
  .gvec-mp-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.gvec-mp-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.gvec-mp-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 14px;
  background: rgba(6, 14, 28, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.24);
  clip-path: var(--gvec-chamfer-md);
}

.gvec-mp-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.gvec-mp-card-title {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--gvec-cyan);
}

.gvec-mp-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gvec-mp-field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.gvec-mp-label {
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--gvec-text-dim);
}

/* Custom Chamfered Obsidian Vector Text Input (zero default web look) */
.gvec-input {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 11px;
  background: rgba(3, 8, 18, 0.92);
  border: 1px solid rgba(44, 246, 255, 0.36);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.12em;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.gvec-input::placeholder {
  color: rgba(148, 200, 232, 0.38);
  letter-spacing: 0.12em;
}

.gvec-input:focus {
  border-color: var(--gvec-cyan);
  background: rgba(5, 14, 28, 0.96);
  box-shadow: 0 0 14px rgba(44, 246, 255, 0.24), inset 0 0 10px rgba(44, 246, 255, 0.08);
}

.gvec-input:disabled {
  opacity: 0.45;
  cursor: default;
}

.gvec-input-code {
  text-transform: uppercase;
  letter-spacing: 0.24em;
  font-weight: 700;
}

.gvec-mp-join-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.gvec-mp-rooms {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 205px;
  overflow-y: auto;
  padding-right: 3px;
}

.gvec-mp-room-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: rgba(4, 11, 22, 0.85);
  border: 1px solid rgba(148, 200, 232, 0.2);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-mp-room-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.gvec-mp-room-name {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.09em;
  color: var(--gvec-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-mp-room-sub {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}

.gvec-mp-empty {
  padding: 14px 10px;
  text-align: center;
  border: 1px dashed rgba(148, 200, 232, 0.22);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}

.gvec-mp-match-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 14px;
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.08), rgba(6, 14, 28, 0.86) 58%);
  border: 1px solid rgba(44, 246, 255, 0.36);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-md);
}

.gvec-mp-match-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
}

.gvec-mp-mode-blurb {
  padding: 5px 10px;
  background: rgba(3, 10, 22, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.22);
  border-left: 2px solid var(--blurb-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  line-height: 1.42;
  letter-spacing: 0.06em;
  color: rgba(214, 240, 255, 0.9);
}

.gvec-mp-context-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 200, 232, 0.12);
}

.gvec-mp-context-slot.hidden {
  display: none;
}

.gvec-mp-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-mp-foot-hint {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.14em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}
`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusPillLabel(status: NetConnectionStatus, configured: boolean): string {
  if (!configured) return 'SOLO OFFLINE';
  switch (status) {
    case 'in_room':
      return 'GRID LINKED';
    case 'connected':
      return 'HUB ONLINE';
    case 'connecting':
      return 'LINKING...';
    case 'error':
      return 'LINK ERROR';
    case 'offline':
      return 'OFFLINE';
  }
}

const MATCH_MODE_BLURBS: Readonly<Record<MatchModeId, { text: string; accent: string }>> = {
  free_roam: {
    text: 'FREE ROAM · Explore the open frontier, demolish faction towers, sync [E] Escort Wingmen, or toggle non-lethal PvP Sparring.',
    accent: '#24ff9e',
  },
  light_run: {
    text: 'LIGHT RUN · Race 9 glowing rings through Bore Tunnels, Sky-Viaducts & the 208m Halo Ring. Morph freely [1–4] — [3] Delta Wing for high gates!',
    accent: '#2cf6ff',
  },
  faction_war: {
    text: 'FACTION WAR · Pledge a faction (5 min / 500 PTS): Silence rival Relay Gates (+60), Overcharge allied Builders (+20), shatter rival towers (+10).',
    accent: '#ff3ea5',
  },
  prism_crown: {
    text: 'PRISM CROWN · Grab the Golden Prism Crown ahead (+6 PTS/S at >35 m/s, first to 180). Shoot carriers — Mirror Bank-Shots knock it loose in 1 hit!',
    accent: '#ffbe2e',
  },
};

const DEFAULT_VIEW_STATE: MultiplayerModalViewState = {
  status: 'offline',
  configured: false,
  callsign: 'GRID-PILOT-7A4F',
  roomCode: null,
  roomName: null,
  roomMode: null,
  isHost: false,
  roster: [],
  lobbyRooms: [],
  errorMessage: null,
  inviteUrl: null,
};

/**
 * Vector-styled Multiplayer Lobby Modal strictly following the Glow Design Language
 * (chamfered obsidian glass, segmented pills, custom `.gvec-input` controls — zero default web look).
 * Safe no-op in headless Node test environments.
 */
export class MultiplayerModal {
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly callbacks: MultiplayerModalCallbacks;

  private _open = false;
  private state: MultiplayerModalViewState = DEFAULT_VIEW_STATE;
  private createPublic = true;
  private createMode: GameMode = 'normal';
  private selectedMatchMode: MatchModeId = 'free_roam';
  private selectedAiPilotCount = 2;
  private selectedPvpSparring = false;
  private selectedLaps: 1 | 2 | 3 = 2;
  private selectedPledgedFaction: FactionId = 'weavers';
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  private statusBadgeEl: HTMLSpanElement | null = null;
  private offlineBannerEl: HTMLDivElement | null = null;
  private errorBannerEl: HTMLDivElement | null = null;
  private connectedBannerEl: HTMLDivElement | null = null;
  private connectedCodeEl: HTMLSpanElement | null = null;
  private connectedNameEl: HTMLSpanElement | null = null;
  private connectedRoleEl: HTMLSpanElement | null = null;
  private connectedModeEl: HTMLSpanElement | null = null;
  private rosterContainerEl: HTMLDivElement | null = null;
  private copyInviteBtnEl: HTMLButtonElement | null = null;

  private callsignInputEl: HTMLInputElement | null = null;
  private roomNameInputEl: HTMLInputElement | null = null;
  private joinCodeInputEl: HTMLInputElement | null = null;
  private createBtnEl: HTMLButtonElement | null = null;
  private joinBtnEl: HTMLButtonElement | null = null;
  private refreshBtnEl: HTMLButtonElement | null = null;
  private applyMatchBtnEl: HTMLButtonElement | null = null;
  private modeBlurbEl: HTMLDivElement | null = null;
  private contextFreeRoamEl: HTMLDivElement | null = null;
  private contextLightRunEl: HTMLDivElement | null = null;
  private contextFactionWarEl: HTMLDivElement | null = null;
  private contextPrismCrownEl: HTMLDivElement | null = null;
  private lobbyListEl: HTMLDivElement | null = null;

  constructor(
    container: HTMLElement | null,
    callbacks: MultiplayerModalCallbacks = {},
    initialState?: Partial<MultiplayerModalViewState>,
  ) {
    this.callbacks = callbacks;
    if (initialState) {
      this.state = { ...DEFAULT_VIEW_STATE, ...initialState };
      this.adoptMatchDefaultsFromState(this.state);
    }

    if (typeof document !== 'undefined' && container) {
      injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
      injectStyleOnce(MULTIPLAYER_MODAL_STYLE_ID, MULTIPLAYER_MODAL_CSS);

      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = 'multiplayerModal';
      backdrop.innerHTML = this.buildMarkup();
      container.appendChild(backdrop);
      this.backdrop = backdrop;

      this.cacheElements();
      this.bindEvents();
      this.renderState();
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  getState(): Readonly<MultiplayerModalViewState> {
    return this.state;
  }

  open(): void {
    this._open = true;
    this.adoptMatchDefaultsFromState(this.state);
    this.renderState();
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

  setState(viewState: MultiplayerModalViewState): void {
    this.state = {
      ...viewState,
      roster: [...viewState.roster],
      lobbyRooms: [...viewState.lobbyRooms],
    };
    if (!this._open) {
      this.adoptMatchDefaultsFromState(this.state);
    }
    this.renderState();
  }

  dispose(): void {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    this._open = false;
    this.backdrop?.remove();
  }

  private adoptMatchDefaultsFromState(viewState: MultiplayerModalViewState): void {
    if (viewState.matchMode !== undefined) this.selectedMatchMode = viewState.matchMode;
    if (viewState.aiPilotCount !== undefined) this.selectedAiPilotCount = viewState.aiPilotCount;
    if (viewState.pvpSparring !== undefined) this.selectedPvpSparring = viewState.pvpSparring;
    if (viewState.lightRunLaps !== undefined) this.selectedLaps = viewState.lightRunLaps;
    if (viewState.pledgedFactionId !== undefined) {
      this.selectedPledgedFaction = viewState.pledgedFactionId;
    }
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-mp-panel" role="dialog" aria-label="Multiplayer & Match Modes">
        <div class="gvec-mp-head">
          <div>
            <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.24em;text-shadow:0 0 18px rgba(44,246,255,0.45);">MULTIPLAYER &amp; MATCH MODES</div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.18em;color:var(--gvec-text-dim);margin-top:2px;">4 ARENA MODES · 0–6 AUTONOMOUS AI PILOTS · LIVE CO-OP GRID</div>
          </div>
          <div class="gvec-mp-head-right">
            <span class="gvec-badge" data-ref="statusBadge">SOLO OFFLINE</span>
            <button type="button" class="gvec-icon-btn" data-action="close">ESC ✕</button>
          </div>
        </div>

        <div class="gvec-mp-body gvec-scroll">
          <div class="gvec-mp-banner hidden" data-ref="offlineBanner">
            <span>SOLO AI &amp; MATCH MODES READY OFFLINE · SET VITE_GAMEHUB_KEY FOR LIVE CO-OP</span>
            <span class="gvec-badge gvec-badge-latest">SOLO</span>
          </div>

          <div class="gvec-mp-error hidden" data-ref="errorBanner"></div>

          <div class="gvec-mp-connected hidden" data-ref="connectedBanner">
            <div class="gvec-mp-connected-top">
              <div class="gvec-mp-code-block">
                <span class="gvec-mp-label">ROOM CODE</span>
                <span class="gvec-mp-room-code" data-ref="connectedCode">------</span>
                <span class="gvec-badge gvec-badge-latest" data-ref="connectedRole">SYNCED</span>
                <span class="gvec-badge" data-ref="connectedMode">NORMAL</span>
                <span class="gvec-mp-room-sub" data-ref="connectedName"></span>
              </div>
              <div class="gvec-mp-connected-actions">
                <button type="button" class="gvec-btn" style="padding:7px 12px;" data-action="copyInvite" data-ref="copyInviteBtn">COPY INVITE LINK</button>
                <button type="button" class="gvec-btn gvec-btn-danger" style="padding:7px 12px;" data-action="leaveRoom">LEAVE ROOM</button>
              </div>
            </div>
            <div class="gvec-mp-roster" data-ref="rosterContainer"></div>
          </div>

          <div class="gvec-mp-match-card">
            <div class="gvec-mp-card-head">
              <span class="gvec-mp-card-title">Match Mode &amp; AI Pilots</span>
              <span class="gvec-mp-label">SOLO OFFLINE OR LIVE HOST</span>
            </div>
            <div class="gvec-mp-match-controls">
              <div class="gvec-seg-group" data-seg="matchMode">
                <button type="button" class="gvec-seg-btn active" data-val="free_roam">Free Roam</button>
                <button type="button" class="gvec-seg-btn" data-val="light_run">Light Run</button>
                <button type="button" class="gvec-seg-btn" data-val="faction_war">Faction War</button>
                <button type="button" class="gvec-seg-btn" data-val="prism_crown">Prism Crown</button>
              </div>
              <div class="gvec-mp-field-row" style="gap:8px;">
                <span class="gvec-mp-label">AI Pilots</span>
                <div class="gvec-seg-group" data-seg="aiPilotCount">
                  <button type="button" class="gvec-seg-btn" data-val="0">0</button>
                  <button type="button" class="gvec-seg-btn active" data-val="2">2</button>
                  <button type="button" class="gvec-seg-btn" data-val="4">4</button>
                  <button type="button" class="gvec-seg-btn" data-val="6">6</button>
                </div>
              </div>
            </div>

            <div class="gvec-mp-mode-blurb" data-ref="modeBlurb"></div>

            <div class="gvec-mp-context-row">
              <div class="gvec-mp-field-row gvec-mp-context-slot" data-ref="contextFreeRoam">
                <span class="gvec-mp-label">PvP Sparring</span>
                <div class="gvec-seg-group" data-seg="pvpSparring">
                  <button type="button" class="gvec-seg-btn active" data-val="off">Off</button>
                  <button type="button" class="gvec-seg-btn" data-val="on">On</button>
                </div>
              </div>

              <div class="gvec-mp-field-row gvec-mp-context-slot hidden" data-ref="contextLightRun">
                <span class="gvec-mp-label">Circuit Laps</span>
                <div class="gvec-seg-group" data-seg="lightRunLaps">
                  <button type="button" class="gvec-seg-btn" data-val="1">1</button>
                  <button type="button" class="gvec-seg-btn active" data-val="2">2</button>
                  <button type="button" class="gvec-seg-btn" data-val="3">3</button>
                </div>
              </div>

              <div class="gvec-mp-field-row gvec-mp-context-slot hidden" data-ref="contextFactionWar">
                <span class="gvec-mp-label">Faction Pledge</span>
                <div class="gvec-seg-group" data-seg="pledgedFaction">
                  <button type="button" class="gvec-seg-btn" data-val="architects">ARC</button>
                  <button type="button" class="gvec-seg-btn" data-val="reclaimers">REC</button>
                  <button type="button" class="gvec-seg-btn active" data-val="weavers">WVR</button>
                  <button type="button" class="gvec-seg-btn" data-val="archivists">ARV</button>
                </div>
              </div>

              <div class="gvec-mp-field-row gvec-mp-context-slot hidden" data-ref="contextPrismCrown">
                <span class="gvec-mp-label">Prism Crown</span>
                <span class="gvec-badge gvec-badge-latest">180 PTS · BANK-SHOT INSTANT DROP</span>
              </div>

              <button type="button" class="gvec-btn" style="padding:7px 14px;" data-action="applyMatch" data-ref="applyMatchBtn">APPLY SOLO MODE</button>
            </div>
          </div>

          <div class="gvec-mp-grid">
            <div class="gvec-mp-col">
              <div class="gvec-mp-card">
                <div class="gvec-mp-card-head">
                  <span class="gvec-mp-card-title">Pilot Identity</span>
                  <span class="gvec-mp-label">MAX ${MAX_CALLSIGN_LENGTH} CHARS</span>
                </div>
                <div class="gvec-mp-field">
                  <label class="gvec-mp-label" for="gvec-mp-callsign">Callsign</label>
                  <input
                    id="gvec-mp-callsign"
                    type="text"
                    maxlength="${MAX_CALLSIGN_LENGTH}"
                    autocomplete="off"
                    spellcheck="false"
                    class="gvec-input"
                    data-ref="callsignInput"
                    placeholder="GRID-PILOT-7A4F"
                  />
                </div>
              </div>

              <div class="gvec-mp-card">
                <div class="gvec-mp-card-head">
                  <span class="gvec-mp-card-title">Create Grid</span>
                  <span class="gvec-mp-label">UP TO 8 PILOTS</span>
                </div>
                <div class="gvec-mp-field">
                  <label class="gvec-mp-label" for="gvec-mp-room-name">Room Name</label>
                  <input
                    id="gvec-mp-room-name"
                    type="text"
                    maxlength="36"
                    autocomplete="off"
                    spellcheck="false"
                    class="gvec-input"
                    data-ref="roomNameInput"
                    placeholder="NEON SECTOR ALPHA"
                  />
                </div>
                <div class="gvec-mp-field-row">
                  <span class="gvec-mp-label">Visibility</span>
                  <div class="gvec-seg-group" data-seg="visibility">
                    <button type="button" class="gvec-seg-btn active" data-val="public">Public</button>
                    <button type="button" class="gvec-seg-btn" data-val="private">Private</button>
                  </div>
                </div>
                <div class="gvec-mp-field-row">
                  <span class="gvec-mp-label">Grid Mode</span>
                  <div class="gvec-seg-group" data-seg="mode">
                    <button type="button" class="gvec-seg-btn active" data-val="normal">Normal</button>
                    <button type="button" class="gvec-seg-btn" data-val="sandbox">Sandbox</button>
                  </div>
                </div>
                <button type="button" class="gvec-btn" style="width:100%;margin-top:2px;" data-action="createRoom" data-ref="createBtn">CREATE GRID</button>
              </div>
            </div>

            <div class="gvec-mp-col">
              <div class="gvec-mp-card">
                <div class="gvec-mp-card-head">
                  <span class="gvec-mp-card-title">Join By Code</span>
                  <span class="gvec-mp-label">6-CHAR INVITE</span>
                </div>
                <div class="gvec-mp-join-row">
                  <input
                    type="text"
                    maxlength="12"
                    autocomplete="off"
                    spellcheck="false"
                    class="gvec-input gvec-input-code"
                    data-ref="joinCodeInput"
                    placeholder="K7Q2ZP"
                    aria-label="Room Code"
                  />
                  <button type="button" class="gvec-btn" style="padding:8px 16px;flex-shrink:0;" data-action="joinCode" data-ref="joinBtn">JOIN</button>
                </div>
              </div>

              <div class="gvec-mp-card">
                <div class="gvec-mp-card-head">
                  <span class="gvec-mp-card-title">Live Public Rooms</span>
                  <button type="button" class="gvec-icon-btn" data-action="refreshLobby" data-ref="refreshBtn">REFRESH</button>
                </div>
                <div class="gvec-mp-rooms gvec-scroll" data-ref="lobbyList"></div>
              </div>
            </div>
          </div>
        </div>

        <div class="gvec-mp-foot">
          <span class="gvec-mp-foot-hint">20HZ POSE SYNC · 18HZ AI BATCH · 4 PLAYABLE MATCH MODES</span>
          <button type="button" class="gvec-btn gvec-btn-ghost" style="padding:7px 14px;" data-action="close">CLOSE</button>
        </div>
      </div>
    `;
  }

  private cacheElements(): void {
    const root = this.backdrop;
    if (!root) return;
    this.statusBadgeEl = root.querySelector('[data-ref="statusBadge"]');
    this.offlineBannerEl = root.querySelector('[data-ref="offlineBanner"]');
    this.errorBannerEl = root.querySelector('[data-ref="errorBanner"]');
    this.connectedBannerEl = root.querySelector('[data-ref="connectedBanner"]');
    this.connectedCodeEl = root.querySelector('[data-ref="connectedCode"]');
    this.connectedNameEl = root.querySelector('[data-ref="connectedName"]');
    this.connectedRoleEl = root.querySelector('[data-ref="connectedRole"]');
    this.connectedModeEl = root.querySelector('[data-ref="connectedMode"]');
    this.rosterContainerEl = root.querySelector('[data-ref="rosterContainer"]');
    this.copyInviteBtnEl = root.querySelector('[data-ref="copyInviteBtn"]');

    this.callsignInputEl = root.querySelector('[data-ref="callsignInput"]');
    this.roomNameInputEl = root.querySelector('[data-ref="roomNameInput"]');
    this.joinCodeInputEl = root.querySelector('[data-ref="joinCodeInput"]');
    this.createBtnEl = root.querySelector('[data-ref="createBtn"]');
    this.joinBtnEl = root.querySelector('[data-ref="joinBtn"]');
    this.refreshBtnEl = root.querySelector('[data-ref="refreshBtn"]');
    this.applyMatchBtnEl = root.querySelector('[data-ref="applyMatchBtn"]');
    this.modeBlurbEl = root.querySelector('[data-ref="modeBlurb"]');
    this.contextFreeRoamEl = root.querySelector('[data-ref="contextFreeRoam"]');
    this.contextLightRunEl = root.querySelector('[data-ref="contextLightRun"]');
    this.contextFactionWarEl = root.querySelector('[data-ref="contextFactionWar"]');
    this.contextPrismCrownEl = root.querySelector('[data-ref="contextPrismCrown"]');
    this.lobbyListEl = root.querySelector('[data-ref="lobbyList"]');
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    root.addEventListener('click', (ev) => {
      if (ev.target === root) {
        this.callbacks.onUiInteract?.();
        this.close();
        return;
      }

      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const segBtn = target.closest<HTMLButtonElement>('.gvec-seg-btn');
      if (segBtn) {
        const group = segBtn.closest<HTMLElement>('[data-seg]');
        const seg = group?.dataset['seg'];
        const val = segBtn.dataset['val'];
        if (seg === 'visibility' && (val === 'public' || val === 'private')) {
          this.createPublic = val === 'public';
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
        if (seg === 'mode' && (val === 'normal' || val === 'sandbox')) {
          this.createMode = val;
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
        if (
          seg === 'matchMode' &&
          (val === 'free_roam' ||
            val === 'light_run' ||
            val === 'faction_war' ||
            val === 'prism_crown')
        ) {
          this.selectedMatchMode = val;
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
        if (seg === 'aiPilotCount' && val !== undefined) {
          const parsed = Number(val);
          if (parsed === 0 || parsed === 2 || parsed === 4 || parsed === 6) {
            this.selectedAiPilotCount = parsed;
            this.syncSegmentControls();
            this.callbacks.onUiInteract?.();
            return;
          }
        }
        if (seg === 'pvpSparring' && (val === 'on' || val === 'off')) {
          this.selectedPvpSparring = val === 'on';
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
        if (seg === 'lightRunLaps' && (val === '1' || val === '2' || val === '3')) {
          this.selectedLaps = Number(val) as 1 | 2 | 3;
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
        if (
          seg === 'pledgedFaction' &&
          (val === 'architects' ||
            val === 'reclaimers' ||
            val === 'weavers' ||
            val === 'archivists')
        ) {
          this.selectedPledgedFaction = val;
          this.syncSegmentControls();
          this.callbacks.onUiInteract?.();
          return;
        }
      }

      const joinLobbyBtn = target.closest<HTMLButtonElement>('[data-join-room]');
      if (joinLobbyBtn) {
        const roomId = joinLobbyBtn.dataset['joinRoom'];
        if (roomId) {
          this.callbacks.onUiInteract?.();
          this.callbacks.onJoinRoom?.(roomId);
        }
        return;
      }

      const actionEl = target.closest<HTMLElement>('[data-action]');
      const action = actionEl?.dataset['action'];
      if (!action) return;

      this.callbacks.onUiInteract?.();
      switch (action) {
        case 'close':
          this.close();
          break;
        case 'createRoom':
          this.handleCreateRoom();
          break;
        case 'applyMatch':
          this.handleApplyMatch();
          break;
        case 'joinCode':
          this.handleJoinByCode();
          break;
        case 'leaveRoom':
          this.callbacks.onLeaveRoom?.();
          break;
        case 'refreshLobby':
          this.callbacks.onRefreshLobby?.();
          break;
        case 'copyInvite':
          this.handleCopyInvite();
          break;
      }
    });

    this.callsignInputEl?.addEventListener('change', () => {
      this.commitCallsign();
    });
    this.callsignInputEl?.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        this.commitCallsign();
      }
    });

    this.roomNameInputEl?.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        this.handleCreateRoom();
      }
    });

    this.joinCodeInputEl?.addEventListener('input', () => {
      if (!this.joinCodeInputEl) return;
      const upper = this.joinCodeInputEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (this.joinCodeInputEl.value !== upper) {
        this.joinCodeInputEl.value = upper;
      }
    });
    this.joinCodeInputEl?.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        this.handleJoinByCode();
      }
    });
  }

  private commitCallsign(): void {
    if (!this.callsignInputEl) return;
    const sanitized = sanitizeCallsign(this.callsignInputEl.value);
    if (!sanitized) {
      this.callsignInputEl.value = this.state.callsign;
      return;
    }
    this.callsignInputEl.value = sanitized;
    this.callbacks.onCallsignChange?.(sanitized);
  }

  private handleApplyMatch(): void {
    const inRoom = Boolean(this.state.roomCode);
    if (inRoom && !this.state.isHost) return;
    this.callbacks.onApplyMatchConfig?.({
      matchMode: this.selectedMatchMode,
      aiPilotCount: this.selectedAiPilotCount,
      pvpSparring: this.selectedPvpSparring,
      laps: this.selectedLaps,
      pledgedFactionId: this.selectedPledgedFaction,
    });
    this.close();
  }

  private handleCreateRoom(): void {
    if (!this.state.configured) return;
    this.commitCallsign();
    const name = (this.roomNameInputEl?.value ?? '').trim();
    this.callbacks.onCreateRoom?.({
      name,
      isPublic: this.createPublic,
      mode: this.createMode,
      matchMode: this.selectedMatchMode,
      aiPilotCount: this.selectedAiPilotCount,
      pvpSparring: this.selectedPvpSparring,
      laps: this.selectedLaps,
      pledgedFactionId: this.selectedPledgedFaction,
    });
  }

  private handleJoinByCode(): void {
    if (!this.state.configured) return;
    const code = normalizeRoomCode(this.joinCodeInputEl?.value ?? '');
    if (!code) return;
    this.callbacks.onJoinRoom?.(code);
  }

  private handleCopyInvite(): void {
    const code = this.state.roomCode;
    if (!code) return;
    const href =
      this.state.inviteUrl ??
      (typeof window !== 'undefined' && window.location ? buildInviteUrl(window.location.href, code) : `?room=${code}`);

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(href).catch(() => {});
    }
    this.callbacks.onCopyInviteLink?.(code, href);

    if (this.copyInviteBtnEl) {
      this.copyInviteBtnEl.textContent = 'INVITE COPIED ✓';
      if (this.copyResetTimer !== null) clearTimeout(this.copyResetTimer);
      this.copyResetTimer = setTimeout(() => {
        if (this.copyInviteBtnEl) {
          this.copyInviteBtnEl.textContent = 'COPY INVITE LINK';
        }
        this.copyResetTimer = null;
      }, 1800);
    }
  }

  private setSegmentActive(segName: string, activeVal: string): void {
    const group = this.backdrop?.querySelector(`[data-seg="${segName}"]`);
    group?.querySelectorAll<HTMLButtonElement>('.gvec-seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset['val'] === activeVal);
    });
  }

  private syncSegmentControls(): void {
    if (!this.backdrop) return;
    this.setSegmentActive('visibility', this.createPublic ? 'public' : 'private');
    this.setSegmentActive('mode', this.createMode);
    this.setSegmentActive('matchMode', this.selectedMatchMode);
    this.setSegmentActive('aiPilotCount', String(this.selectedAiPilotCount));
    this.setSegmentActive('pvpSparring', this.selectedPvpSparring ? 'on' : 'off');
    this.setSegmentActive('lightRunLaps', String(this.selectedLaps));
    this.setSegmentActive('pledgedFaction', this.selectedPledgedFaction);

    this.contextFreeRoamEl?.classList.toggle('hidden', this.selectedMatchMode !== 'free_roam');
    this.contextLightRunEl?.classList.toggle('hidden', this.selectedMatchMode !== 'light_run');
    this.contextFactionWarEl?.classList.toggle('hidden', this.selectedMatchMode !== 'faction_war');
    this.contextPrismCrownEl?.classList.toggle('hidden', this.selectedMatchMode !== 'prism_crown');

    if (this.modeBlurbEl) {
      const blurb = MATCH_MODE_BLURBS[this.selectedMatchMode];
      this.modeBlurbEl.textContent = blurb.text;
      this.modeBlurbEl.style.setProperty('--blurb-accent', blurb.accent);
    }
  }

  private renderState(): void {
    if (!this.backdrop) return;
    const s = this.state;

    if (this.statusBadgeEl) {
      this.statusBadgeEl.textContent = statusPillLabel(s.status, s.configured);
      this.statusBadgeEl.classList.toggle('gvec-badge-latest', s.status === 'in_room');
    }

    if (this.offlineBannerEl) {
      this.offlineBannerEl.classList.toggle('hidden', s.configured);
    }

    if (this.errorBannerEl) {
      const hasErr = Boolean(s.errorMessage);
      this.errorBannerEl.classList.toggle('hidden', !hasErr);
      this.errorBannerEl.textContent = s.errorMessage ?? '';
    }

    const inRoom = Boolean(s.roomCode);
    if (this.connectedBannerEl) {
      this.connectedBannerEl.classList.toggle('hidden', !inRoom);
    }
    if (inRoom) {
      if (this.connectedCodeEl) this.connectedCodeEl.textContent = s.roomCode ?? '';
      if (this.connectedNameEl) this.connectedNameEl.textContent = s.roomName ?? '';
      if (this.connectedRoleEl) {
        this.connectedRoleEl.textContent = s.isHost ? 'HOST' : 'SYNCED';
        this.connectedRoleEl.classList.toggle('gvec-badge-latest', s.isHost);
      }
      if (this.connectedModeEl) {
        this.connectedModeEl.textContent = (s.roomMode ?? 'normal').toUpperCase();
      }
      if (this.rosterContainerEl) {
        this.rosterContainerEl.innerHTML = s.roster
          .map((pilot) => {
            const tags: string[] = [];
            if (pilot.isHost) tags.push('<span class="gvec-badge gvec-badge-latest">HOST</span>');
            if (pilot.isLocal) tags.push('<span class="gvec-badge">YOU</span>');
            return `<span class="gvec-mp-pilot-chip${pilot.isHost ? ' is-host' : ''}">${escapeHtml(pilot.name)}${tags.join('')}</span>`;
          })
          .join('');
      }
    }

    if (this.applyMatchBtnEl) {
      if (!inRoom) {
        this.applyMatchBtnEl.textContent = 'APPLY SOLO MODE';
        this.applyMatchBtnEl.disabled = false;
      } else if (s.isHost) {
        this.applyMatchBtnEl.textContent = 'APPLY ROOM MODE';
        this.applyMatchBtnEl.disabled = false;
      } else {
        this.applyMatchBtnEl.textContent = 'HOST CONTROLS MODE';
        this.applyMatchBtnEl.disabled = true;
      }
    }

    if (this.callsignInputEl && document.activeElement !== this.callsignInputEl) {
      this.callsignInputEl.value = s.callsign;
    }

    const interactiveEnabled = s.configured;
    if (this.createBtnEl) this.createBtnEl.disabled = !interactiveEnabled;
    if (this.joinBtnEl) this.joinBtnEl.disabled = !interactiveEnabled;
    if (this.refreshBtnEl) this.refreshBtnEl.disabled = !interactiveEnabled;

    this.syncSegmentControls();
    this.renderLobbyRooms();
  }

  private renderLobbyRooms(): void {
    if (!this.lobbyListEl) return;
    const rooms = this.state.lobbyRooms;
    if (!this.state.configured) {
      this.lobbyListEl.innerHTML =
        '<div class="gvec-mp-empty">Configure VITE_GAMEHUB_KEY to browse live public grids.</div>';
      return;
    }
    if (rooms.length === 0) {
      this.lobbyListEl.innerHTML =
        '<div class="gvec-mp-empty">No public grids online right now. Create one to host!</div>';
      return;
    }

    this.lobbyListEl.innerHTML = rooms
      .map((room) => {
        const meta = parseGlowRoomMeta(room.meta);
        const modeLabel = (meta?.mode ?? 'normal').toUpperCase();
        const isCurrent = this.state.roomCode === room.id;
        const isFull = room.players >= room.maxPlayers;
        const disabled = isCurrent || isFull;
        const btnLabel = isCurrent ? 'ACTIVE' : isFull ? 'FULL' : 'JOIN';
        return `
          <div class="gvec-mp-room-row">
            <div class="gvec-mp-room-meta">
              <div class="gvec-mp-room-name">${escapeHtml(room.name || room.id)}</div>
              <div class="gvec-mp-room-sub">${escapeHtml(room.id)} · ${modeLabel} · ${room.players}/${room.maxPlayers}</div>
            </div>
            <button
              type="button"
              class="gvec-btn"
              style="padding:6px 11px;flex-shrink:0;"
              data-join-room="${escapeHtml(room.id)}"
              ${disabled ? 'disabled' : ''}
            >${btnLabel}</button>
          </div>
        `;
      })
      .join('');
  }
}
