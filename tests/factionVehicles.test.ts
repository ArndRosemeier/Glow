import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ALL_FACTION_IDS,
  type FactionId,
} from '../src/factions/index.ts';
import {
  FACTION_VEHICLES,
  getFactionVehicle,
} from '../src/factions/factionVehicles.ts';
import { auditGeometry, type GeometryAuditReport } from '../src/geometry/index.ts';
import {
  ALL_PLAYER_FORM_IDS,
  CycleController,
  type PlayerFormId,
} from '../src/player/index.ts';
import {
  FactionVehicleVisual,
  buildFactionVehicleGeometry,
  buildFactionVehicleParts,
  createFactionFormDefinition,
  createFactionVehicleVisual,
  getCachedFactionVehicleGeometry,
} from '../src/player/factionVehicleVisuals.ts';
import {
  CANONICAL_SHADER_IDS,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/index.ts';

interface GeometrySignature {
  readonly key: string;
  readonly factionId: FactionId;
  readonly slotFormId: PlayerFormId;
  readonly hullTriangles: number;
  readonly totalTriangles: number;
  readonly bboxSize: readonly [number, number, number];
  readonly bboxMinY: number;
  readonly vertexHash: string;
}

function computeVertexHash(geometry: THREE.BufferGeometry): string {
  const pos = geometry.getAttribute('position');
  let h1 = 2166136261;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < pos.count; i++) {
    const qx = Math.round(pos.getX(i) * 100);
    const qy = Math.round(pos.getY(i) * 100);
    const qz = Math.round(pos.getZ(i) * 100);
    h1 = Math.imul(h1 ^ qx, 16777619) ^ Math.imul(qy, 2246822519);
    h2 = Math.imul(h2 ^ qz, 3266489917) ^ (h1 >>> 13);
  }
  return `${pos.count}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

function collectAllSignatures(): GeometrySignature[] {
  const signatures: GeometrySignature[] = [];
  for (const factionId of ALL_FACTION_IDS) {
    for (const slotFormId of ALL_PLAYER_FORM_IDS) {
      const hull = buildFactionVehicleGeometry(factionId, slotFormId);
      const hullAudit: GeometryAuditReport = auditGeometry(hull, { maxTriangles: 15_000 });
      const parts = buildFactionVehicleParts(factionId, slotFormId);
      let partTriangles = 0;
      for (const p of parts) {
        const pAudit = auditGeometry(p.geometry, { maxTriangles: 15_000 });
        partTriangles += pAudit.triangleCount;
        p.geometry.dispose();
      }
      signatures.push({
        key: `${factionId}:${slotFormId}`,
        factionId,
        slotFormId,
        hullTriangles: hullAudit.triangleCount,
        totalTriangles: hullAudit.triangleCount + partTriangles,
        bboxSize: hullAudit.boundingBox.size,
        bboxMinY: hullAudit.boundingBox.min[1],
        vertexHash: computeVertexHash(hull),
      });
      hull.dispose();
    }
  }
  return signatures;
}

describe('Glow v0.033 Part 2A: 16 StarCraft-Distinct Faction Player Vehicles', () => {
  it('passes auditGeometry with 0 defects, valid Tron attributes, and y >= 0 ground clearance across all 16 hulls and all animated sub-parts', () => {
    for (const factionId of ALL_FACTION_IDS) {
      for (const slotFormId of ALL_PLAYER_FORM_IDS) {
        const label = `${factionId}:${slotFormId}`;
        const hull = buildFactionVehicleGeometry(factionId, slotFormId);
        const hullReport = auditGeometry(hull, { maxTriangles: 15_000 });

        expect(hullReport.issues, `${label} hull issues`).toEqual([]);
        expect(hullReport.ok, `${label} hull ok`).toBe(true);
        expect(hullReport.nonFiniteCount, `${label} hull nonFinite`).toBe(0);
        expect(hullReport.badNormalCount, `${label} hull badNormals`).toBe(0);
        expect(hullReport.degenerateTriangleCount, `${label} hull degenerate`).toBe(0);
        expect(hullReport.triangleCount, `${label} hull tri min`).toBeGreaterThanOrEqual(48);
        expect(hullReport.triangleCount, `${label} hull tri max`).toBeLessThanOrEqual(1400);
        // Strict vertical ground clearance: no geometry extends below y = 0
        expect(hullReport.boundingBox.min[1], `${label} hull minY >= 0`).toBeGreaterThanOrEqual(0);
        hull.dispose();

        const parts = buildFactionVehicleParts(factionId, slotFormId);
        expect(parts.length, `${label} has animated sub-parts`).toBeGreaterThanOrEqual(1);
        let totalTris = hullReport.triangleCount;
        for (const part of parts) {
          const partReport = auditGeometry(part.geometry, { maxTriangles: 15_000 });
          expect(partReport.issues, `${label}.${part.name} issues`).toEqual([]);
          expect(partReport.ok, `${label}.${part.name} ok`).toBe(true);
          expect(partReport.nonFiniteCount, `${label}.${part.name} nonFinite`).toBe(0);
          expect(partReport.badNormalCount, `${label}.${part.name} badNormals`).toBe(0);
          expect(partReport.degenerateTriangleCount, `${label}.${part.name} degenerate`).toBe(0);
          totalTris += partReport.triangleCount;
          part.geometry.dispose();
        }
        expect(totalTris, `${label} total vehicle triangles`).toBeGreaterThanOrEqual(96);
        expect(totalTris, `${label} total vehicle triangles budget`).toBeLessThanOrEqual(1600);
      }
    }
  });

  it('guarantees pairwise geometric uniqueness across all 4 factions per slot AND all 4 slots per faction', () => {
    const sigs = collectAllSignatures();
    expect(sigs.length).toBe(16);

    // Every one of the 16 vehicles has a unique vertex hash
    const allHashes = new Set(sigs.map((s) => s.vertexHash));
    expect(allHashes.size).toBe(16);

    const isGeometricallyDistinct = (a: GeometrySignature, b: GeometrySignature): boolean => {
      const dx = Math.abs(a.bboxSize[0] - b.bboxSize[0]);
      const dy = Math.abs(a.bboxSize[1] - b.bboxSize[1]);
      const dz = Math.abs(a.bboxSize[2] - b.bboxSize[2]);
      const triDiff = Math.abs(a.totalTriangles - b.totalTriangles);
      return a.vertexHash !== b.vertexHash && (dx + dy + dz > 0.35 || triDiff >= 12);
    };

    // Pairwise distinct across all 4 factions within every slot
    for (const slotFormId of ALL_PLAYER_FORM_IDS) {
      const slotSigs = sigs.filter((s) => s.slotFormId === slotFormId);
      expect(slotSigs.length).toBe(4);
      for (let i = 0; i < slotSigs.length; i++) {
        for (let j = i + 1; j < slotSigs.length; j++) {
          const a = slotSigs[i]!;
          const b = slotSigs[j]!;
          expect(
            isGeometricallyDistinct(a, b),
            `Expected ${a.key} and ${b.key} to have distinct silhouettes`,
          ).toBe(true);
        }
      }
    }

    // Pairwise distinct across all 4 slots within every faction
    for (const factionId of ALL_FACTION_IDS) {
      const factionSigs = sigs.filter((s) => s.factionId === factionId);
      expect(factionSigs.length).toBe(4);
      for (let i = 0; i < factionSigs.length; i++) {
        for (let j = i + 1; j < factionSigs.length; j++) {
          const a = factionSigs[i]!;
          const b = factionSigs[j]!;
          expect(
            isGeometricallyDistinct(a, b),
            `Expected ${a.key} and ${b.key} to have distinct silhouettes`,
          ).toBe(true);
        }
      }
    }

    // Signature architectural silhouette proportions
    const byKey = new Map(sigs.map((s) => [s.key, s]));
    // Tall spire & obelisk siege cruisers (distinct from squat tank hull)
    expect(byKey.get('weavers:siege_monolith')!.bboxSize[1]).toBeGreaterThan(3.0);
    expect(byKey.get('archivists:siege_monolith')!.bboxSize[1]).toBeGreaterThan(3.0);
    // Wide armored dreadnought siege hull
    expect(byKey.get('reclaimers:siege_monolith')!.bboxSize[0]).toBeGreaterThan(4.4);
    expect(byKey.get('reclaimers:siege_monolith')!.bboxSize[2]).toBeGreaterThan(4.8);
    // All 4 delta_wing airframes have wide spans >= 4.5m
    for (const factionId of ALL_FACTION_IDS) {
      expect(byKey.get(`${factionId}:delta_wing`)!.bboxSize[0]).toBeGreaterThan(4.5);
    }
  });

  it('caches shared vehicle hull geometries safely across multiple instances without disposal corruption', () => {
    const sharedSurface = createVectorSurfaceMaterial();
    for (const factionId of ALL_FACTION_IDS) {
      for (const slotFormId of ALL_PLAYER_FORM_IDS) {
        const cachedA = getCachedFactionVehicleGeometry(factionId, slotFormId);
        const cachedB = getCachedFactionVehicleGeometry(factionId, slotFormId);
        expect(cachedA).toBe(cachedB);

        const vis1 = createFactionVehicleVisual(factionId, slotFormId, {
          surfaceMaterial: sharedSurface,
        }) as FactionVehicleVisual;
        const vis2 = createFactionVehicleVisual(factionId, slotFormId, {
          surfaceMaterial: sharedSurface,
        }) as FactionVehicleVisual;

        expect(vis1.hullMesh.geometry).toBe(cachedA);
        expect(vis2.hullMesh.geometry).toBe(cachedA);
        expect(vis1.hullMesh.material).toBe(sharedSurface);

        // Disposing vis1 must leave cached geometry intact for vis2
        vis1.dispose();
        const postAudit = auditGeometry(vis2.hullMesh.geometry, { maxTriangles: 15_000 });
        expect(postAudit.ok).toBe(true);
        vis2.dispose();
      }
    }
    sharedSurface.dispose();
  });

  it('hydrates all 16 PlayerFormDefinitions with unique names/weapons, balanced stats, -Z forward orientation, zero new shaders, and full visual lifecycle', () => {
    const scene = new THREE.Scene();
    const sharedSurface = createVectorSurfaceMaterial();
    const trackedMaterials: THREE.ShaderMaterial[] = [];
    const onMaterialCreated = (m: THREE.ShaderMaterial) => trackedMaterials.push(m);

    const controller = new CycleController({ spawnPosition: new THREE.Vector3(0, 2, 0) });
    const baseState = controller.getState();

    const displayNames = new Set<string>();
    const weaponLabels = new Set<string>();

    for (const factionId of ALL_FACTION_IDS) {
      for (const slotFormId of ALL_PLAYER_FORM_IDS) {
        const spec = getFactionVehicle(factionId, slotFormId);
        expect(spec).toBe(FACTION_VEHICLES[factionId][slotFormId]);

        const def = createFactionFormDefinition(factionId, slotFormId);
        expect(def.id).toBe(slotFormId);
        expect(def.slot).toBe(spec.slot);
        expect(def.displayName).toBe(spec.displayName);
        expect(def.weaponLabel).toBe(spec.weaponLabel);
        expect(def.description).toBe(spec.tagline);
        expect(def.cruiseSpeed).toBe(spec.cruiseSpeed);
        expect(def.boostSpeed).toBe(spec.boostSpeed);
        expect(def.jumpImpulse).toBe(spec.jumpImpulse);
        expect(def.collisionRadius).toBe(spec.collisionRadius);
        expect(def.headClearance).toBe(spec.headClearance);
        expect(def.damageMultiplier).toBe(spec.damageMultiplier);

        displayNames.add(def.displayName);
        weaponLabels.add(def.weaponLabel);

        const visual = def.createVisual({
          surfaceMaterial: sharedSurface,
          onMaterialCreated,
        }) as FactionVehicleVisual;

        expect(visual.id).toBe(slotFormId);
        expect(visual.factionId).toBe(factionId);
        expect(visual.silhouetteKey).toBe(spec.silhouetteKey);
        expect(visual.trailMesh).toBeInstanceOf(THREE.Mesh);

        // Mount into scene & update at yaw = 0 (facing -Z)
        visual.mount(scene);
        expect(scene.children).toContain(visual.group);
        expect(scene.children).toContain(visual.trailMesh);

        const movingState = {
          ...baseState,
          position: new THREE.Vector3(0, 2, 0),
          yaw: 0,
          forwardSpeed: 32,
          speed: 32,
          boosting: true,
          aimYaw: 0,
        };
        visual.update(0.04, movingState, 0.04);

        // Verify -Z forward alignment: muzzle in front (-Z), FP lookTarget far ahead (-Z)
        const muzzle = visual.getMuzzleWorldPosition(new THREE.Vector3());
        expect(Number.isFinite(muzzle.x) && Number.isFinite(muzzle.y) && Number.isFinite(muzzle.z)).toBe(true);
        expect(muzzle.z, `${factionId}:${slotFormId} muzzle ahead (-Z)`).toBeLessThan(-1.2);
        expect(muzzle.y, `${factionId}:${slotFormId} muzzle above ground`).toBeGreaterThan(2.0);

        const fpPos = new THREE.Vector3();
        const fpLook = new THREE.Vector3();
        visual.getFirstPersonAnchor(fpPos, fpLook);
        expect(fpLook.z, `${factionId}:${slotFormId} FP looks toward -Z`).toBeLessThan(fpPos.z - 15);

        // Verify secondary muzzles
        const secondary: THREE.Vector3[] = [];
        visual.getSecondaryMuzzles(secondary);
        if (slotFormId === 'delta_wing') {
          expect(secondary.length, `${factionId}:delta_wing 3 salvo muzzles`).toBe(3);
          expect(Math.abs(secondary[1]!.x - secondary[2]!.x)).toBeGreaterThan(3.0);
        } else if (factionId === 'reclaimers' && slotFormId === 'cycle') {
          expect(secondary.length).toBe(2);
        } else {
          expect(secondary.length).toBe(1);
        }

        // Verify Siege turret slewing + recoil on all 4 siege_monolith vehicles
        if (slotFormId === 'siege_monolith') {
          expect(visual.turretGroup).not.toBeNull();
          expect(visual.cannonRecoilGroup).not.toBeNull();
          for (let i = 0; i < 16; i++) {
            visual.update(0.04, { ...movingState, aimYaw: Math.PI * 0.5 }, 0.08 + i * 0.04);
          }
          expect(visual.turretYaw).toBeGreaterThan(1.0);
          visual.triggerRecoil();
          expect(visual.currentRecoilOffset).toBeGreaterThan(0.6);
          visual.update(0.04, { ...movingState, aimYaw: Math.PI * 0.5 }, 0.8);
          expect(visual.currentRecoilOffset).toBeLessThan(0.68);
          expect(visual.cannonRecoilGroup!.position.z).toBeGreaterThan(0);
        }

        // Visibility toggle & resetTrail & clean dispose
        visual.setVisible(false);
        expect(visual.group.visible).toBe(false);
        expect(visual.trailMesh.visible).toBe(false);
        visual.setVisible(true);
        expect(visual.group.visible).toBe(true);
        visual.resetTrail();
        visual.dispose();
        expect(scene.children).not.toContain(visual.group);
      }
    }

    expect(displayNames.size).toBe(16);
    expect(weaponLabels.size).toBe(16);

    // Every tracked material uses canonical tronRibbonEffect shader — ZERO new shaders!
    expect(trackedMaterials.length).toBeGreaterThanOrEqual(16);
    for (const mat of trackedMaterials) {
      expect(mat.name).toBe('tronRibbonEffect');
    }
    expect(defaultShaderRegistry.count).toBe(4);
    expect(defaultShaderRegistry.listIds()).toEqual([...CANONICAL_SHADER_IDS]);

    sharedSurface.dispose();
  });

  it('animates faction signature sub-parts (Weaver orbiting lancets, Architect tumbling core, Reclaimer VTOL turbines, Archivist counter-rotating halos)', () => {
    const sharedSurface = createVectorSurfaceMaterial();
    const state = new CycleController({ spawnPosition: new THREE.Vector3(0, 2, 0) }).getState();
    const activeState = { ...state, forwardSpeed: 28, speed: 28, boosting: false };

    const spire = createFactionVehicleVisual('weavers', 'siege_monolith', {
      surfaceMaterial: sharedSurface,
    }) as FactionVehicleVisual;
    const lens = createFactionVehicleVisual('architects', 'hover_prism', {
      surfaceMaterial: sharedSurface,
    }) as FactionVehicleVisual;
    const gunship = createFactionVehicleVisual('reclaimers', 'delta_wing', {
      surfaceMaterial: sharedSurface,
    }) as FactionVehicleVisual;
    const sanctuary = createFactionVehicleVisual('archivists', 'hover_prism', {
      surfaceMaterial: sharedSurface,
    }) as FactionVehicleVisual;

    spire.update(0.05, activeState, 0.05);
    lens.update(0.05, activeState, 0.05);
    gunship.update(0.05, activeState, 0.05);
    sanctuary.update(0.05, activeState, 0.05);

    // Spire Weaver orbiting lancets spin around Y
    expect(spire.animatedPartMeshes[0]!.rotation.y).toBeGreaterThan(0);
    // Architect Lattice Lens inner gimbal spins +Y and focusing prism tumbles -Y
    expect(lens.animatedPartMeshes[0]!.rotation.y).toBeGreaterThan(0);
    expect(lens.animatedPartMeshes[1]!.rotation.y).toBeLessThan(0);
    // Reclaimer Slag Gunship counter-rotating port/starboard VTOL turbines
    expect(gunship.animatedPartMeshes[0]!.rotation.y).toBeGreaterThan(0);
    expect(gunship.animatedPartMeshes[1]!.rotation.y).toBeLessThan(0);
    // Archivist Sanctuary Vessel counter-rotating outer/inner golden resonance halos
    expect(sanctuary.animatedPartMeshes[0]!.rotation.y).toBeGreaterThan(0);
    expect(sanctuary.animatedPartMeshes[1]!.rotation.y).toBeLessThan(0);

    spire.dispose();
    lens.dispose();
    gunship.dispose();
    sanctuary.dispose();
    sharedSurface.dispose();
  });
});
