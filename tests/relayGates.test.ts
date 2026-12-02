import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ActorSystem,
  DISPATCH_TELEGRAPH_SEC,
  ENFORCER_DISENGAGE_RADIUS,
  ENFORCER_WAVE_BUDGET,
  GATE_SUPPRESSION_COOLDOWN_SEC,
  QuantaSystem,
  buildRelayGateGeometry,
  type GateDispatchEvent,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { ALL_FACTION_IDS, FactionSystem } from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  SectorManager,
  computeMeshWorldBounds,
  getHighwayClearance,
  sampleTerrainSurface,
} from '../src/world/index.ts';

describe('v0.002 — Faction Relay Gates & Finite Readable Spawns', () => {
  it('builds audited Relay Gate geometry for all 4 factions and anchors 1 grounded gate per sector', () => {
    for (const fid of ALL_FACTION_IDS) {
      const geom = buildRelayGateGeometry(fid);
      const report = auditGeometry(geom, { maxTriangles: 15000 });
      expect(report.ok, `${fid}: ${report.issues.join(', ')}`).toBe(true);
      expect(report.triangleCount).toBeGreaterThan(60);
      geom.dispose();
    }

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-480, -480, 1);

    const gates = manager.getRelayGatesInActiveSectors();
    expect(gates.length).toBeGreaterThanOrEqual(8);

    for (const gate of gates) {
      expect(gate.live).toBe(true);
      const surf = sampleTerrainSurface(gate.position[0], gate.position[2], 42019);
      expect(surf.isChasm).toBe(false);
      expect(getHighwayClearance(gate.position[0], gate.position[2], 42019)).toBeGreaterThanOrEqual(12);

      const found = manager.findDestructibleById(gate.gateId);
      expect(found).not.toBeNull();
      const actualBounds = computeMeshWorldBounds(found!.part.mesh);
      expect(Math.abs(actualBounds.min.x - found!.part.spec.bounds.min.x)).toBeLessThan(1e-3);
      expect(Math.abs(actualBounds.max.y - found!.part.spec.bounds.max.y)).toBeLessThan(1e-3);
    }

    manager.dispose();
    mat.dispose();
  });

  it('telegraphs for 2.5s, dispatches finite wave of 2 Enforcers from gate.spawnPoint, enters 50s cooldown, and disengages when player flees >175m', () => {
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
    manager.warmupAround(-480, -480, 0);

    const gates = manager.getRelayGatesInActiveSectors();
    expect(gates.length).toBe(1);
    const gate = gates[0]!;

    const factions = new FactionSystem();
    factions.adjustStanding(gate.factionId, -40); // Hostile!

    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const dispatchEvents: GateDispatchEvent[] = [];

    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      maxHarvesters: 0,
      maxBuilders: 0,
      maxEnforcers: 2,
      onGateDispatchStart: (ev) => dispatchEvents.push(ev),
    });

    const gatePos = new THREE.Vector3(gate.position[0], gate.position[1], gate.position[2]);
    const nearPlayerPos = gatePos.clone().add(new THREE.Vector3(42, 0, 28));

    // Step 1: tick until telegraph starts (<= 0.6s) — Enforcer must NOT spawn immediately
    let t = 0;
    for (let i = 0; i < 20 && dispatchEvents.length === 0; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPlayerPos, false);
    }
    expect(dispatchEvents.length).toBe(1);
    expect(dispatchEvents[0]!.gateId).toBe(gate.gateId);
    expect(dispatchEvents[0]!.telegraphSec).toBe(DISPATCH_TELEGRAPH_SEC);
    expect(actors.getStats().activeDispatches).toBe(1);
    expect(actors.getStats().enforcers).toBe(0);

    // Step 2: advance past 2.5s telegraph -> Enforcer #1 physically emerges at gate.spawnPoint
    for (let i = 0; i < 55 && actors.getStats().enforcers === 0; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPlayerPos, false);
    }
    expect(actors.getStats().enforcers).toBe(1);
    const spawned1 = actors.getMapActors()[0]!;
    const spawnDist = Math.hypot(
      spawned1.x - gate.spawnPoint[0],
      spawned1.z - gate.spawnPoint[2],
    );
    expect(spawnDist).toBeLessThan(8);

    // Step 3: allow Enforcer #2 to telegraph & launch (full finite wave budget = 2)
    for (let i = 0; i < 95 && actors.getStats().enforcers < ENFORCER_WAVE_BUDGET; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPlayerPos, false);
    }
    expect(actors.getStats().enforcers).toBe(ENFORCER_WAVE_BUDGET);

    // Step 4: flee beyond ENFORCER_DISENGAGE_RADIUS (175m) -> Enforcers switch to 'return' & dock back at gate
    const farPlayerPos = gatePos.clone().add(new THREE.Vector3(ENFORCER_DISENGAGE_RADIUS + 40, 0, 0));
    actors.update(0.05, (t += 0.05), farPlayerPos, false);
    const returningFlags = actors.getMapActors().map((a) => a.returning);
    expect(returningFlags.every(Boolean)).toBe(true);

    // Step until they dock and despawn cleanly, triggering the 50s suppression cooldown
    for (let i = 0; i < 160 && actors.getStats().enforcers > 0; i++) {
      t += 0.05;
      actors.update(0.05, t, farPlayerPos, false);
    }
    expect(actors.getStats().enforcers).toBe(0);

    // One more tick triggers cooldown transition
    actors.update(0.05, (t += 0.05), nearPlayerPos, false);
    const gateState = actors.getRelayGateStates().find((g) => g.gateId === gate.gateId)!;
    expect(gateState.cooldownRemaining).toBeGreaterThan(GATE_SUPPRESSION_COOLDOWN_SEC - 2);
    expect(gateState.waveRemaining).toBe(0);

    // During suppression cooldown, zero new Enforcers dispatch even with player right next to gate
    const dispatchesBefore = dispatchEvents.length;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPlayerPos, false);
    }
    expect(dispatchEvents.length).toBe(dispatchesBefore);
    expect(actors.getStats().enforcers).toBe(0);

    actors.dispose();
    destruction.dispose();
    quanta.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('aborts active telegraph on Relay Gate destruction, silences local spawns persistently, and restores spawns only upon Builder rebuild', () => {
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
    manager.warmupAround(-480, -480, 0);

    const gate = manager.getRelayGatesInActiveSectors()[0]!;
    const factions = new FactionSystem();
    factions.adjustStanding(gate.factionId, -40);
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
      onStructureDestroy: (ev) => {
        if (ev.kind === 'relay_gate') {
          actors.notifyGateDestroyed(ev.structureId);
        }
      },
    });
    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      maxHarvesters: 1,
      maxBuilders: 1,
      maxEnforcers: 2,
    });

    const nearPos = new THREE.Vector3(gate.position[0] + 30, gate.position[1], gate.position[2] + 30);
    let t = 0;
    for (let i = 0; i < 15 && actors.getStats().activeDispatches === 0; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPos, false);
    }
    expect(actors.getStats().activeDispatches).toBe(1);

    // Demolish the Relay Gate mid-telegraph!
    const destroyRes = destruction.applyHit(
      gate.gateId,
      new THREE.Vector3(gate.position[0], gate.position[1] + 5, gate.position[2]),
      new THREE.Vector3(0, 0, -1),
      200,
    );
    expect(destroyRes.destroyed).toBe(true);
    expect(actors.getStats().activeDispatches).toBe(0);
    expect(actors.getStats().liveRelayGates).toBe(0);
    expect(actors.getStats().destroyedRelayGates).toBe(1);

    // With zero live Relay Gates in loaded sectors, zero new actors ever spawn
    for (let i = 0; i < 80; i++) {
      t += 0.05;
      actors.update(0.05, t, nearPos, false);
    }
    expect(actors.getStats().total).toBe(0);

    // Unload & reload sector (0,0) -> silenced Relay Gate persists!
    manager.warmupAround(1600, 1600, 0);
    manager.warmupAround(-480, -480, 0);
    const reloadedGates = manager.getRelayGatesInActiveSectors();
    expect(reloadedGates.length).toBe(1);
    expect(reloadedGates[0]!.live).toBe(false);

    // Builder reconstructing on the relay_gate parcel restores a live relay_gate!
    const rebuilt = manager.spawnBuiltStructure(
      -3,
      -3,
      {
        id: 'rebuilt_relay_gate_0',
        parcelId: gate.parcelId,
        kind: 'tower',
        factionId: 'architects',
        blueprintId: 'cyan_relay_dome',
        position: [gate.position[0], gate.position[1], gate.position[2]],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    );
    expect(rebuilt).not.toBeNull();
    expect(rebuilt!.spec.kind).toBe('relay_gate');
    expect(rebuilt!.spec.relayGate).toBeDefined();

    const restoredGates = manager.getRelayGatesInActiveSectors();
    expect(restoredGates.some((g) => g.live && g.gateId === 'rebuilt_relay_gate_0')).toBe(true);

    actors.dispose();
    destruction.dispose();
    quanta.dispose();
    manager.dispose();
    mat.dispose();
  });
});
