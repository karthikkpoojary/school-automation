import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthContext';
import { AppCard, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

export default function AiHubScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const router = useRouter();

  const canUseAnalytics =
    session?.role === 'PRINCIPAL_ADMIN' ||
    session?.role === 'TEACHER_FACULTY' ||
    session?.role === 'FINANCE_ACCOUNTANT';
  const canVerifyDocs =
    session?.role === 'PRINCIPAL_ADMIN' || session?.role === 'FINANCE_ACCOUNTANT';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.title, { color: palette.text }]}>AI & Intelligence Hub</Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        Grounded assistants, document intelligence and solvers scoped to {session?.institutionName}.
      </Text>

      <Pressable onPress={() => router.push('/(app)/ai/chat' as never)}>
        <AppCard style={{ gap: 6 }}>
          <StatusBadge label="L3-01, 04, 13, 16, 30, 33, 37" tone="success" />
          <Text style={[styles.cardTitle, { color: palette.text }]}>Institutional & Admission Assistant</Text>
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>
            Permission-aware RAG assistant with verified citations, lead capture and human-approved actions.
          </Text>
        </AppCard>
      </Pressable>

      <Pressable onPress={() => router.push('/(app)/ai/voice' as never)}>
        <AppCard style={{ gap: 6 }}>
          <StatusBadge label="L3-03, 14 Consent-Gated" tone="info" />
          <Text style={[styles.cardTitle, { color: palette.text }]}>Multilingual Voice Helpdesk</Text>
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>
            Indian language voice intake with explicit caller consent disclosure and staff escalation.
          </Text>
        </AppCard>
      </Pressable>

      {canUseAnalytics ? (
        <Pressable onPress={() => router.push('/(app)/ai/analytics' as never)}>
          <AppCard style={{ gap: 6 }}>
            <StatusBadge label="L3-05, 08, 09, 36 ML & KPIs" tone="info" />
            <Text style={[styles.cardTitle, { color: palette.text }]}>Predictive Support & Cashflow</Text>
            <Text style={{ color: palette.textMuted, fontSize: 13 }}>
              Explainable student support insights, cashflow forecasting and safe NL institutional KPIs.
            </Text>
          </AppCard>
        </Pressable>
      ) : null}

      {canVerifyDocs ? (
        <Pressable onPress={() => router.push('/(app)/ai/document-verify' as never)}>
          <AppCard style={{ gap: 6 }}>
            <StatusBadge label="L2-01, L3-02, L3-31 OCR & Audit" tone="warning" />
            <Text style={[styles.cardTitle, { color: palette.text }]}>Document Verification & NAAC Audit</Text>
            <Text style={{ color: palette.textMuted, fontSize: 13 }}>
              Extract fields with PII masking, advisory cutoff check and NAAC accreditation evidence mapping.
            </Text>
          </AppCard>
        </Pressable>
      ) : null}

      <Pressable onPress={() => router.push('/(app)/ops/smart-search' as never)}>
        <AppCard style={{ gap: 6 }}>
          <StatusBadge label="L2-56 Policy Search" tone="success" />
          <Text style={[styles.cardTitle, { color: palette.text }]}>Smart Policy Search</Text>
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>
            Search role-approved circulars, handbooks and statutory notices across your institution.
          </Text>
        </AppCard>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 22, fontWeight: '800' },
  cardTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
});
