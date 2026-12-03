---
'@flare-engine/ui': minor
'@flare-engine/shapes': minor
---

**Breaking:** `createFocusManager`'s `refocusOnUnregister` option now defaults to `false`, and
`ShapeSpec`'s `glow` no longer takes the `'friendly'` and `'hazard'` strings (#236, ADR-0012 rows
7-8). Both were announced in 0.4.19.

- **ui.** When the focused node unregisters, a manager created without the option clears focus to
  `null` and notifies subscribers once. Before, it moved focus to the first node in tab order. The
  next `next()` or `prev()` starts from the first or last node. Nothing fails to compile. A
  `FocusProvider` given no `manager` creates one with the default, so a focused `Button` that
  unmounts under it now leaves no control focused.
- **shapes.** `glow` is a `GlowSpec` (`{ color, width }`) only, so a spec that passes either string
  fails to compile. Untyped code that still passes one gets no glow ring from `drawShape` and no glow
  reach from `shapeBoundsRadius`, `shapeBoundsBox` or `bakeShapeAtlas`; nothing throws.
  `friendlyGlowArgb`, `hazardGlowArgb`, `applyFriendlyGlow` and `applyHazardGlow` are still
  exported and draw what they drew.

**Migration:** pass `createFocusManager({ refocusOnUnregister: true })`, and hand that manager to
`FocusProvider`'s `manager` prop, to keep the old focus behaviour. Replace `glow: 'friendly'` with
`glow: { color: friendlyGlowArgb(), width: 3 }`: it issues the same draw call with the same paint,
and the bounds are the same. Replace `glow: 'hazard'` with
`glow: { color: hazardGlowArgb(), width: 1 }`. That one is not identical: it keeps the colour and
the 1 px of stroke, but paints one 1 px ring centred 3 px outside the shape's radius where the
string painted two 0.5 px rings at 1 px and 2 px. The inner edge moves from 0.75 px to 2.5 px
outside the radius, and the bounds helpers widen by 3.5 instead of 2.25, so a baked atlas cell
grows. To keep the two rings, call `applyHazardGlow` yourself before drawing the body.
