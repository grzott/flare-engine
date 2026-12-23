import { describe, expect, test } from 'bun:test';
import type { WebWindowLike } from '../src/index.js';
import { DeepLinkManager } from '../src/manager.js';
import { DeepLinkRouter } from '../src/router.js';
import { createMemorySource, createNativeSource, createWebSource } from '../src/sources.js';

describe('DeepLinkManager', () => {
  test('initial URL is matched on start', async () => {
    const router = new DeepLinkRouter().register('/bench/:id', 'bench');
    const src = createMemorySource('/bench/7');
    const mgr = new DeepLinkManager({ router, source: src });
    const matches: string[] = [];
    mgr.onMatch.add((m) => matches.push(m.scene));
    await mgr.start();
    expect(matches).toEqual(['bench']);
    expect(mgr.current?.params.id).toBe('7');
  });

  test('unmatched URLs emit onUnmatched', async () => {
    const router = new DeepLinkRouter().register('/known', 'known');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    const log: string[] = [];
    mgr.onUnmatched.add((u) => log.push(u));
    await mgr.start();
    src.push('/nope');
    expect(log).toEqual(['/nope']);
    expect(mgr.current).toBeNull();
  });

  test('stop removes the subscription', async () => {
    const router = new DeepLinkRouter().register('/a', 'a');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    let hits = 0;
    mgr.onMatch.add(() => hits++);
    await mgr.start();
    src.push('/a');
    mgr.stop();
    src.push('/a');
    expect(hits).toBe(1);
  });

  test('a second start() does not subscribe again', async () => {
    const router = new DeepLinkRouter().register('/a', 'a');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    let hits = 0;
    mgr.onMatch.add(() => hits++);
    await mgr.start();
    await mgr.start();
    src.push('/a');
    expect(hits).toBe(1);
  });

  test('start() after stop() subscribes again, once', async () => {
    const router = new DeepLinkRouter().register('/a', 'a');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    let hits = 0;
    mgr.onMatch.add(() => hits++);
    await mgr.start();
    mgr.stop();
    await mgr.start();
    src.push('/a');
    expect(hits).toBe(1);
  });

  test('an initial URL that matches no route emits onUnmatched', async () => {
    const router = new DeepLinkRouter().register('/known', 'known');
    const src = createMemorySource('/nope');
    const mgr = new DeepLinkManager({ router, source: src });
    const matched: string[] = [];
    const unmatched: string[] = [];
    mgr.onMatch.add((m) => matched.push(m.scene));
    mgr.onUnmatched.add((u) => unmatched.push(u));
    await mgr.start();
    expect(unmatched).toEqual(['/nope']);
    expect(matched).toEqual([]);
    expect(mgr.current).toBeNull();
  });

  test('handle() returns the match, or null for an unmatched URL', () => {
    const router = new DeepLinkRouter().register('/bench/:id', 'bench');
    const mgr = new DeepLinkManager({ router, source: createMemorySource() });
    expect(mgr.handle('/bench/7')).toEqual({
      scene: 'bench',
      params: { id: '7' },
      url: '/bench/7',
    });
    expect(mgr.handle('/nope')).toBeNull();
  });

  test('current keeps the last match after an unmatched URL', async () => {
    const router = new DeepLinkRouter().register('/a', 'a');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    const unmatched: string[] = [];
    mgr.onUnmatched.add((u) => unmatched.push(u));
    await mgr.start();
    src.push('/a');
    src.push('/nope');
    expect(unmatched).toEqual(['/nope']);
    expect(mgr.current?.scene).toBe('a');
  });
});

describe('DeepLinkManager.start() while the initial URL is still being read', () => {
  // A Linking fake whose getInitialURL settles only when the test says so, as the native call
  // does a few milliseconds after start().
  function makeSlowLinking() {
    const reads: Array<{ resolve: (url: string | null) => void; reject: (err: Error) => void }> =
      [];
    const handlers = new Set<(e: { url: string }) => void>();
    const linking = {
      getInitialURL() {
        return new Promise<string | null>((resolve, reject) => {
          reads.push({ resolve, reject });
        });
      },
      addEventListener(_type: 'url', handler: (e: { url: string }) => void) {
        handlers.add(handler);
        return { remove: () => handlers.delete(handler) };
      },
    };
    const emit = (url: string): void => {
      for (const h of [...handlers]) h({ url });
    };
    return { linking, reads, emit };
  }

  function makeManager(source: ConstructorParameters<typeof DeepLinkManager>[0]['source']) {
    const router = new DeepLinkRouter().register('/zone/:id', 'play');
    const mgr = new DeepLinkManager({ router, source });
    const matched: string[] = [];
    mgr.onMatch.add((m) => matched.push(m.url));
    return { mgr, matched };
  }

  test('stop() before the read settles drops the initial URL', async () => {
    const { linking, reads } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const started = mgr.start();
    mgr.stop();
    for (const read of reads) read.resolve('flare://zone/1');
    await started;
    expect(matched).toEqual([]);
    expect(mgr.current).toBeNull();
  });

  test('start(), stop(), start() handles the initial URL once', async () => {
    const { linking, reads } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const first = mgr.start();
    mgr.stop();
    const second = mgr.start();
    for (const read of reads) read.resolve('flare://zone/1');
    await Promise.all([first, second]);
    expect(matched).toEqual(['flare://zone/1']);
    expect(mgr.current?.params.id).toBe('1');
  });

  test('start(), stop(), start() handles the location of a web source once', async () => {
    const win = {
      location: { href: 'https://example.com/zone/1' },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const { mgr, matched } = makeManager(createWebSource(win));
    const first = mgr.start();
    mgr.stop();
    const second = mgr.start();
    await Promise.all([first, second]);
    expect(matched).toEqual(['https://example.com/zone/1']);
  });

  test('start(), stop(), start() still delivers the one-shot initial URL of a memory source', async () => {
    const { mgr, matched } = makeManager(createMemorySource('/zone/1'));
    const first = mgr.start();
    mgr.stop();
    const second = mgr.start();
    await Promise.all([first, second]);
    expect(matched).toEqual(['/zone/1']);
  });

  test('a link that arrives during the read wins over the initial URL', async () => {
    const { linking, reads, emit } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const started = mgr.start();
    emit('flare://zone/2');
    for (const read of reads) read.resolve('flare://zone/1');
    await started;
    expect(matched).toEqual(['flare://zone/2']);
    expect(mgr.current?.params.id).toBe('2');
  });

  test('a link the router does not match during the read leaves the initial URL to be handled', async () => {
    const { linking, reads, emit } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const unmatched: string[] = [];
    mgr.onUnmatched.add((u) => unmatched.push(u));
    const started = mgr.start();
    emit('flare://not-a-route');
    for (const read of reads) read.resolve('flare://zone/1');
    await started;
    expect(unmatched).toEqual(['flare://not-a-route']);
    expect(matched).toEqual(['flare://zone/1']);
    expect(mgr.current?.params.id).toBe('1');
  });

  test('a handle() call during the read does not drop the initial URL', async () => {
    const { linking, reads } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const started = mgr.start();
    mgr.handle('flare://zone/2');
    for (const read of reads) read.resolve('flare://zone/1');
    await started;
    expect(matched).toEqual(['flare://zone/2', 'flare://zone/1']);
    expect(mgr.current?.params.id).toBe('1');
  });

  test('a rejected read rejects start() and keeps the subscription', async () => {
    const { linking, reads, emit } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const started = mgr.start();
    for (const read of reads) read.reject(new Error('no initial url'));
    await expect(started).rejects.toThrow('no initial url');
    emit('flare://zone/3');
    expect(matched).toEqual(['flare://zone/3']);
  });

  test('a start() after the read has settled reads the initial URL again', async () => {
    const { linking, reads } = makeSlowLinking();
    const { mgr, matched } = makeManager(createNativeSource(linking));
    const first = mgr.start();
    reads[0]?.resolve('flare://zone/1');
    await first;
    mgr.stop();
    const second = mgr.start();
    expect(reads).toHaveLength(2);
    reads[1]?.resolve('flare://zone/1');
    await second;
    expect(matched).toEqual(['flare://zone/1', 'flare://zone/1']);
  });
});

describe('DeepLinkManager stopped while its source is delivering a URL', () => {
  // Two managers on one source; the first one's onMatch stops the second, or restarts it.
  function makePair(source: ConstructorParameters<typeof DeepLinkManager>[0]['source']) {
    const router = new DeepLinkRouter().register('/zone/:id', 'play');
    const first = new DeepLinkManager({ router, source });
    const second = new DeepLinkManager({ router, source });
    const log: string[] = [];
    second.onMatch.add((m) => log.push(`second:${m.url}`));
    return { first, second, log };
  }

  const win = (): WebWindowLike & { pop(): void } => {
    const popstate = new Set<() => void>();
    return {
      location: { href: 'https://example.com/' },
      addEventListener: (_type, listener) => {
        popstate.add(listener);
      },
      removeEventListener: (_type, listener) => {
        popstate.delete(listener);
      },
      pop() {
        for (const fn of [...popstate]) fn();
      },
    };
  };

  test('memory source: a manager stopped by an earlier handler of the same push stays silent', async () => {
    const src = createMemorySource();
    const { first, second, log } = makePair(src);
    first.onMatch.add(() => second.stop());
    await first.start();
    await second.start();
    src.push('/zone/1');
    expect(log).toEqual([]);
    expect(second.current).toBeNull();
  });

  test('web source: a manager stopped by an earlier handler of the same notify or popstate stays silent', async () => {
    const w = win();
    const src = createWebSource(w);
    const { first, second, log } = makePair(src);
    first.onMatch.add(() => second.stop());
    await first.start();
    await second.start();
    src.notify('https://example.com/zone/1');
    expect(log).toEqual([]);
    await second.start();
    w.location.href = 'https://example.com/zone/2';
    w.pop();
    expect(log).toEqual([]);
    expect(second.current).toBeNull();
  });

  test('a manager restarted by an earlier handler of the same push does not get that push', async () => {
    const src = createMemorySource();
    const { first, second, log } = makePair(src);
    let restarts = 0;
    first.onMatch.add(() => {
      if (restarts++ > 0) return;
      second.stop();
      void second.start();
    });
    await first.start();
    await second.start();
    src.push('/zone/1');
    await Promise.resolve();
    expect(log).toEqual([]);
    src.push('/zone/2');
    expect(log).toEqual(['second:/zone/2']);
  });
});

describe('createWebSource', () => {
  test('accepts a window typed as the exported WebWindowLike', () => {
    const popstate = new Set<() => void>();
    const win: WebWindowLike = {
      location: { href: '/typed' },
      addEventListener: (_type, listener) => {
        popstate.add(listener);
      },
      removeEventListener: (_type, listener) => {
        popstate.delete(listener);
      },
    };
    const src = createWebSource(win);
    expect(src.getInitialUrl()).toBe('/typed');
    const seen: string[] = [];
    const unsub = src.subscribe((u) => seen.push(u));
    win.location.href = '/after-pop';
    for (const fn of popstate) fn();
    src.notify('/manual');
    expect(seen).toEqual(['/after-pop', '/manual']);
    unsub();
    expect(popstate.size).toBe(0);
  });

  test('bridges popstate + location.href', () => {
    const listeners: Record<string, Array<() => void>> = {};
    const win = {
      location: { href: '/init' },
      addEventListener: (t: string, l: () => void) => {
        const bucket = listeners[t] ?? [];
        bucket.push(l);
        listeners[t] = bucket;
      },
      removeEventListener: (t: string, l: () => void) => {
        listeners[t] = (listeners[t] ?? []).filter((x) => x !== l);
      },
    };
    const src = createWebSource(win);
    expect(src.getInitialUrl()).toBe('/init');
    const seen: string[] = [];
    const unsub = src.subscribe((u) => seen.push(u));
    win.location.href = '/next';
    for (const fn of listeners.popstate ?? []) fn();
    expect(seen).toEqual(['/next']);
    src.notify('/manual');
    expect(seen).toEqual(['/next', '/manual']);
    unsub();
    expect(listeners.popstate?.length ?? 0).toBe(0);
  });

  // DOM-faithful window: addEventListener dedupes identical (type, listener)
  // pairs and removeEventListener drops the single registration, matching the
  // real browser (the mock above intentionally allows duplicates).
  function makeDomFaithfulWindow(initialHref: string) {
    const buckets = new Map<string, Set<() => void>>();
    const win = {
      location: { href: initialHref },
      addEventListener: (t: string, l: () => void) => {
        const bucket = buckets.get(t) ?? new Set<() => void>();
        bucket.add(l);
        buckets.set(t, bucket);
      },
      removeEventListener: (t: string, l: () => void) => {
        buckets.get(t)?.delete(l);
      },
    };
    const firePopstate = () => {
      for (const fn of [...(buckets.get('popstate') ?? [])]) fn();
    };
    return { win, firePopstate };
  }

  test('one unsubscribe keeps popstate live for the remaining subscriber', () => {
    const { win, firePopstate } = makeDomFaithfulWindow('/init');
    const src = createWebSource(win);
    const a: string[] = [];
    const b: string[] = [];
    const unsubA = src.subscribe((u) => a.push(u));
    src.subscribe((u) => b.push(u));

    win.location.href = '/one';
    firePopstate();
    expect(a).toEqual(['/one']);
    expect(b).toEqual(['/one']);

    unsubA();
    win.location.href = '/two';
    firePopstate();
    // A stopped; B must keep receiving (the shared-listener bug dropped B too).
    expect(a).toEqual(['/one']);
    expect(b).toEqual(['/one', '/two']);
  });

  test('a subscribe during popstate dispatch does not receive that dispatch', () => {
    const { win, firePopstate } = makeDomFaithfulWindow('/init');
    const src = createWebSource(win);
    const seen: string[] = [];
    let addedLate = false;
    src.subscribe((u) => {
      seen.push(`early:${u}`);
      if (!addedLate) {
        addedLate = true;
        src.subscribe((u2) => seen.push(`late:${u2}`));
      }
    });

    win.location.href = '/x';
    firePopstate();
    // late handler was added mid-dispatch — it must not see '/x'.
    expect(seen).toEqual(['early:/x']);

    win.location.href = '/y';
    firePopstate();
    expect(seen).toEqual(['early:/x', 'early:/y', 'late:/y']);
  });
});

describe('createMemorySource', () => {
  test('a subscribe during push does not receive that push', () => {
    const src = createMemorySource();
    const seen: string[] = [];
    let addedLate = false;
    src.subscribe((u) => {
      seen.push(`early:${u}`);
      if (!addedLate) {
        addedLate = true;
        src.subscribe((u2) => seen.push(`late:${u2}`));
      }
    });

    src.push('/x');
    expect(seen).toEqual(['early:/x']);

    src.push('/y');
    expect(seen).toEqual(['early:/x', 'early:/y', 'late:/y']);
  });

  test('a manager restarted inside onMatch is not called again for the same push', async () => {
    const router = new DeepLinkRouter().register('/a', 'a');
    const src = createMemorySource();
    const mgr = new DeepLinkManager({ router, source: src });
    let hits = 0;
    mgr.onMatch.add(() => {
      hits++;
      if (hits < 10) {
        mgr.stop();
        void mgr.start();
      }
    });
    await mgr.start();
    src.push('/a');
    expect(hits).toBe(1);
  });
});

describe('createNativeSource', () => {
  test('wires RN Linking-like object', async () => {
    const capture: { handler: ((e: { url: string }) => void) | null } = { handler: null };
    let removed = false;
    const linking = {
      async getInitialURL() {
        return 'flare://home';
      },
      addEventListener(_t: 'url', h: (e: { url: string }) => void) {
        capture.handler = h;
        return {
          remove() {
            removed = true;
          },
        };
      },
    };
    const src = createNativeSource(linking);
    expect(await src.getInitialUrl()).toBe('flare://home');
    const seen: string[] = [];
    const unsub = src.subscribe((u) => seen.push(u));
    capture.handler?.({ url: '/new' });
    expect(seen).toEqual(['/new']);
    unsub();
    expect(removed).toBe(true);
  });
});
