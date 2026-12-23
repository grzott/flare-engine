---
'@flare-engine/simulation': patch
---

`ScalarField.erode` and `ScalarField.localMean` visit each cell of their disc once.

- On a `'clamp'` field every offset of the disc that fell outside the field was moved onto the edge cell, so `erode` multiplied that cell once per offset: with `mul` 0.5, a disc of three cells centred in column 0 of a field of 16s left 1 there, where its other cells read 8. `localMean` counted the edge cell the same number of times. The part of a disc outside a clamped field is now dropped. `localMean` is the mean of the cells inside the field, and 0 when the disc covers none of them, where it used to return a mean of edge cells.
- On a `'toroidal'` field a disc wider than the field wrapped onto cells it had already visited. It now reaches each cell once, by the shorter way round.

`erode` with `mul` 0 clears the same cells as before when its centre is inside the field; centred outside a clamped field it used to reach edge cells its disc did not cover. `localMean` of a uniform field is still that value wherever the disc covers a cell.

`RipplePool` keeps a front's birth time at full precision. It was stored as a 32-bit float, so a large clock value was rounded: a front emitted at 1,700,000,037.3 (seconds since the epoch) was recorded 37.3 s early, so `heightAt` returned 0 at its origin at that moment and 0 on its ring a second later. A clock that starts near 0 loses far less to the rounding.
