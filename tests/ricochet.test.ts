import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioEngine } from '../src/audio/index.ts';
import { VectorMeshBuilder, createSurfaceStyle } from '../src/geometry/index.ts';
import {
  EnergyBoltSystem,
  EnergyPool,
  TargetingSystem,
  type RicochetEvent,
  type TargetableEntity,
  type WorldHit,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { MeshWallCollider, SectorManager } from '../src/world/index.ts';

describe('v0.002 — Mirror Ricochet Physics & High-Sheen Mirror Monoliths', () => {
  it('performs exact triangle-accurate Moller-Trumbore raycast with outward facet normals on MeshWallCollider', () => {
    const builder = new VectorMeshBuilder();
    builder.addTaperedPrism({
      baseCenter: [0, 0, 0],
      height: 18,
      bottomRadius: 4,
      topRadius: 4,
      sides: 6,
      phaseAngle: 0,
      style: createSurfaceStyle(),
    });
    const geom = builder.toBufferGeometry();
    const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
    const scene = new THREE.Scene();
    scene.add(mesh);

    const collider = MeshWallCollider.fromMesh(mesh, 'hex_mirror');
    const origin = new THREE.Vector3(0, 8, 12);
    const dir = new THREE.Vector3(0, 0, -1);
    const hit = collider.raycast(origin, dir, 30);

    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeGreaterThan(7.5);
    expect(hit!.distance).toBeLessThan(9.5);
    // Outward normal opposes incoming ray (-Z) -> positive Z component and unit length
    expect(hit!.normal.dot(dir)).toBeLessThan(-0.5);
    expect(Math.abs(hit!.normal.length() - 1)).toBeLessThan(1e-4);

    // Hiding the backing mesh immediately disables raycast hits (Visual == Collider)
    mesh.visible = false;
    expect(collider.raycast(origin, dir, 30)).toBeNull();
    geom.dispose();
  });

  it('bakes Mirror Monoliths into staticWallCollider and classifies raycasts as mirror vs destructible vs indestructible', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-480, -480, 1);

    const mirrors = manager.getMirrorMonolithsInActiveSectors();
    expect(mirrors.length).toBeGreaterThanOrEqual(8);

    const first = mirrors[0]!;
    const center = first.node.bounds.getCenter(new THREE.Vector3());
    const probeOrigin = new THREE.Vector3(center.x + 18, center.y, center.z);
    const probeDir = new THREE.Vector3(-1, 0, 0);
    const mirrorHit = manager.raycast(probeOrigin, probeDir, 35);
    expect(mirrorHit).not.toBeNull();
    expect(mirrorHit!.surfaceClass).toBe('mirror');
    expect(mirrorHit!.structureId).toBe(first.node.id);
    expect(mirrorHit!.normal.dot(probeDir)).toBeLessThan(-0.2);

    // Ray straight down onto terrain classifies as indestructible
    const groundY = manager.sampleSurface(-480, -444).height;
    const groundHit = manager.raycast(
      new THREE.Vector3(-480, groundY + 20, -444),
      new THREE.Vector3(0, -1, 0),
      40,
    );
    expect(groundHit).not.toBeNull();
    expect(groundHit!.surfaceClass).toBe('indestructible');

    manager.dispose();
    mat.dispose();
  });

  it('reflects bolts up to 3 times with v\' = v - 2(v·n)n, awards +25% bank-shot bonus (38 -> 48), and re-acquires homing targets', () => {
    // Analytic mirror wall at x = 0 (normal +X) and destructible target at (12, 5, -24)
    const mirrorX = 0;
    const targetPos = new THREE.Vector3(12, 5, -24);
    const targetHitRadius = 3.0;

    const world: WorldQuery = {
      sampleSurface: () => ({
        height: 0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'highway',
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: (origin, dir, maxDist): WorldHit | null => {
        let best: WorldHit | null = null;
        // Mirror plane at x = 0
        if (dir.x < -1e-6 && origin.x > mirrorX) {
          const t = (mirrorX - origin.x) / dir.x;
          if (t > 1e-4 && t <= maxDist) {
            best = {
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(1, 0, 0),
              distance: t,
              structureId: 'mirror_wall',
              surfaceClass: 'mirror',
            };
          }
        }
        // Destructible sphere at targetPos
        const oc = origin.clone().sub(targetPos);
        const b = oc.dot(dir);
        const c = oc.lengthSq() - targetHitRadius * targetHitRadius;
        const disc = b * b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 1e-4 && t <= maxDist && (!best || t < best.distance)) {
            const p = origin.clone().addScaledVector(dir, t);
            best = {
              point: p,
              normal: p.clone().sub(targetPos).normalize(),
              distance: t,
              structureId: 'target_enforcer',
              surfaceClass: 'actor',
            };
          }
        }
        return best;
      },
    };

    const ricochets: RicochetEvent[] = [];
    const impacts: Array<{ id?: string; damage: number; bounces: number }> = [];
    const pool = new EnergyPool({ maxEnergy: 100 });
    const bolts = new EnergyBoltSystem({
      energyPool: pool,
      boltDamage: 38,
      boltSpeed: 120,
      onBoltRicochet: (ev) => ricochets.push(ev),
      onBoltImpact: (hit, _dir, damage, bounces) =>
        impacts.push({ id: hit.structureId, damage, bounces }),
    });

    const targeting = new TargetingSystem();
    const targetEntity: TargetableEntity = {
      id: 'target_enforcer',
      label: 'REC ENFORCER',
      kind: 'enforcer',
      accentColor: '#ff3a5c',
      position: targetPos.clone(),
      velocity: new THREE.Vector3(),
      hp: 55,
      maxHp: 55,
      hostile: true,
      hitRadius: targetHitRadius,
    };
    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 500);
    cam.position.set(12, 8, 8);
    cam.lookAt(0, 5, -12);
    cam.updateMatrixWorld(true);
    targeting.update(cam, new THREE.Vector3(12, 5, 0), 120, [targetEntity]);

    // Fire from (12, 5, 0) angled at (0, 5, -12) -> reflects off x=0 mirror toward (+12, 5, -24)
    const fired = bolts.tryFire(
      new THREE.Vector3(12, 5, 0),
      new THREE.Vector3(12, 5, 0),
      new THREE.Vector3(-1, 0, -1).normalize(),
      world,
      { overrideAimPoint: new THREE.Vector3(0, 5, -12) },
    );
    expect(fired).toBe(true);

    let reacquiredId: string | null = null;
    for (let i = 0; i < 40 && impacts.length === 0; i++) {
      bolts.update(
        0.02,
        world,
        cam.position,
        (id, out) => targeting.resolveTargetPosition(id, out),
        (origin, reflectedDir) => {
          reacquiredId = targeting.findRicochetTarget(origin, reflectedDir, 120, 32);
          return reacquiredId;
        },
      );
    }

    expect(ricochets.length).toBe(1);
    expect(ricochets[0]!.bounceIndex).toBe(1);
    expect(ricochets[0]!.reflectedDir.x).toBeCloseTo(Math.SQRT1_2, 2);
    expect(ricochets[0]!.reflectedDir.z).toBeCloseTo(-Math.SQRT1_2, 2);
    expect(reacquiredId).toBe('target_enforcer');

    // Bank-shot bonus damage: 38 * 1.25 = 47.5 -> rounded to 48!
    expect(impacts.length).toBe(1);
    expect(impacts[0]!.id).toBe('target_enforcer');
    expect(impacts[0]!.bounces).toBe(1);
    expect(impacts[0]!.damage).toBe(48);

    // Pure Web Audio ricochet & relay warning helpers are zero-throw safe in headless Node
    const audio = new AudioEngine();
    expect(() => audio.playRicochetChime(1, 0.9)).not.toThrow();
    expect(() => audio.playRicochetChime(2, 0.8)).not.toThrow();
    expect(() => audio.playRicochetChime(3, 0.7)).not.toThrow();
    expect(() => audio.playRelayWarning(0.9)).not.toThrow();

    audio.dispose();
    bolts.dispose();
  });

  it('caps mirror bounces at maxBounces (3) between parallel mirrors', () => {
    const parallelMirrors: WorldQuery = {
      sampleSurface: () => ({
        height: -10,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'highway',
        slope: 0,
        biomeId: 'lattice',
      }),
      raycast: (origin, dir, maxDist): WorldHit | null => {
        if (dir.x < -1e-6 && origin.x > -5) {
          const t = (-5 - origin.x) / dir.x;
          if (t > 1e-4 && t <= maxDist) {
            return {
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(1, 0, 0),
              distance: t,
              surfaceClass: 'mirror',
            };
          }
        }
        if (dir.x > 1e-6 && origin.x < 5) {
          const t = (5 - origin.x) / dir.x;
          if (t > 1e-4 && t <= maxDist) {
            return {
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(-1, 0, 0),
              distance: t,
              surfaceClass: 'mirror',
            };
          }
        }
        return null;
      },
    };

    const ricochets: number[] = [];
    let impactBounces = -1;
    const bolts = new EnergyBoltSystem({
      energyPool: new EnergyPool({ maxEnergy: 100 }),
      boltSpeed: 120,
      maxBounces: 3,
      onBoltRicochet: (ev) => ricochets.push(ev.bounceIndex),
      onBoltImpact: (_hit, _dir, _dmg, bounces) => {
        impactBounces = bounces;
      },
    });

    bolts.tryFire(
      new THREE.Vector3(0, 5, 0),
      new THREE.Vector3(0, 5, 0),
      new THREE.Vector3(-1, 0, 0),
      parallelMirrors,
      { overrideAimPoint: new THREE.Vector3(-10, 5, 0) },
    );

    for (let i = 0; i < 40 && impactBounces < 0; i++) {
      bolts.update(0.02, parallelMirrors);
    }

    expect(ricochets).toEqual([1, 2, 3]);
    expect(impactBounces).toBe(3);
    expect(bolts.activeBoltCount).toBe(0);
    bolts.dispose();
  });
});
