import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/core/supabase/client';
import type { ExpenseRealtimeRow, SettlementRealtimeRow } from './realtimeMatch';

export type RealtimeConnectionStatus = 'connecting' | 'connected' | 'disconnected';

type SubscriptionOptions<Row> = {
  tripId: string;
  onChange: (row: Row) => void;
  onStatus?: (status: RealtimeConnectionStatus) => void;
};

let channelSequence = 0;

function channelSuffix(): string {
  channelSequence += 1;
  return `${Date.now()}-${channelSequence}`;
}

function statusListener(onStatus?: SubscriptionOptions<never>['onStatus']) {
  return (status: string) => {
    if (status === 'SUBSCRIBED') onStatus?.('connected');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      onStatus?.('disconnected');
    }
  };
}

function cleanup(channel: RealtimeChannel): () => void {
  return () => { void supabase.removeChannel(channel); };
}

export function subscribeToTripExpenses({ tripId, onChange, onStatus }: SubscriptionOptions<ExpenseRealtimeRow>) {
  onStatus?.('connecting');
  const channel = supabase.channel(`trip-expenses:${tripId}:${channelSuffix()}`).on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'expenses', filter: `trip_id=eq.${tripId}` },
    (payload) => onChange((payload.new ?? payload.old) as ExpenseRealtimeRow),
  ).subscribe(statusListener(onStatus));
  return cleanup(channel);
}

export function subscribeToTripSettlements({ tripId, onChange, onStatus }: SubscriptionOptions<SettlementRealtimeRow>) {
  onStatus?.('connecting');
  const channel = supabase.channel(`trip-settlements:${tripId}:${channelSuffix()}`).on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'settlements', filter: `trip_id=eq.${tripId}` },
    (payload) => onChange((payload.new ?? payload.old) as SettlementRealtimeRow),
  ).subscribe(statusListener(onStatus));
  return cleanup(channel);
}
