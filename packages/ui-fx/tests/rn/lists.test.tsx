import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactElement, type ReactNode, StrictMode } from 'react';
import { fade, shatter } from '../../src/core/presets';
import type { FlareFlatListProps } from '../../src/rn/flare-flat-list';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { expectSameNode, expectSameNodes, installDom, type Rendered } from '../support/dom';
import { createFakeFxRuntime } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import {
  createFakeCapture,
  createMounts,
  frame,
  hostOf,
  type Item,
  items,
  keyOf,
  makeFlareContext,
  renderRow,
  rows,
} from '../support/rn-harness';
import { settle } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlareFlatList, FlareItem, FlareProvider, FlareView } = await import('../../src/index');
const { FlareFxHost } = await import('../../src/fx.native');
const { Text, View } = await import('react-native');

type ListOptions = Partial<
  Pick<FlareFlatListProps<Item>, 'enter' | 'exit' | 'stagger' | 'animateInitial'>
>;

// What a host gives the rows below it: a snapshot runtime and the capture its targets use. Both
// are fakes, so a test says when a run hands off and ends; the target is the wrapper's own.
let fx = createFakeFxRuntime();
let capture = createFakeCapture();
let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlatList
      testID="list"
      data={data}
      keyExtractor={keyOf}
      renderItem={renderRow}
      {...options}
    />
  </FlareContext.Provider>
);

const { mount, unmountAll } = createMounts();

/** Milliseconds each enter runs, its wait included, oldest first. A `fade()` alone runs 250. */
const durations = (): number[] => reanimated.timings.map((timing) => timing.duration ?? Number.NaN);

const opacityOf = (r: Rendered, id: string): unknown =>
  reanimated.styleOf(rn.props(hostOf(r, id)).style).opacity;

/** Whether each of these rows has left the transparent start of its fade. */
const visible = (r: Rendered, ...ids: string[]): boolean[] =>
  ids.map((id) => Number(opacityOf(r, id)) > 0);

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
  fx = createFakeFxRuntime();
  capture = createFakeCapture();
  ctx = makeFlareContext({ fx, capture: capture.capture });
});

afterEach(unmountAll);

test('a standalone FlareItem enters once per mount, and again when its key changes', () => {
  const item = (key: string): ReactNode => (
    <FlareItem itemKey={key} enter={fade()}>
      <Text testID="row-x">x</Text>
    </FlareItem>
  );
  const r = mount(item('x'));
  expect(reanimated.timings).toHaveLength(1);

  r.rerender(item('x'));
  expect(reanimated.timings).toHaveLength(1);

  r.rerender(item('y'));
  expect(reanimated.timings).toHaveLength(2);
});

test('the rows of the first render do not enter', () => {
  const r = mount(tree(items('a', 'b'), { enter: fade() }));
  expect(reanimated.timings).toHaveLength(0);
  expect(opacityOf(r, 'a')).toBe(1);
  expect(opacityOf(r, 'b')).toBe(1);
});

test('with animateInitial the rows of the first render enter too', () => {
  const r = mount(tree(items('a', 'b'), { enter: fade(), animateInitial: true }));
  expect(durations()).toEqual([250, 250]);
  expect(opacityOf(r, 'a')).toBe(0);
  expect(opacityOf(r, 'b')).toBe(0);
});

test('a row scrolled out and back does not enter again', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);
  act(() => reanimated.flush());

  rn.listWindow = { first: 0, last: 1 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b']);

  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(opacityOf(r, 'c')).toBe(1);
});

test('a row that arrives off screen enters when it is first scrolled to, and only then', () => {
  const options = { enter: fade() };
  rn.listWindow = { first: 0, last: 1 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.timings).toHaveLength(0);

  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);

  rn.listWindow = { first: 0, last: 1 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);
});

test('a removed row stays rendered until its exit releases it', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));

  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a row holding a Flare component with no exit stays until its own exit ends', () => {
  const nested = ({ item }: { item: Item }): ReactElement => (
    <View testID={`row-${item.id}`}>
      <FlareView testID={`inner-${item.id}`} />
    </View>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareFlatList data={data} keyExtractor={keyOf} renderItem={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));

  r.rerender(list(items('a')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
});

test('a Flare component inside a removed row does not play its own exit', () => {
  const onExited = mock((_finished: boolean) => {});
  const nested = ({ item }: { item: Item }): ReactElement => (
    <View testID={`row-${item.id}`}>
      <FlareView testID={`inner-${item.id}`} exit={fade()} onExited={onExited} />
    </View>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareFlatList data={data} keyExtractor={keyOf} renderItem={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));
  const inner = (): Element | null => r.container.querySelector('[data-testid="inner-b"]');

  r.rerender(list(items('a')));
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(rn.props(inner()).pointerEvents).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
  expectSameNode(inner(), null);
  expect(onExited).not.toHaveBeenCalled();
});

test('a row scrolled away while it exits is released, so it does not stay in the data', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  expect((reanimated.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'b', 'c']);

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'c'), options));
  expect((reanimated.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
});

test('a removed row without an exit leaves at once', () => {
  const r = mount(tree(items('a', 'b', 'c')));
  r.rerender(tree(items('a', 'c')));
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a snapshot exit measures the row and captures the padded view around it', async () => {
  const options = { exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const host = hostOf(r, 'b')!;

  r.rerender(tree(items('a', 'c'), options));
  await settle();

  expect(fx.runs).toHaveLength(1);
  expectSameNodes(rn.measured, [host]);
  expectSameNodes(capture.captured, [host.parentElement]);
  expect(rn.props(host.parentElement).collapsable).toBe(false);
  // The live fallback never started.
  expect(reanimated.timings).toEqual([]);
});

test('a snapshot exit releases the row at handoff, while the overlay still plays', async () => {
  const options = { exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));

  r.rerender(tree(items('a', 'c'), options));
  await settle();
  expect(fx.runs).toHaveLength(1);
  expect(rows(r)).toEqual(['a', 'b', 'c']);

  // No frame passes and the run has not ended: the list loses the row in the handoff's commit.
  act(() => fx.handoff());
  expect(rows(r)).toEqual(['a', 'c']);
  const list = reanimated.lists.at(-1)!;
  expect((list.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
  expect(list.itemLayoutAnimation).toBe(reanimated.LinearTransition);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'c']);
});

test('under a FlareFxHost a row’s snapshot exit plays on the canvas, and the row leaves at its first frame', async () => {
  // The mock has no display-mode module, which warns.
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const hosted = (data: Item[]): ReactNode => (
      <FlareProvider>
        <FlareFxHost>
          <FlareFlatList data={data} keyExtractor={keyOf} renderItem={renderRow} exit={shatter()} />
        </FlareFxHost>
      </FlareProvider>
    );
    skia.nextImage = createMockImage(148, 88);
    const r = mount(hosted(items('a', 'b', 'c')));
    const host = hostOf(r, 'b')!;

    r.rerender(hosted(items('a', 'c')));
    await settle();

    expectSameNodes(rn.measured, [host]);
    expectSameNodes(skia.captured, [host.parentElement]);
    // The layer of a shatter: it mounted, and the live fallback never started.
    expect(skia.vertices.mounts).toBe(1);
    expect(reanimated.timings).toEqual([]);
    expect(rows(r)).toEqual(['a', 'b', 'c']);

    frame(0);
    expect(rows(r)).toEqual(['a', 'c']);

    frame(60);
    expect(skia.vertices.unmounts).toBe(1);
    expect(skia.captured).toHaveLength(1);
    expect(warn.mock.calls.filter(([message]) => String(message).includes('fallback'))).toEqual([]);
  } finally {
    warn.mockRestore();
  }
});

test('undo: a key re-added during a snapshot exit gives one row, which enters fresh', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  await settle();
  act(() => fx.handoff());
  const run = fx.runs[0]!;
  expect(reanimated.timings).toHaveLength(0);

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  // The new row plays its own enter, and nothing reaches the old overlay.
  expect(reanimated.timings).toHaveLength(1);
  expect(opacityOf(r, 'b')).toBe(0);
  expect(run.cancelResults).toEqual([]);
  expect(fx.runs).toHaveLength(1);

  act(() => reanimated.flush());
  expect(opacityOf(r, 'b')).toBe(1);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(run.cancelResults).toEqual([]);
});

test('undo in the very commit of the handoff still gives one visible row', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  act(() => {
    fx.handoff();
    r.rerender(tree(items('a', 'b', 'c'), options));
  });
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings).toHaveLength(1);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
});

test('undo before the handoff keeps the row and cancels its run', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const host = hostOf(r, 'b');
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expectSameNode(hostOf(r, 'b'), host);
  expect(fx.runs[0]!.cancelResults).toEqual([true]);
  expect(reanimated.timings).toHaveLength(0);
});

test('three rows appended in one commit start their enters 0, 0.04 and 0.08 s apart', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  // One timing per row: its wait, then the 250 ms of its fade.
  const ran = durations();
  expect(ran).toHaveLength(3);
  expect(ran[0]).toBe(250);
  expect(ran[1]).toBeCloseTo(290, 6);
  expect(ran[2]).toBeCloseTo(330, 6);

  // The wait comes first: `advance(f)` puts the rows 250 f, 290 f and 330 f ms into their timings.
  expect(visible(r, 'b', 'c', 'd')).toEqual([false, false, false]);
  act(() => reanimated.advance(0.1));
  expect(visible(r, 'b', 'c', 'd')).toEqual([true, false, false]);
  act(() => reanimated.advance(0.2));
  expect(visible(r, 'b', 'c', 'd')).toEqual([true, true, false]);
  act(() => reanimated.advance(0.3));
  expect(visible(r, 'b', 'c', 'd')).toEqual([true, true, true]);
});

test('stagger counts from 0 again for the rows of a later commit', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const ran = durations();
  expect(ran).toHaveLength(3);
  expect(ran[0]).toBe(250);
  expect(ran[1]).toBeCloseTo(290, 6);
  expect(ran[2]).toBe(250);
  // 25 ms into each timing: `c` still waits, and `d`, of the later commit, does not.
  act(() => reanimated.advance(0.1));
  expect(visible(r, 'b', 'c', 'd')).toEqual([true, false, true]);
});

test('StrictMode: rows enter once and stagger the same', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(<StrictMode>{tree(items('a'), options)}</StrictMode>);
  r.rerender(<StrictMode>{tree(items('a', 'b', 'c'), options)}</StrictMode>);

  expect(rows(r)).toEqual(['a', 'b', 'c']);
  const running = reanimated.timings.filter((timing) => timing.finished === null);
  expect(running).toHaveLength(2);
  expect(running[0]!.duration).toBe(250);
  expect(running[1]!.duration).toBeCloseTo(290, 6);
  act(() => reanimated.advance(0.1));
  expect(visible(r, 'b', 'c')).toEqual([true, false]);
});

test('renderItem gets the item and the list keeps the caller’s other props', () => {
  const seen: string[] = [];
  const r = mount(
    <FlareFlatList
      testID="list"
      horizontal
      data={items('a', 'b')}
      keyExtractor={(item, index) => `${index}:${item.id}`}
      renderItem={({ item, index }) => {
        seen.push(`${index}:${item.id}`);
        return <Text testID={`row-${item.id}`}>{item.id}</Text>;
      }}
    />,
  );
  expect(seen).toEqual(['0:a', '1:b']);
  expect(rn.props(r.container.querySelector('[data-testid="list"]')).horizontal).toBe(true);
});

function OwnCell({ children }: { children?: ReactNode }): ReactNode {
  return <View>{children}</View>;
}

test('on native a CellRendererComponent is not passed on to the Reanimated list', () => {
  const r = mount(
    <FlareFlatList
      testID="list"
      data={items('a', 'b')}
      keyExtractor={keyOf}
      renderItem={renderRow}
      CellRendererComponent={OwnCell}
    />,
  );
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.lists).toHaveLength(1);
  const list = reanimated.lists[0]!;
  expect('CellRendererComponent' in list).toBe(false);
  expect(list.itemLayoutAnimation).toBe(reanimated.LinearTransition);
});
