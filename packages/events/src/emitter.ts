/** Unsubscribe function returned by on/once. */
export type Unsubscribe = () => void;

/** Map of event names to handler signatures. */
export type EventMap = Record<string, (...args: never[]) => void>;

/**
 * Type-safe event emitter.
 *
 * Emit semantics (shared with Signal):
 * - A handler **added** during an emit runs in that **same** emit — the listener
 *   set is iterated live (no per-emit snapshot allocation).
 *   Exception: a `once` handler added during an emit waits for the next emit
 *   that starts after it was added, which may be a nested one. So a handler that
 *   subscribes itself again with `once` runs once per emit.
 * - A handler **removed** during an emit still runs for that emit (and any nested
 *   emit); the removal takes effect once the outermost emit completes.
 *   Exception: a `once` handler is guarded independently of deferred removal and
 *   fires at most once, even under a nested emit.
 * - `removeAll()` and `removeAll(event)` during an emit follow the same rule: they
 *   remove every handler subscribed at that moment (to that event), so those
 *   still run for that emit (and any nested emit) and are gone once the outermost
 *   emit completes.
 * - **Adding** a handler again during an emit cancels its pending removal for that
 *   event, whether that came from `off` or `removeAll`: the handler stays subscribed.
 * - `emit` is re-entrant (a handler may emit again) and throw-safe: a throwing
 *   handler propagates to the caller but never wedges deferred removal.
 */
export class EventEmitter<E extends EventMap> {
  private listeners = new Map<keyof E, Set<E[keyof E]>>();
  private emitDepth = 0;
  private pendingRemove: Array<{ event: keyof E; handler: E[keyof E] }> = [];
  // Shared counter for emit starts and once() calls; `current` is the innermost running emit.
  private seq = 0;
  private current = 0;

  /** Subscribe to an event. Returns unsubscribe function. */
  on<K extends keyof E>(event: K, handler: E[K]): Unsubscribe {
    // Non-empty only during an emit: a re-add wins over a deferred removal.
    if (this.pendingRemove.length > 0) this.cancelPendingRemove(event, handler);
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      this.off(event, handler);
    };
  }

  /**
   * Subscribe to an event once. Returns unsubscribe function, which is the only
   * way to remove the subscription before it fires: `off(event, handler)` does
   * not find it. Called during an emit, it first fires in the next emit that
   * starts afterwards.
   */
  once<K extends keyof E>(event: K, handler: E[K]): Unsubscribe {
    let fired = false;
    const born = ++this.seq;
    const wrapper = ((...args: never[]) => {
      // Added during the emit that is calling it: wait for a later one.
      if (this.current < born) return;
      // Deferred removal keeps the wrapper in the live set until the outermost emit ends.
      if (fired) return;
      fired = true;
      unsub();
      // biome-ignore lint/complexity/noBannedTypes: generic handler call
      (handler as Function)(...args);
    }) as E[K];
    const unsub = this.on(event, wrapper);
    return unsub;
  }

  /** Unsubscribe a specific handler. Deferred to the outermost emit if called during one. */
  off<K extends keyof E>(event: K, handler: E[K]): void {
    if (this.emitDepth > 0) {
      this.pendingRemove.push({ event, handler });
      return;
    }
    const set = this.listeners.get(event);
    if (set) {
      set.delete(handler);
      if (set.size === 0) this.listeners.delete(event);
    }
  }

  /**
   * Emit an event to all subscribers. Iterates the listener set live, with no
   * per-emit copy; whether a call allocates is not measured, so this is not a
   * zero-alloc guarantee. Re-entrant and throw-safe (see the class docstring for
   * the add/remove-during-emit semantics).
   */
  emit<K extends keyof E>(event: K, ...args: Parameters<E[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    const outer = this.current;
    this.current = ++this.seq;
    this.emitDepth++;
    try {
      for (const handler of set) {
        // biome-ignore lint/complexity/noBannedTypes: generic handler call
        (handler as Function)(...args);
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
      const { event: ev, handler: h } = this.pendingRemove[i]!;
      const s = this.listeners.get(ev);
      if (s) {
        s.delete(h);
        if (s.size === 0) this.listeners.delete(ev);
      }
    }
    this.pendingRemove.length = 0;
  }

  // Swap-remove every queued removal of `handler` for `event`; flush order does not matter.
  private cancelPendingRemove(event: keyof E, handler: E[keyof E]): void {
    const pending = this.pendingRemove;
    for (let i = pending.length - 1; i >= 0; i--) {
      const entry = pending[i]!;
      if (entry.event === event && entry.handler === handler) {
        pending[i] = pending[pending.length - 1]!;
        pending.pop();
      }
    }
  }

  /**
   * Remove all listeners for a specific event, or all listeners. Deferred to the
   * outermost emit if called during one.
   */
  removeAll(event?: keyof E): void {
    if (this.emitDepth > 0) {
      if (event !== undefined) {
        this.deferRemoveAll(event, this.listeners.get(event));
        return;
      }
      for (const [ev, set] of this.listeners) {
        this.deferRemoveAll(ev, set);
      }
      return;
    }
    if (event !== undefined) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.clear();
  }

  private deferRemoveAll(event: keyof E, set: Set<E[keyof E]> | undefined): void {
    if (!set) return;
    for (const handler of set) {
      this.pendingRemove.push({ event, handler });
    }
  }
}
