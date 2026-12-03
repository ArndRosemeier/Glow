import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AI_MORPH_HYSTERESIS_SEC,
  AI_PILOT_ROSTER,
  AI_TUNNEL_MAX_CLEARANCE_Y,
  AI_WINGMAN_DEFAULT_DURATION_SEC,
  AiPilotSystem,
} from '../src/actors/index.ts';
import {
  AI_PILOT_ID_BASE,
  MAX_AI_PILOTS,
  MatchModeController,
  RemotePlayerManager,
  isAiPilotId,
} from '../src/net/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  ABYSS_Y,
  evalBaseTerrainHeight,
  evaluateHighwayLateral,
  getMountainTunnelsForSector,
  isChasmAt,
  isPointInMountainTunnel,
  isPointInsideTunnelBore,
  worldToSectorCoord,
  type ElasticBumperMeta,
  type MegastructureMeta,
  type RelayGateSnapshot,
} from '../src/world/index.ts';

describe('AiPilotSystem deterministic roster & pool sizing', () => {
  it('supports configurable 0..6 AI pilots with deterministic IDs 10000..10005 and roster specs', () => {
    const ai = new AiPilotSystem(1337);
    expect(ai.getPilotCount()).toBe(0);
    expect(AI_PILOT_ROSTER).toHaveLength(MAX_AI_PILOTS);

    ai.setPilotCount(6, { x: 0, z: 24 }, 1337);
    expect(ai.getPilotCount()).toBe(6);

    const active = ai.getActivePilots();
    expect(active.map((p) => p.pilotId)).toEqual([10000, 10001, 10002, 10003, 10004, 10005]);
    expect(active.map((p) => p.name)).toEqual([
      'AI-VEX',
      'AI-KORA',
      'AI-NUL',
      'AI-SOL',
      'AI-KAI',
      'AI-RIFT',
    ]);
    expect(active.map((p) => p.factionId)).toEqual([
      'weavers',
      'architects',
      'reclaimers',
      'archivists',
      'weavers',
      'architects',
    ]);
    expect(active.map((p) => p.preferredFormId)).toEqual([
      'cycle',
      'hover_prism',
      'siege_monolith',
      'delta_wing',
      'cycle',
      'delta_wing',
    ]);
    for (const p of active) {
      expect(isAiPilotId(p.pilotId)).toBe(true);
      expect(p.pilotId).toBeGreaterThanOrEqual(AI_PILOT_ID_BASE);
    }

    // Clamp overflow and shrink cleanly down to 0
    ai.setPilotCount(12);
    expect(ai.getPilotCount()).toBe(6);
    ai.setPilotCount(2);
    expect(ai.getActivePilots().map((p) => p.name)).toEqual(['AI-VEX', 'AI-KORA']);
    ai.setPilotCount(0);
    expect(ai.getPilotCount()).toBe(0);
  });
});

describe('AiPilotSystem dynamic 4-form morphing & 2.4s hysteresis', () => {
  it('morphs to delta_wing for long-range frontline sprints, siege_monolith for rival gates/under-fire defense, hover_prism in megastructures, and enforces 2.4s hysteresis', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    expect(vex.activeFormId).toBe('cycle');

    // 1. Active Nexus Conduit Surge > 240m away -> fast aerial transit as delta_wing!
    const assaultCtrl = new MatchModeController(seed, { mode: 'citadel_assault', seed });
    assaultCtrl.triggerNexusSurgeNow();
    vex.x = -340;
    vex.z = 0;
    vex.y = evalBaseTerrainHeight(vex.x, vex.z, seed) + 2;

    const surgeSnap = assaultCtrl.exportSnapshot();
    const ev1 = ai.update(0.05, { seed, matchState: surgeSnap });
    expect(vex.activeFormId).toBe('delta_wing');
    expect(ev1.morphs).toHaveLength(1);
    expect(ev1.morphs[0]!.toFormId).toBe('delta_wing');
    expect(vex.morphCooldownSec).toBeCloseTo(AI_MORPH_HYSTERESIS_SEC, 2);

    // 2. Immediately switch context to rival Relay Gate < 62m -> hysteresis blocks morph before 2.4s!
    const rivalGate: RelayGateSnapshot = {
      gateId: 'gate_rival_1',
      parcelId: 'p_1',
      factionId: 'architects',
      position: [vex.x + 30, vex.y, vex.z],
      spawnPoint: [vex.x + 30, vex.y, vex.z],
      sx: 0,
      sz: 0,
      live: true,
      maxHp: 300,
    };
    const gwCtrl = new MatchModeController(seed, { mode: 'grid_war', seed });
    const gwSnap = gwCtrl.exportSnapshot();

    ai.update(0.1, { seed, matchState: gwSnap, relayGates: [rivalGate] });
    expect(vex.activeFormId).toBe('delta_wing'); // Still locked by 2.4s hysteresis!

    // Advance past 2.4s hysteresis -> morphs cleanly to siege_monolith!
    for (let i = 0; i < 26; i++) {
      ai.update(0.1, { seed, matchState: gwSnap, relayGates: [rivalGate] });
    }
    expect(vex.activeFormId).toBe('siege_monolith');

    // 3. Inside tight multi-tier megastructure -> after 2.4s hysteresis morphs to hover_prism
    const mega: MegastructureMeta = {
      id: 'mega_test_1',
      sx: 0,
      sz: 0,
      center: [vex.x, vex.y, vex.z],
      radius: 40,
      biomeId: 'origamiReach',
      dna: {
        topology: 'linear_nave',
        vaultStyle: 'origami_chevron',
        circulation: 'interior_switchback',
        portalConfig: 'through_2way',
        annexes: [],
        interiorFeature: 'hanging_core_prism',
        bayCount: 3,
        bayLength: 14,
        hallWidth: 28,
        tierHeight: 11,
        roofPeakExtra: 8,
        asymmetryRatio: 1,
        ribLean: 0,
        yaw: 0,
        biomeId: 'origamiReach',
        seed,
        signature: 'test',
      },
      portalEntries: [],
      initialStage: 2,
      currentStage: 2,
      graftCount: 0,
    };
    vex.morphCooldownSec = 0;
    ai.update(0.05, {
      seed,
      matchState: null,
      megastructures: [mega],
      sampleGroundY: () => 6,
    });
    expect(vex.activeFormId).toBe('hover_prism');

    // 4. Emergency abyss recovery immediately triggers delta_wing even during hysteresis cooldown
    vex.morphCooldownSec = 2.2;
    vex.y = ABYSS_Y + 10;
    ai.update(0.05, { seed, matchState: null });
    expect(vex.activeFormId).toBe('delta_wing');
    expect(vex.abyssSlingshotActive).toBe(true);
  });

  it('applies balanced coalition AI backfill and enforces coalition ally immunity vs enemy PvP & 4-way FFA', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.applyCoalitionBackfill(
      [
        { pilotId: 10000, name: 'AI-W', factionId: 'weavers', preferredFormId: 'cycle' },
        { pilotId: 10001, name: 'AI-A', factionId: 'archivists', preferredFormId: 'hover_prism' },
        { pilotId: 10002, name: 'AI-R', factionId: 'architects', preferredFormId: 'siege_monolith' },
        { pilotId: 10003, name: 'AI-C', factionId: 'reclaimers', preferredFormId: 'delta_wing' },
      ],
      { x: 0, z: 0 },
      seed,
    );
    expect(ai.getPilotCount()).toBe(4);
    const pilots = ai.getActivePilots();
    expect(pilots.map((p) => p.factionId)).toEqual(['weavers', 'archivists', 'architects', 'reclaimers']);

    const weaver = pilots[0]!;
    weaver.x = 0;
    weaver.y = 6;
    weaver.z = 0;
    weaver.fireCooldownSec = 0;
    for (let i = 1; i < pilots.length; i++) {
      pilots[i]!.x = 420 + i * 20;
      pilots[i]!.z = 420;
    }

    // Under coalition_pvp: allied Archivist human nearby must NOT be fired on even past reaction window!
    const pvpCtrl = new MatchModeController(seed, {
      mode: 'grid_war',
      rules: { combatRule: 'coalition_pvp' },
      seed,
    });
    const pvpSnap = pvpCtrl.exportSnapshot();
    let allyFireCount = 0;
    for (let step = 0; step < 10; step++) {
      weaver.x = 0;
      weaver.z = 0;
      const evAlly = ai.update(0.05, {
        seed,
        matchState: pvpSnap,
        humanPilots: [
          {
            pilotId: 1,
            name: 'ALLY-ARCHIVIST',
            isAi: false,
            x: 0,
            y: 6,
            z: -24,
            vx: 0,
            vz: 0,
            yaw: 0,
            formId: 'cycle',
            factionId: 'archivists',
          },
        ],
        sampleGroundY: () => 6,
        hasLineOfSight: () => true,
      });
      allyFireCount += evAlly.weaponFires.filter(
        (f) => f.pilotId === weaver.pilotId && f.targetPilotId === 1,
      ).length;
    }
    expect(allyFireCount).toBe(0);

    // Under free_for_all: Archivist IS hostile to Weaver -> AI acquires and engages!
    const ffaCtrl = new MatchModeController(seed, {
      mode: 'grid_war',
      rules: { combatRule: 'free_for_all' },
      seed,
    });
    const ffaSnap = ffaCtrl.exportSnapshot();
    weaver.fireCooldownSec = 0;
    let ffaFired = false;
    for (let step = 0; step < 12; step++) {
      weaver.x = 0;
      weaver.z = 0;
      const evFfa = ai.update(0.05, {
        seed,
        matchState: ffaSnap,
        humanPilots: [
          {
            pilotId: 1,
            name: 'RIVAL-ARCHIVIST',
            isAi: false,
            x: 0,
            y: 6,
            z: -24,
            vx: 0,
            vz: 0,
            yaw: 0,
            formId: 'cycle',
            factionId: 'archivists',
          },
        ],
        sampleGroundY: () => 6,
        hasLineOfSight: () => true,
      });
      if (evFfa.weaponFires.some((f) => f.pilotId === weaver.pilotId && f.targetPilotId === 1)) {
        ffaFired = true;
        break;
      }
    }
    expect(ffaFired).toBe(true);
  });
});

describe('AiPilotSystem tunnel safety, elastic bumper slingshot, wingman escort & host migration', () => {
  it('enforces Mountain Bore Tunnel ceiling safety (cycle form, y <= floorY + 12.2m inside 15m vault)', () => {
    const seed = 1337;
    const tunnels = getMountainTunnelsForSector(-1, 0, seed);
    expect(tunnels.length).toBeGreaterThan(0);
    const westTunnel = tunnels[0]!;

    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    // Place pilot inside West Bore Tunnel while airborne as delta_wing
    const midX = (westTunnel.startX + westTunnel.endX) * 0.5;
    const midZ = (westTunnel.startZ + westTunnel.endZ) * 0.5;
    expect(isPointInMountainTunnel(midX, midZ, tunnels, seed)).toBe(true);

    vex.activeFormId = 'delta_wing';
    vex.x = midX;
    vex.z = midZ;
    vex.y = westTunnel.floorY + 14.5;
    vex.morphCooldownSec = 2.0; // Even during cooldown, tunnel safety clamps immediately!

    ai.update(0.05, { seed, tunnels });
    expect(vex.inTunnel).toBe(true);
    expect(vex.activeFormId).toBe('cycle');
    expect(vex.y).toBeLessThanOrEqual(westTunnel.floorY + AI_TUNNEL_MAX_CLEARANCE_Y);
    expect(vex.y).toBeLessThan(westTunnel.floorY + westTunnel.height);
  });

  it('steers cycle-form AI into emerald Elastic Bumpers within 95m/±35° cone and triggers 1.8s overspeed slingshot', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    vex.activeFormId = 'cycle';
    vex.x = 0;
    vex.y = 7;
    vex.z = 0;
    vex.yaw = 0; // facing -Z

    const bumper: ElasticBumperMeta = {
      id: 's_0_0_elastic_bumper_0',
      center: [4, 9, -28],
      normal: [0, 0, 1],
      halfWidth: 5.5,
      height: 7.4,
      yaw: 0,
      sx: 0,
      sz: 0,
    };

    let hitCount = 0;
    for (let i = 0; i < 40; i++) {
      const ev = ai.update(0.05, {
        seed,
        elasticBumpers: [bumper],
        sampleGroundY: () => 6,
      });
      if (ev.bumperHits.length > 0) {
        hitCount += ev.bumperHits.length;
        expect(ev.bumperHits[0]!.bumperId).toBe(bumper.id);
        break;
      }
    }

    expect(hitCount).toBe(1);
    expect(vex.bumperSlingshotSec).toBeGreaterThan(1.5);
    expect(Math.hypot(vex.vx, vex.vz)).toBeGreaterThan(70);
  });

  it('runs 45s Escort Wingman formation, matches flight form, engages hostiles within 85m, and NEVER damages owner', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;

    expect(ai.assignWingman(10000, 1)).toBe(true);
    expect(vex.wingmanOwnerId).toBe(1);
    expect(vex.wingmanRemainingSec).toBe(AI_WINGMAN_DEFAULT_DURATION_SEC);

    const ownerFlying = {
      pilotId: 1,
      name: 'FLYNN',
      isAi: false,
      x: 100,
      y: 42,
      z: -60,
      yaw: 0,
      formId: 'delta_wing' as const,
      factionId: 'architects' as const,
    };
    const nearbyHostile = {
      pilotId: 2,
      name: 'CLU',
      isAi: false,
      x: 125,
      y: 40,
      z: -70,
      yaw: 0,
      formId: 'cycle' as const,
      factionId: 'reclaimers' as const,
    };

    vex.x = 105;
    vex.y = 12;
    vex.z = -50;
    vex.fireCooldownSec = 0;
    vex.morphCooldownSec = 0;

    const ev = ai.update(0.1, {
      seed,
      humanPilots: [ownerFlying, nearbyHostile],
      sampleGroundY: () => 6,
    });

    // Matches owner's flying delta_wing form
    expect(vex.activeFormId).toBe('delta_wing');
    // Engages nearby hostile within 85m and NEVER targets ownerId=1
    expect(ev.weaponFires.length).toBeGreaterThan(0);
    expect(ev.weaponFires[0]!.targetPilotId).toBe(2);
    for (const hit of ev.pilotHits) {
      expect(hit.targetPilotId).not.toBe(1);
    }

    // Even if ONLY the owner is present, wingman never fires on owner
    vex.fireCooldownSec = 0;
    const ownerOnlyEv = ai.update(0.1, {
      seed,
      humanPilots: [ownerFlying],
      sampleGroundY: () => 6,
    });
    expect(ownerOnlyEv.pilotHits).toHaveLength(0);
    expect(ownerOnlyEv.weaponFires).toHaveLength(0);

    // Expires cleanly after remaining duration elapses
    for (let i = 0; i < 460; i++) {
      ai.update(0.1, { seed, humanPilots: [ownerFlying], sampleGroundY: () => 6 });
    }
    expect(vex.wingmanOwnerId).toBeNull();
    expect(vex.wingmanRemainingSec).toBe(0);
  });

  it('hydrates cleanly from RemotePlayerManager slots on Host Migration with zero teleport', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const remoteManager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      interpDelayMs: 0,
    });

    const hostAi = new AiPilotSystem(1337);
    hostAi.setPilotCount(3, { x: 20, z: -30 }, 1337);
    const vex = hostAi.getPilot(10000)!;
    vex.x = 142.5;
    vex.y = 38.25;
    vex.z = -211.75;
    vex.yaw = 1.23;
    vex.activeFormId = 'delta_wing';
    vex.hasCrown = true;
    hostAi.assignWingman(10001, 2, 31.5);

    // Sync poses & meta onto guest's RemotePlayerManager
    for (const entry of hostAi.getAiPoseBatchEntries()) {
      const p = hostAi.getPilot(entry.pilotId)!;
      remoteManager.setDirectLocalPose(entry.pilotId, entry.pose, {
        name: p.name,
        factionId: p.factionId,
        isWingman: p.wingmanOwnerId !== null,
        hasCrown: p.hasCrown,
      });
    }
    const exportedMeta = hostAi.exportMeta();

    // Guest is promoted to Host and hydrates its own AiPilotSystem
    const promotedHostAi = new AiPilotSystem(1337);
    const hydratedCount = promotedHostAi.hydrateFromRemoteSlots(exportedMeta, remoteManager);
    expect(hydratedCount).toBe(3);

    const hydratedVex = promotedHostAi.getPilot(10000)!;
    expect(hydratedVex.x).toBeCloseTo(142.5, 4);
    expect(hydratedVex.y).toBeCloseTo(38.25, 4);
    expect(hydratedVex.z).toBeCloseTo(-211.75, 4);
    expect(hydratedVex.yaw).toBeCloseTo(1.23, 4);
    expect(hydratedVex.activeFormId).toBe('delta_wing');
    expect(hydratedVex.hasCrown).toBe(true);

    const hydratedKora = promotedHostAi.getPilot(10001)!;
    expect(hydratedKora.wingmanOwnerId).toBe(2);
    expect(hydratedKora.wingmanRemainingSec).toBeCloseTo(31.5, 1);

    remoteManager.dispose();
    surfaceMaterial.dispose();
  });

  it('commits to one tunnelExitDir inside West Bore Tunnel chasing an outside Prism Crown, stays within ±9.8m laterally, never flips 180°, and exits cleanly past the portal', () => {
    const seed = 1337;
    const tunnels = getMountainTunnelsForSector(-1, 0, seed);
    expect(tunnels.length).toBeGreaterThan(0);
    const westTunnel = tunnels[0]!;

    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    const startZ = evaluateHighwayLateral(-160, westTunnel.gridIndex, false, seed).offset;
    vex.activeFormId = 'cycle';
    vex.x = -160;
    vex.y = westTunnel.floorY + 1.0;
    vex.z = startZ;
    vex.yaw = Math.PI * 0.5; // Facing -X initially to force a clean turn inside the bore!

    const assaultCtrl = new MatchModeController(seed, { mode: 'citadel_assault', seed });
    assaultCtrl.triggerNexusSurgeNow();
    const surgeOutsideSnap = assaultCtrl.exportSnapshot();

    let lockedDir: -1 | 0 | 1 = 0;
    let exitedPortal = false;
    const maxLateralAllowed = westTunnel.width * 0.5 - 2.2 + 0.05; // 9.8m + float eps
    const minAlong = Math.min(westTunnel.startX, westTunnel.endX);
    const maxAlong = Math.max(westTunnel.startX, westTunnel.endX);

    for (let i = 0; i < 160; i++) {
      ai.update(0.05, { seed, matchState: surgeOutsideSnap, tunnels });

      if (vex.inTunnel) {
        expect(vex.tunnelExitDir).not.toBe(0);
        if (lockedDir === 0) {
          lockedDir = vex.tunnelExitDir;
        } else {
          // NEVER flip 180° mid-tunnel!
          expect(vex.tunnelExitDir).toBe(lockedDir);
        }
        const latCenter = evaluateHighwayLateral(vex.x, westTunnel.gridIndex, false, seed).offset;
        expect(Math.abs(vex.z - latCenter)).toBeLessThanOrEqual(maxLateralAllowed);
      }

      if (vex.x > maxAlong + 10 || vex.x < minAlong - 10) {
        exitedPortal = true;
        break;
      }
    }

    expect(lockedDir).toBe(1); // portalEnd (-84, 0) is closer to (-150, 65) than portalStart (-236, 0)
    expect(exitedPortal).toBe(true);
    expect(vex.inTunnel).toBe(false);
    expect(vex.tunnelExitDir).toBe(0);
  });

  it('does NOT trigger isPointInsideTunnelBore or snap a high-flying delta_wing AI at y = floorY + 35m down to the tunnel floor', () => {
    const seed = 1337;
    const tunnels = getMountainTunnelsForSector(-1, 0, seed);
    const westTunnel = tunnels[0]!;
    const midX = (westTunnel.startX + westTunnel.endX) * 0.5;
    const midZ = evaluateHighwayLateral(midX, westTunnel.gridIndex, false, seed).offset;
    const highY = westTunnel.floorY + 35.0;

    // 2D prop-exclusion footprint covers this XZ, but true 3D bore check excludes high altitude!
    expect(isPointInMountainTunnel(midX, midZ, tunnels, seed)).toBe(true);
    expect(isPointInsideTunnelBore(midX, highY, midZ, tunnels, seed)).toBeNull();

    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    vex.activeFormId = 'delta_wing';
    vex.x = midX;
    vex.y = highY;
    vex.z = midZ;
    vex.morphCooldownSec = 2.0;

    ai.update(0.05, { seed, tunnels });
    expect(vex.inTunnel).toBe(false);
    expect(vex.activeFormId).toBe('delta_wing');
    expect(vex.y).toBeGreaterThan(westTunnel.floorY + westTunnel.height + 10);
  });

  it('restagePilots places all active AI pilots onto open highway/plaza grid slots outside tunnels and chasms', () => {
    const seed = 42019;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(6, { x: -160, z: 0 }, seed);
    ai.restagePilots({ x: 0, z: 8 }, 0, seed);

    for (const p of ai.getActivePilots()) {
      const localTunnels = getMountainTunnelsForSector(
        worldToSectorCoord(p.x),
        worldToSectorCoord(p.z),
        seed,
      );
      expect(isPointInMountainTunnel(p.x, p.z, localTunnels, seed, 0)).toBe(false);
      expect(isChasmAt(p.x, p.z, seed)).toBe(false);
      expect(p.inTunnel).toBe(false);
      expect(p.tunnelExitDir).toBe(0);
    }
  });
});

describe('AiPilotSystem LOS gating, obstacle push-out & Faction War structure damage intents', () => {
  it('blocks firing & hits through walls when hasLineOfSight returns false, enforces reaction window, and scales accuracy against fast juking', () => {
    const seed = 2026;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    ai.assignWingman(10000, 1, 45);

    const owner = {
      pilotId: 1,
      name: 'OWNER',
      isAi: false,
      x: 0,
      y: 7,
      z: 0,
      yaw: 0,
      formId: 'cycle' as const,
      factionId: 'weavers' as const,
    };
    const hostileStationary = {
      pilotId: 2,
      name: 'HOSTILE',
      isAi: false,
      x: 0,
      y: 7,
      z: -24,
      vx: 0,
      vz: 0,
      yaw: 0,
      formId: 'cycle' as const,
      factionId: 'reclaimers' as const,
    };

    // 1. Blocked LOS -> ZERO weaponFires and ZERO pilotHits across repeated ticks!
    vex.x = 0;
    vex.y = 7;
    vex.z = 0;
    vex.fireCooldownSec = 0;
    for (let i = 0; i < 12; i++) {
      vex.x = 0;
      vex.z = 0;
      vex.fireCooldownSec = 0;
      const ev = ai.update(0.1, {
        seed,
        humanPilots: [owner, hostileStationary],
        sampleGroundY: () => 6,
        hasLineOfSight: () => false,
      });
      expect(ev.weaponFires).toHaveLength(0);
      expect(ev.pilotHits).toHaveLength(0);
    }

    // 2. Clear LOS -> respects reaction window (~0.35s) before opening fire
    vex.x = 0;
    vex.z = 0;
    vex.fireCooldownSec = 0;
    const earlyEv = ai.update(0.1, {
      seed,
      humanPilots: [owner, hostileStationary],
      sampleGroundY: () => 6,
      hasLineOfSight: () => true,
    });
    expect(earlyEv.weaponFires).toHaveLength(0);

    // Accumulate past reaction window -> fires cleanly!
    let firedAfterReaction = 0;
    for (let i = 0; i < 6; i++) {
      vex.x = 0;
      vex.z = 0;
      const ev = ai.update(0.1, {
        seed,
        humanPilots: [owner, hostileStationary],
        sampleGroundY: () => 6,
        hasLineOfSight: () => true,
      });
      firedAfterReaction += ev.weaponFires.length;
    }
    expect(firedAfterReaction).toBeGreaterThan(0);

    // 3. Fast laterally juking distant target suffers far fewer hits than stationary close target (never 100% hitscan!)
    const runTrial = (target: typeof hostileStationary, shots: number) => {
      const trialAi = new AiPilotSystem(seed);
      trialAi.setPilotCount(1, { x: 0, z: 0 }, seed);
      const p = trialAi.getPilot(10000)!;
      trialAi.assignWingman(10000, 1, 45);
      p.trackedTargetId = target.pilotId;
      p.targetTrackSec = 1.0;

      let fires = 0;
      let hits = 0;
      for (let i = 0; i < shots; i++) {
        p.x = 0;
        p.y = 7;
        p.z = 0;
        p.fireCooldownSec = 0;
        const ev = trialAi.update(0.05, {
          seed,
          humanPilots: [owner, target],
          sampleGroundY: () => 6,
          hasLineOfSight: () => true,
        });
        fires += ev.weaponFires.length;
        hits += ev.pilotHits.length;
      }
      return { fires, hits };
    };

    const closeStill = runTrial(hostileStationary, 40);
    const farJuking = runTrial(
      {
        ...hostileStationary,
        x: 0,
        z: -62,
        vx: 65,
        vz: 0,
      },
      40,
    );
    expect(closeStill.fires).toBe(40);
    expect(farJuking.fires).toBe(40);
    expect(closeStill.hits).toBeGreaterThan(farJuking.hits);
    expect(farJuking.hits).toBeLessThan(farJuking.fires);
  });

  it('pushes AI pilots cleanly out of solid obstacle colliders and steers laterally around towers', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!;
    vex.activeFormId = 'cycle';
    vex.x = 0;
    vex.y = 7;
    vex.z = 12;
    vex.yaw = 0; // heading straight toward -Z tower at (0, -8)

    const towerX = 0;
    const towerZ = -8;
    const towerRadius = 8.0;

    // 1. Test explicit resolveObstaclePush callback
    const resolvePush = (x: number, _y: number, z: number, radius: number) => {
      const dx = x - towerX;
      const dz = z - towerZ;
      const dist = Math.hypot(dx, dz);
      const minDist = towerRadius + radius;
      if (dist < minDist) {
        const nx = dist > 1e-4 ? dx / dist : 1;
        const nz = dist > 1e-4 ? dz / dist : 0;
        return { x: towerX + nx * minDist, z: towerZ + nz * minDist, blocked: true };
      }
      return { x, z, blocked: false };
    };

    for (let i = 0; i < 45; i++) {
      ai.update(0.05, {
        seed,
        sampleGroundY: () => 6,
        resolveObstaclePush: resolvePush,
      });
      const distToTower = Math.hypot(vex.x - towerX, vex.z - towerZ);
      expect(distToTower).toBeGreaterThanOrEqual(towerRadius + 2.15);
    }

    // 2. Test fallback solid push-out when structures are passed without resolveObstaclePush
    const ai2 = new AiPilotSystem(seed);
    ai2.setPilotCount(1, { x: 0, z: 0 }, seed);
    const p2 = ai2.getPilot(10000)!;
    p2.activeFormId = 'cycle';
    p2.x = 0;
    p2.y = 7;
    p2.z = 2;
    p2.yaw = 0;

    for (let i = 0; i < 25; i++) {
      ai2.update(0.05, {
        seed,
        sampleGroundY: () => 6,
        structures: [{ id: 'neutral_skyscraper', x: 0, y: 6, z: -8, radius: 7.5, factionId: null }],
      });
      const distToStruct = Math.hypot(p2.x - 0, p2.z - -8);
      expect(distToStruct).toBeGreaterThanOrEqual(7.5 + 2.15);
    }
  });

  it('emits real Faction War structure attack damage intents (targetStructureId, damage 14..28, attackerFactionId) gated by LOS', () => {
    const seed = 1337;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(1, { x: 0, z: 0 }, seed);
    const vex = ai.getPilot(10000)!; // factionId: 'weavers'
    vex.x = 0;
    vex.y = 7;
    vex.z = 0;
    vex.fireCooldownSec = 0;

    const gwCtrl = new MatchModeController(seed, { mode: 'grid_war', seed });
    const gwSnap = gwCtrl.exportSnapshot();

    const structures = [
      // Neutral skyscraper right next to AI -> must NOT be targeted
      { id: 'neutral_tower', x: 12, y: 6, z: 0, radius: 5, factionId: null },
      // Own-faction structure -> must NOT be targeted
      { id: 'ally_spire', x: 16, y: 6, z: 0, radius: 5, factionId: 'weavers' as const },
      // Hostile faction Relay Gate / structure within range
      { id: 'hostile_gate_struct', x: 0, y: 6, z: -36, radius: 6, factionId: 'architects' as const },
    ];

    // Blocked LOS -> zero structure attacks
    const blockedEv = ai.update(0.05, {
      seed,
      matchState: gwSnap,
      structures,
      sampleGroundY: () => 6,
      hasLineOfSight: () => false,
    });
    expect(blockedEv.weaponFires).toHaveLength(0);

    // Clear LOS -> fires with targetStructureId, balanced damage (14..28), and attackerFactionId
    vex.fireCooldownSec = 0;
    const siegeEv = ai.update(0.05, {
      seed,
      matchState: gwSnap,
      structures,
      sampleGroundY: () => 6,
      hasLineOfSight: () => true,
    });
    expect(siegeEv.weaponFires).toHaveLength(1);
    const fire = siegeEv.weaponFires[0]!;
    expect(fire.targetStructureId).toBe('hostile_gate_struct');
    expect(fire.attackerFactionId).toBe('weavers');
    expect(fire.damage).toBeDefined();
    expect(fire.damage!).toBeGreaterThanOrEqual(14);
    expect(fire.damage!).toBeLessThanOrEqual(28);
  });
});
