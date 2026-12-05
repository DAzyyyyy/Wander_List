import { PoiImage } from '@/features/itinerary/PoiImage';
import Ionicons from '@expo/vector-icons/Ionicons';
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
import { tripSubtitle } from '@/features/home/formatTrip';
import { localDateKey, tripPeriod } from '@/features/home/tripTimeline';
import type { PhotoSource } from '@/features/itinerary/photo';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';
import { TripCardExport } from './TripCardExport';
import { DestinationFallbackCover } from './DestinationFallbackCover';

export function TripCard({ trip, photo, favorite = false, onFavorite }: {
  trip: Trip;
  photo: PhotoSource | null;
  favorite?: boolean;
  onFavorite?: () => void;
}) {
  const router = useRouter();
  const feedback = usePressFeedback(0.97);
  const { language } = useI18n();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const period = tripPeriod(trip, localDateKey());
  const showPhoto = photo && photo.uri !== failedUri;
  const status = period === 'ongoing' ? '进行中' : period === 'future' ? '待出发' : '已结束';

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
        <View pointerEvents="box-none" style={styles.header}>
          <Text pointerEvents="none" style={styles.title} numberOfLines={1}>{trip.title}</Text>
          {onFavorite && <Pressable accessibilityRole="button" accessibilityLabel={language === 'zh' ? (favorite ? '取消收藏行程' : '收藏行程') : (favorite ? 'Remove saved trip' : 'Save trip')} accessibilityState={{ selected: favorite }} hitSlop={8} onPress={onFavorite} style={styles.heartButton}><Ionicons name={favorite ? 'heart' : 'heart-outline'} size={23} color={favorite ? colors.danger : colors.primary} /></Pressable>}
          <View pointerEvents="none"><WLTag label={status} tone={period === 'ongoing' ? 'danger' : 'neutral'} /></View>
        </View>
        <Text pointerEvents="none" style={styles.subtitle} numberOfLines={2}>{tripSubtitle(trip)}</Text>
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
  heartButton: { width: 34, height: 40, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { ...typography.heading, color: colors.ink, flex: 1 },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  actions: { flexDirection: 'row', gap: space.xs, marginTop: 'auto', paddingTop: space.sm },
  action: { flex: 1, paddingHorizontal: space.xs },
});
