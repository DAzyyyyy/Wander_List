import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useMemo,
  useRef,
  type ReactNode } from 'react';
import { Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

const ACTION_WIDTH = 78;
const OPEN_X = -ACTION_WIDTH * 2;

export function SwipeTripRow({ favorite, onFavorite, onDelete, children }: {
  favorite: boolean;
  onFavorite: () => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const snap = (toValue: number) => {
    open.current = toValue !== 0;
    Animated.spring(x, { toValue, useNativeDriver: true, bounciness: 0 }).start();
  };
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => (
      Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy)
    ),
    onPanResponderMove: (_, gesture) => {
      const base = open.current ? OPEN_X : 0;
      x.setValue(Math.max(OPEN_X, Math.min(0, base + gesture.dx)));
    },
    onPanResponderRelease: (_, gesture) => {
      const shouldOpen = (open.current ? OPEN_X : 0) + gesture.dx < OPEN_X / 2;
      snap(shouldOpen ? OPEN_X : 0);
    },
    onPanResponderTerminate: () => snap(open.current ? OPEN_X : 0),
  }), [x]);

  return (
    <View style={styles.shell}>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favorite ? '取消收藏' : '收藏行程'}
          onPress={() => { onFavorite(); snap(0); }}
          style={[styles.action, styles.favorite]}
        >
          <Ionicons name={favorite ? 'heart-dislike' : 'heart'} size={22} color={colors.white} />
          <Text style={styles.actionText}>{favorite ? '取消' : '收藏'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="删除或退出行程"
          onPress={() => { onDelete(); snap(0); }}
          style={[styles.action, styles.delete]}
        >
          <Ionicons name="trash-outline" size={22} color={colors.white} />
          <Text style={styles.actionText}>删除</Text>
        </Pressable>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...responder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { overflow: 'hidden', borderRadius: radius.lg },
  actions: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  action: { width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  favorite: { backgroundColor: colors.primary },
  delete: { backgroundColor: colors.danger },
  actionText: { ...typography.caption, color: colors.white, fontWeight: '600' },
});
