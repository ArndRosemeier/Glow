import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ActorSystem,
  QuantaSystem,
  type ActorDestroyedEvent,
  type GrandPlanProgressEvent,
  type StructureBuiltEvent,
} from '../src/actors/index.ts';
import {
  DestructionSystem,
  SectorDeltaLog,
  type StructureCollapseEvent,
  type StructureDestroyEvent,
  type StructureHitEvent,
} from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FactionSignalSystem,
  FactionSystem,
  type SignalOffer,
} from '../src/factions/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { WorldMapStore } from '../src/ui/worldMapData.ts';
import { SectorManager } from '../src/world/index.ts';

function createAttributionHarness(opts?: {
  builderDurationSec?: number;
  onStructureBuilt?: (ev: StructureBuiltEvent) => void;
  onGrandPlanProgress?: (ev: GrandPlanProgressEvent) => void;
  onActorDestroyed?: (ev: ActorDestroyedEvent) => void;
  onStructureHit?: (ev: StructureHitEvent) => void;
  onStructureDestroy?: (ev: StructureDestroyEvent) => void;
  onStructureCollapse?: (ev: StructureCollapseEvent) => void;
}) {
  const scene = new THREE.Scene();
  const surfaceMaterial = createVectorSurfaceMaterial();
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial,
    deltaLog,
    seed: 51337,
    streamRadius: 1,
  });
  sectorManager.warmupAround(-320, -320, 1);

  const factionSystem = new FactionSystem();
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
  const destructionSystem = new DestructionSystem({
    scene,
    sectorManager,
    surfaceMaterial,
    onStructureHit: opts?.onStructureHit,
    onStructureDestroy: opts?.onStructureDestroy,
    onStructureCollapse: opts?.onStructureCollapse,
  });
  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    surfaceMaterial,
    builderDurationSec: opts?.builderDurationSec ?? 0.25,
    maxHarvesters: 0,
    maxBuilders: 0,
    maxEnforcers: 0,
    onStructureBuilt: opts?.onStructureBuilt,
    onGrandPlanProgress: opts?.onGrandPlanProgress,
    onActorDestroyed: opts?.onActorDestroyed,
  });

  const dispose = () => {
    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    sectorManager.dispose();
    surfaceMaterial.dispose();
  };

  return {
    scene,
    surfaceMaterial,
    deltaLog,
    sectorManager,
    factionSystem,
    quantaSystem,
    destructionSystem,
    actorSystem,
    dispose,
  };
}

describe('Strict player-only reward attribution (v0.029)', () => {
  it('emits source=skirmish and byPlayer=false on inter-faction skirmish kills with zero Quanta drops and zero standing change', () => {
    const destroyed: ActorDestroyedEvent[] = [];
    const h = createAttributionHarness({
      onActorDestroyed: (ev) => destroyed.push(ev),
    });

    const arcEnforcer = h.actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(-480, 66, -480),
      'architects',
    );
    const wvrHarvester = h.actorSystem.spawnActorAt(
      'harvester',
      'weavers',
      new THREE.Vector3(-444, 66, -480),
      15,
    );
    // Lower harvester HP via non-player skirmish damage so the rival enforcer's skirmish bolt finishes it cleanly
    const remainingToLeave = Math.max(1, (wvrHarvester.hp ?? 50) - 6);
    h.actorSystem.damageActor(wvrHarvester.id, remainingToLeave, { source: 'skirmish' });

    const farPlayer = new THREE.Vector3(-480, 2, -220);
    let t = 0;
    for (let i = 0; i < 120 && destroyed.length === 0; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, farPlayer, true);
    }

    expect(arcEnforcer.role).toBe('enforcer');
    expect(destroyed.length).toBeGreaterThanOrEqual(1);
    const skirmishKill = destroyed.find((e) => e.actorId === wvrHarvester.id)!;
    expect(skirmishKill).toBeDefined();
    expect(skirmishKill.source).toBe('skirmish');
    expect(skirmishKill.byPlayer).toBe(false);
    // Zero Quanta shards spawned and zero faction standing mutation
    expect(h.quantaSystem.activeCount).toBe(0);
    for (const fid of ALL_FACTION_IDS) {
      expect(h.factionSystem.getStanding(fid)).toBe(0);
    }

    h.dispose();
  });

  it('gates damageActor Quanta drops and standing changes strictly on source=player', () => {
    const destroyed: ActorDestroyedEvent[] = [];
    const h = createAttributionHarness({
      onActorDestroyed: (ev) => destroyed.push(ev),
    });

    const aiTarget = h.actorSystem.spawnActorAt('enforcer', 'reclaimers', new THREE.Vector3(-470, 12, -480));
    const aiRes = h.actorSystem.damageActor(aiTarget.id, 999, { source: 'ai' });
    expect(aiRes.destroyed).toBe(true);
    expect(destroyed[0]!.source).toBe('ai');
    expect(destroyed[0]!.byPlayer).toBe(false);
    expect(h.quantaSystem.activeCount).toBe(0);
    expect(h.factionSystem.getStanding('reclaimers')).toBe(0);
    expect(h.factionSystem.getStanding('architects')).toBe(0);

    const playerTarget = h.actorSystem.spawnActorAt('enforcer', 'reclaimers', new THREE.Vector3(-456, 12, -480));
    const playerRes = h.actorSystem.damageActor(playerTarget.id, 999, { source: 'player' });
    expect(playerRes.destroyed).toBe(true);
    expect(destroyed[1]!.source).toBe('player');
    expect(destroyed[1]!.byPlayer).toBe(true);
    expect(h.quantaSystem.activeCount).toBeGreaterThan(0);
    expect(h.factionSystem.getStanding('reclaimers')).toBeLessThan(0);

    h.dispose();
  });

  it('propagates explicit source=ai and source=remote through DestructionSystem hit, destroy, and collapse events', () => {
    const hits: StructureHitEvent[] = [];
    const destroys: StructureDestroyEvent[] = [];
    const collapses: StructureCollapseEvent[] = [];
    const h = createAttributionHarness({
      onStructureHit: (ev) => hits.push(ev),
      onStructureDestroy: (ev) => destroys.push(ev),
      onStructureCollapse: (ev) => collapses.push(ev),
    });

    const sectorW = h.sectorManager.getSector(-2, -2)!;
    const parts = Array.from(sectorW.destructibleParts.values()).filter(
      (p) => p.spec.kind !== 'relay_gate' && p.spec.kind !== 'blueprint_vault' && p.spec.maxHp >= 20,
    );
    expect(parts.length).toBeGreaterThanOrEqual(2);

    const partAi = parts[0]!;
    const partialAi = h.destructionSystem.applyHit(
      partAi.spec.id,
      partAi.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      5,
      { source: 'ai' },
    );
    expect(partialAi.handled).toBe(true);
    expect(partialAi.destroyed).toBe(false);
    expect(hits.at(-1)?.source).toBe('ai');

    const lethalAi = h.destructionSystem.applyHit(
      partAi.spec.id,
      partAi.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'ai' },
    );
    expect(lethalAi.destroyed).toBe(true);
    expect(destroys.at(-1)?.source).toBe('ai');

    const partRemote = parts[1]!;
    const lethalRemote = h.destructionSystem.applyHit(
      partRemote.spec.id,
      partRemote.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'remote' },
    );
    expect(lethalRemote.destroyed).toBe(true);
    expect(destroys.at(-1)?.source).toBe('remote');
    for (const c of collapses) {
      expect(c.source === 'ai' || c.source === 'remote').toBe(true);
    }

    h.dispose();
  });

  it('grants zero player standing when autonomous background Builders finish structures without overcharge, and grants standing only when overcharged by the player', () => {
    const builtEvents: StructureBuiltEvent[] = [];
    const stanceEvents: string[] = [];
    const h = createAttributionHarness({
      builderDurationSec: 0.2,
      onStructureBuilt: (ev) => builtEvents.push(ev),
    });

    const sectorW = h.sectorManager.getSector(-2, -2)!;
    const parcelParts = Array.from(sectorW.destructibleParts.values()).filter(
      (d) => typeof d.spec.parcelId === 'string' && d.spec.parcelId.length > 0,
    );
    expect(parcelParts.length).toBeGreaterThanOrEqual(2);

    // Clear two parcels via AI source so player standing starts at exact 0
    for (const part of parcelParts.slice(0, 2)) {
      h.destructionSystem.applyHit(
        part.spec.id,
        part.mesh.position.clone(),
        new THREE.Vector3(0, 0, -1),
        999,
        { source: 'ai' },
      );
    }

    const clearedParcels = h.sectorManager.getClearedParcelsInActiveSectors(false);
    expect(clearedParcels.length).toBeGreaterThanOrEqual(2);

    // 1. Autonomous background Builder finishes without player overcharge
    const p1 = clearedParcels[0]!;
    h.actorSystem.spawnBuilderForParcel(p1.sector.sx, p1.sector.sz, p1.parcel, 'weavers');
    const nearP1 = new THREE.Vector3(p1.parcel.center[0] + 30, 10, p1.parcel.center[2] + 30);
    for (let i = 0; i < 40 && builtEvents.length === 0; i++) {
      h.actorSystem.update(0.05, i * 0.05, nearP1, false);
    }

    expect(builtEvents.length).toBe(1);
    expect(builtEvents[0]!.assistedByPlayer).toBe(false);
    expect(h.factionSystem.getParcelsTransformedCount()).toBe(1);
    for (const fid of ALL_FACTION_IDS) {
      expect(h.factionSystem.getStanding(fid)).toBe(0);
    }
    expect(stanceEvents.length).toBe(0);

    // 2. Player-overcharged Builder finishes -> assistedByPlayer=true and grants standing!
    const p2 = clearedParcels[1]!;
    const assistedBuilder = h.actorSystem.spawnBuilderForParcel(
      p2.sector.sx,
      p2.sector.sz,
      p2.parcel,
      'weavers',
    );
    expect(h.actorSystem.overchargeBuilder(assistedBuilder.id, 8.0, 3.0)).toBe(true);
    const nearP2 = new THREE.Vector3(p2.parcel.center[0] + 30, 10, p2.parcel.center[2] + 30);
    for (let i = 0; i < 40 && builtEvents.length < 2; i++) {
      h.actorSystem.update(0.05, 5 + i * 0.05, nearP2, false);
    }

    expect(builtEvents.length).toBe(2);
    expect(builtEvents[1]!.assistedByPlayer).toBe(true);
    expect(h.factionSystem.getStanding('weavers')).toBeGreaterThan(0);

    h.dispose();
  });

  it('prevents FactionSignalSystem from awarding free completion on non-player structure, gate, or Grand Plan events', () => {
    const signals = new FactionSignalSystem();
    const mapStore = new WorldMapStore();
    const playerPos = new THREE.Vector3(0, 2, 0);

    const gpOffer: SignalOffer = {
      id: 'sig_gp_attr',
      kind: 'accelerate_grand_plan',
      factionId: 'architects',
      title: 'ACCELERATE ARC GRAND PLAN',
      objectiveText: 'Overcharge Builder',
      rewardSummary: '+22 STANDING',
      standingReward: 22,
      targetId: 'mega_0_0',
      targetPosition: [10, 8, 10],
    };
    signals.acceptSignal(gpOffer, 0);
    // Autonomous background stage advance (assistedByPlayer=false) must NOT complete the player's signal
    expect(signals.notifyGrandPlanStageAdvanced('mega_0_0', playerPos, mapStore, false)).toBeNull();
    expect(signals.activeSignal).not.toBeNull();
    expect(signals.completedCount).toBe(0);

    // Player-assisted stage advance DOES complete the signal
    const gpDone = signals.notifyGrandPlanStageAdvanced('mega_0_0', playerPos, mapStore, true);
    expect(gpDone?.outcome).toBe('completed');
    expect(gpDone?.standingGain).toBe(22);

    const clearOffer: SignalOffer = {
      id: 'sig_clear_attr',
      kind: 'clear_parcel',
      factionId: 'weavers',
      title: 'CLEAR REC PARCEL',
      objectiveText: 'Shatter spire',
      rewardSummary: '+20 STANDING',
      standingReward: 20,
      targetId: 'spire_non_player_1',
      targetPosition: [20, 4, 20],
    };
    signals.acceptSignal(clearOffer, 10);
    const aiCleared = signals.notifyStructureDestroyed('spire_non_player_1', mapStore, false);
    expect(aiCleared?.outcome).toBe('expired');
    expect(aiCleared?.standingGain).toBe(0);
    expect(signals.completedCount).toBe(1);

    const gateOffer: SignalOffer = {
      id: 'sig_gate_attr',
      kind: 'silence_rival_gate',
      factionId: 'architects',
      title: 'SILENCE REC GATE',
      objectiveText: 'Demolish rival gate',
      rewardSummary: '+28 STANDING',
      standingReward: 28,
      targetId: 'gate_non_player_1',
      targetPosition: [30, 6, 30],
    };
    signals.acceptSignal(gateOffer, 20);
    const aiGate = signals.notifyGateDestroyed('gate_non_player_1', mapStore, false);
    expect(aiGate?.outcome).toBe('expired');
    expect(aiGate?.standingGain).toBe(0);
    expect(signals.completedCount).toBe(1);
  });
});
