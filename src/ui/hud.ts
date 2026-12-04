import {
  FACTION_DEFINITIONS,
  FACTION_IDENTITIES,
  formatDiplomacyPreview,
  getCoalitionAlly,
  getCoalitionEnemies,
  sanitizeFactionId,
  type FactionId,
  type FactionSignalHudSnapshot,
  type FactionStandingEntry,
  type SyncCandidate,
} from '../factions/index.ts';
import { getFactionPitchCard, getFactionVehicle } from '../factions/factionVehicles.ts';
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  type DifficultyId,
} from '../player/difficulty.ts';
import type { FormShortLabel } from '../player/formRegistry.ts';
import type { TargetingHudSnapshot } from '../player/targetingSystem.ts';
import type { VehicleAbilityHudSnapshot } from '../player/vehicleAbilitySystem.ts';
import type { ShaderCompileStats } from '../render/index.ts';
import {
  clampScalar,
  type GameMode,
  type PlayerFormId,
  type RunTelemetrySummary,
  type SurfaceSample,
} from '../player/types.ts';
import {
  MAX_TOTAL_REMOTE_SLOTS,
  type ProjectedRemoteLabel,
} from '../net/remotePlayers.ts';
import {
  doesSaveMatchAllegiance,
  type SaveSlotSummary,
} from '../persistence/saveStore.ts';
import type {
  SovereignCampaignProgress,
  SovereignRaidHudSnapshot,
} from '../world/index.ts';
import { GLOW_DESIGN_SYSTEM_CSS, GLOW_DESIGN_SYSTEM_STYLE_ID } from './designTokens.ts';
import { computeCentralArcAvoidRects, doesRectIntersectAny } from './poiHudMarkers.ts';
import type { HudDensityPreset } from './settingsStore.ts';
import { APP_VERSION } from '../version.ts';

export interface HudMultiplayerRoomState {
  readonly roomCode: string;
  readonly isHost: boolean;
  readonly playerCount: number;
  readonly maxPlayers: number;
}

export interface FormStripSlotHud {
  readonly id: PlayerFormId;
  readonly slot: 1 | 2 | 3 | 4;
  readonly shortLabel: FormShortLabel;
  readonly displayName?: string;
  readonly weaponLabel: string;
  readonly controlHint: string;
  readonly unlocked: boolean;
  readonly accentColor: string;
}

export interface HudTelemetrySnapshot {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  activeSectors: number;
  registeredShaders: number;
  compileStats: ShaderCompileStats;
  playerX: number;
  playerY: number;
  playerZ: number;
  speed: number;
  energy: number;
  maxEnergy: number;
  lockoutRemaining: number;
  surfaceType: SurfaceSample['surfaceType'];
  biomeId: string;
  activeFormId?: PlayerFormId;
  destroyedStructures?: number;
  activeShards?: number;
  activeFallingBodies?: number;
  clearedParcels?: number;
  actorsHarvesters?: number;
  actorsBuilders?: number;
  actorsEnforcers?: number;
  quantaCollected?: number;
  builtStructures?: number;
  liveRelayGates?: number;
  activeDispatches?: number;
  integrity?: number;
  maxIntegrity?: number;
  remotePilots?: number;
  netStatus?: string;
}

export type HitConfirmKind = 'normal' | 'crit' | 'kill' | 'armor';

export interface HudUpdateState {
  dt?: number;
  hudPreset?: HudDensityPreset;
  competitiveArena?: boolean;
  peekFactionsHeld?: boolean;
  speed: number;
  maxSpeed: number;
  boosting: boolean;
  autoRun?: boolean;
  energy: number;
  maxEnergy: number;
  energyLockedOut: boolean;
  lockoutRemaining: number;
  /** Optional explicit depleted state from EnergyPool.isDepleted (auto-derived if omitted). */
  energyDepleted?: boolean;
  /** Optional explicit regen-pause state from EnergyPool.isRegenPaused (auto-derived if omitted). */
  energyRegenPaused?: boolean;
  activeFormId?: PlayerFormId;
  formSlots?: readonly FormStripSlotHud[];
  vehicleAbility?: VehicleAbilityHudSnapshot;
  morphCooldownRatio?: number;
  integrity?: number;
  maxIntegrity?: number;
  quantaCollected?: number;
  quantaBalance?: number;
  reactorStandby?: boolean;
  reactorDrainPerSec?: number;
  overdriveActive?: boolean;
  respawnProtectionSec?: number;
  sovereignRaid?: SovereignRaidHudSnapshot | null;
  sovereignCampaign?: SovereignCampaignProgress | null;
  reassembly?: {
    readonly active: boolean;
    readonly progress: number;
    readonly remainingSec: number;
    readonly baseName: string;
  } | null;
  factionStandings?: readonly FactionStandingEntry[];
  allegianceFaction?: FactionId;
  gridHeat?: {
    readonly value: number;
    readonly tier: 0 | 1 | 2 | 3 | 4;
    readonly label: string;
  };
  alliedPerkLabels?: readonly string[];
  targeting?: TargetingHudSnapshot;
  syncCandidate?: SyncCandidate | null;
  signalHud?: FactionSignalHudSnapshot;
  multiplayerRoom?: HudMultiplayerRoomState | null;
  remotePilotLabels?: readonly ProjectedRemoteLabel[];
  mode: GameMode;
  isFirstPerson: boolean;
  muted: boolean;
  reticleNdcX: number;
  reticleNdcY: number;
  biomeLabel: string;
  biomeAccent?: string;
  telemetry?: HudTelemetrySnapshot;
}

export interface GlowHudCallbacks {
  onSelectMode?: (mode: GameMode) => void;
  onSelectDifficulty?: (difficulty: DifficultyId) => void;
  onSelectAllegiance?: (factionId: FactionId) => void;
  onSelectForm?: (formId: PlayerFormId) => void;
  onTriggerVehicleAbility?: () => void;
  onExecuteSync?: () => void;
  onRebootRogue?: () => void;
  onSwitchToSandbox?: () => void;
  onOpenUpgrades?: () => void;
  onOpenSaves?: () => void;
  onOpenSettings?: () => void;
  onOpenChangelog?: () => void;
  onOpenWorldMap?: () => void;
  onOpenFieldGuide?: () => void;
  onOpenHangar?: (factionId?: FactionId) => void;
  onOpenSignals?: () => void;
  onOpenMultiplayer?: () => void;
  onCopyRoomInvite?: () => void;
  onLeaveMultiplayerRoom?: () => void;
  onToggleMute?: () => void;
  onNextTitleVista?: () => void;
  onTitleInteract?: () => void;
}

const STYLE_ELEMENT_ID = 'glow-diegetic-hud-styles';
const ARC_RADIUS = 152;
// 82-degree symmetric sleek curved side arcs framing the center vista
const ARC_SPAN_RAD = (82 * Math.PI) / 180;
const ARC_LENGTH = ARC_RADIUS * ARC_SPAN_RAD;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function buildArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number, sweep: 0 | 1): string {
  const [sx, sy] = polarToCartesian(cx, cy, r, startDeg);
  const [ex, ey] = polarToCartesian(cx, cy, r, endDeg);
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 0 ${sweep} ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}

function buildSpeedStreakLines(): string {
  const cx = 640;
  const cy = 360;
  const rx = 640;
  const ry = 360;
  const count = 28;
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.08;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const innerFrac = i % 2 === 0 ? 0.72 : 0.80;
    const outerFrac = 1.05;
    const x1 = cx + cosA * rx * innerFrac;
    const y1 = cy + sinA * ry * innerFrac;
    const x2 = cx + cosA * rx * outerFrac;
    const y2 = cy + sinA * ry * outerFrac;
    const strokeW = i % 3 === 0 ? '1.8' : '1.15';
    const alpha = i % 2 === 0 ? '0.88' : '0.52';
    lines.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="${strokeW}" stroke-opacity="${alpha}" />`,
    );
  }
  return lines.join('');
}

/** Computes target HP fill bar percentage (`0` only when dead/zero; any live `hpRatio > 0` renders at least `1%`). */
export function computeTargetHpBarPercent(hpRatio: number): number {
  if (!Number.isFinite(hpRatio) || hpRatio <= 0) return 0;
  return Math.min(100, Math.max(1, Math.ceil(hpRatio * 100)));
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatBiomeTitle(biomeId: string): string {
  if (!biomeId) return 'GRID SECTOR';
  return biomeId
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toUpperCase();
}

const HUD_CSS = /* css */ `
.glow-hud-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
  font-family: var(--font-sans);
  color: var(--glow-text);
  overflow: hidden;
}

.glow-hud-flash {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at center, rgba(44, 246, 255, 0.38), rgba(44, 246, 255, 0.04) 68%, transparent);
  opacity: 0;
  transition: opacity 0.45s ease-out;
}
.glow-hud-flash.active {
  opacity: 1;
  transition: opacity 0.06s ease-in;
}

.glow-hud-damage-flash {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at center, transparent 48%, rgba(255, 30, 72, 0.45) 100%);
  opacity: 0;
  transition: opacity 0.32s ease-out;
}
.glow-hud-damage-flash.active {
  opacity: 1;
  transition: opacity 0.04s ease-in;
}

@keyframes glowLowHpPulse {
  0%, 100% {
    opacity: 0.62;
  }
  50% {
    opacity: 1;
  }
}
.glow-hud-low-hp-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(
    ellipse at center,
    transparent 56%,
    rgba(255, 20, 62, 0.14) 82%,
    rgba(255, 16, 56, 0.34) 100%
  );
  opacity: 0;
  transition: opacity 0.32s ease;
}
.glow-hud-low-hp-vignette.active {
  opacity: 1;
  animation: glowLowHpPulse 1.35s ease-in-out infinite;
}
.glow-hud-root.title-active .glow-hud-low-hp-vignette,
.glow-hud-root.title-active .glow-hud-speed-streaks {
  display: none;
}

@keyframes glowSpeedStreakPulse {
  0%, 100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.035);
  }
}
.glow-hud-speed-streaks {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: none;
  opacity: 0;
  z-index: 15;
  transition: opacity 0.14s ease-out;
}
.glow-hud-speed-streaks.active {
  display: block;
  animation: glowSpeedStreakPulse 0.42s ease-in-out infinite;
}
.glow-hud-speed-streaks svg {
  width: 100%;
  height: 100%;
  display: block;
}
.glow-hud-speed-streaks line {
  stroke: rgba(110, 248, 255, 0.78);
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}
.glow-hud-speed-streaks.hyper line {
  stroke: rgba(215, 254, 255, 0.92);
}

.glow-kbd-hint {
  opacity: 0.68;
  font-size: 0.9em;
  letter-spacing: 0.04em;
}
body.glow-touch-active .glow-kbd-hint,
.glow-hud-root.glow-touch-active .glow-kbd-hint,
body.glow-touch-active .glow-ability-key,
.glow-hud-root.glow-touch-active .glow-ability-key,
body.glow-touch-active .glow-hud-hints,
.glow-hud-root.glow-touch-active .glow-hud-hints,
body.glow-touch-active .glow-hud-form-hint,
.glow-hud-root.glow-touch-active .glow-hud-form-hint,
body.glow-touch-active .glow-form-slot-key,
.glow-hud-root.glow-touch-active .glow-form-slot-key {
  display: none !important;
}
body.glow-touch-active .glow-hud-form-meta,
.glow-hud-root.glow-touch-active .glow-hud-form-meta {
  justify-content: center;
}

.glow-hud-status {
  position: absolute;
  top: 16px;
  left: 18px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid rgba(44, 246, 255, 0.34);
  background: var(--glow-hud-backdrop, rgba(2, 6, 14, 0.72));
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  white-space: nowrap;
  box-shadow: 0 2px 14px rgba(0, 0, 0, 0.48), 0 0 12px rgba(44, 246, 255, 0.12);
}
.glow-hud-status .sep {
  color: rgba(124, 147, 176, 0.55);
}
.glow-hud-status .mode-normal {
  color: #2cf6ff;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.55);
}
.glow-hud-status .mode-sandbox {
  color: #24ff9e;
  text-shadow: 0 0 8px rgba(36, 255, 158, 0.62);
}
.glow-hud-status .mode-rogue {
  color: #ff4fa2;
  text-shadow: 0 0 8px rgba(255, 46, 151, 0.65);
}

.glow-hud-left-stack {
  position: absolute;
  top: calc(50px + env(safe-area-inset-top, 0px));
  left: calc(18px + env(safe-area-inset-left, 0px));
  width: 196px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}

@keyframes glowHeatApexPulse {
  0%, 100% {
    border-color: rgba(255, 58, 92, 0.92);
    box-shadow: 0 2px 14px rgba(0, 0, 0, 0.56), 0 0 14px rgba(255, 42, 84, 0.48);
  }
  50% {
    border-color: rgba(255, 130, 152, 0.98);
    box-shadow: 0 2px 16px rgba(0, 0, 0, 0.62), 0 0 24px rgba(255, 42, 84, 0.85);
  }
}
.glow-hud-heat-pill {
  display: none;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 4px 9px;
  border: 1px solid rgba(255, 190, 46, 0.58);
  border-left: 3px solid #ffbe2e;
  background: linear-gradient(90deg, rgba(255, 156, 42, 0.16), rgba(4, 9, 20, 0.86) 55%);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: #ffe08a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.46), 0 0 12px rgba(255, 190, 46, 0.18);
}
.glow-hud-heat-pill.visible {
  display: flex;
}
.glow-hud-heat-pill.tier-1 {
  border-color: rgba(255, 210, 74, 0.55);
  border-left-color: #ffd24a;
  color: #ffe699;
}
.glow-hud-heat-pill.tier-2 {
  border-color: rgba(255, 156, 42, 0.72);
  border-left-color: #ff9c2a;
  background: linear-gradient(90deg, rgba(255, 156, 42, 0.2), rgba(4, 9, 20, 0.88) 58%);
  color: #ffc87a;
}
.glow-hud-heat-pill.tier-3 {
  border-color: rgba(255, 90, 54, 0.85);
  border-left-color: #ff5a36;
  background: linear-gradient(90deg, rgba(255, 72, 46, 0.24), rgba(8, 6, 16, 0.9) 60%);
  color: #ff9b82;
}
.glow-hud-heat-pill.tier-4 {
  border-color: rgba(255, 58, 92, 0.95);
  border-left-color: #ff2a54;
  background: linear-gradient(90deg, rgba(255, 34, 78, 0.3), rgba(10, 4, 14, 0.92) 62%);
  color: #ff8aa0;
  text-shadow: 0 0 8px rgba(255, 58, 92, 0.65);
  animation: glowHeatApexPulse 0.82s ease-in-out infinite;
}
.glow-hud-allied-perks {
  display: none;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(66, 255, 184, 0.24);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #42ffb8;
  text-shadow: 0 0 7px rgba(66, 255, 184, 0.35);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glow-hud-allied-perks.visible {
  display: block;
}

.glow-hud-factions {
  width: 100%;
  padding: 7px 10px 6px;
  border: 1px solid rgba(44, 246, 255, 0.24);
  background: var(--glow-hud-backdrop, rgba(2, 6, 14, 0.68));
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.42);
}

.glow-hud-signal-card {
  width: 100%;
  padding: 7px 9px 7px 10px;
  border: 1px solid rgba(255, 190, 46, 0.42);
  border-left: 3px solid var(--sig-accent, #ffbe2e);
  background: linear-gradient(120deg, rgba(255, 190, 46, 0.08), rgba(3, 8, 18, 0.84) 42%);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(8px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.48), 0 0 14px rgba(255, 190, 46, 0.12);
  pointer-events: auto;
  display: none;
}
.glow-hud-signal-card.visible {
  display: block;
}
.glow-hud-signal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: #ffd978;
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  margin-bottom: 3px;
}
.glow-hud-signal-title {
  color: #f0fdff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.25;
  margin-bottom: 4px;
}
.glow-hud-signal-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 9px;
  color: rgba(196, 232, 248, 0.88);
  margin-bottom: 5px;
}
.glow-hud-signal-timer {
  color: #ffd978;
  font-weight: 700;
}
.glow-hud-signal-timer.urgent {
  color: #ff4a6e;
}
.glow-hud-signal-btn {
  width: 100%;
  appearance: none;
  -webkit-appearance: none;
  padding: 3px 6px;
  background: rgba(44, 246, 255, 0.09);
  border: 1px solid rgba(44, 246, 255, 0.34);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-cyan, #2cf6ff);
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.glow-hud-signal-btn:hover {
  background: rgba(44, 246, 255, 0.22);
  border-color: #2cf6ff;
  color: #ffffff;
}

.glow-hud-sync-prompt {
  position: absolute;
  bottom: 140px;
  left: 50%;
  transform: translateX(-50%) translateY(6px);
  max-width: min(520px, calc(100vw - 44px));
  padding: 6px 14px;
  background:
    linear-gradient(90deg, rgba(44, 246, 255, 0.14), rgba(4, 10, 22, 0.90) 26%, rgba(4, 10, 22, 0.92)),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border: 1px solid var(--sync-accent, #2cf6ff);
  border-left: 3px solid var(--sync-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(10px);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6), 0 0 18px rgba(44, 246, 255, 0.2);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #eefcff;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  z-index: 25;
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.glow-hud-sync-prompt.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
body.glow-touch-active .glow-hud-sync-prompt.visible,
.glow-hud-root.glow-touch-active .glow-hud-sync-prompt.visible {
  pointer-events: auto;
  cursor: pointer;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  touch-action: manipulation;
}
@keyframes glowIntegrityCriticalPulse {
  0%, 100% {
    border-color: rgba(255, 58, 92, 0.95);
    box-shadow:
      inset 0 0 0 1px rgba(255, 58, 92, 0.22),
      0 4px 16px rgba(0, 0, 0, 0.56),
      0 0 18px rgba(255, 42, 84, 0.55);
  }
  50% {
    border-color: rgba(255, 118, 140, 0.98);
    box-shadow:
      inset 0 0 10px rgba(255, 58, 92, 0.34),
      0 4px 18px rgba(0, 0, 0, 0.6),
      0 0 26px rgba(255, 42, 84, 0.85);
  }
}
.glow-hud-integrity {
  position: absolute;
  left: 50%;
  bottom: calc(8px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: 416px;
  max-width: calc(100vw - 440px);
  height: 18px;
  padding: 0 9px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.06), rgba(3, 7, 15, 0.94));
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.36));
  clip-path: var(--gvec-chamfer-sm);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 4px 16px rgba(0, 0, 0, 0.52),
    0 0 12px rgba(44, 246, 255, 0.14);
  font-family: var(--font-mono);
  pointer-events: none;
  z-index: 22;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}
.glow-hud-integrity-label {
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: rgba(178, 238, 248, 0.86);
  text-transform: uppercase;
  flex-shrink: 0;
}
.glow-hud-integrity-track {
  position: relative;
  flex: 1;
  height: 6px;
  background: rgba(8, 20, 36, 0.9);
  border: 1px solid rgba(44, 246, 255, 0.24);
  overflow: hidden;
}
.glow-hud-integrity-track::after {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    90deg,
    transparent 0px,
    transparent 11px,
    rgba(3, 7, 15, 0.62) 11px,
    rgba(3, 7, 15, 0.62) 13px
  );
  pointer-events: none;
}
.glow-hud-integrity-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #16db9c, #2cf6ff);
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.65);
  transition: width 0.12s linear, background 0.18s ease, box-shadow 0.18s ease;
}
.glow-hud-integrity-val {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #c8fff4;
  min-width: 56px;
  text-align: right;
  flex-shrink: 0;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.45);
}
.glow-hud-integrity.state-caution {
  border-color: rgba(255, 190, 46, 0.66);
  box-shadow:
    inset 0 0 0 1px rgba(255, 190, 46, 0.12),
    0 4px 16px rgba(0, 0, 0, 0.54),
    0 0 14px rgba(255, 190, 46, 0.22);
}
.glow-hud-integrity.state-caution .glow-hud-integrity-label,
.glow-hud-integrity.state-caution .glow-hud-integrity-val {
  color: #ffe08a;
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.52);
}
.glow-hud-integrity.state-caution .glow-hud-integrity-track {
  border-color: rgba(255, 190, 46, 0.36);
}
.glow-hud-integrity.state-caution .glow-hud-integrity-fill {
  background: linear-gradient(90deg, #ff9224, #ffd24a);
  box-shadow: 0 0 10px rgba(255, 190, 46, 0.72);
}
.glow-hud-integrity.state-critical {
  border-color: rgba(255, 58, 92, 0.92);
  animation: glowIntegrityCriticalPulse 0.78s ease-in-out infinite;
}
.glow-hud-integrity.state-critical .glow-hud-integrity-label,
.glow-hud-integrity.state-critical .glow-hud-integrity-val {
  color: #ff8aa0;
  text-shadow: 0 0 9px rgba(255, 58, 92, 0.75);
}
.glow-hud-integrity.state-critical .glow-hud-integrity-track {
  border-color: rgba(255, 58, 92, 0.48);
}
.glow-hud-integrity.state-critical .glow-hud-integrity-fill {
  background: linear-gradient(90deg, #ff1e4a, #ff5c77);
  box-shadow: 0 0 12px rgba(255, 58, 92, 0.85);
}
.glow-hud-integrity.damage-hit {
  border-color: #ff4a70;
  box-shadow:
    inset 0 0 12px rgba(255, 58, 92, 0.55),
    0 0 20px rgba(255, 42, 84, 0.85);
}
.glow-hud-faction-row {
  display: grid;
  grid-template-columns: 34px 1fr 32px;
  align-items: center;
  gap: 5px;
  margin-bottom: 4px;
  padding: 1px 3px;
  margin-left: -3px;
  margin-right: -3px;
  border-left: 2px solid transparent;
}
.glow-hud-faction-row.is-allegiance {
  border-left-color: var(--fac-accent, #ff3ea5);
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.01));
  box-shadow: inset 0 0 8px rgba(44, 246, 255, 0.08);
}
.glow-hud-faction-code {
  font-weight: 700;
  white-space: nowrap;
}
.glow-hud-faction-star {
  margin-right: 1px;
  font-size: 9px;
  text-shadow: 0 0 6px currentColor;
}
.glow-hud-sanctuary-pill {
  display: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 4px 10px;
  border: 1px solid rgba(56, 242, 208, 0.72);
  border-left: 3px solid #38f2d0;
  background: linear-gradient(90deg, rgba(10, 44, 42, 0.88), rgba(5, 16, 28, 0.82));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #a8ffef;
  text-shadow: 0 0 10px rgba(56, 242, 208, 0.65);
  box-shadow: 0 0 16px rgba(56, 242, 208, 0.24);
  white-space: nowrap;
}
.glow-hud-sanctuary-pill.visible {
  display: inline-flex;
}
.glow-hud-faction-bar {
  position: relative;
  height: 4px;
  background: rgba(180, 210, 235, 0.14);
}
.glow-hud-faction-mid {
  position: absolute;
  left: 50%;
  top: -1px;
  width: 1px;
  height: 6px;
  background: rgba(220, 240, 255, 0.42);
}
.glow-hud-faction-fill {
  position: absolute;
  top: 0;
  height: 100%;
  transition: left 0.16s ease, width 0.16s ease;
}
.glow-hud-faction-val {
  text-align: right;
  font-size: 9.5px;
  color: #cfe4f5;
}
.glow-hud-faction-val.hostile {
  color: #ff4769;
  font-weight: 700;
}
.glow-hud-faction-val.allied {
  color: #42ffb8;
  font-weight: 700;
}
.glow-hud-factions.hud-hidden {
  display: none;
}
@keyframes glowFactionPeekIn {
  from {
    opacity: 0;
    transform: translateX(-6px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
.glow-hud-factions.peek-active {
  animation: glowFactionPeekIn 0.22s ease-out;
}

.glow-hud-toast {
  position: absolute;
  top: calc(86px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%) translateY(-6px);
  padding: 5px 14px;
  border: 1px solid rgba(44, 246, 255, 0.42);
  border-left: 3px solid #2cf6ff;
  background: rgba(3, 8, 18, 0.78);
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #ecfdff;
  opacity: 0;
  transition: opacity 0.25s ease, transform 0.25s ease;
  white-space: nowrap;
}
.glow-hud-toast.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.glow-hud-biome {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 18px 6px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--biome-accent, #2ee6ff) 56%, rgba(255, 255, 255, 0.22));
  background: rgba(3, 8, 18, 0.86);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow:
    0 4px 18px rgba(0, 0, 0, 0.56),
    0 0 14px color-mix(in srgb, var(--biome-accent, #2ee6ff) 24%, transparent);
  text-align: center;
  opacity: 0.94;
  transition: opacity 0.6s ease, transform 0.45s ease;
  --biome-accent: #2ee6ff;
}
.glow-hud-biome.highlight {
  opacity: 1;
  transform: translateX(-50%) scale(1.04);
}
.glow-hud-biome-title {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  white-space: nowrap;
  color: color-mix(in srgb, var(--biome-accent, #2ee6ff) 28%, #ffffff 72%);
  text-shadow:
    0 1px 4px rgba(2, 5, 12, 0.98),
    0 0 12px color-mix(in srgb, var(--biome-accent, #2ee6ff) 62%, transparent);
}
.glow-hud-biome-line {
  width: 164px;
  height: 1.5px;
  margin: 4px auto 0;
  background: linear-gradient(90deg, transparent, var(--biome-accent, #2ee6ff), transparent);
}
@media (max-width: 960px) {
  .glow-hud-biome {
    top: calc(60px + env(safe-area-inset-top, 0px));
  }
  .glow-hud-toast {
    top: calc(140px + env(safe-area-inset-top, 0px));
  }
  .glow-hud-left-stack {
    top: calc(58px + env(safe-area-inset-top, 0px));
    left: calc(12px + env(safe-area-inset-left, 0px));
  }
}

.glow-hud-reticle-layer {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.glow-hud-svg {
  width: min(64vmin, 480px);
  height: min(64vmin, 480px);
  overflow: visible;
  filter: drop-shadow(0 0 3px rgba(2, 6, 14, 0.92)) drop-shadow(0 0 7px rgba(44, 246, 255, 0.34));
}
.glow-arc-track {
  fill: none;
  stroke: rgba(44, 246, 255, 0.2);
  stroke-width: 2.1;
  stroke-linecap: round;
}
.glow-arc-speed {
  fill: none;
  stroke: #2cf6ff;
  stroke-width: 2.8;
  stroke-linecap: round;
  transition: stroke 0.15s ease;
}
.glow-arc-speed.boosting {
  stroke: #b5fcff;
  filter: drop-shadow(0 0 8px rgba(44, 246, 255, 0.92));
}
.glow-arc-energy {
  fill: none;
  stroke: #2cf6ff;
  stroke-width: 2.8;
  stroke-linecap: round;
  transition: stroke 0.12s ease, opacity 0.14s ease;
}
@keyframes glowRegenHoldPulse {
  0%, 100% { stroke: #2cf6ff; opacity: 0.94; }
  50% { stroke: #20cde0; opacity: 0.72; }
}
@keyframes glowLowEnergyPulse {
  0%, 100% { stroke: #ff9224; opacity: 1; }
  50% { stroke: #ff5818; opacity: 0.6; }
}
@keyframes glowDepletedPulse {
  0%, 100% { stroke: #ff2a55; opacity: 1; }
  50% { stroke: #ff6b86; opacity: 0.48; }
}
.glow-arc-energy.regen-paused {
  stroke: #2cf6ff;
  animation: glowRegenHoldPulse 0.9s ease-in-out infinite;
}
.glow-arc-energy.low-energy {
  stroke: #ff8c1a;
  animation: glowLowEnergyPulse 0.52s ease-in-out infinite;
}
.glow-arc-energy.depleted {
  stroke: #ff2a55;
  animation: glowDepletedPulse 0.4s ease-in-out infinite;
}
.glow-arc-hold-dot {
  fill: #2cf6ff;
  opacity: 0;
  transition: opacity 0.14s ease;
  filter: drop-shadow(0 0 4px rgba(44, 246, 255, 0.85));
}
.glow-arc-hold-dot.active {
  opacity: 0.86;
}
.glow-arc-label {
  fill: rgba(206, 240, 252, 0.88);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.16em;
  paint-order: stroke;
  stroke: rgba(2, 6, 14, 0.92);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.glow-arc-label.low-energy {
  fill: #ffb35c;
}
.glow-arc-label.depleted {
  fill: #ff6c89;
}
.glow-arc-auto-pill {
  display: none;
  opacity: 0;
}
.glow-arc-auto-pill.active {
  display: inline;
  opacity: 1;
}
.glow-arc-auto-pill-bg {
  fill: rgba(4, 18, 30, 0.88);
  stroke: rgba(44, 246, 255, 0.78);
  stroke-width: 1;
}
.glow-arc-auto-pill-text {
  fill: #8ffbff;
  font-family: var(--font-mono);
  font-size: 7.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.glow-arc-value {
  fill: #f0fdff;
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: 700;
  paint-order: stroke;
  stroke: rgba(2, 6, 14, 0.95);
  stroke-width: 3.6px;
  stroke-linejoin: round;
}
.glow-arc-value.low-energy {
  fill: #ffad47;
}
.glow-arc-value.depleted {
  fill: #ff5c7c;
}

.glow-hud-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 30px;
  height: 30px;
  margin-left: -15px;
  margin-top: -15px;
  transition: transform 0.04s linear;
}
.glow-hud-crosshair.fired > svg {
  transform: scale(1.32);
}
.glow-hud-crosshair > svg {
  width: 100%;
  height: 100%;
  transition: transform 0.12s ease-out;
  filter: drop-shadow(0 0 2px rgba(2, 6, 14, 0.95)) drop-shadow(0 0 5px rgba(44, 246, 255, 0.82));
}

@keyframes glowHitMarkerPop {
  0% { opacity: 1; transform: translate(-50%, -50%) scale(0.84); }
  30% { opacity: 1; transform: translate(-50%, -50%) scale(1.06); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.0); }
}
@keyframes glowHitMarkerKill {
  0% { opacity: 1; transform: translate(-50%, -50%) scale(0.86); }
  35% { opacity: 1; transform: translate(-50%, -50%) scale(1.32); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.48); }
}
.glow-hud-hitmarker {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 38px;
  height: 38px;
  transform: translate(-50%, -50%);
  opacity: 0;
  pointer-events: none;
}
.glow-hud-hitmarker svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.glow-hud-hitmarker line {
  stroke: #2cf6ff;
  stroke-width: 1.9;
  stroke-linecap: square;
}
.glow-hud-hitmarker.active.hit-normal {
  animation: glowHitMarkerPop 140ms ease-out forwards;
  filter: drop-shadow(0 0 5px rgba(44, 246, 255, 0.92));
}
.glow-hud-hitmarker.active.hit-normal line {
  stroke: #2cf6ff;
}
.glow-hud-hitmarker.active.hit-crit {
  animation: glowHitMarkerPop 200ms ease-out forwards;
  filter: drop-shadow(0 0 7px rgba(255, 210, 74, 0.96));
}
.glow-hud-hitmarker.active.hit-crit line {
  stroke: #ffd24a;
  stroke-width: 2.3;
}
.glow-hud-hitmarker.active.hit-kill {
  animation: glowHitMarkerKill 260ms ease-out forwards;
  filter: drop-shadow(0 0 6px rgba(255, 79, 162, 0.95)) drop-shadow(0 0 10px rgba(255, 210, 74, 0.85));
}
.glow-hud-hitmarker.active.hit-kill line {
  stroke: #ff4fa2;
  stroke-width: 2.6;
}
.glow-hud-hitmarker.active.hit-armor {
  animation: glowHitMarkerPop 140ms ease-out forwards;
  filter: drop-shadow(0 0 3px rgba(142, 164, 184, 0.6));
}
.glow-hud-hitmarker.active.hit-armor line {
  stroke: #8ea4b8;
  stroke-width: 1.7;
}

@keyframes glowDmgArcFade {
  0% { opacity: 1; }
  25% { opacity: 0.92; }
  100% { opacity: 0; }
}
.glow-hud-dmg-arc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 152px;
  height: 152px;
  margin-left: -76px;
  margin-top: -76px;
  opacity: 0;
  pointer-events: none;
  will-change: opacity, transform;
}
.glow-hud-dmg-arc svg {
  width: 100%;
  height: 100%;
  overflow: visible;
  filter: drop-shadow(0 0 6px rgba(255, 30, 72, 0.95)) drop-shadow(0 0 12px rgba(255, 30, 72, 0.55));
}
.glow-hud-dmg-arc.active {
  animation: glowDmgArcFade 420ms ease-out forwards;
}

.glow-hud-hints {
  position: absolute;
  left: 18px;
  bottom: 14px;
  max-width: 408px;
  padding: 5px 10px;
  border-left: 2px solid rgba(44, 246, 255, 0.55);
  background: rgba(3, 7, 16, 0.52);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 1.38;
  letter-spacing: 0.04em;
  color: rgba(210, 234, 246, 0.78);
}
.glow-hud-hints.hidden {
  display: none;
}

.glow-hud-form-strip {
  position: absolute;
  left: 50%;
  bottom: calc(30px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: 416px;
  max-width: calc(100vw - 440px);
  padding: 8px 9px 5px;
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  background: var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 10px 28px rgba(0, 0, 0, 0.56),
    0 0 18px rgba(44, 246, 255, 0.14);
  pointer-events: auto;
  z-index: 22;
}
.glow-hud-form-slots {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.glow-form-slot-wrap {
  position: relative;
  display: flex;
  min-width: 0;
}
.glow-form-slot {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 5px;
  background: rgba(8, 16, 30, 0.78);
  border: 1px solid rgba(148, 200, 232, 0.22);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.68));
  font-family: var(--font-mono);
  font-size: 9.8px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.glow-form-slot:hover {
  border-color: rgba(44, 246, 255, 0.62);
  color: #ffffff;
}
.glow-form-slot.active {
  background: linear-gradient(180deg, rgba(44, 246, 255, 0.24), rgba(44, 246, 255, 0.08));
  border-color: var(--slot-accent, var(--gvec-cyan, #2cf6ff));
  color: #ffffff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.26);
}
@keyframes glowFormSpotPulse {
  0%, 100% {
    background: linear-gradient(180deg, rgba(44, 246, 255, 0.34), rgba(255, 190, 46, 0.16));
    border-color: #2cf6ff;
    box-shadow: 0 0 14px rgba(44, 246, 255, 0.68), inset 0 0 10px rgba(255, 190, 46, 0.32);
  }
  50% {
    background: linear-gradient(180deg, rgba(255, 190, 46, 0.38), rgba(44, 246, 255, 0.22));
    border-color: #ffbe2e;
    box-shadow: 0 0 20px rgba(255, 190, 46, 0.85), inset 0 0 14px rgba(44, 246, 255, 0.45);
  }
}
@keyframes glowFormSpotRing {
  0% {
    opacity: 0.95;
    transform: scale(0.96);
  }
  70% {
    opacity: 0.35;
    transform: scale(1.1);
  }
  100% {
    opacity: 0;
    transform: scale(1.16);
  }
}
.glow-form-slot-wrap.spotlight .glow-form-slot {
  color: #ffffff;
  animation: glowFormSpotPulse 0.9s ease-in-out infinite;
}
.glow-form-spot-ring {
  position: absolute;
  inset: -3px;
  border: 2px solid var(--slot-accent, #2cf6ff);
  box-shadow: 0 0 12px var(--slot-accent, #2cf6ff), 0 0 8px rgba(255, 190, 46, 0.72);
  pointer-events: none;
  z-index: 2;
  animation: glowFormSpotRing 1.1s ease-out infinite;
}
.glow-form-new-badge {
  position: absolute;
  top: -7px;
  right: 3px;
  padding: 1px 4px;
  background: linear-gradient(90deg, #2cf6ff, #ffbe2e);
  color: #020814;
  font-family: var(--font-mono);
  font-size: 7.5px;
  font-weight: 900;
  letter-spacing: 0.12em;
  line-height: 1.15;
  clip-path: polygon(3px 0, 100% 0, 100% calc(100% - 3px), calc(100% - 3px) 100%, 0 100%, 0 3px);
  box-shadow: 0 0 10px rgba(255, 190, 46, 0.85);
  pointer-events: none;
  z-index: 3;
}
.glow-form-slot.locked {
  background: rgba(4, 10, 20, 0.36);
  border: 1px dashed rgba(148, 194, 226, 0.34);
  color: rgba(164, 198, 224, 0.54);
  cursor: pointer;
}
.glow-form-slot.locked:hover {
  border-color: rgba(255, 190, 46, 0.62);
  color: rgba(255, 224, 152, 0.88);
}
.glow-form-lock-icon {
  width: 10px;
  height: 10px;
  flex-shrink: 0;
  opacity: 0.78;
}
.glow-form-slot-key {
  font-size: 9px;
  color: var(--slot-accent, var(--gvec-cyan, #2cf6ff));
  opacity: 0.9;
}
.glow-hud-form-meta {
  margin-top: 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.08em;
  color: rgba(196, 230, 248, 0.82);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glow-hud-form-weapon {
  color: var(--gvec-gold, #ffbe2e);
  font-weight: 700;
  flex-shrink: 0;
}
.glow-hud-form-hint {
  overflow: hidden;
  text-overflow: ellipsis;
  color: rgba(186, 222, 245, 0.72);
}
.glow-hud-ability-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--ability-accent, #2cf6ff) 55%, transparent);
  background: rgba(4, 14, 28, 0.86);
  color: #eefcff;
  font-family: var(--font-mono);
  font-size: 8.5px;
  line-height: 1.15;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
  flex-shrink: 0;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, opacity 0.14s ease;
}
.glow-hud-ability-pill:hover {
  border-color: var(--ability-accent, #2cf6ff);
  box-shadow: 0 0 8px color-mix(in srgb, var(--ability-accent, #2cf6ff) 45%, transparent);
}
.glow-hud-ability-pill.is-ready {
  border-color: var(--ability-accent, #2cf6ff);
  box-shadow: 0 0 7px color-mix(in srgb, var(--ability-accent, #2cf6ff) 32%, transparent);
}
.glow-hud-ability-pill.is-active {
  border-color: #ffffff;
  background: color-mix(in srgb, var(--ability-accent, #2cf6ff) 24%, rgba(4, 14, 28, 0.9));
  box-shadow: 0 0 11px color-mix(in srgb, var(--ability-accent, #2cf6ff) 65%, transparent);
}
.glow-hud-ability-pill.is-cooldown {
  opacity: 0.62;
}
.glow-ability-key {
  color: var(--ability-accent, #2cf6ff);
  font-weight: 700;
}
.glow-ability-label {
  color: #eefcff;
  font-weight: 600;
}
.glow-ability-state {
  color: #24ff9e;
  font-weight: 700;
}
.glow-hud-ability-pill.is-cooldown .glow-ability-state {
  color: #ffbe2e;
}
.glow-hud-ability-pill.is-active .glow-ability-state {
  color: #ffffff;
}

.glow-secondary-locks {
  position: fixed;
  inset: 0;
  pointer-events: none;
}
.glow-secondary-lock {
  position: absolute;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  filter: drop-shadow(0 0 8px rgba(255, 190, 46, 0.85));
}

.glow-hud-telemetry {
  position: absolute;
  top: 52px;
  right: 18px;
  width: 312px;
  padding: 10px 12px;
  border: 1px solid rgba(44, 246, 255, 0.42);
  background: rgba(3, 8, 18, 0.82);
  backdrop-filter: blur(8px);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.5;
  color: #cfe9f7;
  display: none;
}
.glow-hud-telemetry.visible {
  display: block;
}
.glow-hud-telemetry-head {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid rgba(44, 246, 255, 0.25);
  padding-bottom: 4px;
  margin-bottom: 6px;
  color: #2cf6ff;
  font-weight: 700;
  letter-spacing: 0.12em;
}
.glow-hud-telemetry-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.glow-hud-telemetry-row .k {
  color: #7c93b0;
}
.glow-hud-badge-ok {
  color: #36ffa8;
  font-weight: 700;
}
.glow-hud-badge-warn {
  color: #ff942e;
  font-weight: 700;
}

.glow-hud-root.title-active .glow-hud-status-wrap,
.glow-hud-root.title-active .glow-hud-top-actions,
.glow-hud-root.title-active .glow-hud-left-stack,
.glow-hud-root.title-active .glow-hud-biome,
.glow-hud-root.title-active .glow-hud-reticle-layer,
.glow-hud-root.title-active .glow-hud-hints,
.glow-hud-root.title-active .glow-hud-form-strip,
.glow-hud-root.title-active .glow-hud-integrity,
.glow-hud-root.title-active .glow-target-layer {
  display: none;
}

.glow-hud-root.hud-preset-minimal .glow-hud-status-wrap,
.glow-hud-root.hud-preset-minimal .glow-hud-top-actions,
.glow-hud-root.hud-preset-minimal .glow-hud-factions,
.glow-hud-root.hud-preset-minimal .glow-hud-signal-card,
.glow-hud-root.hud-preset-minimal .glow-hud-form-strip,
.glow-hud-root.hud-preset-minimal .glow-hud-hints,
.glow-hud-root.hud-preset-minimal .glow-hud-integrity.is-full {
  display: none;
}
/* Safety hatch: never lock tablet/touch players out of Settings/Menu when HUD Density is MINIMAL */
body.glow-touch-active .glow-hud-root.hud-preset-minimal:not(.title-active) .glow-hud-top-actions,
.glow-hud-root.glow-touch-active.hud-preset-minimal:not(.title-active) .glow-hud-top-actions {
  display: flex;
}
body.glow-touch-active .glow-hud-root.hud-preset-minimal .glow-hud-top-actions > :not([data-ref="settingsBtn"]),
.glow-hud-root.glow-touch-active.hud-preset-minimal .glow-hud-top-actions > :not([data-ref="settingsBtn"]) {
  display: none;
}
body.glow-touch-active .glow-hud-root.hud-preset-minimal [data-ref="settingsBtn"],
.glow-hud-root.glow-touch-active.hud-preset-minimal [data-ref="settingsBtn"] {
  min-width: 44px;
  min-height: 44px;
  opacity: 0.88;
}
.glow-hud-root.hud-preset-minimal .glow-hud-biome:not(.highlight) {
  opacity: 0;
  pointer-events: none;
}

.glow-hud-root.competitive-arena .glow-hud-factions,
.glow-hud-root.competitive-arena .glow-hud-signal-card,
.glow-hud-root.competitive-arena .glow-hud-cores-pill,
.glow-hud-root.competitive-arena [data-ref="campaignCoresSep"],
.glow-hud-root.competitive-arena .glow-hud-heat-pill {
  display: none !important;
}

.glow-hud-modal {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 50% 44%, rgba(6, 16, 34, 0.62), rgba(2, 4, 10, 0.88));
  backdrop-filter: blur(5px);
  pointer-events: auto;
}
.glow-hud-modal.title-overlay {
  justify-content: flex-start;
  align-items: center;
  padding: 12px 28px 50px 28px;
  box-sizing: border-box;
  background: linear-gradient(
    90deg,
    rgba(2, 6, 16, 0.56) 0%,
    rgba(2, 7, 18, 0.28) 36%,
    rgba(1, 4, 12, 0.05) 62%,
    transparent 100%
  );
  backdrop-filter: none;
}
.glow-hud-modal.hidden {
  display: none;
}
.glow-title-cut-veil {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: radial-gradient(
    ellipse at center,
    rgba(2, 6, 16, 0.86) 0%,
    rgba(1, 3, 10, 0.98) 100%
  );
  opacity: 0;
  will-change: opacity;
}
.glow-hud-card {
  width: min(500px, 92vw);
  padding: 28px 30px;
  border: 1px solid rgba(44, 246, 255, 0.46);
  background: rgba(4, 9, 20, 0.88);
  box-shadow: 0 0 38px rgba(44, 246, 255, 0.18), inset 0 0 22px rgba(44, 246, 255, 0.06);
  text-align: center;
}
.glow-hud-card.mode-select {
  position: relative;
  z-index: 2;
  width: min(528px, calc(100vw - 56px));
  max-height: calc(100vh - 68px);
  overflow-y: auto;
  padding: 12px 16px 12px;
  text-align: left;
  background: linear-gradient(155deg, rgba(6, 16, 32, 0.84), rgba(3, 7, 16, 0.78) 62%);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(44, 246, 255, 0.44);
  border-left: 3px solid #2cf6ff;
  box-shadow:
    0 18px 48px rgba(0, 0, 0, 0.56),
    0 0 32px rgba(44, 246, 255, 0.16),
    inset 0 0 20px rgba(44, 246, 255, 0.06);
}
@keyframes glowLiveFeedPulse {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 8px rgba(44, 246, 255, 0.95);
  }
  50% {
    opacity: 0.42;
    box-shadow: 0 0 3px rgba(44, 246, 255, 0.45);
  }
}
.glow-title-feed-bar {
  position: absolute;
  left: calc(28px + env(safe-area-inset-left, 0px));
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 5px 10px 5px 12px;
  border: 1px solid rgba(44, 246, 255, 0.36);
  border-left: 3px solid #2cf6ff;
  background: rgba(3, 8, 18, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(220, 246, 255, 0.92);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.48), 0 0 14px rgba(44, 246, 255, 0.14);
}
.glow-title-feed-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #2cf6ff;
  flex-shrink: 0;
  animation: glowLiveFeedPulse 1.8s ease-in-out infinite;
}
.glow-title-feed-caption {
  white-space: nowrap;
  color: #e6fbff;
  font-weight: 600;
}
.glow-title-feed-next {
  appearance: none;
  -webkit-appearance: none;
  padding: 3px 9px;
  border: 1px solid rgba(44, 246, 255, 0.48);
  background: rgba(44, 246, 255, 0.12);
  clip-path: var(--gvec-chamfer-sm);
  color: #8df8ff;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.glow-title-feed-next:hover,
.glow-title-feed-next:focus-visible {
  background: rgba(44, 246, 255, 0.26);
  border-color: #2cf6ff;
  color: #ffffff;
  box-shadow: 0 0 12px rgba(44, 246, 255, 0.36);
}
.glow-hud-card.gameover {
  border-color: rgba(255, 46, 151, 0.65);
  box-shadow: 0 0 42px rgba(255, 46, 151, 0.22), inset 0 0 24px rgba(255, 46, 151, 0.08);
}
.glow-hud-logo {
  font-size: 38px;
  font-weight: 700;
  letter-spacing: 0.36em;
  padding-left: 0.36em;
  color: #e9fdff;
  text-shadow: 0 0 20px rgba(44, 246, 255, 0.82);
}
.glow-hud-card.mode-select .glow-hud-logo {
  font-size: 26px;
  letter-spacing: 0.3em;
  padding-left: 0;
  line-height: 1.0;
}
.glow-hud-subtitle {
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.22em;
  color: #82a6c4;
  text-transform: uppercase;
}
.glow-hud-card.mode-select .glow-hud-subtitle {
  margin-top: 3px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.18);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 9.2px;
  letter-spacing: 0.15em;
  color: rgba(186, 232, 248, 0.84);
}
.glow-title-setup {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 9px;
  padding: 8px 10px;
  border: 1px solid rgba(44, 246, 255, 0.24);
  background: rgba(3, 9, 20, 0.72);
  clip-path: var(--gvec-chamfer-sm);
}
.glow-title-setup-row {
  display: grid;
  grid-template-columns: 64px 1fr;
  align-items: center;
  gap: 6px;
}
.glow-title-setup-label {
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: rgba(164, 214, 238, 0.78);
  text-transform: uppercase;
  white-space: nowrap;
}
.glow-title-pill-group {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.glow-title-pill-group.diff {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.glow-title-pill-group.fac {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.glow-title-pill {
  appearance: none;
  -webkit-appearance: none;
  padding: 4px 2px;
  border: 1px solid rgba(148, 200, 232, 0.24);
  background: rgba(8, 18, 34, 0.72);
  clip-path: var(--gvec-chamfer-sm);
  color: rgba(196, 228, 245, 0.82);
  font-family: var(--font-mono);
  font-size: 8.4px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  outline: none;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.glow-title-pill:hover,
.glow-title-pill:focus-visible {
  border-color: var(--pill-accent, #2ee6ff);
  color: #ffffff;
}
.glow-title-pitch-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--fac-accent, #2ee6ff) 36%, rgba(148, 200, 232, 0.22));
  border-left: 3px solid var(--fac-accent, #2ee6ff);
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--fac-accent, #2ee6ff) 11%, rgba(4, 10, 22, 0.88)),
    rgba(3, 8, 18, 0.86) 62%
  );
  clip-path: var(--gvec-chamfer-sm);
  transition: border-color 0.16s ease, background 0.16s ease;
}
.glow-title-pitch-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: nowrap;
  gap: 6px;
  min-width: 0;
}
.glow-title-pitch-id {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}
.glow-title-pitch-name {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--fac-accent, #2ee6ff);
  text-transform: uppercase;
  white-space: nowrap;
  text-shadow: 0 0 10px color-mix(in srgb, var(--fac-accent, #2ee6ff) 45%, transparent);
}
.glow-title-pitch-doctrine {
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--fac-accent, #2ee6ff) 52%, transparent);
  background: color-mix(in srgb, var(--fac-accent, #2ee6ff) 14%, rgba(4, 12, 24, 0.8));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 7.8px;
  font-weight: 700;
  letter-spacing: 0.07em;
  color: #eefcff;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glow-title-pitch-biome {
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.06em;
  color: rgba(186, 224, 244, 0.78);
  text-transform: uppercase;
  white-space: nowrap;
  flex-shrink: 0;
}
.glow-title-pitch-summary {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 10.2px;
  line-height: 1.36;
  color: rgba(226, 244, 255, 0.92);
}
.glow-title-pitch-summary strong {
  color: #ffffff;
  font-weight: 600;
}
.glow-title-fleet-strip {
  font-family: var(--font-mono);
  font-size: 8.4px;
  letter-spacing: 0.04em;
  color: rgba(196, 232, 248, 0.82);
  padding-top: 4px;
  border-top: 1px solid rgba(148, 200, 232, 0.14);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glow-title-fleet-strip strong {
  color: var(--fac-accent, #2ee6ff);
  font-weight: 700;
  margin-right: 4px;
}
.glow-title-diplomacy {
  font-family: var(--font-mono);
  font-size: 8.4px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: rgba(214, 236, 248, 0.92);
  padding-top: 4px;
  margin-top: 1px;
  border-top: 1px solid rgba(148, 200, 232, 0.14);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-transform: uppercase;
}
.glow-title-pill.active {
  border-color: var(--pill-accent, #2cf6ff);
  background: rgba(14, 34, 54, 0.92);
  color: #ffffff;
  box-shadow: inset 0 0 10px rgba(44, 246, 255, 0.18), 0 0 10px color-mix(in srgb, var(--pill-accent, #2cf6ff) 45%, transparent);
}
.glow-hud-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 12px;
}
.glow-hud-actions.mode-rail-stack {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
  margin-top: 0;
}
.glow-hud-btn {
  padding: 12px 11px;
  border: 1px solid rgba(44, 246, 255, 0.65);
  background: rgba(12, 34, 52, 0.55);
  clip-path: var(--gvec-chamfer-sm);
  color: #e8fdff;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease, border-color 0.15s ease;
}
.glow-hud-actions.mode-rail-stack .glow-hud-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  padding: 8px 11px;
  border-left-width: 3px;
}
.glow-hud-actions.mode-rail-stack .glow-hud-btn.primary-cta {
  grid-column: 1 / -1;
  padding: 11px 14px;
  border: 1px solid #2cf6ff;
  border-left: 4px solid #7efbff;
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.34), rgba(14, 92, 128, 0.68) 54%, rgba(6, 30, 52, 0.88));
  color: #ffffff;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45), 0 0 22px rgba(44, 246, 255, 0.28), inset 0 0 18px rgba(44, 246, 255, 0.14);
}
.glow-hud-actions.mode-rail-stack .glow-hud-btn.primary-cta .glow-hud-btn-title {
  font-size: 13px;
  letter-spacing: 0.18em;
  text-shadow: 0 0 12px rgba(44, 246, 255, 0.65);
}
.glow-hud-actions.mode-rail-stack .glow-hud-btn.primary-cta:hover:not(:disabled) {
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.48), rgba(18, 114, 154, 0.78) 54%, rgba(10, 44, 72, 0.94));
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.52), 0 0 28px rgba(44, 246, 255, 0.46);
}
.glow-hud-btn-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 5px;
}
.glow-hud-btn-title {
  font-size: 10.8px;
  font-weight: 700;
  letter-spacing: 0.13em;
}
.glow-hud-btn:hover:not(:disabled) {
  background: rgba(44, 246, 255, 0.2);
  box-shadow: 0 0 18px rgba(44, 246, 255, 0.45);
  transform: translateY(-1px);
}
.glow-hud-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.glow-hud-btn.sandbox {
  border-color: rgba(36, 255, 158, 0.42);
  border-left-color: #24ff9e;
  background: rgba(8, 28, 24, 0.68);
  color: #d8ffec;
}
.glow-hud-btn.sandbox:hover:not(:disabled) {
  border-color: rgba(36, 255, 158, 0.82);
  background: rgba(16, 62, 44, 0.78);
  box-shadow: 0 0 16px rgba(36, 255, 158, 0.34);
}
.glow-hud-btn.rogue {
  border-color: rgba(255, 72, 152, 0.42);
  border-left-color: #ff4fa2;
  background: rgba(30, 10, 24, 0.68);
  color: #ffdce9;
}
.glow-hud-btn.rogue:hover:not(:disabled) {
  border-color: rgba(255, 72, 152, 0.82);
  background: rgba(62, 16, 42, 0.78);
  box-shadow: 0 0 16px rgba(255, 46, 151, 0.36);
}
.glow-hud-btn-desc {
  display: block;
  margin-top: 3px;
  font-family: var(--font-sans);
  font-size: 9.4px;
  font-weight: 400;
  line-height: 1.28;
  letter-spacing: 0.015em;
  text-transform: none;
  color: rgba(212, 236, 248, 0.84);
}
.glow-hud-feature-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
  margin-top: 7px;
}
.glow-hud-feature-card {
  appearance: none;
  -webkit-appearance: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: 2px;
  padding: 6px 9px;
  border: 1px solid rgba(44, 246, 255, 0.5);
  border-left: 3px solid var(--feat-accent, #ffbe2e);
  background: linear-gradient(125deg, rgba(44, 246, 255, 0.1), rgba(6, 14, 28, 0.82) 56%);
  clip-path: var(--gvec-chamfer-sm);
  color: #eefcff;
  font-family: var(--font-mono);
  cursor: pointer;
  outline: none;
  transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease, transform 0.1s ease;
}
.glow-hud-feature-card.mp {
  --feat-accent: #ffbe2e;
  border-color: rgba(255, 190, 46, 0.54);
  background: linear-gradient(125deg, rgba(255, 190, 46, 0.13), rgba(6, 14, 28, 0.82) 58%);
}
.glow-hud-feature-card.manual {
  --feat-accent: #24ff9e;
  border-color: rgba(36, 255, 158, 0.54);
  background: linear-gradient(125deg, rgba(36, 255, 158, 0.13), rgba(6, 14, 28, 0.82) 58%);
}
.glow-hud-feature-card:hover,
.glow-hud-feature-card:focus-visible {
  border-color: var(--feat-accent, #2cf6ff);
  box-shadow: 0 0 20px rgba(44, 246, 255, 0.26);
  transform: translateY(-1px);
}
.glow-hud-feature-card.mp:hover,
.glow-hud-feature-card.mp:focus-visible {
  background: linear-gradient(125deg, rgba(255, 190, 46, 0.22), rgba(10, 20, 38, 0.9) 60%);
  box-shadow: 0 0 20px rgba(255, 190, 46, 0.32);
}
.glow-hud-feature-card.manual:hover,
.glow-hud-feature-card.manual:focus-visible {
  background: linear-gradient(125deg, rgba(36, 255, 158, 0.22), rgba(10, 20, 38, 0.9) 60%);
  box-shadow: 0 0 20px rgba(36, 255, 158, 0.32);
}
.glow-hud-feature-title {
  font-size: 9.8px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: #f4feff;
}
.glow-hud-feature-card.mp .glow-hud-feature-title {
  color: #ffe28a;
  text-shadow: 0 0 10px rgba(255, 190, 46, 0.45);
}
.glow-hud-feature-card.manual .glow-hud-feature-title {
  color: #9effd3;
  text-shadow: 0 0 10px rgba(36, 255, 158, 0.45);
}
.glow-hud-feature-sub {
  font-family: var(--font-sans);
  font-size: 9.2px;
  line-height: 1.22;
  color: rgba(212, 236, 248, 0.8);
}
.glow-hud-title-util {
  margin-top: 7px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.glow-hud-title-util .gvec-btn {
  flex-direction: row;
  padding: 5px 4px;
  font-size: 8.6px;
  letter-spacing: 0.06em;
  white-space: nowrap;
}
.glow-hud-stats-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 14px;
  margin: 18px 0 22px;
  padding: 12px;
  border: 1px solid rgba(255, 46, 151, 0.28);
  background: rgba(20, 6, 16, 0.6);
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-align: left;
}
.glow-hud-stats-grid .label {
  color: #a9869c;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.glow-hud-stats-grid .val {
  color: #fff0f7;
  font-size: 14px;
  font-weight: 700;
}

/* 3D Projected Target-Lock Bracket, Predictive Lead Pip & Off-Screen Hostile Chevrons */
.glow-hud-status-wrap {
  position: absolute;
  top: calc(14px + env(safe-area-inset-top, 0px));
  left: calc(16px + env(safe-area-inset-left, 0px));
  display: flex;
  align-items: center;
  gap: 8px;
}
.glow-hud-top-actions {
  position: absolute;
  top: calc(14px + env(safe-area-inset-top, 0px));
  right: calc(16px + env(safe-area-inset-right, 0px));
  display: flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}
.glow-hud-top-actions .gvec-icon-btn {
  padding: 4px 7px;
  gap: 3px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.glow-hud-status-wrap .glow-hud-status {
  position: static;
  clip-path: var(--gvec-chamfer-sm);
}
.glow-hud-factions {
  clip-path: var(--gvec-chamfer-sm);
}
.glow-hud-telemetry {
  clip-path: var(--gvec-chamfer-md);
}
.glow-hud-hints {
  clip-path: var(--gvec-chamfer-sm);
}
.glow-hud-card {
  clip-path: var(--gvec-chamfer-lg);
}
.glow-hud-btn {
  clip-path: var(--gvec-chamfer-sm);
}

.glow-target-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 21;
}

.glow-target-bracket {
  position: absolute;
  width: 58px;
  height: 58px;
  margin-left: -29px;
  margin-top: -29px;
  opacity: 0;
  transition: opacity 0.08s ease;
  will-change: transform;
}
.glow-target-bracket.visible {
  opacity: 1;
}
.glow-target-bracket svg {
  width: 100%;
  height: 100%;
  overflow: visible;
  filter: drop-shadow(0 0 8px rgba(44, 246, 255, 0.75));
}
.glow-target-bracket.hard svg {
  filter: drop-shadow(0 0 11px rgba(255, 58, 92, 0.9));
}
.glow-target-meta {
  position: absolute;
  top: -28px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-shadow: 0 0 8px rgba(2, 5, 12, 0.98), 0 0 2px #000;
}
.glow-target-hp-bar {
  width: 54px;
  height: 3px;
  background: rgba(6, 12, 22, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.18);
}
.glow-target-hp-fill {
  height: 100%;
  transition: width 0.08s linear;
}
.glow-target-dist {
  position: absolute;
  bottom: -18px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: rgba(230, 246, 255, 0.92);
  text-shadow: 0 0 8px rgba(2, 5, 12, 0.98);
}

.glow-lead-pip {
  position: absolute;
  width: 24px;
  height: 24px;
  margin-left: -12px;
  margin-top: -12px;
  opacity: 0;
  transition: opacity 0.08s ease;
}
.glow-lead-pip.visible {
  opacity: 1;
}
.glow-lead-pip svg {
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 0 8px rgba(255, 190, 46, 0.9));
}

.glow-threat-ring {
  position: fixed;
  inset: 0;
  pointer-events: none;
}
.glow-threat-chevron {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 18px;
  height: 18px;
  margin-left: -9px;
  margin-top: -9px;
  filter: drop-shadow(0 0 8px rgba(255, 58, 92, 0.9));
}

.glow-hud-mp-pill {
  width: 100%;
  padding: 6px 9px;
  border: 1px solid rgba(44, 246, 255, 0.44);
  border-left: 3px solid var(--gvec-cyan, #2cf6ff);
  background: linear-gradient(120deg, rgba(44, 246, 255, 0.12), rgba(3, 8, 18, 0.86) 52%);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(8px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.48), 0 0 14px rgba(44, 246, 255, 0.14);
  pointer-events: auto;
  display: none;
  flex-direction: column;
  gap: 5px;
}
.glow-hud-mp-pill.visible {
  display: flex;
}
.glow-hud-mp-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.glow-hud-mp-code-btn {
  appearance: none;
  -webkit-appearance: none;
  background: transparent;
  border: 0;
  padding: 0;
  color: #2cf6ff;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
  cursor: pointer;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.55);
}
.glow-hud-mp-code-btn:hover {
  color: #ffffff;
}
.glow-hud-mp-role {
  padding: 1px 5px;
  border: 1px solid rgba(44, 246, 255, 0.45);
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #aef9ff;
}
.glow-hud-mp-role.is-host {
  border-color: rgba(255, 190, 46, 0.72);
  color: #ffd978;
}
.glow-hud-mp-count {
  color: rgba(196, 232, 248, 0.86);
  font-size: 8.5px;
  letter-spacing: 0.12em;
}
.glow-hud-mp-leave-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 2px 7px;
  background: rgba(255, 58, 92, 0.14);
  border: 1px solid rgba(255, 58, 92, 0.52);
  clip-path: var(--gvec-chamfer-sm);
  color: #ff9eb0;
  font-family: var(--font-mono);
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  cursor: pointer;
}
.glow-hud-mp-leave-btn:hover {
  background: rgba(255, 58, 92, 0.28);
  color: #ffffff;
}

.glow-remote-labels {
  position: fixed;
  inset: 0;
  pointer-events: none;
}
.glow-remote-label {
  position: absolute;
  left: 0;
  top: 0;
  display: none;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  background: rgba(3, 8, 18, 0.84);
  border: 1px solid var(--pilot-accent, #2cf6ff);
  border-left: 3px solid var(--pilot-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: #eefcff;
  white-space: nowrap;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55), 0 0 12px rgba(44, 246, 255, 0.16);
  transform: translate(-50%, -100%);
  will-change: transform;
}
.glow-remote-label.visible {
  display: inline-flex;
}
.glow-remote-label.arc-dimmed {
  opacity: 0.28;
}
.glow-remote-label-host {
  color: #ffd978;
  font-size: 8.5px;
  letter-spacing: 0.12em;
}
.glow-remote-label-host.hidden {
  display: none;
}
.glow-remote-label-name {
  color: #f2fdff;
}
.glow-remote-label-dist {
  color: var(--pilot-accent, #2cf6ff);
  font-size: 8.5px;
}

.glow-hud-status-quanta {
  color: #ffd978;
  font-weight: 700;
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.45);
  pointer-events: auto;
  cursor: pointer;
}
.glow-hud-status-quanta.standby {
  color: #ff9f2e;
  text-shadow: 0 0 10px rgba(255, 130, 30, 0.72);
}

.glow-hud-reassembly {
  position: absolute;
  top: 56%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(440px, 90vw);
  padding: 14px 20px 15px;
  border: 1px solid rgba(44, 246, 255, 0.62);
  border-left: 3px solid #2cf6ff;
  background: linear-gradient(180deg, rgba(5, 15, 32, 0.9), rgba(2, 7, 16, 0.94));
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.68), 0 0 24px rgba(44, 246, 255, 0.24);
  font-family: var(--font-mono);
  text-align: center;
  pointer-events: none;
  z-index: 28;
  display: none;
}
.glow-hud-reassembly.visible {
  display: block;
}
.glow-hud-reassembly-title {
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: #e9fdff;
  text-shadow: 0 0 12px rgba(44, 246, 255, 0.65);
  margin-bottom: 9px;
}
.glow-hud-reassembly-track {
  height: 7px;
  background: rgba(44, 246, 255, 0.14);
  border: 1px solid rgba(44, 246, 255, 0.36);
  overflow: hidden;
  margin-bottom: 8px;
}
.glow-hud-reassembly-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #2cf6ff, #24ff9e);
  box-shadow: 0 0 14px rgba(44, 246, 255, 0.72);
  transition: width 0.08s linear;
}
.glow-hud-reassembly-sub {
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: #ffbe5c;
  text-transform: uppercase;
}

.glow-hud-resume-badge {
  display: none;
  margin: 0;
  padding: 2px 6px;
  max-width: 100%;
  width: fit-content;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  clip-path: var(--gvec-chamfer-sm);
  border: 1px solid rgba(255, 190, 46, 0.85);
  background: rgba(255, 190, 46, 0.2);
  color: #ffe28a;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.65);
  flex-shrink: 1;
}
.glow-hud-resume-badge.normal-resume {
  border-color: rgba(44, 246, 255, 0.82);
  background: rgba(44, 246, 255, 0.18);
  color: #b8fbff;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.62);
}
.glow-hud-btn.has-resume {
  border-color: rgba(44, 246, 255, 0.9);
  box-shadow: 0 0 18px rgba(44, 246, 255, 0.28), inset 0 0 12px rgba(44, 246, 255, 0.12);
}
.glow-hud-btn.has-resume .glow-hud-resume-badge {
  display: inline-block;
}
.glow-hud-btn.rogue.has-resume {
  border-color: rgba(255, 190, 46, 0.88);
  box-shadow: 0 0 20px rgba(255, 46, 151, 0.35), inset 0 0 14px rgba(255, 190, 46, 0.14);
}
.glow-hud-btn.new-faction-run .glow-hud-resume-badge {
  display: inline-block;
  border-color: rgba(36, 255, 158, 0.82);
  background: rgba(36, 255, 158, 0.16);
  color: #b4ffdc;
  text-shadow: 0 0 8px rgba(36, 255, 158, 0.55);
}
.glow-hud-save-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 15px;
  padding: 0 4px;
  margin-left: 5px;
  clip-path: var(--gvec-chamfer-sm);
  border: 1px solid rgba(44, 246, 255, 0.56);
  background: rgba(44, 246, 255, 0.16);
  color: #aef9ff;
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.glow-hud-autosave-pulse {
  position: absolute;
  top: calc(46px + env(safe-area-inset-top, 0px));
  right: calc(16px + env(safe-area-inset-right, 0px));
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid rgba(44, 246, 255, 0.52);
  border-left: 3px solid #2cf6ff;
  background: rgba(3, 10, 22, 0.82);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #b8fbff;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45), 0 0 14px rgba(44, 246, 255, 0.22);
  opacity: 0;
  transform: translateY(-4px);
  pointer-events: none;
  z-index: 26;
  transition: opacity 0.28s ease, transform 0.28s ease;
}
.glow-hud-autosave-pulse.visible {
  opacity: 1;
  transform: translateY(0);
}
.glow-hud-autosave-pulse.tone-amber {
  border-color: rgba(255, 190, 46, 0.62);
  border-left-color: #ffbe2e;
  color: #ffe28a;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.48), 0 0 14px rgba(255, 190, 46, 0.26);
}
.glow-hud-root.title-active .glow-hud-autosave-pulse {
  display: none;
}

@media (max-width: 1160px) {
  .glow-hud-top-actions {
    gap: 3px;
    right: calc(12px + env(safe-area-inset-right, 0px));
  }
  .glow-hud-top-actions .gvec-icon-btn {
    padding: 4px 6px;
    font-size: 8.5px;
    letter-spacing: 0.06em;
  }
  .glow-hud-autosave-pulse {
    top: calc(56px + env(safe-area-inset-top, 0px));
    right: calc(12px + env(safe-area-inset-right, 0px));
    font-size: 8.5px;
  }
  .glow-hud-status-wrap {
    left: calc(12px + env(safe-area-inset-left, 0px));
  }
  .glow-hud-status {
    padding: 4px 7px;
    font-size: 9px;
    gap: 4px;
    letter-spacing: 0.04em;
  }
  .glow-hud-status-extra {
    display: none;
  }
  .glow-hud-toast {
    top: calc(86px + env(safe-area-inset-top, 0px));
  }
}

/* v0.027 Overdrive Surge Golden-Cyan Edge Aura */
@keyframes glowOverdriveAuraPulse {
  0%, 100% {
    opacity: 0.72;
  }
  50% {
    opacity: 1;
  }
}
.glow-hud-overdrive-aura {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 14;
  opacity: 0;
  background:
    radial-gradient(ellipse at center, transparent 62%, rgba(44, 246, 255, 0.14) 86%, rgba(255, 190, 46, 0.28) 100%);
  box-shadow:
    inset 0 0 34px rgba(255, 190, 46, 0.22),
    inset 0 0 72px rgba(44, 246, 255, 0.16);
  transition: opacity 0.26s ease;
}
.glow-hud-overdrive-aura.active {
  opacity: 1;
  animation: glowOverdriveAuraPulse 1.4s ease-in-out infinite;
}
.glow-hud-root.title-active .glow-hud-overdrive-aura {
  display: none;
}

/* v0.027 Top-Left Status Campaign Cores Counter */
.glow-hud-cores-pill {
  color: #ff6ec7;
  font-weight: 700;
  white-space: nowrap;
  text-shadow: 0 0 8px rgba(255, 62, 165, 0.45);
}
.glow-hud-cores-pill.all-liberated {
  color: #24ff9e;
  text-shadow: 0 0 9px rgba(36, 255, 158, 0.7);
}

/* v0.027 Sovereign Raid Boss Bar (top-center, top: 52px, zero overlap with biome header or onboarding) */
@keyframes glowSovereignSweepAlert {
  0%, 100% {
    border-color: rgba(255, 42, 84, 0.92);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.62), 0 0 18px rgba(255, 42, 84, 0.55);
  }
  50% {
    border-color: #ffbe2e;
    box-shadow: 0 6px 26px rgba(0, 0, 0, 0.65), 0 0 28px rgba(255, 190, 46, 0.75);
  }
}
.glow-hud-sovereign-bar {
  position: absolute;
  top: calc(52px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  width: min(468px, calc(100vw - 440px));
  min-width: 280px;
  box-sizing: border-box;
  display: none;
  flex-direction: column;
  gap: 4px;
  padding: 7px 12px 6px;
  background:
    linear-gradient(180deg, rgba(255, 62, 165, 0.12) 0%, rgba(4, 8, 18, 0.90) 48%),
    var(--gvec-bg-deep, rgba(3, 7, 15, 0.92));
  border: 1px solid var(--sov-accent, #ff3ea5);
  border-left: 3px solid var(--sov-accent, #ff3ea5);
  clip-path: var(--gvec-chamfer-sm);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    0 8px 26px rgba(0, 0, 0, 0.62),
    0 0 20px rgba(255, 62, 165, 0.24);
  font-family: var(--font-mono);
  pointer-events: none;
  z-index: 23;
}
.glow-hud-sovereign-bar.visible {
  display: flex;
}
.glow-hud-sovereign-bar.sweep-alert {
  animation: glowSovereignSweepAlert 0.65s ease-in-out infinite;
}
.glow-hud-root.title-active .glow-hud-sovereign-bar {
  display: none;
}
.glow-hud-root.sovereign-bar-active .glow-hud-toast {
  top: calc(132px + env(safe-area-inset-top, 0px));
}
@media (max-width: 960px) {
  .glow-hud-sovereign-bar {
    top: calc(138px + env(safe-area-inset-top, 0px));
    width: min(468px, calc(100vw - 32px));
  }
  .glow-hud-root.sovereign-bar-active .glow-hud-toast {
    top: calc(210px + env(safe-area-inset-top, 0px));
  }
}
.glow-hud-sovereign-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.glow-hud-sovereign-name {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: #f6fdff;
  text-shadow: 0 0 10px var(--sov-accent, #ff3ea5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glow-hud-sovereign-phase {
  flex-shrink: 0;
  padding: 2px 7px;
  border: 1px solid rgba(255, 210, 90, 0.68);
  background: rgba(255, 210, 90, 0.14);
  color: #ffe28a;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
}
.glow-hud-sovereign-phase.phase-exposed {
  border-color: rgba(44, 246, 255, 0.78);
  background: rgba(44, 246, 255, 0.18);
  color: #b8fbff;
}
.glow-hud-sovereign-phase.phase-sweep {
  border-color: #ff3a5c;
  background: rgba(255, 34, 68, 0.32);
  color: #ffffff;
  text-shadow: 0 0 8px rgba(255, 58, 92, 0.9);
}
.glow-hud-sovereign-hp-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.glow-hud-sovereign-track {
  position: relative;
  flex: 1;
  height: 7px;
  background: rgba(12, 16, 30, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  overflow: hidden;
}
.glow-hud-sovereign-track::after {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    90deg,
    transparent 0px,
    transparent 16px,
    rgba(3, 7, 15, 0.62) 16px,
    rgba(3, 7, 15, 0.62) 18px
  );
  pointer-events: none;
}
.glow-hud-sovereign-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, var(--sov-accent, #ff3ea5), #ffd25a);
  box-shadow: 0 0 12px var(--sov-accent, #ff3ea5);
  transition: width 0.12s linear;
}
.glow-hud-sovereign-val {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #e8f8ff;
  min-width: 62px;
  text-align: right;
  flex-shrink: 0;
}
.glow-hud-sovereign-hint {
  font-size: 8.5px;
  letter-spacing: 0.1em;
  color: rgba(206, 232, 248, 0.8);
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;

function ensureStylesInjected(): void {
  if (typeof document === 'undefined') return;
  if (!document.getElementById(GLOW_DESIGN_SYSTEM_STYLE_ID)) {
    const dsStyle = document.createElement('style');
    dsStyle.id = GLOW_DESIGN_SYSTEM_STYLE_ID;
    dsStyle.textContent = GLOW_DESIGN_SYSTEM_CSS;
    document.head.appendChild(dsStyle);
  }
  if (!document.getElementById(STYLE_ELEMENT_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = HUD_CSS;
    document.head.appendChild(style);
  }
}

const FACTION_BIOME_LABEL: Readonly<Record<FactionId, string>> = Object.freeze({
  weavers: 'Origami Reach',
  architects: 'The Lattice',
  reclaimers: 'Overclock Forge',
  archivists: 'Alabaster Archive',
});

function formatTitleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function formatReadableFactionName(factionId: FactionId): string {
  return FACTION_DEFINITIONS[factionId].displayName.replace(/^The\s+/i, '');
}

function buildTitleFactionPitchInnerHtml(factionId: FactionId): string {
  const pitch = getFactionPitchCard(factionId);
  const def = FACTION_DEFINITIONS[factionId];
  const fleetNames = pitch.vehicles.map((v) => v.displayName).join(' \u00b7 ');

  return `
    <div class="glow-title-pitch-head">
      <span class="glow-title-pitch-id">
        <span class="glow-title-pitch-name">${pitch.glyph} ${def.displayName.toUpperCase()}</span>
        <span class="glow-title-pitch-doctrine">${pitch.doctrineTitle}</span>
      </span>
      <span class="glow-title-pitch-biome">${FACTION_BIOME_LABEL[factionId]}</span>
    </div>
    <p class="glow-title-pitch-summary" data-ref="titleFactionSummary"><strong>${pitch.pitchSummary}</strong> ${pitch.combatStyleBlurb}</p>
    <div class="glow-title-fleet-strip" data-ref="titleFactionFleet" title="${fleetNames}"><strong>FLEET</strong>${fleetNames}</div>
  `;
}

/**
 * Minimal diegetic holographic SVG HUD, 3D Target-Lock & Lead Pip Overlay,
 * Off-Screen Threat Chevrons, Biome Banner, F3 Engineering Telemetry,
 * Boot / Mode-Select screen, and Rogue Mode Game-Over summary.
 */
export class GlowHud {
  private readonly callbacks: GlowHudCallbacks;
  private readonly root: HTMLDivElement | null = null;

  private flashEl: HTMLDivElement | null = null;
  private damageFlashEl: HTMLDivElement | null = null;
  private lowHpVignetteEl: HTMLDivElement | null = null;
  private overdriveAuraEl: HTMLDivElement | null = null;
  private statusModeEl: HTMLSpanElement | null = null;
  private statusQuantaEl: HTMLSpanElement | null = null;
  private campaignCoresSepEl: HTMLSpanElement | null = null;
  private campaignCoresPillEl: HTMLSpanElement | null = null;
  private sovereignBossBarEl: HTMLDivElement | null = null;
  private sovereignNameEl: HTMLSpanElement | null = null;
  private sovereignPhaseEl: HTMLSpanElement | null = null;
  private sovereignHpFillEl: HTMLDivElement | null = null;
  private sovereignHpValEl: HTMLSpanElement | null = null;
  private sovereignHintEl: HTMLDivElement | null = null;
  private lastCampaignCoresSig = '';
  private lastSovereignBarSig = '';
  private reassemblyBoxEl: HTMLDivElement | null = null;
  private reassemblyTitleEl: HTMLDivElement | null = null;
  private reassemblyFillEl: HTMLDivElement | null = null;
  private reassemblySubEl: HTMLDivElement | null = null;
  private normalResumeBadgeEl: HTMLSpanElement | null = null;
  private normalDescEl: HTMLSpanElement | null = null;
  private rogueResumeBadgeEl: HTMLSpanElement | null = null;
  private rogueDescEl: HTMLSpanElement | null = null;
  private modeSavesCountEl: HTMLSpanElement | null = null;
  private autosavePulseEl: HTMLDivElement | null = null;

  private mpPillEl: HTMLDivElement | null = null;
  private mpCodeBtnEl: HTMLButtonElement | null = null;
  private mpRoleEl: HTMLSpanElement | null = null;
  private mpCountEl: HTMLSpanElement | null = null;
  private remoteLabelPool: Array<{
    root: HTMLDivElement;
    hostEl: HTMLSpanElement;
    nameEl: HTMLSpanElement;
    distEl: HTMLSpanElement;
  }> = [];

  private integrityBoxEl: HTMLDivElement | null = null;
  private integrityValEl: HTMLSpanElement | null = null;
  private integrityFillEl: HTMLDivElement | null = null;
  private sanctuaryPillEl: HTMLDivElement | null = null;
  private gridHeatPillEl: HTMLDivElement | null = null;
  private factionsPanelEl: HTMLDivElement | null = null;
  private factionRowsEl: HTMLDivElement | null = null;
  private alliedPerksStripEl: HTMLDivElement | null = null;
  private signalCardEl: HTMLDivElement | null = null;
  private signalFactionEl: HTMLSpanElement | null = null;
  private signalTitleEl: HTMLDivElement | null = null;
  private signalDistEl: HTMLSpanElement | null = null;
  private signalTimerEl: HTMLSpanElement | null = null;
  private syncPromptEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;

  private targetBracketEl: HTMLDivElement | null = null;
  private targetSvgEl: SVGSVGElement | null = null;
  private targetLabelEl: HTMLSpanElement | null = null;
  private targetHpFillEl: HTMLDivElement | null = null;
  private targetDistEl: HTMLDivElement | null = null;
  private leadPipEl: HTMLDivElement | null = null;
  private secondaryLocksEl: HTMLDivElement | null = null;
  private threatRingEl: HTMLDivElement | null = null;

  private biomeBannerEl: HTMLDivElement | null = null;
  private biomeTitleEl: HTMLDivElement | null = null;

  private speedArcEl: SVGPathElement | null = null;
  private energyArcEl: SVGPathElement | null = null;
  private energyHoldDotEl: SVGCircleElement | null = null;
  private speedValueEl: SVGTextElement | null = null;
  private autoRunPillEl: SVGGElement | null = null;
  private energyValueEl: SVGTextElement | null = null;
  private energyLabelEl: SVGTextElement | null = null;
  private crosshairEl: HTMLDivElement | null = null;
  private hitMarkerEl: HTMLDivElement | null = null;
  private damageArcEl: HTMLDivElement | null = null;

  private hintsEl: HTMLDivElement | null = null;
  private formSlotsEl: HTMLDivElement | null = null;
  private formWeaponEl: HTMLSpanElement | null = null;
  private vehicleAbilityBtnEl: HTMLButtonElement | null = null;
  private vehicleAbilityLabelEl: HTMLSpanElement | null = null;
  private vehicleAbilityStateEl: HTMLSpanElement | null = null;
  private lastVehicleAbilitySig = '';
  private telemetryEl: HTMLDivElement | null = null;
  private telemetryBodyEl: HTMLDivElement | null = null;

  private modeModalEl: HTMLDivElement | null = null;
  private titleCutVeilEl: HTMLDivElement | null = null;
  private titleFeedCaptionEl: HTMLSpanElement | null = null;
  private titleDifficultyGroupEl: HTMLDivElement | null = null;
  private titleAllegianceGroupEl: HTMLDivElement | null = null;
  private titleFactionPitchEl: HTMLDivElement | null = null;
  private titleDiplomacyPreviewEl: HTMLDivElement | null = null;
  private selectedAllegiance: FactionId = 'weavers';
  private previewedAllegiance: FactionId | null = null;
  private cachedNormalLatest: SaveSlotSummary | null = null;
  private cachedRogueSlot: SaveSlotSummary | null = null;
  private cachedSaveTotalCount = 0;
  private speedStreaksEl: HTMLDivElement | null = null;
  private normalBtnEl: HTMLButtonElement | null = null;
  private sandboxBtnEl: HTMLButtonElement | null = null;
  private rogueBtnEl: HTMLButtonElement | null = null;

  private gameOverModalEl: HTMLDivElement | null = null;
  private gameOverStatsEl: HTMLDivElement | null = null;

  private telemetryVisible = false;
  private hintsVisible = false;
  private hudPreset: HudDensityPreset = 'standard';
  private competitiveArena = false;
  private factionPeekRemainingSec = 0;
  private factionPeekHeld = false;
  private initializedFactionStandings = false;
  private initializedAlliedPerks = false;
  private lastFactionValuesSig = '';
  private lastBiomeId = '';
  private lastFactionSignature = '';
  private lastSanctuarySig = '';
  private lastGridHeatSig = '';
  private lastAlliedPerksSig = '';
  private lastThreatSignature = '';
  private lastSecondaryLockSignature = '';
  private lastFormStripSignature = '';
  private lastSyncPromptText = '';
  private lastSignalCardSignature = '';
  private lastMpPillSignature = '';
  private lastTitleFeedCaption = '';
  private lastTitleVeilOpacity = '';
  private lastSpeedStreakOpacity = '';
  private readonly highlightedFormSlots = new Map<PlayerFormId, number>();
  private lastFormActiveId: PlayerFormId = 'cycle';
  private lastFormSlots: readonly FormStripSlotHud[] = [];

  constructor(container?: HTMLElement | null, callbacks: GlowHudCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof document === 'undefined') {
      return;
    }

    ensureStylesInjected();
    const mountParent = container ?? document.getElementById('app') ?? document.body;

    this.root = document.createElement('div');
    this.root.className = 'glow-hud-root title-active hud-preset-standard';
    this.root.innerHTML = this.buildMarkup();
    mountParent.appendChild(this.root);

    this.bindElements();
    this.syncFactionsPanelVisibility();
  }

  private buildMarkup(): string {
    const cx = 210;
    const cy = 210;
    // Left arc sweeps upward from bottom-left (139°) to top-left (221°)
    const leftArc = buildArcPath(cx, cy, ARC_RADIUS, 139, 221, 1);
    // Right arc sweeps upward from bottom-right (41°) to top-right (-41°)
    const rightArc = buildArcPath(cx, cy, ARC_RADIUS, 41, -41, 0);
    // Top-centered curved crimson directional damage arc (rotates clockwise around crosshair)
    const dmgArc = buildArcPath(76, 76, 58, -118, -62, 1);
    const speedStreakLines = buildSpeedStreakLines();

    return /* html */ `
      <div class="glow-hud-flash" data-ref="flash"></div>
      <div class="glow-hud-damage-flash" data-ref="damageFlash"></div>
      <div class="glow-hud-low-hp-vignette" data-ref="lowHpVignette" aria-hidden="true"></div>
      <div class="glow-hud-overdrive-aura" data-ref="overdriveAura" aria-hidden="true"></div>
      <div class="glow-hud-speed-streaks" data-ref="speedStreaks" aria-hidden="true">
        <svg viewBox="0 0 1280 720" preserveAspectRatio="none" aria-hidden="true">${speedStreakLines}</svg>
      </div>

      <div class="glow-hud-status-wrap">
        <div class="glow-hud-status">
          <span class="mode-sandbox" data-ref="statusMode">SANDBOX</span>
          <span class="sep">|</span>
          <span class="glow-hud-status-quanta" data-ref="statusQuanta" title="Open Core Subroutines &amp; Overclocks (B)">&#9672; 0 Q</span>
          <span class="sep" data-ref="campaignCoresSep">|</span>
          <span class="glow-hud-cores-pill" data-ref="campaignCoresPill" title="Grid Convergence — Liberated Sovereign Cores">CORES 0/4</span>
        </div>
      </div>

      <div class="glow-hud-top-actions">
        <button type="button" class="gvec-icon-btn" data-ref="worldMapBtn" title="Tactical World Map (M)">MAP <span class="glow-kbd-hint">[M]</span></button>
        <button type="button" class="gvec-icon-btn" data-ref="upgradesBtn" title="Core Subroutines &amp; Overclocks (B)">MODS <span class="glow-kbd-hint">[B]</span></button>
        <button type="button" class="gvec-icon-btn" data-ref="multiplayerBtn" data-open-mp="true" title="Online Multiplayer &amp; Modes (P)">NET <span class="glow-kbd-hint">[P]</span></button>
        <button type="button" class="gvec-icon-btn" data-ref="settingsBtn" title="Menu, Settings, Hangar, Guide &amp; Saves (ESC)" aria-label="Menu and Settings">MENU <span class="glow-kbd-hint">[ESC]</span></button>
      </div>

      <div class="glow-hud-autosave-pulse" data-ref="autosavePulse" aria-live="polite">&#9672; AUTOSAVED</div>

      <div class="glow-hud-left-stack">
        <div class="glow-hud-sanctuary-pill" data-ref="sanctuaryPill" aria-live="polite"></div>
        <div class="glow-hud-heat-pill" data-ref="gridHeatPill" aria-live="polite"></div>

        <div class="glow-hud-mp-pill" data-ref="mpPill">
          <div class="glow-hud-mp-row">
            <button type="button" class="glow-hud-mp-code-btn" data-ref="mpCodeBtn" title="Copy Invite Link">&#9672; ------</button>
            <span class="glow-hud-mp-role" data-ref="mpRole">SYNCED</span>
          </div>
          <div class="glow-hud-mp-row">
            <span class="glow-hud-mp-count" data-ref="mpCount">1/8 PILOTS</span>
            <button type="button" class="glow-hud-mp-leave-btn" data-ref="mpLeaveBtn">LEAVE</button>
          </div>
        </div>

        <div class="glow-hud-factions hud-hidden" data-ref="factionsPanel">
          <div data-ref="factionRows"></div>
          <div class="glow-hud-allied-perks" data-ref="alliedPerksStrip"></div>
        </div>

        <div class="glow-hud-signal-card" data-ref="signalCard">
          <div class="glow-hud-signal-head">
            <span>ACTIVE SIGNAL</span>
            <span data-ref="signalFaction">WVR</span>
          </div>
          <div class="glow-hud-signal-title" data-ref="signalTitle">DATA COURIER</div>
          <div class="glow-hud-signal-meta">
            <span data-ref="signalDist">240M NE</span>
            <span class="glow-hud-signal-timer" data-ref="signalTimer"></span>
          </div>
          <button type="button" class="glow-hud-signal-btn" data-ref="signalsBtn"><span class="glow-kbd-hint">[J] </span>SIGNALS</button>
        </div>
      </div>

      <div class="glow-hud-biome" data-ref="biomeBanner">
        <div class="glow-hud-biome-title" data-ref="biomeTitle">NEON SECTOR</div>
        <div class="glow-hud-biome-line"></div>
      </div>

      <div class="glow-hud-sovereign-bar" data-ref="sovereignBossBar" role="status" aria-live="polite">
        <div class="glow-hud-sovereign-head">
          <span class="glow-hud-sovereign-name" data-ref="sovereignName">HALO RING SOVEREIGN</span>
          <span class="glow-hud-sovereign-phase" data-ref="sovereignPhase">SHIELDED &middot; 3/3 PYLONS</span>
        </div>
        <div class="glow-hud-sovereign-hp-row">
          <div class="glow-hud-sovereign-track">
            <div class="glow-hud-sovereign-fill" data-ref="sovereignHpFill" style="width:100%"></div>
          </div>
          <span class="glow-hud-sovereign-val" data-ref="sovereignHpVal">420 / 420</span>
        </div>
        <div class="glow-hud-sovereign-hint" data-ref="sovereignHint">AIRBORNE DELTA WING OR HIGH-GROUND PYLON STRIKE</div>
      </div>

      <div class="glow-hud-toast" data-ref="toast"></div>

      <div class="glow-hud-reassembly" data-ref="reassemblyBox">
        <div class="glow-hud-reassembly-title" data-ref="reassemblyTitle">RECOMPILING PROGRAM AT BASE &middot; 0%</div>
        <div class="glow-hud-reassembly-track">
          <div class="glow-hud-reassembly-fill" data-ref="reassemblyFill"></div>
        </div>
        <div class="glow-hud-reassembly-sub" data-ref="reassemblySub">CARRIED QUANTA PURGED &middot; UNLOCKS PRESERVED</div>
      </div>

      <div class="glow-target-layer">
        <div class="glow-remote-labels" data-ref="remoteLabels"></div>

        <div class="glow-target-bracket" data-ref="targetBracket">
          <div class="glow-target-meta">
            <span data-ref="targetLabel">TARGET</span>
            <div class="glow-target-hp-bar">
              <div class="glow-target-hp-fill" data-ref="targetHpFill" style="width:100%;background:#2cf6ff"></div>
            </div>
          </div>
          <svg viewBox="0 0 58 58" data-ref="targetSvg" aria-hidden="true">
            <polyline points="4,16 4,4 16,4" fill="none" stroke="currentColor" stroke-width="1.8" />
            <polyline points="42,4 54,4 54,16" fill="none" stroke="currentColor" stroke-width="1.8" />
            <polyline points="54,42 54,54 42,54" fill="none" stroke="currentColor" stroke-width="1.8" />
            <polyline points="16,54 4,54 4,42" fill="none" stroke="currentColor" stroke-width="1.8" />
            <polygon points="29,12 46,29 29,46 12,29" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="4 3" opacity="0.72" />
          </svg>
          <div class="glow-target-dist" data-ref="targetDist">0 M</div>
        </div>

        <div class="glow-lead-pip" data-ref="leadPip">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <polygon points="12,2 22,12 12,22 2,12" fill="none" stroke="#ffbe2e" stroke-width="1.6" />
            <circle cx="12" cy="12" r="2.2" fill="#fff3c4" />
          </svg>
        </div>

        <div class="glow-secondary-locks" data-ref="secondaryLocks"></div>
        <div class="glow-threat-ring" data-ref="threatRing"></div>
      </div>

      <div class="glow-hud-reticle-layer">
        <svg class="glow-hud-svg" viewBox="0 0 420 420" aria-hidden="true">
          <path class="glow-arc-track" d="${leftArc}" />
          <path class="glow-arc-speed" data-ref="speedArc" d="${leftArc}"
            stroke-dasharray="${ARC_LENGTH.toFixed(2)}" stroke-dashoffset="${ARC_LENGTH.toFixed(2)}" />
          <text class="glow-arc-value" data-ref="speedValue" x="46" y="212" text-anchor="end">0</text>
          <text class="glow-arc-label" x="46" y="227" text-anchor="end">M/S</text>
          <g class="glow-arc-auto-pill" data-ref="autoRunPill">
            <rect class="glow-arc-auto-pill-bg" x="10" y="234" width="36" height="14" rx="3" />
            <text class="glow-arc-auto-pill-text" x="28" y="244" text-anchor="middle">AUTO</text>
          </g>

          <path class="glow-arc-track" d="${rightArc}" />
          <path class="glow-arc-energy" data-ref="energyArc" d="${rightArc}"
            stroke-dasharray="${ARC_LENGTH.toFixed(2)}" stroke-dashoffset="0" />
          <circle class="glow-arc-hold-dot" data-ref="energyHoldDot" cx="368" cy="224" r="2.1" />
          <text class="glow-arc-value" data-ref="energyValue" x="374" y="212" text-anchor="start">100</text>
          <text class="glow-arc-label" data-ref="energyLabel" x="374" y="227" text-anchor="start">ENERGY</text>
        </svg>

        <div class="glow-hud-dmg-arc" data-ref="damageArc" aria-hidden="true">
          <svg viewBox="0 0 152 152" aria-hidden="true">
            <path d="${dmgArc}" fill="none" stroke="#ff264e" stroke-width="3.2" stroke-linecap="round" />
            <polygon points="76,10 81,18 71,18" fill="#ff476c" />
          </svg>
        </div>

        <div class="glow-hud-crosshair" data-ref="crosshair">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <line x1="16" y1="3" x2="16" y2="10" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="16" y1="22" x2="16" y2="29" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="3" y1="16" x2="10" y2="16" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="22" y1="16" x2="29" y2="16" stroke="#2cf6ff" stroke-width="1.3" />
            <circle cx="16" cy="16" r="1.4" fill="#e9fdff" />
          </svg>
          <div class="glow-hud-hitmarker" data-ref="hitMarker" aria-hidden="true">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <line x1="5" y1="5" x2="12" y2="12" />
              <line x1="31" y1="5" x2="24" y2="12" />
              <line x1="5" y1="31" x2="12" y2="24" />
              <line x1="31" y1="31" x2="24" y2="24" />
            </svg>
          </div>
        </div>
      </div>

      <div class="glow-hud-sync-prompt" data-ref="syncPrompt"></div>

      <div class="glow-hud-hints hidden" data-ref="hints">
        R Auto-Run &middot; 1-4 Morph &middot; Q Ability &middot; V Overdrive &middot; G Repair &middot; Z/X/B Mods &middot; RMB Steer &middot; MMB/Alt Look &middot; E Sync &middot; K Saves &middot; M Map &middot; I Hangar &middot; H Guide &middot; F11 Respawn &middot; ESC
      </div>

      <div class="glow-hud-form-strip" data-ref="formStrip">
        <div class="glow-hud-form-slots" data-ref="formSlots"></div>
        <div class="glow-hud-form-meta">
          <span class="glow-hud-form-weapon" data-ref="formWeapon">ENERGY BOLT</span>
          <button type="button" class="glow-hud-ability-pill is-ready" data-ref="vehicleAbilityBtn" title="Trigger Signature Ability [Q]">
            <span class="glow-ability-key">[Q]</span>
            <span class="glow-ability-label" data-ref="vehicleAbilityLabel">PHASE DASH</span>
            <span class="glow-ability-state" data-ref="vehicleAbilityState">READY</span>
          </button>
        </div>
      </div>

      <div class="glow-hud-integrity is-full" data-ref="integrityBox" role="meter" aria-label="Player Integrity" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
        <span class="glow-hud-integrity-label">INTEGRITY</span>
        <div class="glow-hud-integrity-track">
          <div class="glow-hud-integrity-fill" data-ref="integrityFill" style="width:100%"></div>
        </div>
        <span class="glow-hud-integrity-val" data-ref="integrityVal">100 / 100</span>
      </div>

      <div class="glow-hud-telemetry" data-ref="telemetry">
        <div class="glow-hud-telemetry-head">
          <span>F3 TELEMETRY</span>
          <span>GLOW v${APP_VERSION}</span>
        </div>
        <div data-ref="telemetryBody"></div>
      </div>

      <div class="glow-hud-modal title-overlay" data-ref="modeModal">
        <div class="glow-title-cut-veil" data-ref="titleCutVeil" aria-hidden="true"></div>
        <div class="glow-hud-card mode-select">
          <div class="glow-hud-logo">GLOW</div>
          <div class="glow-hud-subtitle">
            <span>OPEN VECTOR GRID // 4 MORPH FORMS</span>
            <span class="gvec-badge gvec-badge-latest">v${APP_VERSION}</span>
          </div>
          <div class="glow-title-setup" data-ref="titleRunSetup">
            <div class="glow-title-setup-row">
              <span class="glow-title-setup-label">DIFFICULTY</span>
              <div class="glow-title-pill-group diff" data-ref="titleDifficultyGroup">
                ${DIFFICULTY_ORDER.map((id) => {
                  const p = DIFFICULTY_PRESETS[id];
                  const active = id === 'standard' ? ' active' : '';
                  return `<button type="button" class="glow-title-pill${active}" data-difficulty="${id}" style="--pill-accent:${p.accentColor}" title="${p.label}: ${p.summary}">${formatTitleCase(p.label)}</button>`;
                }).join('')}
              </div>
            </div>
            <div class="glow-title-setup-row">
              <span class="glow-title-setup-label">ALLEGIANCE</span>
              <div class="glow-title-pill-group fac" data-ref="titleAllegianceGroup">
                ${(['weavers', 'architects', 'reclaimers', 'archivists'] as const)
                  .map((fid) => {
                    const def = FACTION_DEFINITIONS[fid];
                    const ident = FACTION_IDENTITIES[fid];
                    const active = fid === 'weavers' ? ' active' : '';
                    return `<button type="button" class="glow-title-pill${active}" data-allegiance="${fid}" style="--pill-accent:${def.cssColor}" title="${ident.coalitionName} · ${def.displayName} — Friendly fire blocked">${ident.glyph} ${formatReadableFactionName(fid)}</button>`;
                  })
                  .join('')}
              </div>
            </div>
            <div class="glow-title-pitch-card" data-ref="titleFactionPitch" style="--fac-accent:${FACTION_IDENTITIES.weavers.primaryHex}">
              ${buildTitleFactionPitchInnerHtml('weavers')}
            </div>
            <div class="glow-title-diplomacy" data-ref="titleDiplomacyPreview">HARMONIC PACT · ALLY: ◎ ARCHIVISTS · ENEMIES: ▣ ARCHITECTS, ▲ RECLAIMERS</div>
          </div>
          <div class="glow-hud-actions mode-rail-stack">
            <button type="button" class="glow-hud-btn primary-cta" data-ref="normalBtn" data-mode="normal">
              <span class="glow-hud-btn-head">
                <span class="glow-hud-btn-title">&#9654; PLAY &middot; NORMAL</span>
                <span class="glow-hud-resume-badge normal-resume" data-ref="normalResumeBadge">CONTINUE RUN</span>
              </span>
              <span class="glow-hud-btn-desc" data-ref="normalDesc">Unlock all 4 forms &middot; harvest Quanta &middot; safe base respawn</span>
            </button>
            <button type="button" class="glow-hud-btn sandbox" data-ref="sandboxBtn" data-mode="sandbox">
              <span class="glow-hud-btn-head">
                <span class="glow-hud-btn-title">SANDBOX</span>
              </span>
              <span class="glow-hud-btn-desc">All 4 forms unlocked &middot; open exploration</span>
            </button>
            <button type="button" class="glow-hud-btn rogue" data-ref="rogueBtn" data-mode="rogue">
              <span class="glow-hud-btn-head">
                <span class="glow-hud-btn-title">ROGUE</span>
                <span class="glow-hud-resume-badge" data-ref="rogueResumeBadge">RESUME IRONMAN RUN</span>
              </span>
              <span class="glow-hud-btn-desc" data-ref="rogueDesc">Ironman &middot; single save &middot; permadeath at 0 HP</span>
            </button>
          </div>
          <div class="glow-hud-feature-cards">
            <button type="button" class="glow-hud-feature-card mp" data-ref="modeMultiplayerBtn" data-open-mp="true">
              <span class="glow-hud-feature-title">&#9672; MULTIPLAYER <span class="glow-kbd-hint">[P]</span></span>
              <span class="glow-hud-feature-sub">4 Match Modes: Grid War &middot; Citadel &middot; CTF &middot; Tournament</span>
            </button>
            <button type="button" class="glow-hud-feature-card manual" data-ref="modeFieldGuideBtn" data-open-manual="true">
              <span class="glow-hud-feature-title">&#9672; FIELD MANUAL <span class="glow-kbd-hint">[H]</span></span>
              <span class="glow-hud-feature-sub">Animated Controls, Materials &amp; Forms</span>
            </button>
          </div>
          <div class="glow-hud-title-util">
            <button type="button" class="gvec-btn gvec-btn-ghost" data-ref="modeSavesBtn" style="border-color:rgba(44,246,255,0.48);color:#cefaff;">&#9672; SAVES<span class="glow-hud-save-count" data-ref="modeSavesCount">0</span></button>
            <button type="button" class="gvec-btn gvec-btn-ghost" data-ref="modeHangarBtn" data-action="open-hangar" style="border-color:rgba(46,230,255,0.62);color:#aef9ff;" title="Inspect all 16 Faction Vehicles in 3D (I)">&#9672; 3D HANGAR</button>
            <button type="button" class="gvec-btn gvec-btn-ghost" data-ref="modeWhatsNewBtn">&#10022; WHAT&apos;S NEW</button>
            <button type="button" class="gvec-btn gvec-btn-ghost" data-ref="modeSettingsBtn">&#9881; SETTINGS</button>
          </div>
        </div>
        <div class="glow-title-feed-bar" data-ref="titleFeedBar">
          <span class="glow-title-feed-dot" aria-hidden="true"></span>
          <span class="glow-title-feed-caption" data-ref="titleFeedCaption">LIVE GRID FEED &middot; 01 // ORIGAMI REACH PEAKS</span>
          <button type="button" class="glow-title-feed-next" data-ref="titleNextVistaBtn" title="Cycle Title Screen Cinematic Vista">&#9656; NEXT VISTA</button>
        </div>
      </div>

      <div class="glow-hud-modal hidden" data-ref="gameOverModal">
        <div class="glow-hud-card gameover">
          <div class="glow-hud-logo" style="color:#ffd8ea;text-shadow:0 0 20px rgba(255,46,151,0.85);">DEREZZED</div>
          <div class="glow-hud-subtitle">ROGUE RUN TERMINATED</div>
          <div class="glow-hud-stats-grid" data-ref="gameOverStats"></div>
          <div class="glow-hud-actions">
            <button type="button" class="glow-hud-btn rogue" data-ref="rebootBtn">
              REBOOT RUN
              <span class="glow-hud-btn-desc">Restart Rogue Permadeath</span>
            </button>
            <button type="button" class="glow-hud-btn sandbox" data-ref="switchSandboxBtn">
              ENTER SANDBOX
              <span class="glow-hud-btn-desc">Continue with all 4 forms unlocked</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private bindElements(): void {
    if (!this.root) return;
    const q = <T extends Element>(ref: string): T | null =>
      this.root ? this.root.querySelector<T>(`[data-ref="${ref}"]`) : null;

    this.flashEl = q<HTMLDivElement>('flash');
    this.damageFlashEl = q<HTMLDivElement>('damageFlash');
    this.lowHpVignetteEl = q<HTMLDivElement>('lowHpVignette');
    this.overdriveAuraEl = q<HTMLDivElement>('overdriveAura');
    this.speedStreaksEl = q<HTMLDivElement>('speedStreaks');
    this.statusModeEl = q<HTMLSpanElement>('statusMode');
    this.statusQuantaEl = q<HTMLSpanElement>('statusQuanta');
    this.campaignCoresSepEl = q<HTMLSpanElement>('campaignCoresSep');
    this.campaignCoresPillEl = q<HTMLSpanElement>('campaignCoresPill');
    this.sovereignBossBarEl = q<HTMLDivElement>('sovereignBossBar');
    this.sovereignNameEl = q<HTMLSpanElement>('sovereignName');
    this.sovereignPhaseEl = q<HTMLSpanElement>('sovereignPhase');
    this.sovereignHpFillEl = q<HTMLDivElement>('sovereignHpFill');
    this.sovereignHpValEl = q<HTMLSpanElement>('sovereignHpVal');
    this.sovereignHintEl = q<HTMLDivElement>('sovereignHint');
    this.reassemblyBoxEl = q<HTMLDivElement>('reassemblyBox');
    this.reassemblyTitleEl = q<HTMLDivElement>('reassemblyTitle');
    this.reassemblyFillEl = q<HTMLDivElement>('reassemblyFill');
    this.reassemblySubEl = q<HTMLDivElement>('reassemblySub');
    this.mpPillEl = q<HTMLDivElement>('mpPill');
    this.mpCodeBtnEl = q<HTMLButtonElement>('mpCodeBtn');
    this.mpRoleEl = q<HTMLSpanElement>('mpRole');
    this.mpCountEl = q<HTMLSpanElement>('mpCount');
    this.integrityBoxEl = q<HTMLDivElement>('integrityBox');
    this.integrityValEl = q<HTMLSpanElement>('integrityVal');
    this.integrityFillEl = q<HTMLDivElement>('integrityFill');
    this.sanctuaryPillEl = q<HTMLDivElement>('sanctuaryPill');
    this.gridHeatPillEl = q<HTMLDivElement>('gridHeatPill');
    this.factionsPanelEl = q<HTMLDivElement>('factionsPanel');
    this.factionRowsEl = q<HTMLDivElement>('factionRows');
    this.alliedPerksStripEl = q<HTMLDivElement>('alliedPerksStrip');
    this.signalCardEl = q<HTMLDivElement>('signalCard');
    this.signalFactionEl = q<HTMLSpanElement>('signalFaction');
    this.signalTitleEl = q<HTMLDivElement>('signalTitle');
    this.signalDistEl = q<HTMLSpanElement>('signalDist');
    this.signalTimerEl = q<HTMLSpanElement>('signalTimer');
    this.syncPromptEl = q<HTMLDivElement>('syncPrompt');
    this.toastEl = q<HTMLDivElement>('toast');

    this.targetBracketEl = q<HTMLDivElement>('targetBracket');
    this.targetSvgEl = q<SVGSVGElement>('targetSvg');
    this.targetLabelEl = q<HTMLSpanElement>('targetLabel');
    this.targetHpFillEl = q<HTMLDivElement>('targetHpFill');
    this.targetDistEl = q<HTMLDivElement>('targetDist');
    this.leadPipEl = q<HTMLDivElement>('leadPip');
    this.secondaryLocksEl = q<HTMLDivElement>('secondaryLocks');
    this.threatRingEl = q<HTMLDivElement>('threatRing');

    const remoteLabelsContainer = q<HTMLDivElement>('remoteLabels');
    if (remoteLabelsContainer) {
      for (let i = 0; i < MAX_TOTAL_REMOTE_SLOTS; i++) {
        const badge = document.createElement('div');
        badge.className = 'glow-remote-label';
        const hostEl = document.createElement('span');
        hostEl.className = 'glow-remote-label-host hidden';
        hostEl.textContent = '[HOST]';
        const nameEl = document.createElement('span');
        nameEl.className = 'glow-remote-label-name';
        const distEl = document.createElement('span');
        distEl.className = 'glow-remote-label-dist';
        badge.append(hostEl, nameEl, distEl);
        remoteLabelsContainer.appendChild(badge);
        this.remoteLabelPool.push({ root: badge, hostEl, nameEl, distEl });
      }
    }

    this.biomeBannerEl = q<HTMLDivElement>('biomeBanner');
    this.biomeTitleEl = q<HTMLDivElement>('biomeTitle');

    this.speedArcEl = q<SVGPathElement>('speedArc');
    this.energyArcEl = q<SVGPathElement>('energyArc');
    this.energyHoldDotEl = q<SVGCircleElement>('energyHoldDot');
    this.speedValueEl = q<SVGTextElement>('speedValue');
    this.autoRunPillEl = q<SVGGElement>('autoRunPill');
    this.energyValueEl = q<SVGTextElement>('energyValue');
    this.energyLabelEl = q<SVGTextElement>('energyLabel');
    this.crosshairEl = q<HTMLDivElement>('crosshair');
    this.hitMarkerEl = q<HTMLDivElement>('hitMarker');
    this.damageArcEl = q<HTMLDivElement>('damageArc');

    this.hintsEl = q<HTMLDivElement>('hints');
    this.formSlotsEl = q<HTMLDivElement>('formSlots');
    this.formWeaponEl = q<HTMLSpanElement>('formWeapon');
    this.vehicleAbilityBtnEl = q<HTMLButtonElement>('vehicleAbilityBtn');
    this.vehicleAbilityLabelEl = q<HTMLSpanElement>('vehicleAbilityLabel');
    this.vehicleAbilityStateEl = q<HTMLSpanElement>('vehicleAbilityState');
    this.telemetryEl = q<HTMLDivElement>('telemetry');
    this.telemetryBodyEl = q<HTMLDivElement>('telemetryBody');

    this.modeModalEl = q<HTMLDivElement>('modeModal');
    this.titleCutVeilEl = q<HTMLDivElement>('titleCutVeil');
    this.titleFeedCaptionEl = q<HTMLSpanElement>('titleFeedCaption');
    this.titleDifficultyGroupEl = q<HTMLDivElement>('titleDifficultyGroup');
    this.titleAllegianceGroupEl = q<HTMLDivElement>('titleAllegianceGroup');
    this.titleFactionPitchEl = q<HTMLDivElement>('titleFactionPitch');
    this.titleDiplomacyPreviewEl = q<HTMLDivElement>('titleDiplomacyPreview');
    this.normalBtnEl = q<HTMLButtonElement>('normalBtn');
    this.normalResumeBadgeEl = q<HTMLSpanElement>('normalResumeBadge');
    this.normalDescEl = q<HTMLSpanElement>('normalDesc');
    this.sandboxBtnEl = q<HTMLButtonElement>('sandboxBtn');
    this.rogueBtnEl = q<HTMLButtonElement>('rogueBtn');
    this.rogueResumeBadgeEl = q<HTMLSpanElement>('rogueResumeBadge');
    this.rogueDescEl = q<HTMLSpanElement>('rogueDesc');
    this.modeSavesCountEl = q<HTMLSpanElement>('modeSavesCount');
    this.autosavePulseEl = q<HTMLDivElement>('autosavePulse');

    this.gameOverModalEl = q<HTMLDivElement>('gameOverModal');
    this.gameOverStatsEl = q<HTMLDivElement>('gameOverStats');

    this.modeModalEl?.addEventListener('pointerdown', () => {
      this.callbacks.onTitleInteract?.();
    });

    this.titleDifficultyGroupEl?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-difficulty]');
      const diffId = btn?.dataset['difficulty'] as DifficultyId | undefined;
      if (!diffId) return;
      e.stopPropagation();
      this.callbacks.onTitleInteract?.();
      this.callbacks.onSelectDifficulty?.(diffId);
    });

    this.titleAllegianceGroupEl?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-allegiance]');
      const facId = btn?.dataset['allegiance'] as FactionId | undefined;
      if (!facId) return;
      e.stopPropagation();
      this.selectedAllegiance = facId;
      this.renderTitleFactionPitch(facId);
      this.refreshTitleSaveBadges();
      this.callbacks.onTitleInteract?.();
      this.callbacks.onSelectAllegiance?.(facId);
    });

    const previewAllegianceFromEvent = (e: Event): void => {
      const pe = e as PointerEvent;
      if (pe.pointerType === 'touch') return;
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-allegiance]');
      const facId = btn?.dataset['allegiance'] as FactionId | undefined;
      if (!facId) return;
      this.renderTitleFactionPitch(facId);
    };
    this.titleAllegianceGroupEl?.addEventListener('pointerover', previewAllegianceFromEvent);
    this.titleAllegianceGroupEl?.addEventListener('focusin', previewAllegianceFromEvent);
    this.titleAllegianceGroupEl?.addEventListener('pointerleave', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      this.renderTitleFactionPitch(this.selectedAllegiance);
    });
    this.titleAllegianceGroupEl?.addEventListener('focusout', () => {
      this.renderTitleFactionPitch(this.selectedAllegiance);
    });

    q<HTMLButtonElement>('titleNextVistaBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTitleInteract?.();
      this.callbacks.onNextTitleVista?.();
    });

    this.syncPromptEl?.addEventListener('click', (e) => {
      if (!this.syncPromptEl?.classList.contains('visible')) return;
      e.stopPropagation();
      this.callbacks.onExecuteSync?.();
    });

    this.formSlotsEl?.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-form-id]');
      if (!target || target.disabled) return;
      e.stopPropagation();
      const formId = target.dataset['formId'] as PlayerFormId | undefined;
      if (formId) {
        this.callbacks.onSelectForm?.(formId);
      }
    });

    this.vehicleAbilityBtnEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTriggerVehicleAbility?.();
    });

    this.normalBtnEl?.addEventListener('click', () => {
      this.hideModeSelect();
      this.callbacks.onSelectMode?.('normal');
    });
    this.sandboxBtnEl?.addEventListener('click', () => {
      this.hideModeSelect();
      this.callbacks.onSelectMode?.('sandbox');
    });
    this.rogueBtnEl?.addEventListener('click', () => {
      this.hideModeSelect();
      this.callbacks.onSelectMode?.('rogue');
    });
    q<HTMLButtonElement>('upgradesBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenUpgrades?.();
    });
    this.statusQuantaEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenUpgrades?.();
    });
    q<HTMLButtonElement>('multiplayerBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenMultiplayer?.();
    });
    q<HTMLButtonElement>('modeMultiplayerBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenMultiplayer?.();
    });
    this.mpCodeBtnEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCopyRoomInvite?.();
    });
    q<HTMLButtonElement>('mpLeaveBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onLeaveMultiplayerRoom?.();
    });
    q<HTMLButtonElement>('worldMapBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenWorldMap?.();
    });
    q<HTMLButtonElement>('modeFieldGuideBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenFieldGuide?.();
    });
    q<HTMLButtonElement>('signalsBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenSignals?.();
    });
    this.titleFactionPitchEl?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-action="open-hangar"]');
      if (!btn) return;
      e.stopPropagation();
      this.callbacks.onTitleInteract?.();
      const facId = (btn.dataset['hangarFaction'] as FactionId | undefined) ?? this.selectedAllegiance;
      this.callbacks.onOpenHangar?.(facId);
    });

    q<HTMLButtonElement>('modeHangarBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTitleInteract?.();
      this.callbacks.onOpenHangar?.(this.selectedAllegiance);
    });
    q<HTMLButtonElement>('modeSavesBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenSaves?.();
    });
    q<HTMLButtonElement>('settingsBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenSettings?.();
    });
    q<HTMLButtonElement>('modeSettingsBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenSettings?.();
    });
    q<HTMLButtonElement>('modeWhatsNewBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenChangelog?.();
    });

    q<HTMLButtonElement>('rebootBtn')?.addEventListener('click', () => {
      this.hideGameOver();
      this.callbacks.onRebootRogue?.();
    });
    q<HTMLButtonElement>('switchSandboxBtn')?.addEventListener('click', () => {
      this.hideGameOver();
      this.callbacks.onSwitchToSandbox?.();
    });
  }

  get isTelemetryVisible(): boolean {
    return this.telemetryVisible;
  }

  setBootStatus(ready: boolean, _message: string): void {
    if (this.normalBtnEl) this.normalBtnEl.disabled = !ready;
    if (this.sandboxBtnEl) this.sandboxBtnEl.disabled = !ready;
    if (this.rogueBtnEl) this.rogueBtnEl.disabled = !ready;
  }

  private touchActive = false;

  /** Syncs tablet/touch active state onto the HUD root so keyboard keycaps hide cleanly. */
  setTouchActive(active: boolean): void {
    this.touchActive = Boolean(active);
    this.root?.classList.toggle('glow-touch-active', this.touchActive);
    this.lastSyncPromptText = '';
  }

  setRogueResumeAvailable(available: boolean): void {
    this.rogueBtnEl?.classList.toggle('has-resume', available);
    if (this.rogueResumeBadgeEl && !available) {
      this.rogueResumeBadgeEl.textContent = 'RESUME IRONMAN RUN';
    }
    if (this.rogueDescEl) {
      this.rogueDescEl.textContent = available
        ? 'Resume Ironman run · save consumed on load'
        : 'High-stakes Ironman · single save · permadeath at 0 HP';
    }
  }

  /** Updates Title Screen Normal/Rogue resume badges and the SAVES counter pill. */
  setSaveSlotsSummary(
    normalLatest: SaveSlotSummary | null,
    rogueSlot: SaveSlotSummary | null,
    totalCount: number,
  ): void {
    this.cachedNormalLatest = normalLatest;
    this.cachedRogueSlot = rogueSlot;
    this.cachedSaveTotalCount = Math.max(0, Math.floor(totalCount));
    this.refreshTitleSaveBadges();
  }

  private refreshTitleSaveBadges(): void {
    const normalLatest = this.cachedNormalLatest;
    const rogueSlot = this.cachedRogueSlot;
    const selFaction = this.selectedAllegiance;
    const selDef = FACTION_DEFINITIONS[selFaction];
    const selIdent = FACTION_IDENTITIES[selFaction];
    const selStarter = getFactionVehicle(selFaction, 'cycle');

    const normalMatches = doesSaveMatchAllegiance(normalLatest, selFaction);
    const normalDifferentFaction = normalLatest !== null && !normalMatches;
    this.normalBtnEl?.classList.toggle('has-resume', normalMatches);
    this.normalBtnEl?.classList.toggle('new-faction-run', normalDifferentFaction);
    if (this.normalResumeBadgeEl) {
      if (normalMatches && normalLatest) {
        this.normalResumeBadgeEl.textContent = `CONTINUE ${selIdent.glyph} ${selDef.shortCode}: ${normalLatest.name}`;
      } else if (normalDifferentFaction) {
        this.normalResumeBadgeEl.textContent = `NEW RUN · ${selIdent.glyph} ${selDef.shortCode}`;
      } else {
        this.normalResumeBadgeEl.textContent = 'CONTINUE RUN';
      }
    }
    if (this.normalDescEl) {
      if (normalMatches && normalLatest) {
        this.normalDescEl.textContent = `Resume ${normalLatest.kind === 'autosave' ? 'autosave' : 'save'} · ${normalLatest.unlockedCount}/4 forms · ${Math.floor(normalLatest.quanta)} Q`;
      } else if (normalDifferentFaction && normalLatest) {
        const savedDef = FACTION_DEFINITIONS[sanitizeFactionId(normalLatest.allegianceFaction)];
        this.normalDescEl.textContent = `New ${selDef.displayName} run (${selStarter.displayName}) · ${savedDef.shortCode} save kept in SAVES`;
      } else {
        this.normalDescEl.textContent = 'Unlock all 4 forms · harvest Quanta · safe base respawn';
      }
    }

    const rogueMatches = doesSaveMatchAllegiance(rogueSlot, selFaction);
    const rogueDifferentFaction = rogueSlot !== null && !rogueMatches;
    this.rogueBtnEl?.classList.toggle('has-resume', rogueMatches);
    this.rogueBtnEl?.classList.toggle('new-faction-run', rogueDifferentFaction);
    if (this.rogueResumeBadgeEl) {
      if (rogueMatches && rogueSlot) {
        this.rogueResumeBadgeEl.textContent = `RESUME ${selIdent.glyph} ${selDef.shortCode}: ${rogueSlot.name} [${rogueSlot.kind === 'manual' ? 'MANUAL' : 'AUTO'}]`;
      } else if (rogueDifferentFaction) {
        this.rogueResumeBadgeEl.textContent = `NEW IRONMAN · ${selIdent.glyph} ${selDef.shortCode}`;
      } else {
        this.rogueResumeBadgeEl.textContent = 'RESUME IRONMAN RUN';
      }
    }
    if (this.rogueDescEl) {
      if (rogueMatches && rogueSlot) {
        this.rogueDescEl.textContent = 'Single Ironman save · consumed on load · permadeath at 0 HP';
      } else if (rogueDifferentFaction && rogueSlot) {
        const savedDef = FACTION_DEFINITIONS[sanitizeFactionId(rogueSlot.allegianceFaction)];
        this.rogueDescEl.textContent = `Fresh ${selDef.displayName} Ironman (${selStarter.displayName}) · replaces ${savedDef.shortCode} save`;
      } else {
        this.rogueDescEl.textContent = 'High-stakes Ironman · single save · permadeath at 0 HP';
      }
    }

    if (this.modeSavesCountEl) {
      this.modeSavesCountEl.textContent = String(this.cachedSaveTotalCount);
    }
  }

  /** Softly pulses the translucent top-right autosave indicator for ~2.0s. */
  flashAutosavePulse(label: string, tone: 'cyan' | 'amber' = 'cyan'): void {
    if (!this.autosavePulseEl) return;
    this.autosavePulseEl.textContent = `\u25c8 ${label.toUpperCase()}`;
    this.autosavePulseEl.classList.toggle('tone-amber', tone === 'amber');
    this.pulseClass('autosave', this.autosavePulseEl, 'visible', 2000);
  }

  showBootOverlay(hasSavedRogueRun?: boolean): void {
    if (typeof hasSavedRogueRun === 'boolean') {
      this.setRogueResumeAvailable(hasSavedRogueRun);
    }
    this.hideGameOver();
    this.showModeSelect();
  }

  showModeSelect(): void {
    this.root?.classList.add('title-active');
    this.modeModalEl?.classList.remove('hidden');
  }

  hideModeSelect(): void {
    this.root?.classList.remove('title-active');
    this.modeModalEl?.classList.add('hidden');
    if (this.titleCutVeilEl && this.lastTitleVeilOpacity !== '0') {
      this.titleCutVeilEl.style.opacity = '0';
      this.lastTitleVeilOpacity = '0';
    }
  }

  /** Updates the bottom-left Title Screen cinematic feed caption and non-flickering cut-transition veil. */
  setTitleCameraFeed(code: string, caption: string, cutFade: number): void {
    const nextCaption = `LIVE GRID FEED \u00b7 ${code} // ${caption}`;
    if (this.titleFeedCaptionEl && nextCaption !== this.lastTitleFeedCaption) {
      this.titleFeedCaptionEl.textContent = nextCaption;
      this.lastTitleFeedCaption = nextCaption;
    }
    const opacityStr = (clampScalar(cutFade, 0, 1) * 0.55).toFixed(3);
    if (this.titleCutVeilEl && opacityStr !== this.lastTitleVeilOpacity) {
      this.titleCutVeilEl.style.opacity = opacityStr;
      this.lastTitleVeilOpacity = opacityStr;
    }
  }

  showGameOver(summary: RunTelemetrySummary): void {
    if (this.gameOverStatsEl) {
      this.gameOverStatsEl.innerHTML = `
        <div><div class="label">Distance</div><div class="val">${Math.round(summary.distanceTravelled)} m</div></div>
        <div><div class="label">Top Speed</div><div class="val">${summary.topSpeed.toFixed(1)} m/s</div></div>
        <div><div class="label">Energy Bolts</div><div class="val">${summary.boltsFired}</div></div>
        <div><div class="label">Biomes Visited</div><div class="val">${Math.max(1, summary.biomesVisited.length)}</div></div>
        <div><div class="label">Run Time</div><div class="val">${formatDuration(summary.elapsedSeconds)}</div></div>
        <div><div class="label">Final Sector</div><div class="val">${formatBiomeTitle(summary.currentBiomeId)}</div></div>
      `;
    }
    this.gameOverModalEl?.classList.remove('hidden');
  }

  hideGameOver(): void {
    this.gameOverModalEl?.classList.add('hidden');
  }

  private readonly pulseTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private pulseClass(
    key: string,
    el: Element | null,
    className: string,
    durationMs: number,
  ): void {
    if (!el) return;
    el.classList.add(className);
    const existing = this.pulseTimers.get(key);
    if (existing) clearTimeout(existing);
    this.pulseTimers.set(
      key,
      setTimeout(() => {
        el.classList.remove(className);
        this.pulseTimers.delete(key);
      }, durationMs),
    );
  }

  setAutoRun(active: boolean): void {
    if (this.autoRunPillEl) {
      this.autoRunPillEl.classList.toggle('active', active);
    }
  }

  triggerRespawnFlash(): void {
    this.pulseClass('flash', this.flashEl, 'active', 140);
  }

  triggerDamageFlash(directionRad?: number | null): void {
    this.pulseClass('damage', this.damageFlashEl, 'active', 180);
    this.pulseClass('integrityDamage', this.integrityBoxEl, 'damage-hit', 220);
    if (this.damageArcEl && typeof directionRad === 'number' && Number.isFinite(directionRad)) {
      const deg = (directionRad * 180) / Math.PI;
      this.damageArcEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      this.damageArcEl.dataset['angleDeg'] = deg.toFixed(1);
      this.damageArcEl.classList.remove('active');
      void this.damageArcEl.offsetWidth;
      this.pulseClass('damageArc', this.damageArcEl, 'active', 420);
    }
  }

  /**
   * Triggers incoming damage feedback with an optional directional crimson arc around the crosshair.
   * `directionRad`: relative angle from player forward (`0` = front, `+PI/2` = right, `PI` = rear).
   */
  notifyIncomingDamage(directionRad?: number | null): void {
    this.triggerDamageFlash(directionRad);
  }

  /** Backwards-compatible alias for `notifyIncomingDamage(directionRad)`. */
  notifyDamage(directionRad?: number | null): void {
    this.notifyIncomingDamage(directionRad);
  }

  /**
   * Flashes a crisp 4-tick vector X hit-marker centered on the crosshair (`normal`, `crit`, `kill`, `armor`).
   */
  notifyHitConfirmed(kind: HitConfirmKind = 'normal'): void {
    if (!this.hitMarkerEl) return;
    const durationMs = kind === 'kill' ? 260 : kind === 'crit' ? 200 : 140;
    this.hitMarkerEl.classList.remove('active', 'hit-normal', 'hit-crit', 'hit-kill', 'hit-armor');
    this.hitMarkerEl.classList.add(`hit-${kind}`);
    this.hitMarkerEl.dataset['hitKind'] = kind;
    void this.hitMarkerEl.offsetWidth;
    this.pulseClass('hitMarker', this.hitMarkerEl, 'active', durationMs);
  }

  notifyWorldEvent(message: string, accentColor = '#2cf6ff'): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.style.borderLeftColor = accentColor;
    this.pulseClass('toast', this.toastEl, 'visible', 3200);
  }

  clearWorldToast(): void {
    if (!this.toastEl) return;
    this.toastEl.classList.remove('visible');
  }

  notifyBiome(biomeName: string): void {
    if (!this.biomeTitleEl) return;
    const formatted = formatBiomeTitle(biomeName);
    this.notifyGridZone(formatted, '#2ee6ff');
  }

  /** Updates the top-center diegetic territory/border banner with dynamic faction/neutral accent and transition highlight. */
  notifyGridZone(label: string, accentColor = '#2ee6ff'): void {
    if (!this.biomeTitleEl) return;
    const sig = `${label}|${accentColor}`;
    if (sig === this.lastBiomeId) return;
    this.lastBiomeId = sig;
    this.biomeTitleEl.textContent = label;
    if (this.biomeBannerEl?.style && typeof this.biomeBannerEl.style.setProperty === 'function') {
      this.biomeBannerEl.style.setProperty('--biome-accent', accentColor);
    }
    this.pulseClass('biome', this.biomeBannerEl, 'highlight', 2600);
  }

  notifyBoltFired(): void {
    this.pulseClass('fire', this.crosshairEl, 'fired', 95);
  }

  setTelemetryVisible(visible: boolean): void {
    this.telemetryVisible = visible;
    this.telemetryEl?.classList.toggle('visible', visible);
  }

  toggleTelemetry(): boolean {
    this.setTelemetryVisible(!this.telemetryVisible);
    return this.telemetryVisible;
  }

  setHintsVisible(visible: boolean): void {
    this.hintsVisible = visible;
    this.hintsEl?.classList.toggle('hidden', !visible);
  }

  toggleHints(): boolean {
    this.setHintsVisible(!this.hintsVisible);
    return this.hintsVisible;
  }

  getHudPreset(): HudDensityPreset {
    return this.hudPreset;
  }

  setHudPreset(preset: HudDensityPreset): void {
    if (this.hudPreset === preset) {
      this.syncFactionsPanelVisibility();
      return;
    }
    this.hudPreset = preset;
    if (this.root) {
      this.root.classList.toggle('hud-preset-minimal', preset === 'minimal');
      this.root.classList.toggle('hud-preset-standard', preset === 'standard');
      this.root.classList.toggle('hud-preset-tactical', preset === 'tactical');
    }
    this.syncFactionsPanelVisibility();
  }

  setCompetitiveArena(active: boolean): void {
    const next = Boolean(active);
    if (this.competitiveArena === next) return;
    this.competitiveArena = next;
    this.root?.classList.toggle('competitive-arena', next);
    this.syncFactionsPanelVisibility();
  }

  /** Peeks the Faction Standing panel for `durationSec` (default 4.5s) in Standard HUD density. */
  peekFactions(durationSec = 4.5): void {
    if (this.competitiveArena || this.hudPreset === 'minimal') return;
    const clamped = clampScalar(durationSec, 0.25, 20);
    this.factionPeekRemainingSec = Math.max(this.factionPeekRemainingSec, clamped);
    this.syncFactionsPanelVisibility();
  }

  setFactionPeekHeld(held: boolean): void {
    const next = Boolean(held);
    if (this.factionPeekHeld === next) return;
    this.factionPeekHeld = next;
    this.syncFactionsPanelVisibility();
  }

  resetFactionPeekState(): void {
    this.factionPeekRemainingSec = 0;
    this.factionPeekHeld = false;
    this.initializedFactionStandings = false;
    this.initializedAlliedPerks = false;
    this.lastFactionValuesSig = '';
    this.syncFactionsPanelVisibility();
  }

  isFactionsPanelVisible(): boolean {
    if (this.competitiveArena) return false;
    if (this.hudPreset === 'tactical') return true;
    if (this.hudPreset === 'minimal') return false;
    return this.factionPeekHeld || this.factionPeekRemainingSec > 0;
  }

  private syncFactionsPanelVisibility(): void {
    if (!this.factionsPanelEl) return;
    const visible = this.isFactionsPanelVisible();
    const wasHidden = this.factionsPanelEl.classList.contains('hud-hidden');
    this.factionsPanelEl.classList.toggle('hud-hidden', !visible);
    if (visible && wasHidden && this.hudPreset === 'standard') {
      this.factionsPanelEl.classList.add('peek-active');
    } else if (!visible || this.hudPreset === 'tactical') {
      this.factionsPanelEl.classList.remove('peek-active');
    }
  }

  /** Syncs the Title Screen Run Setup Strip pills, Faction Pitch Card & 2v2 diplomacy preview with SettingsStore. */
  setTitleRunSetup(difficulty: DifficultyId, allegianceFaction: FactionId): void {
    this.selectedAllegiance = allegianceFaction;
    const groups: readonly [HTMLElement | null, string, string][] = [
      [this.titleDifficultyGroupEl, 'difficulty', difficulty],
      [this.titleAllegianceGroupEl, 'allegiance', allegianceFaction],
    ];
    for (const [container, dataKey, activeVal] of groups) {
      if (!container) continue;
      for (const child of Array.from(container.children)) {
        if (child instanceof HTMLElement) {
          child.classList.toggle('active', child.dataset[dataKey] === activeVal);
        }
      }
    }
    this.renderTitleFactionPitch(allegianceFaction);
    this.refreshTitleSaveBadges();
  }

  private renderTitleFactionPitch(allegianceFaction: FactionId): void {
    const home = FACTION_IDENTITIES[allegianceFaction];
    if (this.titleFactionPitchEl && this.previewedAllegiance !== allegianceFaction) {
      this.previewedAllegiance = allegianceFaction;
      this.titleFactionPitchEl.style.setProperty('--fac-accent', home.primaryHex);
      this.titleFactionPitchEl.innerHTML = buildTitleFactionPitchInnerHtml(allegianceFaction);
    }
    if (this.titleDiplomacyPreviewEl) {
      const preview = formatDiplomacyPreview(allegianceFaction);
      const allyId = getCoalitionAlly(allegianceFaction);
      const ally = FACTION_IDENTITIES[allyId];
      const [enemyAId, enemyBId] = getCoalitionEnemies(allegianceFaction);
      const enemyA = FACTION_IDENTITIES[enemyAId];
      const enemyB = FACTION_IDENTITIES[enemyBId];
      const allyLabel = formatReadableFactionName(allyId).toUpperCase();
      const enemyALabel = formatReadableFactionName(enemyAId).toUpperCase();
      const enemyBLabel = formatReadableFactionName(enemyBId).toUpperCase();
      this.titleDiplomacyPreviewEl.textContent = `${preview.coalitionLabel} · ALLY: ${ally.glyph} ${allyLabel} · ENEMIES: ${enemyA.glyph} ${enemyALabel}, ${enemyB.glyph} ${enemyBLabel}`;
      this.titleDiplomacyPreviewEl.title = `${preview.homeLine} | ${preview.allyLine} | ${preview.enemyLine}`;
      this.titleDiplomacyPreviewEl.style.color = home.primaryHex;
    }
  }

  private renderFactions(
    standings: readonly FactionStandingEntry[],
    allegianceFaction?: FactionId,
  ): void {
    const valuesSig = standings.map((s) => `${s.factionId}:${s.standing}:${s.stance}`).join('|');
    if (this.initializedFactionStandings) {
      if (valuesSig !== this.lastFactionValuesSig) {
        this.lastFactionValuesSig = valuesSig;
        this.peekFactions(4.5);
      }
    } else {
      this.initializedFactionStandings = true;
      this.lastFactionValuesSig = valuesSig;
    }

    if (!this.factionRowsEl) return;
    const sig = `${allegianceFaction ?? ''}|${standings.map((s) => `${s.shortCode}:${s.standing}:${s.stance}`).join('|')}`;
    if (sig === this.lastFactionSignature) return;
    this.lastFactionSignature = sig;

    this.factionRowsEl.innerHTML = standings
      .map((entry) => {
        const isAllegiance = allegianceFaction !== undefined && entry.factionId === allegianceFaction;
        const mag = clampScalar(Math.abs(entry.standing), 0, 100) * 0.5;
        const leftPct = entry.standing >= 0 ? 50 : 50 - mag;
        const barColor = entry.standing < 0 ? '#ff3a5e' : entry.cssColor;
        const tag =
          entry.stance === 'hostile'
            ? 'HOS'
            : entry.stance === 'allied'
              ? 'ALL'
              : entry.standing > 0
                ? `+${entry.standing}`
                : String(entry.standing);
        const codePrefix = isAllegiance
          ? '<span class="glow-hud-faction-star" aria-label="Pledged Allegiance">&#9733;</span>'
          : '';
        return `
          <div class="glow-hud-faction-row${isAllegiance ? ' is-allegiance' : ''}"${isAllegiance ? ` style="--fac-accent:${entry.cssColor}"` : ''}>
            <span class="glow-hud-faction-code" style="color:${entry.cssColor}">${codePrefix}${entry.shortCode}</span>
            <div class="glow-hud-faction-bar">
              <div class="glow-hud-faction-mid"></div>
              <div class="glow-hud-faction-fill" style="left:${leftPct.toFixed(1)}%;width:${mag.toFixed(1)}%;background:${barColor}"></div>
            </div>
            <span class="glow-hud-faction-val ${entry.stance}">${tag}</span>
          </div>
        `;
      })
      .join('');
  }

  private renderTargeting(t: TargetingHudSnapshot): void {
    const locked = t.locked;
    if (this.targetBracketEl) {
      if (locked && locked.onScreen) {
        this.targetBracketEl.classList.add('visible');
        this.targetBracketEl.classList.toggle('hard', locked.hardLocked || locked.hostile);
        this.targetBracketEl.style.left = `${(locked.screenX * 100).toFixed(2)}%`;
        this.targetBracketEl.style.top = `${(locked.screenY * 100).toFixed(2)}%`;
        const col = locked.hostile ? '#ff3a5c' : locked.hardLocked ? '#ffbe2e' : locked.accentColor;
        if (this.targetSvgEl) this.targetSvgEl.style.color = col;
        if (this.targetLabelEl) {
          this.targetLabelEl.textContent = `${locked.hardLocked ? '[LOCK] ' : ''}${locked.label}`;
          this.targetLabelEl.style.color = col;
        }
        if (this.targetHpFillEl) {
          this.targetHpFillEl.style.width = `${computeTargetHpBarPercent(locked.hpRatio)}%`;
          this.targetHpFillEl.style.background = col;
        }
        if (this.targetDistEl) {
          this.targetDistEl.textContent = `${Math.round(locked.distance)} M`;
        }
      } else {
        this.targetBracketEl.classList.remove('visible');
      }
    }

    if (this.leadPipEl) {
      if (locked && locked.leadVisible) {
        this.leadPipEl.classList.add('visible');
        this.leadPipEl.style.left = `${(locked.leadX * 100).toFixed(2)}%`;
        this.leadPipEl.style.top = `${(locked.leadY * 100).toFixed(2)}%`;
      } else {
        this.leadPipEl.classList.remove('visible');
      }
    }

    if (this.secondaryLocksEl) {
      const locks = t.secondaryLocks ?? [];
      const sig = locks
        .map((m) => `${m.id}:${Math.round(m.screenX * 200)}:${Math.round(m.screenY * 200)}`)
        .join('|');
      if (sig !== this.lastSecondaryLockSignature) {
        this.lastSecondaryLockSignature = sig;
        this.secondaryLocksEl.innerHTML = locks
          .map((m) => {
            const col = m.hostile ? '#ff3a5c' : '#ffbe2e';
            return `
              <div class="glow-secondary-lock" style="left:${(m.screenX * 100).toFixed(2)}%;top:${(m.screenY * 100).toFixed(2)}%">
                <svg viewBox="0 0 34 34" aria-hidden="true">
                  <polygon points="17,3 31,17 17,31 3,17" fill="none" stroke="${col}" stroke-width="1.7" />
                  <circle cx="17" cy="17" r="2.2" fill="#ffffff" />
                </svg>
              </div>
            `;
          })
          .join('');
      }
    }

    if (this.threatRingEl) {
      const sig = t.offscreenThreats
        .map((c) => `${c.id}:${(c.angleRad * 20).toFixed(0)}`)
        .join('|');
      if (sig !== this.lastThreatSignature) {
        this.lastThreatSignature = sig;
        this.threatRingEl.innerHTML = t.offscreenThreats
          .map((c) => {
            const radiusPx = 236;
            const ox = Math.cos(c.angleRad) * radiusPx;
            const oy = Math.sin(c.angleRad) * radiusPx;
            const deg = (c.angleRad * 180) / Math.PI + 90;
            return `
              <div class="glow-threat-chevron" style="transform:translate(${ox.toFixed(1)}px,${oy.toFixed(1)}px) rotate(${deg.toFixed(1)}deg)">
                <svg viewBox="0 0 18 18" aria-hidden="true">
                  <polygon points="9,1 16,15 9,11 2,15" fill="${c.accentColor}" stroke="#ffffff" stroke-width="0.8" />
                </svg>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  /**
   * Pulses a glowing cyan/gold expanding spotlight ring + "NEW" micro-badge on a Form Strip slot
   * whenever a Morph Form unlocks, visually linking the celebration banner straight to `[2]`/`[3]`/`[4]`.
   * Driven deterministically by simulation frame `dt` so it never expires prematurely on slow frames.
   */
  highlightFormSlot(formId: PlayerFormId, durationSec = 6.0): void {
    this.highlightedFormSlots.set(formId, clampScalar(durationSec, 0.2, 30));
    this.lastFormStripSignature = '';
    if (this.lastFormSlots.length > 0) {
      this.renderFormStrip(this.lastFormActiveId, this.lastFormSlots);
    }
  }

  tickFormHighlights(dt: number): void {
    if (this.highlightedFormSlots.size === 0) return;
    const safeDt = Number.isFinite(dt) ? clampScalar(dt, 0, 0.1) : 0;
    if (safeDt <= 0) return;
    let changed = false;
    for (const [formId, rem] of this.highlightedFormSlots.entries()) {
      const next = rem - safeDt;
      if (next <= 0) {
        this.highlightedFormSlots.delete(formId);
        changed = true;
      } else {
        this.highlightedFormSlots.set(formId, next);
      }
    }
    if (changed) {
      this.lastFormStripSignature = '';
      if (this.lastFormSlots.length > 0) {
        this.renderFormStrip(this.lastFormActiveId, this.lastFormSlots);
      }
    }
  }

  clearFormSlotHighlights(): void {
    if (this.highlightedFormSlots.size === 0) return;
    this.highlightedFormSlots.clear();
    this.lastFormStripSignature = '';
    if (this.lastFormSlots.length > 0) {
      this.renderFormStrip(this.lastFormActiveId, this.lastFormSlots);
    }
  }

  getHighlightedFormSlots(): PlayerFormId[] {
    return Array.from(this.highlightedFormSlots.keys());
  }

  private renderFormStrip(
    activeFormId: PlayerFormId,
    slots: readonly FormStripSlotHud[],
  ): void {
    this.lastFormActiveId = activeFormId;
    this.lastFormSlots = slots;
    if (!this.formSlotsEl) return;
    const sig = `${activeFormId}|${slots.map((s) => `${s.id}:${s.shortLabel}:${s.displayName ?? ''}:${s.weaponLabel}:${s.accentColor}:${s.unlocked ? 1 : 0}:${this.highlightedFormSlots.has(s.id) ? 1 : 0}`).join(',')}`;
    if (sig === this.lastFormStripSignature) return;
    this.lastFormStripSignature = sig;

    this.formSlotsEl.innerHTML = slots
      .map((s) => {
        const isActive = s.id === activeFormId;
        const isSpotlight = this.highlightedFormSlots.has(s.id);
        const cls = `glow-form-slot${isActive ? ' active' : ''}${s.unlocked ? '' : ' locked'}`;
        const lockSvg = s.unlocked
          ? ''
          : '<svg class="glow-form-lock-icon" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><rect x="2.2" y="5.4" width="7.6" height="5.2" rx="1"/><path d="M3.8 5.4V3.9a2.2 2.2 0 0 1 4.4 0v1.5"/></svg>';
        const spotMarkup = isSpotlight
          ? '<span class="glow-form-spot-ring" aria-hidden="true"></span><span class="glow-form-new-badge">NEW</span>'
          : '';
        const slotTitle = s.displayName ? `${s.displayName} · ${s.weaponLabel}` : s.weaponLabel;
        return `
          <div class="glow-form-slot-wrap${isSpotlight ? ' spotlight' : ''}" style="--slot-accent:${s.accentColor}">
            ${spotMarkup}
            <button type="button" class="${cls}" data-form-id="${s.id}" style="--slot-accent:${s.accentColor}" title="${slotTitle}">
              <span class="glow-form-slot-key">[${s.slot}]</span>
              ${lockSvg}<span>${s.shortLabel}</span>
            </button>
          </div>
        `;
      })
      .join('');

    const activeSlot = slots.find((s) => s.id === activeFormId) ?? slots[0];
    if (activeSlot && this.formWeaponEl) {
      this.formWeaponEl.textContent = activeSlot.weaponLabel;
      this.formWeaponEl.title = activeSlot.displayName
        ? `${activeSlot.displayName} · ${activeSlot.weaponLabel}`
        : activeSlot.weaponLabel;
      this.formWeaponEl.style.color = activeSlot.accentColor;
    }
  }

  /** Refreshes arcs, status pill, faction strip, integrity bar, form strip, targeting overlay, reticle, biome banner, and F3 telemetry. */
  update(state: HudUpdateState): void {
    const safeDt = state.dt !== undefined && Number.isFinite(state.dt) ? clampScalar(state.dt, 0, 0.25) : 0;
    if (safeDt > 0) {
      this.tickFormHighlights(safeDt);
      if (this.factionPeekRemainingSec > 0) {
        this.factionPeekRemainingSec = Math.max(0, this.factionPeekRemainingSec - safeDt);
        if (this.factionPeekRemainingSec === 0) {
          this.syncFactionsPanelVisibility();
        }
      }
    }
    if (state.hudPreset !== undefined) {
      this.setHudPreset(state.hudPreset);
    }
    if (state.competitiveArena !== undefined) {
      this.setCompetitiveArena(state.competitiveArena);
    }
    if (state.peekFactionsHeld !== undefined) {
      this.setFactionPeekHeld(state.peekFactionsHeld);
    }
    if (state.factionStandings) {
      this.renderFactions(state.factionStandings, state.allegianceFaction);
    }
    if (state.alliedPerkLabels !== undefined) {
      const labels = state.alliedPerkLabels;
      const perksSig = labels.join('|');
      if (this.initializedAlliedPerks && perksSig !== this.lastAlliedPerksSig && labels.length > 0) {
        this.peekFactions(4.5);
      }
      this.initializedAlliedPerks = true;
      if (this.alliedPerksStripEl && perksSig !== this.lastAlliedPerksSig) {
        this.lastAlliedPerksSig = perksSig;
        if (labels.length > 0) {
          const compact = labels.map((l) => l.replace(/:\s*/g, ' ')).join(' \u00b7 ');
          this.alliedPerksStripEl.textContent = `PERKS: ${compact}`;
          this.alliedPerksStripEl.title = `Active Allied Faction Perks: ${labels.join(' | ')}`;
          this.alliedPerksStripEl.classList.add('visible');
        } else {
          this.alliedPerksStripEl.textContent = '';
          this.alliedPerksStripEl.title = '';
          this.alliedPerksStripEl.classList.remove('visible');
        }
      } else if (!this.alliedPerksStripEl) {
        this.lastAlliedPerksSig = perksSig;
      }
    }
    this.syncFactionsPanelVisibility();

    if (!this.root) return;

    const speedRatio = clampScalar(state.speed / Math.max(1, state.maxSpeed), 0, 1);
    const energyRatio = clampScalar(state.energy / Math.max(1, state.maxEnergy), 0, 1);

    if (this.speedArcEl) {
      this.speedArcEl.style.strokeDashoffset = (ARC_LENGTH * (1 - speedRatio)).toFixed(2);
      this.speedArcEl.classList.toggle('boosting', state.boosting);
    }
    if (this.speedValueEl) {
      this.speedValueEl.textContent = String(Math.round(state.speed));
    }
    this.setAutoRun(Boolean(state.autoRun));
    if (this.speedStreaksEl) {
      const streakIntensity =
        state.speed > 65 ? clampScalar((state.speed - 65) / 30, 0, 1) : 0;
      const opacityStr = (streakIntensity * 0.58).toFixed(2);
      if (opacityStr !== this.lastSpeedStreakOpacity) {
        this.lastSpeedStreakOpacity = opacityStr;
        this.speedStreaksEl.style.opacity = opacityStr;
      }
      this.speedStreaksEl.classList.toggle('active', streakIntensity > 0.02);
      this.speedStreaksEl.classList.toggle('hyper', state.speed >= 95 || (state.boosting && streakIntensity > 0.35));
    }

    const isDepleted = state.energy <= 1;
    const isLowEnergy = !isDepleted && (state.energy < 12 || Boolean(state.energyDepleted));
    const isRegenPaused =
      !isDepleted &&
      !isLowEnergy &&
      (state.energyRegenPaused ??
        ((state.energyLockedOut || state.lockoutRemaining > 0) && state.energy < state.maxEnergy));

    if (this.energyArcEl) {
      this.energyArcEl.style.strokeDashoffset = (ARC_LENGTH * (1 - energyRatio)).toFixed(2);
      this.energyArcEl.classList.toggle('regen-paused', isRegenPaused);
      this.energyArcEl.classList.toggle('low-energy', isLowEnergy);
      this.energyArcEl.classList.toggle('depleted', isDepleted);
    }
    if (this.energyHoldDotEl) {
      this.energyHoldDotEl.classList.toggle('active', isRegenPaused);
    }
    if (this.energyValueEl) {
      this.energyValueEl.textContent = String(Math.round(state.energy));
      this.energyValueEl.classList.toggle('low-energy', isLowEnergy);
      this.energyValueEl.classList.toggle('depleted', isDepleted);
    }
    if (this.energyLabelEl) {
      this.energyLabelEl.textContent = isDepleted
        ? 'DEPLETED'
        : isLowEnergy
          ? 'LOW ENERGY'
          : 'ENERGY';
      this.energyLabelEl.classList.toggle('low-energy', isLowEnergy);
      this.energyLabelEl.classList.toggle('depleted', isDepleted);
    }

    if (this.crosshairEl) {
      const tx = (state.reticleNdcX * 50).toFixed(2);
      const ty = (-state.reticleNdcY * 50).toFixed(2);
      this.crosshairEl.style.transform = `translate(${tx}vw, ${ty}vh)`;
    }

    if (this.statusModeEl) {
      this.statusModeEl.textContent =
        state.mode === 'rogue' ? 'ROGUE' : state.mode === 'sandbox' ? 'SANDBOX' : 'NORMAL';
      this.statusModeEl.className = `mode-${state.mode}`;
    }
    if (this.statusQuantaEl) {
      const qVal = Math.max(0, Math.floor(state.quantaBalance ?? state.quantaCollected ?? 0));
      const standby = Boolean(state.reactorStandby);
      this.statusQuantaEl.textContent = standby ? `\u25c8 ${qVal} Q \u00b7 STBY` : `\u25c8 ${qVal} Q`;
      this.statusQuantaEl.classList.toggle('standby', standby);
    }

    if (this.campaignCoresPillEl) {
      const showCores = Boolean(state.sovereignCampaign) && !this.competitiveArena;
      this.campaignCoresPillEl.style.display = showCores ? '' : 'none';
      if (this.campaignCoresSepEl) {
        this.campaignCoresSepEl.style.display = showCores ? '' : 'none';
      }
      if (showCores && state.sovereignCampaign) {
        const lib = state.sovereignCampaign.liberatedCount;
        const tot = state.sovereignCampaign.totalCores;
        const sig = `${lib}/${tot}`;
        if (sig !== this.lastCampaignCoresSig) {
          this.lastCampaignCoresSig = sig;
          this.campaignCoresPillEl.textContent = `CORES ${lib}/${tot}`;
          this.campaignCoresPillEl.classList.toggle('all-liberated', state.sovereignCampaign.allLiberated);
        }
      }
    }

    if (this.overdriveAuraEl) {
      const isOverlayActive =
        this.root.classList.contains('title-active') ||
        Boolean(this.gameOverModalEl && !this.gameOverModalEl.classList.contains('hidden')) ||
        Boolean(state.reassembly?.active);
      this.overdriveAuraEl.classList.toggle('active', !isOverlayActive && Boolean(state.overdriveActive));
    }

    if (this.sovereignBossBarEl) {
      const raid = state.sovereignRaid ?? null;
      const showRaid = raid !== null && raid.phase !== 'liberated';
      this.root.classList.toggle('sovereign-bar-active', showRaid);
      if (showRaid && raid) {
        const hpInt = Math.max(0, Math.ceil(raid.hp));
        const maxHpInt = Math.max(1, Math.round(raid.maxHp));
        const sweepAlert = raid.sweepState === 'telegraph' || raid.sweepState === 'sweeping';
        const sig = `${raid.coreId}|${raid.phase}|${hpInt}|${maxHpInt}|${raid.activePylons}|${raid.sweepState}`;
        if (sig !== this.lastSovereignBarSig) {
          this.lastSovereignBarSig = sig;
          this.sovereignBossBarEl.style.setProperty('--sov-accent', raid.accentCss);
          this.sovereignBossBarEl.classList.add('visible');
          this.sovereignBossBarEl.classList.toggle('sweep-alert', sweepAlert);
          if (this.sovereignNameEl) {
            this.sovereignNameEl.textContent = raid.name;
          }
          if (this.sovereignPhaseEl) {
            if (sweepAlert) {
              this.sovereignPhaseEl.textContent = '\u25b2 SWEEP INCOMING!';
              this.sovereignPhaseEl.className = 'glow-hud-sovereign-phase phase-sweep';
            } else if (raid.phase === 'exposed') {
              this.sovereignPhaseEl.textContent = 'EXPOSED';
              this.sovereignPhaseEl.className = 'glow-hud-sovereign-phase phase-exposed';
            } else {
              this.sovereignPhaseEl.textContent = `SHIELDED \u00b7 ${raid.activePylons}/${raid.totalPylons} PYLONS`;
              this.sovereignPhaseEl.className = 'glow-hud-sovereign-phase';
            }
          }
          if (this.sovereignHpFillEl) {
            const pct = clampScalar((hpInt / maxHpInt) * 100, 0, 100);
            this.sovereignHpFillEl.style.width = `${pct.toFixed(1)}%`;
          }
          if (this.sovereignHpValEl) {
            this.sovereignHpValEl.textContent = `${hpInt} / ${maxHpInt}`;
          }
          if (this.sovereignHintEl) {
            this.sovereignHintEl.textContent = raid.tacticalHint;
          }
        } else {
          this.sovereignBossBarEl.classList.add('visible');
        }
      } else if (this.lastSovereignBarSig !== '') {
        this.lastSovereignBarSig = '';
        this.sovereignBossBarEl.classList.remove('visible', 'sweep-alert');
      }
    }

    if (this.reassemblyBoxEl) {
      const re = state.reassembly;
      const show = Boolean(re && re.active);
      this.reassemblyBoxEl.classList.toggle('visible', show);
      if (show && re) {
        const pct = Math.round(clampScalar(re.progress * 100, 0, 100));
        if (this.reassemblyTitleEl) {
          this.reassemblyTitleEl.textContent = `RECOMPILING PROGRAM AT ${re.baseName.toUpperCase()} \u00b7 ${pct}%`;
        }
        if (this.reassemblyFillEl) {
          this.reassemblyFillEl.style.width = `${pct}%`;
        }
        if (this.reassemblySubEl) {
          this.reassemblySubEl.textContent = `CARRIED QUANTA PURGED \u00b7 UNLOCKS PRESERVED \u00b7 ${re.remainingSec.toFixed(1)}S`;
        }
      }
    }

    const rawMaxIntegrity = Math.max(1, state.maxIntegrity ?? 100);
    const rawIntegrity = clampScalar(state.integrity ?? rawMaxIntegrity, 0, rawMaxIntegrity);
    const integrityRatio = rawIntegrity / rawMaxIntegrity;
    if (this.integrityBoxEl) {
      const pct = clampScalar(integrityRatio * 100, 0, 100);
      const curRounded = Math.round(rawIntegrity);
      const maxRounded = Math.round(rawMaxIntegrity);
      this.integrityBoxEl.classList.toggle('is-full', curRounded >= maxRounded);
      this.integrityBoxEl.classList.toggle('state-caution', pct >= 30 && pct < 60);
      this.integrityBoxEl.classList.toggle('state-critical', pct < 30);
      this.integrityBoxEl.setAttribute('aria-valuemax', String(maxRounded));
      this.integrityBoxEl.setAttribute('aria-valuenow', String(curRounded));
      if (this.integrityValEl) {
        const nextVal = `${curRounded} / ${maxRounded}`;
        if (this.integrityValEl.textContent !== nextVal) {
          this.integrityValEl.textContent = nextVal;
        }
      }
      if (this.integrityFillEl) {
        const nextWidth = `${pct.toFixed(1)}%`;
        if (this.integrityFillEl.style.width !== nextWidth) {
          this.integrityFillEl.style.width = nextWidth;
        }
      }
    }
    if (this.lowHpVignetteEl) {
      const isOverlayActive =
        this.root.classList.contains('title-active') ||
        Boolean(this.gameOverModalEl && !this.gameOverModalEl.classList.contains('hidden')) ||
        Boolean(state.reassembly?.active);
      this.lowHpVignetteEl.classList.toggle(
        'active',
        !isOverlayActive && rawIntegrity > 0 && integrityRatio < 0.3,
      );
    }

    if (this.vehicleAbilityBtnEl && state.vehicleAbility) {
      const ab = state.vehicleAbility;
      const stateText = ab.active
        ? `${ab.activeRemainingSec.toFixed(1)}S`
        : ab.cooldownRemainingSec > 0.05
          ? `${ab.cooldownRemainingSec.toFixed(1)}S`
          : ab.ready
            ? 'READY'
            : `${ab.energyCost}E`;
      const sig = `${ab.id}|${ab.shortLabel}|${stateText}|${ab.active ? 1 : 0}|${ab.ready ? 1 : 0}|${ab.accentHex}`;
      if (sig !== this.lastVehicleAbilitySig) {
        this.lastVehicleAbilitySig = sig;
        this.vehicleAbilityBtnEl.style.setProperty('--ability-accent', ab.accentHex);
        this.vehicleAbilityBtnEl.title = `[Q] ${ab.name} (${ab.energyCost} E, ${ab.cooldownTotalSec.toFixed(1)}s CD) — ${ab.description}`;
        this.vehicleAbilityBtnEl.classList.toggle('is-active', ab.active);
        this.vehicleAbilityBtnEl.classList.toggle('is-ready', !ab.active && ab.ready);
        this.vehicleAbilityBtnEl.classList.toggle('is-cooldown', !ab.active && !ab.ready);
        if (this.vehicleAbilityLabelEl) {
          this.vehicleAbilityLabelEl.textContent = ab.shortLabel;
        }
        if (this.vehicleAbilityStateEl) {
          this.vehicleAbilityStateEl.textContent = stateText;
        }
      }
    }

    if (this.sanctuaryPillEl) {
      const prot = state.respawnProtectionSec ?? 0;
      const showSanctuary =
        prot > 0.05 &&
        !this.root.classList.contains('title-active') &&
        !Boolean(state.reassembly?.active);
      const nextText = showSanctuary ? `\u25c8 SANCTUARY SAFE \u00b7 ${prot.toFixed(1)}S` : '';
      if (nextText !== this.lastSanctuarySig) {
        this.lastSanctuarySig = nextText;
        this.sanctuaryPillEl.classList.toggle('visible', showSanctuary);
        this.sanctuaryPillEl.textContent = nextText;
      }
    }

    if (this.gridHeatPillEl) {
      const heat = state.gridHeat;
      const tier = !this.competitiveArena && heat ? heat.tier : 0;
      const label = !this.competitiveArena && heat ? heat.label : '';
      const heatSig = `${tier}|${label}`;
      if (heatSig !== this.lastGridHeatSig) {
        this.lastGridHeatSig = heatSig;
        if (tier >= 1) {
          this.gridHeatPillEl.className = `glow-hud-heat-pill visible tier-${tier}`;
          this.gridHeatPillEl.textContent = `\u25b2 HEAT ${tier} \u00b7 ${label}`;
        } else {
          this.gridHeatPillEl.className = 'glow-hud-heat-pill';
          this.gridHeatPillEl.textContent = '';
        }
      }
    }

    if (state.formSlots && state.formSlots.length > 0) {
      this.renderFormStrip(state.activeFormId ?? 'cycle', state.formSlots);
    }
    if (state.targeting) {
      this.renderTargeting(state.targeting);
    }

    if (this.syncPromptEl) {
      const cand = state.syncCandidate ?? null;
      if (cand) {
        const displayPrompt = this.touchActive
          ? cand.promptText.replace(/^\[E\]\s*/i, 'TAP · ')
          : cand.promptText;
        if (this.lastSyncPromptText !== displayPrompt) {
          this.lastSyncPromptText = displayPrompt;
          this.syncPromptEl.textContent = displayPrompt;
          const accent =
            cand.kind === 'signal_delivery'
              ? '#ffbe2e'
              : cand.kind === 'builder_overcharge'
                ? '#2cf6ff'
                : cand.kind === 'relay_gate_sync'
                  ? '#24ff9e'
                  : '#7efaff';
          this.syncPromptEl.style.setProperty('--sync-accent', accent);
        }
        this.syncPromptEl.classList.add('visible');
      } else {
        this.lastSyncPromptText = '';
        this.syncPromptEl.classList.remove('visible');
      }
    }

    if (this.signalCardEl) {
      const activeSig = !this.competitiveArena ? (state.signalHud?.active ?? null) : null;
      if (activeSig) {
        const timerSec = activeSig.remainingSec !== null ? Math.ceil(activeSig.remainingSec) : -1;
        const sigKey = `${activeSig.id}|${activeSig.distanceMeters}|${activeSig.bearingCompass}|${timerSec}`;
        if (sigKey !== this.lastSignalCardSignature) {
          this.lastSignalCardSignature = sigKey;
          this.signalCardEl.style.setProperty('--sig-accent', activeSig.accentCss);
          if (this.signalFactionEl) {
            this.signalFactionEl.textContent = activeSig.factionCode;
            this.signalFactionEl.style.color = activeSig.accentCss;
          }
          if (this.signalTitleEl) {
            this.signalTitleEl.textContent = activeSig.title;
          }
          if (this.signalDistEl) {
            this.signalDistEl.textContent = `${activeSig.distanceMeters}M ${activeSig.bearingCompass}`;
          }
          if (this.signalTimerEl) {
            if (timerSec >= 0) {
              this.signalTimerEl.textContent = `${timerSec}S`;
              this.signalTimerEl.classList.toggle('urgent', timerSec <= 15);
            } else {
              this.signalTimerEl.textContent = 'LIVE';
              this.signalTimerEl.classList.remove('urgent');
            }
          }
        }
        this.signalCardEl.classList.add('visible');
      } else {
        this.lastSignalCardSignature = '';
        this.signalCardEl.classList.remove('visible');
      }
    }

    if (this.mpPillEl) {
      const mp = state.multiplayerRoom ?? null;
      if (mp) {
        const sig = `${mp.roomCode}|${mp.isHost ? 1 : 0}|${mp.playerCount}|${mp.maxPlayers}`;
        if (sig !== this.lastMpPillSignature) {
          this.lastMpPillSignature = sig;
          if (this.mpCodeBtnEl) {
            this.mpCodeBtnEl.textContent = `\u25c8 ${mp.roomCode}`;
          }
          if (this.mpRoleEl) {
            this.mpRoleEl.textContent = mp.isHost ? 'HOST' : 'SYNCED';
            this.mpRoleEl.classList.toggle('is-host', mp.isHost);
          }
          if (this.mpCountEl) {
            this.mpCountEl.textContent = `${mp.playerCount}/${mp.maxPlayers} PILOTS`;
          }
        }
        this.mpPillEl.classList.add('visible');
      } else {
        this.lastMpPillSignature = '';
        this.mpPillEl.classList.remove('visible');
      }
    }

    if (this.remoteLabelPool.length > 0) {
      const labels = state.remotePilotLabels ?? [];
      const arcRects =
        typeof window !== 'undefined'
          ? computeCentralArcAvoidRects(window.innerWidth, window.innerHeight)
          : [];
      let slotIdx = 0;
      for (let i = 0; i < labels.length && slotIdx < this.remoteLabelPool.length; i++) {
        const lbl = labels[i]!;
        if (!lbl.visible) continue;
        const el = this.remoteLabelPool[slotIdx++]!;
        el.root.classList.add('visible');
        const accent = lbl.hasCrown ? '#ffbe2e' : lbl.isWingman ? '#24ff9e' : lbl.accentCss;
        el.root.style.setProperty('--pilot-accent', accent);
        el.root.style.transform = `translate(${lbl.screenX.toFixed(1)}px, ${lbl.screenY.toFixed(1)}px) translate(-50%, -100%)`;

        const overCentralArc =
          arcRects.length > 0 &&
          doesRectIntersectAny(
            { x: lbl.screenX, y: lbl.screenY - 13, halfW: 60, halfH: 13 },
            arcRects,
          );
        el.root.classList.toggle('arc-dimmed', overCentralArc);

        const tagParts: string[] = [];
        if (lbl.hasCrown) tagParts.push('★');
        if (lbl.isHost) tagParts.push('[HOST]');
        if (lbl.isAi) tagParts.push('[AI]');
        if (lbl.isWingman) tagParts.push('[ESCORT]');
        const tagText = tagParts.join(' ');
        el.hostEl.classList.toggle('hidden', tagText.length === 0);
        if (tagText.length > 0 && el.hostEl.textContent !== tagText) {
          el.hostEl.textContent = tagText;
        }
        if (el.nameEl.textContent !== lbl.name) {
          el.nameEl.textContent = lbl.name;
        }
        const distText = `${Math.round(lbl.distanceMeters)}M`;
        if (el.distEl.textContent !== distText) {
          el.distEl.textContent = distText;
        }
      }
      for (let i = slotIdx; i < this.remoteLabelPool.length; i++) {
        this.remoteLabelPool[i]!.root.classList.remove('visible', 'arc-dimmed');
      }
    }

    if (state.biomeLabel) {
      if (state.biomeAccent) {
        this.notifyGridZone(state.biomeLabel, state.biomeAccent);
      } else {
        this.notifyBiome(state.biomeLabel);
      }
    }

    if (this.telemetryVisible && state.telemetry && this.telemetryBodyEl) {
      this.renderTelemetry(state.telemetry);
    }
  }

  private renderTelemetry(t: HudTelemetrySnapshot): void {
    if (!this.telemetryBodyEl) return;
    const cs = t.compileStats;
    const runtimeClass = cs.totalRuntimeCompiles === 0 ? 'glow-hud-badge-ok' : 'glow-hud-badge-warn';
    const worstClass = cs.maxCompileMs <= 5 ? 'glow-hud-badge-ok' : 'glow-hud-badge-warn';
    const h = t.actorsHarvesters ?? 0;
    const b = t.actorsBuilders ?? 0;
    const e = t.actorsEnforcers ?? 0;

    this.telemetryBodyEl.innerHTML = `
      <div class="glow-hud-telemetry-row"><span class="k">FPS / Frame</span><span>${t.fps.toFixed(0)} fps (${t.frameTimeMs.toFixed(2)} ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Draws / Tris</span><span>${t.drawCalls} / ${t.triangles.toLocaleString()}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Active Sectors</span><span>${t.activeSectors}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Canonical Shaders</span><span>${t.registeredShaders}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Boot Prewarm</span><span>${cs.prewarmCount} (${cs.prewarmTotalMs.toFixed(1)} ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Runtime Compiles</span><span class="${runtimeClass}">${cs.totalRuntimeCompiles} (target 0)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Worst Compile</span><span class="${worstClass}">${cs.maxCompileMs.toFixed(2)} ms (&lt;5ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Form / Surface</span><span>${formatBiomeTitle(t.activeFormId ?? 'cycle')} (${t.surfaceType})</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Pos (X,Y,Z)</span><span>${t.playerX.toFixed(1)}, ${t.playerY.toFixed(1)}, ${t.playerZ.toFixed(1)}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Speed</span><span>${t.speed.toFixed(1)} m/s</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Energy / Integrity</span><span>${t.energy.toFixed(0)}/${t.maxEnergy} &middot; ${Math.round(t.integrity ?? 100)}/${t.maxIntegrity ?? 100}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Destroyed / Shards</span><span>${t.destroyedStructures ?? 0} / ${t.activeShards ?? 0} (${t.activeFallingBodies ?? 0} fall)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Actors (H/B/E)</span><span>${h} / ${b} / ${e} (${h + b + e} live)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Relay Gates</span><span>${t.liveRelayGates ?? 0} live (${t.activeDispatches ?? 0} disp)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Quanta / Built</span><span>${t.quantaCollected ?? 0} / ${t.builtStructures ?? 0} (${t.clearedParcels ?? 0} clr)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Co-Op Net</span><span>${(t.netStatus ?? 'offline').toUpperCase()} (${t.remotePilots ?? 0} remote)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Biome</span><span>${formatBiomeTitle(t.biomeId)}</span></div>
    `;
  }

  dispose(): void {
    for (const timer of this.pulseTimers.values()) {
      clearTimeout(timer);
    }
    this.pulseTimers.clear();
    this.root?.remove();
  }
}
