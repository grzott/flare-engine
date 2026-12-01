import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { isDevelopment } from '../../src/core/dev';
import { warnShaderEffectOnce } from '../../src/fx/custom-shader';

const realProcess = globalThis.process;

/** Run `body` as a browser page whose bundler defines no `process` would. */
function withoutProcess<T>(body: () => T): T {
  if (!Reflect.deleteProperty(globalThis, 'process')) {
    throw new Error('this runtime does not let the `process` global go');
  }
  try {
    return body();
  } finally {
    Reflect.set(globalThis, 'process', realProcess);
  }
}

function withNodeEnv(value: string, body: () => void): void {
  const before = realProcess.env.NODE_ENV;
  realProcess.env.NODE_ENV = value;
  try {
    body();
  } finally {
    realProcess.env.NODE_ENV = before;
  }
}

afterEach(() => {
  expect(Reflect.get(globalThis, 'process')).toBe(realProcess);
});

describe('isDevelopment', () => {
  test('is true with no `process` global', () => {
    const result = withoutProcess(() => {
      expect(typeof Reflect.get(globalThis, 'process')).toBe('undefined');
      return isDevelopment();
    });
    expect(result).toBe(true);
  });

  test("is true where NODE_ENV is 'development'", () => {
    withNodeEnv('development', () => expect(isDevelopment()).toBe(true));
  });

  test("is false where NODE_ENV is 'production'", () => {
    withNodeEnv('production', () => expect(isDevelopment()).toBe(false));
  });
});

describe('a development warning', () => {
  const fire = (sksl: string): number => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      warnShaderEffectOnce(sksl, new Error('ui-fx: shaderEffect SkSL failed: nope'));
      return warn.mock.calls.length;
    } finally {
      warn.mockRestore();
    }
  };

  test('shows with no `process` global', () => {
    expect(withoutProcess(() => fire('no-process'))).toBe(1);
  });

  test("shows where NODE_ENV is 'development'", () => {
    withNodeEnv('development', () => expect(fire('development')).toBe(1));
  });

  test("stays silent where NODE_ENV is 'production'", () => {
    withNodeEnv('production', () => expect(fire('production')).toBe(0));
  });
});
