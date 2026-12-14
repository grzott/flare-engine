---
'@flare-engine/input': patch
---

**Fixed:** `updateGamepadFromSnapshot` clamps each axis to `[-1, 1]` before the dead-zone rescale.
An axis beyond that range, which a custom `GamepadSource` can report, used to pass through and be
amplified by the rescale: an axis of 1.5 read 1.5 at `deadZone` 0, about 1.56 at `deadZone` 0.1 and
about 51 at `deadZone` 1 (which is clamped to 0.99). It now reads 1, and -1.5 reads -1. An infinite
axis used to read `Infinity` or `-Infinity` and now reads 1 or -1. A `NaN` axis still reads 0, and
axes already within `[-1, 1]` read as before.
