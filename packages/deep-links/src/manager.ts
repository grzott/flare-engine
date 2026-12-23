import { Signal } from '@flare-engine/events';
import type { DeepLinkRouter } from './router.js';
import type { DeepLinkMatch } from './types.js';

/**
 * Platform adapter that surfaces incoming URLs to the router. Web ships a
 * history-based adapter; RN consumers pass one that wires `Linking`.
 */
export interface DeepLinkSource {
  /** Current URL if the platform exposes one (e.g., `window.location.href`). */
  getInitialUrl(): Promise<string | null> | string | null;
  /** Register a handler for future URL updates; returns an unsubscribe. */
  subscribe(handler: (url: string) => void): () => void;
}

export interface DeepLinkManagerOptions {
  router: DeepLinkRouter;
  source: DeepLinkSource;
}

export class DeepLinkManager {
  readonly onMatch: Signal<DeepLinkMatch> = new Signal<DeepLinkMatch>();
  readonly onUnmatched: Signal<string> = new Signal<string>();
  private readonly router: DeepLinkRouter;
  private readonly source: DeepLinkSource;
  private unsubscribe: (() => void) | null = null;
  private _current: DeepLinkMatch | null = null;
  private initialRead: Promise<string | null> | null = null;
  private liveMatchDuringRead = false;

  constructor(options: DeepLinkManagerOptions) {
    this.router = options.router;
    this.source = options.source;
  }

  get current(): DeepLinkMatch | null {
    return this._current;
  }

  /**
   * Subscribe to the source, then read its initial URL and handle it. A no-op while started.
   *
   * The read can take a few milliseconds (`Linking.getInitialURL()`). Its URL is dropped when
   * `stop()` ran in the meantime and no later `start()` followed, and when the source delivered
   * a link that matched a route during the read, since that link is the newer one. A link the
   * router does not match, and a URL the app passes to `handle()` itself, do not drop it. A
   * `start()` called again during the read waits for the same read, so the URL is handled once.
   * A rejected read rejects `start()` and leaves the subscription in place.
   */
  async start(): Promise<void> {
    if (this.unsubscribe) return;
    // A source that dispatches to a snapshot of its handlers still calls one that was removed
    // earlier in the same dispatch, so the subscription itself has to know that it ended.
    let live = true;
    const off = this.source.subscribe((url) => {
      if (!live) return;
      if (this.handle(url) !== null) this.liveMatchDuringRead = true;
    });
    // A wrapper of its own, so that it identifies this call even when a source hands every
    // subscriber the same unsubscribe function.
    const unsubscribe = (): void => {
      live = false;
      off();
    };
    this.unsubscribe = unsubscribe;
    let read = this.initialRead;
    if (read === null) {
      this.liveMatchDuringRead = false;
      read = Promise.resolve(this.source.getInitialUrl());
      this.initialRead = read;
    }
    let initial: string | null;
    try {
      initial = await read;
    } finally {
      if (this.initialRead === read) this.initialRead = null;
    }
    if (this.unsubscribe !== unsubscribe || this.liveMatchDuringRead) return;
    if (initial) this.handle(initial);
  }

  stop(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  handle(url: string): DeepLinkMatch | null {
    const match = this.router.match(url);
    if (!match) {
      this.onUnmatched.emit(url);
      return null;
    }
    this._current = match;
    this.onMatch.emit(match);
    return match;
  }
}
