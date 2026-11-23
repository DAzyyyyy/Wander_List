import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, space, typography } from './tokens';
import { WLButton } from './WLButton';
import { Text } from '@/core/i18n/native';

export type WLEmptyStateProps = {
  /** 例如 "🧳" / "🧾"，放在浅色圆底里 */
  emoji?: string;
  title: string;
  /** 空态文案，按 design-tokens.md 用 caption + inkTertiary */
  message?: string;
  /** 引导操作，例如「去建一个行程」 */
  actionLabel?: string;
  onAction?: () => void;
  /** 撑满父容器并垂直居中（整页空态）；默认只占内容高度（列表里的空态） */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function WLEmptyState({ emoji, title, message, actionLabel, onAction, fill, style }: WLEmptyStateProps) {
  return (
    <View style={[styles.container, fill && styles.fill, style]}>
      {emoji ? (
        <View style={styles.emojiWrap}>
          <Text style={styles.emoji}>{emoji}</Text>
        </View>
      ) : null}
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {actionLabel && onAction ? (
        <WLButton label={actionLabel} variant="secondary" onPress={onAction} style={styles.action} />
      ) : null}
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
  },
  emojiWrap: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft, // 不用 bgMuted：放在浅底卡片里会看不见圆
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  emoji: {
    fontSize: 32,
  },
  title: {
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
  },
  message: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.inkTertiary,
    textAlign: 'center',
  },
  action: {
    marginTop: space.md,
  },
});
