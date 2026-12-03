import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, AiPilotSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FactionSystem,
  getProtectedFactionsForAllegiance,
} from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  AI_DIFFICULTY_PROFILES,
  ARENA_HALF_EXTENT_BY_SIZE,
  COMPETITIVE_ARENA_CEILING_AGL,
  CTF_FLAG_CARRIER_MAX_AGL,
  CTF_FLAG_CARRIER_SPEED_MULT,
  MatchModeController,
  MatchModeVisuals,
  POSE_FLAG_CARRYING_FLAG,
  decodePosePacket,
  defaultCoalitionRoomRules,
  encodePosePacket,
  getAiDifficultyProfile,
  resolveCoalitionAiBackfillPlan,
  resolveFurthestSafeArenaSpawn,
  sanitizeCoalitionRoomRules,
  type MatchPilotInput,
  type PosePacket,
} from '../src/net/index.ts';
import {
  BeamCutterSystem,
  CameraRig,
  CycleController,
  EnergyPool,
  resolveSpectatorOrbitCameraPose,
  type PlayerInputState,
  type SpectatorOrbitCameraOut,
  type WorldQuery,
} from '../src/player/index.ts';
import {
  CANONICAL_SHADER_IDS,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';
import {
  GRID_PERIMETER_BARRIER_EXTENT,
  PerimeterBarrierSystem,
  SectorManager,
  buildOverheadArenaCeilingGeometry,
  computeArenaCeilingWorldY,
  createMoveEntityResult,
  createStepProjectileResult,
  evalBaseTerrainHeight,
  isPointInMountainTunnel,
  isPointInsideTunnelBore,
  moveEntity,
  stepProjectile,
  type ProjectileWorldHost,
  type SolidWorldMotionHost,
} from '../src/world/index.ts';

function makeInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    ...overrides,
  };
}

function flatWorldQuery(
  opts: { activePerimeterExtent?: number; overheadCeilingAgl?: number | null } = {},
): WorldQuery {
  return {
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'canyon',
      slope: 0,
      biomeId: 'origami_reach',
    }),
    resolveHorizontalCollision: () => null,
    sampleCeiling: () => null,
    raycast: () => null,
    getActivePerimeterExtent: () => opts.activePerimeterExtent ?? GRID_PERIMETER_BARRIER_EXTENT,
    getOverheadCeilingAgl: () => opts.overheadCeilingAgl ?? null,
  };
}

function createArenaMotionHost(
  activeExtent: number,
  overheadCeilingAgl: number | null,
): SolidWorldMotionHost & ProjectileWorldHost {
  return {
    seed: 42019,
    raycastSolidInto: () => false,
    raycastSolidDistance: () => -1,
    resolveHorizontalCollision: () => null,
    sampleCeiling: () => null,
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'canyon',
      slope: 0,
      biomeId: 'origami_reach',
    }),
    raycast: () => null,
    getActivePerimeterExtent: () => activeExtent,
    getOverheadCeilingAgl: () => overheadCeilingAgl,
  };
}

function mkPilot(
  pilotId: number,
  x: number,
  z: number,
  factionId: 'weavers' | 'archivists' | 'architects' | 'reclaimers',
  opts: { isAi?: boolean; name?: string } = {},
): MatchPilotInput {
  return {
    pilotId,
    name: opts.name ?? `P-${pilotId}`,
    isAi: opts.isAi ?? false,
    x,
    y: 4,
    z,
    speed: 26,
    formId: 'cycle',
    factionId,
  };
}

describe('Glow v0.043 — Capture the Flag (CTF) Rules & Heavy Carrier Physics', () => {
  it('enforces opponents-only pickup, NO friendly touch-return, drop on death/disconnect, and zero-deadlock capture scoring', () => {
    const ctrl = new MatchModeController(42019);
    ctrl.startMode(
      {
        mode: 'capture_the_flag',
        rules: {
          arenaSize: 'medium',
          scoreLimit: 3,
          combatRule: 'coalition_pvp',
          aiDifficulty: 'veteran',
        },
      },
      { sampleGroundY: () => 0 },
    );

    const init = ctrl.exportSnapshot();
    expect(init.mode).toBe('capture_the_flag');
    expect(init.war.arenaHalfExtent).toBe(ARENA_HALF_EXTENT_BY_SIZE.medium);
    expect(init.war.overheadCeilingAgl).toBe(COMPETITIVE_ARENA_CEILING_AGL);
    expect(init.war.ctf).not.toBeNull();

    const hpStand = init.war.ctf!.flags.harmonic_pact;
    const icStand = init.war.ctf!.flags.iron_concord;
    expect(hpStand.status).toBe('home');
    expect(icStand.status).toBe('home');

    // 1. Friendly pilot touching own flag at home does NOT pick it up
    const t0 = ctrl.update(0.2, {
      pilots: [mkPilot(1, hpStand.standX, hpStand.standZ, 'weavers', { name: 'WEAVER-1' })],
      sampleGroundY: () => 0,
    });
    expect(t0.ctfEvents.length).toBe(0);
    expect(ctrl.exportSnapshot().war.ctf!.flags.harmonic_pact.status).toBe('home');

    // 2. Opposing pilot (Architects / Iron Concord) picks up Harmonic Pact flag
    const t1 = ctrl.update(0.2, {
      pilots: [mkPilot(2, hpStand.standX, hpStand.standZ, 'architects', { name: 'ARCH-2' })],
      sampleGroundY: () => 0,
    });
    expect(t1.ctfEvents.some((e) => e.kind === 'picked_up' && e.flagTeam === 'harmonic_pact')).toBe(
      true,
    );
    expect(ctrl.isPilotCarryingFlag(2)).toBe(true);
    expect(ctrl.exportSnapshot().war.ctf!.flags.harmonic_pact.status).toBe('carried');

    // 3. Carrier moves to mid-field (x=0, z=40) and dies -> drops flag on field
    ctrl.update(0.1, {
      pilots: [mkPilot(2, 0, 40, 'architects', { name: 'ARCH-2' })],
      sampleGroundY: () => 0,
    });
    const death = ctrl.recordPilotDeath(2, {
      position: { x: 0, y: 2, z: 40 },
      name: 'ARCH-2',
      factionId: 'architects',
      sampleGroundY: () => 0,
    });
    expect(death.droppedFlag?.kind).toBe('dropped');
    expect(ctrl.isPilotCarryingFlag(2)).toBe(false);
    const droppedFlag = ctrl.exportSnapshot().war.ctf!.flags.harmonic_pact;
    expect(droppedFlag.status).toBe('dropped');
    expect(droppedFlag.x).toBeCloseTo(0, 2);
    expect(droppedFlag.z).toBeCloseTo(40, 2);

    // 4. NO putting back: Friendly Harmonic Pact pilot touching dropped Harmonic flag leaves it dropped!
    const t2 = ctrl.update(0.2, {
      pilots: [mkPilot(1, 0, 40, 'weavers', { name: 'WEAVER-1' })],
      sampleGroundY: () => 0,
    });
    expect(t2.ctfEvents.length).toBe(0);
    expect(ctrl.exportSnapshot().war.ctf!.flags.harmonic_pact.status).toBe('dropped');

    // 5. Another opponent (Reclaimers / Iron Concord) scoops the dropped flag, and disconnects -> drops again!
    ctrl.update(0.2, {
      pilots: [mkPilot(3, 0, 40, 'reclaimers', { name: 'REC-3' })],
      sampleGroundY: () => 0,
    });
    expect(ctrl.isPilotCarryingFlag(3)).toBe(true);
    const dcDrop = ctrl.handlePilotDisconnected(3, { x: 25, y: 0, z: 10 }, () => 0);
    expect(dcDrop?.kind).toBe('dropped');
    expect(ctrl.isPilotCarryingFlag(3)).toBe(false);
    expect(ctrl.exportSnapshot().war.ctf!.flags.harmonic_pact.status).toBe('dropped');

    // 6. Zero-deadlock scoring: Harmonic Pact pilot carries Iron Concord flag to Harmonic stand
    // EVEN WHILE Harmonic Pact's own flag is still dropped out on the field!
    ctrl.update(0.2, {
      pilots: [mkPilot(1, icStand.standX, icStand.standZ, 'weavers', { name: 'WEAVER-1' })],
      sampleGroundY: () => 0,
    });
    expect(ctrl.isPilotCarryingFlag(1)).toBe(true);
    const scoreTick = ctrl.update(0.2, {
      pilots: [mkPilot(1, hpStand.standX, hpStand.standZ, 'weavers', { name: 'WEAVER-1' })],
      sampleGroundY: () => 0,
    });
    expect(scoreTick.ctfEvents.some((e) => e.kind === 'captured' && e.flagTeam === 'iron_concord')).toBe(
      true,
    );
    const postScore = ctrl.exportSnapshot().war.ctf!;
    expect(postScore.captures.harmonic_pact).toBe(1);
    expect(postScore.flags.iron_concord.status).toBe('home');
    expect(postScore.flags.harmonic_pact.status).toBe('dropped');

    // 7. Two more captures reach scoreLimit === 3 and trigger immediate coalition victory!
    for (let cap = 2; cap <= 3; cap++) {
      ctrl.update(0.2, {
        pilots: [mkPilot(1, icStand.standX, icStand.standZ, 'weavers', { name: 'WEAVER-1' })],
        sampleGroundY: () => 0,
      });
      const res = ctrl.update(0.2, {
        pilots: [mkPilot(1, hpStand.standX, hpStand.standZ, 'weavers', { name: 'WEAVER-1' })],
        sampleGroundY: () => 0,
      });
      if (cap === 3) {
        expect(res.victoryTriggered).toBe(true);
      }
    }
    const endSnap = ctrl.exportSnapshot();
    expect(endSnap.phase).toBe('victory');
    expect(endSnap.winnerId).toBe('harmonic_pact');
    expect(endSnap.victoryReason).toBe('ctf_cap_limit');
  });

  it('enforces -40% speed penalty (0.60x cruise & boost) and 30m AGL cap on flying CTF carriers + 65m arena ceiling', () => {
    const arenaWorld = flatWorldQuery({ activePerimeterExtent: 600, overheadCeilingAgl: 65 });
    // 1. Ground cycle cruise & boost speed: carrying flag === 0.60x speed
    const freeCtrl = new CycleController();
    const flagCtrl = new CycleController();
    flagCtrl.setFlagCarrierState(true);
    expect(flagCtrl.isCarryingFlag).toBe(true);
    expect(flagCtrl.getFlagSpeedMultiplier()).toBeCloseTo(CTF_FLAG_CARRIER_SPEED_MULT, 5);

    const cruiseInput = makeInput({ forward: true, boost: false });
    for (let i = 0; i < 120; i++) {
      freeCtrl.update(1 / 60, cruiseInput, arenaWorld);
      flagCtrl.update(1 / 60, cruiseInput, arenaWorld);
    }
    expect(flagCtrl.getState().speed / freeCtrl.getState().speed).toBeCloseTo(0.6, 1);

    const boostInput = makeInput({ forward: true, boost: true });
    for (let i = 0; i < 120; i++) {
      freeCtrl.update(1 / 60, boostInput, arenaWorld);
      flagCtrl.update(1 / 60, boostInput, arenaWorld);
    }
    expect(flagCtrl.getState().speed / freeCtrl.getState().speed).toBeCloseTo(0.6, 1);

    // 2. Hover-Prism & Delta-Wing flyer altitude caps:
    //    - Non-carrier in competitive arena: capped at 65m AGL
    //    - Flag carrier: capped at 30m AGL
    for (const formId of ['hover_prism', 'delta_wing'] as const) {
      const flyerFree = new CycleController();
      expect(flyerFree.tryMorph(formId, arenaWorld, { free: true }).ok).toBe(true);
      flyerFree.setArenaOverheadCeilingAgl(COMPETITIVE_ARENA_CEILING_AGL);

      const flyerFlag = new CycleController();
      expect(flyerFlag.tryMorph(formId, arenaWorld, { free: true }).ok).toBe(true);
      flyerFlag.setArenaOverheadCeilingAgl(COMPETITIVE_ARENA_CEILING_AGL);
      flyerFlag.setFlagCarrierState(true);

      const climbInput = makeInput({
        forward: true,
        jump: true,
        cameraPitch: 0.65,
      });
      for (let i = 0; i < 360; i++) {
        flyerFree.update(1 / 60, climbInput, arenaWorld);
        flyerFlag.update(1 / 60, climbInput, arenaWorld);
      }
      expect(flyerFree.getState().position.y).toBeLessThanOrEqual(COMPETITIVE_ARENA_CEILING_AGL + 0.5);
      expect(flyerFlag.getState().position.y).toBeLessThanOrEqual(CTF_FLAG_CARRIER_MAX_AGL + 0.5);
    }
  });
});

describe('Glow v0.043 — Limited-Lives Stock Tournament (FFA & 2v2 Teams)', () => {
  it('decrements lives, eliminates at 0 lives, and crowns last contender in FFA and last coalition in 2v2 Teams', () => {
    // 1. Free-For-All with 3 lives
    const ffa = new MatchModeController(42019);
    ffa.startMode({
      mode: 'stock_tournament',
      rules: {
        combatRule: 'free_for_all',
        stockLives: 3,
        arenaSize: 'small',
      },
    });
    ffa.update(0.1, {
      pilots: [
        mkPilot(1, -40, 0, 'weavers', { name: 'ALPHA' }),
        mkPilot(2, 40, 0, 'architects', { name: 'BETA' }),
      ],
    });
    expect(ffa.exportSnapshot().war.tournament?.stockLives).toBe(3);
    expect(ffa.exportSnapshot().war.tournament?.alivePilots).toBe(2);

    // Pilot 2 dies 3 times -> eliminated -> Pilot 1 wins!
    expect(ffa.recordPilotDeath(2, { name: 'BETA', factionId: 'architects' }).elimination).toBeNull();
    expect(ffa.recordPilotDeath(2, { name: 'BETA', factionId: 'architects' }).elimination).toBeNull();
    const finalDeath = ffa.recordPilotDeath(2, { name: 'BETA', factionId: 'architects' });
    expect(finalDeath.elimination?.pilotId).toBe(2);
    expect(finalDeath.victoryTriggered).toBe(true);
    expect(ffa.isPilotEliminated(2)).toBe(true);
    expect(ffa.isPilotEliminated(1)).toBe(false);
    expect(ffa.exportSnapshot().phase).toBe('victory');
    expect(ffa.exportSnapshot().victoryReason).toBe('last_standing');

    // 2. Coalition 2v2 Teams with 5 lives
    const team = new MatchModeController(42019);
    team.startMode({
      mode: 'stock_tournament',
      rules: {
        combatRule: 'coalition_pvp',
        stockLives: 5,
        arenaSize: 'medium',
      },
    });
    team.update(0.1, {
      pilots: [
        mkPilot(1, -60, 0, 'weavers', { name: 'HP-1' }),
        mkPilot(2, -40, 20, 'archivists', { name: 'HP-2' }),
        mkPilot(3, 60, 0, 'architects', { name: 'IC-1' }),
        mkPilot(4, 40, -20, 'reclaimers', { name: 'IC-2' }),
      ],
    });
    // Eliminating only IC-1 does NOT end the match while IC-2 still has lives
    for (let i = 0; i < 5; i++) {
      const res = team.recordPilotDeath(3, { name: 'IC-1', factionId: 'architects' });
      expect(res.victoryTriggered).toBe(false);
    }
    expect(team.isPilotEliminated(3)).toBe(true);
    expect(team.exportSnapshot().phase).toBe('active');

    // Eliminating IC-2 ends the match with Harmonic Pact victory!
    let teamWin = false;
    for (let i = 0; i < 5; i++) {
      teamWin = team.recordPilotDeath(4, { name: 'IC-2', factionId: 'reclaimers' }).victoryTriggered;
    }
    expect(teamWin).toBe(true);
    expect(team.exportSnapshot().winnerId).toBe('harmonic_pact');
  });
});

describe('Glow v0.043 — Dynamic Arena Barrier, Overhead Ceiling, Ground Camera Pitch & Furthest-Safe Respawn', () => {
  it('shrinks PerimeterBarrierSystem + pre-allocated Overhead Ceiling cleanly on 4 canonical shaders and enforces shrunk moveEntity/stepProjectile bounds', () => {
    const geom = buildOverheadArenaCeilingGeometry(600, COMPETITIVE_ARENA_CEILING_AGL);
    const report = auditGeometry(geom, { maxTriangles: 4_000, requireTronAttributes: false });
    expect(report.ok, report.issues.join('; ')).toBe(true);
    geom.dispose();

    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial({
      registry: defaultShaderRegistry,
      side: THREE.DoubleSide,
    });
    const barrier = new PerimeterBarrierSystem({
      seed: 42019,
      surfaceMaterial: surfaceMat,
    });
    scene.add(barrier.group);

    // Shrink to Small Arena (300m) with 65m AGL ceiling
    barrier.setActiveHalfExtent(300, COMPETITIVE_ARENA_CEILING_AGL, 0);
    barrier.update(new THREE.Vector3(0, 12, -260), 1.0);
    const smallState = barrier.getState();
    expect(smallState.extent).toBe(300);
    expect(smallState.overheadCeilingAgl).toBe(COMPETITIVE_ARENA_CEILING_AGL);
    expect(smallState.overheadCeilingVisible).toBe(true);
    expect(smallState.visibleSides).toBeGreaterThanOrEqual(1);

    // Restore to full open-world ±1600m without ceiling
    barrier.setActiveHalfExtent(GRID_PERIMETER_BARRIER_EXTENT, null, 0);
    barrier.update(new THREE.Vector3(0, 12, 0), 2.0);
    const fullState = barrier.getState();
    expect(fullState.extent).toBe(GRID_PERIMETER_BARRIER_EXTENT);
    expect(fullState.overheadCeilingVisible).toBe(false);

    // Strictly 4 canonical shaders!
    expect(defaultShaderRegistry.count).toBe(CANONICAL_SHADER_IDS.length);

    // Verify moveEntity & stepProjectile honor shrunk ±300m extent and 65m overhead ceiling
    const host = createArenaMotionHost(300, COMPETITIVE_ARENA_CEILING_AGL);
    const moveRes = createMoveEntityResult();
    const wallPos = new THREE.Vector3(295, 10, 0);
    moveEntity(
      host,
      wallPos,
      new THREE.Vector3(25, 0, 0),
      { radius: 2, headClearance: 1.5, minGroundClearance: 1.5, maxCeilingDrop: true },
      moveRes,
    );
    expect(moveRes.hitWall).toBe(true);
    expect(wallPos.x).toBeLessThanOrEqual(300);

    const ceilRes = createMoveEntityResult();
    const ceilPos = new THREE.Vector3(0, 62, 0);
    moveEntity(
      host,
      ceilPos,
      new THREE.Vector3(0, 15, 0),
      { radius: 2, headClearance: 1.5, minGroundClearance: 1.5, maxCeilingDrop: true },
      ceilRes,
    );
    expect(ceilRes.hitCeiling).toBe(true);
    expect(ceilPos.y).toBeLessThanOrEqual(
      evalBaseTerrainHeight(0, 0, 42019) + COMPETITIVE_ARENA_CEILING_AGL,
    );

    const projRes = createStepProjectileResult();
    stepProjectile(
      host,
      new THREE.Vector3(290, 12, 0),
      new THREE.Vector3(330, 12, 0),
      { checkDestructibles: true },
      projRes,
    );
    expect(projRes.hitWorld).toBe(true);
    expect(projRes.hitPoint.x).toBeCloseTo(300, 3);
    expect(projRes.hitNormal.x).toBeCloseTo(-1, 4);

    barrier.dispose();
    surfaceMat.dispose();
  });

  it('raises ground vehicle upward camera look pitch to +1.15 rad (+66 deg) to eliminate anti-air blind cones', () => {
    const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.25, 2500);
    const rig = new CameraRig(cam);
    rig.setActiveForm('cycle');
    rig.applyPitchRadians(2.0);
    expect(rig.pitchOffset).toBeCloseTo(1.15, 3);

    rig.setActiveForm('siege_monolith');
    rig.applyPitchRadians(2.0);
    expect(rig.pitchOffset).toBeCloseTo(1.15, 3);

    // Flyers retain their +0.72 rad flight pitch cap
    rig.setActiveForm('delta_wing');
    rig.applyPitchRadians(2.0);
    expect(rig.pitchOffset).toBeCloseTo(0.72, 3);
  });

  it('picks the max-min furthest-safe respawn well inside ±(arenaHalfExtent - 36m) away from opposing pilots', () => {
    const enemies = [
      { x: -180, z: -180 },
      { x: -120, z: 140 },
      { x: -40, z: -160 },
    ];
    const spawn = resolveFurthestSafeArenaSpawn({
      arenaHalfExtent: 300,
      seed: 42019,
      enemies,
      avoidPoints: [{ x: -186, z: 0 }],
      sampleGroundY: () => 4,
    });
    expect(Math.abs(spawn.x)).toBeLessThanOrEqual(300 - 36 + 0.1);
    expect(Math.abs(spawn.z)).toBeLessThanOrEqual(300 - 36 + 0.1);
    // All enemies are in the western half -> spawn must land safely in the eastern half!
    expect(spawn.x).toBeGreaterThan(50);
    expect(spawn.minEnemyDist).toBeGreaterThan(200);
  });
});

describe('Glow v0.043 — Pure Neutral Ground, Warden Retaliation & AI-Replaceable Difficulty Slots', () => {
  it('suppresses faction Relay Gate armies in competitive arenas and scales Neutral Peacekeeper Wardens (2/4/6)', () => {
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial({
      registry: defaultShaderRegistry,
      side: THREE.DoubleSide,
    });
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial: surfaceMat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    sectorManager.warmupAround(0, 0, 1);

    const destruction = new DestructionSystem({ scene, sectorManager, surfaceMaterial: surfaceMat });
    const factionSystem = new FactionSystem();
    factionSystem.setAllegiance('weavers');
    const quanta = new QuantaSystem({ scene, surfaceMaterial: surfaceMat });
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem: quanta,
      surfaceMaterial: surfaceMat,
    });

    const playerPos = new THREE.Vector3(0, 6, 40);

    // Small (2), Medium (4), Large (6) Neutral Wardens with 0 faction NPCs
    actorSystem.setCompetitiveArenaMode(true, ARENA_HALF_EXTENT_BY_SIZE.small);
    actorSystem.update(0.05, 0.1, playerPos, true);
    expect(actorSystem.getStats().peacekeepers).toBe(2);
    expect(actorSystem.getStats().enforcers + actorSystem.getStats().interceptors).toBe(0);

    actorSystem.setCompetitiveArenaMode(true, ARENA_HALF_EXTENT_BY_SIZE.medium);
    actorSystem.update(0.05, 0.2, playerPos, true);
    expect(actorSystem.getStats().peacekeepers).toBe(4);
    expect(actorSystem.getStats().enforcers + actorSystem.getStats().interceptors).toBe(0);

    actorSystem.setCompetitiveArenaMode(true, ARENA_HALF_EXTENT_BY_SIZE.large);
    actorSystem.update(0.05, 0.3, playerPos, true);
    expect(actorSystem.getStats().peacekeepers).toBe(6);
    expect(actorSystem.getStats().enforcers + actorSystem.getStats().interceptors).toBe(0);

    actorSystem.dispose();
    quanta.dispose();
    destruction.dispose();
    sectorManager.dispose();
    surfaceMat.dispose();
  });

  it('triggers Neutral Peacekeeper Warden Bounty on 2+ consecutive kills OR direct Warden provocation and clears on death/cooldown', () => {
    const ctrl = new MatchModeController(42019);
    ctrl.startMode({
      mode: 'stock_tournament',
      rules: { stockLives: 5, arenaSize: 'medium' },
    });

    // 1st kill: calm, no bounty yet
    ctrl.recordCombatKill('weavers', 10);
    expect(ctrl.hasActiveWardenBounty(10)).toBe(false);

    // 2nd consecutive kill: RAMPAGE -> Warden Bounty activates!
    ctrl.recordCombatKill('weavers', 10);
    expect(ctrl.hasActiveWardenBounty(10)).toBe(true);
    expect(ctrl.exportSnapshot().war.wardenBounties?.[0]?.reason).toBe('rampage');

    // Victim death clears bounty immediately
    ctrl.recordPilotDeath(10, { factionId: 'weavers' });
    expect(ctrl.hasActiveWardenBounty(10)).toBe(false);

    // Direct Warden provocation activates bounty immediately and cools down after 18s
    const provoked = ctrl.recordWardenProvocation(20, { name: 'PROVOKER', factionId: 'architects' });
    expect(provoked?.reason).toBe('provoked');
    expect(ctrl.hasActiveWardenBounty(20)).toBe(true);

    // Advance 19s -> cooldown expires cleanly
    for (let i = 0; i < 95; i++) {
      ctrl.update(0.2, { pilots: [] });
    }
    expect(ctrl.hasActiveWardenBounty(20)).toBe(false);
  });

  it('supports AI-replaceable slots across 1-8 humans, 5-tier AI difficulty scaling, and carryingFlag pose/visual roundtrip', () => {
    // 1. AI-replaceable slots: as humans join/leave, AI seamlessly fills remaining slots up to target roster!
    const threeHumansFull = resolveCoalitionAiBackfillPlan(
      'full_war',
      ['weavers', 'architects', 'reclaimers'],
      'coalition_pvp',
    );
    const sixHumansFull = resolveCoalitionAiBackfillPlan(
      'full_war',
      ['weavers', 'archivists', 'weavers', 'architects', 'reclaimers', 'architects'],
      'coalition_pvp',
    );
    const eightHumansFull = resolveCoalitionAiBackfillPlan(
      'full_war',
      ['weavers', 'archivists', 'weavers', 'archivists', 'architects', 'reclaimers', 'architects', 'reclaimers'],
      'coalition_pvp',
    );
    expect(3 + threeHumansFull.length).toBe(8);
    expect(6 + sixHumansFull.length).toBe(8);
    expect(eightHumansFull.length).toBe(0);

    // Skirmish (4 total combatants): 2 humans -> 2 AI; 4 humans -> 0 AI
    const twoHumansSkirmish = resolveCoalitionAiBackfillPlan(
      'skirmish',
      ['weavers', 'architects'],
      'coalition_pvp',
    );
    expect(twoHumansSkirmish.length).toBe(2);

    // 2. 5-tier AI difficulty profiles monotonically scale combat accuracy & fire cadence
    const zen = getAiDifficultyProfile('zen');
    const standard = getAiDifficultyProfile('standard');
    const apex = getAiDifficultyProfile('apex');
    expect(Object.keys(AI_DIFFICULTY_PROFILES)).toEqual([
      'zen',
      'calm',
      'standard',
      'veteran',
      'apex',
    ]);
    expect(zen.accuracyMult).toBeLessThan(standard.accuracyMult);
    expect(standard.accuracyMult).toBeLessThan(apex.accuracyMult);
    expect(zen.fireCooldownMult).toBeGreaterThan(apex.fireCooldownMult);
    expect(zen.reactionSec).toBeGreaterThan(apex.reactionSec);

    // Sanitizer preserves valid competitive fields & clamps invalid ones cleanly
    const ctfRules = sanitizeCoalitionRoomRules({
      ...defaultCoalitionRoomRules('capture_the_flag'),
      arenaSize: 'large',
      scoreLimit: 5,
      aiDifficulty: 'apex',
    });
    expect(ctfRules.arenaSize).toBe('large');
    expect(ctfRules.scoreLimit).toBe(5);
    expect(ctfRules.aiDifficulty).toBe('apex');

    const tournRules = sanitizeCoalitionRoomRules({
      ...defaultCoalitionRoomRules('stock_tournament'),
      arenaSize: 'small',
      stockLives: 7,
      aiDifficulty: 'veteran',
    });
    expect(tournRules.arenaSize).toBe('small');
    expect(tournRules.stockLives).toBe(7);
    expect(tournRules.aiDifficulty).toBe('veteran');

    // 3. PosePacket carryingFlag bit roundtrip
    const pose: PosePacket = {
      formId: 'hover_prism',
      boosting: false,
      grounded: false,
      firingBeam: false,
      abyssSlingshotActive: false,
      isGameOver: false,
      hasCrown: false,
      carryingFlag: true,
      integrityPct: 88,
      x: 12,
      y: 18,
      z: -34,
      vx: 4,
      vy: 0,
      vz: -10,
      yaw: 0.4,
      pitchAngle: 0.1,
      bankAngle: 0,
      aimYaw: 0.4,
    };
    const encoded = encodePosePacket(pose);
    const decoded = decodePosePacket(encoded)!;
    expect(decoded.carryingFlag).toBe(true);
    expect(POSE_FLAG_CARRYING_FLAG).toBe(1 << 7);

    // 4. MatchModeVisuals + AiPilotSystem zero new shaders check
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial({
      registry: defaultShaderRegistry,
      side: THREE.DoubleSide,
    });
    const visuals = new MatchModeVisuals({ scene, surfaceMaterial: surfaceMat });
    const ctrl = new MatchModeController(42019);
    ctrl.startMode(
      { mode: 'capture_the_flag', rules: { arenaSize: 'medium' } },
      { sampleGroundY: () => 0 },
    );
    visuals.update(0.016, 1.0, ctrl.exportSnapshot(), null, 0);
    expect(defaultShaderRegistry.count).toBe(CANONICAL_SHADER_IDS.length);

    const aiSys = new AiPilotSystem(42019);
    const spawned = aiSys.applyCoalitionBackfill(threeHumansFull);
    expect(spawned.length).toBe(threeHumansFull.length);
    expect(defaultShaderRegistry.count).toBe(CANONICAL_SHADER_IDS.length);
    aiSys.applyCoalitionBackfill([]);
    visuals.dispose();
    surfaceMat.dispose();
  });
});

describe('Glow v0.044 — Live Playtest Competitive Regression Guards', () => {
  it('clears reassembly immediately on Stock Tournament elimination, blocks Beam Cutter when combatBlocked, and aligns visual/physical overhead ceiling over hills', () => {
    const energy = new EnergyPool();
    const ctrl = new CycleController({
      energyPool: energy,
      mode: 'normal',
      allegianceFaction: 'weavers',
      spawnPosition: new THREE.Vector3(0, 2, 0),
    });

    // Lethal damage enters reassembly in normal mode -> cancelReassemblyForSpectator clears it immediately!
    ctrl.applyDamage(999);
    expect(ctrl.isReassembling).toBe(true);
    expect(ctrl.getState().reassembling).toBe(true);

    ctrl.cancelReassemblyForSpectator();
    expect(ctrl.isReassembling).toBe(false);
    expect(ctrl.getState().reassembling).toBe(false);
    expect(ctrl.getState().speed).toBe(0);

    // BeamCutterSystem.setCombatBlocked(true) guarantees 0 firing and 0 energy drain while eliminated/reassembling
    const beam = new BeamCutterSystem({ energyPool: energy });
    beam.setCombatBlocked(true);
    const beforeEnergy = energy.energy;
    const beamRes = beam.update(
      0.03,
      true,
      new THREE.Vector3(0, 4, 0),
      new THREE.Vector3(0, 4, 0),
      new THREE.Vector3(0, 0, -1),
      flatWorldQuery(),
      new THREE.Vector3(0, 6, 8),
      1.0,
    );
    expect(beamRes.active).toBe(false);
    expect(beamRes.damageApplied).toBe(0);
    expect(energy.energy).toBe(beforeEnergy);
    beam.dispose();

    // Unified visual & physical overhead ceiling world Y prevents flyers rising above the visual plane over hills
    const ceilingY = computeArenaCeilingWorldY(300, COMPETITIVE_ARENA_CEILING_AGL, 42019, () => 25);
    expect(ceilingY).toBeGreaterThanOrEqual(25 + COMPETITIVE_ARENA_CEILING_AGL);

    const flyer = new CycleController({
      energyPool: new EnergyPool(),
      mode: 'normal',
      allegianceFaction: 'weavers',
      spawnPosition: new THREE.Vector3(0, 28, 0),
    });
    const baseFlat = flatWorldQuery();
    const hillyWorld: WorldQuery = {
      ...baseFlat,
      sampleSurface: (x, z, referenceY, maxStepUp) => ({
        ...baseFlat.sampleSurface(x, z, referenceY, maxStepUp),
        height: 28,
      }),
    };
    flyer.tryMorph('delta_wing', hillyWorld, { free: true });
    flyer.setArenaOverheadCeilingAgl(COMPETITIVE_ARENA_CEILING_AGL);
    flyer.setArenaOverheadCeilingWorldY(ceilingY);
    for (let i = 0; i < 240; i++) {
      flyer.update(0.05, makeInput({ forward: true, jump: true }), hillyWorld);
    }
    expect(flyer.position.y).toBeLessThanOrEqual(ceilingY + 0.05);
  });

  it('allows ALL 4 factions (including Harmonic Pact weavers & archivists) to damage Neutral Peacekeeper Wardens with friendlyFireBlocked === false and trigger onWardenProvoked', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial({
      registry: defaultShaderRegistry,
      side: THREE.DoubleSide,
    });
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    sectorManager.warmupAround(0, 0, 1);

    const destruction = new DestructionSystem({ scene, sectorManager, surfaceMaterial: mat });
    const factionSystem = new FactionSystem();
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const provokedCalls: Array<{ pilotId: number | null; source: string }> = [];
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      onWardenProvoked: (pilotId, source) => {
        provokedCalls.push({ pilotId, source });
      },
    });
    actorSystem.setCompetitiveArenaMode(true, ARENA_HALF_EXTENT_BY_SIZE.small);
    actorSystem.update(0.05, 0.1, new THREE.Vector3(0, 6, 30), true);

    const warden = actorSystem.getMapActors().find((a) => a.role === 'peacekeeper');
    expect(warden).toBeDefined();

    for (let i = 0; i < ALL_FACTION_IDS.length; i++) {
      const fid = ALL_FACTION_IDS[i]!;
      factionSystem.setAllegiance(fid);
      actorSystem.setProtectedFactions(getProtectedFactionsForAllegiance(fid));

      const beforeCount = provokedCalls.length;
      const beforeHp = actorSystem.getActorSnapshot(warden!.id)?.hp ?? 999;
      const res = actorSystem.damageActor(warden!.id, 25, {
        source: 'player',
        attackerPilotId: 100 + i,
      });
      expect(res.handled, `${fid} shot on Neutral Warden must register`).toBe(true);
      expect(res.friendlyFireBlocked, `${fid} must NEVER trigger friendlyFireBlocked on Warden`).toBe(false);
      expect(res.remainingHp).toBeLessThan(beforeHp);
      expect(provokedCalls.length).toBe(beforeCount + 1);
      expect(provokedCalls[provokedCalls.length - 1]!.pilotId).toBe(100 + i);
    }

    actorSystem.dispose();
    quanta.dispose();
    destruction.dispose();
    sectorManager.dispose();
    mat.dispose();
  });

  it('skips eliminated pilots in spectator orbit camera, falls back to arena center, and raycast-clamps away from walls with 2.5m cushion', () => {
    const out: SpectatorOrbitCameraOut = {
      focus: new THREE.Vector3(),
      cameraPos: new THREE.Vector3(),
      targetPilotId: null,
      clampedBySolid: false,
    };

    const eliminatedSet = new Set<number>([101]);
    // Pilot 101 is eliminated, Pilot 102 is alive -> must pick 102 and clamp against wall at 18m!
    resolveSpectatorOrbitCameraPose(
      {
        pilots: [
          { playerId: 101, x: -90, y: 8, z: -90 },
          { playerId: 102, x: 45, y: 10, z: 30 },
        ],
        isPilotEliminated: (pid) => eliminatedSet.has(pid),
        elapsedSec: 2.0,
        sampleGroundY: () => 4,
        raycastSolidInto: (_origin, _dir, _maxDist, hitOut) => {
          hitOut.distance = 18.0;
          hitOut.nx = 0;
          hitOut.ny = 0;
          hitOut.nz = 1;
          return true;
        },
        orbitRadius: 44,
        orbitHeight: 24,
        safetyCushion: 2.5,
      },
      out,
    );
    expect(out.targetPilotId).toBe(102);
    expect(out.focus.x).toBe(45);
    expect(out.focus.z).toBe(30);
    expect(out.clampedBySolid).toBe(true);
    const clampedDist = out.cameraPos.distanceTo(out.focus);
    expect(clampedDist).toBeCloseTo(15.5, 1);

    // When ALL pilots are eliminated -> falls back to arena center (0, groundY + 14, 0)
    eliminatedSet.add(102);
    resolveSpectatorOrbitCameraPose(
      {
        pilots: [
          { playerId: 101, x: -90, y: 8, z: -90 },
          { playerId: 102, x: 45, y: 10, z: 30 },
        ],
        isPilotEliminated: (pid) => eliminatedSet.has(pid),
        elapsedSec: 2.0,
        sampleGroundY: () => 6,
        raycastSolidInto: () => false,
      },
      out,
    );
    expect(out.targetPilotId).toBeNull();
    expect(out.focus.x).toBe(0);
    expect(out.focus.y).toBe(20);
    expect(out.focus.z).toBe(0);
    expect(out.clampedBySolid).toBe(false);
  });

  it('rejects mountain tunnel bore points in resolveFurthestSafeArenaSpawn and Small-600M CTF stands', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial({
      registry: defaultShaderRegistry,
      side: THREE.DoubleSide,
    });
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    sectorManager.warmupAround(0, 0, 2);
    const tunnels = sectorManager.getTunnelsInActiveSectors();
    expect(tunnels.length).toBeGreaterThan(0);

    for (let salt = 0; salt < 8; salt++) {
      const spawn = resolveFurthestSafeArenaSpawn({
        arenaHalfExtent: ARENA_HALF_EXTENT_BY_SIZE.small,
        seed: 42019 ^ (salt * 131),
        enemies: [{ x: 160, z: 40 }],
        tunnels,
        sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
      });
      expect(
        isPointInsideTunnelBore(spawn.x, spawn.y + 0.5, spawn.z, tunnels, 42019 ^ (salt * 131)),
      ).toBeNull();
      expect(
        isPointInMountainTunnel(spawn.x, spawn.z, tunnels, 42019 ^ (salt * 131), 5),
      ).toBe(false);
    }

    // Small-600M CTF stands placed with active tunnels must also stay strictly outside tunnel bores
    const ctfCtrl = new MatchModeController(42019);
    const snap = ctfCtrl.startMode(
      { mode: 'capture_the_flag', rules: { arenaSize: 'small' } },
      {
        sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
        tunnels,
      },
    );
    const ctf = snap.war.ctf!;
    for (const flag of [ctf.flags.harmonic_pact, ctf.flags.iron_concord]) {
      expect(
        isPointInsideTunnelBore(flag.standX, flag.standY + 1.0, flag.standZ, tunnels, 42019),
      ).toBeNull();
      expect(isPointInMountainTunnel(flag.standX, flag.standZ, tunnels, 42019, 6)).toBe(false);
    }

    sectorManager.dispose();
    mat.dispose();
  });
});

