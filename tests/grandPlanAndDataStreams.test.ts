import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { AudioEngine } from '../src/audio/index.ts';
import {
  DestructionSystem,
  SectorDeltaLog,
  type GraftedAdditionRecord,
} from '../src/destruction/index.ts';
import { FactionSystem, biomeToOwnerFaction, pickCompetingFaction } from '../src/factions/index.ts';
import {
  AMBIENT_TRAIN_COUNT,
  DataStreamSystem,
  type DataStreamKind,
} from '../src/fx/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import { createVectorSurfaceMaterial, defaultShaderRegistry } from '../src/render/index.ts';
import { WorldMapStore } from '../src/ui/index.ts';
import {
  ALL_GRAFT_KINDS,
  SectorManager,
  buildCrossFactionGraftPart,
  computeMeshWorldBounds,
  resolveInitialMegastructureStage,
} from '../src/world/index.ts';

describe('v0.004 — Grand Plan Incremental Builders, Cross-Faction Grafting & Visible Data Streams', () => {
  it('1. Staged Megastructures: spawns (-2,-2) at stage 4 and (-3,-2)/(-1,-2) at stage 2, advances stages with Visual==Collider & PlateColliders, and persists across reload', () => {
    const seed = 42019;
    expect(resolveInitialMegastructureStage(-2, -2, seed)).toBe(4);
    expect(resolveInitialMegastructureStage(-3, -2, seed)).toBe(2);
    expect(resolveInitialMegastructureStage(-1, -2, seed)).toBe(2);

    // Verify ~35% staged distribution across a 6x6 world sample (excluding fixed sanctuary & neighbors)
    let stagedCount = 0;
    let totalSampled = 0;
    for (let sx = -3; sx <= 3; sx++) {
      for (let sz = -3; sz <= 3; sz++) {
        if ((sx === -2 && sz === -2) || (sx === -3 && sz === -2) || (sx === -1 && sz === -2)) continue;
        totalSampled++;
        if (resolveInitialMegastructureStage(sx, sz, seed) < 4) stagedCount++;
      }
    }
    expect(stagedCount).toBeGreaterThanOrEqual(Math.floor(totalSampled * 0.2));
    expect(stagedCount).toBeLessThanOrEqual(Math.ceil(totalSampled * 0.55));

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      deltaLog,
      seed,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-480, -320, 0);

    const sec = manager.getSector(-3, -2)!;
    expect(sec).toBeDefined();
    const mega = sec.megastructures[0]!;
    expect(mega).toBeDefined();
    expect(mega.initialStage).toBe(2);
    expect(mega.currentStage).toBe(2);

    // Initially only stages 0..2 are mounted; stages 3..4 sit in pendingGrandPlanParts
    const mountedBefore = Array.from(sec.destructibleParts.values()).filter(
      (p) => p.spec.megastructureId === mega.id,
    );
    expect(mountedBefore.every((p) => (p.spec.buildStage ?? 0) <= 2)).toBe(true);
    expect(sec.pendingGrandPlanParts.some((p) => p.buildStage === 3)).toBe(true);
    expect(sec.pendingGrandPlanParts.some((p) => p.buildStage === 4)).toBe(true);

    // Advance Stage 2 -> Stage 3 by a competing faction builder
    const adoptingFaction = pickCompetingFaction(mega.biomeId, 7);
    const adv3 = manager.advanceMegastructureStage(mega.id, adoptingFaction);
    expect(adv3.advanced).toBe(true);
    expect(adv3.previousStage).toBe(2);
    expect(adv3.newStage).toBe(3);
    expect(adv3.mountedPartIds.length).toBeGreaterThanOrEqual(3);
    expect(adv3.hybridFactionId).toBe(adoptingFaction);
    expect(deltaLog.getGrandPlanStage(mega.id)).toBe(3);

    // Every newly mounted Stage-3 part obeys Visual==Collider tightly and passes auditGeometry
    for (const id of adv3.mountedPartIds) {
      const part = sec.destructibleParts.get(id)!;
      expect(part).toBeDefined();
      expect(part.spec.factionId).toBe(adoptingFaction);
      const report = auditGeometry(part.spec.geometry, {
        maxTriangles: 4000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(report.ok, `${id}: ${report.issues.join('; ')}`).toBe(true);
      const liveBounds = computeMeshWorldBounds(part.mesh);
      const colBounds = part.wallCollider.worldBounds;
      expect(Math.abs(liveBounds.min.x - colBounds.min.x)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.max.y - colBounds.max.y)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.max.z - colBounds.max.z)).toBeLessThan(1e-3);
    }

    // Advance Stage 3 -> Stage 4
    const adv4 = manager.advanceMegastructureStage(mega.id, adoptingFaction);
    expect(adv4.advanced).toBe(true);
    expect(adv4.newStage).toBe(4);
    expect(deltaLog.getGrandPlanStage(mega.id)).toBe(4);

    // Unload and reload sector (-3,-2): Stage 4 & hybrid faction persist in SectorDeltaLog!
    manager.warmupAround(960, 0, 0);
    expect(manager.getSector(-3, -2)).toBeUndefined();
    manager.warmupAround(-480, -320, 0);
    const reloaded = manager.getSector(-3, -2)!;
    const reloadedMega = reloaded.megastructures[0]!;
    expect(reloadedMega.currentStage).toBe(4);
    expect(reloadedMega.hybridFactionId).toBe(adoptingFaction);
    for (const id of adv3.mountedPartIds) {
      expect(reloaded.destructibleParts.has(id)).toBe(true);
    }

    manager.dispose();
    mat.dispose();
  });

  it('2. Cross-Faction Architectural Grafting: all 4 graft kinds audit clean, mount with PlateColliders & supportParentIds, collapse when host is blasted, and persist across reload', () => {
    // 2a. Geometry audit across all 4 graft kinds
    for (let i = 0; i < ALL_GRAFT_KINDS.length; i++) {
      const graftKind = ALL_GRAFT_KINDS[i]!;
      const rec: GraftedAdditionRecord = {
        graftId: `audit_graft_${graftKind}`,
        hostNodeId: 'host_0',
        factionId: i % 2 === 0 ? 'weavers' : 'archivists',
        graftKind,
        position: [10, 8, -12],
        yaw: 0.45 * i,
        scale: 1.0,
        timestamp: 1000,
      };
      const built = buildCrossFactionGraftPart(rec);
      const report = auditGeometry(built.geometry, {
        maxTriangles: 4000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(report.ok, `${graftKind}: ${report.issues.join('; ')}`).toBe(true);
      if (graftKind === 'overlook_deck_ramp') {
        expect(built.worldPlatePolygons.length).toBe(2);
      }
      built.geometry.dispose();
    }

    // 2b. Live mounting, persistence across reload, and real collapse cascade when host is blasted
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      deltaLog,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(-320, -320, 0);

    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const sec = manager.getSector(-2, -2)!;
    const mega = sec.megastructures[0]!;
    const hostPillar = Array.from(sec.destructibleParts.values()).find(
      (p) => p.spec.megastructureId === mega.id && p.spec.kind === 'pillar' && p.spec.buildStage === 0,
    )!;
    expect(hostPillar).toBeDefined();

    const competingFaction = pickCompetingFaction(sec.biomeId, 3);
    expect(competingFaction).not.toBe(biomeToOwnerFaction(sec.biomeId));

    const hostCenter = hostPillar.spec.bounds.getCenter(new THREE.Vector3());
    const graftRecord: GraftedAdditionRecord = {
      graftId: 'graft_test_overlook_0',
      hostNodeId: hostPillar.spec.id,
      hostMegastructureId: mega.id,
      factionId: competingFaction,
      graftKind: 'overlook_deck_ramp',
      position: [hostCenter.x + 2.2, hostPillar.spec.bounds.min.y + 4.5, hostCenter.z],
      yaw: 0.6,
      scale: 1.0,
      timestamp: 2000,
    };

    const mounted = manager.mountGrandPlanAddition(-2, -2, graftRecord, true);
    expect(mounted).not.toBeNull();
    expect(mounted!.spec.supportParentIds).toContain(hostPillar.spec.id);
    expect(mounted!.spec.factionId).toBe(competingFaction);

    // Visual == Collider exact alignment & drivable PlateColliders mounted
    const liveBounds = computeMeshWorldBounds(mounted!.mesh);
    expect(Math.abs(liveBounds.min.x - mounted!.wallCollider.worldBounds.min.x)).toBeLessThan(1e-3);
    expect(Math.abs(liveBounds.max.y - mounted!.wallCollider.worldBounds.max.y)).toBeLessThan(1e-3);
    const graftPlates = sec.plateColliders.filter((p) => p.plateId === graftRecord.graftId);
    expect(graftPlates.length).toBe(2);
    expect(graftPlates.every((p) => p.normal[1] >= 0.85)).toBe(true);

    // Unload and reload sector (-2,-2): grafted addition survives in SectorDeltaLog!
    manager.warmupAround(640, 0, 0);
    expect(manager.getSector(-2, -2)).toBeUndefined();
    manager.warmupAround(-320, -320, 0);
    const reloaded = manager.getSector(-2, -2)!;
    expect(reloaded.destructibleParts.has(graftRecord.graftId)).toBe(true);
    expect(reloaded.plateColliders.filter((p) => p.plateId === graftRecord.graftId).length).toBe(2);

    // Blast the host pillar -> grafted addition cascades down & its PlateColliders disappear immediately!
    const reloadedHost = reloaded.destructibleParts.get(hostPillar.spec.id)!;
    const hitRes = destruction.applyHit(
      reloadedHost.spec.id,
      reloadedHost.mesh.position.clone(),
      new THREE.Vector3(0.5, 0.1, -0.8).normalize(),
      300,
    );
    expect(hitRes.destroyed).toBe(true);
    expect(hitRes.cascadedCount).toBeGreaterThanOrEqual(1);
    expect(reloaded.destructibleParts.has(graftRecord.graftId)).toBe(false);
    expect(reloaded.plateColliders.some((p) => p.plateId === graftRecord.graftId)).toBe(false);

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('3. WorldMapStore Grand Plan POI Sync: records grand_plan_site markers for staged megastructures and live grafts', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-320, -320, 1);

    // Mount a cross-faction graft in (-2,-2) so both 'staged' (in (-3,-2)/(-1,-2)) and 'grafted' POIs appear
    const sec0 = manager.getSector(-2, -2)!;
    const host = Array.from(sec0.destructibleParts.values()).find((p) => p.spec.kind === 'pillar')!;
    manager.mountGrandPlanAddition(
      -2,
      -2,
      {
        graftId: 'graft_map_poi_test',
        hostNodeId: host.spec.id,
        hostMegastructureId: host.spec.megastructureId,
        factionId: 'architects',
        graftKind: 'faction_spire_crown',
        position: [host.mesh.position.x, host.spec.bounds.max.y, host.mesh.position.z],
        yaw: 0,
        scale: 1,
        timestamp: 3000,
      },
      true,
    );

    const store = new WorldMapStore();
    store.syncFromSectorManager(manager);

    const gpMarkers = store
      .getExploredSectors()
      .flatMap((s) => s.markers.filter((m) => m.kind === 'grand_plan_site'));
    expect(gpMarkers.some((m) => m.grandPlanStatus === 'staged' && m.label.includes('GRAND PLAN'))).toBe(
      true,
    );
    expect(
      gpMarkers.some((m) => m.grandPlanStatus === 'grafted' && m.label.includes('GRAFT EXPANSION')),
    ).toBe(true);

    manager.dispose();
    mat.dispose();
  });

  it('4. DataStreamSystem & Actor Events: emits exact 90-degree orthogonal bus streams across all 4 kinds, animates ambient sky-bus trains with zero NaNs, and registers 0 new shaders', () => {
    const shaderCountBefore = defaultShaderRegistry.count;
    expect(shaderCountBefore).toBe(4);

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const trackedMats: THREE.ShaderMaterial[] = [];
    const dataStreams = new DataStreamSystem({
      scene,
      onMaterialCreated: (m) => trackedMats.push(m),
      seed: 42019,
    });

    // Zero new shaders added to registry; every material reuses canonical tronRibbonEffect
    expect(defaultShaderRegistry.count).toBe(4);
    expect(trackedMats.length).toBeGreaterThan(0);
    expect(trackedMats.every((m) => m.name === 'tronRibbonEffect')).toBe(true);

    // Emit all 4 stream kinds and verify exact right-angle 90° orthogonal waypoints
    const kinds: DataStreamKind[] = [
      'gate_dispatch',
      'harvester_handoff',
      'builder_blueprint',
      'enforcer_alert',
    ];
    for (let i = 0; i < kinds.length; i++) {
      const from = new THREE.Vector3(i * 10, 6 + i * 2, i * -8);
      const to = new THREE.Vector3(i * 10 + 18, 16 + i * 2, i * -8 - 22);
      expect(dataStreams.emitStream(from, to, 0x2cf6ff, kinds[i]!)).toBe(true);
    }

    const waypoints = dataStreams.getActiveStreamWaypoints();
    expect(waypoints.length).toBe(4);
    for (const wp of waypoints) {
      // p0 -> p1 changes only X; p1 -> p2 changes only Y; p2 -> p3 changes only Z
      expect(wp.p1[1]).toBe(wp.p0[1]);
      expect(wp.p1[2]).toBe(wp.p0[2]);
      expect(wp.p2[0]).toBe(wp.p1[0]);
      expect(wp.p2[2]).toBe(wp.p1[2]);
      expect(wp.p3[0]).toBe(wp.p2[0]);
      expect(wp.p3[1]).toBe(wp.p2[1]);
    }

    // Step simulation & verify ambient sky-bus packet trains have zero NaNs
    const playerPos = new THREE.Vector3(120, 8, -45);
    for (let step = 0; step < 12; step++) {
      dataStreams.update(0.05, step * 0.05, playerPos, 0xff2e97);
    }
    const stats = dataStreams.getStats();
    expect(stats.activeStreams).toBe(4);
    expect(stats.totalStreamsEmitted).toBe(4);
    expect(stats.ambientPackets).toBe(AMBIENT_TRAIN_COUNT);

    const instArr = dataStreams.getAmbientInstancedMesh().instanceMatrix.array;
    for (let i = 0; i < instArr.length; i++) {
      expect(Number.isFinite(instArr[i]!)).toBe(true);
    }

    // Wire ActorSystem with DataStreamSystem and verify live demo emits streams cleanly
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-480, -320, 0);
    const factionSystem = new FactionSystem();
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const emittedKinds: DataStreamKind[] = [];
    const actorSystem = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem,
      surfaceMaterial: mat,
      dataStreamSystem: dataStreams,
      onDataStreamEmit: (kind) => emittedKinds.push(kind),
    });

    const sec10 = manager.getSector(-3, -2)!;
    const mega10 = sec10.megastructures[0]!;
    const demoRes = actorSystem.stageGrandPlanAndDataStreamDemo(
      mega10.id,
      -3,
      -2,
      new THREE.Vector3(mega10.center[0], mega10.center[1] + 5, mega10.center[2]),
      new THREE.Vector3(mega10.center[0] + 45, mega10.center[1] + 2, mega10.center[2] + 45),
    );
    expect(demoRes.streamsEmitted).toBeGreaterThanOrEqual(4);
    expect(emittedKinds).toContain('builder_blueprint');
    expect(emittedKinds).toContain('harvester_handoff');
    expect(emittedKinds).toContain('gate_dispatch');
    expect(emittedKinds).toContain('enforcer_alert');
    expect(defaultShaderRegistry.count).toBe(4);

    actorSystem.dispose();
    destruction.dispose();
    quantaSystem.dispose();
    manager.dispose();
    dataStreams.dispose();
    mat.dispose();
  });

  it('5. AudioEngine.playDataChatter runs safely in headless Node without Web Audio context', () => {
    const audio = new AudioEngine();
    expect(() => audio.playDataChatter(0.8, 0)).not.toThrow();
    expect(() => audio.playDataChatter(1.0, 2)).not.toThrow();
    expect(() => audio.playDataChatter(Number.NaN, -1)).not.toThrow();
    audio.setMuted(true);
    expect(() => audio.playDataChatter(0.6, 1)).not.toThrow();
    audio.dispose();
  });
});
