---
'@flare-engine/analytics': patch
---

`createMemoryAnalytics` now uses the default capacity of 256 when `capacity` is `NaN`. Before, the buffer had no bound in that case and kept every event.
