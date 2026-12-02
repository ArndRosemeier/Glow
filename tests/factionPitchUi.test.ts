import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACTION_IDENTITIES, type FactionId } from '../src/factions/index.ts';
import { FACTION_PITCH_CARDS, getAllFactionVehicles } from '../src/factions/factionVehicles.ts';
import { FIELD_GUIDE_CHAPTERS, FieldGuideModal } from '../src/ui/fieldGuideModal.ts';
import { GlowHud } from '../src/ui/hud.ts';
import { SettingsModal } from '../src/ui/settingsModal.ts';
import { SettingsStore } from '../src/ui/settingsStore.ts';

class TinyElement {
  readonly tagName: string;
  id = '';
  className = '';
  textContent = '';
  title = '';
  disabled = false;
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: TinyElement[] = [];
  private _innerHTML = '';
  private readonly classes = new Set<string>();
  private readonly styleProps = new Map<string, string>();
  readonly style: Record<string, unknown>;
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();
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
    // Parse data-ref and data-seg/data-val/data-allegiance/data-difficulty elements needed by UI controllers
    const tagRe = /<(div|span|button|input|p)\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(html)) !== null) {
      const el = new TinyElement(match[1]);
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

  append(...nodes: TinyElement[]): void {
    this.children.push(...nodes);
  }

  appendChild(node: TinyElement): TinyElement {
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

  removeEventListener(): void {}

  remove(): void {}

  querySelector(selector: string): TinyElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): TinyElement[] {
    const refMatch = /^\[data-ref="([^"]+)"\]$/.exec(selector);
    if (refMatch) {
      return this.children.filter((c) => c.dataset['ref'] === refMatch[1]);
    }
    const attrMatch = /^\[data-([\w-]+)\]$/.exec(selector);
    if (attrMatch) {
      const camel = attrMatch[1]!.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      return this.children.filter((c) => camel in c.dataset);
    }
    return [];
  }
}

function installTinyDom() {
  const head = new TinyElement('HEAD');
  const body = new TinyElement('BODY');
  const container = new TinyElement('DIV');
  const byId = new Map<string, TinyElement>();
  const doc = {
    head,
    body,
    createElement: (tag: string) => new TinyElement(tag),
    getElementById: (id: string) => byId.get(id) ?? null,
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLElement', TinyElement);
  vi.stubGlobal('window', {
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  return { container };
}

const ALL_FACTIONS: readonly FactionId[] = ['weavers', 'architects', 'reclaimers', 'archivists'];

describe('v0.033 Part 2B — Faction Pitch & Unique Vehicle Roster UI surfaces', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces visible Faction Pitch, 4 unique vehicles, and coalition preview on the Start Screen for all 4 factions', () => {
    const { container } = installTinyDom();
    const hud = new GlowHud(container as unknown as HTMLElement);
    const root = container.children[0]!;

    // Initial Weavers markup contains visible pitch card, summary, fleet, and diplomacy
    expect(root.innerHTML).toContain('data-ref="titleFactionPitch"');
    expect(root.innerHTML).toContain('data-ref="titleFactionSummary"');
    expect(root.innerHTML).toContain('data-ref="titleFactionFleet"');
    expect(root.innerHTML).toContain('Silkblade Runner');
    expect(root.innerHTML).toContain('HARMONIC PACT');

    const pitchEl = root.querySelector('[data-ref="titleFactionPitch"]')!;
    const diplomacyEl = root.querySelector('[data-ref="titleDiplomacyPreview"]')!;

    for (const fid of ALL_FACTIONS) {
      hud.setTitleRunSetup('standard', fid);
      const card = FACTION_PITCH_CARDS[fid];
      const ident = FACTION_IDENTITIES[fid];
      expect(pitchEl.innerHTML).toContain(card.doctrineTitle);
      expect(pitchEl.innerHTML).toContain(card.pitchSummary);
      expect(pitchEl.innerHTML).toContain(card.combatStyleBlurb);
      for (const v of card.vehicles) {
        expect(pitchEl.innerHTML).toContain(v.displayName);
      }
      expect(diplomacyEl.textContent).toContain(ident.coalitionName);
      expect((pitchEl.style['getPropertyValue'] as (k: string) => string)('--fac-accent')).toBe(
        ident.primaryHex,
      );
    }

    hud.dispose();
  });

  it('updates SettingsModal allegianceDesc with doctrine, pitch summary, coalition status, and all 4 unique vehicles', () => {
    const { container } = installTinyDom();
    const store = new SettingsStore();
    const modal = new SettingsModal(container as unknown as HTMLElement, store);
    const backdrop = container.children[0]!;
    const descEl = backdrop.querySelector('[data-ref="allegianceDesc"]')!;

    for (const fid of ALL_FACTIONS) {
      store.update({ allegianceFaction: fid });
      const card = FACTION_PITCH_CARDS[fid];
      expect(descEl.innerHTML).toContain(card.doctrineTitle);
      expect(descEl.innerHTML).toContain(card.pitchSummary);
      expect(descEl.innerHTML).toContain(card.coalitionName);
      expect(descEl.innerHTML).toContain('FRIENDLY FIRE BLOCKED');
      for (const v of card.vehicles) {
        expect(descEl.innerHTML).toContain(v.displayName.toUpperCase());
      }
    }

    modal.setGameMode('normal');
    modal.setInActiveRun(true);
    expect(descEl.innerHTML).toContain('LOCKED FOR RUN');

    modal.dispose();
  });

  it('enriches FieldGuideModal Chapter 03 with all 16 unique faction vehicles and Chapter 05 with all 4 faction pitch cards while preserving 6 chapters', () => {
    const { container } = installTinyDom();
    const modal = new FieldGuideModal(container as unknown as HTMLElement);
    const backdrop = container.children[0]!;
    const html = backdrop.innerHTML;

    expect(FIELD_GUIDE_CHAPTERS).toHaveLength(6);
    expect(html).toContain('data-ref="codexFactionFleetMatrix"');
    expect(html).toContain('data-ref="codexFactionPitchCards"');

    // All 16 unique vehicles appear in Chapter 03 fleet matrix
    const allVehicles = getAllFactionVehicles();
    expect(allVehicles).toHaveLength(16);
    for (const v of allVehicles) {
      expect(html).toContain(v.displayName);
      expect(html).toContain(v.roleTag);
      expect(html).toContain(v.weaponLabel);
    }

    // All 4 Faction Pitch Cards appear in Chapter 05 with doctrine, summary, architecture, strengths & weaknesses
    for (const fid of ALL_FACTIONS) {
      const card = FACTION_PITCH_CARDS[fid];
      expect(html).toContain(card.doctrineTitle);
      expect(html).toContain(card.pitchSummary);
      expect(html).toContain(card.architectureBlurb);
      expect(html).toContain(card.strengths[0]!);
      expect(html).toContain(card.weaknesses[0]!);
    }

    modal.dispose();
  });
});
