import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import { ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { router, type Href, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLCard, WLLoadingState, WLTag } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  confirmDailyBill,
  deleteSharedExpense,
  getDailyConfirmationCount,
  getDailyExpenses,
  saveSharedExpense,
  submitExpenseDrafts,
} from '@/features/expenses/daily/api';
import { loadExpenseDrafts, saveExpenseDrafts } from '@/features/expenses/daily/draftStorage';
import type { ExpenseDraft, SavedExpense } from '@/features/expenses/daily/types';
import type { ExpenseCategory } from '@/features/expenses/entry/api';
import { formatCents, parseAmountToCents } from '@/features/expenses/entry/amount';
import { matchesExpenseDate, matchesSettlement } from '@/features/expenses/realtime/realtimeMatch';
import { subscribeToTripExpenses, subscribeToTripSettlements } from '@/features/expenses/realtime/subscriptions';
import { getTripMembers, type TripMember } from '@/features/members/api';
import { shortDateLabel } from '@/features/expenses/ledger/ledger';
import { PageHeader } from '@/features/profile/PageHeader';
import { Alert, Text, TextInput } from '@/core/i18n/native';

const categories: { value: ExpenseCategory; label: string }[] = [
  { value: 'food', label: '🍜 餐饮' }, { value: 'transport', label: '🚕 交通' },
  { value: 'ticket', label: '🎫 门票' }, { value: 'lodging', label: '🏨 住宿' },
  { value: 'shopping', label: '🛍 购物' }, { value: 'other', label: '🧾 其他' },
];

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export default function TodayExpensesScreen() {
  const { tripId, date } = useLocalSearchParams<{ tripId: string; date?: string }>();
  const billDate = typeof date === 'string' ? date : today();
  // 从账本点进来可能是别的日子：标题和按钮不能都写「今日」
  const isToday = billDate === today();
  const dayWord = isToday ? '今日' : shortDateLabel(billDate);
  const { session } = useAuth();
  const amountRef = useRef<TextInputInstance>(null);
  const confirmingRef = useRef(false);
  const seenSettlementsRef = useRef(new Set<string>());
  const [members, setMembers] = useState<TripMember[]>([]);
  const [currency, setCurrency] = useState('CNY');
  const [drafts, setDrafts] = useState<ExpenseDraft[]>([]);
  const [saved, setSaved] = useState<SavedExpense[]>([]);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [payerId, setPayerId] = useState(session?.user.id ?? '');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingSavedId, setEditingSavedId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [draftsReady, setDraftsReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountCents = useMemo(() => parseAmountToCents(amount), [amount]);

  const loadSaved = useCallback(async () => {
    if (!tripId) return;
    const [expenses, count] = await Promise.all([
      getDailyExpenses(tripId, billDate), getDailyConfirmationCount(tripId, billDate),
    ]);
    setSaved(expenses);
    setConfirmed(count);
  }, [billDate, tripId]);

  useEffect(() => {
    if (!tripId) return;
    void (async () => {
      try {
        const [nextMembers, tripResult, storedDrafts] = await Promise.all([
          getTripMembers(tripId),
          supabase.from('trips').select('currency').eq('id', tripId).single(),
          loadExpenseDrafts(tripId, billDate),
        ]);
        if (tripResult.error) throw tripResult.error;
        const allIds = nextMembers.map((member) => member.user_id);
        const currentId = session?.user.id;
        setMembers(nextMembers);
        setCurrency(tripResult.data.currency);
        setDrafts(storedDrafts);
        setParticipantIds(storedDrafts.at(-1)?.participantIds ?? allIds);
        setPayerId(storedDrafts.at(-1)?.payerId ?? (currentId && allIds.includes(currentId) ? currentId : allIds[0] ?? ''));
        await loadSaved();
      } catch (e) {
        setError(e instanceof ApiError ? e.userMessage : '今日账单加载失败');
      } finally {
        setDraftsReady(true);
        setLoading(false);
      }
    })();
  }, [billDate, loadSaved, session?.user.id, tripId]);

  useEffect(() => {
    if (tripId && draftsReady) void saveExpenseDrafts(tripId, billDate, drafts);
  }, [billDate, drafts, draftsReady, tripId]);

  useEffect(() => {
    if (!tripId) return;
    return subscribeToTripExpenses({
      tripId,
      onChange: (row) => { if (matchesExpenseDate(row, billDate)) void loadSaved(); },
    });
  }, [billDate, loadSaved, tripId]);

  useEffect(() => {
    if (!tripId) return;
    return subscribeToTripSettlements({
      tripId,
      onChange: (row) => {
        if (!row.id || !matchesSettlement(row, 'daily', billDate) || confirmingRef.current ||
            seenSettlementsRef.current.has(row.id)) return;
        seenSettlementsRef.current.add(row.id);
        Alert.alert(`${dayWord}账单已结算`, '所有同行人都已确认，结算结果已经生成', [
          { text: '稍后查看', style: 'cancel' },
          {
            text: '查看结算',
            onPress: () => router.push(
              `/trips/${tripId}/settlement?scope=daily&date=${billDate}` as Href,
            ),
          },
        ]);
      },
    });
  }, [billDate, dayWord, tripId]);

  const memberName = (id: string) => members.find((m) => m.user_id === id)?.profile?.display_name || '同行人';

  function resetEntry() {
    setAmount(''); setTitle(''); setCategory('food'); setEditingId(null); setEditingSavedId(null);
    requestAnimationFrame(() => amountRef.current?.focus());
  }

  async function addOrUpdateExpense() {
    if (!amountCents || !title.trim() || !payerId || participantIds.length === 0) {
      setError('请填写金额和标题，并至少选择一位分摊人'); return;
    }
    setSaving(true); setError(null);
    try {
      if (editingId) {
        const draft: ExpenseDraft = {
          localId: editingId,
          category, title: title.trim(), amountCents, currency, payerId, participantIds,
        };
        setDrafts((items) => items.map((item) => item.localId === editingId ? draft : item));
      } else {
        await saveSharedExpense({
          id: editingSavedId ?? undefined,
          tripId,
          expenseDate: billDate,
          category,
          title: title.trim(),
          amountCents,
          currency,
          payerId,
          participantIds,
        });
        await loadSaved();
      }
      resetEntry();
    } catch {
      setError('保存失败，请检查网络后重试');
    } finally {
      setSaving(false);
    }
  }

  function editDraft(draft: ExpenseDraft) {
    setEditingSavedId(null);
    setEditingId(draft.localId); setAmount((draft.amountCents / 100).toFixed(2));
    setTitle(draft.title); setCategory(draft.category); setPayerId(draft.payerId);
    setParticipantIds(draft.participantIds); amountRef.current?.focus();
  }

  function editSavedExpense(expense: SavedExpense) {
    setEditingId(null);
    setEditingSavedId(expense.id);
    setAmount((expense.amount_cents / 100).toFixed(2));
    setTitle(expense.title);
    setCategory(expense.category);
    setPayerId(expense.payer_id);
    setParticipantIds(expense.expense_shares.map((share) => share.user_id));
    requestAnimationFrame(() => amountRef.current?.focus());
  }

  function confirmDelete(expense: SavedExpense) {
    Alert.alert('删除这笔消费？', `${expense.title} · ${formatCents(expense.amount_cents)}`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteSharedExpense(expense.id, tripId);
            if (editingSavedId === expense.id) resetEntry();
            await loadSaved();
          } catch {
            setError('删除失败，请检查网络后重试');
          }
        },
      },
    ]);
  }

  async function confirmAll() {
    if (!tripId) return;
    confirmingRef.current = true;
    setSaving(true); setError(null);
    try {
      if (drafts.length > 0) {
        await submitExpenseDrafts(tripId, billDate, drafts);
        setDrafts([]); await saveExpenseDrafts(tripId, billDate, []);
      }
      const progress = await confirmDailyBill(tripId, billDate);
      setConfirmed(progress.confirmed); await loadSaved();
      if (progress.settlement) {
        if (typeof progress.settlement.id === 'string') {
          seenSettlementsRef.current.add(progress.settlement.id);
        }
        Alert.alert(
          `${dayWord}账单已结算`,
          `${progress.confirmed} / ${progress.total_members} 人已确认，结算结果已经生成`,
          [
            { text: '稍后查看', style: 'cancel' },
            {
              text: '查看结算',
              onPress: () => router.push(
                `/trips/${tripId}/settlement?scope=daily&date=${billDate}` as Href,
              ),
            },
          ],
        );
      } else {
        Alert.alert(`${dayWord}账单已确认`, `${progress.confirmed} / ${progress.total_members} 人已确认`);
      }
    } catch (e) {
      if (e instanceof ApiError && typeof e.details?.failed_index === 'number') {
        setError(`第 ${e.details.failed_index + 1} 笔需要修改后重试`);
      } else setError(e instanceof ApiError ? e.userMessage : '提交失败，草稿仍保存在本机');
    } finally {
      confirmingRef.current = false;
      setSaving(false);
    }
  }

  const totalCents = [...saved.map((e) => e.amount_cents), ...drafts.map((e) => e.amountCents)].reduce((a, b) => a + b, 0);
  if (loading) return <WLLoadingState message="正在恢复账单…" fill />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
    <PageHeader title={isToday ? '今日快速记账' : `${dayWord} 记账`} />
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.subtitle}>{billDate} · {confirmed} / {members.length} 人已确认</Text>
      <Text style={styles.liveHint}>共享实时账本 · 保存后同行成员立即可见</Text>
      <WLCard>
        <Text style={styles.label}>金额</Text>
        <TextInput ref={amountRef} autoFocus keyboardType="decimal-pad" placeholderTextColor={colors.inkTertiary} placeholder="0.00" value={amount} onChangeText={setAmount} style={styles.amountInput} />
        <TextInput placeholderTextColor={colors.inkTertiary} placeholder="这笔是什么？" value={title} onChangeText={setTitle} maxLength={120} style={styles.textInput} />
        <View style={styles.tags}>{categories.map((item) => <WLTag key={item.value} label={item.label} selected={category === item.value} onPress={() => setCategory(item.value)} />)}</View>
        <Text style={styles.label}>谁付的钱</Text>
        <View style={styles.tags}>{members.map((m) => <WLTag key={m.user_id} label={memberName(m.user_id)} selected={payerId === m.user_id} onPress={() => setPayerId(m.user_id)} />)}</View>
        <Text style={styles.label}>参与分摊</Text>
        <View style={styles.tags}>{members.map((m) => { const selected = participantIds.includes(m.user_id); return <WLTag key={m.user_id} label={memberName(m.user_id)} selected={selected} tone={selected ? 'primary' : 'neutral'} onPress={() => setParticipantIds((ids) => selected ? ids.filter((id) => id !== m.user_id) : [...ids, m.user_id])} />; })}</View>
        <WLButton
          label={saving ? '正在同步…' : (editingId || editingSavedId ? '保存修改' : '记入共享账本')}
          onPress={addOrUpdateExpense}
          disabled={saving || !amountCents || !title.trim() || participantIds.length === 0}
          style={styles.addButton}
        />
      </WLCard>
      <View style={styles.summaryRow}><Text style={styles.sectionTitle}>{isToday ? '今天' : '这天'}共 {saved.length + drafts.length} 笔</Text><Text style={styles.total}>{formatCents(totalCents)}</Text></View>
      {drafts.map((draft) => <WLCard key={draft.localId}><View style={styles.expenseRow}><View style={styles.expenseText}><Text style={styles.expenseTitle}>{draft.title}</Text><Text style={styles.draftLabel}>草稿 · {memberName(draft.payerId)} 付款</Text></View><Text style={styles.expenseAmount}>{formatCents(draft.amountCents)}</Text></View><View style={styles.actions}><WLButton label="修改" variant="secondary" onPress={() => editDraft(draft)} /><WLButton label="删除" variant="ghost" onPress={() => setDrafts((items) => items.filter((item) => item.localId !== draft.localId))} /></View></WLCard>)}
      {saved.map((expense) => (
        <WLCard key={expense.id} selected={editingSavedId === expense.id}>
          <View style={styles.expenseRow}>
            <View style={styles.expenseText}>
              <Text style={styles.expenseTitle}>{expense.title}</Text>
              <Text style={styles.savedLabel}>
                {memberName(expense.payer_id)} 付款 · {expense.expense_shares.length} 人分摊
              </Text>
            </View>
            <Text
              adjustsFontSizeToFit
              minimumFontScale={0.65}
              numberOfLines={1}
              style={styles.expenseAmount}
            >
              {formatCents(expense.amount_cents)}
            </Text>
          </View>
          <View style={styles.actions}>
            <WLButton label="修改" variant="secondary" onPress={() => editSavedExpense(expense)} />
            <WLButton label="删除" variant="ghost" onPress={() => confirmDelete(expense)} />
          </View>
        </WLCard>
      ))}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <WLButton label={saving ? '正在确认…' : `确认${isToday ? '今日' : '这天的'}账单`} onPress={confirmAll} disabled={saving || (drafts.length === 0 && saved.length === 0)} />
    </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgMuted },
  container: { padding: space.lg, paddingTop: space.sm, gap: space.md, paddingBottom: space.xxl, backgroundColor: colors.bgMuted, flexGrow: 1 },
  title: { ...typography.title, color: colors.ink }, subtitle: { ...typography.body, color: colors.inkSecondary },
  liveHint: { ...typography.caption, color: colors.success, fontWeight: '600' },
  label: { ...typography.caption, color: colors.inkSecondary, marginTop: space.md, marginBottom: space.xs },
  amountInput: { fontSize: 32, lineHeight: 40, fontWeight: '700', color: colors.ink, borderBottomWidth: 1, borderBottomColor: colors.border },
  textInput: { ...typography.body, color: colors.ink, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: space.md, marginTop: space.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }, addButton: { marginTop: space.lg },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...typography.heading, color: colors.ink }, total: { fontSize: 22, fontWeight: '700', color: colors.primary },
  expenseRow: { flexDirection: 'row', alignItems: 'center', gap: space.md }, expenseText: { flex: 1 },
  expenseTitle: { ...typography.body, fontWeight: '600', color: colors.ink }, expenseAmount: { ...typography.body, fontWeight: '700', color: colors.ink, maxWidth: '45%', fontVariant: ['tabular-nums'] },
  draftLabel: { ...typography.caption, color: colors.warning }, savedLabel: { ...typography.caption, color: colors.inkSecondary },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.md }, error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
});
