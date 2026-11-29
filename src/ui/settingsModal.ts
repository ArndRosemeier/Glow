import type { GameMode } from '../player/types.ts';
import type {
  AutoLockMode,
  BloomPreset,
  GlowSettings,
  MinimapOrientation,
  SettingsStore,
  TargetingMode,
} from './settingsStore.ts';

export interface SettingsModalCallbacks {
  onClose?: () => void;
  onUiInteract?: () => void;
}

const TARGETING_DESCRIPTIONS: Record<TargetingMode, string> = {
  homing: 'Locked Energy Bolts curve smoothly in a glowing Tron arc toward the locked target.',
  predictive: 'Computes exact moving-target intercept lead & displays a holographic lead diamond.',
  manual: 'Pure free-aim straight to cursor reticle with zero lock-on assistance.',
};

/**
 * Vector-styled Settings Modal adhering strictly to the Glow Design Language
 * (chamfered obsidian glass, segmented pills, diamond sliders, geometric toggles — zero native controls).
 */
export class SettingsModal {
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly store: SettingsStore;
  private readonly callbacks: SettingsModalCallbacks;
  private _open = false;
  private gameMode: GameMode = 'sandbox';

  private targetingDescEl: HTMLDivElement | null = null;
  private sandboxUnlockDescEl: HTMLDivElement | null = null;
  private sandboxUnlockBtnEl: HTMLButtonElement | null = null;
  private volFillEl: HTMLDivElement | null = null;
  private volValEl: HTMLSpanElement | null = null;
  private volInputEl: HTMLInputElement | null = null;
  private shakeFillEl: HTMLDivElement | null = null;
  private shakeValEl: HTMLSpanElement | null = null;
  private shakeInputEl: HTMLInputElement | null = null;

  private readonly unsub: () => void;

  constructor(container: HTMLElement | null, store: SettingsStore, callbacks: SettingsModalCallbacks = {}) {
    this.store = store;
    this.callbacks = callbacks;

    if (typeof document !== 'undefined' && container) {
      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = 'settingsModal';
      backdrop.innerHTML = this.buildMarkup();
      container.appendChild(backdrop);
      this.backdrop = backdrop;
      this.bindEvents();
      this.syncControls(this.store.get());
    }

    this.unsub = this.store.subscribe((next) => this.syncControls(next));
  }

  get isOpen(): boolean {
    return this._open;
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    this.syncControls(this.store.get());
  }

  open(): void {
    this._open = true;
    this.syncControls(this.store.get());
    this.backdrop?.classList.remove('hidden');
  }

  close(): void {
    if (!this._open) return;
    this._open = false;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  toggle(): boolean {
    if (this._open) this.close();
    else this.open();
    return this._open;
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel" style="width:min(620px,92vw);max-height:90vh;display:flex;flex-direction:column;padding:16px 24px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;flex-shrink:0;">
          <div>
            <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.26em;text-shadow:0 0 18px rgba(44,246,255,0.45);">SYSTEM SETTINGS</div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.18em;color:var(--gvec-text-dim);margin-top:1px;">VECTOR FIRE-CONTROL · AUDIO · DISPLAY</div>
          </div>
          <button type="button" class="gvec-icon-btn" data-action="close">ESC ✕</button>
        </div>

        <div style="flex:1;min-height:0;overflow-y:auto;padding-right:6px;">
        <div class="gvec-section-title">Targeting &amp; Fire Control</div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Targeting Mode</div>
            <div class="gvec-row-desc" data-ref="targetingDesc"></div>
          </div>
          <div class="gvec-seg-group" data-seg="targetingMode">
            <button type="button" class="gvec-seg-btn" data-val="homing">Homing Arc</button>
            <button type="button" class="gvec-seg-btn" data-val="predictive">Intercept Lead</button>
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

        <div class="gvec-section-title">Morphing &amp; Sandbox Progression</div>
        <div class="gvec-row" data-ref="sandboxUnlockRow">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Unlock All Morph Forms (Sandbox)</div>
            <div class="gvec-row-desc" data-ref="sandboxUnlockDesc">Instantly unlock all 4 autonomous morph forms in Sandbox without hunting Relics or Vaults.</div>
          </div>
          <button type="button" class="gvec-toggle" data-toggle="sandboxUnlockAllForms" data-ref="sandboxUnlockBtn">
            <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
          </button>
        </div>

        <div class="gvec-section-title">Audio &amp; Synth</div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Master Volume</div>
            <div class="gvec-row-desc">Controls SFX, ambient soundtrack, and turbine synth output.</div>
          </div>
          <div class="gvec-slider-wrap">
            <div class="gvec-slider-track">
              <div class="gvec-slider-rail"></div>
              <div class="gvec-slider-fill" data-ref="volFill"></div>
              <input type="range" min="0" max="100" step="1" class="gvec-slider" data-ref="volInput" aria-label="Master Volume" />
            </div>
            <span class="gvec-slider-val" data-ref="volVal">85%</span>
          </div>
        </div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Ambient Soundtrack</div>
            <div class="gvec-row-desc">Streaming dark-synth grid soundscape.</div>
          </div>
          <button type="button" class="gvec-toggle" data-toggle="musicEnabled">
            <span data-label>ON</span><span class="gvec-toggle-pip"></span>
          </button>
        </div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Cycle Engine Hum</div>
            <div class="gvec-row-desc">Velocity-reactive dual-oscillator harmonic hum.</div>
          </div>
          <button type="button" class="gvec-toggle" data-toggle="engineHumEnabled">
            <span data-label>ON</span><span class="gvec-toggle-pip"></span>
          </button>
        </div>

        <div class="gvec-section-title">Display &amp; Camera</div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">HDR Bloom</div>
            <div class="gvec-row-desc">Scales selective neon edge &amp; energy bloom live (0 shader compiles).</div>
          </div>
          <div class="gvec-seg-group" data-seg="bloomPreset">
            <button type="button" class="gvec-seg-btn" data-val="low">Low</button>
            <button type="button" class="gvec-seg-btn" data-val="medium">Med</button>
            <button type="button" class="gvec-seg-btn" data-val="high">High</button>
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
            <div class="gvec-row-label">Invert Orbit Y</div>
            <div class="gvec-row-desc">Inverts vertical pitch during mouse-look / right-drag orbit.</div>
          </div>
          <button type="button" class="gvec-toggle" data-toggle="invertLookY">
            <span data-label>OFF</span><span class="gvec-toggle-pip"></span>
          </button>
        </div>
        <div class="gvec-row">
          <div class="gvec-row-meta">
            <div class="gvec-row-label">Tactical Minimap</div>
            <div class="gvec-row-desc">Show bottom-right radar (click or press M for full World Map).</div>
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
            <div class="gvec-row-desc">Show compact control strip at bottom-left (hotkey H).</div>
          </div>
          <button type="button" class="gvec-toggle" data-toggle="showHints">
            <span data-label>ON</span><span class="gvec-toggle-pip"></span>
          </button>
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

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid rgba(44,246,255,0.16);gap:12px;flex-shrink:0;">
          <button type="button" class="gvec-btn gvec-btn-ghost" data-action="reset">Reset Defaults</button>
          <button type="button" class="gvec-btn" data-action="close" style="min-width:168px;">Resume [ESC]</button>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

    this.targetingDescEl = root.querySelector('[data-ref="targetingDesc"]');
    this.sandboxUnlockDescEl = root.querySelector('[data-ref="sandboxUnlockDesc"]');
    this.sandboxUnlockBtnEl = root.querySelector('[data-ref="sandboxUnlockBtn"]');
    this.volFillEl = root.querySelector('[data-ref="volFill"]');
    this.volValEl = root.querySelector('[data-ref="volVal"]');
    this.volInputEl = root.querySelector('[data-ref="volInput"]');
    this.shakeFillEl = root.querySelector('[data-ref="shakeFill"]');
    this.shakeValEl = root.querySelector('[data-ref="shakeVal"]');
    this.shakeInputEl = root.querySelector('[data-ref="shakeInput"]');

    // Clicking outside panel closes modal cleanly
    root.addEventListener('click', (e) => {
      if (e.target === root) {
        this.close();
      }
    });

    root.querySelectorAll<HTMLButtonElement>('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.close();
      });
    });

    root.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.store.resetDefaults();
    });

    root.querySelectorAll<HTMLElement>('[data-seg]').forEach((group) => {
      const key = group.dataset['seg'] as
        | 'targetingMode'
        | 'autoLockMode'
        | 'bloomPreset'
        | 'minimapOrientation';
      group.querySelectorAll<HTMLButtonElement>('[data-val]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onUiInteract?.();
          const val = btn.dataset['val'];
          if (key === 'targetingMode' && val) {
            this.store.update({ targetingMode: val as TargetingMode });
          } else if (key === 'autoLockMode' && val) {
            this.store.update({ autoLockMode: val as AutoLockMode });
          } else if (key === 'bloomPreset' && val) {
            this.store.update({ bloomPreset: val as BloomPreset });
          } else if (key === 'minimapOrientation' && val) {
            this.store.update({ minimapOrientation: val as MinimapOrientation });
          }
        });
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
      const key = btn.dataset['toggle'] as
        | 'musicEnabled'
        | 'engineHumEnabled'
        | 'invertLookY'
        | 'showMinimap'
        | 'showHints'
        | 'showTelemetry'
        | 'sandboxUnlockAllForms';
      btn.addEventListener('click', () => {
        if (key === 'sandboxUnlockAllForms' && this.gameMode !== 'sandbox') {
          return;
        }
        this.callbacks.onUiInteract?.();
        const cur = this.store.get()[key];
        this.store.update({ [key]: !cur });
      });
    });

    this.volInputEl?.addEventListener('input', () => {
      const pct = Number(this.volInputEl?.value ?? 85);
      this.store.update({ masterVolume: pct / 100 });
    });

    this.shakeInputEl?.addEventListener('input', () => {
      const pct = Number(this.shakeInputEl?.value ?? 100);
      this.store.update({ cameraShake: pct / 100 });
    });
  }

  private syncControls(s: Readonly<GlowSettings>): void {
    const root = this.backdrop;
    if (!root) return;

    if (this.targetingDescEl) {
      this.targetingDescEl.textContent = TARGETING_DESCRIPTIONS[s.targetingMode];
    }

    const syncSeg = (segKey: string, activeVal: string): void => {
      root
        .querySelectorAll<HTMLButtonElement>(`[data-seg="${segKey}"] [data-val]`)
        .forEach((btn) => {
          btn.classList.toggle('active', btn.dataset['val'] === activeVal);
        });
    };
    syncSeg('targetingMode', s.targetingMode);
    syncSeg('autoLockMode', s.autoLockMode);
    syncSeg('bloomPreset', s.bloomPreset);
    syncSeg('minimapOrientation', s.minimapOrientation);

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
    syncToggle('showMinimap', s.showMinimap);
    syncToggle('showHints', s.showHints);
    syncToggle('showTelemetry', s.showTelemetry);

    const isSandbox = this.gameMode === 'sandbox';
    if (this.sandboxUnlockBtnEl) {
      this.sandboxUnlockBtnEl.disabled = !isSandbox;
      this.sandboxUnlockBtnEl.classList.toggle('on', isSandbox && s.sandboxUnlockAllForms);
      this.sandboxUnlockBtnEl.style.opacity = isSandbox ? '' : '0.45';
      this.sandboxUnlockBtnEl.style.cursor = isSandbox ? '' : 'not-allowed';
      const label = this.sandboxUnlockBtnEl.querySelector('[data-label]');
      if (label) {
        label.textContent = isSandbox ? (s.sandboxUnlockAllForms ? 'ON' : 'OFF') : 'ROGUE';
      }
    }
    if (this.sandboxUnlockDescEl) {
      this.sandboxUnlockDescEl.textContent = isSandbox
        ? 'Instantly unlock all 4 autonomous morph forms in Sandbox without hunting Relics or Vaults.'
        : 'ROGUE MODE REQUIRES EARNED UNLOCKS — absorb Relic Shrines, raid Vaults, or ally with factions.';
      this.sandboxUnlockDescEl.style.color = isSandbox ? '' : '#ff6b9a';
    }

    const volPct = Math.round(s.masterVolume * 100);
    if (this.volInputEl) this.volInputEl.value = String(volPct);
    if (this.volFillEl) this.volFillEl.style.width = `${volPct}%`;
    if (this.volValEl) this.volValEl.textContent = `${volPct}%`;

    const shakePct = Math.round(s.cameraShake * 100);
    if (this.shakeInputEl) this.shakeInputEl.value = String(shakePct);
    if (this.shakeFillEl) this.shakeFillEl.style.width = `${shakePct}%`;
    if (this.shakeValEl) this.shakeValEl.textContent = `${shakePct}%`;
  }

  dispose(): void {
    this.unsub();
    this.backdrop?.remove();
  }
}
