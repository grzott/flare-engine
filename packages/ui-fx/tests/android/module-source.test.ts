import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A stopgap for #872: no gate compiles the Android module, so these read its source for the two
// defects that stopped an Expo app building. They do not show that the module compiles.
const ANDROID = join(import.meta.dir, '..', '..', 'android');
const BUILD_GRADLE = join(ANDROID, 'build.gradle');
const MODULE = join(
  ANDROID,
  'src',
  'main',
  'java',
  'com',
  'flareengine',
  'uifx',
  'FlareUiFxDisplayModeModule.kt',
);

const withoutLineComments = (code: string): string => code.replace(/\/\/[^\n]*/g, '');

describe('android module source', () => {
  test('build.gradle sets the project version', () => {
    // Expo's Gradle plugin stops with "'project.version' is not defined" without one.
    const gradle = withoutLineComments(readFileSync(BUILD_GRADLE, 'utf8'));
    expect(gradle).toMatch(/^version\s*=?\s*\S/m);
  });

  test('no AsyncFunction body returns without a value', () => {
    // Expo's body is `() -> Any?`, so a bare `return@AsyncFunction` is a `Unit` return and does
    // not compile.
    const kotlin = withoutLineComments(readFileSync(MODULE, 'utf8'));
    const bare = kotlin.split('\n').filter((line) => /return@AsyncFunction\s*$/.test(line));
    expect(bare).toEqual([]);
  });
});
