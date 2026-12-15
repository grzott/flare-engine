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

/** Renders a list of `data` and records each `renderItem` call as `<id>` or `<index>:<id>`. */
const recorded = (readsIndex: boolean) => {
  const calls: string[] = [];
  const of = (data: Item[], extraData?: unknown): ReactNode => (
    <AnimatedLegendList
      data={data}
      keyExtractor={keyOf}
      extraData={extraData}
      renderItem={(info: { item: Item; index: number }) => {
        calls.push(readsIndex ? `${info.index}:${info.item.id}` : info.item.id);
        return <i data-row={info.item.id} />;
      }}
    />
  );
  return { calls, of };
};

test('a row whose item is the one it had is not rendered again, though data and renderItem are new', () => {
  const [a, b] = items('a', 'b') as [Item, Item];
  const { calls, of } = recorded(false);
  const r = mount(of([a, b]));
  r.rerender(of([a, b]));
  expect(calls).toEqual(['a', 'b']);

  r.rerender(of([a, { id: 'b' }]));
  expect(calls).toEqual(['a', 'b', 'b']);
});

test('a new extraData renders every row again, and the same one renders none', () => {
  const data = items('a', 'b');
  const extraData = {};
  const { calls, of } = recorded(false);
  const r = mount(of(data, extraData));
  r.rerender(of(data, extraData));
  expect(calls).toEqual(['a', 'b']);

  r.rerender(of(data, {}));
  expect(calls).toEqual(['a', 'b', 'a', 'b']);
});

test('a row whose index changed is rendered again only when renderItem read the index', () => {
  const [a, b] = items('a', 'b') as [Item, Item];
  const blind = recorded(false);
  mount(blind.of([a, b])).rerender(blind.of([b]));
  expect(blind.calls).toEqual(['a', 'b']);

  const reading = recorded(true);
  mount(reading.of([a, b])).rerender(reading.of([b]));
  expect(reading.calls).toEqual(['0:a', '1:b', '0:b']);
});

test('a read of the index after the render gives the index the row has by then, and counts', () => {
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const given: { index: number }[] = [];
  const of = (data: Item[]): ReactNode => (
    <AnimatedLegendList
      data={data}
      keyExtractor={keyOf}
      renderItem={(info: { item: Item; index: number }) => {
        given.push(info);
        return <i data-row={info.item.id} />;
      }}
    />
  );
  const r = mount(of([c]));
  r.rerender(of([b, c]));
  expect(given).toHaveLength(2);
  expect(given[0]!.index).toBe(1);

  // That read was one, so the next change of the row's index renders it again.
  r.rerender(of([a, b, c]));
  expect(given).toHaveLength(4);
  expect(given[0]!.index).toBe(2);
});
