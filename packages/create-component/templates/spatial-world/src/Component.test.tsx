import {describe, expect, it} from 'vitest';
import {spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';
import {defaultProps, propsSchema} from './schema';
import {pathFor} from './stage/timeline';
import {world} from './world';

describe('one-take world', () => {
  it('declares a world that brings its own look', () => {
    const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
    expect(entry.kind).toBe('scene_object');
    expect(propsSchema.parse(defaultProps)).toEqual(defaultProps);
  });

  it('gives the same camera for a frame no matter which frame came before', () => {
    const path = pathFor(world, {});
    const middle = path.timeline.total / 2;
    const first = path.cameraAt(middle);
    path.cameraAt(path.timeline.total);
    path.cameraAt(0);
    expect(path.cameraAt(middle)).toEqual(first);
    expect([...first.eye, ...first.look, first.fov].every(Number.isFinite)).toBe(true);
  });
});
