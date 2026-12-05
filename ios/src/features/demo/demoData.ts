// 访客演示模式用的静态示例数据：不连 Supabase，纯本地常量，给评委点进去就能看到真实界面。
import type { Session } from '@supabase/supabase-js';
import type { Profile, Trip } from '@/core/models';

export const DEMO_USER_ID = 'demo-user-0000-0000-0000-000000000000';

// 只给路由 guard 和少数读 session.user.* 的地方用，never 真的发给 Supabase（demo 模式下不会调用真实接口）。
export const DEMO_SESSION: Session = {
  access_token: 'demo-access-token',
  refresh_token: 'demo-refresh-token',
  expires_in: 60 * 60 * 24 * 365,
  token_type: 'bearer',
  user: {
    id: DEMO_USER_ID,
    app_metadata: {},
    user_metadata: {},
    aud: 'authenticated',
    email: 'demo@wanderlist.app',
    created_at: new Date().toISOString(),
  },
};

export const DEMO_PROFILE: Profile = {
  id: DEMO_USER_ID,
  display_name: '访客体验',
  avatar_url: null,
  pace: 'balanced',
  daily_start: '09:00:00',
  daily_end: '21:00:00',
  interests: ['美食', '人文', '自然'],
  diet: [],
  lodging_pref: 'hotel',
  default_currency: 'CNY',
  payment_note: null,
  daily_reminder_time: '08:00:00',
  onboarded_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const DEMO_TRIP: Trip = {
  id: 'demo-trip-0000-0000-0000-000000000001',
  owner_id: DEMO_USER_ID,
  title: '成都四日慢旅行',
  market: 'domestic',
  destination_city: '成都',
  destination_country: '中国',
  dest_lat: 30.5728,
  dest_lng: 104.0668,
  start_date: daysFromNow(-1),
  end_date: daysFromNow(2),
  party_size: 2,
  budget_cents: 400000,
  currency: 'CNY',
  lodging_pref: 'hotel',
  base_hotel_name: '成都远洋太古里附近酒店',
  base_lat: 30.6586,
  base_lng: 104.0647,
  transport_mode: 'train',
  departure_place: '北京南',
  arrival_place: '成都东',
  intercity_transport_cents: 89000,
  intercity_transport_source: 'manual',
  lodging_budget_cents: 120000,
  lodging_budget_source: 'manual',
  invite_code: 'DEMO01',
  status: 'ongoing',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const DEMO_TRIPS: Trip[] = [DEMO_TRIP];
