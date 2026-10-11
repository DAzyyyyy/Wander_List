// Day 切换过渡（Task 3.4）：旧一天的卡片朝切换方向淡出滑走，换内容后新一天从反方向滑入。
// 用 RN 自带的 Animated + useNativeDriver，不额外引入 reanimated。
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import { slideOffsets } from './slideOffsets';

const OUT_MS = 110;
const IN_MS = 240;

export function useDayTransition() {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const runId = useRef(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  /** swap 在旧内容滑出后、新内容滑入前调用，负责真正切换 state。快速连点时只有最后一次生效。 */
  const run = useCallback(
    (from: number, to: number, swap: () => void) => {
      const id = ++runId.current;
      if (reduceMotion || from === to) {
        swap();
        return;
      }
      const offsets = slideOffsets(from, to);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(translateX, { toValue: offsets.out, duration: OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (!finished || id !== runId.current) return;
        swap();
        translateX.setValue(offsets.in);
        Animated.parallel([
          Animated.timing(opacity, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(translateX, { toValue: 0, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]).start();
      });
    },
    [opacity, translateX, reduceMotion],
  );

  return { run, style: { opacity, transform: [{ translateX }] } };
}
