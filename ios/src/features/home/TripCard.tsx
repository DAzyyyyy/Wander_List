import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useRouter,
  type Href } from 'expo-router';
import { useState } from 'react';
import { Image,
  StyleSheet,
  View,
} from 'react-native';
import { cardShadow, colors, radius, space, typography, WLButton, WLTag } from '@/core/design-system';
import type { Trip } from '@/core/models';
import { tripSubtitle } from '@/features/home/formatTrip';
import { localDateKey, tripPeriod } from '@/features/home/tripTimeline';
import type { PhotoSource } from '@/features/itinerary/photo';
import { Text } from '@/core/i18n/native';
import { DestinationFallbackCover } from './DestinationFallbackCover';

export function TripCard({ trip, photo, favorite = false }: {
  trip: Trip;
  photo: PhotoSource | null;
  favorite?: boolean;
}) {
  const router = useRouter();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const period = tripPeriod(trip, localDateKey());
  const showPhoto = photo && photo.uri !== failedUri;
  const status = period === 'ongoing' ? '进行中' : period === 'future' ? '待出发' : '已结束';

  return (
    <View style={styles.card}>
      <View style={styles.cover}>
        <DestinationFallbackCover city={trip.destination_city} market={trip.market} />
        {showPhoto ? (
          <Image
            source={{ uri: photo.uri, headers: photo.headers }}
            style={styles.coverImage}
            resizeMode="cover"
            onError={() => setFailedUri(photo.uri)}
          />
        ) : null}
      </View>
      <View style={styles.body}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>{trip.title}</Text>
          {favorite ? <Ionicons name="heart" size={16} color={colors.danger} /> : null}
          <WLTag label={status} tone={period === 'ongoing' ? 'danger' : 'neutral'} />
        </View>
        <Text style={styles.subtitle} numberOfLines={2}>{tripSubtitle(trip)}</Text>
        <View style={styles.actions}>
          <WLButton
            label="查看行程"
            compact
            variant="secondary"
            onPress={() => router.push(`/trips/${trip.id}/itinerary` as Href)}
            style={styles.action}
          />
          <WLButton
            label="机票 / 酒店"
            compact
            onPress={() => router.push(`/trips/${trip.id}/compare` as Href)}
            style={styles.action}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 142,
    flexDirection: 'row',
    gap: space.md,
    padding: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardShadow,
  },
  cover: {
    width: 108,
    alignSelf: 'stretch',
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverImage: { ...StyleSheet.absoluteFill },
  body: { flex: 1, gap: space.xs, paddingVertical: space.xs, paddingRight: space.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { ...typography.heading, color: colors.ink, flex: 1 },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  actions: { flexDirection: 'row', gap: space.xs, marginTop: 'auto', paddingTop: space.sm },
  action: { flex: 1, paddingHorizontal: space.xs },
});
