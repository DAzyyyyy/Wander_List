// 「加入行程」选择插到第几天：底部弹出的列表，跨平台一致（安卓 Alert 最多 3 个按钮，行程天数多了放不下）。
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';

export type DayOption = { dayIndex: number; label: string; hint?: string };

type Props = {
  visible: boolean;
  title: string;
  options: DayOption[];
  onPick: (dayIndex: number) => void;
  onCancel: () => void;
};

export function DayPickerSheet({ visible, title, options, onPick, onCancel }: Props) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="关闭" />
      <View style={styles.sheet}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.sub}>加到哪一天？系统会自动选当天最顺路的位置</Text>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {options.map((o) => (
            <Pressable
              key={o.dayIndex}
              accessibilityRole="button"
              accessibilityLabel={`${o.label}${o.hint ? `，${o.hint}` : ''}`}
              onPress={() => onPick(o.dayIndex)}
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
  backdrop: { flex: 1, backgroundColor: 'rgba(26,26,46,0.35)' },
  sheet: {
    maxHeight: '70%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: space.lg,
    paddingBottom: space.xl,
  },
  title: { ...typography.heading, color: colors.ink, textAlign: 'center', paddingHorizontal: space.lg },
  sub: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center', marginTop: space.xs, marginBottom: space.md },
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
