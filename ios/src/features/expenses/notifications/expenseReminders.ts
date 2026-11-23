import * as Notifications from 'expo-notifications';
import { currentLanguage } from '@/core/i18n/runtime';
import { translateText } from '@/core/i18n/translate';

import { buildReminderDates } from './reminderDates';

const REMINDER_KIND = 'expense-reminder';

export type ScheduleExpenseRemindersInput = {
  tripId: string;
  startDate: string;
  endDate: string;
  reminderTime: string;
};

export type ScheduleExpenseRemindersResult = {
  permissionGranted: boolean;
  scheduledIds: string[];
};

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export async function cancelTripExpenseReminders(
  tripId: string,
): Promise<void> {
  const scheduled =
    await Notifications.getAllScheduledNotificationsAsync();

  const matching = scheduled.filter(
    (request) =>
      request.content.data?.kind === REMINDER_KIND &&
      request.content.data?.tripId === tripId,
  );

  await Promise.all(
    matching.map((request) =>
      Notifications.cancelScheduledNotificationAsync(
        request.identifier,
      ),
    ),
  );
}

export async function scheduleTripExpenseReminders({
  tripId,
  startDate,
  endDate,
  reminderTime,
}: ScheduleExpenseRemindersInput): Promise<ScheduleExpenseRemindersResult> {
  await cancelTripExpenseReminders(tripId);

  const existingPermission =
    await Notifications.getPermissionsAsync();

  const permission =
    existingPermission.status ===
    Notifications.PermissionStatus.GRANTED
      ? existingPermission
      : await Notifications.requestPermissionsAsync();

  if (
    permission.status !==
    Notifications.PermissionStatus.GRANTED
  ) {
    return {
      permissionGranted: false,
      scheduledIds: [],
    };
  }

  const reminderDates = buildReminderDates({
    startDate,
    endDate,
    reminderTime,
  });

  const scheduledIds = await Promise.all(
    reminderDates.map((date) => {
      const language = currentLanguage();
      const expenseDate = formatLocalDate(date);
      const url =
        `/trips/${encodeURIComponent(tripId)}` +
        `/expenses/today?date=${expenseDate}`;

      return Notifications.scheduleNotificationAsync({
        content: {
          title: translateText('今天的行程结束啦', language),
          body: translateText('记一下今天花了多少？', language),
          sound: 'default',
          data: {
            kind: REMINDER_KIND,
            tripId,
            expenseDate,
            url,
          },
        },
        trigger: {
          type:
            Notifications.SchedulableTriggerInputTypes.DATE,
          date,
        },
      });
    }),
  );

  return {
    permissionGranted: true,
    scheduledIds,
  };
}
