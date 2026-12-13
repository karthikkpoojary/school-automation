import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppButton, AppCard, FormField, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { radii, spacing } from '../../../src/theme/tokens';

interface AssessResult {
  advisoryRecommendation: string;
  eligibleByMarks: boolean;
  humanDecisionRequired: boolean;
  ocrSummary: {
    doc_kind: string;
    pii_redacted_preview: string;
    extracted_amount: string | null;
    reference_number: string | null;
    human_verification_required: boolean;
  };
}

interface AccreditationRes {
  id: string;
  framework: string;
  criterionCode: string;
  complianceScore: number;
  evidenceDocIds: string[];
  missingGaps: string[];
}

export default function DocumentVerifyScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();

  const [docKind, setDocKind] = useState<'ADMISSION_APPLICATION' | 'VENDOR_INVOICE' | 'ID_CARD'>('ADMISSION_APPLICATION');
  const [rawText, setRawText] = useState('');
  const [applicantPct, setApplicantPct] = useState('84');
  const [minPct, setMinPct] = useState('60');
  const [assessOut, setAssessOut] = useState<AssessResult | null>(null);
  const [accredOut, setAccredOut] = useState<AccreditationRes | null>(null);

  const isPrincipal = session?.role === 'PRINCIPAL_ADMIN';

  const verifyMutation = useMutation({
    mutationFn: () =>
      apiFetch<AssessResult>('/l3/admissions/assess', {
        method: 'POST',
        body: JSON.stringify({
          docKind,
          rawText,
          applicantPercentage: Number(applicantPct) || 0,
          minPercentage: Number(minPct) || 60,
        }),
      }),
    onSuccess: (res) => setAssessOut(res),
  });

  const accredMutation = useMutation({
    mutationFn: () =>
      apiFetch<AccreditationRes>('/l3/compliance/accreditation-map', {
        method: 'POST',
        body: JSON.stringify({ framework: 'NAAC', criterionCode: 'NAAC_C2_TEACHING_EVAL' }),
      }),
    onSuccess: (res) => setAccredOut(res),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>AI Document OCR & Verification</Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        L2-01 & L3-02 Automated extraction, PII masking & advisory assessment. Staff always holds final sign-off.
      </Text>

      <View style={styles.chipRow}>
        {(['ADMISSION_APPLICATION', 'VENDOR_INVOICE', 'ID_CARD'] as const).map((k) => (
          <Pressable
            key={k}
            onPress={() => setDocKind(k)}
            style={[
              styles.chip,
              { backgroundColor: docKind === k ? palette.primary : palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={{ color: docKind === k ? palette.textOnPrimary : palette.text, fontSize: 11, fontWeight: '700' }}>
              {k}
            </Text>
          </Pressable>
        ))}
      </View>

      <AppCard style={{ gap: spacing.sm }}>
        <FormField
          label="Extracted / Scanned Document Text"
          value={rawText}
          onChangeText={setRawText}
          placeholder="Paste OCR text or certificate transcript lines..."
          multiline
        />
        <View style={styles.rowGap}>
          <View style={{ flex: 1 }}>
            <FormField label="Applicant %" value={applicantPct} onChangeText={setApplicantPct} keyboardType="numeric" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="Min Cutoff %" value={minPct} onChangeText={setMinPct} keyboardType="numeric" />
          </View>
        </View>
        {verifyMutation.isError ? (
          <Text style={{ color: palette.danger, fontSize: 12 }}>
            {verifyMutation.error instanceof Error ? verifyMutation.error.message : 'Verification error'}
          </Text>
        ) : null}
        <AppButton
          title="Extract & Assess Document"
          onPress={() => verifyMutation.mutate()}
          loading={verifyMutation.isPending}
          disabled={rawText.trim().length < 8}
        />
      </AppCard>

      {assessOut ? (
        <AppCard style={{ gap: spacing.xs }}>
          <View style={styles.rowGap}>
            <StatusBadge
              label={assessOut.eligibleByMarks ? 'Meets Cutoff Advisory' : 'Manual Cutoff Review'}
              tone={assessOut.eligibleByMarks ? 'success' : 'warning'}
            />
            <StatusBadge label="Human Review Required" tone="info" />
          </View>
          <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>
            {assessOut.advisoryRecommendation}
          </Text>
          <Text style={{ color: palette.textMuted, fontSize: 12 }}>
            Redacted Preview: {assessOut.ocrSummary.pii_redacted_preview}
          </Text>
        </AppCard>
      ) : null}

      {isPrincipal ? (
        <AppCard style={{ gap: spacing.sm }}>
          <StatusBadge label="L3-31 NAAC / CBSE Evidence Mapper" tone="info" />
          <Text style={{ color: palette.text, fontWeight: '700', fontSize: 15 }}>
            Map Institutional Evidence to NAAC Criteria
          </Text>
          <AppButton
            title="Run NAAC Criterion 2 Audit"
            variant="outline"
            onPress={() => accredMutation.mutate()}
            loading={accredMutation.isPending}
          />
          {accredOut ? (
            <View style={{ gap: 4 }}>
              <StatusBadge label={`Score: ${accredOut.complianceScore}% (${accredOut.evidenceDocIds.length} docs cited)`} tone="success" />
              {accredOut.missingGaps.length > 0 ? (
                <Text style={{ color: palette.warning, fontSize: 12 }}>
                  Missing indicators: {accredOut.missingGaps.join(', ')}
                </Text>
              ) : null}
            </View>
          ) : null}
        </AppCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radii.full, borderWidth: 1 },
  rowGap: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
