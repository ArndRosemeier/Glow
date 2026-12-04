import * as THREE from 'three';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  type FactionId,
} from '../factions/index.ts';
import {
  COALITION_ACCENT_CSS,
  getNextFastMatchUnlockTier,
} from '../net/matchModes.ts';
import type {
  CoalitionRoomRules,
  MatchModeId,
  MatchModeSnapshot,
} from '../net/protocol.ts';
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

export interface WaypointAvoidRect {
  readonly x: number;
  readonly y: number;
  readonly halfW: number;
  readonly halfH: number;
}

export interface MatchHudUpdateState {
  readonly visible: boolean;
  readonly telemetryOpen: boolean;
  readonly snapshot: MatchModeSnapshot;
  readonly localPilotId: number;
  readonly dt?: number;
  readonly pledgedFactionId?: FactionId | null;
  readonly activeWingmen?: readonly MatchHudWingmanInfo[];
  readonly showFrontlinePanel?: boolean;
  readonly objectiveWaypoint?: MatchObjectiveWaypointInput | null;
  readonly avoidRects?: readonly WaypointAvoidRect[];
  readonly camera?: THREE.Camera;
  readonly viewportW?: number;
  readonly viewportH?: number;
}

export interface MatchHudCallbacks {
  onRematch?: () => void;
  onOpenWarRoom?: () => void;
  onUiInteract?: () => void;
}

const MATCH_HUD_STYLE_ID = 'glow-match-hud-styles';
const BRIEFING_ASSAULT_DURATION_SEC = 4.0;
const BRIEFING_GRID_WAR_DURATION_SEC = 2.8;

const MATCH_HUD_CSS = /* css */ `
.glow-match-hud {
  position: fixed;
  top: 58px;
  right: 18px;
  width: 256px;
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
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--match-accent, #2cf6ff);
}
.glow-match-meta {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: rgba(218, 240, 255, 0.9);
  text-transform: uppercase;
  white-space: nowrap;
}
.glow-match-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.glow-match-tag {
  padding: 1px 5px;
  background: rgba(6, 16, 32, 0.85);
  border: 1px solid rgba(148, 200, 232, 0.26);
  font-size: 7.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  color: rgba(196, 230, 252, 0.86);
  text-transform: uppercase;
}
.glow-match-tug {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.glow-match-tug-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
}
.glow-match-tug-bar {
  display: flex;
  width: 100%;
  height: 6px;
  background: rgba(10, 20, 36, 0.9);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.glow-match-tug-hp {
  height: 100%;
  background: linear-gradient(90deg, #1bb6e6, #2ee6ff);
  transition: width 0.15s linear;
}
.glow-match-tug-ic {
  height: 100%;
  background: linear-gradient(90deg, #ff5a2a, #ff914d);
  transition: width 0.15s linear;
}
.glow-match-stat-grid {
  display: grid;
  grid-template-columns: 0.82fr 1.18fr;
  gap: 4px;
}
.glow-match-stat-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 6px;
  background: rgba(5, 13, 25, 0.78);
  border: 1px solid rgba(44, 246, 255, 0.16);
  font-size: 8px;
  letter-spacing: 0.06em;
  color: var(--gvec-text-dim);
  white-space: nowrap;
}
.glow-match-stat-cell strong {
  color: #f4fdff;
  font-weight: 700;
  white-space: nowrap;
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
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: var(--chip-accent, #2cf6ff);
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
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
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
  width: min(520px, 84vw);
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
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.56);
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
  top: 84px;
  left: 50%;
  transform: translateX(-50%);
  min-width: 340px;
  max-width: min(470px, 90vw);
  padding: 13px 18px;
  background:
    linear-gradient(180deg, rgba(255, 190, 46, 0.14) 0%, rgba(4, 10, 22, 0.95) 55%),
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
  gap: 7px;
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
  letter-spacing: 0.22em;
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
.glow-match-victory-breakdown {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.09em;
  color: rgba(214, 240, 255, 0.88);
  line-height: 1.45;
}
.glow-match-victory-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
.glow-match-status-banner {
  position: fixed;
  top: 94px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 16px;
  background: rgba(5, 11, 22, 0.92);
  border: 1px solid var(--banner-accent, #ffbe2e);
  border-left: 3px solid var(--banner-accent, #ffbe2e);
  border-right: 3px solid var(--banner-accent, #ffbe2e);
  clip-path: var(--gvec-chamfer-sm);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.62), 0 0 18px rgba(255, 190, 46, 0.28);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--banner-accent, #ffbe2e);
  text-shadow: 0 0 10px rgba(255, 190, 46, 0.4);
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
  z-index: 26;
}
.glow-match-status-banner.hidden {
  display: none;
}
@media (max-width: 1160px) {
  .glow-match-hud {
    right: 12px;
    top: 54px;
    width: 222px;
  }
}
`;

const FORM_SLOT_SHORT: Readonly<Record<PlayerFormId, string>> = {
  cycle: '[1] CYCLE',
  hover_prism: '[2] HOVER',
  delta_wing: '[3] DELTA',
  siege_monolith: '[4] SIEGE',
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

function ruleCombatTag(rules: CoalitionRoomRules): string {
  if (rules.combatRule === 'coop_alliance') return 'CO-OP';
  if (rules.combatRule === 'free_for_all') return 'FFA';
  return '2V2 PVP';
}

function ruleUnlockTag(rules: CoalitionRoomRules): string {
  if (rules.unlockRule === 'fast_match') return 'FAST UNLOCK';
  if (rules.unlockRule === 'keep_save') return 'SAVE UNLOCKS';
  return 'ALL 4 SLOTS';
}

function ruleAiDiffTag(rules: CoalitionRoomRules): string {
  return `AI ${(rules.aiDifficulty ?? 'standard').toUpperCase()}`;
}

function buildBriefingCopy(
  mode: MatchModeId,
  pledgedFactionId?: FactionId | null,
): { title: string; subtitle: string; accent: string; showCountdown: boolean } {
  const def = pledgedFactionId ? FACTION_DEFINITIONS[pledgedFactionId] : null;
  const facName = def ? def.displayName.toUpperCase() : 'THE WEAVERS';
  if (mode === 'capture_the_flag') {
    return {
      title: 'CAPTURE THE FLAG · COMPETITIVE ARENA',
      subtitle: `${facName} · Opponents-only carry (-40% Spd · 30m Flyer Cap · No Self-Return). Deliver the enemy flag to your stand to score! Watch for Neutral Wardens.`,
      accent: '#ff4270',
      showCountdown: true,
    };
  }
  if (mode === 'stock_tournament') {
    return {
      title: 'TOURNAMENT · LIMITED LIVES ARENA',
      subtitle: `${facName} · Pure Neutral Ground with 65m Energy Ceiling. Outlast every rival contender! Going on a rampage draws Neutral Warden Bounty Lock.`,
      accent: '#24ff9e',
      showCountdown: true,
    };
  }
  if (mode === 'citadel_assault') {
    return {
      title: 'CITADEL ASSAULT · 3-PHASE COALITION MATCH',
      subtitle: `${facName} · Border Clash → Nexus Conduit Surge → Citadel Siege. Capture Checkpoints, claim Nexus Surges, and shatter both enemy Sovereign Citadels!`,
      accent: '#ffbe2e',
      showCountdown: true,
    };
  }
  return {
    title: 'COALITION GRID WAR · PERSISTENT FRONTIER',
    subtitle: `${facName} · Capture the 16 Border Checkpoints, silence enemy Relay Gates, and shatter both enemy Sovereign Citadels. Neutral Nexus stays a sanctuary!`,
    accent: def ? def.cssColor : '#2ee6ff',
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
  avoidRects?: readonly WaypointAvoidRect[],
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
  const rawX = (tmpNdcPos.x * 0.5 + 0.5) * safeW;
  const rawY = (-tmpNdcPos.y * 0.5 + 0.5) * safeH;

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

  const scoreboardLeft = safeW - 284;
  const scoreboardBottom = 228;
  if (screenX > scoreboardLeft && screenY < scoreboardBottom && safeH > scoreboardBottom + padBottom) {
    screenY = scoreboardBottom;
  }

  // Offset on-screen objective markers vertically away from locked target brackets & pilot labels
  if (!offScreen && avoidRects && avoidRects.length > 0) {
    const wpHalfW = 72;
    const wpHalfH = 26;
    const gap = 8;
    for (let pass = 0; pass < 3; pass++) {
      let shifted = false;
      for (let i = 0; i < avoidRects.length; i++) {
        const rect = avoidRects[i]!;
        const dx = Math.abs(screenX - rect.x);
        const dy = Math.abs(screenY - rect.y);
        if (dx < wpHalfW + rect.halfW && dy < wpHalfH + rect.halfH) {
          const aboveY = rect.y - rect.halfH - wpHalfH - gap;
          const belowY = rect.y + rect.halfH + wpHalfH + gap;
          if (aboveY >= padTop) {
            screenY = aboveY;
          } else if (belowY <= safeH - padBottom) {
            screenY = belowY;
          } else {
            screenY = Math.max(padTop, Math.min(safeH - padBottom, aboveY));
          }
          shifted = true;
        }
      }
      if (!shifted) break;
    }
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
 * Top-right Vector UI **Coalition Frontline HUD**, centered Mode Intro Briefing,
 * live 3D Projected Objective Waypoint Diamond, and non-blocking Coalition Victory Banner.
 * Cleanly hides when F3 Telemetry is open; sits cleanly above the bottom-right Minimap
 * at both `1280×720` and `1024×768`. Safe no-op in headless Node tests.
 */
export class MatchHud {
  private readonly panelEl: HTMLDivElement | null = null;
  private readonly statusBannerEl: HTMLDivElement | null = null;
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
  private readonly victoryBreakdownEl: HTMLDivElement | null = null;
  private readonly rematchBtnEl: HTMLButtonElement | null = null;
  private readonly callbacks: MatchHudCallbacks;

  private lastPanelHtml = '';
  private lastStatusBannerSig = '';
  private lastVictorySig = '';
  private lastBriefingSig = '';
  private lastWaypoint: ProjectedObjectiveWaypoint | null = null;
  private statusBannerVisible = false;
  private victoryVisible = false;

  private briefingMode: MatchModeId | null = null;
  private briefingTitle = '';
  private briefingSubtitle = '';
  private briefingAccent = '#2cf6ff';
  private briefingShowCountdown = false;
  private briefingDurationSec = BRIEFING_ASSAULT_DURATION_SEC;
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

    const statusBanner = document.createElement('div');
    statusBanner.className = 'glow-match-status-banner hidden';
    statusBanner.dataset['ref'] = 'matchStatusBanner';
    container.appendChild(statusBanner);
    this.statusBannerEl = statusBanner;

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
      <div class="glow-match-victory-kicker" data-ref="victoryKicker">COALITION VICTORY</div>
      <div class="glow-match-victory-winner" data-ref="victoryWinner">HARMONIC PACT</div>
      <div class="glow-match-victory-breakdown" data-ref="victoryBreakdown"></div>
      <div class="glow-match-victory-actions">
        <button type="button" class="gvec-btn" style="padding:7px 14px;" data-action="rematch" data-ref="rematchBtn">REMATCH</button>
        <button type="button" class="gvec-btn gvec-btn-ghost" style="padding:7px 14px;" data-action="warRoom">WAR ROOM [P]</button>
      </div>
    `;
    victory.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-action]');
      if (!btn) return;
      ev.stopPropagation();
      this.callbacks.onUiInteract?.();
      if (btn.dataset['action'] === 'rematch') {
        this.callbacks.onRematch?.();
      } else if (btn.dataset['action'] === 'warRoom') {
        this.callbacks.onOpenWarRoom?.();
      }
    });
    container.appendChild(victory);
    this.victoryEl = victory;
    this.victoryKickerEl = victory.querySelector('[data-ref="victoryKicker"]');
    this.victoryWinnerEl = victory.querySelector('[data-ref="victoryWinner"]');
    this.victoryBreakdownEl = victory.querySelector('[data-ref="victoryBreakdown"]');
    this.rematchBtnEl = victory.querySelector('[data-ref="rematchBtn"]');
  }

  triggerBriefing(
    mode: MatchModeId,
    opts: { pledgedFactionId?: FactionId | null; durationSec?: number } = {},
  ): void {
    const copy = buildBriefingCopy(mode, opts.pledgedFactionId);
    const defaultDur = copy.showCountdown
      ? BRIEFING_ASSAULT_DURATION_SEC
      : BRIEFING_GRID_WAR_DURATION_SEC;
    this.briefingMode = mode;
    this.briefingTitle = copy.title;
    this.briefingSubtitle = copy.subtitle;
    this.briefingAccent = copy.accent;
    this.briefingShowCountdown = copy.showCountdown;
    this.briefingDurationSec = Math.max(0.5, opts.durationSec ?? defaultDur);
    this.briefingRemainingSec = this.briefingDurationSec;
    this.lastBriefingSig = '';
  }

  dismissBriefing(): void {
    this.briefingRemainingSec = 0;
    this.briefingMode = null;
    this.briefingEl?.classList.add('hidden');
  }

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

  getLastProjectedWaypoint(): ProjectedObjectiveWaypoint | null {
    return this.lastWaypoint;
  }

  isStatusBannerVisible(): boolean {
    return this.statusBannerVisible;
  }

  isVictoryVisible(): boolean {
    return this.victoryVisible;
  }

  update(state: MatchHudUpdateState): void {
    const safeDt = Math.max(0, Math.min(0.25, state.dt ?? 0));
    if (this.briefingRemainingSec > 0) {
      this.briefingRemainingSec = Math.max(0, this.briefingRemainingSec - safeDt);
      if (this.briefingRemainingSec === 0) {
        this.briefingMode = null;
      }
    }

    const snap = state.snapshot;
    const war = snap.war;
    const wingmen = state.activeWingmen ?? [];
    const showPanel =
      state.visible &&
      !state.telemetryOpen &&
      (state.showFrontlinePanel ?? true);

    if (this.panelEl) {
      if (!showPanel) {
        this.panelEl.classList.add('hidden');
      } else {
        this.panelEl.classList.remove('hidden');
        const accent =
          snap.mode === 'capture_the_flag'
            ? '#ff4270'
            : snap.mode === 'stock_tournament'
              ? '#24ff9e'
              : snap.mode === 'citadel_assault'
                ? '#ffbe2e'
                : COALITION_ACCENT_CSS.harmonic_pact;
        this.panelEl.style.setProperty('--match-accent', accent);
        const html = this.buildFrontlinePanelHtml(snap, state.localPilotId, wingmen);
        if (html !== this.lastPanelHtml) {
          this.panelEl.innerHTML = html;
          this.lastPanelHtml = html;
        }
      }
    }

    // Top-center Competitive Status Banner (Flag Carrier / Eliminated Spectator / Warden Bounty Lock)
    let bannerText = '';
    let bannerAccent = '#ffbe2e';
    if (state.visible && !state.telemetryOpen && snap.phase === 'active') {
      const ctf = war.ctf;
      const localCarrying =
        ctf !== undefined &&
        (ctf.flags.harmonic_pact.carrierPilotId === state.localPilotId ||
          ctf.flags.iron_concord.carrierPilotId === state.localPilotId);
      const localStock = war.tournament?.stocks.find((s) => s.pilotId === state.localPilotId);
      const localBounty = war.wardenBounties?.find((b) => b.pilotId === state.localPilotId);

      if (localStock?.eliminated) {
        bannerText = '✕ ELIMINATED · SPECTATOR ORBIT · AWAITING MATCH CONCLUSION';
        bannerAccent = '#ff4270';
      } else if (localCarrying) {
        bannerText = '⚑ CARRYING FLAG · -40% SPD · 30M CAP · RETURN TO STAND';
        bannerAccent = '#ffbe2e';
      } else if (localBounty && localBounty.remainingSec > 0) {
        bannerText = `⚠ WARDEN BOUNTY LOCK (${Math.ceil(localBounty.remainingSec)}S) · NEUTRAL WARDENS HUNTING`;
        bannerAccent = '#dceeff';
      }
    }
    this.statusBannerVisible = bannerText.length > 0;
    if (this.statusBannerEl) {
      if (bannerText) {
        this.statusBannerEl.classList.remove('hidden');
        const sig = `${bannerAccent}|${bannerText}`;
        if (sig !== this.lastStatusBannerSig) {
          this.statusBannerEl.style.setProperty('--banner-accent', bannerAccent);
          this.statusBannerEl.textContent = bannerText;
          this.lastStatusBannerSig = sig;
        }
      } else {
        this.statusBannerEl.classList.add('hidden');
        this.lastStatusBannerSig = '';
      }
    }

    // Victory banner
    this.victoryVisible = Boolean(state.visible && snap.phase === 'victory');
    if (this.victoryEl) {
      if (this.victoryVisible) {
        this.victoryEl.classList.remove('hidden');
        const kicker =
          snap.victoryReason === 'ctf_cap_limit' || snap.victoryReason === 'ctf_timer'
            ? 'CAPTURE THE FLAG · VICTORY'
            : snap.victoryReason === 'last_standing'
              ? 'TOURNAMENT · LAST CONTENDER STANDING'
              : snap.victoryReason === 'citadels_shattered'
                ? 'ENEMY CITADELS SHATTERED · VICTORY'
                : snap.mode === 'citadel_assault'
                  ? 'CITADEL ASSAULT COMPLETE'
                  : `GRID WAR WAVE ${war.campaignWave} COMPLETE`;
        const winner = (snap.winnerLabel ?? 'DRAW').toUpperCase();
        const mvpLine = war.mvpPilotName
          ? ` · MVP: ${safeText(war.mvpPilotName)}`
          : '';
        let breakdown: string;
        if (snap.mode === 'capture_the_flag' && war.ctf) {
          const topStats = war.pilotStats
            .slice()
            .sort((a, b) => b.kills - a.kills)
            .slice(0, 2)
            .map((p) => `${safeText(p.name)} ${p.kills}K/${p.deaths ?? 0}D`)
            .join(' · ');
          breakdown =
            `HARMONIC PACT ${war.ctf.captures.harmonic_pact} — ${war.ctf.captures.iron_concord} IRON CONCORD (FIRST TO ${war.ctf.scoreLimit})` +
            (topStats ? ` · ${topStats}` : '') +
            mvpLine;
        } else if (snap.mode === 'stock_tournament' && war.tournament) {
          const topStats = war.pilotStats
            .slice()
            .sort((a, b) => b.kills - a.kills)
            .slice(0, 3)
            .map((p) => `${safeText(p.name)} ${p.kills}K/${p.deaths ?? 0}D`)
            .join(' · ');
          breakdown =
            `SURVIVORS ${war.tournament.alivePilots}/${war.tournament.totalPilots}` +
            (topStats ? ` · ${topStats}` : '') +
            mvpLine;
        } else {
          breakdown =
            `HARMONIC PACT ${Math.round(war.coalitionScores.harmonic_pact)} PTS (${war.checkpointsHeldByCoalition.harmonic_pact} CP · ${war.citadelsStandingByCoalition.harmonic_pact}/2 CIT) · ` +
            `IRON CONCORD ${Math.round(war.coalitionScores.iron_concord)} PTS (${war.checkpointsHeldByCoalition.iron_concord} CP · ${war.citadelsStandingByCoalition.iron_concord}/2 CIT)${mvpLine}`;
        }
        const sig = `${kicker}|${winner}|${breakdown}`;
        if (sig !== this.lastVictorySig) {
          if (this.victoryKickerEl) this.victoryKickerEl.textContent = kicker;
          if (this.victoryWinnerEl) this.victoryWinnerEl.textContent = winner;
          if (this.victoryBreakdownEl) this.victoryBreakdownEl.textContent = breakdown;
          if (this.rematchBtnEl) {
            this.rematchBtnEl.textContent =
              snap.mode === 'grid_war' ? 'NEXT WAVE' : 'REMATCH';
          }
          this.lastVictorySig = sig;
        }
      } else {
        this.victoryEl.classList.add('hidden');
      }
    }

    // Briefing banner
    const activeBriefing = this.getActiveBriefing();
    if (this.briefingEl) {
      if (state.visible && !state.telemetryOpen && activeBriefing && snap.phase === 'active') {
        this.briefingEl.classList.remove('hidden');
        const sig = `${activeBriefing.mode}|${activeBriefing.title}|${activeBriefing.countdownLabel ?? ''}`;
        if (sig !== this.lastBriefingSig) {
          this.briefingEl.style.setProperty('--briefing-accent', activeBriefing.accent);
          if (this.briefingTitleEl) this.briefingTitleEl.textContent = activeBriefing.title;
          if (this.briefingSubEl) this.briefingSubEl.textContent = activeBriefing.subtitle;
          if (this.briefingCountEl) {
            if (activeBriefing.countdownLabel) {
              this.briefingCountEl.textContent = activeBriefing.countdownLabel;
              this.briefingCountEl.classList.remove('hidden');
              this.briefingCountEl.classList.toggle('is-go', activeBriefing.countdownLabel === 'GO!');
            } else {
              this.briefingCountEl.classList.add('hidden');
            }
          }
          this.lastBriefingSig = sig;
        }
      } else {
        this.briefingEl.classList.add('hidden');
      }
    }

    // 3D Projected Objective Waypoint
    if (
      state.visible &&
      !state.telemetryOpen &&
      snap.phase === 'active' &&
      state.objectiveWaypoint &&
      state.camera &&
      state.viewportW &&
      state.viewportH
    ) {
      const projected = projectMatchObjectiveWaypoint(
        state.objectiveWaypoint,
        state.camera,
        state.viewportW,
        state.viewportH,
        state.avoidRects,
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
          this.wpLabelEl.textContent = projected.label;
        }
        if (this.wpSubEl) {
          this.wpSubEl.textContent = projected.sublabel;
          this.wpSubEl.style.display = projected.sublabel ? 'inline' : 'none';
        }
        if (this.wpArrowEl) {
          if (projected.offScreen) {
            this.wpArrowEl.classList.remove('hidden');
            const deg = (projected.edgeAngleRad * 180) / Math.PI;
            const ox = Math.cos(projected.edgeAngleRad) * 16;
            const oy = Math.sin(projected.edgeAngleRad) * 16;
            this.wpArrowEl.style.transform = `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px) rotate(${deg.toFixed(1)}deg)`;
          } else {
            this.wpArrowEl.classList.add('hidden');
          }
        }
      }
    } else {
      this.lastWaypoint = null;
      this.waypointEl?.classList.add('hidden');
    }
  }

  private buildFrontlinePanelHtml(
    snap: MatchModeSnapshot,
    localPilotId: number,
    wingmen: readonly MatchHudWingmanInfo[],
  ): string {
    const war = snap.war;
    const rules = war.rules;
    const clockText =
      snap.timeLimitSec !== null
        ? formatClockMmSs(Math.max(0, snap.timeLimitSec - snap.elapsedSec))
        : 'OPEN WORLD';

    // Competitive Mode 1: CAPTURE THE FLAG HUD
    if (snap.mode === 'capture_the_flag' && war.ctf) {
      const ctf = war.ctf;
      const hpCaps = ctf.captures.harmonic_pact;
      const icCaps = ctf.captures.iron_concord;
      const total = hpCaps + icCaps;
      const hpPct = total > 0 ? Math.max(12, Math.min(88, Math.round((hpCaps / total) * 100))) : 50;
      const icPct = 100 - hpPct;
      const arenaSpanM = Math.round((war.arenaHalfExtent ?? 600) * 2);

      const fmtFlagStatus = (flag: typeof ctf.flags.harmonic_pact): string => {
        if (flag.status === 'carried') {
          return `CARRIED · ${safeText((flag.carrierName ?? 'PILOT').slice(0, 10))}`;
        }
        if (flag.status === 'dropped') return 'DROPPED (FIELD)';
        return 'AT STAND';
      };

      let ctfHtml =
        `<div class="glow-match-tags">` +
        `<span class="glow-match-tag">${arenaSpanM}M ARENA</span>` +
        `<span class="glow-match-tag">FIRST TO ${ctf.scoreLimit}</span>` +
        `<span class="glow-match-tag">${ruleAiDiffTag(rules)}</span>` +
        `</div>` +
        `<div class="glow-match-tug">` +
        `<div class="glow-match-tug-head">` +
        `<span style="color:#2ee6ff;">HARMONIC ${hpCaps}</span>` +
        `<span style="color:#ff6e40;">${icCaps} IRON</span>` +
        `</div>` +
        `<div class="glow-match-tug-bar">` +
        `<div class="glow-match-tug-hp" style="width:${hpPct}%;"></div>` +
        `<div class="glow-match-tug-ic" style="width:${icPct}%;"></div>` +
        `</div>` +
        `</div>` +
        `<div class="glow-match-chip" style="--chip-accent:#2ee6ff;"><span>⚑ HARMONIC</span><span>${fmtFlagStatus(ctf.flags.harmonic_pact)}</span></div>` +
        `<div class="glow-match-chip" style="--chip-accent:#ff6e40;"><span>⚑ IRON</span><span>${fmtFlagStatus(ctf.flags.iron_concord)}</span></div>`;

      const bounty = war.wardenBounties?.[0];
      if (bounty && bounty.remainingSec > 0) {
        ctfHtml += `<div class="glow-match-chip" style="--chip-accent:#dceeff;"><span>⚠ WARDEN LOCK</span><span>${safeText(bounty.name.slice(0, 10))} ${Math.ceil(bounty.remainingSec)}S</span></div>`;
      }

      return (
        `<div class="glow-match-head">` +
        `<span class="glow-match-title">CAPTURE THE FLAG</span>` +
        `<span class="glow-match-meta">${clockText}</span>` +
        `</div>` +
        ctfHtml
      );
    }

    // Competitive Mode 2: STOCK TOURNAMENT HUD
    if (snap.mode === 'stock_tournament' && war.tournament) {
      const t = war.tournament;
      const arenaSpanM = Math.round((war.arenaHalfExtent ?? 600) * 2);
      const localStock = t.stocks.find((s) => s.pilotId === localPilotId);
      const localLives = localStock ? localStock.lives : t.stockLives;
      const hearts =
        localStock?.eliminated
          ? 'ELIMINATED'
          : '♥'.repeat(Math.max(0, Math.min(7, localLives))) || '0';

      const sortedStocks = [...t.stocks]
        .sort((a, b) => {
          if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
          if (b.lives !== a.lives) return b.lives - a.lives;
          return a.pilotId - b.pilotId;
        })
        .slice(0, 4);

      const rows = sortedStocks
        .map((s) => {
          const def = FACTION_DEFINITIONS[s.factionId];
          const livesStr = s.eliminated ? 'OUT' : `${s.lives}♥`;
          return (
            `<div class="glow-match-stat-cell" style="opacity:${s.eliminated ? '0.45' : '1'};">` +
            `<span style="color:${def.cssColor};">${safeText(s.name.slice(0, 10))}</span>` +
            `<strong>${livesStr}</strong>` +
            `</div>`
          );
        })
        .join('');

      let tournHtml =
        `<div class="glow-match-tags">` +
        `<span class="glow-match-tag">${ruleCombatTag(rules)}</span>` +
        `<span class="glow-match-tag">${arenaSpanM}M ARENA</span>` +
        `<span class="glow-match-tag">${ruleAiDiffTag(rules)}</span>` +
        `</div>` +
        `<div class="glow-match-stat-grid">` +
        `<div class="glow-match-stat-cell"><span>LIVES</span><strong style="color:${localStock?.eliminated ? '#ff4270' : '#24ff9e'};">${hearts}</strong></div>` +
        `<div class="glow-match-stat-cell"><span>ALIVE</span><strong>${t.alivePilots}/${t.totalPilots}</strong></div>` +
        `</div>` +
        `<div class="glow-match-stat-grid">${rows}</div>`;

      const bounty = war.wardenBounties?.[0];
      if (bounty && bounty.remainingSec > 0) {
        tournHtml += `<div class="glow-match-chip" style="--chip-accent:#dceeff;"><span>⚠ WARDEN LOCK</span><span>${safeText(bounty.name.slice(0, 10))} ${Math.ceil(bounty.remainingSec)}S</span></div>`;
      }

      return (
        `<div class="glow-match-head">` +
        `<span class="glow-match-title">TOURNAMENT</span>` +
        `<span class="glow-match-meta">${clockText}</span>` +
        `</div>` +
        tournHtml
      );
    }

    const isAssault = snap.mode === 'citadel_assault';
    const title = isAssault ? 'CITADEL ASSAULT' : `GRID WAR · W${war.campaignWave}`;

    let bodyHtml = '';

    // Active rule mini-tags
    bodyHtml +=
      `<div class="glow-match-tags">` +
      `<span class="glow-match-tag">${ruleCombatTag(rules)}</span>` +
      `<span class="glow-match-tag">${ruleUnlockTag(rules)}</span>` +
      `<span class="glow-match-tag">${ruleAiDiffTag(rules)}</span>` +
      `</div>`;

    // Coalition tug-of-war bar OR 4-faction FFA standings
    if (rules.combatRule === 'free_for_all') {
      const sorted = [...ALL_FACTION_IDS].sort(
        (a, b) => war.factionScores[b] - war.factionScores[a],
      );
      const topScore = Math.max(100, war.factionScores[sorted[0]!] ?? 100);
      bodyHtml += sorted
        .map((fid) => {
          const def = FACTION_DEFINITIONS[fid];
          const score = Math.round(war.factionScores[fid]);
          const pct = Math.min(100, Math.round((score / topScore) * 100));
          return (
            `<div class="glow-match-fbar-row">` +
            `<div class="glow-match-fbar-head">` +
            `<span style="color:${def.cssColor};">${def.shortCode}</span>` +
            `<span>${score} PTS · ${war.checkpointsHeldByFaction[fid]} CP</span>` +
            `</div>` +
            `<div class="glow-match-fbar-track"><div class="glow-match-fbar-fill" style="width:${pct}%;background:${def.cssColor};"></div></div>` +
            `</div>`
          );
        })
        .join('');
    } else {
      const hpScore = Math.round(war.coalitionScores.harmonic_pact);
      const icScore = Math.round(war.coalitionScores.iron_concord);
      const total = hpScore + icScore;
      const hpPct = total > 0 ? Math.max(8, Math.min(92, Math.round((hpScore / total) * 100))) : 50;
      const icPct = 100 - hpPct;
      bodyHtml +=
        `<div class="glow-match-tug">` +
        `<div class="glow-match-tug-head">` +
        `<span style="color:#2ee6ff;">HARMONIC ${hpScore}</span>` +
        `<span style="color:#ff6e40;">${icScore} IRON</span>` +
        `</div>` +
        `<div class="glow-match-tug-bar">` +
        `<div class="glow-match-tug-hp" style="width:${hpPct}%;"></div>` +
        `<div class="glow-match-tug-ic" style="width:${icPct}%;"></div>` +
        `</div>` +
        `</div>`;
    }

    // Strategic Checkpoints & Sovereign Citadels row
    bodyHtml +=
      `<div class="glow-match-stat-grid">` +
      `<div class="glow-match-stat-cell"><span>CP</span><strong>${war.checkpointsHeldByCoalition.harmonic_pact}–${war.checkpointsHeldByCoalition.iron_concord}</strong></div>` +
      `<div class="glow-match-stat-cell"><span>CITADELS</span><strong>${war.citadelsStandingByCoalition.harmonic_pact}/2 · ${war.citadelsStandingByCoalition.iron_concord}/2</strong></div>` +
      `</div>`;

    // Citadel Assault Phase / Nexus Conduit Surge bar
    if (isAssault) {
      const surge = war.nexusSurge;
      if (surge.active) {
        const pct = Math.round(surge.captureProgress * 100);
        const chipAccent = surge.contested ? '#ff3a5c' : '#ffbe2e';
        bodyHtml +=
          `<div class="glow-match-chip" style="--chip-accent:${chipAccent};">` +
          `<span>⚡ NEXUS SURGE #${surge.surgeNumber}</span>` +
          `<span>${Math.ceil(surge.remainingSec)}S</span>` +
          `</div>` +
          `<div class="glow-match-fbar-track"><div class="glow-match-fbar-fill" style="width:${pct}%;background:${chipAccent};"></div></div>`;
      } else {
        const phaseLabel =
          war.assaultPhase === 'citadel_siege'
            ? 'PHASE 3 · CITADEL SIEGE'
            : `PHASE 1 · SURGE ${formatClockMmSs(surge.timeToNextSec)}`;
        bodyHtml += `<div class="glow-match-chip" style="--chip-accent:#2cf6ff;"><span>${phaseLabel}</span></div>`;
      }
    }

    // Fast-Match unlock progress bar
    if (rules.unlockRule === 'fast_match') {
      const localStat = war.pilotStats.find((s) => s.pilotId === localPilotId);
      const nextTier = getNextFastMatchUnlockTier(localStat?.warProgress ?? 0);
      const pct = Math.round(nextTier.fraction * 100);
      const label = nextTier.nextFormId
        ? `NEXT ${FORM_SLOT_SHORT[nextTier.nextFormId]}`
        : 'ALL 4 SLOTS ACTIVE';
      const val = nextTier.nextFormId
        ? `${nextTier.currentProgress}/${nextTier.targetProgress}`
        : 'MAX';
      bodyHtml +=
        `<div class="glow-match-fbar-row">` +
        `<div class="glow-match-fbar-head"><span style="color:#ffbe2e;">${label}</span><span>${val}</span></div>` +
        `<div class="glow-match-fbar-track"><div class="glow-match-fbar-fill" style="width:${pct}%;background:#ffbe2e;"></div></div>` +
        `</div>`;
    }

    // Active Escort Wingmen
    if (wingmen.length > 0) {
      bodyHtml += wingmen
        .slice(0, 2)
        .map(
          (w) =>
            `<div class="glow-match-chip" style="--chip-accent:#24ff9e;"><span>WINGMAN · ${safeText(w.name)}</span><span>${Math.ceil(w.remainingSec)}S</span></div>`,
        )
        .join('');
    }

    return (
      `<div class="glow-match-head">` +
      `<span class="glow-match-title">${title}</span>` +
      `<span class="glow-match-meta">${clockText}</span>` +
      `</div>` +
      bodyHtml
    );
  }

  dispose(): void {
    this.panelEl?.remove();
    this.statusBannerEl?.remove();
    this.briefingEl?.remove();
    this.waypointEl?.remove();
    this.victoryEl?.remove();
  }
}
