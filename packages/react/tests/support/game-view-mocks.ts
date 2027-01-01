import { afterEach, beforeEach, mock } from 'bun:test';
import type { GameViewProps } from '../../src/game-view.js';

// Symbol.dispose runtime lookup, the pattern scene-texture.ts uses. The dispose
// counters below are meaningless without it, so a runtime that lacks the symbol
// stops the file here instead of letting every dispose assertion pass on zero.
const DISPOSE: symbol = (() => {
  const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
  if (dispose === undefined) {
    throw new Error('Symbol.dispose is undefined: the GameView dispose assertions need it');
  }
  return dispose;
})();

/**
 * GameView's `useState` calls in call order. The mocked `useState` names a
 * state by its position in this list, so a `useState` added to GameView must be
 * named here: `mount()` throws when the count differs.
 */
export const STATE_SLOTS = ['passes', 'viewport', 'canvasEpoch'] as const;
export type StateSlot = (typeof STATE_SLOTS)[number];

/** A rendered element as the mocked jsx runtime records it: the component (a
 *  string for every mocked Skia / RN component) plus its props, children included. */
export interface El {
  type: unknown;
  props: Record<string, unknown>;
  key: unknown;
}

function isEl(v: unknown): v is El {
  return typeof v === 'object' && v !== null && 'type' in v && 'props' in v;
}

/** Direct child elements of `el`, with nested arrays flattened and holes dropped. */
export function flatChildren(el: El): El[] {
  const out: El[] = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) visit(x);
    } else if (isEl(v)) {
      out.push(v);
    }
  };
  visit(el.props.children);
  return out;
}

/** Depth-first search for the first element whose type is `type`. */
export function findByType(root: unknown, type: string): El | null {
  if (Array.isArray(root)) {
    for (const x of root) {
      const found = findByType(x, type);
      if (found !== null) return found;
    }
    return null;
  }
  if (!isEl(root)) return null;
  if (root.type === type) return root;
  return findByType(root.props.children, type);
}

export interface MockSignal<T> {
  add(fn: (v: T) => void): () => void;
  _handler: ((v: T) => void) | null;
  _unsubscribed: boolean;
}

function makeSignal<T>(): MockSignal<T> {
  const s: MockSignal<T> = {
    _handler: null,
    _unsubscribed: false,
    add(fn) {
      s._handler = fn;
      return () => {
        s._unsubscribed = true;
      };
    },
  };
  return s;
}

export class MockLoop {
  onPreRender = makeSignal<void>();
  onLateUpdate = makeSignal<number>();
  onUpdate = makeSignal<number>();
  clock = { elapsed: 0 };
  start = () => {
    this._started = true;
  };
  stop = () => {
    this._started = false;
  };
  _started = false;
}

export class MockCamera2D {
  x = 0;
  y = 0;
  effectiveX = 0;
  effectiveY = 0;
  zoom = 1;
  rotation = 0;
  viewportWidth = 0;
  viewportHeight = 0;
  setViewportCalls: Array<{ w: number; h: number }> = [];
  updateCalls: number[] = [];
  setViewport(w: number, h: number): void {
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.setViewportCalls.push({ w, h });
  }
  update(dt: number): void {
    this.updateCalls.push(dt);
  }
}

export interface RendererCall {
  op: 'begin' | 'end' | 'applyCamera' | 'setCanvas' | 'flush';
  args?: readonly unknown[];
}

export class MockRenderer {
  calls: RendererCall[] = [];
  canvas: unknown = null;
  setCanvas(c: unknown): void {
    this.canvas = c;
    this.calls.push({ op: 'setCanvas', args: [c] });
  }
  begin(clearColor: number): void {
    this.calls.push({ op: 'begin', args: [clearColor] });
  }
  end(): void {
    this.calls.push({ op: 'end' });
  }
  applyCamera(cx: number, cy: number, zoom: number, rot: number, vw: number, vh: number): void {
    this.calls.push({ op: 'applyCamera', args: [cx, cy, zoom, rot, vw, vh] });
  }
}

export class MockBatch {
  flushCalls = 0;
  renderer: MockRenderer | null = null;
  drawAtlas: unknown = null;
  flush(drawAtlas: unknown, renderer: MockRenderer): void {
    this.flushCalls++;
    this.drawAtlas = drawAtlas;
    this.renderer = renderer;
    renderer.calls.push({ op: 'flush' });
  }
}

export class MockInput {
  updateCalls = 0;
  pointerDownCalls: Array<{ id: number; x: number; y: number }> = [];
  pointerMoveCalls: Array<{ id: number; x: number; y: number }> = [];
  pointerUpCalls: Array<{ id: number; x: number; y: number }> = [];
  touches: Array<{ id: number; position: { x: number; y: number } }> = [];

  update(): void {
    this.updateCalls++;
  }

  onPointerDown(id: number, x: number, y: number): void {
    this.pointerDownCalls.push({ id, x, y });
    this.track(id, x, y);
  }

  onPointerMove(id: number, x: number, y: number): void {
    this.pointerMoveCalls.push({ id, x, y });
    this.track(id, x, y);
  }

  private track(id: number, x: number, y: number): void {
    const touch = this.touches.find((t) => t.id === id);
    if (touch === undefined) {
      this.touches.push({ id, position: { x, y } });
    } else {
      touch.position.x = x;
      touch.position.y = y;
    }
  }

  onPointerUp(id: number, x: number, y: number): void {
    this.pointerUpCalls.push({ id, x, y });
    const idx = this.touches.findIndex((t) => t.id === id);
    if (idx !== -1) this.touches.splice(idx, 1);
  }
}

/** What a test sets before `mount()`. A fresh object before each test. */
export interface RigEnv {
  /** `Platform.OS`. GameView branches the scene capture and the postfx path on it. */
  platformOS: string;
  /** `PixelRatio.get()`. */
  pixelRatio: number;
  /** What the mocked `useContext` returns, for every context. */
  contextValue: unknown;
  /** Seed for the `passes` state, so a mount renders a postfx tree directly. Null keeps GameView's own. */
  passes: readonly unknown[] | null;
  /** Seed for the viewport state, as if a layout had already happened. */
  viewport: { w: number; h: number } | null;
  /** Seed for the `<Canvas>` key state. */
  canvasEpoch: number | null;
  /** What the mocked bridge's `hasPostFxBinding()` returns. */
  hasPostFxBinding: boolean;
  /** What the mocked bridge's `buildPostFxPasses()` returns each frame. */
  buildPasses: () => readonly unknown[];
  /** What the mocked bridge's `compilePostFxPasses()` returns each frame. */
  compilePasses: () => readonly unknown[];
  /**
   * `Skia.Surface.MakeOffscreen` logs the call and fails, as when the GPU cannot allocate: `true`
   * returns null (react-native-skia 2), `'throws'` throws (react-native-skia 3).
   */
  makeOffscreenFails: boolean | 'throws';
}

/** Everything one mount recorded. A fresh object per `mount()`. */
export interface RigRun {
  /** The element tree the latest render returned. */
  tree: unknown;
  /** Props of the container View (the one carrying the responder handlers). */
  containerProps: Record<string, unknown> | null;
  loop: MockLoop | null;
  camera: MockCamera2D | null;
  renderer: MockRenderer | null;
  batch: MockBatch | null;
  input: MockInput | null;
  /** The bridge the mocked createFrameRenderer returned. */
  bridge: { canvas: unknown; drawAtlas: unknown } | null;
  /** Queries the mocked World registered and has not removed, in creation order. */
  registeredQueries: unknown[];
  /** Every instance the mocked engine constructors produced, by GameContextValue key. */
  constructed: Record<string, unknown[]>;
  /** The arguments the latest instance of each was constructed with. */
  constructorArgs: Record<string, unknown[]>;
  /** What each state's setter was handed, in call order. */
  setArgs: Record<StateSlot, unknown[]>;
  /** Shared values in creation order. GameView creates sceneImage first. */
  sharedValues: Array<{ value: unknown }>;
  /** Assignments to any shared value's `.value`. */
  sharedValueSetCount: number;
  sharedValueLastSet: unknown;
  /** Every `scheduleOnUI(fn, ...args)` call. The mock records it and does not run `fn`. */
  scheduledOnUI: Array<{ fn: unknown; args: unknown[] }>;
  makeOffscreenCalls: Array<{ width: number; height: number }>;
  /** Pictures the bridge finished recording and the ones an offscreen surface drew, in order. */
  finishedPictures: unknown[];
  drawnPictures: unknown[];
  drawPictureCount: number;
  surfaceFlushCount: number;
  redrawCount: number;
  surfaceDisposeCount: number;
  makeNonTextureImageCount: number;
  paintCount: number;
  paintBlendModes: number[];
  paintDisposeCount: number;
  drawRectCount: number;
  drawRectLast: { x: number; y: number; width: number; height: number } | null;
  beginRecordingBounds: Array<{ width: number; height: number }>;
  /** The x factor of every `scale()` a recording canvas received: the pixel density baked in. */
  recordingScales: number[];
  /** The time argument of every `bridge.beginFrame()`. */
  beginFrameTimes: number[];
  buildPassesCalls: number;
  compilePassesCalls: unknown[][];
  /** Live `Dimensions` listeners. A subscription's `remove()` drops its listener. */
  dimensionsListeners: Array<() => void>;
  dimensionsEvents: string[];
  /** First argument of every `console.warn` since the mount. */
  warnings: string[];
}

export interface MountOptions {
  /** Assigned to the container View's ref between the render and its effects, as React does. */
  host?: unknown;
}

export interface GameViewRig {
  /** The current test's settings. */
  readonly env: RigEnv;
  /** The state of the latest mount. */
  readonly run: RigRun;
  /** Render GameView with fresh hook state, then run its effects. Returns the new `run`. */
  mount(props?: GameViewProps, options?: MountOptions): RigRun;
  /**
   * Render again with the hook state kept, then run the effects whose deps
   * changed. State setters store their value and never render by themselves.
   */
  rerender(): void;
  /** Run every effect cleanup, last effect first. */
  unmount(): void;
  /**
   * Run every effect cleanup, then every effect again, with the hook state
   * kept: what React StrictMode does to a newly mounted component in development.
   */
  remountEffects(): void;
  /** One frame: invoke the loop's onPreRender handler. */
  tick(): void;
  fireDimensionsChange(): void;
  /** Run the last scheduled native capture, as the UI thread would. */
  runScheduledCapture(): void;
}

function freshEnv(): RigEnv {
  return {
    platformOS: 'ios',
    pixelRatio: 1,
    contextValue: null,
    passes: null,
    viewport: null,
    canvasEpoch: null,
    hasPostFxBinding: false,
    buildPasses: () => [],
    compilePasses: () => [],
    makeOffscreenFails: false,
  };
}

function freshRun(): RigRun {
  return {
    tree: null,
    containerProps: null,
    loop: null,
    camera: null,
    renderer: null,
    batch: null,
    input: null,
    bridge: null,
    registeredQueries: [],
    constructed: {},
    constructorArgs: {},
    setArgs: { passes: [], viewport: [], canvasEpoch: [] },
    sharedValues: [],
    sharedValueSetCount: 0,
    sharedValueLastSet: null,
    scheduledOnUI: [],
    makeOffscreenCalls: [],
    finishedPictures: [],
    drawnPictures: [],
    drawPictureCount: 0,
    surfaceFlushCount: 0,
    redrawCount: 0,
    surfaceDisposeCount: 0,
    makeNonTextureImageCount: 0,
    paintCount: 0,
    paintBlendModes: [],
    paintDisposeCount: 0,
    drawRectCount: 0,
    drawRectLast: null,
    beginRecordingBounds: [],
    recordingScales: [],
    beginFrameTimes: [],
    buildPassesCalls: 0,
    compilePassesCalls: [],
    dimensionsListeners: [],
    dimensionsEvents: [],
    warnings: [],
  };
}

function seedMatches(slot: StateSlot, initial: unknown): boolean {
  if (slot === 'passes') return Array.isArray(initial);
  if (slot === 'canvasEpoch') return typeof initial === 'number';
  return typeof initial === 'object' && initial !== null && 'w' in initial && 'h' in initial;
}

function depsChanged(
  prev: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (prev === undefined || next === undefined || prev.length !== next.length) return true;
  return prev.some((value, i) => !Object.is(value, next[i]));
}

interface EffectSlot {
  ran: boolean;
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | undefined;
}

interface MemoSlot {
  deps: readonly unknown[] | undefined;
  value: unknown;
}

interface StateHook {
  value: unknown;
  set: (next: unknown) => void;
}

/**
 * Mock every module GameView imports, then load GameView.
 *
 * `mock.module` is process-global and must run before the module under test is
 * first imported, so each test file awaits this at its own module scope and
 * only then imports anything else from `src/`. The returned rig resets `env`
 * and `run` before each test of the calling file.
 *
 * The mocked React is a minimal hook runtime: hooks are slots in call order,
 * `useMemo` / `useCallback` / `useEffect` honour their deps, and state lives
 * across `rerender()`.
 */
export async function installGameViewMocks(): Promise<GameViewRig> {
  let env = freshEnv();
  let run = freshRun();
  let props: GameViewProps = {};

  let slots: unknown[] = [];
  let cursor = 0;
  let stateCursor = 0;
  let effects: EffectSlot[] = [];
  let pendingEffects: Array<() => void> = [];

  function useSlot<T>(create: () => T): T {
    const index = cursor++;
    if (index === slots.length) slots.push(create());
    return slots[index] as T;
  }

  function useMemo(fn: () => unknown, deps?: readonly unknown[]): unknown {
    const isNew = cursor === slots.length;
    const slot = useSlot<MemoSlot>(() => ({ deps, value: fn() }));
    if (!isNew && depsChanged(slot.deps, deps)) slot.value = fn();
    slot.deps = deps;
    return slot.value;
  }

  function trackConstructed(key: string, instance: unknown, args: unknown[]): void {
    const instances = run.constructed[key] ?? [];
    instances.push(instance);
    run.constructed[key] = instances;
    run.constructorArgs[key] = args;
  }

  mock.module('react', () => ({
    createElement: () => null,
    createContext: () => ({ Provider: 'Provider', Consumer: 'Consumer' }),
    useContext: () => env.contextValue,
    useRef: (init: unknown) => useSlot(() => ({ current: init })),
    useMemo,
    useCallback: (fn: unknown, deps?: readonly unknown[]) => useMemo(() => fn, deps),
    useEffect: (fn: () => undefined | (() => void), deps?: readonly unknown[]) => {
      const slot = useSlot<EffectSlot>(() => {
        const created: EffectSlot = { ran: false, deps: undefined, cleanup: undefined };
        effects.push(created);
        return created;
      });
      if (!slot.ran || depsChanged(slot.deps, deps)) {
        pendingEffects.push(() => {
          slot.cleanup?.();
          const cleanup = fn();
          slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        });
      }
      slot.ran = true;
      slot.deps = deps;
    },
    useState: (init: unknown) => {
      const name = STATE_SLOTS[stateCursor++];
      const hook = useSlot<StateHook>(() => {
        const initial = typeof init === 'function' ? (init as () => unknown)() : init;
        const created: StateHook = {
          value: initial,
          set: (next) => {
            if (name !== undefined) run.setArgs[name].push(next);
            created.value =
              typeof next === 'function' ? (next as (v: unknown) => unknown)(created.value) : next;
          },
        };
        if (name !== undefined) {
          if (!seedMatches(name, initial)) {
            throw new Error(
              `GameView's useState order changed: '${name}' got ${JSON.stringify(initial)}. Update STATE_SLOTS.`,
            );
          }
          created.value = env[name] ?? initial;
        }
        return created;
      });
      return [hook.value, hook.set];
    },
  }));

  function recordElement(
    type: unknown,
    elProps: Record<string, unknown> | null,
    key?: unknown,
  ): El {
    if (
      run.containerProps === null &&
      type === 'View' &&
      elProps !== null &&
      'onStartShouldSetResponder' in elProps
    ) {
      run.containerProps = elProps;
    }
    return { type, props: elProps ?? {}, key };
  }

  const jsxMock = {
    jsx: recordElement,
    jsxs: recordElement,
    jsxDEV: recordElement,
    Fragment: null,
  };
  mock.module('react/jsx-runtime', () => jsxMock);
  mock.module('react/jsx-dev-runtime', () => jsxMock);

  mock.module('react-native', () => ({
    View: 'View',
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    PixelRatio: { get: () => env.pixelRatio },
    Dimensions: {
      addEventListener: (type: string, listener: () => void) => {
        const listeners = run.dimensionsListeners;
        run.dimensionsEvents.push(type);
        listeners.push(listener);
        return {
          remove: () => {
            const i = listeners.indexOf(listener);
            if (i !== -1) listeners.splice(i, 1);
          },
        };
      },
    },
    Platform: {
      get OS() {
        return env.platformOS;
      },
    },
  }));

  // useSafeAreaInsets() throws when no <SafeAreaProvider> is mounted, which is
  // always the case here. GameView must read SafeAreaInsetsContext through
  // useContext instead, so the mocked hook throws the way the real one would.
  mock.module('react-native-safe-area-context', () => ({
    SafeAreaInsetsContext: 'SafeAreaInsetsContext',
    useSafeAreaInsets: () => {
      throw new Error(
        'No safe area value available. Make sure you are rendering `<SafeAreaProvider>` at the top of your app.',
      );
    },
  }));

  mock.module('react-native-reanimated', () => ({
    useSharedValue: (init: unknown) =>
      useSlot(() => {
        let current = init;
        const shared = {
          get value() {
            return current;
          },
          set value(next: unknown) {
            current = next;
            run.sharedValueSetCount++;
            run.sharedValueLastSet = next;
          },
        };
        run.sharedValues.push(shared);
        return shared;
      }),
  }));

  // ADR-0002: the native capture dispatches through `scheduleOnUI` from
  // react-native-worklets. The real one hops to the UI thread, so the mock
  // records the dispatch and does not run the worklet: most assertions are
  // about which thread the capture is scheduled on, not what it draws. Tests of
  // the worklet body run the recorded dispatch through runScheduledCapture().
  mock.module('react-native-worklets', () => ({
    scheduleOnUI: (fn: unknown, ...args: unknown[]) => {
      run.scheduledOnUI.push({ fn, args });
    },
  }));

  mock.module('@shopify/react-native-skia', () => ({
    Canvas: 'Canvas',
    Image: 'Image',
    ImageShader: 'ImageShader',
    // GameView does not import Picture. It is exported so that a tree rendering
    // one would be recorded as a 'Picture' element instead of failing to link.
    Picture: 'Picture',
    Rect: 'Rect',
    RuntimeShader: 'RuntimeShader',
    Shader: 'Shader',
    FilterMode: { Nearest: 0, Linear: 1 },
    MipmapMode: { None: 0, Nearest: 1, Linear: 2 },
    useCanvasRef: () =>
      useSlot(() => ({
        current: {
          redraw: () => {
            run.redrawCount++;
          },
        },
      })),
    Skia: {
      Surface: {
        MakeOffscreen: (width: number, height: number) => {
          run.makeOffscreenCalls.push({ width, height });
          if (env.makeOffscreenFails === 'throws') throw new Error('mock: no offscreen surface');
          if (env.makeOffscreenFails) return null;
          return {
            getCanvas: () => ({
              drawPicture: (picture: unknown) => {
                run.drawPictureCount++;
                run.drawnPictures.push(picture);
              },
              drawRect: (rect: { x: number; y: number; width: number; height: number }) => {
                run.drawRectCount++;
                run.drawRectLast = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
              },
            }),
            flush: () => {
              run.surfaceFlushCount++;
            },
            makeImageSnapshot: () => {
              const snapshot: Record<string | symbol, unknown> = {
                kind: 'snapshot',
                makeNonTextureImage: () => {
                  run.makeNonTextureImageCount++;
                  return {};
                },
                makeShaderOptions: () => ({
                  kind: 'srcShader',
                  from: snapshot,
                  [DISPOSE]: () => {},
                }),
                [DISPOSE]: () => {},
              };
              return snapshot;
            },
            [DISPOSE]: () => {
              run.surfaceDisposeCount++;
            },
          };
        },
      },
      XYWHRect: (x: number, y: number, w: number, h: number) => {
        const r = {
          x,
          y,
          width: w,
          height: h,
          setXYWH(nx: number, ny: number, nw: number, nh: number) {
            r.x = nx;
            r.y = ny;
            r.width = nw;
            r.height = nh;
          },
        };
        return r;
      },
      RSXform: () => ({ set: () => {} }),
      Paint: () => {
        run.paintCount++;
        return {
          setColorFilter: () => {},
          setShader: () => {},
          setAlphaf: () => {},
          setColor: () => {},
          setImageFilter: () => {},
          setBlendMode: (mode: number) => {
            run.paintBlendModes.push(mode);
          },
          [DISPOSE]: () => {
            run.paintDisposeCount++;
          },
        };
      },
      PictureRecorder: () => ({
        beginRecording: (bounds: { width: number; height: number }) => {
          if (bounds !== undefined) {
            run.beginRecordingBounds.push({ width: bounds.width, height: bounds.height });
          }
          return {
            save: () => 0,
            restore: () => {},
            translate: () => {},
            scale: (sx: number) => {
              run.recordingScales.push(sx);
            },
            rotate: () => {},
            clear: () => {},
            drawAtlas: () => {},
          };
        },
        finishRecordingAsPicture: () => {
          const picture = {};
          run.finishedPictures.push(picture);
          return picture;
        },
      }),
    },
  }));

  mock.module('@flare-engine/core', () => ({
    GameLoop: class extends MockLoop {
      constructor(...args: unknown[]) {
        super();
        run.loop = this;
        trackConstructed('loop', this, args);
      }
    },
  }));

  mock.module('@flare-engine/ecs', () => ({
    World: class {
      constructor(...args: unknown[]) {
        trackConstructed('world', this, args);
      }
      query(..._defs: unknown[]): unknown {
        const query = { [Symbol.iterator]: () => [][Symbol.iterator]() };
        run.registeredQueries.push(query);
        return query;
      }
      removeQuery(query: unknown): void {
        const i = run.registeredQueries.indexOf(query);
        if (i !== -1) run.registeredQueries.splice(i, 1);
      }
    },
    Position: { id: 0, bit: 1, name: 'Position', create: () => ({ x: 0, y: 0 }) },
    // @flare-engine/render's dist imports these by name, so the mock must
    // export them for that module to link.
    defineComponent: () => ({}),
    definePrefab: () => ({}),
    defineSystem: () => ({}),
  }));

  mock.module('@flare-engine/render', () => ({
    Camera2D: class extends MockCamera2D {
      constructor(...args: unknown[]) {
        super();
        run.camera = this;
        trackConstructed('camera', this, args);
      }
    },
    Renderer: class extends MockRenderer {
      constructor(...args: unknown[]) {
        super();
        run.renderer = this;
        trackConstructed('renderer', this, args);
      }
    },
    SpriteBatch: class extends MockBatch {
      constructor(...args: unknown[]) {
        super();
        run.batch = this;
        trackConstructed('batch', this, args);
      }
    },
    flashIntensity: (effect: { duration: number; elapsed: number }) => {
      if (effect.duration <= 0) return 0;
      return Math.max(0, 1 - effect.elapsed / effect.duration);
    },
    Sprite: { id: 1, bit: 2, name: 'Sprite', create: () => ({}) },
    createRenderSystem: () => Object.assign(() => {}, { dispose: () => {} }),
    createFrameRenderer: (skia: {
      XYWHRect: (
        x: number,
        y: number,
        w: number,
        h: number,
      ) => {
        setXYWH: (x: number, y: number, w: number, h: number) => void;
      };
      PictureRecorder: () => {
        beginRecording: (b: unknown) => { scale: (sx: number, sy: number) => void };
        finishRecordingAsPicture: () => unknown;
      };
    }) => {
      const recorder = skia.PictureRecorder();
      const bounds = skia.XYWHRect(0, 0, 0, 0);
      let cur: { scale: (sx: number, sy: number) => void } | null = null;
      const canvas = {
        save: () => 0,
        restore: () => {},
        translate: () => {},
        scale: (sx: number, sy: number) => {
          cur?.scale(sx, sy);
        },
        rotate: () => {},
        clear: () => {},
      };
      const bridge = {
        canvas,
        beginFrame: (w: number, h: number, t = 0, pd = 1) => {
          run.beginFrameTimes.push(t);
          if (w === 0 || h === 0) return;
          bounds.setXYWH(0, 0, w * pd, h * pd);
          cur = recorder.beginRecording(bounds);
          if (pd !== 1) cur.scale(pd, pd);
        },
        drawAtlas: () => {},
        buildPostFxPasses: () => {
          run.buildPassesCalls++;
          return env.buildPasses();
        },
        compilePostFxPasses: (...args: unknown[]) => {
          run.compilePassesCalls.push(args);
          return env.compilePasses();
        },
        setPostFxBinding: () => {},
        hasPostFxBinding: () => env.hasPostFxBinding,
        endFrame: () => {
          if (cur === null) return null;
          cur = null;
          return recorder.finishRecordingAsPicture();
        },
      };
      run.bridge = bridge;
      return bridge;
    },
    WATER_SKSL: '',
    FOG_SKSL: '',
    FIRE_SKSL: '',
    ROOFS_CITY_SKSL: '',
    FOREST_CANOPY_SKSL: '',
    RIVER_WAVE_SKSL: '',
    MOON_CRATER_SKSL: '',
    CAVE_INTERIOR_SKSL: '',
    MOUNTAIN_HILLS_SKSL: '',
    fire: () => ({ type: 'fire', color: {}, tipColor: {}, speed: 1, intensity: 0.8 }),
  }));

  mock.module('@flare-engine/audio', () => ({
    AudioManager: class {
      constructor(...args: unknown[]) {
        trackConstructed('audio', this, args);
      }
    },
  }));

  mock.module('@flare-engine/input', () => ({
    InputManager: class extends MockInput {
      constructor(...args: unknown[]) {
        super();
        run.input = this;
        trackConstructed('input', this, args);
      }
    },
    createJoystickState: () => ({ active: false, offset: { x: 0, y: 0 }, pointerId: null }),
    releaseJoystick: (s: unknown) => s,
    updateJoystick: (s: unknown) => s,
    createButtonState: () => ({ pressed: false, justPressed: false, justReleased: false }),
    pressButton: (s: unknown) => s,
    releaseButton: (s: unknown) => s,
    resetButtonFrame: (s: unknown) => s,
  }));

  mock.module('@flare-engine/assets', () => ({
    AssetManager: class {
      constructor(...args: unknown[]) {
        trackConstructed('assets', this, args);
      }
    },
  }));

  mock.module('@flare-engine/scene', () => ({
    SceneManager: class {
      constructor(...args: unknown[]) {
        trackConstructed('scenes', this, args);
      }
    },
  }));

  const { GameView } = await import('../../src/game-view.js');

  function render(): void {
    cursor = 0;
    stateCursor = 0;
    run.containerProps = null;
    run.tree = GameView(props);
    if (stateCursor !== STATE_SLOTS.length) {
      throw new Error(
        `GameView called useState ${stateCursor} times, STATE_SLOTS names ${STATE_SLOTS.length}. Update STATE_SLOTS.`,
      );
    }
  }

  function flushEffects(): void {
    const pending = pendingEffects;
    pendingEffects = [];
    for (const runEffect of pending) runEffect();
  }

  function resetHooks(): void {
    slots = [];
    effects = [];
    pendingEffects = [];
  }

  let warn: typeof console.warn | null = null;

  beforeEach(() => {
    env = freshEnv();
    run = freshRun();
    props = {};
    resetHooks();
    warn = console.warn;
    console.warn = (...args: Parameters<typeof console.warn>) => {
      run.warnings.push(String(args[0]));
    };
  });

  afterEach(() => {
    if (warn !== null) {
      console.warn = warn;
      warn = null;
    }
  });

  return {
    get env() {
      return env;
    },
    get run() {
      return run;
    },
    mount(nextProps = {}, options = {}) {
      run = freshRun();
      props = nextProps;
      resetHooks();
      render();
      if (options.host !== undefined) {
        (run.containerProps?.ref as { current: unknown }).current = options.host;
      }
      flushEffects();
      return run;
    },
    rerender() {
      render();
      flushEffects();
    },
    unmount() {
      for (const effect of effects.reverse()) {
        effect.cleanup?.();
        effect.cleanup = undefined;
      }
      resetHooks();
    },
    remountEffects() {
      for (const effect of effects) {
        effect.cleanup?.();
        effect.cleanup = undefined;
        effect.ran = false;
      }
      render();
      flushEffects();
    },
    tick() {
      const handler = run.loop?.onPreRender._handler;
      if (handler == null) throw new Error('tick() before mount(): no onPreRender handler');
      handler();
    },
    fireDimensionsChange() {
      for (const listener of run.dimensionsListeners.slice()) listener();
    },
    runScheduledCapture() {
      const last = run.scheduledOnUI.at(-1);
      if (last === undefined) throw new Error('no capture was scheduled');
      (last.fn as (...args: unknown[]) => void)(...last.args);
    },
  };
}
