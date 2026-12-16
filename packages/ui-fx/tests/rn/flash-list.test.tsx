import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  act,
  type ReactElement,
  type ReactNode,
  Suspense,
  startTransition,
  use,
  useEffect,
  useState,
} from 'react';
import { fade, shatter } from '../../src/core/presets';
import type { FlareFlashListProps } from '../../src/rn/flare-flash-list';
import { RecycleKeyContext } from '../../src/runtime/element';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { expectSameNodes, installDom, type Rendered } from '../support/dom';
import { createFakeFxRuntime, staticReducedMotion } from '../support/fakes';
import { installFlashListMock } from '../support/mock-flash-list';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import {
  createFakeCapture,
  createMounts,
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
const flashList = await installFlashListMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or FlashList.
const { FlareFlashList } = await import('../../src/flash-list');
const { FlareView } = await import('../../src/index');
const { Text } = await import('react-native');

type ListOptions = Partial<
  Pick<FlareFlashListProps<Item>, 'enter' | 'exit' | 'stagger' | 'animateInitial' | 'renderItem'>
>;

// What a host gives the rows below it: a snapshot runtime and the capture its targets use. Both
// are fakes, so a test says when a run hands off and ends; the target is the wrapper's own.
let fx = createFakeFxRuntime();
let capture = createFakeCapture();
let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlashList
      testID="list"
      data={data}
      keyExtractor={keyOf}
      renderItem={renderRow}
      {...options}
    />
  </FlareContext.Provider>
);

const { mount, unmountNow, unmountAll } = createMounts();

/** The ids of the rows the list last gave FlashList, without the instance suffix of a row id. */
const listed = (): string[] => flashList.renders.at(-1)!.keys.map((key) => key.split(':')[0]!);

/** How many times the content `renderCounted` gives a row has mounted in this test. */
let rowMounts = 0;

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  flashList.reset();
  rowMounts = 0;
  fx = createFakeFxRuntime();
  capture = createFakeCapture();
  ctx = makeFlareContext({ fx, capture: capture.capture });
});

afterEach(unmountAll);

test('a recycled cell receiving a new key resets its phase to enter, not exit', () => {
  const options = { enter: fade(), exit: fade() };
  // One cell on screen.
  rn.listWindow = { first: 1, last: 1 };
  const r = mount(tree(items('a', 'b'), options));
  expect(rows(r)).toEqual(['b']);

  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('d', 'a'), options));
  expect(listed()).toEqual(['d', 'a', 'b']);
  expect(rows(r)).toEqual(['b']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(reanimated.timings).toHaveLength(1);

  // The list scrolls to its head: the cell that held the exiting row now holds the new one.
  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('d', 'a'), options));
  expect(rows(r)).toEqual(['d']);
  expect(rn.props(hostOf(r, 'd')).pointerEvents).not.toBe('none');
  expect(reanimated.timings).toHaveLength(2);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'd')).style).opacity).toBe(0);

  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'd')).style).opacity).toBe(1);
  // An exit would have released the row.
  expect(listed()).toEqual(['d', 'a']);
});

test('a recycled cell enters for a new row, and not for one that has been on screen', () => {
  const options = { enter: fade() };
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(0);

  // The cell held a row of the first render, which does not enter. The new row still does.
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  act(() => reanimated.flush());

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
});

/** Milliseconds each enter runs, its wait included, oldest first. A `fade()` alone runs 250. */
const durations = (): number[] => reanimated.timings.map((timing) => timing.duration ?? Number.NaN);

test('the rows of the first render do not enter', () => {
  const r = mount(tree(items('a', 'b'), { enter: fade() }));
  expect(reanimated.timings).toHaveLength(0);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(1);
});

test('with animateInitial the rows of the first render enter too', () => {
  const r = mount(tree(items('a', 'b'), { enter: fade(), animateInitial: true }));
  expect(durations()).toEqual([250, 250]);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(0);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(0);
});

test('three rows appended in one commit wait 0, 0.04 and 0.08 s before their enter', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const ran = durations();
  expect(ran).toHaveLength(3);
  expect(ran[0]).toBe(250);
  expect(ran[1]).toBeCloseTo(290, 6);
  expect(ran[2]).toBeCloseTo(330, 6);
});

test('a recycled cell given a new row in a later commit waits from 0 again', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(durations()).toHaveLength(2);
  act(() => reanimated.flush());

  // Every cell moves on one row: the third, which held `c`, gets the new row.
  rn.listWindow = { first: 1, last: 3 };
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));
  expect(rows(r)).toEqual(['b', 'c', 'd']);
  const ran = durations();
  expect(ran).toHaveLength(3);
  expect(ran[1]).toBeCloseTo(290, 6);
  expect(ran[2]).toBe(250);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'd')).style).opacity).toBe(0);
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
  expect(listed()).toEqual(['a', 'b', 'c']);

  act(() => fx.handoff());
  expect(rows(r)).toEqual(['a', 'c']);
  expect(listed()).toEqual(['a', 'c']);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a key that comes back before the release keeps its row, and its run is cancelled', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const before = flashList.renders.at(-1)!.keys;
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(flashList.renders.at(-1)!.keys).toEqual(before);
  expect(fx.runs[0]!.cancelResults).toEqual([true]);
  expect(reanimated.timings).toHaveLength(0);
});

test('a key that comes back after the release is a new row, which enters', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const before = flashList.renders.at(-1)!.keys;
  r.rerender(tree(items('a', 'c'), options));
  await settle();
  act(() => fx.handoff());
  expect(reanimated.timings).toHaveLength(0);

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  const after = flashList.renders.at(-1)!.keys;
  expect(after[0]).toBe(before[0]!);
  expect(after[1]).not.toBe(before[1]!);
  expect(after[2]).toBe(before[2]!);
  expect(durations()).toEqual([250]);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(0);
  // Nothing reaches the overlay of the row that left.
  expect(fx.runs).toHaveLength(1);
  expect(fx.runs[0]!.cancelResults).toEqual([]);
});

function CountedRow({ id }: { id: string }): ReactNode {
  useEffect(() => {
    rowMounts++;
  }, []);
  return <Text testID={`row-${id}`}>{id}</Text>;
}

const renderCounted = ({ item }: { item: Item }): ReactElement => <CountedRow id={item.id} />;

/** Scrolls the one cell on screen to the row at `index`. */
const scrollTo = (r: Rendered, index: number, data: Item[], options: ListOptions): void => {
  rn.listWindow = { first: index, last: index };
  r.rerender(tree(data, options));
};

test('the content of a cell stays mounted while the cell is recycled through other rows', () => {
  const options = { enter: fade(), exit: fade(), renderItem: renderCounted };
  const data = items('a', 'b', 'c');
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(data, options));
  expect(rows(r)).toEqual(['a']);
  const host = hostOf(r, 'a');

  for (const [index, id] of [
    [1, 'b'],
    [2, 'c'],
    [0, 'a'],
  ] as const) {
    scrollTo(r, index, data, options);
    expect(rows(r)).toEqual([id]);
    expect(hostOf(r, id) === host).toBe(true);
  }
  expect(rowMounts).toBe(1);
});

test('a recycled cell that keeps its content plays the enter of a new row once', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const data = items('a', 'b', 'c');
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(data, options));
  expect(reanimated.timings).toHaveLength(0);

  scrollTo(r, 2, data, options);
  expect(rows(r)).toEqual(['c']);
  expect(hostOf(r, 'c')!.textContent).toBe('c');
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);

  scrollTo(r, 0, data, options);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  scrollTo(r, 2, data, options);
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
  expect(rowMounts).toBe(1);
});

test('a row that has been on screen is at rest in a cell whose last row was still entering', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const data = items('a', 'b', 'c');
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(data, options));

  scrollTo(r, 2, data, options);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);

  // The enter of the row the cell held does not go on over the one it holds now.
  scrollTo(r, 0, data, options);
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  expect(reanimated.timings).toHaveLength(1);
  expect(rowMounts).toBe(1);
});

/** The outermost view the list renders for the row under `id`. */
const cellViewOf = (r: Rendered, id: string): Element => {
  const list = r.container.querySelector('[data-testid="list"]');
  let node = hostOf(r, id)!;
  while (node.parentElement !== list) node = node.parentElement!;
  return node;
};

/** The `style` prop of that view: `{ opacity: 0 }` while it hides the row, and none otherwise. */
const cellStyleOf = (r: Rendered, id: string): unknown => rn.props(cellViewOf(r, id)).style;

const HIDES = { opacity: 0 };

/**
 * The UI thread up to its answer: the first `count` worklets given to it, or all, then the frame
 * that runs the animated styles, and the frame after it.
 */
const answerUI = (count?: number): void => {
  act(() => {
    reanimated.runUI(count);
    reanimated.frame();
    reanimated.frame();
  });
};

/** One cell on screen, holding `a`, in a list whose third row, `c`, has not been on screen. */
const oneCell = (options: ListOptions): { r: Rendered; data: Item[] } => {
  const data = items('a', 'b', 'c', 'd');
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(data, options));
  return { r, data };
};

// A write to a shared value reaches the UI thread after the frame that shows the commit it was
// made in, so the hide of a recycled cell has to be in the tree that commit renders.
test('the commit that gives a recycled cell a new row hides it through a plain style', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  expect(cellStyleOf(r, 'a')).toBeUndefined();

  scrollTo(r, 2, data, options);
  expect(hostOf(r, 'c')!.textContent).toBe('c');
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);
  // One by one: when a match on the whole props object fails, bun prints the React tree in them.
  const view = rn.props(cellViewOf(r, 'c'));
  expect(view.collapsable).toBe(false);
  expect(view.pointerEvents).toBe('box-none');
  expect(reanimated.timings).toHaveLength(1);

  // The UI thread has the reset and the start of the enter: the driver shows the row from here.
  answerUI();
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);
  expect(rowMounts).toBe(1);
});

// The pose a view has is the one its animated style last gave it, and that style can run only at
// the end of a frame. Until one has, the view shows the row the cell held before, at rest.
test('a recycled row stays hidden until a frame has run the animated styles after the reset', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  const shown = (id: string): unknown =>
    reanimated.shownStyleOf(rn.props(hostOf(r, id)).style).opacity;
  expect(shown('a')).toBe(1);

  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);
  expect(shown('c')).toBe(1);

  // The UI thread has the reset and the start of the enter, and no frame has run the style.
  act(() => reanimated.runUI());
  expect(shown('c')).toBe(1);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);

  // This frame runs the style after its callbacks, so the row is still hidden when it is drawn.
  act(() => reanimated.frame());
  expect(shown('c')).toBe(0);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);

  act(() => reanimated.frame());
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  expect(shown('c')).toBe(0);
});

test('without an FX host the view that hides a recycled row is the only one around it', () => {
  ctx = makeFlareContext();
  const options = { enter: fade() };
  const { r, data } = oneCell(options);
  const view = cellViewOf(r, 'a');
  expectSameNodes([hostOf(r, 'a')!.parentElement], [view]);

  scrollTo(r, 2, data, options);
  expectSameNodes([cellViewOf(r, 'c')], [view]);
  expectSameNodes([hostOf(r, 'c')!.parentElement], [view]);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);

  answerUI();
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);
});

// A row laid out in a row, as in a horizontal list, is stretched to the height of its cell. The
// view around it is stretched in its place, and what it holds takes that height on.
test.each([
  { under: 'an FX host', hosted: true },
  { under: 'no FX host', hosted: false },
])('under $under the view right inside the hiding one fills it', ({ hosted }) => {
  if (!hosted) ctx = makeFlareContext();
  const r = mount(tree(items('a'), { enter: fade() }));
  const view = cellViewOf(r, 'a');
  expect(view.children).toHaveLength(1);
  const inside = rn.props(view.children[0]!).style;
  const plain = (Array.isArray(inside) ? inside.flat(Number.POSITIVE_INFINITY) : [inside]).find(
    (part) => typeof part === 'object' && part !== null && 'flexGrow' in part,
  );
  expect(plain).toEqual({ flexGrow: 1, flexShrink: 1 });
});

// The view around the root fills the cell, so the root grows whatever the row's own style is.
test('under an FX host the capture root of a row grows, though the row does not flex', () => {
  const r = mount(tree(items('a'), { enter: fade() }));
  const root = hostOf(r, 'a')!.parentElement;

  expect(rn.props(root).collapsable).toBe(false);
  expect(rn.props(root).style).toEqual({
    padding: 24,
    margin: -24,
    flexGrow: 1,
    flexShrink: 1,
  });
});

test('a recycled cell does not hide a row that has no enter to play', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  answerUI();
  act(() => reanimated.flush());

  // `a` has been on screen, so it does not enter again.
  scrollTo(r, 0, data, options);
  expect(rows(r)).toEqual(['a']);
  expect(cellStyleOf(r, 'a')).toBeUndefined();
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  answerUI();
  expect(cellStyleOf(r, 'a')).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);
});

test('a list without an enter never hides a recycled row', () => {
  const options = { renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  answerUI();
  expect(cellStyleOf(r, 'c')).toBeUndefined();
});

test('a row in a cell made for it is hidden by the driver alone', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b'), options));
  expect(cellStyleOf(r, 'b')).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);
});

test('a cell recycled again before the UI thread answers stays hidden until its last row is there', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  scrollTo(r, 3, data, options);
  expect(cellStyleOf(r, 'd')).toEqual(HIDES);

  // The answer for `c` is late: the UI thread does not have the reset for `d` yet.
  answerUI(1);
  expect(cellStyleOf(r, 'd')).toEqual(HIDES);
  answerUI();
  expect(cellStyleOf(r, 'd')).toBeUndefined();
});

test('a late answer for a row with an enter does not hide the row at rest that replaced it', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);

  scrollTo(r, 0, data, options);
  expect(cellStyleOf(r, 'a')).toBeUndefined();
  answerUI();
  expect(cellStyleOf(r, 'a')).toBeUndefined();
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
});

// The plain hide only bridges the commit: a snapshot enter plays nothing on the driver, whose
// own hide holds until the run shows the row.
test('the plain hide of a recycled row ends though its enter never plays on the driver', async () => {
  const options = { enter: shatter(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);
  await settle();
  expect(fx.runs).toHaveLength(1);
  expect(reanimated.timings).toHaveLength(0);

  answerUI();
  const view = cellViewOf(r, 'c');
  expect(rn.props(view).style).toBeUndefined();
  expect(reanimated.styleOf(rn.props(view.children[0]!).style).opacity).toBe(0);
});

test('with reduced motion the plain hide of a recycled row ends the same way', () => {
  ctx = makeFlareContext({
    fx,
    capture: capture.capture,
    reducedMotion: staticReducedMotion(true),
  });
  const options = { enter: shatter(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);
  expect(fx.runs).toHaveLength(0);

  answerUI();
  expect(cellStyleOf(r, 'c')).toBeUndefined();
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
});

test('a row whose key leaves while its cell hides it is shown again to play its exit', () => {
  const options = { enter: fade(), exit: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  expect(cellStyleOf(r, 'c')).toEqual(HIDES);

  r.rerender(tree(items('a', 'b', 'd'), options));
  expect(rows(r)).toEqual(['c']);
  answerUI();
  expect(cellStyleOf(r, 'c')).toBeUndefined();
});

test('the answer of the UI thread for a list that has unmounted changes nothing', () => {
  const options = { enter: fade(), renderItem: renderCounted };
  const { r, data } = oneCell(options);
  scrollTo(r, 2, data, options);
  unmountNow(r);
  expect(() => answerUI()).not.toThrow();
});

// A transition whose render suspends is thrown away by React, and a later urgent render starts
// again from what was committed. The row the thrown-away render gave the cell must not survive it.
const never = new Promise<void>(() => {});

function Suspends({ when }: { when: boolean }): ReactNode {
  if (when) use(never);
  return null;
}

const cell = {
  setRow: (_row: string): void => {},
  tick: (): void => {},
};

function Cell({ initial }: { initial: string }): ReactNode {
  const [row, setRow] = useState(initial);
  const [, setTick] = useState(0);
  cell.setRow = setRow;
  cell.tick = () => setTick((n) => n + 1);
  return (
    <FlareContext.Provider value={ctx}>
      <Suspense fallback={null}>
        <RecycleKeyContext.Provider value={row}>
          <FlareView enter={fade()}>
            <Text testID={`row-${row}`}>{row}</Text>
          </FlareView>
        </RecycleKeyContext.Provider>
        <Suspends when={row !== initial} />
      </Suspense>
    </FlareContext.Provider>
  );
}

test('a row a discarded render gave the cell does not replay the enter of the row it holds', async () => {
  const r = mount(<Cell initial="a" />);
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);

  await act(async () => startTransition(() => cell.setRow('b')));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);

  await act(async () => cell.tick());
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);
});

test('a row whose cell is recycled while it exits is released', () => {
  const options = { exit: fade() };
  rn.listWindow = { first: 1, last: 1 };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  expect(listed()).toEqual(['a', 'b', 'c']);

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'c'), options));
  expect(listed()).toEqual(['a', 'c']);
});

test('prepareForLayoutAnimationRender is called exactly once per removal', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  expect(flashList.prepareCalls).toBe(0);

  // The row stays in the list while it exits, so nothing moves yet.
  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(flashList.prepareCalls).toBe(0);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
  expect(flashList.prepareCalls).toBe(1);

  r.rerender(tree(items('a', 'c'), options));
  expect(flashList.prepareCalls).toBe(1);

  r.rerender(tree(items('a'), options));
  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
  expect(flashList.prepareCalls).toBe(2);
});

test('prepareForLayoutAnimationRender is called before FlashList renders without the row', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  act(() => reanimated.flush());

  const first = flashList.renders.findIndex((list) => list.keys.length === 2);
  expect(flashList.renders[first]!.prepared).toBe(true);
  expect(flashList.renders.slice(0, first).every((list) => !list.prepared)).toBe(true);
});

test('a removal without an exit is prepared once too', () => {
  const r = mount(tree(items('a', 'b', 'c')));
  r.rerender(tree(items('a', 'c')));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(flashList.prepareCalls).toBe(1);
  expect(flashList.renders.at(-1)!.prepared).toBe(true);
});

test('an insert is prepared once', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(flashList.prepareCalls).toBe(1);
  expect(flashList.renders.at(-1)!.prepared).toBe(true);
});

test('the same rows with new items, in a new order, are not prepared', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('c', 'a', 'b'), options));
  expect(rows(r)).toEqual(['c', 'a', 'b']);
  expect(flashList.prepareCalls).toBe(0);
  expect(flashList.renders.at(-1)!.prepared).toBe(false);
});

test('the caller’s ref gets the FlashList handle, and the other props pass through', () => {
  const handles: unknown[] = [];
  const seen: string[] = [];
  const r = mount(
    <FlareFlashList
      ref={(handle) => {
        handles.push(handle);
      }}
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
  expect(flashList.renders.at(-1)!.props).toMatchObject({ testID: 'list', horizontal: true });
  expect(handles).toHaveLength(1);
  expect(handles[0]).toHaveProperty('prepareForLayoutAnimationRender');

  unmountNow(r);
  expect(handles.at(-1)).toBeNull();
});
