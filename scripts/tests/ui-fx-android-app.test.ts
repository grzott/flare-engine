import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expoSdkFromPeerFloor, withAndroidPackage, withUiFx } from '../ui-fx-android-app.mjs';

// The pure halves of ui-fx-android-app.mjs. Packing, installing and the Gradle compile run in
// .github/workflows/ui-fx-android.yml; what is pinned here is which SDK the app is scaffolded at
// and which artifacts it installs.

describe('expoSdkFromPeerFloor', () => {
  const sdk = (range: string) =>
    expoSdkFromPeerFloor({ name: 'x', peerDependencies: { 'expo-modules-core': range } });

  it('reads the major of a floor, caret or tilde range', () => {
    expect(sdk('>=58.0.0')).toBe(58);
    expect(sdk('^58.1.2')).toBe(58);
    expect(sdk('~59.0.0')).toBe(59);
    expect(sdk('>= 60')).toBe(60);
  });

  it('refuses a range with no single floor to read', () => {
    expect(() => sdk('*')).toThrow('cannot read an Expo SDK');
    expect(() => sdk('>=58.0.0 <60.0.0')).toThrow('cannot read an Expo SDK');
    expect(() => sdk('58 || 59')).toThrow('cannot read an Expo SDK');
  });

  it('refuses a manifest with no expo-modules-core peer', () => {
    expect(() => expoSdkFromPeerFloor({ name: 'x', peerDependencies: {} })).toThrow(
      'has no expo-modules-core peer range',
    );
  });

  it("reads ui-fx's own peer floor", () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dir, '..', '..', 'packages', 'ui-fx', 'package.json'), 'utf8'),
    );
    const floor = /\d+/.exec(manifest.peerDependencies['expo-modules-core'])?.[0];
    expect(expoSdkFromPeerFloor(manifest)).toBe(Number(floor));
  });
});

describe('withUiFx', () => {
  const tarballs = new Map([
    ['@flare-engine/ui-fx', 'flare-engine-ui-fx-0.5.1.tgz'],
    ['@flare-engine/math', 'flare-engine-math-0.5.1.tgz'],
  ]);

  it('adds ui-fx and points every packed name at its tarball', () => {
    const app = withUiFx(
      { name: 'app', dependencies: { expo: '~58.0.0', react: '19.3.0' } },
      tarballs,
      '../flare-tarballs',
    );
    expect(app.dependencies).toEqual({
      expo: '~58.0.0',
      react: '19.3.0',
      '@flare-engine/ui-fx': 'file:../flare-tarballs/flare-engine-ui-fx-0.5.1.tgz',
    });
    expect(app.overrides).toEqual({
      '@flare-engine/ui-fx': 'file:../flare-tarballs/flare-engine-ui-fx-0.5.1.tgz',
      '@flare-engine/math': 'file:../flare-tarballs/flare-engine-math-0.5.1.tgz',
    });
  });

  it('refuses to install ui-fx from the registry when it was not packed', () => {
    const withoutUiFx = new Map([['@flare-engine/math', 'flare-engine-math-0.5.1.tgz']]);
    expect(() => withUiFx({ name: 'app' }, withoutUiFx, '../flare-tarballs')).toThrow(
      'no tarball packed for @flare-engine/ui-fx',
    );
  });
});

describe('withAndroidPackage', () => {
  it('adds a package name next to the Android settings the app already has', () => {
    const appJson = { expo: { name: 'app', android: { edgeToEdgeEnabled: true } } };
    expect(withAndroidPackage(appJson, 'dev.flare.uifxcheck')).toEqual({
      expo: { name: 'app', android: { edgeToEdgeEnabled: true, package: 'dev.flare.uifxcheck' } },
    });
  });

  it('keeps a package name the app already declares', () => {
    const appJson = { expo: { android: { package: 'com.example.app' } } };
    expect(withAndroidPackage(appJson, 'dev.flare.uifxcheck')).toBe(appJson);
  });

  it('creates the expo section when the app has none', () => {
    expect(withAndroidPackage({}, 'dev.flare.uifxcheck')).toEqual({
      expo: { android: { package: 'dev.flare.uifxcheck' } },
    });
  });
});
