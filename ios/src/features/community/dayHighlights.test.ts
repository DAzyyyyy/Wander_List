import { describe, expect, it } from 'vitest';
import { COMMUNITY_TRIPS } from './recommendations';
import { dayHighlight } from './dayHighlights';

describe('community route highlights', () => {
  it('describes each curated day in both languages', () => {
    for (const trip of COMMUNITY_TRIPS) {
      for (let i = 0; i < trip.days.length; i++) {
        expect(dayHighlight(trip.id, i, 'zh')).toBeTruthy();
        expect(dayHighlight(trip.id, i, 'en')).toBeTruthy();
      }
    }
  });
});
