import { PoiImage } from '@/features/itinerary/PoiImage';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DestinationFallbackCover } from '@/features/home/DestinationFallbackCover';
import { loadDestinationCover } from '@/features/home/destinationCover';
import type { Market } from '@/core/models';
import type { PhotoSource } from '@/features/itinerary/photo';
import type { CommunityTrip } from './recommendations';

/** Map-provider image, with the existing destination illustration when unavailable. */
export function CommunityCover({ trip, city, market }: { trip: CommunityTrip; city: string; market?: Market }) {
  const [photo, setPhoto] = useState<PhotoSource | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setPhoto(null);
    setFailed(false);
    if (!market) return () => { active = false; };
    void loadDestinationCover({ id: `community:${trip.id}`, destination_city: trip.cityZh, market })
      .then((result) => { if (active) setPhoto(result); });
    return () => { active = false; };
  }, [trip.id, trip.cityZh, market]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <DestinationFallbackCover city={city} market={market ?? 'domestic'} />
      {photo && !failed ? <PoiImage source={photo} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} accessibilityLabel={city} /> : null}
    </View>
  );
}
