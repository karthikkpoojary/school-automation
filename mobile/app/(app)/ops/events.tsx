import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppButton, AppCard, AsyncStateView, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface EventItem {
  id: string;
  title: string;
  description: string;
  eventDate: string;
  venue: string;
  capacity: number;
  _count: { registrations: number };
}

export default function EventsScreen() {
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['events-list'],
    queryFn: () => apiFetch<EventItem[]>('/events'),
  });

  const registerMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/events/${id}/register`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Registered for event.');
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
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

      <Text style={[styles.heading, { color: palette.text }]}>Campus Events</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No upcoming events"
        emptySubtitle="Scheduled school and college events appear here."
        onRetry={refetch}
      >
        {(events) => (
          <View style={{ gap: spacing.sm }}>
            {events.map((ev) => (
              <AppCard key={ev.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{ev.title}</Text>
                  <StatusBadge
                    label={`${ev._count.registrations}/${ev.capacity}`}
                    tone="info"
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {ev.eventDate.slice(0, 10)} • {ev.venue}
                </Text>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>{ev.description}</Text>
                <AppButton
                  title="Register"
                  variant="accent"
                  loading={registerMutation.isPending}
                  onPress={() => registerMutation.mutate(ev.id)}
                />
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
  heading: { fontSize: 20, fontWeight: '800' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
