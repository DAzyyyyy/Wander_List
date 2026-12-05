import { describe, expect, it } from 'vitest';
import {
  BUDGET_MAX_YUAN,
  BUDGET_MIN_YUAN,
  budgetToRatio,
  budgetAllocation,
  formatYuan,
  perPersonPerDay,
  ratioToBudget,
  suggestedBudget,
} from './budget';

describe('滑杆刻度', () => {
  it('两端是最小 / 最大值', () => {
    expect(ratioToBudget(0)).toBe(BUDGET_MIN_YUAN);
    expect(ratioToBudget(1)).toBe(BUDGET_MAX_YUAN);
    expect(ratioToBudget(-0.2)).toBe(BUDGET_MIN_YUAN);
    expect(ratioToBudget(1.5)).toBe(BUDGET_MAX_YUAN);
  });

  it('1 万以下 100 元一档，以上 1000 元一档', () => {
    for (let r = 0; r <= 1; r += 0.01) {
      const v = ratioToBudget(r);
      expect(v % (v < 10_000 ? 100 : 1000)).toBe(0);
    }
  });

  it('单调不减', () => {
    let prev = 0;
    for (let r = 0; r <= 1; r += 0.005) {
      const v = ratioToBudget(r);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('来回换算能回到同一个值（出口检查要能拖到 6000）', () => {
    for (const v of [500, 3000, 6000, 9900, 20_000, 100_000]) {
      expect(ratioToBudget(budgetToRatio(v))).toBe(v);
    }
  });
});

describe('suggestedBudget', () => {
  it('国内每人每天 600', () => {
    expect(suggestedBudget(3, 4, false)).toBe(7200);
  });

  it('国外每人每天 1500，超上限截断', () => {
    expect(suggestedBudget(2, 5, true)).toBe(15_000);
    expect(suggestedBudget(20, 14, true)).toBe(BUDGET_MAX_YUAN);
  });
});

describe('展示', () => {
  it('千分位', () => {
    expect(formatYuan(6000)).toBe('¥6,000');
    expect(formatYuan(100_000)).toBe('¥100,000');
  });

  it('人均每天向下取整', () => {
    expect(perPersonPerDay(6000, 3, 4)).toBe(500);
    expect(perPersonPerDay(1000, 3, 1)).toBe(333);
  });
});


describe('预算分配参考', () => {
  it('各项合计等于总预算，调低预算时不出现负数', () => {
    for (const total of [500, 1800, 3600, 6000, 100000]) {
      const rows = budgetAllocation(total, 3600);
      expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(total);
      expect(rows.every((row) => row.amount >= 0)).toBe(true);
    }
  });
  it('超过建议预算后，新增金额分配给住宿、餐饮和购物', () => {
    const base = budgetAllocation(3600, 3600);
    const higher = budgetAllocation(4600, 3600);
    expect(higher[0]).toEqual(base[0]);
    expect(higher[2]).toEqual(base[2]);
    expect(higher[1].amount - base[1].amount).toBe(300);
    expect(higher[3].amount - base[3].amount).toBe(300);
    expect(higher[4].amount - base[4].amount).toBe(400);
  });
});
