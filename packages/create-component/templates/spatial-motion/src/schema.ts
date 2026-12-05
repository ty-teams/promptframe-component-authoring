import {z} from 'zod';

export const propsSchema = z.object({
  actionSeconds: z.number().min(0.5).max(3).describe('Duration of the authored movement in seconds.').default(2),
  subjectId: z.string().min(1).max(80).describe('Identity of the object used for this preview binding.').default('tile-a'),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/).describe('Preview color for the bound subject.').default('#3ab3a6'),
});
export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
