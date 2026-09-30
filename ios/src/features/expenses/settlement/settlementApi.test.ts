import { describe, expect, it } from 'vitest';
import { transferId } from './settlementTransfer';

describe('transferId', () => {
  it('is stable for the same transfer', () => {
    const transfer = {
      from: 'traveler-a',
      to: 'traveler-b',
      amount_cents: 12850,
      to_payment_note: '微信：wanderlist',
    };

    expect(transferId(transfer)).toBe('traveler-a:traveler-b:12850');
    expect(transferId({ ...transfer, to_payment_note: null })).toBe(transferId(transfer));
  });
});
