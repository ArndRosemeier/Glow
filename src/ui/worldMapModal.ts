import type { MapActorSnapshot, RelayGateRuntimeState } from '../actors/actorSystem.ts';
import { FACTION_DEFINITIONS } from '../factions/index.ts';
import type { MatchModeSnapshot } from '../net/protocol.ts';
import type { RemoteMapPilot } from '../net/remotePlayers.ts';
import {
  SECTOR_SIZE,
  getBorderCheckpoints,
  worldToSectorCoord,
  type SovereignCoreMapSnapshot,
} from '../world/index.ts';
import { TERRAIN_CELL_SIZE, evalBaseTerrainHeight } from '../world/terrainBase.ts';
import { BaseModal } from './baseModal.ts';
import {
  BIOME_MAP_PALETTE,
  DISTRICT_ZONE_LABELS,
  drawActiveSignalSymbol,
  drawActorSymbol,
  drawAnalyticalHighways,
  drawArenaBoundsOverlay,
  drawBlueprintVaultSymbol,
  drawCenterpieceSymbol,
  drawCheckpointCaptureRing,
  drawCtfFlagSymbol,
  drawElasticBumperSymbol,
  drawGrandPlanSymbol,
  drawMegastructureSymbol,
  drawMountainTunnelSymbol,
  drawNexusSurgeOverlay,
  drawPingHighlightRing,
  drawPlayerArrow,
  drawRelayGateSymbol,
  drawRelicShrineSymbol,
  drawRemotePilotSymbol,
  drawSectorTopography,
  drawSovereignCoreSymbol,
  indexRelayGateStates,
  type ExploredSectorSnapshot,
  type WorldMapStore,
} from './worldMapData.ts';

export interface WorldMapRenderState {
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly seed: number;
  readonly elapsedSec: number;
  readonly store: WorldMapStore;
  readonly gateStates: readonly RelayGateRuntimeState[];
  readonly actors: readonly MapActorSnapshot[];
  readonly lockedTargetId: string | null;
  readonly remotePilots?: readonly RemoteMapPilot[];
  readonly matchState?: MatchModeSnapshot | null;
  readonly localPilotId?: number;
  readonly sovereignCores?: readonly SovereignCoreMapSnapshot[];
}

export type WorldMapLayerId = 'objectives' | 'relics' | 'pilots' | 'gates' | 'terrain';

export interface WorldMapLayerState {
  objectives: boolean;
  relics: boolean;
  pilots: boolean;
  gates: boolean;
  terrain: boolean;
}

export interface WorldMapModalCallbacks {
  onClose?: () => void;
  onUiInteract?: () => void;
}

const WORLD_MAP_LAYERS: readonly {
  readonly id: WorldMapLayerId;
  readonly label: string;
  readonly defaultOn: boolean;
  readonly title: string;
}[] = Object.freeze([
  { id: 'objectives', label: 'Objectives', defaultOn: true, title: 'Sovereign Cores, Checkpoints, Signals & Grand Plans' },
  { id: 'relics', label: 'Relics', defaultOn: true, title: 'Relic Shrines & Blueprint Vaults' },
  { id: 'pilots', label: 'Pilots', defaultOn: true, title: 'Co-Op & AI Pilots' },
  { id: 'gates', label: 'Gates', defaultOn: false, title: 'Relay Gates & NPC Fleets (off by default to reduce clutter)' },
  { id: 'terrain', label: 'Terrain', defaultOn: true, title: 'Topography, Fault Rifts, Tunnels & Megastructure Halls' },
]);

const WORLD_MAP_STYLE_ID = 'glow-world-map-modal-styles';
const MIN_ZOOM_PX_PER_M = 0.22;
const MAX_ZOOM_PX_PER_M = 1.45;
const DEFAULT_ZOOM_PX_PER_M = 0.52;

const WORLD_MAP_CSS = /* css */ `
.glow-worldmap-panel {
  width: min(980px, 92vw);
  height: min(680px, 86vh);
  padding: 15px 20px 13px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: rgba(3, 7, 15, 0.96);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
.glow-worldmap-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.glow-worldmap-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.glow-worldmap-controls .gvec-icon-btn {
  white-space: nowrap;
}
.glow-worldmap-layerbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.glow-worldmap-layerbar.hidden {
  display: none;
}
.glow-worldmap-layer-chips {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.glow-worldmap-layer-label {
  font-family: var(--font-mono);
  font-size: 8.8px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
  margin-right: 2px;
}
.glow-worldmap-chip {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  background: rgba(6, 14, 28, 0.78);
  border: 1px solid rgba(148, 200, 232, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  color: rgba(176, 212, 236, 0.72);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.glow-worldmap-chip:hover,
.glow-worldmap-chip:focus-visible {
  border-color: rgba(44, 246, 255, 0.62);
  color: #ffffff;
}
.glow-worldmap-chip-dot {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  border: 1px solid rgba(148, 200, 232, 0.5);
  background: transparent;
}
.glow-worldmap-chip.active {
  background: rgba(44, 246, 255, 0.16);
  border-color: var(--gvec-cyan, #2cf6ff);
  color: #e8fdff;
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.18);
}
.glow-worldmap-chip.active .glow-worldmap-chip-dot {
  border-color: #ffffff;
  background: var(--gvec-cyan, #2cf6ff);
  box-shadow: 0 0 6px var(--gvec-cyan, #2cf6ff);
}
.glow-worldmap-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  border: 1px solid rgba(44, 246, 255, 0.28);
  background: #02060f;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.glow-worldmap-viewport.dragging {
  cursor: grabbing;
}
.glow-worldmap-canvas {
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.glow-worldmap-hint-touch {
  display: none;
}
body.glow-touch-active .glow-worldmap-hint-desktop {
  display: none;
}
body.glow-touch-active .glow-worldmap-hint-touch {
  display: inline;
}
body.glow-touch-active .glow-worldmap-controls .gvec-icon-btn {
  min-height: 40px;
  min-width: 40px;
  padding: 6px 11px;
  justify-content: center;
}
body.glow-touch-active .glow-worldmap-chip {
  min-height: 36px;
  padding: 6px 10px;
}
.glow-worldmap-tooltip {
  position: absolute;
  pointer-events: none;
  padding: 6px 10px;
  background: rgba(3, 9, 20, 0.94);
  border: 1px solid rgba(44, 246, 255, 0.55);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.42;
  color: var(--gvec-text, #e6f6ff);
  white-space: nowrap;
  z-index: 5;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
  display: none;
}
.glow-worldmap-tooltip.visible {
  display: block;
}
.glow-worldmap-legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: nowrap;
  gap: 10px 14px;
  padding: 6px 12px;
  background: rgba(6, 14, 28, 0.72);
  border: 1px solid rgba(44, 246, 255, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: rgba(206, 234, 248, 0.86);
  text-transform: uppercase;
}
.glow-worldmap-legend-items {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px 13px;
  min-width: 0;
  overflow: hidden;
}
.glow-worldmap-key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
}
.glow-worldmap-swatch {
  width: 8px;
  height: 8px;
  display: inline-block;
  flex-shrink: 0;
}
@media (max-width: 820px) {
  .glow-worldmap-panel {
    width: min(980px, 95vw);
    height: min(88vh, 88dvh);
    padding: 12px 14px;
  }
  .glow-worldmap-head {
    flex-wrap: wrap;
    gap: 8px;
  }
  .glow-worldmap-controls {
    flex-wrap: wrap;
  }
  .glow-worldmap-legend {
    flex-wrap: wrap;
    gap: 6px 10px;
  }
  .glow-worldmap-legend-items {
    flex-wrap: wrap;
    overflow: visible;
  }
}
`;

function buildOpenWorldLegendHtml(layers: Readonly<WorldMapLayerState>): string {
  const parts: string[] = [
    `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#e8fdff;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%);"></span>Cycle</span>`,
    `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="height:2px;background:#2cf6ff;"></span>Highway</span>`,
  ];
  if (layers.objectives) {
    parts.push(
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#2ee6ff;border:1.5px solid #ffffff;"></span>Checkpoint</span>`,
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ffbe2e;background:#2cf6ff;transform:rotate(45deg);box-shadow:0 0 6px #ffbe2e;"></span>Core / Signal</span>`,
    );
  }
  if (layers.relics) {
    parts.push(
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ff3ea5;clip-path:polygon(50% 0,72% 28%,100% 50%,72% 72%,50% 100%,28% 72%,0 50%,28% 28%);"></span>Relic</span>`,
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ffbe2e;background:rgba(255,190,46,0.28);"></span>Vault</span>`,
    );
  }
  if (layers.pilots) {
    parts.push(
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#24ff9e;clip-path:polygon(50% 0,100% 78%,74% 100%,50% 62%,26% 100%,0 78%);"></span>Pilot</span>`,
    );
  }
  if (layers.gates) {
    parts.push(
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #2cf6ff;transform:rotate(45deg);"></span>Relay Gate</span>`,
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ff3a5c;clip-path:polygon(50% 0,100% 100%,0 100%);"></span>NPC Fleet</span>`,
    );
  }
  if (layers.terrain) {
    parts.push(
      `<span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:rgba(255,42,118,0.58);"></span>Rift / Tunnel</span>`,
    );
  }
  return parts.join('');
}

/**
 * Full-screen interactive Tactical World Map modal (`M` key).
 * Adheres strictly to the Glow Vector UI Design Language (`.gvec-backdrop` + `.gvec-panel`),
 * isolates mouse-wheel zoom from `CameraRig`, supports drag-panning, `CENTER ON CYCLE`,
 * clickable layer filter chips (`OBJECTIVES`, `RELICS`, `PILOTS`, `GATES`, `TERRAIN`),
 * pilot label de-confliction, hover tooltips, and a clean single-row filter-aware legend.
 */
export class WorldMapModal extends BaseModal {
  private readonly viewportEl: HTMLDivElement | null = null;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly ctx: CanvasRenderingContext2D | null = null;
  private readonly tooltipEl: HTMLDivElement | null = null;
  private readonly statsEl: HTMLSpanElement | null = null;
  private readonly titleEl: HTMLDivElement | null = null;
  private readonly layerBarEl: HTMLDivElement | null = null;
  private readonly legendItemsEl: HTMLDivElement | null = null;
  private readonly callbacks: WorldMapModalCallbacks;

  private readonly layers: WorldMapLayerState = {
    objectives: true,
    relics: true,
    pilots: true,
    gates: false,
    terrain: true,
  };

  private staticCanvas: HTMLCanvasElement | null = null;
  private staticCtx: CanvasRenderingContext2D | null = null;
  private staticCacheKey = '';

  private vpWidth = 936;
  private vpHeight = 560;
  private vpLeft = 0;
  private vpTop = 0;
  private vpMetricsValid = false;
  private resizeObserver: ResizeObserver | null = null;

  private panX = 0;
  private panZ = 0;
  private zoomPxPerMeter = DEFAULT_ZOOM_PX_PER_M;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragPanX = 0;
  private dragPanZ = 0;
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private tapCandidate: {
    pointerId: number;
    startX: number;
    startY: number;
    maxTravel: number;
    pointerType: string;
  } | null = null;
  private tappedTooltipPinned = false;
  private dirtyRafId: number | null = null;
  private hoverCanvasX: number | null = null;
  private hoverCanvasY: number | null = null;
  private renderDirty = true;
  private lastState: WorldMapRenderState | null = null;

  // Cached static POI summary counts keyed by store.version
  private cachedStatsVersion = -1;
  private cachedRelicCount = 0;
  private cachedVaultCount = 0;
  private cachedGateMarkers: Array<{ readonly id: string; readonly live: boolean }> = [];
  private lastStatsText = '';
  private lastTitleText = 'TACTICAL WORLD MAP';
  private lastLegendSig = '';

  // Throttled & dirty-checked hover tooltip state
  private lastTooltipKey = '';
  private lastTooltipEvalSec = -Infinity;
  private lastTooltipHtml = '';
  private lastTooltipVisible = false;
  private lastTooltipLeft = -1;
  private lastTooltipTop = -1;
  private lastElevKey = '';
  private lastElevLabel = '+0M';

  constructor(container: HTMLElement | null, callbacks: WorldMapModalCallbacks = {}) {
    super();
    this.callbacks = callbacks;

    const layerChipsHtml = WORLD_MAP_LAYERS.map(
      (layer) =>
        `<button type="button" class="glow-worldmap-chip${layer.defaultOn ? ' active' : ''}" data-map-layer="${layer.id}" aria-pressed="${layer.defaultOn ? 'true' : 'false'}" title="${layer.title}"><span class="glow-worldmap-chip-dot"></span><span>${layer.label}</span></button>`,
    ).join('');

    const backdrop = this.mountModal(container, {
      ref: 'worldMapModal',
      styles: [[WORLD_MAP_STYLE_ID, WORLD_MAP_CSS]],
      bindCloseButtons: true,
      onUiInteract: callbacks.onUiInteract,
      onBeforeClose: () => {
        this.resetPointerInteractionState();
        this.cancelScheduledRender();
        this.hideTooltip();
      },
      onClose: callbacks.onClose,
      markup: /* html */ `
      <div class="gvec-panel glow-worldmap-panel">
        <div class="glow-worldmap-head">
          <div style="min-width:0;flex:1;">
            <div data-ref="mapTitle" style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.26em;text-shadow:0 0 18px rgba(44,246,255,0.45);">TACTICAL WORLD MAP</div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.1em;color:var(--gvec-text-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              <span data-ref="mapStats">0 SECTORS</span>
            </div>
          </div>
          <div class="glow-worldmap-controls">
            <button type="button" class="gvec-icon-btn" data-action="zoomOut" title="Zoom Out">&minus;</button>
            <button type="button" class="gvec-icon-btn" data-action="zoomIn" title="Zoom In">+</button>
            <button type="button" class="gvec-icon-btn" data-action="center">CENTER ON CYCLE</button>
            <button type="button" class="gvec-icon-btn" data-action="close"><span class="glow-kbd-hint">M / ESC </span>&#10005;</button>
          </div>
        </div>

        <div class="glow-worldmap-layerbar" data-ref="mapLayerBar">
          <div class="glow-worldmap-layer-chips">
            <span class="glow-worldmap-layer-label">LAYERS</span>
            ${layerChipsHtml}
          </div>
          <span style="font-family:var(--font-mono);font-size:8.5px;letter-spacing:0.1em;color:var(--gvec-text-dim);text-transform:uppercase;">
            <span class="glow-worldmap-hint-desktop">DRAG PAN &middot; SCROLL ZOOM</span>
            <span class="glow-worldmap-hint-touch">DRAG PAN &middot; PINCH ZOOM &middot; TAP INSPECT</span>
          </span>
        </div>

        <div class="glow-worldmap-viewport" data-ref="viewport">
          <canvas class="glow-worldmap-canvas"></canvas>
          <div class="glow-worldmap-tooltip" data-ref="tooltip"></div>
        </div>

        <div class="glow-worldmap-legend">
          <div class="glow-worldmap-legend-items" data-ref="legendItems">
            ${buildOpenWorldLegendHtml({ objectives: true, relics: true, pilots: true, gates: false, terrain: true })}
          </div>
          <span style="color:var(--gvec-cyan);font-weight:700;white-space:nowrap;flex-shrink:0;">NORTH-UP ATLAS</span>
        </div>
      </div>
    `,
    });

    if (!backdrop) return;

    this.viewportEl = backdrop.querySelector('[data-ref="viewport"]');
    this.canvas = backdrop.querySelector('canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.tooltipEl = backdrop.querySelector('[data-ref="tooltip"]');
    this.statsEl = backdrop.querySelector('[data-ref="mapStats"]');
    this.titleEl = backdrop.querySelector('[data-ref="mapTitle"]');
    this.layerBarEl = backdrop.querySelector('[data-ref="mapLayerBar"]');
    this.legendItemsEl = backdrop.querySelector('[data-ref="legendItems"]');

    if (typeof document !== 'undefined') {
      const offscreen = document.createElement('canvas');
      const offCtx = offscreen.getContext('2d');
      if (offCtx) {
        this.staticCanvas = offscreen;
        this.staticCtx = offCtx;
      }
    }

    this.bindEvents();
  }

  getLayerState(): Readonly<WorldMapLayerState> {
    return { ...this.layers };
  }

  setLayerVisible(layer: WorldMapLayerId, visible: boolean): void {
    const next = Boolean(visible);
    if (this.layers[layer] === next) return;
    this.layers[layer] = next;
    this.staticCacheKey = '';
    this.lastLegendSig = '';
    this.renderDirty = true;
    this.syncLayerChips();
    if (this.isOpen && this.lastState) {
      this.render(this.lastState);
    }
  }

  toggleLayer(layer: WorldMapLayerId): boolean {
    const next = !this.layers[layer];
    this.setLayerVisible(layer, next);
    return next;
  }

  private syncLayerChips(): void {
    const root = this.backdrop;
    if (!root) return;
    root.querySelectorAll<HTMLButtonElement>('[data-map-layer]').forEach((btn) => {
      const id = btn.dataset['mapLayer'] as WorldMapLayerId | undefined;
      if (!id || !(id in this.layers)) return;
      const active = this.layers[id];
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  private getLayersBitmask(): number {
    return (
      (this.layers.objectives ? 1 : 0) |
      (this.layers.relics ? 2 : 0) |
      (this.layers.pilots ? 4 : 0) |
      (this.layers.gates ? 8 : 0) |
      (this.layers.terrain ? 16 : 0)
    );
  }

  private refreshViewportMetrics(): void {
    if (!this.viewportEl) return;
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.vpWidth = Math.max(320, Math.round(rect.width));
      this.vpHeight = Math.max(240, Math.round(rect.height));
      this.vpLeft = rect.left;
      this.vpTop = rect.top;
      this.vpMetricsValid = true;
    }
  }

  private hideTooltip(): void {
    if (this.lastTooltipVisible && this.tooltipEl) {
      this.tooltipEl.classList.remove('visible');
    }
    this.lastTooltipVisible = false;
  }

  override open(centerX?: number, centerZ?: number): void {
    if (centerX !== undefined && centerZ !== undefined) {
      this.panX = centerX;
      this.panZ = centerZ;
    } else if (this.lastState) {
      this.panX = this.lastState.playerX;
      this.panZ = this.lastState.playerZ;
    }
    super.open();
    this.refreshViewportMetrics();
    this.renderDirty = true;
    if (this.lastState) {
      this.render(this.lastState);
    }
  }

  override toggle(centerX?: number, centerZ?: number): boolean {
    if (this.isOpen) this.close();
    else this.open(centerX, centerZ);
    return this.isOpen;
  }

  centerOn(x: number, z: number): void {
    this.panX = x;
    this.panZ = z;
    this.renderDirty = true;
    this.scheduleDirtyRender();
  }

  getPan(): { x: number; z: number } {
    return { x: this.panX, z: this.panZ };
  }

  isTooltipVisible(): boolean {
    return this.lastTooltipVisible;
  }

  setZoom(pxPerMeter: number): void {
    const clamped = Math.max(MIN_ZOOM_PX_PER_M, Math.min(MAX_ZOOM_PX_PER_M, pxPerMeter));
    if (clamped !== this.zoomPxPerMeter) {
      this.zoomPxPerMeter = clamped;
      this.renderDirty = true;
      this.scheduleDirtyRender();
    }
  }

  getZoom(): number {
    return this.zoomPxPerMeter;
  }

  private resetPointerInteractionState(): void {
    this.dragging = false;
    this.activePointers.clear();
    this.lastPinchDist = 0;
    this.tapCandidate = null;
    this.tappedTooltipPinned = false;
    this.hoverCanvasX = null;
    this.hoverCanvasY = null;
    this.viewportEl?.classList.remove('dragging');
  }

  private scheduleDirtyRender(): void {
    if (
      this.dirtyRafId !== null ||
      !this.isOpen ||
      !this.lastState ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      return;
    }
    this.dirtyRafId = window.requestAnimationFrame(() => {
      this.dirtyRafId = null;
      if (this.isOpen && this.lastState && (this.renderDirty || this.tappedTooltipPinned)) {
        this.render(this.lastState);
      }
    });
  }

  private cancelScheduledRender(): void {
    if (
      this.dirtyRafId !== null &&
      typeof window !== 'undefined' &&
      typeof window.cancelAnimationFrame === 'function'
    ) {
      window.cancelAnimationFrame(this.dirtyRafId);
    }
    this.dirtyRafId = null;
  }

  private getTwoPointerMetrics(): { dist: number; midX: number; midY: number } | null {
    const iter = this.activePointers.values();
    const first = iter.next().value as { x: number; y: number } | undefined;
    const second = iter.next().value as { x: number; y: number } | undefined;
    if (!first || !second) return null;
    return {
      dist: Math.hypot(second.x - first.x, second.y - first.y),
      midX: (first.x + second.x) * 0.5,
      midY: (first.y + second.y) * 0.5,
    };
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    // Isolate wheel scrolling inside the map modal so it NEVER leaks to CameraRig
    root.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isOpen) return;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.setZoom(this.zoomPxPerMeter * factor);
      },
      { passive: false },
    );

    root.querySelectorAll<HTMLButtonElement>('[data-map-layer]').forEach((btn) => {
      const layerId = btn.dataset['mapLayer'] as WorldMapLayerId | undefined;
      if (!layerId) return;
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.toggleLayer(layerId);
      });
    });

    root.querySelector('[data-action="center"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      if (this.lastState) {
        this.centerOn(this.lastState.playerX, this.lastState.playerZ);
      }
    });
    root.querySelector('[data-action="zoomIn"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setZoom(this.zoomPxPerMeter * 1.22);
    });
    root.querySelector('[data-action="zoomOut"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setZoom(this.zoomPxPerMeter / 1.22);
    });

    const vp = this.viewportEl;
    if (!vp) return;

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.isOpen) {
          this.refreshViewportMetrics();
          this.renderDirty = true;
          this.scheduleDirtyRender();
        } else {
          this.vpMetricsValid = false;
        }
      });
      this.resizeObserver.observe(vp);
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => {
        if (this.isOpen) {
          this.refreshViewportMetrics();
          this.renderDirty = true;
          this.scheduleDirtyRender();
        } else {
          this.vpMetricsValid = false;
        }
      });
    }

    const preventGesture = (e: Event): void => {
      e.preventDefault();
    };
    vp.addEventListener('gesturestart', preventGesture, { passive: false });
    vp.addEventListener('gesturechange', preventGesture, { passive: false });
    vp.addEventListener('gestureend', preventGesture, { passive: false });

    vp.addEventListener('pointerdown', (event: Event) => {
      const e = event as PointerEvent;
      if (!this.isOpen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.preventDefault();
      if (typeof vp.setPointerCapture === 'function') {
        try {
          vp.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture rejections in synthetic/test environments.
        }
      }
      if (!this.vpMetricsValid) {
        this.refreshViewportMetrics();
      }

      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.dragging = true;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.dragPanX = this.panX;
        this.dragPanZ = this.panZ;
        this.lastPinchDist = 0;
        this.tapCandidate = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          maxTravel: 0,
          pointerType: e.pointerType || 'mouse',
        };
        vp.classList.add('dragging');
      } else if (this.activePointers.size === 2) {
        this.tapCandidate = null;
        this.tappedTooltipPinned = false;
        this.hideTooltip();
        const metrics = this.getTwoPointerMetrics();
        this.lastPinchDist = metrics ? metrics.dist : 0;
      }
    });

    vp.addEventListener('pointermove', (event: Event) => {
      const e = event as PointerEvent;
      if (!this.isOpen) return;
      if (!this.vpMetricsValid) {
        this.refreshViewportMetrics();
      }

      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.tapCandidate && this.tapCandidate.pointerId === e.pointerId) {
          const travel = Math.hypot(
            e.clientX - this.tapCandidate.startX,
            e.clientY - this.tapCandidate.startY,
          );
          if (travel > this.tapCandidate.maxTravel) {
            this.tapCandidate.maxTravel = travel;
          }
          if (travel >= 8 && this.tappedTooltipPinned) {
            this.tappedTooltipPinned = false;
            this.hoverCanvasX = null;
            this.hoverCanvasY = null;
            this.hideTooltip();
          }
        }

        if (this.activePointers.size === 1 && this.dragging) {
          const dxPx = e.clientX - this.dragStartX;
          const dyPx = e.clientY - this.dragStartY;
          this.panX = this.dragPanX - dxPx / this.zoomPxPerMeter;
          this.panZ = this.dragPanZ - dyPx / this.zoomPxPerMeter;
          this.renderDirty = true;
          this.scheduleDirtyRender();
        } else if (this.activePointers.size >= 2) {
          const metrics = this.getTwoPointerMetrics();
          if (metrics && metrics.dist > 4) {
            if (this.lastPinchDist > 4) {
              const oldZoom = this.zoomPxPerMeter;
              const nextZoom = Math.max(
                MIN_ZOOM_PX_PER_M,
                Math.min(MAX_ZOOM_PX_PER_M, oldZoom * (metrics.dist / this.lastPinchDist)),
              );
              if (nextZoom !== oldZoom) {
                const midCanvasX = metrics.midX - this.vpLeft;
                const midCanvasY = metrics.midY - this.vpTop;
                const worldX = this.panX + (midCanvasX - this.vpWidth * 0.5) / oldZoom;
                const worldZ = this.panZ + (midCanvasY - this.vpHeight * 0.5) / oldZoom;
                this.zoomPxPerMeter = nextZoom;
                this.panX = worldX - (midCanvasX - this.vpWidth * 0.5) / nextZoom;
                this.panZ = worldZ - (midCanvasY - this.vpHeight * 0.5) / nextZoom;
                this.renderDirty = true;
                this.scheduleDirtyRender();
              }
            }
            this.lastPinchDist = metrics.dist;
          }
        }
      }

      // Desktop mouse hover continuously updates hover tooltip
      if (e.pointerType === 'mouse' || !e.pointerType) {
        const relX = e.clientX - this.vpLeft;
        const relY = e.clientY - this.vpTop;
        if (relX >= 0 && relX <= this.vpWidth && relY >= 0 && relY <= this.vpHeight) {
          this.hoverCanvasX = relX;
          this.hoverCanvasY = relY;
          this.tappedTooltipPinned = false;
        } else {
          this.hoverCanvasX = null;
          this.hoverCanvasY = null;
          this.hideTooltip();
        }
      }
    });

    const onPointerEnd = (event: Event): void => {
      const e = event as PointerEvent;
      if (!this.activePointers.has(e.pointerId)) return;

      const isTap =
        e.type === 'pointerup' &&
        this.activePointers.size === 1 &&
        this.tapCandidate !== null &&
        this.tapCandidate.pointerId === e.pointerId &&
        this.tapCandidate.maxTravel < 8;
      const tapPointerType = this.tapCandidate?.pointerType ?? e.pointerType ?? 'mouse';

      this.activePointers.delete(e.pointerId);
      if (this.tapCandidate?.pointerId === e.pointerId) {
        this.tapCandidate = null;
      }

      if (this.activePointers.size === 0) {
        this.dragging = false;
        this.lastPinchDist = 0;
        vp.classList.remove('dragging');
      } else if (this.activePointers.size === 1) {
        // Lifting 1 finger from a 2-finger pinch re-anchors pan seamlessly with zero jump
        this.lastPinchDist = 0;
        const remaining = this.activePointers.values().next().value as { x: number; y: number };
        this.dragging = true;
        this.dragStartX = remaining.x;
        this.dragStartY = remaining.y;
        this.dragPanX = this.panX;
        this.dragPanZ = this.panZ;
      } else {
        const metrics = this.getTwoPointerMetrics();
        this.lastPinchDist = metrics ? metrics.dist : 0;
      }

      if (isTap && (tapPointerType === 'touch' || tapPointerType === 'pen')) {
        if (!this.vpMetricsValid) {
          this.refreshViewportMetrics();
        }
        const relX = e.clientX - this.vpLeft;
        const relY = e.clientY - this.vpTop;
        const tappedSameSpot =
          this.tappedTooltipPinned &&
          this.hoverCanvasX !== null &&
          this.hoverCanvasY !== null &&
          Math.hypot(relX - this.hoverCanvasX, relY - this.hoverCanvasY) < 16;

        if (
          tappedSameSpot ||
          relX < 0 ||
          relX > this.vpWidth ||
          relY < 0 ||
          relY > this.vpHeight
        ) {
          this.tappedTooltipPinned = false;
          this.hoverCanvasX = null;
          this.hoverCanvasY = null;
          this.hideTooltip();
        } else {
          this.hoverCanvasX = relX;
          this.hoverCanvasY = relY;
          this.tappedTooltipPinned = true;
          this.lastTooltipKey = '';
          this.renderDirty = true;
          if (this.lastState) {
            this.render(this.lastState);
          }
        }
      }
    };

    vp.addEventListener('pointerup', onPointerEnd);
    vp.addEventListener('pointercancel', onPointerEnd);
    vp.addEventListener('lostpointercapture', onPointerEnd);
    vp.addEventListener('pointerleave', (event: Event) => {
      const e = event as PointerEvent;
      if ((e.pointerType === 'mouse' || !e.pointerType) && !this.dragging && !this.tappedTooltipPinned) {
        this.hoverCanvasX = null;
        this.hoverCanvasY = null;
        this.hideTooltip();
      }
    });
  }

  private refreshCachedPoiSummary(
    storeVersion: number,
    explored: readonly ExploredSectorSnapshot[],
  ): void {
    if (this.cachedStatsVersion === storeVersion) return;
    this.cachedStatsVersion = storeVersion;
    let relicCount = 0;
    let vaultCount = 0;
    const gateMarkers: Array<{ readonly id: string; readonly live: boolean }> = [];
    for (let i = 0; i < explored.length; i++) {
      const markers = explored[i]!.markers;
      for (let j = 0; j < markers.length; j++) {
        const m = markers[j]!;
        if (m.kind === 'relic_shrine') {
          relicCount++;
        } else if (m.kind === 'blueprint_vault') {
          vaultCount++;
        } else if (m.kind === 'relay_gate') {
          gateMarkers.push({ id: m.id, live: m.live });
        }
      }
    }
    this.cachedRelicCount = relicCount;
    this.cachedVaultCount = vaultCount;
    this.cachedGateMarkers = gateMarkers;
  }

  private renderStaticLayer(
    ctx: CanvasRenderingContext2D,
    cssW: number,
    cssH: number,
    dpr: number,
    state: WorldMapRenderState,
    explored: readonly ExploredSectorSnapshot[],
    cx: number,
    cy: number,
    scale: number,
    minWorldX: number,
    maxWorldX: number,
    minWorldZ: number,
    maxWorldZ: number,
  ): void {
    const panX = this.panX;
    const panZ = this.panZ;
    const scratchPt: [number, number] = [0, 0];
    const fastWorldToScreen = (wx: number, wz: number): readonly [number, number] => {
      scratchPt[0] = cx + (wx - panX) * scale;
      scratchPt[1] = cy + (wz - panZ) * scale;
      return scratchPt;
    };

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Deep dark-grid atlas background
    ctx.fillStyle = '#02060f';
    ctx.fillRect(0, 0, cssW, cssH);

    // 1b. Bounded 3.2 km × 3.2 km Checkerboard Quadrants, Neutral Frontier & Central Neutral Nexus
    const rimL = cx + (-1600 - panX) * scale;
    const rimT = cy + (-1600 - panZ) * scale;
    const rimR = cx + (1600 - panX) * scale;
    const rimB = cy + (1600 - panZ) * scale;
    const frNegX = cx + (-95 - panX) * scale;
    const frNegZ = cy + (-95 - panZ) * scale;
    const frPosX = cx + (95 - panX) * scale;
    const frPosZ = cy + (95 - panZ) * scale;
    const nxX = cx - panX * scale;
    const nxY = cy - panZ * scale;

    // Subtle 4-quadrant checkerboard faction washes (NW ◇ WVR, NE ▣ ARC, SW ▲ REC, SE ◎ ARV)
    const quadRects: ReadonlyArray<{
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly fill: string;
      readonly accent: string;
      readonly label: string;
      readonly cx: number;
      readonly cz: number;
    }> = [
      { x: rimL, y: rimT, w: frNegX - rimL, h: frNegZ - rimT, fill: 'rgba(46, 230, 255, 0.065)', accent: 'rgba(46, 230, 255, 0.42)', label: '◇ WEAVERS · NW', cx: -860, cz: -860 },
      { x: frPosX, y: rimT, w: rimR - frPosX, h: frNegZ - rimT, fill: 'rgba(155, 107, 255, 0.065)', accent: 'rgba(155, 107, 255, 0.44)', label: '▣ ARCHITECTS · NE', cx: 860, cz: -860 },
      { x: rimL, y: frPosZ, w: frNegX - rimL, h: rimB - frPosZ, fill: 'rgba(255, 90, 42, 0.065)', accent: 'rgba(255, 90, 42, 0.44)', label: '▲ RECLAIMERS · SW', cx: -860, cz: 860 },
      { x: frPosX, y: frPosZ, w: rimR - frPosX, h: rimB - frPosZ, fill: 'rgba(245, 208, 97, 0.065)', accent: 'rgba(245, 208, 97, 0.44)', label: '◎ ARCHIVISTS · SE', cx: 860, cz: 860 },
    ];
    ctx.font = '700 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < quadRects.length; i++) {
      const q = quadRects[i]!;
      ctx.fillStyle = q.fill;
      ctx.fillRect(q.x, q.y, q.w, q.h);
      const lx = cx + (q.cx - panX) * scale;
      const ly = cy + (q.cz - panZ) * scale;
      if (lx > -120 && lx < cssW + 120 && ly > -40 && ly < cssH + 40) {
        ctx.fillStyle = q.accent;
        ctx.fillText(q.label, lx, ly);
      }
    }

    // Neutral Frontier cross-corridors (|x| <= 95 and |z| <= 95)
    ctx.fillStyle = 'rgba(196, 214, 232, 0.065)';
    ctx.fillRect(frNegX, rimT, frPosX - frNegX, rimB - rimT);
    ctx.fillRect(rimL, frNegZ, rimR - rimL, frPosZ - frNegZ);
    ctx.strokeStyle = 'rgba(208, 224, 240, 0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.strokeRect(frNegX, rimT, frPosX - frNegX, rimB - rimT);
    ctx.strokeRect(rimL, frNegZ, rimR - rimL, frPosZ - frNegZ);
    ctx.setLineDash([]);

    // Bounded 3.2 km × 3.2 km Perimeter Rim frame
    ctx.strokeStyle = 'rgba(255, 86, 102, 0.58)';
    ctx.lineWidth = 2.0;
    ctx.strokeRect(rimL, rimT, rimR - rimL, rimB - rimT);

    // Subtle unexplored sector blueprint grid — batched into 1 single beginPath()/stroke()
    const sxMin = worldToSectorCoord(minWorldX) - 1;
    const sxMax = worldToSectorCoord(maxWorldX) + 1;
    const szMin = worldToSectorCoord(minWorldZ) - 1;
    const szMax = worldToSectorCoord(maxWorldZ) + 1;
    ctx.beginPath();
    for (let sx = sxMin; sx <= sxMax + 1; sx++) {
      const px = cx + ((sx - 0.5) * SECTOR_SIZE - panX) * scale;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
    }
    for (let sz = szMin; sz <= szMax + 1; sz++) {
      const py = cy + ((sz - 0.5) * SECTOR_SIZE - panZ) * scale;
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
    }
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // White-silver Central Neutral Nexus sanctuary ring (200m radius) & 16 Fortified Border Checkpoints
    const nexusPx = 200 * scale;
    ctx.save();
    ctx.beginPath();
    ctx.arc(nxX, nxY, nexusPx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226, 238, 250, 0.11)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 246, 255, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (nexusPx >= 18) {
      ctx.fillStyle = 'rgba(242, 248, 255, 0.85)';
      ctx.font = '700 8.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦ NEXUS', nxX, nxY - Math.min(nexusPx * 0.45, 16));
    }
    ctx.restore();

    const matchModeStatic = state.matchState?.mode ?? null;
    const isCompStatic = matchModeStatic === 'capture_the_flag' || matchModeStatic === 'stock_tournament';
    const showObjectivesStatic = isCompStatic || this.layers.objectives;
    const showTerrainStatic = isCompStatic || this.layers.terrain;

    if (showObjectivesStatic && !isCompStatic) {
      const checkpoints = getBorderCheckpoints();
      for (let i = 0; i < checkpoints.length; i++) {
        const cp = checkpoints[i]!;
        const cpx = cx + (cp.x - panX) * scale;
        const cpy = cy + (cp.z - panZ) * scale;
        if (cpx < -14 || cpx > cssW + 14 || cpy < -14 || cpy > cssH + 14) continue;
        const liveOwner = state.store.getCheckpointOwner(cp.id) ?? cp.factionId;
        const captured = liveOwner !== cp.factionId;
        const ownerColor = FACTION_DEFINITIONS[liveOwner].cssColor;
        const w = cp.axis === 'x' ? 5 : 8;
        const h = cp.axis === 'x' ? 8 : 5;
        if (captured) {
          ctx.beginPath();
          ctx.arc(cpx, cpy, 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = ownerColor;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.fillStyle = ownerColor;
        ctx.strokeStyle = captured ? '#ffffff' : '#040a14';
        ctx.lineWidth = captured ? 1.25 : 1;
        ctx.fillRect(cpx - w * 0.5, cpy - h * 0.5, w, h);
        ctx.strokeRect(cpx - w * 0.5, cpy - h * 0.5, w, h);
      }
    }

    // 2. Explored sectors (biome tint, batched topography, border, coordinate label, rare fault rifts)
    const secPx = SECTOR_SIZE * scale;
    const halfSec = SECTOR_SIZE * 0.5;
    const cellPx = Math.max(3.2, TERRAIN_CELL_SIZE * scale);
    const drawLabels = secPx >= 56;
    for (let i = 0; i < explored.length; i++) {
      const sec = explored[i]!;
      const x0 = cx + (sec.sx * SECTOR_SIZE - halfSec - panX) * scale;
      const y0 = cy + (sec.sz * SECTOR_SIZE - halfSec - panZ) * scale;
      if (x0 + secPx < -10 || x0 > cssW + 10 || y0 + secPx < -10 || y0 > cssH + 10) continue;

      const pal = BIOME_MAP_PALETTE[sec.biomeId];
      ctx.fillStyle = pal.fill;
      ctx.fillRect(x0, y0, secPx, secPx);
      if (showTerrainStatic) {
        drawSectorTopography(ctx, sec, fastWorldToScreen, {
          shadeAlpha: 0.28,
          contourLineWidth: 0.75,
          indexLineWidth: 1.25,
        });
      }
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(x0, y0, secPx, secPx);

      if (showTerrainStatic && sec.riftCells.length > 0) {
        ctx.fillStyle = 'rgba(255, 42, 118, 0.42)';
        const halfCell = cellPx * 0.5;
        for (let r = 0; r < sec.riftCells.length; r++) {
          const cell = sec.riftCells[r]!;
          const px = cx + (cell[0] - panX) * scale;
          const py = cy + (cell[1] - panZ) * scale;
          ctx.fillRect(px - halfCell, py - halfCell, cellPx, cellPx);
        }
      }

      if (drawLabels) {
        ctx.fillStyle = 'rgba(196, 232, 250, 0.34)';
        ctx.font = '600 9px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`[${sec.sx},${sec.sz}]`, x0 + 5, y0 + 4);
      }
    }

    // 3. Cached analytical highway network & octagonal hubs across the full viewport
    drawAnalyticalHighways(
      ctx,
      fastWorldToScreen,
      minWorldX,
      maxWorldX,
      minWorldZ,
      maxWorldZ,
      state.seed,
      {
        lineWidth: Math.max(1.2, Math.min(2.6, 2.2 * scale)),
        hubRadiusPx: Math.max(4.5, Math.min(9.5, 11 * scale)),
      },
    );

    // 3b. Static non-animated terrain POIs (Megastructures, Elastic Bumpers, Bore Tunnels, Landmarks)
    if (showTerrainStatic) {
      const symbolScale = Math.max(0.85, Math.min(1.35, scale * 1.85));
      for (let i = 0; i < explored.length; i++) {
        const sec = explored[i]!;
        const x0 = cx + (sec.sx * SECTOR_SIZE - halfSec - panX) * scale;
        const y0 = cy + (sec.sz * SECTOR_SIZE - halfSec - panZ) * scale;
        if (x0 + secPx < -24 || x0 > cssW + 24 || y0 + secPx < -24 || y0 > cssH + 24) continue;

        const markers = sec.markers;
        for (let j = 0; j < markers.length; j++) {
          const m = markers[j]!;
          if (
            m.kind !== 'megastructure_interior' &&
            m.kind !== 'elastic_bumper' &&
            m.kind !== 'mountain_tunnel' &&
            m.kind !== 'landmark'
          ) {
            continue;
          }
          const mx = cx + (m.x - panX) * scale;
          const my = cy + (m.z - panZ) * scale;
          if (mx < -20 || mx > cssW + 20 || my < -20 || my > cssH + 20) continue;
          if (m.kind === 'megastructure_interior') {
            drawMegastructureSymbol(ctx, mx, my, BIOME_MAP_PALETTE[sec.biomeId].accent, symbolScale);
          } else if (m.kind === 'elastic_bumper') {
            drawElasticBumperSymbol(ctx, mx, my, -(m.yaw ?? 0), symbolScale);
          } else if (m.kind === 'mountain_tunnel') {
            drawMountainTunnelSymbol(ctx, mx, my, -(m.yaw ?? 0), symbolScale);
          } else {
            ctx.save();
            ctx.translate(mx, my);
            ctx.beginPath();
            ctx.moveTo(0, -4.2 * symbolScale);
            ctx.lineTo(3.8 * symbolScale, 3.2 * symbolScale);
            ctx.lineTo(-3.8 * symbolScale, 3.2 * symbolScale);
            ctx.closePath();
            ctx.strokeStyle = 'rgba(210, 245, 255, 0.72)';
            ctx.lineWidth = 1.1;
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    ctx.restore();
  }

  render(state: WorldMapRenderState): void {
    this.lastState = state;
    if (!this.isOpen || !this.canvas || !this.ctx || !this.viewportEl) return;

    if (!this.vpMetricsValid) {
      this.refreshViewportMetrics();
    }
    const cssW = this.vpWidth;
    const cssH = this.vpHeight;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const explored = state.store.getExploredSectors();
    const liveGateMap = indexRelayGateStates(state.gateStates);
    this.refreshCachedPoiSummary(state.store.version, explored);

    const matchMode = state.matchState?.mode ?? null;
    const isCompMap = matchMode === 'capture_the_flag' || matchMode === 'stock_tournament';
    const nextLegendMode: 'open' | 'ctf' | 'tournament' =
      matchMode === 'capture_the_flag'
        ? 'ctf'
        : matchMode === 'stock_tournament'
          ? 'tournament'
          : 'open';

    this.layerBarEl?.classList.toggle('hidden', isCompMap);

    if (this.titleEl) {
      const nextTitle = isCompMap ? 'TACTICAL ARENA MAP' : 'TACTICAL WORLD MAP';
      if (nextTitle !== this.lastTitleText) {
        this.titleEl.textContent = nextTitle;
        this.lastTitleText = nextTitle;
      }
    }

    const layersMask = this.getLayersBitmask();
    const nextLegendSig = `${nextLegendMode}|${isCompMap ? 0 : layersMask}`;
    if (this.legendItemsEl && nextLegendSig !== this.lastLegendSig) {
      this.lastLegendSig = nextLegendSig;
      if (nextLegendMode === 'ctf') {
        this.legendItemsEl.innerHTML = /* html */ `
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#e8fdff;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%);"></span>Cycle</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#24ff9e;clip-path:polygon(50% 0,100% 78%,74% 100%,50% 62%,26% 100%,0 78%);box-shadow:0 0 6px #24ff9e;"></span>Coalition / AI Pilot</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ff4270;background:rgba(255,66,112,0.22);box-shadow:0 0 6px #ff4270;"></span>Arena Border</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:linear-gradient(135deg,#2ee6ff 50%,#ff6e40 50%);border:1.5px solid #ffffff;"></span>Flag Stand / Carrier</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#dceeff;border:1.5px solid #ffffff;transform:rotate(45deg);box-shadow:0 0 6px #dceeff;"></span>Neutral Warden</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="height:2px;background:#2cf6ff;"></span>Highway</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border-left:2px solid #6cf8ff;border-right:2px solid #6cf8ff;background:rgba(4,14,28,0.92);"></span>Bore Tunnel</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:rgba(255,42,118,0.55);"></span>Fault Rift</span>
        `;
      } else if (nextLegendMode === 'tournament') {
        this.legendItemsEl.innerHTML = /* html */ `
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#e8fdff;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%);"></span>Cycle</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#24ff9e;clip-path:polygon(50% 0,100% 78%,74% 100%,50% 62%,26% 100%,0 78%);box-shadow:0 0 6px #24ff9e;"></span>Rival Contender</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ff4270;background:rgba(255,66,112,0.22);box-shadow:0 0 6px #ff4270;"></span>Arena Border</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#dceeff;border:1.5px solid #ffffff;transform:rotate(45deg);box-shadow:0 0 6px #dceeff;"></span>Neutral Warden</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="height:2px;background:#2cf6ff;"></span>Highway</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border-left:2px solid #6cf8ff;border-right:2px solid #6cf8ff;background:rgba(4,14,28,0.92);"></span>Bore Tunnel</span>
          <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:rgba(255,42,118,0.55);"></span>Fault Rift</span>
        `;
      } else {
        this.legendItemsEl.innerHTML = buildOpenWorldLegendHtml(this.layers);
      }
    }

    if (this.statsEl) {
      let nextStatsText: string;
      if (matchMode === 'capture_the_flag' && state.matchState?.war) {
        const arenaSpanM = Math.round((state.matchState.war.arenaHalfExtent ?? 600) * 2);
        let wardenCount = 0;
        for (let i = 0; i < state.actors.length; i++) {
          if (state.actors[i]!.role === 'peacekeeper') wardenCount++;
        }
        nextStatsText = `CAPTURE THE FLAG · ${arenaSpanM}M ARENA · 2 FLAGS · ${wardenCount} WARDENS · ${Math.round(this.zoomPxPerMeter * 100)}%`;
      } else if (matchMode === 'stock_tournament' && state.matchState?.war) {
        const arenaSpanM = Math.round((state.matchState.war.arenaHalfExtent ?? 600) * 2);
        let wardenCount = 0;
        for (let i = 0; i < state.actors.length; i++) {
          if (state.actors[i]!.role === 'peacekeeper') wardenCount++;
        }
        const alive = state.matchState.war.tournament?.alivePilots ?? 1;
        const total = state.matchState.war.tournament?.totalPilots ?? 1;
        nextStatsText = `STOCK TOURNAMENT · ${arenaSpanM}M ARENA · ${alive}/${total} ALIVE · ${wardenCount} WARDENS · ${Math.round(this.zoomPxPerMeter * 100)}%`;
      } else {
        let liveGates = 0;
        for (let i = 0; i < this.cachedGateMarkers.length; i++) {
          const gm = this.cachedGateMarkers[i]!;
          const rt = liveGateMap.get(gm.id);
          if (rt ? rt.live : gm.live) liveGates++;
        }
        const coresTotal = state.sovereignCores?.length ?? 0;
        let coresLib = 0;
        if (state.sovereignCores) {
          for (let i = 0; i < state.sovereignCores.length; i++) {
            if (state.sovereignCores[i]!.liberated) coresLib++;
          }
        }
        const coresText = coresTotal > 0 ? ` · CORES ${coresLib}/${coresTotal}` : '';
        nextStatsText =
          `${explored.length} SECTORS · ${this.cachedRelicCount} RELICS · ${this.cachedVaultCount} VAULTS · ${liveGates} GATES${coresText} · ${Math.round(this.zoomPxPerMeter * 100)}%`;
      }
      if (nextStatsText !== this.lastStatsText) {
        this.statsEl.textContent = nextStatsText;
        this.lastStatsText = nextStatsText;
      }
    }

    const ctx = this.ctx;
    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const scale = this.zoomPxPerMeter;
    const panX = this.panX;
    const panZ = this.panZ;

    const screenToWorld = (sx: number, sy: number): readonly [number, number] => [
      panX + (sx - cx) / scale,
      panZ + (sy - cy) / scale,
    ];

    const minWorldX = panX - (cx + 40) / scale;
    const maxWorldX = panX + (cx + 40) / scale;
    const minWorldZ = panZ - (cy + 40) / scale;
    const maxWorldZ = panZ + (cy + 40) / scale;

    // 1..3. Static atlas layer (offscreen cached; rebuilt ONLY on pan/zoom/resize/seed/store/layer change)
    const nextStaticKey =
      `${panX.toFixed(3)}|${panZ.toFixed(3)}|${scale.toFixed(5)}|${cssW}|${cssH}|${dpr}|${state.seed}|${state.store.version}|${isCompMap ? 'c' : layersMask}`;
    if (this.staticCanvas && this.staticCtx) {
      if (this.staticCanvas.width !== targetW || this.staticCanvas.height !== targetH) {
        this.staticCanvas.width = targetW;
        this.staticCanvas.height = targetH;
        this.staticCacheKey = '';
      }
      if (this.staticCacheKey !== nextStaticKey) {
        this.renderStaticLayer(
          this.staticCtx,
          cssW,
          cssH,
          dpr,
          state,
          explored,
          cx,
          cy,
          scale,
          minWorldX,
          maxWorldX,
          minWorldZ,
          maxWorldZ,
        );
        this.staticCacheKey = nextStaticKey;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.staticCanvas, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else {
      ctx.save();
      this.renderStaticLayer(
        ctx,
        cssW,
        cssH,
        dpr,
        state,
        explored,
        cx,
        cy,
        scale,
        minWorldX,
        maxWorldX,
        minWorldZ,
        maxWorldZ,
      );
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // 4. Dynamic & pulsing POIs (suppressed in competitive arenas; filtered by layer chips in open world)
    const symbolScale = Math.max(0.85, Math.min(1.35, scale * 1.85));
    const secPx = SECTOR_SIZE * scale;
    const halfSec = SECTOR_SIZE * 0.5;
    const showObjectives = isCompMap || this.layers.objectives;
    const showRelics = !isCompMap && this.layers.relics;
    const showGates = !isCompMap && this.layers.gates;
    const showPilots = isCompMap || this.layers.pilots;

    if (!isCompMap) {
      if (showGates || showObjectives || showRelics) {
        for (let i = 0; i < explored.length; i++) {
          const sec = explored[i]!;
          const x0 = cx + (sec.sx * SECTOR_SIZE - halfSec - panX) * scale;
          const y0 = cy + (sec.sz * SECTOR_SIZE - halfSec - panZ) * scale;
          if (x0 + secPx < -24 || x0 > cssW + 24 || y0 + secPx < -24 || y0 > cssH + 24) continue;

          const markers = sec.markers;
          for (let j = 0; j < markers.length; j++) {
            const m = markers[j]!;
            if (
              m.kind === 'megastructure_interior' ||
              m.kind === 'elastic_bumper' ||
              m.kind === 'mountain_tunnel' ||
              m.kind === 'landmark'
            ) {
              continue;
            }
            const mx = cx + (m.x - panX) * scale;
            const my = cy + (m.z - panZ) * scale;
            if (mx < -20 || mx > cssW + 20 || my < -20 || my > cssH + 20) continue;
            if (m.kind === 'relay_gate' && m.factionId) {
              if (!showGates) continue;
              const rt = liveGateMap.get(m.id);
              const live = rt ? rt.live : m.live;
              const dispatching = Boolean(rt?.dispatching);
              drawRelayGateSymbol(
                ctx,
                mx,
                my,
                m.factionId,
                live,
                dispatching,
                state.elapsedSec,
                symbolScale,
                state.lockedTargetId === m.id,
              );
            } else if (m.kind === 'grand_plan_site') {
              if (!showObjectives) continue;
              const gpColor = m.factionId ? FACTION_DEFINITIONS[m.factionId].cssColor : '#ffbe2e';
              drawGrandPlanSymbol(
                ctx,
                mx,
                my,
                gpColor,
                state.elapsedSec,
                symbolScale,
                m.grandPlanStatus !== 'grafted',
              );
            } else if (m.kind === 'relic_shrine') {
              if (!showRelics) continue;
              drawRelicShrineSymbol(
                ctx,
                mx,
                my,
                m.rewardAccentCss ?? '#ff3ea5',
                state.elapsedSec,
                m.live,
                symbolScale,
              );
            } else if (m.kind === 'blueprint_vault') {
              if (!showRelics) continue;
              const facColor = m.factionId ? FACTION_DEFINITIONS[m.factionId].cssColor : '#ffbe2e';
              drawBlueprintVaultSymbol(
                ctx,
                mx,
                my,
                facColor,
                m.rewardAccentCss ?? '#ffbe2e',
                m.live,
                symbolScale,
                state.lockedTargetId === m.id,
              );
            } else if (m.kind === 'regional_centerpiece') {
              if (!showObjectives) continue;
              drawCenterpieceSymbol(
                ctx,
                mx,
                my,
                m.rewardAccentCss ?? '#ff3ea5',
                state.elapsedSec,
                symbolScale * 1.12,
              );
            }
          }
        }
      }

      // 4b. Grid Convergence Sovereign Cores
      if (showObjectives && state.sovereignCores && state.sovereignCores.length > 0) {
        for (let i = 0; i < state.sovereignCores.length; i++) {
          const core = state.sovereignCores[i]!;
          const cxCore = cx + (core.x - panX) * scale;
          const cyCore = cy + (core.z - panZ) * scale;
          if (cxCore < -26 || cxCore > cssW + 26 || cyCore < -26 || cyCore > cssH + 26) continue;
          drawSovereignCoreSymbol(ctx, cxCore, cyCore, core, state.elapsedSec, symbolScale * 1.15);
        }
      }
    }

    // 5. Live autonomous actors (Neutral Wardens always shown in competitive arenas; open-world NPCs toggle with GATES)
    if (isCompMap || showGates) {
      for (let i = 0; i < state.actors.length; i++) {
        const actor = state.actors[i]!;
        if (isCompMap && actor.role !== 'peacekeeper') continue;
        const ax = cx + (actor.x - panX) * scale;
        const ay = cy + (actor.z - panZ) * scale;
        if (ax < -16 || ax > cssW + 16 || ay < -16 || ay > cssH + 16) continue;
        drawActorSymbol(ctx, ax, ay, actor, symbolScale, state.lockedTargetId === actor.id);
      }
    }

    // 5b. Handshake POI ping highlight & Active Faction Signal waypoint + dashed vector line
    const ping = state.store.getPingHighlight(state.elapsedSec);
    if (ping) {
      const pxPing = cx + (ping.x - panX) * scale;
      const pyPing = cy + (ping.z - panZ) * scale;
      if (pxPing >= -24 && pxPing <= cssW + 24 && pyPing >= -24 && pyPing <= cssH + 24) {
        drawPingHighlightRing(ctx, pxPing, pyPing, ping.accentCss, state.elapsedSec, symbolScale * 1.15);
      }
    }

    const px = cx + (state.playerX - panX) * scale;
    const py = cy + (state.playerZ - panZ) * scale;
    const activeSignal = state.store.getActiveSignalWaypoint();
    if (showObjectives && activeSignal) {
      const sigX = cx + (activeSignal.x - panX) * scale;
      const sigY = cy + (activeSignal.z - panZ) * scale;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(255, 190, 46, 0.56)';
      ctx.lineWidth = Math.max(1.25, 1.5 * symbolScale);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(sigX, sigY);
      ctx.stroke();
      ctx.restore();
      if (sigX >= -24 && sigX <= cssW + 24 && sigY >= -24 && sigY <= cssH + 24) {
        drawActiveSignalSymbol(ctx, sigX, sigY, activeSignal.accentCss, state.elapsedSec, symbolScale * 1.12);
      }
    }

    // 5c. Coalition War & Competitive Arena overlays: Arena bounds, CTF flags, Nexus Surge & Checkpoints
    const matchState = state.matchState;
    if (matchState?.war) {
      const arenaHalf = matchState.war.arenaHalfExtent ?? 1600;
      if (arenaHalf < 1599) {
        drawArenaBoundsOverlay(
          ctx,
          (wx, wz) => [cx + (wx - panX) * scale, cy + (wz - panZ) * scale] as const,
          arenaHalf,
          state.elapsedSec,
        );
      }
      if (matchState.war.ctf) {
        for (const flag of [
          matchState.war.ctf.flags.harmonic_pact,
          matchState.war.ctf.flags.iron_concord,
        ]) {
          const stx = cx + (flag.standX - panX) * scale;
          const sty = cy + (flag.standZ - panZ) * scale;
          const fx = cx + (flag.x - panX) * scale;
          const fy = cy + (flag.z - panZ) * scale;
          drawCtfFlagSymbol(ctx, stx, sty, fx, fy, flag, state.elapsedSec, symbolScale * 1.15);
        }
      }
      const surge = matchState.war.nexusSurge;
      if (showObjectives && surge.active) {
        const sxSurge = cx + (surge.x - panX) * scale;
        const sySurge = cy + (surge.z - panZ) * scale;
        drawNexusSurgeOverlay(
          ctx,
          sxSurge,
          sySurge,
          surge.radius * scale,
          surge,
          state.elapsedSec,
          symbolScale * 1.15,
        );
      }
      if (showObjectives) {
        for (let i = 0; i < matchState.war.checkpoints.length; i++) {
          const cp = matchState.war.checkpoints[i]!;
          if (!cp.contested && cp.captureProgress <= 0) continue;
          const cpx = cx + (cp.x - panX) * scale;
          const cpy = cy + (cp.z - panZ) * scale;
          if (cpx < -24 || cpx > cssW + 24 || cpy < -24 || cpy > cssH + 24) continue;
          drawCheckpointCaptureRing(ctx, cpx, cpy, cp, state.elapsedSec, symbolScale * 1.1);
        }
      }
    }

    // 5d. Remote human & autonomous AI pilots with lightweight label de-confliction
    if (showPilots && state.remotePilots && state.remotePilots.length > 0) {
      const placedBoxes: Array<{ readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }> = [];
      const candidateOffsets = [0, 14, -14, 28, -28] as const;
      const baseLabelH = 12;
      const rScaled = 6.2 * symbolScale;

      for (let i = 0; i < state.remotePilots.length; i++) {
        const pilot = state.remotePilots[i]!;
        const rx = cx + (pilot.x - panX) * scale;
        const ry = cy + (pilot.z - panZ) * scale;
        if (rx < -24 || rx > cssW + 24 || ry < -24 || ry > cssH + 24) continue;

        const approxW = Math.max(44, (pilot.name.length + (pilot.isAi ? 5 : 0)) * 6.2 + 8);
        const baseY = ry - rScaled * (pilot.hasCrown || pilot.isWingman ? 1.95 : 1.6);
        let chosenOffY = 0;
        for (let c = 0; c < candidateOffsets.length; c++) {
          const oy = candidateOffsets[c]!;
          const x0 = rx - approxW * 0.5;
          const x1 = rx + approxW * 0.5;
          const y0 = baseY + oy - baseLabelH;
          const y1 = baseY + oy + 1;
          let collides = false;
          for (let b = 0; b < placedBoxes.length; b++) {
            const box = placedBoxes[b]!;
            if (x0 < box.x1 + 3 && x1 > box.x0 - 3 && y0 < box.y1 + 2 && y1 > box.y0 - 2) {
              collides = true;
              break;
            }
          }
          if (!collides) {
            chosenOffY = oy;
            placedBoxes.push({ x0, y0, x1, y1 });
            break;
          }
        }

        drawRemotePilotSymbol(ctx, rx, ry, pilot.yaw, pilot.formId, pilot.name, pilot.isHost, symbolScale, {
          isAi: pilot.isAi,
          factionId: pilot.factionId,
          isWingman: pilot.isWingman,
          hasCrown: pilot.hasCrown,
          elapsedSec: state.elapsedSec,
          labelOffsetY: chosenOffY,
        });
      }
    }

    // 6. Player Cycle chevron + FOV cone
    drawPlayerArrow(ctx, px, py, -state.playerYaw, Math.max(36, 56 * symbolScale), symbolScale);

    // 7. North compass indicator in top-right corner of viewport
    ctx.save();
    ctx.translate(cssW - 24, 24);
    ctx.fillStyle = 'rgba(4, 12, 24, 0.9)';
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8fdff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 0.5);
    ctx.restore();

    ctx.restore();
    this.renderDirty = false;

    // 8. Throttled, 3x3-culled & dirty-checked hover tooltip
    this.updateHoverTooltip(cssW, cssH, screenToWorld, cx, cy, scale, state, liveGateMap);
  }

  /** True when pan, zoom, or viewport resize invalidated the current frame. */
  get isRenderDirty(): boolean {
    return this.renderDirty;
  }

  private updateHoverTooltip(
    cssW: number,
    cssH: number,
    screenToWorld: (sx: number, sy: number) => readonly [number, number],
    cx: number,
    cy: number,
    scale: number,
    state: WorldMapRenderState,
    liveGateMap: Map<string, RelayGateRuntimeState>,
  ): void {
    if (!this.tooltipEl || this.hoverCanvasX === null || this.hoverCanvasY === null) {
      this.hideTooltip();
      return;
    }

    const hx = this.hoverCanvasX;
    const hy = this.hoverCanvasY;
    const panX = this.panX;
    const panZ = this.panZ;
    const matchState = state.matchState;
    const isCompetitiveArena =
      matchState?.mode === 'capture_the_flag' || matchState?.mode === 'stock_tournament';
    const layersMask = isCompetitiveArena ? 31 : this.getLayersBitmask();
    const tooltipKey = `${Math.round(hx)}|${Math.round(hy)}|${panX.toFixed(2)}|${panZ.toFixed(2)}|${scale.toFixed(4)}|${state.store.version}|${layersMask}`;
    const shouldRecompute =
      tooltipKey !== this.lastTooltipKey || state.elapsedSec - this.lastTooltipEvalSec >= 0.2;
    if (!shouldRecompute) {
      return;
    }
    this.lastTooltipKey = tooltipKey;
    this.lastTooltipEvalSec = state.elapsedSec;

    const showPilots = isCompetitiveArena || this.layers.pilots;
    const showObjectives = !isCompetitiveArena && this.layers.objectives;
    const showRelics = !isCompetitiveArena && this.layers.relics;
    const showGates = !isCompetitiveArena && this.layers.gates;
    const showTerrain = !isCompetitiveArena && this.layers.terrain;

    const [wx, wz] = screenToWorld(hx, hy);
    const sx = worldToSectorCoord(wx);
    const sz = worldToSectorCoord(wz);
    const sec: ExploredSectorSnapshot | undefined = state.store.getSector(sx, sz);

    const elevKey = `${Math.round(wx)}|${Math.round(wz)}|${state.seed}`;
    let elevLabel = this.lastElevLabel;
    if (elevKey !== this.lastElevKey) {
      const cursorElev = Math.round(evalBaseTerrainHeight(wx, wz, state.seed));
      elevLabel = cursorElev >= 0 ? `+${cursorElev}M` : `${cursorElev}M`;
      this.lastElevKey = elevKey;
      this.lastElevLabel = elevLabel;
    }

    // Check remote / AI pilots first
    let html = '';
    if (showPilots && state.remotePilots && state.remotePilots.length > 0) {
      for (const pilot of state.remotePilots) {
        const rx = cx + (pilot.x - panX) * scale;
        const ry = cy + (pilot.z - panZ) * scale;
        if (Math.hypot(rx - hx, ry - hy) <= 16) {
          const roleTag = pilot.isAi ? ' [AI]' : pilot.isHost ? ' [HOST]' : ' [CO-OP]';
          const statusTags = [
            pilot.isWingman ? 'ESCORT WINGMAN' : '',
            pilot.hasCrown ? 'CROWN CARRIER' : '',
            pilot.factionId ? FACTION_DEFINITIONS[pilot.factionId].shortCode : '',
          ]
            .filter(Boolean)
            .join(' &middot; ');
          const formLabel = pilot.formId.replace(/_/g, ' ').toUpperCase();
          html =
            `<div style="color:${pilot.hasCrown ? '#ffbe2e' : pilot.accentCss};font-weight:700;">PILOT ${pilot.name}${roleTag}</div>` +
            `<div>FORM: ${formLabel}${statusTags ? ` &middot; ${statusTags}` : ''}${pilot.boosting ? ' &middot; BOOSTING' : ''}</div>` +
            `<div style="color:var(--gvec-text-dim);">X:${Math.round(pilot.x)} Y:${Math.round(pilot.y)} Z:${Math.round(pilot.z)}</div>`;
          break;
        }
      }
    }

    // Check Nexus Conduit Surge & live Border Checkpoints next
    if (!html && showObjectives && matchState?.war.nexusSurge.active) {
      const surge = matchState.war.nexusSurge;
      const sxSurge = cx + (surge.x - panX) * scale;
      const sySurge = cy + (surge.z - panZ) * scale;
      if (Math.hypot(sxSurge - hx, sySurge - hy) <= Math.max(18, surge.radius * scale)) {
        const status = surge.contested
          ? 'CONTESTED'
          : surge.capturingFactionId
            ? `CHARGING (${Math.round(surge.captureProgress * 100)}%) · ${FACTION_DEFINITIONS[surge.capturingFactionId].shortCode}`
            : `ACTIVE · ${Math.ceil(surge.remainingSec)}S REMAINING`;
        html =
          `<div style="color:#ffbe2e;font-weight:700;">⚡ NEXUS CONDUIT SURGE #${surge.surgeNumber}</div>` +
          `<div>${status} · +120 DOMINANCE</div>` +
          `<div style="color:var(--gvec-text-dim);">CENTRAL NEXUS (0, 0) · 45M CAPTURE ZONE</div>`;
      }
    }
    if (!html && showObjectives && matchState?.war.checkpoints.length) {
      for (const cp of matchState.war.checkpoints) {
        const cpx = cx + (cp.x - panX) * scale;
        const cpy = cy + (cp.z - panZ) * scale;
        if (Math.hypot(cpx - hx, cpy - hy) <= 14) {
          const ownerDef = FACTION_DEFINITIONS[cp.ownerFactionId];
          const coalLabel = cp.ownerCoalitionId === 'harmonic_pact' ? 'HARMONIC PACT' : 'IRON CONCORD';
          const capStatus = cp.contested
            ? 'CONTESTED'
            : cp.captureProgress > 0 && cp.capturingFactionId
              ? `CAPTURING ${Math.round(cp.captureProgress * 100)}% (${FACTION_DEFINITIONS[cp.capturingFactionId].shortCode})`
              : cp.ownerFactionId !== cp.homeFactionId
                ? `CAPTURED FROM ${FACTION_DEFINITIONS[cp.homeFactionId].shortCode}`
                : 'FORTIFIED';
          html =
            `<div style="color:${ownerDef.cssColor};font-weight:700;">BORDER CHECKPOINT &middot; ${ownerDef.shortCode}</div>` +
            `<div>OWNER: <span style="color:${ownerDef.cssColor};">${ownerDef.displayName.toUpperCase()}</span> (${coalLabel})</div>` +
            `<div style="color:var(--gvec-text-dim);">${capStatus} &middot; X:${Math.round(cp.x)} Z:${Math.round(cp.z)}</div>`;
          break;
        }
      }
    }

    // Check active Faction Signal waypoint next
    const activeSig = showObjectives ? state.store.getActiveSignalWaypoint() : null;
    if (!html && activeSig) {
      const sgx = cx + (activeSig.x - panX) * scale;
      const sgy = cy + (activeSig.z - panZ) * scale;
      if (Math.hypot(sgx - hx, sgy - hy) <= 17) {
        const def = FACTION_DEFINITIONS[activeSig.factionId];
        html =
          `<div style="color:#ffbe2e;font-weight:700;">ACTIVE SIGNAL &middot; ${activeSig.title}</div>` +
          `<div>${activeSig.objectiveText}</div>` +
          `<div style="color:${def.cssColor};">${def.displayName.toUpperCase()} &middot; X:${Math.round(activeSig.x)} Z:${Math.round(activeSig.z)}</div>`;
      }
    }

    // Check Grid Convergence Sovereign Cores next
    if (!html && showObjectives && state.sovereignCores && state.sovereignCores.length > 0) {
      for (const core of state.sovereignCores) {
        const gx = cx + (core.x - panX) * scale;
        const gy = cy + (core.z - panZ) * scale;
        if (Math.hypot(gx - hx, gy - hy) <= 18) {
          const status = core.liberated
            ? 'LIBERATED BEACON'
            : core.phase === 'exposed'
              ? `EXPOSED · ${Math.ceil(core.hp)}/${core.maxHp} HP`
              : `SHIELDED · ${core.activePylons}/${core.totalPylons} PYLONS`;
          const statusColor = core.liberated
            ? '#2cf6ff'
            : core.phase === 'exposed'
              ? '#ff3a5c'
              : '#ffd25a';
          html =
            `<div style="color:${core.liberated ? '#2cf6ff' : core.accentCss};font-weight:700;">${core.name} &middot; ${core.liberated ? 'LIBERATED' : 'SOVEREIGN CORE'}</div>` +
            `<div>STATUS: <span style="color:${statusColor};font-weight:700;">${status}</span></div>` +
            `<div style="color:var(--gvec-text-dim);">${core.regionName.toUpperCase()} [${core.sx}, ${core.sz}] &middot; ${core.tacticalHint}</div>`;
          break;
        }
      }
    }

    // Restrict sector marker proximity scan to the hovered sector and its 3x3 immediate neighbors
    for (let dsx = -1; dsx <= 1 && !html; dsx++) {
      for (let dsz = -1; dsz <= 1 && !html; dsz++) {
        const s = state.store.getSector(sx + dsx, sz + dsz);
        if (!s) continue;
        for (const m of s.markers) {
          const gx = cx + (m.x - panX) * scale;
          const gy = cy + (m.z - panZ) * scale;
          if (m.kind === 'relic_shrine' && showRelics) {
            if (Math.hypot(gx - hx, gy - hy) <= 15) {
              const accent = m.rewardAccentCss ?? '#ff3ea5';
              const status = m.live ? 'UNCLAIMED · APPROACH TO ABSORB' : 'ABSORBED';
              const statusColor = m.live ? accent : '#9bb2c4';
              html =
                `<div style="color:${accent};font-weight:700;">RELIC SHRINE &middot; ${m.rewardFormLabel ?? 'FORM BLUEPRINT'}</div>` +
                `<div>STATUS: <span style="color:${statusColor};font-weight:700;">${status}</span></div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'blueprint_vault' && showRelics) {
            if (Math.hypot(gx - hx, gy - hy) <= 15) {
              const def = m.factionId ? FACTION_DEFINITIONS[m.factionId] : undefined;
              const accent = m.rewardAccentCss ?? '#ffbe2e';
              const status = m.live ? 'ARMORED · GUARDED BY RELAY GATE' : 'BREACHED';
              const statusColor = m.live ? '#ffbe2e' : '#9bb2c4';
              html =
                `<div style="color:${def?.cssColor ?? accent};font-weight:700;">${m.label} &middot; ${m.rewardFormLabel ?? 'FORM'}</div>` +
                `<div>STATUS: <span style="color:${statusColor};font-weight:700;">${status}</span></div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'grand_plan_site' && showObjectives) {
            if (Math.hypot(gx - hx, gy - hy) <= 15) {
              const def = m.factionId ? FACTION_DEFINITIONS[m.factionId] : undefined;
              const accent = def?.cssColor ?? '#ffbe2e';
              const detail =
                m.grandPlanStatus === 'grafted'
                  ? `${m.graftKindLabel ?? 'CROSS-FACTION GRAFT'} · ${def?.displayName.toUpperCase() ?? 'FACTION'}`
                  : `${m.topologyLabel ?? 'MEGASTRUCTURE'} · ACTIVE CONSTRUCTION`;
              html =
                `<div style="color:${accent};font-weight:700;">${m.label}</div>` +
                `<div>${detail}</div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'relay_gate' && m.factionId && showGates) {
            if (Math.hypot(gx - hx, gy - hy) <= 14) {
              const def = FACTION_DEFINITIONS[m.factionId];
              const rt = liveGateMap.get(m.id);
              const live = rt ? rt.live : m.live;
              const status = !live
                ? 'SILENCED'
                : rt?.dispatching
                  ? 'DISPATCHING ENFORCER'
                  : (rt?.cooldownRemaining ?? 0) > 0
                    ? `SUPPRESSED (${Math.ceil(rt!.cooldownRemaining)}S)`
                    : 'ACTIVE';
              const statusColor = !live ? '#9bb2c4' : rt?.dispatching ? '#ff3a5c' : def.cssColor;
              html =
                `<div style="color:${def.cssColor};font-weight:700;">${def.displayName.toUpperCase()} RELAY GATE</div>` +
                `<div>STATUS: <span style="color:${statusColor};font-weight:700;">${status}</span></div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'elastic_bumper' && showTerrain) {
            if (Math.hypot(gx - hx, gy - hy) <= 14) {
              html =
                `<div style="color:#24ff9e;font-weight:700;">KINETIC ELASTIC REPULSE BUMPER</div>` +
                `<div>IMPACT SLINGSHOT &middot; ZERO-ENERGY OVERSPEED</div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'mountain_tunnel' && showTerrain) {
            if (Math.hypot(gx - hx, gy - hy) <= 15) {
              const lenTxt = m.tunnelLength ? `${m.tunnelLength}M BORE PASSAGE` : 'MOUNTAIN BORE PASSAGE';
              html =
                `<div style="color:#6cf8ff;font-weight:700;">${m.label}</div>` +
                `<div>${lenTxt} &middot; 24M &times; 15M CLEAR VAULT</div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'regional_centerpiece' && showTerrain) {
            if (Math.hypot(gx - hx, gy - hy) <= 17) {
              const accent = m.rewardAccentCss ?? '#ff3ea5';
              const peakTxt = m.centerpiecePeakM ? `PEAK +${m.centerpiecePeakM}M` : 'COLOSSAL MONUMENT';
              html =
                `<div style="color:${accent};font-weight:700;">${m.label}</div>` +
                `<div>${m.centerpieceKindLabel ?? 'REGIONAL CENTERPIECE'} &middot; ${peakTxt}</div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          } else if (m.kind === 'megastructure_interior' && showTerrain) {
            if (Math.hypot(gx - hx, gy - hy) <= 15) {
              const pal = BIOME_MAP_PALETTE[s.biomeId];
              const vaultTxt = m.vaultLabel ? `VAULT: ${m.vaultLabel}` : 'ENTERABLE INTERIOR';
              const circTxt = m.circulationLabel ? ` &middot; ${m.circulationLabel}` : '';
              html =
                `<div style="color:${pal.accent};font-weight:700;">${m.label}</div>` +
                `<div>${vaultTxt}${circTxt}</div>` +
                `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
              break;
            }
          }
        }
      }
    }

    if (!html && sec) {
      const pal = BIOME_MAP_PALETTE[sec.biomeId];
      const def = FACTION_DEFINITIONS[sec.ownerFaction];
      const zoneLabel = DISTRICT_ZONE_LABELS[sec.zoneKind];
      html =
        `<div style="color:${pal.accent};font-weight:700;">${pal.displayName} [${sec.sx}, ${sec.sz}] &middot; ${zoneLabel}</div>` +
        `<div>OWNER: <span style="color:${def.cssColor};">${def.displayName.toUpperCase()}</span> &middot; PEAK:+${Math.round(sec.peakElevation)}M</div>` +
        `<div style="color:var(--gvec-text-dim);">X:${Math.round(wx)} Z:${Math.round(wz)} &middot; ELEV: ${elevLabel} &middot; RIFTS:${sec.riftCells.length}</div>`;
    }

    if (!html) {
      this.tappedTooltipPinned = false;
      this.hideTooltip();
      return;
    }

    if (html !== this.lastTooltipHtml) {
      this.tooltipEl.innerHTML = html;
      this.lastTooltipHtml = html;
    }
    if (!this.lastTooltipVisible) {
      this.tooltipEl.classList.add('visible');
      this.lastTooltipVisible = true;
    }
    const left = Math.round(Math.min(cssW - 220, Math.max(8, hx + 14)));
    const top = Math.round(Math.min(cssH - 68, Math.max(8, hy + 14)));
    if (left !== this.lastTooltipLeft) {
      this.tooltipEl.style.left = `${left}px`;
      this.lastTooltipLeft = left;
    }
    if (top !== this.lastTooltipTop) {
      this.tooltipEl.style.top = `${top}px`;
      this.lastTooltipTop = top;
    }
  }

  override dispose(): void {
    this.cancelScheduledRender();
    this.resetPointerInteractionState();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    super.dispose();
  }
}
