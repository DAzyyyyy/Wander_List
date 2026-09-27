import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import {
  colors,
  space,
  typography,
  WLCard,
} from '@/core/design-system';

export default function TodayExpensesScreen() {
  const params = useLocalSearchParams<{
    tripId: string;
    date?: string;
  }>();

  return (
    <View style={styles.container}>
      <Text style={styles.title}>今日快速记账</Text>
      <Text style={styles.subtitle}>
        {params.date ?? '今天'}
      </Text>

      <WLCard>
        <Text style={styles.cardTitle}>
          今天还没记账
        </Text>
        <Text style={styles.cardBody}>
          花的第一笔是什么？
        </Text>
      </WLCard>

      <Text style={styles.note}>
        Trip：{params.tripId}
      </Text>
      <Text style={styles.note}>
        Phase 5 将在这里加入连续录入和账单确认。
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
  cardBody: {
    ...typography.body,
    marginTop: space.xs,
    color: colors.inkSecondary,
  },
  note: {
    ...typography.caption,
    color: colors.inkTertiary,
  },
});
