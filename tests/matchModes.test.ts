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
  MATCH_REWARD_FIRST_QUANTA,
  MATCH_REWARD_PARTICIPATION_QUANTA,
  MATCH_REWARD_SECOND_QUANTA,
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
  computeMatchQuantaReward,
} from '../src/net/index.ts';
import {
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';
import { MatchHud, projectMatchObjectiveWaypoint } from '../src/ui/index.ts';
import {
  evalBaseTerrainHeight,
  getMountainTunnelsForSector,
  getRegionalCenterpieceForSector,
  isChasmAt,
  isPointInMountainTunnel,
  worldToSectorCoord,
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
    // 10 * 2 checkpoint mats + 1 guide spire + 1 crown halo + 1 140m sky beacon + 2 Faction War rival gate beacon mats = 25
    expect(tracked.length).toBe(MAX_CHECKPOINT_VISUALS * 2 + 5);
    expect(defaultShaderRegistry.count).toBe(4);

    // Updating across all 4 match modes allocates ZERO new shader materials
    const ctrl = new MatchModeController(1337, { mode: 'light_run', seed: 1337 });
    visuals.update(0.016, 1.0, ctrl.exportSnapshot(), 1);
    ctrl.startMode({ mode: 'prism_crown', seed: 1337 });
    visuals.update(0.016, 2.0, ctrl.exportSnapshot(), 1);
    ctrl.startMode({ mode: 'faction_war', seed: 1337 });
    visuals.update(0.016, 3.0, ctrl.exportSnapshot(), 1, {
      x: 40,
      y: 8,
      z: -120,
      colorHex: 0xff3ea5,
    });
    expect(visuals.isRivalGateBeaconVisible()).toBe(true);
    ctrl.startMode({ mode: 'free_roam', seed: 1337 });
    visuals.update(0.016, 4.0, ctrl.exportSnapshot(), 1);
    expect(visuals.isRivalGateBeaconVisible()).toBe(false);

    expect(tracked.length).toBe(MAX_CHECKPOINT_VISUALS * 2 + 5);
    expect(defaultShaderRegistry.count).toBe(4);

    visuals.dispose();
    surfaceMaterial.dispose();
  });
});

describe('Open-sightline Prism Crown spawns, tunnel-free scatters, MatchHud briefings & 3D waypoints', () => {
  it('places Prism Crown in clear open sight 70..145m ahead of preferredOrigin and never scatters drops into tunnels', () => {
    const seed = 42019;
    const origin = { x: 0, z: 8 };
    const forward = { x: 0, z: -1 };
    const ctrl = new MatchModeController(
      seed,
      { mode: 'prism_crown', seed },
      { preferredOrigin: origin, preferredForward: forward },
    );

    const pos = ctrl.getCrownPosition();
    const dist = Math.hypot(pos[0] - origin.x, pos[2] - origin.z);
    expect(dist).toBeGreaterThanOrEqual(70);
    expect(dist).toBeLessThanOrEqual(145);
    expect(pos[2]).toBeLessThan(origin.z); // Straight ahead along -Z!

    const localTunnels = getMountainTunnelsForSector(
      worldToSectorCoord(pos[0]),
      worldToSectorCoord(pos[2]),
      seed,
    );
    expect(isPointInMountainTunnel(pos[0], pos[2], localTunnels, seed, 0)).toBe(false);
    expect(isChasmAt(pos[0], pos[2], seed)).toBe(false);

    // Move carrier right into the middle of the West Bore Tunnel and knock Crown loose -> scatter MUST exit tunnel!
    const westTunnels = getMountainTunnelsForSector(-1, 0, seed);
    const westTunnel = westTunnels[0]!;
    const midX = (westTunnel.startX + westTunnel.endX) * 0.5;
    const midZ = (westTunnel.startZ + westTunnel.endZ) * 0.5;
    ctrl.applySnapshot({
      ...ctrl.exportSnapshot(),
      prismCrown: {
        ...ctrl.exportSnapshot().prismCrown!,
        x: midX,
        y: westTunnel.floorY + 3,
        z: midZ,
        carrierId: 1,
        carrierName: 'FLYNN',
        carrierIsAi: false,
      },
    });

    const knock = ctrl.applyPilotHit({
      targetPilotId: 1,
      attackerPilotId: 2,
      weapon: 'bolt',
      damage: 25,
      bankShot: true,
      dir: [1, 0, 0],
    });
    expect(knock.knockedCrown).toBe(true);
    const dropped = ctrl.getCrownPosition();
    const dropTunnels = getMountainTunnelsForSector(
      worldToSectorCoord(dropped[0]),
      worldToSectorCoord(dropped[2]),
      seed,
    );
    expect(isPointInMountainTunnel(dropped[0], dropped[2], dropTunnels, seed, 0)).toBe(false);
    expect(isChasmAt(dropped[0], dropped[2], seed)).toBe(false);
  });

  it('runs MatchHud briefings, 3-2-1-GO countdown, live Crown distance (never hardcoded 140M), and 3D waypoint projection cleanly in headless Node', () => {
    const hud = new MatchHud(null);
    const ctrl = new MatchModeController(
      42019,
      { mode: 'prism_crown', seed: 42019 },
      { preferredOrigin: { x: 0, z: 8 }, preferredForward: { x: 0, z: -1 } },
    );
    const snap = ctrl.exportSnapshot();
    const crown = snap.prismCrown!;

    hud.triggerBriefing('prism_crown');
    expect(hud.getActiveBriefing()?.countdownLabel).toBe('3');

    const camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.5, 1000);
    camera.position.set(0, 12, 8);
    camera.lookAt(0, 10, -100);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const realDist = Math.round(Math.hypot(crown.x - 0, crown.y - 12, crown.z - 8));
    expect(realDist).not.toBe(140);

    hud.update({
      visible: true,
      telemetryOpen: false,
      snapshot: snap,
      localPilotId: 1,
      dt: 0,
      playerPos: { x: 0, y: 12, z: 8 },
      objectiveWaypoint: {
        id: 'prism_crown_unclaimed',
        label: `PRISM CROWN · ${realDist}M`,
        accent: '#ffbe2e',
        worldX: crown.x,
        worldY: crown.y + 2.4,
        worldZ: crown.z,
        distanceM: realDist,
        icon: 'diamond',
      },
      camera,
      viewportW: 1280,
      viewportH: 720,
    });

    // Live computed distance shown — never hardcoded 140M!
    const html = hud.getLastRenderedPanelHtml();
    expect(html).toContain(`UNCLAIMED · ${realDist}M`);
    expect(html).not.toContain('UNCLAIMED · 140M');

    // On-screen 3D projection lands near horizontal center of 1280x720 viewport
    const wp = hud.getLastProjectedWaypoint();
    expect(wp).not.toBeNull();
    expect(wp!.offScreen).toBe(false);
    expect(wp!.screenX).toBeGreaterThan(500);
    expect(wp!.screenX).toBeLessThan(780);

    // Behind-camera target clamps cleanly to padded screen edge with offScreen = true
    const behindWp = projectMatchObjectiveWaypoint(
      {
        id: 'behind_test',
        label: 'BEHIND · 80M',
        accent: '#ffbe2e',
        worldX: 0,
        worldY: 12,
        worldZ: 90,
        distanceM: 80,
      },
      camera,
      1280,
      720,
    );
    expect(behindWp.offScreen).toBe(true);
    expect(behindWp.screenX).toBeGreaterThanOrEqual(60);
    expect(behindWp.screenX).toBeLessThanOrEqual(1220);

    // Advance countdown through 2 -> 1 -> GO! -> auto-dismiss
    for (let i = 0; i < 6; i++) hud.update({ visible: true, telemetryOpen: false, snapshot: snap, localPilotId: 1, dt: 0.2 });
    expect(hud.getActiveBriefing()?.countdownLabel).toBe('2');
    for (let i = 0; i < 6; i++) hud.update({ visible: true, telemetryOpen: false, snapshot: snap, localPilotId: 1, dt: 0.2 });
    expect(hud.getActiveBriefing()?.countdownLabel).toBe('1');
    for (let i = 0; i < 6; i++) hud.update({ visible: true, telemetryOpen: false, snapshot: snap, localPilotId: 1, dt: 0.2 });
    expect(hud.getActiveBriefing()?.countdownLabel).toBe('GO!');
    for (let i = 0; i < 6; i++) hud.update({ visible: true, telemetryOpen: false, snapshot: snap, localPilotId: 1, dt: 0.2 });
    expect(hud.getActiveBriefing()).toBeNull();

    hud.dispose();
  });
});

describe('Match Mode Victory Quanta Rewards', () => {
  it('awards +180 Q for 1st, +90 Q for 2nd, +45 Q for 3rd+/finished, and 0 Q when incomplete', () => {
    expect(MATCH_REWARD_FIRST_QUANTA).toBe(180);
    expect(MATCH_REWARD_SECOND_QUANTA).toBe(90);
    expect(MATCH_REWARD_PARTICIPATION_QUANTA).toBe(45);

    const first = computeMatchQuantaReward(1, true);
    expect(first.quanta).toBe(180);
    expect(first.label).toContain('180 Q');

    const second = computeMatchQuantaReward(2, true);
    expect(second.quanta).toBe(90);
    expect(second.label).toContain('90 Q');

    const third = computeMatchQuantaReward(3, true);
    expect(third.quanta).toBe(45);
    expect(third.label).toContain('45 Q');

    const fourth = computeMatchQuantaReward(4, true);
    expect(fourth.quanta).toBe(45);

    const incomplete = computeMatchQuantaReward(1, false);
    expect(incomplete.quanta).toBe(0);
    expect(incomplete.label).toContain('0 Q');
  });
});
