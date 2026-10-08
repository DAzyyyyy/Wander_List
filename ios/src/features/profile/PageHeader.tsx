// push 进来的二级页（修改偏好、通用设置、行程页）的顶栏：返回 + 标题 + 可选的右侧按钮。
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, space, typography } from '@/core/design-system';

export function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="返回"
        onPress={() => router.back()}
        hitSlop={12}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <Ionicons name="chevron-back" size={24} color={colors.ink} />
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
  pressed: { opacity: 0.6 },
  // 标题绝对居中，不受右侧按钮个数影响；两边各留出两个按钮的宽度
  title: { ...typography.heading, color: colors.ink, position: 'absolute', left: 96, right: 96, textAlign: 'center' },
  right: { minWidth: 40, height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.md, paddingRight: space.sm },
});
