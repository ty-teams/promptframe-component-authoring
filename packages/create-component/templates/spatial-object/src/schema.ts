import {z} from 'zod';

export const propsSchema = z.object({
  azimuthDegrees: z.number().min(-180).max(180).describe('Inspection camera angle around the object in degrees.').default(0),
});
export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
