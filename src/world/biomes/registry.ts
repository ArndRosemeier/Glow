import type { BiomeGenerator, BiomeId } from '../sectorTypes.ts';
import { origamiReachBiome } from './origamiReach.ts';
import { latticeBiome } from './lattice.ts';
import { alabasterArchiveBiome } from './alabasterArchive.ts';
import { overclockForgeBiome } from './overclockForge.ts';

const biomeRegistry = new Map<BiomeId, BiomeGenerator>();

/** Registers or replaces a procedural biome generator by its BiomeId. */
export function registerBiomeGenerator(generator: BiomeGenerator): void {
  biomeRegistry.set(generator.id, generator);
}

/** Retrieves the registered BiomeGenerator for a given BiomeId. */
export function getBiomeGenerator(id: BiomeId): BiomeGenerator {
  const gen = biomeRegistry.get(id);
  if (!gen) {
    throw new Error(`BiomeGenerator "${id}" is not registered.`);
  }
  return gen;
}

/** Returns all currently registered BiomeGenerators in deterministic order. */
export function getAllBiomeGenerators(): BiomeGenerator[] {
  return Array.from(biomeRegistry.values());
}

// Register the 4 core biomes on module initialization.
registerBiomeGenerator(origamiReachBiome);
registerBiomeGenerator(latticeBiome);
registerBiomeGenerator(alabasterArchiveBiome);
registerBiomeGenerator(overclockForgeBiome);
