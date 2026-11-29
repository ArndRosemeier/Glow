import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_BLUEPRINT_IDS } from '../src/actors/actorGeometry.ts';
import { DestructionSystem } from '../src/destruction/index.ts';
import { VectorMeshBuilder } from '../src/geometry/index.ts';
import { CycleController } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  DEFAULT_PLAYER_HEIGHT,
  DEFAULT_STEP_UP_CLEARANCE,
  MeshWallCollider,
  SectorManager,
  WALL_NORMAL_Y_MAX,
  buildSectorTerrainGeometry,
  computeMeshWorldBounds,
  createWallCollisionAccumulator,
  evaluateNSHighway,
  isChasmAt,
  sampleHighwayAt,
  sampleTerrainSurface,
} from '../src/world/index.ts';

function isDescendantOf(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

describe('Visual == Collider By-Design Alignment Invariants', () => {
  it('maps every active solid collider 1:1 to a live visible mesh with exact world vertex bounds across all 4 biomes and built structures', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 36, 2);

    // Also spawn all 4 faction built structure blueprints into sector (0, 0)
    for (let i = 0; i < ALL_BLUEPRINT_IDS.length; i++) {
      const bpId = ALL_BLUEPRINT_IDS[i]!;
      manager.spawnBuiltStructure(
        0,
        0,
        {
          id: `test_built_${bpId}`,
          parcelId: '',
          kind: bpId,
          blueprintId: bpId,
          position: [-14 + i * 9, 6, 62],
          rotation: [0, i * 0.45, 0],
          scale: [1, 1, 1],
        },
        false,
      );
    }

    const colliders = manager.getActiveSolidColliders();
    expect(colliders.length).toBeGreaterThan(50);

    const seenBiomes = new Set<string>();
    for (const sector of manager.getActiveSectors()) {
      seenBiomes.add(sector.biomeId);

      // Every live destructible part's bounds must match its actual rendered mesh vertices tightly
      for (const part of sector.destructibleParts.values()) {
        expect(part.destroyed).toBe(false);
        expect(part.mesh.visible).toBe(true);
        expect(isDescendantOf(part.mesh, scene)).toBe(true);

        const actualBounds = computeMeshWorldBounds(part.mesh);
        expect(Math.abs(actualBounds.min.x - part.spec.bounds.min.x)).toBeLessThan(1e-3);
        expect(Math.abs(actualBounds.max.x - part.spec.bounds.max.x)).toBeLessThan(1e-3);
        expect(Math.abs(actualBounds.min.y - part.spec.bounds.min.y)).toBeLessThan(1e-3);
        expect(Math.abs(actualBounds.max.y - part.spec.bounds.max.y)).toBeLessThan(1e-3);
        expect(Math.abs(actualBounds.min.z - part.spec.bounds.min.z)).toBeLessThan(1e-3);
        expect(Math.abs(actualBounds.max.z - part.spec.bounds.max.z)).toBeLessThan(1e-3);
      }
    }
    expect(seenBiomes.size).toBe(4);

    // Every active solid collider must reference a live, mounted, visible mesh in the scene
    for (const col of colliders) {
      expect(col.isLive()).toBe(true);
      expect(col.mesh.visible).toBe(true);
      expect(isDescendantOf(col.mesh, scene)).toBe(true);
      expect(col.wallTriangleCount).toBeGreaterThan(0);

      const liveBounds = computeMeshWorldBounds(col.mesh);
      expect(Math.abs(liveBounds.min.x - col.worldBounds.min.x)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.max.x - col.worldBounds.max.x)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.min.y - col.worldBounds.min.y)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.max.y - col.worldBounds.max.y)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.min.z - col.worldBounds.min.z)).toBeLessThan(1e-3);
      expect(Math.abs(liveBounds.max.z - col.worldBounds.max.z)).toBeLessThan(1e-3);
    }

    // Hiding a mesh immediately disables its collider without any manual teardown
    const s0 = manager.getSector(0, 0)!;
    const builtPart = s0.destructibleParts.get('test_built_cyan_relay_dome')!;
    expect(builtPart.wallCollider.isLive()).toBe(true);
    builtPart.mesh.visible = false;
    expect(builtPart.wallCollider.isLive()).toBe(false);
    expect(manager.getActiveSolidColliders().includes(builtPart.wallCollider)).toBe(false);
    builtPart.mesh.visible = true;

    manager.dispose();
    mat.dispose();
  });

  it('eliminates phantom AABB corner walls around tapered polygonal spires and allows driving under arches while colliding with arch pillars', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 1);

    const s0 = manager.getSector(0, 0)!;
    // 1. Check tapered 5-sided hero spire 2 at player height:
    // Its bounding-box corner in empty air must have zero phantom collision (triangle-accurate collider)
    const spire2 = s0.destructibleParts.get('s_0_0_n_hero_spire_2_base')!;
    expect(spire2).toBeDefined();
    const spire2ProbeY = spire2.spec.bounds.min.y + 1.4;
    const spire2CornerX = spire2.spec.bounds.max.x;
    const spire2CornerZ = spire2.spec.bounds.max.z;
    const emptyAirDist = spire2.wallCollider.distanceToWallAtHeight(
      spire2CornerX,
      spire2ProbeY,
      spire2CornerZ,
    );
    expect(emptyAirDist).toBeGreaterThan(2.0);
    const spire2Accum = createWallCollisionAccumulator();
    spire2.wallCollider.resolveCircle(spire2CornerX, spire2ProbeY, spire2CornerZ, 1.45, spire2Accum);
    expect(spire2Accum.maxPen).toBe(0);

    // Also test a clear empty-air AABB corner of a tapered polygonal Lattice skyscraper (0, -1):
    const latticeSec = manager.getSector(0, -1)!;
    const latticeTower = Array.from(latticeSec.destructibleParts.values()).find(
      (p) => p.spec.kind === 'tower' && p.spec.id.endsWith('_base'),
    )!;
    expect(latticeTower).toBeDefined();
    const cornerX = latticeTower.spec.bounds.min.x;
    const cornerZ = latticeTower.spec.bounds.min.z;
    const latticeProbeY = sampleTerrainSurface(cornerX, cornerZ, 42019).height;
    const cornerDist = latticeTower.wallCollider.distanceToWallAtHeight(
      cornerX,
      latticeProbeY,
      cornerZ,
    );
    expect(cornerDist).toBeGreaterThan(2.0);
    const cornerHit = manager.resolveHorizontalCollision(cornerX, latticeProbeY, cornerZ, 1.45);
    expect(cornerHit).toBeNull();

    // 2. Check canyon arch: open center underneath must NOT collide, while solid pillar side MUST collide
    const arch = Array.from(s0.destructibleParts.values()).find((p) => p.spec.kind === 'arch')!;
    expect(arch).toBeDefined();
    const archCenter = arch.spec.bounds.getCenter(new THREE.Vector3());
    const archGroundY = sampleTerrainSurface(archCenter.x, archCenter.z, 42019).height;
    const underArchHit = manager.resolveHorizontalCollision(
      archCenter.x,
      archGroundY,
      archCenter.z,
      1.45,
    );
    expect(underArchHit).toBeNull();

    // Find the actual rendered outer-X point of the yawed/curving arch leg sliced at player height
    arch.mesh.updateMatrixWorld(true);
    const archPos = arch.mesh.geometry.getAttribute('position');
    let legMaxX = -Infinity;
    let legZ = archCenter.z;
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const sliceY = archGroundY + 1.4;
    for (let i = 0; i < archPos.count; i += 3) {
      for (let e = 0; e < 3; e++) {
        vA.fromBufferAttribute(archPos, i + e).applyMatrix4(arch.mesh.matrixWorld);
        vB.fromBufferAttribute(archPos, i + ((e + 1) % 3)).applyMatrix4(arch.mesh.matrixWorld);
        if ((vA.y - sliceY) * (vB.y - sliceY) <= 0 && Math.abs(vB.y - vA.y) > 1e-4) {
          const t = (sliceY - vA.y) / (vB.y - vA.y);
          const ix = vA.x + (vB.x - vA.x) * t;
          const iz = vA.z + (vB.z - vA.z) * t;
          if (ix > legMaxX) {
            legMaxX = ix;
            legZ = iz;
          }
        }
      }
    }
    expect(Number.isFinite(legMaxX)).toBe(true);
    const pillarDist = arch.wallCollider.distanceToWallAtHeight(legMaxX + 0.5, archGroundY, legZ);
    expect(pillarDist).toBeLessThan(0.8);
    const pillarHit = manager.resolveHorizontalCollision(legMaxX + 0.5, archGroundY, legZ, 1.45);
    expect(pillarHit).not.toBeNull();

    // 3. Check highway apron edge: driving directly off-road across highway edge does not block
    const hw = evaluateNSHighway(36, 0, 42019);
    const curbHit = manager.resolveHorizontalCollision(hw.offset + 6.9, hw.height, 36, 1.45);
    expect(curbHit).toBeNull();

    manager.dispose();
    mat.dispose();
  });

  it('immediately removes derived colliders when a destructible or built structure is destroyed', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 1);

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
    });

    const builtGroundY = sampleTerrainSurface(14, 26, 42019).height;
    const built = manager.spawnBuiltStructure(
      0,
      0,
      {
        id: 'destructible_test_obelisk',
        parcelId: '',
        kind: 'gold_ring_obelisk',
        blueprintId: 'gold_ring_obelisk',
        position: [14, builtGroundY, 26],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    )!;
    expect(built).not.toBeNull();
    expect(manager.getActiveSolidColliders().includes(built.wallCollider)).toBe(true);

    // Find a probe point right next to the obelisk shaft at ground height (shaft radius ~2.25m)
    const probeX = 14 + 3.0;
    const probeY = builtGroundY;
    const probeZ = 26;
    const hitBefore = manager.resolveHorizontalCollision(probeX, probeY, probeZ, 1.45);
    expect(hitBefore).not.toBeNull();

    // Destroy the obelisk -> collider removed immediately
    const res = destruction.applyHit(
      built.spec.id,
      new THREE.Vector3(14, builtGroundY + 2, 26),
      new THREE.Vector3(0, 0, -1),
      500,
    );
    expect(res.destroyed).toBe(true);
    expect(manager.getActiveSolidColliders().includes(built.wallCollider)).toBe(false);

    const hitAfter = manager.resolveHorizontalCollision(probeX, probeY, probeZ, 1.45);
    expect(hitAfter).toBeNull();

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('drives off-road across 16 directions with zero phantom walls and zero non-chasm terrain fall-throughs', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 36, 2);

    const hw = evaluateNSHighway(36, 0, 42019);
    let totalWallContacts = 0;
    let phantomContacts = 0;
    let nonChasmDerezzes = 0;

    for (let deg = 0; deg < 360; deg += 22.5) {
      const yaw = (deg * Math.PI) / 180;
      const controller = new CycleController({
        spawnPosition: new THREE.Vector3(hw.offset, hw.height, 36),
        spawnYaw: yaw,
        callbacks: {
          onDerezz: (event) => {
            if (!isChasmAt(event.position.x, event.position.z, 42019)) {
              nonChasmDerezzes++;
            }
          },
        },
      });

      const auditedWorld = {
        sampleSurface: (x: number, z: number, ry?: number) => manager.sampleSurface(x, z, ry),
        raycast: (o: THREE.Vector3, d: THREE.Vector3, m: number) => manager.raycast(o, d, m),
        resolveHorizontalCollision: (x: number, y: number, z: number, r: number) => {
          const hit = manager.resolveHorizontalCollision(x, y, z, r);
          if (hit) {
            totalWallContacts++;
            let minVisualDist = Infinity;
            for (const col of manager.getActiveSolidColliders()) {
              const d = col.distanceToWallAtHeight(
                x,
                y,
                z,
                DEFAULT_STEP_UP_CLEARANCE,
                DEFAULT_PLAYER_HEIGHT,
              );
              if (d < minVisualDist) minVisualDist = d;
            }
            if (minVisualDist > r + 0.05) {
              phantomContacts++;
            }
          }
          return hit;
        },
      };

      for (let step = 0; step < 160; step++) {
        const st = controller.update(
          0.03,
          {
            forward: true,
            backward: false,
            left: false,
            right: false,
            boost: false,
            jump: false,
            fire: false,
          },
          auditedWorld,
        );
        if (st.derezzCount > 0) break;
      }
    }

    expect(totalWallContacts).toBeGreaterThanOrEqual(0);
    expect(phantomContacts).toBe(0);
    expect(nonChasmDerezzes).toBe(0);

    manager.dispose();
    mat.dispose();
  });

  it('samples multi-level surfaces cleanly under elevated viaducts/plazas and on grounded decks', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 2);

    // 1. Check highway vs grounded terrain sampling consistency across loaded sectors
    let testedHighwaySpan = 0;
    for (let x = -320; x <= 320; x += 8) {
      for (let z = -320; z <= 320; z += 8) {
        const hw = sampleHighwayAt(x, z, 42019);
        if (!hw) continue;
        const ter = sampleTerrainSurface(x, z, 42019);
        const topSample = manager.sampleSurface(x, z, hw.height);
        expect(topSample.surfaceType).toBe('highway');
        expect(topSample.height).toBeCloseTo(hw.height, 2);
        testedHighwaySpan++;
        if (!ter.isChasm && hw.height > ter.height + 3.0) {
          const underSample = manager.sampleSurface(x, z, ter.height);
          expect(underSample.surfaceType).toBe('canyon');
          expect(underSample.height).toBeCloseTo(ter.height, 2);
        }
      }
    }
    expect(testedHighwaySpan).toBeGreaterThan(20);

    // 1b. Explicitly verify the (0, -160) valley-spanning Sky-Viaduct supports dual-level top & valley-floor sampling
    const viaductEv = evaluateNSHighway(-160, 0, 42019);
    const valleyFloor = sampleTerrainSurface(viaductEv.offset, -160, 42019);
    expect(valleyFloor.isChasm).toBe(false);
    expect(viaductEv.height - valleyFloor.height).toBeGreaterThan(20);
    const onDeck = manager.sampleSurface(viaductEv.offset, -160, viaductEv.height);
    expect(onDeck.surfaceType).toBe('highway');
    expect(onDeck.height).toBeCloseTo(viaductEv.height, 2);
    const onValley = manager.sampleSurface(viaductEv.offset, -160, valleyFloor.height);
    expect(onValley.surfaceType).toBe('canyon');
    expect(onValley.height).toBeCloseTo(valleyFloor.height, 2);

    // 2. Check elevated plaza/terrace plates stay drivable on top and never swallow visible terrain underneath
    let testedPlate = 0;
    for (const sec of manager.getActiveSectors()) {
      for (const plate of sec.plateColliders) {
        const cx = (plate.vertices[0]![0] + plate.vertices[1]![0] + plate.vertices[2]![0]) / 3;
        const cy = (plate.vertices[0]![1] + plate.vertices[1]![1] + plate.vertices[2]![1]) / 3;
        const cz = (plate.vertices[0]![2] + plate.vertices[1]![2] + plate.vertices[2]![2]) / 3;
        const ter = sampleTerrainSurface(cx, cz, 42019);
        if (ter.isChasm) continue;
        const sample = manager.sampleSurface(cx, cz, Math.max(cy, ter.height));
        expect(sample.height).toBeGreaterThanOrEqual(Math.min(cy, ter.height) - 0.15);
        testedPlate++;
        if (testedPlate >= 12) break;
      }
      if (testedPlate >= 12) break;
    }
    expect(testedPlate).toBeGreaterThan(0);

    manager.dispose();
    mat.dispose();
  });

  it('orients stepped rift cliff walls outward into rare chasms and opens Origami Reach 360 degrees without tunnel walls', () => {
    // 1. Scan nearby sectors to find a rare localized rift and verify its stepped cliff walls face outward into the chasm
    let chasmCliffCount = 0;
    for (let sx = -4; sx <= 4 && chasmCliffCount < 20; sx++) {
      for (let sz = -4; sz <= 4 && chasmCliffCount < 20; sz++) {
        const builder = new VectorMeshBuilder();
        buildSectorTerrainGeometry(builder, sx, sz, 42019);
        const geom = builder.toBufferGeometry();
        const pos = geom.getAttribute('position');
        const norm = geom.getAttribute('normal');
        for (let i = 0; i < pos.count; i += 3) {
          const ny = norm.getY(i);
          if (Math.abs(ny) < 0.12) {
            chasmCliffCount++;
            const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
            const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
            const nx = norm.getX(i);
            const nz = norm.getZ(i);
            // Stepping 3m in the outward normal direction MUST enter the chasm cell
            const outInChasm = isChasmAt(cx + nx * 3.0, cz + nz * 3.0, 42019);
            expect(outInChasm).toBe(true);
          }
        }
        geom.dispose();
      }
    }
    expect(chasmCliffCount).toBeGreaterThan(20);

    // 2. Verify Origami Reach spawn sector (0, 0) is open 360 degrees (no +/-46m corridor wall blocking off-road exit)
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

    const eastY = sampleTerrainSurface(48, 36, 42019).height;
    const westY = sampleTerrainSurface(-48, 36, 42019).height;
    expect(manager.resolveHorizontalCollision(48, eastY, 36, 1.45)).toBeNull();
    expect(manager.resolveHorizontalCollision(-48, westY, 36, 1.45)).toBeNull();

    manager.dispose();
    mat.dispose();
  });

  it('eliminates the 0.58-0.68 slope dead-zone across 48/51/54/60 degree faces while allowing Siege Monolith steeper climbing', () => {
    expect(WALL_NORMAL_Y_MAX).toBeCloseTo(0.70, 5);
    const scene = new THREE.Scene();

    for (const deg of [48, 51, 54, 60] as const) {
      const rad = (deg * Math.PI) / 180;
      const ny = Math.cos(rad); // 48°->0.669, 51°->0.629, 54°->0.588, 60°->0.500
      const geom = new THREE.BufferGeometry();
      const rise = Math.tan(rad) * 10;
      // Ramp rising along -Z with outward normal (0, cos(rad), sin(rad))
      const verts = new Float32Array([
        -10, 0, 0,
        10, 0, 0,
        10, rise, -10,
        -10, 0, 0,
        10, rise, -10,
        -10, rise, -10,
      ]);
      geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      const mesh = new THREE.Mesh(geom);
      scene.add(mesh);
      const col = MeshWallCollider.fromMesh(mesh, `slope_${deg}`);

      // Every steep slope >= 48° (ny <= 0.669 < 0.70) MUST be solid to Cycle (default maxWallNormalY = 0.70)
      expect(col.wallTriangleCount).toBe(2);
      const probeZ = -1.6 / Math.tan(rad) + 0.9;
      const cycleAccum = createWallCollisionAccumulator();
      col.resolveCircle(0, 0, probeZ, 1.45, cycleAccum);
      expect(cycleAccum.maxPen).toBeGreaterThan(0);

      // Siege Monolith passes maxWallNormalY = 0.54: climbs 48°/51°/54° freely (ny >= 0.54), blocked at 60° (ny = 0.50 < 0.54)
      const siegeAccum = createWallCollisionAccumulator();
      col.resolveCircle(0, 0, probeZ, 1.9, siegeAccum, 1.15, 3.45, 0.54);
      if (ny >= 0.54) {
        expect(siegeAccum.maxPen).toBe(0);
      } else {
        expect(siegeAccum.maxPen).toBeGreaterThan(0);
      }

      scene.remove(mesh);
      geom.dispose();
    }
  });

  it('survives 24-direction 82 m/s Shift-boost audit across dt=1/60, 1/30, 0.05 with sampleCeiling and zero under-world fall-throughs', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 36, 2);
    const hw = evaluateNSHighway(36, 0, 42019);

    let underWorldViolations = 0;
    let nonChasmDerezzes = 0;

    const worldQuery = {
      sampleSurface: (x: number, z: number, ry?: number, maxStepUp?: number) =>
        manager.sampleSurface(x, z, ry, maxStepUp),
      sampleCeiling: (x: number, y: number, z: number, r?: number, h?: number) =>
        manager.sampleCeiling(x, y, z, r, h),
      raycast: (o: THREE.Vector3, d: THREE.Vector3, m: number) => manager.raycast(o, d, m),
      resolveHorizontalCollision: (
        x: number,
        y: number,
        z: number,
        r: number,
        stepUp?: number,
        pH?: number,
        maxNy?: number,
      ) => manager.resolveHorizontalCollision(x, y, z, r, stepUp, pH, maxNy),
    };

    for (const dt of [1 / 60, 1 / 30, 0.05] as const) {
      const steps = Math.round(3.0 / dt);
      for (let i = 0; i < 24; i++) {
        const yaw = (i / 24) * Math.PI * 2;
        const controller = new CycleController({
          spawnPosition: new THREE.Vector3(hw.offset, hw.height, 36),
          spawnYaw: yaw,
          callbacks: {
            onDerezz: (event) => {
              if (!isChasmAt(event.position.x, event.position.z, 42019)) {
                nonChasmDerezzes++;
              }
            },
          },
        });
        controller.setForwardSpeed(82);

        for (let s = 0; s < steps; s++) {
          controller.energyPool.restore(100);
          const st = controller.update(
            dt,
            {
              forward: true,
              backward: false,
              left: false,
              right: false,
              boost: true,
              jump: s % 45 === 15,
              fire: false,
            },
            worldQuery,
          );
          const bedrock = manager.sampleSurface(st.position.x, st.position.z, st.position.y, 0);
          if (bedrock.surfaceType !== 'abyss' && st.position.y < bedrock.height - 0.1) {
            underWorldViolations++;
          }
          if (st.derezzCount > 0) break;
        }
      }
    }

    expect(underWorldViolations).toBe(0);
    expect(nonChasmDerezzes).toBe(0);

    manager.dispose();
    mat.dispose();
  });

  it('prevents high-velocity vertical drops from tunneling through solid ground', () => {
    const flatWorld = {
      sampleSurface: () => ({
        height: 4.0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'canyon' as const,
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: () => null,
    };

    const controller = new CycleController({
      spawnPosition: new THREE.Vector3(0, 6.0, 0),
    });
    controller.position.set(0, 5.2, 0);
    controller.velocity.set(0, -65, 0);
    // Force airborne high-speed drop across a worst-case 0.05s frame (-3.25m displacement)
    const st = controller.update(
      0.05,
      {
        forward: false,
        backward: false,
        left: false,
        right: false,
        boost: false,
        jump: false,
        fire: false,
      },
      flatWorld,
    );
    expect(st.position.y).toBeGreaterThanOrEqual(3.99);
    expect(st.velocity.y).toBeGreaterThanOrEqual(0);
  });

  it('never shoves Cycle, Hover Prism, or Delta Wing underground at low-ceiling pinch points', () => {
    // Low ramp/overhang where ceiling is only 1.1m above floor (< 2.15m head clearance)
    const pinchWorld = {
      sampleSurface: () => ({
        height: 5.0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'plate' as const,
        slope: 0,
        biomeId: 'origamiReach',
      }),
      sampleCeiling: (_x: number, _y: number, z: number) =>
        z < -2
          ? { height: 6.1, normal: new THREE.Vector3(0, -1, 0), sourceId: 'low_ramp_heel' }
          : null,
      raycast: () => null,
    };

    for (const formId of ['cycle', 'hover_prism', 'delta_wing'] as const) {
      const controller = new CycleController({
        spawnPosition: new THREE.Vector3(0, 5.0, 4.0),
      });
      if (formId !== 'cycle') {
        controller.tryMorph(formId, pinchWorld, { free: true });
      }
      controller.setForwardSpeed(46);

      for (let i = 0; i < 40; i++) {
        const st = controller.update(
          0.025,
          {
            forward: true,
            backward: false,
            left: false,
            right: false,
            boost: true,
            jump: false,
            descend: false,
            fire: false,
          },
          pinchWorld,
        );
        expect(st.position.y).toBeGreaterThanOrEqual(4.95);
      }
    }
  });

  it('silently rescues Rogue Mode players from beneath solid terrain with zero damage while preserving genuine abyss permadeath', () => {
    let rogueKills = 0;
    let derezzEvents = 0;
    let isChasm = false;

    const testWorld = {
      sampleSurface: () =>
        isChasm
          ? {
              height: -58,
              normal: new THREE.Vector3(0, 1, 0),
              surfaceType: 'abyss' as const,
              slope: 0,
              biomeId: 'origamiReach',
            }
          : {
              height: 4.0,
              normal: new THREE.Vector3(0, 1, 0),
              surfaceType: 'canyon' as const,
              slope: 0,
              biomeId: 'origamiReach',
            },
      raycast: () => null,
    };

    const controller = new CycleController({
      mode: 'rogue',
      spawnPosition: new THREE.Vector3(0, 4.0, 0),
      callbacks: {
        onDerezz: () => {
          derezzEvents++;
        },
        onRogueGameOver: () => {
          rogueKills++;
        },
      },
    });

    // Force player deep beneath solid terrain (below DEREZZ_Y = -48): MUST silently rescue with 0 damage & 0 game-over!
    controller.position.set(0, -60, 0);
    controller.velocity.set(0, -20, 0);
    const rescued = controller.update(
      0.02,
      {
        forward: false,
        backward: false,
        left: false,
        right: false,
        boost: false,
        jump: false,
        fire: false,
      },
      testWorld,
    );
    expect(rescued.position.y).toBeGreaterThanOrEqual(4.0);
    expect(rescued.isGameOver).toBe(false);
    expect(rescued.derezzCount).toBe(0);
    expect(controller.integrity).toBe(controller.maxIntegrity);
    expect(rogueKills).toBe(0);
    expect(derezzEvents).toBe(0);

    // Over a genuine chasm at ABYSS_Y: trampoline catches instead of instant death!
    isChasm = true;
    controller.position.set(0, -56, 0);
    controller.velocity.set(0, -15, 0);
    const caught = controller.update(
      0.02,
      {
        forward: false,
        backward: false,
        left: false,
        right: false,
        boost: false,
        jump: false,
        fire: false,
      },
      testWorld,
    );
    expect(caught.isGameOver).toBe(false);
    expect(controller.abyssCatchActive).toBe(true);

    // Below deep-void fallback (< ABYSS_Y - 35 = -93m): triggers Rogue permadeath cleanly!
    controller.position.set(0, -100, 0);
    controller.velocity.set(0, -15, 0);
    const dead = controller.update(
      0.02,
      {
        forward: false,
        backward: false,
        left: false,
        right: false,
        boost: false,
        jump: false,
        fire: false,
      },
      testWorld,
    );
    expect(dead.isGameOver).toBe(true);
    expect(dead.derezzCount).toBe(1);
    expect(rogueKills).toBe(1);
    expect(derezzEvents).toBe(1);
  });

  it('never freezes a Cycle already wedged inside a tight 1.5m-clearance road overhang', () => {
    const wedgeWorld = {
      sampleSurface: (_x: number, _z: number, referenceY?: number) => {
        if (referenceY !== undefined && referenceY > 2.2) {
          return {
            height: 2.3,
            normal: new THREE.Vector3(0, 1, 0),
            surfaceType: 'highway' as const,
            slope: 0,
            biomeId: 'origamiReach',
          };
        }
        return {
          height: 0,
          normal: new THREE.Vector3(0, 1, 0),
          surfaceType: 'canyon' as const,
          slope: 0,
          biomeId: 'origamiReach',
        };
      },
      sampleCeiling: (x: number, _y: number, z: number) =>
        Math.abs(x) < 4.0 && Math.abs(z) < 6.0
          ? { height: 1.5, normal: new THREE.Vector3(0, -1, 0), sourceId: 'low_road_soffit' }
          : null,
      raycast: () => null,
    };

    const controller = new CycleController({
      mode: 'rogue',
      spawnPosition: new THREE.Vector3(0, 0, 0),
    });

    // Place Cycle ALREADY inside the 1.5m tight wedge (headClearance = 2.15m > 1.5m)
    controller.position.set(0, 0, 0);
    controller.velocity.set(0, 0, 0);
    const startX = controller.position.x;
    const startZ = controller.position.z;

    for (let i = 0; i < 30; i++) {
      const st = controller.update(
        0.025,
        {
          forward: i < 15,
          backward: i >= 15,
          left: i % 3 === 0,
          right: false,
          boost: false,
          jump: false,
          fire: false,
        },
        wedgeWorld,
      );
      expect(st.position.y).toBeGreaterThanOrEqual(-0.02);
      expect(st.derezzCount).toBe(0);
      expect(st.isGameOver).toBe(false);
    }

    const movedDist = Math.hypot(controller.position.x - startX, controller.position.z - startZ);
    expect(movedDist).toBeGreaterThan(4.0);
  });
});
