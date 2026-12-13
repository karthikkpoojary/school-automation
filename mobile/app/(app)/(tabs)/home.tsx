import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import { getDashboardEndpoint } from '../../../src/auth/role-config';
import {
  AppCard,
  AsyncStateView,
  KpiMetricTile,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

export default function RoleDashboardHome() {
  const { session } = useAuth();
  const { palette } = useAppTheme();

  const endpoint = session ? getDashboardEndpoint(session.role) : '/dashboards/student';

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['dashboard', session?.role, session?.institutionId],
    queryFn: () => apiFetch<Record<string, unknown>>(endpoint),
    enabled: Boolean(session),
  });

  if (!session) return null;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      <View style={[styles.banner, { backgroundColor: palette.primary }]}>
        <Text style={styles.bannerInst}>{session.institutionName}</Text>
        <Text style={styles.bannerGreeting}>Welcome, {session.fullName}</Text>
        <StatusBadge label={session.roleName} tone="info" />
      </View>

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        onRetry={refetch}
      >
        {(payload) => <RoleDashboardBody role={session.role} data={payload} />}
      </AsyncStateView>
    </ScrollView>
  );
}

function RoleDashboardBody({ role, data }: { role: string; data: Record<string, unknown> }) {
  const { palette } = useAppTheme();
  const kpis = (data.kpis || (data.activeChild as Record<string, unknown>)?.kpis || {}) as Record<
    string,
    number | string | null
  >;

  const renderMetricGrid = (
    items: Array<{ label: string; value: string | number; tone?: 'accent' | 'primary' | 'warning' | 'danger' }>,
  ) => (
    <View style={styles.kpiGrid}>
      {items.map((item) => (
        <KpiMetricTile
          key={item.label}
          label={item.label}
          value={item.value}
          accentTone={item.tone || 'accent'}
        />
      ))}
    </View>
  );

  switch (role) {
    case 'SUPER_ADMIN':
      return (
        <>
          {renderMetricGrid([
            { label: 'Total Institutions', value: kpis.totalInstitutions ?? 0 },
            { label: 'Active Tenants', value: kpis.activeInstitutions ?? 0, tone: 'primary' },
            { label: 'Pending Approval', value: kpis.pendingInstitutions ?? 0, tone: 'warning' },
            { label: 'Total Students', value: kpis.totalStudents ?? 0 },
          ])}
          <AppCard>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Recent Institutions</Text>
            {((data.recentInstitutions as Array<{ id: string; name: string; status: string; city: string }>) || []).map(
              (inst) => (
                <View key={inst.id} style={styles.listRow}>
                  <Text style={{ color: palette.text, fontWeight: '600', flex: 1 }}>{inst.name}</Text>
                  <StatusBadge label={inst.status} tone={inst.status === 'ACTIVE' ? 'success' : 'warning'} />
                </View>
              ),
            )}
          </AppCard>
        </>
      );

    case 'PRINCIPAL_ADMIN':
      return (
        <>
          {renderMetricGrid([
            { label: 'Active Students', value: kpis.totalStudents ?? 0 },
            { label: 'Faculty Count', value: kpis.totalFaculty ?? 0, tone: 'primary' },
            {
              label: "Today's Attendance",
              value: kpis.todayAttendancePct !== null && kpis.todayAttendancePct !== undefined ? `${kpis.todayAttendancePct}%` : 'Pending',
            },
            { label: 'Pending Admissions', value: kpis.pendingAdmissions ?? 0, tone: 'warning' },
            { label: 'Collected (INR)', value: `₹${kpis.feeCollectedInr ?? 0}` },
            { label: 'Pending Approvals', value: kpis.pendingApprovals ?? 0, tone: 'warning' },
          ])}
        </>
      );

    case 'TEACHER_FACULTY':
      return (
        <>
          {renderMetricGrid([
            { label: 'Assigned Classes', value: kpis.assignedClasses ?? 0 },
            { label: 'Attendance Pending', value: kpis.attendancePendingToday ?? 0, tone: 'warning' },
            { label: 'Pending Leaves', value: kpis.pendingLeaveRequests ?? 0, tone: 'primary' },
          ])}
          <AppCard>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Assigned Classes</Text>
            {((data.allocations as Array<{ allocationId: string; className: string; subjectName: string; attendanceMarkedToday: boolean }>) || []).map(
              (a) => (
                <View key={a.allocationId} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.text, fontWeight: '600' }}>{a.className}</Text>
                    <Text style={{ color: palette.textMuted, fontSize: 12 }}>{a.subjectName}</Text>
                  </View>
                  <StatusBadge
                    label={a.attendanceMarkedToday ? 'Marked' : 'Pending'}
                    tone={a.attendanceMarkedToday ? 'success' : 'warning'}
                  />
                </View>
              ),
            )}
          </AppCard>
        </>
      );

    case 'PARENT': {
      const transport = data.transport as { routeName: string; stopName: string; vehicleRegNo: string } | null;
      return (
        <>
          {renderMetricGrid([
            { label: 'Child Attendance', value: `${kpis.attendancePct ?? 100}%` },
            { label: 'Fee Balance', value: `₹${kpis.outstandingFeesInr ?? 0}`, tone: 'warning' },
            { label: 'Library Books', value: kpis.activeLibraryBooks ?? 0, tone: 'primary' },
          ])}
          {transport ? (
            <AppCard>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Assigned Transport</Text>
              <Text style={{ color: palette.text, fontWeight: '600' }}>{transport.routeName}</Text>
              <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                Stop: {transport.stopName} • Vehicle: {transport.vehicleRegNo}
              </Text>
            </AppCard>
          ) : null}
        </>
      );
    }

    case 'STUDENT':
      return renderMetricGrid([
        { label: 'Attendance', value: `${kpis.attendancePct ?? 100}%` },
        { label: 'Outstanding Fees', value: `₹${kpis.outstandingFeesInr ?? 0}`, tone: 'warning' },
        { label: 'Borrowed Books', value: kpis.activeLibraryBooks ?? 0, tone: 'primary' },
      ]);

    case 'FINANCE_ACCOUNTANT':
      return renderMetricGrid([
        { label: 'Total Collected', value: `₹${kpis.totalCollectedInr ?? 0}` },
        { label: 'Outstanding Dues', value: `₹${kpis.outstandingFeesInr ?? 0}`, tone: 'warning' },
        { label: 'Captured Txns', value: kpis.capturedTransactions ?? 0, tone: 'primary' },
        { label: 'Pending Approvals', value: kpis.pendingFinanceApprovals ?? 0, tone: 'danger' },
      ]);

    case 'HR_ADMIN':
      return renderMetricGrid([
        { label: 'Total Employees', value: kpis.totalEmployees ?? 0 },
        { label: 'Teaching Staff', value: kpis.teachingStaff ?? 0, tone: 'primary' },
        { label: 'Pending Leaves', value: kpis.pendingStaffLeaves ?? 0, tone: 'warning' },
        { label: 'Expiring Contracts', value: kpis.contractsExpiringIn60Days ?? 0, tone: 'danger' },
      ]);

    case 'TRANSPORT_MANAGER':
      return renderMetricGrid([
        { label: 'Active Vehicles', value: kpis.totalVehicles ?? 0 },
        { label: 'Active Routes', value: kpis.totalRoutes ?? 0, tone: 'primary' },
        { label: 'Assigned Students', value: kpis.assignedStudents ?? 0 },
        { label: 'Expiring Docs', value: kpis.expiringVehicleDocs ?? 0, tone: 'danger' },
      ]);

    case 'LIBRARIAN':
      return renderMetricGrid([
        { label: 'Catalog Titles', value: kpis.catalogTitles ?? 0 },
        { label: 'Available Copies', value: kpis.availableCopies ?? 0, tone: 'primary' },
        { label: 'Active Issues', value: kpis.activeIssues ?? 0 },
        { label: 'Overdue Books', value: kpis.overdueBooks ?? 0, tone: 'danger' },
      ]);

    default:
      return null;
  }
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  banner: {
    borderRadius: 16,
    padding: spacing.lg,
    gap: 6,
  },
  bannerInst: { color: '#94A3B8', fontSize: 12, fontWeight: '600', textTransform: 'uppercase' },
  bannerGreeting: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginBottom: 4 },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: spacing.sm },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
});
