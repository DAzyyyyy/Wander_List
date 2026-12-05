// 行程卡片 v1（Task 2.15）：静态展示。一键修改（⋯）、地图、翻转动画留到 Phase 3。
// 封面：itinerary_items 里没有图片地址（图在 poi_cache，客户端读不到），先用按类型配色的占位封面。
import { PoiImage } from '@/features/itinerary/PoiImage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import type { ItineraryItem, ItineraryItemKind } from '@/core/models';
import { formatDuration, formatTicketPrice, formatTimeRange } from './format';
import type { PhotoSource } from './photo';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { translateText } from '@/core/i18n/translate';

const KIND_STYLE: Record<ItineraryItemKind, { emoji: string; label: string; bg: string }> = {
  poi: { emoji: '📍', label: '景点', bg: colors.primarySoft },
  meal: { emoji: '🍜', label: '用餐', bg: '#F6EAD9' },
  transit: { emoji: '🚇', label: '交通', bg: colors.bgMuted },
  lodging: { emoji: '🏨', label: '住宿', bg: colors.successSoft },
  free: { emoji: '☕', label: '自由活动', bg: colors.bgMuted },
};

export type ItineraryCardProps = {
  item: ItineraryItem;
  position: number; // 当天第几站（1 起）
  total: number;
  nextStop: { title: string; distance: string } | null;
  width: number;
  pending?: boolean; // 一键修改进行中：卡片置灰转圈，等结果回来再翻转
  onMenu?: () => void; // 不传 = 不显示 ⋯（locked 的 item、离线时）
  compact?: boolean; // AI 对话框展开时卡片区只有半屏：封面压矮、不显示下一站，其余内容在卡片里滚动查看
  photo?: PhotoSource | null; // 有就盖在占位封面上；加载失败（404 / 离线）自动退回占位
  onNavigate?: () => void;
};

export function ItineraryCard({ item, position, total, nextStop, width, photo, pending, onMenu, compact, onNavigate }: ItineraryCardProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null); // 按 uri 记失败，换了景点（replace 原地更新）会重试新图
  const feedback = usePressFeedback(0.93);
  const { language } = useI18n();
  const kind = KIND_STYLE[item.kind];
  const time = formatTimeRange(item.start_time, item.end_time);
  const durationRaw = formatDuration(item.duration_min);
  const duration = durationRaw ? translateText(durationRaw, language) : null;
  const ticket = formatTicketPrice(item.ticket_price_cents);
  const notes = language === 'en' && item.notes && /[\u3400-\u9fff]/.test(item.notes)
    ? `Recommended ${item.kind === 'meal' ? 'dining stop' : 'stop'}${duration ? ` · Suggested visit ${duration}` : ''}`
    : item.notes;

  return (
    <View style={[styles.card, { width }]}>
      <View style={styles.clip}>
        {/* 封面和介绍一起上下滚动，超出卡片的部分被裁掉；导航按钮固定在卡片底部 */}
        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} nestedScrollEnabled>
          <View style={[styles.cover, compact && styles.coverCompact, { backgroundColor: kind.bg }]}>
            <Text style={[styles.coverEmoji, compact && styles.coverEmojiCompact]}>{kind.emoji}</Text>
            {photo && photo.uri !== failedUri ? (
              <PoiImage
                source={photo}
                style={styles.coverImage}
                resizeMode="cover"
                onError={() => setFailedUri(photo.uri)}
                accessibilityIgnoresInvertColors
              />
            ) : null}
            <View style={styles.position}>
              <Text style={styles.positionText}>
                {kind.label} · {position}/{total}
              </Text>
            </View>
            {/* 这两个角标是产品卖点，要显眼：红底白字 */}
            {onMenu ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`修改「${item.title}」`}
                onPress={onMenu}
                disabled={pending}
                hitSlop={8}
                style={styles.menu}
              >
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.ink} />
              </Pressable>
            ) : null}
            <View style={styles.badges}>
              {item.needs_ticket ? <Badge label="🎫 需提前购票" /> : null}
              {item.needs_reservation ? <Badge label="📅 需提前预定" /> : null}
            </View>
          </View>

          <View style={[styles.info, compact && styles.infoCompact]}>
            <Text style={styles.title}>{item.title}</Text>

            {time ? (
              <View style={styles.row}>
                <Ionicons name="time-outline" size={18} color={colors.primary} />
                <Text style={styles.time}>{time}</Text>
                {duration ? (
                  <Text style={styles.meta}>
                    {item.kind === 'poi'
                      ? language === 'en' ? `Suggested ${duration}` : `建议游玩 ${duration}`
                      : duration}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {item.rating !== null || ticket ? (
              <View style={styles.row}>
                {item.rating !== null ? (
                  <>
                    <Ionicons name="star" size={16} color={colors.warning} />
                    <Text style={styles.metaStrong}>{Number(item.rating).toFixed(1)}</Text>
                  </>
                ) : null}
                {ticket ? <Text style={styles.meta}>{language === 'en' ? 'Ticket' : '门票'} {ticket}</Text> : null}
              </View>
            ) : null}

            {notes ? (
              <View style={styles.notes}>
                <Text style={styles.notesText}>{notes}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={[styles.footer, compact && styles.footerCompact]}>
          {onNavigate ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`导航到${item.title}`}
              onPress={() => {
                triggerFeedback('light');
                onNavigate();
              }}
              onPressIn={feedback.onPressIn}
              onPressOut={feedback.onPressOut}
            >
              <Animated.View style={[styles.navigate, feedback.animatedStyle]}>
                <Ionicons name="navigate" size={18} color={colors.white} />
                <Text style={styles.navigateText}>一键导航</Text>
              </Animated.View>
            </Pressable>
          ) : null}

          {nextStop && !compact ? (
            <View style={styles.next}>
              <Ionicons name="arrow-forward-circle-outline" size={18} color={colors.inkSecondary} />
              <Text style={styles.nextText} numberOfLines={1}>
                {language === 'en' ? 'Next' : '下一站'} {nextStop.title} · {language === 'en' ? 'approx.' : '直线约'} {nextStop.distance}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {pending ? (
        <View style={styles.pending} accessibilityLabel="正在修改">
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.pendingText}>正在重新安排…</Text>
        </View>
      ) : null}
    </View>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1, // 填满 FlipCard 包装层的高度
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  clip: { flex: 1, borderRadius: radius.lg, overflow: 'hidden' },
  scroll: { flex: 1 },
  cover: {
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  coverImage: { ...StyleSheet.absoluteFill },
  coverEmoji: { fontSize: 64 },
  coverCompact: { height: 80 },
  coverEmojiCompact: { fontSize: 36 },
  position: {
    position: 'absolute',
    right: space.md,
    bottom: space.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
  },
  positionText: { ...typography.caption, color: colors.inkSecondary },
  menu: {
    position: 'absolute',
    right: space.md,
    top: space.md,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  pending: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    backgroundColor: 'rgba(246,241,233,0.82)',
  },
  pendingText: { ...typography.caption, color: colors.inkSecondary },
  badges: { position: 'absolute', left: space.md, top: space.md, gap: space.xs, alignItems: 'flex-start' },
  badge: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  badgeText: { ...typography.caption, fontWeight: '600', color: colors.white },
  info: { padding: space.md, gap: space.sm },
  infoCompact: { paddingVertical: space.sm, gap: space.xs },
  // 固定在卡片底部，不随上面的内容滚动
  footer: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  footerCompact: { paddingTop: space.xs, paddingBottom: space.sm, gap: space.xs },
  title: { ...typography.heading, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  time: { ...typography.body, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  meta: { ...typography.caption, color: colors.inkSecondary, flexShrink: 1 },
  metaStrong: { ...typography.body, fontWeight: '600', color: colors.ink },
  notes: { backgroundColor: colors.bgMuted, borderRadius: radius.sm, padding: space.sm },
  notesText: { ...typography.caption, color: colors.inkSecondary },
  navigate: {
    minHeight: 40,
    flexShrink: 0,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
  },
  navigateText: { ...typography.caption, color: colors.white, fontWeight: '700' },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  nextText: { ...typography.caption, color: colors.inkSecondary, flexShrink: 1 },
});
