import { isCoalitionAlly } from './coalitions.ts';
import type { FactionId } from './factionSystem.ts';

/** Host-selectable combat diplomacy rules governing faction alliances and friendly-fire protection. */
export type CoalitionCombatRule = 'coalition_pvp' | 'coop_alliance' | 'free_for_all';

/**
 * Read-only canonical diplomacy policy consumed by world, actor, destruction, and HUD subsystems.
 * Mutate diplomacy state ONLY via `FactionDiplomacyController`.
 */
export interface FactionDiplomacyView {
  getPlayerAllegiance(): FactionId | null;
  getCombatRule(): CoalitionCombatRule;
  /** True when the player cannot damage `factionId`. Never protects neutral `'peacekeeper'`. */
  isPlayerProtectedFaction(factionId: FactionId | 'peacekeeper' | null | undefined): boolean;
  /** True when factions `a` and `b` are allied under the active `combatRule`. */
  areFactionsAllied(a: FactionId, b: FactionId): boolean;
  /** True when factions `a` and `b` are hostile under the active `combatRule`. */
  areFactionsHostile(a: FactionId, b: FactionId): boolean;
  /** True when `factionId` is actively hostile to the player under the active `combatRule`. */
  isFactionHostileToPlayer(factionId: FactionId | 'peacekeeper' | null | undefined): boolean;
  /** Fast zero-allocation check indicating whether at least one faction is currently protected. */
  hasAnyProtectedFaction(): boolean;
  /** Zero-allocation read-only snapshot of currently protected factions (for HUD / debug telemetry). */
  getProtectedFactionsSnapshot(): readonly FactionId[];
}

export interface FactionDiplomacyOptions {
  readonly playerAllegiance?: FactionId | null;
  readonly combatRule?: CoalitionCombatRule;
}

const EMPTY_PROTECTED_FACTIONS: readonly FactionId[] = Object.freeze([]);

const SOLO_PROTECTED_BY_FACTION: Readonly<Record<FactionId, readonly [FactionId]>> = Object.freeze({
  weavers: Object.freeze(['weavers'] as const),
  architects: Object.freeze(['architects'] as const),
  reclaimers: Object.freeze(['reclaimers'] as const),
  archivists: Object.freeze(['archivists'] as const),
});

const COALITION_PROTECTED_BY_FACTION: Readonly<Record<FactionId, readonly [FactionId, FactionId]>> =
  Object.freeze({
    weavers: Object.freeze(['weavers', 'archivists'] as const),
    architects: Object.freeze(['architects', 'reclaimers'] as const),
    reclaimers: Object.freeze(['reclaimers', 'architects'] as const),
    archivists: Object.freeze(['archivists', 'weavers'] as const),
  });

function isPlayableFactionId(value: string | null | undefined): value is FactionId {
  return (
    value === 'weavers' ||
    value === 'architects' ||
    value === 'reclaimers' ||
    value === 'archivists'
  );
}

/**
 * Single canonical faction alliance predicate across all 3 host-selectable diplomacy rules:
 * - `coalition_pvp` / `coop_alliance`: same faction or same 2v2 coalition (`isCoalitionAlly`).
 * - `free_for_all`: strictly identical faction (`a === b`).
 */
export function areFactionsAlliedUnderRule(
  a: FactionId,
  b: FactionId,
  combatRule: CoalitionCombatRule,
): boolean {
  if (a === b) return true;
  if (combatRule === 'free_for_all') return false;
  return isCoalitionAlly(a, b);
}

/**
 * Single canonical faction hostility predicate across all 3 host-selectable diplomacy rules:
 * - `coalition_pvp`: opposing 2v2 coalitions are hostile; allies protected.
 * - `coop_alliance`: opposing 2v2 coalitions are hostile; human/allied co-op forces protected.
 * - `free_for_all`: all 4 factions fight independently (every other faction is hostile).
 */
export function areFactionsHostileUnderRule(
  a: FactionId,
  b: FactionId,
  combatRule: CoalitionCombatRule,
): boolean {
  return !areFactionsAlliedUnderRule(a, b, combatRule);
}

/** Returns factions protected from friendly fire for NPCs & destructibles under the active rule. */
export function getProtectedFactionsForRule(
  allegiance: FactionId,
  combatRule: CoalitionCombatRule,
): readonly FactionId[] {
  if (combatRule === 'free_for_all') {
    return SOLO_PROTECTED_BY_FACTION[allegiance];
  }
  return COALITION_PROTECTED_BY_FACTION[allegiance];
}

/**
 * Single canonical runtime diplomacy & friendly-fire protection owner.
 * Mutate diplomacy state ONLY via this controller (`setPlayerAllegiance`, `setCombatRule`, `setState`);
 * `ActorSystem`, `DestructionSystem`, and HUD/map consumers read through `FactionDiplomacyView`
 * so friendly-fire protection and NPC alliance rules never drift across subsystems.
 */
export class FactionDiplomacyController implements FactionDiplomacyView {
  private playerAllegiance: FactionId | null;
  private combatRule: CoalitionCombatRule;
  private overrideProtected: readonly FactionId[] | null = null;
  private protectedSnapshot: readonly FactionId[] = EMPTY_PROTECTED_FACTIONS;

  constructor(options: FactionDiplomacyOptions = {}) {
    this.playerAllegiance = isPlayableFactionId(options.playerAllegiance)
      ? options.playerAllegiance
      : null;
    this.combatRule = options.combatRule ?? 'coalition_pvp';
    this.recomputeSnapshot();
  }

  private recomputeSnapshot(): void {
    if (this.overrideProtected !== null) {
      this.protectedSnapshot = this.overrideProtected;
      return;
    }
    this.protectedSnapshot =
      this.playerAllegiance !== null
        ? getProtectedFactionsForRule(this.playerAllegiance, this.combatRule)
        : EMPTY_PROTECTED_FACTIONS;
  }

  getPlayerAllegiance(): FactionId | null {
    return this.playerAllegiance;
  }

  getCombatRule(): CoalitionCombatRule {
    return this.combatRule;
  }

  /** Sets the player's declared faction allegiance (clears any explicit test override). */
  setPlayerAllegiance(allegiance: FactionId | null): void {
    this.playerAllegiance = isPlayableFactionId(allegiance) ? allegiance : null;
    this.overrideProtected = null;
    this.recomputeSnapshot();
  }

  /** Sets the active match combat rule (clears any explicit test override). */
  setCombatRule(combatRule: CoalitionCombatRule): void {
    this.combatRule = combatRule;
    this.overrideProtected = null;
    this.recomputeSnapshot();
  }

  /** Atomically updates both player allegiance and combat rule (clears any explicit test override). */
  setState(allegiance: FactionId | null, combatRule: CoalitionCombatRule): void {
    this.playerAllegiance = isPlayableFactionId(allegiance) ? allegiance : null;
    this.combatRule = combatRule;
    this.overrideProtected = null;
    this.recomputeSnapshot();
  }

  /**
   * Explicit override solely for standalone unit tests invoking legacy `setProtectedFactions`
   * wrappers directly on `ActorSystem` or `DestructionSystem`. Never protects neutral `'peacekeeper'`.
   */
  setProtectedFactionsOverride(factions: readonly FactionId[] | null): void {
    if (!factions || factions.length === 0) {
      this.playerAllegiance = null;
      this.overrideProtected = null;
      this.recomputeSnapshot();
      return;
    }
    const deduped: FactionId[] = [];
    for (let i = 0; i < factions.length; i++) {
      const candidate = factions[i];
      if (isPlayableFactionId(candidate) && !deduped.includes(candidate)) {
        deduped.push(candidate);
      }
    }
    if (deduped.length === 0) {
      this.playerAllegiance = null;
      this.overrideProtected = null;
      this.recomputeSnapshot();
      return;
    }
    this.playerAllegiance = deduped[0]!;
    this.overrideProtected = Object.freeze(deduped);
    this.recomputeSnapshot();
  }

  isPlayerProtectedFaction(factionId: FactionId | 'peacekeeper' | null | undefined): boolean {
    if (!isPlayableFactionId(factionId)) return false;
    const snap = this.protectedSnapshot;
    for (let i = 0; i < snap.length; i++) {
      if (snap[i] === factionId) return true;
    }
    return false;
  }

  areFactionsAllied(a: FactionId, b: FactionId): boolean {
    return areFactionsAlliedUnderRule(a, b, this.combatRule);
  }

  areFactionsHostile(a: FactionId, b: FactionId): boolean {
    return areFactionsHostileUnderRule(a, b, this.combatRule);
  }

  isFactionHostileToPlayer(factionId: FactionId | 'peacekeeper' | null | undefined): boolean {
    if (!isPlayableFactionId(factionId)) return false;
    if (this.isPlayerProtectedFaction(factionId)) return false;
    if (this.playerAllegiance === null) return false;
    return areFactionsHostileUnderRule(this.playerAllegiance, factionId, this.combatRule);
  }

  hasAnyProtectedFaction(): boolean {
    return this.protectedSnapshot.length > 0;
  }

  getProtectedFactionsSnapshot(): readonly FactionId[] {
    return this.protectedSnapshot;
  }
}
