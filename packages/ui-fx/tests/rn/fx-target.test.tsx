import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { shatter } from '../../src/core/presets';
import { RecycleKeyContext } from '../../src/runtime/element';
import { FlarePresence } from '../../src/runtime/presence';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import { ContextProbe } from '../support/context-probe';
import { expectSameNode, expectSameNodes, installDom, type Rendered } from '../support/dom';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { createMounts, frame, silenceWarnings } from '../support/rn-harness';
import { settle, settleFrames } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlarePressable, FlareProvider, FlareText, FlareView, useFlareFx } = await import(
  '../../src/index'
);
const { CAPTURE_PADDING, FlareFxHost } = await import('../../src/fx.native');
const { View } = await import('react-native');

// The mock has no display-mode module, which warns at every handoff.
const warn = silenceWarnings();

const { mount, unmountAll } = createMounts();

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
  warn.mockClear();
});

afterEach(unmountAll);

type Wrap = (children: ReactNode) => ReactNode;

const PLAIN_ROOT = { padding: 24, margin: -24 };
const GROWING_ROOT = { padding: 24, margin: -24, flexGrow: 1, flexShrink: 1 };
const SHRINKING_ROOT = { padding: 24, margin: -24, flexShrink: 1 };
const ROW_ROOT = { ...GROWING_ROOT, flexDirection: 'row' };

const FILLS = { flexGrow: 1, flexShrink: 1 };
const SHRINKS = { flexShrink: 1 };

/** Every part of a `style` prop, an animated style included, in order. */
const partsOf = (style: unknown): unknown[] =>
  (Array.isArray(style) ? style.flat(Number.POSITIVE_INFINITY) : [style]).filter(
    (part) => part != null && part !== false,
  );

/** The plain parts of a `style` prop merged in order, without the animated style. */
const plainOf = (style: unknown): Record<string, unknown> => {
  const merged: Record<string, unknown> = {};
  for (const part of partsOf(style)) {
    if (!reanimated.isAnimatedStyle(part)) Object.assign(merged, part);
  }
  return merged;
};

/** The plain styles of the three views of the element `testID` under a host. */
const viewsOf = (r: Rendered, testID: string): Record<'outer' | 'root' | 'element', unknown> => {
  const element = find(r, testID);
  const root = element?.parentElement ?? null;
  const outer = root?.parentElement ?? null;
  return {
    outer: plainOf(rn.props(outer).style),
    root: rn.props(root).style,
    element: plainOf(rn.props(element).style),
  };
};

const underHost: Wrap = (children) => (
  <FlareProvider>
    <FlareFxHost>{children}</FlareFxHost>
  </FlareProvider>
);

const underProvider: Wrap = (children) => <FlareProvider>{children}</FlareProvider>;

const list = (wrap: Wrap, show: boolean, onExited?: (finished: boolean) => void): ReactNode =>
  wrap(
    <FlarePresence>
      {show ? <FlareView key="a" testID="row" exit={shatter()} onExited={onExited} /> : null}
    </FlarePresence>,
  );

const contextUnder = (wrap: Wrap): FlareContextValue => {
  let seen: FlareContextValue | null = null;
  mount(
    wrap(
      <ContextProbe
        onContext={(ctx) => {
          seen = ctx;
        }}
      />,
    ),
  );
  if (seen === null) throw new Error('the probe never rendered');
  return seen;
};

test('the context carries a capture function under a FlareFxHost, and null without one', () => {
  expect(typeof contextUnder(underHost).capture).toBe('function');
  expect(contextUnder(underProvider).capture).toBeNull();
  expect(contextUnder((children) => children).capture).toBeNull();
});

test('without a host a wrapper renders its host view and nothing around it', () => {
  const r = mount(
    <FlarePresence>
      <FlareView testID="box" />
    </FlarePresence>,
  );
  const box = find(r, 'box');

  expect(r.container.children).toHaveLength(1);
  expectSameNode(r.container.firstElementChild, box);
});

test('a FlareProvider alone adds no view around a wrapper either', () => {
  const provided = mount(underProvider(<FlareView testID="box" />));

  // The provider's overlay layer follows the wrapper; nothing is around it.
  expectSameNode(find(provided, 'box')?.parentElement, provided.container);
  expectSameNode(provided.container.firstElementChild, find(provided, 'box'));
});

test('under a host a wrapper sits in a view Fabric may not flatten, padded by the capture padding', () => {
  const r = mount(underHost(<FlareView testID="box" />));
  const root = find(r, 'box')?.parentElement ?? null;
  const props = rn.props(root);

  expect(CAPTURE_PADDING).toBe(24);
  expect(props.collapsable).toBe(false);
  // The margin takes back what the padding adds, so the element stays where it was. An element
  // that does not flex gets a root that does not grow: a growing one would make the view around
  // it as high as its parent.
  expect(props.style).toEqual({ padding: CAPTURE_PADDING, margin: -CAPTURE_PADDING });
  expect(props.pointerEvents).toBe('box-none');
  expect(root?.children).toHaveLength(1);
  const around = root?.parentElement;
  expect(reanimated.styleOf(rn.props(around ?? null).style)).toEqual({ opacity: 1 });
  expect(around?.children).toHaveLength(1);
});

const INSETS = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
const COLUMN = { width: 200, height: 300 } as const;
const ROW = { ...COLUMN, flexDirection: 'row' } as const;
const CENTRED = { ...COLUMN, alignItems: 'center', justifyContent: 'center' } as const;

// The first six rows of the table in #944: what the parent is, and the style of the element.
test.each<{
  name: string;
  parent: ViewStyle;
  beside?: boolean;
  style: ViewStyle;
}>([
  { name: 'flex: 1 in a column', parent: COLUMN, style: { flex: 1 } },
  { name: 'flex: 1 in a row', parent: ROW, style: { flex: 1 } },
  {
    name: 'flexGrow: 1 in a row, beside a view',
    parent: ROW,
    beside: true,
    style: { flexGrow: 1 },
  },
  {
    name: "height: '50%' in a column that centres",
    parent: CENTRED,
    style: { width: 80, height: '50%' },
  },
  { name: 'absolute insets of 0 in a column', parent: COLUMN, style: INSETS },
  { name: 'absolute insets of 0 in a row', parent: ROW, style: INSETS },
])('under a host the outer view takes $name, and the root and the element fill it', (c) => {
  const kept = { backgroundColor: 'red', padding: 4 };
  const r = mount(
    underHost(
      <View style={c.parent}>
        {c.beside ? <View style={{ width: 20, height: 120 }} /> : null}
        <FlareView testID="box" style={[kept, c.style]} />
      </View>,
    ),
  );

  expect(viewsOf(r, 'box')).toEqual({
    outer: { ...c.style },
    root: GROWING_ROOT,
    element: { ...kept, ...FILLS },
  });
});

// None of these has a key that sets a width or where the element stands.
test.each<{ name: string; style: ViewStyle | undefined }>([
  { name: 'no style', style: undefined },
  { name: 'a look alone', style: { backgroundColor: 'red', padding: 4, overflow: 'hidden' } },
  { name: 'a height alone', style: { height: 50 } },
  {
    name: 'every key that sets a height',
    style: { height: 50, minHeight: 5, maxHeight: 70, aspectRatio: 2 },
  },
  { name: 'flex: 0', style: { flex: 0 } },
  { name: 'flexGrow: 0', style: { flexGrow: 0 } },
  { name: 'a margin that is undefined', style: { height: 50, margin: undefined } },
])('under a host an element with $name is not placed, and keeps its style', ({ style }) => {
  const r = mount(underHost(<FlareView testID="box" style={style} />));

  // The outer view has no layout style, the root does not grow and the element has what it gave.
  expect(viewsOf(r, 'box')).toEqual({ outer: {}, root: PLAIN_ROOT, element: { ...style } });
});

const ROW_CENTRED = { ...ROW, alignItems: 'center' } as const;
const COLUMN_CENTRED = { ...COLUMN, alignItems: 'center' } as const;
const BOX = { width: 80, height: 40 } as const;

// The first nine rows of the table in #953. `moved` is what the outer view takes of `style`.
test.each<{
  name: string;
  parent: ViewStyle;
  text?: boolean;
  style: ViewStyle;
  moved: ViewStyle;
  kept: ViewStyle;
}>([
  {
    name: 'a text with flexShrink: 1 in a row that centres',
    parent: ROW_CENTRED,
    text: true,
    style: { flexShrink: 1 },
    moved: { flexShrink: 1 },
    kept: {},
  },
  {
    name: 'a text with flexShrink: 1 in a row 56 high that centres',
    parent: { ...ROW_CENTRED, height: 56 },
    text: true,
    style: { flexShrink: 1 },
    moved: { flexShrink: 1 },
    kept: {},
  },
  {
    name: 'width: 150, flexShrink: 1 in a row that centres',
    parent: ROW_CENTRED,
    style: { width: 150, height: 40, flexShrink: 1 },
    moved: { width: 150, flexShrink: 1 },
    kept: { height: 40 },
  },
  {
    name: 'height: 200, flexShrink: 1 in a column',
    parent: COLUMN,
    style: { height: 200, flexShrink: 1 },
    moved: { flexShrink: 1 },
    kept: { height: 200 },
  },
  {
    name: "alignSelf: 'center' in a row",
    parent: ROW,
    style: { ...BOX, alignSelf: 'center' },
    moved: { width: 80, alignSelf: 'center' },
    kept: { height: 40 },
  },
  {
    name: "alignSelf: 'flex-end' in a row that centres",
    parent: ROW_CENTRED,
    style: { ...BOX, alignSelf: 'flex-end' },
    moved: { width: 80, alignSelf: 'flex-end' },
    kept: { height: 40 },
  },
  {
    name: "alignSelf: 'stretch' in a column that centres",
    parent: COLUMN_CENTRED,
    style: { height: 40, alignSelf: 'stretch' },
    moved: { alignSelf: 'stretch' },
    kept: { height: 40 },
  },
  {
    name: "marginLeft: 'auto' in a row that centres",
    parent: ROW_CENTRED,
    style: { ...BOX, marginLeft: 'auto' },
    moved: { width: 80, marginLeft: 'auto' },
    kept: { height: 40 },
  },
  {
    name: "marginLeft: 'auto' in a column that centres",
    parent: COLUMN_CENTRED,
    style: { ...BOX, marginLeft: 'auto' },
    moved: { width: 80, marginLeft: 'auto' },
    kept: { height: 40 },
  },
])('under a host the outer view takes the width of $name, and nothing grows', (c) => {
  const look = { backgroundColor: 'red' };
  const Element = c.text ? FlareText : FlareView;
  const r = mount(
    underHost(
      <View style={c.parent}>
        <View style={{ width: 20, height: 20 }} />
        <Element testID="box" style={[look, c.style]} />
      </View>,
    ),
  );

  expect(viewsOf(r, 'box')).toEqual({
    outer: c.moved,
    root: SHRINKING_ROOT,
    element: { ...look, ...c.kept, ...SHRINKS },
  });
});

const RTL_COLUMN = { ...COLUMN, direction: 'rtl' } as const;

// The table in #965, and the styles that kept the element's whole style before it. `moved` is
// what the outer view takes of `style`.
test.each<{
  name: string;
  parent?: ViewStyle;
  style: ViewStyle;
  moved: ViewStyle;
  kept: ViewStyle;
}>([
  {
    name: 'margin: 40',
    style: { ...BOX, margin: 40 },
    moved: { width: 80, margin: 40 },
    kept: { height: 40 },
  },
  {
    name: 'marginHorizontal: 16',
    style: { height: 40, marginHorizontal: 16 },
    moved: { marginHorizontal: 16 },
    kept: { height: 40 },
  },
  {
    name: 'marginTop: 16',
    style: { height: 40, marginTop: 16 },
    moved: { marginTop: 16 },
    kept: { height: 40 },
  },
  {
    name: 'marginStart: 16',
    style: { height: 40, marginStart: 16 },
    moved: { marginStart: 16 },
    kept: { height: 40 },
  },
  {
    name: "margin: '10%'",
    style: { height: 40, margin: '10%' },
    moved: { margin: '10%' },
    kept: { height: 40 },
  },
  {
    name: 'marginLeft: -8',
    style: { height: 40, marginLeft: -8 },
    moved: { marginLeft: -8 },
    kept: { height: 40 },
  },
  {
    name: 'a margin and an alignSelf of auto',
    style: { margin: 8, alignSelf: 'auto' },
    moved: { margin: 8, alignSelf: 'auto' },
    kept: {},
  },
  {
    name: 'top: 4 and no position',
    style: { height: 40, top: 4 },
    moved: { top: 4 },
    kept: { height: 40 },
  },
  {
    name: 'left: 4 and no position',
    style: { height: 40, left: 4 },
    moved: { left: 4 },
    kept: { height: 40 },
  },
  {
    name: 'bottom: 4 and no position',
    style: { height: 40, bottom: 4 },
    moved: { bottom: 4 },
    kept: { height: 40 },
  },
  {
    name: 'relative insets',
    style: { position: 'relative', top: 4, left: 4 },
    moved: { position: 'relative', top: 4, left: 4 },
    kept: {},
  },
  {
    name: 'an inset beside an alignSelf',
    style: { ...BOX, alignSelf: 'center', top: 4 },
    moved: { width: 80, alignSelf: 'center', top: 4 },
    kept: { height: 40 },
  },
  {
    name: 'width: 100 in a right-to-left column 200 wide',
    parent: RTL_COLUMN,
    style: { width: 100, height: 50 },
    moved: { width: 100 },
    kept: { height: 50 },
  },
  {
    name: 'maxWidth: 100 in a right-to-left column 200 wide',
    parent: RTL_COLUMN,
    style: { maxWidth: 100, height: 50 },
    moved: { maxWidth: 100 },
    kept: { height: 50 },
  },
  {
    name: 'a fixed size',
    style: { width: 100, height: 50 },
    moved: { width: 100 },
    kept: { height: 50 },
  },
  {
    name: 'flexShrink: 0',
    style: { width: 80, flexShrink: 0 },
    moved: { width: 80, flexShrink: 0 },
    kept: {},
  },
  {
    name: 'zIndex: 2',
    style: { height: 40, zIndex: 2 },
    moved: { zIndex: 2 },
    kept: { height: 40 },
  },
  {
    name: "display: 'none'",
    style: { height: 40, display: 'none' },
    moved: { display: 'none' },
    kept: { height: 40 },
  },
])(
  'under a host an element with $name is laid out through the outer view, and nothing grows',
  (c) => {
    const look = { backgroundColor: 'red' };
    const r = mount(
      underHost(
        <View style={c.parent ?? COLUMN}>
          <FlareView testID="box" style={[look, c.style]} />
        </View>,
      ),
    );

    expect(viewsOf(r, 'box')).toEqual({
      outer: c.moved,
      root: SHRINKING_ROOT,
      element: { ...look, ...c.kept, ...SHRINKS },
    });
  },
);

const MARGIN_AND_INSET_KEYS = [
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'marginStart',
  'marginEnd',
  'marginHorizontal',
  'marginVertical',
  'marginBlock',
  'marginBlockStart',
  'marginBlockEnd',
  'marginInline',
  'marginInlineStart',
  'marginInlineEnd',
  'top',
  'right',
  'bottom',
  'left',
  'start',
  'end',
  'inset',
  'insetBlock',
  'insetBlockStart',
  'insetBlockEnd',
  'insetInline',
  'insetInlineStart',
  'insetInlineEnd',
] as const;

// The layers draw a capture `image.padding` before the measured element, so the element has to
// stand at the capture padding from the left and the top of the root. A margin or an inset of its
// own inside the root would put it farther in, and the effect would be drawn shifted by it (#965).
test.each(MARGIN_AND_INSET_KEYS)(
  'under a host an element has no %s of its own inside the capture root',
  (key) => {
    for (const value of [8, -8, '10%'] as const) {
      const style = { height: 40, position: 'relative', [key]: value } as const;
      const r = mount(underHost(<FlareView testID="box" style={style} />));
      const views = viewsOf(r, 'box');

      expect(views.outer).toEqual({ position: 'relative', [key]: value });
      expect(views.root).toEqual({
        ...SHRINKS,
        padding: CAPTURE_PADDING,
        margin: -CAPTURE_PADDING,
      });
      expect(views.element).toEqual({ height: 40, ...SHRINKS });
    }
  },
);

// The tenth row of the table in #953.
test("under a host an element with width: '50%' and no height is laid out through two rows", () => {
  const r = mount(
    underHost(
      <View style={ROW_CENTRED}>
        <FlareView testID="box" style={{ width: '50%', backgroundColor: 'red' }} />
      </View>,
    ),
  );

  expect(viewsOf(r, 'box')).toEqual({
    outer: { width: '50%', flexDirection: 'row' },
    root: ROW_ROOT,
    element: { backgroundColor: 'red', ...FILLS },
  });
});

test.each<{ name: string; style: ViewStyle; row: boolean }>([
  { name: "height: 'auto'", style: { width: '50%', height: 'auto' }, row: true },
  { name: 'flex: 1', style: { width: '50%', flex: 1 }, row: true },
  { name: 'a set height', style: { width: '50%', height: 40 }, row: false },
  { name: 'a percent height', style: { width: '50%', height: '50%' }, row: false },
  { name: 'no width but a percent height', style: { height: '50%' }, row: false },
])('under a host the views of an element with a percent width and $name are rows: $row', (c) => {
  const r = mount(underHost(<FlareView testID="box" style={c.style} />));

  expect(viewsOf(r, 'box')).toEqual({
    outer: c.row ? { ...c.style, flexDirection: 'row' } : c.style,
    root: c.row ? ROW_ROOT : GROWING_ROOT,
    element: FILLS,
  });
});

test('under a host the flexDirection of an element laid out through two rows stays its own', () => {
  const style = { width: '50%', flexDirection: 'column-reverse' } as const;
  const r = mount(underHost(<FlareView testID="box" style={style} />));

  expect(viewsOf(r, 'box')).toEqual({
    outer: { width: '50%', flexDirection: 'row' },
    root: ROW_ROOT,
    element: { flexDirection: 'column-reverse', ...FILLS },
  });
});

// An element that grows is placed, whatever else its style has: it is laid out as in #949.
test.each<{ name: string; style: ViewStyle }>([
  { name: 'flex: 1 and flexShrink: 1', style: { flex: 1, flexShrink: 1 } },
  { name: 'flexGrow: 1 and flexShrink: 1', style: { flexGrow: 1, flexShrink: 1, height: 40 } },
  { name: "flex: 1 and alignSelf: 'center'", style: { flex: 1, alignSelf: 'center' } },
  { name: "flex: 1 and marginLeft: 'auto'", style: { flex: 1, marginLeft: 'auto' } },
  {
    name: "position: 'absolute' and flexShrink: 1",
    style: { position: 'absolute', flexShrink: 1, width: 80, height: 40 },
  },
])('under a host an element with $name is placed, and the root and the element grow', (c) => {
  const r = mount(
    underHost(
      <View style={ROW_CENTRED}>
        <FlareView testID="box" style={[{ backgroundColor: 'red' }, c.style]} />
      </View>,
    ),
  );

  expect(viewsOf(r, 'box')).toEqual({
    outer: c.style,
    root: GROWING_ROOT,
    element: { backgroundColor: 'red', ...FILLS },
  });
});

// Each key the outer view of an element that is not placed takes.
const EVERY_WIDTH_AND_PLACE_KEY: ViewStyle = {
  alignSelf: 'flex-start',
  flexShrink: 2,
  flexBasis: 10,
  width: 80,
  minWidth: 6,
  maxWidth: 90,
  margin: 24,
  marginTop: 25,
  marginRight: 26,
  marginBottom: 27,
  marginLeft: 28,
  marginStart: 29,
  marginEnd: 30,
  marginHorizontal: 31,
  marginVertical: 32,
  marginBlock: 33,
  marginBlockStart: 34,
  marginBlockEnd: 35,
  marginInline: 36,
  marginInlineStart: 37,
  marginInlineEnd: 38,
  position: 'relative',
  top: 5,
  right: 6,
  bottom: 7,
  left: 8,
  start: 9,
  end: 10,
  inset: 11,
  insetBlock: 12,
  insetBlockStart: 13,
  insetBlockEnd: 14,
  insetInline: 15,
  insetInlineStart: 16,
  insetInlineEnd: 17,
  zIndex: 3,
  display: 'flex',
};

const EVERY_KEPT_KIND: ViewStyle = {
  flex: 0,
  flexGrow: 0,
  height: 40,
  minHeight: 5,
  maxHeight: 70,
  aspectRatio: 2,
  overflow: 'hidden',
};

test('under a host an element that is not placed keeps its height and whatever sets no width or place', () => {
  const r = mount(
    underHost(<FlareView testID="box" style={[EVERY_WIDTH_AND_PLACE_KEY, EVERY_KEPT_KIND]} />),
  );

  expect(viewsOf(r, 'box')).toEqual({
    outer: EVERY_WIDTH_AND_PLACE_KEY,
    root: SHRINKING_ROOT,
    element: { ...EVERY_KEPT_KIND, ...SHRINKS },
  });
});

test.each(Object.entries(EVERY_WIDTH_AND_PLACE_KEY))(
  'under a host %s alone takes an element that is not placed through the outer view',
  (key, value) => {
    const r = mount(underHost(<FlareView testID="box" style={{ height: 40, [key]: value }} />));

    expect(viewsOf(r, 'box')).toEqual({
      outer: { [key]: value },
      root: SHRINKING_ROOT,
      element: { height: 40, ...SHRINKS },
    });
  },
);

test.each<{ name: string; style: ViewStyle }>([
  { name: 'marginHorizontal', style: { marginHorizontal: 'auto' } },
  { name: 'marginInlineStart', style: { marginInlineStart: 'auto' } },
  { name: 'margin', style: { margin: 'auto' } },
])("under a host a $name of 'auto' goes to the outer view", ({ style }) => {
  const r = mount(underHost(<FlareView testID="box" style={style} />));

  expect(viewsOf(r, 'box')).toEqual({ outer: style, root: SHRINKING_ROOT, element: SHRINKS });
});

test('a part of the style that sets no width reaches an element that shrinks as it was given', () => {
  const look = { backgroundColor: 'red', height: 40 };
  const r = mount(underHost(<FlareView testID="box" style={[look, { flexShrink: 1 }]} />));

  expect(partsOf(rn.props(find(r, 'box')).style)[0]).toBe(look);
});

const EVERY_MOVED_KIND: ViewStyle = {
  flex: 1,
  flexShrink: 0,
  flexBasis: 10,
  alignSelf: 'flex-end',
  start: 1,
  end: 2,
  inset: 3,
  insetInline: 4,
  insetBlockStart: 5,
  minWidth: 6,
  maxHeight: 7,
  margin: 8,
  marginTop: 9,
  marginHorizontal: 10,
  marginInlineEnd: 11,
  aspectRatio: 2,
  zIndex: 3,
};

test.each<{ name: string; style: StyleProp<ViewStyle>; moved: ViewStyle; kept: ViewStyle }>([
  {
    name: 'flex: 1 in a nested style',
    style: [{ width: 80, opacity: 0.5 }, [{ flex: 1 }]],
    moved: { width: 80, flex: 1 },
    kept: { opacity: 0.5 },
  },
  {
    name: "width: '50%'",
    style: { width: '50%', height: 40, borderWidth: 1 },
    moved: { width: '50%', height: 40 },
    kept: { borderWidth: 1 },
  },
  {
    name: 'every kind of key that places a view',
    style: [EVERY_MOVED_KIND, { flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }],
    moved: EVERY_MOVED_KIND,
    kept: { flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  },
])('under a host an element with $name gives the outer view what places it', (c) => {
  const r = mount(underHost(<FlareView testID="box" style={c.style} />));

  expect(viewsOf(r, 'box')).toEqual({
    outer: c.moved,
    root: GROWING_ROOT,
    element: { ...c.kept, ...FILLS },
  });
});

// Each key the outer view of a placed element takes, one by one.
const EVERY_PLACING_KEY: ViewStyle = {
  flex: 1,
  flexGrow: 2,
  flexShrink: 3,
  flexBasis: 4,
  alignSelf: 'flex-end',
  position: 'relative',
  top: 5,
  right: 6,
  bottom: 7,
  left: 8,
  start: 9,
  end: 10,
  inset: 11,
  insetBlock: 12,
  insetBlockStart: 13,
  insetBlockEnd: 14,
  insetInline: 15,
  insetInlineStart: 16,
  insetInlineEnd: 17,
  width: 18,
  height: 19,
  minWidth: 20,
  minHeight: 21,
  maxWidth: 22,
  maxHeight: 23,
  margin: 24,
  marginTop: 25,
  marginRight: 26,
  marginBottom: 27,
  marginLeft: 28,
  marginStart: 29,
  marginEnd: 30,
  marginHorizontal: 31,
  marginVertical: 32,
  marginBlock: 33,
  marginBlockStart: 34,
  marginBlockEnd: 35,
  marginInline: 36,
  marginInlineStart: 37,
  marginInlineEnd: 38,
  aspectRatio: 2,
  zIndex: 3,
  display: 'flex',
};

test('under a host every placing key of a placed element is on the outer view, and none on the element', () => {
  const look = { backgroundColor: 'red', overflow: 'hidden' } as const;
  const r = mount(underHost(<FlareView testID="box" style={[look, EVERY_PLACING_KEY]} />));
  const views = viewsOf(r, 'box');

  expect(views.outer).toEqual(EVERY_PLACING_KEY);
  expect(views.root).toEqual(GROWING_ROOT);
  // `flexGrow` and `flexShrink` here are the element's fill of the root, not the caller's 2 and 3.
  expect(views.element).toEqual({ ...look, ...FILLS });
});

test('the three views follow an element that starts and stops being placed', () => {
  const fixed = { height: 50, backgroundColor: 'red' };
  const flexing = { flex: 1, backgroundColor: 'red' };
  const r = mount(underHost(<FlareView testID="box" style={fixed} />));
  const element = find(r, 'box');
  const unplaced = { outer: {}, root: PLAIN_ROOT, element: fixed };
  expect(viewsOf(r, 'box')).toEqual(unplaced);

  r.rerender(underHost(<FlareView testID="box" style={flexing} />));
  expect(viewsOf(r, 'box')).toEqual({
    outer: { flex: 1 },
    root: GROWING_ROOT,
    element: { backgroundColor: 'red', ...FILLS },
  });
  // The same views: nothing was mounted anew.
  expectSameNode(find(r, 'box'), element);

  r.rerender(underHost(<FlareView testID="box" style={fixed} />));
  expect(viewsOf(r, 'box')).toEqual(unplaced);
  expectSameNode(find(r, 'box'), element);
});

test('the three views follow an element through each of the layouts', () => {
  const look = { backgroundColor: 'red' };
  const layouts = [
    { style: { height: 50 }, outer: {}, root: PLAIN_ROOT, element: { height: 50 } },
    {
      style: { height: 50, flexShrink: 1 },
      outer: { flexShrink: 1 },
      root: SHRINKING_ROOT,
      element: { height: 50, ...SHRINKS },
    },
    {
      style: { width: '50%' },
      outer: { width: '50%', flexDirection: 'row' },
      root: ROW_ROOT,
      element: FILLS,
    },
    { style: { flex: 1 }, outer: { flex: 1 }, root: GROWING_ROOT, element: FILLS },
    { style: { height: 50 }, outer: {}, root: PLAIN_ROOT, element: { height: 50 } },
  ] as const;
  const r = mount(underHost(<FlareView testID="box" style={look} />));
  const element = find(r, 'box');

  for (const layout of layouts) {
    r.rerender(underHost(<FlareView testID="box" style={[look, layout.style]} />));
    expect(viewsOf(r, 'box')).toEqual({
      outer: layout.outer,
      root: layout.root,
      element: { ...look, ...layout.element },
    });
    // The same views: nothing was mounted anew.
    expectSameNode(find(r, 'box'), element);
  }
});

test('the animated style comes last on a placed element, and the hide last on the outer view', () => {
  const r = mount(underHost(<FlareView testID="box" style={{ flex: 1, opacity: 0.5 }} />));
  const element = find(r, 'box');
  const outer = element?.parentElement?.parentElement ?? null;

  const own = partsOf(rn.props(element).style);
  expect(own.map(reanimated.isAnimatedStyle)).toEqual([false, false, true]);
  const around = partsOf(rn.props(outer).style);
  expect(around.map(reanimated.isAnimatedStyle)).toEqual([false, true]);
  expect(reanimated.styleOf(rn.props(outer).style)).toEqual({ opacity: 1 });
});

test('a part of the style that places nothing reaches a placed element as it was given', () => {
  const look = { backgroundColor: 'red' };
  const r = mount(underHost(<FlareView testID="box" style={[look, { flex: 1 }]} />));

  expect(partsOf(rn.props(find(r, 'box')).style)[0]).toBe(look);
});

test('without a host nothing is moved off an element that its parent places', () => {
  const style = { flex: 1, backgroundColor: 'red' };
  const r = mount(underProvider(<FlareView testID="box" style={style} />));

  expectSameNode(find(r, 'box')?.parentElement, r.container);
  expect(partsOf(rn.props(find(r, 'box')).style)[0]).toBe(style);
  expect(plainOf(rn.props(find(r, 'box')).style)).toEqual(style);
});

test.each<{ name: string; style: ViewStyle }>([
  { name: 'flexShrink: 1', style: { flexShrink: 1, width: 80, backgroundColor: 'red' } },
  { name: "alignSelf: 'center'", style: { alignSelf: 'center', backgroundColor: 'red' } },
  { name: "marginLeft: 'auto'", style: { marginLeft: 'auto', backgroundColor: 'red' } },
  { name: 'margin: 40', style: { margin: 40, backgroundColor: 'red' } },
  { name: 'relative insets', style: { position: 'relative', top: 4, left: 4 } },
  { name: 'zIndex: 2', style: { zIndex: 2, width: 80 } },
  { name: "width: '50%'", style: { width: '50%', backgroundColor: 'red' } },
])('without a host nothing is moved off an element with $name', ({ style }) => {
  const r = mount(underProvider(<FlareView testID="box" style={style} />));

  expectSameNode(find(r, 'box')?.parentElement, r.container);
  expect(partsOf(rn.props(find(r, 'box')).style)[0]).toBe(style);
  expect(plainOf(rn.props(find(r, 'box')).style)).toEqual({ ...style });
});

test('the style function of a pressable is read as it is when not pressed', () => {
  const states: unknown[] = [];
  const flexing = (state: { pressed: boolean }) => {
    states.push(state);
    return { flex: state.pressed ? 0 : 1 };
  };
  const fixed = ({ pressed }: { pressed: boolean }) => ({ flexGrow: pressed ? 1 : 0 });
  const r = mount(
    underHost(
      <>
        <FlarePressable testID="flexing" style={flexing} />
        <FlarePressable testID="fixed" style={fixed} />
      </>,
    ),
  );

  expect(viewsOf(r, 'flexing')).toEqual({ outer: { flex: 1 }, root: GROWING_ROOT, element: FILLS });
  expect(viewsOf(r, 'fixed')).toEqual({ outer: {}, root: PLAIN_ROOT, element: { flexGrow: 0 } });
  expect(states.length).toBeGreaterThan(0);
  for (const state of states) expect(state).toEqual({ pressed: false });
});

test('under a host a snapshot exit is captured once, of the padded view, and plays on the canvas', async () => {
  const onExited = mock((_finished: boolean) => {});
  const image = createMockImage(148, 88);
  skia.nextImage = image;
  const r = mount(list(underHost, true, onExited));
  const row = find(r, 'row');
  const root = row?.parentElement;

  r.rerender(list(underHost, false, onExited));
  await settle();

  // Measured through `measureInWindow`, on the element itself and not on the padded view.
  expectSameNodes(rn.measured, [row!]);
  expectSameNodes(skia.captured, [root]);
  // The layer of a shatter: it mounted, and the live fallback never started.
  expect(skia.vertices.mounts).toBe(1);
  expect(reanimated.timings).toEqual([]);
  expect(find(r, 'row')).not.toBeNull();
  expect(onExited).not.toHaveBeenCalled();

  // The first frame hands the element off: the overlay has replaced it.
  frame(0);
  expectSameNode(find(r, 'row'), null);
  expect(onExited).not.toHaveBeenCalled();

  frame(60);
  expect(onExited.mock.calls).toEqual([[true]]);
  expect(skia.vertices.unmounts).toBe(1);
  expect(skia.captured).toHaveLength(1);
  // The mock has no display-mode module, which warns; nothing warns of a fallback.
  expect(warn.mock.calls.filter(([message]) => String(message).includes('fallback'))).toEqual([]);
});

test('the first frame of the overlay hides the element through its driver', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(
    underHost(
      <FlarePresence>
        <FlareView key="row" testID="row" exit={shatter()} holdSpace />
      </FlarePresence>,
    ),
  );
  r.rerender(underHost(<FlarePresence>{null}</FlarePresence>));
  await settle();
  // Under a host the hide shows on the view around the capture root.
  const around = (): Element | null => find(r, 'row')?.parentElement?.parentElement ?? null;
  const style = (): unknown => reanimated.styleOf(rn.props(around()).style).opacity;
  expect(style()).toBe(1);

  frame(0);
  // `holdSpace` keeps the element mounted, hidden, for as long as the overlay plays.
  expect(style()).toBe(0);
});

test('a held placeholder whose key came back stays inert until it is shown again', async () => {
  skia.nextImage = createMockImage(148, 88);
  const tree = (show: boolean) =>
    underHost(
      <FlarePresence>
        {show ? <FlareView key="row" testID="row" exit={shatter()} holdSpace /> : null}
      </FlarePresence>,
    );
  const r = mount(tree(true));
  const row = () => rn.props(find(r, 'row'));
  const opacity = (): unknown => {
    const around = find(r, 'row')?.parentElement?.parentElement ?? null;
    return reanimated.styleOf(rn.props(around).style).opacity;
  };
  r.rerender(tree(false));
  await settle();
  frame(0);

  r.rerender(tree(true));
  await settle();
  expect(opacity()).toBe(0);
  expect(row().pointerEvents).toBe('none');
  expect(row().accessibilityElementsHidden).toBe(true);

  frame(60);
  await settle();
  expect(opacity()).toBe(1);
  expect(row().pointerEvents).toBeUndefined();
  expect(row().accessibilityElementsHidden).not.toBe(true);
});

test('without a host the same exit plays its live fallback, and nothing is captured', () => {
  const onExited = mock((_finished: boolean) => {});
  skia.nextImage = createMockImage(148, 88);
  const r = mount(list(underProvider, true, onExited));
  expectSameNode(find(r, 'row')?.parentElement, r.container);

  r.rerender(list(underProvider, false, onExited));

  expectSameNodes(skia.captured, []);
  expectSameNodes(rn.measured, []);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);
  expect(find(r, 'row')).not.toBeNull();

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('a capture that cannot be taken falls back to the live preset', async () => {
  const onExited = mock((_finished: boolean) => {});
  // `makeImageFromView` rejects.
  skia.nextImage = null;
  const r = mount(list(underHost, true, onExited));

  r.rerender(list(underHost, false, onExited));
  await settle();
  // The run asks five more times, a frame apart, before it gives up.
  await settleFrames(5);

  expect(skia.captured).toHaveLength(6);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(onExited.mock.calls).toEqual([[true]]);
});

const entering = (onEntered?: () => void): ReactNode =>
  underHost(<FlareView testID="box" enter={shatter()} onEntered={onEntered} />);

/** The opacity the animated style of a host component gives it now. */
const opacityOf = (node: Element | null | undefined): unknown =>
  reanimated.styleOf(rn.props(node ?? null).style).opacity;

test('under a host a pending enter is hidden above the capture root, and nothing in the capture is', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(entering());
  const box = find(r, 'box');
  const root = box?.parentElement;
  const wrapper = root?.parentElement;

  // The enter has started and its capture is not taken yet. Android multiplies the opacity of
  // the captured view, and of every view in it, into the image.
  expect(rn.props(root ?? null).collapsable).toBe(false);
  expect(rn.props(root ?? null).style).not.toHaveProperty('opacity');
  expect(opacityOf(box)).toBe(1);
  expect(root?.querySelectorAll('*')).toHaveLength(1);
  // The element is hidden all the same, by the view around the root.
  expect(opacityOf(wrapper)).toBe(0);
  expect(rn.props(wrapper ?? null).pointerEvents).toBe('box-none');
  expectSameNode(wrapper?.parentElement, r.container);

  await settle();
  expectSameNodes(skia.captured, [root]);
  expect(skia.vertices.mounts).toBe(1);
  expect(opacityOf(box)).toBe(1);
  expect(opacityOf(wrapper)).toBe(0);

  frame(0);
  expect(opacityOf(wrapper)).toBe(0);
  // The overlay's last frame shows the element.
  frame(60);
  expect(opacityOf(wrapper)).toBe(1);
  expect(opacityOf(box)).toBe(1);
});

test('an enter whose first capture fails is captured again a frame later and plays its effect', async () => {
  const onEntered = mock(() => {});
  // `makeImageFromView` rejects, as it does on a view that has no size yet.
  skia.nextImage = null;
  mount(entering(onEntered));
  await settle();

  expect(skia.captured).toHaveLength(1);

  skia.nextImage = createMockImage(148, 88);
  await settleFrames(1);

  expect(skia.captured).toHaveLength(2);
  expect(skia.vertices.mounts).toBe(1);
  // The live fallback never started.
  expect(reanimated.timings).toEqual([]);

  frame(0);
  frame(60);
  expect(onEntered).toHaveBeenCalledTimes(1);
  expect(reanimated.timings).toEqual([]);
});

test('an enter whose every capture fails plays its live fallback once', async () => {
  const onEntered = mock(() => {});
  skia.nextImage = null;
  const r = mount(entering(onEntered));
  const around = find(r, 'box')?.parentElement?.parentElement;
  await settle();
  await settleFrames(4);
  // Still waiting: nothing has played, and the element is hidden.
  expect(reanimated.timings).toEqual([]);
  expect(opacityOf(around)).toBe(0);

  await settleFrames(1);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);
  // The fallback's play clears the hide, and its pose shows the element from there.
  expect(opacityOf(around)).toBe(1);

  await settleFrames(2);
  expect(skia.captured).toHaveLength(6);
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(onEntered).toHaveBeenCalledTimes(1);
});

test('under a host useFlareFx().swap with a snapshot preset draws the old content before the update', async () => {
  skia.nextImage = createMockImage(148, 88);
  let fx: ReturnType<typeof useFlareFx> | null = null;
  function Card(): ReactNode {
    fx = useFlareFx();
    return <FlareView ref={fx.ref} testID="card" />;
  }
  mount(underHost(<Card />));
  const update = mock(() => {});

  let swapped: Promise<boolean> | null = null;
  act(() => {
    swapped = fx!.swap(update, shatter());
  });
  await settle();

  expect(skia.captured).toHaveLength(1);
  expect(skia.vertices.mounts).toBe(1);
  expect(update).not.toHaveBeenCalled();

  frame(0);
  await settle();
  expect(update).toHaveBeenCalledTimes(1);

  frame(60);
  frame(120);
  await settle();
  expect(await swapped!).toBe(true);
});

const pressInOn = (r: Rendered, testID: string): void => {
  const pressIn = rn.props(find(r, testID)).onPressIn as (event: unknown) => void;
  act(() => {
    pressIn({ nativeEvent: { locationX: 1, locationY: 1 } });
  });
};

test('a press changes the style of a pressable under a host, and not whether it is placed', () => {
  const style = ({ pressed }: { pressed: boolean }) => ({
    flex: pressed ? 0 : 1,
    backgroundColor: pressed ? 'blue' : 'red',
  });
  const r = mount(underHost(<FlarePressable testID="pressable" style={style} />));
  expect(viewsOf(r, 'pressable')).toEqual({
    outer: { flex: 1 },
    root: GROWING_ROOT,
    element: { backgroundColor: 'red', ...FILLS },
  });

  pressInOn(r, 'pressable');
  // Placed still, as it is when not pressed, with what the pressed style gives.
  expect(viewsOf(r, 'pressable')).toEqual({
    outer: { flex: 0 },
    root: GROWING_ROOT,
    element: { backgroundColor: 'blue', ...FILLS },
  });
});

test('a press does not change whether the outer view takes the width of a pressable', () => {
  const shrinking = ({ pressed }: { pressed: boolean }) => ({
    width: 80,
    height: 40,
    flexShrink: pressed ? 0 : 1,
  });
  // Only the pressed style has a key that sets a width or a place.
  const fixed = ({ pressed }: { pressed: boolean }) =>
    pressed ? { height: 40, width: 80, margin: 8 } : { height: 40 };
  // Only the style that is not pressed has one.
  const moved = ({ pressed }: { pressed: boolean }) =>
    pressed ? { height: 40 } : { height: 40, margin: 8 };
  const r = mount(
    underHost(
      <>
        <FlarePressable testID="shrinking" style={shrinking} />
        <FlarePressable testID="fixed" style={fixed} />
        <FlarePressable testID="moved" style={moved} />
      </>,
    ),
  );
  expect(viewsOf(r, 'shrinking')).toEqual({
    outer: { width: 80, flexShrink: 1 },
    root: SHRINKING_ROOT,
    element: { height: 40, ...SHRINKS },
  });
  expect(viewsOf(r, 'fixed')).toEqual({ outer: {}, root: PLAIN_ROOT, element: { height: 40 } });
  expect(viewsOf(r, 'moved')).toEqual({
    outer: { margin: 8 },
    root: SHRINKING_ROOT,
    element: { height: 40, ...SHRINKS },
  });

  pressInOn(r, 'shrinking');
  pressInOn(r, 'fixed');
  pressInOn(r, 'moved');
  expect(viewsOf(r, 'shrinking')).toEqual({
    outer: { width: 80, flexShrink: 0 },
    root: SHRINKING_ROOT,
    element: { height: 40, ...SHRINKS },
  });
  // The element holds the keys still, those of the pressed style among them.
  expect(viewsOf(r, 'fixed')).toEqual({
    outer: {},
    root: PLAIN_ROOT,
    element: { height: 40, width: 80, margin: 8 },
  });
  // The outer view holds the keys still, and the pressed style has none.
  expect(viewsOf(r, 'moved')).toEqual({
    outer: {},
    root: SHRINKING_ROOT,
    element: { height: 40, ...SHRINKS },
  });
});

test('a press on a pressable that only the pressed style places moves nothing', () => {
  const style = ({ pressed }: { pressed: boolean }) => ({ flexGrow: pressed ? 1 : 0 });
  const r = mount(underHost(<FlarePressable testID="pressable" style={style} />));

  pressInOn(r, 'pressable');
  expect(viewsOf(r, 'pressable')).toEqual({
    outer: {},
    root: PLAIN_ROOT,
    element: { flexGrow: 1 },
  });
});

// A list's cell sets the size of its row, so nothing is moved off the row: the outer view and the
// root fill the view the cell hides the row with, whatever the row's own style is.
test.each<{ name: string; style: ViewStyle }>([
  { name: 'a fixed height', style: { height: 50, backgroundColor: 'red' } },
  { name: 'flex: 1', style: { flex: 1, backgroundColor: 'red' } },
  { name: 'flexShrink: 1', style: { flexShrink: 1, width: 80 } },
  { name: "alignSelf: 'center'", style: { alignSelf: 'center', width: 80 } },
  { name: "marginLeft: 'auto'", style: { marginLeft: 'auto', width: 80 } },
  { name: 'margin: 40', style: { margin: 40, height: 50 } },
  { name: 'relative insets', style: { position: 'relative', top: 4, left: 4 } },
  { name: 'zIndex: 2', style: { zIndex: 2, width: 80 } },
  { name: "width: '50%' and no height", style: { width: '50%' } },
])('under a host the row of a recycling list with $name keeps its style', ({ style }) => {
  const r = mount(
    underHost(
      <RecycleKeyContext.Provider value="a">
        <FlareView testID="row" style={style} />
      </RecycleKeyContext.Provider>,
    ),
  );

  expect(viewsOf(r, 'row')).toEqual({ outer: FILLS, root: GROWING_ROOT, element: style });
  const hiding = find(r, 'row')?.parentElement?.parentElement?.parentElement ?? null;
  expect(rn.props(hiding).style).toBeUndefined();
  expect(rn.props(hiding).collapsable).toBe(false);
});
