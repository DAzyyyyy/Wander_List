import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  assertSettlementInvariants,
  calculateBalances,
  minimalTransfers,
  type ExpenseRow,
} from '../_shared/settlement.ts';

type RequestBody = { trip_id: string; scope: 'daily' | 'final'; bill_date?: string };
const headers = { 'Content-Type': 'application/json' };
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (request) => {
  try {
    const authorization = request.headers.get('Authorization');
    if (!authorization) return response({ error: 'UNAUTHENTICATED' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: auth, error: authError } = await userClient.auth.getUser();
    if (authError || !auth.user) return response({ error: 'UNAUTHENTICATED' }, 401);

    const body = await request.json() as RequestBody;
    if (!body.trip_id || !['daily', 'final'].includes(body.scope) ||
        (body.scope === 'daily' && !body.bill_date)) {
      return response({ error: 'INVALID_REQUEST' }, 422);
    }

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: members, error: memberError } = await admin
      .from('trip_members').select('user_id').eq('trip_id', body.trip_id);
    if (memberError) throw memberError;
    const memberIds = (members ?? []).map((member) => member.user_id);
    if (!memberIds.includes(auth.user.id)) return response({ error: 'NOT_TRIP_MEMBER' }, 403);

    if (body.scope === 'daily') {
      const { count, error } = await admin.from('daily_bill_confirmations')
        .select('*', { count: 'exact', head: true })
        .eq('trip_id', body.trip_id).eq('bill_date', body.bill_date!);
      if (error) throw error;
      if (count !== memberIds.length) {
        return response({ pending: true, confirmed: count ?? 0, total_members: memberIds.length }, 409);
      }
    }

    let query = admin.from('expenses')
      .select('payer_id,amount_cents,expense_date,expense_shares(user_id,share_cents)')
      .eq('trip_id', body.trip_id);
    if (body.scope === 'daily') query = query.eq('expense_date', body.bill_date!);
    const { data: expenses, error: expenseError } = await query;
    if (expenseError) throw expenseError;

    const balances = calculateBalances(memberIds, (expenses ?? []) as ExpenseRow[]);
    const baseTransfers = minimalTransfers(balances);
    assertSettlementInvariants(balances, baseTransfers, memberIds.length);

    const recipientIds = [...new Set(baseTransfers.map((transfer) => transfer.to))];
    const profileResult = recipientIds.length
      ? await admin.from('profiles').select('id,payment_note').in('id', recipientIds)
      : { data: [], error: null };
    if (profileResult.error) throw profileResult.error;
    const notes = new Map((profileResult.data ?? []).map((profile) => [profile.id, profile.payment_note]));
    const transfers = baseTransfers.map((transfer) => ({
      ...transfer,
      to_payment_note: notes.get(transfer.to) ?? null,
    }));
    const netBalances = Object.fromEntries(balances.map(({ userId, net }) => [userId, net]));

    let existingQuery = admin.from('settlements').select('*')
      .eq('trip_id', body.trip_id).eq('scope', body.scope);
    existingQuery = body.scope === 'daily'
      ? existingQuery.eq('bill_date', body.bill_date!)
      : existingQuery.is('bill_date', null);
    const { data: existing, error: existingError } = await existingQuery.maybeSingle();
    if (existingError) throw existingError;
    const payload = {
      trip_id: body.trip_id,
      scope: body.scope,
      bill_date: body.scope === 'daily' ? body.bill_date : null,
      transfers,
      net_balances: netBalances,
      computed_at: new Date().toISOString(),
    };
    const write = existing
      ? admin.from('settlements').update(payload).eq('id', existing.id)
      : admin.from('settlements').insert(payload);
    const { data: settlement, error: writeError } = await write.select().single();
    if (writeError?.code === '23505') {
      const { data: racedSettlement, error: racedError } = await existingQuery.single();
      if (racedError) throw racedError;
      return response({ settlement: racedSettlement });
    }
    if (writeError) throw writeError;
    return response({ settlement });
  } catch (error) {
    console.error(error);
    return response({ error: 'SETTLEMENT_FAILED' }, 500);
  }
});
