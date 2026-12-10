import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as RealReact from 'react';
import { createContextReader } from '../../../scripts/test-support/context-hook.js';
import { type IAPProvider, NoopIAPProvider } from '../src/provider.js';

// This package has no renderer to mount a tree with, so only `useContext` is replaced;
// `createContext` stays real and the reader resolves the real context object.
const reader = createContextReader();
mock.module('react', () => ({ ...RealReact, useContext: reader.useContext }));

const { IAPContext, useIAP } = await import('../src/context.js');

beforeEach(() => {
  reader.reset();
});

describe('useIAP', () => {
  test('returns NoopIAPProvider when no provider is mounted', () => {
    expect(useIAP()).toBe(NoopIAPProvider);
  });

  test('returns the value provided on IAPContext', () => {
    const provider: IAPProvider = { ...NoopIAPProvider };
    reader.provide(IAPContext, provider);
    expect(useIAP()).toBe(provider);
  });
});
