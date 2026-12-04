import { TripNavigation } from '@/features/itinerary/TripNavigation';
// 账本：一个行程的所有消费，按天看。
// 入口：行程页右上角菜单「记账」（带上当前是第几天）、同行成员页「打开账本」。
// 每天：这天记了哪些账、合计多少、几个人确认了；可以去这天的共享账本记账 / 改账（expenses/today?date=），
// 所有人确认后这天的结算会自动生成，可以直接点开看。最下面是全程结算。
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLCard, WLEmptyState, WLLoadingState, WLTag } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { formatCents } from '@/features/expenses/entry/amount';
import {
  buildLedgerDays,
  CATEGORY_EMOJI,
  defaultLedgerDate,
  shortDateLabel,
  tripDates,
  type LedgerDay,
  type LedgerExpense,
} from '@/features/expenses/ledger/ledger';
import { subscribeToTripExpenses, subscribeToTripSettlements } from '@/features/expenses/realtime/subscriptions';
import { getTripMembers, type TripMember } from '@/features/members/api';
import { PageHeader } from '@/features/profile/PageHeader';
import { Text } from '@/core/i18n/native';

type LedgerTrip = { title: string; start_date: string; end_date: string };
type LedgerData = { trip: LedgerTrip; members: TripMember[]; days: LedgerDay[] };

const ALL = 'all';

function localToday(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

async function loadLedger(tripId: string): Promise<LedgerData> {
  const [tripResult, members, expenseResult, confirmResult, settleResult] = await Promise.all([
    supabase.from('trips').select('title,start_date,end_date').eq('id', tripId).single(),
    getTripMembers(tripId),
    supabase.from('expenses')
      .select('id,expense_date,category,title,amount_cents,payer_id,created_at')
      .eq('trip_id', tripId)
      .order('expense_date', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase.from('daily_bill_confirmations').select('bill_date').eq('trip_id', tripId),
    supabase.from('settlements').select('bill_date').eq('trip_id', tripId).eq('scope', 'daily'),
  ]);
  if (tripResult.error) throw tripResult.error;
  if (expenseResult.error) throw expenseResult.error;
  if (confirmResult.error) throw confirmResult.error;
  if (settleResult.error) throw settleResult.error;
  const trip = tripResult.data as LedgerTrip;
  const days = buildLedgerDays(
    tripDates(trip.start_date, trip.end_date),
    (expenseResult.data ?? []) as LedgerExpense[],
    (confirmResult.data ?? []) as { bill_date: string }[],
    ((settleResult.data ?? []) as { bill_date: string | null }[])
      .map((s) => s.bill_date)
      .filter((d): d is string => typeof d === 'string'),
  );
  return { trip, members, days };
}

export default function TripLedgerScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const { tripId, day: dayParam } = useLocalSearchParams<{ tripId: string; day?: string }>();
  const [data, setData] = useState<LedgerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!tripId) return;
    if (!silent) setError(null);
    try {
      const next = await loadLedger(tripId);
      setData(next);
      setSelected((cur) => cur ?? defaultLedgerDate(next.days, dayParam ? Number(dayParam) : null, localToday()));
    } catch (e) {
      if (!silent) setError(e instanceof ApiError ? e.userMessage : '账本加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dayParam, tripId]);

  // 第一次进来正常加载（失败要显示）；之后从记账页 / 结算页回来时静默刷新
  const loadedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    void load(loadedOnce.current);
    loadedOnce.current = true;
  }, [load]));

  // 同行人在别的手机上记账 / 确认，实时刷新
  useEffect(() => {
    if (!tripId) return;
    const offExpenses = subscribeToTripExpenses({ tripId, onChange: () => { void load(true); } });
    const offSettlements = subscribeToTripSettlements({ tripId, onChange: () => { void load(true); } });
    return () => { offExpenses(); offSettlements(); };
  }, [load, tripId]);

  const memberName = useCallback(
    (id: string) => data?.members.find((m) => m.user_id === id)?.profile?.display_name || '同行人',
    [data],
  );
  const tripTotal = useMemo(() => (data?.days ?? []).reduce((s, d) => s + d.totalCents, 0), [data]);
  const tripCount = useMemo(() => (data?.days ?? []).reduce((s, d) => s + d.expenses.length, 0), [data]);
  const current = data?.days.find((d) => d.date === selected) ?? null;

  // 结算页打开全程结算时会自己重新计算（#110），这里直接跳过去
  function openFinalSettlement() {
    router.push(`/trips/${tripId}/settlement?scope=final` as Href);
  }

  function dayChipLabel(d: LedgerDay) {
    return d.dayIndex > 0 ? `Day ${d.dayIndex} · ${shortDateLabel(d.date)}` : shortDateLabel(d.date);
  }

  function renderExpense(e: LedgerExpense) {
    return (
      <View key={e.id} style={styles.expenseRow}>
        <Text style={styles.emoji}>{CATEGORY_EMOJI[e.category] ?? '🧾'}</Text>
        <View style={styles.expenseText}>
          <Text style={styles.expenseTitle} numberOfLines={1}>{e.title}</Text>
          <Text style={styles.caption}>{memberName(e.payer_id)} 付款</Text>
        </View>
        <Text style={styles.expenseAmount}>{formatCents(e.amount_cents)}</Text>
      </View>
    );
  }

  function renderDay(d: LedgerDay) {
    const total = data?.members.length ?? 0;
    return (
      <WLCard key={d.date}>
        <View style={styles.dayHeader}>
          <View style={styles.dayHeaderText}>
            <Text style={styles.dayTitle}>{dayChipLabel(d)}</Text>
            <Text style={styles.caption}>
              {d.expenses.length} 笔 · {d.confirmed} / {total} 人已确认
            </Text>
          </View>
          <Text style={styles.dayTotal}>{formatCents(d.totalCents)}</Text>
        </View>
        {d.expenses.length > 0 ? (
          <View style={styles.expenseList}>{d.expenses.map(renderExpense)}</View>
        ) : (
          <Text style={styles.emptyDay}>这天还没有记账</Text>
        )}
        <View style={styles.dayActions}>
          <WLButton
            label="记这天的账"
            compact
            onPress={() => router.push(`/trips/${tripId}/expenses/today?date=${d.date}` as Href)}
            style={styles.flex}
          />
          {d.settled ? (
            <WLButton
              label="查看这天结算"
              compact
              variant="secondary"
              onPress={() => router.push(`/trips/${tripId}/settlement?scope=daily&date=${d.date}` as Href)}
              style={styles.flex}
            />
          ) : null}
        </View>
        {!d.settled && d.expenses.length > 0 ? (
          <Text style={styles.hint}>所有人确认这天的账单后，会自动算出这天谁该转给谁</Text>
        ) : null}
      </WLCard>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top']}>
      {!embedded && <PageHeader title="账本" />}
      {!embedded && <TripNavigation tripId={tripId} active="ledger" />}
      {loading ? <WLLoadingState fill message="正在打开账本…" /> : null}
      {!loading && error ? (
        <WLEmptyState fill title="账本没加载出来" message={error} actionLabel="重试" onAction={() => void load()} />
      ) : null}
      {!loading && !error && data ? (
        <ScrollView
          contentContainerStyle={styles.container}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
        >
          <View style={styles.summary}>
            <Text style={styles.tripTitle} numberOfLines={1}>{data.trip.title}</Text>
            <Text style={styles.summaryTotal}>{formatCents(tripTotal)}</Text>
            <Text style={styles.caption}>全程共 {tripCount} 笔 · {data.members.length} 人同行</Text>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <WLTag label="全部" selected={selected === ALL} onPress={() => setSelected(ALL)} />
            {data.days.map((d) => (
              <WLTag key={d.date} label={dayChipLabel(d)} selected={selected === d.date} onPress={() => setSelected(d.date)} />
            ))}
          </ScrollView>

          {selected === ALL
            ? data.days.filter((d) => d.dayIndex > 0 || d.expenses.length > 0).map(renderDay)
            : current ? renderDay(current) : null}

          <View style={styles.finalBlock}>
            <WLButton
              label="查看全程结算"
              variant="secondary"
              disabled={tripCount === 0}
              onPress={openFinalSettlement}
            />
            <Text style={styles.hint}>全程结算会把所有天的账合在一起，算出最少的转账次数</Text>
          </View>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: space.lg, paddingTop: space.sm, gap: space.md, paddingBottom: space.xxl },
  summary: { alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
  tripTitle: { ...typography.body, color: colors.inkSecondary },
  summaryTotal: { fontSize: 34, lineHeight: 42, fontWeight: '700', color: colors.ink },
  chips: { gap: space.sm, paddingVertical: space.xs },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  dayHeaderText: { flex: 1, gap: 2 },
  dayTitle: { ...typography.heading, color: colors.ink },
  dayTotal: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.primary },
  expenseList: { marginTop: space.md, gap: space.sm },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  emoji: { fontSize: 20, width: 28, textAlign: 'center' },
  expenseText: { flex: 1 },
  expenseTitle: { ...typography.body, color: colors.ink, fontWeight: '600' },
  expenseAmount: { ...typography.body, color: colors.ink, fontWeight: '700' },
  caption: { ...typography.caption, color: colors.inkSecondary },
  emptyDay: { ...typography.caption, color: colors.inkTertiary, marginTop: space.md },
  dayActions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  flex: { flex: 1 },
  hint: { ...typography.caption, color: colors.inkTertiary, marginTop: space.sm, textAlign: 'center' },
  finalBlock: {
    marginTop: space.sm,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    borderRadius: radius.sm,
  },
});
