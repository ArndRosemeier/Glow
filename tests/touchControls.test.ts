import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyCanvasTouchLock,
  computePinchZoomDelta,
  DEFAULT_PINCH_ZOOM_SENSITIVITY,
  DEFAULT_STICK_DEADZONE,
  detectTouchCapable,
  getTouchVerticalLabel,
  isTouchDescendVisible,
  mapStickVectorToInput,
  MAX_PINCH_ZOOM_DELTA,
  resolveTouchControlsActive,
  TouchControlsOverlay,
} from '../src/ui/touchControls.ts';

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
  textContent: string | null = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = new MockClassList();
  attributes = new Map<string, string>();
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  private readonly listeners = new Map<string, Set<EventListener>>();
  private readonly refs = new Map<string, MockElement>();
  rect = { left: 0, top: 0, width: 136, height: 136 };

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  set innerHTML(html: string) {
    // Parse data-ref elements needed by TouchControlsOverlay DOM bindings.
    this.refs.clear();
    const refRegex = /<([a-z]+)([^>]*?)data-ref="([^"]+)"([^>]*)>/gi;
    let match: RegExpExecArray | null = refRegex.exec(html);
    while (match !== null) {
      const tag = match[1] ?? 'div';
      const attrs = `${match[2] ?? ''} ${match[4] ?? ''}`;
      const refName = match[3] ?? '';
      const child = new MockElement(tag);
      child.dataset['ref'] = refName;
      const classMatch = /class="([^"]*)"/i.exec(attrs);
      if (classMatch?.[1]) {
        child.className = classMatch[1];
      }
      this.refs.set(refName, child);
      this.children.push(child);
      child.parentElement = this;
      match = refRegex.exec(html);
    }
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

  querySelector<T = MockElement>(selector: string): T | null {
    const match = /\[data-ref="([^"]+)"\]/.exec(selector);
    if (!match?.[1]) return null;
    return (this.refs.get(match[1]) ?? null) as unknown as T | null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect;
  }

  setPointerCapture(_pointerId: number): void {
    // No-op mock capture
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

  dispatch(type: string, event: Record<string, unknown> = {}): { defaultPrevented: boolean; stopped: boolean } {
    let defaultPrevented = false;
    let stopped = false;
    const synthetic = {
      type,
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: 0,
      clientY: 0,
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

function installMockDom(): {
  body: MockElement;
  head: MockElement;
  container: MockElement;
  windowListeners: Map<string, Set<EventListener>>;
} {
  const head = new MockElement('head');
  const body = new MockElement('body');
  const container = new MockElement('div');
  body.appendChild(container);
  const byId = new Map<string, MockElement>();
  const docListeners = new Map<string, Set<EventListener>>();
  const windowListeners = new Map<string, Set<EventListener>>();

  const mockDocument = {
    head: {
      appendChild(el: MockElement) {
        if (el.id) byId.set(el.id, el);
        return head.appendChild(el);
      },
    },
    body,
    hidden: false,
    getElementById(id: string) {
      return byId.get(id) ?? null;
    },
    createElement(tag: string) {
      return new MockElement(tag);
    },
    addEventListener(type: string, listener: EventListener) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set<EventListener>();
        docListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: EventListener) {
      docListeners.get(type)?.delete(listener);
    },
  };

  const mockWindow = {
    matchMedia: () => ({ matches: false }),
    addEventListener(type: string, listener: EventListener) {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set<EventListener>();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: EventListener) {
      windowListeners.get(type)?.delete(listener);
    },
  };

  vi.stubGlobal('document', mockDocument);
  vi.stubGlobal('window', mockWindow);
  return { body, head, container, windowListeners };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('detectTouchCapable & resolveTouchControlsActive', () => {
  it('returns false safely in headless Node without touch capabilities', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    vi.stubGlobal('window', undefined);
    expect(detectTouchCapable()).toBe(false);
  });

  it('detects touch capability via navigator.maxTouchPoints > 0', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 5 });
    vi.stubGlobal('window', undefined);
    expect(detectTouchCapable()).toBe(true);
  });

  it('detects touch capability via matchMedia("(pointer: coarse)")', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    vi.stubGlobal('window', {
      matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' }),
    });
    expect(detectTouchCapable()).toBe(true);
  });

  it('handles matchMedia exceptions safely without throwing', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    vi.stubGlobal('window', {
      matchMedia: () => {
        throw new Error('matchMedia unsupported');
      },
    });
    expect(detectTouchCapable()).toBe(false);
  });

  it('resolves active state across auto/on/off x touch/desktop matrix', () => {
    expect(resolveTouchControlsActive('auto', true)).toBe(true);
    expect(resolveTouchControlsActive('auto', false)).toBe(false);
    expect(resolveTouchControlsActive('on', true)).toBe(true);
    expect(resolveTouchControlsActive('on', false)).toBe(true);
    expect(resolveTouchControlsActive('off', true)).toBe(false);
    expect(resolveTouchControlsActive('off', false)).toBe(false);
  });
});

describe('mapStickVectorToInput', () => {
  const radius = 50;

  it('returns neutral zeroed output inside radial deadzone and for zero/invalid inputs', () => {
    expect(mapStickVectorToInput(0, 0, radius)).toEqual({
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      normX: 0,
      normY: 0,
    });

    // Magnitude 7.07 / 50 = 0.141 < 0.18 default deadzone
    expect(mapStickVectorToInput(5, -5, radius)).toEqual({
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      normX: 0,
      normY: 0,
    });

    // Invalid radius / non-finite coordinates
    expect(mapStickVectorToInput(20, -20, 0).forward).toBe(false);
    expect(mapStickVectorToInput(20, -20, -10).forward).toBe(false);
    expect(mapStickVectorToInput(Number.NaN, -30, radius).forward).toBe(false);
    expect(mapStickVectorToInput(10, Number.POSITIVE_INFINITY, radius).backward).toBe(false);
  });

  it('maps cardinal directions accurately (up->forward, down->backward, left->turnLeft, right->turnRight)', () => {
    const up = mapStickVectorToInput(0, -35, radius);
    expect(up.forward).toBe(true);
    expect(up.backward).toBe(false);
    expect(up.turnLeft).toBe(false);
    expect(up.turnRight).toBe(false);
    expect(up.normX).toBe(0);
    expect(up.normY).toBeCloseTo(-0.7, 5);

    const down = mapStickVectorToInput(0, 40, radius);
    expect(down.forward).toBe(false);
    expect(down.backward).toBe(true);
    expect(down.turnLeft).toBe(false);
    expect(down.turnRight).toBe(false);
    expect(down.normY).toBeCloseTo(0.8, 5);

    const left = mapStickVectorToInput(-30, 0, radius);
    expect(left.turnLeft).toBe(true);
    expect(left.turnRight).toBe(false);
    expect(left.forward).toBe(false);
    expect(left.backward).toBe(false);
    expect(left.normX).toBeCloseTo(-0.6, 5);

    const right = mapStickVectorToInput(25, 0, radius);
    expect(right.turnRight).toBe(true);
    expect(right.turnLeft).toBe(false);
    expect(right.forward).toBe(false);
    expect(right.backward).toBe(false);
    expect(right.normX).toBeCloseTo(0.5, 5);
  });

  it('suppresses tiny lateral drift when pushing strongly forward', () => {
    const slightDrift = mapStickVectorToInput(3, -45, radius);
    expect(slightDrift.forward).toBe(true);
    expect(slightDrift.turnRight).toBe(false);
    expect(slightDrift.turnLeft).toBe(false);
  });

  it('maps all four diagonals cleanly including near deadzone edge', () => {
    const upLeft = mapStickVectorToInput(-30, -30, radius);
    expect(upLeft.forward).toBe(true);
    expect(upLeft.turnLeft).toBe(true);
    expect(upLeft.backward).toBe(false);
    expect(upLeft.turnRight).toBe(false);

    const upRight = mapStickVectorToInput(30, -30, radius);
    expect(upRight.forward).toBe(true);
    expect(upRight.turnRight).toBe(true);

    const downLeft = mapStickVectorToInput(-30, 30, radius);
    expect(downLeft.backward).toBe(true);
    expect(downLeft.turnLeft).toBe(true);

    const downRight = mapStickVectorToInput(30, 30, radius);
    expect(downRight.backward).toBe(true);
    expect(downRight.turnRight).toBe(true);

    // Just outside default deadzone along 45 deg diagonal
    const edgeMag = (DEFAULT_STICK_DEADZONE + 0.02) * radius;
    const comp = edgeMag * Math.SQRT1_2;
    const edgeDiag = mapStickVectorToInput(comp, -comp, radius);
    expect(edgeDiag.forward).toBe(true);
    expect(edgeDiag.turnRight).toBe(true);
  });

  it('clamps normalized stick vector to unit circle when dragged past radius', () => {
    const farDiag = mapStickVectorToInput(200, -200, radius);
    expect(farDiag.forward).toBe(true);
    expect(farDiag.turnRight).toBe(true);
    expect(Math.hypot(farDiag.normX, farDiag.normY)).toBeCloseTo(1, 6);
    expect(farDiag.normX).toBeCloseTo(Math.SQRT1_2, 5);
    expect(farDiag.normY).toBeCloseTo(-Math.SQRT1_2, 5);

    const farUp = mapStickVectorToInput(0, -500, radius);
    expect(farUp.normX).toBe(0);
    expect(farUp.normY).toBe(-1);
  });

  it('respects custom deadzone values', () => {
    // 20 / 50 = 0.40 -> active at 0.18, suppressed at 0.50
    expect(mapStickVectorToInput(0, -20, radius, 0.18).forward).toBe(true);
    expect(mapStickVectorToInput(0, -20, radius, 0.5).forward).toBe(false);
  });
});

describe('computePinchZoomDelta', () => {
  it('maps pinch-out (spreading fingers) to negative wheel delta (zoom in toward 1P)', () => {
    const delta = computePinchZoomDelta(100, 125);
    expect(delta).toBeLessThan(0);
    expect(delta).toBeCloseTo(-25 * DEFAULT_PINCH_ZOOM_SENSITIVITY, 6);
  });

  it('maps pinch-in (bringing fingers together) to positive wheel delta (zoom out toward 3P)', () => {
    const delta = computePinchZoomDelta(160, 130);
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeCloseTo(30 * DEFAULT_PINCH_ZOOM_SENSITIVITY, 6);
  });

  it('guards degenerate zero, negative, equal, and non-finite inputs', () => {
    expect(Object.is(computePinchZoomDelta(120, 120), 0)).toBe(true);
    expect(computePinchZoomDelta(0, 100)).toBe(0);
    expect(computePinchZoomDelta(100, 0)).toBe(0);
    expect(computePinchZoomDelta(-20, 80)).toBe(0);
    expect(computePinchZoomDelta(80, -20)).toBe(0);
    expect(computePinchZoomDelta(Number.NaN, 100)).toBe(0);
    expect(computePinchZoomDelta(100, Number.POSITIVE_INFINITY)).toBe(0);
    expect(computePinchZoomDelta(100, 140, 0)).toBe(0);
    expect(computePinchZoomDelta(100, 140, -2)).toBe(0);
  });

  it('clamps extreme single-frame pinch deltas to MAX_PINCH_ZOOM_DELTA', () => {
    expect(computePinchZoomDelta(100, 600)).toBe(-MAX_PINCH_ZOOM_DELTA);
    expect(computePinchZoomDelta(600, 100)).toBe(MAX_PINCH_ZOOM_DELTA);
  });
});

describe('Form-adaptive touch helpers & applyCanvasTouchLock', () => {
  it('resolves form-adaptive vertical labels and descend pad visibility', () => {
    expect(getTouchVerticalLabel('cycle')).toBe('JUMP');
    expect(getTouchVerticalLabel('siege_monolith')).toBe('JUMP');
    expect(getTouchVerticalLabel('hover_prism')).toBe('ASCEND');
    expect(getTouchVerticalLabel('delta_wing')).toBe('CLIMB');

    expect(isTouchDescendVisible('cycle')).toBe(false);
    expect(isTouchDescendVisible('siege_monolith')).toBe(false);
    expect(isTouchDescendVisible('hover_prism')).toBe(true);
    expect(isTouchDescendVisible('delta_wing')).toBe(true);
  });

  it('locks canvas touch gestures and restores previous styles on cleanup', () => {
    const noopCleanup = applyCanvasTouchLock(null);
    expect(() => noopCleanup()).not.toThrow();

    const canvas = new MockElement('canvas');
    canvas.style['touchAction'] = 'auto';
    canvas.style['userSelect'] = 'text';

    const release = applyCanvasTouchLock(canvas as unknown as HTMLElement);
    expect(canvas.style['touchAction']).toBe('none');
    expect(canvas.style['userSelect']).toBe('none');
    expect(canvas.style['webkitUserSelect']).toBe('none');
    expect(canvas.style['webkitTouchCallout']).toBe('none');

    expect(canvas.dispatch('gesturestart').defaultPrevented).toBe(true);
    expect(canvas.dispatch('contextmenu').defaultPrevented).toBe(true);

    release();
    expect(canvas.style['touchAction']).toBe('auto');
    expect(canvas.style['userSelect']).toBe('text');
    expect(canvas.listenerCount('gesturestart')).toBe(0);
    expect(canvas.listenerCount('contextmenu')).toBe(0);
  });
});

describe('TouchControlsOverlay headless Node lifecycle', () => {
  it('constructs and operates safely in headless Node without document', () => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });

    const onSelectForm = vi.fn();
    const overlay = new TouchControlsOverlay(null, { onSelectForm }, 'auto');

    expect(overlay.getMode()).toBe('auto');
    expect(overlay.isActive()).toBe(false);
    expect(overlay.consumeSnapshot()).toEqual({
      forward: false,
      backward: false,
      turnLeft: false,
      turnRight: false,
      stickX: 0,
      stickY: 0,
      boost: false,
      jump: false,
      descend: false,
      fire: false,
      lookDeltaX: 0,
      lookDeltaY: 0,
      lookDragging: false,
      pinchZoomDelta: 0,
    });

    overlay.setMode('on');
    expect(overlay.getMode()).toBe('on');
    expect(overlay.isActive()).toBe(true);

    overlay.updateContext({
      activeFormId: 'hover_prism',
      modalOpen: false,
      syncAvailable: true,
      syncLabel: 'RELIC SHRINE',
    });
    overlay.selectForm('delta_wing');
    expect(onSelectForm).toHaveBeenCalledWith('delta_wing');

    // Modal suppresses active snapshot & form selection
    overlay.updateContext({
      activeFormId: 'delta_wing',
      modalOpen: true,
      syncAvailable: false,
    });
    overlay.selectForm('cycle');
    expect(onSelectForm).toHaveBeenCalledTimes(1);

    overlay.resetInputs();
    overlay.setMode('off');
    expect(overlay.isActive()).toBe(false);

    overlay.dispose();
    overlay.setMode('on');
    expect(overlay.isActive()).toBe(false);
    // Idempotent dispose
    expect(() => overlay.dispose()).not.toThrow();
  });
});

describe('TouchControlsOverlay multi-touch pointer interactions & DOM integration', () => {
  it('tracks simultaneous thumbstick, look drag, pinch zoom, and hold pads, zeroing one-frame deltas on consumeSnapshot', () => {
    const { body, container } = installMockDom();
    vi.stubGlobal('navigator', { maxTouchPoints: 5 });

    const onSync = vi.fn();
    const onCycleLock = vi.fn();
    const onTriggerAbility = vi.fn();
    const onToggleAutoRun = vi.fn();
    const overlay = new TouchControlsOverlay(
      container as unknown as HTMLElement,
      { onSync, onCycleLock, onTriggerAbility, onToggleAutoRun },
      'auto',
    );

    expect(overlay.isActive()).toBe(true);
    expect(body.classList.contains('glow-touch-active')).toBe(true);

    const root = container.children[0]!;
    expect(root.classList.contains('hidden')).toBe(false);

    const stickZone = root.querySelector<MockElement>('[data-ref="stickZone"]')!;
    const lookZone = root.querySelector<MockElement>('[data-ref="lookZone"]')!;
    const fireBtn = root.querySelector<MockElement>('[data-ref="fireBtn"]')!;
    const boostBtn = root.querySelector<MockElement>('[data-ref="boostBtn"]')!;
    const abilityBtn = root.querySelector<MockElement>('[data-ref="abilityBtn"]')!;
    const autoRunBtn = root.querySelector<MockElement>('[data-ref="autoRunBtn"]')!;
    const jumpBtn = root.querySelector<MockElement>('[data-ref="jumpBtn"]')!;
    const jumpLabel = root.querySelector<MockElement>('[data-ref="jumpLabel"]')!;
    const descendBtn = root.querySelector<MockElement>('[data-ref="descendBtn"]')!;
    const lockBtn = root.querySelector<MockElement>('[data-ref="lockBtn"]')!;
    const syncBtn = root.querySelector<MockElement>('[data-ref="syncBtn"]')!;
    const syncSub = root.querySelector<MockElement>('[data-ref="syncSub"]')!;

    // Stick centered at (68, 68) via MockElement default rect { left: 0, top: 0, width: 136, height: 136 }
    // Pointer 1: thumbstick forward + left
    stickZone.dispatch('pointerdown', { pointerId: 1, clientX: 68, clientY: 68 });
    stickZone.dispatch('pointermove', { pointerId: 1, clientX: 34, clientY: 26 });

    // Pointer 2: single-finger look drag on viewport look zone
    lookZone.dispatch('pointerdown', { pointerId: 2, clientX: 600, clientY: 300 });
    lookZone.dispatch('pointermove', { pointerId: 2, clientX: 632, clientY: 284 });

    // Pointer 3 & 4: simultaneous FIRE + BOOST holds
    fireBtn.dispatch('pointerdown', { pointerId: 3 });
    boostBtn.dispatch('pointerdown', { pointerId: 4 });

    // Frame 1 snapshot captures continuous holds, analog stick, AND accumulated look deltas
    const frame1 = overlay.consumeSnapshot();
    expect(frame1.forward).toBe(true);
    expect(frame1.turnLeft).toBe(true);
    expect(frame1.backward).toBe(false);
    expect(frame1.turnRight).toBe(false);
    expect(frame1.stickX).toBeLessThan(0);
    expect(frame1.stickY).toBeLessThan(0);
    expect(frame1.fire).toBe(true);
    expect(frame1.boost).toBe(true);
    expect(frame1.lookDeltaX).toBe(32);
    expect(frame1.lookDeltaY).toBe(-16);
    expect(frame1.lookDragging).toBe(true);
    expect(frame1.pinchZoomDelta).toBe(0);

    // Frame 2 snapshot keeps held buttons/stick active but zeroes one-frame look deltas!
    const frame2 = overlay.consumeSnapshot();
    expect(frame2.forward).toBe(true);
    expect(frame2.turnLeft).toBe(true);
    expect(frame2.fire).toBe(true);
    expect(frame2.boost).toBe(true);
    expect(frame2.lookDeltaX).toBe(0);
    expect(frame2.lookDeltaY).toBe(0);
    expect(frame2.lookDragging).toBe(true);

    // Add second finger (Pointer 5) to look zone for two-finger pinch-out (zoom in)
    lookZone.dispatch('pointerdown', { pointerId: 5, clientX: 732, clientY: 284 }); // initial dist = 100
    lookZone.dispatch('pointermove', { pointerId: 5, clientX: 752, clientY: 284 }); // dist = 120 (+20)

    const pinchFrame = overlay.consumeSnapshot();
    expect(pinchFrame.pinchZoomDelta).toBeLessThan(0);
    expect(pinchFrame.pinchZoomDelta).toBeCloseTo(-20 * DEFAULT_PINCH_ZOOM_SENSITIVITY, 6);
    expect(pinchFrame.lookDeltaX).toBe(0);
    expect(pinchFrame.lookDeltaY).toBe(0);
    expect(pinchFrame.lookDragging).toBe(false);

    // Next frame zeroes pinchZoomDelta cleanly
    expect(overlay.consumeSnapshot().pinchZoomDelta).toBe(0);

    // Edge-triggered callbacks (LOCK, SYNC, ABILITY, AUTO)
    lockBtn.dispatch('pointerdown', { pointerId: 6 });
    lockBtn.dispatch('pointerup', { pointerId: 6 });
    syncBtn.dispatch('pointerdown', { pointerId: 7 });
    syncBtn.dispatch('pointerup', { pointerId: 7 });
    abilityBtn.dispatch('pointerdown', { pointerId: 8 });
    abilityBtn.dispatch('pointerup', { pointerId: 8 });
    autoRunBtn.dispatch('pointerdown', { pointerId: 10 });
    autoRunBtn.dispatch('pointerup', { pointerId: 10 });
    expect(onCycleLock).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onTriggerAbility).toHaveBeenCalledTimes(1);
    expect(onToggleAutoRun).toHaveBeenCalledTimes(1);

    // Form-adaptive labels & DOWN visibility
    expect(jumpLabel.textContent).toBe('JUMP');
    expect(descendBtn.classList.contains('hidden')).toBe(true);

    overlay.updateContext({
      activeFormId: 'hover_prism',
      modalOpen: false,
      syncAvailable: true,
      syncLabel: 'GATE',
    });
    expect(jumpLabel.textContent).toBe('ASCEND');
    expect(descendBtn.classList.contains('hidden')).toBe(false);
    expect(syncBtn.classList.contains('sync-ready')).toBe(true);
    expect(syncBtn.classList.contains('sync-idle')).toBe(false);
    expect(syncSub.textContent).toBe('GATE');

    // Hold descend in Hover-Prism, then morph to Cycle -> descend must auto-release
    descendBtn.dispatch('pointerdown', { pointerId: 9 });
    expect(overlay.consumeSnapshot().descend).toBe(true);

    overlay.updateContext({
      activeFormId: 'delta_wing',
      modalOpen: false,
      syncAvailable: false,
    });
    expect(jumpLabel.textContent).toBe('CLIMB');
    expect(descendBtn.classList.contains('hidden')).toBe(false);
    expect(syncBtn.classList.contains('sync-idle')).toBe(true);
    expect(overlay.consumeSnapshot().descend).toBe(true);

    overlay.updateContext({
      activeFormId: 'cycle',
      modalOpen: false,
      syncAvailable: false,
    });
    expect(jumpLabel.textContent).toBe('JUMP');
    expect(descendBtn.classList.contains('hidden')).toBe(true);
    expect(overlay.consumeSnapshot().descend).toBe(false);

    // Opening a modal hides overlay and clears all active held inputs
    jumpBtn.dispatch('pointerdown', { pointerId: 10 });
    expect(overlay.consumeSnapshot().jump).toBe(true);

    overlay.updateContext({
      activeFormId: 'cycle',
      modalOpen: true,
      syncAvailable: false,
    });
    expect(root.classList.contains('hidden')).toBe(true);
    const duringModal = overlay.consumeSnapshot();
    expect(duringModal.forward).toBe(false);
    expect(duringModal.fire).toBe(false);
    expect(duringModal.boost).toBe(false);
    expect(duringModal.jump).toBe(false);

    // Closing modal restores visibility cleanly with zero stuck inputs
    overlay.updateContext({
      activeFormId: 'cycle',
      modalOpen: false,
      syncAvailable: false,
    });
    expect(root.classList.contains('hidden')).toBe(false);
    expect(overlay.consumeSnapshot().fire).toBe(false);

    // Dispose cleans up DOM and body class
    overlay.dispose();
    expect(container.children.length).toBe(0);
    expect(body.classList.contains('glow-touch-active')).toBe(false);
  });
});
