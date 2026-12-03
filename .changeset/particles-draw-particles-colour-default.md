---
'@flare-engine/particles': minor
---

**Breaking:** `drawParticles`' `color` option now defaults to `true` (#426, ADR-0012 row 9). This
was announced in 0.4.19. A call that does not pass `color` now hands each particle's interpolated
`startR/G/B → endR/G/B` to `drawRaw` as its trailing `color` argument, as `{ color: true }` already
did. Nothing fails to compile. Three things change for such a call:

- An emitter with a non-white `startColor` or `endColor` draws tinted. Before, its colour was not
  applied. A particle left at the default white draws the same pixels.
- With a `@flare-engine/render` `SpriteBatch`, the particles are coloured sprites. They flush as one
  run per image whatever their colours and alphas, where each distinct alpha was its own run. They
  no longer share a run with uncoloured sprites queued next to them.
- A coloured run carries each particle's alpha in its colour. A custom `flush` callback that
  ignores its `colors` argument and reads one alpha for the run draws every particle in it at that
  alpha. A `DrawSurfaceLike` whose `drawAtlas` ignores `blendMode` and `colors` draws them fully
  opaque and untinted.

**Migration:** pass `drawParticles(pool, batch, image, frame, { color: false })` to keep the old
draw: the same 14-argument `drawRaw` call, with no colour. Keep the default if your emitters are
white or you want the tint, and make a custom `flush` callback or `DrawSurfaceLike` read each
sprite's colour and opacity from `colors`.
