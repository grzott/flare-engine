# @flare-engine/audio

Web-Audio-shaped runtime audio — `AudioManager` (init / suspend / resume), `SFXPool` (pre-decoded buffers + polyphony cap), `Music` (single-track with crossfade), `createChannels` (master / sfx / music gain mixer), `renderSynth` (procedural SFX to PCM). Lifecycle is manual: call `suspend()`/`resume()` from your own background/foreground handler (see below).

## Install

```sh
bun add @flare-engine/audio
```

Native: pair with `react-native-audio-api` (Web Audio API on native). It is an optional peer, so
install it yourself in an app that plays audio on native (`bun add react-native-audio-api`); the
package never imports it. On web, the browser's `AudioContext` needs nothing installed.

## Usage

```ts
import { AudioManager, SFXPool, createChannels } from '@flare-engine/audio';
import type { AudioContextLike, AudioBufferLike } from '@flare-engine/audio';

// AudioContextLike is the engine's interface — obtain a real one from
// `new AudioContext()` (react-native-audio-api on native, the Web Audio global on web).
declare const ctx: AudioContextLike;
declare const shootBuffer: AudioBufferLike;

// One AudioContext, created lazily via the manager's factory.
const manager = new AudioManager();
manager.init(() => ctx);

// master ← sfx / music gain mixer.
const channels = createChannels(ctx);

// SFX pool: cap simultaneous voices, route through the sfx channel.
const sfx = new SFXPool(8);
sfx.connect(ctx, channels.get('sfx')!.node);

// Register pre-decoded buffers (decode with react-native-audio-api), then play.
sfx.register('shoot', shootBuffer);
sfx.play('shoot', { volume: 0.8, rate: 1.25 });
sfx.play('hit', { delay: 0.35 }); // start 350 ms from now on the audio clock
sfx.play('shoot', { offset: 0.1 }); // skip the first 100 ms of the buffer
```

## Resuming a music track

`Music.play` takes a start offset in seconds, and `Music.position` reports how far into its buffer the current track is. Read `playing` and `position` before `stop`: both reset when the track stops.

```ts
import type { Music } from '@flare-engine/audio';

declare const music: Music;

const track = music.playing;
const position = music.position;
music.stop();

// Later: carry on where it stopped.
if (track) music.play(track, true, position);
```

- An offset that is `NaN`, zero or negative starts at the beginning. One past the buffer's end is clamped to the buffer's `duration`, for `SFXPool.play` too: a sound that does not loop then ends at once, and a looping one starts from the beginning.
- `position` is computed from the context clock, the start offset and the rates set through `Music.setRate`, so it stands still while the context is suspended. It is not read from the audio node.
- A looping track's `position` wraps at the buffer's `duration`. It is 0 when no track is current.
- After `crossfadeTo`, which always starts its track at the beginning, `position` is that of the track fading in.

## Changing a playing sound

The handle `SFXPool.play` returns can change the rate and volume of its voice while it plays, so one looping source can follow a value. `Music` has the same two methods for its current track.

```ts
import type { Music, SFXPool } from '@flare-engine/audio';

declare const sfx: SFXPool;
declare const music: Music;
declare const speed: number; // 0..1

const engine = sfx.play('engine', { loop: true, volume: 0.6 });

// Each frame: glide to the new pitch over 50 ms instead of stepping.
engine?.setRate(0.8 + speed * 1.2, 0.05);
engine?.setVolume(0.4 + speed * 0.6, 0.05);

engine?.setRate(1); // no ramp: assigned at once

music.setVolume(0.3, 0.5); // duck the current track over half a second
music.setRate(0.5, 2); // slow it down over two seconds
```

- `setRate(value, rampSeconds?)` and `setVolume(value, rampSeconds?)` assign the value at once when `rampSeconds` is omitted. A finite, positive `rampSeconds` ramps linearly from the present value over that many seconds on the context clock; any other value assigns at once.
- `setVolume` sets the per-voice gain that the `volume` option sets (for `Music`, the track's own gain, which starts at 1). The channel the pool or player is connected to still multiplies it.
- `setRate` does nothing when the audio node has no `playbackRate` param, as with the `rate` option. When that param has only a `value`, every change is assigned at once.
- Both do nothing once the voice has stopped or ended, and on `Music` when no track is current. A new `Music` track starts at volume 1 and its own rate again.
- A later call ends a ramp that is still running and starts from the value it has reached. That includes the fade-in of `Music.crossfadeTo`. It needs a param with `cancelAndHoldAtTime` or `cancelScheduledValues`, which Web Audio and `react-native-audio-api` params have.
- With a context whose `createBufferSource()` resolves asynchronously, a `setRate` made before the source arrives is kept and assigned, without a ramp, when the source starts.

## Synthesised SFX

`renderSynth` renders a described sound (sine / square / saw / noise, ADSR envelope, linear frequency sweep) into a caller-owned mono `Float32Array`; `fillPCMBuffer` copies it into a buffer the context created.

```ts
import { fillPCMBuffer, renderSynth, synthSampleCount } from '@flare-engine/audio';
import type { AudioContextLike, SFXPool } from '@flare-engine/audio';

declare const ctx: AudioContextLike;
declare const sfx: SFXPool;

const rate = 44100;
const n = synthSampleCount(0.15, rate);
const pcm = new Float32Array(n);
renderSynth({ wave: 'square', frequency: 880, endFrequency: 220, duration: 0.15 }, rate, pcm);
const buffer = ctx.createBuffer?.(1, n, rate); // optional on AudioContextLike
if (buffer) {
  fillPCMBuffer(buffer, pcm);
  sfx.register('blip', buffer);
}
```

## Lifecycle (manual)

There is no automatic background/foreground handling — nothing subscribes to `AppState` or `visibilitychange` for you. Drive `suspend()`/`resume()` from your own lifecycle event:

```ts
import { AppState } from 'react-native';
import { AudioManager } from '@flare-engine/audio';

declare const manager: AudioManager;

AppState.addEventListener('change', (state) => {
  if (state === 'active') manager.resume();
  else manager.suspend();
});
```

On web, subscribe to `visibilitychange`:

```ts
import { AudioManager } from '@flare-engine/audio';

declare const manager: AudioManager;

document.addEventListener('visibilitychange', () => {
  document.hidden ? manager.suspend() : manager.resume();
});
```

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineaudio).

## License

Apache-2.0
