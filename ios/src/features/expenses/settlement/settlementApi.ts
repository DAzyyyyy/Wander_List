import { supabase } from '@/core/supabase/client';

export { transferId } from './settlementTransfer';

export type SettlementTransfer = {
  from: string;
  to: string;
  amount_cents: number;
  to_payment_note: string | null;
};

export type SettlementResult = {
  id: string;
  trip_id: string;
  scope: 'daily' | 'final';
  bill_date: string | null;
  transfers: SettlementTransfer[];
  net_balances: Record<string, number>;
  computed_at: string;
};

export type SettlementProfile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
};

export type SettlementTrip = {
  title: string;
  currency: string;
};

export type SettlementExpenseCategory =
  | 'food' | 'transport' | 'ticket' | 'lodging' | 'shopping' | 'other';

export type SettlementExpenseShare = {
  user_id: string;
  share_cents: number;
};

export type SettlementExpense = {
  id: string;
  expense_date: string;
  category: SettlementExpenseCategory;
  title: string;
  amount_cents: number;
  currency: string;
  payer_id: string;
  created_at: string;
  expense_shares: SettlementExpenseShare[];
};

export async function getSettlement(
  tripId: string,
  scope: 'daily' | 'final',
  billDate?: string,
): Promise<{
  settlement: SettlementResult;
  profiles: SettlementProfile[];
  trip: SettlementTrip;
  expenseCount: number;
  expenses: SettlementExpense[];
}> {
  let settlementQuery = supabase.from('settlements').select('*')
    .eq('trip_id', tripId).eq('scope', scope);
  settlementQuery = scope === 'daily'
    ? settlementQuery.eq('bill_date', billDate!)
    : settlementQuery.is('bill_date', null);
  const { data: settlement, error } = await settlementQuery.single();
  if (error) throw error;

  const typed = settlement as SettlementResult;
  let expenseQuery = supabase.from('expenses')
    .select('id,expense_date,category,title,amount_cents,currency,payer_id,created_at,expense_shares(user_id,share_cents)')
    .eq('trip_id', tripId)
    .order('expense_date', { ascending: true })
    .order('created_at', { ascending: true });
  if (scope === 'daily') expenseQuery = expenseQuery.eq('expense_date', billDate!);
  const { data: expenseRows, error: expenseError } = await expenseQuery;
  if (expenseError) throw expenseError;
  const expenses = (expenseRows ?? []) as SettlementExpense[];

  const userIds = [...new Set([
    ...Object.keys(typed.net_balances),
    ...expenses.flatMap((expense) => [
      expense.payer_id,
      ...expense.expense_shares.map((share) => share.user_id),
    ]),
  ])];
  const [profilesResult, tripResult] = await Promise.all([
    userIds.length
      ? supabase.from('profiles').select('id,display_name,avatar_url').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.from('trips').select('title,currency').eq('id', tripId).single(),
  ]);
  if (profilesResult.error) throw profilesResult.error;
  if (tripResult.error) throw tripResult.error;

  return {
    settlement: typed,
    profiles: (profilesResult.data ?? []) as SettlementProfile[],
    trip: tripResult.data as SettlementTrip,
    expenseCount: expenses.length,
    expenses,
  };
}

export async function generateFinalSettlement(tripId: string): Promise<SettlementResult> {
  const { data, error } = await supabase.functions.invoke('settle-expenses', {
    body: { trip_id: tripId, scope: 'final' },
  });
  if (error) throw error;
  if (!data?.settlement) throw new Error('Settlement was not returned');
  return data.settlement as SettlementResult;
}
