import { afterEach, beforeEach, expect, test } from 'bun:test';
import { type ReactNode, useEffect } from 'react';
import { installDom } from './dom';
import { installLegendListMock } from './mock-legend-list';
import { installRnMock } from './mock-rn';
import { createMounts, type Item, items, keyOf } from './rn-harness';

installDom();
const rn = installRnMock();
installLegendListMock();

const { AnimatedLegendList } = await import('@legendapp/list/reanimated');

const { mount, unmountAll } = createMounts();

let rowMounts = 0;

function CountedRow({ id }: { id: string }): ReactNode {
  useEffect(() => {
    rowMounts++;
  }, []);
  return <i data-row={id} />;
}

const list = (recycleItems: boolean): ReactNode => (
  <AnimatedLegendList
    recycleItems={recycleItems}
    data={items('a', 'b', 'c')}
    keyExtractor={keyOf}
    renderItem={({ item }: { item: Item }) => <CountedRow id={item.id} />}
  />
);

/** Scrolls the one container on screen from the first row to the last, and reads the row there. */
const scrolled = (recycleItems: boolean): string | null => {
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(list(recycleItems));
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(list(recycleItems));
  return r.container.querySelector('[data-row]')!.getAttribute('data-row');
};

beforeEach(() => {
  rn.reset();
  rowMounts = 0;
});

afterEach(unmountAll);

test('with recycleItems a container keeps its content mounted when it is given another row', () => {
  expect(scrolled(true)).toBe('c');
  expect(rowMounts).toBe(1);
});

test('without recycleItems a row scrolled to is mounted anew', () => {
  expect(scrolled(false)).toBe('c');
  expect(rowMounts).toBe(2);
});
