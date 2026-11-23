import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { normalizeAirportCode, validAirportCode } from './airport';
import { searchAirports, type AirportOption } from './api';
import { Text, TextInput } from '@/core/i18n/native';

const SEARCH_DELAY_MS = 250;

type Props = {
  label: string;
  value: string;
  onChange: (code: string) => void;
  placeholder: string;
};

export function AirportSearchField({ label, value, onChange, placeholder }: Props) {
  const [query, setQuery] = useState(value);
  const [options, setOptions] = useState<AirportOption[]>([]);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const selectedByTap = useRef(false);

  useEffect(() => {
    if (!focused) setQuery(value);
  }, [focused, value]);

  useEffect(() => {
    const term = query.trim();
    if (!focused || selectedByTap.current || !term) {
      selectedByTap.current = false;
      setOptions([]);
      setLoading(false);
      setFailed(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setFailed(false);
      searchAirports(term, controller.signal)
        .then(setOptions)
        .catch((error) => {
          if (!(error instanceof Error && error.name === 'AbortError')) {
            setOptions([]);
            setFailed(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, SEARCH_DELAY_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, query]);

  function edit(text: string) {
    setQuery(text);
    const manualCode = normalizeAirportCode(text);
    onChange(validAirportCode(manualCode) && text.trim().length === 3 ? manualCode : '');
  }

  function choose(option: AirportOption) {
    selectedByTap.current = true;
    setQuery(`${option.city} · ${option.code}`);
    setOptions([]);
    onChange(option.code);
    setFocused(false);
  }

  const showResults = focused && query.trim().length > 0;

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputWrap, focused && styles.inputWrapFocused]}>
        <Ionicons name="search-outline" size={18} color={colors.inkSecondary} />
        <TextInput
          value={query}
          onChangeText={edit}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          autoCapitalize="words"
          autoCorrect={false}
          placeholder={placeholder}
          placeholderTextColor={colors.inkTertiary}
          style={styles.input}
          accessibilityLabel={label}
          returnKeyType="search"
          selectTextOnFocus
        />
        {loading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        {!loading && validAirportCode(value) ? (
          <View style={styles.codePill}><Text style={styles.codeText}>{value}</Text></View>
        ) : null}
      </View>

      {showResults && (options.length > 0 || failed || (!loading && query.trim().length >= 2)) ? (
        <View style={styles.results}>
          {options.map((option) => (
            <Pressable
              key={option.code}
              accessibilityRole="button"
              accessibilityLabel={`${option.city} ${option.code}`}
              onPress={() => choose(option)}
              style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
            >
              <View style={styles.optionText}>
                <Text style={styles.city}>{option.city}</Text>
                {option.city_en ? <Text style={styles.cityEn}>{option.city_en}</Text> : null}
              </View>
              <Text style={styles.optionCode}>{option.code}</Text>
            </Pressable>
          ))}
          {!loading && options.length === 0 ? (
            <Text style={styles.message}>
              {failed ? '搜索服务暂不可用，也可以直接输入三位机场代码' : '没有匹配机场，可直接输入三位机场代码'}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  label: { ...typography.caption, color: colors.inkSecondary },
  inputWrap: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  inputWrapFocused: { borderColor: colors.primary },
  input: { flex: 1, ...typography.body, color: colors.ink, paddingVertical: space.sm },
  codePill: { paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  codeText: { ...typography.caption, color: colors.primary, fontWeight: '700', letterSpacing: 0.5 },
  results: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  optionPressed: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1 },
  city: { ...typography.body, color: colors.ink, fontWeight: '600' },
  cityEn: { ...typography.caption, color: colors.inkSecondary },
  optionCode: { ...typography.heading, color: colors.primary, fontVariant: ['tabular-nums'] },
  message: { ...typography.caption, color: colors.inkSecondary, padding: space.md, textAlign: 'center' },
});
