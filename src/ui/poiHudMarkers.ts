import * as THREE from 'three';
import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  detachElement,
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
export const POI_HUD_MARGIN_X_PX = 96;
export const POI_HUD_MARGIN_Y_PX = 68;
export const POI_HUD_BOTTOM_CLEARANCE_PX = 165;
export const POI_HUD_FADE_START_RATIO = 0.65;
export const POI_HUD_MIN_EDGE_OPACITY = 0.25;
export const POI_HUD_CROSSHAIR_DIM_RADIUS_PX = 118;
export const POI_HUD_CROSSHAIR_MIN_FACTOR = 0.14;
export const POI_HUD_BADGE_HALF_W_PX = 86;
export const POI_HUD_BADGE_HALF_H_PX = 15;
export const POI_HUD_MARKER_GAP_PX = 6;
export const POI_HUD_REPULSION_PASSES = 3;
export const POI_HUD_DEFAULT_MAX_VISIBLE = 6;
export const POI_HUD_POOL_SIZE = 8;

export const POI_HUD_MARKERS_STYLE_ID = 'glow-poi-hud-markers-styles';

export interface ScreenMarkerRect {
  readonly x: number;
  readonly y: number;
  readonly halfW: number;
  readonly halfH: number;
}

export interface MarkerCollisionCandidate<T = unknown> extends ScreenMarkerRect {
  readonly id: string;
  readonly payload?: T;
}

export interface ResolvedMarkerRect<T = unknown> extends ScreenMarkerRect {
  readonly id: string;
  readonly payload?: T;
}

export interface MarkerRectCollisionBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface MarkerRectCollisionOptions {
  readonly bounds: MarkerRectCollisionBounds;
  readonly avoidRects?: readonly ScreenMarkerRect[];
  readonly gapPx?: number;
  readonly passes?: number;
}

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
  readonly baseOpacity: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly sortScore: number;
}

interface MutableMarkerBox<T> {
  readonly id: string;
  x: number;
  y: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly payload?: T;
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

/**
 * Returns screen-space bounding boxes protecting the central diegetic Speed (`M/S`)
 * and Energy (`ENERGY`) HUD arcs so projected 3D nameplates and world markers never
 * cover the live speed or energy readouts.
 */
export function computeCentralArcAvoidRects(
  viewportW: number,
  viewportH: number,
): ScreenMarkerRect[] {
  if (viewportW < 320 || viewportH < 240) {
    return [];
  }
  const svgSize = Math.min(Math.min(viewportW, viewportH) * 0.64, 480);
  const scale = svgSize / 420;
  const cx = viewportW * 0.5;
  const cy = viewportH * 0.5;
  return [
    {
      x: cx - 178 * scale,
      y: cy,
      halfW: 58 * scale,
      halfH: 104 * scale,
    },
    {
      x: cx + 186 * scale,
      y: cy,
      halfW: 66 * scale,
      halfH: 104 * scale,
    },
  ];
}

export function doesRectIntersectAny(
  rect: ScreenMarkerRect,
  avoidRects: readonly ScreenMarkerRect[],
  padPx = 0,
): boolean {
  for (let i = 0; i < avoidRects.length; i += 1) {
    const a = avoidRects[i]!;
    if (
      Math.abs(rect.x - a.x) < rect.halfW + a.halfW + padPx &&
      Math.abs(rect.y - a.y) < rect.halfH + a.halfH + padPx
    ) {
      return true;
    }
  }
  return false;
}

export function formatPoiHudMarkerText(label: string, distanceM: number): string {
  const cleanLabel = label.trim().toUpperCase();
  const roundedM = Math.max(0, Math.round(distanceM));
  return `${cleanLabel} · ${roundedM}M`;
}

function clampAxis(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function isValidScreenRect(rect: ScreenMarkerRect | null | undefined): rect is ScreenMarkerRect {
  return (
    !!rect &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.halfW) &&
    Number.isFinite(rect.halfH) &&
    rect.halfW > 0 &&
    rect.halfH > 0
  );
}

function rectsOverlapWithGap(
  ax: number,
  ay: number,
  aHalfW: number,
  aHalfH: number,
  bx: number,
  by: number,
  bHalfW: number,
  bHalfH: number,
  gapPx: number,
): boolean {
  const reqX = aHalfW + bHalfW + gapPx;
  const reqY = aHalfH + bHalfH + gapPx;
  return Math.abs(ax - bx) < reqX - 1e-4 && Math.abs(ay - by) < reqY - 1e-4;
}

function choosePushDirection(
  delta: number,
  fallbackDir: number,
  pos: number,
  pushMag: number,
  minBound: number,
  maxBound: number,
): number {
  const primary = Math.abs(delta) > 0.5 ? (delta < 0 ? -1 : 1) : fallbackDir;
  const nextPos = pos + primary * pushMag;
  const oppPos = pos - primary * pushMag;
  const primaryFits = nextPos >= minBound && nextPos <= maxBound;
  const oppFits = oppPos >= minBound && oppPos <= maxBound;
  if (!primaryFits && oppFits) {
    return -primary;
  }
  return primary;
}

function repulseBoxFromObstacle<T>(
  obstacle: ScreenMarkerRect,
  target: MutableMarkerBox<T>,
  gapPx: number,
  bounds: MarkerRectCollisionBounds,
  fallbackIndex: number,
): void {
  const dx = target.x - obstacle.x;
  const dy = target.y - obstacle.y;
  const overlapX = obstacle.halfW + target.halfW + gapPx - Math.abs(dx);
  const overlapY = obstacle.halfH + target.halfH + gapPx - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return;

  if (overlapY <= overlapX) {
    const push = overlapY + 0.5;
    const dirY = choosePushDirection(
      dy,
      fallbackIndex % 2 === 1 ? -1 : 1,
      target.y,
      push,
      bounds.minY,
      bounds.maxY,
    );
    target.y = clampAxis(target.y + dirY * push, bounds.minY, bounds.maxY);
  } else {
    const push = overlapX + 0.5;
    const dirX = choosePushDirection(
      dx,
      fallbackIndex % 2 === 1 ? 1 : -1,
      target.x,
      push,
      bounds.minX,
      bounds.maxX,
    );
    target.x = clampAxis(target.x + dirX * push, bounds.minX, bounds.maxX);
  }
}

/**
 * Deterministic multi-pass 2D screen-space box repulsion & overlap-drop solver.
 * Preserves input priority order (index 0 = highest priority), pushes lower-priority markers
 * cleanly away from higher-priority markers and fixed `avoidRects`, clamps strictly inside
 * `bounds`, and drops overcrowded lowest-priority items so ZERO returned boxes ever overlap.
 */
export function resolveMarkerRectCollisions<T = unknown>(
  items: readonly MarkerCollisionCandidate<T>[],
  options: MarkerRectCollisionOptions,
): ResolvedMarkerRect<T>[] {
  const { bounds } = options;
  if (
    items.length === 0 ||
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.minX > bounds.maxX ||
    bounds.minY > bounds.maxY
  ) {
    return [];
  }

  const gapPx =
    typeof options.gapPx === 'number' && Number.isFinite(options.gapPx) && options.gapPx >= 0
      ? options.gapPx
      : POI_HUD_MARKER_GAP_PX;
  const passes =
    typeof options.passes === 'number' && Number.isFinite(options.passes)
      ? Math.max(1, Math.min(8, Math.floor(options.passes)))
      : POI_HUD_REPULSION_PASSES;

  const avoidRects: ScreenMarkerRect[] = [];
  if (options.avoidRects) {
    for (let i = 0; i < options.avoidRects.length; i += 1) {
      const rect = options.avoidRects[i];
      if (isValidScreenRect(rect)) {
        avoidRects.push(rect);
      }
    }
  }

  const boxes: MutableMarkerBox<T>[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || !isValidScreenRect(item)) continue;
    boxes.push({
      id: item.id,
      x: clampAxis(item.x, bounds.minX, bounds.maxX),
      y: clampAxis(item.y, bounds.minY, bounds.maxY),
      halfW: item.halfW,
      halfH: item.halfH,
      payload: item.payload,
    });
  }

  for (let pass = 0; pass < passes; pass += 1) {
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i]!;
      for (let a = 0; a < avoidRects.length; a += 1) {
        repulseBoxFromObstacle(avoidRects[a]!, box, gapPx, bounds, i + a + pass);
      }
      for (let prev = 0; prev < i; prev += 1) {
        repulseBoxFromObstacle(boxes[prev]!, box, gapPx, bounds, i);
      }
    }
  }

  const accepted: MutableMarkerBox<T>[] = [];
  const findFirstBlocker = (
    x: number,
    y: number,
    halfW: number,
    halfH: number,
  ): ScreenMarkerRect | null => {
    for (let a = 0; a < avoidRects.length; a += 1) {
      const r = avoidRects[a]!;
      if (rectsOverlapWithGap(x, y, halfW, halfH, r.x, r.y, r.halfW, r.halfH, gapPx)) {
        return r;
      }
    }
    for (let k = 0; k < accepted.length; k += 1) {
      const r = accepted[k]!;
      if (rectsOverlapWithGap(x, y, halfW, halfH, r.x, r.y, r.halfW, r.halfH, gapPx)) {
        return r;
      }
    }
    return null;
  };

  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i]!;
    box.x = clampAxis(box.x, bounds.minX, bounds.maxX);
    box.y = clampAxis(box.y, bounds.minY, bounds.maxY);

    const blocker = findFirstBlocker(box.x, box.y, box.halfW, box.halfH);
    if (!blocker) {
      accepted.push(box);
      continue;
    }

    // Try deterministic escape slots around the blocking rect before dropping lowest-priority item.
    const stepY = blocker.halfH + box.halfH + gapPx + 0.5;
    const stepX = blocker.halfW + box.halfW + gapPx + 0.5;
    const candidates: readonly (readonly [number, number])[] = [
      [box.x, blocker.y - stepY],
      [box.x, blocker.y + stepY],
      [blocker.x - stepX, box.y],
      [blocker.x + stepX, box.y],
    ];

    for (let c = 0; c < candidates.length; c += 1) {
      const [rawX, rawY] = candidates[c]!;
      const cx = clampAxis(rawX, bounds.minX, bounds.maxX);
      const cy = clampAxis(rawY, bounds.minY, bounds.maxY);
      if (!findFirstBlocker(cx, cy, box.halfW, box.halfH)) {
        box.x = cx;
        box.y = cy;
        accepted.push(box);
        break;
      }
    }
  }

  return accepted.map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    halfW: b.halfW,
    halfH: b.halfH,
    payload: b.payload,
  }));
}

function applyCrosshairClearanceOpacity(
  baseOpacity: number,
  screenX: number,
  screenY: number,
  centerX: number,
  centerY: number,
): number {
  let opacity = baseOpacity;
  const centerDistPx = Math.hypot(screenX - centerX, screenY - centerY);
  if (centerDistPx < POI_HUD_CROSSHAIR_DIM_RADIUS_PX) {
    const centerRatio = centerDistPx / POI_HUD_CROSSHAIR_DIM_RADIUS_PX;
    const centerFactor =
      POI_HUD_CROSSHAIR_MIN_FACTOR + (1.0 - POI_HUD_CROSSHAIR_MIN_FACTOR) * centerRatio;
    opacity *= centerFactor;
  }
  return Math.max(0.08, Math.min(1.0, opacity));
}

const _projVec = new THREE.Vector3();

/**
 * Pure 3D-to-2D proximity HUD marker projection engine.
 * Filters by enabled category, range [10m, rangeM], camera frustum, and HUD margins,
 * resolves 2D screen-space badge collisions against each other and optional `avoidRects`,
 * applies distance + 118px crosshair-cone opacity fade, prioritizes key POIs, and caps clutter.
 */
export function projectPoiHudMarkers(
  camera: THREE.Camera,
  playerPos: { readonly x: number; readonly y: number; readonly z: number },
  candidates: readonly PoiHudCandidate[],
  settings: PoiHudSettings,
  viewportW: number,
  viewportH: number,
  maxVisible = POI_HUD_DEFAULT_MAX_VISIBLE,
  avoidRects?: readonly ScreenMarkerRect[],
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
    let baseOpacity = 1.0;
    if (dist > fadeStart) {
      const fadeSpan = Math.max(1e-6, meta.rangeM - fadeStart);
      const t = Math.max(0, Math.min(1, (dist - fadeStart) / fadeSpan));
      baseOpacity = 1.0 - t * (1.0 - POI_HUD_MIN_EDGE_OPACITY);
    }

    const label = c.label.trim().length > 0 ? c.label.trim() : meta.shortLabel;
    const accentCss =
      c.accentCss && c.accentCss.trim().length > 0 ? c.accentCss.trim() : meta.accentCss;

    const categoryBoost = CATEGORY_PRIORITY_BOOST_M[c.category] ?? 0;
    const extraBoost =
      typeof c.priorityBoost === 'number' && Number.isFinite(c.priorityBoost)
        ? c.priorityBoost
        : 0;

    const textLen = formatPoiHudMarkerText(label, dist).length;
    const halfW = Math.max(POI_HUD_BADGE_HALF_W_PX, Math.min(136, Math.round(textLen * 3.7 + 22)));
    const halfH = POI_HUD_BADGE_HALF_H_PX;

    ranked.push({
      marker: {
        id: c.id,
        category: c.category,
        glyph: meta.glyph,
        label,
        distanceM: dist,
        screenX,
        screenY,
        opacity: applyCrosshairClearanceOpacity(baseOpacity, screenX, screenY, centerX, centerY),
        accentCss,
      },
      baseOpacity,
      halfW,
      halfH,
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
  if (cap <= 0) return [];

  // Visual badge uses `translate(-50%, -100%)`, so box center Y is `screenY - halfH`.
  const centerBounds: MarkerRectCollisionBounds = {
    minX,
    maxX,
    minY: minY + POI_HUD_BADGE_HALF_H_PX,
    maxY: maxY - POI_HUD_BADGE_HALF_H_PX,
  };
  if (centerBounds.minY > centerBounds.maxY) {
    return [];
  }

  const collisionInput: MarkerCollisionCandidate<RankedProjectedMarker>[] = new Array(cap);
  for (let i = 0; i < cap; i += 1) {
    const entry = ranked[i]!;
    collisionInput[i] = {
      id: entry.marker.id,
      x: entry.marker.screenX,
      y: entry.marker.screenY - entry.halfH,
      halfW: entry.halfW,
      halfH: entry.halfH,
      payload: entry,
    };
  }

  const resolved = resolveMarkerRectCollisions(collisionInput, {
    bounds: centerBounds,
    avoidRects,
    gapPx: POI_HUD_MARKER_GAP_PX,
    passes: POI_HUD_REPULSION_PASSES,
  });

  const output: ProjectedPoiHudMarker[] = new Array(resolved.length);
  for (let i = 0; i < resolved.length; i += 1) {
    const r = resolved[i]!;
    const entry = r.payload!;
    const edgeMinX = Math.max(minX, r.halfW + 12);
    const edgeMaxX = Math.min(maxX, viewportW - r.halfW - 12);
    const finalX =
      edgeMinX <= edgeMaxX ? Math.max(edgeMinX, Math.min(edgeMaxX, r.x)) : r.x;
    const finalY = r.y + r.halfH;
    output[i] = {
      ...entry.marker,
      screenX: finalX,
      screenY: finalY,
      opacity: applyCrosshairClearanceOpacity(
        entry.baseOpacity,
        finalX,
        finalY,
        centerX,
        centerY,
      ),
    };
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
    detachElement(this.root);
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
