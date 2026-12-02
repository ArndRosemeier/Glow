import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DestructionSystem,
  HOT_CUT_GLOW_COLOR,
  SHARD_VARIANT_COUNT,
  SectorDeltaLog,
  buildFractureShardGeometry,
  createSharedShardLibrary,
} from '../src/destruction/index.ts';
import { PALETTE_BASE, PALETTE_GLOW, auditGeometry } from '../src/geometry/index.ts';
import { CameraRig, type CycleMotionState } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  SectorManager,
  generateSectorData,
  type SpatialParcel,
} from '../src/world/index.ts';

describe('SectorDeltaLog & streaming persistence', () => {
  it('tracks destroyed nodes, destroyed plates, cleared parcels, and built structures per sector', () => {
    const log = new SectorDeltaLog();
    expect(log.getTotalDestroyedCount()).toBe(0);
    expect(log.getTotalClearedParcelCount()).toBe(0);

    expect(log.markNodeDestroyed(0, 0, 's_0_0_n_hero_spire_0_base')).toBe(true);
    expect(log.markNodeDestroyed(0, 0, 's_0_0_n_hero_spire_0_base')).toBe(false);
    expect(log.isNodeDestroyed(0, 0, 's_0_0_n_hero_spire_0_base')).toBe(true);
    expect(log.isNodeDestroyed(1, 0, 's_0_0_n_hero_spire_0_base')).toBe(false);

    // Same ID marked as both node and plate counts once toward unique destroyed count
    expect(log.markNodeDestroyed(0, 0, 's_0_0_n_cantilever_plate_0')).toBe(true);
    expect(log.markPlateDestroyed(0, 0, 's_0_0_n_cantilever_plate_0')).toBe(true);
    expect(log.isPlateDestroyed(0, 0, 's_0_0_n_cantilever_plate_0')).toBe(true);
    expect(log.getTotalDestroyedCount()).toBe(2);

    // Distinct plate-only entry also increments total
    expect(log.markPlateDestroyed(-1, 2, 'plate_only_id')).toBe(true);
    expect(log.getTotalDestroyedCount()).toBe(3);

    expect(log.markParcelCleared(0, 0, 's_0_0_p_hero_spire_lot_0')).toBe(true);
    expect(log.isParcelCleared(0, 0, 's_0_0_p_hero_spire_lot_0')).toBe(true);
    expect(log.getTotalClearedParcelCount()).toBe(1);

    log.recordBuiltStructure(0, 0, {
      id: 'npc_tower_1',
      parcelId: 's_0_0_p_hero_spire_lot_0',
      kind: 'spire',
      position: [10, 6, -20],
      rotation: [0, 0.5, 0],
      scale: [1, 1, 1],
    });
    expect(log.getBuiltStructures(0, 0).length).toBe(1);

    log.clear();
    expect(log.getTotalDestroyedCount()).toBe(0);
    expect(log.getTotalClearedParcelCount()).toBe(0);
    expect(log.isNodeDestroyed(0, 0, 's_0_0_n_hero_spire_0_base')).toBe(false);
  });

  it('persists destroyed nodes, plates, and cleared parcels across sector unload & reload', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      deltaLog,
      seed: 4201,
      streamRadius: 1,
      moteCount: 12,
    });

    manager.warmupAround(-480, -480, 1);
    let targetSector = manager.getSector(-3, -3)!;
    let spireBase = Array.from(targetSector.destructibleParts.values()).find(
      (p) =>
        p.spec.parcelId !== null &&
        manager.getSupportChildren(p.spec.id).some((c) => manager.getSupportChildren(c.spec.id).length > 0),
    );
    if (!spireBase) {
      for (const sec of manager.getActiveSectors()) {
        const found = Array.from(sec.destructibleParts.values()).find(
          (p) =>
            p.spec.parcelId !== null &&
            manager.getSupportChildren(p.spec.id).some((c) => manager.getSupportChildren(c.spec.id).length > 0),
        );
        if (found) {
          targetSector = sec;
          spireBase = found;
          break;
        }
      }
    }
    expect(spireBase).toBeDefined();
    const { sx: targetSx, sz: targetSz } = targetSector;

    const parcelId = spireBase!.spec.parcelId!;
    const children = manager.getSupportChildren(spireBase!.spec.id);
    expect(children.length).toBeGreaterThan(0);

    // Detach all parts belonging to spire so its parcel flips to cleared
    const detachedBase = manager.detachDestructiblePart(spireBase!.spec.id)!;
    detachedBase.part.mesh.geometry.dispose();
    const mid = children[0]!;
    const crownList = manager.getSupportChildren(mid.spec.id);
    const detachedMid = manager.detachDestructiblePart(mid.spec.id)!;
    detachedMid.part.mesh.geometry.dispose();
    for (const c of crownList) {
      const d = manager.detachDestructiblePart(c.spec.id)!;
      d.part.mesh.geometry.dispose();
    }

    expect(deltaLog.isNodeDestroyed(targetSx, targetSz, spireBase!.spec.id)).toBe(true);
    expect(deltaLog.isParcelCleared(targetSx, targetSz, parcelId)).toBe(true);

    // Stream far away to unload target sector, then stream back and reload it
    manager.warmupAround(SECTOR_SIZE * 5, SECTOR_SIZE * 5, 1);
    expect(manager.getSector(targetSx, targetSz)).toBeUndefined();

    manager.warmupAround(-480, -480, 1);
    const reloaded = manager.getSector(targetSx, targetSz)!;
    expect(reloaded.destructibleParts.has(spireBase!.spec.id)).toBe(false);
    expect(reloaded.structuralNodes.some((n) => n.id === spireBase!.spec.id)).toBe(false);
    const reloadedParcel = reloaded.parcels.find((p) => p.id === parcelId)!;
    expect(reloadedParcel.state).toBe('cleared');

    manager.dispose();
    sharedMat.dispose();
  });
});

describe('fractureGeometry (zero voxels, hot laser-sliced cut edges)', () => {
  it('passes auditGeometry for custom shards and all 8 shared library variants', () => {
    const custom = buildFractureShardGeometry(
      2.2,
      0.85,
      1.5,
      PALETTE_BASE.obsidian,
      PALETTE_GLOW.cyan,
      777,
    );
    const customAudit = auditGeometry(custom);
    expect(customAudit.ok, customAudit.issues.join('; ')).toBe(true);
    expect(customAudit.triangleCount).toBeGreaterThanOrEqual(8);
    expect(customAudit.nonFiniteCount).toBe(0);
    expect(customAudit.badNormalCount).toBe(0);
    expect(customAudit.degenerateTriangleCount).toBe(0);

    // Confirm both glossy exterior faces AND blazing molten-orange cut faces exist
    const glowAttr = custom.getAttribute('aGlowColor');
    const paramsAttr = custom.getAttribute('aMatParams');
    let hasHotCut = false;
    let hasExterior = false;
    for (let i = 0; i < glowAttr.count; i++) {
      const gx = glowAttr.getX(i);
      const gy = glowAttr.getY(i);
      const gz = glowAttr.getZ(i);
      const emissive = paramsAttr.getY(i);
      if (
        Math.abs(gx - HOT_CUT_GLOW_COLOR[0]) < 0.02 &&
        Math.abs(gy - HOT_CUT_GLOW_COLOR[1]) < 0.02 &&
        Math.abs(gz - HOT_CUT_GLOW_COLOR[2]) < 0.02 &&
        emissive >= 2.2
      ) {
        hasHotCut = true;
      }
      if (Math.abs(gx - PALETTE_GLOW.cyan[0]) < 0.05 && emissive < 1.5) {
        hasExterior = true;
      }
    }
    expect(hasHotCut).toBe(true);
    expect(hasExterior).toBe(true);
    custom.dispose();

    const library = createSharedShardLibrary(9103);
    expect(library.geometries.length).toBe(SHARD_VARIANT_COUNT);
    for (const variant of library.variants) {
      const audit = auditGeometry(variant.geometry);
      expect(audit.ok, `Shard variant ${variant.index}: ${audit.issues.join('; ')}`).toBe(true);
      expect(audit.triangleCount).toBeGreaterThanOrEqual(8);
    }
    library.dispose();
  });

  it('passes auditGeometry on all destructible parts across all 4 biomes', () => {
    const sectors: ReadonlyArray<[number, number]> = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ];
    for (const [sx, sz] of sectors) {
      const data = generateSectorData(sx, sz, 4201);
      expect(data.destructibleParts.length).toBeGreaterThan(0);
      for (const part of data.destructibleParts) {
        const audit = auditGeometry(part.geometry);
        expect(audit.ok, `${part.id} issues: ${audit.issues.join('; ')}`).toBe(true);
        part.geometry.dispose();
      }
      data.staticGeometry.dispose();
      for (const lm of data.animatedLandmarks) lm.geometry.dispose();
    }
  });
});

describe('DestructionSystem support-graph collapse, rigid-body physics & world sync', () => {
  it('handles partial damage chips, cascades upper tiers into falling rigid bodies, shatters on impact, and clears parcel', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      seed: 4201,
      streamRadius: 1,
      moteCount: 8,
    });
    manager.warmupAround(-480, -480, 1);

    const clearedParcels: SpatialParcel[] = [];
    let collapseEvents = 0;

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: sharedMat,
      onStructureCollapse: () => {
        collapseEvents++;
      },
      onParcelCleared: (parcel) => {
        clearedParcels.push(parcel);
      },
    });

    const weaverSector = manager.getSector(-3, -3)!;
    // Verify every mounted destructible mesh shares the exact ONE canonical material
    for (const part of weaverSector.destructibleParts.values()) {
      expect(part.mesh.material).toBe(sharedMat);
    }

    // Locate a 3-tier spire base (base -> mid -> crown) across warmed Weaver sectors
    let spireBase = Array.from(weaverSector.destructibleParts.values()).find(
      (p) =>
        p.spec.parcelId !== null &&
        manager.getSupportChildren(p.spec.id).some((c) => manager.getSupportChildren(c.spec.id).length > 0),
    );
    if (!spireBase) {
      for (const sec of manager.getActiveSectors()) {
        const found = Array.from(sec.destructibleParts.values()).find(
          (p) =>
            p.spec.parcelId !== null &&
            manager.getSupportChildren(p.spec.id).some((c) => manager.getSupportChildren(c.spec.id).length > 0),
        );
        if (found) {
          spireBase = found;
          break;
        }
      }
    }
    expect(spireBase).toBeDefined();
    const hitPoint = spireBase!.mesh.position.clone();
    const hitDir = new THREE.Vector3(0, 0, -1);

    // 1. Partial strike spawns chips but leaves tower intact
    const partialDmg = Math.max(10, Math.floor(spireBase!.spec.maxHp * 0.5));
    const partial = destruction.applyHit(spireBase!.spec.id, hitPoint, hitDir, partialDmg);
    expect(partial.handled).toBe(true);
    expect(partial.destroyed).toBe(false);
    expect(partial.remainingHp).toBe(spireBase!.spec.maxHp - partialDmg);
    expect(destruction.getStats().activeShards).toBeGreaterThanOrEqual(4);
    expect(destruction.getStats().activeFallingBodies).toBe(0);

    // 2. Second strike shears base and cascades upper tiers into FallingRigidAssemblies
    const lethal = destruction.applyHit(spireBase!.spec.id, hitPoint, hitDir, spireBase!.spec.maxHp);
    expect(lethal.handled).toBe(true);
    expect(lethal.destroyed).toBe(true);
    expect(lethal.cascadedCount).toBeGreaterThanOrEqual(2);
    expect(lethal.clearedParcelIds.length).toBe(1);
    expect(clearedParcels.length).toBe(1);
    expect(clearedParcels[0]!.state).toBe('cleared');

    const midStats = destruction.getStats();
    expect(midStats.destroyedStructures).toBeGreaterThanOrEqual(3);
    expect(midStats.activeFallingBodies).toBeGreaterThanOrEqual(2);
    expect(midStats.activeShards).toBeGreaterThanOrEqual(16);
    expect(midStats.clearedParcels).toBe(1);
    expect(collapseEvents).toBeGreaterThanOrEqual(1);

    // 3. Raycast no longer hits the destroyed spire base
    const rayFrom = hitPoint.clone().add(new THREE.Vector3(0, 0, 28));
    const postRay = manager.raycast(rayFrom, new THREE.Vector3(0, 0, -1), 40);
    expect(postRay?.structureId).not.toBe(spireBase!.spec.id);

    // 4. Advance physics ~3.4s so falling rigid bodies tumble under gravity & shatter into shards
    for (let step = 0; step < 85; step++) {
      destruction.update(0.04, manager);
    }
    const afterStats = destruction.getStats();
    expect(afterStats.activeFallingBodies).toBe(0);
    expect(afterStats.activeShards).toBeGreaterThan(0);

    destruction.dispose();
    manager.dispose();
    sharedMat.dispose();
  });

  it('removes destroyed cantilevered plates from sampleSurface and raycast immediately', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      seed: 4201,
      streamRadius: 1,
      moteCount: 8,
    });
    manager.warmupAround(-320, -320, 1);

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: sharedMat,
    });

    const weaverSector = manager.getSector(-2, -2)!;
    const plateCollider = weaverSector.plateColliders.find((p) =>
      Boolean(p.plateId?.includes('cantilever_plate')),
    )!;
    expect(plateCollider).toBeDefined();
    const plateId = plateCollider.plateId!;

    const cx = (plateCollider.vertices[0]![0] + plateCollider.vertices[1]![0] + plateCollider.vertices[2]![0]) / 3;
    const cz = (plateCollider.vertices[0]![2] + plateCollider.vertices[1]![2] + plateCollider.vertices[2]![2]) / 3;

    // Before destruction: drivable plate surface
    const beforeSample = manager.sampleSurface(cx, cz);
    expect(beforeSample.surfaceType).toBe('plate');
    expect(beforeSample.height).toBeGreaterThan(ABYSS_Y + 10);

    // Single crisp 38-damage Energy Bolt shatters the 35-HP cracked cantilevered plate
    const hitRes = destruction.applyHit(
      plateId,
      new THREE.Vector3(cx, beforeSample.height, cz),
      new THREE.Vector3(0, -0.4, -0.9),
      38,
    );
    expect(hitRes.destroyed).toBe(true);
    expect(destruction.getStats().activeFallingBodies).toBe(1);

    // Immediately after destruction: sampleSurface drops off the plate onto lower terrain or chasm abyss!
    const afterSample = manager.sampleSurface(cx, cz);
    expect(afterSample.surfaceType).not.toBe('plate');
    expect(afterSample.height).toBeLessThan(beforeSample.height - 0.1);

    // Raycast directly downward no longer hits that plate
    const rayHit = manager.raycast(new THREE.Vector3(cx, beforeSample.height + 12, cz), new THREE.Vector3(0, -1, 0), 80);
    expect(rayHit?.structureId).not.toBe(plateId);

    destruction.dispose();
    manager.dispose();
    sharedMat.dispose();
  });

  it('applies and decays camera trauma shake cleanly in CameraRig', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1000);
    const rig = new CameraRig(camera, { initialZoom: 0.8 });
    const mockWorld = {
      sampleSurface: () => ({
        height: 0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'highway' as const,
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: () => null,
    };
    const state: CycleMotionState = {
      position: new THREE.Vector3(0, 6, 0),
      velocity: new THREE.Vector3(0, 0, -20),
      forward: new THREE.Vector3(0, 0, -1),
      surfaceNormal: new THREE.Vector3(0, 1, 0),
      speed: 20,
      forwardSpeed: 20,
      maxSpeed: 80,
      yaw: 0,
      bankAngle: 0,
      pitchAngle: 0,
      grounded: true,
      boosting: false,
      airtime: 0,
      respawnFlash: 0,
      surfaceType: 'highway',
      biomeId: 'origamiReach',
      mode: 'sandbox',
      isGameOver: false,
      derezzCount: 0,
    };

    rig.update(0.016, state, mockWorld);
    const calmPos = camera.position.clone();

    rig.addTrauma(0.8);
    expect(rig.currentTrauma).toBeCloseTo(0.8, 4);
    rig.update(0.016, state, mockWorld);
    expect(camera.position.distanceTo(calmPos)).toBeGreaterThan(0.01);
    expect(rig.currentTrauma).toBeLessThan(0.8);

    for (let i = 0; i < 60; i++) {
      rig.update(0.02, state, mockWorld);
    }
    expect(rig.currentTrauma).toBe(0);
  });
});
