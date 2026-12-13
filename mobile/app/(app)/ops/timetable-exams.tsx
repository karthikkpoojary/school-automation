import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppButton, AppCard, FormField, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

export default function TimetableExamsScreen() {
  const { palette } = useAppTheme();
  const [name, setName] = useState('Term 2 Master Timetable');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);

  const generateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; status: string; slots: unknown[] }>('/l2/academics/timetable/generate', {
        method: 'POST',
        body: JSON.stringify({ name, daysPerWeek: 5, periodsPerDay: 6 }),
      }),
    onSuccess: (res) => {
      setDraftId(res.id);
      setResultMsg(`Generated draft timetable with ${res.slots.length} clash-free slot(s).`);
    },
    onError: (err) => setResultMsg(err instanceof Error ? err.message : 'Unable to generate timetable'),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/l2/academics/timetable/${draftId}/publish`, { method: 'POST' }),
    onSuccess: () => setResultMsg('Timetable published and notifications queued!'),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <AppCard style={{ gap: spacing.sm }}>
        <StatusBadge label="OR-Tools CP-SAT" tone="info" />
        <Text style={[styles.heading, { color: palette.text }]}>Timetable & Exam Operations</Text>
        <FormField label="Schedule Name" value={name} onChangeText={setName} />
        <AppButton
          title="Generate Clash-Free Draft"
          loading={generateMutation.isPending}
          onPress={() => generateMutation.mutate()}
        />
        {draftId ? (
          <AppButton
            title="Publish Draft & Notify Campus"
            variant="accent"
            loading={publishMutation.isPending}
            onPress={() => publishMutation.mutate()}
          />
        ) : null}
        {resultMsg ? <Text style={{ color: palette.accent, fontWeight: '600' }}>{resultMsg}</Text> : null}
      </AppCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 18, fontWeight: '700' },
});
