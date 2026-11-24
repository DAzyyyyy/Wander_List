import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';
import { triggerFeedback } from '@/core/interaction/pressFeedback';
import { COMMUNITY_TRIPS, type CommunityTrip } from '@/features/community/recommendations';
import { useCommunityFavorites } from '@/features/community/useCommunityFavorites';
import { BrandMark } from '@/features/brand/BrandMark';
import { DestinationFallbackCover } from '@/features/home/DestinationFallbackCover';

type Filter = 'discover' | 'saved';

export default function CommunityScreen() {
  const router = useRouter();
  const { language } = useI18n();
  const { favoriteIds, toggle, refresh } = useCommunityFavorites();
  const [filter, setFilter] = useState<Filter>('discover');
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const trips = useMemo(
    () => filter === 'discover' ? COMMUNITY_TRIPS : COMMUNITY_TRIPS.filter((trip) => favoriteIds.includes(trip.id)),
    [favoriteIds, filter],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <BrandMark size={38} />
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{language === 'zh' ? '社群' : 'Community'}</Text>
            <Text style={styles.subtitle}>{language === 'zh' ? '看看大家怎么旅行' : 'Routes worth borrowing'}</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <View style={styles.heroIcon}><Ionicons name="people" size={26} color={colors.white} /></View>
          <View style={styles.flex}>
            <Text style={styles.heroTitle}>{language === 'zh' ? '从好路线开始灵感' : 'Start with a route you love'}</Text>
            <Text style={styles.heroBody}>
              {language === 'zh' ? '收藏大家的路线，也可以作为 AI 生成新行程的参考。' : 'Save community routes or use one as a reference for your next AI plan.'}
            </Text>
          </View>
        </View>

        <View style={styles.segment}>
          <SegmentButton active={filter === 'discover'} label={language === 'zh' ? '精选推荐' : 'Discover'} onPress={() => setFilter('discover')} />
          <SegmentButton active={filter === 'saved'} label={language === 'zh' ? `已收藏 ${favoriteIds.length}` : `Saved ${favoriteIds.length}`} onPress={() => setFilter('saved')} />
        </View>

        {trips.length ? trips.map((trip) => (
          <CommunityCard
            key={trip.id}
            trip={trip}
            language={language}
            saved={favoriteIds.includes(trip.id)}
            onToggle={() => { triggerFeedback('light'); void toggle(trip.id); }}
            onOpen={() => router.push(`/community/${trip.id}` as Href)}
          />
        )) : (
          <View style={styles.empty}>
            <Ionicons name="heart-outline" size={34} color={colors.inkTertiary} />
            <Text style={styles.emptyTitle}>{language === 'zh' ? '还没有收藏路线' : 'No saved routes yet'}</Text>
            <Text style={styles.emptyBody}>{language === 'zh' ? '去精选推荐里点一下爱心吧' : 'Tap a heart in Discover to save one.'}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SegmentButton({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { triggerFeedback('selection'); onPress(); }} style={[styles.segmentButton, active && styles.segmentActive]}>
      <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>{label}</Text>
    </Pressable>
  );
}

function CommunityCard({ trip, language, saved, onToggle, onOpen }: {
  trip: CommunityTrip;
  language: 'zh' | 'en';
  saved: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const city = language === 'zh' ? trip.cityZh : trip.cityEn;
  const tags = language === 'zh' ? trip.tagsZh : trip.tagsEn;
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.cover}>
        <DestinationFallbackCover city={city} market="domestic" />
        <View style={styles.daysPill}><Text style={styles.daysText}>{trip.duration} {language === 'zh' ? '天' : 'days'}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={saved ? '取消收藏' : '收藏路线'} onPress={(event) => { event.stopPropagation(); onToggle(); }} style={styles.heartButton}>
          <Ionicons name={saved ? 'heart' : 'heart-outline'} size={24} color={saved ? colors.danger : colors.ink} />
        </Pressable>
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardHeading}>
          <Text style={styles.cardTitle}>{city} · {trip.duration} {language === 'zh' ? '日路线' : 'day route'}</Text>
          <View style={styles.likes}><Ionicons name="heart" size={13} color={colors.danger} /><Text style={styles.likesText}>{trip.likes}</Text></View>
        </View>
        <Text style={styles.author}>{trip.author}</Text>
        <Text style={styles.summary}>{language === 'zh' ? trip.summaryZh : trip.summaryEn}</Text>
        <View style={styles.tags}>{tags.map((tag) => <View key={tag} style={styles.tag}><Text style={styles.tagText}>{tag}</Text></View>)}</View>
        <View style={styles.openRow}>
          <Text style={styles.openText}>{language === 'zh' ? '查看完整路线' : 'View full route'}</Text>
          <Ionicons name="arrow-forward" size={18} color={colors.primary} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.md, paddingBottom: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  headerCopy: { gap: 1 },
  title: { ...typography.title, color: colors.ink },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  hero: { flexDirection: 'row', gap: space.md, alignItems: 'center', padding: space.md, borderRadius: radius.lg, backgroundColor: colors.primary },
  heroIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  heroTitle: { ...typography.heading, color: colors.white },
  heroBody: { ...typography.caption, color: 'rgba(255,255,255,0.82)', marginTop: 2 },
  flex: { flex: 1 },
  segment: { flexDirection: 'row', padding: 4, borderRadius: radius.pill, backgroundColor: colors.bgMuted },
  segmentButton: { flex: 1, minHeight: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.surface, ...cardShadow },
  segmentLabel: { ...typography.body, color: colors.inkSecondary, fontWeight: '600' },
  segmentLabelActive: { color: colors.primary },
  card: { overflow: 'hidden', borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...cardShadow },
  pressed: { opacity: 0.88 },
  cover: { height: 174, overflow: 'hidden' },
  daysPill: { position: 'absolute', left: space.sm, top: space.sm, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(42,47,54,0.72)' },
  daysText: { ...typography.caption, color: colors.white, fontWeight: '700' },
  heartButton: { position: 'absolute', right: space.sm, top: space.sm, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(252,250,246,0.92)' },
  cardBody: { padding: space.md, gap: space.sm },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  cardTitle: { ...typography.heading, color: colors.ink, flex: 1 },
  likes: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  likesText: { ...typography.caption, color: colors.inkSecondary },
  author: { ...typography.caption, color: colors.inkTertiary },
  summary: { ...typography.body, color: colors.inkSecondary },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  tagText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  openRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs, marginTop: space.xs },
  openText: { ...typography.caption, color: colors.primary, fontWeight: '700' },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxl },
  emptyTitle: { ...typography.heading, color: colors.ink },
  emptyBody: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
});
