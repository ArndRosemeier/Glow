import { isMusicThemeMode, type MusicThemeMode } from '../audio/audioEngine.ts';
import {
  DEFAULT_ALLEGIANCE_FACTION,
  sanitizeFactionId,
  type FactionId,
} from '../factions/factionSystem.ts';
import {
  DEFAULT_DIFFICULTY,
  sanitizeDifficultyId,
  type DifficultyId,
} from '../player/difficulty.ts';
import {
  DEFAULT_POI_HUD_SETTINGS,
  sanitizePoiHudSettings,
  type PoiHudSettings,
} from './poiHudMarkers.ts';
import type { TouchControlsMode } from './touchControls.ts';

export type TargetingMode = 'homing' | 'predictive' | 'manual';
export type AutoLockMode = 'autoCone' | 'tabOnly';
export type BloomPreset = 'low' | 'medium' | 'high';
export type MinimapOrientation = 'headingUp' | 'northUp';
export type HudDensityPreset = 'minimal' | 'standard' | 'tactical';

export interface GlowSettings {
  difficulty: DifficultyId;
  allegianceFaction: FactionId;
  targetingMode: TargetingMode;
  autoLockMode: AutoLockMode;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  musicEnabled: boolean;
  musicTheme: MusicThemeMode;
  engineHumEnabled: boolean;
  bloomPreset: BloomPreset;
  cameraShake: number;
  invertLookY: boolean;
  invertFlightPitch: boolean;
  touchControls: TouchControlsMode;
  hudPreset: HudDensityPreset;
  showHints: boolean;
  showTelemetry: boolean;
  showMinimap: boolean;
  minimapOrientation: MinimapOrientation;
  poiHudMarkers: PoiHudSettings;
}

export type GameSettings = GlowSettings;

export const DEFAULT_GLOW_SETTINGS: Readonly<GlowSettings> = Object.freeze({
  difficulty: DEFAULT_DIFFICULTY,
  allegianceFaction: DEFAULT_ALLEGIANCE_FACTION,
  targetingMode: 'homing',
  autoLockMode: 'autoCone',
  masterVolume: 0.85,
  musicVolume: 0.75,
  sfxVolume: 0.85,
  musicEnabled: true,
  musicTheme: 'auto',
  engineHumEnabled: true,
  bloomPreset: 'medium',
  cameraShake: 1.0,
  invertLookY: false,
  invertFlightPitch: false,
  touchControls: 'auto',
  hudPreset: 'standard',
  showHints: false,
  showTelemetry: false,
  showMinimap: true,
  minimapOrientation: 'headingUp',
  poiHudMarkers: Object.freeze({ ...DEFAULT_POI_HUD_SETTINGS }),
});

export const BLOOM_PRESET_MULTIPLIER: Readonly<Record<BloomPreset, number>> = {
  low: 0.55,
  medium: 1.0,
  high: 1.42,
};

const STORAGE_KEY = 'glow.settings.v1';

function clamp01(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

function cloneSettings(s: GlowSettings): GlowSettings {
  return {
    ...s,
    poiHudMarkers: { ...s.poiHudMarkers },
  };
}

function sanitizeSettings(raw: Partial<GlowSettings> | null | undefined): GlowSettings {
  const s = raw ?? {};
  const difficulty = sanitizeDifficultyId(s.difficulty);
  const allegianceFaction = sanitizeFactionId(
    s.allegianceFaction,
    DEFAULT_GLOW_SETTINGS.allegianceFaction,
  );
  const targetingMode: TargetingMode =
    s.targetingMode === 'homing' || s.targetingMode === 'predictive' || s.targetingMode === 'manual'
      ? s.targetingMode
      : DEFAULT_GLOW_SETTINGS.targetingMode;
  const autoLockMode: AutoLockMode =
    s.autoLockMode === 'autoCone' || s.autoLockMode === 'tabOnly'
      ? s.autoLockMode
      : DEFAULT_GLOW_SETTINGS.autoLockMode;
  const bloomPreset: BloomPreset =
    s.bloomPreset === 'low' || s.bloomPreset === 'medium' || s.bloomPreset === 'high'
      ? s.bloomPreset
      : DEFAULT_GLOW_SETTINGS.bloomPreset;
  const minimapOrientation: MinimapOrientation =
    s.minimapOrientation === 'headingUp' || s.minimapOrientation === 'northUp'
      ? s.minimapOrientation
      : DEFAULT_GLOW_SETTINGS.minimapOrientation;
  const touchControls: TouchControlsMode =
    s.touchControls === 'auto' || s.touchControls === 'on' || s.touchControls === 'off'
      ? s.touchControls
      : DEFAULT_GLOW_SETTINGS.touchControls;
  const hudPreset: HudDensityPreset =
    s.hudPreset === 'minimal' || s.hudPreset === 'standard' || s.hudPreset === 'tactical'
      ? s.hudPreset
      : DEFAULT_GLOW_SETTINGS.hudPreset;
  const musicTheme: MusicThemeMode = isMusicThemeMode(s.musicTheme)
    ? s.musicTheme
    : DEFAULT_GLOW_SETTINGS.musicTheme;

  return {
    difficulty,
    allegianceFaction,
    targetingMode,
    autoLockMode,
    masterVolume: clamp01(s.masterVolume, DEFAULT_GLOW_SETTINGS.masterVolume),
    musicVolume: clamp01(s.musicVolume, DEFAULT_GLOW_SETTINGS.musicVolume),
    sfxVolume: clamp01(s.sfxVolume, DEFAULT_GLOW_SETTINGS.sfxVolume),
    musicEnabled:
      typeof s.musicEnabled === 'boolean' ? s.musicEnabled : DEFAULT_GLOW_SETTINGS.musicEnabled,
    musicTheme,
    engineHumEnabled:
      typeof s.engineHumEnabled === 'boolean'
        ? s.engineHumEnabled
        : DEFAULT_GLOW_SETTINGS.engineHumEnabled,
    bloomPreset,
    cameraShake: clamp01(s.cameraShake, DEFAULT_GLOW_SETTINGS.cameraShake),
    invertLookY:
      typeof s.invertLookY === 'boolean' ? s.invertLookY : DEFAULT_GLOW_SETTINGS.invertLookY,
    invertFlightPitch:
      typeof s.invertFlightPitch === 'boolean'
        ? s.invertFlightPitch
        : DEFAULT_GLOW_SETTINGS.invertFlightPitch,
    touchControls,
    hudPreset,
    showHints: typeof s.showHints === 'boolean' ? s.showHints : DEFAULT_GLOW_SETTINGS.showHints,
    showTelemetry:
      typeof s.showTelemetry === 'boolean' ? s.showTelemetry : DEFAULT_GLOW_SETTINGS.showTelemetry,
    showMinimap:
      typeof s.showMinimap === 'boolean' ? s.showMinimap : DEFAULT_GLOW_SETTINGS.showMinimap,
    minimapOrientation,
    poiHudMarkers: sanitizePoiHudSettings(s.poiHudMarkers),
  };
}

export type SettingsListener = (settings: Readonly<GlowSettings>) => void;

/**
 * Persistent localStorage-backed settings store for Glow.
 * Safe in headless/Node test environments where localStorage is absent.
 */
export class SettingsStore {
  private current: GlowSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor(initial?: Partial<GlowSettings>) {
    const persisted = this.loadFromStorage();
    const mergedPoi =
      persisted?.poiHudMarkers || initial?.poiHudMarkers
        ? {
            ...sanitizePoiHudSettings(persisted?.poiHudMarkers),
            ...(initial?.poiHudMarkers && typeof initial.poiHudMarkers === 'object'
              ? initial.poiHudMarkers
              : {}),
          }
        : undefined;
    this.current = sanitizeSettings({
      ...persisted,
      ...initial,
      ...(mergedPoi ? { poiHudMarkers: mergedPoi } : {}),
    });
  }

  get(): Readonly<GlowSettings> {
    return cloneSettings(this.current);
  }

  update(patch: Partial<GlowSettings>): Readonly<GlowSettings> {
    const nextPoi =
      patch.poiHudMarkers !== undefined
        ? patch.poiHudMarkers && typeof patch.poiHudMarkers === 'object' && !Array.isArray(patch.poiHudMarkers)
          ? { ...this.current.poiHudMarkers, ...patch.poiHudMarkers }
          : patch.poiHudMarkers
        : this.current.poiHudMarkers;
    this.current = sanitizeSettings({
      ...this.current,
      ...patch,
      poiHudMarkers: nextPoi,
    });
    this.saveToStorage();
    const snapshot = cloneSettings(this.current);
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    return snapshot;
  }

  resetDefaults(): Readonly<GlowSettings> {
    return this.update({
      ...DEFAULT_GLOW_SETTINGS,
      poiHudMarkers: { ...DEFAULT_POI_HUD_SETTINGS },
    });
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private loadFromStorage(): Partial<GlowSettings> | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as Partial<GlowSettings>;
    } catch {
      return null;
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
}
