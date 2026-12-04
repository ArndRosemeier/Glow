import { getMusicTrackMeta, type MusicThemeMode } from '../audio/audioEngine.ts';
import {
  FACTION_DEFINITIONS,
  FACTION_IDENTITIES,
  getCoalitionAlly,
  type FactionId,
} from '../factions/index.ts';
import { getFactionPitchCard } from '../factions/factionVehicles.ts';
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  getDifficultyPreset,
  type DifficultyId,
} from '../player/difficulty.ts';
import type { GameMode } from '../player/types.ts';
import {
  DEFAULT_POI_HUD_SETTINGS,
  POI_HUD_CATEGORY_META,
  isPoiHudCategory,
  type PoiHudCategory,
  type PoiHudSettings,
} from './poiHudMarkers.ts';
import type {
  AutoLockMode,
  BloomPreset,
  GlowSettings,
  HudDensityPreset,
  MinimapOrientation,
  SettingsStore,
  TargetingMode,
} from './settingsStore.ts';
import type { TouchControlsMode } from './touchControls.ts';
import { BaseModal } from './baseModal.ts';
import { APP_VERSION } from '../version.ts';

export interface SettingsModalCallbacks {
  onClose?: () => void;
  onOpenSaves?: () => void;
  onOpenHangar?: () => void;
  onOpenFieldGuide?: () => void;
  onOpenChangelog?: () => void;
  onReplayOnboarding?: () => void;
  onTriggerSafeRespawn?: () => void;
  onReturnToTitle?: () => void;
  onCycleMusicTheme?: () => void;
  onUiInteract?: () => void;
}

const HUD_PRESET_DESCRIPTIONS: Record<HudDensityPreset, string> = {
  minimal: 'Cinematic view — center arc, brief zone banner, and Integrity only when damaged.',
  standard: 'Calm default — hides Faction Standing (peeks 4.5s on change/TAB) & locked Overclocks.',
  tactical: 'Full cockpit — keeps Faction Standing, Perks, and full Boost Dock always visible.',
};

const TARGETING_DESCRIPTIONS: Record<TargetingMode, string> = {
  homing: 'Locked Energy Bolts curve smoothly in a glowing Tron arc toward the locked target.',
  predictive: 'Computes exact moving-target intercept lead & displays a holographic lead diamond.',
  manual: 'Pure free-aim straight to cursor reticle with zero lock-on assistance.',
};

const POI_MODAL_SHORT_NAMES: Readonly<Record<PoiHudCategory, string>> = {
  relic_shrine: 'RELIC SHRINES',
  blueprint_vault: 'BLUEPRINT VAULTS',
  regional_centerpiece: 'CENTERPIECES',
  mountain_tunnel: 'BORE TUNNELS',
  grand_plan: 'GRAND PLANS',
  relay_gate: 'RELAY GATES',
  megastructure: 'MEGASTRUCTURES',
  elastic_bumper: 'ELASTIC BUMPERS',
};

function buildPoiPreset(mode: 'all_on' | 'defaults' | 'all_off'): PoiHudSettings {
  if (mode === 'defaults') return { ...DEFAULT_POI_HUD_SETTINGS };
  const val = mode === 'all_on';
  const next = { ...DEFAULT_POI_HUD_SETTINGS };
  for (const meta of POI_HUD_CATEGORY_META) {
    next[meta.id] = val;
  }
  return next;
}

const AUTO_MUSIC_DESC =
  'Adaptive crossfade across Title (Ares Pulse), Biomes, Expanses, Light-Run & Combat.';

const ALLEGIANCE_ORDER: readonly FactionId[] = Object.freeze([
  'weavers',
  'architects',
  'reclaimers',
  'archivists',
]);

export type SettingsTabId = 'gameplay' | 'hud' | 'audio' | 'system';

const SETTINGS_TABS: readonly { readonly id: SettingsTabId; readonly label: string }[] = Object.freeze([
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'hud', label: 'HUD & Camera' },
  { id: 'audio', label: 'Audio' },
  { id: 'system', label: 'System' },
]);

const SETTINGS_MODAL_STYLE_ID = 'glow-settings-modal-styles';

const SETTINGS_MODAL_CSS = /* css */ `
.gvec-settings-panel {
  width: min(680px, 94vw);
  max-height: min(90vh, 90dvh);
  display: flex;
  flex-direction: column;
  padding: 16px 24px;
}

.gvec-settings-grid-5 {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
}

.gvec-settings-grid-4 {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.gvec-settings-grid-6 {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}

@media (max-width: 820px) {
  .gvec-settings-panel {
    width: min(680px, 95vw);
    padding: 14px 16px;
  }
  .gvec-settings-panel .gvec-row {
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .gvec-settings-grid-6 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .gvec-settings-grid-5 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
}

@media (max-width: 560px) {
  .gvec-settings-grid-4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
}
`;

/**
 * Vector-styled 4-Tab Settings Modal adhering strictly to the Glow Design Language
 * (chamfered obsidian glass, segmented pills, diamond sliders, geometric toggles — zero native controls).
 */
export class SettingsModal extends BaseModal {
  private readonly store: SettingsStore;
  private readonly callbacks: SettingsModalCallbacks;
  private activeTab: SettingsTabId = 'gameplay';
  private inActiveRun = false;
  private gameMode: GameMode = 'normal';
  private activeTrackLabel = 'Ares Pulse';
  private lastNonZeroMasterVolume = 0.85;
  private difficultyDescEl: HTMLDivElement | null = null;
  private allegianceDescEl: HTMLDivElement | null = null;
  private targetingDescEl: HTMLDivElement | null = null;
  private hudPresetDescEl: HTMLDivElement | null = null;
  private musicThemeDescEl: HTMLDivElement | null = null;
  private trackPillEl: HTMLButtonElement | null = null;
  private audioMuteBtnEl: HTMLButtonElement | null = null;
  private returnTitleBtnEl: HTMLButtonElement | null = null;
  private safeRespawnRowEl: HTMLDivElement | null = null;
  private volFillEl: HTMLDivElement | null = null;
  private volValEl: HTMLSpanElement | null = null;
  private volInputEl: HTMLInputElement | null = null;
  private musicVolFillEl: HTMLDivElement | null = null;
  private musicVolValEl: HTMLSpanElement | null = null;
  private musicVolInputEl: HTMLInputElement | null = null;
  private sfxVolFillEl: HTMLDivElement | null = null;
  private sfxVolValEl: HTMLSpanElement | null = null;
  private sfxVolInputEl: HTMLInputElement | null = null;
  private shakeFillEl: HTMLDivElement | null = null;
  private shakeValEl: HTMLSpanElement | null = null;
  private shakeInputEl: HTMLInputElement | null = null;
  private scrollBodyEl: HTMLDivElement | null = null;

  private readonly unsub: () => void;

  constructor(container: HTMLElement | null, store: SettingsStore, callbacks: SettingsModalCallbacks = {}) {
    super();
    this.store = store;
    this.callbacks = callbacks;

    if (
      this.mountModal(container, {
        ref: 'settingsModal',
        styles: [[SETTINGS_MODAL_STYLE_ID, SETTINGS_MODAL_CSS]],
        markup: this.buildMarkup(),
        bindCloseButtons: true,
        onClose: callbacks.onClose,
        onUiInteract: callbacks.onUiInteract,
      })
    ) {
      this.bindEvents();
      this.syncTabs();
      this.syncControls(this.store.get());
    }

    this.unsub = this.store.subscribe((next) => this.syncControls(next));
  }

  getActiveTab(): SettingsTabId {
    return this.activeTab;
  }

  setActiveTab(tab: SettingsTabId): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.syncTabs();
    if (this.scrollBodyEl) {
      this.scrollBodyEl.scrollTop = 0;
    }
  }

  private isAllegianceLocked(): boolean {
    return this.inActiveRun && this.gameMode !== 'sandbox';
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    this.syncControls(this.store.get());
  }

  setInActiveRun(inRun: boolean): void {
    this.inActiveRun = inRun;
    if (this.returnTitleBtnEl) {
      this.returnTitleBtnEl.style.display = inRun ? 'inline-flex' : 'none';
    }
    this.syncControls(this.store.get());
  }

  setActiveTrackLabel(label: string): void {
    if (!label || this.activeTrackLabel === label) return;
    this.activeTrackLabel = label;
    if (this.trackPillEl) {
      this.trackPillEl.textContent = `\u266a ${label.toUpperCase()}`;
    }
  }

  override open(): void {
    this.activeTab = 'gameplay';
    this.syncTabs();
    if (this.scrollBodyEl) {
      this.scrollBodyEl.scrollTop = 0;
    }
    this.syncControls(this.store.get());
    super.open();
  }

  private syncTabs(): void {
    const root = this.backdrop;
    if (!root) return;
    root.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((btn) => {
      const isActive = btn.dataset['settingsTab'] === this.activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    root.querySelectorAll<HTMLElement>('[data-settings-panel]').forEach((panel) => {
      const isActive = panel.dataset['settingsPanel'] === this.activeTab;
      panel.classList.toggle('hidden', !isActive);
    });
  }

  private buildMarkup(): string {
    const tabsHtml = SETTINGS_TABS.map(
      (t) =>
        `<button type="button" class="gvec-tab-btn${t.id === 'gameplay' ? ' active' : ''}" role="tab" aria-selected="${t.id === 'gameplay' ? 'true' : 'false'}" data-settings-tab="${t.id}">${t.label}</button>`,
    ).join('');

    const difficultyBtnsHtml = DIFFICULTY_ORDER.map((id) => {
      const preset = DIFFICULTY_PRESETS[id];
      return `<button type="button" class="gvec-seg-btn" data-val="${id}" data-accent="${preset.accentColor}" title="${preset.label}: ${preset.summary}" style="padding:6px 4px;font-size:9.5px;text-align:center;">${preset.label}</button>`;
    }).join('');

    const allegianceBtnsHtml = ALLEGIANCE_ORDER.map((fid) => {
      const def = FACTION_DEFINITIONS[fid];
      const ident = FACTION_IDENTITIES[fid];
      const shortName = def.displayName.replace(/^The\s+/i, '').toUpperCase();
      return `<button type="button" class="gvec-seg-btn" data-val="${fid}" data-accent="${def.cssColor}" title="${ident.coalitionName} · ${def.displayName} — Friendly fire blocked" style="padding:6px 4px;font-size:9.5px;text-align:center;">${ident.glyph} ${shortName}</button>`;
    }).join('');

    const poiTogglesHtml = POI_HUD_CATEGORY_META.map((meta) => {
      const shortName = POI_MODAL_SHORT_NAMES[meta.id];
      return /* html */ `
          <button
            type="button"
            class="gvec-toggle"
            data-poi-toggle="${meta.id}"
            title="${meta.description}"
            style="width:100%;min-width:0;padding:5px 9px;gap:6px;justify-content:space-between;"
          >
            <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
              <span style="color:${meta.accentCss};text-shadow:0 0 8px ${meta.accentCss};font-size:11px;line-height:1;flex-shrink:0;">${meta.glyph}</span>
              <span style="font-size:9.2px;letter-spacing:0.08em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${shortName} &middot; ${meta.rangeM}M</span>
            </span>
            <span style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0;">
              <span data-label style="font-size:9px;">${meta.defaultEnabled ? 'ON' : 'OFF'}</span>
              <span class="gvec-toggle-pip"></span>
            </span>
          </button>`;
    }).join('');

    return /* html */ `
      <div class="gvec-panel gvec-settings-panel">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;flex-shrink:0;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.26em;text-shadow:0 0 18px rgba(44,246,255,0.45);">SYSTEM SETTINGS</span>
              <span class="gvec-badge gvec-badge-latest" data-ref="settingsVersionBadge">v${APP_VERSION}</span>
            </div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.16em;color:var(--gvec-text-dim);margin-top:2px;">GAMEPLAY &middot; HUD &amp; CAMERA &middot; AUDIO &middot; SYSTEM</div>
          </div>
          <button type="button" class="gvec-icon-btn" data-action="close"><span class="glow-kbd-hint">ESC </span>&#10005;</button>
        </div>

        <div class="gvec-tabs" role="tablist" aria-label="Settings Sections" style="margin-bottom:10px;">
          ${tabsHtml}
        </div>

        <div class="gvec-scroll" data-ref="settingsScrollBody" style="flex:1;min-height:0;overflow-y:auto;padding-right:6px;">
          <!-- TAB 1: GAMEPLAY -->
          <div class="gvec-tab-panel" data-settings-panel="gameplay">
            <div class="gvec-section-title" style="margin-top:2px;">Difficulty &amp; Allegiance</div>
            <div class="gvec-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <div class="gvec-row-label">Difficulty</div>
                <div class="gvec-row-desc" data-ref="difficultyDesc" style="margin:0;text-align:right;"></div>
              </div>
              <div class="gvec-seg-group gvec-settings-grid-5" data-seg="difficulty">
                ${difficultyBtnsHtml}
              </div>
            </div>
            <div class="gvec-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <div class="gvec-row-label">Faction Allegiance</div>
              </div>
              <div class="gvec-seg-group gvec-settings-grid-4" data-seg="allegianceFaction">
                ${allegianceBtnsHtml}
              </div>
              <div class="gvec-row-desc" data-ref="allegianceDesc" style="margin:0;padding:8px 11px;border:1px solid rgba(148,200,232,0.22);border-left:3px solid #2ee6ff;background:rgba(4,12,24,0.74);clip-path:var(--gvec-chamfer-sm);text-align:left;line-height:1.38;"></div>
            </div>

            <div class="gvec-section-title">Targeting &amp; Fire Control</div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Targeting Mode</div>
                <div class="gvec-row-desc" data-ref="targetingDesc"></div>
              </div>
              <div class="gvec-seg-group" data-seg="targetingMode">
                <button type="button" class="gvec-seg-btn" data-val="homing">Homing</button>
                <button type="button" class="gvec-seg-btn" data-val="predictive">Predictive</button>
                <button type="button" class="gvec-seg-btn" data-val="manual">Manual</button>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Target Acquisition</div>
                <div class="gvec-row-desc">Auto-lock threats inside reticle cone, or lock exclusively via TAB.</div>
              </div>
              <div class="gvec-seg-group" data-seg="autoLockMode">
                <button type="button" class="gvec-seg-btn" data-val="autoCone">Auto + Tab</button>
                <button type="button" class="gvec-seg-btn" data-val="tabOnly">Tab Only</button>
              </div>
            </div>
          </div>

          <!-- TAB 2: HUD & CAMERA -->
          <div class="gvec-tab-panel hidden" data-settings-panel="hud">
            <div class="gvec-section-title" style="margin-top:2px;">HUD &amp; Display</div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">HUD Density</div>
                <div class="gvec-row-desc" data-ref="hudPresetDesc"></div>
              </div>
              <div class="gvec-seg-group" data-seg="hudPreset">
                <button type="button" class="gvec-seg-btn" data-val="minimal">MINIMAL</button>
                <button type="button" class="gvec-seg-btn" data-val="standard">STANDARD</button>
                <button type="button" class="gvec-seg-btn" data-val="tactical">TACTICAL</button>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Tactical Minimap</div>
                <div class="gvec-row-desc">Show corner radar (click or press M for full World Map).</div>
              </div>
              <button type="button" class="gvec-toggle" data-toggle="showMinimap">
                <span data-label>ON</span><span class="gvec-toggle-pip"></span>
              </button>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Minimap Orientation</div>
                <div class="gvec-row-desc">Rotate radar with Cycle heading or lock North at top.</div>
              </div>
              <div class="gvec-seg-group" data-seg="minimapOrientation">
                <button type="button" class="gvec-seg-btn" data-val="headingUp">Heading-Up</button>
                <button type="button" class="gvec-seg-btn" data-val="northUp">North-Up</button>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Keybind Hints</div>
                <div class="gvec-row-desc">Show compact control strip at bottom-left (all controls live in [H] Field Guide).</div>
              </div>
              <button type="button" class="gvec-toggle" data-toggle="showHints">
                <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
              </button>
            </div>

            <div class="gvec-section-title">Camera &amp; Controls</div>
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:5px 0;border-bottom:1px solid rgba(148,200,232,0.08);">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;">
                <div class="gvec-row-meta">
                  <div class="gvec-row-label">Invert Look Y</div>
                  <div class="gvec-row-desc">Vertical orbit / mouse-look.</div>
                </div>
                <button type="button" class="gvec-toggle" data-toggle="invertLookY" style="min-width:66px;padding:5px 8px;">
                  <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
                </button>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;">
                <div class="gvec-row-meta">
                  <div class="gvec-row-label">Invert Flight Pitch</div>
                  <div class="gvec-row-desc">Delta Wing RMB pitch axis.</div>
                </div>
                <button type="button" class="gvec-toggle" data-toggle="invertFlightPitch" style="min-width:66px;padding:5px 8px;">
                  <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
                </button>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Camera Shake</div>
                <div class="gvec-row-desc">Impulse trauma on spire collapses and close impacts.</div>
              </div>
              <div class="gvec-slider-wrap">
                <div class="gvec-slider-track">
                  <div class="gvec-slider-rail"></div>
                  <div class="gvec-slider-fill" data-ref="shakeFill"></div>
                  <input type="range" min="0" max="100" step="1" class="gvec-slider" data-ref="shakeInput" aria-label="Camera Shake" />
                </div>
                <span class="gvec-slider-val" data-ref="shakeVal">100%</span>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">HDR Bloom</div>
                <div class="gvec-row-desc">Scales selective neon edge &amp; energy glow live.</div>
              </div>
              <div class="gvec-seg-group" data-seg="bloomPreset">
                <button type="button" class="gvec-seg-btn" data-val="low">Low</button>
                <button type="button" class="gvec-seg-btn" data-val="medium">Med</button>
                <button type="button" class="gvec-seg-btn" data-val="high">High</button>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Touch Controls</div>
                <div class="gvec-row-desc">Tablet virtual thumbstick, touch look/pinch &amp; action pads.</div>
              </div>
              <div class="gvec-seg-group" data-seg="touchControls">
                <button type="button" class="gvec-seg-btn" data-val="auto">Auto</button>
                <button type="button" class="gvec-seg-btn" data-val="on">On</button>
                <button type="button" class="gvec-seg-btn" data-val="off">Off</button>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0 5px;">
              <div class="gvec-section-title" style="margin:0;flex:1;">HUD World Markers</div>
              <div style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0;">
                <button type="button" class="gvec-seg-btn" data-poi-preset="all_on" style="padding:3px 7px;font-size:8.5px;letter-spacing:0.12em;">ALL ON</button>
                <button type="button" class="gvec-seg-btn" data-poi-preset="defaults" style="padding:3px 7px;font-size:8.5px;letter-spacing:0.12em;">DEFAULTS</button>
                <button type="button" class="gvec-seg-btn" data-poi-preset="all_off" style="padding:3px 7px;font-size:8.5px;letter-spacing:0.12em;">ALL OFF</button>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:2px 0 6px;">
              ${poiTogglesHtml}
            </div>
          </div>

          <!-- TAB 3: AUDIO -->
          <div class="gvec-tab-panel hidden" data-settings-panel="audio">
            <div class="gvec-section-title" style="margin-top:2px;">Levels &amp; Mute</div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Master Volume</div>
                <div class="gvec-row-desc">Overall gain scaling both Music and FX channels together.</div>
              </div>
              <div style="display:inline-flex;align-items:center;gap:8px;flex-shrink:0;">
                <button type="button" class="gvec-icon-btn" data-action="toggle-audio-mute" data-ref="audioMuteBtn" style="padding:4px 8px;font-size:8.8px;letter-spacing:0.1em;">MUTE</button>
                <div class="gvec-slider-wrap" style="width:176px;">
                  <div class="gvec-slider-track">
                    <div class="gvec-slider-rail"></div>
                    <div class="gvec-slider-fill" data-ref="volFill"></div>
                    <input type="range" min="0" max="100" step="1" class="gvec-slider" data-ref="volInput" aria-label="Master Volume" />
                  </div>
                  <span class="gvec-slider-val" data-ref="volVal">85%</span>
                </div>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Music Volume</div>
                <div class="gvec-row-desc">Independent level for the 5-track adaptive soundtrack.</div>
              </div>
              <div class="gvec-slider-wrap">
                <div class="gvec-slider-track">
                  <div class="gvec-slider-rail"></div>
                  <div class="gvec-slider-fill" data-ref="musicVolFill"></div>
                  <input type="range" min="0" max="100" step="1" class="gvec-slider" data-ref="musicVolInput" aria-label="Music Volume" />
                </div>
                <span class="gvec-slider-val" data-ref="musicVolVal">75%</span>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">FX Volume</div>
                <div class="gvec-row-desc">Weapons, collapses, chimes &amp; 4-form vehicle synths.</div>
              </div>
              <div class="gvec-slider-wrap">
                <div class="gvec-slider-track">
                  <div class="gvec-slider-rail"></div>
                  <div class="gvec-slider-fill" data-ref="sfxVolFill"></div>
                  <input type="range" min="0" max="100" step="1" class="gvec-slider" data-ref="sfxVolInput" aria-label="FX Volume" />
                </div>
                <span class="gvec-slider-val" data-ref="sfxVolVal">85%</span>
              </div>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Vehicle Engine Synth</div>
                <div class="gvec-row-desc">4-form turbine, prism chord, jet wind &amp; anti-gravity voices.</div>
              </div>
              <button type="button" class="gvec-toggle" data-toggle="engineHumEnabled">
                <span data-label>ON</span><span class="gvec-toggle-pip"></span>
              </button>
            </div>

            <div class="gvec-section-title">Soundtrack</div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Ambient Soundtrack</div>
                <div class="gvec-row-desc">5-track streaming adaptive score. Click track pill to cycle.</div>
              </div>
              <div style="display:inline-flex;align-items:center;gap:8px;flex-shrink:0;">
                <button type="button" class="gvec-icon-btn" data-action="cycle-track" data-ref="activeTrackPill" title="Click to cycle soundtrack theme" style="padding:4px 9px;font-size:9px;letter-spacing:0.12em;color:#ffd978;border-color:rgba(255,190,46,0.48);">&#9834; ARES PULSE</button>
                <button type="button" class="gvec-toggle" data-toggle="musicEnabled">
                  <span data-label>ON</span><span class="gvec-toggle-pip"></span>
                </button>
              </div>
            </div>
            <div class="gvec-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Soundtrack Theme</div>
                <div class="gvec-row-desc" data-ref="musicThemeDesc">${AUTO_MUSIC_DESC}</div>
              </div>
              <div class="gvec-seg-group gvec-settings-grid-6" data-seg="musicTheme">
                <button type="button" class="gvec-seg-btn" data-val="auto" style="padding:5px 4px;font-size:9.5px;text-align:center;">Auto</button>
                <button type="button" class="gvec-seg-btn" data-val="ares_pulse" style="padding:5px 4px;font-size:9.5px;text-align:center;">Ares</button>
                <button type="button" class="gvec-seg-btn" data-val="origami_horizon" style="padding:5px 4px;font-size:9.5px;text-align:center;">Origami</button>
                <button type="button" class="gvec-seg-btn" data-val="alabaster_sanctuary" style="padding:5px 4px;font-size:9.5px;text-align:center;">Alabaster</button>
                <button type="button" class="gvec-seg-btn" data-val="forge_overdrive" style="padding:5px 4px;font-size:9.5px;text-align:center;">Forge</button>
                <button type="button" class="gvec-seg-btn" data-val="ambient_grid" style="padding:5px 4px;font-size:9.5px;text-align:center;">Drift</button>
              </div>
            </div>
          </div>

          <!-- TAB 4: SYSTEM -->
          <div class="gvec-tab-panel hidden" data-settings-panel="system">
            <div class="gvec-section-title" style="margin-top:2px;">Quick Access</div>
            <div data-ref="settingsQuickAccess" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px;">
              <button type="button" class="gvec-btn gvec-btn-ghost" data-action="open-hangar" data-ref="openHangarBtn" style="align-items:flex-start;padding:10px 12px;border-color:rgba(46,230,255,0.52);color:#aef9ff;" title="Inspect all 16 Faction Vehicles in interactive 3D (I)">
                <span>&#9672; 3D VEHICLE HANGAR <span class="glow-kbd-hint">[I]</span></span>
                <span style="font-family:var(--font-sans);font-size:10px;font-weight:400;letter-spacing:0.01em;text-transform:none;color:var(--gvec-text-dim);">Inspect all 16 vehicles &amp; compare fleets</span>
              </button>
              <button type="button" class="gvec-btn gvec-btn-ghost" data-action="open-field-guide" data-ref="openFieldGuideBtn" style="align-items:flex-start;padding:10px 12px;border-color:rgba(36,255,158,0.48);color:#a6ffda;" title="Animated Field Manual &amp; Controls (H)">
                <span>FIELD GUIDE <span class="glow-kbd-hint">[H]</span></span>
                <span style="font-family:var(--font-sans);font-size:10px;font-weight:400;letter-spacing:0.01em;text-transform:none;color:var(--gvec-text-dim);">Controls, materials, forms &amp; codex</span>
              </button>
              <button type="button" class="gvec-btn gvec-btn-ghost" data-action="open-saves" data-ref="openSavesQuickBtn" style="align-items:flex-start;padding:10px 12px;border-color:rgba(44,246,255,0.44);color:#cefaff;" title="Grid Archives — Save &amp; Load (K)">
                <span>SAVES <span class="glow-kbd-hint">[K]</span></span>
                <span style="font-family:var(--font-sans);font-size:10px;font-weight:400;letter-spacing:0.01em;text-transform:none;color:var(--gvec-text-dim);">Manage Normal &amp; Rogue save slots</span>
              </button>
              <button type="button" class="gvec-btn gvec-btn-ghost" data-action="open-changelog" data-ref="openChangelogBtn" style="align-items:flex-start;padding:10px 12px;border-color:rgba(255,190,46,0.48);color:#ffe28a;" title="Release Notes — What's New">
                <span>RELEASE NOTES</span>
                <span style="font-family:var(--font-sans);font-size:10px;font-weight:400;letter-spacing:0.01em;text-transform:none;color:var(--gvec-text-dim);">See what&apos;s new in v${APP_VERSION}</span>
              </button>
            </div>

            <div class="gvec-section-title">Diagnostics &amp; Hints</div>
            <div class="gvec-row" data-ref="safeRespawnRow" style="display:none;">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Safe Respawn Anchor</div>
                <div class="gvec-row-desc">Recompile at nearest clear base &amp; purge heat (F11 &middot; unavailable in Rogue).</div>
              </div>
              <button type="button" class="gvec-icon-btn" data-action="safe-respawn" data-ref="safeRespawnBtn" style="border-color:rgba(36,255,158,0.52);color:#a6ffda;">SAFE RESPAWN <span class="glow-kbd-hint">[F11]</span></button>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">Spatial Onboarding Hints</div>
                <div class="gvec-row-desc">Reset completed contextual cues and replay from step 1.</div>
              </div>
              <button type="button" class="gvec-icon-btn" data-action="replay-onboarding">REPLAY HINTS</button>
            </div>
            <div class="gvec-row">
              <div class="gvec-row-meta">
                <div class="gvec-row-label">F3 Engine Telemetry</div>
                <div class="gvec-row-desc">Show live shader compile budget, draws, sectors &amp; actor stats.</div>
              </div>
              <button type="button" class="gvec-toggle" data-toggle="showTelemetry">
                <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
              </button>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid rgba(44,246,255,0.16);gap:8px;flex-shrink:0;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:nowrap;">
            <button type="button" class="gvec-btn gvec-btn-ghost" data-action="reset" style="padding:9px 11px;">Reset Defaults</button>
            <button type="button" class="gvec-btn gvec-btn-danger" data-action="return-title" data-ref="returnTitleBtn" style="display:none;padding:9px 11px;">Return to Title</button>
          </div>
          <button type="button" class="gvec-btn" data-action="close" style="min-width:138px;padding:9px 14px;">Resume <span class="glow-kbd-hint">[ESC]</span></button>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    this.scrollBodyEl = root.querySelector('[data-ref="settingsScrollBody"]');
    this.difficultyDescEl = root.querySelector('[data-ref="difficultyDesc"]');
    this.allegianceDescEl = root.querySelector('[data-ref="allegianceDesc"]');
    this.targetingDescEl = root.querySelector('[data-ref="targetingDesc"]');
    this.hudPresetDescEl = root.querySelector('[data-ref="hudPresetDesc"]');
    this.musicThemeDescEl = root.querySelector('[data-ref="musicThemeDesc"]');
    this.trackPillEl = root.querySelector('[data-ref="activeTrackPill"]');
    this.audioMuteBtnEl = root.querySelector('[data-ref="audioMuteBtn"]');
    this.returnTitleBtnEl = root.querySelector('[data-ref="returnTitleBtn"]');
    this.safeRespawnRowEl = root.querySelector('[data-ref="safeRespawnRow"]');
    this.volFillEl = root.querySelector('[data-ref="volFill"]');
    this.volValEl = root.querySelector('[data-ref="volVal"]');
    this.volInputEl = root.querySelector('[data-ref="volInput"]');
    this.musicVolFillEl = root.querySelector('[data-ref="musicVolFill"]');
    this.musicVolValEl = root.querySelector('[data-ref="musicVolVal"]');
    this.musicVolInputEl = root.querySelector('[data-ref="musicVolInput"]');
    this.sfxVolFillEl = root.querySelector('[data-ref="sfxVolFill"]');
    this.sfxVolValEl = root.querySelector('[data-ref="sfxVolVal"]');
    this.sfxVolInputEl = root.querySelector('[data-ref="sfxVolInput"]');
    this.shakeFillEl = root.querySelector('[data-ref="shakeFill"]');
    this.shakeValEl = root.querySelector('[data-ref="shakeVal"]');
    this.shakeInputEl = root.querySelector('[data-ref="shakeInput"]');

    root.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((btn) => {
      const tabId = btn.dataset['settingsTab'] as SettingsTabId | undefined;
      if (!tabId) return;
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.setActiveTab(tabId);
      });
    });

    this.bindAction('reset', () => this.store.resetDefaults(), this.callbacks.onUiInteract);
    this.bindAction('open-saves', () => this.callbacks.onOpenSaves?.(), this.callbacks.onUiInteract);
    this.bindAction('open-hangar', () => this.callbacks.onOpenHangar?.(), this.callbacks.onUiInteract);
    this.bindAction('open-field-guide', () => this.callbacks.onOpenFieldGuide?.(), this.callbacks.onUiInteract);
    this.bindAction('open-changelog', () => this.callbacks.onOpenChangelog?.(), this.callbacks.onUiInteract);
    this.bindAction('return-title', () => this.callbacks.onReturnToTitle?.(), this.callbacks.onUiInteract);
    this.bindAction('cycle-track', () => this.callbacks.onCycleMusicTheme?.(), this.callbacks.onUiInteract);
    this.bindAction('replay-onboarding', () => this.callbacks.onReplayOnboarding?.(), this.callbacks.onUiInteract);
    this.bindAction('safe-respawn', () => this.callbacks.onTriggerSafeRespawn?.(), this.callbacks.onUiInteract);
    this.bindAction(
      'toggle-audio-mute',
      () => {
        const cur = this.store.get().masterVolume;
        if (cur > 0.005) {
          this.lastNonZeroMasterVolume = cur;
          this.store.update({ masterVolume: 0 });
        } else {
          this.store.update({ masterVolume: Math.max(0.2, this.lastNonZeroMasterVolume) });
        }
      },
      this.callbacks.onUiInteract,
    );

    root.querySelectorAll<HTMLElement>('[data-seg]').forEach((group) => {
      const key = group.dataset['seg'] as
        | 'difficulty'
        | 'allegianceFaction'
        | 'targetingMode'
        | 'autoLockMode'
        | 'musicTheme'
        | 'hudPreset'
        | 'bloomPreset'
        | 'minimapOrientation'
        | 'touchControls';
      group.querySelectorAll<HTMLButtonElement>('[data-val]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onUiInteract?.();
          const val = btn.dataset['val'];
          if (key === 'difficulty' && val) {
            this.store.update({ difficulty: val as DifficultyId });
          } else if (key === 'allegianceFaction' && val) {
            if (this.isAllegianceLocked()) return;
            this.store.update({ allegianceFaction: val as FactionId });
          } else if (key === 'targetingMode' && val) {
            this.store.update({ targetingMode: val as TargetingMode });
          } else if (key === 'autoLockMode' && val) {
            this.store.update({ autoLockMode: val as AutoLockMode });
          } else if (key === 'musicTheme' && val) {
            this.store.update({ musicTheme: val as MusicThemeMode });
          } else if (key === 'hudPreset' && val) {
            this.store.update({ hudPreset: val as HudDensityPreset });
          } else if (key === 'bloomPreset' && val) {
            this.store.update({ bloomPreset: val as BloomPreset });
          } else if (key === 'minimapOrientation' && val) {
            this.store.update({ minimapOrientation: val as MinimapOrientation });
          } else if (key === 'touchControls' && val) {
            this.store.update({ touchControls: val as TouchControlsMode });
          }
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
      const key = btn.dataset['toggle'] as
        | 'musicEnabled'
        | 'engineHumEnabled'
        | 'invertLookY'
        | 'invertFlightPitch'
        | 'showMinimap'
        | 'showHints'
        | 'showTelemetry';
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        const cur = this.store.get()[key];
        this.store.update({ [key]: !cur });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-poi-toggle]').forEach((btn) => {
      const cat = btn.dataset['poiToggle'];
      if (!isPoiHudCategory(cat)) return;
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        const curPoi = this.store.get().poiHudMarkers;
        this.store.update({
          poiHudMarkers: {
            ...curPoi,
            [cat]: !curPoi[cat],
          },
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-poi-preset]').forEach((btn) => {
      const preset = btn.dataset['poiPreset'] as 'all_on' | 'defaults' | 'all_off' | undefined;
      if (!preset) return;
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.store.update({ poiHudMarkers: buildPoiPreset(preset) });
      });
    });

    const bindSlider = (
      el: HTMLInputElement | null,
      key: 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'cameraShake',
      fallbackPct: number,
    ): void => {
      el?.addEventListener('input', () => {
        const pct = Number(el.value ?? fallbackPct);
        this.store.update({ [key]: pct / 100 });
      });
    };
    bindSlider(this.volInputEl, 'masterVolume', 85);
    bindSlider(this.musicVolInputEl, 'musicVolume', 75);
    bindSlider(this.sfxVolInputEl, 'sfxVolume', 85);
    bindSlider(this.shakeInputEl, 'cameraShake', 100);
  }

  private syncControls(s: Readonly<GlowSettings>): void {
    const root = this.backdrop;
    if (!root) return;

    const diffPreset = getDifficultyPreset(s.difficulty);
    if (this.difficultyDescEl) {
      this.difficultyDescEl.textContent = `${diffPreset.label} (Tier ${diffPreset.tier}/5) · ${diffPreset.summary}`;
      this.difficultyDescEl.style.color = diffPreset.accentColor;
    }
    const facDef = FACTION_DEFINITIONS[s.allegianceFaction];
    const facIdent = FACTION_IDENTITIES[s.allegianceFaction];
    const allyId = getCoalitionAlly(s.allegianceFaction);
    const allyIdent = FACTION_IDENTITIES[allyId];
    const allyName = FACTION_DEFINITIONS[allyId].displayName.replace(/^The\s+/i, '').toUpperCase();
    const pitch = getFactionPitchCard(s.allegianceFaction);
    const allegianceLocked = this.isAllegianceLocked();
    if (this.allegianceDescEl) {
      const statusText = allegianceLocked
        ? `${facIdent.coalitionName} · LOCKED FOR RUN`
        : `${facIdent.coalitionName} · ALLY: ${allyIdent.glyph} ${allyName} · FRIENDLY FIRE BLOCKED`;
      const accent = allegianceLocked ? '#f5d061' : facDef.cssColor;
      const fleetLine = pitch.vehicles.map((v) => v.displayName.toUpperCase()).join(' · ');
      this.allegianceDescEl.style.borderLeftColor = accent;
      this.allegianceDescEl.style.color = '#d8f1ff';
      this.allegianceDescEl.innerHTML =
        `<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;margin-bottom:4px;">` +
        `<span style="font-family:var(--font-mono);font-size:9.2px;font-weight:700;letter-spacing:0.1em;color:${facDef.cssColor};">${pitch.glyph} ${facDef.displayName.toUpperCase()} · ${pitch.doctrineTitle}</span>` +
        `<span style="font-family:var(--font-mono);font-size:8.2px;font-weight:700;letter-spacing:0.08em;color:${accent};">${statusText}</span>` +
        `</div>` +
        `<div style="font-family:var(--font-sans);font-size:10.4px;color:rgba(220,242,255,0.9);margin-bottom:4px;">` +
        `<strong style="color:#ffffff;">${pitch.pitchSummary}</strong> ${pitch.combatStyleBlurb}</div>` +
        `<div style="font-family:var(--font-mono);font-size:8.2px;letter-spacing:0.05em;color:rgba(182,218,240,0.78);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">` +
        `<strong style="color:${facDef.cssColor};">FLEET:</strong> ${fleetLine}</div>`;
    }

    if (this.targetingDescEl) {
      this.targetingDescEl.textContent = TARGETING_DESCRIPTIONS[s.targetingMode];
    }
    if (this.hudPresetDescEl) {
      this.hudPresetDescEl.textContent = HUD_PRESET_DESCRIPTIONS[s.hudPreset];
    }
    if (this.musicThemeDescEl) {
      this.musicThemeDescEl.textContent =
        s.musicTheme === 'auto'
          ? AUTO_MUSIC_DESC
          : `Pinned Track: ${getMusicTrackMeta(s.musicTheme).label} — ${getMusicTrackMeta(s.musicTheme).subtitle}`;
    }
    if (this.trackPillEl) {
      const label =
        s.musicTheme === 'auto'
          ? this.activeTrackLabel
          : getMusicTrackMeta(s.musicTheme).label;
      this.trackPillEl.textContent = `\u266a ${label.toUpperCase()}`;
    }
    if (s.masterVolume > 0.005) {
      this.lastNonZeroMasterVolume = s.masterVolume;
    }
    if (this.audioMuteBtnEl) {
      const muted = s.masterVolume <= 0.005;
      this.audioMuteBtnEl.textContent = muted ? 'UNMUTE' : 'MUTE';
      this.audioMuteBtnEl.style.borderColor = muted ? '#ff4fa2' : '';
      this.audioMuteBtnEl.style.color = muted ? '#ffd8ea' : '';
    }
    if (this.returnTitleBtnEl) {
      this.returnTitleBtnEl.style.display = this.inActiveRun ? 'inline-flex' : 'none';
    }
    if (this.safeRespawnRowEl) {
      this.safeRespawnRowEl.style.display =
        this.inActiveRun && this.gameMode !== 'rogue' ? '' : 'none';
    }

    const syncSeg = (segKey: string, activeVal: string, tintAccent = false, locked = false): void => {
      root
        .querySelectorAll<HTMLButtonElement>(`[data-seg="${segKey}"] [data-val]`)
        .forEach((btn) => {
          const isActive = btn.dataset['val'] === activeVal;
          btn.classList.toggle('active', isActive);
          btn.disabled = locked;
          btn.style.cursor = locked ? 'not-allowed' : '';
          btn.style.opacity = locked && !isActive ? '0.42' : '';
          if (tintAccent) {
            const acc = btn.dataset['accent'] ?? '';
            btn.style.borderColor = isActive && acc ? acc : '';
            btn.style.color = isActive && acc ? '#ffffff' : acc || '';
            btn.style.boxShadow = isActive && acc ? `0 0 10px ${acc}55` : '';
          }
        });
    };
    syncSeg('difficulty', s.difficulty, true);
    syncSeg('allegianceFaction', s.allegianceFaction, true, allegianceLocked);
    syncSeg('targetingMode', s.targetingMode);
    syncSeg('autoLockMode', s.autoLockMode);
    syncSeg('musicTheme', s.musicTheme);
    syncSeg('hudPreset', s.hudPreset);
    syncSeg('bloomPreset', s.bloomPreset);
    syncSeg('minimapOrientation', s.minimapOrientation);
    syncSeg('touchControls', s.touchControls);

    const syncToggle = (key: keyof GlowSettings, on: boolean): void => {
      const btn = root.querySelector<HTMLButtonElement>(`[data-toggle="${key}"]`);
      if (!btn) return;
      btn.classList.toggle('on', on);
      const label = btn.querySelector('[data-label]');
      if (label) label.textContent = on ? 'ON' : 'OFF';
    };
    syncToggle('musicEnabled', s.musicEnabled);
    syncToggle('engineHumEnabled', s.engineHumEnabled);
    syncToggle('invertLookY', s.invertLookY);
    syncToggle('invertFlightPitch', s.invertFlightPitch);
    syncToggle('showMinimap', s.showMinimap);
    syncToggle('showHints', s.showHints);
    syncToggle('showTelemetry', s.showTelemetry);

    let allOn = true;
    let allOff = true;
    let isDefaults = true;
    for (const meta of POI_HUD_CATEGORY_META) {
      const on = Boolean(s.poiHudMarkers[meta.id]);
      if (!on) allOn = false;
      if (on) allOff = false;
      if (on !== DEFAULT_POI_HUD_SETTINGS[meta.id]) isDefaults = false;
      const btn = root.querySelector<HTMLButtonElement>(`[data-poi-toggle="${meta.id}"]`);
      if (!btn) continue;
      btn.classList.toggle('on', on);
      const label = btn.querySelector('[data-label]');
      if (label) label.textContent = on ? 'ON' : 'OFF';
    }
    root.querySelectorAll<HTMLButtonElement>('[data-poi-preset]').forEach((btn) => {
      const p = btn.dataset['poiPreset'];
      const active =
        (p === 'all_on' && allOn) ||
        (p === 'defaults' && isDefaults) ||
        (p === 'all_off' && allOff);
      btn.classList.toggle('active', active);
    });

    const syncSlider = (
      inputEl: HTMLInputElement | null,
      fillEl: HTMLDivElement | null,
      valEl: HTMLSpanElement | null,
      ratio: number,
    ): void => {
      const pct = Math.round(ratio * 100);
      if (inputEl) inputEl.value = String(pct);
      if (fillEl) fillEl.style.width = `${pct}%`;
      if (valEl) valEl.textContent = `${pct}%`;
    };
    syncSlider(this.volInputEl, this.volFillEl, this.volValEl, s.masterVolume);
    syncSlider(this.musicVolInputEl, this.musicVolFillEl, this.musicVolValEl, s.musicVolume);
    syncSlider(this.sfxVolInputEl, this.sfxVolFillEl, this.sfxVolValEl, s.sfxVolume);
    syncSlider(this.shakeInputEl, this.shakeFillEl, this.shakeValEl, s.cameraShake);
  }

  override dispose(): void {
    this.unsub();
    super.dispose();
  }
}
