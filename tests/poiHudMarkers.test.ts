import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLOW_DESIGN_SYSTEM_STYLE_ID } from '../src/ui/designTokens.ts';
import {
  DEFAULT_POI_HUD_SETTINGS,
  POI_HUD_BADGE_HALF_H_PX,
  POI_HUD_BADGE_HALF_W_PX,
  POI_HUD_BOTTOM_CLEARANCE_PX,
  POI_HUD_CATEGORY_MAP,
  POI_HUD_CATEGORY_META,
  POI_HUD_CROSSHAIR_DIM_RADIUS_PX,
  POI_HUD_CROSSHAIR_MIN_FACTOR,
  POI_HUD_DEFAULT_MAX_VISIBLE,
  POI_HUD_MARGIN_X_PX,
  POI_HUD_MARGIN_Y_PX,
  POI_HUD_MARKER_GAP_PX,
  POI_HUD_MARKERS_STYLE_ID,
  POI_HUD_MIN_DISTANCE_M,
  POI_HUD_MIN_EDGE_OPACITY,
  POI_HUD_POOL_SIZE,
  PoiHudMarkerOverlay,
  formatPoiHudMarkerText,
  isPoiHudCategory,
  projectPoiHudMarkers,
  resolveMarkerRectCollisions,
  sanitizePoiHudSettings,
  type PoiHudCandidate,
  type PoiHudCategory,
  type PoiHudSettings,
  type ProjectedPoiHudMarker,
  type ScreenMarkerRect,
} from '../src/ui/poiHudMarkers.ts';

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

class MockStyle {
  display = '';
  pointerEvents = '';
  transform = '';
  opacity = '';
  color = '';
  private readonly customProps = new Map<string, string>();
  writeCounts: Record<string, number> = {};

  setProperty(name: string, value: string): void {
    this.customProps.set(name, value);
    this.writeCounts[name] = (this.writeCounts[name] ?? 0) + 1;
  }

  getPropertyValue(name: string): string {
    return this.customProps.get(name) ?? '';
  }
}

class MockElement {
  id = '';
  tagName: string;
  private _textContent: string | null = '';
  textWriteCount = 0;
  dataset: Record<string, string> = {};
  style = new MockStyle();
  classList = new MockClassList();
  attributes = new Map<string, string>();
  parentElement: MockElement | null = null;
  children: MockElement[] = [];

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

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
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
}

interface MockDomEnv {
  document: {
    head: MockElement;
    body: MockElement;
    createElement: (tag: string) => MockElement;
    getElementById: (id: string) => MockElement | null;
  };
  stylesById: Map<string, MockElement>;
}

function createMockDom(): MockDomEnv {
  const head = new MockElement('head');
  const body = new MockElement('body');
  const stylesById = new Map<string, MockElement>();

  const originalHeadAppend = head.appendChild.bind(head);
  head.appendChild = (child: MockElement): MockElement => {
    originalHeadAppend(child);
    if (child.id) {
      stylesById.set(child.id, child);
    }
    return child;
  };

  const doc = {
    head,
    body,
    createElement: (tag: string): MockElement => new MockElement(tag),
    getElementById: (id: string): MockElement | null => stylesById.get(id) ?? null,
  };

  return { document: doc, stylesById };
}

function createTestCamera(viewportW = 1280, viewportH = 720): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, viewportW / viewportH, 0.5, 2000);
  camera.position.set(0, 10, 0);
  camera.lookAt(0, 10, -100);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');

function installMockDocument(doc: MockDomEnv['document']): void {
  Object.defineProperty(globalThis, 'document', {
    value: doc,
    configurable: true,
    writable: true,
  });
}

function restoreDocument(): void {
  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, 'document', originalDocumentDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>)['document'];
  }
}

afterEach(() => {
  restoreDocument();
  vi.restoreAllMocks();
});

describe('POI HUD defaults, metadata, and sanitizer', () => {
  it('defines sensible 5-ON / 3-OFF defaults matching category metadata', () => {
    const enabledCategories = (Object.keys(DEFAULT_POI_HUD_SETTINGS) as PoiHudCategory[]).filter(
      (k) => DEFAULT_POI_HUD_SETTINGS[k],
    );
    const disabledCategories = (Object.keys(DEFAULT_POI_HUD_SETTINGS) as PoiHudCategory[]).filter(
      (k) => !DEFAULT_POI_HUD_SETTINGS[k],
    );

    expect(enabledCategories).toEqual([
      'relic_shrine',
      'blueprint_vault',
      'regional_centerpiece',
      'mountain_tunnel',
      'grand_plan',
    ]);
    expect(disabledCategories).toEqual(['relay_gate', 'megastructure', 'elastic_bumper']);
    expect(POI_HUD_CATEGORY_META).toHaveLength(8);

    for (const meta of POI_HUD_CATEGORY_META) {
      expect(meta.defaultEnabled).toBe(DEFAULT_POI_HUD_SETTINGS[meta.id]);
      expect(POI_HUD_CATEGORY_MAP[meta.id]).toBe(meta);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.shortLabel.length).toBeGreaterThan(0);
      expect(meta.glyph.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
      expect(meta.rangeM).toBeGreaterThan(POI_HUD_MIN_DISTANCE_M);
    }

    expect(POI_HUD_CATEGORY_MAP.relic_shrine).toMatchObject({
      rangeM: 260,
      glyph: '◈',
      accentCss: '#2cf6ff',
      label: 'Relic Shrines',
    });
    expect(POI_HUD_CATEGORY_MAP.blueprint_vault).toMatchObject({
      rangeM: 240,
      glyph: '▣',
      accentCss: '#ff861a',
      label: 'Blueprint Vaults',
    });
    expect(POI_HUD_CATEGORY_MAP.regional_centerpiece).toMatchObject({
      rangeM: 520,
      glyph: '◎',
      accentCss: '#ffbe2e',
      label: 'Regional Centerpieces',
    });
    expect(POI_HUD_CATEGORY_MAP.mountain_tunnel).toMatchObject({
      rangeM: 260,
      glyph: '][',
      accentCss: '#8cf6ff',
      label: 'Mountain Bore Tunnels',
    });
    expect(POI_HUD_CATEGORY_MAP.grand_plan).toMatchObject({
      rangeM: 240,
      glyph: '✦',
      accentCss: '#ff3ea5',
      label: 'Grand Plan Sites',
    });
    expect(POI_HUD_CATEGORY_MAP.relay_gate).toMatchObject({
      rangeM: 220,
      glyph: '⬡',
      accentCss: '#ff5b6e',
      label: 'Faction Relay Gates',
    });
    expect(POI_HUD_CATEGORY_MAP.megastructure).toMatchObject({
      rangeM: 220,
      glyph: '⬢',
      accentCss: '#78d8ff',
      label: 'Enterable Megastructures',
    });
    expect(POI_HUD_CATEGORY_MAP.elastic_bumper).toMatchObject({
      rangeM: 150,
      glyph: '»',
      accentCss: '#24ff9e',
      label: 'Elastic Repulse Bumpers',
    });
  });

  it('validates category IDs via isPoiHudCategory', () => {
    expect(isPoiHudCategory('relic_shrine')).toBe(true);
    expect(isPoiHudCategory('elastic_bumper')).toBe(true);
    expect(isPoiHudCategory('unknown_poi')).toBe(false);
    expect(isPoiHudCategory(null)).toBe(false);
    expect(isPoiHudCategory(42)).toBe(false);
  });

  it('sanitizes valid overrides and falls back cleanly on corrupt or missing input', () => {
    expect(sanitizePoiHudSettings(undefined)).toEqual(DEFAULT_POI_HUD_SETTINGS);
    expect(sanitizePoiHudSettings(null)).toEqual(DEFAULT_POI_HUD_SETTINGS);
    expect(sanitizePoiHudSettings('corrupt')).toEqual(DEFAULT_POI_HUD_SETTINGS);
    expect(sanitizePoiHudSettings(['relic_shrine'])).toEqual(DEFAULT_POI_HUD_SETTINGS);

    const sanitized = sanitizePoiHudSettings({
      relic_shrine: false,
      relay_gate: true,
      blueprint_vault: 'yes',
      mountain_tunnel: 0,
      grand_plan: null,
      elastic_bumper: true,
      extra_unknown_key: true,
    });

    expect(sanitized).toEqual({
      relic_shrine: false,
      blueprint_vault: true,
      regional_centerpiece: true,
      mountain_tunnel: true,
      grand_plan: true,
      relay_gate: true,
      megastructure: false,
      elastic_bumper: true,
    });
    expect('extra_unknown_key' in sanitized).toBe(false);

    // Mutating returned settings does not corrupt DEFAULT_POI_HUD_SETTINGS.
    sanitized.regional_centerpiece = false;
    expect(DEFAULT_POI_HUD_SETTINGS.regional_centerpiece).toBe(true);
  });
});

describe('projectPoiHudMarkers', () => {
  const viewportW = 1280;
  const viewportH = 720;
  const playerPos = { x: 0, y: 10, z: 0 };

  it('respects per-category toggles', () => {
    const camera = createTestCamera(viewportW, viewportH);
    const candidates: PoiHudCandidate[] = [
      { id: 'shrine-1', category: 'relic_shrine', label: 'Relic', x: -12, y: 10, z: -80 },
      { id: 'gate-1', category: 'relay_gate', label: 'Relay', x: 12, y: 10, z: -80 },
      { id: 'bumper-1', category: 'elastic_bumper', label: 'Bumper', x: 24, y: 10, z: -80 },
    ];

    const withDefaults = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
    );
    expect(withDefaults.map((m) => m.id)).toEqual(['shrine-1']);

    const toggled: PoiHudSettings = {
      ...DEFAULT_POI_HUD_SETTINGS,
      relic_shrine: false,
      relay_gate: true,
      elastic_bumper: true,
    };
    const withToggled = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      toggled,
      viewportW,
      viewportH,
    );
    expect(withToggled.map((m) => m.id)).toEqual(['gate-1', 'bumper-1']);
  });

  it('enforces minimum (< 10m) and category-specific maximum distance cutoffs', () => {
    const camera = createTestCamera(viewportW, viewportH);
    const settings: PoiHudSettings = {
      ...DEFAULT_POI_HUD_SETTINGS,
      elastic_bumper: true,
    };
    const candidates: PoiHudCandidate[] = [
      { id: 'too-close', category: 'relic_shrine', label: 'Too Close', x: 0, y: 10, z: -9.5 },
      { id: 'at-min', category: 'relic_shrine', label: 'At Min', x: 0, y: 10, z: -10 },
      { id: 'shrine-max', category: 'relic_shrine', label: 'Shrine Max', x: -20, y: 10, z: -259 },
      { id: 'shrine-far', category: 'relic_shrine', label: 'Shrine Far', x: 0, y: 10, z: -261 },
      { id: 'centerpiece-ok', category: 'regional_centerpiece', label: 'Spire', x: 30, y: 10, z: -500 },
      { id: 'centerpiece-far', category: 'regional_centerpiece', label: 'Spire Far', x: 0, y: 10, z: -525 },
      { id: 'bumper-ok', category: 'elastic_bumper', label: 'Bumper OK', x: 15, y: 10, z: -145 },
      { id: 'bumper-far', category: 'elastic_bumper', label: 'Bumper Far', x: 15, y: 10, z: -155 },
    ];

    const projected = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      settings,
      viewportW,
      viewportH,
      12,
    );
    const ids = projected.map((m) => m.id);
    expect(ids).not.toContain('too-close');
    expect(ids).toContain('at-min');
    expect(ids).toContain('shrine-max');
    expect(ids).not.toContain('shrine-far');
    expect(ids).toContain('centerpiece-ok');
    expect(ids).not.toContain('centerpiece-far');
    expect(ids).toContain('bumper-ok');
    expect(ids).not.toContain('bumper-far');
  });

  it('rejects markers behind the camera and outside viewport/bottom HUD clearance', () => {
    const camera = createTestCamera(viewportW, viewportH);
    // At z = -100, vertical half-span = 100 * tan(30deg) ~= 57.735m;
    // horizontal half-span = 57.735 * (1280/720) ~= 102.64m.
    // Bottom 110px out of 720px corresponds to ndc.y < -(1 - 220/720) = -0.6944 => dy < -40.09m.
    const candidates: PoiHudCandidate[] = [
      { id: 'behind', category: 'relic_shrine', label: 'Behind', x: 0, y: 10, z: 60 },
      { id: 'left-edge', category: 'relic_shrine', label: 'Left Edge', x: -98, y: 10, z: -100 },
      { id: 'top-edge', category: 'relic_shrine', label: 'Top Edge', x: 0, y: 10 + 52, z: -100 },
      { id: 'bottom-hud-overlap', category: 'relic_shrine', label: 'Bottom HUD', x: 0, y: 10 - 44, z: -100 },
      { id: 'bottom-safe', category: 'relic_shrine', label: 'Bottom Safe', x: 0, y: 10 - 28, z: -100 },
    ];

    const projected = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
    );

    expect(projected.map((m) => m.id)).toEqual(['bottom-safe']);
    const safe = projected[0]!;
    expect(safe.screenX).toBeGreaterThanOrEqual(POI_HUD_MARGIN_X_PX);
    expect(safe.screenX).toBeLessThanOrEqual(viewportW - POI_HUD_MARGIN_X_PX);
    expect(safe.screenY).toBeGreaterThanOrEqual(POI_HUD_MARGIN_Y_PX);
    expect(safe.screenY).toBeLessThanOrEqual(viewportH - POI_HUD_BOTTOM_CLEARANCE_PX);
  });

  it('computes smooth distance fade (1.0 inside 65% -> 0.25 at 100%) and dims inside 118px crosshair cone down to 0.14', () => {
    const camera = createTestCamera(viewportW, viewportH);
    // Relic shrine range is 260m; 65% is 169m.
    // Offset x = 30..60 keeps off-center markers outside the 118px crosshair clearance cone.
    const candidates: PoiHudCandidate[] = [
      { id: 'close-offcenter', category: 'relic_shrine', label: 'Close', x: 30, y: 10, z: -100 },
      { id: 'mid-fade', category: 'relic_shrine', label: 'Mid', x: 45, y: 10, z: -210 },
      { id: 'edge-fade', category: 'relic_shrine', label: 'Edge', x: 60, y: 10, z: -252.9 },
      { id: 'crosshair-center', category: 'relic_shrine', label: 'Center', x: 0, y: 10, z: -100 },
    ];

    const projected = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
    );

    const byId = new Map(projected.map((m) => [m.id, m]));
    const close = byId.get('close-offcenter')!;
    const mid = byId.get('mid-fade')!;
    const edge = byId.get('edge-fade')!;
    const center = byId.get('crosshair-center')!;

    expect(close.opacity).toBe(1.0);
    expect(mid.opacity).toBeLessThan(1.0);
    expect(mid.opacity).toBeGreaterThan(POI_HUD_MIN_EDGE_OPACITY);
    expect(edge.opacity).toBeLessThan(mid.opacity);
    expect(edge.opacity).toBeCloseTo(POI_HUD_MIN_EDGE_OPACITY, 2);

    // Dead-center marker at 100m (inside 65% range) is faded to 0.14 inside the 118px aim cone.
    expect(POI_HUD_CROSSHAIR_DIM_RADIUS_PX).toBe(118);
    expect(POI_HUD_CROSSHAIR_MIN_FACTOR).toBeCloseTo(0.14, 4);
    expect(center.screenX).toBeCloseTo(viewportW / 2, 1);
    expect(center.screenY).toBeCloseTo(viewportH / 2, 1);
    expect(center.opacity).toBeCloseTo(0.14, 2);
  });

  it('repulses stacked 2D markers & avoidRects with ZERO overlapping badges and drops overcrowded low-priority items', () => {
    const camera = createTestCamera(viewportW, viewportH);
    // 6 markers all aiming into the exact same center aim lane at slightly different depths
    const stacked: PoiHudCandidate[] = [
      { id: 'poi-1', category: 'relic_shrine', label: 'Shrine Alpha', x: 0, y: 10, z: -60 },
      { id: 'poi-2', category: 'blueprint_vault', label: 'Vault Beta', x: 0.4, y: 10, z: -72 },
      { id: 'poi-3', category: 'grand_plan', label: 'Plan Gamma', x: -0.3, y: 10, z: -85 },
      { id: 'poi-4', category: 'mountain_tunnel', label: 'Tunnel West', x: 0.2, y: 10, z: -96 },
      { id: 'poi-5', category: 'regional_centerpiece', label: 'Spire Prime', x: -0.1, y: 10, z: -120 },
      { id: 'poi-6', category: 'regional_centerpiece', label: 'Spire Echo', x: 0.3, y: 10, z: -140 },
    ];
    const avoidRects: ScreenMarkerRect[] = [
      { x: viewportW * 0.5, y: viewportH * 0.5 - POI_HUD_BADGE_HALF_H_PX, halfW: 90, halfH: 18 },
    ];

    const run1 = projectPoiHudMarkers(
      camera,
      playerPos,
      stacked,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
      6,
      avoidRects,
    );
    const run2 = projectPoiHudMarkers(
      camera,
      playerPos,
      stacked,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
      6,
      avoidRects,
    );

    // Deterministic output & all 6 markers fit cleanly in 1280x720 without overlapping each other or avoidRects
    expect(run1).toEqual(run2);
    expect(run1.length).toBeGreaterThanOrEqual(4);

    for (let i = 0; i < run1.length; i += 1) {
      const m = run1[i]!;
      expect(m.screenX).toBeGreaterThanOrEqual(POI_HUD_MARGIN_X_PX);
      expect(m.screenX).toBeLessThanOrEqual(viewportW - POI_HUD_MARGIN_X_PX);
      expect(m.screenY - 2 * POI_HUD_BADGE_HALF_H_PX).toBeGreaterThanOrEqual(POI_HUD_MARGIN_Y_PX - 0.01);
      expect(m.screenY).toBeLessThanOrEqual(viewportH - POI_HUD_BOTTOM_CLEARANCE_PX + 0.01);

      const mCy = m.screenY - POI_HUD_BADGE_HALF_H_PX;
      for (const avoid of avoidRects) {
        const overlapX = Math.abs(m.screenX - avoid.x) < POI_HUD_BADGE_HALF_W_PX + avoid.halfW + POI_HUD_MARKER_GAP_PX - 0.1;
        const overlapY = Math.abs(mCy - avoid.y) < POI_HUD_BADGE_HALF_H_PX + avoid.halfH + POI_HUD_MARKER_GAP_PX - 0.1;
        expect(overlapX && overlapY).toBe(false);
      }
      for (let j = i + 1; j < run1.length; j += 1) {
        const n = run1[j]!;
        const nCy = n.screenY - POI_HUD_BADGE_HALF_H_PX;
        const overlapX = Math.abs(m.screenX - n.screenX) < 2 * POI_HUD_BADGE_HALF_W_PX + POI_HUD_MARKER_GAP_PX - 0.1;
        const overlapY = Math.abs(mCy - nCy) < 2 * POI_HUD_BADGE_HALF_H_PX + POI_HUD_MARKER_GAP_PX - 0.1;
        expect(overlapX && overlapY).toBe(false);
      }
    }

    // Tight overcrowded bounds drop lowest-priority items via resolveMarkerRectCollisions so ZERO overlap remains
    const tightResolved = resolveMarkerRectCollisions(
      [
        { id: 'p0', x: 120, y: 120, halfW: 86, halfH: 15 },
        { id: 'p1', x: 120, y: 120, halfW: 86, halfH: 15 },
        { id: 'p2', x: 120, y: 120, halfW: 86, halfH: 15 },
        { id: 'p3', x: 120, y: 120, halfW: 86, halfH: 15 },
      ],
      {
        bounds: { minX: 100, maxX: 140, minY: 100, maxY: 160 },
        gapPx: 6,
      },
    );
    expect(tightResolved.length).toBeLessThan(4);
    expect(tightResolved[0]!.id).toBe('p0');
    for (let i = 0; i < tightResolved.length; i += 1) {
      for (let j = i + 1; j < tightResolved.length; j += 1) {
        const a = tightResolved[i]!;
        const b = tightResolved[j]!;
        const overlapX = Math.abs(a.x - b.x) < a.halfW + b.halfW + 6 - 0.1;
        const overlapY = Math.abs(a.y - b.y) < a.halfH + b.halfH + 6 - 0.1;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it('prioritizes relic shrines and blueprint vaults and enforces the maxVisible (6) clutter cap', () => {
    const camera = createTestCamera(viewportW, viewportH);
    const candidates: PoiHudCandidate[] = [
      { id: 'tunnel-very-close', category: 'mountain_tunnel', label: 'Tunnel Near', x: -10, y: 10, z: -30 },
      { id: 'tunnel-mid', category: 'mountain_tunnel', label: 'Tunnel Mid', x: -20, y: 10, z: -85 },
      { id: 'shrine-boosted', category: 'relic_shrine', label: 'Relic', x: 20, y: 10, z: -100 },
      { id: 'vault-boosted', category: 'blueprint_vault', label: 'Vault', x: 15, y: 10, z: -102 },
      { id: 'plan-1', category: 'grand_plan', label: 'Plan 1', x: -30, y: 10, z: -110 },
      { id: 'plan-2', category: 'grand_plan', label: 'Plan 2', x: 30, y: 10, z: -120 },
      { id: 'centerpiece-1', category: 'regional_centerpiece', label: 'Spire 1', x: -35, y: 10, z: -140 },
      { id: 'centerpiece-2', category: 'regional_centerpiece', label: 'Spire 2', x: 35, y: 10, z: -150 },
      { id: 'centerpiece-3', category: 'regional_centerpiece', label: 'Spire 3', x: -40, y: 10, z: -160 },
      { id: 'centerpiece-4', category: 'regional_centerpiece', label: 'Spire 4', x: 40, y: 10, z: -170 },
    ];

    const projected = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
    );

    expect(projected).toHaveLength(POI_HUD_DEFAULT_MAX_VISIBLE);
    expect(projected).toHaveLength(6);

    // Closest tunnel (30m - 10 = 20) still beats distant shrine, while shrine (102m - 45 = 57)
    // and vault (103m - 40 = 63) both outrank the closer 87m tunnel (87m - 10 = 77).
    expect(projected[0]!.id).toBe('tunnel-very-close');
    expect(projected[1]!.id).toBe('shrine-boosted');
    expect(projected[2]!.id).toBe('vault-boosted');
    expect(projected[3]!.id).toBe('tunnel-mid');

    // Custom maxVisible cap is respected.
    const capped3 = projectPoiHudMarkers(
      camera,
      playerPos,
      candidates,
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
      3,
    );
    expect(capped3).toHaveLength(3);
  });

  it('formats marker labels and falls back to category defaults when label or accent is blank', () => {
    const camera = createTestCamera(viewportW, viewportH);
    const projected = projectPoiHudMarkers(
      camera,
      playerPos,
      [
        {
          id: 'blank-label',
          category: 'relic_shrine',
          label: '   ',
          x: 20,
          y: 10,
          z: -116.5,
        },
        {
          id: 'custom-accent',
          category: 'blueprint_vault',
          label: 'Delta Chassis',
          x: -20,
          y: 10,
          z: -116.5,
          accentCss: '#00ffaa',
        },
      ],
      { ...DEFAULT_POI_HUD_SETTINGS },
      viewportW,
      viewportH,
    );

    const blank = projected.find((m) => m.id === 'blank-label')!;
    const custom = projected.find((m) => m.id === 'custom-accent')!;
    expect(blank.label).toBe('RELIC');
    expect(blank.accentCss).toBe('#2cf6ff');
    expect(formatPoiHudMarkerText(blank.label, blank.distanceM)).toBe('RELIC · 118M');
    expect(custom.accentCss).toBe('#00ffaa');
    expect(formatPoiHudMarkerText(custom.label, 84.2)).toBe('DELTA CHASSIS · 84M');
  });
});

describe('PoiHudMarkerOverlay', () => {
  const sampleMarkers: ProjectedPoiHudMarker[] = [
    {
      id: 'shrine-a',
      category: 'relic_shrine',
      glyph: '◈',
      label: 'RELIC',
      distanceM: 118.2,
      screenX: 420.4,
      screenY: 260.6,
      opacity: 0.92,
      accentCss: '#2cf6ff',
    },
    {
      id: 'vault-b',
      category: 'blueprint_vault',
      glyph: '▣',
      label: 'VAULT',
      distanceM: 194.7,
      screenX: 840.1,
      screenY: 310.2,
      opacity: 0.64,
      accentCss: '#ff861a',
    },
  ];

  it('operates as a completely safe no-op in headless Node (no document)', () => {
    expect(typeof document).toBe('undefined');
    const overlay = new PoiHudMarkerOverlay();
    expect(overlay.getPoolSize()).toBe(0);
    expect(overlay.getActiveCount()).toBe(0);
    expect(overlay.getRootElement()).toBeNull();

    expect(() => overlay.update(sampleMarkers)).not.toThrow();
    expect(() => overlay.setVisible(false)).not.toThrow();
    expect(() => overlay.setVisible(true)).not.toThrow();
    expect(() => overlay.dispose()).not.toThrow();
    expect(overlay.getActiveCount()).toBe(0);
  });

  it('pre-allocates 8 pooled vector marker elements and performs zero per-frame DOM creation/removal', () => {
    const dom = createMockDom();
    installMockDocument(dom.document);

    const overlay = new PoiHudMarkerOverlay();
    expect(overlay.getPoolSize()).toBe(POI_HUD_POOL_SIZE);
    expect(overlay.getPoolSize()).toBe(8);

    // Both design system and marker overlay styles are injected once.
    expect(dom.stylesById.has(GLOW_DESIGN_SYSTEM_STYLE_ID)).toBe(true);
    expect(dom.stylesById.has(POI_HUD_MARKERS_STYLE_ID)).toBe(true);
    const markerCss = dom.stylesById.get(POI_HUD_MARKERS_STYLE_ID)!.textContent ?? '';
    expect(markerCss).toContain('z-index: 16');
    expect(markerCss).toContain('pointer-events: none');
    expect(markerCss).toContain('--gvec-chamfer-sm');

    const root = overlay.getRootElement() as unknown as MockElement;
    expect(root).not.toBeNull();
    expect(root.children).toHaveLength(8);
    expect(root.classList.contains('gvec-poi-hud-layer')).toBe(true);
    expect(root.style.pointerEvents).toBe('none');

    // Spy on DOM creation/removal after construction — update() must never touch DOM topology.
    const createSpy = vi.spyOn(dom.document, 'createElement');
    const appendSpy = vi.spyOn(root, 'appendChild');
    const removeSpy = vi.spyOn(root, 'removeChild');

    overlay.update(sampleMarkers);
    expect(overlay.getActiveCount()).toBe(2);

    const slot0 = root.children[0]!;
    const slot1 = root.children[1]!;
    const slot2 = root.children[2]!;

    expect(slot0.style.display).toBe('inline-flex');
    expect(slot0.style.transform).toBe('translate3d(420px, 261px, 0) translate(-50%, -100%)');
    expect(slot0.style.opacity).toBe('0.92');
    expect(slot0.style.getPropertyValue('--poi-accent')).toBe('#2cf6ff');
    expect(slot0.children[0]!.textContent).toBe('◈');
    expect(slot0.children[1]!.textContent).toBe('RELIC · 118M');

    expect(slot1.style.display).toBe('inline-flex');
    expect(slot1.children[0]!.textContent).toBe('▣');
    expect(slot1.children[1]!.textContent).toBe('VAULT · 195M');
    expect(slot2.style.display).toBe('none');

    // Identical frame should NOT rewrite unchanged DOM text/properties.
    const slot0TextWritesAfterFirst = slot0.children[1]!.textWriteCount;
    const slot0AccentWritesAfterFirst = slot0.style.writeCounts['--poi-accent'];
    overlay.update(sampleMarkers);
    expect(slot0.children[1]!.textWriteCount).toBe(slot0TextWritesAfterFirst);
    expect(slot0.style.writeCounts['--poi-accent']).toBe(slot0AccentWritesAfterFirst);

    // Passing more markers than pool size (10 > 8) clamps cleanly to pool size without creating nodes.
    const tenMarkers: ProjectedPoiHudMarker[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `m-${idx}`,
      category: 'relic_shrine',
      glyph: '◈',
      label: `POI ${idx}`,
      distanceM: 50 + idx * 10,
      screenX: 200 + idx * 40,
      screenY: 220,
      opacity: 0.9,
      accentCss: '#2cf6ff',
    }));
    overlay.update(tenMarkers);
    expect(overlay.getActiveCount()).toBe(8);

    // Reducing to 0 hides all pooled slots without removing them.
    overlay.update([]);
    expect(overlay.getActiveCount()).toBe(0);
    expect(root.children).toHaveLength(8);
    expect(root.children.every((slot) => slot.style.display === 'none')).toBe(true);

    expect(createSpy).not.toHaveBeenCalled();
    expect(appendSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();

    // Visibility toggling hides root & active slots cleanly.
    overlay.update(sampleMarkers);
    expect(overlay.getActiveCount()).toBe(2);
    overlay.setVisible(false);
    expect(overlay.isVisible()).toBe(false);
    expect(overlay.getActiveCount()).toBe(0);
    expect(root.classList.contains('hidden')).toBe(true);
    overlay.update(sampleMarkers);
    expect(overlay.getActiveCount()).toBe(0);

    overlay.setVisible(true);
    expect(overlay.isVisible()).toBe(true);
    expect(root.classList.contains('hidden')).toBe(false);
    overlay.update(sampleMarkers);
    expect(overlay.getActiveCount()).toBe(2);

    // Disposal detaches the layer cleanly and is idempotent.
    overlay.dispose();
    expect(dom.document.body.children).toHaveLength(0);
    expect(overlay.getPoolSize()).toBe(0);
    expect(overlay.getRootElement()).toBeNull();
    expect(() => overlay.update(sampleMarkers)).not.toThrow();
    expect(() => overlay.dispose()).not.toThrow();
  });
});
