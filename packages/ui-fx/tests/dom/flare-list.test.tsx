import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode, StrictMode } from 'react';
import { fade, shatter } from '../../src/core/presets';
import type { FlareListProps, FlareListRowProps } from '../../src/dom/flare-list';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import {
  createMounter,
  expectNotSameNode,
  expectSameNode,
  installDom,
  type Rendered,
} from '../support/dom';
import { finishAnimations } from '../support/dom-harness';
import { type FakeAnimation, installFakeAnimate } from '../support/fake-animate';
import { createFakeFxRuntime, createTestContext } from '../support/fakes';
import { settle } from '../support/run';

installDom();
const waapi = installFakeAnimate();

const ROW_HEIGHT = 40;

// happy-dom lays nothing out: a row sits at its index among its siblings.
Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
  const siblings = this.parentElement === null ? [] : [...this.parentElement.children];
  return new DOMRect(0, Math.max(0, siblings.indexOf(this)) * ROW_HEIGHT, 100, ROW_HEIGHT);
};

const { FlareList, FlareSpan } = await import('../../src/dom');

interface Item {
  id: string;
}

type ListOptions = Omit<FlareListProps<Item>, 'items' | 'keyOf' | 'render'>;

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

const { mount, unmountAll } = createMounter();

/** The ids of the rows in the document, top to bottom. */
const rows = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-row]')].map((node) => node.getAttribute('data-row')!);

/** The element of the row under `id`: the one the list animates. */
const rowOf = (r: Rendered, id: string): HTMLElement =>
  r.container.querySelector(`[data-row="${id}"]`)!.parentElement!;

/** The reflow animations still on `el`: those that move it from an offset back to its place. */
const reflowsOn = (el: Element): FakeAnimation[] =>
  waapi.liveOn(el).filter((a) => a.options.easing === 'ease-out');

/**
 * How many keyframes of the enter fade of `el`, sampled 60 times a second, are still fully
 * transparent: the frames it waits through, and the one it starts on.
 */
const transparentFrames = (el: Element): number => {
  const [, paint] = waapi.liveOn(el);
  if (paint === undefined) throw new Error('the row plays no enter');
  return paint.keyframes.filter((frame) => frame.opacity === 0).length;
};

/** The whole milliseconds the enter of `el` lasts, its wait included. */
const enterMs = (el: Element): number => Math.round(Number(waapi.liveOn(el)[0]?.options.duration));

const FADE_MS = 200;
const STAGGERED = { enter: fade({ duration: FADE_MS / 1000 }), stagger: 0.04 };

beforeEach(() => {
  waapi.reset();
  fx = createFakeFxRuntime();
  // A capture function is what a FlareFxHost adds, and what makes a wrapper build its own target.
  ctx = createTestContext({
    fx,
    capture: () =>
      Promise.resolve({ width: 100, height: 40, pixelRatio: 1, padding: 0, handle: 0 }),
  });
});

afterEach(unmountAll);

test('the list is a <ul> of <li> rows, each holding what render returns', () => {
  const r = mount(tree(items('a', 'b')));
  const list = r.container.firstElementChild!;
  expect(list.tagName).toBe('UL');
  expect([...list.children].map((row) => row.tagName)).toEqual(['LI', 'LI']);
  expect(rows(r)).toEqual(['a', 'b']);
  expect(rowOf(r, 'a').textContent).toBe('a');
});

test.each([
  { as: 'ol', container: 'OL', row: 'LI' },
  { as: 'menu', container: 'MENU', row: 'LI' },
  { as: 'section', container: 'SECTION', row: 'DIV' },
] as const)('as="$as" gives a <$as> of $row rows', ({ as, container, row }) => {
  const r = mount(tree(items('a'), { as }));
  expect(r.container.firstElementChild!.tagName).toBe(container);
  expect(rowOf(r, 'a').tagName).toBe(row);
});

test('the container takes className, style, aria-* and data-*', () => {
  const r = mount(
    tree(items('a'), {
      className: 'grid',
      style: { display: 'grid', gap: 8 },
      'aria-label': 'Projects',
      'aria-busy': true,
      'data-testid': 'projects',
      'data-columns': 3,
    }),
  );
  const list = r.container.firstElementChild as HTMLElement;
  expect(list.tagName).toBe('UL');
  expect(list.className).toBe('grid');
  expect(list.style.display).toBe('grid');
  expect(list.style.gap).toBe('8px');
  expect(list.getAttribute('aria-label')).toBe('Projects');
  expect(list.getAttribute('aria-busy')).toBe('true');
  expect(list.getAttribute('data-testid')).toBe('projects');
  expect(list.getAttribute('data-columns')).toBe('3');
  // The rows are still the container's own children, and take none of it.
  expect(rows(r)).toEqual(['a']);
  expect(rowOf(r, 'a').className).toBe('');
  expect(rowOf(r, 'a').getAttribute('aria-label')).toBeNull();
});

test('rowProps as an object goes to every row', () => {
  const onClick = mock(() => {});
  const r = mount(
    tree(items('a', 'b'), {
      rowProps: { className: 'card', style: { padding: 4 }, 'data-kind': 'project', onClick },
    }),
  );
  for (const id of ['a', 'b']) {
    const row = rowOf(r, id);
    expect(row.tagName).toBe('LI');
    expect(row.className).toBe('card');
    expect(row.style.padding).toBe('4px');
    expect(row.getAttribute('data-kind')).toBe('project');
    expect(row.textContent).toBe(id);
  }
  act(() => rowOf(r, 'b').click());
  expect(onClick).toHaveBeenCalledTimes(1);
});

test('rowProps as a function is called with each item and its key', () => {
  const rowProps = mock(
    (item: Item, key: string): FlareListRowProps => ({
      className: `card card-${item.id}`,
      'aria-label': `Project ${key}`,
    }),
  );
  const r = mount(tree(items('a', 'b'), { as: 'section', rowProps }));
  expect(rowOf(r, 'a').tagName).toBe('DIV');
  expect(rowOf(r, 'a').className).toBe('card card-a');
  expect(rowOf(r, 'b').className).toBe('card card-b');
  expect(rowOf(r, 'b').getAttribute('aria-label')).toBe('Project b');
  expect(rowProps.mock.calls).toContainEqual([{ id: 'a' }, 'a']);
});

test('an exiting row keeps the rowProps of the item it last had, and is still hidden', async () => {
  const options: ListOptions = {
    exit: fade(),
    rowProps: (item) => ({ className: `card-${item.id}`, 'aria-hidden': false }),
  };
  const r = mount(tree(items('a', 'b'), options));
  const b = rowOf(r, 'b');
  expect(b.getAttribute('aria-hidden')).toBe('false');

  r.rerender(tree(items('a'), options));
  expect(b.isConnected).toBe(true);
  expect(b.className).toBe('card-b');
  expect(b.getAttribute('aria-hidden')).toBe('true');

  await finishAnimations(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a']);
});

test('the type of rowProps has no enter, exit, ref or key', () => {
  const refused: FlareListRowProps[] = [
    // @ts-expect-error the list gives a row its enter
    { enter: fade() },
    // @ts-expect-error the list gives a row its exit
    { exit: fade() },
    // @ts-expect-error a row takes no ref
    { ref: () => {} },
    // @ts-expect-error a row has the key of its item
    { key: 'a' },
  ];
  expect(refused).toHaveLength(4);
});

test('rowProps cannot give a row an enter or an exit the list does not have', () => {
  // What the type refuses, as a caller without types can still pass it.
  const hostile: object = { enter: fade(), exit: fade(), className: 'card' };
  const options: ListOptions = { animateInitial: true, rowProps: hostile as FlareListRowProps };
  const r = mount(tree(items('a', 'b'), options));
  expect(rowOf(r, 'a').className).toBe('card');
  expect(waapi.animations).toHaveLength(0);

  r.rerender(tree(items('a'), options));
  expect(rows(r)).toEqual(['a']);
});

test('rowProps cannot replace the enter and the exit of the list', async () => {
  const hostile: object = { enter: fade({ duration: 5 }), exit: shatter() };
  const options: ListOptions = {
    enter: fade({ duration: FADE_MS / 1000 }),
    exit: fade(),
    rowProps: hostile as FlareListRowProps,
  };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b'), options));
  const b = rowOf(r, 'b');
  expect(enterMs(b)).toBe(FADE_MS);

  r.rerender(tree(items('a'), options));
  await settle();
  // The list's fade plays on the row itself. A shatter would be a run of the FX runtime.
  expect(fx.runs).toHaveLength(0);
  expect(b.getAttribute('aria-hidden')).toBe('true');
  await finishAnimations(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a']);
});

test('rowProps cannot give a row a ref or a key', () => {
  const ref = mock((_node: unknown) => {});
  const error = spyOn(console, 'error').mockImplementation(() => {});
  try {
    let render = 0;
    // A key that changed with every render would mount the row anew each time.
    const rowProps = (): FlareListRowProps => {
      const hostile: object = { ref, key: `render-${render++}`, className: 'card' };
      return hostile as FlareListRowProps;
    };
    const r = mount(tree(items('a'), { rowProps }));
    const a = rowOf(r, 'a');
    expect(a.className).toBe('card');

    r.rerender(tree(items('a'), { rowProps }));
    expectSameNode(rowOf(r, 'a'), a);
    expect(ref).not.toHaveBeenCalled();
    // React logs an error for a `key` that reaches an element through a spread.
    expect(error).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});

/** What `console.warn` was called with while `body` ran under this `NODE_ENV`. */
const warningsUnder = (nodeEnv: string, body: () => void): string[] => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    body();
    return warn.mock.calls.map((call) => String(call[0]));
  } finally {
    warn.mockRestore();
    process.env.NODE_ENV = before;
  }
};

test('two items with one key warn in development, once per key, and render the first', () => {
  const data = [{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'a' }];
  const warnings = warningsUnder('development', () => {
    const r = mount(tree(data));
    expect(rows(r)).toEqual(['a', 'b']);
    r.rerender(tree([...data]));
    r.rerender(tree([...data, { id: 'b' }]));
  });
  expect(warnings).toHaveLength(2);
  expect(warnings[0]).toContain('FlareList');
  expect(warnings[0]).toContain('"a"');
  expect(warnings[1]).toContain('"b"');
});

test('StrictMode: a shared key still warns once', () => {
  const warnings = warningsUnder('development', () => {
    mount(<StrictMode>{tree(items('a', 'a'))}</StrictMode>);
  });
  expect(warnings).toHaveLength(1);
});

test('a shared key does not warn in production, and items with their own keys never do', () => {
  expect(warningsUnder('production', () => void mount(tree(items('a', 'a'))))).toEqual([]);
  expect(warningsUnder('development', () => void mount(tree(items('a', 'b'))))).toEqual([]);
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

  await finishAnimations(waapi.liveOn(b));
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

  await finishAnimations(waapi.liveOn(b));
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

  await finishAnimations(waapi.liveOn(b));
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

test('rows that leave in one commit are measured once, so the row below moves up past both', () => {
  const r = mount(tree(items('a', 'b', 'c', 'd')));
  const d = rowOf(r, 'd');
  r.rerender(tree(items('a', 'd')));
  expect(rows(r)).toEqual(['a', 'd']);

  // Two rows of 40 px left above it. A measure taken again after the first had gone would say 40.
  const [reflow] = reflowsOn(d);
  expect(reflow!.keyframes).toEqual([
    { transform: 'translate(0px, 80px)' },
    { transform: 'translate(0px, 0px)' },
  ]);
  expect(reflowsOn(d)).toHaveLength(1);
  expect(reflowsOn(rowOf(r, 'a'))).toHaveLength(0);
});

test('a snapshot exit releases at handoff, so the next row’s FLIP starts in the same frame', async () => {
  const options = { exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const b = rowOf(r, 'b');
  const c = rowOf(r, 'c');

  r.rerender(tree(items('a', 'c'), options));
  await settle();
  expect(fx.runs).toHaveLength(1);
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(waapi.animations).toHaveLength(0);
  expect(b.style.visibility).toBe('');

  // No frame passes and the run has not ended: the row is gone and the next one already moves.
  act(() => fx.handoff());
  // The runtime hid the row through the target the row's own wrapper built, then let it go.
  expect(b.style.visibility).toBe('hidden');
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

test('with a stagger of 0.04 s, three appended rows start their enter 0, 0.04 and 0.08 s in', () => {
  const r = mount(tree(items('a'), STAGGERED));
  r.rerender(tree(items('a', 'b', 'c', 'd'), STAGGERED));
  const [b, c, d] = ['b', 'c', 'd'].map((id) => rowOf(r, id));

  expect(waapi.liveOn(rowOf(r, 'a'))).toHaveLength(0);
  expect([b, c, d].map((row) => enterMs(row!))).toEqual([FADE_MS, FADE_MS + 40, FADE_MS + 80]);
  // Frames are 1/60 s apart: a wait of 0.04 s covers frames 0 to 2, and one of 0.08 s 0 to 4.
  expect([b, c, d].map((row) => transparentFrames(row!))).toEqual([1, 3, 5]);
});

test('stagger counts from 0 again for the rows of a later commit', () => {
  const r = mount(tree(items('a'), STAGGERED));
  r.rerender(tree(items('a', 'b', 'c'), STAGGERED));
  r.rerender(tree(items('a', 'b', 'c', 'd'), STAGGERED));
  const [b, c, d] = ['b', 'c', 'd'].map((id) => rowOf(r, id));

  expect([b, c, d].map((row) => enterMs(row!))).toEqual([FADE_MS, FADE_MS + 40, FADE_MS]);
  expect([b, c, d].map((row) => transparentFrames(row!))).toEqual([1, 3, 1]);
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
  await finishAnimations(waapi.liveOn(b));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(reflowsOn(c)).toHaveLength(1);
});
