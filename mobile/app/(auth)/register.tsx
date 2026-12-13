import React, { useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { ApiError, apiFetch } from '../../src/api/client';
import { RegisterFormValues, registerSchema } from '../../src/api/schemas';
import { useAuth, UserSession } from '../../src/auth/AuthContext';
import { AppButton, AppCard, FormField } from '../../src/components/ui/Primitives';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { spacing } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const { palette } = useAppTheme();
  const { selectedInstitution, establishSession } = useAuth();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', phoneE164: '+91', password: '', role: 'PARENT' },
  });

  const activeRole = watch('role');

  const onSubmit = async (values: RegisterFormValues) => {
    setErrorMsg(null);
    if (!selectedInstitution) {
      setErrorMsg('Please select your institution first');
      return;
    }
    try {
      const res = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        session: UserSession;
      }>('/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ ...values, institutionCode: selectedInstitution.code }),
      });
      await establishSession(res);
      router.replace('/(app)/(tabs)/home');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Registration failed');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.title, { color: palette.text }]}>Create Account</Text>
        <Text style={[styles.sub, { color: palette.textMuted }]}>
          {selectedInstitution?.name || 'Select institution'}
        </Text>

        <AppCard>
          {errorMsg ? <Text style={{ color: palette.danger, marginBottom: 12 }}>{errorMsg}</Text> : null}

          <View style={styles.roleSwitch}>
            <AppButton
              title="Parent"
              variant={activeRole === 'PARENT' ? 'primary' : 'outline'}
              onPress={() => setValue('role', 'PARENT')}
            />
            <AppButton
              title="Student"
              variant={activeRole === 'STUDENT' ? 'primary' : 'outline'}
              onPress={() => setValue('role', 'STUDENT')}
            />
          </View>

          <Controller
            control={control}
            name="fullName"
            render={({ field: { onChange, value } }) => (
              <FormField
                label="Full Name"
                value={value}
                onChangeText={onChange}
                error={errors.fullName?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, value } }) => (
              <FormField
                label="Email"
                value={value}
                onChangeText={onChange}
                autoCapitalize="none"
                error={errors.email?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="phoneE164"
            render={({ field: { onChange, value } }) => (
              <FormField
                label="Mobile Number"
                value={value}
                onChangeText={onChange}
                error={errors.phoneE164?.message}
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
                error={errors.password?.message}
              />
            )}
          />

          <AppButton title="Register" onPress={handleSubmit(onSubmit)} loading={isSubmitting} />
        </AppCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 24, fontWeight: '800' },
  sub: { fontSize: 14 },
  roleSwitch: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
});
