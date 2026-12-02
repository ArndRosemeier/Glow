import * as THREE from 'three';
import { biomeToOwnerFaction, type FactionId } from '../factions/factionSystem.ts';
import { fbm2D, hash2D } from '../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../render/index.ts';
import { getBiomeGenerator } from './biomes/registry.ts';
import { ALL_BIOME_IDS, smoothstep, type BiomeId, type BiomeWeights } from './sectorTypes.ts';

const DEFAULT_WORLD_SEED = 4201;

interface CuratedBiomeAnchor {
  id: BiomeId;
  x: number;
  z: number;
  sigma: number;
}

/**
 * Curated near-origin macro layout so Spawn (0, 0) is unmistakably Origami & Fractal Reach,
 * while The Lattice rises 1-2 sectors north/northeast, Alabaster Archive gleams ~2 sectors
 * east/southeast, and Overclock Forge smolders ~2 sectors west/southwest.
 */
const CURATED_ANCHORS: readonly CuratedBiomeAnchor[] = [
  { id: 'origamiReach', x: 0, z: 35, sigma: 112 },
  { id: 'lattice', x: 50, z: -235, sigma: 140 },
  { id: 'alabasterArchive', x: 295, z: 75, sigma: 140 },
  { id: 'overclockForge', x: -295, z: 75, sigma: 140 },
];

/** Returns the curated near-origin macro anchor `(x, z)` for a given biome. */
export function getCuratedBiomeAnchor(biomeId: BiomeId): { readonly x: number; readonly z: number } {
  const found = CURATED_ANCHORS.find((a) => a.id === biomeId);
  return found ? { x: found.x, z: found.z } : { x: 0, z: 35 };
}

const MACRO_CELL_SIZE = 440;
const MACRO_SIGMA_SQ_2 = 2 * 175 * 175;
const CURATED_FADE_START = 430;
const CURATED_FADE_END = 640;

function emptyWeights(): BiomeWeights {
  return {
    origamiReach: 0,
    lattice: 0,
    alabasterArchive: 0,
    overclockForge: 0,
  };
}

function normalizeWeights(w: BiomeWeights): BiomeWeights {
  let sum = 0;
  for (const id of ALL_BIOME_IDS) {
    sum += w[id];
  }
  if (sum <= 1e-8) {
    return { origamiReach: 1, lattice: 0, alabasterArchive: 0, overclockForge: 0 };
  }
  const inv = 1 / sum;
  return {
    origamiReach: w.origamiReach * inv,
    lattice: w.lattice * inv,
    alabasterArchive: w.alabasterArchive * inv,
    overclockForge: w.overclockForge * inv,
  };
}

function sampleCuratedWeights(x: number, z: number): BiomeWeights {
  const raw = emptyWeights();
  for (const anchor of CURATED_ANCHORS) {
    const dx = x - anchor.x;
    const dz = z - anchor.z;
    const g = Math.exp(-(dx * dx + dz * dz) / (2 * anchor.sigma * anchor.sigma));
    raw[anchor.id] += Math.pow(g, 1.85);
  }
  return normalizeWeights(raw);
}

function sampleInfiniteMacroWeights(x: number, z: number, seed: number): BiomeWeights {
  // Subtle organic domain warp so biome borders weave naturally
  const warpX = fbm2D(x * 0.0018, z * 0.0018, { octaves: 2, seed: seed + 17 }) * 72;
  const warpZ = fbm2D(x * 0.0018 + 31.7, z * 0.0018 - 19.3, { octaves: 2, seed: seed + 53 }) * 72;
  const wx = x + warpX;
  const wz = z + warpZ;

  const cx = Math.floor(wx / MACRO_CELL_SIZE);
  const cz = Math.floor(wz / MACRO_CELL_SIZE);

  const raw = emptyWeights();
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const ix = cx + ox;
      const iz = cz + oz;
      const jx = (hash2D(ix, iz, seed + 101) * 0.72 + 0.14) * MACRO_CELL_SIZE;
      const jz = (hash2D(ix, iz, seed + 211) * 0.72 + 0.14) * MACRO_CELL_SIZE;
      const px = ix * MACRO_CELL_SIZE + jx;
      const pz = iz * MACRO_CELL_SIZE + jz;

      const dx = wx - px;
      const dz = wz - pz;
      const influence = Math.exp(-(dx * dx + dz * dz) / MACRO_SIGMA_SQ_2);

      const biomeIndex = Math.min(
        ALL_BIOME_IDS.length - 1,
        Math.floor(hash2D(ix, iz, seed + 409) * ALL_BIOME_IDS.length),
      );
      const id = ALL_BIOME_IDS[biomeIndex]!;
      raw[id] += Math.pow(influence, 2.0);
    }
  }
  return normalizeWeights(raw);
}

/**
 * Samples normalized smooth biome weights at world coordinates (x, z).
 * Curated near origin (<= 500m) and smoothly tiled into infinite procedural macro-cells beyond.
 */
export function sampleBiomeWeights(
  x: number,
  z: number,
  seed: number = DEFAULT_WORLD_SEED,
): BiomeWeights {
  const r = Math.hypot(x, z);
  const farBlend = smoothstep(CURATED_FADE_START, CURATED_FADE_END, r);

  if (farBlend <= 0) {
    return sampleCuratedWeights(x, z);
  }
  if (farBlend >= 1) {
    return sampleInfiniteMacroWeights(x, z, seed);
  }

  const near = sampleCuratedWeights(x, z);
  const far = sampleInfiniteMacroWeights(x, z, seed);
  const mixed = emptyWeights();
  for (const id of ALL_BIOME_IDS) {
    mixed[id] = near[id] * (1 - farBlend) + far[id] * farBlend;
  }
  return normalizeWeights(mixed);
}

export interface BiomeSampleResult {
  readonly biomeId: BiomeId;
  readonly factionId: FactionId;
  readonly weights: BiomeWeights;
}

/** Samples dominant biome, owning faction ID, and normalized biome weights at world `(x, z)`. */
export function sampleBiomeAt(
  x: number,
  z: number,
  seed: number = DEFAULT_WORLD_SEED,
): BiomeSampleResult {
  const weights = sampleBiomeWeights(x, z, seed);
  let biomeId: BiomeId = 'origamiReach';
  let bestW = -1;
  for (const id of ALL_BIOME_IDS) {
    if (weights[id] > bestW) {
      bestW = weights[id];
      biomeId = id;
    }
  }
  return {
    biomeId,
    factionId: biomeToOwnerFaction(biomeId),
    weights,
  };
}

/** Returns the single dominant BiomeId at world coordinates (x, z). */
export function getDominantBiome(
  x: number,
  z: number,
  seed: number = DEFAULT_WORLD_SEED,
): BiomeId {
  return sampleBiomeAt(x, z, seed).biomeId;
}

const scratchColor = new THREE.Color();

function accumulateColor(
  target: THREE.Color,
  source: THREE.ColorRepresentation,
  weight: number,
): void {
  scratchColor.set(source);
  target.r += scratchColor.r * weight;
  target.g += scratchColor.g * weight;
  target.b += scratchColor.b * weight;
}

/**
 * Smoothly blends all lighting, sky dome, fog, abyss, aurora, and bloom atmosphere
 * parameters across biome boundaries with zero shader recompilation.
 */
export function blendBiomeAtmosphere(
  x: number,
  z: number,
  seed: number = DEFAULT_WORLD_SEED,
): BiomeAtmosphereParams {
  const weights = sampleBiomeWeights(x, z, seed);

  const keyDir = new THREE.Vector3(0, 0, 0);
  const keyColor = new THREE.Color(0, 0, 0);
  const skyColor = new THREE.Color(0, 0, 0);
  const zenithColor = new THREE.Color(0, 0, 0);
  const midSkyColor = new THREE.Color(0, 0, 0);
  const horizonColor = new THREE.Color(0, 0, 0);
  const fogColor = new THREE.Color(0, 0, 0);
  const abyssColor = new THREE.Color(0, 0, 0);
  const abyssPrimaryColor = new THREE.Color(0, 0, 0);
  const abyssSecondaryColor = new THREE.Color(0, 0, 0);
  const auroraColor = new THREE.Color(0, 0, 0);

  let keyIntensity = 0;
  let hemiIntensity = 0;
  let fogDensity = 0;
  let fogHeightFalloff = 0;
  let abyssY = 0;
  let abyssGlowIntensity = 0;
  let auroraIntensity = 0;
  let bloomStrength = 0;
  let bloomThreshold = 0;
  let bloomRadius = 0;

  for (const id of ALL_BIOME_IDS) {
    const w = weights[id];
    if (w <= 1e-6) continue;
    const atmo = getBiomeGenerator(id).atmosphere;

    if (atmo.keyDir instanceof THREE.Vector3) {
      keyDir.addScaledVector(atmo.keyDir, w);
    } else {
      keyDir.x += atmo.keyDir[0] * w;
      keyDir.y += atmo.keyDir[1] * w;
      keyDir.z += atmo.keyDir[2] * w;
    }

    accumulateColor(keyColor, atmo.keyColor, w);
    accumulateColor(skyColor, atmo.skyColor, w);
    accumulateColor(zenithColor, atmo.zenithColor, w);
    accumulateColor(midSkyColor, atmo.midSkyColor, w);
    accumulateColor(horizonColor, atmo.horizonColor, w);
    accumulateColor(fogColor, atmo.fogColor, w);
    accumulateColor(abyssColor, atmo.abyssColor, w);
    accumulateColor(abyssPrimaryColor, atmo.abyssPrimaryColor, w);
    accumulateColor(abyssSecondaryColor, atmo.abyssSecondaryColor, w);
    accumulateColor(auroraColor, atmo.auroraColor, w);

    keyIntensity += atmo.keyIntensity * w;
    hemiIntensity += atmo.hemiIntensity * w;
    fogDensity += atmo.fogDensity * w;
    fogHeightFalloff += atmo.fogHeightFalloff * w;
    abyssY += atmo.abyssY * w;
    abyssGlowIntensity += atmo.abyssGlowIntensity * w;
    auroraIntensity += atmo.auroraIntensity * w;
    bloomStrength += atmo.bloomStrength * w;
    bloomThreshold += atmo.bloomThreshold * w;
    bloomRadius += atmo.bloomRadius * w;
  }

  if (keyDir.lengthSq() > 1e-8) {
    keyDir.normalize();
  } else {
    keyDir.set(0.45, 0.78, 0.42).normalize();
  }

  return {
    keyDir,
    keyColor,
    keyIntensity,
    skyColor,
    hemiIntensity,
    zenithColor,
    midSkyColor,
    horizonColor,
    fogColor,
    fogDensity,
    fogHeightFalloff,
    abyssColor,
    abyssPrimaryColor,
    abyssSecondaryColor,
    abyssY,
    abyssGlowIntensity,
    auroraColor,
    auroraIntensity,
    bloomStrength,
    bloomThreshold,
    bloomRadius,
  };
}
