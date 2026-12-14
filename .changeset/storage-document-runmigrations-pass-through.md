---
'@flare-engine/storage': patch
---

**Docs:** the `runMigrations` JSDoc and the README now state an existing behaviour that the tests
pin. No runtime code changes.

- Only a missing version between two listed steps throws as a gap. A version with no step below the
  lowest or above the highest listed step is a bump that changes nothing:
  `runMigrations(d, 1, 3, [{ version: 3, migrate }])` runs the v3 step on v1-shaped data, and
  `runMigrations(d, 1, 3, [])` returns `d` unchanged.
