import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ActorSystem,
  AiPilotSystem,
  QuantaSystem,
  type ActorRole,
} from '../src/actors/index.ts';
import { DestructionSystem, SectorDeltaLog } from '../src/destruction/index.ts';
import { FactionSystem } from '../src/factions/index.ts';
import { PALETTE_BASE, PALETTE_GLOW, VectorMeshBuilder, createSurfaceStyle } from '../src/geometry/index.ts';
import type { PlayerFormId } from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import {
  MeshWallCollider,
  SectorManager,
  createMoveEntityResult,
  createStepProjectileResult,
  evaluateEWHighway,
  type DestructiblePartSpec,
} from '../src/world/index.ts';

function buildWestTunnelFixture(seed = 4201) {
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
  sectorManager.warmupAround(-160, 0, 1);

  const westTunnel = sectorManager
    .getTunnelsInActiveSectors()
    .find((t) => t.sx === -1 && t.sz === 0)!;
  const midX = (westTunnel.startX + westTunnel.endX) * 0.5;
  const midHw = evaluateEWHighway(midX, westTunnel.gridIndex, seed);
  const halfWidth = westTunnel.width * 0.5;
  const ceilingY = midHw.height + westTunnel.height;

  const factionSystem = new FactionSystem();
  const destructionSystem = new DestructionSystem({ scene, sectorManager, surfaceMaterial });
  const quantaSystem = new QuantaSystem({ scene, surfaceMaterial });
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
  });

  return {
    scene,
    surfaceMaterial,
    sectorManager,
    factionSystem,
    destructionSystem,
    quantaSystem,
    actorSystem,
    westTunnel,
    midX,
    midHw,
    halfWidth,
    ceilingY,
    dispose: () => {
      actorSystem.dispose();
      quantaSystem.dispose();
      destructionSystem.dispose();
      sectorManager.dispose();
      surfaceMaterial.dispose();
    },
  };
}

function attachSolidBarrier(
  manager: SectorManager,
  sx: number,
  sz: number,
  id: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
): void {
  const sector = manager.getSector(sx, sz)!;
  const builder = new VectorMeshBuilder();
  builder.addBox({
    center: [0, 0, 0],
    size: [w, h, d],
    style: createSurfaceStyle({ baseColor: PALETTE_BASE.obsidian, glowColor: PALETTE_GLOW.cyan }),
  });
  const geometry = builder.toBufferGeometry();
  const mesh = new THREE.Mesh(geometry, manager.surfaceMaterial);
  mesh.name = id;
  mesh.position.set(cx, cy, cz);
  sector.group.add(mesh);

  const wallCollider = MeshWallCollider.fromMesh(mesh, id);
  const spec: DestructiblePartSpec = {
    id,
    kind: 'wall',
    geometry,
    position: [cx, cy, cz],
    rotation: [0, 0, 0],
    bounds: wallCollider.worldBounds.clone(),
    maxHp: 120,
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
}

describe('Canonical moveEntity, stepProjectile, and Zero-Clipping Across ALL Moving Entities', () => {
  it('SectorManager.moveEntity seals two-sided tunnel walls, ceilings, roofs, tangent slides, and ignoreSourceId', () => {
    const fx = buildWestTunnelFixture(4201);
    try {
      const res = createMoveEntityResult();

      // 1. Outside -> inside West Bore wall: must stay strictly outside (z <= hw.offset - halfWidth)
      const outPos = new THREE.Vector3(fx.midX, fx.midHw.height + 5.0, fx.midHw.offset - fx.halfWidth - 2.4);
      for (let i = 0; i < 40; i++) {
        fx.sectorManager.moveEntity(outPos, new THREE.Vector3(0.4, 0, 1.4), { radius: 2.0, headClearance: 1.2 }, res);
        const hwOut = evaluateEWHighway(outPos.x, fx.westTunnel.gridIndex, 4201);
        expect(outPos.z).toBeLessThan(hwOut.offset - fx.halfWidth + 0.1);
      }

      // 2. Inside -> outside West Bore wall: must stay strictly inside bore
      const inPos = new THREE.Vector3(fx.midX, fx.midHw.height + 5.0, fx.midHw.offset - fx.halfWidth + 3.0);
      for (let i = 0; i < 40; i++) {
        fx.sectorManager.moveEntity(inPos, new THREE.Vector3(0.6, 0, -1.6), { radius: 2.0, headClearance: 1.2 }, res);
        const hwIn = evaluateEWHighway(inPos.x, fx.westTunnel.gridIndex, 4201);
        expect(inPos.z).toBeGreaterThan(hwIn.offset - fx.halfWidth - 0.1);
      }
      // Tangent component along +X must still slide cleanly forward
      expect(inPos.x).toBeGreaterThan(fx.midX + 10);

      // 3. Inside bore rising upward -> blocked by tunnel ceiling
      const ceilPos = new THREE.Vector3(fx.midX, fx.midHw.height + 8.0, fx.midHw.offset);
      for (let i = 0; i < 30; i++) {
        fx.sectorManager.moveEntity(ceilPos, new THREE.Vector3(0, 1.5, 0), { radius: 2.0, headClearance: 1.4 }, res);
      }
      expect(ceilPos.y).toBeLessThan(fx.ceilingY);

      // 4. Solid roof slab from above + ignoreSourceId selective pass-through
      attachSolidBarrier(fx.sectorManager, 0, 0, 'test_roof_slab', 40, 18, 40, 24, 2, 24);
      const roofPos = new THREE.Vector3(40, 23, 40);
      fx.sectorManager.moveEntity(roofPos, new THREE.Vector3(0, -10, 0), { radius: 1.8, headClearance: 1.0 }, res);
      expect(res.blocked).toBe(true);
      expect(roofPos.y).toBeGreaterThan(18.5);

      // With ignoreSourceId matching ONLY that barrier, entity can emerge cleanly through it
      const gateExitPos = new THREE.Vector3(40, 23, 40);
      fx.sectorManager.moveEntity(
        gateExitPos,
        new THREE.Vector3(0, -10, 0),
        { radius: 1.8, headClearance: 1.0, ignoreSourceId: 'test_roof_slab' },
        res,
      );
      expect(gateExitPos.y).toBeLessThan(16);
    } finally {
      fx.dispose();
    }
  });

  it('SectorManager.stepProjectile stops shots on tunnel walls, ceilings, and flat roofs', () => {
    const fx = buildWestTunnelFixture(4201);
    try {
      const out = createStepProjectileResult();

      // Side tunnel wall shot
      const p0 = new THREE.Vector3(fx.midX, fx.midHw.height + 5.0, fx.midHw.offset - fx.halfWidth - 6.0);
      const p1 = new THREE.Vector3(fx.midX, fx.midHw.height + 5.0, fx.midHw.offset);
      fx.sectorManager.stepProjectile(p0, p1, { checkDestructibles: false }, out);
      expect(out.hitWorld).toBe(true);
      expect(out.hitDist).toBeLessThan(6.5);

      // Tunnel ceiling shot from inside bore
      const c0 = new THREE.Vector3(fx.midX, fx.midHw.height + 6.0, fx.midHw.offset);
      const c1 = new THREE.Vector3(fx.midX, fx.ceilingY + 12.0, fx.midHw.offset);
      fx.sectorManager.stepProjectile(c0, c1, { checkDestructibles: false }, out);
      expect(out.hitWorld).toBe(true);
      expect(out.hitPoint.y).toBeLessThan(fx.ceilingY + 0.5);

      // Flat roof shot from above
      attachSolidBarrier(fx.sectorManager, 0, 0, 'test_proj_roof', 50, 15, 50, 20, 2, 20);
      const r0 = new THREE.Vector3(50, 24, 50);
      const r1 = new THREE.Vector3(50, 6, 50);
      fx.sectorManager.stepProjectile(r0, r1, { checkDestructibles: true }, out);
      expect(out.hitWorld).toBe(true);
      expect(out.hitPoint.y).toBeGreaterThan(15.5);
    } finally {
      fx.dispose();
    }
  });

  it('seals ALL utility & hostile actor roles (harvester, builder, peacekeeper, enforcer, interceptor, aegis_bastion, null_reaper) against tunnel walls, ceilings, stun drift & knockback', () => {
    const fx = buildWestTunnelFixture(4201);
    try {
      const boreTarget = new THREE.Vector3(fx.midX, fx.midHw.height + 4.0, fx.midHw.offset);
      const roles: readonly ActorRole[] = [
        'harvester',
        'builder',
        'enforcer',
        'interceptor',
        'aegis_bastion',
        'null_reaper',
      ];

      // Spawn each role OUTSIDE the West Bore tunnel wall and drive it directly toward the bore center
      const spawnedIds = new Map<ActorRole, string>();
      for (let i = 0; i < roles.length; i++) {
        const role = roles[i]!;
        const startPos = new THREE.Vector3(
          fx.midX + (i - 2.5) * 4.0,
          fx.midHw.height + 5.5,
          fx.midHw.offset - fx.halfWidth - 3.0,
        );
        const snap = fx.actorSystem.spawnActorAt(role, 'reclaimers', startPos, 0);
        spawnedIds.set(role, snap.id);
      }

      // Override utility patrol targetPos into the bore to actively stress-test utility clipping!
      const internalActors = (
        fx.actorSystem as unknown as {
          actors: Array<{ id: string; targetPos: THREE.Vector3; state: string; velocity: THREE.Vector3 }>;
        }
      ).actors;
      for (const a of internalActors) {
        a.targetPos.copy(boreTarget);
      }

      // Simulate 90 frames (3.0s) of active movement, plus stun drift & kinetic knockback straight into the wall
      for (let f = 0; f < 90; f++) {
        if (f === 30) {
          for (const a of internalActors) {
            a.targetPos.copy(boreTarget);
          }
          const enfId = spawnedIds.get('enforcer')!;
          fx.actorSystem.stunActor(enfId, 0.8, 0, 'player');
          fx.actorSystem.knockbackActor(enfId, new THREE.Vector3(0, 0, 95));
          const harvId = spawnedIds.get('harvester')!;
          fx.actorSystem.knockbackActor(harvId, new THREE.Vector3(0, 0, 95));
        }
        fx.actorSystem.update(1 / 30, f / 30, boreTarget, false);

        for (const role of roles) {
          const id = spawnedIds.get(role)!;
          const snap = fx.actorSystem.getActorSnapshot(id);
          if (!snap) continue;
          const hw = evaluateEWHighway(snap.position.x, fx.westTunnel.gridIndex, 4201);
          const inLongRange =
            snap.position.x >= fx.westTunnel.startX + 4 && snap.position.x <= fx.westTunnel.endX - 4;
          if (inLongRange && snap.position.y < fx.ceilingY - 0.5) {
            // Exact chamfered hexagonal bore profile from mountainTunnel.ts:
            // vertical liner up to relY=9.6m at halfWidth, then 45° chamfer inward to 6.8m at ceiling
            const relY = snap.position.y - hw.height;
            const boreHalfWAtY =
              relY <= 9.6
                ? fx.halfWidth
                : Math.max(
                    6.8,
                    fx.halfWidth -
                      ((relY - 9.6) / (fx.westTunnel.height - 9.6)) * (fx.halfWidth - 6.8),
                  );
            // Must NEVER cross from outside (z < hw.offset - boreHalfWAtY) into the bore
            expect(
              snap.position.z,
              `${role} crossed West Bore tunnel wall at frame ${f} (z=${snap.position.z.toFixed(2)}, relY=${relY.toFixed(2)})`,
            ).toBeLessThan(hw.offset - boreHalfWAtY + 0.15);
          }
        }
      }

      // Also test Peacekeeper against a solid wall right across its orbital patrol circle
      attachSolidBarrier(fx.sectorManager, 0, 0, 'test_pk_wall', 14, 10, 0, 2.0, 26, 40);
      const pkSnap = fx.actorSystem.spawnActorAt('peacekeeper', 'archivists', new THREE.Vector3(8, 9, 0), 0);
      for (let f = 0; f < 60; f++) {
        fx.actorSystem.update(1 / 30, f / 30, new THREE.Vector3(0, 4, 0), false);
        const cur = fx.actorSystem.getActorSnapshot(pkSnap.id)!;
        expect(cur.position.x, `peacekeeper clipped through solid wall at frame ${f}`).toBeLessThan(13.2);
      }
    } finally {
      fx.dispose();
    }
  });

  it('seals ALL 4 AiPilotSystem vehicle forms (cycle, hover_prism, delta_wing, siege_monolith) against tunnel walls and ceilings', () => {
    const fx = buildWestTunnelFixture(4201);
    try {
      const ai = new AiPilotSystem(4201);
      ai.setPilotCount(4, { x: fx.midX, z: fx.midHw.offset - 28 }, 4201);
      const forms: readonly PlayerFormId[] = ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'];
      const boreCenter = new THREE.Vector3(fx.midX, fx.midHw.height + 3.0, fx.midHw.offset);
      const states = [0, 1, 2, 3].map((idx) => ai.getPilot(10000 + idx)!);

      // Place 2 pilots outside the side wall and 2 airborne pilots above the mountain overburden
      for (let i = 0; i < 4; i++) {
        const p = states[i]!;
        p.activeFormId = forms[i]!;
        p.inTunnel = false;
        p.activeTunnelId = null;
        if (i < 2) {
          // Side wall assault: cycle & hover_prism outside West Bore pushing toward bore center
          p.x = fx.midX + (i === 0 ? -6 : 6);
          p.y = fx.midHw.height + (i === 0 ? 1.5 : 5.0);
          p.z = fx.midHw.offset - fx.halfWidth - 3.5;
          p.vx = 0;
          p.vy = 0;
          p.vz = 42;
          p.yaw = Math.PI;
        } else {
          // Overhead ridge dive: delta_wing & siege_monolith above the tunnel overburden
          p.x = fx.midX + (i === 2 ? -8 : 8);
          p.y = fx.ceilingY + 26;
          p.z = fx.midHw.offset;
          p.vx = 0;
          p.vy = -30;
          p.vz = 0;
        }
      }

      const tunnels = fx.sectorManager.getTunnelsInActiveSectors();
      for (let f = 0; f < 60; f++) {
        ai.update(1 / 30, {
          seed: 4201,
          tunnels,
          humanPilots: [
            {
              pilotId: 0,
              name: 'PLAYER',
              isAi: false,
              x: boreCenter.x,
              y: boreCenter.y,
              z: boreCenter.z,
              yaw: 0,
              formId: 'cycle',
              factionId: 'weavers',
              hasCrown: true,
            },
          ],
          sampleGroundY: (x: number, z: number) => fx.sectorManager.sampleSurface(x, z).height,
          moveEntity: (pos, delta, opts, out) => fx.sectorManager.moveEntity(pos, delta, opts, out),
          hasLineOfSight: (from, to) => fx.sectorManager.hasLineOfSight(from, to),
        });

        // Side-wall pilots must never enter the bore interior through the wall
        for (let i = 0; i < 2; i++) {
          const p = states[i]!;
          const hw = evaluateEWHighway(p.x, fx.westTunnel.gridIndex, 4201);
          const inLongRange = p.x >= fx.westTunnel.startX + 4 && p.x <= fx.westTunnel.endX - 4;
          if (inLongRange && p.y < fx.ceilingY - 0.5) {
            expect(
              p.z,
              `AI ${p.activeFormId} clipped through tunnel side wall at frame ${f} (z=${p.z.toFixed(2)})`,
            ).toBeLessThan(hw.offset - fx.halfWidth + 0.15);
          }
        }
        // Overhead pilots must never drop through the tunnel ceiling into the bore
        for (let i = 2; i < 4; i++) {
          const p = states[i]!;
          const hw = evaluateEWHighway(p.x, fx.westTunnel.gridIndex, 4201);
          const inLongRange = p.x >= fx.westTunnel.startX + 4 && p.x <= fx.westTunnel.endX - 4;
          const overBoreFootprint = Math.abs(p.z - hw.offset) < fx.halfWidth - 0.15;
          if (inLongRange && overBoreFootprint) {
            expect(
              p.y,
              `AI ${p.activeFormId} clipped downward through tunnel ceiling into bore at frame ${f} (y=${p.y.toFixed(2)}, z=${p.z.toFixed(2)})`,
            ).toBeGreaterThan(fx.ceilingY - 0.5);
          }
        }
      }
    } finally {
      fx.dispose();
    }
  });

  it('prevents QuantaSystem shards from scattering or magnetically pulling through tunnel walls', () => {
    const fx = buildWestTunnelFixture(4201);
    try {
      const outsideOrigin = new THREE.Vector3(
        fx.midX,
        fx.midHw.height + 4.5,
        fx.midHw.offset - fx.halfWidth - 2.8,
      );
      const insidePlayer = new THREE.Vector3(
        fx.midX,
        fx.midHw.height + 3.5,
        fx.midHw.offset - fx.halfWidth + 2.5,
      );

      fx.quantaSystem.spawnShards(outsideOrigin, 4, 4.5, fx.sectorManager, 1);

      let collectedTotal = 0;
      for (let f = 0; f < 60; f++) {
        collectedTotal += fx.quantaSystem.update(1 / 30, f / 30, insidePlayer, fx.sectorManager);
      }

      // Wall blocks LOS: zero shards may be pulled or collected across the tunnel liner
      expect(collectedTotal).toBe(0);
      const pool = (
        fx.quantaSystem as unknown as {
          pool: Array<{ active: boolean; position: { x: number; y: number; z: number } }>;
        }
      ).pool;
      for (const s of pool) {
        if (!s.active) continue;
        const hw = evaluateEWHighway(s.position.x, fx.westTunnel.gridIndex, 4201);
        expect(s.position.z).toBeLessThan(hw.offset - fx.halfWidth + 0.1);
      }
    } finally {
      fx.dispose();
    }
  });
});
