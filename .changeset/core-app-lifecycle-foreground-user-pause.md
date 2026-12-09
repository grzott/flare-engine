---
'@flare-engine/core': patch
---

**Fixed:** `AppLifecycle.foreground()` resumes the loop once per `background()` that paused it.
Previously a second `foreground()` with no `background()` in between resumed the loop again, so a
loop the game had paused with `loop.pause()` after returning to the foreground started running
again. A `foreground()` that follows a `background()` behaves as before, and `onForeground` still
fires on every call.
