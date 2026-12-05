import type {SpatialObjectDefinition} from './spatial-entry.js';

export const SPATIAL_OBJECT_DEPTH_DIAGNOSTIC = 'component.spatial.depth_unverified';
export const SPATIAL_OBJECT_DEPTH_MESSAGE = 'A scene object needs visible geometry with measurable depth in its local coordinates.';
export const SPATIAL_OBJECT_DEPTH_REPAIR = 'Add depth to the mesh or use a frame effect for flat artwork.';

type Point = [number, number, number];

const relativePrecision = 1e-5;

/** Measure the geometry consumed by the host, including only vertices that can contribute to a rendered face. */
export function evaluateSpatialObjectDepth(object: SpatialObjectDefinition) {
  const points = surfacePoints(object);
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  const boundsDiagonal = points.length ? length(subtract(max, min)) : 0;
  const normalizedDepth = boundsDiagonal > 0 ? planeDeparture(points) / boundsDiagonal : 0;
  const lookAt: Point = points.length ? [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ] : [0, 0, 0];
  const radius = Math.max(boundsDiagonal * 1.7, 0.01);
  const views = ([0, 20] as const).map(azimuthDegrees => {
    const angle = azimuthDegrees * Math.PI / 180;
    const eye: Point = [
      lookAt[0] + radius * Math.sin(angle),
      lookAt[1] + radius / 6,
      lookAt[2] + radius * Math.cos(angle),
    ];
    return {frame: 0, azimuthDegrees, eye, lookAt, verticalFovDegrees: 44, width: 640, height: 360};
  });
  return {
    version: 'promptframe-spatial-object-depth/v1' as const,
    verified: normalizedDepth > relativePrecision,
    surfaceVertices: points.length,
    normalizedDepth,
    views,
  };
}

function surfacePoints(object: SpatialObjectDefinition): Point[] {
  const points: Point[] = [];
  for (const part of object.geometry) {
    if (part.kind === 'box') {
      for (const x of [-0.5, 0.5]) {
        for (const y of [-0.5, 0.5]) {
          for (const z of [-0.5, 0.5]) {
            points.push([part.center[0] + part.size[0] * x,
              part.center[1] + part.size[1] * y, part.center[2] + part.size[2] * z]);
          }
        }
      }
      continue;
    }
    const used = new Set<number>();
    for (const [a, b, c] of part.triangles) {
      const ab = subtract(part.vertices[b]!, part.vertices[a]!);
      const ac = subtract(part.vertices[c]!, part.vertices[a]!);
      const bc = subtract(part.vertices[c]!, part.vertices[b]!);
      const longestEdge = Math.max(length(ab), length(ac), length(bc));
      if (length(cross(ab, ac)) <= longestEdge ** 2 * Number.EPSILON * 32) continue;
      used.add(a);
      used.add(b);
      used.add(c);
    }
    for (const index of used) points.push(part.vertices[index]!);
  }
  return points;
}

function planeDeparture(points: Point[]): number {
  const origin = points[0]!;
  let axis: Point = [0, 0, 0];
  let axisLength = 0;
  for (const point of points) {
    const offset = subtract(point, origin);
    const distance = length(offset);
    if (distance > axisLength) {
      axis = offset;
      axisLength = distance;
    }
  }
  if (axisLength === 0) return 0;
  let normal: Point = [0, 0, 0];
  let normalLength = 0;
  for (const point of points) {
    const candidate = cross(axis, subtract(point, origin));
    const area = length(candidate);
    if (area > normalLength) {
      normal = candidate;
      normalLength = area;
    }
  }
  if (normalLength <= axisLength ** 2 * relativePrecision) return 0;
  let departure = 0;
  for (const point of points) {
    const [x, y, z] = subtract(point, origin);
    const distance = Math.abs(normal[0] * x + normal[1] * y + normal[2] * z) / normalLength;
    departure = Math.max(departure, distance);
  }
  return departure;
}

function subtract(left: Point, right: Point): Point {
  return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

function cross(left: Point, right: Point): Point {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0],
  ];
}

function length(point: Point): number {
  return Math.hypot(...point);
}
