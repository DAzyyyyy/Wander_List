import { api } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import type { ExpenseDraft, SavedExpense } from './types';

export async function submitExpenseDrafts(
  tripId: string,
  expenseDate: string,
  drafts: ExpenseDraft[],
): Promise<SavedExpense[]> {
  const result = await api.post<{ expenses: SavedExpense[] }>('/api/expenses/batch', {
    trip_id: tripId,
    expense_date: expenseDate,
    expenses: drafts.map((draft) => ({
      category: draft.category,
      title: draft.title,
      amount_cents: draft.amountCents,
      currency: draft.currency,
      payer_id: draft.payerId,
      shares: draft.participantIds.map((user_id) => ({ user_id })),
      source: 'manual',
    })),
  });
  return result.expenses;
}

export async function confirmDailyBill(tripId: string, billDate: string) {
  const progress = await api.post<{
    confirmed: number;
    total_members: number;
    settlement: Record<string, unknown> | null;
  }>(
    '/api/expenses/daily-confirm',
    { trip_id: tripId, bill_date: billDate },
  );
  if (progress.confirmed === progress.total_members) {
    const { data, error } = await supabase.functions.invoke('settle-expenses', {
      body: { trip_id: tripId, scope: 'daily', bill_date: billDate },
    });
    if (error) throw error;
    return { ...progress, settlement: data?.settlement ?? null };
  }
  return progress;
}

export async function getDailyExpenses(tripId: string, expenseDate: string): Promise<SavedExpense[]> {
  const { data, error } = await supabase
    .from('expenses')
    .select('id,category,title,amount_cents,currency,payer_id,expense_date,expense_shares(user_id,share_cents)')
    .eq('trip_id', tripId)
    .eq('expense_date', expenseDate)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as SavedExpense[];
}

export type SaveExpenseInput = {
  id?: string;
  tripId: string;
  expenseDate: string;
  category: SavedExpense['category'];
  title: string;
  amountCents: number;
  currency: string;
  payerId: string;
  participantIds: string[];
};

export async function saveSharedExpense(input: SaveExpenseInput): Promise<SavedExpense> {
  const { data, error } = await supabase.rpc('save_trip_expense', {
    p_expense_id: input.id ?? null,
    p_trip_id: input.tripId,
    p_expense_date: input.expenseDate,
    p_category: input.category,
    p_title: input.title,
    p_amount_cents: input.amountCents,
    p_currency: input.currency,
    p_payer_id: input.payerId,
    p_participant_ids: input.participantIds,
  });
  if (error) throw error;
  return data as SavedExpense;
}

export async function deleteSharedExpense(expenseId: string, tripId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_trip_expense', {
    p_expense_id: expenseId,
    p_trip_id: tripId,
  });
  if (error) throw error;
}

export async function getDailyConfirmationCount(tripId: string, billDate: string): Promise<number> {
  const { count, error } = await supabase
    .from('daily_bill_confirmations')
    .select('*', { count: 'exact', head: true })
    .eq('trip_id', tripId)
    .eq('bill_date', billDate);
  if (error) throw error;
  return count ?? 0;
}
