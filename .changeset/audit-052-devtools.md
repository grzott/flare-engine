---
'@flare-engine/devtools': patch
---

Fixes around pausing in the devtools.

- `DevtoolsProvider` captures nothing while the loop's timescale is 0. A paused loop still emits `onUpdate`, so the provider kept capturing, and after `ringSize` paused updates the buffer held no frame from before the pause. Paused updates no longer count towards `captureInterval` either. One thing a long pause used to hide: `rewind()` does not drop the frames captured after the snapshot it restores, so after a resume a later `rewind` can reach back into them. A pause of `ringSize` updates had overwritten them.
- Unmounting `DevtoolsProvider` while its scrubber holds the loop paused now resumes the loop at the speed it had before the pause. Before, the timescale stayed 0 with no control left to resume it. A pause the game made itself, by setting the timescale to 0, is left as it is, also when the scrubber paused earlier and the game restarted the loop in between: the scrubber's pause ends when the loop next runs an update with a non-zero timescale. A change of `config.ringSize` during a pause keeps the loop paused, and a change of the `loop` prop resumes the old loop in the same way as an unmount.
- `TimeScrubber.resume()` on a loop that is running no longer overwrites the timescale with the speed saved at the last pause (1 if there was none). A slow-motion rate the game set after that pause is kept. On a paused loop it restores the saved speed, as before.
- `DevtoolsPanel` and `DevtoolsHUD` now re-render every 15 loop updates and after each of their buttons. They did not re-render on their own, so until a parent rendered or an entity was selected they showed the buffer depth, the pause state and the entity list of their last render.
- Docs: the Step button and `TimeScrubber.step()` only raise a flag. Nothing in the engine advances the simulation for it: the host polls `consumeStep()` and runs one tick itself. The README now says so, with an example.

<!-- symbols-ok: onUpdate, config.ringSize -->
