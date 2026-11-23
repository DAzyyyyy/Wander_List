import { currentLanguage } from '../../../core/i18n/runtime';

export type TransferCopyInput = {
  recipientName: string;
  paymentNote: string | null;
  amountCents: number;
};

export function formatAmountCents(
  amountCents: number,
): string {
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0
  ) {
    throw new Error('Amount must be a positive safe integer');
  }

  const yuan = Math.floor(amountCents / 100);
  const cents = String(amountCents % 100).padStart(2, '0');

  return `${yuan}.${cents}`;
}
export function createTransferCopyText({
  recipientName,
  paymentNote,
  amountCents,
}: TransferCopyInput): string {
  const name = recipientName.trim();

  if (!name) {
    throw new Error('Recipient name is required');
  }

  const amountText = formatAmountCents(amountCents);
  const note = paymentNote?.trim() ?? '';

  if (currentLanguage() === 'en') {
    return note
      ? `Pay ${name} ¥${amountText}\nPayment note: ${note}`
      : `Pay ${name} ¥${amountText}`;
  }

  return note
    ? `转给 ${name} ¥${amountText}\n收款备注：${note}`
    : `转给 ${name} ¥${amountText}`;
}
