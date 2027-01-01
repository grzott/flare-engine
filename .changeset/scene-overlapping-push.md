---
'@flare-engine/scene': patch
---

`SceneManager` now keeps `onExit` and `onEnter` in balance when `push()` calls overlap, and an `onPreload` that throws no longer blocks an animated `go()`.

Before, two `push()` calls made while the first was still preloading gave the current scene `onExit` twice, and the scene that landed first got no `onExit` when the second landed on it. A `pop()` during a preload left the scene it revealed without an `onExit` too. Now a covered scene gets one `onExit` until it is entered again, and a scene that a push lands on gets `onExit` first. When several pushes over one scene reject, that scene gets `onEnter` once.

Before, an `onPreload` that threw, instead of returning a rejected promise, made an animated `go()` reject and left its target pending, so every later `push()` and `pop()` was ignored until the next `go()` or `destroy()`. Now a throw is handled like a rejection: the error is logged with `console.error` when `__DEV__` is set, and the target is entered once the fade-out ends.
