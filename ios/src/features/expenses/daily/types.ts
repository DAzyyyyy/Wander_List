import type { ExpenseCategory } from '@/features/expenses/entry/api';

export type ExpenseDraft = {
  localId: string;
  category: ExpenseCategory;
  title: string;
  amountCents: number;
  currency: string;
  payerId: string;
  participantIds: string[];
};

export type SavedExpense = {
  id: string;
  category: ExpenseCategory;
  title: string;
  amount_cents: number;
  currency: string;
  payer_id: string;
  expense_date: string;
  expense_shares: { user_id: string; share_cents: number }[];
};
