import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFactionVehicle } from '../src/factions/factionVehicles.ts';
import { defaultCoalitionRoomRules } from '../src/net/protocol.ts';
import { ChangelogModal, formatChangelogHighlight } from '../src/ui/changelogModal.ts';
import { GLOW_DESIGN_SYSTEM_CSS } from '../src/ui/designTokens.ts';
import { GlowHud } from '../src/ui/hud.ts';
import { MultiplayerModal } from '../src/ui/multiplayerModal.ts';
import { SettingsModal } from '../src/ui/settingsModal.ts';
import { SettingsStore } from '../src/ui/settingsStore.ts';
import { VehicleHangarModal } from '../src/ui/vehicleHangarModal.ts';
import { WorldMapModal } from '../src/ui/worldMapModal.ts';
import { APP_VERSION, CHANGELOG } from '../src/version.ts';

class LightNode {
  readonly tagName: string;
  id = '';
  title = '';
  value = '';
  type = '';
  disabled = false;
  checked = false;
  textContent = '';
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  parentElement: LightNode | null = null;
  children: LightNode[] = [];
  private _innerHTML = '';
  private readonly classes = new Set<string>();
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();
  readonly style: Record<string, string> & { setProperty?: (k: string, v: string) => void } = {};
  readonly classList = {
    add: (...tokens: string[]) => tokens.forEach((t) => t && this.classes.add(t)),
    remove: (...tokens: string[]) => tokens.forEach((t) => this.classes.delete(t)),
    toggle: (token: string, force?: boolean) => {
      const next = force ?? !this.classes.has(token);
      if (next) this.classes.add(token);
      else this.classes.delete(token);
      return next;
    },
    contains: (token: string) => this.classes.has(token),
  };

  constructor(tagName = 'DIV') {
    this.tagName = tagName.toUpperCase();
    this.style.setProperty = (k: string, v: string) => {
      this.style[k] = v;
    };
  }

  get className(): string {
    return [...this.classes].join(' ');
  }

  set className(val: string) {
    this.classes.clear();
    for (const token of val.split(/\s+/)) {
      if (token) this.classes.add(token);
    }
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    const tagRe = /<(div|button|span|strong|input|select|option|section|article|ul|li|p|canvas|svg|h\d)([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(html)) !== null) {
      const node = new LightNode(m[1]!);
      node.parentElement = this;
      const attrs = m[2] ?? '';
      const attrRe = /([\w-]+)="([^"]*)"/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrs)) !== null) {
        const key = am[1]!;
        const val = am[2]!;
        node.attributes[key] = val;
        if (key === 'class') {
          node.className = val;
        } else if (key === 'id') {
          node.id = val;
        } else if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
          node.dataset[camel] = val;
        }
      }
      this.children.push(node);
    }
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 960, height: 540, right: 960, bottom: 540 };
  }

  getContext(): null {
    return null;
  }

  append(...nodes: LightNode[]): void {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
  }

  appendChild(node: LightNode): LightNode {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  getAttribute(k: string): string | null {
    return this.attributes[k] ?? null;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  removeEventListener(): void {}
  remove(): void {}

  closest(selector: string): LightNode | null {
    let cur: LightNode | null = this;
    while (cur) {
      if (cur.matchesSimple(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  click(): void {
    let cur: LightNode | null = this;
    while (cur) {
      for (const fn of cur.listeners.get('click') ?? []) {
        fn({ target: this, currentTarget: cur, preventDefault() {}, stopPropagation() {} });
      }
      cur = cur.parentElement;
    }
  }

  private matchesSimple(selector: string): boolean {
    const attrEq = /^\[([\w-]+)="([^"]+)"\]$/.exec(selector);
    if (attrEq) {
      const [, attr, val] = attrEq;
      if (attr!.startsWith('data-')) {
        const camel = attr!.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        return this.dataset[camel] === val;
      }
      return this.attributes[attr!] === val;
    }
    const attrPresence = /^\[([\w-]+)\]$/.exec(selector);
    if (attrPresence) {
      const attr = attrPresence[1]!;
      if (attr.startsWith('data-')) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        return camel in this.dataset;
      }
      return attr in this.attributes;
    }
    if (selector === 'canvas') return this.tagName === 'CANVAS';
    return false;
  }

  querySelector(selector: string): LightNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): LightNode[] {
    const out: LightNode[] = [];
    const visit = (node: LightNode) => {
      for (const child of node.children) {
        if (child.matchesSimple(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

function installLightDom() {
  const head = new LightNode('HEAD');
  const body = new LightNode('BODY');
  const container = new LightNode('DIV');
  const byId = new Map<string, LightNode>();

  const doc = {
    head,
    body,
    createElement: (tag: string) => new LightNode(tag),
    getElementById: (id: string) => byId.get(id) ?? null,
  };
  const origAppend = head.appendChild.bind(head);
  head.appendChild = (node: LightNode) => {
    if (node.id) byId.set(node.id, node);
    return origAppend(node);
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    requestAnimationFrame: vi.fn(() => 1),
    cancelAnimationFrame: vi.fn(),
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });

  return { container };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Phase 2 Modal & Start Screen UX (v0.048)', () => {
  it('renders approachable Start Screen with full readable faction/difficulty names, dominant Play CTA, single 3D Hangar button, and clean pitch card', () => {
    const { container } = installLightDom();
    const hud = new GlowHud(container as unknown as HTMLElement);
    const root = container.children[0]!;

    // Full readable faction allegiance names (no cryptic WVR/ARC/REC/ARV pill labels)
    for (const name of ['Weavers', 'Architects', 'Reclaimers', 'Archivists']) {
      expect(root.innerHTML).toContain(name);
    }
    // Full readable difficulty names
    for (const diff of ['Zen', 'Standard', 'Veteran', 'Overclock', 'Apex']) {
      expect(root.innerHTML).toContain(diff);
    }
    // Dominant primary CTA + calm secondary modes with preserved data-ref hooks
    expect(root.querySelector('[data-ref="normalBtn"]')?.classList.contains('primary-cta')).toBe(true);
    expect(root.querySelector('[data-ref="sandboxBtn"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="rogueBtn"]')).not.toBeNull();

    // Single 3D Hangar button (no duplicate 3D VIEW button)
    expect(root.innerHTML).toContain('3D HANGAR');
    expect(root.innerHTML).not.toContain('3D VIEW');

    // Clean faction pitch card (no 2x2 role/weapon grid or Strengths/Trade-offs wall on Title Screen)
    expect(root.querySelector('[data-ref="titleFactionSummary"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="titleFactionFleet"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="titleDiplomacyPreview"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="titleFactionTradeoff"]')).toBeNull();

    hud.dispose();
  });

  it('splits System Settings into 4 crisp tabs (gameplay, hud, audio, system) with 1-click Audio sliders', () => {
    const { container } = installLightDom();
    const store = new SettingsStore();
    const modal = new SettingsModal(container as unknown as HTMLElement, store);
    const root = container.children[0]!;

    const tabBtns = root.querySelectorAll('[data-settings-tab]');
    expect(tabBtns.map((b) => b.dataset['settingsTab'])).toEqual(['gameplay', 'hud', 'audio', 'system']);

    expect(modal.getActiveTab()).toBe('gameplay');
    expect(root.querySelector('[data-settings-panel="gameplay"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-settings-panel="audio"]')?.classList.contains('hidden')).toBe(true);

    // 1-click switch to AUDIO tab shows sliders immediately without scrolling
    const audioTabBtn = root.querySelector('[data-settings-tab="audio"]')!;
    audioTabBtn.click();
    expect(modal.getActiveTab()).toBe('audio');
    expect(root.querySelector('[data-settings-panel="audio"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-settings-panel="gameplay"]')?.classList.contains('hidden')).toBe(true);
    expect(root.querySelector('[data-ref="volInput"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="musicVolInput"]')).not.toBeNull();
    expect(root.querySelector('[data-ref="sfxVolInput"]')).not.toBeNull();
    expect(root.querySelector('[data-toggle="engineHumEnabled"]')).not.toBeNull();
    expect(root.querySelector('[data-action="toggle-audio-mute"]')).not.toBeNull();

    // HUD & SYSTEM tabs expose HUD Density Preset & 4 Quick Access links
    root.querySelector('[data-settings-tab="hud"]')!.click();
    expect(modal.getActiveTab()).toBe('hud');
    expect(root.querySelector('[data-settings-panel="hud"]')?.classList.contains('hidden')).toBe(false);

    root.querySelector('[data-settings-tab="system"]')!.click();
    expect(modal.getActiveTab()).toBe('system');
    expect(root.querySelector('[data-settings-panel="system"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-ref="settingsQuickAccess"]')).not.toBeNull();

    modal.dispose();
  });

  it('starts War Room CUSTOMIZE RULES drawer collapsed with a live summary chip and expands cleanly on click', () => {
    const { container } = installLightDom();
    const modal = new MultiplayerModal(container as unknown as HTMLElement);
    const root = container.children[0]!;

    modal.setState({
      status: 'offline',
      configured: false,
      callsign: 'PILOT',
      roomCode: null,
      roomName: null,
      roomMode: 'normal',
      isHost: true,
      roster: [],
      lobbyRooms: [],
      rules: defaultCoalitionRoomRules('grid_war'),
      pledgedFactionId: 'weavers',
      aiPilots: [],
    });

    const drawerBody = root.querySelector('[data-ref="rulesDrawerBody"]')!;
    const summaryChip = root.querySelector('[data-ref="rulesSummaryChip"]')!;
    const toggleBtn = root.querySelector('[data-action="toggle-rules-drawer"]')!;

    expect(modal.isRulesDrawerOpen()).toBe(false);
    expect(drawerBody.classList.contains('collapsed')).toBe(true);
    expect(summaryChip.textContent).toContain('2v2 PvP');
    expect(summaryChip.textContent).toContain('All Unlocked');
    expect(summaryChip.textContent).toContain('Standard');

    // Expand drawer in 1 click
    toggleBtn.click();
    expect(modal.isRulesDrawerOpen()).toBe(true);
    expect(drawerBody.classList.contains('collapsed')).toBe(false);

    // Calm non-button offline status chip (no developer VITE_GAMEHUB_KEY warning)
    expect(root.querySelector('[data-ref="statusBadge"]')?.textContent).toContain('SOLO · OFFLINE');
    expect(root.innerHTML).not.toContain('VITE_GAMEHUB_KEY');

    modal.dispose();
  });

  it('organizes 3D Vehicle Hangar right inspector into Overview, Tech Specs, and Doctrine tabs without dev telemetry in Overview', () => {
    const { container } = installLightDom();
    const modal = new VehicleHangarModal(container as unknown as HTMLElement);
    modal.selectVehicle('weavers', 'cycle');
    const root = container.children[0]!;

    // No raw "16 REAL MESHES" developer banner in header
    expect(root.innerHTML).not.toContain('16 REAL MESHES');

    const tabs = root.querySelectorAll('[data-hangar-tab]');
    expect(tabs.map((t) => t.dataset['hangarTab'])).toEqual(['overview', 'specs', 'doctrine']);

    expect(modal.getActiveTab()).toBe('overview');
    expect(root.querySelector('[data-hangar-panel="overview"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-hangar-panel="specs"]')?.classList.contains('hidden')).toBe(true);
    expect(root.querySelector('[data-hangar-panel="doctrine"]')?.classList.contains('hidden')).toBe(true);

    // Overview hides raw internal silhouetteKey and shows [Q] Signature Ability + 4 rating bars
    const spec = getFactionVehicle('weavers', 'cycle');
    const hudSub = root.querySelector('[data-ref="hudSub"]')!;
    expect(hudSub.textContent).not.toContain(spec.silhouetteKey);
    expect(root.querySelector('[data-ref="vAbilityName"]')?.textContent).toBe(spec.secondaryAbility.name);
    expect(root.querySelector('[data-ref="vRatingBars"]')?.innerHTML).toContain('Speed');
    expect(root.querySelector('[data-ref="vRatingBars"]')?.innerHTML).toContain('Utility');

    // Switching to TECH SPECS and DOCTRINE toggles panels cleanly
    root.querySelector('[data-hangar-tab="specs"]')!.click();
    expect(modal.getActiveTab()).toBe('specs');
    expect(root.querySelector('[data-hangar-panel="specs"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-hangar-panel="overview"]')?.classList.contains('hidden')).toBe(true);

    root.querySelector('[data-hangar-tab="doctrine"]')!.click();
    expect(modal.getActiveTab()).toBe('doctrine');
    expect(root.querySelector('[data-hangar-panel="doctrine"]')?.classList.contains('hidden')).toBe(false);
    expect(root.querySelector('[data-hangar-panel="specs"]')?.classList.contains('hidden')).toBe(true);

    modal.dispose();
  });

  it('provides clickable Tactical World Map layer filter chips with GATES off by default', () => {
    const { container } = installLightDom();
    const mapModal = new WorldMapModal(container as unknown as HTMLElement);
    const root = container.children[0]!;

    const chips = root.querySelectorAll('[data-map-layer]');
    expect(chips.map((c) => c.dataset['mapLayer'])).toEqual([
      'objectives',
      'relics',
      'pilots',
      'gates',
      'terrain',
    ]);

    expect(mapModal.getLayerState()).toEqual({
      objectives: true,
      relics: true,
      pilots: true,
      gates: false,
      terrain: true,
    });

    const gatesChip = root.querySelector('[data-map-layer="gates"]')!;
    expect(gatesChip.classList.contains('active')).toBe(false);

    // Clicking GATES toggles it ON cleanly
    gatesChip.click();
    expect(mapModal.getLayerState().gates).toBe(true);
    expect(gatesChip.classList.contains('active')).toBe(true);

    // Toggling TERRAIN and RELICS OFF updates state cleanly
    root.querySelector('[data-map-layer="terrain"]')!.click();
    root.querySelector('[data-map-layer="relics"]')!.click();
    expect(mapModal.getLayerState().terrain).toBe(false);
    expect(mapModal.getLayerState().relics).toBe(false);

    mapModal.dispose();
  });

  it('formats Release Notes cleanly without raw .ts file path dumps and syncs APP_VERSION 0.052', () => {
    expect(APP_VERSION).toBe('0.052');
    expect(CHANGELOG[0]?.version).toBe('0.052');
    for (const item of CHANGELOG[0]!.highlights) {
      expect(item).not.toMatch(/src\/|tests\/|scripts\/|\.ts\b/);
    }

    const formatted = formatChangelogHighlight(
      'Canonical Seam (`src/factions/diplomacy.ts`, `tests/worldLaws.test.ts`): unified `coalition_pvp` rules cleanly.',
    );
    expect(formatted).not.toContain('src/factions/diplomacy.ts');
    expect(formatted).not.toContain('tests/worldLaws.test.ts');
    expect(formatted).toContain('<strong');
    expect(formatted).toContain('class="gvec-inline-key"');

    const { container } = installLightDom();
    const modal = new ChangelogModal(container as unknown as HTMLElement);
    const root = container.children[0]!;
    expect(root.innerHTML).toContain('v0.052');
    expect(root.innerHTML).not.toContain('src/factions/diplomacy.ts');
    modal.dispose();
  });

  it('closes What\'s New cleanly when opening Settings and enforces instant display:none hide on .gvec-backdrop.hidden', () => {
    const { container } = installLightDom();
    const store = new SettingsStore();
    const changelogModal = new ChangelogModal(container as unknown as HTMLElement);
    const settingsModal = new SettingsModal(container as unknown as HTMLElement, store, {
      onOpenChangelog: () => {
        settingsModal.close();
        changelogModal.open();
      },
    });

    // Open What's New first, then transition to Settings (exact Shot 9 -> Shot 10 flow)
    changelogModal.open();
    expect(changelogModal.isOpen).toBe(true);
    expect(settingsModal.isOpen).toBe(false);

    changelogModal.close();
    settingsModal.open();
    expect(changelogModal.isOpen).toBe(false);
    expect(settingsModal.isOpen).toBe(true);

    const changelogBackdrop = container.children.find(
      (child) => child.dataset['ref'] === 'changelogModal',
    );
    const settingsBackdrop = container.children.find(
      (child) => child.dataset['ref'] === 'settingsModal',
    );
    expect(changelogBackdrop?.classList.contains('hidden')).toBe(true);
    expect(settingsBackdrop?.classList.contains('hidden')).toBe(false);

    // Design tokens must immediately remove hidden modal backdrops from paint & stacking flow
    expect(GLOW_DESIGN_SYSTEM_CSS).toMatch(
      /\.gvec-backdrop\.hidden\s*\{[^}]*display:\s*none;[^}]*visibility:\s*hidden;[^}]*transition:\s*none;/s,
    );

    settingsModal.dispose();
    changelogModal.dispose();
  });

  it('shows SAFE RESPAWN [F11] in Settings SYSTEM tab during active Normal/Sandbox runs and hides it on Title Screen or Rogue mode', () => {
    const { container } = installLightDom();
    const store = new SettingsStore();
    const onTriggerSafeRespawn = vi.fn();
    const modal = new SettingsModal(container as unknown as HTMLElement, store, {
      onTriggerSafeRespawn,
    });
    const root = container.children[0]!;
    const row = root.querySelector('[data-ref="safeRespawnRow"]')!;
    const btn = root.querySelector('[data-ref="safeRespawnBtn"]')!;

    expect(root.innerHTML.replace(/<[^>]+>/g, '')).toContain('SAFE RESPAWN [F11]');
    expect(btn).not.toBeNull();
    // Title screen (not in active run) -> hidden
    expect(row.style['display']).toBe('none');

    // Active Normal run -> visible and clickable
    modal.setGameMode('normal');
    modal.setInActiveRun(true);
    expect(row.style['display']).toBe('');
    btn.click();
    expect(onTriggerSafeRespawn).toHaveBeenCalledTimes(1);

    // Active Sandbox run -> visible
    modal.setGameMode('sandbox');
    expect(row.style['display']).toBe('');

    // Active Rogue Ironman run -> hidden
    modal.setGameMode('rogue');
    expect(row.style['display']).toBe('none');

    // Return to Title -> hidden
    modal.setGameMode('normal');
    modal.setInActiveRun(false);
    expect(row.style['display']).toBe('none');

    modal.dispose();
  });
});
