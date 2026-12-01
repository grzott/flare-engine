import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode, StrictMode } from 'react';
import { fade, shatter } from '../../src/core/presets';
import { createPresetRegistry, type PresetRef } from '../../src/core/registry';
import type { FlareListProps } from '../../src/dom/flare-list';
import type { ElementPlatform } from '../../src/runtime/element';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import {
  expectNotSameNode,
  expectSameNode,
  installDom,
  type Rendered,
  render,
} from '../support/dom';
import { type FakeAnimation, installFakeAnimate } from '../support/fake-animate';
import { createFakeFxRuntime, createFakeTarget, staticReducedMotion } from '../support/fakes';

installDom();
const waapi = installFakeAnimate();

const ROW_HEIGHT = 40;

// happy-dom lays nothing out: a row sits at its index among its siblings.
Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
  const siblings = this.parentElement === null ? [] : [...this.parentElement.children];
  return new DOMRect(0, Math.max(0, siblings.indexOf(this)) * ROW_HEIGHT, 100, ROW_HEIGHT);
};

/** The `enter` each element was mounted with, in mount order. */
const enters = new Map<ElementPlatform, PresetRef | undefined>();

const element = await import('../../src/runtime/element');
// Taken before the mock: bun patches the loaded module, so `element.useFlareElement` becomes the spy.
const useRealElement = element.useFlareElement;
mock.module('../../src/runtime/element', () => ({
  ...element,
  useFlareElement: (...args: Parameters<typeof useRealElement>) => {
    const [options, platform] = args;
    // The wrappers give an element no capture target, so the tests give it one.
    platform.target ??= createFakeTarget();
    if (!enters.has(platform)) enters.set(platform, options.enter);
    return useRealElement(...args);
  },
}));

const { FlareList, FlareSpan } = await import('../../src/dom');

interface Item {
  id: string;
}

type ListOptions = Partial<
  Pick<FlareListProps<Item>, 'as' | 'enter' | 'exit' | 'stagger' | 'animateInitial'>
>;

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));
const keyOf = (item: Item): string => item.id;
const renderRow = (item: Item, key: string): ReactNode => <span data-row={key}>{item.id}</span>;

let fx = createFakeFxRuntime();
let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareList items={data} keyOf={keyOf} render={renderRow} {...options} />
  </FlareContext.Provider>
);

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

/** The ids of the rows in the document, top to bottom. */
const rows = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-row]')].map((node) => node.getAttribute('data-row')!);

/** The element of the row under `id`: the one the list animates. */
const rowOf = (r: Rendered, id: string): HTMLElement =>
  r.container.querySelector(`[data-row="${id}"]`)!.parentElement!;

/** The reflow animations still on `el`: those that move it from an offset back to its place. */
const reflowsOn = (el: Element): FakeAnimation[] =>
  waapi.liveOn(el).filter((a) => a.options.easing === 'ease-out');

/** Seconds an enter waits before it starts. */
const startOf = (enter: PresetRef | undefined): number => {
  if (enter === undefined || typeof enter === 'string') throw new Error('no enter to read');
  return enter.kind === 'timeline' ? enter.entries[0]!.start : (enter.delay ?? 0);
};

/** Runs the animations to their end and lets the driver hear of it. */
const finish = async (animations: FakeAnimation[]): Promise<void> => {
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
};

/** Lets the measure of a snapshot exit land, so its run starts. */
const settle = async (): Promise<void> => {
  await act(async () => {});
};

beforeEach(() => {
  waapi.reset();
  enters.clear();
  fx = createFakeFxRuntime();
  ctx = {
    registry: createPresetRegistry(),
    reducedMotion: staticReducedMotion(false),
    fx,
    capture: null,
    overlay: null,
    hostFactory: null,
    rtl: false,
  };
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('the list is a <ul> of <li> rows, each holding what render returns', () => {
  const r = mount(tree(items('a', 'b')));
  const list = r.container.firstElementChild!;
  expect(list.tagName).toBe('UL');
  expect([...list.children].map((row) => row.tagName)).toEqual(['LI', 'LI']);
  expect(rows(r)).toEqual(['a', 'b']);
  expect(rowOf(r, 'a').textContent).toBe('a');
});

test('as names the container: anything but a list element gets <div> rows', () => {
  const ordered = mount(tree(items('a'), { as: 'ol' }));
  expect(ordered.container.firstElementChild!.tagName).toBe('OL');
  expect(rowOf(ordered, 'a').tagName).toBe('LI');

  const section = mount(tree(items('a'), { as: 'section' }));
  expect(section.container.firstElementChild!.tagName).toBe('SECTION');
  expect(rowOf(section, 'a').tagName).toBe('DIV');
});

test('the rows of the first render do not enter, unless animateInitial is set', () => {
  mount(tree(items('a', 'b'), { enter: fade() }));
  expect(waapi.animations).toHaveLength(0);

  const r = mount(tree(items('a', 'b'), { enter: fade(), animateInitial: true }));
  expect(waapi.liveOn(rowOf(r, 'a'))).toHaveLength(2);
  expect(waapi.liveOn(rowOf(r, 'b'))).toHaveLength(2);
});

test('a row added later enters, and a re-render does not play it again', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b'), options));
  expect(waapi.liveOn(rowOf(r, 'a'))).toHaveLength(0);
  expect(waapi.animations).toHaveLength(2);

  r.rerender(tree(items('a', 'b'), options));
  expect(waapi.animations).toHaveLength(2);
});

test('a removed row stays rendered until its exit releases it, then the rows below reflow', async () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const b = rowOf(r, 'b');
  const c = rowOf(r, 'c');

  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(b.getAttribute('aria-hidden')).toBe('true');
  expect(reflowsOn(c)).toHaveLength(0);

  await finish(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(b.isConnected).toBe(false);

  const [reflow] = reflowsOn(c);
  expect(reflow!.keyframes).toEqual([
    { transform: `translate(0px, ${ROW_HEIGHT}px)` },
    { transform: 'translate(0px, 0px)' },
  ]);
  expect(reflow!.options.composite).toBe('add');
  expect(reflowsOn(rowOf(r, 'a'))).toHaveLength(0);
});

test('a row holding a Flare component with no exit stays until its own exit ends', async () => {
  const nested = (item: Item, key: string): ReactNode => (
    <span data-row={key}>
      <FlareSpan>{item.id}</FlareSpan>
    </span>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareList items={data} keyOf={keyOf} render={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));
  const b = rowOf(r, 'b');

  r.rerender(list(items('a')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(b.getAttribute('aria-hidden')).toBe('true');

  await finish(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a']);
});

test('a Flare component inside a removed row does not play its own exit', async () => {
  const onExited = mock((_finished: boolean) => {});
  const nested = (item: Item, key: string): ReactNode => (
    <span data-row={key}>
      <FlareSpan data-inner={key} exit={fade()} onExited={onExited}>
        {item.id}
      </FlareSpan>
    </span>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareList items={data} keyOf={keyOf} render={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));
  const b = rowOf(r, 'b');
  const inner = r.container.querySelector('[data-inner="b"]')!;

  r.rerender(list(items('a')));
  expect(waapi.liveOn(inner)).toHaveLength(0);
  expect(inner.getAttribute('aria-hidden')).toBeNull();
  expect(waapi.liveOn(b).length).toBeGreaterThan(0);

  await finish(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a']);
  expect(inner.isConnected).toBe(false);
  expect(onExited).not.toHaveBeenCalled();
});

test('a removed row without an exit leaves at once, and the rows below reflow', () => {
  const r = mount(tree(items('a', 'b', 'c')));
  const c = rowOf(r, 'c');
  r.rerender(tree(items('a', 'c')));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(reflowsOn(c)).toHaveLength(1);
});

test('a snapshot exit releases at handoff, so the next row’s FLIP starts in the same frame', async () => {
  const options = { exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const c = rowOf(r, 'c');

  r.rerender(tree(items('a', 'c'), options));
  await settle();
  expect(fx.runs).toHaveLength(1);
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(waapi.animations).toHaveLength(0);

  // No frame passes and the run has not ended: the row is gone and the next one already moves.
  act(() => fx.handoff());
  expect(rows(r)).toEqual(['a', 'c']);
  const [reflow] = reflowsOn(c);
  expect(reflow!.keyframes[0]).toEqual({ transform: `translate(0px, ${ROW_HEIGHT}px)` });
  expect(reflowsOn(rowOf(r, 'a'))).toHaveLength(0);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(reflowsOn(c)).toHaveLength(1);
});

test('undo: a key re-added during a snapshot exit gives one row, which enters fresh', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const old = rowOf(r, 'b');
  r.rerender(tree(items('a', 'c'), options));
  await settle();
  act(() => fx.handoff());
  const run = fx.runs[0]!;

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  const fresh = rowOf(r, 'b');
  expectNotSameNode(fresh, old);
  // The new row plays its own enter, and nothing reaches the old overlay.
  const [, paint] = waapi.liveOn(fresh);
  expect(waapi.liveOn(fresh)).toHaveLength(2);
  expect(paint!.keyframes[0]!.opacity).toBe(0);
  expect(run.cancelResults).toEqual([]);
  expect(fx.runs).toHaveLength(1);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expectSameNode(rowOf(r, 'b'), fresh);
  expect(run.cancelResults).toEqual([]);
});

test('undo in the very commit of the handoff still gives one row, which enters', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const old = rowOf(r, 'b');
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  act(() => {
    fx.handoff();
    r.rerender(tree(items('a', 'b', 'c'), options));
  });
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expectNotSameNode(rowOf(r, 'b'), old);
  expect(waapi.liveOn(rowOf(r, 'b'))).toHaveLength(2);
});

test('undo before the handoff keeps the row and cancels its run', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const b = rowOf(r, 'b');
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expectSameNode(rowOf(r, 'b'), b);
  expect(fx.runs[0]!.cancelResults).toEqual([true]);
  expect(waapi.animations).toHaveLength(0);
});

test('stagger offsets are 0, 0.04, 0.08 for three appended rows', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const [first, ...appended] = [...enters.values()];
  expect(first).toBeUndefined();
  expect(appended).toHaveLength(3);
  const starts = appended.map(startOf);
  expect(starts[0]).toBe(0);
  expect(starts[1]).toBeCloseTo(0.04, 9);
  expect(starts[2]).toBeCloseTo(0.08, 9);
});

test('stagger counts from 0 again for the rows of a later commit', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const starts = [...enters.values()].slice(1).map(startOf);
  expect(starts[0]).toBe(0);
  expect(starts[1]).toBeCloseTo(0.04, 9);
  expect(starts[2]).toBe(0);
});

test('StrictMode: a removed row still exits, releases and lets the rest reflow', async () => {
  const options = { enter: fade(), exit: fade() };
  const r = mount(<StrictMode>{tree(items('a', 'b', 'c'), options)}</StrictMode>);
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(waapi.animations).toHaveLength(0);
  const b = rowOf(r, 'b');
  const c = rowOf(r, 'c');

  r.rerender(<StrictMode>{tree(items('a', 'c'), options)}</StrictMode>);
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  await finish(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(reflowsOn(c)).toHaveLength(1);
});
