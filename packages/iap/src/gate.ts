import type { EntitlementStore } from './entitlements.js';

export interface ContentSpec {
  /**
   * Entitlement key the content needs. Leave it out (or `undefined`) for content that is not
   * gated. An empty string counts as a key: it is checked against the store like any other, so
   * the content is locked unless `''` itself was granted.
   */
  readonly requiresEntitlement?: string;
}

export function canAccessContent(spec: ContentSpec, entitlements: EntitlementStore): boolean {
  if (spec.requiresEntitlement === undefined) return true;
  return entitlements.isEntitled(spec.requiresEntitlement);
}
