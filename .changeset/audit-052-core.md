---
'@flare-engine/core': patch
---

**`CoroutineManager`**

- A coroutine started after `clear()` inside a running coroutine body is kept. `update()` removed the finished coroutine by its old position, which after a `clear()` held one of the coroutines started since: that one was dropped without being closed, so it never resumed and its `finally` block never ran, or it was resumed in the update that started it. Now every coroutine started after the `clear()` stays and first resumes on the next `update()`.
- A `finally` block that throws while its coroutine is closed no longer breaks the manager. After a cancel from inside the body, the throw left `update()` and the coroutines not yet reached were not advanced in that update; it is now swallowed and the coroutine stays `cancelled`, as it does for a throw from the body after a self-cancel. In `clear()`, the throw stopped the teardown and the remaining coroutines stayed registered and kept running; `clear()` now closes every coroutine and then throws the first error. `handle.cancel()` from outside still passes the error to its caller.

**`Clock`**

- A one-shot from `schedule()` is removed before its callback is called, and a `repeat()` gets its next interval before the call. A callback that threw was left due, so every later `update()` called it again, at once and whatever the interval, and while it kept throwing the timers scheduled before it never fired.
- A timer created inside a callback starts counting on the next `update()` in every case. When the same callback had also cancelled a timer scheduled earlier, and the firing one-shot was the newest timer, the new timer was ticked in the same `update()`, so it could fire one frame early.

**`GameLoop`**

- After a handler throws out of a frame, `isRunning` is `false` and `start()` starts the loop again. The throw ends the frame chain, as before, but the loop kept reporting `isRunning` with no frame requested, and `start()` did nothing until `stop()` had been called. A loop that a handler restarted before it threw has a frame pending and stays running.
- `start()` no longer leaves the loop marked as running when the frame request itself throws, as it does where `requestAnimationFrame` does not exist and no `tick` is set. A later `start()` requests a frame.
- `stop()` on a loop with a `tick` and no `cancelTick` no longer calls the global `cancelAnimationFrame` with the id that `tick` returned. Where that global does not exist `stop()` threw a `ReferenceError`; where it does, it was handed an id that is not an animation frame handle. The frame `tick` has pending cannot be cancelled in that setup: the loop ignores it if it arrives while stopped, but a `start()` before it arrives leaves two frame chains running, so set `cancelTick` whenever you set `tick`. The TSDoc of `cancelTick` says so. `stop()` now goes by where the pending frame was requested, not by what is set when it is called: a frame requested from `requestAnimationFrame` before `tick` was assigned is cancelled with `cancelAnimationFrame`, where before it was handed to a `cancelTick` assigned since, and a frame requested from `tick` goes to `cancelTick` even after `tick` was unset.
- Restarting the loop with `stop()` and `start()` inside an `onFixedUpdate` handler leaves `alpha` at 0. It was -1 for that frame, and the next fixed step was skipped.

<!-- symbols-ok: requestAnimationFrame, cancelAnimationFrame, ReferenceError -->
