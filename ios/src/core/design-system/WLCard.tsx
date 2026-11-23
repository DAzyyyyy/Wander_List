import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from './tokens';
import { Text } from '@/core/i18n/native';

export type WLCardProps = {
  title?: string;
  subtitle?: string;
  coverImageUri?: string;
  badgeLabel?: string; // 例如 "🎫 需提前购票" / "📅 需提前预定"
  selected?: boolean;
  onPress?: () => void;
  children?: ReactNode; // 需要自定义内容时替代 title/subtitle
};

export function WLCard({
  title,
  subtitle,
  coverImageUri,
  badgeLabel,
  selected = false,
  onPress,
  children,
}: WLCardProps) {
  const body = (
    <>
      {coverImageUri ? (
        <View style={styles.coverWrap}>
          <Image source={{ uri: coverImageUri }} style={styles.cover} />
          {badgeLabel ? (
            <View style={styles.badge}>
              <Text style={styles.badgeLabel}>{badgeLabel}</Text>
            </View>
          ) : null}
        </View>
      ) : badgeLabel ? (
        <View style={[styles.badge, styles.badgeStandalone]}>
          <Text style={styles.badgeLabel}>{badgeLabel}</Text>
        </View>
      ) : null}

      {children ?? (
        <View style={styles.textBlock}>
          {title ? <Text style={styles.title}>{title}</Text> : null}
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      )}
    </>
  );

  if (!onPress) {
    return <View style={[styles.card, selected && styles.cardSelected]}>{body}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  cardSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  pressed: {
    opacity: 0.85,
  },
  coverWrap: {
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: 'hidden',
    marginBottom: space.sm,
    backgroundColor: colors.bgMuted,
  },
  cover: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    top: space.sm,
    left: space.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
  },
  badgeStandalone: {
    position: 'relative',
    top: 0,
    left: 0,
    alignSelf: 'flex-start',
    marginBottom: space.sm,
  },
  badgeLabel: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.danger,
    fontWeight: '600',
  },
  textBlock: {
    gap: 2,
  },
  title: {
    fontSize: typography.heading.fontSize,
    lineHeight: typography.heading.lineHeight,
    fontWeight: '600',
    color: colors.ink,
  },
  subtitle: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.inkSecondary,
  },
});
