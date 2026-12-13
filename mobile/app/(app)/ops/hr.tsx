import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppCard, AsyncStateView, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface EmployeeRow {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string;
  employeeType: string;
  status: string;
}

export default function HrScreen() {
  const { palette } = useAppTheme();
  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['hr-employees'],
    queryFn: () => apiFetch<EmployeeRow[]>('/hr/employees'),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Employee Directory</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No employees found"
        emptySubtitle="Faculty and staff records appear here."
        onRetry={refetch}
      >
        {(list) => (
          <View style={{ gap: spacing.sm }}>
            {list.map((e) => (
              <AppCard key={e.id} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>
                    {e.firstName} {e.lastName}
                  </Text>
                  <StatusBadge label={e.employeeType} tone="info" />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {e.employeeCode} • {e.designation}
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
  heading: { fontSize: 20, fontWeight: '800' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
