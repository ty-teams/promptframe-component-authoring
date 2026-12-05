import {describe, expect, it} from 'vitest';
import {spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';
import {propsSchema} from './schema';

describe('scene object', () => {
  it('keeps both named anchors and accepts both fixed inspection cameras', () => {
    const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
    expect(entry.kind).toBe('scene_object');
    if (entry.kind !== 'scene_object') return;
    expect(entry.object.anchors.map(anchor => anchor.name)).toEqual(['base', 'face']);
    expect(propsSchema.parse({azimuthDegrees: 0}).azimuthDegrees).toBe(0);
    expect(propsSchema.parse({azimuthDegrees: 20}).azimuthDegrees).toBe(20);
  });
});
