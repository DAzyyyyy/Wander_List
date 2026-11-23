import { StyleSheet, View } from 'react-native';
import { colors, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

export type WLAmountDirection = 'in' | 'out'; // 收 / 付

export type WLAmountRowProps = {
  label: string;
  amountCents: number;
  direction: WLAmountDirection;
  caption?: string;
};

// 金额一律 Int（分）传入，这里做唯一的格式化出口，前端别的地方不要再手算。
export function formatAmountCents(amountCents: number, direction: WLAmountDirection): string {
  const yuan = (Math.abs(amountCents) / 100).toFixed(2);
  const sign = direction === 'in' ? '+' : '-';
  return `${sign}¥${yuan}`;
}

export function WLAmountRow({ label, amountCents, direction, caption }: WLAmountRowProps) {
  const color = direction === 'in' ? colors.success : colors.danger;

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <Text style={styles.label}>{label}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      </View>
      <Text style={[styles.amount, { color }]}>{formatAmountCents(amountCents, direction)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.sm,
  },
  left: {
    flexShrink: 1,
    gap: 2,
  },
  label: {
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
    color: colors.ink,
    fontWeight: '500',
  },
  caption: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.inkSecondary,
  },
  amount: {
    fontSize: typography.amount.fontSize,
    lineHeight: typography.amount.lineHeight,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
