import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DestructionSystem } from '../src/destruction/index.ts';
import { VectorMeshBuilder, auditGeometry } from '../src/geometry/index.ts';
import {
  EnergyBoltSystem,
  EnergyPool,
  TargetingSystem,
  computeInterceptPoint,
  type TargetableEntity,
  type WorldQuery,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { SettingsStore } from '../src/ui/index.ts';
import {
  ABYSS_Y,
  SectorManager,
  buildFarHorizonTerrainGeometry,
  buildSectorAbyssGeometry,
  buildSectorTerrainGeometry,
  isChasmAt,
  sampleTerrainSurface,
} from '../src/world/index.ts';

describe('Continuous Faceted Vector Terrain & Solid Structure Collisions', () => {
  it('keeps the open world overwhelmingly solid grounded terrain with rare localized fault rifts and a 200m+ solid spawn sanctuary', () => {
    const seed = 42019;
    let solidCount = 0;
    let chasmCount = 0;

    let minH = Infinity;
    let maxH = -Infinity;
    for (let x = -1200; x <= 1200; x += 48) {
      for (let z = -1200; z <= 1200; z += 48) {
        const sample = sampleTerrainSurface(x, z, seed);
        if (sample.isChasm) {
          chasmCount++;
          expect(sample.height).toBe(ABYSS_Y);
        } else {
          solidCount++;
          expect(sample.height).toBeGreaterThan(ABYSS_Y + 20);
          // Steep alpine mountain flanks stay strictly >= 0.24 (> 0.12 vertical chasm wall threshold)
          expect(sample.normal.y).toBeGreaterThanOrEqual(0.24);
          expect(Math.abs(sample.normal.length() - 1)).toBeLessThan(1e-3);
          if (sample.height < minH) minH = sample.height;
          if (sample.height > maxH) maxH = sample.height;
        }
      }
    }

    // Monumental 3D mountain topography spans > 95m vertical relief (-24m valleys .. +128m peaks)
    expect(maxH - minH).toBeGreaterThan(95);
    expect(maxH).toBeGreaterThan(85);
    expect(minH).toBeLessThan(-14);

    // Curated spawn vista framing peaks tower high left/right and (0, -160) carves a deep hero valley
    expect(sampleTerrainSurface(-155, -145, seed).height).toBeGreaterThan(70);
    expect(sampleTerrainSurface(160, -155, seed).height).toBeGreaterThan(75);
    expect(sampleTerrainSurface(0, -160, seed).height).toBeLessThan(-12);

    const total = solidCount + chasmCount;
    const chasmRatio = chasmCount / total;
    // Rare dramatic localized fault rifts (~1.5-4.5% of world), >95% solid grounded vector earth
    expect(chasmRatio).toBeGreaterThanOrEqual(0.01);
    expect(chasmRatio).toBeLessThanOrEqual(0.05);
    expect(chasmCount).toBeGreaterThan(20);

    // >= 200m solid grounded sanctuary around spawn (0, 24) — zero chasms beneath spawn highways
    for (let r = 0; r <= 200; r += 16) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const sx = Math.cos(ang) * r;
        const sz = 24 + Math.sin(ang) * r;
        expect(isChasmAt(sx, sz, seed)).toBe(false);
      }
    }
  });

  it('emits clean audited faceted terrain, far-horizon skirt, and chasm-only abyss floor geometry', () => {
    const builder = new VectorMeshBuilder();
    buildSectorTerrainGeometry(builder, 0, 0, 42019);
    const geom = builder.toBufferGeometry();
    const audit = auditGeometry(geom, { maxTriangles: 15000 });
    expect(audit.ok, audit.issues.join(', ')).toBe(true);
    expect(audit.triangleCount).toBeGreaterThan(120);
    geom.dispose();

    // Solid spawn sector (0, 0) has zero chasm cells -> buildSectorAbyssGeometry returns null (no hidden abyss ocean)
    expect(buildSectorAbyssGeometry(0, 0, 42019)).toBeNull();

    // At least one nearby sector contains a rare rift -> emits clean localized abyss floor quads only inside chasm cells
    let foundRiftAbyss = false;
    for (let sx = -4; sx <= 4 && !foundRiftAbyss; sx++) {
      for (let sz = -4; sz <= 4 && !foundRiftAbyss; sz++) {
        const abyssGeom = buildSectorAbyssGeometry(sx, sz, 42019);
        if (abyssGeom) {
          const pos = abyssGeom.getAttribute('position');
          const uv = abyssGeom.getAttribute('uv');
          const idx = abyssGeom.getIndex();
          expect(pos).toBeDefined();
          expect(uv).toBeDefined();
          expect(idx).not.toBeNull();
          expect(idx!.count).toBeGreaterThan(0);
          expect(idx!.count % 3).toBe(0);
          for (let i = 0; i < idx!.count; i += 3) {
            const a = idx!.getX(i);
            const b = idx!.getX(i + 1);
            const c = idx!.getX(i + 2);
            const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
            const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
            const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
            expect(Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz)).toBe(true);
            expect(Math.abs(cy - ABYSS_Y)).toBeLessThanOrEqual(2.0);
            expect(isChasmAt(cx, cz, 42019)).toBe(true);
          }
          abyssGeom.dispose();
          foundRiftAbyss = true;
        }
      }
    }
    expect(foundRiftAbyss).toBe(true);

    // Far-horizon terrain skirt audits cleanly with zero NaNs or degenerate triangles
    const horizonGeom = buildFarHorizonTerrainGeometry(0, 0, 2, 42019);
    const horizonAudit = auditGeometry(horizonGeom, { maxTriangles: 12000 });
    expect(horizonAudit.ok, horizonAudit.issues.join(', ')).toBe(true);
    expect(horizonAudit.triangleCount).toBeGreaterThan(200);
    horizonGeom.dispose();
  });

  it('resolves horizontal collisions against live tower bases and clears collider immediately on demolition', () => {
    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 1,
      moteCount: 4,
    });
    manager.warmupAround(-320, -320, 1);

    const destruction = new DestructionSystem({ scene, sectorManager: manager, surfaceMaterial: mat });
    const sectorW = manager.getSector(-2, -2)!;
    const tower = Array.from(sectorW.destructibleParts.values()).find(
      (p) => p.spec.kind === 'tower',
    )!;
    expect(tower).toBeDefined();

    const center = new THREE.Vector3();
    tower.spec.bounds.getCenter(center);
    const testY = tower.spec.bounds.min.y + 1.0;

    // Colliding into tower base produces a clear horizontal push-out
    const hitBefore = manager.resolveHorizontalCollision(
      tower.spec.bounds.max.x + 0.5,
      testY,
      center.z,
      1.75,
    );
    expect(hitBefore).not.toBeNull();
    expect(hitBefore!.pushX).toBeGreaterThan(0.5);

    // Demolish the tower -> collider disappears immediately
    destruction.applyHit(tower.spec.id, center, new THREE.Vector3(0, 0, -1), 500);
    const hitAfter = manager.resolveHorizontalCollision(
      tower.spec.bounds.max.x + 0.5,
      testY,
      center.z,
      1.75,
    );
    expect(hitAfter).toBeNull();

    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });
});

describe('Dual-Mode Vector Targeting System & SettingsStore', () => {
  it('solves exact ballistic intercept lead for fast moving aerial targets', () => {
    const shooter = new THREE.Vector3(0, 6, 0);
    const targetPos = new THREE.Vector3(0, 16, -60);
    const targetVel = new THREE.Vector3(28, 0, 0);
    const boltSpeed = 165;

    const lead = computeInterceptPoint(shooter, boltSpeed, targetPos, targetVel);
    expect(lead.x).toBeGreaterThan(8);

    // Verify bolt flight time to lead equals target arrival time at lead
    const flightTime = shooter.distanceTo(lead) / boltSpeed;
    const predictedTargetAtT = targetPos.clone().addScaledVector(targetVel, flightTime);
    expect(lead.distanceTo(predictedTargetAtT)).toBeLessThan(0.05);
  });

  it('supports Homing Arc, Predictive Intercept Lead, Manual, Tab cycling, and off-screen threat chevrons', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 500);
    camera.position.set(0, 10, 10);
    camera.lookAt(0, 10, -40);
    camera.updateMatrixWorld(true);

    const playerPos = new THREE.Vector3(0, 6, 0);
    const targets: TargetableEntity[] = [
      {
        id: 'harv_1',
        label: 'REC HARVESTER',
        kind: 'harvester',
        accentColor: '#ff861a',
        position: new THREE.Vector3(2, 14, -42),
        velocity: new THREE.Vector3(4, 0, 0),
        hp: 70,
        maxHp: 70,
        hostile: false,
        hitRadius: 3.8,
      },
      {
        id: 'enf_front',
        label: 'REC ENFORCER',
        kind: 'enforcer',
        accentColor: '#ff3a5c',
        position: new THREE.Vector3(-4, 15, -48),
        velocity: new THREE.Vector3(24, 0, 0),
        hp: 55,
        maxHp: 55,
        hostile: true,
        hitRadius: 4.4,
      },
      {
        id: 'enf_behind',
        label: 'REC ENFORCER',
        kind: 'enforcer',
        accentColor: '#ff3a5c',
        position: new THREE.Vector3(0, 14, 48),
        velocity: new THREE.Vector3(0, 0, 0),
        hp: 55,
        maxHp: 55,
        hostile: true,
        hitRadius: 4.4,
      },
    ];

    const targeting = new TargetingSystem();

    // 1. Auto-cone defaults to homing mode and prioritizes hostile enforcer ahead + flags behind threat
    const snapHoming = targeting.update(camera, playerPos, 165, targets);
    expect(snapHoming.locked?.id).toBe('enf_front');
    expect(snapHoming.offscreenThreats.some((c) => c.id === 'enf_behind')).toBe(true);

    const homingSol = targeting.computeFiringSolution(playerPos, 165, new THREE.Vector3(0, 10, -100));
    expect(homingSol.homingTargetId).toBe('enf_front');

    // 2. Predictive Intercept Lead mode disables homing and exposes lead pip
    targeting.setOptions('predictive', 'autoCone');
    const snapPred = targeting.update(camera, playerPos, 165, targets);
    expect(snapPred.locked?.leadVisible).toBe(true);
    const predSol = targeting.computeFiringSolution(playerPos, 165, new THREE.Vector3(0, 10, -100));
    expect(predSol.homingTargetId).toBeNull();
    expect(predSol.aimPoint.x).toBeGreaterThan(-4); // led along +X velocity

    // 3. Tab cycles cleanly across targets
    const firstTab = targeting.cycleTabLock(camera, playerPos, targets);
    expect(firstTab?.hostile).toBe(true);
    const secondTab = targeting.cycleTabLock(camera, playerPos, targets);
    expect(secondTab?.id).not.toBe(firstTab?.id);

    // 4. Manual clears lock completely
    targeting.setOptions('manual', 'autoCone');
    const snapManual = targeting.update(camera, playerPos, 165, targets);
    expect(snapManual.locked).toBeNull();
  });

  it('curves homing Energy Bolts in flight to strike an off-axis moving target', () => {
    const energyPool = new EnergyPool({ maxEnergy: 100 });
    const movingTarget = new THREE.Vector3(12, 12, -38);
    let struck = false;

    const mockWorld: WorldQuery = {
      sampleSurface: () => ({
        height: 0,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'canyon',
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: (origin, dir, maxDist) => {
        const ray = new THREE.Ray(origin, dir.clone().normalize());
        const hit = ray.intersectSphere(new THREE.Sphere(movingTarget, 4.4), new THREE.Vector3());
        if (!hit) return null;
        const dist = origin.distanceTo(hit);
        if (dist > maxDist) return null;
        return { point: hit, normal: new THREE.Vector3(0, 0, 1), distance: dist, structureId: 'actor:enf_1' };
      },
    };

    const bolts = new EnergyBoltSystem({
      energyPool,
      onBoltImpact: (hit) => {
        if (hit.structureId === 'actor:enf_1') struck = true;
      },
    });

    // Fire slightly off-axis with homingTargetId enabled
    const fired = bolts.tryFire(
      new THREE.Vector3(0, 6, 0),
      new THREE.Vector3(0, 7, 4),
      new THREE.Vector3(0, 0.1, -1).normalize(),
      mockWorld,
      {
        overrideAimPoint: new THREE.Vector3(4, 10, -38),
        homingTargetId: 'enf_1',
      },
    );
    expect(fired).toBe(true);

    for (let i = 0; i < 40 && !struck; i++) {
      movingTarget.x += 0.35; // Target strafes sideways while bolt is in flight
      bolts.update(0.02, mockWorld, undefined, (id, out) => {
        if (id !== 'enf_1') return false;
        out.copy(movingTarget);
        return true;
      });
    }
    expect(struck).toBe(true);
    bolts.dispose();
  });

  it('persists, clamps, notifies, and resets Glow settings via SettingsStore', () => {
    const store = new SettingsStore();
    const seen: string[] = [];
    const unsub = store.subscribe((s) =>
      seen.push(`${s.targetingMode}:${s.bloomPreset}:${s.musicTheme}`),
    );

    expect(store.get().targetingMode).toBe('homing');
    expect(store.get().musicTheme).toBe('auto');
    expect(store.get().musicVolume).toBeCloseTo(0.75, 4);
    expect(store.get().sfxVolume).toBeCloseTo(0.85, 4);
    store.update({
      targetingMode: 'predictive',
      bloomPreset: 'high',
      masterVolume: 1.5,
      musicVolume: -0.25,
      sfxVolume: 1.8,
      musicTheme: 'ares_pulse',
    });
    expect(store.get().targetingMode).toBe('predictive');
    expect(store.get().bloomPreset).toBe('high');
    expect(store.get().masterVolume).toBe(1);
    expect(store.get().musicVolume).toBe(0);
    expect(store.get().sfxVolume).toBe(1);
    expect(store.get().musicTheme).toBe('ares_pulse');
    expect(seen).toContain('predictive:high:ares_pulse');

    store.update({ musicVolume: 0.42, sfxVolume: 0.64 });
    expect(store.get().musicVolume).toBeCloseTo(0.42, 4);
    expect(store.get().sfxVolume).toBeCloseTo(0.64, 4);

    // Invalid musicTheme values fall back cleanly to 'auto'
    store.update({ musicTheme: 'invalid_track' as unknown as 'auto' });
    expect(store.get().musicTheme).toBe('auto');

    store.update({ musicTheme: 'forge_overdrive' });
    expect(store.get().musicTheme).toBe('forge_overdrive');

    store.resetDefaults();
    expect(store.get().targetingMode).toBe('homing');
    expect(store.get().bloomPreset).toBe('medium');
    expect(store.get().musicTheme).toBe('auto');
    expect(store.get().musicVolume).toBeCloseTo(0.75, 4);
    expect(store.get().sfxVolume).toBeCloseTo(0.85, 4);
    unsub();
  });

  it('persists, merges partial updates, deep-clones, and resets poiHudMarkers in SettingsStore', () => {
    const storageData = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (key: string) => storageData.get(key) ?? null,
          setItem: (key: string, val: string) => {
            storageData.set(key, val);
          },
          removeItem: (key: string) => {
            storageData.delete(key);
          },
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      const store = new SettingsStore();
      // 1. Defaults: 5 ON, 3 OFF
      const initial = store.get();
      expect(initial.poiHudMarkers).toEqual({
        relic_shrine: true,
        blueprint_vault: true,
        regional_centerpiece: true,
        mountain_tunnel: true,
        grand_plan: true,
        relay_gate: false,
        megastructure: false,
        elastic_bumper: false,
      });

      // 2. Deep-clone isolation on get()
      initial.poiHudMarkers.relic_shrine = false;
      expect(store.get().poiHudMarkers.relic_shrine).toBe(true);

      // 3. Partial update merges cleanly without wiping sibling categories
      store.update({
        poiHudMarkers: {
          relay_gate: true,
          grand_plan: false,
        } as unknown as ReturnType<SettingsStore['get']>['poiHudMarkers'],
      });
      expect(store.get().poiHudMarkers.relay_gate).toBe(true);
      expect(store.get().poiHudMarkers.grand_plan).toBe(false);
      expect(store.get().poiHudMarkers.relic_shrine).toBe(true);
      expect(store.get().poiHudMarkers.elastic_bumper).toBe(false);

      // 4. Persisted to localStorage and hydrated cleanly on reload
      const reloaded = new SettingsStore();
      expect(reloaded.get().poiHudMarkers.relay_gate).toBe(true);
      expect(reloaded.get().poiHudMarkers.grand_plan).toBe(false);
      expect(reloaded.get().poiHudMarkers.relic_shrine).toBe(true);
      expect(reloaded.get().poiHudMarkers.megastructure).toBe(false);

      // 5. Corrupt persisted values sanitize cleanly back to defaults
      storageData.set(
        'glow.settings.v1',
        JSON.stringify({ poiHudMarkers: { relay_gate: 'bad', elastic_bumper: true } }),
      );
      const sanitizedReload = new SettingsStore();
      expect(sanitizedReload.get().poiHudMarkers.relay_gate).toBe(false);
      expect(sanitizedReload.get().poiHudMarkers.elastic_bumper).toBe(true);
      expect(sanitizedReload.get().poiHudMarkers.mountain_tunnel).toBe(true);

      // 6. resetDefaults restores exact default 5-ON / 3-OFF map and deep-clones
      const resetSnap = sanitizedReload.resetDefaults();
      expect(resetSnap.poiHudMarkers).toEqual({
        relic_shrine: true,
        blueprint_vault: true,
        regional_centerpiece: true,
        mountain_tunnel: true,
        grand_plan: true,
        relay_gate: false,
        megastructure: false,
        elastic_bumper: false,
      });
      resetSnap.poiHudMarkers.blueprint_vault = false;
      expect(sanitizedReload.get().poiHudMarkers.blueprint_vault).toBe(true);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>)['window'];
      } else {
        Object.defineProperty(globalThis, 'window', {
          value: prevWindow,
          configurable: true,
          writable: true,
        });
      }
    }
  });
});
