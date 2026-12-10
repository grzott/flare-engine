import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { EntitlementStore, IAPProvider, PurchaseResult } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

import {
  beginRender,
  installShopMocks,
  jsxLog,
  resetHooks,
  seedState,
  setters,
} from './support/mock-react.js';

// setters[0] is setPurchasing, setters[1] is setPurchaseError (useState call order).

let activeProvider: IAPProvider = {
  async getProducts() {
    return [];
  },
  async purchase(): Promise<PurchaseResult> {
    return { status: 'cancelled' };
  },
  async restore() {
    return [];
  },
  onTransaction() {
    return () => {};
  },
};

installShopMocks(() => activeProvider);

const { PaywallModal } = await import('../src/PaywallModal.js');

// Two grants on one product, matching catalog.ts's "one product may unlock several
// entitlements" contract — the fixture F086 needs to prove grantProduct(productId)
// unlocks both, not just one key.
const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game', 'bonus_pass'] },
]);

const strings = {
  headingKey: 'paywall.heading',
  bodyKey: 'paywall.body',
  ctaKey: 'paywall.cta',
  dismissKey: 'paywall.dismiss',
  loadingKey: 'paywall.loading',
  errorKey: 'paywall.error',
};

const localize = (k: string) => k;

/** A provider whose `purchase` is `purchase`; the other methods are inert. */
function providerWith(purchase: IAPProvider['purchase']): IAPProvider {
  return {
    async getProducts() {
      return [];
    },
    purchase,
    async restore() {
      return [];
    },
    onTransaction() {
      return () => {};
    },
  };
}

/** Renders a visible paywall, presses the CTA and waits for the purchase flow to settle. */
async function pressCta(props: {
  entitlementStore: EntitlementStore;
  onDismiss?: () => void;
  onPurchased?: (result: PurchaseResult) => void;
  onError?: (error: Error) => void;
}): Promise<void> {
  beginRender();
  PaywallModal({
    visible: true,
    productId: 'game.full',
    strings,
    localize,
    onDismiss: () => {},
    ...props,
  });
  const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
  if (ctaBtn === undefined) throw new Error('CTA Button was not rendered');
  (ctaBtn.props.onPress as () => void)();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('PaywallModal', () => {
  beforeEach(() => {
    resetHooks();
    activeProvider = {
      async getProducts() {
        return [];
      },
      async purchase(): Promise<PurchaseResult> {
        return {
          status: 'purchased',
          transaction: { id: 'tx1', productId: 'game.full', purchasedAt: 1 },
        };
      },
      async restore() {
        return [];
      },
      onTransaction() {
        return () => {};
      },
    };
  });

  test('renders null when visible=false; produces JSX output when visible=true', () => {
    const store = createEntitlementStore(catalog);
    const base = {
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    };

    beginRender();
    const hidden = PaywallModal({ ...base, visible: false });
    expect(hidden).toBeNull();
    expect(jsxLog).toHaveLength(0);

    beginRender();
    PaywallModal({ ...base, visible: true });
    expect(jsxLog.length).toBeGreaterThan(0);
  });

  test('backdrop press is a no-op while a purchase is in flight', () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});

    seedState([true, null]); // purchasing=true, purchaseError=null
    beginRender();

    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss,
    });

    const modalEntry = jsxLog.find((e) => e.type === 'Modal');
    expect(modalEntry?.props.onBackdropPress).toBeUndefined();
  });

  test('backdrop press calls onDismiss when not purchasing', () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});

    seedState([false, null]); // purchasing=false, purchaseError=null
    beginRender();

    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss,
    });

    const modalEntry = jsxLog.find((e) => e.type === 'Modal');
    expect(modalEntry?.props.onBackdropPress).toBe(onDismiss);
  });

  test('dismiss button calls onDismiss; parent owns visibility', () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});

    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss,
    });

    const dismissBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'ghost');
    expect(dismissBtn?.props.label).toBe('paywall.dismiss');
    expect(typeof dismissBtn?.props.onPress).toBe('function');
    expect(onDismiss).not.toHaveBeenCalled();

    (dismissBtn!.props.onPress as () => void)();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // F086: PaywallModal used to call `entitlementStore.grant(entitlementKey)`, granting
  // only one key even when the catalog maps the product to several. It must call
  // `grantProduct(productId)` so every catalog-mapped entitlement is granted.
  test('purchase drives grantProduct(productId), unlocking every catalog grant', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((k: string) => store.grant(k));
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = {
      ...store,
      grant: grantSpy,
      grantProduct: grantProductSpy,
    };
    const onPurchased = mock((_r: PurchaseResult) => {});
    const onDismiss = mock(() => {});

    activeProvider = {
      async getProducts() {
        return [];
      },
      async purchase(): Promise<PurchaseResult> {
        return {
          status: 'purchased',
          transaction: { id: 'tx1', productId: 'game.full', purchasedAt: 1 },
        };
      },
      async restore() {
        return [];
      },
      onTransaction() {
        return () => {};
      },
    };

    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: patchedStore,
      strings,
      localize,
      onDismiss,
      onPurchased,
    });

    const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
    expect(typeof ctaBtn?.props.onPress).toBe('function');
    (ctaBtn!.props.onPress as () => void)();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(grantProductSpy).toHaveBeenCalledWith('game.full');
    expect(grantSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('full_game')).toBe(true);
    expect(store.isEntitled('bonus_pass')).toBe(true);
    expect(onPurchased).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test('cancelled purchase grants nothing and does not dismiss', async () => {
    const store = createEntitlementStore(catalog);
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantProductSpy };
    const onPurchased = mock((_r: PurchaseResult) => {});
    const onDismiss = mock(() => {});

    activeProvider = {
      async getProducts() {
        return [];
      },
      async purchase(): Promise<PurchaseResult> {
        return { status: 'cancelled' };
      },
      async restore() {
        return [];
      },
      onTransaction() {
        return () => {};
      },
    };

    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: patchedStore,
      strings,
      localize,
      onDismiss,
      onPurchased,
    });

    const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
    (ctaBtn!.props.onPress as () => void)();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(onPurchased).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('cancelled purchase sets no error and reports none', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    activeProvider = providerWith(async () => ({ status: 'cancelled' }));

    await pressCta({ entitlementStore: store, onError });

    expect(onError).not.toHaveBeenCalled();
    expect(setters[1]?.mock.calls).toEqual([[null]]);
    expect(setters[0]?.mock.calls).toEqual([[true], [false]]);
  });

  test('failed purchase stores the error, reports it through onError and stays open', async () => {
    const store = createEntitlementStore(catalog);
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantProductSpy };
    const onPurchased = mock((_r: PurchaseResult) => {});
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    const declined = new Error('card declined');
    activeProvider = providerWith(async () => ({ status: 'failed', error: declined }));

    await pressCta({ entitlementStore: patchedStore, onDismiss, onPurchased, onError });

    expect(onError.mock.calls).toEqual([[declined]]);
    // Cleared at the start of the attempt, then set to the failure.
    expect(setters[1]?.mock.calls).toEqual([[null], [declined]]);
    expect(setters[0]?.mock.calls).toEqual([[true], [false]]);
    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('full_game')).toBe(false);
    expect(onPurchased).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('failed purchase without an error reports Error("Purchase failed")', async () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    activeProvider = providerWith(async () => ({ status: 'failed' }));

    await pressCta({ entitlementStore: store, onDismiss, onError });

    expect(onError).toHaveBeenCalledTimes(1);
    const reported = onError.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('Purchase failed');
    expect(setters[1]?.mock.calls[1]?.[0]).toBe(reported);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('a rejecting provider.purchase is caught: error stored and reported, purchasing reset', async () => {
    const store = createEntitlementStore(catalog);
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantProductSpy };
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    const offline = new Error('offline');
    activeProvider = providerWith(async () => {
      throw offline;
    });

    await pressCta({ entitlementStore: patchedStore, onDismiss, onError });

    expect(onError.mock.calls).toEqual([[offline]]);
    expect(setters[1]?.mock.calls).toEqual([[null], [offline]]);
    expect(setters[0]?.mock.calls).toEqual([[true], [false]]);
    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('a non-Error rejection is wrapped in an Error before it is reported', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    activeProvider = providerWith(() => Promise.reject('boom'));

    await pressCta({ entitlementStore: store, onError });

    expect(onError).toHaveBeenCalledTimes(1);
    const reported = onError.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('boom');
    expect(setters[1]?.mock.calls[1]?.[0]).toBe(reported);
  });

  test('a failed purchase with no onError prop still stores the error', async () => {
    const store = createEntitlementStore(catalog);
    const declined = new Error('card declined');
    activeProvider = providerWith(async () => ({ status: 'failed', error: declined }));

    await pressCta({ entitlementStore: store });

    expect(setters[1]?.mock.calls).toEqual([[null], [declined]]);
    expect(setters[0]?.mock.calls).toEqual([[true], [false]]);
  });

  test('while purchasing both buttons are disabled and the CTA shows the loading label', () => {
    const store = createEntitlementStore(catalog);

    seedState([true, null]); // purchasing=true, purchaseError=null
    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    });

    const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
    const dismissBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'ghost');
    expect(ctaBtn?.props.label).toBe('paywall.loading');
    expect(ctaBtn?.props.disabled).toBe(true);
    expect(dismissBtn?.props.label).toBe('paywall.dismiss');
    expect(dismissBtn?.props.disabled).toBe(true);
    expect(jsxLog.filter((e) => e.type === 'Label' && e.props.tone === 'danger')).toHaveLength(0);
  });

  test('idle with no error: buttons enabled, CTA label shown, no danger Label', () => {
    const store = createEntitlementStore(catalog);

    seedState([false, null]); // purchasing=false, purchaseError=null
    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    });

    const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
    const dismissBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'ghost');
    expect(ctaBtn?.props.label).toBe('paywall.cta');
    expect(ctaBtn?.props.disabled).toBe(false);
    expect(dismissBtn?.props.disabled).toBe(false);
    expect(jsxLog.filter((e) => e.type === 'Label' && e.props.tone === 'danger')).toHaveLength(0);
  });

  test('a stored purchase error renders the danger Label with the error copy', () => {
    const store = createEntitlementStore(catalog);

    seedState([false, new Error('card declined')]); // purchasing=false, purchaseError set
    beginRender();
    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    });

    const dangerLabels = jsxLog.filter((e) => e.type === 'Label' && e.props.tone === 'danger');
    expect(dangerLabels).toHaveLength(1);
    expect(dangerLabels[0]?.props.children).toBe('paywall.error');

    const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
    expect(ctaBtn?.props.label).toBe('paywall.cta');
    expect(ctaBtn?.props.disabled).toBe(false);
  });
});
