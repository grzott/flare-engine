---
'@flare-engine/audio': patch
---

**With `react-native-audio-api`, memory no longer grows with every sound played.** The library keeps a source's `onEnded` handler, and through it the node and its audio state, until the handler is taken off, and `SFXPool` and `Music` never took it off. They now do when the sound has ended. A sound that was stopped was kept as well: `SFXHandle.stop`, `SFXPool.stopAll`, an evicted voice, `Music.stop` and `Music.play` over another track disconnected it in the same call, and the library finishes a source only while it renders it. On native such a voice now stays connected until the library reports its end, which it does at its next render; it is silent from that render on, and it does not count toward `activeCount` or the polyphony. Stopped while the context is suspended, it is let go of after the context resumes.

Measured on a Pixel 7 with `react-native-audio-api` 0.11.7 and React Native 0.88.1, in a release build: 3,000 plays of a 40 ms sound, then a garbage collection. The app's native heap was 12 MB before. After sounds that ended by themselves it was 2.1 GB with 0.5.1 and 37 MB with this fix; after looping sounds that were stopped, 2.1 GB and 41 MB. Until the JavaScript engine collects, the heap still rises: it reached about 250 MB during the runs with the fix. Nodes with a DOM-style `onended`, as in a browser, are handled as before.

Four smaller fixes:

- **`Music.crossfadeTo` starts the incoming track from silence when another call follows at once.** A param reads back what was last rendered, so a `setVolume` with a ramp, or a second `crossfadeTo`, made before the first render took the incoming track's volume to be 1 and played it at full volume. This also happened whenever the context was suspended. The gain is now assigned 0 first.
- **`Channel.volume` ignores `NaN`** and keeps the volume it had. It used to pass `NaN` on to the gain.
- **`new SFXPool(NaN)` throws**, as 0 and negative values do. It used to make a pool with no limit.
- **`renderSynth` stays within [-1, 1] when a sweep goes below 0 Hz.** A `saw` left that range without bound. `synthSampleCount` returns 0 for a sample rate that is not finite and above 0, where it returned a negative count or `NaN`.

<!-- symbols-ok: onEnded, onended, activeCount -->
