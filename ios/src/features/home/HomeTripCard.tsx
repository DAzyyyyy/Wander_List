// Home 的「进行中的行程」卡片：左边封面（第一个景点的图），右边标题 / 状态 / 日期 / 两个入口。
import { PoiImage } from '@/features/itinerary/PoiImage';
import {
  useRouter,
  type Href } from 'expo-router';
import { useState } from 'react';
import { Animated,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { cardShadow, colors, radius, space, typography, WLButton, WLTag } from '@/core/design-system';
import type { Trip } from '@/core/models';
import { tripStatusLabel, tripSubtitle } from '@/features/home/formatTrip';
import { localDateKey, tripPeriod } from '@/features/home/tripTimeline';
import type { PhotoSource } from '@/features/itinerary/photo';
import { Text } from '@/core/i18n/native';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { TripCardExport } from './TripCardExport';
import { DestinationFallbackCover } from './DestinationFallbackCover';

export function HomeTripCard({ trip, photo }: { trip: Trip; photo: PhotoSource | null }) {
  const router = useRouter();
  const feedback = usePressFeedback(0.97);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showPhoto = photo && photo.uri !== failedUri;
  const period = tripPeriod(trip, localDateKey());

  return (
    <Animated.View style={[styles.card, feedback.animatedStyle]}>
      <Pressable accessibilityRole="button" accessibilityLabel={trip.title} onPressIn={feedback.onPressIn} onPressOut={feedback.onPressOut} onPress={() => { triggerFeedback(); router.push(`/trips/${trip.id}/itinerary` as Href); }} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.cover}>
        <DestinationFallbackCover city={trip.destination_city} market={trip.market} />
        {showPhoto ? (
          <PoiImage
            source={photo}
            style={styles.coverImage}
            resizeMode="cover"
            onError={() => setFailedUri(photo.uri)}
          />
        ) : null}
      </View>
      <View pointerEvents="box-none" style={styles.body}>
        <View pointerEvents="none" style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {trip.title}
          </Text>
          <WLTag
            label={period === 'ongoing' ? '进行中' : tripStatusLabel(trip.status)}
            tone={period === 'ongoing' ? 'danger' : 'neutral'}
          />
        </View>
        <Text pointerEvents="none" style={styles.subtitle} numberOfLines={2}>
          {tripSubtitle(trip)}
        </Text>
        <View style={styles.actions}>
          <WLButton
            label="机票 / 酒店"
            compact
            onPress={() => router.push(`/trips/${trip.id}/compare` as Href)}
            style={styles.action}
          />
          <TripCardExport tripId={trip.id} />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardShadow,
  },
  cover: {
    width: 112,
    alignSelf: 'stretch',
    minHeight: 132,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverImage: { ...StyleSheet.absoluteFill },
  body: { flex: 1, gap: space.xs, paddingVertical: space.xs, paddingRight: space.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { ...typography.heading, color: colors.ink, flex: 1 },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  actions: { flexDirection: 'row', gap: space.xs, marginTop: 'auto', paddingTop: space.sm },
  action: { flex: 1, paddingHorizontal: space.xs },
});
