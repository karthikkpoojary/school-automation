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

interface Visitor {
  id: string;
  badgeNumber: string;
  visitorName: string;
  purpose: string;
  checkedOutAt?: string | null;
}

export default function FrontOfficeScreen() {
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();
  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('+91');
  const [purpose, setPurpose] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['front-office-visitors'],
    queryFn: () => apiFetch<Visitor[]>('/front-office/visitors'),
  });

  const checkInMutation = useMutation({
    mutationFn: () =>
      apiFetch<Visitor>('/front-office/visitors', {
        method: 'POST',
        body: JSON.stringify({ visitorName, visitorPhone, purpose }),
      }),
    onSuccess: (v) => {
      setVisitorName('');
      setVisitorPhone('+91');
      setPurpose('');
      setNotice(`Visitor pass ${v.badgeNumber} issued.`);
      queryClient.invalidateQueries({ queryKey: ['front-office-visitors'] });
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/front-office/visitors/${id}/checkout`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['front-office-visitors'] }),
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
        <Text style={[styles.heading, { color: palette.text }]}>Visitor Check-In</Text>
        <FormField label="Visitor Name" value={visitorName} onChangeText={setVisitorName} />
        <FormField label="Mobile" value={visitorPhone} onChangeText={setVisitorPhone} />
        <FormField label="Purpose" value={purpose} onChangeText={setPurpose} />
        <AppButton title="Register Visitor" loading={checkInMutation.isPending} onPress={() => checkInMutation.mutate()} />
      </AppCard>

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No visitors logged today"
        emptySubtitle="Checked-in visitors appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((v) => (
              <AppCard key={v.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {v.visitorName} ({v.badgeNumber})
                  </Text>
                  <StatusBadge label={v.checkedOutAt ? 'OUT' : 'ON CAMPUS'} tone={v.checkedOutAt ? 'info' : 'success'} />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>{v.purpose}</Text>
                {!v.checkedOutAt ? (
                  <AppButton title="Check Out" variant="outline" onPress={() => checkoutMutation.mutate(v.id)} />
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
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
