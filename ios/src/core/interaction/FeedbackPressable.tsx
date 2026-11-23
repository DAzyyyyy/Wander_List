import { Animated, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { triggerFeedback, type FeedbackStrength, usePressFeedback } from './pressFeedback';

export function FeedbackPressable({
  children,
  onPress,
  style,
  contentStyle,
  accessibilityLabel,
  accessibilityRole = 'button',
  selected,
  pressedScale = 0.94,
  strength = 'selection',
}: {
  children: ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'tab';
  selected?: boolean;
  pressedScale?: number;
  strength?: FeedbackStrength;
}) {
  const feedback = usePressFeedback(pressedScale);
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={() => {
        triggerFeedback(strength);
        onPress();
      }}
      onPressIn={feedback.onPressIn}
      onPressOut={feedback.onPressOut}
      style={style}
    >
      <Animated.View style={[contentStyle, feedback.animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
