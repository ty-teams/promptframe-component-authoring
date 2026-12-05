import {z} from 'zod';

export const SPATIAL_COMPONENT_ENTRY_VERSION = 'promptframe-spatial-component-entry/v1' as const;

const contractVersion = z.literal(SPATIAL_COMPONENT_ENTRY_VERSION);
const slotName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const declaredNames = z.array(slotName).min(1).max(16).refine(
  names => new Set(names).size === names.length,
  'Declare each name once.',
);

export const spatialComponentEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    contractVersion,
    kind: z.literal('scene_object'),
    anchors: declaredNames,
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
    target: z.enum(['object', 'camera']),
  }).strict(),
]);

export type SpatialComponentEntry = z.infer<typeof spatialComponentEntrySchema>;
