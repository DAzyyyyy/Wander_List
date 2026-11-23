import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

export function HeroInkBackdrop() {
  return (
    <Svg viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0 }}>
      <Defs>
        <LinearGradient id="heroSky" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#789CAA" />
          <Stop offset="0.55" stopColor="#58798A" />
          <Stop offset="1" stopColor="#3F6173" />
        </LinearGradient>
      </Defs>
      <Rect width="360" height="180" fill="url(#heroSky)" />
      <Circle cx="300" cy="44" r="18" fill="#D67761" opacity=".95" />
      <Path d="M0 124C45 95 71 102 108 73c35 25 48 36 78 44 41-51 63-43 96 1 27-19 48-19 78-4v66H0Z" fill="#DDE9E7" opacity=".34" />
      <Path d="M0 148c48-26 72-19 112-45 36 30 55 45 91 47 40-29 67-34 102-7 24-11 38-10 55-3v40H0Z" fill="#F3EBDD" opacity=".52" />
      <Path d="M0 161c74-18 120-10 174 4 64 16 117-7 186-13v28H0Z" fill="#365769" opacity=".55" />
      <Path d="M264 75c15 8 26 9 42 2M272 82c17 6 29 6 43-1" stroke="#F6F1E9" strokeWidth="2" strokeLinecap="round" opacity=".8" />
    </Svg>
  );
}

export function EntryInkBackdrop({ tone }: { tone: 'blue' | 'sand' }) {
  const blue = tone === 'blue';
  return (
    <Svg viewBox="0 0 180 160" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0 }}>
      <Defs>
        <LinearGradient id={`entry-${tone}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={blue ? '#D8E8EA' : '#F2E3D2'} />
          <Stop offset="1" stopColor={blue ? '#9CBBC3' : '#D7BFA6'} />
        </LinearGradient>
      </Defs>
      <Rect width="180" height="160" fill={`url(#entry-${tone})`} />
      <Circle cx="144" cy="32" r="11" fill="#C4604C" opacity={blue ? '.78' : '.55'} />
      <Path d="M0 124 43 78l25 24 32-45 38 44 24-20 18 17v62H0Z" fill={blue ? '#5F8292' : '#9B8876'} opacity=".28" />
      <Path d="M0 141c48-17 91 5 132-10 19-7 33-8 48-4v33H0Z" fill="#FCFAF6" opacity=".62" />
    </Svg>
  );
}
