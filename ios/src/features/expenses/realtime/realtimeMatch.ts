export type ExpenseRealtimeRow = {
  trip_id?: string;
  expense_date?: string;
};

export type SettlementRealtimeRow = {
  id?: string;
  trip_id?: string;
  scope?: 'daily' | 'final';
  bill_date?: string | null;
};

export function matchesExpenseDate(row: ExpenseRealtimeRow, billDate: string): boolean {
  return row.expense_date === billDate;
}

export function matchesSettlement(
  row: SettlementRealtimeRow,
  scope: 'daily' | 'final',
  billDate?: string,
): boolean {
  if (row.scope !== scope) return false;
  return scope === 'final' ? row.bill_date == null : row.bill_date === billDate;
}
