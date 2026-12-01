import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  createRibbonEffectMaterial,
  createVectorSurfaceMaterial,
} from '../src/render/index.ts';
import { getRegionalCenterpieceForSector } from '../src/world/architecture/regionalCenterpieces.ts';
import { getDominantBiome } from '../src/world/biomeField.ts';
import { SECTOR_SIZE } from '../src/world/sectorTypes.ts';
import {
  ALL_SOVEREIGN_CORE_IDS,
  SOVEREIGN_CORE_MAX_HP,
  SOVEREIGN_CORE_METADATA,
  SOVEREIGN_CORE_QUANTA_REWARD,
  SOVEREIGN_HUD_RANGE,
  SOVEREIGN_PYLON_COUNT,
  SOVEREIGN_PYLON_MAX_HP,
  SOVEREIGN_PYLON_QUANTA_REWARD,
  SOVEREIGN_PYLON_RADIUS,
  SOVEREIGN_RAID_ATTACK_RANGE,
  SOVEREIGN_SHIELD_PIERCE_MULTIPLIER,
  SOVEREIGN_SWEEP_BAND_HALF_HEIGHT,
  SOVEREIGN_SWEEP_DAMAGE,
  SOVEREIGN_SWEEP_DURATION_SEC,
  SOVEREIGN_SWEEP_INTERVAL_EXPOSED_SEC,
  SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC,
  SOVEREIGN_SWEEP_MAX_RADIUS,
  SOVEREIGN_SWEEP_TELEGRAPH_SEC,
  SOVEREIGN_TOTAL_CORES,
  SovereignCoreSystem,
  resolveSovereignCenterpieces,
  type SovereignCoreLiberatedEvent,
  type SovereignPylonDestroyedEvent,
} from '../src/world/sovereignCoreSystem.ts';

describe('v0.027A: SovereignCoreSystem — 4 Grid Convergence Raid Encounters', () => {
  it('anchors all 4 Sovereign Cores deterministically at the 4 Regional Centerpieces and repositions cleanly on setSeed', () => {
    const seedA = 4201;
    const seedB = 98765;
    const scene = new THREE.Scene();
    const system = new SovereignCoreSystem(scene, { worldSeed: seedA });

    const snapshotsA = system.getCoreSnapshots();
    expect(snapshotsA).toHaveLength(SOVEREIGN_TOTAL_CORES);
    expect(snapshotsA.map((s) => s.coreId)).toEqual([...ALL_SOVEREIGN_CORE_IDS]);

    // Verify exact metadata & tactical hints
    expect(SOVEREIGN_CORE_METADATA.halo_sovereign.tacticalHint).toBe(
      'AIRBORNE DELTA WING OR HIGH-GROUND PYLON STRIKE',
    );
    expect(SOVEREIGN_CORE_METADATA.crater_sovereign.tacticalHint).toBe(
      'HOVER-PRISM MIRROR RICOCHET PIERCES SHIELD',
    );
    expect(SOVEREIGN_CORE_METADATA.citadel_sovereign.tacticalHint).toBe(
      'FLANK SHIELD PYLONS ACROSS MULTI-TIER VAULTS',
    );
    expect(SOVEREIGN_CORE_METADATA.crucible_sovereign.tacticalHint).toBe(
      'SIEGE BREACH PYLONS & BOOST PAST SWEEP PULSE',
    );

    const resolvedA = resolveSovereignCenterpieces(seedA);
    for (const snap of snapshotsA) {
      const cp = resolvedA[snap.coreId];
      // Verify the resolved anchor is a genuine RegionalCenterpieceMeta at (sx, sz)
      const biomeAtSector = getDominantBiome(cp.sx * SECTOR_SIZE, cp.sz * SECTOR_SIZE, seedA);
      const fromRegional = getRegionalCenterpieceForSector(cp.sx, cp.sz, biomeAtSector, seedA);
      expect(fromRegional).not.toBeNull();
      expect(fromRegional!.kind).toBe(snap.centerpieceKind);

      expect(snap.x).toBeCloseTo(cp.center[0], 4);
      expect(snap.z).toBeCloseTo(cp.center[2], 4);
      expect(snap.y).toBeGreaterThan(snap.deckY + 8);
      expect(snap.phase).toBe('shielded');
      expect(snap.hp).toBe(SOVEREIGN_CORE_MAX_HP);
      expect(snap.activePylons).toBe(SOVEREIGN_PYLON_COUNT);
      expect(snap.liberated).toBe(false);

      // Verify 3 Shield Pylons sit evenly at 120° around radius = 22m
      expect(snap.pylons).toHaveLength(3);
      for (let i = 0; i < 3; i++) {
        const p = snap.pylons[i]!;
        const r = Math.hypot(p.x - snap.x, p.z - snap.z);
        expect(r).toBeCloseTo(SOVEREIGN_PYLON_RADIUS, 3);
        const next = snap.pylons[(i + 1) % 3]!;
        const chord = Math.hypot(next.x - p.x, next.z - p.z);
        expect(chord).toBeCloseTo(SOVEREIGN_PYLON_RADIUS * Math.sqrt(3), 2);
      }
    }

    // Hero Halo Ring Sovereign anchors directly to curated sector (1, -2)
    const haloA = system.getCoreSnapshot('halo_sovereign');
    expect(haloA.sx).toBe(1);
    expect(haloA.sz).toBe(-2);

    // Determinism across fresh instances with identical seed
    const sceneDup = new THREE.Scene();
    const systemDup = new SovereignCoreSystem(sceneDup, { worldSeed: seedA });
    expect(systemDup.getCoreSnapshots().map((s) => [s.coreId, s.sx, s.sz, s.x, s.y, s.z])).toEqual(
      snapshotsA.map((s) => [s.coreId, s.sx, s.sz, s.x, s.y, s.z]),
    );

    // Repositioning on setSeed moves regional cores to seedB's centerpieces
    system.setSeed(seedB);
    expect(system.worldSeed).toBe(seedB);
    const resolvedB = resolveSovereignCenterpieces(seedB);
    const snapshotsB = system.getCoreSnapshots();
    let movedCount = 0;
    for (let i = 0; i < snapshotsB.length; i++) {
      const snapB = snapshotsB[i]!;
      const cpB = resolvedB[snapB.coreId];
      expect(snapB.x).toBeCloseTo(cpB.center[0], 4);
      expect(snapB.z).toBeCloseTo(cpB.center[2], 4);
      const snapA = snapshotsA[i]!;
      if (Math.hypot(snapB.x - snapA.x, snapB.z - snapA.z) > 1) {
        movedCount++;
      }
    }
    expect(movedCount).toBeGreaterThanOrEqual(2);

    systemDup.dispose();
    system.dispose();
  });

  it('uses strictly canonical tronVectorSurface & tronRibbonEffect materials, tracks them before prewarm, and passes geometry audits', () => {
    const scene = new THREE.Scene();
    const tracked: THREE.ShaderMaterial[] = [];
    const system = new SovereignCoreSystem(scene, {
      worldSeed: 4201,
      trackMaterial: (mat) => tracked.push(mat),
    });

    // 1 surface + 4 ribbon materials tracked at construction (0 runtime compiles)
    expect(tracked).toHaveLength(5);
    const allowedShaders = new Set(['tronVectorSurface', 'tronRibbonEffect']);
    for (const mat of system.getMaterials()) {
      expect(allowedShaders.has(mat.name)).toBe(true);
    }

    let surfaceMeshCount = 0;
    let ribbonMeshCount = 0;
    const auditedSurfaceGeoms = new Set<THREE.BufferGeometry>();

    system.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material as THREE.ShaderMaterial;
        expect(allowedShaders.has(mat.name)).toBe(true);
        if (mat.name === 'tronVectorSurface') {
          surfaceMeshCount++;
          auditedSurfaceGeoms.add(obj.geometry);
        } else {
          ribbonMeshCount++;
          expect(obj.geometry.getAttribute('position')).toBeDefined();
          expect(obj.geometry.getAttribute('uv')).toBeDefined();
        }
      }
    });

    expect(surfaceMeshCount).toBeGreaterThanOrEqual(4 * (2 + 3 + 1)); // outer + heart + 3 pylons + beacon spire
    expect(ribbonMeshCount).toBeGreaterThanOrEqual(4 * (1 + 3 + 1 + 1)); // shield + 3 tethers + sweep + beacon beam

    for (const geom of auditedSurfaceGeoms) {
      const report = auditGeometry(geom, {
        maxTriangles: 4_000,
        maxDegenerateTriangles: 0,
        requireTronAttributes: true,
      });
      expect(report.ok, report.issues.join('; ')).toBe(true);
      expect(report.triangleCount).toBeGreaterThan(4);
    }

    system.dispose();

    // Passing prewarmed external materials creates 0 extra materials and never disposes them
    const sharedSurface = createVectorSurfaceMaterial();
    const sharedRibbon = createRibbonEffectMaterial({ mode: 'ribbon', color: 0xff3ea5 });
    const surfaceDisposeSpy = vi.spyOn(sharedSurface, 'dispose');
    const ribbonDisposeSpy = vi.spyOn(sharedRibbon, 'dispose');
    const extraTracked: THREE.ShaderMaterial[] = [];

    const scene2 = new THREE.Scene();
    const system2 = new SovereignCoreSystem(scene2, {
      worldSeed: 4201,
      surfaceMaterial: sharedSurface,
      ribbonMaterial: sharedRibbon,
      trackMaterial: (m) => extraTracked.push(m),
    });
    expect(extraTracked).toHaveLength(0);
    system2.dispose();
    expect(surfaceDisposeSpy).not.toHaveBeenCalled();
    expect(ribbonDisposeSpy).not.toHaveBeenCalled();
    sharedSurface.dispose();
    sharedRibbon.dispose();
  });

  it('deflects normal hits on a shielded Core while shieldPiercing pierces cleanly at 1.25x', () => {
    const scene = new THREE.Scene();
    const system = new SovereignCoreSystem(scene, {
      worldSeed: 4201,
      sampleTerrainHeight: () => 10,
    });

    // Normal weapon hit on shielded Crater Sovereign is deflected
    const deflected = system.damageTarget('crater_sovereign:core', 60);
    expect(deflected.hit).toBe(true);
    expect(deflected.shieldDeflected).toBe(true);
    expect(deflected.shieldPierced).toBe(false);
    expect(deflected.damageApplied).toBe(0);
    expect(deflected.hp).toBe(SOVEREIGN_CORE_MAX_HP);
    expect(deflected.phase).toBe('shielded');

    // Hover-Prism Mirror-Ricochet beam pierces right through the shield for 1.25x damage!
    const pierced = system.damageTarget('crater_sovereign:core', 80, { shieldPiercing: true });
    expect(pierced.hit).toBe(true);
    expect(pierced.shieldDeflected).toBe(false);
    expect(pierced.shieldPierced).toBe(true);
    expect(pierced.damageApplied).toBeCloseTo(80 * SOVEREIGN_SHIELD_PIERCE_MULTIPLIER, 5);
    expect(pierced.hp).toBeCloseTo(SOVEREIGN_CORE_MAX_HP - 100, 5);
    expect(pierced.phase).toBe('shielded');

    // Mirror-piercing a shielded core all the way to 0 HP liberates it cleanly & neutralizes pylons
    const liberated = system.damageTarget('crater_sovereign:core', 300, { shieldPiercing: true });
    expect(liberated.coreLiberated).toBe(true);
    expect(liberated.phase).toBe('liberated');
    expect(liberated.hp).toBe(0);
    expect(liberated.remainingPylons).toBe(0);
    expect(liberated.quantaReward).toBe(SOVEREIGN_CORE_QUANTA_REWARD);

    system.dispose();
  });

  it('destroying all 3 Shield Pylons escalates defenders, awards 75 Q each, and exposes the Core for full damage & 4/4 Liberation', () => {
    const scene = new THREE.Scene();
    const liberatedEvents: SovereignCoreLiberatedEvent[] = [];
    const pylonEvents: SovereignPylonDestroyedEvent[] = [];

    const system = new SovereignCoreSystem(scene, {
      worldSeed: 4201,
      sampleTerrainHeight: () => 8,
      onCoreLiberated: (ev) => liberatedEvents.push(ev),
      onPylonDestroyed: (ev) => pylonEvents.push(ev),
    });

    // Initially 4 cores + 12 pylons = 16 interactable targets
    expect(system.getInteractableTargets()).toHaveLength(16);

    // Destroy all 3 pylons of halo_sovereign (in non-sequential order 2, 0, 1 to verify wave escalation)
    const partial = system.damageTarget('halo_sovereign:pylon:2', 40);
    expect(partial.hit).toBe(true);
    expect(partial.pylonDestroyed).toBe(false);
    expect(partial.hp).toBe(SOVEREIGN_PYLON_MAX_HP - 40);
    expect(partial.quantaReward).toBe(0);
    expect(partial.spawnDefenderRole).toBeNull();

    const p1 = system.damageTarget('halo_sovereign:pylon:2', 50);
    expect(p1.pylonDestroyed).toBe(true);
    expect(p1.quantaReward).toBe(SOVEREIGN_PYLON_QUANTA_REWARD);
    expect(p1.remainingPylons).toBe(2);
    expect(p1.spawnDefenderRole).toBe('interceptor');
    expect(p1.phase).toBe('shielded');

    const p2 = system.damageTarget('halo_sovereign:pylon:0', 90);
    expect(p2.pylonDestroyed).toBe(true);
    expect(p2.quantaReward).toBe(SOVEREIGN_PYLON_QUANTA_REWARD);
    expect(p2.remainingPylons).toBe(1);
    expect(p2.spawnDefenderRole).toBe('aegis_bastion');
    expect(p2.phase).toBe('shielded');

    const p3 = system.damageTarget('halo_sovereign:pylon:1', 90);
    expect(p3.pylonDestroyed).toBe(true);
    expect(p3.quantaReward).toBe(SOVEREIGN_PYLON_QUANTA_REWARD);
    expect(p3.remainingPylons).toBe(0);
    expect(p3.spawnDefenderRole).toBe('null_reaper');
    expect(p3.phase).toBe('exposed');

    expect(pylonEvents).toHaveLength(3);
    expect(pylonEvents[2]!.coreExposed).toBe(true);

    // Shield shell mesh must now be hidden while intact core mesh remains visible
    const shieldObj = system.root.getObjectByName('SovereignShieldShell_halo_sovereign');
    const coreObj = system.root.getObjectByName('SovereignOuterCore_halo_sovereign');
    const beaconObj = system.root.getObjectByName('SovereignLiberatedBeacon_halo_sovereign');
    expect(shieldObj?.visible).toBe(false);
    expect(coreObj?.visible).toBe(true);
    expect(beaconObj?.visible).toBe(false);

    // Exposed core takes 100% normal weapon damage
    const hit1 = system.damageTarget('halo_sovereign:core', 200);
    expect(hit1.shieldDeflected).toBe(false);
    expect(hit1.damageApplied).toBe(200);
    expect(hit1.hp).toBe(SOVEREIGN_CORE_MAX_HP - 200);
    expect(hit1.coreLiberated).toBe(false);

    // Finishing blow liberates halo_sovereign -> 250 Q, hides core, reveals cyan-gold beacon spire
    const kill1 = system.damageTarget('halo_sovereign:core', 250);
    expect(kill1.coreLiberated).toBe(true);
    expect(kill1.quantaReward).toBe(SOVEREIGN_CORE_QUANTA_REWARD);
    expect(kill1.liberatedCount).toBe(1);
    expect(kill1.totalCores).toBe(4);
    expect(kill1.allLiberated).toBe(false);
    expect(coreObj?.visible).toBe(false);
    expect(beaconObj?.visible).toBe(true);

    // Repeated hits on an already-liberated core are ignored
    const overkill = system.damageTarget('halo_sovereign:core', 500);
    expect(overkill.hit).toBe(false);
    expect(overkill.coreLiberated).toBe(false);

    // Liberate remaining 3 cores -> 4/4 sets allLiberated: true
    for (const coreId of ['crater_sovereign', 'citadel_sovereign', 'crucible_sovereign'] as const) {
      for (let i = 0; i < 3; i++) {
        system.damageTarget(`${coreId}:pylon:${i}`, SOVEREIGN_PYLON_MAX_HP);
      }
      system.damageTarget(`${coreId}:core`, SOVEREIGN_CORE_MAX_HP);
    }

    const prog = system.getCampaignProgress();
    expect(prog.liberatedCount).toBe(4);
    expect(prog.totalCores).toBe(4);
    expect(prog.allLiberated).toBe(true);
    expect(liberatedEvents).toHaveLength(4);
    expect(liberatedEvents[3]!.allLiberated).toBe(true);
    expect(liberatedEvents[3]!.quantaReward).toBe(SOVEREIGN_CORE_QUANTA_REWARD);
    expect(system.getInteractableTargets()).toHaveLength(0);

    system.dispose();
  });

  it('runs telegraphed Sovereign Pulse Sweep attacks: hits inside deck band, misses flying high or boosting clear, and accelerates when exposed', () => {
    const scene = new THREE.Scene();
    const sweepHits: Array<{ coreId: string; damage: number; corePos: THREE.Vector3 }> = [];

    const system = new SovereignCoreSystem(scene, {
      worldSeed: 4201,
      sampleTerrainHeight: () => 10,
      onCoreSweepHit: (coreId, damage, corePos) => sweepHits.push({ coreId, damage, corePos }),
    });

    const halo = system.getCoreSnapshot('halo_sovereign');
    const groundNear = new THREE.Vector3(halo.x + 30, halo.sweepRingY, halo.z);

    // 1. Out of HUD range (> 170m) -> update returns null and no attack triggers
    const farPos = new THREE.Vector3(halo.x + SOVEREIGN_HUD_RANGE + 50, halo.sweepRingY, halo.z);
    expect(system.update(6.0, 6.0, farPos, true)).toBeNull();
    expect(sweepHits).toHaveLength(0);

    // 2. Inside 135m raid zone with allowAttacks=false -> returns HUD snapshot, never fires sweep
    const hudBlocked = system.update(6.0, 12.0, groundNear, false);
    expect(hudBlocked).not.toBeNull();
    expect(hudBlocked!.coreId).toBe('halo_sovereign');
    expect(hudBlocked!.sweepState).toBe('idle');
    expect(sweepHits).toHaveLength(0);

    // 3. Advance cooldown (5.5s) -> enters 1.35s telegraph!
    const midTelegraph = system.update(
      SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC + 0.65,
      18.15,
      groundNear,
      true,
    );
    expect(midTelegraph).not.toBeNull();
    expect(midTelegraph!.sweepState).toBe('telegraph');
    expect(midTelegraph!.telegraphProgress).toBeGreaterThan(0.3);
    expect(midTelegraph!.telegraphProgress).toBeLessThan(0.95);
    expect(sweepHits).toHaveLength(0);

    // 4. Finish telegraph (remaining ~0.70s) + expand sweep ring across radius=30m -> hits ground player ONCE for 22 DMG!
    const sweeping = system.update(1.4, 19.55, groundNear, true);
    expect(sweeping).not.toBeNull();
    expect(sweeping!.sweepState).toBe('sweeping');
    expect(sweeping!.sweepRadius).toBeGreaterThan(25);
    expect(sweepHits).toHaveLength(1);
    expect(sweepHits[0]!.coreId).toBe('halo_sovereign');
    expect(sweepHits[0]!.damage).toBe(SOVEREIGN_SWEEP_DAMAGE);

    // Finish remaining sweep wave without double-hitting the same player
    system.update(SOVEREIGN_SWEEP_DURATION_SEC, 22.0, groundNear, true);
    expect(sweepHits).toHaveLength(1);

    // 5. Flying Delta-Wing above vertical band (+14m > 5.5m) dodges the entire next sweep cleanly!
    const flyingAbove = new THREE.Vector3(
      halo.x + 30,
      halo.sweepRingY + SOVEREIGN_SWEEP_BAND_HALF_HEIGHT + 8.5,
      halo.z,
    );
    system.update(
      SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC + SOVEREIGN_SWEEP_TELEGRAPH_SEC + SOVEREIGN_SWEEP_DURATION_SEC + 0.1,
      31.0,
      flyingAbove,
      true,
    );
    expect(sweepHits).toHaveLength(1);

    // 6. Boosting clear horizontally outside 88m (at 96m, still inside 135m raid zone) dodges cleanly!
    const boostedClear = new THREE.Vector3(halo.x + SOVEREIGN_SWEEP_MAX_RADIUS + 8, halo.sweepRingY, halo.z);
    expect(boostedClear.distanceTo(new THREE.Vector3(halo.x, halo.y, halo.z))).toBeLessThan(
      SOVEREIGN_RAID_ATTACK_RANGE,
    );
    system.update(
      SOVEREIGN_SWEEP_INTERVAL_SHIELDED_SEC + SOVEREIGN_SWEEP_TELEGRAPH_SEC + SOVEREIGN_SWEEP_DURATION_SEC + 0.1,
      40.0,
      boostedClear,
      true,
    );
    expect(sweepHits).toHaveLength(1);

    // 7. Exposing the core accelerates sweep cooldown to 4.0s!
    for (let i = 0; i < 3; i++) {
      system.damageTarget(`halo_sovereign:pylon:${i}`, SOVEREIGN_PYLON_MAX_HP);
    }
    const exposedTelegraph = system.update(
      SOVEREIGN_SWEEP_INTERVAL_EXPOSED_SEC + 0.2,
      44.2,
      groundNear,
      true,
    );
    expect(exposedTelegraph).not.toBeNull();
    expect(exposedTelegraph!.phase).toBe('exposed');
    expect(exposedTelegraph!.sweepState).toBe('telegraph');

    system.dispose();
  });

  it('round-trips exportLiberatedCoreIds / restoreLiberatedCoreIds and reset cleanly', () => {
    const sceneA = new THREE.Scene();
    const sysA = new SovereignCoreSystem(sceneA, { worldSeed: 4201 });

    // Liberate halo_sovereign and crucible_sovereign
    for (const id of ['halo_sovereign', 'crucible_sovereign'] as const) {
      for (let i = 0; i < 3; i++) {
        sysA.damageTarget(`${id}:pylon:${i}`, SOVEREIGN_PYLON_MAX_HP);
      }
      sysA.damageTarget(`${id}:core`, SOVEREIGN_CORE_MAX_HP);
    }

    const exported = sysA.exportLiberatedCoreIds();
    expect(exported).toEqual(['halo_sovereign', 'crucible_sovereign']);

    // Restore into a fresh instance (with invalid & duplicate entries ignored safely)
    const sceneB = new THREE.Scene();
    const sysB = new SovereignCoreSystem(sceneB, { worldSeed: 4201 });
    sysB.restoreLiberatedCoreIds([...exported, 'halo_sovereign', 'not_a_real_core']);

    expect(sysB.exportLiberatedCoreIds()).toEqual(['halo_sovereign', 'crucible_sovereign']);
    expect(sysB.getCampaignProgress()).toEqual({
      liberatedIds: ['halo_sovereign', 'crucible_sovereign'],
      liberatedCount: 2,
      totalCores: 4,
      allLiberated: false,
    });
    expect(sysB.getCoreSnapshot('halo_sovereign').liberated).toBe(true);
    expect(sysB.getCoreSnapshot('halo_sovereign').phase).toBe('liberated');
    expect(sysB.getCoreSnapshot('crater_sovereign').liberated).toBe(false);
    expect(sysB.getCoreSnapshot('crater_sovereign').phase).toBe('shielded');
    expect(sysB.getCoreSnapshot('crater_sovereign').activePylons).toBe(3);

    // Only 2 live cores + 6 live pylons = 8 interactable targets remain
    expect(sysB.getInteractableTargets()).toHaveLength(8);

    // Reset restores all 4 cores back to full 420 HP shielded state
    sysB.reset();
    expect(sysB.exportLiberatedCoreIds()).toEqual([]);
    expect(sysB.getCampaignProgress().liberatedCount).toBe(0);
    expect(sysB.getInteractableTargets()).toHaveLength(16);

    sysA.dispose();
    sysB.dispose();
  });
});
