import type { Unsubscribe } from './emitter.js';

/**
 * Lightweight single-event emitter. Less overhead than EventEmitter.
 *
 * Emit semantics (shared with EventEmitter):
 * - A handler **added** during an emit runs in that **same** emit — the handler
 *   set is iterated live (no per-emit snapshot allocation).
 *   Exception: a `once` handler added during an emit waits for the next emit
 *   that starts after it was added, which may be a nested one. So a handler that
 *   subscribes itself again with `once` runs once per emit.
 * - A handler **removed** during an emit still runs for that emit (and any nested
 *   emit); the removal takes effect once the outermost emit completes.
 *   Exception: a `once` handler is guarded independently of deferred removal and
 *   fires at most once, even under a nested emit.
 * - `clear()` during an emit follows the same rule: it removes every handler
 *   subscribed at that moment, so they still run for that emit (and any nested
 *   emit) and are gone once the outermost emit completes.
 * - **Adding** a handler again during an emit cancels its pending removal, whether
 *   that came from `remove` or `clear()`: the handler stays subscribed.
 * - `emit` is re-entrant (a handler may emit again) and throw-safe: a throwing
 *   handler propagates to the caller but never wedges deferred removal.
 */
export class Signal<T = void> {
  private handlers = new Set<(value: T) => void>();
  private emitDepth = 0;
  private pendingRemove: Array<(value: T) => void> = [];
  // Shared counter for emit starts and once() calls; `current` is the innermost running emit.
  private seq = 0;
  private current = 0;

  /** Subscribe to the signal. Returns unsubscribe function. */
  add(handler: (value: T) => void): Unsubscribe {
    // Non-empty only during an emit: a re-add wins over a deferred removal.
    if (this.pendingRemove.length > 0) this.cancelPendingRemove(handler);
    this.handlers.add(handler);
    return () => {
      this.remove(handler);
    };
  }

  /**
   * Subscribe once. Returns unsubscribe function, which is the only way to
   * remove the subscription before it fires: `remove(handler)` does not find it.
   * Called during an emit, it first fires in the next emit that starts afterwards.
   */
  once(handler: (value: T) => void): Unsubscribe {
    let fired = false;
    const born = ++this.seq;
    const wrapper = (value: T) => {
      // Added during the emit that is calling it: wait for a later one.
      if (this.current < born) return;
      // Deferred removal keeps the wrapper in the live set until the outermost emit ends.
      if (fired) return;
      fired = true;
      unsub();
      handler(value);
    };
    const unsub = this.add(wrapper);
    return unsub;
  }

  /** Unsubscribe a specific handler. Deferred to the outermost emit if called during one. */
  remove(handler: (value: T) => void): void {
    if (this.emitDepth > 0) {
      this.pendingRemove.push(handler);
    } else {
      this.handlers.delete(handler);
    }
  }

  /**
   * Emit a value to all subscribers. Iterates the handler set live, with no
   * per-emit copy; whether a call allocates is not measured, so this is not a
   * zero-alloc guarantee. Re-entrant and throw-safe (see the class docstring for
   * the add/remove-during-emit semantics).
   */
  emit(...args: T extends void ? [] : [value: T]): void {
    const value = args[0] as T;
    const outer = this.current;
    this.current = ++this.seq;
    this.emitDepth++;
    try {
      for (const handler of this.handlers) {
        handler(value);
      }
    } finally {
      this.current = outer;
      this.emitDepth--;
      // Flush deferred removes only when the outermost emit has unwound (rare path).
      if (this.emitDepth === 0 && this.pendingRemove.length > 0) {
        this.flushPending();
      }
    }
  }

  private flushPending(): void {
    for (let i = 0; i < this.pendingRemove.length; i++) {
      this.handlers.delete(this.pendingRemove[i]!);
    }
    this.pendingRemove.length = 0;
  }

  // Swap-remove every queued removal of `handler`; flush order does not matter.
  private cancelPendingRemove(handler: (value: T) => void): void {
    const pending = this.pendingRemove;
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i] === handler) {
        pending[i] = pending[pending.length - 1]!;
        pending.pop();
      }
    }
  }

  /** Remove all handlers. Deferred to the outermost emit if called during one. */
  clear(): void {
    if (this.emitDepth > 0) {
      for (const handler of this.handlers) {
        this.pendingRemove.push(handler);
      }
      return;
    }
    this.handlers.clear();
  }
}
