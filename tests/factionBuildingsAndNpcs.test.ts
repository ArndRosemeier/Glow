import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ALL_BLUEPRINT_IDS,
  buildBuilderDroneGeometry,
  buildCombatArchetypeGeometry,
  buildEnforcerGeometry,
  buildFactionStructureGeometry,
  buildHarvesterGeometry,
  buildRelayGateGeometry,
  getFactionBlueprintSpec,
} from '../src/actors/index.ts';
import { ALL_FACTION_IDS, FACTION_DEFINITIONS, type FactionId } from '../src/factions/index.ts';
import { auditGeometry, type RgbTuple } from '../src/geometry/index.ts';
import { getFactionArchitecturePalette } from '../src/world/architecture/factionArchitectures.ts';
import { buildBlueprintVaultGeometry } from '../src/world/index.ts';

interface GeometrySignature {
  readonly factionId: FactionId;
  readonly triangleCount: number;
  readonly vertexCount: number;
  readonly size: readonly [number, number, number];
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly angledRatio: number;
}

function measureAngledRatio(geom: THREE.BufferGeometry): number {
  const norm = geom.getAttribute('normal');
  const total = Math.floor(norm.count / 3);
  if (total === 0) return 0;
  let angled = 0;
  for (let t = 0; t < total; t++) {
    const i = t * 3;
    const maxAxis = Math.max(
      Math.abs(norm.getX(i)),
      Math.abs(norm.getY(i)),
      Math.abs(norm.getZ(i)),
    );
    if (maxAxis < 0.995) angled++;
  }
  return angled / total;
}

function geometryHasGlowColor(geom: THREE.BufferGeometry, target: RgbTuple, tol = 0.03): boolean {
  const attr = geom.getAttribute('aGlowColor');
  if (!attr) return false;
  for (let i = 0; i < attr.count; i++) {
    if (
      Math.abs(attr.getX(i) - target[0]) <= tol &&
      Math.abs(attr.getY(i) - target[1]) <= tol &&
      Math.abs(attr.getZ(i) - target[2]) <= tol
    ) {
      return true;
    }
  }
  return false;
}

function auditAndMeasure(
  geom: THREE.BufferGeometry,
  factionId: FactionId,
  label: string,
  maxTriangles = 15000,
): GeometrySignature {
  const report = auditGeometry(geom, {
    maxTriangles,
    maxDegenerateTriangles: 0,
    requireTronAttributes: true,
  });
  expect(report.ok, `${label}: ${report.issues.join('; ')}`).toBe(true);
  expect(report.degenerateTriangleCount, `${label} degenerate tris`).toBe(0);
  expect(report.nonFiniteCount, `${label} non-finite verts`).toBe(0);
  expect(report.badNormalCount, `${label} bad normals`).toBe(0);

  return {
    factionId,
    triangleCount: report.triangleCount,
    vertexCount: report.vertexCount,
    size: report.boundingBox.size,
    min: report.boundingBox.min,
    max: report.boundingBox.max,
    angledRatio: measureAngledRatio(geom),
  };
}

function expectPairwiseDistinctSignatures(sigs: readonly GeometrySignature[], label: string): void {
  for (let i = 0; i < sigs.length; i++) {
    for (let j = i + 1; j < sigs.length; j++) {
      const a = sigs[i]!;
      const b = sigs[j]!;
      const triDiff = Math.abs(a.triangleCount - b.triangleCount);
      const sizeDiff =
        Math.abs(a.size[0] - b.size[0]) +
        Math.abs(a.size[1] - b.size[1]) +
        Math.abs(a.size[2] - b.size[2]);
      const angleDiff = Math.abs(a.angledRatio - b.angledRatio);
      expect(
        triDiff >= 4 || sizeDiff > 0.6 || angleDiff > 0.15,
        `${label}: ${a.factionId} vs ${b.factionId} must have distinct geometric signatures (triDiff=${triDiff}, sizeDiff=${sizeDiff.toFixed(2)}, angleDiff=${angleDiff.toFixed(2)})`,
      ).toBe(true);
    }
  }
}

describe('v0.033 Part 1B — Unique Faction Building Styles & 24 NPC Fleet Silhouettes', () => {
  it('builds 4 unmistakable faction Relay Gates with -6.5m retaining skirts, ~18-21m height, and faction palettes', () => {
    const sigs: GeometrySignature[] = [];

    for (const fid of ALL_FACTION_IDS) {
      const geom = buildRelayGateGeometry(fid);
      const sig = auditAndMeasure(geom, fid, `relay_gate:${fid}`, 15000);
      expect(sig.triangleCount).toBeGreaterThan(60);
      expect(sig.min[1], `relay_gate:${fid} retaining skirt`).toBeLessThanOrEqual(-5.0);
      expect(sig.max[1], `relay_gate:${fid} min height`).toBeGreaterThanOrEqual(18.0);
      expect(sig.max[1], `relay_gate:${fid} max height`).toBeLessThanOrEqual(22.5);

      const expectedGlow = getFactionArchitecturePalette(fid).glow.glowColor;
      expect(
        geometryHasGlowColor(geom, expectedGlow),
        `relay_gate:${fid} must use true faction glow color`,
      ).toBe(true);

      sigs.push(sig);
      geom.dispose();
    }

    expectPairwiseDistinctSignatures(sigs, 'relay_gate');

    const weavers = sigs.find((s) => s.factionId === 'weavers')!;
    const architects = sigs.find((s) => s.factionId === 'architects')!;
    expect(weavers.angledRatio, 'Weavers origami gate should be predominantly angled facets').toBeGreaterThan(0.75);
    expect(architects.angledRatio, 'Architects brutalist gate should be predominantly orthogonal').toBeLessThan(0.2);
  });

  it('builds 4 unmistakable faction Blueprint Vaults with -2.2m pedestals, ~5.4m footprint, and faction palettes', () => {
    const sigs: GeometrySignature[] = [];

    for (const fid of ALL_FACTION_IDS) {
      const geom = buildBlueprintVaultGeometry(fid, 'siege_monolith');
      const sig = auditAndMeasure(geom, fid, `blueprint_vault:${fid}`, 6000);
      expect(sig.triangleCount).toBeGreaterThan(60);
      expect(sig.min[1], `blueprint_vault:${fid} retaining pedestal`).toBeLessThanOrEqual(-2.1);
      expect(sig.max[1], `blueprint_vault:${fid} vault height`).toBeGreaterThanOrEqual(6.8);
      expect(sig.size[0], `blueprint_vault:${fid} footprint width`).toBeGreaterThanOrEqual(5.0);

      const expectedGlow = getFactionArchitecturePalette(fid).glow.glowColor;
      expect(
        geometryHasGlowColor(geom, expectedGlow),
        `blueprint_vault:${fid} must carry owning faction glow palette`,
      ).toBe(true);

      sigs.push(sig);
      geom.dispose();
    }

    expectPairwiseDistinctSignatures(sigs, 'blueprint_vault');
  });

  it('fixes Builder Blueprint specs & meshes to use each owning faction true v0.032+ palette (no stale cyan/violet swap)', () => {
    for (const blueprintId of ALL_BLUEPRINT_IDS) {
      const spec = getFactionBlueprintSpec(blueprintId);
      const ownerDef = FACTION_DEFINITIONS[spec.factionId];
      expect(spec.glowColor, `${blueprintId} spec glowColor`).toEqual(ownerDef.glowColor);
      expect(spec.baseColor, `${blueprintId} spec baseColor`).toEqual(ownerDef.baseColor);

      const geom = buildFactionStructureGeometry(blueprintId);
      const sig = auditAndMeasure(geom, spec.factionId, `blueprint:${blueprintId}`, 15000);
      expect(sig.triangleCount).toBeGreaterThan(60);
      const expectedGlow = getFactionArchitecturePalette(spec.factionId).glow.glowColor;
      expect(
        geometryHasGlowColor(geom, expectedGlow),
        `blueprint:${blueprintId} (${spec.factionId}) mesh must emit owning faction glow palette`,
      ).toBe(true);
      geom.dispose();
    }
  });

  it('builds all 24 NPC fleet meshes (4 factions x 6 roles) cleanly with distinct silhouettes per faction', () => {
    const roleBuilders: ReadonlyArray<{
      readonly role: string;
      readonly build: (fid: FactionId) => THREE.BufferGeometry;
    }> = [
      { role: 'harvester', build: (fid) => buildHarvesterGeometry(fid) },
      { role: 'builder', build: (fid) => buildBuilderDroneGeometry(fid) },
      { role: 'enforcer', build: (fid) => buildEnforcerGeometry(fid) },
      { role: 'interceptor', build: (fid) => buildCombatArchetypeGeometry('interceptor', fid) },
      { role: 'aegis_bastion', build: (fid) => buildCombatArchetypeGeometry('aegis_bastion', fid) },
      { role: 'null_reaper', build: (fid) => buildCombatArchetypeGeometry('null_reaper', fid) },
    ];

    let totalVerifiedMeshes = 0;

    for (const { role, build } of roleBuilders) {
      const sigs: GeometrySignature[] = [];

      for (const fid of ALL_FACTION_IDS) {
        const geom = build(fid);
        const sig = auditAndMeasure(geom, fid, `npc:${role}:${fid}`, 3000);
        expect(sig.triangleCount, `npc:${role}:${fid} min detail`).toBeGreaterThan(24);
        expect(sig.triangleCount, `npc:${role}:${fid} FPS budget`).toBeLessThanOrEqual(2000);

        const expectedGlow = getFactionArchitecturePalette(fid).glow.glowColor;
        expect(
          geometryHasGlowColor(geom, expectedGlow),
          `npc:${role}:${fid} must emit owning faction palette glow`,
        ).toBe(true);

        // Preserve role readability contracts along +Z forward
        if (role === 'aegis_bastion') {
          expect(sig.max[2], `aegis_bastion:${fid} frontal shield reach`).toBeGreaterThanOrEqual(3.8);
        }
        if (role === 'null_reaper') {
          expect(sig.max[2], `null_reaper:${fid} forward lance reach`).toBeGreaterThanOrEqual(4.2);
        }

        sigs.push(sig);
        totalVerifiedMeshes++;
        geom.dispose();
      }

      expectPairwiseDistinctSignatures(sigs, `npc:${role}`);
    }

    expect(totalVerifiedMeshes).toBe(24);
  });
});
