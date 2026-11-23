import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement } from 'react';
import { Animated,
  StyleSheet,
} from 'react-native';
import { colors, radius, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

const VISIBLE_MS = 2600;

/** 轻量 toast：const { show, node } = useToast()，把 node 放在页面最底层即可。 */
export function useToast(): { show: (message: string) => void; node: ReactElement | null } {
  const [message, setMessage] = useState<string | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const show = useCallback(
    (next: string) => {
      if (timer.current) clearTimeout(timer.current);
      setMessage(next);
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 240, useNativeDriver: true }).start(() => setMessage(null));
      }, VISIBLE_MS);
    },
    [opacity],
  );

  const node = message ? (
    <Animated.View pointerEvents="none" style={[styles.toast, { opacity }]} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{message}</Text>
    </Animated.View>
  ) : null;

  return { show, node };
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: space.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.ink,
    alignItems: 'center',
  },
  text: { ...typography.body, color: colors.white },
});
