import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem } from '../src/destruction/index.ts';
import {
  COALITION_MEMBERS,
  FACTION_IDENTITIES,
  formatDiplomacyPreview,
  getCoalitionAlly,
  getCoalitionEnemies,
  getCoalitionStandingsForAllegiance,
  getFactionIdentity,
  getProtectedFactionsForAllegiance,
  isCoalitionAlly,
  isCoalitionEnemy,
  isFactionProtectedByAllegiance,
} from '../src/factions/coalitions.ts';
import { ALL_FACTION_IDS, FactionSystem, type FactionId } from '../src/factions/factionSystem.ts';
import { createVectorSurfaceMaterial, defaultShaderRegistry } from '../src/render/index.ts';
import { SectorManager } from '../src/world/index.ts';
import {
  BORDER_ZONE_WIDTH,
  FRONTIER_HALF_WIDTH,
  GRID_HALF_EXTENT,
  GRID_PLAYABLE_SOFT_LIMIT,
  NEXUS_PEACEKEEPER_RADIUS,
  NEXUS_RADIUS,
  clampToPlayableGrid,
  classifyGridZone,
  getBorderCheckpoints,
  getBorderPerimeterPylons,
  getFactionHomeSanctuary,
  getNexusPeacekeeperAnchors,
  isInsideNeutralNexus,
} from '../src/world/gridGeography.ts';

function forwardFromYaw(yaw: number): { readonly x: number; readonly z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

describe('v0.032A — 2v2 Coalition War & Locked Faction Identities', () => {
  it('enforces symmetric 2v2 coalition war rules, friendly-fire protection, and standings', () => {
    expect(COALITION_MEMBERS.harmonic_pact).toEqual(['weavers', 'archivists']);
    expect(COALITION_MEMBERS.iron_concord).toEqual(['architects', 'reclaimers']);

    for (const id of ALL_FACTION_IDS) {
      const identity = getFactionIdentity(id);
      const ally = getCoalitionAlly(id);
      const enemies = getCoalitionEnemies(id);

      expect(identity).toBe(FACTION_IDENTITIES[id]);
      expect(getCoalitionAlly(ally)).toBe(id);
      expect(isCoalitionAlly(id, id)).toBe(true);
      expect(isCoalitionAlly(id, ally)).toBe(true);
      expect(isCoalitionEnemy(id, id)).toBe(false);
      expect(isCoalitionEnemy(id, ally)).toBe(false);

      // Hex-to-RGB 1-to-1 lock verification
      const [r, g, b] = identity.primaryRgb;
      const reconstructed =
        '#' +
        [r, g, b]
          .map((c) => Math.round(c * 255).toString(16).padStart(2, '0'))
          .join('');
      expect(reconstructed).toBe(identity.primaryHex);

      // Friendly fire protection covers BOTH home faction and coalition ally
      const protectedPair = getProtectedFactionsForAllegiance(id);
      expect(protectedPair).toEqual([id, ally]);
      expect(isFactionProtectedByAllegiance(id, id)).toBe(true);
      expect(isFactionProtectedByAllegiance(ally, id)).toBe(true);
      expect(isFactionProtectedByAllegiance(null, id)).toBe(false);
      expect(isFactionProtectedByAllegiance(id, undefined)).toBe(false);

      // Opposing coalition factions are enemies and never protected
      expect(enemies).toHaveLength(2);
      for (const enemy of enemies) {
        expect(isCoalitionEnemy(id, enemy)).toBe(true);
        expect(isCoalitionAlly(id, enemy)).toBe(false);
        expect(isFactionProtectedByAllegiance(enemy, id)).toBe(false);
      }

      // Initial standings: home +60, ally +45, both enemies -55
      const standings = getCoalitionStandingsForAllegiance(id);
      expect(standings[id]).toBe(60);
      expect(standings[ally]).toBe(45);
      expect(standings[enemies[0]]).toBe(-55);
      expect(standings[enemies[1]]).toBe(-55);

      // Diplomacy preview lines include coalition, home, ally, and both enemies
      const preview = formatDiplomacyPreview(id);
      expect(preview.coalitionLabel).toBe(identity.coalitionName);
      expect(preview.homeLine).toContain(identity.name);
      expect(preview.allyLine).toContain(FACTION_IDENTITIES[ally].name);
      expect(preview.enemyLine).toContain(FACTION_IDENTITIES[enemies[0]].name);
      expect(preview.enemyLine).toContain(FACTION_IDENTITIES[enemies[1]].name);
    }
  });
});

describe('v0.032A — Bounded 3.2 km Checkerboard Grid Geography', () => {
  it('places all 4 factions in checkerboard quadrants where every faction directly borders both coalition enemies across the 190m frontier', () => {
    const samples: ReadonlyArray<{
      readonly x: number;
      readonly z: number;
      readonly factionId: FactionId;
      readonly quadrant: 'NW' | 'NE' | 'SW' | 'SE';
    }> = [
      { x: -600, z: -600, factionId: 'weavers', quadrant: 'NW' },
      { x: 600, z: -600, factionId: 'architects', quadrant: 'NE' },
      { x: -600, z: 600, factionId: 'reclaimers', quadrant: 'SW' },
      { x: 600, z: 600, factionId: 'archivists', quadrant: 'SE' },
    ];

    for (const s of samples) {
      const zone = classifyGridZone(s.x, s.z);
      expect(zone.kind).toBe('faction');
      expect(zone.factionId).toBe(s.factionId);
      expect(zone.quadrant).toBe(s.quadrant);
      expect(zone.biomeId).toBe(FACTION_IDENTITIES[s.factionId].homeBiomeId);
      expect(zone.isBorderBand).toBe(false);

      // Crossing the X=0 frontier lands in one coalition enemy; crossing Z=0 lands in the other
      const acrossX = classifyGridZone(-s.x, s.z);
      const acrossZ = classifyGridZone(s.x, -s.z);
      const diagonal = classifyGridZone(-s.x, -s.z);

      expect(acrossX.factionId).not.toBeNull();
      expect(acrossZ.factionId).not.toBeNull();
      expect(diagonal.factionId).not.toBeNull();

      expect(isCoalitionEnemy(s.factionId, acrossX.factionId!)).toBe(true);
      expect(isCoalitionEnemy(s.factionId, acrossZ.factionId!)).toBe(true);
      expect(acrossX.factionId).not.toBe(acrossZ.factionId);
      expect(diagonal.factionId).toBe(getCoalitionAlly(s.factionId));
    }
  });

  it('classifies Central Neutral Nexus, Neutral Frontier corridors, border bands, and Outer Rim accurately', () => {
    // Central Neutral Nexus (<= 200m)
    const origin = classifyGridZone(0, 0);
    expect(origin.kind).toBe('nexus');
    expect(origin.factionId).toBeNull();
    expect(origin.biomeId).toBe('neutral_nexus');
    expect(origin.quadrant).toBeNull();
    expect(origin.distanceFromNexus).toBe(0);
    expect(origin.distanceToBoundary).toBe(GRID_HALF_EXTENT);

    expect(classifyGridZone(NEXUS_RADIUS, 0).kind).toBe('nexus');
    expect(isInsideNeutralNexus(0, NEXUS_RADIUS)).toBe(true);
    expect(isInsideNeutralNexus(0, NEXUS_RADIUS + 10)).toBe(false);
    expect(isInsideNeutralNexus(0, NEXUS_PEACEKEEPER_RADIUS, true)).toBe(true);
    expect(isInsideNeutralNexus(0, NEXUS_PEACEKEEPER_RADIUS + 1, true)).toBe(false);

    // Neutral Frontier corridors (|x| <= 95 or |z| <= 95 outside Nexus)
    const northFrontier = classifyGridZone(0, -500);
    expect(northFrontier.kind).toBe('frontier');
    expect(northFrontier.factionId).toBeNull();
    expect(northFrontier.biomeId).toBe('neutral_frontier');

    const eastFrontierEdge = classifyGridZone(500, FRONTIER_HALF_WIDTH);
    expect(eastFrontierEdge.kind).toBe('frontier');
    expect(eastFrontierEdge.isBorderBand).toBe(false);

    // Fortified border band (95 < coord <= 143)
    const borderInner = classifyGridZone(FRONTIER_HALF_WIDTH + 1, 500);
    expect(borderInner.kind).toBe('faction');
    expect(borderInner.factionId).toBe('archivists');
    expect(borderInner.isBorderBand).toBe(true);

    const borderOuter = classifyGridZone(FRONTIER_HALF_WIDTH + BORDER_ZONE_WIDTH, 500);
    expect(borderOuter.kind).toBe('faction');
    expect(borderOuter.isBorderBand).toBe(true);

    const pastBorder = classifyGridZone(FRONTIER_HALF_WIDTH + BORDER_ZONE_WIDTH + 1, 500);
    expect(pastBorder.kind).toBe('faction');
    expect(pastBorder.isBorderBand).toBe(false);

    // Outer Rim (> 1600m)
    const outsideX = classifyGridZone(GRID_HALF_EXTENT + 1, 0);
    expect(outsideX.kind).toBe('outer_rim');
    expect(outsideX.factionId).toBeNull();
    expect(outsideX.distanceToBoundary).toBe(-1);

    const outsideZ = classifyGridZone(-400, -(GRID_HALF_EXTENT + 25));
    expect(outsideZ.kind).toBe('outer_rim');
    expect(outsideZ.distanceToBoundary).toBe(-25);
  });

  it('clamps out-of-bounds positions to the playable limit with unit inward pushback normals', () => {
    const inside = clampToPlayableGrid(400, -900);
    expect(inside).toEqual({ x: 400, z: -900, clamped: false, normalX: 0, normalZ: 0 });

    const eastClamp = clampToPlayableGrid(1700, 200);
    expect(eastClamp.clamped).toBe(true);
    expect(eastClamp.x).toBe(GRID_PLAYABLE_SOFT_LIMIT);
    expect(eastClamp.z).toBe(200);
    expect(eastClamp.normalX).toBe(-1);
    expect(eastClamp.normalZ).toBe(0);

    const cornerClamp = clampToPlayableGrid(-1900, 1800, 0);
    expect(cornerClamp.clamped).toBe(true);
    expect(cornerClamp.x).toBe(-GRID_HALF_EXTENT);
    expect(cornerClamp.z).toBe(GRID_HALF_EXTENT);
    expect(cornerClamp.normalX).toBeCloseTo(Math.SQRT1_2, 6);
    expect(cornerClamp.normalZ).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(Math.hypot(cornerClamp.normalX, cornerClamp.normalZ)).toBeCloseTo(1, 6);
  });

  it('places all 4 Home Sanctuaries strictly inside their faction territory facing the Central Nexus', () => {
    for (const id of ALL_FACTION_IDS) {
      const sanctuary = getFactionHomeSanctuary(id);
      const zone = classifyGridZone(sanctuary.x, sanctuary.z);

      expect(sanctuary.factionId).toBe(id);
      expect(Math.abs(sanctuary.x)).toBe(480);
      expect(Math.abs(sanctuary.z)).toBe(480);
      expect(zone.kind).toBe('faction');
      expect(zone.factionId).toBe(id);
      expect(zone.isBorderBand).toBe(false);

      // Forward vector from yaw must point cleanly toward the Central Nexus (0, 0)
      const fwd = forwardFromYaw(sanctuary.yaw);
      const dist = Math.hypot(sanctuary.x, sanctuary.z);
      const toNexusX = -sanctuary.x / dist;
      const toNexusZ = -sanctuary.z / dist;
      expect(fwd.x * toNexusX + fwd.z * toNexusZ).toBeCloseTo(1, 6);
    }
  });

  it('places all 16 Border Checkpoints inside each faction border band facing outward into the Neutral Frontier', () => {
    const checkpoints = getBorderCheckpoints();
    expect(checkpoints).toHaveLength(16);

    const uniqueIds = new Set(checkpoints.map((c) => c.id));
    expect(uniqueIds.size).toBe(16);

    for (const id of ALL_FACTION_IDS) {
      const owned = checkpoints.filter((c) => c.factionId === id);
      expect(owned).toHaveLength(4);
      expect(owned.filter((c) => c.axis === 'x')).toHaveLength(2);
      expect(owned.filter((c) => c.axis === 'z')).toHaveLength(2);
    }

    for (const cp of checkpoints) {
      const zone = classifyGridZone(cp.x, cp.z);
      expect(zone.kind).toBe('faction');
      expect(zone.factionId).toBe(cp.factionId);
      expect(zone.isBorderBand).toBe(true);

      // Stepping 30m along facingYaw must cross directly into the Neutral Frontier
      const fwd = forwardFromYaw(cp.facingYaw);
      const ahead = classifyGridZone(cp.x + fwd.x * 30, cp.z + fwd.z * 30);
      expect(ahead.kind).toBe('frontier');

      if (cp.axis === 'x') {
        expect(Math.abs(cp.x)).toBe(116);
        expect(Math.abs(fwd.x)).toBeCloseTo(1, 6);
        expect(Math.abs(fwd.z)).toBeCloseTo(0, 6);
      } else {
        expect(Math.abs(cp.z)).toBe(116);
        expect(Math.abs(fwd.x)).toBeCloseTo(0, 6);
        expect(Math.abs(fwd.z)).toBeCloseTo(1, 6);
      }
    }
  });

  it('places deterministic perimeter pylons inside border bands and 4 cardinal Peacekeeper anchors inside the Nexus', () => {
    const pylons = getBorderPerimeterPylons();
    expect(pylons.length).toBeGreaterThanOrEqual(64);
    expect(new Set(pylons.map((p) => p.id)).size).toBe(pylons.length);

    for (const pylon of pylons) {
      const zone = classifyGridZone(pylon.x, pylon.z);
      expect(zone.kind).toBe('faction');
      expect(zone.factionId).toBe(pylon.factionId);
      expect(zone.isBorderBand).toBe(true);
    }

    const anchors = getNexusPeacekeeperAnchors();
    expect(anchors).toHaveLength(4);
    for (const anchor of anchors) {
      expect(isInsideNeutralNexus(anchor.x, anchor.z)).toBe(true);
      expect(classifyGridZone(anchor.x, anchor.z).kind).toBe('nexus');
      const r = Math.hypot(anchor.x, anchor.z);
      expect(Math.cos(anchor.patrolAngle) * r).toBeCloseTo(anchor.x, 5);
      expect(Math.sin(anchor.patrolAngle) * r).toBeCloseTo(anchor.z, 5);
    }
  });
});

describe('v0.032 — Coalition Friendly-Fire Shield & Neutral Nexus Peacekeepers', () => {
  it('blocks all player damage against both Home Faction and Coalition Ally while allowing damage on opposing coalition', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const sectorManager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    sectorManager.warmupAround(480, 480, 0); // SE Archivist Home Sanctuary (Weavers' Coalition Ally)
    const destruction = new DestructionSystem({
      scene,
      sectorManager,
      surfaceMaterial: mat,
    });
    const factionSystem = new FactionSystem();
    factionSystem.setAllegiance('weavers');
    const protectedPair = getProtectedFactionsForAllegiance('weavers');
    destruction.setProtectedFactions(protectedPair);

    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem: quanta,
      surfaceMaterial: mat,
    });
    actorSystem.setProtectedFactions(protectedPair);

    // 1. DestructionSystem blocks damage to Coalition Ally (Archivists) structures
    const seSector = sectorManager.getSector(3, 3)!;
    const archivistPart = Array.from(seSector.destructibleParts.values()).find(
      (p) => p.spec.factionId === 'archivists',
    );
    expect(archivistPart).toBeDefined();
    const blockedHit = destruction.applyHit(
      archivistPart!.spec.id,
      archivistPart!.mesh.position.clone(),
      new THREE.Vector3(0, 0, -1),
      200,
    );
    expect(blockedHit.handled).toBe(false);
    expect(blockedHit.friendlyFireBlocked).toBe(true);
    expect(blockedHit.remainingHp).toBe(archivistPart!.spec.maxHp);
    expect(archivistPart!.destroyed).toBe(false);

    // 2. ActorSystem blocks player damage to Coalition Ally actors & allows damage on opposing coalition
    const allyUnit = actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(480, 12, 480),
      'archivists',
    );
    const enemyUnit = actorSystem.spawnHostileArchetype(
      'enforcer',
      new THREE.Vector3(495, 12, 480),
      'architects',
    );
    const allyDmg = actorSystem.damageActor(allyUnit.id, 60, {
      source: 'player',
    });
    expect(allyDmg.handled).toBe(false);
    expect(allyDmg.friendlyFireBlocked).toBe(true);

    const enemyDmg = actorSystem.damageActor(enemyUnit.id, 20, {
      source: 'player',
    });
    expect(enemyDmg.handled).toBe(true);
    expect(enemyDmg.destroyed).toBe(false);
    expect(enemyDmg.remainingHp).toBeLessThan(enemyUnit.maxHp ?? 100);

    // 3. Targetable actors exclude Coalition Ally units
    const targetableIds = new Set(actorSystem.getTargetableActors().map((t) => t.id));
    expect(targetableIds.has(allyUnit.id)).toBe(false);
    expect(targetableIds.has(enemyUnit.id)).toBe(true);

    actorSystem.dispose();
    destruction.dispose();
    quanta.dispose();
    sectorManager.dispose();
    mat.dispose();
  });

  it('spawns 4 white-silver Neutral Nexus Peacekeepers that intercept hostile intruders and enforce cease-fire inside the Nexus with 0 new shaders', () => {
    expect(defaultShaderRegistry.count).toBe(4);
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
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
    factionSystem.setAllegiance('weavers');
    const quanta = new QuantaSystem({ scene, surfaceMaterial: mat });
    const onNexusViolation = vi.fn();
    const actorSystem = new ActorSystem({
      scene,
      sectorManager,
      destructionSystem: destruction,
      factionSystem,
      quantaSystem: quanta,
      surfaceMaterial: mat,
      onNexusViolation,
    });
    actorSystem.setProtectedFactions(getProtectedFactionsForAllegiance('weavers'));

    const playerPos = new THREE.Vector3(0, 6.2, 42);
    // Warm up Nexus Peacekeepers
    for (let i = 0; i < 6; i++) {
      actorSystem.update(0.05, i * 0.05, playerPos, true);
    }
    expect(actorSystem.getStats().peacekeepers).toBe(4);
    expect(defaultShaderRegistry.count).toBe(4);

    // 1. Hostile enemy enters inside NEXUS_PEACEKEEPER_RADIUS -> Peacekeepers intercept, damage & push it outward!
    const intruder = actorSystem.spawnHostileArchetype(
      'interceptor',
      new THREE.Vector3(0, 10, -110),
      'architects',
    );
    const intruderStartHp = intruder.hp ?? intruder.maxHp ?? 42;
    const heatBefore = actorSystem.getGridHeat().value;
    const standingBefore = factionSystem.getStanding('architects');
    for (let i = 0; i < 45; i++) {
      actorSystem.update(0.05, 0.3 + i * 0.05, playerPos, true);
    }
    const snap = actorSystem.getActorSnapshot(intruder.id);
    // Either damaged/pushed out or destroyed by Peacekeepers
    expect(snap === null || (snap.hp ?? intruderStartHp) < intruderStartHp).toBe(true);
    expect(actorSystem.getGridHeat().value).toBe(heatBefore);
    expect(factionSystem.getStanding('architects')).toBe(standingBefore);

    // 2. Player firing inside Neutral Nexus triggers 12s Peacekeeper cease-fire violation
    const triggered = actorSystem.notifyPlayerWeaponFiredInNexus(playerPos);
    expect(triggered).toBe(true);
    expect(onNexusViolation).toHaveBeenCalledTimes(1);
    expect(actorSystem.getStats().nexusViolationRemaining).toBeGreaterThan(10);

    // Firing outside Neutral Nexus does NOT trigger a violation
    const outsidePos = new THREE.Vector3(-480, 10, -480);
    expect(actorSystem.notifyPlayerWeaponFiredInNexus(outsidePos)).toBe(false);

    actorSystem.dispose();
    destruction.dispose();
    quanta.dispose();
    sectorManager.dispose();
    mat.dispose();
    expect(defaultShaderRegistry.count).toBe(4);
  });
});
