import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface CertRequest {
  id: string;
  certificateType: string;
  purpose: string;
  status: string;
  clearances: Record<string, boolean>;
  issuedCertificateId?: string | null;
}

export default function CertificatesScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canIssue = Boolean(session?.permissions?.includes('certificates:issue'));

  const [certType, setCertType] = useState<'BONAFIDE' | 'STUDY' | 'NO_DUES'>('BONAFIDE');
  const [purpose, setPurpose] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['certificate-requests'],
    queryFn: () => apiFetch<CertRequest[]>('/certificates/requests'),
  });

  const submitReq = useMutation({
    mutationFn: () =>
      apiFetch('/certificates/requests', {
        method: 'POST',
        body: JSON.stringify({ certificateType: certType, purpose }),
      }),
    onSuccess: () => {
      setPurpose('');
      setNotice(`${certType} certificate request submitted.`);
      queryClient.invalidateQueries({ queryKey: ['certificate-requests'] });
    },
  });

  const issueCert = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ serialNumber: string }>(`/certificates/requests/${id}/issue`, { method: 'POST' }),
    onSuccess: (res) => {
      setNotice(`Issued certificate ${res.serialNumber} with signed QR token.`);
      queryClient.invalidateQueries({ queryKey: ['certificate-requests'] });
    },
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      {notice ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{notice}</Text>
        </AppCard>
      ) : null}

      <AppCard style={{ gap: spacing.sm }}>
        <Text style={[styles.heading, { color: palette.text }]}>Request Certificate</Text>
        <View style={styles.row}>
          {(['BONAFIDE', 'STUDY', 'NO_DUES'] as const).map((t) => (
            <AppButton
              key={t}
              title={t.replace('_', ' ')}
              variant={certType === t ? 'primary' : 'outline'}
              onPress={() => setCertType(t)}
            />
          ))}
        </View>
        <FormField label="Purpose" value={purpose} onChangeText={setPurpose} placeholder="Passport / Scholarship / Exit" />
        <AppButton title="Submit Request" loading={submitReq.isPending} onPress={() => submitReq.mutate()} />
      </AppCard>

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No certificate requests"
        emptySubtitle="Submitted Bonafide, Study, Experience & No-Dues requests appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((req) => (
              <AppCard key={req.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {req.certificateType.replace('_', ' ')}
                  </Text>
                  <StatusBadge
                    label={req.status}
                    tone={req.status === 'ISSUED' ? 'success' : 'warning'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>{req.purpose}</Text>
                {canIssue && req.status !== 'ISSUED' ? (
                  <AppButton
                    title="Approve & Issue PDF"
                    variant="accent"
                    loading={issueCert.isPending}
                    onPress={() => issueCert.mutate(req.id)}
                  />
                ) : null}
              </AppCard>
            ))}
          </View>
        )}
      </AsyncStateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
