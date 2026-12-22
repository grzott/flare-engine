/**
 * ui-fx-android-app — prepares the throwaway Expo app in which `.github/workflows/ui-fx-android.yml`
 * compiles `@flare-engine/ui-fx`'s Android module (#888).
 *
 * - `sdk` prints the Expo SDK that ui-fx's `expo-modules-core` peer floor names, so the workflow
 *   scaffolds the oldest SDK the package claims to support.
 * - `link <appDir>` packs `@flare-engine/ui-fx` and every workspace package it pulls in with
 *   `bun pm pack` into `<appDir>/../flare-tarballs`, adds ui-fx to the app's dependencies, points
 *   every packed name at its tarball (overrides included, as `check:scaffold` does), and gives the
 *   app an Android package name, without which `expo prebuild` stops to ask for one.
 *
 * Run it with bun: the packer runs `bun pm pack` through `process.execPath`. `link` needs the
 * workspace built first, because a tarball carries `dist/`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  flareClosure,
  linkToTarballs,
  packTarball,
  readWorkspaceManifests,
} from './scaffold-e2e.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UI_FX = '@flare-engine/ui-fx';
const TARBALLS_REL = '../flare-tarballs';
const ANDROID_PACKAGE = 'dev.flare.uifxcheck';

/**
 * Pure: the Expo SDK major that a manifest's `expo-modules-core` peer range starts at. Each Expo
 * SDK ships the `expo-modules-core` major of the same number. Throws when the range has no floor to
 * read, since guessing an SDK would compile against one the package never named.
 */
export const expoSdkFromPeerFloor = (manifest) => {
  const range = manifest.peerDependencies?.['expo-modules-core'];
  if (typeof range !== 'string') {
    throw new Error(`${manifest.name} has no expo-modules-core peer range`);
  }
  const floor = /^\s*(?:>=|\^|~)?\s*(\d+)(?:\.\d+){0,2}\s*$/.exec(range);
  if (!floor) throw new Error(`cannot read an Expo SDK from expo-modules-core "${range}"`);
  return Number(floor[1]);
};

/**
 * Pure: the scaffolded app's `package.json` with ui-fx added and every packed `@flare-engine/*`
 * name pointed at its tarball. Throws when ui-fx itself was not packed.
 */
export const withUiFx = (manifest, tarballs, tarballsRel) =>
  linkToTarballs(
    { ...manifest, dependencies: { ...(manifest.dependencies ?? {}), [UI_FX]: '*' } },
    tarballs,
    tarballsRel,
  );

/** Pure: the app's `app.json` with an Android package name, unless it already has one. */
export const withAndroidPackage = (appJson, androidPackage) => {
  const expo = appJson.expo ?? {};
  if (typeof expo.android?.package === 'string') return appJson;
  return { ...appJson, expo: { ...expo, android: { ...expo.android, package: androidPackage } } };
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const link = (appDir) => {
  const manifests = readWorkspaceManifests();
  const closure = flareClosure([UI_FX], manifests);
  const tarballsDir = resolve(appDir, TARBALLS_REL);
  mkdirSync(tarballsDir, { recursive: true });
  const tarballs = new Map();
  for (const name of closure) {
    const file = packTarball(join(ROOT, 'packages', manifests.get(name).dir), tarballsDir);
    if (!file) throw new Error(`bun pm pack produced no tarball for ${name}`);
    tarballs.set(name, file);
  }
  const manifestPath = join(appDir, 'package.json');
  writeJson(manifestPath, withUiFx(readJson(manifestPath), tarballs, TARBALLS_REL));
  const appJsonPath = join(appDir, 'app.json');
  writeJson(appJsonPath, withAndroidPackage(readJson(appJsonPath), ANDROID_PACKAGE));
  console.log(
    `ui-fx-android-app: linked ${closure.length} packed package(s): ${closure.join(', ')}`,
  );
};

if (import.meta.main) {
  const [command, appDir] = process.argv.slice(2);
  try {
    if (command === 'sdk') {
      console.log(expoSdkFromPeerFloor(readJson(join(ROOT, 'packages', 'ui-fx', 'package.json'))));
    } else if (command === 'link' && appDir) {
      link(resolve(appDir));
    } else {
      throw new Error('usage: bun scripts/ui-fx-android-app.mjs sdk | link <appDir>');
    }
  } catch (err) {
    console.error(`ui-fx-android-app: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
