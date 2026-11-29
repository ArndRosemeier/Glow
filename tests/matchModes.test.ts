import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  FACTION_WAR_BUILDER_OVERCHARGE_PTS,
  FACTION_WAR_COMBAT_KILL_PTS,
  FACTION_WAR_DURATION_SEC,
  FACTION_WAR_GATE_SILENCED_PTS,
  FACTION_WAR_GRAND_PLAN_STAGE_PTS,
  FACTION_WAR_SCORE_LIMIT,
  FACTION_WAR_STRUCTURE_DESTROYED_PTS,
  LIGHT_RUN_CHECKPOINT_COUNT,
  MAX_CHECKPOINT_VISUALS,
  MatchModeController,
  MatchModeVisuals,
  PRISM_CROWN_BASE_PTS_PER_SEC,
  PRISM_CROWN_CLAIM_RADIUS,
  PRISM_CROWN_DROP_LOCKOUT_SEC,
  PRISM_CROWN_FAST_PTS_PER_SEC,
  PRISM_CROWN_SCATTER_DIST,
  PRISM_CROWN_SCORE_LIMIT,
  PRISM_CROWN_SPAWN_HEIGHT_OFFSET,
  buildLightRunCircuit,
  buildPrismCrownGeometry,
} from '../src/net/index.ts';
import {
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';
import {
  evalBaseTerrainHeight,
  getMountainTunnelsForSector,
  getRegionalCenterpieceForSector,
  type MegastructureMeta,
  type RelayGateSnapshot,
} from '../src/world/index.ts';

describe('Light-Run 9-checkpoint 3D Morph Circuit & lap victory', () => {
  it('builds a deterministic 9-checkpoint circuit through West Bore Tunnel and 208m Tilted Halo Ring Eye', () => {
    const seed = 1337;
    const cpsA = buildLightRunCircuit(seed);
    const cpsB = buildLightRunCircuit(seed);

    expect(cpsA).toHaveLength(LIGHT_RUN_CHECKPOINT_COUNT);
    expect(cpsA).toEqual(cpsB);

    for (let i = 0; i < cpsA.length; i++) {
      const cp = cpsA[i]!;
      expect(cp.index).toBe(i);
      expect(Number.isFinite(cp.x)).toBe(true);
      expect(Number.isFinite(cp.y)).toBe(true);
      expect(Number.isFinite(cp.z)).toBe(true);
      expect(Number.isFinite(cp.yaw)).toBe(true);
      expect(cp.radius).toBeGreaterThanOrEqual(15);
    }

    // CP 2 & CP 3 thread Origami West Bore Tunnel (-1, 0) inside its 15m vault
    const westTunnel = getMountainTunnelsForSector(-1, 0, seed)[0]!;
    expect(cpsA[2]!.y).toBeGreaterThan(westTunnel.floorY);
    expect(cpsA[2]!.y).toBeLessThan(westTunnel.floorY + westTunnel.height);
    expect(cpsA[3]!.y).toBeGreaterThan(westTunnel.floorY);
    expect(cpsA[3]!.y).toBeLessThan(westTunnel.floorY + westTunnel.height);

    // CP 7 threads the 208m Tilted Halo Ring Eye in (1, -2) high above ground (> 14m -> delta_wing!)
    const haloCp = cpsA[7]!;
    const haloGroundY = evalBaseTerrainHeight(haloCp.x, haloCp.z, seed);
    expect(haloCp.recommendedForm).toBe('delta_wing');
    expect(haloCp.y - haloGroundY).toBeGreaterThan(50);
  });

  it('tracks splits, rankings, and declares victory after configured laps (1..3)', () => {
    const ctrl = new MatchModeController(1337, { mode: 'light_run', laps: 1, seed: 1337 });
    const cps = ctrl.getLightRunCheckpoints();
    expect(cps).toHaveLength(9);

    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i]!;
      const tick = ctrl.update(0.25, {
        pilots: [
          {
            pilotId: 1,
            name: 'FLYNN',
            isAi: false,
            x: cp.x,
            y: cp.y,
            z: cp.z,
            speed: 55,
            formId: cp.recommendedForm,
          },
          {
            pilotId: 10000,
            name: 'AI-VEX',
            isAi: true,
            x: 0,
            y: 6,
            z: 500,
            speed: 40,
            formId: 'cycle',
          },
        ],
      });
      expect(tick.checkpointsPassed).toHaveLength(1);
      expect(tick.checkpointsPassed[0]!.checkpointIndex).toBe(i);
      if (i < cps.length - 1) {
        expect(tick.victoryTriggered).toBe(false);
        expect(ctrl.getPhase()).toBe('active');
      } else {
        expect(tick.victoryTriggered).toBe(true);
        expect(ctrl.getPhase()).toBe('victory');
      }
    }

    const rankings = ctrl.getLightRunRankings();
    expect(rankings[0]!.pilotId).toBe(1);
    expect(rankings[0]!.finishTimeSec).not.toBeNull();
    expect(rankings[1]!.pilotId).toBe(10000);
    expect(ctrl.exportSnapshot().winnerLabel).toBe('FLYNN');
  });
});

describe('Faction War 5-min / 500 PTS Tug-of-War', () => {
  it('awards exact points across all scoring APIs, passive 10s gate ticks, and triggers 500 PTS victory', () => {
    const ctrl = new MatchModeController(1337, { mode: 'faction_war', seed: 1337 });
    expect(ctrl.recordGateSilenced('weavers')).toBe(FACTION_WAR_GATE_SILENCED_PTS); // +60
    expect(ctrl.recordGrandPlanStage('weavers')).toBe(
      FACTION_WAR_GATE_SILENCED_PTS + FACTION_WAR_GRAND_PLAN_STAGE_PTS,
    ); // +35 -> 95
    expect(ctrl.recordBuilderOvercharge('weavers')).toBe(
      95 + FACTION_WAR_BUILDER_OVERCHARGE_PTS,
    ); // +20 -> 115
    expect(ctrl.recordStructureDestroyed('weavers')).toBe(
      115 + FACTION_WAR_STRUCTURE_DESTROYED_PTS,
    ); // +10 -> 125
    expect(ctrl.recordCombatKill('weavers')).toBe(125 + FACTION_WAR_COMBAT_KILL_PTS); // +25 -> 150

    // Passive 10s gate territory tick: 3 live architect gates -> +6 pts
    const gates: RelayGateSnapshot[] = [
      { gateId: 'g1', parcelId: 'p1', factionId: 'architects', position: [0, 0, 0], spawnPoint: [0, 0, 0], sx: 0, sz: 0, live: true, maxHp: 300 },
      { gateId: 'g2', parcelId: 'p2', factionId: 'architects', position: [0, 0, 0], spawnPoint: [0, 0, 0], sx: 0, sz: 0, live: true, maxHp: 300 },
      { gateId: 'g3', parcelId: 'p3', factionId: 'architects', position: [0, 0, 0], spawnPoint: [0, 0, 0], sx: 0, sz: 0, live: true, maxHp: 300 },
      { gateId: 'g4', parcelId: 'p4', factionId: 'reclaimers', position: [0, 0, 0], spawnPoint: [0, 0, 0], sx: 0, sz: 0, live: false, maxHp: 300 },
    ];
    let passiveTicked = false;
    for (let i = 0; i < 40; i++) {
      const res = ctrl.update(0.25, { pilots: [], relayGates: gates });
      if (res.passiveTickAwarded) passiveTicked = true;
    }
    expect(passiveTicked).toBe(true);
    expect(ctrl.exportSnapshot().factionWar!.scores.architects).toBe(6);
    expect(ctrl.exportSnapshot().factionWar!.scores.reclaimers).toBe(0);

    // Push Weavers over 500 PTS -> immediate victory
    for (let i = 0; i < 6; i++) {
      ctrl.recordGateSilenced('weavers');
    }
    expect(ctrl.getPhase()).toBe('victory');
    expect(ctrl.exportSnapshot().factionWar!.scores.weavers).toBeGreaterThanOrEqual(
      FACTION_WAR_SCORE_LIMIT,
    );
    expect(ctrl.exportSnapshot().winnerId).toBe('weavers');
  });

  it('triggers victory on 300s timer expiry for leading faction', () => {
    const ctrl = new MatchModeController(1337, { mode: 'faction_war', seed: 1337 });
    ctrl.recordGateSilenced('archivists');
    for (let i = 0; i < FACTION_WAR_DURATION_SEC * 4; i++) {
      ctrl.update(0.25, { pilots: [] });
    }
    expect(ctrl.getPhase()).toBe('victory');
    expect(ctrl.exportSnapshot().winnerId).toBe('archivists');
  });
});

describe('Prism Crown spawn, carry speed bonus, Mirror Bank-Shot knock-loose, and Free-Roam sparring', () => {
  it('spawns inside active centerpiece or megastructure vault at y+4.5m, claims at 8.5m, scores +4/+6 pts/s, and knocks loose on 1-hit Mirror Bank-Shot', () => {
    const seed = 1337;
    const heroHalo = getRegionalCenterpieceForSector(1, -2, 'origamiReach', seed)!;
    const ctrl = new MatchModeController(
      seed,
      { mode: 'prism_crown', seed },
      { centerpieces: [heroHalo] },
    );
    const spawnPos = ctrl.getCrownPosition();
    expect(spawnPos[0]).toBeCloseTo(heroHalo.center[0], 3);
    expect(spawnPos[1]).toBeCloseTo(heroHalo.center[1] + PRISM_CROWN_SPAWN_HEIGHT_OFFSET, 3);
    expect(spawnPos[2]).toBeCloseTo(heroHalo.center[2], 3);

    // Claim crown within 8.5m radius
    const claimTick = ctrl.update(0.1, {
      pilots: [
        {
          pilotId: 1,
          name: 'FLYNN',
          isAi: false,
          x: spawnPos[0] + PRISM_CROWN_CLAIM_RADIUS - 1.0,
          y: spawnPos[1],
          z: spawnPos[2],
          speed: 20,
          formId: 'siege_monolith',
        },
      ],
    });
    expect(claimTick.crownClaimedBy).toBe(1);
    expect(ctrl.getCrownCarrierId()).toBe(1);

    // Base scoring (+4 pts/s) when speed <= 35 m/s
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.25, {
        pilots: [
          {
            pilotId: 1,
            name: 'FLYNN',
            isAi: false,
            x: spawnPos[0],
            y: spawnPos[1],
            z: spawnPos[2],
            speed: 25,
            formId: 'siege_monolith',
          },
        ],
      });
    }
    expect(ctrl.exportSnapshot().prismCrown!.scores[1]).toBeCloseTo(PRISM_CROWN_BASE_PTS_PER_SEC, 1);

    // Speed bonus scoring (+6 pts/s) when speed > 35 m/s
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.25, {
        pilots: [
          {
            pilotId: 1,
            name: 'FLYNN',
            isAi: false,
            x: spawnPos[0],
            y: spawnPos[1],
            z: spawnPos[2],
            speed: 50,
            formId: 'cycle',
          },
        ],
      });
    }
    expect(ctrl.exportSnapshot().prismCrown!.scores[1]).toBeCloseTo(
      PRISM_CROWN_BASE_PTS_PER_SEC + PRISM_CROWN_FAST_PTS_PER_SEC,
      1,
    );

    // Instant 1-hit Mirror Bank-Shot knocks crown loose even against Siege Monolith 50% armor into a 12m scatter arc!
    const beforeDrop: [number, number, number] = [...ctrl.getCrownPosition()];
    const bankHit = ctrl.applyPilotHit({
      targetPilotId: 1,
      attackerPilotId: 2,
      weapon: 'bolt',
      damage: 18,
      bankShot: true,
      targetFormId: 'siege_monolith',
      dir: [1, 0, 0],
    });
    expect(bankHit.handled).toBe(true);
    expect(bankHit.knockedCrown).toBe(true);
    expect(bankHit.bankShotKnock).toBe(true);
    expect(ctrl.getCrownCarrierId()).toBeNull();

    const afterDrop = ctrl.getCrownPosition();
    const scatterDist = Math.hypot(afterDrop[0] - beforeDrop[0], afterDrop[2] - beforeDrop[2]);
    expect(scatterDist).toBeCloseTo(PRISM_CROWN_SCATTER_DIST, 2);

    // 2.5s drop lockout blocks former carrier from immediately reclaiming, while rival can claim
    const blockedTick = ctrl.update(0.2, {
      pilots: [
        {
          pilotId: 1,
          name: 'FLYNN',
          isAi: false,
          x: afterDrop[0],
          y: afterDrop[1],
          z: afterDrop[2],
          speed: 40,
          formId: 'cycle',
        },
      ],
    });
    expect(blockedTick.crownClaimedBy).toBeNull();
    expect(ctrl.exportSnapshot().prismCrown!.droppedLockoutSec).toBeLessThan(
      PRISM_CROWN_DROP_LOCKOUT_SEC,
    );

    // Rival claims and reaches 180 PTS victory
    ctrl.update(0.1, {
      pilots: [
        {
          pilotId: 2,
          name: 'QUORRA',
          isAi: false,
          x: afterDrop[0],
          y: afterDrop[1],
          z: afterDrop[2],
          speed: 55,
          formId: 'delta_wing',
        },
      ],
    });
    expect(ctrl.getCrownCarrierId()).toBe(2);
    for (let i = 0; i < 125; i++) {
      ctrl.update(0.25, {
        pilots: [
          {
            pilotId: 2,
            name: 'QUORRA',
            isAi: false,
            x: afterDrop[0],
            y: afterDrop[1],
            z: afterDrop[2],
            speed: 55,
            formId: 'delta_wing',
          },
        ],
      });
    }
    expect(ctrl.getPhase()).toBe('victory');
    expect(ctrl.exportSnapshot().winnerLabel).toBe('QUORRA');
    expect(ctrl.exportSnapshot().prismCrown!.scores[2]).toBeGreaterThanOrEqual(
      PRISM_CROWN_SCORE_LIMIT,
    );
  });

  it('also supports megastructure vault spawn, Seismic splash knock-loose, Free-Roam sparring, and snapshot/delta sync', () => {
    const mega: MegastructureMeta = {
      id: 'mega_vault_1',
      sx: 0,
      sz: 0,
      center: [42, 8, -44],
      radius: 36,
      biomeId: 'lattice',
      dna: {
        topology: 'cruciform_hall',
        vaultStyle: 'brutalist_coffer',
        circulation: 'dual_deck_stack',
        portalConfig: 'grand_cross_4way',
        annexes: [],
        interiorFeature: 'suspended_ring_halo',
        bayCount: 4,
        bayLength: 14,
        hallWidth: 30,
        tierHeight: 12,
        roofPeakExtra: 8,
        asymmetryRatio: 1,
        ribLean: 0,
        yaw: 0,
        biomeId: 'lattice',
        seed: 1337,
        signature: 'vault',
      },
      portalEntries: [],
      initialStage: 3,
      currentStage: 3,
      graftCount: 0,
    };

    const host = new MatchModeController(1337, { mode: 'prism_crown', seed: 1337 }, { megastructures: [mega] });
    expect(host.getCrownPosition()).toEqual([42, 12.5, -44]);

    // Claim & knock loose with Seismic splash
    host.update(0.1, {
      pilots: [{ pilotId: 1, name: 'HOST', isAi: false, x: 42, y: 12.5, z: -44, speed: 40, formId: 'cycle' }],
    });
    const seismicHit = host.applyPilotHit({
      targetPilotId: 1,
      attackerPilotId: 2,
      weapon: 'seismic',
      damage: 60,
      dir: [0, 0, -1],
    });
    expect(seismicHit.knockedCrown).toBe(true);

    // Sync dirty delta to Guest controller
    const delta = host.consumeDirtyDelta();
    expect(delta).not.toBeNull();
    expect(host.consumeDirtyDelta()).toBeNull();

    const guest = new MatchModeController(1337);
    guest.applyDelta(JSON.parse(JSON.stringify(delta)));
    expect(guest.getMode()).toBe('prism_crown');
    expect(guest.getCrownPosition()).toEqual(host.getCrownPosition());

    // Free-Roam optional non-lethal sparring
    host.startMode({ mode: 'free_roam', pvpSparring: false });
    expect(
      host.applyPilotHit({ targetPilotId: 2, attackerPilotId: 1, weapon: 'bolt', damage: 25 }).handled,
    ).toBe(false);

    host.setPvpSparring(true);
    const sparHit = host.applyPilotHit({
      targetPilotId: 2,
      attackerPilotId: 1,
      weapon: 'bolt',
      damage: 25,
    });
    expect(sparHit.handled).toBe(true);
    expect(sparHit.sparringHit).toBe(true);
    expect(sparHit.damageApplied).toBe(0);
    expect(host.exportSnapshot().freeRoam!.hitsLanded[1]).toBe(1);
    expect(host.exportSnapshot().freeRoam!.hitsTaken[2]).toBe(1);
  });
});

describe('MatchModeVisuals geometry audit & 0 new canonical shaders', () => {
  it('passes auditGeometry() on Prism Crown, tracks all tronRibbonEffect materials before prewarm, and adds 0 new shaders', () => {
    const crownGeom = buildPrismCrownGeometry();
    const audit = auditGeometry(crownGeom, { requireTronAttributes: true });
    expect(audit.ok, audit.issues.join('; ')).toBe(true);
    expect(audit.degenerateTriangleCount).toBe(0);
    expect(audit.nonFiniteCount).toBe(0);
    expect(audit.badNormalCount).toBe(0);
    expect(audit.triangleCount).toBeGreaterThan(40);
    crownGeom.dispose();

    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const tracked: THREE.ShaderMaterial[] = [];

    const visuals = new MatchModeVisuals({
      scene,
      surfaceMaterial,
      onMaterialCreated: (mat) => tracked.push(mat),
    });

    expect(visuals.getCheckpointSlotCount()).toBe(MAX_CHECKPOINT_VISUALS);
    expect(tracked.length).toBe(visuals.getTrackedMaterialCount());
    // 10 * 2 checkpoint mats + 1 guide spire + 1 crown halo + 1 140m sky beacon = 23 tracked mats
    expect(tracked.length).toBe(MAX_CHECKPOINT_VISUALS * 2 + 3);
    expect(defaultShaderRegistry.count).toBe(4);

    // Updating across all 4 match modes allocates ZERO new shader materials
    const ctrl = new MatchModeController(1337, { mode: 'light_run', seed: 1337 });
    visuals.update(0.016, 1.0, ctrl.exportSnapshot(), 1);
    ctrl.startMode({ mode: 'prism_crown', seed: 1337 });
    visuals.update(0.016, 2.0, ctrl.exportSnapshot(), 1);
    ctrl.startMode({ mode: 'faction_war', seed: 1337 });
    visuals.update(0.016, 3.0, ctrl.exportSnapshot(), 1);
    ctrl.startMode({ mode: 'free_roam', seed: 1337 });
    visuals.update(0.016, 4.0, ctrl.exportSnapshot(), 1);

    expect(tracked.length).toBe(MAX_CHECKPOINT_VISUALS * 2 + 3);
    expect(defaultShaderRegistry.count).toBe(4);

    visuals.dispose();
    surfaceMaterial.dispose();
  });
});
