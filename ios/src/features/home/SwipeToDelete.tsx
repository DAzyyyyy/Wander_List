// 左滑露出红色「删除」按钮。用 RN 自带的 PanResponder + Animated 实现，不引入手势库（避免大家重打 development build）。
// 只处理「横向为主」的拖动，纵向仍然交给外层 ScrollView 滚动。
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useRef, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';

const ACTION_WIDTH = 88;
const OPEN_THRESHOLD = 40; // 左滑超过这个距离松手就停在展开状态

type Props = {
  children: ReactNode;
  /** false 时不响应滑动（比如不是行程创建者） */
  enabled?: boolean;
  label?: string;
  onDelete: () => void;
};

export function SwipeToDelete({ children, enabled = true, label = '删除', onDelete }: Props) {
  const translateX = useRef(new Animated.Value(0)).current;
  const offset = useRef(0); // 手势开始时的位置（0 = 合上，-ACTION_WIDTH = 展开）

  const snapTo = (to: number) => {
    offset.current = to;
    Animated.spring(translateX, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => enabled && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => {
          translateX.setValue(Math.min(0, Math.max(-ACTION_WIDTH, offset.current + g.dx)));
        },
        onPanResponderRelease: (_, g) => {
          const pos = offset.current + g.dx;
          snapTo(pos < -OPEN_THRESHOLD || g.vx < -0.5 ? -ACTION_WIDTH : 0);
        },
        onPanResponderTerminate: () => snapTo(offset.current),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled],
  );

  const actionOpacity = translateX.interpolate({ inputRange: [-ACTION_WIDTH, -8, 0], outputRange: [1, 0.2, 0], extrapolate: 'clamp' });

  return (
    <Animated.View style={styles.wrap}>
      {enabled ? (
        <Animated.View style={[styles.actionWrap, { opacity: actionOpacity }]} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => {
              snapTo(0); // 先合上；用户在确认框里取消后，卡片就是正常状态
              onDelete();
            }}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
          >
            <Ionicons name="trash-outline" size={22} color={colors.white} />
            <Text style={styles.actionText}>{label}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
      <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
        {children}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  actionWrap: { position: 'absolute', top: 0, right: 0, bottom: 0, width: ACTION_WIDTH },
  action: {
    flex: 1,
    borderRadius: radius.lg,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  actionPressed: { opacity: 0.85 },
  actionText: { ...typography.caption, fontWeight: '600', color: colors.white },
});
