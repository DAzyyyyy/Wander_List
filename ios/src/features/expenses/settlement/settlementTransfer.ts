import type { SettlementTransfer } from './settlementApi';

export function transferId(transfer: SettlementTransfer): string {
  return `${transfer.from}:${transfer.to}:${transfer.amount_cents}`;
}
