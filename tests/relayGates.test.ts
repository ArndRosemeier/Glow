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
  type ActorRole,
  type GateDispatchEvent,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
  isCoalitionAlly,
  type FactionId,
} from '../src/factions/index.ts';
import type { DataStreamKind } from '../src/fx/index.ts';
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

describe('v0.045 — Relay Gate Faction Ownership & Coalition Purity', () => {
  const FACTION_QUADRANT_CENTERS: ReadonlyArray<{ readonly factionId: FactionId; readonly x: number; readonly z: number }> = [
    { factionId: 'weavers', x: -480, z: -480 },
    { factionId: 'architects', x: 480, z: -480 },
    { factionId: 'reclaimers', x: -480, z: 480 },
    { factionId: 'archivists', x: 480, z: 480 },
  ];

  it(
    'guarantees every unit dispatched (harvester, builder, enforcer, interceptor, aegis_bastion, null_reaper) from any faction Relay Gate strictly matches gate.factionId',
    () => {
      const observedRoles = new Set<ActorRole>();

      for (const { factionId, x, z } of FACTION_QUADRANT_CENTERS) {
        const radius = factionId === 'weavers' ? 1 : 0;
        const scene = new THREE.Scene();
        const mat = createVectorSurfaceMaterial();
        const deltaLog = new SectorDeltaLog();
        const manager = new SectorManager({
          scene,
          surfaceMaterial: mat,
          deltaLog,
          seed: 42019,
          streamRadius: radius,
          moteCount: 0,
        });
        manager.warmupAround(x, z, radius);

        const gates = manager.getRelayGatesInActiveSectors();
        expect(gates.length).toBeGreaterThanOrEqual(radius === 1 ? 4 : 1);
        expect(gates.every((g) => g.factionId === factionId)).toBe(true);
        const gateById = new Map(gates.map((g) => [g.gateId, g]));

        const factions = new FactionSystem();
        // For weavers, explicitly verify a friendly Weavers gate NEVER spawns Reclaimers Harvesters or enemy Builders
        if (factionId === 'weavers') {
          factions.setAllegiance('weavers');
        }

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
          maxHarvesters: radius === 1 ? 2 : 1,
          maxBuilders: radius === 1 ? 2 : 1,
          maxEnforcers: 8,
          onGateDispatchStart: (ev) => dispatchEvents.push(ev),
        });

        const primaryGate = gates[0]!;
        const nearPlayerPos = new THREE.Vector3(
          primaryGate.position[0] + 28,
          primaryGate.position[1] + 2,
          primaryGate.position[2] + 24,
        );

        // Phase 1: Utility dispatches (Harvesters + Builders) under friendly/neutral standing
        let t = 0;
        for (let i = 0; i < 140; i++) {
          t += 0.05;
          actors.update(0.05, t, nearPlayerPos, false);
          const stats = actors.getStats();
          if (stats.harvesters >= (radius === 1 ? 2 : 1) && stats.builders >= (radius === 1 ? 2 : 1)) {
            break;
          }
        }

        const utilityActors = actors.getMapActors().filter((a) => a.role === 'harvester' || a.role === 'builder');
        expect(utilityActors.some((a) => a.role === 'harvester')).toBe(true);
        expect(utilityActors.some((a) => a.role === 'builder')).toBe(true);
        for (const a of utilityActors) {
          expect(a.factionId, `${factionId} gate spawned ${a.role} of wrong faction ${a.factionId}`).toBe(factionId);
          observedRoles.add(a.role);
        }

        // Phase 2a: Escalate hostility at Tier 0 (heat=0) to dispatch Enforcers
        const opposingAllegiance: FactionId =
          factionId === 'weavers' || factionId === 'archivists' ? 'architects' : 'weavers';
        factions.setAllegiance(opposingAllegiance);
        actors.setGridHeat(0);
        for (let i = 0; i < 65; i++) {
          t += 0.05;
          actors.update(0.05, t, nearPlayerPos, false);
        }

        // Phase 2b: Escalate to Tier 4 Grid Heat to dispatch Interceptor, Aegis Bastion & Null-Reaper
        actors.setGridHeat(100);

        const highAltPos = new THREE.Vector3(
          primaryGate.position[0] + 28,
          primaryGate.position[1] + 28,
          primaryGate.position[2] + 24,
        );
        const combatSteps = radius === 1 ? 180 : 120;
        for (let i = 0; i < combatSteps; i++) {
          t += 0.05;
          // Alternate ground & airborne altitude to trigger both interceptors and heavy combat archetypes
          actors.update(0.05, t, i % 2 === 0 ? highAltPos : nearPlayerPos, false);
        }

        expect(dispatchEvents.length).toBeGreaterThanOrEqual(4);
        for (const ev of dispatchEvents) {
          const srcGate = gateById.get(ev.gateId);
          expect(srcGate).toBeDefined();
          expect(ev.factionId, `Gate ${ev.gateId} dispatched ${ev.role} with mismatched faction`).toBe(
            srcGate!.factionId,
          );
          observedRoles.add(ev.role);
        }

        for (const a of actors.getMapActors()) {
          if (a.role === 'peacekeeper') continue;
          expect(a.factionId, `Spawned ${a.role} leaked faction ${a.factionId} in ${factionId} territory`).toBe(
            factionId,
          );
          observedRoles.add(a.role);
        }

        actors.dispose();
        destruction.dispose();
        quanta.dispose();
        manager.dispose();
        mat.dispose();
      }

      // Confirm all 6 dispatchable roles were genuinely exercised & validated across the 4 factions
      for (const requiredRole of [
        'harvester',
        'builder',
        'enforcer',
        'interceptor',
        'aegis_bastion',
        'null_reaper',
      ] as const) {
        expect(observedRoles.has(requiredRole), `Expected role ${requiredRole} to be dispatched`).toBe(true);
      }
    },
    15_000,
  );

  it('never mutates a live Builder factionId across cleared parcels, relay_gate rebuilds, or Grand Plans (and supports natural cross-faction grafting)', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const deltaLog = new SectorDeltaLog();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      deltaLog,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    // Sector (-3,-2) is Weavers territory with a Stage-2 staged megastructure
    manager.warmupAround(-480, -320, 1);

    const factions = new FactionSystem();
    factions.setAllegiance('weavers');
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const builtFactions: FactionId[] = [];
    const gpFactions: FactionId[] = [];

    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      builderDurationSec: 0.35,
      maxHarvesters: 0,
      maxBuilders: 1,
      maxEnforcers: 0,
      onStructureBuilt: (ev) => builtFactions.push(ev.factionId),
      onGrandPlanProgress: (ev) => gpFactions.push(ev.factionId),
    });

    // Clear a parcel in Weavers sector (-3,-2)
    const sec = manager.getSector(-3, -2)!;
    const parcelPart = Array.from(sec.destructibleParts.values()).find(
      (p) => typeof p.spec.parcelId === 'string' && p.spec.parcelId.length > 0 && p.spec.kind !== 'relay_gate',
    )!;
    expect(parcelPart).toBeDefined();
    destruction.applyHit(
      parcelPart.spec.id,
      parcelPart.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      999,
      { source: 'ai' },
    );

    const playerPos = parcelPart.mesh.position.clone().add(new THREE.Vector3(12, 2, 12));
    const observedBuilderFactionsById = new Map<string, Set<FactionId>>();

    let t = 0;
    for (let step = 0; step < 360 && (builtFactions.length === 0 || gpFactions.length === 0); step++) {
      t += 0.05;
      actors.update(0.05, t, playerPos, false);
      for (const a of actors.getMapActors()) {
        if (a.role !== 'builder') continue;
        let seen = observedBuilderFactionsById.get(a.id);
        if (!seen) {
          seen = new Set<FactionId>();
          observedBuilderFactionsById.set(a.id, seen);
        }
        seen.add(a.factionId);
      }
    }

    expect(observedBuilderFactionsById.size).toBeGreaterThanOrEqual(1);
    for (const [builderId, seenSet] of observedBuilderFactionsById) {
      expect(seenSet.size, `Builder ${builderId} flipped faction mid-flight: ${Array.from(seenSet).join(',')}`).toBe(1);
      expect(seenSet.has('weavers')).toBe(true);
    }
    expect(builtFactions.length).toBeGreaterThanOrEqual(1);
    expect(builtFactions.every((f) => f === 'weavers')).toBe(true);
    expect(gpFactions.every((f) => f === 'weavers')).toBe(true);

    // Genuine cross-faction grafting: a real Architects Builder stays 'architects' and builds an Architects addition
    const foreignBuilder = actors.spawnBuilderForParcel(
      -3,
      -2,
      {
        id: 'foreign_test_parcel',
        biomeId: 'origamiReach',
        state: 'cleared',
        center: [playerPos.x + 15, playerPos.y, playerPos.z + 15],
        halfExtents: [6, 8, 6],
      },
      'architects',
    );
    expect(foreignBuilder.factionId).toBe('architects');
    for (let i = 0; i < 40; i++) {
      t += 0.05;
      actors.update(0.05, t, playerPos, false);
      const snap = actors.getActorSnapshot(foreignBuilder.id);
      if (snap) {
        expect(snap.factionId).toBe('architects');
      }
    }

    actors.dispose();
    destruction.dispose();
    quanta.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('prevents Harvesters from targeting own-faction OR Coalition Ally structures while still targeting opposing-coalition buildings', () => {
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
    // Sector (-3,-3) is Weavers territory (Harmonic Pact: weavers + archivists)
    manager.warmupAround(-480, -480, 0);

    const sec = manager.getSector(-3, -3)!;
    const gate = manager.getRelayGatesInActiveSectors()[0]!;
    expect(gate.factionId).toBe('weavers');

    // Mount an Archivists (Coalition Ally of Weavers) structure right beside the player
    const allyPos = new THREE.Vector3(gate.position[0] + 22, gate.position[1], gate.position[2] + 18);
    const allyPart = manager.spawnBuiltStructure(
      -3,
      -3,
      {
        id: 'ally_archivists_spire_test',
        parcelId: 'test_ally_parcel',
        kind: 'tower',
        factionId: 'archivists',
        blueprintId: FACTION_DEFINITIONS.archivists.blueprintId,
        position: [allyPos.x, allyPos.y, allyPos.z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    );
    expect(allyPart).not.toBeNull();

    const factions = new FactionSystem();
    factions.setAllegiance('weavers');
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const allyHpBefore = destruction.getRemainingHp(allyPart!.spec.id, allyPart!.spec.maxHp);

    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      maxHarvesters: 1,
      maxBuilders: 0,
      maxEnforcers: 0,
    });

    const playerPos = allyPos.clone().add(new THREE.Vector3(10, 2, 10));
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t += 0.05;
      actors.update(0.05, t, playerPos, false);
    }

    const harvesters = actors.getMapActors().filter((a) => a.role === 'harvester');
    expect(harvesters.length).toBe(1);
    expect(harvesters[0]!.factionId).toBe('weavers');
    // Neither Weavers nor Coalition Ally Archivists structures were damaged or targeted!
    expect(allyPart!.destroyed).toBe(false);
    expect(destruction.getRemainingHp(allyPart!.spec.id, allyPart!.spec.maxHp)).toBe(allyHpBefore);
    const weaverSnap = actors.getActorSnapshot(harvesters[0]!.id)!;
    expect(weaverSnap.state).toBe('patrol');

    // Now mount an opposing-coalition Architects building nearby -> Weavers Harvester locks on and damages ONLY it
    const enemyPos = new THREE.Vector3(gate.position[0] + 16, gate.position[1], gate.position[2] - 18);
    const enemyPart = manager.spawnBuiltStructure(
      -3,
      -3,
      {
        id: 'enemy_architects_dome_test',
        parcelId: 'test_enemy_parcel',
        kind: 'tower',
        factionId: 'architects',
        blueprintId: FACTION_DEFINITIONS.architects.blueprintId,
        position: [enemyPos.x, enemyPos.y, enemyPos.z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    );
    expect(enemyPart).not.toBeNull();
    const enemyHpBefore = destruction.getRemainingHp(enemyPart!.spec.id, enemyPart!.spec.maxHp);

    for (
      let i = 0;
      i < 240 &&
      destruction.getRemainingHp(enemyPart!.spec.id, enemyPart!.spec.maxHp) === enemyHpBefore &&
      !enemyPart!.destroyed;
      i++
    ) {
      t += 0.05;
      actors.update(0.05, t, playerPos, false);
    }

    expect(
      destruction.getRemainingHp(enemyPart!.spec.id, enemyPart!.spec.maxHp) < enemyHpBefore ||
        enemyPart!.destroyed,
    ).toBe(true);
    expect(allyPart!.destroyed).toBe(false);
    expect(destruction.getRemainingHp(allyPart!.spec.id, allyPart!.spec.maxHp)).toBe(allyHpBefore);
    for (const part of sec.destructibleParts.values()) {
      const owner = part.spec.factionId ?? 'weavers';
      if (isCoalitionAlly(owner, 'weavers')) {
        expect(part.destroyed, `Coalition ally part ${part.spec.id} (${owner}) must not be dismantled`).toBe(false);
      }
    }

    actors.dispose();
    destruction.dispose();
    quanta.dispose();
    manager.dispose();
    mat.dispose();
  });

  it('never connects opposing-coalition actors or Relay Gates via harvester_handoff or builder_blueprint streams', () => {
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
    // Sector (3,-3) is Architects territory (Iron Concord: architects + reclaimers)
    manager.warmupAround(480, -480, 0);
    const gate = manager.getRelayGatesInActiveSectors()[0]!;
    expect(gate.factionId).toBe('architects');

    const factions = new FactionSystem();
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const emitted: Array<{ kind: DataStreamKind; from: THREE.Vector3; to: THREE.Vector3 }> = [];

    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      builderDurationSec: 20,
      maxHarvesters: 0,
      maxBuilders: 0,
      maxEnforcers: 0,
      onDataStreamEmit: (kind, from, to) => {
        emitted.push({ kind, from: from.clone(), to: to.clone() });
      },
    });

    // 1. Builder peer-to-peer blueprint handshake: Weavers Builder next to opposing Reclaimers Builder
    const basePos = new THREE.Vector3(gate.position[0] + 24, gate.position[1], gate.position[2] + 24);
    const weaverBuilder = actors.spawnBuilderForParcel(
      3,
      -3,
      {
        id: 'bp_weaver_parcel',
        biomeId: 'lattice',
        state: 'cleared',
        center: [basePos.x, basePos.y, basePos.z],
        halfExtents: [6, 8, 6],
      },
      'weavers',
    );
    const enemyBuilder = actors.spawnBuilderForParcel(
      3,
      -3,
      {
        id: 'bp_reclaimer_parcel',
        biomeId: 'lattice',
        state: 'cleared',
        center: [basePos.x + 18, basePos.y, basePos.z],
        halfExtents: [6, 8, 6],
      },
      'reclaimers',
    );

    let t = 0;
    for (let i = 0; i < 40; i++) {
      t += 0.05;
      actors.update(0.05, t, basePos, false);
    }

    const weaverPos = actors.getActorSnapshot(weaverBuilder.id)!.position;
    const enemyPos = actors.getActorSnapshot(enemyBuilder.id)!.position;
    const weaverBlueprintStreams = emitted.filter(
      (e) => e.kind === 'builder_blueprint' && e.from.distanceTo(weaverPos) < 4,
    );
    expect(weaverBlueprintStreams.length).toBeGreaterThanOrEqual(1);
    for (const s of weaverBlueprintStreams) {
      expect(
        s.to.distanceTo(enemyPos),
        'Weavers Builder must NEVER emit a peer blueprint stream to an opposing Reclaimers Builder',
      ).toBeGreaterThan(6);
    }

    // Add coalition-ally Archivists Builder 20m away -> peer blueprint stream SHOULD connect!
    const allyBuilder = actors.spawnBuilderForParcel(
      3,
      -3,
      {
        id: 'bp_archivist_parcel',
        biomeId: 'lattice',
        state: 'cleared',
        center: [basePos.x - 18, basePos.y, basePos.z],
        halfExtents: [6, 8, 6],
      },
      'archivists',
    );
    emitted.length = 0;
    for (let i = 0; i < 40; i++) {
      t += 0.05;
      actors.update(0.05, t, basePos, false);
    }
    const allyPos = actors.getActorSnapshot(allyBuilder.id)!.position;
    const peerToAlly = emitted.filter(
      (e) =>
        e.kind === 'builder_blueprint' &&
        e.from.distanceTo(weaverPos) < 4 &&
        e.to.distanceTo(allyPos) < 4,
    );
    expect(peerToAlly.length).toBeGreaterThanOrEqual(1);

    // 2. Harvester handoff: Architects Harvester destroys a fragile Weavers structure -> MUST hand off to
    //    Iron Concord ally (Reclaimers Builder or Architects Gate), NEVER to Weavers or Archivists Builders!
    const fragileTargetPos = new THREE.Vector3(gate.position[0] + 10, gate.position[1], gate.position[2] - 20);
    const fragilePart = manager.spawnBuiltStructure(
      3,
      -3,
      {
        id: 'fragile_weavers_target',
        parcelId: 'fragile_target_parcel',
        kind: 'tower',
        factionId: 'weavers',
        blueprintId: FACTION_DEFINITIONS.weavers.blueprintId,
        position: [fragileTargetPos.x, fragileTargetPos.y, fragileTargetPos.z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      true,
    )!;
    destruction.applyHit(
      fragilePart.spec.id,
      fragileTargetPos.clone(),
      new THREE.Vector3(0, 0, -1),
      Math.max(1, fragilePart.spec.maxHp - 5),
      { source: 'ai' },
    );

    // Enable 1 Harvester so the live Architects gate dispatches an Architects Harvester
    const actors2 = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      builderDurationSec: 20,
      maxHarvesters: 1,
      maxBuilders: 0,
      maxEnforcers: 0,
      onDataStreamEmit: (kind, from, to) => {
        emitted.push({ kind, from: from.clone(), to: to.clone() });
      },
    });
    // Place an opposing Weavers Builder closer than the Architects Gate so a leaky handoff would pick it!
    const closeEnemyBuilder = actors2.spawnBuilderForParcel(
      3,
      -3,
      {
        id: 'close_weavers_decoy',
        biomeId: 'lattice',
        state: 'cleared',
        center: [fragileTargetPos.x + 8, fragileTargetPos.y, fragileTargetPos.z + 8],
        halfExtents: [6, 8, 6],
      },
      'weavers',
    );
    const closeEnemyPos = actors2.getActorSnapshot(closeEnemyBuilder.id)!.position;
    const gateSpawnVec = new THREE.Vector3(gate.spawnPoint[0], gate.spawnPoint[1], gate.spawnPoint[2]);

    emitted.length = 0;
    let t2 = 0;
    for (let i = 0; i < 240 && !fragilePart.destroyed; i++) {
      t2 += 0.05;
      actors2.update(0.05, t2, fragileTargetPos, false);
    }
    expect(fragilePart.destroyed).toBe(true);

    const handoffs = emitted.filter((e) => e.kind === 'harvester_handoff');
    expect(handoffs.length).toBeGreaterThanOrEqual(1);
    for (const h of handoffs) {
      expect(
        h.to.distanceTo(closeEnemyPos),
        'Architects Harvester must NEVER hand off energy to a nearby opposing Weavers Builder',
      ).toBeGreaterThan(6);
      expect(
        h.to.distanceTo(gateSpawnVec),
        'Architects Harvester should hand off to its allied Architects Relay Gate',
      ).toBeLessThan(4);
    }

    actors2.dispose();
    actors.dispose();
    destruction.dispose();
    quanta.dispose();
    manager.dispose();
    mat.dispose();
  });
});
