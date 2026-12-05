import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  SPATIAL_COMPONENT_ENTRY_VERSION,
  componentManifestSchema,
} from '../dist/index.js';

const legacyManifest = JSON.parse(readFileSync(
  new URL('../../create-component/templates/react-remotion/manifest.json', import.meta.url),
  'utf8',
)
  .replaceAll('__COMPONENT_NAME__', 'test-component')
  .replaceAll('__DISPLAY_NAME__', 'Test Component')
  .replaceAll('__DESCRIPTION__', 'A component for manifest validation.'));

test('manifest retains one precise spatial role and leaves legacy entries unchanged', () => {
  assert.equal(Object.hasOwn(componentManifestSchema.parse(legacyManifest), 'spatialEntry'), false);
  const entries = [
    { kind: 'scene_object', anchors: ['origin', 'contact'] },
    { kind: 'frame_effect', views: ['left', 'right'] },
    { kind: 'scene_transition' },
    { kind: 'motion', target: 'camera' },
  ];
  for (const entry of entries) {
    const spatialEntry = { contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, ...entry };
    assert.deepEqual(componentManifestSchema.parse({ ...legacyManifest, spatialEntry }).spatialEntry, spatialEntry);
  }
});

test('manifest rejects incomplete inputs, duplicate names, wrong versions and claims outside the declared role', () => {
  const entries = [
    { kind: 'scene_object', anchors: [] },
    { kind: 'scene_object', anchors: ['origin'], views: ['source'] },
    { kind: 'frame_effect', views: ['left', 'left'] },
    { kind: 'frame_effect', views: ['../private'] },
    { kind: 'scene_transition', approved: true },
    { kind: 'motion', target: 'scene' },
    { kind: 'motion', target: 'camera', contractVersion: 'unrecognized-version' },
  ];
  for (const entry of entries) {
    const spatialEntry = { contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, ...entry };
    assert.equal(componentManifestSchema.safeParse({ ...legacyManifest, spatialEntry }).success, false, JSON.stringify(entry));
  }
});
