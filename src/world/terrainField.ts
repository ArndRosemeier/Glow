import * as THREE from 'three';
import {
  EDGE_ALL_TRI,
  PALETTE_BASE,
  VectorMeshBuilder,
  createSurfaceStyle,
  hash2D,
  ridged2D,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import { getDominantBiome } from './biomeField.ts';
import { classifyGridZone } from './gridGeography.ts';
import { getCorridorLateralDistance } from './highwayLayout.ts';
import {
  BASE_HIGHWAY_Y,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_SPACING,
  HUB_APOTHEM,
  evaluateHighwayHeight,
  evaluateHighwayLateral,
  getHubHeight,
} from './highwayNetwork.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  smoothstep,
  type BiomeId,
  type RiftRimAnchor,
} from './sectorTypes.ts';
import {
  TERRAIN_CELL_SIZE,
  evalBaseTerrainHeight,
  evaluateChasmSignedDistance,
  isCellChasm,
  isChasmAt,
  terrainPaletteForBiome,
  type BiomeTerrainPalette,
} from './terrainBase.ts';

export {
  TERRAIN_CELL_SIZE,
  evalBaseTerrainHeight,
  evaluateChasmSignedDistance,
  isChasmAt,
  terrainPaletteForBiome,
};

const NEUTRAL_NEXUS_TERRAIN_PALETTE: BiomeTerrainPalette = {
  base: [0.22, 0.26, 0.32],
  altBase: [0.34, 0.39, 0.46],
  glow: [0.88, 0.94, 1.0],
  rimGlow: [1.0, 0.86, 0.45],
  roughness: 0.16,
  circuitDensity: 0.24,
  emissiveStrength: 0.72,
};

const NEUTRAL_FRONTIER_TERRAIN_PALETTE: BiomeTerrainPalette = {
  base: [0.095, 0.115, 0.15],
  altBase: [0.14, 0.165, 0.21],
  glow: [0.68, 0.78, 0.88],
  rimGlow: [0.88, 0.94, 1.0],
  roughness: 0.2,
  circuitDensity: 0.22,
  emissiveStrength: 0.56,
};

const OUTER_RIM_TERRAIN_PALETTE: BiomeTerrainPalette = {
  base: [0.025, 0.028, 0.042],
  altBase: [0.04, 0.032, 0.05],
  glow: [1.0, 0.32, 0.38],
  rimGlow: [0.92, 0.95, 1.0],
  roughness: 0.22,
  circuitDensity: 0.18,
  emissiveStrength: 0.65,
};

const CELLS_PER_SECTOR = SECTOR_SIZE / TERRAIN_CELL_SIZE; // 10
const APRON_MAX_DIST = 28.0;

export interface TerrainSurfaceSample {
  isChasm: boolean;
  height: number;
  normal: THREE.Vector3;
  biomeId: BiomeId;
}

/** Computes nearest highway height & lateral distance so terrain smoothly hugs grounded road edges. */
function sampleNearestHighwayApron(
  x: number,
  z: number,
  seed: number,
): { dist: number; height: number } | null {
  const kx = Math.round(x / HIGHWAY_SPACING);
  const kz = Math.round(z / HIGHWAY_SPACING);

  const hubDx = Math.abs(x - kx * HIGHWAY_SPACING);
  const hubDz = Math.abs(z - kz * HIGHWAY_SPACING);
  const hubDist = Math.max(hubDx, hubDz) - HUB_APOTHEM;

  // Fast pure-trig lateral distances before paying any terrain-height filter cost
  const nsOffset = evaluateHighwayLateral(z, kx, true, seed).offset;
  const ewOffset = evaluateHighwayLateral(x, kz, false, seed).offset;
  const nsDist = Math.abs(x - nsOffset) - HIGHWAY_HALF_WIDTH;
  const ewDist = Math.abs(z - ewOffset) - HIGHWAY_HALF_WIDTH;

  const minDist = Math.min(nsDist, ewDist, hubDist);
  if (minDist >= APRON_MAX_DIST) return null;

  let bestHeight: number;
  if (hubDist <= nsDist && hubDist <= ewDist) {
    bestHeight = getHubHeight(kx, kz, seed);
  } else if (nsDist <= ewDist) {
    bestHeight = evaluateHighwayHeight(z, kx, true, seed);
  } else {
    bestHeight = evaluateHighwayHeight(x, kz, false, seed);
  }
  return { dist: Math.max(0, minDist), height: bestHeight };
}

const VERTEX_CACHE_LIMIT = 16384;
let cachedVertexSeed = NaN;
const terrainVertexCache = new Map<number, number>();

/** Deterministic drivable faceted ground elevation at integer grid vertex (gx, gz). */
export function evalTerrainVertexHeight(gx: number, gz: number, seed: number): number {
  if (seed !== cachedVertexSeed) {
    terrainVertexCache.clear();
    cachedVertexSeed = seed;
  }
  const cacheKey = (gx + 32768) * 65536 + (gz + 32768);
  const cached = terrainVertexCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const x = gx * TERRAIN_CELL_SIZE;
  const z = gz * TERRAIN_CELL_SIZE;

  let h = evalBaseTerrainHeight(x, z, seed);

  // Scale deterministic facet micro-tilt from 0.55m on passes up to 1.5m on high mountain peaks
  const dCorridor = getCorridorLateralDistance(x, z, seed);
  const passMask = smoothstep(22.0, 92.0, dCorridor);
  const peakAmp =
    h > 36.0 && passMask > 0.5
      ? 0.55 + smoothstep(36.0, 74.0, h) * smoothstep(0.5, 0.85, passMask) * 0.95
      : 0.55;
  const facetJitter = (hash2D(gx, gz, seed + 997) - 0.5) * peakAmp;
  h += facetJitter;

  // Sculpted downward canyon rim lip right along rare localized fault rifts
  const chasmSd = evaluateChasmSignedDistance(x, z, seed);
  if (chasmSd < 18.0) {
    const lipT = 1.0 - smoothstep(0.0, 18.0, Math.max(0, chasmSd));
    h -= lipT * 2.1;
  }

  // Smooth flush apron blending near grounded highways (fading out under elevated viaducts)
  if (chasmSd > 6.0) {
    const hw = sampleNearestHighwayApron(x, z, seed);
    if (hw) {
      const viaductGap = hw.height - h;
      const groundedMask = 1.0 - smoothstep(2.0, 4.5, viaductGap);
      if (groundedMask > 1e-4) {
        const apronBlend = (1.0 - smoothstep(10.0, APRON_MAX_DIST, hw.dist)) * groundedMask;
        // Tuck cleanly below road crown (-0.48m, inside the -0.58m beveled road skirt)
        // so 16m terrain chords never poke through curved highways or Z-fight
        const targetApronY = hw.height - 0.48;
        h = h * (1.0 - apronBlend) + targetApronY * apronBlend;
      }
    }
  }

  const out = Number.isFinite(h) ? h : BASE_HIGHWAY_Y - 0.22;
  if (terrainVertexCache.size >= VERTEX_CACHE_LIMIT) {
    terrainVertexCache.clear();
  }
  terrainVertexCache.set(cacheKey, out);
  return out;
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
    if (u >= v) {
      height = h00 + u * (h10 - h00) + v * (h11 - h10);
      ax = 0; ay = h00; az = 0;
      bx = TERRAIN_CELL_SIZE; by = h11; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h10; cz = 0;
    } else {
      height = h00 + v * (h01 - h00) + u * (h11 - h01);
      ax = 0; ay = h00; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h11; cz = TERRAIN_CELL_SIZE;
    }
  } else {
    if (u + v <= 1.0) {
      height = h00 + u * (h10 - h00) + v * (h01 - h00);
      ax = 0; ay = h00; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h10; cz = 0;
    } else {
      height = h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      ax = TERRAIN_CELL_SIZE; ay = h10; az = 0;
      bx = 0; by = h01; bz = TERRAIN_CELL_SIZE;
      cx = TERRAIN_CELL_SIZE; cy = h11; cz = TERRAIN_CELL_SIZE;
    }
  }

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

/**
 * Emits a 2-tier stepped canyon cliff wall descending from rim edge (a, b) down to the rare
 * rift floor `ABYSS_Y`. Reversed top edge (b -> a) ensures outward normal points strictly INTO
 * the adjacent chasm cell (never backface-culled from inside the canyon).
 */
function addSteppedChasmWall(
  builder: VectorMeshBuilder,
  a: Vec3,
  b: Vec3,
  outNx: number,
  outNz: number,
  upperStyle: SurfaceStyle,
  lowerStyle: SurfaceStyle,
  floorY: number,
): void {
  const midY = (Math.min(a[1], b[1]) + floorY) * 0.5;
  const ledgeInset = 1.4;
  const aMidTop: Vec3 = [a[0], midY, a[2]];
  const bMidTop: Vec3 = [b[0], midY, b[2]];
  const aLedge: Vec3 = [a[0] + outNx * ledgeInset, midY - 0.5, a[2] + outNz * ledgeInset];
  const bLedge: Vec3 = [b[0] + outNx * ledgeInset, midY - 0.5, b[2] + outNz * ledgeInset];
  const aBot: Vec3 = [aLedge[0], floorY, aLedge[2]];
  const bBot: Vec3 = [bLedge[0], floorY, bLedge[2]];

  // Upper cliff face (normal points outward into chasm)
  builder.addQuad(b, a, aMidTop, bMidTop, upperStyle);
  // Faceted canyon mid-ledge terrace (sloping slightly down into chasm, facing up & out)
  builder.addQuad(bMidTop, aMidTop, aLedge, bLedge, upperStyle);
  // Lower abyssal fault wall descending cleanly to ABYSS_Y
  builder.addQuad(bLedge, aLedge, aBot, bBot, lowerStyle);
  // Internal vertical backing quad behind mid-ledge so flying forms inside a chasm cannot slip behind the lower cliff wall
  const aBackBot: Vec3 = [a[0], floorY, a[2]];
  const bBackBot: Vec3 = [b[0], floorY, b[2]];
  builder.addQuad(bMidTop, aMidTop, aBackBot, bBackBot, lowerStyle);
}

/** Computes upward triangle normal Y component for slope-aware facet styling. */
function computeTriNormalY(a: Vec3, b: Vec3, c: Vec3): number {
  const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
  const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const len = Math.hypot(nx, ny, nz) || 1;
  return Math.abs(ny) / len;
}

/** Resolves slope- and altitude-aware SurfaceStyle for a single terrain facet triangle. */
function styleTerrainFacet(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  pal: BiomeTerrainPalette,
  biomeId: BiomeId,
  accentMix: boolean,
): SurfaceStyle {
  const ny = computeTriNormalY(a, b, c);
  const avgY = (a[1] + b[1] + c[1]) / 3;

  // Steep faceted cliff face (ny < 0.72): dark reflective obsidian/basalt (cool ceramic in Alabaster) + bright rimGlow ridge creases
  if (ny < 0.72) {
    const cliffBase: RgbTuple =
      biomeId === 'alabasterArchive' ? [0.44, 0.49, 0.58] : [0.045, 0.055, 0.095];
    return createSurfaceStyle({
      baseColor: cliffBase,
      glowColor: pal.rimGlow,
      circuitDensity: pal.circuitDensity * 0.85,
      emissiveStrength: pal.emissiveStrength * 1.45,
      roughness: 0.14,
      edgeWidth: 1.15,
    });
  }

  // High alpine crest (avgY > 48m): luminous rimGlow ridge creases
  if (avgY > 48.0) {
    return createSurfaceStyle({
      baseColor: pal.altBase,
      glowColor: pal.rimGlow,
      circuitDensity: pal.circuitDensity * 0.9,
      emissiveStrength: pal.emissiveStrength * 1.38,
      roughness: Math.max(0.12, pal.roughness - 0.04),
      edgeWidth: 1.25,
    });
  }

  // Deep valley basin (avgY < -8m): darkened base (0.72x) + vibrant circuit veins
  if (avgY < -8.0) {
    const valleyBase: RgbTuple = [
      pal.base[0] * 0.72,
      pal.base[1] * 0.72,
      pal.base[2] * 0.72,
    ];
    return createSurfaceStyle({
      baseColor: valleyBase,
      glowColor: pal.glow,
      circuitDensity: Math.min(0.84, pal.circuitDensity * 1.35),
      emissiveStrength: pal.emissiveStrength * 1.22,
      roughness: Math.max(0.12, pal.roughness - 0.03),
      edgeWidth: 0.92,
    });
  }

  return createSurfaceStyle({
    baseColor: accentMix ? pal.altBase : pal.base,
    glowColor: accentMix ? pal.rimGlow : pal.glow,
    circuitDensity: pal.circuitDensity,
    emissiveStrength: pal.emissiveStrength,
    roughness: pal.roughness,
    edgeWidth: 0.78,
  });
}

/**
 * Emits the continuous, razor-faceted drivable vector terrain for sector (sx, sz)
 * into `builder`, omitting rare localized fault-rift cells and carving stepped outward-facing
 * canyon rim cliffs where solid ground drops into a rift. Optionally collects subsampled
 * `riftRimAnchors` for tall 18–26m Rift Updraft warning plumes.
 */
export function buildSectorTerrainGeometry(
  builder: VectorMeshBuilder,
  sx: number,
  sz: number,
  seed: number,
  riftRimAnchors?: RiftRimAnchor[],
): void {
  const startGx = sx * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);
  const startGz = sz * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);
  const rawRimCandidates: RiftRimAnchor[] = [];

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
      const cellZone = classifyGridZone(cx, cz);
      const pal =
        cellZone.kind === 'nexus'
          ? NEUTRAL_NEXUS_TERRAIN_PALETTE
          : cellZone.kind === 'frontier'
            ? NEUTRAL_FRONTIER_TERRAIN_PALETTE
            : cellZone.kind === 'outer_rim'
              ? OUTER_RIM_TERRAIN_PALETTE
              : terrainPaletteForBiome(cellBiome);

      const h00 = heights[ix]![iz]!;
      const h10 = heights[ix + 1]![iz]!;
      const h01 = heights[ix]![iz + 1]!;
      const h11 = heights[ix + 1]![iz + 1]!;

      const p00: Vec3 = [x0, h00, z0];
      const p10: Vec3 = [x1, h10, z0];
      const p01: Vec3 = [x0, h01, z1];
      const p11: Vec3 = [x1, h11, z1];

      const accentMix = hash2D(gx * 3 + 7, gz * 5 - 11, seed + 503) > 0.64;

      const flipDiag = ((gx + gz) & 1) === 1;
      if (!flipDiag) {
        builder.addTri(
          p00,
          p11,
          p10,
          styleTerrainFacet(p00, p11, p10, pal, cellBiome, accentMix),
          EDGE_ALL_TRI,
        );
        builder.addTri(
          p00,
          p01,
          p11,
          styleTerrainFacet(p00, p01, p11, pal, cellBiome, accentMix),
          EDGE_ALL_TRI,
        );
      } else {
        builder.addTri(
          p00,
          p01,
          p10,
          styleTerrainFacet(p00, p01, p10, pal, cellBiome, accentMix),
          EDGE_ALL_TRI,
        );
        builder.addTri(
          p10,
          p01,
          p11,
          styleTerrainFacet(p10, p01, p11, pal, cellBiome, accentMix),
          EDGE_ALL_TRI,
        );
      }

      // Stepped outward-facing canyon cliffs wherever an adjacent cell is a rare fault rift
      const upperCliffStyle = createSurfaceStyle({
        baseColor: pal.base,
        glowColor: pal.rimGlow,
        circuitDensity: 0.6,
        emissiveStrength: 1.05,
        roughness: 0.24,
        edgeWidth: 1.05,
      });
      const lowerCliffStyle = createSurfaceStyle({
        baseColor: PALETTE_BASE.deepVoid,
        glowColor: pal.rimGlow,
        circuitDensity: 0.78,
        emissiveStrength: 1.35,
        roughness: 0.2,
        edgeWidth: 1.2,
      });

      const emitRimEdge = (a: Vec3, b: Vec3, outNx: number, outNz: number): void => {
        addSteppedChasmWall(builder, a, b, outNx, outNz, upperCliffStyle, lowerCliffStyle, ABYSS_Y);
        if (riftRimAnchors) {
          rawRimCandidates.push({
            x: (a[0] + b[0]) * 0.5,
            y: (a[1] + b[1]) * 0.5,
            z: (a[2] + b[2]) * 0.5,
            nx: outNx,
            nz: outNz,
          });
        }
      };

      if (isCellChasm(gx - 1, gz, seed)) {
        emitRimEdge(p00, p01, -1, 0);
      }
      if (isCellChasm(gx + 1, gz, seed)) {
        emitRimEdge(p11, p10, 1, 0);
      }
      if (isCellChasm(gx, gz - 1, seed)) {
        emitRimEdge(p10, p00, 0, -1);
      }
      if (isCellChasm(gx, gz + 1, seed)) {
        emitRimEdge(p01, p11, 0, 1);
      }
    }
  }

  // Deterministically subsample dense canyon rim seams (>= 18m spacing) while keeping >= 1 anchor per rift
  if (riftRimAnchors && rawRimCandidates.length > 0) {
    const minSpacingSq = 18.0 * 18.0;
    for (const cand of rawRimCandidates) {
      let tooClose = false;
      for (const kept of riftRimAnchors) {
        const dx = cand.x - kept.x;
        const dz = cand.z - kept.z;
        if (dx * dx + dz * dz < minSpacingSq) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        riftRimAnchors.push(cand);
      }
    }
  }
}

/**
 * Builds lightweight angled vertical translucent energy curtains & ascending chevron ribbons
 * rising 18–26m above every rare fault-rift lip so rifts read unmistakably from 150m+ away
 * (even over a mountain crest). Rendered with the shared canonical `tronRibbonEffect` shader.
 */
export function buildSectorRiftPlumesGeometry(
  anchors: readonly RiftRimAnchor[],
  seed: number,
): THREE.BufferGeometry | null {
  if (anchors.length === 0) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  const pushCurtainBlade = (
    baseX: number,
    baseY: number,
    baseZ: number,
    dirX: number,
    dirZ: number,
    leanX: number,
    leanZ: number,
    halfW: number,
    height: number,
  ): void => {
    const segs = 3;
    const baseVert = vertOffset;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs; // 0 = rim lip base, 1 = tall 18..26m crest
      const taper = 1.0 - t * 0.56;
      const w = halfW * taper;
      const cx = baseX + leanX * t;
      const cy = baseY + height * t;
      const cz = baseZ + leanZ * t;
      // vUv.x goes 1.0 at rim base -> 0.0 at sky tip so negative pulseSpeed streams upward & fades cleanly
      const uVal = 1.0 - t;

      positions.push(
        cx - dirX * w, cy, cz - dirZ * w,
        cx + dirX * w, cy, cz + dirZ * w,
      );
      uvs.push(uVal, 0, uVal, 1);
      vertOffset += 2;
    }

    for (let s = 0; s < segs; s++) {
      const r0 = baseVert + s * 2;
      const r1 = r0 + 2;
      indices.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
    }
  };

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]!;
    const hHash = hash2D(Math.round(a.x * 0.25), Math.round(a.z * 0.25), seed + 1601);
    const wHash = hash2D(Math.round(a.x * 0.25) + 19, Math.round(a.z * 0.25) - 7, seed + 1789);
    const plumeHeight = 18.0 + hHash * 8.0; // 18–26m towering warning curtain
    const halfW = 3.2 + wHash * 1.4;

    // Rim tangent perpendicular to outward chasm normal (nx, nz)
    const tx = -a.nz;
    const tz = a.nx;
    // Slight hover out over the chasm lip so plumes rise smoothly from the rift edge
    const originX = a.x + a.nx * 1.35;
    const originY = a.y - 1.2;
    const originZ = a.z + a.nz * 1.35;

    // Blade A: wide primary rim-aligned ascending updraft curtain leaning gently over chasm
    pushCurtainBlade(
      originX,
      originY,
      originZ,
      tx,
      tz,
      a.nx * 2.4,
      a.nz * 2.4,
      halfW,
      plumeHeight,
    );

    // Blade B: angled cross-chevron fin (~52 deg) so plumes remain crisp from 360° camera bearings
    const cosA = 0.62;
    const sinA = 0.785;
    const bDirX = tx * cosA - tz * sinA;
    const bDirZ = tx * sinA + tz * cosA;
    pushCurtainBlade(
      originX,
      originY + 0.5,
      originZ,
      bDirX,
      bDirZ,
      a.nx * 1.6 + tx * 0.8,
      a.nz * 1.6 + tz * 0.8,
      halfW * 0.76,
      plumeHeight * 0.92,
    );
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/** Continuous deterministic ±1.6m bumpy electromagnetic wave height for the subdivided abyss floor. */
export function evalAbyssFloorY(wx: number, wz: number, seed: number): number {
  const waveA = Math.sin(wx * 0.17 + seed * 0.01) * Math.cos(wz * 0.19 - seed * 0.013) * 0.95;
  const waveB = Math.sin((wx + wz) * 0.29 + seed * 0.007) * 0.65;
  return ABYSS_Y + waveA + waveB;
}

/**
 * Emits a localized `tronCircuitAbyss` BufferGeometry subdivided into a 4×4 bumpy faceted grid
 * (`±1.6m` undulation) ONLY inside rare chasm cells of sector `(sx, sz)`. Returns `null` when
 * the sector has zero chasm cells.
 */
export function buildSectorAbyssGeometry(
  sx: number,
  sz: number,
  seed: number,
): THREE.BufferGeometry | null {
  const startGx = sx * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);
  const startGz = sz * CELLS_PER_SECTOR - Math.floor(CELLS_PER_SECTOR * 0.5);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const sub = 4; // 4x4 grid per 16m chasm cell (~4m quads for crisp shader trampoline deformation)
  let vertOffset = 0;

  for (let ix = 0; ix < CELLS_PER_SECTOR; ix++) {
    const gx = startGx + ix;
    for (let iz = 0; iz < CELLS_PER_SECTOR; iz++) {
      const gz = startGz + iz;
      if (!isCellChasm(gx, gz, seed)) continue;

      // Tuck 0.35m behind cliff backing walls along non-chasm outer edges so adjacent chasm cells stitch seamlessly
      // while keeping every 4m sub-cell triangle centroid strictly inside its chasm cell
      const padLeft = isCellChasm(gx - 1, gz, seed) ? 0.0 : 0.35;
      const padRight = isCellChasm(gx + 1, gz, seed) ? 0.0 : 0.35;
      const padBack = isCellChasm(gx, gz - 1, seed) ? 0.0 : 0.35;
      const padFront = isCellChasm(gx, gz + 1, seed) ? 0.0 : 0.35;

      const x0 = gx * TERRAIN_CELL_SIZE - padLeft;
      const x1 = (gx + 1) * TERRAIN_CELL_SIZE + padRight;
      const z0 = gz * TERRAIN_CELL_SIZE - padBack;
      const z1 = (gz + 1) * TERRAIN_CELL_SIZE + padFront;

      const baseVert = vertOffset;
      const stride = sub + 1;
      for (let szIdx = 0; szIdx <= sub; szIdx++) {
        const tz = szIdx / sub;
        const wz = z0 + (z1 - z0) * tz;
        for (let sxIdx = 0; sxIdx <= sub; sxIdx++) {
          const tx = sxIdx / sub;
          const wx = x0 + (x1 - x0) * tx;
          const wy = evalAbyssFloorY(wx, wz, seed);
          positions.push(wx, wy, wz);
          uvs.push(tx, tz);
          vertOffset++;
        }
      }

      for (let szIdx = 0; szIdx < sub; szIdx++) {
        for (let sxIdx = 0; sxIdx < sub; sxIdx++) {
          const v00 = baseVert + szIdx * stride + sxIdx;
          const v10 = v00 + 1;
          const v01 = v00 + stride;
          const v11 = v01 + 1;
          if (((sxIdx + szIdx) & 1) === 0) {
            indices.push(v00, v01, v11, v00, v11, v10);
          } else {
            indices.push(v00, v01, v10, v10, v01, v11);
          }
        }
      }
    }
  }

  if (vertOffset === 0) return null;

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

export interface SolidRimPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dist: number;
}

/**
 * Samples concentric rings (`r = 16, 28, 44, 64, 88, 112m` across 16 angles) around chasm
 * impact `(x, z)` to locate the nearest guaranteed solid non-chasm rim point so the abyss
 * trampoline slingshot arc carries the player cleanly out onto solid land.
 */
export function findNearestSolidRimPoint(
  x: number,
  z: number,
  seed: number,
): SolidRimPoint | null {
  const rings = [16, 28, 44, 64, 88, 112] as const;
  const angles = 16;
  let fallback: SolidRimPoint | null = null;

  for (let ri = 0; ri < rings.length; ri++) {
    const r = rings[ri]!;
    let bestInRing: SolidRimPoint | null = null;
    for (let ai = 0; ai < angles; ai++) {
      const ang = (ai / angles) * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const sx = x + dx * r;
      const sz = z + dz * r;
      if (isChasmAt(sx, sz, seed)) continue;

      const sample = sampleTerrainSurface(sx, sz, seed);
      if (sample.isChasm) continue;

      const candidate: SolidRimPoint = { x: sx, y: sample.height, z: sz, dist: r };
      // Prefer a rim spot that also has solid land 6m further inland so trajectories never clip the lip
      if (!isChasmAt(sx + dx * 6.0, sz + dz * 6.0, seed)) {
        if (!bestInRing || candidate.y < bestInRing.y) {
          bestInRing = candidate;
        }
      } else if (!fallback) {
        fallback = candidate;
      }
    }
    if (bestInRing) return bestInRing;
  }

  return fallback;
}

/**
 * Builds a seamless solid faceted vector far-horizon mountain skirt extending from the outer
 * boundary of the active sector ring (`streamRadius`) out to ~1744m in all 360 degrees.
 * Uses the shared canonical `tronVectorSurface` material (0 new shaders) with distant
 * jagged alpine ridge amplification (+62m) so the horizon itself forms an origami mountain range.
 */
export function buildFarHorizonTerrainGeometry(
  centerSX: number,
  centerSZ: number,
  streamRadius: number,
  seed: number,
): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();
  const centerX = centerSX * SECTOR_SIZE;
  const centerZ = centerSZ * SECTOR_SIZE;

  const innerHalf = (streamRadius + 0.5) * SECTOR_SIZE - 16.0;
  const outerHalf = innerHalf + 1360.0;
  const cellStep = 64.0; // crisp far alpine ridges (~5,600 tris, well below 12,000 audit cap)
  const cols = Math.round((outerHalf * 2) / cellStep);
  const halfSpan = (cols * cellStep) * 0.5;
  const originX = centerX - halfSpan;
  const originZ = centerZ - halfSpan;

  const evalSkirtY = (wx: number, wz: number): number => {
    const dx = Math.abs(wx - centerX);
    const dz = Math.abs(wz - centerZ);
    const cheb = Math.max(dx, dz);
    const baseY = evalBaseTerrainHeight(wx, wz, seed);
    // Tuck slightly (-0.45m) along the overlap seam with active sectors to avoid Z-fighting,
    // and amplify jagged alpine mountain peaks beyond innerHalf + 160m (+62m ridged range boost)
    const overlapTuck = cheb <= innerHalf + 64 ? -0.45 : 0;
    const farDist = Math.max(0, cheb - innerHalf - 160.0);
    const farEnv = smoothstep(0.0, 540.0, farDist);
    const horizonRidge = ridged2D(wx * 0.0021 + 3.7, wz * 0.0021 - 5.1, {
      seed: seed + 1217,
      octaves: 3,
    });
    const horizonMassif = ridged2D(wx * 0.001 - 2.3, wz * 0.001 + 8.4, {
      seed: seed + 1451,
      octaves: 2,
    });
    const farRise = farEnv * (Math.pow(horizonRidge, 1.35) * 42.0 + horizonMassif * 20.0);
    return baseY + overlapTuck + farRise;
  };

  for (let ix = 0; ix < cols; ix++) {
    const x0 = originX + ix * cellStep;
    const x1 = x0 + cellStep;
    const cx = (x0 + x1) * 0.5;
    for (let iz = 0; iz < cols; iz++) {
      const z0 = originZ + iz * cellStep;
      const z1 = z0 + cellStep;
      const cz = (z0 + z1) * 0.5;

      // Skip cells strictly inside the active high-detail streamed sector square
      if (
        Math.abs(cx - centerX) < innerHalf &&
        Math.abs(cz - centerZ) < innerHalf
      ) {
        continue;
      }

      const biomeId = getDominantBiome(cx, cz, seed);
      const pal = terrainPaletteForBiome(biomeId);

      const p00: Vec3 = [x0, evalSkirtY(x0, z0), z0];
      const p10: Vec3 = [x1, evalSkirtY(x1, z0), z0];
      const p01: Vec3 = [x0, evalSkirtY(x0, z1), z1];
      const p11: Vec3 = [x1, evalSkirtY(x1, z1), z1];

      const avgH = (p00[1] + p10[1] + p01[1] + p11[1]) * 0.25;
      const isHighPeak = avgH > 52.0;
      const style = createSurfaceStyle({
        baseColor: isHighPeak ? pal.altBase : pal.base,
        glowColor: isHighPeak ? pal.rimGlow : pal.glow,
        circuitDensity: pal.circuitDensity * 0.55,
        emissiveStrength: pal.emissiveStrength * (isHighPeak ? 1.15 : 0.72),
        roughness: Math.min(0.45, pal.roughness + (isHighPeak ? 0.02 : 0.08)),
        edgeWidth: isHighPeak ? 0.95 : 0.68,
      });

      const flipDiag = ((ix + iz) & 1) === 1;
      if (!flipDiag) {
        builder.addTri(p00, p11, p10, style, EDGE_ALL_TRI);
        builder.addTri(p00, p01, p11, style, EDGE_ALL_TRI);
      } else {
        builder.addTri(p00, p01, p10, style, EDGE_ALL_TRI);
        builder.addTri(p10, p01, p11, style, EDGE_ALL_TRI);
      }
    }
  }

  return builder.toBufferGeometry();
}
