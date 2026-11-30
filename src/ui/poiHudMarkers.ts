import * as THREE from 'three';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export type PoiHudCategory =
  | 'relic_shrine'
  | 'blueprint_vault'
  | 'regional_centerpiece'
  | 'mountain_tunnel'
  | 'grand_plan'
  | 'relay_gate'
  | 'megastructure'
  | 'elastic_bumper';

export type PoiHudSettings = Record<PoiHudCategory, boolean>;

export interface PoiHudCategoryMeta {
  readonly id: PoiHudCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly glyph: string;
  readonly defaultEnabled: boolean;
  readonly rangeM: number;
  readonly accentCss: string;
  readonly description: string;
}

export const DEFAULT_POI_HUD_SETTINGS: Readonly<PoiHudSettings> = Object.freeze({
  relic_shrine: true,
  blueprint_vault: true,
  regional_centerpiece: true,
  mountain_tunnel: true,
  grand_plan: true,
  relay_gate: false,
  megastructure: false,
  elastic_bumper: false,
});

export const POI_HUD_CATEGORY_META: readonly PoiHudCategoryMeta[] = Object.freeze([
  Object.freeze({
    id: 'relic_shrine',
    label: 'Relic Shrines',
    shortLabel: 'RELIC',
    glyph: '◈',
    defaultEnabled: true,
    rangeM: 260,
    accentCss: '#2cf6ff',
    description: 'Form unlock shrines and ancient resonance caches within 260m.',
  }),
  Object.freeze({
    id: 'blueprint_vault',
    label: 'Blueprint Vaults',
    shortLabel: 'VAULT',
    glyph: '▣',
    defaultEnabled: true,
    rangeM: 240,
    accentCss: '#ff861a',
    description: 'Locked chassis blueprint vaults and upgrade caches within 240m.',
  }),
  Object.freeze({
    id: 'regional_centerpiece',
    label: 'Regional Centerpieces',
    shortLabel: 'CENTERPIECE',
    glyph: '◎',
    defaultEnabled: true,
    rangeM: 520,
    accentCss: '#ffbe2e',
    description: 'Colossal regional biome landmarks visible up to 520m.',
  }),
  Object.freeze({
    id: 'mountain_tunnel',
    label: 'Mountain Bore Tunnels',
    shortLabel: 'TUNNEL',
    glyph: '][',
    defaultEnabled: true,
    rangeM: 260,
    accentCss: '#8cf6ff',
    description: 'Mountain bore tunnel portals and subterranean passages within 260m.',
  }),
  Object.freeze({
    id: 'grand_plan',
    label: 'Grand Plan Sites',
    shortLabel: 'GRAND PLAN',
    glyph: '✦',
    defaultEnabled: true,
    rangeM: 240,
    accentCss: '#ff3ea5',
    description: 'Staged megastructure expansions and cross-faction graft sites within 240m.',
  }),
  Object.freeze({
    id: 'relay_gate',
    label: 'Faction Relay Gates',
    shortLabel: 'RELAY',
    glyph: '⬡',
    defaultEnabled: false,
    rangeM: 220,
    accentCss: '#ff5b6e',
    description: 'Faction fast-travel and territory relay gates within 220m.',
  }),
  Object.freeze({
    id: 'megastructure',
    label: 'Enterable Megastructures',
    shortLabel: 'MEGA',
    glyph: '⬢',
    defaultEnabled: false,
    rangeM: 220,
    accentCss: '#78d8ff',
    description: 'Enterable multi-level megastructure interiors within 220m.',
  }),
  Object.freeze({
    id: 'elastic_bumper',
    label: 'Elastic Repulse Bumpers',
    shortLabel: 'BUMPER',
    glyph: '»',
    defaultEnabled: false,
    rangeM: 150,
    accentCss: '#24ff9e',
    description: 'Kinetic elastic repulse bumpers and launch pads within 150m.',
  }),
]);

export const POI_HUD_CATEGORY_MAP: Readonly<Record<PoiHudCategory, PoiHudCategoryMeta>> =
  Object.freeze(
    POI_HUD_CATEGORY_META.reduce(
      (acc, meta) => {
        acc[meta.id] = meta;
        return acc;
      },
      {} as Record<PoiHudCategory, PoiHudCategoryMeta>,
    ),
  );

const CATEGORY_PRIORITY_BOOST_M: Readonly<Record<PoiHudCategory, number>> = Object.freeze({
  relic_shrine: 45,
  blueprint_vault: 40,
  grand_plan: 15,
  mountain_tunnel: 10,
  regional_centerpiece: 0,
  relay_gate: 0,
  megastructure: 0,
  elastic_bumper: -10,
});

export const POI_HUD_MIN_DISTANCE_M = 10;
export const POI_HUD_MARGIN_X_PX = 64;
export const POI_HUD_MARGIN_Y_PX = 64;
export const POI_HUD_BOTTOM_CLEARANCE_PX = 146;
export const POI_HUD_FADE_START_RATIO = 0.65;
export const POI_HUD_MIN_EDGE_OPACITY = 0.25;
export const POI_HUD_CROSSHAIR_DIM_RADIUS_PX = 48;
export const POI_HUD_CROSSHAIR_MIN_FACTOR = 0.45;
export const POI_HUD_DEFAULT_MAX_VISIBLE = 6;
export const POI_HUD_POOL_SIZE = 8;

export const POI_HUD_MARKERS_STYLE_ID = 'glow-poi-hud-markers-styles';

export interface PoiHudCandidate {
  readonly id: string;
  readonly category: PoiHudCategory;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly accentCss?: string;
  readonly priorityBoost?: number;
}

export interface ProjectedPoiHudMarker {
  readonly id: string;
  readonly category: PoiHudCategory;
  readonly glyph: string;
  readonly label: string;
  readonly distanceM: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly opacity: number;
  readonly accentCss: string;
}

interface RankedProjectedMarker {
  readonly marker: ProjectedPoiHudMarker;
  readonly sortScore: number;
}

export function isPoiHudCategory(value: unknown): value is PoiHudCategory {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(POI_HUD_CATEGORY_MAP, value);
}

/**
 * Merges untrusted/persisted POI HUD visibility settings cleanly over DEFAULT_POI_HUD_SETTINGS.
 */
export function sanitizePoiHudSettings(raw: unknown): PoiHudSettings {
  const result: PoiHudSettings = { ...DEFAULT_POI_HUD_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const meta of POI_HUD_CATEGORY_META) {
    const candidate = source[meta.id];
    if (typeof candidate === 'boolean') {
      result[meta.id] = candidate;
    }
  }
  return result;
}

export function formatPoiHudMarkerText(label: string, distanceM: number): string {
  const cleanLabel = label.trim().toUpperCase();
  const roundedM = Math.max(0, Math.round(distanceM));
  return `${cleanLabel} · ${roundedM}M`;
}

const _projVec = new THREE.Vector3();

/**
 * Pure 3D-to-2D proximity HUD marker projection engine.
 * Filters by enabled category, range [10m, rangeM], camera frustum, and HUD margins,
 * computes smooth distance + crosshair-proximity opacity, prioritizes key POIs, and caps clutter.
 */
export function projectPoiHudMarkers(
  camera: THREE.Camera,
  playerPos: { readonly x: number; readonly y: number; readonly z: number },
  candidates: readonly PoiHudCandidate[],
  settings: PoiHudSettings,
  viewportW: number,
  viewportH: number,
  maxVisible = POI_HUD_DEFAULT_MAX_VISIBLE,
): ProjectedPoiHudMarker[] {
  if (
    viewportW <= 0 ||
    viewportH <= 0 ||
    !Number.isFinite(viewportW) ||
    !Number.isFinite(viewportH) ||
    maxVisible <= 0 ||
    candidates.length === 0
  ) {
    return [];
  }

  const minX = POI_HUD_MARGIN_X_PX;
  const maxX = viewportW - POI_HUD_MARGIN_X_PX;
  const minY = POI_HUD_MARGIN_Y_PX;
  const maxY = viewportH - POI_HUD_BOTTOM_CLEARANCE_PX;
  if (minX > maxX || minY > maxY) {
    return [];
  }

  if (typeof camera.updateMatrixWorld === 'function') {
    camera.updateMatrixWorld();
  }

  const centerX = viewportW * 0.5;
  const centerY = viewportH * 0.5;
  const ranked: RankedProjectedMarker[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c) continue;
    if (!settings[c.category]) continue;

    const meta = POI_HUD_CATEGORY_MAP[c.category];
    if (!meta) continue;

    const dx = c.x - playerPos.x;
    const dy = c.y - playerPos.y;
    const dz = c.z - playerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(dist) || dist < POI_HUD_MIN_DISTANCE_M || dist > meta.rangeM) {
      continue;
    }

    _projVec.set(c.x, c.y, c.z).project(camera);
    if (
      !Number.isFinite(_projVec.x) ||
      !Number.isFinite(_projVec.y) ||
      !Number.isFinite(_projVec.z) ||
      _projVec.z < -1 ||
      _projVec.z > 1
    ) {
      continue;
    }

    const screenX = (_projVec.x * 0.5 + 0.5) * viewportW;
    const screenY = (-_projVec.y * 0.5 + 0.5) * viewportH;
    if (screenX < minX || screenX > maxX || screenY < minY || screenY > maxY) {
      continue;
    }

    const fadeStart = meta.rangeM * POI_HUD_FADE_START_RATIO;
    let opacity = 1.0;
    if (dist > fadeStart) {
      const fadeSpan = Math.max(1e-6, meta.rangeM - fadeStart);
      const t = Math.max(0, Math.min(1, (dist - fadeStart) / fadeSpan));
      opacity = 1.0 - t * (1.0 - POI_HUD_MIN_EDGE_OPACITY);
    }

    const centerDistPx = Math.hypot(screenX - centerX, screenY - centerY);
    if (centerDistPx < POI_HUD_CROSSHAIR_DIM_RADIUS_PX) {
      const centerRatio = centerDistPx / POI_HUD_CROSSHAIR_DIM_RADIUS_PX;
      const centerFactor =
        POI_HUD_CROSSHAIR_MIN_FACTOR + (1.0 - POI_HUD_CROSSHAIR_MIN_FACTOR) * centerRatio;
      opacity *= centerFactor;
    }
    opacity = Math.max(0.1, Math.min(1.0, opacity));

    const label = c.label.trim().length > 0 ? c.label.trim() : meta.shortLabel;
    const accentCss =
      c.accentCss && c.accentCss.trim().length > 0 ? c.accentCss.trim() : meta.accentCss;

    const categoryBoost = CATEGORY_PRIORITY_BOOST_M[c.category] ?? 0;
    const extraBoost =
      typeof c.priorityBoost === 'number' && Number.isFinite(c.priorityBoost)
        ? c.priorityBoost
        : 0;

    ranked.push({
      marker: {
        id: c.id,
        category: c.category,
        glyph: meta.glyph,
        label,
        distanceM: dist,
        screenX,
        screenY,
        opacity,
        accentCss,
      },
      sortScore: dist - categoryBoost - extraBoost,
    });
  }

  ranked.sort((a, b) => {
    if (a.sortScore !== b.sortScore) return a.sortScore - b.sortScore;
    if (a.marker.distanceM !== b.marker.distanceM) {
      return a.marker.distanceM - b.marker.distanceM;
    }
    if (a.marker.id < b.marker.id) return -1;
    if (a.marker.id > b.marker.id) return 1;
    return 0;
  });

  const cap = Math.min(ranked.length, Math.floor(maxVisible));
  const output: ProjectedPoiHudMarker[] = new Array(cap);
  for (let i = 0; i < cap; i += 1) {
    output[i] = ranked[i]!.marker;
  }
  return output;
}

const POI_HUD_MARKERS_CSS = /* css */ `
.gvec-poi-hud-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  user-select: none;
  z-index: 16;
  overflow: hidden;
}

.gvec-poi-hud-layer.hidden {
  display: none;
}

.gvec-poi-marker {
  position: fixed;
  top: 0;
  left: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 6px;
  background: var(--gvec-bg-panel);
  border: 1px solid color-mix(in srgb, var(--poi-accent, var(--gvec-cyan)) 68%, transparent);
  clip-path: var(--gvec-chamfer-sm);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.05),
    0 4px 16px rgba(0, 0, 0, 0.55),
    0 0 12px color-mix(in srgb, var(--poi-accent, var(--gvec-cyan)) 28%, transparent);
  color: var(--gvec-text);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.13em;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  will-change: transform, opacity;
  z-index: 16;
}

.gvec-poi-marker-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 13px;
  height: 13px;
  color: var(--poi-accent, var(--gvec-cyan));
  text-shadow: 0 0 8px var(--poi-accent, var(--gvec-cyan));
  font-size: 11px;
  line-height: 1;
}

.gvec-poi-marker-text {
  color: var(--gvec-text);
}
`;

interface PooledMarkerSlot {
  readonly el: HTMLElement;
  readonly glyphEl: HTMLElement;
  readonly textEl: HTMLElement;
  active: boolean;
  transform: string;
  opacity: string;
  glyph: string;
  text: string;
  accent: string;
  category: string;
  poiId: string;
}

function setCssCustomProp(style: CSSStyleDeclaration, name: string, value: string): void {
  if (typeof style.setProperty === 'function') {
    style.setProperty(name, value);
  } else {
    (style as unknown as Record<string, string>)[name] = value;
  }
}

/**
 * Pooled chamfered vector HUD overlay for 3D proximity POI markers.
 * Pre-allocates a fixed DOM pool (default 8) with zero per-frame DOM creation/removal.
 * Safe no-op in headless Node environments where `document` is undefined.
 */
export class PoiHudMarkerOverlay {
  private root: HTMLElement | null = null;
  private readonly pool: PooledMarkerSlot[] = [];
  private visible = true;
  private activeCount = 0;
  private disposed = false;

  constructor(parent?: HTMLElement | null, poolSize = POI_HUD_POOL_SIZE) {
    if (typeof document === 'undefined') {
      return;
    }

    injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
    injectStyleOnce(POI_HUD_MARKERS_STYLE_ID, POI_HUD_MARKERS_CSS);

    const host = parent ?? document.body;
    if (!host) {
      return;
    }

    const root = document.createElement('div');
    root.className = 'gvec-poi-hud-layer';
    root.setAttribute('aria-hidden', 'true');
    root.style.pointerEvents = 'none';

    const count = Math.max(0, Math.floor(poolSize));
    for (let i = 0; i < count; i += 1) {
      const el = document.createElement('div');
      el.className = 'gvec-poi-marker gvec-badge';
      el.style.display = 'none';
      el.style.pointerEvents = 'none';

      const glyphEl = document.createElement('span');
      glyphEl.className = 'gvec-poi-marker-glyph';

      const textEl = document.createElement('span');
      textEl.className = 'gvec-poi-marker-text';

      el.appendChild(glyphEl);
      el.appendChild(textEl);
      root.appendChild(el);

      this.pool.push({
        el,
        glyphEl,
        textEl,
        active: false,
        transform: '',
        opacity: '',
        glyph: '',
        text: '',
        accent: '',
        category: '',
        poiId: '',
      });
    }

    host.appendChild(root);
    this.root = root;
  }

  getPoolSize(): number {
    return this.pool.length;
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  isVisible(): boolean {
    return this.visible;
  }

  getRootElement(): HTMLElement | null {
    return this.root;
  }

  setVisible(visible: boolean): void {
    if (this.disposed) return;
    this.visible = visible;
    if (!this.root) return;
    this.root.classList.toggle('hidden', !visible);
    this.root.style.display = visible ? '' : 'none';
    if (!visible) {
      this.hideAllSlots();
    }
  }

  update(markers: readonly ProjectedPoiHudMarker[]): void {
    if (this.disposed || !this.root) {
      this.activeCount = 0;
      return;
    }

    if (!this.visible) {
      this.hideAllSlots();
      return;
    }

    const limit = Math.min(markers.length, this.pool.length);
    for (let i = 0; i < limit; i += 1) {
      const marker = markers[i];
      const slot = this.pool[i];
      if (!marker || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.el.style.display = 'inline-flex';
      }

      const tx = Math.round(marker.screenX);
      const ty = Math.round(marker.screenY);
      const nextTransform = `translate3d(${tx}px, ${ty}px, 0) translate(-50%, -100%)`;
      if (slot.transform !== nextTransform) {
        slot.transform = nextTransform;
        slot.el.style.transform = nextTransform;
      }

      const nextOpacity = marker.opacity.toFixed(2);
      if (slot.opacity !== nextOpacity) {
        slot.opacity = nextOpacity;
        slot.el.style.opacity = nextOpacity;
      }

      if (slot.glyph !== marker.glyph) {
        slot.glyph = marker.glyph;
        slot.glyphEl.textContent = marker.glyph;
      }

      const nextText = formatPoiHudMarkerText(marker.label, marker.distanceM);
      if (slot.text !== nextText) {
        slot.text = nextText;
        slot.textEl.textContent = nextText;
      }

      if (slot.accent !== marker.accentCss) {
        slot.accent = marker.accentCss;
        setCssCustomProp(slot.el.style, '--poi-accent', marker.accentCss);
        slot.glyphEl.style.color = marker.accentCss;
      }

      if (slot.category !== marker.category) {
        slot.category = marker.category;
        slot.el.dataset['category'] = marker.category;
      }

      if (slot.poiId !== marker.id) {
        slot.poiId = marker.id;
        slot.el.dataset['poiId'] = marker.id;
      }
    }

    for (let i = limit; i < this.pool.length; i += 1) {
      const slot = this.pool[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.el.style.display = 'none';
      }
    }

    this.activeCount = limit;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.activeCount = 0;
    if (this.root && this.root.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
    this.root = null;
    this.pool.length = 0;
  }

  private hideAllSlots(): void {
    for (let i = 0; i < this.pool.length; i += 1) {
      const slot = this.pool[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.el.style.display = 'none';
      }
    }
    this.activeCount = 0;
  }
}
