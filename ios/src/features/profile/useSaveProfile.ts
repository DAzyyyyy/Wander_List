// Profile 各处（个人资料卡片、修改偏好页）共用的保存逻辑：
// 写 profiles → 改了提醒时间就重排本地通知 → 刷新 AuthProvider 里的 profile。
import { useCallback, useState } from 'react';
import { useAuth } from '@/features/auth/AuthProvider';
import { rescheduleExpenseReminders } from './rescheduleReminders';
import { updateProfile, type ProfilePatch } from './updateProfile';

export function useSaveProfile() {
  const { session, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 成功返回 true；失败时 error 里是给用户看的文案 */
  const save = useCallback(
    async (patch: ProfilePatch): Promise<boolean> => {
      if (!session || Object.keys(patch).length === 0) return true;
      setSaving(true);
      setError(null);
      try {
        await updateProfile(session.user.id, patch);
        if (patch.daily_reminder_time) {
          // 通知重排失败不影响保存结果（比如用户拒绝了通知权限）
          await rescheduleExpenseReminders(patch.daily_reminder_time).catch((e) =>
            console.warn('reschedule reminders failed', e),
          );
        }
        await refreshProfile();
        return true;
      } catch (e) {
        console.warn('updateProfile failed', e);
        setError('保存失败了，检查网络后再试一次');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [session, refreshProfile],
  );

  return { save, saving, error };
}
