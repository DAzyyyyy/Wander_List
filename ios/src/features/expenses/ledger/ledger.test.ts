import { describe, expect, it } from 'vitest';
import { buildLedgerDays, defaultLedgerDate, shortDateLabel, tripDates, type LedgerExpense } from './ledger';

function expense(id: string, date: string, cents: number, createdAt = `${date}T10:00:00Z`): LedgerExpense {
  return { id, expense_date: date, category: 'food', title: id, amount_cents: cents, payer_id: 'u1', created_at: createdAt };
}

describe('tripDates', () => {
  it('lists every day including first and last, across a month boundary', () => {
    expect(tripDates('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('accepts timestamps and rejects bad ranges', () => {
    expect(tripDates('2026-12-23T00:00:00+00:00', '2026-12-23')).toEqual(['2026-12-23']);
    expect(tripDates('2026-12-25', '2026-12-23')).toEqual([]);
    expect(tripDates('nope', '2026-12-23')).toEqual([]);
  });
});

describe('shortDateLabel', () => {
  it('formats month and day without leading zeros', () => {
    expect(shortDateLabel('2026-01-05')).toBe('1月5日');
  });
});

describe('buildLedgerDays', () => {
  const dates = ['2026-12-23', '2026-12-24', '2026-12-25'];

  it('has an entry for every trip day, even with no expenses', () => {
    const days = buildLedgerDays(dates, [expense('a', '2026-12-24', 1200)], [], []);
    expect(days.map((d) => [d.dayIndex, d.expenses.length, d.totalCents])).toEqual([
      [1, 0, 0],
      [2, 1, 1200],
      [3, 0, 0],
    ]);
  });

  it('sums per day, keeps entry order, counts confirmations and settled days', () => {
    const days = buildLedgerDays(
      dates,
      [
        expense('late', '2026-12-23', 500, '2026-12-23T20:00:00Z'),
        expense('early', '2026-12-23', 1500, '2026-12-23T08:00:00Z'),
      ],
      [{ bill_date: '2026-12-23' }, { bill_date: '2026-12-23' }, { bill_date: '2026-12-24' }],
      ['2026-12-23'],
    );
    expect(days[0].expenses.map((e) => e.id)).toEqual(['early', 'late']);
    expect(days[0].totalCents).toBe(2000);
    expect(days[0].confirmed).toBe(2);
    expect(days[0].settled).toBe(true);
    expect(days[1].confirmed).toBe(1);
    expect(days[1].settled).toBe(false);
  });

  it('keeps expenses dated outside the trip, after the trip days', () => {
    const days = buildLedgerDays(dates, [expense('ticket', '2026-12-01', 99900)], [], []);
    expect(days.at(-1)).toMatchObject({ date: '2026-12-01', dayIndex: 0, totalCents: 99900 });
  });
});

describe('defaultLedgerDate', () => {
  const days = buildLedgerDays(['2026-12-23', '2026-12-24', '2026-12-25'], [], [], []);

  it('prefers the day the itinerary page was showing', () => {
    expect(defaultLedgerDate(days, 3, '2026-12-24')).toBe('2026-12-25');
  });

  it('falls back to today when it is a trip day, otherwise the first day', () => {
    expect(defaultLedgerDate(days, null, '2026-12-24')).toBe('2026-12-24');
    expect(defaultLedgerDate(days, 9, '2026-11-28')).toBe('2026-12-23');
    expect(defaultLedgerDate([], 1, '2026-11-28')).toBeNull();
  });
});
