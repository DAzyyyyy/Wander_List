import { describe, expect, it } from 'vitest';
import { clothingAdvice, weatherDescription } from './weather';

describe('weather guidance', () => {
  it('uses apparent temperature to select clothing', () => {
    expect(clothingAdvice(2, 0, true)).toContain('厚外套');
    expect(clothingAdvice(28, 0, true)).toContain('轻薄');
  });
  it('adds weather-specific advice', () => {
    expect(clothingAdvice(18, 63, true)).toContain('带伞');
    expect(clothingAdvice(-2, 73, true)).toContain('湿滑');
    expect(weatherDescription(95, true)).toBe('雷雨');
  });
});
