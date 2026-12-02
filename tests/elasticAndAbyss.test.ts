import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/audio/index.ts';
import { ElasticSlingshotFx } from '../src/fx/index.ts';
import { VectorMeshBuilder, auditGeometry } from '../src/geometry/index.ts';
import { CycleController, EnergyPool, type PlayerInputState } from '../src/player/index.ts';
import {
  createCircuitAbyssMaterial,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';
import { WorldMapStore } from '../src/ui/index.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  SectorManager,
  buildElasticBumperGeometry,
  buildSectorAbyssGeometry,
  buildSectorRiftPlumesGeometry,
  buildSectorTerrainGeometry,
  evalAbyssFloorY,
  findNearestSolidRimPoint,
  isChasmAt,
  type RiftRimAnchor,
} from '../src/world/index.ts';

const TEST_SEED = 42019;

function idleInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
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

function locateRealRiftCell(seed = TEST_SEED): { sx: number; sz: number; x: number; z: number } {
  for (let gx = -64; gx <= 64; gx++) {
    for (let gz = -64; gz <= 64; gz++) {
      const wx = gx * 16 + 8;
      const wz = gz * 16 + 8;
      if (!isChasmAt(wx, wz, seed)) continue;
      const rim = findNearestSolidRimPoint(wx, wz, seed);
      if (!rim || rim.y > -4) continue;
      const dx = rim.x - wx;
      const dz = rim.z - wz;
      const len = Math.hypot(dx, dz) || 1;
      if (isChasmAt(rim.x + (dx / len) * 16, rim.z + (dz / len) * 16, seed)) continue;
      return {
        sx: Math.round(wx / SECTOR_SIZE),
        sz: Math.round(wz / SECTOR_SIZE),
        x: wx,
        z: wz,
      };
    }
  }
  throw new Error('Expected at least one real fault rift cell within scan radius');
}

describe('v0.007 Rift Updraft Advertising, Deforming Abyss Trampoline, Fall Damage & Elastic Bumpers', () => {
  it('generates audited Rift Updraft Plumes and 4x4 bumpy Abyss Floor while keeping exactly 4 canonical shaders', () => {
    const rift = locateRealRiftCell();
    const anchors: RiftRimAnchor[] = [];
    const terrainBuilder = new VectorMeshBuilder();
    buildSectorTerrainGeometry(terrainBuilder, rift.sx, rift.sz, TEST_SEED, anchors);
    expect(anchors.length).toBeGreaterThan(0);
    terrainBuilder.toBufferGeometry().dispose();

    const plumes = buildSectorRiftPlumesGeometry(anchors, TEST_SEED);
    expect(plumes).not.toBeNull();
    const plumeAudit = auditGeometry(plumes!, {
      requireTronAttributes: false,
      maxTriangles: 12_000,
    });
    expect(plumeAudit.ok).toBe(true);
    expect(plumeAudit.triangleCount).toBeGreaterThan(0);
    plumes!.dispose();

    const abyss = buildSectorAbyssGeometry(rift.sx, rift.sz, TEST_SEED);
    expect(abyss).not.toBeNull();
    const abyssAudit = auditGeometry(abyss!, {
      requireTronAttributes: false,
      maxTriangles: 25_000,
    });
    expect(abyssAudit.ok).toBe(true);
    // 4x4 subdivided grid per chasm cell yields >= 32 tris per chasm cell
    expect(abyssAudit.triangleCount).toBeGreaterThanOrEqual(32);
    abyss!.dispose();

    // Verify deterministic bumpy floor height undulation around ABYSS_Y
    const samples = [0, 7, 15, 29, 43].map((d) => evalAbyssFloorY(rift.x + d, rift.z + d * 0.6, TEST_SEED));
    for (const y of samples) {
      expect(Number.isFinite(y)).toBe(true);
      expect(Math.abs(y - ABYSS_Y)).toBeLessThanOrEqual(2.2);
    }
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.2);

    // Verify tronCircuitAbyss shader deformation uniforms + ElasticSlingshotFx lifecycle with zero new shaders
    const abyssMat = createCircuitAbyssMaterial();
    expect(abyssMat.uniforms['uImpactCenter']).toBeDefined();
    expect(abyssMat.uniforms['uImpactWave']).toBeDefined();

    const fx = new ElasticSlingshotFx();
    const impact = new THREE.Vector3(rift.x, ABYSS_Y, rift.z);
    fx.triggerAbyssCharge(impact, abyssMat);
    expect(fx.isAbyssWaveActive).toBe(true);
    const waveVec = abyssMat.uniforms['uImpactWave']!.value as THREE.Vector4;
    expect(waveVec.x).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(waveVec.y) && Number.isFinite(waveVec.z) && Number.isFinite(waveVec.w)).toBe(true);

    fx.triggerAbyssJet(impact, new THREE.Vector3(18, 74, 12));
    expect(fx.isAbyssJetActive).toBe(true);
    for (let i = 0; i < 70; i++) {
      fx.update(0.04, i * 0.04, abyssMat);
      expect(Number.isFinite(waveVec.x)).toBe(true);
    }
    // Wave cleanly deactivates after ~2.18s
    expect(fx.isAbyssWaveActive).toBe(false);
    expect(waveVec.x).toBeLessThan(0);

    fx.dispose();
    abyssMat.dispose();
    expect(defaultShaderRegistry.count).toBe(4);
  });

  it('catches a real fault-rift drop (Stage 1) and catapults the player onto solid rim land (Stage 2)', () => {
    const rift = locateRealRiftCell();
    const rim = findNearestSolidRimPoint(rift.x, rift.z, TEST_SEED);
    expect(rim).not.toBeNull();
    expect(isChasmAt(rim!.x, rim!.z, TEST_SEED)).toBe(false);

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: TEST_SEED,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(rift.x, rift.z, 2);

    const onAbyssImpactStart = vi.fn();
    const onAbyssSlingshotLaunch = vi.fn();
    const controller = new CycleController({
      mode: 'normal',
      spawnPosition: new THREE.Vector3(rim!.x, rim!.y, rim!.z),
      callbacks: { onAbyssImpactStart, onAbyssSlingshotLaunch },
    });

    // Drop player straight down into the real chasm
    controller.position.set(rift.x, ABYSS_Y + 12, rift.z);
    controller.velocity.set(0, -24, 0);

    let landedSolid = false;
    for (let i = 0; i < 360; i++) {
      const st = controller.update(1 / 60, idleInput(), manager);
      if (onAbyssSlingshotLaunch.mock.calls.length > 0 && st.grounded && st.surfaceType !== 'abyss') {
        landedSolid = true;
        break;
      }
    }

    expect(onAbyssImpactStart).toHaveBeenCalledTimes(1);
    expect(onAbyssSlingshotLaunch).toHaveBeenCalledTimes(1);
    expect(controller.abyssSlingshotCount).toBe(1);
    expect(landedSolid).toBe(true);
    expect(controller.isGameOver).toBe(false);
    expect(controller.getState().surfaceType).not.toBe('abyss');

    manager.dispose();
    mat.dispose();
  });

  it('applies fair modest fall damage (>24 m/s scaled, 0<=24 m/s, halved in Siege, 0 in flying forms, Rogue permadeath at 0 HP)', () => {
    const flatWorld = {
      sampleSurface: () => ({
        height: 0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'canyon' as const,
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: () => null,
    };

    // 1. Safe landing (<= 24 m/s): ZERO fall damage
    const safeFallCb = vi.fn();
    const cSafe = new CycleController({
      mode: 'normal',
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: { onFallImpact: safeFallCb },
    });
    cSafe.position.set(0, 2.0, 0);
    cSafe.velocity.set(0, -18.0, 0);
    for (let i = 0; i < 20; i++) {
      cSafe.update(0.02, idleInput(), flatWorld);
      if (cSafe.grounded) break;
    }
    expect(cSafe.grounded).toBe(true);
    expect(cSafe.integrity).toBe(cSafe.maxIntegrity);
    expect(safeFallCb).not.toHaveBeenCalled();

    // 2. Hard landing (~40 m/s) in Vector Cycle: modest scaled damage (<= 22 HP)
    const hardFallCb = vi.fn();
    const cCycle = new CycleController({
      mode: 'normal',
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: { onFallImpact: hardFallCb },
    });
    cCycle.position.set(0, 4.0, 0);
    cCycle.velocity.set(0, -40.0, 0);
    for (let i = 0; i < 25; i++) {
      cCycle.update(0.02, idleInput(), flatWorld);
      if (cCycle.grounded) break;
    }
    const cycleLoss = cCycle.maxIntegrity - cCycle.integrity;
    expect(hardFallCb).toHaveBeenCalledTimes(1);
    expect(cycleLoss).toBeGreaterThanOrEqual(6);
    expect(cycleLoss).toBeLessThanOrEqual(22);

    // 3. Same hard landing in Siege Monolith: damage is halved by 50% armor
    const cSiege = new CycleController({
      mode: 'normal',
      spawnPosition: new THREE.Vector3(0, 0, 0),
    });
    cSiege.tryMorph('siege_monolith', flatWorld, { free: true });
    cSiege.position.set(0, 4.0, 0);
    cSiege.velocity.set(0, -40.0, 0);
    for (let i = 0; i < 25; i++) {
      cSiege.update(0.02, idleInput(), flatWorld);
      if (cSiege.grounded) break;
    }
    const siegeLoss = cSiege.maxIntegrity - cSiege.integrity;
    expect(siegeLoss).toBeGreaterThan(0);
    expect(siegeLoss).toBeLessThan(cycleLoss);

    // 4. Hover-Prism & Delta-Wing take ZERO fall damage even from steep downward velocity
    for (const airForm of ['hover_prism', 'delta_wing'] as const) {
      const cAir = new CycleController({
        mode: 'normal',
        spawnPosition: new THREE.Vector3(0, 6, 0),
      });
      cAir.tryMorph(airForm, flatWorld, { free: true });
      cAir.position.set(0, 4.0, 0);
      cAir.velocity.set(0, -45.0, 0);
      for (let i = 0; i < 20; i++) {
        cAir.update(0.02, idleInput(), flatWorld);
      }
      expect(cAir.integrity).toBe(cAir.maxIntegrity);
    }

    // 5. Rogue Mode permadeath triggers cleanly when fall damage reduces Integrity to 0
    const onRogueOver = vi.fn();
    const cRogue = new CycleController({
      mode: 'rogue',
      spawnPosition: new THREE.Vector3(0, 0, 0),
      callbacks: { onRogueGameOver: onRogueOver },
    });
    cRogue.applyDamage(cRogue.maxIntegrity - 5); // leave 5 HP
    expect(cRogue.isGameOver).toBe(false);
    cRogue.position.set(0, 4.0, 0);
    cRogue.velocity.set(0, -44.0, 0);
    for (let i = 0; i < 25; i++) {
      cRogue.update(0.02, idleInput(), flatWorld);
      if (cRogue.isGameOver) break;
    }
    expect(cRogue.isGameOver).toBe(true);
    expect(onRogueOver).toHaveBeenCalledTimes(1);
  });

  it('builds audited Kinetic Elastic Bumpers with 1:1 colliders, zero-Energy overspeed bounce, live deform, and Map POIs', () => {
    const geom = buildElasticBumperGeometry(14.5, 4.6, 2.2);
    const audit = auditGeometry(geom, { maxTriangles: 4_000 });
    expect(audit.ok).toBe(true);
    expect(audit.triangleCount).toBeGreaterThan(20);
    geom.dispose();

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: TEST_SEED,
      streamRadius: 1,
      moteCount: 0,
    });
    manager.warmupAround(-480, -480, 1);

    const bumpers = manager.getElasticBumpersInActiveSectors();
    expect(bumpers.length).toBeGreaterThanOrEqual(4);
    const hero = bumpers.find((b) => b.meta.sx === -3 && b.meta.sz === -3);
    expect(hero).toBeDefined();

    // Sync to WorldMapStore and verify 'elastic_bumper' POI markers exist
    const mapStore = new WorldMapStore();
    mapStore.syncFromSectorManager(manager);
    const originSector = mapStore.getSector(-3, -3);
    expect(originSector).toBeDefined();
    const bumperMarkers = originSector!.markers.filter((m) => m.kind === 'elastic_bumper');
    expect(bumperMarkers.length).toBeGreaterThanOrEqual(1);

    // Drive Cycle straight into hero bumper face: zero Energy spent, overspeed > 90 m/s!
    const energyPool = new EnergyPool();
    const onElasticBumperHit = vi.fn((ev: { bumperId: string }) => {
      manager.triggerElasticBumperDeform(ev.bumperId);
    });
    const [cx, cy, cz] = hero!.meta.center;
    const [nx, , nz] = hero!.meta.normal;
    const nLen = Math.hypot(nx, nz) || 1;
    const ux = nx / nLen;
    const uz = nz / nLen;
    const startPos = new THREE.Vector3(cx + ux * 5.8, cy, cz + uz * 5.8);
    const intoYaw = Math.atan2(ux, uz);

    const controller = new CycleController({
      energyPool,
      mode: 'sandbox',
      spawnPosition: startPos,
      spawnYaw: intoYaw,
      callbacks: { onElasticBumperHit },
    });
    controller.setForwardSpeed(50);
    const energyBefore = energyPool.energy;

    let hitTriggered = false;
    for (let i = 0; i < 30; i++) {
      controller.update(0.016, idleInput({ forward: true }), manager);
      if (onElasticBumperHit.mock.calls.length > 0) {
        hitTriggered = true;
        break;
      }
    }

    expect(hitTriggered).toBe(true);
    expect(controller.elasticBounceCount).toBe(1);
    expect(controller.speed).toBeGreaterThan(90);
    expect(controller.overspeedRemaining).toBeGreaterThan(1.0);
    expect(energyPool.energy).toBe(energyBefore); // ZERO Energy cost!

    // Verify bumper mesh physically squashes/snaps during animation and settles back to (1,1,1)
    manager.update(0.06, 0.06, controller.position);
    expect(hero!.mesh.scale.z).not.toBeCloseTo(1.0, 2);
    for (let i = 0; i < 30; i++) {
      manager.update(0.04, 0.1 + i * 0.04, controller.position);
    }
    expect(hero!.mesh.scale.x).toBeCloseTo(1.0, 4);
    expect(hero!.mesh.scale.y).toBeCloseTo(1.0, 4);
    expect(hero!.mesh.scale.z).toBeCloseTo(1.0, 4);

    // Verify headless Web Audio cues are safe in Node
    const audio = new AudioEngine();
    expect(() => audio.playElasticBounce(1.1, false)).not.toThrow();
    expect(() => audio.playElasticBounce(1.25, true)).not.toThrow();
    expect(() => audio.playFallImpact(0.75)).not.toThrow();
    expect(() => audio.updateRiftHum(35, true)).not.toThrow();
    audio.dispose();

    manager.dispose();
    mat.dispose();
  });
});
