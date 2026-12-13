import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  status: string;
  eventType: string;
  createdAt: string;
}

export default function NotificationsScreen() {
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['notifications-inbox'],
    queryFn: () => apiFetch<NotificationItem[]>('/notifications'),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications-inbox'] }),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No notifications"
        emptySubtitle="Alerts for attendance, fees, circulars and approvals appear here."
        onRetry={refetch}
      >
        {(items) => (
          <View style={{ gap: spacing.md }}>
            {items.map((item) => (
              <AppCard key={item.id} style={{ gap: 6 }}>
                <View style={styles.row}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{item.title}</Text>
                  <StatusBadge
                    label={item.status}
                    tone={item.status === 'READ' ? 'info' : 'warning'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>{item.body}</Text>
                {item.status !== 'READ' ? (
                  <AppButton
                    title="Mark Read"
                    variant="outline"
                    onPress={() => markReadMutation.mutate(item.id)}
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
