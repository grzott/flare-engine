import { describe, expect, test } from 'bun:test';
import type { ListProps } from '../src/list.js';
import { installUiMocks } from './support/mock-react.js';

installUiMocks();

const { List } = await import('../src/list.js');
const { darkTheme } = await import('../src/theme.js');

interface Rendered {
  readonly type: unknown;
  readonly props: { readonly children?: unknown; readonly style?: unknown };
}

/** Styles of the spacer Views `List` puts between its children, in order. */
function spacerStyles(props: ListProps): unknown[] {
  const rendered = List(props) as unknown as Rendered;
  const items = rendered.props.children as Rendered[];
  return items.filter((el) => el.type === 'View').map((el) => el.props.style);
}

describe('List', () => {
  test('gives a gap to every leaf, even when one child is a mapped-children array', () => {
    // Mirrors <List><Label /> {items.map((i) => <Label key={i} />)}</List> — the JSX
    // transform packs `children` into [Label, [Label, Label, Label]]: one of the
    // array slots is itself an array, not a flat list of 4 leaves.
    const mapped = ['a', 'b', 'c'];
    const rendered = List({ children: ['leading', mapped] }) as unknown as Rendered;

    const items = rendered.props.children as Rendered[];
    const spacerCount = items.filter((el) => el.type === 'View').length;

    // 4 real leaves (leading + a + b + c) => 3 gaps between them.
    expect(spacerCount).toBe(3);
  });

  test('drops null/undefined/false children without leaving a gap for them', () => {
    const rendered = List({
      children: ['x', null, undefined, false, 'y'],
    }) as unknown as Rendered;

    const items = rendered.props.children as Rendered[];
    const spacerCount = items.filter((el) => el.type === 'View').length;

    // Only 'x' and 'y' are real leaves => exactly 1 gap.
    expect(spacerCount).toBe(1);
  });

  test('the default gap is theme.spacing.sm, as spacer height in a column', () => {
    expect(darkTheme.spacing.sm).toBe(8);
    expect(spacerStyles({ children: ['a', 'b', 'c'] })).toEqual([{ height: 8 }, { height: 8 }]);
  });

  test('an explicit gap replaces the theme default, including gap 0', () => {
    expect(spacerStyles({ children: ['a', 'b'], gap: 12 })).toEqual([{ height: 12 }]);
    expect(spacerStyles({ children: ['a', 'b'], gap: 0 })).toEqual([{ height: 0 }]);
  });

  test("direction 'row' spaces with width, not height", () => {
    expect(spacerStyles({ children: ['a', 'b'], gap: 12, direction: 'row' })).toEqual([
      { width: 12 },
    ]);
    expect(spacerStyles({ children: ['a', 'b'], direction: 'row' })).toEqual([{ width: 8 }]);
  });

  test('the root View lays out along direction, column by default, then applies style', () => {
    const extra = { padding: 4 };
    const column = List({ children: ['a'] }) as unknown as Rendered;
    const row = List({ children: ['a'], direction: 'row', style: extra }) as unknown as Rendered;

    expect(column.type).toBe('View');
    expect(column.props.style).toEqual([{ flexDirection: 'column' }, undefined]);
    expect(row.props.style).toEqual([{ flexDirection: 'row' }, extra]);
  });
});
