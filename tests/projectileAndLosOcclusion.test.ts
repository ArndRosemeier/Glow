import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ActorSystem,
  AiPilotSystem,
  QuantaSystem,
  type HostileActorRole,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { FactionSystem } from '../src/factions/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
} from '../src/geometry/index.ts';
import {
  BeamCutterSystem,
  EnergyBoltSystem,
  EnergyPool,
  SeismicCannonSystem,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  MeshWallCollider,
  SectorManager,
  evalBaseTerrainHeight,
  evaluateEWHighway,
  type DestructiblePartSpec,
} from '../src/world/index.ts';

function mountTestSolidBox(
  manager: SectorManager,
  sx: number,
  sz: number,
  id: string,
  center: [number, number, number],
  size: [number, number, number],
): THREE.Mesh {
  const sector = manager.getSector(sx, sz)!;
  const builder = new VectorMeshBuilder();
  builder.addBox({
    center: [0, 0, 0],
    size,
    style: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: PALETTE_GLOW.cyan,
    }),
  });
  const geometry = builder.toBufferGeometry();
  const mesh = new THREE.Mesh(geometry, manager.surfaceMaterial);
  mesh.name = id;
  mesh.position.set(center[0], center[1], center[2]);
  sector.group.add(mesh);

  const wallCollider = MeshWallCollider.fromMesh(mesh, id);
  const spec: DestructiblePartSpec = {
    id,
    kind: 'wall',
    geometry,
    position: [...center],
    rotation: [0, 0, 0],
    bounds: wallCollider.worldBounds.clone(),
    maxHp: 80,
    supportParentId: null,
    parcelId: null,
    plateId: null,
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.cyan,
  };
  sector.destructibleParts.set(id, {
    spec,
    mesh,
    wallCollider,
    sx,
    sz,
    destroyed: false,
  });
  sector.structuralNodes.push({
    id,
    kind: 'wall',
    bounds: spec.bounds.clone(),
    supportParentId: null,
  });
  return mesh;
}

function createTunnelWorld(seed = 4201) {
  const scene = new THREE.Scene();
  const surfaceMaterial = createVectorSurfaceMaterial();
  const deltaLog = new SectorDeltaLog();
  const sectorManager = new SectorManager({
    scene,
    surfaceMaterial,
    deltaLog,
    seed,
    streamRadius: 1,
    moteCount: 0,
  });
  // Sector (-1, 0) hosts the curated Origami West Bore Tunnel along the E-W highway
  sectorManager.warmupAround(-160, 0, 1);
  const tunnels = sectorManager.getTunnelsInActiveSectors();
  const westTunnel = tunnels.find((t) => t.sx === -1 && t.sz === 0)!;
  const midX = (westTunnel.startX + westTunnel.endX) * 0.5;
  const midHw = evaluateEWHighway(midX, westTunnel.gridIndex, seed);
  const boreCenter = new THREE.Vector3(midX, midHw.height + 2.5, midHw.offset);

  return {
    scene,
    surfaceMaterial,
    sectorManager,
    westTunnel,
    midX,
    midHw,
    boreCenter,
    dispose: () => {
      sectorManager.dispose();
      surfaceMaterial.dispose();
    },
  };
}

function createCombatWorldQuery(manager: SectorManager): WorldQuery {
  return {
    sampleSurface: (x, z, refY, maxStep) => manager.sampleSurface(x, z, refY, maxStep),
    sampleCeiling: (x, y, z, r, h) => manager.sampleCeiling(x, y, z, r, h),
    raycastWalls: (o, d, m) => manager.raycastWalls(o, d, m),
    resolveHorizontalCollision: (x, y, z, r, stepUp, h, maxNy) =>
      manager.resolveHorizontalCollision(x, y, z, r, stepUp, h, maxNy),
    raycast: (o, d, m) => manager.raycast(o, d, m),
  };
}

describe('v0.035 — All-Solid Tunnel, Ceiling, Roof, Building & Terrain Projectile / LOS Occlusion', () => {
  it('blocks rays through real Mountain Tunnel side walls and ceilings (both directions) while keeping open portal mouth clear', () => {
    const world = createTunnelWorld(4201);
    const { sectorManager, westTunnel, boreCenter } = world;
    expect(westTunnel).toBeDefined();

    // 1. Side wall occlusion: outside lateral flank -> inside bore center
    const outsideSide = new THREE.Vector3(boreCenter.x, boreCenter.y + 1.0, boreCenter.z + 26);
    expect(sectorManager.hasLineOfSight(outsideSide, boreCenter)).toBe(false);
    expect(sectorManager.hasLineOfSight(boreCenter, outsideSide)).toBe(false);

    // 2. Tunnel ceiling / overburden occlusion from straight above looking down AND from inside looking up
    const aboveMountain = new THREE.Vector3(
      boreCenter.x,
      westTunnel.floorY + westTunnel.height + 42,
      boreCenter.z,
    );
    const upDir = new THREE.Vector3(0, 1, 0);
    const downDir = new THREE.Vector3(0, -1, 0);
    const hitUp = sectorManager.raycastWalls(boreCenter, upDir, 60);
    const hitDown = sectorManager.raycastWalls(aboveMountain, downDir, 80);
    expect(hitUp).not.toBeNull();
    expect(hitUp!.point.y).toBeLessThanOrEqual(westTunnel.floorY + westTunnel.height + 0.5);
    expect(hitDown).not.toBeNull();
    expect(hitDown!.point.y).toBeGreaterThan(boreCenter.y + 4.0);
    expect(sectorManager.hasLineOfSight(aboveMountain, boreCenter)).toBe(false);
    expect(sectorManager.hasLineOfSight(boreCenter, aboveMountain)).toBe(false);

    // 3. Chamfered tunnel ceiling diagonal ray from outside upper shoulder into bore
    const diagonalOutside = new THREE.Vector3(
      boreCenter.x,
      westTunnel.floorY + westTunnel.height + 16,
      boreCenter.z - 16,
    );
    expect(sectorManager.hasLineOfSight(diagonalOutside, boreCenter)).toBe(false);

    // 4. Open tunnel portal mouth straight-line ray (inside bore near portal -> just outside portal mouth) is CLEAR
    const ps = westTunnel.portalStart;
    const insideNearPortal = new THREE.Vector3(
      ps.x + ps.dirX * 14,
      ps.y + 3.0,
      ps.z + ps.dirZ * 14,
    );
    const outsidePortal = new THREE.Vector3(
      ps.x - ps.dirX * 16,
      ps.y + 3.0,
      ps.z - ps.dirZ * 16,
    );
    expect(sectorManager.hasLineOfSight(insideNearPortal, outsidePortal)).toBe(true);
    expect(sectorManager.hasLineOfSight(outsidePortal, insideNearPortal)).toBe(true);

    world.dispose();
  });

  it('hits flat building roofs (ny >= 0.70), ceiling undersides (ny <= -0.45), vertical walls, close-range (< 3m) cover, and terrain ridges', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 4201,
      streamRadius: 0,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 0);

    // A. Flat elevated slab / building roof (ny = +1.0 top, ny = -1.0 underside) in open air (terrainY ~26m)
    const roofMesh = mountTestSolidBox(manager, 0, 0, 'test_flat_roof', [56, 55, 56], [14, 1.2, 14]);
    const roofCollider = manager.getSector(0, 0)!.destructibleParts.get('test_flat_roof')!.wallCollider;
    expect(roofCollider.surfaceTriangleCount).toBeGreaterThan(0);
    expect(roofCollider.ceilingTriangleCount).toBeGreaterThan(0);

    // Downward ray onto flat roof (ny = +1.0) MUST hit
    const downHit = roofCollider.raycast(new THREE.Vector3(56, 67, 56), new THREE.Vector3(0, -1, 0), 25);
    expect(downHit).not.toBeNull();
    expect(downHit!.normal.y).toBeGreaterThan(0.95);
    expect(downHit!.point.y).toBeCloseTo(55.6, 2);

    // Upward ray into ceiling underside (ny = -1.0) MUST hit
    const upHit = roofCollider.raycast(new THREE.Vector3(56, 45, 56), new THREE.Vector3(0, 1, 0), 25);
    expect(upHit).not.toBeNull();
    expect(upHit!.normal.y).toBeLessThan(-0.95);
    expect(upHit!.point.y).toBeCloseTo(54.4, 2);

    expect(manager.hasLineOfSight(new THREE.Vector3(56, 65, 56), new THREE.Vector3(56, 45, 56))).toBe(false);
    expect(manager.hasLineOfSight(new THREE.Vector3(56, 45, 56), new THREE.Vector3(56, 65, 56))).toBe(false);

    // Hiding the backing mesh immediately clears collision (Visual == Collider)
    roofMesh.visible = false;
    expect(roofCollider.raycast(new THREE.Vector3(56, 67, 56), new THREE.Vector3(0, -1, 0), 25)).toBeNull();
    expect(manager.hasLineOfSight(new THREE.Vector3(56, 65, 56), new THREE.Vector3(56, 45, 56))).toBe(true);
    roofMesh.visible = true;

    // B. Close-range thin vertical wall (< 3.0m AND < 1.0m regression for old dist <= 3.0 / dist - 3.5 bug!)
    mountTestSolidBox(manager, 0, 0, 'test_thin_wall', [-26, 28, 26], [0.4, 10, 12]);
    expect(manager.hasLineOfSight(new THREE.Vector3(-27.0, 28, 26), new THREE.Vector3(-25.0, 28, 26))).toBe(false);
    expect(manager.hasLineOfSight(new THREE.Vector3(-26.45, 28, 26), new THREE.Vector3(-25.55, 28, 26))).toBe(false);

    // C. Fine terrain ridge test: find two low points straddling a higher terrain crest
    let foundRidge = false;
    for (let x = -480; x <= 480 && !foundRidge; x += 40) {
      for (let z = -480; z <= 480 && !foundRidge; z += 40) {
        const yLeft = evalBaseTerrainHeight(x - 36, z, 4201);
        const yMid = evalBaseTerrainHeight(x, z, 4201);
        const yRight = evalBaseTerrainHeight(x + 36, z, 4201);
        if (yMid > Math.max(yLeft, yRight) + 4.0) {
          const from = new THREE.Vector3(x - 36, yLeft + 1.5, z);
          const to = new THREE.Vector3(x + 36, yRight + 1.5, z);
          expect(manager.hasLineOfSight(from, to)).toBe(false);
          // Raised cleanly over the crest -> clear LOS
          const highFrom = new THREE.Vector3(x - 36, yMid + 12, z);
          const highTo = new THREE.Vector3(x + 36, yMid + 12, z);
          expect(manager.hasLineOfSight(highFrom, highTo)).toBe(true);
          foundRidge = true;
        }
      }
    }
    expect(foundRidge).toBe(true);

    manager.dispose();
    mat.dispose();
  });

  it('prevents hostile NPCs (Enforcer, Interceptor, Bastion, Null-Reaper) from firing or telegraphing through tunnel walls/ceilings, blocks in-flight bolts, and blocks wall-phasing steering', () => {
    const world = createTunnelWorld(4201);
    const { scene, surfaceMaterial, sectorManager, westTunnel, boreCenter } = world;
    const factionSystem = new FactionSystem();
    factionSystem.adjustStanding('reclaimers', -80);
    const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
    const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });

    let playerHits = 0;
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
      onPlayerHit: () => {
        playerHits++;
      },
    });
    actorSystem.setGridHeat(95);

    const playerInside = new THREE.Vector3(boreCenter.x, westTunnel.floorY + 1.2, boreCenter.z);
    const roles: readonly HostileActorRole[] = ['enforcer', 'interceptor', 'aegis_bastion', 'null_reaper'];
    const spawnPositions: readonly THREE.Vector3[] = [
      new THREE.Vector3(boreCenter.x, boreCenter.y + 2, boreCenter.z + 28), // behind +Z interior tunnel wall
      new THREE.Vector3(boreCenter.x, boreCenter.y + 2, boreCenter.z - 28), // behind -Z interior tunnel wall
      new THREE.Vector3(boreCenter.x + 8, westTunnel.floorY + westTunnel.height + 36, boreCenter.z), // above tunnel vault
      new THREE.Vector3(boreCenter.x - 8, westTunnel.floorY + westTunnel.height + 36, boreCenter.z), // above tunnel vault
    ];

    for (let i = 0; i < roles.length; i++) {
      actorSystem.spawnActorAt(roles[i]!, 'reclaimers', spawnPositions[i]!);
    }

    // Step 4.5s: NONE of the 4 hostile archetypes may fire through the tunnel walls/roof or hurt player
    let t = 0;
    for (let step = 0; step < 90; step++) {
      t += 0.05;
      actorSystem.update(0.05, t, playerInside, true);
      expect(actorSystem.getActiveHostileBolts()).toHaveLength(0);
    }
    expect(playerHits).toBe(0);

    // Verify none of the outside hostile mobs phased through the curved tunnel wall into the clear 24m bore
    for (const snap of actorSystem.getSyncableActors()) {
      if (snap.role === 'peacekeeper') continue;
      const hwAtActor = evaluateEWHighway(snap.position.x, westTunnel.gridIndex, 4201);
      const lateral = Math.abs(snap.position.z - hwAtActor.offset);
      const insideVertically = snap.position.y < hwAtActor.height + westTunnel.height - 0.5;
      const insideLaterally = lateral < westTunnel.width * 0.5 - 0.5;
      const insideAlong =
        snap.position.x > westTunnel.startX + 4 && snap.position.x < westTunnel.endX - 4;
      expect(insideVertically && insideLaterally && insideAlong).toBe(false);
    }

    // Null-Reaper live telegraph cancellation when player ducks behind tunnel wall
    actorSystem.reset();
    const ps = westTunnel.portalStart;
    const reaperPos = new THREE.Vector3(ps.x - ps.dirX * 28, ps.y + 7.5, ps.z - ps.dirZ * 28);
    const openPlayerPos = new THREE.Vector3(ps.x - ps.dirX * 6, ps.y + 1.2, ps.z - ps.dirZ * 6);
    const reaperSnap = actorSystem.spawnActorAt('null_reaper', 'reclaimers', reaperPos);

    let telegraphStarted = false;
    for (let step = 0; step < 80; step++) {
      t += 0.05;
      actorSystem.update(0.05, t, openPlayerPos, true);
      const cur = actorSystem.getActorSnapshot(reaperSnap.id);
      if (cur && (cur.reaperTelegraphRemaining ?? 0) > 0.4) {
        telegraphStarted = true;
        break;
      }
    }
    expect(telegraphStarted).toBe(true);

    // Player ducks laterally behind the solid portal cliff headwall mid-telegraph -> telegraph cancels immediately!
    const tuckedBehindWall = new THREE.Vector3(boreCenter.x, westTunnel.floorY + 1.2, boreCenter.z + 32);
    const reaperBeforeDuck = actorSystem.getActorSnapshot(reaperSnap.id)!;
    expect(
      sectorManager.hasLineOfSight(
        new THREE.Vector3(reaperBeforeDuck.position.x, reaperBeforeDuck.position.y + 1.35, reaperBeforeDuck.position.z),
        new THREE.Vector3(tuckedBehindWall.x, tuckedBehindWall.y + 1.0, tuckedBehindWall.z),
      ),
    ).toBe(false);
    t += 0.05;
    actorSystem.update(0.05, t, tuckedBehindWall, true);
    const afterDuck = actorSystem.getActorSnapshot(reaperSnap.id);
    expect(afterDuck?.reaperTelegraphRemaining ?? 0).toBe(0);
    expect(actorSystem.getActiveHostileBolts()).toHaveLength(0);

    // In-flight hostile bolt launched directly at player inside bore through tunnel wall MUST terminate with 0 damage
    actorSystem.reset();
    // Mount a thin wall in sector (-1, 0) right between bolt and player to also test hitRadius reach-through guard
    const testWallX = boreCenter.x;
    const testWallY = westTunnel.floorY + 3.0;
    const testWallZ = boreCenter.z + 2.0;
    mountTestSolidBox(sectorManager, -1, 0, 'thin_cover_wall', [testWallX, testWallY, testWallZ], [10, 8, 0.4]);

    const shooter = actorSystem.spawnActorAt(
      'enforcer',
      'reclaimers',
      new THREE.Vector3(testWallX, testWallY, testWallZ + 12),
    );
    // Inject an active hostile bolt flying straight through the thin wall toward player at (testWallX, floorY+1.2, boreCenter.z)
    const internalBolts = (actorSystem as unknown as {
      hostileBolts: Array<{
        active: boolean;
        position: THREE.Vector3;
        velocity: THREE.Vector3;
        damage: number;
        hitRadius: number;
        age: number;
        maxAge: number;
        sourceActorId: string | null;
        targetActorId: string | null;
        mesh: THREE.Mesh;
      }>;
    }).hostileBolts;
    const boltSlot = internalBolts[0]!;
    boltSlot.active = true;
    boltSlot.age = 0;
    boltSlot.maxAge = 3.0;
    boltSlot.damage = 25;
    boltSlot.hitRadius = 3.0;
    boltSlot.sourceActorId = shooter.id;
    boltSlot.targetActorId = null;
    boltSlot.position.set(testWallX, westTunnel.floorY + 2.2, testWallZ + 6.0);
    boltSlot.velocity.set(0, 0, -90);
    boltSlot.mesh.visible = true;

    for (let step = 0; step < 15; step++) {
      t += 0.025;
      actorSystem.update(0.025, t, playerInside, true);
    }
    expect(boltSlot.active).toBe(false);
    expect(playerHits).toBe(0);

    // Mob inside tunnel bore trying to steer upward through tunnel ceiling stays clamped below roof
    actorSystem.reset();
    const indoorMob = actorSystem.spawnActorAt(
      'enforcer',
      'reclaimers',
      new THREE.Vector3(boreCenter.x, westTunnel.floorY + westTunnel.height - 2.5, boreCenter.z),
    );
    const highAbove = new THREE.Vector3(boreCenter.x, westTunnel.floorY + westTunnel.height + 24, boreCenter.z);
    for (let step = 0; step < 25; step++) {
      t += 0.04;
      actorSystem.update(0.04, t, highAbove, false);
    }
    const afterClimb = actorSystem.getActorSnapshot(indoorMob.id)!;
    expect(afterClimb.position.y).toBeLessThan(westTunnel.floorY + westTunnel.height - 0.5);

    actorSystem.dispose();
    destructionSystem.dispose();
    quantaSystem.dispose();
    world.dispose();
  });

  it('blocks Peacekeeper shots, AI Pilot fire, and player EnergyBolt / SeismicCannon / BeamCutter on roofs, walls & tunnel ceilings', () => {
    const world = createTunnelWorld(4201);
    const { scene, surfaceMaterial, sectorManager, westTunnel, boreCenter } = world;

    // 1. AI Pilot outside tunnel targeting rival pilot inside tunnel bore -> 0 shots, 0 hits
    const ai = new AiPilotSystem(4201);
    ai.setPilotCount(1, { x: boreCenter.x, z: boreCenter.z + 28 }, 4201);
    const aiPilot = ai.getPilot(10000)!;
    ai.assignWingman(10000, 1, 45);
    const owner = {
      pilotId: 1,
      name: 'OWNER',
      isAi: false,
      x: boreCenter.x,
      y: boreCenter.y + 1.5,
      z: boreCenter.z + 28,
      yaw: 0,
      formId: 'cycle' as const,
      factionId: 'weavers' as const,
    };
    const hiddenTarget = {
      pilotId: 2,
      name: 'TARGET_IN_TUNNEL',
      isAi: false,
      x: boreCenter.x,
      y: westTunnel.floorY + 1.2,
      z: boreCenter.z,
      vx: 0,
      vz: 0,
      yaw: 0,
      formId: 'cycle' as const,
      factionId: 'reclaimers' as const,
    };
    for (let i = 0; i < 12; i++) {
      aiPilot.x = boreCenter.x;
      aiPilot.y = boreCenter.y + 2.0;
      aiPilot.z = boreCenter.z + 28;
      aiPilot.fireCooldownSec = 0;
      const ev = ai.update(0.1, {
        seed: 4201,
        humanPilots: [owner, hiddenTarget],
        sampleGroundY: (x, z) => sectorManager.sampleSurface(x, z).height,
        hasLineOfSight: (from, to, ignore) => sectorManager.hasLineOfSight(from, to, 0.65, ignore),
      });
      expect(ev.weaponFires).toHaveLength(0);
      expect(ev.pilotHits).toHaveLength(0);
    }

    // 2. Player EnergyBolt, SeismicCannon, and BeamCutter all hit flat building roof & tunnel ceiling cleanly
    const roofPos = new THREE.Vector3(boreCenter.x, westTunnel.floorY + 115, boreCenter.z);
    mountTestSolidBox(sectorManager, -1, 0, 'sky_flat_roof', [roofPos.x, roofPos.y, roofPos.z], [18, 1.4, 18]);

    const worldQuery = createCombatWorldQuery(sectorManager);
    const energy = new EnergyPool();

    // 2a. BeamCutter downward onto flat roof AND upward into tunnel ceiling
    const beam = new BeamCutterSystem({ energyPool: energy });
    const downBeam = beam.update(
      0.016,
      true,
      new THREE.Vector3(roofPos.x, roofPos.y + 18, roofPos.z),
      new THREE.Vector3(roofPos.x, roofPos.y + 18, roofPos.z),
      new THREE.Vector3(0, -1, 0),
      worldQuery,
      undefined,
      0.1,
    );
    expect(downBeam.hit).not.toBeNull();
    expect(downBeam.hit!.point.y).toBeCloseTo(roofPos.y + 0.7, 1);

    const upBeam = beam.update(
      0.016,
      true,
      boreCenter.clone(),
      boreCenter.clone(),
      new THREE.Vector3(0, 1, 0),
      worldQuery,
      undefined,
      0.2,
    );
    expect(upBeam.hit).not.toBeNull();
    expect(upBeam.hit!.point.y).toBeLessThanOrEqual(westTunnel.floorY + westTunnel.height + 0.5);

    // 2b. EnergyBolt fired downward onto flat roof MUST hit roof (ricochet or impact above roofPos.y)
    let boltHitRoof = false;
    const bolts = new EnergyBoltSystem({
      energyPool: energy,
      onBoltRicochet: (ev) => {
        if (ev.point.y >= roofPos.y) boltHitRoof = true;
      },
      onBoltImpact: (hit) => {
        if (hit.point.y >= roofPos.y) boltHitRoof = true;
      },
    });
    const firedBolt = bolts.tryFire(
      new THREE.Vector3(roofPos.x, roofPos.y + 12, roofPos.z),
      new THREE.Vector3(roofPos.x, roofPos.y + 12, roofPos.z),
      new THREE.Vector3(0, -1, 0),
      worldQuery,
    );
    expect(firedBolt).toBe(true);
    for (let step = 0; step < 12; step++) {
      bolts.update(0.02, worldQuery);
    }
    expect(boltHitRoof).toBe(true);

    // 2c. SeismicCannon shell fired downward onto flat roof MUST detonate on top of roof (not fall through!)
    let seismicDetonatedY: number | null = null;
    const seismic = new SeismicCannonSystem({
      energyPool: energy,
      onDetonate: (ev) => {
        if (!ev.isAftershock) seismicDetonatedY = ev.point.y;
      },
    });
    const firedShell = seismic.tryFire(
      new THREE.Vector3(roofPos.x, roofPos.y + 10, roofPos.z),
      new THREE.Vector3(roofPos.x, roofPos.y + 10, roofPos.z),
      new THREE.Vector3(0, -1, 0),
      worldQuery,
    );
    expect(firedShell).toBe(true);
    for (let step = 0; step < 20 && seismicDetonatedY === null; step++) {
      seismic.update(0.02, worldQuery, step * 0.02);
    }
    expect(seismicDetonatedY).not.toBeNull();
    expect(seismicDetonatedY!).toBeGreaterThanOrEqual(roofPos.y);

    // 3. Peacekeeper LOS gate & bolt occlusion in Neutral Nexus (sector 0, 0):
    //    enclose violatorPos inside a 4-wall + flat-roof solid bunker so NO Peacekeeper from any direction can shoot through!
    const nexusManager = new SectorManager({
      scene,
      surfaceMaterial,
      seed: 4201,
      streamRadius: 0,
      moteCount: 0,
    });
    nexusManager.warmupAround(0, 0, 0);
    const pkPos = new THREE.Vector3(0, 16, -40);
    const violatorPos = new THREE.Vector3(0, 12, -10);
    mountTestSolidBox(nexusManager, 0, 0, 'nexus_bunker_n', [0, 16, -22], [26, 24, 1.5]);
    mountTestSolidBox(nexusManager, 0, 0, 'nexus_bunker_s', [0, 16, 2], [26, 24, 1.5]);
    mountTestSolidBox(nexusManager, 0, 0, 'nexus_bunker_e', [12, 16, -10], [1.5, 24, 26]);
    mountTestSolidBox(nexusManager, 0, 0, 'nexus_bunker_w', [-12, 16, -10], [1.5, 24, 26]);
    mountTestSolidBox(nexusManager, 0, 0, 'nexus_bunker_roof', [0, 28, -10], [26, 1.5, 26]);

    const factions = new FactionSystem();
    const quanta = new QuantaSystem({ scene, surfaceMaterial });
    const destruction = new DestructionSystem({ scene, sectorManager: nexusManager, surfaceMaterial });
    let pkPlayerHits = 0;
    const pkActors = new ActorSystem({
      scene,
      sectorManager: nexusManager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial,
      maxHarvesters: 0,
      maxBuilders: 0,
      maxEnforcers: 0,
      onPlayerHit: () => {
        pkPlayerHits++;
      },
    });
    pkActors.spawnActorAt('peacekeeper', 'archivists', pkPos);
    expect(pkActors.notifyPlayerWeaponFiredInNexus(violatorPos)).toBe(true);
    for (let step = 0; step < 30; step++) {
      pkActors.update(0.05, step * 0.05, violatorPos, true);
    }
    expect(pkPlayerHits).toBe(0);

    // In-flight Peacekeeper bolt aimed straight through the shield wall MUST terminate with 0 damage
    const internalPkBolts = (pkActors as unknown as {
      peacekeeperBolts: Array<{
        active: boolean;
        position: THREE.Vector3;
        velocity: THREE.Vector3;
        damage: number;
        hitRadius: number;
        age: number;
        maxAge: number;
        sourceActorId: string | null;
        targetActorId: string | null;
        mesh: THREE.Mesh;
      }>;
    }).peacekeeperBolts;
    const pkBolt = internalPkBolts[0]!;
    pkBolt.active = true;
    pkBolt.age = 0;
    pkBolt.maxAge = 2.0;
    pkBolt.damage = 10;
    pkBolt.hitRadius = 2.5;
    pkBolt.targetActorId = null;
    pkBolt.position.set(0, 14, -30);
    pkBolt.velocity.set(0, 0, 155);
    pkBolt.mesh.visible = true;
    for (let step = 0; step < 10; step++) {
      pkActors.update(0.02, 2.0 + step * 0.02, violatorPos, true);
    }
    expect(pkBolt.active).toBe(false);
    expect(pkPlayerHits).toBe(0);

    pkActors.dispose();
    destruction.dispose();
    quanta.dispose();
    nexusManager.dispose();
    seismic.dispose();
    bolts.dispose();
    beam.dispose();
    world.dispose();
  });
});
