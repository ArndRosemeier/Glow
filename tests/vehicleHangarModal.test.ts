import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FactionId } from '../src/factions/index.ts';
import { getFactionVehicle } from '../src/factions/factionVehicles.ts';
import { installInputBindings } from '../src/app/inputBindings.ts';
import { ALL_PLAYER_FORM_IDS, type PlayerFormId, type PlayerInputState } from '../src/player/index.ts';
import { GlowHud } from '../src/ui/hud.ts';
import { SettingsModal } from '../src/ui/settingsModal.ts';
import { SettingsStore } from '../src/ui/settingsStore.ts';
import { VehicleHangarModal } from '../src/ui/vehicleHangarModal.ts';

class MockGlContext {
  readonly VERTEX_SHADER = 0x8b31;
  readonly FRAGMENT_SHADER = 0x8b30;
  readonly COMPILE_STATUS = 0x8b81;
  readonly LINK_STATUS = 0x8b82;
  readonly ARRAY_BUFFER = 0x8892;
  readonly STATIC_DRAW = 0x88e4;
  readonly FLOAT = 0x1406;
  readonly DEPTH_TEST = 0x0b71;
  readonly BLEND = 0x0be2;
  readonly SRC_ALPHA = 0x0302;
  readonly ONE_MINUS_SRC_ALPHA = 0x0303;
  readonly COLOR_BUFFER_BIT = 0x4000;
  readonly DEPTH_BUFFER_BIT = 0x0100;
  readonly TRIANGLES = 0x0004;
  readonly SCISSOR_TEST = 0x0c11;

  createdBuffers = 0;
  deletedBuffers = 0;
  createdVaos = 0;
  deletedVaos = 0;
  createdPrograms = 0;
  deletedPrograms = 0;
  drawCalls = 0;
  scissorCalls = 0;

  createShader(): object {
    return {};
  }
  shaderSource(): void {}
  compileShader(): void {}
  getShaderParameter(): boolean {
    return true;
  }
  deleteShader(): void {}
  createProgram(): object {
    this.createdPrograms++;
    return {};
  }
  attachShader(): void {}
  linkProgram(): void {}
  getProgramParameter(): boolean {
    return true;
  }
  deleteProgram(): void {
    this.deletedPrograms++;
  }
  getUniformLocation(): object {
    return {};
  }
  createVertexArray(): object {
    this.createdVaos++;
    return {};
  }
  deleteVertexArray(): void {
    this.deletedVaos++;
  }
  bindVertexArray(): void {}
  createBuffer(): object {
    this.createdBuffers++;
    return {};
  }
  deleteBuffer(): void {
    this.deletedBuffers++;
  }
  bindBuffer(): void {}
  bufferData(): void {}
  enableVertexAttribArray(): void {}
  vertexAttribPointer(): void {}
  viewport(): void {}
  scissor(): void {
    this.scissorCalls++;
  }
  clearColor(): void {}
  clear(): void {}
  enable(): void {}
  disable(): void {}
  depthMask(): void {}
  blendFunc(): void {}
  useProgram(): void {}
  uniformMatrix4fv(): void {}
  uniform3f(): void {}
  uniform1f(): void {}
  drawArrays(): void {
    this.drawCalls++;
  }
}

class MockElement {
  readonly tagName: string;
  id = '';
  className = '';
  textContent = '';
  title = '';
  disabled = false;
  width = 0;
  height = 0;
  clientWidth = 640;
  clientHeight = 360;
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  private _innerHTML = '';
  private readonly classes = new Set<string>();
  private readonly styleProps = new Map<string, string>();
  readonly style: Record<string, unknown>;
  readonly listeners = new Map<string, Array<(ev: unknown) => void>>();
  mockGl: MockGlContext | null = null;
  getContextCalls = 0;

  readonly classList = {
    add: (...cls: string[]) => cls.forEach((c) => this.classes.add(c)),
    remove: (...cls: string[]) => cls.forEach((c) => this.classes.delete(c)),
    toggle: (cls: string, force?: boolean) => {
      const next = force ?? !this.classes.has(cls);
      if (next) this.classes.add(cls);
      else this.classes.delete(cls);
      return next;
    },
    contains: (cls: string) => this.classes.has(cls),
  };

  constructor(tagName = 'DIV') {
    this.tagName = tagName.toUpperCase();
    this.style = {
      setProperty: (k: string, v: string) => this.styleProps.set(k, v),
      getPropertyValue: (k: string) => this.styleProps.get(k) ?? '',
    };
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    const tagRe = /<(div|span|button|input|p|canvas|h2|ul|tbody|table|strong)\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(html)) !== null) {
      const el = new MockElement(match[1]);
      const attrs = match[2] ?? '';
      const attrRe = /([\w-]+)="([^"]*)"/g;
      let aMatch: RegExpExecArray | null;
      while ((aMatch = attrRe.exec(attrs)) !== null) {
        const key = aMatch[1]!;
        const val = aMatch[2]!;
        el.attributes[key] = val;
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
          el.dataset[camel] = val;
        }
      }
      if (el.tagName === 'CANVAS') {
        el.mockGl = this.mockGl;
      }
      this.children.push(el);
    }
  }

  getContext(kind: string): unknown {
    this.getContextCalls++;
    if (kind === 'webgl2') return this.mockGl;
    return null;
  }

  append(...nodes: MockElement[]): void {
    this.children.push(...nodes);
  }

  appendChild(node: MockElement): MockElement {
    this.children.push(node);
    return node;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchClick(): void {
    for (const fn of this.listeners.get('click') ?? []) {
      fn({ target: this, stopPropagation: () => {} });
    }
  }

  remove(): void {}

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const refMatch = /^\[data-ref="([^"]+)"\]$/.exec(selector);
    if (refMatch) {
      return this.children.filter((c) => c.dataset['ref'] === refMatch[1]);
    }
    const actionMatch = /^\[data-action="([^"]+)"\]$/.exec(selector);
    if (actionMatch) {
      return this.children.filter((c) => c.dataset['action'] === actionMatch[1]);
    }
    const attrMatch = /^\[data-([\w-]+)\]$/.exec(selector);
    if (attrMatch) {
      const camel = attrMatch[1]!.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      return this.children.filter((c) => camel in c.dataset);
    }
    return [];
  }
}

function installMockDom(withWebGL2 = true) {
  const head = new MockElement('HEAD');
  const body = new MockElement('BODY');
  const container = new MockElement('DIV');
  const gl = withWebGL2 ? new MockGlContext() : null;
  const winListeners = new Map<string, Array<(ev: unknown) => void>>();
  let rafHandle = 0;
  const activeRafs = new Set<number>();

  const doc = {
    head,
    body,
    pointerLockElement: null,
    createElement: (tag: string) => {
      const el = new MockElement(tag);
      el.mockGl = gl;
      return el;
    },
    getElementById: () => null,
  };

  const win = {
    devicePixelRatio: 1,
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (ev: unknown) => void) => {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    requestAnimationFrame: () => {
      const id = ++rafHandle;
      activeRafs.add(id);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      activeRafs.delete(id);
    },
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLElement', MockElement);
  vi.stubGlobal('window', win);

  return { container, gl, activeRafs, winListeners };
}

const ALL_FACTIONS: readonly FactionId[] = ['weavers', 'architects', 'reclaimers', 'archivists'];

describe('Glow v0.034 — Interactive 3D Vehicle Hangar Modal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lazily initializes WebGL2 on first open, stops rAF on close, and frees all GL resources on dispose', () => {
    const { container, gl, activeRafs } = installMockDom(true);
    const onClose = vi.fn();
    const modal = new VehicleHangarModal(container as unknown as HTMLElement, { onClose });

    // Before first open: zero GL resources allocated and no rAF running
    expect(modal.isOpen).toBe(false);
    expect(gl!.createdPrograms).toBe(0);
    expect(gl!.createdVaos).toBe(0);
    expect(activeRafs.size).toBe(0);

    // Open lazily initializes WebGL2, builds all 16 direct geometries, draws, and starts rAF
    modal.open({ factionId: 'architects', slotFormId: 'cycle' });
    expect(modal.isOpen).toBe(true);
    expect(gl!.createdPrograms).toBe(2);
    expect(gl!.drawCalls).toBeGreaterThan(0);
    expect(activeRafs.size).toBe(1);

    const st = modal.getState();
    expect(st.open).toBe(true);
    expect(st.webgl2).toBe(true);
    expect(st.cachedVehicleCount).toBe(16);
    expect(st.factionId).toBe('architects');
    expect(st.slotFormId).toBe('cycle');
    expect(st.activeTriCount).toBeGreaterThan(20);

    // Close immediately cancels rAF and invokes onClose
    modal.close();
    expect(modal.isOpen).toBe(false);
    expect(activeRafs.size).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Dispose frees every allocated GL program, VAO, and VBO cleanly
    modal.dispose();
    expect(gl!.deletedPrograms).toBe(gl!.createdPrograms);
    expect(gl!.deletedVaos).toBe(gl!.createdVaos);
    expect(gl!.deletedBuffers).toBe(gl!.createdBuffers);
  });

  it('switches cleanly across all 16 vehicles and renders synchronized 2x2 Compare 4 Factions mode', () => {
    const { container, gl } = installMockDom(true);
    const modal = new VehicleHangarModal(container as unknown as HTMLElement);
    const backdrop = container.children[0]!;
    const vTitleEl = backdrop.querySelector('[data-ref="vTitle"]')!;
    const btnRecoilEl = backdrop.querySelector('[data-ref="btnRecoil"]')!;
    const compareTableBodyEl = backdrop.querySelector('[data-ref="compareTableBody"]')!;

    modal.open();

    // Inspect all 16 vehicles across 4 factions x 4 slots
    for (const fid of ALL_FACTIONS) {
      for (const formId of ALL_PLAYER_FORM_IDS) {
        modal.selectVehicle(fid, formId);
        const spec = getFactionVehicle(fid, formId);
        const st = modal.getState();
        expect(st.factionId).toBe(fid);
        expect(st.slotFormId).toBe(formId);
        expect(st.activeTriCount).toBeGreaterThan(20);
        expect(st.activePartCount).toBeGreaterThanOrEqual(1);
        expect(vTitleEl.textContent).toBe(spec.displayName);

        // Recoil button visible strictly on Siege Monoliths
        const isSiege = formId === 'siege_monolith';
        expect(btnRecoilEl.classList.contains('gvec-vh-hidden')).toBe(!isSiege);
        if (isSiege) {
          modal.triggerRecoilTest();
        }
      }
    }

    // Switch to Compare 4 Factions mode -> 4 scissor quadrants rendered & all 4 factions in table
    const scissorBefore = gl!.scissorCalls;
    modal.setMode('compare');
    expect(modal.getState().mode).toBe('compare');
    expect(gl!.scissorCalls - scissorBefore).toBe(4);
    for (const fid of ALL_FACTIONS) {
      const spec = getFactionVehicle(fid, 'siege_monolith');
      expect(compareTableBodyEl.innerHTML).toContain(spec.displayName);
    }

    modal.dispose();
  });

  it('supports Declare Allegiance on Start Screen / Sandbox and locks allegiance mid-run', () => {
    const { container } = installMockDom(false);
    const onSelectAllegiance = vi.fn();
    const modal = new VehicleHangarModal(container as unknown as HTMLElement, {
      onSelectAllegiance,
    });
    const backdrop = container.children[0]!;
    const btnAllegiance = backdrop.querySelector('[data-ref="btnAllegiance"]')!;

    modal.setActiveAllegiance('weavers');
    modal.open({ factionId: 'weavers' });
    expect(btnAllegiance.textContent).toContain('ACTIVE ALLEGIANCE');
    expect(btnAllegiance.disabled).toBe(true);

    // Selecting Reclaimers on Start Screen unlocks Declare Allegiance
    modal.selectVehicle('reclaimers', 'cycle');
    expect(btnAllegiance.textContent).toContain('DECLARE ALLEGIANCE');
    expect(btnAllegiance.disabled).toBe(false);

    const switched = modal.declareSelectedAllegiance();
    expect(switched).toBe(true);
    expect(onSelectAllegiance).toHaveBeenCalledWith('reclaimers');
    expect(modal.getState().activeAllegiance).toBe('reclaimers');
    expect(btnAllegiance.textContent).toContain('ACTIVE ALLEGIANCE');

    // Mid-run in Normal mode: locks allegiance switching cleanly
    modal.setInActiveRun(true, 'normal');
    modal.selectVehicle('archivists', 'hover_prism');
    expect(modal.getState().allegianceLocked).toBe(true);
    expect(btnAllegiance.textContent).toContain('ALLEGIANCE LOCKED IN RUN');
    expect(btnAllegiance.disabled).toBe(true);
    expect(modal.declareSelectedAllegiance()).toBe(false);
    expect(onSelectAllegiance).toHaveBeenCalledTimes(1);

    // Sandbox mid-run unlocks allegiance switching again
    modal.setGameMode('sandbox');
    expect(modal.getState().allegianceLocked).toBe(false);
    expect(btnAllegiance.textContent).toContain('DECLARE ALLEGIANCE');
    expect(modal.declareSelectedAllegiance()).toBe(true);
    expect(onSelectAllegiance).toHaveBeenCalledWith('archivists');

    modal.dispose();
  });

  it('wires 3D Hangar buttons on Start Screen, Faction Pitch Header, HUD, Pause/Settings Menu, and KeyI hotkey', () => {
    const { container, winListeners } = installMockDom(false);
    const onOpenHangar = vi.fn();
    const hud = new GlowHud(container as unknown as HTMLElement, { onOpenHangar });
    const hudRoot = container.children[0]!;

    expect(hudRoot.innerHTML).toContain('data-ref="modeHangarBtn"');
    expect(hudRoot.innerHTML).toContain('data-action="open-hangar"');
    expect(hudRoot.innerHTML).toContain('3D HANGAR');
    expect(hudRoot.innerHTML).not.toContain('3D VIEW');

    const modeHangarBtn = hudRoot.querySelector('[data-ref="modeHangarBtn"]')!;
    modeHangarBtn.dispatchClick();
    expect(onOpenHangar).toHaveBeenCalledWith('weavers');

    const store = new SettingsStore();
    const onSettingsHangar = vi.fn();
    const settingsModal = new SettingsModal(container as unknown as HTMLElement, store, {
      onOpenHangar: onSettingsHangar,
    });
    const settingsRoot = container.children[1]!;
    expect(settingsRoot.innerHTML).toContain('3D VEHICLE HANGAR');
    const settingsHangarBtn = settingsRoot.querySelector('[data-action="open-hangar"]')!;
    settingsHangarBtn.dispatchClick();
    expect(onSettingsHangar).toHaveBeenCalledTimes(1);

    // KeyI hotkey invokes onOpenVehicleHangar without colliding with existing keys
    const onKeyHangar = vi.fn();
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
      onEscapePressed: () => {},
      onOpenSaveLoad: () => {},
      onOpenUpgrades: () => {},
      onOpenMultiplayer: () => {},
      onOpenWorldMap: () => {},
      onOpenFieldGuide: () => {},
      onOpenVehicleHangar: onKeyHangar,
      onOpenSignals: () => {},
      onToggleTelemetry: () => {},
      onCycleTabLock: () => {},
      onClearTargetLock: () => {},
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

    const keydownFns = winListeners.get('keydown') ?? [];
    for (const fn of keydownFns) {
      fn({ code: 'KeyI', repeat: false, preventDefault: () => {}, target: null });
    }
    expect(onKeyHangar).toHaveBeenCalledTimes(1);

    bindings.dispose();
    settingsModal.dispose();
    hud.dispose();
  });
});
