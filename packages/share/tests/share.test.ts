import { describe, expect, test } from 'bun:test';
import type { FileCtorLike, NativeShareLike, WebNavigatorLike } from '../src/index.js';
import {
  createNativeShareTransport,
  createWebClipboardTransport,
  createWebShareTransport,
  ShareManager,
} from '../src/share.js';

describe('createWebShareTransport', () => {
  test('accepts a navigator typed as the exported WebNavigatorLike plus a FileCtorLike', async () => {
    const shared: { title?: string; text?: string; url?: string; files?: File[] }[] = [];
    const nav: WebNavigatorLike = {
      share: async (data) => {
        shared.push(data);
      },
      canShare: () => true,
    };
    const fileCtor: FileCtorLike = File;
    const t = createWebShareTransport(nav, fileCtor);
    const shot = {
      bytes: new Uint8Array([1, 2]),
      base64: '',
      format: 'png' as const,
      width: 1,
      height: 1,
    };
    expect(t.canShare({ screenshot: shot })).toBe(true);
    const res = await t.share({ title: 't', url: 'u', screenshot: shot });
    expect(res).toEqual({ dispatched: true, via: 'web-share' });
    expect(shared.length).toBe(1);
    expect(shared[0]?.title).toBe('t');
    expect(shared[0]?.url).toBe('u');
    expect(shared[0]?.files?.[0]?.name).toBe('screenshot.png');
    expect(shared[0]?.files?.[0]?.type).toBe('image/png');
  });

  test('reports canShare when navigator.share exists and no screenshot', () => {
    const t = createWebShareTransport({ share: async () => {} });
    expect(t.canShare({ url: 'https://x' })).toBe(true);
  });

  test('declines when navigator.share is missing', () => {
    const t = createWebShareTransport({});
    expect(t.canShare({ url: 'https://x' })).toBe(false);
  });

  test('shares payload via navigator.share', async () => {
    let captured: unknown;
    const nav = {
      share: async (data: unknown) => {
        captured = data;
      },
    };
    const t = createWebShareTransport(nav);
    const res = await t.share({ title: 't', message: 'm', url: 'u' });
    expect(res.dispatched).toBe(true);
    expect(res.via).toBe('web-share');
    expect(captured).toEqual({ title: 't', text: 'm', url: 'u' });
  });

  test('canShare derives the file extension from the screenshot format', () => {
    let capturedName: string | undefined;
    const nav = {
      share: async () => {},
      canShare: (data: { files?: File[] }) => {
        capturedName = data.files?.[0]?.name;
        return true;
      },
    };
    const t = createWebShareTransport(nav, File);
    const shot = {
      bytes: new Uint8Array([1]),
      base64: '',
      format: 'jpeg' as const,
      width: 1,
      height: 1,
    };
    expect(t.canShare({ screenshot: shot })).toBe(true);
    expect(capturedName).toBe('screenshot.jpeg'); // old code hardcoded 'screenshot.png'
  });

  const shot = {
    bytes: new Uint8Array([1]),
    base64: '',
    format: 'png' as const,
    width: 1,
    height: 1,
  };

  // Navigator with a working `share`, plus `canShare` answering `verdict` when one is given.
  function nav(verdict?: boolean): { nav: WebNavigatorLike; canShareCalls: number } {
    const state: { nav: WebNavigatorLike; canShareCalls: number } = {
      nav: { share: async () => {} },
      canShareCalls: 0,
    };
    if (verdict !== undefined) {
      state.nav.canShare = () => {
        state.canShareCalls++;
        return verdict;
      };
    }
    return state;
  }

  test('declines a screenshot when no File constructor was supplied', () => {
    const n = nav(true);
    const t = createWebShareTransport(n.nav);
    expect(t.canShare({ screenshot: shot })).toBe(false);
    expect(n.canShareCalls).toBe(0);
  });

  test('declines a screenshot when navigator.canShare is missing', () => {
    const t = createWebShareTransport(nav().nav, File);
    expect(t.canShare({ screenshot: shot })).toBe(false);
  });

  test('declines a screenshot when the File constructor throws', () => {
    class ThrowingFile extends File {
      constructor(parts: BlobPart[], name: string) {
        super(parts, name);
        throw new Error('File is unavailable');
      }
    }
    const n = nav(true);
    const t = createWebShareTransport(n.nav, ThrowingFile);
    expect(t.canShare({ screenshot: shot })).toBe(false);
    expect(n.canShareCalls).toBe(0);
  });

  test('declines a screenshot when navigator.canShare rejects the file', () => {
    const n = nav(false);
    const t = createWebShareTransport(n.nav, File);
    expect(t.canShare({ screenshot: shot })).toBe(false);
    expect(n.canShareCalls).toBe(1);
  });

  test('share() without navigator.share reports undispatched', async () => {
    const t = createWebShareTransport({});
    expect(await t.share({ url: 'https://x' })).toEqual({ dispatched: false, via: 'web-share' });
  });
});

describe('createWebClipboardTransport', () => {
  test('accepts a navigator typed as the exported WebNavigatorLike', async () => {
    const written: string[] = [];
    const nav: WebNavigatorLike = {
      clipboard: {
        async writeText(text) {
          written.push(text);
        },
      },
    };
    const t = createWebClipboardTransport(nav);
    expect(t.canShare({ message: 'hi' })).toBe(true);
    const res = await t.share({ message: 'hi', url: 'https://f' });
    expect(res).toEqual({ dispatched: true, via: 'web-clipboard' });
    expect(written).toEqual(['hi https://f']);
  });

  test('copies message + url', async () => {
    let written: string | null = null;
    const t = createWebClipboardTransport({
      clipboard: {
        async writeText(v: string) {
          written = v;
        },
      },
    });
    const res = await t.share({ message: 'score!', url: 'https://f' });
    expect(res.dispatched).toBe(true);
    expect(written!).toBe('score! https://f');
  });

  test('declines when clipboard missing', () => {
    const t = createWebClipboardTransport({});
    expect(t.canShare({ url: 'x' })).toBe(false);
  });

  function recordingClipboard(): { nav: WebNavigatorLike; written: string[] } {
    const written: string[] = [];
    return {
      nav: {
        clipboard: {
          async writeText(text) {
            written.push(text);
          },
        },
      },
      written,
    };
  }

  test('declines a payload with neither message nor url', () => {
    const t = createWebClipboardTransport(recordingClipboard().nav);
    expect(t.canShare({ title: 't' })).toBe(false);
  });

  test('an empty url does not hide a message it can copy', async () => {
    const { nav, written } = recordingClipboard();
    const t = createWebClipboardTransport(nav);
    expect(t.canShare({ url: '', message: 'hi' })).toBe(true);
    const viaManager = await new ShareManager().register(t).share({ url: '', message: 'hi' });
    expect(viaManager).toEqual({ dispatched: true, via: 'web-clipboard' });
    expect(written).toEqual(['hi']);
  });

  test('declines a payload whose message and url are both empty', () => {
    const t = createWebClipboardTransport(recordingClipboard().nav);
    expect(t.canShare({ url: '', message: '' })).toBe(false);
    expect(t.canShare({ url: '' })).toBe(false);
  });

  test('share() with neither message nor url writes nothing and reports undispatched', async () => {
    const { nav, written } = recordingClipboard();
    const t = createWebClipboardTransport(nav);
    expect(await t.share({ title: 't' })).toEqual({ dispatched: false, via: 'web-clipboard' });
    expect(written).toEqual([]);
  });

  test('share() without a clipboard reports undispatched', async () => {
    const t = createWebClipboardTransport({});
    expect(await t.share({ message: 'hi' })).toEqual({ dispatched: false, via: 'web-clipboard' });
  });
});

describe('createNativeShareTransport', () => {
  test('forwards to RN Share and reports dispatched on non-dismissed action', async () => {
    const t = createNativeShareTransport({
      async share() {
        return { action: 'sharedAction' };
      },
    });
    const res = await t.share({ title: 'x' });
    expect(res.dispatched).toBe(true);
    expect(res.via).toBe('native');
  });

  test('reports undispatched on the real RN dismissedAction (iOS cancel)', async () => {
    // RN returns Share.dismissedAction === 'dismissedAction' on iOS cancel,
    // never a bare 'dismissed' — the old `!== 'dismissed'` check misreported
    // this as dispatched:true.
    const t = createNativeShareTransport({
      async share() {
        return { action: 'dismissedAction' };
      },
    });
    const res = await t.share({ title: 'x' });
    expect(res.dispatched).toBe(false);
  });

  type NativeContent = { title?: string; message?: string; url?: string };

  function recordingNative(): {
    received: NativeContent[];
    t: ReturnType<typeof createNativeShareTransport>;
  } {
    const received: NativeContent[] = [];
    const t = createNativeShareTransport({
      async share(content) {
        received.push(content);
        return { action: 'sharedAction' };
      },
    });
    return { received, t };
  }

  const pngShot = {
    bytes: new Uint8Array([1, 2, 3]),
    base64: 'AQID',
    format: 'png' as const,
    width: 1,
    height: 1,
  };

  test('passes a png screenshot as a data URL when url is unset', async () => {
    const { received, t } = recordingNative();
    const res = await t.share({ message: 'm', screenshot: pngShot });
    expect(res).toEqual({ dispatched: true, via: 'native' });
    expect(received).toEqual([{ message: 'm', url: 'data:image/png;base64,AQID' }]);
  });

  test('derives the data URL mime type from the screenshot format (jpeg)', async () => {
    const { received, t } = recordingNative();
    await t.share({ message: 'm', screenshot: { ...pngShot, format: 'jpeg' } });
    expect(received).toEqual([{ message: 'm', url: 'data:image/jpeg;base64,AQID' }]);
  });

  test('an explicit url takes precedence over the screenshot', async () => {
    const { received, t } = recordingNative();
    await t.share({ title: 't', message: 'm', url: 'https://f', screenshot: pngShot });
    expect(received).toEqual([{ title: 't', message: 'm', url: 'https://f' }]);
  });

  test('a text-only payload is forwarded unchanged, with no url key invented', async () => {
    const { received, t } = recordingNative();
    await t.share({ title: 't', message: 'm', url: 'https://f' });
    await t.share({ message: 'm' });
    expect(received).toEqual([{ title: 't', message: 'm', url: 'https://f' }, { message: 'm' }]);
    expect('url' in (received[1] as NativeContent)).toBe(false);
  });

  test('a module that resolves with nothing, as react-native-web does, reports dispatched', async () => {
    // react-native-web's Share.share returns navigator.share()'s promise: undefined once shared,
    // a rejection on cancel. An app passes it typed as RN's Share, hence the cast.
    const rnwShare = { share: async () => undefined } as unknown as NativeShareLike;
    const t = createNativeShareTransport(rnwShare);
    expect(await t.share({ message: 'hi' })).toEqual({ dispatched: true, via: 'native' });
  });

  test('a result without an action still reports undispatched', async () => {
    const t = createNativeShareTransport({
      async share() {
        return {};
      },
    });
    expect((await t.share({ message: 'hi' })).dispatched).toBe(false);
  });

  test('canShare needs a message, a url or a screenshot, as RN Share does', () => {
    const { t } = recordingNative();
    expect(t.canShare({ title: 'x' })).toBe(false);
    expect(t.canShare({})).toBe(false);
    expect(t.canShare({ title: 'x', message: 'm' })).toBe(true);
    expect(t.canShare({ url: 'https://f' })).toBe(true);
    expect(t.canShare({ screenshot: pngShot })).toBe(true);
  });

  test('the manager does not hand a title-only payload to the native transport', async () => {
    const { received, t } = recordingNative();
    const res = await new ShareManager().register(t).share({ title: 'x' });
    expect(res).toEqual({ dispatched: false, via: 'noop' });
    expect(received).toEqual([]);
  });

  test('a screenshot-only payload satisfies RN Share\'s "URL or message" invariant', async () => {
    const { received, t } = recordingNative();
    await t.share({ screenshot: pngShot });
    expect(received.length).toBe(1);
    const content = received[0] as NativeContent;
    expect(typeof content.url).toBe('string');
    expect(content.url?.startsWith('data:image/png;base64,')).toBe(true);
    expect(content.message).toBeUndefined();
  });
});

describe('ShareManager', () => {
  test('picks the first capable transport', async () => {
    const log: string[] = [];
    const mgr = new ShareManager()
      .register({
        name: 'web-share',
        canShare: () => false,
        share: async () => {
          log.push('A');
          return { dispatched: false, via: 'web-share' };
        },
      })
      .register({
        name: 'web-clipboard',
        canShare: () => true,
        share: async () => {
          log.push('B');
          return { dispatched: true, via: 'web-clipboard' };
        },
      });
    const res = await mgr.share({ url: 'x' });
    expect(log).toEqual(['B']);
    expect(res.via).toBe('web-clipboard');
  });

  test('returns noop when nothing can handle it', async () => {
    const mgr = new ShareManager();
    const res = await mgr.share({});
    expect(res.via).toBe('noop');
    expect(res.dispatched).toBe(false);
  });

  test('a rejection from the chosen transport propagates, with no fallback to the next one', async () => {
    const log: string[] = [];
    const mgr = new ShareManager()
      .register({
        name: 'web-share',
        canShare: () => true,
        share: async () => {
          log.push('A');
          throw new Error('share denied');
        },
      })
      .register({
        name: 'web-clipboard',
        canShare: () => true,
        share: async () => {
          log.push('B');
          return { dispatched: true, via: 'web-clipboard' };
        },
      });
    await expect(mgr.share({ url: 'x' })).rejects.toThrow('share denied');
    expect(log).toEqual(['A']);
  });
});
