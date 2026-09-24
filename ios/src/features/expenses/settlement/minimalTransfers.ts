export type Balance = {
  userId: string;
  net: number;
};

export type Transfer = {
  from: string;
  to: string;
  amountCents: number;
};

export function minimalTransfers(
  balances: readonly Balance[],
): Transfer[] {
  for (const balance of balances) {
    if (!Number.isSafeInteger(balance.net)) {
      throw new Error('Balance net must be a safe integer');
    }
  }

  const balanceUserIds = balances.map(
    (balance) => balance.userId,
  );

  if (new Set(balanceUserIds).size !== balanceUserIds.length) {
    throw new Error('Balance userIds must be unique');
  }

  const totalNet = balances.reduce(
    (sum, balance) => sum + balance.net,
    0,
  );

  if (totalNet !== 0) {
    throw new Error('Balances must sum to zero');
  }

  const creditors = balances
    .filter((balance) => balance.net > 0)
    .map((balance) => ({ ...balance }))
    .sort(
      (left, right) =>
        right.net - left.net ||
        left.userId.localeCompare(right.userId),
    );

  const debtors = balances
    .filter((balance) => balance.net < 0)
    .map((balance) => ({ ...balance }))
    .sort(
      (left, right) =>
        left.net - right.net ||
        left.userId.localeCompare(right.userId),
    );

  const transfers: Transfer[] = [];
  let creditorIndex = 0;
  let debtorIndex = 0;

  while (
    creditorIndex < creditors.length &&
    debtorIndex < debtors.length
  ) {
    const creditor = creditors[creditorIndex];
    const debtor = debtors[debtorIndex];

    const amountCents = Math.min(
      creditor.net,
      -debtor.net,
    );

    transfers.push({
      from: debtor.userId,
      to: creditor.userId,
      amountCents,
    });

    creditor.net -= amountCents;
    debtor.net += amountCents;

    if (creditor.net === 0) {
      creditorIndex += 1;
    }

    if (debtor.net === 0) {
      debtorIndex += 1;
    }
  }

  return transfers;
}

export type ExpenseShare = {
  userId: string;
  shareCents: number;
};

export function splitAmountEvenly(
  amountCents: number,
  userIds: readonly string[],
): ExpenseShare[] {
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0
  ) {
    throw new Error('Amount must be a positive safe integer');
  }

  if (userIds.length === 0) {
    throw new Error('At least one user is required');
  }

  if (new Set(userIds).size !== userIds.length) {
    throw new Error('UserIds must be unique');
  }

  const sortedUserIds = [...userIds].sort((left, right) =>
    left.localeCompare(right),
  );

  const baseShare = Math.floor(
    amountCents / sortedUserIds.length,
  );
  const remainder = amountCents % sortedUserIds.length;

  return sortedUserIds.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}
