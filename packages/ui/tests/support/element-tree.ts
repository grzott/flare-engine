import { mock } from 'bun:test';
import type { ReactElement, ReactNode } from 'react';

/** A host element ('View', 'Text', 'Pressable') with every function component already called. */
export interface HostNode {
  readonly type: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: readonly HostChild[];
}

export type HostChild = HostNode | string | number;

interface ElementLike {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
}

interface MockContext {
  _current: unknown;
  readonly Provider: { readonly context: MockContext };
  readonly Consumer: 'Consumer';
}

const pendingEffects: Array<() => unknown> = [];

function childrenToArray(children: unknown): unknown[] {
  const out: unknown[] = [];
  const flatten = (node: unknown): void => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (Array.isArray(node)) {
      for (const child of node) flatten(child);
      return;
    }
    out.push(node);
  };
  flatten(children);
  return out;
}

function createContext(def: unknown): MockContext {
  const context: MockContext = {
    _current: def,
    Provider: {
      get context() {
        return context;
      },
    },
    Consumer: 'Consumer',
  };
  return context;
}

const jsx = (type: unknown, props: Record<string, unknown> | null): ElementLike => ({
  type,
  props: props ?? {},
});

// Registered at import time: a test file imports this module statically and then loads the
// component under test with `await import(...)`, so the mocks are in place before any
// `react` / `react-native` import resolves. The 'react' mock carries the full key set every
// other mock in this package carries (see the note in label-truncation.test.ts).
mock.module('react', () => ({
  Children: { toArray: childrenToArray },
  createContext,
  useContext: (ctx: MockContext) => ctx._current,
  useState: (init: unknown) => [
    typeof init === 'function' ? (init as () => unknown)() : init,
    () => {},
  ],
  useEffect: (fn: () => unknown) => {
    pendingEffects.push(fn);
  },
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown) => fn,
  useRef: (init: unknown) => ({ current: init }),
  useId: () => 'auto-id',
  Fragment: 'Fragment',
  createElement: (
    type: unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ): ElementLike => ({
    type,
    props:
      children.length === 0
        ? (props ?? {})
        : { ...props, children: children.length === 1 ? children[0] : children },
  }),
}));

mock.module('react/jsx-runtime', () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'Fragment' }));
mock.module('react/jsx-dev-runtime', () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'Fragment' }));

mock.module('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
  PixelRatio: { get: () => 1 },
}));

function isElement(node: unknown): node is ElementLike {
  return typeof node === 'object' && node !== null && 'type' in node && 'props' in node;
}

function isProvider(type: unknown): type is MockContext['Provider'] {
  return typeof type === 'object' && type !== null && 'context' in type;
}

function expand(node: unknown, out: HostChild[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    for (const child of node) expand(child, out);
    return;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(node);
    return;
  }
  if (!isElement(node)) throw new Error('element-tree: not a renderable node');
  const { type, props } = node;
  if (typeof type === 'function') {
    expand((type as (p: Record<string, unknown>) => unknown)(props), out);
    return;
  }
  if (isProvider(type)) {
    // A provider's value is visible to useContext only while its subtree renders.
    const previous = type.context._current;
    type.context._current = props.value;
    try {
      expand(props.children, out);
    } finally {
      type.context._current = previous;
    }
    return;
  }
  if (type === 'Fragment') {
    expand(props.children, out);
    return;
  }
  if (typeof type !== 'string') throw new Error('element-tree: unknown element type');
  const children: HostChild[] = [];
  expand(props.children, children);
  out.push({ type, props, children });
}

/** Element for a function component, the `.ts` stand-in for `<Component {...props} />`. */
export function h<P>(type: (props: P) => ReactNode, props: P): ReactElement<P> {
  return { type, props, key: null };
}

/** Renders to host nodes. Effects queued by this render wait for `flushEffects()`. */
export function render(node: unknown): HostChild[] {
  pendingEffects.length = 0;
  const out: HostChild[] = [];
  expand(node, out);
  return out;
}

/** `render` for a tree that must produce exactly one host element. */
export function renderRoot(node: unknown): HostNode {
  const out = render(node);
  const root = out[0];
  if (out.length !== 1 || root === undefined || typeof root !== 'object') {
    throw new Error(`element-tree: expected one host root, got ${out.length} node(s)`);
  }
  return root;
}

/** Runs the effects queued by the last `render`, in call order; returns their cleanups. */
export function flushEffects(): Array<() => void> {
  const cleanups: Array<() => void> = [];
  while (pendingEffects.length > 0) {
    const cleanup = pendingEffects.shift()?.();
    if (typeof cleanup === 'function') cleanups.push(cleanup as () => void);
  }
  return cleanups;
}

/** Every host node of `type` under (and including) `root`, depth-first in document order. */
export function findAll(root: HostNode, type: string): HostNode[] {
  const found: HostNode[] = [];
  const walk = (node: HostNode): void => {
    if (node.type === type) found.push(node);
    for (const child of node.children) {
      if (typeof child === 'object') walk(child);
    }
  };
  walk(root);
  return found;
}

/** The host child at `index`; throws when it is missing or is a text leaf. */
export function childAt(node: HostNode, index: number): HostNode {
  const child = node.children[index];
  if (child === undefined || typeof child !== 'object') {
    throw new Error(`element-tree: no host child at index ${index} of <${node.type}>`);
  }
  return child;
}

/** Concatenated text leaves under `node`. */
export function textOf(node: HostNode): string {
  let text = '';
  for (const child of node.children) {
    text += typeof child === 'object' ? textOf(child) : String(child);
  }
  return text;
}

/** The node's `style` prop merged the way React Native flattens it: later entries win. */
export function styleOf(node: HostNode): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  const merge = (style: unknown): void => {
    if (style === null || style === undefined || style === false) return;
    if (Array.isArray(style)) {
      for (const entry of style) merge(entry);
      return;
    }
    Object.assign(merged, style);
  };
  merge(node.props.style);
  return merged;
}
