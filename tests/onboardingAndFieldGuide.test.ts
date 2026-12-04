import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIELD_GUIDE_CHAPTERS,
  FieldGuideModal,
  type FieldGuideChapterId,
  type FieldGuideShowcaseFormId,
} from '../src/ui/fieldGuideModal.ts';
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

  it('keeps drive_boost first until completed, then prioritizes spatial proximity prompts ahead of remaining cues', () => {
    const store = new OnboardingStore(null);
    const overlay = new OnboardingGuideOverlay(null, store);

    // Before drive_boost completes, spawn proximity (e.g. friendly actor or bumper) never jumps ahead
    expect(overlay.update(makeCtx({ nearFriendlyActorOrGate: true }))).toBe('drive_boost');
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBe('drive_boost');
    expect(overlay.update(makeCtx({ nearRelicShrine: true }))).toBe('drive_boost');
    expect(overlay.update(makeCtx({ nearMirrorMonolith: true }))).toBe('drive_boost');

    // Once drive_boost is completed, spatial proximity prompts surface ahead of baseline cues
    overlay.markCompleted('drive_boost');

    // Emerald bumper proximity takes top proximity priority
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBe('elastic_slingshot');

    // Friendly actor / relay gate proximity surfaces actor_sync
    expect(overlay.update(makeCtx({ nearFriendlyActorOrGate: true }))).toBe('actor_sync');

    // Relic shrine proximity or unlocked form count > 1 surfaces morph_forms
    expect(overlay.update(makeCtx({ nearRelicShrine: true }))).toBe('morph_forms');
    expect(overlay.update(makeCtx({ unlockedFormCount: 2 }))).toBe('morph_forms');

    // Chrome mirror proximity surfaces mirror_ricochet
    expect(overlay.update(makeCtx({ nearMirrorMonolith: true }))).toBe('mirror_ricochet');

    // Once elastic_slingshot is completed, bumper proximity falls back to next baseline step
    overlay.markCompleted('elastic_slingshot');
    expect(overlay.update(makeCtx({ nearElasticBumper: true }))).toBe('mirror_ricochet');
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
    expect(overlay.activeStep).toBe('drive_boost');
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

  function createMockDomEnv(options: { withCanvas2d?: boolean } = {}) {
    type Listener = (ev: Record<string, unknown>) => void;

    const ctxCalls: string[] = [];
    const mockGradient = { addColorStop: vi.fn() };
    const mockCtx2d = {
      save: () => ctxCalls.push('save'),
      restore: () => ctxCalls.push('restore'),
      setTransform: vi.fn(),
      createLinearGradient: () => mockGradient,
      createRadialGradient: () => mockGradient,
      fillRect: () => ctxCalls.push('fillRect'),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: () => ctxCalls.push('stroke'),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      setLineDash: vi.fn(),
      fillText: () => ctxCalls.push('fillText'),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineDashOffset: 0,
      font: '',
      textAlign: 'left',
      globalAlpha: 1,
    };

    class MockElement {
      tagName: string;
      id = '';
      className = '';
      textContent = '';
      width = 760;
      height = 210;
      offsetWidth = 760;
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
        toggle: (cls: string, force?: boolean) => {
          const has = this.classList.contains(cls);
          const next = force ?? !has;
          if (next) this.classList.add(cls);
          else this.classList.remove(cls);
          return next;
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
        this.children = [];

        // Materialize key interactive nodes from markup for event binding & state assertions
        if (val.includes('data-ref="stageCanvas"')) {
          const canvas = new MockElement('canvas');
          canvas.dataset['ref'] = 'stageCanvas';
          this.children.push(canvas);
        }
        if (val.includes('data-ref="stageSweep"')) {
          const el = new MockElement('div');
          el.dataset['ref'] = 'stageSweep';
          this.children.push(el);
        }
        if (val.includes('data-ref="chapterCounter"')) {
          const el = new MockElement('div');
          el.dataset['ref'] = 'chapterCounter';
          this.children.push(el);
        }
        if (val.includes('data-ref="liveChipText"')) {
          const el = new MockElement('span');
          el.dataset['ref'] = 'liveChipText';
          this.children.push(el);
        }

        const closeMatches = val.match(/data-action="close"/g) ?? [];
        for (let i = 0; i < closeMatches.length; i++) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'close';
          this.children.push(btn);
        }
        for (const singleAction of ['replay-onboarding', 'prev-chapter', 'next-chapter', 'stage-action']) {
          if (val.includes(`data-action="${singleAction}"`)) {
            const btn = new MockElement('button');
            btn.dataset['action'] = singleAction;
            this.children.push(btn);
          }
        }

        for (const m of val.matchAll(/data-action="select-chapter"[\s\S]*?data-chapter="([^"]+)"/g)) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'select-chapter';
          btn.dataset['chapter'] = m[1]!;
          this.children.push(btn);
        }
        for (const m of val.matchAll(/data-action="select-pip"\s+data-chapter="([^"]+)"/g)) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'select-pip';
          btn.dataset['chapter'] = m[1]!;
          this.children.push(btn);
        }
        for (const m of val.matchAll(/data-chapter-deck="([^"]+)"/g)) {
          const deck = new MockElement('div');
          deck.dataset['chapterDeck'] = m[1]!;
          this.children.push(deck);
        }
        for (const m of val.matchAll(/data-action="select-form"\s+data-form="([^"]+)"/g)) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'select-form';
          btn.dataset['form'] = m[1]!;
          this.children.push(btn);
        }
        for (const m of val.matchAll(/data-action="select-material"[\s\S]*?data-material="([^"]+)"/g)) {
          const btn = new MockElement('button');
          btn.dataset['action'] = 'select-material';
          btn.dataset['material'] = m[1]!;
          this.children.push(btn);
        }
      }

      getContext(type: string) {
        if (options.withCanvas2d && this.tagName === 'canvas' && type === '2d') {
          return mockCtx2d;
        }
        return null;
      }

      getBoundingClientRect() {
        return { left: 0, top: 0, width: 760, height: 210 };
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

      dispatchClick(target: unknown = this, extra: Record<string, unknown> = {}): void {
        for (const cb of this.listeners.get('click') ?? []) {
          cb({ target, ...extra });
        }
      }

      querySelector(selector: string): MockElement | null {
        const all = this.querySelectorAll(selector);
        return all[0] ?? null;
      }

      querySelectorAll(selector: string): MockElement[] {
        const actionMatch = selector.match(/\[data-action="([^"]+)"\]/);
        if (actionMatch) {
          return this.children.filter((c) => c.dataset['action'] === actionMatch[1]);
        }
        const refMatch = selector.match(/\[data-ref="([^"]+)"\]/);
        if (refMatch) {
          return this.children.filter((c) => c.dataset['ref'] === refMatch[1]);
        }
        if (selector === '[data-chapter-deck]') {
          return this.children.filter((c) => Boolean(c.dataset['chapterDeck']));
        }
        return [];
      }

      remove(): void {
        this.removed = true;
      }
    }

    const head = new MockElement('head');
    const container = new MockElement('div');
    const stylesById = new Map<string, MockElement>();
    const windowListeners = new Map<string, Listener[]>();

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

    vi.stubGlobal('window', {
      devicePixelRatio: 1,
      addEventListener: (type: string, cb: Listener) => {
        const list = windowListeners.get(type) ?? [];
        list.push(cb);
        windowListeners.set(type, list);
      },
      removeEventListener: (type: string, cb: Listener) => {
        const list = windowListeners.get(type) ?? [];
        windowListeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      },
    });

    const dispatchWindowKey = (key: string) => {
      const preventDefault = vi.fn();
      for (const cb of windowListeners.get('keydown') ?? []) {
        cb({ key, preventDefault });
      }
      return preventDefault;
    };

    return { container, ctxCalls, windowListeners, dispatchWindowKey };
  }

  it('supports full open/close/toggle/chapter/form/replay/dispose lifecycle safely in headless Node', () => {
    const onClose = vi.fn();
    const onReplayOnboarding = vi.fn();
    const onUiInteract = vi.fn();

    const modal = new FieldGuideModal(null, {
      onClose,
      onReplayOnboarding,
      onUiInteract,
    });

    expect(modal.isOpen).toBe(false);
    expect(modal.getActiveChapterId()).toBe('controls');
    expect(modal.getShowcaseForm()).toBe('cycle');
    expect(FIELD_GUIDE_CHAPTERS.map((c) => c.id)).toEqual([
      'controls',
      'materials',
      'forms',
      'quanta',
      'world',
      'modes',
    ]);

    // Closing while already closed is a safe no-op
    modal.close();
    expect(onClose).not.toHaveBeenCalled();

    // Open & close
    modal.open();
    expect(modal.isOpen).toBe(true);

    // Chapter navigation & wrap-around in headless Node
    expect(modal.nextChapter()).toBe('materials');
    expect(modal.getActiveChapterId()).toBe('materials');
    expect(modal.prevChapter()).toBe('controls');
    expect(modal.prevChapter()).toBe('modes');
    expect(modal.nextChapter()).toBe('controls');

    modal.close();
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    // openChapter opens modal directly onto requested chapter
    modal.openChapter('quanta');
    expect(modal.isOpen).toBe(true);
    expect(modal.getActiveChapterId()).toBe('quanta');

    // Showcase form & material focus safe in headless Node
    modal.setShowcaseForm('siege', true);
    expect(modal.getShowcaseForm()).toBe('siege');
    modal.triggerMaterialPulse('elastic');
    expect(modal.getMaterialFocus()).toBe('elastic');

    // Toggle close -> open
    expect(modal.toggle()).toBe(false);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(modal.toggle()).toBe(true);
    expect(modal.isOpen).toBe(true);

    // Replay onboarding callback hook
    modal.triggerReplayOnboarding();
    expect(onUiInteract).toHaveBeenCalledTimes(1);
    expect(onReplayOnboarding).toHaveBeenCalledTimes(1);

    expect(() => modal.dispose()).not.toThrow();
    expect(modal.isOpen).toBe(false);
  });

  it('renders 6-chapter Glow Vector Grid Codex markup and wires tabs, forms, materials, and buttons', () => {
    const { container, dispatchWindowKey, windowListeners } = createMockDomEnv();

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

    // Verify all 6 chapter tabs & core Grid Codex copy exist in markup
    const html = backdrop.innerHTML;
    expect(html).toContain('GRID CODEX');
    expect(html).toContain('INTERACTIVE FIELD MANUAL');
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
    expect(html).toContain('5-Lock Delta Salvo');
    expect(html).toContain('24m Seismic Shockwave');

    expect(html).toContain('+10 Q');
    expect(html).toContain('+30 Q');
    expect(html).toContain('+75 Q');
    expect(html).toContain('Standby Brown-Out');

    expect(html).toContain('Builders');
    expect(html).toContain('Friendly Actors');
    expect(html).toContain('Relay Gates');
    expect(html).toContain('Rifts');
    expect(html).toContain('Abyss Trampoline');

    expect(html).toContain('4.5s');
    expect(html).toContain('0 Q/s');
    expect(html).toContain('Ironman');
    expect(html).toContain('[AI] Wingmen');

    for (const key of ['WASD', 'RMB', 'MMB', 'SHIFT', 'SPACE/C', 'LMB', 'TAB / SHIFT+TAB', 'Q', '1–4', 'E', 'M', 'P', 'H', 'U', 'ESC', 'SCROLL']) {
      expect(html).toContain(key);
    }

    const chapterTabs = backdrop.querySelectorAll('[data-action="select-chapter"]');
    expect(chapterTabs).toHaveLength(6);
    const decks = backdrop.querySelectorAll('[data-chapter-deck]');
    expect(decks).toHaveLength(6);

    // Open removes hidden class
    modal.open();
    expect(backdrop.classList.contains('hidden')).toBe(false);

    // Clicking chapter tab switches active chapter and deck visibility
    const formsTab = chapterTabs.find((el) => el.dataset['chapter'] === 'forms')!;
    formsTab.dispatchClick();
    expect(modal.getActiveChapterId()).toBe('forms');
    const formsDeck = decks.find((el) => el.dataset['chapterDeck'] === 'forms')!;
    const controlsDeck = decks.find((el) => el.dataset['chapterDeck'] === 'controls')!;
    expect(formsDeck.classList.contains('hidden')).toBe(false);
    expect(controlsDeck.classList.contains('hidden')).toBe(true);

    // Form showcase sub-tab switching (click + keyboard 1-4)
    const formButtons = backdrop.querySelectorAll('[data-action="select-form"]');
    expect(formButtons).toHaveLength(4);
    for (const formId of ['prism', 'delta', 'siege', 'cycle'] as FieldGuideShowcaseFormId[]) {
      const btn = formButtons.find((el) => el.dataset['form'] === formId)!;
      btn.dispatchClick();
      expect(modal.getShowcaseForm()).toBe(formId);
      expect(btn.classList.contains('active')).toBe(true);
    }
    dispatchWindowKey('3');
    expect(modal.getShowcaseForm()).toBe('delta');

    // Keyboard ArrowRight / ArrowLeft flip chapters smoothly while open
    const preventRight = dispatchWindowKey('ArrowRight');
    expect(preventRight).toHaveBeenCalled();
    expect(modal.getActiveChapterId()).toBe('quanta');

    const preventLeft = dispatchWindowKey('ArrowLeft');
    expect(preventLeft).toHaveBeenCalled();
    expect(modal.getActiveChapterId()).toBe('forms');

    // Prev / Next footer buttons
    backdrop.querySelector('[data-action="prev-chapter"]')!.dispatchClick();
    expect(modal.getActiveChapterId()).toBe('materials');

    const elasticCard = backdrop
      .querySelectorAll('[data-action="select-material"]')
      .find((el) => el.dataset['material'] === 'elastic')!;
    elasticCard.dispatchClick();
    expect(modal.getMaterialFocus()).toBe('elastic');
    expect(elasticCard.classList.contains('active')).toBe(true);

    backdrop.querySelector('[data-action="next-chapter"]')!.dispatchClick();
    expect(modal.getActiveChapterId()).toBe('forms');

    // Clicking replay button invokes callback
    const replayBtn = backdrop.querySelector('[data-action="replay-onboarding"]');
    expect(replayBtn).not.toBeNull();
    replayBtn!.dispatchClick();
    expect(onReplayOnboarding).toHaveBeenCalledTimes(1);

    // Clicking close button closes modal
    const closeBtn = backdrop.querySelector('[data-action="close"]');
    expect(closeBtn).not.toBeNull();
    closeBtn!.dispatchClick();
    expect(modal.isOpen).toBe(false);
    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Arrow keys ignored while closed
    dispatchWindowKey('ArrowRight');
    expect(modal.getActiveChapterId()).toBe('forms');

    // Clicking backdrop closes modal when open
    modal.open();
    backdrop.dispatchClick(backdrop);
    expect(modal.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);

    modal.dispose();
    expect(backdrop.removed).toBe(true);
    expect(windowListeners.get('keydown') ?? []).toHaveLength(0);
  });

  it('starts 60fps vector canvas RAF loop only while open, renders all 6 chapters cleanly, and tears down on close/dispose', () => {
    const { container, ctxCalls } = createMockDomEnv({ withCanvas2d: true });

    let nextRafId = 1;
    const activeRafs = new Map<number, FrameRequestCallback>();
    const requestAnimationFrameMock = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      activeRafs.set(id, cb);
      return id;
    });
    const cancelAnimationFrameMock = vi.fn((id: number) => {
      activeRafs.delete(id);
    });

    vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrameMock);

    const modal = new FieldGuideModal(container as unknown as HTMLElement);

    // Constructed closed -> zero RAF scheduled
    expect(requestAnimationFrameMock).not.toHaveBeenCalled();

    // Open starts RAF loop and draws initial frame
    modal.open();
    expect(requestAnimationFrameMock).toHaveBeenCalledTimes(1);
    expect(activeRafs.size).toBe(1);
    expect(ctxCalls.length).toBeGreaterThan(0);

    // Render live animation frames across all 6 chapters & all 4 morph forms without error
    const chapters: FieldGuideChapterId[] = ['controls', 'materials', 'forms', 'quanta', 'world', 'modes'];
    let now = 100;
    for (const ch of chapters) {
      modal.openChapter(ch);
      if (ch === 'forms') {
        for (const formId of ['cycle', 'prism', 'delta', 'siege'] as FieldGuideShowcaseFormId[]) {
          modal.setShowcaseForm(formId, true);
          const pending = [...activeRafs.entries()];
          for (const [id, cb] of pending) {
            activeRafs.delete(id);
            now += 32;
            cb(now);
          }
        }
      } else {
        const pending = [...activeRafs.entries()];
        for (const [id, cb] of pending) {
          activeRafs.delete(id);
          now += 32;
          cb(now);
        }
      }
    }

    // Close cancels active RAF cleanly
    const countBeforeClose = cancelAnimationFrameMock.mock.calls.length;
    modal.close();
    expect(cancelAnimationFrameMock.mock.calls.length).toBe(countBeforeClose + 1);
    expect(activeRafs.size).toBe(0);

    // Re-open & dispose also cancels active RAF cleanly
    modal.openChapter('modes');
    expect(activeRafs.size).toBe(1);
    modal.dispose();
    expect(activeRafs.size).toBe(0);
    expect(cancelAnimationFrameMock.mock.calls.length).toBe(countBeforeClose + 2);
  });
});
