import { describe, expect, test } from 'bun:test';
import { childAt, h, renderRoot, styleOf } from './support/element-tree.js';

const { ProgressBar } = await import('../src/progress-bar.js');

function fillWidth(value: number): unknown {
  return styleOf(childAt(renderRoot(h(ProgressBar, { value })), 0)).width;
}

describe('ProgressBar', () => {
  test('maps a value inside [0, 1] to a percentage fill width', () => {
    expect(fillWidth(0.5)).toBe('50%');
    expect(fillWidth(0.25)).toBe('25%');
    expect(fillWidth(0)).toBe('0%');
    expect(fillWidth(1)).toBe('100%');
  });

  test('clamps a value below 0 to an empty bar', () => {
    expect(fillWidth(-1)).toBe('0%');
    expect(fillWidth(Number.NEGATIVE_INFINITY)).toBe('0%');
  });

  test('clamps a value above 1 to a full bar', () => {
    expect(fillWidth(2)).toBe('100%');
    expect(fillWidth(Number.POSITIVE_INFINITY)).toBe('100%');
  });

  test('maps NaN to an empty bar', () => {
    expect(fillWidth(Number.NaN)).toBe('0%');
  });

  test('defaults to an 8px track in the dark theme surfaceAlt with an accent fill', () => {
    const track = renderRoot(h(ProgressBar, { value: 0.5 }));

    expect(track.type).toBe('View');
    expect(styleOf(track)).toEqual({
      height: 8,
      borderRadius: 4,
      backgroundColor: '#1d232b',
      overflow: 'hidden',
    });
    expect(track.children.length).toBe(1);
    expect(styleOf(childAt(track, 0))).toEqual({
      width: '50%',
      height: '100%',
      backgroundColor: '#4aa3ff',
    });
  });

  test('height, trackColor and fillColor override the defaults', () => {
    const track = renderRoot(
      h(ProgressBar, { value: 1, height: 20, trackColor: '#111111', fillColor: '#222222' }),
    );

    expect(styleOf(track).height).toBe(20);
    expect(styleOf(track).backgroundColor).toBe('#111111');
    expect(styleOf(childAt(track, 0)).backgroundColor).toBe('#222222');
  });

  test('style is applied to the track after the defaults', () => {
    const track = renderRoot(
      h(ProgressBar, { value: 0.5, style: { borderRadius: 0, marginTop: 6 } }),
    );

    expect(styleOf(track).borderRadius).toBe(0);
    expect(styleOf(track).marginTop).toBe(6);
    expect(styleOf(track).height).toBe(8);
  });
});
