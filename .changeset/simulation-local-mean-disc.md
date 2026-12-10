---
'@flare-engine/simulation': patch
---

**Fixed:** `ScalarField.localMean(x, y, radiusPx)` now averages a disc of cells, as its JSDoc said.
It used to average the whole `(2·cr + 1)²` square of cells around `(x, y)`, where
`cr = max(1, ceil(radiusPx / cell))`. It now skips the cells with `dx² + dy² > cr²` — the same
cells `erode` skips — and divides by the number of cells it summed, so a one-cell radius averages 5
cells instead of 9 and a two-cell radius 13 instead of 25. The result changes wherever the field is
not uniform across that square; a uniform field reads the same as before. Edge handling is
unchanged.
