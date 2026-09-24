import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/core/design-system';

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>✈️</Text>
      <Text style={styles.title}>Wander List</Text>
      <Text style={styles.subtitle}>Phase 0 skeleton — hello world</Text>
      <Link href="/design-system" style={styles.link}>
        查看 Task 0.4 设计组件预览 →
      </Link>
      <Link href="/dev-check" style={styles.link}>
        Task 1.1 连通性自检 →
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emoji: {
    fontSize: 48,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
  },
  link: {
    marginTop: 16,
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
});
