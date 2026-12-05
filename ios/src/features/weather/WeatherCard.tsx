import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { clothingAdvice, weatherDescription } from './weather';

type Weather = { temperature: number; apparent: number; code: number };
type State = { kind: 'prompt' | 'loading' | 'denied' | 'unavailable' | 'error' } | { kind: 'ready'; weather: Weather };

function Buddy({ code }: { code?: number }) {
  const storm = code !== undefined && code >= 95;
  const snow = code !== undefined && ((code >= 71 && code <= 77) || (code >= 85 && code <= 86));
  const rain = code !== undefined && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82));
  const cloudy = code !== undefined && code >= 1 && code <= 48;
  return <Svg width={76} height={88} viewBox="0 0 76 88" accessibilityLabel="天气小伙伴">
    <Ellipse cx={38} cy={81} rx={25} ry={4} fill="#D7DFD9" />
    <Path d="M18 39 C9 32 15 19 25 20 C29 9 47 9 51 20 C63 19 69 32 59 40" fill="#F9F6EC" stroke="#5B6F80" strokeWidth={2} />
    <Rect x={16} y={31} width={44} height={42} rx={20} fill="#F9F6EC" stroke="#5B6F80" strokeWidth={2} />
    <Circle cx={29} cy={48} r={2} fill="#384D59" /><Circle cx={47} cy={48} r={2} fill="#384D59" />
    <Circle cx={24} cy={54} r={3} fill="#EDC0B2" /><Circle cx={52} cy={54} r={3} fill="#EDC0B2" />
    {(rain || storm) ? <><Path d="M34 58 Q38 53 42 58" fill="none" stroke="#5B6F80" strokeWidth={2} strokeLinecap="round" /><Path d="M28 51 Q25 56 28 57 Q31 56 28 51 Z" fill="#8DBDCD" /></> : <Path d="M34 54 Q38 58 42 54" fill="none" stroke="#5B6F80" strokeWidth={2} strokeLinecap="round" />}
    <Path d="M28 72 L26 78 M48 72 L50 78" fill="none" stroke="#5B6F80" strokeWidth={2} strokeLinecap="round" />
    <Path d="M17 59 Q9 63 10 68 M59 59 Q67 63 66 68" fill="none" stroke="#5B6F80" strokeWidth={2} strokeLinecap="round" />
    {storm ? <><Path d="M48 19 Q48 13 54 14 Q58 7 64 14 Q71 14 70 20 Z" fill="#A8B6BD" /><Path d="M60 21 L55 29 L60 28 L57 35 L66 24 L61 25 L64 21 Z" fill="#EABF64" /></> : snow ? <><Circle cx={61} cy={17} r={9} fill="#DFEEF3" /><Path d="M61 10 L61 24 M55 13 L67 21 M67 13 L55 21" stroke="#83AAB9" strokeWidth={2} strokeLinecap="round" /></> : rain ? <><Path d="M49 17 Q49 12 55 13 Q59 7 64 13 Q70 13 70 19 L49 19 Z" fill="#B3C5CC" /><Path d="M54 23 L52 27 M61 23 L59 27 M67 23 L65 27" stroke="#6F9CAC" strokeWidth={2} strokeLinecap="round" /></> : cloudy ? <Path d="M48 19 Q48 13 54 14 Q58 7 64 14 Q71 14 70 20 L48 20 Z" fill="#BECBD0" /> : <Circle cx={62} cy={16} r={7} fill="#EDC57A" />}
  </Svg>;
}

export function WeatherCard() {
  const { language } = useI18n();
  const zh = language === 'zh';
  const [state, setState] = useState<State>({ kind: 'prompt' });

  async function load(request: boolean) {
    setState({ kind: 'loading' });
    try {
      if (!requireOptionalNativeModule('ExpoLocation')) {
        setState({ kind: 'unavailable' });
        return;
      }
      const Location = await import('expo-location');
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && request && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setState({ kind: request ? 'denied' : 'prompt' });
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      // Round coordinates before sending them to the weather provider.
      const lat = position.coords.latitude.toFixed(2);
      const lon = position.coords.longitude.toFixed(2);
      const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code&timezone=auto`);
      if (!response.ok) throw new Error('weather request failed');
      const data = await response.json();
      const current = data.current;
      if (![current?.temperature_2m, current?.apparent_temperature, current?.weather_code].every(Number.isFinite)) throw new Error('invalid weather');
      setState({ kind: 'ready', weather: { temperature: current.temperature_2m, apparent: current.apparent_temperature, code: current.weather_code } });
    } catch (error) {
      console.warn('weather unavailable', error);
      setState({ kind: String(error).includes('ExpoLocation') ? 'unavailable' : 'error' });
    }
  }

  useEffect(() => { void load(false); }, []);
  const weather = state.kind === 'ready' ? state.weather : null;
  return <View style={styles.card}>
    <View style={styles.top}><Text style={styles.eyebrow}>{zh ? '今日天气 · 穿衣小助手' : 'TODAY · WEATHER BUDDY'}</Text>{weather && <Pressable accessibilityRole="button" onPress={() => void load(false)}><Text style={styles.refresh}>{zh ? '刷新' : 'Refresh'}</Text></Pressable>}</View>
    <View style={styles.body}>
      <View style={styles.main}>
        {weather ? <>
          <Text style={styles.temperature}>{Math.round(weather.temperature)}° <Text style={styles.condition}>{weatherDescription(weather.code, zh)}</Text></Text>
          <Text style={styles.feels}>{zh ? `体感 ${Math.round(weather.apparent)}° · 当前位置附近` : `Feels like ${Math.round(weather.apparent)}° · Near you`}</Text>
          <Text style={styles.advice}>{clothingAdvice(weather.apparent, weather.code, zh)}</Text>
          <Text style={styles.source}>{zh ? '天气：Open-Meteo · 穿衣建议仅供参考' : 'Weather: Open-Meteo · Outfit suggestion only'}</Text>
        </> : <>
          <Text style={styles.title}>{state.kind === 'loading' ? (zh ? '正在看看天气…' : 'Checking the weather…') : (zh ? '让我帮你看看今天穿什么' : 'Let me help you dress for today')}</Text>
          <Text style={styles.detail}>{state.kind === 'denied' ? (zh ? '定位未授权，可在系统设置中开启。' : 'Location is off. Enable it in system settings.') : state.kind === 'unavailable' ? (zh ? '当前开发版暂不支持定位，请更新开发版。' : 'Location requires an updated development build.') : state.kind === 'error' ? (zh ? '暂时获取不到天气，请检查定位和网络后重试。' : 'Weather unavailable. Check location and network.') : (zh ? '允许使用当前位置，我们会将附近坐标发送给天气服务。' : 'Allow location to send nearby coordinates to the weather provider.')}</Text>
          {state.kind === 'loading' ? <ActivityIndicator color={colors.primary} /> : state.kind !== 'unavailable' && <Pressable accessibilityRole="button" onPress={() => state.kind === 'denied' ? void Linking.openSettings() : void load(true)}><Text style={styles.action}>{state.kind === 'denied' ? (zh ? '打开设置 →' : 'Open settings →') : state.kind === 'error' ? (zh ? '重试 →' : 'Try again →') : (zh ? '允许定位 →' : 'Allow location →')}</Text></Pressable>}
        </>}
      </View>
      <Buddy code={weather?.code} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#EAF0EB', borderRadius: radius.lg, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: '#D5E1D8' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { ...typography.caption, color: '#617A6E', fontWeight: '700' }, refresh: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  body: { flexDirection: 'row', alignItems: 'center', gap: space.sm }, main: { flex: 1, gap: space.xs },
  temperature: { fontSize: 30, lineHeight: 37, fontWeight: '700', color: colors.ink }, condition: { ...typography.body, color: colors.inkSecondary },
  feels: { ...typography.caption, color: colors.inkSecondary }, advice: { ...typography.body, color: colors.ink, fontWeight: '600' }, source: { ...typography.caption, color: colors.inkTertiary },
  title: { ...typography.body, color: colors.ink, fontWeight: '700' }, detail: { ...typography.caption, color: colors.inkSecondary }, action: { ...typography.body, color: colors.primary, fontWeight: '700', paddingVertical: space.xs },
});
