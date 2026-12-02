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
import { sampleBiomeAt } from './biomeField.ts';
import {
  classifyGridZone,
  getFactionHomeSanctuary,
} from './gridGeography.ts';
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
  const zone = classifyGridZone(x, z);
  if (zone.kind !== 'faction' || zone.factionId !== factionId || zone.isBorderBand) {
    return false;
  }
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
 * cleanly anchored near `getFactionHomeSanctuary(factionId)` (`(±480, ±480)`):
 * strictly inside the faction's checkerboard quadrant, well clear of the `200m` Neutral Nexus,
 * `95m` Neutral Frontier, fortified border bands, chasms, tunnels, and Sovereign Cores,
 * oriented cleanly toward the Central Neutral Nexus `(0, 0)`.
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

  const sanctuary = getFactionHomeSanctuary(safeFaction);
  const kx0 = Math.round(sanctuary.x / HIGHWAY_SPACING);
  const kz0 = Math.round(sanctuary.z / HIGHWAY_SPACING);

  // Collect deterministic arterial highway deck candidates around the faction's Home Sanctuary
  const highwayCandidates: CandidatePose[] = [];
  for (const dk of [0, -1, 1]) {
    for (let offset = -192; offset <= 192; offset += 24) {
      const z = sanctuary.z + offset;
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
          0,
          0,
        ),
        distAnchor: Math.hypot(ns.offset - sanctuary.x, z - sanctuary.z),
      });

      const x = sanctuary.x + offset;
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
          0,
          0,
        ),
        distAnchor: Math.hypot(x - sanctuary.x, ew.offset - sanctuary.z),
      });
    }
  }
  highwayCandidates.sort((a, b) => a.distAnchor - b.distAnchor);

  const passes = [
    {
      minWeight: 0.9,
      requireSectorMatch: true,
      requireNeighborRing: true,
      minCoreClearance: MIN_SOVEREIGN_SPAWN_CLEARANCE,
    },
    {
      minWeight: 0.75,
      requireSectorMatch: true,
      requireNeighborRing: false,
      minCoreClearance: 155,
    },
    {
      minWeight: 0.5,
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

  // Open-ground spiral fallback around the Home Sanctuary facing the Central Nexus
  for (let radius = 0; radius <= 220; radius += 20) {
    const steps = radius === 0 ? 1 : 12;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const cx = sanctuary.x + Math.cos(ang) * radius;
      const cz = sanctuary.z + Math.sin(ang) * radius;
      if (
        evaluateCandidateSafety(cx, cz, safeFaction, biomeId, seed, coreCenters, {
          minWeight: 0.5,
          requireSectorMatch: false,
          requireNeighborRing: false,
          minCoreClearance: 145,
        })
      ) {
        return {
          x: cx,
          y: evalBaseTerrainHeight(cx, cz, seed),
          z: cz,
          yaw: Math.atan2(cx, cz),
          biomeId,
          factionId: safeFaction,
        };
      }
    }
  }

  // Final deterministic sanctuary fallback pose
  const fx = fallbackPos ? fallbackPos.x : sanctuary.x;
  const fz = fallbackPos ? fallbackPos.z : sanctuary.z;
  return {
    x: fx,
    y: evalBaseTerrainHeight(fx, fz, seed),
    z: fz,
    yaw: sanctuary.yaw,
    biomeId,
    factionId: safeFaction,
  };
}
