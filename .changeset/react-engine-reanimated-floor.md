---
'@flare-engine/react': minor
'@flare-engine/engine': minor
---

**Breaking:** the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0` (#375,
ADR-0012 row 11). Both packages also peer `react-native-worklets >=0.7.0`, and Reanimated's
compatibility table pairs Reanimated 4.0.x with worklets 0.4.x only, so the old range admitted a
pairing that upstream does not support. A project with Reanimated 4.0.x installed now gets a
peer-range warning on install, or an install error under strict peer resolution. No source code
changes.

**Migration:** install `react-native-reanimated` 4.1 or newer. Expo SDK 58 pins 4.7.1.
