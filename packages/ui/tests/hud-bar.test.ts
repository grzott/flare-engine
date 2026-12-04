import { describe, expect, test } from 'bun:test';
import type { HUDBarProps } from '../src/hud-bar.js';
import { childAt, findAll, h, renderRoot, styleOf, textOf } from './support/element-tree.js';

const { HUDBar } = await import('../src/hud-bar.js');

interface RenderedBar {
  readonly texts: readonly string[];
  readonly fillWidth: unknown;
  readonly fillColor: unknown;
}

/** HUDBar renders View > [header row View > Text..., ProgressBar track View > fill View]. */
function renderBar(props: HUDBarProps): RenderedBar {
  const root = renderRoot(h(HUDBar, props));
  const fill = childAt(childAt(root, 1), 0);
  return {
    texts: findAll(root, 'Text').map(textOf),
    fillWidth: styleOf(fill).width,
    fillColor: styleOf(fill).backgroundColor,
  };
}

describe('HUDBar', () => {
  test('fills value / max of the bar and shows the label with a numeric readout', () => {
    const bar = renderBar({ label: 'HP', value: 30, max: 60 });

    expect(bar.fillWidth).toBe('50%');
    expect(bar.texts).toEqual(['HP', '30 / 60']);
  });

  test('max 0 renders an empty bar, not a full one', () => {
    const bar = renderBar({ label: 'HP', value: 5, max: 0 });

    expect(bar.fillWidth).toBe('0%');
    expect(bar.texts).toEqual(['HP', '5 / 0']);
  });

  test('a negative max renders an empty bar even when value / max is positive', () => {
    // -5 / -10 = 0.5, which would be a half-full bar without the max <= 0 guard.
    const bar = renderBar({ label: 'HP', value: -5, max: -10 });

    expect(bar.fillWidth).toBe('0%');
    expect(bar.texts).toEqual(['HP', '0 / 0']);
  });

  test('the readout floors fractional value and max; the fill keeps the exact ratio', () => {
    const bar = renderBar({ label: 'MP', value: 2.5, max: 10 });

    expect(bar.fillWidth).toBe('25%');
    expect(bar.texts).toEqual(['MP', '2 / 10']);
    expect(renderBar({ label: 'MP', value: 7.9, max: 10.5 }).texts).toEqual(['MP', '7 / 10']);
  });

  test('a negative value reads 0 and renders an empty bar', () => {
    const bar = renderBar({ label: 'HP', value: -3.2, max: 10 });

    expect(bar.fillWidth).toBe('0%');
    expect(bar.texts).toEqual(['HP', '0 / 10']);
  });

  test('showNumbers: false renders the label only', () => {
    const bar = renderBar({ label: 'XP', value: 30, max: 60, showNumbers: false });

    expect(bar.texts).toEqual(['XP']);
    expect(bar.fillWidth).toBe('50%');
  });

  test('kind picks the fill colour: hp danger, mp accent, xp success, custom accent', () => {
    const base = { label: 'L', value: 1, max: 2 };

    expect(renderBar({ ...base, kind: 'hp' }).fillColor).toBe('#ff5c5c');
    expect(renderBar({ ...base, kind: 'mp' }).fillColor).toBe('#4aa3ff');
    expect(renderBar({ ...base, kind: 'xp' }).fillColor).toBe('#5dd39e');
    expect(renderBar({ ...base, kind: 'custom' }).fillColor).toBe('#4aa3ff');
    expect(renderBar(base).fillColor).toBe('#4aa3ff');
  });

  test('fillColor overrides the colour chosen by kind', () => {
    const bar = renderBar({ label: 'HP', value: 1, max: 2, kind: 'hp', fillColor: '#abcdef' });

    expect(bar.fillColor).toBe('#abcdef');
  });
});
