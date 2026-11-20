import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityLabel="WanderList 山行标志">
      <Defs>
        <LinearGradient id="front" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#8EABB8" />
          <Stop offset="1" stopColor="#4E6D7E" />
        </LinearGradient>
        <LinearGradient id="back" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#D8E7E9" />
          <Stop offset="1" stopColor="#7894A1" />
        </LinearGradient>
      </Defs>
      <Path d="M4 36 17.5 13a3 3 0 0 1 5 0L36 36Z" fill="url(#back)" />
      <Path d="M14 36 28.5 18a2.7 2.7 0 0 1 4.2.2L44 36Z" fill="url(#front)" />
      <Path d="M5 37c8-4 13-3 19 0 6 3 12 3 19-1" fill="none" stroke="#F7F1E8" strokeWidth="2.5" strokeLinecap="round" />
      <Circle cx="39" cy="12" r="4" fill="#C4604C" />
      <Circle cx="37.8" cy="10.8" r="1.2" fill="#F7D7CF" opacity=".9" />
    </Svg>
  );
}
