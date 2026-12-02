import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ActorSystem,
  QuantaSystem,
  buildBuilderDroneGeometry,
  buildEnforcerGeometry,
  buildFactionStructureGeometry,
  buildHarvesterGeometry,
  buildQuantaShardGeometry,
  buildWireframeScaffoldGeometry,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
  biomeToOwnerFaction,
  pickCompetingFaction,
} from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import { CycleController, EnergyPool } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';

describe('Milestone 3 — Factions, Autonomous Actors & Space Reuse', () => {
  it('tracks faction standing ripples, hostile/allied transitions, and biome ownership', () => {
    const events: Array<{ factionId: string; stance: string }> = [];
    const factions = new FactionSystem({
      onStanceChange: (e) => events.push({ factionId: e.factionId, stance: e.stance }),
    });

    expect(biomeToOwnerFaction('lattice')).toBe('architects');
    expect(biomeToOwnerFaction('overclockForge')).toBe('reclaimers');
    expect(biomeToOwnerFaction('origamiReach')).toBe('weavers');
    expect(biomeToOwnerFaction('alabasterArchive')).toBe('archivists');

    // Demolishing 2 architect structures pushes Architects <= -25 (hostile) and lifts opposing coalition rival Weavers (+12)
    factions.recordStructureDestroyed('architects');
    expect(factions.getStanding('architects')).toBe(-14);
    expect(factions.getStanding('weavers')).toBe(6);
    expect(factions.getStance('architects')).toBe('neutral');

    factions.recordStructureDestroyed('architects');
    expect(factions.getStanding('architects')).toBe(-28);
    expect(factions.getStance('architects')).toBe('hostile');
    expect(factions.getHostileFactions()).toContain('architects');
    expect(events.some((e) => e.factionId === 'architects' && e.stance === 'hostile')).toBe(true);

    // Boosting Reclaimers past +35 turns them Allied
    factions.adjustStanding('reclaimers', 36);
    expect(factions.getStance('reclaimers')).toBe('allied');

    // Competing faction picker always chooses a non-native faction
    for (const biome of ['origamiReach', 'lattice', 'alabasterArchive', 'overclockForge'] as const) {
      const native = biomeToOwnerFaction(biome);
      const competing = pickCompetingFaction(biome, 17);
      expect(competing).not.toBe(native);
    }
  });

  it('passes geometry audit across all actor silhouettes, scaffolds, quanta, and 4 built structures', () => {
    for (const factionId of ALL_FACTION_IDS) {
      const def = FACTION_DEFINITIONS[factionId];
      for (const geom of [
        buildHarvesterGeometry(factionId),
        buildBuilderDroneGeometry(factionId),
        buildEnforcerGeometry(factionId),
        buildWireframeScaffoldGeometry(6, 18, def.glowColor),
        buildFactionStructureGeometry(def.blueprintId),
      ]) {
        const audit = auditGeometry(geom, { maxTriangles: 15000 });
        expect(audit.ok, `${factionId} ${def.blueprintId}: ${audit.issues.join(', ')}`).toBe(true);
        expect(audit.triangleCount).toBeGreaterThan(8);
        geom.dispose();
      }
    }

    const quantaGeom = buildQuantaShardGeometry();
    const quantaAudit = auditGeometry(quantaGeom, { maxTriangles: 2000 });
    expect(quantaAudit.ok).toBe(true);
    quantaGeom.dispose();
  });

  it('executes full space-reuse lifecycle: destroy -> cleared parcel -> builder constructs new structure -> persists across sector reload', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial,
      deltaLog,
      seed: 42019,
      streamRadius: 1,
    });
    sectorManager.warmupAround(-320, -320, 1);

    const factionSystem = new FactionSystem();
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
    const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
    const builtEvents: string[] = [];
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem,
      factionSystem,
      quantaSystem,
      surfaceMaterial,
      builderDurationSec: 0.4,
      maxHarvesters: 0,
      maxBuilders: 1,
      maxEnforcers: 0,
      onStructureBuilt: (ev) => builtEvents.push(ev.id),
    });

    // 1. Destroy a structure in faction quadrant sector (-2,-2) that owns a parcel
    const sectorW = sectorManager.getSector(-2, -2)!;
    const targetPart = Array.from(sectorW.destructibleParts.values()).find(
      (d) => typeof d.spec.parcelId === 'string' && d.spec.parcelId.length > 0,
    )!;
    expect(targetPart).toBeDefined();
    const clearedParcelId = targetPart.spec.parcelId!;

    const hitRes = destructionSystem.applyHit(
      targetPart.spec.id,
      targetPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      500,
    );
    expect(hitRes.destroyed).toBe(true);
    expect(deltaLog.isParcelCleared(-2, -2, clearedParcelId)).toBe(true);

    // 2. Tick ActorSystem so the Builder spawns, flies to cleared parcel, projects scaffold, and materializes a NEW structure
    const playerPos = targetPart.mesh.position.clone().add(new THREE.Vector3(0, 2, 18));
    let t = 0;
    for (let step = 0; step < 320 && builtEvents.length === 0; step++) {
      t += 0.05;
      actorSystem.update(0.05, t, playerPos, false);
    }

    expect(builtEvents.length).toBeGreaterThanOrEqual(1);
    expect(deltaLog.getTotalBuiltStructureCount()).toBeGreaterThanOrEqual(1);

    // 3. Stream away to unload (-2,-2), then return — verify the newly constructed structure persists!
    sectorManager.warmupAround(1600, 1600, 1);
    expect(sectorManager.getSector(-2, -2)).toBeUndefined();

    sectorManager.warmupAround(-320, -320, 1);
    const reloadedSector = sectorManager.getSector(-2, -2)!;
    expect(reloadedSector).toBeDefined();
    expect(reloadedSector.destructibleParts.has(builtEvents[0]!)).toBe(true);

    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    surfaceMaterial.dispose();
  });

  it('transforms unloaded cleared parcels via distant abstract space-reuse tick', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial,
      deltaLog,
      seed: 42019,
      streamRadius: 1,
    });
    sectorManager.warmupAround(0, 0, 1);

    // Mark a cleared parcel in an unloaded distant sector (5, 5)
    deltaLog.markParcelCleared(5, 5, 'parcel_distant_test_0');

    const factionSystem = new FactionSystem();
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
    const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem,
      factionSystem,
      quantaSystem,
      surfaceMaterial,
    });

    const transformed = actorSystem.tickAbstractSpaceReuse(true);
    expect(transformed).toBe(1);
    expect(deltaLog.getBuiltStructures(5, 5).length).toBe(1);
    expect(deltaLog.isParcelCleared(5, 5, 'parcel_distant_test_0')).toBe(false);

    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    surfaceMaterial.dispose();
  });

  it('magnetizes and collects Quanta Shards into EnergyPool and enforces Rogue permadeath on Enforcer damage', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const energyPool = new EnergyPool({ maxEnergy: 100 });
    energyPool.trySpend(50, 1.0);
    expect(energyPool.energy).toBe(50);

    const quanta = new QuantaSystem({
      scene,
      surfaceMaterial,
      onCollect: (gain) => {
        energyPool.restore(gain);
      },
    });

    quanta.spawnShards(new THREE.Vector3(0, 2, -6), 2, 0.5);
    expect(quanta.activeCount).toBe(2);

    const playerPos = new THREE.Vector3(0, 2, -4);
    for (let i = 0; i < 40; i++) {
      quanta.update(0.05, i * 0.05, playerPos);
    }
    expect(quanta.collectedCount).toBe(2);
    expect(energyPool.energy).toBe(74);

    // Enforcer combat damage triggers Rogue Mode permadeath at 0 integrity
    let rogueOver = false;
    const rogueController = new CycleController({
      energyPool,
      mode: 'rogue',
      callbacks: {
        onRogueGameOver: () => {
          rogueOver = true;
        },
      },
    });
    expect(rogueController.applyDamage(40)).toBe(false);
    expect(rogueController.integrity).toBe(60);
    expect(rogueController.applyDamage(65)).toBe(true);
    expect(rogueController.isGameOver).toBe(true);
    expect(rogueOver).toBe(true);

    // Sandbox mode recompiles cleanly with full integrity instead of Game Over
    const sandboxController = new CycleController({ energyPool, mode: 'sandbox' });
    expect(sandboxController.applyDamage(120)).toBe(true);
    expect(sandboxController.isGameOver).toBe(false);
    expect(sandboxController.integrity).toBe(100);

    quanta.dispose();
    surfaceMaterial.dispose();
  });
});
