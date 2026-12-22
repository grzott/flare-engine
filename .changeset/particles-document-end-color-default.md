---
'@flare-engine/particles': patch
---

The JSDoc of `EmitterConfig.startColor` and `EmitterConfig.endColor` and the README now state their defaults: each is white, independently of the other. An emitter with a `startColor` and no `endColor` fades from that colour to white over each particle's life, which shows since 0.5.0 because `drawParticles` applies particle colour by default. For a constant colour, set `endColor` to the same value as `startColor`. Nothing about what an emitter draws has changed (#1028).
