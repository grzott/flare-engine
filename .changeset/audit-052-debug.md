---
'@flare-engine/debug': patch
---

- `createPerfRecorder`: `endSection` records nothing when the section is not open. After a `reset()` between `beginSection` and `endSection` it recorded the full clock reading as one sample, and a second `endSection` in a row recorded the time since the earlier `beginSection` again.
- `createFrameBudget`: a window that holds only a `dt` of 0 no longer fires `onWatchdog`. Such a window measured no time, but it read as 0 fps, fired the watchdog and used it up; a loop paused through its timescale hands exactly that `dt` to its update listeners. The watchdog now stays armed until the window holds time. A window with a `NaN` in it read as 0 fps in the same way and fired the watchdog; it no longer does.
- Docs: the TSDoc of `recordFrame` now says to pass the raw frame time (`clock.rawDt`), not the scaled `dt`.

<!-- symbols-ok: NaN, rawDt -->
