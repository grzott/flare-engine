/**
 * Which cores the phone let the page's main thread run on while a row was measured, and how fast
 * the fastest of them could go.
 *
 * Both move a row without the engine changing, and the device's own throttling status shows
 * neither:
 *
 *  - On a chip with three kinds of core, Chrome keeps a page's main thread off the fastest ones
 *    unless the page is loading or was touched in the last 2 s (`UsePerformanceHelper`, a remote
 *    trial in Chrome 158 and 159, on by default from 160). It slowed the 2026-12-18 rows by 29-67%.
 *  - Android lowers the fastest cores' clock cap while a suite runs, from 2.85 to as little as
 *    2.05 GHz on a Pixel 7, while `Thermal Status` still reads 0.
 *
 * So `android-driver.mjs` taps the page once a second, holds each row back until `isReady`, and
 * reads both throughout. `bench:web:promote` refuses a row in which either of them moved.
 *
 * Plain ESM, because the driver runs under `node` and the tests under Bun.
 */

/** The share of their top clock the fastest cores need before a row may start. */
const READY_CLOCK_SHARE = 0.98;

/** @typedef {import('./android-cores.mjs').CoreCluster} CoreCluster */
/** @typedef {import('./android-cores.mjs').CoreReading} CoreReading */

/** `0-5,7` as numbers. */
function parseCpuList(list) {
  return list.split(',').flatMap((part) => {
    const [from, to = from] = part.split('-').map(Number);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}

/** One line per cluster, `<cpu> <cpu> ... max <kHz>`, in the order of a reading's caps. */
export function parseClusters(output) {
  return output
    .trim()
    .split('\n')
    .map((line) => {
      const [cpus, max] = line.trim().split(' max ');
      const cluster = { cpus: cpus.split(' ').map(Number), maxKhz: Number(max) };
      if (cluster.cpus.some(Number.isNaN) || !(cluster.maxKhz > 0)) {
        throw new Error(`android-cores: not a core cluster: "${line.trim()}"`);
      }
      return cluster;
    });
}

/**
 * One line per thread and look: `<epoch s> <cap kHz>,<cap kHz>,... <thread> <allowed> <utime>
 * <stime>`. Anything else is dropped, such as the line of a thread that ended, which names no cores.
 *
 * @returns {CoreReading[]}
 */
export function parseCoreReadings(output) {
  const readings = [];
  for (const line of output.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length !== 6) continue;
    const [at, caps, thread, allowed, utime, stime] = fields;
    const reading = {
      atMs: Number(at) * 1000,
      capsKhz: caps.split(',').map(Number),
      thread,
      allowed,
      ticks: Number(utime) + Number(stime),
    };
    if ([reading.atMs, reading.ticks, ...reading.capsKhz].some(Number.isNaN)) continue;
    readings.push(reading);
  }
  return readings;
}

/**
 * The thread that used the most CPU time across the readings, or `null` when none used any. Chrome
 * has one `CrRendererMain` per open site and nothing in it names the page, so the driver keeps its
 * own page busy for a moment and takes the thread that worked.
 */
export function busiestThread(readings) {
  const first = new Map();
  let busiest = null;
  let most = 0;
  for (const { thread, ticks } of readings) {
    const start = first.get(thread);
    if (start === undefined) first.set(thread, ticks);
    else if (ticks - start > most) {
      most = ticks - start;
      busiest = thread;
    }
  }
  return busiest;
}

/** @param {readonly CoreCluster[]} clusters */
function fastestIndex(clusters) {
  return clusters.reduce((best, c, i) => (c.maxKhz > clusters[best].maxKhz ? i : best), 0);
}

function allowsAll(reading, cluster) {
  const allowed = parseCpuList(reading.allowed);
  return cluster.cpus.every((cpu) => allowed.includes(cpu));
}

/** Whether a row may start: the page may use every fastest core, and they may run at full speed. */
export function isReady(reading, clusters) {
  const fast = fastestIndex(clusters);
  return (
    allowsAll(reading, clusters[fast]) &&
    reading.capsKhz[fast] >= clusters[fast].maxKhz * READY_CLOCK_SHARE
  );
}

/**
 * One record per row. Throws for a row nothing was read in: an unwatched row is not a steady one.
 *
 * The clock cap is the row's median, because its published figure is the median of its batches: a
 * dip over fewer than half of them does not move that figure.
 *
 * @param {{ readings: readonly CoreReading[], clusters: readonly CoreCluster[], spans: readonly { startedAt: number, endedAt: number }[] }} input
 */
export function coresPerRow({ readings, clusters, spans }) {
  const fast = fastestIndex(clusters);
  return spans.map(({ startedAt, endedAt }, row) => {
    const during = readings.filter((r) => r.atMs >= startedAt && r.atMs <= endedAt);
    const caps = during.map((r) => r.capsKhz[fast]).sort((a, b) => a - b);
    if (during.length === 0) {
      throw new Error(`android-cores: row ${row + 1} ended without one reading of its cores`);
    }
    return {
      allowed: [...new Set(during.map((r) => r.allowed))],
      keptFastest: during.every((r) => allowsAll(r, clusters[fast])),
      fastCapMhz: Math.round(caps[caps.length >> 1] / 1000),
      fastMaxMhz: Math.round(clusters[fast].maxKhz / 1000),
    };
  });
}
