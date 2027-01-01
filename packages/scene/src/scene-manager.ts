import { World } from '@flare-engine/ecs';
import { Camera2D } from '@flare-engine/render';
import type { Scene, SceneFactory } from './scene.js';
import type { Transition, TransitionState } from './transition.js';
import { noneTransition } from './transition.js';

declare const __DEV__: boolean | undefined;

export interface ScenePushOptions {
  /** Keep the scene below live: it is updated and drawn first, gets no `onExit` on push and no `onEnter` on the matching `pop()`. */
  overlay?: boolean;
}

export interface ScenePopOptions {
  /** Keep the popped scene initialized: it gets `onExit` only, and the next `push` of its name goes straight to `onEnter`. */
  keep?: boolean;
  /** Forwarded to the revealed scene's `onEnter` (dropped when the popped scene was an overlay). */
  data?: unknown;
}

/**
 * SceneManager — manages scene registration, navigation, and a scene stack.
 *
 * - `register(name, factory)` — register a scene factory
 * - `go(name, data?)` — switch to a scene (clears the stack)
 * - `push(name, data?, options?)` — push a scene onto the stack (pauses current unless `options.overlay`)
 * - `pop(options?)` — pop the top scene and resume the one below (destroys it unless `options.keep`)
 * - `update(dt)` — update the live scenes (bottom-up) and any active transition
 */
export class SceneManager {
  private _factories = new Map<string, SceneFactory>();
  private _scenes = new Map<string, Scene>();
  private _initialized = new Set<string>();
  private _stack: Scene[] = [];
  /** Parallel to `_stack`: whether the scene at that index was pushed as an overlay. */
  private _overlay: boolean[] = [];
  /** Scenes popped with `keep: true`: initialized and cached, but off the stack until pushed again. */
  private _kept = new Set<Scene>();
  private _transition: Transition = noneTransition();
  private _transitionState: TransitionState | null = null;
  private _pendingScene: Scene | null = null;
  private _pendingData: unknown = undefined;
  private _preloadResolved = true;
  private _preloadGen = 0;
  private _warnedPendingGo = false;
  /**
   * Scenes an instant `go()` or a `push()` is still preloading: they got `onPreload` and not
   * yet `onInit`. The value settles with the preload, and a second call for the scene waits on it.
   */
  private _arriving = new Map<Scene, Promise<void>>();
  /**
   * Scenes a `push()` has taken and not yet landed or dropped. A kept scene is already
   * initialized, so it is never in `_arriving`, but its push still lands one microtask later.
   */
  private _pushing = new Set<Scene>();
  /** Bumped by every `go()` and `destroy()`; a call that awaited a preload compares it. */
  private _navGen = 0;
  /** Stacked scenes a plain `push()` gave `onExit`, until their next `onEnter`. */
  private _left = new Set<Scene>();

  /** The currently active scene (top of stack). */
  get current(): Scene | undefined {
    return this._stack.length > 0 ? this._stack[this._stack.length - 1] : undefined;
  }

  /** Number of scenes on the stack. */
  get stackSize(): number {
    return this._stack.length;
  }

  /** Whether a transition is currently in progress. */
  get isTransitioning(): boolean {
    return this._transitionState !== null;
  }

  /** Set the default transition for scene switches. */
  setTransition(transition: Transition): void {
    this._transition = transition;
  }

  /** Register a scene factory by name. */
  register(name: string, factory: SceneFactory): void {
    this._factories.set(name, factory);
  }

  /**
   * Navigate to a scene by name. Clears the entire stack.
   * Calls onExit on the current scene, onDestroy on all stacked scenes,
   * then onPreload → onInit → onEnter on the new scene.
   * A `go()` issued while an animated `go()` is still fading out supersedes
   * it: the superseded target gets `onDestroy` (never `onInit` / `onEnter`).
   * The same holds for an instant `go()` or a `push()` whose target is still
   * preloading when another `go()` or `destroy()` is called: that target gets
   * `onDestroy` only, and the superseded call resolves, or rejects, when its
   * preload settles.
   * `go()` may be called from a scene's `onEnter`; under an animated transition
   * that scene stays current while it fades out to the new target. Do not call
   * `go()` or `destroy()` from `onInit`: the scene is not on the stack yet, so it
   * is not torn down. It is still entered afterwards, and a `go()` target then
   * lands on top of it.
   *
   * When the target's `onPreload` rejects:
   * - instant `go()` (no transition, or no current scene): the call rejects
   *   with that error. The old stack is already torn down, so no scene is
   *   current. The target gets `onDestroy` (never `onInit` / `onEnter`) and is
   *   dropped, so a retry builds a fresh instance and preloads it again.
   * - animated `go()`: the call has already resolved, so nothing rejects. The
   *   error is logged with `console.error` when `__DEV__` is set, and the
   *   target still gets `onInit` → `onEnter` once the fade-out ends. An
   *   `onPreload` that throws is handled the same way.
   */
  async go(name: string, data?: unknown): Promise<void> {
    if (!this._factories.has(name)) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn(
          `[SceneManager] go('${name}'): scene not registered. Registered: ${[...this._factories.keys()].join(', ')}`,
        );
      }
      return;
    }

    const gen = this._supersedeArriving();
    if (this._transition.duration > 0 && this.current) {
      this._discardPending();
      // Animated transition — evict target from cache first so restart
      // builds a fresh instance with a fresh World/Camera2D.
      this._scenes.delete(name);
      this._initialized.delete(name);
      const scene = this._getOrCreate(name)!;
      this._pendingScene = scene;
      this._pendingData = data;

      // Start preload concurrently with the fade-out.
      this._initialized.add(scene.name);
      this._preloadResolved = false;
      const gen = ++this._preloadGen;
      let preload: void | Promise<void>;
      try {
        preload = scene.onPreload?.();
      } catch (err) {
        preload = Promise.reject(err);
      }
      if (preload == null) {
        this._preloadResolved = true;
      } else {
        void preload.then(
          () => {
            if (gen !== this._preloadGen) return;
            this._preloadResolved = true;
            this._finishOutPhase();
          },
          (err) => {
            if (gen !== this._preloadGen) return;
            this._preloadResolved = true;
            if (typeof __DEV__ !== 'undefined' && __DEV__) {
              console.error(
                `[SceneManager] onPreload('${scene.name}') rejected; entering scene anyway`,
                err,
              );
            }
            this._finishOutPhase();
          },
        );
      }

      this._transitionState = this._transition.start('out');
    } else {
      // A pending animated go() is superseded; end any transition in progress
      // too, or _finishOutPhase would later replace the instant scene with the
      // stale target. Its late preload handler is harmless once the state is null.
      this._discardPending();
      this._transitionState = null;
      // Instant transition — destroy first so _getOrCreate builds fresh.
      this._teardownStack();
      const scene = this._getOrCreate(name)!;
      await this._preload(scene);
      if (gen !== this._navGen) {
        this._discardArriving(scene);
        return;
      }
      this._land(scene, false, data);
    }
  }

  /**
   * Push a scene onto the stack. The current scene gets onExit, unless
   * `options.overlay` is true — then it stays live and is updated and drawn
   * before the pushed scene. The new scene gets onPreload → onInit → onEnter.
   * Ignored while an animated `go()` is still fading out — that `go()` clears
   * the stack when the fade-out ends; nothing is called and nothing changes.
   *
   * A `push()` of a scene that an earlier call is still preloading, or that an
   * earlier `push()` has not put on the stack yet, adds nothing: it settles when
   * that call does, and its `data` and `options` are not used. Every `push()`
   * waits at least one microtask, so this covers two calls in one tick for a
   * scene popped with `keep: true` as well.
   *
   * A `push()` of a scene that is already on the stack, on top or lower, adds
   * nothing: no scene gets a lifecycle call, the stack is unchanged, and `data`
   * and `options` are not used. It warns in development. To enter a stacked
   * scene again, `pop()` down to it, or `go()` to it for a fresh instance.
   *
   * Pushes of different scenes may overlap; each lands when its own preload
   * settles. A scene gets one `onExit` however many pushes cover it, and a push
   * that lands on a scene other than the one it started from exits that scene
   * first.
   *
   * A `go()` or `destroy()` during the preload supersedes the push: the pushed
   * scene gets `onDestroy` (never `onInit` / `onEnter`), and when the preload
   * settles the scene below gets `onEnter()` with no data if it is still current.
   *
   * When the pushed scene's `onPreload` rejects, the call rejects with that
   * error and the stack is unchanged. The pushed scene gets `onDestroy` (never
   * `onInit` / `onEnter`) and is dropped, so a retry builds a fresh instance
   * and preloads it again. The scene below then gets `onEnter()` with no data,
   * balancing its `onExit` — unless `options.overlay` is true, where it got no
   * `onExit` and gets no call.
   */
  async push(name: string, data?: unknown, options?: ScenePushOptions): Promise<void> {
    if (this._refusedByPendingGo()) return;
    const scene = this._getOrCreate(name);
    if (!scene) return;

    if (this._stack.includes(scene)) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn(`[SceneManager] push('${name}') ignored: the scene is already on the stack`);
      }
      return;
    }

    const arriving = this._arriving.get(scene);
    if (arriving !== undefined) {
      await arriving;
      return;
    }
    if (this._pushing.has(scene)) {
      // No preload to wait on: the earlier push() lands in the microtask before this one resumes.
      await undefined;
      return;
    }

    const overlay = options?.overlay === true;
    let below = overlay ? undefined : this.current;
    if (below) this._exit(below);
    const gen = this._navGen;
    this._pushing.add(scene);
    try {
      await this._preload(scene);
    } catch (err) {
      this._pushing.delete(scene);
      // Balance the onExit above, unless the stack changed during the preload.
      this._reenter(below);
      throw err;
    }
    if (!overlay && gen === this._navGen && this.current) {
      // Another push may have landed, or a pop revealed a scene, during the preload.
      below = this.current;
      this._exit(below);
    }
    this._pushing.delete(scene);
    if (gen !== this._navGen) {
      // Superseded by a go() or destroy(), which has destroyed the pushed scene.
      this._discardArriving(scene);
      this._reenter(below);
      return;
    }
    this._kept.delete(scene);
    this._land(scene, overlay, data);
  }

  /**
   * Pop the top scene. Calls onExit on it, then onDestroy unless
   * `options.keep` is true — a kept scene stays initialized so the next `push`
   * of its name goes straight to onEnter. The scene below gets
   * onEnter(options.data) unless the popped scene was pushed as an overlay. If
   * an overlapping plain `push()` had given that scene onExit, it gets onEnter
   * with no data even then.
   * Ignored while an animated `go()` is still fading out — that `go()` clears
   * the stack when the fade-out ends; nothing is called and nothing changes.
   */
  pop(options?: ScenePopOptions): void {
    if (this._refusedByPendingGo()) return;
    if (this._stack.length <= 1) return;

    const top = this._stack.pop()!;
    const wasOverlay = this._overlay.pop() === true;
    this._exit(top);
    this._left.delete(top);
    if (options?.keep === true) {
      this._kept.add(top);
    } else {
      top.onDestroy?.();
      this._scenes.delete(top.name);
      this._initialized.delete(top.name);
    }

    if (wasOverlay) this._reenter(this.current);
    else if (this.current) this._enter(this.current, options?.data);
  }

  /** Update the live scenes (bottom-up, overlays last) and any active transition. */
  update(dt: number): void {
    if (this._transitionState) {
      this._updateTransition(dt);
      return;
    }

    this._updateStack(dt);
  }

  /** Destroy all scenes and clear state. */
  destroy(): void {
    this._supersedeArriving();
    this._discardPending();
    this._teardownStack();
    this._scenes.clear();
    this._initialized.clear();
    this._transitionState = null;
  }

  /** Get the transition progress (0–1) for rendering. 0 during 'out', 1 when done. */
  get transitionProgress(): number {
    if (!this._transitionState) return 0;
    return this._transitionState.progress;
  }

  /** Get the current transition phase. */
  get transitionPhase(): 'out' | 'in' | null {
    return this._transitionState?.phase ?? null;
  }

  /** True while an animated `go()` target is pending; warns once per manager in dev. */
  private _refusedByPendingGo(): boolean {
    const pending = this._pendingScene;
    if (!pending) return false;
    if (!this._warnedPendingGo && typeof __DEV__ !== 'undefined' && __DEV__) {
      this._warnedPendingGo = true;
      console.warn(
        `[SceneManager] push()/pop() ignored while go('${pending.name}') is fading out; call them after the fade-out ends`,
      );
    }
    return true;
  }

  private _getOrCreate(name: string): Scene | null {
    let scene = this._scenes.get(name);
    if (scene) return scene;

    const factory = this._factories.get(name);
    if (!factory) return null;

    scene = factory(new World(), new Camera2D());
    this._scenes.set(name, scene);
    return scene;
  }

  /**
   * Call `onPreload` on a scene that has not had it and track the scene as arriving.
   * Returns what settles with the preload, or nothing for a scene that is already initialized.
   */
  private _preload(scene: Scene): Promise<void> | undefined {
    if (this._initialized.has(scene.name)) return this._arriving.get(scene);
    this._initialized.add(scene.name);
    let started: void | Promise<void>;
    try {
      started = scene.onPreload?.();
    } catch (err) {
      this._destroyUnentered(scene);
      throw err;
    }
    const settled = this._settlePreload(scene, started);
    this._arriving.set(scene, settled);
    return settled;
  }

  private async _settlePreload(scene: Scene, started: void | Promise<void>): Promise<void> {
    try {
      await started;
    } catch (err) {
      this._discardArriving(scene);
      throw err;
    }
  }

  /** Give a stacked scene `onExit`, unless it already had it and was not entered since. */
  private _exit(scene: Scene): void {
    if (this._left.has(scene)) return;
    this._left.add(scene);
    scene.onExit?.();
  }

  private _enter(scene: Scene, data?: unknown): void {
    this._left.delete(scene);
    scene.onEnter?.(data);
  }

  /** Balance an earlier `_exit` with `onEnter()`, if the scene is current and still exited. */
  private _reenter(scene: Scene | undefined): void {
    if (scene && this.current === scene && this._left.has(scene)) this._enter(scene);
  }

  /** Put a scene on the stack and enter it, after `onInit` if it has only been preloaded. */
  private _land(scene: Scene, overlay: boolean, data: unknown): void {
    if (this._arriving.delete(scene)) scene.onInit?.();
    this._stack.push(scene);
    this._overlay.push(overlay);
    scene.onEnter?.(data);
  }

  /**
   * Supersede every instant `go()` and `push()` that is still awaiting a preload: its scene
   * gets `onDestroy` now and never `onInit`. Returns the generation the caller holds.
   */
  private _supersedeArriving(): number {
    const gen = ++this._navGen;
    for (const scene of this._arriving.keys()) this._discardArriving(scene);
    return gen;
  }

  /** Destroy a scene that is still arriving; a no-op for one that is not. */
  private _discardArriving(scene: Scene): void {
    if (this._arriving.delete(scene)) this._destroyUnentered(scene);
  }

  /** Exit and destroy every stacked scene, top first, then empty the stack and destroy the kept scenes. */
  private _teardownStack(): void {
    for (let i = this._stack.length - 1; i >= 0; i--) {
      const s = this._stack[i]!;
      s.onExit?.();
      s.onDestroy?.();
      this._scenes.delete(s.name);
      this._initialized.delete(s.name);
    }
    this._stack.length = 0;
    this._overlay.length = 0;
    this._left.clear();
    this._destroyKept();
  }

  /**
   * Destroy scenes popped with `keep: true` that were never pushed again. They
   * already got `onExit` on the pop. The cache entry is dropped only when it is
   * still this instance — an animated `go()` to the same name has already
   * replaced it with the pending scene.
   */
  private _destroyKept(): void {
    for (const s of this._kept) {
      s.onDestroy?.();
      if (this._scenes.get(s.name) === s) {
        this._scenes.delete(s.name);
        this._initialized.delete(s.name);
      }
    }
    this._kept.clear();
  }

  /**
   * Destroy the target of an animated `go()` that was superseded before its
   * out-phase finished. It got `onPreload` but never `onInit`. Fields are
   * cleared first so a re-entrant call from `onDestroy` cannot destroy twice.
   */
  private _discardPending(): void {
    const pending = this._pendingScene;
    if (!pending) return;
    this._pendingScene = null;
    this._pendingData = undefined;
    this._destroyUnentered(pending);
  }

  /**
   * Destroy a scene that got `onPreload` but never `onInit`, and forget it so
   * its name builds a fresh instance next time. An instance someone else still
   * holds (stack, kept set) or has already destroyed (evicted from the cache)
   * is left alone.
   */
  private _destroyUnentered(scene: Scene): void {
    if (
      this._scenes.get(scene.name) !== scene ||
      this._stack.includes(scene) ||
      this._kept.has(scene)
    ) {
      return;
    }
    scene.onDestroy?.();
    this._scenes.delete(scene.name);
    this._initialized.delete(scene.name);
  }

  private _finishOutPhase(): void {
    if (!this._transitionState?.done || this._transitionState.phase !== 'out') return;

    const pending = this._pendingScene;
    const data = this._pendingData;
    this._pendingScene = null;
    this._pendingData = undefined;

    // Start the fade-in before the lifecycle callbacks below, not after them: a
    // callback may call go() or destroy(), and the transition state that call
    // leaves (a new fade-out, or none) must not be overwritten by this fade-in.
    this._transitionState = this._transition.start('in');

    if (pending) {
      this._teardownStack();

      // Preload already ran in go(); call onInit then enter.
      this._scenes.set(pending.name, pending);
      this._initialized.add(pending.name);
      pending.onInit?.();
      this._stack.push(pending);
      this._overlay.push(false);
      pending.onEnter?.(data);
    }
  }

  /** Update then draw each live scene bottom-up: from the lowest scene not under an overlay to the top. */
  private _updateStack(dt: number): void {
    const stack = this._stack;
    let from = stack.length - 1;
    if (from < 0) return;
    while (from > 0 && this._overlay[from]) from--;
    for (let i = from; i < stack.length; i++) {
      const scene = stack[i]!;
      scene.onUpdate?.(dt);
      // Its onUpdate may have taken it off the stack with go() or pop(), and destroyed it
      if (stack[i] === scene) scene.onDraw?.();
    }
  }

  private _updateTransition(dt: number): void {
    if (!this._transitionState) return;

    this._transition.update(this._transitionState, dt);

    if (this._transitionState.done) {
      if (this._transitionState.phase === 'out') {
        // Hold until preload (started concurrently in go()) resolves.
        if (!this._preloadResolved) {
          this._updateStack(dt);
          return;
        }

        this._finishOutPhase();
      } else {
        // Phase 'in' done — transition complete
        this._transitionState = null;
      }
    }

    // Still update the live scenes during transition
    this._updateStack(dt);
  }
}
