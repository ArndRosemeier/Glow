import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DestructionSystem } from '../src/destruction/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
  type Vec3,
} from '../src/geometry/index.ts';
import {
  CYCLE_HEAD_CLEARANCE,
  CameraRig,
  CycleController,
  type CycleMotionState,
  type PlayerInputState,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  MeshWallCollider,
  SectorManager,
  createWallCollisionAccumulator,
  generateSectorData,
  sampleTerrainSurface,
  type BiomeId,
  type DestructiblePartSpec,
  type PlateCollider,
  type StructuralKind,
} from '../src/world/index.ts';

function emptyInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    fire: false,
    ...overrides,
  };
}

function makeFlatPlateCollider(
  cx: number,
  y: number,
  cz: number,
  halfX: number,
  halfZ: number,
  plateId?: string,
): PlateCollider {
  const vertices: Vec3[] = [
    [cx - halfX, y, cz - halfZ],
    [cx - halfX, y, cz + halfZ],
    [cx + halfX, y, cz + halfZ],
    [cx + halfX, y, cz - halfZ],
  ];
  return {
    vertices,
    normal: [0, 1, 0],
    planeD: y,
    minX: cx - halfX,
    maxX: cx + halfX,
    minZ: cz - halfZ,
    maxZ: cz + halfZ,
    surfaceType: 'plate',
    biomeId: 'origamiReach',
    plateId,
  };
}

function makeSlopedRampPlateCollider(
  cx: number,
  halfWidth: number,
  zStart: number,
  yStart: number,
  zEnd: number,
  yEnd: number,
): PlateCollider {
  // Ramp climbs as z goes from zStart -> zEnd (zEnd < zStart when driving -Z)
  const v0: Vec3 = [cx - halfWidth, yStart, zStart];
  const v1: Vec3 = [cx + halfWidth, yStart, zStart];
  const v2: Vec3 = [cx + halfWidth, yEnd, zEnd];
  const v3: Vec3 = [cx - halfWidth, yEnd, zEnd];

  const e1 = new THREE.Vector3(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]);
  const e2 = new THREE.Vector3(v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]);
  const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
  if (n.y < 0) n.negate();
  const planeD = n.x * v0[0] + n.y * v0[1] + n.z * v0[2];

  return {
    vertices: [v0, v1, v2, v3],
    normal: [n.x, n.y, n.z],
    planeD,
    minX: cx - halfWidth,
    maxX: cx + halfWidth,
    minZ: Math.min(zStart, zEnd),
    maxZ: Math.max(zStart, zEnd),
    surfaceType: 'plate',
    biomeId: 'origamiReach',
  };
}

function mountBoxPart(
  manager: SectorManager,
  sx: number,
  sz: number,
  opts: {
    id: string;
    kind: StructuralKind;
    center: [number, number, number];
    size: [number, number, number];
    maxHp?: number;
    supportParentId?: string | null;
    supportParentIds?: readonly string[];
    minSupportsRequired?: number;
    plateId?: string | null;
  },
): DestructiblePartSpec {
  const sector = manager.getSector(sx, sz)!;
  const builder = new VectorMeshBuilder();
  builder.addBox({
    center: [0, 0, 0],
    size: opts.size,
    style: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: PALETTE_GLOW.cyan,
    }),
  });
  const geometry = builder.toBufferGeometry();
  const mesh = new THREE.Mesh(geometry, manager.surfaceMaterial);
  mesh.name = opts.id;
  mesh.position.set(opts.center[0], opts.center[1], opts.center[2]);
  sector.group.add(mesh);

  const wallCollider = MeshWallCollider.fromMesh(mesh, opts.id);
  const spec: DestructiblePartSpec = {
    id: opts.id,
    kind: opts.kind,
    geometry,
    position: [...opts.center],
    rotation: [0, 0, 0],
    bounds: wallCollider.worldBounds.clone(),
    maxHp: opts.maxHp ?? 40,
    supportParentId: opts.supportParentId ?? null,
    supportParentIds: opts.supportParentIds ? [...opts.supportParentIds] : undefined,
    minSupportsRequired: opts.minSupportsRequired,
    parcelId: null,
    plateId: opts.plateId ?? null,
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.cyan,
  };

  sector.destructibleParts.set(opts.id, {
    spec,
    mesh,
    wallCollider,
    sx,
    sz,
    destroyed: false,
  });
  sector.structuralNodes.push({
    id: opts.id,
    kind: opts.kind,
    bounds: spec.bounds.clone(),
    supportParentId: spec.supportParentId,
    supportParentIds: spec.supportParentIds,
    minSupportsRequired: spec.minSupportsRequired,
  });
  return spec;
}

describe('Phase 3A — True 3D Multi-Level Surface/Ceiling Physics, Multi-Support DAG & Destructible Architecture', () => {
  it('1. selects the matching floor among 3 stacked tiers (y = 6, 17, 28) based on referenceY', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const sector = manager.getSector(0, 0)!;
    const tx = 18;
    const tz = 18;
    sector.plateColliders.push(
      makeFlatPlateCollider(tx, 6.0, tz, 8, 8, 'tier_1'),
      makeFlatPlateCollider(tx, 17.0, tz, 8, 8, 'tier_2'),
      makeFlatPlateCollider(tx, 28.0, tz, 8, 8, 'tier_3'),
    );

    expect(manager.sampleSurface(tx, tz, 6.0).height).toBeCloseTo(6.0, 3);
    expect(manager.sampleSurface(tx, tz, 17.0).height).toBeCloseTo(17.0, 3);
    expect(manager.sampleSurface(tx, tz, 28.0).height).toBeCloseTo(28.0, 3);
    // Mid-air between tier 1 and tier 2 selects tier 1 below, not tier 2 above
    expect(manager.sampleSurface(tx, tz, 12.0, 0.45).height).toBeCloseTo(6.0, 3);
    // Omitting referenceY preserves back-compat highest surface
    expect(manager.sampleSurface(tx, tz).height).toBeCloseTo(28.0, 3);

    manager.dispose();
    mat.dispose();
  });

  it('2. prevents low overhangs from teleporting a driving or jumping cycle upward onto an overhead deck', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const sector = manager.getSector(0, 0)!;
    // Clear existing structures/plates for an isolated corridor test at x = 0, z in [-40, 10]
    sector.plateColliders.length = 0;
    for (const part of sector.destructibleParts.values()) {
      sector.group.remove(part.mesh);
      part.mesh.geometry.dispose();
    }
    sector.destructibleParts.clear();

    // Lower deck at y = 6.0 and low overhang deck at y = 7.8 (no vertical blocking face at wheel height)
    sector.plateColliders.push(
      makeFlatPlateCollider(0, 6.0, -15, 10, 30, 'lower_deck'),
      makeFlatPlateCollider(0, 7.8, -18, 10, 12, 'overhang_deck'),
    );

    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, 6.0, 2),
      spawnYaw: 0,
    });

    const world: WorldQuery = {
      sampleSurface: (x, z, ry, ms) => manager.sampleSurface(x, z, ry, ms),
      sampleCeiling: (x, y, z, r, h) => manager.sampleCeiling(x, y, z, r, h),
      raycast: (o, d, m) => manager.raycast(o, d, m),
      resolveHorizontalCollision: (x, y, z, r) => manager.resolveHorizontalCollision(x, y, z, r),
    };

    // Drive straight under the y = 7.8 overhang deck -> stays cleanly at y = 6.0 without teleporting
    for (let i = 0; i < 60; i++) {
      controller.update(0.02, emptyInput({ forward: true }), world);
      expect(controller.position.y).toBeLessThan(6.2);
    }
    expect(controller.position.z).toBeLessThan(-18);
    expect(controller.position.y).toBeCloseTo(6.0, 1);

    // Ceiling guard check: even a floor only +0.9m above referenceY (normally within maxStepUp = 1.15)
    // is NEVER reachable from below when separated by a live ceiling underside at y = 6.8
    sector.plateColliders.push(makeFlatPlateCollider(24, 6.0, 0, 8, 8, 'guard_floor'));
    sector.plateColliders.push(makeFlatPlateCollider(24, 6.9, 0, 8, 8, 'guard_upper'));
    mountBoxPart(manager, 0, 0, {
      id: 'guard_ceiling_slab',
      kind: 'deck',
      center: [24, 7.05, 0],
      size: [14, 0.5, 14], // underside at y = 6.8
    });
    const guarded = manager.sampleSurface(24, 0, 6.0, 1.15);
    expect(guarded.height).toBeCloseTo(6.0, 2);

    manager.dispose();
    mat.dispose();
  });

  it('3. climbs a 28-degree interior ramp smoothly at 82 m/s boost from y = 6 to y = 18 with zero snag or clip', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const sector = manager.getSector(0, 0)!;
    sector.plateColliders.length = 0;
    for (const part of sector.destructibleParts.values()) {
      sector.group.remove(part.mesh);
      part.mesh.geometry.dispose();
    }
    sector.destructibleParts.clear();

    const yLo = 6.0;
    const yHi = 18.0;
    const slopeRad = (28 * Math.PI) / 180;
    const rampRun = (yHi - yLo) / Math.tan(slopeRad); // ~22.57m
    const zStart = 0;
    const zEnd = -rampRun;

    // Flush-joined entry deck [0, 32], 28 deg ramp [-22.57, 0], and upper landing deck [-70.57, -22.57]
    sector.plateColliders.push(
      makeFlatPlateCollider(0, yLo, zStart + 16, 12, 16, 'entry_deck'),
      makeSlopedRampPlateCollider(0, 12, zStart, yLo, zEnd, yHi),
      makeFlatPlateCollider(0, yHi, zEnd - 24, 12, 24, 'upper_deck'),
    );

    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, yLo, 12),
      spawnYaw: 0,
    });
    controller.setForwardSpeed(82);

    const world: WorldQuery = {
      sampleSurface: (x, z, ry, ms) => manager.sampleSurface(x, z, ry, ms),
      sampleCeiling: (x, y, z, r, h) => manager.sampleCeiling(x, y, z, r, h),
      raycast: (o, d, m) => manager.raycast(o, d, m),
      resolveHorizontalCollision: (x, y, z, r) => manager.resolveHorizontalCollision(x, y, z, r),
    };

    let minSpeedOnRamp = Infinity;
    let maxHeightErr = 0;
    for (let step = 0; step < 30; step++) {
      controller.update(0.025, emptyInput({ forward: true, boost: true }), world);
      if (controller.position.z <= zStart && controller.position.z >= zEnd) {
        const t = (zStart - controller.position.z) / rampRun;
        const expectedY = yLo + (yHi - yLo) * t;
        maxHeightErr = Math.max(maxHeightErr, Math.abs(controller.position.y - expectedY));
        minSpeedOnRamp = Math.min(minSpeedOnRamp, controller.speed);
      }
      if (controller.position.z < zEnd - 10) break;
    }

    expect(controller.position.z).toBeLessThan(zEnd - 8);
    expect(controller.position.y).toBeCloseTo(yHi, 1);
    expect(controller.grounded).toBe(true);
    expect(maxHeightErr).toBeLessThan(0.1);
    expect(minSpeedOnRamp).toBeGreaterThan(75);

    manager.dispose();
    mat.dispose();
  });

  it('4. enforces ceiling head-bump clearance and removes ceiling collision instantaneously on destruction', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
    });

    const sector = manager.getSector(0, 0)!;
    sector.plateColliders.length = 0;
    sector.plateColliders.push(makeFlatPlateCollider(0, 6.0, 0, 12, 12, 'floor'));

    // Roof slab with bottom face at y = 8.8 (2.8m above floor -> cycle head hits at y = 8.8 - 2.15 = 6.65)
    const roofSpec = mountBoxPart(manager, 0, 0, {
      id: 'test_roof_slab',
      kind: 'roof',
      center: [0, 9.2, 0],
      size: [14, 0.8, 14],
      maxHp: 30,
    });

    const ceilBefore = manager.sampleCeiling(0, 6.0, 0, 0.85, 8.0);
    expect(ceilBefore).not.toBeNull();
    expect(ceilBefore!.height).toBeCloseTo(8.8, 2);
    expect(ceilBefore!.normal.y).toBeLessThanOrEqual(-0.45);
    expect(ceilBefore!.sourceId).toBe(roofSpec.id);

    const world: WorldQuery = {
      sampleSurface: (x, z, ry, ms) => manager.sampleSurface(x, z, ry, ms),
      sampleCeiling: (x, y, z, r, h) => manager.sampleCeiling(x, y, z, r, h),
      raycast: (o, d, m) => manager.raycast(o, d, m),
    };

    // Jump beneath the roof -> clamped below roof.height - CYCLE_HEAD_CLEARANCE
    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, 6.0, 0),
    });
    let peakUnderRoof = 0;
    for (let i = 0; i < 20; i++) {
      controller.update(0.025, emptyInput({ jump: i === 0 }), world);
      peakUnderRoof = Math.max(peakUnderRoof, controller.position.y);
    }
    expect(peakUnderRoof).toBeLessThanOrEqual(8.8 - CYCLE_HEAD_CLEARANCE + 0.02);

    // Destroy the roof -> ceiling collision vanishes instantaneously
    const res = destruction.applyHit(
      roofSpec.id,
      new THREE.Vector3(0, 9.2, 0),
      new THREE.Vector3(0, 1, 0),
      100,
    );
    expect(res.destroyed).toBe(true);
    expect(manager.sampleCeiling(0, 6.0, 0, 0.85, 8.0)).toBeNull();

    // Jumping now rises cleanly past the former ceiling height
    controller.resetRun(new THREE.Vector3(0, 6.0, 0));
    let peakOpenSky = 0;
    for (let i = 0; i < 24; i++) {
      controller.update(0.025, emptyInput({ jump: i === 0 }), world);
      peakOpenSky = Math.max(peakOpenSky, controller.position.y);
    }
    expect(peakOpenSky).toBeGreaterThan(8.8);

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('5. clamps indoor CameraRig below ceiling and pulls boom inward ahead of enclosing walls', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const sector = manager.getSector(0, 0)!;
    sector.plateColliders.length = 0;
    sector.plateColliders.push(makeFlatPlateCollider(0, 6.0, 0, 14, 14, 'vault_floor'));

    // Low vault ceiling at y = 8.4 (center 8.8, height 0.8) and rear wall at z = 3.5 (center 3.8, depth 0.6)
    mountBoxPart(manager, 0, 0, {
      id: 'vault_ceiling',
      kind: 'roof',
      center: [0, 8.8, 0],
      size: [18, 0.8, 18],
    });
    mountBoxPart(manager, 0, 0, {
      id: 'vault_rear_wall',
      kind: 'wall',
      center: [0, 7.6, 3.8],
      size: [18, 4.0, 0.6],
    });

    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1000);
    const rig = new CameraRig(camera, { initialZoom: 1.0 });
    const world: WorldQuery = {
      sampleSurface: (x, z, ry, ms) => manager.sampleSurface(x, z, ry, ms),
      sampleCeiling: (x, y, z, r, h) => manager.sampleCeiling(x, y, z, r, h),
      raycast: (o, d, m) => manager.raycast(o, d, m),
      raycastWalls: (o, d, m) => manager.raycastWalls(o, d, m),
    };

    const state: CycleMotionState = {
      position: new THREE.Vector3(0, 6.0, 0),
      velocity: new THREE.Vector3(0, 0, -10),
      forward: new THREE.Vector3(0, 0, -1),
      surfaceNormal: new THREE.Vector3(0, 1, 0),
      speed: 10,
      forwardSpeed: 10,
      maxSpeed: 82,
      yaw: 0,
      bankAngle: 0,
      pitchAngle: 0,
      grounded: true,
      boosting: false,
      airtime: 0,
      respawnFlash: 0,
      surfaceType: 'plate',
      biomeId: 'origamiReach',
      mode: 'sandbox',
      isGameOver: false,
      derezzCount: 0,
    };

    rig.update(0.016, state, world);

    // Camera pulled inside the z = 3.5 rear wall and clamped <= 8.4 - 0.55 = 7.85
    expect(camera.position.z).toBeLessThan(3.5);
    expect(camera.position.z).toBeGreaterThan(0.4);
    expect(camera.position.y).toBeLessThanOrEqual(8.4 - 0.55 + 1e-3);
    expect(camera.position.y).toBeGreaterThanOrEqual(6.0 + 1.05 - 1e-3);

    manager.dispose();
    mat.dispose();
  });

  it('6. resolves multi-parent structural DAG collapses using supportParentIds and minSupportsRequired', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
    });

    const sector = manager.getSector(0, 0)!;
    const p1 = mountBoxPart(manager, 0, 0, {
      id: 'dag_pillar_1',
      kind: 'pillar',
      center: [-6, 10, 0],
      size: [2, 8, 2],
      maxHp: 35,
    });
    const p2 = mountBoxPart(manager, 0, 0, {
      id: 'dag_pillar_2',
      kind: 'pillar',
      center: [6, 10, 0],
      size: [2, 8, 2],
      maxHp: 35,
    });

    // Dual-required mezzanine deck (needs BOTH pillars: minSupportsRequired = 2)
    const mezzanine = mountBoxPart(manager, 0, 0, {
      id: 'dag_mezzanine',
      kind: 'deck',
      center: [0, 12, 0],
      size: [14, 0.8, 8],
      maxHp: 50,
      supportParentIds: [p1.id, p2.id],
      minSupportsRequired: 2,
      plateId: 'dag_mezzanine_plate',
    });
    sector.plateColliders.push(makeFlatPlateCollider(0, 12.4, 0, 7, 4, 'dag_mezzanine_plate'));

    // Redundant roof (holds as long as at least 1 pillar stands: minSupportsRequired = 1)
    const roof = mountBoxPart(manager, 0, 0, {
      id: 'dag_roof',
      kind: 'roof',
      center: [0, 14.4, 0],
      size: [14, 0.8, 8],
      maxHp: 60,
      supportParentIds: [p1.id, p2.id],
      minSupportsRequired: 1,
    });

    // 1. Destroy pillar 1 -> mezzanine (requires 2) cascades, roof (requires 1) HOLDS!
    const hit1 = destruction.applyHit(
      p1.id,
      new THREE.Vector3(-6, 10, 0),
      new THREE.Vector3(0, 0, -1),
      100,
    );
    expect(hit1.destroyed).toBe(true);
    expect(hit1.cascadedCount).toBe(1);
    expect(manager.findDestructibleById(mezzanine.id)).toBeNull();
    expect(sector.plateColliders.some((c) => c.plateId === 'dag_mezzanine_plate')).toBe(false);
    expect(manager.findDestructibleById(roof.id)).not.toBeNull();

    // 2. Destroy pillar 2 -> roof now has 0 < 1 live supports -> cascades as falling slab!
    const hit2 = destruction.applyHit(
      p2.id,
      new THREE.Vector3(6, 10, 0),
      new THREE.Vector3(0, 0, -1),
      100,
    );
    expect(hit2.destroyed).toBe(true);
    expect(hit2.cascadedCount).toBe(1);
    expect(manager.findDestructibleById(roof.id)).toBeNull();
    expect(destruction.getStats().activeFallingBodies).toBeGreaterThanOrEqual(2);

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('7. ensures all standing non-mirror towers/architecture are destructible across all 4 biomes and terrain shows deep drivable 3D relief', () => {
    const standingKinds = new Set<StructuralKind>([
      'tower',
      'monolith',
      'pylon',
      'arch',
      'truss',
      'pillar',
      'wall',
      'rib',
      'roof',
      'ramp',
      'deck',
      'relay_gate',
    ]);

    const sectors: ReadonlyArray<{ sx: number; sz: number; biome: BiomeId }> = [
      { sx: -2, sz: -2, biome: 'origamiReach' },
      { sx: 2, sz: -2, biome: 'lattice' },
      { sx: 2, sz: 2, biome: 'alabasterArchive' },
      { sx: -2, sz: 2, biome: 'overclockForge' },
    ];

    for (const s of sectors) {
      const data = generateSectorData(s.sx, s.sz, 4201);
      expect(data.biomeId).toBe(s.biome);

      const destructibleIds = new Set(data.destructibleParts.map((p) => p.id));
      const landmarkNodeIds = new Set(
        data.animatedLandmarks.map((lm) => lm.nodeId).filter((id): id is string => Boolean(id)),
      );

      let standingCount = 0;
      let mirrorCount = 0;
      for (const node of data.structuralNodes) {
        if (node.kind === 'mirror_monolith') {
          mirrorCount++;
          expect(destructibleIds.has(node.id)).toBe(false);
          continue;
        }
        if (standingKinds.has(node.kind)) {
          standingCount++;
          const isDestructible = destructibleIds.has(node.id) || landmarkNodeIds.has(node.id);
          expect(isDestructible, `Standing node ${node.id} (${node.kind}) in ${s.biome} must be destructible`).toBe(
            true,
          );
        }
      }

      expect(standingCount).toBeGreaterThan(5);
      expect(mirrorCount).toBeGreaterThanOrEqual(1);

      data.staticGeometry.dispose();
      data.abyssGeometry?.dispose();
      for (const part of data.destructibleParts) part.geometry.dispose();
      for (const lm of data.animatedLandmarks) lm.geometry.dispose();
    }

    // Verify monumental 3D mountain relief (> 95m) with steep cliffs strictly >= 0.24 (> 0.12 rift wall threshold)
    let minH = Infinity;
    let maxH = -Infinity;
    let steepCount = 0;
    let drivableCount = 0;
    for (let x = -1200; x <= 1200; x += 40) {
      for (let z = -1200; z <= 1200; z += 40) {
        const sample = sampleTerrainSurface(x, z, 42019);
        if (sample.isChasm) continue;
        if (sample.height < minH) minH = sample.height;
        if (sample.height > maxH) maxH = sample.height;
        expect(sample.normal.y).toBeGreaterThanOrEqual(0.24);
        if (sample.normal.y < 0.72) steepCount++;
        else drivableCount++;
      }
    }
    expect(maxH - minH).toBeGreaterThan(95);
    expect(maxH).toBeGreaterThan(85);
    expect(minH).toBeLessThan(-14);
    expect(steepCount).toBeGreaterThan(10);
    expect(drivableCount).toBeGreaterThan(steepCount);
  });

  it('8. collides cleanly against 60° mountain cliffs via MeshWallCollider while cresting 22° mountain passes smoothly', () => {
    // Part A: 60° mountain cliff face (ny = cos(60°) = 0.50 < 0.58) blocks spider-climbing via MeshWallCollider
    const cliffBuilder = new VectorMeshBuilder();
    const cliffStyle = createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: PALETTE_GLOW.violet,
    });
    const cliffRun = 14;
    const cliffRise = cliffRun * Math.tan((60 * Math.PI) / 180); // ~24.25m
    const cliffStartZ = -10;
    const cliffEndZ = cliffStartZ - cliffRun;
    cliffBuilder.addQuad(
      [-20, 0, cliffStartZ],
      [20, 0, cliffStartZ],
      [20, cliffRise, cliffEndZ],
      [-20, cliffRise, cliffEndZ],
      cliffStyle,
    );
    const cliffGeom = cliffBuilder.toBufferGeometry();
    const cliffScene = new THREE.Scene();
    const cliffMesh = new THREE.Mesh(cliffGeom, createVectorSurfaceMaterial());
    cliffScene.add(cliffMesh);
    cliffMesh.updateMatrixWorld(true);
    const cliffCollider = MeshWallCollider.fromMesh(cliffMesh, 'test_60deg_cliff');
    expect(cliffCollider.wallTriangleCount).toBeGreaterThan(0);

    const cliffNormal = new THREE.Vector3(
      0,
      Math.cos((60 * Math.PI) / 180),
      Math.sin((60 * Math.PI) / 180),
    ).normalize();
    const cliffWorld: WorldQuery = {
      sampleSurface: (_x, z) => {
        if (z >= cliffStartZ) {
          return {
            height: 0,
            normal: new THREE.Vector3(0, 1, 0),
            surfaceType: 'canyon',
            slope: 0,
            biomeId: 'origamiReach',
          };
        }
        const t = Math.max(0, Math.min(1, (cliffStartZ - z) / cliffRun));
        return {
          height: t * cliffRise,
          normal: cliffNormal.clone(),
          surfaceType: 'canyon',
          slope: 1 - cliffNormal.y,
          biomeId: 'origamiReach',
        };
      },
      raycast: () => null,
      resolveHorizontalCollision: (x, y, z, r) => {
        const accum = createWallCollisionAccumulator();
        cliffCollider.resolveCircle(x, y, z, r, accum);
        return accum.maxPen > 0
          ? {
              pushX: accum.pushX,
              pushZ: accum.pushZ,
              normalX: accum.normalX,
              normalZ: accum.normalZ,
            }
          : null;
      },
    };

    const cliffCycle = new CycleController({
      spawnPosition: new THREE.Vector3(0, 0, 2),
      spawnYaw: 0,
    });
    for (let i = 0; i < 60; i++) {
      cliffCycle.update(0.025, emptyInput({ forward: true }), cliffWorld);
    }
    // Blocked cleanly at the base of the 60° cliff — NEVER spider-climbs up the cliff face!
    expect(cliffCycle.position.y).toBeLessThan(2.5);
    expect(cliffCycle.position.z).toBeGreaterThan(cliffStartZ - 2.5);

    cliffGeom.dispose();
    (cliffMesh.material as THREE.Material).dispose();

    // Part B: 22° mountain pass climb & crest stays grounded while cruising (>= 36 m/s)
    const passRise = 18;
    const passRun = passRise / Math.tan((22 * Math.PI) / 180); // ~44.55m
    const crestZ = -passRun;
    const passUpNormal = new THREE.Vector3(
      0,
      Math.cos((22 * Math.PI) / 180),
      Math.sin((22 * Math.PI) / 180),
    ).normalize();
    const passDownNormal = new THREE.Vector3(
      0,
      Math.cos((16 * Math.PI) / 180),
      -Math.sin((16 * Math.PI) / 180),
    ).normalize();

    const passWorld: WorldQuery = {
      sampleSurface: (_x, z) => {
        if (z > 0) {
          return {
            height: 0,
            normal: new THREE.Vector3(0, 1, 0),
            surfaceType: 'canyon',
            slope: 0,
            biomeId: 'origamiReach',
          };
        }
        if (z >= crestZ) {
          const t = -z / passRun;
          return {
            height: t * passRise,
            normal: passUpNormal.clone(),
            surfaceType: 'canyon',
            slope: 1 - passUpNormal.y,
            biomeId: 'origamiReach',
          };
        }
        const downDist = crestZ - z;
        return {
          height: Math.max(0, passRise - downDist * Math.tan((16 * Math.PI) / 180)),
          normal: passDownNormal.clone(),
          surfaceType: 'canyon',
          slope: 1 - passDownNormal.y,
          biomeId: 'origamiReach',
        };
      },
      raycast: () => null,
    };

    const passCycle = new CycleController({
      spawnPosition: new THREE.Vector3(0, 0, 20),
      spawnYaw: 0,
    });
    passCycle.setForwardSpeed(44);
    let minClimbSpeed = Infinity;
    let groundedAtCrest = false;
    for (let i = 0; i < 80; i++) {
      passCycle.update(0.025, emptyInput({ forward: true }), passWorld);
      if (passCycle.position.z < -5 && passCycle.position.z > crestZ + 5) {
        minClimbSpeed = Math.min(minClimbSpeed, passCycle.speed);
      }
      if (passCycle.position.z <= crestZ - 4 && passCycle.position.z >= crestZ - 12) {
        groundedAtCrest = groundedAtCrest || passCycle.grounded;
      }
    }
    expect(minClimbSpeed).toBeGreaterThanOrEqual(36);
    expect(groundedAtCrest).toBe(true);
    expect(passCycle.position.z).toBeLessThan(crestZ - 10);
  });
});
