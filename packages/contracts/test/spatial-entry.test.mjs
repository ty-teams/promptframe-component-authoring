import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  SPATIAL_COMPONENT_ENTRY_VERSION,
  SPATIAL_COMPONENT_PROGRAM_VERSION,
  audioEntryV2,
  audioFrameCount,
  audioSeedSchema,
  bindSpatialMotion,
  componentManifestSchema,
  defaultAudioSeed,
  hdrEffectEntryV2,
  motionEntryV2,
  programEntryV2,
  sampleSpatialMotion,
  spatialMotionDefinitionSchema,
  spatialObjectDefinitionSchema,
} from '../dist/index.js';
import {evaluatePromptFrameSecurityPolicySource} from '../dist/security-policy-evaluator.js';

const legacyManifest = JSON.parse(readFileSync(
  new URL('../../create-component/templates/react-remotion/manifest.json', import.meta.url),
  'utf8',
)
  .replaceAll('__COMPONENT_NAME__', 'test-component')
  .replaceAll('__DISPLAY_NAME__', 'Test Component')
  .replaceAll('__DESCRIPTION__', 'A component for manifest validation.'));

const object = {
  geometry: [{kind: 'box', center: [0, 0.5, 0], size: [0.5, 1, 0.25], color: '#103050'}],
  anchors: [{name: 'origin', position: [0, 0, 0]}, {name: 'contact', position: [0, 1, 0]}],
};
const orbit = {
  target: 'camera',
  keyframes: [
    {at: 0, azimuthDegrees: 0, elevation: 1, radius: 4},
    {at: 1, azimuthDegrees: 60, elevation: 1, radius: 4},
  ],
  events: [],
};

test('audio v2 defaults to mono and enforces its mode-specific duration and export', () => {
  const base = {contractVersion: SPATIAL_COMPONENT_PROGRAM_VERSION, kind: 'audio', exportName: 'createAudio'};
  const oneShot = {...base, mode: 'one_shot', maxDurationSeconds: 10};
  assert.equal(audioEntryV2.parse(oneShot).channels, 1);
  assert.equal(audioEntryV2.parse({...base, mode: 'track', maxDurationSeconds: 30, channels: 2}).channels, 2);
  assert.equal(componentManifestSchema.parse({...legacyManifest, spatialEntry: oneShot}).spatialEntry.kind, 'audio');
  for (const invalid of [{...oneShot, maxDurationSeconds: 10.001},
    {...base, mode: 'track', maxDurationSeconds: 30.001},
    {...oneShot, channels: 3}, {...oneShot, exportName: 'createMotion'}]) {
    assert.equal(audioEntryV2.safeParse(invalid).success, false);
  }
});

test('audio duration and default seed use the exact frame and uint32 contract', () => {
  assert.equal(audioFrameCount(0.001), 48);
  assert.equal(audioFrameCount(0.00101), 48);
  assert.equal(audioFrameCount(30), 1_440_000);
  assert.throws(() => audioFrameCount(30.01), /audio.invalid_input/);
  assert.throws(() => audioFrameCount(0), /audio.invalid_input/);
  assert.equal(audioSeedSchema.parse(0xffff_ffff), 0xffff_ffff);
  assert.equal(audioSeedSchema.safeParse(0x1_0000_0001).success, false);
  const seed = defaultAudioSeed('session', 'fold');
  assert.equal(audioSeedSchema.parse(seed), seed);
  assert.equal(defaultAudioSeed('session', 'fold'), seed);
  assert.notEqual(defaultAudioSeed('session', 'splash'), seed);
});

test('only audio entries reject direct offline context access and preserve other browser rules', () => {
  const file = 'src/audio.ts';
  const source = 'new globalThis.OfflineAudioContext(1, 24000, 48000);';
  const ids = (source, audioEntry) => evaluatePromptFrameSecurityPolicySource({file, source, audioEntry})
    .findings.map(finding => finding.ruleId);
  assert.ok(ids(source, true).includes('browser.offline_audio_context_direct'));
  assert.ok(!ids(source, false).includes('browser.offline_audio_context_direct'));
  assert.ok(ids('new AudioContext();', true).includes('browser.audio_context'));
  assert.ok(!ids('ctx.createOfflineContext();', true).length);
});

test('manifest retains one precise spatial role and leaves legacy entries unchanged', () => {
  assert.equal(Object.hasOwn(componentManifestSchema.parse(legacyManifest), 'spatialEntry'), false);
  const entries = [
    { kind: 'scene_object', anchors: ['origin', 'contact'], object },
    { kind: 'frame_effect', views: ['left', 'right'] },
    { kind: 'scene_transition' },
    { kind: 'motion', motion: orbit },
  ];
  for (const entry of entries) {
    const spatialEntry = { contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, ...entry };
    assert.deepEqual(componentManifestSchema.parse({ ...legacyManifest, spatialEntry }).spatialEntry, spatialEntry);
  }
});

test('manifest rejects incomplete inputs, duplicate names, wrong versions and claims outside the declared role', () => {
  const entries = [
    { kind: 'scene_object', anchors: [] },
    { kind: 'scene_object', anchors: ['origin'], object },
    { kind: 'scene_object', anchors: ['origin', 'contact'], object, views: ['source'] },
    { kind: 'scene_object', anchors: ['origin', 'contact'], object: {
      ...object, geometry: [{kind: 'mesh', color: '#fff000', vertices: [[0,0,0],[0,0,1],[0,1,0]], triangles: [[0,1,3]]}],
    } },
    { kind: 'frame_effect', views: ['left', 'left'] },
    { kind: 'frame_effect', views: ['../private'] },
    { kind: 'scene_transition', approved: true },
    { kind: 'motion', motion: {...orbit, target: 'scene'} },
    { kind: 'motion', motion: {...orbit, keyframes: orbit.keyframes.toReversed()} },
    { kind: 'motion', motion: orbit, contractVersion: 'unrecognized-version' },
  ];
  for (const entry of entries) {
    const spatialEntry = { contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, ...entry };
    assert.equal(componentManifestSchema.safeParse({ ...legacyManifest, spatialEntry }).success, false, JSON.stringify(entry));
  }
});

test('scene objects accept 32 geometry parts and explain a 33rd', () => {
  const geometry = Array.from({length: 32}, () => object.geometry[0]);
  assert.equal(spatialObjectDefinitionSchema.parse({...object, geometry}).geometry.length, 32);
  const result = spatialObjectDefinitionSchema.safeParse({
    ...object, geometry: [...geometry, object.geometry[0]],
  });
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues.map(issue => [issue.path, issue.message]), [
    [['geometry'], 'A scene object supports at most 32 geometry parts.'],
  ]);
});

test('program declarations encode their exports and bindings independently of the legacy geometry', () => {
  const shape = {contractVersion: SPATIAL_COMPONENT_PROGRAM_VERSION, kind: 'scene_object',
    scope: 'world', exportName: 'createSpatial'};
  const spatialEntry = programEntryV2.parse(shape);
  assert.deepEqual(spatialEntry, {...shape, anchors: [], assets: []});
  assert.deepEqual(componentManifestSchema.parse({...legacyManifest, spatialEntry}).spatialEntry, spatialEntry);
  const anchors = Array.from({length: 50}, (_, i) => `纸页 ${i + 1}`);
  assert.deepEqual(programEntryV2.parse({...shape, anchors}).anchors, anchors);
  assert.equal(programEntryV2.safeParse({...shape, assets: ['screen', ' screen ']}).success, false);
  assert.equal(programEntryV2.safeParse({...shape, object}).success, false);
  const hdr = {surface: 'linear-hdr', exportName: 'createHdrPass', output: 'display-srgb'};
  assert.equal(programEntryV2.parse({...shape, lookPass: hdr}).lookPass.needsDepth, false);
  assert.ok(hdrEffectEntryV2.safeParse({...hdr, contractVersion: shape.contractVersion, kind: 'frame_effect'}).success);
  assert.ok(motionEntryV2.safeParse({contractVersion: shape.contractVersion, kind: 'motion', exportName: 'createMotion'}).success);
  assert.equal(motionEntryV2.safeParse({contractVersion: shape.contractVersion, kind: 'motion', motion: orbit}).success, false);
});

test('object contact moves with its exact keyframe and preserves identity across retiming', () => {
  const definition = spatialMotionDefinitionSchema.parse({
    target: 'object',
    keyframes: [
      {at: 0, offset: [0, 0, 0], rotationDegrees: [0, 0, 0]},
      {at: 0.8, offset: [0, 0, 0], rotationDegrees: [90, 0, 0]},
      {at: 1, offset: [0, 0, 0], rotationDegrees: [90, 0, 0]},
    ],
    events: [{id: 'contact', at: 0.8, kind: 'contact'}],
  });
  for (const [length, frame] of [[31, 24], [61, 48]]) {
    const bound = bindSpatialMotion(definition, 'tile-slide', length);
    assert.equal(bound.keyframes[1].frame, frame);
    assert.deepEqual(bound.events, [{bindingId: 'tile-slide', eventId: 'contact', kind: 'contact', frame}]);
    assert.deepEqual(sampleSpatialMotion(bound, frame).rotationDegrees, [90,0,0]);
    assert.ok(sampleSpatialMotion(bound, frame - 1).rotationDegrees[0] < 90);
    assert.deepEqual(sampleSpatialMotion(bound, length + 12), sampleSpatialMotion(bound, length - 1));
  }
  assert.throws(() => bindSpatialMotion(definition, 'tile-slide', 2), /round to the same frame/);
  assert.deepEqual(bindSpatialMotion(orbit, 'new-subject', 31).keyframes.at(-1), {
    frame: 30, azimuthDegrees: 60, elevation: 1, radius: 4,
  });
});


test('only a declared information overlay opts into information layout treatment', () => {
  assert.equal(Object.hasOwn(componentManifestSchema.parse(legacyManifest), 'overlayRole'), false);
  for (const overlayRole of ['graphic','information']) {
    assert.equal(componentManifestSchema.parse({...legacyManifest,overlayRole}).overlayRole,overlayRole);
  }
  assert.equal(componentManifestSchema.safeParse({...legacyManifest,overlayRole:'unknown'}).success,false);
});
