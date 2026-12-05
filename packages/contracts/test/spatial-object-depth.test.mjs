import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evaluateSpatialObjectDepth, spatialObjectDefinitionSchema} from '../dist/index.js';

const plane = [[-1, -1, -1], [1, -1, 1], [1, 1, 1], [-1, 1, -1]];
const faces = [[0, 1, 2], [0, 2, 3]];
const mesh = (vertices, triangles = faces) => ({kind: 'mesh', color: '#bb88cc', vertices, triangles});
const box = (center, size) => ({kind: 'box', color: '#bb88cc', center, size});
const measure = (...geometry) => evaluateSpatialObjectDepth(spatialObjectDefinitionSchema.parse({
  geometry,
  anchors: [{name: 'front', position: [0, 0, 9]}],
}));

test('rotated and coincident surfaces have no depth even with an off-plane anchor', () => {
  assert.equal(measure(mesh(plane)).verified, false);
  assert.equal(measure(mesh(plane), mesh([...plane].reverse())).verified, false);
});

test('unused vertices and zero-area faces cannot certify mesh depth', () => {
  const vertices = [...plane, [0, 0, 4], [0, 0, 6], [0, 0, 8]];
  const evidence = measure(mesh(vertices, [...faces, [4, 5, 6]]));
  assert.equal(evidence.verified, false);
  assert.equal(evidence.surfaceVertices, 4);
});

test('an indexed solid and three-dimensional typography pass the fixed-view contract', () => {
  const solid = mesh([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]);
  for (const evidence of [
    measure(solid),
    measure(box([-0.5, 0, 0], [0.2, 1.5, 0.3]), box([0.1, 0.6, 0], [1.2, 0.2, 0.3])),
    measure(box([0, 0, 0], [1, 1, 1])),
  ]) {
    assert.equal(evidence.verified, true);
    assert.deepEqual(evidence.views.map(({frame, azimuthDegrees, verticalFovDegrees}) => (
      [frame, azimuthDegrees, verticalFovDegrees]
    )), [[0, 0, 44], [0, 20, 44]]);
    assert.deepEqual(evidence.views[0].lookAt, evidence.views[1].lookAt);
    assert.notDeepEqual(evidence.views[0].eye, evidence.views[1].eye);
  }
});
