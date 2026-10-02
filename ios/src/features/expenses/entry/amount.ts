export function parseAmountToCents(raw: string): number | null {
  const normalized = raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null;
  const [yuan, decimal = ''] = normalized.split('.');
  const cents = Number(yuan) * 100 + Number(decimal.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function formatCents(amountCents: number): string {
  return `¥${(amountCents / 100).toFixed(2)}`;
}
