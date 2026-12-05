// 榜单里的一行：名次、封面、名称、评分、角标、「加入行程」。
import { PoiImage } from '@/features/itinerary/PoiImage';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import type { RankedPoi } from '@/core/models';
import { formatDuration, formatTicketPrice } from '../itinerary/format';
import type { PhotoSource } from '../itinerary/photo';
import { formatReviewCount } from './format';
import { Text } from '@/core/i18n/native';

type Props = {
  poi: RankedPoi;
  rank: number;
  photo: PhotoSource | null;
  state: 'idle' | 'adding' | 'added' | 'in_itinerary';
  onAdd: () => void;
  disabled?: boolean; // 离线时不能加
};

export function RankingRow({ poi, rank, photo, state, onAdd, disabled }: Props) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const reviews = formatReviewCount(poi.review_count);
  const ticket = formatTicketPrice(poi.ticket_price_cents);
  const duration = formatDuration(poi.avg_duration_min);
  const emoji = poi.category === 'restaurant' ? '🍜' : '📍';

  return (
    <View style={styles.row}>
      <Text style={[styles.rank, rank <= 3 && styles.rankTop]}>{rank}</Text>

      <View style={styles.thumb}>
        <Text style={styles.thumbEmoji}>{emoji}</Text>
        {photo && photo.uri !== failedUri ? (
          <PoiImage
            source={photo}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={() => setFailedUri(photo.uri)}
            accessibilityIgnoresInvertColors
          />
        ) : null}
      </View>

      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>
          {poi.name}
        </Text>
        {/* 名称独占一行；按钮放到下面一行右侧，避免窄屏上名称和角标被挤成两行 */}
        <View style={styles.footer}>
          <View style={styles.details}>
            <View style={styles.meta}>
              {poi.rating !== null ? <Text style={styles.rating}>★ {Number(poi.rating).toFixed(1)}</Text> : null}
              {reviews ? <Text style={styles.metaText}>{reviews}</Text> : null}
              {duration && poi.category !== 'restaurant' ? <Text style={styles.metaText}>建议 {duration}</Text> : null}
              {ticket ? <Text style={styles.metaText}>门票 {ticket}</Text> : null}
            </View>
            {poi.needs_ticket || poi.needs_reservation ? (
              <View style={styles.badges}>
                {/* 角标整体换到下一行，不在文字中间断开 */}
                {poi.needs_ticket ? <Text style={styles.badge} numberOfLines={1}>🎫 需提前购票</Text> : null}
                {poi.needs_reservation ? <Text style={styles.badge} numberOfLines={1}>📅 需提前预定</Text> : null}
              </View>
            ) : null}
          </View>
          <AddButton state={state} onPress={onAdd} disabled={disabled} name={poi.name} />
        </View>
      </View>
    </View>
  );
}

function AddButton({ state, onPress, disabled, name }: { state: Props['state']; onPress: () => void; disabled?: boolean; name: string }) {
  if (state === 'added' || state === 'in_itinerary') {
    return (
      <View style={[styles.add, styles.addDone]} accessibilityLabel={state === 'added' ? '已加入行程' : '已在行程里'}>
        <Text style={styles.addDoneText}>{state === 'added' ? '已加入' : '已在行程'}</Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`把${name}加入行程`}
      onPress={onPress}
      disabled={disabled || state === 'adding'}
      style={({ pressed }) => [styles.add, (disabled || pressed) && styles.addPressed]}
    >
      {state === 'adding' ? <ActivityIndicator color={colors.white} size="small" /> : <Text style={styles.addText}>加入行程</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  rank: { ...typography.heading, width: 22, textAlign: 'center', color: colors.inkTertiary },
  rankTop: { color: colors.primary },
  thumb: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  thumbEmoji: { fontSize: 28 },
  body: { flex: 1, minWidth: 0, gap: space.xs },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  details: { flex: 1, minWidth: 0, gap: space.xs },
  name: { ...typography.body, fontWeight: '600', color: colors.ink },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  rating: { ...typography.caption, fontWeight: '700', color: colors.warning },
  metaText: { ...typography.caption, color: colors.inkSecondary },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  badge: {
    ...typography.caption,
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
    flexShrink: 0,
  },
  add: {
    flexShrink: 0,
    minWidth: 76,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  addPressed: { opacity: 0.6 },
  addText: { ...typography.caption, fontWeight: '600', color: colors.white },
  addDone: { backgroundColor: colors.bgMuted },
  addDoneText: { ...typography.caption, fontWeight: '600', color: colors.inkSecondary },
});
