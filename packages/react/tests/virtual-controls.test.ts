import { describe, expect, it, mock } from 'bun:test';

// Capturing spy for JSX calls. With react-jsx transform, all JSX compiles to
// jsx(type, props) / jsxs(type, props) from react/jsx-runtime — not to
// React.createElement. We capture both so render output is inspectable.
type JsxCall = { type: unknown; props: Record<string, unknown> };
const jsxCalls: JsxCall[] = [];

function capturingJsx(type: unknown, props: Record<string, unknown> | null): null {
  jsxCalls.push({ type, props: props ?? {} });
  return null;
}

mock.module('react/jsx-runtime', () => ({
  jsx: capturingJsx,
  jsxs: capturingJsx,
  jsxDEV: capturingJsx,
  Fragment: null,
}));
mock.module('react/jsx-dev-runtime', () => ({
  jsx: capturingJsx,
  jsxs: capturingJsx,
  jsxDEV: capturingJsx,
  Fragment: null,
}));

mock.module('react', () => ({
  createContext: () => ({ Provider: 'Provider' }),
  useContext: () => null,
  useCallback: (fn: unknown) => fn,
  useRef: (init: unknown) => ({ current: init }),
  useMemo: (fn: () => unknown) => fn(),
  useEffect: () => {},
  useState: (init: unknown) => [
    typeof init === 'function' ? (init as () => unknown)() : init,
    () => {},
  ],
}));

mock.module('react-native', () => ({
  View: 'View',
  StyleSheet: {
    create: (s: unknown) => s,
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  },
}));

// This file runs in its own process (scripts/test-isolated.mjs), so these mocks reach no other file.
const { VirtualJoystick } = await import('../src/virtual-joystick.js');
const { VirtualButton } = await import('../src/virtual-button.js');

// Helper — reset spy state and invoke the component function.
function render(props: Parameters<typeof VirtualJoystick>[0]): void {
  jsxCalls.length = 0;
  VirtualJoystick(props);
}

// Returns jsx calls whose `children` prop contains `node`.
function callsContainingChild(node: unknown): JsxCall[] {
  return jsxCalls.filter((c) => {
    const children = c.props.children;
    if (Array.isArray(children)) return children.includes(node);
    return children === node;
  });
}

describe('VirtualJoystick', () => {
  // --- skin slot: base ---

  it('base provided — a jsx call carries that node as a child', () => {
    const customBase = { type: 'Image', props: {}, key: null };
    render({ base: customBase });
    const hits = callsContainingChild(customBase);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('base absent — no jsx call carries a custom element as a child', () => {
    render({});
    // When base is absent, no child should be an element-like object with a
    // `type` field. Style entries are plain objects without `type`.
    const allChildren = jsxCalls.flatMap((c) => {
      const ch = c.props.children;
      return Array.isArray(ch) ? ch : [ch];
    });
    const elementLike = allChildren.filter(
      (ch) => ch !== null && typeof ch === 'object' && 'type' in (ch as Record<string, unknown>),
    );
    expect(elementLike.length).toBe(0);
  });

  // --- skin slot: thumb ---

  it('thumb provided — a jsx call carries that node as a child', () => {
    const customThumb = { type: 'Knob', props: {}, key: null };
    render({ thumb: customThumb });
    const hits = callsContainingChild(customThumb);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('thumb absent — the default knob View renders with styles.knob (width:40)', () => {
    render({});
    // Default knob: a View whose style array contains an object with width:40.
    const knobCalls = jsxCalls.filter((c) => {
      const style = c.props.style;
      if (!Array.isArray(style)) return false;
      return style.some(
        (s: unknown) =>
          s !== null && typeof s === 'object' && (s as Record<string, unknown>).width === 40,
      );
    });
    expect(knobCalls.length).toBeGreaterThan(0);
  });

  it('thumb absent — the default knob is not a touch target', () => {
    // A hittable knob becomes the view Android measures locationX against
    // whenever the finger is over it.
    render({});
    const knobStyle = jsxCalls
      .flatMap((c) => (Array.isArray(c.props.style) ? c.props.style : []))
      .find(
        (s: unknown): s is Record<string, unknown> =>
          s !== null && typeof s === 'object' && (s as Record<string, unknown>).width === 40,
      );
    expect(knobStyle?.pointerEvents).toBe('none');
  });

  // --- skin wrappers are not touch targets ---

  // The grant handler reads locationX against the stick, which holds only while
  // no child of the stick can be hit — including the wrappers around a skin.
  it('custom thumb — its wrapper is not a touch target', () => {
    const customThumb = { type: 'Knob', props: {}, key: null };
    render({ thumb: customThumb });
    const wrappers = callsContainingChild(customThumb);
    expect(wrappers).toHaveLength(1);
    expect(wrappers[0]?.props.pointerEvents).toBe('none');
  });

  it('custom base — its wrapper is not a touch target', () => {
    const customBase = { type: 'Image', props: {}, key: null };
    render({ base: customBase });
    const wrappers = callsContainingChild(customBase);
    expect(wrappers).toHaveLength(1);
    expect(wrappers[0]?.props.pointerEvents).toBe('none');
  });

  // --- maxRadius flows into sizing ---

  it('maxRadius from config flows into outer View width and height', () => {
    render({ config: { maxRadius: 80 } });
    const sizedCalls = jsxCalls.filter((c) => {
      const style = c.props.style;
      if (!Array.isArray(style)) return false;
      return style.some(
        (s: unknown) =>
          s !== null &&
          typeof s === 'object' &&
          (s as Record<string, unknown>).width === 160 &&
          (s as Record<string, unknown>).height === 160,
      );
    });
    expect(sizedCalls.length).toBeGreaterThan(0);
  });

  // --- centering always applied regardless of base skin ---

  function flattenStyle(style: unknown): Record<string, unknown>[] {
    if (style === null || style === undefined) return [];
    if (Array.isArray(style)) return style.flatMap(flattenStyle);
    if (typeof style === 'object') return [style as Record<string, unknown>];
    return [];
  }

  function findOuterContainer(maxRadius = 50): JsxCall | undefined {
    return jsxCalls.find((c) => {
      const flat = flattenStyle(c.props.style);
      return flat.some(
        (s) =>
          s.width === maxRadius * 2 && s.height === maxRadius * 2 && s.borderRadius === maxRadius,
      );
    });
  }

  it('with base skin — outer container keeps alignItems:center and justifyContent:center, and drops the default background', () => {
    const customBase = { type: 'Image', props: {}, key: null };
    render({ base: customBase });
    const container = findOuterContainer();
    expect(container).toBeDefined();
    const flat = flattenStyle(container!.props.style);
    expect(flat.some((s) => s.alignItems === 'center')).toBe(true);
    expect(flat.some((s) => s.justifyContent === 'center')).toBe(true);
    expect(flat.some((s) => 'backgroundColor' in s)).toBe(false);
  });

  it('without base skin — outer container has alignItems:center, justifyContent:center, and default background', () => {
    render({});
    const container = findOuterContainer();
    expect(container).toBeDefined();
    const flat = flattenStyle(container!.props.style);
    expect(flat.some((s) => s.alignItems === 'center')).toBe(true);
    expect(flat.some((s) => s.justifyContent === 'center')).toBe(true);
    expect(flat.some((s) => s.backgroundColor === 'rgba(255,255,255,0.2)')).toBe(true);
  });

  // --- knob transform at rest ---

  const AT_REST = [{ translateX: 0 }, { translateY: 0 }];

  // Every `transform` among the styles of `calls`.
  function transformsOf(calls: readonly JsxCall[]): unknown[] {
    return calls
      .flatMap((c) => flattenStyle(c.props.style))
      .filter((s) => 'transform' in s)
      .map((s) => s.transform);
  }

  it('default knob — its transform is translateX 0, translateY 0 at rest', () => {
    render({});
    const knobCalls = jsxCalls.filter((c) =>
      flattenStyle(c.props.style).some((s) => s.width === 40),
    );
    expect(knobCalls).toHaveLength(1);
    expect(transformsOf(knobCalls)).toEqual([AT_REST]);
    // The knob is the only view that moves.
    expect(transformsOf(jsxCalls)).toEqual([AT_REST]);
  });

  it('custom thumb — its wrapper transform is translateX 0, translateY 0 at rest', () => {
    const customThumb = { type: 'Knob', props: {}, key: null };
    render({ thumb: customThumb });
    expect(transformsOf(callsContainingChild(customThumb))).toEqual([AT_REST]);
    expect(transformsOf(jsxCalls)).toEqual([AT_REST]);
  });
});

describe('VirtualButton', () => {
  function renderButton(props: Parameters<typeof VirtualButton>[0]): JsxCall {
    jsxCalls.length = 0;
    VirtualButton(props);
    const root = jsxCalls.at(-1);
    if (root === undefined) throw new Error('VirtualButton rendered nothing');
    return root;
  }

  it("the caller's style comes after the built-in button style, so it overrides it", () => {
    const callerStyle = { width: 96, opacity: 0.5 };
    const root = renderButton({ style: callerStyle });
    const style = root.props.style;
    if (!Array.isArray(style)) throw new Error('style is not an array');
    expect(style).toHaveLength(2);
    // The default 60x60 round button.
    expect(style[0]).toMatchObject({ width: 60, height: 60, borderRadius: 30 });
    expect(style[1]).toBe(callerStyle);
  });

  it('renders its children inside the button', () => {
    const label = { type: 'Text', props: { children: 'A' }, key: null };
    const root = renderButton({ children: label });
    expect(root.type).toBe('View');
    expect(root.props.children).toBe(label);
  });
});
