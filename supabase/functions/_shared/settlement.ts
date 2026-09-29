export type Balance = { userId: string; net: number };
export type Transfer = { from: string; to: string; amount_cents: number };
export type ExpenseRow = {
  payer_id: string;
  amount_cents: number;
  expense_shares: { user_id: string; share_cents: number }[];
};

export function calculateBalances(memberIds: string[], expenses: ExpenseRow[]): Balance[] {
  const balances = new Map(memberIds.map((userId) => [userId, 0]));
  for (const expense of expenses) {
    if (!Number.isSafeInteger(expense.amount_cents) || expense.amount_cents <= 0) {
      throw new Error('INVALID_EXPENSE_AMOUNT');
    }
    balances.set(expense.payer_id, (balances.get(expense.payer_id) ?? 0) + expense.amount_cents);
    for (const share of expense.expense_shares) {
      if (!Number.isSafeInteger(share.share_cents) || share.share_cents < 0) {
        throw new Error('INVALID_SHARE_AMOUNT');
      }
      balances.set(share.user_id, (balances.get(share.user_id) ?? 0) - share.share_cents);
    }
  }
  return [...balances.entries()]
    .map(([userId, net]) => ({ userId, net }))
    .sort((a, b) => a.userId.localeCompare(b.userId));
}

export function minimalTransfers(balances: Balance[]): Transfer[] {
  if (balances.reduce((sum, balance) => sum + balance.net, 0) !== 0) {
    throw new Error('NET_BALANCES_NOT_ZERO');
  }
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ ...b }))
    .sort((a, b) => b.net - a.net || a.userId.localeCompare(b.userId));
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ ...b }))
    .sort((a, b) => a.net - b.net || a.userId.localeCompare(b.userId));
  const transfers: Transfer[] = [];
  let creditorIndex = 0;
  let debtorIndex = 0;
  while (creditorIndex < creditors.length && debtorIndex < debtors.length) {
    const creditor = creditors[creditorIndex];
    const debtor = debtors[debtorIndex];
    const amount = Math.min(creditor.net, -debtor.net);
    transfers.push({ from: debtor.userId, to: creditor.userId, amount_cents: amount });
    creditor.net -= amount;
    debtor.net += amount;
    if (creditor.net === 0) creditorIndex += 1;
    if (debtor.net === 0) debtorIndex += 1;
  }
  return transfers;
}

export function assertSettlementInvariants(
  balances: Balance[],
  transfers: Transfer[],
  memberCount: number,
): void {
  const netTotal = balances.reduce((sum, balance) => sum + balance.net, 0);
  const positiveTotal = balances.filter((b) => b.net > 0).reduce((sum, b) => sum + b.net, 0);
  const transferTotal = transfers.reduce((sum, transfer) => sum + transfer.amount_cents, 0);
  if (netTotal !== 0) throw new Error('NET_BALANCES_NOT_ZERO');
  if (transfers.length > Math.max(0, memberCount - 1)) throw new Error('TOO_MANY_TRANSFERS');
  if (transferTotal !== positiveTotal) throw new Error('TRANSFER_TOTAL_MISMATCH');
}
