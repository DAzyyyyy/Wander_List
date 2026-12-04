// 底部导航栏：首页 / 行程 / 社群 / 个人资料。收藏挪到首页右上角入口（二级页，见 favorites.tsx）。
// 行程详情、地图、记账等页面在外层 Stack 上，push 进去会整页盖住 tab 栏。
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { Animated, Pressable, type ColorValue, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { colors } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { triggerFeedback, usePressFeedback } from '@/core/interaction/pressFeedback';

type IconName = keyof typeof Ionicons.glyphMap;

function icon(active: IconName, inactive: IconName) {
  return ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => (
    <Ionicons name={focused ? active : inactive} size={size} color={color as string} />
  );
}

type HapticTabButtonProps = Pick<
  PressableProps,
  'onPress' | 'onLongPress' | 'accessibilityState' | 'accessibilityLabel' | 'testID'
> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

function HapticTabButton({ children, onPress, style, ...props }: HapticTabButtonProps) {
  const feedback = usePressFeedback(0.9);
  return (
    <Pressable
      {...props}
      style={style}
      onPress={(event) => {
        triggerFeedback('selection');
        onPress?.(event);
      }}
      onPressIn={() => {
        feedback.onPressIn();
      }}
      onPressOut={() => {
        feedback.onPressOut();
      }}
    >
      <Animated.View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', shadowColor: colors.primary, shadowOpacity: 0.22, shadowRadius: 3, shadowOffset: { width: 0, height: 2 } }, feedback.animatedStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

export default function TabsLayout() {
  const { t } = useI18n();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkTertiary,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
        tabBarButton: ({ children, onPress, onLongPress, accessibilityState, accessibilityLabel, testID, style }) => (
          <HapticTabButton
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityState={accessibilityState}
            accessibilityLabel={accessibilityLabel}
            testID={testID}
            style={style}
          >
            {children}
          </HapticTabButton>
        ),
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('首页'), tabBarIcon: icon('home', 'home-outline') }} />
      <Tabs.Screen name="trips" options={{ title: t('行程'), tabBarIcon: icon('briefcase', 'briefcase-outline') }} />
      <Tabs.Screen name="community" options={{ title: t('社群'), tabBarIcon: icon('people', 'people-outline') }} />
      <Tabs.Screen name="profile" options={{ title: t('个人资料'), tabBarIcon: icon('person', 'person-outline') }} />
    </Tabs>
  );
}
