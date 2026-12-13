import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppCard, AsyncStateView, KpiMetricTile } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface DailyAdminReport {
  date: string;
  attendance: { marked: number; present: number; absent: number };
  finance: { paymentsCount: number; collectedInr: number };
  admissions: { newEnquiriesToday: number };
  pendingQueues: {
    pendingLeaves: number;
    pendingApprovals: number;
    openMaintenanceTickets: number;
  };
}

export default function AdminReportsScreen() {
  const { palette } = useAppTheme();

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['daily-admin-report'],
    queryFn: () => apiFetch<DailyAdminReport>('/admin/reports/daily'),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Daily Administrative Report</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        onRetry={refetch}
      >
        {(report) => (
          <>
            <View style={styles.kpiGrid}>
              <KpiMetricTile label="Attendance Present" value={report.attendance.present} />
              <KpiMetricTile label="Attendance Absent" value={report.attendance.absent} accentTone="danger" />
              <KpiMetricTile label="Collected Today" value={`₹${report.finance.collectedInr}`} accentTone="primary" />
              <KpiMetricTile label="New Enquiries" value={report.admissions.newEnquiriesToday} />
            </View>
            <AppCard style={{ gap: 6 }}>
              <Text style={{ color: palette.text, fontWeight: '700' }}>Operational Queues</Text>
              <Text style={{ color: palette.textMuted }}>
                Pending Leaves: {report.pendingQueues.pendingLeaves}
              </Text>
              <Text style={{ color: palette.textMuted }}>
                Pending Approvals: {report.pendingQueues.pendingApprovals}
              </Text>
              <Text style={{ color: palette.textMuted }}>
                Open Maintenance Tickets: {report.pendingQueues.openMaintenanceTickets}
              </Text>
            </AppCard>
          </>
        )}
      </AsyncStateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 20, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
