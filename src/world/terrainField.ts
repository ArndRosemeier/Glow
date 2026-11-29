import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  PALETTE_GLOW,
  createSurfaceStyle,
  fbm2D,
  hash2D,
  ridged2D,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
  type VectorMeshBuilder,
} from '../geometry/index.ts';
import { getDominantBiome, sampleBiomeWeights } from './biomeField.ts';
import {
  BASE_HIGHWAY_Y,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_SPACING,
  HUB_APOTHEM,
  evaluateEWHighway,
  evaluateNSHighway,
} from './highwayNetwork.ts';
import { ABYSS_Y, SECTOR_SIZE, smoothstep, type BiomeId } from './sectorTypes.ts';

/** Coarse triangular facet spacing in meters (divides SECTOR_SIZE = 160m cleanly into 10x10 cells). */
export const TERRAIN_CELL_SIZE = 16;
const CELLS_PER_SECTOR = SECTOR_SIZE / TERRAIN_CELL_SIZE; // 10

export interface TerrainSurfaceSample {
  isChasm: boolean;
  height: number;
  normal: THREE.Vector3;
  biomeId: BiomeId;
}

/**
 * Evaluates a meandering, domain-warped chasm/circuit-river field at world (x, z).
 * Returns a positive signed value where values < 0 denote deep glowing circuit-river chasms
 * (~12-14% of the world), leaving ~86-88% of the world as continuous drivable faceted vector ground.
 */
export function evaluateChasmSignedDistance(x: number, z: number, seed: number): number {
  // Keep spawn hub (0, 0..44) solid drivable ground so the player can immediately peel off-road in any direction
  const spawnDist = Math.hypot(x, z - 24);
  const spawnSafeMask = smoothstep(32, 62, spawnDist);

  // Primary dramatic canyon rift crossing under the northern highway bridge around z ≈ -76m
  const riftWarpA = fbm2D(x * 0.0045 + 11.3, z * 0.0045 - 7.1, { seed: seed + 131, octaves: 3 }) * 38.0;
  const riftA = Math.abs(z + 78.0 + Math.sin(x * 0.009) * 26.0 + riftWarpA) - 21.0;

  // Periodic meandering macro circuit-river network across the infinite world
  const warpX = fbm2D(x * 0.0038 + 3.1, z * 0.0038 + 8.7, { seed: seed + 409, octaves: 3 }) * 72.0;
  const warpZ = fbm2D(x * 0.0038 - 17.4, z * 0.0038 + 2.3, { seed: seed + 613, octaves: 3 }) * 72.0;
  const wx = x + warpX;
  const wz = z + warpZ;

  // Wide ~460m river spacing with ~20m half-width yields ~10-13% dramatic canyon coverage
  const period = 460.0;
  const phaseX = Math.abs(((wx + period * 0.5) % period + period) % period - period * 0.5);
  const phaseZ = Math.abs(((wz + period * 0.5) % period + period) % period - period * 0.5);
  const macroRiver = Math.min(phaseX, phaseZ) - 18.5;

  const rawSigned = Math.min(riftA, macroRiver);
  // Push spawn zone strictly positive (solid terrain)
  return rawSigned * spawnSafeMask + (1.0 - spawnSafeMask) * 24.0;
}

/** Returns true if world position (x, z) lies inside an intentional glowing circuit-river chasm. */
export function isChasmAt(x: number, z: number, seed: number): boolean {
  return evaluateChasmSignedDistance(x, z, seed) < 0;
}

/** Computes nearest highway height & lateral distance so terrain gently meets highways as drive-off aprons. */
function sampleNearestHighwayApron(
  x: number,
  z: number,
  seed: number,
): { dist: number; height: number } {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);

  const hubDx = Math.abs(x - kx * HIGHWAY_SPACING);
  const hubDz = Math.abs(z - kz * HIGHWAY_SPACING);
  const hubDist = Math.max(hubDx, hubDz) - HUB_APOTHEM;

  const ns = evaluateNSHighway(z, kx, seed);
  const ew = evaluateEWHighway(x, kz, seed);
  const nsDist = Math.abs(x - ns.offset) - HIGHWAY_HALF_WIDTH;
  const ewDist = Math.abs(z - ew.offset) - HIGHWAY_HALF_WIDTH;

  let bestDist = nsDist;
  let bestHeight = ns.height;

  if (ewDist < bestDist) {
    bestDist = ewDist;
    bestHeight = ew.height;
  }
  if (hubDist < bestDist) {
    bestDist = hubDist;
    bestHeight = Math.min(ns.height, ew.height);
  }
  return { dist: Math.max(0, bestDist), height: bestHeight };
}

/** Deterministic drivable faceted ground elevation at integer grid vertex (gx, gz). */
export function evalTerrainVertexHeight(gx: number, gz: number, seed: number): number {
  const x = gx * TERRAIN_CELL_SIZE;
  const z = gz * TERRAIN_CELL_SIZE;

  const weights = sampleBiomeWeights(x, z, seed);

  // Origami Reach: sharp folded geometric ridges & broad drivable mesas (1.5m .. 12.5m)
  const ridge = ridged2D(x * 0.0095, z * 0.0095, { seed: seed + 17, octaves: 3 });
  const fold = Math.abs(fbm2D(x * 0.0055 + 4.2, z * 0.0055 - 2.8, { seed: seed + 53, octaves: 3 }));
  const origamiY = 2.0 + ridge * 7.8 + Math.floor(fold * 4.0) * 1.1;

  // The Lattice: wide stepped megacity decks & sunken undercity plazas (2.0m .. 6.2m)
  const latticeMacro = fbm2D(x * 0.0065, z * 0.0065, { seed: seed + 109, octaves: 2 }) * 0.5 + 0.5;
  const latticeStep = Math.floor(latticeMacro * 3.0) * 1.65;
  const latticeY = 2.4 + latticeStep;

  // Alabaster Archive: expansive mirror-dark reflective plains with broad serene terraces (3.4m .. 6.0m)
  const alabMacro = fbm2D(x * 0.005, z * 0.005, { seed: seed + 223, octaves: 2 }) * 0.5 + 0.5;
  const alabY = 3.5 + (alabMacro > 0.62 ? 2.2 : alabMacro > 0.35 ? 0.9 : 0.0);

  // Overclock Forge: stepped volcanic basalt salvage basins & fractured ridges (1.8m .. 9.8m)
  const forgeRidge = ridged2D(x * 0.011 - 3.0, z * 0.011 + 6.0, { seed: seed + 337, octaves: 3 });
  const forgeY = 2.2 + forgeRidge * 6.8;

  let h =
    origamiY * weights.origamiReach +
    latticeY * weights.lattice +
    alabY * weights.alabasterArchive +
    forgeY * weights.overclockForge;

  // Subtle deterministic facet micro-tilt so every triangle catches crisp specular reflections
  const facetJitter = (hash2D(gx, gz, seed + 997) - 0.5) * 0.72;
  h += facetJitter;

  // Gentle downward lip right along chasm rims for dramatic canyon cliff drops
  const chasmSd = evaluateChasmSignedDistance(x, z, seed);
  if (chasmSd < 14.0) {
    const lipT = 1.0 - smoothstep(0.0, 14.0, Math.max(0, chasmSd));
    h -= lipT * 2.2;
  }

  // Smooth drive-off apron blending near arterial highways (outside chasms!) so you can leave & rejoin roads effortlessly
  if (chasmSd > 6.0) {
    const hw = sampleNearestHighwayApron(x, z, seed);
    if (hw.dist < 34.0) {
      const apronBlend = 1.0 - smoothstep(4.0, 34.0, hw.dist);
      // Tuck slightly below deck lip (-0.28m) so highway edges stay razor crisp with zero Z-fighting
      const targetApronY = hw.height - 0.28;
      h = h * (1.0 - apronBlend) + targetApronY * apronBlend;
    }
  }

  return Number.isFinite(h) ? h : BASE_HIGHWAY_Y - 0.3;
}

function isCellChasm(gx: number, gz: number, seed: number): boolean {
  const cx = (gx + 0.5) * TERRAIN_CELL_SIZE;
  const cz = (gz + 0.5) * TERRAIN_CELL_SIZE;
  return evaluateChasmSignedDistance(cx, cz, seed) < 0;
}

/**
 * Exact barycentric sampling of the rendered faceted terrain triangle at world (x, z).
 * Matches the emitted sector terrain triangles bit-for-bit (zero hovering/clipping).
 */
export function sampleTerrainSurface(x: number, z: number, seed: number): TerrainSurfaceSample {
  const biomeId = getDominantBiome(x, z, seed);
  const gx = Math.floor(x / TERRAIN_CELL_SIZE);
  const gz = Math.floor(z / TERRAIN_CELL_SIZE);

  if (isCellChasm(gx, gz, seed)) {
    return {
      isChasm: true,
      height: ABYSS_Y,
      normal: new THREE.Vector3(0, 1, 0),
      biomeId,
    };
  }

  const u = (x - gx * TERRAIN_CELL_SIZE) / TERRAIN_CELL_SIZE;
  const v = (z - gz * TERRAIN_CELL_SIZE) / TERRAIN_CELL_SIZE;

  const h00 = evalTerrainVertexHeight(gx, gz, seed);
  const h10 = evalTerrainVertexHeight(gx + 1, gz, seed);
  const h01 = evalTerrainVertexHeight(gx, gz + 1, seed);
  const h11 = evalTerrainVertexHeight(gx + 1, gz + 1, seed);

  // Alternate quad diagonal per checkerboard cell for organic origami triangulation
  const flipDiag = ((gx + gz) & 1) === 1;

  let ax: number, ay: number, az: number;
  let bx: number, by: number, bz: number;
  let cx: number, cy: number, cz: number;
  let height: number;

  if (!flipDiag) {
    // Diagonal from (0,0) to (1,1)
    if (u >= v) {
      // Tri A: (0,0), (1,1), (1,0)
      height = h00 + u * (h10 - h00) + v * (h11 - h10);
      ax = 0; ay = h00; az = 0;
      bx = TERRAIN_CELL_SIZE; by = h11; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h10; cz = 0;
    } else {
      // Tri B: (0,0), (0,1), (1,1)
      height = h00 + v * (h01 - h00) + u * (h11 - h01);
      ax = 0; ay = h00; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h11; cz = TERRAIN_CELL_SIZE;
    }
  } else {
    // Diagonal from (1,0) to (0,1)
    if (u + v <= 1.0) {
      // Tri A: (0,0), (0,1), (1,0)
      height = h00 + u * (h10 - h00) + v * (h01 - h00);
      ax = 0; ay = h00; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h10; cz = 0;
    } else {
      // Tri B: (1,0), (0,1), (1,1)
      height = h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      ax = TERRAIN_CELL_SIZE; ay = h10; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h11; cz = TERRAIN_CELL_SIZE;
    }
  }

  // Exact flat-facet normal (oriented +Y upward)
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return {
    isChasm: false,
    height,
    normal: new THREE.Vector3(nx / len, ny / len, nz / len),
    biomeId,
  };
}

function terrainPaletteForBiome(biomeId: BiomeId): {
  base: RgbTuple;
  glow: RgbTuple;
  rimGlow: RgbTuple;
  roughness: number;
  circuitDensity: number;
  emissiveStrength: number;
} {
  switch (biomeId) {
    case 'origamiReach':
      return {
        base: PALETTE_BASE.slate,
        glow: PALETTE_GLOW.violet,
        rimGlow: PALETTE_GLOW.magenta,
        roughness: 0.16,
        circuitDensity: 0.42,
        emissiveStrength: 0.56,
      };
    case 'lattice':
      return {
        base: PALETTE_BASE.obsidian,
        glow: PALETTE_GLOW.cyan,
        rimGlow: PALETTE_GLOW.cyan,
        roughness: 0.12,
        circuitDensity: 0.52,
        emissiveStrength: 0.58,
      };
    case 'alabasterArchive':
      return {
        base: PALETTE_BASE.deepVoid,
        glow: PALETTE_GLOW.gold,
        rimGlow: PALETTE_GLOW.violet,
        roughness: 0.08,
        circuitDensity: 0.36,
        emissiveStrength: 0.55,
      };
    case 'overclockForge':
      return {
        base: PALETTE_BASE.charcoal,
        glow: PALETTE_GLOW.amber,
        rimGlow: PALETTE_GLOW.hotOrange,
        roughness: 0.18,
        circuitDensity: 0.48,
        emissiveStrength: 0.62,
      };
  }
}

function addChasmWallQuad(
  builder: VectorMeshBuilder,
  a: Vec3,
  b: Vec3,
  wallStyle: SurfaceStyle,
  dropY: number,
): void {
  const c: Vec3 = [b[0], dropY, b[2]];
  const d: Vec3 = [a[0], dropY, a[2]];
  builder.addQuad(a, b, c, d, wallStyle);
}

/**
 * Emits the continuous, razor-faceted drivable vector terrain for sector (sx, sz)
 * into `builder`, omitting intentional chasm cells and adding glowing chasm rim cliffs
 * where solid ground drops into the luminous circuit abyss.
 */
export function buildSectorTerrainGeometry(
  builder: VectorMeshBuilder,
  sx: number,
  sz: number,
  seed: number,
): void {
  const startGx = sx * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);
  const startGz = sz * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);

  // Cache 11x11 vertex heights for this sector
  const heights: number[][] = [];
  for (let ix = 0; ix <= CELLS_PER_SECTOR; ix++) {
    const col: number[] = [];
    for (let iz = 0; iz <= CELLS_PER_SECTOR; iz++) {
      col.push(evalTerrainVertexHeight(startGx + ix, startGz + iz, seed));
    }
    heights.push(col);
  }

  for (let ix = 0; ix < CELLS_PER_SECTOR; ix++) {
    const gx = startGx + ix;
    const x0 = gx * TERRAIN_CELL_SIZE;
    const x1 = (gx + 1) * TERRAIN_CELL_SIZE;

    for (let iz = 0; iz < CELLS_PER_SECTOR; iz++) {
      const gz = startGz + iz;
      if (isCellChasm(gx, gz, seed)) continue;

      const z0 = gz * TERRAIN_CELL_SIZE;
      const z1 = (gz + 1) * TERRAIN_CELL_SIZE;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const cellBiome = getDominantBiome(cx, cz, seed);
      const pal = terrainPaletteForBiome(cellBiome);

      const h00 = heights[ix]![iz]!;
      const h10 = heights[ix + 1]![iz]!;
      const h01 = heights[ix]![iz + 1]!;
      const h11 = heights[ix + 1]![iz + 1]!;

      const p00: Vec3 = [x0, h00, z0];
      const p10: Vec3 = [x1, h10, z0];
      const p01: Vec3 = [x0, h01, z1];
      const p11: Vec3 = [x1, h11, z1];

      // Subtle per-cell specular/glow variation for faceted origami richness
      const accentMix = hash2D(gx * 3 + 7, gz * 5 - 11, seed + 503) > 0.72;
      const groundStyle = createSurfaceStyle({
        baseColor: pal.base,
        glowColor: accentMix ? pal.rimGlow : pal.glow,
        circuitDensity: pal.circuitDensity,
        emissiveStrength: pal.emissiveStrength,
        roughness: pal.roughness,
        edgeWidth: 0.72,
      });

      const flipDiag = ((gx + gz) & 1) === 1;
      if (!flipDiag) {
        builder.addTri(p00, p11, p10, groundStyle, EDGE_ALL_TRI);
        builder.addTri(p00, p01, p11, groundStyle, EDGE_ALL_TRI);
      } else {
        builder.addTri(p00, p01, p10, groundStyle, EDGE_ALL_TRI);
        builder.addTri(p10, p01, p11, groundStyle, EDGE_ALL_TRI);
      }

      // Emit glowing chasm rim cliffs wherever an adjacent cell drops into an intentional circuit canyon
      const cliffStyle = createSurfaceStyle({
        baseColor: PALETTE_BASE.deepVoid,
        glowColor: pal.rimGlow,
        circuitDensity: 0.75,
        emissiveStrength: 1.25,
        roughness: 0.22,
        edgeWidth: 1.15,
      });
      const wallDropY = ABYSS_Y + 2.0;

      if (isCellChasm(gx - 1, gz, seed)) {
        addChasmWallQuad(builder, p00, p01, cliffStyle, wallDropY);
      }
      if (isCellChasm(gx + 1, gz, seed)) {
        addChasmWallQuad(builder, p11, p10, cliffStyle, wallDropY);
      }
      if (isCellChasm(gx, gz - 1, seed)) {
        addChasmWallQuad(builder, p10, p00, cliffStyle, wallDropY);
      }
      if (isCellChasm(gx, gz + 1, seed)) {
        addChasmWallQuad(builder, p01, p11, cliffStyle, wallDropY);
      }
    }
  }
}
