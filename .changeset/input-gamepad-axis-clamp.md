---
'@flare-engine/input': patch
---

**Fixed:** `updateGamepadFromSnapshot` clamps each axis to `[-1, 1]` before the dead-zone rescale.
An axis beyond that range, which a custom `GamepadSource` can report, used to pass through and be
amplified by the rescale: an axis of 1.5 read 1.5 at `deadZone` 0, about 1.56 at `deadZone` 0.1 and
about 51 at `deadZone` 1 (which is clamped to 0.99). It now reads 1, and -1.5 reads -1. An infinite
axis used to read `Infinity` or `-Infinity` and now reads 1 or -1. A `NaN` axis still reads 0, and
axes already within `[-1, 1]` read as before.

The clamp also limits a remap `scale` above 1. `InputManager.pollGamepads` applies the `RemapTable`
first and `updateGamepadFromSnapshot` after it, so a remapped axis is clamped after its `scale` is
applied: a `scale` above 1 makes the axis reach 1 or -1 sooner and never go past it. With
`scale: 2` at `deadZone` 0, a raw axis of 0.75 used to read 1.5 and a raw 1 used to read 2; both
now read 1, and a raw 0.25 still reads 0.5. `applyRemap` and `applyRemapInto` themselves are
unchanged and do not clamp. To make movement faster, multiply the value that is read instead of
raising `scale`.
