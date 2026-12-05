import { TripNavigation } from '@/features/itinerary/TripNavigation';
import { TripMemberAvatars } from '@/features/itinerary/TripMemberAvatars';
// 预算预览卡（Task 2.14，screens.md 第 5 节）：生成完成后先看交通 / 住宿 / 门票 / 餐饮四段 + 人均，再进卡片页。
// 数据直接读 itineraries.est_total_cents / est_breakdown（读操作走 Supabase SDK）。
// Agent 的预算估算（Task 2.10）上线前这两列是空的，这时只显示能确定的门票，其余标「待估算」。
import {
  useLocalSearchParams,
  useRouter } from 'expo-router';
import { useCallback,
  useEffect,
  useState } from 'react';
import { ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  cardShadow,
  colors,
  radius,
  space,
  typography,
  WLButton,
  WLEmptyState,
  WLLoadingState,
} from '@/core/design-system';
import { tripSubtitle } from '@/features/home/formatTrip';
import { loadItinerary, type LoadedItinerary } from '@/features/itinerary/api';
import { Text } from '@/core/i18n/native';
import {
  buildEstimate,
  formatCentsAsYuan,
  itinerarySummary,
  type BudgetEstimate,
  type BudgetRow,
} from '@/features/itinerary/estimate';

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: LoadedItinerary };

export default function PreviewScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  // from=itinerary：从行程页右上角进来的，返回即可；否则是刚生成完，往前进到行程页
  const { tripId, from } = useLocalSearchParams<{ tripId: string; itineraryId?: string; from?: string }>();
  const fromItinerary = embedded || from === 'itinerary';
  const [state, setState] = useState<LoadState>({ status: 'loading' });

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

  const openItinerary = () =>
    fromItinerary ? router.back() : router.replace({ pathname: '/trips/[tripId]/itinerary', params: { tripId } });

  if (state.status === 'loading') {
    return (
      <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
        <WLLoadingState fill message="正在算预算…" />
      </SafeAreaView>
    );
  }

  // 预算读不出来不该挡住看行程：给重试，也给直接看行程的出口
  if (state.status === 'error' || !state.data.itinerary) {
    return (
      <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
        <WLEmptyState
          fill
          emoji="🧮"
          title={state.status === 'error' ? '预算没加载出来' : '还没有生成行程'}
          message={state.status === 'error' ? '检查一下网络再试' : undefined}
          actionLabel={state.status === 'error' ? '重试' : undefined}
          onAction={state.status === 'error' ? load : undefined}
        />
        <View style={styles.footer}>
          {state.status === 'error' ? <WLButton label="先看行程" variant="secondary" onPress={openItinerary} /> : null}
          <WLButton label="回首页" variant="ghost" onPress={() => router.dismissTo('/')} />
        </View>
      </SafeAreaView>
    );
  }

  const { trip, itinerary, items } = state.data;
  const estimate = buildEstimate(itinerary, items, trip);
  const summary = itinerarySummary(items);

  return (
    <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
      {fromItinerary && !embedded && <TripNavigation tripId={tripId} active="ledger" />}
      <ScrollView contentContainerStyle={styles.content}>
        {fromItinerary && <TripMemberAvatars tripId={tripId} />}
        <View style={styles.header}>
          <Text style={styles.title}>{fromItinerary ? '预算预览' : '行程排好了 🎉'}</Text>
          <Text style={styles.subtitle}>{tripSubtitle(trip)}</Text>
        </View>

        <View style={styles.card}>
          <TotalBlock estimate={estimate} partySize={trip.party_size} />
          <View style={styles.divider} />
          {estimate.rows.map((row) => (
            <SegmentRow key={row.key} row={row} />
          ))}
          <Text style={styles.footnote}>
            {estimate.complete
              ? '机票 / 火车与住宿均已确认；餐饮、门票和市内交通仍为系统估算。'
              : '当前只统计已有来源的金额。城际交通或住宿未确认时不会用固定假价补齐。'}
          </Text>
        </View>

        <View style={styles.summary}>
          <SummaryItem value={`${summary.days}`} label="天" />
          <SummaryItem value={`${summary.pois}`} label="个景点" />
          <SummaryItem value={`${summary.needTicket}`} label="处需提前购票" highlight={summary.needTicket > 0} />
          <SummaryItem value={`${summary.needReservation}`} label="处需提前预定" highlight={summary.needReservation > 0} />
        </View>
      </ScrollView>

      {!embedded && <View style={styles.footer}>
        <WLButton label={fromItinerary ? '返回行程' : '查看详细行程'} onPress={openItinerary} />
        {fromItinerary ? null : <WLButton label="回首页" variant="ghost" onPress={() => router.dismissTo('/')} />}
      </View>}
    </SafeAreaView>
  );
}

function TotalBlock({ estimate, partySize }: { estimate: BudgetEstimate; partySize: number }) {
  if (estimate.totalCents === null) {
    return (
      <View style={styles.total}>
        <Text style={styles.totalLabel}>{estimate.complete ? '预计总花费' : '当前已知预算'}</Text>
        <Text style={styles.totalPending}>估算中</Text>
        {estimate.budgetCents !== null ? (
          <Text style={styles.caption}>你设的预算：{formatCentsAsYuan(estimate.budgetCents)}</Text>
        ) : null}
      </View>
    );
  }

  const over = estimate.overBudgetCents;
  return (
    <View style={styles.total}>
      <Text style={styles.totalLabel}>{estimate.complete ? '预计总花费' : '当前已知预算'}</Text>
      <Text style={styles.totalValue}>{formatCentsAsYuan(estimate.totalCents)}</Text>
      {estimate.perPersonCents !== null ? (
        <Text style={styles.caption}>
          {partySize} 人 · 人均约 {formatCentsAsYuan(estimate.perPersonCents)}
        </Text>
      ) : null}
      {over !== null && estimate.budgetCents !== null ? (
        <View style={[styles.verdict, over > 0 ? styles.verdictOver : styles.verdictOk]}>
          <Text style={[styles.verdictText, { color: over > 0 ? colors.danger : colors.success }]}>
            {over > 0
              ? `比预算 ${formatCentsAsYuan(estimate.budgetCents)} 多 ${formatCentsAsYuan(over)}`
              : `在预算 ${formatCentsAsYuan(estimate.budgetCents)} 以内，还剩 ${formatCentsAsYuan(-over)}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function SegmentRow({ row }: { row: BudgetRow }) {
  const pending = row.cents === null;
  return (
    <View style={styles.segment} accessibilityLabel={`${row.label}，${pending ? '待估算' : formatCentsAsYuan(row.cents!)}`}>
      <Text style={styles.segmentEmoji}>{row.emoji}</Text>
      <View style={styles.segmentMain}>
        <View style={styles.segmentHead}>
          <Text style={styles.segmentLabel}>{row.label}</Text>
          <Text style={[styles.segmentValue, pending && styles.segmentPending]}>
            {pending ? '待估算' : formatCentsAsYuan(row.cents!)}
          </Text>
        </View>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${row.share * 100}%` }]} />
        </View>
        {row.sourceLabel ? <Text style={styles.sourceLabel}>{row.sourceLabel}</Text> : null}
      </View>
    </View>
  );
}

function SummaryItem({ value, label, highlight = false }: { value: string; label: string; highlight?: boolean }) {
  return (
    <View style={styles.summaryItem}>
      <Text style={[styles.summaryValue, highlight && styles.summaryHighlight]}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg },
  header: { alignItems: 'center', gap: space.xs, paddingTop: space.lg },
  title: { ...typography.title, color: colors.ink },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.md,
    ...cardShadow,
  },
  total: { alignItems: 'center', gap: space.xs },
  totalLabel: { ...typography.caption, color: colors.inkSecondary },
  totalValue: { fontSize: 40, lineHeight: 48, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  totalPending: { ...typography.title, color: colors.inkTertiary },
  caption: { ...typography.caption, color: colors.inkSecondary },
  verdict: { marginTop: space.xs, paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill },
  verdictOk: { backgroundColor: colors.successSoft },
  verdictOver: { backgroundColor: colors.dangerSoft },
  verdictText: { ...typography.caption, fontWeight: '600' },
  divider: { height: 1, backgroundColor: colors.border },
  segment: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  segmentEmoji: { fontSize: 24, width: 32, textAlign: 'center' },
  segmentMain: { flex: 1, gap: space.xs },
  segmentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  segmentLabel: { ...typography.body, color: colors.ink },
  segmentValue: { ...typography.body, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  segmentPending: { fontWeight: '400', color: colors.inkTertiary },
  bar: { height: 6, borderRadius: radius.pill, backgroundColor: colors.bgMuted, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  sourceLabel: { ...typography.caption, color: colors.inkTertiary },
  footnote: { ...typography.caption, color: colors.inkTertiary },
  summary: {
    flexDirection: 'row',
    backgroundColor: colors.bgMuted,
    borderRadius: radius.lg,
    paddingVertical: space.md,
  },
  summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
  summaryValue: { ...typography.heading, color: colors.ink },
  summaryHighlight: { color: colors.danger },
  summaryLabel: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center' },
  footer: { padding: space.md, gap: space.sm },
});
