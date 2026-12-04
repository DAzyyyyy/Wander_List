import { describe, expect, it, vi } from 'vitest';
import { createLimiter, matchRank, normalizeName, placeKeyword, rankCandidates } from './placeMatch';

describe('placeKeyword', () => {
  it('strips the meal prefix from a chosen restaurant', () => {
    expect(placeKeyword('午餐 · 海后In Food We Trust')).toBe('海后In Food We Trust');
    expect(placeKeyword('晚餐 · 聚盈烤鸭家常菜(前门粮食街店)')).toBe('聚盈烤鸭家常菜(前门粮食街店)');
    expect(placeKeyword('Lunch · Din Tai Fung')).toBe('Din Tai Fung');
  });
  it('returns null for a meal with no restaurant', () => {
    expect(placeKeyword('晚餐')).toBeNull();
    expect(placeKeyword(' 午餐 ')).toBeNull();
    expect(placeKeyword('Dinner')).toBeNull();
  });
  it('leaves ordinary stops alone', () => {
    expect(placeKeyword('北京动物园')).toBe('北京动物园');
    expect(placeKeyword('午餐时间的胡同')).toBe('午餐时间的胡同');
  });
});

describe('matching', () => {
  it('ignores branch suffixes, spaces and punctuation', () => {
    expect(normalizeName('满姐饺子(德胜门店)')).toBe('满姐饺子');
    expect(normalizeName('海后 In Food We Trust（三里屯店）')).toBe('海后infoodwetrust');
  });
  it('ranks exact above prefix matches', () => {
    const wanted = [normalizeName('北京动物园')];
    expect(matchRank('北京动物园', wanted)).toBe(0);
    expect(matchRank('北京动物园-西门', wanted)).toBe(1);
    expect(matchRank('北京', wanted)).toBeNull();
    expect(matchRank('北京海洋馆', wanted)).toBeNull();
  });
  it('orders candidates exact first and skips unrelated places', () => {
    const items = [
      { poi_id: 'gate', name: '北京动物园(南门)停车场' },
      { poi_id: 'zoo', name: '北京动物园' },
      { poi_id: 'aqua', name: '北京海洋馆' },
    ];
    expect(rankCandidates(items, [normalizeName('北京动物园')])).toEqual(['zoo', 'gate']);
  });
});

describe('createLimiter', () => {
  it('runs at most N tasks at once and retries a failure once', async () => {
    vi.useFakeTimers();
    const run = createLimiter(2, 10);
    let inFlight = 0, peak = 0, calls = 0;
    const task = async () => { inFlight += 1; peak = Math.max(peak, inFlight); await Promise.resolve(); inFlight -= 1; return 1; };
    const flaky = async () => { calls += 1; if (calls === 1) throw new Error('504'); return 2; };
    const all = Promise.all([run(task), run(task), run(task), run(flaky)]);
    await vi.runAllTimersAsync();
    expect(await all).toEqual([1, 1, 1, 2]);
    expect(peak).toBeLessThanOrEqual(2);
    expect(calls).toBe(2);
    vi.useRealTimers();
  });
});
