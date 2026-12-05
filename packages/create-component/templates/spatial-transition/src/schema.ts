import {z} from 'zod';

export const propsSchema = z.object({
  curve: z.number().min(0.25).max(4).describe('Wipe speed curve. A value of 1 moves at constant speed.').default(1),
});

export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
