---
'@flare-engine/progression': patch
---

The TSDoc of `createUnlockDag` said that a node whose prerequisite id is not in the graph can never be unlocked. That holds only while `cleared` contains graph ids alone: a requirement is satisfied exactly when its id is in `cleared`, so `isUnlocked(new Set(['ghost']), 'a')` is `true` for a node `a` that requires an unknown `ghost`. The TSDoc now says so. No behaviour changed.
