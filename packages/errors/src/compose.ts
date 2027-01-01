import type { CrashTransport } from './transport.js';

/**
 * Fan one payload out to every transport, in order. A child that throws or
 * rejects is logged and the rest still run.
 *
 * `close()` closes each child that has a `close`, once: a second call returns
 * the same promise. From the moment it is called the chain sends nothing, to
 * any child, including one with no `close` of its own; a report already in
 * flight stops before its next child.
 *
 * `flush()` and `preload()` reach all children at once.
 */
export function composeTransports(...transports: CrashTransport[]): CrashTransport {
  let closed = false;
  let closing: Promise<void> | null = null;

  const closeChildren = async (): Promise<void> => {
    for (const t of transports) {
      try {
        await t.close?.();
      } catch (err) {
        console.error('[@flare-engine/errors] composeTransports: child transport close threw', err);
      }
    }
  };

  const forEachAtOnce = async (
    call: (t: CrashTransport) => Promise<void> | undefined,
    what: string,
  ): Promise<void> => {
    if (closed) return;
    await Promise.all(
      transports.map(async (t) => {
        try {
          await call(t);
        } catch (err) {
          console.error(
            `[@flare-engine/errors] composeTransports: child transport ${what} threw`,
            err,
          );
        }
      }),
    );
  };

  return {
    async report(payload) {
      for (const t of transports) {
        if (closed) return;
        try {
          await t.report(payload);
        } catch (err) {
          console.error('[@flare-engine/errors] composeTransports: child transport threw', err);
        }
      }
    },
    close() {
      if (closing === null) {
        closed = true;
        closing = closeChildren();
      }
      return closing;
    },
    flush(timeoutMs) {
      return forEachAtOnce((t) => t.flush?.(timeoutMs), 'flush');
    },
    preload() {
      return forEachAtOnce((t) => t.preload?.(), 'preload');
    },
  };
}
