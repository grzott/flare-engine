import { describe, expect, test } from 'bun:test';
import { h, render, renderRoot, styleOf } from './support/element-tree.js';

const { darkTheme, lightTheme, ThemeProvider, useTheme } = await import('../src/theme.js');
const { Label } = await import('../src/label.js');

/** Renders as the name and accent colour of whatever theme useTheme() returns. */
function ThemeProbe(): string {
  const theme = useTheme();
  return `${theme.name} ${theme.colors.accent}`;
}

describe('theme tokens', () => {
  test('darkTheme and lightTheme share the same token shape', () => {
    expect(Object.keys(darkTheme.colors).sort()).toEqual(Object.keys(lightTheme.colors).sort());
    expect(Object.keys(darkTheme.spacing).sort()).toEqual(Object.keys(lightTheme.spacing).sort());
    expect(Object.keys(darkTheme.radii).sort()).toEqual(Object.keys(lightTheme.radii).sort());
    expect(Object.keys(darkTheme.typography).sort()).toEqual(
      Object.keys(lightTheme.typography).sort(),
    );
  });

  test('spacing scale is monotonically increasing in both themes', () => {
    for (const theme of [darkTheme, lightTheme]) {
      const { xs, sm, md, lg, xl } = theme.spacing;
      expect(xs).toBeLessThan(sm);
      expect(sm).toBeLessThan(md);
      expect(md).toBeLessThan(lg);
      expect(lg).toBeLessThan(xl);
    }
  });

  test('pill radius is large enough to fully round typical controls', () => {
    expect(darkTheme.radii.pill).toBeGreaterThanOrEqual(999);
    expect(lightTheme.radii.pill).toBeGreaterThanOrEqual(999);
  });
});

describe('ThemeProvider / useTheme', () => {
  test('useTheme with no provider returns the dark theme', () => {
    expect(render(h(ThemeProbe, {}))).toEqual(['dark #4aa3ff']);
  });

  test('ThemeProvider with no theme prop publishes the dark theme', () => {
    expect(render(h(ThemeProvider, { children: h(ThemeProbe, {}) }))).toEqual(['dark #4aa3ff']);
  });

  test('ThemeProvider publishes the theme it is given', () => {
    expect(render(h(ThemeProvider, { theme: lightTheme, children: h(ThemeProbe, {}) }))).toEqual([
      'light #0a66d0',
    ]);
  });

  test('a component with no provider renders in dark theme colours', () => {
    const label = renderRoot(h(Label, { children: 'hi' }));

    expect(styleOf(label).color).toBe('#e7ecf1');
  });

  test('a component under a light ThemeProvider renders in light theme colours', () => {
    const label = renderRoot(
      h(ThemeProvider, { theme: lightTheme, children: h(Label, { children: 'hi' }) }),
    );

    expect(styleOf(label).color).toBe('#13181d');
  });
});
