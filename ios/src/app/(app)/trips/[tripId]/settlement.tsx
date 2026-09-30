import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  colors, radius, space, typography, WLAmountRow, WLButton, WLCard,
  WLEmptyState, WLLoadingState, WLTag,
} from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';
import { loadCompletedTransfers, saveCompletedTransfers } from '@/features/expenses/settlement/completionStorage';
import {
  getSettlement, transferId, type SettlementProfile, type SettlementResult,
} from '@/features/expenses/settlement/settlementApi';
import { TransferCopyButton } from '@/features/expenses/settlement/TransferCopyButton';

export default function SettlementScreen() {
  const { tripId, scope: rawScope, date } = useLocalSearchParams<{
    tripId: string; scope?: string; date?: string;
  }>();
  const scope = rawScope === 'final' ? 'final' : 'daily';
  const { session } = useAuth();
  const [settlement, setSettlement] = useState<SettlementResult | null>(null);
  const [profiles, setProfiles] = useState<SettlementProfile[]>([]);
  const [expenseCount, setExpenseCount] = useState(0);
  const [completed, setCompleted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      <View style={styles.hero}>
        <Text style={styles.emoji}>✨</Text>
        <Text style={styles.title}>账单算清楚了</Text>
        <Text style={styles.summary}>
          {memberCount} 个人、{expenseCount} 笔账，只需要 {transferCount} 次转账
        </Text>
        <WLTag label={scope === 'daily' ? `${date} · 每日结算` : '全程结算'} tone="primary" />
      </View>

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
  disclaimer: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center', marginTop: space.md },
});
