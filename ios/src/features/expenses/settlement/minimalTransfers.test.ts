import { describe, expect, it } from 'vitest';

import {
  minimalTransfers,
  splitAmountEvenly,
} from './minimalTransfers';

describe('minimalTransfers', () => {
  it('returns no transfers for a single settled traveler', () => {
    const balances = [{ userId: 'alice', net: 0 }];

    expect(minimalTransfers(balances)).toEqual([]);
  });
});

describe('three-person equal split', () => {
  it('settles one equally shared expense with two transfers', () => {
    const balances = [
      { userId: 'alice', net: 200 },
      { userId: 'bob', net: -100 },
      { userId: 'carol', net: -100 },
    ];

    expect(minimalTransfers(balances)).toEqual([
      { from: 'bob', to: 'alice', amountCents: 100 },
      { from: 'carol', to: 'alice', amountCents: 100 },
    ]);
  });
});
describe('input safety', () => {
  it('does not mutate the original balances', () => {
    const balances = [
      { userId: 'alice', net: 200 },
      { userId: 'bob', net: -100 },
      { userId: 'carol', net: -100 },
    ];
    const originalBalances = balances.map((balance) => ({
      ...balance,
    }));

    minimalTransfers(balances);

    expect(balances).toEqual(originalBalances);
  });
});
describe('balance validation', () => {
  it('rejects balances that do not sum to zero', () => {
    const balances = [
      { userId: 'alice', net: 100 },
      { userId: 'bob', net: -99 },
    ];

    expect(() => minimalTransfers(balances)).toThrow(
      'Balances must sum to zero',
    );
  });
});
describe('required settlement scenarios', () => {
  it('returns no transfers when three travelers already cancel out', () => {
    const balances = [
      { userId: 'alice', net: 0 },
      { userId: 'bob', net: 0 },
      { userId: 'carol', net: 0 },
    ];

    expect(minimalTransfers(balances)).toEqual([]);
  });

  it('settles five mixed balances in at most four transfers', () => {
    const balances = [
      { userId: 'alice', net: 700 },
      { userId: 'bob', net: 300 },
      { userId: 'carol', net: -400 },
      { userId: 'david', net: -350 },
      { userId: 'emma', net: -250 },
    ];

    const transfers = minimalTransfers(balances);
    const transferredTotal = transfers.reduce(
      (sum, transfer) => sum + transfer.amountCents,
      0,
    );

    expect(transfers.length).toBeLessThanOrEqual(4);
    expect(transferredTotal).toBe(1000);
  });

  it('does not include a traveler with zero balance', () => {
    const balances = [
      { userId: 'alice', net: 100 },
      { userId: 'bob', net: -100 },
      { userId: 'carol', net: 0 },
    ];

    const transfers = minimalTransfers(balances);

    expect(transfers).toEqual([
      { from: 'bob', to: 'alice', amountCents: 100 },
    ]);
    expect(
      transfers.some(
        (transfer) =>
          transfer.from === 'carol' ||
          transfer.to === 'carol',
      ),
    ).toBe(false);
  });
});
describe('splitAmountEvenly', () => {
  it('splits 100 cents as 34, 33, and 33 cents', () => {
    const shares = splitAmountEvenly(100, [
      'carol',
      'alice',
      'bob',
    ]);

    expect(shares).toEqual([
      { userId: 'alice', shareCents: 34 },
      { userId: 'bob', shareCents: 33 },
      { userId: 'carol', shareCents: 33 },
    ]);

    expect(
      shares.reduce(
        (sum, share) => sum + share.shareCents,
        0,
      ),
    ).toBe(100);
  });
});
describe('invalid input protection', () => {
  it('rejects fractional cent balances', () => {
    const balances = [
      { userId: 'alice', net: 0.5 },
      { userId: 'bob', net: -0.5 },
    ];

    expect(() => minimalTransfers(balances)).toThrow(
      'Balance net must be a safe integer',
    );
  });

  it('rejects duplicate balance user IDs', () => {
    const balances = [
      { userId: 'alice', net: 100 },
      { userId: 'alice', net: -100 },
    ];

    expect(() => minimalTransfers(balances)).toThrow(
      'Balance userIds must be unique',
    );
  });

  it('rejects an empty participant list', () => {
    expect(() => splitAmountEvenly(100, [])).toThrow(
      'At least one user is required',
    );
  });

  it('rejects fractional expense amounts', () => {
    expect(() =>
      splitAmountEvenly(100.5, ['alice', 'bob']),
    ).toThrow('Amount must be a positive safe integer');
  });

  it('rejects duplicate share user IDs', () => {
    expect(() =>
      splitAmountEvenly(100, ['alice', 'alice']),
    ).toThrow('UserIds must be unique');
  });
});
