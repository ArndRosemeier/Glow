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
  drawBlueprintVaultSymbol,
  drawCenterpieceSymbol,
  drawElasticBumperSymbol,
  drawGrandPlanSymbol,
  drawLightRunCircuitOverlay,
  drawMegastructureSymbol,
  drawMountainTunnelSymbol,
  drawPingHighlightRing,
  drawPlayerArrow,
  drawPrismCrownSymbol,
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

export interface WorldMapModalCallbacks {
  onClose?: () => void;
  onUiInteract?: () => void;
}

const WORLD_MAP_STYLE_ID = 'glow-world-map-modal-styles';
const MIN_ZOOM_PX_PER_M = 0.22;
const MAX_ZOOM_PX_PER_M = 1.45;
const DEFAULT_ZOOM_PX_PER_M = 0.52;

const WORLD_MAP_CSS = /* css */ `
.glow-worldmap-panel {
  width: min(980px, 92vw);
  height: min(680px, 86vh);
  padding: 16px 22px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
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
.glow-worldmap-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  border: 1px solid rgba(44, 246, 255, 0.28);
  background: #02060f;
  overflow: hidden;
  cursor: grab;
}
.glow-worldmap-viewport.dragging {
  cursor: grabbing;
}
.glow-worldmap-canvas {
  width: 100%;
  height: 100%;
  display: block;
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
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 7px 12px;
  background: rgba(6, 14, 28, 0.72);
  border: 1px solid rgba(44, 246, 255, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.11em;
  color: rgba(206, 234, 248, 0.84);
  text-transform: uppercase;
}
.glow-worldmap-legend-items {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.glow-worldmap-key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.glow-worldmap-swatch {
  width: 8px;
  height: 8px;
  display: inline-block;
  flex-shrink: 0;
}
`;

/**
 * Full-screen interactive Tactical World Map modal (`M` key).
 * Adheres strictly to the Glow Vector UI Design Language (`.gvec-backdrop` + `.gvec-panel`),
 * isolates mouse-wheel zoom from `CameraRig`, supports drag-panning, `CENTER ON CYCLE`,
 * sector & Relay Gate hover tooltips, and a crisp vector legend strip.
 */
export class WorldMapModal extends BaseModal {
  private readonly viewportEl: HTMLDivElement | null = null;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly ctx: CanvasRenderingContext2D | null = null;
  private readonly tooltipEl: HTMLDivElement | null = null;
  private readonly statsEl: HTMLSpanElement | null = null;
  private readonly callbacks: WorldMapModalCallbacks;

  private panX = 0;
  private panZ = 0;
  private zoomPxPerMeter = DEFAULT_ZOOM_PX_PER_M;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragPanX = 0;
  private dragPanZ = 0;
  private hoverCanvasX: number | null = null;
  private hoverCanvasY: number | null = null;
  private lastState: WorldMapRenderState | null = null;

  constructor(container: HTMLElement | null, callbacks: WorldMapModalCallbacks = {}) {
    super();
    this.callbacks = callbacks;

    const backdrop = this.mountModal(container, {
      ref: 'worldMapModal',
      styles: [[WORLD_MAP_STYLE_ID, WORLD_MAP_CSS]],
      bindCloseButtons: true,
      onUiInteract: callbacks.onUiInteract,
      onBeforeClose: () => {
        this.dragging = false;
        this.viewportEl?.classList.remove('dragging');
        this.tooltipEl?.classList.remove('visible');
      },
      onClose: callbacks.onClose,
      markup: /* html */ `
      <div class="gvec-panel glow-worldmap-panel">
        <div class="glow-worldmap-head">
          <div style="min-width:0;">
            <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.26em;text-shadow:0 0 18px rgba(44,246,255,0.45);">TACTICAL WORLD MAP</div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.11em;color:var(--gvec-text-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              PAN / ZOOM &middot; <span data-ref="mapStats">0 SECTORS</span>
            </div>
          </div>
          <div class="glow-worldmap-controls">
            <button type="button" class="gvec-icon-btn" data-action="zoomOut" title="Zoom Out">&minus;</button>
            <button type="button" class="gvec-icon-btn" data-action="zoomIn" title="Zoom In">+</button>
            <button type="button" class="gvec-icon-btn" data-action="center">CENTER ON CYCLE</button>
            <button type="button" class="gvec-icon-btn" data-action="close">M / ESC &#10005;</button>
          </div>
        </div>

        <div class="glow-worldmap-viewport" data-ref="viewport">
          <canvas class="glow-worldmap-canvas"></canvas>
          <div class="glow-worldmap-tooltip" data-ref="tooltip"></div>
        </div>

        <div class="glow-worldmap-legend">
          <div class="glow-worldmap-legend-items">
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#e8fdff;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%);"></span>Cycle</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#24ff9e;clip-path:polygon(50% 0,100% 78%,74% 100%,50% 62%,26% 100%,0 78%);box-shadow:0 0 6px #24ff9e;"></span>Co-Op / AI Pilot</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #2cf6ff;border-radius:50%;background:rgba(4,14,28,0.92);"></span>Light-Run CP</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ffbe2e;clip-path:polygon(10% 85%,5% 25%,34% 55%,50% 10%,66% 55%,95% 25%,90% 85%);box-shadow:0 0 6px #ffbe2e;"></span>Prism Crown</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="height:2px;background:#2cf6ff;"></span>Highway</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="height:3px;background:#dcfdff;box-shadow:0 0 6px #2cf6ff;"></span>Viaduct</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #2cf6ff;transform:rotate(45deg);"></span>Active Gate</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #2cf6ff;clip-path:polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%);background:rgba(44,246,255,0.22);"></span>Megastructure</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ffbe2e;clip-path:polygon(50% 0,65% 35%,100% 50%,65% 65%,50% 100%,35% 65%,0 50%,35% 35%);"></span>Grand Plan</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ff3ea5;clip-path:polygon(50% 0,72% 28%,100% 50%,72% 72%,50% 100%,28% 72%,0 50%,28% 28%);box-shadow:0 0 6px #ff3ea5;"></span>Relic Shrine</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ffbe2e;background:rgba(255,190,46,0.28);clip-path:polygon(22% 0,78% 0,100% 22%,100% 78%,78% 100%,22% 100%,0 78%,0 22%);"></span>Blueprint Vault</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:rgba(255,58,92,0.5);border:1.5px solid #ff3a5c;border-radius:50%;"></span>Dispatching</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1px solid rgba(148,176,198,0.6);transform:rotate(45deg);"></span>Silenced Gate</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:rgba(255,42,118,0.55);"></span>Fault Rift</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#24ff9e;clip-path:polygon(50% 10%,100% 65%,82% 95%,50% 55%,18% 95%,0 65%);box-shadow:0 0 6px #24ff9e;"></span>Elastic Bumper</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border-left:2px solid #6cf8ff;border-right:2px solid #6cf8ff;background:rgba(4,14,28,0.92);"></span>Bore Tunnel</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ff3ea5;border-radius:50%;background:radial-gradient(circle,#ffffff 26%,rgba(5,10,22,0.92) 48%);box-shadow:0 0 6px #ff3ea5;"></span>Centerpiece</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ffbe2e;background:#2cf6ff;transform:rotate(45deg);box-shadow:0 0 6px #ffbe2e;"></span>Signal</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ff3a5c;clip-path:polygon(50% 0,100% 100%,0 100%);"></span>Enforcer</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="background:#ff942e;"></span>Harvester</span>
            <span class="glow-worldmap-key"><span class="glow-worldmap-swatch" style="border:1.5px solid #ff3ea5;transform:rotate(45deg);"></span>Builder</span>
          </div>
          <span style="color:var(--gvec-cyan);font-weight:700;">NORTH-UP ATLAS</span>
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

    this.bindEvents();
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
    if (this.isOpen && this.lastState) {
      this.render(this.lastState);
    }
  }

  setZoom(pxPerMeter: number): void {
    this.zoomPxPerMeter = Math.max(MIN_ZOOM_PX_PER_M, Math.min(MAX_ZOOM_PX_PER_M, pxPerMeter));
  }

  getZoom(): number {
    return this.zoomPxPerMeter;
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
        if (this.lastState) this.render(this.lastState);
      },
      { passive: false },
    );

    root.querySelector('[data-action="center"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      if (this.lastState) {
        this.centerOn(this.lastState.playerX, this.lastState.playerZ);
      }
    });
    root.querySelector('[data-action="zoomIn"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setZoom(this.zoomPxPerMeter * 1.22);
      if (this.lastState) this.render(this.lastState);
    });
    root.querySelector('[data-action="zoomOut"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setZoom(this.zoomPxPerMeter / 1.22);
      if (this.lastState) this.render(this.lastState);
    });

    const vp = this.viewportEl;
    if (!vp) return;

    vp.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragPanX = this.panX;
      this.dragPanZ = this.panZ;
      vp.classList.add('dragging');
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isOpen) return;
      if (this.dragging) {
        const dxPx = e.clientX - this.dragStartX;
        const dyPx = e.clientY - this.dragStartY;
        this.panX = this.dragPanX - dxPx / this.zoomPxPerMeter;
        this.panZ = this.dragPanZ - dyPx / this.zoomPxPerMeter;
        if (this.lastState) this.render(this.lastState);
      }
      const rect = vp.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        this.hoverCanvasX = e.clientX - rect.left;
        this.hoverCanvasY = e.clientY - rect.top;
      } else {
        this.hoverCanvasX = null;
        this.hoverCanvasY = null;
        if (this.tooltipEl) this.tooltipEl.classList.remove('visible');
      }
    });

    window.addEventListener('mouseup', () => {
      if (!this.dragging) return;
      this.dragging = false;
      vp.classList.remove('dragging');
    });
  }

  render(state: WorldMapRenderState): void {
    this.lastState = state;
    if (!this.isOpen || !this.canvas || !this.ctx || !this.viewportEl) return;

    const rect = this.viewportEl.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const explored = state.store.getExploredSectors();
    let liveGates = 0;
    let silencedGates = 0;
    let megaCount = 0;
    let grandPlanCount = 0;
    let relicCount = 0;
    let vaultCount = 0;
    const liveGateMap = indexRelayGateStates(state.gateStates);
    for (const sec of explored) {
      for (const m of sec.markers) {
        if (m.kind === 'megastructure_interior') {
          megaCount++;
          continue;
        }
        if (m.kind === 'grand_plan_site') {
          grandPlanCount++;
          continue;
        }
        if (m.kind === 'relic_shrine') {
          relicCount++;
          continue;
        }
        if (m.kind === 'blueprint_vault') {
          vaultCount++;
          continue;
        }
        if (m.kind !== 'relay_gate') continue;
        const rt = liveGateMap.get(m.id);
        if (rt ? rt.live : m.live) liveGates++;
        else silencedGates++;
      }
    }
    if (this.statsEl) {
      const coresTotal = state.sovereignCores?.length ?? 0;
      const coresLib = state.sovereignCores
        ? state.sovereignCores.filter((c) => c.liberated).length
        : 0;
      const coresText = coresTotal > 0 ? ` · CORES ${coresLib}/${coresTotal}` : '';
      this.statsEl.textContent =
        `${explored.length} SECTORS · ${megaCount} HALLS · ${relicCount} RELICS · ${vaultCount} VAULTS · ${grandPlanCount} GRAND PLANS · ${liveGates} GATES · ${silencedGates} SILENCED${coresText} · ${Math.round(this.zoomPxPerMeter * 100)}%`;
    }

    const ctx = this.ctx;
    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const scale = this.zoomPxPerMeter;

    const worldToScreen = (wx: number, wz: number): readonly [number, number] => [
      cx + (wx - this.panX) * scale,
      cy + (wz - this.panZ) * scale,
    ];
    const screenToWorld = (sx: number, sy: number): readonly [number, number] => [
      this.panX + (sx - cx) / scale,
      this.panZ + (sy - cy) / scale,
    ];

    const minWorldX = this.panX - (cx + 40) / scale;
    const maxWorldX = this.panX + (cx + 40) / scale;
    const minWorldZ = this.panZ - (cy + 40) / scale;
    const maxWorldZ = this.panZ + (cy + 40) / scale;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Deep dark-grid atlas background
    ctx.fillStyle = '#02060f';
    ctx.fillRect(0, 0, cssW, cssH);

    // 1b. Bounded 3.2 km × 3.2 km Checkerboard Quadrants, Neutral Frontier & Central Neutral Nexus
    const [rimL, rimT] = worldToScreen(-1600, -1600);
    const [rimR, rimB] = worldToScreen(1600, 1600);
    const [frNegX, frNegZ] = worldToScreen(-95, -95);
    const [frPosX, frPosZ] = worldToScreen(95, 95);
    const [nxX, nxY] = worldToScreen(0, 0);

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
    for (const q of quadRects) {
      ctx.fillStyle = q.fill;
      ctx.fillRect(q.x, q.y, q.w, q.h);
      const [lx, ly] = worldToScreen(q.cx, q.cz);
      if (lx > -120 && lx < cssW + 120 && ly > -40 && ly < cssH + 40) {
        ctx.fillStyle = q.accent;
        ctx.font = '700 10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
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

    // Subtle unexplored sector blueprint grid
    const sxMin = worldToSectorCoord(minWorldX) - 1;
    const sxMax = worldToSectorCoord(maxWorldX) + 1;
    const szMin = worldToSectorCoord(minWorldZ) - 1;
    const szMax = worldToSectorCoord(maxWorldZ) + 1;
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let sx = sxMin; sx <= sxMax + 1; sx++) {
      const [px] = worldToScreen((sx - 0.5) * SECTOR_SIZE, this.panZ);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
      ctx.stroke();
    }
    for (let sz = szMin; sz <= szMax + 1; sz++) {
      const [, py] = worldToScreen(this.panX, (sz - 0.5) * SECTOR_SIZE);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
      ctx.stroke();
    }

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

    const checkpoints = getBorderCheckpoints();
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = checkpoints[i]!;
      const [cpx, cpy] = worldToScreen(cp.x, cp.z);
      if (cpx < -12 || cpx > cssW + 12 || cpy < -12 || cpy > cssH + 12) continue;
      const col = FACTION_DEFINITIONS[cp.factionId].cssColor;
      ctx.save();
      ctx.translate(cpx, cpy);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#040a14';
      ctx.lineWidth = 1;
      const w = cp.axis === 'x' ? 4 : 7;
      const h = cp.axis === 'x' ? 7 : 4;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }

    // 2. Explored sectors (biome tint, border, coordinate label, rare fault rifts)
    const secPx = SECTOR_SIZE * scale;
    const halfSec = SECTOR_SIZE * 0.5;
    for (const sec of explored) {
      const [x0, y0] = worldToScreen(sec.sx * SECTOR_SIZE - halfSec, sec.sz * SECTOR_SIZE - halfSec);
      if (x0 + secPx < -10 || x0 > cssW + 10 || y0 + secPx < -10 || y0 > cssH + 10) continue;

      const pal = BIOME_MAP_PALETTE[sec.biomeId];
      ctx.fillStyle = pal.fill;
      ctx.fillRect(x0, y0, secPx, secPx);
      drawSectorTopography(ctx, sec, worldToScreen, {
        shadeAlpha: 0.28,
        contourLineWidth: 0.75,
        indexLineWidth: 1.25,
      });
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(x0, y0, secPx, secPx);

      if (sec.riftCells.length > 0) {
        const cellPx = Math.max(3.2, TERRAIN_CELL_SIZE * scale);
        ctx.fillStyle = 'rgba(255, 42, 118, 0.42)';
        for (const [rx, rz] of sec.riftCells) {
          const [px, py] = worldToScreen(rx, rz);
          ctx.fillRect(px - cellPx * 0.5, py - cellPx * 0.5, cellPx, cellPx);
        }
      }

      if (secPx >= 56) {
        ctx.fillStyle = 'rgba(196, 232, 250, 0.34)';
        ctx.font = '600 9px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`[${sec.sx},${sec.sz}]`, x0 + 5, y0 + 4);
      }
    }

    // 3. Analytical highway network & octagonal hubs across the full viewport
    drawAnalyticalHighways(
      ctx,
      worldToScreen,
      minWorldX,
      maxWorldX,
      minWorldZ,
      maxWorldZ,
      state.seed,
      {
        lineWidth: Math.max(1.2, Math.min(2.6, 2.2 * scale)),
        hubRadiusPx: Math.max(4.5, Math.min(9.5, 11 * scale)),
        stepMeters: 26,
      },
    );

    // 4. Relay Gates, Relic Shrines, Blueprint Vaults, Grand Plans & landmarks
    const symbolScale = Math.max(0.85, Math.min(1.35, scale * 1.85));
    for (const sec of explored) {
      for (const m of sec.markers) {
        const [mx, my] = worldToScreen(m.x, m.z);
        if (mx < -20 || mx > cssW + 20 || my < -20 || my > cssH + 20) continue;
        if (m.kind === 'relay_gate' && m.factionId) {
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
        } else if (m.kind === 'megastructure_interior') {
          drawMegastructureSymbol(ctx, mx, my, BIOME_MAP_PALETTE[sec.biomeId].accent, symbolScale);
        } else if (m.kind === 'grand_plan_site') {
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
        } else if (m.kind === 'elastic_bumper') {
          drawElasticBumperSymbol(ctx, mx, my, -(m.yaw ?? 0), symbolScale);
        } else if (m.kind === 'mountain_tunnel') {
          drawMountainTunnelSymbol(ctx, mx, my, -(m.yaw ?? 0), symbolScale);
        } else if (m.kind === 'regional_centerpiece') {
          drawCenterpieceSymbol(
            ctx,
            mx,
            my,
            m.rewardAccentCss ?? '#ff3ea5',
            state.elapsedSec,
            symbolScale * 1.12,
          );
        } else if (m.kind === 'landmark') {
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

    // 4b. Grid Convergence Sovereign Cores (always visible across the atlas as campaign anchors)
    if (state.sovereignCores && state.sovereignCores.length > 0) {
      for (const core of state.sovereignCores) {
        const [cxCore, cyCore] = worldToScreen(core.x, core.z);
        if (cxCore < -26 || cxCore > cssW + 26 || cyCore < -26 || cyCore > cssH + 26) continue;
        drawSovereignCoreSymbol(ctx, cxCore, cyCore, core, state.elapsedSec, symbolScale * 1.15);
      }
    }

    // 5. Live autonomous actors
    for (const actor of state.actors) {
      const [ax, ay] = worldToScreen(actor.x, actor.z);
      if (ax < -16 || ax > cssW + 16 || ay < -16 || ay > cssH + 16) continue;
      drawActorSymbol(ctx, ax, ay, actor, symbolScale, state.lockedTargetId === actor.id);
    }

    // 5b. Handshake POI ping highlight & Active Faction Signal waypoint + dashed vector line
    const ping = state.store.getPingHighlight(state.elapsedSec);
    if (ping) {
      const [pxPing, pyPing] = worldToScreen(ping.x, ping.z);
      if (pxPing >= -24 && pxPing <= cssW + 24 && pyPing >= -24 && pyPing <= cssH + 24) {
        drawPingHighlightRing(ctx, pxPing, pyPing, ping.accentCss, state.elapsedSec, symbolScale * 1.15);
      }
    }

    const [px, py] = worldToScreen(state.playerX, state.playerZ);
    const activeSignal = state.store.getActiveSignalWaypoint();
    if (activeSignal) {
      const [sigX, sigY] = worldToScreen(activeSignal.x, activeSignal.z);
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

    // 5c. Match Mode overlays: Light-Run 9-CP circuit & Prism Crown golden beacon
    const matchState = state.matchState;
    if (matchState?.mode === 'light_run' && matchState.lightRun) {
      const localId = state.localPilotId ?? 0;
      const localRacer = matchState.lightRun.racers.find((r) => r.pilotId === localId);
      const nextIdx = localRacer ? localRacer.checkpointIndex : 0;
      drawLightRunCircuitOverlay(
        ctx,
        matchState.lightRun.checkpoints,
        nextIdx,
        worldToScreen,
        state.elapsedSec,
        { scale: symbolScale * 1.15 },
      );
    } else if (matchState?.mode === 'prism_crown' && matchState.prismCrown) {
      const [crownX, crownY] = worldToScreen(matchState.prismCrown.x, matchState.prismCrown.z);
      if (crownX >= -28 && crownX <= cssW + 28 && crownY >= -28 && crownY <= cssH + 28) {
        drawPrismCrownSymbol(
          ctx,
          crownX,
          crownY,
          state.elapsedSec,
          symbolScale * 1.18,
          matchState.prismCrown.carrierId !== null,
        );
      }
    }

    // 5d. Remote human & autonomous AI pilots (directional winged chevrons + [AI]/wingman/crown halos)
    if (state.remotePilots && state.remotePilots.length > 0) {
      for (const pilot of state.remotePilots) {
        const [rx, ry] = worldToScreen(pilot.x, pilot.z);
        if (rx < -24 || rx > cssW + 24 || ry < -24 || ry > cssH + 24) continue;
        drawRemotePilotSymbol(ctx, rx, ry, pilot.yaw, pilot.formId, pilot.name, pilot.isHost, symbolScale, {
          isAi: pilot.isAi,
          factionId: pilot.factionId,
          isWingman: pilot.isWingman,
          hasCrown: pilot.hasCrown,
          elapsedSec: state.elapsedSec,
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

    // 8. Hover tooltip for Remote/AI Pilots, Match Objectives, Active Signal, Relic Shrines, Blueprint Vaults, Relay Gates, Grand Plans, Bumpers & Megastructures
    this.updateHoverTooltip(cssW, cssH, screenToWorld, worldToScreen, state, liveGateMap);
  }

  private updateHoverTooltip(
    cssW: number,
    cssH: number,
    screenToWorld: (sx: number, sy: number) => readonly [number, number],
    worldToScreen: (wx: number, wz: number) => readonly [number, number],
    state: WorldMapRenderState,
    liveGateMap: Map<string, RelayGateRuntimeState>,
  ): void {
    if (!this.tooltipEl || this.hoverCanvasX === null || this.hoverCanvasY === null) {
      this.tooltipEl?.classList.remove('visible');
      return;
    }

    const hx = this.hoverCanvasX;
    const hy = this.hoverCanvasY;
    const [wx, wz] = screenToWorld(hx, hy);
    const sx = worldToSectorCoord(wx);
    const sz = worldToSectorCoord(wz);
    const sec: ExploredSectorSnapshot | undefined = state.store.getSector(sx, sz);
    const cursorElev = Math.round(evalBaseTerrainHeight(wx, wz, state.seed));
    const elevLabel = cursorElev >= 0 ? `+${cursorElev}M` : `${cursorElev}M`;

    // Check remote / AI pilots first
    let html = '';
    if (state.remotePilots && state.remotePilots.length > 0) {
      for (const pilot of state.remotePilots) {
        const [rx, ry] = worldToScreen(pilot.x, pilot.z);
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

    // Check Prism Crown & Light-Run Checkpoints next
    const matchState = state.matchState;
    if (!html && matchState?.mode === 'prism_crown' && matchState.prismCrown) {
      const pc = matchState.prismCrown;
      const [cxPos, cyPos] = worldToScreen(pc.x, pc.z);
      if (Math.hypot(cxPos - hx, cyPos - hy) <= 18) {
        const holder = pc.carrierId !== null ? `CARRIED BY ${pc.carrierName ?? `PILOT-${pc.carrierId}`}` : 'UNCLAIMED · 140M SKY-BEACON';
        html =
          `<div style="color:#ffbe2e;font-weight:700;">PRISM CROWN OBJECTIVE</div>` +
          `<div>${holder}</div>` +
          `<div style="color:var(--gvec-text-dim);">X:${Math.round(pc.x)} Y:${Math.round(pc.y)} Z:${Math.round(pc.z)}</div>`;
      }
    }
    if (!html && matchState?.mode === 'light_run' && matchState.lightRun) {
      for (const cp of matchState.lightRun.checkpoints) {
        const [cpx, cpy] = worldToScreen(cp.x, cp.z);
        if (Math.hypot(cpx - hx, cpy - hy) <= 16) {
          const recForm = cp.recommendedForm.replace(/_/g, ' ').toUpperCase();
          html =
            `<div style="color:#2cf6ff;font-weight:700;">LIGHT-RUN CP ${cp.index + 1}/9 &middot; ${cp.label}</div>` +
            `<div>RECOMMENDED FORM: <span style="color:#ffbe2e;">${recForm}</span></div>` +
            `<div style="color:var(--gvec-text-dim);">X:${Math.round(cp.x)} Y:${Math.round(cp.y)} Z:${Math.round(cp.z)}</div>`;
          break;
        }
      }
    }

    // Check active Faction Signal waypoint next
    const activeSig = state.store.getActiveSignalWaypoint();
    if (!html && activeSig) {
      const [sgx, sgy] = worldToScreen(activeSig.x, activeSig.z);
      if (Math.hypot(sgx - hx, sgy - hy) <= 17) {
        const def = FACTION_DEFINITIONS[activeSig.factionId];
        html =
          `<div style="color:#ffbe2e;font-weight:700;">ACTIVE SIGNAL &middot; ${activeSig.title}</div>` +
          `<div>${activeSig.objectiveText}</div>` +
          `<div style="color:${def.cssColor};">${def.displayName.toUpperCase()} &middot; X:${Math.round(activeSig.x)} Z:${Math.round(activeSig.z)}</div>`;
      }
    }

    // Check Grid Convergence Sovereign Cores next
    if (!html && state.sovereignCores && state.sovereignCores.length > 0) {
      for (const core of state.sovereignCores) {
        const [gx, gy] = worldToScreen(core.x, core.z);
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

    // Check proximity to Relic Shrines, Blueprint Vaults, Grand Plans, Relay Gates, Bumpers, and Megastructures first
    for (const s of state.store.getExploredSectors()) {
      if (html) break;
      for (const m of s.markers) {
        if (m.kind === 'relic_shrine') {
          const [gx, gy] = worldToScreen(m.x, m.z);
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
        } else if (m.kind === 'blueprint_vault') {
          const [gx, gy] = worldToScreen(m.x, m.z);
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
        } else if (m.kind === 'grand_plan_site') {
          const [gx, gy] = worldToScreen(m.x, m.z);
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
        } else if (m.kind === 'relay_gate' && m.factionId) {
          const [gx, gy] = worldToScreen(m.x, m.z);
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
        } else if (m.kind === 'elastic_bumper') {
          const [gx, gy] = worldToScreen(m.x, m.z);
          if (Math.hypot(gx - hx, gy - hy) <= 14) {
            html =
              `<div style="color:#24ff9e;font-weight:700;">KINETIC ELASTIC REPULSE BUMPER</div>` +
              `<div>IMPACT SLINGSHOT &middot; ZERO-ENERGY OVERSPEED</div>` +
              `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
            break;
          }
        } else if (m.kind === 'mountain_tunnel') {
          const [gx, gy] = worldToScreen(m.x, m.z);
          if (Math.hypot(gx - hx, gy - hy) <= 15) {
            const lenTxt = m.tunnelLength ? `${m.tunnelLength}M BORE PASSAGE` : 'MOUNTAIN BORE PASSAGE';
            html =
              `<div style="color:#6cf8ff;font-weight:700;">${m.label}</div>` +
              `<div>${lenTxt} &middot; 24M &times; 15M CLEAR VAULT</div>` +
              `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
            break;
          }
        } else if (m.kind === 'regional_centerpiece') {
          const [gx, gy] = worldToScreen(m.x, m.z);
          if (Math.hypot(gx - hx, gy - hy) <= 17) {
            const accent = m.rewardAccentCss ?? '#ff3ea5';
            const peakTxt = m.centerpiecePeakM ? `PEAK +${m.centerpiecePeakM}M` : 'COLOSSAL MONUMENT';
            html =
              `<div style="color:${accent};font-weight:700;">${m.label}</div>` +
              `<div>${m.centerpieceKindLabel ?? 'REGIONAL CENTERPIECE'} &middot; ${peakTxt}</div>` +
              `<div style="color:var(--gvec-text-dim);">SECTOR [${s.sx}, ${s.sz}] &middot; X:${Math.round(m.x)} Z:${Math.round(m.z)} &middot; ELEV: ${elevLabel}</div>`;
            break;
          }
        } else if (m.kind === 'megastructure_interior') {
          const [gx, gy] = worldToScreen(m.x, m.z);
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
      if (html) break;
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
      this.tooltipEl.classList.remove('visible');
      return;
    }

    this.tooltipEl.innerHTML = html;
    this.tooltipEl.classList.add('visible');
    const left = Math.min(cssW - 220, Math.max(8, hx + 14));
    const top = Math.min(cssH - 68, Math.max(8, hy + 14));
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }
}
