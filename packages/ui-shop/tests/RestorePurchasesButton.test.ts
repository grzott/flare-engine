import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { EntitlementStore, IAPProvider, PurchaseResult } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

// useState call order in RestorePurchasesButton.
const RESTORING = 0;
const BANNER = 1;
const BANNER_ERROR = 2;

let stateQueue: unknown[] = [];
let stateIdx = 0;
const setters: Array<{ mock: { calls: unknown[][] } }> = [];

mock.module('react', () => ({
  useState: (init: unknown) => {
    const i = stateIdx++;
    const v = i < stateQueue.length ? stateQueue[i] : init;
    const setter = mock((_: unknown) => {});
    setters[i] = setter;
    return [v, setter];
  },
  useEffect: () => {},
  useRef: (init: unknown) => ({ current: init }),
  useContext: () => null,
  createContext: () => ({ Provider: 'Provider' }),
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

function providerRestoring(restore: IAPProvider['restore']): IAPProvider {
  return {
    async getProducts() {
      return [];
    },
    async purchase(): Promise<PurchaseResult> {
      return { status: 'cancelled' };
    },
    restore,
    onTransaction() {
      return () => {};
    },
  };
}

let activeProvider: IAPProvider = providerRestoring(async () => []);

mock.module('@flare-engine/iap', () => ({
  useIAP: () => activeProvider,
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

const { RestorePurchasesButton } = await import('../src/RestorePurchasesButton.js');

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game'] },
  { productId: 'game.cosmetic', grants: ['palette.alt'] },
  { productId: 'game.pass', grants: ['season_pass'] },
]);

const strings = {
  ctaKey: 'restore.cta',
  loadingKey: 'restore.loading',
  successKey: 'restore.success',
  emptyKey: 'restore.empty',
  errorKey: 'restore.error',
};

const localize = (k: string) => k;

type Callbacks = {
  onComplete?: (results: readonly PurchaseResult[]) => void;
  onError?: (error: Error) => void;
};

/** Renders the component, presses its Button, and waits for handleRestore to settle. */
async function pressRestore(entitlementStore: EntitlementStore, callbacks: Callbacks) {
  RestorePurchasesButton({ entitlementStore, strings, localize, ...callbacks });
  const button = jsxLog.find((e) => e.type === 'Button');
  expect(button?.props.label).toBe('restore.cta');
  expect(typeof button?.props.onPress).toBe('function');
  (button!.props.onPress as () => void)();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const callsOf = (i: number): unknown[] => (setters[i]?.mock.calls ?? []).map((c) => c[0]);

describe('RestorePurchasesButton', () => {
  beforeEach(() => {
    stateQueue = [];
    stateIdx = 0;
    setters.length = 0;
    jsxLog.length = 0;
    activeProvider = providerRestoring(async () => []);
  });

  test('pressing the button grants each purchased result only, shows success and completes', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onComplete = mock((_results: readonly PurchaseResult[]) => {});
    const onError = mock((_e: Error) => {});

    // The failed row carries a transaction so that only its status keeps it from granting.
    const results: readonly PurchaseResult[] = [
      { status: 'purchased', transaction: { id: 'tx1', productId: 'game.full', purchasedAt: 1 } },
      { status: 'cancelled' },
      { status: 'failed', transaction: { id: 'tx2', productId: 'game.pass', purchasedAt: 2 } },
      {
        status: 'purchased',
        transaction: { id: 'tx3', productId: 'game.cosmetic', purchasedAt: 3 },
      },
    ];
    const restore = mock(async (): Promise<readonly PurchaseResult[]> => results);
    activeProvider = providerRestoring(restore);

    RestorePurchasesButton({ entitlementStore: patchedStore, strings, localize });
    expect(restore).not.toHaveBeenCalled();
    expect(grantSpy).not.toHaveBeenCalled();
    stateIdx = 0;
    jsxLog.length = 0;

    await pressRestore(patchedStore, { onComplete, onError });

    expect(restore).toHaveBeenCalledTimes(1);
    expect(grantSpy.mock.calls.map((c) => c[0])).toEqual(['game.full', 'game.cosmetic']);
    expect(store.isEntitled('full_game')).toBe(true);
    expect(store.isEntitled('palette.alt')).toBe(true);
    expect(store.isEntitled('season_pass')).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0]?.[0]).toBe(results);
    expect(onError).not.toHaveBeenCalled();
    expect(callsOf(RESTORING)).toEqual([true, false]);
    expect(callsOf(BANNER)).toEqual([null, 'success']);
    expect(callsOf(BANNER_ERROR)).toEqual([null]);
  });

  test('a restore with nothing purchased grants nothing, shows the empty banner and completes', async () => {
    for (const results of [[], [{ status: 'cancelled' }, { status: 'failed' }]] as const) {
      stateIdx = 0;
      setters.length = 0;
      jsxLog.length = 0;
      const store = createEntitlementStore(catalog);
      const grantSpy = mock((id: string) => store.grantProduct(id));
      const onComplete = mock((_results: readonly PurchaseResult[]) => {});
      const onError = mock((_e: Error) => {});
      activeProvider = providerRestoring(async () => results);

      await pressRestore({ ...store, grantProduct: grantSpy }, { onComplete, onError });

      expect(grantSpy).not.toHaveBeenCalled();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete.mock.calls[0]?.[0]).toBe(results);
      expect(onError).not.toHaveBeenCalled();
      expect(callsOf(RESTORING)).toEqual([true, false]);
      expect(callsOf(BANNER)).toEqual([null, 'empty']);
      expect(callsOf(BANNER_ERROR)).toEqual([null]);
    }
  });

  test('a rejected restore shows the error banner, reports onError and does not complete', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const onComplete = mock((_results: readonly PurchaseResult[]) => {});
    const onError = mock((_e: Error) => {});
    const restoreError = new Error('network error');
    activeProvider = providerRestoring(async () => {
      throw restoreError;
    });

    await pressRestore({ ...store, grantProduct: grantSpy }, { onComplete, onError });

    expect(grantSpy).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBe(restoreError);
    expect(callsOf(RESTORING)).toEqual([true, false]);
    expect(callsOf(BANNER)).toEqual([null, 'error']);
    expect(callsOf(BANNER_ERROR)).toEqual([null, restoreError]);
  });

  test('a non-Error rejection is wrapped before it reaches onError and the banner', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    activeProvider = providerRestoring(async () => {
      throw 'offline';
    });

    await pressRestore(store, { onError });

    const reported = onError.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('offline');
    expect(callsOf(BANNER_ERROR)).toEqual([null, reported]);
  });

  test('renders the banner that matches the banner state', () => {
    const store = createEntitlementStore(catalog);
    const labelFor = (banner: string | null, error: Error | null) => {
      stateQueue = [false, banner, error];
      stateIdx = 0;
      jsxLog.length = 0;
      RestorePurchasesButton({ entitlementStore: store, strings, localize });
      return jsxLog.find((e) => e.type === 'Label')?.props;
    };

    expect(labelFor(null, null)).toBeUndefined();
    expect(labelFor('success', null)).toEqual({ tone: 'success', children: 'restore.success' });
    expect(labelFor('empty', null)).toEqual({ tone: 'muted', children: 'restore.empty' });
    expect(labelFor('error', new Error('network error'))).toEqual({
      tone: 'danger',
      children: ['restore.error', ': network error'],
    });
  });
});
