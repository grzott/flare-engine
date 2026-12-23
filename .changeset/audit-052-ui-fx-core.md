---
'@flare-engine/ui-fx': patch
---

Fixes in the preset factories, the timing and fragment maths, and the list and element runtime of `@flare-engine/ui-fx`.

**Fragment enters**

- `shatter` and `disintegrate` with `reverse: 'spring-home'` now end with every piece at home. The spring has a period of the run's length, so its step response is at 0.9864 when the run ends, and each piece jumped the last 1.4% of its way on the frame the element took over: 17 px for the farthest piece of the default `shatter` on a 320×200 element. `fragmentPoseInto` now divides the response by its value at `TOTAL`, so the pose is exactly home from `TOTAL` on. The packed `OMEGA0` and `ZETA` are unchanged.

**Springs**

- `springSettleTime` was too short for an underdamped spring: it used −ln(ε)/(ζω0), but the envelope of the response is e^(−ζω0·t)/√(1−ζ²). At the returned time a `{ duration: 0.4, bounce: 0.001 }` spring was 7.8e-3 from 1 with the default ε of 1e-3, and `compileTiming` made the difference up in its last sample. It now returns −ln(ε·√(1−ζ²))/(ζω0), and the response stays within ε from then on. Every spring with a `bounce` above 0 therefore lasts a little longer, in `compileTiming`, `presetDuration` and a `sequence` that follows one: 0.628 s becomes 0.659 s for `{ duration: 0.4, bounce: 0.3 }`, and 0.489 s becomes 0.547 s for `bounce: 0.1`. A ζ within 1e-6 of 1, which `springStepAt` solves as critically damped, now settles as a critical spring does.

**Factories reject more of what the types rule out**

These reach only untyped JavaScript and presets loaded from JSON. Each used to be accepted by the factory and to fail, or draw wrongly, later.

- An origin word other than `'center'` and `'press'` is a `RangeError` that names the field, in `iris`, `flip`, `fragment.focus` and `forces[i].origin`. Before, `iris({ origin: 'top-left' })` packed `NaN` uniforms, and a force with such an origin launched no piece, or gave every piece a `NaN` velocity with `falloff: 'inverse-square'`. `flip` and `fragment.focus` read such a word as the centre, and now throw as well.
- A colour that is not a string is a `RangeError`: `ring.color` of `iris`, `edgeColor` of `dust`, `shadow.color` and `sheen.color` of `emerge`. Before, packing the uniforms threw a `TypeError`, for `emerge` with `variant: 'shader'`. An `emerge` with `variant: 'live'` and a sheen without a colour was accepted, and now throws too.
- An `easing` that is not an easing name, or not a `{ cubicBezier }` with x1 and x2 in 0..1 and finite y1 and y2, is a `RangeError` from the factory, as an invalid `spring` already was. Before, it was thrown by `compileTiming` when the effect started. A `null` easing is still read as none given.
- `compileTiming` throws a `RangeError` for an easing that is neither a string nor an object with a `cubicBezier` array, where it threw a `TypeError`.

A preset written by hand does not pass a factory, so the readers are more forgiving too: `resolveOriginInto` resolves any other word to the centre, and `packDustUniformsInto`, `packIrisUniformsInto` and `packEmergeUniformsInto` pack a colour that is not a string as white, as they do a string that is not hex.

**Lists**

- A row whose key leaves the data while the list does not have it mounted is released in that commit. Its exit could only start once its row was mounted, so a row deleted outside the render window of a `FlareFlatList`, a `FlareFlashList` or a `FlareLegendList` stayed in the data given to the list. That holds for a row the list never mounted, one it unmounted before the key left, and one whose FlashList cell went to another row. A row that is mounted when its key leaves plays its exit and is released as before.
- `stagger` no longer counts the rows of a render that React discarded. A transition that suspended left its rows in the count, once for every time React tried it again, and the rows of the next commit entered late by one `stagger` for each.

**Elements**

- An element with `holdSpace` whose key comes back after the handoff of a timeline exit, such as `sequence(fade({ opacity: 0.3 }), disintegrate())`, is run back to rest when the overlay ends. It was shown again on the last pose of the timeline's live part, and stayed there.

The TSDoc of `maxFragments` and `fragment.count` now states two floors that were always there: `'radial-glass'` can give 8 pieces for any budget or count below 8, and `'triangles'` gives 2 for a budget of 1.

<!-- symbols-ok: cubicBezier -->
