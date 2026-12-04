import {
  FACTION_IDENTITIES,
  type CoalitionId,
  type FactionId,
} from '../factions/index.ts';
import {
  buildInviteUrl,
  MAX_CALLSIGN_LENGTH,
  normalizeRoomCode,
  sanitizeCallsign,
} from '../net/config.ts';
import type { RoomSummary } from '../net/gamehub.ts';
import {
  cloneCoalitionRoomRules,
  defaultCoalitionRoomRules,
  isCompetitiveArenaMode,
  sanitizeCoalitionRoomRules,
  type AiBackfillMode,
  type AiDifficultyId,
  type ArenaSizeId,
  type CampaignStyleId,
  type CoalitionRoomRules,
  type CombatRuleId,
  type SerializedAiPilotMeta,
  type UnlockRuleId,
} from '../net/protocol.ts';
import {
  parseGlowRoomMeta,
  type NetConnectionStatus,
  type RemotePilotSummary,
} from '../net/session.ts';
import type { GameMode } from '../player/types.ts';
import { BaseModal } from './baseModal.ts';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
} from './designTokens.ts';

export interface MatchSelectionConfig {
  readonly rules: CoalitionRoomRules;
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
  readonly rules?: CoalitionRoomRules;
  readonly pledgedFactionId?: FactionId;
  readonly humanFactions?: Readonly<Record<number, FactionId>>;
  readonly aiPilots?: readonly SerializedAiPilotMeta[];
}

export interface MultiplayerModalCallbacks {
  onCallsignChange?: (callsign: string) => void;
  onSelectFaction?: (factionId: FactionId) => void;
  onOpenHangar?: (factionId?: FactionId) => void;
  onUpdateRules?: (rules: CoalitionRoomRules) => void;
  onLaunchMatch?: (config: MatchSelectionConfig) => void;
  onCreateRoom?: (opts: {
    name: string;
    isPublic: boolean;
    mode: GameMode;
    rules: CoalitionRoomRules;
    pledgedFactionId: FactionId;
  }) => void;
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
  width: min(940px, 95vw);
  max-height: min(674px, 92vh);
  display: flex;
  flex-direction: column;
  padding: 13px 18px 12px;
}

.gvec-mp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.18);
  flex-shrink: 0;
}

.gvec-mp-head-right {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.gvec-mp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 4px 2px 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gvec-mp-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  background: linear-gradient(90deg, rgba(255, 190, 46, 0.11), rgba(6, 14, 28, 0.86) 58%);
  border: 1px solid rgba(255, 190, 46, 0.48);
  border-left: 3px solid var(--gvec-gold);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: #ffe29a;
  text-transform: uppercase;
}

.gvec-mp-banner.hidden,
.gvec-mp-error.hidden,
.gvec-mp-connected.hidden,
.gvec-mp-roombar-offline.hidden {
  display: none;
}

.gvec-mp-error {
  padding: 6px 10px;
  background: linear-gradient(90deg, rgba(255, 58, 92, 0.16), rgba(16, 6, 18, 0.88) 60%);
  border: 1px solid rgba(255, 58, 92, 0.56);
  border-left: 3px solid var(--gvec-crimson);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: #ff9cb0;
}

/* Compact Top Room Bar */
.gvec-mp-roombar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px 11px;
  background: rgba(5, 13, 26, 0.84);
  border: 1px solid rgba(44, 246, 255, 0.28);
  clip-path: var(--gvec-chamfer-md);
}

.gvec-mp-roombar-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.gvec-mp-inline-field {
  display: flex;
  align-items: center;
  gap: 6px;
}

.gvec-mp-label {
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--gvec-text-dim);
  white-space: nowrap;
}

.gvec-input {
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
  padding: 5px 9px;
  background: rgba(3, 8, 18, 0.92);
  border: 1px solid rgba(44, 246, 255, 0.36);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.11em;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.gvec-input::placeholder {
  color: rgba(148, 200, 232, 0.38);
}

.gvec-input:focus {
  border-color: var(--gvec-cyan);
  background: rgba(5, 14, 28, 0.96);
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.22);
}

.gvec-input:disabled {
  opacity: 0.45;
  cursor: default;
}

.gvec-input-code {
  width: 96px;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  font-weight: 700;
}

.gvec-mp-connected {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 5px;
  border-top: 1px solid rgba(44, 246, 255, 0.18);
}

.gvec-mp-code-block {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gvec-mp-room-code {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.22em;
  color: var(--gvec-cyan);
  text-shadow: 0 0 12px rgba(44, 246, 255, 0.5);
}

.gvec-mp-public-strip {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-top: 5px;
  border-top: 1px solid rgba(148, 200, 232, 0.14);
}

.gvec-mp-rooms {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  min-width: 0;
}

.gvec-mp-room-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  background: rgba(4, 11, 24, 0.9);
  border: 1px solid rgba(44, 246, 255, 0.28);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.08em;
  color: var(--gvec-text);
  white-space: nowrap;
  flex-shrink: 0;
}

.gvec-mp-room-empty {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
  color: rgba(148, 200, 232, 0.56);
  text-transform: uppercase;
}

/* 2-Column Coalition Team Roster (Harmonic Pact vs Iron Concord) */
.gvec-mp-coalitions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
  align-items: stretch;
}

@media (max-width: 820px) {
  .gvec-mp-panel {
    max-height: min(92vh, 92dvh);
    padding: 12px 14px;
  }
  .gvec-mp-head {
    flex-wrap: wrap;
    gap: 8px;
  }
  .gvec-mp-coalitions {
    grid-template-columns: minmax(0, 1fr);
  }
}

.gvec-mp-coalition-col {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  background: rgba(5, 13, 26, 0.86);
  border: 1px solid var(--coal-border, rgba(44, 246, 255, 0.36));
  border-top: 3px solid var(--coal-accent, #2ee6ff);
  clip-path: var(--gvec-chamfer-md);
}

.gvec-mp-coalition-col.is-harmonic {
  --coal-accent: #2ee6ff;
  --coal-border: rgba(46, 230, 255, 0.36);
  background: linear-gradient(155deg, rgba(46, 230, 255, 0.08), rgba(5, 12, 24, 0.9) 55%);
}

.gvec-mp-coalition-col.is-iron {
  --coal-accent: #ff6e40;
  --coal-border: rgba(255, 110, 64, 0.38);
  background: linear-gradient(155deg, rgba(255, 90, 42, 0.08), rgba(10, 8, 24, 0.9) 55%);
}

.gvec-mp-coal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 5px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.gvec-mp-coal-title {
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.2em;
  color: var(--coal-accent);
  text-shadow: 0 0 12px rgba(46, 230, 255, 0.25);
}

.gvec-mp-factions-pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 7px;
}

.gvec-mp-faction-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  padding: 7px 8px;
  background: rgba(3, 9, 20, 0.88);
  border: 1px solid rgba(148, 200, 232, 0.22);
  border-left: 3px solid var(--fac-accent, #2ee6ff);
  clip-path: var(--gvec-chamfer-sm);
  transition: border-color 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}

.gvec-mp-faction-card.is-selected {
  border-color: var(--fac-accent, #2ee6ff);
  background: rgba(10, 24, 42, 0.92);
  box-shadow: inset 0 0 16px rgba(44, 246, 255, 0.14), 0 0 12px rgba(0, 0, 0, 0.45);
}

.gvec-mp-fac-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.gvec-mp-fac-name {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--fac-accent, #2ee6ff);
}

.gvec-mp-fac-quad {
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: rgba(190, 224, 248, 0.65);
}

.gvec-mp-fac-pitch {
  font-family: var(--font-mono);
  font-size: 8.5px;
  line-height: 1.32;
  letter-spacing: 0.05em;
  color: rgba(210, 236, 252, 0.78);
}

.gvec-mp-fac-btn {
  appearance: none;
  cursor: pointer;
  width: 100%;
  padding: 4px 6px;
  background: rgba(8, 20, 38, 0.92);
  border: 1px solid var(--fac-accent, #2ee6ff);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--fac-accent, #2ee6ff);
  transition: background 0.14s ease, color 0.14s ease;
}

.gvec-mp-fac-btn:hover {
  background: rgba(44, 246, 255, 0.16);
}

.gvec-mp-fac-btn.is-active {
  background: var(--fac-accent, #2ee6ff);
  color: #030812;
}

.gvec-mp-roster-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.gvec-mp-roster {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-height: 24px;
}

.gvec-mp-pilot-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  background: rgba(4, 12, 24, 0.9);
  border: 1px solid var(--chip-accent, rgba(44, 246, 255, 0.35));
  border-left: 2px solid var(--chip-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.09em;
  color: var(--gvec-text);
}

.gvec-mp-pilot-chip.is-ai {
  opacity: 0.86;
  border-style: dashed;
}

.gvec-mp-pilot-chip.is-local {
  background: rgba(44, 246, 255, 0.14);
  font-weight: 700;
}

/* 4 Host-Selectable Rule Strips (compact 2x2 grid) */
.gvec-mp-rules-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 11px;
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.07), rgba(5, 13, 26, 0.88) 58%);
  border: 1px solid rgba(44, 246, 255, 0.34);
  border-left: 3px solid var(--gvec-cyan);
  clip-path: var(--gvec-chamfer-md);
}

.gvec-mp-rules-head {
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

.gvec-mp-rules-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 5px 10px;
}

@media (max-width: 780px) {
  .gvec-mp-rules-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.gvec-mp-rule-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  background: rgba(3, 9, 20, 0.78);
  border: 1px solid rgba(148, 200, 232, 0.16);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-mp-rule-strip.is-full {
  grid-column: 1 / -1;
}

.gvec-mp-rule-strip.hidden {
  display: none;
}

.gvec-mp-rule-strip .gvec-seg-group {
  flex-wrap: wrap;
  justify-content: flex-end;
}

.gvec-mp-rule-strip .gvec-seg-btn {
  padding: 3px 7px;
  font-size: 8.5px;
  letter-spacing: 0.09em;
}

.gvec-mp-rule-strip .gvec-seg-btn:disabled {
  cursor: default;
  opacity: 0.42;
}

.gvec-mp-rule-strip .gvec-seg-btn.active:disabled {
  opacity: 0.94;
}

.gvec-mp-mode-blurb {
  padding: 5px 9px;
  background: rgba(3, 10, 22, 0.8);
  border: 1px solid rgba(44, 246, 255, 0.2);
  border-left: 2px solid var(--blurb-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 8.8px;
  line-height: 1.34;
  letter-spacing: 0.05em;
  color: rgba(218, 242, 255, 0.9);
}

.gvec-mp-drawer-toggle {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  background: rgba(6, 16, 32, 0.86);
  border: 1px solid rgba(44, 246, 255, 0.3);
  clip-path: var(--gvec-chamfer-sm);
  color: #bceeff;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gvec-mp-drawer-toggle:hover,
.gvec-mp-drawer-toggle:focus-visible {
  background: rgba(44, 246, 255, 0.14);
  border-color: var(--gvec-cyan);
  color: #ffffff;
}

.gvec-mp-summary-chip {
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: rgba(190, 228, 248, 0.86);
  text-transform: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-mp-rules-drawer {
  padding-top: 4px;
}

.gvec-mp-rules-drawer.collapsed {
  display: none;
}

.gvec-mp-launch-cta {
  padding: 8px 20px;
  border-color: #2cf6ff;
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.34), rgba(14, 92, 128, 0.7) 58%, rgba(6, 30, 52, 0.9));
  color: #ffffff;
  font-weight: 700;
  box-shadow: 0 0 18px rgba(44, 246, 255, 0.28);
}

.gvec-mp-launch-cta:hover:not(:disabled) {
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.48), rgba(18, 114, 154, 0.82) 58%, rgba(10, 44, 72, 0.96));
  box-shadow: 0 0 24px rgba(44, 246, 255, 0.44);
}

.gvec-mp-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 6px;
  padding-top: 7px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-mp-foot-hint {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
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

function statusPillLabel(
  status: NetConnectionStatus,
  configured: boolean,
  roomCode?: string | null,
): string {
  if (!configured) return 'SOLO · OFFLINE';
  switch (status) {
    case 'in_room':
      return roomCode ? `ONLINE · ${roomCode}` : 'ONLINE · LINKED';
    case 'connected':
      return 'ONLINE · HUB';
    case 'connecting':
      return 'LINKING...';
    case 'error':
      return 'LINK ERROR';
    case 'offline':
      return 'SOLO · OFFLINE';
  }
}

function formatArenaSizeLabel(size?: ArenaSizeId): string {
  if (size === 'small') return '600M SMALL';
  if (size === 'large') return '2400M LARGE';
  return '1200M MEDIUM';
}

function formatArenaSpanShort(size?: ArenaSizeId): string {
  if (size === 'small') return '600M';
  if (size === 'large') return '2400M';
  return '1200M';
}

function formatAiDifficultyTitle(diff?: AiDifficultyId): string {
  switch (diff) {
    case 'zen':
      return 'Zen';
    case 'calm':
      return 'Calm';
    case 'veteran':
      return 'Veteran';
    case 'apex':
      return 'Apex';
    default:
      return 'Standard';
  }
}

function formatAiBackfillShort(mode: AiBackfillMode): string {
  switch (mode) {
    case 'full_war':
      return 'Full AI (8)';
    case 'skirmish':
      return 'Skirmish AI';
    case 'humans_only':
      return 'Humans Only';
    default:
      return 'Auto AI';
  }
}

function formatActiveRulesSummary(rules: CoalitionRoomRules): string {
  const aiDiff = formatAiDifficultyTitle(rules.aiDifficulty);
  const aiFill = formatAiBackfillShort(rules.aiBackfill);
  if (rules.campaignStyle === 'capture_the_flag') {
    const capTarget = rules.scoreLimit ?? 3;
    return `${formatArenaSpanShort(rules.arenaSize)} Arena · First to ${capTarget} · ${aiFill} · AI ${aiDiff}`;
  }
  if (rules.campaignStyle === 'stock_tournament') {
    const lives = rules.stockLives ?? 3;
    const fmt = rules.combatRule === 'free_for_all' ? 'FFA' : '2v2 Teams';
    return `${formatArenaSpanShort(rules.arenaSize)} Arena · ${lives} Lives · ${fmt} · AI ${aiDiff}`;
  }
  const combatShort =
    rules.combatRule === 'coalition_pvp'
      ? '2v2 PvP'
      : rules.combatRule === 'coop_alliance'
        ? 'Co-Op'
        : 'FFA';
  const unlockShort =
    rules.unlockRule === 'all_unlocked'
      ? 'All Unlocked'
      : rules.unlockRule === 'fast_match'
        ? 'Fast Match'
        : 'Keep Save';
  return `${combatShort} · ${unlockShort} · ${aiFill} · ${aiDiff}`;
}

function formatCampaignTitle(style: CampaignStyleId): string {
  switch (style) {
    case 'citadel_assault':
      return 'CITADEL ASSAULT';
    case 'capture_the_flag':
      return 'CAPTURE THE FLAG';
    case 'stock_tournament':
      return 'TOURNAMENT';
    default:
      return 'GRID WAR';
  }
}

function describeRuleCombination(rules: CoalitionRoomRules): { text: string; accent: string } {
  const arenaLabel = formatArenaSizeLabel(rules.arenaSize);
  if (rules.campaignStyle === 'capture_the_flag') {
    const capTarget = rules.scoreLimit ?? 3;
    return {
      text: `Symmetrical ${arenaLabel} Arena · First coalition to ${capTarget} flag captures wins · Neutral Wardens patrol.`,
      accent: '#ff4270',
    };
  }
  if (rules.campaignStyle === 'stock_tournament') {
    const lives = rules.stockLives ?? 3;
    const fmt = rules.combatRule === 'free_for_all' ? 'Free-For-All' : '2v2 Coalition Teams';
    return {
      text: `Pure Neutral ${arenaLabel} Arena · ${lives} lives per pilot (${fmt}) · Last contender standing wins.`,
      accent: '#24ff9e',
    };
  }
  if (rules.campaignStyle === 'citadel_assault') {
    return {
      text: 'Timed 12-minute 3-phase siege: Border Clash → Nexus Conduit Surge → Enemy Citadel Siege.',
      accent: '#ffbe2e',
    };
  }
  return {
    text: 'Persistent 3.2 km Coalition Campaign · Capture 16 Border Checkpoints & shatter 2 enemy Citadels.',
    accent: '#2ee6ff',
  };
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
  rules: defaultCoalitionRoomRules('grid_war'),
  pledgedFactionId: 'weavers',
  humanFactions: {},
  aiPilots: [],
};

/**
 * 2-Column Coalition War Room Lobby Modal (`[P]`) strictly following the Glow Design Language:
 * - Compact Top Room Bar (callsign, create/join room code, public/private, `?room=CODE` invite link, public rooms)
 * - 2-Column Coalition Team Roster (`HARMONIC PACT` vs `IRON CONCORD`) with live faction switching + `◈ 3D HANGAR`
 * - All 4 Host-Selectable Rule Strips (`CAMPAIGN`, `DIPLOMACY`, `UNLOCKS`, `AI BACKFILL`) — read-only pills for guests
 * - Fits cleanly in both `1280×720` and `1024×768` viewports. Safe no-op in headless Node tests.
 */
export class MultiplayerModal extends BaseModal {
  private readonly callbacks: MultiplayerModalCallbacks;

  private state: MultiplayerModalViewState = DEFAULT_VIEW_STATE;
  private createPublic = true;
  private createMode: GameMode = 'normal';
  private selectedRules: CoalitionRoomRules = defaultCoalitionRoomRules('grid_war');
  private selectedPledgedFaction: FactionId = 'weavers';
  private rulesDrawerOpen = false;
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  private statusBadgeEl: HTMLSpanElement | null = null;
  private offlineBannerEl: HTMLDivElement | null = null;
  private errorBannerEl: HTMLDivElement | null = null;
  private roombarOfflineEl: HTMLDivElement | null = null;
  private connectedBannerEl: HTMLDivElement | null = null;
  private connectedCodeEl: HTMLSpanElement | null = null;
  private connectedNameEl: HTMLSpanElement | null = null;
  private connectedRoleEl: HTMLSpanElement | null = null;
  private copyInviteBtnEl: HTMLButtonElement | null = null;
  private callsignInputEl: HTMLInputElement | null = null;
  private joinCodeInputEl: HTMLInputElement | null = null;
  private createBtnEl: HTMLButtonElement | null = null;
  private joinBtnEl: HTMLButtonElement | null = null;
  private refreshBtnEl: HTMLButtonElement | null = null;
  private lobbyListEl: HTMLDivElement | null = null;

  private harmonicCountEl: HTMLSpanElement | null = null;
  private ironCountEl: HTMLSpanElement | null = null;
  private harmonicRosterEl: HTMLDivElement | null = null;
  private ironRosterEl: HTMLDivElement | null = null;
  private rulesRoleLabelEl: HTMLSpanElement | null = null;
  private rulesDrawerToggleEl: HTMLButtonElement | null = null;
  private rulesDrawerLabelEl: HTMLSpanElement | null = null;
  private rulesSummaryChipEl: HTMLSpanElement | null = null;
  private rulesDrawerBodyEl: HTMLDivElement | null = null;
  private modeBlurbEl: HTMLDivElement | null = null;
  private launchBtnEl: HTMLButtonElement | null = null;

  constructor(
    container: HTMLElement | null,
    callbacks: MultiplayerModalCallbacks = {},
    initialState?: Partial<MultiplayerModalViewState>,
  ) {
    super();
    this.callbacks = callbacks;
    if (initialState) {
      this.state = { ...DEFAULT_VIEW_STATE, ...initialState };
      this.adoptDefaultsFromState(this.state);
    }

    if (
      this.mountModal(container, {
        ref: 'multiplayerModal',
        markup: this.buildMarkup(),
        styles: [
          [GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS],
          [MULTIPLAYER_MODAL_STYLE_ID, MULTIPLAYER_MODAL_CSS],
        ],
        interactOnBackdropClick: true,
        onUiInteract: callbacks.onUiInteract,
        onClose: callbacks.onClose,
      })
    ) {
      this.cacheElements();
      this.bindEvents();
      this.renderState();
    }
  }

  getState(): Readonly<MultiplayerModalViewState> {
    return this.state;
  }

  isRulesDrawerOpen(): boolean {
    return this.rulesDrawerOpen;
  }

  setRulesDrawerOpen(open: boolean): void {
    this.rulesDrawerOpen = Boolean(open);
    this.syncRulesDrawer();
  }

  override open(): void {
    this.rulesDrawerOpen = false;
    this.adoptDefaultsFromState(this.state);
    this.renderState();
    super.open();
  }

  setState(viewState: MultiplayerModalViewState): void {
    this.state = {
      ...viewState,
      roster: [...viewState.roster],
      lobbyRooms: [...viewState.lobbyRooms],
      ...(viewState.aiPilots ? { aiPilots: [...viewState.aiPilots] } : {}),
    };
    const isGuestInRoom = viewState.status === 'in_room' && !viewState.isHost;
    if (!this.isOpen || isGuestInRoom) {
      this.adoptDefaultsFromState(this.state);
    } else if (viewState.pledgedFactionId) {
      this.selectedPledgedFaction = viewState.pledgedFactionId;
    }
    this.renderState();
  }

  override dispose(): void {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    super.dispose();
  }

  private adoptDefaultsFromState(viewState: MultiplayerModalViewState): void {
    if (viewState.rules) {
      this.selectedRules = cloneCoalitionRoomRules(viewState.rules);
    }
    if (viewState.pledgedFactionId) {
      this.selectedPledgedFaction = viewState.pledgedFactionId;
    }
  }

  private buildFactionCardMarkup(factionId: FactionId): string {
    const id = FACTION_IDENTITIES[factionId];
    return /* html */ `
      <div class="gvec-mp-faction-card" data-faction-card="${id.id}" style="--fac-accent:${id.primaryHex};">
        <div>
          <div class="gvec-mp-fac-top">
            <span class="gvec-mp-fac-name">${id.glyph} ${id.name}</span>
            <span class="gvec-mp-fac-quad">${id.quadrant}</span>
          </div>
          <div class="gvec-mp-fac-pitch">${escapeHtml(id.doctrineTitle)}</div>
        </div>
        <button type="button" class="gvec-mp-fac-btn" data-action="selectFaction" data-faction="${id.id}">JOIN ${id.shortCode}</button>
      </div>
    `;
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-mp-panel" role="dialog" aria-label="Coalition War Room">
        <div class="gvec-mp-head">
          <div>
            <div style="font-family:var(--font-sans);font-size:17px;font-weight:700;letter-spacing:0.24em;text-shadow:0 0 18px rgba(44,246,255,0.45);">COALITION WAR ROOM</div>
            <div style="font-family:var(--font-mono);font-size:9px;letter-spacing:0.15em;color:var(--gvec-text-dim);margin-top:2px;">GRID WAR · CITADEL ASSAULT · CAPTURE THE FLAG · TOURNAMENT</div>
          </div>
          <div class="gvec-mp-head-right">
            <button type="button" class="gvec-btn" style="padding:5px 10px;font-size:9.5px;" data-action="openHangar" data-ref="openHangarBtn">◈ 3D HANGAR</button>
            <span class="gvec-status-chip" data-ref="statusBadge" aria-live="polite">SOLO · OFFLINE</span>
            <button type="button" class="gvec-icon-btn" data-action="close">ESC ✕</button>
          </div>
        </div>

        <div class="gvec-mp-body gvec-scroll">
          <div class="gvec-mp-banner hidden" data-ref="offlineBanner"></div>

          <div class="gvec-mp-error hidden" data-ref="errorBanner"></div>

          <!-- Top Room Bar -->
          <div class="gvec-mp-roombar">
            <div class="gvec-mp-roombar-row">
              <div class="gvec-mp-inline-field">
                <label class="gvec-mp-label" for="gvec-mp-callsign">Callsign</label>
                <input
                  id="gvec-mp-callsign"
                  type="text"
                  maxlength="${MAX_CALLSIGN_LENGTH}"
                  autocomplete="off"
                  spellcheck="false"
                  class="gvec-input"
                  style="width:144px;"
                  data-ref="callsignInput"
                  placeholder="GRID-PILOT"
                />
              </div>

              <div class="gvec-mp-roombar-row gvec-mp-roombar-offline" data-ref="roombarOffline" style="flex:1;justify-content:flex-end;">
                <div class="gvec-mp-inline-field">
                  <input
                    type="text"
                    maxlength="12"
                    autocomplete="off"
                    spellcheck="false"
                    class="gvec-input gvec-input-code"
                    data-ref="joinCodeInput"
                    placeholder="ROOM CODE"
                    aria-label="Room Code"
                  />
                  <button type="button" class="gvec-btn" style="padding:5px 11px;font-size:9.5px;" data-action="joinCode" data-ref="joinBtn">JOIN</button>
                </div>

                <div class="gvec-seg-group" data-seg="visibility">
                  <button type="button" class="gvec-seg-btn active" data-val="public" style="padding:4px 7px;font-size:8.5px;">PUBLIC</button>
                  <button type="button" class="gvec-seg-btn" data-val="private" style="padding:4px 7px;font-size:8.5px;">PRIVATE</button>
                </div>

                <button type="button" class="gvec-btn" style="padding:5px 12px;font-size:9.5px;" data-action="createRoom" data-ref="createBtn">CREATE ROOM</button>
              </div>
            </div>

            <div class="gvec-mp-connected hidden" data-ref="connectedBanner">
              <div class="gvec-mp-code-block">
                <span class="gvec-mp-label">ROOM</span>
                <span class="gvec-mp-room-code" data-ref="connectedCode">------</span>
                <span class="gvec-badge gvec-badge-latest" data-ref="connectedRole">HOST</span>
                <span class="gvec-mp-label" data-ref="connectedName"></span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" class="gvec-btn" style="padding:5px 10px;font-size:9px;" data-action="copyInvite" data-ref="copyInviteBtn">COPY INVITE (?room=)</button>
                <button type="button" class="gvec-btn gvec-btn-danger" style="padding:5px 10px;font-size:9px;" data-action="leaveRoom">LEAVE</button>
              </div>
            </div>

            <div class="gvec-mp-public-strip">
              <span class="gvec-mp-label">PUBLIC ROOMS</span>
              <div class="gvec-mp-rooms" data-ref="lobbyList"></div>
              <button type="button" class="gvec-icon-btn" style="padding:3px 8px;font-size:8.5px;" data-action="refreshLobby" data-ref="refreshBtn">REFRESH</button>
            </div>
          </div>

          <!-- 2-Column Coalition Team Roster (Harmonic Pact vs Iron Concord) -->
          <div class="gvec-mp-coalitions">
            <div class="gvec-mp-coalition-col is-harmonic">
              <div class="gvec-mp-coal-head">
                <span class="gvec-mp-coal-title">HARMONIC PACT</span>
                <span class="gvec-badge" data-ref="harmonicCount">0 PILOTS</span>
              </div>
              <div class="gvec-mp-factions-pair">
                ${this.buildFactionCardMarkup('weavers')}
                ${this.buildFactionCardMarkup('archivists')}
              </div>
              <div class="gvec-mp-roster-box">
                <span class="gvec-mp-label">COALITION FORCES</span>
                <div class="gvec-mp-roster" data-ref="harmonicRoster"></div>
              </div>
            </div>

            <div class="gvec-mp-coalition-col is-iron">
              <div class="gvec-mp-coal-head">
                <span class="gvec-mp-coal-title">IRON CONCORD</span>
                <span class="gvec-badge" data-ref="ironCount">0 PILOTS</span>
              </div>
              <div class="gvec-mp-factions-pair">
                ${this.buildFactionCardMarkup('architects')}
                ${this.buildFactionCardMarkup('reclaimers')}
              </div>
              <div class="gvec-mp-roster-box">
                <span class="gvec-mp-label">COALITION FORCES</span>
                <div class="gvec-mp-roster" data-ref="ironRoster"></div>
              </div>
            </div>
          </div>

          <!-- Primary Mode Selector + Collapsible Customize Rules Drawer -->
          <div class="gvec-mp-rules-card" data-ref="rulesCard">
            <div class="gvec-mp-rules-head">
              <span class="gvec-mp-card-title">Match Mode</span>
              <span class="gvec-mp-label" data-ref="rulesRoleLabel">HOST / SOLO SELECTABLE</span>
            </div>

            <div class="gvec-mp-rule-strip is-full">
              <span class="gvec-mp-label">MODE</span>
              <div class="gvec-seg-group" data-seg="campaignStyle">
                <button type="button" class="gvec-seg-btn active" data-val="grid_war">GRID WAR</button>
                <button type="button" class="gvec-seg-btn" data-val="citadel_assault">CITADEL ASSAULT</button>
                <button type="button" class="gvec-seg-btn" data-val="capture_the_flag">CAPTURE THE FLAG</button>
                <button type="button" class="gvec-seg-btn" data-val="stock_tournament">TOURNAMENT</button>
              </div>
            </div>

            <div class="gvec-mp-mode-blurb" data-ref="modeBlurb"></div>

            <button
              type="button"
              class="gvec-mp-drawer-toggle"
              data-action="toggle-rules-drawer"
              data-ref="rulesDrawerToggle"
              aria-expanded="false"
            >
              <span data-ref="rulesDrawerLabel">CUSTOMIZE RULES &#9662;</span>
              <span class="gvec-mp-summary-chip" data-ref="rulesSummaryChip">2v2 PvP &middot; All Unlocked &middot; Auto AI &middot; Standard</span>
            </button>

            <div class="gvec-mp-rules-drawer collapsed" data-ref="rulesDrawerBody">
              <div class="gvec-mp-rules-grid">
                <div class="gvec-mp-rule-strip hidden" data-ref="arenaSizeStrip">
                  <span class="gvec-mp-label">ARENA SIZE</span>
                  <div class="gvec-seg-group" data-seg="arenaSize">
                    <button type="button" class="gvec-seg-btn" data-val="small">SMALL 600M</button>
                    <button type="button" class="gvec-seg-btn active" data-val="medium">MED 1200M</button>
                    <button type="button" class="gvec-seg-btn" data-val="large">LARGE 2400M</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip hidden" data-ref="ctfTargetStrip">
                  <span class="gvec-mp-label">TARGET</span>
                  <div class="gvec-seg-group" data-seg="scoreLimit">
                    <button type="button" class="gvec-seg-btn active" data-val="3">3 CAPS</button>
                    <button type="button" class="gvec-seg-btn" data-val="5">5 CAPS</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip hidden" data-ref="tournamentLivesStrip">
                  <span class="gvec-mp-label">TARGET</span>
                  <div class="gvec-seg-group" data-seg="stockLives">
                    <button type="button" class="gvec-seg-btn active" data-val="3">3 LIVES</button>
                    <button type="button" class="gvec-seg-btn" data-val="5">5 LIVES</button>
                    <button type="button" class="gvec-seg-btn" data-val="7">7 LIVES</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip">
                  <span class="gvec-mp-label">DIPLOMACY</span>
                  <div class="gvec-seg-group" data-seg="combatRule">
                    <button type="button" class="gvec-seg-btn active" data-val="coalition_pvp">COALITION PVP</button>
                    <button type="button" class="gvec-seg-btn" data-val="coop_alliance">CO-OP ALLIANCE</button>
                    <button type="button" class="gvec-seg-btn" data-val="free_for_all">FREE-FOR-ALL</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip">
                  <span class="gvec-mp-label">UNLOCKS</span>
                  <div class="gvec-seg-group" data-seg="unlockRule">
                    <button type="button" class="gvec-seg-btn active" data-val="all_unlocked">ALL UNLOCKED</button>
                    <button type="button" class="gvec-seg-btn" data-val="fast_match">FAST MATCH</button>
                    <button type="button" class="gvec-seg-btn" data-val="keep_save">KEEP SAVE</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip">
                  <span class="gvec-mp-label">AI BACKFILL</span>
                  <div class="gvec-seg-group" data-seg="aiBackfill">
                    <button type="button" class="gvec-seg-btn active" data-val="auto_balance">AUTO</button>
                    <button type="button" class="gvec-seg-btn" data-val="full_war">FULL (8)</button>
                    <button type="button" class="gvec-seg-btn" data-val="skirmish">SKIRMISH (4)</button>
                    <button type="button" class="gvec-seg-btn" data-val="humans_only">HUMANS</button>
                  </div>
                </div>

                <div class="gvec-mp-rule-strip">
                  <span class="gvec-mp-label">AI DIFFICULTY</span>
                  <div class="gvec-seg-group" data-seg="aiDifficulty">
                    <button type="button" class="gvec-seg-btn" data-val="zen">ZEN</button>
                    <button type="button" class="gvec-seg-btn" data-val="calm">CALM</button>
                    <button type="button" class="gvec-seg-btn active" data-val="standard">STD</button>
                    <button type="button" class="gvec-seg-btn" data-val="veteran">VET</button>
                    <button type="button" class="gvec-seg-btn" data-val="apex">APEX</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="gvec-mp-foot">
          <span class="gvec-mp-foot-hint">P WAR ROOM · CLICK ANY FACTION TO SWAP LIVE 3D VEHICLE</span>
          <button type="button" class="gvec-btn gvec-mp-launch-cta" data-action="launchMatch" data-ref="launchBtn">LAUNCH / DEPLOY</button>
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
    this.roombarOfflineEl = root.querySelector('[data-ref="roombarOffline"]');
    this.connectedBannerEl = root.querySelector('[data-ref="connectedBanner"]');
    this.connectedCodeEl = root.querySelector('[data-ref="connectedCode"]');
    this.connectedNameEl = root.querySelector('[data-ref="connectedName"]');
    this.connectedRoleEl = root.querySelector('[data-ref="connectedRole"]');
    this.copyInviteBtnEl = root.querySelector('[data-ref="copyInviteBtn"]');
    this.callsignInputEl = root.querySelector('[data-ref="callsignInput"]');
    this.joinCodeInputEl = root.querySelector('[data-ref="joinCodeInput"]');
    this.createBtnEl = root.querySelector('[data-ref="createBtn"]');
    this.joinBtnEl = root.querySelector('[data-ref="joinBtn"]');
    this.refreshBtnEl = root.querySelector('[data-ref="refreshBtn"]');
    this.lobbyListEl = root.querySelector('[data-ref="lobbyList"]');

    this.harmonicCountEl = root.querySelector('[data-ref="harmonicCount"]');
    this.ironCountEl = root.querySelector('[data-ref="ironCount"]');
    this.harmonicRosterEl = root.querySelector('[data-ref="harmonicRoster"]');
    this.ironRosterEl = root.querySelector('[data-ref="ironRoster"]');
    this.rulesRoleLabelEl = root.querySelector('[data-ref="rulesRoleLabel"]');
    this.rulesDrawerToggleEl = root.querySelector('[data-ref="rulesDrawerToggle"]');
    this.rulesDrawerLabelEl = root.querySelector('[data-ref="rulesDrawerLabel"]');
    this.rulesSummaryChipEl = root.querySelector('[data-ref="rulesSummaryChip"]');
    this.rulesDrawerBodyEl = root.querySelector('[data-ref="rulesDrawerBody"]');
    this.modeBlurbEl = root.querySelector('[data-ref="modeBlurb"]');
    this.launchBtnEl = root.querySelector('[data-ref="launchBtn"]');
  }

  private syncRulesDrawer(): void {
    this.rulesDrawerBodyEl?.classList.toggle('collapsed', !this.rulesDrawerOpen);
    this.rulesDrawerToggleEl?.setAttribute('aria-expanded', this.rulesDrawerOpen ? 'true' : 'false');
    if (this.rulesDrawerLabelEl) {
      this.rulesDrawerLabelEl.textContent = this.rulesDrawerOpen
        ? 'HIDE RULES \u25b4'
        : 'CUSTOMIZE RULES \u25be';
    }
    if (this.rulesSummaryChipEl) {
      this.rulesSummaryChipEl.textContent = formatActiveRulesSummary(this.selectedRules);
    }
  }

  private canEditRules(): boolean {
    return this.state.status !== 'in_room' || this.state.isHost;
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    root.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const segBtn = target.closest<HTMLButtonElement>('.gvec-seg-btn[data-val]');
      if (segBtn) {
        if (segBtn.disabled) return;
        const group = segBtn.closest<HTMLElement>('.gvec-seg-group[data-seg]');
        const seg = group?.dataset['seg'];
        const val = segBtn.dataset['val'];
        if (!seg || !val) return;
        this.callbacks.onUiInteract?.();
        if (seg === 'visibility') {
          this.createPublic = val !== 'private';
          this.syncSegmentGroups();
          return;
        }
        if (!this.canEditRules()) return;

        if (
          seg === 'campaignStyle' &&
          (val === 'grid_war' ||
            val === 'citadel_assault' ||
            val === 'capture_the_flag' ||
            val === 'stock_tournament')
        ) {
          const style = val as CampaignStyleId;
          const defaults = defaultCoalitionRoomRules(style);
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            campaignStyle: style,
            combatRule:
              style === 'capture_the_flag'
                ? 'coalition_pvp'
                : style === 'stock_tournament' && this.selectedRules.combatRule === 'coop_alliance'
                  ? 'free_for_all'
                  : this.selectedRules.combatRule,
            unlockRule: style === 'citadel_assault' ? 'fast_match' : 'all_unlocked',
            arenaSize: this.selectedRules.arenaSize ?? defaults.arenaSize,
            scoreLimit: this.selectedRules.scoreLimit ?? defaults.scoreLimit,
            stockLives: this.selectedRules.stockLives ?? defaults.stockLives,
            durationSec: defaults.durationSec,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (
          seg === 'combatRule' &&
          (val === 'coalition_pvp' || val === 'coop_alliance' || val === 'free_for_all')
        ) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            combatRule: val as CombatRuleId,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (
          seg === 'unlockRule' &&
          (val === 'all_unlocked' || val === 'fast_match' || val === 'keep_save')
        ) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            unlockRule: val as UnlockRuleId,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (
          seg === 'aiBackfill' &&
          (val === 'auto_balance' || val === 'full_war' || val === 'skirmish' || val === 'humans_only')
        ) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            aiBackfill: val as AiBackfillMode,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (
          seg === 'aiDifficulty' &&
          (val === 'zen' || val === 'calm' || val === 'standard' || val === 'veteran' || val === 'apex')
        ) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            aiDifficulty: val as AiDifficultyId,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (seg === 'arenaSize' && (val === 'small' || val === 'medium' || val === 'large')) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            arenaSize: val as ArenaSizeId,
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (seg === 'scoreLimit' && (val === '3' || val === '5')) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            scoreLimit: Number(val),
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        } else if (seg === 'stockLives' && (val === '3' || val === '5' || val === '7')) {
          this.selectedRules = sanitizeCoalitionRoomRules({
            ...this.selectedRules,
            stockLives: Number(val),
          });
          this.callbacks.onUpdateRules?.(cloneCoalitionRoomRules(this.selectedRules));
          this.renderState();
        }
        return;
      }

      const actionBtn = target.closest<HTMLButtonElement>('[data-action]');
      if (!actionBtn) return;
      const action = actionBtn.dataset['action'];
      this.callbacks.onUiInteract?.();

      switch (action) {
        case 'close':
          this.close();
          break;
        case 'toggle-rules-drawer':
          this.setRulesDrawerOpen(!this.rulesDrawerOpen);
          break;
        case 'openHangar':
          this.callbacks.onOpenHangar?.(this.selectedPledgedFaction);
          break;
        case 'selectFaction': {
          const fid = actionBtn.dataset['faction'] as FactionId | undefined;
          if (fid && fid in FACTION_IDENTITIES) {
            this.selectedPledgedFaction = fid;
            this.callbacks.onSelectFaction?.(fid);
            this.renderState();
          }
          break;
        }
        case 'launchMatch': {
          this.callbacks.onLaunchMatch?.({
            rules: cloneCoalitionRoomRules(this.selectedRules),
            pledgedFactionId: this.selectedPledgedFaction,
          });
          this.close();
          break;
        }
        case 'createRoom': {
          if (!this.state.configured) return;
          this.commitCallsign();
          const name = `${this.state.callsign}'S GRID`;
          this.callbacks.onCreateRoom?.({
            name,
            isPublic: this.createPublic,
            mode: this.createMode,
            rules: cloneCoalitionRoomRules(this.selectedRules),
            pledgedFactionId: this.selectedPledgedFaction,
          });
          break;
        }
        case 'joinCode': {
          if (!this.state.configured) return;
          this.commitCallsign();
          const code = normalizeRoomCode(this.joinCodeInputEl?.value ?? '');
          if (code) {
            this.callbacks.onJoinRoom?.(code);
          } else {
            this.showInlineError('ENTER A VALID 4–12 CHARACTER ROOM CODE');
          }
          break;
        }
        case 'joinLobbyRoom': {
          if (!this.state.configured) return;
          this.commitCallsign();
          const code = actionBtn.dataset['roomId'] ?? '';
          if (code) this.callbacks.onJoinRoom?.(code);
          break;
        }
        case 'leaveRoom':
          this.callbacks.onLeaveRoom?.();
          break;
        case 'refreshLobby':
          if (this.state.configured) this.callbacks.onRefreshLobby?.();
          break;
        case 'copyInvite': {
          const code = this.state.roomCode;
          if (!code) return;
          const url =
            this.state.inviteUrl ??
            (typeof window !== 'undefined' ? buildInviteUrl(window.location.href, code) : `?room=${code}`);
          this.callbacks.onCopyInviteLink?.(code, url);
          if (this.copyInviteBtnEl) {
            this.copyInviteBtnEl.textContent = 'INVITE COPIED ✓';
            if (this.copyResetTimer !== null) clearTimeout(this.copyResetTimer);
            this.copyResetTimer = setTimeout(() => {
              if (this.copyInviteBtnEl) this.copyInviteBtnEl.textContent = 'COPY INVITE (?room=)';
              this.copyResetTimer = null;
            }, 1800);
          }
          break;
        }
      }
    });

    this.callsignInputEl?.addEventListener('change', () => this.commitCallsign());
    this.callsignInputEl?.addEventListener('blur', () => this.commitCallsign());

    this.joinCodeInputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const code = normalizeRoomCode(this.joinCodeInputEl?.value ?? '');
        if (code && this.state.configured) {
          this.commitCallsign();
          this.callbacks.onJoinRoom?.(code);
        }
      }
    });
  }

  private commitCallsign(): void {
    if (!this.callsignInputEl) return;
    const cleaned = sanitizeCallsign(this.callsignInputEl.value);
    this.callsignInputEl.value = cleaned;
    if (cleaned !== this.state.callsign) {
      this.callbacks.onCallsignChange?.(cleaned);
    }
  }

  private showInlineError(msg: string): void {
    if (!this.errorBannerEl) return;
    this.errorBannerEl.textContent = msg;
    this.errorBannerEl.classList.remove('hidden');
  }

  private syncSegmentGroups(): void {
    const root = this.backdrop;
    if (!root) return;
    const editable = this.canEditRules();
    const style = this.selectedRules.campaignStyle;
    const isCompetitive = isCompetitiveArenaMode(style);
    const isCtf = style === 'capture_the_flag';
    const isTournament = style === 'stock_tournament';

    const applySeg = (
      segName: string,
      activeVal: string,
      lockable: boolean,
      disableVal?: (val: string) => boolean,
    ): void => {
      const group = root.querySelector<HTMLElement>(`.gvec-seg-group[data-seg="${segName}"]`);
      if (!group) return;
      group.querySelectorAll<HTMLButtonElement>('.gvec-seg-btn').forEach((btn) => {
        const val = btn.dataset['val'] ?? '';
        btn.classList.toggle('active', val === activeVal);
        btn.disabled = (lockable && !editable) || Boolean(disableVal?.(val));
      });
    };

    root.querySelector<HTMLElement>('[data-ref="arenaSizeStrip"]')?.classList.toggle('hidden', !isCompetitive);
    root.querySelector<HTMLElement>('[data-ref="ctfTargetStrip"]')?.classList.toggle('hidden', !isCtf);
    root
      .querySelector<HTMLElement>('[data-ref="tournamentLivesStrip"]')
      ?.classList.toggle('hidden', !isTournament);

    applySeg('visibility', this.createPublic ? 'public' : 'private', false);
    applySeg('campaignStyle', style, true);
    applySeg('combatRule', this.selectedRules.combatRule, true, (val) => {
      if (isCtf) return val !== 'coalition_pvp';
      if (isTournament) return val === 'coop_alliance';
      return false;
    });
    applySeg('unlockRule', this.selectedRules.unlockRule, true);
    applySeg('aiBackfill', this.selectedRules.aiBackfill, true);
    applySeg('aiDifficulty', this.selectedRules.aiDifficulty ?? 'standard', true);
    applySeg('arenaSize', this.selectedRules.arenaSize ?? 'medium', true);
    applySeg('scoreLimit', String(this.selectedRules.scoreLimit ?? 3), true);
    applySeg('stockLives', String(this.selectedRules.stockLives ?? 3), true);

    if (this.rulesRoleLabelEl) {
      this.rulesRoleLabelEl.textContent = editable
        ? this.state.status === 'in_room'
          ? 'HOST CONTROLLED'
          : 'SOLO / HOST SELECTABLE'
        : 'HOST CONTROLLED · READ-ONLY';
    }

    if (this.modeBlurbEl) {
      const blurb = describeRuleCombination(this.selectedRules);
      this.modeBlurbEl.textContent = blurb.text;
      this.modeBlurbEl.style.setProperty('--blurb-accent', blurb.accent);
    }

    this.syncRulesDrawer();
  }

  private renderCoalitionRosters(): void {
    const root = this.backdrop;
    if (!root) return;

    // Highlight selected faction card & active button
    root.querySelectorAll<HTMLElement>('[data-faction-card]').forEach((card) => {
      const fid = card.dataset['factionCard'] as FactionId;
      const selected = fid === this.selectedPledgedFaction;
      card.classList.toggle('is-selected', selected);
      const btn = card.querySelector<HTMLButtonElement>('[data-action="selectFaction"]');
      if (btn) {
        const id = FACTION_IDENTITIES[fid];
        btn.classList.toggle('is-active', selected);
        btn.textContent = selected ? `✓ ACTIVE · ${id.shortCode}` : `JOIN ${id.shortCode}`;
      }
    });

    interface RosterEntry {
      readonly label: string;
      readonly factionId: FactionId;
      readonly isAi: boolean;
      readonly isLocal: boolean;
      readonly isHost: boolean;
    }

    const byCoalition: Record<CoalitionId, RosterEntry[]> = {
      harmonic_pact: [],
      iron_concord: [],
    };

    const humanFactions = this.state.humanFactions ?? {};
    if (this.state.roster.length > 0) {
      for (const p of this.state.roster) {
        const fid: FactionId = p.isLocal
          ? this.selectedPledgedFaction
          : (humanFactions[p.id] ?? 'weavers');
        byCoalition[FACTION_IDENTITIES[fid].coalitionId].push({
          label: p.name,
          factionId: fid,
          isAi: false,
          isLocal: p.isLocal,
          isHost: p.isHost,
        });
      }
    } else {
      // Solo offline: local pilot slot
      const fid = this.selectedPledgedFaction;
      byCoalition[FACTION_IDENTITIES[fid].coalitionId].push({
        label: this.state.callsign,
        factionId: fid,
        isAi: false,
        isLocal: true,
        isHost: true,
      });
    }

    for (const ai of this.state.aiPilots ?? []) {
      byCoalition[FACTION_IDENTITIES[ai.factionId].coalitionId].push({
        label: ai.name,
        factionId: ai.factionId,
        isAi: true,
        isLocal: false,
        isHost: false,
      });
    }

    const renderChips = (entries: RosterEntry[]): string => {
      if (entries.length === 0) {
        return `<span class="gvec-mp-room-empty">NO PILOTS ASSIGNED</span>`;
      }
      return entries
        .map((e) => {
          const id = FACTION_IDENTITIES[e.factionId];
          const tags = [
            e.isLocal ? 'YOU' : '',
            e.isHost && this.state.status === 'in_room' ? 'HOST' : '',
            e.isAi ? 'AI' : '',
          ]
            .filter(Boolean)
            .join('·');
          const cls = `gvec-mp-pilot-chip${e.isAi ? ' is-ai' : ''}${e.isLocal ? ' is-local' : ''}`;
          return `<span class="${cls}" style="--chip-accent:${id.primaryHex};"><span>${id.glyph}</span><span>${escapeHtml(e.label)}</span>${tags ? `<span style="color:${id.primaryHex};font-size:8px;">[${tags}]</span>` : ''}</span>`;
        })
        .join('');
    };

    if (this.harmonicCountEl) {
      this.harmonicCountEl.textContent = `${byCoalition.harmonic_pact.length} PILOTS`;
    }
    if (this.ironCountEl) {
      this.ironCountEl.textContent = `${byCoalition.iron_concord.length} PILOTS`;
    }
    if (this.harmonicRosterEl) {
      this.harmonicRosterEl.innerHTML = renderChips(byCoalition.harmonic_pact);
    }
    if (this.ironRosterEl) {
      this.ironRosterEl.innerHTML = renderChips(byCoalition.iron_concord);
    }
  }

  private renderState(): void {
    if (!this.backdrop) return;
    const s = this.state;
    const inRoom = s.status === 'in_room' && Boolean(s.roomCode);
    const netReady = s.configured;

    if (this.statusBadgeEl) {
      this.statusBadgeEl.textContent = statusPillLabel(s.status, s.configured, s.roomCode);
      this.statusBadgeEl.classList.toggle('is-online', inRoom || s.status === 'connected');
    }

    this.offlineBannerEl?.classList.add('hidden');

    if (this.errorBannerEl) {
      if (s.errorMessage) {
        this.errorBannerEl.textContent = s.errorMessage.toUpperCase();
        this.errorBannerEl.classList.remove('hidden');
      } else {
        this.errorBannerEl.classList.add('hidden');
      }
    }

    if (
      this.callsignInputEl &&
      typeof document !== 'undefined' &&
      document.activeElement !== this.callsignInputEl
    ) {
      this.callsignInputEl.value = s.callsign;
    }

    this.roombarOfflineEl?.classList.toggle('hidden', inRoom);
    this.connectedBannerEl?.classList.toggle('hidden', !inRoom);
    if (inRoom && s.roomCode) {
      if (this.connectedCodeEl) this.connectedCodeEl.textContent = s.roomCode;
      if (this.connectedNameEl) this.connectedNameEl.textContent = s.roomName ?? '';
      if (this.connectedRoleEl) this.connectedRoleEl.textContent = s.isHost ? 'HOST' : 'GUEST';
    }

    if (this.createBtnEl) this.createBtnEl.disabled = !netReady || inRoom;
    if (this.joinBtnEl) this.joinBtnEl.disabled = !netReady || inRoom;
    if (this.joinCodeInputEl) this.joinCodeInputEl.disabled = !netReady || inRoom;
    if (this.refreshBtnEl) this.refreshBtnEl.disabled = !netReady;

    if (this.lobbyListEl) {
      if (!netReady) {
        this.lobbyListEl.innerHTML = `<span class="gvec-mp-room-empty">SOLO OFFLINE MODE</span>`;
      } else if (s.lobbyRooms.length === 0) {
        this.lobbyListEl.innerHTML = `<span class="gvec-mp-room-empty">NO PUBLIC ROOMS — CREATE ONE ABOVE</span>`;
      } else {
        this.lobbyListEl.innerHTML = s.lobbyRooms
          .map((room) => {
            const meta = parseGlowRoomMeta(room.meta);
            const style = meta?.rules?.campaignStyle ?? 'grid_war';
            const styleLabel =
              style === 'citadel_assault'
                ? 'ASSAULT'
                : style === 'capture_the_flag'
                  ? 'CTF'
                  : style === 'stock_tournament'
                    ? 'TOURNAMENT'
                    : 'GRID WAR';
            const full = room.players >= room.maxPlayers;
            return `<div class="gvec-mp-room-pill"><span>${escapeHtml(room.name)}</span><span style="color:var(--gvec-text-dim);">${room.players}/${room.maxPlayers} · ${styleLabel}</span><button type="button" class="gvec-btn" style="padding:2px 7px;font-size:8.5px;" data-action="joinLobbyRoom" data-room-id="${escapeHtml(room.id)}" ${full || inRoom ? 'disabled' : ''}>${full ? 'FULL' : 'JOIN'}</button></div>`;
          })
          .join('');
      }
    }

    if (this.launchBtnEl) {
      const styleTitle = formatCampaignTitle(this.selectedRules.campaignStyle);
      this.launchBtnEl.textContent =
        inRoom && !s.isHost ? 'DEPLOY TO GRID' : `LAUNCH · ${styleTitle}`;
    }

    this.renderCoalitionRosters();
    this.syncSegmentGroups();
  }
}
