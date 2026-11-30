import { ALL_PLAYER_FORM_IDS, type GameMode, type PlayerFormId } from './types.ts';

export type UnlockableFormId = Exclude<PlayerFormId, 'cycle'>;

export type FormUnlockGrantSource =
  | 'starter'
  | 'relic_shrine'
  | 'blueprint_vault'
  | 'faction_gift';

export interface FormUnlockEvent {
  readonly formId: PlayerFormId;
  readonly mode: GameMode;
  readonly source: FormUnlockGrantSource;
  readonly siteId?: string;
  readonly newlyUnlocked: boolean;
}

export type FormUnlockListener = (event: FormUnlockEvent) => void;

export const FORM_UNLOCK_STORAGE_KEY = 'glow.formUnlocks.v1';

export const FORM_UNLOCK_HINTS: Readonly<Record<PlayerFormId, string>> = {
  cycle: 'Starter autonomous form.',
  hover_prism: 'Absorb a Relic Shrine, raid a Blueprint Vault, or ally with The Weavers.',
  delta_wing: 'Absorb an Archive Relic Shrine, raid a Forge Blueprint Vault, or ally with The Archivists.',
  siege_monolith: 'Absorb a Forge Relic Shrine, raid a Lattice Blueprint Vault, or ally with Architects or Reclaimers.',
};

interface PersistedFormUnlocks {
  normalUnlocked?: string[];
  normalClaimedSites?: string[];
  sandboxUnlocked?: string[];
  sandboxClaimedSites?: string[];
}

function isValidFormId(val: unknown): val is PlayerFormId {
  return typeof val === 'string' && (ALL_PLAYER_FORM_IDS as readonly string[]).includes(val);
}

/**
 * Persistent form progression store separating:
 * - `normal`: earned unlocks persisted in `localStorage` (starts with Vector Cycle).
 * - `sandbox`: all 4 morph forms unlocked immediately for free play & testing.
 * - `rogue`: fresh per-run earned unlocks reset to starter Vector Cycle on `resetRogueRun()`.
 * Safe in headless/Node environments without `window.localStorage`.
 */
export class FormUnlockStore {
  private readonly normalUnlocked = new Set<PlayerFormId>(['cycle']);
  private readonly rogueUnlocked = new Set<PlayerFormId>(['cycle']);
  private readonly normalClaimedSites = new Set<string>();
  private readonly sandboxClaimedSites = new Set<string>();
  private readonly rogueClaimedSites = new Set<string>();
  private readonly listeners = new Set<FormUnlockListener>();
  private readonly storageKey: string;

  constructor(storageKey = FORM_UNLOCK_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.loadFromStorage();
  }

  private getUnlockedSet(mode: GameMode): Set<PlayerFormId> {
    return mode === 'rogue' ? this.rogueUnlocked : this.normalUnlocked;
  }

  private getClaimedSet(mode: GameMode): Set<string> {
    if (mode === 'rogue') return this.rogueClaimedSites;
    if (mode === 'sandbox') return this.sandboxClaimedSites;
    return this.normalClaimedSites;
  }

  /**
   * Returns whether `formId` may be morphed into under `mode`.
   * Sandbox mode always has all 4 morph forms unlocked immediately;
   * Normal and Rogue modes strictly require earned unlocks.
   */
  isUnlocked(formId: PlayerFormId, mode: GameMode): boolean {
    if (formId === 'cycle') return true;
    if (mode === 'sandbox') return true;
    return this.getUnlockedSet(mode).has(formId);
  }

  /** Unlocks `formId` for `mode`, optionally marking a world shrine/vault `siteId` as claimed. */
  unlock(
    formId: PlayerFormId,
    mode: GameMode,
    source: FormUnlockGrantSource,
    siteId?: string,
  ): FormUnlockEvent {
    let newlyUnlocked = false;
    if (mode !== 'sandbox') {
      const unlockedSet = this.getUnlockedSet(mode);
      newlyUnlocked = !unlockedSet.has(formId);
      unlockedSet.add(formId);
    }

    if (siteId) {
      this.getClaimedSet(mode).add(siteId);
    }

    if (mode === 'normal') {
      this.saveToStorage();
    }

    const event: FormUnlockEvent = {
      formId,
      mode,
      source,
      siteId,
      newlyUnlocked,
    };

    if (newlyUnlocked) {
      for (const listener of this.listeners) {
        listener(event);
      }
    }
    return event;
  }

  markSiteClaimed(siteId: string, mode: GameMode): void {
    if (!siteId) return;
    const set = this.getClaimedSet(mode);
    if (set.has(siteId)) return;
    set.add(siteId);
    if (mode === 'normal') {
      this.saveToStorage();
    }
  }

  isSiteClaimed(siteId: string, mode: GameMode): boolean {
    return this.getClaimedSet(mode).has(siteId);
  }

  getUnlockedList(mode: GameMode): PlayerFormId[] {
    return ALL_PLAYER_FORM_IDS.filter((id) => this.isUnlocked(id, mode));
  }

  /** Resets Rogue Mode progression back to starter Vector Cycle only (Normal untouched). */
  resetRogueRun(): void {
    this.rogueUnlocked.clear();
    this.rogueUnlocked.add('cycle');
    this.rogueClaimedSites.clear();
  }

  /** Hydrates Rogue Mode unlocked forms from an authentic Ironman resume snapshot. */
  restoreRogueForms(forms: readonly PlayerFormId[]): void {
    this.rogueUnlocked.clear();
    this.rogueUnlocked.add('cycle');
    for (const f of forms) {
      if (isValidFormId(f)) {
        this.rogueUnlocked.add(f);
      }
    }
  }

  /** Exports unlocked morph forms & claimed sites for `mode` in deterministic sorted order. */
  exportModeState(mode: GameMode): { unlockedForms: PlayerFormId[]; claimedSites: string[] } {
    return {
      unlockedForms: this.getUnlockedList(mode),
      claimedSites: Array.from(this.getClaimedSet(mode)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    };
  }

  /**
   * Restores unlocked morph forms & claimed sites for `mode` from a save snapshot.
   * Always guarantees `'cycle'` is unlocked, persists if `mode === 'normal'`, and notifies listeners.
   */
  restoreModeState(
    mode: GameMode,
    unlockedForms: readonly PlayerFormId[],
    claimedSites: readonly string[],
  ): void {
    if (mode !== 'sandbox') {
      const targetSet = this.getUnlockedSet(mode);
      targetSet.clear();
      targetSet.add('cycle');
      for (const formId of unlockedForms) {
        if (isValidFormId(formId)) {
          targetSet.add(formId);
        }
      }
    }

    const claimedSet = this.getClaimedSet(mode);
    claimedSet.clear();
    for (const siteId of claimedSites) {
      if (typeof siteId === 'string' && siteId.length > 0) {
        claimedSet.add(siteId);
      }
    }

    if (mode === 'normal') {
      this.saveToStorage();
    }

    const event: FormUnlockEvent = {
      formId: 'cycle',
      mode,
      source: 'starter',
      newlyUnlocked: false,
    };
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  /** Clears Normal Mode progression back to starter Vector Cycle only (useful for tests/reset). */
  resetNormalProgress(): void {
    this.normalUnlocked.clear();
    this.normalUnlocked.add('cycle');
    this.normalClaimedSites.clear();
    this.saveToStorage();
  }

  subscribe(listener: FormUnlockListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private loadFromStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PersistedFormUnlocks;
      const storedForms = parsed.normalUnlocked ?? parsed.sandboxUnlocked;
      if (Array.isArray(storedForms)) {
        for (const item of storedForms) {
          if (isValidFormId(item)) {
            this.normalUnlocked.add(item);
          }
        }
      }
      const storedSites = parsed.normalClaimedSites ?? parsed.sandboxClaimedSites;
      if (Array.isArray(storedSites)) {
        for (const site of storedSites) {
          if (typeof site === 'string' && site.length > 0) {
            this.normalClaimedSites.add(site);
          }
        }
      }
    } catch {
      // Ignore malformed/restricted storage cleanly
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const payload: PersistedFormUnlocks = {
        normalUnlocked: Array.from(this.normalUnlocked),
        normalClaimedSites: Array.from(this.normalClaimedSites),
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}
