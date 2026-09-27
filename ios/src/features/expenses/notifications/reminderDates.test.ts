import { describe, expect, it } from 'vitest';

import { buildReminderDates } from './reminderDates';

function parts(date: Date) {
  return [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
  ];
}

describe('buildReminderDates', () => {
  it('creates one local reminder for every trip day', () => {
    const dates = buildReminderDates({
      startDate: '2026-09-27',
      endDate: '2026-09-29',
      reminderTime: '21:00:00',
      now: new Date(2026, 8, 27, 12, 0),
    });

    expect(dates.map(parts)).toEqual([
      [2026, 9, 27, 21, 0],
      [2026, 9, 28, 21, 0],
      [2026, 9, 29, 21, 0],
    ]);
  });

  it('skips reminder times that have already passed', () => {
    const dates = buildReminderDates({
      startDate: '2026-09-26',
      endDate: '2026-09-28',
      reminderTime: '21:00:00',
      now: new Date(2026, 8, 27, 21, 1),
    });

    expect(dates.map(parts)).toEqual([
      [2026, 9, 28, 21, 0],
    ]);
  });

  it('rejects an end date before the start date', () => {
    expect(() =>
      buildReminderDates({
        startDate: '2026-09-29',
        endDate: '2026-09-27',
        reminderTime: '21:00:00',
        now: new Date(2026, 8, 27, 12, 0),
      }),
    ).toThrow('Trip end date cannot be before start date');
  });
});
