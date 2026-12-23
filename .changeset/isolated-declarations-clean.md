---
'@flare-engine/a11y': patch
'@flare-engine/achievements': patch
'@flare-engine/analytics': patch
'@flare-engine/assets': patch
'@flare-engine/core': patch
'@flare-engine/create': patch
'@flare-engine/deep-links': patch
'@flare-engine/devtools': patch
'@flare-engine/ecs': patch
'@flare-engine/haptics': patch
'@flare-engine/iap': patch
'@flare-engine/input': patch
'@flare-engine/leaderboards': patch
'@flare-engine/localization': patch
'@flare-engine/math': patch
'@flare-engine/physics': patch
'@flare-engine/postfx': patch
'@flare-engine/react': patch
'@flare-engine/render': patch
'@flare-engine/ui': patch
'@flare-engine/ui-fx': patch
---

The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
