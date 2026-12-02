import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, AiPilotSystem, QuantaSystem } from '../src/actors/index.ts';
import { resolveSafeSurfacePose } from '../src/app/surfacePose.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
} from '../src/factions/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  CLASSIC_SPAWN_Z,
  CLASSIC_WORLD_SEED,
  SOVEREIGN_RAID_ATTACK_RANGE,
  SectorManager,
  SovereignCoreSystem,
  evalBaseTerrainHeight,
  evaluateNSHighway,
  getMountainTunnelsForSector,
  isChasmAt,
  isPointInMountainTunnel,
  resolveFactionHomeSpawn,
  resolveSovereignCenterpieces,
  sampleBiomeAt,
  worldToSectorCoord,
} from '../src/world/index.ts';

describe('v0.031 — Faction Home-Territory Spawning & Peaceful Fresh Start', () => {
  it('resolves deterministic safe home-territory spawns for all 4 factions across multiple seeds and preserves classic Weavers spawn', () => {
    const seeds = [CLASSIC_WORLD_SEED, 12345, 77777, 24680, 99991];
    const classicHw = evaluateNSHighway(CLASSIC_SPAWN_Z, 0, CLASSIC_WORLD_SEED);

    for (const seed of seeds) {
      const cores = Object.values(resolveSovereignCenterpieces(seed));

      for (const factionId of ALL_FACTION_IDS) {
        const spawn = resolveFactionHomeSpawn(factionId, seed);
        const expectedBiome = FACTION_DEFINITIONS[factionId].homeBiome;
        const sampled = sampleBiomeAt(spawn.x, spawn.z, seed);

        expect(spawn.factionId).toBe(factionId);
        expect(spawn.biomeId).toBe(expectedBiome);
        expect(sampled.factionId).toBe(factionId);
        expect(sampled.biomeId).toBe(expectedBiome);

        // Must be deterministic across repeated calls
        const repeat = resolveFactionHomeSpawn(factionId, seed);
        expect(repeat).toEqual(spawn);

        // Must be on solid terrain (not over chasm) and outside Mountain Bore Tunnels
        expect(isChasmAt(spawn.x, spawn.z, seed)).toBe(false);
        const sx = worldToSectorCoord(spawn.x);
        const sz = worldToSectorCoord(spawn.z);
        const tunnels = getMountainTunnelsForSector(sx, sz, seed);
        expect(isPointInMountainTunnel(spawn.x, spawn.z, tunnels, seed, 6)).toBe(false);

        // Must be safely outside every Sovereign Core raid attack radius
        for (const core of cores) {
          const dist = Math.hypot(core.center[0] - spawn.x, core.center[2] - spawn.z);
          expect(dist).toBeGreaterThan(SOVEREIGN_RAID_ATTACK_RANGE + 20);
        }

        // Classic scenic Origami Reach spawn preserved 1:1 for Weavers on default seed
        if (factionId === 'weavers' && seed === CLASSIC_WORLD_SEED) {
          expect(spawn.x).toBeCloseTo(classicHw.offset, 6);
          expect(spawn.y).toBeCloseTo(classicHw.height, 6);
          expect(spawn.z).toBe(CLASSIC_SPAWN_Z);
          expect(spawn.yaw).toBeCloseTo(Math.atan2(classicHw.dOffset, 1), 6);
        }
      }
    }
  });

  it('guarantees zero hostile attacks, zero hostile bolts, and zero player damage on fresh start for all 4 declared factions', () => {
    const seed = CLASSIC_WORLD_SEED;
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial,
      deltaLog,
      seed,
      streamRadius: 2,
    });
    const factionSystem = new FactionSystem();
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
    const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
    const playerHits: Array<{ source: string; damage: number; factionId?: string }> = [];

    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem,
      factionSystem,
      quantaSystem,
      surfaceMaterial,
      onPlayerHit: (damage, factionId) => {
        playerHits.push({ source: 'actor', damage, factionId });
      },
    });
    const sovereignCores = new SovereignCoreSystem(scene, {
      worldSeed: seed,
      surfaceMaterial,
      sampleTerrainHeight: (x, z) => evalBaseTerrainHeight(x, z, seed),
      onCoreSweepHit: (coreId, damage) => {
        playerHits.push({ source: `sovereign:${coreId}`, damage });
      },
    });

    for (const factionId of ALL_FACTION_IDS) {
      playerHits.length = 0;
      actorSystem.reset(true);
      factionSystem.reset();
      sovereignCores.reset();

      factionSystem.setAllegiance(factionId);
      destructionSystem.setProtectedFaction(factionId);
      actorSystem.setPlayerAllegiance(factionId);

      const home = resolveFactionHomeSpawn(factionId, seed);
      sectorManager.warmupAround(home.x, home.z, 2);
      const safePose = resolveSafeSurfacePose(sectorManager, home.x, home.z, seed, home.y);
      expect(safePose.surface.surfaceType).not.toBe('abyss');
      expect(sampleBiomeAt(safePose.pos.x, safePose.pos.z, seed).factionId).toBe(factionId);

      actorSystem.clearHostilesAround(safePose.pos, 180);
      actorSystem.coolHeat(100);
      expect(actorSystem.hasHostilesNear(safePose.pos, 150)).toBe(false);

      const aiPilots = new AiPilotSystem(seed);
      aiPilots.setPilotCount(2, { x: safePose.pos.x, z: safePose.pos.z - 28 }, seed);

      // Step 8.0 seconds of fully active simulation (allowCombatFire = true)
      let elapsed = 0;
      let aiHitsOnPlayer = 0;
      for (let i = 0; i < 160; i++) {
        elapsed += 0.05;
        actorSystem.update(0.05, elapsed, safePose.pos, true);
        sovereignCores.update(0.05, elapsed, safePose.pos, true);
        const aiEv = aiPilots.update(0.05, {
          seed,
          humanPilots: [
            {
              pilotId: 1,
              name: 'LOCAL',
              isAi: false,
              x: safePose.pos.x,
              y: safePose.pos.y,
              z: safePose.pos.z,
              yaw: home.yaw,
              formId: 'cycle',
              factionId,
            },
          ],
          relayGates: sectorManager.getRelayGatesInActiveSectors(),
        });
        aiHitsOnPlayer += aiEv.pilotHits.filter((h) => h.targetPilotId === 1).length;
      }

      expect(playerHits).toHaveLength(0);
      expect(aiHitsOnPlayer).toBe(0);
      expect(actorSystem.hasHostilesNear(safePose.pos, 150)).toBe(false);
      expect(actorSystem.getStats().totalHostiles).toBe(0);
      expect(actorSystem.getStats().activeHostileBolts).toBe(0);
      expect(actorSystem.getGridHeat().value).toBe(0);
    }

    actorSystem.dispose();
    sovereignCores.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    surfaceMaterial.dispose();
  });

  it('prevents rival border Relay Gates from dispatching hostile waves while standing inside declared home territory at Heat 0', () => {
    const seed = CLASSIC_WORLD_SEED;
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial,
      deltaLog,
      seed,
      streamRadius: 2,
    });
    const home = resolveFactionHomeSpawn('weavers', seed);
    const homePos = new THREE.Vector3(home.x, home.y, home.z);
    sectorManager.warmupAround(home.x, home.z, 2);

    const factionSystem = new FactionSystem();
    factionSystem.setAllegiance('weavers');
    // Make neighboring Archivists hostile while player is peacefully at Heat 0 in Weavers home territory
    factionSystem.adjustStanding('archivists', -50);
    expect(factionSystem.getStance('archivists')).toBe('hostile');

    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
    const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem,
      factionSystem,
      quantaSystem,
      surfaceMaterial,
      maxHarvesters: 0,
      maxBuilders: 0,
    });
    actorSystem.setPlayerAllegiance('weavers');

    let t = 0;
    for (let i = 0; i < 100; i++) {
      t += 0.05;
      actorSystem.update(0.05, t, homePos, true);
    }
    expect(actorSystem.getStats().totalHostiles).toBe(0);
    expect(actorSystem.getStats().activeDispatches).toBe(0);

    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    surfaceMaterial.dispose();
  });
});
