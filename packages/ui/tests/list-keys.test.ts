import { describe, expect, mock, test } from 'bun:test';
import * as React from 'react';
import type { Theme } from '../src/theme.js';

// The real `react` and JSX runtime, so `Children.toArray` assigns the keys React reconciles by.
// Only `useContext` is replaced: `List` is called as a plain function, outside a render.
let theme: Theme | undefined;
mock.module('react', () => ({ ...React, useContext: () => theme }));
mock.module('react-native', () => ({ View: 'View' }));

const { darkTheme } = await import('../src/theme.js');
theme = darkTheme;
const { List } = await import('../src/list.js');

const { createElement, Fragment, isValidElement } = React;

function Item(_props: { name: string }): null {
  return null;
}

const item = (name: string): React.ReactElement => createElement(Item, { key: name, name });

interface Slot {
  readonly key: string | null;
  readonly type: unknown;
  readonly props: { readonly children?: unknown };
}

/** What `List` puts in its root View: the spacers and the child wrappers, in order. */
function slots(children: React.ReactNode): Slot[] {
  const root = List({ children });
  if (!isValidElement<{ children: Slot[] }>(root)) throw new Error('List rendered no element');
  return root.props.children;
}

/** The key of the wrapper around each `Item`, by that item's name. */
function wrapperKeys(children: React.ReactNode): Record<string, string | null> {
  const keys: Record<string, string | null> = {};
  for (const slot of slots(children)) {
    if (slot.type !== Fragment) continue;
    const child = slot.props.children;
    if (isValidElement<{ name: string }>(child)) keys[child.props.name] = slot.key;
  }
  return keys;
}

describe('List child identity', () => {
  test('removing a keyed child leaves the wrapper keys of the later children unchanged', () => {
    const before = wrapperKeys(['a', 'b', 'c'].map(item));
    const after = wrapperKeys(['b', 'c'].map(item));

    expect(after.b).toBe(before.b);
    expect(after.c).toBe(before.c);
    expect(before.a).not.toBe(before.b);
  });

  test('reordering keyed children moves each wrapper key with its child', () => {
    const before = wrapperKeys(['a', 'b', 'c'].map(item));
    const after = wrapperKeys(['a', 'c', 'b'].map(item));

    expect(after).toEqual(before);
  });

  test('an unkeyed sibling after a mapped array keeps its key when an array item goes', () => {
    const tree = (names: string[]): React.ReactNode => [
      createElement(Item, { name: 'lead' }),
      names.map(item),
      createElement(Item, { name: 'tail' }),
    ];
    const before = wrapperKeys(tree(['a', 'b']));
    const after = wrapperKeys(tree(['b']));

    expect(after.lead).toBe(before.lead);
    expect(after.b).toBe(before.b);
    expect(after.tail).toBe(before.tail);
  });

  test('every wrapper and spacer key is unique with keyed, unkeyed and text children mixed', () => {
    const all = slots([
      'text',
      createElement(Item, { name: 'unkeyed' }),
      ['a', 'b'].map(item),
      7,
      createElement(Item, { key: '1', name: 'numeric-looking key' }),
    ]);
    const keys = all.map((slot) => slot.key);

    // 6 leaves and the 5 spacers between them.
    expect(keys).toHaveLength(11);
    expect(keys.every((key) => typeof key === 'string')).toBe(true);
    expect(new Set(keys).size).toBe(11);
    expect(all.filter((slot) => slot.type === 'View')).toHaveLength(5);
  });
});

describe('List children that repeat a key', () => {
  // A hand-built array that reuses one keyed separator between its items.
  const withSeparators = (names: string[]): React.ReactElement[] =>
    names.map((name) => createElement(Item, { key: name.startsWith('sep') ? 'sep' : name, name }));

  /** The `name` of the `Item` in each wrapper, in render order. */
  function names(all: Slot[]): string[] {
    const out: string[] = [];
    for (const slot of all) {
      const child = slot.props.children;
      if (slot.type === Fragment && isValidElement<{ name: string }>(child)) {
        out.push(child.props.name);
      }
    }
    return out;
  }

  test('every wrapper and spacer still gets its own key, and every child is rendered once', () => {
    const all = slots(withSeparators(['a', 'sep-1', 'b', 'sep-2', 'c']));
    const keys = all.map((slot) => slot.key);

    // 5 leaves and the 4 spacers between them. React drops or keeps the wrong sibling
    // when two of them share a key, so the keys `List` hands it have to differ.
    expect(keys).toHaveLength(9);
    expect(new Set(keys).size).toBe(9);
    expect(names(all)).toEqual(['a', 'sep-1', 'b', 'sep-2', 'c']);
  });

  test('three children with one key between them get three wrapper keys', () => {
    const all = slots(['x', 'y', 'z'].map((name) => createElement(Item, { key: 'same', name })));
    const keys = all.map((slot) => slot.key);

    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(5);
    expect(names(all)).toEqual(['x', 'y', 'z']);
  });

  test('a child with a key of its own keeps its wrapper key when a sibling before it goes', () => {
    const before = wrapperKeys(withSeparators(['a', 'sep-1', 'b', 'sep-2', 'c']));
    const after = wrapperKeys(withSeparators(['sep-1', 'b', 'sep-2', 'c']));

    expect(after.b).toBe(before.b);
    expect(after.c).toBe(before.c);
    // The first child to use a key owns it; a later one falls back to its position.
    expect(after['sep-1']).toBe(before['sep-1']);
    expect(after['sep-2']).not.toBe(after['sep-1']);
  });

  test('a position key never equals a key a caller can give', () => {
    // The second "0" falls back to position 2. `toArray` prefixes a caller's key, so a
    // child keyed "2" does not collide with it.
    const all = slots(
      ['0', '2', '0', '3'].map((key, n) => createElement(Item, { key, name: `n${n}` })),
    );
    const keys = all.map((slot) => slot.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(names(all)).toEqual(['n0', 'n1', 'n2', 'n3']);
  });
});
