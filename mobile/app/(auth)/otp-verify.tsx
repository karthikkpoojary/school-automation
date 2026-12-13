import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ApiError, apiFetch } from '../../src/api/client';
import { useAuth, UserSession } from '../../src/auth/AuthContext';
import { AppButton, AppCard, FormField } from '../../src/components/ui/Primitives';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { spacing } from '../../src/theme/tokens';

export default function OtpVerifyScreen() {
  const { palette } = useAppTheme();
  const { mfaTicket } = useLocalSearchParams<{ mfaTicket?: string }>();
  const { selectedInstitution, establishSession } = useAuth();
  const router = useRouter();

  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(Boolean(mfaTicket));
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const requestOtp = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ devOtpPreview?: string }>('/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier, purpose: 'LOGIN' }),
      });
      setOtpRequested(true);
      setInfoMsg(
        res.devOtpPreview
          ? `OTP sent (dev preview: ${res.devOtpPreview})`
          : 'OTP sent to your registered contact',
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to send OTP');
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const endpoint = mfaTicket ? '/auth/mfa/verify' : '/auth/otp/verify';
      const body = mfaTicket
        ? { mfaTicket, code }
        : { identifier, otp: code, institutionCode: selectedInstitution?.code };
      const res = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        session: UserSession;
      }>(endpoint, { method: 'POST', skipAuth: true, body: JSON.stringify(body) });
      await establishSession(res);
      router.replace('/(app)/(tabs)/home');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <View style={styles.container}>
        <Text style={[styles.title, { color: palette.text }]}>
          {mfaTicket ? 'MFA Verification' : 'OTP Sign-In'}
        </Text>
        <AppCard>
          {infoMsg ? <Text style={{ color: palette.accent, marginBottom: 8 }}>{infoMsg}</Text> : null}
          {errorMsg ? <Text style={{ color: palette.danger, marginBottom: 8 }}>{errorMsg}</Text> : null}

          {!mfaTicket ? (
            <FormField
              label="Registered Email or Mobile"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
            />
          ) : null}

          {otpRequested ? (
            <>
              <FormField
                label="6-Digit Code"
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                maxLength={6}
              />
              <AppButton title="Verify & Continue" onPress={verifyCode} loading={busy} />
            </>
          ) : (
            <AppButton title="Send OTP" onPress={requestOtp} loading={busy} />
          )}
        </AppCard>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 24, fontWeight: '800' },
});
