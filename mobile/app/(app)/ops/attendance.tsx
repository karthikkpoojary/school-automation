import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  KpiMetricTile,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface DailyReport {
  date: string;
  summary: {
    sessionsCount: number;
    totalMarked: number;
    totalPresent: number;
    totalAbsent: number;
    overallPct: number | null;
  };
  bySection: Array<{
    sessionId: string;
    className: string;
    total: number;
    present: number;
    absent: number;
    attendancePct: number;
  }>;
}

interface StudentItem {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  currentSection?: { id: string; name: string } | null;
}

export default function AttendanceScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canMark = Boolean(session?.permissions?.includes('attendance:mark'));
  const [statuses, setStatuses] = useState<Record<string, 'PRESENT' | 'ABSENT' | 'LATE'>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const reportQuery = useQuery({
    queryKey: ['attendance-daily-report'],
    queryFn: () => apiFetch<DailyReport>('/attendance/reports/daily'),
  });

  const studentsQuery = useQuery({
    queryKey: ['attendance-roster'],
    queryFn: () => apiFetch<StudentItem[]>('/students'),
    enabled: canMark,
  });

  const markMutation = useMutation({
    mutationFn: (payload: { sectionBatchId: string; entries: Array<{ studentId: string; status: string }> }) =>
      apiFetch<{ absentCount: number; notificationsQueued: number }>('/attendance/sessions', {
        method: 'POST',
        body: JSON.stringify({
          attendanceDate: new Date().toISOString().slice(0, 10),
          sectionBatchId: payload.sectionBatchId,
          entries: payload.entries,
        }),
      }),
    onSuccess: (res) => {
      setNotice(`Attendance saved. Absent: ${res.absentCount}, Parent alerts queued: ${res.notificationsQueued}.`);
      queryClient.invalidateQueries({ queryKey: ['attendance-daily-report'] });
    },
  });

  const lowAttMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ flaggedCount: number }>('/attendance/low-attendance/notify', {
        method: 'POST',
        body: JSON.stringify({ thresholdPct: 75 }),
      }),
    onSuccess: (res) => setNotice(`Low-attendance scan completed: ${res.flaggedCount} student(s) flagged.`),
  });

  const roster = studentsQuery.data || [];
  const defaultSectionId = roster[0]?.currentSection?.id;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={reportQuery.isRefetching}
          onRefresh={() => { void reportQuery.refetch(); }}
        />
      }
    >
      {notice ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{notice}</Text>
        </AppCard>
      ) : null}

      <AsyncStateView
        isLoading={reportQuery.isLoading}
        isError={reportQuery.isError}
        errorMessage={reportQuery.error instanceof Error ? reportQuery.error.message : undefined}
        data={reportQuery.data}
        onRetry={reportQuery.refetch}
      >
        {(report) => (
          <>
            <View style={styles.kpiGrid}>
              <KpiMetricTile
                label="Today Overall"
                value={report.summary.overallPct !== null ? `${report.summary.overallPct}%` : 'N/A'}
              />
              <KpiMetricTile label="Present" value={report.summary.totalPresent} accentTone="primary" />
              <KpiMetricTile label="Absent" value={report.summary.totalAbsent} accentTone="danger" />
            </View>

            <AppCard style={{ gap: spacing.sm }}>
              <Text style={[styles.heading, { color: palette.text }]}>Daily Section Summary</Text>
              {report.bySection.length === 0 ? (
                <Text style={{ color: palette.textMuted }}>No sessions marked yet today.</Text>
              ) : (
                report.bySection.map((s) => (
                  <View key={s.sessionId} style={styles.between}>
                    <Text style={{ color: palette.text, fontWeight: '600' }}>{s.className}</Text>
                    <StatusBadge label={`${s.present}/${s.total} (${s.attendancePct}%)`} tone="info" />
                  </View>
                ))
              )}
            </AppCard>
          </>
        )}
      </AsyncStateView>

      {canMark && defaultSectionId ? (
        <AppCard style={{ gap: spacing.sm }}>
          <Text style={[styles.heading, { color: palette.text }]}>Quick Roll-Call Marking</Text>
          {roster.map((stu) => {
            const st = statuses[stu.id] || 'PRESENT';
            return (
              <View key={stu.id} style={styles.rollRow}>
                <Text style={{ color: palette.text, flex: 1, fontWeight: '600' }}>
                  {stu.firstName} {stu.lastName}
                </Text>
                <AppButton
                  title={st}
                  variant={st === 'ABSENT' ? 'outline' : 'accent'}
                  onPress={() =>
                    setStatuses((prev) => ({
                      ...prev,
                      [stu.id]: st === 'PRESENT' ? 'ABSENT' : st === 'ABSENT' ? 'LATE' : 'PRESENT',
                    }))
                  }
                />
              </View>
            );
          })}
          <AppButton
            title="Submit Attendance & Alert Parents"
            loading={markMutation.isPending}
            onPress={() =>
              markMutation.mutate({
                sectionBatchId: defaultSectionId,
                entries: roster.map((stu) => ({
                  studentId: stu.id,
                  status: statuses[stu.id] || 'PRESENT',
                })),
              })
            }
          />
          <AppButton
            title="Run Low-Attendance Check (<75%)"
            variant="outline"
            loading={lowAttMutation.isPending}
            onPress={() => lowAttMutation.mutate()}
          />
        </AppCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  heading: { fontSize: 17, fontWeight: '700' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rollRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
