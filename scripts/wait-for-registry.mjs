#!/usr/bin/env node
/**
 * wait-for-registry: wait until npm serves every version this checkout publishes.
 *
 * npm processes a publish after it accepts it, so a package can stay unlisted, or its file can
 * answer 404, for minutes after the Release job ends. `fresh-install.yml` runs this before it
 * installs, so that a red run means a broken install and not a slow registry (#612).
 *
 * The package page is requested with npm's own `accept` header: the registry's CDN caches each
 * form of the page apart, for up to five minutes, and the install reads the form npm asks for.
 *
 * Runs on plain Node with no install. Exit codes: 0 = all there · 1 = still missing at the limit.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverPublishTargets, NPMJS_REGISTRY } from './lib/pack.mjs';

const LIMIT_MS = 15 * 60_000;
const EVERY_MS = 15_000;
const REQUEST_TIMEOUT_MS = 30_000;
const NPM_ACCEPT = 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8, */*';

/** Why an install of `pkg` would fail right now, or undefined when it would not. */
export async function missingReason({ name, version }, fetchFn) {
  try {
    const page = await fetchFn(`${NPMJS_REGISTRY}${name.replaceAll('/', '%2f')}`, {
      headers: { accept: NPM_ACCEPT },
    });
    if (!page.ok) return `${name} has no page: the registry answers ${page.status}`;
    const listed = (await page.json()).versions?.[version];
    if (listed === undefined) return `${name}@${version} is not listed`;
    const file = await fetchFn(listed.dist.tarball, { method: 'HEAD' });
    if (!file.ok) return `${name}@${version} is listed, but its file answers ${file.status}`;
    return undefined;
  } catch (error) {
    return `${name}@${version} could not be checked: ${error.message}`;
  }
}

/** Asks until nothing is missing or the limit is reached. Returns the reasons still standing. */
export async function waitForRegistry(packages, options) {
  const { fetchFn, now, sleep, limitMs, everyMs, log = () => {} } = options;
  if (packages.length === 0) throw new Error('no packages to wait for');
  const start = now();
  let left = packages;
  for (;;) {
    const reasons = await Promise.all(left.map((pkg) => missingReason(pkg, fetchFn)));
    const missing = reasons.filter((reason) => reason !== undefined);
    if (missing.length === 0) return [];
    left = left.filter((_, i) => reasons[i] !== undefined);
    const waited = now() - start;
    log(`${Math.round(waited / 1000)}s: ${missing.length} missing, first: ${missing[0]}`);
    if (waited >= limitMs) return missing;
    await sleep(Math.min(everyMs, limitMs - waited));
  }
}

async function main() {
  const packages = discoverPublishTargets().map(({ name, dir }) => ({
    name,
    version: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version,
  }));
  const missing = await waitForRegistry(packages, {
    fetchFn: (url, init) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
    now: () => performance.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    limitMs: LIMIT_MS,
    everyMs: EVERY_MS,
    log: console.log,
  });
  if (missing.length === 0) {
    console.log(`wait-for-registry: npm serves all ${packages.length} packages`);
    return;
  }
  for (const reason of missing) console.error(`::error title=not on npm::${reason}`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
