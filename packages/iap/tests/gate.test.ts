import { describe, expect, test } from 'bun:test';
import { canAccessContent, createEntitlementStore, createProductCatalog } from '../src/index.js';

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['zones.premium'], type: 'non-consumable' },
]);

describe('canAccessContent', () => {
  test('no requiresEntitlement → returns true', () => {
    const store = createEntitlementStore(catalog);
    expect(canAccessContent({}, store)).toBe(true);
  });

  test('entitled → returns true', () => {
    const store = createEntitlementStore(catalog, { initial: ['zones.premium'] });
    expect(canAccessContent({ requiresEntitlement: 'zones.premium' }, store)).toBe(true);
  });

  test('not entitled → returns false', () => {
    const store = createEntitlementStore(catalog);
    expect(canAccessContent({ requiresEntitlement: 'zones.premium' }, store)).toBe(false);
  });

  test('requiresEntitlement: undefined → returns true', () => {
    const store = createEntitlementStore(catalog);
    expect(canAccessContent({ requiresEntitlement: undefined }, store)).toBe(true);
  });

  test('empty-string requiresEntitlement → returns false without an entitlement for it', () => {
    const store = createEntitlementStore(catalog);
    expect(store.isEntitled('')).toBe(false);
    expect(canAccessContent({ requiresEntitlement: '' }, store)).toBe(false);
  });

  test("empty-string requiresEntitlement → follows the store's answer for ''", () => {
    const store = createEntitlementStore(catalog);
    store.grant('');
    expect(canAccessContent({ requiresEntitlement: '' }, store)).toBe(true);
    store.revoke('');
    expect(canAccessContent({ requiresEntitlement: '' }, store)).toBe(false);
  });
});
