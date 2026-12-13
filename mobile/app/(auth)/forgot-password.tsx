import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ApiError, apiFetch } from '../../src/api/client';
import { AppButton, AppCard, FormField } from '../../src/components/ui/Primitives';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { spacing } from '../../src/theme/tokens';

export default function ForgotPasswordScreen() {
  const { palette } = useAppTheme();
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRequest = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      await apiFetch('/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier, purpose: 'PASSWORD_RESET' }),
      });
      setStatusMsg('If an account exists, a verification code has been dispatched.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <View style={styles.container}>
        <Text style={[styles.title, { color: palette.text }]}>Reset Password</Text>
        <AppCard>
          {statusMsg ? <Text style={{ color: palette.success, marginBottom: 8 }}>{statusMsg}</Text> : null}
          {errorMsg ? <Text style={{ color: palette.danger, marginBottom: 8 }}>{errorMsg}</Text> : null}
          <FormField
            label="Registered Email or Mobile"
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
          />
          <AppButton title="Send Reset Code" onPress={handleRequest} loading={loading} />
        </AppCard>
        <AppButton title="Back to Login" variant="outline" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 24, fontWeight: '800' },
});
