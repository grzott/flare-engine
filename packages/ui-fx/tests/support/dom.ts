import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { act, type ReactNode } from 'react';

export interface Rendered {
  container: HTMLElement;
  rerender(el: ReactNode): void;
  unmount(): void;
}

const FRAME_MS = 1000 / 60;

const pendingFrames = new Map<number, FrameRequestCallback>();
let nextFrameId = 1;
let frameTime = 0;

/**
 * Registers happy-dom globals. Call it before `render`, at the top of a test file.
 *
 * `requestAnimationFrame` becomes a manual queue that only `flushFrames` drains. happy-dom's own
 * fires on the next macrotask, so a loop that re-requests a frame never lets an async `act` settle.
 */
export const installDom = (): void => {
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register();
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  pendingFrames.clear();
  frameTime = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const id = nextFrameId++;
    pendingFrames.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pendingFrames.delete(id);
  };
};

// react-dom probes `window` once, while its module evaluates. A static import would run before
// `installDom()`, so the client is loaded on first use instead.
const loadClient = (): typeof import('react-dom/client') => require('react-dom/client');

export const render = (el: ReactNode): Rendered => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = loadClient().createRoot(container);
  act(() => {
    root.render(el);
  });
  return {
    container,
    rerender(next) {
      act(() => {
        root.render(next);
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
};

export interface Mounter {
  /** Renders `el` into a new container, and remembers it for `unmountAll`. */
  mount(el: ReactNode): Rendered;
  /** Unmounts `r` now and forgets it. Every other root stays for `unmountAll`. */
  unmount(r: Rendered): void;
  /** Unmounts every root still mounted. Call it from the file's `afterEach`. */
  unmountAll(): void;
}

/** The roots one test file mounts, so that none outlives the test that mounted it. */
export const createMounter = (): Mounter => {
  const mounted = new Set<Rendered>();
  const unmount = (r: Rendered): void => {
    if (mounted.delete(r)) r.unmount();
  };
  return {
    mount(el) {
      const r = render(el);
      mounted.add(r);
      return r;
    },
    unmount,
    unmountAll() {
      for (const r of [...mounted]) unmount(r);
    },
  };
};

const MAX_NAME_CHARS = 60;
const MAX_MARKUP_CHARS = 200;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, 'nodeType') === 'number';

/** A node as a tag, its `data-testid` and the start of its markup. Other values by type alone. */
const describeNode = (value: unknown): string => {
  if (value === null || value === undefined) return String(value);
  if (!isNode(value)) {
    return `not a node (${typeof value === 'object' ? value.constructor?.name : typeof value})`;
  }
  if (value.nodeType !== 1) {
    return `${value.nodeName} ${clip(value.textContent ?? '', MAX_MARKUP_CHARS)}`;
  }
  const element = value as Element;
  const testId = element.getAttribute('data-testid');
  const name =
    testId === null ? element.localName : `${element.localName}[data-testid="${testId}"]`;
  return `${clip(name, MAX_NAME_CHARS)} ${clip(element.outerHTML, MAX_MARKUP_CHARS)}`;
};

// A failed `expect(node).toBe(other)` makes bun print both nodes, and with them the document and
// window they hang off: megabytes at best. These checks compare with `===` and throw an `Error`
// that holds text only.
const nodeFailure = (title: string, expected: string, received: string): Error =>
  new Error(`${title}\n  expected: ${expected}\n  received: ${received}`);

/**
 * Passes when `actual` is `expected` itself. Use it for every comparison of a DOM node, `null` and
 * `undefined` included: `expectSameNode(find('row'), null)` for a node that must be gone.
 */
export const expectSameNode = (actual: unknown, expected: Node | null | undefined): void => {
  if (actual === expected) return;
  throw nodeFailure('expected the same node', describeNode(expected), describeNode(actual));
};

/** Passes when `actual` is anything but `unexpected` itself. */
export const expectNotSameNode = (actual: unknown, unexpected: Node | null | undefined): void => {
  if (actual !== unexpected) return;
  throw nodeFailure(
    'expected a different node',
    `not ${describeNode(unexpected)}`,
    describeNode(actual),
  );
};

/**
 * Passes when `actual` holds the nodes of `expected`, each one itself, in the same order. A failure
 * describes the first index that differs, never the lists.
 */
export const expectSameNodes = (
  actual: ArrayLike<unknown>,
  expected: readonly (Node | null | undefined)[],
): void => {
  const shared = Math.min(actual.length, expected.length);
  let at = 0;
  while (at < shared && actual[at] === expected[at]) at++;
  if (at === actual.length && at === expected.length) return;
  throw nodeFailure(
    `expected the same nodes (expected ${expected.length}, received ${actual.length}), first difference at index ${at}`,
    at < expected.length ? describeNode(expected[at]) : 'nothing',
    at < actual.length ? describeNode(actual[at]) : 'nothing',
  );
};

/** How many animation frames are requested and not yet run or cancelled. */
export const pendingFrameCount = (): number => pendingFrames.size;

/**
 * Runs `n` animation frames and flushes the React work they schedule. Each frame calls the
 * callbacks requested before it, with a timestamp on a virtual 60 Hz clock that starts at 0.
 */
export const flushFrames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    frameTime += FRAME_MS;
    const due = [...pendingFrames.values()];
    pendingFrames.clear();
    await act(async () => {
      for (const callback of due) callback(frameTime);
    });
  }
};
