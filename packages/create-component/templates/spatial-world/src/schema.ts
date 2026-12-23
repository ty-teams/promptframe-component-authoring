import {z} from 'zod';

/**
 * 能在作品里直接改的参数：只想改停留时长或文字时，改作品里的 props 就行，不用重新构建组件。
 * 键名就是 story.ts 里 beats 和 words 的名字，没写的用 story.ts 的值，所以换题材不用改这个文件。
 */
export const propsSchema = z.object({
  beats: z.record(z.number().min(0.5).max(30)).describe('每一段的秒数，只写要改的那几段，后面自动顺延。例如 {"sea": 6}').default({}),
  words: z.record(z.string().max(24)).describe('画面里的字，只写要改的那几处。例如 {"large": "约 9 天"}').default({}),
  seed: z.number().int().nonnegative().describe('随机布局的种子').default(20261223),
});
export type ComponentProps = z.infer<typeof propsSchema>;
export const defaultProps: ComponentProps = propsSchema.parse({});
