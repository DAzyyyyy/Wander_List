import { describe, expect, it } from 'vitest';
import { matchesExpenseDate, matchesSettlement } from './realtimeMatch';

describe('expense realtime matching', () => {
  it('only refreshes the visible bill date', () => {
    expect(matchesExpenseDate({ expense_date: '2026-09-30' }, '2026-09-30')).toBe(true);
    expect(matchesExpenseDate({ expense_date: '2026-09-29' }, '2026-09-30')).toBe(false);
  });
});

describe('settlement realtime matching', () => {
  it('matches daily settlements by date', () => {
    expect(matchesSettlement({ scope: 'daily', bill_date: '2026-09-30' }, 'daily', '2026-09-30')).toBe(true);
    expect(matchesSettlement({ scope: 'daily', bill_date: '2026-09-29' }, 'daily', '2026-09-30')).toBe(false);
  });

  it('matches final settlements without a bill date', () => {
    expect(matchesSettlement({ scope: 'final', bill_date: null }, 'final')).toBe(true);
    expect(matchesSettlement({ scope: 'daily', bill_date: null }, 'final')).toBe(false);
  });
});
