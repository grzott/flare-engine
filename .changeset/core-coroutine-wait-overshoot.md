---
'@flare-engine/core': patch
---

**Fixed:** consecutive numeric waits in a `CoroutineManager` coroutine add up to the time they asked
for. A wait ends on the first frame at or past its deadline, and the time that frame ran over used to
be lost, so a loop of `yield 1 / 30` that should take 10 s took 12.5 s at 120 Hz and 10.4 s at
144 Hz. The overshoot now comes off a numeric wait yielded right after it. An overshoot at least as
long as that next wait is dropped, so one long frame never ends two waits.

**A loop of numeric waits runs faster on screens where it lagged.** A spawner tuned by feel at 120 Hz
spawns at the rate it was written for. A single wait, `yield undefined` and `yield Promise` behave
as before.
