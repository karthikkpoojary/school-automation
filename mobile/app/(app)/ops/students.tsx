import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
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

interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  status: string;
  currentProgramClass?: { name: string } | null;
  currentSection?: { name: string } | null;
}

export default function StudentsScreen() {
  const { palette } = useAppTheme();
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [proposedRoll, setProposedRoll] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['students-list', q],
    queryFn: () => apiFetch<StudentRow[]>(`/students${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });

  const submitUpdate = useMutation({
    mutationFn: () =>
      apiFetch(`/students/${selectedId}/update-requests`, {
        method: 'POST',
        body: JSON.stringify({
          proposedChanges: { rollNumber: proposedRoll },
          reason,
        }),
      }),
    onSuccess: () => {
      setSelectedId(null);
      setReason('');
      setProposedRoll('');
      setMsg('Profile update request submitted for administrative review.');
    },
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      {msg ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{msg}</Text>
        </AppCard>
      ) : null}

      <FormField
        label="Search Students"
        value={q}
        onChangeText={setQ}
        placeholder="Name or Admission No..."
      />

      {selectedId ? (
        <AppCard style={{ gap: spacing.xs }}>
          <Text style={{ color: palette.text, fontWeight: '700' }}>Request Profile Update</Text>
          <FormField label="New Roll Number" value={proposedRoll} onChangeText={setProposedRoll} />
          <FormField label="Reason" value={reason} onChangeText={setReason} />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <AppButton
              title="Submit Update"
              loading={submitUpdate.isPending}
              onPress={() => submitUpdate.mutate()}
            />
            <AppButton title="Cancel" variant="outline" onPress={() => setSelectedId(null)} />
          </View>
        </AppCard>
      ) : null}

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No student records visible"
        emptySubtitle="Only records authorised for your role and section are shown."
        onRetry={refetch}
      >
        {(students) => (
          <View style={{ gap: spacing.sm }}>
            {students.map((stu) => (
              <AppCard key={stu.id} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {stu.firstName} {stu.lastName}
                  </Text>
                  <StatusBadge label={stu.status} tone="success" />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  ID: {stu.admissionNumber} • {stu.currentProgramClass?.name || '-'}{' '}
                  {stu.currentSection?.name ? `(${stu.currentSection.name})` : ''}
                </Text>
                <AppButton
                  title="Request Info Update"
                  variant="outline"
                  onPress={() => setSelectedId(stu.id)}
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
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
