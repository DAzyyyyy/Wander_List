// Home 的「国内 / 国外」大入口卡片，决定新建 trip 的 trips.market。
// 版式：标题左上、说明在下，大 emoji 靠右下；国内偏蓝灰、国外偏米沙，对应效果图。
import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { EntryInkBackdrop } from './InkBackdrop';
import { Text } from '@/core/i18n/native';

type Props = {
  emoji: string;
  title: string;
  caption: string;
  tone?: 'blue' | 'sand';
  onPress: () => void;
};

export function MarketEntryCard({ emoji, title, caption, tone = 'blue', onPress }: Props) {
  const feedback = usePressFeedback(0.94);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}，${caption}`}
      onPress={() => {
        triggerFeedback('medium');
        onPress();
      }}
      onPressIn={feedback.onPressIn}
      onPressOut={feedback.onPressOut}
      style={styles.pressable}
    >
      <Animated.View style={[styles.card, feedback.animatedStyle]}>
        <EntryInkBackdrop tone={tone} />
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.caption} numberOfLines={2}>
          {caption}
        </Text>
        <View style={styles.footer}>
          <View style={styles.arrow}>
            <Ionicons name="chevron-forward" size={16} color={colors.white} />
          </View>
          <Text style={styles.emoji}>{emoji}</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: { flex: 1 },
  card: {
    flex: 1,
    minHeight: 150,
    padding: space.md,
    gap: space.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(73,101,114,0.16)',
    overflow: 'hidden',
    ...cardShadow,
  },
  title: { ...typography.heading, color: colors.ink, fontWeight: '700' },
  caption: { ...typography.caption, color: colors.ink, opacity: 0.76 },
  footer: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  arrow: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: { fontSize: 44 },
});
