import type { BiomeId } from '../world/sectorTypes.ts';
import type { FactionId } from './factionSystem.ts';

export type CoalitionId = 'harmonic_pact' | 'iron_concord';
export type GridQuadrant = 'NW' | 'NE' | 'SW' | 'SE';

export interface FactionIdentity {
  readonly id: FactionId;
  readonly name: string;
  readonly shortCode: string;
  readonly coalitionId: CoalitionId;
  readonly coalitionName: string;
  readonly allyFactionId: FactionId;
  readonly enemyFactionIds: readonly [FactionId, FactionId];
  readonly homeBiomeId: BiomeId;
  readonly quadrant: GridQuadrant;
  readonly glyph: string;
  readonly primaryHex: string;
  readonly primaryRgb: readonly [number, number, number];
  readonly doctrineTitle: string;
  readonly summary: string;
}

export interface DiplomacyPreview {
  readonly homeLine: string;
  readonly allyLine: string;
  readonly enemyLine: string;
  readonly coalitionLabel: string;
}

const STANDING_HOME = 60;
const STANDING_ALLY = 45;
const STANDING_ENEMY = -55;

function hexToNormalizedRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return Object.freeze([r, g, b] as const);
}

export const COALITION_MEMBERS: Readonly<Record<CoalitionId, readonly [FactionId, FactionId]>> =
  Object.freeze({
    harmonic_pact: Object.freeze(['weavers', 'archivists'] as const),
    iron_concord: Object.freeze(['architects', 'reclaimers'] as const),
  });

const HARMONIC_ENEMIES: readonly [FactionId, FactionId] = Object.freeze([
  'architects',
  'reclaimers',
] as const);

const IRON_ENEMIES: readonly [FactionId, FactionId] = Object.freeze([
  'weavers',
  'archivists',
] as const);

export const FACTION_IDENTITIES: Readonly<Record<FactionId, FactionIdentity>> = Object.freeze({
  weavers: Object.freeze({
    id: 'weavers',
    name: 'WEAVERS',
    shortCode: 'WVR',
    coalitionId: 'harmonic_pact',
    coalitionName: 'HARMONIC PACT',
    allyFactionId: 'archivists',
    enemyFactionIds: HARMONIC_ENEMIES,
    homeBiomeId: 'origamiReach',
    quadrant: 'NW',
    glyph: '◇',
    primaryHex: '#2ee6ff',
    primaryRgb: hexToNormalizedRgb('#2ee6ff'),
    doctrineTitle: 'VELOCITY & LIGHTCRAFT',
    summary: 'High-velocity prism riders weaving silk-light ribbons across Origami Reach.',
  }),
  architects: Object.freeze({
    id: 'architects',
    name: 'ARCHITECTS',
    shortCode: 'ARC',
    coalitionId: 'iron_concord',
    coalitionName: 'IRON CONCORD',
    allyFactionId: 'reclaimers',
    enemyFactionIds: IRON_ENEMIES,
    homeBiomeId: 'lattice',
    quadrant: 'NE',
    glyph: '▣',
    primaryHex: '#9b6bff',
    primaryRgb: hexToNormalizedRgb('#9b6bff'),
    doctrineTitle: 'TACTICAL LOCK & PRECISION',
    summary: 'Precision lattice tacticians locking sightlines with disciplined geometry.',
  }),
  reclaimers: Object.freeze({
    id: 'reclaimers',
    name: 'RECLAIMERS',
    shortCode: 'REC',
    coalitionId: 'iron_concord',
    coalitionName: 'IRON CONCORD',
    allyFactionId: 'architects',
    enemyFactionIds: IRON_ENEMIES,
    homeBiomeId: 'overclockForge',
    quadrant: 'SW',
    glyph: '▲',
    primaryHex: '#ff5a2a',
    primaryRgb: hexToNormalizedRgb('#ff5a2a'),
    doctrineTitle: 'HEAVY ORDNANCE & SIEGE',
    summary: 'Relentless siege breakers hammering frontlines with heavy forge ordnance.',
  }),
  archivists: Object.freeze({
    id: 'archivists',
    name: 'ARCHIVISTS',
    shortCode: 'ARV',
    coalitionId: 'harmonic_pact',
    coalitionName: 'HARMONIC PACT',
    allyFactionId: 'weavers',
    enemyFactionIds: HARMONIC_ENEMIES,
    homeBiomeId: 'alabasterArchive',
    quadrant: 'SE',
    glyph: '◎',
    primaryHex: '#f5d061',
    primaryRgb: hexToNormalizedRgb('#f5d061'),
    doctrineTitle: 'RESONANCE & SHIELDS',
    summary: 'Resonant shieldkeepers preserving ancient vaults with harmonic ward arrays.',
  }),
});

/** Returns the canonical 1-to-1 locked identity descriptor for a faction. */
export function getFactionIdentity(id: FactionId): FactionIdentity {
  return FACTION_IDENTITIES[id];
}

/** Returns the permanent 2v2 coalition partner of the given faction. */
export function getCoalitionAlly(id: FactionId): FactionId {
  return FACTION_IDENTITIES[id].allyFactionId;
}

/** Returns the two opposing coalition enemies of the given faction. */
export function getCoalitionEnemies(id: FactionId): readonly [FactionId, FactionId] {
  return FACTION_IDENTITIES[id].enemyFactionIds;
}

/**
 * Static 2v2 coalition membership check.
 * Runtime rule-aware systems (`ActorSystem`, `DestructionSystem`, HUD) MUST query `FactionDiplomacyView`
 * (`src/factions/diplomacy.ts`) rather than calling this directly so `free_for_all` rules are respected.
 */
export function isCoalitionAlly(a: FactionId, b: FactionId): boolean {
  return a === b || FACTION_IDENTITIES[a].coalitionId === FACTION_IDENTITIES[b].coalitionId;
}

/**
 * Static 2v2 opposing coalition check.
 * Runtime rule-aware systems MUST query `FactionDiplomacyView.areFactionsHostile` (`src/factions/diplomacy.ts`).
 */
export function isCoalitionEnemy(a: FactionId, b: FactionId): boolean {
  return FACTION_IDENTITIES[a].coalitionId !== FACTION_IDENTITIES[b].coalitionId;
}

/** Returns `[homeFaction, coalitionAlly]` for 2v2 coalition rules (see `getProtectedFactionsForRule` for rule-aware protection). */
export function getProtectedFactionsForAllegiance(
  allegiance: FactionId,
): readonly [FactionId, FactionId] {
  return [allegiance, FACTION_IDENTITIES[allegiance].allyFactionId];
}

/** True when `targetFaction` is protected from friendly fire under the player's 2v2 coalition allegiance. */
export function isFactionProtectedByAllegiance(
  targetFaction: FactionId | null | undefined,
  allegiance: FactionId | null | undefined,
): boolean {
  if (!targetFaction || !allegiance) return false;
  return isCoalitionAlly(targetFaction, allegiance);
}

/** Computes initial 2v2 coalition war standings for a declared allegiance (+60 / +45 / -55 / -55). */
export function getCoalitionStandingsForAllegiance(
  allegiance: FactionId,
): Record<FactionId, number> {
  const home = FACTION_IDENTITIES[allegiance];
  const [enemyA, enemyB] = home.enemyFactionIds;
  return {
    weavers: 0,
    architects: 0,
    reclaimers: 0,
    archivists: 0,
    [allegiance]: STANDING_HOME,
    [home.allyFactionId]: STANDING_ALLY,
    [enemyA]: STANDING_ENEMY,
    [enemyB]: STANDING_ENEMY,
  };
}

/** Formats concise Title Screen diplomacy preview lines for a chosen faction allegiance. */
export function formatDiplomacyPreview(allegiance: FactionId): DiplomacyPreview {
  const home = FACTION_IDENTITIES[allegiance];
  const ally = FACTION_IDENTITIES[home.allyFactionId];
  const enemyA = FACTION_IDENTITIES[home.enemyFactionIds[0]];
  const enemyB = FACTION_IDENTITIES[home.enemyFactionIds[1]];

  return {
    coalitionLabel: home.coalitionName,
    homeLine: `HOME: ${home.glyph} ${home.name} (${home.quadrant}) — ${home.doctrineTitle}`,
    allyLine: `ALLY: ${ally.glyph} ${ally.name} (${ally.quadrant}) — PROTECTED +${STANDING_ALLY}`,
    enemyLine: `HOSTILE: ${enemyA.glyph} ${enemyA.name} (${enemyA.quadrant}) & ${enemyB.glyph} ${enemyB.name} (${enemyB.quadrant}) — WAR ${STANDING_ENEMY}`,
  };
}
