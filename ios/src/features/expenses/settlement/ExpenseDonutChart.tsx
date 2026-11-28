import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors, space, typography } from '@/core/design-system';
import { formatCents } from '@/features/expenses/entry/amount';
import type { CategorySlice } from './settlementBreakdown';
import { buildPieWedge } from './pieGeometry';
import { Text } from '@/core/i18n/native';

const SIZE = 156;
const RADIUS = SIZE / 2;

export function ExpenseDonutChart({ slices }: { slices: CategorySlice[] }) {
  let angle = 0;

  return (
    <View style={styles.layout}>
      <View style={styles.chartWrap}>
        <Svg width={SIZE} height={SIZE} accessibilityLabel="消费分类占比扇形图">
          {slices.map((slice) => {
            const wedge = buildPieWedge(SIZE / 2, SIZE / 2, RADIUS, angle, slice.percentage);
            angle += slice.percentage * 360;
            return wedge.fullCircle
              ? <Circle key={slice.category} cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill={slice.color} />
              : <Path key={slice.category} d={wedge.path} fill={slice.color} />;
          })}
        </Svg>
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
  legend: { width: '100%', gap: space.sm },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { ...typography.body, color: colors.ink, flex: 1 },
  legendAmount: { ...typography.body, color: colors.ink, fontVariant: ['tabular-nums'] },
  legendPercent: { ...typography.caption, color: colors.inkSecondary, width: 38, textAlign: 'right' },
});
