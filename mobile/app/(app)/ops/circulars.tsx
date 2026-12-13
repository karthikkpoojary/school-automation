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

interface CircularItem {
  id: string;
  title: string;
  body: string;
  audienceRoles: string[];
  publishedAt?: string | null;
}

export default function CircularsScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canPublish = Boolean(session?.permissions?.includes('communication:publish'));

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['circulars-list'],
    queryFn: () => apiFetch<CircularItem[]>('/communication/circulars'),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ recipientsNotified: number }>('/communication/circulars', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          audienceRoles: ['STUDENT', 'PARENT', 'TEACHER_FACULTY'],
        }),
      }),
    onSuccess: (res) => {
      setTitle('');
      setBody('');
      setNotice(`Circular published to ${res.recipientsNotified} user(s).`);
      queryClient.invalidateQueries({ queryKey: ['circulars-list'] });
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

      {canPublish ? (
        <AppCard style={{ gap: spacing.xs }}>
          <Text style={[styles.heading, { color: palette.text }]}>Publish Circular</Text>
          <FormField label="Circular Title" value={title} onChangeText={setTitle} />
          <FormField label="Message" value={body} onChangeText={setBody} multiline />
          <AppButton title="Distribute Circular" loading={publishMutation.isPending} onPress={() => publishMutation.mutate()} />
        </AppCard>
      ) : null}

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No circulars yet"
        emptySubtitle="Official notices and announcements appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((c) => (
              <AppCard key={c.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{c.title}</Text>
                  <StatusBadge label="CIRCULAR" tone="info" />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>{c.body}</Text>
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
