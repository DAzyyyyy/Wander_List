// 「调整时间」的选择器（Task 3.5 shift_time）：iOS 底部弹出滚轮 + 取消/确定；安卓用系统时间对话框。
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';

type Props = {
  visible: boolean;
  title: string;
  /** 当前开始时间 "09:00:00" / "09:00"，没有就从 09:00 起 */
  initial: string | null;
  onCancel: () => void;
  /** 返回 "HH:MM" */
  onConfirm: (hhmm: string) => void;
};

function toDate(time: string | null): Date {
  const [h, m] = (time ?? '09:00').split(':').map(Number);
  return new Date(2000, 0, 1, Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0);
}

function toHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function TimePickerSheet({ visible, title, initial, onCancel, onConfirm }: Props) {
  const [value, setValue] = useState(() => toDate(initial));
  const { locale } = useI18n();

  if (!visible) return null;

  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        mode="time"
        is24Hour
        value={toDate(initial)}
        onChange={(e: DateTimePickerEvent, date?: Date) => {
          if (e.type === 'set' && date) onConfirm(toHHMM(date));
          else onCancel();
        }}
      />
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel} onShow={() => setValue(toDate(initial))}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="关闭" />
      <View style={styles.sheet}>
        <View style={styles.bar}>
          <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button">
            <Text style={styles.cancel}>取消</Text>
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Pressable onPress={() => onConfirm(toHHMM(value))} hitSlop={8} accessibilityRole="button">
            <Text style={styles.confirm}>确定</Text>
          </Pressable>
        </View>
        <DateTimePicker
          mode="time"
          display="spinner"
          is24Hour
          locale={locale}
          minuteInterval={5}
          value={value}
          onChange={(_e: DateTimePickerEvent, date?: Date) => date && setValue(date)}
          style={styles.picker}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(42,47,54,0.35)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingBottom: space.xl,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { ...typography.heading, color: colors.ink, flex: 1, textAlign: 'center', marginHorizontal: space.md },
  cancel: { ...typography.body, color: colors.inkSecondary },
  confirm: { ...typography.body, fontWeight: '600', color: colors.primary },
  picker: { alignSelf: 'center', width: '100%' },
});
