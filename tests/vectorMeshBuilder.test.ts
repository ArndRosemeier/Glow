import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  EDGE_MASK_OFF,
  PALETTE_BASE,
  PALETTE_GLOW,
  SeededRandom,
  VectorMeshBuilder,
  auditGeometry,
  createSurfaceStyle,
  fbm2D,
  fbm3D,
  hash2D,
  hash3D,
  ridged2D,
} from '../src/geometry/index.ts';

describe('seededRandom & deterministic noise', () => {
  it('produces identical PRNG, hash, and fBM outputs for identical seeds', () => {
    const a = new SeededRandom(1337);
    const b = new SeededRandom(1337);
    const seqA = Array.from({ length: 16 }, () => a.next());
    const seqB = Array.from({ length: 16 }, () => b.next());
    expect(seqA).toEqual(seqB);

    expect(hash2D(12, -45, 7)).toBe(hash2D(12, -45, 7));
    expect(hash3D(3, 9, -2, 42)).toBe(hash3D(3, 9, -2, 42));
    expect(fbm2D(1.35, -4.2, { seed: 99 })).toBe(fbm2D(1.35, -4.2, { seed: 99 }));
    expect(fbm3D(0.5, 1.2, -2.4, { seed: 99 })).toBe(fbm3D(0.5, 1.2, -2.4, { seed: 99 }));
    const ridge = ridged2D(2.1, 3.7, { seed: 5 });
    expect(ridge).toBeGreaterThanOrEqual(0);
    expect(ridge).toBeLessThanOrEqual(1);
  });
});

describe('VectorMeshBuilder', () => {
  it('produces bit-for-bit deterministic geometry across repeated builds', () => {
    const build = (): THREE.BufferGeometry => {
      const b = new VectorMeshBuilder();
      b.addBox({ center: [0, 2, 0], size: [4, 4, 4], rotation: [0.1, 0.4, 0] });
      b.addTaperedPrism({
        baseCenter: [8, 0, -4],
        height: 18,
        bottomRadius: 3.5,
        topRadius: 1.2,
        sides: 6,
        twist: 0.3,
      });
      return b.toBufferGeometry();
    };

    const g1 = build();
    const g2 = build();
    expect(Array.from(g1.getAttribute('position').array)).toEqual(
      Array.from(g2.getAttribute('position').array),
    );
    expect(Array.from(g1.getAttribute('aEdgeDist').array)).toEqual(
      Array.from(g2.getAttribute('aEdgeDist').array),
    );
    g1.dispose();
    g2.dispose();
  });

  it('masks out interior quad diagonals in aEdgeDist while keeping perimeter edges active', () => {
    const builder = new VectorMeshBuilder();
    builder.addQuad([0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]);
    const geom = builder.toBufferGeometry();
    const edgeDist = geom.getAttribute('aEdgeDist');

    expect(edgeDist.count).toBe(6);

    // Tri 1 = (p0, p1, p2): interior diagonal is p2-p0 (EDGE_20 -> y component must be EDGE_MASK_OFF)
    for (let i = 0; i < 3; i++) {
      expect(edgeDist.getY(i)).toBe(EDGE_MASK_OFF);
    }
    // Perimeter edges p0-p1 (z) and p1-p2 (x) must remain active (0/1 barycentric)
    expect(edgeDist.getZ(0)).toBe(0);
    expect(edgeDist.getZ(1)).toBe(0);
    expect(edgeDist.getZ(2)).toBe(1);
    expect(edgeDist.getX(0)).toBe(1);
    expect(edgeDist.getX(1)).toBe(0);
    expect(edgeDist.getX(2)).toBe(0);

    // Tri 2 = (p0, p2, p3): interior diagonal is p0-p2 (EDGE_01 -> z component must be EDGE_MASK_OFF)
    for (let i = 3; i < 6; i++) {
      expect(edgeDist.getZ(i)).toBe(EDGE_MASK_OFF);
    }
    // Perimeter edges p2-p3 (x) and p3-p0 (y) must remain active
    expect(edgeDist.getX(3)).toBe(1);
    expect(edgeDist.getX(4)).toBe(0);
    expect(edgeDist.getX(5)).toBe(0);
    expect(edgeDist.getY(3)).toBe(0);
    expect(edgeDist.getY(4)).toBe(1);
    expect(edgeDist.getY(5)).toBe(0);

    const report = auditGeometry(geom);
    expect(report.ok).toBe(true);
    geom.dispose();
  });

  it('passes geometryAudit on all architectural & vehicle primitives', () => {
    const cases: Array<{ name: string; build: (b: VectorMeshBuilder) => void }> = [
      {
        name: 'box',
        build: (b) =>
          b.addBox({
            center: [0, 3, 0],
            size: [6, 6, 6],
            rotation: [0.2, 0.5, 0.1],
            faceStyles: { '+y': { glowColor: PALETTE_GLOW.gold, emissiveStrength: 2.2 } },
            skipFaces: ['-y'],
          }),
      },
      {
        name: 'taperedPrism_flat_and_spire',
        build: (b) => {
          b.addTaperedPrism({
            baseCenter: [0, 0, 0],
            height: 24,
            bottomRadius: [5, 3],
            topRadius: [2, 1.5],
            sides: 6,
            twist: 0.4,
            topOffset: [2, 0, -1],
          });
          b.addTaperedPrism({
            baseCenter: [12, 0, 0],
            height: 30,
            bottomRadius: 4,
            topRadius: 0,
            sides: 5,
          });
        },
      },
      {
        name: 'trussSpan_triangle_and_box',
        build: (b) => {
          b.addTrussSpan({
            start: [0, 10, 0],
            end: [36, 12, 0],
            width: 5,
            height: 4,
            segments: 6,
            crossSection: 'triangle',
            includeDeck: true,
          });
          b.addTrussSpan({
            start: [0, 20, -15],
            end: [24, 20, -15],
            width: 4,
            height: 4,
            segments: 4,
            crossSection: 'box',
          });
        },
      },
      {
        name: 'segmentedArch',
        build: (b) =>
          b.addSegmentedArch({
            center: [0, 0, 0],
            span: 28,
            height: 20,
            depth: 4,
            ringWidth: 2.2,
            segments: 12,
            pointed: 0.35,
            yaw: 0.25,
            innerStyle: createSurfaceStyle({
              baseColor: PALETTE_BASE.deepVoid,
              glowColor: PALETTE_GLOW.magenta,
              emissiveStrength: 2.4,
            }),
          }),
      },
      {
        name: 'mengerMonolith_depth2',
        build: (b) =>
          b.addMengerMonolith({
            center: [0, 12, 0],
            size: [9, 18, 9],
            depth: 2,
            yaw: 0.15,
            style: createSurfaceStyle({ baseColor: PALETTE_BASE.obsidian, glowColor: PALETTE_GLOW.cyan }),
            innerStyle: createSurfaceStyle({
              baseColor: PALETTE_BASE.deepVoid,
              glowColor: PALETTE_GLOW.gold,
              emissiveStrength: 2.5,
            }),
          }),
      },
      {
        name: 'polyhedra',
        build: (b) => {
          b.addPolyhedron({ center: [-10, 10, 0], radius: 4, kind: 'octahedron' });
          b.addPolyhedron({ center: [0, 10, 0], radius: 4, kind: 'icosahedron' });
          b.addPolyhedron({ center: [10, 10, 0], radius: 4, kind: 'geodesic1' });
          b.addPolyhedron({ center: [20, 10, 0], radius: 4, kind: 'diamond' });
        },
      },
      {
        name: 'ringTruss',
        build: (b) =>
          b.addRingTruss({
            center: [0, 40, -60],
            radius: 26,
            tubeWidth: 2.4,
            tubeDepth: 1.8,
            segments: 24,
            rotation: [0.5, 0.3, 0.2],
            spokes: 4,
          }),
      },
      {
        name: 'hollowWheelRing',
        build: (b) => {
          b.addHollowWheelRing({
            center: [0, 0.55, 1.4],
            outerRadius: 0.55,
            innerRadius: 0.36,
            width: 0.34,
            segments: 24,
            axis: 'x',
          });
          b.addHollowWheelRing({
            center: [0, 0.55, -1.4],
            outerRadius: 0.55,
            innerRadius: 0.36,
            width: 0.34,
            segments: 24,
            axis: 'y',
          });
        },
      },
    ];

    for (const tc of cases) {
      const builder = new VectorMeshBuilder();
      tc.build(builder);
      const geom = builder.toBufferGeometry();
      const report = auditGeometry(geom, { maxTriangles: 25_000 });
      expect(report.issues, `${tc.name} failed audit: ${report.issues.join('; ')}`).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.triangleCount).toBeGreaterThan(0);
      expect(report.nonFiniteCount).toBe(0);
      expect(report.badNormalCount).toBe(0);
      expect(report.degenerateTriangleCount).toBe(0);
      expect(report.boundingBox.radius).toBeGreaterThan(0);
      geom.dispose();
    }
  });

  it('flags geometry audit failures for budget overflow and non-finite attributes', () => {
    const builder = new VectorMeshBuilder();
    builder.addBox({ center: [0, 0, 0], size: [2, 2, 2] });
    const geom = builder.toBufferGeometry();

    const overBudget = auditGeometry(geom, { maxTriangles: 4 });
    expect(overBudget.ok).toBe(false);
    expect(overBudget.issues.some((m) => m.includes('exceeds budget'))).toBe(true);

    const pos = geom.getAttribute('position') as THREE.BufferAttribute;
    pos.setX(0, Number.NaN);
    const badReport = auditGeometry(geom);
    expect(badReport.ok).toBe(false);
    expect(badReport.nonFiniteCount).toBeGreaterThan(0);

    geom.dispose();
  });
});
