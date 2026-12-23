---
'@flare-engine/animation': patch
---

`updateTweens` now copes with an `onComplete` callback that calls `clearTweens` on the manager being updated, for example to drop every tween when a fade-out ends. It wrote the completed tween's slot after the callback had emptied the list. With the completing tween anywhere but first, the list was left with empty slots and the next `updateTweens` threw a `TypeError`; a tween chained with `chainTween` was put back into the cleared list; and a tween the callback added after clearing was dropped when the completing tween was first. The list now holds what the callback left: nothing, or the tweens it added. A clear from a callback also ends that `updateTweens` call, so every tween the callback added after the clear is first updated by the next call. An `addTween` from a callback that does not clear is unchanged: that tween is updated in the same call.

`tickStepSequence` and `updateAnimator` ignore a `dt` that is not finite: they return the current step or frame and change nothing. `Infinity` made `tickStepSequence`, and `updateAnimator` on a looping animation, never return. `NaN` was stored in `elapsed`, where it stays whatever is added to it. One case is kept: `updateAnimator` with `Infinity` on a non-looping animation still ends it on its last frame.

A `NaN` duration is no longer accepted where a duration must be above 0. `periodicTween`, `createStepSequence` and `createTimedModifier` throw for it, and `updateAnimator` throws for a `NaN` `frameDuration`, each with the error it already had for 0 and negative values. `Infinity` is still accepted: an infinite step holds the sequence on that step and an infinite modifier never runs out.

A tween whose `duration` is `NaN` now completes on its first `updateTween`, like one with a zero or negative duration: its value is `to`, `done` is set and `onComplete` runs. Before, `updateTween` returned `NaN` for it and did not complete it.

<!-- symbols-ok: onComplete, frameDuration, TypeError, NaN, Infinity -->
