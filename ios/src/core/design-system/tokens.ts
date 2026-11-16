// Wander List design tokens — source of truth: docs/design/client/design-tokens.md
// 拍板后才能改这个文件；改之前先改 md 再同步过来，不要反着来。

export const colors = {
  // 水墨主题：石板蓝灰 + 米色纸张底
  primary: '#5B6F80',
  primaryPressed: '#485A69',
  primarySoft: '#E2E8ED',
  primaryGradientFrom: '#7D909F',
  primaryGradientTo: '#5B6F80',
  ink: '#2A2F36',
  inkSecondary: '#6D7076',
  inkTertiary: '#A29E96',
  bg: '#F6F1E9', // 页面背景（米色纸张）
  surface: '#FCFAF6', // 卡片 / 弹层 / 输入框底色（比页面背景亮一档）
  bgMuted: '#EEE8DD',
  border: '#E3DCCF',
  danger: '#C4604C',
  dangerSoft: '#F6E2DC',
  success: '#5E8C6A',
  successSoft: '#E1EDE4',
  warning: '#D9A441',
  white: '#FFFFFF',
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 40,
} as const;

export const typography = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  amount: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
} as const;

export const cardShadow = {
  shadowColor: colors.ink,
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
} as const;
