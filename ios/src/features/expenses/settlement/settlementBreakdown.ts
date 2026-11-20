import type {
  SettlementExpense, SettlementExpenseCategory,
} from './settlementApi';

export type CategoryMeta = {
  category: SettlementExpenseCategory;
  label: string;
  emoji: string;
  color: string;
};

export type CategorySlice = CategoryMeta & {
  amountCents: number;
  percentage: number;
};

export type MemberLedger = {
  userId: string;
  paidCents: number;
  shareCents: number;
  netCents: number;
};

export const CATEGORY_META: readonly CategoryMeta[] = [
  { category: 'food', label: '餐饮', emoji: '🍜', color: '#C4604C' },
  { category: 'transport', label: '交通', emoji: '🚕', color: '#5B6F80' },
  { category: 'lodging', label: '住宿', emoji: '🏨', color: '#5E8C6A' },
  { category: 'ticket', label: '门票 / 玩乐', emoji: '🎟️', color: '#D9A441' },
  { category: 'shopping', label: '购物', emoji: '🛍️', color: '#8A7896' },
  { category: 'other', label: '其他', emoji: '•••', color: '#A29E96' },
] as const;

const metaByCategory = new Map(CATEGORY_META.map((item) => [item.category, item]));

export function categoryMeta(category: SettlementExpenseCategory): CategoryMeta {
  return metaByCategory.get(category) ?? CATEGORY_META[CATEGORY_META.length - 1];
}

export function buildCategoryBreakdown(expenses: SettlementExpense[]): CategorySlice[] {
  const totals = new Map<SettlementExpenseCategory, number>();
  expenses.forEach((expense) => {
    totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.amount_cents);
  });
  const total = expenses.reduce((sum, expense) => sum + expense.amount_cents, 0);
  if (total <= 0) return [];

  return CATEGORY_META
    .map((meta) => {
      const amountCents = totals.get(meta.category) ?? 0;
      return { ...meta, amountCents, percentage: amountCents / total };
    })
    .filter((slice) => slice.amountCents > 0)
    .sort((a, b) => b.amountCents - a.amountCents);
}

export function buildMemberLedger(
  expenses: SettlementExpense[],
  userIds: string[],
): MemberLedger[] {
  const ledgers = new Map(userIds.map((userId) => [userId, {
    userId, paidCents: 0, shareCents: 0, netCents: 0,
  }]));

  expenses.forEach((expense) => {
    const payer = ledgers.get(expense.payer_id) ?? {
      userId: expense.payer_id, paidCents: 0, shareCents: 0, netCents: 0,
    };
    payer.paidCents += expense.amount_cents;
    ledgers.set(expense.payer_id, payer);
    expense.expense_shares.forEach((share) => {
      const member = ledgers.get(share.user_id) ?? {
        userId: share.user_id, paidCents: 0, shareCents: 0, netCents: 0,
      };
      member.shareCents += share.share_cents;
      ledgers.set(share.user_id, member);
    });
  });

  return [...ledgers.values()].map((member) => ({
    ...member,
    netCents: member.paidCents - member.shareCents,
  }));
}
