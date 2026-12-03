import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { MatchModeController } from '../src/net/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  DEFAULT_GLOW_SETTINGS,
  SettingsStore,
  TOPO_GRID_N,
  WorldMapStore,
  computeSectorTopography,
  drawAnalyticalHighways,
  drawCheckpointCaptureRing,
  drawNexusSurgeOverlay,
  drawRemotePilotSymbol,
  drawSectorTopography,
} from '../src/ui/index.ts';
import { SectorManager } from '../src/world/index.ts';

describe('v0.002 — Tactical World Map Store, Analytical Highways & Minimap Settings', () => {
  it('persists explored sectors across streaming unloads, tracks silenced Relay Gates, and supports forward POI hooks', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      deltaLog,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-320, -320, 1);

    const store = new WorldMapStore();
    store.syncFromSectorManager(manager);
    expect(store.exploredCount).toBe(9);

    const sec0 = store.getSector(-2, -2);
    expect(sec0).toBeDefined();
    expect(sec0!.elevationGrid.length).toBe(TOPO_GRID_N * TOPO_GRID_N);
    expect(sec0!.peakElevation).toBeGreaterThanOrEqual(sec0!.minElevation);

    const gateMarker = sec0!.markers.find((m) => m.kind === 'relay_gate');
    expect(gateMarker).toBeDefined();
    expect(gateMarker!.live).toBe(true);

    // Silence sector (-2,-2)'s Relay Gate and re-sync
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    destruction.applyHit(
      gateMarker!.id,
      new THREE.Vector3(gateMarker!.x, 10, gateMarker!.z),
      new THREE.Vector3(0, 0, -1),
      200,
    );
    store.syncFromSectorManager(manager);
    const updatedGate = store.getSector(-2, -2)!.markers.find((m) => m.kind === 'relay_gate');
    expect(updatedGate).toBeDefined();
    expect(updatedGate!.live).toBe(false);

    // Stream far away: newly visited sectors are added while sector (-2,-2) remains in explored history
    manager.warmupAround(480, 480, 1);
    store.syncFromSectorManager(manager);
    expect(store.exploredCount).toBeGreaterThanOrEqual(15);
    expect(store.getSector(-2, -2)).toBeDefined();

    // Forward-compatible v0.003 / v0.004 POI kinds register cleanly
    expect(
      store.registerPoi(-2, -2, {
        id: 'future_interior_0',
        kind: 'megastructure_interior',
        label: 'SPIRE CORE VAULT',
        x: -300,
        z: -330,
        live: true,
      }),
    ).toBe(true);
    expect(
      store.registerPoi(-2, -2, {
        id: 'future_grand_plan_0',
        kind: 'grand_plan_site',
        label: 'ARCHITECT CITADEL',
        factionId: 'architects',
        x: -340,
        z: -310,
        live: true,
      }),
    ).toBe(true);

    const kinds = store.getSector(-2, -2)!.markers.map((m) => m.kind);
    expect(kinds).toContain('megastructure_interior');
    expect(kinds).toContain('grand_plan_site');

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('draws analytical spline highways & octagonal interchange hubs cleanly with finite coordinates', () => {
    let moveCalls = 0;
    let lineCalls = 0;
    let strokeCalls = 0;
    let fillCalls = 0;
    const coords: number[] = [];

    const mockCtx = {
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo(x: number, y: number) {
        moveCalls++;
        coords.push(x, y);
      },
      lineTo(x: number, y: number) {
        lineCalls++;
        coords.push(x, y);
      },
      stroke() {
        strokeCalls++;
      },
      fill() {
        fillCalls++;
      },
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    drawAnalyticalHighways(
      mockCtx,
      (wx, wz) => [400 + wx * 0.5, 300 + wz * 0.5],
      -360,
      360,
      -360,
      360,
      42019,
    );

    expect(moveCalls).toBeGreaterThan(8);
    expect(lineCalls).toBeGreaterThan(40);
    expect(strokeCalls).toBeGreaterThan(6);
    expect(fillCalls).toBeGreaterThanOrEqual(9); // at least 3x3 hub octagons
    expect(coords.every((c) => Number.isFinite(c))).toBe(true);
  });

  it('computes cached marching-squares 20m iso-contours and draws sector topography cleanly', () => {
    // Sector (-1, -1) hosts the NW curated mountain massif (-155, -145) with rich 20m..80m contours
    const topo = computeSectorTopography(-1, -1, 42019);
    expect(topo.elevationGrid.length).toBe(TOPO_GRID_N * TOPO_GRID_N);
    expect(topo.peakElevation).toBeGreaterThan(60);
    expect(topo.contourSegments.length).toBeGreaterThan(20);
    expect(topo.contourSegments.some((s) => s.level === 40)).toBe(true);

    let strokeCalls = 0;
    let fillCalls = 0;
    const coords: number[] = [];
    const mockCtx = {
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo(x: number, y: number) {
        coords.push(x, y);
      },
      lineTo(x: number, y: number) {
        coords.push(x, y);
      },
      stroke() {
        strokeCalls++;
      },
      fill() {
        fillCalls++;
      },
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    drawSectorTopography(
      mockCtx,
      {
        key: '-1,-1',
        sx: -1,
        sz: -1,
        biomeId: 'origamiReach',
        zoneKind: 'corridor',
        ownerFaction: 'weavers',
        riftCells: [],
        elevationGrid: topo.elevationGrid,
        contourSegments: topo.contourSegments,
        minElevation: topo.minElevation,
        peakElevation: topo.peakElevation,
        markers: [],
      },
      (wx, wz) => [400 + wx * 0.5, 300 + wz * 0.5],
    );

    expect(strokeCalls).toBeGreaterThanOrEqual(2);
    expect(fillCalls).toBeGreaterThan(0);
    expect(coords.every((c) => Number.isFinite(c))).toBe(true);
  });

  it('defaults and sanitizes showMinimap and minimapOrientation in SettingsStore', () => {
    const store = new SettingsStore();
    expect(store.get().showMinimap).toBe(true);
    expect(store.get().minimapOrientation).toBe('headingUp');

    store.update({ showMinimap: false, minimapOrientation: 'northUp' });
    expect(store.get().showMinimap).toBe(false);
    expect(store.get().minimapOrientation).toBe('northUp');

    // Invalid orientation falls back cleanly to default
    store.update({ minimapOrientation: 'invalid' as unknown as 'headingUp' });
    expect(store.get().minimapOrientation).toBe(DEFAULT_GLOW_SETTINGS.minimapOrientation);
  });

  it('syncs captured Border Checkpoint ownership with diff-guarded version bumps and draws Nexus Surge / capture overlays cleanly', () => {
    const drawnTexts: string[] = [];
    let arcCalls = 0;
    let strokeCalls = 0;
    let fillCalls = 0;

    const mockCtx = {
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      setLineDash() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {
        arcCalls++;
      },
      stroke() {
        strokeCalls++;
      },
      fill() {
        fillCalls++;
      },
      fillRect() {},
      measureText(text: string) {
        return { width: text.length * 6 };
      },
      fillText(text: string) {
        drawnTexts.push(text);
      },
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D;

    const store = new WorldMapStore();
    const ctrl = new MatchModeController(42019, { mode: 'citadel_assault', seed: 42019 });
    const v0 = store.version;
    expect(store.syncCheckpointOwnership(ctrl.getCheckpoints())).toBe(true);
    const v1 = store.version;
    expect(v1).toBe(v0 + 1);
    // Repeated sync with identical checkpoint owners must NOT bump version!
    expect(store.syncCheckpointOwnership(ctrl.getCheckpoints())).toBe(false);
    expect(store.version).toBe(v1);

    // Flip an Iron Concord checkpoint to Weavers -> version bumps by 1 and getCheckpointOwner updates
    const enemyCp = ctrl.getCheckpoints().find((cp) => cp.ownerCoalitionId === 'iron_concord')!;
    for (let i = 0; i < 28; i++) {
      ctrl.update(0.25, {
        pilots: [
          {
            pilotId: 1,
            name: 'PILOT',
            isAi: false,
            x: enemyCp.x,
            y: 0,
            z: enemyCp.z,
            speed: 20,
            formId: 'cycle',
            factionId: 'weavers',
          },
        ],
      });
    }
    expect(store.syncCheckpointOwnership(ctrl.getCheckpoints())).toBe(true);
    expect(store.version).toBe(v1 + 1);
    expect(store.getCheckpointOwner(enemyCp.id)).toBe('weavers');

    ctrl.triggerNexusSurgeNow();
    const surge = ctrl.exportSnapshot().war.nexusSurge;

    expect(() => {
      drawRemotePilotSymbol(mockCtx, 90, 90, 0.4, 'delta_wing', 'AI-VEX', false, 1, {
        isAi: true,
        factionId: 'weavers',
        isWingman: true,
        elapsedSec: 2.5,
      });

      drawNexusSurgeOverlay(mockCtx, 90, 90, 22, surge, 3.2, 1, { cx: 90, cy: 90, maxEdge: 78 });
      drawNexusSurgeOverlay(mockCtx, 380, -140, 22, surge, 3.2, 1, { cx: 90, cy: 90, maxEdge: 78 });
      drawCheckpointCaptureRing(
        mockCtx,
        110,
        75,
        { ...enemyCp, captureProgress: 0.62, capturingFactionId: 'weavers', contested: false },
        4.1,
        1,
      );
      drawCheckpointCaptureRing(
        mockCtx,
        130,
        80,
        { ...enemyCp, captureProgress: 0.4, capturingFactionId: 'architects', contested: true },
        4.1,
        1,
      );
    }).not.toThrow();

    expect(drawnTexts).toContain('AI-VEX [AI]');
    expect(arcCalls).toBeGreaterThanOrEqual(6);
    expect(strokeCalls).toBeGreaterThanOrEqual(6);
    expect(fillCalls).toBeGreaterThanOrEqual(4);
  });
});
