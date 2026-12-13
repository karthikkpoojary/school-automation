import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface WorkflowTaskItem {
  id: string;
  stageNo: number;
  assignedRole: string;
  status: string;
  createdAt: string;
  workflowInstance: {
    entityType: string;
    definition: { workflowKey: string };
  };
}

export default function WorkflowsScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();

  const canApprove = Boolean(session?.permissions?.includes('workflows:approve'));

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['workflows-inbox', session?.role, session?.institutionId],
    queryFn: () => apiFetch<WorkflowTaskItem[]>('/workflows/inbox'),
    enabled: Boolean(session && canApprove),
  });

  const decisionMutation = useMutation({
    mutationFn: (vars: { taskId: string; decision: 'APPROVE' | 'REJECT' }) =>
      apiFetch(`/workflows/tasks/${vars.taskId}/act`, {
        method: 'POST',
        body: JSON.stringify({ decision: vars.decision }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows-inbox'] });
    },
  });

  if (!canApprove) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: palette.background }}
        contentContainerStyle={styles.container}
      >
        <AppCard style={{ gap: 8 }}>
          <Text style={[styles.title, { color: palette.text }]}>My Requests & Approvals</Text>
          <Text style={{ color: palette.textMuted, fontSize: 14 }}>
            Leave applications, certificate requests, and grievances submitted from your account will appear here with real-time stage tracking.
          </Text>
        </AppCard>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      <Text style={[styles.title, { color: palette.text }]}>Approval Inbox</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="Inbox Clear"
        emptySubtitle="No pending approval tasks for your role right now."
        onRetry={refetch}
      >
        {(tasks) => (
          <View style={{ gap: spacing.md }}>
            {tasks.map((task) => (
              <AppCard key={task.id} style={{ gap: spacing.sm }}>
                <View style={styles.row}>
                  <Text style={{ color: palette.text, fontWeight: '700', fontSize: 15 }}>
                    {task.workflowInstance.definition.workflowKey} • Stage {task.stageNo}
                  </Text>
                  <StatusBadge label={task.status} tone="warning" />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                  Entity: {task.workflowInstance.entityType}
                </Text>
                <View style={styles.actionsRow}>
                  <AppButton
                    title="Approve"
                    variant="accent"
                    loading={decisionMutation.isPending}
                    onPress={() => decisionMutation.mutate({ taskId: task.id, decision: 'APPROVE' })}
                  />
                  <AppButton
                    title="Reject"
                    variant="outline"
                    loading={decisionMutation.isPending}
                    onPress={() => decisionMutation.mutate({ taskId: task.id, decision: 'REJECT' })}
                  />
                </View>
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
  title: { fontSize: 22, fontWeight: '800' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
});
