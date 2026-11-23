// − 值 + 形式的步进器（出发日期、天数、人数）。
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

type Props = {
  label: string;
  onDecrement: () => void;
  onIncrement: () => void;
  canDecrement?: boolean;
  canIncrement?: boolean;
  decrementLabel: string; // 读屏用，比如「少一天」
  incrementLabel: string;
};

export function Stepper({
  label,
  onDecrement,
  onIncrement,
  canDecrement = true,
  canIncrement = true,
  decrementLabel,
  incrementLabel,
}: Props) {
  return (
    <View style={styles.row}>
      <StepButton symbol="−" accessibilityLabel={decrementLabel} onPress={onDecrement} disabled={!canDecrement} />
      <Text style={styles.value} accessibilityLiveRegion="polite">
        {label}
      </Text>
      <StepButton symbol="+" accessibilityLabel={incrementLabel} onPress={onIncrement} disabled={!canIncrement} />
    </View>
  );
}

function StepButton({
  symbol,
  accessibilityLabel,
  onPress,
  disabled,
}: {
  symbol: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={({ pressed }) => [styles.button, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <Text style={styles.symbol}>{symbol}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  value: { ...typography.body, fontWeight: '600', color: colors.ink, flex: 1, textAlign: 'center' },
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
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.7 },
  symbol: { ...typography.heading, color: colors.primary },
});
