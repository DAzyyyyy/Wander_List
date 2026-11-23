import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors, space, typography } from '@/core/design-system';
import { formatCents } from '@/features/expenses/entry/amount';
import type { CategorySlice } from './settlementBreakdown';
import { Text } from '@/core/i18n/native';

const SIZE = 156;
const STROKE = 24;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ExpenseDonutChart({ slices }: { slices: CategorySlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.amountCents, 0);
  let offset = 0;

  return (
    <View style={styles.layout}>
      <View style={styles.chartWrap}>
        <Svg width={SIZE} height={SIZE} accessibilityLabel="消费分类占比环形图">
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={colors.bgMuted}
            strokeWidth={STROKE}
            fill="none"
          />
          {slices.map((slice) => {
            const length = slice.percentage * CIRCUMFERENCE;
            const dashOffset = -offset;
            offset += length;
            return (
              <Circle
                key={slice.category}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                stroke={slice.color}
                strokeWidth={STROKE}
                fill="none"
                strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                strokeDashoffset={dashOffset}
                rotation={-90}
                origin={`${SIZE / 2}, ${SIZE / 2}`}
              />
            );
          })}
        </Svg>
        <View pointerEvents="none" style={styles.centerLabel}>
          <Text style={styles.totalCaption}>总花销</Text>
          <Text style={styles.totalAmount}>{formatCents(total)}</Text>
        </View>
      </View>
      <View style={styles.legend}>
        {slices.map((slice) => (
          <View key={slice.category} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: slice.color }]} />
            <Text style={styles.legendLabel}>{slice.emoji} {slice.label}</Text>
            <Text style={styles.legendAmount}>{formatCents(slice.amountCents)}</Text>
            <Text style={styles.legendPercent}>{Math.round(slice.percentage * 100)}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layout: { alignItems: 'center', gap: space.lg },
  chartWrap: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  centerLabel: { position: 'absolute', alignItems: 'center' },
  totalCaption: { ...typography.caption, color: colors.inkSecondary },
  totalAmount: { ...typography.heading, color: colors.ink, fontVariant: ['tabular-nums'] },
  legend: { width: '100%', gap: space.sm },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { ...typography.body, color: colors.ink, flex: 1 },
  legendAmount: { ...typography.body, color: colors.ink, fontVariant: ['tabular-nums'] },
  legendPercent: { ...typography.caption, color: colors.inkSecondary, width: 38, textAlign: 'right' },
});
