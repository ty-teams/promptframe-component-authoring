import {AUDIO_SAMPLE_RATE, audioFrameCount, createSeededAudioRandom, type AudioEntryV2} from '@promptframe/contracts';

export type AudioEvent = Readonly<{eventId: string; kind: string; timeSeconds: number}>;

export type CreateAudioContext<P> = {
  sampleRate: 48000;
  channels: 1 | 2;
  durationSeconds: number;
  props: P;
  seed: number;
  random(): number;
  events: ReadonlyArray<AudioEvent>;
  createOfflineContext(): OfflineAudioContext;
};

export type CreateAudioResult = AudioBuffer | {channels: Float32Array[]};
export type CreateAudio<P> = (context: CreateAudioContext<P>) => CreateAudioResult | Promise<CreateAudioResult>;

type AudioInput<P> = Omit<CreateAudioContext<P>, 'sampleRate' | 'random' | 'createOfflineContext'>
  & Pick<AudioEntryV2, 'mode'>;
let rendering = false;

/** Author checks and previews use the same PCM dimensions as render workers. */
export async function renderAudioEntry<P>(
  createAudio: CreateAudio<P>,
  input: AudioInput<P>,
) {
  const {mode, ...context} = input;
  const random = createSeededAudioRandom(input.seed);
  const frames = audioFrameCount(input.durationSeconds);
  if ((input.channels !== 1 && input.channels !== 2)
    || (mode !== 'one_shot' && mode !== 'track') || (mode === 'one_shot' && input.durationSeconds > 10)
    || !Array.isArray(input.events)) {
    throw new Error('audio.invalid_input');
  }
  if (mode === 'one_shot' && input.events.length) throw new Error('audio.events_not_allowed');
  if (input.events.length > 64) throw new Error('audio.invalid_input');
  const events = input.events.map(event => {
    if (!event || typeof event.eventId !== 'string' || !event.eventId
      || typeof event.kind !== 'string' || !event.kind
      || !Number.isFinite(event.timeSeconds) || event.timeSeconds < 0 || event.timeSeconds >= input.durationSeconds) {
      throw new Error('audio.invalid_input');
    }
    return Object.freeze({eventId: event.eventId, kind: event.kind, timeSeconds: event.timeSeconds});
  }).sort((a, b) => a.timeSeconds - b.timeSeconds || (a.eventId < b.eventId ? -1 : Number(a.eventId > b.eventId)));
  if (new Set(events.map(event => event.eventId)).size !== events.length) throw new Error('audio.invalid_input');

  let createdContext = false;
  if (rendering) throw new Error('audio.render_busy');
  rendering = true;
  const originalRandom = Math.random;
  let result: CreateAudioResult;
  try {
    Math.random = random;
    result = await createAudio(Object.freeze({
      ...context, sampleRate: AUDIO_SAMPLE_RATE, events: Object.freeze(events), random,
      createOfflineContext: () => {
        if (createdContext) throw new Error('audio.offline_context_already_created');
        createdContext = true;
        return new OfflineAudioContext(input.channels, frames, AUDIO_SAMPLE_RATE);
      },
    }));
  } finally {
    Math.random = originalRandom;
    rendering = false;
  }
  const output = result;
  const isAudioBuffer = typeof AudioBuffer !== 'undefined' && output instanceof AudioBuffer;
  const channels = isAudioBuffer
    ? Array.from({length: output.numberOfChannels}, (_, channel) => output.getChannelData(channel))
    : output && typeof output === 'object' && 'channels' in output ? output.channels : undefined;
  if ((isAudioBuffer && output.sampleRate !== AUDIO_SAMPLE_RATE) || !Array.isArray(channels)
    || channels.length !== input.channels
    || channels.some(channel => !(channel instanceof Float32Array) || channel.length !== frames)) {
    throw new Error('audio.pcm_size_mismatch');
  }
  const silent = mode === 'track' && events.length === 0
    ? 'audio.silent_output: 该整轨在没有事件时为静音。若它依赖事件，请在 preview-props.json 提供 events 作为验收输入。'
    : 'audio.silent_output';
  return encodeAudioWav(channels, frames, silent);
}

function encodeAudioWav(channels: Float32Array[], frames: number, silent: string) {
  const dataSize = frames * channels.length * 3;
  const wav = new Uint8Array(44 + dataSize);
  const header = new DataView(wav.buffer);
  const text = new TextEncoder();
  wav.set(text.encode('RIFF'), 0);
  header.setUint32(4, wav.length - 8, true);
  wav.set(text.encode('WAVEfmt '), 8);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels.length, true);
  header.setUint32(24, AUDIO_SAMPLE_RATE, true);
  header.setUint32(28, AUDIO_SAMPLE_RATE * channels.length * 3, true);
  header.setUint16(32, channels.length * 3, true);
  header.setUint16(34, 24, true);
  wav.set(text.encode('data'), 36);
  header.setUint32(40, dataSize, true);

  const waveform = new Array<number>(128).fill(0);
  let peak = 0;
  let energy = 0;
  let clipped = false;
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const value = channel[frame]!;
      if (!Number.isFinite(value)) throw new Error('audio.nonfinite_pcm');
      const sample = Math.max(-1, Math.min(1, value));
      clipped ||= sample !== value;
      const absolute = Math.abs(sample);
      peak = Math.max(peak, absolute);
      energy += sample * sample;
      const bin = Math.floor(frame * waveform.length / frames);
      waveform[bin] = Math.max(waveform[bin]!, absolute);
      const encoded = Math.round(sample * (sample < 0 ? 8_388_608 : 8_388_607));
      wav[offset++] = encoded & 255;
      wav[offset++] = (encoded >>> 8) & 255;
      wav[offset++] = (encoded >>> 16) & 255;
    }
  }
  if (peak < 1 / 8_388_608) throw new Error(silent);
  const onset = Math.min(...channels.map(channel => {
    const index = channel.findIndex(value => Math.abs(value) > peak / 10);
    return index < 0 ? frames : index;
  }));
  return {
    wav,
    frames,
    waveform,
    peakDbfs: 20 * Math.log10(peak),
    rms: Math.sqrt(energy / (frames * channels.length)),
    onsetMs: onset * 1_000 / AUDIO_SAMPLE_RATE,
    clipped,
  };
}
