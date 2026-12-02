import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AEGIS_SHIELD_HALF_ANGLE_DEG,
  ActorSystem,
  BASTION_ORB_DAMAGE,
  BASTION_ORB_SPEED,
  GATE_SILENCE_HEAT_DROP,
  HEAT_COOLDOWN_DELAY_SEC,
  HEAT_COOL_RATE_PER_SEC,
  INTERCEPTOR_NEEDLE_DAMAGE,
  INTERCEPTOR_NEEDLE_SPEED,
  QuantaSystem,
  REAPER_LANCE_DAMAGE,
  REAPER_LANCE_SPEED,
  REAPER_LOCK_FREEZE_SEC,
  REAPER_TELEGRAPH_SEC,
  buildCombatArchetypeGeometry,
  computeGridHeatTier,
  computePredictiveLeadTarget,
  getHostileCapForHeatTier,
  selectHostileRoleForHeat,
  type SkirmishBoltEvent,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
  computeAlliedFactionPerks,
} from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';

function createCombatHarness(options?: {
  maxEnforcers?: number;
  onSkirmishBolt?: (ev: SkirmishBoltEvent) => void;
}) {
  const scene = new THREE.Scene();
  const surfaceMaterial = createVectorSurfaceMaterial();
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial,
    deltaLog,
    seed: 42019,
    streamRadius: 0,
    moteCount: 0,
  });
  sectorManager.warmupAround(-480, -480, 0);

  const factionSystem = new FactionSystem();
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
  const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
  const createdMaterials: THREE.ShaderMaterial[] = [];

  const actorSystem = new ActorSystem({
    scene,
    sectorManager,
    destructionSystem,
    factionSystem,
    quantaSystem,
    surfaceMaterial,
    maxHarvesters: 0,
    maxBuilders: 0,
    maxEnforcers: options?.maxEnforcers ?? 0,
    onMaterialCreated: (m) => createdMaterials.push(m),
    onSkirmishBolt: options?.onSkirmishBolt,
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
    sectorManager,
    factionSystem,
    quantaSystem,
    destructionSystem,
    actorSystem,
    createdMaterials,
    dispose,
  };
}

describe('v0.026A — Multi-Archetype Enemies, Predictive Lead-Aim, Grid Heat 0..4, Skirmishes & Allied Perks', () => {
  it('builds audited procedural Tron vector meshes for Interceptor, Aegis Bastion, and Null-Reaper across all 4 factions with zero new shaders', () => {
    const roles = ['interceptor', 'aegis_bastion', 'null_reaper'] as const;
    for (const role of roles) {
      for (const fid of ALL_FACTION_IDS) {
        const geom = buildCombatArchetypeGeometry(role, fid);
        const report = auditGeometry(geom, { maxTriangles: 15000 });
        expect(report.ok, `${role}/${fid}: ${report.issues.join(', ')}`).toBe(true);
        expect(report.triangleCount).toBeGreaterThan(24);
        geom.dispose();
      }
    }

    const h = createCombatHarness();
    const initialMatCount = h.createdMaterials.length;
    expect(initialMatCount).toBeGreaterThan(0);

    h.actorSystem.spawnHostileArchetype('interceptor', new THREE.Vector3(20, 15, 20), 'reclaimers');
    h.actorSystem.spawnHostileArchetype('aegis_bastion', new THREE.Vector3(-20, 12, 20), 'architects');
    h.actorSystem.spawnHostileArchetype('null_reaper', new THREE.Vector3(0, 14, -30), 'weavers');

    // Zero runtime material/shader allocations after constructor prewarm
    expect(h.createdMaterials.length).toBe(initialMatCount);
    expect(h.actorSystem.getStats().interceptors).toBe(1);
    expect(h.actorSystem.getStats().aegisBastions).toBe(1);
    expect(h.actorSystem.getStats().nullReapers).toBe(1);
    expect(h.actorSystem.getStats().totalHostiles).toBe(3);

    h.dispose();
  });

  it('computes capped predictive lead-aim (<=0.55s) and leads moving players with Enforcer bolts', () => {
    const shooter = new THREE.Vector3(0, 10, 0);
    const target = new THREE.Vector3(0, 10, 39); // dist = 39m, speed = 78 m/s -> lead = 0.5s
    const vel = new THREE.Vector3(40, 0, 0);

    const lead = computePredictiveLeadTarget(shooter, target, vel, 78, 0.55);
    expect(lead.x).toBeCloseTo(20, 3);
    expect(lead.z).toBeCloseTo(39, 3);

    // Far target caps strictly at maxLeadSec = 0.55s
    const farTarget = new THREE.Vector3(0, 10, 200);
    const capped = computePredictiveLeadTarget(shooter, farTarget, vel, 78, 0.55);
    expect(capped.x).toBeCloseTo(40 * 0.55, 3);

    // Zero or omitted velocity aims straight at targetPos
    const stationary = computePredictiveLeadTarget(shooter, target, undefined, 78, 0.55);
    expect(stationary.distanceTo(target)).toBeLessThan(1e-6);

    // Live Enforcer fires bolts angled ahead of a fast-moving player when playerVelocity is supplied
    const h = createCombatHarness();
    h.factionSystem.adjustStanding('reclaimers', -40);
    h.actorSystem.spawnHostileArchetype('enforcer', new THREE.Vector3(0, 12, -45), 'reclaimers');

    const playerPos = new THREE.Vector3(0, 2, 0);
    const playerVelocity = new THREE.Vector3(55, 0, 0); // strafing rapidly +X
    let t = 0;
    let firedBolt: ReturnType<ActorSystem['getActiveHostileBolts']>[number] | undefined;
    for (let i = 0; i < 80 && !firedBolt; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true, { playerVelocity });
      const bolts = h.actorSystem.getActiveHostileBolts();
      if (bolts.length > 0) firedBolt = bolts[0];
    }

    expect(firedBolt).toBeDefined();
    // Bolt must aim noticeably toward +X ahead of playerPos.x = 0
    expect(firedBolt!.velocity.x).toBeGreaterThan(8);

    h.dispose();
  });

  it('flies Interceptors in full 3D after high-altitude players and fires twin rapid plasma needles (9 DMG, 108 m/s)', () => {
    const h = createCombatHarness();
    h.factionSystem.adjustStanding('reclaimers', -40);
    const snap = h.actorSystem.spawnHostileArchetype(
      'interceptor',
      new THREE.Vector3(0, 10, -45),
      'reclaimers',
    );
    expect(snap.hp).toBe(42);
    expect(snap.maxHp).toBe(42);

    const highPlayer = new THREE.Vector3(0, 38, 0);
    let t = 0;
    let bolts: ReturnType<ActorSystem['getActiveHostileBolts']> = [];
    for (let i = 0; i < 90; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, highPlayer, true, { playerVelocity: new THREE.Vector3(20, 0, 0) });
      const active = h.actorSystem.getActiveHostileBolts();
      if (active.length >= 2) {
        bolts = active;
        break;
      }
    }

    expect(bolts.length).toBeGreaterThanOrEqual(2);
    expect(bolts[0]!.damage).toBe(INTERCEPTOR_NEEDLE_DAMAGE);
    expect(bolts[0]!.velocity.length()).toBeCloseTo(INTERCEPTOR_NEEDLE_SPEED, 1);

    // Climbed in 3D toward high-altitude player
    const after = h.actorSystem.getActorSnapshot(snap.id)!;
    expect(after.position.y).toBeGreaterThan(22);

    h.dispose();
  });

  it('deflects 75% frontal damage within +/-55 deg on Aegis Bastion while flanks and shieldPiercing deal full damage, and fires heavy plasma orbs', () => {
    const h = createCombatHarness();
    const pos = new THREE.Vector3(0, 12, 0);
    const bastion = h.actorSystem.spawnHostileArchetype('aegis_bastion', pos, 'architects');
    expect(bastion.hp).toBe(140);
    expect(bastion.maxHp).toBe(140);
    expect(AEGIS_SHIELD_HALF_ANGLE_DEG).toBe(55);

    // Default facingDir is +Z: straight-ahead shot (+Z) deflects 75% (40 -> 10)
    const frontHit = h.actorSystem.damageActor(bastion.id, 40, {
      hitFromPos: new THREE.Vector3(0, 12, 30),
    });
    expect(frontHit.handled).toBe(true);
    expect(frontHit.shieldDeflected).toBe(true);
    expect(frontHit.appliedDamage).toBe(10);
    expect(frontHit.remainingHp).toBe(130);

    // Angled frontal shot at +40 deg (still inside +/-55 deg cone) -> deflected!
    const ang40 = (40 * Math.PI) / 180;
    const angledHit = h.actorSystem.damageActor(bastion.id, 20, {
      hitFromPos: new THREE.Vector3(Math.sin(ang40) * 30, 12, Math.cos(ang40) * 30),
    });
    expect(angledHit.shieldDeflected).toBe(true);
    expect(angledHit.appliedDamage).toBe(5);
    expect(angledHit.remainingHp).toBe(125);

    // Flanking side shot at +85 deg (outside +/-55 deg cone) -> full 100% damage!
    const flankHit = h.actorSystem.damageActor(bastion.id, 40, {
      hitFromPos: new THREE.Vector3(30, 12, 2),
    });
    expect(flankHit.shieldDeflected).toBe(false);
    expect(flankHit.appliedDamage).toBe(40);
    expect(flankHit.remainingHp).toBe(85);

    // Rear shot (-Z) -> full 100% damage!
    const rearHit = h.actorSystem.damageActor(bastion.id, 35, {
      hitFromPos: new THREE.Vector3(0, 12, -30),
    });
    expect(rearHit.shieldDeflected).toBe(false);
    expect(rearHit.appliedDamage).toBe(35);
    expect(rearHit.remainingHp).toBe(50);

    // Frontal shot WITH shieldPiercing: true (Hover-Prism Mirror-Ricochet Beam!) -> bypasses shield!
    const pierceHit = h.actorSystem.damageActor(bastion.id, 40, {
      hitFromPos: new THREE.Vector3(0, 12, 30),
      shieldPiercing: true,
    });
    expect(pierceHit.shieldDeflected).toBe(false);
    expect(pierceHit.appliedDamage).toBe(40);
    expect(pierceHit.remainingHp).toBe(10);

    // Legacy 4-arg signature backwards compatibility: frontal shot direction (-Z) still deflects & respects min 4 dmg
    const legacyFront = h.actorSystem.damageActor(
      bastion.id,
      8,
      new THREE.Vector3(0, 12, 4),
      new THREE.Vector3(0, 0, -1),
    );
    expect(legacyFront.shieldDeflected).toBe(true);
    expect(legacyFront.appliedDamage).toBe(4);
    expect(legacyFront.remainingHp).toBe(6);

    // Heavy slow plasma orb firing check (18 DMG, 64 m/s)
    h.factionSystem.adjustStanding('architects', -40);
    let t = 0;
    let orb: ReturnType<ActorSystem['getActiveHostileBolts']>[number] | undefined;
    const playerPos = new THREE.Vector3(0, 4, 42);
    for (let i = 0; i < 100 && !orb; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true);
      const active = h.actorSystem.getActiveHostileBolts();
      if (active.length > 0) orb = active[0];
    }
    expect(orb).toBeDefined();
    expect(orb!.damage).toBe(BASTION_ORB_DAMAGE);
    expect(orb!.velocity.length()).toBeCloseTo(BASTION_ORB_SPEED, 1);

    h.dispose();
  });

  it('executes Null-Reaper 1.15s crimson sightline telegraph with final 0.35s aim freeze before firing 26 DMG / 145 m/s Rail-Lance', () => {
    const h = createCombatHarness();
    h.factionSystem.adjustStanding('architects', -40);
    const groundY = h.sectorManager.sampleSurface(-480, -480).height;
    const reaper = h.actorSystem.spawnHostileArchetype(
      'null_reaper',
      new THREE.Vector3(-480, groundY + 26, -532),
      'architects',
    );
    expect(reaper.hp).toBe(115);
    expect(reaper.maxHp).toBe(115);

    const playerPos = new THREE.Vector3(-480, groundY + 14, -480);
    const frozenTarget = new THREE.Vector3(-480, groundY + 15, -480);
    let t = 0;
    let sawTrackingTelegraph = false;
    let sawFrozenTelegraph = false;
    let dodgeApplied = false;
    let railLance: ReturnType<ActorSystem['getActiveHostileBolts']>[number] | undefined;

    for (let i = 0; i < 120 && !railLance; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true);
      const snap = h.actorSystem.getActorSnapshot(reaper.id)!;
      if ((snap.reaperTelegraphRemaining ?? 0) > REAPER_LOCK_FREEZE_SEC) {
        sawTrackingTelegraph = true;
        expect(snap.reaperAimFrozen).toBe(false);
        expect(snap.reaperTelegraphRemaining).toBeLessThanOrEqual(REAPER_TELEGRAPH_SEC);
      } else if ((snap.reaperTelegraphRemaining ?? 0) > 0) {
        sawFrozenTelegraph = true;
        expect(snap.reaperAimFrozen).toBe(true);
        if (!dodgeApplied) {
          // Player boost-dodges sharply sideways perpendicular to the Reaper sightline during final 0.35s freeze!
          const toPlayer = playerPos.clone().sub(snap.position);
          const perp = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize();
          playerPos.addScaledVector(perp, 35);
          dodgeApplied = true;
        }
      }

      const bolts = h.actorSystem.getActiveHostileBolts();
      if (bolts.length > 0) {
        railLance = bolts[0];
      }
    }

    expect(sawTrackingTelegraph).toBe(true);
    expect(sawFrozenTelegraph).toBe(true);
    expect(railLance).toBeDefined();
    expect(railLance!.damage).toBe(REAPER_LANCE_DAMAGE);
    expect(railLance!.velocity.length()).toBeCloseTo(REAPER_LANCE_SPEED, 1);

    // Rail-Lance ray passes dead-on through frozen pre-dodge position and cleanly misses the dodged player!
    const lanceRay = new THREE.Ray(railLance!.position, railLance!.velocity.clone().normalize());
    expect(lanceRay.distanceToPoint(frozenTarget)).toBeLessThan(1.5);
    expect(lanceRay.distanceToPoint(new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z))).toBeGreaterThan(20);

    h.dispose();
  });

  it('escalates Grid Heat across tiers 0..4, cools after 8s with multiplier, drops -35 on gate silence, and resets to 0', () => {
    expect(computeGridHeatTier(0)).toEqual({ tier: 0, label: 'CLEAR' });
    expect(computeGridHeatTier(15)).toEqual({ tier: 1, label: 'TRACED' });
    expect(computeGridHeatTier(35)).toEqual({ tier: 2, label: 'PURSUIT' });
    expect(computeGridHeatTier(60)).toEqual({ tier: 3, label: 'LOCKDOWN' });
    expect(computeGridHeatTier(85)).toEqual({ tier: 4, label: 'APEX HUNT' });

    expect(getHostileCapForHeatTier(0)).toBe(4);
    expect(getHostileCapForHeatTier(1)).toBe(4);
    expect(getHostileCapForHeatTier(2)).toBe(5);
    expect(getHostileCapForHeatTier(3)).toBe(6);
    expect(getHostileCapForHeatTier(4)).toBe(7);

    const zeroCounts = { enforcers: 0, interceptors: 0, aegisBastions: 0, nullReapers: 0 };
    expect(selectHostileRoleForHeat(0, 2, zeroCounts)).toBe('enforcer');
    expect(selectHostileRoleForHeat(0, 22, zeroCounts)).toBe('interceptor');
    expect(selectHostileRoleForHeat(2, 2, zeroCounts)).toBe('interceptor');
    expect(selectHostileRoleForHeat(3, 2, zeroCounts)).toBe('aegis_bastion');
    expect(selectHostileRoleForHeat(4, 2, zeroCounts)).toBe('null_reaper');

    const h = createCombatHarness({ maxEnforcers: 2 });
    const playerPos = new THREE.Vector3(-480, 2, -480);

    h.actorSystem.addHeat(92, playerPos);
    expect(h.actorSystem.getGridHeat()).toEqual({ value: 92, tier: 4, label: 'APEX HUNT' });

    // During first 8s combat cooldown delay, Heat must NOT passively cool
    let t = 0;
    for (let i = 0; i < Math.floor((HEAT_COOLDOWN_DELAY_SEC - 0.5) / 0.05); i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, false);
    }
    expect(h.actorSystem.getGridHeat().value).toBeCloseTo(92, 4);

    // Advance past 8s delay + 2s passive cooling at 1.0x -> cools ~7.6
    for (let i = 0; i < Math.round(2.5 / 0.05); i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, false);
    }
    const cooled1x = h.actorSystem.getGridHeat().value;
    expect(cooled1x).toBeLessThan(92 - HEAT_COOL_RATE_PER_SEC * 1.5);

    // Apply 1.8x Entropy/Archivist heat cooldown multiplier -> cools 1.8x faster over 2s
    h.actorSystem.setHeatCooldownMultiplier(1.8);
    const beforeMult = h.actorSystem.getGridHeat().value;
    for (let i = 0; i < Math.round(2.0 / 0.05); i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, false);
    }
    const dropped = beforeMult - h.actorSystem.getGridHeat().value;
    expect(dropped).toBeCloseTo(HEAT_COOL_RATE_PER_SEC * 1.8 * 2.0, 1);

    // Silencing a live Relay Gate immediately cools Heat by -35 (and only once!)
    const gate = h.actorSystem.getRelayGateStates().find((g) => g.live)!;
    expect(gate).toBeDefined();
    h.actorSystem.addHeat(100);
    expect(h.actorSystem.getGridHeat().value).toBe(100);
    expect(h.actorSystem.notifyGateDestroyed(gate.gateId)).toBe(true);
    expect(h.actorSystem.getGridHeat().value).toBe(100 - GATE_SILENCE_HEAT_DROP);
    // Calling again on already-silenced gate does not double-cool
    h.actorSystem.notifyGateDestroyed(gate.gateId);
    expect(h.actorSystem.getGridHeat().value).toBe(100 - GATE_SILENCE_HEAT_DROP);

    // reset() resets gridHeat cleanly to 0
    h.actorSystem.reset();
    expect(h.actorSystem.getGridHeat()).toEqual({ value: 0, tier: 0, label: 'CLEAR' });

    h.dispose();
  });

  it('stuns pursuing hostiles with stunActor, interrupting Null-Reaper lock-ons and dealing trap damage', () => {
    const h = createCombatHarness();
    h.factionSystem.adjustStanding('architects', -40);
    const groundY = h.sectorManager.sampleSurface(-480, -480).height;
    const reaper = h.actorSystem.spawnHostileArchetype(
      'null_reaper',
      new THREE.Vector3(-480, groundY + 26, -525),
      'architects',
    );
    const bastion = h.actorSystem.spawnHostileArchetype(
      'aegis_bastion',
      new THREE.Vector3(-455, groundY + 12, -525),
      'architects',
    );

    // Advance until Null-Reaper enters sightline telegraph
    const playerPos = new THREE.Vector3(-480, groundY + 14, -480);
    let t = 0;
    for (let i = 0; i < 80; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true);
      if ((h.actorSystem.getActorSnapshot(reaper.id)?.reaperTelegraphRemaining ?? 0) > 0) break;
    }
    expect(h.actorSystem.getActorSnapshot(reaper.id)!.reaperTelegraphRemaining).toBeGreaterThan(0);

    // Stun the Reaper for 2.2s + 25 trap damage -> lock-on aborted & stunned
    const stunRes = h.actorSystem.stunActor(reaper.id, 2.2, 25);
    expect(stunRes.handled).toBe(true);
    expect(stunRes.stunned).toBe(true);
    expect(stunRes.destroyed).toBe(false);
    expect(stunRes.remainingHp).toBe(90);
    expect(h.actorSystem.getActorSnapshot(reaper.id)!.reaperTelegraphRemaining).toBe(0);
    expect(h.actorSystem.getActorSnapshot(reaper.id)!.stunRemaining).toBeCloseTo(2.2, 3);

    // Stun + damage on Bastion pierces frontal shield cleanly
    const bastionStun = h.actorSystem.stunActor(bastion.id, 1.5, 30);
    expect(bastionStun.remainingHp).toBe(110);

    // While stunned for 1.0s, Reaper fires zero bolts
    for (let i = 0; i < 20; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, playerPos, true);
    }
    const reaperBolts = h.actorSystem
      .getActiveHostileBolts()
      .filter((b) => b.sourceActorId === reaper.id);
    expect(reaperBolts.length).toBe(0);

    h.dispose();
  });

  it('runs living inter-faction border skirmishes using 2v2 coalition enemies without penalizing player standing', () => {
    const skirmishEvents: SkirmishBoltEvent[] = [];
    const h = createCombatHarness({
      onSkirmishBolt: (ev) => skirmishEvents.push(ev),
    });

    // Architects (Iron Concord) rival Weavers (Harmonic Pact)
    expect(FACTION_DEFINITIONS.architects.rival).toBe('weavers');

    const arcEnforcer = h.actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(-480, 14, -480),
      'architects',
    );
    const wvrHarvester = h.actorSystem.spawnActorAt(
      'harvester',
      'weavers',
      new THREE.Vector3(-435, 14, -480),
      10,
    );
    const initialHarvesterHp = wvrHarvester.hp!;

    // Player is far outside aggro range (260m away)
    const farPlayer = new THREE.Vector3(-480, 2, -220);
    let t = 0;
    for (let i = 0; i < 90; i++) {
      t += 0.05;
      h.actorSystem.update(0.05, t, farPlayer, true);
    }

    expect(skirmishEvents.length).toBeGreaterThanOrEqual(1);
    expect(skirmishEvents[0]!.attackerId).toBe(arcEnforcer.id);
    expect(skirmishEvents[0]!.attackerFactionId).toBe('architects');
    expect(skirmishEvents[0]!.targetId).toBe(wvrHarvester.id);
    expect(skirmishEvents[0]!.targetFactionId).toBe('weavers');

    // Rival took skirmish damage while player standings remained completely untouched (0)
    const afterHarvester = h.actorSystem.getActorSnapshot(wvrHarvester.id);
    expect(afterHarvester === null || (afterHarvester.hp ?? 0) < initialHarvesterHp).toBe(true);
    expect(h.factionSystem.getStanding('weavers')).toBe(0);
    expect(h.factionSystem.getStanding('architects')).toBe(0);

    h.dispose();
  });

  it('computes all 4 real AlliedFactionPerks cleanly via FactionSystem.getAlliedPerks() and computeAlliedFactionPerks()', () => {
    const factions = new FactionSystem();

    // Neutral baseline: no perks active
    const base = factions.getAlliedPerks();
    expect(base.activeAllies).toEqual([]);
    expect(base.beamEnergyDiscount).toBe(0);
    expect(base.boostEnergyRegenBonus).toBe(0);
    expect(base.weaponDamageBonus).toBe(0);
    expect(base.seismicReloadDiscount).toBe(0);
    expect(base.cycleTopSpeedBonus).toBe(0);
    expect(base.heatCooldownMultiplier).toBe(1.0);
    expect(base.perkLabels).toEqual([]);

    // 1. Architects allied (+35) -> -22% Beam energy
    factions.adjustStanding('architects', 35);
    expect(factions.getAlliedPerks().beamEnergyDiscount).toBe(0.22);
    expect(factions.getAlliedPerks().perkLabels).toContain('ARC: -22% BEAM E');

    // 2. Weavers allied (+35) -> +25% Boost/Energy regen
    factions.adjustStanding('weavers', 35);
    expect(factions.getAlliedPerks().boostEnergyRegenBonus).toBe(0.25);
    expect(factions.getAlliedPerks().perkLabels).toContain('WVR: +25% E REGEN');

    // 3. Reclaimers allied (+35) -> +18% Weapon DMG & -18% Seismic reload
    factions.adjustStanding('reclaimers', 35);
    expect(factions.getAlliedPerks().weaponDamageBonus).toBe(0.18);
    expect(factions.getAlliedPerks().seismicReloadDiscount).toBe(0.18);
    expect(factions.getAlliedPerks().perkLabels).toContain('REC: +18% DMG / -18% SEISMIC');

    // 4. Archivists allied (+35) -> +12% Cycle top speed & 1.8x Heat cooldown
    factions.adjustStanding('archivists', 35);
    const allPerks = factions.getAlliedPerks();
    expect(allPerks.activeAllies).toEqual(['architects', 'reclaimers', 'weavers', 'archivists']);
    expect(allPerks.cycleTopSpeedBonus).toBe(0.12);
    expect(allPerks.heatCooldownMultiplier).toBe(1.8);
    expect(allPerks.perkLabels.length).toBe(4);

    // Pure helper produces identical result from plain record
    const purePerks = computeAlliedFactionPerks({
      architects: 40,
      reclaimers: 35,
      weavers: 50,
      archivists: 100,
    });
    expect(purePerks).toEqual(allPerks);
  });
});
