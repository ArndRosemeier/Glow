import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { WorldMapStore } from '../src/ui/index.ts';
import {
  SECTOR_SIZE,
  SectorManager,
  blendBiomeAtmosphere,
  computeMeshWorldBounds,
  generateSectorData,
  getDominantBiome,
  synthesizeMegastructureDNA,
} from '../src/world/index.ts';

describe('Phase 3B — Combinatorial Parametric Megastructure Grammar, Drivability & Collapse', () => {
  it('1. Determinism: identical (sx, sz, seed) produces identical DNA, part counts, vertex counts, and PlateColliders', () => {
    const seed = 42019;
    const d1 = generateSectorData(-2, -2, seed);
    const d2 = generateSectorData(-2, -2, seed);

    expect(d1.megastructures.length).toBeGreaterThanOrEqual(1);
    expect(d2.megastructures.length).toBe(d1.megastructures.length);
    expect(d1.megastructures[0]!.dna).toEqual(d2.megastructures[0]!.dna);
    expect(d1.megastructures[0]!.portalEntries).toEqual(d2.megastructures[0]!.portalEntries);

    const megaId = d1.megastructures[0]!.id;
    const parts1 = d1.destructibleParts.filter((p) => p.megastructureId === megaId);
    const parts2 = d2.destructibleParts.filter((p) => p.megastructureId === megaId);
    expect(parts1.length).toBeGreaterThanOrEqual(16);
    expect(parts1.length).toBe(parts2.length);

    for (let i = 0; i < parts1.length; i++) {
      expect(parts1[i]!.id).toBe(parts2[i]!.id);
      expect(parts1[i]!.geometry.getAttribute('position').count).toBe(
        parts2[i]!.geometry.getAttribute('position').count,
      );
    }

    const plates1 = d1.plateColliders.filter((p) => p.plateId?.includes('_n_mega_'));
    const plates2 = d2.plateColliders.filter((p) => p.plateId?.includes('_n_mega_'));
    expect(plates1.length).toBeGreaterThanOrEqual(4);
    expect(plates1).toEqual(plates2);
  });

  it('2. Variability & Anti-Repeat: >=5 topologies/vaults/circulations, >=4 portals across 32 sectors covering all 4 biomes with 0 adjacent signature repeats', () => {
    const seed = 42019;
    const topologies = new Set<string>();
    const vaults = new Set<string>();
    const circulations = new Set<string>();
    const portals = new Set<string>();
    const biomes = new Set<string>();
    const signatureGrid = new Map<string, string>();

    // 8 x 4 grid = 32 contiguous sectors spanning all 4 biomes
    for (let sx = -4; sx < 4; sx++) {
      for (let sz = -2; sz < 2; sz++) {
        const biomeId = getDominantBiome(sx * SECTOR_SIZE, sz * SECTOR_SIZE, seed);
        const dna = synthesizeMegastructureDNA(sx, sz, 0, biomeId, seed);
        biomes.add(biomeId);
        topologies.add(dna.topology);
        vaults.add(dna.vaultStyle);
        circulations.add(dna.circulation);
        portals.add(dna.portalConfig);
        signatureGrid.set(`${sx},${sz}`, dna.signature);
      }
    }

    expect(biomes.size).toBe(4);
    expect(topologies.size).toBeGreaterThanOrEqual(5);
    expect(vaults.size).toBeGreaterThanOrEqual(5);
    expect(circulations.size).toBeGreaterThanOrEqual(5);
    expect(portals.size).toBeGreaterThanOrEqual(4);

    // Verify 0 identical (topology, vaultStyle, circulation) signatures across all adjacent sectors
    let adjacentRepeats = 0;
    for (let sx = -4; sx < 4; sx++) {
      for (let sz = -2; sz < 2; sz++) {
        const sig = signatureGrid.get(`${sx},${sz}`)!;
        for (const [dx, dz] of [
          [1, 0],
          [0, 1],
          [1, 1],
          [1, -1],
        ] as const) {
          const neighbor = signatureGrid.get(`${sx + dx},${sz + dz}`);
          if (neighbor && neighbor === sig) {
            adjacentRepeats++;
          }
        }
      }
    }
    expect(adjacentRepeats).toBe(0);
  });

  it('3. Geometry Audit & Visual==Collider: every megastructure part passes auditGeometry, MeshWallCollider bounds < 1e-3m, and valid buildStage 0..4', () => {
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

    const megas = manager.getMegastructuresInActiveSectors();
    expect(megas.length).toBeGreaterThanOrEqual(6);

    let auditedParts = 0;
    const seenStages = new Set<number>();

    for (const sector of manager.getActiveSectors()) {
      for (const part of sector.destructibleParts.values()) {
        if (!part.spec.megastructureId) continue;
        auditedParts++;

        const report = auditGeometry(part.spec.geometry, {
          maxTriangles: 4000,
          maxDegenerateTriangles: 0,
          requireTronAttributes: true,
        });
        expect(report.ok, `${part.spec.id}: ${report.issues.join('; ')}`).toBe(true);

        // Visual == Collider world bounds exact alignment
        const liveBounds = computeMeshWorldBounds(part.mesh);
        const colBounds = part.wallCollider.worldBounds;
        expect(Math.abs(liveBounds.min.x - colBounds.min.x)).toBeLessThan(1e-3);
        expect(Math.abs(liveBounds.max.x - colBounds.max.x)).toBeLessThan(1e-3);
        expect(Math.abs(liveBounds.min.y - colBounds.min.y)).toBeLessThan(1e-3);
        expect(Math.abs(liveBounds.max.y - colBounds.max.y)).toBeLessThan(1e-3);
        expect(Math.abs(liveBounds.min.z - colBounds.min.z)).toBeLessThan(1e-3);
        expect(Math.abs(liveBounds.max.z - colBounds.max.z)).toBeLessThan(1e-3);

        expect(part.spec.buildStage).toBeDefined();
        expect(part.spec.buildStage).toBeGreaterThanOrEqual(0);
        expect(part.spec.buildStage).toBeLessThanOrEqual(4);
        seenStages.add(part.spec.buildStage!);
      }
    }

    expect(auditedParts).toBeGreaterThanOrEqual(100);
    expect(seenStages.has(0)).toBe(true);
    expect(seenStages.has(1)).toBe(true);
    expect(seenStages.has(2)).toBe(true);
    expect(seenStages.has(3)).toBe(true);
    expect(seenStages.has(4)).toBe(true);

    manager.dispose();
    mat.dispose();
  });

  it('4. Drive-Through Clearance & Drivability: 3x3 sanctuary ring portal centerlines are clear with >=7.5m headroom and all ramp/deck PlateColliders have ny >= 0.78', () => {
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

    const megas = manager.getMegastructuresInActiveSectors();
    expect(megas.length).toBeGreaterThanOrEqual(6);

    let checkedPortals = 0;
    let checkedPlates = 0;

    for (const mega of megas) {
      expect(mega.portalEntries.length).toBeGreaterThanOrEqual(2);
      for (const portal of mega.portalEntries) {
        checkedPortals++;
        // Probe along the portal drive-through centerline: threshold -> 6m inside -> 12m inside
        for (const dist of [0.5, 4.0, 8.5]) {
          const px = portal.x + portal.dirX * dist;
          const pz = portal.z + portal.dirZ * dist;
          const floor = manager.sampleSurface(px, pz, portal.y + 0.6, 2.0);
          const wallHit = manager.resolveHorizontalCollision(px, floor.height, pz, 1.35);
          if (wallHit) {
            const sec = manager.getSector(mega.sx, mega.sz)!;
            const culprits: string[] = [];
            for (const p of sec.destructibleParts.values()) {
              const distToWall = p.wallCollider.distanceToWallAtHeight(px, floor.height, pz);
              if (distToWall < 1.5) culprits.push(`${p.spec.id}(d=${distToWall.toFixed(2)})`);
            }
            expect(
              wallHit,
              `Portal obstructed in ${mega.id} (${mega.dna.topology}/${mega.dna.circulation}/${mega.dna.portalConfig}) at dist=${dist}: culprits=[${culprits.join(', ')}] hit=${JSON.stringify(wallHit)}`,
            ).toBeNull();
          }

          const ceil = manager.sampleCeiling(px, floor.height, pz, 1.1, 24.0);
          if (ceil) {
            const headroom = ceil.height - floor.height;
            expect(
              headroom,
              `Low portal headroom (${headroom.toFixed(2)}m) in ${mega.id} (${mega.dna.circulation}) hit ${ceil.sourceId}`,
            ).toBeGreaterThanOrEqual(7.5);
          }
        }
      }
    }

    for (const sector of manager.getActiveSectors()) {
      for (const plate of sector.plateColliders) {
        if (!plate.plateId?.includes('_n_mega_')) continue;
        checkedPlates++;
        expect(plate.normal[1]).toBeGreaterThanOrEqual(0.78);
      }
    }

    expect(checkedPortals).toBeGreaterThanOrEqual(12);
    expect(checkedPlates).toBeGreaterThanOrEqual(24);

    manager.dispose();
    mat.dispose();
  });

  it('5. Indoor Multi-Support Collapse Cascade: blasting ground columns cascades mezzanines/ribs/roofs, removes PlateColliders & ceilings immediately, and persists via SectorDeltaLog', () => {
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

    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
    });

    const sector = manager.getSector(-2, -2)!;
    const mega = sector.megastructures[0]!;
    expect(mega).toBeDefined();

    // Find all Stage-0 primary structural columns of this megastructure
    const primaryColumns = Array.from(sector.destructibleParts.values()).filter(
      (p) =>
        p.spec.megastructureId === mega.id &&
        p.spec.kind === 'pillar' &&
        p.spec.buildStage === 0,
    );
    expect(primaryColumns.length).toBeGreaterThanOrEqual(6);

    const upperDecksBefore = Array.from(sector.destructibleParts.values()).filter(
      (p) =>
        p.spec.megastructureId === mega.id &&
        (p.spec.kind === 'deck' || p.spec.kind === 'ramp') &&
        p.spec.buildStage === 2,
    );
    const vaultsBefore = Array.from(sector.destructibleParts.values()).filter(
      (p) =>
        p.spec.megastructureId === mega.id &&
        (p.spec.kind === 'roof' || p.spec.kind === 'rib') &&
        p.spec.buildStage === 3,
    );
    expect(upperDecksBefore.length).toBeGreaterThanOrEqual(2);
    expect(vaultsBefore.length).toBeGreaterThanOrEqual(3);

    // Record a roof/ceiling sample point under the central vault before demolition
    const ceilBefore = manager.sampleCeiling(
      mega.center[0],
      mega.center[1],
      mega.center[2],
      2.5,
      36.0,
    );
    expect(ceilBefore).not.toBeNull();

    const plateIdsBefore = upperDecksBefore
      .map((p) => p.spec.plateId)
      .filter((id): id is string => Boolean(id));
    expect(plateIdsBefore.length).toBeGreaterThanOrEqual(2);

    // Blast all primary ground columns -> dependent walls, mezzanines, ramps, vaults, and crown cascade!
    let totalCascaded = 0;
    for (const col of primaryColumns) {
      if (col.destroyed) continue;
      const res = destruction.applyHit(
        col.spec.id,
        col.mesh.position.clone(),
        new THREE.Vector3(0.4, 0.2, -0.9).normalize(),
        250,
      );
      expect(res.destroyed).toBe(true);
      totalCascaded += res.cascadedCount;
    }

    expect(totalCascaded).toBeGreaterThanOrEqual(6);
    expect(destruction.getStats().activeFallingBodies).toBeGreaterThanOrEqual(4);

    // Dependent upper decks & vault bays must be detached and their PlateColliders removed immediately
    const remainingVaults = Array.from(sector.destructibleParts.values()).filter(
      (p) =>
        !p.destroyed &&
        p.spec.megastructureId === mega.id &&
        (p.spec.kind === 'roof' || p.spec.kind === 'rib') &&
        p.spec.buildStage === 3,
    );
    expect(remainingVaults.length).toBe(0);

    for (const pid of plateIdsBefore) {
      const stillPresent = sector.plateColliders.some((pc) => pc.plateId === pid);
      expect(stillPresent).toBe(false);
    }

    // Ceiling above the collapsed central vault has vanished
    const ceilAfter = manager.sampleCeiling(
      mega.center[0],
      mega.center[1],
      mega.center[2],
      2.5,
      36.0,
    );
    expect(ceilAfter).toBeNull();

    // Unload and reload sector (-2, -2): SectorDeltaLog persists every destroyed column, mezzanine & vault!
    manager.warmupAround(640, 0, 0);
    expect(manager.getSector(-2, -2)).toBeUndefined();
    manager.warmupAround(-320, -320, 0);
    const reloaded = manager.getSector(-2, -2)!;
    const vaultsAfterReload = Array.from(reloaded.destructibleParts.values()).filter(
      (p) =>
        !p.destroyed &&
        p.spec.megastructureId === mega.id &&
        (p.spec.kind === 'roof' || p.spec.kind === 'rib') &&
        p.spec.buildStage === 3,
    );
    expect(vaultsAfterReload.length).toBe(0);
    for (const pid of plateIdsBefore) {
      expect(reloaded.plateColliders.some((pc) => pc.plateId === pid)).toBe(false);
    }

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('6. Map POI Sync: WorldMapStore records megastructure_interior markers with topology/vault labels from active sectors', () => {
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

    const store = new WorldMapStore();
    store.syncFromSectorManager(manager);

    const megaMarkers = store
      .getExploredSectors()
      .flatMap((sec) => sec.markers.filter((m) => m.kind === 'megastructure_interior'));
    expect(megaMarkers.length).toBeGreaterThanOrEqual(6);

    const s0Mega = store
      .getSector(-2, -2)!
      .markers.find((m) => m.kind === 'megastructure_interior');
    expect(s0Mega).toBeDefined();
    expect(s0Mega!.label).toContain('·');
    expect(s0Mega!.topologyLabel).toBeTruthy();
    expect(s0Mega!.vaultLabel).toBeTruthy();
    expect(s0Mega!.live).toBe(true);

    manager.dispose();
    mat.dispose();
  });

  it('7. Enclosed Cathedral Ceilings & Biome Palette Identity: all vault bays emit downward-facing soffit ceilings and Origami Reach vs Lattice palettes are unmistakably distinct', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(-320, -320, 2);

    const megas = manager.getMegastructuresInActiveSectors();
    expect(megas.length).toBeGreaterThanOrEqual(6);

    // Every completed enterable megastructure (stage >= 3) must have solid downward-facing ceiling soffits
    let checkedCompleted = 0;
    for (const mega of megas) {
      if (mega.currentStage < 3) continue;
      checkedCompleted++;
      const ceil = manager.sampleCeiling(
        mega.center[0],
        mega.center[1] + 0.5,
        mega.center[2],
        4.5,
        36.0,
      );
      expect(
        ceil,
        `Missing enclosed overhead ceiling soffit in ${mega.id} (${mega.dna.vaultStyle})`,
      ).not.toBeNull();
      expect(ceil!.normal.y).toBeLessThanOrEqual(-0.45);
      expect(ceil!.height - mega.center[1]).toBeGreaterThanOrEqual(8.0);
    }
    expect(checkedCompleted).toBeGreaterThanOrEqual(3);

    // Origami Reach (NW glacier-teal + champagne-gold) vs The Lattice (NE obsidian-violet + magenta/cobalt)
    const origamiAtmo = blendBiomeAtmosphere(-480, -480, 42019);
    const latticeAtmo = blendBiomeAtmosphere(480, -480, 42019);
    const origamiHorizon = new THREE.Color(origamiAtmo.horizonColor);
    const latticeHorizon = new THREE.Color(latticeAtmo.horizonColor);
    // Glacier-teal horizon has higher green channel than red; obsidian-violet horizon has higher red/blue than green
    expect(origamiHorizon.g).toBeGreaterThan(origamiHorizon.r);
    expect(latticeHorizon.g).toBeLessThan(latticeHorizon.r);
    expect(latticeHorizon.b).toBeGreaterThan(latticeHorizon.g);
    const colorDist = Math.hypot(
      origamiHorizon.r - latticeHorizon.r,
      origamiHorizon.g - latticeHorizon.g,
      origamiHorizon.b - latticeHorizon.b,
    );
    expect(colorDist).toBeGreaterThan(0.25);

    manager.dispose();
    mat.dispose();
  });
});
