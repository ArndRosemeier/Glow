import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AI_PILOT_DEFAULT_MAX_HP,
  AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC,
  AiPilotSystem,
} from '../src/actors/index.ts';
import { getFactionVehicle } from '../src/factions/index.ts';
import {
  MatchModeController,
  RemotePlayerManager,
  type PosePacket,
} from '../src/net/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { computeTargetHpBarPercent } from '../src/ui/hud.ts';

function makePose(overrides: Partial<PosePacket> = {}): PosePacket {
  return {
    formId: 'cycle',
    boosting: false,
    grounded: true,
    firingBeam: false,
    abyssSlingshotActive: false,
    isGameOver: false,
    hasCrown: false,
    isWingman: false,
    carryingFlag: false,
    integrityPct: 100,
    x: 0,
    y: 4,
    z: -18,
    vx: 0,
    vy: 0,
    vz: -10,
    yaw: 0,
    pitchAngle: 0,
    bankAngle: 0,
    aimYaw: 0,
    ...overrides,
  };
}

describe('Glow v0.050 — Authoritative AI Pilot Vitality, Derez, Visual Hiding & Respawn', () => {
  it('absorbs Harmonic Shield first, updates integrityPct (<55 unlocks defensive Siege morph), derezzes at 0 HP, stops moving/firing, and respawns cleanly at home spawn', () => {
    const seed = 42019;
    const ai = new AiPilotSystem(seed);
    // Pilot 10001 is AI-KORA (architects, hover_prism, has non-zero Harmonic Shield!)
    ai.setPilotCount(2, { x: 0, z: 0 }, seed);
    const kora = ai.getPilot(10001)!;
    const koraSpec = getFactionVehicle(kora.factionId, kora.activeFormId);
    expect(koraSpec.maxShield).toBeGreaterThan(0);

    const initHealth = ai.getPilotHealth(10001)!;
    expect(initHealth.hp).toBe(AI_PILOT_DEFAULT_MAX_HP);
    expect(initHealth.maxHp).toBe(AI_PILOT_DEFAULT_MAX_HP);
    expect(initHealth.shield).toBeCloseTo(koraSpec.maxShield, 4);
    expect(initHealth.derezzed).toBe(false);
    expect(initHealth.eliminated).toBe(false);

    // 1. Partial hit absorbed solely by Harmonic Shield resets shieldRegenDelaySec and keeps hull intact
    const shieldHit = ai.applyPilotDamage(10001, 10, { attackerId: 0 })!;
    expect(shieldHit).not.toBeNull();
    expect(shieldHit.shieldAbsorbed).toBeCloseTo(10, 4);
    expect(shieldHit.hullDamage).toBe(0);
    expect(shieldHit.hp).toBe(AI_PILOT_DEFAULT_MAX_HP);
    expect(shieldHit.killed).toBe(false);
    expect(kora.shieldRegenDelaySec).toBeGreaterThan(0);
    expect(kora.integrityPct).toBe(100);

    // 2. Heavy hit breaks remaining shield and drops hull HP below 55% -> updates integrityPct!
    const remainingShield = kora.shield;
    const heavyHit = ai.applyPilotDamage(10001, remainingShield + 55, { attackerId: 0 })!;
    expect(heavyHit.shieldAbsorbed).toBeCloseTo(remainingShield, 4);
    expect(heavyHit.hullDamage).toBeCloseTo(55, 4);
    expect(heavyHit.hp).toBeCloseTo(45, 4);
    expect(heavyHit.killed).toBe(false);
    expect(kora.shield).toBe(0);
    expect(kora.integrityPct).toBe(45);

    // Verify integrityPct < 55 actually unlocks defensive Siege Monolith morph for a CTF flag carrier under fire!
    const ctfCtrl = new MatchModeController(seed, {
      mode: 'capture_the_flag',
      rules: { arenaSize: 'medium', combatRule: 'coalition_pvp' },
      seed,
    });
    const initCtf = ctfCtrl.exportSnapshot();
    const hpStand = initCtf.war.ctf!.flags.harmonic_pact;
    // Let AI-KORA (architects / Iron Concord) scoop Harmonic Pact flag
    kora.x = hpStand.standX;
    kora.y = hpStand.standY + 2;
    kora.z = hpStand.standZ;
    ctfCtrl.update(0.2, {
      pilots: ai.getMatchPilotInputs(),
      sampleGroundY: () => 0,
    });
    kora.morphCooldownSec = 0;
    kora.underFireTimer = 3.0;
    ai.update(0.05, {
      seed,
      matchState: ctfCtrl.exportSnapshot(),
      sampleGroundY: () => 0,
    });
    expect(kora.carryingFlag).toBe(true);
    expect(kora.activeFormId).toBe('siege_monolith');

    // 3. Lethal hit derezzes AI-KORA cleanly with real respawn timer (never silently refilled!)
    const deathX = kora.x;
    const deathZ = kora.z;
    const killHit = ai.applyPilotDamage(10001, 200, {
      attackerId: 0,
      respawnDelaySec: 2.0,
    })!;
    expect(killHit.killed).toBe(true);
    expect(killHit.hp).toBe(0);
    expect(kora.derezzed).toBe(true);
    expect(kora.eliminated).toBe(false);
    expect(kora.pendingRespawn).toBe(true);
    expect(kora.respawnTimerSec).toBeCloseTo(2.0, 4);
    expect(kora.integrityPct).toBe(0);
    expect(ai.toPosePacket(kora).isGameOver).toBe(true);
    expect(ai.getMatchPilotInputs().find((p) => p.pilotId === 10001)?.alive).toBe(false);

    // Subsequent hits while derezzed MUST be ignored
    expect(ai.applyPilotDamage(10001, 50, { attackerId: 0 })).toBeNull();

    // 4. While derezzed (1.0s elapsed < 2.0s), pilot does NOT move, does NOT fire, and stays derezzed
    let firedWhileDead = 0;
    for (let i = 0; i < 20; i++) {
      const ev = ai.update(0.05, {
        seed,
        humanPilots: [
          {
            pilotId: 0,
            name: 'PLAYER',
            isAi: false,
            x: deathX + 12,
            y: 4,
            z: deathZ,
            yaw: 0,
            formId: 'cycle',
            factionId: 'weavers',
            alive: true,
          },
        ],
        sampleGroundY: () => 0,
        hasLineOfSight: () => true,
        resolveAiRespawnPose: () => ({ x: 520, y: 8, z: -480, yaw: Math.PI * 0.5 }),
      });
      firedWhileDead += ev.weaponFires.filter((f) => f.pilotId === 10001).length;
    }
    expect(firedWhileDead).toBe(0);
    expect(kora.derezzed).toBe(true);
    expect(kora.x).toBeCloseTo(deathX, 4);
    expect(kora.z).toBeCloseTo(deathZ, 4);

    // 5. Advance remaining 1.1s -> respawns cleanly at resolved home spawn with full HP & Harmonic Shield!
    for (let i = 0; i < 22; i++) {
      ai.update(0.05, {
        seed,
        sampleGroundY: () => 0,
        resolveAiRespawnPose: () => ({ x: 520, y: 8, z: -480, yaw: Math.PI * 0.5 }),
      });
    }
    expect(kora.derezzed).toBe(false);
    expect(kora.pendingRespawn).toBe(false);
    expect(kora.hp).toBe(AI_PILOT_DEFAULT_MAX_HP);
    expect(kora.integrityPct).toBe(100);
    expect(kora.shield).toBeCloseTo(getFactionVehicle(kora.factionId, kora.preferredFormId).maxShield, 4);
    expect(ai.toPosePacket(kora).isGameOver).toBe(false);
    expect(Math.hypot(kora.x - 520, kora.z - -480)).toBeLessThan(15);
  });

  it('hides all 4 vehicle meshes in RemotePlayerManager when isGameOver is true, excludes from map/labels, and restores cleanly on respawn', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    let nowMs = 1000;
    const manager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      maxSlots: 2,
      interpDelayMs: 0,
      now: () => nowMs,
    });
    const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.5, 500);
    camera.position.set(0, 6, 0);
    camera.lookAt(0, 4, -20);
    camera.updateMatrixWorld(true);

    // 1. Direct local AI pilot visible when alive
    manager.setDirectLocalPose(10000, makePose({ x: 0, y: 4, z: -20, isGameOver: false }), {
      name: 'AI-VEX',
      isAi: true,
      factionId: 'weavers',
    });
    manager.update(0.05, 0.05, nowMs);
    expect(manager.isSlotVisible(10000)).toBe(true);
    expect(manager.getRemoteMapPilots().some((p) => p.playerId === 10000)).toBe(true);
    expect(manager.getProjectedLabels(camera, 1280, 720).some((l) => l.playerId === 10000)).toBe(true);

    // 2. Derezzed (isGameOver: true) -> ALL 4 meshes hidden immediately, excluded from map & labels, stays hidden across update() & morphs
    manager.setDirectLocalPose(
      10000,
      makePose({ x: 0, y: 4, z: -20, isGameOver: true, integrityPct: 0 }),
    );
    expect(manager.isSlotVisible(10000)).toBe(false);
    manager.update(0.05, 0.1, nowMs + 50);
    manager.onMorphReceived(10000, 'delta_wing');
    expect(manager.isSlotVisible(10000)).toBe(false);
    expect(manager.getRemoteMapPilots().some((p) => p.playerId === 10000)).toBe(false);
    expect(manager.getProjectedLabels(camera, 1280, 720).some((l) => l.playerId === 10000)).toBe(false);
    expect(manager.getRemotePlayerState(10000)?.isGameOver).toBe(true);

    // 3. Respawn (isGameOver: false at new coordinates) -> mesh re-shown cleanly and reappears on map & labels
    manager.setDirectLocalPose(
      10000,
      makePose({ x: 0, y: 4, z: -32, isGameOver: false, integrityPct: 100 }),
    );
    manager.update(0.05, 0.15, nowMs + 100);
    expect(manager.isSlotVisible(10000)).toBe(true);
    expect(manager.getRemoteMapPilots().some((p) => p.playerId === 10000)).toBe(true);
    expect(manager.getProjectedLabels(camera, 1280, 720).some((l) => l.playerId === 10000)).toBe(true);

    // 4. Network-replicated remote human slot ALSO hides when pose.isGameOver transitions to true
    nowMs = 2000;
    manager.onPoseReceived(7, makePose({ x: 4, y: 4, z: -22, isGameOver: false }), nowMs);
    manager.update(0.05, 0.2, nowMs);
    expect(manager.isSlotVisible(7)).toBe(true);

    nowMs = 2050;
    manager.onPoseReceived(7, makePose({ x: 4, y: 4, z: -22, isGameOver: true, integrityPct: 0 }), nowMs);
    manager.update(0.05, 0.25, nowMs);
    expect(manager.isSlotVisible(7)).toBe(false);
    expect(manager.getRemoteMapPilots().some((p) => p.playerId === 7)).toBe(false);

    manager.dispose();
    surfaceMaterial.dispose();
  });

  it('never rounds positive fractional live target HP down to 0% width', () => {
    expect(computeTargetHpBarPercent(0.002)).toBe(1);
    expect(computeTargetHpBarPercent(0.0001)).toBe(1);
    expect(computeTargetHpBarPercent(0.01)).toBe(1);
    expect(computeTargetHpBarPercent(0.012)).toBe(2);
    expect(computeTargetHpBarPercent(0.5)).toBe(50);
    expect(computeTargetHpBarPercent(1.0)).toBe(100);
    expect(computeTargetHpBarPercent(1.5)).toBe(100);
    expect(computeTargetHpBarPercent(0)).toBe(0);
    expect(computeTargetHpBarPercent(-0.25)).toBe(0);
    expect(computeTargetHpBarPercent(Number.NaN)).toBe(0);
  });

  it('keeps Stock Tournament 0-lives eliminated AI pilots permanently hidden and never respawns them', () => {
    const seed = 42019;
    const ai = new AiPilotSystem(seed);
    ai.setPilotCount(2, { x: 0, z: 0 }, seed);

    const ctrl = new MatchModeController(seed);
    ctrl.startMode(
      {
        mode: 'stock_tournament',
        rules: {
          arenaSize: 'small',
          stockLives: 3,
          combatRule: 'free_for_all',
        },
      },
      { sampleGroundY: () => 0 },
    );
    ctrl.update(0.1, { pilots: ai.getMatchPilotInputs(), sampleGroundY: () => 0 });

    const target = ai.getPilot(10001)!;
    // Lives 1 & 2: lethal hit derezzes -> not eliminated yet -> respawns when timer expires
    for (let life = 0; life < 2; life++) {
      const dmgRes = ai.applyPilotDamage(10001, 500, {
        attackerId: 10000,
        respawnDelaySec: 0.2,
      })!;
      expect(dmgRes.killed).toBe(true);
      const deathRes = ctrl.recordPilotDeath(10001, {
        position: { x: target.x, y: target.y, z: target.z },
        name: target.name,
        isAi: true,
        factionId: target.factionId,
      });
      expect(deathRes.elimination).toBeNull();
      for (let step = 0; step < 5; step++) {
        ai.update(0.05, {
          seed,
          matchState: ctrl.exportSnapshot(),
          sampleGroundY: () => 0,
          resolveAiRespawnPose: () => ({ x: 60 + life * 20, y: 5, z: 60, yaw: 0 }),
        });
      }
      expect(target.derezzed).toBe(false);
      expect(target.eliminated).toBe(false);
    }

    // Life 3 -> 0 lives: permanently eliminated!
    const finalDmg = ai.applyPilotDamage(10001, 500, {
      attackerId: 10000,
      respawnDelaySec: 0.2,
    })!;
    expect(finalDmg.killed).toBe(true);
    const finalDeath = ctrl.recordPilotDeath(10001, {
      position: { x: target.x, y: target.y, z: target.z },
      name: target.name,
      isAi: true,
      factionId: target.factionId,
    });
    expect(finalDeath.elimination).not.toBeNull();
    ai.markPilotEliminated(10001);

    expect(target.derezzed).toBe(true);
    expect(target.eliminated).toBe(true);
    expect(target.respawnTimerSec).toBe(0);
    expect(target.pendingRespawn).toBe(false);

    // Advance 30 full seconds (far past default respawn delay) -> MUST remain permanently eliminated & hidden!
    const snap = ctrl.exportSnapshot();
    for (let i = 0; i < 300; i++) {
      ai.update(0.1, {
        seed,
        matchState: snap,
        sampleGroundY: () => 0,
        resolveAiRespawnPose: () => ({ x: 100, y: 5, z: 100, yaw: 0 }),
      });
    }
    expect(AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC).toBeGreaterThan(0);
    expect(target.eliminated).toBe(true);
    expect(target.derezzed).toBe(true);
    expect(target.hp).toBe(0);
    expect(ai.toPosePacket(target).isGameOver).toBe(true);
    expect(ai.getMatchPilotInputs().find((p) => p.pilotId === 10001)?.alive).toBe(false);

    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const manager = new RemotePlayerManager({ scene, surfaceMaterial, maxSlots: 2 });
    manager.setDirectLocalPose(10001, ai.toPosePacket(target), {
      name: target.name,
      isAi: true,
      factionId: target.factionId,
    });
    manager.update(0.1, 30.0);
    expect(manager.isSlotVisible(10001)).toBe(false);
    expect(manager.getRemoteMapPilots().some((p) => p.playerId === 10001)).toBe(false);

    manager.dispose();
    surfaceMaterial.dispose();
  });
});
