import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

const terrainEvalCounter = vi.hoisted(() => ({ count: 0 }));

vi.mock('../src/world/terrainBase.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/world/terrainBase.ts')>();
  return {
    ...actual,
    evalBaseTerrainHeight(x: number, z: number, seed: number): number {
      terrainEvalCounter.count++;
      return actual.evalBaseTerrainHeight(x, z, seed);
    },
  };
});

import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  WorldMapStore,
  clearAnalyticalHighwayCache,
  computeSectorTopography,
  drawAnalyticalHighways,
  drawPlayerArrow,
  drawSectorTopography,
  getAnalyticalHighwayCacheStats,
} from '../src/ui/index.ts';
import { SECTOR_SIZE, SectorManager } from '../src/world/index.ts';

interface RecordedCanvasMetrics {
  ctx: CanvasRenderingContext2D;
  moveCalls: number;
  lineCalls: number;
  strokeCalls: number;
  fillCalls: number;
  gradientCalls: number;
  readonly coords: number[];
}

function createRecordingCanvasCtx(recordCoords = true): RecordedCanvasMetrics {
  const state: RecordedCanvasMetrics = {
    ctx: null as unknown as CanvasRenderingContext2D,
    moveCalls: 0,
    lineCalls: 0,
    strokeCalls: 0,
    fillCalls: 0,
    gradientCalls: 0,
    coords: [],
  };

  state.ctx = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    beginPath() {},
    closePath() {},
    arc() {},
    fillRect() {},
    strokeRect() {},
    moveTo(x: number, y: number) {
      state.moveCalls++;
      if (recordCoords) state.coords.push(x, y);
    },
    lineTo(x: number, y: number) {
      state.lineCalls++;
      if (recordCoords) state.coords.push(x, y);
    },
    stroke() {
      state.strokeCalls++;
    },
    fill() {
      state.fillCalls++;
    },
    createRadialGradient() {
      state.gradientCalls++;
      return { addColorStop() {} } as unknown as CanvasGradient;
    },
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;

  return state;
}

describe('v0.039 — Tactical World Map & Minimap 60 FPS Performance Overhaul', () => {
  it('caches analytical highways & viaducts so steady-state draws execute zero terrain evaluations with identical strokes', () => {
    clearAnalyticalHighwayCache();
    terrainEvalCounter.count = 0;

    const first = createRecordingCanvasCtx(true);
    const project = (wx: number, wz: number): readonly [number, number] => [
      468 + wx * 0.22,
      280 + wz * 0.22,
    ];

    drawAnalyticalHighways(first.ctx, project, -1600, 1600, -1600, 1600, 42019);

    const coldEvals = terrainEvalCounter.count;
    const coldStats = getAnalyticalHighwayCacheStats();
    expect(coldEvals).toBeGreaterThan(0);
    expect(coldStats.misses).toBeGreaterThan(0);
    expect(coldStats.entries).toBeGreaterThan(0);

    // Second draw across identical 3.2km x 3.2km bounds must be 100% cache-hit with ZERO terrain evals
    terrainEvalCounter.count = 0;
    const second = createRecordingCanvasCtx(true);
    drawAnalyticalHighways(second.ctx, project, -1600, 1600, -1600, 1600, 42019);

    const warmStats = getAnalyticalHighwayCacheStats();
    expect(terrainEvalCounter.count).toBe(0);
    expect(warmStats.misses).toBe(coldStats.misses);
    expect(warmStats.hits).toBeGreaterThan(coldStats.hits);

    // Stroke geometry must be byte-for-byte identical between cold and cached draws
    expect(second.moveCalls).toBe(first.moveCalls);
    expect(second.lineCalls).toBe(first.lineCalls);
    expect(second.strokeCalls).toBe(first.strokeCalls);
    expect(second.fillCalls).toBe(first.fillCalls);
    expect(second.coords).toEqual(first.coords);
  });

  it('batches drawSectorTopography elevation shading into <=5 ctx.fill() passes per sector', () => {
    const topo = computeSectorTopography(-1, -1, 42019);
    const rec = createRecordingCanvasCtx(true);
    drawSectorTopography(
      rec.ctx,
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
      (wx, wz) => [468 + wx * 0.5, 280 + wz * 0.5],
    );

    expect(rec.fillCalls).toBeGreaterThan(0);
    expect(rec.fillCalls).toBeLessThanOrEqual(5);
    expect(rec.strokeCalls).toBeGreaterThanOrEqual(2);
    expect(rec.coords.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('keeps WorldMapStore.version and cached explored array stable across redundant syncs and bumps on mutations', () => {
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
    expect(store.version).toBe(0);

    store.syncFromSectorManager(manager);
    const v1 = store.version;
    expect(v1).toBe(1);

    const exploredRef1 = store.getExploredSectors();
    expect(exploredRef1.length).toBe(9);

    // Redundant sync with identical active world state must NOT bump version or reallocate array
    store.syncFromSectorManager(manager);
    expect(store.version).toBe(v1);
    expect(store.getExploredSectors()).toBe(exploredRef1);

    // Mutating a Relay Gate live state MUST bump version and refresh the explored snapshot array
    const sec = store.getSector(-2, -2)!;
    const gate = sec.markers.find((m) => m.kind === 'relay_gate')!;
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    destruction.applyHit(
      gate.id,
      new THREE.Vector3(gate.x, 10, gate.z),
      new THREE.Vector3(0, 0, -1),
      200,
    );
    store.syncFromSectorManager(manager);
    const v2 = store.version;
    expect(v2).toBeGreaterThan(v1);
    const exploredRef2 = store.getExploredSectors();
    expect(exploredRef2).not.toBe(exploredRef1);

    // Registering a forward POI MUST bump version
    expect(
      store.registerPoi(-2, -2, {
        id: 'perf_test_poi',
        kind: 'landmark',
        label: 'TEST LANDMARK',
        x: -320,
        z: -320,
        live: true,
      }),
    ).toBe(true);
    expect(store.version).toBeGreaterThan(v2);

    // Discovering new sectors MUST bump version
    const v3 = store.version;
    manager.warmupAround(480, 480, 1);
    store.syncFromSectorManager(manager);
    expect(store.version).toBeGreaterThan(v3);

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('caches player FOV radial CanvasGradient by rounded fovLengthPx', () => {
    const rec = createRecordingCanvasCtx(false);
    for (let i = 0; i < 12; i++) {
      drawPlayerArrow(rec.ctx, 120, 120, i * 0.25, 42.2, 1);
    }
    expect(rec.gradientCalls).toBe(1);

    drawPlayerArrow(rec.ctx, 120, 120, 0, 56.0, 1.1);
    expect(rec.gradientCalls).toBe(2);
  });

  it('renders a heavily explored 3.2km x 3.2km atlas at min zoom (0.22 px/m) well under 16ms frame budget', () => {
    const store = new WorldMapStore();
    const keys: string[] = [];
    for (let sx = -10; sx < 10; sx++) {
      for (let sz = -10; sz < 10; sz++) {
        keys.push(`${sx},${sz}`);
      }
    }
    // 400 explored sectors covering the entire 3.2km x 3.2km Grid
    store.restoreExploredKeys(keys, 42019);
    const explored = store.getExploredSectors();
    expect(explored.length).toBe(400);

    const cssW = 936;
    const cssH = 560;
    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const scale = 0.22; // min zoom (maximum visible world area)
    const minWorldX = -(cx + 40) / scale;
    const maxWorldX = (cx + 40) / scale;
    const minWorldZ = -(cy + 40) / scale;
    const maxWorldZ = (cy + 40) / scale;

    const scratch: [number, number] = [0, 0];
    const fastWorldToScreen = (wx: number, wz: number): readonly [number, number] => {
      scratch[0] = cx + wx * scale;
      scratch[1] = cy + wz * scale;
      return scratch;
    };

    const rec = createRecordingCanvasCtx(false);
    const halfSec = SECTOR_SIZE * 0.5;
    const secPx = SECTOR_SIZE * scale;

    const renderFullStaticAtlasPass = (): void => {
      for (let i = 0; i < explored.length; i++) {
        const sec = explored[i]!;
        const x0 = cx + (sec.sx * SECTOR_SIZE - halfSec) * scale;
        const y0 = cy + (sec.sz * SECTOR_SIZE - halfSec) * scale;
        if (x0 + secPx < -10 || x0 > cssW + 10 || y0 + secPx < -10 || y0 > cssH + 10) continue;
        rec.ctx.fillRect(x0, y0, secPx, secPx);
        drawSectorTopography(rec.ctx, sec, fastWorldToScreen, {
          shadeAlpha: 0.28,
          contourLineWidth: 0.75,
          indexLineWidth: 1.25,
        });
        rec.ctx.strokeRect(x0, y0, secPx, secPx);
      }
      drawAnalyticalHighways(
        rec.ctx,
        fastWorldToScreen,
        minWorldX,
        maxWorldX,
        minWorldZ,
        maxWorldZ,
        42019,
      );
    };

    // Warm highway cache once, then benchmark 20 steady-state full static atlas rebuilds
    clearAnalyticalHighwayCache();
    renderFullStaticAtlasPass();
    terrainEvalCounter.count = 0;

    const iterations = 20;
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      renderFullStaticAtlasPass();
    }
    const avgStaticRebuildMs = (performance.now() - t0) / iterations;

    expect(terrainEvalCounter.count).toBe(0);
    expect(avgStaticRebuildMs).toBeLessThan(16);
    console.info(
      `[worldMapPerf] 400-sector 3.2kmx3.2km static atlas pass @ 0.22 px/m: avg ${avgStaticRebuildMs.toFixed(2)} ms (0 terrain evals)`,
    );
  });
});
