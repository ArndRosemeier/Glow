import type { ShaderCompileStats } from '../render/index.ts';
import {
  clampScalar,
  type GameMode,
  type RunTelemetrySummary,
  type SurfaceSample,
} from '../player/types.ts';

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
  destroyedStructures?: number;
  activeShards?: number;
  activeFallingBodies?: number;
  clearedParcels?: number;
}

export interface HudUpdateState {
  speed: number;
  maxSpeed: number;
  boosting: boolean;
  energy: number;
  maxEnergy: number;
  energyLockedOut: boolean;
  lockoutRemaining: number;
  mode: GameMode;
  isFirstPerson: boolean;
  muted: boolean;
  reticleNdcX: number;
  reticleNdcY: number;
  biomeLabel: string;
  telemetry?: HudTelemetrySnapshot;
}

export interface GlowHudCallbacks {
  onSelectMode?: (mode: GameMode) => void;
  onRebootRogue?: () => void;
  onSwitchToSandbox?: () => void;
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

.glow-hud-status {
  position: absolute;
  top: 16px;
  left: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 11px;
  border: 1px solid rgba(44, 246, 255, 0.34);
  background: var(--glow-hud-backdrop, rgba(2, 6, 14, 0.72));
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  box-shadow: 0 2px 14px rgba(0, 0, 0, 0.48), 0 0 12px rgba(44, 246, 255, 0.12);
}
.glow-hud-status .sep {
  color: rgba(124, 147, 176, 0.55);
}
.glow-hud-status .mode-rogue {
  color: #ff4fa2;
  text-shadow: 0 0 8px rgba(255, 46, 151, 0.65);
}
.glow-hud-status .mode-sandbox {
  color: #2cf6ff;
  text-shadow: 0 0 8px rgba(44, 246, 255, 0.55);
}

.glow-hud-biome {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 22px 7px;
  border-radius: 999px;
  background: radial-gradient(ellipse at center, rgba(2, 6, 14, 0.72) 0%, rgba(2, 6, 14, 0.36) 66%, transparent 100%);
  text-align: center;
  opacity: 0.82;
  transition: opacity 0.9s ease, transform 0.6s ease;
}
.glow-hud-biome.highlight {
  opacity: 1;
  transform: translateX(-50%) scale(1.03);
}
.glow-hud-biome-title {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.34em;
  color: #ecfdff;
  text-shadow: var(--glow-hud-text-shadow, 0 1px 6px rgba(2, 5, 12, 0.96), 0 0 12px rgba(44, 246, 255, 0.58));
}
.glow-hud-biome-line {
  width: 132px;
  height: 1px;
  margin: 5px auto 0;
  background: linear-gradient(90deg, transparent, rgba(44, 246, 255, 0.85), transparent);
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
  transition: stroke 0.12s ease;
}
@keyframes glowLockoutPulse {
  0%, 100% { stroke: #ff8c1a; opacity: 1; }
  50% { stroke: #ff3e14; opacity: 0.52; }
}
.glow-arc-energy.locked-out {
  stroke: #ff7b14;
  animation: glowLockoutPulse 0.42s ease-in-out infinite;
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
.glow-arc-value.locked-out {
  fill: #ff9c3b;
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
.glow-hud-crosshair.fired svg {
  transform: scale(1.32);
}
.glow-hud-crosshair svg {
  width: 100%;
  height: 100%;
  transition: transform 0.12s ease-out;
  filter: drop-shadow(0 0 2px rgba(2, 6, 14, 0.95)) drop-shadow(0 0 5px rgba(44, 246, 255, 0.82));
}

.glow-hud-hints {
  position: absolute;
  left: 18px;
  bottom: 14px;
  padding: 5px 10px;
  border-left: 2px solid rgba(44, 246, 255, 0.55);
  background: rgba(3, 7, 16, 0.46);
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: rgba(210, 234, 246, 0.78);
}
.glow-hud-hints.hidden {
  display: none;
}

.glow-hud-telemetry {
  position: absolute;
  top: 16px;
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
.glow-hud-modal.hidden {
  display: none;
}
.glow-hud-card {
  width: min(500px, 92vw);
  padding: 28px 30px;
  border: 1px solid rgba(44, 246, 255, 0.46);
  background: rgba(4, 9, 20, 0.88);
  box-shadow: 0 0 38px rgba(44, 246, 255, 0.18), inset 0 0 22px rgba(44, 246, 255, 0.06);
  text-align: center;
}
.glow-hud-card.gameover {
  border-color: rgba(255, 46, 151, 0.65);
  box-shadow: 0 0 42px rgba(255, 46, 151, 0.22), inset 0 0 24px rgba(255, 46, 151, 0.08);
}
.glow-hud-logo {
  font-size: 40px;
  font-weight: 700;
  letter-spacing: 0.36em;
  padding-left: 0.36em;
  color: #e9fdff;
  text-shadow: 0 0 20px rgba(44, 246, 255, 0.82);
}
.glow-hud-subtitle {
  margin-top: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.22em;
  color: #82a6c4;
  text-transform: uppercase;
}
.glow-hud-prewarm {
  margin: 18px 0 22px;
  padding: 8px 12px;
  border: 1px solid rgba(44, 246, 255, 0.24);
  background: rgba(8, 18, 34, 0.65);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #7eeeff;
}
.glow-hud-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 14px;
}
.glow-hud-btn {
  padding: 13px 14px;
  border: 1px solid rgba(44, 246, 255, 0.65);
  background: rgba(12, 34, 52, 0.55);
  color: #e8fdff;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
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
.glow-hud-btn.rogue {
  border-color: rgba(255, 72, 152, 0.72);
  background: rgba(48, 10, 32, 0.55);
  color: #ffdce9;
}
.glow-hud-btn.rogue:hover:not(:disabled) {
  background: rgba(255, 46, 151, 0.24);
  box-shadow: 0 0 18px rgba(255, 46, 151, 0.5);
}
.glow-hud-btn-desc {
  display: block;
  margin-top: 5px;
  font-size: 9.5px;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: rgba(206, 232, 246, 0.74);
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
`;

function ensureStylesInjected(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = HUD_CSS;
  document.head.appendChild(style);
}

/**
 * Minimal diegetic holographic SVG HUD, Biome Banner, F3 Engineering Telemetry,
 * Boot / Mode-Select screen, and Rogue Mode Game-Over summary.
 */
export class GlowHud {
  private readonly callbacks: GlowHudCallbacks;
  private readonly root: HTMLDivElement | null = null;

  private flashEl: HTMLDivElement | null = null;
  private statusModeEl: HTMLSpanElement | null = null;
  private statusCamEl: HTMLSpanElement | null = null;
  private statusAudioEl: HTMLSpanElement | null = null;

  private biomeBannerEl: HTMLDivElement | null = null;
  private biomeTitleEl: HTMLDivElement | null = null;

  private speedArcEl: SVGPathElement | null = null;
  private energyArcEl: SVGPathElement | null = null;
  private speedValueEl: SVGTextElement | null = null;
  private energyValueEl: SVGTextElement | null = null;
  private energyLabelEl: SVGTextElement | null = null;
  private crosshairEl: HTMLDivElement | null = null;

  private hintsEl: HTMLDivElement | null = null;
  private telemetryEl: HTMLDivElement | null = null;
  private telemetryBodyEl: HTMLDivElement | null = null;

  private modeModalEl: HTMLDivElement | null = null;
  private prewarmStatusEl: HTMLDivElement | null = null;
  private sandboxBtnEl: HTMLButtonElement | null = null;
  private rogueBtnEl: HTMLButtonElement | null = null;

  private gameOverModalEl: HTMLDivElement | null = null;
  private gameOverStatsEl: HTMLDivElement | null = null;

  private telemetryVisible = false;
  private hintsVisible = true;
  private lastBiomeId = '';

  constructor(container?: HTMLElement | null, callbacks: GlowHudCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof document === 'undefined') {
      return;
    }

    ensureStylesInjected();
    const mountParent = container ?? document.getElementById('app') ?? document.body;

    this.root = document.createElement('div');
    this.root.className = 'glow-hud-root';
    this.root.innerHTML = this.buildMarkup();
    mountParent.appendChild(this.root);

    this.bindElements();
  }

  private buildMarkup(): string {
    const cx = 210;
    const cy = 210;
    // Left arc sweeps upward from bottom-left (139°) to top-left (221°)
    const leftArc = buildArcPath(cx, cy, ARC_RADIUS, 139, 221, 1);
    // Right arc sweeps upward from bottom-right (41°) to top-right (-41°)
    const rightArc = buildArcPath(cx, cy, ARC_RADIUS, 41, -41, 0);

    return /* html */ `
      <div class="glow-hud-flash" data-ref="flash"></div>

      <div class="glow-hud-status">
        <span class="mode-sandbox" data-ref="statusMode">SANDBOX</span>
        <span class="sep">|</span>
        <span data-ref="statusCam">3P</span>
        <span class="sep">|</span>
        <span data-ref="statusAudio">AUDIO ON</span>
      </div>

      <div class="glow-hud-biome" data-ref="biomeBanner">
        <div class="glow-hud-biome-title" data-ref="biomeTitle">NEON SECTOR</div>
        <div class="glow-hud-biome-line"></div>
      </div>

      <div class="glow-hud-reticle-layer">
        <svg class="glow-hud-svg" viewBox="0 0 420 420" aria-hidden="true">
          <path class="glow-arc-track" d="${leftArc}" />
          <path class="glow-arc-speed" data-ref="speedArc" d="${leftArc}"
            stroke-dasharray="${ARC_LENGTH.toFixed(2)}" stroke-dashoffset="${ARC_LENGTH.toFixed(2)}" />
          <text class="glow-arc-value" data-ref="speedValue" x="46" y="212" text-anchor="end">0</text>
          <text class="glow-arc-label" x="46" y="227" text-anchor="end">M/S</text>

          <path class="glow-arc-track" d="${rightArc}" />
          <path class="glow-arc-energy" data-ref="energyArc" d="${rightArc}"
            stroke-dasharray="${ARC_LENGTH.toFixed(2)}" stroke-dashoffset="0" />
          <text class="glow-arc-value" data-ref="energyValue" x="374" y="212" text-anchor="start">100</text>
          <text class="glow-arc-label" data-ref="energyLabel" x="374" y="227" text-anchor="start">ENERGY</text>
        </svg>

        <div class="glow-hud-crosshair" data-ref="crosshair">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <line x1="16" y1="3" x2="16" y2="10" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="16" y1="22" x2="16" y2="29" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="3" y1="16" x2="10" y2="16" stroke="#2cf6ff" stroke-width="1.3" />
            <line x1="22" y1="16" x2="29" y2="16" stroke="#2cf6ff" stroke-width="1.3" />
            <circle cx="16" cy="16" r="1.4" fill="#e9fdff" />
          </svg>
        </div>
      </div>

      <div class="glow-hud-hints" data-ref="hints">
        WASD Drive &middot; SHIFT Boost &middot; SPACE Jump &middot; LMB/F Bolt &middot; WHEEL 1P/3P &middot; M Mute &middot; F3 Telemetry &middot; H Hide
      </div>

      <div class="glow-hud-telemetry" data-ref="telemetry">
        <div class="glow-hud-telemetry-head">
          <span>F3 TELEMETRY</span>
          <span>GLOW ENGINE</span>
        </div>
        <div data-ref="telemetryBody"></div>
      </div>

      <div class="glow-hud-modal" data-ref="modeModal">
        <div class="glow-hud-card">
          <div class="glow-hud-logo">GLOW</div>
          <div class="glow-hud-subtitle">AUTONOMOUS VECTOR WORLD</div>
          <div class="glow-hud-prewarm" data-ref="prewarmStatus">PRE-WARMING CANONICAL SHADERS...</div>
          <div class="glow-hud-actions">
            <button type="button" class="glow-hud-btn" data-ref="sandboxBtn">
              ENTER SANDBOX
              <span class="glow-hud-btn-desc">Free exploration &middot; instant recompile</span>
            </button>
            <button type="button" class="glow-hud-btn rogue" data-ref="rogueBtn">
              ROGUE MODE
              <span class="glow-hud-btn-desc">Permadeath on abyss derezz</span>
            </button>
          </div>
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
            <button type="button" class="glow-hud-btn" data-ref="switchSandboxBtn">
              ENTER SANDBOX
              <span class="glow-hud-btn-desc">Continue in free exploration</span>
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
    this.statusModeEl = q<HTMLSpanElement>('statusMode');
    this.statusCamEl = q<HTMLSpanElement>('statusCam');
    this.statusAudioEl = q<HTMLSpanElement>('statusAudio');
    this.biomeBannerEl = q<HTMLDivElement>('biomeBanner');
    this.biomeTitleEl = q<HTMLDivElement>('biomeTitle');

    this.speedArcEl = q<SVGPathElement>('speedArc');
    this.energyArcEl = q<SVGPathElement>('energyArc');
    this.speedValueEl = q<SVGTextElement>('speedValue');
    this.energyValueEl = q<SVGTextElement>('energyValue');
    this.energyLabelEl = q<SVGTextElement>('energyLabel');
    this.crosshairEl = q<HTMLDivElement>('crosshair');

    this.hintsEl = q<HTMLDivElement>('hints');
    this.telemetryEl = q<HTMLDivElement>('telemetry');
    this.telemetryBodyEl = q<HTMLDivElement>('telemetryBody');

    this.modeModalEl = q<HTMLDivElement>('modeModal');
    this.prewarmStatusEl = q<HTMLDivElement>('prewarmStatus');
    this.sandboxBtnEl = q<HTMLButtonElement>('sandboxBtn');
    this.rogueBtnEl = q<HTMLButtonElement>('rogueBtn');

    this.gameOverModalEl = q<HTMLDivElement>('gameOverModal');
    this.gameOverStatsEl = q<HTMLDivElement>('gameOverStats');

    this.sandboxBtnEl?.addEventListener('click', () => {
      this.hideModeSelect();
      this.callbacks.onSelectMode?.('sandbox');
    });
    this.rogueBtnEl?.addEventListener('click', () => {
      this.hideModeSelect();
      this.callbacks.onSelectMode?.('rogue');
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

  setBootStatus(ready: boolean, message: string): void {
    if (this.prewarmStatusEl) {
      this.prewarmStatusEl.textContent = message;
    }
    if (this.sandboxBtnEl) this.sandboxBtnEl.disabled = !ready;
    if (this.rogueBtnEl) this.rogueBtnEl.disabled = !ready;
  }

  showModeSelect(): void {
    this.modeModalEl?.classList.remove('hidden');
  }

  hideModeSelect(): void {
    this.modeModalEl?.classList.add('hidden');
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

  triggerRespawnFlash(): void {
    this.pulseClass('flash', this.flashEl, 'active', 140);
  }

  notifyBiome(biomeName: string): void {
    if (!this.biomeTitleEl) return;
    const formatted = formatBiomeTitle(biomeName);
    if (formatted === this.lastBiomeId) return;
    this.lastBiomeId = formatted;
    this.biomeTitleEl.textContent = formatted;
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

  toggleHints(): boolean {
    this.hintsVisible = !this.hintsVisible;
    this.hintsEl?.classList.toggle('hidden', !this.hintsVisible);
    return this.hintsVisible;
  }

  /** Refreshes arcs, status pill, reticle offset, biome banner, and F3 telemetry. */
  update(state: HudUpdateState): void {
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

    if (this.energyArcEl) {
      this.energyArcEl.style.strokeDashoffset = (ARC_LENGTH * (1 - energyRatio)).toFixed(2);
      this.energyArcEl.classList.toggle('locked-out', state.energyLockedOut);
    }
    if (this.energyValueEl) {
      this.energyValueEl.textContent = String(Math.round(state.energy));
      this.energyValueEl.classList.toggle('locked-out', state.energyLockedOut);
    }
    if (this.energyLabelEl) {
      this.energyLabelEl.textContent = state.energyLockedOut ? 'LOCKOUT' : 'ENERGY';
    }

    if (this.crosshairEl) {
      const tx = (state.reticleNdcX * 50).toFixed(2);
      const ty = (-state.reticleNdcY * 50).toFixed(2);
      this.crosshairEl.style.transform = `translate(${tx}vw, ${ty}vh)`;
    }

    if (this.statusModeEl) {
      const isRogue = state.mode === 'rogue';
      this.statusModeEl.textContent = isRogue ? 'ROGUE' : 'SANDBOX';
      this.statusModeEl.className = isRogue ? 'mode-rogue' : 'mode-sandbox';
    }
    if (this.statusCamEl) {
      this.statusCamEl.textContent = state.isFirstPerson ? '1P' : '3P';
    }
    if (this.statusAudioEl) {
      this.statusAudioEl.textContent = state.muted ? 'MUTED' : 'AUDIO ON';
    }

    if (state.biomeLabel) {
      this.notifyBiome(state.biomeLabel);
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

    this.telemetryBodyEl.innerHTML = `
      <div class="glow-hud-telemetry-row"><span class="k">FPS / Frame</span><span>${t.fps.toFixed(0)} fps (${t.frameTimeMs.toFixed(2)} ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Draws / Tris</span><span>${t.drawCalls} / ${t.triangles.toLocaleString()}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Active Sectors</span><span>${t.activeSectors}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Canonical Shaders</span><span>${t.registeredShaders}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Boot Prewarm</span><span>${cs.prewarmCount} (${cs.prewarmTotalMs.toFixed(1)} ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Runtime Compiles</span><span class="${runtimeClass}">${cs.totalRuntimeCompiles} (target 0)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Worst Compile</span><span class="${worstClass}">${cs.maxCompileMs.toFixed(2)} ms (&lt;5ms)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Pos (X,Y,Z)</span><span>${t.playerX.toFixed(1)}, ${t.playerY.toFixed(1)}, ${t.playerZ.toFixed(1)}</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Speed / Surface</span><span>${t.speed.toFixed(1)} m/s (${t.surfaceType})</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Energy / Lockout</span><span>${t.energy.toFixed(0)}/${t.maxEnergy} (${t.lockoutRemaining.toFixed(2)}s)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Destroyed / Shards</span><span>${t.destroyedStructures ?? 0} / ${t.activeShards ?? 0} (${t.activeFallingBodies ?? 0} fall)</span></div>
      <div class="glow-hud-telemetry-row"><span class="k">Cleared Parcels</span><span>${t.clearedParcels ?? 0}</span></div>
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
