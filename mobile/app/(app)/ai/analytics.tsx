import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  KpiMetricTile,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface RiskInsightRow {
  id: string;
  studentId: string;
  riskProbability: number;
  riskTier: string;
  outreachStatus: string;
  explainabilityDrivers: Array<{ feature: string; value: number; impact: number; label: string }>;
}

interface CashflowForecast {
  forecasts: Array<{ horizon_step: number; projected_inr: number }>;
  expected_recovery_from_pending_inr: number;
  trend_slope_inr: number;
}

export default function AiAnalyticsScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const qc = useQueryClient();

  const [nlQuestion, setNlQuestion] = useState('Show pending fee collection and overdue status');
  const [nlResult, setNlResult] = useState<{ intentId: string; narrative: string; metrics: Record<string, unknown> } | null>(null);

  const canComputeRisk = session?.role === 'PRINCIPAL_ADMIN' || session?.role === 'TEACHER_FACULTY';
  const canViewFinanceForecast = session?.role === 'PRINCIPAL_ADMIN' || session?.role === 'FINANCE_ACCOUNTANT';

  const riskQuery = useQuery({
    queryKey: ['l3-student-risk'],
    queryFn: () => apiFetch<RiskInsightRow[]>('/l3/analytics/student-risk'),
    enabled: canComputeRisk,
  });

  const forecastQuery = useQuery({
    queryKey: ['l3-fee-forecast'],
    queryFn: () => apiFetch<CashflowForecast>('/l3/analytics/fee-forecast'),
    enabled: canViewFinanceForecast,
  });

  const recomputeMutation = useMutation({
    mutationFn: () => apiFetch('/l3/analytics/student-risk/compute', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['l3-student-risk'] }),
  });

  const nlMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ intentId: string; narrative: string; metrics: Record<string, unknown> }>('/l3/analytics/nl-query', {
        method: 'POST',
        body: JSON.stringify({ question: nlQuestion }),
      }),
    onSuccess: (res) => setNlResult(res),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Predictive Analytics & Insights</Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        Explainable ML models & backend-computed metrics. Advisory only — never auto-penalises students.
      </Text>

      {canViewFinanceForecast ? (
        <AppCard style={{ gap: spacing.sm }}>
          <StatusBadge label="L3-08 & L3-36 Governed NL Analytics (Zero Raw SQL)" tone="info" />
          <FormField label="Ask Institutional KPI Question" value={nlQuestion} onChangeText={setNlQuestion} />
          <AppButton
            title="Run Safe KPI Query"
            onPress={() => nlMutation.mutate()}
            loading={nlMutation.isPending}
            disabled={nlQuestion.trim().length < 4}
          />
          {nlMutation.isError ? (
            <Text style={{ color: palette.danger, fontSize: 12 }}>
              {nlMutation.error instanceof Error ? nlMutation.error.message : 'Query blocked'}
            </Text>
          ) : null}
          {nlResult ? (
            <View style={{ gap: 4 }}>
              <StatusBadge label={`View: ${nlResult.intentId}`} tone="success" />
              <Text style={{ color: palette.text, fontSize: 13 }}>{nlResult.narrative}</Text>
            </View>
          ) : null}
        </AppCard>
      ) : null}

      {canViewFinanceForecast ? (
        <AsyncStateView
          isLoading={forecastQuery.isLoading}
          isError={forecastQuery.isError}
          data={forecastQuery.data}
          onRetry={forecastQuery.refetch}
        >
          {(fc) => (
            <AppCard style={{ gap: spacing.sm }}>
              <StatusBadge label="L3-09 Cashflow Forecast" tone="info" />
              <View style={styles.rowGap}>
                <KpiMetricTile
                  label="Month +1 Forecast"
                  value={`Rs ${Math.round(fc.forecasts[0]?.projected_inr || 0)}`}
                />
                <KpiMetricTile
                  label="Expected Recovery"
                  value={`Rs ${Math.round(fc.expected_recovery_from_pending_inr || 0)}`}
                  accentTone="primary"
                />
              </View>
            </AppCard>
          )}
        </AsyncStateView>
      ) : null}

      {canComputeRisk ? (
        <View style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <Text style={[styles.subhead, { color: palette.text }]}>L3-05 Student Support Indicators</Text>
            <AppButton
              title="Refresh ML"
              variant="outline"
              onPress={() => recomputeMutation.mutate()}
              loading={recomputeMutation.isPending}
            />
          </View>
          <AsyncStateView
            isLoading={riskQuery.isLoading}
            isError={riskQuery.isError}
            data={riskQuery.data}
            isEmpty={riskQuery.data?.length === 0}
            emptyTitle="No support insights computed yet"
            emptySubtitle="Tap Refresh ML to analyse live attendance, marks & dues."
            onRetry={riskQuery.refetch}
          >
            {(rows) => (
              <View style={{ gap: spacing.xs }}>
                {rows.slice(0, 10).map((r) => (
                  <AppCard key={r.id} style={{ gap: 6 }}>
                    <View style={styles.rowBetween}>
                      <StatusBadge
                        label={`${r.riskTier} SUPPORT (${Math.round(r.riskProbability * 100)}%)`}
                        tone={r.riskTier === 'HIGH' ? 'danger' : r.riskTier === 'MEDIUM' ? 'warning' : 'success'}
                      />
                      <StatusBadge label={r.outreachStatus} tone="info" />
                    </View>
                    {r.explainabilityDrivers.map((d, idx) => (
                      <Text key={idx} style={{ color: palette.textMuted, fontSize: 12 }}>
                        • {d.label}: {d.value} (+{d.impact} weight)
                      </Text>
                    ))}
                  </AppCard>
                ))}
              </View>
            )}
          </AsyncStateView>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  subhead: { fontSize: 16, fontWeight: '700' },
  rowGap: { flexDirection: 'row', gap: spacing.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
