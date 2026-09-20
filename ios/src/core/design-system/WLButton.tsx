import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, space, typography } from './tokens';

export type WLButtonVariant = 'primary' | 'secondary' | 'ghost';

export type WLButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: WLButtonVariant;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function WLButton({ label, onPress, variant = 'primary', disabled, style }: WLButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variantStyles[variant],
        disabled && styles.disabled,
        pressed && !disabled && (variant === 'primary' ? styles.primaryPressed : styles.pressedOverlay),
        style,
      ]}
    >
      <Text style={[styles.label, labelVariantStyles[variant]]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  primaryPressed: {
    backgroundColor: colors.primaryPressed,
  },
  pressedOverlay: {
    opacity: 0.7,
  },
  label: {
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
    fontWeight: '600',
  },
});

const variantStyles = StyleSheet.create({
  primary: {
    backgroundColor: colors.primary,
  },
  secondary: {
    backgroundColor: colors.primarySoft,
  },
  ghost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border,
  },
});

const labelVariantStyles = StyleSheet.create({
  primary: {
    color: colors.white,
  },
  secondary: {
    color: colors.primary,
  },
  ghost: {
    color: colors.ink,
  },
});
