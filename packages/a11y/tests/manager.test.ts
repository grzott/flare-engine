import { describe, expect, test } from 'bun:test';
import { A11yManager, type A11ySettings } from '../src/manager.js';

describe('A11yManager', () => {
  test('defaults', () => {
    const m = new A11yManager();
    expect(m.reducedMotion).toBe(false);
    expect(m.contrast).toBe('normal');
    expect(m.uiScale).toBe(1);
  });

  test('accepts initial overrides', () => {
    const m = new A11yManager({ initial: { reducedMotion: true, uiScale: 1.25 } });
    expect(m.reducedMotion).toBe(true);
    expect(m.uiScale).toBe(1.25);
  });

  test('onChange fires only on real diff, with the new snapshot as payload', () => {
    const m = new A11yManager();
    const payloads: A11ySettings[] = [];
    const wasCurrent: boolean[] = [];
    m.onChange.add((settings) => {
      payloads.push(settings);
      wasCurrent.push(settings === m.settings);
    });
    m.setReducedMotion(false);
    m.setReducedMotion(true);
    m.setReducedMotion(true);
    m.setContrast('high');
    m.setUiScale(1.5);
    expect(payloads).toEqual([
      { reducedMotion: true, contrast: 'normal', uiScale: 1 },
      { reducedMotion: true, contrast: 'high', uiScale: 1 },
      { reducedMotion: true, contrast: 'high', uiScale: 1.5 },
    ]);
    expect(wasCurrent).toEqual([true, true, true]);
  });

  test('update with several fields applies them all and emits once', () => {
    const m = new A11yManager();
    const payloads: A11ySettings[] = [];
    m.onChange.add((settings) => {
      payloads.push(settings);
    });
    m.update({ reducedMotion: true, contrast: 'high', uiScale: 2 });
    expect(payloads).toEqual([{ reducedMotion: true, contrast: 'high', uiScale: 2 }]);
    expect(m.settings).toEqual({ reducedMotion: true, contrast: 'high', uiScale: 2 });
  });

  test('update with several fields that all match the current values does not emit', () => {
    const m = new A11yManager({ initial: { reducedMotion: true, contrast: 'high', uiScale: 2 } });
    const before = m.settings;
    const payloads: A11ySettings[] = [];
    m.onChange.add((settings) => {
      payloads.push(settings);
    });
    m.update({ reducedMotion: true, contrast: 'high', uiScale: 2 });
    expect(payloads).toEqual([]);
    expect(m.settings).toBe(before);
  });

  test('update with partial patch merges', () => {
    const m = new A11yManager();
    m.update({ reducedMotion: true });
    expect(m.reducedMotion).toBe(true);
    expect(m.contrast).toBe('normal');
  });

  test('settings snapshot is replaced, not mutated', () => {
    const m = new A11yManager();
    const before = m.settings;
    m.setContrast('high');
    const after = m.settings;
    expect(before).not.toBe(after);
    expect(before.contrast).toBe('normal');
    expect(after.contrast).toBe('high');
  });
});
