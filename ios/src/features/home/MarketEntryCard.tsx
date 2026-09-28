// Home 的「国内 / 国外」大入口卡片，决定新建 trip 的 trips.market。
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';

type Props = {
  emoji: string;
  title: string;
  caption: string;
  onPress: () => void;
};

export function MarketEntryCard({ emoji, title, caption, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}，${caption}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.emojiWrap}>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.caption}>{caption}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    padding: space.md,
    gap: space.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
    ...cardShadow,
  },
  pressed: { opacity: 0.85 },
  emojiWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  emoji: { fontSize: 24 },
  title: { ...typography.heading, color: colors.primary },
  caption: { ...typography.caption, color: colors.inkSecondary },
});
