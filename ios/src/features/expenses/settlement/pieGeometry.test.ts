import { describe, expect, it } from 'vitest';
import { buildPieWedge } from './pieGeometry';

describe('buildPieWedge', () => {
  it('uses a large arc for a majority slice', () => {
    const wedge = buildPieWedge(50, 50, 40, 0, 0.75);
    expect(wedge.fullCircle).toBe(false);
    expect(wedge.path).toContain(' 0 1 1 ');
  });

  it('marks a 100 percent slice as a full circle', () => {
    expect(buildPieWedge(50, 50, 40, 0, 1)).toEqual({ path: '', fullCircle: true });
  });
});
