// Profile 设置页保存。和问卷一样直接走 Supabase（RLS profiles_self 只允许改自己的行）；
// 后端 PATCH /api/profile 做好后可以换过去。
import type { Profile } from '@/core/models';
import { supabase } from '@/core/supabase/client';

export type ProfilePatch = Partial<
  Pick<
    Profile,
    | 'avatar_url'
    | 'display_name'
    | 'pace'
    | 'meals_enabled'
    | 'meal_pace'
    | 'weekday_start'
    | 'weekday_end'
    | 'weekend_start'
    | 'weekend_end'
    | 'interests'
    | 'diet'
    | 'lodging_pref'
    | 'daily_reminder_time'
    | 'payment_note'
  >
>;

export async function updateProfile(userId: string, patch: ProfilePatch): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
  if (error) throw error;
}

/** 数据库 time 列读出来是 "21:00:00"，界面和存储统一用 "21:00" */
export function toHHMM(time: string): string {
  return time.slice(0, 5);
}
