---
'@flare-engine/particles': patch
---

**Fixed:** `ParticleEmitter` treats an explicit `0` in `speedMax`, `lifetimeMax` or
`angularVelocityMax` as the other end of the range. `{ angularVelocity: -2, angularVelocityMax: 0 }`
now gives each particle a random spin in [-2, 0]; previously a `0` bound was read as unset and
every particle got the base value. **An emitter whose config sets one of these to `0` changes:**
its particles draw from the range (a `lifetimeMax: 0` gives lifetimes between `0` and `lifetime`),
and each such field takes one more random draw per particle, so that emitter's seeded sequence
differs from before. Leave the field out to keep the fixed value. Configs that omit the field or
set it non-zero are unaffected.

The `lifetimeMax` doc comment said "Min lifetime"; it now says max.
