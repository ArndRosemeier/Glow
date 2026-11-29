/**
 * Deterministic PRNG, coordinate hashes, value noise, and fBM utilities.
 * All procedural geometry and biome generation must route through these helpers
 * so identical seeds produce bit-for-bit identical worlds.
 */

const UINT32_SCALE = 1 / 4294967296;

/** Fast deterministic 32-bit PRNG (Mulberry32). Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) * UINT32_SCALE;
  };
}

/** Deterministic integer avalanche mixer returning an unsigned 32-bit integer. */
export function mixHash32(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** Deterministic hash of 2D integer lattice coordinates in [0, 1). */
export function hash2D(ix: number, iz: number, seed = 0): number {
  const h =
    Math.imul(ix | 0, 374761393) ^
    Math.imul(iz | 0, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  return mixHash32(h) * UINT32_SCALE;
}

/** Deterministic hash of 3D integer lattice coordinates in [0, 1). */
export function hash3D(ix: number, iy: number, iz: number, seed = 0): number {
  const h =
    Math.imul(ix | 0, 374761393) ^
    Math.imul(iy | 0, 668265263) ^
    Math.imul(iz | 0, 2147483647) ^
    Math.imul(seed | 0, 1442695041);
  return mixHash32(h) * UINT32_SCALE;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 2D value noise returning values in [-1, 1]. */
export function noise2D(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const n00 = hash2D(ix, iy, seed);
  const n10 = hash2D(ix + 1, iy, seed);
  const n01 = hash2D(ix, iy + 1, seed);
  const n11 = hash2D(ix + 1, iy + 1, seed);

  const nx0 = lerp(n00, n10, fx);
  const nx1 = lerp(n01, n11, fx);
  return lerp(nx0, nx1, fy) * 2 - 1;
}

/** Smooth 3D value noise returning values in [-1, 1]. */
export function noise3D(x: number, y: number, z: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const n000 = hash3D(ix, iy, iz, seed);
  const n100 = hash3D(ix + 1, iy, iz, seed);
  const n010 = hash3D(ix, iy + 1, iz, seed);
  const n110 = hash3D(ix + 1, iy + 1, iz, seed);
  const n001 = hash3D(ix, iy, iz + 1, seed);
  const n101 = hash3D(ix + 1, iy, iz + 1, seed);
  const n011 = hash3D(ix, iy + 1, iz + 1, seed);
  const n111 = hash3D(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);
  return lerp(nxy0, nxy1, fz) * 2 - 1;
}

export interface FbmOptions {
  octaves?: number;
  lacunarity?: number;
  persistence?: number;
  seed?: number;
}

function accumulateOctaves(
  options: FbmOptions,
  defaultLacunarity: number,
  seedStride: number,
  sample: (freq: number, octaveSeed: number) => number,
): number {
  const octaves = options.octaves ?? 4;
  const lacunarity = options.lacunarity ?? defaultLacunarity;
  const persistence = options.persistence ?? 0.5;
  const seed = options.seed ?? 0;

  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    sum += sample(freq, seed + i * seedStride) * amp;
    norm += amp;
    amp *= persistence;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Multi-octave 2D fractional Brownian motion in approximately [-1, 1]. */
export function fbm2D(x: number, y: number, options: FbmOptions = {}): number {
  return accumulateOctaves(options, 2.0, 1013, (freq, octaveSeed) =>
    noise2D(x * freq, y * freq, octaveSeed),
  );
}

/** Multi-octave 3D fractional Brownian motion in approximately [-1, 1]. */
export function fbm3D(x: number, y: number, z: number, options: FbmOptions = {}): number {
  return accumulateOctaves(options, 2.0, 1013, (freq, octaveSeed) =>
    noise3D(x * freq, y * freq, z * freq, octaveSeed),
  );
}

/** Ridged 2D multifractal noise in [0, 1] suited for faceted cliffs and origami ridges. */
export function ridged2D(x: number, y: number, options: FbmOptions = {}): number {
  return accumulateOctaves(options, 2.05, 1619, (freq, octaveSeed) => {
    const ridge = 1 - Math.abs(noise2D(x * freq, y * freq, octaveSeed));
    return ridge * ridge;
  });
}

/** Object-oriented wrapper over mulberry32 for convenient deterministic streams. */
export class SeededRandom {
  private readonly rng: () => number;
  private readonly baseSeed: number;

  constructor(seed: number) {
    this.baseSeed = seed >>> 0;
    this.rng = mulberry32(this.baseSeed);
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.rng();
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.rng();
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /** Returns true with probability p in [0, 1]. */
  chance(probability: number): boolean {
    return this.rng() < probability;
  }

  /** Deterministically selects one element from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRandom.pick requires a non-empty array.');
    }
    const index = Math.min(items.length - 1, Math.floor(this.rng() * items.length));
    return items[index]!;
  }

  /** Creates an independent deterministic sub-stream derived from this seed and a salt. */
  fork(salt: number): SeededRandom {
    return new SeededRandom(mixHash32(this.baseSeed ^ Math.imul(salt | 0, 0x9e3779b1)));
  }
}
