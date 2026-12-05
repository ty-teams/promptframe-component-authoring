import {describe, expect, it} from 'vitest';
import {defaultProps, propsSchema} from './schema';

describe('spatial transition props', () => {
  it('uses a constant-speed wipe by default and rejects an unbounded curve', () => {
    expect(defaultProps.curve).toBe(1);
    expect(propsSchema.safeParse({curve: 0}).success).toBe(false);
  });
});
