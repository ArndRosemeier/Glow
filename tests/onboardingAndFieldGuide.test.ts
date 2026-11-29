import { afterEach, describe, expect, it, vi } from 'vitest';
import { FieldGuideModal } from '../src/ui/fieldGuideModal.ts';
import {
  ONBOARDING_STEP_ORDER,
  ONBOARDING_STEPS,
  ONBOARDING_STORAGE_KEY,
  OnboardingGuideOverlay,
  OnboardingStore,
  selectOnboardingStep,
  type OnboardingContext,
  type OnboardingStorageLike,
} from '../src/ui/onboardingGuide.ts';

function createMemoryStorage(): OnboardingStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

function makeCtx(overrides: Partial<OnboardingContext> = {}): OnboardingContext {
  return {
    elapsedPlaySec: 1,
    speed: 0,
    boosting: false,
    cameraZoomChanged: false,
    activeFormId: 'cycle',
    unlockedFormCount: 1,
    nearMirrorMonolith: false,
    nearElasticBumper: false,
    nearRelicShrine: false,
    nearFriendlyActorOrGate: false,
    modalOpen: false,
    ...overrides,
  };
}

describe('OnboardingStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists single-fire completions, dismissal, and replay using glow.onboarding.v1', () => {
    const storage = createMemoryStorage();
    const store = new OnboardingStore(storage);

    expect(store.getTotalCount()).toBe(6);
    expect(store.getCompletedCount()).toBe(0);
    expect(store.isAllCompleted()).toBe(false);
    expect(store.isDismissed()).toBe(false);

    expect(store.complete('drive_boost')).toBe(true);
    expect(store.complete('drive_boost')).toBe(false);
    expect(store.isCompleted('drive_boost')).toBe(true);
    expect(store.getCompletedCount()).toBe(1);
    expect(storage.map.has(ONBOARDING_STORAGE_KEY)).toBe(true);

    // Reload from persisted storage
    const reloaded = new OnboardingStore(storage);
    expect(reloaded.isCompleted('drive_boost')).toBe(true);
    expect(reloaded.getCompletedCount()).toBe(1);
    expect(reloaded.isDismissed()).toBe(false);

    // Dismiss persists across reload
    reloaded.dismiss();
    expect(reloaded.isDismissed()).toBe(true);
    const afterDismiss = new OnboardingStore(storage);
    expect(afterDismiss.isDismissed()).toBe(true);

    // Replay clears completed and dismissed and persists
    afterDismiss.replay();
    expect(afterDismiss.isDismissed()).toBe(false);
    expect(afterDismiss.getCompletedCount()).toBe(0);
    expect(afterDismiss.isCompleted('drive_boost')).toBe(false);

    const afterReplay = new OnboardingStore(storage);
    expect(afterReplay.isDismissed()).toBe(false);
    expect(afterReplay.getCompletedCount()).toBe(0);
  });

  it('tracks all-completed state across all 6 canonical onboarding steps', () => {
    const storage = createMemoryStorage();
    const store = new OnboardingStore(storage);

    for (let i = 0; i < ONBOARDING_STEP_ORDER.length; i++) {
      const step = ONBOARDING_STEP_ORDER[i]!;
      expect(store.isAllCompleted()).toBe(false);
      expect(store.complete(step)).toBe(true);
      expect(store.getCompletedCount()).toBe(i + 1);
    }

    expect(store.isAllCompleted()).toBe(true);
    expect(store.getCompletedCount()).toBe(store.getTotalCount());
  });

  it('reads globalThis.localStorage when no storage override is passed and safely handles missing/corrupt storage', () => {
    const mem = createMemoryStorage();
    mem.setItem(
      ONBOARDING_STORAGE_KEY,
      JSON.stringify({ completed: ['mirror_ricochet', 'bogus_step', 42], dismissed: false }),
    );
    vi.stubGlobal('localStorage', mem);

    const store = new OnboardingStore();
    expect(store.isCompleted('mirror_ricochet')).toBe(true);
    expect(store.getCompletedCount()).toBe(1);

    // Corrupt JSON does not throw
    const badStorage: OnboardingStorageLike = {
      getItem: () => '{not-valid-json',
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const safeStore = new OnboardingStore(badStorage);
    expect(safeStore.getCompletedCount()).toBe(0);
    expect(() => safeStore.complete('drive_boost')).not.toThrow();
    expect(safeStore.isCompleted('drive_boost')).toBe(true);

    // Null storage (headless Node without localStorage) is a clean no-op
    const noStorage = new OnboardingStore(null);
    expect(noStorage.complete('actor_sync')).toBe(true);
    expect(noStorage.isCompleted('actor_sync')).toBe(true);
  });
});

describe('OnboardingGuideOverlay & Contextual Priority', () => {
  it('surfaces drive_boost immediately on play start and progresses sequentially', () => {
    const store = new OnboardingStore(null);
    const overlay = new OnboardingGuideOverlay(null, store);

    expect(overlay.update(makeCtx())).toBe('drive_boost');
    expect(overlay.activeStep).toBe('drive_boost');
    expect(overlay.isVisible).toBe(true);

    // Completing drive_boost advances baseline to mirror_ricochet
    expect(overlay.markCompleted('drive_boost')).toBe(true);
    expect(overlay.activeStep).toBe('mirror_ricochet');

    // Completing mirror_ricochet advances baseline to tactical_map
    expect(overlay.markCompleted('mirror_ricochet')).toBe(true);
    expect(overlay.activeStep).toBe('tactical_map');

    // Completing tactical_map settles baseline quietly until proximity feature approached
    expect(overlay.markCompleted('tactical_map')).toBe(true);
    expect(overlay.activeStep).toBeNull();
    expect(overlay.isVisible).toBe(false);

    overlay.dispose();
  });

  it('prioritizes spatial proximity prompts ahead of baseline cues', () => {
    const store = new OnboardingStore(null);
    const overlay = new OnboardingGuideOverlay(null, store);

    // Emerald bumper proximity takes top priority even before drive_boost completes
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBe('elastic_slingshot');

    // Friendly actor / relay gate proximity surfaces actor_sync
    expect(overlay.update(makeCtx({ nearFriendlyActorOrGate: true }))).toBe('actor_sync');

    // Relic shrine proximity or unlocked form count > 1 surfaces morph_forms
    expect(overlay.update(makeCtx({ nearRelicShrine: true }))).toBe('morph_forms');
    expect(overlay.update(makeCtx({ unlockedFormCount: 2 }))).toBe('morph_forms');

    // Chrome mirror proximity surfaces mirror_ricochet ahead of drive_boost
    expect(overlay.update(makeCtx({ nearMirrorMonolith: true }))).toBe('mirror_ricochet');

    // Once completed, proximity no longer re-triggers that step
    overlay.markCompleted('elastic_slingshot');
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBe('drive_boost');
  });

  it('auto-completes drive_boost and morph_forms from live player context', () => {
    const store = new OnboardingStore(null);
    const overlay = new OnboardingGuideOverlay(null, store);

    // Boosting at speed after camera zoom completes drive_boost automatically
    expect(
      overlay.update(
        makeCtx({
          elapsedPlaySec: 4,
          speed: 32,
          boosting: true,
          cameraZoomChanged: true,
        }),
      ),
    ).toBe('mirror_ricochet');
    expect(store.isCompleted('drive_boost')).toBe(true);

    // Morphing to Hover-Prism completes morph_forms automatically
    overlay.update(makeCtx({ activeFormId: 'prism', unlockedFormCount: 2 }));
    expect(store.isCompleted('morph_forms')).toBe(true);
  });

  it('hides cleanly when modalOpen, setVisible(false), dismissed, or all completed, and restores on replay()', () => {
    const store = new OnboardingStore(null);
    const overlay = new OnboardingGuideOverlay(null, store);

    expect(overlay.update(makeCtx({ modalOpen: true }))).toBeNull();
    expect(overlay.isVisible).toBe(false);

    expect(overlay.update(makeCtx({ modalOpen: false }))).toBe('drive_boost');
    expect(overlay.isVisible).toBe(true);

    overlay.setVisible(false);
    expect(overlay.activeStep).toBeNull();
    expect(overlay.isVisible).toBe(false);

    overlay.setVisible(true);
    expect(overlay.activeStep).toBe('drive_boost');
    expect(overlay.isVisible).toBe(true);

    store.dismiss();
    expect(selectOnboardingStep(store, makeCtx({ nearElasticBumper: true }))).toBeNull();
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBeNull();

    overlay.replay();
    expect(store.isDismissed()).toBe(false);
    expect(overlay.activeStep).toBe('elastic_slingshot');
    expect(overlay.isVisible).toBe(true);
  });

  it('exposes exact copy definitions for all 6 steps', () => {
    expect(Object.keys(ONBOARDING_STEPS)).toHaveLength(6);
    expect(ONBOARDING_STEPS.drive_boost.plainText).toContain('WASD Drive');
    expect(ONBOARDING_STEPS.mirror_ricochet.plainText).toContain('+25%');
    expect(ONBOARDING_STEPS.elastic_slingshot.plainText).toContain('Emerald Repulse Bumpers');
    expect(ONBOARDING_STEPS.morph_forms.plainText).toContain('[1–4]');
    expect(ONBOARDING_STEPS.actor_sync.plainText).toContain('[E]');
    expect(ONBOARDING_STEPS.tactical_map.plainText).toContain('[M]');
    expect(ONBOARDING_STEPS.tactical_map.plainText).toContain('[H]');
  });
});

describe('FieldGuideModal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('supports full open/close/toggle/replay/dispose lifecycle safely in headless Node', () => {
    const onClose = vi.fn();
    const onReplayOnboarding = vi.fn();
    const onUiInteract = vi.fn();

    const modal = new FieldGuideModal(null, {
      onClose,
      onReplayOnboarding,
      onUiInteract,
    });

    expect(modal.isOpen).toBe(false);

    // Closing while already closed is a safe no-op
    modal.close();
    expect(onClose).not.toHaveBeenCalled();

    // Open & close
    modal.open();
    expect(modal.isOpen).toBe(true);

    modal.close();
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Toggle open -> close
    expect(modal.toggle()).toBe(true);
    expect(modal.isOpen).toBe(true);
    expect(modal.toggle()).toBe(false);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Replay onboarding callback hook
    modal.triggerReplayOnboarding();
    expect(onUiInteract).toHaveBeenCalledTimes(1);
    expect(onReplayOnboarding).toHaveBeenCalledTimes(1);

    expect(() => modal.dispose()).not.toThrow();
  });

  it('renders Glow Vector UI markup with all required reference sections and wires button events', () => {
    type Listener = (ev: { target?: unknown }) => void;

    class MockElement {
      tagName: string;
      id = '';
      className = '';
      textContent = '';
      dataset: Record<string, string> = {};
      style: Record<string, string> = {};
      attributes = new Map<string, string>();
      children: MockElement[] = [];
      listeners = new Map<string, Listener[]>();
      private _innerHTML = '';
      removed = false;

      classList = {
        add: (cls: string) => {
          const parts = new Set(this.className.split(/\s+/).filter(Boolean));
          parts.add(cls);
          this.className = [...parts].join(' ');
        },
        remove: (cls: string) => {
          const parts = new Set(this.className.split(/\s+/).filter(Boolean));
          parts.delete(cls);
          this.className = [...parts].join(' ');
        },
        contains: (cls: string) => this.className.split(/\s+/).includes(cls),
      };

      constructor(tagName: string) {
        this.tagName = tagName;
      }

      get innerHTML(): string {
        return this._innerHTML;
      }

      set innerHTML(val: string) {
        this._innerHTML = val;
        // Materialize action buttons for event binding assertions
        this.children = [];
        const closeMatches = val.match(/data-action="close"/g) ?? [];
        for (let i = 0; i < closeMatches.length; i++) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'close';
          this.children.push(btn);
        }
        if (val.includes('data-action="replay-onboarding"')) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'replay-onboarding';
          this.children.push(btn);
        }
      }

      setAttribute(k: string, v: string): void {
        this.attributes.set(k, v);
      }

      appendChild(child: MockElement): MockElement {
        this.children.push(child);
        return child;
      }

      addEventListener(type: string, cb: Listener): void {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }

      dispatchClick(target: unknown = this): void {
        for (const cb of this.listeners.get('click') ?? []) {
          cb({ target });
        }
      }

      querySelector(selector: string): MockElement | null {
        const all = this.querySelectorAll(selector);
        return all[0] ?? null;
      }

      querySelectorAll(selector: string): MockElement[] {
        const m = selector.match(/\[data-action="([^"]+)"\]/);
        if (!m) return [];
        const action = m[1];
        return this.children.filter((c) => c.dataset['action'] === action);
      }

      remove(): void {
        this.removed = true;
      }
    }

    const head = new MockElement('head');
    const container = new MockElement('div');
    const stylesById = new Map<string, MockElement>();

    vi.stubGlobal('document', {
      head: {
        appendChild: (el: MockElement) => {
          if (el.id) stylesById.set(el.id, el);
          return head.appendChild(el);
        },
      },
      getElementById: (id: string) => stylesById.get(id) ?? null,
      createElement: (tag: string) => new MockElement(tag),
    });

    const onClose = vi.fn();
    const onReplayOnboarding = vi.fn();
    const onUiInteract = vi.fn();

    const modal = new FieldGuideModal(container as unknown as HTMLElement, {
      onClose,
      onReplayOnboarding,
      onUiInteract,
    });

    expect(container.children).toHaveLength(1);
    const backdrop = container.children[0]!;
    expect(backdrop.classList.contains('gvec-backdrop')).toBe(true);
    expect(backdrop.classList.contains('hidden')).toBe(true);

    // Check essential sections & keybinds are present in markup
    const html = backdrop.innerHTML;
    expect(html).toContain('OBSIDIAN');
    expect(html).toContain('#2CF6FF');
    expect(html).toContain('CHROME MIRROR');
    expect(html).toContain('#E8F7FF');
    expect(html).toContain('+25%');
    expect(html).toContain('EMERALD ELASTIC');
    expect(html).toContain('#24FF9E');
    expect(html).toContain('100+ m/s');

    expect(html).toContain('VECTOR CYCLE');
    expect(html).toContain('HOVER-PRISM');
    expect(html).toContain('DELTA WING');
    expect(html).toContain('SIEGE TANK');

    expect(html).toContain('Builders');
    expect(html).toContain('Friendly Actors');
    expect(html).toContain('Relay Gates');
    expect(html).toContain('Rifts');

    for (const key of ['WASD', 'SHIFT', 'SPACE/C', 'LMB', 'TAB/Q', '1–4', 'E', 'M', 'H', 'U', 'ESC', 'SCROLL']) {
      expect(html).toContain(key);
    }

    // Open removes hidden class
    modal.open();
    expect(backdrop.classList.contains('hidden')).toBe(false);

    // Clicking replay button invokes callback
    const replayBtn = backdrop.querySelector('[data-action="replay-onboarding"]');
    expect(replayBtn).not.toBeNull();
    replayBtn!.dispatchClick();
    expect(onReplayOnboarding).toHaveBeenCalledTimes(1);
    expect(onUiInteract).toHaveBeenCalledTimes(1);

    // Clicking close button closes modal
    const closeBtn = backdrop.querySelector('[data-action="close"]');
    expect(closeBtn).not.toBeNull();
    closeBtn!.dispatchClick();
    expect(modal.isOpen).toBe(false);
    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking backdrop closes modal when open
    modal.open();
    backdrop.dispatchClick(backdrop);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);

    modal.dispose();
    expect(backdrop.removed).toBe(true);
  });
});
