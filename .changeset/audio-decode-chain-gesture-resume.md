---
'@flare-engine/audio': patch
---

Sound files can now be loaded and played with the package's own types. Everything here is an addition.

`AudioContextLike` has a new optional member, `decodeAudioData`, which takes an `ArrayBuffer` and resolves to a buffer. It is optional, as `createBuffer` is, so a hand-written context still type-checks. `canDecode` is the type guard for a context that has it, and `DecodingContext` is the type it narrows to. A `react-native-audio-api` context also decodes a bundled asset by its module id and a file by its path or URL: `canDecode<number | string>(ctx)` says so, and the sources can then be those.

`decodeSounds` decodes named sources, each an `ArrayBuffer`, another input the context's decoder takes, or a promise of either (`SoundSource`), into buffers of the same names for `SFXPool.register` and `Music.register`. It resolves to `DecodedSounds`, a map of buffers and a map of failures, and never rejects: a source that fails is listed with its reason and the others still decode.

`playChain` plays a start sound once and a loop that begins when the start ends, scheduled on the audio clock through the `delay` option of `SFXPool.play`. The `ChainHandle` it returns has `release`, which stops both and plays a stop sound once; a second `release` does nothing. The names are a `SoundChain`, of which only `loop` is required, and `PlayChainOptions` sets the volume of its sounds.

`resumeOnFirstGesture` is for the web, where a browser keeps a context suspended until the visitor clicks, taps or presses a key. It resumes a suspended context on the first such event and returns its teardown; on a context that is not suspended it does nothing. It listens on the `GestureTargetLike` it is given, such as `document`, so the package still refers to no DOM global.

The README shows a file being loaded and played, and says which formats were measured on `react-native-audio-api` 0.11.7 (#1064).
