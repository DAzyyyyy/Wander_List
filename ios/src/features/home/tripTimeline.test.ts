import { describe, expect, it } from 'vitest';
import { splitTrips, tripPeriod } from './tripTimeline';

const item = (id: string, start: string, end: string) => ({
  id,
  trip: { start_date: start, end_date: end },
});

describe('trip timeline', () => {
  it('derives status from actual dates', () => {
    expect(tripPeriod(item('a', '2026-11-19', '2026-11-21').trip, '2026-11-20')).toBe('ongoing');
    expect(tripPeriod(item('b', '2026-11-22', '2026-11-24').trip, '2026-11-20')).toBe('future');
    expect(tripPeriod(item('c', '2026-11-10', '2026-11-12').trip, '2026-11-20')).toBe('past');
  });

  it('sorts future ascending and past newest first', () => {
    const result = splitTrips([
      item('future-2', '2026-12-10', '2026-12-12'),
      item('past-1', '2026-10-01', '2026-10-03'),
      item('future-1', '2026-11-20', '2026-11-23'),
      item('past-2', '2026-11-01', '2026-11-03'),
    ], '2026-11-20');
    expect(result.future.map((x) => x.id)).toEqual(['future-1', 'future-2']);
    expect(result.past.map((x) => x.id)).toEqual(['past-2', 'past-1']);
  });
});
