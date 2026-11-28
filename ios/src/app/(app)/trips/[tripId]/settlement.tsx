import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import { RefreshControl, ScrollView, Share, StyleSheet, View, type ViewInstance } from 'react-native';
import { router, type Href, useLocalSearchParams } from 'expo-router';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  colors, radius, space, typography, WLButton, WLCard,
  WLEmptyState, WLLoadingState, WLTag,
} from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatCents } from '@/features/expenses/entry/amount';
import { shortDateLabel } from '@/features/expenses/ledger/ledger';
import { PageHeader } from '@/features/profile/PageHeader';
import { loadCompletedTransfers, saveCompletedTransfers } from '@/features/expenses/settlement/completionStorage';
import { ExpenseDonutChart } from '@/features/expenses/settlement/ExpenseDonutChart';
import {
  generateFinalSettlement, getSettlement, transferId, type SettlementExpense, type SettlementProfile,
  type SettlementResult, type SettlementTrip,
} from '@/features/expenses/settlement/settlementApi';
import {
  buildCategoryBreakdown, buildMemberLedger, categoryMeta,
} from '@/features/expenses/settlement/settlementBreakdown';
import { TransferCopyButton } from '@/features/expenses/settlement/TransferCopyButton';
import { matchesExpenseDate, matchesSettlement } from '@/features/expenses/realtime/realtimeMatch';
import { subscribeToTripExpenses, subscribeToTripSettlements } from '@/features/expenses/realtime/subscriptions';
import { Alert, Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

export default function SettlementScreen() {
  const { tripId, scope: rawScope, date } = useLocalSearchParams<{
    tripId: string; scope?: string; date?: string;
  }>();
  const scope = rawScope === 'final' ? 'final' : 'daily';
  const { session } = useAuth();
  const { language } = useI18n();
  const [settlement, setSettlement] = useState<SettlementResult | null>(null);
  const [profiles, setProfiles] = useState<SettlementProfile[]>([]);
  const [trip, setTrip] = useState<SettlementTrip | null>(null);
  const [expenseCount, setExpenseCount] = useState(0);
  const [expenses, setExpenses] = useState<SettlementExpense[]>([]);
  const [completed, setCompleted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shareCardRef = useRef<ViewInstance>(null);

  const load = useCallback(async (options?: { refresh?: boolean; regenerate?: boolean }) => {
    if (!tripId || (scope === 'daily' && typeof date !== 'string')) {
      setError('缺少结算日期，请返回今日账单重试');
      setLoading(false);
      return;
    }
    options?.refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      if (scope === 'final' && options?.regenerate) await generateFinalSettlement(tripId);
      const result = await getSettlement(tripId, scope, typeof date === 'string' ? date : undefined);
      setSettlement(result.settlement);
      setProfiles(result.profiles);
      setTrip(result.trip);
      setExpenseCount(result.expenseCount);
      setExpenses(result.expenses);
      setCompleted(await loadCompletedTransfers(result.settlement.id));
    } catch {
      setError('结算结果还没生成，请稍后刷新');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [date, scope, tripId]);

  useEffect(() => { void load({ regenerate: scope === 'final' }); }, [load, scope]);

  useEffect(() => {
    if (!tripId) return;
    return subscribeToTripSettlements({
      tripId,
      onChange: (row) => {
        if (matchesSettlement(row, scope, typeof date === 'string' ? date : undefined)) {
          void load({ refresh: true });
        }
      },
    });
  }, [date, load, scope, tripId]);

  useEffect(() => {
    if (!tripId) return;
    return subscribeToTripExpenses({
      tripId,
      onChange: (row) => {
        if (scope === 'daily' && !matchesExpenseDate(row, typeof date === 'string' ? date : '')) return;
        void load({ refresh: true, regenerate: scope === 'final' });
      },
    });
  }, [date, load, scope, tripId]);

  const names = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.display_name || '同行人'])),
    [profiles],
  );
  const categorySlices = useMemo(() => buildCategoryBreakdown(expenses), [expenses]);
  const ledgerByUser = useMemo(() => new Map(
    buildMemberLedger(expenses, settlement ? Object.keys(settlement.net_balances) : [])
      .map((ledger) => [ledger.userId, ledger]),
  ), [expenses, settlement]);

  async function toggleCompleted(id: string) {
    if (!settlement) return;
    const next = completed.includes(id) ? completed.filter((item) => item !== id) : [...completed, id];
    setCompleted(next);
    await saveCompletedTransfers(settlement.id, next);
  }

  async function shareSummary() {
    if (!shareCardRef.current) return;
    setSharing(true);
    try {
      const imageUrl = await captureRef(shareCardRef, {
        format: 'png', quality: 1, result: 'tmpfile',
      });
      await Share.share({
        title: language === 'en'
          ? `${trip?.title ?? 'Wander List'} Trip Settlement`
          : `${trip?.title ?? 'Wander List'} 全程结算`,
        message: language === 'en'
          ? `The expenses for ${trip?.title ?? 'this trip'} are settled in Wander List.`
          : `${trip?.title ?? '这趟旅行'}的账单已经在 Wander List 算清楚了`,
        url: imageUrl,
      });
    } catch {
      Alert.alert('分享失败', '图片暂时无法生成，请稍后重试');
    } finally {
      setSharing(false);
    }
  }

  if (loading) return <WLLoadingState message="正在计算谁该转给谁…" fill />;
  if (error || !settlement) {
    return <WLEmptyState emoji="🧮" title="结算结果尚未就绪" message={error ?? undefined} actionLabel="刷新" onAction={() => load({ regenerate: scope === 'final' })} fill />;
  }

  const memberCount = Object.keys(settlement.net_balances).length;
  const transferCount = settlement.transfers.length;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
    <PageHeader title={scope === 'final' ? '全程结算' : `${typeof date === 'string' ? shortDateLabel(date) : ''} 结算`} />
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ refresh: true, regenerate: scope === 'final' })} />}
    >
      <View ref={shareCardRef} collapsable={false} style={styles.shareCard}>
        {scope === 'final' ? <Text style={styles.tripTitle}>{trip?.title ?? '旅行账单'}</Text> : null}
        <View style={styles.hero}>
          <Text style={styles.emoji}>✨</Text>
          <Text style={styles.title}>账单算清楚了</Text>
          <Text style={styles.summary}>
            {memberCount} 个人、{expenseCount} 笔账，只需要 {transferCount} 次转账
          </Text>
          <WLTag label={scope === 'daily' ? `${date} · 每日结算` : '全程结算'} tone="primary" />
        </View>
        {scope === 'final' ? (
          <View style={styles.shareBalances}>
            {Object.entries(settlement.net_balances).map(([userId, net]) => (
              <View key={userId} style={styles.shareBalanceRow}>
                <Text numberOfLines={2} style={styles.shareName}>{names.get(userId) ?? '同行人'}</Text>
                <Text
                  adjustsFontSizeToFit
                  minimumFontScale={0.55}
                  numberOfLines={1}
                  style={[styles.shareAmount, net >= 0 ? styles.inAmount : styles.outAmount]}
                >
                  {net >= 0 ? '应收' : '应付'} {formatCents(Math.abs(net))}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        {scope === 'final' ? <Text style={styles.brand}>Wander List · 旅行结束，账目也轻松结束</Text> : null}
      </View>

      {scope === 'final' ? (
        <WLButton
          label={sharing ? '正在生成图片…' : '分享结算图片'}
          onPress={shareSummary}
          disabled={sharing}
        />
      ) : null}

      <Text style={styles.sectionTitle}>每人净收支</Text>
      <WLCard>
        <View style={styles.balanceList}>
          {Object.entries(settlement.net_balances)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([userId, net]) => {
              const ledger = ledgerByUser.get(userId);
              return (
                <View key={userId} style={styles.memberRow}>
                  <View style={styles.memberMainRow}>
                    <Text numberOfLines={2} style={styles.memberName}>{names.get(userId) ?? '同行人'}</Text>
                    <Text
                      adjustsFontSizeToFit
                      minimumFontScale={0.55}
                      numberOfLines={1}
                      style={[styles.memberNet, net >= 0 ? styles.inAmount : styles.outAmount]}
                    >
                      {net === 0 ? '已平账' : `${net > 0 ? '应收' : '应付'} ${formatCents(Math.abs(net))}`}
                    </Text>
                  </View>
                  <View style={styles.memberAuditRow}>
                    <Text style={styles.auditText}>已垫付 {formatCents(ledger?.paidCents ?? 0)}</Text>
                    <Text style={styles.auditDivider}>·</Text>
                    <Text style={styles.auditText}>个人承担 {formatCents(ledger?.shareCents ?? 0)}</Text>
                  </View>
                </View>
              );
            })}
        </View>
      </WLCard>

      <Text style={styles.sectionTitle}>转账清单</Text>
      {settlement.transfers.length === 0 ? (
        <WLEmptyState emoji="🎉" title="已经平账" message="不需要任何转账" />
      ) : settlement.transfers.map((transfer) => {
        const id = transferId(transfer);
        const isCompleted = completed.includes(id);
        const fromName = names.get(transfer.from) ?? '同行人';
        const toName = names.get(transfer.to) ?? '同行人';
        const isMine = transfer.from === session?.user.id;
        const fromLedger = ledgerByUser.get(transfer.from);
        const toLedger = ledgerByUser.get(transfer.to);
        return (
          <WLCard key={id} selected={isCompleted}>
            <View style={styles.transferHeader}>
              <View style={styles.transferPeople}>
                <Text style={styles.transferText}>{fromName} → {toName}</Text>
                <Text style={styles.transferNote}>
                  {transfer.to_payment_note || '收款人未填写收款备注'}
                </Text>
              </View>
              <View style={styles.transferAmountBlock}>
                <Text adjustsFontSizeToFit minimumFontScale={0.55} numberOfLines={1} style={styles.transferAmount}>
                  {formatCents(transfer.amount_cents)}
                </Text>
                <WLTag label={isCompleted ? '已完成' : '待转账'} tone={isCompleted ? 'neutral' : 'primary'} />
              </View>
            </View>
            <View style={styles.transferAudit}>
              <Text style={styles.transferAuditText}>
                {fromName}：垫付 {formatCents(fromLedger?.paidCents ?? 0)}，承担 {formatCents(fromLedger?.shareCents ?? 0)}
              </Text>
              <Text style={styles.transferAuditText}>
                {toName}：垫付 {formatCents(toLedger?.paidCents ?? 0)}，承担 {formatCents(toLedger?.shareCents ?? 0)}
              </Text>
            </View>
            {isMine ? (
              <TransferCopyButton
                recipientName={toName}
                paymentNote={transfer.to_payment_note}
                amountCents={transfer.amount_cents}
              />
            ) : (
              <Text style={styles.waiting}>等待 {fromName} 完成转账</Text>
            )}
            <WLButton
              label={isCompleted ? '✓ 已完成' : '标记为已完成'}
              variant={isCompleted ? 'secondary' : 'ghost'}
              onPress={() => toggleCompleted(id)}
              style={styles.completeButton}
            />
          </WLCard>
        );
      })}

      {scope === 'final' && categorySlices.length ? (
        <>
          <Text style={styles.sectionTitle}>消费分类占比</Text>
          <WLCard>
            <ExpenseDonutChart slices={categorySlices} />
          </WLCard>
        </>
      ) : null}

      {scope === 'final' ? (
        <>
          <Text style={styles.sectionTitle}>全部消费明细</Text>
          <View style={styles.receipt}>
            <View style={styles.receiptHeader}>
              <Text style={styles.receiptBrand}>WANDER LIST</Text>
              <Text style={styles.receiptSubtitle}>{trip?.title ?? '旅行'} · 消费小票</Text>
            </View>
            <View style={styles.dashedLine} />
            {expenses.map((expense) => {
              const meta = categoryMeta(expense.category);
              const participantNames = expense.expense_shares
                .map((share) => names.get(share.user_id) ?? '同行人');
              const myShare = expense.expense_shares
                .find((share) => share.user_id === session?.user.id)?.share_cents;
              return (
                <View key={expense.id} style={styles.receiptItem}>
                  <View style={styles.receiptItemTop}>
                    <View style={styles.receiptItemBody}>
                      <Text style={styles.receiptDate}>{expense.expense_date} · {meta.emoji} {meta.label}</Text>
                      <Text style={styles.receiptTitle}>{expense.title}</Text>
                    </View>
                    <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={styles.receiptAmount}>
                      {formatCents(expense.amount_cents)}
                    </Text>
                  </View>
                  <Text style={styles.receiptMeta}>
                    付款：{names.get(expense.payer_id) ?? '同行人'} · 分摊：{participantNames.join('、')}
                  </Text>
                  {myShare !== undefined ? (
                    <Text style={styles.receiptMyShare}>我的承担：{formatCents(myShare)}</Text>
                  ) : null}
                  <WLButton
                    label="查看 / 修改当日账单"
                    variant="ghost"
                    onPress={() => router.push(
                      `/trips/${tripId}/expenses/today?date=${expense.expense_date}` as Href,
                    )}
                    style={styles.receiptEditButton}
                  />
                </View>
              );
            })}
            <View style={styles.dashedLine} />
            <View style={styles.receiptTotalRow}>
              <Text style={styles.receiptTotalLabel}>共 {expenseCount} 笔</Text>
              <Text style={styles.receiptTotalAmount}>
                合计 {formatCents(expenses.reduce((sum, expense) => sum + expense.amount_cents, 0))}
              </Text>
            </View>
            <Text style={styles.receiptThanks}>谢谢同行 · 愿每一笔回忆都值得</Text>
          </View>
        </>
      ) : null}
      <Text style={styles.disclaimer}>Wander List 不经手资金，请在支付工具中核对收款人与金额。</Text>
    </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgMuted },
  container: { padding: space.lg, paddingTop: space.sm, gap: space.md, paddingBottom: space.xxl, backgroundColor: colors.bgMuted, flexGrow: 1 },
  shareCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  tripTitle: { ...typography.heading, color: colors.ink, textAlign: 'center' },
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  emoji: { fontSize: 42 },
  title: { ...typography.title, color: colors.ink, textAlign: 'center' },
  summary: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
  sectionTitle: { ...typography.heading, color: colors.ink, marginTop: space.sm },
  balanceList: { gap: space.md },
  memberRow: { gap: space.xs, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  memberMainRow: { gap: space.xs, alignItems: 'flex-start' },
  memberName: { ...typography.body, color: colors.ink, fontWeight: '600' },
  memberNet: { ...typography.body, fontWeight: '700', fontVariant: ['tabular-nums'], maxWidth: '100%' },
  memberAuditRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  auditText: { ...typography.caption, color: colors.inkSecondary },
  auditDivider: { ...typography.caption, color: colors.inkTertiary },
  transferHeader: { gap: space.sm, marginBottom: space.md },
  transferPeople: { flex: 1 },
  transferText: { ...typography.body, color: colors.ink, fontWeight: '600' },
  transferNote: { ...typography.caption, color: colors.inkSecondary, marginTop: space.xs },
  transferAmount: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: colors.ink },
  transferAmountBlock: { alignItems: 'flex-start', gap: space.xs, maxWidth: '100%' },
  transferAudit: { backgroundColor: colors.bgMuted, borderRadius: radius.sm, padding: space.sm, gap: space.xs, marginBottom: space.sm },
  transferAuditText: { ...typography.caption, color: colors.inkSecondary },
  waiting: { ...typography.caption, color: colors.inkSecondary, padding: space.sm, backgroundColor: colors.bgMuted, borderRadius: radius.sm },
  completeButton: { marginTop: space.sm },
  shareBalances: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  shareBalanceRow: { gap: space.xs, alignItems: 'flex-start' },
  shareName: { ...typography.body, color: colors.ink, maxWidth: '100%' },
  shareAmount: { ...typography.body, fontWeight: '700', maxWidth: '100%', fontVariant: ['tabular-nums'] },
  inAmount: { color: colors.success },
  outAmount: { color: colors.danger },
  brand: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.sm },
  receipt: { backgroundColor: colors.surface, padding: space.lg, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  receiptHeader: { alignItems: 'center', gap: space.xs, paddingBottom: space.md },
  receiptBrand: { ...typography.heading, color: colors.ink, letterSpacing: 2 },
  receiptSubtitle: { ...typography.caption, color: colors.inkSecondary },
  dashedLine: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.inkTertiary, marginVertical: space.sm },
  receiptItem: { paddingVertical: space.sm, gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  receiptItemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  receiptItemBody: { flex: 1, gap: 2 },
  receiptDate: { ...typography.caption, color: colors.inkSecondary },
  receiptTitle: { ...typography.body, color: colors.ink, fontWeight: '600' },
  receiptAmount: { ...typography.body, color: colors.ink, fontWeight: '700', fontVariant: ['tabular-nums'], maxWidth: '48%' },
  receiptMeta: { ...typography.caption, color: colors.inkSecondary },
  receiptMyShare: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  receiptEditButton: { marginTop: space.xs, alignSelf: 'flex-start' },
  receiptTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  receiptTotalLabel: { ...typography.body, color: colors.inkSecondary },
  receiptTotalAmount: { ...typography.heading, color: colors.ink, fontVariant: ['tabular-nums'] },
  receiptThanks: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.md },
  disclaimer: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.md },
});
