import { ALL_FACTION_IDS, FACTION_DEFINITIONS, type FactionId } from '../factions/index.ts';
import type { MatchModeSnapshot } from '../net/protocol.ts';
import { FORM_ACCENT_CSS } from '../player/formShared.ts';
import type { PlayerFormId } from '../player/types.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export interface MatchHudWingmanInfo {
  readonly pilotId: number;
  readonly name: string;
  readonly remainingSec: number;
}

export interface MatchHudUpdateState {
  readonly visible: boolean;
  readonly telemetryOpen: boolean;
  readonly snapshot: MatchModeSnapshot;
  readonly localPilotId: number;
  readonly pledgedFactionId?: FactionId | null;
  readonly activeWingmen?: readonly MatchHudWingmanInfo[];
}

export interface MatchHudCallbacks {
  onRematch?: () => void;
  onReturnFreeRoam?: () => void;
  onUiInteract?: () => void;
}

const MATCH_HUD_STYLE_ID = 'glow-match-hud-styles';

const MATCH_HUD_CSS = /* css */ `
.glow-match-hud {
  position: fixed;
  top: 58px;
  right: 18px;
  width: 226px;
  padding: 8px 10px;
  background: var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  border-right: 3px solid var(--match-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 10px 28px rgba(0, 0, 0, 0.54),
    0 0 18px rgba(44, 246, 255, 0.12);
  color: var(--gvec-text, #e6f6ff);
  font-family: var(--font-mono);
  pointer-events: none;
  z-index: 23;
  display: flex;
  flex-direction: column;
  gap: 5px;
  user-select: none;
}
.glow-match-hud.hidden {
  display: none;
}
.glow-match-hud.compact {
  padding: 6px 9px;
  gap: 4px;
}
.glow-match-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.2);
}
.glow-match-title {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--match-accent, #2cf6ff);
}
.glow-match-meta {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.11em;
  color: rgba(218, 240, 255, 0.88);
  text-transform: uppercase;
  white-space: nowrap;
}
.glow-match-subrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 9.5px;
  letter-spacing: 0.11em;
  color: var(--gvec-text-dim);
}
.glow-match-subrow strong {
  color: #f4fdff;
  font-weight: 700;
}
.glow-match-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 7px;
  background: rgba(6, 16, 30, 0.86);
  border: 1px solid var(--chip-accent, rgba(44, 246, 255, 0.45));
  clip-path: var(--gvec-chamfer-sm);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--chip-accent, #2cf6ff);
}
.glow-match-pill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: var(--pill-color, #2cf6ff);
}
.glow-match-rows {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.glow-match-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  font-size: 9px;
  letter-spacing: 0.08em;
  padding: 2px 5px;
  background: rgba(5, 13, 24, 0.68);
  border-left: 2px solid rgba(148, 200, 232, 0.22);
}
.glow-match-row.is-you {
  background: rgba(44, 246, 255, 0.13);
  border-left-color: #2cf6ff;
  color: #ffffff;
}
.glow-match-row.is-leader {
  border-left-color: #ffbe2e;
}
.glow-match-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.glow-match-ai-tag {
  color: #7eeeff;
  font-size: 8px;
  margin-left: 3px;
  opacity: 0.88;
}
.glow-match-val {
  font-weight: 700;
  color: #dff8ff;
  white-space: nowrap;
}
.glow-match-fbar-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.glow-match-fbar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.11em;
}
.glow-match-fbar-track {
  width: 100%;
  height: 4px;
  background: rgba(14, 28, 46, 0.85);
  overflow: hidden;
}
.glow-match-fbar-fill {
  height: 100%;
  transition: width 0.12s linear;
}
.glow-match-victory {
  position: fixed;
  top: 86px;
  left: 50%;
  transform: translateX(-50%);
  min-width: 312px;
  max-width: min(440px, 90vw);
  padding: 12px 18px;
  background:
    linear-gradient(180deg, rgba(255, 190, 46, 0.14) 0%, rgba(4, 10, 22, 0.94) 55%),
    var(--gvec-bg-deep);
  border: 1px solid rgba(255, 190, 46, 0.72);
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow:
    0 16px 44px rgba(0, 0, 0, 0.72),
    0 0 28px rgba(255, 190, 46, 0.24);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  pointer-events: auto;
  z-index: 26;
}
.glow-match-victory.hidden {
  display: none;
}
.glow-match-victory-kicker {
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: #ffd978;
}
.glow-match-victory-winner {
  font-family: var(--font-sans);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 0 16px rgba(255, 190, 46, 0.65);
}
.glow-match-victory-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
@media (max-width: 1160px) {
  .glow-match-hud {
    right: 12px;
    top: 54px;
    width: 214px;
  }
}
`;

const FORM_DISPLAY_NAMES: Readonly<Record<PlayerFormId, string>> = {
  cycle: 'VECTOR CYCLE',
  hover_prism: 'HOVER-PRISM',
  delta_wing: 'DELTA WING',
  siege_monolith: 'SIEGE TANK',
};

function safeText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatClockMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatSplitClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatOrdinal(rank: number): string {
  if (rank === 1) return '1ST';
  if (rank === 2) return '2ND';
  if (rank === 3) return '3RD';
  return `${rank}TH`;
}

function modeDisplayLabel(mode: MatchModeSnapshot['mode']): string {
  switch (mode) {
    case 'light_run':
      return 'LIGHT RUN';
    case 'faction_war':
      return 'FACTION WAR';
    case 'prism_crown':
      return 'PRISM CROWN';
    default:
      return 'FREE ROAM';
  }
}

/**
 * Top-right Vector UI Live Match Scoreboard & non-blocking centered Victory Banner.
 * Cleanly hides when F3 Telemetry is open or during default Free-Roam without sparring/wingmen,
 * sitting above the bottom-right Minimap with zero overlap at 1280x720 and 1024x768.
 * Safe no-op in headless Node test environments.
 */
export class MatchHud {
  private readonly panelEl: HTMLDivElement | null = null;
  private readonly victoryEl: HTMLDivElement | null = null;
  private readonly victoryKickerEl: HTMLDivElement | null = null;
  private readonly victoryWinnerEl: HTMLDivElement | null = null;
  private readonly callbacks: MatchHudCallbacks;

  private lastPanelHtml = '';
  private lastVictorySig = '';

  constructor(container: HTMLElement | null, callbacks: MatchHudCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof document === 'undefined' || !container) return;

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(MATCH_HUD_STYLE_ID, MATCH_HUD_CSS);

    const panel = document.createElement('div');
    panel.className = 'glow-match-hud hidden';
    panel.dataset['ref'] = 'matchHud';
    container.appendChild(panel);
    this.panelEl = panel;

    const victory = document.createElement('div');
    victory.className = 'glow-match-victory hidden';
    victory.dataset['ref'] = 'matchVictoryBanner';
    victory.innerHTML = /* html */ `
      <div class="glow-match-victory-kicker" data-ref="victoryKicker">MATCH COMPLETE</div>
      <div class="glow-match-victory-winner" data-ref="victoryWinner">VICTORY</div>
      <div class="glow-match-victory-actions">
        <button type="button" class="gvec-btn" style="padding:7px 14px;" data-action="rematch">REMATCH</button>
        <button type="button" class="gvec-btn gvec-btn-ghost" style="padding:7px 14px;" data-action="freeRoam">FREE ROAM</button>
      </div>
    `;
    victory.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-action]');
      if (!btn) return;
      ev.stopPropagation();
      this.callbacks.onUiInteract?.();
      if (btn.dataset['action'] === 'rematch') {
        this.callbacks.onRematch?.();
      } else if (btn.dataset['action'] === 'freeRoam') {
        this.callbacks.onReturnFreeRoam?.();
      }
    });
    container.appendChild(victory);
    this.victoryEl = victory;
    this.victoryKickerEl = victory.querySelector('[data-ref="victoryKicker"]');
    this.victoryWinnerEl = victory.querySelector('[data-ref="victoryWinner"]');
  }

  update(state: MatchHudUpdateState): void {
    if (!this.panelEl || !this.victoryEl) return;

    const snap = state.snapshot;
    const wingmen = state.activeWingmen ?? [];
    const sparringOn = snap.mode === 'free_roam' && Boolean(snap.pvpSparring ?? snap.freeRoam?.enabled);
    const hasFreeRoamPill = sparringOn || wingmen.length > 0;

    const showPanel =
      state.visible &&
      !state.telemetryOpen &&
      (snap.mode !== 'free_roam' || hasFreeRoamPill);

    this.panelEl.classList.toggle('hidden', !showPanel);
    this.panelEl.classList.toggle('compact', snap.mode === 'free_roam');

    if (showPanel) {
      let html = '';
      let accent = '#2cf6ff';

      if (snap.mode === 'free_roam') {
        accent = sparringOn ? '#ff9f2e' : '#24ff9e';
        html = this.renderFreeRoam(snap, state.localPilotId, sparringOn, wingmen);
      } else if (snap.mode === 'light_run') {
        accent = '#2cf6ff';
        html = this.renderLightRun(snap, state.localPilotId);
      } else if (snap.mode === 'faction_war') {
        accent = state.pledgedFactionId
          ? FACTION_DEFINITIONS[state.pledgedFactionId].cssColor
          : '#ff3ea5';
        html = this.renderFactionWar(snap, state.pledgedFactionId ?? null);
      } else {
        accent = '#ffbe2e';
        html = this.renderPrismCrown(snap, state.localPilotId);
      }

      this.panelEl.style.setProperty('--match-accent', accent);
      if (html !== this.lastPanelHtml) {
        this.panelEl.innerHTML = html;
        this.lastPanelHtml = html;
      }
    }

    const showVictory = state.visible && snap.phase === 'victory';
    this.victoryEl.classList.toggle('hidden', !showVictory);
    if (showVictory) {
      const kicker = `${modeDisplayLabel(snap.mode)} · MATCH COMPLETE`;
      const winner = (snap.winnerLabel ?? 'DRAW').toUpperCase();
      const sig = `${kicker}|${winner}`;
      if (sig !== this.lastVictorySig) {
        if (this.victoryKickerEl) this.victoryKickerEl.textContent = kicker;
        if (this.victoryWinnerEl) this.victoryWinnerEl.textContent = `WINNER · ${winner}`;
        this.lastVictorySig = sig;
      }
    }
  }

  private renderFreeRoam(
    snap: MatchModeSnapshot,
    localPilotId: number,
    sparringOn: boolean,
    wingmen: readonly MatchHudWingmanInfo[],
  ): string {
    const lines: string[] = [];
    if (sparringOn) {
      const landed = snap.freeRoam?.hitsLanded[localPilotId] ?? 0;
      const suffix = landed > 0 ? `ACTIVE · ${landed} HIT` : 'ACTIVE';
      lines.push(
        `<div class="glow-match-pill" style="--pill-color:#ff9f2e;"><span>SPARRING</span><span>${suffix}</span></div>`,
      );
    }
    if (wingmen.length > 0) {
      const lead = wingmen[0]!;
      const extra = wingmen.length > 1 ? ` +${wingmen.length - 1}` : '';
      lines.push(
        `<div class="glow-match-pill" style="--pill-color:#24ff9e;"><span>ESCORT · ${safeText(lead.name)}${extra}</span><span>${Math.ceil(lead.remainingSec)}S</span></div>`,
      );
    }
    return lines.join('');
  }

  private renderLightRun(snap: MatchModeSnapshot, localPilotId: number): string {
    const lr = snap.lightRun;
    if (!lr) return '';
    const cpCount = Math.max(1, lr.checkpoints.length);
    const racers = lr.racers;
    const localIdx = racers.findIndex((r) => r.pilotId === localPilotId);
    const localRacer = localIdx >= 0 ? racers[localIdx]! : null;

    const currentLap = localRacer ? Math.min(lr.laps, localRacer.lap + 1) : 1;
    const currentCp = localRacer
      ? localRacer.finishTimeSec !== null
        ? cpCount
        : localRacer.checkpointIndex + 1
      : 1;
    const rankStr =
      localIdx >= 0 && racers.length > 0
        ? `${formatOrdinal(localIdx + 1)} / ${racers.length}`
        : `1ST / ${Math.max(1, racers.length)}`;

    const nextCp =
      lr.checkpoints[localRacer ? localRacer.checkpointIndex % cpCount : 0] ?? lr.checkpoints[0];
    const recForm: PlayerFormId = nextCp?.recommendedForm ?? 'cycle';
    const recAccent = FORM_ACCENT_CSS[recForm] ?? '#2cf6ff';

    const rows = racers
      .slice(0, 4)
      .map((r, i) => {
        const isYou = r.pilotId === localPilotId;
        const aiTag = r.isAi ? '<span class="glow-match-ai-tag">[AI]</span>' : '';
        const progress =
          r.finishTimeSec !== null
            ? formatSplitClock(r.finishTimeSec)
            : `L${Math.min(lr.laps, r.lap + 1)}·${r.checkpointIndex + 1}/${cpCount}`;
        return `<div class="glow-match-row${isYou ? ' is-you' : i === 0 ? ' is-leader' : ''}"><span class="glow-match-name">${i + 1}. ${safeText(r.name)}${aiTag}</span><span class="glow-match-val">${progress}</span></div>`;
      })
      .join('');

    return /* html */ `
      <div class="glow-match-head">
        <span class="glow-match-title">LIGHT RUN</span>
        <span class="glow-match-meta">LAP ${currentLap}/${lr.laps} · CP ${currentCp}/${cpCount}</span>
      </div>
      <div class="glow-match-subrow">
        <span>SPLIT <strong>${formatSplitClock(snap.elapsedSec)}</strong></span>
        <span>RANK <strong>${rankStr}</strong></span>
      </div>
      <div class="glow-match-chip" style="--chip-accent:${recAccent};">
        <span>REC FORM</span>
        <span>${FORM_DISPLAY_NAMES[recForm]}</span>
      </div>
      <div class="glow-match-rows">${rows}</div>
    `;
  }

  private renderFactionWar(snap: MatchModeSnapshot, pledgedFactionId: FactionId | null): string {
    const fw = snap.factionWar;
    if (!fw) return '';
    const goal = snap.scoreLimit ?? 500;
    const rem = Math.max(0, (snap.timeLimitSec ?? 300) - snap.elapsedSec);

    const bars = ALL_FACTION_IDS.map((fid) => {
      const def = FACTION_DEFINITIONS[fid];
      const score = Math.round(fw.scores[fid] ?? 0);
      const gates = fw.gatesControlled[fid] ?? 0;
      const pct = Math.max(0, Math.min(100, (score / Math.max(1, goal)) * 100));
      const star = pledgedFactionId === fid ? '★ ' : '';
      return /* html */ `
        <div class="glow-match-fbar-row">
          <div class="glow-match-fbar-head" style="color:${def.cssColor};">
            <span>${star}${def.shortCode} · ${gates}G</span>
            <span>${score}</span>
          </div>
          <div class="glow-match-fbar-track">
            <div class="glow-match-fbar-fill" style="width:${pct.toFixed(1)}%;background:${def.cssColor};box-shadow:0 0 8px ${def.cssColor};"></div>
          </div>
        </div>
      `;
    }).join('');

    return /* html */ `
      <div class="glow-match-head">
        <span class="glow-match-title">FACTION WAR</span>
        <span class="glow-match-meta">${formatClockMmSs(rem)} · GOAL ${goal}</span>
      </div>
      <div class="glow-match-rows">${bars}</div>
    `;
  }

  private renderPrismCrown(snap: MatchModeSnapshot, localPilotId: number): string {
    const pc = snap.prismCrown;
    if (!pc) return '';
    const goal = snap.scoreLimit ?? 180;
    const rem = Math.max(0, (snap.timeLimitSec ?? 240) - snap.elapsedSec);

    let carrierText = 'UNCLAIMED · 140M';
    if (pc.carrierId !== null) {
      if (pc.carrierId === localPilotId) {
        carrierText = 'CROWN · YOU';
      } else {
        const tag = pc.carrierIsAi ? ' [AI]' : '';
        carrierText = `CROWN · ${safeText(pc.carrierName ?? `PILOT-${pc.carrierId}`)}${tag}`;
      }
    }

    const entries = Object.keys(pc.scores)
      .map((k) => {
        const id = Number(k);
        return {
          id,
          name: pc.holderNames[id] ?? (id === localPilotId ? 'YOU' : `PILOT-${id}`),
          score: Math.floor(pc.scores[id] ?? 0),
          isAi: id >= 10000,
        };
      })
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id - b.id));

    if (entries.length === 0) {
      entries.push({ id: localPilotId, name: 'YOU', score: 0, isAi: false });
    }

    const rows = entries
      .slice(0, 4)
      .map((entry, i) => {
        const isYou = entry.id === localPilotId;
        const aiTag = entry.isAi ? '<span class="glow-match-ai-tag">[AI]</span>' : '';
        const crownMark = pc.carrierId === entry.id ? '★ ' : '';
        return `<div class="glow-match-row${isYou ? ' is-you' : i === 0 ? ' is-leader' : ''}"><span class="glow-match-name">${crownMark}${safeText(entry.name)}${aiTag}</span><span class="glow-match-val">${entry.score}/${goal}</span></div>`;
      })
      .join('');

    return /* html */ `
      <div class="glow-match-head">
        <span class="glow-match-title">PRISM CROWN</span>
        <span class="glow-match-meta">${formatClockMmSs(rem)} · GOAL ${goal}</span>
      </div>
      <div class="glow-match-chip" style="--chip-accent:#ffbe2e;">
        <span>${carrierText}</span>
        <span>+6/S</span>
      </div>
      <div class="glow-match-rows">${rows}</div>
    `;
  }

  dispose(): void {
    this.panelEl?.remove();
    this.victoryEl?.remove();
  }
}
