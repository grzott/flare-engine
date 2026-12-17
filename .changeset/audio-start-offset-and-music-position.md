---
'@flare-engine/audio': patch
---

**Added:** a sound or a music track can start part-way into its buffer, and `Music` reports how far
its current track has played, so a stopped track can resume where it was (#512).

- **`PlaySFXOptions.offset`** is the number of seconds into the buffer at which `SFXPool.play`
  starts the sound. It combines with `delay`.
- **`Music.play(name, loop, offset)`** takes the same offset as an optional third argument.
  `Music.crossfadeTo` still starts its track at the beginning.
- **`Music.position`** is a getter: the seconds into its buffer that the current track has reached.
  It is 0 when no track is current, which includes after `stop` and after a track that does not
  loop has ended. To resume a track, read `playing` and `position` before `stop`, then pass them to
  `play`.
- **How `position` is computed.** From the context clock, the start offset and the rates set
  through `Music.setRate`, ramps included. It is not read from the audio node. It stands still
  while the context is suspended. A looping track wraps at the buffer's `duration`; a track that
  does not loop stays at `duration` until it ends. Before an asynchronously created source
  resolves it is the start offset.
- **Clamping.** An offset that is `NaN`, zero or negative starts at the beginning. An offset past
  the buffer's end is clamped to `AudioBufferLike.duration`, looping or not: a sound or track that
  does not loop then ends at once, and a looping one starts from the beginning. A `duration` that
  is not a finite number sets no upper bound.
- **Calls on the node.** With an offset above 0 the source is started as `start(when, offset)`,
  where `when` is 0 unless `delay` schedules it. Without one, `start` is called exactly as before.

**Types:** `AudioBufferSourceNodeLike.start` gains an optional second parameter, `offset`. A
hand-written node whose `start` takes only `when` still type-checks, and ignores the offset.

Widens: audio: AudioBufferSourceNodeLike.start
Widens: audio: Music.play

<!-- symbols-ok: offset, delay, position, playing, duration, crossfadeTo -->
<!-- `offset` and `delay` are fields of `PlaySFXOptions`, `position` and `playing` are getters of
`Music`, `crossfadeTo` is a member of `Music`, and `duration` is a member of `AudioBufferLike`. -->
