import { describe, expect, it } from 'vitest';
import { currentStep, progressRatio, STEPS } from './progress';

describe('currentStep', () => {
  it('没有节点信息时按耗时估算', () => {
    expect(currentStep(0)).toBe(0);
    expect(currentStep(2000)).toBe(1);
    expect(currentStep(9000)).toBe(3);
  });

  it('估算最多停在最后一步，不会越界', () => {
    expect(currentStep(10 * 60_000)).toBe(STEPS.length - 1);
  });

  it('有 current_node 时以它为准', () => {
    expect(currentStep(0, 'schedule_days')).toBe(2);
    expect(currentStep(60_000, 'fetch_candidates')).toBe(1);
  });

  it('不认识的节点退回估算', () => {
    expect(currentStep(2000, 'some_new_node')).toBe(1);
    expect(currentStep(2000, null)).toBe(1);
  });
});

describe('progressRatio', () => {
  it('进行中不会到 100%', () => {
    expect(progressRatio(0, false)).toBe(0);
    expect(progressRatio(STEPS.length - 1, false)).toBeLessThan(1);
  });

  it('成功才是 100%', () => {
    expect(progressRatio(2, true)).toBe(1);
  });
});
