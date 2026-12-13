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

interface Enquiry {
  id: string;
  enquiryNo: string;
  applicantName: string;
  parentName: string;
  parentPhone: string;
  targetProgramName: string;
  stage: string;
}

export default function AdmissionsScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canManage = Boolean(session?.permissions?.includes('admissions:manage'));

  const [applicantName, setApplicantName] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('+91');
  const [targetProgramName, setTargetProgramName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['admissions-enquiries'],
    queryFn: () => apiFetch<Enquiry[]>('/admissions/enquiries'),
  });

  const createEnquiry = useMutation({
    mutationFn: () =>
      apiFetch<Enquiry>('/admissions/enquiries', {
        method: 'POST',
        body: JSON.stringify({ applicantName, parentName, parentPhone, targetProgramName }),
      }),
    onSuccess: (created) => {
      setApplicantName('');
      setParentName('');
      setParentPhone('+91');
      setTargetProgramName('');
      setFeedback(`Enquiry ${created.enquiryNo} saved & acknowledgement queued.`);
      queryClient.invalidateQueries({ queryKey: ['admissions-enquiries'] });
    },
  });

  const runFollowups = useMutation({
    mutationFn: () =>
      apiFetch<{ dueCount: number; remindersQueued: number }>(
        '/admissions/enquiries/followup-reminders/run',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setFeedback(`Queued ${res.remindersQueued} follow-up reminder(s).`);
    },
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      {feedback ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{feedback}</Text>
        </AppCard>
      ) : null}

      {canManage ? (
        <AppCard style={{ gap: spacing.xs }}>
          <Text style={[styles.heading, { color: palette.text }]}>New Admission Enquiry</Text>
          <FormField label="Applicant Name" value={applicantName} onChangeText={setApplicantName} />
          <FormField label="Parent / Guardian Name" value={parentName} onChangeText={setParentName} />
          <FormField label="Parent Phone" value={parentPhone} onChangeText={setParentPhone} />
          <FormField label="Target Grade / Program" value={targetProgramName} onChangeText={setTargetProgramName} />
          <View style={styles.row}>
            <AppButton
              title="Capture Enquiry"
              loading={createEnquiry.isPending}
              onPress={() => createEnquiry.mutate()}
            />
            <AppButton
              title="Send Follow-up Reminders"
              variant="outline"
              loading={runFollowups.isPending}
              onPress={() => runFollowups.mutate()}
            />
          </View>
        </AppCard>
      ) : null}

      <Text style={[styles.heading, { color: palette.text }]}>Enquiries Pipeline</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No enquiries yet"
        emptySubtitle="Captured admission enquiries will appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((enq) => (
              <AppCard key={enq.id} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {enq.applicantName} ({enq.enquiryNo})
                  </Text>
                  <StatusBadge label={enq.stage} tone="info" />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  Parent: {enq.parentName} ({enq.parentPhone}) • {enq.targetProgramName}
                </Text>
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
  heading: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  row: { gap: spacing.sm, marginTop: spacing.xs },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
