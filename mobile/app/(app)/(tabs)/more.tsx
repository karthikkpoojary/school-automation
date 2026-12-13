import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppButton, AppCard } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

export default function MoreScreen() {
  const { session, logout } = useAuth();
  const { palette } = useAppTheme();
  const router = useRouter();

  const items = [
    { label: 'Notifications Inbox', path: '/(app)/common/notifications' },
    { label: 'Profile & DPDP Privacy Consents', path: '/(app)/common/profile' },
    { label: 'App & Theme Settings', path: '/(app)/common/settings' },
  ] as const;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <AppCard>
        <Text style={{ color: palette.text, fontSize: 17, fontWeight: '700' }}>
          {session?.fullName}
        </Text>
        <Text style={{ color: palette.textMuted, fontSize: 13, marginTop: 4 }}>
          {session?.roleName} • {session?.institutionName}
        </Text>
      </AppCard>

      {items.map((item) => (
        <Pressable key={item.path} onPress={() => router.push(item.path)}>
          <AppCard>
            <Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
              {item.label}
            </Text>
          </AppCard>
        </Pressable>
      ))}

      <AppButton
        title="Sign Out"
        variant="outline"
        onPress={async () => {
          await logout();
          router.replace('/(auth)/institution-select');
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
});
