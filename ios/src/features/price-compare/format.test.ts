import { describe, expect, it } from 'vitest';
import type { HotelQuote } from './api';
import {
  bestValueHotelIndex, cheapestPricedIndex, destinationIata, priceLabel, providerLabel,
} from './format';

describe('price compare formatting', () => {
  it('never renders a missing price as zero', () => {
    expect(priceLabel(null, 'CNY')).toBe('待查价');
    expect(priceLabel(89_000, 'CNY')).toBe('¥890');
  });

  it('maps providers and demo destination airports', () => {
    expect(providerLabel('google_flights')).toBe('Google Flights');
    expect(providerLabel('travelpayouts')).toBe('Aviasales');
    expect(destinationIata('东京')).toBe('NRT');
  });

  it('finds the first priced quote after fallback results', () => {
    expect(cheapestPricedIndex([{ price_cents: null }, { price_cents: 10_000 }])).toBe(1);
  });

  it('uses rating per cent for hotel value', () => {
    const base = {
      provider: 'booking', currency: 'CNY', lat: null, lng: null,
      distance_to_center_m: null, deep_link: 'https://example.com', web_fallback: 'https://example.com',
    };
    const quotes: HotelQuote[] = [
      { ...base, title: 'A', rating: 4.8, price_cents: 120_000 },
      { ...base, title: 'B', rating: 4.5, price_cents: 80_000 },
    ];
    expect(bestValueHotelIndex(quotes)).toBe(1);
  });
});
