import { afterEach, expect, test } from 'bun:test';
import { act, type ReactNode, StrictMode, useLayoutEffect } from 'react';
import { fade } from '../../src/core/presets';
import type { PresetRef } from '../../src/core/registry';
import { type PresenceEntry, useFlarePresenceList } from '../../src/runtime/list-presence';
import {
  ListRow,
  type ListScope,
  rowId,
  useListScope,
  useRowEnter,
} from '../../src/runtime/list-rows';
import { FlareContext } from '../../src/runtime/provider-context';
import { createDiscardedTransition } from '../support/discarded-transition';
import { createMounter, installDom, type Rendered } from '../support/dom';
import { createTestContext } from '../support/fakes';

installDom();

const ENTER = fade();
const STAGGER = 0.04;

const keyOf = (id: string): string => id;

/** `key:phase` of every row the list holds, mounted or not, as of its last render. */
let held: string[] = [];
let entriesNow: readonly PresenceEntry<string>[] = [];
/** How many times the list has rendered. */
let renders = 0;
/** The `enter` each row was given when it mounted, by key. */
const played = new Map<string, PresetRef | undefined>();

interface RowProps {
  scope: ListScope;
  id: string;
  entry: PresenceEntry<string>;
}

function Row({ scope, id, entry }: RowProps): ReactNode {
  const enter = useRowEnter(scope, id, entry.phase === 'idle' ? undefined : ENTER);
  useLayoutEffect(() => {
    played.set(entry.key, enter);
  }, [entry.key, enter]);
  return (
    <ListRow isPresent={entry.phase !== 'exit'} release={entry.release}>
      <span data-key={entry.key} />
    </ListRow>
  );
}

interface ListProps {
  ids: readonly string[];
  /** Positions of the first and the last row the list mounts, as a virtualised list's window. */
  window?: readonly [number, number];
  stagger?: number;
}

/** A list that mounts only the rows inside `window`, built on the hooks every list adapter uses. */
function WindowedList({ ids, window, stagger }: ListProps): ReactNode {
  const entries = useFlarePresenceList(ids, keyOf);
  const scope = useListScope(entries, stagger);
  held = entries.map((entry) => `${entry.key}:${entry.phase}`);
  entriesNow = entries;
  renders++;
  const [first, last] = window ?? [0, entries.length - 1];
  return entries
    .slice(first, last + 1)
    .map((entry) => <Row key={rowId(entry)} scope={scope} id={rowId(entry)} entry={entry} />);
}

const context = createTestContext();

const tree = (props: ListProps): ReactNode => (
  <FlareContext.Provider value={context}>
    <WindowedList {...props} />
  </FlareContext.Provider>
);

const { mount, unmountAll } = createMounter();

afterEach(() => {
  unmountAll();
  held = [];
  entriesNow = [];
  renders = 0;
  played.clear();
});

const mountedRows = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-key]')].map((el) => el.getAttribute('data-key') ?? '');

const entryOf = (key: string): PresenceEntry<string> => {
  const entry = entriesNow.find((e) => e.key === key);
  if (entry === undefined) throw new Error(`no entry for "${key}"`);
  return entry;
};

/** Seconds the enter the row under `key` was given waits before it starts. */
const waitOf = (key: string): number => {
  const enter = played.get(key);
  if (enter === ENTER) return 0;
  if (typeof enter === 'object' && enter.kind === 'timeline') return enter.entries[0]?.start ?? -1;
  throw new Error(`row "${key}" was given no enter`);
};

test('a row that leaves the data before the list ever mounted it is released at once', () => {
  const r = mount(tree({ ids: ['a', 'b', 'c', 'd', 'e'], window: [0, 0] }));
  expect(mountedRows(r)).toEqual(['a']);

  r.rerender(tree({ ids: ['a'], window: [0, 0] }));
  expect(held).toEqual(['a:idle']);
});

test('a row the list unmounted before its key left the data is released at once', () => {
  const r = mount(tree({ ids: ['a', 'b', 'c'] }));
  expect(mountedRows(r)).toEqual(['a', 'b', 'c']);
  r.rerender(tree({ ids: ['a', 'b', 'c'], window: [0, 0] }));
  expect(held).toEqual(['a:idle', 'b:idle', 'c:idle']);

  r.rerender(tree({ ids: ['a'], window: [0, 0] }));
  expect(held).toEqual(['a:idle']);
});

test('a bulk deletion outside the window releases every such row in one more render', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => `k${i}`);
  const r = mount(tree({ ids, window: [0, 9] }));
  renders = 0;

  r.rerender(tree({ ids: ids.filter((_, i) => i % 2 === 0 && i < 12), window: [0, 9] }));
  expect(held).toEqual([
    'k0:idle',
    'k1:exit',
    'k2:idle',
    'k3:exit',
    'k4:idle',
    'k5:exit',
    'k6:idle',
    'k7:exit',
    'k8:idle',
    'k9:exit',
    'k10:idle',
  ]);
  expect(renders).toBe(2);
});

test('only the unmounted rows go at once: a mounted row that leaves the data waits for its release', () => {
  const r = mount(tree({ ids: ['a', 'b', 'c', 'd'], window: [0, 1] }));
  expect(mountedRows(r)).toEqual(['a', 'b']);

  r.rerender(tree({ ids: ['a'], window: [0, 1] }));
  expect(held).toEqual(['a:idle', 'b:exit']);
  expect(mountedRows(r)).toEqual(['a', 'b']);

  act(() => entryOf('b').release());
  expect(held).toEqual(['a:idle']);
});

test('a row mounted in the commit that takes its key out of the data waits for its release', () => {
  const r = mount(tree({ ids: ['a', 'b'], window: [0, 0] }));
  r.rerender(tree({ ids: ['a'], window: [0, 1] }));
  expect(held).toEqual(['a:idle', 'b:exit']);
  expect(mountedRows(r)).toEqual(['a', 'b']);
});

test('a key that comes back before the list mounted its exiting row is a new row', () => {
  const r = mount(tree({ ids: ['a', 'b'], window: [0, 0] }));
  r.rerender(tree({ ids: ['a'], window: [0, 0] }));
  expect(held).toEqual(['a:idle']);

  r.rerender(tree({ ids: ['a', 'b'] }));
  expect(held).toEqual(['a:idle', 'b:enter']);
  expect(waitOf('b')).toBe(0);
});

test('StrictMode: a mounted row that leaves the data still waits for its release', () => {
  const r = mount(<StrictMode>{tree({ ids: ['a', 'b', 'c'], window: [0, 1] })}</StrictMode>);
  r.rerender(<StrictMode>{tree({ ids: ['a'], window: [0, 1] })}</StrictMode>);
  expect(held).toEqual(['a:idle', 'b:exit']);

  act(() => entryOf('b').release());
  expect(held).toEqual(['a:idle']);
});

test('stagger counts the rows of one commit from 0, and from 0 again in the next', () => {
  const r = mount(tree({ ids: ['a'], stagger: STAGGER }));
  r.rerender(tree({ ids: ['a', 'b', 'c'], stagger: STAGGER }));
  expect([waitOf('b'), waitOf('c')]).toEqual([0, STAGGER]);

  r.rerender(tree({ ids: ['a', 'b', 'c', 'd'], stagger: STAGGER }));
  expect(waitOf('d')).toBe(0);
});

test('StrictMode: a row keeps its place in the stagger through the double render', () => {
  const r = mount(<StrictMode>{tree({ ids: ['a'], stagger: STAGGER })}</StrictMode>);
  r.rerender(<StrictMode>{tree({ ids: ['a', 'b', 'c'], stagger: STAGGER })}</StrictMode>);
  expect([waitOf('b'), waitOf('c')]).toEqual([0, STAGGER]);
});

const { Transitions, transitionTo, tick } = createDiscardedTransition((ids) => (
  <FlareContext.Provider value={context}>
    <WindowedList ids={ids} stagger={STAGGER} />
  </FlareContext.Provider>
));

test('the rows of a render React discarded do not delay the rows of the next commit', async () => {
  const r = mount(<Transitions initial={['a']} suspendOn="x" />);
  await transitionTo(['a', 'x', 'y', 'w']);
  expect(mountedRows(r)).toEqual(['a']);

  await transitionTo(['a', 'z']);
  expect(mountedRows(r)).toEqual(['a', 'z']);
  expect(waitOf('z')).toBe(0);
});

test('a discarded render that React tries again does not add its rows a second time', async () => {
  const r = mount(<Transitions initial={['a']} suspendOn="x" />);
  await transitionTo(['a', 'x', 'y', 'w']);
  for (let i = 0; i < 3; i++) await tick();
  expect(mountedRows(r)).toEqual(['a']);

  await transitionTo(['a', 'z', 'v']);
  expect([waitOf('z'), waitOf('v')]).toEqual([0, STAGGER]);
});
