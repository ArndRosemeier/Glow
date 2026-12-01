import * as THREE from 'three';
import { ALL_FACTION_IDS, FACTION_DEFINITIONS, type FactionId } from '../factions/index.ts';
import type { MatchModeId, MatchModeSnapshot } from '../net/protocol.ts';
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

export interface MatchObjectiveWaypointInput {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string;
  readonly accent: string;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly distanceM: number;
  readonly icon?: 'diamond' | 'star';
  readonly subtle?: boolean;
}

export interface ProjectedObjectiveWaypoint {
  readonly id: string;
  readonly label: string;
  readonly sublabel: string;
  readonly accent: string;
  readonly screenX: number;
  readonly screenY: number;
  readonly distanceM: number;
  readonly offScreen: boolean;
  readonly edgeAngleRad: number;
  readonly icon: 'diamond' | 'star';
  readonly subtle: boolean;
}

export interface ActiveMatchBriefingState {
  readonly mode: MatchModeId;
  readonly title: string;
  readonly subtitle: string;
  readonly accent: string;
  readonly countdownLabel: string | null;
  readonly remainingSec: number;
  readonly durationSec: number;
}

export interface MatchHudUpdateState {
  readonly visible: boolean;
  readonly telemetryOpen: boolean;
  readonly snapshot: MatchModeSnapshot;
  readonly localPilotId: number;
  readonly dt?: number;
  readonly pledgedFactionId?: FactionId | null;
  readonly activeWingmen?: readonly MatchHudWingmanInfo[];
  readonly playerPos?: { readonly x: number; readonly y: number; readonly z: number };
  readonly crownDistanceM?: number;
  readonly objectiveWaypoint?: MatchObjectiveWaypointInput | null;
  readonly camera?: THREE.Camera;
  readonly viewportW?: number;
  readonly viewportH?: number;
}

export interface MatchHudCallbacks {
  onRematch?: () => void;
  onReturnFreeRoam?: () => void;
  onUiInteract?: () => void;
}

const MATCH_HUD_STYLE_ID = 'glow-match-hud-styles';
const BRIEFING_COMPETITIVE_DURATION_SEC = 4.2;
const BRIEFING_FREE_ROAM_DURATION_SEC = 2.8;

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
.glow-match-briefing {
  position: fixed;
  top: 108px;
  left: 50%;
  transform: translateX(-50%);
  width: min(512px, 84vw);
  padding: 11px 16px;
  background:
    linear-gradient(110deg, rgba(6, 15, 30, 0.94) 0%, rgba(3, 8, 18, 0.92) 72%),
    var(--gvec-bg-deep);
  border: 1px solid var(--briefing-accent, #2cf6ff);
  border-left: 3px solid var(--briefing-accent, #2cf6ff);
  border-right: 3px solid var(--briefing-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    0 14px 36px rgba(0, 0, 0, 0.68),
    0 0 24px rgba(44, 246, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  pointer-events: none;
  user-select: none;
  z-index: 25;
}
.glow-match-briefing.hidden {
  display: none;
}
.glow-match-briefing-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
.glow-match-briefing-title {
  font-family: var(--font-sans);
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--briefing-accent, #2cf6ff);
  text-shadow: 0 0 14px rgba(44, 246, 255, 0.45);
}
.glow-match-briefing-sub {
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.4;
  letter-spacing: 0.06em;
  color: rgba(226, 245, 255, 0.92);
}
.glow-match-briefing-count {
  flex-shrink: 0;
  min-width: 66px;
  padding: 6px 10px;
  text-align: center;
  background: rgba(5, 13, 25, 0.92);
  border: 1px solid var(--briefing-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-sans);
  font-size: 22px;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #ffffff;
  text-shadow: 0 0 16px var(--briefing-accent, #2cf6ff);
}
.glow-match-briefing-count.is-go {
  color: #ffbe2e;
  border-color: #ffbe2e;
  text-shadow: 0 0 18px rgba(255, 190, 46, 0.85);
}
.glow-match-briefing-count.hidden {
  display: none;
}
.glow-match-waypoint {
  position: fixed;
  top: 0;
  left: 0;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  pointer-events: none;
  user-select: none;
  z-index: 22;
}
.glow-match-waypoint.hidden {
  display: none;
}
.glow-match-waypoint.subtle {
  opacity: 0.72;
}
.glow-match-wp-marker {
  position: relative;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.glow-match-wp-diamond {
  width: 15px;
  height: 15px;
  transform: rotate(45deg);
  border: 2px solid var(--wp-accent, #ffbe2e);
  background: rgba(5, 12, 24, 0.76);
  box-shadow:
    0 0 14px var(--wp-accent, #ffbe2e),
    inset 0 0 6px rgba(255, 255, 255, 0.32);
}
.glow-match-wp-glyph {
  position: absolute;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  color: #ffffff;
  text-shadow: 0 0 8px var(--wp-accent, #ffbe2e);
  line-height: 1;
}
.glow-match-wp-arrow {
  position: absolute;
  width: 0;
  height: 0;
  border-left: 6px solid var(--wp-accent, #ffbe2e);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transform-origin: center;
  filter: drop-shadow(0 0 6px var(--wp-accent, #ffbe2e));
}
.glow-match-wp-arrow.hidden {
  display: none;
}
.glow-match-wp-tag {
  padding: 3px 8px;
  background: rgba(3, 8, 18, 0.88);
  border: 1px solid var(--wp-accent, #ffbe2e);
  clip-path: var(--gvec-chamfer-sm);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.56), 0 0 12px rgba(0, 0, 0, 0.4);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #f6fdff;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 5px;
}
.glow-match-wp-tag-accent {
  color: var(--wp-accent, #ffbe2e);
}
.glow-match-wp-sub {
  color: rgba(188, 224, 248, 0.82);
  font-size: 8.5px;
  letter-spacing: 0.1em;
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
  .glow-match-briefing {
    top: 104px;
    width: min(468px, 78vw);
    padding: 9px 13px;
  }
  .glow-match-briefing-title {
    font-size: 12px;
  }
  .glow-match-briefing-count {
    min-width: 56px;
    font-size: 19px;
  }
}
`;

const FORM_DISPLAY_NAMES: Readonly<Record<PlayerFormId, string>> = {
  cycle: 'VECTOR CYCLE',
  hover_prism: 'HOVER-PRISM',
  delta_wing: 'DELTA WING',
  siege_monolith: 'SIEGE TANK',
};

const tmpWorldPos = new THREE.Vector3();
const tmpViewPos = new THREE.Vector3();
const tmpNdcPos = new THREE.Vector3();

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

function buildBriefingCopy(
  mode: MatchModeId,
  pledgedFactionId?: FactionId | null,
): { title: string; subtitle: string; accent: string; showCountdown: boolean } {
  if (mode === 'light_run') {
    return {
      title: 'LIGHT RUN · 3D MORPH CIRCUIT',
      subtitle:
        'Race 9 glowing rings through Bore Tunnels, Sky-Viaducts & the 208m Halo Ring. Morph freely [1–4] — [3] Delta Wing for high gates!',
      accent: '#2cf6ff',
      showCountdown: true,
    };
  }
  if (mode === 'prism_crown') {
    return {
      title: 'PRISM CROWN · ARENA CHASE',
      subtitle:
        'Grab the Golden Prism Crown ahead (+6 PTS/S at high speed, first to 180). Shoot carriers — Mirror Bank-Shots knock it loose in 1 hit!',
      accent: '#ffbe2e',
      showCountdown: true,
    };
  }
  if (mode === 'faction_war') {
    const def = pledgedFactionId ? FACTION_DEFINITIONS[pledgedFactionId] : null;
    const factionName = def ? def.displayName.toUpperCase() : 'THE WEAVERS';
    return {
      title: 'FACTION WAR · TERRITORY TUG-OF-WAR',
      subtitle: `Pledged to ${factionName} · First to 500 PTS. Silence Rival Relay Gates (+60), Overcharge Allied Builders (+20), Shatter Rival Structures (+10)!`,
      accent: def ? def.cssColor : '#ff3ea5',
      showCountdown: true,
    };
  }
  return {
    title: 'FREE ROAM · OPEN VECTOR FRONTIER',
    subtitle:
      'Roam freely across all 4 biomes, harvest Quanta, sync [E] Escort Wingmen, or switch arena modes anytime via [P].',
    accent: '#24ff9e',
    showCountdown: false,
  };
}

function computeCountdownLabel(
  elapsedSec: number,
  durationSec: number,
  showCountdown: boolean,
): string | null {
  if (!showCountdown) return null;
  if (elapsedSec < durationSec * 0.25) return '3';
  if (elapsedSec < durationSec * 0.5) return '2';
  if (elapsedSec < durationSec * 0.75) return '1';
  return 'GO!';
}

/**
 * Projects a 3D world match objective through `camera` into viewport pixel coordinates,
 * cleanly handling behind-camera targets and clamping off-screen objectives to padded
 * screen edges with an exact outward chevron bearing (`edgeAngleRad`).
 */
export function projectMatchObjectiveWaypoint(
  input: MatchObjectiveWaypointInput,
  camera: THREE.Camera,
  viewportW: number,
  viewportH: number,
): ProjectedObjectiveWaypoint {
  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const padX = Math.min(122, safeW * 0.14);
  const padTop = 76;
  const padBottom = 116;

  tmpWorldPos.set(input.worldX, input.worldY, input.worldZ);
  tmpViewPos.copy(tmpWorldPos).applyMatrix4(camera.matrixWorldInverse);
  const isBehind = tmpViewPos.z > -0.15;

  tmpNdcPos.copy(tmpWorldPos).project(camera);
  let rawX = (tmpNdcPos.x * 0.5 + 0.5) * safeW;
  let rawY = (-tmpNdcPos.y * 0.5 + 0.5) * safeH;

  const cx = safeW * 0.5;
  const cy = safeH * 0.5;
  const offScreen =
    isBehind ||
    !Number.isFinite(rawX) ||
    !Number.isFinite(rawY) ||
    rawX < padX ||
    rawX > safeW - padX ||
    rawY < padTop ||
    rawY > safeH - padBottom;

  let screenX = rawX;
  let screenY = rawY;
  let edgeAngleRad = 0;

  if (offScreen) {
    let dirX = isBehind ? tmpViewPos.x : rawX - cx;
    let dirY = isBehind ? -tmpViewPos.y : rawY - cy;
    if (Math.hypot(dirX, dirY) < 1e-4) {
      dirX = 0;
      dirY = 1;
    }
    edgeAngleRad = Math.atan2(dirY, dirX);

    const halfBoxW = Math.max(16, cx - padX);
    const maxUp = Math.max(16, cy - padTop);
    const maxDown = Math.max(16, safeH - padBottom - cy);
    const scaleX = Math.abs(dirX) > 1e-5 ? halfBoxW / Math.abs(dirX) : Infinity;
    const scaleY =
      Math.abs(dirY) > 1e-5 ? (dirY < 0 ? maxUp : maxDown) / Math.abs(dirY) : Infinity;
    const t = Math.min(scaleX, scaleY);
    screenX = cx + dirX * t;
    screenY = cy + dirY * t;
  }

  // Keep projected/clamped waypoint badges cleanly outside the top-right Match Scoreboard box
  const scoreboardLeft = safeW - 280;
  const scoreboardBottom = 212;
  if (screenX > scoreboardLeft && screenY < scoreboardBottom && safeH > scoreboardBottom + padBottom) {
    screenY = scoreboardBottom;
  }

  return {
    id: input.id,
    label: input.label,
    sublabel: input.sublabel ?? '',
    accent: input.accent,
    screenX,
    screenY,
    distanceM: Math.max(0, Math.round(input.distanceM)),
    offScreen,
    edgeAngleRad,
    icon: input.icon ?? 'diamond',
    subtle: Boolean(input.subtle),
  };
}

/**
 * Top-right Vector UI Live Match Scoreboard, centered Mode Intro Briefing + `3·2·1·GO!`
 * Countdown Banner, live 3D Projected Objective Waypoint Diamond, and non-blocking Victory Banner.
 * Cleanly hides when F3 Telemetry is open or during default Free-Roam without sparring/wingmen,
 * sitting above the bottom-right Minimap with zero overlap at 1280x720 and 1024x768.
 * Fully functional for headless Node verification tests (DOM writes guarded).
 */
export class MatchHud {
  private readonly panelEl: HTMLDivElement | null = null;
  private readonly briefingEl: HTMLDivElement | null = null;
  private readonly briefingTitleEl: HTMLDivElement | null = null;
  private readonly briefingSubEl: HTMLDivElement | null = null;
  private readonly briefingCountEl: HTMLDivElement | null = null;
  private readonly waypointEl: HTMLDivElement | null = null;
  private readonly wpGlyphEl: HTMLSpanElement | null = null;
  private readonly wpArrowEl: HTMLDivElement | null = null;
  private readonly wpLabelEl: HTMLSpanElement | null = null;
  private readonly wpSubEl: HTMLSpanElement | null = null;
  private readonly victoryEl: HTMLDivElement | null = null;
  private readonly victoryKickerEl: HTMLDivElement | null = null;
  private readonly victoryWinnerEl: HTMLDivElement | null = null;
  private readonly callbacks: MatchHudCallbacks;

  private lastPanelHtml = '';
  private lastVictorySig = '';
  private lastBriefingSig = '';
  private lastWaypoint: ProjectedObjectiveWaypoint | null = null;

  private briefingMode: MatchModeId | null = null;
  private briefingTitle = '';
  private briefingSubtitle = '';
  private briefingAccent = '#2cf6ff';
  private briefingShowCountdown = false;
  private briefingDurationSec = BRIEFING_COMPETITIVE_DURATION_SEC;
  private briefingRemainingSec = 0;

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

    const briefing = document.createElement('div');
    briefing.className = 'glow-match-briefing hidden';
    briefing.dataset['ref'] = 'matchBriefingBanner';
    briefing.innerHTML = /* html */ `
      <div class="glow-match-briefing-copy">
        <div class="glow-match-briefing-title" data-ref="briefingTitle"></div>
        <div class="glow-match-briefing-sub" data-ref="briefingSub"></div>
      </div>
      <div class="glow-match-briefing-count hidden" data-ref="briefingCount">3</div>
    `;
    container.appendChild(briefing);
    this.briefingEl = briefing;
    this.briefingTitleEl = briefing.querySelector('[data-ref="briefingTitle"]');
    this.briefingSubEl = briefing.querySelector('[data-ref="briefingSub"]');
    this.briefingCountEl = briefing.querySelector('[data-ref="briefingCount"]');

    const wp = document.createElement('div');
    wp.className = 'glow-match-waypoint hidden';
    wp.dataset['ref'] = 'matchObjectiveWaypoint';
    wp.innerHTML = /* html */ `
      <div class="glow-match-wp-marker">
        <div class="glow-match-wp-diamond"></div>
        <span class="glow-match-wp-glyph" data-ref="wpGlyph">◆</span>
        <div class="glow-match-wp-arrow hidden" data-ref="wpArrow"></div>
      </div>
      <div class="glow-match-wp-tag">
        <span class="glow-match-wp-tag-accent" data-ref="wpLabel"></span>
        <span class="glow-match-wp-sub" data-ref="wpSub"></span>
      </div>
    `;
    container.appendChild(wp);
    this.waypointEl = wp;
    this.wpGlyphEl = wp.querySelector('[data-ref="wpGlyph"]');
    this.wpArrowEl = wp.querySelector('[data-ref="wpArrow"]');
    this.wpLabelEl = wp.querySelector('[data-ref="wpLabel"]');
    this.wpSubEl = wp.querySelector('[data-ref="wpSub"]');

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

  /** Triggers the centered non-blocking Mode Intro Briefing & `3·2·1·GO!` Countdown Banner. */
  triggerBriefing(
    mode: MatchModeId,
    opts: { pledgedFactionId?: FactionId | null; durationSec?: number } = {},
  ): void {
    const copy = buildBriefingCopy(mode, opts.pledgedFactionId);
    const defaultDur = copy.showCountdown
      ? BRIEFING_COMPETITIVE_DURATION_SEC
      : BRIEFING_FREE_ROAM_DURATION_SEC;
    this.briefingMode = mode;
    this.briefingTitle = copy.title;
    this.briefingSubtitle = copy.subtitle;
    this.briefingAccent = copy.accent;
    this.briefingShowCountdown = copy.showCountdown;
    this.briefingDurationSec = Math.max(0.5, opts.durationSec ?? defaultDur);
    this.briefingRemainingSec = this.briefingDurationSec;
    this.lastBriefingSig = '';
  }

  /** Immediately hides any active Mode Briefing Banner. */
  dismissBriefing(): void {
    this.briefingRemainingSec = 0;
    this.briefingMode = null;
    this.briefingEl?.classList.add('hidden');
  }

  /** Returns the currently active briefing & countdown phase, or `null` when dismissed. */
  getActiveBriefing(): ActiveMatchBriefingState | null {
    if (!this.briefingMode || this.briefingRemainingSec <= 0) return null;
    const elapsed = Math.max(0, this.briefingDurationSec - this.briefingRemainingSec);
    return {
      mode: this.briefingMode,
      title: this.briefingTitle,
      subtitle: this.briefingSubtitle,
      accent: this.briefingAccent,
      countdownLabel: computeCountdownLabel(
        elapsed,
        this.briefingDurationSec,
        this.briefingShowCountdown,
      ),
      remainingSec: this.briefingRemainingSec,
      durationSec: this.briefingDurationSec,
    };
  }

  /** Returns the most recently generated top-right panel HTML (useful for headless assertions). */
  getLastRenderedPanelHtml(): string {
    return this.lastPanelHtml;
  }

  /** Returns the most recently projected 3D objective waypoint (or `null` when hidden). */
  getLastProjectedWaypoint(): ProjectedObjectiveWaypoint | null {
    return this.lastWaypoint;
  }

  update(state: MatchHudUpdateState): void {
    const dt = Math.max(0, Math.min(0.25, state.dt ?? 0));
    if (this.briefingRemainingSec > 0 && dt > 0) {
      this.briefingRemainingSec = Math.max(0, this.briefingRemainingSec - dt);
      if (this.briefingRemainingSec === 0) {
        this.briefingMode = null;
      }
    }

    const snap = state.snapshot;
    const wingmen = state.activeWingmen ?? [];
    const sparringOn = snap.mode === 'free_roam' && Boolean(snap.pvpSparring ?? snap.freeRoam?.enabled);
    const hasFreeRoamPill = sparringOn || wingmen.length > 0;

    const showPanel =
      state.visible &&
      !state.telemetryOpen &&
      (snap.mode !== 'free_roam' || hasFreeRoamPill);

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
        html = this.renderPrismCrown(snap, state.localPilotId, state);
      }

      if (this.panelEl) {
        this.panelEl.classList.remove('hidden');
        this.panelEl.classList.toggle('compact', snap.mode === 'free_roam');
        this.panelEl.style.setProperty('--match-accent', accent);
        if (html !== this.lastPanelHtml) {
          this.panelEl.innerHTML = html;
        }
      }
      this.lastPanelHtml = html;
    } else if (this.panelEl) {
      this.panelEl.classList.add('hidden');
    }

    // Mode Intro Briefing & 3·2·1·GO! Countdown Banner
    const activeBriefing = state.visible && snap.phase !== 'victory' ? this.getActiveBriefing() : null;
    if (this.briefingEl) {
      this.briefingEl.classList.toggle('hidden', !activeBriefing);
      if (activeBriefing) {
        const sig = `${activeBriefing.title}|${activeBriefing.subtitle}|${activeBriefing.countdownLabel ?? ''}|${activeBriefing.accent}`;
        if (sig !== this.lastBriefingSig) {
          this.briefingEl.style.setProperty('--briefing-accent', activeBriefing.accent);
          if (this.briefingTitleEl) this.briefingTitleEl.textContent = activeBriefing.title;
          if (this.briefingSubEl) this.briefingSubEl.textContent = activeBriefing.subtitle;
          if (this.briefingCountEl) {
            const hasCount = activeBriefing.countdownLabel !== null;
            this.briefingCountEl.classList.toggle('hidden', !hasCount);
            if (hasCount) {
              this.briefingCountEl.textContent = activeBriefing.countdownLabel;
              this.briefingCountEl.classList.toggle('is-go', activeBriefing.countdownLabel === 'GO!');
            }
          }
          this.lastBriefingSig = sig;
        }
      }
    }

    // Live 3D Projected World Objective Waypoint Diamond
    const wpInput = state.visible && snap.phase === 'active' ? (state.objectiveWaypoint ?? null) : null;
    if (wpInput && state.camera && (state.viewportW ?? 0) > 0 && (state.viewportH ?? 0) > 0) {
      const projected = projectMatchObjectiveWaypoint(
        wpInput,
        state.camera,
        state.viewportW!,
        state.viewportH!,
      );
      this.lastWaypoint = projected;

      if (this.waypointEl) {
        this.waypointEl.classList.remove('hidden');
        this.waypointEl.classList.toggle('subtle', projected.subtle);
        this.waypointEl.style.setProperty('--wp-accent', projected.accent);
        this.waypointEl.style.left = `${projected.screenX.toFixed(1)}px`;
        this.waypointEl.style.top = `${projected.screenY.toFixed(1)}px`;
        if (this.wpGlyphEl) {
          this.wpGlyphEl.textContent = projected.icon === 'star' ? '★' : '◆';
        }
        if (this.wpLabelEl) {
          this.wpLabelEl.textContent = `${projected.icon === 'star' ? '★' : '◆'} ${projected.label}`;
        }
        if (this.wpSubEl) {
          this.wpSubEl.textContent = projected.sublabel;
        }
        if (this.wpArrowEl) {
          this.wpArrowEl.classList.toggle('hidden', !projected.offScreen);
          if (projected.offScreen) {
            const arrowDist = 17;
            const ax = Math.cos(projected.edgeAngleRad) * arrowDist;
            const ay = Math.sin(projected.edgeAngleRad) * arrowDist;
            this.wpArrowEl.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px) rotate(${projected.edgeAngleRad.toFixed(3)}rad)`;
          }
        }
      }
    } else {
      this.lastWaypoint = null;
      this.waypointEl?.classList.add('hidden');
    }

    // Non-blocking centered Victory Banner
    const showVictory = state.visible && snap.phase === 'victory';
    if (this.victoryEl) {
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

  private renderPrismCrown(
    snap: MatchModeSnapshot,
    localPilotId: number,
    state: MatchHudUpdateState,
  ): string {
    const pc = snap.prismCrown;
    if (!pc) return '';
    const goal = snap.scoreLimit ?? 180;
    const rem = Math.max(0, (snap.timeLimitSec ?? 240) - snap.elapsedSec);

    const computedDistM =
      state.crownDistanceM !== undefined && Number.isFinite(state.crownDistanceM)
        ? Math.max(0, Math.round(state.crownDistanceM))
        : state.playerPos
          ? Math.max(
              0,
              Math.round(
                Math.hypot(
                  pc.x - state.playerPos.x,
                  pc.y - state.playerPos.y,
                  pc.z - state.playerPos.z,
                ),
              ),
            )
          : null;
    const distSuffix = computedDistM !== null ? ` · ${computedDistM}M` : '';

    let carrierText = `UNCLAIMED${distSuffix}`;
    if (pc.carrierId !== null) {
      if (pc.carrierId === localPilotId) {
        carrierText = 'CROWN · YOU';
      } else {
        const tag = pc.carrierIsAi ? ' [AI]' : '';
        carrierText = `CROWN · ${safeText(pc.carrierName ?? `PILOT-${pc.carrierId}`)}${tag}${distSuffix}`;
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
    this.briefingEl?.remove();
    this.waypointEl?.remove();
    this.victoryEl?.remove();
  }
}
