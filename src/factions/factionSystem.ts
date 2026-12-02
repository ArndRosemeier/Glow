import { PALETTE_BASE, type RgbTuple } from '../geometry/index.ts';
import type { BiomeId } from '../world/sectorTypes.ts';
import {
  FACTION_IDENTITIES,
  getCoalitionStandingsForAllegiance,
  getProtectedFactionsForAllegiance,
  isCoalitionAlly,
  isCoalitionEnemy,
} from './coalitions.ts';

export type FactionId = 'architects' | 'reclaimers' | 'weavers' | 'archivists';
export type FactionRole = 'builder' | 'destroyer';
export type FactionStance = 'hostile' | 'neutral' | 'allied';
export type FactionStructureBlueprintId =
  | 'cyan_relay_dome'
  | 'amber_collector_pylon'
  | 'violet_fractal_cluster'
  | 'gold_ring_obelisk';

export const ALL_FACTION_IDS: readonly FactionId[] = [
  'architects',
  'reclaimers',
  'weavers',
  'archivists',
];

export const DEFAULT_ALLEGIANCE_FACTION: FactionId = 'weavers';

/** Validates any unknown input into a canonical FactionId, defaulting to `'weavers'`. */
export function sanitizeFactionId(
  raw: unknown,
  fallback: FactionId = DEFAULT_ALLEGIANCE_FACTION,
): FactionId {
  switch (raw) {
    case 'architects':
    case 'reclaimers':
    case 'weavers':
    case 'archivists':
      return raw;
    default:
      return fallback;
  }
}

export const HOSTILE_THRESHOLD = -25;
export const ALLIED_THRESHOLD = 35;
export const COALITION_ENEMY_STANDING_CAP = -30;

/** Morphing form blueprint gifted by each faction upon reaching Allied standing (+35). */
export const FACTION_FORM_GIFTS: Readonly<
  Record<FactionId, 'hover_prism' | 'delta_wing' | 'siege_monolith'>
> = Object.freeze({
  weavers: 'hover_prism',
  archivists: 'delta_wing',
  architects: 'siege_monolith',
  reclaimers: 'siege_monolith',
});

export interface FactionDefinition {
  readonly id: FactionId;
  readonly displayName: string;
  readonly shortCode: 'ARC' | 'REC' | 'WVR' | 'ARV';
  readonly glyph: string;
  readonly glowColor: RgbTuple;
  readonly glowHex: number;
  readonly cssColor: string;
  readonly baseColor: RgbTuple;
  readonly homeBiome: BiomeId;
  readonly rival: FactionId;
  readonly role: FactionRole;
  readonly blueprintId: FactionStructureBlueprintId;
  readonly blueprintLabel: string;
}

export const FACTION_DEFINITIONS: Readonly<Record<FactionId, FactionDefinition>> = {
  architects: {
    id: 'architects',
    displayName: 'The Architects',
    shortCode: 'ARC',
    glyph: FACTION_IDENTITIES.architects.glyph,
    glowColor: FACTION_IDENTITIES.architects.primaryRgb,
    glowHex: 0x9b6bff,
    cssColor: FACTION_IDENTITIES.architects.primaryHex,
    baseColor: PALETTE_BASE.obsidian,
    homeBiome: 'lattice',
    rival: 'weavers',
    role: 'builder',
    blueprintId: 'cyan_relay_dome',
    blueprintLabel: 'RELAY DOME',
  },
  reclaimers: {
    id: 'reclaimers',
    displayName: 'The Reclaimers',
    shortCode: 'REC',
    glyph: FACTION_IDENTITIES.reclaimers.glyph,
    glowColor: FACTION_IDENTITIES.reclaimers.primaryRgb,
    glowHex: 0xff5a2a,
    cssColor: FACTION_IDENTITIES.reclaimers.primaryHex,
    baseColor: PALETTE_BASE.charcoal,
    homeBiome: 'overclockForge',
    rival: 'archivists',
    role: 'destroyer',
    blueprintId: 'amber_collector_pylon',
    blueprintLabel: 'COLLECTOR PYLON',
  },
  weavers: {
    id: 'weavers',
    displayName: 'The Weavers',
    shortCode: 'WVR',
    glyph: FACTION_IDENTITIES.weavers.glyph,
    glowColor: FACTION_IDENTITIES.weavers.primaryRgb,
    glowHex: 0x2ee6ff,
    cssColor: FACTION_IDENTITIES.weavers.primaryHex,
    baseColor: PALETTE_BASE.slate,
    homeBiome: 'origamiReach',
    rival: 'architects',
    role: 'builder',
    blueprintId: 'violet_fractal_cluster',
    blueprintLabel: 'FRACTAL CLUSTER',
  },
  archivists: {
    id: 'archivists',
    displayName: 'The Archivists',
    shortCode: 'ARV',
    glyph: FACTION_IDENTITIES.archivists.glyph,
    glowColor: FACTION_IDENTITIES.archivists.primaryRgb,
    glowHex: 0xf5d061,
    cssColor: FACTION_IDENTITIES.archivists.primaryHex,
    baseColor: PALETTE_BASE.alabaster,
    homeBiome: 'alabasterArchive',
    rival: 'reclaimers',
    role: 'builder',
    blueprintId: 'gold_ring_obelisk',
    blueprintLabel: 'RING OBELISK',
  },
};

const BIOME_FACTION_MAP: Readonly<Record<BiomeId, FactionId>> = {
  lattice: 'architects',
  overclockForge: 'reclaimers',
  origamiReach: 'weavers',
  alabasterArchive: 'archivists',
};

/** Maps a biome's native procedural architecture to its owning faction. */
export function biomeToOwnerFaction(biomeId: BiomeId | string): FactionId {
  return (BIOME_FACTION_MAP as Record<string, FactionId>)[biomeId] ?? 'architects';
}

/**
 * Selects a competing faction different from the parcel's original biome owner
 * so cleared space is reclaimed by visibly distinct faction architecture.
 */
export function pickCompetingFaction(originalBiomeId: BiomeId | string, seed: number): FactionId {
  const nativeFaction = biomeToOwnerFaction(originalBiomeId);
  const candidates = ALL_FACTION_IDS.filter((id) => id !== nativeFaction);
  const idx = Math.abs(Math.floor(seed)) % candidates.length;
  return candidates[idx]!;
}

/** Computes diplomatic stance from a numeric standing value in [-100, +100]. */
export function computeFactionStance(standing: number): FactionStance {
  if (standing <= HOSTILE_THRESHOLD) return 'hostile';
  if (standing >= ALLIED_THRESHOLD) return 'allied';
  return 'neutral';
}

export interface FactionStanceChangeEvent {
  readonly factionId: FactionId;
  readonly previousStance: FactionStance;
  readonly stance: FactionStance;
  readonly standing: number;
}

export interface FactionStandingEntry {
  readonly factionId: FactionId;
  readonly shortCode: FactionDefinition['shortCode'];
  readonly displayName: string;
  readonly cssColor: string;
  readonly standing: number;
  readonly stance: FactionStance;
}

/**
 * Live gameplay bonuses unlocked by reaching Allied (+35) standing with each Glow faction:
 * - Architects (ARC / Lattice): `-22%` Beam energy drain (`beamEnergyDiscount = 0.22`)
 * - Weavers (WVR / Origami Reach): `+25%` Boost & energy regeneration (`boostEnergyRegenBonus = 0.25`)
 * - Reclaimers (REC / Overclock Forge): `+18%` weapon damage & `-18%` Seismic reload (`weaponDamageBonus = 0.18`, `seismicReloadDiscount = 0.18`)
 * - Archivists (ARV / Alabaster Archive): `+12%` Vector Cycle top speed & `1.8x` Grid Heat cooldown (`cycleTopSpeedBonus = 0.12`, `heatCooldownMultiplier = 1.8`)
 */
export interface AlliedFactionPerks {
  readonly activeAllies: FactionId[];
  readonly beamEnergyDiscount: number;
  readonly boostEnergyRegenBonus: number;
  readonly weaponDamageBonus: number;
  readonly seismicReloadDiscount: number;
  readonly cycleTopSpeedBonus: number;
  readonly heatCooldownMultiplier: number;
  readonly perkLabels: string[];
}

export type FactionStandingsSource =
  | Readonly<Partial<Record<FactionId, number>>>
  | ReadonlyMap<FactionId, number>;

/** Pure helper computing active Allied faction perks from any standing map or record. */
export function computeAlliedFactionPerks(standings: FactionStandingsSource): AlliedFactionPerks {
  const readStanding = (id: FactionId): number => {
    const val = standings instanceof Map ? standings.get(id) : (standings as Record<string, number | undefined>)[id];
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  };

  const activeAllies: FactionId[] = [];
  const perkLabels: string[] = [];

  for (const id of ALL_FACTION_IDS) {
    if (computeFactionStance(readStanding(id)) === 'allied') {
      activeAllies.push(id);
    }
  }

  const hasArchitects = activeAllies.includes('architects');
  const hasWeavers = activeAllies.includes('weavers');
  const hasReclaimers = activeAllies.includes('reclaimers');
  const hasArchivists = activeAllies.includes('archivists');

  if (hasArchitects) perkLabels.push('ARC: -22% BEAM E');
  if (hasWeavers) perkLabels.push('WVR: +25% E REGEN');
  if (hasReclaimers) perkLabels.push('REC: +18% DMG / -18% SEISMIC');
  if (hasArchivists) perkLabels.push('ARV: +12% SPD / 1.8x COOL');

  return {
    activeAllies,
    beamEnergyDiscount: hasArchitects ? 0.22 : 0,
    boostEnergyRegenBonus: hasWeavers ? 0.25 : 0,
    weaponDamageBonus: hasReclaimers ? 0.18 : 0,
    seismicReloadDiscount: hasReclaimers ? 0.18 : 0,
    cycleTopSpeedBonus: hasArchivists ? 0.12 : 0,
    heatCooldownMultiplier: hasArchivists ? 1.8 : 1.0,
    perkLabels,
  };
}

export interface FactionSystemOptions {
  onStanceChange?: (event: FactionStanceChangeEvent) => void;
}

function clampStanding(value: number): number {
  return Math.max(-100, Math.min(100, Math.round(value)));
}

/**
 * Tracks live player diplomatic standing (-100..+100) and stance across all 4 Glow factions,
 * including rival ripple effects when structures or autonomous actors are destroyed.
 */
export class FactionSystem {
  private readonly standings = new Map<FactionId, number>();
  private readonly onStanceChange?: (event: FactionStanceChangeEvent) => void;
  private allegiance: FactionId = DEFAULT_ALLEGIANCE_FACTION;
  private allegianceDeclared = false;
  private parcelsTransformed = 0;

  constructor(options: FactionSystemOptions = {}) {
    this.onStanceChange = options.onStanceChange;
    this.reset();
  }

  /**
   * Declares the player's allied faction allegiance and initializes permanent 2v2 coalition
   * standings (`home: +60`, `coalitionAlly: +45`, both opposing coalition enemies: `-55`).
   */
  setAllegiance(factionId: FactionId): void {
    const next = sanitizeFactionId(factionId, DEFAULT_ALLEGIANCE_FACTION);
    this.allegiance = next;
    this.allegianceDeclared = true;
    const initial = getCoalitionStandingsForAllegiance(next);
    for (const id of ALL_FACTION_IDS) {
      this.standings.set(id, initial[id]);
    }
  }

  /** Returns the player's currently declared allegiance faction (defaults to `'weavers'`). */
  getAllegiance(): FactionId {
    return this.allegiance;
  }

  /** Returns both factions protected from friendly fire (`[homeFaction, coalitionAlly]`). */
  getProtectedFactions(): readonly [FactionId, FactionId] {
    return getProtectedFactionsForAllegiance(this.allegiance);
  }

  private clampForCoalition(factionId: FactionId, raw: number): number {
    const clamped = clampStanding(raw);
    if (!this.allegianceDeclared) return clamped;
    if (isCoalitionAlly(factionId, this.allegiance)) {
      return Math.max(ALLIED_THRESHOLD, clamped);
    }
    if (isCoalitionEnemy(factionId, this.allegiance)) {
      return Math.min(COALITION_ENEMY_STANDING_CAP, clamped);
    }
    return clamped;
  }

  getStanding(factionId: FactionId): number {
    return this.standings.get(factionId) ?? 0;
  }

  getStance(factionId: FactionId): FactionStance {
    if (this.allegianceDeclared) {
      if (isCoalitionAlly(factionId, this.allegiance)) return 'allied';
      if (isCoalitionEnemy(factionId, this.allegiance)) return 'hostile';
    }
    return computeFactionStance(this.getStanding(factionId));
  }

  isHostile(factionId: FactionId): boolean {
    return this.getStance(factionId) === 'hostile';
  }

  getParcelsTransformedCount(): number {
    return this.parcelsTransformed;
  }

  getHostileFactions(): FactionId[] {
    return ALL_FACTION_IDS.filter((id) => this.getStance(id) === 'hostile');
  }

  getAlliedFactions(): FactionId[] {
    return ALL_FACTION_IDS.filter((id) => this.getStance(id) === 'allied');
  }

  /** Returns live gameplay perks unlocked by currently Allied (+35) factions. */
  getAlliedPerks(): AlliedFactionPerks {
    return computeAlliedFactionPerks(this.standings);
  }

  getAllStandings(): FactionStandingEntry[] {
    return ALL_FACTION_IDS.map((factionId) => {
      const def = FACTION_DEFINITIONS[factionId];
      const standing = this.getStanding(factionId);
      return {
        factionId,
        shortCode: def.shortCode,
        displayName: def.displayName,
        cssColor: def.cssColor,
        standing,
        stance: this.getStance(factionId),
      };
    });
  }

  adjustStanding(
    factionId: FactionId,
    delta: number,
    _reason?: string,
  ): FactionStanceChangeEvent | null {
    if (!Number.isFinite(delta) || delta === 0) return null;
    const prevStanding = this.getStanding(factionId);
    const previousStance = this.getStance(factionId);
    const nextStanding = this.clampForCoalition(factionId, prevStanding + delta);
    this.standings.set(factionId, nextStanding);

    const stance = this.getStance(factionId);
    if (stance !== previousStance) {
      const event: FactionStanceChangeEvent = {
        factionId,
        previousStance,
        stance,
        standing: nextStanding,
      };
      this.onStanceChange?.(event);
      return event;
    }
    return null;
  }

  /** Player demolished a faction structure: owner -14, rival +6. */
  recordStructureDestroyed(ownerFaction: FactionId): void {
    const rival = FACTION_DEFINITIONS[ownerFaction].rival;
    this.adjustStanding(ownerFaction, -14);
    this.adjustStanding(rival, 6);
  }

  /** Player destroyed a faction actor: owner -22, rival +10. */
  recordActorDestroyed(ownerFaction: FactionId): void {
    const rival = FACTION_DEFINITIONS[ownerFaction].rival;
    this.adjustStanding(ownerFaction, -22);
    this.adjustStanding(rival, 10);
  }

  /**
   * A builder faction successfully erected new architecture on a cleared parcel.
   * Autonomous background builds default to `rewardStanding = 0`; only player-assisted
   * (overcharged) builds pass a positive standing bonus.
   */
  recordParcelTransformed(builderFaction: FactionId, rewardStanding = 0): void {
    this.parcelsTransformed++;
    if (rewardStanding !== 0) {
      this.adjustStanding(builderFaction, rewardStanding);
    }
  }

  exportStandingsMap(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const id of ALL_FACTION_IDS) {
      out[id] = this.getStanding(id);
    }
    return out;
  }

  restoreStandings(standings: Readonly<Record<string, number>>): void {
    for (const id of ALL_FACTION_IDS) {
      const raw = standings[id];
      const val = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
      this.standings.set(id, this.clampForCoalition(id, val));
    }
  }

  reset(): void {
    if (this.allegianceDeclared) {
      const initial = getCoalitionStandingsForAllegiance(this.allegiance);
      for (const id of ALL_FACTION_IDS) {
        this.standings.set(id, initial[id]);
      }
    } else {
      for (const id of ALL_FACTION_IDS) {
        this.standings.set(id, 0);
      }
    }
    this.parcelsTransformed = 0;
  }
}
