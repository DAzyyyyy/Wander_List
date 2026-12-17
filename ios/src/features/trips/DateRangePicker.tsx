// 日期区间：月历上点两下（先点出发、再点返程）。纯 JS 画格子，不引原生 date picker。
// 受控：end 为 null 表示只点了出发日、还在等第二下。
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { addDays, daysBetween, monthGrid, parseISODate } from './dates';
import { Text } from '@/core/i18n/native';

export type DateRange = { start: string; end: string | null };

type Props = {
  value: DateRange;
  onChange: (v: DateRange) => void;
  minDate: string; // 今天，之前的日子点不了
  maxDays: number;
};

const WEEK_HEADER = ['日', '一', '二', '三', '四', '五', '六'];

export function DateRangePicker({ value, onChange, minDate, maxDays }: Props) {
  const initial = parseISODate(value.start);
  const [cursor, setCursor] = useState({ year: initial.getFullYear(), month: initial.getMonth() + 1 });
  const min = parseISODate(minDate);
  const canGoPrev = cursor.year > min.getFullYear() || (cursor.year === min.getFullYear() && cursor.month > min.getMonth() + 1);

  function shiftMonth(delta: number) {
    setCursor(({ year, month }) => {
      const m = month - 1 + delta;
      return { year: year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1 };
    });
  }

  function pick(day: string) {
    const { start, end } = value;
    if (end !== null || day < start) {
      onChange({ start: day, end: null });
      return;
    }
    // 第二下：超过上限就截到最大天数
    const last = addDays(start, maxDays - 1);
    onChange({ start, end: day > last ? last : day });
  }

  const cells = monthGrid(cursor.year, cursor.month);
  const daysPerWeek = WEEK_HEADER.length;
  const weeks = Array.from({ length: Math.ceil(cells.length / daysPerWeek) }, (_, week) =>
    Array.from({ length: daysPerWeek }, (_, column) => cells[week * daysPerWeek + column] ?? null),
  );
  const pendingLimit = value.end === null ? addDays(value.start, maxDays - 1) : null;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <MonthArrow icon="chevron-back" label="上个月" onPress={() => shiftMonth(-1)} disabled={!canGoPrev} />
        <Text style={styles.month}>
          {cursor.year}年{cursor.month}月
        </Text>
        <MonthArrow icon="chevron-forward" label="下个月" onPress={() => shiftMonth(1)} />
      </View>

      <View style={styles.grid}>
        <View style={styles.week}>
          {WEEK_HEADER.map((w) => (
            <Text key={w} style={[styles.cell, styles.weekday]}>
              {w}
            </Text>
          ))}
        </View>
        {weeks.map((week, index) => (
          <View key={index} style={styles.week}>
            {week.map((day, column) => {
              if (!day) return <View key={`blank-${column}`} style={styles.cell} />;
              const disabled = day < minDate || (pendingLimit !== null && day > value.start && day > pendingLimit);
              const isStart = day === value.start;
              const isEnd = day === value.end;
              const inRange = value.end !== null && day > value.start && day < value.end;
              const edge = isStart || isEnd;
              return (
                <Pressable
                  key={day}
                  accessibilityRole="button"
                  accessibilityLabel={`${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`}
                  accessibilityState={{ disabled, selected: edge || inRange }}
                  disabled={disabled}
                  onPress={() => pick(day)}
                  style={[styles.cell, inRange && styles.inRange, edge && styles.edge]}
                >
                  <Text style={[styles.day, disabled && styles.dayDisabled, inRange && styles.dayInRange, edge && styles.dayEdge]}>
                    {Number(day.slice(8))}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <Text style={styles.hint}>
        {value.end === null
          ? '再点一下选返程日期'
          : `共 ${daysBetween(value.start, value.end) + 1} 天，最多 ${maxDays} 天`}
      </Text>
    </View>
  );
}

function MonthArrow({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.arrow, disabled && styles.arrowDisabled, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { ...typography.body, fontWeight: '600', color: colors.ink },
  arrow: { padding: space.xs },
  arrowDisabled: { opacity: 0.3 },
  pressed: { opacity: 0.6 },
  grid: { gap: 2 },
  week: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0, height: 40, alignItems: 'center', justifyContent: 'center' },
  weekday: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', height: 24, lineHeight: 24 },
  inRange: { backgroundColor: colors.primarySoft },
  edge: { backgroundColor: colors.primary, borderRadius: radius.sm },
  day: { ...typography.body, color: colors.ink },
  dayDisabled: { color: colors.inkTertiary, opacity: 0.5 },
  dayInRange: { color: colors.primary },
  dayEdge: { color: colors.white, fontWeight: '600' },
  hint: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center' },
});
