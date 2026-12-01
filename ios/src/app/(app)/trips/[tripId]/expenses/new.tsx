import {
  useCallback,
  useEffect,
  useMemo,
  useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, radius, space, typography, WLButton, WLCard, WLLoadingState, WLTag } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { createExpense, type ExpenseCategory } from '@/features/expenses/entry/api';
import { formatCents, parseAmountToCents } from '@/features/expenses/entry/amount';
import { getTripMembers, type TripMember } from '@/features/members/api';
import { Alert, Text, TextInput } from '@/core/i18n/native';

const categories: { value: ExpenseCategory; label: string }[] = [
  { value: 'food', label: '🍜 餐饮' },
  { value: 'transport', label: '🚕 交通' },
  { value: 'ticket', label: '🎫 门票' },
  { value: 'lodging', label: '🏨 住宿' },
  { value: 'shopping', label: '🛍 购物' },
  { value: 'other', label: '🧾 其他' },
];

function localDateString(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export default function NewExpenseScreen() {
  const { tripId, date } = useLocalSearchParams<{ tripId: string; date?: string }>();
  const { session } = useAuth();
  const [members, setMembers] = useState<TripMember[]>([]);
  const [currency, setCurrency] = useState('CNY');
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [payerId, setPayerId] = useState(session?.user.id ?? '');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountCents = useMemo(() => parseAmountToCents(amount), [amount]);
  const expenseDate = typeof date === 'string' ? date : localDateString();

  const load = useCallback(async () => {
    if (!tripId) return;
    try {
      const [nextMembers, tripResult] = await Promise.all([
        getTripMembers(tripId),
        supabase.from('trips').select('currency').eq('id', tripId).single(),
      ]);
      if (tripResult.error) throw tripResult.error;
      setMembers(nextMembers);
      setParticipantIds(nextMembers.map((member) => member.user_id));
      setCurrency(tripResult.data.currency);
      const currentUserId = session?.user.id;
      setPayerId(
        currentUserId && nextMembers.some((member) => member.user_id === currentUserId)
          ? currentUserId
          : (nextMembers[0]?.user_id ?? ''),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : '同行人加载失败');
    } finally {
      setLoading(false);
    }
  }, [session?.user.id, tripId]);

  useEffect(() => { void load(); }, [load]);

  function toggleParticipant(userId: string) {
    setParticipantIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  }

  async function submit() {
    if (!tripId || !amountCents || !title.trim() || !payerId || participantIds.length === 0) {
      setError('请填写金额和标题，并至少选择一位分摊人');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createExpense({
        trip_id: tripId,
        expense_date: expenseDate,
        category,
        title: title.trim(),
        amount_cents: amountCents,
        currency,
        payer_id: payerId,
        shares: participantIds.map((user_id) => ({ user_id })),
        source: 'manual',
      });
      Alert.alert('已记账', `${title.trim()} · ${formatCents(created.amount_cents)}`, [
        { text: '完成', onPress: () => router.back() },
      ]);
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <WLLoadingState message="正在准备记账表单…" fill />;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>记一笔消费</Text>
        <Text style={styles.date}>{expenseDate}</Text>

        <WLCard>
          <Text style={styles.label}>金额</Text>
          <View style={styles.amountRow}>
            <Text style={styles.currency}>¥</Text>
            <TextInput
              accessibilityLabel="消费金额"
              autoFocus
              keyboardType="decimal-pad"
              onChangeText={setAmount}
              placeholderTextColor={colors.inkTertiary} placeholder="0.00"
              style={styles.amountInput}
              value={amount}
            />
          </View>
        </WLCard>

        <WLCard>
          <Text style={styles.label}>这笔是什么</Text>
          <TextInput
            accessibilityLabel="消费标题"
            maxLength={120}
            onChangeText={setTitle}
            placeholderTextColor={colors.inkTertiary} placeholder="例如：晚餐火锅"
            style={styles.textInput}
            value={title}
          />
          <View style={styles.tags}>
            {categories.map((item) => (
              <WLTag key={item.value} label={item.label} selected={category === item.value} onPress={() => setCategory(item.value)} />
            ))}
          </View>
        </WLCard>

        <WLCard>
          <Text style={styles.label}>谁付的钱</Text>
          <View style={styles.tags}>
            {members.map((member) => (
              <WLTag
                key={member.user_id}
                label={member.profile?.display_name || '同行人'}
                selected={payerId === member.user_id}
                onPress={() => setPayerId(member.user_id)}
              />
            ))}
          </View>
        </WLCard>

        <WLCard>
          <Text style={styles.label}>谁参与分摊</Text>
          <Text style={styles.hint}>默认全选，余数由服务端稳定分配</Text>
          <View style={styles.tags}>
            {members.map((member) => (
              <WLTag
                key={member.user_id}
                label={member.profile?.display_name || '同行人'}
                selected={participantIds.includes(member.user_id)}
                tone={participantIds.includes(member.user_id) ? 'primary' : 'neutral'}
                onPress={() => toggleParticipant(member.user_id)}
              />
            ))}
          </View>
        </WLCard>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <WLButton
          disabled={!amountCents || !title.trim() || participantIds.length === 0 || saving}
          label={saving ? '正在保存…' : '保存这笔消费'}
          onPress={submit}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bgMuted },
  container: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  title: { ...typography.title, color: colors.ink },
  date: { ...typography.caption, color: colors.inkSecondary },
  label: { ...typography.body, color: colors.ink, fontWeight: '600', marginBottom: space.sm },
  hint: { ...typography.caption, color: colors.inkSecondary, marginBottom: space.sm },
  amountRow: { flexDirection: 'row', alignItems: 'center' },
  currency: { fontSize: 24, lineHeight: 30, fontWeight: '600', color: colors.inkSecondary },
  amountInput: {
    flex: 1,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: colors.ink,
    paddingVertical: space.sm,
  },
  textInput: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: space.md, ...typography.body, color: colors.ink },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
});
