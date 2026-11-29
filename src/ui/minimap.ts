import type { MapActorSnapshot, RelayGateRuntimeState } from '../actors/actorSystem.ts';
import { FACTION_DEFINITIONS } from '../factions/index.ts';
import type { MatchModeSnapshot } from '../net/protocol.ts';
import type { RemoteMapPilot } from '../net/remotePlayers.ts';
import { SECTOR_SIZE, worldToSectorCoord } from '../world/index.ts';
import { TERRAIN_CELL_SIZE } from '../world/terrainBase.ts';
import { injectStyleOnce } from './designTokens.ts';
import type { MinimapOrientation } from './settingsStore.ts';
import {
  BIOME_MAP_PALETTE,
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
  indexRelayGateStates,
  type WorldMapStore,
} from './worldMapData.ts';

export interface MinimapUpdateState {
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
}

export interface MinimapCallbacks {
  onOpenWorldMap?: () => void;
}

const MINIMAP_STYLE_ID = 'glow-vector-minimap-styles';
const CANVAS_CSS_SIZE = 180;
const RADAR_RADIUS_METERS = 280;

const MINIMAP_CSS = /* css */ `
.glow-minimap-widget {
  position: fixed;
  right: 18px;
  bottom: 16px;
  width: 196px;
  height: 224px;
  padding: 6px 8px 5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  background: var(--gvec-bg-deep, rgba(3, 7, 15, 0.90));
  border: 1px solid var(--gvec-border, rgba(44, 246, 255, 0.34));
  clip-path: var(--gvec-chamfer-md);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.08),
    0 12px 32px rgba(0, 0, 0, 0.56),
    0 0 20px rgba(44, 246, 255, 0.14);
  pointer-events: auto;
  cursor: pointer;
  z-index: 22;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, opacity 0.16s ease;
  user-select: none;
}
.glow-minimap-widget:hover {
  border-color: var(--gvec-cyan, #2cf6ff);
  box-shadow:
    inset 0 0 0 1px rgba(44, 246, 255, 0.16),
    0 12px 32px rgba(0, 0, 0, 0.62),
    0 0 26px rgba(44, 246, 255, 0.28);
}
.glow-minimap-widget.hidden {
  display: none;
}
.glow-minimap-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--gvec-cyan, #2cf6ff);
  text-transform: uppercase;
}
.glow-minimap-meta {
  color: var(--gvec-text-dim, rgba(186, 222, 245, 0.72));
  font-weight: 600;
}
.glow-minimap-canvas {
  width: ${CANVAS_CSS_SIZE}px;
  height: ${CANVAS_CSS_SIZE}px;
  display: block;
  border: 1px solid rgba(44, 246, 255, 0.22);
  background: rgba(2, 6, 14, 0.92);
}
.glow-minimap-foot {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.14em;
  color: rgba(186, 222, 245, 0.68);
  text-transform: uppercase;
}
.glow-minimap-foot .key {
  color: #ffd978;
  font-weight: 700;
}
`;

/**
 * Bottom-right chamfered obsidian-glass Vector Minimap (`196x224px`, `~280m` radius).
 * Supports Heading-Up (with orbiting `N` compass pip) and North-Up modes; clicking
 * opens the interactive full-screen Tactical World Map.
 */
export class VectorMinimap {
  private readonly root: HTMLDivElement | null = null;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly ctx: CanvasRenderingContext2D | null = null;
  private readonly coordEl: HTMLSpanElement | null = null;
  private readonly modeEl: HTMLSpanElement | null = null;

  private visible = true;
  private orientation: MinimapOrientation = 'headingUp';
  private dpr = 1;

  constructor(container: HTMLElement | null, callbacks: MinimapCallbacks = {}) {
    if (typeof document === 'undefined' || !container) return;

    injectStyleOnce(MINIMAP_STYLE_ID, MINIMAP_CSS);
    const root = document.createElement('div');
    root.className = 'glow-minimap-widget';
    root.dataset['ref'] = 'minimapWidget';
    root.title = 'Open Tactical World Map [M]';
    root.innerHTML = /* html */ `
      <div class="glow-minimap-head">
        <span>RADAR</span>
        <span class="glow-minimap-meta" data-ref="coord">[0, 0]</span>
        <span class="glow-minimap-meta" data-ref="mode">HDG</span>
      </div>
      <canvas class="glow-minimap-canvas" width="${CANVAS_CSS_SIZE}" height="${CANVAS_CSS_SIZE}"></canvas>
      <div class="glow-minimap-foot">
        <span>280M SCAN</span>
        <span><span class="key">[M]</span> WORLD MAP</span>
      </div>
    `;
    container.appendChild(root);
    this.root = root;
    this.coordEl = root.querySelector('[data-ref="coord"]');
    this.modeEl = root.querySelector('[data-ref="mode"]');
    this.canvas = root.querySelector('canvas');

    if (this.canvas) {
      this.dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      this.canvas.width = Math.round(CANVAS_CSS_SIZE * this.dpr);
      this.canvas.height = Math.round(CANVAS_CSS_SIZE * this.dpr);
      this.ctx = this.canvas.getContext('2d');
    }

    root.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenWorldMap?.();
    });
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root?.classList.toggle('hidden', !visible);
  }

  setOrientation(orientation: MinimapOrientation): void {
    this.orientation = orientation;
    if (this.modeEl) {
      this.modeEl.textContent = orientation === 'headingUp' ? 'HDG' : 'N-UP';
    }
  }

  update(state: MinimapUpdateState): void {
    if (!this.visible || !this.ctx) return;

    const sxCoord = worldToSectorCoord(state.playerX);
    const szCoord = worldToSectorCoord(state.playerZ);
    if (this.coordEl) {
      this.coordEl.textContent = `[${sxCoord}, ${szCoord}]`;
    }

    const ctx = this.ctx;
    const size = CANVAS_CSS_SIZE;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const pxPerMeter = (size * 0.5) / RADAR_RADIUS_METERS;
    const headingUp = this.orientation === 'headingUp';
    const cosY = headingUp ? Math.cos(state.playerYaw) : 1;
    const sinY = headingUp ? Math.sin(state.playerYaw) : 0;

    const worldToScreen = (wx: number, wz: number): readonly [number, number] => {
      const dx = wx - state.playerX;
      const dz = wz - state.playerZ;
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      return [cx + rx * pxPerMeter, cy + rz * pxPerMeter];
    };

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Clear deep obsidian radar backdrop
    ctx.fillStyle = '#030812';
    ctx.fillRect(0, 0, size, size);

    // Clip to radar square with subtle range rings
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();

    // 1. Explored sector biome tiles & subtle grid + rare fault rifts
    const halfSec = SECTOR_SIZE * 0.5;
    const cullRange = RADAR_RADIUS_METERS * 1.45 + SECTOR_SIZE;
    for (const sec of state.store.getExploredSectors()) {
      const secCenterX = sec.sx * SECTOR_SIZE;
      const secCenterZ = sec.sz * SECTOR_SIZE;
      if (
        Math.abs(secCenterX - state.playerX) > cullRange ||
        Math.abs(secCenterZ - state.playerZ) > cullRange
      ) {
        continue;
      }

      const pal = BIOME_MAP_PALETTE[sec.biomeId];
      const corners: ReadonlyArray<readonly [number, number]> = [
        worldToScreen(secCenterX - halfSec, secCenterZ - halfSec),
        worldToScreen(secCenterX + halfSec, secCenterZ - halfSec),
        worldToScreen(secCenterX + halfSec, secCenterZ + halfSec),
        worldToScreen(secCenterX - halfSec, secCenterZ + halfSec),
      ];
      ctx.beginPath();
      ctx.moveTo(corners[0]![0], corners[0]![1]);
      ctx.lineTo(corners[1]![0], corners[1]![1]);
      ctx.lineTo(corners[2]![0], corners[2]![1]);
      ctx.lineTo(corners[3]![0], corners[3]![1]);
      ctx.closePath();
      ctx.fillStyle = pal.fill;
      ctx.fill();
      drawSectorTopography(ctx, sec, worldToScreen, {
        shadeAlpha: 0.24,
        contourLineWidth: 0.65,
        indexLineWidth: 1.05,
      });
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 0.75;
      ctx.stroke();

      if (sec.riftCells.length > 0) {
        const cellPx = Math.max(2.6, TERRAIN_CELL_SIZE * pxPerMeter);
        ctx.fillStyle = 'rgba(255, 42, 118, 0.36)';
        for (const [rx, rz] of sec.riftCells) {
          const [px, py] = worldToScreen(rx, rz);
          ctx.fillRect(px - cellPx * 0.5, py - cellPx * 0.5, cellPx, cellPx);
        }
      }
    }

    // 2. Analytical spline highway network & interchange hubs
    const hwExtent = RADAR_RADIUS_METERS * 1.45;
    drawAnalyticalHighways(
      ctx,
      worldToScreen,
      state.playerX - hwExtent,
      state.playerX + hwExtent,
      state.playerZ - hwExtent,
      state.playerZ + hwExtent,
      state.seed,
      { lineWidth: 1.4, hubRadiusPx: 4.2, stepMeters: 24 },
    );

    // 3. Subtle concentric radar range rings
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.11)';
    ctx.lineWidth = 0.75;
    for (const frac of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.5 * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Landmarks & Relay Gates (live, pulsing dispatching, or silenced)
    const liveGateMap = indexRelayGateStates(state.gateStates);
    for (const sec of state.store.getExploredSectors()) {
      for (const marker of sec.markers) {
        const [mx, my] = worldToScreen(marker.x, marker.z);
        if (mx < -14 || mx > size + 14 || my < -14 || my > size + 14) continue;

        if (marker.kind === 'relay_gate' && marker.factionId) {
          const rt = liveGateMap.get(marker.id);
          const live = rt ? rt.live : marker.live;
          const dispatching = Boolean(rt?.dispatching);
          drawRelayGateSymbol(
            ctx,
            mx,
            my,
            marker.factionId,
            live,
            dispatching,
            state.elapsedSec,
            0.95,
            state.lockedTargetId === marker.id,
          );
        } else if (marker.kind === 'megastructure_interior') {
          drawMegastructureSymbol(ctx, mx, my, BIOME_MAP_PALETTE[sec.biomeId].accent, 0.9);
        } else if (marker.kind === 'grand_plan_site') {
          const gpColor = marker.factionId
            ? FACTION_DEFINITIONS[marker.factionId].cssColor
            : '#ffbe2e';
          drawGrandPlanSymbol(
            ctx,
            mx,
            my,
            gpColor,
            state.elapsedSec,
            0.95,
            marker.grandPlanStatus !== 'grafted',
          );
        } else if (marker.kind === 'relic_shrine') {
          drawRelicShrineSymbol(
            ctx,
            mx,
            my,
            marker.rewardAccentCss ?? '#ff3ea5',
            state.elapsedSec,
            marker.live,
            0.92,
          );
        } else if (marker.kind === 'blueprint_vault') {
          const facColor = marker.factionId
            ? FACTION_DEFINITIONS[marker.factionId].cssColor
            : '#ffbe2e';
          drawBlueprintVaultSymbol(
            ctx,
            mx,
            my,
            facColor,
            marker.rewardAccentCss ?? '#ffbe2e',
            marker.live,
            0.94,
            state.lockedTargetId === marker.id,
          );
        } else if (marker.kind === 'elastic_bumper') {
          const rot = -(marker.yaw ?? 0) + (headingUp ? state.playerYaw : 0);
          drawElasticBumperSymbol(ctx, mx, my, rot, 0.95);
        } else if (marker.kind === 'mountain_tunnel') {
          const rot = -(marker.yaw ?? 0) + (headingUp ? state.playerYaw : 0);
          drawMountainTunnelSymbol(ctx, mx, my, rot, 0.95);
        } else if (marker.kind === 'regional_centerpiece') {
          drawCenterpieceSymbol(
            ctx,
            mx,
            my,
            marker.rewardAccentCss ?? '#ff3ea5',
            state.elapsedSec,
            1.02,
          );
        } else if (marker.kind === 'landmark') {
          ctx.save();
          ctx.translate(mx, my);
          ctx.beginPath();
          ctx.moveTo(0, -3.4);
          ctx.lineTo(3.2, 2.6);
          ctx.lineTo(-3.2, 2.6);
          ctx.closePath();
          ctx.strokeStyle = 'rgba(204, 242, 255, 0.62)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 5. Live autonomous actors (Builders, Harvesters, hostile crimson Enforcers)
    for (const actor of state.actors) {
      const [ax, ay] = worldToScreen(actor.x, actor.z);
      if (ax < -12 || ax > size + 12 || ay < -12 || ay > size + 12) continue;
      drawActorSymbol(ctx, ax, ay, actor, 0.92, state.lockedTargetId === actor.id);
    }

    // 5b. Handshake POI ping highlight & Active Faction Signal waypoint (clamped to radar rim if far)
    const ping = state.store.getPingHighlight(state.elapsedSec);
    if (ping) {
      const [pxPing, pyPing] = worldToScreen(ping.x, ping.z);
      if (pxPing >= -18 && pxPing <= size + 18 && pyPing >= -18 && pyPing <= size + 18) {
        drawPingHighlightRing(ctx, pxPing, pyPing, ping.accentCss, state.elapsedSec, 0.95);
      }
    }

    const activeSignal = state.store.getActiveSignalWaypoint();
    if (activeSignal) {
      const [rawX, rawY] = worldToScreen(activeSignal.x, activeSignal.z);
      const dx = rawX - cx;
      const dy = rawY - cy;
      const maxEdge = size * 0.5 - 12;
      const distPx = Math.hypot(dx, dy);
      const clampedX = distPx > maxEdge ? cx + (dx / distPx) * maxEdge : rawX;
      const clampedY = distPx > maxEdge ? cy + (dy / distPx) * maxEdge : rawY;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(255, 190, 46, 0.48)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(clampedX, clampedY);
      ctx.stroke();
      ctx.restore();
      drawActiveSignalSymbol(ctx, clampedX, clampedY, activeSignal.accentCss, state.elapsedSec, 0.95);
    }

    // 5c. Match Mode overlays: Light-Run 9-CP circuit & Prism Crown golden beacon (with rim-clamped arrows)
    const matchState = state.matchState;
    const radarRim = { cx, cy, maxEdge: size * 0.5 - 12 };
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
        { scale: 0.88, clampBounds: radarRim },
      );
    } else if (matchState?.mode === 'prism_crown' && matchState.prismCrown) {
      const [crownX, crownY] = worldToScreen(matchState.prismCrown.x, matchState.prismCrown.z);
      drawPrismCrownSymbol(
        ctx,
        crownX,
        crownY,
        state.elapsedSec,
        0.95,
        matchState.prismCrown.carrierId !== null,
        radarRim,
      );
    }

    // 5d. Remote human & autonomous AI pilots (directional winged chevrons + faction/wingman/crown halos)
    if (state.remotePilots && state.remotePilots.length > 0) {
      for (const pilot of state.remotePilots) {
        const [rx, ry] = worldToScreen(pilot.x, pilot.z);
        if (rx < -14 || rx > size + 14 || ry < -14 || ry > size + 14) continue;
        const relYaw = headingUp ? pilot.yaw - state.playerYaw : pilot.yaw;
        drawRemotePilotSymbol(ctx, rx, ry, relYaw, pilot.formId, '', pilot.isHost, 0.92, {
          isAi: pilot.isAi,
          factionId: pilot.factionId,
          isWingman: pilot.isWingman,
          hasCrown: pilot.hasCrown,
          elapsedSec: state.elapsedSec,
        });
      }
    }

    // 6. Player chevron + cyan FOV cone
    const playerScreenAngle = headingUp ? 0 : -state.playerYaw;
    drawPlayerArrow(ctx, cx, cy, playerScreenAngle, 42, 0.95);

    // 7. Orbiting North ('N') compass pip
    const compassR = size * 0.5 - 10;
    const northX = headingUp ? cx + Math.sin(state.playerYaw) * compassR : cx;
    const northY = headingUp ? cy - Math.cos(state.playerYaw) * compassR : 10;
    ctx.save();
    ctx.fillStyle = 'rgba(4, 12, 24, 0.92)';
    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(northX, northY, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8fdff';
    ctx.font = 'bold 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', northX, northY + 0.5);
    ctx.restore();

    ctx.restore();
  }

  dispose(): void {
    this.root?.remove();
  }
}
