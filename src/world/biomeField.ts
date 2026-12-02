import * as THREE from 'three';
import { biomeToOwnerFaction, type FactionId } from '../factions/factionSystem.ts';
import type { BiomeAtmosphereParams } from '../render/index.ts';
import { getBiomeGenerator } from './biomes/registry.ts';
import {
  FRONTIER_HALF_WIDTH,
  NEXUS_RADIUS,
  classifyGridZone,
  getFactionHomeSanctuary,
  type GridZoneKind,
} from './gridGeography.ts';
import { ALL_BIOME_IDS, smoothstep, type BiomeId, type BiomeWeights } from './sectorTypes.ts';

const DEFAULT_WORLD_SEED = 4201;

/** Returns the checkerboard Home Sanctuary anchor `(x, z)` for a given biome. */
export function getCuratedBiomeAnchor(biomeId: BiomeId): { readonly x: number; readonly z: number } {
  const factionId = biomeToOwnerFaction(biomeId);
  const sanctuary = getFactionHomeSanctuary(factionId);
  return { x: sanctuary.x, z: sanctuary.z };
}

/**
 * Samples normalized smooth biome weights at world coordinates `(x, z)` on the bounded
 * checkerboard Grid:
 * - NW (`x < 0, z < 0`) → `origamiReach` (Weavers)
 * - NE (`x >= 0, z < 0`) → `lattice` (Architects)
 * - SW (`x < 0, z >= 0`) → `overclockForge` (Reclaimers)
 * - SE (`x >= 0, z >= 0`) → `alabasterArchive` (Archivists)
 * Smoothly blends across the `±95m` Neutral Frontier cross-corridors so lighting, sky,
 * and terrain transition seamlessly without hard seams.
 */
export function sampleBiomeWeights(
  x: number,
  z: number,
  _seed: number = DEFAULT_WORLD_SEED,
): BiomeWeights {
  const wxPos = smoothstep(-FRONTIER_HALF_WIDTH, FRONTIER_HALF_WIDTH, x);
  const wzPos = smoothstep(-FRONTIER_HALF_WIDTH, FRONTIER_HALF_WIDTH, z);
  const wxNeg = 1 - wxPos;
  const wzNeg = 1 - wzPos;

  return {
    origamiReach: wxNeg * wzNeg,
    lattice: wxPos * wzNeg,
    overclockForge: wxNeg * wzPos,
    alabasterArchive: wxPos * wzPos,
  };
}

/** Alias for `sampleBiomeWeights` matching external geography specs. */
export const sampleBiomeBlend = sampleBiomeWeights;

export interface BiomeSampleResult {
  readonly biomeId: BiomeId;
  readonly factionId: FactionId | null;
  readonly zoneKind: GridZoneKind;
  readonly weights: BiomeWeights;
}

function quadrantFallbackBiome(x: number, z: number): BiomeId {
  if (x === 0 && z === 0) return 'origamiReach';
  if (x < 0) {
    return z < 0 ? 'origamiReach' : 'overclockForge';
  }
  return z < 0 ? 'lattice' : 'alabasterArchive';
}

/**
 * Samples dominant valid `BiomeId` (always safe for biome palette lookups), checkerboard zone
 * faction ownership (`null` inside Neutral Nexus, Neutral Frontier, and Outer Rim), and
 * normalized smooth weights at world `(x, z)`.
 */
export function sampleBiomeAt(
  x: number,
  z: number,
  seed: number = DEFAULT_WORLD_SEED,
): BiomeSampleResult {
  const weights = sampleBiomeWeights(x, z, seed);
  const zone = classifyGridZone(x, z);
  const biomeId: BiomeId =
    zone.kind === 'faction' && zone.biomeId !== 'neutral_nexus' && zone.biomeId !== 'neutral_frontier'
      ? zone.biomeId
      : quadrantFallbackBiome(x, z);

  return {
    biomeId,
    factionId: zone.factionId,
    zoneKind: zone.kind,
    weights,
  };
}

/** Returns the single dominant valid BiomeId at world coordinates `(x, z)`. */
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

function lerpColorInPlace(
  target: THREE.Color,
  hex: number,
  alpha: number,
): void {
  if (alpha <= 1e-4) return;
  scratchColor.setHex(hex);
  target.lerp(scratchColor, alpha);
}

/**
 * Smoothly blends all lighting, sky dome, fog, abyss, aurora, and bloom atmosphere
 * parameters across checkerboard quadrant boundaries and into the crisp white-silver
 * Neutral Nexus / Neutral Frontier with zero shader recompilation.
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

  // Smoothly blend crisp slate-silver sanctuary atmosphere inside Neutral Nexus & Frontier
  const nexusDist = Math.hypot(x, z);
  const nexusMask = 1 - smoothstep(NEXUS_RADIUS * 0.55, NEXUS_RADIUS + 45, nexusDist);
  const frontierAxisDist = Math.min(Math.abs(x), Math.abs(z));
  const frontierMask = (1 - smoothstep(FRONTIER_HALF_WIDTH * 0.5, FRONTIER_HALF_WIDTH + 32, frontierAxisDist)) * 0.42;
  const neutralMask = Math.max(nexusMask * 0.72, frontierMask);

  if (neutralMask > 1e-4) {
    lerpColorInPlace(keyColor, 0xf2f7ff, neutralMask);
    lerpColorInPlace(skyColor, 0xc8d8eb, neutralMask);
    lerpColorInPlace(zenithColor, 0x0b1220, neutralMask);
    lerpColorInPlace(midSkyColor, 0x1a273b, neutralMask);
    lerpColorInPlace(horizonColor, 0x5c728c, neutralMask);
    lerpColorInPlace(fogColor, 0x223042, neutralMask);
    lerpColorInPlace(auroraColor, 0xd8ecff, neutralMask);
    keyIntensity = keyIntensity * (1 - neutralMask) + 1.32 * neutralMask;
    hemiIntensity = hemiIntensity * (1 - neutralMask) + 0.78 * neutralMask;
    fogDensity = fogDensity * (1 - neutralMask) + 0.00115 * neutralMask;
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
