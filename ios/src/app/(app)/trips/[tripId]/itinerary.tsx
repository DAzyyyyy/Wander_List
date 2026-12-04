// 行程卡片页 v1（Task 2.15，screens.md 第 6 节）：Day tab + 左右滑动的卡片 + 角标，只做静态展示。
// 一键修改、地图、导出日历、底部工具条留到 Phase 3。
import Ionicons from '@expo/vector-icons/Ionicons';
import { captureRef } from 'react-native-view-shot';
import { TripNavigation, type TripTab } from '@/features/itinerary/TripNavigation';
import PreviewScreen from './preview';
import DayMapScreen from './map';
import RankingsScreen from './rankings';
import CompareScreen from './compare';
import TripLedgerScreen from './expenses/index';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
  type Href } from 'expo-router';
import { useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import {
  ActionSheetIOS,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  LayoutAnimation,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, useToast, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';
import type { ItineraryItem } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import { loadItinerary } from '@/features/itinerary/api';
import { config } from '@/core/config';
import { supabase } from '@/core/supabase/client';
import { dayDateLabel, groupByDay, nextStopHint, withEmptyDays } from '@/features/itinerary/format';
import { ItineraryChat } from '@/features/itinerary/ItineraryChat';
import { CalendarError, deleteTripCalendar, exportTripToCalendar } from '@/features/calendar/exportCalendar';
import { ACTION_LABEL, canEditCard, menuActions, replanErrorOverride } from '@/features/itinerary/editable';
import { HeaderMenu } from '@/features/itinerary/HeaderMenu';
import { TimePickerSheet } from '@/features/itinerary/TimePickerSheet';
import { takeItineraryDirty } from '@/features/itinerary/dirty';
import { FlipCard } from '@/features/itinerary/FlipCard';
import { replanItem } from '@/features/itinerary/replanApi';
import { mergeReplan, type ReplanAction } from '@/features/itinerary/replanState';
import { poiPhotoSource } from '@/features/itinerary/photo';
import { itineraryNavigationUrl } from '@/features/itinerary/navigation';
import { useDayTransition } from '@/features/itinerary/useDayTransition';
import { formatCachedAgo, type LoadResult } from '@/features/itinerary/offlineCache';
import { PageHeader } from '@/features/profile/PageHeader';
import { useAuth } from '@/features/auth/AuthProvider';
import { deleteTrip } from '@/features/members/api';
import { Alert, Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

const SIDE_PADDING = space.lg;
const CARD_GAP = space.md;

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: LoadResult };

export default function ItineraryScreen() {
  const router = useRouter();
  const { tripId, day: dayParam, item: itemParam } = useLocalSearchParams<{ tripId: string; day?: string; item?: string }>();
  const { width: windowWidth } = useWindowDimensions();
  const [activeTab, setActiveTab] = useState<TripTab>('itinerary');
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [dayIndex, setDayIndex] = useState<number | null>(dayParam ? Number(dayParam) : null); // null = 用第一天；地图页点「查看卡片」会带 day / item
  const [cardIndex, setCardIndex] = useState(0);
  const listRef = useRef<FlatList<ItineraryItem>>(null);
  const exportRef = useRef<ViewInstance>(null);
  const transition = useDayTransition();
  const [token, setToken] = useState<string | undefined>();
  const [pendingId, setPendingId] = useState<string | null>(null); // 正在一键修改的 item；同一时间只允许一个，避免同日时间互相踩
  const slots = useRef<Record<string, string>>({}); // 换掉的新 item 沿用旧 item 的 key，列表里才是「原地翻转」而不是销毁重建
  const toast = useToast();
  const { session } = useAuth();
  const { t, language } = useI18n();
  const [timeTarget, setTimeTarget] = useState<ItineraryItem | null>(null); // 正在调整时间的 item
  const [chatOpen, setChatOpen] = useState(false); // 下半屏的 AI 对话框；默认收起，卡片占满；展开后卡片区只有半屏，卡片切成 compact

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

  // AI 对话改了行程：静默重读，不闪 loading
  const reloadQuietly = useCallback(async () => {
    try {
      const data = await loadItinerary(tripId);
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setState({ status: 'ready', data });
    } catch (e) {
      console.warn('refresh itinerary failed', e);
    }
  }, [tripId]);

  // 封面图走带登录态的后端接口，Image 的 header 要手动带 token
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setToken(data.session?.access_token));
  }, []);

  const days = useMemo(
    () =>
      state.status === 'ready'
        ? withEmptyDays(groupByDay(state.data.items), state.data.trip.start_date, state.data.trip.end_date)
        : [],
    [state],
  );
  const day = days.find((d) => d.dayIndex === dayIndex) ?? days[0];

  const cardWidth = windowWidth - SIDE_PADDING * 2;
  const snap = cardWidth + CARD_GAP;

  function selectDay(index: number) {
    const current = day?.dayIndex ?? index;
    if (index === current) return;
    transition.run(current, index, () => {
      setDayIndex(index);
      setCardIndex(0);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    });
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const next = Math.round(e.nativeEvent.contentOffset.x / snap);
    if (next !== cardIndex) setCardIndex(next);
  }

  // 别的页面改过行程（榜单页加入景点）：回到前台时静默重读，不闪 loading
  useFocusEffect(
    useCallback(() => {
      if (!takeItineraryDirty(tripId)) return;
      loadItinerary(tripId)
        .then((data) => setState({ status: 'ready', data }))
        .catch((e) => console.warn('refresh itinerary failed', e));
    }, [tripId]),
  );

  // 从地图页 / 榜单页带着 day、item 进来：切到那一天，滚到对应那张（每次参数变了做一次）
  const jumped = useRef(false);
  useEffect(() => {
    jumped.current = false;
    if (dayParam) setDayIndex(Number(dayParam));
  }, [dayParam, itemParam]);
  useEffect(() => {
    if (jumped.current || !itemParam || !day) return;
    const index = day.items.findIndex((it) => it.id === itemParam);
    if (index < 0) return;
    jumped.current = true;
    setCardIndex(index);
    setTimeout(() => listRef.current?.scrollToOffset({ offset: index * snap, animated: false }), 0);
  }, [day, itemParam, snap]);

  // 删掉最后一张后，分页指示别指向不存在的卡片
  useEffect(() => {
    if (day && cardIndex >= day.items.length) setCardIndex(Math.max(0, day.items.length - 1));
  }, [day, cardIndex]);

  function openExportMenu() {
    if (state.status !== 'ready') return;
    const zh = language === 'zh';
    const exportImage = async () => {
      if (!exportRef.current) return;
      try {
        const url = await captureRef(exportRef, { format: 'png', quality: 1, result: 'tmpfile' });
        await Share.share({ title: state.data.trip.title, url });
      } catch { Alert.alert(zh ? '导出失败' : 'Export failed', zh ? '无法生成行程图片，请稍后重试。' : 'Could not create the image. Please try again.'); }
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ title: zh ? '导出行程' : 'Export itinerary', options: [zh ? '导出图片' : 'Share as image', zh ? '导出到日历' : 'Export to calendar', zh ? '管理已导出日历' : 'Manage exported calendar', zh ? '取消' : 'Cancel'], cancelButtonIndex: 3 }, (index) => {
        if (index === 0) void exportImage();
        if (index === 1) void runCalendarExport();
        if (index === 2) void runCalendarDelete();
      });
    } else {
      Alert.alert(zh ? '导出行程' : 'Export itinerary', undefined, [
        { text: zh ? '导出图片' : 'Share as image', onPress: () => void exportImage() },
        { text: zh ? '导出到日历' : 'Export to calendar', onPress: () => void runCalendarExport() },
        { text: zh ? '删除已导出日历' : 'Remove exported calendar', onPress: () => void runCalendarDelete(), style: 'destructive' },
        { text: zh ? '取消' : 'Cancel', style: 'cancel' },
      ]);
    }
  }

  function showCalendarError(e: unknown) {
    if (e instanceof CalendarError) {
      if (e.code === 'UNAVAILABLE') return toast.show('导出日历需要 development build，Expo Go 里不支持');
      if (e.code === 'NO_EVENTS') return toast.show('这个行程里还没有可以导出的安排');
      if (e.code === 'NO_SOURCE') return toast.show('找不到可用的日历账户');
      if (e.code === 'PERMISSION_DENIED') {
        Alert.alert('没有日历权限', '需要在系统设置里允许 Wander List 访问日历，才能导出行程。', [
          { text: '取消', style: 'cancel' },
          ...(e.canAskAgain ? [] : [{ text: '去设置', onPress: () => void Linking.openSettings() }]),
        ]);
        return;
      }
    }
    console.warn('calendar failed', e);
    toast.show('操作失败，请重试');
  }

  async function runCalendarExport() {
    if (state.status !== 'ready') return;
    const { trip, items } = state.data;
    toast.show('正在导出…');
    try {
      const r = await exportTripToCalendar(tripId, trip, items);
      toast.show(r.failed > 0 ? `已导出 ${r.created} 个，${r.failed} 个失败` : `已导出 ${r.created} 个安排到「${r.calendarTitle}」`);
    } catch (e) {
      showCalendarError(e);
    }
  }

  async function runCalendarDelete() {
    try {
      toast.show((await deleteTripCalendar(tripId)) ? '已删除导出的日历' : '还没有导出过日历');
    } catch (e) {
      showCalendarError(e);
    }
  }

  function openMenu(item: ItineraryItem) {
    const actions = menuActions(item.kind);
    const choose = (action: 'replace' | 'shift_time' | 'remove') => {
      if (action === 'shift_time') setTimeTarget(item);
      else void runReplan(item, action);
    };
    if (Platform.OS === 'ios') {
      const options = [...actions.map((a) => t(ACTION_LABEL[a](item.kind))), t('取消')];
      ActionSheetIOS.showActionSheetWithOptions(
        { title: item.title, options, destructiveButtonIndex: actions.indexOf('remove'), cancelButtonIndex: options.length - 1 },
        (i) => {
          if (i < actions.length) choose(actions[i]);
        },
      );
    } else {
      Alert.alert(item.title, undefined, [
        ...actions.map((a) => ({ text: ACTION_LABEL[a](item.kind), style: a === 'remove' ? ('destructive' as const) : ('default' as const), onPress: () => choose(a) })),
        { text: '取消', style: 'cancel' as const },
      ]);
    }
  }

  // 乐观更新：先把卡片置灰转圈，成功后只合并 affected_item_ids 对应的卡片；失败什么都没改过，清掉转圈 + toast 就是回滚
  async function runReplan(item: ItineraryItem, action: ReplanAction, startTime?: string) {
    if (state.status !== 'ready' || !state.data.itinerary || pendingId) return;
    setPendingId(item.id);
    try {
      const result = await replanItem(
        { itineraryId: state.data.itinerary.id, itemId: item.id, action, startTime },
        state.data.items,
      );
      if (action === 'remove') LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      if (result.newItemId && result.newItemId !== item.id) slots.current[result.newItemId] = slots.current[item.id] ?? item.id;
      setState((prev) =>
        prev.status === 'ready'
          ? {
              ...prev,
              data: {
                ...prev.data,
                items: mergeReplan({
                  items: prev.data.items,
                  targetId: item.id,
                  action,
                  newItemId: result.newItemId,
                  affectedIds: result.affectedIds,
                  fetched: result.fetched,
                }),
              },
            }
          : prev,
      );
    } catch (e) {
      console.warn('replan failed', e);
      // 通用文案里有几句对特定操作不合适（调整时间撞 DAY_FULL、用餐换不到店），见 editable.ts
      const message =
        e instanceof ApiError ? (replanErrorOverride(action, item.kind, e.code) ?? e.userMessage) : '修改失败，请重试';
      toast.show(message);
    } finally {
      setPendingId(null);
    }
  }

  // 删除整个行程：只有创建者能删（后端也会校验）。先弹确认，确认后删掉并回首页。
  // 菜单的 onPress 已经等菜单浮层关完才执行，这里可以直接弹 Alert。
  function confirmDeleteTrip() {
    const name = state.status === 'ready' ? state.data.trip.title : '这个行程';
    Alert.alert(
      '删除整个行程？',
      `「${name}」的行程安排、同行成员和记账数据都会被永久删除，无法恢复。`,
      [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => void runDeleteTrip() },
      ],
    );
  }

  async function runDeleteTrip() {
    try {
      await deleteTrip(tripId);
      router.dismissTo('/');
    } catch (e) {
      console.warn('delete trip failed', e);
      toast.show(e instanceof ApiError ? e.userMessage : '删除失败，请重试');
    }
  }

  const title = state.status === 'ready' ? state.data.trip.title : '行程';
  const isOwner = state.status === 'ready' && state.data.trip.owner_id === session?.user.id;

  function openNavigation(item: ItineraryItem) {
    const platform = Platform.OS === 'android' ? 'android' : Platform.OS === 'web' ? 'web' : 'ios';
    void Linking.openURL(itineraryNavigationUrl(item, platform)).catch(() => {
      toast.show('地图暂时打不开，请稍后重试');
    });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader
        title={title}
        right={
          <View style={styles.headerRight}>
            <FeedbackPressable accessibilityRole="button" accessibilityLabel={language === 'zh' ? '导出行程' : 'Export itinerary'} onPress={openExportMenu} contentStyle={styles.headerShare}><Ionicons name="share-outline" size={25} color={colors.ink} /></FeedbackPressable>
            {isOwner ? (
              <HeaderMenu
                items={[
                  { icon: 'share-social-outline', label: language === 'zh' ? '发布到社区' : 'Publish to Community', onPress: () => router.push(`/trips/${tripId}/publish` as Href) },
                  { icon: 'trash-outline', label: '删除行程', onPress: confirmDeleteTrip, destructive: true },
                ]}
              />
            ) : null}
          </View>
        }
      />

      <TripNavigation tripId={tripId} active={activeTab} onSelect={(tab) => { setActiveTab(tab); if (tab === 'itinerary' && takeItineraryDirty(tripId)) void reloadQuietly(); }} />
      {state.status === 'ready' && <View ref={exportRef} collapsable={false} style={styles.exportCard}><Text style={styles.exportTitle}>{state.data.trip.title}</Text>{days.map((d) => <View key={d.dayIndex}><Text style={styles.exportDay}>Day {d.dayIndex} · {dayDateLabel(state.data.trip.start_date, d.dayIndex)}</Text>{d.items.map((item) => <Text key={item.id} style={styles.exportItem}>{item.start_time?.slice(0, 5)}  {item.title}</Text>)}</View>)}</View>}

      {activeTab === 'budget' && <PreviewScreen embedded />}
      {activeTab === 'map' && <DayMapScreen embedded onOpenCard={(targetDay, targetItem) => {
        const target = days.find((item) => item.dayIndex === targetDay);
        const index = Math.max(0, target?.items.findIndex((item) => item.id === targetItem) ?? 0);
        setDayIndex(targetDay); setCardIndex(index); setActiveTab('itinerary');
        if (takeItineraryDirty(tripId)) void reloadQuietly();
        setTimeout(() => listRef.current?.scrollToOffset({ offset: index * snap, animated: false }), 100);
      }} />}
      {activeTab === 'rankings' && <RankingsScreen embedded />}
      {activeTab === 'compare' && <CompareScreen embedded />}
      {activeTab === 'ledger' && <TripLedgerScreen embedded />}
      {activeTab === 'itinerary' && <>
      {state.status === 'ready' && state.data.fromCache && state.data.cachedAt ? (
        <View style={styles.offline} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={16} color={colors.ink} />
          <Text style={styles.offlineText}>离线模式 · 显示 {formatCachedAgo(state.data.cachedAt)} 的行程</Text>
          <Pressable accessibilityRole="button" onPress={load} hitSlop={8}>
            <Text style={styles.offlineRetry}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {state.status === 'loading' ? <WLLoadingState fill message="正在加载行程…" /> : null}

      {state.status === 'error' ? (
        <WLEmptyState fill emoji="📡" title="行程没加载出来" message="检查一下网络再试" actionLabel="重试" onAction={load} />
      ) : null}

      {state.status === 'ready' && !day ? (
        <WLEmptyState
          fill
          emoji="🧳"
          title="这个行程还没有安排"
          message={state.data.itinerary ? '生成的行程里没有内容，回首页重新建一个试试' : '还没生成过行程'}
          actionLabel="回首页"
          onAction={() => router.dismissTo('/')}
        />
      ) : null}

      {state.status === 'ready' && day ? (
        <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {days.map((d) => {
                const selected = d.dayIndex === day.dayIndex;
                return (
                  <FeedbackPressable
                    key={d.dayIndex}
                    accessibilityRole="tab"
                    selected={selected}
                    accessibilityLabel={`第 ${d.dayIndex} 天，${dayDateLabel(state.data.trip.start_date, d.dayIndex)}`}
                    onPress={() => selectDay(d.dayIndex)}
                    contentStyle={[styles.tab, selected && styles.tabSelected]}
                  >
                    <Text style={[styles.tabTitle, selected && styles.tabTitleSelected]}>Day {d.dayIndex}</Text>
                    <Text style={[styles.tabDate, selected && styles.tabDateSelected]}>
                      {dayDateLabel(state.data.trip.start_date, d.dayIndex)}
                    </Text>
                  </FeedbackPressable>
                );
              })}
            </ScrollView>
          </View>

          <Animated.View style={[styles.swap, transition.style]}>
          {day.items.length === 0 ? (
            <WLEmptyState fill emoji="🛋️" title="这一天自由活动" message="想加点安排，可以去「景点餐厅榜单」加入行程" />
          ) : (
          <FlatList
            ref={listRef}
            data={day.items}
            keyExtractor={(item) => slots.current[item.id] ?? item.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={snap}
            decelerationRate="fast"
            onScroll={onScroll}
            scrollEventThrottle={16}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={CardGap}
            renderItem={({ item, index }) => (
              <FlipCard
                item={item}
                pending={pendingId === item.id}
                onMenu={!canEditCard(item) || item.locked || state.data.fromCache || state.data.itinerary === null || (pendingId !== null && pendingId !== item.id) ? undefined : () => openMenu(item)}
                position={index + 1}
                total={day.items.length}
                nextStop={nextStopHint(day.items, index)}
                width={cardWidth}
                compact={chatOpen}
                photo={poiPhotoSource(item, state.data.trip.market, token, config.apiBaseUrl)}
                onNavigate={() => openNavigation(item)}
              />
            )}
          />
          )}

          <View style={styles.dots} accessibilityLabel={`第 ${cardIndex + 1} 张，共 ${day.items.length} 张`}>
            {day.items.map((item, i) => (
              <View key={item.id} style={[styles.dot, i === cardIndex && styles.dotActive]} />
            ))}
          </View>
          </Animated.View>

          <ItineraryChat
            itineraryId={state.data.itinerary?.id ?? null}
            dayIndex={day.dayIndex}
            disabled={state.data.fromCache || pendingId !== null}
            onChanged={reloadQuietly}
            expanded={chatOpen}
            onToggle={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setChatOpen((v) => !v);
            }}
          />
        </KeyboardAvoidingView>
      ) : null}
      <TimePickerSheet
        visible={timeTarget !== null}
        title={timeTarget ? `${timeTarget.title} 几点开始` : ''}
        initial={timeTarget?.start_time ?? null}
        onCancel={() => setTimeTarget(null)}
        onConfirm={(hhmm) => {
          const target = timeTarget;
          setTimeTarget(null);
          if (target) void runReplan(target, 'shift_time', hhmm);
        }}
      />
      </>}
      {toast.node}
    </SafeAreaView>
  );
}

function CardGap() {
  return <View style={styles.gap} />;
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  headerShare: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  exportCard: { position: 'absolute', left: -10000, top: 0, width: 390, padding: 24, gap: 12, backgroundColor: colors.bg },
  exportTitle: { ...typography.title, color: colors.ink },
  exportDay: { ...typography.heading, color: colors.primary, marginTop: 10 },
  exportItem: { ...typography.body, color: colors.ink, marginTop: 5 },
  safe: { flex: 1, backgroundColor: colors.bg },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: SIDE_PADDING,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  offlineText: { ...typography.caption, color: colors.ink, flex: 1 },
  offlineRetry: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  tabs: { paddingHorizontal: SIDE_PADDING, paddingVertical: space.sm, gap: space.sm },
  tab: {
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    // Day 行用浅色描边样式，和上面实心的功能标签区分开
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 72,
  },
  tabSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  tabTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  tabTitleSelected: { color: colors.primary },
  tabDate: { ...typography.caption, color: colors.inkSecondary },
  tabDateSelected: { color: colors.primary },
  body: { flex: 1 },
  swap: { flex: 1 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: SIDE_PADDING, paddingVertical: space.md },
  gap: { width: CARD_GAP },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: space.xs, paddingBottom: space.md },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  dotActive: { width: 18, backgroundColor: colors.primary },
});
