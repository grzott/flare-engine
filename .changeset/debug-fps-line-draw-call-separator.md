---
'@flare-engine/debug': patch
---

**Fixed:** `createFpsWidget({ showEntities: false })` separates the draw-call segment from the frame
time. `line` read `60 FPS | 16.7ms d:8`; it now reads `60 FPS | 16.7ms | d:8`. The other three
combinations of `showEntities` and `showDrawCalls` are unchanged, so the default line is still
`60 FPS | 16.7ms | e:42 d:8`.
