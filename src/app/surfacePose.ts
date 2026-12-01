import * as THREE from 'three';
import type { SurfaceSample } from '../player/index.ts';
import {
  HIGHWAY_SPACING,
  evaluateEWHighway,
  evaluateNSHighway,
  type SectorManager,
} from '../world/index.ts';

/**
 * Resolves a safe drivable surface near `(x, z)`, snapping onto the nearest highway deck
 * or drivable plate if the requested coordinates lie over the abyss.
 */
export function resolveSafeSurfacePose(
  sectorManager: SectorManager,
  x: number,
  z: number,
  seed: number,
  referenceY?: number,
): { pos: THREE.Vector3; surface: SurfaceSample } {
  const direct = sectorManager.sampleSurface(x, z, referenceY);
  if (direct.surfaceType !== 'abyss') {
    return { pos: new THREE.Vector3(x, direct.height, z), surface: direct };
  }

  // Try snapping onto the nearest elevated arterial spline centerline
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const ns = evaluateNSHighway(z, kx, seed);
  const ew = evaluateEWHighway(x, kz, seed);
  const dNS = Math.abs(x - ns.offset);
  const dEW = Math.abs(z - ew.offset);

  const candidates: Array<[number, number]> =
    dNS <= dEW
      ? [
          [ns.offset, z],
          [x, ew.offset],
        ]
      : [
          [x, ew.offset],
          [ns.offset, z],
        ];

  for (const [cx, cz] of candidates) {
    if (Math.hypot(cx - x, cz - z) <= 40) {
      const sample = sectorManager.sampleSurface(cx, cz);
      if (sample.surfaceType !== 'abyss') {
        return { pos: new THREE.Vector3(cx, sample.height, cz), surface: sample };
      }
    }
  }

  // Fallback: spiral search for nearest drivable plate or highway deck
  for (let radius = 4; radius <= 48; radius += 4) {
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const sx = x + Math.cos(angle) * radius;
      const sz = z + Math.sin(angle) * radius;
      const sample = sectorManager.sampleSurface(sx, sz);
      if (sample.surfaceType !== 'abyss') {
        return { pos: new THREE.Vector3(sx, sample.height, sz), surface: sample };
      }
    }
  }

  return { pos: new THREE.Vector3(x, Math.max(direct.height, 6), z), surface: direct };
}
