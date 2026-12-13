import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppButton, AppCard } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

export default function SettingsScreen() {
  const { isDark, toggleTheme, palette } = useAppTheme();
  const { logout } = useAuth();
  const router = useRouter();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <AppCard>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.text, fontSize: 16, fontWeight: '700' }}>
              Dark Theme
            </Text>
            <Text style={{ color: palette.textMuted, fontSize: 12 }}>
              Toggle between light and dark surface palettes
            </Text>
          </View>
          <Switch value={isDark} onValueChange={toggleTheme} />
        </View>
      </AppCard>

      <AppButton
        title="Sign Out"
        variant="primary"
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
