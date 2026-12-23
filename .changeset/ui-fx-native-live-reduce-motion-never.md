---
'@flare-engine/ui-fx': patch
---

On native, the live driver now passes `reduceMotion: ReduceMotion.Never` to each of its three `withTiming` calls: the one that plays a live preset, the one that runs it back on `reverse`, and the one that moves the `press` pose. Before, the calls gave no `reduceMotion`, and Reanimated's default follows the system setting: with reduce motion on, it ends a timing at once instead of running it.

`ui-fx` decides itself what plays under reduced motion, before the driver is called: the live fallback in place of a snapshot effect, or the full effect for an element with `reduceMotion: 'never'`. With this change Reanimated no longer makes a second decision on top of that one, so what `ui-fx` chose is what the timing runs.

This comes from reading Reanimated's source (4.2.1, `src/animation/util.ts`), and unit tests check the option on all three calls. It was checked on a Pixel 7 with animations removed: the fallback plays, and `reduceMotion: 'never'` plays the full effect. The web driver did not have the problem and is unchanged (#1026).
