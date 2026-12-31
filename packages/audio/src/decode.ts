import type { AudioBufferLike, AudioContextLike } from './audio-manager.js';

/**
 * A context that has `decodeAudioData`. `Input` is what its decoder takes besides an
 * `ArrayBuffer`: `number | string` for `react-native-audio-api`, whose contexts also
 * take a bundled asset's module id and a file path or URL.
 */
export interface DecodingContext<Input = ArrayBuffer> extends AudioContextLike {
  decodeAudioData(data: Input | ArrayBuffer): PromiseLike<AudioBufferLike>;
}

/**
 * True when the context can decode sound files, which narrows it to a `DecodingContext`.
 *
 * It checks that the decoder exists, not what the decoder takes. Name the inputs only
 * when the context is known to take them: `canDecode<number | string>(ctx)` for a
 * native `react-native-audio-api` context.
 */
export function canDecode<Input = ArrayBuffer>(
  ctx: AudioContextLike,
): ctx is DecodingContext<Input> {
  return typeof ctx.decodeAudioData === 'function';
}

/**
 * One sound file: its bytes, or another input the context's decoder takes. It can be a
 * promise, such as a `fetch` that reads the file.
 */
export type SoundSource<Input = ArrayBuffer> =
  | Input
  | ArrayBuffer
  // A promise of either, such as a `fetch` that reads the file.
  | PromiseLike<Input | ArrayBuffer>;

/** What `decodeSounds` resolves to. Both maps are in the order the sources were given. */
export interface DecodedSounds<K extends string = string> {
  /** The buffer of every source that decoded, under its source's name. */
  buffers: Map<K, AudioBufferLike>;
  /** For every source that did not decode, what its promise or the decoder rejected with. */
  failures: Map<K, unknown>;
}

/**
 * Decodes named sound files into buffers of the same names, for `SFXPool.register`
 * and `Music.register`.
 *
 * - All sources are decoded at the same time. The promise resolves when each has
 *   decoded or failed, and it never rejects.
 * - A source that fails is listed in `failures` and is absent from `buffers`; the
 *   other sources are not affected. A source fails when its own promise rejects, and
 *   when the decoder rejects or throws.
 */
export async function decodeSounds<K extends string, Input = ArrayBuffer>(
  ctx: DecodingContext<Input>,
  sources: Readonly<Record<K, SoundSource<NoInfer<Input>>>>,
): Promise<DecodedSounds<K>> {
  const names: K[] = [];
  const pending: Promise<AudioBufferLike>[] = [];
  for (const name in sources) {
    names.push(name);
    pending.push(decodeOne(ctx, sources[name]));
  }

  const buffers = new Map<K, AudioBufferLike>();
  const failures = new Map<K, unknown>();
  const settled = await Promise.allSettled(pending);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const result = settled[i];
    if (name === undefined || result === undefined) continue;
    if (result.status === 'rejected') failures.set(name, result.reason);
    else buffers.set(name, result.value);
  }
  return { buffers, failures };
}

// An async function, so a decoder that throws instead of returning a promise is a rejection too.
async function decodeOne<Input>(
  ctx: DecodingContext<Input>,
  source: SoundSource<Input>,
): Promise<AudioBufferLike> {
  return ctx.decodeAudioData(await source);
}
