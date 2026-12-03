import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { DestinationFallbackCover } from '@/features/home/DestinationFallbackCover';
import { loadDestinationCover } from '@/features/home/destinationCover';
import type { PhotoSource } from '@/features/itinerary/photo';
import type { CommunityTrip } from './recommendations';

/** Map-provider image, with the existing destination illustration when unavailable. */
export function CommunityCover({ trip, city }: { trip: CommunityTrip; city: string }) {
  const market = /^[\x00-\x7F]+$/.test(trip.cityZh) ? 'overseas' : 'domestic';
  const [photo, setPhoto] = useState<PhotoSource | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setPhoto(null);
    setFailed(false);
    void loadDestinationCover({ id: `community:${trip.id}`, destination_city: trip.cityZh, market })
      .then((result) => { if (active) setPhoto(result); });
    return () => { active = false; };
  }, [trip.id, trip.cityZh, market]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <DestinationFallbackCover city={city} market={market} />
      {photo && !failed ? <Image source={photo} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} accessibilityLabel={city} /> : null}
    </View>
  );
}
