import { api } from '@/core/network/apiClient';

export type ExpenseCategory = 'food' | 'transport' | 'ticket' | 'lodging' | 'shopping' | 'other';

export type CreateExpenseInput = {
  trip_id: string;
  expense_date: string;
  category: ExpenseCategory;
  title: string;
  amount_cents: number;
  currency: string;
  payer_id: string;
  shares: { user_id: string }[];
  source: 'manual';
};

export type CreatedExpense = Omit<CreateExpenseInput, 'shares'> & {
  id: string;
  shares: { user_id: string; share_cents: number }[];
};

export async function createExpense(input: CreateExpenseInput): Promise<CreatedExpense> {
  const result = await api.post<{ expense: CreatedExpense }>('/api/expenses', input);
  return result.expense;
}
