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

interface Ticket {
  id: string;
  title: string;
  location: string;
  category: string;
  priority: string;
  status: string;
}

export default function MaintenanceScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canManage = Boolean(session?.permissions?.includes('maintenance:manage'));

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('ELECTRICAL');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['maintenance-tickets'],
    queryFn: () => apiFetch<Ticket[]>('/maintenance/tickets'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/maintenance/tickets', {
        method: 'POST',
        body: JSON.stringify({ title, description, location, category, priority: 'HIGH' }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setLocation('');
      setNotice('Maintenance complaint logged.');
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/maintenance/tickets/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED' }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] }),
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
        <Text style={[styles.heading, { color: palette.text }]}>Register Maintenance Issue</Text>
        <FormField label="Issue Title" value={title} onChangeText={setTitle} />
        <FormField label="Location / Room" value={location} onChangeText={setLocation} />
        <FormField label="Category" value={category} onChangeText={setCategory} />
        <FormField label="Description" value={description} onChangeText={setDescription} multiline />
        <AppButton title="Submit Ticket" loading={createMutation.isPending} onPress={() => createMutation.mutate()} />
      </AppCard>

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No open complaints"
        emptySubtitle="Registered maintenance issues appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((t) => (
              <AppCard key={t.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{t.title}</Text>
                  <StatusBadge
                    label={t.status}
                    tone={t.status === 'RESOLVED' || t.status === 'CLOSED' ? 'success' : 'warning'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {t.location} • {t.category} ({t.priority})
                </Text>
                {canManage && t.status !== 'RESOLVED' ? (
                  <AppButton title="Mark Resolved" variant="accent" onPress={() => resolveMutation.mutate(t.id)} />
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
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
