import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppButton, AppCard, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

const CONSENT_PURPOSES = [
  { key: 'WHATSAPP_COMMS', label: 'WhatsApp Institutional Updates' },
  { key: 'TRANSPORT_GPS', label: 'Transport Safety GPS Notifications' },
  { key: 'VOICE_RECORDING', label: 'Voice AI Assistant Call Recording' },
] as const;

export default function ProfileScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();

  const { data: consents } = useQuery({
    queryKey: ['privacy-consents'],
    queryFn: () =>
      apiFetch<Array<{ id: string; purpose: string; status: string }>>('/privacy/consents'),
    enabled: Boolean(session?.institutionId),
  });

  const toggleConsent = useMutation({
    mutationFn: (vars: { purpose: string; status: 'GRANTED' | 'WITHDRAWN' }) =>
      apiFetch('/privacy/consents', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['privacy-consents'] }),
  });

  const latestByPurpose = new Map<string, string>();
  (consents || []).forEach((c) => {
    if (!latestByPurpose.has(c.purpose)) latestByPurpose.set(c.purpose, c.status);
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <AppCard style={{ gap: 6 }}>
        <Text style={{ color: palette.text, fontSize: 18, fontWeight: '700' }}>
          {session?.fullName}
        </Text>
        <Text style={{ color: palette.textMuted, fontSize: 13 }}>
          Role: {session?.roleName}
        </Text>
        <Text style={{ color: palette.textMuted, fontSize: 13 }}>
          Institution: {session?.institutionName}
        </Text>
      </AppCard>

      {session?.institutionId ? (
        <AppCard style={{ gap: spacing.md }}>
          <Text style={{ color: palette.text, fontSize: 16, fontWeight: '700' }}>
            DPDP Privacy & Consent Controls
          </Text>
          {CONSENT_PURPOSES.map((p) => {
            const current = latestByPurpose.get(p.key) || 'NOT_SET';
            const granted = current === 'GRANTED';
            return (
              <View key={p.key} style={styles.consentRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.text, fontWeight: '600' }}>{p.label}</Text>
                  <StatusBadge label={current} tone={granted ? 'success' : 'warning'} />
                </View>
                <AppButton
                  title={granted ? 'Withdraw' : 'Grant'}
                  variant={granted ? 'outline' : 'accent'}
                  onPress={() =>
                    toggleConsent.mutate({
                      purpose: p.key,
                      status: granted ? 'WITHDRAWN' : 'GRANTED',
                    })
                  }
                />
              </View>
            );
          })}
        </AppCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
