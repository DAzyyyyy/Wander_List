import { describe, expect, it } from 'vitest';
import { findExactDestination, popularDestinations, searchLocalDestinations } from './destinations';

const cities = (q: string, market: 'domestic' | 'overseas') => searchLocalDestinations(q, market).map((d) => d.city);

describe('searchLocalDestinations', () => {
  it('中文前缀', () => {
    expect(cities('成', 'domestic')).toEqual(['成都']);
  });

  it('拼音 / 英文，大小写和空格不敏感', () => {
    expect(cities('ChengDu', 'domestic')).toEqual(['成都']);
    expect(cities('tok', 'overseas')).toEqual(['东京']);
    expect(cities('New York', 'overseas')).toEqual(['纽约']);
  });

  it('按市场过滤：国内搜不到东京', () => {
    expect(cities('东京', 'domestic')).toEqual([]);
  });

  it('前缀匹配排在包含匹配前面', () => {
    // "京" 是京都的前缀，也被东京包含
    expect(cities('京', 'overseas')).toEqual(['京都', '东京']);
  });

  it('空输入不出联想，limit 生效', () => {
    expect(cities('  ', 'domestic')).toEqual([]);
    expect(searchLocalDestinations('a', 'overseas', 3)).toHaveLength(3);
  });
});

describe('findExactDestination', () => {
  it('完整城市名能对上，带出国家代码', () => {
    expect(findExactDestination(' 东京 ', 'overseas')?.country).toBe('JP');
    expect(findExactDestination('东', 'overseas')).toBeUndefined();
  });
});

describe('popularDestinations', () => {
  it('国内第一个是成都（demo 城市）', () => {
    expect(popularDestinations('domestic')[0].city).toBe('成都');
  });
});
