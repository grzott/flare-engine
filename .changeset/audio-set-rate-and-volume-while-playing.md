---
'@flare-engine/audio': patch
---

**Added:** `setRate(value, rampSeconds?)` and `setVolume(value, rampSeconds?)` on `SFXHandle` (the
handle `SFXPool.play` returns) and on `Music`, for its current track (#511). One looping source can
now follow a value, such as an engine note that rises with speed.

- **Ramp.** With `rampSeconds` omitted the value is assigned at once. A finite, positive
  `rampSeconds` ramps linearly from the present value over that many seconds on the context clock.
  Any other `rampSeconds` assigns at once.
- **`setVolume`** sets the per-voice gain that the `volume` option of `SFXPool.play` sets, and on
  `Music` the track's own gain, which starts at 1. The gain of the output node the pool or player is
  connected to still multiplies it.
- **`setRate`** is a no-op when the audio node has no `playbackRate` param, as the `rate` option is.
- **No-ops.** Both do nothing once an `SFXPool` voice has stopped, been evicted or ended, and on
  `Music` when no track is current. The next `Music.play` or `crossfadeTo` starts its track at
  volume 1 and the node's own rate.
- **Running ramps are not cancelled.** A call made while an earlier ramp runs is scheduled alongside
  it. That includes the fade-in of `Music.crossfadeTo`, which still ends at 1.
- **Asynchronous sources.** A `setRate` made before the source resolves is kept and assigned,
  without a ramp, when the source starts.

**Type change:** `AudioBufferSourceNodeLike.playbackRate` is now `AudioParamLike` instead of
`{ value: number }`, and stays optional. A Web Audio or `react-native-audio-api` node satisfies it.
A hand-written source node that declares `playbackRate` as a bare `{ value }` object no longer
type-checks: add `setValueAtTime` and `linearRampToValueAtTime` to it, or drop the property.

<!-- symbols-ok: setRate, setVolume, playbackRate, rampSeconds, crossfadeTo -->
<!-- `setRate` and `setVolume` are members of `SFXHandle` and `Music`, `playbackRate` is a member of
`AudioBufferSourceNodeLike`, `rampSeconds` is a parameter name, and `crossfadeTo` is a member of
`Music`. -->
