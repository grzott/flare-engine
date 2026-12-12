---
'@flare-engine/audio': patch
'@flare-engine/input': patch
---

**Docs:** the JSDoc now states four existing behaviours that the tests already pin. No runtime code
changes.

- `SynthSound.seed` (`@flare-engine/audio`): a seed that coerces to int32 `0` (`0` itself, `NaN`,
  `0.5`) renders as seed 1.
- `SwipeEvent.direction` (`@flare-engine/input`): a swipe with equal horizontal and vertical travel
  (`|dx| === |dy|`) resolves to `up` or `down`.
- `VirtualJoystickState.direction`: `{0, 0}` inside the dead-zone radius; a touch exactly on a
  non-zero dead-zone radius reads `magnitude` 0 but a unit direction toward the touch.
- `pointerUp`: sets `justReleased` even when no `pointerDown` preceded it.
