import { mock } from 'bun:test';
import type { RevenueCatCustomerInfo, RevenueCatStoreProduct } from '../../src/index.js';

// The mocks are annotated with the package's exported SDK shapes. Left to inference, their return
// types froze whichever object literal was written first (one entitlement key, an empty
// `nonSubscriptionTransactions`) into the contract, so a `mockImplementationOnce` using any other
// entitlement id, or any transaction at all, failed to typecheck.
export const configureMock = mock(() => {});
export const getProductsMock = mock(
  async (_ids: string[], _category?: string): Promise<RevenueCatStoreProduct[]> => [
    {
      identifier: 'x',
      title: 'X Title',
      description: 'X Desc',
      priceString: '$0.99',
      price: 0.99,
      currencyCode: 'USD',
      productCategory: 'NON_SUBSCRIPTION',
      productType: 'CONSUMABLE',
    },
  ],
);
export const purchaseMock = mock(
  async (_product: unknown): Promise<{ customerInfo: RevenueCatCustomerInfo }> => ({
    customerInfo: {
      originalPurchaseDate: '2024-01-01T00:00:00Z',
      entitlements: { all: {}, active: {} },
      nonSubscriptionTransactions: [],
    },
  }),
);
export const restoreMock = mock(
  async (): Promise<RevenueCatCustomerInfo> => ({
    originalPurchaseDate: null,
    entitlements: {
      active: {
        premium: {
          identifier: 'premium',
          productIdentifier: 'x',
          latestPurchaseDateMillis: 1700000000000,
          expirationDate: null,
        },
      },
      all: {
        premium: {
          identifier: 'premium',
          productIdentifier: 'x',
          latestPurchaseDateMillis: 1700000000000,
          expirationDate: null,
        },
      },
    },
    nonSubscriptionTransactions: [],
  }),
);
export const addListenerMock = mock((_listener: (info: RevenueCatCustomerInfo) => void) => {});
export const removeListenerMock = mock((_listener: (info: RevenueCatCustomerInfo) => void) => {});

/**
 * The `react-native-purchases` default export. `mock.module` is process-global and has to run
 * before the provider's lazy `import()`, so each test file registers it itself:
 * `mock.module('react-native-purchases', () => ({ default: purchasesSdk }))`.
 */
export const purchasesSdk = {
  configure: configureMock,
  getProducts: getProductsMock,
  purchaseStoreProduct: purchaseMock,
  restorePurchases: restoreMock,
  addCustomerInfoUpdateListener: addListenerMock,
  removeCustomerInfoUpdateListener: removeListenerMock,
};

/**
 * The `Platform` of the `react-native` mock; the provider reads nothing else from that module.
 * Mutable so a test can pick the platform, and must put it back to android afterwards.
 */
export const platform = { OS: 'android' };

export function clearSdkMocks(): void {
  configureMock.mockClear();
  getProductsMock.mockClear();
  purchaseMock.mockClear();
  restoreMock.mockClear();
  addListenerMock.mockClear();
  removeListenerMock.mockClear();
}

export const testConfig = {
  apiKeyIos: 'ios-key',
  apiKeyAndroid: 'android-key',
};

/**
 * `onTransaction` registers its listener only after `await import('react-native-purchases')`, and
 * how many event-loop turns that import takes is a runtime detail: two microtasks were enough under
 * bun 1.3.11 and not under 1.4.4. Wait for the effect itself; the bound turns a regression into a
 * failed assertion instead of a hang.
 */
export async function waitFor(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 100 && !done(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
