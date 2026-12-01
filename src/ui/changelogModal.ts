import { APP_VERSION, CHANGELOG, type ChangelogEntry } from '../version.ts';
import { BaseModal } from './baseModal.ts';

export interface ChangelogModalCallbacks {
  onClose?: () => void;
  onUiInteract?: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderEntryMarkup(entry: ChangelogEntry, isLatest: boolean): string {
  const latestBadge = isLatest
    ? '<span class="gvec-badge gvec-badge-latest">LATEST</span>'
    : '';
  const items = entry.highlights
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');

  return /* html */ `
    <article class="gvec-changelog-entry${isLatest ? ' latest' : ''}">
      <div class="gvec-changelog-head">
        <div class="gvec-changelog-ver-wrap">
          <span class="gvec-badge">v${escapeHtml(entry.version)}</span>
          ${latestBadge}
          <span class="gvec-changelog-title">${escapeHtml(entry.title)}</span>
        </div>
        <span class="gvec-changelog-date">${escapeHtml(entry.date)}</span>
      </div>
      <ul class="gvec-changelog-list">
        ${items}
      </ul>
    </article>
  `;
}

/**
 * Vector-styled "What's New" Changelog Modal adhering strictly to the Glow Design Language
 * (chamfered obsidian glass, hairline cyan/amber accents, custom vector scrollbar).
 */
export class ChangelogModal extends BaseModal {
  constructor(container: HTMLElement | null, callbacks: ChangelogModalCallbacks = {}) {
    super();
    this.mountModal(container, {
      ref: 'changelogModal',
      markup: this.buildMarkup(),
      bindCloseButtons: true,
      onClose: callbacks.onClose,
      onUiInteract: callbacks.onUiInteract,
    });
  }

  private buildMarkup(): string {
    const entriesHtml = CHANGELOG.map((entry, idx) =>
      renderEntryMarkup(entry, idx === 0),
    ).join('');

    return /* html */ `
      <div class="gvec-panel" style="width:min(640px,92vw);max-height:86vh;display:flex;flex-direction:column;padding:20px 26px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;flex-shrink:0;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="font-family:var(--font-sans);font-size:18px;font-weight:700;letter-spacing:0.24em;text-shadow:0 0 18px rgba(44,246,255,0.45);">WHAT&apos;S NEW</div>
              <span class="gvec-badge gvec-badge-latest">v${escapeHtml(APP_VERSION)}</span>
            </div>
            <div style="font-family:var(--font-mono);font-size:9.5px;letter-spacing:0.18em;color:var(--gvec-text-dim);margin-top:2px;">RELEASE CHANGELOG · NEWEST TO v0.001</div>
          </div>
          <button type="button" class="gvec-icon-btn" data-action="close">ESC &#10005;</button>
        </div>

        <div class="gvec-scroll" style="flex:1;overflow-y:auto;padding-right:6px;">
          ${entriesHtml}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding-top:10px;border-top:1px solid rgba(44,246,255,0.16);flex-shrink:0;">
          <span style="font-family:var(--font-mono);font-size:10px;letter-spacing:0.14em;color:var(--gvec-text-dim);">GLOW ENGINE · BUILD v${escapeHtml(APP_VERSION)}</span>
          <button type="button" class="gvec-btn" data-action="close" style="min-width:152px;">Close [ESC]</button>
        </div>
      </div>
    `;
  }
}
