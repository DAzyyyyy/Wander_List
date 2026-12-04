import { TripNavigation } from '@/features/itinerary/TripNavigation';
// 单日地图（Task 3.6，screens.md 第 7 节）：当天 route（住宿起点）+ 编号 marker，点 marker ↔ 底部卡片联动。
// 整页就是全屏地图；点底部卡片的「查看卡片」回到行程页对应那张。
import {
  getCalendars } from 'expo-localization';
import { useLocalSearchParams,
  useRouter,
  type Href } from 'expo-router';
import { useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cardShadow, colors, radius, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';
import { config } from '@/core/config';
import { loadItinerary } from '@/features/itinerary/api';
import { DayMap } from '@/features/itinerary/DayMap';
import { dayDateLabel, formatTimeRange, groupByDay } from '@/features/itinerary/format';
import { buildStops, routeCoords, toMapCoord } from '@/features/itinerary/geo';
import type { LoadResult } from '@/features/itinerary/offlineCache';
import { shouldConvertToGcj } from '@/features/itinerary/mapCoordPolicy';
import { PageHeader } from '@/features/profile/PageHeader';
import { Text } from '@/core/i18n/native';

const SIDE = space.lg;
const GAP = space.sm;

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: LoadResult };

export default function DayMapScreen({ embedded = false, onOpenCard }: { embedded?: boolean; onOpenCard?: (dayIndex: number, itemId: string) => void } = {}) {
  const router = useRouter();
  const { tripId, day: dayParam } = useLocalSearchParams<{ tripId: string; day?: string }>();
  const { width } = useWindowDimensions();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [dayIndex, setDayIndex] = useState<number | null>(dayParam ? Number(dayParam) : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const stripRef = useRef<FlatList>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', data: await loadItinerary(tripId) });
    } catch (e) {
      console.warn('loadItinerary failed', e);
      setState({ status: 'error' });
    }
  }, [tripId]);

  useEffect(() => {
    load();
  }, [load]);

  const ready = state.status === 'ready' ? state.data : null;
  const days = useMemo(() => (ready ? groupByDay(ready.items) : []), [ready]);
  const day = days.find((d) => d.dayIndex === dayIndex) ?? days[0];
  const market = ready?.trip.market;
  const timeZone = getCalendars()[0]?.timeZone;
  const convert = shouldConvertToGcj(config.mapGcj02Override, timeZone);

  const stops = useMemo(
    () => (ready && day ? buildStops(ready.items, day.dayIndex, market, convert) : []),
    [ready, day, market, convert],
  );
  const base = useMemo(() => {
    const t = ready?.trip;
    if (!t || t.base_lat == null || t.base_lng == null) return null;
    return toMapCoord(t.base_lat, t.base_lng, market, convert);
  }, [ready, market, convert]);
  const route = useMemo(() => routeCoords(base, stops), [base, stops]);

  // 换天或数据变了：默认选中第一站
  useEffect(() => {
    setSelectedId((cur) => (cur && stops.some((s) => s.id === cur) ? cur : (stops[0]?.id ?? null)));
  }, [stops]);

  const cardWidth = width - SIDE * 2;
  const snap = cardWidth + GAP;

  function select(id: string, scrollStrip: boolean) {
    setSelectedId(id);
    if (!scrollStrip) return;
    const index = stops.findIndex((s) => s.id === id);
    if (index >= 0) stripRef.current?.scrollToOffset({ offset: index * snap, animated: true });
  }

  function onStripEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const index = Math.round(e.nativeEvent.contentOffset.x / snap);
    const stop = stops[index];
    if (stop && stop.id !== selectedId) select(stop.id, false);
  }

  function openCard(itemId: string) {
    if (!day) return;
    if (onOpenCard) onOpenCard(day.dayIndex, itemId);
    else router.navigate(`/trips/${tripId}/itinerary?day=${day.dayIndex}&item=${itemId}` as Href);
  }

  return (
    <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
      {!embedded && <PageHeader title={ready ? `${ready.trip.title} · 地图` : '地图'} />}
      {!embedded && <TripNavigation tripId={tripId} active="map" />}

      {state.status === 'loading' ? <WLLoadingState fill message="正在加载行程…" /> : null}
      {state.status === 'error' ? (
        <WLEmptyState fill emoji="📡" title="行程没加载出来" message="检查一下网络再试" actionLabel="重试" onAction={load} />
      ) : null}
      {state.status === 'ready' && !day ? (
        <WLEmptyState fill emoji="🗺️" title="还没有可以画的行程" message="先生成一份行程再来看地图" actionLabel="返回" onAction={() => router.back()} />
      ) : null}

      {ready && day ? (
        <>
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {days.map((d) => {
                const selected = d.dayIndex === day.dayIndex;
                return (
                  <FeedbackPressable
                    key={d.dayIndex}
                    accessibilityRole="tab"
                    selected={selected}
                    onPress={() => setDayIndex(d.dayIndex)}
                    contentStyle={[styles.tab, selected && styles.tabSelected]}
                  >
                    <Text style={[styles.tabTitle, selected && styles.tabTextSelected]}>Day {d.dayIndex}</Text>
                    <Text style={[styles.tabDate, selected && styles.tabTextSelected]}>{dayDateLabel(ready.trip.start_date, d.dayIndex)}</Text>
                  </FeedbackPressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.mapBox}>
            {stops.length === 0 ? (
              <WLEmptyState fill emoji="📍" title="这一天没有带位置的景点" message="换一天看看" />
            ) : (
              <>
                <DayMap
                  stops={stops}
                  base={base}
                  baseName={ready.trip.base_hotel_name}
                  route={route}
                  selectedId={selectedId}
                  onSelect={(id) => select(id, true)}
                />
                <View style={styles.stripWrap} pointerEvents="box-none">
                  <FlatList
                    ref={stripRef}
                    data={stops}
                    keyExtractor={(s) => s.id}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    snapToInterval={snap}
                    decelerationRate="fast"
                    onMomentumScrollEnd={onStripEnd}
                    contentContainerStyle={{ paddingHorizontal: SIDE }}
                    ItemSeparatorComponent={() => <View style={{ width: GAP }} />}
                    renderItem={({ item: s }) => (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`第 ${s.order} 站 ${s.title}，查看卡片`}
                        onPress={() => (s.id === selectedId ? openCard(s.id) : select(s.id, true))}
                        style={[styles.stop, { width: cardWidth }, s.id === selectedId && styles.stopSelected]}
                      >
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{s.order}</Text>
                        </View>
                        <View style={styles.stopBody}>
                          <Text style={styles.stopTitle} numberOfLines={1}>
                            {s.title}
                          </Text>
                          <Text style={styles.stopMeta} numberOfLines={1}>
                            {formatTimeRange(s.startTime, null) ?? '时间待定'}
                          </Text>
                        </View>
                        <Text style={styles.stopLink}>查看卡片 ›</Text>
                      </Pressable>
                    )}
                  />
                </View>
              </>
            )}
          </View>
        </>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  tabs: { paddingHorizontal: SIDE, paddingVertical: space.sm, gap: space.sm },
  tab: { alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.bgMuted, minWidth: 72 },
  tabSelected: { backgroundColor: colors.primary },
  tabTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  tabDate: { ...typography.caption, color: colors.inkSecondary },
  tabTextSelected: { color: colors.white },
  mapBox: { flex: 1 },
  stripWrap: { position: 'absolute', left: 0, right: 0, bottom: space.lg },
  stop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  stopSelected: { borderColor: colors.primary },
  badge: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  badgeText: { ...typography.body, fontWeight: '700', color: colors.white },
  stopBody: { flex: 1, gap: 2 },
  stopTitle: { ...typography.heading, color: colors.ink },
  stopMeta: { ...typography.caption, color: colors.inkSecondary },
  stopLink: { ...typography.caption, fontWeight: '600', color: colors.primary },
});
