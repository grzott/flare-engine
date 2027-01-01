import { type CrashPayload, createCrashPayload } from './crash-payload.js';
import { type CrashTransport, reportSafely } from './transport.js';

/**
 * React Native's `global.ErrorUtils`, described structurally so this package
 * needs no React Native dependency or types.
 */
export interface ErrorUtilsLike {
  getGlobalHandler?(): ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/**
 * What `installGlobalErrorCapture` needs from a global object.
 *
 * Both members are optional and independent, so one call handles either
 * platform: on web `globalThis` supplies `addEventListener` (the `error` and
 * `unhandledrejection` events), on React Native it supplies `ErrorUtils`
 * (uncaught errors only), and in a test you pass a hand-built fake. Nothing
 * here references `window`, `document` or any RN type.
 */
export interface GlobalErrorTarget {
  addEventListener?(type: string, listener: (event: unknown) => void): void;
  removeEventListener?(type: string, listener: (event: unknown) => void): void;
  ErrorUtils?: ErrorUtilsLike;
}

/** Options for `installGlobalErrorCapture`. */
export interface GlobalCaptureOptions {
  /**
   * Where captured errors go. May be omitted at install and attached later with
   * `setTransport` — errors raised in between are held in the buffer below
   * rather than dropped.
   */
  transport?: CrashTransport;
  /**
   * How many pre-transport errors to retain. Default 20. Once full, the buffer
   * keeps what it holds and drops each new error: a boot loop should not grow
   * memory without bound, and the first errors are the ones worth keeping.
   * `0`, a negative value or `NaN` disables buffering. `Infinity` never drops
   * an error, so the buffer is unbounded.
   */
  bufferSize?: number;
  /** Context merged into every payload this capture produces. */
  context?: Record<string, unknown>;
}

/** Handle returned by `installGlobalErrorCapture`. */
export interface GlobalCaptureHandle {
  /**
   * Detach every handler this call installed and restore whatever was there
   * before. Safe to call more than once. If another handler was set on
   * `ErrorUtils` after this one, that handler stays in place and this
   * capture's handler, still in its chain, only forwards from then on.
   */
  uninstall(): void;
  /** Attach or replace the transport, draining any buffered errors into it. */
  setTransport(transport: CrashTransport): void;
  /** How many errors are currently held awaiting a transport. */
  readonly buffered: number;
}

/** Pull the underlying error out of a structurally-typed DOM-ish event. */
function unwrapEvent(event: unknown, key: 'error' | 'reason'): unknown {
  if (typeof event !== 'object' || event === null) return event;
  const record = event as Record<string, unknown>;
  if (key in record) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
    // `reject()` with no argument: there is no value to report, and the event
    // object itself would serialize to something like `{"isTrusted":true}`.
    if (key === 'reason') return `Promise rejected with ${String(value)}`;
  }
  // An ErrorEvent with no `.error` still carries a message worth reporting.
  if ('message' in record) return record.message;
  return event;
}

/**
 * Route uncaught errors, and on web unhandled rejections, into a
 * `CrashTransport`.
 *
 * `ErrorBoundary` only sees errors thrown during React's render phase. The
 * majority of a game's crashes are not there — they are in the update loop, in
 * an asset load, in a promise nobody awaited — and before this nothing carried
 * them to a transport.
 *
 * What is captured depends on what the target offers. With `addEventListener`
 * (web): the `error` and `unhandledrejection` events. With `ErrorUtils`
 * (React Native): what reaches its global handler, which is uncaught errors.
 * An unhandled promise rejection is not captured on React Native, because it
 * does not go through that handler there.
 *
 * Both platforms are installed through the same call:
 *
 * ```ts
 * const capture = installGlobalErrorCapture(globalThis, { transport });
 * // ...
 * capture.uninstall();
 * ```
 *
 * The React Native handler is **chained, not replaced**: whatever handler was
 * installed before still runs, because on RN that handler is what shows the
 * red box in dev and terminates the app on a fatal. Swallowing it would convert
 * a visible crash into a silent one.
 */
export function installGlobalErrorCapture(
  target: GlobalErrorTarget,
  options?: GlobalCaptureOptions,
): GlobalCaptureHandle {
  const bufferSize = Math.max(0, options?.bufferSize ?? 20);
  const context = options?.context ?? {};
  let transport: CrashTransport | null = options?.transport ?? null;
  const pending: CrashPayload[] = [];
  let installed = true;

  const emit = (error: unknown, extra?: Record<string, unknown>) => {
    let payload: CrashPayload;
    try {
      payload = createCrashPayload(error, extra ? { ...context, ...extra } : { ...context });
    } catch (err) {
      // Reading the thrown value can itself throw (a revoked proxy, a throwing
      // accessor). Letting that out would skip the chained platform handler.
      console.error('[@flare-engine/errors] could not build a crash payload', err);
      return;
    }
    if (transport === null) {
      // Full (or disabled, at 0 or NaN): the new error is the one dropped.
      if (pending.length < bufferSize) pending.push(payload);
      return;
    }
    return reportSafely(transport, payload, 'reporting');
  };

  const onError = (event: unknown): void => {
    emit(unwrapEvent(event, 'error'), { source: 'error' });
  };
  const onRejection = (event: unknown): void => {
    emit(unwrapEvent(event, 'reason'), { source: 'unhandledrejection' });
  };

  const canListen =
    typeof target.addEventListener === 'function' &&
    typeof target.removeEventListener === 'function';
  if (canListen) {
    target.addEventListener?.('error', onError);
    target.addEventListener?.('unhandledrejection', onRejection);
  }

  const errorUtils = target.ErrorUtils;
  const previousHandler = errorUtils?.getGlobalHandler?.();
  const handler = (error: unknown, isFatal?: boolean): void => {
    // Something may have re-captured a reference to this closure; after
    // uninstall it must only forward, never report.
    if (!installed) {
      previousHandler?.(error, isFatal);
      return;
    }
    const reported = emit(error, { source: 'errorUtils', isFatal: isFatal ?? false });
    const sink = transport;
    // Chain, so the platform's own reporting still happens. On a fatal that
    // ends the process, so the transport gets 2 s first.
    if (isFatal !== true || !previousHandler || !sink || !(reported || sink.flush)) {
      previousHandler?.(error, isFatal);
      return;
    }
    let chained = false;
    const chainOnce = (): void => {
      if (chained) return;
      chained = true;
      clearTimeout(timer);
      try {
        previousHandler(error, isFatal);
      } catch (err) {
        console.error('[@flare-engine/errors] previous handler threw', err);
      }
    };
    const timer = setTimeout(chainOnce, 2000);
    void Promise.resolve(reported)
      .then(() => sink.flush?.(2000))
      .catch((err: unknown) => {
        console.error('[@flare-engine/errors] transport threw while flushing', err);
      })
      .then(chainOnce);
  };
  errorUtils?.setGlobalHandler(handler);

  return {
    uninstall(): void {
      if (!installed) return;
      installed = false;
      if (canListen) {
        target.removeEventListener?.('error', onError);
        target.removeEventListener?.('unhandledrejection', onRejection);
      }
      // A handler set after this one chains to it. Restoring over that handler
      // would drop it, so the chain is left alone and this closure only
      // forwards. Without `getGlobalHandler` there is no way to tell.
      if (
        errorUtils !== undefined &&
        (errorUtils.getGlobalHandler === undefined || errorUtils.getGlobalHandler() === handler)
      ) {
        // With nothing to restore, leave a no-op rather than the dead closure.
        errorUtils.setGlobalHandler(previousHandler ?? (() => {}));
      }
    },
    setTransport(next: CrashTransport): void {
      transport = next;
      while (pending.length > 0) {
        reportSafely(next, pending.shift()!, 'draining');
      }
    },
    get buffered(): number {
      return pending.length;
    },
  };
}
