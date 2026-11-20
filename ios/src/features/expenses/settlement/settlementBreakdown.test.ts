import { describe, expect, it } from 'vitest';
import type { SettlementExpense } from './settlementApi';
import { buildCategoryBreakdown, buildMemberLedger } from './settlementBreakdown';

function expense(overrides: Partial<SettlementExpense>): SettlementExpense {
  return {
    id: 'expense-1',
    expense_date: '2026-11-20',
    category: 'food',
    title: '晚餐',
    amount_cents: 10_000,
    currency: 'CNY',
    payer_id: 'alice',
    created_at: '2026-11-20T18:00:00Z',
    expense_shares: [
      { user_id: 'alice', share_cents: 5_000 },
      { user_id: 'bob', share_cents: 5_000 },
    ],
    ...overrides,
  };
}

describe('settlement breakdown', () => {
  it('groups expenses by category and sorts by amount', () => {
    const slices = buildCategoryBreakdown([
      expense({ amount_cents: 12_000 }),
      expense({ id: 'expense-2', category: 'shopping', amount_cents: 8_000 }),
      expense({ id: 'expense-3', category: 'food', amount_cents: 4_000 }),
    ]);

    expect(slices.map((slice) => slice.category)).toEqual(['food', 'shopping']);
    expect(slices[0].amountCents).toBe(16_000);
    expect(slices[0].percentage).toBeCloseTo(2 / 3);
    expect(slices.reduce((sum, slice) => sum + slice.percentage, 0)).toBeCloseTo(1);
  });

  it('calculates how much each member paid, consumed, and should receive', () => {
    const ledgers = buildMemberLedger([
      expense({}),
      expense({
        id: 'expense-2',
        amount_cents: 6_000,
        payer_id: 'bob',
        expense_shares: [
          { user_id: 'alice', share_cents: 3_000 },
          { user_id: 'bob', share_cents: 3_000 },
        ],
      }),
    ], ['alice', 'bob']);

    expect(ledgers.find((item) => item.userId === 'alice')).toEqual({
      userId: 'alice', paidCents: 10_000, shareCents: 8_000, netCents: 2_000,
    });
    expect(ledgers.find((item) => item.userId === 'bob')).toEqual({
      userId: 'bob', paidCents: 6_000, shareCents: 8_000, netCents: -2_000,
    });
  });
});
