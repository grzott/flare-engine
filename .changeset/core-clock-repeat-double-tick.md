---
'@flare-engine/core': patch
---

**Fixed:** a `Clock` timer is ticked at most once per `update`. When a `schedule()` or `repeat()`
callback cancelled a timer scheduled earlier than itself, a timer the update had already ticked
could be ticked a second time in the same update. A `repeat()` whose own callback did the
cancelling lost an extra `dt` and could fire twice; a later-scheduled timer that had not fired yet lost
an extra `dt` and could fire early. Timers that cancel nothing, or cancel only later-scheduled
timers, behave as before.
