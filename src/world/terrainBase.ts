import {
  PALETTE_GLOW,
  fbm2D,
  hash2D,
  ridged2D,
  type RgbTuple,
} from '../geometry/index.ts';
import { sampleBiomeWeights } from './biomeField.ts';
import { getCorridorLateralDistance } from './highwayLayout.ts';
import { smoothstep, type BiomeId } from './sectorTypes.ts';

/** Coarse triangular facet spacing in meters (divides SECTOR_SIZE = 160m cleanly into 10x10 cells). */
export const TERRAIN_CELL_SIZE = 16;

/** Macro cell spacing (meters) between rare localized geological fault rifts. */
const RIFT_CELL_SIZE = 680;

/** Base elevation at the world origin hub (0, 0) so grounded highways meet spawn cleanly. */
export const ORIGIN_GROUND_Y = 5.78;

/**
 * Curated Origami Reach mountain peaks framing the spawn vista and distant northern skyline.
 * Every peak sits >65m clear of arterial highways and is modulated by `passMask`.
 * Tuple: [centerX, centerZ, radius, peakHeight].
 */
const CURATED_FRAMING_PEAKS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-155, -145, 95, 95],   // NW immediate spawn left massif
  [160, -155, 98, 94],    // NE immediate spawn right massif
  [-140, -470, 145, 118], // Far-N left skyline peak
  [150, -485, 150, 122],  // Far-N right skyline peak
  [-165, 155, 96, 82],    // SW framing massif
  [165, 160, 96, 86],     // SE framing massif
];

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
  const spawnDist = Math.hypot(x, z);
  const sanctuaryDist = Math.hypot(Math.abs(x) - 480, Math.abs(z) - 480);
  const nexusSafeMask = smoothstep(225, 275, spawnDist);
  const sanctuarySafeMask = smoothstep(105, 145, sanctuaryDist);
  const spawnSafeMask = Math.min(nexusSafeMask, sanctuarySafeMask);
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
 * Continuous monumental open-world 3D topography evaluated at arbitrary world (x, z) in [-24m..+128m].
 * Positive mountain peak massifs are modulated by `passMask` around arterial highways, while
 * negative valleys & calderas sweep unattenuated underneath highways for 25–45m sky-viaduct crossings.
 */
export function evalBaseTerrainHeight(x: number, z: number, seed: number): number {
  const weights = sampleBiomeWeights(x, z, seed);

  // Shared domain warp (±48m) for sweeping organic mountain ridges and curved valleys
  const warpX = fbm2D(x * 0.0014 + 5.3, z * 0.0014 - 2.7, { seed: seed + 31, octaves: 2 }) * 48.0;
  const warpZ = fbm2D(x * 0.0014 - 9.1, z * 0.0014 + 4.9, { seed: seed + 67, octaves: 2 }) * 48.0;
  const wx = x + warpX;
  const wz = z + warpZ;

  // Corridor lateral pass mask: 0 on highways (<=22m), smoothly 1 in open backcountry (>=92m).
  // ONLY positive peak lifts use passMask; valleys pass straight under arterial viaducts!
  const dCorridor = getCorridorLateralDistance(x, z, seed);
  const passMask = smoothstep(22.0, 92.0, dCorridor);

  // Broad sweeping macro-valley roll (-9m .. +9m)
  const macroRoll =
    fbm2D(wx * 0.0013 - 4.3, wz * 0.0013 + 9.1, { seed: seed + 11, octaves: 2 }) * 8.5;

  // 1. Origami Reach: sweeping passes (-18..+18m), folded mesas (+18..+38m), razor-crested peaks (+65..+122m)
  const oriValley =
    fbm2D(wx * 0.0017 + 1.9, wz * 0.0017 - 3.4, { seed: seed + 19, octaves: 2 }) * 14.0;
  const oriFold =
    fbm2D(wx * 0.0023 + 4.2, wz * 0.0023 - 2.8, { seed: seed + 53, octaves: 2 }) * 0.5 + 0.5;
  const oriMesa =
    smoothstep(0.32, 0.52, oriFold) * 10.5 + smoothstep(0.64, 0.82, oriFold) * 14.5;
  const oriMassif =
    fbm2D(wx * 0.0020 - 7.2, wz * 0.0020 + 3.8, { seed: seed + 89, octaves: 2 }) * 0.5 + 0.5;
  const oriRidge = ridged2D(wx * 0.0029, wz * 0.0029, { seed: seed + 17, octaves: 3 });
  const oriPeakLift =
    smoothstep(0.46, 0.78, oriMassif) * Math.pow(oriRidge, 1.45) * 96.0 * passMask;
  const origamiY = 1.5 + oriValley + oriMesa * (0.42 + 0.58 * passMask) + oriPeakLift;

  // 2. The Lattice: multi-tier megacity basins (-18m undercity, +6m main, +34m upper, +56..+85m stepped plateaus)
  const latMacro =
    fbm2D(wx * 0.0019 + 2.5, wz * 0.0019 - 1.5, { seed: seed + 109, octaves: 2 }) * 0.5 + 0.5;
  const latTier1 = smoothstep(0.22, 0.36, latMacro) * 24.0;
  const latTier2 = smoothstep(0.50, 0.64, latMacro) * 28.0;
  const latMassif =
    fbm2D(wx * 0.0022 - 4.1, wz * 0.0022 + 6.3, { seed: seed + 157, octaves: 2 }) * 0.5 + 0.5;
  const latRidge = ridged2D(wx * 0.0028, wz * 0.0028, { seed: seed + 193, octaves: 2 });
  const latPeakLift =
    (smoothstep(0.50, 0.76, latMassif) * 32.0 +
      smoothstep(0.64, 0.86, latMassif) * latRidge * 26.0) *
    passMask;
  const latticeY = -18.0 + latTier1 + latTier2 * (0.50 + 0.50 * passMask) + latPeakLift;

  // 3. Alabaster Archive: reflective canyon bowls (-12m), terraced amphitheaters, sunlit ridge-lines (+10..+95m)
  const alabMacro =
    fbm2D(wx * 0.0019 + 2.1, wz * 0.0019 - 5.4, { seed: seed + 223, octaves: 2 }) * 0.5 + 0.5;
  const alabBowl =
    fbm2D(wx * 0.0016 - 6.2, wz * 0.0016 + 4.1, { seed: seed + 269, octaves: 2 }) * 11.0;
  const alabRing =
    Math.sin(Math.hypot(wx * 0.0026, wz * 0.0026) + alabMacro * 3.0) * 0.5 + 0.5;
  const alabRidge = ridged2D(wx * 0.0027 + 1.5, wz * 0.0027 - 2.3, { seed: seed + 293, octaves: 3 });
  const alabPeakLift =
    (smoothstep(0.46, 0.76, alabMacro) * 44.0 +
      smoothstep(0.50, 0.80, alabRing) * Math.pow(alabRidge, 1.25) * 34.0) *
    passMask;
  const alabY =
    -2.5 +
    alabBowl +
    smoothstep(0.26, 0.44, alabMacro) * 15.0 +
    smoothstep(0.48, 0.68, alabRing) * 10.5 * (0.5 + 0.5 * passMask) +
    alabPeakLift;

  // 4. Overclock Forge: sunken volcanic calderas (-22m), slag shelves, jagged basalt crater rims (+55..+115m)
  const forgeBasin =
    fbm2D(wx * 0.0020 + 8.0, wz * 0.0020 - 3.0, { seed: seed + 449, octaves: 2 }) * 0.5 + 0.5;
  const forgeRidge = ridged2D(wx * 0.0029 - 3.0, wz * 0.0029 + 6.0, { seed: seed + 337, octaves: 3 });
  const forgeCaldera =
    -22.0 +
    smoothstep(0.24, 0.42, forgeBasin) * 20.0 +
    smoothstep(0.54, 0.72, forgeBasin) * 15.0;
  const forgePeakLift =
    smoothstep(0.42, 0.74, forgeBasin) * Math.pow(forgeRidge, 1.35) * 92.0 * passMask;
  const forgeY = forgeCaldera + forgeRidge * 9.5 * (0.4 + 0.6 * passMask) + forgePeakLift;

  let h =
    origamiY * weights.origamiReach +
    latticeY * weights.lattice +
    alabY * weights.alabasterArchive +
    forgeY * weights.overclockForge +
    macroRoll;

  // Carve dramatic -20m Gaussian hero valley centered at (0, -160) (NOT masked by passMask!)
  // so driving North from spawn launches onto a soaring 26-32m sky-viaduct within 3 seconds.
  const vDx = x / 125.0;
  const vDz = (z + 160.0) / 68.0;
  const vR2 = vDx * vDx + vDz * vDz;
  if (vR2 < 9.0) {
    const vW = Math.exp(-0.5 * vR2);
    // Pull valley floor cleanly to -18..-20m regardless of underlying biome macro tier
    h = h * (1.0 - vW * 0.85) + (-19.5) * (vW * 0.85) - 3.0 * vW;
  }

  // Add 6 curated framing Origami mountain peaks (all >65m clear of highways, modulated by passMask)
  if (passMask > 1e-4) {
    for (let i = 0; i < CURATED_FRAMING_PEAKS.length; i++) {
      const peak = CURATED_FRAMING_PEAKS[i]!;
      const d = Math.hypot(x - peak[0], z - peak[1]);
      if (d < peak[2]) {
        const falloff = Math.pow(1.0 - smoothstep(0.0, peak[2], d), 1.35);
        const crestDetail =
          0.68 +
          0.32 *
            ridged2D(x * 0.0085 + peak[0] * 0.01, z * 0.0085 + peak[1] * 0.01, {
              seed: seed + 733,
              octaves: 2,
            });
        h += peak[3] * falloff * crestDetail * passMask;
      }
    }
  }

  // Gently pin Central Neutral Nexus cathedral plaza (0, 0) flat onto ORIGIN_GROUND_Y
  const originDist = Math.hypot(x, z);
  if (originDist < 96.0) {
    const pinT = 1.0 - smoothstep(40.0, 96.0, originDist);
    h = h * (1.0 - pinT) + ORIGIN_GROUND_Y * pinT;
  }

  return Number.isFinite(h) ? Math.max(-24.0, Math.min(128.0, h)) : ORIGIN_GROUND_Y;
}

/** Curated biome-distinct ground surface palettes for near sectors and seamless far-horizon landforms. */
export function terrainPaletteForBiome(biomeId: BiomeId): BiomeTerrainPalette {
  switch (biomeId) {
    case 'origamiReach':
      return {
        base: [0.055, 0.125, 0.165],
        altBase: [0.09, 0.185, 0.235],
        glow: [0.24, 0.96, 1.0],
        rimGlow: [1.0, 0.84, 0.52],
        roughness: 0.21,
        circuitDensity: 0.42,
        emissiveStrength: 0.62,
      };
    case 'lattice':
      return {
        base: [0.055, 0.038, 0.105],
        altBase: [0.095, 0.062, 0.165],
        glow: [0.12, 0.66, 1.0],
        rimGlow: [1.0, 0.14, 0.66],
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
