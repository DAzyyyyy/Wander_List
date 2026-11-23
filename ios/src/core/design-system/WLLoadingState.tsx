import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

export type WLLoadingStateProps = {
  /** 例如「正在加载行程…」；不传只显示转圈 */
  message?: string;
  /** 撑满父容器并垂直居中（整页加载）；默认只占内容高度（卡片 / 列表里的加载） */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
};

// 普通数据加载用。行程生成中（screens.md 第 5 节）要展示 Agent 当前步骤，不要只用这个转圈。
export function WLLoadingState({ message, fill, style }: WLLoadingStateProps) {
  return (
    <View
      style={[styles.container, fill && styles.fill, style]}
      accessibilityRole="progressbar"
      accessibilityLabel={message ?? '加载中'}
    >
      <ActivityIndicator color={colors.primary} />
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  fill: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  message: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
});
