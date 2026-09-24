// 全局唯一的 Supabase 客户端，任何地方都 import { supabase }，不要自己 createClient。
// 会话持久化在 authStorage 里（原生 expo-sqlite / web 浏览器 localStorage），杀掉 App 重开仍是登录态。
// 写法照 Expo v57 官方指南：https://docs.expo.dev/guides/using-supabase/
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { config } from '../config';
import { authStorage } from './storage';

export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false, // 原生端没有 URL 可读 session
  },
});

// 前台才自动刷新 token，退到后台就停，省电也避免后台请求被系统杀
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
