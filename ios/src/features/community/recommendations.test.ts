import { describe, expect, it } from 'vitest';
import { COMMUNITY_TRIPS, communityTripById } from './recommendations';

describe('community recommendations', () => {
  it('provides complete 3–4 day bilingual routes', () => {
    expect(COMMUNITY_TRIPS.length).toBeGreaterThanOrEqual(4);
    for (const trip of COMMUNITY_TRIPS) {
      expect(trip.duration).toBeGreaterThanOrEqual(3);
      expect(trip.duration).toBeLessThanOrEqual(4);
      expect(trip.days).toHaveLength(trip.duration);
      expect(trip.cityZh).not.toBe('');
      expect(trip.cityEn).not.toBe('');
      for (const day of trip.days) {
        expect(day.stopsZh.length).toBeGreaterThanOrEqual(2);
        expect(day.stopsEn).toHaveLength(day.stopsZh.length);
      }
    }
  });

  it('finds routes by stable id', () => {
    const first = COMMUNITY_TRIPS[0];
    expect(communityTripById(first.id)).toBe(first);
    expect(communityTripById('missing')).toBeUndefined();
  });
});
