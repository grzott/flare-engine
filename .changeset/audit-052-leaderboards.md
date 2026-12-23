---
'@flare-engine/leaderboards': patch
---

`createMemoryLeaderboards` now ignores a `NaN` score. Submitted as the local player's first score on a board, it was stored, and no later score replaced it, since no number compares higher than `NaN`.
