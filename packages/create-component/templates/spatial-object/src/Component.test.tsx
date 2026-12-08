import {describe, expect, it} from 'vitest';
import * as three from 'three';
import {spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';
import {createSpatial} from './spatial';
import {propsSchema} from './schema';

describe('scene object', () => {
  it('updates the face anchor and replays the same sample after a seek', () => {
    const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
    expect(entry.kind).toBe('scene_object');
    if (entry.kind !== 'scene_object') throw new Error('Expected a scene object.');
    expect(entry.anchors).toEqual(['base', 'face']);
    const root = new three.Group();
    const scene = new three.Scene();
    scene.add(root);
    const unavailable = async (): Promise<never> => {throw new Error('Unexpected resource');};
    const instance = createSpatial({three, root, scene, signal: new AbortController().signal,
      device: {maxAnisotropy: 1, maxSamples: 1, floatColorTarget: false},
      assets: {bytes: unavailable, texture: unavailable, videoTexture: unavailable, model: unavailable, font: unavailable}});
    const props = propsSchema.parse({foldDegrees: 80});
    const fps = 30;
    const duration = 90;
    const at = (frame: number) => {
      instance.sample({frame, fps, worldFrame: frame, localFrame: frame,
        seconds: frame / fps, progress: frame / (duration - 1), seed: 1, props, beat: null});
      return instance.anchor('face')!.toArray();
    };
    const first = at(45);
    expect(at(0)).not.toEqual(first);
    expect(at(45)).toEqual(first);
    instance.dispose();
    expect(root.children).toEqual([]);
  });
});
