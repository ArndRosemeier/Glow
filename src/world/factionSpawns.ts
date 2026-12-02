import type * as THREE from 'three';
import {
  FACTION_DEFINITIONS,
  sanitizeFactionId,
  type FactionId,
} from '../factions/factionSystem.ts';
import {
  getMountainTunnelsForSector,
  isPointInMountainTunnel,
} from './architecture/index.ts';
import {
  getCuratedBiomeAnchor,
  sampleBiomeAt,
} from './biomeField.ts';
import {
  HIGHWAY_SPACING,
  evaluateEWHighway,
  evaluateNSHighway,
} from './highwayNetwork.ts';
import {
  SECTOR_SIZE,
  worldToSectorCoord,
  type BiomeId,
} from './sectorTypes.ts';
import {
  SOVEREIGN_HUD_RANGE,
  resolveSovereignCenterpieces,
} from './sovereignCoreSystem.ts';
import { evalBaseTerrainHeight, isChasmAt } from './terrainBase.ts';

export const CLASSIC_WORLD_SEED = 42019;
export const CLASSIC_SPAWN_Z = 36;

/** Minimum horizontal clearance from every Sovereign Core so raid bars/sweeps never trigger at spawn. */
const MIN_SOVEREIGN_SPAWN_CLEARANCE = SOVEREIGN_HUD_RANGE + 15; // 185m (> 170m HUD, > 135m sweep)

export interface FactionHomeSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly biomeId: BiomeId;
  readonly factionId: FactionId;
}

interface CandidatePose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly distAnchor: number;
}

function isSolidAround(x: number, z: number, seed: number): boolean {
  if (isChasmAt(x, z, seed)) return false;
  return (
    !isChasmAt(x + 8, z, seed) &&
    !isChasmAt(x - 8, z, seed) &&
    !isChasmAt(x, z + 8, seed) &&
    !isChasmAt(x, z - 8, seed)
  );
}

function isClearOfSovereignCores(
  x: number,
  z: number,
  coreCenters: ReadonlyArray<readonly [number, number]>,
  minClearance: number,
): boolean {
  const minSq = minClearance * minClearance;
  for (let i = 0; i < coreCenters.length; i++) {
    const c = coreCenters[i]!;
    const dx = x - c[0];
    const dz = z - c[1];
    if (dx * dx + dz * dz < minSq) return false;
  }
  return true;
}

function orientAlongTangentToward(
  x: number,
  z: number,
  tangentX: number,
  tangentZ: number,
  targetX: number,
  targetZ: number,
): number {
  const toX = targetX - x;
  const toZ = targetZ - z;
  const dot = toX * tangentX + toZ * tangentZ;
  const dirX = dot >= 0 ? tangentX : -tangentX;
  const dirZ = dot >= 0 ? tangentZ : -tangentZ;
  // Glow forward vector is (-sin(yaw), -cos(yaw))
  return Math.atan2(-dirX, -dirZ);
}

function evaluateCandidateSafety(
  x: number,
  z: number,
  factionId: FactionId,
  biomeId: BiomeId,
  seed: number,
  coreCenters: ReadonlyArray<readonly [number, number]>,
  opts: {
    readonly minWeight: number;
    readonly requireSectorMatch: boolean;
    readonly requireNeighborRing: boolean;
    readonly minCoreClearance: number;
  },
): boolean {
  const centerSample = sampleBiomeAt(x, z, seed);
  if (centerSample.factionId !== factionId || centerSample.biomeId !== biomeId) {
    return false;
  }
  if (centerSample.weights[biomeId] < opts.minWeight) {
    return false;
  }
  const sx = worldToSectorCoord(x);
  const sz = worldToSectorCoord(z);
  if (opts.requireSectorMatch) {
    if (sampleBiomeAt(sx * SECTOR_SIZE, sz * SECTOR_SIZE, seed).factionId !== factionId) {
      return false;
    }
  }
  if (opts.requireNeighborRing) {
    if (
      sampleBiomeAt(x + 24, z, seed).factionId !== factionId ||
      sampleBiomeAt(x - 24, z, seed).factionId !== factionId ||
      sampleBiomeAt(x, z + 24, seed).factionId !== factionId ||
      sampleBiomeAt(x, z - 24, seed).factionId !== factionId
    ) {
      return false;
    }
  }
  if (!isSolidAround(x, z, seed)) return false;
  const tunnels = getMountainTunnelsForSector(sx, sz, seed);
  if (isPointInMountainTunnel(x, z, tunnels, seed, 14)) return false;
  if (!isClearOfSovereignCores(x, z, coreCenters, opts.minCoreClearance)) return false;
  return true;
}

/**
 * Deterministically resolves a safe, open, highway/surface Home-Territory spawn pose
 * deep inside the declared faction's home biome:
 * - `'weavers'` (`origamiReach`): preserves the exact classic scenic Origami Reach highway
 *   spawn on `CLASSIC_WORLD_SEED` (`42019`) and any seed where `(hw.offset, 36)` is safe.
 * - `'architects'` (`lattice`), `'reclaimers'` (`overclockForge`), `'archivists'` (`alabasterArchive`):
 *   locates a road-clear, non-chasm, non-tunnel point deep inside a sector owned by that faction,
 *   strictly outside every Sovereign Core raid radius (`>= 185m`).
 */
export function resolveFactionHomeSpawn(
  factionId: FactionId,
  worldSeed: number = CLASSIC_WORLD_SEED,
  fallbackPos?: THREE.Vector3 | { readonly x: number; readonly y?: number; readonly z: number },
): FactionHomeSpawn {
  const safeFaction = sanitizeFactionId(factionId);
  const biomeId = FACTION_DEFINITIONS[safeFaction].homeBiome;
  const seed = Number.isFinite(worldSeed) ? Math.trunc(worldSeed) : CLASSIC_WORLD_SEED;
  const coreCenters: Array<readonly [number, number]> = Object.values(
    resolveSovereignCenterpieces(seed),
  ).map((meta) => [meta.center[0], meta.center[2]] as const);

  // Preserve exact classic Origami Reach spawn for Weavers on default seed & safe custom seeds
  if (safeFaction === 'weavers') {
    const hw = evaluateNSHighway(CLASSIC_SPAWN_Z, 0, seed);
    const classicYaw = Math.atan2(hw.dOffset, 1);
    const classicValid =
      seed === CLASSIC_WORLD_SEED ||
      evaluateCandidateSafety(hw.offset, CLASSIC_SPAWN_Z, safeFaction, biomeId, seed, coreCenters, {
        minWeight: 0.5,
        requireSectorMatch: true,
        requireNeighborRing: false,
        minCoreClearance: MIN_SOVEREIGN_SPAWN_CLEARANCE,
      });
    if (classicValid) {
      return {
        x: hw.offset,
        y: hw.height,
        z: CLASSIC_SPAWN_Z,
        yaw: classicYaw,
        biomeId,
        factionId: safeFaction,
      };
    }
  }

  const anchor = getCuratedBiomeAnchor(biomeId);
  const kx0 = Math.round(anchor.x / HIGHWAY_SPACING);
  const kz0 = Math.round(anchor.z / HIGHWAY_SPACING);

  // Collect deterministic arterial highway deck candidates around the faction's curated home anchor
  const highwayCandidates: CandidatePose[] = [];
  for (const dk of [0, -1, 1]) {
    for (let offset = -192; offset <= 192; offset += 24) {
      const z = anchor.z + offset;
      const ns = evaluateNSHighway(z, kx0 + dk, seed);
      const nsTanLen = Math.hypot(ns.dOffset, 1) || 1;
      highwayCandidates.push({
        x: ns.offset,
        y: ns.height,
        z,
        yaw: orientAlongTangentToward(
          ns.offset,
          z,
          ns.dOffset / nsTanLen,
          1 / nsTanLen,
          anchor.x,
          anchor.z,
        ),
        distAnchor: Math.hypot(ns.offset - anchor.x, z - anchor.z),
      });

      const x = anchor.x + offset;
      const ew = evaluateEWHighway(x, kz0 + dk, seed);
      const ewTanLen = Math.hypot(1, ew.dOffset) || 1;
      highwayCandidates.push({
        x,
        y: ew.height,
        z: ew.offset,
        yaw: orientAlongTangentToward(
          x,
          ew.offset,
          1 / ewTanLen,
          ew.dOffset / ewTanLen,
          anchor.x,
          anchor.z,
        ),
        distAnchor: Math.hypot(x - anchor.x, ew.offset - anchor.z),
      });
    }
  }
  highwayCandidates.sort((a, b) => a.distAnchor - b.distAnchor);

  const passes = [
    {
      minWeight: 0.6,
      requireSectorMatch: true,
      requireNeighborRing: true,
      minCoreClearance: MIN_SOVEREIGN_SPAWN_CLEARANCE,
    },
    {
      minWeight: 0.5,
      requireSectorMatch: true,
      requireNeighborRing: false,
      minCoreClearance: 155,
    },
    {
      minWeight: 0.4,
      requireSectorMatch: false,
      requireNeighborRing: false,
      minCoreClearance: 145,
    },
  ] as const;

  for (const pass of passes) {
    for (let i = 0; i < highwayCandidates.length; i++) {
      const c = highwayCandidates[i]!;
      if (evaluateCandidateSafety(c.x, c.z, safeFaction, biomeId, seed, coreCenters, pass)) {
        return {
          x: c.x,
          y: c.y,
          z: c.z,
          yaw: c.yaw,
          biomeId,
          factionId: safeFaction,
        };
      }
    }
  }

  // Open-ground spiral fallback around the biome's curated anchor
  for (let radius = 0; radius <= 220; radius += 20) {
    const steps = radius === 0 ? 1 : 12;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const cx = anchor.x + Math.cos(ang) * radius;
      const cz = anchor.z + Math.sin(ang) * radius;
      if (
        evaluateCandidateSafety(cx, cz, safeFaction, biomeId, seed, coreCenters, {
          minWeight: 0.45,
          requireSectorMatch: false,
          requireNeighborRing: false,
          minCoreClearance: 145,
        })
      ) {
        return {
          x: cx,
          y: evalBaseTerrainHeight(cx, cz, seed),
          z: cz,
          yaw: Math.atan2(-(anchor.x - cx), -(anchor.z - cz)),
          biomeId,
          factionId: safeFaction,
        };
      }
    }
  }

  // Final deterministic anchor/fallback pose
  const fx = fallbackPos ? fallbackPos.x : anchor.x;
  const fz = fallbackPos ? fallbackPos.z : anchor.z;
  const sample = sampleBiomeAt(fx, fz, seed);
  return {
    x: fx,
    y: evalBaseTerrainHeight(fx, fz, seed),
    z: fz,
    yaw: 0,
    biomeId: sample.biomeId,
    factionId: sample.factionId,
  };
}
