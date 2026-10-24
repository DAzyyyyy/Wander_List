import { describe, expect, it } from 'vitest';
import { shouldConvertToGcj } from './mapCoordPolicy';

describe('shouldConvertToGcj', () => {
  it('没有强制设置时，只有中国大陆时区才转', () => {
    expect(shouldConvertToGcj(undefined, 'Asia/Shanghai')).toBe(true);
    expect(shouldConvertToGcj('', 'Asia/Urumqi')).toBe(true);
    expect(shouldConvertToGcj(undefined, 'America/New_York')).toBe(false);
    expect(shouldConvertToGcj(undefined, 'Asia/Hong_Kong')).toBe(false);
    expect(shouldConvertToGcj(undefined, null)).toBe(false);
  });
  it('环境变量强制开 / 关优先于时区', () => {
    expect(shouldConvertToGcj('1', 'America/New_York')).toBe(true);
    expect(shouldConvertToGcj('0', 'Asia/Shanghai')).toBe(false);
  });
});
