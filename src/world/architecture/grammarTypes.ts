import type { BiomeId } from '../sectorTypes.ts';

/** 7 primary spatial floorplan topologies. */
export type MegastructureTopology =
  | 'linear_nave'
  | 'cruciform_hall'
  | 'l_wing_bend'
  | 'polygonal_rotunda'
  | 'split_twin_gallery'
  | 'terraced_spiral_court'
  | 'cantilevered_cliff_pavilion';

/** 7 distinct overhead vault & roof structural styles. */
export type VaultStyle =
  | 'origami_chevron'
  | 'brutalist_coffer'
  | 'splayed_rib_arches'
  | 'suspended_tension_rings'
  | 'staggered_diagonal_baffles'
  | 'open_oculus_dome'
  | 'asymmetric_overhang_fins';

/** 7 multi-level interior/exterior vertical circulation layouts. */
export type CirculationMode =
  | 'interior_switchback'
  | 'dual_flanking_mezzanines'
  | 'spiral_perimeter_deck'
  | 'sunken_trench_crossbridge'
  | 'ascending_sanctuary_terraces'
  | 'external_wrap_roof_ramp'
  | 'dual_deck_stack';

/** 5 drive-through portal entry configurations. */
export type PortalConfig =
  | 'through_2way'
  | 't_junction_3way'
  | 'grand_cross_4way'
  | 'diagonal_angled'
  | 'staggered_elevation';

/** 6 optional exterior architectural annex modules (0..3 selected per structure). */
export type AnnexFeature =
  | 'side_alcove_bay'
  | 'cantilevered_overlook'
  | 'buttress_colonnade'
  | 'broken_half_vault'
  | 'secondary_tower_shaft'
  | 'underpass_apron';

/** 6 signature interior centerpiece architectural features. */
export type InteriorFeature =
  | 'hanging_core_prism'
  | 'central_colonnade'
  | 'skylight_shaft_blades'
  | 'suspended_ring_halo'
  | 'energy_conduit_spine'
  | 'split_monolith_altar';

export const ALL_TOPOLOGIES: readonly MegastructureTopology[] = [
  'linear_nave',
  'cruciform_hall',
  'l_wing_bend',
  'polygonal_rotunda',
  'split_twin_gallery',
  'terraced_spiral_court',
  'cantilevered_cliff_pavilion',
];

export const ALL_VAULT_STYLES: readonly VaultStyle[] = [
  'origami_chevron',
  'brutalist_coffer',
  'splayed_rib_arches',
  'suspended_tension_rings',
  'staggered_diagonal_baffles',
  'open_oculus_dome',
  'asymmetric_overhang_fins',
];

export const ALL_CIRCULATION_MODES: readonly CirculationMode[] = [
  'interior_switchback',
  'dual_flanking_mezzanines',
  'spiral_perimeter_deck',
  'sunken_trench_crossbridge',
  'ascending_sanctuary_terraces',
  'external_wrap_roof_ramp',
  'dual_deck_stack',
];

export const ALL_PORTAL_CONFIGS: readonly PortalConfig[] = [
  'through_2way',
  't_junction_3way',
  'grand_cross_4way',
  'diagonal_angled',
  'staggered_elevation',
];

export const ALL_ANNEX_FEATURES: readonly AnnexFeature[] = [
  'side_alcove_bay',
  'cantilevered_overlook',
  'buttress_colonnade',
  'broken_half_vault',
  'secondary_tower_shaft',
  'underpass_apron',
];

export const ALL_INTERIOR_FEATURES: readonly InteriorFeature[] = [
  'hanging_core_prism',
  'central_colonnade',
  'skylight_shaft_blades',
  'suspended_ring_halo',
  'energy_conduit_spine',
  'split_monolith_altar',
];

export const TOPOLOGY_LABELS: Readonly<Record<MegastructureTopology, string>> = {
  linear_nave: 'FOLDED NAVE',
  cruciform_hall: 'CRUCIFORM HALL',
  l_wing_bend: 'WING BEND HALL',
  polygonal_rotunda: 'HEX ROTUNDA',
  split_twin_gallery: 'TWIN GALLERY',
  terraced_spiral_court: 'SPIRAL COURT',
  cantilevered_cliff_pavilion: 'CLIFF PAVILION',
};

export const VAULT_STYLE_LABELS: Readonly<Record<VaultStyle, string>> = {
  origami_chevron: 'ORIGAMI CHEVRON',
  brutalist_coffer: 'BRUTALIST COFFER',
  splayed_rib_arches: 'SPLAYED RIB ARCHES',
  suspended_tension_rings: 'TENSION RINGS',
  staggered_diagonal_baffles: 'DIAGONAL BAFFLES',
  open_oculus_dome: 'OCULUS DOME',
  asymmetric_overhang_fins: 'OVERHANG FINS',
};

export const CIRCULATION_LABELS: Readonly<Record<CirculationMode, string>> = {
  interior_switchback: 'SWITCHBACK RAMP',
  dual_flanking_mezzanines: 'DUAL MEZZANINES',
  spiral_perimeter_deck: 'PERIMETER DECK',
  sunken_trench_crossbridge: 'CROSSBRIDGE',
  ascending_sanctuary_terraces: 'SANCTUARY TERRACES',
  external_wrap_roof_ramp: 'WRAP ROOF RAMP',
  dual_deck_stack: 'DUAL DECK STACK',
};

/** Full deterministic combinatorial genome for a procedural enterable megastructure. */
export interface MegastructureDNA {
  readonly topology: MegastructureTopology;
  readonly vaultStyle: VaultStyle;
  readonly circulation: CirculationMode;
  readonly portalConfig: PortalConfig;
  readonly annexes: readonly AnnexFeature[];
  readonly interiorFeature: InteriorFeature;
  /** Number of longitudinal structural bays (3..5). */
  readonly bayCount: number;
  /** Length per bay in meters (12..16). */
  readonly bayLength: number;
  /** Clear interior hall width in meters (24..34). */
  readonly hallWidth: number;
  /** Floor-to-mezzanine vertical tier height in meters (10.0..13.0). */
  readonly tierHeight: number;
  /** Extra overhead soaring vault peak height in meters (5..12). */
  readonly roofPeakExtra: number;
  /** Left/right structural asymmetry ratio (0.76..1.24). */
  readonly asymmetryRatio: number;
  /** Vault rib lean factor (-0.22..+0.22). */
  readonly ribLean: number;
  /** World-space yaw orientation in radians. */
  readonly yaw: number;
  readonly biomeId: BiomeId;
  readonly seed: number;
  /** Canonical `(topology, vaultStyle, circulation)` anti-repeat triple signature. */
  readonly signature: string;
}

/** World-space drive-through portal entry anchor pointing inward along the portal centerline. */
export interface PortalEntry {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
}

/** Inspectable compiled megastructure metadata stored on each sector and synced to maps. */
export interface MegastructureMeta {
  readonly id: string;
  readonly sx: number;
  readonly sz: number;
  readonly center: readonly [number, number, number];
  readonly radius: number;
  readonly biomeId: BiomeId;
  readonly dna: MegastructureDNA;
  readonly portalEntries: readonly PortalEntry[];
  /** Deterministic initial buildStage (1..4) when first streamed in. */
  readonly initialStage: 1 | 2 | 3 | 4;
  /** Current live completed buildStage (1..4). */
  currentStage: 1 | 2 | 3 | 4;
  /** Adopting Builder faction when a different faction advances stages on this megastructure. */
  hybridFactionId?: 'architects' | 'reclaimers' | 'weavers' | 'archivists';
  /** Number of live cross-faction grafted additions mounted onto this megastructure. */
  graftCount: number;
}

export const BIOME_SHORT_CODES: Readonly<Record<BiomeId, string>> = {
  origamiReach: 'WVR',
  lattice: 'ARC',
  alabasterArchive: 'ARV',
  overclockForge: 'RCL',
};

export function formatMegastructureLabel(dna: MegastructureDNA): string {
  return `${TOPOLOGY_LABELS[dna.topology]} · ${BIOME_SHORT_CODES[dna.biomeId]}`;
}
