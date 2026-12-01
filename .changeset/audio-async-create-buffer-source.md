---
'@flare-engine/audio': minor
---

**Breaking:** `AudioContextLike.createBufferSource()` now returns
`AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>` (#178, ADR-0012 row 10), so
a context whose `createBufferSource()` resolves asynchronously satisfies that member, and `SFXPool`
and `Music` play through it. The `react-native-audio-api` web context is the case ADR-0012 names.

**Migration:** `await` the result, or narrow it, wherever your code calls `createBufferSource()`
itself through `AudioContextLike`. A context that returns a node at once still satisfies the type.
One such context needs an edit: a `createBufferSource()` that returns an object literal whose
methods read `this`. With no annotation, `this` there now has the union type, so annotate it, as in
`start(this: AudioBufferSourceNodeLike) { … }`.

What `SFXPool` and `Music` do with each kind of result:

- **A node.** It is used at once, inside `play()` or `crossfadeTo()`, as before.
- **A thenable.** The voice is claimed at once: `SFXPool.play` returns its handle and the voice
  counts in `activeCount` and toward polyphony, and `Music.playing` reports the track. The source is
  connected and started when the thenable resolves. Until then the sound is silent.
- **A source that resolves too late.** If its voice was stopped in the meantime, the source is never
  connected or started. That covers the handle's `stop()`, `SFXPool.stopAll()`, a polyphony
  eviction, `Music.stop()`, and a `Music.play()` or `Music.crossfadeTo()` of another track.
- **A thenable that rejects.** The voice is freed: `activeCount` drops, or `Music.playing` becomes
  `null`. The rejection reason is not reported.
- **Timing.** `PlaySFXOptions` are read during `play()`, and `delay` counts from that call, so a
  source that resolves after the scheduled time starts at once. `Music.crossfadeTo` schedules both
  ramps at the call. A source that resolves during the fade joins it part-way up, and both ramps
  still end together.
- **`crossfadeTo` over a track whose source has not resolved.** That track is dropped, since there
  is nothing to fade out. A track already fading out from an earlier crossfade keeps its fade.

<!-- symbols-ok: activeCount, playing, delay, stopAll -->
<!-- `activeCount` and `stopAll` are members of `SFXPool`, `playing` is a member of `Music`, and
`delay` is a field of `PlaySFXOptions`. -->
