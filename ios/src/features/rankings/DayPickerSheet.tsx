// 「加入行程」选择插到第几天：底部弹出的列表，跨平台一致（安卓 Alert 最多 3 个按钮，行程天数多了放不下）。
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

export type DayOption = { dayIndex: number; label: string; hint?: string };

type Props = {
  visible: boolean;
  title: string;
  options: DayOption[];
  /** 餐厅：加入后排成哪一顿；不选 = 由服务端挑 */
  onPick: (dayIndex: number, meal?: 'lunch' | 'dinner') => void;
  onCancel: () => void;
  showMeal?: boolean;
};

type MealChoice = 'auto' | 'lunch' | 'dinner';
const MEAL_OPTIONS: { value: MealChoice; label: string }[] = [
  { value: 'auto', label: '自动安排' },
  { value: 'lunch', label: '午餐' },
  { value: 'dinner', label: '晚餐' },
];

export function DayPickerSheet({ visible, title, options, onPick, onCancel, showMeal }: Props) {
  const [meal, setMeal] = useState<MealChoice>('auto');
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="关闭" />
      <View style={styles.sheet}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.sub}>
          {showMeal ? '排成哪一顿、加到哪一天？' : '加到哪一天？系统会自动选当天最顺路的位置'}
        </Text>
        {showMeal ? (
          <View style={styles.meals}>
            {MEAL_OPTIONS.map((m) => (
              <Pressable
                key={m.value}
                accessibilityRole="button"
                accessibilityState={{ selected: meal === m.value }}
                onPress={() => setMeal(m.value)}
                style={[styles.mealChip, meal === m.value && styles.mealChipSelected]}
              >
                <Text style={[styles.mealText, meal === m.value && styles.mealTextSelected]}>{m.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {options.map((o) => (
            <Pressable
              key={o.dayIndex}
              accessibilityRole="button"
              accessibilityLabel={`${o.label}${o.hint ? `，${o.hint}` : ''}`}
              onPress={() => onPick(o.dayIndex, showMeal && meal !== 'auto' ? meal : undefined)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <Text style={styles.rowLabel}>{o.label}</Text>
              {o.hint ? <Text style={styles.rowHint}>{o.hint}</Text> : null}
            </Pressable>
          ))}
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
          <Text style={styles.cancelText}>取消</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(42,47,54,0.35)' },
  sheet: {
    maxHeight: '70%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: space.lg,
    paddingBottom: space.xl,
  },
  title: { ...typography.heading, color: colors.ink, textAlign: 'center', paddingHorizontal: space.lg },
  sub: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center', marginTop: space.xs, marginBottom: space.md },
  meals: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, marginBottom: space.md },
  mealChip: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: colors.bgMuted },
  mealChipSelected: { backgroundColor: colors.primary },
  mealText: { ...typography.caption, fontWeight: '600', color: colors.ink },
  mealTextSelected: { color: colors.white },
  list: { flexGrow: 0 },
  listContent: { paddingHorizontal: space.lg, gap: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  rowPressed: { backgroundColor: colors.primarySoft },
  rowLabel: { ...typography.body, fontWeight: '600', color: colors.ink },
  rowHint: { ...typography.caption, color: colors.inkSecondary },
  cancel: { alignItems: 'center', paddingVertical: space.md, marginTop: space.sm },
  cancelText: { ...typography.body, color: colors.inkSecondary },
});
