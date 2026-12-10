import { afterEach, expect, test } from 'bun:test';
import { act, type ReactNode, useEffect } from 'react';
import { FlarePresence, usePresence } from '../../src/runtime/presence';
import { createDiscardedTransition } from '../support/discarded-transition';
import {
  createMounter,
  expectNotSameNode,
  expectSameNode,
  installDom,
  type Rendered,
} from '../support/dom';

installDom();

const releases = new Map<string, () => void>();
const mounts: string[] = [];
const unmounts: string[] = [];

function Item({ id }: { id: string }): ReactNode {
  const [isPresent, release] = usePresence();
  releases.set(id, release);
  useEffect(() => {
    mounts.push(id);
    return () => {
      unmounts.push(id);
    };
  }, [id]);
  return <span data-id={id} data-present={String(isPresent)} />;
}

const list = (...ids: string[]): ReactNode => (
  <FlarePresence>
    {ids.map((id) => (
      <Item key={id} id={id} />
    ))}
  </FlarePresence>
);

const { mount, unmountAll } = createMounter();

afterEach(() => {
  unmountAll();
  releases.clear();
  mounts.length = 0;
  unmounts.length = 0;
});

const ids = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-id]')].map((el) => el.getAttribute('data-id') ?? '');

const presentOf = (r: Rendered, id: string): string | null =>
  r.container.querySelector(`[data-id="${id}"]`)?.getAttribute('data-present') ?? null;

const release = (id: string): void => {
  const fn = releases.get(id);
  if (fn === undefined) throw new Error(`no release for "${id}"`);
  act(() => fn());
};

test('usePresence outside a FlarePresence is always present', () => {
  const r = mount(<Item id="a" />);
  expect(presentOf(r, 'a')).toBe('true');
  release('a');
  expect(ids(r)).toEqual(['a']);
});

test('a removed keyed child stays mounted until its release runs', () => {
  const r = mount(list('a', 'b'));
  expect(presentOf(r, 'a')).toBe('true');

  r.rerender(list('b'));
  expect(ids(r)).toEqual(['a', 'b']);
  expect(presentOf(r, 'a')).toBe('false');
  expect(presentOf(r, 'b')).toBe('true');
  expect(unmounts).toEqual([]);

  release('a');
  expect(ids(r)).toEqual(['b']);
  expect(unmounts).toEqual(['a']);
});

test('a removed child survives further renders of the parent', () => {
  const r = mount(list('a', 'b'));
  r.rerender(list('b'));
  r.rerender(list('b', 'c'));
  expect(ids(r)).toEqual(['a', 'b', 'c']);
  expect(presentOf(r, 'a')).toBe('false');
});

test('a key that returns before release keeps its instance', () => {
  const r = mount(list('a'));
  const node = r.container.querySelector('[data-id="a"]');

  r.rerender(list());
  expect(presentOf(r, 'a')).toBe('false');
  r.rerender(list('a'));
  expect(presentOf(r, 'a')).toBe('true');
  expectSameNode(r.container.querySelector('[data-id="a"]'), node);
  expect(mounts).toEqual(['a']);
  expect(ids(r)).toEqual(['a']);
});

test('a key that returns after release mounts a new instance', () => {
  const r = mount(list('a'));
  const node = r.container.querySelector('[data-id="a"]');

  r.rerender(list());
  release('a');
  expect(ids(r)).toEqual([]);

  r.rerender(list('a'));
  expect(ids(r)).toEqual(['a']);
  expectNotSameNode(r.container.querySelector('[data-id="a"]'), node);
  expect(mounts).toEqual(['a', 'a']);
  expect(presentOf(r, 'a')).toBe('true');
});

test('a key released and re-added in one update still mounts a new instance', () => {
  const r = mount(list('a'));
  r.rerender(list());
  const releaseFirst = releases.get('a')!;

  act(() => {
    releaseFirst();
    r.rerender(list('a'));
  });
  expect(ids(r)).toEqual(['a']);
  expect(mounts).toEqual(['a', 'a']);
  expect(unmounts).toEqual(['a']);
});

test('releasing a present child does nothing', () => {
  const r = mount(list('a', 'b'));
  release('a');
  expect(ids(r)).toEqual(['a', 'b']);
  expect(unmounts).toEqual([]);
});

test('a release that runs twice removes the child once', () => {
  const r = mount(list('a', 'b'));
  r.rerender(list('b'));
  const releaseA = releases.get('a')!;
  act(() => {
    releaseA();
    releaseA();
  });
  expect(ids(r)).toEqual(['b']);
});

test('order is preserved around exiting children', () => {
  const r = mount(list('a', 'b', 'c', 'd'));

  r.rerender(list('a', 'c', 'e'));
  expect(ids(r)).toEqual(['a', 'b', 'c', 'd', 'e']);

  r.rerender(list('c', 'e'));
  expect(ids(r)).toEqual(['a', 'b', 'c', 'd', 'e']);

  release('b');
  expect(ids(r)).toEqual(['a', 'c', 'd', 'e']);
  release('a');
  release('d');
  expect(ids(r)).toEqual(['c', 'e']);
});

test('unmounting the presence unmounts a retained child', () => {
  const r = mount(list('a'));
  r.rerender(list());
  expect(ids(r)).toEqual(['a']);

  r.rerender(null);
  expect(ids(r)).toEqual([]);
  expect(unmounts).toEqual(['a']);
  // The late release of an unmounted presence is harmless.
  release('a');
});

test('text and unkeyed children render in place', () => {
  const text: ReactNode = 'hello';
  const r = mount(
    <FlarePresence>
      {text}
      <Item id="a" />
    </FlarePresence>,
  );
  expect(r.container.textContent).toBe('hello');
  expect(ids(r)).toEqual(['a']);
});

test('removed text leaves at once: only an element can be kept', () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? 'hello' : null}
      <Item key="a" id="a" />
    </FlarePresence>
  );
  const r = mount(tree(true));
  expect(r.container.textContent).toBe('hello');

  r.rerender(tree(false));
  expect(r.container.textContent).toBe('');
  expect(ids(r)).toEqual(['a']);
  expect(mounts).toEqual(['a']);
});

// `Children.toArray` gives an element without a key one from its place among its siblings, so
// the presence tells it apart and keeps it as it keeps a keyed child.
test('a removed element without a key is kept by its place, until its release runs', () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? <Item id="a" /> : null}
      <Item id="b" />
    </FlarePresence>
  );
  const r = mount(tree(true));

  r.rerender(tree(false));
  expect(ids(r)).toEqual(['a', 'b']);
  expect(presentOf(r, 'a')).toBe('false');
  expect(presentOf(r, 'b')).toBe('true');
  expect(unmounts).toEqual([]);

  release('a');
  expect(ids(r)).toEqual(['b']);
  expect(unmounts).toEqual(['a']);
});

// Only a release lets a removed child go. A child that reads no presence never asks for one, so
// it stays for as long as the presence does.
test('a removed child that never calls usePresence stays mounted until the presence unmounts', () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? <div key="plain" data-id="plain" /> : null}
      <Item key="a" id="a" />
    </FlarePresence>
  );
  const r = mount(tree(true));
  const plain = r.container.querySelector('[data-id="plain"]');

  r.rerender(tree(false));
  r.rerender(tree(false));
  expect(ids(r)).toEqual(['plain', 'a']);
  expectSameNode(r.container.querySelector('[data-id="plain"]'), plain);

  r.rerender(null);
  expect(ids(r)).toEqual([]);
});

const { Transitions, transitionTo, tick } = createDiscardedTransition((shown) => list(...shown));

test('a child a discarded render saw arrive is not mounted', async () => {
  const r = mount(<Transitions initial={['a']} suspendOn="d" />);
  await transitionTo(['a', 'd']);
  await tick();
  expect(ids(r)).toEqual(['a']);
  expect(mounts).toEqual(['a']);
});

test('a child a discarded render saw leave stays present', async () => {
  const r = mount(<Transitions initial={['a', 'b']} suspendOn="b" />);
  await transitionTo(['a']);
  await tick();
  expect(ids(r)).toEqual(['a', 'b']);
  expect(presentOf(r, 'b')).toBe('true');
  expect(unmounts).toEqual([]);
});
