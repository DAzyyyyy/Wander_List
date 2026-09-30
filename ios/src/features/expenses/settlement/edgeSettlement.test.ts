import { describe, expect, it } from 'vitest';
import {
  assertSettlementInvariants,
  calculateBalances,
  minimalTransfers,
} from '../../../../../supabase/functions/_shared/settlement';

describe('edge settlement core', () => {
  it('computes balances and a minimal settlement', () => {
    const balances = calculateBalances(['alice', 'bob', 'carol'], [{
      payer_id: 'alice', amount_cents: 300, expense_shares: [
        { user_id: 'alice', share_cents: 100 },
        { user_id: 'bob', share_cents: 100 },
        { user_id: 'carol', share_cents: 100 },
      ],
    }]);
    expect(balances).toEqual([
      { userId: 'alice', net: 200 },
      { userId: 'bob', net: -100 },
      { userId: 'carol', net: -100 },
    ]);
    const transfers = minimalTransfers(balances);
    expect(transfers).toHaveLength(2);
    expect(() => assertSettlementInvariants(balances, transfers, 3)).not.toThrow();
  });

  it('rejects expenses whose shares do not balance', () => {
    const balances = calculateBalances(['alice', 'bob'], [{
      payer_id: 'alice', amount_cents: 100,
      expense_shares: [{ user_id: 'bob', share_cents: 99 }],
    }]);
    expect(() => minimalTransfers(balances)).toThrow('NET_BALANCES_NOT_ZERO');
  });

  it('checks transferred total', () => {
    const balances = [{ userId: 'alice', net: 100 }, { userId: 'bob', net: -100 }];
    expect(() => assertSettlementInvariants(
      balances,
      [{ from: 'bob', to: 'alice', amount_cents: 50 }],
      2,
    )).toThrow('TRANSFER_TOTAL_MISMATCH');
  });
});
