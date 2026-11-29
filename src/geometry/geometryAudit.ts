import * as THREE from 'three';

export interface GeometryAuditOptions {
  /** Maximum allowed triangle count before flagging a budget violation. */
  maxTriangles?: number;
  /** Minimum area for a triangle to be considered non-degenerate. */
  minTriangleArea?: number;
  /** Maximum allowed degenerate triangles before failing the audit. */
  maxDegenerateTriangles?: number;
  /** Whether to require the Tron custom vertex attributes. */
  requireTronAttributes?: boolean;
  /** Tolerance for unit normal length checks. */
  normalLengthTolerance?: number;
}

export interface BoundingBoxSummary {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
  center: [number, number, number];
  radius: number;
}

export interface GeometryAuditReport {
  ok: boolean;
  vertexCount: number;
  triangleCount: number;
  nonFiniteCount: number;
  badNormalCount: number;
  degenerateTriangleCount: number;
  boundingBox: BoundingBoxSummary;
  issues: string[];
}

const REQUIRED_TRON_ATTRIBUTES: ReadonlyArray<{ name: string; itemSize: number }> = [
  { name: 'aEdgeDist', itemSize: 3 },
  { name: 'aMatParams', itemSize: 4 },
  { name: 'aBaseColor', itemSize: 3 },
  { name: 'aGlowColor', itemSize: 3 },
];

/**
 * Inspects a BufferGeometry for finite values, valid unit normals,
 * non-degenerate triangles, bounding box integrity, and triangle budget.
 */
export function auditGeometry(
  geometry: THREE.BufferGeometry,
  options: GeometryAuditOptions = {},
): GeometryAuditReport {
  const maxTriangles = options.maxTriangles ?? 250_000;
  const minTriangleArea = options.minTriangleArea ?? 1e-7;
  const maxDegenerateTriangles = options.maxDegenerateTriangles ?? 0;
  const requireTronAttributes = options.requireTronAttributes ?? true;
  const normalTolerance = options.normalLengthTolerance ?? 1e-2;

  const issues: string[] = [];
  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');

  if (!posAttr || posAttr.itemSize !== 3) {
    issues.push('Missing or invalid vec3 "position" attribute.');
  }
  if (!normAttr || normAttr.itemSize !== 3) {
    issues.push('Missing or invalid vec3 "normal" attribute.');
  }

  if (requireTronAttributes) {
    for (const req of REQUIRED_TRON_ATTRIBUTES) {
      const attr = geometry.getAttribute(req.name);
      if (!attr || attr.itemSize !== req.itemSize) {
        issues.push(`Missing or invalid "${req.name}" attribute (expected itemSize ${req.itemSize}).`);
      } else if (posAttr && attr.count !== posAttr.count) {
        issues.push(`Attribute "${req.name}" count (${attr.count}) mismatches position count (${posAttr.count}).`);
      }
    }
  }

  if (!posAttr || !normAttr) {
    return {
      ok: false,
      vertexCount: posAttr?.count ?? 0,
      triangleCount: 0,
      nonFiniteCount: 0,
      badNormalCount: 0,
      degenerateTriangleCount: 0,
      boundingBox: {
        min: [0, 0, 0],
        max: [0, 0, 0],
        size: [0, 0, 0],
        center: [0, 0, 0],
        radius: 0,
      },
      issues,
    };
  }

  const vertexCount = posAttr.count;
  const index = geometry.getIndex();
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(vertexCount / 3);

  if (triCount === 0) {
    issues.push('Geometry contains zero triangles.');
  }
  if (triCount > maxTriangles) {
    issues.push(`Triangle count ${triCount} exceeds budget ${maxTriangles}.`);
  }

  let nonFiniteCount = 0;
  let badNormalCount = 0;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      nonFiniteCount++;
    } else {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }

    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
      nonFiniteCount++;
      badNormalCount++;
    } else {
      const len = Math.hypot(nx, ny, nz);
      if (Math.abs(len - 1) > normalTolerance) {
        badNormalCount++;
      }
    }
  }

  if (requireTronAttributes) {
    for (const req of REQUIRED_TRON_ATTRIBUTES) {
      const attr = geometry.getAttribute(req.name);
      if (!attr) continue;
      const arr = attr.array;
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i]!)) {
          nonFiniteCount++;
        }
      }
    }
  }

  let degenerateTriangleCount = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    const ax = posAttr.getX(i0);
    const ay = posAttr.getY(i0);
    const az = posAttr.getZ(i0);
    const e1x = posAttr.getX(i1) - ax;
    const e1y = posAttr.getY(i1) - ay;
    const e1z = posAttr.getZ(i1) - az;
    const e2x = posAttr.getX(i2) - ax;
    const e2y = posAttr.getY(i2) - ay;
    const e2z = posAttr.getZ(i2) - az;

    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const area = 0.5 * Math.hypot(cx, cy, cz);

    if (!Number.isFinite(area) || area < minTriangleArea) {
      degenerateTriangleCount++;
    }
  }

  if (nonFiniteCount > 0) {
    issues.push(`Found ${nonFiniteCount} non-finite attribute component(s).`);
  }
  if (badNormalCount > 0) {
    issues.push(`Found ${badNormalCount} non-unit or invalid normal(s).`);
  }
  if (degenerateTriangleCount > maxDegenerateTriangles) {
    issues.push(
      `Found ${degenerateTriangleCount} degenerate triangle(s) (area < ${minTriangleArea}).`,
    );
  }

  const hasValidBounds = Number.isFinite(minX) && Number.isFinite(maxX);
  const sizeX = hasValidBounds ? maxX - minX : 0;
  const sizeY = hasValidBounds ? maxY - minY : 0;
  const sizeZ = hasValidBounds ? maxZ - minZ : 0;
  const centerX = hasValidBounds ? (minX + maxX) * 0.5 : 0;
  const centerY = hasValidBounds ? (minY + maxY) * 0.5 : 0;
  const centerZ = hasValidBounds ? (minZ + maxZ) * 0.5 : 0;
  const radius = hasValidBounds ? Math.hypot(sizeX, sizeY, sizeZ) * 0.5 : 0;

  return {
    ok: issues.length === 0,
    vertexCount,
    triangleCount: triCount,
    nonFiniteCount,
    badNormalCount,
    degenerateTriangleCount,
    boundingBox: {
      min: hasValidBounds ? [minX, minY, minZ] : [0, 0, 0],
      max: hasValidBounds ? [maxX, maxY, maxZ] : [0, 0, 0],
      size: [sizeX, sizeY, sizeZ],
      center: [centerX, centerY, centerZ],
      radius,
    },
    issues,
  };
}
