---
'@flare-engine/physics': patch
---

**Docs:** the `Overlap` JSDoc said shapes with identical centres get the axis `(1, 0)`. That is true
of two circles only. The JSDoc now gives the axis `overlapInto` returns for each pairing: `(1, 0)`
for two circles; `(0, 1)` for two boxes, or `(1, 0)` when their combined width is less than their
combined height; `(-1, 0)` for a box then a circle, or `(0, -1)` when the box is wider than tall,
with the axis negated when the circle comes first. `overlapInto` and `overlap` are unchanged.
