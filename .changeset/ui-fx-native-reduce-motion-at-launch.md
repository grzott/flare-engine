---
'@flare-engine/ui-fx': patch
---

On native, an `enter` on the first screen now respects reduce motion. The OS answers whether it is on only after that screen has mounted, and until then `FlareProvider` took it as off. It now starts from the setting that Reanimated reads when the app starts, and follows the OS from its first answer on, as before.

A native element without a `FlareProvider` now respects the setting too, as it was when the app started. Before, it never reduced motion by itself.

In both cases Reanimated used to jump the animation to its end. That stopped with #1026, which leaves the choice to `ui-fx`. Checked on a Pixel 7 with animations removed. The `./dom` entry is unchanged (#1057).
