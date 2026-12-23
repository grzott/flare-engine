---
'@flare-engine/shapes': patch
---

`drawShape` no longer creates an object of its own on every draw of a `ship`. It built a `rect` spec for the ship's engine on each call, one short-lived object per ship drawn, against the note that the dispatcher allocates nothing itself. The engine is now drawn from its own fields, with the same offset, rotation, paint and glow as before. What Skia allocates is unchanged, and the note now names it: the path objects, and what `XYWHRect` returns for a rect or for an arc's oval.

<!-- symbols-ok: XYWHRect -->
