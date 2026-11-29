import {
  PALETTE_GLOW,
  fbm2D,
  hash2D,
  ridged2D,
  type RgbTuple,
} from '../geometry/index.ts';
import { sampleBiomeWeights } from './biomeField.ts';
import { smoothstep, type BiomeId } from './sectorTypes.ts';

/** Coarse triangular facet spacing in meters (divides SECTOR_SIZE = 160m cleanly into 10x10 cells). */
export const TERRAIN_CELL_SIZE = 16;

/** Macro cell spacing (meters) between rare localized geological fault rifts. */
const RIFT_CELL_SIZE = 680;

/** Base elevation at the world origin hub (0, 0) so grounded highways meet spawn cleanly. */
export const ORIGIN_GROUND_Y = 5.78;

export interface BiomeTerrainPalette {
  base: RgbTuple;
  altBase: RgbTuple;
  glow: RgbTuple;
  rimGlow: RgbTuple;
  roughness: number;
  circuitDensity: number;
  emissiveStrength: number;
}

/**
 * Evaluates a rare, localized fault-rift signed distance field at world (x, z).
 * Values < 0 denote deep dramatic circuit-canyon rifts (~2.0%–3.0% of the world),
 * while >= 97% of the world is continuous, sculpted, drivable faceted vector earth.
 * Guarantees a >= 220m solid-land sanctuary around spawn (0, 24).
 */
export function evaluateChasmSignedDistance(x: number, z: number, seed: number): number {
  const spawnDist = Math.hypot(x, z - 24);
  const spawnSafeMask = smoothstep(225, 275, spawnDist);
  if (spawnSafeMask <= 1e-4) {
    return 40.0;
  }

  const warpX = fbm2D(x * 0.0042 + 3.1, z * 0.0042 + 8.7, { seed: seed + 409, octaves: 2 }) * 38.0;
  const warpZ = fbm2D(x * 0.0042 - 17.4, z * 0.0042 + 2.3, { seed: seed + 613, octaves: 2 }) * 38.0;
  const wx = x + warpX;
  const wz = z + warpZ;

  const cx = Math.floor(wx / RIFT_CELL_SIZE);
  const cz = Math.floor(wz / RIFT_CELL_SIZE);

  let minSd = 200.0;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const ix = cx + ox;
      const iz = cz + oz;
      if (hash2D(ix * 13 + 5, iz * 17 - 3, seed + 881) > 0.85) continue;

      const px = (ix + 0.18 + hash2D(ix, iz, seed + 131) * 0.64) * RIFT_CELL_SIZE;
      const pz = (iz + 0.18 + hash2D(ix, iz, seed + 257) * 0.64) * RIFT_CELL_SIZE;
      const angle = hash2D(ix, iz, seed + 521) * Math.PI;
      const halfLen = 135.0 + hash2D(ix, iz, seed + 701) * 85.0;
      const halfW = 20.0 + hash2D(ix, iz, seed + 919) * 10.0;

      const dx = wx - px;
      const dz = wz - pz;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const along = dx * ca + dz * sa;
      const across = -dx * sa + dz * ca;
      const clampedAlong = Math.max(-halfLen, Math.min(halfLen, along));

      // Taper canyon width cleanly into sculpted end-caps at rift tips
      const tipFrac = Math.abs(clampedAlong) / Math.max(1.0, halfLen);
      const tipT = 1.0 - Math.pow(tipFrac, 2.5);
      const effW = halfW * (0.4 + 0.6 * tipT);
      const d = Math.hypot(along - clampedAlong, across) - effW;
      if (d < minSd) {
        minSd = d;
      }
    }
  }

  return minSd * spawnSafeMask + (1.0 - spawnSafeMask) * 40.0;
}

/** Cell-aligned chasm classification shared 1:1 by terrain geometry, abyss floor, and surface queries. */
export function isCellChasm(gx: number, gz: number, seed: number): boolean {
  const cx = (gx + 0.5) * TERRAIN_CELL_SIZE;
  const cz = (gz + 0.5) * TERRAIN_CELL_SIZE;
  return evaluateChasmSignedDistance(cx, cz, seed) < 0;
}

/** Returns true if world position (x, z) lies inside a rare localized fault-rift cell. */
export function isChasmAt(x: number, z: number, seed: number): boolean {
  const gx = Math.floor(x / TERRAIN_CELL_SIZE);
  const gz = Math.floor(z / TERRAIN_CELL_SIZE);
  return isCellChasm(gx, gz, seed);
}

/**
 * Continuous open-world base topography evaluated at arbitrary world (x, z).
 * Produces deep, unmistakable macro 3D landforms per biome:
 * - Origami Reach: folded ridges & mesas (-4m .. +28m)
 * - The Lattice: multi-tier urban basins & upper decks (-6m .. +22m)
 * - Alabaster Archive: sweeping stepped amphitheaters (0m .. +24m)
 * - Overclock Forge: basalt plateaus & calderas (-8m .. +26m)
 * Keeps cell slopes smoothly drivable (<= 28 deg) and pins the spawn hub (0, 0..44) flat.
 */
export function evalBaseTerrainHeight(x: number, z: number, seed: number): number {
  const weights = sampleBiomeWeights(x, z, seed);

  // Broad sweeping macro-valley undulation so horizons show unmistakable 3D terrain silhouettes
  const macroRoll =
    fbm2D(x * 0.0018 - 4.3, z * 0.0018 + 9.1, { seed: seed + 11, octaves: 2 }) * 3.2;

  // Origami Reach: sculpted indigo-slate folded ridges & high drivable mesas (-4m .. +28m)
  const origamiRidge = ridged2D(x * 0.0034, z * 0.0034, { seed: seed + 17, octaves: 3 });
  const origamiFold =
    fbm2D(x * 0.0026 + 4.2, z * 0.0026 - 2.8, { seed: seed + 53, octaves: 2 }) * 0.5 + 0.5;
  const origamiMesa =
    smoothstep(0.30, 0.46, origamiFold) * 7.6 + smoothstep(0.62, 0.78, origamiFold) * 8.6;
  const origamiY = -3.6 + origamiRidge * 14.5 + origamiMesa;

  // The Lattice: multi-tier stepped urban basins & upper architectural decks (-6m .. +22m)
  const latticeMacro = fbm2D(x * 0.0030, z * 0.0030, { seed: seed + 109, octaves: 2 }) * 0.5 + 0.5;
  const latticeTerrace =
    smoothstep(0.24, 0.36, latticeMacro) * 7.4 +
    smoothstep(0.50, 0.62, latticeMacro) * 8.2 +
    smoothstep(0.74, 0.86, latticeMacro) * 8.4;
  const latticeY = -5.6 + latticeTerrace;

  // Alabaster Archive: expansive sunlit ceramic plateaus & sweeping stepped amphitheaters (0m .. +24m)
  const alabMacro =
    fbm2D(x * 0.0026 + 2.1, z * 0.0026 - 5.4, { seed: seed + 223, octaves: 2 }) * 0.5 + 0.5;
  const alabRing =
    Math.sin(Math.hypot(x * 0.0036, z * 0.0036) + alabMacro * 3.0) * 0.5 + 0.5;
  const alabTerrace =
    smoothstep(0.28, 0.42, alabMacro) * 6.8 +
    smoothstep(0.58, 0.72, alabMacro) * 7.8 +
    smoothstep(0.45, 0.63, alabRing) * 5.0;
  const alabY = 1.4 + alabTerrace;

  // Overclock Forge: stepped volcanic basalt plateaus & sunken calderas (-8m .. +26m)
  const forgeRidge = ridged2D(x * 0.0036 - 3.0, z * 0.0036 + 6.0, { seed: seed + 337, octaves: 3 });
  const forgeBasin =
    fbm2D(x * 0.0028 + 8.0, z * 0.0028 - 3.0, { seed: seed + 449, octaves: 2 }) * 0.5 + 0.5;
  const forgeY =
    -7.6 +
    forgeRidge * 15.2 +
    smoothstep(0.38, 0.52, forgeBasin) * 8.4 +
    smoothstep(0.68, 0.82, forgeBasin) * 7.6;

  let h =
    origamiY * weights.origamiReach +
    latticeY * weights.lattice +
    alabY * weights.alabasterArchive +
    forgeY * weights.overclockForge +
    macroRoll;

  // Gently seat spawn hub corridor (0, 0..44) flat onto ORIGIN_GROUND_Y so spawn interchange rests flush
  const clampedSpawnZ = Math.max(0, Math.min(44, z));
  const originDist = Math.hypot(x, z - clampedSpawnZ);
  if (originDist < 62.0) {
    const pinT = 1.0 - smoothstep(18.0, 62.0, originDist);
    h = h * (1.0 - pinT) + ORIGIN_GROUND_Y * pinT;
  }

  return Number.isFinite(h) ? Math.max(-8.0, Math.min(28.0, h)) : ORIGIN_GROUND_Y;
}

/** Curated biome-distinct ground surface palettes for near sectors and seamless far-horizon landforms. */
export function terrainPaletteForBiome(biomeId: BiomeId): BiomeTerrainPalette {
  switch (biomeId) {
    case 'origamiReach':
      return {
        base: [0.09, 0.11, 0.19],
        altBase: [0.13, 0.14, 0.25],
        glow: PALETTE_GLOW.violet,
        rimGlow: PALETTE_GLOW.magenta,
        roughness: 0.22,
        circuitDensity: 0.44,
        emissiveStrength: 0.62,
      };
    case 'lattice':
      return {
        base: [0.06, 0.09, 0.15],
        altBase: [0.1, 0.15, 0.22],
        glow: PALETTE_GLOW.cyan,
        rimGlow: PALETTE_GLOW.iceWhite,
        roughness: 0.16,
        circuitDensity: 0.52,
        emissiveStrength: 0.64,
      };
    case 'alabasterArchive':
      return {
        base: [0.58, 0.62, 0.7],
        altBase: [0.7, 0.73, 0.8],
        glow: PALETTE_GLOW.gold,
        rimGlow: PALETTE_GLOW.violet,
        roughness: 0.24,
        circuitDensity: 0.34,
        emissiveStrength: 0.56,
      };
    case 'overclockForge':
      return {
        base: [0.11, 0.08, 0.09],
        altBase: [0.16, 0.1, 0.09],
        glow: PALETTE_GLOW.amber,
        rimGlow: PALETTE_GLOW.hotOrange,
        roughness: 0.25,
        circuitDensity: 0.48,
        emissiveStrength: 0.68,
      };
  }
}
