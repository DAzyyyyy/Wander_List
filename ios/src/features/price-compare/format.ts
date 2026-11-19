import type { HotelQuote } from './api';

const providerNames: Record<string, string> = {
  ctrip: '携程',
  google_flights: 'Google Flights',
  travelpayouts: 'Aviasales',
  booking: 'Booking.com',
  booking_com: 'Booking.com',
  amadeus: 'Amadeus',
};

const cityIata: Record<string, string> = {
  上海: 'PVG', 北京: 'PEK', 成都: 'CTU', 广州: 'CAN', 深圳: 'SZX',
  东京: 'NRT', 大阪: 'KIX', 首尔: 'ICN', 曼谷: 'BKK', 巴黎: 'CDG',
  伦敦: 'LHR', 纽约: 'JFK', 洛杉矶: 'LAX', 新加坡: 'SIN', 香港: 'HKG',
};

export function providerLabel(provider: string): string {
  return providerNames[provider.toLowerCase()] ?? provider.replaceAll('_', ' ');
}

export function priceLabel(priceCents: number | null, currency: string): string {
  if (priceCents === null) return '待查价';
  const symbol = currency === 'CNY' ? '¥' : `${currency} `;
  return `${symbol}${Math.round(priceCents / 100).toLocaleString('zh-CN')}`;
}

export function destinationIata(city: string): string {
  return cityIata[city.trim()] ?? '';
}

export function cheapestPricedIndex(quotes: { price_cents: number | null }[]): number {
  return quotes.findIndex((quote) => quote.price_cents !== null);
}

export function bestValueHotelIndex(quotes: HotelQuote[]): number {
  let bestIndex = -1;
  let bestScore = -Infinity;
  quotes.forEach((quote, index) => {
    if (quote.price_cents === null || quote.price_cents <= 0 || quote.rating === null) return;
    const score = quote.rating / quote.price_cents;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });
  return bestIndex;
}
