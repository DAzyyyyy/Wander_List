// 建 trip：走 B 的 POST /api/trips（后端负责生成邀请码 + 把自己加成 owner），见 docs/design/backend/api.md。
import type { LodgingPref, Market, TripStatus } from '@/core/models';
import { api } from '@/core/network/apiClient';

export type TripCreateInput = {
  title: string;
  market: Market;
  destination_city: string;
  destination_country: string; // ISO 3166-1 alpha-2，国内固定 "CN"
  start_date: string; // "2026-10-01"
  end_date: string;
  party_size: number;
  currency: string;
  budget_cents?: number;
  lodging_pref?: LodgingPref;
  inbound_arrival_time?: string;
  outbound_departure_time?: string;
};

export type CreatedTrip = { id: string; invite_code: string; status: TripStatus };

export async function createTrip(input: TripCreateInput): Promise<CreatedTrip> {
  const { trip } = await api.post<{ trip: CreatedTrip }>('/api/trips', input);
  return trip;
}
