import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Share, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { captureRef } from 'react-native-view-shot';
import {
  colors, radius, space, typography, WLAmountRow, WLButton, WLCard,
  WLEmptyState, WLLoadingState, WLTag,
} from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';
import { loadCompletedTransfers, saveCompletedTransfers } from '@/features/expenses/settlement/completionStorage';
import {
  getSettlement, transferId, type SettlementProfile, type SettlementResult, type SettlementTrip,
} from '@/features/expenses/settlement/settlementApi';
import { TransferCopyButton } from '@/features/expenses/settlement/TransferCopyButton';
import { matchesSettlement } from '@/features/expenses/realtime/realtimeMatch';
import { subscribeToTripSettlements } from '@/features/expenses/realtime/subscriptions';

export default function SettlementScreen() {
  const { tripId, scope: rawScope, date } = useLocalSearchParams<{
    tripId: string; scope?: string; date?: string;
  }>();
  const scope = rawScope === 'final' ? 'final' : 'daily';
  const { session } = useAuth();
  const [settlement, setSettlement] = useState<SettlementResult | null>(null);
  const [profiles, setProfiles] = useState<SettlementProfile[]>([]);
  const [trip, setTrip] = useState<SettlementTrip | null>(null);
  const [expenseCount, setExpenseCount] = useState(0);
  const [completed, setCompleted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shareCardRef = useRef<ViewInstance>(null);

  const load = useCallback(async (refresh = false) => {
    if (!tripId || (scope === 'daily' && typeof date !== 'string')) {
      setError('缺少结算日期，请返回今日账单重试');
      setLoading(false);
      return;
    }
    refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const result = await getSettlement(tripId, scope, typeof date === 'string' ? date : undefined);
      setSettlement(result.settlement);
      setProfiles(result.profiles);
      setTrip(result.trip);
      setExpenseCount(result.expenseCount);
      setCompleted(await loadCompletedTransfers(result.settlement.id));
    } catch {
      setError('结算结果还没生成，请稍后刷新');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [date, scope, tripId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!tripId) return;
    return subscribeToTripSettlements({
      tripId,
      onChange: (row) => {
        if (matchesSettlement(row, scope, typeof date === 'string' ? date : undefined)) {
          void load(true);
        }
      },
    });
  }, [date, load, scope, tripId]);

  const names = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.display_name || '同行人'])),
    [profiles],
  );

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
        title: `${trip?.title ?? 'Wander List'} 全程结算`,
        message: `${trip?.title ?? '这趟旅行'}的账单已经在 Wander List 算清楚了`,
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
    return <WLEmptyState emoji="🧮" title="结算结果尚未就绪" message={error ?? undefined} actionLabel="刷新" onAction={() => load(true)} fill />;
  }

  const memberCount = Object.keys(settlement.net_balances).length;
  const transferCount = settlement.transfers.length;

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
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
                <Text style={styles.shareName}>{names.get(userId) ?? '同行人'}</Text>
                <Text style={[styles.shareAmount, net >= 0 ? styles.inAmount : styles.outAmount]}>
                  {net >= 0 ? '应收' : '应付'} ¥{(Math.abs(net) / 100).toFixed(2)}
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
            .map(([userId, net]) => (
              <WLAmountRow
                key={userId}
                label={names.get(userId) ?? '同行人'}
                amountCents={Math.abs(net)}
                direction={net >= 0 ? 'in' : 'out'}
                caption={net === 0 ? '已平账' : net > 0 ? '应收' : '应付'}
              />
            ))}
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
        return (
          <WLCard key={id} selected={isCompleted}>
            <View style={styles.transferHeader}>
              <View style={styles.transferPeople}>
                <Text style={styles.transferText}>{fromName} → {toName}</Text>
                <Text style={styles.transferNote}>
                  {transfer.to_payment_note || '收款人未填写收款备注'}
                </Text>
              </View>
              <Text style={styles.transferAmount}>¥{(transfer.amount_cents / 100).toFixed(2)}</Text>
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
      <Text style={styles.disclaimer}>Wander List 不经手资金，请在支付工具中核对收款人与金额。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.lg, gap: space.md, paddingBottom: space.xxl, backgroundColor: colors.bgMuted, flexGrow: 1 },
  shareCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  tripTitle: { ...typography.heading, color: colors.ink, textAlign: 'center' },
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  emoji: { fontSize: 42 },
  title: { ...typography.title, color: colors.ink, textAlign: 'center' },
  summary: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
  sectionTitle: { ...typography.heading, color: colors.ink, marginTop: space.sm },
  balanceList: { gap: space.md },
  transferHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, marginBottom: space.md },
  transferPeople: { flex: 1 },
  transferText: { ...typography.body, color: colors.ink, fontWeight: '600' },
  transferNote: { ...typography.caption, color: colors.inkSecondary, marginTop: space.xs },
  transferAmount: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: colors.ink },
  waiting: { ...typography.caption, color: colors.inkSecondary, padding: space.sm, backgroundColor: colors.bgMuted, borderRadius: radius.sm },
  completeButton: { marginTop: space.sm },
  shareBalances: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  shareBalanceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  shareName: { ...typography.body, color: colors.ink },
  shareAmount: { ...typography.body, fontWeight: '700' },
  inAmount: { color: colors.success },
  outAmount: { color: colors.danger },
  brand: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.sm },
  disclaimer: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.md },
});
