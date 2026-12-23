---
'@flare-engine/postfx': patch
---

A shader that fails to compile is no longer compiled again on every frame. `createPostFxRuntime` cached only the shaders that compiled, so `buildPass` asked `RuntimeEffect.Make` for a failing effect kind on each call for as long as the effect stayed enabled. `compile` now remembers the kinds that failed and returns `null` for them without calling `Make`. `reset()` clears that record with the compiled shaders, so the next `compile` or `buildPass` after it tries again. The warning is still printed once per kind, and the pass is still skipped.

<!-- symbols-ok: RuntimeEffect.Make -->
