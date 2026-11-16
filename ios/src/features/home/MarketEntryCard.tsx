// Home 的「国内 / 国外」大入口卡片，决定新建 trip 的 trips.market。
// 版式：标题左上、说明在下，大 emoji 靠右下；国内偏蓝灰、国外偏米沙，对应效果图。
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';

type Props = {
  emoji: string;
  title: string;
  caption: string;
  tone?: 'blue' | 'sand';
  onPress: () => void;
};

const TONE_BG = { blue: colors.primarySoft, sand: colors.bgMuted } as const;

export function MarketEntryCard({ emoji, title, caption, tone = 'blue', onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}，${caption}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: TONE_BG[tone] }, pressed && styles.pressed]}
    >
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.caption} numberOfLines={2}>
        {caption}
      </Text>
      <View style={styles.footer}>
        <View style={styles.arrow}>
          <Ionicons name="chevron-forward" size={16} color={colors.ink} />
        </View>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minHeight: 150,
    padding: space.md,
    gap: space.xs,
    borderRadius: radius.lg,
    ...cardShadow,
  },
  pressed: { opacity: 0.85 },
  title: { ...typography.heading, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkSecondary },
  footer: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  arrow: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: { fontSize: 44 },
});
