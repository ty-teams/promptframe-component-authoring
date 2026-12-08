import assert from 'node:assert/strict';
import test from 'node:test';
import {renderAudioEntry, type CreateAudio} from '../src/audio.js';

const context = {channels: 2 as const, durationSeconds: 0.001, props: {}, seed: 23, events: [], mode: 'track' as const};

test('audio host produces repeatable 48 kHz 24-bit stereo WAV with exact frames', async () => {
  const tone: CreateAudio<{}> = ({random}) => ({
    channels: [Float32Array.from({length: 48}, () => random() / 2), new Float32Array(48).fill(-0.3)],
  });
  const a = await renderAudioEntry(tone, context);
  const b = await renderAudioEntry(tone, context);
  assert.deepEqual(a.wav, b.wav);
  assert.notDeepEqual(a.wav, (await renderAudioEntry(tone, {...context, seed: 24})).wav);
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
  await assert.rejects(renderAudioEntry(() => ({channels: [valid.subarray(1), valid]}), context), /pcm_size_mismatch/);
  await assert.rejects(renderAudioEntry(() => ({channels: [new Float32Array(48), new Float32Array(48)]}), context),
    /silent_output.*preview-props\.json/);
  await assert.rejects(renderAudioEntry(() => ({channels: [new Float32Array(48).fill(Infinity), valid]}), context), /nonfinite_pcm/);
});

test('audio seed is the exact uint32 and both author random inputs share and restore the same stream', async () => {
  const original = Math.random;
  const seed = 0xffff_ffff;
  const render: CreateAudio<{}> = async (scope) => {
    assert.equal(scope.seed, seed);
    assert.equal(Math.random, scope.random);
    const left = Float32Array.from({length: 48}, (_, i) => (i % 2 ? Math.random() : scope.random()) * .5);
    await Promise.resolve();
    assert.equal(Math.random, scope.random);
    return {channels: [left, left]};
  };
  const a = await renderAudioEntry(render, {...context, seed});
  assert.equal(Math.random, original);
  const b = await renderAudioEntry(render, {...context, seed});
  assert.deepEqual(a.wav, b.wav);
  await assert.rejects(renderAudioEntry(() => {throw Error('owned failure');}, context), /owned failure/);
  assert.equal(Math.random, original);
  for (const invalid of [-1, 1.5, 0x1_0000_0001, NaN]) {
    await assert.rejects(renderAudioEntry(render, {...context, seed: invalid}), /audio.invalid_input/);
  }
});

test('track events are ordered, bounded and unique and one-shot rejects any events', async () => {
  const events = [
    {eventId: 'z', kind: 'contact', timeSeconds: 0.0002},
    {eventId: 'b', kind: 'contact', timeSeconds: 0.0001},
    {eventId: 'a', kind: 'contact', timeSeconds: 0.0001},
  ];
  const render: CreateAudio<{}> = ({events: received}) => {
    assert.deepEqual(received.map(event => event.eventId), ['a', 'b', 'z']);
    assert(Object.isFrozen(received));
    assert(received.every(Object.isFrozen));
    const pcm = new Float32Array(48).fill(0.3);
    return {channels: [pcm, pcm]};
  };
  assert.equal((await renderAudioEntry(render, {...context, events})).frames, 48);
  assert.deepEqual(events.map(event => event.eventId), ['z', 'b', 'a']);
  await assert.rejects(renderAudioEntry(render, {...context, mode: 'one_shot', events}), /audio.events_not_allowed/);
  for (const invalid of [[...events, {...events[0]!}], [{...events[0]!, timeSeconds: 0.001}],
    [{...events[0]!, timeSeconds: Infinity}], Array.from({length: 65}, (_, index) => ({...events[0]!, eventId: String(index)}))]) {
    await assert.rejects(renderAudioEntry(render, {...context, events: invalid}), /audio.invalid_input/);
  }
});
