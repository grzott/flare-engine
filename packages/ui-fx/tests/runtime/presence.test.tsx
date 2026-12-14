import { afterEach, expect, spyOn, test } from 'bun:test';
import { act, type ReactNode, useEffect, useState } from 'react';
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

// `Children.toArray` gives an element without a key one from its place among its siblings, which
// says nothing of which element it is, so the presence does not keep it.
test('a removed element without a key unmounts at once and warns once', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const tree = (show: boolean): ReactNode => (
      <FlarePresence>
        {show ? <Item id="a" /> : null}
        <Item id="b" />
      </FlarePresence>
    );
    const r = mount(tree(true));
    r.rerender(tree(true));
    expect(warn).not.toHaveBeenCalled();

    r.rerender(tree(false));
    expect(ids(r)).toEqual(['b']);
    expect(presentOf(r, 'b')).toBe('true');
    expect(unmounts).toEqual(['a']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`key`');

    r.rerender(tree(true));
    r.rerender(tree(false));
    expect(ids(r)).toEqual(['b']);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

// Only a reader can ask for a release, so a removed child with none has nothing to wait for.
test('a removed child that never calls usePresence unmounts at once', () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? <div key="plain" data-id="plain" /> : null}
      <Item key="a" id="a" />
    </FlarePresence>
  );
  const r = mount(tree(true));
  const plain = r.container.querySelector('[data-id="plain"]');

  r.rerender(tree(false));
  expect(ids(r)).toEqual(['a']);
  expect(mounts).toEqual(['a']);

  r.rerender(tree(true));
  expect(ids(r)).toEqual(['plain', 'a']);
  expectNotSameNode(r.container.querySelector('[data-id="plain"]'), plain);
});

let setInner: (show: boolean) => void = () => {};

function Shell(): ReactNode {
  const [show, set] = useState(true);
  setInner = set;
  return <div data-id="shell">{show ? <Item id="inner" /> : null}</div>;
}

const shelled = (show: boolean): ReactNode => (
  <FlarePresence>
    {show ? <Shell key="shell" /> : null}
    <Item key="a" id="a" />
  </FlarePresence>
);

test('a kept child whose only reader unmounts is released then', () => {
  const r = mount(shelled(true));

  r.rerender(shelled(false));
  expect(ids(r)).toEqual(['shell', 'inner', 'a']);
  expect(presentOf(r, 'inner')).toBe('false');

  act(() => setInner(false));
  expect(ids(r)).toEqual(['a']);
  expect(unmounts).toEqual(['inner']);
});

test('a child removed in the update that unmounts its only reader unmounts at once', () => {
  const r = mount(shelled(true));

  act(() => {
    setInner(false);
    r.rerender(shelled(false));
  });
  expect(ids(r)).toEqual(['a']);
  expect(unmounts).toEqual(['inner']);
});

test('a present child whose only reader unmounts stays', () => {
  const r = mount(shelled(true));

  act(() => setInner(false));
  expect(ids(r)).toEqual(['shell', 'a']);

  r.rerender(shelled(false));
  expect(ids(r)).toEqual(['a']);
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
