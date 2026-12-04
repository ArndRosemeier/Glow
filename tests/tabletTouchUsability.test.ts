import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TOUCH_COMPAT_MOUSE_GUARD_MS,
  installInputBindings,
} from '../src/app/inputBindings.ts';
import {
  CameraRig,
  CycleController,
  type PlayerInputState,
  type WorldQuery,
} from '../src/player/index.ts';
import {
  GlowHud,
  LOCK_LONG_PRESS_MS,
  TouchControlsOverlay,
  VehicleHangarModal,
  WorldMapModal,
  WorldMapStore,
} from '../src/ui/index.ts';

function makeNeutralInput(): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    steerYawDelta: 0,
    steerPitchDelta: 0,
    mouseSteerActive: false,
  };
}

interface MiniNode {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  title: string;
  disabled: boolean;
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  style: Record<string, string> & { setProperty: (k: string, v: string) => void; removeProperty: (k: string) => void };
  parentElement: MiniNode | null;
  children: MiniNode[];
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
    toggle: (token: string, force?: boolean) => boolean;
    contains: (token: string) => boolean;
  };
  rect: { left: number; top: number; width: number; height: number; right: number; bottom: number };
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  appendChild: (c: MiniNode) => MiniNode;
  append: (...c: Array<MiniNode | string>) => void;
  removeChild: (c: MiniNode) => MiniNode;
  remove: () => void;
  querySelector: (sel: string) => MiniNode | null;
  querySelectorAll: (sel: string) => MiniNode[];
  closest: (sel: string) => MiniNode | null;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number; right: number; bottom: number };
  getContext: (kind: string) => unknown;
  setPointerCapture: (id: number) => void;
  releasePointerCapture: (id: number) => void;
  addEventListener: (type: string, fn: EventListener) => void;
  removeEventListener: (type: string, fn: EventListener) => void;
  fire: (type: string, extra?: Record<string, unknown>) => { defaultPrevented: boolean; stopped: boolean };
  _innerHTML: string;
  innerHTML: string;
}

function makeNoop2dContext(): CanvasRenderingContext2D {
  const noop = (): void => {};
  const ctx: Record<string, unknown> = {
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    stroke: noop,
    fill: noop,
    clip: noop,
    setLineDash: noop,
    fillText: noop,
    strokeText: noop,
    drawImage: noop,
    measureText: () => ({ width: 42 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowBlur: 0,
    shadowColor: 'transparent',
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function makeNoopWebGl2(): Record<string, unknown> {
  const noop = (): void => {};
  return {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    TRIANGLES: 0x0004,
    SCISSOR_TEST: 0x0c11,
    createShader: () => ({}),
    shaderSource: noop,
    compileShader: noop,
    getShaderParameter: () => true,
    deleteShader: noop,
    createProgram: () => ({}),
    attachShader: noop,
    linkProgram: noop,
    getProgramParameter: () => true,
    deleteProgram: noop,
    getUniformLocation: () => ({}),
    createVertexArray: () => ({}),
    deleteVertexArray: noop,
    bindVertexArray: noop,
    createBuffer: () => ({}),
    deleteBuffer: noop,
    bindBuffer: noop,
    bufferData: noop,
    enableVertexAttribArray: noop,
    vertexAttribPointer: noop,
    viewport: noop,
    scissor: noop,
    clearColor: noop,
    clear: noop,
    enable: noop,
    disable: noop,
    depthMask: noop,
    blendFunc: noop,
    useProgram: noop,
    uniformMatrix4fv: noop,
    uniform3f: noop,
    uniform1f: noop,
    drawArrays: noop,
  };
}

function matchMiniSelector(node: MiniNode, selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed) return false;
  if (trimmed.includes(',')) {
    return trimmed.split(',').some((part) => matchMiniSelector(node, part));
  }
  const attrMatch = /^\[([a-z0-9_-]+)(?:="([^"]*)")?\]$/i.exec(trimmed);
  if (attrMatch) {
    const attrName = attrMatch[1]!;
    const attrVal = attrMatch[2];
    const actual =
      attrName.startsWith('data-')
        ? node.dataset[attrName.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())]
        : node.attributes[attrName];
    return attrVal === undefined ? actual !== undefined : actual === attrVal;
  }
  if (trimmed.startsWith('.')) {
    return node.classList.contains(trimmed.slice(1));
  }
  if (trimmed.startsWith('#')) {
    return node.id === trimmed.slice(1);
  }
  return node.tagName.toLowerCase() === trimmed.toLowerCase();
}

function createMiniNode(tag: string, byId: Map<string, MiniNode>): MiniNode {
  const classes = new Set<string>();
  const handlers = new Map<string, Set<EventListener>>();
  const styleBag: Record<string, unknown> = {
    setProperty(k: string, v: string) {
      styleBag[k] = v;
    },
    removeProperty(k: string) {
      delete styleBag[k];
    },
  };

  const node: MiniNode = {
    tagName: tag.toUpperCase(),
    id: '',
    textContent: '',
    title: '',
    disabled: false,
    width: 640,
    height: 400,
    clientWidth: 640,
    clientHeight: 400,
    dataset: {},
    attributes: {},
    style: styleBag as MiniNode['style'],
    parentElement: null,
    children: [],
    rect: { left: 0, top: 0, width: 640, height: 400, right: 640, bottom: 400 },
    _innerHTML: '',
    get className() {
      return [...classes].join(' ');
    },
    set className(val: string) {
      classes.clear();
      for (const tok of val.split(/\s+/)) {
        if (tok) classes.add(tok);
      }
    },
    get innerHTML() {
      return node._innerHTML;
    },
    set innerHTML(html: string) {
      node._innerHTML = html;
      node.children = [];
      const tagRe = /<([a-z0-9]+)([^>]*)>/gi;
      let m: RegExpExecArray | null = tagRe.exec(html);
      while (m !== null) {
        const child = createMiniNode(m[1]!, byId);
        const attrChunk = m[2] ?? '';
        const attrRe = /([a-z0-9_-]+)="([^"]*)"/gi;
        let am: RegExpExecArray | null = attrRe.exec(attrChunk);
        while (am !== null) {
          const k = am[1]!;
          const v = am[2]!;
          if (k === 'class') child.className = v;
          else if (k === 'id') {
            child.id = v;
            byId.set(v, child);
          } else if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
            child.dataset[camel] = v;
          } else {
            child.attributes[k] = v;
          }
          am = attrRe.exec(attrChunk);
        }
        child.parentElement = node;
        node.children.push(child);
        m = tagRe.exec(html);
      }
    },
    classList: {
      add(...tokens: string[]) {
        for (const t of tokens) if (t) classes.add(t);
      },
      remove(...tokens: string[]) {
        for (const t of tokens) classes.delete(t);
      },
      toggle(token: string, force?: boolean) {
        const next = force ?? !classes.has(token);
        if (next) classes.add(token);
        else classes.delete(token);
        return next;
      },
      contains(token: string) {
        return classes.has(token);
      },
    },
    setAttribute(k: string, v: string) {
      node.attributes[k] = v;
      if (k === 'id') {
        node.id = v;
        byId.set(v, node);
      } else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        node.dataset[camel] = v;
      }
    },
    getAttribute(k: string) {
      return node.attributes[k] ?? null;
    },
    appendChild(child: MiniNode) {
      child.parentElement = node;
      node.children.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    },
    append(...items: Array<MiniNode | string>) {
      for (const item of items) {
        if (typeof item !== 'string') {
          node.appendChild(item);
        }
      }
    },
    removeChild(child: MiniNode) {
      const idx = node.children.indexOf(child);
      if (idx >= 0) {
        node.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    },
    remove() {
      node.parentElement?.removeChild(node);
    },
    querySelector(sel: string) {
      return node.querySelectorAll(sel)[0] ?? null;
    },
    querySelectorAll(sel: string) {
      const found: MiniNode[] = [];
      const walk = (curr: MiniNode): void => {
        for (const c of curr.children) {
          if (matchMiniSelector(c, sel)) found.push(c);
          walk(c);
        }
      };
      walk(node);
      return found;
    },
    closest(sel: string) {
      let cur: MiniNode | null = node;
      while (cur) {
        if (matchMiniSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    getBoundingClientRect() {
      return node.rect;
    },
    getContext(kind: string) {
      if (kind === 'webgl2') return makeNoopWebGl2();
      if (kind === '2d') return makeNoop2dContext();
      return null;
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    addEventListener(type: string, fn: EventListener) {
      let bucket = handlers.get(type);
      if (!bucket) {
        bucket = new Set();
        handlers.set(type, bucket);
      }
      bucket.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      handlers.get(type)?.delete(fn);
    },
    fire(type: string, extra: Record<string, unknown> = {}) {
      let defaultPrevented = false;
      let stopped = false;
      const ev = {
        type,
        pointerId: 1,
        pointerType: 'touch',
        button: 0,
        buttons: 1,
        clientX: 0,
        clientY: 0,
        target: node,
        currentTarget: node,
        preventDefault: () => {
          defaultPrevented = true;
        },
        stopPropagation: () => {
          stopped = true;
        },
        ...extra,
      } as unknown as Event;
      for (const fn of [...(handlers.get(type) ?? [])]) {
        fn(ev);
      }
      return { defaultPrevented, stopped };
    },
  };
  return node;
}

function mountTestDom(): {
  head: MiniNode;
  body: MiniNode;
  container: MiniNode;
  canvas: MiniNode;
  windowHandlers: Map<string, Set<EventListener>>;
  docHandlers: Map<string, Set<EventListener>>;
  fireWindow: (type: string, extra?: Record<string, unknown>) => { defaultPrevented: boolean };
} {
  const byId = new Map<string, MiniNode>();
  const head = createMiniNode('head', byId);
  const body = createMiniNode('body', byId);
  const container = createMiniNode('div', byId);
  const canvas = createMiniNode('canvas', byId);
  canvas.id = 'glow-canvas';
  byId.set('glow-canvas', canvas);
  container.appendChild(canvas);
  body.appendChild(container);

  const windowHandlers = new Map<string, Set<EventListener>>();
  const docHandlers = new Map<string, Set<EventListener>>();
  const register = (map: Map<string, Set<EventListener>>, type: string, fn: EventListener): void => {
    let bucket = map.get(type);
    if (!bucket) {
      bucket = new Set();
      map.set(type, bucket);
    }
    bucket.add(fn);
  };

  const mockDocument = {
    head,
    body,
    activeElement: null,
    pointerLockElement: null,
    createElement: (tag: string) => createMiniNode(tag, byId),
    getElementById: (id: string) => byId.get(id) ?? null,
    addEventListener: (t: string, fn: EventListener) => register(docHandlers, t, fn),
    removeEventListener: (t: string, fn: EventListener) => docHandlers.get(t)?.delete(fn),
  };

  let nextRafId = 1;
  const mockWindow = {
    innerWidth: 1024,
    innerHeight: 768,
    devicePixelRatio: 1,
    addEventListener: (t: string, fn: EventListener) => register(windowHandlers, t, fn),
    removeEventListener: (t: string, fn: EventListener) => windowHandlers.get(t)?.delete(fn),
    requestAnimationFrame: (_cb: FrameRequestCallback) => nextRafId++,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  };

  vi.stubGlobal('document', mockDocument);
  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('navigator', { maxTouchPoints: 5 });

  return {
    head,
    body,
    container,
    canvas,
    windowHandlers,
    docHandlers,
    fireWindow: (type: string, extra: Record<string, unknown> = {}) => {
      let defaultPrevented = false;
      const ev = {
        type,
        clientX: 120,
        clientY: 120,
        button: 0,
        buttons: 0,
        pointerType: 'mouse',
        target: canvas,
        preventDefault: () => {
          defaultPrevented = true;
        },
        ...extra,
      } as unknown as Event;
      for (const fn of [...(windowHandlers.get(type) ?? [])]) {
        fn(ev);
      }
      return { defaultPrevented };
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Glow v0.052 — Tablet & Touch Usability Overhaul', () => {
  it('supports 1-finger Pointer pan, 2-finger pinch zoom with smooth 2->1 release, tap-to-inspect tooltip, and touch-action: none in WorldMapModal', () => {
    const { head, container } = mountTestDom();
    const modal = new WorldMapModal(container as unknown as HTMLElement);
    const store = new WorldMapStore();
    store.restoreExploredKeys(['0,0'], 42019);
    expect(
      store.registerPoi(0, 0, {
        id: 'poi_spire_alpha',
        kind: 'relic_shrine',
        label: 'ALPHA RELIC VAULT',
        x: 0,
        z: 0,
        live: true,
      }),
    ).toBe(true);

    const styleEl = head.children.find((el) => el.id === 'glow-world-map-modal-styles');
    expect(styleEl?.textContent).toContain('touch-action: none');

    modal.open(0, 0);
    modal.render({
      store,
      playerX: 120,
      playerZ: 120,
      playerYaw: 0,
      seed: 42019,
      elapsedSec: 12,
      gateStates: [],
      actors: [],
      lockedTargetId: null,
    });

    const viewport = container.querySelector('[data-ref="viewport"]')!;
    viewport.rect = { left: 0, top: 0, width: 640, height: 400, right: 640, bottom: 400 };
    modal.open(0, 0);

    // 1-finger drag pans map cleanly
    const panBefore = modal.getPan();
    viewport.fire('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 320, clientY: 200 });
    viewport.fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 160 });
    viewport.fire('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 160 });
    const panAfterDrag = modal.getPan();
    expect(panAfterDrag.x).toBeGreaterThan(panBefore.x + 50);
    expect(panAfterDrag.z).toBeGreaterThan(panBefore.z + 30);

    // 2-finger pinch zooms in smoothly, and dropping to 1 finger continues panning with zero jump
    modal.centerOn(0, 0);
    const zoomBefore = modal.getZoom();
    viewport.fire('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 270, clientY: 200 });
    viewport.fire('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 370, clientY: 200 });
    viewport.fire('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 470, clientY: 200 });
    const zoomAfterPinch = modal.getZoom();
    expect(zoomAfterPinch).toBeGreaterThan(zoomBefore * 1.4);

    // Lift pointer 11 -> remaining pointer 10 moves only 10px -> pan shifts proportionally (no wild jump!)
    const panBeforeDrop = modal.getPan();
    viewport.fire('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 470, clientY: 200 });
    viewport.fire('pointermove', { pointerId: 10, pointerType: 'touch', clientX: 280, clientY: 200 });
    const panAfterDrop = modal.getPan();
    expect(Math.abs(panAfterDrop.x - panBeforeDrop.x)).toBeLessThan(60);
    viewport.fire('pointerup', { pointerId: 10, pointerType: 'touch', clientX: 280, clientY: 200 });

    // Tap-to-inspect POI at world (0,0) -> viewport center (320, 200)
    modal.centerOn(0, 0);
    viewport.fire('pointerdown', { pointerId: 20, pointerType: 'touch', clientX: 320, clientY: 200 });
    viewport.fire('pointerup', { pointerId: 20, pointerType: 'touch', clientX: 321, clientY: 200 });
    expect(modal.isTooltipVisible()).toBe(true);

    // Tapping empty space far from markers dismisses the pinned tooltip
    viewport.fire('pointerdown', { pointerId: 21, pointerType: 'touch', clientX: 16, clientY: 16 });
    viewport.fire('pointerup', { pointerId: 21, pointerType: 'touch', clientX: 16, clientY: 16 });
    expect(modal.isTooltipVisible()).toBe(false);

    modal.dispose();
  });

  it('prevents orbit jumps on 2->1 pinch release and cleans up lostpointercapture in VehicleHangarModal', () => {
    const { container } = mountTestDom();
    const hangar = new VehicleHangarModal(container as unknown as HTMLElement);
    hangar.open({ factionId: 'weavers' });

    const viewportCanvas = container.querySelector('[data-ref="hangarCanvas"]')!;
    expect(viewportCanvas).toBeTruthy();

    const initialOrbit = hangar.getCameraOrbit();
    // 2-finger pinch zoom
    viewportCanvas.fire('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 180 });
    viewportCanvas.fire('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 180 });
    viewportCanvas.fire('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 380, clientY: 180 });
    const afterPinch = hangar.getCameraOrbit();
    expect(afterPinch.zoom).not.toBe(initialOrbit.zoom);

    // Drop finger 2 -> move finger 1 by just 8px -> yaw change stays tiny (no jump!)
    viewportCanvas.fire('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 380, clientY: 180 });
    viewportCanvas.fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 208, clientY: 180 });
    const afterSmallOrbit = hangar.getCameraOrbit();
    expect(Math.abs(afterSmallOrbit.yaw - afterPinch.yaw)).toBeLessThan(0.15);

    // lostpointercapture clears active pointer so subsequent stray moves do not orbit
    viewportCanvas.fire('lostpointercapture', { pointerId: 1, pointerType: 'touch', clientX: 208, clientY: 180 });
    expect(hangar.getCameraOrbit().activePointers).toBe(0);
    viewportCanvas.fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 360, clientY: 180 });
    expect(hangar.getCameraOrbit().yaw).toBeCloseTo(afterSmallOrbit.yaw, 6);

    hangar.dispose();
  });

  it('provides dedicated [Q] Ability pad, AUTO toggle + stick-back cancel, long-press LOCK clear, smooth analog steering, and hybrid mouse pass-through', () => {
    vi.useFakeTimers();
    const { container } = mountTestDom();

    const onCycleLock = vi.fn();
    const onClearLock = vi.fn();
    const onTriggerAbility = vi.fn();
    const onToggleAutoRun = vi.fn();
    const onCancelAutoRun = vi.fn();

    const overlay = new TouchControlsOverlay(
      container as unknown as HTMLElement,
      {
        onCycleLock,
        onClearLock,
        onTriggerAbility,
        onToggleAutoRun,
        onCancelAutoRun,
      },
      'on',
    );

    overlay.updateContext({
      activeFormId: 'cycle',
      modalOpen: false,
      syncAvailable: false,
      autoRunActive: true,
      ability: {
        shortLabel: 'DASH',
        ready: false,
        active: false,
        cooldownRemainingSec: 3.2,
        cooldownTotalSec: 8,
        activeRemainingSec: 0,
        accentHex: '#00f5ff',
      },
    });

    const abilityBtn = container.querySelector('[data-ref="abilityBtn"]')!;
    const abilityLabel = container.querySelector('[data-ref="abilityLabel"]')!;
    const abilitySub = container.querySelector('[data-ref="abilitySub"]')!;
    const autoRunBtn = container.querySelector('[data-ref="autoRunBtn"]')!;
    const lockBtn = container.querySelector('[data-ref="lockBtn"]')!;
    const stickZone = container.querySelector('[data-ref="stickZone"]')!;
    const lookZone = container.querySelector('[data-ref="lookZone"]')!;
    stickZone.rect = { left: 0, top: 0, width: 136, height: 136, right: 136, bottom: 136 };

    expect(abilityLabel.textContent).toBe('DASH');
    expect(abilitySub.textContent).toBe('3.2S');
    expect(abilityBtn.classList.contains('is-cooldown')).toBe(true);
    expect(autoRunBtn.classList.contains('active')).toBe(true);

    // Tap ABILITY & AUTO
    abilityBtn.fire('pointerdown', { pointerId: 1 });
    abilityBtn.fire('pointerup', { pointerId: 1 });
    autoRunBtn.fire('pointerdown', { pointerId: 2 });
    autoRunBtn.fire('pointerup', { pointerId: 2 });
    expect(onTriggerAbility).toHaveBeenCalledTimes(1);
    expect(onToggleAutoRun).toHaveBeenCalledTimes(1);

    // Pulling stick backward cancels Auto-Run
    stickZone.fire('pointerdown', { pointerId: 3, clientX: 68, clientY: 68 });
    stickZone.fire('pointermove', { pointerId: 3, clientX: 68, clientY: 120 });
    expect(onCancelAutoRun).toHaveBeenCalledTimes(1);

    // Partial stick tilt outputs smooth fractional analog steer in [-1..1]
    stickZone.fire('pointermove', { pointerId: 3, clientX: 90, clientY: 68 });
    const partialSnap = overlay.consumeSnapshot();
    expect(partialSnap.stickX).toBeGreaterThan(0.2);
    expect(partialSnap.stickX).toBeLessThan(0.7);

    // Verify CycleController turns proportionally slower for partial analog steer vs full digital steer
    const up = new THREE.Vector3(0, 1, 0);
    const flatWorld: WorldQuery = {
      sampleSurface: () => ({
        height: 0,
        normal: up,
        surfaceType: 'plate',
        slope: 0,
        biomeId: 'origamiReach',
      }),
      raycast: () => null,
    };
    const gentleCycle = new CycleController({ mode: 'sandbox' });
    const hardCycle = new CycleController({ mode: 'sandbox' });
    const gentleInput: PlayerInputState = { ...makeNeutralInput(), forward: true, analogSteer: 0.35 };
    const hardInput: PlayerInputState = { ...makeNeutralInput(), forward: true, left: true };
    for (let i = 0; i < 12; i++) {
      gentleCycle.update(1 / 60, gentleInput, flatWorld);
      hardCycle.update(1 / 60, hardInput, flatWorld);
    }
    expect(gentleCycle.yaw).toBeGreaterThan(0.05);
    expect(gentleCycle.yaw).toBeLessThan(hardCycle.yaw * 0.65);

    // Short tap LOCK -> cycles lock; long press (>= LOCK_LONG_PRESS_MS) -> clears lock without cycling
    lockBtn.fire('pointerdown', { pointerId: 4 });
    vi.advanceTimersByTime(120);
    lockBtn.fire('pointerup', { pointerId: 4 });
    expect(onCycleLock).toHaveBeenCalledTimes(1);
    expect(onClearLock).toHaveBeenCalledTimes(0);

    lockBtn.fire('pointerdown', { pointerId: 5 });
    vi.advanceTimersByTime(LOCK_LONG_PRESS_MS + 25);
    lockBtn.fire('pointerup', { pointerId: 5 });
    expect(onClearLock).toHaveBeenCalledTimes(1);
    expect(onCycleLock).toHaveBeenCalledTimes(1);

    // Hybrid device guarantee: mouse pointer on lookZone is NOT captured or preventDefault'd
    const mouseRes = lookZone.fire('pointerdown', {
      pointerId: 99,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    lookZone.fire('pointermove', {
      pointerId: 99,
      pointerType: 'mouse',
      clientX: 480,
      clientY: 260,
    });
    const afterMouse = overlay.consumeSnapshot();
    expect(mouseRes.defaultPrevented).toBe(false);
    expect(afterMouse.lookDragging).toBe(false);
    expect(afterMouse.lookDeltaX).toBe(0);
    expect(afterMouse.lookDeltaY).toBe(0);

    overlay.dispose();
  });

  it('ignores touch-synthesized mousemove events so cameraRig.reticleNdc stays centered on tablets', () => {
    const { canvas, fireWindow } = mountTestDom();
    let nowMs = 1000;
    const input = makeNeutralInput();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    const rig = new CameraRig(camera);

    const onPointerNdc = vi.fn((x: number, y: number) => {
      rig.setPointerNdc(x, y);
    });
    const noop = (): void => {};

    const handle = installInputBindings({
      canvas: canvas as unknown as HTMLCanvasElement,
      input,
      isPlaying: () => true,
      isAnyModalOpen: () => false,
      getActiveFormId: () => 'cycle',
      getGameMode: () => 'sandbox',
      getInvertLookY: () => false,
      unlockAudio: noop,
      toggleMute: noop,
      resetAllInputs: noop,
      clearDebugForcedSpeed: noop,
      onEscapePressed: noop,
      onOpenSaveLoad: noop,
      onOpenUpgrades: noop,
      onOpenMultiplayer: noop,
      onOpenWorldMap: noop,
      onOpenFieldGuide: noop,
      onOpenSignals: noop,
      onToggleTelemetry: noop,
      onCycleTabLock: noop,
      onClearTargetLock: noop,
      onExecuteSync: noop,
      onToggleOverclockSlot: noop,
      onMorphForm: noop,
      onRecompileSafeAnchor: noop,
      onFireWeapon: noop,
      onWheelZoom: noop,
      onPointerNdc,
      onCameraLookMove: noop,
      onCameraPitchDelta: noop,
      onWindowResize: noop,
      now: () => nowMs,
    });

    // Touch tap at t=1000ms followed by browser-synthesized mousemove at t=1150ms -> ignored!
    fireWindow('pointerdown', { pointerType: 'touch', clientX: 80, clientY: 700 });
    nowMs = 1150;
    fireWindow('mousemove', { clientX: 80, clientY: 700 });
    expect(handle.isRecentTouchInput()).toBe(true);
    expect(onPointerNdc).not.toHaveBeenCalled();
    expect(rig.reticleNdc.x).toBe(0);
    expect(rig.reticleNdc.y).toBe(0);

    // Real desktop mousemove after guard window updates reticle NDC cleanly
    nowMs = 1000 + TOUCH_COMPAT_MOUSE_GUARD_MS + 100;
    fireWindow('mousemove', { clientX: 700, clientY: 200 });
    expect(handle.isRecentTouchInput()).toBe(false);
    expect(onPointerNdc).toHaveBeenCalledTimes(1);
    expect(rig.reticleNdc.x).not.toBe(0);

    // Auto-run toggle / setAutoRun helpers synchronize input.forward cleanly
    expect(handle.toggleAutoRun()).toBe(true);
    expect(input.forward).toBe(true);
    handle.setAutoRun(false);
    expect(input.forward).toBe(false);

    handle.dispose();
  });

  it('keeps MENU accessible in HUD Density MINIMAL under touch mode and supports tappable sync banner', () => {
    const { head, container } = mountTestDom();
    const onExecuteSync = vi.fn();
    const hud = new GlowHud(container as unknown as HTMLElement, { onExecuteSync });

    const hudStyle = head.children.find((el) =>
      el.textContent.includes('body.glow-touch-active .glow-hud-root.hud-preset-minimal [data-ref="settingsBtn"]'),
    );
    expect(hudStyle).toBeDefined();
    expect(hudStyle?.textContent).toContain('min-width: 44px');
    expect(hudStyle?.textContent).toContain('min-height: 44px');

    hud.setHudPreset('minimal');
    hud.setTouchActive(true);
    const syncPrompt = container.querySelector('[data-ref="syncPrompt"]')!;
    // Hidden sync prompt must ignore stray clicks
    syncPrompt.fire('click');
    expect(onExecuteSync).toHaveBeenCalledTimes(0);

    // Visible sync prompt is directly tappable on touch devices
    syncPrompt.classList.add('visible');
    syncPrompt.fire('click');
    expect(onExecuteSync).toHaveBeenCalledTimes(1);

    hud.dispose();
  });
});
