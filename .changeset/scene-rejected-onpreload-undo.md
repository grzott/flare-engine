---
'@flare-engine/scene': patch
---

**Fixed:** an instant `SceneManager.go()` or a `push()` whose target's `onPreload` rejects still
rejects with that error, and now leaves the manager retryable. The target gets `onDestroy` and is
dropped, so the next `go()` / `push()` of its name builds a fresh instance and runs `onPreload` →
`onInit` → `onEnter`; previously the retry skipped `onPreload` and `onInit`. After a rejected
non-overlay `push()` the scene below gets `onEnter()` with no data, balancing the `onExit` the push
gave it; previously it stayed exited and the retry exited it a second time. A rejected overlay
`push()` gives the scene below no call. An animated `go()` is unchanged.
