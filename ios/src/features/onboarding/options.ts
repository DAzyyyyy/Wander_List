// 问卷选项：界面文案 ↔ profiles 里存的值。Profile 设置页（Task 1.4）也用这一份。
// 存的值要和 docs/design/database/schema.md 的约定一致，Agent 按这些值排期。
import type { LodgingPref, Pace } from '@/core/models';

export type PaceOption = {
  value: Pace;
  emoji: string;
  title: string;
  description: string;
  spotsPerDay: number; // 卡片上画几个点，示意一天去几个地方
};

export const PACE_OPTIONS: PaceOption[] = [
  { value: 'chill', emoji: '🐢', title: '慢慢逛', description: '一天 2 个地方，睡到自然醒', spotsPerDay: 2 },
  { value: 'balanced', emoji: '🚶', title: '刚刚好', description: '一天 3 个地方，松紧适中', spotsPerDay: 3 },
  { value: 'packed', emoji: '🏃', title: '特种兵', description: '一天 4–5 个地方，早出晚归', spotsPerDay: 5 },
];

export const INTEREST_OPTIONS: { value: string; label: string }[] = [
  { value: 'nature', label: '🌿 自然' },
  { value: 'history', label: '🏛️ 历史' },
  { value: 'food', label: '🍜 美食' },
  { value: 'shopping', label: '🛍️ 购物' },
  { value: 'art', label: '🎨 艺术' },
  { value: 'nightlife', label: '🌃 夜生活' },
  { value: 'sunrise', label: '🌅 早鸟' },
];

// profiles.lodging_pref 是单选枚举（CHECK 约束），所以这里只能四选一
export const LODGING_OPTIONS: { value: LodgingPref; label: string }[] = [
  { value: 'hotel', label: '🏨 酒店' },
  { value: 'bnb', label: '🏡 民宿 / 公寓' },
  { value: 'hostel', label: '🛏️ 青旅' },
  { value: 'any', label: '都可以' },
];

export const DIET_OPTIONS: { value: string; label: string }[] = [
  { value: 'no_spicy', label: '不吃辣' },
  { value: 'no_seafood', label: '不吃海鲜' },
  { value: 'vegetarian', label: '素食' },
  { value: 'halal', label: '清真' },
];

/** 用户自己填的过敏 / 忌口，存成 "other:花生" 放进 diet 数组 */
export const DIET_OTHER_PREFIX = 'other:';

/** 保存前整理 diet：去掉「其他过敏」输入的首尾空格，空的丢掉 */
export function normalizeDiet(diet: string[]): string[] {
  return diet
    .map((v) => (v.startsWith(DIET_OTHER_PREFIX) ? `${DIET_OTHER_PREFIX}${v.slice(DIET_OTHER_PREFIX.length).trim()}` : v))
    .filter((v) => v !== DIET_OTHER_PREFIX);
}

export const SPECIAL_INTEREST_OPTIONS = [
  { parent: 'nightlife', title: '夜生活偏好', options: [
    { value: 'night_market', label: '🏮 夜市' },
    { value: 'bar', label: '🍸 酒吧' },
    { value: 'night_walk', label: '🌃 夜走' },
    { value: 'night_photo', label: '📷 夜景拍照' },
  ] },
  { parent: 'sunrise', title: '早鸟偏好', options: [
    { value: 'sunrise_beach', label: '🌊 海边看日出' },
    { value: 'sunrise_mountain', label: '⛰️ 山上看日出' },
  ] },
] as const;
