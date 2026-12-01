import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { auditGeometry } from '../src/geometry/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  ABYSS_Y,
  ALL_BIOME_IDS,
  BASE_HIGHWAY_Y,
  SECTOR_SIZE,
  SectorManager,
  blendBiomeAtmosphere,
  evaluateEWHighway,
  evaluateNSHighway,
  generateSectorData,
  getAllBiomeGenerators,
  getBiomeGenerator,
  getDominantBiome,
  sampleBiomeWeights,
  sampleHighwayAt,
  type BiomeId,
} from '../src/world/index.ts';

describe('biomeField & biome registry', () => {
  it('registers all 4 core biomes with distinct display names and atmospheres', () => {
    const gens = getAllBiomeGenerators();
    expect(gens.length).toBe(4);
    for (const id of ALL_BIOME_IDS) {
      const gen = getBiomeGenerator(id);
      expect(gen.id).toBe(id);
      expect(gen.displayName.length).toBeGreaterThan(0);
      expect(gen.atmosphere.fogDensity).toBeGreaterThan(0);
    }
  });

  it('places origamiReach at spawn (0,0) and all 3 other biomes within ~1-2 sectors', () => {
    const seed = 4201;
    expect(getDominantBiome(0, 0, seed)).toBe('origamiReach');

    // The Lattice 1-2 sectors north / northeast of spawn
    expect(getDominantBiome(0, -SECTOR_SIZE, seed)).toBe('lattice');
    expect(getDominantBiome(SECTOR_SIZE, -SECTOR_SIZE, seed)).toBe('lattice');
    expect(getDominantBiome(0, -2 * SECTOR_SIZE, seed)).toBe('lattice');

    // Alabaster Archive ~2 sectors east / southeast of spawn
    expect(getDominantBiome(2 * SECTOR_SIZE, 0, seed)).toBe('alabasterArchive');
    expect(getDominantBiome(2 * SECTOR_SIZE, SECTOR_SIZE, seed)).toBe('alabasterArchive');
    expect(getDominantBiome(SECTOR_SIZE, SECTOR_SIZE, seed)).toBe('alabasterArchive');

    // Overclock Forge ~2 sectors west / southwest of spawn
    expect(getDominantBiome(-2 * SECTOR_SIZE, 0, seed)).toBe('overclockForge');
    expect(getDominantBiome(-2 * SECTOR_SIZE, SECTOR_SIZE, seed)).toBe('overclockForge');
    expect(getDominantBiome(-SECTOR_SIZE, SECTOR_SIZE, seed)).toBe('overclockForge');
  });

  it('returns normalized biome weights and smooth atmosphere blends far into the infinite world', () => {
    const seed = 4201;
    const seenFar = new Set<BiomeId>();
    for (let x = -2400; x <= 2400; x += 400) {
      for (let z = -2400; z <= 2400; z += 400) {
        const w = sampleBiomeWeights(x, z, seed);
        const sum = w.origamiReach + w.lattice + w.alabasterArchive + w.overclockForge;
        expect(sum).toBeCloseTo(1, 5);
        for (const id of ALL_BIOME_IDS) {
          expect(w[id]).toBeGreaterThanOrEqual(0);
          expect(w[id]).toBeLessThanOrEqual(1);
        }
        if (Math.hypot(x, z) > 700) {
          seenFar.add(getDominantBiome(x, z, seed));
        }
      }
    }
    expect(seenFar.size).toBe(4);

    // Atmosphere blend stays finite and unit-length keyDir
    const atmo = blendBiomeAtmosphere(120, -90, seed);
    expect(atmo.keyDir instanceof THREE.Vector3).toBe(true);
    if (atmo.keyDir instanceof THREE.Vector3) {
      expect(atmo.keyDir.length()).toBeCloseTo(1, 4);
    }
    expect(Number.isFinite(atmo.fogDensity)).toBe(true);
    expect(Number.isFinite(atmo.bloomStrength)).toBe(true);
  });
});

describe('highwayNetwork', () => {
  it('provides seamless continuous height & centerline across spawn hub and arterial corridors', () => {
    const seed = 4201;

    // Origin sits dead-center on the spawn interchange hub at BASE_HIGHWAY_Y
    const originSample = sampleHighwayAt(0, 0, seed);
    expect(originSample).not.toBeNull();
    expect(originSample!.corridorKind).toBe('hub');
    expect(originSample!.height).toBeCloseTo(BASE_HIGHWAY_Y, 5);
    expect(originSample!.normal.y).toBeCloseTo(1, 5);

    // Follow N-S highway centerline continuously from z = -420 to z = +420 in 1m steps
    let prevY = evaluateNSHighway(-420, 0, seed).height;
    for (let z = -419; z <= 420; z += 1) {
      const ev = evaluateNSHighway(z, 0, seed);
      const sample = sampleHighwayAt(ev.offset, z, seed);
      expect(sample).not.toBeNull();
      // Maximum vertical step per meter should be smooth & drivable (< 0.25 m/m)
      expect(Math.abs(sample!.height - prevY)).toBeLessThan(0.25);
      expect(sample!.height).toBeGreaterThan(0);
      expect(sample!.normal.y).toBeGreaterThan(0.95);
      prevY = sample!.height;
    }

    // Follow E-W highway centerline continuously from x = -420 to x = +420 in 1m steps
    let prevEW = evaluateEWHighway(-420, 0, seed).height;
    for (let x = -419; x <= 420; x += 1) {
      const ev = evaluateEWHighway(x, 0, seed);
      const sample = sampleHighwayAt(x, ev.offset, seed);
      expect(sample).not.toBeNull();
      expect(Math.abs(sample!.height - prevEW)).toBeLessThan(0.25);
      prevEW = sample!.height;
    }
  });
});

describe('sector generation determinism, geometry integrity & M2/M3 metadata', () => {
  const REPRESENTATIVE_SECTORS: ReadonlyArray<{ sx: number; sz: number; expectedBiome: BiomeId }> = [
    { sx: 0, sz: 0, expectedBiome: 'origamiReach' },
    { sx: 0, sz: -1, expectedBiome: 'lattice' },
    { sx: 2, sz: 0, expectedBiome: 'alabasterArchive' },
    { sx: -2, sz: 0, expectedBiome: 'overclockForge' },
  ];

  it('produces bit-for-bit deterministic geometry, parcels, and structural nodes for identical seed & coords', () => {
    const a = generateSectorData(0, 0, 4201);
    const b = generateSectorData(0, 0, 4201);

    expect(a.biomeId).toBe(b.biomeId);
    expect(a.parcels.length).toBe(b.parcels.length);
    expect(a.structuralNodes.length).toBe(b.structuralNodes.length);
    expect(a.plateColliders.length).toBe(b.plateColliders.length);
    expect(a.animatedLandmarks.length).toBe(b.animatedLandmarks.length);

    const posA = a.staticGeometry.getAttribute('position').array;
    const posB = b.staticGeometry.getAttribute('position').array;
    expect(posA.length).toBe(posB.length);
    expect(Array.from(posA)).toEqual(Array.from(posB));

    a.staticGeometry.dispose();
    b.staticGeometry.dispose();
    for (const lm of [...a.animatedLandmarks, ...b.animatedLandmarks]) {
      lm.geometry.dispose();
    }
  });

  it('passes auditGeometry cleanly for static meshes and animated landmarks across ALL 4 biomes', () => {
    for (const entry of REPRESENTATIVE_SECTORS) {
      const data = generateSectorData(entry.sx, entry.sz, 4201);
      expect(data.biomeId).toBe(entry.expectedBiome);

      const staticAudit = auditGeometry(data.staticGeometry);
      expect(staticAudit.ok, `${entry.expectedBiome} static issues: ${staticAudit.issues.join('; ')}`).toBe(
        true,
      );
      expect(staticAudit.triangleCount).toBeGreaterThan(100);
      expect(staticAudit.nonFiniteCount).toBe(0);
      expect(staticAudit.badNormalCount).toBe(0);
      expect(staticAudit.degenerateTriangleCount).toBe(0);

      expect(data.animatedLandmarks.length).toBeGreaterThan(0);
      for (const lm of data.animatedLandmarks) {
        const lmAudit = auditGeometry(lm.geometry);
        expect(lmAudit.ok, `${lm.id} landmark issues: ${lmAudit.issues.join('; ')}`).toBe(true);
        expect(lmAudit.triangleCount).toBeGreaterThan(0);
        lm.geometry.dispose();
      }

      // M2/M3 metadata populated
      expect(data.parcels.length).toBeGreaterThan(0);
      expect(data.structuralNodes.length).toBeGreaterThan(0);
      expect(data.plateColliders.length).toBeGreaterThan(0);

      for (const parcel of data.parcels) {
        expect(parcel.id.length).toBeGreaterThan(0);
        expect(parcel.biomeId).toBe(entry.expectedBiome);
        expect(parcel.halfExtents[0]).toBeGreaterThan(0);
        expect(parcel.halfExtents[1]).toBeGreaterThan(0);
        expect(parcel.halfExtents[2]).toBeGreaterThan(0);
      }

      const nodeIds = new Set(data.structuralNodes.map((n) => n.id));
      for (const node of data.structuralNodes) {
        expect(node.bounds.isEmpty()).toBe(false);
        if (node.supportParentId !== null) {
          expect(nodeIds.has(node.supportParentId)).toBe(true);
        }
      }

      data.staticGeometry.dispose();
    }
  });
});

describe('SectorManager streaming, surface sampling & raycasting', () => {
  it('warms up a 5x5 sector ring using ONE shared tronVectorSurface material and time-slices movement builds', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      seed: 4201,
      streamRadius: 2,
      maxBuildsPerFrame: 2,
      moteCount: 40,
    });

    manager.warmupAround(0, 0, 2);
    expect(manager.getActiveSectorCount()).toBe(25);
    expect(manager.getTotalParcels()).toBeGreaterThan(40);
    expect(manager.getTotalStructuralNodes()).toBeGreaterThan(60);

    // Verify every active static & landmark mesh uses the exact shared material instance
    const spawnSector = manager.getSector(0, 0);
    expect(spawnSector).toBeDefined();
    expect(spawnSector!.biomeId).toBe('origamiReach');
    expect(spawnSector!.staticMesh.material).toBe(sharedMat);
    for (const item of spawnSector!.landmarkMeshes) {
      expect(item.mesh.material).toBe(sharedMat);
    }

    // Verify animation updates landmark transform
    const firstLandmark = spawnSector!.landmarkMeshes[0]!;
    const initialRotY = firstLandmark.mesh.rotation.y;
    manager.update(0.016, 2.5, new THREE.Vector3(0, 6, 0));
    expect(firstLandmark.mesh.rotation.y).not.toBeCloseTo(initialRotY, 4);

    // Move player north into (0, -1): 5 old sectors unload, 5 new sectors queue, only 2 build per frame
    const northPos = new THREE.Vector3(0, 6, -SECTOR_SIZE);
    manager.update(0.016, 3.0, northPos);
    expect(manager.getActiveSectorCount()).toBe(22); // 20 kept + 2 built this frame
    expect(manager.getPendingBuildCount()).toBe(3);

    manager.update(0.016, 3.016, northPos);
    expect(manager.getActiveSectorCount()).toBe(24);
    expect(manager.getPendingBuildCount()).toBe(1);

    manager.update(0.016, 3.032, northPos);
    expect(manager.getActiveSectorCount()).toBe(25);
    expect(manager.getPendingBuildCount()).toBe(0);

    const biomeInfo = manager.getBiomeInfoAt(0, -SECTOR_SIZE);
    expect(biomeInfo.id).toBe('lattice');
    expect(biomeInfo.displayName).toBe('The Lattice');

    manager.dispose();
    expect(manager.getActiveSectorCount()).toBe(0);
    sharedMat.dispose();
  });

  it('accurately samples highway, drivable fractured plates, and abyss floor, and raycasts structures', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      seed: 4201,
      streamRadius: 1,
      moteCount: 16,
    });
    manager.warmupAround(0, 0, 1);

    // 1. Sample spawn highway hub
    const hwSurface = manager.sampleSurface(0, 0);
    expect(hwSurface.surfaceType).toBe('highway');
    expect(hwSurface.height).toBeCloseTo(BASE_HIGHWAY_Y, 4);
    expect(hwSurface.biomeId).toBe('origamiReach');

    // 2. Sample a known cantilevered fractured plate in spawn sector (0, 0)
    const spawnSector = manager.getSector(0, 0)!;
    const plate = spawnSector.plateColliders[0]!;
    const cx = (plate.vertices[0]![0] + plate.vertices[1]![0] + plate.vertices[2]![0]) / 3;
    const cz = (plate.vertices[0]![2] + plate.vertices[1]![2] + plate.vertices[2]![2]) / 3;
    const plateSample = manager.sampleSurface(cx, cz);
    expect(plateSample.surfaceType).toBe('plate');
    expect(plateSample.height).toBeGreaterThan(ABYSS_Y + 10);
    expect(plateSample.normal.length()).toBeCloseTo(1, 4);

    // 3. Raycast downward onto highway deck at (0, 0)
    const hwHit = manager.raycast(new THREE.Vector3(0, 26, 0), new THREE.Vector3(0, -1, 0), 80);
    expect(hwHit).not.toBeNull();
    expect(hwHit!.point.y).toBeCloseTo(BASE_HIGHWAY_Y, 1);
    expect(hwHit!.normal.y).toBeGreaterThan(0.95);

    // 4. Raycast directly at a StructuralNode (e.g., canyon arch or tower)
    const archNode = spawnSector.structuralNodes.find((n) => n.kind === 'arch')!;
    const archCenter = archNode.bounds.getCenter(new THREE.Vector3());
    const rayOrigin = archCenter.clone().add(new THREE.Vector3(0, 0, 60));
    const rayDir = archCenter.clone().sub(rayOrigin).normalize();
    const structHit = manager.raycast(rayOrigin, rayDir, 120);
    expect(structHit).not.toBeNull();
    expect(structHit!.structureId).toBeDefined();
    expect(structHit!.distance).toBeLessThan(60);

    // 5. Raycast downward over an open abyss spot (far outside plates & highways)
    const openHit = manager.raycast(
      new THREE.Vector3(24, 5, 14),
      new THREE.Vector3(0, -1, 0),
      100,
    );
    expect(openHit).not.toBeNull();
    expect(openHit!.point.y).toBeLessThanOrEqual(BASE_HIGHWAY_Y + 5);

    manager.dispose();
    sharedMat.dispose();
  });

  it('switches world seeds via setSeed(), unloads active sectors, and preserves shared prewarmed materials', () => {
    const scene = new THREE.Scene();
    const sharedMat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: sharedMat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 16,
    });

    manager.warmupAround(0, 0, 1);
    expect(manager.seed).toBe(42019);
    expect(manager.getActiveSectorCount()).toBe(9);
    const heightA = manager.sampleSurface(48, -64).height;
    const origMat = manager.surfaceMaterial;
    const origAbyssMat = manager.abyssMaterial;

    // Switching to a different seed unloads active sectors and preserves material instances (0 shader compiles)
    manager.setSeed(77777);
    expect(manager.seed).toBe(77777);
    expect(manager.getActiveSectorCount()).toBe(0);
    expect(manager.surfaceMaterial).toBe(origMat);
    expect(manager.abyssMaterial).toBe(origAbyssMat);

    manager.warmupAround(0, 0, 1);
    expect(manager.getActiveSectorCount()).toBe(9);
    const heightB = manager.sampleSurface(48, -64).height;
    expect(heightB).not.toBeCloseTo(heightA, 2);

    // Switching back to 42019 reproduces the exact original height deterministically
    manager.setSeed(42019);
    manager.warmupAround(0, 0, 1);
    expect(manager.sampleSurface(48, -64).height).toBeCloseTo(heightA, 4);

    manager.dispose();
    sharedMat.dispose();
  });
});
