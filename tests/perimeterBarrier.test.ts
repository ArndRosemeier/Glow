import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  CANONICAL_SHADER_IDS,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
} from '../src/render/shaderRegistry.ts';
import {
  GRID_HALF_EXTENT,
  GRID_PERIMETER_BARRIER_EXTENT,
  PERIMETER_BARRIER_EXTENT,
  PERIMETER_BARRIER_MAX_Y,
  PERIMETER_BARRIER_MIN_Y,
  PERIMETER_BARRIER_SIDES,
  PERIMETER_BARRIER_SURGE_PEAK_DIST,
  PERIMETER_BARRIER_SURGE_RADIUS,
  PerimeterBarrierSystem,
  buildPerimeterHardwareGeometry,
  buildPerimeterSideCurtainGeometry,
  buildPerimeterSideLatticeGeometry,
  buildProximityCoreQuadGeometry,
  buildProximityDeflectionLatticeGeometry,
  computeBarrierDistanceVisibility,
  computeBarrierProximityFactor,
  createMoveEntityResult,
  createStepProjectileResult,
  moveEntity,
  stepProjectile,
  type ProjectileWorldHost,
  type SolidWorldMotionHost,
} from '../src/world/index.ts';

function createOpenMotionHost(): SolidWorldMotionHost & ProjectileWorldHost {
  return {
    seed: 42019,
    raycastSolidInto: () => false,
    raycastSolidDistance: () => -1,
    resolveHorizontalCollision: () => null,
    sampleCeiling: () => null,
    sampleSurface: () => ({
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      surfaceType: 'canyon',
      slope: 0,
      biomeId: 'origami_reach',
    }),
    raycast: () => null,
  };
}

describe('World Perimeter Energy Barrier (v0.038)', () => {
  it('aligns barrier constants identically to GRID_HALF_EXTENT with full vertical valley-to-sky coverage', () => {
    expect(GRID_PERIMETER_BARRIER_EXTENT).toBe(GRID_HALF_EXTENT);
    expect(PERIMETER_BARRIER_EXTENT).toBe(GRID_HALF_EXTENT);
    expect(PERIMETER_BARRIER_MIN_Y).toBeLessThanOrEqual(-20);
    expect(PERIMETER_BARRIER_MAX_Y).toBeGreaterThanOrEqual(160);
  });

  it('passes auditGeometry on VectorMeshBuilder perimeter hardware with zero NaNs or degenerate triangles', () => {
    const geom = buildPerimeterHardwareGeometry(42019);
    const report = auditGeometry(geom, { maxTriangles: 20_000, requireTronAttributes: true });
    expect(report.ok, `Hardware geometry audit issues: ${report.issues.join('; ')}`).toBe(true);
    expect(report.nonFiniteCount).toBe(0);
    expect(report.badNormalCount).toBe(0);
    expect(report.degenerateTriangleCount).toBe(0);
    expect(report.boundingBox.min[0]).toBeLessThanOrEqual(-GRID_HALF_EXTENT);
    expect(report.boundingBox.max[0]).toBeGreaterThanOrEqual(GRID_HALF_EXTENT);
    expect(report.boundingBox.min[2]).toBeLessThanOrEqual(-GRID_HALF_EXTENT);
    expect(report.boundingBox.max[2]).toBeGreaterThanOrEqual(GRID_HALF_EXTENT);
    expect(report.boundingBox.min[1]).toBeLessThanOrEqual(-20);
    expect(report.boundingBox.max[1]).toBeGreaterThanOrEqual(160);
    geom.dispose();
  });

  it('aligns all 4 side curtain & lattice planes to ±GRID_HALF_EXTENT with continuous vertical coverage', () => {
    for (const side of PERIMETER_BARRIER_SIDES) {
      const curtain = buildPerimeterSideCurtainGeometry(side);
      const lattice = buildPerimeterSideLatticeGeometry(side);

      const cAudit = auditGeometry(curtain, { maxTriangles: 4_000, requireTronAttributes: false });
      const lAudit = auditGeometry(lattice, { maxTriangles: 6_000, requireTronAttributes: false });
      expect(cAudit.ok, `${side} curtain issues: ${cAudit.issues.join('; ')}`).toBe(true);
      expect(lAudit.ok, `${side} lattice issues: ${lAudit.issues.join('; ')}`).toBe(true);
      expect(cAudit.nonFiniteCount).toBe(0);
      expect(lAudit.nonFiniteCount).toBe(0);
      expect(cAudit.degenerateTriangleCount).toBe(0);
      expect(lAudit.degenerateTriangleCount).toBe(0);

      // Vertical coverage from below canyon valley floors to well above Delta-Wing flight ceiling
      expect(cAudit.boundingBox.min[1]).toBeLessThanOrEqual(-20);
      expect(cAudit.boundingBox.max[1]).toBeGreaterThanOrEqual(160);
      expect(lAudit.boundingBox.min[1]).toBeLessThanOrEqual(-20);
      expect(lAudit.boundingBox.max[1]).toBeGreaterThanOrEqual(160);

      // Exact plane alignment on ±GRID_HALF_EXTENT and full span [-1600, +1600]
      if (side === 'north') {
        expect(cAudit.boundingBox.min[2]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[2]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.min[0]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[0]).toBeCloseTo(GRID_HALF_EXTENT, 3);
      } else if (side === 'south') {
        expect(cAudit.boundingBox.min[2]).toBeCloseTo(GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[2]).toBeCloseTo(GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.min[0]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[0]).toBeCloseTo(GRID_HALF_EXTENT, 3);
      } else if (side === 'east') {
        expect(cAudit.boundingBox.min[0]).toBeCloseTo(GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[0]).toBeCloseTo(GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.min[2]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[2]).toBeCloseTo(GRID_HALF_EXTENT, 3);
      } else {
        expect(cAudit.boundingBox.min[0]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[0]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.min[2]).toBeCloseTo(-GRID_HALF_EXTENT, 3);
        expect(cAudit.boundingBox.max[2]).toBeCloseTo(GRID_HALF_EXTENT, 3);
      }

      curtain.dispose();
      lattice.dispose();
    }

    const proxLattice = buildProximityDeflectionLatticeGeometry();
    const proxCore = buildProximityCoreQuadGeometry();
    expect(auditGeometry(proxLattice, { requireTronAttributes: false }).ok).toBe(true);
    expect(auditGeometry(proxCore, { requireTronAttributes: false }).ok).toBe(true);
    proxLattice.dispose();
    proxCore.dispose();
  });

  it('clamps moveEntity cleanly inside ±(GRID_HALF_EXTENT - radius) on all 4 perimeter sides', () => {
    const world = createOpenMotionHost();
    const out = createMoveEntityResult();
    const radius = 2.5;
    const expectedLimit = GRID_HALF_EXTENT - radius;

    const cases: ReadonlyArray<{
      label: string;
      start: [number, number, number];
      delta: [number, number, number];
      expectedNormal: [number, number];
    }> = [
      { label: 'east', start: [1590, 20, 0], delta: [40, 0, 0], expectedNormal: [-1, 0] },
      { label: 'west', start: [-1590, 20, 0], delta: [-40, 0, 0], expectedNormal: [1, 0] },
      { label: 'south', start: [0, 20, 1590], delta: [0, 0, 40], expectedNormal: [0, -1] },
      { label: 'north', start: [0, 20, -1590], delta: [0, 0, -40], expectedNormal: [0, 1] },
    ];

    for (const c of cases) {
      const pos = new THREE.Vector3(...c.start);
      const delta = new THREE.Vector3(...c.delta);
      const velocity = delta.clone();
      moveEntity(world, pos, delta, { radius, velocity, velocityBounce: 1.0 }, out);
      expect(out.blocked, `${c.label} should be blocked`).toBe(true);
      expect(out.hitWall, `${c.label} should report hitWall`).toBe(true);
      expect(Math.abs(pos.x), `${c.label} X within limit`).toBeLessThanOrEqual(
        expectedLimit + 1e-6,
      );
      expect(Math.abs(pos.z), `${c.label} Z within limit`).toBeLessThanOrEqual(
        expectedLimit + 1e-6,
      );
      expect(out.hitNormalX).toBeCloseTo(c.expectedNormal[0], 5);
      expect(out.hitNormalZ).toBeCloseTo(c.expectedNormal[1], 5);
      // Outward velocity component must be eliminated
      expect(velocity.x * c.expectedNormal[0] + velocity.z * c.expectedNormal[1]).toBeGreaterThanOrEqual(
        -1e-6,
      );
    }
  });

  it('stops stepProjectile flush on all 4 ±GRID_HALF_EXTENT barrier planes', () => {
    const world = createOpenMotionHost();
    const out = createStepProjectileResult();

    const shots: ReadonlyArray<{
      label: string;
      from: [number, number, number];
      to: [number, number, number];
      expectedHit: [number, number];
      expectedNormal: [number, number];
      checkDestructibles: boolean;
    }> = [
      {
        label: 'east bolt',
        from: [1580, 25, 100],
        to: [1640, 25, 100],
        expectedHit: [GRID_HALF_EXTENT, 100],
        expectedNormal: [-1, 0],
        checkDestructibles: true,
      },
      {
        label: 'west bolt',
        from: [-1580, 25, -200],
        to: [-1630, 25, -200],
        expectedHit: [-GRID_HALF_EXTENT, -200],
        expectedNormal: [1, 0],
        checkDestructibles: false,
      },
      {
        label: 'south shell',
        from: [40, 42, 1575],
        to: [40, 42, 1625],
        expectedHit: [40, GRID_HALF_EXTENT],
        expectedNormal: [0, -1],
        checkDestructibles: true,
      },
      {
        label: 'north shell',
        from: [-320, 60, -1585],
        to: [-320, 60, -1620],
        expectedHit: [-320, -GRID_HALF_EXTENT],
        expectedNormal: [0, 1],
        checkDestructibles: false,
      },
    ];

    for (const s of shots) {
      const prev = new THREE.Vector3(...s.from);
      const next = new THREE.Vector3(...s.to);
      stepProjectile(world, prev, next, { checkDestructibles: s.checkDestructibles }, out);
      expect(out.hitWorld, `${s.label} must impact perimeter barrier`).toBe(true);
      expect(out.hitPoint.x).toBeCloseTo(s.expectedHit[0], 4);
      expect(out.hitPoint.z).toBeCloseTo(s.expectedHit[1], 4);
      expect(out.hitNormal.x).toBeCloseTo(s.expectedNormal[0], 5);
      expect(out.hitNormal.z).toBeCloseTo(s.expectedNormal[1], 5);
      if (s.checkDestructibles) {
        expect(out.worldHit).not.toBeNull();
        expect(out.worldHit!.surfaceClass).toBe('indestructible');
      }
    }
  });

  it('ramps proximity surge smoothly 0 -> 1 inside 140m and strictly reuses canonical shaders', () => {
    expect(computeBarrierProximityFactor(PERIMETER_BARRIER_SURGE_RADIUS + 20)).toBe(0);
    expect(computeBarrierProximityFactor(PERIMETER_BARRIER_SURGE_RADIUS)).toBe(0);
    expect(computeBarrierProximityFactor(PERIMETER_BARRIER_SURGE_PEAK_DIST)).toBe(1);
    expect(computeBarrierProximityFactor(0)).toBe(1);

    // Strictly monotonic ramp as player approaches 140m -> 6m
    let prev = 0;
    for (let d = 130; d >= 10; d -= 15) {
      const p = computeBarrierProximityFactor(d);
      expect(p).toBeGreaterThan(prev);
      expect(p).toBeLessThanOrEqual(1);
      prev = p;
    }

    // Distance visibility: clean 0 at Nexus/Sanctuaries (>= 1040m), clearly visible at 500m+
    expect(computeBarrierDistanceVisibility(1500)).toBe(0);
    expect(computeBarrierDistanceVisibility(1120)).toBe(0);
    expect(computeBarrierDistanceVisibility(500)).toBeGreaterThan(0.6);
    expect(computeBarrierDistanceVisibility(200)).toBe(1);

    const tracked: THREE.ShaderMaterial[] = [];
    const surfaceMat = createVectorSurfaceMaterial();
    const barrier = new PerimeterBarrierSystem({
      surfaceMaterial: surfaceMat,
      seed: 42019,
      onMaterialCreated: (m) => tracked.push(m),
    });

    // Strict canonical shader compliance: every created material is tronRibbonEffect, registry untouched at 4
    expect(defaultShaderRegistry.count).toBe(CANONICAL_SHADER_IDS.length);
    expect(tracked.length).toBeGreaterThanOrEqual(10);
    for (const mat of tracked) {
      expect(mat.name).toBe('tronRibbonEffect');
    }

    // Center of map: 0 visible energy sides, 0 proximity
    const pos = new THREE.Vector3(0, 12, 0);
    barrier.update(pos, 1.0);
    expect(barrier.getState().visibleSides).toBe(0);
    expect(barrier.getState().proximity).toBe(0);

    // Near North border (~55m away): North wall visible, strong proximity surge
    pos.set(-420, 18, -1545);
    barrier.update(pos, 2.5);
    const northState = barrier.getState();
    expect(northState.nearestSide).toBe('north');
    expect(northState.nearestDistance).toBeCloseTo(55, 3);
    expect(northState.proximity).toBeGreaterThan(0.5);
    expect(northState.visibleSides).toBeGreaterThanOrEqual(1);
    expect(northState.totalTriangles).toBeGreaterThan(1000);
    expect(northState.totalTriangles).toBeLessThan(20_000);

    // Near NE corner: both North and East visible simultaneously
    pos.set(1520, 45, -1530);
    barrier.update(pos, 4.0);
    expect(barrier.getState().visibleSides).toBe(2);

    // Seed rebuild succeeds cleanly without throwing
    barrier.setSeed(99991);
    expect(barrier.getState().totalTriangles).toBeGreaterThan(1000);

    barrier.dispose();
    surfaceMat.dispose();
  });
});
