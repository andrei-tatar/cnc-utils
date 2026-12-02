import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppNotice, appNotices$ } from '../notices';
import { AppError, appErrors$ } from '../pipeline/errors';

type Toast = AppError & { id: number; count: number; timer?: number };
type Notice = { key: string; text: string; working: boolean; timer?: number };

/** How long a toast stays up (ms), from its last repeat. */
const SHOW_FOR = 10_000;
/** How long a notice does (ms), once what it's about is done. */
const SHOW_NOTICE_FOR = 4_000;
/** At most this many at once; older ones give way. */
const MAX_TOASTS = 3;
/** Long enough for a screen reader to notice the live text was cleared. */
const ANNOUNCE_AFTER = 100;

/**
 * "Something went wrong" toasts for errors reported anywhere (see
 * reportError): what was being done and what went wrong, a repeat of the
 * same one counted on it rather than stacked. Short notices (see showNotice)
 * show in the same stack. They stay while the pointer is over them or the
 * focus is in them (then go after their full time), and each is said to
 * screen readers once (errors at once, notices politely), a repeat not.
 */
@Component({
  selector: 'app-error-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- What's said to screen readers, once per toast (not the toasts
         themselves, which would be read again as they change). -->
    <div class="visually-hidden" aria-live="assertive" aria-atomic="true">
      {{ alertText() }}
    </div>
    <div class="visually-hidden" aria-live="polite" aria-atomic="true">
      {{ statusText() }}
    </div>
    <div
      class="toast-container"
      (mouseenter)="hold('pointer')"
      (mouseleave)="release('pointer')"
      (focusin)="hold('focus')"
      (focusout)="onFocusOut($event)"
    >
      @for (toast of toasts(); track toast.id) {
        <div class="toast show">
          <div class="toast-header">
            <span class="dot" aria-hidden="true"></span>
            <strong class="me-auto">Something went wrong</strong>
            @if (toast.count > 1) {
              <span class="badge text-bg-secondary me-2"
                >×{{ toast.count }}</span
              >
            }
            <button
              type="button"
              class="btn-close"
              aria-label="Close"
              (click)="dismiss(toast.id)"
            ></button>
          </div>
          <div class="toast-body">
            <div>Error {{ toast.context }}: {{ toast.message }}</div>
            <div class="hint">
              {{
                toast.hint ??
                  'What it was working on is left out until the next change. Details are in the browser console.'
              }}
            </div>
          </div>
        </div>
      }
      @for (notice of notices(); track notice.key) {
        <div class="toast show">
          <div class="toast-body notice">
            @if (notice.working) {
              <span
                class="spinner-border spinner-border-sm"
                aria-hidden="true"
              ></span>
            } @else {
              <span class="tick" aria-hidden="true">✓</span>
            }
            <span class="me-auto">{{ notice.text }}</span>
            <button
              type="button"
              class="btn-close"
              aria-label="Close"
              (click)="dismissNotice(notice.key)"
            ></button>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-container {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 1100;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: min(380px, calc(100vw - 32px));
    }
    .toast {
      width: auto;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--bs-danger);
      margin-right: 8px;
      flex: none;
    }
    .toast-body {
      overflow-wrap: anywhere;
    }
    .notice {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .tick {
      color: var(--bs-success);
      font-weight: 700;
    }
    .hint {
      margin-top: 4px;
      font-size: 0.8125rem;
      color: var(--bs-secondary-color);
    }
  `,
})
export class ErrorToastComponent {
  readonly toasts = signal<Toast[]>([]);
  readonly notices = signal<Notice[]>([]);
  /** The live regions' text. */
  readonly alertText = signal('');
  readonly statusText = signal('');
  private nextId = 1;
  /** What's keeping the toasts up (the pointer, the focus). */
  private readonly holds = new Set<'pointer' | 'focus'>();
  private readonly announcing: Record<'alert' | 'status', number> = {
    alert: 0,
    status: 0,
  };

  constructor() {
    appErrors$
      .pipe(takeUntilDestroyed())
      .subscribe((error) => this.show(error));
    appNotices$
      .pipe(takeUntilDestroyed())
      .subscribe((notice) => this.showNotice(notice));
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.announcing.alert);
      clearTimeout(this.announcing.status);
      [...this.toasts(), ...this.notices()].forEach((t) =>
        clearTimeout(t.timer),
      );
    });
  }

  /** Keeps the toasts up while they're pointed at or focused. */
  hold(by: 'pointer' | 'focus') {
    this.holds.add(by);
    for (const t of [...this.toasts(), ...this.notices()]) {
      clearTimeout(t.timer);
      t.timer = undefined;
    }
  }

  /** Lets them go again, each after its full time from now. */
  release(by: 'pointer' | 'focus') {
    this.holds.delete(by);
    if (this.held) return;
    for (const toast of this.toasts()) {
      toast.timer = this.expire(toast.id);
    }
    for (const notice of this.notices()) {
      if (!notice.working) notice.timer = this.expireNotice(notice.key);
    }
  }

  onFocusOut(event: FocusEvent) {
    const container = event.currentTarget as HTMLElement;
    if (!container.contains(event.relatedTarget as Node | null)) {
      this.release('focus');
    }
  }

  private get held() {
    return this.holds.size > 0;
  }

  /**
   * Says `text` in a live region: cleared first, so the same text twice is
   * said twice.
   */
  private announce(region: 'alert' | 'status', text: string) {
    const live = region === 'alert' ? this.alertText : this.statusText;
    live.set('');
    clearTimeout(this.announcing[region]);
    this.announcing[region] = window.setTimeout(
      () => live.set(text),
      ANNOUNCE_AFTER,
    );
  }

  dismissNotice(key: string) {
    clearTimeout(this.notices().find((n) => n.key === key)?.timer);
    this.notices.update((list) => list.filter((n) => n.key !== key));
  }

  private showNotice({ key, text, working = false }: AppNotice) {
    this.dismissNotice(key);
    if (text === null) return;
    const timer = working || this.held ? undefined : this.expireNotice(key);
    this.notices.update((list) => [...list, { key, text, working, timer }]);
    this.announce('status', text);
  }

  dismiss(id: number) {
    const toast = this.toasts().find((t) => t.id === id);
    clearTimeout(toast?.timer);
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  private show(error: AppError) {
    const list = this.toasts();
    const same = list.find(
      (t) => t.context === error.context && t.message === error.message,
    );
    if (same) {
      clearTimeout(same.timer);
      const updated = { ...same, count: same.count + 1 };
      updated.timer = this.held ? undefined : this.expire(updated.id);
      this.toasts.set(list.map((t) => (t === same ? updated : t)));
      return;
    }
    const id = this.nextId++;
    const toast: Toast = {
      ...error,
      id,
      count: 1,
      timer: this.held ? undefined : this.expire(id),
    };
    const kept = list.slice(-(MAX_TOASTS - 1));
    list
      .slice(0, list.length - kept.length)
      .forEach((t) => clearTimeout(t.timer));
    this.toasts.set([...kept, toast]);
    this.announce(
      'alert',
      `Something went wrong. Error ${error.context}: ${error.message}`,
    );
  }

  private expire(id: number) {
    return window.setTimeout(() => this.dismiss(id), SHOW_FOR);
  }

  private expireNotice(key: string) {
    return window.setTimeout(() => this.dismissNotice(key), SHOW_NOTICE_FOR);
  }
}
