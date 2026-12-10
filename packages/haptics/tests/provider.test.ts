import { describe, expect, test } from 'bun:test';
import {
  createGatedProvider,
  createNoopHapticsProvider,
  type HapticCues,
  type HapticImpactStyle,
  type HapticNotificationType,
  NoopHapticsProvider,
} from '../src/provider.js';

describe('NoopHapticsProvider', () => {
  test('impact resolves without throwing, with or without a style argument', async () => {
    expect(await NoopHapticsProvider.impact()).toBeUndefined();
    expect(await NoopHapticsProvider.impact('heavy')).toBeUndefined();
  });

  test('notification resolves silently', async () => {
    expect(await NoopHapticsProvider.notification('success')).toBeUndefined();
  });

  test('selection resolves silently', async () => {
    expect(await NoopHapticsProvider.selection()).toBeUndefined();
  });

  test('reports disabled with no backend, and setEnabled stays inert', () => {
    expect(NoopHapticsProvider.isEnabled()).toBe(false);
    NoopHapticsProvider.setEnabled(true);
    expect(NoopHapticsProvider.isEnabled()).toBe(false);
  });
});

/** Cues that record every call, arguments included, in call order. */
function recordingCues(): HapticCues & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    async impact(style?: HapticImpactStyle): Promise<void> {
      calls.push(['impact', style]);
    },
    async notification(type?: HapticNotificationType): Promise<void> {
      calls.push(['notification', type]);
    },
    async selection(): Promise<void> {
      calls.push(['selection']);
    },
  };
}

describe('createGatedProvider', () => {
  test('disabled: cues resolve to undefined and the backend is never called', async () => {
    const cues = recordingCues();
    const h = createGatedProvider(cues, false);

    expect(h.isEnabled()).toBe(false);
    expect(await h.impact('heavy')).toBeUndefined();
    expect(await h.notification('error')).toBeUndefined();
    expect(await h.selection()).toBeUndefined();
    expect(cues.calls).toEqual([]);
  });

  test('enabled: each cue reaches the backend once with its argument unchanged', async () => {
    const cues = recordingCues();
    const h = createGatedProvider(cues, true);

    expect(h.isEnabled()).toBe(true);
    await h.impact('rigid');
    await h.impact();
    await h.notification('warning');
    await h.notification();
    await h.selection();

    expect(cues.calls).toEqual([
      ['impact', 'rigid'],
      ['impact', undefined],
      ['notification', 'warning'],
      ['notification', undefined],
      ['selection'],
    ]);
  });

  test('setEnabled opens and closes the gate for later cues', async () => {
    const cues = recordingCues();
    const h = createGatedProvider(cues, false);

    await h.selection();
    h.setEnabled(true);
    await h.impact('light');
    h.setEnabled(false);
    await h.notification('success');

    expect(cues.calls).toEqual([['impact', 'light']]);
  });

  test('a backend rejection rejects the cue', async () => {
    const cues = recordingCues();
    cues.impact = async () => {
      throw new Error('no motor');
    };

    await expect(createGatedProvider(cues, true).impact('heavy')).rejects.toThrow('no motor');
  });
});

describe('createNoopHapticsProvider', () => {
  test('cues resolve without throwing, disabled or enabled', async () => {
    const h = createNoopHapticsProvider();
    expect(await h.impact('heavy')).toBeUndefined();
    expect(await h.notification('error')).toBeUndefined();
    expect(await h.selection()).toBeUndefined();

    h.setEnabled(true);
    expect(await h.impact('heavy')).toBeUndefined();
    expect(await h.notification('error')).toBeUndefined();
    expect(await h.selection()).toBeUndefined();
  });

  test('defaults to disabled (matching the const)', () => {
    expect(createNoopHapticsProvider().isEnabled()).toBe(false);
  });

  test('honours an initial-enabled argument', () => {
    expect(createNoopHapticsProvider(true).isEnabled()).toBe(true);
  });

  test('setEnabled tracks real state, unlike the inert const', () => {
    const h = createNoopHapticsProvider();
    h.setEnabled(true);
    expect(h.isEnabled()).toBe(true);
    h.setEnabled(false);
    expect(h.isEnabled()).toBe(false);
  });

  test('instances are independent — no shared mutable state', () => {
    const a = createNoopHapticsProvider();
    const b = createNoopHapticsProvider();
    a.setEnabled(true);
    expect(a.isEnabled()).toBe(true);
    expect(b.isEnabled()).toBe(false);
  });
});
