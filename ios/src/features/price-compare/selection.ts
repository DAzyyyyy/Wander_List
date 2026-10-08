import type { HotelQuote, TripBaseHotel } from './api';

export function hotelBasePayload(quote: HotelQuote): TripBaseHotel | null {
  if (quote.lat === null || quote.lng === null) return null;
  return {
    base_hotel_name: quote.title,
    base_lat: quote.lat,
    base_lng: quote.lng,
  };
}
