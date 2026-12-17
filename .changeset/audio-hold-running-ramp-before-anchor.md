---
'@flare-engine/audio': patch
---

**Fixed:** `setRate`, `setVolume` and `Music.crossfadeTo` now end a ramp that is still running
0.1 ms before the context's `currentTime`, and no longer exactly at it (#980). The value they
schedule next is still placed at `currentTime`, and the values a param ends at are the same.

- **Why.** A reading of the `react-native-audio-api` 0.11.7 source says that a ramp held at
  `currentTime` is computed once more at its old target before the newly scheduled value is taken
  up: one sample for a gain, one render of 128 frames for `playbackRate`. A fade from 1 to 0 that
  is cut at 0.75 would give that one sample at 0. This comes from the source and from a model of
  it in this package's tests. It has not been heard or measured on a device.
- **What changes in the calls.** A param with `cancelAndHoldAtTime` now gets
  `cancelAndHoldAtTime(currentTime - 0.0001)`, or `cancelAndHoldAtTime(0)` when `currentTime` is
  below 0.0001. Web Audio clamps a time in the past to `currentTime`, so nothing changes there.
  The fallback call `cancelScheduledValues(currentTime)` is unchanged.

<!-- symbols-ok: setRate, setVolume, crossfadeTo, currentTime, playbackRate, cancelAndHoldAtTime, cancelScheduledValues -->
<!-- `setRate` and `setVolume` are members of `SFXHandle` and `Music`, `crossfadeTo` is a member of
`Music`, `currentTime` is a member of `AudioContextLike`, `playbackRate` is a member of
`AudioBufferSourceNodeLike`, and `cancelAndHoldAtTime` and `cancelScheduledValues` are members of
`AudioParamLike`. -->
