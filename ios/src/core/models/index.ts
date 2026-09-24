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
  invite_code: string | null;
  status: TripStatus;
  created_at: string;
  updated_at: string;
};
