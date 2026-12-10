import { beforeEach, expect, test } from 'bun:test';
import { installRnMock } from '../support/mock-rn';

const rn = installRnMock();

// Loaded after the mock, so the module never reaches the real `react-native`.
const { exitA11yProps, moveAccessibilityFocus } = await import('../../src/native/a11y');

beforeEach(() => {
  rn.reset();
});

test('exitA11yProps hides an exiting element from the accessibility tree', () => {
  expect(exitA11yProps(true)).toEqual({
    importantForAccessibility: 'no-hide-descendants',
    accessibilityElementsHidden: true,
  });
  expect(exitA11yProps(false)).toEqual({});
  // Called every render, so it hands back the same objects.
  expect(exitA11yProps(true)).toBe(exitA11yProps(true));
  expect(exitA11yProps(false)).toBe(exitA11yProps(false));
});

test('moveAccessibilityFocus focuses the parent, and does nothing without one', () => {
  moveAccessibilityFocus(null);
  expect(rn.focused).toEqual([]);

  moveAccessibilityFocus(7);
  expect(rn.focused).toEqual([7]);
});
