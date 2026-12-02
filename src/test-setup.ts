/**
 * Set up before every spec file (bundled with them). What Node lacks of a
 * browser is in `test-setup.node.ts`, which Vitest runs itself.
 */
import { expect } from 'vitest';

type ErrorType = abstract new (...args: never[]) => Error;

expect.extend({
  /**
   * Thrown (a function) or rejected with (under `.rejects`) an error of
   * `type` whose message matches `message` — Jasmine's two-argument
   * `toThrowError`.
   */
  toThrowErrorOf(received: unknown, type: ErrorType, message: RegExp) {
    let error: unknown = received;
    if (typeof received === 'function') {
      error = undefined;
      try {
        received();
      } catch (e) {
        error = e;
      }
    }
    const pass =
      error instanceof type && message.test((error as Error).message);
    return {
      pass,
      message: () =>
        `expected ${this.isNot ? 'no ' : 'an '}${type.name} matching ${message}, got ${
          error instanceof Error
            ? `${error.constructor.name}: ${error.message}`
            : String(error)
        }`,
    };
  },
});

declare module 'vitest' {
  interface Assertion {
    toThrowErrorOf(type: ErrorType, message: RegExp): void;
  }
}
