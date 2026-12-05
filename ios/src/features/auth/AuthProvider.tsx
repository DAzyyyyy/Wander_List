// 登录态 + 当前用户 profile 的全局来源，根路由（src/app/_layout.tsx）靠它分三路：
//   未登录 → sign-in    已登录 && onboarded_at 为空 → onboarding    已登录已 onboard → (app)
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Profile } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { DEMO_PROFILE, DEMO_SESSION } from '@/features/demo/demoData';

type AuthState = {
  session: Session | null;
  profile: Profile | null;
  /** 首次恢复会话 + 拉 profile 期间为 true，期间保持启动图 */
  isLoading: boolean;
  /** 已登录但 profile 拉取失败（断网等），根路由显示重试页 */
  profileError: string | null;
  /** 访客体验模式：session/profile 都是本地假数据，没有调用任何 Supabase 接口 */
  isDemo: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  enterDemoMode: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 <AuthProvider> 里面用');
  return ctx;
}

async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  // 正常情况下注册 trigger 会同步建好 profiles 行，拿不到说明数据异常
  if (!data) throw new Error('profile 不存在');
  return data as Profile;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionRestored, setSessionRestored] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const isDemoRef = useRef(false);

  // 订阅登录态。首次订阅会立刻收到 INITIAL_SESSION（从本地存储恢复的会话，没有就是 null）。
  // 注意：回调里不要 await 其他 supabase 调用，会死锁（supabase-js 的已知限制），所以 profile 放到下面的 effect 里拉。
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      // demo 模式下 session/profile 是本地假数据，不要被 Supabase 的真实状态（通常是 null）覆盖掉
      if (isDemoRef.current) return;
      setSession(next);
      setSessionRestored(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  const loadProfile = useCallback(async (id: string) => {
    setProfileLoading(true);
    setProfileError(null);
    try {
      setProfile(await fetchProfile(id));
    } catch (e) {
      setProfile(null);
      setProfileError(e instanceof Error ? e.message : String(e));
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // 只在换人时重拉（TOKEN_REFRESHED 也会换 session 对象，但 user.id 不变）
  useEffect(() => {
    if (isDemo) return; // demo 模式 profile 是本地假数据，不走网络
    if (userId) {
      loadProfile(userId);
    } else {
      setProfile(null);
      setProfileError(null);
    }
  }, [userId, loadProfile, isDemo]);

  const refreshProfile = useCallback(async () => {
    if (isDemo) return;
    if (userId) await loadProfile(userId);
  }, [userId, loadProfile, isDemo]);

  const signOut = useCallback(async () => {
    if (isDemo) {
      isDemoRef.current = false;
      setIsDemo(false);
      setSession(null);
      setProfile(null);
      return;
    }
    await supabase.auth.signOut();
  }, [isDemo]);

  const enterDemoMode = useCallback(() => {
    isDemoRef.current = true;
    setIsDemo(true);
    setSessionRestored(true);
    setProfile(DEMO_PROFILE);
    setProfileError(null);
    setSession(DEMO_SESSION);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      profile,
      // 已登录但 profile 还没到手时也算加载中，避免先闪一下 onboarding 再跳 Home。
      // refreshProfile 期间旧 profile 还在，不算加载中，页面不会被卸载。
      isLoading: !sessionRestored || (!!userId && !profile && (!profileError || profileLoading)),
      profileError,
      isDemo,
      refreshProfile,
      signOut,
      enterDemoMode,
    }),
    [session, profile, sessionRestored, userId, profileError, profileLoading, isDemo, refreshProfile, signOut, enterDemoMode],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
