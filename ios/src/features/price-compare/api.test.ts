import { describe, expect, it } from 'vitest';
import type { HotelQuote } from './api';
import { hotelBasePayload } from './selection';

function quote(overrides: Partial<HotelQuote> = {}): HotelQuote {
  return {
    provider: 'booking',
    title: 'Harbor Hotel',
    price_cents: 28000,
    currency: 'USD',
    lat: 35.68,
    lng: 139.76,
    rating: 4.6,
    distance_to_center_m: 850,
    deep_link: 'booking://hotel/1',
    web_fallback: 'https://example.com/hotel/1',
    ...overrides,
  };
}

describe('hotelBasePayload', () => {
  it('maps a selectable quote to the trip base contract', () => {
    expect(hotelBasePayload(quote())).toEqual({
      base_hotel_name: 'Harbor Hotel',
      base_lat: 35.68,
      base_lng: 139.76,
    });
  });

  it('rejects quotes without coordinates', () => {
    expect(hotelBasePayload(quote({ lat: null }))).toBeNull();
    expect(hotelBasePayload(quote({ lng: null }))).toBeNull();
  });
});
