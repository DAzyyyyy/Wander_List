import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import type { Market } from '@/core/models';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

// Destination photo sources and licenses are documented with the assets.
const seoul: ImageSourcePropType = require('../../../assets/images/destinations/seoul.jpg');
const tokyo: ImageSourcePropType = require('../../../assets/images/destinations/tokyo.jpg');
const hokkaido: ImageSourcePropType = require('../../../assets/images/destinations/hokkaido.jpg');

const destinationPhotos = new Map<string, ImageSourcePropType>([
  ['首尔', seoul],
  ['首爾', seoul],
  ['서울', seoul],
  ['seoul', seoul],
  ['东京', tokyo],
  ['東京', tokyo],
  ['tokyo', tokyo],
  ['北海道', hokkaido],
  ['hokkaido', hokkaido],
  ['hokkaidō', hokkaido],
]);

/** Offline-safe cover used while a Provider photo is unavailable. */
export function DestinationFallbackCover({ city, market }: { city: string; market: Market }) {
  const photo = destinationPhotos.get(city.normalize('NFKC').trim().toLowerCase());
  const domestic = market === 'domestic';
  return (
    <View style={StyleSheet.absoluteFill}>
      {photo ? (
        <Image source={photo} resizeMode="cover" style={styles.photo} />
      ) : (
        <Svg viewBox="0 0 120 150" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={`cover-${market}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={domestic ? '#C9DEE2' : '#EAD9C5'} />
              <Stop offset="1" stopColor={domestic ? '#7397A4' : '#B99276'} />
            </LinearGradient>
          </Defs>
          <Rect width="120" height="150" fill={`url(#cover-${market})`} />
          <Circle cx="92" cy="28" r="12" fill="#C4604C" opacity=".88" />
          <Path d="M0 101 34 61l21 25 19-30 46 50v44H0Z" fill="#F5F0E7" opacity=".48" />
          <Path d="M0 118c31-14 57 6 84-6 15-7 25-6 36-2v40H0Z" fill="#365769" opacity=".35" />
          {domestic ? (
            <Path d="M35 111h50v8H35zm8-13h34l8 10H35zm7-18h20l8 14H42zm8-14h5v14h-5z" fill="#3F5664" opacity=".9" />
          ) : (
            <Path d="m34 91 48-22 7 5-19 17 16 11-5 4-23-8-12 10-5-2 7-13-14 2z" fill="#3F5664" opacity=".9" />
          )}
        </Svg>
      )}
      <View style={styles.label}>
        <Text style={styles.city} numberOfLines={1}>{city}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  label: {
    position: 'absolute',
    left: space.xs,
    right: space.xs,
    bottom: space.xs,
    paddingHorizontal: space.xs,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(252,250,246,0.82)',
  },
  city: { ...typography.caption, color: colors.ink, fontWeight: '700', textAlign: 'center' },
});
