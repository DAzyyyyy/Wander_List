// 问卷提交：把答案写进 profiles，并打上 onboarded_at。
// 直接走 Supabase（RLS profiles_self 只允许改自己的行）；后端 PATCH /api/profile 做好后可以换过去。
import type { Profile } from '@/core/models';
import { supabase } from '@/core/supabase/client';

export type OnboardingAnswers = Partial<
  Pick<Profile, 'pace' | 'daily_start' | 'daily_end' | 'interests' | 'diet' | 'lodging_pref'>
>;

export async function completeOnboarding(userId: string, answers: OnboardingAnswers): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ ...answers, onboarded_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) throw error;
}
