// 目的地输入 + 联想。联想列表直接排在输入框下面（不浮层），避免 ScrollView 里的层级问题。
// 选中联想 → 带出国家代码；手打的城市在国内默认 CN，国外对不上清单时由页面让用户补国家代码。
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography, WLTag } from '@/core/design-system';
import type { Market } from '@/core/models';
import { Text, TextInput } from '@/core/i18n/native';
import {
  findExactDestination,
  popularDestinations,
  searchLocalDestinations,
  searchRemoteDestinations,
  type Destination,
} from './destinations';

export type DestinationValue = { city: string; country: string | null };

const REMOTE_DEBOUNCE_MS = 300;

function sameDest(a: Destination, b: Destination) {
  return a.city === b.city && a.country === b.country;
}

function useSuggestions(query: string, market: Market): Destination[] {
  const local = searchLocalDestinations(query, market);
  const [remote, setRemote] = useState<Destination[]>([]);

  useEffect(() => {
    setRemote([]);
    if (!query.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchRemoteDestinations(query, market)
        .then((r) => !cancelled && setRemote(r))
        .catch((e) => console.warn('searchRemoteDestinations failed', e)); // 远端挂了不影响本地联想
    }, REMOTE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, market]);

  return [...local, ...remote.filter((r) => !local.some((l) => sameDest(l, r)))].slice(0, 6);
}

type Props = {
  market: Market;
  value: DestinationValue;
  onChange: (v: DestinationValue) => void;
};

export function DestinationField({ market, value, onChange }: Props) {
  const [focused, setFocused] = useState(false);
  const suggestions = useSuggestions(value.city, market);
  const picked = findExactDestination(value.city, market);
  // 完整输入“成都”时仍保留唯一结果；之前这里会把它隐藏，看起来像第二个字让搜索失效。
  const showList = focused && suggestions.length > 0;

  function onChangeText(text: string) {
    const exact = findExactDestination(text, market);
    onChange({ city: text, country: exact?.country ?? (market === 'domestic' ? 'CN' : null) });
  }

  function select(d: Destination) {
    onChange({ city: d.city, country: d.country });
    setFocused(false);
    Keyboard.dismiss();
  }

  return (
    <View style={styles.wrap}>
      <TextInput
        style={[styles.input, focused && styles.inputFocused]}
        value={value.city}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={market === 'domestic' ? '搜城市，比如：成都 / chengdu' : '搜城市，比如：东京 / tokyo'}
        placeholderTextColor={colors.inkTertiary}
        maxLength={30}
        autoCorrect={false}
        returnKeyType="done"
      />

      {showList ? (
        <View style={styles.list} accessibilityRole="list">
          {suggestions.map((d, i) => (
            <Pressable
              key={`${d.country}-${d.city}`}
              accessibilityRole="button"
              accessibilityLabel={`${d.city}，${d.countryName}`}
              onPress={() => select(d)}
              style={({ pressed }) => [styles.row, i > 0 && styles.rowDivider, pressed && styles.rowPressed]}
            >
              <Text style={styles.city}>{d.city}</Text>
              <Text style={styles.country}>{d.countryName}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!value.city.trim() ? (
        <View style={styles.popular}>
          <Text style={styles.popularLabel}>热门</Text>
          <View style={styles.tags}>
            {popularDestinations(market).map((d) => (
              <WLTag key={d.city} label={d.city} tone="neutral" onPress={() => select(d)} />
            ))}
          </View>
        </View>
      ) : picked && market === 'overseas' ? (
        <Text style={styles.picked}>
          {picked.countryName} · {picked.country}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  input: {
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
  inputFocused: { borderColor: colors.primary },
  list: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowPressed: { backgroundColor: colors.bgMuted },
  city: { ...typography.body, color: colors.ink },
  country: { ...typography.caption, color: colors.inkTertiary },
  popular: { gap: space.xs },
  popularLabel: { ...typography.caption, color: colors.inkSecondary },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  picked: { ...typography.caption, color: colors.inkSecondary },
});
