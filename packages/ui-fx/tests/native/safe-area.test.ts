import { expect, mock, test } from 'bun:test';
import { act, createElement, type ReactNode } from 'react';
import { installDom, render } from '../support/dom';

installDom();

let asked = 0;

// The app does not have the package: asking for it fails, as an unresolved module does.
mock.module('react-native-safe-area-context', () => {
  asked++;
  throw new Error('Cannot find module react-native-safe-area-context');
});

const { useOptionalSafeAreaInsets } = await import('../../src/native/safe-area');

test('without react-native-safe-area-context there are no insets, and it is asked for once', async () => {
  expect(asked).toBe(0);

  const seen: unknown[] = [];
  function Probe(): ReactNode {
    seen.push(useOptionalSafeAreaInsets());
    return null;
  }
  const first = render(createElement(Probe));
  await act(async () => {});
  expect(asked).toBe(1);
  expect(seen).toEqual([null]);
  first.unmount();

  const second = render(createElement(Probe));
  await act(async () => {});
  expect(asked).toBe(1);
  expect(seen).toEqual([null, null]);
  second.unmount();
});
