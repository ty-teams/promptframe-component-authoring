import {z} from 'zod';

export const SPATIAL_COMPONENT_ENTRY_VERSION = 'promptframe-spatial-component-entry/v1' as const;
export const SPATIAL_COMPONENT_PROGRAM_VERSION = 'promptframe-spatial-component-entry/v2' as const;

const contractVersion = z.literal(SPATIAL_COMPONENT_ENTRY_VERSION);
const slotName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const declaredNames = z.array(slotName).min(1).max(16).refine(
  names => new Set(names).size === names.length,
  'Declare each name once.',
);

const coordinate = z.number().finite().min(-10000).max(10000);
const point = z.tuple([coordinate, coordinate, coordinate]);
const dimension = z.number().finite().positive().max(10000);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const box = z.object({
  kind: z.literal('box'),
  center: point,
  size: z.tuple([dimension, dimension, dimension]),
  color,
}).strict();
const mesh = z.object({
  kind: z.literal('mesh'),
  vertices: z.array(point).min(3).max(2048),
  triangles: z.array(z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ])).min(1).max(4096),
  color,
}).strict();

export const spatialObjectDefinitionSchema = z.object({
  geometry: z.array(z.discriminatedUnion('kind', [box, mesh])).min(1).max(32, 'A scene object supports at most 32 geometry parts.'),
  anchors: z.array(z.object({name: slotName, position: point}).strict()).min(1).max(16),
}).strict().superRefine(({geometry, anchors}, context) => {
  if (new Set(anchors.map(anchor => anchor.name)).size !== anchors.length) {
    context.addIssue({code: 'custom', path: ['anchors'], message: 'Declare each anchor once.'});
  }
  for (const [index, part] of geometry.entries()) {
    if (part.kind !== 'mesh') continue;
    for (const [face, triangle] of part.triangles.entries()) {
      if (new Set(triangle).size !== 3 || triangle.some(vertex => vertex >= part.vertices.length)) {
        context.addIssue({code: 'custom', path: ['geometry', index, 'triangles', face],
          message: 'A triangle must use three distinct vertex indices from this mesh.'});
      }
    }
  }
});

const fraction = z.number().finite().min(0).max(1);
const poseKey = z.object({at: fraction, offset: point, rotationDegrees: point}).strict();
const orbitKey = z.object({
  at: fraction,
  azimuthDegrees: coordinate,
  elevation: coordinate,
  radius: dimension,
}).strict();
function normalizedTrack<T extends z.ZodType<{at: number}>>(key: T) {
  return z.array(key).min(2).max(128).refine(
    keys => keys[0]?.at === 0 && keys.at(-1)?.at === 1
      && keys.every((entry, index) => index === 0 || entry.at > keys[index - 1]!.at),
    'Use strictly ordered keys including both 0 and 1.',
  );
}

const events = z.array(z.object({id: slotName, at: fraction, kind: z.literal('contact')}).strict())
  .max(32).refine(list => new Set(list.map(event => event.id)).size === list.length, 'Use unique event IDs.');

export const spatialMotionDefinitionSchema = z.discriminatedUnion('target', [
  z.object({
    target: z.literal('object'), keyframes: normalizedTrack(poseKey), events,
  }).strict(),
  z.object({
    target: z.literal('camera'), keyframes: normalizedTrack(orbitKey), events,
  }).strict(),
]);

export type SpatialObjectDefinition = z.infer<typeof spatialObjectDefinitionSchema>;
export type SpatialMotionDefinition = z.infer<typeof spatialMotionDefinitionSchema>;

const legacySpatialComponentEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    contractVersion,
    kind: z.literal('scene_object'),
    anchors: declaredNames,
    object: spatialObjectDefinitionSchema,
  }).strict(),
  z.object({
    contractVersion,
    kind: z.literal('frame_effect'),
    views: declaredNames,
  }).strict(),
  z.object({
    contractVersion,
    kind: z.literal('scene_transition'),
  }).strict(),
  z.object({
    contractVersion,
    kind: z.literal('motion'),
    motion: spatialMotionDefinitionSchema,
  }).strict(),
]).superRefine((entry, context) => {
  if (entry.kind === 'scene_object' && (entry.anchors.length !== entry.object.anchors.length
    || entry.anchors.some(name => !entry.object.anchors.some(anchor => anchor.name === name)))) {
    context.addIssue({code: 'custom', path: ['object', 'anchors'], message: 'Provide a position for each declared anchor.'});
  }
});

const bindingName = z.string().trim().min(1);
const bindingNames = z.array(bindingName).refine(
  names => new Set(names).size === names.length,
  'Use unique binding names.',
);
const hdrPassSchema = z.object({
  surface: z.literal('linear-hdr'),
  exportName: z.literal('createHdrPass'),
  output: z.enum(['linear-hdr', 'display-srgb']),
  needsDepth: z.boolean().default(false),
}).strict();
const programVersion = z.literal(SPATIAL_COMPONENT_PROGRAM_VERSION);

export const programEntryV2 = z.object({
  contractVersion: programVersion,
  kind: z.literal('scene_object'),
  scope: z.enum(['object', 'world']),
  exportName: z.literal('createSpatial'),
  anchors: bindingNames.default([]),
  assets: bindingNames.default([]),
  lookPass: hdrPassSchema.optional(),
}).strict();

export const hdrEffectEntryV2 = hdrPassSchema.extend({
  contractVersion: programVersion,
  kind: z.literal('frame_effect'),
}).strict();

export const motionEntryV2 = z.object({
  contractVersion: programVersion,
  kind: z.literal('motion'),
  exportName: z.literal('createMotion'),
}).strict();

const audioEntryObject = z.object({
  contractVersion: programVersion,
  kind: z.literal('audio'),
  exportName: z.literal('createAudio'),
  mode: z.enum(['one_shot', 'track']),
  channels: z.union([z.literal(1), z.literal(2)]).default(1),
  maxDurationSeconds: z.number().positive().max(30),
}).strict();

function checkAudioDuration(entry: z.infer<typeof audioEntryObject>, context: z.RefinementCtx) {
  if (entry.mode === 'one_shot' && entry.maxDurationSeconds > 10) {
    context.addIssue({code: 'custom', path: ['maxDurationSeconds'], message: 'A one-shot sound is limited to 10 seconds.'});
  }
}

export const audioEntryV2 = audioEntryObject.superRefine(checkAudioDuration);
export type AudioEntryV2 = z.infer<typeof audioEntryV2>;

export const AUDIO_SAMPLE_RATE = 48_000 as const;
export const audioSeedSchema = z.number().int().min(0).max(0xffff_ffff);

export function audioFrameCount(durationSeconds: number): number {
  const frames = Math.round(durationSeconds * AUDIO_SAMPLE_RATE);
  if (!Number.isFinite(durationSeconds) || durationSeconds > 30 || frames < 1) {
    throw new Error('audio.invalid_input');
  }
  return frames;
}

export function defaultAudioSeed(sessionId: string, cueId: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(`${sessionId}:${cueId}`)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

export function createSeededAudioRandom(seed: number): () => number {
  if (!audioSeedSchema.safeParse(seed).success) throw new Error('audio.invalid_input');
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const spatialComponentEntrySchema = z.union([
  legacySpatialComponentEntrySchema,
  z.discriminatedUnion('kind', [programEntryV2, hdrEffectEntryV2, motionEntryV2, audioEntryObject])
    .superRefine((entry, context) => {
      if (entry.kind === 'audio') checkAudioDuration(entry, context);
    }),
]);

export type LegacySpatialComponentEntry = z.infer<typeof legacySpatialComponentEntrySchema>;
export type SpatialComponentEntry = z.infer<typeof spatialComponentEntrySchema>;

/** Bind an authored track to a local timeline and preserve the identity of each event across retiming. */
export function bindSpatialMotion(definition: SpatialMotionDefinition, bindingId: string, durationFrames: number) {
  if (!Number.isSafeInteger(durationFrames) || durationFrames < 2) {
    throw new RangeError('A motion binding needs at least two frames.');
  }
  const frameAt = (fraction: number) => Math.round(fraction * (durationFrames - 1));
  function bindKeys<T extends {at: number}>(keys: T[]) {
    const keyframes = keys.map(({at, ...pose}) => ({frame: frameAt(at), ...pose}));
    if (keyframes.some((key, index) => index > 0 && key.frame === keyframes[index - 1]!.frame)) {
      throw new RangeError('Extend the motion: separate keyframes round to the same frame.');
    }
    return keyframes;
  }
  const events = definition.events.map(({id, at, kind}) => ({bindingId, eventId: id, kind, frame: frameAt(at)}));
  return definition.target === 'object'
    ? {target: definition.target, keyframes: bindKeys(definition.keyframes), events}
    : {target: definition.target, keyframes: bindKeys(definition.keyframes), events};
}

export function sampleSpatialMotion(binding: ReturnType<typeof bindSpatialMotion>, localFrame: number) {
  if (!Number.isSafeInteger(localFrame) || localFrame < 0) throw new RangeError('Use a nonnegative local frame.');
  function sample<T extends {frame: number}>(keys: T[]) {
    const right = keys.findIndex(key => key.frame > localFrame);
    const from = keys[right === -1 ? keys.length - 1 : right - 1]!;
    const to = keys[right] ?? from;
    const t = from === to ? 0 : (localFrame - from.frame) / (to.frame - from.frame);
    return {from, to, mix: (a: number, b: number) => a + (b - a) * t};
  }
  if (binding.target === 'object') {
    const {from, to, mix} = sample(binding.keyframes);
    const blend = ([x,y,z]: [number, number, number], next: [number, number, number]): [number, number, number] => [
      mix(x,next[0]), mix(y,next[1]), mix(z,next[2]),
    ];
    return {target: binding.target, offset: blend(from.offset, to.offset), rotationDegrees: blend(from.rotationDegrees, to.rotationDegrees)};
  }
  const {from, to, mix} = sample(binding.keyframes);
  return {target: binding.target, azimuthDegrees: mix(from.azimuthDegrees, to.azimuthDegrees),
    elevation: mix(from.elevation, to.elevation), radius: mix(from.radius, to.radius)};
}
