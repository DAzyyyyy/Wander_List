// 时间选择：− / + 按 30 分钟调。不引原生 DatePicker，Expo Go 和 web 都能直接用。
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

const STEP_MINUTES = 30;
const DAY_MINUTES = 24 * 60;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function toHHMM(minutes: number): string {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

type Props = {
  value: string; // "21:00"
  onChange: (v: string) => void;
};

export function TimeStepper({ value, onChange }: Props) {
  // 先对齐到 30 分钟整点，再加减（比如 21:10 → 按 + 变 21:30）
  const step = (dir: 1 | -1) => {
    const cur = toMinutes(value);
    const aligned = dir === 1 ? Math.floor(cur / STEP_MINUTES) * STEP_MINUTES : Math.ceil(cur / STEP_MINUTES) * STEP_MINUTES;
    onChange(toHHMM(aligned + dir * STEP_MINUTES));
  };

  return (
    <View style={styles.row}>
      <StepButton label="−" accessibilityLabel="提前半小时" onPress={() => step(-1)} />
      <Text style={styles.value} accessibilityLiveRegion="polite">
        {value}
      </Text>
      <StepButton label="+" accessibilityLabel="推后半小时" onPress={() => step(1)} />
    </View>
  );
}

function StepButton({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  value: {
    fontSize: typography.amount.fontSize,
    lineHeight: typography.amount.lineHeight,
    fontWeight: typography.amount.fontWeight,
    fontVariant: ['tabular-nums'],
    color: colors.ink,
    minWidth: 80,
    textAlign: 'center',
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  buttonLabel: { ...typography.heading, color: colors.primary },
});
