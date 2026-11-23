import { beforeEach, describe, expect, it } from 'vitest';
import { setCurrentLanguage } from '../../../core/i18n/runtime';

import {
  createTransferCopyText,
  formatAmountCents,
} from './transferCopyData';

describe('formatAmountCents', () => {
  it('formats integer cents without floating-point math', () => {
    expect(formatAmountCents(1234)).toBe('12.34');
    expect(formatAmountCents(5)).toBe('0.05');
  });
});

describe('createTransferCopyText', () => {
  beforeEach(() => setCurrentLanguage('zh'));

  it('includes an optional payment note', () => {
    expect(
      createTransferCopyText({
        recipientName: 'Alice',
        paymentNote: '常用收款方式 Dazy',
        amountCents: 1234,
      }),
    ).toBe(
      '转给 Alice ¥12.34\n收款备注：常用收款方式 Dazy',
    );
  });

  it('works without a payment note', () => {
    expect(
      createTransferCopyText({
        recipientName: 'Alice',
        paymentNote: '   ',
        amountCents: 1234,
      }),
    ).toBe('转给 Alice ¥12.34');
  });

  it('uses English copy when the app language is English', () => {
    setCurrentLanguage('en');
    expect(createTransferCopyText({
      recipientName: 'Alice',
      paymentNote: 'Venmo @alice',
      amountCents: 1234,
    })).toBe('Pay Alice ¥12.34\nPayment note: Venmo @alice');
  });

  it('rejects fractional cent amounts', () => {
    expect(() =>
      createTransferCopyText({
        recipientName: 'Alice',
        paymentNote: null,
        amountCents: 12.5,
      }),
    ).toThrow('Amount must be a positive safe integer');
  });
});
