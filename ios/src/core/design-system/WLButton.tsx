import { Animated, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { colors, radius, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

export type WLButtonVariant = 'primary' | 'secondary' | 'ghost';

export type WLButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: WLButtonVariant;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function WLButton({ label, onPress, variant = 'primary', disabled, style }: WLButtonProps) {
  const feedback = usePressFeedback();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        triggerFeedback('light');
        onPress?.();
      }}
      onPressIn={feedback.onPressIn}
      onPressOut={feedback.onPressOut}
      style={style}
    >
      {({ pressed }) => (
        <Animated.View style={[
          styles.base,
          variantStyles[variant],
          disabled && styles.disabled,
          pressed && !disabled && (variant === 'primary' ? styles.primaryPressed : styles.pressedOverlay),
          feedback.animatedStyle,
        ]}>
          <Text style={[styles.label, labelVariantStyles[variant]]}>{label}</Text>
        </Animated.View>
      )}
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
    width: '100%',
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
