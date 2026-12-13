import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface GrievanceDashboardResponse {
  visibleCount: number;
  sensitiveRedactedCount: number;
  items: Array<{
    id: string;
    category: string;
    isSensitive: boolean;
    subject: string;
    status: string;
  }>;
}

export default function GrievancesScreen() {
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['grievances-dashboard'],
    queryFn: () => apiFetch<GrievanceDashboardResponse>('/l2/ops/grievances/dashboard'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ category: string; isSensitive: boolean }>('/l2/ops/grievances', {
        method: 'POST',
        body: JSON.stringify({ subject, description }),
      }),
    onSuccess: (res) => {
      setSubject('');
      setDescription('');
      setNotice(`Grievance logged under ${res.category}${res.isSensitive ? ' (Restricted Confidential Scope)' : ''}.`);
      queryClient.invalidateQueries({ queryKey: ['grievances-dashboard'] });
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

      <AppCard style={{ gap: spacing.xs }}>
        <Text style={[styles.heading, { color: palette.text }]}>Submit Grievance</Text>
        <FormField label="Subject" value={subject} onChangeText={setSubject} />
        <FormField label="Description" value={description} onChangeText={setDescription} multiline />
        <AppButton title="Submit Confidentially" loading={submitMutation.isPending} onPress={() => submitMutation.mutate()} />
      </AppCard>

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.items.length === 0}
        emptyTitle="No grievances in your scope"
        emptySubtitle="Submitted and assigned grievances appear here."
        onRetry={refetch}
      >
        {(res) => (
          <View style={{ gap: spacing.sm }}>
            {res.sensitiveRedactedCount > 0 ? (
              <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                {res.sensitiveRedactedCount} restricted sensitive record(s) masked by ABAC policy.
              </Text>
            ) : null}
            {res.items.map((g) => (
              <AppCard key={g.id} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{g.subject}</Text>
                  <StatusBadge label={g.category} tone={g.isSensitive ? 'danger' : 'info'} />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 12 }}>Status: {g.status}</Text>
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
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
