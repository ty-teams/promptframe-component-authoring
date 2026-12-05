import {describe, expect, it} from 'vitest';
import {bindSpatialMotion, sampleSpatialMotion, spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';

describe('authored motion', () => {
  it('rebinds the track and places a contact at the matching pose after retiming', () => {
    const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
    expect(entry.kind).toBe('motion');
    if (entry.kind !== 'motion') return;
    const first = bindSpatialMotion(entry.motion, 'tile-a', 31);
    const second = bindSpatialMotion(entry.motion, 'tile-b', 61);
    expect(sampleSpatialMotion(second, 60)).toEqual(sampleSpatialMotion(first, 30));
    if (entry.motion.target === 'camera') return;
    expect(first.events[0]).toMatchObject({bindingId: 'tile-a', eventId: 'contact', frame: 23});
    expect(second.events[0]).toMatchObject({bindingId: 'tile-b', eventId: 'contact', frame: 47});
    expect(sampleSpatialMotion(second, 47)).toMatchObject({rotationDegrees: [90,0,0]});
    expect(sampleSpatialMotion(second, 46)).not.toMatchObject({rotationDegrees: [90,0,0]});
  });
});
