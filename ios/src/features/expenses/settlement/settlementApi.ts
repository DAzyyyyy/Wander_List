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

export async function getSettlement(
  tripId: string,
  scope: 'daily' | 'final',
  billDate?: string,
): Promise<{
  settlement: SettlementResult;
  profiles: SettlementProfile[];
  trip: SettlementTrip;
  expenseCount: number;
}> {
  let settlementQuery = supabase.from('settlements').select('*')
    .eq('trip_id', tripId).eq('scope', scope);
  settlementQuery = scope === 'daily'
    ? settlementQuery.eq('bill_date', billDate!)
    : settlementQuery.is('bill_date', null);
  const { data: settlement, error } = await settlementQuery.single();
  if (error) throw error;

  const typed = settlement as SettlementResult;
  const userIds = Object.keys(typed.net_balances);
  const [profilesResult, tripResult] = await Promise.all([
    userIds.length
      ? supabase.from('profiles').select('id,display_name,avatar_url').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.from('trips').select('title,currency').eq('id', tripId).single(),
  ]);
  if (profilesResult.error) throw profilesResult.error;
  if (tripResult.error) throw tripResult.error;

  let expenseQuery = supabase.from('expenses')
    .select('*', { count: 'exact', head: true }).eq('trip_id', tripId);
  if (scope === 'daily') expenseQuery = expenseQuery.eq('expense_date', billDate!);
  const { count, error: countError } = await expenseQuery;
  if (countError) throw countError;

  return {
    settlement: typed,
    profiles: (profilesResult.data ?? []) as SettlementProfile[],
    trip: tripResult.data as SettlementTrip,
    expenseCount: count ?? 0,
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
