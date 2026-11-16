// 行程卡片：首页「进行中的行程」和「行程」tab 共用。
import { useRouter, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { colors, space, typography, WLButton, WLCard, WLTag } from '@/core/design-system';
import type { Trip } from '@/core/models';
import { tripStatusLabel, tripSubtitle } from '@/features/home/formatTrip';

export function TripCard({ trip }: { trip: Trip }) {
  const router = useRouter();
  return (
    <WLCard>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>
          {trip.title}
        </Text>
        <WLTag label={tripStatusLabel(trip.status)} tone={trip.status === 'ongoing' ? 'primary' : 'neutral'} />
      </View>
      <Text style={styles.subtitle}>{tripSubtitle(trip)}</Text>
      <View style={styles.actions}>
        <WLButton
          label="查看行程"
          variant="secondary"
          onPress={() => router.push(`/trips/${trip.id}/itinerary` as Href)}
          style={styles.action}
        />
        <WLButton
          label="机票 / 酒店"
          onPress={() => router.push(`/trips/${trip.id}/compare` as Href)}
          style={styles.action}
        />
      </View>
    </WLCard>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { ...typography.heading, color: colors.ink, flex: 1 },
  subtitle: { ...typography.caption, color: colors.inkSecondary, marginTop: space.xs },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  action: { flex: 1 },
});
