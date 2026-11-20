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

export type AirportOption = {
  code: string;
  city: string;
  city_en: string | null;
  domestic: boolean;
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

export type TripTransportEstimate = {
  transport_mode: 'flight' | 'train' | 'other';
  departure_place: string;
  arrival_place: string;
  intercity_transport_cents: number;
  intercity_transport_source: 'manual' | 'travelpayouts';
};

export type TripLodgingBudget = {
  lodging_budget_cents: number;
  lodging_budget_source: 'manual';
};

type OptionsResponse<T> = { options: T[] };

export async function searchAirports(query: string, signal?: AbortSignal): Promise<AirportOption[]> {
  const result = await api.get<{ airports: AirportOption[] }>('/api/search/airports', {
    query: { q: query.trim() },
    signal,
  });
  return result.airports;
}

export async function searchFlights(input: {
  from: string;
  to: string;
  date: string;
  return_date?: string;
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

export async function updateTripTransport(
  tripId: string,
  estimate: TripTransportEstimate,
): Promise<void> {
  await api.patch(`/api/trips/${tripId}/transport`, estimate);
}

export async function updateTripLodgingBudget(
  tripId: string,
  budget: TripLodgingBudget,
): Promise<void> {
  await api.patch(`/api/trips/${tripId}/lodging-budget`, budget);
}
