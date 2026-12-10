import { describe, expect, test } from 'bun:test';
import type { ButtonProps, ButtonVariant } from '../src/button.js';
import type { LabelProps, LabelTone, LabelVariant } from '../src/label.js';
import type { ListProps } from '../src/list.js';
import type { PanelProps } from '../src/panel.js';
import type { Theme } from '../src/theme.js';
import { childAt, type HostNode, h, renderRoot, styleOf } from './support/element-tree.js';

const { ThemeProvider } = await import('../src/theme.js');
const { Button } = await import('../src/button.js');
const { Label } = await import('../src/label.js');
const { List } = await import('../src/list.js');
const { Panel } = await import('../src/panel.js');

// Every token has a value no other token shares, and colours are named after
// their token, so a style that reads the wrong token cannot match by accident.
const PROBE: Theme = {
  name: 'probe',
  colors: {
    bg: 'colors.bg',
    surface: 'colors.surface',
    surfaceAlt: 'colors.surfaceAlt',
    border: 'colors.border',
    text: 'colors.text',
    textMuted: 'colors.textMuted',
    accent: 'colors.accent',
    accentText: 'colors.accentText',
    danger: 'colors.danger',
    success: 'colors.success',
    warning: 'colors.warning',
    focus: 'colors.focus',
  },
  spacing: { xs: 1, sm: 2, md: 3, lg: 5, xl: 7 },
  typography: {
    sizeXs: 11,
    sizeSm: 13,
    sizeMd: 17,
    sizeLg: 19,
    sizeXl: 23,
    fontFamily: 'font.body',
    fontFamilyMono: 'font.mono',
  },
  radii: { none: 29, sm: 31, md: 37, lg: 41, pill: 43 },
};

function labelStyle(props: LabelProps): Record<string, unknown> {
  return styleOf(renderRoot(h(ThemeProvider, { theme: PROBE, children: h(Label, props) })));
}

function panelStyle(props: PanelProps): Record<string, unknown> {
  return styleOf(renderRoot(h(ThemeProvider, { theme: PROBE, children: h(Panel, props) })));
}

function renderButton(props: ButtonProps): HostNode {
  return renderRoot(h(ThemeProvider, { theme: PROBE, children: h(Button, props) }));
}

/** Button renders Pressable > View > Text. */
function buttonTextStyle(button: HostNode): Record<string, unknown> {
  return styleOf(childAt(childAt(button, 0), 0));
}

function listSpacerStyles(props: ListProps): Record<string, unknown>[] {
  const root = renderRoot(h(ThemeProvider, { theme: PROBE, children: h(List, props) }));
  return root.children.filter((child) => typeof child === 'object').map(styleOf);
}

describe('Label styling follows the theme', () => {
  test('defaults to variant md, tone default, the body font', () => {
    expect(labelStyle({ children: 'hi' })).toEqual({
      color: 'colors.text',
      fontSize: 17,
      fontFamily: 'font.body',
    });
  });

  const sizes: [LabelVariant, number][] = [
    ['xs', 11],
    ['sm', 13],
    ['md', 17],
    ['lg', 19],
    ['xl', 23],
  ];
  test.each(sizes)('variant %s uses its typography size (%d)', (variant, fontSize) => {
    expect(labelStyle({ children: 'hi', variant }).fontSize).toBe(fontSize);
  });

  const tones: [LabelTone, string][] = [
    ['default', 'colors.text'],
    ['muted', 'colors.textMuted'],
    ['accent', 'colors.accent'],
    ['danger', 'colors.danger'],
    ['success', 'colors.success'],
    ['warning', 'colors.warning'],
  ];
  test.each(tones)('tone %s uses %s', (tone, color) => {
    expect(labelStyle({ children: 'hi', tone }).color).toBe(color);
  });

  test('mono switches to the mono font family', () => {
    expect(labelStyle({ children: 'hi', mono: true }).fontFamily).toBe('font.mono');
    expect(labelStyle({ children: 'hi', mono: false }).fontFamily).toBe('font.body');
  });
});

describe('Button styling follows the theme', () => {
  const variants: [ButtonVariant, string, string, string][] = [
    ['primary', 'colors.accent', 'colors.accentText', 'colors.accent'],
    ['secondary', 'colors.surfaceAlt', 'colors.text', 'colors.border'],
    ['ghost', 'transparent', 'colors.text', 'transparent'],
    ['danger', 'colors.danger', 'colors.accentText', 'colors.danger'],
  ];
  test.each(variants)(
    'variant %s: background %s, text %s, border %s',
    (variant, bg, fg, border) => {
      const button = renderButton({ label: 'Go', variant });

      expect(styleOf(button)).toMatchObject({ backgroundColor: bg, borderColor: border });
      expect(buttonTextStyle(button).color).toBe(fg);
    },
  );

  test('defaults to the primary variant, with md radius, md / sm padding and md text', () => {
    const button = renderButton({ label: 'Go' });

    expect(styleOf(button)).toMatchObject({
      backgroundColor: 'colors.accent',
      borderColor: 'colors.accent',
      borderWidth: 1,
      borderRadius: 37,
      paddingHorizontal: 3,
      paddingVertical: 2,
      opacity: 1,
    });
    expect(buttonTextStyle(button)).toEqual({
      color: 'colors.accentText',
      fontSize: 17,
      textAlign: 'center',
    });
  });
});

describe('Panel styling follows the theme', () => {
  test('defaults to the surface variant with md padding and md radius', () => {
    expect(panelStyle({})).toEqual({
      backgroundColor: 'colors.surface',
      padding: 3,
      borderRadius: 37,
      borderWidth: 0,
      borderColor: 'colors.border',
    });
  });

  test('the elevated variant uses surfaceAlt and draws a 1px border', () => {
    expect(panelStyle({ variant: 'elevated' })).toEqual({
      backgroundColor: 'colors.surfaceAlt',
      padding: 3,
      borderRadius: 37,
      borderWidth: 1,
      borderColor: 'colors.border',
    });
  });

  const paddings: [NonNullable<PanelProps['padding']>, number][] = [
    ['none', 0],
    ['xs', 1],
    ['sm', 2],
    ['md', 3],
    ['lg', 5],
    ['xl', 7],
  ];
  test.each(paddings)('padding %s is %d', (padding, expected) => {
    expect(panelStyle({ padding }).padding).toBe(expected);
  });

  const radii: [NonNullable<PanelProps['radius']>, number][] = [
    ['none', 29],
    ['sm', 31],
    ['md', 37],
    ['lg', 41],
    ['pill', 43],
  ];
  test.each(radii)('radius %s is %d', (radius, expected) => {
    expect(panelStyle({ radius }).borderRadius).toBe(expected);
  });
});

describe('List gap follows the theme', () => {
  test('the default gap is the provided theme spacing.sm, not a fixed number', () => {
    expect(listSpacerStyles({ children: ['a', 'b', 'c'] })).toEqual([{ height: 2 }, { height: 2 }]);
    expect(listSpacerStyles({ children: ['a', 'b'], direction: 'row' })).toEqual([{ width: 2 }]);
  });
});
