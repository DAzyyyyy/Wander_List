import { api } from '@/core/network/apiClient';

export type FlightQuote = {
  provider: string;
  carrier: string | null;
  depart: string | null;
  arrive: string | null;
  stops: number | null;
  price_cents: number | null;
  currency: string;
  deep_link: string;
  web_fallback: string;
};

export type HotelQuote = {
  provider: string;
  title: string;
  price_cents: number | null;
  currency: string;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  distance_to_center_m: number | null;
  deep_link: string;
  web_fallback: string;
};

export type TripBaseHotel = {
  base_hotel_name: string;
  base_lat: number;
  base_lng: number;
};

type OptionsResponse<T> = { options: T[] };

export async function searchFlights(input: {
  from: string;
  to: string;
  date: string;
  pax: number;
}, signal?: AbortSignal): Promise<FlightQuote[]> {
  const result = await api.get<OptionsResponse<FlightQuote>>('/api/search/flights', {
    query: input,
    signal,
  });
  return result.options;
}

export async function searchHotels(input: {
  city: string;
  checkin: string;
  checkout: string;
  pax: number;
  pref: string;
}, signal?: AbortSignal): Promise<HotelQuote[]> {
  const result = await api.get<OptionsResponse<HotelQuote>>('/api/search/hotels', {
    query: input,
    signal,
  });
  return result.options;
}

export async function updateTripBaseHotel(tripId: string, hotel: TripBaseHotel): Promise<void> {
  await api.patch(`/api/trips/${tripId}/base`, hotel);
}
