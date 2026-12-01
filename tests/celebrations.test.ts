import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/audio/index.ts';
import { CelebrationFx } from '../src/fx/index.ts';
import { defaultShaderRegistry } from '../src/render/index.ts';
import {
  CELEBRATION_GRAND_DURATION_SEC,
  CELEBRATION_MAJOR_DURATION_SEC,
  CelebrationBanner,
  GlowHud,
  buildCelebrationIconSvg,
  type CelebrationIconId,
} from '../src/ui/index.ts';

function createStubDom() {
  const styles: Array<{ id: string; textContent: string }> = [];

  const makeEl = (tag: string) => {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const styleProps = new Map<string, string>();
    const children: ReturnType<typeof makeEl>[] = [];
    const el: {
      tagName: string;
      id: string;
      className: string;
      innerHTML: string;
      textContent: string;
      children: unknown[];
      style: {
        setProperty: (k: string, v: string) => void;
        getPropertyValue: (k: string) => string;
        transform: string;
      };
      classList: {
        add: (...names: string[]) => void;
        remove: (...names: string[]) => void;
        toggle: (name: string, force?: boolean) => boolean;
        contains: (name: string) => boolean;
      };
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      appendChild: (child: ReturnType<typeof makeEl>) => ReturnType<typeof makeEl>;
      querySelector: (selector: string) => ReturnType<typeof makeEl> | null;
      remove: () => void;
      removed: boolean;
      _refs: Map<string, ReturnType<typeof makeEl>>;
    } = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      innerHTML: '',
      textContent: '',
      children,
      removed: false,
      _refs: new Map(),
      style: {
        transform: '',
        setProperty(k: string, v: string) {
          styleProps.set(k, v);
        },
        getPropertyValue(k: string) {
          return styleProps.get(k) ?? '';
        },
      },
      classList: {
        add(...names: string[]) {
          for (const n of names) classes.add(n);
        },
        remove(...names: string[]) {
          for (const n of names) classes.delete(n);
        },
        toggle(name: string, force?: boolean) {
          const next = force !== undefined ? force : !classes.has(name);
          if (next) classes.add(name);
          else classes.delete(name);
          return next;
        },
        contains(name: string) {
          return classes.has(name);
        },
      },
      setAttribute(k: string, v: string) {
        attrs.set(k, v);
      },
      getAttribute(k: string) {
        return attrs.get(k) ?? null;
      },
      appendChild(child) {
        children.push(child);
        return child;
      },
      querySelector(selector: string) {
        const match = /^\[data-ref="([^"]+)"\]$/.exec(selector);
        if (!match) return null;
        const ref = match[1]!;
        if (!el._refs.has(ref)) {
          el._refs.set(ref, makeEl('div'));
        }
        return el._refs.get(ref) ?? null;
      },
      remove() {
        el.removed = true;
      },
    };
    return el;
  };

  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    head: {
      appendChild(s: { id: string; textContent: string }) {
        styles.push(s);
        return s;
      },
    },
    body,
    getElementById(id: string) {
      return styles.find((s) => s.id === id) ?? null;
    },
    createElement(tag: string) {
      return makeEl(tag);
    },
  };
  return { doc, body, head, styles };
}

describe('CelebrationBanner queue, priority, lifecycle & DOM markup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('runs safely in headless Node with exact enter -> hold -> exit -> next -> idle lifecycle', () => {
    const banner = new CelebrationBanner();
    expect(banner.isActive()).toBe(false);
    expect(banner.getActiveState()).toBeNull();
    expect(banner.getQueueLength()).toBe(0);

    banner.enqueue({
      tier: 'grand',
      eyebrow: 'RELIC ABSORBED',
      title: '[2] HOVER PRISM UNLOCKED',
      actionChip: 'PRESS [2] TO MORPH NOW · 6-DOF HOVER + MIRROR BEAM CUTTER',
      formId: 'hover_prism',
      accentColor: '#ff3ea5',
    });

    expect(banner.isActive()).toBe(true);
    let state = banner.getActiveState()!;
    expect(state.phase).toBe('enter');
    expect(state.durationSec).toBeCloseTo(CELEBRATION_GRAND_DURATION_SEC, 5);
    expect(state.event.title).toBe('[2] HOVER PRISM UNLOCKED');

    // Advance into hold phase
    banner.update(0.2);
    banner.update(0.2);
    state = banner.getActiveState()!;
    expect(state.phase).toBe('hold');

    // Advance into exit phase (within final 0.36s of 4.6s)
    for (let i = 0; i < 20; i++) {
      banner.update(0.2);
    }
    state = banner.getActiveState()!;
    expect(state.phase).toBe('exit');
    expect(state.remainingSec).toBeLessThan(0.36);

    // Finish duration -> returns cleanly to idle
    banner.update(0.25);
    banner.update(0.25);
    expect(banner.isActive()).toBe(false);
    expect(banner.getActiveState()).toBeNull();
  });

  it('maintains FIFO order while prioritizing queued grand unlocks ahead of queued major milestones', () => {
    const banner = new CelebrationBanner();

    banner.enqueue({
      tier: 'major',
      eyebrow: 'ALLIED STANDING',
      title: 'ALLIED · WEAVERS',
      actionChip: 'TERRITORY OPEN',
      durationSec: 1.0,
    });
    banner.enqueue({
      tier: 'major',
      eyebrow: 'FACTION SIGNAL',
      title: 'SIGNAL COMPLETE · DATA COURIER',
      actionChip: '+45 Q',
      durationSec: 1.0,
    });
    banner.enqueue({
      tier: 'grand',
      eyebrow: 'ALLIED FACTION GIFT',
      title: '[2] HOVER PRISM UNLOCKED',
      actionChip: 'PRESS [2] TO MORPH NOW',
      formId: 'hover_prism',
      durationSec: 1.0,
    });
    banner.enqueue({
      tier: 'grand',
      eyebrow: 'VAULT HEIST COMPLETE',
      title: '[3] DELTA WING UNLOCKED',
      actionChip: 'PRESS [3] TO MORPH NOW',
      formId: 'delta_wing',
      durationSec: 1.0,
    });

    // First active remains the initial major event until it completes
    expect(banner.getActiveState()?.event.title).toBe('ALLIED · WEAVERS');
    expect(banner.getQueueLength()).toBe(3);

    const stepFull = () => {
      for (let i = 0; i < 5; i++) banner.update(0.22);
    };

    // Next MUST be the first grand unlock (prioritized ahead of queued major signal)
    stepFull();
    expect(banner.getActiveState()?.event.title).toBe('[2] HOVER PRISM UNLOCKED');
    expect(banner.getQueueLength()).toBe(2);

    // Next MUST be the second grand unlock (FIFO among grands)
    stepFull();
    expect(banner.getActiveState()?.event.title).toBe('[3] DELTA WING UNLOCKED');
    expect(banner.getQueueLength()).toBe(1);

    // Finally the queued major milestone displays cleanly
    stepFull();
    expect(banner.getActiveState()?.event.title).toBe('SIGNAL COMPLETE · DATA COURIER');
    expect(banner.getQueueLength()).toBe(0);

    stepFull();
    expect(banner.isActive()).toBe(false);
  });

  it('renders headline, action keycap chip, and inline Vector SVG emblem into DOM and cleans up on dispose()', () => {
    const { doc, body, styles } = createStubDom();
    vi.stubGlobal('document', doc);

    const banner = new CelebrationBanner();
    expect(styles.length).toBeGreaterThanOrEqual(2);
    expect(body.children.length).toBe(1);

    banner.enqueue({
      tier: 'grand',
      eyebrow: 'RELIC ABSORBED',
      title: '[3] DELTA WING UNLOCKED',
      actionChip: 'PRESS [3] TO MORPH NOW · BANKED 3D FLIGHT + 3-TARGET SHATTER SALVO',
      accentColor: '#ffbe2e',
      icon: 'delta_wing',
      formId: 'delta_wing',
    });

    const host = body.children[0] as ReturnType<typeof createStubDom>['body'];
    expect(host.classList.contains('hidden')).toBe(false);
    expect(host._refs.get('eyebrow')?.textContent).toBe('RELIC ABSORBED');
    expect(host._refs.get('title')?.textContent).toBe('[3] DELTA WING UNLOCKED');
    expect(host._refs.get('chip')?.textContent).toContain('PRESS [3] TO MORPH NOW');
    expect(host._refs.get('emblem')?.innerHTML).toContain('<svg');
    expect(host._refs.get('card')?.classList.contains('tier-grand')).toBe(true);

    // Verify all icon variants produce valid inline SVG markup
    const allIcons: CelebrationIconId[] = [
      'cycle',
      'hover_prism',
      'delta_wing',
      'siege_monolith',
      'allied',
      'singularity',
      'signal',
      'gate',
      'grand_plan',
      'star',
    ];
    for (const icon of allIcons) {
      const svg = buildCelebrationIconSvg(icon, '#2cf6ff');
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
    }

    // Major tier default duration
    banner.clear();
    banner.enqueue({
      tier: 'major',
      eyebrow: 'RELAY GATE SILENCED',
      title: 'LOCAL SPAWNS DISABLED',
      actionChip: '+75 Q',
    });
    expect(banner.getActiveState()?.durationSec).toBeCloseTo(CELEBRATION_MAJOR_DURATION_SEC, 5);
    expect(host._refs.get('card')?.classList.contains('tier-major')).toBe(true);

    banner.dispose();
    expect(banner.isActive()).toBe(false);
    expect(host.removed).toBe(true);
  });

  it('tracks Form Strip slot spotlights safely in headless Node and auto-clears deterministically via dt', () => {
    const hud = new GlowHud();
    expect(hud.getHighlightedFormSlots()).toEqual([]);

    hud.highlightFormSlot('delta_wing', 6.0);
    expect(hud.getHighlightedFormSlots()).toEqual(['delta_wing']);

    for (let i = 0; i < 55; i++) {
      hud.tickFormHighlights(0.1);
    }
    expect(hud.getHighlightedFormSlots()).toEqual(['delta_wing']);

    for (let i = 0; i < 6; i++) {
      hud.tickFormHighlights(0.1);
    }
    expect(hud.getHighlightedFormSlots()).toEqual([]);

    hud.highlightFormSlot('hover_prism', 6.0);
    hud.clearFormSlotHighlights();
    expect(hud.getHighlightedFormSlots()).toEqual([]);
    hud.dispose();
  });
});

describe('CelebrationFx 3D pooled VFX & canonical shader invariants', () => {
  it('pre-allocates strictly on canonical tronRibbonEffect with 0 new shaders, zero NaNs, and clean completion', () => {
    const tracked: THREE.ShaderMaterial[] = [];
    const fx = new CelebrationFx({
      onMaterialCreated: (mat) => tracked.push(mat),
    });

    // Exact 4 canonical shaders invariant
    expect(defaultShaderRegistry.count).toBe(4);
    // 1 pillar + 3 rising rings + 1 instanced spiral spark fountain = 5 pre-allocated materials
    expect(tracked.length).toBe(5);
    expect(fx.isActive()).toBe(false);

    // Grand trigger: 32 motes + 3 staggered rings + 58m vertical pillar
    fx.trigger(new THREE.Vector3(12, 4, -18), 0xffbe2e, 'grand');
    expect(fx.isActive()).toBe(true);

    // Step across full lifecycle and check matrices & transforms for zero NaNs
    let peakRings = 0;
    let peakMotes = 0;
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    for (let i = 0; i < 45; i++) {
      fx.update(0.05);
      peakRings = Math.max(peakRings, fx.getActiveRingCount());
      peakMotes = Math.max(peakMotes, fx.getActiveMoteCount());

      for (const child of fx.group.children) {
        expect(Number.isFinite(child.position.x)).toBe(true);
        expect(Number.isFinite(child.position.y)).toBe(true);
        expect(Number.isFinite(child.position.z)).toBe(true);
        expect(Number.isFinite(child.scale.x)).toBe(true);
        if (child instanceof THREE.InstancedMesh) {
          for (let k = 0; k < child.count; k++) {
            child.getMatrixAt(k, mat4);
            mat4.decompose(pos, quat, scale);
            expect(Number.isFinite(pos.x)).toBe(true);
            expect(Number.isFinite(pos.y)).toBe(true);
            expect(Number.isFinite(pos.z)).toBe(true);
            expect(Number.isFinite(scale.x)).toBe(true);
          }
        }
      }
    }

    expect(peakRings).toBe(3);
    expect(peakMotes).toBe(32);
    expect(fx.isActive()).toBe(false);

    // Major trigger uses 24 spiral motes (all launched after 0.35s stagger)
    fx.trigger(new THREE.Vector3(0, 2, 0), 0x2cf6ff, 'major');
    for (let i = 0; i < 4; i++) {
      fx.update(0.1);
    }
    expect(fx.isActive()).toBe(true);
    expect(fx.getActiveMoteCount()).toBe(24);

    // Verify razor-sharp hexagonal wireframe prism lattice + 3 hex rings + spiraling vector shards
    const latticeMesh = fx.group.getObjectByName('CelebrationHexPrismLattice') as THREE.Mesh | undefined;
    expect(latticeMesh).toBeDefined();
    expect(latticeMesh!.geometry.getAttribute('position').count).toBeGreaterThanOrEqual(200);
    for (const mat of tracked) {
      expect(mat.name).toBe('tronRibbonEffect');
      expect(mat.uniforms['uMode']?.value).toBe(1);
    }

    fx.reset();
    expect(fx.isActive()).toBe(false);
    expect(defaultShaderRegistry.count).toBe(4);
    fx.dispose();
  });
});

describe('AudioEngine.playCelebrationFanfare', () => {
  it('runs cleanly with zero throws in headless Node for both grand and major tiers', () => {
    const engine = new AudioEngine();
    expect(() => engine.playCelebrationFanfare('grand')).not.toThrow();
    expect(() => engine.playCelebrationFanfare('major')).not.toThrow();
    engine.setMuted(true);
    expect(() => engine.playCelebrationFanfare('grand')).not.toThrow();
    engine.dispose();
  });

  it('synthesizes ascending Tron arpeggios + sub-pad swell when AudioContext is active and respects mute', () => {
    const freqs: number[] = [];
    const makeParam = () => ({
      value: 0,
      setValueAtTime: vi.fn((v: number) => {
        freqs.push(v);
      }),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    });
    const fakeCtx = {
      currentTime: 2.0,
      state: 'running',
      sampleRate: 44100,
      destination: {},
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: makeParam(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: {
          value: 0,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        Q: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      close: vi.fn(() => Promise.resolve()),
    };

    const engine = new AudioEngine();
    // Inject mock AudioContext & gated SFX bus to verify exact oscillator synthesis schedule
    const internal = engine as unknown as {
      ctx: unknown;
      masterGain: unknown;
      sfxMasterGain: unknown;
      gameplaySfxGateGain: unknown;
    };
    internal.ctx = fakeCtx;
    internal.masterGain = { gain: makeParam(), connect: vi.fn() };
    internal.sfxMasterGain = { gain: makeParam(), connect: vi.fn() };
    internal.gameplaySfxGateGain = { gain: makeParam(), connect: vi.fn() };

    engine.playCelebrationFanfare('grand');
    // 1 sub-pad (130.8 Hz) + 5 notes * 2 (fundamental + fifth harmonic) = 11 oscillators
    expect(fakeCtx.createOscillator).toHaveBeenCalledTimes(11);
    expect(freqs).toContain(130.8);
    expect(freqs).toContain(261.6);
    expect(freqs).toContain(392.0);
    expect(freqs).toContain(493.9);
    expect(freqs).toContain(587.3);
    expect(freqs).toContain(784.0);

    fakeCtx.createOscillator.mockClear();
    freqs.length = 0;

    engine.playCelebrationFanfare('major');
    // 3 notes * 2 (fundamental + fifth harmonic) = 6 oscillators
    expect(fakeCtx.createOscillator).toHaveBeenCalledTimes(6);
    expect(freqs).toContain(392.0);
    expect(freqs).toContain(493.9);
    expect(freqs).toContain(587.3);

    // Muted produces zero new oscillators
    fakeCtx.createOscillator.mockClear();
    engine.setMuted(true);
    engine.playCelebrationFanfare('grand');
    expect(fakeCtx.createOscillator).toHaveBeenCalledTimes(0);

    engine.dispose();
  });
});
