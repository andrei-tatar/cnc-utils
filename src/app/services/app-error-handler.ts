import { ErrorHandler, Injectable } from '@angular/core';
import { reportError } from '../pipeline/errors';

/**
 * Errors nothing else caught (Angular's, and with the browser's global
 * listeners, uncaught errors and rejections): logged, and shown to the user
 * (see ErrorToastComponent) rather than only in the console.
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    if (isResizeObserverLoop(error)) return;
    reportError('unexpectedly', error);
  }
}

/**
 * The browser's note that a ResizeObserver changed the layout it was
 * observing (the toolbar fitting itself, the panes as the window narrows):
 * the rest is delivered next frame, nothing's lost — not an error to show.
 */
function isResizeObserverLoop(error: unknown): boolean {
  // Angular hands it on wrapped: an Error whose cause is the ErrorEvent.
  const said = (e: unknown) =>
    String((e as { message?: unknown })?.message ?? '');
  return [error, (error as { cause?: unknown })?.cause].some((e) =>
    said(e).startsWith('ResizeObserver loop'),
  );
}
