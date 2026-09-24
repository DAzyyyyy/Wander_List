-- Pre-onboarding 完成标志。
-- pace 等字段都有默认值，没法据此判断用户是否做过问卷，所以单独加一列：
-- NULL = 还没做完问卷（iOS 根路由进 Onboarding），非 NULL = 完成时间（进 Home）。
-- 问卷提交时由 iOS 直接 UPDATE profiles SET ..., onboarded_at = now()（RLS profiles_self 允许改自己的行）。

ALTER TABLE profiles ADD COLUMN onboarded_at timestamptz;
