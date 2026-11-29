// push 进来的二级页（修改偏好、通用设置、行程页）的顶栏：返回 + 标题 + 可选的右侧按钮。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Animated,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { colors, space, typography } from '@/core/design-system';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { Text } from '@/core/i18n/native';

export function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  const router = useRouter();
  const feedback = usePressFeedback(0.86);

  function goBack() {
    triggerFeedback('light');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="返回"
        onPress={goBack}
        onPressIn={feedback.onPressIn}
        onPressOut={feedback.onPressOut}
        hitSlop={12}
        style={styles.back}
      >
        <Animated.View style={[styles.backIcon, feedback.animatedStyle]}>
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Animated.View>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 3, alignItems: 'center', justifyContent: 'center' },
  // 标题绝对居中，不受右侧按钮个数影响；两边各留出两个按钮的宽度
  title: { ...typography.heading, color: colors.ink, position: 'absolute', left: 96, right: 96, textAlign: 'center' },
  right: { minWidth: 40, height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.md, paddingRight: space.sm },
});
