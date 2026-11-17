import { api } from '@/core/network/apiClient';

export type TripMember = {
  user_id: string;
  role: 'owner' | 'member';
  joined_at: string;
  profile: {
    display_name: string | null;
    avatar_url: string | null;
    payment_note: string | null;
  } | null;
};

export async function joinTrip(inviteCode: string): Promise<string> {
  const result = await api.post<{ trip_id: string }>('/api/trips/members/join', {
    invite_code: inviteCode.trim().toUpperCase(),
  });
  return result.trip_id;
}

export async function getTripMembers(tripId: string): Promise<TripMember[]> {
  const result = await api.get<{ members: TripMember[] }>(`/api/trips/${tripId}/members`);
  return result.members;
}

export async function leaveTrip(tripId: string): Promise<void> {
  await api.delete(`/api/trips/${tripId}/members/me`);
}

/** 删除整个行程（仅创建者；级联删除行程项、成员、账单，不可恢复） */
export async function deleteTrip(tripId: string): Promise<void> {
  await api.delete(`/api/trips/${tripId}`);
}
