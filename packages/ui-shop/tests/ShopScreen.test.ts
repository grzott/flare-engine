import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { EntitlementStore, IAPProvider, Product, PurchaseResult } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

const effects: Array<() => (() => void) | undefined> = [];

let stateQueue: unknown[] = [];
let stateIdx = 0;
const setters: Array<{ mock: { calls: unknown[][] } }> = [];
// Persistent ref store keyed by call order — real useRef survives re-renders, so a
// re-render (e.g. provider swap) must see the SAME ref. A fresh {current} each render
// would silently mask a persisting-ref bug like ShopScreen's old `fetched` guard.
const refStore: Array<{ current: unknown }> = [];
let refIdx = 0;

mock.module('react', () => ({
  useState: (init: unknown) => {
    const i = stateIdx++;
    const v = i < stateQueue.length ? stateQueue[i] : init;
    const setter = mock((_: unknown) => {});
    setters[i] = setter;
    return [v, setter];
  },
  useEffect: (fn: () => (() => void) | undefined) => {
    effects.push(fn);
  },
  useRef: (init: unknown) => {
    const i = refIdx++;
    if (refStore[i] === undefined) refStore[i] = { current: init };
    return refStore[i];
  },
  useContext: () => null,
  createContext: () => ({ Provider: 'Provider', Consumer: 'Consumer' }),
  Fragment: 'Fragment',
}));

const jsxLog: Array<{ type: unknown; props: Record<string, unknown> }> = [];
const record = (type: unknown, props: Record<string, unknown>) => {
  jsxLog.push({ type, props });
  return null;
};
mock.module('react/jsx-runtime', () => ({ jsx: record, jsxs: record, Fragment: 'Fragment' }));
mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: record, Fragment: 'Fragment' }));

mock.module('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s },
  PixelRatio: { get: () => 1 },
}));

const getProductsMock = mock(async (_ids: readonly string[]) => [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
  { id: 'game.cosmetic', title: 'Cosmetic', priceDisplay: '$0.99' },
]);
const purchaseMock = mock(
  async (id: string): Promise<PurchaseResult> => ({
    status: 'purchased',
    transaction: { id: 'tx1', productId: id, purchasedAt: 1 },
  }),
);

const fakeProvider: IAPProvider = {
  getProducts: getProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
  async restore() {
    return [];
  },
  onTransaction() {
    return () => {};
  },
};

// A second, distinct provider to simulate a Noop→concrete swap.
const secondGetProductsMock = mock(async (_ids: readonly string[]) => [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
]);
const secondProvider: IAPProvider = {
  getProducts: secondGetProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
  async restore() {
    return [];
  },
  onTransaction() {
    return () => {};
  },
};

// A provider whose fetch rejects, to exercise the onError latest-ref path.
const failGetProductsMock = mock(async (_ids: readonly string[]): Promise<never> => {
  throw new Error('fetch failed');
});
const failingProvider: IAPProvider = {
  getProducts: failGetProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
  async restore() {
    return [];
  },
  onTransaction() {
    return () => {};
  },
};

// Swappable so a test can change the provider identity between renders.
let currentProvider: IAPProvider = fakeProvider;

mock.module('@flare-engine/iap', () => ({
  useIAP: () => currentProvider,
  IAPContext: { Provider: 'Provider' },
  createProductCatalog,
  createEntitlementStore,
}));

mock.module('@flare-engine/ui', () => ({
  Panel: 'Panel',
  Label: 'Label',
  Button: 'Button',
  Modal: 'Modal',
}));

const { ShopScreen } = await import('../src/ShopScreen.js');

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game'] },
  { productId: 'game.cosmetic', grants: ['palette.alt'] },
]);

const strings = {
  headingKey: 'shop.heading',
  emptyKey: 'shop.empty',
  loadingKey: 'shop.loading',
  errorKey: 'shop.error',
  ownedSectionKey: 'shop.owned',
  availableSectionKey: 'shop.available',
};

const copy = {
  'game.full': {
    titleKey: 't.full',
    descriptionKey: 'd.full',
    ctaKey: 'cta.full',
    ownedLabelKey: 'owned.full',
  },
  'game.cosmetic': {
    titleKey: 't.cos',
    descriptionKey: 'd.cos',
    ctaKey: 'cta.cos',
    ownedLabelKey: 'owned.cos',
  },
};

const localize = (k: string) => k;

const fakeProducts = [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
  { id: 'game.cosmetic', title: 'Cosmetic', priceDisplay: '$0.99' },
];

const realProducts: readonly Product[] = [
  { id: 'game.full', title: 'Full Game', description: 'Everything', priceDisplay: '$4.99' },
];

/** A promise settled by hand, for a fetch still in flight when the screen moves on. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
} {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** `fakeProvider` with its product fetch replaced; a new identity on every call. */
function providerFetching(getProducts: IAPProvider['getProducts']): IAPProvider {
  return { ...fakeProvider, getProducts };
}

/** One macrotask: every promise reaction queued so far has run. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Presses the rendered Button carrying `label`. */
function pressBuy(label: string): void {
  const button = jsxLog.find((e) => e.type === 'Button' && e.props.label === label);
  if (button === undefined) throw new Error(`no Button labelled ${label} was rendered`);
  (button.props.onPress as () => void)();
}

describe('ShopScreen', () => {
  beforeEach(() => {
    stateQueue = [];
    stateIdx = 0;
    refStore.length = 0;
    refIdx = 0;
    jsxLog.length = 0;
    effects.length = 0;
    setters.length = 0;
    getProductsMock.mockClear();
    secondGetProductsMock.mockClear();
    failGetProductsMock.mockClear();
    purchaseMock.mockClear();
    currentProvider = fakeProvider;
  });

  test('calls provider.getProducts exactly once on mount', async () => {
    const store = createEntitlementStore(catalog);
    stateIdx = 0;
    jsxLog.length = 0;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    for (const eff of effects) eff();

    await Promise.resolve();
    await Promise.resolve();

    expect(getProductsMock).toHaveBeenCalledTimes(1);
    expect(getProductsMock).toHaveBeenCalledWith(['game.full', 'game.cosmetic']);
  });

  test('swapping the IAP provider refetches products and resets to loading', async () => {
    const store = createEntitlementStore(catalog);

    // First mount with provider #1 → fetch A. effects[0] is the fetch effect.
    currentProvider = fakeProvider;
    stateIdx = 0;
    refIdx = 0;
    effects.length = 0;
    setters.length = 0;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    const cleanup1 = effects[0]?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(getProductsMock).toHaveBeenCalledTimes(1);
    expect(secondGetProductsMock).not.toHaveBeenCalled();

    // Provider identity changes → re-render (refs persist) + run the new fetch effect.
    if (typeof cleanup1 === 'function') cleanup1();
    currentProvider = secondProvider;
    stateIdx = 0;
    refIdx = 0;
    effects.length = 0;
    setters.length = 0;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    effects[0]?.();
    await Promise.resolve();
    await Promise.resolve();

    // Refetched from the new provider, and reset products (setter #0) to null first.
    expect(secondGetProductsMock).toHaveBeenCalledTimes(1);
    expect(getProductsMock).toHaveBeenCalledTimes(1); // provider #1 not called again
    expect(setters[0]?.mock.calls[0]?.[0]).toBe(null);
  });

  test('a resolved fetch stores the products after the loading reset', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    const fetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => fetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    effects[0]?.();

    expect(setters[0]?.mock.calls).toEqual([[null]]);
    expect(setters[1]?.mock.calls).toEqual([[null]]);

    fetch.resolve(realProducts);
    await flush();

    expect(setters[0]?.mock.calls).toEqual([[null], [realProducts]]);
    expect(setters[1]?.mock.calls).toEqual([[null]]);
    expect(onErrorSpy).not.toHaveBeenCalled();
  });

  test('a stale in-flight response from the previous provider is dropped after a swap', async () => {
    const store = createEntitlementStore(catalog);

    // Mount with a slow provider whose fetch is still pending when the provider changes.
    const slowFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => slowFetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    const cleanup1 = effects[0]?.();
    const firstSetProducts = setters[0];

    // Provider identity changes → cleanup of the old effect, re-render, new fetch resolves.
    if (typeof cleanup1 === 'function') cleanup1();
    const fastFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => fastFetch.promise);
    stateIdx = 0;
    refIdx = 0;
    effects.length = 0;
    setters.length = 0;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    effects[0]?.();
    fastFetch.resolve(realProducts);
    await flush();

    // The slow response lands last; without the cancelled guard it would overwrite the real one.
    slowFetch.resolve([]);
    await flush();

    expect(firstSetProducts?.mock.calls).toEqual([[null]]);
    expect(setters[0]?.mock.calls).toEqual([[null], [realProducts]]);
  });

  test('a stale in-flight rejection is dropped: no load error, no onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    const slowFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => slowFetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    const cleanup = effects[0]?.();

    if (typeof cleanup === 'function') cleanup();
    slowFetch.reject(new Error('too late'));
    await flush();

    expect(setters[1]?.mock.calls).toEqual([[null]]);
    expect(onErrorSpy).not.toHaveBeenCalled();
  });

  test('fetch failure reaches the onError of the latest render, not the one the effect ran in', async () => {
    const store = createEntitlementStore(catalog);
    const firstOnError = mock((_e: Error) => {});
    const latestOnError = mock((_e: Error) => {});
    const fetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => fetch.promise);

    ShopScreen({
      catalog,
      entitlementStore: store,
      copy,
      strings,
      localize,
      onError: firstOnError,
    });
    effects[0]?.();
    const setLoadError = setters[1];

    // Parent re-renders with a new inline callback. Catalog and provider are unchanged, so
    // the fetch effect does not re-run: the pending fetch still belongs to the first render.
    stateIdx = 0;
    refIdx = 0;
    effects.length = 0;
    ShopScreen({
      catalog,
      entitlementStore: store,
      copy,
      strings,
      localize,
      onError: latestOnError,
    });

    const failure = new Error('fetch failed');
    fetch.reject(failure);
    await flush();

    expect(latestOnError.mock.calls).toEqual([[failure]]);
    expect(firstOnError).not.toHaveBeenCalled();
    expect(setLoadError?.mock.calls).toEqual([[null], [failure]]);
  });

  test('a non-Error fetch rejection is wrapped in an Error for setLoadError and onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    currentProvider = providerFetching(() => Promise.reject('offline'));
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    effects[0]?.();
    await flush();

    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    const reported = onErrorSpy.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('offline');
    expect(setters[1]?.mock.calls[1]?.[0]).toBe(reported);
  });

  test('a rejecting provider surfaces its error through onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    currentProvider = failingProvider;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    effects[0]?.();
    await flush();

    expect(failGetProductsMock).toHaveBeenCalledTimes(1);
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(onErrorSpy.mock.calls[0]?.[0]?.message).toBe('fetch failed');
  });

  test('load error renders only the danger error Label', () => {
    const store = createEntitlementStore(catalog);
    stateQueue = [fakeProducts, new Error('fetch failed'), null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([['danger', 'shop.error']]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('products=null renders only the muted loading Label', () => {
    const store = createEntitlementStore(catalog);
    stateQueue = [null, null, null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([
      ['muted', 'shop.loading'],
    ]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('an empty product list renders only the muted empty Label', () => {
    const store = createEntitlementStore(catalog);
    stateQueue = [[], null, null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([['muted', 'shop.empty']]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('owned product gets disabled ghost Button; available product gets primary Button', () => {
    const store = createEntitlementStore(catalog, { initial: ['full_game'] });

    stateQueue = [fakeProducts, null, null, 0];
    stateIdx = 0;
    jsxLog.length = 0;

    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    const ownedBtns = buttons.filter((e) => e.props.disabled === true);
    const availBtns = buttons.filter(
      (e) => e.props.variant === 'primary' && e.props.disabled !== true,
    );

    expect(ownedBtns).toHaveLength(1);
    expect(availBtns).toHaveLength(1);
    expect(ownedBtns[0]?.props.label).toBe('owned.full');
    expect(ownedBtns[0]?.props.variant).toBe('ghost');
    expect(availBtns[0]?.props.label).toBe('cta.cos');
  });

  test('CTA onPress: purchase → grantProduct on purchased status', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };

    stateQueue = [fakeProducts, null, null, 0];
    stateIdx = 0;
    jsxLog.length = 0;

    ShopScreen({ catalog, entitlementStore: patchedStore, copy, strings, localize });

    const cosBtn = jsxLog.find((e) => e.type === 'Button' && e.props.label === 'cta.cos');
    expect(typeof cosBtn?.props.onPress).toBe('function');

    (cosBtn!.props.onPress as () => void)();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(purchaseMock).toHaveBeenCalledWith('game.cosmetic');
    expect(grantSpy).toHaveBeenCalledWith('game.cosmetic');
    expect(store.isEntitled('palette.alt')).toBe(true);
  });

  test('a purchased result is passed to onPurchase with the product id', async () => {
    const store = createEntitlementStore(catalog);
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onPurchase, onError });

    pressBuy('cta.cos');
    await flush();

    expect(onPurchase.mock.calls).toEqual([
      [
        'game.cosmetic',
        {
          status: 'purchased',
          transaction: { id: 'tx1', productId: 'game.cosmetic', purchasedAt: 1 },
        },
      ],
    ]);
    expect(onError).not.toHaveBeenCalled();
    // setters[2] is setInFlight: set to the product for the attempt, then cleared.
    expect(setters[2]?.mock.calls).toEqual([['game.cosmetic'], [null]]);
  });

  test('a cancelled purchase grants nothing and still reports the result to onPurchase', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    purchaseMock.mockImplementationOnce(async () => ({ status: 'cancelled' }));
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({
      catalog,
      entitlementStore: patchedStore,
      copy,
      strings,
      localize,
      onPurchase,
      onError,
    });

    pressBuy('cta.cos');
    await flush();

    expect(purchaseMock.mock.calls).toEqual([['game.cosmetic']]);
    expect(grantSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('palette.alt')).toBe(false);
    expect(onPurchase.mock.calls).toEqual([['game.cosmetic', { status: 'cancelled' }]]);
    expect(onError).not.toHaveBeenCalled();
    expect(setters[2]?.mock.calls).toEqual([['game.cosmetic'], [null]]);
  });

  test('a failed purchase grants nothing and reports the failed result to onPurchase', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const declined = new Error('card declined');
    purchaseMock.mockImplementationOnce(async () => ({ status: 'failed', error: declined }));
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({ catalog, entitlementStore: patchedStore, copy, strings, localize, onPurchase });

    pressBuy('cta.full');
    await flush();

    expect(purchaseMock.mock.calls).toEqual([['game.full']]);
    expect(grantSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('full_game')).toBe(false);
    expect(onPurchase).toHaveBeenCalledTimes(1);
    expect(onPurchase.mock.calls[0]?.[0]).toBe('game.full');
    expect(onPurchase.mock.calls[0]?.[1]?.status).toBe('failed');
    expect(onPurchase.mock.calls[0]?.[1]?.error).toBe(declined);
  });

  test('a rejecting purchase reaches onError, grants nothing and clears the in-flight product', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    const offline = new Error('offline');
    purchaseMock.mockImplementationOnce(async () => {
      throw offline;
    });
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({
      catalog,
      entitlementStore: patchedStore,
      copy,
      strings,
      localize,
      onPurchase,
      onError,
    });

    pressBuy('cta.cos');
    await flush();

    expect(onError.mock.calls).toEqual([[offline]]);
    expect(onPurchase).not.toHaveBeenCalled();
    expect(grantSpy).not.toHaveBeenCalled();
    expect(setters[2]?.mock.calls).toEqual([['game.cosmetic'], [null]]);
  });

  test('a non-Error purchase rejection is wrapped in an Error for onError', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    purchaseMock.mockImplementationOnce(() => Promise.reject('boom'));
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError });

    pressBuy('cta.cos');
    await flush();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0]?.[0]?.message).toBe('boom');
  });

  test('the in-flight product Button is disabled with the loading label; the other stays live', () => {
    const store = createEntitlementStore(catalog);
    stateQueue = [fakeProducts, null, 'game.cosmetic', 0];
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    expect(buttons.map((e) => [e.props.label, e.props.disabled])).toEqual([
      ['cta.full', false],
      ['shop.loading', true],
    ]);
  });

  test('products without copy fall back to the store title and price', () => {
    const store = createEntitlementStore(catalog, { initial: ['full_game'] });
    stateQueue = [fakeProducts, null, null, 0];
    ShopScreen({ catalog, entitlementStore: store, copy: {}, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label').map((e) => e.props.children);
    expect(labels).toContain('Full Game');
    expect(labels).toContain('Cosmetic');
    expect(labels).not.toContain('d.full');
    expect(labels).not.toContain('d.cos');

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    const byVariant = (variant: string) => buttons.filter((e) => e.props.variant === variant);
    // Owned (ghost) falls back to the owned-section string, available (primary) to the price.
    expect(byVariant('ghost').map((e) => e.props.label)).toEqual(['shop.owned']);
    expect(byVariant('primary').map((e) => e.props.label)).toEqual(['$0.99']);
  });

  test('entitlementStore.onChange subscription triggers entitlementTick setter', () => {
    const store = createEntitlementStore(catalog);
    stateIdx = 0;
    jsxLog.length = 0;

    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    // effects[1] is the onChange subscription effect
    const cleanup = effects[1]?.();

    store.grantProduct('game.full');

    expect(setters[3]?.mock.calls).toHaveLength(1);

    if (typeof cleanup === 'function') cleanup();
  });
});
