import { hash2D } from '../geometry/index.ts';
import { SECTOR_SIZE, smoothstep } from './sectorTypes.ts';

/** Distance between parallel arterial highways in meters (every 2 sectors). */
export const HIGHWAY_SPACING = SECTOR_SIZE * 2; // 320 m

/** Apothem (center-to-flat-edge distance) of octagonal interchange hubs. */
export const HUB_APOTHEM = 16.2;

/** Circumradius of octagonal interchange hubs. */
export const HUB_RADIUS = HUB_APOTHEM / Math.cos(Math.PI / 8);

/** Half-width of the drivable highway deck (matches octagonal hub cardinal faces flush). */
export const HIGHWAY_HALF_WIDTH = HUB_APOTHEM * Math.tan(Math.PI / 8); // ~6.71 m

/** Total width of the drivable highway deck (~13.42 m). */
export const HIGHWAY_WIDTH = HIGHWAY_HALF_WIDTH * 2;

/** Outer beveled shoulder apron width on grounded highways. */
export const HIGHWAY_APRON_WIDTH = 1.65;

const MAX_WARP_AMP = 18.0;

/**
 * Smooth 0..1 envelope that equals 0 inside and just outside every hub interchange,
 * ramping smoothly to 1 along open highway spans.
 */
export function corridorEnvelope(coord: number): number {
  const nearest = Math.round(coord / HIGHWAY_SPACING) * HIGHWAY_SPACING;
  const distFromHub = Math.abs(coord - nearest);
  return smoothstep(HUB_APOTHEM + 6.0, HUB_APOTHEM + 68.0, distFromHub);
}

/** Fast pure-trig highway lateral centerline offset and derivative (zero terrain noise calls). */
export function evaluateHighwayLateral(
  along: number,
  gridIndex: number,
  isNS: boolean,
  seed: number,
): { offset: number; dOffset: number } {
  const env = corridorEnvelope(along);
  const salt = isNS ? 317 : 743;
  const phaseA = hash2D(gridIndex, salt, seed) * Math.PI * 2;
  const phaseB = hash2D(gridIndex, salt + 97, seed) * Math.PI * 2;

  const freqA = 0.0095;
  const freqB = 0.0195;

  const rawWarp =
    Math.sin(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72) +
    Math.sin(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28);
  const dRawWarp =
    Math.cos(along * freqA + phaseA) * (MAX_WARP_AMP * 0.72 * freqA) +
    Math.cos(along * freqB + phaseB) * (MAX_WARP_AMP * 0.28 * freqB);

  const eps = 0.5;
  const dEnv =
    env > 0 && env < 1
      ? (corridorEnvelope(along + eps) - corridorEnvelope(along - eps)) / (2 * eps)
      : 0;

  return {
    offset: gridIndex * HIGHWAY_SPACING + rawWarp * env,
    dOffset: dRawWarp * env + rawWarp * dEnv,
  };
}

/** Checks if point (dx, dz) relative to hub center lies inside the regular octagon. */
export function isInsideHubOctagon(dx: number, dz: number, apothem: number): boolean {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  if (ax > apothem || az > apothem) return false;
  return (ax + az) * Math.SQRT1_2 <= apothem;
}

/** Approximate signed distance outside the octagonal hub (negative inside). */
export function hubSignedDistance(dx: number, dz: number, apothem: number): number {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  return Math.max(ax, az, (ax + az) * Math.SQRT1_2) - apothem;
}

/**
 * Pure-trig lateral distance (meters) from world (x, z) to the nearest arterial
 * highway centerline or octagonal interchange hub edge. Zero terrain dependency,
 * allowing terrainBase.ts to carve mountain passes cleanly around highways without
 * circular imports.
 */
export function getCorridorLateralDistance(x: number, z: number, seed: number): number {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);
  const nsLat = evaluateHighwayLateral(z, kx, true, seed).offset;
  const ewLat = evaluateHighwayLateral(x, kz, false, seed).offset;
  const dNS = Math.abs(x - nsLat);
  const dEW = Math.abs(z - ewLat);
  const dHub = Math.max(
    0,
    hubSignedDistance(x - kx * HIGHWAY_SPACING, z - kz * HIGHWAY_SPACING, HUB_APOTHEM),
  );
  return Math.min(dNS, dEW, dHub);
}
