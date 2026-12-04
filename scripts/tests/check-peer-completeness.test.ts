import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findUndeclaredPeers,
  loadPackages,
  type PeerManifest,
  type PeerPackage,
} from '../check-peer-completeness.mjs';

const workspace = (manifests: Record<string, PeerManifest>): Map<string, PeerPackage> => {
  const pkgs = new Map<string, PeerPackage>();
  for (const [dir, json] of Object.entries(manifests)) {
    const name = `@flare-engine/${dir}`;
    pkgs.set(name, { dir, json: { name, ...json } });
  }
  return pkgs;
};

const REACT_PEERS = {
  peerDependencies: { react: '>=18', 'react-native-reanimated': '>=3.16.0' },
};

describe('findUndeclaredPeers', () => {
  it('passes a package that re-declares every required peer of its dependency', () => {
    const pkgs = workspace({
      react: REACT_PEERS,
      engine: {
        dependencies: { '@flare-engine/react': '^1.0.0' },
        peerDependencies: { react: '>=18', 'react-native-reanimated': '>=3.16.0' },
      },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([]);
  });

  it('rejects a package that omits a peer its dependency requires', () => {
    const pkgs = workspace({
      react: REACT_PEERS,
      engine: {
        dependencies: { '@flare-engine/react': '^1.0.0' },
        peerDependencies: { react: '>=18' },
      },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([
      {
        name: '@flare-engine/engine',
        dir: 'engine',
        peer: 'react-native-reanimated',
        range: '>=3.16.0',
        via: '@flare-engine/react',
      },
    ]);
  });

  it('rejects every missing peer when the package declares none', () => {
    const pkgs = workspace({
      react: REACT_PEERS,
      engine: { dependencies: { '@flare-engine/react': '^1.0.0' } },
    });
    expect(findUndeclaredPeers(pkgs).map((f) => f.peer)).toEqual([
      'react',
      'react-native-reanimated',
    ]);
  });

  it('does not require an optional peer', () => {
    const pkgs = workspace({
      react: {
        ...REACT_PEERS,
        peerDependenciesMeta: { 'react-native-reanimated': { optional: true } },
      },
      engine: {
        dependencies: { '@flare-engine/react': '^1.0.0' },
        peerDependencies: { react: '>=18' },
      },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([]);
  });

  it('follows only dependencies that are workspace packages', () => {
    const pkgs = workspace({
      engine: { dependencies: { 'some-external-lib': '^2.0.0' } },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([]);
  });

  it('does not follow a workspace package reached through devDependencies or peers', () => {
    const pkgs = workspace({
      react: REACT_PEERS,
      engine: { peerDependencies: { '@flare-engine/react': '^1.0.0' } },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([]);
  });

  it('skips a peer the allowlist excuses for that package, and no other', () => {
    const pkgs = workspace({
      iap: { peerDependencies: { react: '>=18', 'react-native': '>=0.76' } },
      adapter: { dependencies: { '@flare-engine/iap': '^1.0.0' } },
      other: { dependencies: { '@flare-engine/iap': '^1.0.0' } },
    });
    const failures = findUndeclaredPeers(pkgs, { '@flare-engine/adapter': { react: 'no React' } });
    expect(failures.map((f) => `${f.dir}:${f.peer}`)).toEqual([
      'adapter:react-native',
      'other:react',
      'other:react-native',
    ]);
  });

  it('ships with the iap-revenuecat react exception and nothing wider', () => {
    const pkgs = workspace({
      iap: { peerDependencies: { react: '>=18' } },
      'iap-revenuecat': { dependencies: { '@flare-engine/iap': '^1.0.0' } },
      'ui-shop': { dependencies: { '@flare-engine/iap': '^1.0.0' } },
    });
    expect(findUndeclaredPeers(pkgs)).toEqual([
      {
        name: '@flare-engine/ui-shop',
        dir: 'ui-shop',
        peer: 'react',
        range: '>=18',
        via: '@flare-engine/iap',
      },
    ]);
  });
});

describe('loadPackages', () => {
  let root: string;

  const writePackage = (dir: string, json: PeerManifest): void => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'package.json'), JSON.stringify(json));
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'check-peer-completeness-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keys each manifest by its package name and skips a directory without one', () => {
    writePackage('react', { name: '@flare-engine/react', ...REACT_PEERS });
    writePackage('engine', {
      name: '@flare-engine/engine',
      dependencies: { '@flare-engine/react': '^1.0.0' },
    });
    mkdirSync(join(root, 'empty'));

    const pkgs = loadPackages(root);
    expect([...pkgs.keys()].sort()).toEqual(['@flare-engine/engine', '@flare-engine/react']);
    expect(pkgs.get('@flare-engine/engine')?.dir).toBe('engine');
    expect(findUndeclaredPeers(pkgs).map((f) => `${f.dir}:${f.peer}`)).toEqual([
      'engine:react',
      'engine:react-native-reanimated',
    ]);
  });
});
