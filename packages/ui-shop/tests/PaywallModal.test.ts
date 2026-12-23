// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { EntitlementStore, IAPProvider, PurchaseResult } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

import {
  beginRender,
  flushEffects,
  installShopMocks,
  jsxLog,
  resetHooks,
  seedState,
  setters,
  unmount,
} from './support/mock-react.js';
import { makeProvider } from './support/provider.js';
import { waitFor } from './support/wait-for.js';

// useState call order in PaywallModal.
const PURCHASING = 0;
const PURCHASE_ERROR = 1;

let activeProvider: IAPProvider = makeProvider();

installShopMocks(() => activeProvider);

const { PaywallModal } = await import('../src/PaywallModal.js');

// Two grants on one product, matching catalog.ts's "one product may unlock several
// entitlements" contract — the fixture F086 needs to prove grantProduct(productId)
// unlocks both, not just one key.
const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game', 'bonus_pass'] },
  { productId: 'game.cosmetic', grants: ['palette.alt'] },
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

/** Sets the state the next render reads, by name. */
function seedPaywall(state: { purchasing: boolean; purchaseError: Error | null }): void {
  const slots: unknown[] = [];
  slots[PURCHASING] = state.purchasing;
  slots[PURCHASE_ERROR] = state.purchaseError;
  seedState(slots);
}

/** Renders a visible paywall, presses the CTA and waits for the purchase flow to settle. */
async function pressCta(props: {
  entitlementStore: EntitlementStore;
  onDismiss?: () => void;
  onPurchased?: (result: PurchaseResult) => void;
  onError?: (error: Error) => void;
}): Promise<void> {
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
  // Every path through handlePurchase ends by setting purchasing back to false.
  await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);
}

/** A promise settled by hand, for a purchase still pending when the modal moves on. */
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const purchased: PurchaseResult = {
  status: 'purchased',
  transaction: { id: 'tx1', productId: 'game.full', purchasedAt: 1 },
};

/** Danger Labels of the last render. */
const dangerLabels = () => jsxLog.filter((e) => e.type === 'Label' && e.props.tone === 'danger');

/**
 * One mounted paywall. `show` and `hide` re-render it and run the effects of that render,
 * as a commit does; `pressCta` presses the CTA of the last render without waiting.
 */
function mountPaywall(callbacks: {
  entitlementStore: EntitlementStore;
  onDismiss?: () => void;
  onPurchased?: (result: PurchaseResult) => void;
  onError?: (error: Error) => void;
}): { show(productId?: string): void; hide(): void; pressCta(): void } {
  const render = (visible: boolean, productId: string): void => {
    beginRender();
    PaywallModal({ visible, productId, strings, localize, onDismiss: () => {}, ...callbacks });
    flushEffects();
  };
  return {
    show: (productId = 'game.full') => render(true, productId),
    hide: () => render(false, 'game.full'),
    pressCta() {
      const ctaBtn = jsxLog.find((e) => e.type === 'Button' && e.props.variant === 'primary');
      if (ctaBtn === undefined) throw new Error('CTA Button was not rendered');
      (ctaBtn.props.onPress as () => void)();
    },
  };
}

describe('PaywallModal', () => {
  beforeEach(() => {
    resetHooks();
    activeProvider = makeProvider({
      purchase: async () => ({
        status: 'purchased',
        transaction: { id: 'tx1', productId: 'game.full', purchasedAt: 1 },
      }),
    });
  });

  test('renders null and creates no elements when visible=false', () => {
    const store = createEntitlementStore(catalog);

    const hidden = PaywallModal({
      visible: false,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    });

    expect(hidden).toBeNull();
    expect(jsxLog).toHaveLength(0);
  });

  test('visible=true renders the heading and body Labels and the CTA and dismiss Buttons', () => {
    const store = createEntitlementStore(catalog);

    PaywallModal({
      visible: true,
      productId: 'game.full',
      entitlementStore: store,
      strings,
      localize,
      onDismiss: () => {},
    });

    expect(jsxLog.find((e) => e.type === 'Modal')?.props.visible).toBe(true);
    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => e.props.children)).toEqual(['paywall.heading', 'paywall.body']);
    const buttons = jsxLog.filter((e) => e.type === 'Button');
    expect(buttons.map((e) => [e.props.variant, e.props.label])).toEqual([
      ['primary', 'paywall.cta'],
      ['ghost', 'paywall.dismiss'],
    ]);
  });

  test('backdrop press is a no-op while a purchase is in flight', () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});

    seedPaywall({ purchasing: true, purchaseError: null });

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

    seedPaywall({ purchasing: false, purchaseError: null });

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

    await pressCta({ entitlementStore: patchedStore, onDismiss, onPurchased });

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
    activeProvider = makeProvider({ purchase: async () => ({ status: 'cancelled' }) });

    await pressCta({ entitlementStore: patchedStore, onDismiss, onPurchased });

    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(onPurchased).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('cancelled purchase sets no error and reports none', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    activeProvider = makeProvider({ purchase: async () => ({ status: 'cancelled' }) });

    await pressCta({ entitlementStore: store, onError });

    expect(onError).not.toHaveBeenCalled();
    expect(setters[PURCHASE_ERROR]?.mock.calls).toEqual([[null]]);
    expect(setters[PURCHASING]?.mock.calls).toEqual([[true], [false]]);
  });

  test('failed purchase stores the error, reports it through onError and stays open', async () => {
    const store = createEntitlementStore(catalog);
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantProductSpy };
    const onPurchased = mock((_r: PurchaseResult) => {});
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    const declined = new Error('card declined');
    activeProvider = makeProvider({
      purchase: async () => ({ status: 'failed', error: declined }),
    });

    await pressCta({ entitlementStore: patchedStore, onDismiss, onPurchased, onError });

    expect(onError.mock.calls).toEqual([[declined]]);
    // Cleared at the start of the attempt, then set to the failure.
    expect(setters[PURCHASE_ERROR]?.mock.calls).toEqual([[null], [declined]]);
    expect(setters[PURCHASING]?.mock.calls).toEqual([[true], [false]]);
    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('full_game')).toBe(false);
    expect(onPurchased).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('failed purchase without an error reports Error("Purchase failed")', async () => {
    const store = createEntitlementStore(catalog);
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    activeProvider = makeProvider({ purchase: async () => ({ status: 'failed' }) });

    await pressCta({ entitlementStore: store, onDismiss, onError });

    expect(onError).toHaveBeenCalledTimes(1);
    const reported = onError.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('Purchase failed');
    expect(setters[PURCHASE_ERROR]?.mock.calls[1]?.[0]).toBe(reported);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('a rejecting provider.purchase is caught: error stored and reported, purchasing reset', async () => {
    const store = createEntitlementStore(catalog);
    const grantProductSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantProductSpy };
    const onDismiss = mock(() => {});
    const onError = mock((_e: Error) => {});
    const offline = new Error('offline');
    activeProvider = makeProvider({
      purchase: async () => {
        throw offline;
      },
    });

    await pressCta({ entitlementStore: patchedStore, onDismiss, onError });

    expect(onError.mock.calls).toEqual([[offline]]);
    expect(setters[PURCHASE_ERROR]?.mock.calls).toEqual([[null], [offline]]);
    expect(setters[PURCHASING]?.mock.calls).toEqual([[true], [false]]);
    expect(grantProductSpy).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('a non-Error rejection is wrapped in an Error before it is reported', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    activeProvider = makeProvider({ purchase: () => Promise.reject('boom') });

    await pressCta({ entitlementStore: store, onError });

    expect(onError).toHaveBeenCalledTimes(1);
    const reported = onError.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('boom');
    expect(setters[PURCHASE_ERROR]?.mock.calls[1]?.[0]).toBe(reported);
  });

  test('a failed purchase with no onError prop still stores the error', async () => {
    const store = createEntitlementStore(catalog);
    const declined = new Error('card declined');
    activeProvider = makeProvider({
      purchase: async () => ({ status: 'failed', error: declined }),
    });

    await pressCta({ entitlementStore: store });

    expect(setters[PURCHASE_ERROR]?.mock.calls).toEqual([[null], [declined]]);
    expect(setters[PURCHASING]?.mock.calls).toEqual([[true], [false]]);
  });

  test('while purchasing both buttons are disabled and the CTA shows the loading label', () => {
    const store = createEntitlementStore(catalog);

    seedPaywall({ purchasing: true, purchaseError: null });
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

    seedPaywall({ purchasing: false, purchaseError: null });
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

    seedPaywall({ purchasing: false, purchaseError: new Error('card declined') });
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

  describe('a purchase error belongs to the showing it happened in', () => {
    const declined = new Error('card declined');

    test('hiding the modal clears the error, so it reopens clean', async () => {
      const store = createEntitlementStore(catalog);
      activeProvider = makeProvider({
        purchase: async () => ({ status: 'failed', error: declined }),
      });
      const paywall = mountPaywall({ entitlementStore: store });
      paywall.show();
      paywall.pressCta();
      await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);
      paywall.show();
      expect(dangerLabels()).toHaveLength(1);

      paywall.hide();
      paywall.show();

      expect(dangerLabels()).toHaveLength(0);
    });

    test('another productId clears the error while the modal stays visible', () => {
      const store = createEntitlementStore(catalog);
      seedPaywall({ purchasing: false, purchaseError: declined });
      const paywall = mountPaywall({ entitlementStore: store });
      paywall.show('game.full');
      expect(dangerLabels()).toHaveLength(1);

      // The first render for the new product resets the state; React runs it again at once.
      paywall.show('game.cosmetic');
      paywall.show('game.cosmetic');

      expect(dangerLabels()).toHaveLength(0);
    });

    test('a purchase that fails after the modal was hidden reports it and leaves no error behind', async () => {
      const store = createEntitlementStore(catalog);
      const onError = mock((_e: Error) => {});
      const purchase = deferred<PurchaseResult>();
      activeProvider = makeProvider({ purchase: () => purchase.promise });
      const paywall = mountPaywall({ entitlementStore: store, onError });
      paywall.show();
      paywall.pressCta();
      paywall.hide();

      purchase.resolve({ status: 'failed', error: declined });
      await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);

      expect(onError.mock.calls).toEqual([[declined]]);
      paywall.show();
      expect(dangerLabels()).toHaveLength(0);
    });

    test('a purchase that fails after the productId changed reports it and shows no error', async () => {
      const store = createEntitlementStore(catalog);
      const onError = mock((_e: Error) => {});
      const purchase = deferred<PurchaseResult>();
      activeProvider = makeProvider({ purchase: () => purchase.promise });
      const paywall = mountPaywall({ entitlementStore: store, onError });
      paywall.show('game.full');
      paywall.pressCta();
      paywall.show('game.cosmetic');

      purchase.resolve({ status: 'failed', error: declined });
      await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);

      expect(onError.mock.calls).toEqual([[declined]]);
      paywall.show('game.cosmetic');
      expect(dangerLabels()).toHaveLength(0);
    });

    test('a purchase that rejects after the modal was hidden reports it and leaves no error behind', async () => {
      const store = createEntitlementStore(catalog);
      const onError = mock((_e: Error) => {});
      let reject: (reason: unknown) => void = () => {};
      activeProvider = makeProvider({
        purchase: () =>
          new Promise<PurchaseResult>((_res, rej) => {
            reject = rej;
          }),
      });
      const paywall = mountPaywall({ entitlementStore: store, onError });
      paywall.show();
      paywall.pressCta();
      paywall.hide();

      reject(declined);
      await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);

      expect(onError.mock.calls).toEqual([[declined]]);
      paywall.show();
      expect(dangerLabels()).toHaveLength(0);
    });
  });

  describe('a purchase that succeeds after its showing ended', () => {
    /** Presses the CTA with a pending purchase, runs `leave`, then lets the purchase succeed. */
    async function succeedAfter(leave: (paywall: ReturnType<typeof mountPaywall>) => void) {
      const store = createEntitlementStore(catalog);
      const onDismiss = mock(() => {});
      const onPurchased = mock((_r: PurchaseResult) => {});
      const purchase = deferred<PurchaseResult>();
      activeProvider = makeProvider({ purchase: () => purchase.promise });
      const paywall = mountPaywall({ entitlementStore: store, onDismiss, onPurchased });
      paywall.show();
      paywall.pressCta();

      leave(paywall);
      purchase.resolve(purchased);
      await waitFor(() => setters[PURCHASING]?.mock.calls.length === 2);

      return { store, onDismiss, onPurchased };
    }

    test('still shown: grants, calls onPurchased and onDismiss', async () => {
      const { store, onDismiss, onPurchased } = await succeedAfter(() => {});

      expect(store.isEntitled('full_game')).toBe(true);
      expect(onPurchased.mock.calls).toEqual([[purchased]]);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    test('re-rendered for the same product without hiding: onDismiss still fires', async () => {
      const { onDismiss } = await succeedAfter((paywall) => {
        paywall.show();
        paywall.show();
      });

      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    test('hidden by the parent: grants and calls onPurchased, not onDismiss', async () => {
      const { store, onDismiss, onPurchased } = await succeedAfter((paywall) => paywall.hide());

      expect(store.isEntitled('full_game')).toBe(true);
      expect(store.isEntitled('bonus_pass')).toBe(true);
      expect(onPurchased.mock.calls).toEqual([[purchased]]);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    test('unmounted: grants and calls onPurchased, not onDismiss', async () => {
      const { store, onDismiss, onPurchased } = await succeedAfter(() => unmount());

      expect(store.isEntitled('full_game')).toBe(true);
      expect(onPurchased.mock.calls).toEqual([[purchased]]);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    test('hidden and shown again for the same product: onDismiss does not close the new showing', async () => {
      const { onDismiss, onPurchased } = await succeedAfter((paywall) => {
        paywall.hide();
        paywall.show();
      });

      expect(onPurchased).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    test('switched to another product: grants the product that was bought, no onDismiss', async () => {
      const { store, onDismiss, onPurchased } = await succeedAfter((paywall) =>
        paywall.show('game.cosmetic'),
      );

      expect(store.isEntitled('full_game')).toBe(true);
      expect(store.isEntitled('palette.alt')).toBe(false);
      expect(onPurchased).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });
  });
});
