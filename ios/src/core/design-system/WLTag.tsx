import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { colors, radius, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

export type WLTagTone = 'primary' | 'danger' | 'neutral';

export type WLTagProps = {
  label: string;
  tone?: WLTagTone;
  selected?: boolean;
  onPress?: () => void;
};

export function WLTag({ label, tone = 'primary', selected = false, onPress }: WLTagProps) {
  const feedback = usePressFeedback(0.92);
  const toneStyle = getToneStyle(tone, selected);
  const content = <Text style={[styles.label, toneStyle.label]}>{label}</Text>;

  if (!onPress) {
    return <View style={[styles.base, toneStyle.container]}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        triggerFeedback('selection');
        onPress();
      }}
      onPressIn={feedback.onPressIn}
      onPressOut={feedback.onPressOut}
      style={styles.pressable}
    >
      {({ pressed }) => (
        <Animated.View style={[styles.base, toneStyle.container, pressed && styles.pressed, feedback.animatedStyle]}>
          {content}
        </Animated.View>
      )}
    </Pressable>
  );
}

function getToneStyle(tone: WLTagTone, selected: boolean) {
  if (tone === 'danger') {
    return {
      container: { backgroundColor: colors.dangerSoft },
      label: { color: colors.danger },
    };
  }
  if (tone === 'neutral') {
    return {
      container: { backgroundColor: colors.bgMuted },
      label: { color: colors.inkSecondary },
    };
  }
  // primary
  return selected
    ? { container: { backgroundColor: colors.primary }, label: { color: colors.white } }
    : { container: { backgroundColor: colors.primarySoft }, label: { color: colors.primary } };
}

const styles = StyleSheet.create({
  pressable: { alignSelf: 'flex-start' },
  base: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  pressed: {
    opacity: 0.7,
  },
  label: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    fontWeight: '600',
  },
});
