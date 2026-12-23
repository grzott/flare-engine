export {
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioDestinationNodeLike,
  AudioManager,
  type AudioParamLike,
  type AudioState,
  type GainNodeLike,
  type PCMBufferLike,
} from './audio-manager.js';

export { type ChainHandle, type PlayChainOptions, playChain, type SoundChain } from './chain.js';
export { type Channel, type ChannelName, createChannels } from './channels.js';
export {
  canDecode,
  type DecodedSounds,
  type DecodingContext,
  decodeSounds,
  type SoundSource,
} from './decode.js';
export { type GestureTargetLike, resumeOnFirstGesture } from './gesture-resume.js';
export { Music } from './music.js';
export { type PlaySFXOptions, type SFXHandle, SFXPool } from './sfx-pool.js';
export {
  fillPCMBuffer,
  renderSynth,
  type SynthEnvelope,
  type SynthSound,
  type SynthWaveform,
  synthSampleCount,
} from './synth.js';
