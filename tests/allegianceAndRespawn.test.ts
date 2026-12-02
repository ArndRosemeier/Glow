import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { FactionSystem, biomeToOwnerFaction } from '../src/factions/index.ts';
import {
  SaveSlotStore,
  type SaveSnapshotPayload,
  type SaveStorageLike,
} from '../src/persistence/saveStore.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SettingsStore } from '../src/ui/settingsStore.ts';
import { SectorManager } from '../src/world/index.ts';

function createMemoryStorage(): SaveStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createHarness(seed = 42019) {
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
  sectorManager.warmupAround(0, 0, 2);

  const factionSystem = new FactionSystem();
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
  const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
  const playerHits: Array<{ damage: number; factionId: string }> = [];
  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    surfaceMaterial,
    maxHarvesters: 0,
    maxBuilders: 0,
    maxEnforcers: 4,
    onPlayerHit: (damage, factionId) => playerHits.push({ damage, factionId }),
  });

  return {
    scene,
    surfaceMaterial,
    deltaLog,
    sectorManager,
    factionSystem,
    quantaSystem,
    destructionSystem,
    actorSystem,
    playerHits,
    dispose: () => {
      actorSystem.dispose();
      destructionSystem.dispose();
      quantaSystem.dispose();
      sectorManager.dispose();
      surfaceMaterial.dispose();
    },
  };
}

function makeBaseSavePayload(overrides: Partial<SaveSnapshotPayload> = {}): SaveSnapshotPayload {
  return {
    biomeLabel: 'ORIGAMI REACH',
    player: {
      position: [0, 12, -20],
      yaw: 0.25,
      activeFormId: 'cycle',
      integrity: 94,
      energy: 82,
    },
    progression: {
      quanta: 210,
      totalQuantaEarned: 420,
      coreTiers: {
        flux_capacitor: 1,
        prism_resonance: 1,
        kinetic_overdrive: 1,
        aegis_lattice: 1,
      },
      overclocks: {
        cycle_twin_bolt: false,
        cycle_hardlight_wake: false,
        prism_refraction_split: false,
        delta_storm_salvo: false,
        siege_seismic_aftershock: false,
        siege_repulsor_nova: false,
      },
      unlockedForms: ['cycle', 'hover_prism'],
      claimedSites: [],
    },
    factionStandings: {
      architects: 0,
      reclaimers: -10,
      weavers: 25,
      archivists: 10,
    },
    world: {
      worldSeed: 55123,
      deltaLog: { sectors: [], grandPlans: [] },
      exploredSectors: ['0,0'],
    },
    telemetry: {
      elapsedSeconds: 180,
      distanceTravelled: 950,
      boltsFired: 42,
      topSpeed: 88,
      biomesVisited: ['origamiReach'],
      derezzCount: 0,
    },
    ...overrides,
  };
}

describe('v0.030 — Declarable Faction Allegiance, Friendly-Fire Guard & Safe Respawn', () => {
  it('guarantees FactionSystem allegiance enforces permanent 2v2 coalition war rules (home + ally allied >= +35, enemies <= -30)', () => {
    const factions = new FactionSystem();
    expect(factions.getAllegiance()).toBe('weavers');
    expect(factions.isHostile('weavers')).toBe(false);

    // Once pledged, home & coalition ally stay permanently allied (>= +35), never hostile
    factions.setAllegiance('weavers');
    expect(factions.getStanding('weavers')).toBe(60);
    expect(factions.getStanding('archivists')).toBe(45);
    expect(factions.getStanding('architects')).toBe(-55);
    expect(factions.getStanding('reclaimers')).toBe(-55);

    factions.adjustStanding('weavers', -100);
    factions.adjustStanding('archivists', -100);
    expect(factions.getStanding('weavers')).toBe(35);
    expect(factions.getStanding('archivists')).toBe(35);
    expect(factions.getStance('weavers')).toBe('allied');
    expect(factions.getStance('archivists')).toBe('allied');
    expect(factions.isHostile('weavers')).toBe(false);
    expect(factions.isHostile('archivists')).toBe(false);
    expect(factions.getHostileFactions()).toEqual(['architects', 'reclaimers']);

    // Opposing coalition enemies remain permanently hostile (<= -30)
    factions.adjustStanding('architects', 100);
    expect(factions.getStanding('architects')).toBe(-30);
    expect(factions.getStance('architects')).toBe('hostile');

    // Switching allegiance (e.g. on Title Screen / Sandbox) flips coalition standings cleanly
    factions.setAllegiance('architects');
    expect(factions.getAllegiance()).toBe('architects');
    expect(factions.getStanding('architects')).toBe(60);
    expect(factions.getStanding('reclaimers')).toBe(45);
    expect(factions.getStance('architects')).toBe('allied');
    expect(factions.getStance('reclaimers')).toBe('allied');
    expect(factions.isHostile('weavers')).toBe(true);
    expect(factions.isHostile('archivists')).toBe(true);
  });

  it('blocks player friendly-fire on protected faction structures & Relay Gates while allowing rival structures, Blueprint Vaults, and AI hits', () => {
    const h = createHarness();
    const sectorW = h.sectorManager.getSector(-1, -1)!;
    const owner0 = biomeToOwnerFaction(sectorW.biomeId);
    h.destructionSystem.setProtectedFaction(owner0);
    expect(h.destructionSystem.getProtectedFaction()).toBe(owner0);

    // 1. Allied regular structure -> blocked for source='player'
    const alliedPart = Array.from(sectorW.destructibleParts.values()).find(
      (p) =>
        p.spec.kind !== 'blueprint_vault' &&
        p.spec.kind !== 'relay_gate' &&
        h.sectorManager.getStructureOwnerFaction(p.spec.id) === owner0,
    )!;
    expect(alliedPart).toBeDefined();
    const hpBefore = h.destructionSystem.getRemainingHp(alliedPart.spec.id, alliedPart.spec.maxHp);
    const blockedRes = h.destructionSystem.applyHit(
      alliedPart.spec.id,
      alliedPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'player' },
    );
    expect(blockedRes.handled).toBe(false);
    expect(blockedRes.friendlyFireBlocked).toBe(true);
    expect(blockedRes.destroyed).toBe(false);
    expect(h.destructionSystem.getRemainingHp(alliedPart.spec.id, alliedPart.spec.maxHp)).toBe(hpBefore);

    // 2. Allied Relay Gate -> blocked for source='player'
    const alliedGate = h.sectorManager
      .getRelayGatesInActiveSectors()
      .find((g) => g.live && g.factionId === owner0);
    expect(alliedGate).toBeDefined();
    const gateBlocked = h.destructionSystem.applyHit(
      alliedGate!.gateId,
      new THREE.Vector3(...alliedGate!.position),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'player' },
    );
    expect(gateBlocked.handled).toBe(false);
    expect(gateBlocked.friendlyFireBlocked).toBe(true);
    expect(gateBlocked.destroyed).toBe(false);

    // 3. Same allied structure CAN still be damaged by source='ai'
    const aiRes = h.destructionSystem.applyHit(
      alliedPart.spec.id,
      alliedPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'ai' },
    );
    expect(aiRes.handled).toBe(true);
    expect(aiRes.destroyed).toBe(true);
    expect(aiRes.friendlyFireBlocked).toBeUndefined();

    // 4. Rival faction structure -> full player damage allowed
    const rivalPart = h.sectorManager
      .getDestructiblesInRadius(new THREE.Vector3(0, 0, 0), 420)
      .find((item) => {
        const fac = h.sectorManager.getStructureOwnerFaction(item.id);
        return fac !== null && fac !== owner0 && item.kind !== 'blueprint_vault';
      });
    expect(rivalPart).toBeDefined();
    const rivalRes = h.destructionSystem.applyHit(
      rivalPart!.id,
      rivalPart!.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'player' },
    );
    expect(rivalRes.handled).toBe(true);
    expect(rivalRes.destroyed).toBe(true);
    expect(rivalRes.friendlyFireBlocked).toBeUndefined();

    // 5. Blueprint Vault belonging to protected faction MUST remain breachable (never soft-lock form unlocks!)
    let vault = h.sectorManager.getBlueprintVaultsInActiveSectors().find((v) => v.live);
    if (!vault) {
      h.sectorManager.warmupAround(320, 320, 2);
      vault = h.sectorManager.getBlueprintVaultsInActiveSectors().find((v) => v.live);
    }
    expect(vault).toBeDefined();
    h.destructionSystem.setProtectedFaction(vault!.factionId);
    const vaultRes = h.destructionSystem.applyHit(
      vault!.vaultId,
      new THREE.Vector3(...vault!.position),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'player' },
    );
    expect(vaultRes.handled).toBe(true);
    expect(vaultRes.destroyed).toBe(true);
    expect(vaultRes.friendlyFireBlocked).toBeUndefined();

    h.dispose();
  });

  it('blocks player damageActor & stunActor on allied actors, excludes allied targets from lock-on, prevents allied attacks, and clears hostiles safely', () => {
    const h = createHarness();
    h.factionSystem.setAllegiance('weavers');
    h.actorSystem.setPlayerAllegiance('weavers');
    expect(h.actorSystem.getPlayerAllegiance()).toBe('weavers');

    const playerPos = new THREE.Vector3(0, 2, 0);
    const alliedEnforcer = h.actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(0, 12, -32),
      'weavers',
    );
    const rivalReaper = h.actorSystem.spawnHostileArchetype(
      'null_reaper',
      new THREE.Vector3(16, 12, -36),
      'reclaimers',
    );

    // 1. Direct player damage on allied actor -> blocked (0 HP lost, 0 standing penalty)
    const alliedHp = alliedEnforcer.hp;
    const standingBefore = h.factionSystem.getStanding('weavers');
    const dmgBlocked = h.actorSystem.damageActor(alliedEnforcer.id, 999, { source: 'player' });
    expect(dmgBlocked.handled).toBe(false);
    expect(dmgBlocked.friendlyFireBlocked).toBe(true);
    expect(dmgBlocked.destroyed).toBe(false);
    expect(dmgBlocked.remainingHp).toBe(alliedHp);
    expect(h.factionSystem.getStanding('weavers')).toBe(standingBefore);

    // 2. Player stunActor (Light-Ribbon Trap) on allied actor -> blocked (0 stun, 0 HP lost)
    const stunBlocked = h.actorSystem.stunActor(alliedEnforcer.id, 2.5, 40, 'player');
    expect(stunBlocked.handled).toBe(false);
    expect(stunBlocked.friendlyFireBlocked).toBe(true);
    expect(stunBlocked.stunned).toBe(false);
    expect(stunBlocked.destroyed).toBe(false);
    expect(stunBlocked.remainingHp).toBe(alliedHp);

    // 3. Target lock-on excludes allied actors & allied Relay Gates (while keeping rivals targetable)
    const targets = h.actorSystem.getTargetableActors();
    expect(targets.some((t) => t.id === alliedEnforcer.id)).toBe(false);
    expect(targets.some((t) => t.id === rivalReaper.id)).toBe(true);
    const alliedGateIds = new Set(
      h.sectorManager
        .getRelayGatesInActiveSectors()
        .filter((g) => g.live && g.factionId === 'weavers')
        .map((g) => g.gateId),
    );
    for (const gid of alliedGateIds) {
      expect(targets.some((t) => t.id === gid)).toBe(false);
    }

    // 4. Allied combat units NEVER fire at the player even at high Grid Heat
    h.actorSystem.setGridHeat(95);
    // Remove rival so only allied unit is present
    const rivalKill = h.actorSystem.damageActor(rivalReaper.id, 999, { source: 'player' });
    expect(rivalKill.handled).toBe(true);
    expect(rivalKill.destroyed).toBe(true);

    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true);
    }
    expect(h.playerHits.length).toBe(0);
    expect(h.actorSystem.getActiveHostileBolts().length).toBe(0);
    // Allied defender does NOT count as a hostile blocking safe respawn
    expect(h.actorSystem.hasHostilesNear(playerPos, 120)).toBe(false);

    // 5. Rival hostiles DO count in hasHostilesNear and are cleanly purged by clearHostilesAround + coolHeat
    h.actorSystem.spawnHostileArchetype('interceptor', new THREE.Vector3(12, 14, -22), 'architects');
    h.actorSystem.spawnHostileArchetype('aegis_bastion', new THREE.Vector3(-18, 12, -40), 'reclaimers');
    expect(h.actorSystem.hasHostilesNear(playerPos, 120)).toBe(true);

    const cleared = h.actorSystem.clearHostilesAround(playerPos, 150);
    h.actorSystem.coolHeat(100);
    expect(cleared).toBeGreaterThanOrEqual(2);
    expect(h.actorSystem.hasHostilesNear(playerPos, 120)).toBe(false);
    expect(h.actorSystem.getGridHeat().value).toBe(0);
    expect(h.actorSystem.getGridHeat().tier).toBe(0);

    h.dispose();
  });

  it('persists and sanitizes difficulty & allegianceFaction cleanly across SettingsStore and SaveSlotStore with legacy defaults', () => {
    // 1. SettingsStore defaults & sanitization
    const settings = new SettingsStore();
    expect(settings.get().difficulty).toBe('standard');
    expect(settings.get().allegianceFaction).toBe('weavers');

    settings.update({ difficulty: 'overclock', allegianceFaction: 'archivists' });
    expect(settings.get().difficulty).toBe('overclock');
    expect(settings.get().allegianceFaction).toBe('archivists');

    settings.update({
      difficulty: 'invalid_tier' as never,
      allegianceFaction: 'unknown_faction' as never,
    });
    expect(settings.get().difficulty).toBe('standard');
    expect(settings.get().allegianceFaction).toBe('weavers');

    // 2. SaveSlotStore round-trip + summary pills metadata
    const storage = createMemoryStorage();
    const store = new SaveSlotStore({ storage, now: () => 1_750_000_000_000 });
    const saveRes = store.saveManual(
      'normal',
      'APEX ARCHITECT RUN',
      makeBaseSavePayload({ difficulty: 'apex', allegianceFaction: 'architects' }),
    );
    expect(saveRes.ok).toBe(true);
    expect(saveRes.slot?.difficulty).toBe('apex');
    expect(saveRes.slot?.allegianceFaction).toBe('architects');

    // Reload from backing storage to verify full serialization round-trip
    const reloaded = new SaveSlotStore({ storage, now: () => 1_750_000_005_000 });
    const loaded = reloaded.loadSlot(saveRes.slot!.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.difficulty).toBe('apex');
    expect(loaded!.allegianceFaction).toBe('architects');

    // 3. Legacy save missing difficulty & allegianceFaction defaults cleanly to standard & weavers
    const legacyPayload = makeBaseSavePayload();
    delete legacyPayload.difficulty;
    delete legacyPayload.allegianceFaction;
    const legacyRes = reloaded.saveManual('normal', 'LEGACY V029', legacyPayload);
    expect(legacyRes.ok).toBe(true);
    expect(legacyRes.slot?.difficulty).toBe('standard');
    expect(legacyRes.slot?.allegianceFaction).toBe('weavers');
    const loadedLegacy = reloaded.loadSlot(legacyRes.slot!.id);
    expect(loadedLegacy!.difficulty).toBe('standard');
    expect(loadedLegacy!.allegianceFaction).toBe('weavers');
  });
});
