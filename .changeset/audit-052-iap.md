---
'@flare-engine/iap': patch
---

`grantProduct` of the entitlement store now grants an empty-string entitlement key. A catalog entry with `grants: ['']` granted nothing and fired no `onChange`, while `grant('')` stores that key and `canAccessContent` checks `''` like any other key.

The TSDoc of `restoreOnBoot` now says that it makes the call a "Restore purchases" button makes, and what that is with `@flare-engine/iap-revenuecat`. Its behaviour is unchanged.
