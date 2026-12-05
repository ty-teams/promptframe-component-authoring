import {describe, expect, it} from 'vitest';
import {defaultProps, propsSchema} from './schema';

describe('split-view effect props', () => {
  it('starts with an equal view split and accepts the full width of either side', () => {
    expect(defaultProps.divider).toBe(0.5);
    expect(propsSchema.parse({divider: 0}).divider).toBe(0);
    expect(propsSchema.parse({divider: 1}).divider).toBe(1);
    expect(propsSchema.safeParse({divider: -1}).success).toBe(false);
  });
});
