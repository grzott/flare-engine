/**
 * Serializable crash payload. Everything here is JSON-safe so transports can
 * post it to Sentry / Crashlytics / a custom HTTP endpoint without extra work.
 */
export interface CrashPayload {
  /** Error message. */
  message: string;
  /** Error name (e.g., `TypeError`). */
  name: string;
  /** Captured stack trace, if available. */
  stack: string | null;
  /** Monotonic ms timestamp — `Date.now()` at capture. */
  timestamp: number;
  /** Optional free-form context supplied by the caller. */
  context: Record<string, unknown>;
}

// Each conversion can throw on its own: JSON.stringify on a cycle or a throwing
// `toJSON`, String() on a null-prototype object or a throwing `toString`, and
// Object.prototype.toString on a throwing `Symbol.toStringTag` getter.
function describeNonError(value: unknown): string {
  try {
    // Returns undefined, despite its type, for undefined, a function or a symbol.
    const json: string | undefined = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch {
    // Fall through to String().
  }
  try {
    return String(value);
  } catch {
    // Fall through to the object tag.
  }
  try {
    return Object.prototype.toString.call(value);
  } catch {
    return '[unserializable thrown value]';
  }
}

/**
 * Capture an unknown thrown value as a serializable crash payload. Handles
 * `Error` instances, string throws, and arbitrary values. A value that is
 * neither gets the name `NonError` and, as its message, its JSON, else its
 * `String()` form, else its `[object …]` tag, else a fixed text, so a value
 * that cannot be converted still yields a payload.
 */
export function createCrashPayload(
  error: unknown,
  context: Record<string, unknown> = {},
): CrashPayload {
  if (error instanceof Error) {
    return {
      message: error.message,
      name: error.name,
      stack: error.stack ?? null,
      timestamp: Date.now(),
      context,
    };
  }
  if (typeof error === 'string') {
    return { message: error, name: 'Error', stack: null, timestamp: Date.now(), context };
  }
  return {
    message: describeNonError(error),
    name: 'NonError',
    stack: null,
    timestamp: Date.now(),
    context,
  };
}

/**
 * Rebuild a payload into an `Error`, which is what error clients group by. The
 * captured stack replaces the new Error's own; a `null` stack leaves it as is.
 */
export function payloadToError(payload: CrashPayload): Error {
  const error = new Error(payload.message);
  error.name = payload.name;
  if (payload.stack !== null) error.stack = payload.stack;
  return error;
}
