import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type GlueOpts = { locateFile: (file: string) => string; wasmBinary?: Uint8Array };
type Glue = (opts: GlueOpts) => Promise<unknown>;

const FAKE_KIT = { _brand: 'FakeCanvasKit' };
const defaultGlue: Glue = async () => FAKE_KIT;
// Tests swap the glue through this variable: bun's `mock.module` freezes the export set by load
// order, so the mock's `default` stays one stable function that delegates here.
let glue: Glue = defaultGlue;

// Stub the CK init module before importing the loader so the dynamic import
// inside loader.ts resolves to our fake without touching the real wasm binary.
mock.module('canvaskit-wasm/bin/full/canvaskit.js', () => ({
  default: (opts: GlueOpts) => glue(opts),
}));

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  glue = defaultGlue;
});

// Each call imports a separate loader instance, with its own singleton, AFTER the mock is in place.
let loaderSeq = 0;
async function freshLoader(): Promise<typeof import('../src/loader.js')> {
  return import(`../src/loader.js?t=${++loaderSeq}`);
}

describe('loadCanvasKit', () => {
  it('resolves to the CanvasKit instance', async () => {
    const { loadCanvasKit } = await freshLoader();
    const kit = await loadCanvasKit('/fake/canvaskit.wasm');
    expect((kit as unknown as { _brand: string })._brand).toBe('FakeCanvasKit');
  });

  it('returns the same promise on repeated calls (singleton gate)', async () => {
    const { loadCanvasKit } = await freshLoader();
    const p1 = loadCanvasKit('/fake/canvaskit.wasm');
    const p2 = loadCanvasKit('/fake/canvaskit.wasm');
    expect(p1).toBe(p2);
    await p1;
    await p2;
  });

  it('calls onProgress(1) synchronously on a repeated call, in flight and after the load settled', async () => {
    const { loadCanvasKit } = await freshLoader();
    const first = loadCanvasKit('/fake/canvaskit.wasm');

    const calls: number[] = [];
    loadCanvasKit('/fake/canvaskit.wasm', (f) => calls.push(f));
    expect(calls).toEqual([1]);

    await first;
    loadCanvasKit('/fake/canvaskit.wasm', (f) => calls.push(f));
    expect(calls).toEqual([1, 1]);
  });
});

describe('loadCanvasKit with a second wasmUrl', () => {
  const FIRST_URL = '/first/canvaskit.wasm';
  const OTHER_URL = '/other/canvaskit.wasm';

  it('returns the identical promise for the same wasmUrl, in flight and settled', async () => {
    const { loadCanvasKit } = await freshLoader();

    const p1 = loadCanvasKit(FIRST_URL);
    expect(loadCanvasKit(FIRST_URL)).toBe(p1);
    await p1;
    expect(loadCanvasKit(FIRST_URL)).toBe(p1);
  });

  it('rejects a different wasmUrl while the first load is in flight, naming both URLs', async () => {
    const { loadCanvasKit } = await freshLoader();
    const first = loadCanvasKit(FIRST_URL);
    const calls: number[] = [];

    const second = loadCanvasKit(OTHER_URL, (f) => calls.push(f));
    expect(second).not.toBe(first);
    const err: unknown = await second.then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(Error);
    const { message } = err as Error;
    expect(message).toContain(FIRST_URL);
    expect(message).toContain(OTHER_URL);
    expect(calls).toEqual([]);
    expect((await first) as unknown).toBe(FAKE_KIT);
  });

  it('rejects a different wasmUrl after the first load settled, and keeps serving the first', async () => {
    const { loadCanvasKit } = await freshLoader();
    const first = loadCanvasKit(FIRST_URL);
    await first;

    await expect(loadCanvasKit(OTHER_URL)).rejects.toThrow(
      `loadCanvasKit: CanvasKit is already loaded or loading from "${FIRST_URL}"; cannot load it again from "${OTHER_URL}"`,
    );
    expect(loadCanvasKit(FIRST_URL)).toBe(first);
  });

  it('accepts a different wasmUrl after a failed load', async () => {
    const { loadCanvasKit } = await freshLoader();
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    await expect(
      loadCanvasKit(FIRST_URL, undefined, { deadlineMs: 30, stallMs: 500 }),
    ).rejects.toThrow(/exceeded/);

    globalThis.fetch = (() =>
      Promise.resolve(new Response(new Uint8Array(8)))) as unknown as typeof fetch;
    expect((await loadCanvasKit(OTHER_URL)) as unknown).toBe(FAKE_KIT);
  });
});

describe('loadCanvasKit resilience', () => {
  it('clears the cached promise after a failure so a later call retries', async () => {
    const { loadCanvasKit } = await freshLoader();

    // Drive a rejection that genuinely propagates. A bare fetch error does NOT: init() falls back
    // to locateFile and the shared canvaskit-wasm mock resolves it. The deadline does.
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    await expect(
      loadCanvasKit('/hang/canvaskit.wasm', undefined, { deadlineMs: 30, stallMs: 500 }),
    ).rejects.toThrow(/exceeded/);

    // A poisoned cache would hand back the same rejected promise without touching fetch again.
    let secondCallFetched = false;
    globalThis.fetch = (() => {
      secondCallFetched = true;
      return Promise.reject(new Error('still down'));
    }) as unknown as typeof fetch;
    // A fetch that rejects is not fatal: the glue is left to load the URL itself.
    const retried = await loadCanvasKit('/hang/canvaskit.wasm', undefined, { deadlineMs: 200 });

    expect(secondCallFetched).toBe(true);
    expect(retried as unknown).toBe(FAKE_KIT);
  });

  it('rejects when the load exceeds the deadline', async () => {
    const { loadCanvasKit } = await freshLoader();
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;

    await expect(
      loadCanvasKit('/hang/canvaskit.wasm', undefined, { deadlineMs: 40, stallMs: 20 }),
    ).rejects.toThrow(/exceeded/);
  });

  it('aborts the request when no response arrives within stallMs', async () => {
    const { loadCanvasKit } = await freshLoader();
    let aborted = false;
    // This fetch records the abort but never settles, so the load ends at the deadline.
    globalThis.fetch = ((_u: string, init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;

    await expect(
      loadCanvasKit('/stall/canvaskit.wasm', undefined, { stallMs: 20, deadlineMs: 200 }),
    ).rejects.toThrow('CanvasKit load exceeded 200ms');

    expect(aborted).toBe(true);
  });

  it('reports indeterminate progress when Content-Length is absent', async () => {
    const { loadCanvasKit } = await freshLoader();
    const fractions: number[] = [];
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(1_000_000));
        c.enqueue(new Uint8Array(1_000_000));
        c.close();
      },
    });
    globalThis.fetch = (() =>
      Promise.resolve({
        ok: true,
        body,
        headers: new Headers(),
      } as Response)) as unknown as typeof fetch;

    const kit = await loadCanvasKit('/nolen/canvaskit.wasm', (f) => fractions.push(f));

    expect(kit as unknown).toBe(FAKE_KIT);
    // Without a length the bar must creep, not sit at 0 and jump to 1: one value per chunk,
    // each strictly inside (0, 1) and above the one before, then the closing 1.
    expect(fractions).toHaveLength(3);
    const [afterFirst, afterSecond, last] = fractions as [number, number, number];
    expect(afterFirst).toBeGreaterThan(0);
    expect(afterSecond).toBeGreaterThan(afterFirst);
    expect(afterSecond).toBeLessThan(1);
    expect(last).toBe(1);
  });
});

describe('loadCanvasKit init rejection', () => {
  it('wraps a non-Error rejection in an Error naming the full binary', async () => {
    const { loadCanvasKit } = await freshLoader();
    globalThis.fetch = (() =>
      Promise.resolve(new Response(new Uint8Array(8)))) as unknown as typeof fetch;
    // What the full glue rejects with when handed the non-full canvaskit.wasm.
    glue = () => Promise.reject(Number.POSITIVE_INFINITY);

    const err: unknown = await loadCanvasKit('/mismatch/canvaskit.wasm').then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(Error);
    const error = err as Error;
    expect(error.message).toContain('does not match the full glue');
    expect(error.message).toContain('canvaskit-wasm/bin/full/canvaskit.wasm');
    expect(error.cause).toBe(Number.POSITIVE_INFINITY);
  });

  it('passes an Error rejection through unwrapped', async () => {
    const { loadCanvasKit } = await freshLoader();
    globalThis.fetch = (() =>
      Promise.resolve(new Response(new Uint8Array(8)))) as unknown as typeof fetch;
    const original = new Error('glue exploded');
    glue = () => Promise.reject(original);

    const err: unknown = await loadCanvasKit('/broken/canvaskit.wasm').then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(err).toBe(original);
  });
});

describe('loadCanvasKit non-2xx response', () => {
  const MISSING_URL = '/missing/canvaskit.wasm';

  /** Stubs fetch with an HTML error page for every request and counts the requests. */
  function stubErrorPage(status: number): { hits: () => number } {
    let hits = 0;
    globalThis.fetch = (() => {
      hits++;
      return Promise.resolve(
        new Response('<!doctype html><title>Not Found</title>', {
          status,
          headers: { 'Content-Type': 'text/html' },
        }),
      );
    }) as unknown as typeof fetch;
    return { hits: () => hits };
  }

  it('rejects a 404 with an Error naming the URL and the status, without the glue or progress', async () => {
    const { loadCanvasKit } = await freshLoader();
    const network = stubErrorPage(404);
    const { located } = recordGlue();
    const fractions: number[] = [];

    const err: unknown = await loadCanvasKit(MISSING_URL, (f) => fractions.push(f)).then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(`loadCanvasKit: GET ${MISSING_URL} returned 404`);
    expect(located).toEqual([]);
    expect(network.hits()).toBe(1);
    expect(fractions).toEqual([]);
  });

  it('does not cache the rejection: a later call with the same URL fetches again', async () => {
    const { loadCanvasKit } = await freshLoader();
    const network = stubErrorPage(500);
    await expect(loadCanvasKit(MISSING_URL)).rejects.toThrow(
      `loadCanvasKit: GET ${MISSING_URL} returned 500`,
    );
    expect(network.hits()).toBe(1);

    const bytes = wasmPattern(64);
    const recovered = stubNetwork(bytes);
    const { binaries } = recordGlue();

    expect((await loadCanvasKit(MISSING_URL)) as unknown).toBe(FAKE_KIT);
    expect(recovered.hits()).toBe(1);
    expect(binaries).toEqual([bytes]);
  });

  it('keeps loading an ok response that has no body', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(64);
    globalThis.fetch = (() =>
      Promise.resolve({
        ok: true,
        status: 200,
        body: null,
        headers: new Headers(),
        arrayBuffer: () => Promise.resolve(bytes.buffer),
      } as Response)) as unknown as typeof fetch;
    const { binaries } = recordGlue();
    const fractions: number[] = [];

    expect((await loadCanvasKit(WASM_URL, (f) => fractions.push(f))) as unknown).toBe(FAKE_KIT);
    expect(binaries).toEqual([bytes]);
    expect(fractions).toEqual([1]);
  });
});

const WASM_URL = 'http://localhost/canvaskit.wasm';

function wasmPattern(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = (i * 31 + 7) & 0xff;
  return bytes;
}

/**
 * Serves `bytes` for every non-`blob:` URL and counts those hits. `blob:` URLs go to the real
 * fetch, which in bun resolves object URLs minted by `URL.createObjectURL`.
 */
function stubNetwork(bytes: Uint8Array<ArrayBuffer>): { hits: () => number } {
  let hits = 0;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith('blob:')) return realFetch(input, init);
    hits++;
    return Promise.resolve(
      new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } }),
    );
  }) as typeof fetch;
  return { hits: () => hits };
}

async function readUrl(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { credentials: 'same-origin' });
  return new Uint8Array(await res.arrayBuffer());
}

describe('loadCanvasKit single download', () => {
  it('serves a 0.41+ glue (ignores wasmBinary, fetches locateFile) from the progress download', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(4096);
    const network = stubNetwork(bytes);
    const revoke = spyOn(URL, 'revokeObjectURL');
    const located: string[] = [];
    const received: Uint8Array[] = [];
    glue = async (opts) => {
      const url = opts.locateFile('canvaskit.wasm');
      located.push(url);
      received.push(await readUrl(url));
      return FAKE_KIT;
    };

    try {
      await loadCanvasKit(WASM_URL);
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith(located[0]);
    } finally {
      revoke.mockRestore();
    }

    expect(network.hits()).toBe(1);
    expect(located).toHaveLength(1);
    expect(located[0]?.startsWith('blob:')).toBe(true);
    expect(received).toEqual([bytes]);
  });

  it('serves a 0.40 glue (reads wasmBinary) from the progress download', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(4096);
    const network = stubNetwork(bytes);
    const received: Uint8Array[] = [];
    glue = async (opts) => {
      received.push(opts.wasmBinary ?? (await readUrl(opts.locateFile('canvaskit.wasm'))));
      return FAKE_KIT;
    };

    await loadCanvasKit(WASM_URL);

    expect(network.hits()).toBe(1);
    expect(received).toEqual([bytes]);
  });

  it('falls back to the network URL when the glue rejects the blob: URL', async () => {
    const { loadCanvasKit } = await freshLoader();
    const network = stubNetwork(wasmPattern(4096));
    const located: string[] = [];
    glue = async (opts) => {
      const url = opts.locateFile('canvaskit.wasm');
      located.push(url);
      if (url.startsWith('blob:')) throw new Error("Refused to connect to 'blob:' (CSP)");
      await readUrl(url);
      return FAKE_KIT;
    };

    const kit = await loadCanvasKit(WASM_URL);

    expect((kit as unknown as { _brand: string })._brand).toBe('FakeCanvasKit');
    expect(located).toHaveLength(2);
    expect(located[0]?.startsWith('blob:')).toBe(true);
    expect(located[1]).toBe(WASM_URL);
    expect(network.hits()).toBe(2);
  });
});

interface StreamedFetch {
  /** True once the loader aborted the request. */
  aborted(): boolean;
}

/**
 * Stubs fetch with a response whose body delivers `chunks` one per `intervalMs`, the first at
 * once, and then closes, or stays open when `close` is false. Aborting the request errors the
 * body, as a real fetch does.
 */
function stubStreamedFetch(options: {
  chunks: Uint8Array[];
  intervalMs: number;
  close: boolean;
  contentLength?: number;
}): StreamedFetch {
  const { chunks, intervalMs, close, contentLength } = options;
  let aborted = false;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          controller.error(new DOMException('The operation was aborted.', 'AbortError'));
        });
        chunks.forEach((chunk, i) => {
          setTimeout(() => {
            if (!aborted) controller.enqueue(chunk);
          }, i * intervalMs);
        });
        if (close) {
          setTimeout(() => {
            if (!aborted) controller.close();
          }, chunks.length * intervalMs);
        }
      },
    });
    const headers = new Headers();
    if (contentLength !== undefined) headers.set('Content-Length', String(contentLength));
    return Promise.resolve({ ok: true, body, headers } as Response);
  }) as unknown as typeof fetch;
  return { aborted: () => aborted };
}

/** Swaps in a glue that records what each call was handed. */
function recordGlue(): { located: string[]; binaries: (Uint8Array | undefined)[] } {
  const located: string[] = [];
  const binaries: (Uint8Array | undefined)[] = [];
  glue = async (opts) => {
    located.push(opts.locateFile('canvaskit.wasm'));
    binaries.push(opts.wasmBinary);
    return FAKE_KIT;
  };
  return { located, binaries };
}

describe('loadCanvasKit download progress with Content-Length', () => {
  it('reports loaded / total per chunk, then 1, and hands the glue the chunks joined in order', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(4000);
    stubStreamedFetch({
      chunks: [bytes.subarray(0, 1000), bytes.subarray(1000, 2000), bytes.subarray(2000)],
      intervalMs: 1,
      close: true,
      contentLength: 4000,
    });
    const { binaries } = recordGlue();
    const fractions: number[] = [];

    await loadCanvasKit(WASM_URL, (f) => fractions.push(f));

    // 1000/4000, 2000/4000, 4000/4000, then the closing 1 once the download is complete.
    expect(fractions).toEqual([0.25, 0.5, 1, 1]);
    expect(binaries).toEqual([bytes]);
  });

  it('never reports above 1 when the body outgrows Content-Length', async () => {
    const { loadCanvasKit } = await freshLoader();
    // A compressed transfer: Content-Length counts the encoded bytes, the stream the decoded ones.
    stubStreamedFetch({
      chunks: [new Uint8Array(1000), new Uint8Array(1000), new Uint8Array(2000)],
      intervalMs: 1,
      close: true,
      contentLength: 2000,
    });
    const fractions: number[] = [];

    await loadCanvasKit(WASM_URL, (f) => fractions.push(f));

    expect(fractions).toEqual([0.5, 1, 1, 1]);
  });
});

describe('loadCanvasKit stall timer', () => {
  it('does not abort a download that keeps delivering bytes for longer than stallMs in total', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(1500);
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < 15; i++) chunks.push(bytes.subarray(i * 100, (i + 1) * 100));
    // 15 chunks 10 ms apart: about 150 ms in total, against a 100 ms stall bound.
    const network = stubStreamedFetch({ chunks, intervalMs: 10, close: true, contentLength: 1500 });
    const { binaries } = recordGlue();

    const kit = await loadCanvasKit(WASM_URL, undefined, { stallMs: 100, deadlineMs: 5000 });

    expect(kit as unknown).toBe(FAKE_KIT);
    expect(network.aborted()).toBe(false);
    expect(binaries).toEqual([bytes]);
  });

  it('aborts a download that stalls after its first chunk', async () => {
    const { loadCanvasKit } = await freshLoader();
    const network = stubStreamedFetch({
      chunks: [new Uint8Array(1000)],
      intervalMs: 1,
      close: false,
      contentLength: 4000,
    });
    const fractions: number[] = [];

    const kit = await loadCanvasKit(WASM_URL, (f) => fractions.push(f), {
      stallMs: 30,
      deadlineMs: 300,
    });

    // The first chunk arrived, so the abort came from the stall timer re-armed inside the body.
    expect(fractions[0]).toBe(0.25);
    expect(network.aborted()).toBe(true);
    // A cut download is not fatal: the glue is left to load the URL itself.
    expect(kit as unknown).toBe(FAKE_KIT);
  });
});

describe('loadCanvasKit without a blob: route', () => {
  it('reads the wasm from the filesystem when fetch is unavailable, and gives the glue the path', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(2048);
    const dir = await mkdtemp(join(tmpdir(), 'loader-test-'));
    const path = join(dir, 'canvaskit.wasm');
    await writeFile(path, bytes);
    const { located, binaries } = recordGlue();
    globalThis.fetch = undefined as unknown as typeof fetch;

    try {
      await loadCanvasKit(path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    // The Node-mode glue reads locateFile() with fs.readFileSync, so it must stay a path.
    expect(located).toEqual([path]);
    expect(binaries).toEqual([bytes]);
  });

  it('gives the glue the network URL and the downloaded bytes when URL.createObjectURL is missing', async () => {
    const { loadCanvasKit } = await freshLoader();
    const bytes = wasmPattern(4096);
    const network = stubNetwork(bytes);
    const { located, binaries } = recordGlue();
    const urlStatics = URL as { createObjectURL: unknown };
    const createObjectURL = urlStatics.createObjectURL;
    urlStatics.createObjectURL = undefined;

    try {
      await loadCanvasKit(WASM_URL);
    } finally {
      urlStatics.createObjectURL = createObjectURL;
    }

    expect(located).toEqual([WASM_URL]);
    expect(binaries).toEqual([bytes]);
    expect(network.hits()).toBe(1);
  });
});
