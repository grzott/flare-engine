import { mock } from 'bun:test';
import type {
  RevenueCatCustomerInfo,
  RevenueCatPurchasesModule,
  RevenueCatStoreProduct,
} from '../../src/index.js';

// The mocks are annotated with the package's exported SDK shapes. Left to inference, their return
// types froze whichever object literal was written first (one entitlement key, an empty
// `nonSubscriptionTransactions`) into the contract, so a `mockImplementationOnce` using any other
// entitlement id, or any transaction at all, failed to typecheck.
export const configureMock = mock(() => {});

/**
 * The `Platform` of the `react-native` mock; the provider reads nothing else from that module.
 * Mutable so a test can pick the platform, and must put it back to android afterwards.
 */
export const platform = { OS: 'android' };

/** What the fake store sells: one one-time product and one subscription. */
export const storeProducts: readonly RevenueCatStoreProduct[] = [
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
  {
    identifier: 'sub',
    title: 'Sub Title',
    description: 'Sub Desc',
    priceString: '$4.99',
    price: 4.99,
    currencyCode: 'USD',
    productCategory: 'SUBSCRIPTION',
    productType: 'AUTO_RENEWABLE_SUBSCRIPTION',
  },
];

/**
 * Lists the requested ids the way react-native-purchases does. Its `getProducts` defaults the
 * type to SUBSCRIPTION, and the Android bridge then asks Play for that one product type:
 * subscriptions for 'SUBSCRIPTION' or 'subs' in any case, one-time products for anything else.
 * iOS ignores the type.
 */
export const getProductsMock = mock(
  async (ids: string[], category?: string): Promise<RevenueCatStoreProduct[]> => {
    const type = (category ?? 'SUBSCRIPTION').toLowerCase();
    const wantsSubscriptions = type === 'subscription' || type === 'subs';
    return storeProducts.filter(
      (p) =>
        ids.includes(p.identifier) &&
        (platform.OS !== 'android' ||
          (p.productCategory === 'SUBSCRIPTION') === wantsSubscriptions),
    );
  },
);
export const purchaseMock = mock(
  async (_product: unknown): ReturnType<RevenueCatPurchasesModule['purchaseStoreProduct']> => ({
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
/** The customer info of an app user id that owns nothing, as a fresh anonymous id has it. */
export const emptyCustomerInfo: RevenueCatCustomerInfo = {
  originalPurchaseDate: null,
  entitlements: { all: {}, active: {} },
  activeSubscriptions: [],
  nonSubscriptionTransactions: [],
};
export const getCustomerInfoMock = mock(
  async (): Promise<RevenueCatCustomerInfo> => emptyCustomerInfo,
);
export const syncPurchasesMock = mock(async (): Promise<void> => {});
export const addListenerMock = mock((_listener: (info: RevenueCatCustomerInfo) => void) => {});
export const removeListenerMock = mock((_listener: (info: RevenueCatCustomerInfo) => void) => {});

/**
 * The `react-native-purchases` default export. `mock.module` is process-global and has to run
 * before the provider's lazy `import()`, so each test file registers it itself:
 * `mock.module('react-native-purchases', () => ({ default: purchasesSdk }))`.
 */
export const purchasesSdk: RevenueCatPurchasesModule = {
  configure: configureMock,
  getProducts: getProductsMock,
  purchaseStoreProduct: purchaseMock,
  restorePurchases: restoreMock,
  getCustomerInfo: getCustomerInfoMock,
  syncPurchases: syncPurchasesMock,
  addCustomerInfoUpdateListener: addListenerMock,
  removeCustomerInfoUpdateListener: removeListenerMock,
};

export function clearSdkMocks(): void {
  configureMock.mockClear();
  getProductsMock.mockClear();
  purchaseMock.mockClear();
  restoreMock.mockClear();
  getCustomerInfoMock.mockReset();
  getCustomerInfoMock.mockImplementation(async () => emptyCustomerInfo);
  syncPurchasesMock.mockReset();
  syncPurchasesMock.mockImplementation(async () => {});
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
