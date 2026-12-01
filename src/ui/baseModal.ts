import { injectStyleOnce } from './designTokens.ts';

export interface BaseModalOverlayOptions {
  /** `data-ref` attribute assigned to the `.gvec-backdrop` root element. */
  ref: string;
  /** Inner HTML markup placed inside the `.gvec-backdrop` container. */
  markup: string;
  /** Optional accessible dialog label; when supplied, sets `role="dialog"`, `aria-modal="true"`, and `aria-label`. */
  ariaLabel?: string;
  /** Optional `[styleId, cssText]` stylesheets injected once before mounting. */
  styles?: readonly (readonly [string, string])[];
  /** Invoked whenever the modal transitions from open to closed. */
  onClose?: () => void;
  /** Invoked before closing (only when currently open) for modal-specific teardown (timers, drag state, loops). */
  onBeforeClose?: () => void;
  /** Invoked when a built-in close control (or backdrop when `interactOnBackdropClick` is true) is activated. */
  onUiInteract?: () => void;
  /** Close automatically when clicking directly on the backdrop element (default: `true`). */
  closeOnBackdropClick?: boolean;
  /** Call `onUiInteract` when closing via direct backdrop click (default: `false`). */
  interactOnBackdropClick?: boolean;
  /** Automatically bind click handlers on all `[data-action="close"]` buttons inside the modal (default: `false`). */
  bindCloseButtons?: boolean;
}

/**
 * Shared modal visibility, backdrop mounting, and close-interaction controller used across
 * Glow's chamfered vector modals. Preserves exact `.gvec-backdrop.hidden` DOM structure and
 * remains a safe no-op in headless Node environments (`container === null` or no `document`).
 */
export class BaseModalOverlay {
  readonly backdrop: HTMLDivElement | null = null;
  private readonly options: BaseModalOverlayOptions;
  private _open = false;

  constructor(container: HTMLElement | null, options: BaseModalOverlayOptions) {
    this.options = options;

    if (typeof document !== 'undefined' && container) {
      if (options.styles) {
        for (const [styleId, cssText] of options.styles) {
          injectStyleOnce(styleId, cssText);
        }
      }

      const backdrop = document.createElement('div');
      backdrop.className = 'gvec-backdrop hidden';
      backdrop.dataset['ref'] = options.ref;
      if (options.ariaLabel) {
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-label', options.ariaLabel);
      }
      backdrop.innerHTML = options.markup;
      container.appendChild(backdrop);
      this.backdrop = backdrop;

      if (options.closeOnBackdropClick !== false && typeof backdrop.addEventListener === 'function') {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) {
            if (this.options.interactOnBackdropClick) {
              this.options.onUiInteract?.();
            }
            this.close();
          }
        });
      }

      if (options.bindCloseButtons && typeof backdrop.querySelectorAll === 'function') {
        for (const btn of backdrop.querySelectorAll<HTMLButtonElement>('[data-action="close"]')) {
          btn.addEventListener('click', () => {
            this.options.onUiInteract?.();
            this.close();
          });
        }
      }
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  open(): void {
    this._open = true;
    this.backdrop?.classList.remove('hidden');
  }

  close(): boolean {
    if (!this._open) return false;
    this._open = false;
    this.options.onBeforeClose?.();
    this.backdrop?.classList.add('hidden');
    this.options.onClose?.();
    return true;
  }

  toggle(): boolean {
    if (this._open) this.close();
    else this.open();
    return this._open;
  }

  dispose(): void {
    this._open = false;
    this.backdrop?.remove();
  }
}

/**
 * Abstract base class for standard Glow modals exposing `isOpen`, `open()`, `close()`, `toggle()`,
 * and `dispose()` via `BaseModalOverlay`, eliminating per-modal boilerplate across the UI layer.
 */
export abstract class BaseModal {
  protected backdrop: HTMLDivElement | null = null;
  private modalOverlay: BaseModalOverlay | null = null;

  protected mountModal(
    container: HTMLElement | null,
    options: BaseModalOverlayOptions,
  ): HTMLDivElement | null {
    this.modalOverlay = new BaseModalOverlay(container, {
      ...options,
      onBeforeClose: () => {
        options.onBeforeClose?.();
        this.onBeforeClose();
      },
    });
    this.backdrop = this.modalOverlay.backdrop;
    return this.backdrop;
  }

  protected bindAction(action: string, handler: () => void, onUiInteract?: () => void): void {
    this.backdrop
      ?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
      ?.addEventListener('click', () => {
        onUiInteract?.();
        handler();
      });
  }

  protected onBeforeClose(): void {
    // Optional subclass teardown hook before hiding backdrop.
  }

  get isOpen(): boolean {
    return this.modalOverlay?.isOpen ?? false;
  }

  open(): void {
    this.modalOverlay?.open();
  }

  close(): void {
    this.modalOverlay?.close();
  }

  toggle(): boolean {
    if (this.isOpen) this.close();
    else this.open();
    return this.isOpen;
  }

  dispose(): void {
    this.modalOverlay?.dispose();
  }
}
