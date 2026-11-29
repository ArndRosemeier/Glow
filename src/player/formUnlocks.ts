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
  sandboxUnlocked?: string[];
  sandboxClaimedSites?: string[];
}

function isValidFormId(val: unknown): val is PlayerFormId {
  return typeof val === 'string' && (ALL_PLAYER_FORM_IDS as readonly string[]).includes(val);
}

/**
 * Persistent form progression store separating Sandbox (persisted in localStorage,
 * optional Sandbox-only unlock-all override) from Rogue Mode (strictly earned per run,
 * reset to starter Cycle on `resetRogueRun()`).
 * Safe in headless/Node environments without `window.localStorage`.
 */
export class FormUnlockStore {
  private readonly sandboxUnlocked = new Set<PlayerFormId>(['cycle']);
  private readonly rogueUnlocked = new Set<PlayerFormId>(['cycle']);
  private readonly sandboxClaimedSites = new Set<string>();
  private readonly rogueClaimedSites = new Set<string>();
  private readonly listeners = new Set<FormUnlockListener>();
  private readonly storageKey: string;

  constructor(storageKey = FORM_UNLOCK_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.loadFromStorage();
  }

  private getUnlockedSet(mode: GameMode): Set<PlayerFormId> {
    return mode === 'sandbox' ? this.sandboxUnlocked : this.rogueUnlocked;
  }

  private getClaimedSet(mode: GameMode): Set<string> {
    return mode === 'sandbox' ? this.sandboxClaimedSites : this.rogueClaimedSites;
  }

  /**
   * Returns whether `formId` may be morphed into under `mode`.
   * `sandboxUnlockAll` is strictly honored ONLY when `mode === 'sandbox'`.
   */
  isUnlocked(formId: PlayerFormId, mode: GameMode, sandboxUnlockAll = false): boolean {
    if (formId === 'cycle') return true;
    if (mode === 'sandbox' && sandboxUnlockAll) return true;
    return this.getUnlockedSet(mode).has(formId);
  }

  /** Unlocks `formId` for `mode`, optionally marking a world shrine/vault `siteId` as claimed. */
  unlock(
    formId: PlayerFormId,
    mode: GameMode,
    source: FormUnlockGrantSource,
    siteId?: string,
  ): FormUnlockEvent {
    const unlockedSet = this.getUnlockedSet(mode);
    const newlyUnlocked = !unlockedSet.has(formId);
    unlockedSet.add(formId);

    if (siteId) {
      this.getClaimedSet(mode).add(siteId);
    }

    if (mode === 'sandbox') {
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
    if (mode === 'sandbox') {
      this.saveToStorage();
    }
  }

  isSiteClaimed(siteId: string, mode: GameMode): boolean {
    return this.getClaimedSet(mode).has(siteId);
  }

  getUnlockedList(mode: GameMode, sandboxUnlockAll = false): PlayerFormId[] {
    return ALL_PLAYER_FORM_IDS.filter((id) => this.isUnlocked(id, mode, sandboxUnlockAll));
  }

  /** Resets Rogue Mode progression back to starter Vector Cycle only (Sandbox untouched). */
  resetRogueRun(): void {
    this.rogueUnlocked.clear();
    this.rogueUnlocked.add('cycle');
    this.rogueClaimedSites.clear();
  }

  /** Clears Sandbox progression back to starter Vector Cycle only (useful for tests/reset). */
  resetSandboxProgress(): void {
    this.sandboxUnlocked.clear();
    this.sandboxUnlocked.add('cycle');
    this.sandboxClaimedSites.clear();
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
      if (Array.isArray(parsed.sandboxUnlocked)) {
        for (const item of parsed.sandboxUnlocked) {
          if (isValidFormId(item)) {
            this.sandboxUnlocked.add(item);
          }
        }
      }
      if (Array.isArray(parsed.sandboxClaimedSites)) {
        for (const site of parsed.sandboxClaimedSites) {
          if (typeof site === 'string' && site.length > 0) {
            this.sandboxClaimedSites.add(site);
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
        sandboxUnlocked: Array.from(this.sandboxUnlocked),
        sandboxClaimedSites: Array.from(this.sandboxClaimedSites),
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}
