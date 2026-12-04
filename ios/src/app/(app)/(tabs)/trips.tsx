import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { supabase } from '@/core/supabase/client';
import { useI18n } from '@/core/i18n';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';
import { BrandMark } from '@/features/brand/BrandMark';
import { useAuth } from '@/features/auth/AuthProvider';
import { SwipeTripRow } from '@/features/home/SwipeTripRow';
import { TripCard } from '@/features/home/TripCard';
import { splitTrips } from '@/features/home/tripTimeline';
import { useTripLibrary, type TripLibraryItem } from '@/features/home/useTripLibrary';
import { deleteTrip, leaveTrip } from '@/features/members/api';
import { Alert, Text } from '@/core/i18n/native';

type ListTab = 'future' | 'past' | 'published';

export default function TripsTabScreen() {
  const { session } = useAuth();
  const { language } = useI18n();
  const router = useRouter();
  const { tab: requestedTab } = useLocalSearchParams<{ tab?: string }>();
  const [publishedIds, setPublishedIds] = useState<string[]>([]);
  const [publishedError, setPublishedError] = useState(false);
  const [tab, setTab] = useState<ListTab>('future');
  useEffect(() => { if (requestedTab === 'published') { setTab('published'); router.setParams({ tab: undefined }); } }, [requestedTab, router]);
  const { items, loading, refreshing, error, refresh, toggleFavorite, removeLocal } = useTripLibrary();
  const groups = useMemo(() => splitTrips(items), [items]);
  const ownerTripIds = useMemo(() => items.filter((item) => item.trip.owner_id === session?.user.id).map((item) => item.trip.id).join(','), [items, session?.user.id]);
  useFocusEffect(useCallback(() => {
    let active = true;
    const ids = ownerTripIds ? ownerTripIds.split(',') : [];
    void Promise.all(ids.map((id) => supabase.rpc('my_community_publication', { p_trip_id: id }))).then((results) => {
      if (!active) return;
      if (results.some((result) => result.error)) { setPublishedError(true); return; }
      setPublishedError(false); setPublishedIds(ids.filter((_, index) => (results[index].data?.length ?? 0) > 0));
    }).catch(() => { if (active) setPublishedError(true); });
    return () => { active = false; };
  }, [ownerTripIds]));
  const visible = tab === 'published' ? items.filter((item) => publishedIds.includes(item.trip.id)) : groups[tab];

  function confirmRemove(item: TripLibraryItem) {
    const owner = item.trip.owner_id === session?.user.id;
    Alert.alert(
      owner ? '删除这个行程？' : '退出这个行程？',
      owner ? '行程、成员、账单和结算数据都会删除，无法恢复。' : '退出后将无法再查看同行内容。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: owner ? '删除' : '退出',
          style: 'destructive',
          onPress: () => {
            void (owner ? deleteTrip(item.trip.id) : leaveTrip(item.trip.id))
              .then(() => removeLocal(item.trip.id))
              .catch(() => Alert.alert('操作失败', '请检查网络后重试'));
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.titleRow}>
          <BrandMark size={38} />
          <View>
            <Text style={styles.title}>我的行程</Text>
            <Text style={styles.titleCaption}>{language === 'zh' ? '点击爱心收藏 · 左滑删除' : 'Tap the heart to save · Swipe left to remove'}</Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={language === 'zh' ? '查看收藏' : 'View favorites'} onPress={() => router.push('/favorites' as Href)} style={styles.favoritesButton} contentStyle={styles.favoritesContent}>
            <Text style={styles.favoritesText}>{language === 'zh' ? '♡ 收藏' : '♡ Saved'}</Text>
          </FeedbackPressable>
        </View>

        <View style={styles.tabs}>
          {([
            { value: 'future' as const, label: language === 'zh' ? '未来' : 'Upcoming', count: groups.future.length },
            { value: 'past' as const, label: language === 'zh' ? '过去' : 'Past', count: groups.past.length },
            { value: 'published' as const, label: language === 'zh' ? '已分享' : 'Shared', count: publishedIds.length },
          ]).map((item) => (
            <FeedbackPressable
              key={item.value}
              accessibilityRole="tab"
              selected={tab === item.value}
              onPress={() => setTab(item.value)}
              style={styles.tabPressable}
              contentStyle={[styles.tab, tab === item.value && styles.tabActive]}
            >
              <Text style={[styles.tabText, tab === item.value && styles.tabTextActive]}>
                {item.label} {item.count}
              </Text>
            </FeedbackPressable>
          ))}
        </View>

        {tab === 'published' && publishedError ? <Text style={styles.titleCaption}>{language === 'zh' ? '分享状态加载失败，请返回后重试。' : 'Could not load sharing status. Please try again.'}</Text> : null}
        {loading ? (
          <WLLoadingState message="正在加载行程…" />
        ) : error ? (
          <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
        ) : tab === 'published' && publishedError ? null : visible.length === 0 ? (
          <WLEmptyState
            emoji={tab === 'future' ? '🧳' : '🗺️'}
            title={tab === 'published' ? (language === 'zh' ? '还没有分享的行程' : 'No shared trips yet') : tab === 'future' ? '还没有未来行程' : '还没有过去行程'}
            message={tab === 'published' ? (language === 'zh' ? '发布或预约发布的行程会出现在这里' : 'Published and scheduled trips appear here.') : tab === 'future' ? '回首页选国内或国外，开始规划下一站' : '完成的旅行会按日期出现在这里'}
          />
        ) : (
          <View style={styles.list}>
            {visible.map((item) => (
              <View key={item.trip.id}>
              {tab === 'published' && <Text style={styles.titleCaption}>{Date.now() >= Date.parse(`${item.trip.end_date}T12:00:00Z`) + 86400000 ? (language === 'zh' ? '已公开' : 'Public') : (language === 'zh' ? '已预约，行程结束后公开' : 'Scheduled to publish after your trip')}</Text>}
              {tab === 'published' && <FeedbackPressable accessibilityRole="button" onPress={() => router.push(`/trips/${item.trip.id}/publish` as Href)}><Text style={styles.manage}>{language === 'zh' ? '管理分享与评价 ›' : 'Manage sharing & review ›'}</Text></FeedbackPressable>}
              <SwipeTripRow
                key={item.trip.id}
                favorite={item.favorite}
                onFavorite={() => { void toggleFavorite(item.trip.id).catch(() => Alert.alert('收藏失败', '请稍后重试')); }}
                onDelete={() => confirmRemove(item)}
              >
                <TripCard trip={item.trip} photo={item.photo} favorite={item.favorite} onFavorite={() => { void toggleFavorite(item.trip.id).catch(() => Alert.alert('收藏失败', '请稍后重试')); }} />
              </SwipeTripRow>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm },
  favoritesButton: { marginLeft: 'auto' },
  favoritesContent: { paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  favoritesText: { ...typography.body, color: colors.primary, fontWeight: '700' },
  title: { ...typography.title, color: colors.ink },
  titleCaption: { ...typography.caption, color: colors.inkTertiary },
  tabs: { flexDirection: 'row', backgroundColor: colors.bgMuted, borderRadius: radius.pill, padding: 4 },
  tabPressable: { flex: 1 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.pill },
  tabActive: { backgroundColor: colors.primary },
  tabText: { ...typography.body, color: colors.inkSecondary, fontWeight: '600' },
  tabTextActive: { color: colors.white },
  list: { gap: space.md },
  manage: { ...typography.caption, color: colors.primary, fontWeight: '700', paddingBottom: space.xs },
});
