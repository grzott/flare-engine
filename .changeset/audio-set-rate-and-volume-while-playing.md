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
  When that param has only a `value`, every change is assigned at once.
- **No-ops.** Both do nothing once an `SFXPool` voice has stopped, been evicted or ended, and on
  `Music` when no track is current. The next `Music.play` or `crossfadeTo` starts its track at
  volume 1 and the node's own rate.
- **Running ramps end.** A call made while an earlier ramp runs ends that ramp and starts from the
  value it has reached. That includes the fade-in of `Music.crossfadeTo`, and `crossfadeTo` does the
  same to a ramp on the outgoing track.
- **Asynchronous sources.** A `setRate` made before the source resolves is kept and assigned,
  without a ramp, when the source starts.

**Types:**

- `AudioParamLike` gains the optional methods `cancelAndHoldAtTime` and `cancelScheduledValues`. Web
  Audio and `react-native-audio-api` params have at least one. On a hand-written param with neither,
  a ramp that is still running can override a later call.
- `AudioBufferSourceNodeLike.playbackRate` also accepts the methods of `AudioParamLike`, all optional,
  so it can ramp. A hand-written node with a bare `{ value }` object still type-checks.
- `SFXHandle` has two more required methods. Code that writes its own `SFXHandle`, such as a test
  fake, has to add them.

Widens: audio: AudioBufferSourceNodeLike.playbackRate

<!-- symbols-ok: setRate, setVolume, playbackRate, rampSeconds, crossfadeTo, cancelAndHoldAtTime, cancelScheduledValues -->
<!-- `setRate` and `setVolume` are members of `SFXHandle` and `Music`, `playbackRate` is a member of
`AudioBufferSourceNodeLike`, `rampSeconds` is a parameter name, `crossfadeTo` is a member of `Music`,
and `cancelAndHoldAtTime` and `cancelScheduledValues` are members of `AudioParamLike`. -->
