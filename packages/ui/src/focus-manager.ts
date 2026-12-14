/**
 * Keyboard + (future) gamepad focus navigation.
 *
 * Primitives register themselves with the focus manager by id + tab order.
 * The manager owns which id is currently focused and exposes `next` / `prev`
 * / `activate` actions for a driver (keyboard key handler, gamepad dpad)
 * to call. Components read `focusedId` to render a focus ring.
 */

export interface FocusNode {
  id: string;
  /** Lower tabIndex is focused first. Nodes with equal tabIndex fall back to registration order. */
  tabIndex: number;
  /** Called when this node is activated (Enter / A button). */
  onActivate?: () => void;
  /** Called when this node receives focus. */
  onFocus?: () => void;
  /**
   * Called when this node loses focus, including when it unregisters while
   * focused. It runs before the next node's `onFocus` and before subscribers.
   */
  onBlur?: () => void;
  /** If true, the node is skipped during navigation. */
  disabled?: boolean;
}

export interface FocusManager {
  /**
   * Registering an already-registered id updates that node in place: it keeps
   * its position among equal `tabIndex` and focus is unchanged.
   */
  register(node: FocusNode): () => void;
  /**
   * Removes the node. If it was focused, its `onBlur` is called, then focus
   * clears or moves per `refocusOnUnregister`. The disposer `register` returns
   * does the same.
   */
  unregister(id: string): void;
  focus(id: string): void;
  /** Explicit opt-in initial focus: focuses the first node in tab order (or clears if empty). */
  focusFirst(): void;
  blur(): void;
  /**
   * Moves focus one enabled node forward in tab order, wrapping at the end.
   * A focused node that has since been re-registered as disabled keeps its
   * place in tab order (`tabIndex`, then registration order): focus goes to
   * the first enabled node after it, wrapping to the first enabled node.
   */
  next(): void;
  /**
   * The mirror of `next()`. From a disabled focused node, focus goes to the
   * last enabled node before it, wrapping to the last enabled node.
   */
  prev(): void;
  activate(): void;
  getFocused(): string | null;
  getOrder(): readonly string[];
  subscribe(listener: (focusedId: string | null) => void): () => void;
}

export interface FocusManagerOptions {
  /**
   * When the focused node unregisters, clear focus to `null` (`false`, the
   * default) or move it to the first node in tab order (`true` — keyboard
   * users keep a focus target). Subscribers are notified either way, and a
   * later `next()` / `prev()` starts from the first / last node as it does
   * from `null`.
   */
  refocusOnUnregister?: boolean;
}

interface Entry extends FocusNode {
  seq: number;
}

export function createFocusManager(opts?: FocusManagerOptions): FocusManager {
  const refocusOnUnregister = opts?.refocusOnUnregister ?? false;
  const nodes = new Map<string, Entry>();
  let seqCounter = 0;
  let focusedId: string | null = null;
  const listeners = new Set<(id: string | null) => void>();

  function notify(): void {
    for (const l of listeners) l(focusedId);
  }

  function compareTabOrder(a: Entry, b: Entry): number {
    if (a.tabIndex !== b.tabIndex) return a.tabIndex - b.tabIndex;
    return a.seq - b.seq;
  }

  function orderedIds(): string[] {
    const entries = Array.from(nodes.values()).filter((e) => !e.disabled);
    entries.sort(compareTabOrder);
    return entries.map((e) => e.id);
  }

  // `removed` is the focused entry when unregister has just deleted it from
  // `nodes`, so its onBlur can still be reached.
  function setFocused(next: string | null, removed?: Entry): void {
    if (next === focusedId) return;
    const prev = focusedId;
    focusedId = next;
    if (prev !== null) (removed ?? nodes.get(prev))?.onBlur?.();
    if (next !== null) nodes.get(next)?.onFocus?.();
    notify();
  }

  function move(delta: 1 | -1): void {
    const order = orderedIds();
    if (order.length === 0) {
      setFocused(null);
      return;
    }
    if (focusedId === null) {
      setFocused(delta === 1 ? (order[0] ?? null) : (order[order.length - 1] ?? null));
      return;
    }
    const idx = order.indexOf(focusedId);
    let target = idx + delta;
    if (idx === -1) {
      // The focused node is disabled, so it is not in `order`. Its place is
      // between the enabled nodes that sort before it and those that sort after.
      const current = nodes.get(focusedId);
      let before = 0;
      if (current) {
        for (const e of nodes.values()) {
          if (!e.disabled && compareTabOrder(e, current) < 0) before++;
        }
      }
      target = delta === 1 ? before : before - 1;
    }
    const nextIdx = (target + order.length) % order.length;
    setFocused(order[nextIdx] ?? null);
  }

  function unregister(id: string): void {
    const removed = nodes.get(id);
    if (!removed) return;
    nodes.delete(id);
    if (focusedId === id) {
      setFocused(refocusOnUnregister ? (orderedIds()[0] ?? null) : null, removed);
    }
  }

  return {
    register(node) {
      // No focus side-effect: on a touch-first engine an auto-focused first
      // registrant paints a permanent focus ring with no input. Focus stays null
      // until a driver (keyboard/gamepad) or an explicit focusFirst() acts.
      const existing = nodes.get(node.id);
      const entry: Entry = { ...node, seq: existing?.seq ?? seqCounter++ };
      nodes.set(node.id, entry);
      return () => unregister(node.id);
    },
    unregister,
    focus(id) {
      const entry = nodes.get(id);
      if (!entry || entry.disabled) return;
      setFocused(id);
    },
    focusFirst() {
      const order = orderedIds();
      setFocused(order[0] ?? null);
    },
    blur() {
      setFocused(null);
    },
    next() {
      move(1);
    },
    prev() {
      move(-1);
    },
    activate() {
      if (focusedId === null) return;
      const entry = nodes.get(focusedId);
      if (!entry || entry.disabled) return;
      entry.onActivate?.();
    },
    getFocused() {
      return focusedId;
    },
    getOrder() {
      return orderedIds();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
