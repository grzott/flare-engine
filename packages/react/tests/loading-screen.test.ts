import { describe, expect, it, mock } from 'bun:test';

mock.module('react', () => ({
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
    type,
    props: props ?? {},
    children,
  }),
}));

const jsxMock = {
  jsx: (type: unknown, props: unknown) => ({ type, props: props ?? {} }),
  jsxs: (type: unknown, props: unknown) => ({ type, props: props ?? {} }),
  jsxDEV: (type: unknown, props: unknown) => ({ type, props: props ?? {} }),
  Fragment: Symbol('Fragment'),
};
mock.module('react/jsx-runtime', () => jsxMock);
mock.module('react/jsx-dev-runtime', () => jsxMock);

mock.module('react-native', () => ({
  View: 'View',
  StyleSheet: {
    create: (s: unknown) => s,
    absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  },
}));

const { LoadingScreen } = await import('../src/loading-screen.js');

interface JsxNode {
  type: unknown;
  props: {
    style?: unknown;
    children?: JsxNode | JsxNode[];
  };
}

function firstChild(node: JsxNode): JsxNode {
  const c = node.props.children;
  if (Array.isArray(c)) {
    const first = c[0];
    if (first === undefined) throw new Error('no children');
    return first;
  }
  if (c === undefined) throw new Error('no children');
  return c;
}

function inlineWidth(node: JsxNode): string | number | undefined {
  const style = node.props.style;
  if (!Array.isArray(style)) return undefined;
  for (const s of style) {
    if (s && typeof s === 'object' && !Array.isArray(s) && 'width' in s) {
      const w = (s as { width?: unknown }).width;
      if (typeof w === 'string' || typeof w === 'number') return w;
    }
  }
  return undefined;
}

function readBar(tree: JsxNode): JsxNode {
  return firstChild(firstChild(tree));
}

function readTrack(tree: JsxNode): JsxNode {
  return firstChild(tree);
}

/** The `backgroundColor` of every style entry that sets one, in style-array order. */
function backgroundColors(node: JsxNode): unknown[] {
  const style = node.props.style;
  if (!Array.isArray(style)) return [];
  const found: unknown[] = [];
  for (const s of style) {
    if (s && typeof s === 'object' && !Array.isArray(s) && 'backgroundColor' in s) {
      found.push((s as { backgroundColor?: unknown }).backgroundColor);
    }
  }
  return found;
}

describe('LoadingScreen', () => {
  it('renders bar width at rounded percent', () => {
    const tree = LoadingScreen({ progress: 0.42 }) as unknown as JsxNode;
    expect(inlineWidth(readBar(tree))).toBe('42%');
  });

  it('clamps progress below 0 to 0%', () => {
    const tree = LoadingScreen({ progress: -0.5 }) as unknown as JsxNode;
    expect(inlineWidth(readBar(tree))).toBe('0%');
  });

  it('clamps progress above 1 to 100%', () => {
    const tree = LoadingScreen({ progress: 1.7 }) as unknown as JsxNode;
    expect(inlineWidth(readBar(tree))).toBe('100%');
  });

  it('rounds to nearest percent', () => {
    const tree = LoadingScreen({ progress: 0.005 }) as unknown as JsxNode;
    expect(inlineWidth(readBar(tree))).toBe('1%');
  });

  it('defaults to a black container, a translucent white track and a white bar', () => {
    const tree = LoadingScreen({ progress: 0.5 }) as unknown as JsxNode;
    expect(backgroundColors(tree)).toEqual(['#000000']);
    expect(backgroundColors(readTrack(tree))).toEqual(['rgba(255,255,255,0.2)']);
    expect(backgroundColors(readBar(tree))).toEqual(['#ffffff']);
  });

  it('applies backgroundColor, trackColor and barColor to the container, track and bar', () => {
    const tree = LoadingScreen({
      progress: 0.5,
      backgroundColor: '#112233',
      trackColor: '#445566',
      barColor: '#778899',
    }) as unknown as JsxNode;
    expect(backgroundColors(tree)).toEqual(['#112233']);
    expect(backgroundColors(readTrack(tree))).toEqual(['#445566']);
    expect(backgroundColors(readBar(tree))).toEqual(['#778899']);
  });

  it('passes style through as the last container style, so it overrides the defaults', () => {
    const style = { opacity: 0.5, backgroundColor: '#abcdef' };
    const tree = LoadingScreen({ progress: 0.5, style }) as unknown as JsxNode;
    const containerStyle = tree.props.style as unknown[];
    expect(containerStyle).toHaveLength(3);
    expect(containerStyle[2]).toBe(style);
    // The default background precedes the caller's, which therefore wins.
    expect(backgroundColors(tree)).toEqual(['#000000', '#abcdef']);
    expect(readTrack(tree).props.style).not.toContain(style);
    expect(readBar(tree).props.style).not.toContain(style);
  });
});
