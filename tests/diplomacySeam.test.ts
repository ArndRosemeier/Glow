import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionDiplomacyController,
  FactionSystem,
  areFactionsAlliedUnderRule,
  areFactionsHostileUnderRule,
  getCoalitionAlly,
  getProtectedFactionsForRule,
  type CoalitionCombatRule,
} from '../src/factions/index.ts';
import type { DataStreamKind } from '../src/fx/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';

function createWorldHarness(options?: {
  seed?: number;
  diplomacy?: FactionDiplomacyController;
  maxHarvesters?: number;
  maxBuilders?: number;
  maxEnforcers?: number;
  onDataStreamEmit?: (kind: DataStreamKind, from: THREE.Vector3, to: THREE.Vector3) => void;
}) {
  const scene = new THREE.Scene();
  const mat = createVectorSurfaceMaterial();
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial: mat,
    deltaLog,
    seed: options?.seed ?? 42019,
    streamRadius: 0,
    moteCount: 0,
  });
  const diplomacy = options?.diplomacy ?? new FactionDiplomacyController();
  const factionSystem = new FactionSystem();
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial: mat });
  const destructionSystem = new DestructionSystem({
    scene,
    sectorManager,
    surfaceMaterial: mat,
    diplomacy,
  });
  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    diplomacy,
    surfaceMaterial: mat,
    maxHarvesters: options?.maxHarvesters ?? 0,
    maxBuilders: options?.maxBuilders ?? 0,
    maxEnforcers: options?.maxEnforcers ?? 0,
    onDataStreamEmit: options?.onDataStreamEmit,
  });

  const dispose = () => {
    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    mat.dispose();
  };

  return {
    scene,
    mat,
    sectorManager,
    diplomacy,
    factionSystem,
    quantaSystem,
    destructionSystem,
    actorSystem,
    dispose,
  };
}

describe('Single Canonical Diplomacy & Friendly-Fire Protection Seam', () => {
  it('enforces rule-accurate protection, alliance, hostility, zero-alloc snapshots, and neutral peacekeeper exemption', () => {
    const diplomacy = new FactionDiplomacyController();
    expect(diplomacy.getPlayerAllegiance()).toBeNull();
    expect(diplomacy.getCombatRule()).toBe('coalition_pvp');
    expect(diplomacy.hasAnyProtectedFaction()).toBe(false);
    expect(diplomacy.getProtectedFactionsSnapshot()).toEqual([]);

    const rules: readonly CoalitionCombatRule[] = ['coalition_pvp', 'coop_alliance', 'free_for_all'];
    for (const rule of rules) {
      for (const allegiance of ALL_FACTION_IDS) {
        diplomacy.setState(allegiance, rule);
        const ally = getCoalitionAlly(allegiance);
        const expectedProtected = getProtectedFactionsForRule(allegiance, rule);

        expect(diplomacy.getPlayerAllegiance()).toBe(allegiance);
        expect(diplomacy.getCombatRule()).toBe(rule);
        expect(diplomacy.getProtectedFactionsSnapshot()).toEqual(expectedProtected);
        // Zero-allocation snapshot reuse on consecutive reads
        expect(diplomacy.getProtectedFactionsSnapshot()).toBe(diplomacy.getProtectedFactionsSnapshot());

        // Player's own faction is always protected; neutral peacekeeper is NEVER protected
        expect(diplomacy.isPlayerProtectedFaction(allegiance)).toBe(true);
        expect(diplomacy.isPlayerProtectedFaction('peacekeeper')).toBe(false);
        expect(diplomacy.isPlayerProtectedFaction(null)).toBe(false);
        expect(diplomacy.isPlayerProtectedFaction(undefined)).toBe(false);
        expect(diplomacy.isFactionHostileToPlayer('peacekeeper')).toBe(false);

        if (rule === 'free_for_all') {
          expect(diplomacy.isPlayerProtectedFaction(ally)).toBe(false);
          expect(diplomacy.isFactionHostileToPlayer(ally)).toBe(true);
        } else {
          expect(diplomacy.isPlayerProtectedFaction(ally)).toBe(true);
          expect(diplomacy.isFactionHostileToPlayer(ally)).toBe(false);
        }

        for (const a of ALL_FACTION_IDS) {
          for (const b of ALL_FACTION_IDS) {
            expect(diplomacy.areFactionsAllied(a, b)).toBe(areFactionsAlliedUnderRule(a, b, rule));
            expect(diplomacy.areFactionsHostile(a, b)).toBe(areFactionsHostileUnderRule(a, b, rule));
            expect(diplomacy.areFactionsHostile(a, b)).toBe(!diplomacy.areFactionsAllied(a, b));
          }
        }
      }
    }

    // Even explicit test override must NEVER protect neutral peacekeepers
    diplomacy.setProtectedFactionsOverride(['weavers', 'peacekeeper' as never]);
    expect(diplomacy.isPlayerProtectedFaction('weavers')).toBe(true);
    expect(diplomacy.isPlayerProtectedFaction('peacekeeper')).toBe(false);
  });

  it('synchronizes friendly-fire protection atomically across DestructionSystem and ActorSystem from one controller without dual-syncing', () => {
    const h = createWorldHarness();
    // Warm up NW Weavers sector (-3, -3) and mount an Archivists structure inside it so both stay live simultaneously
    h.sectorManager.warmupAround(-480, -480, 0);
    const weaverSec = h.sectorManager.getSector(-3, -3)!;
    const weaverPart = Array.from(weaverSec.destructibleParts.values()).find(
      (p) =>
        p.spec.kind !== 'blueprint_vault' &&
        p.spec.kind !== 'relay_gate' &&
        h.sectorManager.getStructureOwnerFaction(p.spec.id) === 'weavers',
    )!;
    const gate = h.sectorManager.getRelayGatesInActiveSectors()[0]!;
    const archivistPart = h.sectorManager.spawnBuiltStructure(
      -3,
      -3,
      {
        id: 'sync_test_archivist_tower',
        parcelId: 'sync_test_archivist_parcel',
        kind: 'tower',
        factionId: 'archivists',
        blueprintId: FACTION_DEFINITIONS.archivists.blueprintId,
        position: [gate.position[0] + 24, gate.position[1], gate.position[2] + 24],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    )!;
    expect(archivistPart).not.toBeNull();
    expect(weaverPart).toBeDefined();

    h.factionSystem.setAllegiance('weavers');
    // Single canonical mutation — zero calls to destructionSystem.setProtectedFactions or actorSystem.setProtectedFactions!
    h.diplomacy.setState('weavers', 'coalition_pvp');

    const weaverUnit = h.actorSystem.spawnHostileArchetype('enforcer', new THREE.Vector3(-480, 12, -480), 'weavers');
    const archivistUnit = h.actorSystem.spawnHostileArchetype('enforcer', new THREE.Vector3(480, 12, 480), 'archivists');
    const peacekeeper = h.actorSystem.spawnActorAt('peacekeeper', 'archivists', new THREE.Vector3(0, 10, 0), 10);

    // 1. Under coalition_pvp: BOTH Weavers (home) and Archivists (coalition ally) are protected across BOTH systems
    expect(h.destructionSystem.isFactionProtected('weavers')).toBe(true);
    expect(h.destructionSystem.isFactionProtected('archivists')).toBe(true);
    expect(h.actorSystem.isFactionProtected('weavers')).toBe(true);
    expect(h.actorSystem.isFactionProtected('archivists')).toBe(true);

    const archStructBlocked = h.destructionSystem.applyHit(
      archivistPart.spec.id,
      archivistPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      20,
      { source: 'player' },
    );
    expect(archStructBlocked.friendlyFireBlocked).toBe(true);
    expect(archStructBlocked.handled).toBe(false);

    const archActorBlocked = h.actorSystem.damageActor(archivistUnit.id, 15, { source: 'player' });
    expect(archActorBlocked.friendlyFireBlocked).toBe(true);
    expect(archActorBlocked.handled).toBe(false);
    expect(h.actorSystem.getTargetableActors().some((t) => t.id === archivistUnit.id)).toBe(false);

    // Neutral peacekeeper is NEVER friendly-fire blocked even when its fallback factionId is protected
    const pkHitCoalition = h.actorSystem.damageActor(peacekeeper.id, 10, { source: 'player' });
    expect(pkHitCoalition.handled).toBe(true);
    expect(pkHitCoalition.friendlyFireBlocked).toBe(false);

    // 2. Flip combatRule to free_for_all on the ONE controller -> BOTH systems immediately drop Archivists protection
    h.diplomacy.setCombatRule('free_for_all');
    expect(h.destructionSystem.isFactionProtected('weavers')).toBe(true);
    expect(h.destructionSystem.isFactionProtected('archivists')).toBe(false);
    expect(h.actorSystem.isFactionProtected('weavers')).toBe(true);
    expect(h.actorSystem.isFactionProtected('archivists')).toBe(false);

    // Archivists structure and actor now take player damage, while Weavers own remain protected!
    const archStructHitFfa = h.destructionSystem.applyHit(
      archivistPart.spec.id,
      archivistPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      10,
      { source: 'player' },
    );
    expect(archStructHitFfa.handled).toBe(true);
    expect(archStructHitFfa.friendlyFireBlocked).toBeUndefined();

    const archActorHitFfa = h.actorSystem.damageActor(archivistUnit.id, 10, { source: 'player' });
    expect(archActorHitFfa.handled).toBe(true);
    expect(archActorHitFfa.friendlyFireBlocked).toBeUndefined();
    expect(h.actorSystem.getTargetableActors().some((t) => t.id === archivistUnit.id)).toBe(true);
    expect(h.actorSystem.getMapActors().find((a) => a.id === archivistUnit.id)?.hostile).toBe(true);

    const weaverStructBlockedFfa = h.destructionSystem.applyHit(
      weaverPart.spec.id,
      weaverPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      10,
      { source: 'player' },
    );
    expect(weaverStructBlockedFfa.friendlyFireBlocked).toBe(true);

    const weaverActorBlockedFfa = h.actorSystem.damageActor(weaverUnit.id, 10, { source: 'player' });
    expect(weaverActorBlockedFfa.friendlyFireBlocked).toBe(true);

    // 3. Switch to coop_alliance under Architects -> Architects + Reclaimers protected, Weavers unlocked
    h.diplomacy.setState('architects', 'coop_alliance');
    expect(h.destructionSystem.isFactionProtected('architects')).toBe(true);
    expect(h.destructionSystem.isFactionProtected('reclaimers')).toBe(true);
    expect(h.destructionSystem.isFactionProtected('weavers')).toBe(false);
    expect(h.actorSystem.isFactionProtected('architects')).toBe(true);
    expect(h.actorSystem.isFactionProtected('reclaimers')).toBe(true);
    expect(h.actorSystem.isFactionProtected('weavers')).toBe(false);

    const weaverUnlocked = h.actorSystem.damageActor(weaverUnit.id, 10, { source: 'player' });
    expect(weaverUnlocked.handled).toBe(true);

    h.dispose();
  });

  it('switches NPC Harvester targeting and Builder blueprint handshakes between coalition_pvp and free_for_all', () => {
    const emitted: Array<{ kind: DataStreamKind; from: THREE.Vector3; to: THREE.Vector3 }> = [];
    const h = createWorldHarness({
      onDataStreamEmit: (kind, from, to) => {
        emitted.push({ kind, from: from.clone(), to: to.clone() });
      },
    });
    // Sector (-3, -3) is Weavers territory
    h.sectorManager.warmupAround(-480, -480, 0);
    const gate = h.sectorManager.getRelayGatesInActiveSectors()[0]!;
    expect(gate.factionId).toBe('weavers');

    h.diplomacy.setState('weavers', 'coalition_pvp');

    // Mount an Archivists (Harmonic Pact coalition ally) building beside the Weavers Relay Gate
    const allyPos = new THREE.Vector3(gate.position[0] + 18, gate.position[1], gate.position[2] + 18);
    const allyPart = h.sectorManager.spawnBuiltStructure(
      -3,
      -3,
      {
        id: 'diplomacy_archivist_spire',
        parcelId: 'diplomacy_archivist_parcel',
        kind: 'tower',
        factionId: 'archivists',
        blueprintId: FACTION_DEFINITIONS.archivists.blueprintId,
        position: [allyPos.x, allyPos.y, allyPos.z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    )!;
    expect(allyPart).not.toBeNull();
    const allyStartHp = h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp);

    // Spawn a Weavers Harvester right beside the Archivists building
    const playerPos = new THREE.Vector3(gate.position[0], gate.position[1] + 4, gate.position[2] + 10);
    const harvester = h.actorSystem.spawnActorAt(
      'harvester',
      'weavers',
      new THREE.Vector3(allyPos.x + 12, allyPos.y + 18, allyPos.z),
      0,
    );

    // 1. Under coalition_pvp: Weavers Harvester must NOT target or damage Archivists building
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, false);
    }
    expect(h.actorSystem.getActorSnapshot(harvester.id)!.state).toBe('patrol');
    expect(h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp)).toBe(allyStartHp);

    // 2. Under free_for_all: Weavers Harvester IMMEDIATELY targets and cuts the Archivists building!
    h.diplomacy.setCombatRule('free_for_all');
    for (
      let i = 0;
      i < 220 &&
      h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp) === allyStartHp &&
      !allyPart.destroyed;
      i++
    ) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, false);
    }
    const hpAfterFfa = h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp);
    expect(hpAfterFfa < allyStartHp || allyPart.destroyed).toBe(true);

    // If still standing, switching back to coalition_pvp causes the Harvester to drop the ally target immediately
    if (!allyPart.destroyed) {
      h.diplomacy.setCombatRule('coalition_pvp');
      const hpAtSwitch = h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp);
      for (let i = 0; i < 40; i++) {
        t += 0.05;
        h.actorSystem.update(0.05, t, playerPos, false);
      }
      expect(h.destructionSystem.getRemainingHp(allyPart.spec.id, allyPart.spec.maxHp)).toBe(hpAtSwitch);
      expect(h.actorSystem.getActorSnapshot(harvester.id)!.state).toBe('patrol');
    }

    // 3. Builder peer-to-peer blueprint handshake: allowed under coalition_pvp, suppressed under free_for_all
    const basePos = new THREE.Vector3(gate.position[0] - 28, gate.position[1], gate.position[2] - 28);
    const weaverBuilder = h.actorSystem.spawnBuilderForParcel(
      -3,
      -3,
      {
        id: 'bp_diplomacy_weaver',
        biomeId: 'origamiReach',
        state: 'cleared',
        center: [basePos.x, basePos.y, basePos.z],
        halfExtents: [6, 8, 6],
      },
      'weavers',
    );
    const archBuilder = h.actorSystem.spawnBuilderForParcel(
      -3,
      -3,
      {
        id: 'bp_diplomacy_archivist',
        biomeId: 'origamiReach',
        state: 'cleared',
        center: [basePos.x + 18, basePos.y, basePos.z],
        halfExtents: [6, 8, 6],
      },
      'archivists',
    );

    h.diplomacy.setCombatRule('coalition_pvp');
    emitted.length = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, basePos, false);
    }
    const wPosCoalition = h.actorSystem.getActorSnapshot(weaverBuilder.id)!.position;
    const aPosCoalition = h.actorSystem.getActorSnapshot(archBuilder.id)!.position;
    const coalitionPeerStreams = emitted.filter(
      (e) =>
        e.kind === 'builder_blueprint' &&
        e.from.distanceTo(wPosCoalition) < 4 &&
        e.to.distanceTo(aPosCoalition) < 4,
    );
    expect(coalitionPeerStreams.length).toBeGreaterThanOrEqual(1);

    // Flip to free_for_all -> Weavers & Archivists Builders must NOT emit peer-to-peer handshakes
    h.diplomacy.setCombatRule('free_for_all');
    emitted.length = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, basePos, false);
    }
    const wPosFfa = h.actorSystem.getActorSnapshot(weaverBuilder.id)?.position;
    const aPosFfa = h.actorSystem.getActorSnapshot(archBuilder.id)?.position;
    if (wPosFfa && aPosFfa) {
      const ffaPeerStreams = emitted.filter(
        (e) =>
          e.kind === 'builder_blueprint' &&
          e.from.distanceTo(wPosFfa) < 4 &&
          e.to.distanceTo(aPosFfa) < 4,
      );
      expect(ffaPeerStreams.length).toBe(0);
    }

    h.dispose();
  });

  it('routes inter-faction skirmish targeting/bolts and Relay Gate hostile dispatches through combatRule', () => {
    const h = createWorldHarness({ maxEnforcers: 2 });
    // Warm up SE Archivists sector (3, 3)
    h.sectorManager.warmupAround(480, 480, 0);
    const archGate = h.sectorManager.getRelayGatesInActiveSectors()[0]!;
    expect(archGate.factionId).toBe('archivists');

    h.factionSystem.setAllegiance('weavers');
    h.diplomacy.setState('weavers', 'coalition_pvp');

    // Place Weavers & Archivists Enforcers facing each other in open air above terrain
    const baseY = h.sectorManager.sampleSurface(480, 480).height + 28;
    const farPlayer = new THREE.Vector3(480, baseY + 60, 480 + 260);
    const weaverEnforcer = h.actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(480 - 18, baseY, 480),
      'weavers',
    );
    const archEnforcer = h.actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(480 + 18, baseY, 480),
      'archivists',
    );
    const weaverHpStart = weaverEnforcer.hp ?? 100;
    const archHpStart = archEnforcer.hp ?? 100;

    // 1. Under coalition_pvp: coalition allies NEVER skirmish with each other
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, farPlayer, true);
    }
    expect(h.actorSystem.getActiveHostileBolts().length).toBe(0);
    expect(h.actorSystem.getActorSnapshot(weaverEnforcer.id)?.hp).toBe(weaverHpStart);
    expect(h.actorSystem.getActorSnapshot(archEnforcer.id)?.hp).toBe(archHpStart);

    // 2. Under free_for_all: former coalition allies immediately skirmish & deal skirmish damage!
    h.diplomacy.setCombatRule('free_for_all');
    let skirmishBoltObserved = false;
    let skirmishDamageDealt = false;
    for (let i = 0; i < 120; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, farPlayer, true);
      if (h.actorSystem.getActiveHostileBolts().some((b) => b.targetActorId !== null)) {
        skirmishBoltObserved = true;
      }
      const wSnap = h.actorSystem.getActorSnapshot(weaverEnforcer.id);
      const aSnap = h.actorSystem.getActorSnapshot(archEnforcer.id);
      if (
        !wSnap ||
        !aSnap ||
        (wSnap.hp ?? weaverHpStart) < weaverHpStart ||
        (aSnap.hp ?? archHpStart) < archHpStart
      ) {
        skirmishDamageDealt = true;
        break;
      }
    }
    expect(skirmishBoltObserved).toBe(true);
    expect(skirmishDamageDealt).toBe(true);

    // 3. Under free_for_all, an Archivists Relay Gate WILL dispatch hostiles against a Weavers player
    h.actorSystem.reset(true);
    const nearArchGatePlayer = new THREE.Vector3(
      archGate.position[0] + 24,
      archGate.position[1] + 4,
      archGate.position[2] + 24,
    );
    h.diplomacy.setState('weavers', 'coalition_pvp');
    for (let i = 0; i < 30; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, nearArchGatePlayer, true);
    }
    expect(h.actorSystem.getStats().totalHostiles).toBe(0);
    expect(h.actorSystem.getStats().activeDispatches).toBe(0);

    h.diplomacy.setCombatRule('free_for_all');
    let dispatchedUnderFfa = false;
    for (let i = 0; i < 45; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, nearArchGatePlayer, true);
      const st = h.actorSystem.getStats();
      if (st.activeDispatches > 0 || st.totalHostiles > 0) {
        dispatchedUnderFfa = true;
        break;
      }
    }
    expect(dispatchedUnderFfa).toBe(true);

    h.dispose();
  });
});
