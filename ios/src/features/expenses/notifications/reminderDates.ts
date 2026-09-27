export type ReminderDateInput = {
  startDate: string;
  endDate: string;
  reminderTime: string;
  now?: Date;
};

function parseLocalDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    throw new Error('Date must use YYYY-MM-DD');
  }

  const [, year, month, day] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
  );

  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    throw new Error('Date is not valid');
  }

  return date;
}

function parseLocalTime(value: string) {
  const match =
    /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(
      value,
    );

  if (!match) {
    throw new Error('Time must use HH:MM or HH:MM:SS');
  }

  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
    second: Number(match[3] ?? 0),
  };
}

export function buildReminderDates({
  startDate,
  endDate,
  reminderTime,
  now = new Date(),
}: ReminderDateInput): Date[] {
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  const { hour, minute, second } =
    parseLocalTime(reminderTime);

  if (end < start) {
    throw new Error(
      'Trip end date cannot be before start date',
    );
  }

  const dates: Date[] = [];
  const cursor = new Date(start);

  while (cursor <= end) {
    const reminder = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate(),
      hour,
      minute,
      second,
    );

    if (reminder > now) {
      dates.push(reminder);
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return dates;
}
