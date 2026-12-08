import {createSeededAudioRandom} from '@promptframe/contracts';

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

export const AUDIO_SAMPLE_RATE = 48_000 as const;

type AudioInput<P> = Omit<CreateAudioContext<P>, 'sampleRate' | 'random' | 'createOfflineContext'>;

/** Author checks and previews use the same PCM dimensions as render workers. */
export async function renderAuthoredAudio<P>(
  createAudio: CreateAudio<P>,
  input: AudioInput<P>,
  random = createSeededAudioRandom(input.seed),
) {
  const frames = Math.round(input.durationSeconds * AUDIO_SAMPLE_RATE);
  if (input.channels !== 1 && input.channels !== 2
    || !Number.isFinite(input.durationSeconds) || input.durationSeconds > 30 || frames < 1
    || !Number.isSafeInteger(input.seed)) {
    throw new Error('audio.invalid_input');
  }
  let createdContext = false;
  const result = await createAudio(Object.freeze({
    ...input,
    sampleRate: AUDIO_SAMPLE_RATE,
    events: Object.freeze(input.events.map(event => Object.freeze({...event}))),
    random,
    createOfflineContext: () => {
      if (createdContext) throw new Error('audio.offline_context_already_created');
      createdContext = true;
      return new OfflineAudioContext(input.channels, frames, AUDIO_SAMPLE_RATE);
    },
  }));
  const isAudioBuffer = typeof AudioBuffer !== 'undefined' && result instanceof AudioBuffer;
  const channels = isAudioBuffer
    ? Array.from({length: result.numberOfChannels}, (_, channel) => result.getChannelData(channel))
    : result && typeof result === 'object' && 'channels' in result ? result.channels : undefined;
  if ((isAudioBuffer && result.sampleRate !== AUDIO_SAMPLE_RATE) || !Array.isArray(channels)
    || channels.length !== input.channels
    || channels.some(channel => !(channel instanceof Float32Array) || channel.length !== frames)) {
    throw new Error('audio.pcm_size_mismatch');
  }
  return encodeAudioWav(channels, frames);
}

function encodeAudioWav(channels: Float32Array[], frames: number) {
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
  if (peak < 1 / 8_388_608) throw new Error('audio.silent_output');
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
