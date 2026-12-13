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

interface LeaveItem {
  id: string;
  applicantType: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
}

export default function LeaveScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canApply = Boolean(session?.permissions?.includes('leave:apply'));
  const canApprove = Boolean(session?.permissions?.includes('leave:approve'));

  const [leaveType, setLeaveType] = useState('SICK');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['leave-applications'],
    queryFn: () => apiFetch<LeaveItem[]>('/leave/applications'),
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/leave/applications', {
        method: 'POST',
        body: JSON.stringify({ leaveType, startDate, endDate, reason }),
      }),
    onSuccess: () => {
      setReason('');
      setNotice('Leave application submitted.');
      queryClient.invalidateQueries({ queryKey: ['leave-applications'] });
    },
  });

  const decideMutation = useMutation({
    mutationFn: (vars: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/leave/applications/${vars.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision: vars.decision }),
      }),
    onSuccess: () => {
      setNotice('Leave decision recorded and notification dispatched.');
      queryClient.invalidateQueries({ queryKey: ['leave-applications'] });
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

      {canApply ? (
        <AppCard style={{ gap: spacing.xs }}>
          <Text style={[styles.heading, { color: palette.text }]}>Apply for Leave</Text>
          <FormField label="Leave Type (SICK / CASUAL)" value={leaveType} onChangeText={setLeaveType} />
          <FormField label="Start Date (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} />
          <FormField label="End Date (YYYY-MM-DD)" value={endDate} onChangeText={setEndDate} />
          <FormField label="Reason" value={reason} onChangeText={setReason} />
          <AppButton title="Submit Leave" loading={applyMutation.isPending} onPress={() => applyMutation.mutate()} />
        </AppCard>
      ) : null}

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No leave records"
        emptySubtitle="Submitted and pending leave applications appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((item) => (
              <AppCard key={item.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {item.applicantType} • {item.leaveType}
                  </Text>
                  <StatusBadge
                    label={item.status}
                    tone={item.status === 'APPROVED' ? 'success' : item.status === 'REJECTED' ? 'danger' : 'warning'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {item.startDate.slice(0, 10)} to {item.endDate.slice(0, 10)} — {item.reason}
                </Text>
                {canApprove && item.status === 'PENDING' ? (
                  <View style={styles.row}>
                    <AppButton
                      title="Approve"
                      variant="accent"
                      onPress={() => decideMutation.mutate({ id: item.id, decision: 'APPROVED' })}
                    />
                    <AppButton
                      title="Reject"
                      variant="outline"
                      onPress={() => decideMutation.mutate({ id: item.id, decision: 'REJECTED' })}
                    />
                  </View>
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
  row: { flexDirection: 'row', gap: spacing.sm },
});
