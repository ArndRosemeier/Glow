import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_FACTION_IDS,
  getFactionVehicle,
  type FactionId,
} from '../src/factions/index.ts';
import {
  doesSaveMatchAllegiance,
  resolveTitleStartResumeSlot,
  type SaveSlotSummary,
} from '../src/persistence/saveStore.ts';
import {
  ALL_PLAYER_FORM_IDS,
  CycleController,
  FORM_ACCENT_CSS,
  FormRegistry,
  createFactionFormDefinition,
  createFactionVehicleVisual,
  prewarmFactionVehicleCache,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { GlowHud, type FormStripSlotHud } from '../src/ui/hud.ts';

class MockEl {
  readonly tagName: string;
  id = '';
  className = '';
  textContent = '';
  title = '';
  disabled = false;
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: MockEl[] = [];
  private _innerHTML = '';
  private readonly classes = new Set<string>();
  private readonly styleProps = new Map<string, string>();
  readonly style: Record<string, unknown>;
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
      color: '',
      borderLeftColor: '',
      setProperty: (k: string, v: string) => {
        this.styleProps.set(k, v);
      },
      getPropertyValue: (k: string) => this.styleProps.get(k) ?? '',
    };
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    const tagRe = /<(div|span|button|input|p|svg|path|text|circle|line|polygon|polyline)\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(html)) !== null) {
      const el = new MockEl(match[1]);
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
      this.children.push(el);
    }
  }

  append(...nodes: MockEl[]): void {
    this.children.push(...nodes);
  }

  appendChild(node: MockEl): MockEl {
    this.children.push(node);
    return node;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  remove(): void {}

  querySelector(selector: string): MockEl | null {
    const refMatch = /^\[data-ref="([^"]+)"\]$/.exec(selector);
    if (refMatch) {
      return this.children.find((c) => c.dataset['ref'] === refMatch[1]) ?? null;
    }
    return null;
  }
}

function installMockDom() {
  const head = new MockEl('HEAD');
  const body = new MockEl('BODY');
  const container = new MockEl('DIV');
  const byId = new Map<string, MockEl>();
  vi.stubGlobal('document', {
    head,
    body,
    createElement: (tag: string) => new MockEl(tag),
    getElementById: (id: string) => byId.get(id) ?? null,
  });
  vi.stubGlobal('HTMLElement', MockEl);
  vi.stubGlobal('window', {
    addEventListener: () => {},
    removeEventListener: () => {},
    innerWidth: 1280,
    innerHeight: 720,
  });
  return { container };
}

function makeSlotSummary(
  overrides: Partial<SaveSlotSummary> & { id: string; mode: 'normal' | 'rogue' },
): SaveSlotSummary {
  return {
    name: overrides.mode === 'rogue' ? 'IRONMAN RUN' : 'ORIGAMI RUN [AUTO]',
    kind: 'autosave',
    savedAtMs: 1_700_000_000_000,
    biomeLabel: 'ORIGAMI REACH',
    difficulty: 'standard',
    allegianceFaction: 'weavers',
    activeFormId: 'cycle',
    unlockedCount: 1,
    quanta: 120,
    integrity: 100,
    elapsedSeconds: 45,
    worldSeed: 42019,
    ...overrides,
  };
}

function makeFormStripSlots(factionId: FactionId): FormStripSlotHud[] {
  const registry = new FormRegistry();
  for (const formId of ALL_PLAYER_FORM_IDS) {
    registry.register(createFactionFormDefinition(factionId, formId));
  }
  return ALL_PLAYER_FORM_IDS.map((id) => {
    const def = registry.get(id);
    return {
      id: def.id,
      slot: def.slot,
      shortLabel: def.shortLabel,
      displayName: def.displayName,
      weaponLabel: def.weaponLabel,
      controlHint: def.controlHint,
      unlocked: id === 'cycle',
      accentColor: FORM_ACCENT_CSS[id],
    };
  });
}

describe('v0.036 Faction Start Vehicle & Faction-Aware Title Resume Regression Suite', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('spawns the exact matching faction starter vehicle and distinct 3D mesh for all 4 factions', () => {
    prewarmFactionVehicleCache();
    const surfaceMaterial = createVectorSurfaceMaterial();
    const scene = new THREE.Scene();

    const expectedStarterIds: Record<FactionId, string> = {
      weavers: 'weavers_silkblade',
      architects: 'architects_vector_strider',
      reclaimers: 'reclaimers_forge_ram',
      archivists: 'archivists_astrolabe_chariot',
    };

    const hullSignatures = new Set<string>();
    const visualsByFaction = new Map<FactionId, ReturnType<typeof createFactionVehicleVisual>>();

    for (const fid of ALL_FACTION_IDS) {
      const ctrl = new CycleController({
        mode: 'normal',
        allegianceFaction: fid,
        spawnPosition: new THREE.Vector3(0, 0, 0),
      });
      const activeSpec = ctrl.getActiveFactionVehicle();
      expect(activeSpec?.vehicleId).toBe(expectedStarterIds[fid]);
      expect(activeSpec?.displayName).toBe(getFactionVehicle(fid, 'cycle').displayName);

      const vis = createFactionVehicleVisual(fid, 'cycle', { surfaceMaterial });
      vis.mount(scene);
      vis.setVisible(false);
      visualsByFaction.set(fid, vis);

      const posAttr = vis.hullMesh.geometry.getAttribute('position');
      expect(posAttr.count).toBeGreaterThan(30);
      vis.hullMesh.geometry.computeBoundingBox();
      const bb = vis.hullMesh.geometry.boundingBox!;
      const sig = `${posAttr.count}:${bb.min.x.toFixed(2)},${bb.max.x.toFixed(2)},${bb.min.y.toFixed(2)},${bb.max.y.toFixed(2)},${bb.min.z.toFixed(2)},${bb.max.z.toFixed(2)}`;
      hullSignatures.add(sig);
    }

    // All 4 factions must have strictly distinct 3D starter vehicle geometries
    expect(hullSignatures.size).toBe(4);

    // Selecting any faction makes strictly that faction's 3D visual visible
    for (const selected of ALL_FACTION_IDS) {
      for (const [fid, vis] of visualsByFaction.entries()) {
        vis.setVisible(fid === selected);
      }
      const visibleFactions = ALL_FACTION_IDS.filter(
        (fid) => visualsByFaction.get(fid)!.group.visible,
      );
      expect(visibleFactions).toEqual([selected]);
      expect(visualsByFaction.get(selected)!.spec.vehicleId).toBe(expectedStarterIds[selected]);
    }

    for (const vis of visualsByFaction.values()) {
      vis.dispose();
    }
    surfaceMaterial.dispose();
  });

  it('never silently resumes an older faction save when the player chooses a different faction on Start Screen', () => {
    const weaversNormal = makeSlotSummary({
      id: 'normal-autosave',
      mode: 'normal',
      allegianceFaction: 'weavers',
    });
    const weaversRogue = makeSlotSummary({
      id: 'rogue-manual',
      mode: 'rogue',
      kind: 'manual',
      name: 'IRONMAN CITADEL',
      allegianceFaction: 'weavers',
    });
    const legacyNoAllegiance = makeSlotSummary({
      id: 'normal-autosave',
      mode: 'normal',
      allegianceFaction: undefined,
    });

    // Matching faction -> resumes saved run cleanly
    expect(doesSaveMatchAllegiance(weaversNormal, 'weavers')).toBe(true);
    expect(resolveTitleStartResumeSlot('normal', 'weavers', weaversNormal, weaversRogue)?.id).toBe(
      'normal-autosave',
    );
    expect(resolveTitleStartResumeSlot('rogue', 'weavers', weaversNormal, weaversRogue)?.id).toBe(
      'rogue-manual',
    );

    // Different faction chosen on Start Screen -> MUST return null so a fresh run starts in the chosen faction!
    for (const otherFaction of ['architects', 'reclaimers', 'archivists'] as const) {
      expect(doesSaveMatchAllegiance(weaversNormal, otherFaction)).toBe(false);
      expect(
        resolveTitleStartResumeSlot('normal', otherFaction, weaversNormal, weaversRogue),
      ).toBeNull();
      expect(
        resolveTitleStartResumeSlot('rogue', otherFaction, weaversNormal, weaversRogue),
      ).toBeNull();
      expect(
        resolveTitleStartResumeSlot('normal', otherFaction, legacyNoAllegiance, null),
      ).toBeNull();
    }

    // Legacy save without allegianceFaction defaults to weavers -> resumes only for weavers
    expect(doesSaveMatchAllegiance(legacyNoAllegiance, 'weavers')).toBe(true);
    expect(resolveTitleStartResumeSlot('normal', 'weavers', legacyNoAllegiance, null)?.id).toBe(
      'normal-autosave',
    );

    // Sandbox never auto-resumes any save slot
    expect(resolveTitleStartResumeSlot('sandbox', 'weavers', weaversNormal, weaversRogue)).toBeNull();
  });

  it('updates Title Screen Normal/Rogue badges immediately when switching allegiance away from an existing save', () => {
    const { container } = installMockDom();
    const hud = new GlowHud(container as unknown as HTMLElement);
    const root = container.children[0]!;
    const normalBtn = root.querySelector('[data-ref="normalBtn"]')!;
    const normalBadge = root.querySelector('[data-ref="normalResumeBadge"]')!;
    const normalDesc = root.querySelector('[data-ref="normalDesc"]')!;
    const rogueBtn = root.querySelector('[data-ref="rogueBtn"]')!;
    const rogueBadge = root.querySelector('[data-ref="rogueResumeBadge"]')!;

    const weaversNormal = makeSlotSummary({
      id: 'normal-autosave',
      mode: 'normal',
      allegianceFaction: 'weavers',
    });
    const weaversRogue = makeSlotSummary({
      id: 'rogue-manual',
      mode: 'rogue',
      kind: 'manual',
      name: 'IRONMAN CITADEL',
      allegianceFaction: 'weavers',
    });

    hud.setTitleRunSetup('standard', 'weavers');
    hud.setSaveSlotsSummary(weaversNormal, weaversRogue, 2);

    // Matching faction: CONTINUE / RESUME badges active
    expect(normalBtn.classList.contains('has-resume')).toBe(true);
    expect(normalBtn.classList.contains('new-faction-run')).toBe(false);
    expect(normalBadge.textContent).toContain('WVR');
    expect(normalBadge.textContent).toContain('ORIGAMI RUN [AUTO]');
    expect(rogueBtn.classList.contains('has-resume')).toBe(true);
    expect(rogueBadge.textContent).toContain('IRONMAN CITADEL');
    expect(rogueBadge.textContent).toContain('[MANUAL]');

    // Switching to Reclaimers: badges immediately flip to NEW RUN · REC & NEW IRONMAN · REC
    hud.setTitleRunSetup('standard', 'reclaimers');
    expect(normalBtn.classList.contains('has-resume')).toBe(false);
    expect(normalBtn.classList.contains('new-faction-run')).toBe(true);
    expect(normalBadge.textContent).toContain('NEW RUN');
    expect(normalBadge.textContent).toContain('REC');
    expect(normalDesc.textContent).toContain('Forge Ram');
    expect(rogueBtn.classList.contains('has-resume')).toBe(false);
    expect(rogueBtn.classList.contains('new-faction-run')).toBe(true);
    expect(rogueBadge.textContent).toContain('NEW IRONMAN');
    expect(rogueBadge.textContent).toContain('REC');

    // Switching back to Weavers restores CONTINUE / RESUME cleanly
    hud.setTitleRunSetup('standard', 'weavers');
    expect(normalBtn.classList.contains('has-resume')).toBe(true);
    expect(normalBtn.classList.contains('new-faction-run')).toBe(false);
    expect(rogueBtn.classList.contains('has-resume')).toBe(true);
  });

  it('refreshes the bottom HUD form strip weapon label immediately when faction allegiance changes on the same slot', () => {
    const { container } = installMockDom();
    const hud = new GlowHud(container as unknown as HTMLElement);
    const root = container.children[0]!;
    const formWeaponEl = root.querySelector('[data-ref="formWeapon"]')!;

    const baseState = {
      speed: 0,
      maxSpeed: 65,
      boosting: false,
      energy: 100,
      maxEnergy: 100,
      energyLockedOut: false,
      lockoutRemaining: 0,
      activeFormId: 'cycle' as const,
      mode: 'sandbox' as const,
      isFirstPerson: false,
      muted: false,
      reticleNdcX: 0,
      reticleNdcY: 0,
      biomeLabel: 'ORIGAMI REACH',
    };

    for (const fid of ALL_FACTION_IDS) {
      hud.update({
        ...baseState,
        allegianceFaction: fid,
        formSlots: makeFormStripSlots(fid),
      });
      expect(formWeaponEl.textContent).toBe(getFactionVehicle(fid, 'cycle').weaponLabel);
    }
  });
});
