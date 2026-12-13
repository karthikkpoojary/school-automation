import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppButton, AppCard, FormField, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { radii, spacing } from '../../../src/theme/tokens';

interface VoiceResponse {
  accepted: boolean;
  consent_granted: boolean;
  disclosure_script: string;
  language_code: string;
  intent: string;
  reply_text?: string;
  escalated_to_human: boolean;
  summary: string;
  sessionId?: string;
}

const INDIAN_LOCALES = ['en-IN', 'hi-IN', 'kn-IN', 'ta-IN', 'te-IN', 'mr-IN'] as const;

export default function VoiceAssistantScreen() {
  const { palette } = useAppTheme();
  const [languageCode, setLanguageCode] = useState<string>('en-IN');
  const [consentGranted, setConsentGranted] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<string>('');
  const [result, setResult] = useState<VoiceResponse | null>(null);

  const voiceMutation = useMutation({
    mutationFn: () =>
      apiFetch<VoiceResponse>('/l3/voice/session', {
        method: 'POST',
        body: JSON.stringify({ languageCode, consentGranted, transcript }),
      }),
    onSuccess: (res) => setResult(res),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Multilingual Voice Helpdesk</Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        L3-03 & L3-14 Admissions & Receptionist voice intake with mandatory consent disclosure and human fallback.
      </Text>

      <AppCard style={{ gap: spacing.sm }}>
        <StatusBadge label="Mandatory AI Disclosure & Recording Control" tone="warning" />
        <Text style={{ color: palette.text, fontSize: 13 }}>
          Voice utterances are only logged to institutional records when explicit caller consent is turned on.
        </Text>
        <View style={styles.switchRow}>
          <Text style={{ color: palette.text, fontWeight: '700', fontSize: 13, flex: 1 }}>
            Caller Consent Granted
          </Text>
          <Switch value={consentGranted} onValueChange={setConsentGranted} />
        </View>
      </AppCard>

      <View style={styles.chipRow}>
        {INDIAN_LOCALES.map((loc) => (
          <Pressable
            key={loc}
            onPress={() => setLanguageCode(loc)}
            style={[
              styles.chip,
              {
                backgroundColor: languageCode === loc ? palette.primary : palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={{ color: languageCode === loc ? palette.textOnPrimary : palette.text, fontSize: 12, fontWeight: '600' }}>
              {loc}
            </Text>
          </Pressable>
        ))}
      </View>

      <AppCard style={{ gap: spacing.sm }}>
        <FormField
          label="Spoken Query Transcript (STT Input)"
          value={transcript}
          onChangeText={setTranscript}
          placeholder="e.g., Need Class 10 admission eligibility or bus ETA"
          multiline
        />
        {voiceMutation.isError ? (
          <Text style={{ color: palette.danger, fontSize: 13 }}>
            {voiceMutation.error instanceof Error ? voiceMutation.error.message : 'Session error'}
          </Text>
        ) : null}
        <AppButton
          title="Process Voice Turn"
          onPress={() => voiceMutation.mutate()}
          loading={voiceMutation.isPending}
          disabled={transcript.trim().length < 3}
        />
      </AppCard>

      {result ? (
        <AppCard style={{ gap: spacing.xs }}>
          <View style={styles.switchRow}>
            <StatusBadge
              label={result.accepted ? `Intent: ${result.intent}` : 'Consent Required'}
              tone={result.accepted ? 'success' : 'warning'}
            />
            {result.escalated_to_human ? <StatusBadge label="Staff Escalation" tone="info" /> : null}
          </View>
          <Text style={{ color: palette.textMuted, fontSize: 12 }}>{result.disclosure_script}</Text>
          {result.reply_text ? (
            <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600', marginTop: 4 }}>
              {result.reply_text}
            </Text>
          ) : null}
          <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 4 }}>{result.summary}</Text>
        </AppCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radii.full, borderWidth: 1 },
});
