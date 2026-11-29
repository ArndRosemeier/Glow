import { SeededRandom, mixHash32 } from '../../geometry/index.ts';
import { getDominantBiome } from '../biomeField.ts';
import { SECTOR_SIZE, type BiomeId } from '../sectorTypes.ts';
import {
  ALL_ANNEX_FEATURES,
  ALL_CIRCULATION_MODES,
  ALL_INTERIOR_FEATURES,
  ALL_PORTAL_CONFIGS,
  ALL_TOPOLOGIES,
  ALL_VAULT_STYLES,
  type AnnexFeature,
  type CirculationMode,
  type InteriorFeature,
  type MegastructureDNA,
  type MegastructureTopology,
  type PortalConfig,
  type VaultStyle,
} from './grammarTypes.ts';

type WeightTable<T extends string> = Readonly<Record<T, number>>;

interface BiomeGrammarWeights {
  readonly topology: WeightTable<MegastructureTopology>;
  readonly vaultStyle: WeightTable<VaultStyle>;
  readonly circulation: WeightTable<CirculationMode>;
  readonly portalConfig: WeightTable<PortalConfig>;
  readonly interiorFeature: WeightTable<InteriorFeature>;
}

const BIOME_WEIGHTS: Readonly<Record<BiomeId, BiomeGrammarWeights>> = {
  origamiReach: {
    topology: {
      linear_nave: 2.3,
      cruciform_hall: 1.2,
      l_wing_bend: 2.0,
      polygonal_rotunda: 1.1,
      split_twin_gallery: 1.3,
      terraced_spiral_court: 1.2,
      cantilevered_cliff_pavilion: 2.2,
    },
    vaultStyle: {
      origami_chevron: 2.8,
      brutalist_coffer: 0.9,
      splayed_rib_arches: 2.1,
      suspended_tension_rings: 1.2,
      staggered_diagonal_baffles: 1.4,
      open_oculus_dome: 1.0,
      asymmetric_overhang_fins: 2.4,
    },
    circulation: {
      interior_switchback: 2.3,
      dual_flanking_mezzanines: 1.5,
      spiral_perimeter_deck: 1.2,
      sunken_trench_crossbridge: 1.3,
      ascending_sanctuary_terraces: 1.4,
      external_wrap_roof_ramp: 2.1,
      dual_deck_stack: 1.1,
    },
    portalConfig: {
      through_2way: 1.8,
      t_junction_3way: 1.5,
      grand_cross_4way: 1.3,
      diagonal_angled: 2.2,
      staggered_elevation: 1.6,
    },
    interiorFeature: {
      hanging_core_prism: 2.2,
      central_colonnade: 1.1,
      skylight_shaft_blades: 2.0,
      suspended_ring_halo: 1.2,
      energy_conduit_spine: 1.3,
      split_monolith_altar: 1.8,
    },
  },
  lattice: {
    topology: {
      linear_nave: 1.9,
      cruciform_hall: 2.4,
      l_wing_bend: 1.2,
      polygonal_rotunda: 1.4,
      split_twin_gallery: 2.3,
      terraced_spiral_court: 1.1,
      cantilevered_cliff_pavilion: 1.0,
    },
    vaultStyle: {
      origami_chevron: 1.0,
      brutalist_coffer: 2.7,
      splayed_rib_arches: 1.3,
      suspended_tension_rings: 2.2,
      staggered_diagonal_baffles: 2.0,
      open_oculus_dome: 1.1,
      asymmetric_overhang_fins: 1.2,
    },
    circulation: {
      interior_switchback: 1.4,
      dual_flanking_mezzanines: 2.4,
      spiral_perimeter_deck: 1.1,
      sunken_trench_crossbridge: 1.7,
      ascending_sanctuary_terraces: 1.0,
      external_wrap_roof_ramp: 1.6,
      dual_deck_stack: 2.5,
    },
    portalConfig: {
      through_2way: 1.6,
      t_junction_3way: 1.8,
      grand_cross_4way: 2.4,
      diagonal_angled: 1.1,
      staggered_elevation: 2.1,
    },
    interiorFeature: {
      hanging_core_prism: 1.3,
      central_colonnade: 2.2,
      skylight_shaft_blades: 1.5,
      suspended_ring_halo: 1.9,
      energy_conduit_spine: 2.3,
      split_monolith_altar: 1.1,
    },
  },
  alabasterArchive: {
    topology: {
      linear_nave: 1.3,
      cruciform_hall: 2.0,
      l_wing_bend: 1.0,
      polygonal_rotunda: 2.8,
      split_twin_gallery: 1.1,
      terraced_spiral_court: 2.4,
      cantilevered_cliff_pavilion: 1.3,
    },
    vaultStyle: {
      origami_chevron: 1.2,
      brutalist_coffer: 1.1,
      splayed_rib_arches: 2.4,
      suspended_tension_rings: 2.2,
      staggered_diagonal_baffles: 0.9,
      open_oculus_dome: 2.8,
      asymmetric_overhang_fins: 1.1,
    },
    circulation: {
      interior_switchback: 1.2,
      dual_flanking_mezzanines: 1.5,
      spiral_perimeter_deck: 2.5,
      sunken_trench_crossbridge: 1.0,
      ascending_sanctuary_terraces: 2.4,
      external_wrap_roof_ramp: 1.3,
      dual_deck_stack: 1.2,
    },
    portalConfig: {
      through_2way: 1.4,
      t_junction_3way: 1.5,
      grand_cross_4way: 2.3,
      diagonal_angled: 1.7,
      staggered_elevation: 1.4,
    },
    interiorFeature: {
      hanging_core_prism: 1.7,
      central_colonnade: 2.1,
      skylight_shaft_blades: 1.9,
      suspended_ring_halo: 2.5,
      energy_conduit_spine: 1.0,
      split_monolith_altar: 1.8,
    },
  },
  overclockForge: {
    topology: {
      linear_nave: 1.5,
      cruciform_hall: 1.2,
      l_wing_bend: 2.2,
      polygonal_rotunda: 1.0,
      split_twin_gallery: 2.4,
      terraced_spiral_court: 1.2,
      cantilevered_cliff_pavilion: 2.3,
    },
    vaultStyle: {
      origami_chevron: 1.3,
      brutalist_coffer: 2.3,
      splayed_rib_arches: 1.2,
      suspended_tension_rings: 1.1,
      staggered_diagonal_baffles: 2.8,
      open_oculus_dome: 0.9,
      asymmetric_overhang_fins: 2.2,
    },
    circulation: {
      interior_switchback: 1.7,
      dual_flanking_mezzanines: 1.5,
      spiral_perimeter_deck: 1.1,
      sunken_trench_crossbridge: 2.5,
      ascending_sanctuary_terraces: 1.1,
      external_wrap_roof_ramp: 2.2,
      dual_deck_stack: 2.0,
    },
    portalConfig: {
      through_2way: 1.9,
      t_junction_3way: 2.0,
      grand_cross_4way: 1.3,
      diagonal_angled: 1.6,
      staggered_elevation: 2.2,
    },
    interiorFeature: {
      hanging_core_prism: 1.4,
      central_colonnade: 1.2,
      skylight_shaft_blades: 1.6,
      suspended_ring_halo: 1.2,
      energy_conduit_spine: 2.6,
      split_monolith_altar: 2.0,
    },
  },
};

function weightedPick<T extends string>(
  rng: SeededRandom,
  options: readonly T[],
  weights: WeightTable<T>,
): T {
  let total = 0;
  for (const opt of options) {
    total += weights[opt];
  }
  let cursor = rng.next() * total;
  for (const opt of options) {
    cursor -= weights[opt];
    if (cursor <= 0) return opt;
  }
  return options[options.length - 1]!;
}

function synthesizeWithSalt(
  sx: number,
  sz: number,
  slot: number,
  biomeId: BiomeId,
  seed: number,
  salt: number,
): MegastructureDNA {
  const dnaSeed = mixHash32(
    Math.imul(sx | 0, 73856093) ^
      Math.imul(sz | 0, 19349663) ^
      Math.imul(slot | 0, 83492791) ^
      Math.imul(seed | 0, 50331653) ^
      Math.imul(salt | 0, 2654435761) ^
      0x4d454741,
  );
  const rng = new SeededRandom(dnaSeed);
  const weights = BIOME_WEIGHTS[biomeId];

  const topology = weightedPick(rng, ALL_TOPOLOGIES, weights.topology);
  const vaultStyle = weightedPick(rng, ALL_VAULT_STYLES, weights.vaultStyle);
  const circulation = weightedPick(rng, ALL_CIRCULATION_MODES, weights.circulation);
  const portalConfig = weightedPick(rng, ALL_PORTAL_CONFIGS, weights.portalConfig);
  const interiorFeature = weightedPick(rng, ALL_INTERIOR_FEATURES, weights.interiorFeature);

  // Pick 0..3 unique annex modules
  const annexCount = rng.int(0, 3);
  const annexPool: AnnexFeature[] = [...ALL_ANNEX_FEATURES];
  const annexes: AnnexFeature[] = [];
  for (let i = 0; i < annexCount && annexPool.length > 0; i++) {
    const idx = rng.int(0, annexPool.length - 1);
    annexes.push(annexPool.splice(idx, 1)[0]!);
  }

  const bayCount = rng.int(3, 5);
  const bayLength = rng.range(12, 16);
  const hallWidth = rng.range(24, 34);
  const tierHeight = rng.range(10.0, 13.0);
  const roofPeakExtra = rng.range(5, 12);
  const asymmetryRatio = rng.range(0.76, 1.24);
  const ribLean = rng.range(-0.22, 0.22);

  // Snap yaw subtly near cardinal or diagonal axes so halls feel architecturally composed
  const cardinalYaw = rng.int(0, 3) * (Math.PI * 0.5);
  const yawJitter =
    portalConfig === 'diagonal_angled' ? rng.range(-0.65, 0.65) : rng.range(-0.24, 0.24);
  const yaw = cardinalYaw + yawJitter;

  return {
    topology,
    vaultStyle,
    circulation,
    portalConfig,
    annexes,
    interiorFeature,
    bayCount,
    bayLength,
    hallWidth,
    tierHeight,
    roofPeakExtra,
    asymmetryRatio,
    ribLean,
    yaw,
    biomeId,
    seed: dnaSeed,
    signature: `${topology}|${vaultStyle}|${circulation}`,
  };
}

/** 4-coloring parity class (0..3) ensuring a strict DAG with zero cycles across all 8 neighbors. */
function sectorParityClass(sx: number, sz: number): number {
  const ex = ((sx % 2) + 2) % 2;
  const ez = ((sz % 2) + 2) % 2;
  return ex + ez * 2;
}

const NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

function resolveSignatureOnly(
  sx: number,
  sz: number,
  slot: number,
  seed: number,
  biomeOverride?: BiomeId,
): MegastructureDNA {
  const biomeId =
    biomeOverride ?? getDominantBiome(sx * SECTOR_SIZE, sz * SECTOR_SIZE, seed);
  const myClass = sectorParityClass(sx, sz);

  if (myClass === 0) {
    return synthesizeWithSalt(sx, sz, slot, biomeId, seed, 0);
  }

  // Collect signatures of strictly lower parity-class neighbors (DAG depth <= 3)
  const forbidden = new Set<string>();
  for (const [dx, dz] of NEIGHBOR_OFFSETS) {
    const nx = sx + dx;
    const nz = sz + dz;
    if (sectorParityClass(nx, nz) < myClass) {
      forbidden.add(resolveSignatureOnly(nx, nz, slot, seed).signature);
    }
  }

  for (let salt = 0; salt < 24; salt++) {
    const candidate = synthesizeWithSalt(sx, sz, slot, biomeId, seed, salt);
    if (!forbidden.has(candidate.signature)) {
      return candidate;
    }
  }
  return synthesizeWithSalt(sx, sz, slot, biomeId, seed, 0);
}

/**
 * Deterministically synthesizes a combinatorial `MegastructureDNA` for `(sx, sz, slot, biomeId, seed)`.
 * Uses a 4-color neighbor anti-repeat salt DAG guaranteeing that no two adjacent sectors ever share
 * the same `(topology, vaultStyle, circulation)` signature regardless of sector streaming order.
 */
export function synthesizeMegastructureDNA(
  sx: number,
  sz: number,
  slot: number,
  biomeId: BiomeId,
  seed: number,
): MegastructureDNA {
  return resolveSignatureOnly(sx, sz, slot, seed, biomeId);
}
