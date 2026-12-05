import {z} from 'zod';

export const propsSchema = z.object({
  divider: z.number().min(0).max(1).describe('Horizontal position of the view divider as a fraction of the frame width.').default(0.5),
});

export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
