import {
  buildInviteUrl,
  MAX_CALLSIGN_LENGTH,
  normalizeRoomCode,
  sanitizeCallsign,
} from '../net/config.ts';
import type { RoomSummary } from '../net/gamehub.ts';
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
}

export interface MultiplayerModalCallbacks {
  onCallsignChange?: (callsign: string) => void;
  onCreateRoom?: (opts: { name: string; isPublic: boolean; mode: GameMode }) => void;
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
  private lobbyListEl: HTMLDivElement | null = null;

  constructor(
    container: HTMLElement | null,
    callbacks: MultiplayerModalCallbacks = {},
    initialState?: Partial<MultiplayerModalViewState>,
  ) {
    this.callbacks = callbacks;
    if (initialState) {
      this.state = { ...DEFAULT_VIEW_STATE, ...initialState };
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

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-mp-panel" role="dialog" aria-label="Multiplayer Grid">
        <div class="gvec-mp-head">
          <div>
            <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.24em;text-shadow:0 0 18px rgba(44,246,255,0.45);">MULTIPLAYER GRID</div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.18em;color:var(--gvec-text-dim);margin-top:2px;">CO-OP VECTOR SESSIONS · LIVE LOBBY · HOST SYNC</div>
          </div>
          <div class="gvec-mp-head-right">
            <span class="gvec-badge" data-ref="statusBadge">SOLO OFFLINE</span>
            <button type="button" class="gvec-icon-btn" data-action="close">ESC ✕</button>
          </div>
        </div>

        <div class="gvec-mp-body gvec-scroll">
          <div class="gvec-mp-banner hidden" data-ref="offlineBanner">
            <span>SINGLE-PLAYER GRID ACTIVE · SET VITE_GAMEHUB_KEY TO CONNECT</span>
            <span class="gvec-badge gvec-badge-latest">OFFLINE</span>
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
          <span class="gvec-mp-foot-hint">20HZ POSE SYNC · 10HZ WORLD DELTAS · AUTO HOST MIGRATION</span>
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

  private handleCreateRoom(): void {
    if (!this.state.configured) return;
    this.commitCallsign();
    const name = (this.roomNameInputEl?.value ?? '').trim();
    this.callbacks.onCreateRoom?.({
      name,
      isPublic: this.createPublic,
      mode: this.createMode,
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

  private syncSegmentControls(): void {
    const root = this.backdrop;
    if (!root) return;

    const visGroup = root.querySelector('[data-seg="visibility"]');
    visGroup?.querySelectorAll<HTMLButtonElement>('.gvec-seg-btn').forEach((btn) => {
      const want = this.createPublic ? 'public' : 'private';
      btn.classList.toggle('active', btn.dataset['val'] === want);
    });

    const modeGroup = root.querySelector('[data-seg="mode"]');
    modeGroup?.querySelectorAll<HTMLButtonElement>('.gvec-seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset['val'] === this.createMode);
    });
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
