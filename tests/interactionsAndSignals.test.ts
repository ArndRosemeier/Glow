import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { AudioEngine } from '../src/audio/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALLIED_THRESHOLD,
  BUILDER_OVERCHARGE_ENERGY_COST,
  BUILDER_OVERCHARGE_STANDING,
  COURIER_TIME_LIMIT_SEC,
  FACTION_FORM_GIFTS,
  FactionSignalSystem,
  FactionSystem,
  GATE_FIRST_SYNC_STANDING,
  GATE_RECHARGE_COOLDOWN_SEC,
  GATE_RECHARGE_ENERGY,
  GATE_RECHARGE_INTEGRITY,
  SyncInteractionState,
  executeSyncInteraction,
  findNearestSyncCandidate,
  type SignalOffer,
} from '../src/factions/index.ts';
import { DataStreamSystem, SyncRingFx } from '../src/fx/index.ts';
import { CycleController, EnergyPool, FormUnlockStore } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { OnboardingGuideOverlay, OnboardingStore, WorldMapStore } from '../src/ui/index.ts';
import { SectorManager } from '../src/world/index.ts';

function createWorldHarness() {
  const scene = new THREE.Scene();
  const surfaceMaterial = createVectorSurfaceMaterial();
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial,
    deltaLog,
    seed: 42019,
    streamRadius: 2,
  });
  sectorManager.warmupAround(0, 0, 2);

  const formUnlockStore = new FormUnlockStore();
  formUnlockStore.resetRogueRun();

  const factionSystem = new FactionSystem({
    onStanceChange: (ev) => {
      if (ev.stance === 'allied') {
        const gift = FACTION_FORM_GIFTS[ev.factionId];
        formUnlockStore.unlock(gift, 'rogue', 'faction_gift', `faction_gift_${ev.factionId}`);
      }
    },
  });

  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
  const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
  const dataStreamSystem = new DataStreamSystem({ scene, seed: 42019 });
  const syncRingFx = new SyncRingFx();
  scene.add(syncRingFx.group);

  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    surfaceMaterial,
    dataStreamSystem,
    builderDurationSec: 6.0,
    maxHarvesters: 0,
    maxBuilders: 0,
    maxEnforcers: 0,
  });

  const energyPool = new EnergyPool();
  const controller = new CycleController({
    energyPool,
    mode: 'rogue',
    spawnPosition: new THREE.Vector3(0, 0, 0),
  });
  const signalSystem = new FactionSignalSystem();
  const worldMapStore = new WorldMapStore();
  worldMapStore.syncFromSectorManager(sectorManager);
  const onboarding = new OnboardingGuideOverlay(null, new OnboardingStore(null));
  const syncState = new SyncInteractionState();
  const audio = new AudioEngine();

  return {
    scene,
    sectorManager,
    factionSystem,
    formUnlockStore,
    quantaSystem,
    destructionSystem,
    dataStreamSystem,
    syncRingFx,
    actorSystem,
    energyPool,
    controller,
    signalSystem,
    worldMapStore,
    onboarding,
    syncState,
    audio,
  };
}

describe('v0.009 — [E] Direct Actor & Relay Gate Sync Interactions', () => {
  it('overcharges a Builder (14 E -> 3x build speed, +12 Standing) and peacefully unlocks Allied Form Gift without combat', () => {
    const h = createWorldHarness();
    const playerPos = new THREE.Vector3(0, 0, 0);

    // Spawn a working Weaver Builder right in front of the player
    const builder = h.actorSystem.spawnBuilderForParcel(
      0,
      0,
      {
        id: 'test_overcharge_parcel',
        biomeId: 'origamiReach',
        state: 'cleared',
        center: [10, 0, 0],
        halfExtents: [6, 8, 6],
      },
      'weavers',
    );

    const cand = findNearestSyncCandidate(
      playerPos,
      h.actorSystem,
      h.sectorManager,
      h.factionSystem,
      h.signalSystem.activeSignal,
    );
    expect(cand).not.toBeNull();
    expect(cand!.kind).toBe('builder_overcharge');
    expect(cand!.energyCost).toBe(BUILDER_OVERCHARGE_ENERGY_COST);
    expect(cand!.promptText).toContain('[E] OVERCHARGE');

    // Measure baseline progress delta over 0.2s BEFORE overcharge
    h.actorSystem.update(0.05, 0.05, playerPos, false);
    const baselineStep = h.actorSystem.getActorSnapshot(builder.id)!.buildProgress;
    expect(baselineStep).toBeGreaterThan(0);

    // Execute [E] Overcharge -> spends 14 E, applies 3x multiplier, +12 Standing
    const energyBefore = h.energyPool.energy;
    const res = executeSyncInteraction(cand!, {
      nowSec: 1.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      signalSystem: h.signalSystem,
      worldMapStore: h.worldMapStore,
      dataStreamSystem: h.dataStreamSystem,
      syncRingFx: h.syncRingFx,
      audio: h.audio,
      onboarding: h.onboarding,
      state: h.syncState,
    });
    expect(res.ok).toBe(true);
    expect(h.energyPool.energy).toBeCloseTo(energyBefore - BUILDER_OVERCHARGE_ENERGY_COST, 3);
    expect(h.factionSystem.getStanding('weavers')).toBe(BUILDER_OVERCHARGE_STANDING);
    expect(h.onboarding.onboardingStore.isCompleted('actor_sync')).toBe(true);
    expect(h.syncRingFx.activeCount).toBeGreaterThan(0);

    const snap = h.actorSystem.getActorSnapshot(builder.id)!;
    expect(snap.overchargeMultiplier).toBe(3.0);
    expect(snap.overchargeRemaining).toBeCloseTo(8.0, 2);

    // Verify 3x build speed multiplier accelerates progress 3x faster per tick
    const progBeforeBoostTick = snap.buildProgress;
    h.actorSystem.update(0.05, 0.1, playerPos, false);
    const boostedDelta = h.actorSystem.getActorSnapshot(builder.id)!.buildProgress - progBeforeBoostTick;
    expect(boostedDelta).toBeCloseTo(baselineStep * 3.0, 4);

    // Insufficient energy rejects cleanly without mutating standing
    h.energyPool.trySpend(h.energyPool.energy - 5, 0);
    const lowRes = executeSyncInteraction(cand!, {
      nowSec: 2.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      state: h.syncState,
    });
    expect(lowRes.ok).toBe(false);
    expect(lowRes.reason).toBe('insufficient_energy');
    expect(h.factionSystem.getStanding('weavers')).toBe(BUILDER_OVERCHARGE_STANDING);

    // Repeating peaceful Builder Overcharges reaches Allied (+35) and unlocks Weaver Form Gift (Hover-Prism) with 0 shots fired!
    expect(h.formUnlockStore.isUnlocked('hover_prism', 'rogue')).toBe(false);
    h.energyPool.reset();
    for (let i = 0; i < 2; i++) {
      executeSyncInteraction(cand!, {
        nowSec: 3.0 + i,
        playerPos,
        actorSystem: h.actorSystem,
        sectorManager: h.sectorManager,
        factionSystem: h.factionSystem,
        energyPool: h.energyPool,
        controller: h.controller,
        state: h.syncState,
      });
    }
    expect(h.factionSystem.getStanding('weavers')).toBeGreaterThanOrEqual(ALLIED_THRESHOLD);
    expect(h.factionSystem.getStance('weavers')).toBe('allied');
    expect(h.formUnlockStore.isUnlocked('hover_prism', 'rogue')).toBe(true);
  });

  it('performs zero-Energy Handshake Ping revealing nearest Shrine/Vault/Grand Plan POI on WorldMapStore with 3s cooldown', () => {
    const h = createWorldHarness();
    const playerPos = new THREE.Vector3(0, 0, 0);

    // Spawn a friendly Reclaimer Harvester within 18m (no Builders or Gates closer)
    const harvester = h.actorSystem.spawnActorAt(
      'harvester',
      'reclaimers',
      new THREE.Vector3(12, 8, 0),
      10,
    );

    const cand = findNearestSyncCandidate(
      playerPos,
      h.actorSystem,
      h.sectorManager,
      h.factionSystem,
      null,
    );
    expect(cand).not.toBeNull();
    expect(cand!.kind).toBe('actor_handshake');
    expect(cand!.targetId).toBe(harvester.id);
    expect(cand!.energyCost).toBe(0);

    h.energyPool.trySpend(80, 0);
    const energyBefore = h.energyPool.energy;
    const streamsBefore = h.dataStreamSystem.getStats().totalStreamsEmitted;

    const res = executeSyncInteraction(cand!, {
      nowSec: 10.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      worldMapStore: h.worldMapStore,
      dataStreamSystem: h.dataStreamSystem,
      syncRingFx: h.syncRingFx,
      audio: h.audio,
      onboarding: h.onboarding,
      state: h.syncState,
    });

    expect(res.ok).toBe(true);
    expect(h.energyPool.energy).toBe(energyBefore); // 0 energy cost
    expect(res.revealedPoi).toBeTruthy();
    expect(['relic_shrine', 'blueprint_vault', 'grand_plan']).toContain(res.revealedPoi!.kind);
    expect(h.worldMapStore.getPingHighlight(10.5)).not.toBeNull();
    expect(h.dataStreamSystem.getStats().totalStreamsEmitted).toBeGreaterThan(streamsBefore);

    // Immediate re-ping respects 3.0s per-actor cooldown
    const cdRes = executeSyncInteraction(cand!, {
      nowSec: 11.2,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      state: h.syncState,
    });
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toBe('on_cooldown');
  });

  it('syncs a live Relay Gate restoring Energy & Integrity, enforcing 12s recharge cooldown, and accepting a live Faction Signal', () => {
    const h = createWorldHarness();
    const gates = h.sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
    expect(gates.length).toBeGreaterThanOrEqual(2);
    const gate = gates[0]!;
    const playerPos = new THREE.Vector3(gate.position[0] + 6, gate.position[1], gate.position[2]);

    const cand = findNearestSyncCandidate(
      playerPos,
      h.actorSystem,
      h.sectorManager,
      h.factionSystem,
      null,
    );
    expect(cand).not.toBeNull();
    expect(cand!.kind).toBe('relay_gate_sync');
    expect(cand!.targetId).toBe(gate.gateId);

    // Drain energy & damage integrity before syncing
    h.energyPool.trySpend(75, 0);
    h.controller.applyDamage(50);
    expect(h.energyPool.energy).toBe(25);
    expect(h.controller.integrity).toBe(50);

    const res1 = executeSyncInteraction(cand!, {
      nowSec: 5.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      signalSystem: h.signalSystem,
      worldMapStore: h.worldMapStore,
      dataStreamSystem: h.dataStreamSystem,
      syncRingFx: h.syncRingFx,
      audio: h.audio,
      onboarding: h.onboarding,
      state: h.syncState,
    });

    expect(res1.ok).toBe(true);
    expect(h.energyPool.energy).toBe(25 + GATE_RECHARGE_ENERGY);
    expect(h.controller.integrity).toBe(50 + GATE_RECHARGE_INTEGRITY);
    expect(res1.standingDelta).toBe(GATE_FIRST_SYNC_STANDING);
    expect(res1.acceptedSignal).not.toBeNull();
    expect(h.signalSystem.activeSignal).not.toBeNull();
    expect(h.worldMapStore.getActiveSignalWaypoint()?.kind).toBe('active_signal');

    // Syncing again within 12s while signal is already active hits cooldown
    const res2 = executeSyncInteraction(cand!, {
      nowSec: 10.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      signalSystem: h.signalSystem,
      worldMapStore: h.worldMapStore,
      state: h.syncState,
    });
    expect(res2.ok).toBe(false);
    expect(res2.reason).toBe('on_cooldown');

    // After 12s cooldown expires, recharge works again (without duplicating first-sync standing)
    h.controller.applyDamage(20);
    const res3 = executeSyncInteraction(cand!, {
      nowSec: 5.0 + GATE_RECHARGE_COOLDOWN_SEC + 0.5,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      signalSystem: h.signalSystem,
      worldMapStore: h.worldMapStore,
      state: h.syncState,
    });
    expect(res3.ok).toBe(true);
    expect(res3.standingDelta).toBe(0);
    expect(h.controller.integrity).toBe(h.controller.maxIntegrity);
  });
});

describe('v0.009 — Diegetic Faction Signals (All 4 Types) & Audio Sync Pulses', () => {
  it('completes all 4 Signal types cleanly, enforces Data Courier timer decay, and syncs WorldMapStore waypoints', () => {
    const h = createWorldHarness();
    const gates = h.sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
    expect(gates.length).toBeGreaterThanOrEqual(2);
    const destGate = gates[1]!;

    // 1. DATA COURIER — proximity arrival completes cleanly & clears waypoint
    const courierOffer: SignalOffer = {
      id: 'sig_test_courier',
      kind: 'data_courier',
      factionId: 'architects',
      title: 'DATA COURIER · WVR GATE',
      objectiveText: 'Deliver data packet',
      rewardSummary: '+25 STANDING · FULL ENERGY SURGE',
      standingReward: 25,
      targetId: destGate.gateId,
      targetPosition: [destGate.position[0], destGate.position[1] + 4, destGate.position[2]],
      originGateId: gates[0]!.gateId,
      destinationGateId: destGate.gateId,
      timeLimitSec: COURIER_TIME_LIMIT_SEC,
    };
    h.signalSystem.acceptSignal(courierOffer, 0);
    h.signalSystem.syncToWorldMap(h.worldMapStore);
    expect(h.worldMapStore.getActiveSignalWaypoint()?.kind).toBe('active_signal');

    // Still far away -> countdown ticks down
    const farEv = h.signalSystem.update(5.0, {
      playerPos: new THREE.Vector3(destGate.position[0] + 150, 0, destGate.position[2]),
      sectorManager: h.sectorManager,
      actorSystem: h.actorSystem,
      factionSystem: h.factionSystem,
      worldMapStore: h.worldMapStore,
    });
    expect(farEv).toBeNull();
    expect(h.signalSystem.activeSignal!.remainingSec).toBeLessThan(COURIER_TIME_LIMIT_SEC);

    // Entering <= 26m completes automatically!
    const arriveEv = h.signalSystem.update(0.05, {
      playerPos: new THREE.Vector3(destGate.position[0] + 10, 0, destGate.position[2]),
      sectorManager: h.sectorManager,
      actorSystem: h.actorSystem,
      factionSystem: h.factionSystem,
      worldMapStore: h.worldMapStore,
    });
    expect(arriveEv?.outcome).toBe('completed');
    expect(arriveEv?.standingGain).toBe(25);
    expect(arriveEv?.fullEnergySurge).toBe(true);
    expect(h.worldMapStore.getActiveSignalWaypoint()).toBeNull();

    // Verify Data Courier decay expiration at 0s
    h.signalSystem.acceptSignal({ ...courierOffer, timeLimitSec: 0.08 }, 10);
    const expireEv = h.signalSystem.update(0.1, {
      playerPos: new THREE.Vector3(destGate.position[0] + 220, 0, destGate.position[2]),
      sectorManager: h.sectorManager,
      actorSystem: h.actorSystem,
      factionSystem: h.factionSystem,
      worldMapStore: h.worldMapStore,
    });
    expect(expireEv?.outcome).toBe('expired');
    expect(h.signalSystem.activeSignal).toBeNull();

    // 2. ACCELERATE GRAND PLAN — completes on Builder Overcharge
    const gpOffer: SignalOffer = {
      id: 'sig_test_gp',
      kind: 'accelerate_grand_plan',
      factionId: 'weavers',
      title: 'ACCELERATE WVR GRAND PLAN',
      objectiveText: 'Overcharge Builder [E]',
      rewardSummary: '+22 STANDING · FULL SURGE',
      standingReward: 22,
      targetId: 'builder_test_1',
      targetPosition: [10, 15, 0],
    };
    h.signalSystem.acceptSignal(gpOffer, 20);
    const gpEv = h.signalSystem.notifyBuilderOvercharged('builder_test_1', null, h.worldMapStore);
    expect(gpEv?.outcome).toBe('completed');
    expect(gpEv?.standingGain).toBe(22);
    expect(gpEv?.fullEnergySurge).toBe(true);
    expect(gpEv?.fullIntegritySurge).toBe(true);

    // 3. CLEAR PARCEL — completes when target spire is destroyed
    const clearOffer: SignalOffer = {
      id: 'sig_test_clear',
      kind: 'clear_parcel',
      factionId: 'archivists',
      title: 'CLEAR WVR PARCEL',
      objectiveText: 'Shatter marked spire',
      rewardSummary: '+20 STANDING · QUANTA BURST',
      standingReward: 20,
      targetId: 'spire_node_99',
      targetPosition: [40, 6, 40],
    };
    h.signalSystem.acceptSignal(clearOffer, 30);
    const clearEv = h.signalSystem.notifyStructureDestroyed('spire_node_99', h.worldMapStore);
    expect(clearEv?.outcome).toBe('completed');
    expect(clearEv?.standingGain).toBe(20);
    expect(clearEv?.spawnQuantaBurst).toBe(true);

    // 4. SILENCE RIVAL GATE — completes when target gate is destroyed
    const silenceOffer: SignalOffer = {
      id: 'sig_test_silence',
      kind: 'silence_rival_gate',
      factionId: 'architects',
      title: 'SILENCE REC RELAY GATE',
      objectiveText: 'Destroy rival gate',
      rewardSummary: '+28 STANDING · SUPPRESSION',
      standingReward: 28,
      targetId: destGate.gateId,
      targetPosition: [destGate.position[0], destGate.position[1] + 8, destGate.position[2]],
    };
    h.signalSystem.acceptSignal(silenceOffer, 40);
    const silenceEv = h.signalSystem.notifyGateDestroyed(destGate.gateId, h.worldMapStore);
    expect(silenceEv?.outcome).toBe('completed');
    expect(silenceEv?.standingGain).toBe(28);
    expect(h.signalSystem.completedCount).toBe(4);
  });

  it('links a non-hostile AI Pilot as a 45s Escort Wingman via [E] Handshake with 0 Energy and 3s cooldown', () => {
    const h = createWorldHarness();
    const playerPos = new THREE.Vector3(0, 0, 0);

    const linkedCalls: Array<{ pilotId: number; durationSec: number }> = [];
    const cand = findNearestSyncCandidate(
      playerPos,
      h.actorSystem,
      h.sectorManager,
      h.factionSystem,
      null,
      [
        {
          pilotId: 10000,
          name: 'AI-VEX',
          factionId: 'weavers',
          x: 16,
          y: 2,
          z: 0,
        },
        {
          pilotId: 10001,
          name: 'AI-HOSTILE',
          factionId: 'reclaimers',
          x: 8,
          y: 2,
          z: 0,
          hostile: true,
        },
      ],
    );
    expect(cand).not.toBeNull();
    expect(cand!.kind).toBe('ai_pilot_handshake');
    expect(cand!.aiPilotId).toBe(10000);
    expect(cand!.energyCost).toBe(0);
    expect(cand!.promptText).toContain('AI-VEX');
    expect(cand!.promptText).toContain('45S ESCORT WINGMAN');

    const energyBefore = h.energyPool.energy;
    const streamsBefore = h.dataStreamSystem.getStats().totalStreamsEmitted;
    const res = executeSyncInteraction(cand!, {
      nowSec: 20.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      dataStreamSystem: h.dataStreamSystem,
      syncRingFx: h.syncRingFx,
      audio: h.audio,
      onboarding: h.onboarding,
      state: h.syncState,
      onAiWingmanHandshake: (pilotId, durationSec) => {
        linkedCalls.push({ pilotId, durationSec });
        return true;
      },
    });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('ai_pilot_handshake');
    expect(h.energyPool.energy).toBe(energyBefore);
    expect(linkedCalls).toEqual([{ pilotId: 10000, durationSec: 45 }]);
    expect(h.syncRingFx.activeCount).toBeGreaterThan(0);
    expect(h.dataStreamSystem.getStats().totalStreamsEmitted).toBeGreaterThan(streamsBefore);

    // Repeating within 3s enforces per-target cooldown cleanly
    const cdRes = executeSyncInteraction(cand!, {
      nowSec: 21.0,
      playerPos,
      actorSystem: h.actorSystem,
      sectorManager: h.sectorManager,
      factionSystem: h.factionSystem,
      energyPool: h.energyPool,
      controller: h.controller,
      state: h.syncState,
      onAiWingmanHandshake: (pilotId, durationSec) => {
        linkedCalls.push({ pilotId, durationSec });
        return true;
      },
    });
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toBe('on_cooldown');
    expect(linkedCalls).toHaveLength(1);
  });

  it('executes AudioEngine.playSyncPulse across all 4 pulse kinds safely in headless Node', () => {
    const audio = new AudioEngine();
    expect(() => {
      audio.playSyncPulse('overcharge');
      audio.playSyncPulse('handshake');
      audio.playSyncPulse('gate_sync');
      audio.playSyncPulse('signal_complete');
    }).not.toThrow();
    audio.dispose();
  });
});
