// 问卷 Step 1 的节奏卡片 —— 用户打开 App 的第一印象，也是 demo 视频的第一个镜头。
// 选中态按 design-tokens.md 第 5 节：primary 2px 边框 + primarySoft 底，不加勾选图标。
// 边框常驻 2px（未选中时是 border 色），避免选中时卡片尺寸跳动。
import { Pressable, StyleSheet, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import type { PaceOption } from './options';
import { Text } from '@/core/i18n/native';

const MAX_DOTS = 5;

type Props = {
  option: PaceOption;
  selected: boolean;
  onPress: () => void;
};

export function PaceCard({ option, selected, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${option.title}，${option.description}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && styles.pressed]}
    >
      <View style={[styles.emojiWrap, selected && styles.emojiWrapSelected]}>
        <Text style={styles.emoji}>{option.emoji}</Text>
      </View>

      <View style={styles.text}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, selected && styles.titleSelected]}>{option.title}</Text>
          {/* 一天去几个地方的示意点 */}
          <View style={styles.dots}>
            {Array.from({ length: MAX_DOTS }, (_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i < option.spotsPerDay && (selected ? styles.dotOnSelected : styles.dotOn),
                ]}
              />
            ))}
          </View>
        </View>
        <Text style={styles.description}>{option.description}</Text>
      </View>
    </Pressable>
  );
}

const DOT = 6;

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...cardShadow,
  },
  cardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  pressed: { opacity: 0.85 },
  emojiWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  emojiWrapSelected: { backgroundColor: colors.bg },
  emoji: { fontSize: 24 },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { ...typography.heading, color: colors.ink },
  titleSelected: { color: colors.primary },
  description: { ...typography.caption, color: colors.inkSecondary },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: colors.border },
  dotOn: { backgroundColor: colors.inkTertiary },
  dotOnSelected: { backgroundColor: colors.primary },
});
