import { ScrollView, StyleSheet } from 'react-native';

import {
  colors,
  space,
  typography,
  WLButton,
  WLCard,
} from '@/core/design-system';
import {
  cancelTripExpenseReminders,
  scheduleTripExpenseReminders,
} from '@/features/expenses/notifications/expenseReminders';
import { TransferCopyButton } from '@/features/expenses/settlement/TransferCopyButton';
import { Alert, Text } from '@/core/i18n/native';

const TEST_TRIP_ID = 'phase1-notification-test';

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function formatLocalTime(date: Date): string {
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  const second = String(date.getSeconds()).padStart(2, '0');

  return `${hour}:${minute}:${second}`;
}

export default function ExpenseDevCheckScreen() {
  async function scheduleTwoMinuteTest() {
    const reminderDate = new Date(Date.now() + 2 * 60 * 1000);
    const date = formatLocalDate(reminderDate);
    const time = formatLocalTime(reminderDate);

    const result = await scheduleTripExpenseReminders({
      tripId: TEST_TRIP_ID,
      startDate: date,
      endDate: date,
      reminderTime: time,
    });

    if (!result.permissionGranted) {
      Alert.alert(
        '通知权限未开启',
        '仍可从 Trip 页面手动进入“记今天的账”。',
      );
      return;
    }

    Alert.alert(
      '测试提醒已安排',
      `将在约两分钟后提醒，共 ${result.scheduledIds.length} 条。`,
    );
  }

  async function cancelTest() {
    await cancelTripExpenseReminders(TEST_TRIP_ID);
    Alert.alert('已取消', '测试提醒已取消。');
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>D · Phase 1 自检</Text>
      <Text style={styles.subtitle}>
        验证本地记账提醒和平台无关的转账信息复制
      </Text>

      <WLCard>
        <Text style={styles.cardTitle}>本地通知</Text>
        <Text style={styles.body}>
          安排两分钟后的提醒。点击通知应进入今日快速记账页面。
        </Text>
        <WLButton
          label="安排两分钟后提醒"
          onPress={scheduleTwoMinuteTest}
          style={styles.button}
        />
        <WLButton
          label="取消测试提醒"
          variant="ghost"
          onPress={cancelTest}
          style={styles.button}
        />
      </WLCard>

      <WLCard>
        <Text style={styles.cardTitle}>带收款备注</Text>
        <Text style={styles.body}>
          复制收款人、金额和用户填写的收款备注。
        </Text>
        <TransferCopyButton
          recipientName="测试同行人"
          paymentNote="测试常用收款方式"
          amountCents={1234}
        />
      </WLCard>

      <WLCard>
        <Text style={styles.cardTitle}>无收款备注</Text>
        <Text style={styles.body}>
          没有备注时仍可复制金额和收款人。
        </Text>
        <TransferCopyButton
          recipientName="测试同行人"
          paymentNote={null}
          amountCents={1234}
        />
      </WLCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: space.md,
    padding: space.lg,
    paddingTop: space.xxl,
    backgroundColor: colors.bgMuted,
  },
  title: {
    ...typography.title,
    color: colors.ink,
  },
  subtitle: {
    ...typography.body,
    color: colors.inkSecondary,
  },
  cardTitle: {
    ...typography.heading,
    color: colors.ink,
  },
  body: {
    ...typography.body,
    marginTop: space.xs,
    marginBottom: space.md,
    color: colors.inkSecondary,
  },
  button: {
    marginTop: space.sm,
  },
});
