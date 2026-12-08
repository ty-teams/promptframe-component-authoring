import {z} from 'zod';

export const propsSchema = z.object({
  azimuthDegrees: z.number().min(-180).max(180).describe('Inspection camera angle around the object in degrees.').default(0),
  foldDegrees: z.number().finite().describe('Angle reached by the hinged panel at the end of the shot.').default(80),
});
export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
