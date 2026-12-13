import React, { useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { ApiError, apiFetch } from '../../src/api/client';
import { LoginFormValues, loginSchema } from '../../src/api/schemas';
import { useAuth, UserSession } from '../../src/auth/AuthContext';
import { AppButton, AppCard, FormField, StatusBadge } from '../../src/components/ui/Primitives';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { spacing } from '../../src/theme/tokens';

export default function LoginScreen() {
  const { palette } = useAppTheme();
  const { selectedInstitution, establishSession } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<{
        mfaRequired: boolean;
        mfaTicket?: string;
        accessToken?: string;
        refreshToken?: string;
        session?: UserSession;
      }>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          ...values,
          institutionCode: selectedInstitution?.code,
        }),
      });

      if (res.mfaRequired && res.mfaTicket) {
        router.push({ pathname: '/(auth)/otp-verify', params: { mfaTicket: res.mfaTicket } });
        return;
      }

      if (res.accessToken && res.refreshToken && res.session) {
        await establishSession({
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
          session: res.session,
        });
        router.replace('/(app)/(tabs)/home');
      }
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <StatusBadge
          label={selectedInstitution ? selectedInstitution.name : 'Platform Administration'}
          tone="info"
        />
        <Text style={[styles.title, { color: palette.text }]}>Sign in to your campus</Text>
        <Text style={[styles.subtitle, { color: palette.textMuted }]}>
          Role-aware access for Principals, Faculty, Students, Parents & Operations.
        </Text>

        <AppCard>
          {serverError ? (
            <View style={[styles.errorBox, { backgroundColor: palette.dangerSoft }]}>
              <Text style={{ color: palette.danger, fontSize: 13 }}>{serverError}</Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="identifier"
            render={({ field: { onChange, value } }) => (
              <FormField
                label="Email or Mobile"
                value={value}
                onChangeText={onChange}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="principal@vidyabharati.edu.in"
                error={errors.identifier?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, value } }) => (
              <FormField
                label="Password"
                value={value}
                onChangeText={onChange}
                secureTextEntry
                placeholder="Enter password"
                error={errors.password?.message}
              />
            )}
          />

          <AppButton
            title="Sign In"
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
          />
        </AppCard>

        <View style={styles.actions}>
          <AppButton
            title="Sign in with OTP"
            variant="outline"
            onPress={() => router.push('/(auth)/otp-verify')}
          />
          {selectedInstitution ? (
            <AppButton
              title="Parent / Student Registration"
              variant="outline"
              onPress={() => router.push('/(auth)/register')}
            />
          ) : null}
          <AppButton
            title="Forgot Password"
            variant="outline"
            onPress={() => router.push('/(auth)/forgot-password')}
          />
          <AppButton
            title="Change Institution"
            variant="outline"
            onPress={() => router.replace('/(auth)/institution-select')}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 26, fontWeight: '800', marginTop: spacing.xs },
  subtitle: { fontSize: 14, marginBottom: spacing.sm },
  errorBox: { padding: spacing.md, borderRadius: 8, marginBottom: spacing.md },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
