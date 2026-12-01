import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORM_OVERCLOCKS, OVERCLOCK_UNLOCK_COST } from '../src/player/upgradeSystem.ts';
import {
  BOOST_DOCK_CSS,
  BOOST_DOCK_STYLE_ID,
  BoostDockOverlay,
  PIP_ACTIVE_GLYPH,
  PIP_INACTIVE_GLYPH,
  formatBoostDockCoreLabel,
  formatBoostDockReactorReadout,
  formatOverdriveBadge,
  formatRepairBadge,
  getActiveFormOverclockSlots,
  type BoostDockCallbacks,
  type BoostDockState,
} from '../src/ui/boostDock.ts';
import {
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  installGlobalMouseCapture,
  isEditableTextTarget,
} from '../src/ui/designTokens.ts';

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
  private _textContent: string | null = '';
  textWriteCount = 0;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = new MockClassList();
  attributes = new Map<string, string>();
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  private readonly listeners = new Map<string, Set<EventListener>>();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get textContent(): string | null {
    return this._textContent;
  }

  set textContent(value: string | null) {
    this._textContent = value;
    this.textWriteCount += 1;
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentElement = null;
    }
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, listener: EventListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set<EventListener>();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  findByRef(ref: string): MockElement | null {
    if (this.dataset['ref'] === ref) {
      return this;
    }
    for (const child of this.children) {
      const found = child.findByRef(ref);
      if (found) return found;
    }
    return null;
  }

  dispatch(
    type: string,
    event: Record<string, unknown> = {},
  ): { defaultPrevented: boolean; stopped: boolean } {
    let defaultPrevented = false;
    let stopped = false;
    const synthetic = {
      type,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      preventDefault: () => {
        defaultPrevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
      ...event,
    } as unknown as Event;

    const handlers = [...(this.listeners.get(type) ?? [])];
    for (const handler of handlers) {
      handler(synthetic);
    }
    return { defaultPrevented, stopped };
  }
}

interface MockDomEnv {
  head: MockElement;
  body: MockElement;
  container: MockElement;
  stylesById: Map<string, MockElement>;
  windowListeners: Map<string, Set<EventListener>>;
  dispatchWindow(type: string): void;
}

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

function installMockDom(): MockDomEnv {
  const head = new MockElement('head');
  const body = new MockElement('body');
  const container = new MockElement('div');
  body.appendChild(container);
  const stylesById = new Map<string, MockElement>();
  const windowListeners = new Map<string, Set<EventListener>>();

  const originalHeadAppend = head.appendChild.bind(head);
  head.appendChild = (child: MockElement): MockElement => {
    originalHeadAppend(child);
    if (child.id) {
      stylesById.set(child.id, child);
    }
    return child;
  };

  const mockDocument = {
    head,
    body,
    getElementById: (id: string): MockElement | null => stylesById.get(id) ?? null,
    createElement: (tag: string): MockElement => new MockElement(tag),
  };

  const mockWindow = {
    addEventListener(type: string, listener: EventListener): void {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set<EventListener>();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: EventListener): void {
      windowListeners.get(type)?.delete(listener);
    },
  };

  Object.defineProperty(globalThis, 'document', {
    value: mockDocument,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  });

  return {
    head,
    body,
    container,
    stylesById,
    windowListeners,
    dispatchWindow(type: string): void {
      const handlers = [...(windowListeners.get(type) ?? [])];
      for (const handler of handlers) {
        handler({ type } as Event);
      }
    },
  };
}

function restoreDom(): void {
  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, 'document', originalDocumentDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>)['document'];
  }
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>)['window'];
  }
}

function makeState(overrides: Partial<BoostDockState> = {}): BoostDockState {
  return {
    activeFormId: 'cycle',
    mode: 'normal',
    boosting: false,
    energyAvailable: true,
    quanta: 180,
    drainPerSec: 0,
    heatLevel: 'idle',
    brownOut: false,
    activeCoreCount: 0,
    totalCoreTiers: 0,
    activeOverclocks: [],
    unlockedOverclocks: ['cycle_twin_bolt', 'cycle_hardlight_wake'],
    overdriveActive: false,
    overdriveRemainingSec: 0,
    overdriveCooldownSec: 0,
    integrity: 100,
    maxIntegrity: 100,
    repairCooldownSec: 0,
    visible: true,
    ...overrides,
  };
}

afterEach(() => {
  restoreDom();
  vi.restoreAllMocks();
});

describe('Boost Dock pure helpers', () => {
  it('returns exact contextual overclock slots and Z/X key hints for all 4 PlayerFormIds with 0 Q/s drain & 180 Q unlock cost', () => {
    const cycleSlots = getActiveFormOverclockSlots('cycle');
    expect(cycleSlots.map((s) => ({ id: s.id, shortLabel: s.shortLabel, keyHint: s.keyHint }))).toEqual([
      { id: 'cycle_twin_bolt', shortLabel: 'TWIN BOLT', keyHint: 'Z' },
      { id: 'cycle_hardlight_wake', shortLabel: 'LIGHT WAKE', keyHint: 'X' },
    ]);
    expect(cycleSlots[0]?.drainPerSec).toBe(0);
    expect(cycleSlots[0]?.unlockCost).toBe(OVERCLOCK_UNLOCK_COST);
    expect(cycleSlots[0]?.tooltip).toContain(`${FORM_OVERCLOCKS.cycle_twin_bolt.unlockCost} Q`);

    const prismSlots = getActiveFormOverclockSlots('hover_prism');
    expect(prismSlots.map((s) => ({ id: s.id, shortLabel: s.shortLabel, keyHint: s.keyHint }))).toEqual([
      { id: 'prism_refraction_split', shortLabel: 'SPLIT BEAM', keyHint: 'Z' },
    ]);

    const deltaSlots = getActiveFormOverclockSlots('delta_wing');
    expect(deltaSlots.map((s) => ({ id: s.id, shortLabel: s.shortLabel, keyHint: s.keyHint }))).toEqual([
      { id: 'delta_storm_salvo', shortLabel: '5-LOCK SALVO', keyHint: 'Z' },
    ]);

    const siegeSlots = getActiveFormOverclockSlots('siege_monolith');
    expect(siegeSlots.map((s) => ({ id: s.id, shortLabel: s.shortLabel, keyHint: s.keyHint }))).toEqual([
      { id: 'siege_seismic_aftershock', shortLabel: '24M AFTERSHOCK', keyHint: 'Z' },
      { id: 'siege_repulsor_nova', shortLabel: 'REPULSOR NOVA', keyHint: 'X' },
    ]);
  });

  it('formats Core labels, reactor readouts, Overdrive badges, and Field Repair badges cleanly', () => {
    expect(formatBoostDockCoreLabel(0, 0)).toBe('CORE OFF');
    expect(formatBoostDockCoreLabel(4, 4)).toBe('CORE T1');
    expect(formatBoostDockCoreLabel(4, 8)).toBe('CORE T2');
    expect(formatBoostDockCoreLabel(4, 12)).toBe('CORE T3');
    expect(formatBoostDockCoreLabel(2, 2)).toBe('CORE 2×T1');
    expect(formatBoostDockCoreLabel(3, 5)).toBe('CORE 3·T5');
    expect(formatBoostDockCoreLabel(Number.NaN, -4)).toBe('CORE OFF');

    expect(formatBoostDockReactorReadout('normal', 245.9, 0)).toBe('◈ 245 Q');
    expect(formatBoostDockReactorReadout('rogue', 0, 0)).toBe('◈ 0 Q');
    expect(formatBoostDockReactorReadout('sandbox', 999, 0)).toBe('◈ FREE');

    expect(formatOverdriveBadge('normal', false, 0, 0)).toBe('80Q');
    expect(formatOverdriveBadge('sandbox', false, 0, 0)).toBe('0Q');
    expect(formatOverdriveBadge('normal', true, 13.2, 0)).toBe('14S');
    expect(formatOverdriveBadge('normal', false, 0, 4.1)).toBe('CD 5S');

    expect(formatRepairBadge('normal', false, 0)).toBe('+45 HP · 60Q');
    expect(formatRepairBadge('sandbox', false, 0)).toBe('+45 HP · 0Q');
    expect(formatRepairBadge('normal', true, 0)).toBe('FULL');
    expect(formatRepairBadge('normal', false, 6.2)).toBe('CD 7S');
  });
});

describe('BoostDockOverlay headless Node lifecycle', () => {
  it('operates safely as a no-op when document is undefined', () => {
    expect(typeof document).toBe('undefined');

    const callbacks: BoostDockCallbacks = {
      onBoostHoldChange: vi.fn(),
      onToggleOverclock: vi.fn(),
      onTriggerOverdrive: vi.fn(),
      onTriggerFieldRepair: vi.fn(),
      onOpenAllMods: vi.fn(),
    };

    const dock = new BoostDockOverlay(null, callbacks);
    expect(dock.isVisible()).toBe(true);
    expect(dock.isBoostHeld()).toBe(false);

    expect(() => {
      dock.update(makeState({ boosting: true, overdriveActive: true, overdriveRemainingSec: 12 }));
      dock.flashRepair();
      dock.setVisible(false);
      dock.resetInputs();
      dock.setVisible(true);
      dock.dispose();
      dock.dispose();
      dock.update(makeState({ visible: false }));
    }).not.toThrow();

    expect(callbacks.onBoostHoldChange).not.toHaveBeenCalled();
    expect(callbacks.onToggleOverclock).not.toHaveBeenCalled();
    expect(callbacks.onTriggerOverdrive).not.toHaveBeenCalled();
    expect(callbacks.onTriggerFieldRepair).not.toHaveBeenCalled();
    expect(callbacks.onOpenAllMods).not.toHaveBeenCalled();
  });
});

describe('BoostDockOverlay DOM rendering, interactions, Overdrive Surge & Field Repair', () => {
  it('injects design tokens and Boost Dock styles with Overdrive pulse, Repair flash, and responsive rules', () => {
    const env = installMockDom();
    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement);

    expect(env.stylesById.has(GLOW_DESIGN_SYSTEM_STYLE_ID)).toBe(true);
    expect(env.stylesById.has(BOOST_DOCK_STYLE_ID)).toBe(true);
    expect(BOOST_DOCK_CSS).toContain('@keyframes gvecBoostGlow');
    expect(BOOST_DOCK_CSS).toContain('@keyframes gvecOverdrivePulse');
    expect(BOOST_DOCK_CSS).toContain('@keyframes gvecRepairFlash');
    expect(BOOST_DOCK_CSS).toContain('@media (max-width: 1120px)');

    const root = env.container.findByRef('boostDock');
    expect(root).not.toBeNull();
    expect(root?.classList.contains('gvec-boost-dock')).toBe(true);

    dock.dispose();
  });

  it('handles press-and-hold on [SHIFT] BOOST across pointerdown/up/leave/cancel/blur and stops propagation', () => {
    const env = installMockDom();
    const onBoostHoldChange = vi.fn();
    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement, {
      onBoostHoldChange,
    });

    const boostBtn = env.container.findByRef('boostBtn');
    const boostPip = env.container.findByRef('boostPip');
    expect(boostBtn).not.toBeNull();
    expect(boostPip?.textContent).toBe(PIP_INACTIVE_GLYPH);

    boostBtn!.dispatch('pointerdown', { pointerType: 'mouse', button: 2, pointerId: 9 });
    expect(onBoostHoldChange).not.toHaveBeenCalled();
    expect(dock.isBoostHeld()).toBe(false);

    const downRes = boostBtn!.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(downRes.stopped).toBe(true);
    expect(downRes.defaultPrevented).toBe(true);
    expect(onBoostHoldChange).toHaveBeenCalledTimes(1);
    expect(onBoostHoldChange).toHaveBeenLastCalledWith(true);
    expect(dock.isBoostHeld()).toBe(true);
    expect(boostBtn!.classList.contains('held')).toBe(true);
    expect(boostPip?.textContent).toBe(PIP_ACTIVE_GLYPH);

    const upRes = boostBtn!.dispatch('pointerup', { pointerId: 1 });
    expect(upRes.stopped).toBe(true);
    expect(onBoostHoldChange).toHaveBeenLastCalledWith(false);
    expect(dock.isBoostHeld()).toBe(false);
    expect(boostBtn!.classList.contains('held')).toBe(false);
    expect(boostPip?.textContent).toBe(PIP_INACTIVE_GLYPH);

    boostBtn!.dispatch('pointerdown', { pointerId: 2 });
    boostBtn!.dispatch('pointerleave', { pointerId: 2 });
    expect(onBoostHoldChange).toHaveBeenLastCalledWith(false);

    boostBtn!.dispatch('pointerdown', { pointerId: 3 });
    boostBtn!.dispatch('pointercancel', { pointerId: 3 });
    expect(onBoostHoldChange).toHaveBeenLastCalledWith(false);

    boostBtn!.dispatch('pointerdown', { pointerId: 4 });
    env.dispatchWindow('blur');
    expect(dock.isBoostHeld()).toBe(false);

    boostBtn!.dispatch('pointerdown', { pointerId: 5 });
    dock.setVisible(false);
    expect(dock.isBoostHeld()).toBe(false);

    dock.dispose();
  });

  it('triggers onToggleOverclock for active form slots [Z]/[X] and shows LOCKED · 180Q vs OFF ◇ / ON ◆', () => {
    const env = installMockDom();
    const onToggleOverclock = vi.fn();
    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement, {
      onToggleOverclock,
    });

    const slot0 = env.container.findByRef('overclockSlot0')!;
    const slot0Status = env.container.findByRef('overclockStatus0')!;
    const slot0Pip = env.container.findByRef('overclockPip0')!;
    const slot1 = env.container.findByRef('overclockSlot1')!;

    // Locked overclock with insufficient Quanta (< 180Q) -> LOCKED · 180Q + dimmed
    dock.update(
      makeState({
        activeFormId: 'cycle',
        quanta: 100,
        unlockedOverclocks: [],
        activeOverclocks: [],
      }),
    );
    expect(slot0.classList.contains('locked')).toBe(true);
    expect(slot0.classList.contains('dimmed')).toBe(true);
    expect(slot0.classList.contains('affordable')).toBe(false);
    expect(slot0Status.textContent).toBe('LOCKED · 180Q');
    expect(slot0Status.style['display']).toBe('');
    expect(slot0Pip.textContent).toBe(PIP_INACTIVE_GLYPH);

    // Locked overclock with >= 180Q -> affordable highlight, clickable to instant-unlock!
    dock.update(
      makeState({
        activeFormId: 'cycle',
        quanta: 210,
        unlockedOverclocks: [],
        activeOverclocks: [],
      }),
    );
    expect(slot0.classList.contains('locked')).toBe(true);
    expect(slot0.classList.contains('affordable')).toBe(true);
    expect(slot0.classList.contains('dimmed')).toBe(false);

    const res0 = slot0.dispatch('click');
    const res1 = slot1.dispatch('click');
    expect(res0.stopped).toBe(true);
    expect(res1.stopped).toBe(true);
    expect(onToggleOverclock).toHaveBeenNthCalledWith(1, 'cycle_twin_bolt');
    expect(onToggleOverclock).toHaveBeenNthCalledWith(2, 'cycle_hardlight_wake');

    // Unlocked & enabled -> active mint-cyan glow, status hidden, solid ◆ pip
    dock.update(
      makeState({
        activeFormId: 'cycle',
        quanta: 30,
        unlockedOverclocks: ['cycle_twin_bolt'],
        activeOverclocks: ['cycle_twin_bolt'],
      }),
    );
    expect(slot0.classList.contains('locked')).toBe(false);
    expect(slot0.classList.contains('active')).toBe(true);
    expect(slot0Status.style['display']).toBe('none');
    expect(slot0Pip.textContent).toBe(PIP_ACTIVE_GLYPH);

    // Hover Prism (1 slot: Z only; X hidden) & Delta Wing & Siege Monolith
    dock.update(makeState({ activeFormId: 'hover_prism' }));
    expect(slot0.style['display']).toBe('');
    expect(slot1.style['display']).toBe('none');
    slot0.dispatch('click');
    expect(onToggleOverclock).toHaveBeenNthCalledWith(3, 'prism_refraction_split');

    dock.update(makeState({ activeFormId: 'delta_wing' }));
    expect(slot1.style['display']).toBe('none');
    slot0.dispatch('click');
    expect(onToggleOverclock).toHaveBeenNthCalledWith(4, 'delta_storm_salvo');

    dock.update(makeState({ activeFormId: 'siege_monolith' }));
    expect(slot0.style['display']).toBe('');
    expect(slot1.style['display']).toBe('');
    slot0.dispatch('click');
    slot1.dispatch('click');
    expect(onToggleOverclock).toHaveBeenNthCalledWith(5, 'siege_seismic_aftershock');
    expect(onToggleOverclock).toHaveBeenNthCalledWith(6, 'siege_repulsor_nova');

    dock.dispose();
  });

  it('renders [V] OVERDRIVE states (ready 80Q / active countdown 14S / dimmed <80Q / cooldown) and [G] REPAIR states (+45 HP · 60Q / FULL / emerald flash)', () => {
    const env = installMockDom();
    const onTriggerOverdrive = vi.fn();
    const onTriggerFieldRepair = vi.fn();
    const onOpenAllMods = vi.fn();

    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement, {
      onTriggerOverdrive,
      onTriggerFieldRepair,
      onOpenAllMods,
    });

    const overdriveBtn = env.container.findByRef('overdriveBtn')!;
    const overdriveBadge = env.container.findByRef('overdriveBadge')!;
    const overdrivePip = env.container.findByRef('overdrivePip')!;
    const repairBtn = env.container.findByRef('repairBtn')!;
    const repairBadge = env.container.findByRef('repairBadge')!;
    const allModsBtn = env.container.findByRef('allModsBtn')!;

    // 1. Low Quanta (< 60 Q) & full integrity -> both dimmed
    dock.update(makeState({ quanta: 40, integrity: 100, maxIntegrity: 100 }));
    expect(overdriveBtn.classList.contains('dimmed')).toBe(true);
    expect(overdriveBtn.classList.contains('ready')).toBe(false);
    expect(overdriveBadge.textContent).toBe('80Q');
    expect(overdrivePip.textContent).toBe(PIP_INACTIVE_GLYPH);
    expect(repairBtn.classList.contains('dimmed')).toBe(true);
    expect(repairBtn.classList.contains('ready')).toBe(false);
    expect(repairBadge.textContent).toBe('FULL');

    // 2. Ready state (120 Q & damaged 50/100 HP) -> both highlighted ready!
    dock.update(makeState({ quanta: 120, integrity: 50, maxIntegrity: 100 }));
    expect(overdriveBtn.classList.contains('ready')).toBe(true);
    expect(overdriveBtn.classList.contains('dimmed')).toBe(false);
    expect(overdriveBadge.textContent).toBe('80Q');
    expect(repairBtn.classList.contains('ready')).toBe(true);
    expect(repairBtn.classList.contains('dimmed')).toBe(false);
    expect(repairBadge.textContent).toBe('+45 HP · 60Q');

    // Click [V] OVERDRIVE, [G] REPAIR (flashes emerald!), and [B] ALL
    const odClick = overdriveBtn.dispatch('click');
    expect(odClick.stopped).toBe(true);
    expect(onTriggerOverdrive).toHaveBeenCalledTimes(1);

    const repClick = repairBtn.dispatch('click');
    expect(repClick.stopped).toBe(true);
    expect(onTriggerFieldRepair).toHaveBeenCalledTimes(1);
    expect(repairBtn.classList.contains('repair-flash')).toBe(true);

    const allClick = allModsBtn.dispatch('click');
    expect(allClick.stopped).toBe(true);
    expect(onOpenAllMods).toHaveBeenCalledTimes(1);

    // 3. Active Overdrive Surge (13.4s remaining -> 14S badge, .active, ◆ pip) & Repair on cooldown (5.2s -> CD 6S)
    dock.update(
      makeState({
        quanta: 0,
        overdriveActive: true,
        overdriveRemainingSec: 13.4,
        integrity: 80,
        maxIntegrity: 100,
        repairCooldownSec: 5.2,
      }),
    );
    expect(overdriveBtn.classList.contains('active')).toBe(true);
    expect(overdriveBtn.classList.contains('dimmed')).toBe(false);
    expect(overdriveBadge.textContent).toBe('14S');
    expect(overdrivePip.textContent).toBe(PIP_ACTIVE_GLYPH);
    expect(repairBtn.classList.contains('dimmed')).toBe(true);
    expect(repairBadge.textContent).toBe('CD 6S');

    // 4. Sandbox mode -> 0Q ready at 0 Quanta!
    dock.update(
      makeState({
        mode: 'sandbox',
        quanta: 0,
        overdriveActive: false,
        overdriveRemainingSec: 0,
        overdriveCooldownSec: 0,
        integrity: 60,
        maxIntegrity: 100,
        repairCooldownSec: 0,
      }),
    );
    expect(overdriveBtn.classList.contains('ready')).toBe(true);
    expect(overdriveBadge.textContent).toBe('0Q');
    expect(repairBtn.classList.contains('ready')).toBe(true);
    expect(repairBadge.textContent).toBe('+45 HP · 0Q');

    dock.dispose();
  });

  it('dirty-checks DOM updates to avoid per-frame thrash and cleans up cleanly on dispose', () => {
    const env = installMockDom();
    const onBoostHoldChange = vi.fn();
    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement, {
      onBoostHoldChange,
    });

    const state = makeState({
      activeFormId: 'cycle',
      quanta: 215,
      activeOverclocks: ['cycle_twin_bolt'],
      unlockedOverclocks: ['cycle_twin_bolt', 'cycle_hardlight_wake'],
      integrity: 70,
      maxIntegrity: 100,
    });
    dock.update(state);

    const overdriveBadge = env.container.findByRef('overdriveBadge')!;
    const repairBadge = env.container.findByRef('repairBadge')!;
    const slot0Pip = env.container.findByRef('overclockPip0')!;
    const odWrites = overdriveBadge.textWriteCount;
    const repWrites = repairBadge.textWriteCount;
    const pipWrites = slot0Pip.textWriteCount;

    dock.update(state);
    dock.update(state);
    dock.update(state);

    expect(overdriveBadge.textWriteCount).toBe(odWrites);
    expect(repairBadge.textWriteCount).toBe(repWrites);
    expect(slot0Pip.textWriteCount).toBe(pipWrites);

    const boostBtn = env.container.findByRef('boostBtn')!;
    boostBtn.dispatch('pointerdown', { pointerId: 7 });
    expect(dock.isBoostHeld()).toBe(true);

    dock.dispose();

    expect(onBoostHoldChange).toHaveBeenLastCalledWith(false);
    expect(env.container.findByRef('boostDock')).toBeNull();
    expect(boostBtn.listenerCount('pointerdown')).toBe(0);
    expect(env.windowListeners.get('blur')?.size ?? 0).toBe(0);
  });

  it('never swallows RMB (button=2) or MMB (button=1) events so window steering and free-look work seamlessly across Boost Dock', () => {
    const env = installMockDom();
    const onBoostHoldChange = vi.fn();
    const dock = new BoostDockOverlay(env.container as unknown as HTMLElement, {
      onBoostHoldChange,
    });

    const targets = [
      env.container.findByRef('boostDock')!,
      env.container.findByRef('boostBtn')!,
      env.container.findByRef('overclockSlot0')!,
      env.container.findByRef('overdriveBtn')!,
      env.container.findByRef('repairBtn')!,
      env.container.findByRef('allModsBtn')!,
    ];

    for (const el of targets) {
      for (const button of [1, 2]) {
        const ptrDown = el.dispatch('pointerdown', { pointerType: 'mouse', button, pointerId: 12 });
        const mouseDown = el.dispatch('mousedown', { pointerType: undefined, button });
        expect(ptrDown.stopped).toBe(false);
        expect(mouseDown.stopped).toBe(false);
      }
      const lmbPtr = el.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 13 });
      const lmbDown = el.dispatch('mousedown', { pointerType: undefined, button: 0 });
      expect(lmbPtr.stopped).toBe(true);
      expect(lmbDown.stopped).toBe(true);
    }

    dock.dispose();
  });
});

describe('Global right-click & middle-click capture helper', () => {
  it('distinguishes editable text fields from HUD buttons, canvas, and range sliders', () => {
    expect(isEditableTextTarget(null)).toBe(false);
    expect(isEditableTextTarget(undefined)).toBe(false);
    expect(isEditableTextTarget({ tagName: 'CANVAS' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTextTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTextTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTextTarget({ tagName: 'INPUT', type: 'range' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTextTarget({ tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget)).toBe(false);

    expect(isEditableTextTarget({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTextTarget({ tagName: 'INPUT', type: '' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTextTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTextTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
  });

  it('prevents contextmenu and middle/right-click browser defaults on canvas/buttons/overlays while allowing editable inputs', () => {
    const captureListeners = new Map<string, Set<EventListener>>();
    const mockTarget = {
      addEventListener(type: string, listener: EventListener, opts?: AddEventListenerOptions | boolean): void {
        const isCapture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        expect(isCapture).toBe(true);
        let set = captureListeners.get(type);
        if (!set) {
          set = new Set<EventListener>();
          captureListeners.set(type, set);
        }
        set.add(listener);
      },
      removeEventListener(type: string, listener: EventListener): void {
        captureListeners.get(type)?.delete(listener);
      },
    } as unknown as EventTarget;

    const dispatch = (
      type: string,
      target: Record<string, unknown>,
      button?: number,
    ): boolean => {
      let prevented = false;
      const ev = {
        type,
        target,
        button,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as Event;
      for (const listener of [...(captureListeners.get(type) ?? [])]) {
        listener(ev);
      }
      return prevented;
    };

    const cleanup = installGlobalMouseCapture(mockTarget);

    // Canvas, HUD buttons, overlays, and range sliders suppress contextmenu & RMB/MMB defaults
    // while leaving pointerdown uncanceled so Chromium still fires compatibility mousedown/mousemove.
    for (const el of [
      { tagName: 'CANVAS' },
      { tagName: 'BUTTON' },
      { tagName: 'DIV' },
      { tagName: 'INPUT', type: 'range' },
    ]) {
      expect(dispatch('contextmenu', el, 2)).toBe(true);
      expect(dispatch('mousedown', el, 2)).toBe(true);
      expect(dispatch('pointerdown', el, 2)).toBe(false);
      expect(dispatch('mousedown', el, 1)).toBe(true);
      expect(dispatch('auxclick', el, 1)).toBe(true);
      // Primary LMB click default is never blocked
      expect(dispatch('mousedown', el, 0)).toBe(false);
      expect(dispatch('pointerdown', el, 0)).toBe(false);
    }

    // Editable text inputs & textareas preserve native browser contextmenu (copy/paste room codes)
    for (const editable of [
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'TEXTAREA' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      expect(dispatch('contextmenu', editable, 2)).toBe(false);
      expect(dispatch('mousedown', editable, 2)).toBe(false);
      expect(dispatch('mousedown', editable, 1)).toBe(false);
      expect(dispatch('auxclick', editable, 1)).toBe(false);
    }

    cleanup();
    expect(captureListeners.get('contextmenu')?.size ?? 0).toBe(0);
    expect(captureListeners.get('mousedown')?.size ?? 0).toBe(0);
    expect(captureListeners.get('auxclick')?.size ?? 0).toBe(0);
  });
});

