// Task 1.1 连通性自检页：Supabase 能连、后端 /health 能通、错误能被 APIClient 正确解码。
// 登录流程（Task 1.2）做完后可以删掉，或只在 __DEV__ 下保留入口。
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { colors, space, typography, WLButton, WLCard } from '@/core/design-system';
import { config } from '@/core/config';
import { supabase } from '@/core/supabase/client';
import { api, ApiError } from '@/core/network/apiClient';
import { Text } from '@/core/i18n/native';

type Result = { ok: boolean; detail: string } | null;

async function checkSupabase(): Promise<Result> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return { ok: false, detail: error.message };
  return { ok: true, detail: data.session ? `已登录：${data.session.user.email}` : '已连通（未登录）' };
}

async function checkHealth(): Promise<Result> {
  try {
    const res = await api.get<{ status: string; version: string }>('/health');
    return { ok: res.status === 'ok', detail: JSON.stringify(res) };
  } catch (e) {
    return { ok: false, detail: e instanceof ApiError ? `${e.code}: ${e.userMessage}` : String(e) };
  }
}

async function checkErrorDecoding(): Promise<Result> {
  // 不带合法 JWT 调一个需要登录的接口，期望被解码成 UNAUTHENTICATED
  try {
    await api.post('/api/trips', {});
    return { ok: false, detail: '居然成功了？（可能已登录，或后端没挂鉴权）' };
  } catch (e) {
    if (e instanceof ApiError) return { ok: true, detail: `${e.status} ${e.code} → ${e.userMessage}` };
    return { ok: false, detail: String(e) };
  }
}

const CHECKS = [
  { name: 'Supabase 会话', run: checkSupabase },
  { name: '后端 GET /health', run: checkHealth },
  { name: '错误解码（POST /api/trips）', run: checkErrorDecoding },
];

export default function DevCheckScreen() {
  const [results, setResults] = useState<Result[]>(CHECKS.map(() => null));

  const runAll = useCallback(async () => {
    setResults(CHECKS.map(() => null));
    const out = await Promise.all(CHECKS.map((c) => c.run().catch((e) => ({ ok: false, detail: String(e) }))));
    setResults(out);
  }, []);

  useEffect(() => {
    runAll();
  }, [runAll]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>连通性自检</Text>
      <Text style={styles.meta}>API：{config.apiBaseUrl}</Text>
      {CHECKS.map((c, i) => {
        const r = results[i];
        return (
          <WLCard key={c.name}>
            <View style={styles.row}>
              <Text style={styles.icon}>{r === null ? '⏳' : r.ok ? '✅' : '❌'}</Text>
              <Text style={styles.name}>{c.name}</Text>
            </View>
            {r && <Text style={styles.detail}>{r.detail}</Text>}
          </WLCard>
        );
      })}
      <WLButton label="重新检查" onPress={runAll} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.lg, gap: space.md, paddingTop: 64 },
  title: { ...typography.title, color: colors.ink },
  meta: { fontSize: 12, color: colors.inkSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { fontSize: 18 },
  name: { fontSize: 16, fontWeight: '600', color: colors.ink },
  detail: { ...typography.caption, marginTop: space.xs, color: colors.inkSecondary },
});
