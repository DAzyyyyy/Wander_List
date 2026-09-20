// Wander List design tokens — source of truth: docs/design/client/design-tokens.md
// 拍板后才能改这个文件；改之前先改 md 再同步过来，不要反着来。

export const colors = {
  primary: '#4F6BFF',
  primaryPressed: '#3B52E0',
  primarySoft: '#E9ECFF',
  primaryGradientFrom: '#4E91FE',
  primaryGradientTo: '#4F6BFF',
  ink: '#1A1A2E',
  inkSecondary: '#6B6B7A',
  inkTertiary: '#A6A6B3',
  bg: '#FFFFFF',
  bgMuted: '#F4F7FE',
  border: '#EDEDF2',
  danger: '#FF3B30',
  dangerSoft: '#FFEBE9',
  success: '#2FB380',
  successSoft: '#E6F7EF',
  warning: '#FFB020',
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
