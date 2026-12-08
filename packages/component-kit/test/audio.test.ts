import assert from 'node:assert/strict';
import test from 'node:test';
import {renderAuthoredAudio, type CreateAudio} from '../src/audio.js';

const context = {channels: 2 as const, durationSeconds: 0.001, props: {}, seed: 23, events: []};

test('audio host produces repeatable 48 kHz 24-bit stereo WAV with exact frames', async () => {
  const tone: CreateAudio<{}> = ({random}) => ({
    channels: [Float32Array.from({length: 48}, () => random() / 2), new Float32Array(48).fill(-0.3)],
  });
  const a = await renderAuthoredAudio(tone, context);
  const b = await renderAuthoredAudio(tone, context);
  assert.deepEqual(a.wav, b.wav);
  assert.notDeepEqual(a.wav, (await renderAuthoredAudio(tone, {...context, seed: 24})).wav);
  const header = Buffer.from(a.wav);
  assert.equal(header.toString('ascii', 0, 4), 'RIFF');
  assert.equal(header.readUInt16LE(22), 2);
  assert.equal(header.readUInt32LE(24), 48000);
  assert.equal(header.readUInt16LE(34), 24);
  assert.equal(header.readUInt32LE(40), 48 * 2 * 3);
  assert.equal(a.onsetMs, 0);
});

test('audio host rejects wrong length, silence and nonfinite values', async () => {
  const valid = new Float32Array(48).fill(0.3);
  await assert.rejects(renderAuthoredAudio(() => ({channels: [valid.subarray(1), valid]}), context), /pcm_size_mismatch/);
  await assert.rejects(renderAuthoredAudio(() => ({channels: [new Float32Array(48), new Float32Array(48)]}), context), /silent_output/);
  await assert.rejects(renderAuthoredAudio(() => ({channels: [new Float32Array(48).fill(Infinity), valid]}), context), /nonfinite_pcm/);
});
