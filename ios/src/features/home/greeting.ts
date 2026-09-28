import type { Profile } from '@/core/models';

/** screens.md 第 3 节：按时间切换 早上 / 下午 / 晚上 */
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return '早上好';
  if (hour >= 12 && hour < 18) return '下午好';
  return '晚上好';
}

/**
 * 问候语里的名字。注册 trigger 会把 display_name 默认填成邮箱，
 * 那种情况取 @ 前面那段，免得问候语里出现一整个邮箱。
 */
export function displayNameOf(profile: Profile | null, email?: string): string {
  const raw = profile?.display_name?.trim() || email || '';
  return raw.includes('@') ? raw.split('@')[0] : raw;
}
