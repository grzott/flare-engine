---
'@flare-engine/audio': patch
'@flare-engine/particles': patch
'@flare-engine/ui': patch
'@flare-engine/ui-fx': patch
---

Source layout only: nothing a consumer sees changes.

The union types `SoundSource`, `EmitterShape`, `JustifyContent` and `SpringSpec` are written so that two versions of the code formatter print them the same way. Three of them carry a new line comment, and `SpringSpec` has its two object shapes on separate lines. The types themselves, the built declaration files and the runtime code are the same as before; only the source maps carry the new source text.
