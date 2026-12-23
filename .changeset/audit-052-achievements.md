---
'@flare-engine/achievements': patch
---

`getState` and `getAll` of `createMemoryAchievements` and `createStorageAchievements` now return copies. They returned the objects the provider keeps, so code that changed a returned state changed the provider's: setting `unlocked` on it made the achievement report as unlocked with no `unlockedAt`, and with `createStorageAchievements` the next `unlock` of any id wrote that to the store.
