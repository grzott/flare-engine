---
'@flare-engine/input': patch
---

`InputManager.pollGamepads` now disconnects a pad whose slot is missing from the polled array. It updated only the slots the array had, so when a source returned a shorter array than on the poll before, the pads past its end kept their last state: still `connected`, buttons still pressed, axes at their last values, and no `justReleased`. `createWebGamepadSource` passes on the length `navigator.getGamepads()` returns and returns an empty array when that function is missing, so it can shrink. A pad past the end of the array now reads the same as one reported as `null`: `connected` is `false`, the axes are 0, and a button that was held gets `justReleased` for that poll.

Each call to `InputManager.pollGamepads` therefore describes every slot, and its TSDoc now says to poll one source per `InputManager` per frame. A loop that polls two sources into one `InputManager` changes behaviour where the first returns a shorter array than the second: the first poll now disconnects the pads past its end and the second reconnects them, so a held button reads `justPressed` on every frame, where before it read it once. That already happened when the first source reported those slots as `null`.

The TSDoc of `InputManager`, `resetPointerFrame` and `resetButtonFrame` said to reset the per-frame flags before game logic or at the start of the frame. Events arrive between frames, so a reset there clears `justPressed`, `justReleased`, the pointer `delta` and the keyboard and gamepad edges before the logic reads them. They now say to call `update()` once per frame after game logic has read the input, which is where `GameView` and `createHeadlessContext` call it, and the README example shows that order. No behaviour changed.

<!-- symbols-ok: justReleased, justPressed, navigator.getGamepads -->
