import { describe, expect, it } from 'bun:test';
import { missingReason, type RegistryFetch, waitForRegistry } from '../wait-for-registry.mjs';

const pkg = (dir: string) => ({ name: `@flare-engine/${dir}`, version: '0.5.1' });
const tarball = (dir: string) =>
  `https://registry.npmjs.org/@flare-engine/${dir}/-/${dir}-0.5.1.tgz`;

type Release = { listedAt: number; fileAt: number };

/** A registry where each package is listed, and its file served, from a given time on. */
const registry = (releases: Record<string, Release>) => {
  const clock = { ms: 0 };
  const requests: { url: string; accept: string | undefined }[] = [];
  const fetchFn: RegistryFetch = async (url, init) => {
    requests.push({ url, accept: init?.headers?.accept });
    const dir = Object.keys(releases).find(
      (d) => url === tarball(d) || url === `https://registry.npmjs.org/@flare-engine%2f${d}`,
    );
    const release = dir === undefined ? undefined : releases[dir];
    if (dir === undefined || release === undefined) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (url.endsWith('.tgz')) {
      const ok = clock.ms >= release.fileAt;
      return { ok, status: ok ? 200 : 404, json: async () => ({}) };
    }
    const versions: Record<string, unknown> = { '0.5.0': { dist: { tarball: 'old' } } };
    if (clock.ms >= release.listedAt) versions['0.5.1'] = { dist: { tarball: tarball(dir) } };
    return { ok: true, status: 200, json: async () => ({ versions }) };
  };
  const options = {
    fetchFn,
    now: () => clock.ms,
    sleep: async (ms: number) => {
      clock.ms += ms;
    },
    limitMs: 60_000,
    everyMs: 10_000,
  };
  return { clock, requests, options };
};

describe('missingReason', () => {
  it('says nothing about a version that is listed and downloads', async () => {
    const { options } = registry({ core: { listedAt: 0, fileAt: 0 } });
    expect(await missingReason(pkg('core'), options.fetchFn)).toBeUndefined();
  });

  it('names a version the registry does not list yet, and leaves its file alone', async () => {
    const { options, requests } = registry({ core: { listedAt: 1, fileAt: 0 } });
    expect(await missingReason(pkg('core'), options.fetchFn)).toBe(
      '@flare-engine/core@0.5.1 is not listed',
    );
    expect(requests.map((r) => r.url)).toEqual(['https://registry.npmjs.org/@flare-engine%2fcore']);
  });

  it('names a listed version whose file does not download yet', async () => {
    const { options } = registry({ core: { listedAt: 0, fileAt: 1 } });
    expect(await missingReason(pkg('core'), options.fetchFn)).toBe(
      '@flare-engine/core@0.5.1 is listed, but its file answers 404',
    );
  });

  it('names a package page that does not load', async () => {
    const { options } = registry({});
    expect(await missingReason(pkg('core'), options.fetchFn)).toBe(
      '@flare-engine/core has no page: the registry answers 404',
    );
  });

  it('counts a dropped connection as missing, so the next round asks again', async () => {
    const dropped: RegistryFetch = async () => {
      throw new Error('socket hang up');
    };
    expect(await missingReason(pkg('core'), dropped)).toBe(
      '@flare-engine/core@0.5.1 could not be checked: socket hang up',
    );
  });

  it('asks for the page the way npm does, since the registry caches each form apart', async () => {
    const { options, requests } = registry({ core: { listedAt: 0, fileAt: 0 } });
    await missingReason(pkg('core'), options.fetchFn);
    expect(requests[0]?.accept).toStartWith('application/vnd.npm.install-v1+json');
  });
});

describe('waitForRegistry', () => {
  it('returns at once when everything is there', async () => {
    const { clock, options } = registry({ core: { listedAt: 0, fileAt: 0 } });
    expect(await waitForRegistry([pkg('core')], options)).toEqual([]);
    expect(clock.ms).toBe(0);
  });

  it('waits for the slowest package and asks only about the missing ones', async () => {
    const { clock, options, requests } = registry({
      core: { listedAt: 0, fileAt: 0 },
      particles: { listedAt: 15_000, fileAt: 25_000 },
    });
    expect(await waitForRegistry([pkg('core'), pkg('particles')], options)).toEqual([]);
    expect(clock.ms).toBe(30_000);
    expect(requests.filter((r) => r.url.includes('core')).length).toBe(2);
  });

  it('gives up at the limit and names what is missing', async () => {
    const { clock, options } = registry({
      core: { listedAt: 0, fileAt: 0 },
      particles: { listedAt: 1e9, fileAt: 1e9 },
    });
    expect(await waitForRegistry([pkg('core'), pkg('particles')], options)).toEqual([
      '@flare-engine/particles@0.5.1 is not listed',
    ]);
    expect(clock.ms).toBe(60_000);
  });

  it('refuses an empty list, which would pass without checking anything', async () => {
    const { options } = registry({});
    await expect(waitForRegistry([], options)).rejects.toThrow('no packages');
  });
});
