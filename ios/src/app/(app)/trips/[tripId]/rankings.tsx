import { TripNavigation } from '@/features/itinerary/TripNavigation';
// 榜单页（Task 3.8，screens.md 第 9 节）：景点 / 餐厅两个 tab，「加入行程」→ 选哪一天 → replan insert。
// 榜单接口在 Agent 服务里，返回的 POI 都已写进 poi_cache，所以 insert 和封面图都能直接用。
import {
  useLocalSearchParams,
  useRouter,
  type Href } from 'expo-router';
import { useCallback,
  useEffect,
  useMemo,
  useState } from 'react';
import { FlatList,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, useToast, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { config } from '@/core/config';
import type { RankedPoi } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { loadItinerary } from '@/features/itinerary/api';
import { replanErrorOverride } from '@/features/itinerary/editable';
import { markItineraryDirty } from '@/features/itinerary/dirty';
import { dayDateLabel } from '@/features/itinerary/format';
import type { LoadResult } from '@/features/itinerary/offlineCache';
import { poiPhotoSource } from '@/features/itinerary/photo';
import { replanItem } from '@/features/itinerary/replanApi';
import { PageHeader } from '@/features/profile/PageHeader';
import { fetchRankings, type RankingType } from '@/features/rankings/api';
import { DayPickerSheet, type DayOption } from '@/features/rankings/DayPickerSheet';
import { poiIdsInItinerary, tripDayCount } from '@/features/rankings/format';
import { RankingRow } from '@/features/rankings/RankingRow';
import { Text } from '@/core/i18n/native';

type TabState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: RankedPoi[] };
type Added = { poiId: string; dayIndex: number; itemId: string | null };

const TABS: { type: RankingType; label: string }[] = [
  { type: 'attraction', label: '景点榜' },
  { type: 'restaurant', label: '餐厅榜' },
];

export default function RankingsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const toast = useToast();
  const [trip, setTrip] = useState<LoadResult | null>(null);
  const [tripError, setTripError] = useState(false);
  const [token, setToken] = useState<string | undefined>();
  const [tab, setTab] = useState<RankingType>('attraction');
  const [tabs, setTabs] = useState<Partial<Record<RankingType, TabState>>>({});
  const [picking, setPicking] = useState<RankedPoi | null>(null);
  const [adding, setAdding] = useState<string | null>(null); // 正在加入的 poi_id
  const [added, setAdded] = useState<Added[]>([]);

  const loadTrip = useCallback(async () => {
    setTripError(false);
    try {
      setTrip(await loadItinerary(tripId));
    } catch (e) {
      console.warn('loadItinerary failed', e);
      setTripError(true);
    }
  }, [tripId]);

  useEffect(() => {
    loadTrip();
    supabase.auth.getSession().then(({ data }) => setToken(data.session?.access_token));
  }, [loadTrip]);

  const loadTab = useCallback(
    async (type: RankingType) => {
      if (!trip) return;
      setTabs((prev) => ({ ...prev, [type]: { status: 'loading' } }));
      try {
        const items = await fetchRankings({ city: trip.trip.destination_city, type, market: trip.trip.market });
        setTabs((prev) => ({ ...prev, [type]: { status: 'ready', items } }));
      } catch (e) {
        console.warn('fetchRankings failed', e);
        setTabs((prev) => ({ ...prev, [type]: { status: 'error', message: e instanceof ApiError ? e.userMessage : '榜单没加载出来' } }));
      }
    },
    [trip],
  );

  // 第一次进入某个 tab 才请求（服务端有 24 小时缓存）
  useEffect(() => {
    if (trip && !tabs[tab]) loadTab(tab);
  }, [trip, tab, tabs, loadTab]);

  const existing = useMemo(() => poiIdsInItinerary(trip?.items ?? []), [trip]);
  const dayCount = trip ? tripDayCount(trip.trip.start_date, trip.trip.end_date) : 0;
  const dayOptions: DayOption[] = useMemo(() => {
    if (!trip) return [];
    return Array.from({ length: dayCount }, (_, i) => {
      const dayIndex = i + 1;
      const count = trip.items.filter((it) => it.day_index === dayIndex).length;
      return { dayIndex, label: `第 ${dayIndex} 天`, hint: `${dayDateLabel(trip.trip.start_date, dayIndex)} · 已有 ${count} 个安排` };
    });
  }, [trip, dayCount]);

  async function insertInto(poi: RankedPoi, dayIndex: number, meal?: 'lunch' | 'dinner') {
    if (!trip?.itinerary) return;
    setPicking(null);
    setAdding(poi.poi_id);
    try {
      const result = await replanItem(
        { itineraryId: trip.itinerary.id, action: 'insert', insert: { provider: poi.provider, poiId: poi.poi_id, dayIndex, meal } },
        [],
      );
      setAdded((prev) => [...prev, { poiId: poi.poi_id, dayIndex, itemId: result.newItemId }]);
      markItineraryDirty(tripId); // 行程页回来时静默刷新
      toast.show(`已加入第 ${dayIndex} 天`);
    } catch (e) {
      console.warn('insert failed', e);
      toast.show(insertErrorMessage(e, poi));
    } finally {
      setAdding(null);
    }
  }

  const lastAdded = added[added.length - 1];
  const state = tabs[tab];
  const offline = trip?.fromCache === true;
  const canAdd = !!trip?.itinerary && !offline;

  return (
    <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
      {!embedded && <PageHeader title={trip ? `${trip.trip.destination_city}榜单` : '榜单'} />}
      {!embedded && <TripNavigation tripId={tripId} active="rankings" />}

      {tripError ? (
        <WLEmptyState fill emoji="📡" title="行程没加载出来" message="检查一下网络再试" actionLabel="重试" onAction={loadTrip} />
      ) : !trip ? (
        <WLLoadingState fill message="正在加载…" />
      ) : (
        <>
          <View style={styles.tabs}>
            {TABS.map((t) => {
              const selected = t.type === tab;
              return (
                <Pressable
                  key={t.type}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setTab(t.type)}
                  style={[styles.tab, selected && styles.tabSelected]}
                >
                  <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {offline ? <Text style={styles.offline}>离线模式，联网后才能加入行程</Text> : null}
          {!trip.itinerary ? <Text style={styles.offline}>还没有生成行程，先生成再加入</Text> : null}

          {!state || state.status === 'loading' ? <WLLoadingState fill message="正在加载榜单…" /> : null}
          {state?.status === 'error' ? (
            <WLEmptyState fill emoji="🏆" title="榜单没加载出来" message={state.message} actionLabel="重试" onAction={() => loadTab(tab)} />
          ) : null}
          {state?.status === 'ready' && state.items.length === 0 ? (
            <WLEmptyState fill emoji="🏆" title="这个城市还没有榜单" message="换个 tab 看看" />
          ) : null}
          {state?.status === 'ready' && state.items.length > 0 ? (
            <FlatList
              data={state.items}
              keyExtractor={(p) => `${p.provider}:${p.poi_id}`}
              contentContainerStyle={styles.list}
              ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
              renderItem={({ item, index }) => (
                <RankingRow
                  poi={item}
                  rank={index + 1}
                  photo={poiPhotoSource({ kind: 'poi', poi_id: item.poi_id }, trip.trip.market, token, config.apiBaseUrl, 240)}
                  state={
                    adding === item.poi_id
                      ? 'adding'
                      : added.some((a) => a.poiId === item.poi_id)
                        ? 'added'
                        : existing.has(item.poi_id)
                          ? 'in_itinerary'
                          : 'idle'
                  }
                  disabled={!canAdd || adding !== null}
                  onAdd={() => setPicking(item)}
                />
              )}
            />
          ) : null}

          {lastAdded ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.navigate(
                  `/trips/${tripId}/itinerary?day=${lastAdded.dayIndex}${lastAdded.itemId ? `&item=${lastAdded.itemId}` : ''}` as Href,
                )
              }
              style={styles.viewBar}
            >
              <Text style={styles.viewBarText}>已加入 {added.length} 个 · 去行程里看看 ›</Text>
            </Pressable>
          ) : null}
        </>
      )}

      <DayPickerSheet
        visible={picking !== null}
        title={picking ? `加入「${picking.name}」` : ''}
        options={dayOptions}
        showMeal={picking?.category === 'restaurant'}
        onPick={(day, meal) => picking && insertInto(picking, day, meal)}
        onCancel={() => setPicking(null)}
      />
      {toast.node}
    </SafeAreaView>
  );
}

function insertErrorMessage(e: unknown, poi: RankedPoi): string {
  if (!(e instanceof ApiError)) return '加入失败，请重试';
  const override = replanErrorOverride('insert', poi.category === 'restaurant' ? 'restaurant' : 'poi', e.code);
  if (override) return override;
  // NOT_FOUND 通用文案「内容已被删除」对 insert 不合适：后端意思是这个 POI 不在缓存里
  if (e.code === 'NOT_FOUND') return '这个地点暂时加不进去，刷新榜单再试';
  return e.userMessage;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.bgMuted },
  tabSelected: { backgroundColor: colors.primary },
  tabText: { ...typography.body, fontWeight: '600', color: colors.ink },
  tabTextSelected: { color: colors.white },
  offline: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center', paddingBottom: space.xs },
  list: { paddingHorizontal: space.lg, paddingVertical: space.sm, paddingBottom: space.xl * 2 },
  viewBar: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: space.lg,
    alignItems: 'center',
    paddingVertical: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
  viewBarText: { ...typography.body, fontWeight: '600', color: colors.white },
});
