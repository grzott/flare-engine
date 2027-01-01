---
'@flare-engine/react': patch
---

`VirtualButton` and `VirtualJoystick` follow the finger that took them when a second finger lands on the same control on iOS, on the web, or outside a `GameView`.

Before, a second finger on a held `VirtualButton` reported a second press, and its lift reported the release while the first finger was still down, so a held fire button stopped firing. Now the button reports one press and one release, both for the finger that pressed it.

A `VirtualJoystick` stayed at its last vector when its own finger lifted while a second finger rested on it, until that one lifted too. It is now released when its own finger lifts. The finger that stays does not take the control over: it has to land again.

Under a `GameView` on Android both controls already worked this way.
