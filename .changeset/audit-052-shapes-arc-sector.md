---
'@flare-engine/shapes': patch
---

An `arc` with `sector: true` is now the wedge its docs describe, closed through the centre. Before, the path was closed straight from the end of the arc to its start, so the fill was the segment cut off by that chord, the same fill as without `sector`, and a stroke drew the chord and not the two radii. On CanvasKit a filled 45° sector of radius 20 covered 15 square units and now covers 156; a 90° one went from 111 to 314. Only half a turn, where the chord passes through the centre, looked right.

**A filled or stroked sector therefore draws differently from 0.5.1**, unless its sweep is half a turn, or a full turn or more. For the old fill, leave `sector` out: a filled `arc` without it is still cut off by its chord.

A sweep of a full turn or more gets no line to the centre and draws what it drew in 0.5.1, pixel for pixel. That is the whole disc only when `startAngle` is a multiple of a quarter turn. From any other start Skia takes the whole turns off the sweep, and an exact full turn can draw nothing, with or without `sector`: on CanvasKit a full turn from a random start drew nothing about two times in five. That fault is older than this release and is not fixed in it. The docs of `ArcSpec` now say to keep the sweep under a full turn and to use a `circle` for a whole disc.

The docs of `ArcSpec` had the angles wrong and are corrected; how angles are read has not changed. Angles increase clockwise on screen, where y points down, not counter-clockwise. The sweep is `endAngle - startAngle` and does not wrap, so the "1/4-moon" example, which ended at `0`, was three quarters of a disc swept backwards. It now ends at `Math.PI * 2`.

This was measured on CanvasKit, through `createWebShapeSkia`. Native react-native-skia builds the path with the same calls and was not run on a device.
