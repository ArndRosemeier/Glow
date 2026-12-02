import { fbm2D, hash2D } from '../geometry/index.ts';
import { SECTOR_SIZE } from './sectorTypes.ts';

export type DistrictZoneKind = 'expanse' | 'megacity' | 'corridor';

export interface DistrictZoneSpec {
  readonly kind: DistrictZoneKind;
  readonly densityMultiplier: number;
  readonly allowMegastructure: boolean;
  readonly towerBudgetScale: number;
  readonly label: string;
}

/** Coarse macro zoning Voronoi cell size (~3 sectors / 480m across). */
export const DISTRICT_MACRO_CELL_SIZE = SECTOR_SIZE * 3; // 480 m

export const DISTRICT_ZONE_LABELS: Readonly<Record<DistrictZoneKind, string>> = {
  expanse: 'EXPANSE',
  megacity: 'MEGACITY',
  corridor: 'CORRIDOR',
};

const EXPANSE_BASE: Omit<DistrictZoneSpec, 'allowMegastructure'> = {
  kind: 'expanse',
  densityMultiplier: 0.22,
  towerBudgetScale: 0.2,
  label: DISTRICT_ZONE_LABELS.expanse,
};

const MEGACITY_SPEC: DistrictZoneSpec = {
  kind: 'megacity',
  densityMultiplier: 1.35,
  allowMegastructure: true,
  towerBudgetScale: 1.25,
  label: DISTRICT_ZONE_LABELS.megacity,
};

const CORRIDOR_SPAWN_SPEC: DistrictZoneSpec = {
  kind: 'corridor',
  densityMultiplier: 1.0,
  allowMegastructure: true,
  towerBudgetScale: 1.0,
  label: DISTRICT_ZONE_LABELS.corridor,
};

const CORRIDOR_OUTER_SPEC: DistrictZoneSpec = {
  kind: 'corridor',
  densityMultiplier: 0.9,
  allowMegastructure: true,
  towerBudgetScale: 0.85,
  label: DISTRICT_ZONE_LABELS.corridor,
};

/**
 * Deterministic coarse macro district zoning (~480m Voronoi/FBM regions) that breaks
 * uniform per-sector density into dramatic spatial rhythm:
 * - `expanse` (~35% outer world): stark minimalist plains & alpine passes suppressing clutter
 * - `megacity` (~30%): dense high-rise clusters with interlocking sky-truss verticality
 * - `corridor` (~35%, plus spawn showcase): balanced architectural canyons & landmarks
 */
export function evaluateDistrictZone(sx: number, sz: number, seed: number): DistrictZoneSpec {
  // Preserve curated 3x3 spawn ring, 4 Faction Home Sanctuaries (±3, ±3), Weaver sanctuary ring,
  // and primary biome hub anchors
  if (Math.abs(sx) <= 1 && Math.abs(sz) <= 1) {
    if (sz === -1 && (sx === 0 || sx === 1)) {
      return MEGACITY_SPEC;
    }
    return CORRIDOR_SPAWN_SPEC;
  }
  if (Math.abs(sx) === 3 && Math.abs(sz) === 3) {
    return CORRIDOR_SPAWN_SPEC;
  }
  if (sx >= -3 && sx <= -1 && sz >= -3 && sz <= -1) {
    return CORRIDOR_SPAWN_SPEC;
  }
  if (sz === 0 && (sx === 2 || sx === -2)) {
    return CORRIDOR_SPAWN_SPEC;
  }

  const x = sx * SECTOR_SIZE;
  const z = sz * SECTOR_SIZE;

  // Domain-warped 480m Voronoi macro-cells so contiguous multi-sector districts breathe naturally
  const warpX = fbm2D(x * 0.0012 + 4.1, z * 0.0012 - 2.7, { seed: seed + 4391, octaves: 2 }) * 96.0;
  const warpZ = fbm2D(x * 0.0012 - 8.3, z * 0.0012 + 5.9, { seed: seed + 4447, octaves: 2 }) * 96.0;
  const wx = x + warpX;
  const wz = z + warpZ;

  const cx = Math.floor(wx / DISTRICT_MACRO_CELL_SIZE);
  const cz = Math.floor(wz / DISTRICT_MACRO_CELL_SIZE);

  let bestDistSq = Infinity;
  let bestIx = cx;
  let bestIz = cz;

  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const ix = cx + ox;
      const iz = cz + oz;
      const px = (ix + 0.16 + hash2D(ix, iz, seed + 4481) * 0.68) * DISTRICT_MACRO_CELL_SIZE;
      const pz = (iz + 0.16 + hash2D(ix, iz, seed + 4507) * 0.68) * DISTRICT_MACRO_CELL_SIZE;
      const dx = wx - px;
      const dz = wz - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIx = ix;
        bestIz = iz;
      }
    }
  }

  const cellRoll = hash2D(bestIx * 17 + 3, bestIz * 31 - 7, seed + 4513);

  if (cellRoll < 0.36) {
    // Stark minimalist Expanse: optional megastructure in ~40% of sectors, 0.2x tower budget
    const allowMega = hash2D(sx * 11 + 5, sz * 23 - 9, seed + 5113) < 0.4;
    return {
      ...EXPANSE_BASE,
      allowMegastructure: allowMega,
    };
  }
  if (cellRoll < 0.67) {
    return MEGACITY_SPEC;
  }
  return CORRIDOR_OUTER_SPEC;
}

/**
 * Deterministically scales a biome's candidate slot budget according to its district zone,
 * guaranteeing crisp negative-space sparseness in `expanse` sectors and lush verticality in `megacity`.
 */
export function computeZoneSlotBudget(
  baseCount: number,
  zone: DistrictZoneSpec,
  minCount = 0,
): number {
  if (baseCount <= 0) return 0;
  const scaled = Math.round(baseCount * zone.towerBudgetScale);
  return Math.max(minCount, Math.min(baseCount, scaled));
}
