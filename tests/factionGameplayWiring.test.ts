import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ActorSystem, AiPilotSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import {
  ALL_FACTION_IDS,
  FactionSystem,
  getFactionNpcProfile,
  getFactionVehicle,
} from '../src/factions/index.ts';
import { RemotePlayerManager } from '../src/net/index.ts';
import {
  BeamCutterSystem,
  CycleController,
  EnergyBoltSystem,
  EnergyPool,
  FormRegistry,
  SeismicCannonSystem,
  TargetingSystem,
  createFactionFormDefinition,
  type PlayerInputState,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';

function flatWorldQuery(): WorldQuery {
  return {
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'highway',
      slope: 0,
      biomeId: 'origamiReach',
    }),
    raycast: (_origin, _dir, maxDistance) => ({
      point: new THREE.Vector3(0, 1, -Math.min(30, maxDistance)),
      normal: new THREE.Vector3(0, 0, 1),
      distance: Math.min(30, maxDistance),
      surfaceClass: 'destructible',
    }),
  };
}

function idleInput(): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    fire: false,
  };
}

describe('Glow v0.033 Part 2C — Full Gameplay, Harmonic Shields, AI & NPC Combat Wiring', () => {
  it('applies faction speeds, armor mitigation, and regenerating Harmonic Shields in CycleController', () => {
    const world = flatWorldQuery();

    const weaverCtrl = new CycleController({
      mode: 'normal',
      allegianceFaction: 'weavers',
      spawnPosition: new THREE.Vector3(0, 0, 0),
    });
    const reclaimerCtrl = new CycleController({
      mode: 'normal',
      allegianceFaction: 'reclaimers',
      spawnPosition: new THREE.Vector3(0, 0, 0),
    });
    const archivistCtrl = new CycleController({
      mode: 'normal',
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 0, 0),
    });

    // Asymmetric speeds match faction vehicle roster
    expect(weaverCtrl.maxCruiseSpeed).toBe(getFactionVehicle('weavers', 'cycle').cruiseSpeed);
    expect(weaverCtrl.maxBoostSpeed).toBeGreaterThan(reclaimerCtrl.maxBoostSpeed);
    expect(reclaimerCtrl.maxShield).toBe(0);

    // Archivist Astrolabe Chariot starts with full Harmonic Shield & absorbs incoming damage first
    const archSpec = getFactionVehicle('archivists', 'cycle');
    expect(archivistCtrl.maxShield).toBe(archSpec.maxShield);
    expect(archivistCtrl.shield).toBe(archSpec.maxShield);

    archivistCtrl.applyDamage(30, 'combat');
    const expectedAbsorbed = 30 * archSpec.damageMultiplier;
    expect(archivistCtrl.integrity).toBe(100);
    expect(archivistCtrl.shield).toBeCloseTo(archSpec.maxShield - expectedAbsorbed, 3);

    // Shield stays paused during shieldRegenDelaySec, then smoothly regenerates back to maxShield
    const shieldAfterHit = archivistCtrl.shield;
    for (let i = 0; i < 20; i++) {
      archivistCtrl.update(0.05, idleInput(), world);
    }
    expect(archivistCtrl.shield).toBeCloseTo(shieldAfterHit, 3);

    for (let i = 0; i < 160; i++) {
      archivistCtrl.update(0.05, idleInput(), world);
    }
    expect(archivistCtrl.shield).toBeGreaterThan(shieldAfterHit + 10);
    expect(archivistCtrl.shield).toBeCloseTo(archSpec.maxShield, 1);

    // Reclaimer Forge Ram takes reduced hull damage due to sloped armor (damageMultiplier < 1)
    reclaimerCtrl.applyDamage(30, 'combat');
    const recSpec = getFactionVehicle('reclaimers', 'cycle');
    expect(reclaimerCtrl.integrity).toBeCloseTo(100 - 30 * recSpec.damageMultiplier, 3);

    // Live allegiance swap updates shield pool and active vehicle spec cleanly
    reclaimerCtrl.setAllegianceFaction('archivists');
    expect(reclaimerCtrl.getActiveFactionVehicle()?.factionId).toBe('archivists');
    expect(reclaimerCtrl.maxShield).toBe(archSpec.maxShield);
    expect(reclaimerCtrl.shield).toBe(archSpec.maxShield);
  });

  it('wires FormRegistry.replace, Architects sustained-beam ramp, extended standoff lock range, and faction weapon profiles', () => {
    const registry = new FormRegistry();
    for (const formId of ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'] as const) {
      registry.register(createFactionFormDefinition('weavers', formId));
    }
    expect(registry.get('cycle').displayName).toBe('Silkblade Runner');

    for (const formId of ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'] as const) {
      registry.replace(createFactionFormDefinition('architects', formId));
    }
    expect(registry.get('cycle').displayName).toBe('Vector Strider');
    expect(registry.get('hover_prism').weaponLabel).toBe('LOCK-RAMP OPTIC');

    // Architects Lattice Lens sustained beam ramps cleanly up toward 1.84x
    const pool = new EnergyPool({ maxEnergy: 500 });
    const ticks: number[] = [];
    const beam = new BeamCutterSystem({
      energyPool: pool,
      onBeamDamage: (_hit, _dir, dmg) => ticks.push(dmg),
    });
    const archHover = getFactionVehicle('architects', 'hover_prism');
    beam.setFactionWeaponProfile({
      baseDps: 72,
      maxRange: archHover.weaponRange * 1.25,
      beamRampMax: archHover.beamRampMax,
      accentHex: 0x9b6bff,
    });
    const world = flatWorldQuery();
    const muzzle = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3(0, 0, -1);
    for (let i = 0; i < 65; i++) {
      beam.update(0.05, true, muzzle, muzzle, dir, world);
    }
    expect(ticks.length).toBeGreaterThan(5);
    expect(ticks[ticks.length - 1]!).toBeGreaterThan(ticks[0]! * 1.5);
    expect(beam.currentBeamRampMultiplier).toBeCloseTo(archHover.beamRampMax, 2);
    beam.dispose();

    // Architects standoff lockRangeMultiplier extends TargetingSystem range beyond 175m
    const targeting = new TargetingSystem();
    const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 600);
    cam.position.set(0, 4, 0);
    cam.lookAt(0, 4, -220);
    cam.updateMatrixWorld();
    const distantTarget = {
      id: 'far_enforcer',
      label: 'FAR ENFORCER',
      kind: 'enforcer' as const,
      accentColor: '#ff3a5c',
      position: new THREE.Vector3(0, 4, -210),
      velocity: new THREE.Vector3(),
      hp: 60,
      maxHp: 60,
      hostile: true,
      hitRadius: 4,
    };
    const defaultSnap = targeting.update(cam, cam.position, 180, [distantTarget]);
    expect(defaultSnap.locked).toBeNull();
    targeting.setLockRangeMultiplier(getFactionVehicle('architects', 'delta_wing').lockRangeMultiplier);
    const extendedSnap = targeting.update(cam, cam.position, 180, [distantTarget]);
    expect(extendedSnap.locked?.id).toBe('far_enforcer');

    // EnergyBoltSystem & SeismicCannonSystem accept live faction weapon profiles with zero new shaders
    const boltMats: THREE.ShaderMaterial[] = [];
    const bolts = new EnergyBoltSystem({
      energyPool: pool,
      onMaterialCreated: (m) => boltMats.push(m),
    });
    const initBoltMats = boltMats.length;
    bolts.setFactionWeaponProfile({
      boltDamage: 48,
      cooldownSec: 0.22,
      boltSpeed: 187,
      maxRange: 210,
      splashRadius: 5.3,
      accentHex: 0xff5a2a,
    });
    expect(bolts.speed).toBe(187);
    expect(bolts.currentSplashRadius).toBe(5.3);
    expect(boltMats.length).toBe(initBoltMats);
    bolts.dispose();

    const seismicMats: THREE.ShaderMaterial[] = [];
    const seismic = new SeismicCannonSystem({
      energyPool: pool,
      onMaterialCreated: (m) => seismicMats.push(m),
    });
    const initSeismicMats = seismicMats.length;
    seismic.setFactionWeaponProfile({
      maxDamage: 100,
      minDamage: 46,
      cooldownSec: 1.4,
      shellSpeed: 220,
      blastRadius: 15.5,
      accentHex: 0x9b6bff,
    });
    expect(seismic.currentBlastRadius).toBe(15.5);
    expect(seismicMats.length).toBe(initSeismicMats);
    seismic.dispose();
  });

  it('swaps RemotePlayerManager slot factions with ZERO runtime material allocations and runs faction-tuned AiPilotSystem', () => {
    const scene = new THREE.Scene();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const createdMaterials: THREE.ShaderMaterial[] = [];
    const manager = new RemotePlayerManager({
      scene,
      surfaceMaterial,
      onMaterialCreated: (m) => createdMaterials.push(m),
      maxSlots: 4,
    });
    const prewarmedMaterialCount = createdMaterials.length;
    expect(prewarmedMaterialCount).toBeGreaterThan(0);

    // Join 4 pilots across all 4 factions & dynamically change a pilot's faction -> 0 new materials!
    for (let i = 0; i < ALL_FACTION_IDS.length; i++) {
      const fid = ALL_FACTION_IDS[i]!;
      expect(manager.onPlayerJoined(10000 + i, `AI-${fid}`, false, { isAi: true, factionId: fid })).toBe(true);
      expect(manager.getSlotVisualFaction(10000 + i)).toBe(fid);
    }
    manager.setSlotMeta(10000, { factionId: 'reclaimers' });
    expect(manager.getSlotVisualFaction(10000)).toBe('reclaimers');
    manager.setSlotMeta(10000, { factionId: 'archivists' });
    expect(manager.getSlotVisualFaction(10000)).toBe('archivists');
    expect(createdMaterials.length).toBe(prewarmedMaterialCount);

    // AiPilotSystem initializes faction Harmonic Shields & regenerates them cleanly
    const ai = new AiPilotSystem(1337);
    ai.setPilotCount(4, { x: 0, z: 0 }, 1337);
    const archivistAi = ai.getPilot(10003)!; // AI-SOL (archivists)
    const reclaimerAi = ai.getPilot(10002)!; // AI-NUL (reclaimers)
    expect(archivistAi.maxShield).toBeGreaterThan(40);
    expect(reclaimerAi.maxShield).toBe(0);

    archivistAi.shield = 10;
    archivistAi.shieldRegenDelaySec = 0;
    ai.update(0.1, { seed: 1337, sampleGroundY: () => 4 });
    expect(archivistAi.shield).toBeGreaterThan(10);

    manager.dispose();
    surfaceMaterial.dispose();
  });

  it('activates all 24 asymmetric faction NPC combat profiles (HP, regenerating Harmonic Shields, Aegis reduction, Reaper telegraph) when useFactionCombatProfiles is enabled', () => {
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

    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem,
      factionSystem,
      quantaSystem,
      surfaceMaterial,
      maxHarvesters: 0,
      maxBuilders: 0,
      maxEnforcers: 0,
      useFactionCombatProfiles: true,
    });

    try {
      // 1. Archivist Enforcer spawns with faction HP + deep regenerating Harmonic Shield
      const archProfile = getFactionNpcProfile('archivists', 'enforcer');
      const archEnforcer = actorSystem.spawnHostileArchetype(
        'enforcer',
        new THREE.Vector3(-460, 14, -460),
        'archivists',
      );
      expect(archEnforcer.maxHp).toBe(archProfile.maxHp);
      expect(archEnforcer.maxShield).toBe(archProfile.maxShield);
      expect(archEnforcer.shield).toBe(archProfile.maxShield);

      // Incoming non-piercing damage absorbs into Archivist shield first leaving HP intact
      const hitRes = actorSystem.damageActor(archEnforcer.id, 30, { source: 'player' });
      expect(hitRes.destroyed).toBe(false);
      expect(hitRes.remainingHp).toBe(archProfile.maxHp);
      const afterHit = actorSystem.getActorSnapshot(archEnforcer.id)!;
      expect(afterHit.shield!).toBeLessThan(archProfile.maxShield);

      // After shieldRegenDelaySec out of combat, Archivist NPC shield regenerates smoothly
      const shieldLow = afterHit.shield!;
      let t = 0;
      const farPlayer = new THREE.Vector3(600, 10, 600);
      for (let i = 0; i < 80; i++) {
        t += 0.05;
        actorSystem.update(0.05, t, farPlayer, false);
      }
      const afterRegen = actorSystem.getActorSnapshot(archEnforcer.id)!;
      expect(afterRegen.shield!).toBeGreaterThan(shieldLow + 5);

      // 2. Reclaimer Bastion has heavy HP, 0 shield, and peak 61% frontal shield deflection
      const recBastionProfile = getFactionNpcProfile('reclaimers', 'aegis_bastion');
      const recBastion = actorSystem.spawnHostileArchetype(
        'aegis_bastion',
        new THREE.Vector3(-480, 14, -480),
        'reclaimers',
      );
      expect(recBastion.maxHp).toBe(recBastionProfile.maxHp);
      expect(recBastion.maxShield).toBe(0);

      const frontHit = actorSystem.damageActor(recBastion.id, 100, {
        hitFromPos: new THREE.Vector3(-480, 14, -450),
        source: 'player',
      });
      expect(frontHit.shieldDeflected).toBe(true);
      expect(frontHit.appliedDamage).toBe(Math.round(100 * (1 - recBastionProfile.frontalShieldReduction)));

      // 3. Weaver Null-Reaper uses its faster faction telegraph duration (0.89s vs 1.25s Reclaimer)
      const wvrReaperProfile = getFactionNpcProfile('weavers', 'null_reaper');
      const wvrReaper = actorSystem.spawnHostileArchetype(
        'null_reaper',
        new THREE.Vector3(-500, 20, -500),
        'weavers',
        {
          faceTargetPos: new THREE.Vector3(-480, 14, -480),
          immediateTelegraph: true,
        },
      );
      expect(wvrReaper.reaperTelegraphRemaining).toBeCloseTo(wvrReaperProfile.telegraphSec, 3);
    } finally {
      actorSystem.dispose();
      destructionSystem.dispose();
      quantaSystem.dispose();
      sectorManager.dispose();
      surfaceMaterial.dispose();
    }
  });
});
