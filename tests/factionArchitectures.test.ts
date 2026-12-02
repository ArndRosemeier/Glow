import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ALL_FACTION_IDS, type FactionId } from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  BORDER_CHECKPOINT_CLEAR_HEIGHT,
  BORDER_CHECKPOINT_CLEAR_SPAN,
  BORDER_PYLON_TARGET_HEIGHT,
  FACTION_LANDMARK_VARIANTS,
  NEUTRAL_NEXUS_RING_RADIUS,
  buildBorderCheckpointGeometry,
  buildBorderPylonGeometry,
  buildFactionLandmarkGeometry,
  buildNeutralNexusHubGeometry,
  getFactionArchitecturePalette,
  getFactionLandmarkArchetypeId,
} from '../src/world/architecture/factionArchitectures.ts';

const REQUIRED_TRON_ATTRS: ReadonlyArray<{ name: string; itemSize: number }> = [
  { name: 'position', itemSize: 3 },
  { name: 'normal', itemSize: 3 },
  { name: 'aEdgeDist', itemSize: 3 },
  { name: 'aMatParams', itemSize: 4 },
  { name: 'aBaseColor', itemSize: 3 },
  { name: 'aGlowColor', itemSize: 3 },
];

function expectValidGroundedTronGeometry(geom: THREE.BufferGeometry, label: string): ReturnType<typeof auditGeometry> {
  const report = auditGeometry(geom, {
    maxTriangles: 50_000,
    maxDegenerateTriangles: 0,
    requireTronAttributes: true,
  });

  expect(report.ok, `${label} audit issues: ${report.issues.join('; ')}`).toBe(true);
  expect(report.triangleCount, `${label} must emit > 0 triangles`).toBeGreaterThan(0);
  expect(report.nonFiniteCount, `${label} must contain zero NaNs/Infs`).toBe(0);
  expect(report.badNormalCount, `${label} must have valid unit normals`).toBe(0);
  expect(report.degenerateTriangleCount, `${label} must have zero degenerate triangles`).toBe(0);

  const posCount = geom.getAttribute('position')?.count ?? 0;
  for (const req of REQUIRED_TRON_ATTRS) {
    const attr = geom.getAttribute(req.name);
    expect(attr, `${label} missing ${req.name}`).toBeDefined();
    expect(attr.itemSize, `${label} ${req.name} itemSize`).toBe(req.itemSize);
    expect(attr.count, `${label} ${req.name} count`).toBe(posCount);
  }

  expect(report.boundingBox.min[1], `${label} minY must be grounded >= -0.05`).toBeGreaterThanOrEqual(-0.05);
  expect(report.boundingBox.min[1], `${label} minY must sit cleanly near y = 0`).toBeLessThanOrEqual(0.05);
  return report;
}

function countNonCardinalNormalTriangles(geom: THREE.BufferGeometry): { total: number; angled: number } {
  const norm = geom.getAttribute('normal');
  const total = Math.floor(norm.count / 3);
  let angled = 0;
  for (let t = 0; t < total; t++) {
    const i = t * 3;
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    const maxAxis = Math.max(ax, ay, az);
    // Cardinal axis-aligned box face normals have maxAxis ~= 1.0
    if (maxAxis < 0.995) {
      angled++;
    }
  }
  return { total, angled };
}

describe('factionArchitectures — 4 distinct faction grammars & landmarks', () => {
  it('registers 12 unique named archetype IDs (3 variants per faction)', () => {
    const allIds = new Set<string>();
    for (const factionId of ALL_FACTION_IDS) {
      const list = FACTION_LANDMARK_VARIANTS[factionId];
      expect(list).toHaveLength(3);
      for (let v = 0; v < 3; v++) {
        const id = getFactionLandmarkArchetypeId(factionId, v);
        expect(id).toBe(list[v]);
        allIds.add(id);
      }
      // Wraps safely for negative and >= 3 variant inputs
      expect(getFactionLandmarkArchetypeId(factionId, 3)).toBe(list[0]);
      expect(getFactionLandmarkArchetypeId(factionId, -1)).toBe(list[2]);
      expect(getFactionArchitecturePalette(factionId)).toBeDefined();
    }
    expect(allIds.size).toBe(12);
  });

  it('builds all 12 faction landmark variants cleanly with valid tronVectorSurface attributes and y = 0 grounding', () => {
    for (const factionId of ALL_FACTION_IDS) {
      for (let variant = 0; variant < 3; variant++) {
        const archetype = getFactionLandmarkArchetypeId(factionId, variant);
        const geom = buildFactionLandmarkGeometry(factionId, variant, 1, 1337);
        const report = expectValidGroundedTronGeometry(geom, `${factionId}:${archetype}`);
        expect(report.boundingBox.size[1]).toBeGreaterThan(18);
        geom.dispose();
      }
    }
  });

  it('produces bit-for-bit deterministic geometry for identical inputs and scales proportionally', () => {
    const g1 = buildFactionLandmarkGeometry('weavers', 0, 1, 4242);
    const g2 = buildFactionLandmarkGeometry('weavers', 0, 1, 4242);
    expect(Array.from(g1.getAttribute('position').array)).toEqual(
      Array.from(g2.getAttribute('position').array),
    );
    expect(Array.from(g1.getAttribute('aEdgeDist').array)).toEqual(
      Array.from(g2.getAttribute('aEdgeDist').array),
    );

    const gScaled = buildFactionLandmarkGeometry('weavers', 0, 1.5, 4242);
    const r1 = auditGeometry(g1);
    const rScaled = auditGeometry(gScaled);
    expect(rScaled.ok).toBe(true);
    expect(rScaled.boundingBox.min[1]).toBeGreaterThanOrEqual(-0.05);
    expect(rScaled.boundingBox.size[1]).toBeCloseTo(r1.boundingBox.size[1] * 1.5, 3);

    g1.dispose();
    g2.dispose();
    gScaled.dispose();
  });

  it('produces provably distinct bounding-box, aspect-ratio, and geometric signatures across all 4 factions', () => {
    interface Signature {
      factionId: FactionId;
      width: number;
      height: number;
      depth: number;
      aspectHW: number;
      angledRatio: number;
    }

    const sigs = new Map<FactionId, Signature>();
    for (const factionId of ALL_FACTION_IDS) {
      const geom = buildFactionLandmarkGeometry(factionId, 0, 1, 1337);
      const report = auditGeometry(geom);
      const [sx, sy, sz] = report.boundingBox.size;
      const maxFoot = Math.max(sx, sz);
      const normalStats = countNonCardinalNormalTriangles(geom);
      sigs.set(factionId, {
        factionId,
        width: sx,
        height: sy,
        depth: sz,
        aspectHW: sy / maxFoot,
        angledRatio: normalStats.angled / Math.max(1, normalStats.total),
      });
      geom.dispose();
    }

    const weavers = sigs.get('weavers')!;
    const architects = sigs.get('architects')!;
    const reclaimers = sigs.get('reclaimers')!;
    const archivists = sigs.get('archivists')!;

    // Reclaimers: widest, low-slung heavy bunker + smokestacks (width > height or squat aspect)
    expect(reclaimers.width).toBeGreaterThan(28);
    expect(reclaimers.aspectHW).toBeLessThan(1.15);

    // Archivists: tallest, ultra-slender obelisk + astrolabe halos
    expect(archivists.height).toBeGreaterThan(48);
    expect(archivists.aspectHW).toBeGreaterThan(2.5);

    // Architects: strictly symmetric orthogonal brutalist hollow megacube
    expect(Math.abs(architects.width - architects.depth)).toBeLessThan(0.1);
    expect(architects.angledRatio).toBeLessThan(0.15);

    // Weavers: folded razor-edge origami (predominantly angled non-orthogonal facets, zero boxes)
    expect(weavers.angledRatio).toBeGreaterThan(0.75);

    // Every pair of factions must have a meaningfully distinct (aspectHW, height, width) vector
    const entries = Array.from(sigs.values());
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i]!;
        const b = entries[j]!;
        const aspectDiff = Math.abs(a.aspectHW - b.aspectHW);
        const heightDiff = Math.abs(a.height - b.height);
        const widthDiff = Math.abs(a.width - b.width);
        expect(
          aspectDiff > 0.15 || heightDiff > 6 || widthDiff > 4,
          `${a.factionId} vs ${b.factionId} silhouettes must be measurably distinct`,
        ).toBe(true);
      }
    }
  });
});

describe('factionArchitectures — Border Checkpoints, Pylons & Neutral Nexus Hub', () => {
  it('builds all 4 faction Border Checkpoints with >= 26m span and >= 18m unobstructed road clearance', () => {
    const halfClearSpan = BORDER_CHECKPOINT_CLEAR_SPAN * 0.5;
    const signatures: Array<{ factionId: FactionId; height: number; width: number; tris: number }> = [];

    for (const factionId of ALL_FACTION_IDS) {
      const geom = buildBorderCheckpointGeometry(factionId);
      const report = expectValidGroundedTronGeometry(geom, `checkpoint:${factionId}`);
      const pos = geom.getAttribute('position');

      let overheadAboveRoadCount = 0;
      let obstructedClearanceCount = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        if (Math.abs(x) < halfClearSpan && y < BORDER_CHECKPOINT_CLEAR_HEIGHT) {
          obstructedClearanceCount++;
        }
        if (Math.abs(x) < 4.0 && y >= BORDER_CHECKPOINT_CLEAR_HEIGHT) {
          overheadAboveRoadCount++;
        }
      }

      expect(
        obstructedClearanceCount,
        `checkpoint:${factionId} must keep 26m x 18m drive-through corridor completely clear`,
      ).toBe(0);
      expect(
        overheadAboveRoadCount,
        `checkpoint:${factionId} must span overhead across the road center (x ~= 0, y >= 18m)`,
      ).toBeGreaterThan(0);
      expect(report.boundingBox.size[0]).toBeGreaterThan(44);

      signatures.push({
        factionId,
        height: report.boundingBox.size[1],
        width: report.boundingBox.size[0],
        tris: report.triangleCount,
      });
      geom.dispose();
    }

    // Checkpoints across the 4 factions are distinct geometries (not cloned boxes)
    const uniqueTriCounts = new Set(signatures.map((s) => s.tris));
    expect(uniqueTriCounts.size).toBe(4);
  });

  it('builds all 4 Perimeter Beacon Pylons cleanly at ~24m height with distinct faction silhouettes', () => {
    const heights: number[] = [];
    const triCounts = new Set<number>();

    for (const factionId of ALL_FACTION_IDS) {
      const geom = buildBorderPylonGeometry(factionId);
      const report = expectValidGroundedTronGeometry(geom, `pylon:${factionId}`);
      const h = report.boundingBox.size[1];
      expect(h).toBeGreaterThanOrEqual(BORDER_PYLON_TARGET_HEIGHT - 1.5);
      expect(h).toBeLessThanOrEqual(BORDER_PYLON_TARGET_HEIGHT + 2.0);
      heights.push(h);
      triCounts.add(report.triangleCount);
      geom.dispose();
    }

    expect(heights).toHaveLength(4);
    expect(triCounts.size).toBe(4);
  });

  it('builds the Central Neutral Nexus Sanctuary (~48m ring, 4 open cardinal avenues, floating spire)', () => {
    const geom = buildNeutralNexusHubGeometry();
    const report = expectValidGroundedTronGeometry(geom, 'neutral_nexus_hub');

    // ~48m radius cathedral ring -> ~96m+ diameter
    expect(report.boundingBox.size[0]).toBeGreaterThanOrEqual(NEUTRAL_NEXUS_RING_RADIUS * 2 - 1);
    expect(report.boundingBox.size[2]).toBeGreaterThanOrEqual(NEUTRAL_NEXUS_RING_RADIUS * 2 - 1);
    // Floating neutral Peacekeeper Spire rises high above the plaza
    expect(report.boundingBox.max[1]).toBeGreaterThan(60);

    // Verify open drive-through plaza center AND all 4 cardinal N/S/E/W avenues (24m+ wide, 18m+ high)
    const pos = geom.getAttribute('position');
    let blockedCenterCount = 0;
    let blockedCardinalCount = 0;
    let floatingSpireCount = 0;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const rXZ = Math.hypot(x, z);

      if (rXZ < 30 && y < 18.0) {
        blockedCenterCount++;
      }
      if (y < 18.0 && (Math.abs(x) < 12.0 || Math.abs(z) < 12.0)) {
        blockedCardinalCount++;
      }
      if (rXZ < 6.0 && y >= 20.0) {
        floatingSpireCount++;
      }
    }

    expect(blockedCenterCount, 'Neutral Nexus central floor must stay completely open for vehicles').toBe(0);
    expect(blockedCardinalCount, 'All 4 cardinal N/S/E/W avenues must stay unobstructed').toBe(0);
    expect(floatingSpireCount, 'Elevated floating neutral Peacekeeper Spire must hover above center').toBeGreaterThan(0);

    geom.dispose();
  });
});
