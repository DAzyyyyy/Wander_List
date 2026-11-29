import * as Haptics from 'expo-haptics';
import { useRef } from 'react';
import { Animated, Platform } from 'react-native';

export type FeedbackStrength = 'selection' | 'light' | 'medium';

export function triggerFeedback(strength: FeedbackStrength = 'selection'): void {
  if (Platform.OS === 'web') return;
  const task = strength === 'selection'
    ? Haptics.selectionAsync()
    : Haptics.impactAsync(
      strength === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
    );
  void task.catch(() => undefined);
}

export function usePressFeedback(pressedScale = 0.95) {
  const scale = useRef(new Animated.Value(1)).current;

  function animate(toValue: number) {
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      speed: 34,
      bounciness: toValue === 1 ? 15 : 0,
    }).start();
  }

  return {
    animatedStyle: { transform: [{ scale }] },
    onPressIn: () => animate(pressedScale),
    onPressOut: () => animate(1),
  };
}
