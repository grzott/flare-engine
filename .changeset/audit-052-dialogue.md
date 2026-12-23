---
'@flare-engine/dialogue': patch
---

An action can now stop the runner or start another graph. When an `ActionHandler` or an `onAction` listener called `stop()` or `start(otherGraph)`, the walk that had reached the action carried on with the runner's new state:

- After `stop()` on an action that leads to another node, a `TypeError` came out of the `start()`, `advance()` or `selectChoice()` that was running the walk.
- After `stop()` on an action with `next: null`, the runner ended up `'ended'` instead of `'idle'` and `onEnd` fired with an empty graph id.
- After `start(otherGraph)`, the old walk looked up its own next node id in the new graph once that graph's first line was out, and emitted a second line from it when the id existed there.

The walk now stops at that node: it emits nothing more and `onEnd` does not fire for it. The same holds when the condition resolver or the `onError` hook calls `stop()` or `start()`, and the resolver is then not asked about the remaining branch arms or choice options of that node. A walk nobody interrupts is unchanged.

One thing is as it was: when an `onAction` listener stops or replaces the walk, the `ActionHandler` is still called for that action once the listeners have returned, so the action's effect is not lost. After `stop()` it runs with the runner idle; after `start(otherGraph)` it runs when the other graph has already reached its first line or choice.

`updateTextReveal` no longer shows half a surrogate pair. The cursor counts UTF-16 code units, so an emoji or another character outside the Basic Multilingual Plane was on screen as a lone surrogate for one step of the cursor before it completed. It now appears whole when the cursor reaches its first half, and a line that ends in such a character is `complete` at that moment. A character made of several code points (a flag, a ZWJ sequence, a letter with combining marks) still appears one code point at a time.

<!-- symbols-ok: TypeError -->
