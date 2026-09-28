// 改了每日记账提醒时间后，把还没结束的 trip 的本地提醒按新时间重排（screens.md 第 15 节）。
// 排提醒本身用 D 的 scheduleTripExpenseReminders（它会先清掉该 trip 的旧提醒再排，不会出现两个提醒）。
import { Platform } from 'react-native';
import { supabase } from '@/core/supabase/client';
import { scheduleTripExpenseReminders } from '@/features/expenses/notifications/expenseReminders';

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 返回重排了几个 trip；web 上没有本地通知，直接跳过 */
export async function rescheduleExpenseReminders(reminderTime: string): Promise<number> {
  if (Platform.OS === 'web') return 0;

  const { data, error } = await supabase
    .from('trips')
    .select('id, start_date, end_date')
    .in('status', ['planned', 'ongoing'])
    .gte('end_date', todayLocal());
  if (error) throw error;

  for (const trip of data ?? []) {
    await scheduleTripExpenseReminders({
      tripId: trip.id,
      startDate: trip.start_date,
      endDate: trip.end_date,
      reminderTime,
    });
  }
  return data?.length ?? 0;
}
