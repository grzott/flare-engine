---
'@flare-engine/react': patch
---

`GameView` now calls `onReady` once per mounted instance under React StrictMode. In development StrictMode runs a component's mount effect, cleans it up and runs it again, and `GameView` called `onReady` on both runs with the same context, so the systems, entities and loop listeners an app added there were added twice. A `GameView` that is unmounted and mounted again is a new instance with a new context and still gets its own `onReady` call.

`GameView` also removes its sprite query from the `World` when it unmounts, with `world.removeQuery`. Before, each run of the mount effect left one more query registered on the world, which the world kept updating on every spawn, destroy and component change. Production builds run the mount effect once, so there the only change is that the query is removed at unmount (#1027).
