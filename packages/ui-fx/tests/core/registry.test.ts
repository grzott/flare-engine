import { describe, expect, test } from 'bun:test';
import { disintegrate, fade, shatter } from '../../src/core/presets';
import { createPresetRegistry } from '../../src/core/registry';
import { sequence, stagger } from '../../src/core/timeline';
import { rangeErrorMessageOf } from '../support/core-helpers';

describe('createPresetRegistry', () => {
  test('register then resolve by name returns the same object', () => {
    const registry = createPresetRegistry();
    const preset = shatter();
    registry.register('delete', preset);
    expect(registry.resolve('delete')).toBe(preset);
  });

  test('a preset passed directly resolves to itself', () => {
    const registry = createPresetRegistry();
    const preset = fade();
    expect(registry.resolve(preset)).toBe(preset);
  });

  test('an unknown name throws', () => {
    const registry = createPresetRegistry();
    expect(rangeErrorMessageOf(() => registry.resolve('nope'))).toBe(
      'ui-fx: unknown preset "nope"',
    );
  });

  test('a timeline registers and resolves like a preset', () => {
    const registry = createPresetRegistry();
    const named = sequence(fade({ duration: 0.06 }), disintegrate());
    registry.register('delete', named);
    expect(registry.resolve('delete')).toBe(named);
    const direct = stagger(0.04, fade(), fade());
    expect(registry.resolve(direct)).toBe(direct);
  });

  test('two registries are independent', () => {
    const a = createPresetRegistry();
    const b = createPresetRegistry();
    a.register('gone', fade());
    expect(() => b.resolve('gone')).toThrow(RangeError);
  });

  test('registering a name again replaces the preset', () => {
    const registry = createPresetRegistry();
    const second = fade({ opacity: 0.5 });
    registry.register('x', fade());
    registry.register('x', second);
    expect(registry.resolve('x')).toBe(second);
  });

  test('names that shadow Object.prototype members are still unknown', () => {
    expect(() => createPresetRegistry().resolve('toString')).toThrow(RangeError);
  });
});
