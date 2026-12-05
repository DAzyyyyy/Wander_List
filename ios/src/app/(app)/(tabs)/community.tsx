import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Alert, Text, TextInput } from '@/core/i18n/native';
import { triggerFeedback } from '@/core/interaction/pressFeedback';
import { COMMUNITY_TRIPS, type CommunityTrip } from '@/features/community/recommendations';
import { useCommunityFavorites } from '@/features/community/useCommunityFavorites';
import { BrandMark } from '@/features/brand/BrandMark';
import { CommunityCover } from '@/features/community/CommunityCover';
import { loadPublications, type Publication } from '@/features/community/publications';
import { useAuth } from '@/features/auth/AuthProvider';

type Filter = 'all' | 'short' | 'long';

export default function CommunityScreen() {
  const router = useRouter();
  const { language } = useI18n();
  const { isDemo } = useAuth();
  const { favoriteIds, toggle, refresh } = useCommunityFavorites();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [surprise, setSurprise] = useState<CommunityTrip | null>(null);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [publicationError, setPublicationError] = useState(false);
  useFocusEffect(useCallback(() => {
    if (isDemo) return; // 演示模式：只展示静态精选路线，不请求真实用户分享
    void refresh();
    void loadPublications().then((data) => { setPublications(data); setPublicationError(false); }).catch(() => setPublicationError(true));
  }, [refresh, isDemo]));

  const trips = useMemo(
    () => COMMUNITY_TRIPS.filter((trip) => {
      const text = [trip.cityZh, trip.cityEn, trip.summaryZh, trip.summaryEn, ...trip.tagsZh, ...trip.tagsEn, ...trip.days.flatMap((day) => [...day.stopsZh, ...day.stopsEn])].join(' ').toLowerCase();
      return text.includes(query.trim().toLowerCase()) && (filter === 'all' || (filter === 'short' ? trip.duration <= 3 : trip.duration >= 4));
    }),
    [filter, query],
  );

  const matchingPublications = publications.filter((p) => `${p.city} ${p.review}`.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'all' || (filter === 'short' ? p.duration <= 3 : p.duration >= 4)));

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
              {language === 'zh' ? '收藏精选路线，也可以作为 AI 生成新行程的参考。' : 'Save curated routes or use one as a reference for your next AI plan.'}
            </Text>
          </View>
        </View>

        <Pressable accessibilityRole="button" onPress={() => { triggerFeedback('selection'); setSurprise((previous) => { const choices = COMMUNITY_TRIPS.filter((item) => item.id !== previous?.id); return choices[Math.floor(Math.random() * choices.length)]; }); }} style={styles.surprise}>
          <Text style={styles.surpriseTitle}>{language === 'zh' ? '🎲 不知道去哪？抽个旅行灵感' : '🎲 Need inspiration? Surprise me'}</Text>
          {surprise && <Text style={styles.surpriseCopy} onPress={(event) => { event.stopPropagation(); router.push(`/community/${surprise.id}` as Href); }}>{language === 'zh' ? surprise.cityZh : surprise.cityEn} · {language === 'zh' ? surprise.summaryZh : surprise.summaryEn} →</Text>}
        </Pressable>
        <TextInput
          accessibilityLabel={language === 'zh' ? '搜索路线' : 'Search routes'}
          placeholder={language === 'zh' ? '搜索城市、兴趣或路线' : 'Search cities or interests'}
          placeholderTextColor={colors.inkTertiary}
          value={query}
          onChangeText={setQuery}
          style={styles.search}
          autoCorrect={false}
        />
        <View style={styles.segment}>
          <SegmentButton active={filter === 'all'} label={language === 'zh' ? '全部' : 'All'} onPress={() => setFilter('all')} />
          <SegmentButton active={filter === 'short'} label={language === 'zh' ? '3 天及以内' : 'Up to 3 days'} onPress={() => setFilter('short')} />
          <SegmentButton active={filter === 'long'} label={language === 'zh' ? '4 天及以上' : '4+ days'} onPress={() => setFilter('long')} />
        </View>
        {publicationError && <Text style={styles.resultCount}>{language === 'zh' ? '用户分享暂时无法加载，请稍后重试。' : 'Unable to load shared trips. Please try again later.'}</Text>}
        {matchingPublications.map((p) => <Pressable key={p.id} style={styles.card} onPress={() => router.push(`/community/shared/${p.id}` as Href)}><View style={styles.cover}><CommunityCover city={p.city} market={p.market} trip={{ id: p.id, cityZh: p.city, cityEn: p.city, summaryZh: p.review, summaryEn: p.review, duration: p.duration, author: p.author ?? '', likes: 0, tagsZh: [], tagsEn: [], days: [] }} /></View><View style={styles.cardBody}><Text style={styles.cardTitle}>{p.city} · {p.duration} {language === 'zh' ? '天' : 'days'}</Text><Text style={styles.author}>{p.author ?? (language === 'zh' ? '匿名旅客' : 'Anonymous traveler')}</Text><Text style={styles.summary}>{'★'.repeat(p.rating)}{'☆'.repeat(5 - p.rating)} · {p.review}</Text><Text style={styles.openText}>{language === 'zh' ? '查看分享行程 →' : 'View shared trip →'}</Text></View></Pressable>)}
        <Text style={styles.resultCount}>{language === 'zh' ? `精选路线 · ${trips.length} 条` : `${trips.length} curated routes`}</Text>

        {trips.length ? trips.map((trip) => (
          <CommunityCard
            key={trip.id}
            trip={trip}
            language={language}
            saved={favoriteIds.includes(trip.id)}
            onToggle={() => { triggerFeedback('light'); void toggle(trip.id).catch(() => Alert.alert('操作失败', '请稍后重试')); }}
            onOpen={() => router.push(`/community/${trip.id}` as Href)}
          />
        )) : matchingPublications.length ? null : (
          <View style={styles.empty}>
            <Ionicons name="search-outline" size={34} color={colors.inkTertiary} />
            <Text style={styles.emptyTitle}>{language === 'zh' ? '没有找到路线' : 'No routes found'}</Text>
            <Text style={styles.emptyBody}>{language === 'zh' ? '试试其他城市或筛选条件' : 'Try another city or filter.'}</Text>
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
        <CommunityCover trip={trip} city={city} market="domestic" />
        <View style={styles.daysPill}><Text style={styles.daysText}>{trip.duration} {language === 'zh' ? '天' : 'days'}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={saved ? '取消收藏' : '收藏路线'} onPress={(event) => { event.stopPropagation(); onToggle(); }} style={styles.heartButton}>
          <Ionicons name={saved ? 'heart' : 'heart-outline'} size={24} color={saved ? colors.danger : colors.ink} />
        </Pressable>
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardHeading}>
          <Text style={styles.cardTitle}>{city} · {trip.duration} {language === 'zh' ? '日路线' : 'day route'}</Text>

        </View>
        <Text style={styles.author}>{language === 'zh' ? 'Wander List 精选' : 'Curated by Wander List'}</Text>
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
  surprise: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.dangerSoft, gap: space.xs },
  surpriseTitle: { ...typography.body, color: colors.ink, fontWeight: '700' },
  surpriseCopy: { ...typography.body, color: colors.primary },
  hero: { flexDirection: 'row', gap: space.md, alignItems: 'center', padding: space.md, borderRadius: radius.lg, backgroundColor: colors.primary },
  heroIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  heroTitle: { ...typography.heading, color: colors.white },
  heroBody: { ...typography.caption, color: 'rgba(255,255,255,0.82)', marginTop: 2 },
  flex: { flex: 1 },
  search: { ...typography.body, color: colors.ink, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12 },
  resultCount: { ...typography.caption, color: colors.inkSecondary, fontWeight: '600' },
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
