// 与 supabase/migrations/003_tables.sql 一一对应的行类型。
// Core/ 归 A 维护，D 需要新字段时提 PR @ A。
// 约定：uuid / date / time / timestamptz 都是 string（ISO8601 或 "HH:MM:SS"），金额是整数分。

export type Pace = 'chill' | 'balanced' | 'packed';
export type LodgingPref = 'hotel' | 'bnb' | 'hostel' | 'any';

export type Profile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  pace: Pace;
  daily_start: string; // "09:00:00"
  daily_end: string;
  meals_enabled?: string[];
  meal_pace?: "early" | "normal" | "late" | "flexible";
  weekday_start?: string | null;
  weekday_end?: string | null;
  weekend_start?: string | null;
  weekend_end?: string | null;
  interests: string[];
  diet: string[];
  lodging_pref: LodgingPref;
  default_currency: string;
  payment_note: string | null;
  daily_reminder_time: string;
  onboarded_at: string | null; // null = 还没做完 Pre-onboarding 问卷
  created_at: string;
  updated_at: string;
};

export type Market = 'domestic' | 'overseas';
export type TripStatus = 'draft' | 'planned' | 'ongoing' | 'settled' | 'archived';

export type Trip = {
  id: string;
  owner_id: string;
  title: string;
  market: Market;
  destination_city: string;
  destination_country: string;
  dest_lat: number | null;
  dest_lng: number | null;
  start_date: string; // "2026-10-01"
  end_date: string;
  party_size: number;
  budget_cents: number | null;
  currency: string;
  lodging_pref: string | null;
  base_hotel_name: string | null;
  base_lat: number | null;
  base_lng: number | null;
  transport_mode: 'flight' | 'train' | 'other' | null;
  departure_place: string | null;
  arrival_place: string | null;
  intercity_transport_cents: number | null;
  intercity_transport_source: 'manual' | 'travelpayouts' | null;
  lodging_budget_cents: number | null;
  lodging_budget_source: 'manual' | null;
  invite_code: string | null;
  status: TripStatus;
  created_at: string;
  updated_at: string;
};

export type Itinerary = {
  id: string;
  trip_id: string;
  version: number;
  is_active: boolean;
  generated_by: string | null;
  agent_run_id: string | null;
  est_total_cents: number | null;
  est_breakdown: {
    transport?: number;
    lodging?: number | null;
    tickets?: number;
    food?: number;
    local_transport?: number;
    intercity_transport?: number | null;
    intercity_transport_source?: string | null;
    lodging_source?: string | null;
    complete?: boolean;
  } | null;
  created_at: string;
};

/** 榜单里的 POI（openapi POI schema，GET /api/rankings 的返回） */
export type RankedPoi = {
  provider: 'amap' | 'google';
  poi_id: string;
  name: string;
  name_en: string | null;
  category: 'attraction' | 'restaurant' | 'hotel' | 'shopping';
  lat: number;
  lng: number;
  rating: number | null;
  review_count: number | null;
  ticket_price_cents: number | null;
  needs_reservation: boolean;
  needs_ticket: boolean;
  avg_duration_min: number | null;
  photo_url: string | null;
};

export type ItineraryItemKind = 'poi' | 'meal' | 'transit' | 'lodging' | 'free';

export type ItineraryItem = {
  id: string;
  itinerary_id: string;
  day_index: number; // 从 1 开始
  sort_order: number;
  kind: ItineraryItemKind;
  title: string;
  poi_id: string | null;
  lat: number | null;
  lng: number | null;
  start_time: string | null; // "09:00:00"
  end_time: string | null;
  duration_min: number | null;
  needs_reservation: boolean;
  needs_ticket: boolean;
  opening_hours: Record<string, [string, string][]> | null;
  ticket_price_cents: number | null;
  est_cost_cents: number | null;
  rating: number | null;
  booking_url: string | null;
  notes: string | null; // Agent 写的一句话推荐理由
  locked: boolean;
  created_at: string;
  updated_at: string;
};
