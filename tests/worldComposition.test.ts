import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DestructionSystem } from '../src/destruction/index.ts';
import { SeededRandom, VectorMeshBuilder, auditGeometry } from '../src/geometry/index.ts';
import { CycleController, type PlayerInputState } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { WorldMapStore } from '../src/ui/index.ts';
import {
  ALL_CENTERPIECE_KINDS,
  CENTERPIECE_KIND_LABELS,
  SECTOR_SIZE,
  SectorManager,
  computeMeshWorldBounds,
  emitRegionalCenterpieceAt,
  evaluateDistrictZone,
  evaluateEWHighway,
  evaluateNSHighway,
  generateSectorData,
  getDominantBiome,
  getHighwayClearance,
  getMountainTunnelsForSector,
  getRegionalCenterpieceForSector,
  sampleTerrainSurface,
  type BiomeId,
  type DistrictZoneKind,
  type PlateCollider,
  type RegionalCenterpieceKind,
  type RegionalCenterpieceMeta,
  type SectorGenContext,
} from '../src/world/index.ts';

function emptyInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    ...overrides,
  };
}

describe('Phase 8A: Macro District Zoning & Negative-Space Contrast', () => {
  it('deterministically zones the world into expanse, megacity, and corridor with genuine negative-space tower density contrast (< 0.35x)', () => {
    const seed = 42019;
    const counts: Record<DistrictZoneKind, number> = {
      expanse: 0,
      megacity: 0,
      corridor: 0,
    };

    const expanseCoords: Array<readonly [number, number]> = [];
    const megacityCoords: Array<readonly [number, number]> = [];

    for (let sx = -10; sx <= 10; sx++) {
      for (let sz = -10; sz <= 10; sz++) {
        if (Math.abs(sx) <= 1 && Math.abs(sz) <= 1) continue;
        const z1 = evaluateDistrictZone(sx, sz, seed);
        const z2 = evaluateDistrictZone(sx, sz, seed);
        expect(z1).toEqual(z2);
        counts[z1.kind]++;
        if (z1.kind === 'expanse' && expanseCoords.length < 10) {
          expanseCoords.push([sx, sz]);
        } else if (z1.kind === 'megacity' && megacityCoords.length < 10) {
          megacityCoords.push([sx, sz]);
        }
      }
    }

    const totalOuter = counts.expanse + counts.megacity + counts.corridor;
    expect(counts.expanse / totalOuter).toBeGreaterThan(0.18);
    expect(counts.megacity / totalOuter).toBeGreaterThan(0.15);
    expect(counts.corridor / totalOuter).toBeGreaterThan(0.18);
    expect(expanseCoords.length).toBeGreaterThanOrEqual(8);
    expect(megacityCoords.length).toBeGreaterThanOrEqual(8);

    // Measure actual generated non-megastructure tower/monolith/pylon part density in expanse vs megacity
    const countTowers = (coords: ReadonlyArray<readonly [number, number]>): number => {
      let total = 0;
      for (const [sx, sz] of coords) {
        const data = generateSectorData(sx, sz, seed);
        const parts = data.destructibleParts.filter(
          (p) =>
            !p.megastructureId &&
            (p.kind === 'tower' || p.kind === 'monolith' || p.kind === 'pylon'),
        );
        total += parts.length;
        data.staticGeometry.dispose();
        data.abyssGeometry?.dispose();
        data.riftPlumesGeometry?.dispose();
        for (const p of data.destructibleParts) p.geometry.dispose();
        for (const l of data.animatedLandmarks) l.geometry.dispose();
        for (const b of data.elasticBumpers) b.geometry.dispose();
      }
      return total / coords.length;
    };

    const avgExpanseTowers = countTowers(expanseCoords);
    const avgMegacityTowers = countTowers(megacityCoords);
    expect(avgMegacityTowers).toBeGreaterThan(6);
    expect(avgExpanseTowers).toBeLessThan(avgMegacityTowers * 0.35);
  });
});

describe('Phase 8A: True Non-Heightfield Mountain Bore Tunnels', () => {
  it('audits curated & procedural Mountain Bore Tunnels with 0 defects, wide clear drive-through passage, real >=12m ceiling vault, and solid enclosing walls', () => {
    const seed = 42019;

    // 1. Verify curated hero tunnels exist in (-1, 0) and (0, 1) and pass geometry audit cleanly
    const curatedWest = getMountainTunnelsForSector(-1, 0, seed);
    const curatedSouth = getMountainTunnelsForSector(0, 1, seed);
    expect(curatedWest.length).toBe(1);
    expect(curatedSouth.length).toBe(1);
    expect(curatedWest[0]!.length).toBeGreaterThanOrEqual(140);
    expect(curatedSouth[0]!.length).toBeGreaterThanOrEqual(140);
    expect(curatedWest[0]!.width).toBeGreaterThanOrEqual(22);
    expect(curatedWest[0]!.height).toBeGreaterThanOrEqual(14);

    // Also scan outer highway sectors to verify deterministic procedural mountain tunnels exist
    let proceduralCount = 0;
    for (let sx = -12; sx <= 12; sx++) {
      for (let sz = -12; sz <= 12; sz++) {
        if ((sx === -1 && sz === 0) || (sx === 0 && sz === 1)) continue;
        const found = getMountainTunnelsForSector(sx, sz, seed);
        proceduralCount += found.length;
      }
    }
    expect(proceduralCount).toBeGreaterThanOrEqual(1);

    // 2. Audit full sector static geometry & hanging crystals for both curated tunnel sectors
    for (const [sx, sz] of [
      [-1, 0],
      [0, 1],
    ] as const) {
      const data = generateSectorData(sx, sz, seed);
      expect(data.tunnels.length).toBe(1);
      const staticAudit = auditGeometry(data.staticGeometry, {
        maxTriangles: 35_000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(staticAudit.ok, `sector (${sx},${sz}) static: ${staticAudit.issues.join('; ')}`).toBe(
        true,
      );

      const crystals = data.destructibleParts.filter((p) => p.id.includes('tunnel_crystal'));
      expect(crystals.length).toBeGreaterThanOrEqual(3);
      for (const c of crystals) {
        const cAudit = auditGeometry(c.geometry, {
          maxTriangles: 2000,
          maxDegenerateTriangles: 0,
          requireTronAttributes: true,
        });
        expect(cAudit.ok, `${c.id}: ${cAudit.issues.join('; ')}`).toBe(true);
      }

      data.staticGeometry.dispose();
      data.abyssGeometry?.dispose();
      data.riftPlumesGeometry?.dispose();
      for (const p of data.destructibleParts) p.geometry.dispose();
      for (const l of data.animatedLandmarks) l.geometry.dispose();
      for (const b of data.elasticBumpers) b.geometry.dispose();
    }

    // 3. Mount active sectors in SectorManager and probe full 152m bore centerline + ceiling + side walls
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: surfaceMat,
      seed,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 1);

    const activeTunnels = manager.getTunnelsInActiveSectors();
    expect(activeTunnels.length).toBeGreaterThanOrEqual(2);

    for (const tunnel of activeTunnels) {
      const steps = 16;
      const alongStart = tunnel.axis === 'ew' ? tunnel.startX : tunnel.startZ;
      const alongEnd = tunnel.axis === 'ew' ? tunnel.endX : tunnel.endZ;
      let ceilingHits = 0;

      for (let i = 1; i < steps; i++) {
        const s = alongStart + ((alongEnd - alongStart) * i) / steps;
        const ev =
          tunnel.axis === 'ew'
            ? evaluateEWHighway(s, tunnel.gridIndex, seed)
            : evaluateNSHighway(s, tunnel.gridIndex, seed);
        const cx = tunnel.axis === 'ew' ? s : ev.offset;
        const cz = tunnel.axis === 'ew' ? ev.offset : s;

        // Road surface must remain intact highway with zero heightmap bleed-through
        const surf = manager.sampleSurface(cx, cz, ev.height, 1.5);
        expect(surf.surfaceType).toBe('highway');
        expect(surf.height).toBeCloseTo(ev.height, 1);

        // Full centerline clear of any horizontal wall snag (even for wide 1.9m Hover-Tank!)
        const hit = manager.resolveHorizontalCollision(cx, surf.height, cz, 1.9, 0.95, 2.65);
        expect(hit, `${tunnel.id} obstructed at step ${i}/${steps}`).toBeNull();

        // Real overhead ceiling vault >= 12m headroom above floor
        const ceil = manager.sampleCeiling(cx, surf.height, cz, 0.85, 22.0);
        if (ceil) {
          ceilingHits++;
          expect(ceil.height - surf.height).toBeGreaterThanOrEqual(12.0);
        }
      }
      expect(ceilingHits).toBeGreaterThanOrEqual(steps - 2);

      // Side tunnel wall at ±11.6m from centerline MUST collide solidly
      const midAlong = (alongStart + alongEnd) * 0.5;
      const midEv =
        tunnel.axis === 'ew'
          ? evaluateEWHighway(midAlong, tunnel.gridIndex, seed)
          : evaluateNSHighway(midAlong, tunnel.gridIndex, seed);
      const wallX = tunnel.axis === 'ew' ? midAlong : midEv.offset + 11.6;
      const wallZ = tunnel.axis === 'ew' ? midEv.offset + 11.6 : midAlong;
      const sideWallHit = manager.resolveHorizontalCollision(wallX, midEv.height, wallZ, 1.45);
      expect(sideWallHit).not.toBeNull();
    }

    // 4. Verify WorldMapStore syncs mountain_tunnel POIs and sector zoneKind cleanly
    const mapStore = new WorldMapStore();
    mapStore.syncFromSectorManager(manager);
    const westSnap = mapStore.getSector(-1, 0);
    expect(westSnap).toBeDefined();
    expect(westSnap!.zoneKind).toBe('corridor');
    const tunnelMarkers = westSnap!.markers.filter((m) => m.kind === 'mountain_tunnel');
    expect(tunnelMarkers.length).toBe(2); // Both portal mouths
    expect(tunnelMarkers[0]!.tunnelLength).toBeGreaterThanOrEqual(140);

    manager.dispose();
    surfaceMat.dispose();
  });

  it('allows CycleController (Vector Cycle & Delta Wing) to drive and fly cleanly end-to-end through the 152m Mountain Bore Tunnel with zero snags or fall-through', () => {
    const seed = 42019;
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: surfaceMat,
      seed,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-160, 0, 1);

    const tunnel = manager.getTunnelsInActiveSectors().find((t) => t.sx === -1 && t.sz === 0)!;
    expect(tunnel).toBeDefined();

    // A. Ground drive-through along the curving E-W arterial highway from East portal (-84) -> West portal (-236)
    const startEv = evaluateEWHighway(tunnel.endX + 10, tunnel.gridIndex, seed);
    const cycle = new CycleController({
      spawnPosition: new THREE.Vector3(tunnel.endX + 10, startEv.height, startEv.offset),
      spawnYaw: Math.PI * 0.5, // Facing -X (West into the tunnel)
    });
    cycle.setForwardSpeed(42);

    let maxGroundDev = 0;
    for (let step = 0; step < 190 && cycle.position.x > tunnel.startX - 12; step++) {
      // Gently steer along the curving E-W highway centerline
      const aheadEv = evaluateEWHighway(cycle.position.x - 14, tunnel.gridIndex, seed);
      const targetYaw = Math.atan2(14, -(aheadEv.offset - cycle.position.z));
      const yawErr = Math.atan2(
        Math.sin(targetYaw - cycle.yaw),
        Math.cos(targetYaw - cycle.yaw),
      );
      cycle.update(
        0.025,
        emptyInput({
          forward: true,
          left: yawErr > 0.03,
          right: yawErr < -0.03,
        }),
        manager,
      );
      const surf = manager.sampleSurface(cycle.position.x, cycle.position.z, cycle.position.y, 1.5);
      maxGroundDev = Math.max(maxGroundDev, Math.abs(cycle.position.y - surf.height));
    }

    // Exited cleanly past the West portal with zero derezz and zero fall-through!
    expect(cycle.position.x).toBeLessThan(tunnel.startX - 5);
    expect(cycle.isGameOver).toBe(false);
    expect(cycle.getState().derezzCount).toBe(0);
    expect(maxGroundDev).toBeLessThan(2.5);

    // B. Delta Wing 3D flight straight through the 24m x 15m tunnel vault at mid-height
    const flyStartEv = evaluateEWHighway(tunnel.endX + 10, tunnel.gridIndex, seed);
    const wing = new CycleController({
      spawnPosition: new THREE.Vector3(tunnel.endX + 10, flyStartEv.height + 6.0, flyStartEv.offset),
      spawnYaw: Math.PI * 0.5,
    });
    wing.tryMorph('delta_wing', manager, { free: true });
    wing.position.set(tunnel.endX + 10, flyStartEv.height + 6.0, flyStartEv.offset);

    for (let step = 0; step < 160 && wing.position.x > tunnel.startX - 12; step++) {
      const aheadEv = evaluateEWHighway(wing.position.x - 18, tunnel.gridIndex, seed);
      const targetYaw = Math.atan2(18, -(aheadEv.offset - wing.position.z));
      const yawErr = Math.atan2(
        Math.sin(targetYaw - wing.yaw),
        Math.cos(targetYaw - wing.yaw),
      );
      const curEv = evaluateEWHighway(wing.position.x, tunnel.gridIndex, seed);
      const targetY = curEv.height + 6.5;
      wing.update(
        0.025,
        emptyInput({
          forward: true,
          jump: wing.position.y < targetY - 0.8,
          descend: wing.position.y > targetY + 0.8,
          left: yawErr > 0.03,
          right: yawErr < -0.03,
        }),
        manager,
      );
    }

    expect(wing.position.x).toBeLessThan(tunnel.startX - 5);
    expect(wing.isGameOver).toBe(false);
    expect(wing.getState().derezzCount).toBe(0);

    manager.dispose();
    surfaceMat.dispose();
  });
});

function createStandaloneCenterpieceContext(
  sx: number,
  sz: number,
  seed: number,
): {
  ctx: SectorGenContext;
  builder: VectorMeshBuilder;
  plates: PlateCollider[];
  centerpieces: RegionalCenterpieceMeta[];
} {
  const builder = new VectorMeshBuilder();
  const plates: PlateCollider[] = [];
  const centerpieces: RegionalCenterpieceMeta[] = [];
  const destructibleParts: SectorGenContext['destructibleParts'] = [];
  const structuralNodes: SectorGenContext['structuralNodes'] = [];
  const originX = sx * SECTOR_SIZE;
  const originZ = sz * SECTOR_SIZE;
  const half = SECTOR_SIZE * 0.5;
  const ctx: SectorGenContext = {
    sx,
    sz,
    seed,
    originX,
    originZ,
    minX: originX - half,
    maxX: originX + half,
    minZ: originZ - half,
    maxZ: originZ + half,
    districtZone: evaluateDistrictZone(sx, sz, seed),
    rng: new SeededRandom(seed ^ (sx * 73856093) ^ (sz * 19349663)),
    builder,
    parcels: [],
    structuralNodes,
    destructibleParts,
    plateColliders: plates,
    animatedLandmarks: [],
    megastructures: [],
    tunnels: [],
    centerpieces,
    relicShrines: [],
    elasticBumpers: [],
    addPlateCollider(vertices, surfaceType, biomeId, plateId) {
      if (vertices.length < 3) return null;
      const p0 = vertices[0]!;
      const p1 = vertices[1]!;
      const p2 = vertices[2]!;
      const e1x = p1[0] - p0[0];
      const e1y = p1[1] - p0[1];
      const e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0];
      const e2y = p2[1] - p0[1];
      const e2z = p2[2] - p0[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-6) return null;
      nx /= len;
      ny /= len;
      nz /= len;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const col: PlateCollider = {
        vertices,
        normal: [nx, ny, nz],
        planeD: nx * p0[0] + ny * p0[1] + nz * p0[2],
        minX: Math.min(...vertices.map((v) => v[0])),
        maxX: Math.max(...vertices.map((v) => v[0])),
        minZ: Math.min(...vertices.map((v) => v[2])),
        maxZ: Math.max(...vertices.map((v) => v[2])),
        surfaceType,
        biomeId,
        plateId,
      };
      plates.push(col);
      return col;
    },
    addParcel(localId, center, halfExtents, state, biomeId, purpose) {
      const p = { id: localId, center, halfExtents, state, biomeId, purpose };
      ctx.parcels.push(p);
      return p;
    },
    addStructuralNode(localId, kind, bounds, supportParentId = null) {
      const n = { id: localId, kind, bounds, supportParentId };
      structuralNodes.push(n);
      return n;
    },
    addDestructiblePart(input) {
      const spec = {
        id: `s_${sx}_${sz}_n_${input.localId}`,
        kind: input.kind,
        geometry: input.geometry,
        position: input.position,
        rotation: input.rotation ?? ([0, 0, 0] as [number, number, number]),
        bounds: input.bounds,
        maxHp: input.maxHp,
        supportParentId: input.supportParentId ?? null,
        supportParentIds: input.supportParentIds,
        minSupportsRequired: input.minSupportsRequired,
        buildStage: input.buildStage,
        megastructureId: input.megastructureId,
        parcelId: input.parcelId ?? null,
        plateId: input.plateId ?? null,
        baseColor: input.baseColor,
        glowColor: input.glowColor,
      };
      destructibleParts.push(spec);
      return spec;
    },
    addAnimatedLandmark(lm) {
      ctx.animatedLandmarks.push(lm);
    },
    addMegastructure(m) {
      ctx.megastructures.push(m);
    },
    addMountainTunnel(t) {
      ctx.tunnels.push(t);
    },
    addCenterpiece(cp) {
      centerpieces.push(cp);
    },
    addRelicShrine(s) {
      ctx.relicShrines.push(s);
    },
    addElasticBumper(b) {
      ctx.elasticBumpers.push(b);
    },
    isInsideMegastructure: () => false,
    isInsideTunnel: () => false,
    isInsideCenterpiece: () => false,
  };
  return { ctx, builder, plates, centerpieces };
}

describe('Phase 8B: Colossal 200m+ Regional Centerpieces, Megacity Sky-Bridges & Cliff Galleries', () => {
  it('audits all 4 Colossal Regional Centerpiece archetypes with 0 defects, grounded bedrock roots, Visual==Collider, and WorldMapStore POI sync', () => {
    const seed = 42019;

    // 1. Verify curated hero Tilted Broken Halo Ring exists in (1, -2) with highway clearance >= 28m
    const heroBiome = getDominantBiome(1 * SECTOR_SIZE, -2 * SECTOR_SIZE, seed);
    const heroMeta = getRegionalCenterpieceForSector(1, -2, heroBiome, seed);
    expect(heroMeta).not.toBeNull();
    expect(heroMeta!.kind).toBe('tilted_halo_ring');
    expect(heroMeta!.peakHeight).toBeGreaterThanOrEqual(160);
    expect(getHighwayClearance(heroMeta!.center[0], heroMeta!.center[2], seed)).toBeGreaterThanOrEqual(28);

    // 2. Verify 4x4 macro region placement produces all 4 monumental archetypes deterministically across the world
    const seenKinds = new Set<RegionalCenterpieceKind>();
    for (let sx = -12; sx <= 12; sx++) {
      for (let sz = -12; sz <= 12; sz++) {
        const bId = getDominantBiome(sx * SECTOR_SIZE, sz * SECTOR_SIZE, seed);
        const cp = getRegionalCenterpieceForSector(sx, sz, bId, seed);
        if (cp) {
          seenKinds.add(cp.kind);
          expect(getHighwayClearance(cp.center[0], cp.center[2], seed)).toBeGreaterThanOrEqual(28);
        }
      }
    }
    expect(seenKinds.size).toBe(4);

    // 3. Directly build & audit every single one of the 4 colossal archetypes
    const biomeByKind: Record<RegionalCenterpieceKind, BiomeId> = {
      tilted_halo_ring: 'origamiReach',
      sunken_mirror_crater: 'alabasterArchive',
      hollow_core_citadel: 'lattice',
      forge_crucible_gorge: 'overclockForge',
    };
    for (const kind of ALL_CENTERPIECE_KINDS) {
      const { ctx, builder, plates, centerpieces } = createStandaloneCenterpieceContext(3, -3, seed);
      const bId = biomeByKind[kind];
      const meta: RegionalCenterpieceMeta = {
        id: `test_cp_${kind}`,
        kind,
        label: CENTERPIECE_KIND_LABELS[kind],
        sx: 3,
        sz: -3,
        center: [3 * SECTOR_SIZE, 12, -3 * SECTOR_SIZE],
        radius: 52,
        peakHeight: 165,
        biomeId: bId,
        yaw: 0.35,
      };
      emitRegionalCenterpieceAt(ctx, meta);
      expect(centerpieces.length).toBe(1);

      const geom = builder.toBufferGeometry();
      const audit = auditGeometry(geom, {
        maxTriangles: 15_000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(audit.ok, `${kind} static: ${audit.issues.join('; ')}`).toBe(true);
      expect(audit.triangleCount).toBeGreaterThan(80);

      // Verify destructible centerpiece resonance nodes/trusses/coils audit cleanly
      expect(ctx.destructibleParts.length).toBeGreaterThanOrEqual(4);
      for (const p of ctx.destructibleParts) {
        const pAudit = auditGeometry(p.geometry, {
          maxTriangles: 3_000,
          maxDegenerateTriangles: 0,
          requireTronAttributes: true,
        });
        expect(pAudit.ok, `${kind}/${p.id}: ${pAudit.issues.join('; ')}`).toBe(true);
        p.geometry.dispose();
      }

      if (kind === 'sunken_mirror_crater') {
        expect(ctx.structuralNodes.filter((n) => n.kind === 'mirror_monolith').length).toBe(4);
      }
      if (kind !== 'tilted_halo_ring') {
        expect(plates.length).toBeGreaterThanOrEqual(1);
        for (const pl of plates) {
          expect(pl.normal[1]).toBeGreaterThanOrEqual(0.95);
        }
      }
      geom.dispose();
    }

    // 4. Mount sector (1, -2) in SectorManager, verify Visual==Collider, open drive-through center & Map POI sync
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 2);

    const activeCenterpieces = manager.getCenterpiecesInActiveSectors();
    const heroActive = activeCenterpieces.find((c) => c.sx === 1 && c.sz === -2);
    expect(heroActive).toBeDefined();
    expect(heroActive!.kind).toBe('tilted_halo_ring');

    // Open center beneath the tilted halo ring arch must have zero phantom wall!
    const centerGround = sampleTerrainSurface(heroActive!.center[0], heroActive!.center[2], seed).height;
    const centerHit = manager.resolveHorizontalCollision(
      heroActive!.center[0],
      centerGround,
      heroActive!.center[2],
      1.45,
    );
    expect(centerHit).toBeNull();

    // Every destructible part in the hero centerpiece sector matches its mesh world bounds tightly
    const heroSec = manager.getSector(1, -2)!;
    expect(heroSec).toBeDefined();
    for (const part of heroSec.destructibleParts.values()) {
      const liveB = computeMeshWorldBounds(part.mesh);
      expect(Math.abs(liveB.min.x - part.spec.bounds.min.x)).toBeLessThan(1e-3);
      expect(Math.abs(liveB.max.y - part.spec.bounds.max.y)).toBeLessThan(1e-3);
    }

    const mapStore = new WorldMapStore();
    mapStore.syncFromSectorManager(manager);
    const snap = mapStore.getSector(1, -2);
    expect(snap).toBeDefined();
    const cpMarkers = snap!.markers.filter((m) => m.kind === 'regional_centerpiece');
    expect(cpMarkers.length).toBe(1);
    expect(cpMarkers[0]!.centerpieceKind).toBe('tilted_halo_ring');
    expect(cpMarkers[0]!.centerpiecePeakM).toBeGreaterThanOrEqual(160);

    manager.dispose();
    mat.dispose();
  });

  it('emits Interlocking Megacity Sky-Bridges with drivable PlateColliders (ny >= 0.90), >=12m clearance, and cascading twin support piers, plus audited Cliff-Embedded Galleries', () => {
    const seed = 42019;

    // 1. Find a megacity sector with at least 1 emitted interlocking sky-bridge and verify PlateColliders & collapse
    const megacityCoords: Array<readonly [number, number]> = [
      [0, -1],
      [1, -1],
    ];
    for (let sx = -6; sx <= 6 && megacityCoords.length < 14; sx++) {
      for (let sz = -6; sz <= 6 && megacityCoords.length < 14; sz++) {
        if (Math.abs(sx) <= 1 && Math.abs(sz) <= 1) continue;
        if (evaluateDistrictZone(sx, sz, seed).kind === 'megacity') {
          megacityCoords.push([sx, sz]);
        }
      }
    }

    let skyBridgeSectors = 0;
    let firstBridgeCoord: readonly [number, number] | null = null;
    for (const [sx, sz] of megacityCoords) {
      const data = generateSectorData(sx, sz, seed);
      const bridgeDecks = data.destructibleParts.filter((p) =>
        p.id.includes('_megacity_skybridge_') && p.id.endsWith('_deck'),
      );
      if (bridgeDecks.length > 0) {
        skyBridgeSectors++;
        if (!firstBridgeCoord) firstBridgeCoord = [sx, sz];

        for (const deck of bridgeDecks) {
          const dAudit = auditGeometry(deck.geometry, {
            maxTriangles: 4_000,
            maxDegenerateTriangles: 0,
            requireTronAttributes: true,
          });
          expect(dAudit.ok, `${deck.id}: ${dAudit.issues.join('; ')}`).toBe(true);
          expect(deck.plateId).toBe(deck.id);
          expect(deck.supportParentIds?.length).toBe(2);

          const deckPlates = data.plateColliders.filter((pl) => pl.plateId === deck.id);
          expect(deckPlates.length).toBeGreaterThanOrEqual(1);
          for (const pl of deckPlates) {
            expect(pl.normal[1]).toBeGreaterThanOrEqual(0.9);
          }

          // Verify >= 12m clear drive-under headroom beneath bridge center
          const underGround = sampleTerrainSurface(deck.position[0], deck.position[2], seed).height;
          expect(deck.bounds.min.y - underGround).toBeGreaterThanOrEqual(12.0);
        }
      }

      data.staticGeometry.dispose();
      data.abyssGeometry?.dispose();
      data.riftPlumesGeometry?.dispose();
      for (const p of data.destructibleParts) p.geometry.dispose();
      for (const l of data.animatedLandmarks) l.geometry.dispose();
      for (const b of data.elasticBumpers) b.geometry.dispose();
    }
    expect(skyBridgeSectors).toBeGreaterThanOrEqual(2);
    expect(firstBridgeCoord).not.toBeNull();

    // 2. Mount the first sky-bridge sector and verify blasting a support pier collapses the elevated bridge & removes its plate!
    const [bsx, bsz] = firstBridgeCoord!;
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(bsx * SECTOR_SIZE, bsz * SECTOR_SIZE, 0);
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });

    const sec = manager.getSector(bsx, bsz)!;
    const deckPart = Array.from(sec.destructibleParts.values()).find(
      (p) => p.spec.id.includes('_megacity_skybridge_') && p.spec.id.endsWith('_deck'),
    )!;
    expect(deckPart).toBeDefined();
    const pierId = deckPart.spec.supportParentIds![0]!;

    // Driving directly on top of the elevated sky-bridge samples surfaceType === 'plate'
    const topSurf = manager.sampleSurface(
      deckPart.spec.position[0],
      deckPart.spec.position[2],
      deckPart.spec.bounds.max.y,
      1.5,
    );
    expect(topSurf.surfaceType).toBe('plate');
    expect(topSurf.normal.y).toBeGreaterThanOrEqual(0.9);

    // Blasting the supporting pier cascades the elevated sky-bridge deck immediately!
    const pierPart = sec.destructibleParts.get(pierId)!;
    const dmg = destruction.applyHit(
      pierId,
      new THREE.Vector3(...pierPart.spec.position),
      new THREE.Vector3(0, 0, -1),
      250,
    );
    expect(dmg.destroyed).toBe(true);
    expect(dmg.cascadedCount).toBeGreaterThanOrEqual(1);
    expect(deckPart.destroyed).toBe(true);
    expect(sec.plateColliders.some((pl) => pl.plateId === deckPart.spec.id)).toBe(false);

    destruction.dispose();
    manager.dispose();
    mat.dispose();

    // 3. Verify mountainous corridor/megacity sectors (including (-1, -1) alpine massif) audit cleanly with cliff galleries
    let steepMountainSectorsAudited = 0;
    for (const [sx, sz] of [
      [-1, -1],
      [1, 1],
      [-1, 1],
      [0, -1],
    ] as const) {
      const data = generateSectorData(sx, sz, seed);
      const staticAudit = auditGeometry(data.staticGeometry, {
        maxTriangles: 35_000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(staticAudit.ok, `cliff gallery sector (${sx},${sz}): ${staticAudit.issues.join('; ')}`).toBe(
        true,
      );
      steepMountainSectorsAudited++;
      data.staticGeometry.dispose();
      data.abyssGeometry?.dispose();
      data.riftPlumesGeometry?.dispose();
      for (const p of data.destructibleParts) p.geometry.dispose();
      for (const l of data.animatedLandmarks) l.geometry.dispose();
      for (const b of data.elasticBumpers) b.geometry.dispose();
    }
    expect(steepMountainSectorsAudited).toBe(4);
  });
});
