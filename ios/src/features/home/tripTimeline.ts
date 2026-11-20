import type { Trip } from '@/core/models';

export type TripPeriod = 'ongoing' | 'future' | 'past';

export function localDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function tripPeriod(trip: Pick<Trip, 'start_date' | 'end_date'>, today: string): TripPeriod {
  if (trip.end_date < today) return 'past';
  if (trip.start_date <= today) return 'ongoing';
  return 'future';
}

export function splitTrips<T extends { trip: Pick<Trip, 'start_date' | 'end_date'> }>(
  items: T[],
  today = localDateKey(),
): { future: T[]; past: T[] } {
  const future = items
    .filter((item) => tripPeriod(item.trip, today) !== 'past')
    .sort((a, b) => a.trip.start_date.localeCompare(b.trip.start_date));
  const past = items
    .filter((item) => tripPeriod(item.trip, today) === 'past')
    .sort((a, b) => b.trip.start_date.localeCompare(a.trip.start_date));
  return { future, past };
}
