// 底部导航栏：首页 / 行程 / 收藏。
// 行程详情、地图、记账等页面在外层 Stack 上，push 进去会整页盖住 tab 栏。
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { colors } from '@/core/design-system';

type IconName = keyof typeof Ionicons.glyphMap;

function icon(active: IconName, inactive: IconName) {
  return ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => (
    <Ionicons name={focused ? active : inactive} size={size} color={color as string} />
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkTertiary,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '首页', tabBarIcon: icon('home', 'home-outline') }} />
      <Tabs.Screen name="trips" options={{ title: '行程', tabBarIcon: icon('briefcase', 'briefcase-outline') }} />
      <Tabs.Screen name="favorites" options={{ title: '收藏', tabBarIcon: icon('heart', 'heart-outline') }} />
    </Tabs>
  );
}
