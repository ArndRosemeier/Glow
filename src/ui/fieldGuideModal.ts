import {
  GLOW_DESIGN_SYSTEM_CSS,
  GLOW_DESIGN_SYSTEM_STYLE_ID,
  injectStyleOnce,
} from './designTokens.ts';

export interface FieldGuideModalCallbacks {
  onClose?: () => void;
  onReplayOnboarding?: () => void;
  onUiInteract?: () => void;
}

const FIELD_GUIDE_STYLE_ID = 'glow-field-guide-modal-styles';

const FIELD_GUIDE_CSS = /* css */ `
.gvec-fg-panel {
  width: min(920px, 94vw);
  max-height: min(640px, 90vh);
  display: flex;
  flex-direction: column;
  padding: 16px 22px;
}

.gvec-fg-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-fg-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.gvec-fg-title {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.24em;
  text-shadow: 0 0 18px rgba(44, 246, 255, 0.45);
}

.gvec-fg-sub {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--gvec-text-dim);
  margin-top: 2px;
}

.gvec-fg-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 6px 4px 0;
}

.gvec-fg-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: start;
}

@media (max-width: 780px) {
  .gvec-fg-grid {
    grid-template-columns: 1fr;
  }
}

.gvec-fg-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.gvec-fg-col .gvec-section-title {
  margin: 4px 0 3px;
}

.gvec-fg-col .gvec-section-title:first-child {
  margin-top: 0;
}

.gvec-fg-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Color-coded Vector Swatch Cards for Physical Material Rules */
.gvec-fg-mat-card {
  display: grid;
  grid-template-columns: 38px 1fr;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  background: rgba(6, 14, 28, 0.78);
  border: 1px solid var(--mat-border, rgba(44, 246, 255, 0.34));
  clip-path: var(--gvec-chamfer-sm);
  box-shadow: inset 0 0 14px var(--mat-glow, rgba(44, 246, 255, 0.06));
}

.gvec-fg-swatch {
  width: 38px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(3, 8, 18, 0.9);
  border: 1px solid var(--mat-border, rgba(44, 246, 255, 0.45));
  clip-path: var(--gvec-chamfer-sm);
  flex-shrink: 0;
}

.gvec-fg-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--mat-accent, var(--gvec-text));
}

.gvec-fg-card-tag {
  font-size: 8.5px;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
}

.gvec-fg-card-desc {
  margin-top: 2px;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 11px;
  line-height: 1.32;
  color: rgba(218, 238, 252, 0.88);
}

/* Morphing Form Cards */
.gvec-fg-form-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 10px;
  background: rgba(6, 14, 28, 0.74);
  border: 1px solid rgba(148, 200, 232, 0.2);
  border-left: 2px solid var(--form-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-slot-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 22px;
  padding: 0 5px;
  background: rgba(8, 22, 38, 0.92);
  border: 1px solid var(--form-accent, var(--gvec-cyan));
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  color: var(--form-accent, var(--gvec-cyan));
  flex-shrink: 0;
}

.gvec-fg-form-meta {
  min-width: 0;
}

.gvec-fg-form-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.13em;
  color: var(--gvec-text);
}

.gvec-fg-form-desc {
  margin-top: 1px;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--gvec-text-dim);
}

/* Living World & Direct Sync Rows */
.gvec-fg-sync-card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(6, 14, 28, 0.74);
  border: 1px solid rgba(44, 246, 255, 0.2);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-fg-sync-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 40px;
  padding: 2px 6px;
  background: rgba(44, 246, 255, 0.12);
  border: 1px solid rgba(44, 246, 255, 0.45);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--gvec-cyan);
  text-transform: uppercase;
  flex-shrink: 0;
  margin-top: 1px;
}

.gvec-fg-sync-badge.rift {
  background: rgba(255, 190, 46, 0.14);
  border-color: rgba(255, 190, 46, 0.52);
  color: #ffd978;
}

.gvec-fg-sync-text {
  font-size: 10.8px;
  line-height: 1.34;
  color: rgba(218, 238, 252, 0.9);
}

.gvec-fg-sync-text strong {
  color: #ffffff;
  font-weight: 600;
}

/* Keybind Quick Reference Grid */
.gvec-fg-keys-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px 8px;
}

.gvec-fg-key-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 8px;
  background: rgba(6, 14, 28, 0.68);
  border: 1px solid rgba(148, 200, 232, 0.14);
  clip-path: var(--gvec-chamfer-sm);
  min-width: 0;
}

.gvec-fg-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 6px;
  background: rgba(44, 246, 255, 0.12);
  border: 1px solid rgba(44, 246, 255, 0.45);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--gvec-cyan);
  white-space: nowrap;
  flex-shrink: 0;
}

.gvec-fg-key-label {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.2px;
  color: var(--gvec-text-dim);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gvec-fg-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(44, 246, 255, 0.16);
  flex-shrink: 0;
}

.gvec-fg-footer .gvec-btn {
  padding: 9px 16px;
}
`;

/**
 * Vector-styled Field Guide Modal (`[H]`) adhering strictly to the Glow Design Language.
 * Fits cleanly inside 1280x720 with pinned header/footer and zero native browser controls.
 * Safe no-op in headless Node environments without `document`.
 */
export class FieldGuideModal {
  private readonly backdrop: HTMLDivElement | null = null;
  private readonly callbacks: FieldGuideModalCallbacks;
  private _open = false;

  constructor(container: HTMLElement | null, callbacks: FieldGuideModalCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document !== 'undefined' && container) {
      injectStyleOnce(GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS);
      injectStyleOnce(FIELD_GUIDE_STYLE_ID, FIELD_GUIDE_CSS);

      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = 'fieldGuideModal';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-label', 'Glow Field Guide');
      backdrop.innerHTML = this.buildMarkup();
      container.appendChild(backdrop);
      this.backdrop = backdrop;
      this.bindEvents();
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  open(): void {
    this._open = true;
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

  /**
   * Triggers the replay onboarding callback cleanly (used by the footer button and programmatic hooks).
   */
  triggerReplayOnboarding(): void {
    this.callbacks.onUiInteract?.();
    this.callbacks.onReplayOnboarding?.();
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-fg-panel">
        <div class="gvec-fg-header">
          <div>
            <div class="gvec-fg-title-row">
              <div class="gvec-fg-title">FIELD GUIDE</div>
              <span class="gvec-badge">[H]</span>
            </div>
            <div class="gvec-fg-sub">PHYSICAL MATERIAL RULES · MORPH FORMS · LIVING WORLD · CONTROLS</div>
          </div>
          <button type="button" class="gvec-icon-btn" data-action="close">H / ESC &#10005;</button>
        </div>

        <div class="gvec-scroll gvec-fg-body">
          <div class="gvec-fg-grid">
            <div class="gvec-fg-col">
              <div class="gvec-section-title">Three Physical Material Rules</div>
              <div class="gvec-fg-stack">
                <div class="gvec-fg-mat-card" style="--mat-accent:#2cf6ff;--mat-border:rgba(44,246,255,0.48);--mat-glow:rgba(44,246,255,0.09);">
                  <div class="gvec-fg-swatch" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                      <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="rgba(6,16,30,0.95)" stroke="#2cf6ff" stroke-width="1.6"/>
                      <polyline points="3,7 12,12 21,7" stroke="#2cf6ff" stroke-width="1.2" opacity="0.8"/>
                      <line x1="12" y1="12" x2="12" y2="22" stroke="#2cf6ff" stroke-width="1.2" opacity="0.8"/>
                    </svg>
                  </div>
                  <div>
                    <div class="gvec-fg-card-title">OBSIDIAN <span class="gvec-fg-card-tag">#2CF6FF EDGE</span></div>
                    <div class="gvec-fg-card-desc">Destructible architecture &amp; multi-pillar collapse cascades.</div>
                  </div>
                </div>

                <div class="gvec-fg-mat-card" style="--mat-accent:#e8f7ff;--mat-border:rgba(232,247,255,0.52);--mat-glow:rgba(232,247,255,0.09);">
                  <div class="gvec-fg-swatch" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                      <polygon points="5,4 19,4 15,20 3,20" fill="rgba(232,247,255,0.16)" stroke="#e8f7ff" stroke-width="1.5"/>
                      <polyline points="4,15 11,10 20,16" stroke="#2cf6ff" stroke-width="1.5" stroke-linecap="square"/>
                      <circle cx="11" cy="10" r="2" fill="#ffffff"/>
                    </svg>
                  </div>
                  <div>
                    <div class="gvec-fg-card-title">CHROME MIRROR <span class="gvec-fg-card-tag">#E8F7FF SHEEN</span></div>
                    <div class="gvec-fg-card-desc">Optical reflector; bounces Energy Bolts &amp; Beam Cutters (+25% bank-shot damage).</div>
                  </div>
                </div>

                <div class="gvec-fg-mat-card" style="--mat-accent:#24ff9e;--mat-border:rgba(36,255,158,0.52);--mat-glow:rgba(36,255,158,0.1);">
                  <div class="gvec-fg-swatch" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                      <polygon points="12,2 20,6.5 20,17.5 12,22 4,17.5 4,6.5" fill="rgba(36,255,158,0.14)" stroke="#24ff9e" stroke-width="1.6"/>
                      <polygon points="12,6.5 16.5,9.2 16.5,14.8 12,17.5 7.5,14.8 7.5,9.2" fill="none" stroke="#24ff9e" stroke-width="1.2" opacity="0.85"/>
                      <circle cx="12" cy="12" r="1.8" fill="#24ff9e"/>
                    </svg>
                  </div>
                  <div>
                    <div class="gvec-fg-card-title">EMERALD ELASTIC <span class="gvec-fg-card-tag">#24FF9E HEX</span></div>
                    <div class="gvec-fg-card-desc">Kinetic repulse membrane; slams fling you to 100+ m/s overspeed at zero Energy cost.</div>
                  </div>
                </div>
              </div>

              <div class="gvec-section-title">Four Morphing Forms (1–4)</div>
              <div class="gvec-fg-stack">
                <div class="gvec-fg-form-card" style="--form-accent:#2cf6ff;">
                  <span class="gvec-fg-slot-badge">[1]</span>
                  <div class="gvec-fg-form-meta">
                    <div class="gvec-fg-form-name">VECTOR CYCLE</div>
                    <div class="gvec-fg-form-desc">Ground/ramp carving + Energy Bolt</div>
                  </div>
                </div>

                <div class="gvec-fg-form-card" style="--form-accent:#24ff9e;">
                  <span class="gvec-fg-slot-badge">[2]</span>
                  <div class="gvec-fg-form-meta">
                    <div class="gvec-fg-form-name">HOVER-PRISM</div>
                    <div class="gvec-fg-form-desc">6-DOF hover (SPACE/C) + Mirror-bouncing Beam Cutter</div>
                  </div>
                </div>

                <div class="gvec-fg-form-card" style="--form-accent:#ffbe2e;">
                  <span class="gvec-fg-slot-badge">[3]</span>
                  <div class="gvec-fg-form-meta">
                    <div class="gvec-fg-form-name">DELTA WING</div>
                    <div class="gvec-fg-form-desc">3D flight (42–92 m/s) + 3-target Shatter Salvo</div>
                  </div>
                </div>

                <div class="gvec-fg-form-card" style="--form-accent:#ff3ea5;">
                  <span class="gvec-fg-slot-badge">[4]</span>
                  <div class="gvec-fg-form-meta">
                    <div class="gvec-fg-form-name">SIEGE TANK</div>
                    <div class="gvec-fg-form-desc">Low-hover armored tank (50% armor) + Slewing 16m Seismic Cannon</div>
                  </div>
                </div>
              </div>
            </div>

            <div class="gvec-fg-col">
              <div class="gvec-section-title">Living World &amp; [E] Direct Sync</div>
              <div class="gvec-fg-stack">
                <div class="gvec-fg-sync-card">
                  <span class="gvec-fg-sync-badge">[E]</span>
                  <div class="gvec-fg-sync-text">Near <strong>Builders</strong> = Overcharge (3&times; Grand Plan speed + peaceful standing)</div>
                </div>
                <div class="gvec-fg-sync-card">
                  <span class="gvec-fg-sync-badge">[E]</span>
                  <div class="gvec-fg-sync-text">Near <strong>Friendly Actors</strong> = Handshake Ping (reveals nearby Shrines/Vaults on Map)</div>
                </div>
                <div class="gvec-fg-sync-card">
                  <span class="gvec-fg-sync-badge">[E]</span>
                  <div class="gvec-fg-sync-text">At <strong>Relay Gates</strong> = Recharge Energy/Integrity &amp; accept <strong>Faction Signals</strong></div>
                </div>
                <div class="gvec-fg-sync-card">
                  <span class="gvec-fg-sync-badge rift">RIFT</span>
                  <div class="gvec-fg-sync-text"><strong>Rifts</strong> = Rising updraft plumes warn ahead; abyss floor deforms &amp; jets you skyward!</div>
                </div>
              </div>

              <div class="gvec-section-title">Keybinds Quick Reference</div>
              <div class="gvec-fg-keys-grid">
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">WASD</span><span class="gvec-fg-key-label">Drive / Steer / Strafe</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">RMB</span><span class="gvec-fg-key-label">Mouse Steer (+Fly Pitch)</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">MMB</span><span class="gvec-fg-key-label">Free Mouse Look</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SHIFT</span><span class="gvec-fg-key-label">Overdrive Boost</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SPACE/C</span><span class="gvec-fg-key-label">Ascend / Descend</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">LMB</span><span class="gvec-fg-key-label">Fire Active Weapon</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">TAB/Q</span><span class="gvec-fg-key-label">Lock / Cycle Target</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">1–4</span><span class="gvec-fg-key-label">Morph Active Form</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">E / J</span><span class="gvec-fg-key-label">Sync / Faction Signals</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">P / M</span><span class="gvec-fg-key-label">Multiplayer / World Map</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">H / ESC</span><span class="gvec-fg-key-label">Field Guide / Settings</span></div>
                <div class="gvec-fg-key-row"><span class="gvec-fg-kbd">SCROLL</span><span class="gvec-fg-key-label">Camera Zoom 1P&#8596;3P</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="gvec-fg-footer">
          <button type="button" class="gvec-btn gvec-btn-ghost" data-action="replay-onboarding">Replay Onboarding Hints</button>
          <button type="button" class="gvec-btn" data-action="close" style="min-width:168px;">Close [H / ESC]</button>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    const root = this.backdrop;
    if (!root) return;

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

    root
      .querySelector<HTMLButtonElement>('[data-action="replay-onboarding"]')
      ?.addEventListener('click', () => {
        this.triggerReplayOnboarding();
      });
  }

  dispose(): void {
    this.backdrop?.remove();
  }
}
