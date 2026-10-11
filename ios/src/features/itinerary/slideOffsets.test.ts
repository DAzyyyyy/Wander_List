import { describe, expect, it } from 'vitest';
import { slideOffsets } from './slideOffsets';

describe('slideOffsets', () => {
  it('往后一天：旧的向左滑出，新的从右滑入', () => {
    const o = slideOffsets(1, 2);
    expect(o.out).toBeLessThan(0);
    expect(o.in).toBeGreaterThan(0);
  });
  it('往前一天：方向相反', () => {
    const o = slideOffsets(3, 1);
    expect(o.out).toBeGreaterThan(0);
    expect(o.in).toBeLessThan(0);
  });
});
