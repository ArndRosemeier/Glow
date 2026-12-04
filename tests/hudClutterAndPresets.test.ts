import { afterEach, describe, expect, it, vi } from 'vitest';
import { installInputBindings } from '../src/app/inputBindings.ts';
import type { PlayerFormId, PlayerInputState } from '../src/player/types.ts';
import { BOOST_DOCK_CSS, BoostDockOverlay, type BoostDockState } from '../src/ui/boostDock.ts';
import { FieldGuideModal } from '../src/ui/fieldGuideModal.ts';
import { GlowHud, type HudUpdateState } from '../src/ui/hud.ts';
import { OnboardingStore, selectOnboardingStep, type OnboardingContext } from '../src/ui/onboardingGuide.ts';
import {
  computeCentralArcAvoidRects,
  doesRectIntersectAny,
  resolveMarkerRectCollisions,
  type MarkerCollisionCandidate,
} from '../src/ui/poiHudMarkers.ts';
import { SettingsModal } from '../src/ui/settingsModal.ts';
import {
  DEFAULT_GLOW_SETTINGS,
  SettingsStore,
  type HudDensityPreset,
} from '../src/ui/settingsStore.ts';
import { APP_VERSION } from '../src/version.ts';

class MockClassList {
  private readonly classes = new Set<string>();

  add(...tokens: string[]): void {
    for (const token of tokens) {
      if (token) this.classes.add(token);
    }
  }

  remove(...tokens: string[]): void {
    for (const token of tokens) {
      this.classes.delete(token);
    }
  }

  toggle(token: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.classes.has(token)) {
        this.classes.delete(token);
        return false;
      }
      this.classes.add(token);
      return true;
    }
    if (force) {
      this.classes.add(token);
      return true;
    }
    this.classes.delete(token);
    return false;
  }

  contains(token: string): boolean {
    return this.classes.has(token);
  }

  setFromString(value: string): void {
    this.classes.clear();
    for (const token of value.split(/\s+/)) {
      if (token) this.classes.add(token);
    }
  }
}

class MockElement {
  id = '';
  tagName: string;
  type = '';
  value = '';
  title = '';
  disabled = false;
  private _innerHTML = '';
  private _textContent: string | null = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> & { setProperty?: (k: string, v: string) => void } = {};
  classList = new MockClassList();
  attributes = new Map<string, string>();
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    this.style.setProperty = (k: string, v: string) => {
      this.style[k] = v;
    };
  }

  get className(): string {
    return '';
  }

  set className(val: string) {
    this.classList.setFromString(val);
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    this.parseLightHtml(html);
  }

  get textContent(): string | null {
    return this._textContent;
  }

  set textContent(val: string | null) {
    this._textContent = val;
  }

  private parseLightHtml(html: string): void {
    const tagRe = /<(div|button|span|input|select|option|section|header|footer|h\d|p|svg|path|circle|line|polyline|polygon|text)([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(html)) !== null) {
      const child = new MockElement(m[1]!);
      const attrs = m[2] ?? '';
      const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrs)) !== null) {
        const k = am[1]!;
        const v = am[2]!;
        child.setAttribute(k, v);
        if (k === 'class') child.classList.setFromString(v);
        if (k.startsWith('data-')) {
          const camel = k
            .slice(5)
            .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
          child.dataset[camel] = v;
        }
      }
      child.parentElement = this;
      this.children.push(child);
    }
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  append(...nodes: (MockElement | string)[]): void {
    for (const node of nodes) {
      if (node instanceof MockElement) {
        this.appendChild(node);
      }
    }
  }

  removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    child.parentElement = null;
    return child;
  }

  remove(): void {
    if (!this.parentElement) return;
    this.parentElement.removeChild(this);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchClick(): void {
    const evt = { target: this, preventDefault: () => {}, stopPropagation: () => {} };
    for (const fn of this.listeners.get('click') ?? []) {
      fn(evt);
    }
  }

  matchesSelector(selector: string): boolean {
    const refMatch = selector.match(/^\[data-ref="([^"]+)"\]$/);
    if (refMatch) return this.attributes.get('data-ref') === refMatch[1];

    const actionMatch = selector.match(/^\[data-action="([^"]+)"\]$/);
    if (actionMatch) return this.attributes.get('data-action') === actionMatch[1];

    const segMatch = selector.match(/^\[data-seg="([^"]+)"\]$/);
    if (segMatch) return this.attributes.get('data-seg') === segMatch[1];

    const toggleMatch = selector.match(/^\[data-toggle="([^"]+)"\]$/);
    if (toggleMatch) return this.attributes.get('data-toggle') === toggleMatch[1];

    const valMatch = selector.match(/^\[data-val="([^"]+)"\]$/);
    if (valMatch) return this.attributes.get('data-val') === valMatch[1];

    if (selector.startsWith('.')) {
      return this.classList.contains(selector.slice(1));
    }
    return false;
  }

  querySelector(selector: string): MockElement | null {
    const all = this.querySelectorAll(selector);
    return all[0] ?? null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const parts = selector.trim().split(/\s+/);
    const matches: MockElement[] = [];
    const walk = (node: MockElement): void => {
      for (const child of node.children) {
        if (parts.length === 1) {
          if (child.matchesSelector(parts[0]!)) matches.push(child);
        } else if (parts.length === 2) {
          if (child.matchesSelector(parts[1]!)) {
            matches.push(child);
          }
        }
        walk(child);
      }
    };
    walk(this);
    return matches;
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (cur.matchesSelector(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
}

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function installMockDom(): {
  container: MockElement;
  storage: MemoryStorage;
  winListeners: Map<string, Set<(e: unknown) => void>>;
  cleanup: () => void;
} {
  const prevDoc = (globalThis as unknown as { document?: unknown }).document;
  const prevWin = (globalThis as unknown as { window?: unknown }).window;
  const head = new MockElement('HEAD');
  const body = new MockElement('BODY');
  const container = new MockElement('DIV');
  body.appendChild(container);
  const byId = new Map<string, MockElement>();
  const winListeners = new Map<string, Set<(e: unknown) => void>>();
  const storage = new MemoryStorage();

  const mockDoc = {
    head,
    body,
    documentElement: new MockElement('HTML'),
    pointerLockElement: null,
    createElement: (tag: string) => new MockElement(tag),
    getElementById: (id: string) => {
      if (byId.has(id)) return byId.get(id)!;
      for (const ch of head.children) {
        if (ch.id === id) return ch;
      }
      return null;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    exitPointerLock: () => {},
  };

  const mockWin = {
    innerWidth: 1280,
    innerHeight: 720,
    localStorage: storage,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      winListeners.get(type)?.delete(fn);
    },
  };

  (globalThis as unknown as { document: unknown }).document = mockDoc;
  (globalThis as unknown as { window: unknown }).window = mockWin;

  return {
    container,
    storage,
    winListeners,
    cleanup: () => {
      (globalThis as unknown as { document?: unknown }).document = prevDoc;
      (globalThis as unknown as { window?: unknown }).window = prevWin;
    },
  };
}

function makeStandings(weaversStanding = 25) {
  return [
    {
      factionId: 'architects' as const,
      shortCode: 'ARC' as const,
      displayName: 'Architects',
      cssColor: '#ff2b55',
      standing: 0,
      stance: 'neutral' as const,
    },
    {
      factionId: 'weavers' as const,
      shortCode: 'WVR' as const,
      displayName: 'Weavers',
      cssColor: '#2ee6ff',
      standing: weaversStanding,
      stance: (weaversStanding >= 35 ? 'allied' : 'neutral') as 'allied' | 'neutral',
    },
    {
      factionId: 'reclaimers' as const,
      shortCode: 'REC' as const,
      displayName: 'Reclaimers',
      cssColor: '#ff8a1f',
      standing: 0,
      stance: 'neutral' as const,
    },
    {
      factionId: 'archivists' as const,
      shortCode: 'ARV' as const,
      displayName: 'Archivists',
      cssColor: '#ffdf4d',
      standing: 0,
      stance: 'neutral' as const,
    },
  ];
}

function makeHudState(overrides: Partial<HudUpdateState> = {}): HudUpdateState {
  return {
    dt: 0.016,
    hudPreset: 'standard',
    competitiveArena: false,
    peekFactionsHeld: false,
    speed: 42,
    maxSpeed: 88,
    boosting: false,
    energy: 92,
    maxEnergy: 100,
    energyLockedOut: false,
    lockoutRemaining: 0,
    activeFormId: 'cycle',
    integrity: 100,
    maxIntegrity: 100,
    quantaBalance: 120,
    mode: 'normal',
    isFirstPerson: false,
    muted: false,
    reticleNdcX: 0,
    reticleNdcY: 0,
    biomeLabel: 'ORIGAMI REACH',
    biomeAccent: '#2ee6ff',
    factionStandings: makeStandings(25),
    alliedPerkLabels: [],
    ...overrides,
  };
}

function makeBoostDockState(overrides: Partial<BoostDockState> = {}): BoostDockState {
  return {
    activeFormId: 'cycle',
    mode: 'normal',
    boosting: false,
    energyAvailable: true,
    quanta: 50,
    activeOverclocks: [],
    unlockedOverclocks: [],
    overdriveActive: false,
    overdriveRemainingSec: 0,
    overdriveCooldownSec: 0,
    integrity: 100,
    maxIntegrity: 100,
    repairCooldownSec: 0,
    drainPerSec: 0,
    activeCoreCount: 0,
    totalCoreTiers: 0,
    brownOut: false,
    hudPreset: 'standard',
    visible: true,
    ...overrides,
  };
}

describe('Glow v0.047 Phase 1 — Calm Gameplay HUD, Progressive Disclosure & HUD Density Presets', () => {
  let domCleanup: (() => void) | null = null;

  afterEach(() => {
    domCleanup?.();
    domCleanup = null;
  });

  it('defaults hudPreset to standard and showHints to false, with clean localStorage round-trip and sanitization', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    expect(DEFAULT_GLOW_SETTINGS.hudPreset).toBe('standard');
    expect(DEFAULT_GLOW_SETTINGS.showHints).toBe(false);

    const store = new SettingsStore();
    expect(store.get().hudPreset).toBe('standard');
    expect(store.get().showHints).toBe(false);

    for (const preset of ['minimal', 'tactical', 'standard'] as const satisfies readonly HudDensityPreset[]) {
      store.update({ hudPreset: preset });
      const reloaded = new SettingsStore();
      expect(reloaded.get().hudPreset).toBe(preset);
    }

    dom.storage.setItem('glow.settings.v1', JSON.stringify({ hudPreset: 'ultra_noisy', showHints: 'yes' }));
    const sanitized = new SettingsStore();
    expect(sanitized.get().hudPreset).toBe('standard');
    expect(sanitized.get().showHints).toBe(false);

    const explicit = new SettingsStore({ hudPreset: 'minimal', showHints: true });
    expect(explicit.get().hudPreset).toBe('minimal');
    expect(explicit.get().showHints).toBe(true);
  });

  it('declutters live HUD: strictly 4 top-right buttons, clean top-left pill, no duplicate Quanta, no WASD Drive morph hint, and 4 Match Modes on Title Screen', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    const hud = new GlowHud(dom.container as unknown as HTMLElement);
    const root = dom.container.children[0]!;
    const html = root.innerHTML;

    // Strictly 4 buttons in .glow-hud-top-actions: MAP [M], MODS [B], NET [P], MENU [ESC]
    const topActionsMatch = html.match(/<div class="glow-hud-top-actions">([\s\S]*?)<\/div>/);
    expect(topActionsMatch).not.toBeNull();
    const topActionsHtml = topActionsMatch![1]!;
    const buttonRefs = Array.from(topActionsHtml.matchAll(/data-ref="([^"]+)"/g)).map((m) => m[1]);
    expect(buttonRefs).toEqual(['worldMapBtn', 'upgradesBtn', 'multiplayerBtn', 'settingsBtn']);
    const topActionsText = topActionsHtml.replace(/<[^>]+>/g, '');
    expect(topActionsText).toContain('MAP [M]');
    expect(topActionsText).toContain('MODS [B]');
    expect(topActionsText).toContain('NET [P]');
    expect(topActionsText).toContain('MENU [ESC]');
    expect(topActionsText).not.toContain('SAVES');
    expect(topActionsText).not.toContain('GUIDE');
    expect(topActionsText).not.toContain('3D [I]');
    expect(topActionsText).not.toContain('NEW');

    // Clean top-left status bar: NO V0.04x, 3P, SFX, HOMING dev chrome
    const statusMatch = html.match(/<div class="glow-hud-status">([\s\S]*?)<\/div>/);
    expect(statusMatch).not.toBeNull();
    const statusHtml = statusMatch![1]!;
    expect(statusHtml).toContain('data-ref="statusMode"');
    expect(statusHtml).toContain('data-ref="statusQuanta"');
    expect(statusHtml).toContain('data-ref="campaignCoresPill"');
    expect(statusHtml).not.toContain('data-ref="statusVersion"');
    expect(statusHtml).not.toContain('data-ref="statusCam"');
    expect(statusHtml).not.toContain('data-ref="statusAudio"');
    expect(statusHtml).not.toContain('data-ref="statusTargeting"');
    expect(statusHtml).not.toContain('HOMING');

    // No duplicate QUANTA inside Faction Standing panel
    const factionsMatch = html.match(/<div class="glow-hud-factions[^"]*" data-ref="factionsPanel">([\s\S]*?)<\/div>\s*<\/div>/);
    expect(factionsMatch).not.toBeNull();
    expect(factionsMatch![1]).not.toContain('factionQuanta');
    expect(factionsMatch![1]).not.toContain('QUANTA');

    // No clipped "WASD Drive" sub-row in Morph Bar
    const formMetaMatch = html.match(/<div class="glow-hud-form-meta">([\s\S]*?)<\/div>/);
    expect(formMetaMatch).not.toBeNull();
    expect(formMetaMatch![1]).not.toContain('formHint');
    expect(formMetaMatch![1]).not.toContain('WASD Drive');
    expect(formMetaMatch![1]).toContain('data-ref="formWeapon"');
    expect(formMetaMatch![1]).toContain('data-ref="vehicleAbilityBtn"');

    // Title Screen Multiplayer card says 4 Match Modes (Grid War · Citadel · CTF · Tournament)
    expect(html).toContain('4 Match Modes');
    expect(html).toContain('Grid War');
    expect(html).toContain('CTF');
    expect(html).toContain('Tournament');
    expect(html).not.toContain('3 Match Modes');

    hud.dispose();
  });

  it('exposes Quick Access buttons, version badge, and 3-pill HUD Density selector in SettingsModal while preserving all live hotkeys + Tab peek', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    const store = new SettingsStore();
    const onOpenHangar = vi.fn();
    const onOpenFieldGuide = vi.fn();
    const onOpenSaves = vi.fn();
    const onOpenChangelog = vi.fn();

    const modal = new SettingsModal(dom.container as unknown as HTMLElement, store, {
      onOpenHangar,
      onOpenFieldGuide,
      onOpenSaves,
      onOpenChangelog,
    });
    const modalRoot = dom.container.children[0]!;
    const renderedText = modalRoot.innerHTML.replace(/<[^>]+>/g, '');
    expect(modalRoot.innerHTML).toContain(`v${APP_VERSION}`);
    expect(renderedText).toContain('3D VEHICLE HANGAR [I]');
    expect(renderedText).toContain('FIELD GUIDE [H]');
    expect(renderedText).toContain('SAVES [K]');
    expect(modalRoot.innerHTML).toContain('RELEASE NOTES');
    expect(modalRoot.innerHTML).toContain('data-seg="hudPreset"');
    expect(modalRoot.innerHTML).toContain('MINIMAL');
    expect(modalRoot.innerHTML).toContain('STANDARD');
    expect(modalRoot.innerHTML).toContain('TACTICAL');

    modalRoot.querySelector('[data-action="open-hangar"]')?.dispatchClick();
    modalRoot.querySelector('[data-action="open-field-guide"]')?.dispatchClick();
    modalRoot.querySelector('[data-action="open-saves"]')?.dispatchClick();
    modalRoot.querySelector('[data-action="open-changelog"]')?.dispatchClick();
    expect(onOpenHangar).toHaveBeenCalledTimes(1);
    expect(onOpenFieldGuide).toHaveBeenCalledTimes(1);
    expect(onOpenSaves).toHaveBeenCalledTimes(1);
    expect(onOpenChangelog).toHaveBeenCalledTimes(1);
    modal.dispose();

    // Verify all hotkeys (I, H, K, P, B, M, Escape) and Tab peek remain 100% functional
    const onI = vi.fn();
    const onH = vi.fn();
    const onK = vi.fn();
    const onP = vi.fn();
    const onB = vi.fn();
    const onM = vi.fn();
    const onEsc = vi.fn();
    const onTabPeekChange = vi.fn();
    const canvas = new MockElement('CANVAS');
    const input: PlayerInputState = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      boost: false,
      jump: false,
      descend: false,
      fire: false,
    };

    const bindings = installInputBindings({
      canvas: canvas as unknown as HTMLCanvasElement,
      input,
      isPlaying: () => true,
      isAnyModalOpen: () => false,
      getActiveFormId: () => 'cycle' as PlayerFormId,
      getGameMode: () => 'normal',
      getInvertLookY: () => false,
      unlockAudio: () => {},
      toggleMute: () => {},
      resetAllInputs: () => {},
      clearDebugForcedSpeed: () => {},
      onEscapePressed: onEsc,
      onOpenSaveLoad: onK,
      onOpenUpgrades: onB,
      onOpenMultiplayer: onP,
      onOpenWorldMap: onM,
      onOpenFieldGuide: onH,
      onOpenVehicleHangar: onI,
      onOpenSignals: () => {},
      onToggleTelemetry: () => {},
      onCycleTabLock: () => {},
      onClearTargetLock: () => {},
      onTabPeekChange,
      onExecuteSync: () => {},
      onToggleOverclockSlot: () => {},
      onMorphForm: () => {},
      onRecompileSafeAnchor: () => {},
      onFireWeapon: () => {},
      onWheelZoom: () => {},
      onPointerNdc: () => {},
      onCameraLookMove: () => {},
      onCameraPitchDelta: () => {},
      onWindowResize: () => {},
    });

    const fireKey = (type: 'keydown' | 'keyup', code: string) => {
      for (const fn of dom.winListeners.get(type) ?? []) {
        fn({ code, repeat: false, shiftKey: false, preventDefault: () => {}, target: null });
      }
    };
    fireKey('keydown', 'KeyI');
    fireKey('keydown', 'KeyH');
    fireKey('keydown', 'KeyK');
    fireKey('keydown', 'KeyP');
    fireKey('keydown', 'KeyB');
    fireKey('keydown', 'KeyM');
    fireKey('keydown', 'Escape');
    fireKey('keydown', 'Tab');
    fireKey('keyup', 'Tab');

    expect(onI).toHaveBeenCalledTimes(1);
    expect(onH).toHaveBeenCalledTimes(1);
    expect(onK).toHaveBeenCalledTimes(1);
    expect(onP).toHaveBeenCalledTimes(1);
    expect(onB).toHaveBeenCalledTimes(1);
    expect(onM).toHaveBeenCalledTimes(1);
    expect(onEsc).toHaveBeenCalledTimes(1);
    expect(onTabPeekChange).toHaveBeenNthCalledWith(1, true);
    expect(onTabPeekChange).toHaveBeenNthCalledWith(2, false);
    bindings.dispose();
  });

  it('auto-hides Faction Standing in standard, peeks 4.5s on standing change or Tab, shows permanently in tactical, and suppresses in minimal & competitive arenas', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    const hud = new GlowHud(dom.container as unknown as HTMLElement);
    const root = dom.container.children[0]!;

    // Initial baseline in standard preset -> stays hidden
    hud.update(makeHudState({ hudPreset: 'standard', dt: 0.016, factionStandings: makeStandings(25) }));
    expect(hud.isFactionsPanelVisible()).toBe(false);

    // Standing change -> peeks for 4.5s
    hud.update(makeHudState({ hudPreset: 'standard', dt: 0.016, factionStandings: makeStandings(40) }));
    expect(hud.isFactionsPanelVisible()).toBe(true);

    // After 4.75s (19 frames of 0.25s) with no further changes -> fades back to hidden
    for (let i = 0; i < 19; i += 1) {
      hud.update(makeHudState({ hudPreset: 'standard', dt: 0.25, factionStandings: makeStandings(40) }));
    }
    expect(hud.isFactionsPanelVisible()).toBe(false);

    // Holding Tab reveals panel in standard; releasing hides it
    hud.update(makeHudState({ hudPreset: 'standard', peekFactionsHeld: true, dt: 0.016, factionStandings: makeStandings(40) }));
    expect(hud.isFactionsPanelVisible()).toBe(true);
    hud.update(makeHudState({ hudPreset: 'standard', peekFactionsHeld: false, dt: 0.016, factionStandings: makeStandings(40) }));
    expect(hud.isFactionsPanelVisible()).toBe(false);

    // Tactical preset shows panel permanently in open world
    hud.update(makeHudState({ hudPreset: 'tactical', competitiveArena: false, dt: 0.016, factionStandings: makeStandings(40) }));
    expect(hud.isFactionsPanelVisible()).toBe(true);

    // Minimal preset hides panel even if Tab is held
    hud.update(makeHudState({ hudPreset: 'minimal', peekFactionsHeld: true, dt: 0.016, factionStandings: makeStandings(40) }));
    expect(hud.isFactionsPanelVisible()).toBe(false);
    expect(root.classList.contains('hud-preset-minimal')).toBe(true);

    // Competitive arenas ALWAYS suppress Faction Standing across ALL presets (even tactical!)
    for (const preset of ['minimal', 'standard', 'tactical'] as const) {
      hud.update(makeHudState({ hudPreset: preset, competitiveArena: true, peekFactionsHeld: true, dt: 0.016, factionStandings: makeStandings(40) }));
      expect(hud.isFactionsPanelVisible()).toBe(false);
      expect(root.classList.contains('competitive-arena')).toBe(true);
    }

    hud.dispose();
  });

  it('progressively hides locked Overclock slots in standard Boost Dock, shows them in tactical, hides dock in minimal, and deduplicates BOOST on tablet touch', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    const dock = new BoostDockOverlay(dom.container as unknown as HTMLElement);
    dock.setVisible(true);

    // Standard preset with 0 unlocked overclocks: both overclock buttons are hidden
    dock.update(makeBoostDockState({ hudPreset: 'standard', unlockedOverclocks: [] }));
    const root = dom.container.children[0]!;
    const ocBtns = root.querySelectorAll('.gvec-bdock-oc');
    expect(ocBtns.length).toBe(2);
    expect(ocBtns[0]!.style.display).toBe('none');
    expect(ocBtns[1]!.style.display).toBe('none');

    // Unlock one overclock in standard -> only the unlocked slot shows
    dock.update(makeBoostDockState({ hudPreset: 'standard', unlockedOverclocks: ['cycle_twin_bolt'] }));
    expect(ocBtns[0]!.style.display).toBe('');
    expect(ocBtns[1]!.style.display).toBe('none');

    // Tactical preset -> both slots visible (including locked placeholder)
    dock.update(makeBoostDockState({ hudPreset: 'tactical', unlockedOverclocks: ['cycle_twin_bolt'] }));
    expect(ocBtns[0]!.style.display).toBe('');
    expect(ocBtns[1]!.style.display).toBe('');

    // Minimal preset -> entire Boost Dock hidden
    dock.update(makeBoostDockState({ hudPreset: 'minimal', unlockedOverclocks: ['cycle_twin_bolt'] }));
    expect(dock.isVisible()).toBe(false);
    expect(root.classList.contains('hidden')).toBe(true);

    // Tablet touch CSS hides duplicate BOOST pill inside Boost Dock
    expect(BOOST_DOCK_CSS).toContain('body.glow-touch-active .gvec-boost-dock .gvec-bdock-boost');
    dock.dispose();
  });

  it('auto-hides onboarding GUIDE whenever a Match Briefing, Boss Bar, or Celebration/Status Banner is active', () => {
    const store = new OnboardingStore(new MemoryStorage());
    const baseCtx: OnboardingContext = {
      elapsedPlaySec: 4,
      speed: 25,
      boosting: false,
      cameraZoomChanged: false,
      activeFormId: 'cycle',
      unlockedFormCount: 1,
      nearMirrorMonolith: false,
      nearElasticBumper: false,
      nearRelicShrine: false,
      nearFriendlyActorOrGate: false,
      modalOpen: false,
      bannerActive: false,
    };
    expect(selectOnboardingStep(store, baseCtx)).not.toBeNull();
    expect(selectOnboardingStep(store, { ...baseCtx, bannerActive: true })).toBeNull();
  });

  it('pushes 3D floating pilot nameplates cleanly out of the central Speed/Energy arc safe zone', () => {
    const avoidRects = computeCentralArcAvoidRects(1280, 720);
    expect(avoidRects.length).toBe(2);
    const rightEnergyArc = avoidRects[1]!;

    // Place a pilot nameplate dead-center on the "86 ENERGY" readout box
    const nameplateOnEnergy: MarkerCollisionCandidate<string> = {
      id: 'ai_crag',
      x: rightEnergyArc.x,
      y: rightEnergyArc.y,
      halfW: 76,
      halfH: 12,
      payload: 'ai_crag',
    };

    const resolved = resolveMarkerRectCollisions([nameplateOnEnergy], {
      bounds: { minX: 16, maxX: 1264, minY: 64, maxY: 656 },
      avoidRects,
      passes: 5,
    });
    expect(resolved.length).toBe(1);
    const out = resolved[0]!;
    expect(
      doesRectIntersectAny(
        { x: out.x, y: out.y, halfW: out.halfW, halfH: out.halfH },
        avoidRects,
        0,
      ),
    ).toBe(false);
  });

  it('lists Q as Vehicle Signature Ability and TAB / SHIFT+TAB as Lock / Clear Target in Field Manual Chapter 1', () => {
    const dom = installMockDom();
    domCleanup = dom.cleanup;

    const guide = new FieldGuideModal(dom.container as unknown as HTMLElement);
    guide.open();
    const html = dom.container.children[0]!.innerHTML;
    expect(html).toContain('Vehicle Signature Ability');
    expect(html).toContain('Auto-Run (Cruise Toggle)');
    expect(html).toContain('F11 / U');
    expect(html).toContain('Safe Respawn / Mute');
    expect(html).toContain('TAB / SHIFT+TAB');
    expect(html).toContain('Lock / Clear Target');
    expect(html).not.toContain('TAB / Q');
    expect(html).not.toContain('TAB/Q');
    guide.dispose();
  });
});
